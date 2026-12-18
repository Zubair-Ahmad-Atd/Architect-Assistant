import { expect, test, type Page } from "@playwright/test";

async function drag(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

test("the sample is editable without signing in and both views share moves", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const pin = page.getByText("Drag a room", { exact: true });
  await expect(pin).toBeVisible();
  const p = (await pin.boundingBox())!;
  await drag(page, p.x + p.width / 2, p.y + p.height / 2, 8, -34);
  await expect(button("Undo move")).toBeVisible();
  await expect(page.getByText(/Main suite · Drag/)).toBeVisible();
  await button("2D").click();
  await button("Show upper floor").click();
  const suite = page.locator('[data-room="suite"]');
  const changed = await suite.getAttribute("transform");
  await button("Undo move").click();
  await expect(suite).not.toHaveAttribute("transform", changed!);
  const initial = await suite.getAttribute("transform");
  const b = (await suite.boundingBox())!;
  await drag(page, b.x + b.width / 2, b.y + b.height / 2, -15, -34);
  await expect(suite).not.toHaveAttribute("transform", initial!);
  await button("3D").click();
  await button("Rotate right").click();
  await button("Full screen").click();
  await button("Zoom in").click();
  await page.keyboard.press("Escape");
  await expect(button("Full screen")).toBeVisible();
  await button("Reset model").click();
  await expect(button("Undo move")).toHaveCount(0);
  await button("Try Garden bungalow").click();
  await expect(button("Show ground floor")).toHaveCount(0);
  await button("2D").click();
  await expect(page.locator("[data-room]")).toHaveCount(3);
  await button("Watch overview").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Start a free plan" })).toHaveAttribute("href", "/signup");
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toHaveAttribute("href", "/login");
  expect(errors).toEqual([]);
});

test("mobile navigation and no-WebGL fallback still allow plan edits", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 790 });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (kind: string, ...args: unknown[]) {
        return kind.startsWith("webgl") ? null : Reflect.apply(original, this, [kind, ...args]);
      },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("img", { name: "Ground floor plan" })).toBeVisible();
  await expect(page.getByRole("button", { name: "3D", exact: true })).toBeDisabled();
  const stage = page.getByRole("group", { name: /Press Enter/ });
  await stage.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("button", { name: "Undo move" })).toBeVisible();
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation").getByText("FAQs").click();
  await page.getByText("Can I change a generated plan?").click();
  await expect(page.getByText(/Move walls, adjust door/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
