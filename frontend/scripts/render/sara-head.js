import { icon } from "./icons.js";
import { getSaraProfileTags } from "./render-profile.js";
import { applyAvatarMedia } from "../portrait-avatar.js";
import { openPortraitEditor } from "../portrait-editor.js";
import { applyPortraitView, readPortraitViewRaw } from "../portrait-view.js";
import { usesSheetShell } from "../characters.js";
import { isSaraUxV12 } from "./shared/sara-ux-flag.js";
import { bindMasthead } from "../ui/masthead.js";

let compactBound = false;
let headSettling = false;
let headSettleTimer = 0;
const HEAD_SETTLE_MS = 400;
let compactProbeKey = "";

export function compactThreshold(range) {
  const value = Number(range);
  if (!Number.isFinite(value) || value < 48) return Number.POSITIVE_INFINITY;
  return Math.max(24, Math.min(140, Math.floor(value / 2)));
}

export function nextCompactState(current, y, onAt = 140) {
  const scrollY = Number(y);
  if (!Number.isFinite(scrollY)) return Boolean(current);
  if (scrollY >= onAt) return true;
  if (scrollY <= 15) return false;
  return Boolean(current);
}

export function ensureSaraHeadAvatar(brand, characterId, name) {
  let avatar = brand.querySelector(".sara-head__ava");
  if (!avatar) {
    avatar = document.createElement("button");
    avatar.type = "button";
    avatar.className = "ava sara-head__ava";
    avatar.dataset.portraitPick = "";
    avatar.dataset.saraHead = "";
    avatar.setAttribute("aria-label", "Портрет: изменить");
    avatar.innerHTML = `<span class="ava-portrait-frame"><span class="ava-initial"></span><span class="ava-media-slot"></span></span><span class="cam">${icon("cam", { size: "sm" })}</span>`;
    avatar.addEventListener("click", () => openPortraitEditor(characterId, avatar.querySelector(".ava-initial")?.textContent ?? "С"));
    brand.prepend(avatar);
  }
  const initial = avatar.querySelector(".ava-initial");
  if (initial) initial.textContent = name.trim().charAt(0).toLocaleUpperCase("ru-RU");
  return avatar;
}

function syncHeadHeight(topbar) {
  document.documentElement.style.setProperty("--sx-head-h", `${topbar.offsetHeight}px`);
  if (topbar.hasAttribute("data-compact")) {
    document.documentElement.style.setProperty("--sx-head-compact", `${topbar.offsetHeight}px`);
  }
}

function measureCompactHeight(topbar) {
  const host = topbar.parentElement;
  if (!host || typeof topbar.cloneNode !== "function") return 0;
  const probe = topbar.cloneNode(true);
  probe.setAttribute("data-compact", "");
  probe.setAttribute("aria-hidden", "true");
  probe.setAttribute("inert", "");
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  probe.querySelectorAll("img, video, canvas, picture, audio").forEach((node) => node.remove());
  host.append(probe);
  const height = probe.offsetHeight;
  probe.remove();
  return height;
}

function syncHeadFootprint(topbar) {
  if (headSettling || topbar.hasAttribute("data-compact")) return;
  const height = topbar.offsetHeight;
  if (!(height > 0)) return;
  const margin = Number.parseFloat(window.getComputedStyle(topbar).marginBottom) || 0;
  const key = `${window.innerWidth}x${height}:${topbar.closest(".page")?.dataset.characterId ?? ""}`;
  const compactHeight = key === compactProbeKey ? 0 : measureCompactHeight(topbar);
  if (compactHeight > 0) compactProbeKey = key;
  const root = document.documentElement;
  root.style.setProperty("--sx-head-full", `${Math.ceil(height + margin)}px`);
  if (compactHeight > 0) root.style.setProperty("--sx-head-compact", `${compactHeight}px`);
}

function bindCompactHeader() {
  if (compactBound || typeof window === "undefined") return;
  compactBound = true;
  let compact = false;
  const update = () => {
    const topbar = document.querySelector(".topbar");
    if (!topbar) return;
    const position = window.getComputedStyle(topbar).position;
    if (position !== "sticky" && position !== "fixed") {
      compact = false;
      topbar.removeAttribute("data-compact");
      document.body.removeAttribute("data-head-compact");
      return;
    }
    const y = window.scrollY ?? 0;
    const next = nextCompactState(compact, y, compactThreshold(document.documentElement.scrollHeight - window.innerHeight));
    if (next === compact) return;
    document.body.toggleAttribute("data-head-compact", next);
    compact = next;
    topbar.toggleAttribute("data-compact", compact);
    headSettling = true;
    window.clearTimeout(headSettleTimer);
    headSettleTimer = window.setTimeout(() => {
      headSettling = false;
      syncHeadHeight(topbar);
      syncHeadFootprint(topbar);
    }, HEAD_SETTLE_MS);
  };
  window.addEventListener("scroll", update, { passive: true });
  const topbar = document.querySelector(".topbar");
  if (topbar && typeof ResizeObserver === "function") {
    new ResizeObserver(() => {
      if (headSettling) return;
      syncHeadHeight(topbar);
      syncHeadFootprint(topbar);
    }).observe(topbar);
  }
  update();
}

export function renderSaraHead(state) {
  const brand = globalThis.document?.querySelector?.(".topbar .brand");
  if (!brand) return;
  const topbar = brand.closest(".topbar");
  const sheetShell = usesSheetShell(state.profile?.id, "sheet") ||
    isSaraUxV12();
  if (!sheetShell) {
    topbar.querySelectorAll("[data-sara-head]").forEach((node) => node.remove());
    topbar.removeAttribute("data-compact");
    document.documentElement.style.removeProperty("--sx-head-h");
    document.documentElement.style.removeProperty("--sx-head-compact");
    document.body.removeAttribute("data-head-compact");
    compactProbeKey = "";
    return;
  }
  const characterId = state.profile.id;
  const name = state.profile?.name ?? "Безымянный персонаж";
  const heading = brand.querySelector("#heroName");
  const avatar = ensureSaraHeadAvatar(brand, characterId, name);
  let tags = brand.querySelector(".sara-head__tags");
  if (!tags && heading) {
    tags = document.createElement("div");
    tags.className = "sara-head__tags";
    tags.dataset.saraHead = "";
    heading.after(tags);
  }
  if (tags) {
    tags.replaceChildren(...getSaraProfileTags(state.profile).map((text) => {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = text;
      return tag;
    }));
  }
  applyAvatarMedia(topbar);
  applyPortraitView(avatar, readPortraitViewRaw(characterId));
  bindCompactHeader();
  bindMasthead(topbar);
  syncHeadHeight(topbar);
  syncHeadFootprint(topbar);
}
