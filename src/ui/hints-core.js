// Phase 12: the first-visit tips, as a pure state machine (no DOM; tested in tests/hints.test.mjs). hud.js shows them.
// A short sequence of hints the first time someone is in the shop: move -> look -> pull a record from a crate -> talk to someone. Each
// hint advances when the visitor does it (in any order: a step already done is skipped), the whole sequence can be skipped, and the
// progress is remembered (localStorage, through hud.js). The steps and the wording follow the way the visitor gets around:
//   "walk"  (desktop walking: keys, mouse, E), "fixed" (desktop fixed view: mouse, click), "touch" (fixed view on a touch screen: drag, tap).
// There is nothing to walk in the fixed views, so they skip "move".
export const HINT_STEPS = ["move", "look", "crate", "talk"];
export const HINT_MODES = ["walk", "fixed", "touch"];
export const HINT_STORE_KEY = "hints";

export function stepsFor(mode) { return mode === "walk" ? HINT_STEPS.slice() : HINT_STEPS.filter((s) => s !== "move"); }

export function createHintState(saved = null) {
  const st = { done: new Set(), skipped: false };
  if (saved && typeof saved === "object") {
    if (Array.isArray(saved.done)) for (const s of saved.done) if (HINT_STEPS.includes(s)) st.done.add(s);
    st.skipped = saved.skipped === true;
  }
  return st;
}

/** The parsed localStorage value (a JSON string), or null if absent or broken. */
export function parseHints(text) {
  if (typeof text !== "string" || !text) return null;
  try { const v = JSON.parse(text); return v && typeof v === "object" ? v : null; } catch { return null; }
}
export function serializeHints(st) { return JSON.stringify({ done: HINT_STEPS.filter((s) => st.done.has(s)), skipped: !!st.skipped }); }

/** The hint to show now in this mode, or null (all done, or skipped). */
export function currentHint(st, mode) {
  if (st.skipped) return null;
  for (const s of stepsFor(mode)) if (!st.done.has(s)) return s;
  return null;
}

/** { index (1-based), total } of the current hint in this mode's sequence, or null. */
export function hintProgress(st, mode) {
  const cur = currentHint(st, mode);
  if (!cur) return null;
  const steps = stepsFor(mode);
  return { index: steps.indexOf(cur) + 1, total: steps.length };
}

/** The visitor did `action` (one of HINT_STEPS). Returns true when it changed the state (something to save / re-render). */
export function completeHint(st, action) {
  if (!HINT_STEPS.includes(action) || st.done.has(action)) return false;
  st.done.add(action);
  return true;
}

export function skipHints(st) {
  if (st.skipped) return false;
  st.skipped = true;
  return true;
}

/** Every step of this mode is done (the "you're all set" moment), and the sequence was not skipped. */
export function hintsFinished(st, mode) { return !st.skipped && stepsFor(mode).every((s) => st.done.has(s)); }

/** The i18n key of a step's text in a mode: hint.<step>.<walk|fixed|touch> */
export function hintKey(step, mode) { return `hint.${step}.${HINT_MODES.includes(mode) ? mode : "fixed"}`; }
