// Redo for the plan editor. The server keeps the undo history (op "undo" steps back one edit) but
// has no redo, so the page remembers the edits it sent: undo moves the last one to a redo list,
// redo sends it again. A new edit clears the redo list, like every editor.

export type RedoState<E> = { done: E[]; undone: E[] };

export const emptyRedo = <E,>(): RedoState<E> => ({ done: [], undone: [] });

/** After a normal edit went through. */
export const afterEdit = <E,>(s: RedoState<E>, e: E): RedoState<E> => ({ done: [...s.done, e].slice(-100), undone: [] });

/** After the server undid one step. Edits from before this page was opened are not known, so
 *  there is nothing to redo for them. */
export function afterUndo<E>(s: RedoState<E>): RedoState<E> {
  if (!s.done.length) return s;
  return { done: s.done.slice(0, -1), undone: [...s.undone, s.done[s.done.length - 1]] };
}

/** The edit to send for redo, or null. */
export const nextRedo = <E,>(s: RedoState<E>): E | null => (s.undone.length ? s.undone[s.undone.length - 1] : null);

/** After that redo went through. */
export const afterRedo = <E,>(s: RedoState<E>): RedoState<E> =>
  (s.undone.length ? { done: [...s.done, s.undone[s.undone.length - 1]], undone: s.undone.slice(0, -1) } : s);
