import { getSaraHudModel, updateSaraHudRegion } from "./sara-hud.js";
import { renderSaraHead } from "./sara-head.js";
import { hasCapability, usesSheetShell } from "../characters.js";
import { isSaraUxV12 } from "./shared/sara-ux-flag.js";

export function renderHeader(state, derived = null) {
  const name = document.getElementById("heroName");
  const subtitle = document.getElementById("heroSubtitle");
  const rollShortcut = document.getElementById("characterRollShortcut");
  const saraResources = document.getElementById("saraHeaderResources");
  const characterName = state.profile?.name ?? "Безымянный персонаж";
  if (name) name.textContent = characterName;
  document.title = `${characterName} — лист персонажа`;
  if (subtitle) {
    subtitle.textContent = [
      state.profile?.race,
      state.profile?.className,
      state.profile?.subclass
    ].filter(Boolean).join(" · ");
  }
  renderSaraHead(state);
  if (rollShortcut) {
    rollShortcut.hidden = !hasCapability(state.profile?.id, "battleConsole");
  }
  if (saraResources) {
    const sheetShell = usesSheetShell(state.profile?.id, "sheet") ||
      isSaraUxV12();
    saraResources.hidden = !sheetShell;
    if (sheetShell) {
      updateSaraHudRegion(saraResources, getSaraHudModel(state, derived ?? undefined), {
        presentation: "header",
      });
    } else {
      saraResources.replaceChildren();
    }
  }
}
