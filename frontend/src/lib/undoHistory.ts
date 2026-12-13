/**
 * The undo stack a text field keeps behind its context menu.
 *
 * A controlled React input loses the browser's native history the moment a
 * keystroke is intercepted, so the shared menu carries its own. The stack lives
 * here as a plain object rather than inside the hook: the rule that decides
 * whether a new value is an edit or an outside replacement is what broke once,
 * and it can be exercised without a React renderer.
 */

export interface HistoryState {
  stack: string[];
  index: number;
}

/** Longest history a field keeps, so a long session cannot grow it forever. */
export const HISTORY_LIMIT = 120;

export function createHistory(initial: string): HistoryState {
  return { stack: [initial], index: 0 };
}

/**
 * Records one edit, unless it repeats the value already current.
 *
 * Anything after the current index is dropped, which is what makes typing after
 * an Undo start a new branch instead of appending to the old one.
 */
export function recordEdit(history: HistoryState, next: string): void {
  const truncated = history.stack.slice(0, history.index + 1);
  if (truncated[truncated.length - 1] === next) return;
  truncated.push(next);
  if (truncated.length > HISTORY_LIMIT) truncated.shift();
  history.stack = truncated;
  history.index = truncated.length - 1;
}

/**
 * True when `value` cannot be the result of an edit made through this stack,
 * so the field was given a new value from outside (another word in the search
 * box, a settings reload) and the stack has to start again there.
 *
 * Focus is not the test: a field that was already focused, or one mounted with
 * autoFocus, never sees the focus change that a focus flag would need.
 */
export function isOutsideValue(history: HistoryState, value: string): boolean {
  return history.stack[history.index] !== value;
}
