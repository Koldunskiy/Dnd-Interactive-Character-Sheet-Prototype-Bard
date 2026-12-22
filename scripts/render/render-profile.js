import {
  getFeatureReference,
  getRaceTraitReference,
  getSaraProfileBackgroundReference,
  getSaraProfileRaceReference,
  SARA_PROFILE_FEATS,
} from "../rules/reference.js";
import { icon } from "./icons.js";
import { setPanelMarkup } from "./sara-dom.js";
import { SKILL_GROUPS } from "./shared/sara-skills.js";
import { isSaraUxV12 } from "./shared/sara-ux-flag.js";
import { getCharacterDescriptor, getClassModule, hasCapability, usesSheetShell } from "../characters.js";
import { parseLoreSectionTitle, resolveLoreBiography } from "./render-lore.js";
import {
  buildPathModel,
  defaultPinIds,
  featureSlug,
  getHeroOpenKeys,
  renderHeroSections,
  resolvePins,
  shortenText,
} from "../hero-sections.js";
import { renderAbilityPlanner } from "./ability-planner.js";

const ABILITY_META = {
  strength: { key: "str", short: "STR", label: "Сила" },
  dexterity: { key: "dex", short: "DEX", label: "Ловкость" },
  constitution: { key: "con", short: "CON", label: "Телосложение" },
  intelligence: { key: "int", short: "INT", label: "Интеллект" },
  wisdom: { key: "wis", short: "WIS", label: "Мудрость" },
  charisma: { key: "cha", short: "CHA", label: "Харизма" },
};

const SAVE_PROFICIENCY_LABELS = {
  strength: "Силы",
  dexterity: "Ловкости",
  constitution: "Телосложения",
  intelligence: "Интеллекта",
  wisdom: "Мудрости",
  charisma: "Харизмы",
};

const SKILL_LABELS = {
  athletics: "Атлетика",
  acrobatics: "Акробатика",
  sleightOfHand: "Ловкость рук",
  stealth: "Скрытность",
  arcana: "Магия",
  history: "История",
  investigation: "Расследование",
  nature: "Природа",
  religion: "Религия",
  animalHandling: "Уход за животными",
  insight: "Проницательность",
  medicine: "Медицина",
  perception: "Восприятие",
  survival: "Выживание",
  deception: "Обман",
  intimidation: "Запугивание",
  performance: "Выступление",
  persuasion: "Убеждение",
};

let profileDisclosureMediaQuery = null;
let currentDisclosureCharacterId = null;
const profileDisclosureStates = new Map();
export const saraSkillsUiState = new Map();
const profileEditingModes = new Map();
const SHEET_OPEN_BY_DEFAULT = new Set([
  "sara-fold-race",
  "sara-fold-background",
  "sara-fold-class-features",
]);
export const SHEET_SEGMENTS = Object.freeze(["abilities", "feats", "misc"]);
const SHEET_SEGMENT_LABELS = Object.freeze({
  abilities: "Характеристики",
  feats: "Умения",
  misc: "Прочее",
});
const sheetSegmentStates = new Map();
const boundSheetSegmentRoots = new WeakSet();

export function getSheetSegment(characterId) {
  const value = sheetSegmentStates.get(characterId);
  return SHEET_SEGMENTS.includes(value) ? value : "abilities";
}

export function setSheetSegment(characterId, segment) {
  if (!characterId || !SHEET_SEGMENTS.includes(segment)) return false;
  sheetSegmentStates.set(characterId, segment);
  return true;
}

export function resetSheetSegments(characterId) {
  if (characterId) sheetSegmentStates.delete(characterId);
  else sheetSegmentStates.clear();
}
const boundProfileDisclosures = new WeakSet();
const boundSaraSkillsRoots = new WeakSet();
const saraSkillsRootContext = new WeakMap();

export function toggleProfileEditing(characterId) {
  if (!characterId) return false;
  const next = !profileEditingModes.get(characterId);
  profileEditingModes.set(characterId, next);
  return next;
}

export function isProfileEditing(characterId) {
  return profileEditingModes.get(characterId) === true;
}

export function resetProfileEditing(characterId) {
  if (characterId) profileEditingModes.delete(characterId);
  else profileEditingModes.clear();
}

function getProfilePresentationEditing(character) {
  const id = character.profile?.id;
  const sheetShell = usesSheetShell(id, "sheet") || isSaraUxV12();
  if (sheetShell && getClassModule(id) === "monk") {
    return isProfileEditing(id);
  }
  return Boolean(character.ui?.abilitiesEditable);
}

function getProfileDisclosureNodes(characterId) {
  if (usesSheetShell(characterId, "sheet") || isSaraUxV12()) {
    return [
      ...document.querySelectorAll("#profilePanel details[data-profile-disclosure]"),
      ...document.querySelectorAll("#sheetPanel details[data-profile-disclosure]"),
      ...document.querySelectorAll("#saraProfileMediaSlot details[data-profile-disclosure]"),
    ];
  }
  return [
    ...document.querySelectorAll("#profilePanel details[data-profile-disclosure]"),
    ...document.querySelectorAll("#sheetPanel details[data-profile-disclosure]"),
    ...document.querySelectorAll(".sidebar details[data-profile-disclosure]"),
  ];
}

function getProfileDisclosureState(characterId = currentDisclosureCharacterId) {
  return new Map(
    getProfileDisclosureNodes(characterId).map(
      (details) => [details.dataset.profileDisclosure, details.open],
    ),
  );
}

function applyProfileDisclosureState(previousState, characterId) {
  if (!profileDisclosureMediaQuery) {
    profileDisclosureMediaQuery = window.matchMedia("(max-width: 899px)");
    const updateForViewport = (event) => {
      const characterId = document.querySelector(".page")?.dataset.characterId;
      if (characterId && (usesSheetShell(characterId, "sheet") || isSaraUxV12())) return;
      getProfileDisclosureNodes(characterId).forEach((details) => { details.open = !event.matches; });
    };

    if (typeof profileDisclosureMediaQuery.addEventListener === "function") {
      profileDisclosureMediaQuery.addEventListener("change", updateForViewport);
    } else {
      profileDisclosureMediaQuery.addListener(updateForViewport);
    }
  }

  const useDefaults = !profileDisclosureStates.has(characterId);
  const sheetShell = usesSheetShell(characterId, "sheet") || isSaraUxV12();
  const defaultOpen = sheetShell ? false : !profileDisclosureMediaQuery.matches;
  const defaultOpenFor = (key) => (sheetShell && SHEET_OPEN_BY_DEFAULT.has(key) ? true : defaultOpen);
  getProfileDisclosureNodes(characterId).forEach((details) => {
      const key = details.dataset.profileDisclosure;
      details.open =
        !useDefaults && previousState.has(key)
          ? previousState.get(key)
          : defaultOpenFor(key);
    });
  const nextState = new Map(
    getProfileDisclosureNodes(characterId).map((details) =>
      [details.dataset.profileDisclosure, details.open]),
  );
  // profileDisclosureStates contains disclosure-only keys; Sara skill UI state is separate.
  profileDisclosureStates.set(characterId, nextState);
  currentDisclosureCharacterId = characterId;
  for (const details of getProfileDisclosureNodes(characterId)) {
    if (boundProfileDisclosures.has(details)) continue;
    details.addEventListener("toggle", () => {
      const currentCharacterId = document.querySelector(".page")?.dataset.characterId ?? characterId;
      const nextState = getProfileDisclosureState(currentCharacterId);
      profileDisclosureStates.set(currentCharacterId, nextState);
    });
    boundProfileDisclosures.add(details);
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function truncateHeroStory(text, limit = 280) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;

  const head = clean.slice(0, limit);
  const sentenceEnd = Math.max(
    head.lastIndexOf(". "),
    head.lastIndexOf("! "),
    head.lastIndexOf("? "),
  );
  if (sentenceEnd >= 60) return head.slice(0, sentenceEnd + 1);

  const wordEnd = head.lastIndexOf(" ");
  if (wordEnd > 0) return `${head.slice(0, wordEnd).trim()}…`;
  return `${head.trim()}…`;
}

export function renderHeroStory(summary) {
  if (!String(summary ?? "").trim()) return "";
  const story = truncateHeroStory(summary);
  if (!story) return "";
  return `
    <section class="panel-section hero-story" data-sara-key="hero-story">
      <h3 class="hero-story__title">История</h3>
      <p class="hero-story__text">${escapeHtml(story)}</p>
      <button type="button" class="btn hero-story__more" data-action="open-lore-from-hero">Читать полностью</button>
    </section>`;
}

function formatSigned(value) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return "—";
  }

  return value >= 0 ? `+${value}` : `${value}`;
}

function renderTag(text) {
  return `<span class="profile-tag">${escapeHtml(text)}</span>`;
}

function getDerivedSkillMap(derived) {
  if (!derived || typeof derived !== "object") {
    return {};
  }

  return (
    derived.skillValues ??
    derived.skills ??
    derived.skillMap ??
    derived.derivedSkills ??
    {}
  );
}

function getAbilityCardsData(character, derived) {
  const isMonk = getClassModule(character.profile?.id) === "monk";
  return Object.entries(ABILITY_META).map(([abilityId, meta]) => {
    const score = character.abilities?.[abilityId] ?? null;
    const mod =
      derived?.abilityModifiers?.[abilityId] ??
      derived?.abilityMods?.[abilityId] ??
      null;
    const save = derived?.savingThrows?.[abilityId] ?? null;

    return {
      id: abilityId,
      short: meta.short,
      label: meta.label,
      score,
      effectiveScore: derived?.abilities?.[abilityId] ?? score,
      mod,
      checkValue: derived?.abilityChecks?.[abilityId] ?? mod,
      saveValue: save,
      saveProficient: Boolean(character.savingThrows?.[abilityId]?.proficient) ||
        (isMonk &&
          abilityId === "constitution" &&
          Number(character.profile?.level ?? 1) >= 13),
      editable: Boolean(character.ui?.abilitiesEditable),
      profileEditing: getProfilePresentationEditing(character),
      characterId: character.profile?.id,
      level: Number(character.profile?.level ?? 1),
      activeItemEffects: abilityId === "constitution"
        ? (character.inventory?.items ?? []).filter((item) =>
          item?.id === "amulet-of-health" && item.equipped === true &&
          item.attuned === true).map((item) => item.id)
        : [],
    };
  });
}

function renderSaraAbilityRollButton(card, kind, value, extraClass = "", badge = "", proficiencyTitle = "") {
  const isSave = kind === "saving-throw";
  const proficiencySuffix = proficiencyTitle ? `, ${proficiencyTitle.toLocaleLowerCase("ru-RU")}` : "";
  return `<button type="button" class="${extraClass ? `${extraClass} ` : ""}profile-ability-roll"
    data-open-character-roll data-roll-kind="${kind}" data-roll-id="${escapeHtml(card.id)}"
    ${proficiencyTitle ? `title="${escapeHtml(proficiencyTitle)}" ` : ""}aria-label="Бросить ${isSave ? "спасбросок" : "проверку"}: ${escapeHtml(card.label)}, ${escapeHtml(formatSigned(value))}${escapeHtml(proficiencySuffix)}"><b>${escapeHtml(formatSigned(value))}</b>${badge}</button>`;
}

function renderSaraAbilityRow(card) {
  const v12 = isSaraUxV12();
  const isConstitution = card.id === "constitution";
  const canRoll = hasCapability(card.characterId, "battleConsole");
  const canEdit = card.profileEditing && card.editable && isConstitution;
  const canToggleSave = card.profileEditing && card.editable;
  const saveProficient = card.saveProficient;
  const proficiencyTitle = saveProficient
    ? isConstitution && card.level >= 13 ? "Владение (13 ур.)" : "Владение"
    : "";
  const badge = saveProficient
    ? `<span class="ability-card-stat-badge" aria-hidden="true"></span>` : "";
  return `
    <tr class="profile-ability-row" data-sara-ability="${escapeHtml(card.id)}"${v12 ? ' role="row"' : ""}>
      <th scope="row" class="profile-ability-name"${v12 ? ' role="rowheader"' : ""}>
        <span>${escapeHtml(card.label)}</span>
        <strong class="ability-card-score" title="${card.effectiveScore !== card.score ? `Базовое значение: ${escapeHtml(card.score)}` : ""}">
          ${escapeHtml(card.effectiveScore)} · ${escapeHtml(formatSigned(card.mod))}
        </strong>
        ${canEdit ? `<details class="ability-card-base-editor">
          <summary>Изменить исходное значение · ${escapeHtml(card.score)}</summary>
          <div class="ability-card-base-editor__actions">
            <button type="button" class="ability-adjust-btn" data-action="ability-adjust" data-ability-id="constitution" data-delta="-1" aria-label="Уменьшить исходное значение: Телосложение">${icon("minus", { size: "sm" })}</button>
            <button type="button" class="ability-adjust-btn" data-action="ability-adjust" data-ability-id="constitution" data-delta="1" aria-label="Увеличить исходное значение: Телосложение">${icon("plus", { size: "sm" })}</button>
          </div>
        </details>` : ""}
      </th>
      <td${v12 ? ' role="cell"' : ""}>${canRoll
        ? renderSaraAbilityRollButton(card, "ability-check", card.checkValue)
        : `<strong>${escapeHtml(formatSigned(card.checkValue))}</strong>`}</td>
      <td${v12 ? ' role="cell"' : ""}>${canToggleSave ? `
        <button type="button" class="save-toggle-btn${card.saveProficient ? " save-toggle-btn--active prof" : ""}"
          data-action="saving-throw-toggle" data-ability-id="${escapeHtml(card.id)}"
          aria-pressed="${card.saveProficient ? "true" : "false"}"
          aria-label="Владение спасброском ${escapeHtml(card.label)}"
          title="Владение спасброском ${escapeHtml(card.label)}">
          ${escapeHtml(formatSigned(card.saveValue))}
          ${badge}
        </button>` : canRoll
          ? renderSaraAbilityRollButton(card, "saving-throw", card.saveValue, card.saveProficient ? "prof" : "", badge, proficiencyTitle)
          : `<strong class="${card.saveProficient ? "prof" : ""}">${escapeHtml(formatSigned(card.saveValue))}${badge}</strong>`}</td>
    </tr>`;
}

function renderSaraAbilitiesSection(cards, proficiencyBonus, canRoll = false) {
  const v12 = isSaraUxV12();
  return `
    <section class="panel-section" data-sara-key="profile-abilities">
      <h2>Характеристики${canRoll ? ` <span class="sara-hint">нажми значение, чтобы бросить</span>` : ""}</h2>
      <table class="profile-ability-table"${v12 ? ' role="table"' : ""}>
        <thead${v12 ? ' role="rowgroup"' : ""}><tr class="colh"${v12 ? ' role="row"' : ""}><th${v12 ? ' role="columnheader"' : ""}>Характеристика</th><th${v12 ? ' role="columnheader"' : ""}>Проверка</th><th${v12 ? ' role="columnheader"' : ""}>Спасбросок</th></tr></thead>
        <tbody${v12 ? ' role="rowgroup"' : ""}>${cards.map(renderSaraAbilityRow).join("")}</tbody>
      </table>
      <div class="legend"><span><i></i>владение спасброском</span><span>Мастерство ${escapeHtml(formatSigned(proficiencyBonus))}</span></div>
    </section>`;
}

function renderSaraSkillsSection(character, derived) {
  if (!isSaraUxV12()) {
    return `
    <section class="panel-section profile-skills-panel" data-sara-key="profile-skills">
      <h2>Навыки</h2>
      <input type="search" data-sara-skill-search placeholder="Поиск навыка" aria-label="Поиск навыка">
      <div class="profile-skill-groups">
        ${SKILL_GROUPS.map(([id, label, skillIds]) => `
          <section class="profile-skill-group" aria-labelledby="skill-group-${id}">
            <h3 id="skill-group-${id}">${label}</h3>
            <div class="profile-skill-grid">${skillIds.map((skillId) => renderSkillCard(skillId, character, derived)).join("")}</div>
          </section>`).join("")}
      </div>
    </section>`;
  }

  const editing = getProfilePresentationEditing(character);
  const uiState = saraSkillsUiState.get(character.profile?.id ?? "default");
  const query = uiState?.query ?? "";
  return `
    <section class="panel-section profile-skills-panel" data-sara-key="profile-skills">
      <h2>Навыки</h2>
      <input type="search" data-sara-skill-search value="${escapeHtml(query)}" placeholder="Поиск навыка" aria-label="Поиск навыка">
      <div class="profile-skill-groups" id="saraSkillsContent" data-sara-skills-content>
        ${buildSaraSkillsContent({ character, derived, editing, query })}
      </div>
    </section>`;
}

const SARA_TAG_STRIP = /\s*\(.*\)\s*$/;
export function getSaraProfileTags(profile) {
  const strip = (value) => String(value ?? "").replace(SARA_TAG_STRIP, "").trim();
  const className = strip(profile?.className);
  const subclass = String(profile?.subclass ?? "").trim();
  return [
    strip(profile?.race),
    [className, subclass].filter(Boolean).join(" · "),
    strip(profile?.background),
    String(profile?.alignment ?? "").trim(),
  ].filter(Boolean);
}

function renderSaraFold(key, summary, bodyMarkup) {
  return `<details class="fold" data-sara-key="profile-${key}" data-profile-disclosure="sara-fold-${key}">
    <summary>${escapeHtml(summary)}</summary>${bodyMarkup}</details>`;
}

function renderAbilityCard(card) {
  const sheetShell = usesSheetShell(card.characterId, "sheet") || isSaraUxV12();
  if (sheetShell) {
    return renderSaraAbilityRow(card);
  }
  const canEdit = card.profileEditing &&
    card.editable &&
    (getClassModule(card.characterId) !== "monk" || card.id === "constitution");
  return `
    <article class="ability-card profile-ability-card">
      <div class="ability-card-top">
        <div class="ability-card-head">
          <div class="ability-card-title-block">
            <span class="ability-card-label">${escapeHtml(card.label)}</span>
          </div>

          <div class="ability-card-mod-block">
            <span class="ability-card-mod-label">Модификатор</span>
            <div class="ability-card-mod" aria-label="Модификатор ${escapeHtml(card.label)}">
              ${escapeHtml(formatSigned(card.mod))}
            </div>
          </div>
        </div>

        <div class="ability-card-summary-row">
          <div class="ability-card-score-inline">
            <div class="ability-card-score" aria-label="Значение ${escapeHtml(card.label)}">
              ${escapeHtml(card.effectiveScore)}
            </div>
          </div>
        </div>
        ${canEdit ? `<details class="ability-card-base-editor">
          <summary>Изменить исходное значение · ${escapeHtml(card.score)}</summary>
          <div class="ability-card-base-editor__actions">
            <button type="button" class="ability-adjust-btn" data-action="ability-adjust" data-ability-id="${escapeHtml(card.id)}" data-delta="-1" aria-label="Уменьшить исходное значение: ${escapeHtml(card.label)}">−</button>
            <button type="button" class="ability-adjust-btn" data-action="ability-adjust" data-ability-id="${escapeHtml(card.id)}" data-delta="1" aria-label="Увеличить исходное значение: ${escapeHtml(card.label)}">+</button>
          </div>
        </details>` : ""}

        <div class="ability-card-stat-inline">
          <span class="ability-card-stat-label">Проверка</span>
          <strong class="ability-card-stat-value">${escapeHtml(formatSigned(card.checkValue))}</strong>
        </div>

        <div class="ability-card-stat-inline ability-card-stat-inline--save">
          <span class="ability-card-stat-label">Спасбросок
            ${card.saveProficient ? `<small class="ability-card-stat-badge" title="${escapeHtml(`Владение спасброском ${SAVE_PROFICIENCY_LABELS[card.id] ?? card.label}`)}" aria-label="${escapeHtml(`Владение спасброском ${SAVE_PROFICIENCY_LABELS[card.id] ?? card.label}`)}">владение</small>` : ""}
          </span>
          <strong class="ability-card-stat-value">${escapeHtml(formatSigned(card.saveValue))}</strong>
          ${
            card.profileEditing && card.editable
              ? `
          <button
            type="button"
            class="save-toggle-btn ${card.saveProficient ? "save-toggle-btn--active" : ""}"
            data-action="saving-throw-toggle"
            data-ability-id="${escapeHtml(card.id)}"
            aria-pressed="${card.saveProficient ? "true" : "false"}"
            aria-label="Владение спасброском ${escapeHtml(card.label)}"
            title="Владение спасброском"
          >
            В
          </button>
              `
              : ""
          }
        </div>
      </div>
    </article>
  `;
}

function renderFeatureToggle({
  label,
  action,
  enabled,
  title,
}) {
  return `
    <div class="feature-toggle-row">
      <span class="feature-toggle-label">${escapeHtml(label)}</span>
      <button
        type="button"
        class="feature-toggle-btn ${enabled ? "feature-toggle-btn--active" : ""}"
        data-action="${escapeHtml(action)}"
        aria-pressed="${enabled ? "true" : "false"}"
        aria-label="${escapeHtml(`${title}: ${enabled ? "включён" : "выключен"}`)}"
        title="${escapeHtml(title)}"
      >
        ${enabled ? "Вкл" : "Выкл"}
      </button>
    </div>
  `;
}

function renderAbilitiesSection(character, derived) {
  const cards = getAbilityCardsData(character, derived);
  const sheetShell = usesSheetShell(character.profile?.id, "sheet") || isSaraUxV12();
  if (sheetShell) {
    return renderSaraAbilitiesSection(
      cards,
      derived?.proficiencyBonus,
      hasCapability(character.profile?.id, "battleConsole"),
    );
  }

  return `
    <section class="panel-section" data-sara-key="profile-abilities">
      <div class="section-heading-row">
        <h2 class="section-title">Характеристики</h2>
      </div>

      <div class="profile-ability-grid">
        ${cards.map(renderAbilityCard).join("")}
      </div>
    </section>
  `;
}

function renderSkillCard(skillId, character, derived, editingOverride = null, hidden = false) {
  const sheetShell = usesSheetShell(character.profile?.id, "sheet") || isSaraUxV12();
  const canRoll = hasCapability(character.profile?.id, "battleConsole");
  const skill = (character.skills ?? []).find((entry) => entry.id === skillId) ?? {};
  const skillValues = getDerivedSkillMap(derived);
  const value = skillValues[skillId] ?? skillValues[SKILL_LABELS[skillId]] ?? 0;
  const editable = Boolean(character.ui?.abilitiesEditable);
  const editing = editingOverride === null
    ? getProfilePresentationEditing(character)
    : editingOverride;
  const canEdit = editing && editable;
  const status = skill.expertise ? "Экспертность" : skill.proficient ? "Владение" : "";
  if (sheetShell && canEdit) {
    return `
      <div class="profile-skill-card profile-skill-card--editing"${hidden ? " hidden" : ""} data-sara-skill="${escapeHtml(skillId)}">
        <span class="profile-skill-name">${escapeHtml(SKILL_LABELS[skillId])}</span>
        <strong class="profile-skill-value">${escapeHtml(formatSigned(value))}</strong>
        <div class="profile-skill-controls">
          <button type="button" class="skill-toggle-btn ${skill.proficient ? "skill-toggle-btn--active" : ""}" data-action="skill-toggle" data-skill-id="${escapeHtml(skillId)}" data-toggle="proficient" aria-pressed="${Boolean(skill.proficient)}" aria-label="Владение: ${escapeHtml(SKILL_LABELS[skillId])}">Владение</button>
          <button type="button" class="skill-toggle-btn ${skill.expertise ? "skill-toggle-btn--active" : ""}" data-action="skill-toggle" data-skill-id="${escapeHtml(skillId)}" data-toggle="expertise" aria-pressed="${Boolean(skill.expertise)}" aria-label="Экспертность: ${escapeHtml(SKILL_LABELS[skillId])}">Экспертность</button>
        </div>
      </div>`;
  }
  if (sheetShell && canRoll) {
    return `
      <button type="button" class="profile-skill-card profile-skill-card--button"${hidden ? " hidden" : ""}
        data-open-character-roll data-roll-kind="ability-check" data-roll-id="${escapeHtml(skillId)}"
        aria-label="Бросить проверку: ${escapeHtml(SKILL_LABELS[skillId])}, ${escapeHtml(formatSigned(value))}"
        data-sara-skill="${escapeHtml(skillId)}">
        <span class="profile-skill-name">${escapeHtml(SKILL_LABELS[skillId])}</span>
        ${status ? `<span class="profile-skill-status">${escapeHtml(status)}</span>` : ""}
        <strong class="profile-skill-value">${escapeHtml(formatSigned(value))}</strong>
      </button>`;
  }
  return `
    <article class="profile-skill-card${sheetShell && canRoll ? " profile-skill-card--rollable" : ""}" data-sara-skill="${escapeHtml(skillId)}">
      <div class="profile-skill-card-main">
        <span class="profile-skill-name">${escapeHtml(SKILL_LABELS[skillId])}</span>
        ${status ? `<span class="profile-skill-status">${escapeHtml(status)}</span>` : ""}
      </div>
      <strong class="profile-skill-value">${escapeHtml(formatSigned(value))}</strong>
      ${canEdit ? `
        <div class="profile-skill-controls">
          <button type="button" class="skill-toggle-btn ${skill.proficient ? "skill-toggle-btn--active" : ""}" data-action="skill-toggle" data-skill-id="${escapeHtml(skillId)}" data-toggle="proficient" aria-pressed="${Boolean(skill.proficient)}" aria-label="Владение: ${escapeHtml(SKILL_LABELS[skillId])}">Владение</button>
          <button type="button" class="skill-toggle-btn ${skill.expertise ? "skill-toggle-btn--active" : ""}" data-action="skill-toggle" data-skill-id="${escapeHtml(skillId)}" data-toggle="expertise" aria-pressed="${Boolean(skill.expertise)}" aria-label="Экспертность: ${escapeHtml(SKILL_LABELS[skillId])}">Экспертность</button>
        </div>
      ` : ""}
    </article>
  `;
}

export function buildSaraSkillsContent(characterOrContext, derivedArg, optionsArg = {}) {
  const context = characterOrContext && characterOrContext.character
    ? characterOrContext
    : { character: characterOrContext, derived: derivedArg, ...optionsArg };
  const character = context.character ?? {};
  const derived = context.derived ?? {};
  const editing = Boolean(context.editing);
  const query = String(context.query ?? "");
  const normalized = query.trim().toLocaleLowerCase("ru");

  return SKILL_GROUPS.map(([id, label, skillIds]) => {
    const cards = skillIds.map((skillId) => {
      const skillLabel = SKILL_LABELS[skillId] ?? "";
      const hidden = Boolean(normalized) && !skillLabel.toLocaleLowerCase("ru").includes(normalized);
      return renderSkillCard(skillId, character, derived, editing, hidden);
    }).join("");
    const visible = skillIds.some((skillId) =>
      !normalized ||
      (SKILL_LABELS[skillId] ?? "").toLocaleLowerCase("ru").includes(normalized));
    return `
    <section class="profile-skill-group"${visible ? "" : " hidden"} aria-labelledby="skill-group-${id}">
      <h3 id="skill-group-${id}">${escapeHtml(label)}</h3>
      <div class="profile-skill-grid">${cards}</div>
    </section>`;
  }).join("");
}

function rebuildSkillsContent(content, context, query) {
  const options = {
    character: context.character,
    derived: context.derived,
    editing: Boolean(context.editing),
    query,
  };
  content.innerHTML = content.hasAttribute?.("data-sheet-grouped")
    ? buildSheetCardsContent(options)
    : buildSaraSkillsContent(options);
}

export function bindSaraV12SkillDisclosure(root, character, derived) {
  if (!root) return;
  const editing = getProfilePresentationEditing(character);
  saraSkillsRootContext.set(root, { character, derived, editing });
  bindSheetSegments(root);

  if (!boundSaraSkillsRoots.has(root) && typeof root.addEventListener === "function") {
    boundSaraSkillsRoots.add(root);
    root.addEventListener("input", (event) => {
      const input = event.target?.closest?.("[data-sara-skill-search]");
      if (!input || !root.contains(input)) return;
      const context = saraSkillsRootContext.get(root);
      if (!context) return;
      const id = context.character.profile?.id ?? "default";
      const query = input.value.trim();
      if (context.editing) {
        saraSkillsUiState.set(id, { query });
        const content = root.querySelector("[data-sara-skills-content]");
        if (content) {
          rebuildSkillsContent(content, context, query);
        }
        return;
      }
      saraSkillsUiState.set(id, { query });
      const content = root.querySelector("[data-sara-skills-content]");
      if (content) {
        rebuildSkillsContent(content, context, query);
      }
    });
  }

}

function renderSheetSegments(active) {
  return `<div class="sheet-seg" role="tablist" aria-label="Разделы листа" data-sara-key="sheet-seg">${SHEET_SEGMENTS.map((id) =>
    `<button type="button" role="tab" class="sheet-seg__btn${id === active ? " is-on" : ""}" data-sheet-seg="${id}" aria-selected="${id === active ? "true" : "false"}">${SHEET_SEGMENT_LABELS[id]}</button>`).join("")}</div>`;
}

function renderSheetMiniBar(profile, derived) {
  const armorClass = derived?.armorClass ?? "—";
  const initiative = derived?.formattedInitiative ?? "—";
  return `<div class="sheet-mini" data-sara-key="sheet-mini"><b class="sheet-mini__name">${escapeHtml(profile?.name ?? "")}</b><span>Ур. ${escapeHtml(profile?.level ?? "—")}</span><span>КД ${escapeHtml(armorClass)}</span><span>Иниц. ${escapeHtml(initiative)}</span></div>`;
}

function applySheetSegment(root, segment) {
  root.querySelector?.('[data-sara-key="sheet-main"]')?.setAttribute?.("data-sheet-active", segment);
  const buttons = root.querySelectorAll?.("[data-sheet-seg]") ?? [];
  for (const button of buttons) {
    const on = button.dataset?.sheetSeg === segment;
    button.classList?.toggle?.("is-on", on);
    button.setAttribute?.("aria-selected", on ? "true" : "false");
  }
}

function bindSheetSegments(root) {
  if (!root || boundSheetSegmentRoots.has(root) || typeof root.addEventListener !== "function") return;
  boundSheetSegmentRoots.add(root);
  root.addEventListener("click", (event) => {
    const button = event.target?.closest?.("[data-sheet-seg]");
    if (!button || !root.contains(button)) return;
    const context = saraSkillsRootContext.get(root);
    const characterId = context?.character?.profile?.id;
    const segment = button.dataset?.sheetSeg;
    if (!setSheetSegment(characterId, segment)) return;
    applySheetSegment(root, segment);
  });
}

function renderSkillsSection(character, derived) {
  if (usesSheetShell(character.profile?.id, "sheet") || isSaraUxV12()) {
    return renderSaraSkillsSection(character, derived);
  }
  const skillValues = getDerivedSkillMap(derived);
  const passiveValue = (id) => 10 + Number(skillValues[id] ?? 0);
  const editable = Boolean(character.ui?.abilitiesEditable);
  const editing = getProfilePresentationEditing(character);
  return `
    <section class="panel-section profile-skills-panel" data-sara-key="profile-skills">
      <div class="section-heading-row">
        <div><h2 class="section-title">Навыки</h2><p class="section-subtitle">Все навыки персонажа</p></div>
        <button type="button" class="btn btn--utility profile-edit-toggle" data-action="toggle-abilities-edit">${editable ? "Готово" : "Изменить"}</button>
      </div>
      <div class="profile-skill-groups">
        ${SKILL_GROUPS.map(([id, label, skillIds]) => `
          <section class="profile-skill-group" aria-labelledby="skill-group-${id}">
            <h3 id="skill-group-${id}">${label}</h3>
            <div class="profile-skill-grid">${skillIds.map((skillId) => renderSkillCard(skillId, character, derived)).join("")}</div>
          </section>
        `).join("")}
      </div>
      <section class="profile-passives">
        <h3>Пассивные проверки</h3>
        <div class="profile-passive-grid">
          <div><span>Восприятие</span><strong>${passiveValue("perception")}</strong></div>
          <div><span>Проницательность</span><strong>${passiveValue("insight")}</strong></div>
          <div><span>Расследование</span><strong>${passiveValue("investigation")}</strong></div>
        </div>
      </section>
    </section>
  `;
}

function renderSheetAbilityCard(card, skillsMarkup, canRoll, hidden = false) {
  const isConstitution = card.id === "constitution";
  const canEdit = card.profileEditing && card.editable && isConstitution;
  const canToggleSave = card.profileEditing && card.editable;
  const saveProficient = card.saveProficient;
  const proficiencyTitle = saveProficient
    ? isConstitution && card.level >= 13 ? "Владение (13 ур.)" : "Владение"
    : "";
  const badge = saveProficient
    ? `<span class="ability-card-stat-badge" aria-hidden="true"></span>` : "";
  const checkControl = canRoll
    ? renderSaraAbilityRollButton(card, "ability-check", card.checkValue)
    : `<strong>${escapeHtml(formatSigned(card.checkValue))}</strong>`;
  const saveControl = canToggleSave
    ? `<button type="button" class="save-toggle-btn${card.saveProficient ? " save-toggle-btn--active prof" : ""}"
        data-action="saving-throw-toggle" data-ability-id="${escapeHtml(card.id)}"
        aria-pressed="${card.saveProficient ? "true" : "false"}"
        aria-label="Владение спасброском ${escapeHtml(card.label)}"
        title="Владение спасброском ${escapeHtml(card.label)}">
        ${escapeHtml(formatSigned(card.saveValue))}
        ${badge}
      </button>`
    : canRoll
      ? renderSaraAbilityRollButton(card, "saving-throw", card.saveValue, card.saveProficient ? "prof" : "", badge, proficiencyTitle)
      : `<strong class="${card.saveProficient ? "prof" : ""}">${escapeHtml(formatSigned(card.saveValue))}${badge}</strong>`;
  return `
    <article class="sheet-ability-card"${hidden ? " hidden" : ""} data-sara-key="sheet-ability-${escapeHtml(card.id)}" data-sara-ability="${escapeHtml(card.id)}">
      <header class="sheet-ability-head">
        <div class="sheet-ability-title">
          <span class="sheet-ability-name">${escapeHtml(card.label)}</span>
          <strong class="ability-card-score" title="${card.effectiveScore !== card.score ? `Базовое значение: ${escapeHtml(card.score)}` : ""}">${escapeHtml(card.effectiveScore)} · ${escapeHtml(formatSigned(card.mod))}</strong>
        </div>
        <div class="sheet-ability-rolls">
          <span class="sheet-ability-roll"><small>Проверка</small>${checkControl}</span>
          <span class="sheet-ability-roll"><small>Спасбросок</small>${saveControl}</span>
        </div>
        ${canEdit ? `<details class="ability-card-base-editor">
          <summary>Изменить исходное значение · ${escapeHtml(card.score)}</summary>
          <div class="ability-card-base-editor__actions">
            <button type="button" class="ability-adjust-btn" data-action="ability-adjust" data-ability-id="constitution" data-delta="-1" aria-label="Уменьшить исходное значение: Телосложение">${icon("minus", { size: "sm" })}</button>
            <button type="button" class="ability-adjust-btn" data-action="ability-adjust" data-ability-id="constitution" data-delta="1" aria-label="Увеличить исходное значение: Телосложение">${icon("plus", { size: "sm" })}</button>
          </div>
        </details>` : ""}
      </header>
      ${skillsMarkup ? `<div class="profile-skill-grid sheet-ability-skills">${skillsMarkup}</div>` : ""}
    </article>`;
}

export function buildSheetCardsContent(characterOrContext, derivedArg, optionsArg = {}) {
  const context = characterOrContext && characterOrContext.character
    ? characterOrContext
    : { character: characterOrContext, derived: derivedArg, ...optionsArg };
  const character = context.character ?? {};
  const derived = context.derived ?? {};
  const editing = Boolean(context.editing);
  const normalized = String(context.query ?? "").trim().toLocaleLowerCase("ru");
  const canRoll = hasCapability(character.profile?.id, "battleConsole");
  const groupsByAbility = new Map(SKILL_GROUPS.map(([id, , skillIds]) => [id, skillIds]));
  return getAbilityCardsData(character, derived).map((card) => {
    const skillIds = groupsByAbility.get(card.id) ?? [];
    const abilityMatches = !normalized || card.label.toLocaleLowerCase("ru").includes(normalized);
    const matches = (skillId) => abilityMatches ||
      (SKILL_LABELS[skillId] ?? "").toLocaleLowerCase("ru").includes(normalized);
    const visibleSkills = skillIds.filter(matches);
    const skillsMarkup = visibleSkills
      .map((skillId) => renderSkillCard(skillId, character, derived, editing, false))
      .join("");
    const hidden = Boolean(normalized) && !abilityMatches && !visibleSkills.length;
    return renderSheetAbilityCard(card, skillsMarkup, canRoll, hidden);
  }).join("");
}

function renderSheetAbilitiesSection(character, derived) {
  const characterId = character.profile?.id;
  const canRoll = hasCapability(characterId, "battleConsole");
  const editing = getProfilePresentationEditing(character);
  const query = saraSkillsUiState.get(characterId ?? "default")?.query ?? "";
  return `
    <section class="panel-section sheet-abilities" data-sara-key="sheet-abilities">
      <h2>Характеристики и навыки${canRoll ? ` <span class="sara-hint">нажми значение, чтобы бросить</span>` : ""}</h2>
      <input type="search" data-sara-skill-search value="${escapeHtml(query)}" placeholder="Поиск навыка" aria-label="Поиск навыка">
      <div class="sheet-ability-grid" id="saraSkillsContent" data-sara-skills-content data-sheet-grouped>
        ${buildSheetCardsContent({ character, derived, editing, query })}
      </div>
      <div class="legend"><span><i></i>владение спасброском</span><span>Мастерство ${escapeHtml(formatSigned(derived?.proficiencyBonus))}</span></div>
    </section>`;
}

function renderRaceDetails(raceDetails, characterId = null) {
  if (!raceDetails) return "";

  const traits = Array.isArray(raceDetails.traits) ? raceDetails.traits : [];
  const displayValue = (value) => {
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (Array.isArray(value)) return value.map(displayValue).filter(Boolean).join(", ");
    if (value && typeof value === "object") {
      if (typeof value.name === "string") {
        const status = ({
          confirmed: "подтверждено",
          "to-review": "согласовать",
          pending: "не заполнено",
        })[value.status] ?? value.status;
        return [value.name, typeof status === "string" ? status : ""]
          .filter(Boolean).join(" · ");
      }
      return Object.values(value).map(displayValue).filter(Boolean).join(" · ");
    }
    return "";
  };
  const darkvision = raceDetails.darkvision;
  const darkvisionValue = typeof darkvision === "string"
    ? darkvision.trim()
    : darkvision && typeof darkvision === "object"
      ? [
        Number.isFinite(darkvision.rangeFeet) ? `${darkvision.rangeFeet} футов` : "",
        Number.isFinite(darkvision.rangeMeters) ? `${darkvision.rangeMeters} м` : "",
        displayValue(darkvision.description ?? darkvision.notes),
      ].filter(Boolean).join(" · ")
      : "";
  const fields = [
    ["Раса", raceDetails.name],
    ["Подраса", raceDetails.subrace],
    ["Наследие", raceDetails.lineage],
    ["Размер", raceDetails.size],
    ["Языки", raceDetails.languages],
    ["Тёмное зрение", darkvisionValue],
    ["Сопротивления", raceDetails.resistances],
  ].map(([label, value]) => [label, displayValue(value)])
    .filter(([, value]) => value && value !== "—");
  if (!fields.length && !traits.length) return "";

  if (getClassModule(characterId) !== "monk" && (usesSheetShell(characterId, "sheet") || isSaraUxV12())) {
    const meta = [
      raceDetails.source,
      raceDetails.size,
      Number.isFinite(Number(raceDetails.speedFeet)) ? `базовая скорость ${raceDetails.speedFeet} фт` : "",
    ].filter(Boolean).join(" · ");
    const bodyMarkup = `
      <div class="ref">
        ${meta ? `<p class="meta">${escapeHtml(meta)}</p>` : ""}
        ${fields.length ? `<div class="info-grid">${fields.map(([label, value]) => `<div class="info-card"><div class="info-label">${escapeHtml(label)}</div><div class="info-value">${escapeHtml(value)}</div></div>`).join("")}</div>` : ""}
        ${traits.map((trait) => {
          const reference = getRaceTraitReference(trait);
          return `<div class="f"><b>${escapeHtml(trait.name)}</b><p>${escapeHtml(reference ?? trait.text)}</p></div>`;
        }).join("")}
      </div>`;
    return renderSaraFold("race", `Раса: ${raceDetails.name}`, bodyMarkup);
  }

  if (getClassModule(characterId) === "monk") {
    const profileReference = getCharacterDescriptor(characterId)?.defaults?.profileReference?.race;
    const raceReference = profileReference ?? getSaraProfileRaceReference(raceDetails);
    const raceFeatures = profileReference?.features?.length
      ? profileReference.features
      : [
          { name: "Тёмное зрение", text: "В пределах 60 футов тёмное зрение позволяет видеть как при тусклом свете, а при тусклом свете — как при ярком; в темноте различаются только оттенки серого." },
          { name: "Сопротивление магии", text: "Преимущество на спасброски против заклинаний." },
          { name: "Стойкость к яду", text: "Преимущество на спасброски против состояния «Отравлен» и его окончания; сопротивление урону ядом." },
          { name: "Змеиная магия", text: "Известны расовые заклинания; характеристика заклинаний определяется описанием наследия." },
          { name: "Языки", text: "Общий, Драконий (согласовать)." },
        ];
    const bodyMarkup = `
      <div class="ref">
        <p class="meta">${escapeHtml(raceReference.source)} · ${escapeHtml(raceReference.size)} · базовая скорость ${raceReference.speedFeet} фт</p>
        ${fields.length ? `<div class="info-grid">${fields.map(([label, value]) => `<div class="info-card"><div class="info-label">${escapeHtml(label)}</div><div class="info-value">${escapeHtml(value)}</div></div>`).join("")}</div>` : ""}
        ${raceFeatures.map((feature) => `<div class="f"><b>${escapeHtml(feature.name)}</b><p>${escapeHtml(feature.text)}</p></div>`).join("\n        ")}
      </div>`;
    return renderSaraFold("race", `Раса: ${raceDetails.name}`, bodyMarkup);
  }

  return `
    <section class="panel-section" data-sara-key="profile-race">
      <div class="section-heading-row">
        <h2 class="section-title">Наследие</h2>
      </div>

      ${fields.length ? `<div class="info-grid">
        ${fields.map(([label, value]) => `<div class="info-card">
          <div class="info-label">${escapeHtml(label)}</div>
          <div class="info-value">${escapeHtml(value)}</div>
        </div>`).join("")}
      </div>` : ""}

      ${
        traits.length
          ? `
            <div class="feature-list">
              ${traits
                .map(
                  (trait, index) => {
                    const reference = getRaceTraitReference(trait);
                    return `
                    <details
                      class="feature-card profile-responsive-disclosure"
                      data-profile-disclosure="race-trait-${index}"
                      ${getClassModule(characterId) === "monk" ? "" : "open"}
                    >
                      <summary class="profile-disclosure-summary profile-feature-summary">
                        <span class="feature-title" role="heading" aria-level="3">${escapeHtml(trait.name)}</span>
                      </summary>
                      <p class="feature-text">${escapeHtml(reference ?? trait.text)}</p>
                      ${reference && trait.text ? `<details class="profile-text-disclosure"><summary>Текст записи</summary><p class="feature-text">${escapeHtml(trait.text)}</p></details>` : ""}
                    </details>
                    `;
                  },
                )
                .join("")}
            </div>
          `
          : ""
      }
    </section>
  `;
}

function renderBackgroundDetails(backgroundDetails, characterId = null) {
  if (!backgroundDetails) return "";
  const toolLabels = {
    "thieves-tools": "Воровские инструменты",
    "playing-cards": "Игральные карты",
    "calligraphers-supplies": "Принадлежности каллиграфа",
  };
  const formatIds = (values, labels) => (Array.isArray(values) ? values : [])
    .map((value) => {
      if (typeof value === "string") {
        // Check if it's a known ID in the labels dict; otherwise treat it as a ready Russian string
        return labels[value] ?? value;
      }
      return value?.name;
    })
    .filter((value) => typeof value === "string" && value.trim())
    .join(", ");
  const skills = formatIds(backgroundDetails.proficiencies?.skills, SKILL_LABELS);
  const tools = formatIds(backgroundDetails.proficiencies?.tools, toolLabels);
  const persona = backgroundDetails.persona ?? {};
  const personaFields = [
    ["Амплуа", Array.isArray(persona.routine) ? persona.routine.join(", ") : persona.routine],
    ["Черта", persona.trait],
    ["Идеал", persona.ideal],
    ["Привязанность", persona.bond],
    ["Слабость", persona.flaw],
  ].filter(([, value]) => typeof value === "string" && value.trim());
  if (!backgroundDetails.name && !backgroundDetails.feature && !skills && !tools &&
    !personaFields.length) return "";

  if (getClassModule(characterId) !== "monk" && (usesSheetShell(characterId, "sheet") || isSaraUxV12())) {
    const feature = backgroundDetails.feature;
    const bodyMarkup = `
      <div class="ref">
        ${backgroundDetails.source ? `<p class="meta">${escapeHtml(backgroundDetails.source)}</p>` : ""}
        ${skills || tools ? `<div class="f"><b>Владения</b><p>${[skills ? `Навыки: ${escapeHtml(skills)}` : "", tools ? `Инструменты: ${escapeHtml(tools)}` : ""].filter(Boolean).join(". ")}.</p></div>` : ""}
        ${feature ? `<div class="f"><b>Особенность: ${escapeHtml(feature.name)}</b><p>${escapeHtml(feature.text)}</p></div>` : ""}
        ${backgroundDetails.membership ? `<div class="f"><b>Принадлежность</b><p>${escapeHtml(backgroundDetails.membership)}</p></div>` : ""}
        ${personaFields.map(([label, value]) => `<div class="f"><b>${escapeHtml(label)}</b><p>${escapeHtml(value)}</p></div>`).join("")}
      </div>`;
    return renderSaraFold("background", `Предыстория: ${backgroundDetails.name}`, bodyMarkup);
  }

  if (getClassModule(characterId) === "monk") {
    const backgroundReference = getCharacterDescriptor(characterId)?.defaults?.profileReference?.background
      ?? getSaraProfileBackgroundReference();
    const bodyMarkup = `
      <div class="ref">
        <p class="meta">${escapeHtml(backgroundReference.source)}</p>
        <div class="f"><b>Владения</b><p>Навыки: ${escapeHtml(backgroundReference.skills)}. Инструменты: ${escapeHtml(backgroundReference.tools)}.</p></div>
        <div class="f"><b>Особенность: ${escapeHtml(backgroundReference.feature)}</b><p>${escapeHtml(backgroundReference.featureText)}</p></div>
        <div class="f"><b>Специализация: ${escapeHtml(backgroundReference.specialization)}</b><p>${escapeHtml(backgroundReference.specializationText)}</p></div>
      </div>`;
    return renderSaraFold("background", `Предыстория: ${backgroundDetails.name}`, bodyMarkup);
  }

  return `
    <section class="panel-section" data-sara-key="profile-background">
      <div class="section-heading-row">
        <h2 class="section-title">Предыстория</h2>
      </div>

      <div class="feature-card">
        ${backgroundDetails.name ? `<h3 class="feature-title">${escapeHtml(backgroundDetails.name)}</h3>` : ""}
        ${skills ? `<p class="feature-text">Владение навыками: ${escapeHtml(skills)}.</p>` : ""}
        ${tools ? `<p class="feature-text">Владение инструментами: ${escapeHtml(tools)}.</p>` : ""}
        ${
          backgroundDetails.feature
            ? `
              <details
                class="profile-text-disclosure profile-responsive-disclosure"
                data-profile-disclosure="background-feature"
                ${getClassModule(characterId) === "monk" ? "" : "open"}
              >
                <summary class="profile-disclosure-summary">
                  <span class="feature-title" role="heading" aria-level="3">${escapeHtml(backgroundDetails.feature.name)}</span>
                </summary>
                ${
                  backgroundDetails.feature.name === "По многочисленным просьбам"
                    ? `<p class="feature-text">Может найти место для выступления. Если выступает каждый вечер, обычно получает бесплатную скромную или комфортную пищу и ночлег в зависимости от заведения, местную узнаваемость и доброжелательное отношение. Это не гарантирует проверок общения и не создаёт автоматический доход.</p><details class="profile-text-disclosure"><summary>Текст записи</summary><p class="feature-text">${escapeHtml(backgroundDetails.feature.text)}</p></details>`
                    : `<p class="feature-text">${escapeHtml(backgroundDetails.feature.text)}</p>`
                }
              </details>
            `
            : ""
        }
      </div>

      ${personaFields.length ? `<div class="feature-list">
        ${personaFields.map(([label, value]) => `<details class="feature-card profile-responsive-disclosure"
          data-profile-disclosure="background-persona-${label}" ${getClassModule(characterId) === "monk" ? "" : "open"}>
          <summary class="profile-disclosure-summary profile-feature-summary">
            <span class="feature-title" role="heading" aria-level="3">${escapeHtml(label)}</span>
          </summary>
          <p class="feature-text">${escapeHtml(value)}</p>
        </details>`).join("")}
      </div>` : ""}
    </section>
  `;
}

function renderFeatureRulesToggle(feature, character) {
  const featureName = String(feature?.name || "").trim();
  const rulesOverrides = character?.ui?.rulesOverrides ?? {};

  if (featureName === "Мастер на все руки") {
    return renderFeatureToggle({
      label: "Учитывать в расчётах",
      action: "toggle-jack-of-all-trades",
      enabled: !Boolean(rulesOverrides.disableJackOfAllTrades),
      title: "Мастер на все руки",
    });
  }

  if (featureName === "Боевой стиль: Дуэлянт") {
    return renderFeatureToggle({
      label: "Учитывать в расчётах",
      action: "toggle-dueling-style",
      enabled: !Boolean(rulesOverrides.disableDuelingStyle),
      title: "Боевой стиль: Дуэлянт",
    });
  }

  return "";
}

function renderClassFeatures(features, character, derived) {
  const projectedFeatures = Array.isArray(features) ? [...features] : [];
  const level = Number(character.profile?.level ?? 1);
  if (level >= 6 && !projectedFeatures.some((feature) =>
    ["Контрчары", "Countercharm"].includes(feature.name),
  )) {
    projectedFeatures.push({
      id: "countercharm-reference",
      level: 6,
      category: "Класс",
      name: "Контрчары",
      text: "",
    });
  }
  if (!projectedFeatures.length) return "";

  if (getClassModule(character.profile?.id) !== "monk" &&
      (usesSheetShell(character.profile?.id, "sheet") || isSaraUxV12())) {
    const featureEntries = projectedFeatures.filter((feature) => Number(feature.level ?? 1) <= level);
    const bodyMarkup = `
      <div class="ref">
        ${featureEntries.map((feature, index) => {
          const reference = getFeatureReference(feature, character, derived);
          return `
          <details class="feature-card feat" data-profile-disclosure="class-feature-${index}">
            <summary><span>${escapeHtml(feature.name)}</span><small>ур. ${escapeHtml(feature.level ?? "—")}</small></summary>
            <p>${escapeHtml(reference?.headline ?? feature.text)}</p>
            ${renderFeatureRulesToggle(feature, character)}
          </details>`;
        }).join("")}
      </div>`;
    return renderSaraFold("class-features", `Черты и умения (${featureEntries.length})`, bodyMarkup);
  }

  if (getClassModule(character.profile?.id) === "monk") {
    const referenceFeatures = getCharacterDescriptor(character.profile?.id)?.defaults?.profileReference?.features;
    const availableFeatures = (Array.isArray(referenceFeatures) ? referenceFeatures : SARA_PROFILE_FEATS).filter((feature) =>
      Number(feature.level) <= level);
    const featureEntries = availableFeatures.length
      ? availableFeatures.map((feature) => ({ ...feature, category: "Черта", id: `reference-${feature.level}-${feature.name}` }))
      : projectedFeatures.filter((feature) => Number(feature.level ?? 1) <= level);
    const summary = `Черты и умения (${featureEntries.length})`;
    const bodyMarkup = `
      <div class="ref">
        ${featureEntries.map((feature, index) => `
          <details class="feature-card feat" data-profile-disclosure="class-feature-${index}">
            <summary><span>${escapeHtml(feature.name)}</span><small>ур. ${escapeHtml(feature.level)}</small></summary>
            <p>${escapeHtml(feature.text)}</p>
          </details>`).join("")}
      </div>`;
    return renderSaraFold("class-features", summary, bodyMarkup);
  }

  return `
    <section class="panel-section" data-sara-key="profile-class-features">
      <div class="section-heading-row">
        <h2 class="section-title">${getClassModule(character.profile?.id) === "monk" ? `Черты и умения (${projectedFeatures.length})` : "Черты и умения"}</h2>
      </div>

      <div class="feature-list">
        ${projectedFeatures
          .map(
            (feature, index) => {
              const reference = getFeatureReference(feature, character, derived);
              return `
                <details
                  class="feature-card profile-responsive-disclosure"
                  data-profile-disclosure="class-feature-${index}"
                  ${getClassModule(character.profile?.id) === "monk" ? "" : "open"}
                >
                  <summary class="profile-disclosure-summary profile-feature-summary">
                    <span class="feature-topline">
                      <span class="feature-badge">${escapeHtml(feature.category ?? "Черта")}</span>
                      <span class="feature-level">Уровень ${escapeHtml(feature.level ?? "—")}</span>
                    </span>
                    <span class="feature-title" role="heading" aria-level="3">${escapeHtml(feature.name)}</span>
                  </summary>
                  ${
                    reference
                      ? `<p class="feature-text"><strong>${escapeHtml(reference.headline)}</strong></p><details class="profile-text-disclosure"><summary>Правило</summary><p class="feature-text">${escapeHtml(reference.details)}</p></details>${feature.text ? `<details class="profile-text-disclosure"><summary>Сохранённый текст записи</summary><p class="feature-text">${escapeHtml(feature.text)}</p></details>` : ""}`
                      : `<p class="feature-text">${escapeHtml(feature.text)}</p>`
                  }
                  ${renderFeatureRulesToggle(feature, character)}
                </details>
              `;
            },
          )
          .join("")}
      </div>
    </section>
  `;
}

function plainValue(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(plainValue).filter(Boolean).join(", ");
  if (value && typeof value === "object") {
    if (typeof value.name === "string") return value.name.trim();
    return Object.values(value).map(plainValue).filter(Boolean).join(" · ");
  }
  return "";
}

export function collectProfileFeatureEntries(character, derived) {
  const characterId = character.profile?.id;
  const level = Number(character.profile?.level ?? 1);
  const projectedFeatures = Array.isArray(character.classFeatures) ? [...character.classFeatures] : [];
  if (level >= 6 && !projectedFeatures.some((feature) =>
    ["Контрчары", "Countercharm"].includes(feature.name),
  )) {
    projectedFeatures.push({
      id: "countercharm-reference",
      level: 6,
      category: "Класс",
      name: "Контрчары",
      text: "",
    });
  }
  let classEntries;
  if (getClassModule(characterId) === "monk") {
    const referenceFeatures = getCharacterDescriptor(characterId)?.defaults?.profileReference?.features;
    const available = (Array.isArray(referenceFeatures) ? referenceFeatures : SARA_PROFILE_FEATS)
      .filter((feature) => Number(feature.level) <= level);
    classEntries = (available.length
      ? available
      : projectedFeatures.filter((feature) => Number(feature.level ?? 1) <= level))
      .map((feature) => ({ name: feature.name, level: Number(feature.level), text: feature.text }));
  } else {
    classEntries = projectedFeatures
      .filter((feature) => Number(feature.level ?? 1) <= level)
      .map((feature) => ({
        name: feature.name,
        level: Number(feature.level ?? 1),
        text: getFeatureReference(feature, character, derived)?.headline ?? feature.text,
      }));
  }
  const entries = [];
  const seen = new Set();
  const add = (source, name, text, entryLevel, tag) => {
    const cleanName = String(name ?? "").trim();
    if (!cleanName) return;
    const id = featureSlug(cleanName);
    if (seen.has(id)) return;
    seen.add(id);
    entries.push({ id, name: cleanName, level: entryLevel, source, tag, text: String(text ?? "").trim() });
  };
  for (const feature of classEntries) {
    const known = Number.isFinite(feature.level);
    add("class", feature.name, feature.text, known ? feature.level : 0, `ур. ${known ? feature.level : "—"}`);
  }
  const traits = Array.isArray(character.raceDetails?.traits) ? character.raceDetails.traits : [];
  for (const trait of traits) add("race", trait.name, getRaceTraitReference(trait) ?? trait.text, 0, "раса");
  const backgroundFeature = character.backgroundDetails?.feature;
  if (backgroundFeature?.name) add("background", backgroundFeature.name, backgroundFeature.text, 0, "предыстория");
  return entries;
}

function heroRaceCards(raceDetails) {
  if (!raceDetails) return [];
  const darkvision = raceDetails.darkvision;
  const darkvisionText = typeof darkvision === "string"
    ? darkvision.trim()
    : darkvision && typeof darkvision === "object"
      ? [
        Number.isFinite(darkvision.rangeFeet) ? `${darkvision.rangeFeet} футов` : "",
        plainValue(darkvision.description ?? darkvision.notes),
      ].filter(Boolean).join(" · ")
      : "";
  const speed = Number(raceDetails.speedFeet);
  const speedText = raceDetails.speedFeet != null && raceDetails.speedFeet !== "" && Number.isFinite(speed)
    ? `${speed} фт` : "";
  return [
    ["Размер", raceDetails.size],
    ["Скорость", speedText],
    ["Языки", raceDetails.languages],
    ["Тёмное зрение", darkvisionText],
    ["Сопротивления", raceDetails.resistances],
  ]
    .map(([label, value]) => ({ label, value: shortenText(plainValue(value), 100) }))
    .filter((card) => card.value && card.value !== "—");
}

function buildHeroAboutModel(character, passives) {
  const profile = character.profile ?? {};
  const lore = character.lore ?? {};
  const raceDetails = character.raceDetails;
  const backgroundDetails = character.backgroundDetails;
  const persona = backgroundDetails?.persona ?? {};
  const fields = [];
  const seen = new Set();
  const push = (label, value) => {
    const text = plainValue(value);
    if (!text || seen.has(label)) return;
    seen.add(label);
    fields.push({ label, value: text });
  };
  push("Кратко", profile.summary);
  push("Характер", lore.personality);
  push("Внешний вид", lore.appearance);
  push("Цель", lore.motivation);
  push("Привязанность", lore.bond || persona.bond);
  push("Слабость", lore.flaw || persona.flaw);
  push("Черта", persona.trait);
  push("Идеал", persona.ideal);
  const feature = backgroundDetails?.feature;
  return {
    fields,
    race: raceDetails?.name
      ? { title: `Раса: ${raceDetails.name}`, cards: heroRaceCards(raceDetails) }
      : null,
    background: backgroundDetails?.name && feature?.name
      ? {
        title: `Предыстория: ${backgroundDetails.name}`,
        features: [{ name: feature.name, text: shortenText(feature.text, 240) }],
      }
      : null,
    passives,
  };
}

function buildHeroLoreSections(character) {
  const biography = resolveLoreBiography(character.lore ?? {});
  if (!biography) return [];
  return biography.sections
    .map((section) => ({
      name: parseLoreSectionTitle(section.title).name || String(section.title ?? "").trim(),
      text: String(section.text ?? ""),
    }))
    .filter((section) => section.name || section.text);
}

export function buildHeroSectionsModel(character, derived, passives) {
  const profile = character.profile ?? {};
  const characterId = profile.id ?? "unknown";
  const entries = collectProfileFeatureEntries(character, derived);
  const stripTail = (value) => String(value ?? "").replace(/\s*\(.*\)\s*$/, "").trim();
  return {
    characterId,
    entries,
    abilities: hasCapability(characterId, "battleConsole")
      ? getAbilityCardsData(character, derived).map((card) => ({
        id: card.id,
        label: card.label,
        score: card.effectiveScore,
        modifier: formatSigned(card.mod).replace("-", "−"),
        check: formatSigned(card.checkValue).replace("-", "−"),
      }))
      : [],
    defaultPins: defaultPinIds(entries),
    pins: resolvePins(characterId, entries),
    openKeys: getHeroOpenKeys(characterId),
    path: buildPathModel(profile.level, entries),
    aboutPreview: [
      stripTail(character.raceDetails?.name ?? profile.race),
      stripTail(character.backgroundDetails?.name ?? profile.background),
    ].filter(Boolean).join(" · "),
    about: buildHeroAboutModel(character, passives),
    loreSections: buildHeroLoreSections(character),
  };
}

function renderLevelControl(level, editable = true, characterId = null) {
  const safeLevel = Math.max(1, Number(level ?? 1));
  const controls = getClassModule(characterId) === "monk" && !editable
    ? ""
    : `<div class="level-stat-row__controls"${editable ? "" : " hidden"}>
          <button
            type="button"
            class="level-inline-btn"
            data-action="level-adjust"
            data-delta="1"
            aria-label="Повысить уровень"
            title="Повысить уровень"
          >
            ▴
          </button>

          <button
            type="button"
            class="level-inline-btn"
            data-action="level-adjust"
            data-delta="-1"
            aria-label="Понизить уровень"
            title="Понизить уровень"
          >
            ▾
          </button>
        </div>`;
  return `
    <div class="hero-stat-card hero-stat-card--level-control">
      <div class="hero-stat-label">Уровень</div>

      <div class="level-stat-row" aria-label="Управление уровнем персонажа">
        <div class="hero-stat-value level-stat-row__value">
          ${escapeHtml(safeLevel)}
        </div>

        ${controls}
      </div>
    </div>
  `;
}

function renderHeroStat(label, value) {
  if (value == null || value === "" || value === "—") return "";
  return `
    <div class="hero-stat-card">
      <div class="hero-stat-label">${escapeHtml(label)}</div>
      <div class="hero-stat-value">${escapeHtml(value)}</div>
    </div>
  `;
}

export function renderProfile(root, character, derived, options = {}) {
  if (!root) return;

  if (currentDisclosureCharacterId && !profileDisclosureStates.has(currentDisclosureCharacterId)) {
    profileDisclosureStates.set(currentDisclosureCharacterId, getProfileDisclosureState());
  }
  const characterId = character.profile?.id ?? "unknown";
  const disclosureState = profileDisclosureStates.get(characterId) ?? new Map();
  const profile = character.profile ?? {};

  const isSara = getClassModule(characterId) === "monk";
  const isShellProfile = usesSheetShell(characterId, "sheet") || isSaraUxV12();
  const part = isShellProfile ? (options?.part ?? "all") : "all";
  const showSummary = part !== "sheet";
  const showSheet = part !== "summary";
  const editable = Boolean(character.ui?.abilitiesEditable);
  const editing = getClassModule(characterId) === "monk"
    ? isProfileEditing(characterId)
    : getProfilePresentationEditing(character);
  const speedFeet = derived?.monk?.speedFeet ?? character.combat?.speedFeet ??
    character.raceDetails?.speedFeet;
  const passiveSkillValue = (skillId) => {
    const value = derived?.skills?.[skillId];
    return typeof value === "number" && Number.isFinite(value) ? 10 + value : "—";
  };
  const passiveInsight = getClassModule(characterId) === "monk"
    ? derived?.passiveInsight
    : passiveSkillValue("insight");
  const passiveInvestigation = getClassModule(characterId) === "monk"
    ? derived?.passiveInvestigation
    : passiveSkillValue("investigation");
  const heroStats = (isSara ? [
    renderLevelControl(profile.level, editing, characterId),
    renderHeroStat("КД", derived?.armorClass ?? "—"),
    renderHeroStat("Скорость", Number.isFinite(speedFeet) ? `${speedFeet} фт` : null),
    renderHeroStat("Мастерство", formatSigned(derived?.proficiencyBonus)),
    renderHeroStat("Инициатива", derived?.formattedInitiative ?? "—"),
    renderHeroStat("Пасс. восприятие", derived?.passivePerception ?? "—"),
  ] : [
    renderLevelControl(profile.level, true, characterId),
    renderHeroStat("КД", derived?.armorClass ?? "—"),
    renderHeroStat("Скорость", Number.isFinite(speedFeet) ? `${speedFeet} фт` : null),
    renderHeroStat("Бонус мастерства", formatSigned(derived?.proficiencyBonus)),
    renderHeroStat("Инициатива", derived?.formattedInitiative ?? "—"),
    renderHeroStat("Пассивная внимательность", derived?.passivePerception ?? "—"),
    renderHeroStat("Сл заклинаний", derived?.spellSaveDc ?? derived?.spellStats?.spellSaveDc ?? "—"),
    renderHeroStat(
      "Атака заклинанием",
      derived?.formattedSpellAttackBonus ?? derived?.spellStats?.spellAttackBonus ?? "—",
    ),
  ]).filter(Boolean);

  const saraStats = isSara ? `
    <div class="stats five${isSara && isSaraUxV12() && editing ? " stats--editing" : ""}">
      <div class="hero-stat-card stat level-stat-card">
        <span class="stat-icon" aria-hidden="true">${icon("flag")}</span><small>Уровень</small><b>${escapeHtml(profile.level ?? "—")}</b>
        ${editing ? `<div class="level-stat-row__controls">
          <button type="button" class="level-inline-btn" data-action="level-adjust" data-delta="-1" aria-label="Понизить уровень" title="Понизить уровень">${icon("minus", { size: "sm" })}</button>
          <button type="button" class="level-inline-btn" data-action="level-adjust" data-delta="1" aria-label="Повысить уровень" title="Повысить уровень">${icon("plus", { size: "sm" })}</button>
        </div>` : ""}
      </div>
      <div class="hero-stat-card stat"><span class="stat-icon" aria-hidden="true">${icon("shield")}</span><small>КД</small><b>${escapeHtml(derived?.armorClass ?? "—")}</b></div>
      <div class="hero-stat-card stat"><span class="stat-icon" aria-hidden="true">${icon("wind")}</span><small>Скорость</small><b aria-label="${escapeHtml(Number.isFinite(speedFeet) ? `${speedFeet} футов` : "Не указана")}">${escapeHtml(Number.isFinite(speedFeet) ? `${speedFeet}` : "—")}</b></div>
      <div class="hero-stat-card stat"><span class="stat-icon" aria-hidden="true">${icon("plus")}</span><small>Мастерство</small><b>${escapeHtml(formatSigned(derived?.proficiencyBonus))}</b></div>
      <div class="hero-stat-card stat"><span class="stat-icon" aria-hidden="true">${icon("d20")}</span><small>Инициатива</small><b>${escapeHtml(derived?.formattedInitiative ?? "—")}</b></div>
    </div>
    <div class="profile-passives-heading">Пассивные чувства</div>
    <div class="stats three">
      <div class="hero-stat-card stat"><small>Восприятие</small><b>${escapeHtml(derived?.passivePerception ?? "—")}</b></div>
      <div class="hero-stat-card stat"><small>Проницательность</small><b>${escapeHtml(derived?.passiveInsight ?? "—")}</b></div>
      <div class="hero-stat-card stat"><small>Расследование</small><b>${escapeHtml(derived?.passiveInvestigation ?? "—")}</b></div>
    </div>` : "";

  const editToggleAction = getClassModule(characterId) === "monk" ? "toggle-profile-edit" : "toggle-abilities-edit";
  const editButtonMarkup = `<button type="button" class="btn profile-edit-toggle${editing ? " gold" : ""}" data-action="${editToggleAction}">${editing ? "Готово" : "Править"}</button>`;
  const heroPassives = [
    ["Восприятие", derived?.passivePerception],
    ["Проницательность", passiveInsight],
    ["Расследование", passiveInvestigation],
  ]
    .filter(([, value]) => value != null && value !== "—")
    .map(([label, value]) => ({ label, value: String(value) }));
  const heroSectionsMarkup = part === "summary" && (isSara || isShellProfile)
    ? renderHeroSections(buildHeroSectionsModel(character, derived, heroPassives))
    : "";
  const sheetBanner = editing
    ? `<div class="banner profile-edit-banner"><b>Режим правки</b><br>${isSara
      ? "Можно менять исходные значения характеристик, владение спасбросками и навыками; расчёты пересчитываются сразу. Уровень меняется на вкладке «Герой»."
      : "Изменения характеристик пересчитываются сразу."}</div>`
    : "";
  const sheetLevelNow = Math.max(1, Number(profile.level ?? 1));
  const sheetLevelControl = editing && getClassModule(characterId) !== "artificer"
    ? `<div class="sheet-level-control" data-sara-key="sheet-level-control">
      <span class="sheet-level-control__label">Уровень ${escapeHtml(profile.level ?? "—")}</span>
      <button type="button" class="level-inline-btn" data-action="level-adjust" data-delta="-1" aria-label="Понизить уровень" title="Понизить уровень"${sheetLevelNow <= 1 ? " disabled" : ""}>${icon("minus", { size: "sm" })}</button>
      <button type="button" class="level-inline-btn" data-action="level-adjust" data-delta="1" aria-label="Повысить уровень" title="Повысить уровень"${sheetLevelNow >= 20 ? " disabled" : ""}>${icon("plus", { size: "sm" })}</button>
    </div>`
    : "";
  const abilityPlannerMarkup = editing && character.ui?.abilitiesEditable
    ? renderAbilityPlanner({
      abilities: character.abilities,
      level: profile.level,
      minScore: getClassModule(characterId) === "monk" ? 1 : 8,
    })
    : "";
  const sheetActiveSegment = getSheetSegment(characterId);
  const sheetMiniBar = renderSheetMiniBar(profile, derived);
  const sheetSegmentsMarkup = renderSheetSegments(sheetActiveSegment);
  const sheetHeadMarkup = `<div class="head sara-tab-heading" data-sara-key="sheet-heading">
      <div class="sara-profile-heading-text">
        <h2>Лист</h2>
        <div class="sub">Характеристики, навыки и умения</div>
      </div>
      ${sheetLevelControl}${editButtonMarkup}
    </div>
    <div class="main${isSara ? "" : " aurelia-profile-shell"}" data-sara-key="sheet-main" data-sheet-active="${sheetActiveSegment}">
      ${sheetMiniBar}${sheetSegmentsMarkup}${sheetBanner}${abilityPlannerMarkup}`;

  const markup = `
    ${!showSummary ? sheetHeadMarkup : isSara ? `${part === "summary" ? "" : `<div class="head sara-tab-heading" data-sara-key="profile-heading">
      <div class="sara-profile-heading-text">
        <h2>Профиль</h2>
        <div class="sub">Монах ${escapeHtml(profile.level ?? "—")} · ${escapeHtml(profile.subclass ?? "Открытая ладонь")}</div>
      </div>
      ${part === "all" ? editButtonMarkup : ""}
    </div>`}
    <div class="main${part === "summary" ? " profile-part-summary" : ""}">
      ${editing ? `<div class="banner profile-edit-banner"><b>Режим правки</b><br>Можно менять уровень, исходные значения характеристик, владение спасбросками и навыками; расчёты пересчитываются сразу.</div>` : ""}
      ${part === "summary" ? saraStats.replace(/\s*<div class="profile-passives-heading">[\s\S]*$/, "") : saraStats}
    ` : isShellProfile ? `${part === "summary" ? "" : `<div class="head sara-tab-heading" data-sara-key="profile-heading">
      <div class="sara-profile-heading-text">
        <h2>Профиль</h2>
        <div class="sub">${escapeHtml(profile.className ?? "Бард")} · ${escapeHtml(profile.subclass ?? "")}</div>
      </div>
      ${part === "all" ? editButtonMarkup : ""}
    </div>`}
    <div class="main aurelia-profile-shell${part === "summary" ? " profile-part-summary" : ""}">
      ${editing && part === "all" ? `<div class="banner profile-edit-banner"><b>Режим правки</b><br>Изменения характеристик пересчитываются сразу.</div>` : ""}
      <div class="stats five">
        <div class="hero-stat-card stat level-stat-card"><span class="stat-icon" aria-hidden="true">${icon("flag")}</span><small>Уровень</small><b>${escapeHtml(profile.level ?? "—")}</b></div>
        <div class="hero-stat-card stat"><span class="stat-icon" aria-hidden="true">${icon("shield")}</span><small>КД</small><b>${escapeHtml(derived?.armorClass ?? "—")}</b></div>
        <div class="hero-stat-card stat"><span class="stat-icon" aria-hidden="true">${icon("wind")}</span><small>Скорость</small><b aria-label="${escapeHtml(Number.isFinite(speedFeet) ? `${speedFeet} футов` : "Не указана")}">${escapeHtml(Number.isFinite(speedFeet) ? `${speedFeet}` : "—")}</b></div>
        <div class="hero-stat-card stat"><span class="stat-icon" aria-hidden="true">${icon("plus")}</span><small>Мастерство</small><b>${escapeHtml(formatSigned(derived?.proficiencyBonus))}</b></div>
        <div class="hero-stat-card stat"><span class="stat-icon" aria-hidden="true">${icon("d20")}</span><small>Инициатива</small><b>${escapeHtml(derived?.formattedInitiative ?? "—")}</b></div>
      </div>
      ${part === "summary" ? "" : `<div class="profile-passives-heading">Пассивные чувства</div>
      <div class="stats three" data-sara-key="profile-passives">
        <div class="hero-stat-card stat"><small>Восприятие</small><b>${escapeHtml(derived?.passivePerception ?? "—")}</b></div>
        <div class="hero-stat-card stat"><small>Проницательность</small><b>${escapeHtml(passiveInsight ?? "—")}</b></div>
        <div class="hero-stat-card stat"><small>Расследование</small><b>${escapeHtml(passiveInvestigation ?? "—")}</b></div>
      </div>`}
    ` : `<section class="panel-section panel-section--hero" data-sara-key="profile-summary">
      <div class="profile-hero">
        <div class="profile-hero-main">
          <div class="profile-name-row">
            <h1 class="profile-name">${escapeHtml(profile.name ?? "Безымянный персонаж")}</h1>
          </div>

          <div class="profile-tag-row">
            ${renderTag(profile.race ?? "—")}
            ${profile.subrace ? renderTag(profile.subrace) : ""}
            ${renderTag(profile.className ?? "—")}
            ${profile.subclass ? renderTag(profile.subclass) : ""}
            ${profile.background ? renderTag(profile.background) : ""}
            ${profile.alignment ? renderTag(profile.alignment) : ""}
          </div>

          <div class="profile-hero-stats">
            ${heroStats.join("")}
          </div>
        </div>
      </div>
    </section>`}

    ${!showSheet ? "" : part === "sheet" ? renderSheetAbilitiesSection(character, derived) : renderAbilitiesSection(character, derived)}
    ${showSheet && part !== "sheet" ? renderSkillsSection(character, derived) : ""}
    ${!showSheet ? "" : isSara || isShellProfile ? `
    <h2>Подробнее</h2>
    ${renderRaceDetails(character.raceDetails, characterId)}
    ${renderBackgroundDetails(character.backgroundDetails, characterId)}
    ${renderClassFeatures(character.classFeatures, character, derived)}
    ` : `
    ${profile.summary && !isShellProfile
      ? `<details class="profile-summary-disclosure profile-responsive-disclosure" data-profile-disclosure="hero-summary" open><summary class="profile-disclosure-summary">Описание персонажа</summary><p class="profile-summary">${escapeHtml(profile.summary)}</p></details>`
      : ""}
    ${renderRaceDetails(character.raceDetails, characterId)}
    ${renderBackgroundDetails(character.backgroundDetails, characterId)}
    ${renderClassFeatures(character.classFeatures, character, derived)}
    `}
    ${isSara || isShellProfile ? `${heroSectionsMarkup}</div>` : ""}
  `;

  setPanelMarkup(root, markup, characterId);
  applyProfileDisclosureState(disclosureState, characterId);
  if (isSaraUxV12() && (isSara || part === "sheet")) {
    bindSaraV12SkillDisclosure(root, character, derived);
  }
}

export { renderBackgroundDetails };