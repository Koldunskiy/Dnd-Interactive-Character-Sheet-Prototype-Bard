const REST_ACTIONS = new Set(["short-rest", "long-rest"]);
const boundMenus = new WeakSet();

export function isRestAction(action) {
  return REST_ACTIONS.has(action);
}

export function resolveRestInvoker(target) {
  const menu = target?.closest?.(".rest-menu") ?? null;
  if (!menu) return target;
  const summary = menu.querySelector("summary");
  menu.removeAttribute("open");
  summary?.focus?.({ preventScroll: true });
  return summary ?? target;
}

export function bindHeaderMenus(doc = globalThis.document) {
  const menus = [...(doc?.querySelectorAll?.("details.service-menu, details.rest-menu") ?? [])];
  for (const menu of menus) {
    if (boundMenus.has(menu)) continue;
    boundMenus.add(menu);
    menu.addEventListener("toggle", () => {
      if (!menu.open) return;
      for (const other of menus) {
        if (other !== menu && other.open) other.open = false;
      }
    });
  }
  return menus.length;
}
