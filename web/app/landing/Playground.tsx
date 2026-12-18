"use client";
import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import { examples, move, type Room } from "@/lib/landing/layout";
import type { Model } from "@/lib/landing/studio";
import { Icon } from "./Icons";
import css from "./landing.module.css";

type Edit = (value: Room[]) => void;

function Furniture({ room: r }: { room: Room }) {
  const center = r.w / 2;
  return (
    <g strokeWidth=".038" stroke="#7c8278" fill="#eee5d6" strokeLinejoin="round">
      {r.id === "suite" && (
        <>
          <g transform={`translate(${center - 1} .2)`}>
            <rect width="2" height="2.26" rx=".05" />
            <path d="M0 .87h2M0 .72h2" />
            {[0.12, 1.08].map((x) => (
              <rect key={x} x={x} y=".1" width=".8" height=".42" rx=".06" fill="white" />
            ))}
            {[-0.55, 2.07].map((x) => (
              <rect key={x} x={x} y="0" width=".48" height=".48" />
            ))}
          </g>
          <rect x={r.w - 0.82} y={r.d - 2.6} width=".6" height="2.3" />
        </>
      )}
      {r.id === "entry" && (
        <>
          <path d={`M.2 2.5V.2H${r.w - 0.2}v.66H.88V2.5Z`} />
          <rect x="1.61" y=".32" width=".73" height=".42" rx=".05" fill="#fff" />
          <g transform={`translate(${center + 0.15} 2.3)`}>
            {[-1, 1].flatMap((y) =>
              [-0.6, 0, 0.6].map((x) => (
                <rect
                  key={x + "-" + y}
                  x={x - 0.215}
                  y={y * 0.65 - 0.2}
                  rx=".1"
                  width=".43"
                  height=".4"
                  fill="#dae6df"
                />
              )),
            )}
            <rect x="-1" y="-.46" width="2" height=".92" rx=".12" />
          </g>
        </>
      )}
      {r.id === "living" && (
        <>
          <g transform={`translate(${center} .34)`}>
            <path fill="#dae6df" d="M-1.65 0h3.3v1.68h-.84V.89h-2.46Z" />
            <path fill="none" d="M-1.65 .2h3.1v1.48M-.8 .2v.69M0 .2v.69M.81 .2v.69" />
            <rect x="-.92" y="1.29" width="1.31" height=".66" rx=".17" />
            <circle cx="-2.06" cy=".37" r=".29" fill="#b6c6a4" />
          </g>
          <rect x={r.w / 2 - 1.12} y={r.d - 0.66} width="2.24" height=".45" />
        </>
      )}
      {r.id === "study" && (
        <>
          <rect x={center - 1.1} y=".2" width="2.2" height=".79" rx=".04" />
          <rect x={center - 0.38} y=".47" width=".76" height=".34" fill="#fdfdf9" />
          <rect x={center - 0.29} y="1.03" width=".58" height=".53" rx=".13" fill="#dae6df" />
        </>
      )}
    </g>
  );
}

function Drawing({
  rooms,
  upper,
  pool,
  selected,
  select,
  edit,
}: {
  rooms: Room[];
  upper: boolean;
  pool: boolean;
  selected: string;
  select: (id: string) => void;
  edit: Edit;
}) {
  const drag = useRef<{ pointer: number; id: string; start: DOMPoint } | null>(null);
  const [preview, setPreview] = useState<Room[] | null>(null);
  function xy(e: PointerEvent<SVGSVGElement>) {
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse());
  }
  return (
    <svg
      className={css.drawing}
      viewBox="-10.3 -7.8 20.6 15.6"
      role="img"
      aria-label={upper ? "Upper floor plan" : "Ground floor plan"}
      onPointerDown={(e) => {
        const id = (e.target as Element).closest("[data-room]")?.getAttribute("data-room") ?? "";
        select(id);
        if (!id || drag.current) return;
        drag.current = { id, start: xy(e), pointer: e.pointerId };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || e.pointerId !== d.pointer) return;
        const p = xy(e);
        setPreview(move(rooms, pool, d.id, { x: p.x - d.start.x, z: p.y - d.start.y }));
      }}
      onPointerUp={(e) => {
        if (e.pointerId !== drag.current?.pointer) return;
        if (preview) edit(preview);
        setPreview(null);
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
        setPreview(null);
      }}
    >
      <rect x="-9" y="-6.75" width="18" height="13.5" stroke="#98a69c" fill="#e0e9d9" strokeWidth=".034" />
      <path
        d="M-9-7.2H9M-9-7v-.4M9-7v-.4M9.6-6.75v13.5M9.4-6.75h.4M9.4 6.75h.4"
        stroke="#778584"
        strokeWidth=".024"
      />
      <g fontSize=".36" textAnchor="middle" fill="#45534f">
        <text y="-7.36">60 ft</text>
        <text transform="rotate(90)" y="-9.75">
          45 ft
        </text>
      </g>
      {pool && (
        <g>
          <rect x=".35" y="3.36" width="7.1" height="2.32" strokeWidth=".15" stroke="white" fill="#a5d9e2" />
          <text x="3.9" y="4.64" textAnchor="middle" fill="#23515b" fontSize=".36">
            Pool
          </text>
        </g>
      )}
      {(preview ?? rooms).map(
        (r) =>
          (upper || !r.upper) && (
            <g
              key={r.id}
              transform={`translate(${r.x - r.w / 2} ${r.z - r.d / 2})`}
              data-room={upper === !!r.upper ? r.id : undefined}
              opacity={upper === !!r.upper ? 1 : 0.32}
              stroke={r.id === selected ? "#e34c24" : "#273033"}
              strokeWidth=".115"
              fill={r.id === selected ? "#fff0dc" : "#fffef9"}
            >
              <rect width={r.w} height={r.d} />
              <path d={`M.55 0h1.65 M${r.w - 2.2} ${r.d}h1.6`} stroke="white" strokeWidth=".13" />
              <path d={`M.55 0h1.65 M${r.w - 2.2} ${r.d}h1.6`} strokeWidth=".035" />
              {upper === !!r.upper && (
                <>
                  <path d={`M.48 ${r.d}h1.1`} stroke="white" strokeWidth=".14" />
                  <path d={`M.48 ${r.d}v-1.1a1.1 1.1 0 0 1 1.1 1.1`} strokeWidth=".035" fill="none" />
                  <Furniture room={r} />
                  <g stroke="none" fill="#253030" textAnchor="middle">
                    <text x={r.w / 2} y={r.d * 0.6} fontWeight="600" fontSize={r.w < 5 ? ".42" : ".48"}>
                      {r.name}
                    </text>
                    <text x={r.w / 2} y={r.d * 0.6 + 0.54} fill="#65736d" fontSize=".36">
                      {Math.round((r.w * r.d) / 0.09)} sq ft
                    </text>
                  </g>
                </>
              )}
            </g>
          ),
      )}
    </svg>
  );
}

export default function Playground({ index }: { index: number }) {
  const example = examples[index];
  const [history, setHistory] = useState([example.rooms]);
  const rooms = history[history.length - 1];
  const [selected, setSelected] = useState("");
  const [plan, setPlan] = useState(false);
  const [upper, setUpper] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [hint, setHint] = useState(true);
  const [lower, setLower] = useState(false);
  const [message, setMessage] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null),
    wrap = useRef<HTMLDivElement>(null);
  const model = useRef<Model | null>(null);
  const current = rooms.find((r) => r.id === selected);
  const multilevel = example.rooms.some((r) => r.upper);
  const lowerView = plan ? !upper : lower;

  function commit(next: Room[]) {
    setHistory((h) => {
      const last = h[h.length - 1];
      if (next.every((r, i) => r.x === last[i].x && r.z === last[i].z)) return h;
      return [...h.slice(-39), next];
    });
  }
  useEffect(() => {
    let closed = false;
    const el = canvas.current!;
    function unavailable() {
      if (closed) return;
      setFailed(true);
      setPlan(true);
      setSelected("");
      setMessage("3D is unavailable in this browser. You can move rooms in 2D.");
    }
    el.addEventListener("webglcontextlost", unavailable);
    import("@/lib/landing/studio")
      .then(({ createStudio }) => {
        if (closed) return;
        model.current = createStudio(el, example, {
          edit: commit,
          select: (id) => {
            setSelected(id);
            setHint(false);
            setMessage("");
          },
          start: () => setHint(false),
          changed: () => setMessage(""),
        });
        setReady(true);
      })
      .catch(unavailable);
    return () => {
      closed = true;
      el.removeEventListener("webglcontextlost", unavailable);
      model.current?.dispose();
      model.current = null;
    };
  }, [example]);
  useEffect(() => {
    model.current?.set(rooms, selected, lower);
  }, [rooms, selected, lower, ready]);
  useEffect(() => {
    if (!expanded) return;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
      if (e.key === "Tab") {
        const controls = wrap.current?.querySelectorAll<HTMLElement>("button:not(:disabled), [tabindex='0']");
        if (!controls?.length) return;
        const first = controls[0],
          last = controls[controls.length - 1];
        if (document.activeElement === last && !e.shiftKey) {
          e.preventDefault();
          first.focus();
        }
        if (document.activeElement === first && e.shiftKey) {
          e.preventDefault();
          last.focus();
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = old;
      window.removeEventListener("keydown", key);
    };
  }, [expanded]);
  function reset() {
    setHistory([example.rooms]);
    setSelected("");
    setLower(false);
    setUpper(false);
    setHint(true);
    setMessage("");
    model.current?.reset();
  }
  function switchView(two: boolean) {
    if (plan === two) return;
    if (!two && upper) setLower(false);
    if (two && lower) setUpper(false);
    setPlan(two);
    setSelected("");
    setHint(false);
    setMessage("");
  }
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget && e.target !== canvas.current) return;
    const available = rooms.filter((r) => (plan ? upper === !!r.upper : !lower || !r.upper));
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setHint(false);
      setMessage("");
      setSelected(available[(available.findIndex((r) => r.id === selected) + 1) % available.length].id);
    } else if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      const id = selected || available[0].id;
      const x = e.key === "ArrowRight" ? 0.25 : e.key === "ArrowLeft" ? -0.25 : 0;
      const z = e.key === "ArrowDown" ? 0.25 : e.key === "ArrowUp" ? -0.25 : 0;
      setSelected(id);
      const next = move(rooms, example.pool, id, { x, z });
      setMessage(next === rooms ? "No space in this direction" : "");
      commit(next);
    } else if (e.key === "Escape") setSelected("");
  }
  return (
    <div
      className={css.playground}
      ref={wrap}
      data-expanded={expanded}
      role={expanded ? "dialog" : "region"}
      aria-modal={expanded || undefined}
      aria-label="Interactive sample home"
    >
      <div
        className={css.stage}
        tabIndex={0}
        role="group"
        aria-label="Press Enter to select a room and arrow keys to move it"
        onKeyDown={keys}
      >
        <div className={css.space} hidden={plan}>
          {!ready && (
            <div className={css.poster} style={{ backgroundImage: `url(/homes/home-${index}.webp)` }} />
          )}
          <canvas
            ref={canvas}
            className={css.canvas}
            tabIndex={-1}
            aria-label="Drag rooms to move them. Drag the garden to rotate the house."
          />
          <span data-measure="" className={css.dimension}>
            <span>60 ft</span>
          </span>
          <span data-measure="" className={css.dimension}>
            <span>45 ft</span>
          </span>
          <div data-callout="" className={css.tip} hidden={!ready || !hint || lower}>
            <span>
              <Icon name="drag" size={17} />
              Drag a room
            </span>
            <i />
          </div>
        </div>
        {plan && (
          <Drawing
            rooms={rooms}
            upper={upper}
            pool={example.pool}
            selected={selected}
            select={setSelected}
            edit={commit}
          />
        )}
      </div>
      <div className={css.feedback} aria-live="polite">
        {failed
          ? "3D unavailable. Try moving rooms in 2D."
          : message ||
            (current
              ? current.name + " · Drag or use arrow keys"
              : plan
                ? "Drag a room to change the plan"
                : !hint
                  ? "Drag a room to move it or the garden to rotate"
                  : "")}
      </div>
      <div className={css.tools} role="group" aria-label="Model controls">
        <div className={css.views}>
          <button type="button" aria-pressed={plan} onClick={() => switchView(true)}>
            2D
          </button>
          <button type="button" aria-pressed={!plan} disabled={failed} onClick={() => switchView(false)}>
            3D
          </button>
        </div>
        {!plan && (
          <>
            <button
              title="Rotate left"
              aria-label="Rotate left"
              onClick={() => {
                model.current?.turn(-1);
                setHint(false);
              }}
            >
              <Icon name="left" />
            </button>
            <button
              title="Rotate right"
              aria-label="Rotate right"
              onClick={() => {
                model.current?.turn(1);
                setHint(false);
              }}
            >
              <Icon name="right" />
            </button>
          </>
        )}
        {multilevel && (
          <button
            title={lowerView ? "Show upper floor" : "Show ground floor"}
            aria-label={lowerView ? "Show upper floor" : "Show ground floor"}
            aria-pressed={lowerView}
            onClick={() => {
              if (plan) setUpper(!upper);
              else setLower(!lower);
              setSelected("");
              setHint(false);
              setMessage("");
            }}
          >
            <Icon name="layers" />
            {plan && (upper ? "Upper" : "Ground")}
          </button>
        )}
        {history.length > 1 && (
          <button
            title="Undo move"
            aria-label="Undo move"
            onClick={() => {
              setHistory((h) => h.slice(0, -1));
              setMessage("");
            }}
          >
            <Icon name="undo" />
          </button>
        )}
        <button title="Reset model" aria-label="Reset model" onClick={reset}>
          <Icon name="reset" />
        </button>
        <span className={css.divider} />
        <button
          title={expanded ? "Exit full screen" : "Full screen"}
          aria-label={expanded ? "Exit full screen" : "Full screen"}
          onClick={() => setExpanded(!expanded)}
        >
          <Icon name={expanded ? "shrink" : "expand"} />
        </button>
      </div>
      {expanded && !plan && (
        <div className={css.zoom}>
          <button aria-label="Zoom in" onClick={() => model.current?.magnify(1)}>
            <Icon name="plus" />
          </button>
          <button aria-label="Zoom out" onClick={() => model.current?.magnify(-1)}>
            <Icon name="minus" />
          </button>
        </div>
      )}
    </div>
  );
}
