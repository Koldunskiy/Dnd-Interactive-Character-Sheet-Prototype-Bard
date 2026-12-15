import { getDerivedStats } from "../derived-stats.js";
import { calculateDeflectionPreview } from "../combat/combat-math.js";
import {
  buildDeflectionParameters,
} from "../actions/incoming-event.js";
import { parsePhysicalInteger } from "../combat/physical-input.js";
import { renderSaraEndBattleButton } from "./sara-hud.js";
import { incomingContextIsCurrent } from "../battle/incoming-event-draft.js";
import { getEffectiveTechniqueIds } from "../selectors/techniques.js";
import { previewIncomingReplyAttack } from "../actions/combat-actions.js";
import { projectSavingThrow } from "../rolls/saving-throw-flow.js";
import { renderDiePicker, renderNumericField, renderChoice } from "./workspace-inputs.js";
import { getSaraRollBreakdown } from "../rolls/providers/sara-roll-breakdown.js";
import { spellTitle } from "../presentation/ru.js";

const ABILITIES = [
  ["strength", "Сила"], ["dexterity", "Ловкость"], ["constitution", "Телосложение"],
  ["intelligence", "Интеллект"], ["wisdom", "Мудрость"], ["charisma", "Харизма"],
];

const INCOMING_SOURCE_LABELS = {
  melee: "вблизи",
  projectile: "дальняя, оружие",
  "melee-spell": "заклинание вблизи",
  "ranged-spell": "заклинание дальнее",
};

function incomingSourceCategory(label, source) {
  return `<section class="incoming-source-category">
    <strong>${label}</strong>
    <div class="two">
      ${button(`incoming-source-${source}`, "Попали", 'data-incoming-outcome="hit" class="btn btn--primary"')}
      ${button(`incoming-source-${source}`, "Промах", 'data-incoming-outcome="miss"')}
    </div>
  </section>`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function signed(value) {
  return `${value >= 0 ? "+" : ""}${value}`;
}

function concentrationLabel(raw) {
  return raw && /^[a-z0-9][a-z0-9-]*-\d{4}$/.test(raw)
    ? spellTitle(raw)
    : /^[a-z0-9][a-z0-9-]*$/.test(raw)
      ? spellTitle(raw)
      : raw;
}

function renderConcentrationBlock(session, state) {
  const draft = session.incomingDraft;
  const raw = String(state.combat?.concentration ?? "").trim();
  if (!raw || draft.concentrationDismissed) return "";
  const receipt = draft.appliedReceipt;
  const outcome = receipt?.outcome ?? {};
  const int = (value) => Number.isInteger(value) ? value : null;
  const hpBefore = int(outcome.hpBefore);
  const hpAfter = int(outcome.hpAfter);
  const tempBefore = int(outcome.tempHpBefore);
  const tempAfter = int(outcome.tempHpAfter);
  const damage = hpBefore != null && hpAfter != null
    ? (hpBefore - hpAfter) + (tempBefore != null && tempAfter != null ? tempBefore - tempAfter : 0)
    : null;
  if (damage !== null && damage <= 0) return "";
  if (damage === null && receipt?.kind !== "incoming-event") return "";
  const label = escapeHtml(concentrationLabel(raw));
  const dcText = damage === null
    ? "СЛ 10 или половина урона, что больше"
    : `СЛ ${Math.max(10, Math.floor(damage / 2))}`;
  const effects = outcome.effects ?? {};
  const returnPending = effects.techniqueResult?.canCatch === true &&
    state.monk?.techniqueRuntime?.deflectContinuation?.consumed !== true;
  return `<section class="incoming-concentration" aria-label="Концентрация">
    <p>Концентрация: <strong>${label}</strong>. Проверка Телосложения, ${dcText}</p>
    ${hpAfter === 0 ? `<p role="status">ХП 0: концентрация теряется</p>` : ""}
    <div class="incoming-concentration__actions">
      ${button("incoming-concentration-roll", "Бросить спасбросок Телосложения", returnPending ? "disabled" : "")}
      ${button("incoming-concentration-held", "Удержала")}
      ${button("incoming-concentration-clear", "Потеряла - снять концентрацию")}
      ${hpAfter === 0 ? button("incoming-concentration-clear", "Снять концентрацию") : ""}
    </div>${returnPending ? `<small>Сначала решите про возврат снаряда.</small>` : ""}</section>`;
}

function button(action, label, attrs = "") {
  return `<button type="button" data-workspace-action="${action}" ${attrs}>${label}</button>`;
}

function renderIncomingSteps(stage) {
  const index = stage === "outcome" ? 1
    : ["source", "miss-response"].includes(stage) ? 2
    : 3;
  return `<div class="incoming-workspace__steps" aria-hidden="true">
    ${[1, 2, 3].map((step) => `<span class="${step === index ? "is-current sx-pulse" : ""}"></span>`).join("")}
  </div>`;
}

function renderIncomingHeader(stage, draft) {
  let actions = "";
  if (["source", "miss-response", "damage"].includes(stage)) {
    if (stage !== "damage" || draft.mode !== "direct-damage") {
      actions += button("incoming-back", "Назад");
    } else {
      actions += button("incoming-cancel", "Отмена");
    }
  } else if (stage === "outcome") {
    actions = button("incoming-cancel", "Отмена");
  }
  return `<div class="incoming-workspace__heading">
    ${actions ? `<div class="incoming-workspace__header-actions">${actions}</div>` : ""}
    <strong data-workspace-title>Входящее событие</strong>
  </div>${renderIncomingSteps(stage)}`;
}

export function renderIncomingSaveFooter(session, state) {
  const draft = session.incomingDraft;
  const save = draft.saveDraft;
  if (draft.stage === "save-input") {
    const projection = projectSavingThrow(state, { ...save, amendment: null });
    const autoReady = projection.ok && projection.baseOutcome != null;
    return `${save.baseOutcomeMode === "manual" ? `${button("incoming-save-success", "Успех")}
      ${button("incoming-save-failure", "Провал")}${button("incoming-save-unknown", "Пока неизвестно")}
      ${button("incoming-save-auto", "Вернуться к расчёту по СЛ")}` :
      `${autoReady ? button("incoming-save-continue", "К последствиям", 'class="btn btn--primary"') :
        `${button("incoming-save-success", "Успех")}${button("incoming-save-failure", "Провал")}${button("incoming-save-unknown", "Пока неизвестно")}`}
      ${button("incoming-save-override", "Указать исход по решению ведущего")}`}
      ${button("incoming-back", "Назад")}${button("incoming-cancel", "Отмена")}`;
  }
  if (draft.stage === "save-consequence") {
    const projection = projectSavingThrow(state, save);
    const decisionProjection = projectSavingThrow(state, { ...save, hasDamage: false });
    const amendmentSelected = Boolean(save.amendment);
    const needsFinalOutcome = decisionProjection.ok && decisionProjection.needsOutcome;
    const amendmentUnavailable = amendmentSelected &&
      (!decisionProjection.ok || !decisionProjection.amendmentPreview?.ok);
    return `${button("incoming-apply-save",
      amendmentSelected ? "Применить результат · 1 ци"
        : projection.ok && projection.finalOutcome === "unknown" ? "Записать без исхода" : "Применить результат",
      `class="btn btn--primary"${!projection.ok || projection.canCommit !== true || needsFinalOutcome || amendmentUnavailable ? " disabled" : ""}`)}
      ${button("incoming-back", "Назад")}${button("incoming-cancel", "Отмена")}`;
  }
  return "";
}

function field(name, label, value, attrs = "") {
  if (!/\btype="number"|type\s*=\s*["']number["']/.test(attrs)) {
    return `<label>${escapeHtml(label)}<input data-workspace-field name="${escapeHtml(name)}" type="text" value="${escapeHtml(value)}" ${attrs}></label>`;
  }
  const minMatch = attrs.match(/min="([^"]+)"/);
  const maxMatch = attrs.match(/max="([^"]+)"/);
  return renderNumericField({
    name,
    label,
    value,
    min: minMatch ? Number(minMatch[1]) : 0,
    max: maxMatch ? Number(maxMatch[1]) : null,
  });
}

function buildIncomingReplyPreviewRequest(draft, reply) {
  return {
    eventId: draft.eventId,
    battleId: draft.battleId,
    phaseAtOpen: draft.phaseAtOpen,
    ownTurnIdAtOpen: draft.ownTurnIdAtOpen,
    replyKind: reply.replyKind,
    parentOperationId: reply.parentOperationId ?? null,
    continuationId: reply.continuationId ?? null,
    trigger: reply.trigger ?? null,
    attack: { ...reply.attack },
    damageRolls: [],
  };
}

export function renderIncomingReplyDamageControls(session, state) {
  const draft = session.incomingDraft;
  const reply = draft.replyDraft;
  if (draft.stage !== "reply-damage" || !reply) return "";
  const preview = previewIncomingReplyAttack(
    state, buildIncomingReplyPreviewRequest(draft, reply),
  );
  if (!preview.ok || !preview.attack.hitResult) return "";
  const dieSides = Number(String(preview.attack.profile?.damageDice ?? "").match(/d(\d+)/)?.[1]);
  if (!Number.isSafeInteger(dieSides) || dieSides < 2 || dieSides > 20) {
    return "Не удалось определить размер кости урона ответной атаки.";
  }
  return Array.from({ length: preview.requiredDamageDice }, (_, index) =>
    renderDiePicker({
      name: index ? "replyDamage2" : "replyDamage1",
      label: index ? "Дополнительная кость критического урона" : "Физический урон",
      sides: dieSides,
      value: reply.damageRolls?.[index] ?? "",
    })).join("");
}

export function renderIncomingReplyHitControls(session) {
  const reply = session.incomingDraft.replyDraft;
  return reply?.attack.targetArmorClass == null || reply?.attack.targetArmorClass === ""
    ? `${button("incoming-reply-hit", "Попадание")}
      ${button("incoming-reply-miss", "Промах")}` : "";
}

export function renderIncomingPreview(session, state) {
  const draft = session.incomingDraft;
  const derived = getDerivedStats(state);
  if (["reply-input", "reply-damage"].includes(draft.stage) && draft.replyDraft?.replyKind) {
    const reply = draft.replyDraft;
    const result = previewIncomingReplyAttack(
      state, buildIncomingReplyPreviewRequest(draft, reply),
    );
    return result.ok
      ? `<p>Бросок: ${result.attack.chosenD20} + ${result.attack.attackBonusSnapshot} = <strong>${result.attack.attackTotal}</strong>;
        ${result.attack.hitResult ? "попадание" : "промах"}${result.attack.critical ? " · критическое" : ""}
        ${result.requiredDamageDice
          ? ` · требуется физических костей урона: ${result.requiredDamageDice}` : ""}</p>`
      : `<p role="status">${escapeHtml(result.reason)}</p>`;
  }
  if (draft.stage === "outcome") {
    return `<p class="incoming-event__armor-class">КД <strong>${derived.armorClass}</strong></p>`;
  }
  if (draft.stage === "deflect") {
    const preview = calculateDeflectionPreview(state, buildDeflectionParameters({
      source: draft.source, damage: draft.rawDamage, deflectRoll: draft.rawDeflectRoll,
      catchChoice: draft.catchChoice,
    }));
    return preview.ok
      ? `<p>Снижение: ${preview.reduction}; остаток: ${preview.rawRemainder}; к применению: <strong>${preview.finalRemainder}</strong></p>
        <p>Временные ХП ${preview.damagePools.tempHpBefore} → ${preview.damagePools.tempHpAfter}; ХП ${preview.damagePools.hpBefore} → ${preview.damagePools.hpAfter}</p>`
      : `<p role="status">${escapeHtml(preview.reason)}</p>`;
  }
  if (draft.stage === "damage") {
    const parsed = parsePhysicalInteger(draft.rawDamage, 0, Number.MAX_SAFE_INTEGER, "Полученный урон");
    if (!parsed.ok) return `<p role="status">${escapeHtml(parsed.reason)}</p>`;
    const tempHp = Math.min(Number(state.combat?.hp?.temp ?? 0), parsed.value);
    return `<p>Урон: ${parsed.value}; временные ХП ${state.combat?.hp?.temp ?? 0} → ${Number(state.combat?.hp?.temp ?? 0) - tempHp};
      ХП ${state.combat?.hp?.current ?? "—"} → ${Math.max(0, Number(state.combat?.hp?.current ?? 0) - (parsed.value - tempHp))}</p>`;
  }
  if (["save-input", "save-consequence"].includes(draft.stage)) {
    const projection = projectSavingThrow(state, draft.stage === "save-input"
      ? { ...draft.saveDraft, amendment: null }
      : draft.saveDraft);
    if (!projection.ok) return `<p role="status">${escapeHtml(projection.reason)}</p>`;
    const amendmentSelected = Boolean(draft.saveDraft.amendment);
    const roll = projection.finalRecord;
    if (draft.stage === "save-input") {
      return `<p>${escapeHtml(roll.label)}: ${roll.chosenD20} + ${roll.totalModifier} = <strong>${roll.total}</strong>
        ${roll.dc == null ? " · Сложность не указана; требуется ответ ведущего" :
          ` · СЛ ${roll.dc}; исход: ${projection.baseOutcome === "success" ? "успех" : "провал"}`}</p>`;
    }
    if (amendmentSelected) {
      const amendment = projection.amendmentPreview;
      return `<p>Базовый итог: ${amendment.before.total} · провал. После поправки: ${roll.chosenD20} + ${roll.totalModifier} = <strong>${roll.total}</strong>.
        ${projection.finalOutcomeSource === "unresolved" ? "СЛ не указана — уточните исход у ведущего." :
          `СЛ ${roll.dc}; исход: ${projection.finalOutcome === "success" ? "успех" : "провал"}.`}
        Ци при применении: ${state.combat?.ki?.current ?? "—"} → ${Math.max(0, Number(state.combat?.ki?.current ?? 0) - 1)}; реакция не расходуется.
        ${projection.consequencePreview
          ? ` ${escapeHtml(projection.consequencePreview.ruleExplanation)} Итог к применению: <strong>${projection.consequencePreview.finalDamage}</strong>.`
          : ""}</p>`;
    }
    return `<p>Базовый исход: ${projection.baseOutcome ?? "требуется решение ведущего"}.
      ${projection.consequencePreview
        ? `${escapeHtml(projection.consequencePreview.ruleExplanation)} Итог к применению: ${projection.consequencePreview.finalDamage}.`
        : ""}</p>`;
  }
  return "";
}

export function renderIncomingCatchControls(session, state) {
  const draft = session.incomingDraft;
  if (draft.stage !== "deflect" || draft.source !== "projectile") return "";
  const preview = calculateDeflectionPreview(state, buildDeflectionParameters({
    source: draft.source, damage: draft.rawDamage, deflectRoll: draft.rawDeflectRoll,
    catchChoice: draft.catchChoice,
  }));
  if (!preview.ok || preview.rawRemainder !== 0) return "";
  return `${button("incoming-catch", draft.catchChoice === "catch" ? "✓ Поймать" : "Поймать")}
    ${button("incoming-skip-catch", draft.catchChoice === "skip" ? "✓ Не ловить" : "Не ловить")}`;
}

export function renderIncomingWorkspace(session, state) {
  const draft = session.incomingDraft;
  const derived = getDerivedStats(state);
  const title = "Входящее событие";
  const selectedTechniques = new Set(getEffectiveTechniqueIds(state));
  const deflectAvailable = state.ui?.turn?.reactionUsed !== true &&
    (["projectile", "ranged-spell"].includes(draft.source)
      ? selectedTechniques.has("ll-monk:deflect-missile")
      : selectedTechniques.has("ll-monk:deflect-strike"));
  const ebbAvailable = Number(state.profile?.level) >= 6 &&
    state.ui?.turn?.reactionUsed !== true &&
    selectedTechniques.has("base:ebb-and-flow") &&
    ["waiting", "own-turn"].includes(state.battleConsole?.current?.phase);
  const deflectTechniqueSelected = ["projectile", "ranged-spell"].includes(draft.source)
    ? selectedTechniques.has("ll-monk:deflect-missile")
    : selectedTechniques.has("ll-monk:deflect-strike");
  const deflectReactionUsed = state.ui?.turn?.reactionUsed === true;
  const deflectKiShort = draft.source !== "projectile" && Number(state.combat?.ki?.current) < 1;
  const deflectReasonText = deflectReactionUsed
    ? "Реакция уже использована в этом ходу." : "Недостаточно ци.";
  let body = "";
  let footer = "";
  if (draft.stage !== "verification" &&
      !incomingContextIsCurrent(draft, state, session.owner) && !draft.appliedReceipt) {
    draft.stage = "expired";
  }
  switch (draft.stage) {
    case "outcome":
      body = `${renderIncomingPreview(session, state)}
        <div class="incoming-verdict incoming-verdict--pending sx-rise" role="status">
          <span>Результат атаки</span>
          <strong>Попадание или промах</strong>
        </div>`;
      footer = `${button("incoming-hit", "Попал", 'class="btn btn--primary"')}
        ${button("incoming-miss", "Мимо")}`;
      break;
    case "source":
      body = `<p>Бросок атаки</p>
        <div class="incoming-source-categories">
          ${incomingSourceCategory("Вблизи: оружие или удар", "melee")}
          ${incomingSourceCategory("Дальняя: оружие", "projectile")}
          ${incomingSourceCategory("Заклинание вблизи", "melee-spell")}
          ${incomingSourceCategory("Заклинание дальнее", "ranged-spell")}
        </div>
        <p>Эффект со спасброском</p>`;
      footer = `${button("incoming-source-spell", "Бросить спасбросок", 'class="btn btn--primary"')}
        ${button("incoming-cancel", "Отмена", 'class="btn btn--link"')}`;
      break;
    case "ebb-save":
      body = `<p>Спасбросок Ловкости цели, СЛ ${derived.monk.techniqueSaveDc}.</p>
        <p class="workspace-hint" role="note">Крупнее вас: преимущество.</p>`;
      footer = `${button("incoming-ebb-save-outcome", "Успех", 'data-target-save-outcome="success"')}
        ${button("incoming-ebb-save-outcome", "Провал", 'data-target-save-outcome="failure"')}
        ${button("incoming-ebb-save-outcome", "Мастер не сказал", 'data-target-save-outcome="unknown"')}
        ${button("incoming-cancel", "Отмена", 'class="btn btn--link"')}`;
      break;
    case "miss-response":
      body = `<p>Промах не меняет ХП.</p>${["melee", "melee-spell"].includes(draft.source) && ebbAvailable
        ? '<p class="workspace-hint" role="note">Если цель крупнее вас, спасбросок Ловкости она совершает с преимуществом.</p>' : ""}`;
      footer = `${button("incoming-finish-miss", "Завершить событие")}
        ${["melee", "melee-spell"].includes(draft.source) && ebbAvailable ? button("incoming-ebb-save", "Ответить на промах вблизи · спасбросок цели") : ""}
        ${["melee", "melee-spell"].includes(draft.source) && ebbAvailable ? button("incoming-ebb-unarmed", "Ответить на промах вблизи · безоружный удар") : ""}
        ${button("incoming-cancel", "Отмена", 'class="btn btn--link"')}`;
      break;
    case "damage":
      body = `<h2>Попали · ${escapeHtml(INCOMING_SOURCE_LABELS[draft.source] ?? draft.source)}</h2>
        <p>Урон до сопротивлений</p>
        <p>КД <strong>${derived.armorClass}</strong></p>
        ${field("incomingDamage", "Полученный урон", draft.rawDamage, 'type="number" min="0" step="1" inputmode="numeric"')}
        ${draft.deflectEnabled ? `<p>Отражение включено</p>
          ${renderDiePicker({ name:"deflectRoll", label:"Кость Боевых искусств", sides:derived.monk.martialDieSides, value:draft.rawDeflectRoll ?? "" })}` : ""}
        <p class="workspace-hint" data-incoming-zero-value>Введите число больше 0</p>
        <p class="workspace-hint">Сопротивление ядом мастер применяет после отражения.</p>
        <div data-incoming-preview>${renderIncomingPreview(session, state)}</div>`;
      footer = `${button("incoming-apply-damage", "Принять урон", 'class="btn btn--primary"')}
        ${["melee", "projectile", "melee-spell", "ranged-spell"].includes(draft.source) && deflectTechniqueSelected
          ? (deflectAvailable && !deflectKiShort
            ? button("incoming-open-deflect", "Отразить")
            : `${button("incoming-open-deflect", "Отразить", "disabled")}<small class="incoming-deflect-reason">${deflectReasonText}</small>`)
          : ""}
        ${draft.source === "spell" ? button("incoming-spell-save", "Пройти спасбросок") : ""}
        ${draft.source === "spell" ? button("incoming-spell-damage", "Получить урон") : ""}
        ${draft.mode === "direct-damage" ? "" : button("incoming-cancel", "Отмена", 'class="btn btn--link"')}`;
      break;
    case "deflect":
      body = `<p>КД ${derived.armorClass}</p>
        ${field("incomingDamage", "Входящий урон", draft.rawDamage, 'type="number" min="0" step="1" inputmode="numeric"')}
        ${derived.monk.martialDieSides <= 20
          ? renderDiePicker({ name:"deflectRoll", label:"Кость Боевых искусств", sides:derived.monk.martialDieSides, value:draft.rawDeflectRoll ?? "" })
          : field("deflectRoll", "Кость Боевых искусств", draft.rawDeflectRoll ?? "", 'type="number" min="1" step="1"')}
        <div data-incoming-catch-controls>${renderIncomingCatchControls(session, state)}</div>
        <div data-incoming-preview>${renderIncomingPreview(session, state)}</div>`;
      footer = `${button("incoming-apply-deflection", "Применить отражение", 'class="btn btn--primary"')}
        ${button("incoming-back", "Назад")}${button("incoming-cancel", "Отмена")}`;
      break;
    case "spell-choice":
      body = "<p>Выберите, как разрешено заклинание.</p>";
      footer = `${button("incoming-spell-damage", "Получить урон")}
        ${button("incoming-spell-save", "Пройти спасбросок")}
        ${button("incoming-back", "Назад")}${button("incoming-cancel", "Отмена")}`;
      break;
    case "save-input":
      {
      const save = draft.saveDraft;
      const selectedD20 = save.d20InputMode === "selected";
      const abilityLabel = ABILITIES.find(([key]) => key === save.ability)?.[1] ?? save.ability;
      const breakdown = getSaraRollBreakdown(state, "saving-throw", save.ability);
      const modifierText = breakdown.ok ? ` (${signed(breakdown.totalModifier)})` : "";
      const modeFields = save.source === "spell"
        ? `<input type="hidden" data-workspace-field name="rollMode" value="advantage">`
        : renderChoice({
            name: "rollMode",
            label: "Режим броска",
            options: [["normal", "Обычный"], ["advantage", "Преимущество"], ["disadvantage", "Помеха"]],
            value: ["normal", "advantage", "disadvantage"].includes(save.rollMode) ? save.rollMode : "normal",
            layout: "grid",
            columns: 3,
          });
      const sourceFields = `${renderChoice({
        name: "saveSource",
        label: "Источник",
        options: [["spell", "Заклинание"], ["other", "Другой эффект"]],
        value: ["spell", "other"].includes(save.source) ? save.source : "other",
        layout: "grid",
        columns: 3,
      })}
      ${renderChoice({
        name: "saveAbility",
        label: "Характеристика спасброска",
        options: ABILITIES,
        value: save.ability ?? "strength",
        layout: "grid",
        columns: 3,
      })}`;
      body = `<header class="incoming-save-head"><strong>Спасбросок: ${abilityLabel}${modifierText}</strong>
        <details class="incoming-save-change" open><summary>Изменить</summary>${sourceFields}</details></header>
        ${selectedD20
          ? `${renderDiePicker({ name:"firstD20", label:"Выбранный физический к20", sides:20, value:save.firstD20 ?? "" })}
             <p>Если у вас преимущество или помеха, бросьте два к20 и введите нужный. Приложение добавит модификатор.</p>
             <input type="hidden" data-workspace-field name="d20InputMode" value="selected">
             <input type="hidden" data-workspace-field name="rollMode" value="preselected">
             <input type="hidden" data-workspace-field name="secondD20" value="">`
          : `${renderDiePicker({ name:"firstD20", label:"Первый физический к20", sides:20, value:save.firstD20 ?? "" })}
             ${modeFields}
             ${save.rollMode !== "normal" ? renderDiePicker({ name:"secondD20", label:"Второй физический к20", sides:20, value:save.secondD20 ?? "" }) : ""}`}
        ${save.source === "spell"
          ? `<p class="workspace-hint" role="note">Преимущество: Сопротивление магии. Бросьте два к20 и возьмите больший: это правило «Сопротивления магии» юань-ти.</p>`
          : ""}
        <details class="incoming-save-dc"${save.dc != null && save.dc !== "" ? " open" : ""}><summary>Если ведущий назвал сложность</summary>
          ${field("dc", "Сложность (необязательно)", save.dc ?? "", 'type="number" min="1" max="99" step="1"')}</details>
        <div data-incoming-preview>${renderIncomingPreview(session, state)}</div>`;
      footer = renderIncomingSaveFooter(session, state);
      break;
      }
    case "save-consequence":
      {
      const save = draft.saveDraft;
      const projection = projectSavingThrow(state, save);
      const decisionProjection = projectSavingThrow(state, { ...save, hasDamage: false });
      const amendmentSelected = Boolean(save.amendment);
      const canOfferAmendment = decisionProjection.ok && decisionProjection.baseOutcome === "failure" &&
        decisionProjection.amendmentAvailability?.availability === true;
      const needsFinalOutcome = decisionProjection.ok && decisionProjection.needsOutcome;
      const amendmentUnavailable = amendmentSelected &&
        (!decisionProjection.ok || !decisionProjection.amendmentPreview?.ok);
      body = `${canOfferAmendment ? button("incoming-save-amendment",
        `Дух спокойствия · +${derived.abilityModifiers.wisdom} · 1 ци`,
        'class="btn btn--primary incoming-big-button"') : ""}
        <p>Выберите последствие спасброска.</p>
        ${decisionProjection.ok && decisionProjection.finalOutcome === "unknown" ? "<p>Запись будет сохранена без исхода и без изменения ХП.</p>" : ""}
        ${amendmentSelected ? `<p>Поправка выбрана.${needsFinalOutcome ? " Уточните окончательный исход у ведущего." : " Исход рассчитан по СЛ."}</p>
          ${button("incoming-save-amendment-decline", "Не использовать")}
          ${needsFinalOutcome ? `${button("incoming-save-success", "Успех после поправки")}
          ${button("incoming-save-failure", "Провал после поправки")}
          ${button("incoming-save-unknown", "Пока неизвестно")}` : ""}
          ${save.finalOutcomeMode === "manual"
            ? button("incoming-save-auto-final", "Вернуться к расчёту по СЛ")
            : button("incoming-save-override", "Указать исход по решению ведущего")}` : ""}
        ${!amendmentSelected && save.baseOutcomeMode === "auto"
          ? button("incoming-save-override", "Указать исход по решению ведущего") : ""}
        ${!amendmentSelected && save.baseOutcomeMode === "manual"
          ? `${button("incoming-save-success", "Успех")}${button("incoming-save-failure", "Провал")}
          ${button("incoming-save-unknown", "Пока неизвестно")}
          ${button("incoming-save-auto", "Вернуться к расчёту по СЛ")}` : ""}
        ${decisionProjection.ok && decisionProjection.finalOutcome !== "unknown" ? `${button("incoming-set-no-damage", "Без урона")}
          ${button("incoming-set-has-damage", "Есть урон")}` : ""}
        ${save.hasDamage === true && decisionProjection.ok && decisionProjection.finalOutcome !== "unknown" ? `
        ${field("saveDamage", "Урон (0 допустим)", save.damage ?? "", 'type="number" min="0" step="1"')}
        <details class="incoming-damage-basis"${save.damageBasis === "full-effect" ? " open" : ""}><summary>Как считать урон</summary>
        <label>Основа урона<select data-workspace-field name="damageBasis">
          <option value="dm-final" ${save.damageBasis === "dm-final" ? "selected" : ""}>Итоговый урон от ведущего</option>
          <option value="full-effect" ${save.damageBasis === "full-effect" ? "selected" : ""}>Полный урон эффекта</option></select></label>
        ${save.damageBasis === "full-effect" ? `<label>Профиль эффекта<select data-workspace-field name="effectProfile">
          <option value="" ${save.effectProfile == null ? "selected" : ""} disabled>Выберите профиль эффекта</option>
          <option value="failure-full" ${save.effectProfile === "failure-full" ? "selected" : ""}>Полный урон при провале</option>
          <option value="save-half" ${save.effectProfile === "save-half" ? "selected" : ""}>Половина при успехе</option></select></label>` : ""}
        </details>` : ""}`;
      body += `<div data-incoming-preview>${renderIncomingPreview(session, state)}</div>`;
      footer = renderIncomingSaveFooter(session, state);
      break;
      }
    case "result":
      {
        const receipt = draft.appliedReceipt;
        const outcome = receipt?.outcome;
        const effects = outcome?.effects ?? {};
        if (receipt?.request?.kind === "completed-save") {
          const roll = effects.roll;
          const amendment = effects.amendment;
          body = `<p>Спасбросок записан: ${escapeHtml(roll?.label ?? "—")} ${roll?.total ?? "—"} ·
            ${roll?.manualOutcome ?? "исход неизвестен"}.</p>
            ${amendment ? `<p>Дух спокойствия: +${amendment.bonus} Мудрости; уплачено 1 ци
              (${amendment.kiBefore} → ${amendment.kiAfter}).</p>` : ""}
            <p>${receipt.request.outcome === "unknown"
              ? "Исход неизвестен; последствия не рассчитывались."
              : effects.consequence?.status === "applied"
                ? `Применённый урон: ${effects.consequence.finalDamage}.`
                : effects.consequence?.status === "no-damage"
                  ? "Итог: без урона (выбрано явно)." : "Последствие не применялось."}</p>
            <p>Временные ХП ${outcome?.tempHpBefore ?? "—"} → ${outcome?.tempHpAfter ?? "—"};
              ХП ${outcome?.hpBefore ?? "—"} → ${outcome?.hpAfter ?? "—"}.</p>`;
        } else {
          body = `<p>Входящее событие применено.</p>
            <p>Исходный урон: ${effects.incomingDamage ?? effects.finalDamage ?? "—"};
              уменьшение: ${effects.reduction ?? "—"}; остаток: ${effects.finalRemainder ?? effects.finalDamage ?? "—"}.</p>
            <p>Временные ХП ${outcome?.tempHpBefore ?? "—"} → ${outcome?.tempHpAfter ?? "—"};
              ХП ${outcome?.hpBefore ?? "—"} → ${outcome?.hpAfter ?? "—"}.</p>`;
        }
        body += renderConcentrationBlock(session, state);
      }
      footer = `${draft.appliedReceipt?.kind === "incoming-event"
        ? (() => {
          const effects = draft.appliedReceipt?.outcome?.effects ?? {};
          return `${effects?.techniqueResult?.canCounterattack === true
            ? button("incoming-open-counter", "Контратаковать", 'class="btn btn--primary incoming-big-button"') : ""}
            ${effects?.techniqueResult?.canCatch === true &&
              state.monk?.techniqueRuntime?.deflectContinuation?.consumed !== true
              ? button("incoming-open-return", "Вернуть снаряд · 1 ци", 'class="btn btn--primary incoming-big-button"') : ""}`;
        })() : ""}${button("incoming-close", "Закрыть")}`;
      break;
    case "reply-input":
    case "reply-damage": {
      const reply = draft.replyDraft;
      const attackPreview = previewIncomingReplyAttack(
        state, buildIncomingReplyPreviewRequest(draft, reply),
      );
      const showDamageInputs = draft.stage === "reply-damage" &&
        attackPreview.ok && attackPreview.attack.hitResult;
      body = `<section data-incoming-stage="${draft.stage}">
        <input type="hidden" data-workspace-field name="replyRollMode" value="normal">
        ${renderDiePicker({ name:"replyFirstD20", label:"Физический к20 (итог, который вы выбрали)", sides:20, value:reply.attack.firstD20 ?? "" })}
        ${field("replyTargetArmorClass", "КД цели (если известна)", reply.attack.targetArmorClass ?? "", 'type="number" min="1" max="99" step="1"')}
        <div data-incoming-reply-hit-controls>${renderIncomingReplyHitControls(session)}</div>
        ${field("replyTargetLabel", "Цель", reply.attack.targetLabel ?? "")}
        <div data-incoming-reply-damage>${showDamageInputs
          ? renderIncomingReplyDamageControls(session, state) : ""}</div>
        <div data-incoming-preview>${renderIncomingPreview(session, state)}</div>
        </section>`;
      footer = `${button("incoming-reply-submit",
        reply.replyKind === "missile-return" ? "Вернуть снаряд · 1 ци" : "Записать ответный удар",
        'class="btn btn--primary"')}
        ${button("incoming-reply-back", "Назад")}
        ${button("incoming-reply-cancel", "Отмена")}`;
      break;
    }
    case "reply-result": {
      const result = draft.appliedReceipt?.outcome ?? {};
      body = `<p>Ответный удар: ${result.hit ? "попадание" : "промах"}${result.critical ? " · критическое попадание" : ""}.</p>
        <p>Итог атаки: ${result.attackTotal ?? "—"}${result.hit ? ` · урон ${result.damageTotal}` : ""}</p>`;
      footer = button("incoming-close", "Закрыть");
      break;
    }
    case "save-recovery":
      body = "<p>Результат применён в памяти; сохранение не подтверждено.</p>";
      footer = `${button("incoming-retry-save", "Повторить сохранение")}
        ${button("incoming-close", "Закрыть")}`;
      break;
    case "verification":
      body = `<p role="alert">Результат не подтверждён: ${escapeHtml(draft.error || "проверьте состояние.")} Повторное применение заблокировано.</p>`;
      footer = `${button("incoming-verify", "Проверить receipt")}
        ${button("incoming-close", "Закрыть")}`;
      break;
    case "expired":
      body = "<p>Контекст события изменился. Просмотр доступен, применение заблокировано.</p>";
      footer = `${button("incoming-close", "Закрыть")}`;
      break;
    default:
      body = "<p>Неизвестный этап входящего события.</p>";
      footer = `${button("incoming-cancel", "Отмена")}`;
  }
  return {
    header: renderIncomingHeader(draft.stage, draft),
    body: `<section class="incoming-workspace sx-rise" data-incoming-stage="${draft.stage}">${body}</section>`,
    footer: `<div class="incoming-workspace__actions">${footer}</div>`,
    viewKey: JSON.stringify([session.workspaceSessionId, draft.stage]),
    status: draft.error,
  };
}
