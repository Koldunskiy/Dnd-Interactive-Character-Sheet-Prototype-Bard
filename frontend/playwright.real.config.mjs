import { defineConfig } from "@playwright/test";

const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./e2e-real",
  testMatch: "**/*.spec.mjs",
  timeout: 120000,
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: 0,
  reporter: ci
    ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]]
    : [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: "http://127.0.0.1:4173",
    browserName: "chromium",
    locale: "ru-RU",
    reducedMotion: "no-preference",
    screenshot: "only-on-failure",
    trace: "off"
  },
  webServer: {
    command: "node e2e/static-server.mjs",
    url: "http://127.0.0.1:4173/index.html",
    reuseExistingServer: false,
    timeout: 20000
  }
});
