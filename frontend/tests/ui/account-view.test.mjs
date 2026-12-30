import test from "node:test";
import assert from "node:assert/strict";
import {
  REGISTERED_NOTICE,
  SESSION_EXPIRED_NOTICE,
  UPDATE_AVAILABLE_TEXT,
  menuLabel,
  messageForCode,
  switchMessage,
  syncNotices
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

test("W1b: sync notices name the characters and cover duplicates and diverged copies", () => {
  const notices = syncNotices(
    {
      duplicates: [{ characterId: "l1", clientKey: "aurelia" }],
      diverged: [{ characterId: "s2", clientKey: null }]
    },
    (key) => `Имя ${key}`
  );
  assert.equal(notices.length, 2);
  assert.match(notices[0], /«Имя aurelia» уже есть на сервере/);
  assert.match(notices[1], /«Имя s2»/);
  assert.deepEqual(syncNotices({}, (key) => key), []);
  assert.deepEqual(syncNotices(null), []);
  assert.match(UPDATE_AVAILABLE_TEXT, /другого устройства/);
});
