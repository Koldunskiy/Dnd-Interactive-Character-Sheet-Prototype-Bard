import {
  escapeHtml,
  renderSpellFacts,
  renderTextParagraph,
  renderSpellBody,
  getBaseSpellFactItems,
  renderSpellCardHeader,
  renderSpellSummaryLine,
  renderSpellCombatStats,
  getSpellGeometryFactItem,
} from "./shared/spell-card.js";
import {
  isCantripSelected,
  isPreparedSpellSelected,
  isGrantedSpell,
  buildCharacterSpellCollections,
  getCharacterSpellLibrary,
} from "../selectors/spellcasting.js";
import { renderSpellIcon } from "./render-spells.js";
import { usesSheetShell } from "../characters.js";


function sortSpells(spells) {
  return [...spells].sort((left, right) => {
    if (left.level !== right.level) {
      return left.level - right.level;
    }


    return String(left.name).localeCompare(String(right.name), "ru");
  });
}


function getSpellFactItems(spell) {
  const items = [...getBaseSpellFactItems(spell)];

  const geometryItem = getSpellGeometryFactItem(spell);
  if (geometryItem) {
    const hasBaseRange = items.some((item) => item?.label === "Дистанция");
    if (hasBaseRange) {
      const index = items.findIndex((item) => item?.label === "Дистанция");
      items[index] = geometryItem;
    } else {
      items.push(geometryItem);
    }
  }

  if (spell.classes) {
    items.push({
      label: "Классы",
      value: Array.isArray(spell.classes) ? spell.classes.join(", ") : spell.classes,
    });
  }

  return items;
}


function getSpellSelectionState(character, spell) {
  const level = character?.profile?.level ?? 1;
  const granted = isGrantedSpell(character, spell.id);
  const collections = buildCharacterSpellCollections(character);
  const cantripSelected = Number(spell.level) === 0 && isCantripSelected(character, spell.id);
  const preparedSelected =
    Number(spell.level) > 0 && isPreparedSpellSelected(character, spell.id);
  const isSelected = granted || cantripSelected || preparedSelected;
  const currentCount = Number(spell.level) === 0
    ? collections.counts.classCantrips
    : collections.counts.knownSpells;
  const limit = Number(spell.level) === 0
    ? collections.limits.classCantrips
    : collections.limits.knownSpells;

  return {
    isGranted: granted,
    isSelected,
    isCantrip: Number(spell.level) === 0,
    isPrepared: Number(spell.level) > 0,
    cannotAdd: !isSelected && currentCount >= limit,
    overLimit: Math.max(0, currentCount - limit),
    isAvailable:
      !spell.availableFromLevel || Number(spell.availableFromLevel) <= Number(level),
  };
}


function renderSelectionStatus(spell, state) {
  const statuses = [];

  if (!state.isAvailable) {
    statuses.push(
      `<span class="spell-library-status spell-library-status--locked">Недоступно до ${escapeHtml(
        `${spell.availableFromLevel} уровня`,
      )}</span>`,
    );
  }

  if (state.isGranted) {
    statuses.push(
      `<span class="spell-library-status spell-library-status--granted">Получено от происхождения, наследия или особенности</span>`,
    );
  }

  return statuses.join("");
}


function renderSelectionAction(spell, state) {
  if (state.isGranted) {
    return "";
  }

  if (!state.isSelected && !state.isAvailable) {
    return "";
  }

  const buttonLabel = state.isSelected
    ? state.isCantrip ? "Убрать заговор" : "Убрать из известных"
    : state.isCantrip ? "Выбрать заговор" : "Выбрать заклинание";


  const mode = state.isCantrip ? "cantrip" : "prepared";


  return `
    <button
      type="button"
      class="spell-card-select ${state.isSelected ? "is-selected" : ""}"
      data-spell-library-select="${escapeHtml(spell.id)}"
      data-spell-library-mode="${escapeHtml(mode)}"
      aria-pressed="${state.isSelected ? "true" : "false"}"
      ${!state.isSelected && state.cannotAdd ? "disabled" : ""}
    >
      ${escapeHtml(state.cannotAdd ? state.overLimit ? "Превышен лимит" : "Лимит заполнен" : buttonLabel)}
    </button>
  `;
}

function renderLibraryCompactMeta(spell, state) {
  const facts = [
    {
      label: "Время",
      value: spell.castTime ?? spell.castingTime,
    },
    {
      label: "Дистанция",
      value: getSpellGeometryFactItem(spell)?.value ?? spell.range,
    },
  ].filter((fact) => fact.value);

  const items = [
    `<span class="spell-library-compact-meta__item">${escapeHtml(
      Number(spell.level) === 0 ? "Заговор" : `${spell.level} круг`,
    )}</span>`,
    ...facts.map(
      (fact) => `
        <span class="spell-library-compact-meta__item">
          <strong>${escapeHtml(fact.label)}:</strong>
          ${escapeHtml(fact.value)}
        </span>
      `,
    ),
    spell.concentration
      ? `<span class="spell-library-compact-meta__item">Концентрация</span>`
      : "",
    spell.ritual
      ? `<span class="spell-library-compact-meta__item">Ритуал</span>`
      : "",
    renderSelectionStatus(spell, state),
  ].filter(Boolean);

  return `
    <div class="spell-library-compact-meta">
      ${items.join("")}
    </div>
  `;
}

function renderSpellCard(spell, character, expandedSpellIds, spellStats) {
  const state = getSpellSelectionState(character, spell);
  const isExpanded = expandedSpellIds.includes(spell.id);
  const contentId = `spell-library-content-${String(spell.id)}`;
  const toggleLabel = isExpanded ? "Свернуть" : "Подробнее";
  const summary = String(spell.summary ?? "").trim();
  const description = String(spell.description ?? "").trim();
  const distinctSummary =
    summary && description && summary !== description
      ? `
        <section class="spell-library-summary-details">
          <h4>Кратко</h4>
          ${renderTextParagraph("spell-library-summary-details__text", summary)}
        </section>
      `
      : "";

  return `
    <article class="spell-card spell-card--library ${isExpanded ? "spell-card--expanded" : "spell-card--collapsed"} ${state.isSelected ? "spell-card--selected" : ""} ${state.isGranted ? "spell-card--granted" : ""}">
      ${renderSpellIcon(spell)}
      ${renderSpellCardHeader({
        name: spell.name,
        originalName: spell.originalName,
      })}

      ${renderLibraryCompactMeta(spell, state)}

      <div class="spell-card-footer">
        <div class="spell-card-footer-actions">
          ${renderSelectionAction(spell, state)}

          <button
            type="button"
            class="spell-card-toggle"
            data-spell-library-toggle="${escapeHtml(spell.id)}"
            aria-expanded="${isExpanded ? "true" : "false"}"
            aria-controls="${contentId}"
          >
            ${toggleLabel}
          </button>
        </div>
      </div>

      <div
        id="${contentId}"
        class="spell-card-expandable"
        ${isExpanded ? "" : "hidden"}
      >
        ${
          isExpanded
            ? `
              <div class="spell-library-card-meta">
                <span>${escapeHtml(spell.school ?? "Школа не указана")}</span>
                <span>${escapeHtml(spell.sourceBook ?? "Источник не указан")}</span>
              </div>
              ${distinctSummary}
              ${renderSpellFacts(getSpellFactItems(spell))}
              ${renderSpellCombatStats(spell, spellStats)}

              ${renderSpellBody(
                renderTextParagraph(
                  "spell-description",
                  spell.description ?? spell.summary,
                ),
                spell.upcast
                  ? `
                    <section class="spell-upcast">
                      <h4 class="spell-upcast__title">Ячейка выше</h4>
                      ${renderTextParagraph("spell-upcast__body", spell.upcast)}
                    </section>
                  `
                  : "",
                renderTextParagraph("spell-notes", spell.notes),
              )}

              ${
                spell.sourceUrl
                  ? `
                    <div class="spell-card-footer spell-card-footer--expanded">
                      <a
                        class="spell-card-link"
                        href="${escapeHtml(spell.sourceUrl)}"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Открыть источник
                      </a>
                    </div>
                  `
                  : ""
              }
            `
            : ""
        }
      </div>
    </article>
  `;
}

function renderToolbar(character) {
  const collections = buildCharacterSpellCollections(character);


  return `
    <div class="section-heading-row">
      <div>
        ${usesSheetShell(character.profile?.id, "sheet")
          ? `<header class="head sara-tab-heading"><h2 class="section-title">Библиотека заклинаний</h2></header>`
          : `<h2 class="section-title">Библиотека заклинаний</h2>`}
        <p class="section-subtitle">
          Заговоры: ${escapeHtml(collections.counts.cantrips)} всего, ${escapeHtml(collections.counts.classCantrips)}/${escapeHtml(collections.limits.classCantrips)} классовых; известных заклинаний: ${escapeHtml(collections.counts.knownSpells)}/${escapeHtml(collections.limits.knownSpells)}.
          ${collections.counts.classCantrips > collections.limits.classCantrips || collections.counts.knownSpells > collections.limits.knownSpells
            ? `<strong class="spell-limit-warning">Превышен лимит: заговоры +${Math.max(0, collections.counts.classCantrips - collections.limits.classCantrips)}, заклинания +${Math.max(0, collections.counts.knownSpells - collections.limits.knownSpells)}.</strong>`
            : ""}
        </p>
      </div>
    </div>
  `;
}


function renderSpellLibraryFilters(
  allSpells,
  character,
  state,
) {
  const {
    selectedLevel,
    selectionFilter,
    schoolFilter,
    searchQuery,
    concentrationOnly,
    ritualOnly,
    availableOnly,
  } = state;

  const levels = [
    "all",
    ...new Set(
      allSpells.map((spell) => String(spell.level)),
    ),
  ];

  const schools = [
    "all",
    ...new Set(
      allSpells
        .map((spell) => spell.school)
        .filter(Boolean)
        .sort((left, right) => left.localeCompare(right, "ru")),
    ),
  ];

  return `
    <div class="spell-library-toolbar">
      <label class="spell-library-search">
        <span class="sr-only">Поиск заклинаний</span>
        <input
          type="search"
          value="${escapeHtml(searchQuery)}"
          placeholder="Поиск: имя, школа, эффект…"
          data-spell-library-search
          autocomplete="off"
        />
      </label>

      <details class="library-filter">
        <summary>${selectedLevel === "all" ? "Все круги" : Number(selectedLevel) === 0 ? "Заговоры" : `${escapeHtml(selectedLevel)} круг`}</summary>
        <div class="spell-library-filters" aria-label="Уровень заклинания">
          ${levels.map((level) => {
            const active = String(selectedLevel) === String(level);

            const label = level === "all"
              ? "Все"
              : Number(level) === 0
                ? "Заговоры"
                : `${level}`;

            return `
              <button
                type="button"
                class="spell-filter-chip ${active ? "is-active" : ""}"
                data-spell-library-level="${escapeHtml(level)}"
                aria-pressed="${active ? "true" : "false"}"
              >
                ${escapeHtml(label)}
              </button>
            `;
          }).join("")}
        </div>
      </details>
      <details class="library-filter">
        <summary>${schoolFilter === "all" ? "Все школы" : escapeHtml(schoolFilter)}</summary>
        <div class="spell-library-filters" aria-label="Школа магии">
          ${schools.map((school) => {
            const active = schoolFilter === school;

            return `
              <button
                type="button"
                class="spell-filter-chip ${active ? "is-active" : ""}"
                data-spell-library-school="${escapeHtml(school)}"
                aria-pressed="${active ? "true" : "false"}"
              >
                ${escapeHtml(
                  school === "all" ? "Все школы" : school,
                )}
              </button>
            `;
          }).join("")}
        </div>
      </details>
      <div class="spell-library-selection-filters">
        <button
          type="button"
          class="spell-filter-chip ${
            selectionFilter === "selected" ? "is-active" : ""
          }"
          data-spell-library-selection="selected"
          aria-pressed="${
            selectionFilter === "selected" ? "true" : "false"
          }"
        >
          Выбранные
        </button>

        <button
          type="button"
          class="spell-filter-chip ${
            concentrationOnly ? "is-active" : ""
          }"
          data-spell-library-flag="concentrationOnly"
          aria-pressed="${concentrationOnly ? "true" : "false"}"
        >
          Концентрация
        </button>

        <button
          type="button"
          class="spell-filter-chip ${
            ritualOnly ? "is-active" : ""
          }"
          data-spell-library-flag="ritualOnly"
          aria-pressed="${ritualOnly ? "true" : "false"}"
        >
          Ритуал
        </button>

        <button
          type="button"
          class="spell-filter-chip ${
            availableOnly ? "is-active" : ""
          }"
          data-spell-library-flag="availableOnly"
          aria-pressed="${availableOnly ? "true" : "false"}"
        >
          Доступные
        </button>
      </div>
    </div>
  `;
}

function normalizeSearchValue(value) {
  return String(value ?? "")
    .toLocaleLowerCase("ru-RU")
    .replace(/ё/g, "е")
    .trim();
}

function spellMatchesSearch(spell, searchQuery) {
  const query = normalizeSearchValue(searchQuery);

  if (!query) {
    return true;
  }

  const haystack = [
    spell.name,
    spell.originalName,
    spell.school,
    spell.summary,
    spell.description,
  ]
    .map(normalizeSearchValue)
    .join(" ");

  return haystack.includes(query);
}


export function renderSpellLibrary(root, character, derived = null) {
  if (!root) {
    return;
  }


  const sharedSpellStats = {
    spellSaveDc: derived?.spellStats?.spellSaveDc ?? derived?.spellSaveDc ?? null,
    spellcastingModifier:
      derived?.spellStats?.spellcastingModifier ?? null,
    spellAttackBonus:
      derived?.spellStats?.spellAttackBonus ?? derived?.spellAttackBonus ?? null,
    formattedSpellAttackBonus:
      derived?.spellStats?.formattedSpellAttackBonus ??
      derived?.formattedSpellAttackBonus ??
      null,
  };


  const selectedLevel = character?.ui?.spellLibrary?.selectedLevel ?? "all";
  const selectionFilter = character.ui?.spellLibrary?.selectionFilter ?? "all";
  const schoolFilter = character?.ui?.spellLibrary?.schoolFilter ?? "all";
  const searchQuery = character?.ui?.spellLibrary?.searchQuery ?? "";
  const concentrationOnly = Boolean(
    character?.ui?.spellLibrary?.concentrationOnly,
  );
  const ritualOnly = Boolean(
    character?.ui?.spellLibrary?.ritualOnly,
  );
  const availableOnly = Boolean(
    character?.ui?.spellLibrary?.availableOnly,
  );
  const characterLevel = Number(character?.profile?.level ?? 1);
  const expandedSpellIds = Array.isArray(character?.ui?.spellLibrary?.expandedSpellIds)
    ? character.ui.spellLibrary.expandedSpellIds
    : [];


  const allSpells = sortSpells(getCharacterSpellLibrary(character));

  const filteredSpells = allSpells.filter((spell) => {
    const matchesLevel = (
      selectedLevel === "all"
      || String(spell.level) === String(selectedLevel)
    );

    if (!matchesLevel) {
      return false;
    }

    if (
      schoolFilter !== "all"
      && spell.school !== schoolFilter
    ) {
      return false;
    }

    if (concentrationOnly && !spell.concentration) {
      return false;
    }

    if (ritualOnly && !spell.ritual) {
      return false;
    }

    if (
      availableOnly
      && Number(spell.availableFromLevel ?? 1) > characterLevel
    ) {
      return false;
    }

    if (!spellMatchesSearch(spell, searchQuery)) {
      return false;
    }

    if (selectionFilter === "selected") {
      return (
        isCantripSelected(character, spell.id)
        || isPreparedSpellSelected(character, spell.id)
        || isGrantedSpell(character, spell.id)
      );
    }

    return true;
  });


  root.innerHTML = `
    <section class="panel-section">
      ${renderToolbar(character)}
      ${renderSpellLibraryFilters(
        allSpells,
        character,
        {
          selectedLevel,
          selectionFilter,
          schoolFilter,
          searchQuery,
          concentrationOnly,
          ritualOnly,
          availableOnly,
        },
      )}

      <p class="library-count" role="status">Найдено ${filteredSpells.length} из ${allSpells.length}</p>
      <div class="spell-grid spell-grid--library">
        ${
          filteredSpells.length
            ? filteredSpells
                .map((spell) => renderSpellCard(spell, character, expandedSpellIds, sharedSpellStats))
                .join("")
            : `<p class="empty-copy">${
                  selectionFilter === "selected"
                    ? "Нет выбранных заклинаний для текущего фильтра."
                    : "По этим условиям ничего не найдено. Измените запрос или фильтры."
                }</p>`
        }
      </div>
    </section>
  `;
}
