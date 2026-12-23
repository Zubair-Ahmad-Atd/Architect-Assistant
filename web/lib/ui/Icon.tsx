// Thin line icons for the Plotwise interface: one 24 x 24 grid, 1.6 stroke, round ends.
// Drawn for Plotwise (no icon package needed). Use <Icon name="home" /> and colour it with CSS `color`.
import type { CSSProperties } from "react";

const PATHS = {
  home: "M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  bell: "M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2.2 2.2 0 0 0 4 0",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5",
  plus: "M12 5v14M5 12h14",
  arrowUp: "M12 19V5M6 11l6-6 6 6",
  arrowLeft: "M19 12H5M11 6l-6 6 6 6",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  book: "M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19M9 7h6",
  folder: "M3.5 6.5A1.5 1.5 0 0 1 5 5h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z",
  logout: "M15 4h3a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 18 20h-3M10 8l-4 4 4 4M6 12h9",
  trash: "M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12.5h9l1-12.5M9.5 7V4.5h5V7",
  help: "M9.5 9.2a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6v.6M12 17h.01",
  // the steps of a project
  plot: "M4 7.5 9 5l6 2.5L20 5v11.5L15 19l-6-2.5L4 19zM9 5v11.5M15 7.5V19",
  trees: "M8 20v-4M8 16a4 4 0 0 0 3.6-5.8A4 4 0 1 0 4.4 10.2 4 4 0 0 0 8 16zM16.5 20v-6M14 14h5l-2.5-7z",
  layers: "M12 4 3.5 8.5 12 13l8.5-4.5zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5",
  building: "M5 21V5.5A1.5 1.5 0 0 1 6.5 4h7A1.5 1.5 0 0 1 15 5.5V21M15 10h3.5a1.5 1.5 0 0 1 1.5 1.5V21M3 21h18M8.5 8h3M8.5 12h3M8.5 16h3",
  rooms: "M4 4h16v16H4zM4 11h7M11 4v16M11 14h9",
  people: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.9-3.2 3.3-5 6.5-5s5.6 1.8 6.5 5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 15.3c1.7.7 2.9 2.3 3.5 4.7",
  wallet: "M4 7.5A1.5 1.5 0 0 1 5.5 6H18a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 18zM4 9h15.5M15.5 14h1",
  droplet: "M12 3.5s6 6.4 6 10.7a6 6 0 0 1-12 0c0-4.3 6-10.7 6-10.7z",
  sparkle: "M12 3.5l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8zM18.5 16l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z",
  shield: "M12 3.5 19 6v5.5c0 4.4-3 7.8-7 9-4-1.2-7-4.6-7-9V6zM9 12l2 2 4-4",
  ruler: "M4 16.5 16.5 4 20 7.5 7.5 20zM8 12.5l1.8 1.8M10.8 9.7l1.8 1.8M13.6 6.9l1.8 1.8",
  cube: "M12 3 20 7.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
  columns: "M3.5 20.5h17M4.5 6.5h15L12 3zM7 9.5v8M12 9.5v8M17 9.5v8",
  download: "M12 4v11M7 10.5l5 5 5-5M4.5 19.5h15",
  // quick-start chips
  clinic: "M4 21V8l8-4.5L20 8v13M3 21h18M12 9.5v6M9 12.5h6",
  office: "M4 5.5h16v10H4zM9 20h6M12 15.5V20",
  flats: "M4 21V4h9v17M13 9h7v12M3 21h18M7 8h3M7 12h3M7 16h3M16 13h1M16 17h1",
  shop: "M4.5 9.5V20h15V9.5M3.5 9.5 5.5 4h13l2 5.5zM3.5 9.5c0 1.4 1.3 2.5 2.9 2.5s2.8-1.1 2.8-2.5c0 1.4 1.3 2.5 2.8 2.5s2.8-1.1 2.8-2.5c0 1.4 1.3 2.5 2.8 2.5s2.9-1.1 2.9-2.5M10 20v-5h4v5",
} as const;

export type IconName = keyof typeof PATHS;

export default function Icon({ name, size = 20, className, style, title }: {
  name: IconName; size?: number; className?: string; style?: CSSProperties; title?: string;
}) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"
      className={className} style={{ flex: "none", ...style }}
      role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The Plotwise mark (same as on the landing page), as a small square logo. */
export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flex: "none" }}>
      <rect x="3" y="3" width="26" height="26" rx="7" fill="#1f2329" />
      <path d="M9 23V9h14v14H15" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M15 23a6 6 0 0 1-6-6" fill="none" stroke="#fff" strokeWidth="1.6" strokeDasharray="2 2" />
    </svg>
  );
}

/** "5 minutes ago", "2 days ago"… for the project cards. */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  const units: [number, string][] = [[31536000, "year"], [2592000, "month"], [604800, "week"], [86400, "day"], [3600, "hour"], [60, "minute"]];
  for (const [n, u] of units) {
    const v = Math.floor(s / n);
    if (v >= 1) return `${v} ${u}${v > 1 ? "s" : ""} ago`;
  }
  return "just now";
}
