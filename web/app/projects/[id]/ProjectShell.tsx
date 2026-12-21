"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { api, ApiError, type Project } from "@/lib/api";
import Icon, { Logo, type IconName } from "@/lib/ui/Icon";
import { useUser } from "@/lib/useUser";
import BudgetStyleStep from "./brief/BudgetStyleStep";
import DownloadStep from "./download/DownloadStep";
import GenerateStep from "./generate/GenerateStep";
import { useBrief } from "./brief/useBrief";
import GroundStep from "./ground/GroundStep";
import PlansStep from "./plans/PlansStep";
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
  plot: "plot", surroundings: "trees", ground: "layers", "floors-uses": "building", spaces: "rooms",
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

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Link href="/projects" className={styles.brand} aria-label="Plotwise home"><Logo size={22} /></Link>
        <Link href="/projects" className={styles.back}><Icon name="arrowLeft" size={15} /> Home</Link>
        <span className={styles.slash} aria-hidden="true">/</span>
        <h1 className={styles.title}>{project?.name ?? "Loading…"}</h1>
        <span className={styles.stepOf}>Step {index + 1} of {STEPS.length}</span>
      </header>
      <div className={styles.grid}>
        <nav aria-label="Project steps" className={styles.side}>
          <ol className={styles.rail}>
            {STEPS.map((s, i) => (
              <li key={s.key}>
                {(i === 0 || STEPS[i - 1].group !== s.group) && <span className={styles.group}>{s.group}</span>}
                <button
                  type="button"
                  className={`${styles.step} ${s.key === current ? styles.cur : ""}`}
                  aria-current={s.key === current ? "step" : undefined}
                  onClick={() => go(i)}
                >
                  <Icon name={STEP_ICON[s.key]} className={styles.icon} />
                  <span className={styles.label}>{s.label}</span>
                  <span className={styles.num}>{i + 1}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <section className={styles.panel} aria-labelledby="step-title">
          <div className={styles.stepHead}>
            <span className={styles.stepIcon}><Icon name={STEP_ICON[step.key]} size={18} /></span>
            <div className={styles.stepName}>
              <p className={styles.kicker}>{step.group}</p>
              <h2 id="step-title">{step.label}</h2>
            </div>
            {/* Back / Next stay in view at the top of every step, so nobody has to scroll down for them */}
            <div className={styles.headNav}>
              <button type="button" className={styles.navBtn} disabled={index === 0}
                onClick={() => go(index - 1)} title={index > 0 ? `Back to ${STEPS[index - 1].label}` : undefined}>
                <Icon name="arrowLeft" size={14} /> Back
              </button>
              <button type="button" className={`${styles.navBtn} ${styles.navNext}`} disabled={index === STEPS.length - 1}
                onClick={() => go(index + 1)}>
                {index < STEPS.length - 1 ? <>Next: {STEPS[index + 1].label}</> : "Next"} <Icon name="arrowLeft" size={14} className={styles.flip} />
              </button>
            </div>
          </div>
          <p className={styles.hint}>{step.hint}</p>
          {step.key === "plot" || step.key === "surroundings" ? (
            <PlotStep projectId={id} focus={step.key} />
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
          ) : step.key === "plans" ? (
            <PlansStep key="plans" projectId={id} />
          ) : step.key === "model3d" ? (
            <PlansStep key="model3d" projectId={id} initialView="3d" />
          ) : step.key === "download" ? (
            <DownloadStep projectId={id} />
          ) : (
            <div className={styles.empty}>This step is built in Phase {(step as { phase: number }).phase}.</div>
          )}
          <div className={styles.nav}>
            <button type="button" className={styles.navBtn} disabled={index === 0}
              onClick={() => go(index - 1)}>Back</button>
            <button type="button" className={`${styles.navBtn} ${styles.navNext}`} disabled={index === STEPS.length - 1}
              onClick={() => go(index + 1)}>Next</button>
          </div>
        </section>
      </div>
    </div>
  );
}
