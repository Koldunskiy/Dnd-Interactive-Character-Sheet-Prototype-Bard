const STORAGE_KEY = "character-sheet:portrait-view:v1";
const DEFAULT_VIEW = Object.freeze({ x: 0, y: 0, scale: 1 });

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function clampPortraitView(view, aspect = 1) {
  const scale = clamp(Number(view?.scale) || 1, 0.5, 3);
  const normalizedAspect = Number.isFinite(Number(aspect)) && Number(aspect) > 0
    ? Number(aspect) : 1;
  const mediaWidthFactor = Math.max(normalizedAspect, 1) * scale;
  const mediaHeightFactor = Math.max(1 / normalizedAspect, 1) * scale;
  const limitX = Math.max(0, (mediaWidthFactor - 1) * 50);
  const limitY = Math.max(0, (mediaHeightFactor - 1) * 50);
  return {
    scale,
    x: clamp(Number(view?.x) || 0, -limitX, limitX) || 0,
    y: clamp(Number(view?.y) || 0, -limitY, limitY) || 0,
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

export function readPortraitView(characterId, aspect = 1) {
  return clampPortraitView(readAll()[characterId] ?? DEFAULT_VIEW, aspect);
}

export function readPortraitViewRaw(characterId) {
  const stored = readAll()[characterId];
  return stored && typeof stored === "object"
    ? {
        x: Number(stored.x) || 0,
        y: Number(stored.y) || 0,
        scale: Number(stored.scale) || 1,
      }
    : { ...DEFAULT_VIEW };
}

export function writePortraitView(characterId, view, aspect = 1) {
  const clean = clampPortraitView(view, aspect);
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

export function applyPortraitView(element, view, mediaDims) {
  if (!element?.style) return;
  let width = Number(mediaDims?.width ?? mediaDims?.naturalWidth ?? mediaDims?.videoWidth);
  let height = Number(mediaDims?.height ?? mediaDims?.naturalHeight ?? mediaDims?.videoHeight);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    const media = element.querySelector?.(".ava-media");
    width = Number(media?.naturalWidth ?? media?.videoWidth);
    height = Number(media?.naturalHeight ?? media?.videoHeight);
  }
  const aspect = Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    ? width / height : 1;
  const clean = clampPortraitView(view, aspect);
  element.portraitView = {
    x: Number(view?.x) || 0,
    y: Number(view?.y) || 0,
    scale: Number(view?.scale) || 1,
  };
  element.style.setProperty("--ava-x", `${clean.x}%`);
  element.style.setProperty("--ava-y", `${clean.y}%`);
  element.style.setProperty("--ava-scale", String(clean.scale));
  const media = element.querySelector?.(".ava-media");
  if (media?.style) {
    media.style.borderRadius = "0";
    media.style.width = `${Math.max(aspect, 1) * clean.scale * 100}%`;
    media.style.height = `${Math.max(1 / aspect, 1) * clean.scale * 100}%`;
    media.style.left = `${50 + clean.x}%`;
    media.style.top = `${50 + clean.y}%`;
  }
  if (media && !media.dataset?.portraitViewBound) {
    if (media.dataset) media.dataset.portraitViewBound = "true";
    const reapply = () => applyPortraitView(element, element.portraitView);
    media.addEventListener?.("load", reapply);
    media.addEventListener?.("loadedmetadata", reapply);
  }
}
