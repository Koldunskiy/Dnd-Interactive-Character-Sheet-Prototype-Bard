import { hasCapability, usesSheetShell } from "../characters.js";
import { escapeHtml } from "./shared/spell-card.js";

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
  const cards = infusions.map((infusion) => `<article class="artificer-infusion" data-infusion-id="${escapeHtml(infusion.id)}">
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
