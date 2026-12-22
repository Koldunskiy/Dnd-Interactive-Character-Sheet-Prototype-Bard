export function setHeaderResultState(root, kind, chip, tone) {
  const chipNode = root?.querySelector?.(`[data-${kind}-chip]`);
  if (chipNode) chipNode.textContent = chip;
  const resultNode = root?.querySelector?.(`[data-header-result="${kind}"]`);
  if (resultNode?.dataset) resultNode.dataset.tone = tone;
}
