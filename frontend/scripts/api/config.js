import { ConfigError } from "./errors.js";

export const LOCAL_API_URL = "http://127.0.0.1:8000/api/v1";
export const PRODUCTION_API_URL = null;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function resolveApiBaseUrl(
  hostname,
  { local = LOCAL_API_URL, production = PRODUCTION_API_URL } = {}
) {
  if (LOCAL_HOSTS.has(hostname)) return local;
  if (!production) throw new ConfigError("API base URL for this environment is not configured");
  return production;
}
