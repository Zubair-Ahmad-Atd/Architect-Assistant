// The site the plot editor edits, and how it is sent to the API (api/app/site/models.py).

import { api, jsonBody } from "../api";
import type { Pt } from "./geometry";
import { isFeatureKind, type Feature } from "./surroundings";

export const TAGS = ["road", "park", "building", "mosque", "school", "nala", "open"] as const;
export type Tag = (typeof TAGS)[number];

export const TAG_LABEL: Record<Tag, string> = {
  road: "Road", park: "Park", building: "Building", mosque: "Mosque",
  school: "School", nala: "Nala (drain)", open: "Open / empty plot",
};
export const TAG_COLOUR: Record<Tag, string> = {
  road: "#5b6068", park: "#2f8a4a", building: "#9a6a3c", mosque: "#11807a",
  school: "#7a4fb0", nala: "#2a6fc0", open: "#b9b5ad",
};

export type Edge = {
  tag: Tag;
  road_width_ft?: number;
  neighbour_height_ft?: number;
  gap_ft?: number;
  level_diff_ft: number;
  noisy: boolean;
  privacy: boolean;
  is_front: boolean;
};

export type SiteObject = {
  id: string;                       // editor only, not sent
  kind: "tree" | "electric_pole";
  x_ft: number;
  y_ft: number;
  action: "keep" | "remove";
  size_ft?: number;                 // tree canopy across
};

/** How the outline was made. "sides" keeps the typed table so the server checks closure. */
export type Source = { mode: "corners" } | { mode: "sides"; lengths: number[]; angles: number[] };

/** Everything that undo/redo tracks. */
export type EditorState = {
  corners: Pt[];
  closed: boolean;
  source: Source;
  edges: Edge[];
  north_deg: number;
  slope_pct: number;
  level_above_road_ft: number;
  objects: SiteObject[];
  features: Feature[];              // surroundings drawn round the plot
};

export const blankEdge = (): Edge => ({ tag: "open", level_diff_ft: 0, noisy: false, privacy: false, is_front: false });

/** Sensible starting values when a tag is dropped on a side. */
export function edgeWithTag(e: Edge, tag: Tag): Edge {
  const next: Edge = { ...e, tag };
  if (tag === "road") next.road_width_ft = e.road_width_ft ?? 30;
  else delete next.road_width_ft;
  if (tag === "building") {
    next.neighbour_height_ft = e.neighbour_height_ft ?? 20;
    next.gap_ft = e.gap_ft ?? 0;
  }
  return next;
}

export const emptyState = (): EditorState => ({
  corners: [], closed: false, source: { mode: "corners" }, edges: [],
  north_deg: 0, slope_pct: 0, level_above_road_ft: 0, objects: [], features: [],
});

/** Keep one edge per side after the corners change. */
export function fitEdges(edges: Edge[], n: number): Edge[] {
  if (edges.length === n) return edges;
  if (edges.length > n) return edges.slice(0, n);
  return [...edges, ...Array.from({ length: n - edges.length }, blankEdge)];
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The JSON body for POST /api/site/check and PUT /api/projects/{id}/site. */
export function toSiteJson(s: EditorState) {
  const plot = s.source.mode === "sides"
    ? { mode: "sides", lengths_ft: s.source.lengths, angles_deg: s.source.angles }
    : { mode: "corners", corners: s.corners.map((p) => ({ x_ft: r3(p.x), y_ft: r3(p.y) })) };
  return {
    site_version: 1,
    plot,
    edges: s.edges.map((e) => {
      const out: Record<string, unknown> = {
        tag: e.tag, level_diff_ft: e.level_diff_ft, noisy: e.noisy, privacy: e.privacy, is_front: e.is_front,
      };
      if (e.tag === "road") out.road_width_ft = e.road_width_ft ?? 30;
      if (e.neighbour_height_ft !== undefined && e.tag !== "road" && e.tag !== "open") out.neighbour_height_ft = e.neighbour_height_ft;
      if (e.gap_ft !== undefined && e.tag !== "road" && e.tag !== "open") out.gap_ft = e.gap_ft;
      return out;
    }),
    north_deg: ((s.north_deg % 360) + 360) % 360,
    slope_pct: s.slope_pct,
    level_above_road_ft: s.level_above_road_ft,
    objects: s.objects.map(({ kind, x_ft, y_ft, action, size_ft }) => ({
      kind, x_ft: r3(x_ft), y_ft: r3(y_ft), action, ...(size_ft !== undefined ? { size_ft: r3(size_ft) } : {}),
    })),
    features: s.features.map((f) => {
      const out: Record<string, unknown> = {
        kind: f.kind, x_ft: r3(f.x_ft), y_ft: r3(f.y_ft),
        length_ft: r3(f.length_ft), width_ft: r3(f.width_ft), angle_deg: r3(f.angle_deg),
      };
      if (f.name && f.name.trim()) out.name = f.name.trim().slice(0, 60);
      if (f.height_ft !== undefined) out.height_ft = r3(f.height_ft);
      return out;
    }),
  };
}

export type SideScore = {
  index: number; tag: Tag; faces: string; bearing_deg: number; length_ft: number;
  access: number; view: number; privacy: number; noise: number; sun: number; total: number; reasons: string[];
};
export type SiteAnswer = {
  site: ReturnType<typeof toSiteJson> | null;
  shape: { corners: { x_ft: number; y_ft: number }[]; area_sqft: number; area_sqyd: number } | null;
  scores: { sides: SideScore[]; best: Record<string, number> } | null;
};

/** Back from the server into the editor. */
export function fromAnswer(a: SiteAnswer): EditorState | null {
  if (!a.site || !a.shape) return null;
  const site = a.site as unknown as {
    plot: { mode: string; lengths_ft?: number[]; angles_deg?: number[] };
    edges: Edge[]; north_deg: number; slope_pct: number; level_above_road_ft: number;
    objects: Omit<SiteObject, "id">[];
    features?: Omit<Feature, "id">[];
  };
  const corners = a.shape.corners.map((c) => ({ x: c.x_ft, y: c.y_ft }));
  return {
    corners, closed: true,
    source: site.plot.mode === "sides"
      ? { mode: "sides", lengths: site.plot.lengths_ft ?? [], angles: site.plot.angles_deg ?? [] }
      : { mode: "corners" },
    edges: fitEdges(site.edges.map((e) => ({ ...blankEdge(), ...stripNulls(e) })), corners.length),
    north_deg: site.north_deg, slope_pct: site.slope_pct, level_above_road_ft: site.level_above_road_ft,
    objects: site.objects.map((o, i) => ({ ...stripNulls(o), id: `o${i}-${Date.now()}` })),
    features: (site.features ?? []).filter((f) => isFeatureKind(f.kind))
      .map((f, i) => ({ ...stripNulls(f), id: `f${i}-${Date.now()}` })),
  };
}

function stripNulls<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null)) as T;
}

export const loadSite = (projectId: string) => api<SiteAnswer>(`/api/projects/${projectId}/site`);
export const checkSite = (s: EditorState, signal?: AbortSignal) =>
  api<SiteAnswer>("/api/site/check", { method: "POST", ...jsonBody(toSiteJson(s)), signal });
export const saveSite = (projectId: string, s: EditorState) =>
  api<SiteAnswer>(`/api/projects/${projectId}/site`, { method: "PUT", ...jsonBody(toSiteJson(s)) });
