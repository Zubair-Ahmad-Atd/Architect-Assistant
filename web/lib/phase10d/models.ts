// Phase 10d: furniture models made of simple solids (rounded boxes, cylinders, balls), built in
// code so nothing has to be downloaded and every piece fits its 2D footprint exactly.
// Each model is drawn in the item's own frame (see Item3: x along the wall, y out into the room,
// back at -d/2, z up from the floor) and then turned and moved onto the plan.
// The solids come out as parts the 3D viewer already knows how to draw in batches
// (one instanced mesh per material and shape), so a whole furnished house is still a few dozen
// draw calls. Plain data, no three.js, so vitest can test it.

import type { MatKey, XPart } from "@/lib/phase10b/scene3dx";
import type { Item3 } from "./furniture3d";

export type Solid = "box" | "rbox" | "soft" | "cyl" | "sphere";

/** Colours of the furniture (the materials add the texture). */
export type Palette = {
  wood: string; woodDark: string; laminate: string; velvet: string; velvetDark: string; cushion: string;
  linen: string; duvet: string; metal: string; worktop: string; cabinet: string; car: string; rug: string; rugBorder: string;
};
export const PALETTE_SOFT: Palette = {
  wood: "#f4e6d4", woodDark: "#a58467", laminate: "#efe9dc", velvet: "#708b7f", velvetDark: "#536c65", cushion: "#c9a46a",
  linen: "#f4f1ea", duvet: "#809b8d", metal: "#48534f", worktop: "#3d4744", cabinet: "#e9e3d6", car: "#9aadaf", rug: "#2f6b4f", rugBorder: "#8a3b2f",
};
export const PALETTE_BRIGHT: Palette = {
  wood: "#ffffff", woodDark: "#8a6a50", laminate: "#f5f1e8", velvet: "#3e5c7a", velvetDark: "#2d435a", cushion: "#d9a441",
  linen: "#ffffff", duvet: "#c4553b", metal: "#2e3236", worktop: "#26292c", cabinet: "#f3efe7", car: "#b23a32", rug: "#2f6b4f", rugBorder: "#8a3b2f",
};

type P = { s: Solid; m: MatKey; col: string; c: [number, number, number]; z: [number, number, number]; yaw?: number; tiltX?: number; tiltY?: number };
// helper: a solid from x0..x1, y0..y1, z0..z1 in the item frame
const S = (s: Solid, m: MatKey, col: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
  extra: Partial<P> = {}): P => ({ s, m, col, c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], z: [x1 - x0, y1 - y0, z1 - z0], ...extra });

function legs(out: P[], w: number, d: number, inset: number, h: number, t: number, m: MatKey, col: string, round = false) {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const x = sx * (w / 2 - inset), y = sy * (d / 2 - inset);
    out.push(S(round ? "cyl" : "box", m, col, x - t / 2, x + t / 2, y - t / 2, y + t / 2, 0, h));
  }
}

// --------------------------------------------------------------------------- the models
function bed(it: Item3, c: Palette): P[] {
  const { w, d } = it, b = -d / 2, out: P[] = [];
  out.push(S("rbox", "fWood", c.wood, -w / 2, w / 2, b + 0.3, d / 2, 0.35, 1.2));                       // base
  legs(out, w, d - 0.3, 0.35, 0.4, 0.25, "fWood", c.woodDark);
  out[out.length - 4].c[1] += 0.15; out[out.length - 3].c[1] += 0.15; out[out.length - 2].c[1] += 0.15; out[out.length - 1].c[1] += 0.15;
  out.push(S("soft", "linen", c.linen, -w / 2 + 0.1, w / 2 - 0.1, b + 0.4, d / 2 - 0.08, 1.2, 1.95));     // mattress
  out.push(S("soft", "velvet", c.duvet, -w / 2 + 0.02, w / 2 - 0.02, b + 2.4, d / 2 + 0.02, 1.55, 2.08)); // duvet
  out.push(S("soft", "linen", c.linen, -w / 2 + 0.05, w / 2 - 0.05, b + 2.15, b + 2.75, 1.6, 2.12));      // folded sheet
  const two = w >= 5, pw = two ? w / 2 - 0.45 : w - 0.8;
  for (let i = 0; i < (two ? 2 : 1); i++) {
    const x0 = -w / 2 + 0.3 + i * (pw + 0.3);
    out.push(S("soft", "linen", c.linen, x0, x0 + pw, b + 0.55, b + 1.8, 1.9, 2.35, { tiltX: -0.22 }));   // pillows
  }
  out.push(S("soft", "velvet", c.velvetDark, -w / 2 - 0.15, w / 2 + 0.15, b, b + 0.38, 0.2, 4.1));       // headboard
  return out;
}

function sideTable(it: Item3, c: Palette): P[] {
  const { w, d } = it, out: P[] = [];
  out.push(S("rbox", "fWood", c.wood, -w / 2, w / 2, -d / 2, d / 2, 0.25, 1.75));
  out.push(S("box", "steel", c.metal, -w * 0.18, w * 0.18, d / 2 - 0.02, d / 2 + 0.03, 1.32, 1.38));          // drawer pull
  legs(out, w, d, 0.15, 0.25, 0.12, "fWood", c.woodDark);
  out.push(S("cyl", "ceramic", "#e8e2d4", -0.22, 0.22, -0.22, 0.22, 1.75, 2.15));                             // lamp base
  out.push(S("cyl", "steel", c.metal, -0.03, 0.03, -0.03, 0.03, 2.15, 2.65));
  out.push(S("cyl", "lampShade", "#fff3dc", -0.38, 0.38, -0.38, 0.38, 2.6, 3.15));                            // shade
  return out;
}

function wardrobe(it: Item3, c: Palette): P[] {
  const { w, d, h } = it, out: P[] = [];
  out.push(S("box", "furn", c.laminate, -w / 2, w / 2, -d / 2, d / 2 - 0.06, 0.25, h));
  out.push(S("box", "steel", c.metal, -w / 2 + 0.05, w / 2 - 0.05, -d / 2, d / 2 - 0.15, 0, 0.25));             // plinth
  const n = Math.max(2, Math.round(w / 2));
  for (let i = 0; i < n; i++) {
    const x0 = -w / 2 + (w * i) / n + 0.03, x1 = -w / 2 + (w * (i + 1)) / n - 0.03;
    out.push(S("box", "fWood", c.wood, x0, x1, d / 2 - 0.08, d / 2, 0.3, h - 0.05));                           // doors
    const hx = i % 2 ? x0 + 0.18 : x1 - 0.18;
    out.push(S("box", "steel", c.metal, hx - 0.03, hx + 0.03, d / 2, d / 2 + 0.07, h * 0.42, h * 0.62));        // handles
  }
  return out;
}

function sofa(it: Item3, c: Palette, seats = it.seats ?? 3): P[] {
  const { w, d } = it, b = -d / 2, out: P[] = [];
  const arm = Math.min(0.6, w * 0.12);
  out.push(S("rbox", "velvet", c.velvet, -w / 2, w / 2, b, d / 2 - 0.05, 0.35, 1.15));                        // base
  legs(out, w, d - 0.1, 0.3, 0.35, 0.14, "steel", c.metal, true);
  const sw = (w - 2 * arm) / seats;
  for (let i = 0; i < seats; i++) {
    const x0 = -w / 2 + arm + i * sw;
    out.push(S("soft", "velvet", c.velvet, x0 + 0.03, x0 + sw - 0.03, b + 0.75, d / 2, 1.1, 1.55));          // seat cushions
    out.push(S("soft", "velvet", c.velvet, x0 + 0.05, x0 + sw - 0.05, b + 0.05, b + 0.75, 1.25, 2.75, { tiltX: -0.12 })); // back
  }
  for (const sx of [-1, 1]) out.push(S("soft", "velvet", c.velvetDark, sx > 0 ? w / 2 - arm : -w / 2, sx > 0 ? w / 2 : -w / 2 + arm,
    b, d / 2, 0.4, 2.05));                                                                                      // arms
  if (seats >= 2) for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - arm - 0.65);
    out.push(S("soft", "velvet", c.cushion, x - 0.5, x + 0.5, b + 0.65, b + 0.95, 1.5, 2.45, { tiltX: -0.2 }));  // throw pillows
  }
  return out;
}

function table(it: Item3, c: Palette): P[] {
  const { w, d, h } = it, out: P[] = [];
  out.push(S("rbox", "fWood", c.wood, -w / 2, w / 2, -d / 2, d / 2, h - 0.12, h));
  out.push(S("box", "fWood", c.wood, -w / 2 + 0.25, w / 2 - 0.25, -d / 2 + 0.25, d / 2 - 0.25, 0.35, 0.42));  // lower shelf
  legs(out, w, d, 0.15, h - 0.12, 0.12, "steel", c.metal);
  out.push(S("cyl", "ceramic", "#e6dccb", -0.35, 0.35, -0.35, 0.35, h, h + 0.22));                           // bowl
  return out;
}

function tvUnit(it: Item3, c: Palette): P[] {
  const { w, d } = it, b = -d / 2, out: P[] = [];
  out.push(S("rbox", "fWood", c.wood, -w / 2, w / 2, b, d / 2, 0.3, 1.6));
  out.push(S("box", "steel", c.metal, -w / 2 + 0.1, w / 2 - 0.1, b + 0.05, d / 2 - 0.1, 0, 0.3));
  out.push(S("box", "fWood", c.woodDark, -w / 2 + 0.08, w / 2 - 0.08, d / 2 - 0.02, d / 2 + 0.01, 0.95, 0.99));
  const tw = Math.min(4.3, w * 0.82), th = (tw * 9) / 16;
  out.push(S("box", "steel", c.metal, -0.5, 0.5, b + 0.25, b + 0.75, 1.6, 1.66));                              // stand
  out.push(S("box", "steel", "#1b1d1f", -0.08, 0.08, b + 0.45, b + 0.55, 1.66, 2.0));
  out.push(S("box", "screen", "#0e1114", -tw / 2, tw / 2, b + 0.42, b + 0.58, 1.95, 1.95 + th));             // TV
  return out;
}

function diningTable(it: Item3, c: Palette): P[] {
  const { w, d, h } = it, out: P[] = [];
  out.push(S("rbox", "fWood", c.wood, -w / 2, w / 2, -d / 2, d / 2, h - 0.15, h));
  legs(out, w, d, 0.3, h - 0.15, 0.22, "fWood", c.woodDark);
  out.push(S("cyl", "ceramic", "#efe7d8", -0.45, 0.45, -0.45, 0.45, h, h + 0.18));                           // fruit bowl
  for (const [x, col] of [[-0.12, "#d8913a"], [0.15, "#b8352c"], [0, "#c9b23a"]] as [number, string][]) {
    out.push(S("sphere", "fruit", col, x - 0.14, x + 0.14, -0.14 + x / 2, 0.14 + x / 2, h + 0.15, h + 0.43));
  }
  return out;
}

function chair(it: Item3, c: Palette): P[] {
  const out: P[] = [];
  const w = 1.45, d = 1.45, b = -d / 2;
  // the chair's back is away from the table: its front (+y) faces the table
  out.push(S("soft", "velvet", c.velvet, -w / 2 + 0.05, w / 2 - 0.05, b + 0.1, d / 2 - 0.05, 1.45, 1.68));
  out.push(S("soft", "velvet", c.velvetDark, -w / 2 + 0.08, w / 2 - 0.08, b + 0.02, b + 0.24, 1.7, 3.15, { tiltX: -0.08 }));
  legs(out, w, d, 0.16, 1.45, 0.1, "fWood", c.woodDark);
  return out;
}

function armchair(it: Item3, c: Palette): P[] {
  return sofa({ ...it, w: Math.min(it.w, 2.7), d: Math.min(it.d, 2.7) }, c, 1);
}

function counter(it: Item3, c: Palette): P[] {
  const { w, d } = it, b = -d / 2, out: P[] = [];
  const top = 2.9;
  out.push(S("box", "steel", "#2b2f31", -w / 2, w / 2, b, d / 2 - 0.25, 0, 0.35));                              // toe kick
  out.push(S("box", "furn", c.cabinet, -w / 2, w / 2, b, d / 2 - 0.05, 0.35, top - 0.13));
  const n = Math.max(1, Math.round(w / 1.6));
  for (let i = 0; i < n; i++) {                                                                                  // door gaps + handles
    const x0 = -w / 2 + (w * i) / n;
    if (i) out.push(S("box", "steel", "#2b2f31", x0 - 0.015, x0 + 0.015, d / 2 - 0.06, d / 2 - 0.03, 0.4, top - 0.2));
    out.push(S("box", "steel", c.metal, x0 + 0.25, x0 + (w / n) - 0.25, d / 2 - 0.05, d / 2 + 0.03, top - 0.45, top - 0.4));
  }
  out.push(S("box", "stoneTop", c.worktop, -w / 2 - 0.02, w / 2 + 0.02, b, d / 2 + 0.06, top - 0.13, top));     // worktop
  if (it.stove) {
    const [a, e] = it.stove;
    out.push(S("box", "screen", "#111416", a, e, b + 0.25, d / 2 - 0.2, top, top + 0.03));                        // hob glass
    const mx = (a + e) / 2, hw = (e - a) / 4;
    for (const [x, y] of [[mx - hw, -0.35], [mx + hw, -0.35], [mx - hw, 0.35], [mx + hw, 0.35]]) {
      out.push(S("cyl", "steel", "#5a5f63", x - 0.27, x + 0.27, y - 0.27, y + 0.27, top + 0.03, top + 0.07));
    }
    out.push(S("box", "steel", "#c9ccce", a + 0.1, e - 0.1, b + 0.1, b + 1.2, 5.6, 6.3));                          // hood
  }
  if (it.sink) {
    const [a, e] = it.sink;
    out.push(S("box", "steel", "#aeb4b8", a, e, b + 0.35, d / 2 - 0.3, top - 0.02, top + 0.01));                  // sink
    out.push(S("box", "steel", "#7d8488", a + 0.15, e - 0.15, b + 0.48, d / 2 - 0.42, top - 0.01, top + 0.015));
    const mx = (a + e) / 2;
    out.push(S("cyl", "steel", "#c9ccce", mx - 0.06, mx + 0.06, b + 0.12, b + 0.24, top, top + 1.0));             // tap
    out.push(S("box", "steel", "#c9ccce", mx - 0.04, mx + 0.04, b + 0.12, b + 0.6, top + 0.92, top + 1.0));
  }
  return out;
}

function wc(it: Item3): P[] {
  const { d } = it, b = -d / 2, out: P[] = [];
  out.push(S("rbox", "ceramic", "#ffffff", -0.65, 0.65, b + 0.02, b + 0.55, 1.4, 2.75));                          // cistern
  out.push(S("rbox", "ceramic", "#ffffff", -0.42, 0.42, b + 0.5, b + 1.9, 0, 1.15));                              // pedestal
  out.push(S("sphere", "ceramic", "#ffffff", -0.62, 0.62, b + 0.6, b + 2.3, 0.75, 1.45));                         // bowl
  out.push(S("soft", "ceramic", "#f4f4f2", -0.64, 0.64, b + 0.55, b + 2.3, 1.38, 1.5));                           // seat
  out.push(S("cyl", "steel", "#c9ccce", -0.12, 0.12, b + 0.18, b + 0.42, 2.75, 2.8));                            // flush button
  return out;
}

function basin(it: Item3, c: Palette): P[] {
  const { w, d } = it, b = -d / 2, out: P[] = [];
  out.push(S("rbox", "fWood", c.wood, -w / 2, w / 2, b, d / 2, 0.6, 2.65));                                     // vanity
  out.push(S("rbox", "ceramic", "#ffffff", -w / 2 + 0.02, w / 2 - 0.02, b, d / 2 + 0.02, 2.65, 2.85));            // top
  out.push(S("sphere", "steel", "#d8dcdf", -0.55, 0.55, b + 0.35, b + 1.15, 2.72, 2.88));                         // bowl
  out.push(S("cyl", "steel", "#c9ccce", -0.05, 0.05, b + 0.1, b + 0.2, 2.85, 3.45));                            // tap
  out.push(S("box", "steel", "#c9ccce", -0.04, 0.04, b + 0.1, b + 0.45, 3.38, 3.45));
  out.push(S("box", "mirror", "#ffffff", -w / 2 + 0.05, w / 2 - 0.05, b - 0.04, b + 0.02, 3.8, 6.0));            // mirror
  out.push(S("box", "steel", c.metal, -w / 2, w / 2, b - 0.05, b + 0.03, 3.72, 3.8));
  return out;
}

function shower(it: Item3): P[] {
  const { w, d } = it, b = -d / 2, out: P[] = [];
  out.push(S("rbox", "ceramic", "#f1f3f3", -w / 2, w / 2, b, d / 2, 0, 0.18));                                   // tray
  out.push(S("cyl", "steel", "#8d9397", -0.15, 0.15, -0.15, 0.15, 0.17, 0.19));                                  // drain
  const open = it.open ?? ["front"];
  const H = 6.5;
  if (open.includes("front")) out.push(S("box", "glass", "#ffffff", -w / 2, w / 2, d / 2 - 0.04, d / 2, 0.18, H));
  if (open.includes("left")) out.push(S("box", "glass", "#ffffff", -w / 2, -w / 2 + 0.04, b, d / 2, 0.18, H));
  if (open.includes("right")) out.push(S("box", "glass", "#ffffff", w / 2 - 0.04, w / 2, b, d / 2, 0.18, H));
  out.push(S("cyl", "steel", "#c9ccce", -0.05, 0.05, b + 0.02, b + 0.12, 3.2, 6.6));                             // riser
  out.push(S("cyl", "steel", "#c9ccce", -0.35, 0.35, b + 0.3, b + 1.0, 6.45, 6.55));                             // head
  out.push(S("box", "steel", "#c9ccce", -0.04, 0.04, b + 0.05, b + 0.55, 6.5, 6.56));
  return out;
}

function car(it: Item3, c: Palette): P[] {
  const { w, d } = it, out: P[] = [];
  const cw = Math.min(w, 6), cl = Math.min(d, 14.5), hw = cw / 2, hl = cl / 2;
  out.push(S("rbox", "paint", c.car, -hw, hw, -hl, hl, 0.75, 2.55));                                            // body
  out.push(S("soft", "carGlass", "#1c2328", -hw + 0.35, hw - 0.35, -hl * 0.55, hl * 0.32, 2.4, 4.1));            // cabin glass
  out.push(S("rbox", "paint", c.car, -hw + 0.45, hw - 0.45, -hl * 0.45, hl * 0.22, 4.0, 4.25));                  // roof
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const x = sx * (hw - 0.38), y = sy * (hl - 2.4);
    out.push(S("cyl", "rubber", "#1a1b1c", x - 0.35, x + 0.35, y - 1.05, y + 1.05, 0, 2.1, { tiltY: Math.PI / 2, z: [2.1, 2.1, 0.7], c: [x, y, 1.05] }));
    out.push(S("cyl", "steel", "#b7bcc0", x - 0.37, x + 0.37, y - 0.6, y + 0.6, 0.45, 1.65, { tiltY: Math.PI / 2, z: [1.2, 1.2, 0.74], c: [x, y, 1.05] }));
  }
  for (const sx of [-1, 1]) {
    out.push(S("box", "lamp", "#fff6d8", sx * (hw - 0.9) - 0.45, sx * (hw - 0.9) + 0.45, hl - 0.04, hl + 0.03, 1.9, 2.25));   // head lamps
    out.push(S("box", "tail", "#c0392b", sx * (hw - 0.8) - 0.4, sx * (hw - 0.8) + 0.4, -hl - 0.03, -hl + 0.04, 1.95, 2.3));    // tail lamps
  }
  out.push(S("box", "steel", "#2a2d30", -hw + 0.6, hw - 0.6, hl - 0.03, hl + 0.04, 1.0, 1.55));                 // grille
  return out;
}

function prayerMat(it: Item3, c: Palette): P[] {
  const { w, d } = it;
  return [
    S("box", "fabric", c.rugBorder, -w / 2, w / 2, -d / 2, d / 2, 0, 0.03),
    S("box", "fabric", c.rug, -w / 2 + 0.2, w / 2 - 0.2, -d / 2 + 0.2, d / 2 - 0.2, 0.03, 0.04),
    S("box", "fabric", "#d9b45a", -w / 2 + 0.55, w / 2 - 0.55, -d / 2 + 0.35, -d / 2 + 0.75, 0.04, 0.045),
  ];
}

function shelves(it: Item3, c: Palette): P[] {
  const { w, d, h } = it, out: P[] = [];
  for (const sx of [-1, 1]) out.push(S("box", "steel", c.metal, sx * w / 2 - 0.06, sx * w / 2 + 0.06, -d / 2, d / 2, 0, h));
  const n = 5;
  let seed = 3;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const cols = ["#c8b28e", "#9fb2a3", "#d9cdb8", "#8e7a62", "#b8c4c9"];
  for (let i = 0; i < n; i++) {
    const z = 0.3 + (i * (h - 0.6)) / (n - 1);
    out.push(S("box", "fWood", c.wood, -w / 2 + 0.06, w / 2 - 0.06, -d / 2, d / 2, z, z + 0.08));
    if (i === n - 1) break;
    let x = -w / 2 + 0.2;
    while (x < w / 2 - 0.8) {
      const bw = 0.5 + r() * 0.6, bh = 0.5 + r() * 0.6;
      out.push(S("rbox", "fabric", cols[Math.floor(r() * cols.length)], x, x + bw, -d / 2 + 0.15, d / 2 - 0.2, z + 0.08, z + 0.08 + bh));
      x += bw + 0.15 + r() * 0.3;
    }
  }
  return out;
}

const MODELS: Record<string, (it: Item3, c: Palette) => P[]> = {
  bed, "side table": sideTable, wardrobe, sofa: (it, c) => sofa(it, c), armchair, table, "tv unit": tvUnit,
  "dining table": diningTable, "dining chair": chair, counter, wc, basin, shower, car, "prayer mat": prayerMat, shelves,
};

/** Every solid of every item, moved and turned onto the plan, ready to draw in batches. */
export function furnitureParts(items: Item3[], pal: Palette = PALETTE_SOFT): (XPart & { shape: Solid })[] {
  const out: (XPart & { shape: Solid })[] = [];
  for (const it of items) {
    const make = MODELS[it.type];
    if (!make) continue;
    const c = Math.cos(it.yaw), s = Math.sin(it.yaw);
    make(it, pal).forEach((p, k) => {
      const [lx, ly, lz] = p.c;
      out.push({
        id: `${it.id}-${k}`, kind: "furniture", mat: p.m, level: it.level, ref: it.room, color: p.col, shape: p.s,
        c: [it.x + lx * c - ly * s, it.y + lx * s + ly * c, it.z + lz], s: [...p.z] as [number, number, number],
        yaw: it.yaw + (p.yaw ?? 0), tiltX: p.tiltX, tiltY: p.tiltY,
      });
    });
  }
  return out;
}

/** Model names (for tests and the help text). */
export const MODEL_TYPES = Object.keys(MODELS);
