// Discreet HUD: hover card that follows the pointer (or sits by the crosshair while walking), status chip, a fading keycap legend,
// touch buttons, and the walking crosshair + "click to look" prompt.
import { $, h, clockText } from "./dom.js";
import { t, L, getLanguage } from "../core/i18n.js";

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
      case "project": case "music": { const e = findEntity(info.kind, info.id); return [e ? L(e.title) : "", t("hover.project")]; }
      case "app": { const e = findEntity("app", info.id); return [e ? e.name : "", t("hover.app")]; }
      case "shopkeeper": return [t("chat.title"), t("hover.shopkeeper")];
      case "poster": return [t("poster.title"), t("hover.poster")];
      case "cv": return [t("cv.title"), t("hover.cv")];
      case "contact": return [t("contact.title"), t("hover.contact")];
      case "about": return [t("about.title"), t("hover.about")];
      case "turntable": return ["SIDE A · 33 RPM", t("hover.turntable")];
      case "secret": return ["…", t("hover.secret")];
      case "story": return [t(`story.${info.id}.title`), t("hover.story")];
      case "customer": return [t(info.id === "customer-b" ? "customer.b.name" : "customer.a.name"), t("hover.customer")];
      default: return ["", ""];
    }
  }

  function renderLabel() {
    if (!hoverInfo || !visible) { label.hidden = true; return; }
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
        : [[t("hud.kc.mouse"), t("hud.k.look")], [t("hud.kc.click"), t("hud.k.pick")], [t("hud.kc.scroll"), t("hud.k.zoom")], ["ESC", t("hud.k.menu")]];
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
    },
    onHover(info) { hoverInfo = info ? { ...info } : null; renderLabel(); renderCrosshair(); },
    // walking state from the world ({ enabled, active, locked, aim, blocked })
    setWalk(state) { walk = { ...walk, ...state }; renderCrosshair(); },
    refresh() {
      if (visible) { renderHint(); renderStatus(); renderLabel(); }
      if (promptShown) prompt.replaceChildren(h("kbd", { text: t("hud.kc.click") }), h("span", { text: t("walk.prompt") }));
    },
    // the keycap legend steps aside while a record is in hand (the dock shows the relevant keys)
    suppressHint(on) { hint.classList.toggle("is-suppressed", !!on); },
    showHint
  };
}
