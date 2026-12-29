import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { scaffoldCharacter } from "./character-scaffold.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const KEYS = {
  id: "id", file: "file", name: "name", "class-name": "className", subclass: "subclass",
  level: "level", theme: "theme", export: "exportName", "class-module": "classModule", ruleset: "rulesetId",
};
const USAGE = 'Usage: npm run character:new -- --id <id> --name "<name>" --class-name "<class>" --subclass "<subclass>" --level <1-20> --theme <teal-slate|wine-gold|steel-brass> [--file <file>] [--export <name>]';

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const key = flag?.startsWith("--") ? KEYS[flag.slice(2)] : undefined;
    if (!key || argv[index + 1] === undefined) throw new Error(`Unknown or incomplete argument: ${flag}\n${USAGE}`);
    options[key] = argv[index + 1];
  }
  if (options.level !== undefined) options.level = Number(options.level);
  return options;
}

try {
  const options = parseArgs(process.argv.slice(2));
  const created = await scaffoldCharacter({ projectRoot, options });
  console.log(`Created ${created.file} (export ${created.exportName}) and updated scripts/character-manifest.generated.js.`);
  console.log("Next: fill in the data, add portraits to assets/ and profile.media, run npm run character:build and npm run character:check.");
  console.log("Also update the data/ line in docs/architecture.md (file list and count): tests/repo/repo-layout.test.mjs checks it.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
