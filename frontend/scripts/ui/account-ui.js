import { openConfirmSheet } from "./confirm-sheet.js";
import {
  DECIDE_LABEL,
  REGISTERED_NOTICE,
  SESSION_EXPIRED_NOTICE,
  menuLabel,
  messageForCode,
  switchMessage
} from "./account-view.js";

export function confirmAccountSwitch(info) {
  return openConfirmSheet({
    title: "Сменить аккаунт?",
    message: switchMessage(info),
    confirmLabel: "Сменить",
    cancelLabel: "Отмена",
    tone: "danger"
  });
}

export function mountAccountMenu({
  account,
  doc = globalThis.document,
  getNotices = () => [],
  getDecisionCount = () => 0,
  onDecide = () => {}
}) {
  const content = doc?.querySelector?.(".service-menu__content");
  if (!account || !content) return { unmount() {} };

  const openButton = doc.createElement("button");
  openButton.type = "button";
  openButton.className = "btn";
  openButton.setAttribute("data-account-open", "");
  content.appendChild(openButton);

  let dialog = null;
  let mode = "login";
  let notice = "";
  let error = "";
  let username = "";
  let working = false;

  function el(tag, attributes = {}, text = "") {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (name === "className") node.className = value;
      else node.setAttribute(name, value);
    }
    if (text !== "") node.textContent = text;
    return node;
  }

  function closeServiceMenu() {
    doc.querySelector(".service-menu")?.removeAttribute?.("open");
  }

  function close() {
    if (!dialog) return;
    dialog.remove();
    dialog = null;
    mode = "login";
    notice = "";
    error = "";
    username = "";
    doc.querySelector(".service-menu__summary")?.focus?.();
  }

  function field(label, name, type, autocomplete, value) {
    const wrapper = el("label", { className: "field-label" });
    wrapper.appendChild(el("span", {}, label));
    const input = el("input", {
      className: "input",
      type,
      name,
      autocomplete,
      autocapitalize: "off",
      spellcheck: "false",
      "data-account-field": name
    });
    input.value = value;
    if (working) input.disabled = true;
    wrapper.appendChild(input);
    return { wrapper, input };
  }

  async function submit(usernameInput, passwordInput) {
    if (working) return;
    const credentials = { username: usernameInput.value, password: passwordInput.value };
    username = credentials.username;
    working = true;
    notice = "";
    error = "";
    paint();
    const result =
      mode === "register" ? await account.register(credentials) : await account.login(credentials);
    working = false;
    if (result.ok) {
      close();
      return;
    }
    if (result.registered) {
      mode = "login";
      notice = REGISTERED_NOTICE;
    }
    error = result.code === "busy" ? "" : messageForCode(result.code);
    paint({ keepPassword: result.field !== undefined, password: credentials.password });
  }

  async function signOut() {
    if (working) return;
    working = true;
    paint();
    await account.logout();
    working = false;
    close();
  }

  function paintSignedIn(panel, state) {
    panel.appendChild(el("h2", { id: "account-dialog-title" }, "Аккаунт"));
    panel.appendChild(el("p", { "data-account-user": "" }, `Вы вошли как ${state.username ?? ""}`.trim()));
    for (const text of getNotices()) {
      panel.appendChild(el("p", { role: "status", "data-account-sync-notice": "" }, text));
    }
    if (getDecisionCount() > 0) {
      const decide = el("button", { type: "button", className: "btn btn--primary", "data-account-decisions": "" }, DECIDE_LABEL);
      decide.addEventListener("click", () => {
        close();
        onDecide();
      });
      panel.appendChild(decide);
    }
    const actions = el("div", { className: "confirm-sheet__actions" });
    const closeButton = el("button", { type: "button", className: "btn btn--utility", "data-account-close": "" }, "Закрыть");
    const logoutButton = el("button", { type: "button", className: "btn", "data-account-logout": "" }, "Выйти");
    if (working) logoutButton.disabled = true;
    closeButton.addEventListener("click", close);
    logoutButton.addEventListener("click", signOut);
    actions.appendChild(closeButton);
    actions.appendChild(logoutButton);
    panel.appendChild(actions);
    return logoutButton;
  }

  function paintForm(panel, state, keep) {
    const registering = mode === "register";
    panel.appendChild(
      el("h2", { id: "account-dialog-title" }, registering ? "Создать аккаунт" : "Вход")
    );
    const message = notice || (state.status === "session-expired" ? SESSION_EXPIRED_NOTICE : "");
    if (message) panel.appendChild(el("p", { role: "status", "data-account-notice": "" }, message));
    const form = el("form", { novalidate: "", "data-account-form": mode });
    const user = field("Логин", "username", "text", "username", username);
    const pass = field(
      "Пароль",
      "password",
      "password",
      registering ? "new-password" : "current-password",
      keep?.keepPassword ? keep.password : ""
    );
    form.appendChild(user.wrapper);
    form.appendChild(pass.wrapper);
    if (error) form.appendChild(el("p", { role: "alert", "data-account-error": "" }, error));
    const actions = el("div", { className: "confirm-sheet__actions" });
    const toggle = el(
      "button",
      { type: "button", className: "btn btn--utility", "data-account-toggle": "" },
      registering ? "У меня есть аккаунт" : "Создать аккаунт"
    );
    const send = el(
      "button",
      { type: "submit", className: "btn btn--primary", "data-account-submit": "" },
      registering ? "Зарегистрироваться" : "Войти"
    );
    if (working) {
      toggle.disabled = true;
      send.disabled = true;
    }
    user.input.addEventListener("input", () => {
      username = user.input.value;
    });
    toggle.addEventListener("click", () => {
      mode = registering ? "login" : "register";
      notice = "";
      error = "";
      paint();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      return submit(user.input, pass.input);
    });
    actions.appendChild(toggle);
    actions.appendChild(send);
    form.appendChild(actions);
    panel.appendChild(form);
    const closeButton = el("button", { type: "button", className: "btn btn--utility", "data-account-close": "" }, "Закрыть");
    closeButton.addEventListener("click", close);
    panel.appendChild(closeButton);
    return error && user.input.value !== "" ? pass.input : user.input;
  }

  function paint(keep = null) {
    if (!dialog) return;
    const state = account.getState();
    const panel = dialog.querySelector("[data-account-panel]");
    panel.replaceChildren();
    const focusTarget =
      state.status === "signed-in" ? paintSignedIn(panel, state) : paintForm(panel, state, keep);
    if (!working) focusTarget?.focus?.();
  }

  function open() {
    if (dialog) return;
    closeServiceMenu();
    dialog = el("div", {
      className: "confirm-sheet",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "account-dialog-title",
      "data-account-dialog": ""
    });
    const backdrop = el("div", { className: "confirm-sheet__backdrop", "data-account-backdrop": "" });
    const panel = el("div", { className: "confirm-sheet__panel", "data-account-panel": "" });
    backdrop.addEventListener("click", close);
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    });
    dialog.appendChild(backdrop);
    dialog.appendChild(panel);
    doc.body.appendChild(dialog);
    paint();
  }

  function renderButton(state) {
    openButton.textContent = menuLabel(state);
  }

  openButton.addEventListener("click", open);
  const unsubscribe = account.subscribe((state) => {
    renderButton(state);
    if (dialog && !working) paint();
  });
  renderButton(account.getState());

  return {
    refresh() {
      if (dialog && !working) paint();
    },
    unmount() {
      unsubscribe();
      close();
      openButton.remove();
    }
  };
}
