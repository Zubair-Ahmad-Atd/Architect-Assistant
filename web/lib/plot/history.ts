// Undo and redo for the plot editor. Keeps the last 50 steps.

export const HISTORY_LIMIT = 50;

export type History<T> = { past: T[]; present: T; future: T[] };

export const start = <T>(present: T): History<T> => ({ past: [], present, future: [] });

/** A new step. Clears redo. Drops the oldest step past the limit. */
export function push<T>(h: History<T>, next: T, limit = HISTORY_LIMIT): History<T> {
  if (Object.is(next, h.present)) return h;
  const past = [...h.past, h.present];
  return { past: past.length > limit ? past.slice(past.length - limit) : past, present: next, future: [] };
}

export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}
