const STORAGE_KEY = "character-sheet:portrait-view:v1";
const DEFAULT_VIEW = Object.freeze({ x: 0, y: 0, scale: 1 });

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function clampPortraitView(view) {
  const scale = clamp(Number(view?.scale) || 1, 1, 3);
  const limit = (scale - 1) * 50;
  return {
    scale,
    x: clamp(Number(view?.x) || 0, -limit, limit) || 0,
    y: clamp(Number(view?.y) || 0, -limit, limit) || 0,
  };
}

function readAll() {
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function readPortraitView(characterId) {
  return clampPortraitView(readAll()[characterId] ?? DEFAULT_VIEW);
}

export function writePortraitView(characterId, view) {
  const clean = clampPortraitView(view);
  try {
    const all = readAll();
    if (clean.scale === 1 && clean.x === 0 && clean.y === 0) delete all[characterId];
    else all[characterId] = clean;
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* Хранилище недоступно: положение действует до перезагрузки. */
  }
  return clean;
}

export function applyPortraitView(element, view) {
  if (!element?.style) return;
  const clean = clampPortraitView(view);
  element.style.setProperty("--ava-x", `${clean.x}%`);
  element.style.setProperty("--ava-y", `${clean.y}%`);
  element.style.setProperty("--ava-scale", String(clean.scale));
}
