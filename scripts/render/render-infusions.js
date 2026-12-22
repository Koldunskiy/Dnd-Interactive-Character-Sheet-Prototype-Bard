import { hasCapability, usesSheetShell } from "../characters.js";
import { escapeHtml } from "./shared/spell-card.js";

const infusionEmblems = new Map([
  ["shield-enhanced-defense", "M16 3 28 7v7q0 10-12 15Q4 24 4 14V7ZM16 7l8 3v4q0 7-8 11-8-4-8-11v-4ZM16 7v18M8 14h16"],
  ["chest-enhanced-defense", "M4 5l7-2q5 9 10 0l7 2q-6 7 0 11l-4 10-8 3-8-3-4-10Q10 12 4 5ZM8 10l8 5 8-5M8 19l8 4 8-4M16 15v14"],
  ["boots-winding-path", "M5 3h16l-3 15 9 5v5H5l2-11ZM6 8h14M7 16h11M6 24h21M11 8l5 8m1-8-6 8"],
  ["helm-awareness", "M4 16q0-12 12-13 12 1 12 13l-2 10-7 3v-8l5-3v-3l-8 3-8-3v3l5 3v8l-7-3ZM16 3v15M4 12l12-3 12 3"],
  ["gauntlets-enhanced-weapon", "M8 20 3 12l2-2 6 5-2-9 3-1 2 7V3h3l1 9 2-8 3 1-1 9 3-6 3 2-5 10 1 8H8ZM8 20h15M10 24h12"],
]);

function infusionEmblem(id) {
  const path = infusionEmblems.get(id) ?? "M16 3 29 16 16 29 3 16ZM16 3v26M3 16h26";
  return `<svg class="infusion-emblem" aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}

function getInfusionCounts(character) {
  const infusions = Array.isArray(character?.artificer?.infusions)
    ? character.artificer.infusions
    : [];
  const attuned = (character?.inventory?.items ?? []).filter((item) =>
    item?.equipped && item?.attuned).length;
  return {
    infused: infusions.filter((infusion) => infusion?.status === "Активна").length,
    infusedLimit: Number(character?.artificer?.infusedItemLimit ?? 0),
    attuned,
    attunedLimit: Number(character?.artificer?.attunementLimit ?? 0),
  };
}

export function renderInfusionsPanel(character) {
  if (!usesSheetShell(character?.profile?.id, "sheet") ||
      !hasCapability(character?.profile?.id, "infusions")) return "";
  const counts = getInfusionCounts(character);
  const infusions = Array.isArray(character.artificer?.infusions)
    ? character.artificer.infusions
    : [];
  const cards = infusions.map((infusion) => `<article class="artificer-infusion" data-infusion-id="${escapeHtml(infusion.id)}"${infusion.needsConfirmation ? " data-needs-confirmation" : ""}>
    ${infusionEmblem(infusion.id)}
    <h3>${escapeHtml(infusion.item ?? "Предмет")}</h3>
    <p><strong>Инфузия:</strong> ${escapeHtml(infusion.name ?? "—")}</p>
    <p><strong>Настройка:</strong> ${infusion.attunement ? "Да" : "Нет"}</p>
    <p><strong>Статус:</strong> ${escapeHtml(infusion.status ?? "—")}${infusion.needsConfirmation ? " · Требует подтверждения" : ""}</p>
  </article>`).join("");
  return `<section class="artificer-infusions" aria-label="Инфузии и ресурсы">
    <div class="artificer-infusions__summary">
      <article class="artificer-infusions__tile"><span>Предметов</span><strong>${counts.infused} из ${counts.infusedLimit}</strong></article>
      <article class="artificer-infusions__tile"><span>Настроек</span><strong>${counts.attuned} из ${counts.attunedLimit}</strong></article>
    </div>
    <div class="artificer-infusions__list">${cards}</div>
  </section>`;
}

export function renderArmorClassBreakdown(character, derived) {
  if (!usesSheetShell(character?.profile?.id, "sheet") ||
      !hasCapability(character?.profile?.id, "infusions")) return "";
  const sources = Array.isArray(derived?.acSources) ? derived.acSources : [];
  return `<section class="artificer-ac-breakdown" aria-label="Источники класса доспеха">
    <h2>Класс доспеха: ${escapeHtml(derived?.armorClass ?? "—")}</h2>
    <ul>${sources.map((source) => `<li data-ac-model="${escapeHtml(source.model ?? "")}"><span>${escapeHtml(source.name ?? "Источник")}</span><strong>${source.value >= 0 ? "+" : ""}${escapeHtml(source.value ?? 0)}</strong></li>`).join("")}</ul>
  </section>`;
}
