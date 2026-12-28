import { readdir } from "node:fs/promises";
import { extname, relative, resolve, sep } from "node:path";

const MEDIA_KEYS = ["src", "poster"];

export function toPosix(path) {
  return String(path).split(sep).join("/");
}

export async function collectFiles(projectRoot, directory, extension) {
  const absoluteDirectory = resolve(projectRoot, directory);
  const found = [];

  async function visit(currentDirectory) {
    const entries = await readdir(currentDirectory, { withFileTypes: true });

    for (const entry of entries) {
      const absolutePath = resolve(currentDirectory, entry.name);

      if (entry.isDirectory()) {
        await visit(absolutePath);
      } else if (entry.isFile() && extname(entry.name) === extension) {
        found.push(relative(projectRoot, absolutePath));
      }
    }
  }

  await visit(absoluteDirectory);
  return found.sort();
}

export function toManifestAssetPath(value, characterId) {
  const text = String(value);
  const stripped = text.startsWith("./") ? text.slice(2) : text;
  const unsafe = !stripped.startsWith("assets/") ||
    stripped.includes("\\") || stripped.includes("..") || stripped.includes("//") ||
    stripped.includes(":") || /[?#]/.test(stripped);
  if (unsafe) {
    throw new Error(`Manifest media path is not allowed: ${text} (${characterId}).`);
  }
  return stripped;
}

export async function getExtraRuntimeFiles({ projectRoot, manifest, knownFiles }) {
  const known = new Set(knownFiles.map(toPosix));
  const dataFiles = (await collectFiles(projectRoot, "data", ".js")).map(toPosix);
  const media = [];
  for (const entry of manifest ?? []) {
    for (const key of MEDIA_KEYS) {
      const value = entry?.media?.[key];
      if (value === undefined || value === null || value === "") continue;
      media.push(toManifestAssetPath(value, entry.id));
    }
  }
  return {
    data: dataFiles.filter((file) => !known.has(file)),
    media: [...new Set(media)].sort().filter((file) => !known.has(file)),
  };
}
