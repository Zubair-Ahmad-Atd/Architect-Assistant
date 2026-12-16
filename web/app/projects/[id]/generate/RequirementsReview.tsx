"use client";
// The summary at the top of the Generate page: everything the owner has told us, on one page,
// before plans are made. Plot and surroundings, ground, the floors and what is on each, people
// and machines, budget, and what matters most (sun, air, quiet, privacy, view, cost).
//
// Floors, uses, spaces, people and priorities can be changed right here (they are the
// requirements, saved with the same Save as the requirements steps). Plot, surroundings, ground,
// services and budget have an "Edit" link to their own step, because they have their own editors.

import { useEffect, useMemo, useState } from "react";

import { loadGround, loadServices, type GroundAnswer, type Services } from "@/lib/phase4/ground";
import { loadBrief, rupeesInWords, type BriefAnswer } from "@/lib/phase6/brief";
import { fromAnswer, loadSite, type EditorState, type SiteAnswer } from "@/lib/plot/site";
import { FEATURE_INFO, readFeature } from "@/lib/plot/surroundings";
import {
  clamp, floorName, fmt, mapFloor, MAX_BASEMENTS, MAX_FLOORS_ABOVE, saveProblems, setShape, setUse, shortName,
  useColour, useLabel, type Catalogue, type Floor, type FloorSummary, type Priorities, type Space,
} from "@/lib/requirements/requirements";
import {
  bestSides, LEVEL_WORDS, machinesLine, peopleLine, placementAdvice, PRIORITY_INFO, PRIORITY_KEYS, prioritiesOf,
  QUALITIES, readyParts, reviewChecks, scoreWord, sideRows, spacesLine, weightsFromPriorities,
  type Quality, type ReviewInputs, type SideRow,
} from "@/lib/requirements/review";
import { Stepper } from "../requirements/parts";
import type { ReqState } from "../requirements/useRequirements";
import type { StepKey } from "../steps";
import PlotMini from "./PlotMini";
import styles from "./review.module.css";

type Props = {
  projectId: string;
  state: ReqState;
  onGo: (step: StepKey) => void;
  onGenerate: () => void;
  running: boolean;
  hasOptions: boolean;
};

type Others = {
  site: SiteAnswer | null; editor: EditorState | null; ground: GroundAnswer | null;
  services: Services | null; brief: BriefAnswer | null;
};

const QUALITY_LABEL: Record<Quality, string> = { sun: "Sun", air: "Air", quiet: "Quiet", privacy: "Privacy", view: "View" };

export default function RequirementsReview({ projectId, state, onGo, onGenerate, running, hasOptions }: Props) {
  const [others, setOthers] = useState<Others | null>(null);
  const [open, setOpen] = useState(!hasOptions);
  const [allChecks, setAllChecks] = useState(false);
  useEffect(() => setOpen(!hasOptions), [hasOptions]);

  useEffect(() => {
    let live = true;
    const soft = <T,>(p: Promise<T>) => p.catch(() => null);
    Promise.all([soft(loadSite(projectId)), soft(loadGround(projectId)), soft(loadServices(projectId)), soft(loadBrief(projectId))])
      .then(([site, ground, services, brief]) => {
        if (!live) return;
        setOthers({ site, editor: site ? fromAnswer(site) : null, ground, services: services?.services ?? null, brief });
      });
    return () => { live = false; };
  }, [projectId]);

  const { catalogue: cat, req, answer } = state;
  const rows = useMemo(
    () => (others?.site?.scores && others.editor ? sideRows(others.site.scores.sides, others.editor.edges) : []),
    [others],
  );
  const priorities = prioritiesOf(req);

  const inputs: ReviewInputs = {
    hasPlot: !!others?.editor,
    hasSurroundings: !!others?.editor && (others.editor.features.length > 0 || others.editor.edges.some((e) => e.tag !== "open")),
    hasFront: !!others?.editor?.edges.some((e) => e.is_front),
    hasGround: !!others?.ground?.ground,
    req,
    summary: answer?.summary ?? null,
    rulesOver: !!answer?.rules.over,
    rulesText: answer?.rules.text ?? "",
    hasBudget: !!others?.brief?.brief.budget_pkr,
  };
  const checks = others && req ? reviewChecks(inputs) : [];
  const ready = readyParts(inputs);
  const blocking = checks.filter((c) => c.level === "missing");
  const problems = req ? saveProblems(req) : [];

  if (!cat || !req || !answer) {
    return <section className={styles.shell}><p className={styles.muted}>{state.error ?? "Loading your requirements…"}</p></section>;
  }

  const s = answer.summary;
  const headline = `${floorsWord(req.floors_above, req.basements)} · ${fmt(s.gross_sqft)} sq ft asked for · ${fmt(s.people_peak)} people at the busiest time`;

  if (!open) {
    return (
      <section className={`${styles.shell} ${styles.closed}`} aria-label="Your requirements">
        <div className={styles.closedRow}>
          <div>
            <h3 className={styles.title}>Your requirements</h3>
            <p className={styles.sub}>{headline}</p>
          </div>
          <button type="button" className={styles.btn} onClick={() => setOpen(true)}>Show and edit</button>
        </div>
      </section>
    );
  }

  const setPriority = (k: keyof Priorities, v: number) =>
    state.update((r) => ({ ...r, priorities: { ...prioritiesOf(r), [k]: v } }));

  return (
    <section className={styles.shell} aria-labelledby="review-h">
      {/* ------------------------------------------------ head */}
      <header className={styles.head}>
        <div>
          <p className={styles.kicker}>Step 1 of 2 · Check your brief</p>
          <h3 id="review-h" className={styles.title}>Everything we will design from</h3>
          <p className={styles.sub}>{headline}. Look it over once. Change anything here, or open its step, then generate.</p>
        </div>
        <div className={styles.ready} aria-label={`${ready.done} of ${ready.total} parts ready`}>
          <svg viewBox="0 0 36 36" width="54" height="54" aria-hidden>
            <circle cx="18" cy="18" r="15.5" fill="none" stroke="#ecebe7" strokeWidth="4" />
            <circle cx="18" cy="18" r="15.5" fill="none" stroke={ready.done === ready.total ? "#1d6b3a" : "#c8371e"} strokeWidth="4"
              strokeDasharray={`${(ready.done / ready.total) * 97.4} 97.4`} strokeLinecap="round" transform="rotate(-90 18 18)" />
          </svg>
          <span><b>{ready.done}/{ready.total}</b><br />parts ready</span>
          {hasOptions && <button type="button" className={styles.link} onClick={() => setOpen(false)}>Hide</button>}
        </div>
      </header>

      {checks.length > 0 && (
        <div className={styles.checks} role="list" aria-label="Things to look at">
          {(allChecks ? checks : checks.slice(0, 4)).map((c, i) => (
            <div key={i} role="listitem" className={`${styles.check} ${c.level === "missing" ? styles.checkMissing : styles.checkWarn}`}>
              <span className={styles.checkIcon} aria-hidden>{c.level === "missing" ? "!" : "i"}</span>
              <span>{c.text}</span>
              <button type="button" className={styles.link} onClick={() => onGo(c.step as StepKey)}>Fix</button>
            </div>
          ))}
          {checks.length > 4 && (
            <button type="button" className={styles.link} style={{ alignSelf: "flex-start" }} onClick={() => setAllChecks((a) => !a)}>
              {allChecks ? "Show fewer" : `Show ${checks.length - 4} more`}
            </button>
          )}
        </div>
      )}

      {/* ------------------------------------------------ site */}
      <div className={`${styles.grid2} ${styles.siteGrid}`}>
        <Card n={1} title="Plot and surroundings" onEdit={() => onGo("surroundings")} editLabel="Edit surroundings">
          {!others ? <p className={styles.muted}>Loading…</p> : !others.editor || !others.site?.shape ? (
            <Empty text="The plot is not drawn yet." action="Draw the plot" onClick={() => onGo("plot")} />
          ) : (
            <>
              <div className={styles.plotRow}>
                <div className={styles.plotPic}>
                  <PlotMini corners={others.editor.corners} edges={others.editor.edges} features={others.editor.features}
                    northDeg={others.editor.north_deg} />
                </div>
                <dl className={styles.facts}>
                  <Fact label="Plot area" value={`${fmt(others.site.shape.area_sqyd)} sq yd`} sub={`${fmt(others.site.shape.area_sqft)} sq ft`} />
                  <Fact label="Shape" value={`${others.editor.corners.length} sides`}
                    sub={rows.map((r) => `${fmt(r.length_ft)}`).join(" × ") + " ft"} />
                  <Fact label="Front" value={frontWords(rows)} />
                  <Fact label="Level" value={`${fmt(others.editor.level_above_road_ft, 1)} ft above road`}
                    sub={others.editor.slope_pct ? `${fmt(others.editor.slope_pct, 1)}% slope` : "flat"} />
                </dl>
              </div>
              <button type="button" className={styles.link} onClick={() => onGo("plot")}>Edit plot size and shape</button>
              {others.editor.features.length > 0 && (
                <div>
                  <p className={styles.label}>Around the plot</p>
                  <ul className={styles.nearby}>
                    {others.editor.features.map((f) => {
                      const r = readFeature(f, others.editor!.corners, others.editor!.north_deg);
                      const info = FEATURE_INFO[f.kind];
                      return (
                        <li key={f.id} style={{ borderColor: info.stroke }}>
                          <span className={styles.swatch} style={{ background: info.fill, borderColor: info.stroke }} />
                          <b>{f.name || info.label}</b>
                          <span className={styles.muted}>
                            {r.gap ? `${r.gap.gap < 0.5 ? "touching" : `${fmt(r.gap.gap)} ft from`} side ${r.gap.side + 1}` : ""}
                            {r.direction ? ` · to the ${r.direction}` : ""}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </>
          )}
        </Card>

        <Card n={2} title="Sun, air and quiet on each side" onEdit={() => onGo("surroundings")} editLabel="Edit sides">
          {!rows.length ? <p className={styles.muted}>{others ? "Draw and save the plot to see each side." : "Loading…"}</p> : (
            <SideTable rows={rows} />
          )}
        </Card>
      </div>

      {/* ------------------------------------------------ building */}
      <Card n={3} title="The building, floor by floor" onEdit={() => onGo("floors-uses")} editLabel="Open floors and uses">
        <div className={styles.shapeRow}>
          <label className={styles.numBox}>
            <span className={styles.label}>Floors above ground (ground counts)</span>
            <Stepper value={req.floors_above} min={1} max={MAX_FLOORS_ABOVE} label="Floors above ground" small
              onChange={(n) => state.update((r) => setShape(r, n ?? 1, r.basements))} />
          </label>
          <label className={styles.numBox}>
            <span className={styles.label}>Basements</span>
            <Stepper value={req.basements} min={0} max={MAX_BASEMENTS} label="Basements" small
              onChange={(n) => state.update((r) => setShape(r, r.floors_above, n ?? 0))} />
          </label>
          <div className={styles.totals}>
            <Total value={fmt(s.gross_sqft)} label="sq ft asked for, all floors" />
            <Total value={fmt(s.people_peak)} label="people at the busiest time" />
            <Total value={`${fmt(s.machine_power_kw, 1)} kW`} label="machine power" />
          </div>
        </div>
        {answer.rules.known && (
          <p className={answer.rules.over ? styles.warnNote : styles.infoNote}>{answer.rules.text}</p>
        )}
        <div className={styles.building}>
          <Stack floors={req.floors} cat={cat} />
          <div className={styles.floorList}>
            {[...req.floors].reverse().map((f) => (
              <FloorRow key={f.level} floor={f} cat={cat} sum={s.floors.find((x) => x.level === f.level) ?? null}
                state={state} onGo={onGo} />
            ))}
          </div>
        </div>
        <p className={styles.muted}>{s.note}</p>
      </Card>

      {/* ------------------------------------------------ priorities + others */}
      <div className={styles.grid2}>
        <Card n={4} title="What matters most to you">
          <p className={styles.muted}>Rooms are placed by these. Tap a level; 3 is normal.</p>
          <div className={styles.prios}>
            {PRIORITY_KEYS.map((k) => (
              <div key={k} className={styles.prio}>
                <span className={styles.prioName} title={PRIORITY_INFO[k].hint}>
                  <span className={styles.prioIcon} aria-hidden>{PRIORITY_INFO[k].icon}</span>{PRIORITY_INFO[k].label}
                </span>
                <div className={styles.levels} role="radiogroup" aria-label={PRIORITY_INFO[k].label}>
                  {[0, 1, 2, 3, 4, 5].map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={priorities[k] === v}
                      title={LEVEL_WORDS[v]} aria-label={`${PRIORITY_INFO[k].label}: ${LEVEL_WORDS[v]}`}
                      className={`${styles.lvl} ${v <= priorities[k] && v > 0 ? styles.lvlOn : ""} ${priorities[k] === v ? styles.lvlCur : ""}`}
                      onClick={() => setPriority(k, v)} />
                  ))}
                </div>
                <span className={styles.prioWord}>{LEVEL_WORDS[priorities[k]]}</span>
              </div>
            ))}
          </div>
          {rows.length > 0 && (
            <ul className={styles.advice}>
              {placementAdvice(priorities, rows).map((a, i) => <li key={i}>{a}</li>)}
            </ul>
          )}
          <WeightsLine p={priorities} />
        </Card>

        <div className={styles.stackCards}>
          <Card n={5} title="Ground and services" onEdit={() => onGo("ground")} editLabel="Edit ground">
            {!others ? <p className={styles.muted}>Loading…</p> : (
              <dl className={styles.facts}>
                <Fact label="Soil" value={soilWords(others.ground)} />
                <Fact label="Safe bearing" value={others.ground?.ground?.bearing_tsf != null ? `${fmt(others.ground.ground.bearing_tsf, 1)} tsf` : "Not given"} />
                <Fact label="Water table" value={others.ground?.ground?.water_table_not_found ? "Not found" : others.ground?.ground?.water_table_ft != null ? `${fmt(others.ground.ground.water_table_ft)} ft down` : "Not given"} />
                <Fact label="Earthquake zone" value={others.ground?.seismic_zone ?? "–"} />
                <Fact label="Services" value={servicesWords(others.services)} wide
                  action={<button type="button" className={styles.link} onClick={() => onGo("services")}>Edit services</button>} />
              </dl>
            )}
          </Card>
          <Card n={6} title="Budget and style" onEdit={() => onGo("budget-style")} editLabel="Edit">
            {!others ? <p className={styles.muted}>Loading…</p> : (
              <dl className={styles.facts}>
                <Fact label="Budget" value={others.brief?.brief.budget_pkr ? `Rs ${rupeesInWords(others.brief.brief.budget_pkr)}` : "Not given"} />
                <Fact label="Style" value={styleWords(others.brief)} />
              </dl>
            )}
          </Card>
        </div>
      </div>

      {/* ------------------------------------------------ action bar */}
      <div className={styles.actionBar}>
        <div className={styles.actionText}>
          {problems.length ? <span className={styles.err}>{problems[0]}</span>
            : blocking.length ? <span className={styles.err}>Fix {blocking.length === 1 ? "the item" : `the ${blocking.length} items`} marked ! before generating.</span>
              : state.dirty ? <span>You have changes. They are saved when you generate.</span>
                : <span className={styles.okText}>✓ Everything saved{answer.saved_at ? ` · ${new Date(answer.saved_at).toLocaleString()}` : ""}</span>}
          {state.error && <span className={styles.err} role="alert"> {state.error}</span>}
        </div>
        {state.dirty && (
          <button type="button" className={styles.btn} disabled={state.busy === "save" || problems.length > 0} onClick={() => state.save()}>
            {state.busy === "save" ? "Saving…" : "Save changes"}
          </button>
        )}
        <button type="button" className={styles.go} disabled={running || blocking.length > 0 || problems.length > 0 || state.busy === "save"}
          onClick={onGenerate}>
          {running ? "Working…" : state.dirty ? "Save and generate 5 options" : hasOptions ? "Generate again" : "Looks right, generate 5 options"}
        </button>
      </div>
    </section>
  );
}

// ================================================================= parts

function Card({ n, title, onEdit, editLabel, children }: {
  n: number; title: string; onEdit?: () => void; editLabel?: string; children: React.ReactNode;
}) {
  const id = `rv-${n}`;
  return (
    <section className={styles.card} aria-labelledby={id}>
      <div className={styles.cardHead}>
        <h4 id={id}><span className={styles.cardNum}>{n}</span>{title}</h4>
        {onEdit && <button type="button" className={styles.edit} onClick={onEdit}>✎ {editLabel ?? "Edit"}</button>}
      </div>
      {children}
    </section>
  );
}

function Fact({ label, value, sub, wide, action }: { label: string; value: string; sub?: string; wide?: boolean; action?: React.ReactNode }) {
  return (
    <div className={`${styles.fact} ${wide ? styles.factWide : ""}`}>
      <dt>{label}</dt>
      <dd>{value}{sub && <small>{sub}</small>}{action}</dd>
    </div>
  );
}

function Total({ value, label }: { value: string; label: string }) {
  return <div className={styles.total}><b>{value}</b><span>{label}</span></div>;
}

function Empty({ text, action, onClick }: { text: string; action: string; onClick: () => void }) {
  return (
    <div className={styles.emptyBox}>
      <p>{text}</p>
      <button type="button" className={styles.btn} onClick={onClick}>{action}</button>
    </div>
  );
}

function SideTable({ rows }: { rows: SideRow[] }) {
  const best = bestSides(rows);
  return (
    <div className={styles.sideWrap}>
      <table className={styles.sides}>
        <thead>
          <tr>
            <th>Side</th><th>Faces</th><th>What is there</th>
            {QUALITIES.map((q) => <th key={q} className={styles.qCol}>{QUALITY_LABEL[q]}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.index}>
              <td><span className={styles.sideNo}>{r.index + 1}</span>{r.isFront && <span className={styles.front}>Front</span>}</td>
              <td>{r.faces}</td>
              <td className={styles.what}>{r.what}{r.noisy && <span className={styles.tag}>noisy</span>}</td>
              {QUALITIES.map((q) => (
                <td key={q} className={styles.qCol}>
                  <Score value={r[q]} best={best[q]?.index === r.index} label={`${QUALITY_LABEL[q]} on side ${r.index + 1}`} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.legend}>
        Scores out of 10, higher is better. <span className={styles.bestKey}>★</span> best side.
        Sun and air are for Karachi: west sun is hot, the sea breeze comes from the south-west.
      </p>
    </div>
  );
}

function Score({ value, best, label }: { value: number; best: boolean; label: string }) {
  const tone = value >= 7 ? styles.good : value >= 4.5 ? styles.fair : styles.poor;
  return (
    <span className={styles.score} title={`${label}: ${fmt(value, 1)} of 10 (${scoreWord(value)})`}>
      <span className={styles.scoreBar}><span className={`${styles.scoreFill} ${tone}`} style={{ width: `${clamp(value, 0, 10) * 10}%` }} /></span>
      <span className={styles.scoreNum}>{fmt(value, 0)}{best && <span className={styles.bestKey} aria-label="best side">★</span>}</span>
    </span>
  );
}

function Stack({ floors, cat }: { floors: Floor[]; cat: Catalogue }) {
  const above = [...floors].filter((f) => f.level >= 0).reverse();
  const below = [...floors].filter((f) => f.level < 0).reverse();
  const h = floors.length > 24 ? 12 : floors.length > 12 ? 16 : 24;
  return (
    <div className={styles.stackBox} aria-hidden>
      <div className={styles.stack}>
        {above.map((f) => (
          <div key={f.level} className={styles.stackFloor} style={{ background: useColour(f.use), height: h }}>
            <b>{shortName(f.level)}</b>{h >= 16 ? useLabel(cat, f) : ""}
          </div>
        ))}
      </div>
      <div className={styles.ground} />
      {below.length > 0 && (
        <div className={styles.stackUnder}>
          {below.map((f) => (
            <div key={f.level} className={styles.stackFloor} style={{ background: useColour(f.use), height: h }}>
              <b>{shortName(f.level)}</b>{h >= 16 ? useLabel(cat, f) : ""}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FloorRow({ floor: f, cat, sum, state, onGo }: {
  floor: Floor; cat: Catalogue; sum: FloorSummary | null; state: ReqState; onGo: (s: StepKey) => void;
}) {
  const [open, setOpen] = useState(false);
  const set = (fn: (x: Floor) => Floor) => state.update((r) => mapFloor(r, f.level, fn));
  const setSpace = (i: number, patch: Partial<Space>) =>
    set((x) => ({ ...x, spaces: x.spaces.map((sp, j) => (j === i ? { ...sp, ...patch } : sp)) }));
  const over = !!(sum?.available_sqft && sum.gross_sqft > sum.available_sqft * 1.02);
  const pct = sum?.available_sqft ? Math.min(100, (sum.gross_sqft / sum.available_sqft) * 100) : null;
  const notes = sum?.notes ?? [];

  return (
    <div className={`${styles.floor} ${open ? styles.floorOpen : ""}`}>
      <div className={styles.floorMain}>
        <div className={styles.floorName}>
          <span className={styles.dot} style={{ background: useColour(f.use) }}>{shortName(f.level)}</span>
          <span>{floorName(f.level)}</span>
        </div>
        <div className={styles.floorUse}>
          <select className={styles.select} value={f.use ?? ""} aria-label={`Use of the ${floorName(f.level)}`}
            onChange={(e) => {
              const v = e.target.value || null;
              state.update((r) => setUse(cat, r, f.level, v, v === "other" ? f.use_name || "Something else" : ""));
            }}>
            <option value="">Choose a use…</option>
            {cat.uses.map((u) => <option key={u.key} value={u.key}>{u.icon} {u.name}</option>)}
          </select>
          {f.use === "other" && (
            <input className={styles.input} maxLength={80} value={f.use_name} aria-label={`What the ${floorName(f.level)} is for`}
              placeholder="What is this floor for?" onChange={(e) => set((x) => ({ ...x, use_name: e.target.value }))} />
          )}
        </div>
        <div className={styles.floorSpaces}>
          <span>{spacesLine(f.spaces)}</span>
          {f.use && (
            <button type="button" className={styles.link} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open ? "Done" : "Change spaces"}
            </button>
          )}
        </div>
        <div className={styles.floorArea}>
          <span className={styles.areaNums}><b>{fmt(sum?.gross_sqft)}</b>{sum?.available_sqft ? ` / ${fmt(sum.available_sqft)}` : ""} sq ft</span>
          {pct != null && (
            <span className={styles.areaBar} title={over ? "Asks for more than can be built" : "Asked for, of what can be built"}>
              <span className={`${styles.areaFill} ${over ? styles.areaOver : ""}`} style={{ width: `${pct}%` }} />
            </span>
          )}
        </div>
        <div className={styles.floorPeople}>
          <span className={styles.people}>{peopleLine(f)}</span>
          <span className={styles.machines}>{machinesLine(f.machines, 2)}{sum?.live_load_psf ? ` · ${sum.live_load_psf} psf` : ""}</span>
        </div>
        <div className={styles.floorFlag}>
          {notes.length ? <span className={styles.flagWarn} title={notes.join("\n")}>⚠ {notes.length}</span>
            : f.use ? <span className={styles.flagOk} aria-label="looks fine">✓</span> : null}
        </div>
      </div>

      {open && (
        <div className={styles.floorEdit}>
          <table className={styles.spaceTable}>
            <thead><tr><th>Space</th><th>How many</th><th>Size of one (sq ft)</th><th className={styles.num}>Total</th><th /></tr></thead>
            <tbody>
              {f.spaces.map((sp, i) => (
                <tr key={`${sp.key ?? sp.name}-${i}`} className={sp.count === 0 ? styles.off : ""}>
                  <td>{sp.name}</td>
                  <td><Stepper small value={sp.count} min={0} max={2000} label={`How many: ${sp.name}`} onChange={(n) => setSpace(i, { count: n ?? 0 })} /></td>
                  <td>
                    <input className={styles.input} inputMode="numeric" aria-label={`Size of one ${sp.name}`} defaultValue={sp.area_sqft}
                      onBlur={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n) && n >= 0) setSpace(i, { area_sqft: Math.min(100000, Math.round(n)) });
                        else e.target.value = String(sp.area_sqft);
                      }} />
                  </td>
                  <td className={styles.num}>{fmt(sp.count * sp.area_sqft)}</td>
                  <td><button type="button" className={styles.x} aria-label={`Remove ${sp.name}`}
                    onClick={() => set((x) => ({ ...x, spaces: x.spaces.filter((_, j) => j !== i) }))}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className={styles.peopleEdit}>
            <label className={styles.numBox}>
              <span className={styles.label}>People on a normal day</span>
              <Stepper small allowEmpty value={f.people.regular} min={0} max={20000} label={`People on a normal day, ${floorName(f.level)}`}
                onChange={(n) => set((x) => ({ ...x, people: { ...x.people, regular: n } }))} />
            </label>
            <label className={styles.numBox}>
              <span className={styles.label}>At the busiest time</span>
              <Stepper small allowEmpty value={f.people.peak} min={0} max={20000} label={`People at the busiest time, ${floorName(f.level)}`}
                onChange={(n) => set((x) => ({ ...x, people: { ...x.people, peak: n } }))} />
            </label>
            <span className={styles.spacer} />
            <button type="button" className={styles.link} onClick={() => onGo("spaces")}>Add new spaces</button>
            <button type="button" className={styles.link} onClick={() => onGo("load")}>Change machines</button>
          </div>
          {notes.length > 0 && <ul className={styles.floorNotes}>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        </div>
      )}
    </div>
  );
}

function WeightsLine({ p }: { p: Priorities }) {
  const w = weightsFromPriorities(p);
  return (
    <p className={styles.weights}>
      The options will be scored: daylight and air {w.daylight}%, quiet and privacy {w.privacy}%, cost {w.cost}%, room sizes {w.area}%.
    </p>
  );
}

// ================================================================= words

function floorsWord(above: number, basements: number): string {
  const a = above === 1 ? "Ground only" : `Ground + ${above - 1}`;
  return basements ? `${a} with ${basements} basement${basements > 1 ? "s" : ""}` : a;
}

function frontWords(rows: SideRow[]): string {
  const f = rows.find((r) => r.isFront);
  return f ? `Side ${f.index + 1}, faces ${f.faces}` : "Not marked";
}

function soilWords(g: GroundAnswer | null): string {
  const t = g?.ground?.soil_type;
  if (!t) return "Not given";
  return g?.soil_types.find((s) => s.key === t)?.label ?? t;
}

function servicesWords(s: Services | null): string {
  if (!s) return "Not given";
  const out: string[] = [];
  if (s.overhead_tank_gal) out.push(`${fmt(s.overhead_tank_gal)} gal roof tank`);
  if (s.underground_tank_gal) out.push(`${fmt(s.underground_tank_gal)} gal underground tank`);
  if (s.boring) out.push(s.boring_depth_ft ? `boring ${fmt(s.boring_depth_ft)} ft` : "boring");
  if (s.solar_kw) out.push(`${fmt(s.solar_kw, 1)} kW solar`);
  if (s.generator_kva) out.push(`${fmt(s.generator_kva)} kVA generator`);
  if (s.ups) out.push(s.ups_kva ? `${fmt(s.ups_kva)} kVA UPS` : "UPS");
  return out.length ? out.join(" · ") : "None";
}

function styleWords(b: BriefAnswer | null): string {
  const st = b?.brief.style;
  if (!st?.style) return "Not chosen";
  const name = b?.options.styles[st.style] ?? st.style;
  const extra = [...st.materials.slice(0, 2), ...st.colours.slice(0, 2)];
  return extra.length ? `${name} · ${extra.join(", ")}` : name;
}
