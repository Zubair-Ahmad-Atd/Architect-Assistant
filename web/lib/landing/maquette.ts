// The model is built in the browser from the same room footprints as the plan.
// Keep detail cheap by batching the joinery, paving and planting per movable wing.
import * as T from "three";
import { pool, site, storey, type Room } from "./layout";

const white = "#fffcf3",
  stone = "#dedbd1",
  charcoal = "#273033",
  timber = "#a85f33";
type Builder = ReturnType<typeof builder>;
export function builder() {
  let seed = 913;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const pick = (colors: string[]) => colors[Math.floor(random() * colors.length)];
  const shapes = {
    box: new T.BoxGeometry(1, 1, 1),
    ball: new T.IcosahedronGeometry(0.5, 0),
    stem: new T.CylinderGeometry(0.39, 0.52, 1, 8),
    leaf: new T.TetrahedronGeometry(0.5),
  };
  const solid = new T.MeshLambertMaterial({ flatShading: true });
  const clear = new T.MeshPhongMaterial({
    color: 0xbedde5,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    shininess: 70,
    side: T.DoubleSide,
  });
  const water = new T.MeshPhongMaterial({
    color: 0x55d0da,
    specular: 0x99d4df,
    shininess: 37,
    transparent: true,
    opacity: 0.59,
  });
  const textures: T.Texture[] = [];
  const accents: T.Material[] = [];
  const batches: T.InstancedMesh[] = [];
  type Piece = { color: string; matrix: T.Matrix4 };
  const arrays = new Map<keyof typeof shapes, Piece[]>();
  const dummy = new T.Object3D();
  function part(
    shape: keyof typeof shapes,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    ay = 0,
    ax = 0,
    az = 0,
  ) {
    if (Math.min(w, h, d) <= 0) return;
    dummy.position.set(x, y, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.set(ax, ay, az);
    dummy.updateMatrix();
    if (!arrays.has(shape)) arrays.set(shape, []);
    arrays.get(shape)!.push({ color, matrix: dummy.matrix.clone() });
  }
  function finish(parent: T.Group) {
    for (const [shape, parts] of arrays) {
      const batch = new T.InstancedMesh(shapes[shape], solid, parts.length);
      parts.forEach((p, i) => {
        batch.setMatrixAt(i, p.matrix);
        batch.setColorAt(i, new T.Color(p.color));
      });
      batch.castShadow = batch.receiveShadow = true;
      parent.add(batch);
      batches.push(batch);
    }
    arrays.clear();
  }
  function pane(
    parent: T.Group,
    material: T.Material,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const obj = new T.Mesh(shapes.box, material);
    obj.scale.set(w, h, d);
    obj.position.set(x, y, z);
    parent.add(obj);
  }
  // A soft contact shadow anchors the model on its drawing board.
  function shade(parent: T.Group, x: number, y: number, z: number, w: number, d: number, strength = 0.36) {
    const c = document.createElement("canvas");
    c.width = c.height = 192;
    const ctx = c.getContext("2d")!;
    ctx.shadowColor = "#101f2e";
    ctx.shadowBlur = 16;
    ctx.fillStyle = "#10222c";
    ctx.fillRect(26, 26, 140, 140);
    const map = new T.CanvasTexture(c);
    textures.push(map);
    const material = new T.MeshBasicMaterial({ map, transparent: true, opacity: strength, depthWrite: false });
    accents.push(material);
    const mesh = new T.Mesh(new T.PlaneGeometry(w * 1.35, d * 1.35), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.renderOrder = -1;
    parent.add(mesh);
  }
  const box = (
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    ay = 0,
    ax = 0,
    az = 0,
  ) => part("box", color, x, y, z, w, h, d, ay, ax, az);
  function planter(x: number, y: number, z: number, w: number, d: number, height = 0.48) {
    box(stone, x, y + 0.16, z, w, 0.32, d);
    box("#373928", x, y + 0.325, z, w - 0.08, 0.015, d - 0.08);
    for (let i = 0; i < Math.ceil(w * d * 36); i++) {
      const h = height * (0.4 + random() * 0.65);
      part(
        "ball",
        pick(["#8f9b55", "#506e3f", "#405c42", "#718c43", "#aab460"]),
        x + (random() - 0.5) * (w - 0.1),
        y + 0.29 + h * 0.36,
        z + (random() - 0.5) * (d - 0.1),
        0.31,
        h,
        0.31,
        random() * 3,
        random() - 0.5,
      );
    }
  }
  function tree(x: number, z: number, h: number, width: number) {
    const bark = "#695646";
    part("stem", bark, x, h * 0.31, z, h * 0.044, h * 0.65, h * 0.043);
    const phase = random() * Math.PI;
    for (let j = 0; j < 9; j++) {
      const a = phase + j * 2.39996,
        rad = width * (j === 8 ? 0 : 0.2 + random() * 0.2);
      const cx = x + Math.sin(a) * rad,
        cz = z + Math.cos(a) * rad,
        cy = h * (0.55 + j * 0.045);
      const dir = new T.Vector3(cx - x, cy - h * 0.28, cz - z);
      const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.clone().normalize());
      const rot = new T.Euler().setFromQuaternion(q);
      part(
        "stem",
        bark,
        (x + cx) / 2,
        (h * 0.28 + cy) / 2,
        (z + cz) / 2,
        0.075,
        dir.length(),
        0.075,
        rot.y,
        rot.x,
        rot.z,
      );
      const r = width * (0.22 + random() * 0.12);
      part("ball", "#577241", cx, cy, cz, r * 1.46, r * 1.56, r * 1.43, a);
      for (let k = 0; k < 110; k++) {
        const theta = random() * 6.283,
          v = (random() - 0.5) * 2;
        const t = r * (0.68 + random() * 0.43),
          dr = t * Math.sqrt(1 - v * v);
        const tone =
          v > 0.22
            ? pick(["#a4b963", "#8ba855", "#779748", "#b5bf70"])
            : pick(["#526f3c", "#496338", "#729243", "#608448"]);
        part(
          "leaf",
          tone,
          cx + dr * Math.sin(theta),
          cy + t * v,
          cz + dr * Math.cos(theta),
          r * 0.59,
          r * 0.58,
          r * 0.58,
          theta,
          v * 3,
          a,
        );
      }
    }
  }
  function dispose(root: T.Group) {
    for (const batch of batches) batch.dispose();
    for (const geom of Object.values(shapes)) geom.dispose();
    for (const resource of [solid, clear, water, ...textures, ...accents]) resource.dispose();
    root.traverse((m) => {
      if (m instanceof T.Mesh && m.geometry.type === "PlaneGeometry") m.geometry.dispose();
    });
    root.clear();
  }
  return { box, part, pane, shade, planter, tree, random, pick, finish, dispose, clear, water };
}

export function grounds(b: Builder, parent: T.Group, hasPool: boolean) {
  const { w, d } = site;
  const { box, shade, tree, planter, pane, pick, random, part } = b;
  shade(parent, 0.26, -0.65, 0.3, w, d, 0.21);
  shade(parent, 0.12, -0.62, 0.15, w * 0.97, d * 0.96, 0.22);
  box("#cbc9c1", 0, -0.42, 0, w - 0.09, 0.28, d - 0.09);
  box(white, 0, -0.17, 0, w, 0.27, d);
  box("#abb571", 0, -0.045, 0, w - 0.09, 0.09, d - 0.09);
  box("#dedbd0", -0.07, 0.002, -1.06, 14.55, 0.065, 8.28);
  // Perimeter hedges and small ornamental trees use a single shared leaf batch.
  for (const [x, z, h, r] of [
    [-7.73, 2.09, 4.15, 2.18],
    [-7.62, -4.98, 5.7, 2.6],
    [7.67, -4.42, 4.82, 2.44],
    [7.72, 0.75, 3.36, 1.9],
    [-4.69, -5.68, 4.8, 2.4],
  ]) {
    shade(parent, x, 0.014, z, r, r, 0.3);
    tree(x, z, h, r);
  }
  for (const s of [-1, 1]) {
    planter(s * 8.43, 0.02, -1.4, 0.68, 9.9, 0.66);
    planter(s * 4.5, 0.01, -6, 8.3, 0.63, 0.88);
  }
  planter(-6.01, 0.01, 5.86, 4.64, 0.69);
  planter(-6.5, 0.01, 3.07, 2.42, 0.52, 0.59);
  for (let j = 0; j < 7; j++) {
    box("#7d8659", -2.11, 0.034, 2.48 + j * 0.643, 2.01, 0.06, 0.53);
    box(white, -2.14, 0.08, 2.45 + j * 0.643, 2.04, 0.065, 0.54);
  }
  box("#e5ddcd", 3.8, 0.057, 4.37, 8.68, 0.11, 3.91);
  for (let j = 0; j < 58; j++)
    box(pick(["#c59265", "#c9966c", "#b68661", "#d0a279"]), -0.48 + j * 0.15, 0.123, 4.37, 0.142, 0.038, 3.88);
  if (hasPool) {
    const { x, z, w, d } = pool;
    box(white, x, 0.16, z, w + 0.31, 0.13, d + 0.31);
    box("#29889b", x, 0.228, z, w, 0.015, d);
    box("#57bfca", x, 0.24, z, w - 0.12, 0.012, d - 0.12);
    for (let j = 0; j < 325; j++)
      box(
        pick(["#aee4da", "#499da7", "#72ced3"]),
        x + (random() - 0.5) * (w - 0.4),
        0.25,
        z + (random() - 0.5) * (d - 0.1),
        0.08 + random() * 0.33,
        0.012,
        0.025,
        random() * 0.4,
      );
    for (let j = 0; j < 3; j++)
      box("#9ed6cd", x - w / 2 + 0.18 + j * 0.32, 0.261, z - 0.34, 0.29, 0.01, d - 0.84);
    pane(parent, b.water, x, 0.28, z, w, 0.026, d);
  } else {
    for (const x of [1.4, 2.62, 3.84]) {
      box(timber, x, 0.29, 4.91, 0.85, 0.23, 2);
      box(white, x, 0.45, 5.2, 0.84, 0.13, 1.39);
      box(white, x, 0.65, 4.19, 0.84, 0.14, 0.78, 0, 0.52);
    }
    planter(6.91, 0.15, 5.56, 1.84, 0.68);
    tree(-5, 4.83, 3.25, 2);
  }
  for (let i = 0; i < 96; i++) {
    const z = 3.6 + random() * 1.93;
    part(
      "ball",
      pick(["#82954e", "#597942", "#b3bf78"]),
      -8.28 + random() * 0.77,
      0.21,
      z,
      0.55,
      0.36 + random() * 0.57,
      0.5,
      i,
    );
  }
  b.finish(parent);
}

export function module3D(b: Builder, r: Room, covered: boolean) {
  const g = new T.Group();
  g.name = r.id;
  const { box, pane, shade, planter, pick } = b;
  const w = r.w,
    d = r.d,
    L = -w / 2,
    R = w / 2,
    back = -d / 2,
    front = d / 2,
    H = storey;
  const suite = r.id === "suite",
    entry = r.id === "entry",
    study = r.id === "study";
  const plinth = 0.22;
  shade(g, 0, 0.018, 0, w + 0.58, d + 0.42, r.upper ? 0.24 : 0.45);
  box(stone, 0, 0.095, 0, w, 0.19, d);
  box(white, 0, 0.185, 0, w, 0.11, d);
  box("#e7e4dc", 0, 1.44, back + 0.12, w, 2.55, 0.24);
  box(white, L + 0.12, 1.43, 0, 0.24, 2.54, d);
  const inset = suite ? 0.86 : entry ? 0.26 : 0.5;
  const line = front - inset;
  // Interior cut-ins and alternating curtains give the glazing depth from every angle.
  box("#443e36", 0, 1.45, line - 0.47, w - 0.4, 2.42, 0.1);
  function glazing(left: number, right: number, z: number, count: number) {
    const span = (right - left) / count;
    const glazes = ["#52646a", "#5e7073", "#637276", "#43565d", "#516168"];
    for (let i = 0; i < count; i++) {
      const x = left + (i + 0.5) * span;
      box(glazes[(i + 1) % 5], x, 1.48, z - 0.135, span, 2.46, 0.04);
      box("#35474d", x, 2.46, z - 0.102, span, 0.48, 0.035);
      box("#384546", x, 0.4, z - 0.103, span, 0.35, 0.034);
      if (i === 0 || i === count - 1 || (i === 3 && count > 5)) {
        for (let j = 0; j < 9; j++)
          box(
            pick(["#c8b9a3", "#ece0c9", "#acaa99"]),
            x - span * 0.46 + j * 0.065,
            1.46,
            z - 0.079,
            0.064,
            2.4,
            0.052,
          );
      }
      box(charcoal, left + i * span, 1.48, z, 0.064, 2.52, 0.11);
    }
    box(charcoal, right, 1.48, z, 0.064, 2.52, 0.11);
    for (const y of [0.267, 2.68]) box(charcoal, (left + right) / 2, y, z, right - left, 0.073, 0.135);
    pane(g, b.clear, (left + right) / 2, 1.46, z - 0.025, right - left, 2.4, 0.024);
  }
  // The street-facing elevation.
  const bay = entry ? 2.03 : suite ? 1.6 : study ? 0 : 1.07;
  glazing(L + 0.22, R - bay - 0.16, line, Math.max(2, Math.round((w - bay) / 1.08)));
  if (bay) {
    box(timber, R - bay / 2 - 0.12, 1.45, line + 0.012, bay + 0.12, 2.55, 0.17);
    const count = Math.floor(bay / 0.083);
    for (let j = 0; j < count; j++)
      box(
        pick(["#e0a670", "#bb7644", "#ce8a54", "#b97648"]),
        R - 0.17 - j * (bay / count),
        1.45,
        line + 0.118,
        0.061,
        2.51,
        0.082,
      );
  }
  if (entry) {
    box(charcoal, R - 1.28, 1.44, line + 0.175, 1.36, 2.49, 0.075);
    box("#9e623d", R - 1.27, 1.38, line + 0.225, 1.22, 2.26, 0.06);
    for (let i = 0; i < 7; i++) box("#785136", R - 1.27, 0.46 + i * 0.31, line + 0.26, 1.21, 0.014, 0.012);
    box("#ded9ca", R - 0.82, 1.4, line + 0.32, 0.044, 0.85, 0.04);
    box(white, R - 1.37, 0.12, front + 0.22, 2.62, 0.2, 0.55);
  }
  // Timber side wall with a recessed ribbon of glazing.
  const sideDepth = d - inset - 0.15;
  box(study ? "#aa653e" : white, R - 0.125, 1.42, 0, 0.25, 2.6, d);
  box(charcoal, R - 0.001, 1.44, back + sideDepth * 0.53, 0.025, 2.43, sideDepth * 0.74);
  for (let i = 0; i < 5; i++) {
    const pitch = (sideDepth * 0.74) / 5;
    box(
      pick(["#65777a", "#445760", "#546567"]),
      R + 0.015,
      1.46,
      back + sideDepth * 0.16 + pitch * (i + 0.5),
      0.021,
      2.32,
      pitch - 0.055,
    );
  }
  if (!entry)
    for (let j = 0; j < 13; j++)
      box(j % 3 ? "#b17549" : "#d4945a", R + 0.048, 1.45, back + 0.15 + j * 0.116, 0.15, 2.57, 0.062);
  // White concrete frames, clerestory, parapets and oak soffit.
  box(white, L + 0.11, 1.44, front - 0.08, 0.22, 2.64, 0.18);
  box(white, R - 0.11, 1.44, front - 0.16, 0.22, 2.64, 0.32);
  box("#ae7b54", 0, H - 0.326, front - inset / 2, w - 0.36, 0.055, inset + 0.02);
  box(white, 0, H - 0.145, 0, w, 0.29, d);
  box("#e4e0d6", 0, H + 0.01, 0, w - 0.28, 0.025, d - 0.28);
  if (!covered) {
    for (const side of [-1, 1]) {
      box(white, 0, H + 0.126, side * (d / 2 - 0.083), w, 0.25, 0.17);
      box(white, side * (w / 2 - 0.083), H + 0.126, 0, 0.17, 0.25, d);
    }
    for (let j = 0; j < Math.floor(d / 0.68); j++)
      box("#d5d2c9", 0, H + 0.027, back + 0.23 + j * 0.68, w - 0.33, 0.014, 0.012);
    if (suite) {
      const skylight = 1.92;
      box(white, -0.51, H + 0.107, -0.8, skylight + 0.25, 0.18, 1.41);
      box(charcoal, -0.51, H + 0.21, -0.8, skylight, 0.086, 1.12);
      for (let j = 0; j < 3; j++) box("#85989c", -1.13 + 0.62 * j, H + 0.26, -0.8, 0.565, 0.026, 1.02);
    }
  }
  if (suite) {
    pane(g, b.clear, -0.2, 0.72, front - 0.04, w - 0.83, 0.96, 0.04);
    box(charcoal, -0.2, 1.22, front - 0.04, w - 0.83, 0.032, 0.05);
    for (let j = 0; j < 5; j++)
      box("#536164", L + 0.23 + (j * (w - 0.83)) / 4, 0.73, front - 0.04, 0.024, 0.96, 0.035);
    planter(R - 0.83, plinth, front - 0.24, 1.38, 0.35, 0.31);
  }
  if (r.id === "living" && covered) {
    // The exposed portion of the lower roof is a usable terrace.
    for (let j = 0; j < Math.floor(w / 0.19); j++)
      box(pick(["#c69871", "#b8845b", "#d1a27a"]), L + 0.12 + j * 0.19, H + 0.04, 0.02, 0.18, 0.045, d - 0.08);
    pane(g, b.clear, 0, H + 0.52, front - 0.047, w - 0.1, 0.94, 0.049);
    pane(g, b.clear, R - 0.055, H + 0.52, 0, 0.042, 0.94, d - 0.1);
    box("#55656a", 0, H + 1, front - 0.04, w, 0.04, 0.045);
    box("#55656a", R - 0.05, H + 1, 0, 0.04, 0.04, d);
    for (const side of [-1, 1])
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        box(
          "#697173",
          side === 1 ? R - 0.05 : (t - 0.5) * w,
          H + 0.52,
          side === 1 ? (t - 0.5) * d : front - 0.04,
          0.024,
          0.96,
          0.024,
        );
      }
    planter(R - 0.39, H + 0.07, front - 1.2, 0.46, 1.9, 0.43);
    planter(0, H + 0.07, front - 0.38, 2.69, 0.44, 0.38);
  }
  // Small fixtures on the less visible elevations reward orbiting.
  for (let j = 0; j < 3; j++) {
    box(charcoal, L - 0.014, 1.61, back + (d * (j + 1)) / 4, 0.043, 1.73, 0.86);
    box("#758688", L - 0.04, 1.61, back + (d * (j + 1)) / 4, 0.023, 1.59, 0.73);
    box(charcoal, (j - 1) * w * 0.26, 1.5, back - 0.013, 1.32, 1.72, 0.04);
    box("#657780", (j - 1) * w * 0.26, 1.5, back - 0.041, 1.18, 1.55, 0.019);
  }
  b.finish(g);
  return g;
}
