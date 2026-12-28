export function applyShellSidebarPresentation({
  sidebar,
  summary,
  portrait,
  mediaSlot,
  actionsTab,
  isBattleConsole,
}) {
  if (summary && sidebar) sidebar.append(summary);
  if (portrait && sidebar && summary) sidebar.insertBefore(portrait, summary);
  if (mediaSlot) mediaSlot.hidden = true;
  if (actionsTab) {
    const tabTitle = isBattleConsole ? "Действия" : "Бой";
    const tabLabel = actionsTab.querySelector(".tab-btn__label");
    if (tabLabel) tabLabel.textContent = tabTitle;
    actionsTab.setAttribute("aria-label", tabTitle);
    if (actionsTab.hasAttribute("data-tooltip")) actionsTab.setAttribute("data-tooltip", tabTitle);
  }
}
