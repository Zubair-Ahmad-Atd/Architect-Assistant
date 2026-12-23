import {test, expect, type Page} from "@playwright/test";
import house from "../lib/phase10/fixtures/240-40x54-G+1-corner-f.json";

// Run only against the checked-in house. No accounts, API, edits or database needed.
async function openProject(page: Page, clockwiseSite = false) {
  const site = clockwiseSite ? {
    shape: { corners: [[40, 0], [0, 0], [0, 54], [40, 54]].map(([x_ft, y_ft]) => ({ x_ft, y_ft })) },
    site: { north_deg: 0, edges: [{ is_front: true, tag: "road", road_width_ft: 30 },
      { tag: "open" }, { tag: "open" }, { tag: "open" }] },
  } : { shape: null, site: null };
  const id = "11111111-1111-4111-8111-111111111111";
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname.split("/").pop();
    const data: Record<string, unknown> = {
      me:{id, email:"sample@example.org"}, [id]:{id,name:"Courtyard house"},
      site, services:{services:{overhead_tank_gal:500,solar_kw:3}},
      structure:{structure:house.structure},
      drawing:{...house, levels:house.plan.floors.map(f => f.level), can_undo:false, check:{
        failed_rules:[], fails:[], unreached:[], columns_in_rooms:[], counts:{}
      }},
    };
    await route.fulfill({json: data[path ?? ""] ?? {}});
  });
  await page.goto("/projects/"+id);
}

async function sample(page: Page, clockwiseSite = false) {
  await openProject(page, clockwiseSite);
  await page.locator('button[aria-haspopup="menu"]').first().click();
  await page.getByRole("menuitem",{name:/2D plans/}).click();
  await expect(page.locator("[data-wall]").first()).toBeAttached();
  await page.getByRole("button",{name:"3D", exact:true}).click();
}

const shots = process.env.E2E_SHOTS;
const capture = async (page: Page, name: string) => {
  if (shots) await page.screenshot({path:shots+"/"+name+".png"});
};

test("Cedar occupies the editor, enters fullscreen and walks through the selected plan", async ({page}) => {
  const failures: string[] = [];
  page.on("pageerror",e=>{ failures.push(e.message); console.error(e.message); });
  await page.addInitScript(() => {
    let time = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => raf(t => { time = t; cb(t); });
    let last = -1;
    let count = 0;
    const proto = WebGL2RenderingContext.prototype;
    const draw = proto.drawElementsInstanced;
    proto.drawElementsInstanced = function(...args:Parameters<typeof draw>) {
      const canvas=this.canvas as HTMLCanvasElement;
      if (canvas.dataset && time !== last) {
        last = time;
        canvas.dataset.calls = String(++count);
      }
      return draw.apply(this,args);
    };
  });
  await sample(page);
  const canvas=page.locator("main canvas").first();
  const toolbar=page.getByRole("toolbar",{name:"3D tools"});
  const mode=page.getByRole("group",{name:"2D or 3D"});
  await expect(canvas).toBeVisible();
  await expect.poll(()=>canvas.evaluate(c=>Number(c.dataset.calls))).toBeGreaterThan(0);
  const size = () => canvas.evaluate(el => {
    const rect=el.getBoundingClientRect(), area=el.closest("main")!.getBoundingClientRect();
    return [Math.abs(rect.width-area.width),Math.abs(rect.height-area.height)];
  });
  await expect.poll(size).toEqual([0,0]);
  await capture(page,"orbit");
  const tools=toolbar.getByRole("button",{name:"Tools",exact:true});
  const showTools=async()=>{ if(await tools.isVisible() && await tools.getAttribute("aria-expanded")==="false") await tools.click(); };
  await showTools();
  const floor=toolbar.getByRole("combobox",{name:"Floor",exact:true});
  await floor.selectOption("1");
  await expect(page.getByText(/floor only$/i)).toBeVisible();
  await showTools();
  await floor.selectOption({label:"Roof"});
  await expect(page.getByText("Roof only",{exact:true})).toBeVisible();
  if (shots) {
    await page.waitForTimeout(1300);
    await capture(page,"roof");
  }
  await showTools();
  await floor.selectOption("0");
  await toolbar.getByRole("button",{name:"Full screen 3D"}).click();
  await expect.poll(()=>canvas.evaluate(c=>[c.clientWidth,c.clientHeight])).toEqual([page.viewportSize()!.width,page.viewportSize()!.height]);
  await capture(page,"fullscreen");
  await toolbar.getByRole("button",{name:"Exit full screen"}).click();
  await expect.poll(size).toEqual([0,0]);
  await toolbar.getByRole("button",{name:"Walk inside"}).click();
  const map=page.locator('svg[aria-label^="Minimap"]');
  const marker=map.locator("g[transform]").last();
  await expect(marker).toBeAttached();
  await capture(page,"walk");
  const next = page.getByRole("button",{name:/Next action/});
  const primary = page.getByRole("group",{name:"Nearby actions"}).getByRole("button").first();
  await expect(next).toBeVisible();
  const first = await primary.innerText();
  await page.keyboard.press("q");
  await expect.poll(()=>primary.innerText()).not.toEqual(first);
  if (process.env.E2E_PROFILE) {
    const count=()=>canvas.evaluate(c=>Number(c.dataset.calls));
    const total=await count();
    const start=Date.now();
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(6000);
    await page.keyboard.up("ArrowRight");
    const frames=await count()-total;
    const seconds=(Date.now()-start)/1000;
    const resolution=await canvas.evaluate(c=>[(c as HTMLCanvasElement).width,(c as HTMLCanvasElement).height]);
    console.log("Walk turn",frames,"frames in",seconds,"s", (frames/seconds).toFixed(1),"fps",resolution);
    await page.waitForTimeout(4500);
    const idle=await count();
    await page.waitForTimeout(1600);
    const extra=await count()-idle;
    console.log("Stationary frames",extra);
    expect(extra).toBe(0);
    await page.getByRole("button",{name:/Main door/}).click();
  }
  const entry=await marker.getAttribute("transform");
  await page.keyboard.down("w");
  try { await expect.poll(()=>marker.getAttribute("transform")).not.toEqual(entry); }
  finally { await page.keyboard.up("w"); }
  const room=page.getByRole("combobox",{name:"Go to a room"});
  const bedrooms=await room.locator("option").evaluateAll(items=>items.map((el,i)=>/bed/i.test(el.textContent||"") ? i : -1).filter(i=>i>0));
  expect(bedrooms.length).toBeGreaterThan(0);
  await room.selectOption({index:bedrooms[0]});
  const actions=page.getByRole("group",{name:"Nearby actions"});
  await expect(actions).toBeVisible();
  await capture(page,"bedroom");
  const action=actions.getByRole("button").first();
  await expect(action).toContainText("Lie down");
  const before=await action.innerText();
  await page.keyboard.press("e");
  await expect.poll(()=>action.innerText()).not.toEqual(before);
  await expect(action).toContainText("Stand up");
  if (shots) {
    await page.waitForTimeout(1100);
    await capture(page,"lie");
  }
  await action.click();
  await expect(action).not.toContainText("Stand up");
  await page.getByRole("button",{name:/Upstairs/}).click();
  await expect(page.getByRole("button",{name:/Downstairs/})).toBeEnabled();
  await page.getByRole("button",{name:/Downstairs/}).click();
  await expect(page.getByRole("button",{name:/Downstairs/})).toBeDisabled();
  await toolbar.getByRole("button",{name:"Orbit",exact:true}).click();
  await showTools();
  await toolbar.getByRole("button",{name:/Guided tour/}).click();
  await page.getByRole("button",{name:"Pause",exact:true}).click();
  await page.getByRole("button",{name:"Exit tour",exact:true}).click();
  await page.setViewportSize({width:390,height:760});
  await expect.poll(size).toEqual([0,0]);
  await expect(tools).toBeVisible();
  await capture(page,"mobile");
  await showTools();
  await toolbar.getByRole("button",{name:/Display/}).click();
  await toolbar.getByLabel("Graphics").selectOption("light");
  await expect(toolbar.getByLabel("Cedar interiors")).toBeChecked();
  await tools.click();
  await mode.getByRole("button",{name:"2D",exact:true}).click();
  await expect(page.locator("[data-wall]").first()).toBeAttached();
  await expect(canvas).toHaveCount(0);
  await page.setViewportSize({width:1280,height:720});
  await page.locator('button[aria-haspopup="menu"]').first().click();
  await page.getByRole("menuitem",{name:/3D model/}).click();
  await expect(page.locator('main[aria-label="3D model"] canvas')).toBeVisible();
  await expect.poll(size).toEqual([0,0]);
  // Embedded/locked-down browsers can reject the fullscreen API.
  await page.evaluate(()=>{ HTMLElement.prototype.requestFullscreen=()=>Promise.reject(new Error("Unavailable")); });
  await toolbar.getByRole("button",{name:"Full screen 3D"}).click();
  await expect.poll(()=>canvas.evaluate(c=>[c.clientWidth,c.clientHeight])).toEqual([1280,720]);
  await page.keyboard.press("Escape");
  await expect.poll(size).toEqual([0,0]);
  await showTools();
  await toolbar.getByRole("button",{name:/Display/}).click();
  await toolbar.getByLabel("Graphics").selectOption("high");
  await expect(toolbar.getByLabel("Shadows")).toBeChecked();
  await toolbar.getByRole("button",{name:/Display/}).click();
  await expect.poll(()=>canvas.evaluate(c=>Number(c.dataset.calls))).toBeGreaterThan(0);
  await capture(page,"detail");
  expect(failures).toEqual([]);
});

test("service details collapse independently of 3D layers and X-ray", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await sample(page, true);
  const toolbar = page.getByRole("toolbar", { name: "3D tools" });
  const canvas = page.locator("main canvas").first();
  await expect(canvas).toBeVisible();
  await toolbar.getByRole("combobox", { name: "Floor", exact: true }).selectOption("0");
  await expect(page.getByText(/Ground floor only/i)).toBeVisible();
  if (shots) {
    await page.getByRole("button", { name: "Zoom out", exact: true }).click();
    await page.waitForTimeout(1000);
    await capture(page, "street-clockwise");
  }
  const services = toolbar.getByRole("button", { name: /^Services/ });
  const water = toolbar.getByRole("checkbox", { name: "Water", exact: true });
  const xray = toolbar.getByRole("checkbox", { name: /X-ray/ });
  const panel = page.getByRole("region", { name: "Services legend" });
  const hide = page.getByRole("button", { name: "Hide service details" });
  const show = page.getByRole("button", { name: "Show service details" });
  await services.click();
  await water.check();
  await services.click();
  await expect(panel.getByText("Water", { exact: true })).toBeVisible();
  await hide.click();
  await expect(panel).toBeHidden();
  await expect(show).toHaveAttribute("aria-expanded", "false");
  await services.click();
  await expect(water).toBeChecked();
  await expect(xray).toBeChecked();
  await toolbar.getByRole("button", { name: "Show all", exact: true }).click();
  await services.click();
  await toolbar.getByRole("button", { name: "Walk inside" }).click();
  await expect(page.locator('svg[aria-label^="Minimap"]')).toBeVisible();
  await expect(show).toBeVisible();
  await show.click();
  for (const label of ["AC & air", "Wiring", "Water", "Drainage", "Gas"]) {
    await expect(panel.getByText(label, { exact: true })).toBeVisible();
  }
  await capture(page, "services");
  await hide.focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeHidden();
  await expect(services).toContainText("5");
  await capture(page, "services-hidden");
  await show.click();
  await expect(panel).toBeVisible();
  await page.setViewportSize({ width: 390, height: 730 });
  await expect(hide).toBeInViewport();
  const map = page.locator('svg[aria-label^="Minimap"]');
  await expect.poll(async () => {
    const key = await panel.boundingBox(), mini = await map.boundingBox();
    return !!key && !!mini && key.y + key.height < mini.y;
  }).toBe(true);
  await capture(page, "services-mobile");
  await panel.getByText("Gas", { exact: true }).scrollIntoViewIfNeeded();
  await expect(hide).toBeInViewport();
  await hide.click();
  await expect(panel).toBeHidden();
  await show.click();
  await expect(panel).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 710 });
  await services.click();
  await toolbar.getByRole("button", { name: "Hide all", exact: true }).click();
  await expect(hide).toHaveCount(0);
  await expect(show).toHaveCount(0);
  await water.check();
  await services.click();
  await expect(panel).toBeVisible();
  await expect(canvas).toBeVisible();
  expect(errors).toEqual([]);
});

test("plot and 2D fullscreen keep the current editor and allow panel toggles", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await openProject(page);
  const menu = page.locator('button[aria-haspopup="menu"]').first();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await menu.click();
  await page.getByRole("menuitem", { name: /Plot and surroundings/ }).click();
  await button("Full screen plot").click();
  await button("Site tools").click();
  await button("Hide panels").click();
  await expect(page.getByRole("toolbar", { name: "Drawing tools" })).toBeVisible();
  await button("Exit full screen").click();
  await menu.click();
  await page.getByRole("menuitem", { name: /2D plans/ }).click();
  const wall = page.locator("[data-wall]").first();
  await expect(wall).toBeAttached();
  await button("Full screen plan").click();
  await button("Plan details").click();
  await button("Hide details").click();
  await expect(wall).toBeAttached();
  await button("Exit full screen").click();
  await expect(button("Full screen plan")).toBeVisible();
  expect(errors).toEqual([]);
});
