import {
  getDerivedStats,
} from "../derived-stats.js";
import {
  asFlag,
} from "./flags.js";
import {
  buildRestReplacementCommandId,
} from "./rest-command.js";
import {
  getWorkspaceAttackSequence,
  submitWorkspaceSequenceAttack,
} from "./attack-adapter.js";
import {
  applySaraCombatAction,
  castSaraRacialSpell,
  executeMonkTechnique,
  declineDeflectMissileReturn,
  recordSaraIncomingDamage,
} from "../actions/monk.js";
import {
  commitDeflection,
  commitRegeneration,
  correctSaraResource,
  recordTargetSaveOutcome,
  recordBasicSaraAction,
  startAttackSequence,
} from "../actions/combat-actions.js";
import {
  getActiveBattle,
} from "../battle/model.js";
import {
  resolveCharacterRollConsequence,
} from "../rolls/roll-commands.js";
import {
  closeWorkspaceHost,
  getWorkspaceHost,
} from "./host.js";
import {
  getState,
} from "../state.js";
import {
  changeSaraCurrency,
  completeSaraRest,
  replaceSaraRestTechnique,
  receiveSaraExternalHealing,
  spendSaraHitDie,
  useSaraPotion,
  useSaraDragonhideBelt,
} from "../actions/sara-functional.js";
import { session, createId, setSession } from "./session-store.js";
import { stepKey } from "./session-helpers.js";
import { getCommandDescriptor, getRelevantFingerprint } from "./command-descriptors.js";
import { render, restoreParentSession, setStep } from "./view.js";
import { parseForm } from "./session-input.js";
import { operationId, refreshWorkspaceOwnerRevision, requireOwner, setError } from "./attack-submit.js";

export function finishCurrentSession(options = {}) {
  setSession(null);
  if (restoreParentSession(options)) return;
  closeWorkspaceHost();
  document.dispatchEvent(new CustomEvent("action-workspace-visibility-changed"));
}

function startCommandAttack(kind, values, { parentFeature = null } = {}) {
  if (["flurry", "bonus-unarmed"].includes(kind)) {
    const state = getState();
    const level = Number(state.profile?.level);
    if (level < 2) {
      return { status: "rejected", reason: "Бонусные безоружные атаки доступны со 2 уровня." };
    }
    if (state.battleConsole?.current &&
        state.battleConsole.current.phase !== "own-turn") {
      return { status: "rejected", reason: "Эту боевую атаку можно начать только в свой ход." };
    }
    if (state.ui?.turn?.bonusActionUsed === true) {
      return { status: "rejected", reason: "Бонусное действие уже использовано в этом ходу." };
    }
    if (kind === "flurry" &&
        (!Number.isInteger(Number(state.combat?.ki?.current)) ||
          Number(state.combat.ki.current) < 1)) {
      return { status: "rejected", reason: "Для Шквала требуется 1 ци." };
    }
    session.workspaceType = "attack";
    session.sequenceKind = kind;
    session.bonusStart = {
      confirmed: true,
      triggerConfirmed: true,
      parentId: session.parentSequenceId ?? null,
      parentFeature: null,
    };
    session.isExistingSequence = false;
    session.firstAttempt = true;
    session.readOnly = false;
    session.historicalOnly = false;
    session.pendingAttackIntent = null;
    session.capabilities = {
      canRecordAttack: true,
      canRecordDamage: false,
      canContinueSequence: false,
    };
    session.status = "";
    session.appliedUnsaved = false;
    session.relevantPreviewFingerprint = getRelevantFingerprint(
      state, session.sequenceId, true,
    );
    session.rawInputsByStep[stepKey("attack-input", session.attackId)] = {};
    session.dirty = false;
    setStep("attack-input", session.attackId);
    return { status: "prepared" };
  }
  const operation = operationId(`start:${session.scenarioId}`);
  const result = startAttackSequence(session.owner, {
    kind,
    sequenceId: session.sequenceId,
    parentId: session.parentSequenceId ?? operation,
    confirmed: true,
    triggerConfirmed: true,
    parentFeature,
  }, operation);
  if (result.status !== "applied") return result;
  refreshWorkspaceOwnerRevision();
  const after = getState();
  const sequence = getWorkspaceAttackSequence(after, session.sequenceId);
  if (!sequence) return { status: "rejected", reason: "Последовательность применена, но не найдена в состоянии персонажа." };
  session.workspaceType = "attack";
  session.sequenceKind = kind;
  if (parentFeature === "deflect-counter") {
    session.command = { ...session.command, titleRu: "Ответный удар после полного отражения" };
  }
  session.isExistingSequence = true;
  session.firstAttempt = false;
  session.readOnly = false;
  session.historicalOnly = false;
  session.capabilities = {
    canRecordAttack: true,
    canRecordDamage: false,
    canContinueSequence: sequence.maximumAttacks > 1,
  };
  session.status = result.persistence?.ok === false
    ? "Ресурс применён, но ещё не сохранён."
    : "Ресурс оплачен. Запишите физические броски последовательности.";
  session.relevantPreviewFingerprint = getRelevantFingerprint(after, sequence.id, false);
  session.rawInputsByStep[stepKey("attack-input", session.attackId)] = {};
  session.dirty = false;
  setStep("attack-input", session.attackId);
  session.appliedUnsaved = result.persistence?.ok === false;
  return result;
}

function commandOutcomeSummary(result, id) {
  if (id === "currency-editor" && result.outcome?.after) {
    const names = { cp: "ММ", sp: "СМ", ep: "ЭМ", gp: "ЗМ", pp: "ПМ" };
    const operation = result.outcome.mode === "set" ? "Установлен баланс"
      : result.outcome.mode === "add" ? "Добавлено" : "Списано";
    const values = ["cp", "sp", "ep", "gp", "pp"].map((key) =>
      `${names[key]} ${result.outcome.before == null
        ? "не заполнено" : result.outcome.before[key] ?? "не заполнено"} -> ${result.outcome.after[key]}`);
    return `${operation}. ${values.join(" · ")}.`;
  }
  if (id === "external-healing" && result.outcome?.requestedHealing != null) {
    const outcome = result.outcome;
    const source = typeof outcome.source === "string" && outcome.source
      ? ` Источник: ${outcome.source}.` : "";
    return `Получено лечения: ${outcome.requestedHealing}. Восстановлено: ${outcome.usefulHealing} ХП. ХП ${outcome.hpBefore} -> ${outcome.hpAfter} из ${outcome.maxHp}.${source}`;
  }
  if (result.outcome?.resourceId) {
    const outcome = result.outcome;
    return `${outcome.label}: ${outcome.previous} → ${outcome.current}.`;
  }
  if (result.record?.chosenD20 != null) {
    return `${result.record.label}: к20 ${result.record.rawD20Rolls.join(" и ")}; итог ${result.record.total}` +
      (result.record.dc == null ? "" : ` против СЛ ${result.record.dc}: ${result.record.dcResult ? "успех" : "провал"}.`);
  }
  const outcome = result.outcome ?? {};
  if (outcome.usefulHealing != null) {
    return `Полезное лечение: ${outcome.usefulHealing} HP; HP ${outcome.hpAfter}/${getDerivedStats(getState()).maxHitPoints}; ци ${outcome.kiAfter}.`;
  }
  if (outcome.absorbedByTemp != null) {
    return `Получено урона: ${outcome.damage}; временные HP поглотили ${outcome.absorbedByTemp}; HP ${outcome.hpAfter}.`;
  }
  if (outcome.rawReduction != null || outcome.rawRemainder != null) {
    return `Сырое снижение: ${outcome.rawReduction ?? outcome.rawRemainder}; остаток после поправок: ${outcome.finalRemainder ?? outcome.remainingDamage ?? "—"}.`;
  }
  if (outcome.spellId) return `Заклинание применено: ${outcome.spellId}. Исход цели определяется вручную.`;
  if (outcome.techniqueResult?.reducedDamage != null) {
    return `Снижение урона: ${outcome.techniqueResult.reducedDamage}; осталось: ${outcome.techniqueResult.remainingDamage}.`;
  }
  if (outcome.response === "dexterity-save") return "Реакция потрачена; выполните спасбросок Ловкости цели вручную.";
  return "Результат записан.";
}

export function submitCommand() {
  if (!session || session.workspaceType !== "command" ||
      session.currentStep !== "command-input" || session.submitting ||
      session.appliedUnsaved || !requireOwner()) return;
  const form = getWorkspaceHost()?.querySelector('[data-workspace-form="command"]');
  if (!form) return;
  const values = parseForm(form);
  session.rawInputsByStep[session.currentStepKey] = values;
  session.dirty = true;
  if (typeof form.checkValidity === "function" && !form.checkValidity()) {
    setError("Заполните обязательные поля и проверьте допустимые диапазоны.");
    form.reportValidity?.();
    render();
    return;
  }
  const state = getState();
  const currentCommand = getCommandDescriptor(state, session.scenarioId);
  if (!currentCommand || !currentCommand.availability.enabled) {
    setError(currentCommand?.availability.reasonRu || "Команда больше недоступна.");
    render();
    return;
  }
  session.submitting = true;
  let result;
  const id = session.scenarioId;
  const activeRest = getState().monk?.functionalRuntime?.rest;
  const operation = session.command?.restStage === "hit-die"
    ? operationId(`hit-die:${session.command.restId}:${Number(activeRest?.hitDiceSpent ?? 0) + 1}`)
    : operationId(`apply:${id}`);
  if (id === "mystic-regeneration") {
    result = commitRegeneration(session.owner, values.dieResult, operation, {
      confirmNoHealing: asFlag(values.confirmNoHealing),
      allowOutsideCombat: !getActiveBattle(state),
    });
  } else if (id === "dragonhide-belt") {
    result = useSaraDragonhideBelt(session.owner, {
      id: operation,
      roll: Number(values.dieResult),
    });
  } else if (id.startsWith("racial-spell:")) {
    result = castSaraRacialSpell(session.owner, id.slice("racial-spell:".length), {
      confirmed: true,
      replaceConcentration: asFlag(values.replaceConcentration),
      expectedConcentration: session.expectedConcentration,
      operationId: operation,
    });
  } else if (BASIC_ACTION_BY_ID.has(id)) {
    result = true
      ? recordBasicSaraAction(session.owner, id, operation)
      : { status: "rejected", reason: "Подтвердите ручное применение действия." };
  } else if (id === "step-of-the-wind" || id === "patient-defense") {
    result = executeMonkTechnique(session.owner,
      id === "step-of-the-wind" ? "ll-monk:step-of-the-wind" : "ll-monk:patient-defense", {
        confirmed: true,
        mode: values.mode,
        operationId: operation,
      });
  } else if (id.startsWith("monk-technique:")) {
    const techniqueId = id.slice("monk-technique:".length);
    result = executeMonkTechnique(session.owner, techniqueId, {
      ...values,
      confirmed: true,
      replaceConcentration: asFlag(values.replaceConcentration),
      expectedConcentration: values.expectedConcentration,
      stopOnSurface: asFlag(values.stopOnSurface),
      meditationConfirmed: true,
      confirmNoHealing: asFlag(values.confirmNoHealing),
      freeHand: asFlag(values.freeHand),
      physicalProjectile: asFlag(values.physicalProjectile),
      caught: asFlag(values.caught),
      applyDamageToSara: values.applyDamageToSara === "true",
      operationId: operation,
    });
  } else if (id === "flurry") {
    result = startCommandAttack("flurry", values);
  } else if (id === "bonus-unarmed") {
    result = startCommandAttack("bonus-unarmed", values);
  } else if (id === "opportunity-unarmed") {
    result = startCommandAttack("reaction-unarmed", values, { parentFeature: "opportunity-attack" });
  } else if (id === "ebb-and-flow") {
    if (values.mode === "unarmed") {
      result = startCommandAttack("reaction-unarmed", values, { parentFeature: "ebb-and-flow" });
    } else {
      result = applySaraCombatAction(session.owner, id, {
        ...values,
        confirmed: true,
        triggerConfirmed: true,
        operationId: operation,
      });
    }
  } else if (id === "deflect-strike" || id === "deflect-missile") {
    const deflection = {
      kind: id === "deflect-missile" ? "missile" : "strike",
      mode: values.mode,
      incomingDamage: values.incomingDamage,
      deflectRoll: values.deflectRoll,
      finalAdjustedDamage: values.finalAdjustedDamage === "" ? undefined : values.finalAdjustedDamage,
      applyDamageToSara: values.applyDamageToSara === "true",
      freeHand: asFlag(values.freeHand),
      physicalProjectile: asFlag(values.physicalProjectile),
      caught: asFlag(values.caught),
    };
    result = commitDeflection(session.owner, deflection, operation);
  } else if (id.startsWith("pending-save:")) {
    result = recordTargetSaveOutcome(
      session.owner, id.slice("pending-save:".length), values.outcome, operation,
    );
  } else if (id.startsWith("pending-roll:")) {
    result = resolveCharacterRollConsequence(
      id.slice("pending-roll:".length), values.resolution,
    );
  } else if (id === "character-roll") {
    result = {
      status: "rejected",
      reason: "Выберите «Успех», «Провал» или «Пока неизвестно» после физического броска.",
    };
  } else if (id === "incoming-damage") {
    result = recordSaraIncomingDamage(session.owner, values.damage, {
      confirmed: true,
      operationId: operation,
    });
  } else if (id === "external-healing") {
    result = receiveSaraExternalHealing(session.owner, {
      id: operation,
      amount: values.amount,
      source: "",
      confirmed: true,
    });
  } else if (id === "currency-editor") {
    const amounts = Object.fromEntries(["cp", "sp", "ep", "gp", "pp"].map((key) =>
      [key, values[`amount-${key}`]]));
    result = changeSaraCurrency(session.owner, {
      id: operation,
      mode: values.mode,
      amounts,
    });
  } else if (id === "resource-correction") {
    result = correctSaraResource(session.owner, values.resourceId, values.value, operation);
  } else if (id.startsWith("potion-use:")) {
    result = useSaraPotion(session.owner, {
      id: operation,
      potionId: currentCommand.potionId,
      itemId: currentCommand.itemId,
      target: values.target,
      sum: values.sum,
      intentionalWaste: asFlag(values.intentionalWaste),
    });
  } else if (id === "completed-rest") {
    session.pendingRestId ??= createId("rest");
    result = completeSaraRest(session.owner, {
      id: operation,
      restId: session.pendingRestId,
      kind: values.kind,
    });
  } else if (session.command?.restStage === "hit-die") {
    result = spendSaraHitDie(session.owner, {
      id: operation,
      restId: session.command.restId,
      roll: values.roll,
    });
  } else if (session.command?.restStage === "edit") {
    const choices = values.add === "ll-monk:divine-light"
      ? { clericCantripIds: [values.cantrip1, values.cantrip2] }
      : values.add === "ll-monk:warrior-adept"
        ? { styleId: values.styleId } : {};
    result = replaceSaraRestTechnique(session.owner, {
      id: operation,
      restId: currentCommand.restId,
      remove: values.remove,
      add: values.add,
      choices,
    });
  } else {
    result = { status: "rejected", reason: "Для этой команды ещё нет подключённого исполнителя." };
  }
  if (result.status === "prepared" && ["flurry", "bonus-unarmed"].includes(id)) {
    session.submitting = false;
    session.dirty = false;
    session.appliedUnsaved = false;
    session.error = "";
    render();
    return;
  }
  session.submitting = false;
  if (result.status !== "applied") {
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  if (session.workspaceType === "attack") {
    session.dirty = false;
    session.appliedUnsaved = result.persistence?.ok === false;
    render();
    return;
  }
  session.dirty = false;
  session.appliedUnsaved = result.persistence?.ok === false;
  session.resultMessage = id.startsWith("monk-technique:")
    ? techniqueOutcomeSummary(result, currentCommand.titleRu, state)
    : commandOutcomeSummary(result, id);
  session.error = "";
  session.status = result.persistence?.ok === false ? "Применено, но не сохранено." : "";
  session.currentStep = id === "character-roll" ? "roll-result" : "command-result";
  if (id === "completed-rest" && result.outcome?.phase === "hit-dice") {
    session.scenarioId = `rest-hit-die:${result.outcome.restId}`;
    session.command = getCommandDescriptor(getState(), session.scenarioId);
    session.currentStep = "command-input";
    session.resultMessage = `Короткий отдых завершён. Ци восстановлена до ${result.outcome.ki}; лечение костями хитов необязательно.`;
    session.rawInputsByStep[stepKey("command-input", session.scenarioId)] = {};
  } else if (id === "completed-rest" && result.outcome?.phase === "replacement-offer") {
    session.scenarioId = buildRestReplacementCommandId("offer", result.outcome.restId);
    session.command = getCommandDescriptor(getState(), session.scenarioId);
    session.currentStep = "command-input";
    session.resultMessage = "Продолжительный отдых завершён. Доступно одно право замены обычной техники.";
  } else if (session.command?.restStage === "hit-die") {
    const hitDiceSpent = Number(getState().monk?.functionalRuntime?.rest?.hitDiceSpent ?? 0);
    session.resultMessage = `Кость ${result.outcome.roll} + Телосложение ${result.outcome.constitutionModifier >= 0 ? "+" : ""}${result.outcome.constitutionModifier}: полезное лечение ${result.outcome.usefulHealing} HP; осталось ${result.outcome.remaining}.`;
    session.currentStep = "command-input";
    session.currentStepKey = stepKey("command-input", `${id}:${hitDiceSpent + 1}`);
    session.command = getCommandDescriptor(getState(), id);
    session.rawInputsByStep[session.currentStepKey] = {};
  }
  session.rollRecord = id === "character-roll" ? result.record : null;
  if (!["completed-rest"].includes(id) && session.command?.restStage !== "hit-die") {
    session.currentStepKey = stepKey(session.currentStep, session.scenarioId);
  } else if (id === "completed-rest") {
    session.currentStepKey = stepKey(session.currentStep, session.scenarioId);
  }
  session.canReturnMissile = result.outcome?.techniqueResult?.canCatch === true &&
    id === "deflect-missile" && values.mode === "weapon";
  session.canDeflectCounter = result.outcome?.techniqueResult?.canCounterattack === true &&
    id === "deflect-strike";
  session.parentOperationId = operation;
  session.returnContinuationId = operation;
  session.dirty = false;
  render();
}

function techniqueOutcomeSummary(result, title, before) {
  const outcome = result.outcome?.result ?? {};
  const after = getState();
  const details = [];
  if (before.combat?.ki?.current !== after.combat?.ki?.current) {
    details.push(`Ци ${before.combat.ki.current} → ${after.combat.ki.current}`);
  }
  if (before.combat?.hp?.current !== after.combat?.hp?.current) {
    details.push(`HP ${before.combat.hp.current} → ${after.combat.hp.current}`);
  }
  if (outcome.remainingDamage != null) details.push(`неучтённый остаток урона ${outcome.remainingDamage}`);
  if (outcome.damageDice) details.push(`бросьте физически ${outcome.damageDice}`);
  if (outcome.requiresManualSave) details.push("результат спасброска цели ожидается");
  if (outcome.requiresManualTargetResult) details.push("результат цели нужно внести вручную");
  if (outcome.requiresManualDamageRoll) details.push("добавочный урон нужно бросить и записать вручную");
  if (outcome.meditationPending) details.push("завершение медитации ожидает отдельной отметки");
  if (outcome.saveBonus != null) details.push(`бонус спасброска ${outcome.saveBonus}`);
  if (outcome.movementFeet != null) details.push(`перемещение ${outcome.movementFeet} футов`);
  if (outcome.knockoutThreshold != null) details.push(`порог текущих HP цели ${outcome.knockoutThreshold}`);
  if (outcome.duration) details.push(`длительность: ${outcome.duration}`);
  return `${title}: применено.${details.length ? ` ${details.join("; ")}.` : ""}`;
}

export function openMissileReturnForm() {
  if (!session || session.appliedUnsaved || !requireOwner()) return;
  const state = getState();
  const token = state.monk?.techniqueRuntime?.deflectContinuation;
  if (!token || token.id !== session.returnContinuationId) {
    setError("Продолжение отражения снаряда больше недоступно.");
    render();
    return;
  }
  session.currentStep = "missile-return";
  session.currentStepKey = stepKey("missile-return", session.returnContinuationId);
  session.stepLabel = "Вернуть пойманный снаряд за отдельную стоимость 1 ци?";
  session.rawInputsByStep[session.currentStepKey] ??= {};
  session.error = "";
  render();
}

export function declineMissileReturn() {
  if (!session?.canReturnMissile || session.appliedUnsaved ||
      session.submitting || !requireOwner()) return;
  session.submitting = true;
  const result = declineDeflectMissileReturn(
    session.owner,
    session.returnContinuationId,
  );
  session.submitting = false;
  if (result.status !== "applied") {
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  session.canReturnMissile = false;
  session.appliedUnsaved = result.persistence?.ok === false;
  session.resultMessage = "Возврат снаряда отклонён. Дополнительная стоимость не потрачена.";
  if (session.appliedUnsaved) {
    session.status = "Решение применено, но не сохранено.";
    render();
    return;
  }
  if (session.dirty && session.workspaceType === "command" &&
      ["command-input", "missile-return"].includes(session.returnStep ?? session.currentStep)) {
    session.rawInputsByStep[session.returnStepKey ?? session.currentStepKey] = {};
    session.dirty = false;
  }
  finishCurrentSession();
}

export function startDeflectCounter() {
  if (!session?.canDeflectCounter || session.appliedUnsaved) return;
  session.parentSequenceId = session.parentOperationId;
  const result = startCommandAttack("reaction-unarmed", {
    confirmed: true,
    triggerConfirmed: true,
  }, { parentFeature: "deflect-counter" });
  if (result.status !== "applied") {
    session.error = result.reason ?? "Ответный удар не начат.";
    render();
    return;
  }
  session.canDeflectCounter = false;
}

export function submitMissileReturn() {
  if (!session || session.currentStep !== "missile-return" ||
      session.submitting || session.appliedUnsaved || !requireOwner()) return;
  const form = getWorkspaceHost()?.querySelector('[data-workspace-form="missile-return"]');
  if (!form) return;
  const values = parseForm(form);
  session.rawInputsByStep[session.currentStepKey] = values;
  session.dirty = true;
  session.submitting = true;
  const sequenceId = session.sequenceId;
  const result = submitWorkspaceSequenceAttack(session.owner, sequenceId,
      `${sequenceId}:returned-attack`, "returned-projectile", {
        parentId: session.returnContinuationId,
        proficiencyConfirmed: true,
        profileId: "returnedProjectile",
        rollMode: "normal",
        firstD20: values.attackRoll,
        targetArmorClass: values.targetArmorClass,
        dmHitResult: values.dmHitResult || null,
      }, operationId(`returned-projectile-attack:${session.returnContinuationId}`));
  session.submitting = false;
  if (result.status !== "applied") {
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  const after = getState();
  const sequence = getWorkspaceAttackSequence(after, sequenceId);
  const attack = sequence?.resolvedAttacks?.[0];
  if (!attack) {
    session.readOnly = true;
    setError("Возвращённая атака применена, но запись последовательности не найдена.");
    render();
    return;
  }
  session.workspaceType = "attack";
  session.sequenceKind = "returned-projectile";
  session.isExistingSequence = true;
  session.firstAttempt = false;
  session.attackId = attack.id;
  session.dirty = false;
  session.dirty = false;
  session.appliedUnsaved = result.persistence?.ok === false;
  session.canReturnMissile = false;
  session.selectedDamage = attack.damageStatus === "awaiting-damage"
    ? { sequence, attack } : null;
  session.currentStep = attack.damageStatus === "awaiting-damage"
    ? "damage-input" : "checkpoint";
  session.currentStepKey = stepKey(session.currentStep, attack.id);
  session.capabilities.canRecordDamage = attack.damageStatus === "awaiting-damage";
  session.capabilities.canRecordAttack = false;
  session.capabilities.canContinueSequence = false;
  session.resultMessage = `Возвращённый снаряд: ${attack.hitResult === "hit" ? "попадание" : "промах"}${attack.critical ? " (критическое)" : ""}.`;
  render();
}
import { BASIC_ACTION_BY_ID } from "../battle/basic-actions.js";
