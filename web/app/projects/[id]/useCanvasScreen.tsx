"use client";

import { useEffect, useRef, useState } from "react";

// Keep the editor mounted so the drawing, selection and undo history survive resizing.
export function useCanvasScreen() {
  const ref = useRef<HTMLDivElement>(null);
  const [native, setNative] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const sync = () => setNative(!!ref.current && document.fullscreenElement === ref.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) setExpanded(false);
    };
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      document.body.style.overflow = previous;
    };
  }, [expanded]);
  async function toggle() {
    const node = ref.current;
    if (!node) return;
    if (expanded) { setExpanded(false); return; }
    if (document.fullscreenElement === node) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    // Embedded browsers can deny the Fullscreen API. Use the viewport in that case.
    try {
      await node.requestFullscreen();
    } catch {
      if (ref.current === node) setExpanded(true);
    }
  }
  return { ref, full: native || expanded, toggle };
}

export function ScreenButton({ screen, label }: { screen: ReturnType<typeof useCanvasScreen>; label: string }) {
  return <button type="button" aria-pressed={screen.full} onClick={screen.toggle}
    title={screen.full ? "Exit full screen (Esc)" : label}
    aria-label={screen.full ? "Exit full screen" : label}
    style={{display:"inline-flex", alignItems:"center", gap:6, padding:"0 10px", minHeight:34,
      font:"inherit", fontSize:13, fontWeight:600, color:"#16181b", cursor:"pointer",
      background:"#fff", border:"1px solid #d8d6d2", borderRadius:8, whiteSpace:"nowrap"}}>
    <svg width="16" height="16" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
      <path d={screen.full ? "M2 7h5V2m6 0v5h5M2 13h5v5m6 0v-5h5" : "M2 7V2h5m6 0h5v5M2 13v5h5m6 0h5v-5"}/>
    </svg>
    {screen.full ? "Exit full screen" : "Full screen"}
  </button>;
}
