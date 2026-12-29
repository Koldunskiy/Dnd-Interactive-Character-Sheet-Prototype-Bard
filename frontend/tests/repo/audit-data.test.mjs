import test from "node:test";
import assert from "node:assert/strict";

import { auditText, renderReport } from "../../tools/audit-data.mjs";

test("WAVE1-A3: a third-party source marker is counted with its line number", () => {
  const text = 'const a = 1;\n  source: "Xanathar\'s Guide to Everything",\nconst b = 2;\n';
  const result = auditText("sample.js", text);
  assert.equal(result.markers.xge, 1);
  assert.deepEqual(result.examples.map((item) => [item.id, item.line]), [["xge", 2]]);
  assert.deepEqual(result.sourceValues, { "Xanathar's Guide to Everything": 1 });
});

test("WAVE1-A3: matching is case-insensitive and accepts the typographic apostrophe", () => {
  const result = auditText("sample.js", "// player\u2019s handbook\n// PHB p.1\n");
  assert.equal(result.markers.phb, 2);
});

test("WAVE1-A3: a file without markers reports zeros and no examples", () => {
  const result = auditText("clean.js", "export const name = \"Aurelia\";\n");
  assert.deepEqual(result.markers, {});
  assert.deepEqual(result.examples, []);
  assert.equal(result.srdMentions, 0);
});

test("WAVE1-A3: SRD mentions are counted separately from markers", () => {
  const result = auditText("srd.js", "// from the SRD\n// SRD again\n");
  assert.equal(result.srdMentions, 2);
  assert.deepEqual(result.markers, {});
});

test("WAVE1-A3: at most three examples are kept per marker but all hits are counted", () => {
  const text = Array.from({ length: 5 }, (_, index) => `// Tasha ${index}`).join("\n");
  const result = auditText("many.js", text);
  assert.equal(result.markers.tce, 5);
  assert.equal(result.examples.filter((item) => item.id === "tce").length, 3);
});

test("WAVE1-A3: the report is deterministic, sorted by file name and states it gives no verdict", () => {
  const first = auditText("b.js", "// Tasha\n");
  const second = auditText("a.js", "// clean\n");
  const report = renderReport([first, second]);
  assert.equal(report, renderReport([second, first]));
  assert.ok(report.indexOf("`a.js`") < report.indexOf("`b.js`"));
  assert.match(report, /Вердикт "SRD \/ не SRD" отчёт не выносит/);
});
