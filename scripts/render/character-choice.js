import { getCharacterDescriptor } from "../characters.js";
import { loadCharacterState } from "../storage.js";
import { loadPortrait, savePortrait } from "../portrait-store.js";
import { readPortraitViewRaw } from "../portrait-view.js";
import { getMediaKind } from "../portrait-avatar.js";
import { applyHeroView } from "../hero-portrait.js";

const UPLOAD_ACCEPT = "image/*,video/mp4,video/webm";
const FRAME_ASPECT = 3 / 4;
const objectUrls = new Map();

function releaseObjectUrl(characterId) {
  const url = objectUrls.get(characterId);
  objectUrls.delete(characterId);
  if (url && typeof URL !== "undefined") URL.revokeObjectURL?.(url);
}

function prefersReducedMotion() {
  try {
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
  } catch {
    return false;
  }
}

function fileKind(file) {
  const name = String(file?.name ?? "").toLowerCase();
  const type = String(file?.type ?? "").toLowerCase();
  if (type.startsWith("video/") || name.endsWith(".mp4") || name.endsWith(".webm")) return "video";
  if (type === "image/gif" || name.endsWith(".gif")) return "gif";
  if (type.startsWith("image/")) return "image";
  return "";
}

function mediaAspect(node) {
  const width = Number(node?.naturalWidth || node?.videoWidth);
  const height = Number(node?.naturalHeight || node?.videoHeight);
  return width > 0 && height > 0 ? width / height : FRAME_ASPECT;
}

function readView(characterId) {
  try {
    return readPortraitViewRaw(characterId);
  } catch {
    return { x: 0, y: 0, scale: 1 };
  }
}

function defaultMediaOf(characterId) {
  try {
    return getCharacterDescriptor(characterId)?.defaults?.profile?.media ?? null;
  } catch {
    return null;
  }
}

function savedLevelOf(characterId) {
  try {
    const descriptor = getCharacterDescriptor(characterId);
    if (!descriptor) return null;
    const saved = loadCharacterState(descriptor)?.state?.profile?.level;
    if (Number.isInteger(saved)) return saved;
    const fallback = Number(descriptor.defaults?.profile?.level);
    return Number.isInteger(fallback) ? fallback : null;
  } catch {
    return null;
  }
}

function buildMediaNode(media, view, still) {
  const kind = getMediaKind(media);
  if (kind === "placeholder") return null;
  let node;
  if (kind === "video") {
    node = document.createElement("video");
    node.muted = true;
    node.loop = true;
    node.playsInline = true;
    node.autoplay = !still;
    node.preload = "metadata";
    if (media.poster) node.poster = String(media.poster);
    node.src = String(media.src);
    if (!still) node.play?.()?.catch?.(() => {});
  } else {
    node = document.createElement("img");
    node.alt = "";
    node.src = String(media.src);
  }
  node.className = "choice-art__media";
  node.setAttribute("aria-hidden", "true");
  const reapply = () => applyHeroView(node, view, mediaAspect(node));
  reapply();
  node.addEventListener("load", reapply);
  node.addEventListener("loadedmetadata", reapply);
  return node;
}

export function renderCharacterChoice(choice, options = {}) {
  const id = String(choice.id);
  const load = options.loadPortrait ?? loadPortrait;
  const save = options.savePortrait ?? savePortrait;
  const createUrl = options.createObjectUrl ?? ((blob) => URL.createObjectURL(blob));
  const still = typeof options.reducedMotion === "boolean" ? options.reducedMotion : prefersReducedMotion();
  const level = options.level !== undefined ? options.level : savedLevelOf(id);

  const card = document.createElement("div");
  card.className = "character-picker__card";
  card.dataset.hero = id;
  card.dataset.portraitSource = "none";

  const open = document.createElement("button");
  open.type = "button";
  open.className = "character-picker__button";
  open.dataset.hero = id;

  const art = document.createElement("span");
  art.className = "choice-art";
  art.setAttribute("aria-hidden", "true");

  const paint = (media, source) => {
    const node = buildMediaNode(media, readView(id), still);
    if (node) {
      art.replaceChildren(node);
    } else {
      const initial = document.createElement("span");
      initial.className = "choice-art__initial";
      initial.textContent = String(choice.title ?? "").trim().charAt(0).toLocaleUpperCase("ru-RU") || "?";
      art.replaceChildren(initial);
    }
    card.dataset.portraitSource = node ? source : "none";
  };

  const name = document.createElement("strong");
  name.textContent = choice.title;
  const subtitle = document.createElement("span");
  subtitle.className = "choice-subtitle";
  subtitle.textContent = choice.subtitle;
  const parts = [art, name, subtitle];
  if (Number.isFinite(Number(level)) && Number(level) > 0) {
    const badge = document.createElement("span");
    badge.className = "choice-level";
    badge.textContent = `Ур. ${Number(level)}`;
    parts.push(badge);
  }
  const action = document.createElement("span");
  action.className = "choice-open";
  action.textContent = "Открыть лист";
  parts.push(action);
  open.append(...parts);
  open.addEventListener("click", () => options.onOpen?.(id));

  const upload = document.createElement("button");
  upload.type = "button";
  upload.className = "choice-upload";
  upload.textContent = "Фото";
  upload.setAttribute("aria-label", `Загрузить портрет: ${choice.title}`);
  const input = document.createElement("input");
  input.type = "file";
  input.className = "choice-upload-input";
  input.accept = UPLOAD_ACCEPT;
  input.hidden = true;
  const note = document.createElement("p");
  note.className = "choice-note";
  note.setAttribute("role", "status");
  note.hidden = true;

  const say = (text) => {
    note.textContent = text;
    note.hidden = !text;
  };

  const showStored = () => Promise.resolve(load(id)).then((record) => {
    if (!record?.blob || card.isConnected === false) return;
    releaseObjectUrl(id);
    const url = createUrl(record.blob);
    objectUrls.set(id, url);
    paint({ type: fileKind(record) || "image", src: url }, "stored");
  }).catch(() => {});

  upload.addEventListener("click", () => input.click?.());
  input.addEventListener("change", (event) => {
    const target = event.currentTarget ?? input;
    const file = target.files?.[0];
    if (!file) return;
    if (!fileKind(file)) {
      say("Подходят изображения, GIF, MP4 и WebM.");
      target.value = "";
      return;
    }
    Promise.resolve(save(id, file)).then((result) => {
      if (result?.ok === false) {
        say(result.reason === "too-large" ? "Файл больше 12 МБ." : "Не удалось сохранить портрет.");
        return;
      }
      say("");
      options.onPortraitSaved?.(id);
      return showStored();
    }).catch(() => say("Не удалось сохранить портрет."));
    target.value = "";
  });

  card.append(open, upload, input, note);

  const fallbackMedia = defaultMediaOf(id);
  paint(fallbackMedia, "default");
  showStored();
  return card;
}
