import { getCharacterDescriptor } from "./characters.js";

export const THEME_IDS = Object.freeze(["teal-slate", "wine-gold", "steel-brass"]);

const THEME_COLORS = Object.freeze({
  "teal-slate": "#101722",
  "wine-gold": "#090607",
  "steel-brass": "#12151a",
});

const runtimeOverrides = new Map();

export function getThemeDefault(characterId) {
  const descriptor = getCharacterDescriptor(characterId);
  return descriptor?.ui?.theme || "wine-gold";
}

export function isThemeId(value) {
  return THEME_IDS.includes(value);
}

export function getCharacterThemeOverride(characterId, preferences) {
  const override = preferences?.themeOverrides?.[characterId];
  return isThemeId(override) ? override : null;
}

export function resolveCharacterTheme(characterId, preferences) {
  if (runtimeOverrides.has(characterId)) {
    return runtimeOverrides.get(characterId) ?? getThemeDefault(characterId);
  }
  return getCharacterThemeOverride(characterId, preferences) ??
    getThemeDefault(characterId);
}

export function getSelectedCharacterTheme(characterId, preferences) {
  if (runtimeOverrides.has(characterId)) {
    return runtimeOverrides.get(characterId) ?? "character";
  }
  return getCharacterThemeOverride(characterId, preferences) ?? "character";
}

export function setRuntimeCharacterThemeOverride(characterId, themeId) {
  if (!characterId || (themeId !== null && !isThemeId(themeId))) return false;
  runtimeOverrides.set(characterId, themeId);
  return true;
}

export function clearRuntimeCharacterThemeOverride(characterId) {
  runtimeOverrides.delete(characterId);
}

export function applyResolvedTheme(themeId, documentRef = globalThis.document) {
  if (!isThemeId(themeId) || !documentRef?.documentElement) return false;
  documentRef.documentElement.dataset.theme = themeId;
  const themeColor = documentRef.querySelector?.('meta[name="theme-color"]');
  if (themeColor) themeColor.content = THEME_COLORS[themeId];
  return true;
}
