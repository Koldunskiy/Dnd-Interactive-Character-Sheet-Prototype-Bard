import { setHeroSectionOpen, togglePin } from "./hero-sections.js";

let heroActionsBound = false;

function currentCharacterId() {
  return document.querySelector(".page")?.dataset.characterId ?? "";
}

export function bindHeroActions(doc = typeof document === "undefined" ? null : document) {
  if (heroActionsBound || typeof doc?.addEventListener !== "function") return;
  heroActionsBound = true;
  doc.addEventListener("toggle", (event) => {
    const details = event.target;
    const key = details?.dataset?.heroSection;
    if (!key || details.tagName !== "DETAILS") return;
    const characterId = currentCharacterId();
    if (characterId) setHeroSectionOpen(characterId, key, Boolean(details.open));
  }, true);
  doc.addEventListener("click", (event) => {
    const button = event.target?.closest?.("[data-hero-pin]");
    if (!button) return;
    const characterId = currentCharacterId();
    if (!characterId) return;
    const picker = button.closest?.("[data-hero-default-pins]");
    const defaults = String(picker?.dataset?.heroDefaultPins ?? "").split(",").filter(Boolean);
    togglePin(characterId, defaults, button.dataset.heroPin);
    doc.dispatchEvent?.(new CustomEvent("sara:hero-pins-changed"));
  });
}
