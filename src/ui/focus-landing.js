// Phase 22 (the fuzzer's "focus lost to <body>"): when a panel closes and nothing takes the focus back (it was opened from the 3D view
// with the pointer, its opener has gone or is hidden, a click on a dialog's backdrop closed it...), the browser drops the focus on
// <body> and the next Tab starts again from the top of the page. Here the focus lands somewhere that makes sense instead:
//  - a panel still open (the focus was dropped inside it, e.g. a control that became disabled): its first control;
//  - the keyboard-browsing card, if a panel had borrowed the focus from it (browsing then goes on from the same object);
//  - else the shop's canvas (tabindex="-1": not a tab stop, but the next Tab moves on from the shop, and the shop's keys keep working).
// Checked two frames after a close (each panel's own focus return runs first) and never while the pointer is locked (walking), the 2D
// view is up or the shop is not on screen.
import { $ } from "./dom.js";

/** Where the focus should land, or null to leave it alone (pure: tests/fuzz.test.mjs). */
export function focusLanding({ inShop, bodyFocused, pointerLock, twoD, keynavAway, panelOpen = false }) {
  if (!inShop || !bodyFocused || pointerLock || twoD) return null;
  return panelOpen ? "panel" : keynavAway ? "keynav" : "canvas";
}

const PANELS = ["#info-dialog", "#assistant", "#site-header", "#liner-panel", "#record-dock", "#mode-2d", "#keynav"];
// the open panels, the one on top first
const OPEN_ORDER = ["#info-dialog", "#site-header", "#assistant", "#liner-panel", "#record-dock"];
const FOCUSABLE = "input:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])";
const isShown = (el) => !!el && !el.hidden && el.getClientRects().length > 0 && (el.tagName !== "DIALOG" || el.open);
function openPanelControl() {
  for (const s of OPEN_ORDER) {
    const el = $(s);
    if (!isShown(el)) continue;
    for (const c of el.querySelectorAll(FOCUSABLE)) if (isShown(c) && !c.closest("[hidden]")) return c;
  }
  return null;
}

export function installFocusLanding({ inShop, keynavAway, keynavCard }) {
  const canvas = $("#world");
  if (!canvas || installFocusLanding.done) return;
  installFocusLanding.done = true;
  let raf = 0;
  const check = () => {
    raf = 0;
    const a = document.activeElement;
    const twoD = !!$("#mode-2d") && !$("#mode-2d").hidden;
    const control = openPanelControl();
    const where = focusLanding({ inShop: inShop(), bodyFocused: !a || a === document.body, pointerLock: !!document.pointerLockElement, twoD, keynavAway: keynavAway(), panelOpen: !!control });
    if (where === "panel") control.focus({ preventScroll: true });
    else if (where === "keynav" && keynavCard) keynavCard.focus({ preventScroll: true });
    else if (where === "canvas" && !canvas.closest("[inert]")) canvas.focus({ preventScroll: true });
  };
  const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = requestAnimationFrame(check); }); };
  // a panel closing: its focused control loses the focus with nowhere to go, the native dialog closes, a panel is hidden with the focus
  // inside (a hidden element's focus is dropped without a focusout in some engines)
  document.addEventListener("focusout", (e) => { if (!e.relatedTarget && e.target instanceof Element && PANELS.some((s) => e.target.closest(s))) soon(); }, true);
  $("#info-dialog")?.addEventListener("close", soon);
  const watch = new MutationObserver(soon);
  for (const s of PANELS) { const el = $(s); if (el) watch.observe(el, { attributes: true, attributeFilter: ["hidden", "open"] }); }
}
