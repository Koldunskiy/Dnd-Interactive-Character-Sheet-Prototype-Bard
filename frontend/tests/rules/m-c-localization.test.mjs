import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Linter } from "eslint";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import * as core from "../../scripts/rules/core.js";
import * as ru from "../../scripts/presentation/ru.js";
import { GENERIC_RULESET_ID, BARD_RULESET_ID } from "../../scripts/rules/ruleset-catalog.js";
import { getDerivedStats, formatSpellSave } from "../../scripts/derived-stats.js";
import { getAttacksPerAction } from "../../scripts/rules/combat-core.js";
import { createActionHandlers } from "../../scripts/action-handlers.js";
import { getSaraRollBreakdown } from "../../scripts/rolls/providers/sara-roll-breakdown.js";
import { buildSaraSkillsContent } from "../../scripts/render/render-profile.js";

beforeEach((context) => {
  const fetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("Unexpected network in M-C unit tests"); };
  context.after(() => { globalThis.fetch = fetch; });
});

const EXPECTED_SKILLS = {
  athletics: "Атлетика", acrobatics: "Акробатика", sleightOfHand: "Ловкость рук",
  stealth: "Скрытность", arcana: "Магия", history: "История",
  investigation: "Расследование", nature: "Природа", religion: "Религия",
  animalHandling: "Уход за животными", insight: "Проницательность", medicine: "Медицина",
  perception: "Восприятие", survival: "Выживание", deception: "Обман",
  intimidation: "Запугивание", performance: "Выступление", persuasion: "Убеждение",
};

const noCyrillic = {
  meta: { schema: [], messages: { forbidden: "Cyrillic outside a comment" } },
  create(context) {
    const source = context.sourceCode;
    const report = (node) => context.report({ node, messageId: "forbidden" });
    const has = (text) => /\p{Script=Cyrillic}/u.test(String(text));
    return {
      Program(node) {
        if (source.getTokens(node).some((token) => has(token.value))) report(node);
      },
      Literal(node) {
        if (typeof node.value === "string" && has(node.value)) report(node);
      },
      TemplateElement(node) {
        if (has(node.value.cooked ?? node.value.raw)) report(node);
      },
    };
  },
};

function checkSource(source) {
  return new Linter().verify(source, [{
    languageOptions: { ecmaVersion: "latest", sourceType: "module" },
    plugins: { mc: { rules: { "no-cyrillic": noCyrillic } } },
    rules: { "mc/no-cyrillic": "error" },
  }], { filename: "rule.js" });
}

function javascriptFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? javascriptFiles(path) : entry.name.endsWith(".js") ? [path] : [];
  });
}

test("M-06 scanner allows comments but rejects literals, templates and unicode escapes", () => {
  assert.deepEqual(checkSource('// Комментарий\nconst value = "ascii";'), []);
  for (const source of [
    'const x = "Сила";', 'const x = `Сила ${1}`;',
    'const x = "\\u0421";', 'const x = `\\u0421`;', 'const x = /Сила/;',
  ]) assert.ok(checkSource(source).length > 0, source);
});

test("M-06 rules contain no Cyrillic outside comments", () => {
  const root = fileURLToPath(new URL("../../scripts/rules/", import.meta.url));
  const files = javascriptFiles(root);
  assert.deepEqual(files.map((path) => basename(path)).sort(), [
    "alternate-monk.js", "artificer.js", "combat-core.js", "core.js",
    "item-rules.js", "point-buy.js", "ruleset-catalog.js",
  ]);
  for (const path of files) assert.deepEqual(checkSource(readFileSync(path, "utf8")), [], path);
});

test("M-06 core keeps only mechanical skill metadata and turn keys", () => {
  assert.equal(Object.hasOwn(core, "ABILITY_LABELS_RU"), false);
  assert.equal(Object.hasOwn(core, "SKILL_ABILITY_MAP"), false);
  assert.deepEqual(Object.keys(core.SKILL_ID_META), Object.keys(EXPECTED_SKILLS));
  for (const meta of Object.values(core.SKILL_ID_META)) {
    assert.deepEqual(Object.keys(meta), ["ability"]);
    assert.ok(core.ABILITY_KEYS.includes(meta.ability));
  }
  assert.deepEqual(core.TURN_TRACKER_META, [
    { key: "actionUsed" }, { key: "bonusActionUsed" }, { key: "reactionUsed" },
  ]);
  assert.deepEqual(ru.SKILL_LABELS_RU, EXPECTED_SKILLS);
  assert.deepEqual(ru.ABILITY_LABELS_RU, {
    strength: "Сила", dexterity: "Ловкость", constitution: "Телосложение",
    intelligence: "Интеллект", wisdom: "Мудрость", charisma: "Харизма",
  });
});

function cases() {
  const bard = structuredClone(aurelia);
  bard.profile.rulesetId = BARD_RULESET_ID;
  const generic = structuredClone(aurelia);
  generic.profile.rulesetId = GENERIC_RULESET_ID;
  const legacy = structuredClone(aurelia);
  delete legacy.profile.rulesetId;
  return [bard, structuredClone(edvin), structuredClone(sara), generic, legacy];
}

test("M-06 every derived path returns exactly 18 id skills without mutating input", () => {
  for (const character of cases()) {
    const before = structuredClone(character);
    const derived = getDerivedStats(character);
    assert.deepEqual(Object.keys(derived.skills), Object.keys(EXPECTED_SKILLS));
    for (const value of Object.values(derived.skills)) assert.equal(Number.isFinite(value), true);
    assert.equal(derived.passivePerception, 10 + derived.skills.perception);
    assert.deepEqual(character, before);
    assert.deepEqual(getDerivedStats(character), derived);
  }
});

test("M-06 missing, renamed and extra skills do not become derived keys", () => {
  for (const character of cases()) {
    character.skills = [];
    const untrained = getDerivedStats(character).skills;
    assert.equal(Object.keys(untrained).length, 18);
    character.skills = [
      { id: "athletics", name: "Custom", ability: "strength", proficient: true, expertise: true },
      { id: "unknown-skill", name: "Чужой навык", ability: "strength", proficient: true },
    ];
    const derived = getDerivedStats(character);
    assert.deepEqual(Object.keys(derived.skills), Object.keys(EXPECTED_SKILLS));
    assert.equal(derived.skills.athletics,
      derived.abilityModifiers.strength + 2 * derived.proficiencyBonus);
    assert.equal(Object.hasOwn(derived.skills, "Custom"), false);
    assert.equal(Object.hasOwn(derived.skills, "unknown-skill"), false);
  }
});

test("M-06 skill creation still persists its Russian name and canonical ability", () => {
  const character = structuredClone(aurelia);
  character.ui.abilitiesEditable = true;
  character.skills = character.skills.filter((skill) => skill.id !== "athletics");
  const handlers = createActionHandlers({ resetState() {} });
  handlers["skill-toggle"](character, { dataset: { skillId: "athletics", toggle: "expertise" } });
  assert.deepEqual(character.skills.find((skill) => skill.id === "athletics"), {
    id: "athletics", name: "Атлетика", ability: "strength",
    proficient: true, expertise: true, source: null,
  });
});

test("M-06 roll labels and profile cards work with id-only values", () => {
  const derived = getDerivedStats(structuredClone(sara));
  for (const [id, label] of Object.entries(EXPECTED_SKILLS)) {
    const breakdown = getSaraRollBreakdown(sara, "ability-check", id);
    assert.equal(breakdown.ok, true);
    assert.equal(breakdown.label, label);
    assert.equal(breakdown.totalModifier, derived.skills[id]);
  }
  const markup = buildSaraSkillsContent({ character: sara, derived, editing: false });
  assert.equal((markup.match(/data-sara-skill=/g) ?? []).length, 18);
  for (const label of Object.values(EXPECTED_SKILLS)) assert.ok(markup.includes(label), label);
  assert.doesNotMatch(markup, /undefined|NaN/);
});

test("M-06 tracker labels preserve class-specific wording in both states", () => {
  for (const fixture of [aurelia, edvin, sara]) {
    for (const used of [false, true]) {
      const character = structuredClone(fixture);
      character.ui.turn = { turnNumber: 7, actionUsed: used, bonusActionUsed: used, reactionUsed: used };
      const tracker = getDerivedStats(character).turnTracker;
      assert.equal(tracker.turnNumber, 7);
      assert.deepEqual(tracker.items.map((item) => item.label), ["Действие", "Бонусное действие", "Реакция"]);
      assert.deepEqual(tracker.items.map((item) => item.used), [used, used, used]);
      assert.deepEqual(tracker.items.map((item) => item.ready), [!used, !used, !used]);
      const monk = fixture === sara;
      assert.deepEqual(tracker.items.map((item) => item.stateLabel), monk
        ? used ? ["Использовано", "Использовано", "Использована"] : ["Готово", "Готово", "Готова"]
        : used ? ["Потрачено", "Потрачено", "Потрачено"] : ["Готово", "Готово", "Готово"]);
    }
  }
  assert.match(getDerivedStats(sara).unarmedDamage, / дробящего$/);
});

test("M-06 AC defaults preserve custom and empty names; internal name keys never leak", () => {
  const character = structuredClone(edvin);
  for (const item of character.inventory.items) if (item.type === "armor") item.equipped = false;
  character.acSources = [
    { value: 1, model: "base" }, { name: "", value: 2, model: "extra" },
    { name: "Мой источник", value: 3, model: "extra" },
  ];
  const derived = getDerivedStats(character);
  assert.deepEqual(derived.acSources.map((source) => source.name),
    ["Без доспеха", "Ловкость", "Источник КД", "", "Мой источник"]);
  assert.equal(derived.armorClass, derived.acSources.reduce((sum, source) => sum + source.value, 0));
  for (const source of derived.acSources) assert.equal(Object.hasOwn(source, "nameKey"), false);
});

test("M-06 active infusion legacy status is matched exactly", () => {
  for (const status of ["Активна", "Неактивна", "активна", "Активна ", undefined, null]) {
    const character = structuredClone(edvin);
    character.artificer.infusions.find((entry) => entry.id === "chest-enhanced-defense").status = status;
    assert.equal(getDerivedStats(character).armorClass, status === "Активна" ? 25 : 23);
  }
});

test("M-06 Extra Attack legacy name fallback survives without a feature id", () => {
  const character = {
    profile: { id: "mc-unregistered", level: 5 },
    classFeatures: [{ name: "Дополнительная атака", level: 5 }],
  };
  assert.equal(getAttacksPerAction(character), 2);
  character.profile.level = 4;
  assert.equal(getAttacksPerAction(character), 1);
});

test("M-06 presentation reference exports preserve public behavior", () => {
  assert.ok(Array.isArray(ru.SARA_PROFILE_FEATS));
  assert.equal(Object.isFrozen(ru.SARA_PROFILE_FEATS), true);
  assert.equal(ru.SARA_PROFILE_FEATS.length, 16);
  for (const key of ["getSaraProfileRaceReference", "getSaraProfileBackgroundReference",
    "getSongOfRestDie", "getSpellPersonalHint", "getBladeFlourishReference", "getFeatureReference",
    "getItemRuleReference", "getRaceTraitReference"]) {
    assert.equal(typeof ru[key], "function", key);
  }
  for (const [level, die] of [[1, null], [2, "1к6"], [9, "1к8"], [13, "1к10"], [17, "1к12"]]) {
    assert.equal(ru.getSongOfRestDie(level), die);
  }
  assert.equal(formatSpellSave({ saveAbility: "wisdom" }, 17), "Мудрость 17");
  assert.equal(formatSpellSave({ saveAbility: "wisdom" }, null), "Мудрость");
  assert.equal(formatSpellSave({ save: "Custom", saveAbility: "wisdom" }, 17), "Custom");
  assert.equal(formatSpellSave({ saveAbility: "unknown" }, 17), "unknown 17");
  assert.equal(formatSpellSave({}, 17), null);
});
