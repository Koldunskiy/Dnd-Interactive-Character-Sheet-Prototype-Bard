import { ApiError, NetworkError, TimeoutError } from "../api/errors.js";

export const ACCOUNT_USERNAME_META = "account.username";
export const DEVICE_ID_META = "sync.deviceId";
export const IMPORT_SKIP_META = "sync.importSkip";
export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,32}$/;
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

function normalizeUsername(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function validateLogin(credentials) {
  if (normalizeUsername(credentials?.username) === "") {
    return { ok: false, field: "username", code: "username_required" };
  }
  const password = credentials?.password;
  if (typeof password !== "string" || password === "") {
    return { ok: false, field: "password", code: "password_required" };
  }
  return { ok: true };
}

export function validateRegistration(credentials) {
  if (!USERNAME_PATTERN.test(normalizeUsername(credentials?.username))) {
    return { ok: false, field: "username", code: "username_invalid" };
  }
  const password = credentials?.password;
  const length = typeof password === "string" ? [...password].length : 0;
  if (length < PASSWORD_MIN_LENGTH) {
    return { ok: false, field: "password", code: "password_too_short" };
  }
  if (length > PASSWORD_MAX_LENGTH) {
    return { ok: false, field: "password", code: "password_too_long" };
  }
  return { ok: true };
}

function describeError(error) {
  if (error instanceof ApiError) return error.code;
  if (error instanceof NetworkError || error instanceof TimeoutError) return "network";
  return "unexpected";
}

export function createAccountController({
  api,
  tokenStore,
  store,
  confirmUserSwitch = async () => false
}) {
  if (!api) throw new TypeError("api is required");
  if (!tokenStore) throw new TypeError("tokenStore is required");
  if (!store) throw new TypeError("store is required");
  let state = { status: "signed-out", username: null, busy: false, error: null };
  const listeners = new Set();

  function getState() {
    return { ...state };
  }

  function setState(patch) {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) {
      try {
        listener(getState());
      } catch {
        // a failing listener must not break the account flow
      }
    }
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  async function restore() {
    if (state.busy) return getState();
    const username = await store.getMeta(ACCOUNT_USERNAME_META, null);
    if (tokenStore.getAccessToken()) {
      setState({ status: "signed-in", username, error: null });
      return getState();
    }
    if (username === null) {
      setState({ status: "signed-out", username: null, error: null });
      return getState();
    }
    setState({ busy: true, username, error: null });
    try {
      await api.refresh();
      setState({ status: "signed-in", busy: false, error: null });
    } catch (error) {
      setState({ status: "session-expired", busy: false, error: describeError(error) });
    }
    return getState();
  }

  function handleAuthLost() {
    setState({ status: state.username === null ? "signed-out" : "session-expired", busy: false });
  }

  async function login(credentials) {
    const check = validateLogin(credentials);
    if (!check.ok) return { ok: false, code: check.code, field: check.field };
    if (state.busy) return { ok: false, code: "busy" };
    const username = normalizeUsername(credentials.username);
    setState({ busy: true, error: null });
    try {
      const previous = await store.getMeta(ACCOUNT_USERNAME_META, null);
      const switching = previous !== null && previous.toLowerCase() !== username.toLowerCase();
      if (switching) {
        const pending = (await store.listOps()).length;
        const confirmed = await confirmUserSwitch({ from: previous, to: username, pending });
        if (!confirmed) {
          setState({ busy: false });
          return { ok: false, code: "switch-declined" };
        }
      }
      await api.login({ username, password: credentials.password });
      if (switching) {
        await store.clearSyncData({ keepMeta: [DEVICE_ID_META] });
        await store.setMeta(IMPORT_SKIP_META, true);
      }
      await store.setMeta(ACCOUNT_USERNAME_META, username);
      setState({ status: "signed-in", username, busy: false, error: null });
      return { ok: true, switched: switching };
    } catch (error) {
      const code = describeError(error);
      setState({ busy: false, error: code });
      return { ok: false, code };
    }
  }

  async function register(credentials) {
    const check = validateRegistration(credentials);
    if (!check.ok) return { ok: false, code: check.code, field: check.field };
    if (state.busy) return { ok: false, code: "busy" };
    const username = normalizeUsername(credentials.username);
    setState({ busy: true, error: null });
    try {
      await api.register({ username, password: credentials.password });
    } catch (error) {
      const code = describeError(error);
      setState({ busy: false, error: code });
      return { ok: false, code };
    }
    setState({ busy: false });
    const result = await login({ username, password: credentials.password });
    return { ...result, registered: true };
  }

  async function logout() {
    if (state.busy) return { ok: false, code: "busy" };
    setState({ busy: true });
    const serverRevoked = await api.logout();
    setState({ status: "signed-out", username: null, busy: false, error: null });
    return { ok: true, serverRevoked };
  }

  return { getState, subscribe, restore, handleAuthLost, login, register, logout };
}
