// Bottom dock shown while a record or an application case is in hand (phase 14: the record viewer).
//  - actions follow the record's state (interaction.js / record-core.js): turn over (F), open / close (O), read the notes (D: opens the
//    sleeve if needed and moves the focus to the notes), put back (Esc / R); disabled while the record is still on its way
//  - the liner notes unfold beside the record as soon as the sleeve opens, and fold away when it closes (app.js renders them)
//  - the part of the screen the dock and the notes cover is handed to the scene (world.setPresentShift), so the record sits in the rest
//  - a polite status line says what happened (taken, verso, opened, put back) for screen readers
//  - the focus goes back where it was when the record is back in its bin
import { $, h, ico, srOnly } from "./dom.js";
import { t, L } from "../core/i18n.js";
import { PROFILE } from "../data/profile.js";

// a touch screen gets its own words (swipe / tap / pinch, notes below the record)
function coarse() { try { return !!globalThis.matchMedia?.("(pointer: coarse)").matches; } catch { return false; } }

// What the status line says when the held record changes (prev / info: the dock's held state before / after, or null): [i18n key, vars][].
// Phase 22 (fuzzer): `update(null)` with nothing in hand (leaving the shop empty-handed) used to read `prev.title` of null and throw,
// which stopped app.js leaveStore halfway (HUD hidden, the shop never closed).
export function dockAnnouncements(prev, info, title = "") {
  if (!prev && !info) return [];
  if (!prev) return [["dock.sr.taken", { title }]];
  if (!info) return [["dock.sr.back", { title: prev.title || "" }]];
  if (info.kind === "app") return [];
  const out = [];
  if (prev.side !== info.side && info.inHand) out.push([info.side === "back" ? "dock.sr.back-side" : "dock.sr.front-side"]);
  if (!prev.revealed && info.revealed) out.push(["dock.sr.open"]);
  if (prev.open && !info.open) out.push(["dock.sr.closed"]);
  return out;
}

export function createRecordDock({ world, findEntity, categories, onShowSheet, onHideSheet }) {
  const dock = $("#record-dock");
  const liner = $("#liner-panel");
  let held = null;
  let opener = null;           // the element that had the focus when the record was taken
  let sheetFor = null;         // "kind:id" of the notes on show
  let wantFocusNotes = false;
  dock.removeAttribute("aria-live");   // the status line below speaks; the whole dock re-rendering must not
  const status = h("p", { class: "visually-hidden", id: "dock-status", role: "status", "aria-live": "polite" });
  dock.append(status);

  const els = {
    eyebrow: $("#dock-eyebrow"), title: $("#dock-title"), hint: $("#dock-hint"),
    recordActions: $("#dock-record-actions"), appActions: $("#dock-app-actions"),
    flip: $("#dock-flip"), open: $("#dock-open"), details: $("#dock-details"), ret: $("#dock-return"),
    appOpen: $("#dock-app-open"), appRepo: $("#dock-app-repo"), appRet: $("#dock-app-return")
  };

  // button label + keycap hint (the keys are real shortcuts handled in app.js; keycaps are hidden on touch devices)
  function setBtn(btn, text, key) {
    btn.replaceChildren(h("span", { text }), key ? h("kbd", { text: key, "aria-hidden": "true" }) : null);
    if (key) btn.setAttribute("aria-keyshortcuts", key === "Esc" ? "Escape" : key);
  }

  // phase 16, phones: the notes unfold over the whole width and hide the dock, so the notes carry the dock's two ways out at their foot
  // (sticky): back to the record (the notes fold away and the dock returns, like the close button) and put it back in its bin
  const linerBack = h("button", { type: "button", class: "btn btn-primary liner-act liner-act-back" });
  const linerReturn = h("button", { type: "button", class: "btn liner-act" });
  const linerActions = h("div", { class: "liner-actions", id: "liner-actions", hidden: true }, linerBack, linerReturn);
  liner.append(linerActions);
  linerBack.addEventListener("click", () => api.sheetClosed());
  linerReturn.addEventListener("click", () => world.releaseHeld());
  function renderLinerActions() {
    linerActions.hidden = !held || held.kind === "app";
    linerBack.textContent = t("dock.backToRecord");
    linerReturn.textContent = t("dock.return");
    linerReturn.disabled = !!held && held.state === "return";
  }

  els.flip.addEventListener("click", () => world.flipRecord());
  els.open.addEventListener("click", () => world.toggleSleeve());
  els.details.addEventListener("click", () => read());
  els.ret.addEventListener("click", () => world.releaseHeld());
  els.appRet.addEventListener("click", () => world.releaseHeld());

  // D / "read the notes": open the sleeve if it is closed, then take the focus to the notes' title
  function read() {
    if (!held || held.kind === "app") return;
    if (!held.open) { wantFocusNotes = true; world.toggleSleeve(); return; }
    focusNotes();
  }
  function focusNotes() {
    wantFocusNotes = false;
    const title = $("#liner-title");
    if (!title || liner.hidden) return;
    title.setAttribute("tabindex", "-1");
    title.focus({ preventScroll: false });
  }

  const busy = (s) => s === "pull" || s === "fly" || s === "return" || s === "bin";
  function hintFor(info) {
    if (info.state === "return") return t("dock.hint.return");
    if (!info.inHand) return t("dock.hint.taking");
    const touch = coarse();
    if (info.state === "open") return t(touch ? "dock.hint.openTouch" : "dock.hint.open");
    if (info.side === "back") return t(touch ? "dock.hint.backTouch" : "dock.hint.back");
    return t(touch ? "dock.hint.frontTouch" : "dock.hint.front");
  }

  function render() {
    renderLinerActions();
    if (!held) { dock.hidden = true; return; }
    const entity = findEntity(held.kind, held.id);
    dock.hidden = false;
    if (held.kind === "app") {
      els.recordActions.hidden = true; els.appActions.hidden = false;
      // brief §8: "SOPP AGENTS" leads to the real hub of the rack (external site)
      const hub = PROFILE.applicationsHub
        ? h("a", { class: "dock-hub", href: PROFILE.applicationsHub, target: "_blank", rel: "noopener noreferrer", title: t("apps.hub") }, "SOPP AGENTS", srOnly(t("apps.hub") + " " + t("a11y.newTab")))
        : "SOPP AGENTS";
      els.eyebrow.replaceChildren(hub, entity ? " · " + L(entity.category).toUpperCase() : "");
      els.title.textContent = entity ? entity.name : "";
      els.hint.textContent = entity ? L(entity.description) : "";
      if (entity) {
        els.appOpen.href = entity.url; els.appOpen.replaceChildren(h("span", { text: t("dock.openApp") }), srOnly(t("a11y.newTab")), ico("ext"));
        els.appRepo.href = entity.repository; els.appRepo.replaceChildren(h("span", { text: t("dock.repo") }), srOnly(t("a11y.newTab")), ico("ext"));
      }
      setBtn(els.appRet, t("dock.returnApp"), "Esc");
      els.appRet.disabled = held.state === "return";
    } else {
      els.recordActions.hidden = false; els.appActions.hidden = true;
      const first = entity && entity.categories && entity.categories[0];
      const cat = categories.find((c) => c.id === first);
      els.eyebrow.textContent = held.kind === "music" ? "SIDE A · " + t("dock.music").toUpperCase() : "SIDE A · " + (cat ? L(cat).toUpperCase() : "");
      els.title.textContent = entity ? L(entity.title) : "";
      els.hint.textContent = hintFor(held);
      setBtn(els.flip, held.flipped ? t("dock.unflip") : t("dock.flip"), "F");
      setBtn(els.open, held.open ? t("dock.close") : t("dock.open"), "O");
      setBtn(els.details, t("dock.details"), "D");
      setBtn(els.ret, t("dock.return"), "Esc");
      els.flip.setAttribute("aria-pressed", String(!!held.flipped));
      els.open.setAttribute("aria-expanded", String(!!held.open));
      els.open.setAttribute("aria-controls", "liner-panel");
      const off = busy(held.state);
      els.flip.disabled = els.open.disabled = els.details.disabled = off;
      els.ret.disabled = held.state === "return";
    }
  }

  // the screen the interface covers, for the scene to place the record in the rest (offset* ignore the entrance transforms)
  function measure() {
    if (!held) return;
    const W = window.innerWidth, H = window.innerHeight;
    const insets = { left: 0, right: 0, top: 0, bottom: 0 };
    if (!dock.hidden && dock.offsetHeight) {
      const top = dock.offsetTop, left = dock.offsetLeft, right = left + dock.offsetWidth;
      // a dock along the bottom covers the bottom; a narrow one at a side (short landscape screens) covers that side
      if (dock.offsetWidth > W * .55) insets.bottom = Math.max(0, H - top);
      else if (left > W / 2) insets.right = Math.max(0, W - left); else insets.left = Math.max(0, right);
    }
    if (!liner.hidden && liner.offsetWidth) {
      if (liner.offsetWidth > W * .7) insets.bottom = Math.max(insets.bottom, H - liner.offsetTop);   // a bottom sheet (phones)
      else insets.right = Math.max(insets.right, W - liner.offsetLeft);
    }
    world.setPresentShift(insets);
  }
  let measureRaf = 0;
  const remeasure = () => { cancelAnimationFrame(measureRaf); measureRaf = requestAnimationFrame(measure); };
  window.addEventListener("resize", remeasure);

  function say(text) { if (text) { status.textContent = ""; requestAnimationFrame(() => { status.textContent = text; }); } }
  function announce(prev, info, entity) {
    for (const [key, vars] of dockAnnouncements(prev, info, entity ? L(entity.title || entity.name) : "")) say(t(key, vars));
  }

  function update(info) {
    const prev = held;
    const entity = info ? findEntity(info.kind, info.id) : prev ? findEntity(prev.kind, prev.id) : null;
    if (!prev && info) opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    held = info ? { ...info, title: entity ? L(entity.title || entity.name) : "" } : null;
    render();
    announce(prev, info, entity);
    if (!info) {
      if (sheetFor) { sheetFor = null; onHideSheet(); }
      world.setPresentShift({ left: 0, right: 0, top: 0, bottom: 0 });
      // back in its bin: the focus returns where it was (if the dock or the notes had it)
      const a = document.activeElement;
      if (opener && opener.isConnected && !opener.hidden && (!a || a === document.body || dock.contains(a) || liner.contains(a))) opener.focus({ preventScroll: true });
      opener = null;
      return;
    }
    // a record taken with the keyboard: the focus goes to its first action
    if (!prev && info.keyboard) requestAnimationFrame(() => { const b = info.kind === "app" ? els.appRet : els.flip; if (!b.disabled) b.focus({ preventScroll: true }); else (info.kind === "app" ? els.appRet : els.ret).focus({ preventScroll: true }); });
    // once it is in hand, the focus we parked on "put back" (the other buttons wait while it travels) moves on to "flip"
    const parked = document.activeElement === els.ret && prev && !prev.inHand;
    if (prev && prev.state !== info.state && info.inHand && info.keyboard && info.kind !== "app" && document.activeElement && (document.activeElement.disabled || parked) && !els.flip.disabled) els.flip.focus({ preventScroll: true });
    // the notes unfold with the sleeve (from the moment it starts to open) and fold away when it closes or goes back
    const key = info.kind + ":" + info.id;
    if (info.kind !== "app" && info.open && sheetFor !== key) { sheetFor = key; onShowSheet(info, { unfold: true }); }
    else if ((!info.open || info.state === "return") && sheetFor) { sheetFor = null; onHideSheet({ keepFocus: true }); }
    if (wantFocusNotes && info.revealed) focusNotes();
    remeasure();
  }

  const api = {
    update, rerender: () => { render(); remeasure(); }, read, isHeld: () => !!held, getHeld: () => held,
    /** the notes were closed with their own button: close the sleeve too */
    sheetClosed() {
      if (held && held.open) world.toggleSleeve();
      // fold the notes away now: once sheetFor is cleared, update() would no longer hide them when the sleeve closes
      if (sheetFor) { sheetFor = null; onHideSheet({ keepFocus: true }); }
      remeasure();
    },
    remeasure
  };
  return api;
}
