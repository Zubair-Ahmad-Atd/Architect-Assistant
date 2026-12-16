// Plotwise landing hero: an animated 3D scene drawn with three.js.
// A camera drops through moving clouds onto a city block, the plot and
// floor plan draw themselves, the city-rules envelope rises, columns and
// floors go up, then the camera circles the finished house and climbs back
// into the clouds, and it all loops.
// Framework free: call createHeroScene(canvas) and keep the returned dispose().
import * as THREE from "three";

export const HERO_STEPS = [
  "Draw your plot",
  "Check the city rules",
  "Generate plan and structure",
  "Walk through it in 3D",
] as const;

const STEP_START = [0, 6.5, 10.5, 17];
const LOOP = 27; // seconds

export type HeroOptions = {
  /** Called when the visible step changes (0..3). */
  onStep?: (step: number) => void;
  /** Called every frame with 0..1 progress through the current step. */
  onProgress?: (progress: number) => void;
  colors?: Partial<typeof DEFAULT_COLORS>;
  /** Show one still moment (seconds into the loop) instead of animating. */
  fixedTime?: number;
};

const DEFAULT_COLORS = {
  skyTop: "#2f6fc9",
  skyMid: "#9cc6ee",
  horizon: "#eef1f0",
  ground: "#d7d4cc",
  pad: "#efede7",
  building: "#fbfaf6",
  tree: "#9db493",
  house: "#d9532f",
  plan: "#c8371e",
  rules: "#1d6fc0",
  column: "#1d6fc0",
  glass: "#2b3b4f",
};

// Small seeded random so the city is the same on every load.
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  x = clamp01(x);
  return x * x * (3 - 2 * x);
};
const ramp = (t: number, a: number, b: number) => smooth((t - a) / (b - a));

// Units are feet. Plots are 30 x 60 ft, blocks are 10 plots by 2 rows.
const PLOT_W = 30;
const PLOT_D = 60;
const PITCH_X = 10 * PLOT_W + 40;
const PITCH_Z = 2 * PLOT_D + 40;
const HOUSE_PLOT = { x: -15, z: 30 }; // block (0,0), plot 4, back row
const FLOOR_H = 10;
const FLOORS = 3;
// Buildable area after setbacks, in plot coordinates (x right, z toward the road).
const BUILD = { x0: -27, x1: -3, z0: 5, z1: 50 };
const BW = BUILD.x1 - BUILD.x0;
const BD = BUILD.z1 - BUILD.z0;
const H = new THREE.Vector3(HOUSE_PLOT.x, 0, HOUSE_PLOT.z - 2.5);

// Floor plan walls, in buildable-area coordinates (0..24 by 0..45).
const WALLS: [number, number, number, number][] = [
  [0, 0, BW, 0], [BW, 0, BW, BD], [BW, BD, 0, BD], [0, BD, 0, 0],
  [0, 15, BW, 15], [0, 30, BW, 30], [12, 0, 12, 15], [9, 15, 9, 30],
  [14, 30, 14, 45], [9, 22, 0, 22],
];
const COLUMNS: [number, number][] = [];
for (const x of [0, 12, BW]) for (const z of [0, 15, 30, BD]) COLUMNS.push([x, z]);

function cloudTexture(r: () => number) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  const puffs = Array.from({ length: 14 }, () => [50 + r() * 156, 58 + (r() - 0.5) * 30, 22 + r() * 34]);
  // A cool grey underside first, then bright tops, so clouds read over a white city.
  for (const [tint, dy, a] of [["196,208,226", 9, 0.85], ["255,255,255", 0, 0.95]] as const)
    for (const [x, y, rad] of puffs) {
      const grd = g.createRadialGradient(x, y + dy, 0, x, y + dy, rad);
      grd.addColorStop(0, `rgba(${tint},${a})`);
      grd.addColorStop(0.6, `rgba(${tint},${a * 0.4})`);
      grd.addColorStop(1, `rgba(${tint},0)`);
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 128);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createHeroScene(canvas: HTMLCanvasElement, opts: HeroOptions = {}) {
  const C = { ...DEFAULT_COLORS, ...opts.colors };
  const r = rng(7);
  const reduced = opts.fixedTime !== undefined || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Light by default: hardware antialiasing only on plain (1x) screens, where it is
  // cheap and needed; sharp screens get a capped pixel ratio instead.
  const dprMax = Math.min(window.devicePixelRatio || 1, 1.5);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: dprMax < 1.3, powerPreference: "high-performance" });
  renderer.setPixelRatio(dprMax);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // The city never moves, so shadows are only redrawn when the house changes.
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(C.horizon, 600, 2800);
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 9000);

  // Sky dome with a vertical gradient.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(6000, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(C.skyTop) },
        mid: { value: new THREE.Color(C.skyMid) },
        bot: { value: new THREE.Color(C.horizon) },
      },
      vertexShader: `varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader: `uniform vec3 top;uniform vec3 mid;uniform vec3 bot;varying vec3 vP;
        void main(){float h=vP.y;vec3 c=h<0.0?bot:(h<0.12?mix(bot,mid,h/0.12):mix(mid,top,pow((h-0.12)/0.88,0.7)));
        gl_FragColor=vec4(c,1.0);
        #include <colorspace_fragment>
        }`,
    }),
  );
  scene.add(sky);

  scene.add(new THREE.HemisphereLight("#dbe9ff", "#efe6d6", 1.7));
  const sun = new THREE.DirectionalLight("#fff0d8", 2.6);
  sun.position.set(-260, 420, 180);
  sun.target.position.copy(H);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 50, far: 1100 });
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(12000, 12000),
    new THREE.MeshLambertMaterial({ color: C.ground }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // ---- City: plot pads, buildings and street trees, all instanced.
  const box = new THREE.BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  const pads: THREE.Matrix4[] = [];
  const blds: { m: THREE.Matrix4; shade: number; near: boolean }[] = [];
  const trees: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4();
  for (let i = -5; i <= 5; i++)
    for (let j = -8; j <= 8; j++) {
      const bx = i * PITCH_X - 150;
      const bz = j * PITCH_Z - 60;
      pads.push(new THREE.Matrix4().compose(
        new THREE.Vector3(bx + 150, 0, bz + 60), new THREE.Quaternion(), new THREE.Vector3(300, 0.6, 120)));
      for (let k = 0; k < 10; k++)
        for (let row = 0; row < 2; row++) {
          const px = bx + (k + 0.5) * PLOT_W;
          const pz = bz + (row + 0.5) * PLOT_D;
          if (i === 0 && j === 0 && k === 4 && row === 1) continue; // our plot
          const d = Math.hypot(px - H.x, pz - H.z);
          if (r() < 0.05) continue;
          let floors = 1 + Math.floor(r() * 3);
          if (d > 520 && r() < 0.05 + d / 12000) floors = 6 + Math.floor(r() * 16);
          if (d < 140) floors = Math.min(floors, 2);
          if (d < 70) floors = 1;
          const front = row === 1 ? 1 : -1;
          const w = PLOT_W - 4 - r() * 3;
          const dep = PLOT_D - 12 - r() * 8;
          m.compose(
            new THREE.Vector3(px, 0.6, pz - front * 3),
            new THREE.Quaternion(),
            new THREE.Vector3(w, floors * FLOOR_H + r() * 3, dep),
          );
          blds.push({ m: m.clone(), shade: 0.86 + r() * 0.14, near: d < 380 });
        }
      for (let t = 0; t < 12; t++) {
        const s = 7 + r() * 5;
        const tx = bx + t * 26 + r() * 6;
        const tz = r() < 0.5 ? bz - 6 : bz + 126;
        trees.push(new THREE.Matrix4().compose(new THREE.Vector3(tx, s * 0.9, tz), new THREE.Quaternion(), new THREE.Vector3(s, s, s)));
      }
    }
  const padMesh = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ color: C.pad }), pads.length);
  pads.forEach((p, i) => padMesh.setMatrixAt(i, p));
  padMesh.receiveShadow = true;
  // Only buildings near the plot cast shadows; far ones are in fog anyway.
  const col = new THREE.Color();
  const cityMat = new THREE.MeshLambertMaterial({ color: "#ffffff" });
  const cityMeshes = [blds.filter((b) => b.near), blds.filter((b) => !b.near)].map((list, k) => {
    const mesh = new THREE.InstancedMesh(box, cityMat, list.length);
    list.forEach((b, i) => {
      mesh.setMatrixAt(i, b.m);
      mesh.setColorAt(i, col.set(C.building).multiplyScalar(b.shade));
    });
    mesh.castShadow = k === 0;
    mesh.receiveShadow = true;
    return mesh;
  });
  const treeMesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.5, 1),
    new THREE.MeshLambertMaterial({ color: C.tree, flatShading: true }),
    trees.length,
  );
  trees.forEach((t, i) => treeMesh.setMatrixAt(i, t));
  treeMesh.castShadow = true;
  scene.add(padMesh, ...cityMeshes, treeMesh);

  // ---- Our house, built from the floor plan.
  const house = new THREE.Group();
  house.position.set(BUILD.x0, 0.6, BUILD.z0);
  scene.add(house);
  const planMat = new THREE.MeshLambertMaterial({ color: C.plan });
  const wallMat = new THREE.MeshLambertMaterial({ color: C.house });
  const slabMat = new THREE.MeshLambertMaterial({ color: "#fff7f1" });
  const glassMat = new THREE.MeshStandardMaterial({ color: C.glass, roughness: 0.2, metalness: 0.3 });
  const blueMat = new THREE.MeshLambertMaterial({ color: C.column });

  // Plot boundary drawn on the ground, outside the buildable area.
  const plotEdges: THREE.Mesh[] = [];
  const P = { x0: HOUSE_PLOT.x - 15, x1: HOUSE_PLOT.x + 15, z0: HOUSE_PLOT.z - 30, z1: HOUSE_PLOT.z + 30 };
  const edge = (x0: number, z0: number, x1: number, z1: number, w: number, mat: THREE.Material, parent: THREE.Object3D) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const mesh = new THREE.Mesh(box, mat);
    const g = new THREE.Group();
    g.position.set(x0, 0, z0);
    g.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    mesh.position.x = 0; // grows from the start point
    mesh.userData.len = len;
    mesh.userData.w = w;
    g.add(mesh);
    parent.add(g);
    return mesh;
  };
  // Box geometry is centred in x; shift so it grows from 0 to len.
  const growBox = box.clone();
  growBox.translate(0.5, 0, 0);
  const plotGroup = new THREE.Group();
  plotGroup.position.y = 0.7;
  scene.add(plotGroup);
  for (const [a, b, c2, d] of [
    [P.x0, P.z1, P.x1, P.z1], [P.x1, P.z1, P.x1, P.z0], [P.x1, P.z0, P.x0, P.z0], [P.x0, P.z0, P.x0, P.z1],
  ]) {
    const e = edge(a, b, c2, d, 0.9, planMat, plotGroup);
    e.geometry = growBox;
    plotEdges.push(e);
  }

  // Walls: one set per floor; the ground floor set is also the drawn plan.
  const floorWalls: THREE.Mesh[][] = [];
  const slabs: THREE.Mesh[] = [];
  for (let f = 0; f < FLOORS; f++) {
    const lvl = new THREE.Group();
    lvl.position.y = f * FLOOR_H;
    house.add(lvl);
    const list = WALLS.map(([x0, z0, x1, z1]) => {
      const e = edge(x0, z0, x1, z1, 0.75, f === 0 ? planMat : wallMat, lvl);
      e.geometry = growBox;
      e.castShadow = e.receiveShadow = true;
      return e;
    });
    floorWalls.push(list);
    const slab = new THREE.Mesh(box, slabMat);
    slab.position.set(BW / 2, FLOOR_H - 0.8, BD / 2);
    slab.scale.set(BW + 1.6, 0.8, BD + 1.6);
    slab.castShadow = slab.receiveShadow = true;
    slab.visible = false;
    lvl.add(slab);
    slabs.push(slab);
    // Front windows (road side) and side windows.
    for (const [x, z, w, d] of [[3, BD + 0.4, 6, 0.6], [15, BD + 0.4, 6, 0.6], [-0.4, 8, 0.6, 5], [BW + 0.4, 37, 0.6, 5], [-0.4, 37, 0.6, 5]]) {
      const g = new THREE.Mesh(box, glassMat);
      g.position.set(x + (w > 1 ? w / 2 : 0), 3, z);
      g.scale.set(w, 5, d);
      g.userData.floor = f;
      g.visible = false;
      lvl.add(g);
      (slab.userData.windows ??= []).push(g);
    }
  }
  const cols = COLUMNS.map(([x, z]) => {
    const c = new THREE.Mesh(box, blueMat);
    c.position.set(x, 0, z);
    c.castShadow = true;
    house.add(c);
    return c;
  });

  // Setback line (dashes) and the rules envelope.
  const dashGroup = new THREE.Group();
  dashGroup.position.set(BUILD.x0, 0.75, BUILD.z0);
  scene.add(dashGroup);
  const dashMat = new THREE.MeshBasicMaterial({ color: C.rules, transparent: true });
  const perim: [number, number, number, number][] = [[0, 0, BW, 0], [BW, 0, BW, BD], [BW, BD, 0, BD], [0, BD, 0, 0]];
  for (const [x0, z0, x1, z1] of perim) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (let s = 0; s < len; s += 3) {
      const e = edge(x0 + ((x1 - x0) * s) / len, z0 + ((z1 - z0) * s) / len, x0 + ((x1 - x0) * Math.min(len, s + 1.6)) / len, z0 + ((z1 - z0) * Math.min(len, s + 1.6)) / len, 0.5, dashMat, dashGroup);
      e.geometry = growBox;
      e.scale.set(e.userData.len, 0.1, e.userData.w);
    }
  }
  const envH = FLOORS * FLOOR_H + 8;
  const envMat = new THREE.MeshBasicMaterial({ color: C.rules, transparent: true, opacity: 0.12, depthWrite: false });
  const env = new THREE.Mesh(box, envMat);
  const envLines = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: C.rules, transparent: true }));
  const envGroup = new THREE.Group();
  envGroup.position.set(BUILD.x0 + BW / 2, 0.7, BUILD.z0 + BD / 2);
  envGroup.add(env, envLines);
  scene.add(envGroup);

  // ---- Clouds: soft sprites drifting with the wind.
  const tex = [cloudTexture(r), cloudTexture(r), cloudTexture(r)];
  const clouds: THREE.Sprite[] = [];
  const CLOUD_SPAN = 1300;
  for (let i = 0; i < 64; i++) {
    const far = i >= 48;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex[i % 3], transparent: true, depthWrite: false, fog: false, opacity: far ? 0.75 : 0.88,
    }));
    const sc = far ? 600 + r() * 700 : 240 + r() * 300;
    s.scale.set(sc, sc * 0.5, 1);
    if (far) {
      const a = r() * Math.PI * 2;
      const rad = 2200 + r() * 1800;
      s.position.set(H.x + Math.cos(a) * rad, 120 + r() * 380, H.z + Math.sin(a) * rad);
    } else if (i < 14) {
      // A loose patch above the plot that the camera drops through.
      s.scale.multiplyScalar(0.7);
      s.position.set(H.x - 420 + r() * 760, 220 + r() * 70, H.z - 260 + r() * 560);
    } else {
      s.position.set(H.x + (r() - 0.5) * CLOUD_SPAN * 2, 220 + r() * 140, H.z + (r() - 0.5) * CLOUD_SPAN * 1.4);
    }
    s.userData.speed = (far ? 4 : 10) + r() * 8;
    s.userData.far = far;
    clouds.push(s);
    scene.add(s);
  }

  // ---- Camera path: a closed loop of shots, timed against the build.
  const shots: [number, THREE.Vector3, THREE.Vector3][] = [
    [0, new THREE.Vector3(H.x + 10, 620, H.z + 160), H.clone()],
    [3.2, new THREE.Vector3(H.x + 4, 150, H.z + 46), H.clone()],
    [6.5, new THREE.Vector3(H.x + 70, 105, H.z + 120), H.clone().setY(10)],
    [10.5, new THREE.Vector3(H.x + 105, 62, H.z + 85), H.clone().setY(14)],
    [15, new THREE.Vector3(H.x + 20, 48, H.z + 120), H.clone().setY(16)],
    [19.5, new THREE.Vector3(H.x - 130, 58, H.z + 95), H.clone().setY(18)],
    [23, new THREE.Vector3(H.x - 140, 90, H.z - 110), H.clone().setY(14)],
    [25.5, new THREE.Vector3(H.x - 40, 330, H.z + 60), H.clone()],
  ];
  const times = shots.map((s) => s[0]).concat(LOOP);
  const posCurve = new THREE.CatmullRomCurve3(shots.map((s) => s[1]), true, "centripetal");
  const lookCurve = new THREE.CatmullRomCurve3(shots.map((s) => s[2]), true, "centripetal");
  const n = shots.length;
  const look = new THREE.Vector3();
  const pointer = new THREE.Vector2();
  const pointerEased = new THREE.Vector2();

  function cameraAt(t: number) {
    let i = 0;
    while (i < n - 1 && t >= times[i + 1]) i++;
    const local = (t - times[i]) / (times[i + 1] - times[i]);
    const u = (i + (local * 0.45 + smooth(local) * 0.55)) / n;
    posCurve.getPoint(u, camera.position);
    lookCurve.getPoint(u, look);
    pointerEased.lerp(pointer, 0.04);
    camera.position.x += pointerEased.x * 6;
    camera.position.y += pointerEased.y * 4;
    camera.lookAt(look);
  }

  // ---- Build state for time t.
  function buildAt(t: number) {
    const out = ramp(t, 24.6, 26.6); // everything goes back at the end of the loop
    const plotP = ramp(t, 1.4, 3.2) * (1 - out);
    plotEdges.forEach((e, i) => {
      const p = clamp01(plotP * 4 - i);
      e.scale.set(Math.max(0.001, e.userData.len * p), 0.2, e.userData.w);
      e.visible = p > 0;
    });
    const planP = ramp(t, 2.6, 6.2) * (1 - out);
    const floorsP = (ramp(t, 12, 16.5) * FLOORS) * (1 - ramp(t, 23.4, 25));
    floorWalls.forEach((list, f) => {
      const h = f === 0 ? 0.25 + clamp01(floorsP) * (FLOOR_H - 0.25) : clamp01(floorsP - f) * FLOOR_H;
      list.forEach((e, i) => {
        const p = f === 0 ? clamp01(planP * list.length - i) : 1;
        e.scale.set(Math.max(0.001, e.userData.len * p), Math.max(0.001, h), e.userData.w);
        e.visible = p > 0 && h > 0.01;
      });
      const done = clamp01(floorsP - f);
      slabs[f].visible = done > 0.92;
      for (const w of slabs[f].userData.windows) w.visible = done > 0.6;
    });
    planMat.color.set(floorsP > 0.15 ? C.house : C.plan);
    const colP = ramp(t, 10.8, 12.4) * (1 - ramp(t, 23.4, 25));
    cols.forEach((c, i) => {
      const p = clamp01(colP * 1.6 - (i / cols.length) * 0.6);
      c.scale.set(1.3, Math.max(0.001, p * (FLOORS * FLOOR_H - 0.6)), 1.3);
      c.visible = p > 0;
    });
    const dashA = ramp(t, 5.6, 7) * (1 - ramp(t, 12, 13.5));
    dashMat.opacity = dashA;
    dashGroup.visible = dashA > 0.01;
    const envP = ramp(t, 7, 9.6);
    const envA = envP * (1 - ramp(t, 11.5, 13.5));
    envGroup.visible = envA > 0.01;
    envGroup.scale.set(BW, Math.max(0.01, envP * envH), BD);
    envMat.opacity = 0.22 * envA;
    (envLines.material as THREE.LineBasicMaterial).opacity = envA;
    // Redraw shadows only when the house shape has changed.
    const key = `${(plotP * 40) | 0}.${(planP * 40) | 0}.${(floorsP * 30) | 0}.${(colP * 30) | 0}`;
    if (key !== shadowKey) {
      shadowKey = key;
      renderer.shadowMap.needsUpdate = true;
    }
  }
  let shadowKey = "";

  let step = -1;
  function report(t: number) {
    let s = 0;
    while (s < 3 && t >= STEP_START[s + 1]) s++;
    if (s !== step) {
      step = s;
      opts.onStep?.(s);
    }
    const end = s < 3 ? STEP_START[s + 1] : LOOP;
    opts.onProgress?.(clamp01((t - STEP_START[s]) / (end - STEP_START[s])));
  }

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 0.9 ? 58 : w / h < 1.3 ? 48 : 40;
    // Push the subject right on wide screens (text sits on the left) and up on tall ones.
    if (w / h > 1.2) camera.setViewOffset(w, h, -w * 0.2, 0, w, h);
    else camera.setViewOffset(w, h, 0, h * 0.14, w, h);
    camera.updateProjectionMatrix();
  }

  let t = opts.fixedTime ?? (reduced ? 20 : 0);
  let last = performance.now();
  let raf = 0;
  let visible = true;

  // Adaptive quality: if frames are slow for a while, step down the pixel ratio,
  // then the frame rate. Fast machines keep the full look.
  let slow = 0;
  let level = 0;
  let skip = false;
  function adapt(ms: number) {
    slow = ms > 26 ? slow + 1 : Math.max(0, slow - 2);
    if (slow < 45 || level >= 3) return;
    slow = 0;
    level++;
    if (level === 1) renderer.setPixelRatio(Math.min(dprMax, 1));
    if (level === 2) renderer.setPixelRatio(0.8);
    resize();
  }

  function frame(now: number) {
    if (!reduced && visible) raf = requestAnimationFrame(frame);
    // At the lowest level draw every other frame (about 30 fps).
    if (level >= 3 && !reduced) {
      skip = !skip;
      if (skip) return;
    }
    const ms = now - last;
    const dt = Math.min(0.05, ms / 1000);
    last = now;
    if (!reduced) adapt(level >= 3 ? ms / 2 : ms);
    if (!reduced) t = (t + dt) % LOOP;
    for (const c of clouds) {
      c.position.x += c.userData.speed * dt;
      if (!c.userData.far && c.position.x > H.x + CLOUD_SPAN) c.position.x -= CLOUD_SPAN * 2;
    }
    buildAt(t);
    cameraAt(t);
    sky.position.copy(camera.position);
    report(t);
    renderer.render(scene, camera);
  }

  const ro = new ResizeObserver(() => {
    resize();
    if (reduced) frame(performance.now());
  });
  ro.observe(canvas);
  const io = new IntersectionObserver(([e]) => {
    const was = visible;
    visible = e.isIntersecting;
    if (visible && !was && !reduced) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  });
  io.observe(canvas);
  const onPointer = (e: PointerEvent) => {
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1));
  };
  window.addEventListener("pointermove", onPointer, { passive: true });

  resize();
  raf = requestAnimationFrame(frame);

  return {
    /** Jump to a step (0..3), e.g. when its label is clicked. */
    goTo(s: number) {
      t = STEP_START[Math.max(0, Math.min(3, s))] + 0.01;
      if (reduced) frame(performance.now());
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onPointer);
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((mm) => mm.dispose());
      });
      tex.forEach((x) => x.dispose());
      renderer.dispose();
    },
  };
}
