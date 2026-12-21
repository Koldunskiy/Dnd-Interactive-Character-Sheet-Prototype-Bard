import { getState as getAppState } from "./state.js";
import { getAvatarMedia as getCurrentAvatarMedia, getMediaKind as getAvatarMediaKind } from "./portrait-avatar.js";
import { openPortraitEditor as openEditor } from "./portrait-editor.js";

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

const heroPortraitKeys = new WeakMap();

export function renderHeroPortrait(state) {
  if (typeof document === "undefined") return;
  const root = document.getElementById("heroPortrait");
  if (!root) return;

  const media = getAvatarMedia();
  const kind = getMediaKind(media);
  const src = media?.src ? String(media.src) : "";
  const characterId = state?.profile?.id ?? "";
  const renderKey = `${characterId}:${kind}:${src}`;
  root.dataset.mediaKind = kind;
  root.dataset.renderKey = renderKey;
  if (heroPortraitKeys.get(root) === renderKey) return;
  heroPortraitKeys.set(root, renderKey);

  const frame = document.createElement("button");
  frame.type = "button";
  frame.className = "hero-portrait__frame";
  frame.setAttribute("aria-label", "Портрет: изменить");
  frame.addEventListener("click", () => openPortraitEditor(characterId, initialOf(state)));

  const built = buildMedia(media);
  if (built) {
    frame.append(built);
  } else {
    const placeholder = document.createElement("span");
    placeholder.className = "hero-portrait__placeholder";
    placeholder.textContent = initialOf(state);
    placeholder.setAttribute("aria-hidden", "true");
    frame.append(placeholder);
  }
  root.replaceChildren(frame);
}

let heroPortraitBound = false;

export function bindHeroPortrait() {
  if (typeof document === "undefined" || heroPortraitBound) return;
  heroPortraitBound = true;
  document.addEventListener?.("sara:portrait-changed", () => {
    renderHeroPortrait(getState());
  });
}
