import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MARKERS = [
  { id: "phb", label: "Player's Handbook", pattern: /Player['\u2019]?s Handbook|\bPHB\b/gi },
  { id: "xge", label: "Xanathar's Guide", pattern: /Xanathar|\bXGtE\b|\bXGE\b/gi },
  { id: "tce", label: "Tasha's Cauldron", pattern: /Tasha|\bTCoE\b|\bTCE\b/gi },
  { id: "vgm", label: "Volo's Guide", pattern: /Volo['\u2019]?s|\bVGtM\b/g },
  { id: "mtof", label: "Mordenkainen", pattern: /Mordenkainen|\bMToF\b/gi },
  { id: "ftd", label: "Fizban's Treasury", pattern: /Fizban|\bFTD\b/g },
  { id: "scc", label: "Strixhaven", pattern: /Strixhaven|\bSCC\b/g },
  { id: "aag", label: "Spelljammer", pattern: /Spelljammer|\bAAG\b/g },
  { id: "erlw", label: "Eberron", pattern: /Eberron|\bERLW\b/g },
  {
    id: "settings",
    label: "Setting books",
    pattern: /Wayfinder|Ravnica|\bGGR\b|Theros|\bMOT\b|Icewind Dale|\bIDRotF\b|Sword Coast|\bSCAG\b|Elemental Evil|\bEEPC\b/g
  },
  { id: "dmg", label: "Dungeon Master's Guide", pattern: /Dungeon Master['\u2019]?s Guide|\bDMG\b/gi },
  { id: "laserllama", label: "laserllama / Alternate Monk", pattern: /laserllama|Alternate Monk/gi }
];

const SRD_PATTERN = /\bSRD\b/gi;
const SOURCE_KEY_PATTERN = /\b(?:source|sources|book|origin)\s*:\s*(["'`])((?:(?!\1).){1,80})\1/g;
const MAX_EXAMPLES_PER_MARKER = 3;
const MAX_EXCERPT = 100;

function countMatches(text, pattern) {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  return [...text.matchAll(new RegExp(pattern.source, flags))].length;
}

export function auditText(name, text) {
  const lines = text.split(/\r?\n/);
  const markers = {};
  const examples = [];
  for (const marker of MARKERS) {
    let count = 0;
    let shown = 0;
    lines.forEach((line, index) => {
      const hits = countMatches(line, marker.pattern);
      if (hits === 0) return;
      count += hits;
      if (shown < MAX_EXAMPLES_PER_MARKER) {
        shown += 1;
        examples.push({
          id: marker.id,
          line: index + 1,
          excerpt: line.trim().slice(0, MAX_EXCERPT)
        });
      }
    });
    if (count > 0) markers[marker.id] = count;
  }
  const sourceValues = {};
  for (const match of text.matchAll(SOURCE_KEY_PATTERN)) {
    sourceValues[match[2]] = (sourceValues[match[2]] ?? 0) + 1;
  }
  return {
    name,
    bytes: Buffer.byteLength(text, "utf8"),
    lines: lines.length,
    markers,
    examples,
    sourceValues,
    srdMentions: countMatches(text, SRD_PATTERN)
  };
}

export function renderReport(results) {
  const sorted = [...results].sort((left, right) => left.name.localeCompare(right.name));
  const total = (result) => Object.values(result.markers).reduce((sum, value) => sum + value, 0);
  const out = [];
  out.push("# Инвентаризация data/ (SRD-аудит, этап 1)");
  out.push("");
  out.push("Отчёт сформирован скриптом `frontend/tools/audit-data.mjs` по тексту файлов `frontend/data/*.js`.");
  out.push("Вердикт \"SRD / не SRD\" отчёт не выносит: он показывает маркеры сторонних источников и значения полей источника. Сравнение с официальным списком SRD выполняет владелец.");
  out.push("");
  out.push("## Сводка по файлам");
  out.push("");
  out.push("| Файл | Байт | Строк | Маркеры (всего) | Упоминаний SRD | Значений source/book/origin |");
  out.push("| --- | --- | --- | --- | --- | --- |");
  for (const result of sorted) {
    out.push(`| \`${result.name}\` | ${result.bytes} | ${result.lines} | ${total(result)} | ${result.srdMentions} | ${Object.keys(result.sourceValues).length} |`);
  }
  for (const result of sorted) {
    if (total(result) === 0 && Object.keys(result.sourceValues).length === 0) continue;
    out.push("");
    out.push(`## ${result.name}`);
    out.push("");
    if (total(result) > 0) {
      out.push("| Маркер | Совпадений |");
      out.push("| --- | --- |");
      for (const marker of MARKERS) {
        if (result.markers[marker.id]) out.push(`| ${marker.label} | ${result.markers[marker.id]} |`);
      }
      out.push("");
      out.push("Примеры (до трёх на маркер):");
      out.push("");
      for (const example of result.examples) {
        out.push(`- ${example.id}, строка ${example.line}: \`${example.excerpt.replaceAll("`", "'")}\``);
      }
    }
    const values = Object.entries(result.sourceValues).sort(([a], [b]) => a.localeCompare(b));
    if (values.length > 0) {
      out.push("");
      out.push("Значения полей source/book/origin:");
      out.push("");
      for (const [value, count] of values) out.push(`- \`${value}\`: ${count}`);
    }
  }
  out.push("");
  return out.join("\n");
}

async function main() {
  const frontendDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const dataDir = resolve(frontendDir, "data");
  const outIndex = process.argv.indexOf("--out");
  const outPath = outIndex >= 0 ? resolve(process.argv[outIndex + 1]) : resolve(frontendDir, "..", "docs", "srd-audit.md");
  const names = (await readdir(dataDir)).filter((name) => name.endsWith(".js")).sort();
  const results = [];
  for (const name of names) {
    results.push(auditText(name, await readFile(resolve(dataDir, name), "utf8")));
  }
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, renderReport(results), "utf8");
  console.log(`Wrote ${outPath} (${results.length} data files)`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
