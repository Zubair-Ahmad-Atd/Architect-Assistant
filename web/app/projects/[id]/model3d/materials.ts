// Phase 10B: materials for the 3D model, made in the browser (no image files to download):
// small canvas textures (plaster, concrete, stone, marble, wooden floor, tiles, door wood,
// grass, paving, asphalt) and a sky. Textures are laid in WORLD feet (not stretched per box),
// so one instanced mesh can hold walls of any size and the tiles stay 1 or 2 ft everywhere.

import * as THREE from "three";

import type { MatKey } from "@/lib/phase10b/scene3dx";

type Painter = (g: CanvasRenderingContext2D, n: number) => void;

function rand(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function canvasTex(n: number, paint: Painter, srgb = true): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!;
  paint(g, n);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function noise(g: CanvasRenderingContext2D, n: number, base: [number, number, number], amp: number, seed: number, dots = 9000, size = 2) {
  g.fillStyle = `rgb(${base.join(",")})`;
  g.fillRect(0, 0, n, n);
  const r = rand(seed);
  for (let i = 0; i < dots; i++) {
    const v = (r() - 0.5) * amp;
    g.fillStyle = `rgba(${v > 0 ? "255,255,255" : "0,0,0"},${Math.abs(v) / 255})`;
    g.fillRect(r() * n, r() * n, size * (0.5 + r()), size * (0.5 + r()));
  }
}

const P: Record<string, Painter> = {
  plaster: (g, n) => noise(g, n, [246, 242, 235], 26, 1, 14000, 2),
  concrete: (g, n) => noise(g, n, [222, 219, 213], 34, 2, 12000, 2),
  stone: (g, n) => {
    noise(g, n, [196, 188, 175], 40, 3, 9000, 3);
    g.strokeStyle = "rgba(90,80,65,0.35)"; g.lineWidth = 2;
    for (const y of [0, n / 2]) { g.beginPath(); g.moveTo(0, y); g.lineTo(n, y); g.stroke(); }
    for (const [x, y] of [[0, 0], [n / 2, n / 2]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + n / 2); g.stroke(); }
  },
  marble: (g, n) => {
    noise(g, n, [244, 240, 233], 14, 4, 6000, 3);
    const r = rand(44);
    g.strokeStyle = "rgba(150,140,128,0.18)"; g.lineWidth = 1.2;
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      let x = r() * n, y = r() * n;
      g.moveTo(x, y);
      for (let k = 0; k < 8; k++) { x += (r() - 0.3) * n * 0.18; y += (r() - 0.5) * n * 0.12; g.lineTo(x, y); }
      g.stroke();
    }
    g.strokeStyle = "rgba(120,110,100,0.35)"; g.lineWidth = 2;          // 2 x 2 ft tile joints (texture = 2 ft)
    g.strokeRect(0, 0, n, n);
  },
  wood: (g, n) => {
    const r = rand(5);
    const rows = 8;                                                   // 8 planks across 4 ft = 6 in planks
    for (let i = 0; i < rows; i++) {
      const tone = 168 + Math.floor(r() * 34);
      g.fillStyle = `rgb(${tone + 40},${tone + 6},${tone - 40})`;
      g.fillRect(0, (i * n) / rows, n, n / rows);
      g.strokeStyle = "rgba(80,50,20,0.15)";
      for (let k = 0; k < 14; k++) {
        const y = (i * n) / rows + r() * (n / rows);
        g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(n * 0.3, y + r() * 3 - 1.5, n * 0.6, y + r() * 3 - 1.5, n, y); g.stroke();
      }
      g.fillStyle = "rgba(60,35,15,0.45)";
      g.fillRect(0, (i * n) / rows, n, 1.5);
      const cut = r() * n;
      g.fillRect(cut, (i * n) / rows, 1.5, n / rows);
    }
  },
  tileS: (g, n) => {
    noise(g, n, [236, 240, 242], 12, 6, 3000, 2);
    g.strokeStyle = "rgba(120,135,145,0.55)"; g.lineWidth = 3;
    g.strokeRect(0, 0, n, n);
  },
  tileL: (g, n) => {
    noise(g, n, [238, 238, 232], 14, 7, 4000, 2);
    g.strokeStyle = "rgba(120,120,110,0.5)"; g.lineWidth = 3;
    g.strokeRect(0, 0, n, n);
  },
  floorPlain: (g, n) => noise(g, n, [226, 222, 214], 20, 8, 6000, 2),
  doorWood: (g, n) => {
    const r = rand(9);
    g.fillStyle = "rgb(122,80,46)"; g.fillRect(0, 0, n, n);
    g.strokeStyle = "rgba(60,32,12,0.3)";
    for (let k = 0; k < 90; k++) {
      const x = r() * n;
      g.lineWidth = 0.5 + r() * 1.5;
      g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + r() * 6 - 3, n * 0.3, x + r() * 6 - 3, n * 0.7, x, n); g.stroke();
    }
  },
  grass: (g, n) => {
    noise(g, n, [104, 158, 72], 70, 10, 26000, 2);
    const r = rand(11);
    for (let i = 0; i < 600; i++) {
      g.strokeStyle = `rgba(${50 + r() * 40},${115 + r() * 50},${35 + r() * 30},0.5)`;
      const x = r() * n, y = r() * n;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + r() * 3 - 1.5, y - 3 - r() * 4); g.stroke();
    }
  },
  paving: (g, n) => {
    noise(g, n, [208, 202, 192], 30, 12, 8000, 2);
    g.strokeStyle = "rgba(110,100,90,0.45)"; g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(0, (i * n) / 4); g.lineTo(n, (i * n) / 4); g.stroke(); }
    for (let i = 0; i < 4; i++) for (let k = 0; k <= 2; k++) {
      const x = ((k + (i % 2) * 0.5) * n) / 2;
      g.beginPath(); g.moveTo(x, (i * n) / 4); g.lineTo(x, ((i + 1) * n) / 4); g.stroke();
    }
  },
  asphalt: (g, n) => noise(g, n, [88, 90, 94], 40, 13, 20000, 2),
  // Phase 10d
  granite: (g, n) => {
    noise(g, n, [200, 200, 198], 60, 14, 16000, 2);
    const r = rand(15);
    for (let i = 0; i < 2200; i++) { g.fillStyle = `rgba(${r() > 0.5 ? "20,20,22" : "255,255,255"},${0.25 + r() * 0.4})`; g.fillRect(r() * n, r() * n, 1 + r() * 2, 1 + r() * 2); }
  },
  linen: (g, n) => {
    noise(g, n, [246, 244, 239], 10, 16, 3000, 1);
    g.strokeStyle = "rgba(0,0,0,0.035)";
    for (let i = 0; i < n; i += 3) { g.beginPath(); g.moveTo(0, i); g.lineTo(n, i); g.stroke(); g.beginPath(); g.moveTo(i, 0); g.lineTo(i, n); g.stroke(); }
  },
  weave: (g, n) => {
    // a fine, soft fabric weave (only a little light and dark)
    g.fillStyle = "rgb(228,228,228)"; g.fillRect(0, 0, n, n);
    const c = n / 64;
    for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) {
      if ((i + j) % 2) continue;
      g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(i * c, j * c, c, c);
    }
    const r = rand(20);
    for (let k = 0; k < 4000; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.05})`; g.fillRect(r() * n, r() * n, 2, 2); }
  },
  ceilingTile: (g, n) => noise(g, n, [250, 249, 245], 8, 17, 5000, 2),
  lawn: (g, n) => {
    noise(g, n, [181, 198, 172], 26, 18, 22000, 2);
    const r = rand(19);
    for (let i = 0; i < 500; i++) {
      g.strokeStyle = `rgba(${120 + r() * 30},${150 + r() * 30},${110 + r() * 20},0.35)`;
      const x = r() * n, y = r() * n;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + r() * 3 - 1.5, y - 3 - r() * 4); g.stroke();
    }
  },
};

// feet covered by one repeat of each texture
const SCALE: Record<string, number> = {
  plaster: 6, concrete: 8, stone: 3, marble: 2, wood: 4, tileS: 1, tileL: 2, floorPlain: 6, doorWood: 3, grass: 12,
  paving: 3, asphalt: 14, parapet: 6, lawn: 12, granite: 2.5, linen: 1.5, weave: 0.5, ceilingTile: 4, photoWood: 2.6,
};

// Phase 10d: a real wood photo (Poly Haven "Wood Table 001", CC0) for furniture and wooden floors.
// Until it has loaded (or if the file is missing) the painted wood above is used; when it arrives,
// every material that uses it gets the new picture.
const photoMats = new Set<THREE.MeshStandardMaterial>();
let photo: THREE.Texture | null = null;
let photoAsked = false;
function photoWood(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  photoMats.add(m);
  if (photo) { m.map = photo; return m; }
  m.map = texture("wood");
  if (!photoAsked && typeof window !== "undefined") {
    photoAsked = true;
    new THREE.TextureLoader().load("/textures/wood-color.jpg", (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      photo = t;
      photoMats.forEach((mm) => { mm.map = t; mm.needsUpdate = true; });
      onTextureLoaded.forEach((f) => f());
    }, undefined, () => {});
  }
  return m;
}
/** Called when a picture texture has arrived (the viewer redraws). */
export const onTextureLoaded = new Set<() => void>();

const texCache = new Map<string, THREE.Texture>();
export function texture(name: string): THREE.Texture {
  let t = texCache.get(name);
  if (!t) { t = canvasTex(name === "grass" || name === "asphalt" || name === "lawn" ? 512 : 256, P[name] ?? P.plaster); texCache.set(name, t); }
  return t;
}

/** Use world-space coordinates (feet / scale) instead of the box's own UVs: pick the plane
 * the face lies in from its normal (a cheap "box projection"). Works with instancing. */
export function worldUV(m: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial, scaleFt: number) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWScale = { value: 1 / scaleFt };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;")
      .replace("#include <worldpos_vertex>", `#include <worldpos_vertex>
        vec4 wq = vec4( transformed, 1.0 );
        vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          wq = instanceMatrix * wq;
          wn = mat3( instanceMatrix ) * wn;
        #endif
        wq = modelMatrix * wq;
        vWPos = wq.xyz;
        vWNorm = normalize( mat3( modelMatrix ) * wn );`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\nuniform float uWScale;")
      .replace("#include <map_fragment>", `
        vec3 wa = abs( vWNorm );
        vec2 wuv = wa.z > max( wa.x, wa.y ) ? vWPos.xy : ( wa.x > wa.y ? vWPos.yz : vWPos.xz );
        diffuseColor *= texture2D( map, wuv * uWScale );`);
  };
  m.customProgramCacheKey = () => `wuv-${scaleFt}`;
}

const matCache = new Map<string, THREE.Material>();

/** The three.js material for a material key (shared, made once). */
export function material(key: MatKey | "grass" | "paving" | "asphalt" | "lawn"): THREE.Material {
  const hit = matCache.get(key);
  if (hit) return hit;
  let m: THREE.Material;
  const tex = (name: string, rough: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
    const mm = new THREE.MeshStandardMaterial({ map: texture(name), roughness: rough, metalness: 0, ...extra });
    worldUV(mm, SCALE[name] ?? 4);
    return mm;
  };
  switch (key) {
    case "plaster": m = tex("plaster", 0.92); break;
    case "parapet": m = tex("plaster", 0.95); break;
    case "concrete": m = tex("concrete", 0.9); break;
    case "stone": m = tex("stone", 0.85); break;
    case "marble": m = tex("marble", 0.32, { envMapIntensity: 0.7 }); break;
    case "wood": m = tex("wood", 0.55); break;
    case "tileS": m = tex("tileS", 0.35); break;
    case "tileL": m = tex("tileL", 0.4); break;
    case "floorPlain": m = tex("floorPlain", 0.8); break;
    case "doorWood": m = tex("doorWood", 0.6); break;
    case "grass": m = tex("grass", 1); break;
    case "lawn": m = tex("lawn", 1); break;
    case "paving": m = tex("paving", 0.9); break;
    case "asphalt": m = tex("asphalt", 0.95); break;
    case "frame": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.35, metalness: 0.6 }); break;
    case "glass": m = new THREE.MeshPhysicalMaterial({ color: "#a9c9dc", roughness: 0.04, metalness: 0.0, transparent: true,
      opacity: 0.32, depthWrite: false, envMapIntensity: 1.6, side: THREE.DoubleSide, clearcoat: 1 }); break;
    case "tank": m = new THREE.MeshStandardMaterial({ color: "#232527", roughness: 0.55, metalness: 0.05 }); break;
    case "solar": m = new THREE.MeshStandardMaterial({ color: "#1b2a4a", roughness: 0.18, metalness: 0.45, envMapIntensity: 1.4 }); break;
    case "fabric": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.95 }); break;
    case "ceramic": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.12, envMapIntensity: 1 }); break;
    case "steel": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.3, metalness: 0.7 }); break;
    // Phase 10d: furniture, ceilings, lights, the little person
    case "furn": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.45 }); break;
    case "fWood": { const mm = photoWood(new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0 })); worldUV(mm, SCALE.photoWood); m = mm; break; }
    case "velvet": {
      // Phase 10e: a standard material (sheen made every frame slower for little gain)
      const mm = new THREE.MeshStandardMaterial({ map: texture("weave"), color: "#ffffff", roughness: 0.86 });
      worldUV(mm, SCALE.weave); m = mm; break;
    }
    case "linen": m = tex("linen", 0.95); break;
    case "lampShade": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9, emissive: "#ffe2b0", emissiveIntensity: 0.55 }); break;
    case "screen": m = new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.08, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.2 }); break;
    case "fruit": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.45 }); break;
    case "stoneTop": m = tex("granite", 0.22, { envMapIntensity: 0.9 }); break;
    case "mirror": m = new THREE.MeshStandardMaterial({ color: "#e9eef0", roughness: 0.02, metalness: 1, envMapIntensity: 1.4 }); break;
    case "paint": m = new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.32, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 }); break;
    case "carGlass": m = new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.05, metalness: 0.2, clearcoat: 1, envMapIntensity: 1.5 }); break;
    case "rubber": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9 }); break;
    case "lamp": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.4, emissive: "#fff1d6", emissiveIntensity: 1.6 }); break;
    case "tail": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.3, emissive: "#8a1a10", emissiveIntensity: 0.8 }); break;
    case "ceiling": m = tex("ceilingTile", 0.97, { side: THREE.DoubleSide }); break;
    case "skin": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.6 }); break;
    case "cloth": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.85 }); break;
    case "hair": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.75 }); break;
    // Phase 10e: building services (colour per instance)
    case "pipe": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.38, metalness: 0.05 }); break;
    case "duct": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.42, metalness: 0.55 }); break;
    case "unit": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.35 }); break;
    case "grille": m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.6, metalness: 0.3 }); break;
    default: m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.7 }); break;
  }
  matCache.set(key, m);
  return m;
}

// Phase 10e: "X-ray" — the building turns see-through so the services inside stand out.
const GHOST = new Set(["plaster", "parapet", "concrete", "stone", "marble", "wood", "tileS", "tileL", "floorPlain", "doorWood", "frame",
  "ceiling", "tank", "solar"]);
export const isGhostable = (key: string) => GHOST.has(key);
const ghostCache = new Map<string, THREE.Material>();
export function ghost(key: MatKey): THREE.Material {
  let g = ghostCache.get(key);
  if (!g) {
    const m = (material(key) as THREE.MeshStandardMaterial).clone();
    m.transparent = true;
    m.opacity = key === "marble" || key === "wood" || key === "tileS" || key === "tileL" || key === "floorPlain" || key === "stone" ? 0.32 : 0.13;
    m.depthWrite = false;
    m.onBeforeCompile = (material(key) as THREE.MeshStandardMaterial).onBeforeCompile;
    m.customProgramCacheKey = (material(key) as THREE.MeshStandardMaterial).customProgramCacheKey;
    ghostCache.set(key, m);
    g = m;
  }
  return g;
}

/** A sky as an equirectangular picture (z up is handled by turning the background): blue at
 * the top, pale at the horizon, a warm glow round the sun, warm ground below the horizon. */
export function skyTexture(): THREE.Texture {
  const hit = texCache.get("__sky");
  if (hit) return hit;
  const w = 1024, h = 512;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, "#2a68b3");
  grd.addColorStop(0.3, "#62a0da");
  grd.addColorStop(0.47, "#c9e0f2");
  grd.addColorStop(0.5, "#e8ecea");
  grd.addColorStop(0.53, "#b8b2a2");
  grd.addColorStop(1, "#7d776a");
  g.fillStyle = grd;
  g.fillRect(0, 0, w, h);
  // sun glow
  const sx = w * 0.62, sy = h * 0.22;
  const sun = g.createRadialGradient(sx, sy, 2, sx, sy, 160);
  sun.addColorStop(0, "rgba(255,250,235,1)");
  sun.addColorStop(0.08, "rgba(255,244,214,0.9)");
  sun.addColorStop(1, "rgba(255,240,210,0)");
  g.fillStyle = sun;
  g.fillRect(0, 0, w, h);
  // a few soft clouds
  const r = rand(21);
  for (let i = 0; i < 26; i++) {
    const x = r() * w, y = h * (0.12 + r() * 0.3), rr = 18 + r() * 50;
    const cl = g.createRadialGradient(x, y, 1, x, y, rr);
    cl.addColorStop(0, "rgba(255,255,255,0.55)");
    cl.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = cl;
    g.beginPath(); g.ellipse(x, y, rr * 2.2, rr * 0.7, 0, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set("__sky", t);
  return t;
}

/** A small picture with a room name (and its area) for the 3D labels. */
export function labelTexture(text: string, sub: string): { tex: THREE.CanvasTexture; aspect: number } {
  const key = `__lab:${text}:${sub}`;
  const hit = texCache.get(key) as THREE.CanvasTexture | undefined;
  const c = hit?.image as HTMLCanvasElement | undefined;
  if (hit && c) return { tex: hit, aspect: c.width / c.height };
  const cv = document.createElement("canvas");
  const g = cv.getContext("2d")!;
  g.font = "700 44px Arial, sans-serif";
  const w = Math.ceil(Math.max(g.measureText(text).width, 160)) + 40;
  cv.width = w; cv.height = 110;
  const g2 = cv.getContext("2d")!;
  g2.fillStyle = "rgba(255,255,255,0.88)";
  g2.beginPath(); g2.roundRect(2, 2, w - 4, 106, 18); g2.fill();
  g2.fillStyle = "#16181b"; g2.font = "700 44px Arial, sans-serif"; g2.textAlign = "center";
  g2.fillText(text, w / 2, 52);
  g2.fillStyle = "#4a4e55"; g2.font = "32px Arial, sans-serif";
  g2.fillText(sub, w / 2, 92);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return { tex: t, aspect: w / 110 };
}
