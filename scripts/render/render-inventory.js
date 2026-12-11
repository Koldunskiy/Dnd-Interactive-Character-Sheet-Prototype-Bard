import { getItemRuleReference } from "../rule-reference.js";
import { setPanelMarkup } from "./sara-dom.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

const ATTUNEMENT_SLOTS = 3;
const INVENTORY_FILTERS = ["all", "equipped", "weapon", "consumable", "other"];
const INVENTORY_FILTER_LABELS = { all: "Всё", equipped: "Используется", weapon: "Оружие", consumable: "Расходники", other: "Прочее" };
let activeInventoryFilter = "all";
export function getInventoryFilter() { return activeInventoryFilter; }
export function setInventoryFilter(value) {
  activeInventoryFilter = INVENTORY_FILTERS.includes(value) ? value : "all";
  return activeInventoryFilter;
}
export function getInventoryItemCategory(item) {
  if (item?.type === "weapon" || item?.weapon) return "weapon";
  if (item?.type === "consumable" || item?.consumable || item?.stackable === true) return "consumable";
  return "other";
}
function isRussianTag(tag) {
  const value = String(tag ?? "").trim();
  return value !== "" && !/[A-Za-z]/.test(value);
}

function renderItemMetaRow(label, value) {
  if (value == null || value === "") {
    return "";
  }

  return `
    <div class="resource-row resource-row--hp-meta">
      <span class="resource-row-title">${escapeHtml(label)}</span>
      <span class="resource-row-meta">${escapeHtml(value)}</span>
    </div>
  `;
}

function formatItemResource(resource) {
  if (!resource || resource.max == null) {
    return "";
  }

  const current = Number(resource.current ?? 0);
  const max = Number(resource.max ?? 0);
  const refresh = resource.refresh ? ` · ${resource.refresh}` : "";

  return `${current}/${max}${refresh}`;
}

function renderItemResource(label, resource) {
  return renderItemMetaRow(label, formatItemResource(resource));
}

function renderWeaponSummary(item) {
  if (!item.weapon) {
    return "";
  }

  const weapon = item.weapon;
  const properties = Array.isArray(weapon.properties) ? weapon.properties.join(", ") : "";

  return `
    <div class="info-card-text">
      Атака: <strong>${escapeHtml(weapon.attackStat ?? "—")}</strong><br>
      Урон: <strong>${escapeHtml(weapon.damageDice ?? "—")}</strong><br>
      Тип урона: ${escapeHtml(weapon.damageType ?? "—")}<br>
      Свойства: ${escapeHtml(properties || "—")}
    </div>
  `;
}

function renderArmorSummary(item) {
  if (!item.armor) {
    return "";
  }

  const armor = item.armor;
  const dexCap = armor.dexCap == null ? "без ограничений" : armor.dexCap;

  return `
    <div class="info-card-text">
      Категория: <strong>${escapeHtml(armor.category ?? "—")}</strong><br>
      Базовый КД: <strong>${escapeHtml(armor.baseAc ?? "—")}</strong><br>
      Лимит ЛОВ: ${escapeHtml(dexCap)}
    </div>
  `;
}

function renderFocusSummary(item) {
  if (!item.focus) {
    return "";
  }

  const classes = Array.isArray(item.focus.classes) ? item.focus.classes.join(", ") : "";
  const notes = item.focus.notes ? `<br>${escapeHtml(item.focus.notes)}` : "";

  return `
    <div class="info-card-text">
      Фокусировка для: <strong>${escapeHtml(classes || "—")}</strong><br>
      ${notes}
    </div>
  `;
}

function renderConsumableSummary(item) {
  if (!item.consumable) {
    return "";
  }

  return `
    <div class="info-card-text">
      Эффект: <strong>${escapeHtml(item.consumable.effect ?? "—")}</strong><br>
      Формула: <strong>${escapeHtml(item.consumable.formula ?? "—")}</strong>
    </div>
  `;
}

function getItemNoteRows(note) {
  const lines = String(note ?? "").split(/\r?\n/);
  const estimatedRows = lines.reduce(
    (total, line) => total + Math.max(1, Math.ceil(line.length / 18)),
    0,
  );

  return Math.max(3, estimatedRows);
}

function renderItemDetails(item) {
  const reference = getItemRuleReference(item);
  return [
    renderWeaponSummary(item),
    renderArmorSummary(item),
    renderFocusSummary(item),
    renderConsumableSummary(item),
    reference
      ? `<section class="inventory-rule-reference"><h4>Справка предмета</h4><p class="info-card-text">${escapeHtml(reference)}</p></section>`
      : "",
    item.notes
      ? `<section class="inventory-item-notes"><h4>Заметки предмета</h4><p class="info-card-text">${escapeHtml(item.notes)}</p></section>`
      : "",
  ]
    .filter(Boolean)
    .join("");
}

function renderItemSummary(item) {
  const summaryParts = [
    `Количество: ${item.quantity ?? 1}`,
    typeof item.equipped === "boolean"
      ? item.equipped
        ? "Используется"
        : "Не используется"
      : null,
    item.attuned ? "Настроен" : null,
    formatItemResource(item.uses)
      ? `Применения: ${formatItemResource(item.uses)}`
      : null,
    formatItemResource(item.charges)
      ? `Заряды: ${formatItemResource(item.charges)}`
      : null,
  ].filter(Boolean);

  return summaryParts.map(escapeHtml).join(" · ");
}

function itemTypeLabel(type) {
  return ({
    armor: "Доспех",
    consumable: "Расходник",
    focus: "Фокус",
    misc: "Разное",
    tool: "Инструмент",
    weapon: "Оружие",
  })[type] ?? "";
}

function itemRarityLabel(rarity) {
  return ({
    common: "Обычный",
    uncommon: "Необычный",
    rare: "Редкий",
    "very-rare": "Очень редкий",
    legendary: "Легендарный",
    artifact: "Артефакт",
  })[rarity] ?? "";
}

function renderItemMainEffect(item) {
  if (item.id === "amulet-of-health") {
    return `<p class="inventory-item-effect">Эффективное Телосложение равно 19, если базовое значение ниже 19.</p>`;
  }
  if (item.id === "insignia-of-claws" && typeof item.description === "string") {
    const additionalLimits = item.description.indexOf(" Не повышает");
    const effect = additionalLimits > 0
      ? item.description.slice(0, additionalLimits)
      : item.description;
    return effect
      ? `<p class="inventory-item-effect">${escapeHtml(effect)}</p>`
      : "";
  }
  return "";
}

function renderItemIcon(item) {
  const type = item?.type ?? (item?.weapon ? "weapon" : item?.armor ? "armor" :
    item?.focus ? "focus" : item?.consumable ? "consumable" : "misc");
  const paths = {
    weapon: '<path d="m6 18 12-12M14 5l5 5M4 20l5-1-4-4-1 5Z"/>',
    armor: '<path d="M12 3 19 6v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3Z"/><path d="M9 10h6"/>',
    focus: '<path d="M12 3v18M5 8h14M7 8l-3 6h6L7 8Zm10 0-3 6h6l-3-6Z"/>',
    consumable: '<path d="M9 3h6M10 3v5l-4 5v6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-6l-4-5V3M7 14h10"/>',
    misc: '<path d="M5 5h14v14H5zM8 9h8M8 12h8M8 15h5"/>',
  };
  const icon = paths[type] ?? paths.misc;
  return `<svg class="inventory-item-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>`;
}

function renderSaraInventoryItemCard(item, isExpanded) {
  const itemId = String(item.id ?? "");
  const safeId = escapeHtml(itemId);
  const contentId = `inventory-item-content-${safeId}`;
  const quantity = Number(item.quantity ?? 0);
  const equippable = item.equipped === true || Boolean(item.weapon || item.armor || item.focus) ||
    ["weapon", "armor", "focus"].includes(item.type);
  const isHealingPotion = item.consumable?.kind === "healing-potion";
  const hasCounter = !isHealingPotion &&
    (item.stackable === true || Boolean(item.consumable) || item.type === "consumable");
  const typeLabel = itemTypeLabel(item.type);
  const rarityLabel = itemRarityLabel(item.rarity);
  const tags = (Array.isArray(item.tags) ? item.tags : []).filter(isRussianTag);
  const quantityButton = (delta, label, symbol) => `<button type="button" class="btn btn--utility inventory-stepper__btn"
      data-action="inventory-quantity-adjust" data-item-id="${safeId}" data-quantity-delta="${delta}"
      aria-label="${label}: ${escapeHtml(item.name)}"${delta === -1 && quantity <= 0 ? " disabled" : ""}>${symbol}</button>`;
  let mainControl = "";
  if (isHealingPotion) {
    mainControl = `<div class="inventory-main-control">${quantity > 0
      ? `<button type="button" class="btn btn--primary inventory-main-button" data-action="open-potion-use"
          data-command-id="potion-use:${escapeHtml(item.consumable.potionId)}:${encodeURIComponent(itemId)}">Выпить</button>`
      : ""}<span class="inventory-quantity-badge">×${escapeHtml(quantity)}</span></div>`;
  } else if (hasCounter) {
    mainControl = `<div class="inventory-main-control inventory-stepper" role="group" aria-label="Количество: ${escapeHtml(item.name)}">
      ${quantityButton(-1, "Уменьшить количество", "−")}
      <output class="inventory-stepper__value">${escapeHtml(quantity)}</output>
      ${quantityButton(1, "Увеличить количество", "+")}</div>`;
  } else if (equippable) {
    mainControl = `<div class="inventory-main-control"><button type="button" class="btn btn--utility inventory-main-button inventory-equip-toggle"
      data-action="inventory-toggle-equipped" data-desired="${item.equipped ? "unequip" : "equip"}"
      data-item-id="${safeId}" aria-pressed="${item.equipped ? "true" : "false"}">${item.equipped ? "Надето" : "Надеть"}</button></div>`;
  }
  return `
    <article class="inventory-item-card ${isExpanded ? "inventory-item-card--expanded" : "inventory-item-card--collapsed"}"
      data-item-id="${safeId}" data-inventory-category="${getInventoryItemCategory(item)}"
      data-inventory-equipped="${item.equipped === true ? "true" : "false"}">
      <div class="inventory-item-main">
        <button type="button" class="inventory-item-toggle" data-action="inventory-toggle-expand"
          data-item-id="${safeId}" aria-expanded="${isExpanded ? "true" : "false"}" aria-controls="${contentId}">
          <span class="inventory-item-heading"><span class="inventory-item-icon-well">${renderItemIcon(item)}</span>
            <span class="inventory-item-title">${escapeHtml(item.name)}</span></span>
          <span class="inventory-item-summary">${renderItemSummary(item)}</span>
        </button>
        ${mainControl}
      </div>
      <div id="${contentId}" class="inventory-item-expandable" ${isExpanded ? "" : "hidden"}>
        ${renderItemMainEffect(item)}
        <div class="inventory-item-badges">
          ${typeLabel ? `<span>Тип: ${escapeHtml(typeLabel)}</span>` : ""}
          ${rarityLabel ? `<span>Редкость: ${escapeHtml(rarityLabel)}</span>` : ""}
          ${tags.length ? `<span>Теги: ${escapeHtml(tags.join(", "))}</span>` : ""}
        </div>
        <details class="sara-details inventory-item-details">
          <summary>Свойства и правила</summary>
          <section aria-label="Подробности предмета">
            ${renderItemMetaRow("Стакуемый", item.stackable ? "Да" : "Нет")}
            ${renderItemResource("Использования", item.uses)}
            ${renderItemResource("Заряды", item.charges)}
            ${renderItemDetails(item)}
          </section>
        </details>
        <div class="resource-controls inventory-item-actions">
          ${item.requiresAttunement || item.id === "amulet-of-health"
            ? `<button type="button" class="btn btn--utility" data-action="inventory-toggle-attuned"
                data-desired="${item.attuned ? "unattune" : "attune"}" data-item-id="${safeId}"
                aria-pressed="${item.attuned ? "true" : "false"}">${item.attuned ? "Снять настройку" : "Настроить"}</button>` : ""}
          ${isHealingPotion ? `${quantityButton(-1, "Уменьшить количество", "−1")}${quantityButton(1, "Увеличить количество", "+1")}` : ""}
          <button type="button" class="btn btn--utility" data-action="inventory-remove-item" data-item-id="${safeId}">Удалить</button>
        </div>
        <details class="sara-details inventory-item-edit">
          <summary>Редактировать</summary>
          <section aria-label="Редактирование предмета">
            <p class="inventory-item-edit__note">Изменения сохраняются сразу.</p>
            <div class="inventory-item-edit__fields">
              <label class="inventory-edit-field inventory-edit-field--name"><span>Название</span>
                <input class="inventory-input inventory-input--name" type="text" value="${escapeHtml(item.name)}"
                  data-bind-item-field="name" data-item-id="${safeId}" placeholder="Название предмета"></label>
              <label class="inventory-edit-field inventory-edit-field--quantity"><span>Количество</span>
                <input class="inventory-input inventory-input--qty" type="text" inputmode="numeric" pattern="[0-9]*" data-number="true"
                  min="0" step="1" value="${escapeHtml(item.quantity ?? 1)}" data-bind-item-field="quantity"
                  data-item-id="${safeId}" placeholder="Кол-во"></label>
              <label class="inventory-edit-field inventory-edit-field--notes"><span>Заметки</span>
                <textarea class="inventory-textarea" rows="${getItemNoteRows(item.notes)}" data-bind-item-field="notes"
                  data-item-id="${safeId}" placeholder="Заметка по предмету">${escapeHtml(item.notes || "")}</textarea></label>
            </div>
          </section>
        </details>
      </div>
    </article>`;
}

function renderInventoryItemCard(item, expandedItemIds = [], isSara = false) {
  const itemId = String(item.id ?? "");
  const isExpanded = expandedItemIds.includes(itemId);
  const contentId = `inventory-item-content-${escapeHtml(itemId)}`;
  const toggleLabel = isExpanded ? "Свернуть" : "Подробнее";
  if (!isSara) {
    return `
      <article class="inventory-item-card ${isExpanded ? "inventory-item-card--expanded" : "inventory-item-card--collapsed"}" data-item-id="${escapeHtml(itemId)}">
        <div class="inventory-item-main">
          <div class="inventory-item-main__title-wrap">
            <div class="inventory-item-title">${escapeHtml(item.name)}</div>
            <div class="inventory-item-summary">${renderItemSummary(item)}</div>
          </div>
          <div class="inventory-item-main__controls">
            <button type="button" class="btn btn--utility inventory-equip-toggle"
              data-action="inventory-toggle-equipped" data-desired="${item.equipped ? "unequip" : "equip"}"
              data-item-id="${escapeHtml(itemId)}" aria-pressed="${item.equipped ? "true" : "false"}">${item.equipped ? "Снять" : "Надеть"}</button>
            <button type="button" class="btn btn--utility inventory-toggle-btn" data-action="inventory-toggle-expand"
              data-item-id="${escapeHtml(itemId)}" aria-expanded="${isExpanded}" aria-controls="${contentId}">${toggleLabel}</button>
          </div>
        </div>
        <div id="${contentId}" class="inventory-item-expandable" ${isExpanded ? "" : "hidden"}>
          <section class="inventory-item-details" aria-label="Подробности предмета">
            ${renderItemMetaRow("Тип", item.type ?? "misc")}
            ${renderItemMetaRow("Стакуемый", item.stackable ? "Да" : "Нет")}
            ${renderItemMetaRow("Теги", Array.isArray(item.tags) && item.tags.length ? item.tags.join(", ") : "—")}
            ${renderItemResource("Использования", item.uses)}
            ${renderItemResource("Заряды", item.charges)}
            ${renderItemDetails(item)}
          </section>
          <section class="inventory-item-edit" aria-label="Редактирование предмета">
            <h4 class="inventory-item-edit__title">Редактирование</h4>
            <p class="inventory-item-edit__note">Изменения сохраняются сразу.</p>
            <div class="inventory-item-edit__fields">
              <label class="inventory-edit-field inventory-edit-field--name"><span>Название</span>
                <input class="inventory-input inventory-input--name" type="text" value="${escapeHtml(item.name)}"
                  data-bind-item-field="name" data-item-id="${escapeHtml(itemId)}" placeholder="Название предмета"></label>
              <label class="inventory-edit-field inventory-edit-field--quantity"><span>Количество</span>
                <input class="inventory-input inventory-input--qty" type="text" inputmode="numeric" pattern="[0-9]*" data-number="true" min="0" step="1"
                  value="${escapeHtml(item.quantity ?? 1)}" data-bind-item-field="quantity"
                  data-item-id="${escapeHtml(itemId)}" placeholder="Кол-во"></label>
              ${item.requiresAttunement || item.id === "amulet-of-health"
                ? `<button type="button" class="btn btn--utility" data-action="inventory-toggle-attuned"
                    data-desired="${item.attuned ? "unattune" : "attune"}"
                    data-item-id="${escapeHtml(itemId)}" aria-pressed="${item.attuned ? "true" : "false"}">${item.attuned ? "Снять настройку" : "Настроить"}</button>`
                : ""}
              <label class="inventory-edit-field inventory-edit-field--notes"><span>Заметки</span>
                <textarea class="inventory-textarea" rows="${getItemNoteRows(item.notes)}"
                  data-bind-item-field="notes" data-item-id="${escapeHtml(itemId)}"
                  placeholder="Заметка по предмету">${escapeHtml(item.notes || "")}</textarea></label>
            </div>
          </section>
          <div class="resource-controls inventory-item-actions">
            <button type="button" class="btn btn--utility" data-action="inventory-remove-item"
              data-item-id="${escapeHtml(itemId)}">Удалить</button>
          </div>
        </div>
      </article>`;
  }
  return renderSaraInventoryItemCard(item, isExpanded);
}

export function renderInventoryMarkup(state) {
  const inventory = state.inventory ?? {};
  const itemsList = Array.isArray(inventory.items) ? inventory.items : [];
  const isSara = state.profile?.id === "sara-velaris";
  const attunedCount = itemsList.filter((item) => item?.attuned === true).length;
  const currency = inventory.currency ?? { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
  const currencyMarkup = inventory.currencyStatus === "Не заполнено"
    ? `<p class="panel-text">Не заполнено</p>`
    : `<div class="currency-grid">
        ${["cp", "sp", "ep", "gp", "pp"].map((coin) => `
          <label class="currency-field">
            <span>${coin.toUpperCase()}</span>
            <input class="inventory-input" type="text" inputmode="numeric" pattern="[0-9]*" min="0" step="1"
              data-number="true"
              value="${escapeHtml(currency[coin] ?? 0)}" data-bind="inventory.currency.${coin}">
          </label>`).join("")}
      </div>`;
  const expandedItemIds = Array.isArray(state?.ui?.inventory?.expandedItemIds)
    ? state.ui.inventory.expandedItemIds
    : [];

  const items = itemsList.map((item) =>
    renderInventoryItemCard(item, expandedItemIds, isSara));
  const equippedItems = itemsList
    .map((item, index) => ({ item, markup: items[index] }))
    .filter(({ item }) => item?.equipped === true);
  const otherItems = itemsList
    .map((item, index) => ({ item, markup: items[index] }))
    .filter(({ item }) => item?.equipped !== true);
  const itemGroups = isSara
    ? `<section class="inventory-item-group" data-sara-key="inventory-equipped">
        <h3>Используется</h3>${equippedItems.length
          ? equippedItems.map(({ markup: card }) => card).join("")
          : `<p class="sara-empty-state">Пока ничего не используется.</p>`}
      </section>
      <section class="inventory-item-group" data-sara-key="inventory-other">
        <h3>Остальное</h3>${otherItems.length
          ? otherItems.map(({ markup: card }) => card).join("")
          : `<p class="sara-empty-state">Других предметов пока нет.</p>`}
      </section>`
    : items.join("");
  const currencySummary = inventory.currencyStatus === "Не заполнено"
    ? "Не заполнено"
    : `${currency.gp ?? 0} зм · ${currency.sp ?? 0} см`;
  const inventoryItemsMarkup = itemsList.length
    ? itemGroups
    : isSara
      ? `<p class="sara-empty-state">Пока ничего не добавлено.</p>`
      : `<div class="info-card"><div class="info-card-text">Пока ничего не добавлено.</div></div>`;

  if (isSara) {
    const hasBelt = itemsList.some((entry) => entry?.id === "dragonhide-belt-plus-2");
    const filter = getInventoryFilter();
    const chips = INVENTORY_FILTERS.map((value) => `<button type="button" class="btn btn--utility sara-chip"
      data-inventory-filter="${value}" aria-pressed="${filter === value ? "true" : "false"}">${INVENTORY_FILTER_LABELS[value]}</button>`).join("");
    return `
      <header class="sara-tab-heading"><h2>Вещи</h2>
        <button type="button" class="btn" data-action="inventory-add-item">Добавить</button></header>
      <div class="sara-inventory-summary-row">
        <section class="sara-inventory-stat">
          <p class="sara-inventory-wallet">Кошелёк: <strong>${escapeHtml(currencySummary)}</strong></p>
          <button type="button" class="btn btn--utility" data-action="open-currency-editor">± Изменить</button>
        </section>
        <section class="sara-inventory-stat">
          <p class="sara-inventory-summary">Настроено: ${attunedCount} / ${ATTUNEMENT_SLOTS}</p>
        </section>
      </div>
      <label class="sara-inventory-search">Поиск предмета<input type="search" data-sara-inventory-search placeholder="Название или свойство"></label>
      <div class="sara-inventory-filters" role="group" aria-label="Фильтр предметов">${chips}</div>
      <div class="inventory-list${filter === "all" ? "" : " inventory-list--flat"}">${inventoryItemsMarkup}</div>
      <p class="sara-empty-state" data-inventory-search-empty hidden>По этому запросу предметы не найдены.</p>
      <div class="sara-inventory-footer">
        ${hasBelt ? "" : `<button type="button" class="btn btn--utility" data-action="add-sara-canonical-belt">Добавить Пояс из драконьей кожи +2</button>`}
        <details class="sara-details sara-inventory-editors">
          <summary>Заметки о снаряжении</summary>
          <section class="info-card"><h3>Заметки</h3>
            <textarea class="inventory-textarea inventory-textarea--large" rows="4"
              data-bind="inventory.notes" placeholder="Записи о снаряжении, добыче, долгах, квестовых предметах...">${escapeHtml(inventory.notes || "")}</textarea>
          </section>
        </details>
      </div>`;
  }

  const markup = `
    ${isSara ? `<header class="sara-tab-heading"><h2>Вещи</h2>
      <button type="button" class="btn" data-action="inventory-add-item">Добавить</button></header>` : "<h2>Инвентарь</h2>"}
    ${isSara ? "" : `<p class="panel-text">`}
    ${isSara ? "" : `
      Инвентарь хранит снаряжение, валюту и служит источником правды для оружия, брони, фокусов и расходников.
    </p>`}

    ${isSara ? `<label class="sara-inventory-search">Поиск предмета<input type="search" data-sara-inventory-search placeholder="Название или свойство"></label>` : ""}

    ${isSara ? `<div class="sara-inventory-layout">` : ""}
    ${isSara ? `<div class="inventory-list">${inventoryItemsMarkup}</div>
      <aside class="sara-inventory-sidebar">
        <p class="sara-inventory-summary">Настроено: ${attunedCount}</p>
        <p class="sara-inventory-wallet">Кошелёк: <strong>${escapeHtml(currencySummary)}</strong></p>
        <button type="button" class="btn btn--utility" data-action="open-currency-editor">Изменить деньги</button>
        ${!itemsList.some((item) => item?.id === "dragonhide-belt-plus-2")
          ? `<button type="button" class="btn btn--utility" data-action="add-sara-canonical-belt">Добавить Пояс из драконьей кожи +2</button>`
          : ""}
        <details class="sara-details sara-inventory-editors">
          <summary>Заметки о снаряжении</summary>
          <section class="info-card"><h3>Заметки</h3>
            <textarea class="inventory-textarea inventory-textarea--large" rows="4"
              data-bind="inventory.notes" placeholder="Записи о снаряжении, добыче, долгах, квестовых предметах...">${escapeHtml(inventory.notes || "")}</textarea>
          </section>
        </details>
      </aside>` : `<div class="inventory-section-gap" aria-hidden="true"></div>
      <div class="cards-grid">
        <div class="info-card"><div class="info-card-title">Деньги</div>${currencyMarkup}</div>
        <div class="info-card"><div class="info-card-title">Заметки</div>
          <textarea class="inventory-textarea inventory-textarea--large" rows="8" data-bind="inventory.notes"
            placeholder="Записи о снаряжении, добыче, долгах, квестовых предметах...">${escapeHtml(inventory.notes || "")}</textarea></div>
      </div>
      <div class="inventory-section-gap" aria-hidden="true"></div>`}

    ${isSara ? "" : `<div class="inventory-header-row"><h3>Снаряжение · ${escapeHtml(inventory.otherItemsStatus === "Не заполнено" ? "остальные предметы не заполнены" : "")}</h3>
      <button type="button" class="btn" data-action="inventory-add-item">Добавить предмет</button></div>`}

    ${isSara ? "" : `<div class="inventory-list">${inventoryItemsMarkup}</div>`}
    ${isSara ? `</div>` : ""}
    ${isSara ? `<p class="sara-empty-state" data-inventory-search-empty hidden>По этому запросу предметы не найдены.</p>` : ""}
  `;
  return markup;
}

export function updateInventorySearchVisibility(panel) {
  const query = panel.querySelector("[data-sara-inventory-search]")?.value
    .trim().toLocaleLowerCase("ru") ?? "";
  const filter = getInventoryFilter();
  const read = (node, key, attribute) => node.dataset?.[key] ?? node.getAttribute?.(attribute) ?? null;
  const matchesFilter = (card) => filter === "all" ||
    (filter === "equipped"
      ? read(card, "inventoryEquipped", "data-inventory-equipped") === "true"
      : read(card, "inventoryCategory", "data-inventory-category") === filter);
  const cards = [...panel.querySelectorAll(".inventory-item-card")];
  for (const card of cards) {
    const matchesQuery = !query || card.textContent.toLocaleLowerCase("ru").includes(query);
    card.hidden = !(matchesQuery && matchesFilter(card));
  }
  const narrowed = Boolean(query) || filter !== "all";
  for (const group of panel.querySelectorAll(".inventory-item-group")) {
    group.hidden = narrowed && ![...group.querySelectorAll(".inventory-item-card")].some((card) => !card.hidden);
  }
  const empty = panel.querySelector("[data-inventory-search-empty]");
  if (empty) empty.hidden = !narrowed || cards.some((card) => !card.hidden);
  for (const chip of panel.querySelectorAll("[data-inventory-filter]")) {
    chip.setAttribute?.("aria-pressed", String(read(chip, "inventoryFilter", "data-inventory-filter") === filter));
  }
  panel.querySelector(".inventory-list")?.classList?.toggle("inventory-list--flat", filter !== "all");
}

export function handleInventoryFilterClick(event, panel) {
  const chip = event.target?.closest?.("[data-inventory-filter]");
  if (!chip || !panel?.contains?.(chip)) return false;
  setInventoryFilter(chip.getAttribute("data-inventory-filter"));
  updateInventorySearchVisibility(panel);
  return true;
}

function getMovingControlDescriptor(control) {
  const field = control.getAttribute("data-bind-item-field");
  const action = control.getAttribute("data-action");
  if (!field && !action) return null;
  return {
    tagName: control.tagName,
    type: control.type ?? "",
    field,
    action,
    itemId: control.getAttribute("data-item-id"),
    quantityDelta: control.getAttribute("data-quantity-delta"),
    commandId: control.getAttribute("data-command-id"),
  };
}

function isSameMovingControl(control, descriptor) {
  const candidate = getMovingControlDescriptor(control);
  return candidate != null && candidate.tagName === descriptor.tagName &&
    candidate.type === descriptor.type &&
    candidate.field === descriptor.field &&
    candidate.action === descriptor.action &&
    candidate.itemId === descriptor.itemId &&
    candidate.quantityDelta === descriptor.quantityDelta &&
    candidate.commandId === descriptor.commandId;
}

export function captureMovingItemStates(panel, items) {
  const targetGroups = new Map(items
    .filter((item) => item?.id != null && String(item.id))
    .map((item) => [String(item.id), item.equipped === true
      ? "inventory-equipped" : "inventory-other"]));
  const activeElement = panel.ownerDocument?.activeElement ?? document.activeElement;
  return [...panel.querySelectorAll(".inventory-item-card")].flatMap((card) => {
    const itemId = card.getAttribute("data-item-id");
    const targetGroup = targetGroups.get(itemId);
    const currentGroup = card.closest(".inventory-item-group")?.getAttribute("data-sara-key");
    if (!targetGroup || !currentGroup || targetGroup === currentGroup) return [];

    const controls = [...card.querySelectorAll("input, textarea, select, button")];
    const fields = controls
      .filter((field) => field.matches("input, textarea, select"))
      .map((field) => {
        const preserve = field === activeElement || field.dataset.saraDirty === "true";
        const textSelectionSupported = field.tagName === "TEXTAREA" ||
          ["text", "search", "tel", "url", "password"].includes(field.type);
        return {
          field,
          preserve,
          value: preserve ? field.value : undefined,
          checked: preserve && field.matches('input[type="radio"]')
            ? field.checked : undefined,
          selectedValues: preserve && field.tagName === "SELECT" && field.multiple
            ? [...field.selectedOptions].map((option) => option.value) : undefined,
          selectionStart: preserve && textSelectionSupported ? field.selectionStart : null,
          selectionEnd: preserve && textSelectionSupported ? field.selectionEnd : null,
          selectionDirection: preserve && textSelectionSupported ? field.selectionDirection : null,
          markers: ["data-sara-dirty", "data-sara-edit-start", "data-sara-conflict", "aria-invalid"]
            .map((name) => [name, field.getAttribute(name)]),
          descriptor: getMovingControlDescriptor(field),
        };
      });
    const focusedDescriptor = controls.includes(activeElement)
      ? getMovingControlDescriptor(activeElement) : null;
    return [{
      itemId,
      details: [...card.querySelectorAll("details")].map((details) => details.open),
      fields,
      focusedDescriptor,
    }];
  });
}

export function restoreMovingItemStates(panel, snapshots) {
  if (!snapshots.length) return;
  const cards = [...panel.querySelectorAll(".inventory-item-card")];
  for (const snapshot of snapshots) {
    const card = cards.find((candidate) =>
      candidate.getAttribute("data-item-id") === snapshot.itemId);
    if (!card) continue;

    const details = [...card.querySelectorAll("details")];
    snapshot.details.forEach((open, index) => {
      if (details[index]) details[index].open = open;
    });

    const controls = [...card.querySelectorAll("input, textarea, select, button")];
    for (const fieldState of snapshot.fields) {
      if (!fieldState.preserve || !fieldState.descriptor) continue;
      const field = controls.find((candidate) => isSameMovingControl(candidate, fieldState.descriptor));
      if (!field) continue;
      field.value = fieldState.value;
      if (fieldState.checked !== undefined) field.checked = fieldState.checked;
      if (fieldState.selectedValues) {
        for (const option of field.options) {
          option.selected = fieldState.selectedValues.includes(option.value);
        }
      }
      for (const [name, value] of fieldState.markers) {
        if (value == null) field.removeAttribute(name);
        else field.setAttribute(name, value);
      }
      if (field.dataset.saraConflict === "true") {
        field.setAttribute("aria-invalid", "true");
        const label = field.closest("label");
        if (label && !label.querySelector(".sara-field-conflict")) {
          const message = panel.ownerDocument.createElement("span");
          message.className = "sara-field-conflict";
          message.setAttribute("role", "status");
          message.textContent = "Значение изменилось в другом обновлении; ваш ввод сохранён.";
          label.append(message);
        }
      }
    }

    const focused = snapshot.focusedDescriptor
      ? controls.find((candidate) =>
        isSameMovingControl(candidate, snapshot.focusedDescriptor) &&
        !candidate.disabled &&
        candidate.getAttribute("aria-disabled") !== "true")
      : null;
    if (focused && focused !== panel.ownerDocument.activeElement) {
      focused.focus({ preventScroll: true });
    }
    if (focused && focused === panel.ownerDocument.activeElement) {
      for (const fieldState of snapshot.fields) {
        if (fieldState.descriptor && fieldState.selectionStart != null &&
          fieldState.selectionEnd != null &&
          isSameMovingControl(focused, fieldState.descriptor)) {
          focused.setSelectionRange(
            fieldState.selectionStart,
            fieldState.selectionEnd,
            fieldState.selectionDirection ?? "none",
          );
          break;
        }
      }
    }
  }
}

export function renderInventoryPanel(state) {
  const inventoryPanel = document.getElementById("inventoryPanel");
  if (!inventoryPanel) return;
  const markup = renderInventoryMarkup(state);
  const movingStates = state.profile?.id === "sara-velaris"
    ? captureMovingItemStates(inventoryPanel, state.inventory?.items ?? [])
    : [];
  setPanelMarkup(inventoryPanel, markup, state.profile?.id);
  restoreMovingItemStates(inventoryPanel, movingStates);
  if (state.profile?.id === "sara-velaris") {
    updateInventorySearchVisibility(inventoryPanel);
  }
}