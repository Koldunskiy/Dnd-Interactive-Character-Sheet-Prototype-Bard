import { getCharacterDescriptor } from "../characters.js";
import { getManifestDescriptor } from "../character-registry.js";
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

function defaultMediaOf(characterId, choice) {
  try {
    const descriptor = getCharacterDescriptor(characterId);
    if (descriptor) return descriptor.defaults?.profile?.media ?? null;
    return choice?.media ?? null;
  } catch {
    return null;
  }
}

function savedLevelOf(characterId, choice) {
  try {
    const descriptor = getCharacterDescriptor(characterId) ?? getManifestDescriptor(characterId);
    if (!descriptor) return null;
    const saved = loadCharacterState(descriptor)?.state?.profile?.level;
    if (Number.isInteger(saved)) return saved;
    const fallback = Number(descriptor.defaults?.profile?.level ?? choice?.level);
    return Number.isInteger(fallback) ? fallback : null;
  } catch {
    return null;
  }
}

const CORNER = `<svg viewBox="0 0 44 44" fill="none" stroke="currentColor"><path d="M1 43V1h42M1 28l7-7v-7l6-6h7l7-7M1 19 19 1M9 1 1 9"/><path d="m16 13 3 3-3 3-3-3z" fill="currentColor"/></svg>`;

const EMBLEMS = new Map([
  ["bard", `<path d="M11 31h14M13 28h10M9 10h18m-14 0v13m5-13v15m5-15v13"/>
    <path d="M18 27C8 27 3 19 6 13 9 7 7 5 5 4c6-1 8 6 4 12-2 4 2 9 9 9s11-5 9-9c-4-6-2-13 4-12-2 1-4 3-1 9 3 6-2 14-12 14Z"/>
    <path fill="currentColor" d="m18 2 2 3-2 3-2-3z"/>`],
  ["monk", `<path d="M18 27Q6 16 18 2q12 14 0 25zM13 13Q9 9 5 8q0 15 13 19 13-4 13-19-4 1-8 5"/>
    <path d="M18 27Q6 30 1 16l5 2m12 9q12 3 17-11l-5 2M8 31q7 1 10-4 3 5 10 4M18 17v9"/>`],
  ["artificer", `<path d="m15 6 1-4h4l1 4 3 1 4-2 3 3-2 4 1 3 4 1v4l-4 1-1 3 2 4-3 3-4-2-3 1-1 4h-4l-1-4-3-1-4 2-3-3 2-4-1-3-4-1v-4l4-1 1-3-2-4 3-3 4 2Z"/>
    <circle cx="18" cy="18" r="8"/><path d="m18 13 3 5-3 5-3-5Z"/>`],
]);
const EMBLEM_CLASS_BY_ID = new Map([
  ["aurelia", "bard"],
  ["sara-velaris", "monk"],
  ["edvin-kholt", "artificer"],
]);
const EMBLEM_FALLBACK = `<path d="M18 2q1 15 16 16-15 1-16 16Q17 19 2 18 17 17 18 2Z"/>`;

export function choiceEmblem(characterId, classModule = null) {
  const key = EMBLEM_CLASS_BY_ID.get(String(characterId)) ?? classModule;
  const body = EMBLEMS.get(String(key)) ?? EMBLEM_FALLBACK;
  return `<svg viewBox="0 0 36 36" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" fill="none">${body}</svg>`;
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
  const level = options.level !== undefined ? options.level : savedLevelOf(id, choice);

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

  const frame = document.createElement("span");
  frame.className = "choice-frame";
  frame.setAttribute("aria-hidden", "true");
  frame.innerHTML = CORNER.repeat(4);

  const emblem = document.createElement("span");
  emblem.className = "choice-emblem";
  emblem.setAttribute("aria-hidden", "true");
  emblem.innerHTML = choiceEmblem(id, choice.classModule ?? null);

  const parts = [frame, art, emblem, name, subtitle];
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

  const fallbackMedia = defaultMediaOf(id, choice);
  paint(fallbackMedia, "default");
  showStored();
  return card;
}
