const HEADER_RESULT = /<div class="workspace-header-result"[^>]*>[\s\S]*?<\/div>/;

export function hoistHeaderResult(view, { enabled = false } = {}) {
  if (!enabled || typeof view?.header !== "string" || typeof view?.body !== "string") return view;
  const match = view.body.match(HEADER_RESULT);
  if (!match) return view;
  return {
    ...view,
    header: `${view.header}${match[0]}`,
    body: view.body.replace(match[0], ""),
  };
}
