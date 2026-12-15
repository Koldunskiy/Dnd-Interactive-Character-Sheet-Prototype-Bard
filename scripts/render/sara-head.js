import { icon } from "./icons.js";
import { getSaraProfileTags } from "./render-profile.js";
import { applyAvatarMedia } from "../portrait-avatar.js";
import { openPortraitEditor } from "../portrait-editor.js";
import { applyPortraitView, readPortraitViewRaw } from "../portrait-view.js";

let compactBound = false;

function syncHeadHeight(topbar) {
  document.documentElement.style.setProperty("--sx-head-h", `${topbar.offsetHeight}px`);
}

function bindCompactHeader() {
  if (compactBound || typeof window === "undefined") return;
  compactBound = true;
  let compact = false;
  const update = () => {
    const topbar = document.querySelector(".topbar");
    if (!topbar) return;
    const y = window.scrollY ?? 0;
    if (!compact && y > 60) compact = true;
    else if (compact && y < 20) compact = false;
    topbar.toggleAttribute("data-compact", compact);
  };
  window.addEventListener("scroll", update, { passive: true });
  const topbar = document.querySelector(".topbar");
  if (topbar && typeof ResizeObserver === "function") {
    new ResizeObserver(() => syncHeadHeight(topbar)).observe(topbar);
  }
  update();
}

export function renderSaraHead(state) {
  const brand = globalThis.document?.querySelector?.(".topbar .brand");
  if (!brand) return;
  const topbar = brand.closest(".topbar");
  if (state.profile?.id !== "sara-velaris") {
    topbar.querySelectorAll("[data-sara-head]").forEach((node) => node.remove());
    topbar.removeAttribute("data-compact");
    document.documentElement.style.removeProperty("--sx-head-h");
    return;
  }
  const characterId = state.profile.id;
  const name = state.profile?.name ?? "Безымянный персонаж";
  const heading = brand.querySelector("#heroName");
  let gear = brand.querySelector("[data-sara-service-gear]");
  if (!gear) {
    gear = document.createElement("button");
    gear.type = "button";
    gear.className = "sara-head__gear";
    gear.dataset.saraHead = "";
    gear.dataset.saraServiceGear = "";
    gear.setAttribute("aria-label", "Сервисное меню");
    gear.textContent = "⚙";
    gear.addEventListener("click", () => {
      const menu = document.querySelector(".service-menu");
      if (!menu) return;
      menu.open = true;
      menu.querySelector("summary")?.focus();
    });
    brand.append(gear);
  }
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
  syncHeadHeight(topbar);
}
