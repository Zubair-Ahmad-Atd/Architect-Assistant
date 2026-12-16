"use client";
// Things to drag onto the drawing. A surrounding (road, school, park…) is dropped next to the
// plot: it lines up with the nearest wall at its real size, and its distance from the wall is
// shown and can be typed. A tree or pole is dropped where it stands. "Noisy side" marks a side.
// Clicking an item (instead of dragging) puts it in front of the selected side.

import { FEATURE_INFO, type FeatureKind } from "@/lib/plot/surroundings";
import type { PaletteItem } from "./PlotCanvas";
import { SymbolSwatch } from "./Symbols";
import styles from "./plot.module.css";

const AROUND: FeatureKind[] = ["road", "nala", "building", "school", "mosque", "park", "hospital", "market", "open_plot"];
const POINTS: { key: "tree" | "electric_pole"; label: string }[] = [
  { key: "tree", label: "Tree" },
  { key: "electric_pole", label: "Electric pole" },
];

export default function Palette({ closed, sideSelected, onPick }: {
  closed: boolean; sideSelected: boolean; onPick: (item: PaletteItem) => void;
}) {
  const chip = (key: PaletteItem, label: string, usable: boolean, title: string) => (
    <li key={key}>
      <button
        type="button"
        draggable={usable}
        disabled={!usable}
        className={styles.chip}
        title={title}
        data-item={key}
        onDragStart={(e) => {
          e.dataTransfer.setData("application/x-naqsha", key);
          e.dataTransfer.effectAllowed = "copy";
        }}
        onClick={() => onPick(key)}
      >
        <SymbolSwatch kind={key} size={20} />
        {label}
      </button>
    </li>
  );
  return (
    <div className={styles.palette}>
      <h3>Surroundings</h3>
      <p className={styles.muted}>{closed ? "Drag next to the plot. It lines up with the nearest wall." : "Close the plot first."}</p>
      <div className={styles.paletteGroup}>Around the plot</div>
      <ul>
        {AROUND.map((k) => chip(k, FEATURE_INFO[k].label, closed,
          `Drag next to the plot, or click to put it in front of ${sideSelected ? "the selected side" : "side 1"}`))}
      </ul>
      <div className={styles.paletteGroup}>On or near the plot</div>
      <ul>
        {POINTS.map((it) => chip(it.key, it.label, true, "Drag to where it stands"))}
        {chip("noisy", "Noisy side", closed && sideSelected, "Select a side, then click (or drop on a side)")}
      </ul>
    </div>
  );
}
