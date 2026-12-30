import test from "node:test";
import assert from "node:assert/strict";
import {
  DECISION_ERROR,
  DECISION_ERROR_LARGE,
  REGISTERED_NOTICE,
  SESSION_EXPIRED_NOTICE,
  UPDATE_AVAILABLE_TEXT,
  decisionIntro,
  decisionToastText,
  fieldLabel,
  fieldLine,
  formatValue,
  menuLabel,
  messageForCode,
  mineConsequence,
  moreFieldsText,
  pendingText,
  resolveErrorText,
  switchMessage,
  syncNotices,
  theirsConsequence,
  warningText
} from "../../scripts/ui/account-view.js";

test("W2b: every controller error code has its own Russian message", () => {
  const codes = [
    "username_required",
    "password_required",
    "username_invalid",
    "password_too_short",
    "password_too_long",
    "invalid_credentials",
    "username_taken",
    "rate_limited",
    "network",
    "validation_error",
    "unauthorized",
    "switch-declined"
  ];
  const seen = new Set();
  for (const code of codes) {
    const message = messageForCode(code);
    assert.match(message, /[А-Яа-я]/, code);
    assert.notEqual(message, messageForCode("unexpected"), code);
    seen.add(message);
  }
  assert.equal(seen.size, codes.length);
});

test("W2b: unknown codes fall back to the generic message and never echo the code", () => {
  const generic = messageForCode("unexpected");
  assert.equal(messageForCode("something_else"), generic);
  assert.equal(messageForCode("constructor"), generic);
  assert.equal(messageForCode(undefined), generic);
  assert.equal(generic.includes("something_else"), false);
});

test("W2b: the menu label follows the account state", () => {
  assert.equal(menuLabel({ status: "signed-out", username: null }), "Войти");
  assert.equal(menuLabel({ status: "session-expired", username: "daniel" }), "Войти снова");
  assert.equal(menuLabel({ status: "signed-in", username: "daniel" }), "Аккаунт: daniel");
  assert.equal(menuLabel({ status: "signed-in", username: null }), "Аккаунт");
  assert.equal(menuLabel(null), "Войти");
});

test("W2b: the user switch message names both accounts and the pending changes", () => {
  const withPending = switchMessage({ from: "daniel", to: "other", pending: 3 });
  assert.match(withPending, /«daniel»/);
  assert.match(withPending, /«other»/);
  assert.match(withPending, /\(3\)/);
  assert.match(withPending, /листы персонажей на устройстве не изменятся/);
  assert.equal(switchMessage({ from: "a", to: "b", pending: 0 }).includes("несинхронизированные"), false);
});

test("W2b: notices are non-empty Russian texts", () => {
  assert.match(SESSION_EXPIRED_NOTICE, /Сессия истекла/);
  assert.match(REGISTERED_NOTICE, /Аккаунт создан/);
});

test("W1b: the update text names the other device", () => {
  assert.match(UPDATE_AVAILABLE_TEXT, /другого устройства/);
});

test("W3a: sync notices name the character for every pending decision", () => {
  const notices = syncNotices(
    [
      { kind: "conflict", characterId: "c1", clientKey: "aurelia" },
      { kind: "duplicate", characterId: "l1", clientKey: null }
    ],
    (key) => `Имя ${key}`
  );
  assert.deepEqual(notices, ["Нужно решение по персонажу «Имя aurelia».", "Нужно решение по персонажу «Имя l1»."]);
  assert.deepEqual(syncNotices([], (key) => key), []);
  assert.deepEqual(syncNotices(null), []);
});

test("W3a: critical paths get plain Russian labels", () => {
  assert.equal(fieldLabel("/combat/hp/current"), "Здоровье (текущее)");
  assert.equal(fieldLabel("/combat/hp/temp"), "Здоровье (временное)");
  assert.equal(fieldLabel("/combat/hp"), "Здоровье");
  assert.equal(fieldLabel("/spellcasting/slotsUsed/1"), "Ячейки заклинаний");
  assert.equal(fieldLabel("/inventory/items/3/qty"), "Предметы");
  assert.equal(fieldLabel("/inventory/currency/gp"), "Деньги");
  assert.equal(fieldLabel("/profile/level"), "Уровень");
  assert.equal(fieldLabel("/combat/ki"), "Очки ки");
  assert.equal(fieldLabel("/combat/hitDice/remaining"), "Кости хитов");
  assert.equal(fieldLabel("/combat/artificerResources"), "Ресурсы изобретателя");
  assert.equal(fieldLabel("/combat/practiced"), "Ресурсы класса");
  assert.equal(fieldLabel("/somewhere/else"), "/somewhere/else");
});

test("W3a: values are shown briefly and without technical words", () => {
  assert.equal(formatValue(7), "7");
  assert.equal(formatValue("x"), "x");
  assert.equal(formatValue(true), "да");
  assert.equal(formatValue(false), "нет");
  assert.equal(formatValue(null), "нет");
  assert.equal(formatValue(undefined), "нет");
  assert.equal(formatValue({ a: 1 }), '{"a":1}');
  const long = formatValue({ text: "x".repeat(100) });
  assert.equal(long.length, 40);
  assert.ok(long.endsWith("…"));
  assert.equal(
    fieldLine({ path: "/combat/hp/current", local: 5, server: 9 }),
    "Здоровье (текущее): у вас 5, на сервере 9"
  );
});

test("W3a: decision texts exist for every kind and mention the real consequence", () => {
  for (const kind of ["conflict", "duplicate", "diverged"]) {
    assert.match(decisionIntro(kind, "Сара"), /«Сара»/);
    assert.ok(mineConsequence(kind).length > 10);
    assert.ok(theirsConsequence(kind).length > 10);
    assert.ok(warningText(kind, 2).length > 10);
  }
  assert.match(warningText("conflict", 4), /\(4\)/);
  assert.match(theirsConsequence("conflict"), /не сохранятся/);
  assert.match(pendingText(3), /3/);
  assert.match(moreFieldsText(2), /2/);
  assert.equal(decisionToastText(1, "Сара"), "Нужно решение по персонажу «Сара».");
  assert.equal(decisionToastText(3, "Сара"), "Нужно решений: 3.");
  assert.equal(resolveErrorText(new RangeError("x")), DECISION_ERROR_LARGE);
  assert.equal(resolveErrorText(new Error("x")), DECISION_ERROR);
});
