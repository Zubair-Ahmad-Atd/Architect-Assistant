"use client";
// 21 Dec canvas editor: the floating pieces around the plan canvas (pills, pop-ups, dock menus,
// AI panel). PlansStep owns the state; these only draw it and report clicks.

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { FLOOR_LABEL, ROOM_LABEL, type PlanRoom, type RoomType } from "@/lib/phase5/plan";
import { fmtFt } from "@/lib/phase9/drawing";
import type { Layers } from "./PlanEditor";
import styles from "./editor.module.css";

export type Popover = null | "floors" | "settings" | "help" | "rooms" | "objects";

// ------------------------------------------------------------------ icons (own line paths, 24 px box)
export const I = {
  undo: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  redo: "m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  select: "M5.5 4.5 18 11l-5.6 1.6L10 18.5z",
  pan: "M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5",
  door: "M4 20.5h16M6.5 20.5V4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M14.5 12.5h.01",
  window: "M5 4h14v16H5zM12 4v16M5 12h14",
  rooms: "M4 4h16v16H4zM4 11h7M11 4v16M11 14h9",
  objects: "M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3.5 11.5a1.5 1.5 0 0 1 3 0V14h11v-2.5a1.5 1.5 0 0 1 3 0V18h-17zM6 18v2M18 18v2",
  caret: "m6 9 6 6 6-6",
  check: "m5 12.5 4.5 4.5L19 7.5",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.2a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6v.6M12 17h.01",
  back: "M19 12H5M11 6l-6 6 6 6",
  chevR: "m9 6 6 6-6 6",
  chevL: "m15 6-6 6 6 6",
  close: "M6 6l12 12M18 6 6 18",
  send: "M5 12h13M13 6l6 6-6 6",
  sparkle: "M12 3.5l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8zM18.5 16l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z",
  stair: "M4 20h4v-4h4v-4h4V8h4V4",
};

export function Ico({ d, size = 18, w = 1.6, className }: { d: string; size?: number; w?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}><path d={d} /></svg>
  );
}

const Gear = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
);

/** Close a pop-up on Escape or a press outside it. */
export function useDismiss(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) closeRef.current(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); } };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("pointerdown", down, true); window.removeEventListener("keydown", key, true); };
  }, [open, ref]);
}

type PopProps = { open: boolean; onOpen: (open: boolean) => void };

/** A trigger and its pop-up; one open at a time is handled by the parent. */
function PopWrap({ open, onOpen, children }: PopProps & { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, ref, () => onOpen(false));
  return <div className={styles.popWrap} ref={ref}>{children}</div>;
}

export function IconBtn({ label, d, onClick, disabled }: { label: string; d: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className={styles.pillBtn} onClick={onClick} disabled={disabled} title={label} aria-label={label}>
      <Ico d={d} size={17} />
    </button>
  );
}

export function ToolBtn({ on, label, keyHint, d, onClick }: { on: boolean; label: string; keyHint: string; d: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={label} title={`${label} (${keyHint})`}
      className={`${styles.toolBtn} ${on ? styles.toolOn : ""}`} onClick={onClick}>
      <Ico d={d} />
      {on && <span>{label}</span>}
    </button>
  );
}

// ------------------------------------------------------------------ floor picker (top centre)
export function FloorMenu({ open, onOpen, levels, level, onLevel, onAddFloor }: PopProps & {
  levels: number[]; level: number; onLevel: (l: number) => void; onAddFloor: () => void;
}) {
  return (
    <PopWrap open={open} onOpen={onOpen}>
      <button type="button" className={`${styles.menuPill} ${open ? styles.menuPillOn : ""}`} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Floor: ${FLOOR_LABEL(level)} floor`} title="Pick a floor" onClick={() => onOpen(!open)}>
        <Ico d={I.stair} size={16} />
        {FLOOR_LABEL(level)} floor
        <Ico d={I.caret} size={14} className={styles.caret} />
      </button>
      {open && (
        <div className={`${styles.pop} ${styles.popDownCenter}`} role="menu" aria-label="Floors">
          {levels.map((lv) => (
            <button key={lv} type="button" role="menuitemradio" aria-checked={lv === level} className={styles.menuItem}
              onClick={() => { onLevel(lv); onOpen(false); }}>
              <span className={styles.check}>{lv === level ? <Ico d={I.check} size={16} /> : null}</span>
              <span className={styles.grow}>{FLOOR_LABEL(lv)} floor</span>
            </button>
          ))}
          <div className={styles.menuSep} />
          <button type="button" role="menuitem" className={styles.menuItem} onClick={() => { onAddFloor(); onOpen(false); }}>
            <span className={styles.check}><Ico d={I.plus} size={16} /></span>
            <span className={styles.grow}>Add or remove floors</span>
          </button>
          <p className={styles.menuNote}>Floors come from Floors and uses. Change them there, then make the plan again on Generate.</p>
        </div>
      )}
    </PopWrap>
  );
}

// ------------------------------------------------------------------ settings (gear, top right)
const SHOW: [keyof Layers, string][] = [
  ["labels", "Room names and sizes"], ["furniture", "Furniture"], ["dims", "Dimension lines"],
  ["grid", "Column grid"], ["tags", "Door and window tags"], ["paper", "Background grid"],
];

export function SettingsMenu({ open, onOpen, layers, onLayers, onReset, busy }: PopProps & {
  layers: Layers; onLayers: (l: Layers) => void; onReset: () => void; busy: boolean;
}) {
  return (
    <PopWrap open={open} onOpen={onOpen}>
      <button type="button" className={`${styles.round} ${open ? styles.roundOn : ""}`} aria-expanded={open} aria-label="View settings"
        title="View settings" onClick={() => onOpen(!open)}><Gear /></button>
      {open && (
        <div className={`${styles.pop} ${styles.popDownRight}`} role="dialog" aria-label="View settings" style={{ width: 270 }}>
          <div className={styles.popLabel}>Show on the plan</div>
          {SHOW.map(([k, label]) => (
            <label key={k} className={styles.toggleRow}>
              <span>{label}</span>
              <input type="checkbox" role="switch" className={styles.switch} checked={layers[k] !== false}
                onChange={(e) => onLayers({ ...layers, [k]: e.target.checked })} />
            </label>
          ))}
          <div className={styles.popLabel}>Measurements</div>
          <p className={styles.menuNote}>Feet and inches. Metres come with the next step of the editor.</p>
          <div className={styles.menuSep} />
          <button type="button" className={styles.menuItem} disabled={busy} onClick={() => { onOpen(false); onReset(); }}
            title="Work out every door and window again (your changes to doors and windows are forgotten)">
            <span className={styles.grow}>Reset doors and windows…</span>
          </button>
        </div>
      )}
    </PopWrap>
  );
}

// ------------------------------------------------------------------ help (bottom left)
export function HelpMenu({ open, onOpen }: PopProps) {
  return (
    <PopWrap open={open} onOpen={onOpen}>
      <button type="button" className={`${styles.round} ${open ? styles.roundOn : ""}`} aria-expanded={open} aria-label="Help and shortcuts"
        title="Help and shortcuts (?)" onClick={() => onOpen(!open)}><Ico d={I.help} /></button>
      {open && (
        <div className={`${styles.pop} ${styles.popUp}`} role="dialog" aria-label="Help and shortcuts" style={{ width: 320 }}>
          <div className={styles.popLabel}>Keyboard and mouse</div>
          <dl className={styles.keys}>
            <dt><kbd>V</kbd> <kbd>H</kbd></dt><dd>Select, Pan</dd>
            <dt><kbd>D</kbd> <kbd>W</kbd></dt><dd>Add a door, add a window</dd>
            <dt><kbd>Space</kbd> + drag</dt><dd>Pan (or the middle button)</dd>
            <dt>Wheel</dt><dd>Zoom to the mouse (pinch on a trackpad)</dd>
            <dt>Two fingers</dt><dd>Pan on a trackpad</dd>
            <dt><kbd>Shift</kbd> <kbd>1</kbd> or <kbd>F</kbd></dt><dd>Fit the plan</dd>
            <dt><kbd>+</kbd> <kbd>−</kbd></dt><dd>Zoom in, out</dd>
            <dt><kbd>Ctrl</kbd> <kbd>Z</kbd></dt><dd>Undo</dd>
            <dt><kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Z</kbd></dt><dd>Redo (or Ctrl Y)</dd>
            <dt><kbd>Delete</kbd></dt><dd>Delete the door or window</dd>
            <dt>Arrows</dt><dd>Move wall, door or window 3 in (Shift 1 ft)</dd>
            <dt><kbd>Esc</kbd></dt><dd>Close a menu, back to Select</dd>
          </dl>
          <p className={styles.menuNote}>Click inside a room to see its sizes. Drag a wall to move it; the rooms on both sides change and the city rules are checked again.</p>
        </div>
      )}
    </PopWrap>
  );
}

// ------------------------------------------------------------------ Rooms (dock)
const ROOM_GROUPS: [string, string[]][] = [
  ["Living and dining", ["drawing", "lounge", "living", "dining", "kitchen"]],
  ["Bedrooms and baths", ["bedroom", "bath_wc", "bath", "wc", "servant"]],
  ["Utility", ["passage", "stair", "laundry", "store", "prayer"]],
  ["Outdoor and parking", ["porch", "garage"]],
];
export const roomTypeLabel = (t: string) => ROOM_LABEL[t as RoomType] ?? t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export function RoomsMenu({ open, onOpen, rooms, selected, onPick, onAddRooms }: PopProps & {
  rooms: PlanRoom[]; selected: string | null; onPick: (id: string) => void; onAddRooms: () => void;
}) {
  const [q, setQ] = useState("");
  const shown = rooms.filter((r) => `${r.name ?? ""} ${roomTypeLabel(r.type)}`.toLowerCase().includes(q.trim().toLowerCase()));
  const known = new Set(ROOM_GROUPS.flatMap(([, t]) => t));
  const groups: [string, PlanRoom[]][] = [
    ...ROOM_GROUPS.map(([g, types]) => [g, shown.filter((r) => types.includes(r.type))] as [string, PlanRoom[]]),
    ["Other spaces", shown.filter((r) => !known.has(r.type))],
  ];
  return (
    <PopWrap open={open} onOpen={onOpen}>
      <button type="button" className={`${styles.dockBtn} ${open ? styles.dockBtnOn : ""}`} aria-haspopup="dialog" aria-expanded={open}
        title="Rooms on this floor" onClick={() => onOpen(!open)}>
        <Ico d={I.rooms} /><span>Rooms</span><Ico d={I.caret} size={14} className={styles.caret} />
      </button>
      {open && (
        <div className={`${styles.pop} ${styles.popUp} ${styles.library}`} role="dialog" aria-label="Rooms on this floor">
          <label className={styles.search}>
            <Ico d={I.search} size={16} />
            <input autoFocus placeholder="Search rooms…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search rooms" />
          </label>
          {groups.filter(([, list]) => list.length).map(([g, list]) => (
            <div key={g}>
              <div className={styles.popLabel}>{g}</div>
              <ul className={styles.tiles}>
                {list.map((r) => (
                  <li key={r.id}>
                    <button type="button" className={`${styles.tile} ${selected === r.id ? styles.tileOn : ""}`}
                      onClick={() => { onPick(r.id); onOpen(false); }}>
                      <span>{r.name ?? roomTypeLabel(r.type)}</span>
                      <small>{fmtFt(r.width_ft)} × {fmtFt(r.length_ft)}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {!shown.length && <p className={styles.menuNote}>No room matches “{q}”.</p>}
          <div className={styles.menuSep} />
          <p className={styles.menuNote}>
            Click a room to select it. To add or remove rooms, change{" "}
            <button type="button" className={styles.linkBtn} onClick={() => { onOpen(false); onAddRooms(); }}>Spaces on each floor</button>
            {" "}and make the plan again. Placing rooms by hand comes in the next step of the editor.
          </p>
        </div>
      )}
    </PopWrap>
  );
}

// ------------------------------------------------------------------ Objects (dock): doors and windows
export const DOOR_WIDTHS = [2.5, 3, 3.5, 4];
export const WINDOW_WIDTHS = [2, 3, 4, 5, 6];

export function ObjectsMenu({ open, onOpen, doorW, windowW, onDoor, onWindow }: PopProps & {
  doorW: number; windowW: number; onDoor: (w: number) => void; onWindow: (w: number) => void;
}) {
  return (
    <PopWrap open={open} onOpen={onOpen}>
      <button type="button" className={`${styles.dockBtn} ${open ? styles.dockBtnOn : ""}`} aria-haspopup="dialog" aria-expanded={open}
        title="Doors, windows and furniture" onClick={() => onOpen(!open)}>
        <Ico d={I.objects} /><span>Objects</span><Ico d={I.caret} size={14} className={styles.caret} />
      </button>
      {open && (
        <div className={`${styles.pop} ${styles.popUp} ${styles.library}`} role="dialog" aria-label="Objects" style={{ width: 420 }}>
          <div className={styles.objGrid}>
            <div>
              <div className={styles.popLabel}>Architectural</div>
              <div className={styles.objRow}><span><Ico d={I.door} size={16} />Door</span></div>
              <div className={styles.sizes} role="group" aria-label="Door width">
                {DOOR_WIDTHS.map((w) => (
                  <button key={w} type="button" className={`${styles.size} ${doorW === w ? styles.sizeOn : ""}`}
                    onClick={() => { onDoor(w); onOpen(false); }}>{fmtFt(w)}</button>
                ))}
              </div>
              <div className={styles.objRow}><span><Ico d={I.window} size={16} />Window</span></div>
              <div className={styles.sizes} role="group" aria-label="Window width">
                {WINDOW_WIDTHS.map((w) => (
                  <button key={w} type="button" className={`${styles.size} ${windowW === w ? styles.sizeOn : ""}`}
                    onClick={() => { onWindow(w); onOpen(false); }}>{fmtFt(w)}</button>
                ))}
              </div>
            </div>
            <div>
              <div className={styles.popLabel}>Furniture</div>
              {["Living and dining", "Bedrooms and baths", "Office and work", "Kitchen and utility"].map((c) => (
                <div key={c} className={styles.objRow}><span>{c}</span><span className={styles.soon}>Soon</span></div>
              ))}
            </div>
          </div>
          <div className={styles.menuSep} />
          <p className={styles.menuNote}>Pick a size, then click on a wall to place it. Windows go on outside walls. Furniture is drawn for each room by its use for now (switch it off in the gear menu).</p>
        </div>
      )}
    </PopWrap>
  );
}

// ------------------------------------------------------------------ AI panel (left)
const MAX_CHARS = 300;

export function ChatPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState("");
  return (
    <aside className={styles.chat} aria-label="AI helper" aria-hidden={!open} inert={!open}>
      <div className={styles.chatInner}>
        <div className={styles.chatHead}>
          <h3><Ico d={I.sparkle} size={17} /> Plan helper</h3>
          <button type="button" className={styles.back} aria-label="Close the AI helper" title="Close" onClick={onClose}><Ico d={I.chevL} /></button>
        </div>
        <div className={styles.chatBody}>
          <div className={`${styles.bubble} ${styles.bubbleAi}`}>
            Hi! Soon you can ask me to change this plan in your own words, for example
            “make the kitchen a bit bigger” or “add a window to bedroom 2”. Every change I make will go
            through the same city rules check, and you can undo it.
          </div>
          <div className={`${styles.bubble} ${styles.bubbleAi}`}>
            I am not connected yet. This panel is ready; the AI part comes in a later step of the editor.
          </div>
        </div>
        <div className={styles.chatFoot}>
          <div className={styles.chatBox}>
            <textarea rows={2} placeholder="Reply to Plan helper…" value={text} maxLength={MAX_CHARS}
              onChange={(e) => setText(e.target.value.slice(0, MAX_CHARS))} aria-label="Message" />
            <div className={styles.chatRow}>
              <span>{text.length} / {MAX_CHARS}</span>
              <button type="button" className={styles.send} disabled title="Not connected yet" aria-label="Send"><Ico d={I.send} size={16} /></button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
