import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPathModel, defaultPinIds, featureSlug, getHeroOpenKeys, readStoredPins, renderHeroSections,
  resetHeroOpenState, resolvePins, setHeroSectionOpen, shortenText, togglePin, writeStoredPins,
} from "../../scripts/hero-sections.js";
import { characterEmblem } from "../../scripts/render/character-choice.js";
import { icon } from "../../scripts/render/icons.js";

const KEY = "character-sheet:hero-pins:v1";
function makeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (key) => (data.has(key) ? data.get(key) : null), setItem: (key, value) => data.set(key, String(value)), data };
}
const feat = (name, level, source = "class") => ({
  id: featureSlug(name), name, level, source, text: `${name} text`, tag: source === "class" ? `ур. ${level}` : source,
});
const ENTRIES = [
  feat("Использование заклинаний", 1), feat("Вдохновение барда", 1), feat("Мастер на все руки", 2),
  feat("Песнь отдыха", 2), feat("Коллегия", 3), feat("Тёмное зрение", 0, "race"),
];

test("featureSlug is stable and distinguishes names", () => {
  assert.equal(featureSlug("Песнь отдыха"), featureSlug("Песнь отдыха"));
  assert.notEqual(featureSlug("Песнь отдыха"), featureSlug("Песнь"));
  assert.match(featureSlug("x"), /^f\d+$/);
});

test("default pins are the first three class features without spellcasting", () => {
  assert.deepEqual(defaultPinIds(ENTRIES), ENTRIES.slice(1, 4).map((entry) => entry.id));
  assert.deepEqual(defaultPinIds([feat("Раса", 0, "race")]), []);
});

test("stored pins win over defaults, unknown ids are dropped, an empty list stays empty", () => {
  const storage = makeStorage();
  assert.deepEqual(resolvePins("a", ENTRIES, storage), defaultPinIds(ENTRIES));
  writeStoredPins("a", [ENTRIES[4].id, "gone"], storage);
  assert.deepEqual(resolvePins("a", ENTRIES, storage), [ENTRIES[4].id]);
  writeStoredPins("a", [], storage);
  assert.deepEqual(resolvePins("a", ENTRIES, storage), []);
  assert.deepEqual(resolvePins("b", ENTRIES, storage), defaultPinIds(ENTRIES));
});

test("togglePin starts from the defaults, keeps other characters and survives broken storage", () => {
  const storage = makeStorage();
  const defaults = defaultPinIds(ENTRIES);
  const first = togglePin("a", defaults, defaults[0], storage);
  assert.deepEqual(first, defaults.slice(1));
  const second = togglePin("a", defaults, ENTRIES[4].id, storage);
  assert.deepEqual(second, [...defaults.slice(1), ENTRIES[4].id]);
  assert.deepEqual(readStoredPins("b", storage), null);
  const broken = makeStorage({ [KEY]: "{not json" });
  assert.equal(readStoredPins("a", broken), null);
  assert.deepEqual(togglePin("a", defaults, defaults[0], broken), defaults.slice(1));
  const failing = { getItem: () => null, setItem() { throw new Error("full"); } };
  assert.deepEqual(togglePin("a", defaults, defaults[0], failing), defaults);
});

test("path model marks the current level, the next one, gaps and ability score levels", () => {
  const path = buildPathModel(12, [feat("A", 1), feat("B", 2), feat("C", 3), feat("D", 11)]);
  assert.equal(path.level, 12);
  assert.equal(path.percent, 60);
  assert.equal(path.nextAsi, 16);
  const byLevel = Object.fromEntries(path.rows.filter((row) => row.kind !== "gap").map((row) => [row.level, row]));
  assert.equal(byLevel[12].kind, "now");
  assert.equal(byLevel[13].kind, "future");
  assert.equal(byLevel[13].next, true);
  assert.equal(byLevel[4].asi, true);
  assert.equal(byLevel[8].asi, true);
  assert.equal(byLevel[12].asi, true);
  const gaps = path.rows.filter((row) => row.kind === "gap");
  assert.deepEqual(gaps.map((row) => [row.from, row.to]), [[5, 7], [9, 10]]);
  assert.ok(path.rows.every((row) => row.kind === "gap" || row.level <= 13));
});

test("path model clamps the level and has no next level above 20", () => {
  assert.equal(buildPathModel(0, []).level, 1);
  const top = buildPathModel(25, []);
  assert.equal(top.level, 20);
  assert.equal(top.nextAsi, null);
  assert.ok(top.rows.every((row) => row.kind === "gap" || row.level <= 20));
});

test("shortenText keeps short text and cuts long text at a sentence or word", () => {
  assert.equal(shortenText("  Коротко.  "), "Коротко.");
  const sentence = "Первое предложение достаточно длинное, чтобы пройти порог в шестьдесят знаков. ";
  assert.equal(shortenText(sentence + "Второе предложение ".repeat(30), 120), sentence.trim());
  assert.ok(shortenText("слово ".repeat(80), 100).endsWith("…"));
  assert.equal(shortenText(null), "");
});

test("open state defaults to the pinned section and is kept per character", () => {
  resetHeroOpenState();
  assert.deepEqual([...getHeroOpenKeys("a")], ["pin"]);
  setHeroSectionOpen("a", "path", true);
  setHeroSectionOpen("a", "pin", false);
  assert.deepEqual([...getHeroOpenKeys("a")], ["path"]);
  assert.deepEqual([...getHeroOpenKeys("b")], ["pin"]);
});

function model(overrides = {}) {
  const pins = defaultPinIds(ENTRIES);
  return {
    characterId: "a", entries: ENTRIES.filter((entry) => entry.source !== "race"), pins, defaultPins: pins,
    openKeys: new Set(["pin"]), path: buildPathModel(12, ENTRIES),
    aboutPreview: "Тифлинг · Артист",
    about: {
      fields: [{ label: "Характер", value: "Дерзкая <и> умная" }],
      race: { title: "Раса: Тифлинг", cards: [{ label: "Размер", value: "Средний" }] },
      background: { title: "Предыстория: Артист", features: [{ name: "По просьбам", text: "Текст" }] },
      passives: [{ label: "Восприятие", value: "12" }],
    },
    loreSections: [{ name: "Внешний вид", text: "Красная блузка." }, { name: "Орден", text: "Орден дал сцену." }],
    ...overrides,
  };
}

test("sections render in the agreed order, only the pinned one is open and text is escaped", () => {
  const html = renderHeroSections(model());
  const keys = [...html.matchAll(/data-hero-section="(pin|path|about|lore|picker)"/g)].map((match) => match[1]);
  assert.deepEqual(keys, ["pin", "picker", "path", "about", "lore"]);
  assert.match(html, /data-hero-section="pin"[^>]*open/);
  assert.doesNotMatch(html, /data-hero-section="path"[^>]*open/);
  assert.match(html, /3 закреплено/);
  assert.match(html, /Уровень 12 из 20/);
  assert.match(html, /Тифлинг · Артист/);
  assert.match(html, /2 раздела/);
  assert.match(html, /Дерзкая &lt;и&gt; умная/);
  assert.doesNotMatch(html, /<и>/);
  assert.match(html, /data-action="open-lore-from-hero"/);
});

test("pins render with a picker whose buttons carry the feature ids and default pins", () => {
  const html = renderHeroSections(model());
  const pinned = ENTRIES[1];
  assert.match(html, new RegExp(`data-hero-pin="${pinned.id}"[^>]*aria-pressed="true"`));
  const notPinned = ENTRIES[4];
  assert.match(html, new RegExp(`data-hero-pin="${notPinned.id}"[^>]*aria-pressed="false"`));
  assert.match(html, /data-hero-default-pins="f\d+,f\d+,f\d+"/);
  assert.match(html, /Настроить умения/);
});

test("empty data gives honest empty states", () => {
  const html = renderHeroSections(model({
    entries: [], pins: [], defaultPins: [], loreSections: [], aboutPreview: "",
    about: { fields: [], race: null, background: null, passives: [] },
  }));
  assert.match(html, /Пока ничего не закреплено/);
  assert.doesNotMatch(html, /hero-picker/);
  assert.match(html, /пока пусто/);
  assert.match(html, /В «Лоре» этого героя пока нет текста/);
  assert.match(html, /Пока пусто/);
});

test("section headers use the app line icons, not emoji", () => {
  const html = renderHeroSections(model());
  const icons = [...html.matchAll(/<span class="hero-sec__ic" aria-hidden="true">(<svg class="i i--md"[\s\S]*?<\/svg>)<\/span>/g)].map((match) => match[1]);
  assert.equal(icons.length, 4);
  assert.deepEqual(icons, [icon("wrench"), icon("flag"), icon("user"), icon("scroll")]);
  assert.doesNotMatch(html, /[\u2B50\u{1F9ED}\u{1FAAA}\u{1F4D6}]/u);
});


test("the pinned skills heading carries each playable character's emblem", () => {
  const ids = ["aurelia", "edvin-kholt", "sara-velaris"];
  assert.equal(new Set(ids.map((id) => characterEmblem(id))).size, ids.length);
  for (const characterId of ids) {
    const html = renderHeroSections(model({ characterId }));
    assert.ok(html.includes(characterEmblem(characterId)));
  }
});
