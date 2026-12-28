const REFRESH_KEY = "aurelia.refresh_token";

export function createTokenStore({ secureStorage = null } = {}) {
  let accessToken = null;
  return {
    hasSecureStorage: Boolean(secureStorage),
    getAccessToken() {
      return accessToken;
    },
    setAccessToken(token) {
      accessToken = token ?? null;
    },
    async getRefreshToken() {
      return secureStorage ? ((await secureStorage.get(REFRESH_KEY)) ?? null) : null;
    },
    async setRefreshToken(token) {
      if (!secureStorage) return;
      if (token) await secureStorage.set(REFRESH_KEY, token);
      else await secureStorage.remove(REFRESH_KEY);
    },
    async clear() {
      accessToken = null;
      if (secureStorage) await secureStorage.remove(REFRESH_KEY);
    }
  };
}
