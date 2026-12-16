// Phase 9: Playwright end to end test (blank account -> PDF). Run it with the API, the worker,
// Redis and PostgreSQL already running (see PHASE9.md):
//   npx playwright install chromium      (once)
//   npm run build && npx playwright test
// Playwright starts the web app itself (npm run start on port 3000) unless one is already up.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",       // not *.spec.ts, so vitest (npm test) never picks it up
  timeout: 240_000,
  expect: { timeout: 20_000 },
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    viewport: { width: 1500, height: 1000 },
    acceptDownloads: true,
    actionTimeout: 20_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1500, height: 1000 },
    ...(process.env.E2E_CHROME ? { launchOptions: { executablePath: process.env.E2E_CHROME } } : {}) } }],
  webServer: {
    command: "npm run start",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
