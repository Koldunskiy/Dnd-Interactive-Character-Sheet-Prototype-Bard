import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const incomingUrl = new URL("../../scripts/render/render-incoming-workspace.js", import.meta.url);
const commandUrl = new URL("../../scripts/render/render-command-workspace.js", import.meta.url);
const cssUrl = new URL("../../styles/sara-ux-v11-commands.css", import.meta.url);

test("WP-D incoming stages keep navigation in the header and three-step marker", async () => {
  const incoming = await readFile(incomingUrl, "utf8");

  assert.match(incoming, /renderIncomingSteps\(stage\)/);
  assert.match(incoming, /\[1, 2, 3\]/);
  assert.match(incoming, /incoming-back/);
  assert.match(incoming, /incoming-cancel/);
  assert.match(incoming, /draft\.mode !== "direct-damage"/);
  assert.match(incoming, /function renderIncomingHeader/);
  assert.match(incoming, /incoming-workspace__header-actions/);
  assert.match(incoming, /else\s*\{\s*actions \+= button\("incoming-cancel", "Отмена"\);\s*\}/);
  assert.match(incoming, /case "source":[\s\S]*?button\("incoming-cancel", "Отмена", 'class="btn btn--link"'\)/);
  assert.match(incoming, /case "miss-response":[\s\S]*?button\("incoming-cancel", "Отмена", 'class="btn btn--link"'\)/);
  assert.match(incoming, /case "damage":[\s\S]*?draft\.mode === "direct-damage" \? "" : button\("incoming-cancel", "Отмена", 'class="btn btn--link"'\)/);
});

test("WP-D command preview and die presentation preserve values", async () => {
  const command = await readFile(commandUrl, "utf8");
  const css = await readFile(cssUrl, "utf8");

  assert.match(command, /class="d20 sx-d20-grid"/);
  assert.match(command, /data-roll-total>—<\/output>/);
  assert.doesNotMatch(command, /data-roll-total>undefined</);
  assert.match(css, /body\.sara-ux\.sara-ux\.sara-ux\.sx-v11/);
  assert.match(css, /sx-pop/);
  assert.match(css, /sx-rise/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}/);
});
