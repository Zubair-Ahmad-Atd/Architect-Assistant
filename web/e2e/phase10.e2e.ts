// Phase 10 check: "A 2D edit shows in 3D within about a second" and the 3D controls work.
// Same setup as phase9.e2e.ts (sign up, plot, needs, generate, choose), then:
//   2D plans -> "2D + 3D" -> move a wall -> the 3D status says how many ms until the new
//   shapes were on screen (must be under 1500 ms) -> 3D model step: presets, cutaway, walkthrough.
// Needs the API (port 8000), the worker, Redis and PostgreSQL running, like Phase 9.
//   npm run build && npx playwright test e2e/phase10.e2e.ts
import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "correct-horse-42";
const SHOTS = process.env.E2E_SHOTS;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

async function step(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Project steps" }).getByRole("button", { name }).click();
  await expect(page.locator("#step-title")).toHaveText(name);
}

/** Blank account to a chosen plan (same steps as Phase 9). */
async function projectWithPlan(page: Page, log: (s: string) => void) {
  await page.goto("/signup");
  await page.locator("input[name=email]").fill(`e2e3d-${Date.now()}@example.com`);
  await page.locator("input[name=password]").fill(PASSWORD);
  await page.locator("input[name=confirm]").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.waitForURL("**/projects");
  await page.locator("input[name=name]").fill("E2E 3D house");
  await page.getByRole("button", { name: "New project" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Rectangle" }).click();
  await page.getByLabel("Width (front), ft").fill("40");
  await page.getByLabel("Depth, ft").fill("54");
  await page.getByRole("button", { name: "Make plot" }).click();
  await step(page, "Surroundings");
  await page.getByRole("button", { name: /^Side 1 ·/ }).click();
  await page.getByLabel("Faces").selectOption("road");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  await step(page, "Ground");
  await page.getByRole("radio", { name: "Pick a soil type" }).click();
  await page.locator("label", { hasText: /sand/i }).first().click();
  await page.getByRole("button", { name: "Save ground" }).click();
  await expect(page.getByRole("status").filter({ hasText: /saved/i })).toBeVisible();
  await step(page, "Floors");
  await page.getByRole("button", { name: "Add a floor on top" }).click();
  await step(page, "Needs");
  await page.getByRole("button", { name: "Save needs, floors, budget and style" }).click();
  await expect(page.getByRole("status").filter({ hasText: /saved/i })).toBeVisible();
  await step(page, "Generate");
  await page.getByRole("button", { name: /Generate 5 options|Generate again/ }).click();
  await expect(page.getByRole("button", { name: "Use this option" }).first()).toBeVisible({ timeout: 150_000 });
  await page.getByRole("button", { name: "Use this option" }).first().click();
  await expect(page.getByRole("button", { name: "Chosen" })).toBeVisible();
  log("plan chosen");
}

test("a 2D edit shows in 3D within about a second; 3D views, cutaway and walkthrough", async ({ page }) => {
  const t0 = Date.now();
  const log = (s: string) => console.log(`  ${((Date.now() - t0) / 1000).toFixed(0).padStart(3)} s  ${s}`);
  await projectWithPlan(page, log);

  // 2D + 3D side by side
  await step(page, "2D plans");
  await page.getByRole("button", { name: "2D + 3D" }).click();
  const status3d = page.getByRole("status").filter({ hasText: /doors and windows/ });
  await expect(status3d).toContainText(/Built in \d+ ms/, { timeout: 30_000 });
  await expect(page.locator("canvas")).toBeVisible();
  log(`3D opened: ${await status3d.textContent()}`);

  // move walls until one is allowed; the 3D must follow
  // Phase 10b: walls are clicked in the plan, then moved with Shift+arrow (1 ft)
  const walls = page.locator("[data-wall]");
  let ms = -1;
  for (let i = 0; i < Math.min(await walls.count(), 30) && ms < 0; i++) {
    await walls.nth(i).click({ force: true });
    const key = (await walls.nth(i).getAttribute("data-axis")) === "x" ? "ArrowRight" : "ArrowUp";
    await page.keyboard.press(`Shift+${key}`);
    const ok = page.getByRole("status").filter({ hasText: /re-checked in \d+ ms/i });
    const err = page.getByRole("alert").filter({ hasText: /Not done/ });
    await expect(ok.or(err)).toBeVisible();
    if (await ok.isVisible()) {
      await expect(status3d).toContainText(/2D edit shown in 3D \d+ ms/, { timeout: 5_000 });
      ms = Number((await status3d.textContent())!.match(/shown in 3D (\d+) ms/)![1]);
    }
  }
  log(`2D edit shown in 3D after ${ms} ms`);
  expect(ms).toBeGreaterThanOrEqual(0);
  expect(ms).toBeLessThan(1500);
  await shot(page, "phase10-2d-edit-3d");

  // 3D model step: presets, floor switcher, cutaway
  await step(page, "3D model");
  await expect(page.locator("canvas")).toBeVisible();
  for (const v of ["Top", "Front", "Corner"]) {
    await page.getByRole("button", { name: v, exact: true }).click();
    await expect(page.getByRole("button", { name: v, exact: true })).toHaveAttribute("aria-pressed", "true");
  }
  await page.getByRole("group", { name: "Floor in 3D" }).getByRole("button", { name: "Ground" }).click();
  await page.getByLabel("With floors below").check();
  await expect(status3d).toContainText("showing up to the ground floor");
  await shot(page, "phase10-cutaway");

  // walkthrough: walk for 2 s and count frames (shown for the demo; real laptops use the GPU)
  await page.getByRole("button", { name: "Walkthrough" }).click();
  await page.locator("canvas").click();
  await page.keyboard.down("KeyW");
  const fps = await page.evaluate(() => new Promise<number>((done) => {
    let n = 0;
    const start = performance.now();
    const tick = () => { n++; if (performance.now() - start < 2000) requestAnimationFrame(tick); else done(n / 2); };
    requestAnimationFrame(tick);
  }));
  await page.keyboard.up("KeyW");
  log(`walkthrough: about ${Math.round(fps)} frames a second in this browser`);
  await shot(page, "phase10-walkthrough");
});
