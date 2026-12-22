const emblems = new Map([
  ["aurelia", `<path d="M11 31h14M13 28h10M9 10h18m-14 0v13m5-13v15m5-15v13"/>
    <path d="M18 27C8 27 3 19 6 13 9 7 7 5 5 4c6-1 8 6 4 12-2 4 2 9 9 9s11-5 9-9c-4-6-2-13 4-12-2 1-4 3-1 9 3 6-2 14-12 14Z"/>
    <path fill="currentColor" d="m18 2 2 3-2 3-2-3z"/>`],
  ["sara-velaris", `<path d="M18 27Q6 16 18 2q12 14 0 25zM13 13Q9 9 5 8q0 15 13 19 13-4 13-19-4 1-8 5"/>
    <path d="M18 27Q6 30 1 16l5 2m12 9q12 3 17-11l-5 2M8 31q7 1 10-4 3 5 10 4M18 17v9"/>`],
  ["edvin-kholt", `<path d="m15 6 1-4h4l1 4 3 1 4-2 3 3-2 4 1 3 4 1v4l-4 1-1 3 2 4-3 3-4-2-3 1-1 4h-4l-1-4-3-1-4 2-3-3 2-4-1-3-4-1v-4l4-1 1-3-2-4 3-3 4 2Z"/>
    <circle cx="18" cy="18" r="8"/><path d="m18 13 3 5-3 5-3-5Z"/>`],
]);

const corner = `<svg viewBox="0 0 44 44" fill="none" stroke="currentColor">
  <path d="M1 43V1h42M1 28l7-7v-7l6-6h7l7-7M1 19 19 1M9 1 1 9"/>
  <path d="m16 13 3 3-3 3-3-3z" fill="currentColor"/>
</svg>`;

export function characterEmblem(characterId, fallback = "") {
  if (!emblems.has(characterId) && fallback) return fallback;
  const emblem = emblems.get(characterId) ?? '<path d="M18 2q1 15 16 16-15 1-16 16Q17 19 2 18 17 17 18 2Z"/>';
  return `<svg viewBox="0 0 36 36" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" fill="none">${emblem}</svg>`;
}

export function renderCharacterChoice(choice, profile, savedLevel) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "character-picker__button";
  button.dataset.hero = choice.id;

  button.innerHTML = `
    <span class="choice-art" aria-hidden="true"></span>
    <span class="choice-frame" aria-hidden="true">${corner.repeat(4)}</span>
    <span class="choice-emblem" aria-hidden="true">
      ${characterEmblem(choice.id)}
    </span>`;

  const name = document.createElement("strong");
  name.textContent = profile?.humanName || choice.title;
  const subtitle = document.createElement("span");
  subtitle.className = "choice-subtitle";
  // A lazy manifest entry may not have a profile until its first open.
  const shortName = (value) => value?.replace(/\s*\(.*\)$/, "").trim();
  subtitle.textContent = [shortName(profile?.race), shortName(profile?.className)]
    .filter(Boolean).join(" · ") || choice.subtitle;
  button.append(name, subtitle);

  const level = Number.isInteger(savedLevel) ? savedLevel : profile?.level;
  if (level) {
    const pennant = document.createElement("span");
    pennant.className = "choice-level";
    pennant.textContent = level;
    const unit = document.createElement("small");
    unit.textContent = "ур.";
    pennant.append(unit);
    button.append(pennant);
  }

  const action = document.createElement("span");
  action.className = "choice-open";
  action.innerHTML = `Открыть лист<svg viewBox="0 0 25 12" fill="none" stroke="currentColor" aria-hidden="true">
    <path d="M1 6h22m-6-5 6 5-6 5M1 4l3 2-3 2"/>
  </svg>`;
  button.append(action);
  return button;
}
