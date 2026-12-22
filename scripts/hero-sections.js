import { characterEmblem } from "./render/character-choice.js";
import { icon } from "./render/icons.js";

const PINS_KEY = "character-sheet:hero-pins:v1";
const ASI_LEVELS = Object.freeze([4, 8, 12, 16, 19]);
const SPELLCASTING = /Использование заклинаний/;
const DEFAULT_OPEN = Object.freeze(["pin"]);
const openStates = new Map();

export function escapeHeroHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function featureSlug(name) {
  return `f${[...String(name ?? "")].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7)}`;
}

export function shortenText(text, limit = 240) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;
  const head = clean.slice(0, limit);
  const sentenceEnd = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  if (sentenceEnd >= 60) return head.slice(0, sentenceEnd + 1);
  const wordEnd = head.lastIndexOf(" ");
  return wordEnd > 0 ? `${head.slice(0, wordEnd).trim()}…` : `${head.trim()}…`;
}

export function defaultPinIds(entries) {
  return entries
    .filter((entry) => entry.source === "class" && !SPELLCASTING.test(entry.name))
    .slice(0, 3)
    .map((entry) => entry.id);
}

export function readStoredPins(characterId, storage = globalThis.localStorage) {
  try {
    const all = JSON.parse(storage?.getItem(PINS_KEY) ?? "{}");
    const list = all && typeof all === "object" ? all[characterId] : null;
    return Array.isArray(list) ? list.filter((id) => typeof id === "string") : null;
  } catch {
    return null;
  }
}

export function writeStoredPins(characterId, ids, storage = globalThis.localStorage) {
  try {
    let parsed = {};
    try {
      parsed = JSON.parse(storage?.getItem(PINS_KEY) ?? "{}");
    } catch {
      parsed = {};
    }
    const all = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    all[characterId] = [...new Set(ids)];
    storage.setItem(PINS_KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}

export function resolvePins(characterId, entries, storage = globalThis.localStorage) {
  const stored = readStoredPins(characterId, storage);
  if (!stored) return defaultPinIds(entries);
  const known = new Set(entries.map((entry) => entry.id));
  return stored.filter((id) => known.has(id));
}

export function togglePin(characterId, defaults, featureId, storage = globalThis.localStorage) {
  const current = readStoredPins(characterId, storage) ?? defaults;
  const next = current.includes(featureId)
    ? current.filter((id) => id !== featureId)
    : [...current, featureId];
  return writeStoredPins(characterId, next, storage) ? next : current;
}

export function getHeroOpenKeys(characterId) {
  if (!openStates.has(characterId)) openStates.set(characterId, new Set(DEFAULT_OPEN));
  return openStates.get(characterId);
}

export function setHeroSectionOpen(characterId, key, open) {
  const keys = getHeroOpenKeys(characterId);
  if (open) keys.add(key);
  else keys.delete(key);
}

export function resetHeroOpenState() {
  openStates.clear();
}

export function buildPathModel(level, entries) {
  const current = Math.max(1, Math.min(20, Number(level) || 1));
  const byLevel = new Map();
  for (const entry of entries) {
    if (entry.source !== "class") continue;
    const at = Number(entry.level);
    if (!Number.isInteger(at) || at < 1 || at > 20) continue;
    if (!byLevel.has(at)) byLevel.set(at, []);
    byLevel.get(at).push(entry);
  }
  const hasContent = (at) => (byLevel.get(at) ?? []).length > 0 || ASI_LEVELS.includes(at);
  const rows = [];
  let at = 1;
  while (at <= Math.min(current + 1, 20)) {
    const features = byLevel.get(at) ?? [];
    const asi = ASI_LEVELS.includes(at);
    if (!hasContent(at) && at !== current && at !== current + 1) {
      let to = at;
      while (to + 1 <= current && !hasContent(to + 1) && to + 1 !== current) to += 1;
      rows.push({ kind: "gap", from: at, to });
      at = to + 1;
      continue;
    }
    rows.push({
      kind: at === current ? "now" : at <= current ? "done" : "future",
      level: at,
      next: at === current + 1,
      features,
      asi,
      done: at <= current,
    });
    at += 1;
  }
  return {
    level: current,
    percent: Math.round((current / 20) * 100),
    nextAsi: ASI_LEVELS.find((value) => value > current) ?? null,
    rows,
  };
}

function abilitiesMarkup(abilities) {
  if (!abilities?.length) return "";
  const buttons = abilities.map(({ id, label, score, modifier, check }) => {
    const short = id === "wisdom" ? "МДР" : label.slice(0, 3).toLocaleUpperCase("ru-RU");
    const description = escapeHeroHtml(`${label} ${score}, модификатор ${modifier}. Бросить проверку ${check}`);
    return `<button type="button" class="hero-ability" data-open-character-roll data-roll-kind="ability-check" data-roll-id="${escapeHeroHtml(id)}"
        aria-label="${description}" title="${description}">
      <span class="hero-ability__label">${escapeHeroHtml(short)}</span>
      <strong class="hero-ability__score">${escapeHeroHtml(score)}</strong>
      <span class="hero-ability__mod">${escapeHeroHtml(modifier)}</span>
    </button>`;
  });
  return `<section class="hero-abilities" data-sara-key="hero-abilities">
    <div class="hero-abilities__head">
      <h2>Характеристики</h2>
      <span>${icon("d20", { size: "sm" })} Бросок проверки</span>
    </div>
    <div class="hero-abilities__grid">${buttons.join("")}</div>
  </section>`;
}

function section(key, iconMarkup, title, preview, bodyMarkup, openKeys) {
  const open = openKeys.has(key);
  return `<details class="hero-sec" data-hero-section="${key}" data-sara-key="hero-sec-${key}"${open ? " open" : ""}>
    <summary class="hero-sec__head">
      <span class="hero-sec__ic" aria-hidden="true">${iconMarkup}</span>
      <span class="hero-sec__tt"><b>${escapeHeroHtml(title)}</b><small class="hero-sec__pre">${escapeHeroHtml(preview)}</small><small class="hero-sec__hint">нажмите, чтобы свернуть</small></span>
      <span class="hero-sec__chev" aria-hidden="true"></span>
    </summary>
    <div class="hero-sec__body">${bodyMarkup}</div>
  </details>`;
}

function pinMarkup(model) {
  const pinned = model.entries.filter((entry) => model.pins.includes(entry.id));
  const rows = pinned.length
    ? pinned.map((entry) => `<details class="hero-pinrow"><summary><span>${escapeHeroHtml(entry.name)}</span><small>${escapeHeroHtml(entry.tag)}</small></summary><p>${escapeHeroHtml(entry.text)}</p></details>`).join("")
    : `<p class="hero-empty">Пока ничего не закреплено.</p>`;
  const pickerOpen = model.openKeys.has("picker");
  const picker = model.entries.length
    ? `<details class="hero-picker" data-hero-section="picker" data-hero-default-pins="${escapeHeroHtml(model.defaultPins.join(","))}"${pickerOpen ? " open" : ""}>
        <summary class="hero-link">Настроить умения</summary>
        <ul class="hero-picker__list">${model.entries.map((entry) => {
          const on = model.pins.includes(entry.id);
          return `<li><button type="button" class="hero-picker__item${on ? " is-on" : ""}" data-hero-pin="${escapeHeroHtml(entry.id)}" aria-pressed="${on ? "true" : "false"}"><span>${escapeHeroHtml(entry.name)}</span><small>${escapeHeroHtml(entry.tag)}</small><b aria-hidden="true">${on ? "★" : "☆"}</b></button></li>`;
        }).join("")}</ul>
      </details>`
    : "";
  return `${rows}${picker}`;
}

function pathMarkup(model) {
  const path = model.path;
  const asiNote = path.nextAsi ? ` · ближайший прирост характеристик на ${path.nextAsi} уровне` : "";
  const rows = path.rows.map((row) => {
    if (row.kind === "gap") {
      const label = row.from === row.to ? row.from : `${row.from}–${row.to}`;
      return `<div class="hero-lv hero-lv--done"><h5>Ур. ${label} <span>без новых умений</span></h5></div>`;
    }
    const mark = row.kind === "now" ? " · сейчас" : row.next ? " · следующий" : "";
    const tags = row.features.map((feature) => `<span class="hero-tag">${escapeHeroHtml(feature.name)}</span>`).join("");
    const asi = row.asi ? `<span class="hero-tag hero-tag--asi">Прирост характеристик${row.done ? " ✓ (выбор не записан)" : ""}</span>` : "";
    const none = !row.features.length && !row.asi ? `<span class="hero-tag hero-tag--no">данных нет</span>` : "";
    return `<div class="hero-lv hero-lv--${row.kind}"><h5>Ур. ${row.level}${mark}</h5><div class="hero-tags">${tags}${asi}${none}</div></div>`;
  }).join("");
  return `<div class="hero-bar" role="img" aria-label="Уровень ${path.level} из 20"><i style="width:${path.percent}%"></i></div>
    <p class="hero-line">Уровень ${path.level} из 20${asiNote}</p>
    <div class="hero-tl">${rows}</div>
    <p class="hero-note">Что даст ${Math.min(path.level + 1, 20)} уровень: данных пока нет.</p>`;
}

function aboutMarkup(model) {
  const about = model.about;
  const parts = [];
  parts.push(...about.fields.map((field) => `<div class="hero-pf"><small>${escapeHeroHtml(field.label)}</small>${escapeHeroHtml(field.value)}</div>`));
  if (about.race?.cards.length) {
    parts.push(`<p class="hero-src">${escapeHeroHtml(about.race.title)}</p><div class="hero-info">${about.race.cards.map((card) => `<div><small>${escapeHeroHtml(card.label)}</small>${escapeHeroHtml(card.value)}</div>`).join("")}</div>`);
  }
  if (about.background?.features.length) {
    parts.push(`<p class="hero-src">${escapeHeroHtml(about.background.title)}</p>${about.background.features.map((feature) => `<div class="hero-f"><b>${escapeHeroHtml(feature.name)}</b><p>${escapeHeroHtml(feature.text)}</p></div>`).join("")}`);
  }
  if (about.passives.length) {
    parts.push(`<p class="hero-src">Пассивные чувства</p><div class="hero-passives">${about.passives.map((item) => `<div><small>${escapeHeroHtml(item.label)}</small><b>${escapeHeroHtml(item.value)}</b></div>`).join("")}</div>`);
  }
  return parts.join("") || `<p class="hero-empty">Пока пусто.</p>`;
}

function loreMarkup(model) {
  const sections = model.loreSections;
  if (!sections.length) return `<p class="hero-empty">В «Лоре» этого героя пока нет текста.</p>`;
  const rows = sections.map((item) => `<details class="hero-pinrow"><summary><span>${escapeHeroHtml(item.name)}</span><small aria-hidden="true"></small></summary><p>${escapeHeroHtml(shortenText(item.text))}</p></details>`).join("");
  return `${rows}<button type="button" class="hero-link" data-action="open-lore-from-hero">Читать полностью в «Лоре»</button>`;
}

function plural(count, one, few, many) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export function renderHeroSections(model) {
  const openKeys = model.openKeys;
  const loreCount = model.loreSections.length;
  const lorePreview = loreCount ? `${loreCount} ${plural(loreCount, "раздел", "раздела", "разделов")}` : "пока пусто";
  const pinsPreview = `${model.pins.length} закреплено`;
  return `<div class="hero-sections" data-sara-key="hero-sections">${[
    abilitiesMarkup(model.abilities),
    section("pin", characterEmblem(model.characterId, icon("wrench")), "Ключевые умения", pinsPreview, pinMarkup(model), openKeys),
    section("path", icon("flag"), "Путь героя", `Уровень ${model.path.level} из 20`, pathMarkup(model), openKeys),
    section("about", icon("user"), "О герое", model.aboutPreview, aboutMarkup(model), openKeys),
    section("lore", icon("scroll"), "История", lorePreview, loreMarkup(model), openKeys),
  ].join("")}</div>`;
}
