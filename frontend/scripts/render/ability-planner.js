import { ABILITY_ORDER, abilityCost, getPointBuySummary } from "../rules/point-buy.js";

const LABELS = {
  strength: "Сила",
  dexterity: "Ловкость",
  constitution: "Телосложение",
  intelligence: "Интеллект",
  wisdom: "Мудрость",
  charisma: "Харизма",
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function renderAbilityPlanner({ abilities, level, minScore = 8, maxScore = 30 }) {
  const summary = getPointBuySummary(abilities, level);
  const status = summary.over
    ? `Превышение на ${Math.abs(summary.remaining)}`
    : `Осталось ${summary.remaining}`;
  const rows = ABILITY_ORDER.map((id) => {
    const score = Number(abilities?.[id] ?? 0);
    const label = LABELS[id];
    return `
      <div class="ability-planner__row" data-ability-planner="${id}">
        <span class="ability-planner__name">${escapeHtml(label)}</span>
        <strong class="ability-planner__value">${escapeHtml(score)}</strong>
        <span class="ability-planner__cost">${escapeHtml(abilityCost(score))} оч.</span>
        <button type="button" class="ability-adjust-btn" data-action="ability-adjust" data-ability-id="${id}" data-delta="-1" aria-label="Уменьшить исходное значение: ${escapeHtml(label)}"${score <= minScore ? " disabled" : ""}>−</button>
        <button type="button" class="ability-adjust-btn" data-action="ability-adjust" data-ability-id="${id}" data-delta="1" aria-label="Увеличить исходное значение: ${escapeHtml(label)}"${score >= maxScore ? " disabled" : ""}>+</button>
      </div>`;
  }).join("");
  return `
    <section class="panel-section ability-planner" data-sara-key="ability-planner">
      <h2>Распределение характеристик</h2>
      <p class="ability-planner__budget${summary.over ? " ability-planner__budget--over" : ""}">Потрачено ${summary.spent} из ${summary.budget} очков · ${status}</p>
      <p class="ability-planner__hint">Подсчёт мягкий: превышение ничего не блокирует. Меняются исходные значения без бонусов предметов.</p>
      <div class="ability-planner__rows">${rows}
      </div>
      <button type="button" class="btn btn--utility ability-planner__reset" data-action="abilities-reset">Сбросить к исходным</button>
    </section>`;
}
