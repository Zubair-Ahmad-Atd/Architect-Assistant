"use client";
// The room list worked out by the server (api/app/brief/templates.py), per floor.

import type { Rooms } from "@/lib/phase6/brief";
import styles from "./brief.module.css";

export default function RoomList({ rooms, compact = false }: { rooms: Rooms; compact?: boolean }) {
  return (
    <section className={styles.rooms} aria-labelledby="rooms-h">
      <h3 id="rooms-h">Room list ({rooms.total_rooms} rooms, about {rooms.total_with_walls_sqft.toLocaleString()} sq ft)</h3>
      {rooms.warnings.map((w, i) => <p key={i} className={styles.warn}>{w}</p>)}
      {rooms.floors.map((fl) => (
        <div key={fl.level} className={styles.roomFloor}>
          <div className={styles.roomHead}>
            <strong>{fl.name}</strong> <span className={styles.tag}>{fl.use_label}</span>
            <span className={fl.fits === false ? styles.over : styles.muted}>
              {fl.with_walls_sqft.toLocaleString()} sq ft with walls
              {fl.max_covered_sqft != null && ` of ${fl.max_covered_sqft.toLocaleString()} allowed`}
            </span>
          </div>
          {!compact && (
            <table className={styles.table}>
              <thead><tr><th>Room</th><th>Size (ft)</th><th>Area</th></tr></thead>
              <tbody>
                {fl.rooms.map((r) => (
                  <tr key={r.id} title={r.why}>
                    <td>{r.name}</td>
                    <td>{r.width_ft} × {r.length_ft}</td>
                    <td>{r.area_sqft} sq ft</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {compact && <p className={styles.muted}>{fl.rooms.map((r) => r.name).join(", ")}</p>}
        </div>
      ))}
      {rooms.features.length > 0 && (
        <ul className={styles.features}>
          {rooms.features.map((f) => <li key={f.key}><strong>{f.label}.</strong> {f.note}</li>)}
        </ul>
      )}
      <p className={styles.muted}>{rooms.assumption} Sizes are targets; Phase 8 places and fits them.</p>
    </section>
  );
}
