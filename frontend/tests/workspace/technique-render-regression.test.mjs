import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { CLERIC_CANTRIPS, WARRIOR_ADEPT_STYLES } from "../../data/monk-techniques.js";
import { renderTechniqueBookPanel, renderTechniquesPanel } from "../../scripts/render/render-techniques.js";
import { renderSpellCardHeader } from "../../scripts/render/shared/spell-card.js";
import {
  activationLabel,
  fightingStylePresentation,
  spellTitle,
} from "../../scripts/presentation/ru.js";

test("technique tabs no longer render replaced battle forms or missile return controls", () => {
  const makePanel = () => ({
    innerHTML: "",
    dataset: {},
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    replaceChildren() {},
  });
  const mine = makePanel();
  const book = makePanel();
  const priorDocument = globalThis.document;
  globalThis.document = {
    getElementById(id) {
      if (id === "techniquesPanel") return mine;
      if (id === "techniqueBookPanel") return book;
      return null;
    },
  };

  try {
    const state = structuredClone(sara);
    state.monk.techniqueRuntime["ll-monk:awaken-the-third-eye"] = {
      awakenThirdEyeActive: true,
    };
    renderTechniquesPanel(state);
    renderTechniqueBookPanel(state);
    assert.match(mine.innerHTML, /<h2>Техники<\/h2>/);
    assert.match(book.innerHTML, /<h2>Книга техник<\/h2>/);
    for (const panel of [mine, book]) {
      assert.doesNotMatch(panel.innerHTML, /data-technique-tab=/);
      assert.match(panel.innerHTML, /tx-badge tx-badge--act">Активация:/);
      assert.match(panel.innerHTML, /tx-badge">Стоимость:/);
      assert.match(panel.innerHTML, /Сияние божества: доступные заговоры — Указание, Свет, Починка, Сопротивление, Священное пламя, Уход за умирающим, Чудотворство, Погребальный звон, Слово сияния/);
      for (const rawName of ["Guidance", "Light", "Mending", "Resistance", "Sacred Flame", "Spare the Dying", "Thaumaturgy", "Toll the Dead", "Word of Radiance"]) {
        assert.doesNotMatch(panel.innerHTML, new RegExp(`>${rawName}<|— ${rawName}(?:,|\\.)`));
      }
      assert.doesNotMatch(panel.innerHTML, /data-technique-form="ll-monk:(?:step-of-the-wind|patient-defense|mystic-regeneration|deflect-strike|deflect-missile|empowered-strike|stunning-strike|crippling-strike|slowing-strike)"/);
      assert.doesNotMatch(panel.innerHTML, /data-(?:missile-return|sara-attack-submit|sara-damage-submit|racial-spell-form|battle-technique-form)=/);
    }
    assert.match(mine.innerHTML, /Предвидение действует до 8 часов/);
    assert.doesNotMatch(mine.innerHTML, /Foresight действует до 8 часов/);
    assert.doesNotMatch(book.innerHTML, /действует до 8 часов/);
  } finally {
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
  }
});

test("fighting styles and roll timing labels use Russian presentation text", () => {
  const expected = [
    ["Стрельба", "дальнобойным атакам оружием", "укрытие на три четверти"],
    ["Слепой воин", "Восприятием", "слепое зрение"],
    ["Сбалансированный бой", "оружием ближнего боя", "безоружные удары"],
    ["Лёгкий бой", "Без доспехов", "скорость увеличивается"],
    ["Метатель", "метательное оружие", "дальность его броска"],
    ["Бой древковым оружием", "глефой", "входит в вашу досягаемость", "перемещается внутри неё"],
    ["Универсальный бой", "универсальным оружием", "схватить, толкнуть"],
  ];
  assert.equal(WARRIOR_ADEPT_STYLES.length, expected.length);
  expected.forEach(([title, ...phrases], index) => {
    const presentation = fightingStylePresentation(WARRIOR_ADEPT_STYLES[index]);
    assert.equal(presentation.title, title);
    phrases.forEach((phrase) => assert.ok(presentation.text.includes(phrase), title));
    assert.doesNotMatch(`${presentation.title} ${presentation.text}`, /half cover|three-quarters cover|ll-style:/i);
  });
  assert.equal(activationLabel("after-roll"), "После броска");
  assert.equal(activationLabel("on-miss"), "При промахе");
  assert.equal(spellTitle("Hypnotic Pattern"), "Гипнотический узор");
  const expectedCantrips = [
    ["Guidance", "Указание"],
    ["Light", "Свет"],
    ["Mending", "Починка"],
    ["Resistance", "Сопротивление"],
    ["Sacred Flame", "Священное пламя"],
    ["Spare the Dying", "Уход за умирающим"],
    ["Thaumaturgy", "Чудотворство"],
    ["Toll the Dead", "Погребальный звон"],
    ["Word of Radiance", "Слово сияния"],
  ];
  assert.equal(CLERIC_CANTRIPS.length, expectedCantrips.length);
  expectedCantrips.forEach(([name, expected]) => {
    assert.equal(spellTitle(name), expected);
  });
  const spellHeader = renderSpellCardHeader({
    name: "Hypnotic Pattern",
    originalName: "Hypnotic Pattern",
  });
  assert.match(spellHeader, /<h3 class="spell-card-title">Гипнотический узор<\/h3>/);
  assert.match(spellHeader, /<summary>Оригинал и источник<\/summary><span>Hypnotic Pattern<\/span>/);
});
