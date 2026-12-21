// Feet and metres. Everything is stored in feet (the API and the rules use feet); this file only
// decides how a length or an area is shown and typed: feet, metres, or both side by side.
"use client";

import { useEffect, useState } from "react";

import { fmt } from "./geometry";

export type Units = "ft" | "m" | "both";
export const FT_TO_M = 0.3048;
export const SQFT_TO_SQM = FT_TO_M * FT_TO_M;
export const UNIT_LABEL: Record<Units, string> = { ft: "ft", m: "m", both: "ft + m" };

export const toM = (ft: number) => ft * FT_TO_M;
export const toFt = (m: number) => m / FT_TO_M;

/** "59.5 ft", "18.1 m" or "59.5 ft · 18.1 m". */
export function len(ft: number, u: Units, digits = 1): string {
  if (u === "ft") return `${fmt(ft, digits)} ft`;
  if (u === "m") return `${fmt(toM(ft), digits === 0 ? 1 : 2)} m`;
  return `${fmt(ft, digits)} ft · ${fmt(toM(ft), 1)} m`;
}

/** "4,780 sq ft", "444 m²" or "4,780 sq ft · 444 m²". */
export function area(sqft: number, u: Units): string {
  if (u === "ft") return `${fmt(sqft, 0)} sq ft`;
  if (u === "m") return `${fmt(sqft * SQFT_TO_SQM, 1)} m²`;
  return `${fmt(sqft, 0)} sq ft · ${fmt(sqft * SQFT_TO_SQM, 1)} m²`;
}

/** The unit a number box is typed in: metres only when metres alone are shown. */
export const inputUnit = (u: Units): "ft" | "m" => (u === "m" ? "m" : "ft");

const KEY = "pw-units";
const listeners = new Set<(u: Units) => void>();

/** The chosen units, remembered in this browser and shared by every component that asks. */
export function useUnits(): [Units, (u: Units) => void] {
  const [u, setU] = useState<Units>("both");
  useEffect(() => {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "ft" || saved === "m" || saved === "both") setU(saved);
    listeners.add(setU);
    return () => { listeners.delete(setU); };
  }, []);
  const set = (next: Units) => {
    window.localStorage.setItem(KEY, next);
    listeners.forEach((l) => l(next));
  };
  return [u, set];
}
