import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { GENERATED_MANIFEST_PATH, buildManifest, checkCharacters } from "./character-tools.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");

if (checkOnly) {
  const problems = await checkCharacters({ projectRoot });
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exitCode = 1;
  } else {
    console.log("Character manifest is up to date.");
  }
} else {
  const result = await buildManifest({ projectRoot, write: true });
  if (!result.ok) {
    console.error(result.problems.join("\n"));
    process.exitCode = 1;
  } else {
    console.log(`Wrote ${GENERATED_MANIFEST_PATH}: ${result.entries.length} character(s).`);
  }
}
