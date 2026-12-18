import { hasCapability, usesSheetShell } from "../characters.js";
import { escapeHtml } from "./shared/spell-card.js";

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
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

function renderResource(resourceId, label, resource = {}) {
  const max = Math.max(0, Number(resource.max ?? 0));
  const current = clamp(Number(resource.current ?? 0), 0, max);
  const refresh = resource.refresh ?? "Долгий отдых";
  return `<article class="artificer-resource" data-artificer-resource-card="${escapeHtml(resourceId)}">
    <h3>${escapeHtml(label)}</h3>
    <div class="artificer-resource__controls" role="group" aria-label="${escapeHtml(label)}">
      <button type="button" class="btn btn--utility" data-artificer-resource="${escapeHtml(resourceId)}" data-artificer-delta="-1" aria-label="Уменьшить: ${escapeHtml(label)}" style="min-width:44px;min-height:44px;font-size:12px">−</button>
      <strong aria-live="polite">${current} / ${max}</strong>
      <button type="button" class="btn btn--utility" data-artificer-resource="${escapeHtml(resourceId)}" data-artificer-delta="1" aria-label="Увеличить: ${escapeHtml(label)}" style="min-width:44px;min-height:44px;font-size:12px">+</button>
    </div>
    <p>${escapeHtml(refresh)}</p>
  </article>`;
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
  const resources = character.combat?.artificerResources ?? {};
  return `<section class="artificer-infusions" aria-label="Инфузии и ресурсы">
    <div class="artificer-infusions__summary">
      <article class="artificer-infusions__tile"><span>Предметов</span><strong>${counts.infused} из ${counts.infusedLimit}</strong></article>
      <article class="artificer-infusions__tile"><span>Настроек</span><strong>${counts.attuned} из ${counts.attunedLimit}</strong></article>
    </div>
    <div class="artificer-infusions__list">${cards}</div>
    <section class="artificer-infusions__resources" aria-label="Ресурсы изобретателя">
      ${renderResource("flashOfGenius", "Проблеск гения", resources.flashOfGenius)}
      ${renderResource("defensiveField", "Защитное поле", resources.defensiveField)}
      ${renderResource("spellStoringItem", "Предмет, хранящий заклинание", resources.spellStoringItem)}
    </section>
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
