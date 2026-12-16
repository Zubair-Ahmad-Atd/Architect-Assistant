// Phase 9 check: "Playwright end to end: sign up, site, ground, needs, generate, edit, download".
// Every step goes through the real pages, like a user. Needs the API (port 8000), the worker
// (layout queue), Redis and PostgreSQL running. Takes about 1 to 2 minutes (the solver is 30 s).
import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";

const PASSWORD = "correct-horse-42";
const SHOTS = process.env.E2E_SHOTS;     // a folder: save screenshots of the new steps there

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function step(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Project steps" }).getByRole("button", { name }).click();
  await expect(page.locator("#step-title")).toHaveText(name);
}

test("blank account to a downloaded PDF set", async ({ page }) => {
  const t0 = Date.now();
  const log = (s: string) => console.log(`  ${((Date.now() - t0) / 1000).toFixed(0).padStart(3)} s  ${s}`);

  // 1. sign up
  const email = `e2e-${Date.now()}@example.com`;
  await page.goto("/signup");
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(PASSWORD);
  await page.locator("input[name=confirm]").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.waitForURL("**/projects");
  log("signed up");

  // 2. new project
  await page.locator("input[name=name]").fill("E2E house 240 sq yd");
  await page.getByRole("button", { name: "New project" }).click();      // opens the new project
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectId = page.url().split("/").pop()!;
  log(`project ${projectId}`);

  // 3. site: a 40 x 54 ft rectangle, road on side 1
  await page.getByRole("button", { name: "Rectangle" }).click();
  await page.getByLabel("Width (front), ft").fill("40");
  await page.getByLabel("Depth, ft").fill("54");
  await page.getByRole("button", { name: "Make plot" }).click();
  await step(page, "Surroundings");
  await page.getByRole("button", { name: /^Side 1 ·/ }).click();
  await page.getByLabel("Faces").selectOption("road");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  log("site saved");

  // 4. ground: pick a soil type
  await step(page, "Ground");
  await page.getByRole("radio", { name: "Pick a soil type" }).click();
  await page.locator("label", { hasText: /sand/i }).first().click();
  await page.getByRole("button", { name: "Save ground" }).click();
  await expect(page.getByRole("status").filter({ hasText: /saved/i })).toBeVisible();
  log("ground saved");

  // 5. needs: two floors, 2 bedrooms (each with a bath) on the ground floor
  await step(page, "Floors");
  await page.getByRole("button", { name: "Add a floor on top" }).click();
  await step(page, "Needs");
  const bedrooms = page.getByRole("button", { name: "Fewer: Bedrooms (each with a bath)" });
  await bedrooms.first().click();
  await page.getByRole("button", { name: "Save needs, floors, budget and style" }).click();
  await expect(page.getByRole("status").filter({ hasText: /saved/i })).toBeVisible();
  log("needs saved");

  // 6. generate and choose the best option
  await step(page, "Generate");
  await page.getByRole("button", { name: /Generate 5 options|Generate again/ }).click();
  await expect(page.getByRole("button", { name: "Use this option" }).first()).toBeVisible({ timeout: 150_000 });
  log("options ready");
  await page.getByRole("button", { name: "Use this option" }).first().click();
  await expect(page.getByRole("button", { name: "Chosen" })).toBeVisible();

  // 7. 2D plans: move a wall with the keyboard, check the re-check time, undo, move a door
  await step(page, "2D plans");
  await expect(page.getByRole("img", { name: /Plan of floor/ })).toBeVisible();
  await expect(page.getByText(/Passes the city rules check|Does not pass yet/)).toBeVisible();
  await shot(page, "phase9-2d-plans");
  // Phase 10b: click a wall in the plan, then Shift+arrow moves it 1 ft
  const walls = page.locator("[data-wall]");
  expect(await walls.count()).toBeGreaterThan(6);
  let moved = false;
  for (let i = 0; i < Math.min(await walls.count(), 30) && !moved; i++) {
    await walls.nth(i).click({ force: true });
    const key = (await walls.nth(i).getAttribute("data-axis")) === "x" ? "ArrowRight" : "ArrowUp";
    await page.keyboard.press(`Shift+${key}`);
    const status = page.getByRole("status").filter({ hasText: /re-checked in \d+ ms/i });
    const err = page.getByRole("alert").filter({ hasText: /Not done/ });
    await expect(status.or(err)).toBeVisible();
    if (await status.isVisible()) {
      const ms = Number((await status.textContent())!.match(/(\d+) ms/)![1]);
      log(`wall moved, re-checked in ${ms} ms`);
      expect(ms).toBeLessThan(2000);
      moved = true;
    }
  }
  expect(moved).toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("status").filter({ hasText: /re-checked in/i })).toBeVisible();
  const door = page.locator("[data-door]").first();
  await door.click({ force: true });
  await expect(page.locator("section[aria-label='Selected door']")).toBeVisible();
  await shot(page, "phase9-door-selected");
  log("edited and undone");

  // 8. download the PDF set
  await step(page, "Download");
  await page.getByRole("button", { name: "Make the PDF set" }).click();
  const link = page.getByRole("link", { name: "Download PDF" });
  await expect(link).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await shot(page, "phase9-download");
  const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
  const file = await dl.path();
  const bytes = fs.readFileSync(file!);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(bytes.length).toBeGreaterThan(20_000);
  log(`PDF downloaded: ${dl.suggestedFilename()} (${Math.round(bytes.length / 1024)} KB)`);

  // 9. security: another user gets 404 for this PDF
  const href = await link.getAttribute("href");
  const ctx = await page.context().browser()!.newContext({ baseURL: test.info().project.use.baseURL });
  const other = await ctx.newPage();
  await other.goto("/signup");
  await other.locator("input[name=email]").fill(`e2e-other-${Date.now()}@example.com`);
  await other.locator("input[name=password]").fill(PASSWORD);
  await other.locator("input[name=confirm]").fill(PASSWORD);
  await other.getByRole("button", { name: "Sign up" }).click();
  await other.waitForURL("**/projects");
  const res = await other.request.get(href!);
  expect(res.status()).toBe(404);
  await ctx.close();
  log("other user gets 404");
});
