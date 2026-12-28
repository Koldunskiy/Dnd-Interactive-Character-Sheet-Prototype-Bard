import { getState as getAppState } from "./state.js";
import { getAvatarMedia as getCurrentAvatarMedia, getMediaKind as getAvatarMediaKind } from "./portrait-avatar.js";
import { openPortraitEditor as openEditor } from "./portrait-editor.js";
import { readPortraitViewRaw } from "./portrait-view.js";
import { icon } from "./render/icons.js";

export function getState() {
  return getAppState();
}

export function getAvatarMedia() {
  return getCurrentAvatarMedia();
}

export function getMediaKind(media) {
  return getAvatarMediaKind(media);
}

export function openPortraitEditor(characterId, initial = "С") {
  openEditor(characterId, initial);
}

export function initialOf(state) {
  const name = String(state?.profile?.name ?? "").trim();
  return name ? name.charAt(0).toLocaleUpperCase("ru-RU") : "С";
}

export function buildMedia(media) {
  const kind = getMediaKind(media);
  if (kind === "video") {
    const video = document.createElement("video");
    video.className = "hero-portrait__media";
    video.muted = true;
    video.loop = true;
    video.autoplay = true;
    video.playsInline = true;
    video.setAttribute("aria-hidden", "true");
    video.src = String(media.src);
    video.play?.()?.catch?.(() => {});
    return video;
  }
  if (kind === "placeholder") return null;
  const image = document.createElement("img");
  image.className = "hero-portrait__media";
  image.alt = "";
  image.src = String(media.src);
  return image;
}

const HERO_FRAME_ASPECT = 3 / 4;
const CLASS_TAIL = /\s*\(.*\)\s*$/;

function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function percent(value) {
  return `${Number(value.toFixed(3))}%`;
}

export function clampHeroView(view, aspect = HERO_FRAME_ASPECT) {
  const ratio = Number.isFinite(Number(aspect)) && Number(aspect) > 0
    ? Number(aspect) : HERO_FRAME_ASPECT;
  const scale = clampNumber(Number(view?.scale) || 1, 1, 3);
  const widthFactor = Math.max(ratio / HERO_FRAME_ASPECT, 1) * scale;
  const heightFactor = Math.max(HERO_FRAME_ASPECT / ratio, 1) * scale;
  const limitX = Math.max(0, (widthFactor - 1) * 50);
  const limitY = Math.max(0, (heightFactor - 1) * 50);
  return {
    scale,
    x: clampNumber(Number(view?.x) || 0, -limitX, limitX) || 0,
    y: clampNumber(Number(view?.y) || 0, -limitY, limitY) || 0,
    widthPercent: Number((widthFactor * 100).toFixed(3)),
    heightPercent: Number((heightFactor * 100).toFixed(3)),
  };
}

export function applyHeroView(media, view, aspect = HERO_FRAME_ASPECT) {
  if (!media?.style) return null;
  const clean = clampHeroView(view, aspect);
  media.style.width = percent(clean.widthPercent);
  media.style.height = percent(clean.heightPercent);
  media.style.left = percent(50 + clean.x);
  media.style.top = percent(50 + clean.y);
  return clean;
}

function mediaAspect(media) {
  const width = Number(media?.naturalWidth || media?.videoWidth);
  const height = Number(media?.naturalHeight || media?.videoHeight);
  return width > 0 && height > 0 ? width / height : HERO_FRAME_ASPECT;
}

export function heroCaption(state) {
  const profile = state?.profile ?? {};
  const strip = (value) => String(value ?? "").replace(CLASS_TAIL, "").trim();
  const subclass = String(profile.subclass ?? "").trim();
  const level = Number(profile.level);
  return {
    name: String(profile.name ?? "").trim(),
    classLine: [strip(profile.className), subclass].filter(Boolean).join(" · "),
    originLine: [strip(profile.race), strip(profile.background)].filter(Boolean).join(" · "),
    level: Number.isFinite(level) && level > 0 ? `Уровень ${level}` : "",
  };
}

function buildCaption(caption) {
  if (!caption.name && !caption.classLine && !caption.originLine && !caption.level) return null;
  const box = document.createElement("div");
  box.className = "hero-portrait__caption";
  const add = (tag, className, text) => {
    if (!text) return;
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    box.append(node);
  };
  add("p", "hero-portrait__name", caption.name);
  add("p", "hero-portrait__line", caption.classLine);
  add("p", "hero-portrait__line", caption.originLine);
  add("span", "hero-portrait__level", caption.level);
  return box;
}

function buildPortraitBadge() {
  const badge = document.createElement("span");
  badge.className = "hero-portrait__badge";
  badge.setAttribute("aria-hidden", "true");
  badge.innerHTML = icon("cam", { size: "sm" });
  return badge;
}

function buildPlaceholderHint() {
  const hint = document.createElement("span");
  hint.className = "hero-portrait__hint";
  hint.setAttribute("aria-hidden", "true");
  hint.textContent = "Добавить портрет";
  return hint;
}

function buildPauseButton(video) {
  let paused = false;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "hero-portrait__tool hero-portrait__tool--pause";
  button.textContent = "Пауза";
  button.setAttribute("aria-label", "Поставить портрет на паузу");
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", () => {
    paused = !paused;
    if (paused) video.pause?.();
    else video.play?.()?.catch?.(() => {});
    button.textContent = paused ? "Играть" : "Пауза";
    button.setAttribute("aria-label", paused ? "Воспроизвести портрет" : "Поставить портрет на паузу");
    button.setAttribute("aria-pressed", paused ? "true" : "false");
  });
  return button;
}

const heroPortraitKeys = new WeakMap();

export function renderHeroPortrait(state) {
  if (typeof document === "undefined") return;
  const root = document.getElementById("heroPortrait");
  if (!root) return;

  const media = getAvatarMedia();
  const kind = getMediaKind(media);
  const src = media?.src ? String(media.src) : "";
  const characterId = state?.profile?.id ?? "";
  const view = readPortraitViewRaw(characterId);
  const caption = heroCaption(state);
  const renderKey = [
    characterId, kind, src, view.x, view.y, view.scale,
    caption.name, caption.classLine, caption.originLine, caption.level,
  ].join(":");
  root.dataset.mediaKind = kind;
  root.dataset.renderKey = renderKey;
  if (heroPortraitKeys.get(root) === renderKey) return;
  heroPortraitKeys.set(root, renderKey);

  const openEditorForState = () => openPortraitEditor(characterId, initialOf(state));

  const frameLabel = kind === "placeholder" ? "Добавить портрет" : "Изменить портрет";
  const frame = document.createElement("button");
  frame.type = "button";
  frame.className = "hero-portrait__frame";
  frame.setAttribute("aria-label", frameLabel);
  frame.setAttribute("title", frameLabel);
  frame.addEventListener("click", openEditorForState);

  const built = buildMedia(media);
  if (built) {
    frame.append(built);
    const reapply = () => applyHeroView(built, view, mediaAspect(built));
    reapply();
    built.addEventListener?.("load", reapply);
    built.addEventListener?.("loadedmetadata", reapply);
  } else {
    const placeholder = document.createElement("span");
    placeholder.className = "hero-portrait__placeholder";
    placeholder.textContent = initialOf(state);
    placeholder.setAttribute("aria-hidden", "true");
    frame.append(placeholder);
  }

  if (!built) frame.append(buildPlaceholderHint());
  frame.append(buildPortraitBadge());

  const children = [frame];
  const captionBox = buildCaption(caption);
  if (captionBox) children.push(captionBox);
  if (kind === "video" && built) children.push(buildPauseButton(built));
  root.replaceChildren(...children);
}

let heroPortraitBound = false;

export function bindHeroPortrait() {
  if (typeof document === "undefined" || heroPortraitBound) return;
  heroPortraitBound = true;
  document.addEventListener?.("sara:portrait-changed", () => {
    renderHeroPortrait(getState());
  });
}
