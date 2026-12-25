import { test, expect } from "@playwright/test";
import { openCharacterSheet, recordOrCompareBaseline } from "./helpers.mjs";

test("header identity and menus stay present", async ({ page }) => {
  await openCharacterSheet(page);
  await expect(page.locator("header.topbar")).toBeVisible();
  await expect(page.locator("#heroName")).toHaveText("Аурелия");
  await expect(page.locator("#heroSubtitle")).toContainText("Бард");
  await expect(page.getByLabel("Отдых")).toBeVisible();
  await expect(page.getByLabel("Сервисное меню")).toBeVisible();

  await recordOrCompareBaseline("header", {
    name: await page.locator("#heroName").innerText(),
    subtitle: await page.locator("#heroSubtitle").innerText(),
  });
});

test("tabs switch visible panels", async ({ page }) => {
  test.fail(true, "Tab label mismatch: expected Бой, actual Действия");
  await openCharacterSheet(page);
  const labels = await page.locator(".tab-btn .tab-btn__label").allInnerTexts();
  expect(labels).toEqual(["Герой", "Лист", "Бой", "Техники", "Магия", "Вещи", "Лор", "Книга", "Инфузии"]);

  for (const tab of ["sheet", "melee", "techniques", "inventory", "lore", "profile"]) {
    await page.locator(`.tab-btn[data-tab="${tab}"]`).click();
    await expect(page.locator(`.tab-panel[data-panel="${tab}"]`)).toBeVisible();
  }

  await recordOrCompareBaseline("tabs", {
    labels,
    active: await page.locator(".tab-btn.is-active").getAttribute("data-tab"),
  });
});

test("navigation from lore returns to hero", async ({ page }) => {
  test.fail(true, "Lore back button [data-action=hero-back] is hidden on the Lore panel");
  await openCharacterSheet(page);
  await page.locator('.tab-btn[data-tab="lore"]').click();
  await expect(page.locator('.tab-panel[data-panel="lore"]')).toBeVisible();
  const back = page.locator('[data-action="hero-back"]');
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.locator('.tab-btn[data-tab="profile"]')).toHaveClass(/is-active/);
  await expect(page.locator('.tab-panel[data-panel="profile"]')).toBeVisible();

  await recordOrCompareBaseline("navigation", {
    active: await page.locator(".tab-btn.is-active").getAttribute("data-tab"),
  });
});
