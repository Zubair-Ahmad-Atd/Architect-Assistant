"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { examples } from "@/lib/landing/layout";
import { Icon, Logo } from "./Icons";
import Playground from "./Playground";
import PlanPlayground from "./PlanPlayground";
import css from "./landing.module.css";

const steps = [
  {
    icon: "plot",
    title: "Draw your plot",
    summary: "Set boundaries and mark roads, neighbours and open space.",
  },
  {
    icon: "rules",
    title: "Check city rules",
    summary: "Review setback, coverage and height checks for your plot.",
  },
  {
    icon: "plan",
    title: "Compare floor plans",
    summary: "Explore layouts and fine-tune walls, doors and windows.",
  },
  {
    icon: "cube",
    title: "Walk through in 3D",
    summary: "See how rooms connect and explore each floor from inside.",
  },
] as const;
const answers = [
  [
    "Can I try the planner without signing up?",
    "Yes. Drag a room in the sample house above, or drag the garden to rotate the view. Switch to 2D to work from above. Sample edits stay on this page. Create an account to draw your own plot and save a project.",
  ],
  [
    "Can I draw a plot that isn’t a rectangle?",
    "Yes. In your project, choose Draw corners to trace the boundary point by point. You can adjust each side and mark the road, open ground and neighbouring properties.",
  ],
  [
    "Can I change a generated plan?",
    "Yes. Move walls, adjust door and window positions and compare the updated 2D drawing with its 3D view. Use Undo to step back after an edit.",
  ],
  [
    "What do the city rule checks cover?",
    "Plotwise flags potential issues with setbacks, coverage and height using the available Karachi rules and your project details. Have a qualified local professional verify the design and the applicable approvals before starting construction.",
  ],
  [
    "Can I share the drawings?",
    "Open Download in your project to export PDF sheets for review with your architect, engineer or builder.",
  ],
];

function Overview({ initial, close }: { initial: number; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const control = useRef<{ goTo: (i: number) => void; dispose: () => void } | null>(null);
  const [step, setStep] = useState(initial);
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    let closed = false;
    import("@/lib/landing/heroScene")
      .then(({ createHeroScene }) => {
        if (closed || !canvas.current) return;
        control.current = createHeroScene(canvas.current, { onStep: setStep });
        control.current.goTo(initial);
      })
      .catch(() => {
        if (!closed) setFallback(true);
      });
    return () => {
      closed = true;
      control.current?.dispose();
      dialog.close();
      document.body.style.overflow = overflow;
    };
  }, [initial]);
  return (
    <dialog
      className={css.dialog}
      ref={ref}
      aria-label="How Plotwise works"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className={css.dialogHeader}>
          <h2>How Plotwise works</h2>
          <button aria-label="Close overview" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <canvas hidden={fallback} ref={canvas} aria-hidden="true" />
        {fallback && <div className={css.tourPoster} />}
        <div className={css.chapters}>
          {steps.map((s, i) => (
            <button
              key={s.title}
              aria-pressed={step === i}
              onClick={() => {
                control.current?.goTo(i);
                setStep(i);
              }}
            >
              {i + 1}. {s.title}
            </button>
          ))}
        </div>
        <p>{steps[step].summary}</p>
      </section>
    </dialog>
  );
}
function Brand() {
  return (
    <Link href="/" aria-label="Plotwise home" className={css.brand}>
      <Logo />
      Plotwise
    </Link>
  );
}

export default function LandingHero() {
  const [menu, setMenu] = useState(false);
  const [tour, setTour] = useState<number | null>(null);
  const [demo, setDemo] = useState({ index: 0, key: 0 });
  const home = useRef<HTMLElement>(null);
  function select(index: number) {
    setDemo((d) => ({ index, key: d.key + 1 }));
    const wide = window.innerWidth > 850;
    const target = wide ? home.current : home.current?.querySelector('[aria-label="Interactive sample home"]');
    target?.scrollIntoView({
      block: wide ? "start" : "center",
      behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "instant" : "smooth",
    });
  }
  return (
    <div
      className={css.page}
      onKeyDown={(e) => {
        if (e.key === "Escape") setMenu(false);
      }}
    >
      <header className={css.header}>
        <div className={css.row}>
          <Brand />
          <nav id="navigation" aria-label="Main" data-open={menu} onClick={() => setMenu(false)}>
            <a href="#how">How it works</a>
            <a href="#homes">Sample homes</a>
            <a href="#faq">FAQs</a>
          </nav>
          <div className={css.auth}>
            <Link href="/login">Sign in</Link>
            <Link href="/signup" className={css.join}>
              Get started <Icon name="northeast" size={16} />
            </Link>
            <button
              className={css.menu}
              aria-controls="navigation"
              aria-label={menu ? "Close menu" : "Open menu"}
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <Icon name={menu ? "close" : "menu"} size={23} />
            </button>
          </div>
        </div>
      </header>
      <main>
        <section
          ref={home}
          className={css.hero}
          id="studio"
          aria-label="Plan a home"
          onClick={() => setMenu(false)}
        >
          <div className={css.heroInner}>
            <div className={css.copy}>
              <div className={css.location}>
                <Icon name="pin" size={16} /> Built for Karachi
              </div>
              <h1>
                From plot to
                <br />
                floor plan.
              </h1>
              <p>Draw your plot, check local building rules, and walk through your future home in 3D.</p>
              <div className={css.actions}>
                <Link href="/signup" className={css.primary}>
                  Start a free plan <Icon name="arrow" size={20} />
                </Link>
                <button onClick={() => setTour(0)} className={css.watch}>
                  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.55" />
                    <path fill="currentColor" d="m10 7.8 6.3 4.2-6.3 4.2z" />
                  </svg>
                  Watch overview
                </button>
              </div>
            </div>
            <Playground key={demo.key} index={demo.index} />
          </div>
        </section>
        <section className={css.features} aria-label="How it works" id="how">
          <div className={css.row}>
            {steps.map((s, i) => (
              <button key={s.title} onClick={() => setTour(i)} title={"See how to " + s.title.toLowerCase()}>
                <Icon name={s.icon} size={29} />
                <span>
                  <strong>{s.title}</strong>
                  <span>{s.summary}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
        <section id="homes" className={css.samples}>
          <div className={css.intro}>
            <h2>Explore sample homes</h2>
            <p>Pick a house to rearrange its rooms on the same 60 × 45 ft plot.</p>
          </div>
          <div className={css.gallery}>
            {examples.map((x, i) => (
              <button key={x.name} onClick={() => select(i)} aria-label={"Try " + x.name}>
                <span className={css.preview}>
                  <span style={{ backgroundImage: `url(/homes/home-${i}.webp)` }} />
                </span>
                <span className={css.caption}>
                  <span>
                    <strong>{x.name}</strong>
                    <span>{x.description}</span>
                  </span>
                  <Icon name="northeast" size={21} />
                </span>
              </button>
            ))}
          </div>
        </section>
        <PlanPlayground />
        <section id="faq" className={css.faq}>
          <h2>Common questions</h2>
          <div>
            {answers.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <Icon name="plus" />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer className={css.footer}>
        <div className={css.row}>
          <Brand />
          <a href="#how">How it works</a>
          <a href="#homes">Sample homes</a>
          <Link href="/login">Sign in</Link>
          <Link href="/signup">Get started</Link>
        </div>
      </footer>
      {tour !== null && <Overview initial={tour} close={() => setTour(null)} />}
    </div>
  );
}
