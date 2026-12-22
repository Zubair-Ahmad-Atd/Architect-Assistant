"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError, type Project } from "@/lib/api";
import Icon, { Logo, type IconName } from "@/lib/ui/Icon";
import { useUser } from "@/lib/useUser";
import BudgetStyleStep from "./brief/BudgetStyleStep";
import DownloadStep from "./download/DownloadStep";
import GenerateStep from "./generate/GenerateStep";
import { useBrief } from "./brief/useBrief";
import GroundStep from "./ground/GroundStep";
import PlansStep, { type EditorStatus } from "./plans/PlansStep";
import { useDismiss } from "./plans/parts";
import PlotStep from "./plot/PlotStep";
import FloorsUsesStep from "./requirements/FloorsUsesStep";
import LoadStep from "./requirements/LoadStep";
import SpacesStep from "./requirements/SpacesStep";
import { useRequirements } from "./requirements/useRequirements";
import RulesStep from "./rules/RulesStep";
import ServicesStep from "./services/ServicesStep";
import StructureStep from "./structure/StructureStep";
import styles from "./shell.module.css";
import { STEPS, type StepKey } from "./steps";

// One line icon per step in the side bar.
const STEP_ICON: Record<StepKey, IconName> = {
  plot: "plot", ground: "layers", "floors-uses": "building", spaces: "rooms",
  load: "people", "budget-style": "wallet", services: "droplet", generate: "sparkle", "city-rules": "shield",
  plans: "ruler", model3d: "cube", structure: "columns", download: "download",
};

export default function ProjectShell() {
  const { id } = useParams<{ id: string }>();
  const user = useUser();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<StepKey>("plot");
  // Phase 6 brief: now only Budget-and-style uses it (the old Needs and Floors steps were replaced
  // by the Requirements steps below).
  const brief = useBrief(id, current === "budget-style");
  // Requirements: one set shared by Floors and uses, Spaces, People and machines and the summary
  // on Generate, so unsaved changes survive moving between them. (Re)loaded when one is opened.
  const reqActive = current === "floors-uses" || current === "spaces" || current === "load" || current === "generate";
  const requirements = useRequirements(id, reqActive);
  // 2D plans and 3D model open as a full-screen canvas editor with its own slim top bar
  const [edStatus, setEdStatus] = useState<EditorStatus>({ text: "", busy: false });
  const onEdStatus = useCallback((s: EditorStatus) => setEdStatus(s), []);

  useEffect(() => {
    if (!user) return;
    api<Project>(`/api/projects/${id}`)
      .then(setProject)
      .catch((e) => setError(e instanceof ApiError && e.status === 404 ? "Project not found." : e.message));
  }, [user, id]);

  if (error) {
    return (
      <main className={styles.page}>
        <p className={styles.error}>{error} <Link href="/projects">Back to My projects</Link></p>
      </main>
    );
  }

  const index = STEPS.findIndex((s) => s.key === current);
  const step = STEPS[index];
  // change step and start the new one at the top of the page
  const go = (i: number) => {
    setCurrent(STEPS[i].key);
    window.scrollTo({ top: 0 });
  };

  // 21 Dec: one slim top bar for every step and no step side bar. The canvas steps (plot and
  // surroundings, 2D plans, 3D model) fill the rest of the screen; the form steps scroll under the
  // bar. Any step can be reached from the step name menu in the bar, or with Back / Next.
  const canvas = step.key === "plot" || step.key === "plans" || step.key === "model3d";
  const next = STEPS[index + 1], prev = STEPS[index - 1];
  return (
    <div className={styles.edPage}>
      <header className={styles.edTop}>
        <Link href="/projects" className={styles.brand} aria-label="Plotwise home"><Logo size={22} /></Link>
        <nav className={styles.crumbs} aria-label="Where you are">
          <Link href="/projects" className={styles.crumbLink} title="Back to My projects">{project?.name ?? "Loading…"}</Link>
          <span className={styles.slash} aria-hidden="true">/</span>
          <StepMenu current={current} onPick={(k) => go(STEPS.findIndex((s) => s.key === k))} />
          <span className={styles.stepCount}>Step {index + 1} of {STEPS.length}</span>
        </nav>
        {(step.key === "plans" || step.key === "model3d") && edStatus.text && (
          <span className={`${styles.saved} ${edStatus.error ? styles.savedErr : ""}`} role="status" aria-live="polite">
            <i className={edStatus.busy ? styles.dotBusy : edStatus.error ? styles.dotErr : styles.dotOk} />{edStatus.text}
          </span>
        )}
        <div className={styles.edRight}>
          <button type="button" className={styles.navBtn} disabled={!prev} onClick={() => go(index - 1)}
            title={prev ? `Back to ${prev.label}` : undefined} aria-label="Back">
            <Icon name="arrowLeft" size={14} /> <span className={styles.navText}>Back</span>
          </button>
          <button type="button" className={`${styles.navBtn} ${step.key === "download" ? "" : styles.navNext}`} disabled={!next}
            onClick={() => go(index + 1)} title={next ? `Next: ${next.label}` : undefined}>
            <span className={styles.navText}>{next ? `Next: ${next.label}` : "Next"}</span> <Icon name="arrowLeft" size={14} className={styles.flip} />
          </button>
          {step.key !== "download" && (
            <button type="button" className={styles.navBtn} onClick={() => go(STEPS.findIndex((s) => s.key === "download"))}
              title="Download the PDF set (plans, schedules, rules report)">
              <Icon name="download" size={14} /> <span className={styles.navText}>Export</span>
            </button>
          )}
        </div>
      </header>
      <main className={canvas ? styles.edMain : styles.formMain} aria-label={step.label}>
        {!canvas && (
          <div className={styles.formHead}>
            <h2 id="step-title">{step.label}</h2>
            <p className={styles.hint}>{step.hint}</p>
          </div>
        )}
        <div className={canvas ? styles.canvasBody : styles.formBody}>
          {step.key === "plot" ? (
            <PlotStep projectId={id} focus="site" />
          ) : step.key === "ground" ? (
            <GroundStep projectId={id} />
          ) : step.key === "services" ? (
            <ServicesStep projectId={id} />
          ) : step.key === "city-rules" ? (
            <RulesStep projectId={id} />
          ) : step.key === "floors-uses" ? (
            <FloorsUsesStep state={requirements} />
          ) : step.key === "spaces" ? (
            <SpacesStep state={requirements} />
          ) : step.key === "load" ? (
            <LoadStep state={requirements} />
          ) : step.key === "budget-style" ? (
            <BudgetStyleStep state={brief} projectId={id} />
          ) : step.key === "structure" ? (
            <StructureStep projectId={id} />
          ) : step.key === "generate" ? (
            <GenerateStep projectId={id} requirements={requirements} onGo={setCurrent} />
          ) : step.key === "plans" || step.key === "model3d" ? (
            <PlansStep key={step.key} projectId={id} initialView={step.key === "model3d" ? "3d" : "2d"}
              onStatus={onEdStatus} onGoStep={(k) => setCurrent(k)} />
          ) : step.key === "download" ? (
            <DownloadStep projectId={id} />
          ) : (
            <div className={styles.empty}>This step is built in Phase {(step as { phase: number }).phase}.</div>
          )}
        </div>
      </main>
    </div>
  );
}

/** Breadcrumb step name with a menu of every step (the step rail is hidden in the editor). */
function StepMenu({ current, onPick }: { current: StepKey; onPick: (k: StepKey) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, ref, () => setOpen(false));
  const cur = STEPS.find((s) => s.key === current)!;
  return (
    <div className={styles.stepMenuWrap} ref={ref}>
      <button type="button" className={styles.stepMenuBtn} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={STEP_ICON[cur.key]} size={15} /> {cur.label}
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </button>
      {open && (
        <div className={styles.stepMenu} role="menu" aria-label="Go to a step">
          {STEPS.map((s, i) => (
            <div key={s.key}>
              {(i === 0 || STEPS[i - 1].group !== s.group) && <span className={styles.group}>{s.group}</span>}
              <button type="button" role="menuitem" className={`${styles.step} ${s.key === current ? styles.cur : ""}`}
                onClick={() => { setOpen(false); onPick(s.key); }}>
                <Icon name={STEP_ICON[s.key]} className={styles.icon} />
                <span className={styles.label}>{s.label}</span>
                <span className={styles.num}>{i + 1}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
