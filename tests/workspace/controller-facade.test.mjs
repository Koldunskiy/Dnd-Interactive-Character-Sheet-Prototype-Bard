import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const controllerPath = path.resolve(here, "../../scripts/workspace/controller.js");

test("controller facade exports exactly the public workspace API", () => {
  const source = fs.readFileSync(controllerPath, "utf8");
  const names = [
    ...[...source.matchAll(/^export\s+function\s+([A-Za-z_$][\w$]*)/gm)]
      .map((match) => match[1]),
    ...[...source.matchAll(/^export\s*\{\s*([A-Za-z_$][\w$]*)\s*\}\s*from\s*"/gm)]
      .map((match) => match[1]),
  ]
    .sort();

  assert.deepEqual(names, [
    "discardWorkspaceDraft",
    "disposeWorkspaceOwner",
    "getActiveWorkspaceSession",
    "getMinimizedWorkspaceSession",
    "getMinimizedWorkspaceSessions",
    "getWorkspaceRecoverySessions",
    "getWorkspaceSessionForTests",
    "getWorkspaceSessions",
    "hasDirtyWorkspaceDraft",
    "hasDirtyWorkspaceInput",
    "hasUnsavedWorkspaceOperation",
    "initActionWorkspace",
    "isWorkspaceOpen",
    "minimizeWorkspace",
    "openIncomingAttack",
    "openNormalAttack",
    "openSaraBattleCommand",
    "openSaraSavingThrow",
    "openSaraTechniqueApplication",
    "prepareWorkspaceCharacterTransition",
    "prepareWorkspaceTabTransition",
    "reconcileWorkspaceAfterStateChange",
    "requestCloseWorkspace",
    "requestEndBattle",
    "resumeWorkspace",
  ]);
});
