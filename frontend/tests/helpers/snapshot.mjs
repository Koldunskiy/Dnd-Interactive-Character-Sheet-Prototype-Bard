export function normalizeNames(html, renameMap) {
  let normalized = String(html);
  const replacements = Object.entries(renameMap ?? {})
    .sort(([left], [right]) => right.length - left.length);
  for (const [name, replacement] of replacements) {
    normalized = normalized.split(name).join(replacement);
  }
  return normalized;
}
