export function parseRuleBlocks(source) {
  const blocks = [];
  let index = 0;
  while (index < source.length) {
    const brace = source.indexOf("{", index);
    if (brace === -1) break;
    let depth = 1;
    let end = brace + 1;
    while (end < source.length && depth > 0) {
      if (source[end] === "{") depth += 1;
      if (source[end] === "}") depth -= 1;
      end += 1;
    }
    blocks.push({
      prelude: source.slice(index, brace).trim(),
      body: source.slice(brace + 1, end - 1).trim(),
    });
    index = end;
  }
  return blocks;
}

export function collectNestedRuleBlocks(source) {
  const blocks = parseRuleBlocks(source);
  const nested = [];
  for (const block of blocks) {
    nested.push(block);
    if (/^@(?:media|supports)\b/.test(block.prelude)) {
      nested.push(...collectNestedRuleBlocks(block.body));
    }
  }
  return nested;
}

export function findBlocks(source, expectedSelectors, prefix = "") {
  const expected = new Set(expectedSelectors);
  const normalizedPrefix = prefix.trimEnd();
  return collectNestedRuleBlocks(source).filter(({ prelude }) => {
    const selectors = prelude.split(",").map((selector) => {
      const trimmed = selector.trim();
      if (!normalizedPrefix) return trimmed;
      if (trimmed === normalizedPrefix) return "";
      if (trimmed.startsWith(`${normalizedPrefix} `)) {
        return trimmed.slice(normalizedPrefix.length + 1);
      }
      if (trimmed.startsWith(normalizedPrefix)) {
        return trimmed.slice(normalizedPrefix.length).trimStart();
      }
      return trimmed;
    });
    return selectors.length === expected.size &&
      new Set(selectors).size === expected.size &&
      selectors.every((selector) => expected.has(selector));
  });
}
