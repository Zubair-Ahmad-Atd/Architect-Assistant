"use client";
// Plotwise landing hero: menu, headline, animated 3D scene, step tabs,
// audience strip and the four-step band. The 3D scene lives in
// lib/landing/heroScene.ts and is loaded only in the browser.
import Link from "next/link";
import { Manrope } from "next/font/google";
import { useEffect, useRef, useState } from "react";

import styles from "./landing.module.css";
import PlanPlayground from "./PlanPlayground";

const manrope = Manrope({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });

const STEPS = [
  ["Draw your plot", "Trace any plot shape and tag what is on each side: road, park, neighbours."],
  ["Check the city rules", "Setbacks, height and coverage from the KBCA bylaws, checked as you go."],
  ["Generate plan and structure", "Five scored layouts for every floor, with a column grid and sizes."],
  ["Walk through it in 3D", "Orbit, cut away floors and walk inside, then export an A3 PDF set."],
] as const;

// Who the product is for. Swap these for real customer logos once you have permission to show them.
const ROLES: [string, string][] = [
  ["Architects", "M4 20 12 4l8 16M7.5 14h9"],
  ["Builders", "M3 20h18M5 20V10l7-5 7 5v10M10 20v-6h4v6"],
  ["Plot owners", "M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM4 12h8V4"],
  ["Structural engineers", "M6 3v18M18 3v18M3 8h18M3 16h18"],
  ["Housing societies", "M3 20V9l5-4 5 4v11M13 20v-8l4-3 4 3v8M2 20h20"],
  ["Draftsmen", "M4 20 20 4M14 4h6v6M4 14v6h6"],
];

const NAV = [
  ["Product", "#product"],
  ["Customers", "#customers"],
  ["Pricing", "#pricing"],
  ["Learn", "#learn"],
] as const;

export default function LandingHero() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRefs = useRef<(HTMLElement | null)[]>([]);
  const sceneRef = useRef<{ goTo(s: number): void; dispose(): void } | null>(null);
  const [step, setStep] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let current = 0;
    // three.js is imported here so it never lands in the server bundle, and only
    // once the browser is idle, so the text and menu are ready first.
    const start = () => import("@/lib/landing/heroScene").then(({ createHeroScene }) => {
      if (cancelled || !canvasRef.current) return;
      sceneRef.current = createHeroScene(canvasRef.current, {
        onStep(s) {
          current = s;
          setStep(s);
        },
        onProgress(p) {
          barRefs.current.forEach((el, i) => {
            if (el) el.style.width = i < current ? "100%" : i === current ? `${(p * 100).toFixed(1)}%` : "0";
          });
        },
      });
    });
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(start, { timeout: 1200 })
      : window.setTimeout(start, 200);
    return () => {
      cancelled = true;
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  const role = ROLES.map(([name, d]) => (
    <span key={name}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
      {name}
    </span>
  ));

  return (
    <div className={`${styles.page} ${manrope.className}`}>
      <section className={styles.hero} aria-label="Plotwise">
        <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
        <div className={styles.shade} />

        <nav className={styles.nav} aria-label="Main">
          <Link className={styles.brand} href="/" aria-label="Plotwise home">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <rect x="3" y="3" width="26" height="26" rx="4" fill="#c8371e" />
              <path d="M9 23V9h14v14H15" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M15 23a6 6 0 0 1-6-6" fill="none" stroke="#fff" strokeWidth="1.6" strokeDasharray="2 2" />
            </svg>
            Plotwise
          </Link>
          <div className={styles.links}>
            {NAV.map(([label, href]) => <a key={label} href={href}>{label}</a>)}
          </div>
          <div className={styles.auth}>
            <Link className={styles.signin} href="/login">Sign in</Link>
            <Link className={styles.signup} href="/signup">Sign up</Link>
          </div>
          <button
            className={styles.menu}
            aria-label="Open menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3 6h14M3 14h14" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </nav>
        {menuOpen && (
          <div className={styles.sheet} onClick={() => setMenuOpen(false)}>
            {NAV.map(([label, href]) => <a key={label} href={href}>{label}</a>)}
            <Link href="/login">Sign in</Link>
          </div>
        )}

        <div className={styles.copy}>
          <span className={styles.pill}><i />Now planning homes in Karachi</span>
          <h1>From plot to plan, in minutes.</h1>
          <p>
            Draw your plot and say what you need. Plotwise checks the city rules, lays out every floor,
            sizes the columns and lets you walk through the house before a single brick is laid.
          </p>
          <div className={styles.ctas}>
            <Link className={`${styles.btn} ${styles.primary}`} href="/signup">Start a free plan</Link>
            <a className={`${styles.btn} ${styles.ghost}`} href="#product">See how it works</a>
          </div>
        </div>

        <div className={styles.steps} role="group" aria-label="What the scene shows">
          {STEPS.map(([label], i) => (
            <button key={label} type="button" aria-current={step === i} onClick={() => sceneRef.current?.goTo(i)}>
              <b>Step {i + 1}</b>
              <span className={styles.lbl}>{label}</span>
              <span className={styles.bar}><i ref={(el) => { barRefs.current[i] = el; }} /></span>
            </button>
          ))}
        </div>
      </section>

      <section className={styles.strip} id="customers" aria-label="Who Plotwise is for">
        <p>Made for everyone who builds a home</p>
        <div className={styles.track}>
          {role}
          <span aria-hidden="true" style={{ display: "contents" }}>{role}</span>
        </div>
      </section>

      <section className={styles.how} id="product">
        <h2>One flow, from empty plot to drawings.</h2>
        <p>Each step feeds the next, so a change to the plot or your needs flows through the rules, the layout and the structure.</p>
        <div className={styles.grid}>
          {STEPS.map(([label, text], i) => (
            <div key={label} className={step === i ? styles.on : undefined}>
              <h3>{i + 1}. {label}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>

      <PlanPlayground />
    </div>
  );
}
