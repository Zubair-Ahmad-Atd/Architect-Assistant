// Plotwise interactive house: an isometric cut-away of a 30 x 60 ft plot.
// Click a piece of furniture to select it, drag it to move it (it snaps to
// 3 inches and stays inside the house), R or the chip button turns it.
// Drawn with three.js, but only when something changes: no animation loop,
// so it costs nothing while the visitor just reads the page.
import * as THREE from "three";

export type PlanItemInfo = { id: string; name: string; w: number; d: number };
export type PlanOptions = {
  /** Called when the selection changes (null = nothing selected). */
  onSelect?: (item: PlanItemInfo | null) => void;
};

// ---------- palette (pastel, with ink outlines)
const COL = {
  ink: "#353643",
  slab: "#f7f5f2",
  wall: "#eeeae4",
  hall: "#f3f0eb",
  living: "#dde7fb",
  bed1: "#f1ecf7",
  bed2: "#e9f0fb",
  kitchen: "#dcf3ef",
  bath: "#e3eef9",
  paving: "#ede6de",
  lawn: "#dbe9d2",
  peach: "#f5cfb6",
  peachDark: "#e9b597",
  cream: "#fbf8f4",
  lilac: "#e6d3f6",
  blue: "#6e9cf3",
  blueSoft: "#cddfff",
  mint: "#bfe9e2",
  glass: "#9ec4f6",
  dark: "#4b4f5e",
  leaf: "#9cc79a",
  select: "#c8371e",
};

// ---------- the plan, in feet. x: left to right, z: back (0) to front (60)
const PLOT = { w: 30, d: 60 };
const HOUSE = { x0: 3, x1: 27, z0: 5, z1: 47 };
const WALL_H = 7.5;
const T = 0.6; // wall thickness
const INSIDE = { x0: HOUSE.x0 + T / 2, x1: HOUSE.x1 - T / 2, z0: HOUSE.z0 + T / 2, z1: HOUSE.z1 - T / 2 };
const PORCH = { x0: 3.5, x1: 26.5, z0: 48, z1: 59.5 };

// Floors per room [x0, z0, x1, z1, colour, planks?]
const FLOORS: [number, number, number, number, string, boolean][] = [
  [3, 5, 13, 18, COL.bed1, false],
  [13, 5, 27, 18, COL.bed2, false],
  [3, 18, 8, 27, COL.bath, false],
  [8, 18, 16, 27, COL.hall, false],
  [16, 18, 27, 27, COL.kitchen, false],
  [3, 27, 27, 47, COL.living, true],
];
// Wall pieces [x0, z0, x1, z1]; gaps are doors.
const WALLS: [number, number, number, number][] = [
  // outside
  [3, 5, 3, 47], [27, 5, 27, 47],
  [3, 5, 4.5, 5], [11.5, 5, 15.5, 5], [24, 5, 27, 5], // back wall, windows between
  [3, 47, 5, 47], [19, 47, 21.5, 47], // front: glass between, door 21.5..24.5
  [24.5, 47, 27, 47],
  // inside
  [3, 18, 9.5, 18], [12.5, 18, 13.5, 18], [16.5, 18, 27, 18],
  [13, 5, 13, 18],
  [8, 18, 8, 23.5], [8, 26.3, 8, 27], [3, 27, 8, 27],
  [16, 18, 16, 24],
];
// Glass [x0, z0, x1, z1]
const GLASS: [number, number, number, number][] = [
  [4.5, 5, 11.5, 5], [15.5, 5, 24, 5], [5, 47, 19, 47], [3, 31, 3, 42], [27, 33, 27, 42],
];

type Box = [w: number, h: number, d: number, x: number, y: number, z: number, color: string, opacity?: number];
type ItemDef = {
  id: string; name: string; w: number; d: number; x: number; z: number; rot?: number;
  area?: "house" | "porch"; boxes: Box[]; round?: [r: number, x: number, y: number, z: number, color: string][];
};

// Chairs around a table, as boxes
function chairs(n: number, tw: number, td: number): Box[] {
  const out: Box[] = [];
  const per = n / 2;
  for (let i = 0; i < per; i++) {
    const x = -tw / 2 + (tw / per) * (i + 0.5);
    out.push([1.4, 1.5, 1.4, x, 0, -td / 2 - 0.9, COL.cream], [1.4, 1.5, 1.4, x, 0, td / 2 + 0.9, COL.cream]);
  }
  return out;
}
const plant = (id: string, x: number, z: number): ItemDef => ({
  id, name: "Plant", w: 1.4, d: 1.4, x, z,
  boxes: [[1.4, 1.4, 1.4, 0, 0, 0, COL.peachDark]],
  round: [[1.15, 0, 2.4, 0, COL.leaf]],
});

const ITEMS: ItemDef[] = [
  // Bedroom 1
  { id: "bed1", name: "Queen bed", w: 5.2, d: 7, x: 7.6, z: 9.4, boxes: [
    [5.2, 1.1, 6.6, 0, 0, 0.2, COL.cream], [5, 0.55, 5.4, 0, 1.1, 0.7, COL.lilac],
    [1.9, 0.4, 1.1, -1.2, 1.1, -2.4, COL.cream], [1.9, 0.4, 1.1, 1.2, 1.1, -2.4, COL.cream],
    [5.2, 3, 0.5, 0, 0, -3.25, COL.peach]] },
  { id: "side1", name: "Side table", w: 1.6, d: 1.6, x: 4.1, z: 6.4, boxes: [[1.6, 1.8, 1.6, 0, 0, 0, COL.peach]] },
  { id: "ward1", name: "Wardrobe", w: 2, d: 5.5, x: 11.7, z: 13.8, boxes: [[2, 6.5, 5.5, 0, 0, 0, "#efe1d6"]] },
  // Bedroom 2
  { id: "bed2", name: "Single bed", w: 3.8, d: 6.8, x: 23.9, z: 9.2, boxes: [
    [3.8, 1.1, 6.4, 0, 0, 0.2, COL.cream], [3.6, 0.55, 5.2, 0, 1.1, 0.7, COL.blueSoft],
    [2.4, 0.4, 1.1, 0, 1.1, -2.3, COL.cream], [3.8, 3, 0.5, 0, 0, -3.15, COL.peach]] },
  { id: "desk2", name: "Study desk", w: 4.5, d: 2.2, x: 16.5, z: 6.6, boxes: [
    [4.5, 0.3, 2.2, 0, 2.3, 0, COL.peach], [0.3, 2.3, 2.2, -2.1, 0, 0, COL.peachDark], [0.3, 2.3, 2.2, 2.1, 0, 0, COL.peachDark],
    [1.5, 1.5, 1.5, 0, 0, 1.6, COL.blue]] },
  // Bath
  { id: "wc", name: "WC", w: 1.6, d: 2.4, x: 4.4, z: 25.2, boxes: [[1.5, 1.4, 1.9, 0, 0, 0.2, COL.cream], [1.6, 2.4, 0.6, 0, 0, -0.9, COL.cream]] },
  { id: "basin", name: "Basin", w: 2, d: 1.5, x: 6.6, z: 19.4, boxes: [[2, 2.8, 1.5, 0, 0, 0, COL.mint]] },
  // Kitchen
  { id: "fridge", name: "Fridge", w: 2.8, d: 2.6, x: 17.8, z: 19.9, boxes: [[2.8, 6.2, 2.6, 0, 0, 0, COL.mint]] },
  { id: "island", name: "Kitchen island", w: 5.5, d: 2.6, x: 21, z: 24.6, boxes: [[5.5, 3, 2.6, 0, 0, 0, COL.mint], [5.7, 0.2, 2.8, 0, 3, 0, COL.cream]] },
  // Living + dining
  { id: "dining", name: "Dining set", w: 7.2, d: 6.4, x: 21.6, z: 31.6, boxes: [[6, 2.5, 3.2, 0, 0, 0, COL.peach], ...chairs(6, 6, 3.2)] },
  { id: "rug", name: "Rug", w: 10, d: 7, x: 10.2, z: 38.6, boxes: [[10, 0.1, 7, 0, 0, 0, "#f8dcc9"]] },
  { id: "sofa", name: "Sofa", w: 7.5, d: 3.2, x: 10.2, z: 43.9, boxes: [
    [7.5, 1.4, 3.2, 0, 0, 0, COL.blue], [7.5, 2.7, 0.8, 0, 0, 1.2, COL.blue],
    [0.7, 2, 3.2, -3.4, 0, 0, COL.blue], [0.7, 2, 3.2, 3.4, 0, 0, COL.blue]] },
  { id: "chair1", name: "Armchair", w: 3, d: 3, x: 4.8, z: 37.2, rot: -Math.PI / 2, boxes: [
    [3, 1.4, 3, 0, 0, 0, COL.blue], [3, 2.7, 0.7, 0, 0, 1.15, COL.blue], [0.6, 2, 3, -1.2, 0, 0, COL.blue], [0.6, 2, 3, 1.2, 0, 0, COL.blue]] },
  { id: "chair2", name: "Armchair", w: 3, d: 3, x: 15.6, z: 37.2, rot: Math.PI / 2, boxes: [
    [3, 1.4, 3, 0, 0, 0, COL.blue], [3, 2.7, 0.7, 0, 0, 1.15, COL.blue], [0.6, 2, 3, -1.2, 0, 0, COL.blue], [0.6, 2, 3, 1.2, 0, 0, COL.blue]] },
  { id: "coffee", name: "Coffee table", w: 3.6, d: 2.2, x: 10.2, z: 38.4, boxes: [[3.6, 1.3, 2.2, 0, 0, 0, COL.peach]] },
  { id: "tv", name: "TV unit", w: 6, d: 1.5, x: 10.2, z: 28.2, boxes: [[6, 1.6, 1.5, 0, 0, 0, COL.cream], [4.4, 2.6, 0.2, 0, 1.6, 0, COL.dark]] },
  plant("plant1", 25.5, 45.4),
  plant("plant2", 4.6, 29),
  // Porch
  { id: "car", name: "Car", w: 6.2, d: 14, x: 8.5, z: 53.6, area: "porch", boxes: [
    [6.2, 2.2, 14, 0, 0.7, 0, "#a9c4ec"], [5.4, 1.9, 7, 0, 2.9, -0.6, "#d9e7fb"],
    [0.6, 1.4, 1.4, -2.9, 0, -4.4, COL.dark], [0.6, 1.4, 1.4, 2.9, 0, -4.4, COL.dark],
    [0.6, 1.4, 1.4, -2.9, 0, 4.4, COL.dark], [0.6, 1.4, 1.4, 2.9, 0, 4.4, COL.dark]] },
  { ...plant("plant3", 24.8, 50.2), area: "porch" },
];

export function createPlanPlayground(canvas: HTMLCanvasElement, overlay: HTMLElement, opts: PlanOptions = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#ffffff", "#e9e4dc", 2.1));
  const sun = new THREE.DirectionalLight("#ffffff", 1.3);
  sun.position.set(-30, 60, 40);
  scene.add(sun);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -500, 500);
  const CENTER = new THREE.Vector3(PLOT.w / 2, 0, PLOT.d / 2 + 1);
  // Wide boxes look from the side so the long plot runs across; tall ones look from the front.
  function aim(wide: boolean) {
    camera.position.copy(CENTER).add(wide ? new THREE.Vector3(92, 96, 44) : new THREE.Vector3(30, 100, 78));
    camera.lookAt(CENTER);
  }
  aim(true);

  // ---------- shared geometry and materials
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const unitEdges = new THREE.EdgesGeometry(unit);
  const mats = new Map<string, THREE.Material>();
  const mat = (c: string, opacity = 1) => {
    const k = c + opacity;
    if (!mats.has(k)) mats.set(k, new THREE.MeshLambertMaterial({ color: c, transparent: opacity < 1, opacity, depthWrite: opacity === 1 }));
    return mats.get(k)!;
  };
  const inkMat = new THREE.LineBasicMaterial({ color: COL.ink });
  const selMat = new THREE.LineBasicMaterial({ color: COL.select });
  const hoverMat = new THREE.LineBasicMaterial({ color: "#7d6f68" });

  // A box from its centre-bottom (x, y, z), with ink outline.
  function box(parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, c: string, opacity = 1) {
    const m = new THREE.Mesh(unit, typeof c === "string" ? mat(c, opacity) : c);
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    const e = new THREE.LineSegments(unitEdges, inkMat);
    m.add(e);
    parent.add(m);
    return m;
  }

  // ---------- ground shadow, slab, paving, lawn, floors
  const shadowTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    grd.addColorStop(0, "rgba(60,60,80,0.32)");
    grd.addColorStop(1, "rgba(60,60,80,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(PLOT.w * 1.9, PLOT.d * 1.35, 1);
  shadow.position.set(PLOT.w / 2 - 4, -1.3, PLOT.d / 2 - 4);
  scene.add(shadow);

  box(scene, PLOT.w, 1, PLOT.d, PLOT.w / 2, -1, PLOT.d / 2, COL.slab);
  box(scene, 12, 0.08, 12.6, 9.5, 0, 53.6, COL.paving);
  box(scene, 10.5, 0.08, 12.6, 21.3, 0, 53.6, COL.lawn);
  box(scene, 3.4, 0.12, 4, 23, 0, 49, COL.paving); // step to the door

  const plankTex = (() => {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = "rgba(110,140,200,0.28)";
    g.fillRect(0, 0, 64, 2);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  for (const [x0, z0, x1, z1, c, planks] of FLOORS) {
    const w = x1 - x0;
    const d = z1 - z0;
    if (planks) {
      const t = plankTex.clone();
      t.repeat.set(1, d / 1.2);
      t.needsUpdate = true;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ color: c, map: t }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x0 + w / 2, 0.06, z0 + d / 2);
      scene.add(m);
    } else {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(c));
      m.rotation.x = -Math.PI / 2;
      m.position.set(x0 + w / 2, 0.06, z0 + d / 2);
      scene.add(m);
    }
  }

  // ---------- walls and glass. The two outside walls facing the camera are
  // cut low, like an architect's cut-away, so every room can be seen.
  const CUT = 2.6;
  const isCut = (x0: number, z0: number, x1: number, z1: number) => (z0 === z1 && z0 === HOUSE.z1) || (x0 === x1 && x0 === HOUSE.x1);
  for (const [x0, z0, x1, z1] of WALLS) {
    const horiz = z0 === z1;
    const len = horiz ? x1 - x0 : z1 - z0;
    const h = isCut(x0, z0, x1, z1) ? CUT : WALL_H;
    if (horiz) box(scene, len + T, h, T, (x0 + x1) / 2, 0, z0, COL.wall);
    else box(scene, T, h, len + T, x0, 0, (z0 + z1) / 2, COL.wall);
  }
  for (const [x0, z0, x1, z1] of GLASS) {
    const horiz = z0 === z1;
    const len = horiz ? x1 - x0 : z1 - z0;
    const h = isCut(x0, z0, x1, z1) ? CUT - 0.4 : WALL_H - 0.6;
    const g = horiz ? box(scene, len, h, 0.25, (x0 + x1) / 2, 0, z0, COL.glass, 0.4)
      : box(scene, 0.25, h, len, x0, 0, (z0 + z1) / 2, COL.glass, 0.4);
    g.renderOrder = 2;
    // mullions every ~3.5 ft
    const n = Math.max(1, Math.round(len / 3.5));
    for (let i = 1; i < n; i++) {
      const p = i / n;
      if (horiz) box(scene, 0.15, h, 0.3, x0 + (x1 - x0) * p, 0, z0, COL.wall);
      else box(scene, 0.3, h, 0.15, x0, 0, z0 + (z1 - z0) * p, COL.wall);
    }
  }

  // ---------- fixed fittings: kitchen counters, stove, sink, stairs, shower
  box(scene, 2.3, 3, 9, 25.55, 0, 22.5, COL.mint);
  box(scene, 7.6, 3, 2.3, 20.9, 0, 19.45, COL.mint);
  box(scene, 1.6, 0.06, 2, 25.55, 3, 21, COL.dark);
  box(scene, 1.4, 0.06, 1.4, 25.55, 3, 25.4, "#cfd8e6");
  for (let i = 0; i < 9; i++) box(scene, 3.2, 0.8 * (i + 1), 1, 10.2, 0, 26.3 - i, "#f2e6db");
  box(scene, 4.2, 0.3, 3.6, 5.3, 0, 20.4, COL.blueSoft);

  // ---------- movable items
  type Item = { def: ItemDef; group: THREE.Group; edges: THREE.LineSegments[]; rot: number };
  const items: Item[] = ITEMS.map((def) => {
    const group = new THREE.Group();
    group.position.set(def.x, 0.07, def.z);
    group.rotation.y = def.rot ?? 0;
    for (const [w, h, d, x, y, z, c, o] of def.boxes) box(group, w, h, d, x, y, z, c, o ?? 1);
    for (const [r, x, y, z, c] of def.round ?? []) {
      const s = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat(c));
      s.position.set(x, y, z);
      s.add(new THREE.LineSegments(new THREE.EdgesGeometry(s.geometry), inkMat));
      group.add(s);
    }
    group.userData.itemId = def.id;
    scene.add(group);
    const edges: THREE.LineSegments[] = [];
    group.traverse((o) => { if (o instanceof THREE.LineSegments) edges.push(o); });
    return { def, group, edges, rot: def.rot ?? 0 };
  });
  const byId = new Map(items.map((i) => [i.def.id, i]));

  // ---------- red dimension lines with HTML labels
  const red = new THREE.LineBasicMaterial({ color: "#d9483a" });
  type Dim = { line: THREE.LineSegments; a: THREE.Vector3; b: THREE.Vector3; label: HTMLDivElement };
  function makeDim(cls: string): Dim {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(new Array(18).fill(0), 3));
    const line = new THREE.LineSegments(geo, red);
    line.frustumCulled = false;
    line.renderOrder = 3;
    scene.add(line);
    const label = document.createElement("div");
    label.className = cls;
    overlay.appendChild(label);
    return { line, a: new THREE.Vector3(), b: new THREE.Vector3(), label };
  }
  function setDim(dim: Dim, a: THREE.Vector3, b: THREE.Vector3, text: string, tick = 1) {
    dim.a.copy(a);
    dim.b.copy(b);
    const dir = b.clone().sub(a).normalize();
    const n = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(tick);
    const p = dim.line.geometry.getAttribute("position") as THREE.BufferAttribute;
    const pts = [a, b, a.clone().add(n), a.clone().sub(n), b.clone().add(n), b.clone().sub(n)];
    pts.forEach((v, i) => p.setXYZ(i, v.x, v.y, v.z));
    p.needsUpdate = true;
    dim.label.textContent = text;
    dim.line.visible = true;
    dim.label.style.display = "";
  }
  const hideDim = (d: Dim) => { d.line.visible = false; d.label.style.display = "none"; };
  const plotW = makeDim("pp-dim");
  const plotD = makeDim("pp-dim");
  setDim(plotW, new THREE.Vector3(0, 0, PLOT.d + 3.5), new THREE.Vector3(PLOT.w, 0, PLOT.d + 3.5), `${PLOT.w} ft`);
  setDim(plotD, new THREE.Vector3(PLOT.w + 3.5, 0, 0), new THREE.Vector3(PLOT.w + 3.5, 0, PLOT.d), `${PLOT.d} ft`);
  const liveX = makeDim("pp-dim pp-live");
  const liveZ = makeDim("pp-dim pp-live");
  hideDim(liveX);
  hideDim(liveZ);

  // ---------- selection chip
  const chip = document.createElement("div");
  chip.className = "pp-chip";
  chip.style.display = "none";
  const chipText = document.createElement("span");
  const turn = document.createElement("button");
  turn.type = "button";
  turn.textContent = "Turn";
  turn.setAttribute("aria-label", "Turn the selected item 90 degrees");
  chip.append(chipText, turn);
  overlay.appendChild(chip);

  // ---------- state
  let selected: Item | null = null;
  let hovered: Item | null = null;
  let dragging = false;
  const dragOffset = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();

  const footprint = (it: Item) => {
    const turned = Math.round(it.rot / (Math.PI / 2)) % 2 !== 0;
    return turned ? { w: it.def.d, d: it.def.w } : { w: it.def.w, d: it.def.d };
  };
  function clampItem(it: Item) {
    const a = it.def.area === "porch" ? PORCH : INSIDE;
    const f = footprint(it);
    const p = it.group.position;
    p.x = THREE.MathUtils.clamp(p.x, a.x0 + f.w / 2, a.x1 - f.w / 2);
    p.z = THREE.MathUtils.clamp(p.z, a.z0 + f.d / 2, a.z1 - f.d / 2);
  }
  function paintEdges() {
    for (const it of items) {
      const m = it === selected ? selMat : it === hovered ? hoverMat : inkMat;
      for (const e of it.edges) e.material = m;
    }
  }
  function updateLive() {
    if (!selected) {
      hideDim(liveX);
      hideDim(liveZ);
      return;
    }
    const a = selected.def.area === "porch" ? PORCH : INSIDE;
    const f = footprint(selected);
    const p = selected.group.position;
    const left = p.x - f.w / 2 - a.x0;
    const right = a.x1 - (p.x + f.w / 2);
    const back = p.z - f.d / 2 - a.z0;
    const front = a.z1 - (p.z + f.d / 2);
    const y = 0.2;
    const fmt = (v: number) => `${(Math.round(v * 4) / 4).toString()} ft`;
    if (left <= right) setDim(liveX, new THREE.Vector3(a.x0, y, p.z), new THREE.Vector3(p.x - f.w / 2, y, p.z), fmt(left), 0.4);
    else setDim(liveX, new THREE.Vector3(p.x + f.w / 2, y, p.z), new THREE.Vector3(a.x1, y, p.z), fmt(right), 0.4);
    if (back <= front) setDim(liveZ, new THREE.Vector3(p.x, y, a.z0), new THREE.Vector3(p.x, y, p.z - f.d / 2), fmt(back), 0.4);
    else setDim(liveZ, new THREE.Vector3(p.x, y, p.z + f.d / 2), new THREE.Vector3(p.x, y, a.z1), fmt(front), 0.4);
    if (left < 0.3 && right < 0.3) hideDim(liveX);
    if (Math.min(left, right) < 0.3) hideDim(liveX);
    if (Math.min(back, front) < 0.3) hideDim(liveZ);
  }

  // ---------- projection of labels and chip
  const v = new THREE.Vector3();
  function toScreen(p: THREE.Vector3) {
    v.copy(p).project(camera);
    return { x: (v.x * 0.5 + 0.5) * canvas.clientWidth, y: (-v.y * 0.5 + 0.5) * canvas.clientHeight };
  }
  function placeLabel(d: Dim) {
    if (d.label.style.display === "none") return;
    const a = toScreen(d.a);
    const b = toScreen(d.b);
    let ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;
    d.label.style.transform = `translate(${(a.x + b.x) / 2}px, ${(a.y + b.y) / 2}px) translate(-50%, -50%) rotate(${ang}deg) translateY(-11px)`;
  }

  function render() {
    renderer.render(scene, camera);
    [plotW, plotD, liveX, liveZ].forEach(placeLabel);
    if (selected) {
      const s = toScreen(selected.group.position.clone().setY(7));
      chip.style.display = "";
      chip.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
    } else chip.style.display = "none";
  }
  let queued = false;
  const requestRender = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); });
  };

  function select(it: Item | null) {
    if (selected === it) return;
    selected = it;
    paintEdges();
    updateLive();
    if (it) {
      const f = { w: it.def.w, d: it.def.d };
      chipText.textContent = `${it.def.name} · ${f.w} × ${f.d} ft`;
    }
    opts.onSelect?.(it ? { id: it.def.id, name: it.def.name, w: it.def.w, d: it.def.d } : null);
    requestRender();
  }
  function turnSelected() {
    if (!selected) return;
    selected.rot += Math.PI / 2;
    selected.group.rotation.y = selected.rot;
    clampItem(selected);
    updateLive();
    requestRender();
  }
  turn.addEventListener("click", (e) => { e.stopPropagation(); turnSelected(); canvas.focus(); });

  // ---------- pointer
  function pick(e: PointerEvent): Item | null {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(items.map((i) => i.group), true);
    for (const h of hits) {
      if (h.object instanceof THREE.LineSegments) continue;
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.itemId) o = o.parent;
      if (o) return byId.get(o.userData.itemId) ?? null;
    }
    return null;
  }
  function floorPoint(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.ray.intersectPlane(floorPlane, hit);
  }
  const onDown = (e: PointerEvent) => {
    const it = pick(e);
    select(it);
    if (!it) return;
    const p = floorPoint(e);
    if (!p) return;
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    dragOffset.copy(it.group.position).sub(p);
    it.group.position.y = 0.45;
    canvas.style.cursor = "grabbing";
    requestRender();
  };
  const onMove = (e: PointerEvent) => {
    if (dragging && selected) {
      const p = floorPoint(e);
      if (!p) return;
      selected.group.position.x = Math.round((p.x + dragOffset.x) * 4) / 4;
      selected.group.position.z = Math.round((p.z + dragOffset.z) * 4) / 4;
      clampItem(selected);
      updateLive();
      requestRender();
      return;
    }
    if (e.pointerType !== "mouse") return;
    const it = pick(e);
    canvas.style.cursor = it ? "grab" : "default";
    if (it !== hovered) {
      hovered = it;
      paintEdges();
      requestRender();
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    if (selected) selected.group.position.y = 0.07;
    canvas.style.cursor = "grab";
    requestRender();
  };
  const onLeave = () => {
    if (hovered && !dragging) {
      hovered = null;
      paintEdges();
      requestRender();
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") return select(null);
    if (e.key === "Tab" || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "n" || e.key === "N") {
      const i = selected ? items.indexOf(selected) : -1;
      select(items[(i + 1) % items.length]);
      return;
    }
    if (!selected) return;
    const step = e.shiftKey ? 2 : 0.5;
    const p = selected.group.position;
    if (e.key === "ArrowLeft") p.x -= step;
    else if (e.key === "ArrowRight") p.x += step;
    else if (e.key === "ArrowUp") p.z -= step;
    else if (e.key === "ArrowDown") p.z += step;
    else if (e.key === "r" || e.key === "R") return turnSelected();
    else return;
    e.preventDefault();
    clampItem(selected);
    updateLive();
    requestRender();
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("keydown", onKey);

  // ---------- fit the plot in the box on resize
  const corners: THREE.Vector3[] = [];
  for (const x of [-1, PLOT.w + 5]) for (const y of [-1.5, WALL_H]) for (const z of [-1, PLOT.d + 5]) corners.push(new THREE.Vector3(x, y, z));
  function fit() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    aim(w / h > 1.05);
    camera.updateMatrixWorld();
    const inv = camera.matrixWorldInverse;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const c of corners) {
      const p = c.clone().applyMatrix4(inv);
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    const pad = 1.06;
    const cw = (x1 - x0) * pad;
    const chh = (y1 - y0) * pad;
    const scale = Math.max(cw / w, chh / h);
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    camera.left = cx - (w * scale) / 2;
    camera.right = cx + (w * scale) / 2;
    camera.top = cy + (h * scale) / 2;
    camera.bottom = cy - (h * scale) / 2;
    camera.updateProjectionMatrix();
    render();
  }
  const ro = new ResizeObserver(fit);
  ro.observe(canvas);
  fit();

  const initial = items.map((i) => ({ i, x: i.def.x, z: i.def.z, rot: i.def.rot ?? 0 }));

  return {
    /** Put every item back where it started. */
    reset() {
      for (const s of initial) {
        s.i.group.position.set(s.x, 0.07, s.z);
        s.i.rot = s.rot;
        s.i.group.rotation.y = s.rot;
      }
      select(null);
      requestRender();
    },
    turnSelected,
    deselect: () => select(null),
    dispose() {
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("keydown", onKey);
      overlay.replaceChildren();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
      });
      mats.forEach((m) => m.dispose());
      shadowTex.dispose();
      plankTex.dispose();
      renderer.dispose();
    },
  };
}
