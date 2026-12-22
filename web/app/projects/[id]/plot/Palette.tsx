"use client";
// "Add to site": a small button that floats on the drawing and opens a library of things to put
// round the plot. A surrounding (road, school, park…) is dropped next to the plot: it lines up
// with the nearest wall at its real size. A tree or pole is dropped where it stands. "Noisy
// side" marks a side. Clicking a tile (instead of dragging) puts it in front of the selected side.

import { useEffect, useRef, useState } from "react";

import { FEATURE_INFO, type FeatureKind } from "@/lib/plot/surroundings";
import type { PaletteItem } from "./PlotCanvas";
import { SymbolSwatch } from "./Symbols";
import styles from "./plot.module.css";

const AROUND: FeatureKind[] = ["road", "nala", "building", "school", "mosque", "park", "hospital", "market", "open_plot"];
const SHORT: Partial<Record<FeatureKind, string>> = {
  nala: "Nala", building: "Building", hospital: "Hospital", market: "Shops", open_plot: "Empty plot",
};

export default function Palette({ closed, sideSelected, onPick, startOpen = false }: {
  closed: boolean; sideSelected: boolean; onPick: (item: PaletteItem) => void; startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // close on Escape or a click outside (but not while something is being dragged out of it)
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key); };
  }, [open]);

  const tile = (key: PaletteItem, label: string, full: string, usable: boolean, title: string) => (
    <li key={key}>
      <button
        type="button"
        draggable={usable}
        disabled={!usable}
        className={styles.tile}
        title={`${full}: ${title}`}
        aria-label={full}
        data-item={key}
        onDragStart={(e) => {
          e.dataTransfer.setData("application/x-naqsha", key);
          e.dataTransfer.effectAllowed = "copy";
          setDragging(true);
        }}
        onDragEnd={() => { setDragging(false); setOpen(false); }}
        onClick={() => { onPick(key); setOpen(false); }}
      >
        <SymbolSwatch kind={key} size={26} />
        <span>{label}</span>
      </button>
    </li>
  );

  const where = sideSelected ? "the selected side" : "side 1";
  return (
    <div className={styles.addWrap} ref={ref}>
      <button type="button" className={`${styles.dockBtn} ${open ? styles.dockBtnOn : ""}`} aria-expanded={open}
        aria-haspopup="dialog" onClick={() => setOpen((o) => !o)} title="Road, school, mosque, tree… (drag onto the drawing)">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M8 20v-4M8 16a4 4 0 0 0 3.6-5.8A4 4 0 1 0 4.4 10.2 4 4 0 0 0 8 16zM16.5 20v-6M14 14h5l-2.5-7z" />
        </svg>
        <span>Add to site</span>
        <svg className={styles.caret} width="14" height="14" viewBox="0 0 24 24" aria-hidden><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </button>
      {open && (
        <div className={`${styles.library} ${dragging ? styles.libraryDragging : ""}`} role="dialog" aria-label="Add to site">
          <p className={styles.libraryNote}>
            {closed ? <>Drag onto the drawing, or click to place it by {where}.</> : "Close the plot first to add surroundings."}
          </p>
          <div className={styles.paletteGroup}>Around the plot</div>
          <ul className={styles.tiles}>
            {AROUND.map((k) => tile(k, SHORT[k] ?? FEATURE_INFO[k].label, FEATURE_INFO[k].label, closed,
              "drag next to the plot, it lines up with the nearest wall"))}
          </ul>
          <div className={styles.paletteGroup}>On or near the plot</div>
          <ul className={styles.tiles}>
            {tile("tree", "Tree", "Tree", true, "drag to where it stands")}
            {tile("electric_pole", "Pole", "Electric pole", true, "drag to where it stands")}
            {tile("noisy", "Noisy side", "Noisy side", closed && sideSelected, "select a side, then click (or drop on a side)")}
          </ul>
        </div>
      )}
    </div>
  );
}
