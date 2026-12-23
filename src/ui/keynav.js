// Keyboard browsing of the 3D shop in the fixed view (phase 21, brief §19).
//
// The entry point is a skip-style button, "Browse the shop by keyboard", reached with Tab right after the skip links (it shows when it has
// the focus, and the keycap legend names it). Pressing it moves the focus to a small card at the bottom of the screen:
//   ← →  the next / previous object, in reading order (left to right as seen from the door, area by area)
//   ↑ ↓  the next / previous area (counter, project crates, About shelf, apps rack, around the counter, posters)
//   Home / End  the first / last object
//   Enter / Space  what a click on it does (pull out the record, talk to the shopkeeper, open the panel...)
//   Esc  leave (the view comes back home, the focus goes back to the button)
// The focused object gets its hover reaction and a ring drawn in the scene, the camera turns to it (at once with reduced motion) and a
// polite live region says its name, what Enter does and where it is in the list. Tab leaves the card like any other control: nothing
// is trapped. A panel opened with Enter gives the focus back to the card when it closes (each panel returns the focus to its opener),
// and browsing goes on from the same object.
//
// The scene side is interaction.js `keyNav` (announced on window as "sidea:keynav"); keynav-core.js orders the objects.
import { $ } from "./dom.js";
import { t } from "../core/i18n.js";
import { keynavStep, moveCursor } from "../scene/keynav-core.js";
import { installFocusLanding } from "./focus-landing.js";

export function createKeynav({ describe, getNav = () => "fixed", isVisible = () => true }) {
  const start = $("#keynav-start");
  const card = $("#keynav");
  const where = $("#keynav-group");
  const name = $("#keynav-name");
  const help = $("#keynav-help");
  const live = $("#keynav-live");
  if (!start || !card) return { refresh() {}, setVisible() {}, isBrowsing: () => false, state: () => null };

  let scene = null;               // interaction.js keyNav (null until the shop is built, and after it is torn down)
  let groups = [];
  let cursor = { g: -1, i: -1 };
  let browsing = false;           // the card is up (it may have lent the focus to a panel opened with Enter)
  let away = false;               // ... and has: a panel / the record in hand / the chat has the focus
  let shown = false;

  // phase 22: a close that leaves the focus on <body> lands it on this card (borrowed by a panel) or on the shop
  installFocusLanding({ inShop: () => shown, keynavAway: () => browsing && away, keynavCard: card });

  window.addEventListener("sidea:keynav", (e) => { scene = e.detail || null; if (!scene && browsing) leave({ focus: false }); syncStart(); });

  const usable = () => !!scene && shown && getNav() !== "walk";
  function syncStart() { start.hidden = !usable(); }

  const currentItem = () => (cursor.g >= 0 && groups[cursor.g] ? groups[cursor.g].items[cursor.i] : null);
  const total = () => groups.reduce((n, g) => n + g.items.length, 0);
  const indexOf = () => groups.slice(0, cursor.g).reduce((n, g) => n + g.items.length, 0) + cursor.i + 1;

  function render({ announce = true } = {}) {
    const item = currentItem();
    help.textContent = t("keynav.help");
    if (!item) { where.textContent = ""; name.textContent = t("keynav.empty"); if (announce) say(t("keynav.empty")); return; }
    // (the hidden cat's hover card is a bare "…" for the mouse: read out, it gets words)
    const [title, action] = item.kind === "secret" ? [t("keynav.secret"), t("keynav.secretAction")] : describe({ ...item, keyboard: true });
    const group = t(`keynav.group.${groups[cursor.g].group}`);
    const pos = t("keynav.pos", { n: indexOf(), total: total() });
    where.textContent = `${group} · ${pos}`;
    const does = t("keynav.does", { action });
    const span = document.createElement("span"); span.textContent = does;
    name.replaceChildren(document.createTextNode(title || "…"), span);
    if (announce) say(`${title || ""}. ${does}. ${group}, ${pos}.`);
  }
  // (cleared first: the same name announced twice in a row is still read out)
  function say(text) { live.textContent = ""; requestAnimationFrame(() => { live.textContent = text; }); }

  function focusCurrent() {
    const item = currentItem();
    if (item && scene?.available()) scene.focus(item.kind, item.id);
  }

  function enter() {
    if (!usable() || !scene.available()) return;
    groups = scene.list();
    // starting again after leaving: back on the object it left from, if it is still there
    const last = cursor.g >= 0 ? currentItem() : null;
    cursor = { g: -1, i: -1 };
    if (last) groups.some((g, gi) => g.items.some((it, ii) => (it.kind === last.kind && it.id === last.id ? ((cursor = { g: gi, i: ii }), true) : false)));
    if (cursor.g < 0) cursor = moveCursor(groups, cursor, "first");
    browsing = true; away = false;
    card.hidden = false; card.classList.remove("is-away");
    card.focus({ preventScroll: true });
    focusCurrent();
    render();
  }

  function leave({ focus = true, recenter = true } = {}) {
    if (!browsing) return;
    browsing = false; away = false;
    card.classList.remove("is-away");
    scene?.clear({ recenter });
    const had = card.contains(document.activeElement);
    card.hidden = true;
    if (focus && had && !start.hidden) start.focus({ preventScroll: true });
    say(t("keynav.left"));
  }

  start.addEventListener("click", enter);

  card.addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const step = keynavStep(event.key);
    if (!step) return;
    // these keys are the card's: the fixed view's own arrow keys (look.js) and Esc's menu (app.js) must not also act on them
    event.preventDefault(); event.stopPropagation();
    if (step === "leave") { leave(); return; }
    if (!scene?.available()) return;
    if (step === "activate") {
      if (event.repeat || !currentItem()) return;
      away = true; card.classList.add("is-away");
      scene.activate();
      // what only plays a sound or shows a toast (the turntable, a story, the cat) leaves the focus here: the card comes back at once
      setTimeout(() => { if (browsing && away && scene?.available() && card.contains(document.activeElement)) { away = false; card.classList.remove("is-away"); focusCurrent(); render({ announce: false }); } }, 450);
      return;
    }
    cursor = moveCursor(groups, cursor, step);
    focusCurrent();
    render();
  });

  // the focus comes back to the card (a panel opened with Enter has closed): browsing goes on from the same object
  card.addEventListener("focusin", () => {
    if (!browsing || !away) return;
    away = false; card.classList.remove("is-away");
    focusCurrent();
    render({ announce: true });
  });
  // Tab (or a click elsewhere) leaves the card: browsing ends where it is, the view stays (no trap, no jump). A panel opened with Enter
  // takes the focus on purpose: the card waits for it, out of sight.
  card.addEventListener("focusout", (event) => {
    if (!browsing || away) return;
    const next = event.relatedTarget;
    if (next && card.contains(next)) return;
    leave({ focus: false, recenter: false });
  });

  return {
    setVisible(v) { shown = !!v; if (!shown && browsing) leave({ focus: false, recenter: false }); syncStart(); },
    setNav() { if (getNav() === "walk" && browsing) leave({ focus: false, recenter: false }); syncStart(); },
    refresh() { if (browsing) render({ announce: false }); },
    isBrowsing: () => browsing,
    // tests / a11y scenarios
    state: () => ({ browsing, away, start: !start.hidden, item: currentItem(), group: groups[cursor.g]?.group || null, index: browsing ? indexOf() : 0, total: total(), live: live.textContent, focused: scene?.current() || null })
  };
}
