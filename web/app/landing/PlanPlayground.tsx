"use client";
// Plotwise landing section: an isometric house you can rearrange.
// three.js and the scene load only when the section scrolls near the screen,
// and the scene draws only when something moves (no animation loop).
import { useEffect, useRef } from "react";

import styles from "./plan.module.css";

export default function PlanPlayground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<{ reset(): void; dispose(): void } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    if (!canvas || !overlay) return;
    let cancelled = false;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        import("@/lib/landing/planScene").then(({ createPlanPlayground }) => {
          if (!cancelled) sceneRef.current = createPlanPlayground(canvas, overlay);
        });
      },
      { rootMargin: "300px" },
    );
    io.observe(canvas);
    return () => {
      cancelled = true;
      io.disconnect();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  return (
    <section className={styles.wrap} id="plan">
      <h2>Move anything. Plotwise keeps it to scale.</h2>
      <p className={styles.lead}>
        Every plan comes as a model you can play with. Pick up the sofa, turn the bed, park the car: red lines
        show how much room is left to the wall.
      </p>

      <div className={styles.pp}>
        <div className={styles.bar}>
          <span className={styles.crumb}>Projects / <b>120 sq yd house, Karachi</b></span>
          <span className={styles.stats}>2 bed · 1 bath · 1,008 sq ft</span>
          <button className={styles.btn} type="button" onClick={() => sceneRef.current?.reset()}>Reset layout</button>
        </div>
        <div className={styles.stage}>
          <canvas
            ref={canvasRef}
            tabIndex={0}
            aria-label="House model. Click a piece of furniture to select it, drag to move it, R to turn it, arrow keys to nudge it, N for the next item."
          />
          <div ref={overlayRef} className={styles.overlay} />
        </div>
        <div className={styles.hint}>
          <span>Click a piece to select it, then drag to move it.</span>
          <span className={styles.keys}>
            <kbd>R</kbd> turn · <kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> nudge · <kbd>N</kbd> next · <kbd>Esc</kbd> done
          </span>
        </div>
      </div>
    </section>
  );
}
