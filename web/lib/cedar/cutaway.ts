import type { XPart } from "../phase10b/scene3dx";

const envelope = new Set(["wall", "sill", "column", "lintel", "chajja", "ledge", "frame", "door", "window"]);

// Slice the displayed wall solids only. The plan, openings, collision geometry,
// renderings of other floors and all service routes keep their true dimensions.
export function cutWalls(parts: XPart[], level: number, elevation: number) {
  const result: XPart[] = [];
  for (const p of parts) {
    if (p.level !== level || !envelope.has(p.kind)) { result.push(p); continue; }
    const bottom = p.c[2] - p.s[2] / 2;
    const height = Math.min(p.s[2], elevation - bottom);
    if (height > 0.001) result.push({ ...p, s: [p.s[0], p.s[1], height], c: [p.c[0], p.c[1], bottom + height / 2] });
  }
  return result;
}
