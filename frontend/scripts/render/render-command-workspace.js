import { getDerivedStats } from "../derived-stats.js";
import { ABILITY_KEYS, SKILL_ID_META } from "../rules/core.js";
import { ABILITY_LABELS_RU, SKILL_LABELS_RU } from "../presentation/ru.js";
import { getEffectiveSelectedTechniqueIds } from "../selectors/techniques.js";
import { calculateRollConsequencePreview } from "../rolls/consequences.js";
import { calculateCharacterRoll } from "../rolls/character-roll.js";
import { getSaraRollBreakdown } from "../rolls/providers/sara-roll-breakdown.js";
import { getWorkspaceHost } from "../workspace/host.js";
import { renderTechniqueApplicationFields } from "./technique-application-form.js";
import { spellTitle } from "../presentation/ru.js";
import { POTIONS } from "../functional-mutations.js";
import { previewSaraPotion } from "../actions/sara-functional.js";
import { previewExternalHealing } from "../functional-mutations.js";
import { changeCurrency } from "../functional-mutations.js";
import { renderDiePicker, renderNumericField, renderChoice } from "./workspace-inputs.js";
import { setHeaderResultState } from "./header-result-state.js";
import { asFlag } from "../workspace/flags.js";
import { BASIC_ACTION_BY_ID } from "../battle/basic-actions.js";
import {
  CLERIC_CANTRIPS,
  MONK_TECHNIQUES,
  WARRIOR_ADEPT_STYLES,
} from "../../data/monk-techniques.js";

function escapeHtml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

function numberField(name, label, min = 1, max = null, value = "") {
  return renderNumericField({ name, label, min, max, value });
}

function renderYesNoChoice(name, label, checked = false) {
  return renderChoice({
    name,
    label,
    options: [["true", "Да"], ["false", "Нет"]],
    value: checked ? "true" : "false",
  });
}

function selectField(name, label, options, value = "") {
  return `<label class="workspace-field">${label}<select data-workspace-field="${name}"
    name="${name}" required><option value="">Выберите</option>
    ${options.map(([optionValue, title]) => `<option value="${escapeHtml(optionValue)}" ${optionValue === value ? "selected" : ""}>${escapeHtml(title)}</option>`).join("")}
    </select></label>`;
}

function renderCommandForm(session, state) {
  const id = session.scenarioId;
  const die = getDerivedStats(state).monk?.martialDieSides ?? null;
  const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  const number = (name, label, min = 1, max = null) =>
    numberField(name, label, min, max, draft[name] ?? "");
  const check = (name, label) => renderYesNoChoice(name, label, asFlag(draft[name]));
  const select = (name, label, options) => selectField(name, label, options, draft[name] ?? "");
  if (id.startsWith("potion-use:")) {
    const potion = POTIONS[session.command?.potionId];
    if (!potion) return `<p class="workspace-error" role="alert">Профиль зелья недоступен.</p>`;
    const target = draft.target ?? "self";
    const fullHp = Number(state.combat?.hp?.current) >= getDerivedStats(state).maxHitPoints;
    return `<p>Физически бросьте ${potion.dice}к4 и введите их сумму. Приложение добавит +${potion.bonus}.</p>
      ${select("target", "Кому применить", [["self", "Себе"], ["other", "Другой цели"]])}
      ${number("sum", "Сумма физических костей", potion.dice, potion.dice * 4)}
      ${target === "self" && fullHp
        ? check("intentionalWaste", "Сознательно потратить зелье без полезного лечения")
        : ""}
      <section class="workspace-entry-result workspace-damage-result" aria-live="polite">
        <span class="workspace-attack-result__label">ПРЕДПРОСМОТР</span>
        <output data-potion-healing>—</output>
        <span data-potion-summary>Введите сумму физических костей.</span>
      </section>`;
  }
  if (id === "completed-rest") {
    return `<p>Отдых считается завершённым по игровому времени. Условия отдыха и медитации подтверждаются самим игроком.</p>
      ${select("kind", "Завершённый отдых", [
        ["short", "Короткий отдых"],
        ["long", "Продолжительный отдых"],
      ])}`;
  }
  if (session.command?.restStage === "hit-die") {
    const derived = getDerivedStats(state);
    const constitution = derived.abilityModifiers.constitution;
    const roll = Number(draft.roll);
    const validRoll = Number.isInteger(roll) && roll >= 1 && roll <= Number(state.combat.hitDie);
    const hp = Number(state.combat.hp.current);
    const healing = validRoll ? Math.max(0, roll + constitution) : null;
    return `<p>Текущий запас: ${state.combat.hitDice.remaining} кость хитов к${state.combat.hitDie}. Следующая кость вводится отдельно.</p>
      ${renderDiePicker({ name:"roll", label:`Физический результат к${state.combat.hitDie}`, sides:Number(state.combat.hitDie), value:draft.roll ?? "" })}
      <section class="workspace-entry-result workspace-damage-result" aria-live="polite">
        <span>Телосложение ${constitution >= 0 ? "+" : ""}${constitution}</span>
        <span>Лечение <output data-hit-die-healing>${healing ?? "—"}</output></span>
        <span>ХП ${hp} → <output data-hit-die-hp-after>${healing == null ? "—" : Math.min(derived.maxHitPoints, hp + healing)}</output></span>
      </section>
      <p>Предпросмотр не тратит кость. Предыдущий бросок не повторяется.</p>`;
  }
  if (session.command?.restStage === "offer") {
    return `<p>Заменить одну обычную технику? Право относится только к этому завершённому отдыху.</p>`;
  }
  if (session.command?.restStage === "edit") {
    const level = Number(state.profile?.level ?? 1);
    const selected = new Set(state.monk?.ordinaryTechniqueIds ?? []);
    const additions = MONK_TECHNIQUES.filter((entry) =>
      entry.minimumMonkLevel <= level &&
      !selected.has(entry.id) &&
      !Object.values(state.monk?.signatureTechniqueSlots ?? {}).includes(entry.id));
    const selectedAdd = MONK_TECHNIQUES.find((entry) => entry.id === draft.add);
    return `<p>Выберите ровно одну обычную технику для удаления и одну для добавления.</p>
      ${select("remove", "Заменить обычную технику", (state.monk?.ordinaryTechniqueIds ?? [])
        .map((techniqueId) => [techniqueId, MONK_TECHNIQUES.find((entry) => entry.id === techniqueId)?.nameRu ?? techniqueId]))}
      ${select("add", "Новая обычная техника", additions.map((entry) => [entry.id, entry.nameRu]))}
      <div data-rest-replacement-subchoices>${renderRestReplacementSubchoices(session, state)}</div>`;
  }
  if (id.startsWith("monk-technique:")) {
    return `<p>${escapeHtml(session.command?.trigger ?? "")}</p>
      ${session.command?.technique
        ? renderTechniqueApplicationFields(session.command.technique, state, draft)
        : `<p class="workspace-error" role="alert">Параметры техники недоступны.</p>`}`;
  }
  if (id === "incoming-damage") {
    return `<p>Введите итоговый урон, полученный от ведущего. Реакция не требуется; временные ХП учитываются автоматически.</p>
      ${number("damage", "Полученный урон", 0)}`;
  }
  if (id === "external-healing") {
    return `<p>Внешнее лечение: восстанавливает ХП персонажа. Ци, действия и предметы не расходуются.</p>
      ${number("amount", "Количество полученного лечения", 0)}
      <section class="workspace-entry-result" aria-live="polite">
        <span class="workspace-attack-result__label">Предпросмотр ХП</span>
        <output data-healing-hp>—</output>
        <span data-healing-useful>Введите количество лечения.</span>
      </section>`;
  }
  if (id === "currency-editor") {
    const inventory = state.inventory ?? {};
    const known = inventory.currencyStatus !== "Не заполнено" &&
      ["cp", "sp", "ep", "gp", "pp"].every((key) =>
        Number.isSafeInteger(inventory.currency?.[key]) && inventory.currency[key] >= 0);
    const currency = known ? inventory.currency : { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    const mode = ["add", "subtract", "set"].includes(draft.mode) ? draft.mode : "set";
    return `<p>${known ? "Известный кошелёк заполнен." : "Кошелёк неизвестен: сначала установите весь баланс."}</p>
      <label class="workspace-field">Операция
        <select data-workspace-field="mode" name="mode">
          <option value="add" ${mode === "add" ? "selected" : ""}>Добавить</option>
          <option value="subtract" ${mode === "subtract" ? "selected" : ""}>Списать</option>
          <option value="set" ${mode === "set" ? "selected" : ""}>Установить баланс</option>
        </select>
      </label>
      <div class="workspace-currency-grid">
        ${[["cp", "ММ"], ["sp", "СМ"], ["ep", "ЭМ"], ["gp", "ЗМ"], ["pp", "ПМ"]].map(([key, label]) =>
          `<label class="workspace-field">${label}
            <input data-workspace-field="amount-${key}" name="amount-${key}" type="number" min="0" step="1"
              value="${escapeHtml(Object.prototype.hasOwnProperty.call(draft, `amount-${key}`)
                ? draft[`amount-${key}`]
                : mode === "set" ? currency[key] : "0")}">
          </label>`).join("")}
      </div>
      <section class="workspace-entry-result" data-currency-preview aria-live="polite">
        <span class="workspace-attack-result__label">Предпросмотр кошелька</span>
        <span data-currency-preview-summary>Проверьте суммы всех валют.</span>
      </section>`;
  }
  if (id === "character-roll") {
    const kind = draft.kind === "saving-throw" ? "saving-throw" : "ability-check";
    const selectedD20 = draft.d20InputMode === "selected";
    const rollMode = ["normal", "advantage", "disadvantage"].includes(draft.rollMode)
      ? draft.rollMode : "normal";
    const effective = getEffectiveSelectedTechniqueIds(state);
    const rollBreakdown = getSaraRollBreakdown(state, kind, draft.id);
    const selectedLabel = rollBreakdown.ok ? rollBreakdown.label.toLocaleUpperCase("ru-RU") : "ФИЗИЧЕСКИЙ БРОСОК";
    const signedModifier = (value) => (Number(value) < 0 ? `−${Math.abs(Number(value))}` : `+${Number(value)}`);
    if (session.currentStep === "roll-pick") {
      const pickTab = ["check", "save", "skill"].includes(session.pickTab)
        ? session.pickTab
        : kind === "saving-throw" ? "save"
          : draft.id && SKILL_ID_META[draft.id] ? "skill" : "check";
      const tabKind = pickTab === "save" ? "saving-throw" : "ability-check";
      const tabItems = pickTab === "skill"
        ? Object.keys(SKILL_ID_META).map((itemId) => [itemId, SKILL_LABELS_RU[itemId]])
        : ABILITY_KEYS.map((ability) => [ability, ABILITY_LABELS_RU[ability]]);
      return `${renderChoice({
        name: "rollTab",
        label: "Что бросаем",
        options: [["check", "Характеристики"], ["save", "Спасброски"], ["skill", "Навыки"]],
        value: pickTab,
        layout: "grid",
        columns: 3,
      })}
      <div class="roll-pick-options" aria-label="${pickTab === "save" ? "Спасбросок" : pickTab === "skill" ? "Навык" : "Проверка"}">
        ${tabItems.map(([itemId, label]) => {
          const item = getSaraRollBreakdown(state, tabKind, itemId);
          const text = item.ok ? `${label} ${signedModifier(item.totalModifier)}` : label;
          const validItem = pickTab === "skill"
            ? SKILL_ID_META[itemId]
            : ABILITY_KEYS.includes(itemId);
          const selected = validItem && session.pickedId === itemId;
          return `<button type="button" class="roll-pick-option${selected ? " is-current" : ""}"
            data-workspace-action="roll-pick-select" data-roll-id="${escapeHtml(itemId)}"
            ${selected ? 'aria-current="true"' : ""}>${escapeHtml(text)}</button>`;
        }).join("")}
      </div>`;
    }
    const rollTypeLabel = kind === "saving-throw"
      ? "Спасбросок"
      : draft.id && SKILL_ID_META[draft.id] ? "Навык" : "Проверка";
    const rollName = rollBreakdown.ok ? rollBreakdown.label : selectedLabel;
    const rollModifier = rollBreakdown.ok ? signedModifier(rollBreakdown.totalModifier) : "";
    const abilitySources = rollBreakdown.ok &&
      rollBreakdown.sources.some((source) => source.id === "jack-of-all-trades")
      ? rollBreakdown.sources.map((source) =>
        `<span>${escapeHtml(source.label)} <b>${signedModifier(source.value)}</b></span>`).join("")
      : "";
    return `<p class="workspace-roll-selected-label">
      <strong>${escapeHtml(rollName)}</strong> · ${escapeHtml(rollTypeLabel)}${rollModifier ? ` · ${escapeHtml(rollModifier)}` : ""}
    </p>
    <input type="hidden" data-workspace-field name="kind" value="${kind}">
    <input type="hidden" data-workspace-field name="id" value="${escapeHtml(draft.id ?? "")}">
    ${abilitySources ? `<div class="roll-modifiers">${abilitySources}</div>` : ""}
    ${selectedD20
      ? `${kind === "saving-throw"
          ? `<p class="workspace-hint" role="note">Преимущество у вас на спасброски против заклинаний («Сопротивление магии») и против состояния «Отравлен»: бросьте два к20 и введите больший.</p>`
          : `<p class="dim">Если у вас преимущество или помеха, введите тот к20, который остался.</p>`}
        <div class="workspace-entry-core">
          <div class="d20 sx-d20-grid">
            ${renderDiePicker({ name:"firstD20", label:"Выбранный физический к20", sides:20, value:draft.firstD20 ?? "" })}
          </div>
          <input type="hidden" data-workspace-field="d20InputMode" name="d20InputMode" value="selected">
          <input type="hidden" data-workspace-field="rollMode" name="rollMode" value="preselected">
          <input type="hidden" data-workspace-field="secondD20" name="secondD20" value="">
          <section class="workspace-entry-result workspace-attack-result workspace-roll-result" aria-live="polite">
            <div class="workspace-header-result" data-header-result="roll" data-tone="" aria-live="polite">
              <span class="workspace-attack-result__label" data-roll-label>${escapeHtml(selectedLabel)}</span>
              <output class="workspace-attack-result__total sx-pop" data-roll-total>—</output>
              <span class="workspace-attack-result__formula" data-roll-formula></span>
              <span class="workspace-header-result__chip" data-roll-chip></span>
            </div>
            <span class="workspace-input-message" data-roll-validation role="status"></span>
          </section>
        </div>`
      : `<input type="hidden" data-workspace-field="rollMode" name="rollMode" value="normal">
        <div class="workspace-entry-core">
          <div class="d20 sx-d20-grid">
            ${renderDiePicker({ name:"firstD20", label:"Физический к20 (итог, который вы выбрали)", sides:20, value:draft.firstD20 ?? "" })}
          </div>
          <section class="workspace-entry-result workspace-attack-result workspace-roll-result" aria-live="polite">
            <div class="workspace-header-result" data-header-result="roll" data-tone="" aria-live="polite">
              <span class="workspace-attack-result__label" data-roll-label>${escapeHtml(selectedLabel)}</span>
              <output class="workspace-attack-result__total sx-pop" data-roll-total>—</output>
              <span class="workspace-attack-result__formula" data-roll-formula></span>
              <span class="workspace-header-result__chip" data-roll-chip></span>
            </div>
            <span class="workspace-roll-result__selected" data-roll-selected></span>
            <span class="workspace-roll-result__modifiers" data-roll-modifiers></span>
            <span class="workspace-roll-result__mode" data-roll-mode-status></span>
            <span class="workspace-input-message" data-roll-validation role="status"></span>
          </section>
        </div>
        ${kind === "saving-throw"
          ? `<p class="workspace-hint" role="note">Преимущество у вас на спасброски против заклинаний («Сопротивление магии») и против состояния «Отравлен». Бросьте два к20 и введите больший.</p>`
          : ""}`}
    ${kind === "ability-check" && draft.id === "persuasion" &&
      effective.has("ll-monk:mantle-of-courtesy")
      ? `<p>«Мантия учтивости» заменит выбранный к20 уровнем монаха и стоит 1 ци.</p>
        <button type="button" class="btn btn--utility" data-workspace-action="roll-amend-mantle-preview">Записать с «Мантией учтивости» · 1 ци</button>` : ""}
    ${kind === "ability-check" && draft.id === "athletics" &&
      effective.has("ll-monk:indomitable-spirit")
      ? `${check("timingConfirmed", "Подтверждаю: ведущий ещё не объявил исход проверки Атлетики.")}
        <p>«Несокрушимый дух» добавит модификатор Мудрости к итогу и стоит 1 ци.</p>
        <button type="button" class="btn btn--utility" data-workspace-action="roll-amend-spirit-preview">Записать с «Несокрушимым духом» · 1 ци</button>` : ""}
    <p>Итог использует текущие параметры персонажа. Бросок не тратит действие или ресурс.</p>`;
  }
  if (id === "resource-correction") {
    const resources = [
      ["hp-current", "Текущие ХП"],
      ["hp-temp", "Временные ХП"],
      ["ki", "Ци"],
      ["practiced", "Отработанные удары"],
      ...(state.spellcasting?.racialSpells ?? [])
        .filter((spell) => spell.source === "racial" && spell.mode === "limited-racial" && spell.uses)
        .map((spell) => [`racial-spell:${spell.id}`, `Применения: ${spell.nameRu ?? spell.id}`]),
    ];
    return `<p>Исправляет только сохранённый ресурс персонажа. Не создаёт предметы и не выполняет действие.</p>
      ${select("resourceId", "Ресурс", resources)}
      ${number("value", "Фактическое новое значение", 0)}`;
  }
  if (id.startsWith("pending-save:")) {
    const applicationId = id.slice("pending-save:".length);
    const application = state.monk?.combatAssistant?.pendingApplications?.find((entry) =>
      entry.id === applicationId);
    if (!application) return `<p class="workspace-error" role="alert">Ожидание спасброска больше не найдено.</p>`;
    return `<p>Родительское попадание ${escapeHtml(application.parentAttackId)} · СЛ ${application.dc} · спасбросок ${escapeHtml(application.saveAbility ?? "по правилу")}.</p>
      ${application.criticalDisadvantageReminder ? `<p>${escapeHtml(application.criticalDisadvantageReminder)}</p>` : ""}
      ${application.manualTimingNote ? `<p>${escapeHtml(application.manualTimingNote)}</p>` : ""}
      ${select("outcome", "Полученный от игрока/ведущего исход", [
        ["success", "Успех"], ["failure", "Провал"], ["unknown", "Оставить неизвестным"],
      ])}`;
  }
  if (id.startsWith("pending-roll:")) {
    const rollId = id.slice("pending-roll:".length);
    const roll = state.characterRolls?.records?.find((entry) => entry.id === rollId);
    if (!roll) return `<p class="workspace-error" role="alert">Ожидающий результат спасброска больше не найден.</p>`;
    return `<p>Спасбросок ${escapeHtml(roll.label ?? roll.ability ?? "")} · результат ${roll.dcResult ? "успех" : "провал"} · урон ${escapeHtml(String(roll.incomingDamage ?? "—"))}.</p>
      ${select("resolution", "Учет последствия", [
        ["apply-to-character", "Применить к персонажу"],
        ["tracked-elsewhere", "Урон учтён вне листа"],
      ])}`;
  }
  if (id === "mystic-regeneration") {
    return `<p>Физически бросьте кость Боевых искусств. Лечение не может превысить максимум ХП; временные ХП не выдаются.</p>
      ${renderDiePicker({ name:"dieResult", label:`Физический результат к${die}`, sides:die, value:draft.dieResult ?? "" })}`;
  }
  if (id === "dragonhide-belt") {
    const ki = Number(state.combat?.ki?.current ?? 0);
    const kiMax = getDerivedStats(state).monk.kiMaximum;
    const roll = Number(draft.dieResult ?? 0);
    const preview = roll > 0 ? `Ци ${ki} -> ${Math.min(kiMax, ki + roll)} из ${kiMax}` : "Выберите физический результат кости.";
    return `<p>Один раз до рассвета: кость Боевых искусств восстанавливает ци.</p>
      ${renderDiePicker({ name:"dieResult", label:`Физический результат к${die}`, sides:die, value:draft.dieResult ?? "" })}
      <p data-belt-ki-preview>${preview}</p>`;
  }
  if (id.startsWith("racial-spell:")) {
    const spellId = id.slice("racial-spell:".length);
    const derived = getDerivedStats(state);
    const racialDc = ["poison-spray-2014", "animal-friendship-2014", "suggestion-2014"].includes(spellId)
      ? `<p>Спасбросок цели: СЛ ${derived.racialSaveDc}</p>` : "";
    return `<p>Расовое заклинание · применение и исход цели определяются вручную.</p>
      ${racialDc}
      ${session.expectedConcentration
        ? check("replaceConcentration", `Заменить текущую концентрацию «${escapeHtml(session.expectedConcentration)}».`)
        : ""}
      `;
  }
  if (id === "step-of-the-wind") {
    return `${select("mode", "Выберите вариант", [["dash", "Рывок"], ["disengage", "Отход"]])}
      <p>Прыжок удваивается до конца текущего хода; расстояние определяет ведущий.</p>
      `;
  }
  if (id === "patient-defense") {
    return `<p>Бонусное действие · 1 ци. Эффект определяется выбранной техникой.</p>
      `;
  }
  if (id === "flurry") {
    return `<p>Шквал создаёт ${Number(state.profile?.level) >= 17 ? 3 : 2} удара. 1 ци и бонусное действие расходуются при записи первого завершённого удара; при промахе оплата сохраняется.</p>
      `;
  }
  if (id === "bonus-unarmed") {
    return `<p>Один безоружный удар. Бонусное действие используется при записи завершённого результата, включая промах.</p>
      `;
  }
  if (id === "ebb-and-flow") {
    return `${select("mode", "Ответ после промаха вблизи", [
      ["unarmed", "Ответный безоружный удар"],
      ["dexterity-save", "Спасбросок Ловкости цели"],
    ])}
      `;
  }
  if (id === "opportunity-unarmed") {
    return `<p>Один безоружный удар реакцией. Выбор этой команды подтверждает подходящий триггер; это не действие «Атака» и не дополнительная атака.</p>`;
  }
  if (BASIC_ACTION_BY_ID.has(id)) {
    return `<p>${BASIC_ACTION_BY_ID.get(id).formRu}</p>
      `;
  }
  if (id === "deflect-strike") {
    return `${select("mode", "Вид входящей атаки", [
      ["weapon-melee", "Попадание рукопашным оружием"],
      ["other-melee", "Иное рукопашное попадание"],
    ])}
      ${number("incomingDamage", "Входящий урон", 0)}
      ${renderDiePicker({ name:"deflectRoll", label:`Физический результат к${die}`, sides:die, value:draft.rawDeflectRoll ?? draft.deflectRoll ?? "" })}
      ${number("finalAdjustedDamage", "Остаток после других поправок (необязательно)", 0)}
      ${select("applyDamageToSara", "Применить рассчитанный остаток к ХП?", [
        ["true", "Да, применить с учётом временных ХП"],
        ["false", "Нет, ХП учитываются отдельно"],
      ])}`;
  }
  if (id === "deflect-missile" && session.currentStep !== "missile-return") {
    return `${select("mode", "Вид входящей атаки", [
      ["weapon", "Дальнобойная атака оружием"],
      ["other-ranged", "Иная дальнобойная атака"],
    ])}
      ${number("incomingDamage", "Входящий урон", 0)}
      ${renderDiePicker({ name:"deflectRoll", label:`Физический результат к${die}`, sides:die, value:draft.rawDeflectRoll ?? draft.deflectRoll ?? "" })}
      ${check("freeHand", "Есть свободная рука")}
      ${check("physicalProjectile", "Это физический снаряд")}
      ${check("caught", "Подтверждаю попытку поймать снаряд")}
      ${select("applyDamageToSara", "Применить рассчитанный остаток к ХП?", [
        ["true", "Да, применить с учётом временных ХП"],
        ["false", "Нет, ХП учитываются отдельно"],
      ])}
      <p>Режим «иное дальнобойное» доступен только на условиях техники; возврат стоит отдельно 1 ци.</p>`;
  }
  if (session.currentStep === "missile-return") {
    return `<p>Вернуть снаряд — отдельное продолжение той же реакции, стоимость 1 ци. Профиль возвращённого снаряда не включает бонус Амулета.</p>
      ${renderDiePicker({ name:"attackRoll", label:"Физический результат к20", sides:20, value:draft.attackRoll ?? "" })}
      ${number("targetArmorClass", "КД цели (если известна)", 1, 99)}
      <label class="workspace-field">Если КД неизвестна
        <select data-workspace-field="dmHitResult" name="dmHitResult">
          <option value="">Не выбрано</option>
          <option value="hit" ${draft.dmHitResult === "hit" ? "selected" : ""}>Попадание</option>
          <option value="miss" ${draft.dmHitResult === "miss" ? "selected" : ""}>Промах</option>
        </select>
      </label>
      ${check("proficiencyConfirmed", "Подтверждаю владение простым оружием для возврата.")}`;
  }
  return `<p>Для этого сценария ещё не подключена форма ввода.</p>`;
}

function getRollPreviewInput(draft) {
  return {
    kind: draft.kind,
    id: draft.id,
    d20InputMode: draft.d20InputMode,
    rollMode: draft.rollMode,
    firstD20: draft.firstD20,
    secondD20: draft.secondD20,
    spellSaveSource: draft.spellSaveSource === "spell" || draft.spellSaveSource === true,
    advantageReason: draft.advantageReason,
    disadvantageReason: draft.disadvantageReason,
  };
}

function formatRollModifier(value) {
  return value >= 0 ? `+${value}` : `−${Math.abs(value)}`;
}

export function renderWorkspaceRollPreview(session, state) {
  const root = getWorkspaceHost();
  if (!root || session.currentStep !== "command-input" || session.scenarioId !== "character-roll") return;
  const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  const breakdown = getSaraRollBreakdown(state, draft.kind, draft.id);
  const preview = breakdown.ok
    ? calculateCharacterRoll(getRollPreviewInput(draft), breakdown, { criticalRule: true })
    : { ok: false, reason: breakdown.reason };
  session.rollPreviewValid = preview.ok;
  const totalNode = root.querySelector("[data-roll-total]");
  const formulaNode = root.querySelector("[data-roll-formula]");
  const selectedNode = root.querySelector("[data-roll-selected]");
  const modifiersNode = root.querySelector("[data-roll-modifiers]");
  const modeNode = root.querySelector("[data-roll-mode-status]");
  const validationNode = root.querySelector("[data-roll-validation]");
  const labelNode = root.querySelector("[data-roll-label]");
  const modeLabels = {
    normal: "Обычный бросок",
    advantage: "Преимущество",
    disadvantage: "Помеха",
  };
  if (labelNode) labelNode.textContent = breakdown.ok
    ? breakdown.label.toLocaleUpperCase("ru-RU") : "ФИЗИЧЕСКИЙ БРОСОК";
  if (totalNode) totalNode.textContent = preview.ok ? String(preview.total) : "—";
  if (formulaNode) {
    formulaNode.textContent = preview.ok
      ? preview.naturalRule
        ? "без модификаторов"
        : `${preview.chosenD20} ${formatRollModifier(preview.totalModifier)} = ${preview.total}`
      : "";
  }
  const naturalSuccess = preview.ok && preview.naturalRule === "critical-success";
  const naturalFailure = preview.ok && preview.naturalRule === "critical-failure";
  setHeaderResultState(root, "roll", naturalSuccess ? "КРИТ · УСПЕХ" : naturalFailure ? "КРИТ · ПРОВАЛ" : "",
    naturalSuccess ? "crit" : naturalFailure ? "fail" : "",
  );

  if (selectedNode) {
    selectedNode.textContent = preview.ok
      ? `Выбрана кость ${preview.chosenD20}${preview.rawD20Rolls.length > 1
        ? ` из ${preview.rawD20Rolls.join(" и ")}` : ""}.` : "";
  }
  if (modifiersNode) {
    modifiersNode.textContent = breakdown.ok
      ? breakdown.sources.map((source) =>
        `${source.label} ${formatRollModifier(source.value)}`).join(" · ") : "";
  }
  if (modeNode) {
    const reason = draft.rollMode === "advantage"
      ? draft.advantageReason : draft.rollMode === "disadvantage" ? draft.disadvantageReason : "";
    modeNode.textContent = `${modeLabels[draft.rollMode] ?? "Выберите режим броска."}${reason ? ` · ${reason}` : ""}`;
  }
  if (validationNode) {
    validationNode.textContent = preview.ok
      ? "Выберите исход после ответа ведущего." : preview.reason;
    validationNode.dataset.state = preview.ok ? "ready" : "invalid";
  }
  for (const button of root.querySelectorAll(
    '[data-workspace-action="record-roll"], [data-workspace-action$="-preview"]',
  )) {
    button.disabled = !preview.ok || session.submitting || session.appliedUnsaved;
  }
  const mantleButton = root.querySelector('[data-workspace-action="roll-amend-mantle-preview"]');
  if (mantleButton) {
    const ki = Number(state.combat?.ki?.current ?? 0);
    mantleButton.disabled = !preview.ok || session.submitting || session.appliedUnsaved ||
      !Number.isInteger(preview.chosenD20) || preview.chosenD20 >= Number(state.profile.level) ||
      ki < 1 || Boolean(preview.naturalRule);
  }
  const spiritButton = root.querySelector('[data-workspace-action="roll-amend-spirit-preview"]');
  if (spiritButton) {
    spiritButton.disabled = !preview.ok || session.submitting || session.appliedUnsaved ||
      draft.timingConfirmed !== true || Number(state.combat?.ki?.current ?? 0) < 1 ||
      Boolean(preview.naturalRule);
  }
}

export function renderRestReplacementSubchoices(session, state) {
  const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  const selected = MONK_TECHNIQUES.find((entry) => entry.id === draft.add);
  if (selected?.id === "ll-monk:warrior-adept") {
    return selectField("styleId", "Стиль для «Воинского адепта»",
      WARRIOR_ADEPT_STYLES.map((style) => [style.id, style.name]), draft.styleId ?? "");
  }
  if (selected?.id === "ll-monk:divine-light") {
    const first = selectField("cantrip1", "Заговор «Сияния божества» 1",
      CLERIC_CANTRIPS.map((spell) => [spell.id, spellTitle(spell.name)]), draft.cantrip1 ?? "");
    const second = selectField("cantrip2", "Заговор «Сияния божества» 2",
      CLERIC_CANTRIPS.map((spell) => [spell.id, spellTitle(spell.name)]), draft.cantrip2 ?? "");
    return first + second;
  }
  return "";
}

export function updateRestReplacementSubchoices(session, state, { refreshFields = false } = {}) {
  const root = getWorkspaceHost();
  const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  if (refreshFields) {
    const region = root?.querySelector("[data-rest-replacement-subchoices]");
    if (region) region.innerHTML = renderRestReplacementSubchoices(session, state);
    return;
  }
  const second = root?.querySelector('[data-workspace-field="cantrip2"]');
  if (!second) return;
  const legalIds = CLERIC_CANTRIPS.map((spell) => spell.id)
    .filter((id) => id !== draft.cantrip1);
  if (draft.cantrip2 && !legalIds.includes(draft.cantrip2)) {
    draft.cantrip2 = "";
    second.value = "";
  }
  const existing = new Set([...(second.options ?? [])].map((option) => option.value));
  for (const spell of CLERIC_CANTRIPS) {
    if (!existing.has(spell.id) && second.ownerDocument?.createElement) {
      const option = second.ownerDocument.createElement("option");
      option.value = spell.id;
      option.textContent = spellTitle(spell.name);
      second.append(option);
    }
  }
  for (const option of second.options ?? []) {
    if (option.value) option.disabled = !legalIds.includes(option.value);
  }
}

export function renderWorkspaceExternalHealingPreview(session, state) {
  const root = getWorkspaceHost();
  if (session.currentStep !== "command-input" ||
      session.scenarioId !== "external-healing") return;
  const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  const hpOutput = root?.querySelector?.("[data-healing-hp]");
  const usefulOutput = root?.querySelector?.("[data-healing-useful]");
  const raw = draft.amount ?? "";
  if (raw === "" || !/^\d+$/.test(String(raw).trim()) ||
      !Number.isSafeInteger(Number(raw))) {
    if (hpOutput) hpOutput.textContent = "ХП —";
    if (usefulOutput) usefulOutput.textContent = "Введите неотрицательное целое число ХП.";
    return;
  }
  try {
    const preview = previewExternalHealing(state, draft.amount ?? "", getDerivedStats);
    if (hpOutput) hpOutput.textContent = `ХП ${preview.hpBefore} → ${preview.hpAfter} из ${preview.maxHp}`;
    if (usefulOutput) usefulOutput.textContent = `Полезное лечение: ${preview.usefulHealing} ХП.`;
  } catch (error) {
    if (hpOutput) hpOutput.textContent = "ХП —";
    if (usefulOutput) usefulOutput.textContent = "Введите корректное количество лечения.";
  }
}

export function renderWorkspaceCurrencyPreview(session, state) {
  const root = getWorkspaceHost();
  if (session.currentStep !== "command-input" ||
      session.scenarioId !== "currency-editor") return;
  const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  const summary = root?.querySelector?.("[data-currency-preview-summary]");
  const amounts = Object.fromEntries(["cp", "sp", "ep", "gp", "pp"].map((key) =>
    [key, draft[`amount-${key}`] ?? ""]));
  for (const [key, raw] of Object.entries(amounts)) {
    if (raw === "" || !/^\d+$/.test(String(raw).trim()) ||
        !Number.isSafeInteger(Number(raw))) {
      session.currencyPreviewValid = false;
      if (summary) summary.textContent = `Введите неотрицательное целое число для валюты ${key.toUpperCase()}.`;
      return;
    }
  }
  try {
    const preview = changeCurrency(structuredClone(state), {
      id: "currency-preview",
      mode: draft.mode ?? "set",
      amounts,
    });
    session.currencyPreviewValid = true;
    const labels = { cp: "ММ", sp: "СМ", ep: "ЭМ", gp: "ЗМ", pp: "ПМ" };
    if (summary) summary.textContent = ["cp", "sp", "ep", "gp", "pp"].map((key) =>
      `${labels[key]} ${preview.outcome.before?.[key] ?? "—"} → ${preview.outcome.after[key]}`).join(" · ");
  } catch (error) {
    session.currencyPreviewValid = false;
    if (summary) summary.textContent = draft.mode === "set"
      ? "Установите допустимый баланс всех пяти валют."
      : "Недостаточно монет или сумма некорректна.";
  }
}

export function renderWorkspaceHitDiePreview(session, state) {
  const root = getWorkspaceHost();
  if (!root || session.currentStep !== "command-input" ||
      session.command?.restStage !== "hit-die") return;
  const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  const healingOutput = root.querySelector("[data-hit-die-healing]");
  const hpOutput = root.querySelector("[data-hit-die-hp-after]");
  if (!healingOutput || !hpOutput) return;
  const sides = Number(state.combat?.hitDie);
  const roll = Number(draft.roll);
  const valid = Number.isInteger(roll) && roll >= 1 && roll <= sides;
  const con = Number(getDerivedStats(state).abilityModifiers.constitution);
  const hp = Number(state.combat?.hp?.current);
  const healing = valid ? Math.max(0, roll + con) : null;
  healingOutput.textContent = healing == null ? "—" : String(healing);
  hpOutput.textContent = healing == null
    ? "—" : String(Math.min(getDerivedStats(state).maxHitPoints, hp + healing));
}

export function renderWorkspacePotionPreview(session, state) {
  const root = getWorkspaceHost();
  if (!root || session.currentStep !== "command-input" ||
      !session.scenarioId?.startsWith("potion-use:")) return;
  const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  const output = root.querySelector("[data-potion-healing]");
  const summary = root.querySelector("[data-potion-summary]");
  if (!output || !summary) return;
  if (!Object.prototype.hasOwnProperty.call(draft, "target") || !draft.target) {
    output.textContent = "—";
    summary.textContent = "Выберите цель зелья.";
    summary.dataset.state = "invalid";
    return;
  }
  try {
    const result = previewSaraPotion(state, {
      potionId: session.command.potionId,
      itemId: session.command.itemId,
      target: draft.target,
      sum: draft.sum,
      intentionalWaste: draft.intentionalWaste === true,
    });
    output.textContent = `+${result.healing} ХП`;
    summary.textContent = result.target === "self"
      ? `ХП ${result.hpBefore} → ${result.hpAfter}; полезное лечение ${result.usefulHealing}.`
      : `Потенциальное лечение другой цели: ${result.healing} ХП; ХП Сары не меняются.`;
    summary.dataset.state = "ready";
  } catch (error) {
    output.textContent = "—";
    summary.textContent = error?.message ?? "Некорректный ввод.";
    summary.dataset.state = "invalid";
  }
}

export function renderWorkspaceConsequencePreview(session, state) {
  const root = getWorkspaceHost();
  if (!root || session.currentStep !== "roll-result" ||
      session.rollRecord?.consequence?.status !== "awaiting-damage-input") return;
  const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  const preview = calculateRollConsequencePreview(session.rollRecord, state, {
    damage: draft.damage,
    damageBasis: draft.damageBasis,
    effectProfile: draft.effectProfile,
  });
  const totalNode = root.querySelector("[data-consequence-total]");
  const ruleNode = root.querySelector("[data-consequence-rule]");
  const hpNode = root.querySelector("[data-consequence-hp]");
  if (totalNode) totalNode.textContent = preview.ok ? String(preview.finalDamage) : "—";
  if (ruleNode) ruleNode.textContent = preview.ok ? preview.ruleExplanation : preview.reason;
  if (hpNode) {
    hpNode.textContent = preview.ok
      ? `ХП ${preview.hpBefore} → ${preview.hpAfter} · временные ХП ${preview.tempHpBefore} → ${preview.tempHpAfter}`
      : "";
  }
}

function rollOutcomeButtons(action, disabled = false) {
  return `<button type="button" class="btn btn--utility" data-workspace-action="${action}"
      data-roll-outcome="failure" ${disabled ? "disabled" : ""}>Провал</button>
    <button type="button" class="btn btn--primary" data-workspace-action="${action}"
      data-roll-outcome="success" ${disabled ? "disabled" : ""}>Успех</button>`;
}

function renderConsequenceInput(record, state, session) {
  const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  const savingThrow = record.kind === "saving-throw";
  const input = {
    damage: draft.damage ?? "",
    damageBasis: draft.damageBasis ?? (savingThrow ? "full-effect" : "dm-final"),
    effectProfile: draft.effectProfile ?? "",
  };
  const preview = calculateRollConsequencePreview(record, state, input);
  return `<form class="workspace-roll-consequence" data-workspace-form="roll-consequence" novalidate>
      ${savingThrow
        ? `${selectField("damageBasis", "Основа урона", [
          ["dm-final", "Уже итоговый урон от мастера"],
          ["full-effect", "Полный урон эффекта"],
        ], input.damageBasis)}
          ${input.damageBasis === "full-effect" ? selectField("effectProfile", "Профиль полного урона", [
            ["failure-full", "Урон только при провале"],
            ["save-half", "Спасбросок для половины урона"],
          ], input.effectProfile) : "<p>Будет применён указанный итоговый урон без дополнительного уменьшения.</p>"}`
        : `<p>Для проверки укажите только итоговый урон, сообщённый ведущим; защита спасброска не применяется.</p>
          <input type="hidden" data-workspace-field="damageBasis" name="damageBasis" value="dm-final">`}
      <div class="workspace-entry-core">
        <div class="workspace-entry-fields">
          ${numberField("damage", savingThrow && input.damageBasis === "full-effect"
            ? "Полный урон эффекта" : "Итоговый урон по хитам", 0, null, input.damage)}
        </div>
        <section class="workspace-entry-result workspace-damage-result workspace-consequence-preview" aria-live="polite">
        <span class="workspace-attack-result__label">УРОН ПО ХИТАМ</span>
        <output class="workspace-damage-result__total" data-consequence-total>${preview.ok ? preview.finalDamage : "—"}</output>
        <span class="workspace-consequence-preview__rule" data-consequence-rule>${escapeHtml(preview.ok ? preview.ruleExplanation : preview.reason)}</span>
        <span data-consequence-hp>${preview.ok
          ? `ХП ${preview.hpBefore} → ${preview.hpAfter} · временные ХП ${preview.tempHpBefore} → ${preview.tempHpAfter}` : ""}</span>
        </section>
      </div>
    </form>`;
}

export function renderCommandWorkspace(session, state) {
  const derived = getDerivedStats(state);
  const canSpend = session.command?.availability?.canSpend === true;
  let title = session.command?.titleRu ?? "Боевое действие";
  let stepLabel = session.stepLabel ?? "Подтверждение и ввод физических результатов";
  if (session.workspaceType === "command" && session.scenarioId === "character-roll") {
    if (session.currentStep === "roll-pick") {
      title = "Бросок персонажа";
      stepLabel = "Выберите проверку, спасбросок или навык";
    } else if (session.currentStep === "command-input") {
      const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
      const kind = draft.kind === "saving-throw" ? "saving-throw" : "ability-check";
      const breakdown = getSaraRollBreakdown(state, kind, draft.id);
      const rollName = breakdown.ok ? breakdown.label : "Физический бросок";
      const rollType = kind === "saving-throw"
        ? "Спасбросок"
        : draft.id && SKILL_ID_META[draft.id] ? "Навык" : "Проверка";
      const modifier = (value) => (Number(value) < 0
        ? `−${Math.abs(Number(value))}` : `+${Number(value)}`);
      title = rollName;
      stepLabel = `${rollType}${breakdown.ok ? ` · модификатор ${modifier(breakdown.totalModifier)}` : ""}`;
    }
  }
  const unavailableReason = session.command?.availability?.enabled
    ? "" : session.command?.availability?.reasonRu ?? "Команда больше недоступна.";
  const isTechniqueApplication = session.scenarioId?.startsWith("monk-technique:");
  const navMarkup = session.scenarioId === "character-roll"
    ? session.currentStep === "command-input" && session.fromPick === true
      ? `<button type="button" class="btn btn--utility" data-workspace-action="back">Назад</button>
        <button type="button" class="btn btn--utility" data-workspace-action="close">Закрыть</button>`
      : `<button type="button" class="btn btn--utility" data-workspace-action="close">Закрыть</button>`
    : `<button type="button" class="btn btn--utility" data-workspace-action="back">Назад</button>
      <button type="button" class="btn btn--utility" data-workspace-action="close">Закрыть</button>`;
  const header = `<div class="workspace-nav">${navMarkup}</div>
    <div><h2 id="workspaceDialogTitle" tabindex="-1" data-workspace-title>${escapeHtml(title)}</h2>
      <p>${escapeHtml(stepLabel)}</p></div>
    <div class="workspace-resources">
      <span>ХП <b data-workspace-hp>${state.combat?.hp?.current ?? "—"}/${derived.maxHitPoints}</b></span>
      ${Number.isInteger(state.combat?.ki?.current) ? `<span>Ци <b data-workspace-ki>${state.combat.ki.current}</b></span>` : ""}
    </div>`;
  const body = session.currentStep === "confirm-close"
    ? `<section class="workspace-close-confirmation">
        <p>${session.dirty
          ? "Этот ввод ещё не записан и будет потерян, если закрыть панель."
          : "Закрыть рабочую панель?"}</p>
        ${session.error ? `<p class="workspace-error" role="alert">${escapeHtml(session.error)}</p>` : ""}
      </section>`
    : session.currentStep === "roll-pick" && session.scenarioId === "character-roll"
      ? `<form data-workspace-form="roll-pick" novalidate>${renderCommandForm(session, state)}
          ${session.error ? `<p class="workspace-error" role="alert">${escapeHtml(session.error)}</p>` : ""}
        </form>`
    : session.currentStep === "command-input"
    ? `<form data-workspace-form="command" novalidate>${renderCommandForm(session, state)}
        ${unavailableReason ? `<p class="workspace-error" role="status">${escapeHtml(unavailableReason)}</p>` : ""}
        ${session.error ? `<p class="workspace-error" role="alert">${escapeHtml(session.error)}</p>` : ""}
      </form>`
    : session.currentStep === "missile-return"
      ? `<form data-workspace-form="missile-return" novalidate>${renderCommandForm(session, state)}
          ${session.error ? `<p class="workspace-error" role="alert">${escapeHtml(session.error)}</p>` : ""}
        </form>`
    : session.currentStep === "roll-result"
      ? renderRollResult(session, state)
    : `<p role="status">${escapeHtml(session.resultMessage ?? "Результат записан.")}</p>
      ${session.error ? `<p class="workspace-error" role="alert">${escapeHtml(session.error)}</p>` : ""}`;
  const footer = session.currentStep === "roll-pick" && session.scenarioId === "character-roll"
    ? ""
    : session.currentStep === "confirm-close"
    ? `<button type="button" class="btn btn--utility" data-workspace-action="stay">Остаться</button>
      <button type="button" class="btn btn--primary" data-workspace-action="confirm-close"
        ${session.appliedUnsaved ? "disabled" : ""}>${session.dirty ? "Закрыть без применения" : "Закрыть"}</button>`
    : session.currentStep === "command-input" && isTechniqueApplication
    ? `<button type="button" class="btn btn--primary" data-workspace-action="apply-command"
        ${session.submitting || session.appliedUnsaved || unavailableReason ? "disabled" : ""}>Применить · ${escapeHtml(session.command?.resourceCost ?? "по правилу")}</button>`
    : session.currentStep === "command-input" && session.command?.restStage === "offer"
      ? `<button type="button" class="btn btn--utility" data-workspace-action="decline-rest-replacement"
          ${session.submitting || session.appliedUnsaved ? "disabled" : ""}>Нет, завершить отдых</button>
        <button type="button" class="btn btn--primary" data-workspace-action="edit-rest-replacement"
          ${session.submitting || session.appliedUnsaved ? "disabled" : ""}>Да, выбрать технику</button>`
    : session.currentStep === "command-input" && session.command?.restStage === "hit-die"
      ? `<button type="button" class="btn btn--utility" data-workspace-action="finish-short-rest"
          ${session.submitting || session.appliedUnsaved ? "disabled" : ""}>Закончить лечение</button>
        <button type="button" class="btn btn--primary" data-workspace-action="apply-command"
          ${session.submitting || session.appliedUnsaved || !canSpend ? "disabled" : ""}>Потратить кость хитов</button>`
    : session.currentStep === "command-input" && session.command?.restStage === "edit"
      ? `<button type="button" class="btn btn--utility" data-workspace-action="cancel-rest-replacement"
          ${session.submitting || session.appliedUnsaved ? "disabled" : ""}>Назад к предложению</button>
        <button type="button" class="btn btn--primary" data-workspace-action="apply-command"
          ${session.submitting || session.appliedUnsaved || unavailableReason ? "disabled" : ""}>Применить замену</button>`
    : session.currentStep === "command-input" && session.scenarioId === "character-roll"
    ? renderCharacterRollFooter(session)
    : session.currentStep === "command-input"
    ? `<button type="button" class="btn btn--primary" data-workspace-action="apply-command"
        ${session.submitting || session.appliedUnsaved || unavailableReason ||
          (session.scenarioId === "currency-editor" &&
            session.currencyPreviewValid !== true) ? "disabled" : ""}>${session.scenarioId?.startsWith("potion-use:")
          ? "Применить зелье · записать итог" : "Подтвердить и записать"}</button>`
    : session.currentStep === "missile-return"
      ? `<button type="button" class="btn btn--primary" data-workspace-action="submit-missile-return"
          ${session.submitting || session.appliedUnsaved ? "disabled" : ""}>Вернуть снаряд · 1 ци</button>`
    : session.currentStep === "roll-result"
      ? renderRollFooter(session)
    : session.canReturnMissile
        ? `<button type="button" class="btn btn--primary" data-workspace-action="return-missile">Решить: вернуть пойманный снаряд · 1 ци</button>
          <button type="button" class="btn btn--utility" data-workspace-action="decline-return-missile">Не возвращать снаряд</button>`
        : session.canDeflectCounter
          ? `<button type="button" class="btn btn--primary" data-workspace-action="deflect-counter">Ответить одним безоружным ударом · та же реакция</button>
            <button type="button" class="btn btn--utility" data-workspace-action="done">Завершить без ответа</button>`
    : `<button type="button" class="btn btn--primary" data-workspace-action="done">Готово</button>`;
  const retry = session.appliedUnsaved
    ? `<section class="workspace-error" role="alert"><strong>Результат применён, но не сохранён</strong>
      <p>Повторное применение отключено. Повторите сохранение.</p></section>
      <button type="button" class="btn btn--utility" data-workspace-action="retry-save">Повторить сохранение</button>` : "";
  return { header, body, footer: session.appliedUnsaved ? retry : footer };
}

function renderRollResult(session, state) {
  const record = session.rollRecord;
  if (!record) return `<p class="workspace-error" role="alert">Запись броска не найдена в текущем состоянии.</p>`;
  const consequenceStatus = record.consequence?.status ?? null;
  const oldPending = consequenceStatus === "pending";
  const awaitingOutcome = consequenceStatus === "awaiting-outcome";
  const awaitingDamageDecision = consequenceStatus === "awaiting-damage-decision";
  const awaitingDamageInput = consequenceStatus === "awaiting-damage-input";
  const outcome = record.manualOutcome ??
    (typeof record.dcResult === "boolean" ? record.dcResult ? "success" : "failure" : null);
  const outcomeLabel = outcome === "success" ? "Успех" : outcome === "failure" ? "Провал" : "Ожидает ответа ведущего";
  const applied = consequenceStatus === "applied";
  const consequence = record.consequence ?? {};
  const previewInput = awaitingDamageInput ? renderConsequenceInput(record, state, session) : "";
  const abilityConsequenceOption = record.kind === "ability-check" && outcome &&
    consequenceStatus == null
    ? `<p>Последствие не задано автоматически. Если ведущий назвал урон, его можно учесть отдельно.</p>` : "";
  const amendmentCorrectionWarning = consequence.outcomeCorrectedAfterApplication
    ? `<p class="workspace-warning">Исход исправлен после применения урона. ХП не пересчитаны; при необходимости исправьте их вручную.</p>` : "";
  const outcomeCorrection = outcome
    ? session.correctingOutcome
      ? `<section class="workspace-roll-outcome-correction" aria-label="Исправление исхода">
          <p>Исправление не перебрасывает кости и не пересчитывает уже применённые ХП.</p>
          ${rollOutcomeButtons("roll-outcome", session.submitting || session.appliedUnsaved)}
          <button type="button" class="btn btn--utility" data-workspace-action="roll-cancel-outcome">Не менять</button>
        </section>`
      : `<button type="button" class="btn btn--utility" data-workspace-action="roll-edit-outcome"
          ${session.submitting || session.appliedUnsaved ? "disabled" : ""}>Исправить исход</button>`
    : "";
  return `<section class="workspace-roll-record">
      <p class="workspace-roll-record__outcome" role="status">Исход от ведущего: <strong>${outcomeLabel}</strong></p>
      <div class="workspace-attack-result">
        <span class="workspace-attack-result__label">${escapeHtml(record.label ?? "Итог броска")}</span>
        <output class="workspace-attack-result__total">${escapeHtml(String(record.total))}</output>
        <span class="workspace-attack-result__formula">${record.rawD20Rolls.join(" и ")} ${formatRollModifier(record.totalModifier)} = ${record.total}</span>
        <span>Выбран к20: ${record.chosenD20} · ${record.rollMode === "advantage" ? "преимущество" : record.rollMode === "disadvantage" ? "помеха" : "обычный бросок"}${record.advantageReason || record.disadvantageReason
          ? ` · причина: ${escapeHtml(record.rollMode === "advantage" ? record.advantageReason : record.disadvantageReason)}` : ""}</span>
      </div>
      ${record.dc == null ? "" : `<p>СЛ ${record.dc} · ${outcomeLabel}.</p>`}
      ${outcomeCorrection}
      ${awaitingDamageDecision ? `<section class="workspace-post-hit"><h3>Есть урон по хитам?</h3>
        <p>Успех спасброска сам по себе не означает отсутствие урона.</p></section>` : ""}
      ${awaitingOutcome ? `<p role="status">Исход ещё не получен. Запись сохранена и может быть продолжена позже.</p>` : ""}
      ${oldPending ? `<p>Исторический профиль: ${escapeHtml(String(record.consequenceProfile))} · урон ${escapeHtml(String(record.incomingDamage ?? "—"))}.</p>` : ""}
      ${awaitingDamageInput ? previewInput : ""}
      ${abilityConsequenceOption}
      ${applied ? `<section class="workspace-roll-consequence-result" role="status">
        <strong>Урон применён: ${escapeHtml(String(consequence.finalDamage ?? consequence.calculatedDamage ?? 0))}</strong>
        <p>${escapeHtml(consequence.ruleExplanation ?? "")}</p>
        <p>ХП ${consequence.hpBefore ?? "—"} → ${consequence.hpAfter ?? "—"} · временные ХП ${consequence.tempHpBefore ?? "—"} → ${consequence.tempHpAfter ?? "—"}.</p>
      </section>` : ""}
      ${consequenceStatus === "resolved-none" ? `<p class="workspace-roll-consequence-result" role="status">Отмечено: урона по хитам нет. Решение сохранено.</p>` : ""}
      ${consequenceStatus === "tracked-elsewhere" ? `<p class="workspace-roll-consequence-result" role="status">Последствие учтено вне листа; на ХП листа не повлияло.</p>` : ""}
      ${amendmentCorrectionWarning}
      ${session.appliedUnsaved ? `<section class="workspace-error" role="alert"><strong>Результат применён, но не сохранён</strong><p>Повторное применение отключено. Повторите сохранение.</p></section>` : ""}
      ${session.error ? `<p class="workspace-error" role="alert">${escapeHtml(session.error)}</p>` : ""}
    </section>`;
}

function renderCharacterRollFooter(session) {
  const disabled = session.submitting || session.appliedUnsaved || session.rollPreviewValid !== true;
  return `<button type="button" class="btn btn--primary primary" data-workspace-action="record-roll"
      data-roll-outcome="unknown" ${disabled ? "disabled" : ""}>Записать бросок</button>`;
}

function renderRollFooter(session) {
  const record = session.rollRecord;
  const status = record?.consequence?.status;
  const disabled = session.submitting || session.appliedUnsaved;
  if (!record) return `<button type="button" class="btn btn--utility" data-workspace-action="done">Готово</button>`;
  if (status === "awaiting-outcome" ||
      record.manualOutcome == null && record.dcResult == null) {
    return `<button type="button" class="btn btn--utility" data-workspace-action="done">Готово</button>`;
  }
  if (status === "awaiting-damage-decision") {
    return `<button type="button" class="btn btn--utility" data-workspace-action="roll-no-damage" ${disabled ? "disabled" : ""}>Нет урона</button>
      <button type="button" class="btn btn--primary" data-workspace-action="roll-has-damage" ${disabled ? "disabled" : ""}>Есть урон</button>`;
  }
  if (status === "awaiting-damage-input") {
    return `<button type="button" class="btn btn--primary" data-workspace-action="roll-apply-consequence" ${disabled ? "disabled" : ""}>Применить рассчитанный урон</button>
      <button type="button" class="btn btn--utility" data-workspace-action="roll-track-consequence" ${disabled ? "disabled" : ""}>Учесть вне листа</button>`;
  }
  if (status === "pending") {
    return `<button type="button" class="btn btn--primary" data-workspace-action="roll-apply-consequence" ${disabled ? "disabled" : ""}>Применить исторический урон</button>
      <button type="button" class="btn btn--utility" data-workspace-action="roll-track-consequence" ${disabled ? "disabled" : ""}>Урон учтён вне листа</button>`;
  }
  if (record.kind === "ability-check" && record.manualOutcome && !record.consequence) {
    return `<button type="button" class="btn btn--utility" data-workspace-action="roll-begin-damage">Добавить последствие</button>
      <button type="button" class="btn btn--utility" data-workspace-action="done">Готово</button>`;
  }
  return `<button type="button" class="btn btn--utility" data-workspace-action="done">Готово</button>`;
}
