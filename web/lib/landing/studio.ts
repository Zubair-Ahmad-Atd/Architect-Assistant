import * as T from "three";
import { builder, grounds, module3D } from "./maquette";
import { clamp, move, site, storey, type Example, type Point, type Room } from "./layout";

type Hooks = {
  edit(rooms: Room[]): void;
  select(id: string): void;
  start(): void;
  changed(): void;
};
export type Model = ReturnType<typeof createStudio>;

export function createStudio(canvas: HTMLCanvasElement, example: Example, hooks: Hooks) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const context = renderer.getContext();
  const dbg = context.getExtension("WEBGL_debug_renderer_info");
  const software =
    dbg && /swiftshader|llvmpipe|software/i.test(context.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
  const dpr = Math.min(software ? 1.2 : 2, Math.max(1, window.devicePixelRatio));
  renderer.setPixelRatio(dpr);
  const scene = new T.Scene();
  const root = new T.Group();
  const camera = new T.OrthographicCamera(-12, 12, 10, -10, 0.1, 140);
  const fill = new T.HemisphereLight(0xf4f8ff, 0xfff3e5, 1.96);
  const sun = new T.DirectionalLight(0xfff7e9, 2.13);
  sun.position.set(-8, 16, 9);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 0.2, far: 55 });
  sun.shadow.mapSize.setScalar(software ? 1024 : 1536);
  sun.shadow.normalBias = 0.023;
  sun.shadow.bias = -0.00032;
  sun.shadow.radius = 3.6;
  renderer.shadowMap.autoUpdate = false;
  scene.add(root, fill, sun);
  const b = builder();
  const siteGroup = new T.Group();
  root.add(siteGroup);
  grounds(b, siteGroup, example.pool);
  let rooms = example.rooms;
  const wings = rooms.map((room) => {
    const group = module3D(
      b,
      room,
      rooms.some((r) => r.upper === room.id),
    );
    root.add(group);
    return group;
  });
  const outline = new T.Box3Helper(new T.Box3(), 0xe95829);
  outline.visible = false;
  scene.add(outline);
  const ray = new T.Raycaster(),
    pointer = new T.Vector2();
  const elevation = new T.Plane(new T.Vector3(0, 1, 0), 0);
  const volumes = rooms.map(() => new T.Box3());
  let dragging: {
    id: string;
    origin: Point;
    source: Room[];
    x: number;
    y: number;
    angle: number;
    tilt: number;
    changed: boolean;
  } | null = null;
  let angle = 0.57,
    tilt = 0.54,
    zoom = 1,
    width = 0,
    height = 0,
    frame = 0,
    dirty = true;
  let tracking: number | null = null,
    selected = "",
    showOnly = false;
  const callout = canvas.parentElement!.querySelector<HTMLElement>("[data-callout]");
  const dots = canvas.parentElement!.querySelectorAll<HTMLElement>("[data-measure]");
  const point = (x: number, y: number, z: number) => {
    const p = new T.Vector3(x, y, z).project(camera);
    return { x: ((p.x + 1) * width) / 2, y: ((1 - p.y) * height) / 2 };
  };
  function updateLabels() {
    const room = rooms.find((r) => r.id === selected) ?? rooms.find((r) => r.id === "suite")!;
    const pt = point(room.x, (room.upper ? storey : 0) + storey + 0.11, room.z);
    if (callout) {
      callout.style.left = clamp(pt.x, 78, width - 78) + "px";
      callout.style.top = clamp(pt.y, 62, height - 40) + "px";
    }
    const a = site.w / 2 + 0.82,
      c = site.d / 2 + 0.82;
    const sx = Math.sin(angle) > 0 ? 1 : -1,
      sz = Math.cos(angle) > 0 ? 1 : -1;
    const front = point(sx * a, -0.84, sz * c);
    [point(-sx * a, -0.84, sz * c), point(sx * a, -0.84, -sz * c)].forEach((other, i) => {
      const el = dots[i];
      if (!el) return;
      const dx = front.x - other.x,
        dy = front.y - other.y;
      const len = Math.hypot(dx, dy);
      el.style.width = len + "px";
      el.style.left = (other.x + front.x - len) * 0.5 + "px";
      el.style.top = (other.y + front.y) * 0.5 + "px";
      el.style.transform = "rotate(" + Math.atan2(dx < 0 ? -dy : dy, Math.abs(dx)) + "rad)";
      el.style.opacity = len < 88 || zoom > 1.1 ? "0" : "1";
    });
  }
  function draw() {
    frame = 0;
    if (!width || !height) return;
    const axisX = Math.sin(angle),
      axisZ = Math.cos(angle);
    const rangeX = Math.abs(axisZ) * site.w + Math.abs(axisX) * site.d;
    const depth = Math.abs(axisZ) * site.d + Math.abs(axisX) * site.w;
    const v =
      Math.max(((rangeX + 2.45) * height) / width, depth * Math.sin(tilt) + 5.1 * Math.cos(tilt) + 2.26) / zoom;
    camera.left = (-v * width) / height / 2;
    camera.right = -camera.left;
    camera.top = v / 2;
    camera.bottom = -v / 2;
    const center = 2.18;
    camera.position.set(axisX * 45 * Math.cos(tilt), center + 45 * Math.sin(tilt), axisZ * 45 * Math.cos(tilt));
    camera.lookAt(0, center, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (dirty) {
      rooms.forEach((r, i) => {
        const base = (r.upper ? storey : 0) + 0.067;
        const lift = dragging?.changed && (r.id === dragging.id || r.upper === dragging.id) ? 0.36 : 0;
        wings[i].position.set(r.x, base + lift, r.z);
        wings[i].visible = !showOnly || !r.upper;
        volumes[i].set(
          new T.Vector3(r.x - r.w / 2, base, r.z - r.d / 2),
          new T.Vector3(r.x + r.w / 2, base + storey + 0.12, r.z + r.d / 2),
        );
      });
      renderer.shadowMap.needsUpdate = true;
      dirty = false;
    }
    const n = rooms.findIndex((r) => r.id === selected);
    outline.visible = n !== -1 && wings[n].visible;
    if (outline.visible) {
      outline.box.copy(volumes[n]).expandByScalar(0.038);
      if (dragging?.changed) outline.box.translate(new T.Vector3(0, 0.36, 0));
    }
    updateLabels();
    renderer.render(scene, camera);
  }
  function request(rebuild = false) {
    dirty ||= rebuild;
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (width && height) {
      renderer.setSize(width, height, false);
      request();
    }
  }
  function cast(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    pointer.set((2 * (e.clientX - rect.left)) / rect.width - 1, 1 - (2 * (e.clientY - rect.top)) / rect.height);
    ray.setFromCamera(pointer, camera);
    const point = new T.Vector3();
    let closest = Infinity,
      index = -1;
    for (let i = 0; i < rooms.length; i++) {
      if (!wings[i].visible || !ray.ray.intersectBox(volumes[i], point)) continue;
      const distance = ray.ray.origin.distanceToSquared(point);
      if (distance < closest) {
        closest = distance;
        index = i;
      }
    }
    const p = ray.ray.intersectPlane(elevation, new T.Vector3());
    return { id: rooms[index]?.id ?? "", pos: { x: p?.x ?? 0, z: p?.z ?? 0 } };
  }
  function begin(e: PointerEvent) {
    if (e.button !== 0 || tracking !== null) return;
    tracking = e.pointerId;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    const hit = cast(e);
    // The visible hand and leader can be grabbed too, even above the roof.
    const tip = callout?.getBoundingClientRect();
    const onTip =
      tip &&
      tip.width > 0 &&
      e.clientX >= tip.left &&
      e.clientX <= tip.right &&
      e.clientY >= tip.top &&
      e.clientY <= tip.bottom;
    const id = onTip ? "suite" : hit.id,
      pos = hit.pos;
    dragging = { id, origin: pos, x: e.clientX, y: e.clientY, source: rooms, angle, tilt, changed: false };
    selected = id;
    hooks.select(id);
    canvas.style.cursor = "grabbing";
    request();
  }
  function motion(e: PointerEvent) {
    if (!dragging) {
      canvas.style.cursor = cast(e).id ? "move" : "grab";
      return;
    }
    if (e.pointerId !== tracking) return;
    const dx = e.clientX - dragging.x,
      dy = e.clientY - dragging.y;
    if (!dragging.changed && Math.hypot(dx, dy) < 3) return;
    if (!dragging.changed) {
      dragging.changed = true;
      renderer.setPixelRatio(software ? 0.72 : Math.min(1.35, dpr));
      hooks.start();
    }
    if (dragging.id) {
      const { pos } = cast(e);
      rooms = move(dragging.source, example.pool, dragging.id, {
        x: pos.x - dragging.origin.x,
        z: pos.z - dragging.origin.z,
      });
      request(true);
    } else {
      angle = dragging.angle - dx * 0.01;
      tilt = clamp(dragging.tilt + dy * 0.006, 0.25, 1.28);
      request();
    }
  }
  function end(e: PointerEvent) {
    if (!dragging || tracking !== e.pointerId) return;
    const previous = dragging;
    if (previous.changed) renderer.setPixelRatio(dpr);
    dragging = null;
    tracking = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    canvas.style.cursor = "grab";
    if (e.type === "pointercancel") {
      rooms = previous.source;
      angle = previous.angle;
      tilt = previous.tilt;
    } else if (previous.changed) {
      if (previous.id) hooks.edit(rooms);
      hooks.changed();
    }
    request(true);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  canvas.addEventListener("pointerdown", begin);
  canvas.addEventListener("pointermove", motion);
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("lostpointercapture", end);
  return {
    set(next: Room[], id: string, lower: boolean) {
      const changed = rooms !== next || showOnly !== lower;
      if (!dragging) rooms = next;
      selected = id;
      showOnly = lower;
      request(changed);
    },
    turn(dir: number) {
      angle += (dir * Math.PI) / 4;
      request();
    },
    magnify(dir: number) {
      zoom = clamp(zoom + dir * 0.15, 0.7, 1.75);
      request();
    },
    reset() {
      angle = 0.57;
      tilt = 0.54;
      zoom = 1;
      request(true);
    },
    dispose() {
      ro.disconnect();
      cancelAnimationFrame(frame);
      canvas.removeEventListener("pointerdown", begin);
      canvas.removeEventListener("pointermove", motion);
      canvas.removeEventListener("pointerup", end);
      canvas.removeEventListener("pointercancel", end);
      canvas.removeEventListener("lostpointercapture", end);
      outline.dispose();
      b.dispose(root);
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
}
