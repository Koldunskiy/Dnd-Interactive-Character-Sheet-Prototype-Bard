export class PatchError extends Error {
  constructor(message) {
    super(message);
    this.name = "PatchError";
  }
}

export function splitPointer(path) {
  if (typeof path !== "string" || !path.startsWith("/")) {
    throw new PatchError("path must be a JSON Pointer starting with /");
  }
  return path
    .slice(1)
    .split("/")
    .map((token) => {
      if (/~(?![01])/.test(token)) throw new PatchError("invalid escape in JSON Pointer");
      return token.replaceAll("~1", "/").replaceAll("~0", "~");
    });
}

function listIndex(token, length, allowEnd) {
  if (token === "-" && allowEnd) return length;
  if (!/^\d+$/.test(token) || (token.length > 1 && token.startsWith("0"))) {
    throw new PatchError("invalid array index");
  }
  const index = Number(token);
  const limit = allowEnd ? length : length - 1;
  if (index > limit) throw new PatchError("array index out of range");
  return index;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function walk(document, tokens) {
  let current = document;
  for (const token of tokens) {
    if (isPlainObject(current)) {
      if (!Object.hasOwn(current, token)) throw new PatchError("path does not exist");
      current = current[token];
    } else if (Array.isArray(current)) {
      current = current[listIndex(token, current.length, false)];
    } else {
      throw new PatchError("path goes through a scalar value");
    }
  }
  return current;
}

function applyOne(document, entry) {
  const operation = entry?.op;
  if (operation !== "add" && operation !== "replace" && operation !== "remove") {
    throw new PatchError("unsupported patch op");
  }
  const tokens = splitPointer(entry.path ?? "");
  if (tokens.length === 1 && tokens[0] === "") {
    throw new PatchError("the document root cannot be patched");
  }
  const parent = walk(document, tokens.slice(0, -1));
  const key = tokens.at(-1);
  if (operation !== "remove" && !Object.hasOwn(entry, "value")) {
    throw new PatchError("value is required");
  }
  const value = structuredClone(entry.value ?? null);
  if (isPlainObject(parent)) {
    if (operation === "add") {
      parent[key] = value;
    } else if (!Object.hasOwn(parent, key)) {
      throw new PatchError("path does not exist");
    } else if (operation === "replace") {
      parent[key] = value;
    } else {
      delete parent[key];
    }
  } else if (Array.isArray(parent)) {
    if (operation === "add") {
      parent.splice(listIndex(key, parent.length, true), 0, value);
    } else {
      const index = listIndex(key, parent.length, false);
      if (operation === "replace") parent[index] = value;
      else parent.splice(index, 1);
    }
  } else {
    throw new PatchError("path goes through a scalar value");
  }
}

export function applyPatch(document, patch) {
  const result = structuredClone(document);
  for (const entry of patch) applyOne(result, entry);
  return result;
}
