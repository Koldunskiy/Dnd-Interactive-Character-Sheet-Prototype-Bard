import test from "node:test";
import assert from "node:assert/strict";
import { mountAccountMenu } from "../../scripts/ui/account-ui.js";

class FakeNode {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.doc = doc;
    this.children = [];
    this.parent = null;
    this.attributes = new Map();
    this.listeners = new Map();
    this.className = "";
    this.textContent = "";
    this.value = "";
    this.type = "";
    this.disabled = false;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  appendChild(child) {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  replaceChildren() {
    for (const child of this.children) child.parent = null;
    this.children = [];
  }

  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }

  addEventListener(type, listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  focus() {
    this.doc.activeElement = this;
  }

  async fire(type, event = {}) {
    const payload = { preventDefault() {}, ...event };
    for (const listener of this.listeners.get(type) ?? []) await listener(payload);
  }

  matches(selector) {
    const attribute = selector.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
    if (attribute) {
      if (!this.attributes.has(attribute[1])) return false;
      return attribute[2] === undefined || this.attributes.get(attribute[1]) === attribute[2];
    }
    if (selector.startsWith(".")) return this.className.split(/\s+/).includes(selector.slice(1));
    return this.tagName === selector.toUpperCase();
  }

  all(selector, found = []) {
    for (const child of this.children) {
      if (child.matches(selector)) found.push(child);
      child.all(selector, found);
    }
    return found;
  }

  querySelector(selector) {
    return this.all(selector)[0] ?? null;
  }

  text() {
    return this.textContent + this.children.map((child) => child.text()).join(" ");
  }
}

function createDocument() {
  const doc = { activeElement: null };
  doc.createElement = (tag) => new FakeNode(tag, doc);
  doc.body = new FakeNode("body", doc);
  const menu = doc.createElement("details");
  menu.className = "service-menu";
  menu.setAttribute("open", "");
  const summary = doc.createElement("summary");
  summary.className = "service-menu__summary";
  const content = doc.createElement("div");
  content.className = "service-menu__content";
  menu.appendChild(summary);
  menu.appendChild(content);
  doc.body.appendChild(menu);
  doc.querySelector = (selector) => doc.body.querySelector(selector);
  return doc;
}

function createAccount(initial = {}, overrides = {}) {
  let state = { status: "signed-out", username: null, busy: false, error: null, ...initial };
  const listeners = new Set();
  const calls = [];
  const account = {
    calls,
    getState: () => ({ ...state }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(patch) {
      state = { ...state, ...patch };
      for (const listener of listeners) listener({ ...state });
    },
    listenerCount: () => listeners.size,
    async login(credentials) {
      calls.push(["login", credentials]);
      return overrides.login ? overrides.login(account, credentials) : { ok: true, switched: false };
    },
    async register(credentials) {
      calls.push(["register", credentials]);
      return overrides.register
        ? overrides.register(account, credentials)
        : { ok: true, switched: false, registered: true };
    },
    async logout() {
      calls.push(["logout"]);
      account.set({ status: "signed-out", username: null });
      return { ok: true, serverRevoked: true };
    }
  };
  return account;
}

function setup(initial, overrides) {
  const doc = createDocument();
  const account = createAccount(initial, overrides);
  const mounted = mountAccountMenu({ account, doc });
  const button = doc.querySelector("[data-account-open]");
  return { doc, account, mounted, button };
}

async function openDialog(context) {
  await context.button.fire("click");
  return context.doc.querySelector("[data-account-dialog]");
}

function fill(doc, name, value) {
  const input = doc.querySelector(`[data-account-field="${name}"]`);
  input.value = value;
  return input;
}

test("W2b: nothing is mounted without a service menu or an account", () => {
  const doc = createDocument();
  doc.body.children = [];
  assert.deepEqual(Object.keys(mountAccountMenu({ account: createAccount(), doc })), ["unmount"]);
  const account = createAccount();
  assert.deepEqual(Object.keys(mountAccountMenu({ account: null, doc: createDocument() })), ["unmount"]);
  assert.equal(account.listenerCount(), 0);
});

test("W2b: the menu button shows the account state and follows changes", () => {
  const { account, button } = setup();
  assert.equal(button.textContent, "Войти");
  account.set({ status: "signed-in", username: "daniel" });
  assert.equal(button.textContent, "Аккаунт: daniel");
  account.set({ status: "session-expired" });
  assert.equal(button.textContent, "Войти снова");
});

test("W2b: opening the dialog closes the service menu and focuses the login field", async () => {
  const context = setup();
  const dialog = await openDialog(context);
  assert.ok(dialog);
  assert.equal(dialog.getAttribute("role"), "dialog");
  assert.equal(dialog.getAttribute("aria-modal"), "true");
  assert.equal(context.doc.querySelector(".service-menu").hasAttribute("open"), false);
  assert.equal(context.doc.activeElement, context.doc.querySelector('[data-account-field="username"]'));
  const password = context.doc.querySelector('[data-account-field="password"]');
  assert.equal(password.getAttribute("type"), "password");
  assert.equal(password.getAttribute("autocomplete"), "current-password");
});

test("W2b: the toggle switches between login and registration", async () => {
  const context = setup();
  await openDialog(context);
  assert.match(context.doc.querySelector("h2").textContent, /Вход/);
  await context.doc.querySelector("[data-account-toggle]").fire("click");
  assert.match(context.doc.querySelector("h2").textContent, /Создать аккаунт/);
  assert.equal(context.doc.querySelector("[data-account-submit]").textContent, "Зарегистрироваться");
  assert.equal(
    context.doc.querySelector('[data-account-field="password"]').getAttribute("autocomplete"),
    "new-password"
  );
  await context.doc.querySelector("[data-account-toggle]").fire("click");
  assert.equal(context.doc.querySelector("[data-account-submit]").textContent, "Войти");
});

test("W2b: a successful login sends the raw credentials, closes the dialog and returns focus", async () => {
  const context = setup();
  await openDialog(context);
  fill(context.doc, "username", " daniel ");
  fill(context.doc, "password", "secret-pass-123");
  await context.doc.querySelector("[data-account-form]").fire("submit");
  assert.deepEqual(context.account.calls, [
    ["login", { username: " daniel ", password: "secret-pass-123" }]
  ]);
  assert.equal(context.doc.querySelector("[data-account-dialog]"), null);
  assert.equal(context.doc.activeElement, context.doc.querySelector(".service-menu__summary"));
});

test("W2b: a rejected login shows the message, keeps the username and clears the password", async () => {
  const context = setup({}, { login: async () => ({ ok: false, code: "invalid_credentials" }) });
  await openDialog(context);
  const username = fill(context.doc, "username", "daniel");
  fill(context.doc, "password", "wrong-password");
  username.fire("input");
  await context.doc.querySelector("[data-account-form]").fire("submit");
  assert.equal(context.doc.querySelector("[data-account-error]").textContent, "Неверный логин или пароль.");
  assert.equal(context.doc.querySelector('[data-account-field="username"]').value, "daniel");
  assert.equal(context.doc.querySelector('[data-account-field="password"]').value, "");
  assert.equal(context.doc.querySelector("[data-account-error]").getAttribute("role"), "alert");
});

test("W2b: a validation error keeps the typed password", async () => {
  const context = setup(
    {},
    { register: async () => ({ ok: false, code: "password_too_short", field: "password" }) }
  );
  await openDialog(context);
  await context.doc.querySelector("[data-account-toggle]").fire("click");
  fill(context.doc, "username", "daniel");
  fill(context.doc, "password", "short");
  await context.doc.querySelector("[data-account-form]").fire("submit");
  assert.match(context.doc.querySelector("[data-account-error]").textContent, /10 символов/);
  assert.equal(context.doc.querySelector('[data-account-field="password"]').value, "short");
});

test("W2b: registration that registered but failed to sign in returns to the login form", async () => {
  const context = setup(
    {},
    { register: async () => ({ ok: false, code: "rate_limited", registered: true }) }
  );
  await openDialog(context);
  await context.doc.querySelector("[data-account-toggle]").fire("click");
  fill(context.doc, "username", "daniel");
  fill(context.doc, "password", "secret-pass-123");
  await context.doc.querySelector("[data-account-form]").fire("submit");
  assert.equal(context.doc.querySelector("[data-account-submit]").textContent, "Войти");
  assert.match(context.doc.querySelector("[data-account-notice]").textContent, /Аккаунт создан/);
  assert.match(context.doc.querySelector("[data-account-error]").textContent, /Слишком много попыток/);
});

test("W2b: a declined user switch shows a short message and keeps the dialog open", async () => {
  const context = setup({}, { login: async () => ({ ok: false, code: "switch-declined" }) });
  await openDialog(context);
  fill(context.doc, "username", "other");
  fill(context.doc, "password", "secret-pass-123");
  await context.doc.querySelector("[data-account-form]").fire("submit");
  assert.equal(context.doc.querySelector("[data-account-error]").textContent, "Вход отменён.");
  assert.ok(context.doc.querySelector("[data-account-dialog]"));
});

test("W2b: an expired session shows its notice above the form", async () => {
  const context = setup({ status: "session-expired", username: "daniel" });
  await openDialog(context);
  assert.match(context.doc.querySelector("[data-account-notice]").textContent, /Сессия истекла/);
});

test("W2b: a signed in user sees the name and can sign out", async () => {
  const context = setup({ status: "signed-in", username: "daniel" });
  await openDialog(context);
  assert.match(context.doc.querySelector("[data-account-user]").textContent, /daniel/);
  assert.equal(context.doc.querySelector("[data-account-form]"), null);
  await context.doc.querySelector("[data-account-logout]").fire("click");
  assert.deepEqual(context.account.calls, [["logout"]]);
  assert.equal(context.doc.querySelector("[data-account-dialog]"), null);
  assert.equal(context.button.textContent, "Войти");
});

test("W2b: Escape, the backdrop and the close button dismiss the dialog without a request", async () => {
  const context = setup();
  const dialog = await openDialog(context);
  await dialog.fire("keydown", { key: "Escape" });
  assert.equal(context.doc.querySelector("[data-account-dialog]"), null);
  await openDialog(context);
  await context.doc.querySelector("[data-account-backdrop]").fire("click");
  assert.equal(context.doc.querySelector("[data-account-dialog]"), null);
  await openDialog(context);
  await context.doc.querySelector("[data-account-close]").fire("click");
  assert.equal(context.doc.querySelector("[data-account-dialog]"), null);
  assert.deepEqual(context.account.calls, []);
});

test("W2b: a second click does not open a second dialog", async () => {
  const context = setup();
  await openDialog(context);
  await context.button.fire("click");
  assert.equal(context.doc.body.all("[data-account-dialog]").length, 1);
});

test("W2b: unmount removes the button and the dialog and unsubscribes", async () => {
  const context = setup();
  await openDialog(context);
  context.mounted.unmount();
  assert.equal(context.doc.querySelector("[data-account-open]"), null);
  assert.equal(context.doc.querySelector("[data-account-dialog]"), null);
  assert.equal(context.account.listenerCount(), 0);
});

test("W1b: a signed in user sees the sync notices and they follow refresh", async () => {
  const doc = createDocument();
  const account = createAccount({ status: "signed-in", username: "daniel" });
  let notices = ["Первое замечание"];
  const mounted = mountAccountMenu({ account, doc, getNotices: () => notices });
  await doc.querySelector("[data-account-open]").fire("click");
  assert.deepEqual(
    doc.body.all("[data-account-sync-notice]").map((node) => node.textContent),
    ["Первое замечание"]
  );
  notices = ["Первое замечание", "Второе замечание"];
  mounted.refresh();
  assert.equal(doc.body.all("[data-account-sync-notice]").length, 2);
});

test("W1b: refresh without an open dialog does nothing and the form shows no sync notices", async () => {
  const doc = createDocument();
  const account = createAccount();
  const mounted = mountAccountMenu({ account, doc, getNotices: () => ["Замечание"] });
  mounted.refresh();
  assert.equal(doc.querySelector("[data-account-dialog]"), null);
  await doc.querySelector("[data-account-open]").fire("click");
  assert.equal(doc.querySelector("[data-account-sync-notice]"), null);
});

test("W3a: a pending decision adds a button that closes the dialog and opens the decisions", async () => {
  const doc = createDocument();
  const account = createAccount({ status: "signed-in", username: "daniel" });
  let opened = 0;
  mountAccountMenu({
    account,
    doc,
    getDecisionCount: () => 2,
    getNotices: () => ["Нужно решение по персонажу «Аурелия»."],
    onDecide: () => {
      opened += 1;
    }
  });
  await doc.querySelector("[data-account-open]").fire("click");
  const decide = doc.querySelector("[data-account-decisions]");
  assert.equal(decide.textContent, "Решить");
  await decide.fire("click");
  assert.equal(opened, 1);
  assert.equal(doc.querySelector("[data-account-dialog]"), null);
});

test("W3a: without decisions the account dialog has no decide button", async () => {
  const doc = createDocument();
  const account = createAccount({ status: "signed-in", username: "daniel" });
  mountAccountMenu({ account, doc });
  await doc.querySelector("[data-account-open]").fire("click");
  assert.equal(doc.querySelector("[data-account-decisions]"), null);
});
