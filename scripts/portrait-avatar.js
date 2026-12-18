import { applyPortraitView } from "./portrait-view.js";

let currentDisplayedMedia = null;

export function resolvePortraitSource(profile, storedMedia = null) {
  if (storedMedia?.src) return storedMedia;
  if (profile?.id === "aurelia") return profile.media ?? null;
  return null;
}

export function getMediaKind(media) {
  if (!media?.src) return "placeholder";
  if (media.type) return media.type;
  const source = String(media.src).toLowerCase();
  return source.endsWith(".mp4") || source.endsWith(".webm") ? "video" :
    source.endsWith(".gif") ? "gif" : "image";
}

export function setAvatarMedia(media) {
  currentDisplayedMedia = media ?? null;
}

export function applyAvatarMedia(root = document) {
  const avatar = root?.querySelector?.(".ava[data-portrait-pick]");
  if (!avatar) return;
  const kind = getMediaKind(currentDisplayedMedia);
  const existing = avatar.querySelector(".ava-media");
  const initial = avatar.querySelector(".ava-initial");
  if (kind === "placeholder") {
    existing?.remove();
    avatar.classList.remove("has-media");
    if (initial) initial.hidden = false;
    return;
  }
  const src = String(currentDisplayedMedia.src);
  if (existing?.dataset.src === src) return;
  existing?.remove();
  const element = document.createElement(kind === "video" ? "video" : "img");
  element.className = "ava-media";
  element.dataset.src = src;
  if (kind === "video") {
    element.muted = true;
    element.loop = true;
    element.autoplay = true;
    element.playsInline = true;
    element.setAttribute("aria-hidden", "true");
    element.src = src;
    element.play?.()?.catch?.(() => {});
  } else {
    element.alt = "";
    element.src = src;
  }
  let frame = avatar.querySelector(".ava-portrait-frame");
  if (!frame && avatar.matches(".sara-tab-heading .ava")) {
    frame = document.createElement("span");
    frame.className = "ava-portrait-frame";
    avatar.prepend(frame);
  }
  if (frame) frame.prepend(element);
  else avatar.prepend(element);
  avatar.classList.add("has-media");
  if (initial) initial.hidden = true;
  element.style.borderRadius = "0";
  applyPortraitView(avatar, avatar.portraitView ?? { x: 0, y: 0, scale: 1 });
}
