import { ApiError, ConfigError, NetworkError, TimeoutError, toApiError } from "./errors.js";

const JSON_TYPE = "application/json";

export function createApiClient({
  baseUrl,
  tokenStore,
  clientKind = "web",
  timeoutMs = 15000,
  onAuthLost = () => {},
  fetchImpl = (...args) => globalThis.fetch(...args),
  randomId = () => globalThis.crypto.randomUUID()
}) {
  if (typeof baseUrl !== "string" || baseUrl === "") throw new ConfigError("baseUrl is required");
  if (!tokenStore) throw new ConfigError("tokenStore is required");
  if (clientKind !== "web" && clientKind !== "mobile") {
    throw new ConfigError("clientKind must be web or mobile");
  }
  if (clientKind === "mobile" && !tokenStore.hasSecureStorage) {
    throw new ConfigError("mobile client requires a token store with secure storage");
  }
  const root = baseUrl.replace(/\/+$/, "");
  let refreshInFlight = null;

  function buildUrl(path, query) {
    if (typeof path !== "string" || !path.startsWith("/")) {
      throw new TypeError("path must start with /");
    }
    const search = query ? new URLSearchParams(query).toString() : "";
    return `${root}${path}${search ? `?${search}` : ""}`;
  }

  async function send(
    method,
    path,
    { body, query, headers = {}, auth = true, idempotencyKey, signal } = {}
  ) {
    const url = buildUrl(path, query);
    const requestId = randomId();
    const finalHeaders = {
      Accept: JSON_TYPE,
      "X-Request-ID": requestId,
      "X-Client": clientKind,
      ...headers
    };
    const token = auth ? tokenStore.getAccessToken() : null;
    if (token) finalHeaders.Authorization = `Bearer ${token}`;
    if (idempotencyKey) finalHeaders["Idempotency-Key"] = idempotencyKey;
    const init = {
      method,
      headers: finalHeaders,
      credentials: clientKind === "web" ? "include" : "omit"
    };
    if (body !== undefined) {
      finalHeaders["Content-Type"] = JSON_TYPE;
      init.body = JSON.stringify(body);
    }

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener("abort", () => controller.abort(), { once: true });
    }
    init.signal = controller.signal;

    let response;
    let text;
    try {
      response = await fetchImpl(url, init);
      text = await response.text();
    } catch (error) {
      if (error?.name === "AbortError") {
        if (timedOut) throw new TimeoutError(timeoutMs);
        throw error;
      }
      throw new NetworkError("Network request failed", { cause: error });
    } finally {
      clearTimeout(timer);
    }

    const headerRequestId = response.headers?.get?.("X-Request-ID") ?? requestId;
    let parsed = null;
    let parseFailed = false;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parseFailed = true;
      }
    }
    if (!response.ok)
      throw toApiError(response.status, parseFailed ? null : parsed, headerRequestId);
    if (parseFailed) {
      throw new ApiError({
        status: response.status,
        code: "invalid_response",
        message: "Server returned a response that is not valid JSON",
        requestId: headerRequestId
      });
    }
    return parsed;
  }

  async function storeTokens(result) {
    tokenStore.setAccessToken(result.access_token);
    if (clientKind === "mobile" && result.refresh_token) {
      await tokenStore.setRefreshToken(result.refresh_token);
    }
  }

  async function doRefresh() {
    let body;
    if (clientKind === "mobile") {
      const refreshToken = await tokenStore.getRefreshToken();
      if (!refreshToken) {
        throw new ApiError({ status: 401, code: "unauthorized", message: "No refresh token" });
      }
      body = { refresh_token: refreshToken, client: "mobile" };
    }
    const result = await send("POST", "/auth/refresh", { body, auth: false });
    await storeTokens(result);
    return result;
  }

  function refresh() {
    if (!refreshInFlight) {
      refreshInFlight = doRefresh()
        .catch(async (error) => {
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
            await tokenStore.clear();
            onAuthLost();
          }
          throw error;
        })
        .finally(() => {
          refreshInFlight = null;
        });
    }
    return refreshInFlight;
  }

  async function request(method, path, options = {}) {
    try {
      return await send(method, path, options);
    } catch (error) {
      const retryable = error instanceof ApiError && error.status === 401 && options.auth !== false;
      if (!retryable) throw error;
    }
    try {
      await refresh();
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        throw new ApiError({
          status: 401,
          code: "unauthorized",
          message: "Session expired",
          requestId: error.requestId
        });
      }
      throw error;
    }
    return send(method, path, options);
  }

  return {
    request,
    get: (path, options) => request("GET", path, options),
    post: (path, body, options) => request("POST", path, { ...options, body }),
    put: (path, body, options) => request("PUT", path, { ...options, body }),
    delete: (path, options) => request("DELETE", path, options),
    refresh,

    register: (credentials) =>
      request("POST", "/auth/register", { body: credentials, auth: false }),

    async login(credentials) {
      const result = await send("POST", "/auth/login", { body: credentials, auth: false });
      await storeTokens(result);
      return { expiresIn: result.expires_in };
    },

    async logout() {
      let serverRevoked = true;
      let body;
      if (clientKind === "mobile") {
        const refreshToken = await tokenStore.getRefreshToken();
        if (refreshToken) body = { refresh_token: refreshToken, client: "mobile" };
      }
      try {
        await send("POST", "/auth/logout", { body });
      } catch {
        serverRevoked = false;
      }
      await tokenStore.clear();
      return serverRevoked;
    }
  };
}
