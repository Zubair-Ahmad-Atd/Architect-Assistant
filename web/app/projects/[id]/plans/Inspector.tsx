"use client";
// 21 Dec canvas editor: the inspector card on the right. What it shows follows the selection:
//   nothing  the floor: its sizes, wall and floor heights, rules check, door and window schedule
//   room     its size and area, use, the doors and windows in it
//   door / window / wall   what can be changed about it (same edits as before, new look)

import { FLOOR_LABEL, type PlanRoom } from "@/lib/phase5/plan";
import { fmtFt, WINDOW_LABEL, type Drawing, type DrawingResponse, type Edit, type Win, type WallPiece } from "@/lib/phase9/drawing";
import { DOOR_KIND_LABEL, roomSideFor, type Tagged } from "@/lib/phase10b/plan2d";
import type { Door, Floor } from "@/lib/phase9/drawing";
import type { Selection } from "./PlanEditor";
import { DOOR_WIDTHS, I, Ico, roomTypeLabel, WINDOW_WIDTHS } from "./parts";
import styles from "./editor.module.css";

type Props = {
  level: number;
  floor: Floor | undefined;
  rooms: PlanRoom[];
  drawing: Drawing;
  check: DrawingResponse["check"];
  tags: { doors: Tagged<Door>[]; windows: Tagged<Win>[] };
  names: Record<string, string>;
  selection: Selection;
  door: Tagged<Door> | null;
  win: Tagged<Win> | null;
  wall: WallPiece | null;
  room: PlanRoom | null;
  warnings: string[];
  busy: boolean;
  onEdit: (e: Edit) => void;
  onSelect: (s: Selection) => void;
};

const sqft = (n: number) => `${Math.round(n).toLocaleString("en-US")} sq ft`;

export default function Inspector(p: Props) {
  const { door, win, wall, room } = p;
  const head = door ? { title: `${DOOR_KIND_LABEL[door.kind]} ${door.tag}`, sub: door.user ? "Added by you" : "Door" }
    : win ? { title: `${WINDOW_LABEL[win.kind]} ${win.tag}`, sub: win.user ? "Added by you" : `In ${p.names[win.room] ?? win.room}` }
    : wall ? { title: wall.outer ? "Outside wall" : "Inside wall", sub: wall.outer ? "9 in brick" : "4½ in partition" }
    : room ? { title: room.name ?? roomTypeLabel(room.type), sub: roomTypeLabel(room.type) }
    : { title: `${FLOOR_LABEL(p.level)} floor`, sub: "Nothing selected: the whole floor" };
  return (
    <aside className={styles.inspector} aria-label="Inspector">
      <div className={styles.inspHead}>
        {p.selection && (
          <button type="button" className={styles.back} aria-label="Back to the floor" title="Back to the floor (Esc)" onClick={() => p.onSelect(null)}>
            <Ico d={I.back} size={17} />
          </button>
        )}
        <div className={styles.inspTitle}>
          <h3>{head.title}</h3>
          <span className={styles.inspSub}>{head.sub}</span>
        </div>
      </div>
      <div className={styles.inspBody}>
        {door ? <DoorBody {...p} door={door} /> : win ? <WindowBody {...p} win={win} /> : wall ? <WallBody {...p} wall={wall} />
          : room ? <RoomBody {...p} room={room} /> : <FloorBody {...p} />}
      </div>
    </aside>
  );
}

function Sec({ label, aside, children }: { label: string; aside?: string; children: React.ReactNode }) {
  return (
    <section className={styles.sec}>
      <div className={styles.secLabel}><span>{label}</span>{aside && <span className={styles.secAside}>{aside}</span>}</div>
      <div className={styles.secBody}>{children}</div>
    </section>
  );
}

const Kv = ({ k, v, big }: { k: string; v: string; big?: boolean }) => (
  <div className={`${styles.kv} ${big ? styles.kvBig : ""}`}><span>{k}</span><strong>{v}</strong></div>
);

// ------------------------------------------------------------------ the floor (nothing selected)
function FloorBody(p: Props) {
  const { rooms, check, tags, names, floor } = p;
  const xs = rooms.flatMap((r) => [r.x_ft, r.x_ft + r.width_ft]);
  const ys = rooms.flatMap((r) => [r.y_ft, r.y_ft + r.length_ft]);
  const w = xs.length ? Math.max(...xs) - Math.min(...xs) : 0, l = ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
  const covered = rooms.filter((r) => r.type !== "porch").reduce((s, r) => s + r.width_ft * r.length_ft, 0);
  return (
    <>
      <Sec label="Dimensions">
        <Kv k="Covered area" v={sqft(covered)} big />
        <Kv k="Outside size" v={`${fmtFt(w)} × ${fmtFt(l)}`} />
        <Kv k="Rooms and spaces" v={String(rooms.length)} />
      </Sec>
      <Sec label="Configuration">
        {floor?.floor_height_ft ? <Kv k="Floor to floor" v={fmtFt(floor.floor_height_ft)} /> : null}
        {floor?.clear_height_ft ? <Kv k="Clear height" v={fmtFt(floor.clear_height_ft)} /> : null}
        <Kv k="Outside walls" v={"9 in"} />
        <Kv k="Inside walls" v={"4½ in"} />
        <p className={styles.note}>Heights come from Generate. Wall thickness is fixed for now; columns never move.</p>
      </Sec>
      <Sec label="City rules" aside={`${check.counts.rules} rules`}>
        <RulesBox check={check} names={names} />
        {p.warnings.map((w, i) => <p key={i} className={styles.warn}>{w}</p>)}
      </Sec>
      <Sec label="Doors and windows" aside={`${tags.doors.length + tags.windows.length} on this floor`}>
        <table className={styles.sched}>
          <thead><tr><th>Tag</th><th>Type</th><th>Width</th><th>Where</th></tr></thead>
          <tbody>
            {tags.doors.map((d) => (
              <tr key={d.id} data-on={p.selection?.id === d.id} onClick={() => p.onSelect({ kind: "door", id: d.id })}>
                <td>{d.tag}</td><td>{DOOR_KIND_LABEL[d.kind]}{d.user ? " (yours)" : ""}</td><td>{fmtFt(d.width_ft)}</td>
                <td>{names[d.from] ?? d.from} → {names[d.to] ?? d.to}</td>
              </tr>
            ))}
            {tags.windows.map((w) => (
              <tr key={w.id} data-on={p.selection?.id === w.id} onClick={() => p.onSelect({ kind: "window", id: w.id })}>
                <td>{w.tag}</td><td>{WINDOW_LABEL[w.kind]}</td><td>{fmtFt(w.width_ft)}</td><td>{names[w.room] ?? w.room}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Sec>
      {(p.drawing.ramp || p.drawing.notes.length > 0 || p.drawing.assumed.length > 0) && (
        <Sec label="Notes">
          {p.drawing.ramp && <p className={styles.note}><b>Ramp:</b> {p.drawing.ramp.note}</p>}
          {p.drawing.notes.map((n, i) => <p key={i} className={styles.warn}>{n}</p>)}
          {p.drawing.assumed.length > 0 && (
            <details className={styles.details}>
              <summary>Assumptions ({p.drawing.assumed.length})</summary>
              <ul className={styles.list}>{p.drawing.assumed.map((a, i) => <li key={i}>{a}</li>)}</ul>
            </details>
          )}
        </Sec>
      )}
    </>
  );
}

function RulesBox({ check, names }: { check: DrawingResponse["check"]; names: Record<string, string> }) {
  return (
    <div className={`${styles.rules} ${check.passed ? styles.rulesOk : styles.rulesBad}`} role="status" aria-label="Rules check">
      <Ico d={check.passed ? I.check : I.close} size={18} />
      <div>
        <strong>{check.passed ? "Passes the city rules check" : "Does not pass yet"}</strong>
        <span style={{ fontSize: 12, opacity: 0.85 }}>{check.rule_pack} · {check.counts.checks} checks</span>
        {!check.reachable && <ul><li>Cannot reach: {check.unreached.map((r) => names[r] ?? r).join(", ")}</li></ul>}
        {check.fails.length > 0 && <ul>{check.fails.slice(0, 8).map((f, i) => <li key={i}>{f.message}</li>)}</ul>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ a room
function RoomBody(p: Props & { room: PlanRoom }) {
  const { room: r, tags, names } = p;
  const doors = tags.doors.filter((d) => d.from === r.id || d.to === r.id);
  const wins = tags.windows.filter((w) => w.room === r.id);
  return (
    <>
      <Sec label="Dimensions">
        <Kv k="Floor area" v={sqft(r.width_ft * r.length_ft)} big />
        <Kv k="Width × length" v={`${fmtFt(r.width_ft)} × ${fmtFt(r.length_ft)}`} />
      </Sec>
      <Sec label="Configuration">
        <label className={styles.field}>Room type
          <select className={styles.select} value={r.type} disabled title="Room uses are set in Spaces on each floor">
            <option value={r.type}>{roomTypeLabel(r.type)}</option>
          </select>
        </label>
        {p.floor?.clear_height_ft ? <Kv k="Clear height" v={fmtFt(p.floor.clear_height_ft)} /> : null}
        <p className={styles.note}>To make the room bigger or smaller, drag one of its walls (or click a wall and use the arrow keys). The room next to it changes too.</p>
      </Sec>
      <Sec label="Doors and windows" aside={`${doors.length + wins.length}`}>
        {doors.length + wins.length === 0 && <p className={styles.note}>None. Pick Door or Window in the dock and click on one of its walls.</p>}
        <ul className={styles.openList}>
          {doors.map((d) => (
            <li key={d.id}><button type="button" onClick={() => p.onSelect({ kind: "door", id: d.id })}>
              <span><span className={styles.tag}>{d.tag}</span>{DOOR_KIND_LABEL[d.kind]} to {names[d.from === r.id ? d.to : d.from] ?? "outside"}</span>
              <span>{fmtFt(d.width_ft)}</span>
            </button></li>
          ))}
          {wins.map((w) => (
            <li key={w.id}><button type="button" onClick={() => p.onSelect({ kind: "window", id: w.id })}>
              <span><span className={styles.tag}>{w.tag}</span>{WINDOW_LABEL[w.kind]}</span>
              <span>{fmtFt(w.width_ft)}</span>
            </button></li>
          ))}
        </ul>
      </Sec>
    </>
  );
}

// ------------------------------------------------------------------ a door
function DoorBody(p: Props & { door: Tagged<Door> }) {
  const { door, busy, names, onEdit } = p;
  const hasLeaf = door.hinge !== undefined;
  return (
    <section aria-label="Selected door">
      <Sec label="Dimensions">
        <Kv k="Width" v={fmtFt(door.width_ft)} big />
        <Kv k="Height" v={`7'-0"`} />
        <Kv k="Between" v={`${names[door.from] ?? door.from} → ${names[door.to] ?? door.to}`} />
      </Sec>
      <Sec label="Configuration">
        <div className={styles.field}>Width
          <div className={styles.chips} role="group" aria-label="Door width">
            {DOOR_WIDTHS.map((w) => (
              <button key={w} type="button" disabled={busy}
                className={`${styles.size} ${Math.abs(door.width_ft - w) < 1e-6 ? styles.sizeOn : ""}`}
                onClick={() => onEdit({ op: "edit_door", door_id: door.id, width_ft: w })}>{fmtFt(w)}</button>
            ))}
          </div>
        </div>
        {hasLeaf && (
          <div className={styles.btnRow}>
            <button type="button" className={styles.btn} disabled={busy} onClick={() => onEdit({ op: "flip_door", door_id: door.id, what: "hinge" })}>Flip hinge</button>
            <button type="button" className={styles.btn} disabled={busy} onClick={() => onEdit({ op: "flip_door", door_id: door.id, what: "swing" })}>Swing other way</button>
          </div>
        )}
        <p className={styles.note}>Drag it along the wall, or drag a blue end square to resize. Arrow keys move it 3 in.</p>
      </Sec>
      <Sec label="Actions">
        <button type="button" className={`${styles.btn} ${styles.btnDanger}`} disabled={busy || door.kind === "main"}
          title={door.kind === "main" ? "Every house needs its main door: move it instead" : "Delete (Delete key)"}
          onClick={() => onEdit({ op: "delete_door", door_id: door.id })}>Delete door</button>
      </Sec>
    </section>
  );
}

// ------------------------------------------------------------------ a window
function WindowBody(p: Props & { win: Tagged<Win> }) {
  const { win, busy, onEdit } = p;
  return (
    <section aria-label="Selected window">
      <Sec label="Dimensions">
        <Kv k="Width" v={fmtFt(win.width_ft)} big />
        <Kv k="Sill / top" v={`${fmtFt(win.sill_ft)} / ${fmtFt(win.head_ft)}`} />
        <Kv k="Glass area" v={`${win.area_sqft} sq ft`} />
      </Sec>
      <Sec label="Configuration">
        <label className={styles.field}>Type
          <select className={styles.select} value={win.kind} disabled={busy}
            onChange={(e) => onEdit({ op: "edit_window", window_id: win.id, kind: e.target.value as Win["kind"] })}>
            <option value="window">Window (sill 3 ft)</option>
            <option value="high">High window (sill 6 ft)</option>
            <option value="vent">Ventilator (sill 6 ft)</option>
          </select>
        </label>
        <div className={styles.field}>Width
          <div className={styles.chips} role="group" aria-label="Window width">
            {(win.kind === "vent" ? [1.5, 2, 2.5] : WINDOW_WIDTHS).map((w) => (
              <button key={w} type="button" disabled={busy}
                className={`${styles.size} ${Math.abs(win.width_ft - w) < 1e-6 ? styles.sizeOn : ""}`}
                onClick={() => onEdit({ op: "edit_window", window_id: win.id, width_ft: w })}>{fmtFt(w)}</button>
            ))}
          </div>
        </div>
        {win.why && <p className={styles.note}>{win.why}</p>}
        <p className={styles.note}>Drag it along the wall, or drag a blue end square to resize.</p>
      </Sec>
      <Sec label="Actions">
        <button type="button" className={`${styles.btn} ${styles.btnDanger}`} disabled={busy}
          onClick={() => onEdit({ op: "delete_window", window_id: win.id })}>Delete window</button>
      </Sec>
    </section>
  );
}

// ------------------------------------------------------------------ a wall
function WallBody(p: Props & { wall: WallPiece }) {
  const { wall, rooms } = p;
  const rs = roomSideFor(rooms, wall);
  const across = rooms.filter((r) => {
    const [x0, y0, x1, y1] = [r.x_ft, r.y_ft, r.x_ft + r.width_ft, r.y_ft + r.length_ft];
    const [lo, hi, s, e] = wall.axis === "x" ? [x0, x1, y0, y1] : [y0, y1, x0, x1];
    return (Math.abs(lo - wall.line) < 1e-4 || Math.abs(hi - wall.line) < 1e-4) && Math.min(e, wall.e) - Math.max(s, wall.s) > 1e-3;
  });
  return (
    <section aria-label="Selected wall">
      <Sec label="Dimensions">
        <Kv k="Length" v={fmtFt(wall.e - wall.s)} big />
        <Kv k="Thickness" v={wall.outer ? "9 in" : "4½ in"} />
      </Sec>
      <Sec label="Between">
        <ul className={styles.openList}>
          {across.map((r) => (
            <li key={r.id}><button type="button" onClick={() => p.onSelect({ kind: "room", id: r.id })}>
              <span>{r.name ?? roomTypeLabel(r.type)}</span><span>{fmtFt(r.width_ft)} × {fmtFt(r.length_ft)}</span>
            </button></li>
          ))}
          {wall.outer && <li><button type="button" disabled><span>Outside</span><span /></button></li>}
        </ul>
        <p className={styles.note}>
          {rs ? `Drag it ${wall.axis === "x" ? "left or right" : "up or down"} (or use the arrow keys: 3 in a step, Shift for 1 ft). The rooms on both sides change size; columns never move.` : "This wall cannot be moved."}
        </p>
      </Sec>
    </section>
  );
}
