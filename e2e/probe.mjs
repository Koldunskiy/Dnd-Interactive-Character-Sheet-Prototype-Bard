export function frame(page) {
  return page.evaluate(
    () => new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame)))
  );
}

export async function commitProbe(page, value) {
  const status = await page.evaluate(async (next) => {
    const { getSessionContext, updateSessionState } = await import("/scripts/state.js");
    const result = updateSessionState(getSessionContext(), (draft) => {
      draft.ui = draft.ui ?? {};
      draft.ui.perfProbe = next;
      return draft;
    });
    return result.status;
  }, value);
  await frame(page);
  return status;
}

export async function installObserver(page) {
  await page.evaluate(() => {
    window.__panelMutations = {};
    window.__panelObserver?.disconnect();
    window.__panelObserver = new MutationObserver((records) => {
      for (const record of records) {
        const node = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        const id = node?.closest("[data-panel]")?.dataset.panel;
        if (id) window.__panelMutations[id] = (window.__panelMutations[id] ?? 0) + 1;
      }
    });
    for (const panel of document.querySelectorAll("[data-panel]")) {
      window.__panelObserver.observe(panel, { childList: true, subtree: true, characterData: true });
    }
  });
}

export function readMutations(page) {
  return page.evaluate(() => ({ ...window.__panelMutations }));
}

export function visibleTabIds(page) {
  return page.locator("[data-tab]:visible").evaluateAll((nodes) => nodes.map((node) => node.dataset.tab));
}

export async function openTab(page, tabId) {
  await page.locator(`[data-tab="${tabId}"]:visible`).first().click();
  await page.locator(`[data-panel="${tabId}"]`).first().waitFor({ state: "visible" });
  await frame(page);
}
