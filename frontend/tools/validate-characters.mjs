import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkCharacters } from "./character-tools.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const problems = await checkCharacters({ projectRoot });
if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else {
  console.log("Characters OK.");
}
