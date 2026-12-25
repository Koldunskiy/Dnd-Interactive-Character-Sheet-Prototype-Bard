import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export async function openCharacterSheet(page) {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const picker = page.locator("#characterPicker");
  if (await picker.isVisible()) {
    await page.getByRole("button", { name: "Открыть лист" }).first().click();
  }
  await page.locator("#heroName").waitFor({ state: "visible" });
  await page.waitForTimeout(200);
}

export async function recordOrCompareBaseline(name, value) {
  const sha = process.env.E2E_BASE_SHA;
  const directory = path.resolve(os.tmpdir(), "character-sheet-perf-a-baseline");
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `${name}.json`);

  if (process.env.E2E_RECORD_BASELINE === "1") {
    if (!sha) throw new Error("E2E_BASE_SHA is required when recording a baseline");
    fs.writeFileSync(file, JSON.stringify({ sha, name, value }, null, 2));
    return;
  }

  if (!fs.existsSync(file)) throw new Error(`Baseline missing: ${file}. Run the baseline command first.`);
  const baseline = JSON.parse(fs.readFileSync(file, "utf8"));
  if (sha && baseline.sha !== sha) throw new Error(`Baseline SHA mismatch: ${baseline.sha} !== ${sha}`);
  if (JSON.stringify(baseline.value) !== JSON.stringify(value)) {
    throw new Error(`Baseline mismatch for ${name}: expected ${JSON.stringify(baseline.value)}, received ${JSON.stringify(value)}`);
  }
}
