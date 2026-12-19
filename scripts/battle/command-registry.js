import { getDerivedStats } from "../derived-stats.js";
import { MONK_RACIAL_SPELLS } from "../../data/monk-support-spells.js";
import { MONK_TECHNIQUE_BY_ID } from "../../data/monk-techniques.js";
import { getSaraAttackCount } from "../actions/combat-actions.js";
import { getActiveBattle, getActionBudget } from "./model.js";
import { getEffectiveSelectedTechniqueIds } from "../selectors/techniques.js";
import { ABILITY_LABELS_RU } from "../rules/core.js";
import { concentrationLabelRu } from "../presentation/ru.js";
import { getClassModule } from "../characters.js";
import { BASIC_ACTIONS } from "./basic-actions.js";

const MONK_ONLY_COMMAND_IDS = new Set([
  "mystic-regeneration", "dragonhide-belt", "flurry", "bonus-unarmed", "step-of-the-wind",
  "patient-defense", "deflect-strike", "deflect-missile", "ebb-and-flow", "opportunity-unarmed",
]);

export const BATTLE_CATEGORIES = Object.freeze([
  Object.freeze({ id: "action", label: "Действие" }),
  Object.freeze({ id: "bonus", label: "Бонусное" }),
  Object.freeze({ id: "movement", label: "Движение" }),
  Object.freeze({ id: "reaction", label: "Реакции" }),
]);

const categoryById = new Map(BATTLE_CATEGORIES.map((entry) => [entry.id, entry]));
const selectedCategories = new Map();

export function spellTitleRu(spellId) {
  return {
    "poison-spray-2014": "Ядовитые брызги",
    "animal-friendship-2014": "Дружба с животными",
    "suggestion-2014": "Внушение",
  }[spellId] ?? spellId;
}

export function hasTakenAttackAction(state) {
  const battle = getActiveBattle(state);
  const sequences = state.monk?.combatAssistant?.activeSequences ?? [];
  const eligibleSequences = sequences.filter((sequence) => sequence.kind === "attack-action" &&
    sequence.resolvedAttacks?.some((attack) =>
      attack.profileId === "unarmed" || attack.profileSnapshot?.martialArtsEligible === true) &&
    (battle?.phase === "own-turn"
      ? sequence.ownTurnId === battle.ownTurnId
      : sequence.turnMarker === Number(state.ui?.turn?.turnNumber ?? 1)));
  if (eligibleSequences.length) return true;
  const hasOrdinarySequence = sequences.some((sequence) => sequence.kind === "attack-action" &&
    sequence.resolvedAttacks?.some((attack) =>
      attack.profileId !== "unarmed" && attack.profileSnapshot?.martialArtsEligible !== true) &&
    (battle?.phase === "own-turn"
      ? sequence.ownTurnId === battle.ownTurnId
      : sequence.turnMarker === Number(state.ui?.turn?.turnNumber ?? 1)));
  if (hasOrdinarySequence) return false;
  return state.ui?.turn?.martialArtsBonusEnabled === true;
}

function isInOwnTurn(state) {
  const battle = getActiveBattle(state);
  return !battle || battle.phase === "own-turn";
}

function isReactionWindow(state) {
  const battle = getActiveBattle(state);
  return !battle || ["waiting", "own-turn"].includes(battle.phase);
}

function command(
  id,
  titleRu,
  navigationGroups,
  activationBudget,
  resourceCost,
  trigger,
  ruleReference,
  availability,
  { displaySummaryRu = null, displayCostTokens = null } = {},
) {
  const activationCostLabel = ({
    action: "Действие",
    "bonus-action": "Бонусное действие",
    reaction: "Реакция",
  })[activationBudget];
  const costWithoutActivation = activationCostLabel && resourceCost.startsWith(`${activationCostLabel} · `)
    ? resourceCost.slice(activationCostLabel.length + 3)
    : resourceCost === activationCostLabel ? "" : resourceCost;
  return Object.freeze({
    id,
    scenarioId: id,
    titleRu,
    navigationGroups: Object.freeze(navigationGroups),
    activationBudget,
    resourceCost: activationCostLabel
      ? resourceCost === activationCostLabel
        ? resourceCost
        : `${activationCostLabel} · ${resourceCost}`
      : resourceCost,
    displayCostTokens: Object.freeze(displayCostTokens ??
      [activationCostLabel, costWithoutActivation].filter(Boolean)),
    displaySummaryRu,
    trigger,
    effectiveSelectionRequirement: id.startsWith("racial-spell:")
      ? "Сохранённая запись расового заклинания"
      : id.startsWith("deflect-") || ["mystic-regeneration", "step-of-the-wind", "patient-defense"].includes(id)
        ? `Эффективно выбрана техника: ${id}`
        : null,
    parentRequirement: null,
    ruleReference,
    availability,
  });
}

function getDefinitions(state, derived, effective, budget) {
  const level = Number(state.profile?.level ?? 1);
  const selected = (id) => effective.has(id);
  const outsideBattle = !getActiveBattle(state);
  const actionAvailable = outsideBattle || budget.actionAvailable;
  const actionPhase = isInOwnTurn(state);
  const reactionPhase = isReactionWindow(state);
  const openAction = (enabled, reasonRu = "") => ({
    enabled: enabled && actionPhase,
    reasonCode: !actionPhase ? "not-own-turn" : enabled ? null : "unavailable",
    reasonRu: !actionPhase ? "Действия доступны только в свой ход." : reasonRu,
  });
  const openReaction = (enabled, reasonRu = "") => ({
    enabled: enabled && reactionPhase && budget.reactionAvailable,
    reasonCode: !reactionPhase ? "reaction-window-closed"
      : !budget.reactionAvailable ? "reaction-used" : enabled ? null : "unavailable",
    reasonRu: !reactionPhase ? "Реакция недоступна в приостановленной сцене."
      : !budget.reactionAvailable ? "Реакция уже использована в этом ходу." : reasonRu,
  });
  const racialSpells = MONK_RACIAL_SPELLS.map((spell) => {
    const saved = state.spellcasting?.racialSpells?.find((entry) =>
      entry.id === spell.id && entry.source === spell.source && entry.mode === spell.mode);
    const uses = saved?.uses;
    const hasUses = !uses || Number.isInteger(Number(uses.current)) && Number(uses.current) > 0;
    const availability = openAction(Boolean(saved) && hasUses && actionAvailable,
      !saved ? "Расовое заклинание отсутствует в активном листе."
        : !hasUses ? "Применение восстановится после долгого отдыха."
          : !actionAvailable ? "Действие уже использовано." : "");
    if (spell.concentration && state.combat?.concentration && availability.enabled) {
      availability.reasonRu = `Потребуется явно заменить концентрацию «${concentrationLabelRu(state.combat.concentration)}».`;
    }
    const saveLabel = spell.save ? ABILITY_LABELS_RU[spell.save] : null;
    const displaySummaryRu = spell.id === "animal-friendship-2014"
      ? `Подходящая змея; спасбросок Мудрости · СЛ ${derived.racialSaveDc}.`
      : spell.id === "suggestion-2014"
        ? `Цель слышит и понимает предложение; спасбросок Мудрости · СЛ ${derived.racialSaveDc}.`
        : spell.id === "poison-spray-2014"
          ? `Спасбросок ${saveLabel} цели · СЛ ${derived.racialSaveDc}. Урон 3к12 на 13 уровне (справка).`
          : saveLabel ? `Спасбросок ${saveLabel} цели · СЛ ${derived.racialSaveDc}.` : `${spell.range ?? "Условия по записи"}.`;
    const displayCostTokens = [
      "Действие",
      "Без ци",
      spell.mode === "limited-racial"
        ? `${uses?.max ?? 1}/долгий отдых · осталось ${uses?.current ?? 0}`
        : ["cantrip", "at-will-racial"].includes(spell.mode) ? "Без лимита" : null,
    ].filter(Boolean);
    return command(
      `racial-spell:${spell.id}`,
      spell.nameRu ?? spellTitleRu(spell.id),
      ["action"],
      "action",
      spell.mode === "limited-racial" ? `1 применение за долгий отдых · ${uses?.current ?? 0} осталось` : "Без расходуемого применения",
      `${spell.range ?? "Дальность по записи"} · компоненты: ${(spell.components ?? []).join(", ")} · ${spell.description}`,
      spell.description,
      availability,
      { displaySummaryRu, displayCostTokens },
    );
  });

  const step = MONK_TECHNIQUE_BY_ID.get("ll-monk:step-of-the-wind");
  const regeneration = MONK_TECHNIQUE_BY_ID.get("ll-monk:mystic-regeneration");
  const deflectStrike = MONK_TECHNIQUE_BY_ID.get("ll-monk:deflect-strike");
  const deflectMissile = MONK_TECHNIQUE_BY_ID.get("ll-monk:deflect-missile");
  const patientDefense = MONK_TECHNIQUE_BY_ID.get("ll-monk:patient-defense");
  const normalSequenceOpen = (state.monk?.combatAssistant?.activeSequences ?? []).some((sequence) =>
    sequence.kind === "attack-action" && sequence.status === "open");
  const regenerationSelected = selected("ll-monk:mystic-regeneration");
  const regenerationKi = Number(state.combat?.ki?.current);
  const regenerationKiKnown = Number.isSafeInteger(regenerationKi) && regenerationKi >= 0;
  const regenerationHasKi = regenerationKiKnown && regenerationKi >= 2;
  const regenerationReason = !regenerationSelected
    ? "Техника не выбрана или сейчас недоступна."
    : !actionAvailable ? "Действие уже использовано."
      : !regenerationKiKnown ? "Не удалось определить текущий запас ци."
        : !regenerationHasKi ? "Недостаточно ци для применения." : "";
  const belt = state.inventory?.items?.find((item) =>
    item?.id === "dragonhide-belt-plus-2");
  const beltActive = Boolean(belt?.equipped && belt?.attuned);
  const beltUses = Number(belt?.uses?.current ?? 0);
  const beltKiMax = Number(derived?.monk?.kiMaximum ?? 0);
  const beltReason = !beltActive
    ? "Пояс из драконьей кожи +2 должен быть надет и настроен."
    : beltUses <= 0
      ? "Использование пояса восстановится после долгого отдыха."
      : !actionAvailable
        ? "Действие уже использовано."
        : Number(state.combat?.ki?.current ?? 0) >= beltKiMax
          ? "Ци уже полная."
          : "";

  const isMonk = getClassModule(state.profile?.id) === "monk";
  const hasWeaponProfile = Object.keys(derived.attackProfiles ?? {}).length > 0;
  const attackAvailable = budget.actionAvailable || normalSequenceOpen;
  const definitions = [
    command("character-roll", "Проверка или спасбросок", ["action"], "none", "Без расхода",
      "Физические кости и модификаторы текущего листа; бросок не тратит действие.",
      "Личный бросок персонажа",
      { enabled: true, reasonCode: null, reasonRu: "" }),
    command("resource-correction", "Исправить ресурс вручную", ["action"], "none", "Без расхода",
      "Только исправление фактического значения в активном листе; не выдаёт расходуемые предметы.",
      "Корректировка сохранённого ресурса",
      { enabled: true, reasonCode: null, reasonRu: "" }),
    command("external-healing", "Получить лечение", ["action"], "none", "Без расхода",
      "Внешнее лечение от союзника или эффекта; не расходует действие Сары.",
      "Получение чужого лечения",
      { enabled: true, reasonCode: null, reasonRu: "" }),
    command("currency-editor", "Изменить деньги", ["action"], "none", "Без расхода",
      "Явная операция с кошельком Сары.", "Управление кошельком",
      { enabled: true, reasonCode: null, reasonRu: "" }),
    command("normal-attack", isMonk ? "Обычная безоружная атака" : "Атака оружием", ["action"], "action", `${getSaraAttackCount(state)} ${pluralAttack(getSaraAttackCount(state))}`,
      "Физический к20; попадание и урон записываются отдельно.",
      isMonk ? "Действие «Атака» · безоружный профиль" : "Действие «Атака» · экипированное оружие",
      openAction(attackAvailable && (isMonk || hasWeaponProfile),
        !isMonk && !hasWeaponProfile ? "Нет экипированного оружия." :
          attackAvailable ? "" : "Действие уже использовано.")),
    command("mystic-regeneration", "Мистическая регенерация", ["action"], "action", regeneration?.payment ?? "Стоимость не задана",
      "Техника должна быть выбрана; физическая кость Боевых искусств.", regeneration?.description ?? "",
      openAction(regenerationSelected && actionAvailable && regenerationHasKi,
        regenerationReason)),
    command("dragonhide-belt", "Ци от Пояса из драконьей кожи +2", ["action"], "action", "Без ци",
      "Надетый и настроенный пояс восстанавливает ци по броску кости Боевых искусств.",
      "Пояс из драконьей кожи +2",
      openAction(beltActive && beltUses > 0 && actionAvailable &&
        Number(state.combat?.ki?.current ?? 0) < beltKiMax, beltReason)),
    ...racialSpells,
    ...BASIC_ACTIONS.map((basic) => command(basic.id, basic.titleRu,
      ["dash", "disengage"].includes(basic.id) ? ["action", "movement"] : ["action"], "action", "Действие",
      basic.hintRu, basic.ruleRu,
      openAction(budget.actionAvailable, budget.actionAvailable ? "" : "Действие уже использовано."))),
    command("flurry", "Шквал ударов", ["bonus"], "bonus-action", "1 ци",
      "Нужно подтвердить применение; действие «Атака» заранее не требуется.", "Flurry of Blows",
      {
        enabled: level >= 2 && budget.bonusActionAvailable && Number(state.combat?.ki?.current) >= 1 && actionPhase,
        reasonCode: level < 2 ? "level"
          : !actionPhase ? "not-own-turn"
            : !budget.bonusActionAvailable ? "bonus-used"
              : Number(state.combat?.ki?.current) < 1 ? "ki" : null,
        reasonRu: level < 2 ? "Доступно со 2 уровня."
          : !actionPhase ? "Бонусное действие доступно только в свой ход."
            : !budget.bonusActionAvailable ? "Бонусное действие уже использовано."
              : Number(state.combat?.ki?.current) < 1 ? "Недостаточно ци." : "",
      }),
    command("bonus-unarmed", "Бонусный безоружный удар", ["bonus"], "bonus-action", "Без ци",
      "Требуется подтверждённое условие Martial Arts.", "Бонусная атака Martial Arts",
      {
        enabled: level >= 2 && budget.bonusActionAvailable && actionPhase && hasTakenAttackAction(state),
        reasonCode: level < 2 ? "level" : !actionPhase ? "not-own-turn" : !budget.bonusActionAvailable ? "bonus-used"
          : !hasTakenAttackAction(state) ? "attack-action-required" : null,
        reasonRu: level < 2 ? "Доступно со 2 уровня."
          : !actionPhase ? "Бонусное действие доступно только в свой ход."
            : !budget.bonusActionAvailable ? "Бонусное действие уже использовано."
              : !hasTakenAttackAction(state) ? "Сначала действие «Атака»." : "",
      }),
    command("step-of-the-wind", "Шаг ветра · Рывок или Отход", ["bonus", "movement"], "bonus-action",
      step?.payment ?? "Стоимость не задана", "Требуется выбранная эффективная техника; удваивает длину прыжка до конца хода.",
      step?.description ?? "",
      {
        enabled: selected("ll-monk:step-of-the-wind") && budget.bonusActionAvailable && actionPhase,
        reasonCode: !selected("ll-monk:step-of-the-wind") ? "not-selected"
          : !actionPhase ? "not-own-turn" : !budget.bonusActionAvailable ? "bonus-used" : null,
        reasonRu: !selected("ll-monk:step-of-the-wind") ? "Техника не выбрана или сейчас недоступна."
          : !actionPhase ? "Доступно только в свой ход."
            : !budget.bonusActionAvailable ? "Бонусное действие уже использовано." : "",
      }),
    command("patient-defense", "Терпеливая оборона", ["bonus"], "bonus-action",
      patientDefense?.payment ?? "Стоимость не задана", "Применяется только при выбранной эффективной технике.",
      patientDefense?.description ?? "",
      {
        enabled: selected("ll-monk:patient-defense") && budget.bonusActionAvailable &&
          Number(state.combat?.ki?.current) >= 1 && actionPhase,
        reasonCode: !selected("ll-monk:patient-defense") ? "not-selected"
          : !actionPhase ? "not-own-turn"
            : !budget.bonusActionAvailable ? "bonus-used"
              : Number(state.combat?.ki?.current) < 1 ? "ki" : null,
        reasonRu: !selected("ll-monk:patient-defense") ? "Техника не выбрана или сейчас недоступна."
          : !actionPhase ? "Доступно только в свой ход."
            : !budget.bonusActionAvailable ? "Бонусное действие уже использовано."
              : Number(state.combat?.ki?.current) < 1 ? "Недостаточно ци." : "",
      }),
    command("movement-reference", "Обычное перемещение", ["movement"], "movement", "Без отдельного счётчика",
      "Скорость берётся из текущих характеристик; карта и пройденное расстояние не моделируются.",
      `${derived.monk?.speedFeet ?? state.profile?.speedFeet ?? "—"} фт. · перемещение и остаток определяются за столом.`,
      { enabled: true, reasonCode: null, reasonRu: "" }),
    command("deflect-strike", "Отражение удара", ["reaction"], "reaction",
      deflectStrike?.payment ?? "Стоимость не задана", "При попадании подходящей атакой вблизи; требуется выбранная эффективная техника и физическая кость.",
      deflectStrike?.description ?? "",
      openReaction(selected("ll-monk:deflect-strike"),
        selected("ll-monk:deflect-strike") ? "" : "Техника не выбрана или сейчас недоступна.")),
    command("deflect-missile", "Отражение снарядов", ["reaction"], "reaction",
      deflectMissile?.payment ?? "Стоимость не задана", "При попадании видимой дальнобойной атакой; режим и условия снаряда подтверждаются вручную.",
      deflectMissile?.description ?? "",
      openReaction(selected("ll-monk:deflect-missile"),
        selected("ll-monk:deflect-missile") ? "" : "Техника не выбрана или сейчас недоступна.")),
    command("ebb-and-flow", "Прилив и отлив", ["reaction"], "reaction", "Без ци",
      "После промаха вблизи; выберите ответный безоружный удар или спасбросок Ловкости цели.",
      "Правило Open Hand · с 6 уровня",
      openReaction(level >= 6, level >= 6 ? "" : "Доступно с 6 уровня.")),
    command("opportunity-unarmed", "Провоцированная атака", ["reaction"], "reaction", "Без ци",
      `Подтверждение триггера игроком или ведущим: ${getSaraAttackCount(state, "reaction-unarmed")} ${pluralAttack(getSaraAttackCount(state, "reaction-unarmed"))}.`,
      "Ответный безоружный удар; не действие Attack.",
      openReaction(true)),
  ];
  return definitions.filter((entry) => isMonk ||
    !MONK_ONLY_COMMAND_IDS.has(entry.id) && !entry.id.startsWith("racial-spell:"));
}

function pluralAttack(count) {
  return count === 1 ? "удар" : "удара";
}

export function getSaraBattleCommandRegistry(state) {
  const derived = getDerivedStats(state);
  const effective = getEffectiveSelectedTechniqueIds(state);
  const budget = getActionBudget(state);
  return getDefinitions(state, derived, effective, budget);
}

export function projectSaraBattleCategories(state, categoryId = getSelectedBattleCategory(state.profile?.id)) {
  const category = categoryById.get(categoryId) ?? BATTLE_CATEGORIES[0];
  const commands = getSaraBattleCommandRegistry(state)
    .filter((entry) => entry.navigationGroups.includes(category.id));
  return { category, commands };
}

export function getSelectedBattleCategory(characterId = "sara-velaris") {
  return categoryById.has(selectedCategories.get(characterId))
    ? selectedCategories.get(characterId) : "action";
}

export function selectBattleCategory(characterId, categoryId) {
  if (!categoryById.has(categoryId)) return false;
  selectedCategories.set(characterId, categoryId);
  return true;
}
