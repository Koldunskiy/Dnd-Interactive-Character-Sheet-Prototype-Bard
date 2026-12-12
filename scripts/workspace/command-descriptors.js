import {
  getDerivedStats,
} from "../derived-stats.js";
import {
  parseRestCommandId,
} from "./rest-command.js";
import {
  getWorkspaceAttackSequence,
  getNormalAttackFingerprint,
  getWorkspaceAttackFingerprint,
} from "./attack-adapter.js";
import {
  getBattlePhaseReason,
} from "../actions/monk.js";
import {
  getSaraBattleCommandRegistry,
} from "../battle/command-registry.js";
import {
  isRollConsequencePending,
} from "../rolls/roll-commands.js";
import {
  getState,
} from "../state.js";
import {
  MONK_TECHNIQUE_BY_ID,
} from "../../data/monk-techniques.js";
import {
  POTIONS,
} from "../functional-mutations.js";
import {
  getTechniqueAvailability,
  isTechniqueEffectivelySelected,
} from "../selectors/techniques.js";
import { session } from "./session-store.js";

export function getSequence(state = getState()) {
  return session?.sequenceId ? getWorkspaceAttackSequence(state, session.sequenceId) : null;
}

export function getRelevantFingerprint(state, sequenceId, firstAttempt) {
  return session?.sequenceKind && session.sequenceKind !== "attack-action"
    ? getWorkspaceAttackFingerprint(state, sequenceId, session.sequenceKind, firstAttempt)
    : getNormalAttackFingerprint(state, sequenceId, firstAttempt);
}

export function getCommandDescriptor(state, commandId) {
  if (commandId === "completed-rest") {
    return {
      id: commandId,
      scenarioId: commandId,
      titleRu: "Завершённый отдых",
      navigationGroups: [],
      activationBudget: "none",
      resourceCost: "Завершённый игровой отдых",
      trigger: "Выберите завершённый короткий или продолжительный отдых.",
      availability: { enabled: true, reasonCode: null, reasonRu: "" },
    };
  }
  const restCommand = parseRestCommandId(commandId);
  if (restCommand) {
    const { stage, restId } = restCommand;
    const kind = stage === "hit-die" ? "rest-hit-die" : "rest-replacement";
    const runtime = state.monk?.functionalRuntime?.rest;
    const valid = runtime?.id === restId &&
      (kind === "rest-hit-die" && runtime.kind === "short" &&
        runtime.phase === "hit-dice" ||
       kind === "rest-replacement" && runtime.kind === "long" &&
        ["replacement-offer", "replacement-edit"].includes(runtime.phase));
    const derived = getDerivedStats(state);
    const diceAvailable = Number(state.combat?.hitDice?.remaining) > 0 &&
      Number(state.combat?.hp?.current) < derived.maxHitPoints &&
      (!state.battleConsole?.current || state.battleConsole.current.phase === "ended");
    return {
      id: commandId,
      scenarioId: commandId,
      restId,
      restStage: kind === "rest-hit-die" ? "hit-die"
        : stage === "offer" ? "offer" : "edit",
      titleRu: kind === "rest-hit-die" ? "Кость хитов · короткий отдых"
        : stage === "offer" ? "Замена техники после отдыха" : "Выбрать замену техники",
      navigationGroups: [],
      activationBudget: "none",
      resourceCost: kind === "rest-hit-die" ? "Одна кость хитов" : "Одно право замены",
      trigger: kind === "rest-hit-die"
        ? `Кость хитов к${state.combat?.hitDie ?? "?"} + текущий модификатор Телосложения.`
        : "Можно заменить ровно одну обычную технику; Signature Strike не изменяется.",
      availability: {
        enabled: Boolean(valid),
        canSpend: Boolean(diceAvailable),
        reasonCode: !valid ? "rest-window-unavailable" : !diceAvailable ? "hit-die-unavailable" : null,
        reasonRu: !valid ? "Окно отдыха уже закрыто или заменено."
          : kind === "rest-hit-die" && !diceAvailable
            ? Number(state.combat?.hitDice?.remaining) <= 0 ? "Нет оставшихся костей хитов."
              : Number(state.combat?.hp?.current) >= derived.maxHitPoints ? "HP полные; кость хитов тратить не нужно."
                : "Лечение костями хитов недоступно во время боя."
            : "",
      },
    };
  }
  if (commandId.startsWith("potion-use:")) {
    const [, potionId, ...encodedItemId] = commandId.split(":");
    const itemId = decodeURIComponent(encodedItemId.join(":"));
    const potion = POTIONS[potionId];
    const item = state.inventory?.items?.find((entry) => entry.id === itemId);
    const manifest = state.inventory?.starterManifest;
    const bound = manifest?.bindings?.[potionId] === itemId;
    const battle = state.battleConsole?.current;
    const battleReason = battle && battle.phase !== "ended"
      ? battle.phase !== "own-turn" ? "Зелье можно применить только в свой ход."
        : state.ui?.turn?.actionUsed ? "Действие уже использовано в этом ходу." : ""
      : "";
    const enabled = Boolean(potion && item?.consumable?.kind === "healing-potion" &&
      item.consumable.potionId === potionId && bound && Number.isSafeInteger(item.quantity) &&
      item.quantity > 0 && !battleReason);
    return {
      id: commandId,
      scenarioId: commandId,
      potionId,
      itemId,
      titleRu: potion?.name ?? "Зелье лечения",
      navigationGroups: [],
      activationBudget: "action",
      resourceCost: "Одна порция",
      trigger: "Введите сумму физических костей; зелье и поддерживаемое лечение будут применены атомарно.",
      availability: {
        enabled,
        reasonCode: !item || !bound ? "potion-binding-unavailable" : !item?.quantity
          ? "potion-out-of-stock" : battleReason ? "turn-budget-unavailable" : null,
        reasonRu: !bound ? "Предмет больше не привязан к этой порции зелья."
          : !item || item.consumable?.potionId !== potionId
            ? "Профиль предмета не соответствует зелью."
            : !item.quantity ? "В инвентаре нет этой порции."
              : battleReason,
      },
    };
  }
  if (commandId.startsWith("monk-technique:")) {
    const techniqueId = commandId.slice("monk-technique:".length);
    const technique = MONK_TECHNIQUE_BY_ID.get(techniqueId);
    if (!technique || technique.category === "passive" || technique.eligibleStrike ||
        ["on-miss", "after-roll"].includes(technique.activation) ||
        ["ll-monk:mantle-of-courtesy", "ll-monk:indomitable-spirit"].includes(techniqueId)) {
      return null;
    }
    const selected = isTechniqueEffectivelySelected(state, techniqueId);
    const availability = getTechniqueAvailability(state, technique);
    const battleRouted = ["ll-monk:step-of-the-wind", "ll-monk:patient-defense",
      "ll-monk:mystic-regeneration", "ll-monk:deflect-strike", "ll-monk:deflect-missile"]
      .includes(techniqueId);
    const activation = technique.activation;
    const turn = state.ui?.turn ?? {};
    const budgetUsed = state.battleConsole?.current?.phase === "own-turn" &&
      ((["action", "replace-attack"].includes(activation) && turn.actionUsed) ||
       (activation === "bonus-action" && turn.bonusActionUsed) ||
       (activation === "reaction" && turn.reactionUsed));
    const phaseReason = getBattlePhaseReason(state, activation);
    const enabled = !battleRouted && selected && availability.available &&
      !budgetUsed && !phaseReason;
    return {
      id: commandId,
      scenarioId: commandId,
      techniqueId,
      technique,
      titleRu: technique.nameRu,
      navigationGroups: [],
      activationBudget: activation,
      resourceCost: technique.payment,
      trigger: technique.trigger,
      parentRequirement: null,
      availability: {
        enabled,
        reasonCode: !selected ? "technique-not-selected" : budgetUsed ? "turn-budget-used" : null,
        reasonRu: battleRouted
          ? "Используйте существующую команду боевого пульта."
          : !selected
            ? "Техника не выбрана или сейчас не действует."
            : phaseReason
              ? phaseReason
            : !availability.available
              ? availability.reason
              : budgetUsed ? "Это действие уже использовано в текущем ходу." : "",
      },
    };
  }
  if (commandId === "incoming-damage") {
    return {
      id: commandId,
      scenarioId: commandId,
      titleRu: "Записать полученный урон",
      navigationGroups: [],
      activationBudget: "none",
      resourceCost: "Без расхода реакции",
      trigger: "Введите урон, полученный от ведущего; временные HP учитываются автоматически.",
      parentRequirement: null,
      availability: { enabled: true, reasonCode: null, reasonRu: "" },
    };
  }
  if (commandId.startsWith("pending-save:")) {
    const applicationId = commandId.slice("pending-save:".length);
    const application = state.monk?.combatAssistant?.pendingApplications?.find((entry) =>
      entry.id === applicationId && !["success", "failure"].includes(entry.targetOutcome));
    if (!application) return null;
    return {
      id: commandId,
      scenarioId: commandId,
      titleRu: "Результат спасброска цели",
      navigationGroups: [],
      activationBudget: "none",
      resourceCost: "Без расхода",
      trigger: "Записать полученный от игрока/ведущего исход без повторной оплаты.",
      parentRequirement: application.parentAttackId,
      availability: { enabled: true, reasonCode: null, reasonRu: "" },
    };
  }
  if (commandId.startsWith("pending-roll:")) {
    const rollId = commandId.slice("pending-roll:".length);
    const roll = state.characterRolls?.records?.find((entry) =>
      entry.id === rollId && isRollConsequencePending(entry));
    if (!roll) return null;
    return {
      id: commandId,
      scenarioId: commandId,
      titleRu: roll.consequence.status === "awaiting-outcome"
        ? roll.kind === "saving-throw" ? "Исход спасброска" : "Исход проверки"
        : "Последствие спасброска",
      navigationGroups: [],
      activationBudget: "none",
      resourceCost: "Без расхода",
      trigger: roll.consequence.status === "awaiting-outcome"
        ? "Записать полученный от ведущего исход без повторного броска."
        : "Указать наличие урона, применить его или отметить учёт вне листа.",
      parentRequirement: roll.id,
      availability: { enabled: true, reasonCode: null, reasonRu: "" },
    };
  }
  return getSaraBattleCommandRegistry(state).find((entry) => entry.id === commandId) ?? null;
}

export function sequenceCurrentForAttack(
  sequence,
  state,
  sequenceKind = session?.sequenceKind ?? sequence?.kind ?? "attack-action",
) {
  if (!sequence || sequence.kind !== sequenceKind ||
      sequence.status !== "open" ||
      Number(sequence.turnMarker) !== Number(state.ui?.turn?.turnNumber ?? 1)) return false;
  const battle = state.battleConsole?.current;
  if (sequence.battleId) {
    const phaseValid = ["reaction-unarmed", "returned-projectile"].includes(sequence.kind)
      ? ["waiting", "own-turn"].includes(battle?.phase)
      : battle?.phase === "own-turn";
    return battle?.id === sequence.battleId && phaseValid &&
      (!sequence.ownTurnId || battle.ownTurnId === sequence.ownTurnId);
  }
  return !battle || (["reaction-unarmed", "returned-projectile"].includes(sequence.kind)
    ? ["waiting", "own-turn"].includes(battle.phase)
    : battle.phase === "own-turn");
}
