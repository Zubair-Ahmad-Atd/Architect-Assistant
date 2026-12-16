"use client";
// Phase 8: the Generate step. "Generate 5 options" queues a layout job on the server; the
// worker solves every floor (up to 30 s), checks each option against the city rules and saves
// it. This page asks for the job's progress every 2 seconds and then shows the options.
// The last finished options stay on screen while a new job runs.
//
// Above the options sits the requirements summary (RequirementsReview): everything the owner
// gave us, editable, with one "generate" button. Unsaved requirement changes are saved first, and
// the owner's priorities (sun, air, quiet, privacy, view, cost) set the option weights.

import { useEffect, useRef, useState } from "react";

import {
  chooseOption, DEFAULT_WEIGHTS, isDone, loadLayout, pollJob, startError, startLayout,
  type Job, type LayoutOption, type Weights,
} from "@/lib/phase8/layout";
import { FLOOR_LABEL } from "@/lib/phase5/plan";
import { prioritiesOf, weightsFromPriorities } from "@/lib/requirements/review";
import type { ReqState } from "../requirements/useRequirements";
import type { StepKey } from "../steps";
import OptionsView from "./OptionsView";
import RequirementsReview from "./RequirementsReview";
import styles from "./generate.module.css";

export default function GenerateStep({ projectId, requirements, onGo }: {
  projectId: string; requirements: ReqState; onGo: (step: StepKey) => void;
}) {
  const [job, setJob] = useState<Job | null>(null);            // the job running now (or last one)
  const [options, setOptions] = useState<LayoutOption[]>([]);  // last finished options
  const [notes, setNotes] = useState<Pick<Job, "rejected" | "dropped" | "seconds" | "notes" | "typical_floors"> | null>(null);
  const [weights, setWeights] = useState<Weights>({ ...DEFAULT_WEIGHTS });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [choosing, setChoosing] = useState<string | null>(null);
  const poll = useRef<AbortController | null>(null);

  function show(j: Job) {
    if (j.status === "finished" && j.options) {
      setOptions(j.options);
      setNotes({ rejected: j.rejected, dropped: j.dropped, seconds: j.seconds, notes: j.notes,
                 typical_floors: j.typical_floors });
    }
  }

  function follow(jobId: string) {
    poll.current?.abort();
    const ctrl = new AbortController();
    poll.current = ctrl;
    pollJob(jobId, (j) => setJob(j), { signal: ctrl.signal })
      .then((j) => {
        show(j);
        if (j.status !== "finished") setError(j.error ?? "The layout job did not finish.");
      })
      .catch((e) => { if (!ctrl.signal.aborted) setError(startError(e)); });
  }

  useEffect(() => {
    loadLayout(projectId)
      .then(({ job: j, weights: w }) => {
        setWeights({ ...DEFAULT_WEIGHTS, ...w });
        if (!j) return;
        setJob(j);
        show(j);
        if (j.previous) show(j.previous);
        if (!isDone(j.status)) follow(j.id);
      })
      .catch((e) => setError(startError(e)))
      .finally(() => setLoading(false));
    return () => poll.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function generate() {
    setError(null);
    if (requirements.dirty && !(await requirements.save())) return;   // the save shows its own error
    const w = requirements.req ? weightsFromPriorities(prioritiesOf(requirements.req)) : weights;
    setWeights(w);
    try {
      const r = await startLayout(projectId, w);
      setJob({ id: r.job_id, status: r.status, progress: 0, message: "Waiting for the worker" } as Job);
      follow(r.job_id);
    } catch (e) {
      setError(startError(e));
    }
  }

  async function choose(o: LayoutOption) {
    setChoosing(o.id);
    setError(null);
    try {
      await chooseOption(projectId, o.id);
      setOptions((list) => list.map((x) => ({ ...x, chosen: x.id === o.id })));
    } catch (e) {
      setError(startError(e));
    } finally {
      setChoosing(null);
    }
  }

  const running = job !== null && !isDone(job.status);

  if (loading) return <div className={styles.empty}>Loading…</div>;

  return (
    <div className={styles.wrap}>
      <RequirementsReview projectId={projectId} state={requirements} onGo={onGo} onGenerate={generate}
        running={running} hasOptions={options.length > 0} />
      {running && (
        <div className={styles.progress} role="status" aria-live="polite">
          <div className={styles.track}>
            <div className={styles.fill} style={{ width: `${Math.max(3, job.progress)}%` }} />
          </div>
          <span>{job.progress}% · {job.message ?? "Working"}</span>
        </div>
      )}

      {error && <p className={styles.error} role="alert">{error}</p>}

      {notes && (notes.dropped?.length || notes.rejected?.length || notes.notes?.length) ? (
        <div className={styles.notes}>
          {notes.dropped?.length ? <p className={styles.warn}>Changed to fit the plot: {notes.dropped.join("; ")}.</p> : null}
          {notes.notes?.map((n) => <p key={n} className={styles.warn}>{n}</p>)}
          {notes.typical_floors && Object.keys(notes.typical_floors).length ? (
            <p className={styles.muted}>
              Same as the floor below, so planned once and repeated:{" "}
              {Object.entries(notes.typical_floors).map(([lv, more]) =>
                `${FLOOR_LABEL(Number(lv))} floor is repeated on ${more.map((m) => FLOOR_LABEL(m)).join(", ")}`).join("; ")}.
            </p>
          ) : null}
          {notes.rejected?.length ? (
            <p className={styles.muted}>
              {notes.rejected.length} option{notes.rejected.length > 1 ? "s" : ""} did not pass the checks and
              {notes.rejected.length > 1 ? " were" : " was"} not saved.
            </p>
          ) : null}
        </div>
      ) : null}

      {options.length ? (
        <OptionsView options={options} weights={weights} onWeights={setWeights} onChoose={choose} choosing={choosing} />
      ) : !running ? (
        <div className={styles.empty}>No options yet. Check your requirements above, then press generate.</div>
      ) : null}
    </div>
  );
}
