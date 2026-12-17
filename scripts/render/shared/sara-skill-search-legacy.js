import { isSaraUxV12 } from "./sara-ux-flag.js";

export function handleLegacySkillSearchInput(profile, event) {
  if (isSaraUxV12() || !profile) return false;
  const input = event?.target?.closest?.("[data-sara-skill-search]");
  if (!input || input.closest?.("[hidden]")) return false;
  const query = String(input.value ?? "").trim().toLocaleLowerCase("ru");
  profile.querySelectorAll?.("[data-sara-skill]").forEach((card) => {
    card.hidden = Boolean(query) &&
      !String(card.textContent ?? "").toLocaleLowerCase("ru").includes(query);
  });
  return true;
}

export function applyLegacySkillSearchOnRender(profile) {
  if (isSaraUxV12() || !profile) return false;
  const query = String(
    profile.querySelector?.("[data-sara-skill-search]")?.value ?? "",
  ).trim().toLocaleLowerCase("ru");
  profile.querySelectorAll?.("[data-sara-skill]").forEach((card) => {
    card.hidden = Boolean(query) &&
      !String(card.textContent ?? "").toLocaleLowerCase("ru").includes(query);
  });
  return true;
}
