import { getState } from "../state.js";
import { validateNoteEntries } from "../lore-notes.js";
import { setPanelMarkup } from "./sara-dom.js";
import { icon } from "./icons.js";
import { usesSheetShell } from "../characters.js";

const expandedNoteIdsByCharacter = new Map();
const noteStatusByCharacter = new Map();
let activeLoreCharacterId = null;
const loreDisclosureStates = new Map();
const boundLoreDisclosures = new WeakSet();

function getCharacterTransientState(characterId) {
  if (!expandedNoteIdsByCharacter.has(characterId)) expandedNoteIdsByCharacter.set(characterId, new Set());
  if (!noteStatusByCharacter.has(characterId)) noteStatusByCharacter.set(characterId, new Map());
  return {
    expanded: expandedNoteIdsByCharacter.get(characterId),
    status: noteStatusByCharacter.get(characterId)
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

const NOTE_PREVIEW_LIMIT = 90;
const LORE_GROUPS = [
  { id: "past", label: "Прошлое", from: 1, to: 8 },
  { id: "visions", label: "Видения и побег", from: 9, to: 12 },
  { id: "now", label: "Сейчас", from: 13, to: 14 },
  { id: "gm", label: "Для разговора с мастером", from: 15, to: 16 },
];
const LORE_BRIEF_NUMBER = 17;
const loreSearchQueries = new Map();
const loreWasSearching = new Set();

export function notePreview(text) {
  const preview = String(text ?? "").replace(/\s+/g, " ").trim();
  return preview.length > NOTE_PREVIEW_LIMIT ? `${preview.slice(0, NOTE_PREVIEW_LIMIT)}…` : preview || "Нет текста.";
}

export function parseLoreSectionTitle(title) {
  const match = String(title ?? "").match(/^\s*(\d+)\.\s*(.*)$/);
  return match
    ? { number: Number(match[1]), name: match[2].trim() }
    : { number: null, name: String(title ?? "").trim() };
}

export function groupLoreSections(biography) {
  const sections = (Array.isArray(biography?.sections) ? biography.sections : [])
    .map((section) => ({
      ...parseLoreSectionTitle(section.title),
      text: String(section.text ?? ""),
      title: section.title,
    }));
  const brief = sections.find((section) => section.number === LORE_BRIEF_NUMBER) ?? null;
  const rest = sections.filter((section) => section !== brief);
  const groups = LORE_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    sections: rest.filter((section) =>
      section.number != null && section.number >= group.from && section.number <= group.to),
  }));
  const placed = new Set(groups.flatMap((group) => group.sections));
  groups[0].sections.push(...rest.filter((section) => !placed.has(section)));
  return { brief, groups };
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightText(raw, query) {
  const text = String(raw ?? "");
  const needle = String(query ?? "").trim();
  if (!needle) return escapeHtml(text);
  const pattern = new RegExp(escapeRegExp(needle), "giu");
  let result = "";
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    result += `${escapeHtml(text.slice(last, match.index))}<mark>${escapeHtml(match[0])}</mark>`;
    last = match.index + match[0].length;
  }
  return result + escapeHtml(text.slice(last));
}

export function renderLoreText(text, query = "") {
  const blocks = [];
  let paragraph = [];
  let list = [];
  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(`<p>${paragraph.map((line) => highlightText(line, query)).join("<br>")}</p>`);
    }
    paragraph = [];
  };
  const flushList = () => {
    if (list.length) {
      blocks.push(`<ul>${list.map((item) => `<li>${highlightText(item, query)}</li>`).join("")}</ul>`);
    }
    list = [];
  };
  for (const line of String(text ?? "").replace(/\r\n/g, "\n").split("\n")) {
    if (line.trim() === "") {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = line.match(/^\s*###\s+(.*)$/);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push(`<h4>${highlightText(heading[1].trim(), query)}</h4>`);
      continue;
    }
    const bullet = line.match(/^\s*-\s+(.*)$/);
    if (bullet) {
      flushParagraph();
      list.push(bullet[1]);
    } else {
      flushList();
      paragraph.push(line.trim());
    }
  }
  flushParagraph();
  flushList();
  return blocks.join("");
}

export function countMatchingNotes(lore, query) {
  const needle = String(query ?? "").trim().toLocaleLowerCase("ru");
  const entries = Array.isArray(lore?.noteEntries) ? lore.noteEntries : [];
  if (!needle) return entries.length;
  return entries.filter((note) =>
    `${note.title}\n${note.text}`.toLocaleLowerCase("ru").includes(needle)).length;
}

export function renderSaraLoreMarkup(biography, query = "", noteMatches = 0) {
  if (!biography || !Array.isArray(biography.sections)) return { markup: "", matches: 0 };
  const needle = String(query ?? "").trim();
  const lowered = needle.toLocaleLowerCase("ru");
  const matchesSection = (section) =>
    !needle || `${section.name}\n${section.text}`.toLocaleLowerCase("ru").includes(lowered);
  const { brief, groups } = groupLoreSections(biography);
  let matches = 0;
  const matchFlag = needle ? "true" : "false";
  const sectionMarkup = (section, index) => {
    if (!matchesSection(section)) return "";
    matches += 1;
    const key = section.number ?? `x${index}`;
    return `<details class="card sara-lore-section profile-responsive-disclosure" data-sara-key="lore-section-${key}" data-profile-disclosure="sara-lore-section-${key}" data-lore-match="${matchFlag}"><summary>${highlightText(section.name, needle)}</summary><div class="txt sara-lore-text">${renderLoreText(section.text, needle)}</div></details>`;
  };
  let briefMarkup = "";
  if (brief && matchesSection(brief)) {
    matches += 1;
    briefMarkup = `<h2 data-sara-key="lore-brief-heading">Кратко</h2><details class="card key sara-lore-brief profile-responsive-disclosure" data-sara-key="lore-brief" data-profile-disclosure="sara-lore-brief" data-default-open="true" data-lore-match="${matchFlag}"${needle ? "" : " open"}><summary>Кратко для листа персонажа</summary><div class="txt sara-lore-text">${renderLoreText(brief.text, needle)}</div></details>`;
  }
  const groupMarkup = groups.map((group) => {
    const inner = group.sections.map((section, index) => sectionMarkup(section, index)).join("");
    if (!inner) return "";
    const matchingCount = needle
      ? group.sections.filter((section) => matchesSection(section)).length
      : group.sections.length;
    const unnumbered = group.sections.every((section) => section.number === null);
    const initiallyOpen = unnumbered ? ' data-default-open="true" open' : "";
    return `<details class="card grp sara-lore-group profile-responsive-disclosure" data-sara-key="lore-group-${group.id}" data-profile-disclosure="sara-lore-group-${group.id}" data-lore-match="${matchFlag}"${initiallyOpen}><summary>${unnumbered ? "Биография" : escapeHtml(group.label)}<span class="cnt">${matchingCount}</span></summary><div class="inner sara-lore-group__body">${inner}</div></details>`;
  }).join("");
  const about = needle || !(biography.title || biography.subtitle || biography.disclaimer) ? "" : `<details class="card sara-lore-about profile-responsive-disclosure" data-sara-key="lore-about" data-profile-disclosure="sara-lore-about"><summary>О биографии</summary><div class="txt"><p>${escapeHtml(biography.title)} · ${escapeHtml(biography.subtitle)}</p><p>${escapeHtml(biography.disclaimer)}</p></div></details>`;
  const empty = needle && matches === 0 && noteMatches === 0
    ? `<p class="note sara-empty-state" role="status">Ничего не найдено</p>` : "";
  return { markup: `<section class="sara-biography">${briefMarkup}${groupMarkup}${empty}${about}</section>`, matches };
}

function createLoreSearchBox() {
  const wrap = document.createElement("label");
  wrap.className = "sara-lore-search";
  wrap.setAttribute("data-lore-search-wrap", "");
  const input = document.createElement("input");
  input.type = "search";
  input.placeholder = "Поиск по биографии и заметкам";
  input.setAttribute("aria-label", "Поиск по лору");
  input.setAttribute("data-lore-search", "");
  const apply = () => {
    const characterId = getState().profile?.id ?? "aurelia";
    loreSearchQueries.set(characterId, input.value);
    renderLorePanel(getState());
  };
  input.addEventListener("input", (event) => {
    if (!event.isComposing) apply();
  });
  input.addEventListener("compositionend", apply);
  wrap.append(input);
  return wrap;
}

function applyNoteSearch(notesRoot, lore, query, characterId) {
  const needleRaw = String(query ?? "").trim();
  const needle = needleRaw.toLocaleLowerCase("ru");
  const entries = Array.isArray(lore?.noteEntries) ? lore.noteEntries : [];
  for (const card of notesRoot.querySelectorAll(".lore-note-card")) {
    const note = entries.find((entry) => entry.id === card.dataset.noteId);
    const visible = !needle || Boolean(note && `${note.title}\n${note.text}`.toLocaleLowerCase("ru").includes(needle));
    card.hidden = !visible;
    const title = card.querySelector(".lore-note-title");
    const preview = card.querySelector(".lore-note-preview");
    if (!note) continue;
    if (needleRaw) {
      if (title) title.innerHTML = highlightText(note.title.trim() || "Без названия", needleRaw);
      if (preview) preview.innerHTML = highlightText(loreNotePreview(note.text, characterId), needleRaw);
    } else {
      if (title) title.textContent = note.title.trim() || "Без названия";
      if (preview) preview.textContent = loreNotePreview(note.text, characterId);
    }
  }
}

function renderInfoCard(key, title, text, fallback = "—") {
  return `
    <details class="info-card profile-responsive-disclosure" data-profile-disclosure="lore-${escapeHtml(key)}" open>
      <summary class="info-card-title">${escapeHtml(title)}</summary>
      <div class="info-card-text">${escapeHtml(text || fallback)}</div>
    </details>
  `;
}

export function setNoteToggleState(toggle, expanded, isSara) {
  toggle.setAttribute("aria-expanded", String(expanded));
  if (isSara) {
    const arrow = toggle.querySelector(".ntop__arrow");
    if (arrow) arrow.setAttribute("data-expanded", String(expanded));
  } else {
    toggle.textContent = expanded ? "Свернуть" : "Открыть";
  }
}

function createNoteCard(note, characterId) {
  const card = document.createElement("article");
  card.className = usesSheetShell(characterId, "sheet") ? "card lore-note-card" : "lore-note-card";
  card.dataset.noteId = note.id;

  if (usesSheetShell(characterId, "sheet")) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "ntop";
    toggle.dataset.noteToggle = "";
    toggle.setAttribute("aria-expanded", "false");
    const text = document.createElement("span");
    text.className = "ntop__text";
    const title = document.createElement("b");
    title.className = "lore-note-title";
    const preview = document.createElement("small");
    preview.className = "lore-note-preview";
    text.append(title, preview);
    const arrow = document.createElement("span");
    arrow.className = "ntop__arrow";
    arrow.setAttribute("aria-hidden", "true");
    toggle.append(text, arrow);

    const editor = document.createElement("div");
    editor.className = "ned lore-note-editor";
    editor.hidden = true;
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.dataset.noteField = "title";
    titleInput.dataset.noteId = note.id;
    titleInput.placeholder = "Название";
    titleInput.setAttribute("aria-label", "Название");
    const textInput = document.createElement("textarea");
    textInput.dataset.noteField = "text";
    textInput.dataset.noteId = note.id;
    textInput.placeholder = "Текст";
    textInput.setAttribute("aria-label", "Текст");
    const status = document.createElement("p");
    status.className = "st lore-note-status";
    status.setAttribute("aria-live", "polite");
    const actions = document.createElement("div");
    actions.className = "row lore-note-actions";
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "danger";
    deleteButton.dataset.noteDelete = "";
    deleteButton.textContent = "Удалить";
    const collapse = document.createElement("button");
    collapse.type = "button";
    collapse.dataset.noteCollapse = "";
    collapse.textContent = "Свернуть";
    actions.append(deleteButton, collapse);
    editor.append(titleInput, textInput, status, actions);
    card.append(toggle, editor);
    return card;
  }

  const heading = document.createElement("div");
  heading.className = "lore-note-heading";
  const title = document.createElement("h3");
  title.className = "lore-note-title";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "btn btn--utility";
  toggle.dataset.noteToggle = "";
  toggle.setAttribute("aria-expanded", "false");
  toggle.textContent = "Открыть";
  heading.append(title, toggle);

  const preview = document.createElement("p");
  preview.className = "lore-note-preview";
  const editor = document.createElement("div");
  editor.className = "lore-note-editor";
  editor.hidden = true;

  const titleLabel = document.createElement("label");
  titleLabel.className = "field-label";
  titleLabel.append(document.createTextNode("Название"));
  const titleInput = document.createElement("input");
  titleInput.className = "input";
  titleInput.type = "text";
  titleInput.dataset.noteField = "title";
  titleInput.dataset.noteId = note.id;
  titleLabel.append(titleInput);

  const textLabel = document.createElement("label");
  textLabel.className = "field-label";
  textLabel.append(document.createTextNode("Текст"));
  const textInput = document.createElement("textarea");
  textInput.className = "input lore-note-text";
  textInput.rows = 7;
  textInput.dataset.noteField = "text";
  textInput.dataset.noteId = note.id;
  textLabel.append(textInput);

  const status = document.createElement("p");
  status.className = "lore-note-status";
  status.setAttribute("aria-live", "polite");
  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "btn btn--utility";
  deleteButton.dataset.noteDelete = "";
  deleteButton.textContent = "Удалить";
  const collapse = document.createElement("button");
  collapse.type = "button";
  collapse.className = "btn btn--utility";
  collapse.dataset.noteCollapse = "";
  collapse.textContent = "Свернуть";

  const actions = document.createElement("div");
  actions.className = "lore-note-actions";
  actions.append(status, deleteButton, collapse);
  editor.append(titleLabel, textLabel, actions);
  card.append(heading, preview, editor);
  return card;
}

function loreNotePreview(text, characterId) {
  if (!usesSheetShell(characterId, "sheet")) {
    const preview = String(text ?? "").replace(/\s+/g, " ").trim();
    return preview.length > 180 ? `${preview.slice(0, 180)}…` : preview || "Нет текста.";
  }
  return notePreview(text);
}

function updateNoteCard(card, note, transient, characterId) {
  const isExpanded = transient.expanded.has(note.id);
  card.querySelector(".lore-note-title").textContent = note.title.trim() || "Без названия";
  card.querySelector(".lore-note-preview").textContent = loreNotePreview(note.text, characterId);
  const toggle = card.querySelector("[data-note-toggle]");
  setNoteToggleState(toggle, isExpanded, usesSheetShell(characterId, "sheet"));
  card.querySelector(".lore-note-editor").hidden = !isExpanded;

  for (const [field, value] of [["title", note.title], ["text", note.text]]) {
    const input = card.querySelector(`[data-note-field="${field}"]`);
    if (input.dataset.composing !== "true" && document.activeElement !== input && input.value !== value) {
      input.value = value;
    }
  }
  const status = card.querySelector(".lore-note-status");
  const hasConflict = [...card.querySelectorAll("[data-note-field]")].some((input) =>
    input.dataset.saraDirty === "true" && document.activeElement === input && input.value !== note[input.dataset.noteField]);
  status.textContent = hasConflict
    ? "Заметка изменилась в другом обновлении; текущий ввод сохранён."
    : transient.status.get(note.id) ?? "Изменения сохраняются автоматически.";
  for (const input of card.querySelectorAll("[data-note-field]")) {
    if (hasConflict && input.dataset.saraDirty === "true" && document.activeElement === input) {
      input.setAttribute("aria-invalid", "true");
    } else {
      input.removeAttribute("aria-invalid");
    }
  }
}

function renderNoteCards(root, lore, characterId) {
  const transient = getCharacterTransientState(characterId);
  const issue = lore.notesMigrationIssue || validateNoteEntries(lore.noteEntries);
  const issueNode = root.querySelector(".lore-notes-issue");
  let emptyNode = root.querySelector(".lore-notes-empty");
  if (!emptyNode) {
    emptyNode = document.createElement("p");
    emptyNode.className = "lore-notes-empty";
    emptyNode.setAttribute("role", "status");
    emptyNode.textContent = "Заметок пока нет";
    root.insertBefore(emptyNode, root.querySelector(".lore-note-cards"));
  }
  issueNode.textContent = issue ?? "";
  issueNode.hidden = !issue;
  root.querySelector("[data-note-add]").disabled = Boolean(issue);
  const entries = Array.isArray(lore.noteEntries) ? lore.noteEntries : [];
  emptyNode.hidden = Boolean(issue) || entries.length > 0;
  const cardsRoot = root.querySelector(".lore-note-cards");
  const valid = !issue;
  if (!valid) return;

  const wantedIds = new Set(valid ? entries.map((entry) => entry.id) : []);
  for (const card of cardsRoot.querySelectorAll("[data-note-id]")) {
    if (!wantedIds.has(card.dataset.noteId)) card.remove();
  }

  entries.forEach((note, index) => {
    let card = [...cardsRoot.children].find((entry) => entry.dataset.noteId === note.id);
    if (!card) {
      card = createNoteCard(note, characterId);
      cardsRoot.insertBefore(card, cardsRoot.children[index] ?? null);
    } else if (cardsRoot.children[index] !== card) {
      cardsRoot.insertBefore(card, cardsRoot.children[index] ?? null);
    }
    updateNoteCard(card, note, transient, characterId);
  });
  for (const id of [...transient.expanded]) {
    if (!wantedIds.has(id)) transient.expanded.delete(id);
  }
}

export function updateLoreNoteEditView(metadata) {
  if (metadata?.kind !== "lore-note-edit") return;
  const root = document.querySelector("#loreNotesRoot");
  const card = [...(root?.querySelectorAll("[data-note-id]") ?? [])]
    .find((entry) => entry.dataset.noteId === metadata.noteId);
  if (!card) return;
  const state = getState();
  const note = state.lore?.noteEntries?.find((entry) => entry.id === metadata.noteId);
  if (!note) return;
  card.querySelector(".lore-note-title").textContent = note.title.trim() || "Без названия";
  card.querySelector(".lore-note-preview").textContent = loreNotePreview(note.text, state.profile?.id ?? "aurelia");
  const saved = metadata.persistenceResult?.ok;
  const transient = getCharacterTransientState(state.profile?.id ?? "aurelia");
  const conflict = [...card.querySelectorAll("[data-note-field]")].some((input) =>
    input.dataset.saraDirty === "true" && document.activeElement === input &&
    input.value !== note[input.dataset.noteField]);
  transient.status.set(metadata.noteId, saved ? "Сохранено" : "Не удалось сохранить на устройстве");
  card.querySelector(".lore-note-status").textContent = conflict
    ? "Заметка изменилась в другом обновлении; текущий ввод сохранён."
    : transient.status.get(metadata.noteId);
  for (const input of card.querySelectorAll("[data-note-field]")) {
    if (conflict && input.dataset.saraDirty === "true" && document.activeElement === input) {
      input.setAttribute("aria-invalid", "true");
    } else {
      input.removeAttribute("aria-invalid");
    }
  }
}

function renderLoreNotes(lore, characterId, root = null) {
  if (!root) {
    root = document.createElement("section");
    root.id = "loreNotesRoot";
    root.className = "lore-notes";
    root.innerHTML = usesSheetShell(characterId, "sheet") ? `
      <h2>Заметки <button type="button" class="gold" data-note-add>${icon("plus", { size: "sm" })} Добавить</button></h2>
      <p class="lore-notes-issue" role="status" hidden></p>
      <p class="lore-notes-empty" role="status">Заметок пока нет</p>
      <div class="lore-note-cards"></div>
    ` : `
      <div class="section-heading-row">
        <h2 class="section-title">Заметки</h2>
        <button type="button" class="btn btn--utility" data-note-add>+ Добавить</button>
      </div>
      <p class="lore-notes-issue" role="status" hidden></p>
      <p class="lore-notes-empty" role="status">Заметок пока нет</p>
      <div class="lore-note-cards"></div>
    `;
  }
  renderNoteCards(root, lore, characterId);
  return root;
}

function renderSaraBiography(biography, isSara) {
  if (!biography || !Array.isArray(biography.sections)) return "";
  return `
    <section class="sara-biography">
      <h2>${isSara ? "История и характер" : escapeHtml(biography.title)}</h2>
      ${isSara ? `<h3>${escapeHtml(biography.title)}</h3><p class="sara-biography__subtitle">${escapeHtml(biography.subtitle)}</p>` : `<h3>${escapeHtml(biography.subtitle)}</h3>`}
      <p class="panel-text">${escapeHtml(biography.disclaimer)}</p>
      ${biography.sections.map((section) => `
        <details class="info-card profile-responsive-disclosure" data-profile-disclosure="sara-lore-${escapeHtml(section.title)}">
          <summary class="info-card-title">${escapeHtml(section.title)}</summary>
          <div class="info-card-text">${escapeHtml(section.text)}</div>
        </details>`).join("")}
    </section>`;
}

const LORE_FIELD_TITLES = Object.freeze([
    ["appearance", "Внешний вид"],
    ["order", "Орден"],
    ["motivation", "Цель"],
    ["personality", "Характер"],
    ["racePerspective", "Расовая перспектива"],
    ["performerIdentity", "Сценический образ"],
    ["trauma", "Травма"],
    ["gmTriggers", "Триггеры для мастера"],
    ["bond", "Привязанность"],
    ["flaw", "Слабость"],
]);

export function resolveLoreBiography(lore) {
    if (lore?.biography && typeof lore.biography === "object" && Array.isArray(lore.biography.sections)) {
      return lore.biography;
    }
    const sections = LORE_FIELD_TITLES
      .map(([key, title]) => ({ title, text: typeof lore?.[key] === "string" ? lore[key].trim() : "" }))
      .filter((section) => section.text);
    if (!sections.length) return null;
    return { title: "", subtitle: "", disclaimer: "", sections };
}

export function renderLorePanel(state) {
  const lorePanel = document.getElementById("lorePanel");
  if (!lorePanel) return;
  const lore = state.lore ?? {};
  const characterId = state.profile?.id ?? "aurelia";
  const biography = usesSheetShell(characterId, "sheet") ? resolveLoreBiography(lore) : null;
  const isSaraLore = Boolean(biography);
  const query = isSaraLore ? String(loreSearchQueries.get(characterId) ?? "").trim() : "";
  const searching = query !== "";
  if (activeLoreCharacterId === characterId && !loreWasSearching.has(characterId)) {
    loreDisclosureStates.set(activeLoreCharacterId, new Map(
      [...lorePanel.querySelectorAll("#loreCardsRoot details[data-profile-disclosure]")]
        .map((details) => [details.dataset.profileDisclosure, details.open]),
    ));
  }
  const disclosureState = loreDisclosureStates.get(characterId) ?? new Map();
  const compact = window.matchMedia("(max-width: 899px)").matches;
  const defaultOpen = usesSheetShell(characterId, "sheet") ? false : !compact;
  let cardsRoot = lorePanel.querySelector("#loreCardsRoot");
  let notesRoot = lorePanel.querySelector("#loreNotesRoot");
  let mount = lorePanel.querySelector("#loreNotesMount");
  let heading = isSaraLore
    ? lorePanel.querySelector(".sara-tab-heading")
    : [...lorePanel.children].find(
      (child) => child.tagName === "H2" && child.textContent.trim() === "Лор",
    );

  if (!heading) {
    heading = document.createElement("h2");
    heading.textContent = "Лор";
  }
  if (usesSheetShell(characterId, "sheet")) {
    heading.removeAttribute("id");
    heading.className = "sara-tab-heading";
  } else {
    heading.className = "";
  }
  if (!cardsRoot) {
    cardsRoot = document.createElement("div");
    cardsRoot.id = "loreCardsRoot";
    cardsRoot.className = "cards-grid";
  }
  cardsRoot.className = isSaraLore ? "sara-lore-cards" : "cards-grid";
  if (!mount) {
    mount = document.createElement("div");
    mount.id = "loreNotesMount";
  }

  let searchBox = lorePanel.querySelector("[data-lore-search-wrap]");
  if (isSaraLore) {
    if (!searchBox) searchBox = createLoreSearchBox();
    let hud = lorePanel.querySelector("[data-sara-lore-hud]");
    if (!hud) {
      hud = document.createElement("div");
      hud.setAttribute("data-sara-lore-hud", "");
      hud.className = "hud";
    }
    if (heading.parentElement !== hud) hud.append(heading);
    if (searchBox.parentElement !== hud) hud.append(searchBox);
    if (hud.parentElement !== lorePanel) lorePanel.insertBefore(hud, lorePanel.firstChild);

    let main = lorePanel.querySelector("[data-sara-lore-main]");
    if (!main) {
      main = document.createElement("div");
      main.setAttribute("data-sara-lore-main", "");
      main.className = "main";
    }
    if (mount.parentElement !== main) main.append(mount);
    if (cardsRoot.parentElement !== main) main.append(cardsRoot);
    if (main.parentElement !== lorePanel) lorePanel.append(main);
    const input = searchBox.querySelector("[data-lore-search]");
    const stored = loreSearchQueries.get(characterId) ?? "";
    if (input && input.value !== stored && document.activeElement !== input) input.value = stored;
  } else {
    searchBox?.remove();
    const hud = lorePanel.querySelector("[data-sara-lore-hud]");
    const main = lorePanel.querySelector("[data-sara-lore-main]");
    if (hud) {
      if (heading.parentElement === hud) lorePanel.insertBefore(heading, lorePanel.firstChild);
      hud.remove();
    } else if (heading.parentElement !== lorePanel || lorePanel.firstChild !== heading) {
      lorePanel.insertBefore(heading, lorePanel.firstChild);
    }
    if (main) {
      if (cardsRoot.parentElement === main) lorePanel.append(cardsRoot);
      if (mount.parentElement === main) lorePanel.append(mount);
      main.remove();
    }
    if (cardsRoot.parentElement !== lorePanel) lorePanel.append(cardsRoot);
    if (mount.parentElement !== lorePanel) lorePanel.append(mount);
    if (mount.parentElement !== lorePanel) {
      lorePanel.insertBefore(mount, cardsRoot);
    } else {
      const loreChildren = [...lorePanel.children];
      if (loreChildren.indexOf(mount) > loreChildren.indexOf(cardsRoot)) {
        lorePanel.insertBefore(mount, cardsRoot);
      }
    }
  }
  const noteMatches = countMatchingNotes(lore, query);
  const biographyMarkup = isSaraLore
    ? renderSaraLoreMarkup(biography, query, noteMatches).markup
    : lore.biography ? renderSaraBiography(lore.biography, false) : [
    renderInfoCard("appearance", "Внешний вид", lore.appearance),
    renderInfoCard("order", "Орден", lore.order),
    renderInfoCard("motivation", "Цель", lore.motivation),
    renderInfoCard("personality", "Характер", lore.personality),
    lore.racePerspective ? renderInfoCard("race-perspective", "Расовая перспектива", lore.racePerspective) : "",
    lore.performerIdentity ? renderInfoCard("performer-identity", "Сценический образ", lore.performerIdentity) : "",
    lore.trauma ? renderInfoCard("trauma", "Травма", lore.trauma) : "",
    lore.gmTriggers ? renderInfoCard("gm-triggers", "Триггеры для мастера", lore.gmTriggers) : "",
  ].join("");
  setPanelMarkup(cardsRoot, biographyMarkup, characterId);
  cardsRoot.querySelectorAll("details[data-profile-disclosure]").forEach((details) => {
    const key = details.dataset.profileDisclosure;
    if (searching) {
      details.open = details.dataset.loreMatch === "true";
      return;
    }
    details.open = disclosureState.has(key) ? disclosureState.get(key)
      : details.dataset.defaultOpen === "true" ? true : defaultOpen;
  });
  if (!searching) {
    loreDisclosureStates.set(characterId, new Map(
      [...cardsRoot.querySelectorAll("details[data-profile-disclosure]")]
        .map((details) => [details.dataset.profileDisclosure, details.open]),
    ));
  }
  for (const details of cardsRoot.querySelectorAll("details[data-profile-disclosure]")) {
    if (boundLoreDisclosures.has(details)) continue;
    details.addEventListener("toggle", () => {
      const currentCharacterId = document.querySelector(".page")?.dataset.characterId ?? characterId;
      if (String(loreSearchQueries.get(currentCharacterId) ?? "").trim() !== "") return;
      loreDisclosureStates.set(currentCharacterId, new Map(
        [...cardsRoot.querySelectorAll("details[data-profile-disclosure]")]
          .map((entry) => [entry.dataset.profileDisclosure, entry.open]),
      ));
    });
    boundLoreDisclosures.add(details);
  }
  if (searching) loreWasSearching.add(characterId);
  else loreWasSearching.delete(characterId);
  notesRoot = renderLoreNotes(lore, characterId, notesRoot);
  if (notesRoot.parentElement !== mount) mount.append(notesRoot);
  if (isSaraLore) applyNoteSearch(notesRoot, lore, query, characterId);
  activeLoreCharacterId = characterId;
}

export function activateLoreCharacter(characterId) {
  if (activeLoreCharacterId && activeLoreCharacterId !== characterId) {
    const lorePanel = document.getElementById("lorePanel");
    if (lorePanel) {
      loreDisclosureStates.set(activeLoreCharacterId, new Map(
        [...lorePanel.querySelectorAll("#loreCardsRoot details[data-profile-disclosure]")]
          .map((details) => [details.dataset.profileDisclosure, details.open]),
      ));
    }
    document.getElementById("loreNotesRoot")?.remove();
    document.getElementById("loreNotesMount")?.remove();
    document.querySelector("[data-sara-lore-hud]")?.remove();
    document.querySelector("[data-sara-lore-main]")?.remove();
  }
  activeLoreCharacterId = characterId;
}

export function setLoreNoteExpanded(noteId, expanded) {
  const transient = getCharacterTransientState(getState().profile?.id ?? "aurelia");
  if (expanded) transient.expanded.add(noteId);
  else transient.expanded.delete(noteId);
}

export function clearLoreNoteStatus(noteId) {
  getCharacterTransientState(getState().profile?.id ?? "aurelia").status.delete(noteId);
}
