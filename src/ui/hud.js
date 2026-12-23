// Discreet HUD: hover card that follows the pointer (or sits by the crosshair while walking), status chip, a fading keycap legend,
// touch buttons, and the walking crosshair + "click to look" prompt.
import { $, h, clockText } from "./dom.js";
import { t, L, getLanguage } from "../core/i18n.js";
import { getPref, setPref } from "../core/storage.js";
import { SOUND_EVENT } from "../audio/sound-bus.js";
import { createKeynav } from "./keynav.js";
import { HINT_STORE_KEY, createHintState, parseHints, serializeHints, currentHint, hintProgress, completeHint, skipHints, hintsFinished, hintKey } from "./hints-core.js";

// The movement keys as printed on the visitor's keyboard: the physical W A S D keys read Z Q S D on AZERTY. The Keyboard Map API
// says which (Chromium); elsewhere the interface language decides.
let layoutKeys = null;
try {
  navigator.keyboard?.getLayoutMap?.().then((map) => {
    const keys = ["KeyW", "KeyA", "KeyS", "KeyD"].map((code) => String(map.get(code) || "").toUpperCase());
    if (keys.every((k) => /^\S$/.test(k))) layoutKeys = keys;
  }).catch(() => {});
} catch { /* not supported */ }
export function moveKeys() { return layoutKeys || (getLanguage() === "fr" ? ["Z", "Q", "S", "D"] : ["W", "A", "S", "D"]); }

export function createHud({ world, findEntity, isTouch, getNav = () => "fixed" }) {
  const label = $("#hover-label");
  const hint = $("#hud-hint");
  const mobile = $("#mobile-controls");
  const status = $("#hud-status");
  const frame = $("#hud-frame");
  const statusText = $("#hud-status-text");
  const clock = $("#hud-clock");
  const crosshair = $("#crosshair");
  const prompt = $("#walk-prompt");
  let walk = { enabled: false, active: false, locked: false, aim: "center", blocked: false };
  let promptTimer = 0;
  let promptShown = false;
  let hoverInfo = null;
  let hintTimer = 0;
  let clockTimer = 0;
  let visible = false;

  function describe(info) {
    switch (info.kind) {
      case "project": case "music": { const e = findEntity(info.kind, info.id); return [e ? L(e.title) : "", t(info.touch ? "hover.tapAgain" : "hover.project")]; }
      case "app": { const e = findEntity("app", info.id); return [e ? e.name : "", t("hover.app")]; }
      case "shopkeeper": return [t("chat.title"), t("hover.shopkeeper")];
      case "poster": return [t("poster.title"), t("hover.poster")];
      case "cv": return [t("cv.title"), t("hover.cv")];
      case "contact": return [t("contact.title"), t("hover.contact")];
      case "about": return [t("about.title"), t("hover.about")];
      case "turntable": return ["SIDE A · 33 RPM", t("hover.turntable")];
      case "secret": return ["…", t("hover.secret")];
      case "story": return [t(`story.${info.id}.title`), t("hover.story")];
      case "customer": return [t(info.id === "customer-b" ? "customer.b.name" : info.id === "customer-w" ? "customer.w.name" : "customer.a.name"), t("hover.customer")];
      default: return ["", ""];
    }
  }

  // phase 21: keyboard browsing (keynav.js); its card names the focused object, so the floating label stays hidden then
  const keynav = createKeynav({ describe, getNav });

  function renderLabel() {
    if (!hoverInfo || !visible || hoverInfo.keyboard) { label.hidden = true; return; }
    const [title, action] = describe(hoverInfo);
    label.replaceChildren();
    const strong = document.createElement("strong"); strong.textContent = title;
    // walking (the crosshair aims): the key that does it, "E — Talk"
    const span = document.createElement("span"); span.textContent = hoverInfo.aim === "center" && !isTouch ? `E — ${action}` : action;
    label.append(strong, span);
    label.hidden = false;
    position(hoverInfo.x, hoverInfo.y);
  }
  function renderCrosshair() {
    const show = visible && walk.enabled && walk.active && !walk.blocked && walk.aim === "center";
    crosshair.hidden = !show;
    crosshair.classList.toggle("is-hot", show && !!hoverInfo && hoverInfo.aim === "center");
    // "click to look with the mouse": while walking without the pointer lock (on arrival, after Esc or a closed panel); fades after a while
    const wantPrompt = visible && walk.enabled && walk.active && !walk.blocked && !walk.locked;
    if (wantPrompt && !promptShown) {
      promptShown = true;
      prompt.replaceChildren(h("kbd", { text: t("hud.kc.click") }), h("span", { text: t("walk.prompt") }));
      prompt.hidden = false; prompt.classList.remove("is-faded");
      clearTimeout(promptTimer);
      promptTimer = setTimeout(() => prompt.classList.add("is-faded"), 7000);
    } else if (!wantPrompt && promptShown) {
      promptShown = false; prompt.hidden = true; clearTimeout(promptTimer);
    }
  }
  function position(x, y) {
    const w = label.offsetWidth || 180, hgt = label.offsetHeight || 50;
    const px = Math.min(x, window.innerWidth - w - 36), py = Math.min(y, window.innerHeight - hgt - 40);
    label.style.left = Math.max(8, px) + "px"; label.style.top = Math.max(8, py) + "px";
  }

  window.addEventListener("pointermove", (e) => { if (hoverInfo && hoverInfo.aim !== "center" && e.pointerType === "mouse" && !document.pointerLockElement) { hoverInfo.x = e.clientX; hoverInfo.y = e.clientY; position(e.clientX, e.clientY); } }, { passive: true });

  // keycap legend: [KEY] action, in the visitor's language
  function renderHint() {
    const items = isTouch
      ? [[t("hud.kc.drag"), t("hud.k.look")], [t("hud.kc.pinch"), t("hud.k.zoom")], [t("hud.kc.tap"), t("hud.k.pick")]]
      : getNav() === "walk"
        ? [[moveKeys(), t("hud.k.move")], [t("hud.kc.mouse"), t("hud.k.look")], ["E", t("hud.k.interact")], [t("hud.kc.shift"), t("hud.k.run")], ["ESC", t("hud.k.menu")]]
        : [[t("hud.kc.mouse"), t("hud.k.look")], [t("hud.kc.click"), t("hud.k.pick")], [t("hud.kc.scroll"), t("hud.k.zoom")], [t("hud.kc.tab"), t("hud.k.browse")], ["ESC", t("hud.k.menu")]];
    // one keycap per key (Z Q S D are four caps)
    hint.replaceChildren(...items.map(([key, text]) => h("span", { class: "hint-item" },
      Array.isArray(key) ? h("span", { class: "kbd-group" }, key.map((k) => h("kbd", { text: k }))) : h("kbd", { text: key }), text)));
  }
  function showHint() {
    renderHint();
    hint.hidden = false; hint.classList.remove("is-faded");
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.add("is-faded"), 9000);
  }

  function renderStatus() {
    statusText.textContent = "SIDE A · " + t("intro.open");
    clock.textContent = clockText();
  }

  // Phase 10: what the customers say in their paper speech bubbles (people.js dispatches "sidea:talk"), mirrored for screen readers in a
  // polite live region (created here: the scene never touches the page).
  const talkLive = h("div", { id: "talk-live", class: "visually-hidden", role: "status", "aria-live": "polite", "aria-atomic": "true" });
  document.body.append(talkLive);
  window.addEventListener("sidea:talk", (e) => {
    const { speaker = "", text = "", lang = "fr" } = e.detail || {};
    talkLive.textContent = text ? (speaker ? `${speaker}${lang === "fr" ? "\u00a0:" : ":"} ${text}` : text) : "";
  });

  // ---- Phase 12: first-visit tips (hints-core.js): move -> look -> pull a record from a crate -> talk to someone. A small card at the
  // top of the screen, never blocking: each tip advances when the visitor does it, "Skip tips" ends them, the progress is remembered
  // (storage.js: localStorage behind try / catch). The text sits in a polite live region; the wording follows the way the visitor gets
  // around (walking keys / mouse and click / touch). Hidden while a panel, the chat or a record in hand has the visitor's attention.
  const tips = createHintState(parseHints(getPref(HINT_STORE_KEY)));
  const perfNotice = document.getElementById("perf-notice");
  const reduceMotion = (() => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } })();
  const tipText = h("span", { class: "hud-tip-text", "aria-live": "polite", "aria-atomic": "true" });
  const tipStep = h("span", { class: "hud-tip-step", "aria-hidden": "true" });
  const tipSkip = h("button", { type: "button", class: "link-btn hud-tip-skip" });
  const tipCard = h("div", { id: "hud-tips", class: "hint-item hud-tips", hidden: true }, tipStep, tipText, tipSkip);
  // (the page's stylesheet is not touched: the card borrows the keycap pills' look and is laid out here)
  Object.assign(tipCard.style, {
    position: "absolute", zIndex: "11", top: "calc(4rem + env(safe-area-inset-top, 0px))", left: "50%", transform: "translateX(-50%)",
    maxWidth: "min(540px, calc(100vw - 2rem))", width: "max-content", flexWrap: "wrap", justifyContent: "center", columnGap: ".7rem", rowGap: ".1rem",
    padding: ".35rem .5rem .35rem .8rem", borderRadius: "18px", textAlign: "center", transition: reduceMotion ? "none" : "opacity .45s", lineHeight: "1.35"
  });
  Object.assign(tipStep.style, { font: "700 .62rem/1 var(--f-mono, monospace)", letterSpacing: ".08em", textTransform: "uppercase", opacity: ".72" });
  // (a finger needs 44 px: phase 17 touch-target audit; a mouse keeps the slimmer card)
  const coarsePointer = (() => { try { return window.matchMedia("(pointer: coarse)").matches; } catch { return false; } })();
  Object.assign(tipSkip.style, { minHeight: coarsePointer ? "44px" : "32px", minWidth: coarsePointer ? "44px" : "", padding: "0 .45rem", fontSize: ".72rem" });
  document.body.append(tipCard);
  let tipsDone = null, tipsDoneTimer = 0, tipShown = null, lookAcc = 0, heldNow = false;
  const tipMode = () => (isTouch ? "touch" : getNav() === "walk" ? "walk" : "fixed");
  const saveTips = () => setPref(HINT_STORE_KEY, serializeHints(tips));
  function renderTips() {
    const mode = tipMode();
    const cur = currentHint(tips, mode);
    // (the performance notice uses the same spot: it goes first)
    const notice = perfNotice && !perfNotice.hidden && perfNotice.childElementCount > 0 && perfNotice.getClientRects().length > 0;
    const show = visible && !walk.blocked && !heldNow && !notice && (!!cur || !!tipsDone);
    tipCard.hidden = !show;
    if (!show) { tipShown = null; return; }
    const key = cur ? hintKey(cur, mode) : "hint.done";
    tipSkip.hidden = !cur;
    tipSkip.textContent = t("hint.skip");
    tipSkip.setAttribute("aria-label", t("hint.skipAria"));
    const pr = cur ? hintProgress(tips, mode) : null;
    tipStep.textContent = pr ? `${t("hint.label")} · ${t("hint.progress", { n: pr.index, total: pr.total })}` : "";
    tipStep.hidden = !pr;
    const sig = key + getLanguage();
    if (sig === tipShown) return;   // the live region speaks only when the tip changes
    tipShown = sig;
    // the movement keys as keycaps inside the sentence ("{keys}")
    const [before, after = ""] = t(key, { keys: "\u0000" }).split("\u0000");
    tipText.replaceChildren(before, ...(key === "hint.move.walk" ? [h("span", { class: "kbd-group" }, moveKeys().map((k) => h("kbd", { text: k })))] : []), after);
  }
  function tipDid(action) {
    if (!completeHint(tips, action)) return;
    saveTips();
    if (hintsFinished(tips, tipMode())) {
      tipsDone = true;
      clearTimeout(tipsDoneTimer);
      tipsDoneTimer = setTimeout(() => { tipsDone = null; renderTips(); }, 3800);
    }
    renderTips();
  }
  tipSkip.addEventListener("click", () => { if (skipHints(tips)) { saveTips(); tipsDone = null; renderTips(); } });
  // move: the first footsteps (walk.js -> the sound bus); look: the view turned by the mouse / a finger / the arrow keys
  window.addEventListener(SOUND_EVENT, (e) => { if (visible && /^step-/.test(e.detail?.name || "")) tipDid("move"); });
  window.addEventListener("mousemove", (e) => {
    if (!visible || isTouch || tips.done.has("look")) return;
    if (getNav() === "walk") { if (document.pointerLockElement) lookAcc += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0); }
    else lookAcc += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
    if (lookAcc > 260) tipDid("look");
  }, { passive: true });
  window.addEventListener("pointermove", (e) => {
    if (!visible || e.pointerType !== "touch" || tips.done.has("look")) return;
    lookAcc += Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
    if (lookAcc > 80) tipDid("look");
  }, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (!visible) return;
    if (getNav() === "walk" && /^Arrow(Left|Right)$/.test(e.code)) tipDid("look");
    // talk: E (or Enter) on the shopkeeper or a customer while walking
    if ((e.code === "KeyE" || e.code === "Enter") && hoverInfo && (hoverInfo.kind === "shopkeeper" || hoverInfo.kind === "customer")) tipDid("talk");
  });
  // talk: a customer's speech bubble, or the chat with the shopkeeper opening
  window.addEventListener("sidea:talk", (e) => { if (e.detail?.text) tipDid("talk"); });
  if (perfNotice && typeof MutationObserver === "function") new MutationObserver(() => renderTips()).observe(perfNotice, { childList: true, attributes: true, attributeFilter: ["hidden", "class"] });
  const chat = document.getElementById("assistant");
  if (chat && typeof MutationObserver === "function") new MutationObserver(() => { if (!chat.hidden) tipDid("talk"); }).observe(chat, { attributes: true, attributeFilter: ["hidden"] });

  $("#mc-recenter").addEventListener("click", () => world.recenter());
  $("#mc-zoom-in").addEventListener("click", () => world.zoomBy(-6));
  $("#mc-zoom-out").addEventListener("click", () => world.zoomBy(6));

  return {
    setVisible(v) {
      visible = !!v;
      $("#menu-button").hidden = !visible;
      mobile.hidden = !visible || !isTouch;
      status.hidden = !visible;
      frame.hidden = !visible;
      clearInterval(clockTimer);
      if (visible) { renderStatus(); clockTimer = setInterval(renderStatus, 15000); showHint(); }
      else { hint.hidden = true; label.hidden = true; }
      renderCrosshair();
      renderTips();
      keynav.setVisible(visible);
    },
    onHover(info) { hoverInfo = info ? { ...info } : null; renderLabel(); renderCrosshair(); },
    // walking state from the world ({ enabled, active, locked, aim, blocked })
    setWalk(state) { walk = { ...walk, ...state }; renderCrosshair(); renderTips(); keynav.setNav(); },
    refresh() {
      if (visible) { renderHint(); renderStatus(); renderLabel(); }
      keynav.setNav(); keynav.refresh();
      tipShown = null; renderTips();
      if (promptShown) prompt.replaceChildren(h("kbd", { text: t("hud.kc.click") }), h("span", { text: t("walk.prompt") }));
    },
    // the keycap legend steps aside while a record is in hand (the dock shows the relevant keys)
    // phase 12: a record in hand also completes the "pull a record from a crate" tip
    suppressHint(on) { hint.classList.toggle("is-suppressed", !!on); heldNow = !!on; if (on) tipDid("crate"); else renderTips(); },
    showHint,
    keynav: () => keynav.state(),
    // phase 12 (tests / the menu): the first-visit tips' state, and starting them again
    tips: () => ({ current: currentHint(tips, tipMode()), mode: tipMode(), done: [...tips.done], skipped: tips.skipped, shown: !tipCard.hidden, text: tipText.textContent }),
    resetTips() { tips.done.clear(); tips.skipped = false; tipsDone = null; saveTips(); tipShown = null; renderTips(); }
  };
}
