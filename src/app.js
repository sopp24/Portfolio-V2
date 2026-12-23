// Orchestrator: boots data, audio, world and UI, and wires events between them.
import { PROJECTS, CATEGORIES } from "./data/projects.js";
import { APPLICATIONS } from "./data/applications.js";
import { PROFILE } from "./data/profile.js";
import { t, L, getLanguage, setLanguage, onLanguage, detectLanguage, applyTranslations } from "./core/i18n.js";
import { isReturningVisitor, markVisited, getPref, setPref } from "./core/storage.js";
import { $, $$, isTouchDevice, trapFocus } from "./ui/dom.js";
import { toast } from "./ui/toast.js";
import { createIntro } from "./ui/intro.js";
import { createHud, moveKeys } from "./ui/hud.js";
import { createMenu } from "./ui/header.js";
import { createRecordDock } from "./ui/record-dock.js";
import { createAssistant } from "./ui/assistant.js";
import { createRadio } from "./ui/radio.js";
import { createDirectory } from "./ui/directory2d.js";
import { createPerfNotice } from "./ui/perf-notice.js";
import { renderProjectSheet, renderAbout, renderCv, renderContact, renderPoster } from "./ui/panels.js";
import { createAudioEngine } from "./audio/engine.js";
import { listenSounds } from "./audio/sound-bus.js";
import { createShopkeeperClient, readEndpointFromDocument } from "./ai/client.js";
import { MUSIC_PROJECTS } from "./data/music.js";

const params = new URLSearchParams(location.search);
const isTouch = isTouchDevice();
// Walking needs a mouse (fine pointer) and a keyboard; touch devices keep the fixed camera and look controls. The visitor can switch
// on desktop ("Se balader" / "Vue fixe" in the menu); walking is the default there.
const canWalk = !isTouch && !!window.matchMedia?.("(pointer: fine)").matches && !window.matchMedia?.("(pointer: coarse)").matches;
let navMode = canWalk && getPref("nav") !== "fixed" ? "walk" : "fixed";
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const data = { projects: PROJECTS, categories: CATEGORIES, applications: APPLICATIONS, profile: PROFILE };

function findEntity(kind, id) {
  if (kind === "project") return PROJECTS.find((p) => p.id === id) || null;
  if (kind === "music") return MUSIC_PROJECTS.find((p) => p.id === id) || null;
  if (kind === "app") return APPLICATIONS.find((a) => a.id === id) || null;
  return null;
}

function supportsWebGL2() {
  try { const c = document.createElement("canvas"); return !!c.getContext("webgl2"); } catch { return false; }
}

export async function boot() {
  setLanguage(detectLanguage(), { persist: false });
  applyTranslations();
  document.title = t("site.title");
  // The crawlable summary is visually hidden: keep its links out of the Tab order so keyboard focus never lands on something
  // invisible (screen readers still read and activate them; sighted keyboard users have the real links in the 2D collection).
  for (const link of $$("#seo-content a")) link.tabIndex = -1;

  const audio = createAudioEngine({ reducedMotion });
  const client = createShopkeeperClient({ endpoint: readEndpointFromDocument(), getLanguage });
  let world = null;
  let pendingEntry = null;   // phase 15: Enter pressed on the intro before the 3D shop was ready ({ sound, direct })
  let loading3d = false;     // phase 15: the 3D store is being built behind the intro (the 2D collection returns to it, no reload)
  let inStore = false;
  let contextLost = false; // set when WebGL reports a lost context: the 3D store can no longer be re-entered without a reload
  let presentTimer = 0;
  let panels = null;

  // ------------------------------------------------------------------ audio helpers
  const sfx = (name) => { try { audio.sfx(name); } catch { /* never blocks */ } };
  // phase 12: the scene's own sounds (footsteps, the door bell, the customers' record flips), gain / pan / pitch included
  listenSounds((name, opts) => audio.sfx(name, opts), { reducedMotion });
  const radio = createRadio({ audio, isTouch });
  async function ensureAudio({ music }) {
    if (!audio.getState().started) await audio.start({ music: !!music });
    else if (music) { await audio.music.enable(); audio.music.play(); }
    radio.setEnabled(audio.music.isEnabled());
  }
  audio.on("change", () => { if (world) world.setMusicPlaying(audio.music.isPlaying()); radio.setEnabled(audio.music.isEnabled()); });

  // ------------------------------------------------------------------ dialogs
  const info = $("#info-dialog");
  const infoContent = $("#info-content");
  function openInfo(node) {
    infoContent.replaceChildren(node);
    // the dialog is named after whichever heading the content provides (project sheets use #liner-title)
    const heading = infoContent.querySelector("h1[id], h2[id]");
    info.setAttribute("aria-labelledby", heading ? heading.id : "info-title");
    if (!info.open) info.showModal();
    info.scrollTop = 0;
  }
  $("#info-close").addEventListener("click", () => info.close());
  info.addEventListener("keydown", (e) => trapFocus(info, e));
  info.addEventListener("click", (e) => { if (e.target === info) info.close(); });

  const experience = $("#experience");
  const liner = $("#liner-panel");
  let linerRef = null;
  let sheetOpener = null;
  // phase 14: with a record in hand the notes unfold beside it when the sleeve opens (record-dock.js asks, `unfold`: staggered sections);
  // the dock hands the covered part of the screen to the scene itself
  function showSheet(held, { unfold = false } = {}) {
    const entity = findEntity(held.kind, held.id);
    if (!entity) return;
    if (liner.hidden) sheetOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    linerRef = { kind: held.kind, id: held.id };
    const index = held.kind === "project" ? PROJECTS.indexOf(entity) : 20 + MUSIC_PROJECTS.indexOf(entity);
    $("#liner-content").replaceChildren(renderProjectSheet(entity, CATEGORIES, { index, kind: held.kind }));
    liner.classList.toggle("is-unfolding", !!unfold && !reducedMotion);
    liner.hidden = false; liner.scrollTop = 0;
    experience.classList.add("has-sheet"); // lets the CSS move the record dock out from under the sheet
  }
  function hideSheet({ keepFocus = false } = {}) {
    const wasOpen = !liner.hidden;
    const hadFocus = liner.contains(document.activeElement);
    liner.hidden = true; linerRef = null; liner.classList.remove("is-unfolding");
    experience.classList.remove("has-sheet");
    if (wasOpen && (!keepFocus || hadFocus)) {
      const dockOpen = $("#dock-open");
      const back = keepFocus && dockOpen && !$("#record-dock").hidden ? dockOpen : sheetOpener;
      if (back && back.isConnected && !back.hidden) back.focus({ preventScroll: true });
    }
    sheetOpener = null;
  }
  $("#liner-close").addEventListener("click", () => { if (world && world.getHeld() && dock) dock.sheetClosed(); else hideSheet(); });

  const showAbout = () => openInfo(renderAbout(PROFILE, { onCv: showCv, onContact: showContact, onAsk: () => { info.close(); assistant && assistant.open(); } }));
  const showCv = () => openInfo(renderCv(PROFILE, { onAbout: showAbout, onAsk: () => { info.close(); assistant && assistant.open(); } }));
  const showContact = () => openInfo(renderContact(PROFILE));

  // ------------------------------------------------------------------ 2D directory
  const directory = createDirectory({
    data,
    onOpenProject: (project, index) => openInfo(wrapSheet(renderProjectSheet(project, CATEGORIES, { index }))),
    onAbout: showAbout, onCv: showCv, onContact: showContact,
    onBack: () => hideDirectory(),
    onEnter3d: () => { if (contextLost) location.reload(); else location.search = ""; },
    canEnter3d: () => (!!world || loading3d) && !contextLost,
    canRetry3d: () => supportsWebGL2(),
    onLanguage: (code) => changeLanguage(code)
  });
  function wrapSheet(node) {
    const body = document.createElement("div"); body.className = "dialog-body";
    body.append(node);
    return body;
  }
  // While the 2D collection covers the store, nothing underneath may take the keyboard focus (a held record's dock,
  // the liner sheet, the radio...): every other layer of #experience is made inert, and released when it closes.
  const KEEP_LIVE = new Set(["mode-2d", "info-dialog", "toast"]);
  function setUnderlayInert(on) {
    for (const el of experience.children) if (!KEEP_LIVE.has(el.id)) { if (on) el.setAttribute("inert", ""); else el.removeAttribute("inert"); }
  }
  // offerText: the notice explains a fallback (no WebGL, lost context, failed 3D) and also links to the text version
  function showDirectory(message = "", { offerText = false } = {}) {
    if (world) { world.setActive(false); world.setPaused(true); }
    menu && menu.hide(); assistant && assistant.close();
    perfNotice.dismiss();
    $("#intro").hidden = true; hud.setVisible(false);
    setUnderlayInert(true);
    directory.show({ message, offerText });
    $("#skip-link").hidden = true;
  }
  $("#skip-link").addEventListener("click", (e) => { e.preventDefault(); showDirectory(); });
  function hideDirectory() {
    const hadFocus = $("#mode-2d").contains(document.activeElement);
    directory.hide();
    setUnderlayInert(false);
    $("#skip-link").hidden = false;
    if (!world) { if (loading3d) intro.show({ returning: isReturningVisitor(), pending: true }); return; }   // (still loading: back to the intro)
    world.setPaused(false);
    if (inStore) {
      hud.setVisible(true); world.setActive(true);
      if (hadFocus) $("#menu-button").focus({ preventScroll: true }); // keyboard focus is not dropped on <body>
    } else intro.show({ returning: isReturningVisitor() });
  }

  // ------------------------------------------------------------------ performance floor (contract with src/scene/world.js)
  // world emits "perf-floor" ({ tier, ratio, frameMs }) at most once per session when even the lowest tier at its minimum
  // resolution stays under ~30 fps. Offer the lighter versions, never switch by ourselves.
  const perfNotice = createPerfNotice({ onTwoD: () => showDirectory() });
  function onPerfFloor(info = {}) {
    if (directory.isVisible()) return; // already on the lighter version
    if (perfNotice.show()) console.info("3D performance floor reached", info);
  }

  // ------------------------------------------------------------------ language
  function changeLanguage(code) {
    setLanguage(code);
  }
  for (const el of $$("[data-lang]")) { /* handled by intro / menu / directory */ void el; }

  // ------------------------------------------------------------------ UI pieces that need the world
  let menu = null, assistant = null, dock = null;
  const hud = createHud({ world: { recenter: () => world?.recenter(), zoomBy: (d) => world?.zoomBy(d) }, findEntity, isTouch, getNav: () => navMode });
  const intro = createIntro({
    onEnter: (opts) => enterStore(opts),
    onDirect: () => enterStore({ sound: false, direct: true }),
    onTwoD: () => showDirectory(),
    onLanguage: (code) => changeLanguage(code)
  });

  // ------------------------------------------------------------------ build the world
  if (params.get("mode") === "2d" || !supportsWebGL2()) {
    intro.hideLoading();
    showDirectory(supportsWebGL2() ? t("dir.reduced") : t("dir.noWebgl"), { offerText: !supportsWebGL2() });
    wireLanguage();
    return;
  }
  intro.showLoading();
  // phase 15: the intro is interactive at once, over the painted shopfront (the loading art becomes its backdrop) while the 3D shop is
  // built behind it; an Enter pressed before it is ready is queued (the buttons show the real progress) and goes on by itself
  intro.backdrop();
  intro.show({ returning: isReturningVisitor(), pending: true });
  wireLanguage();
  loading3d = true;
  try {
    const { createWorld } = await import("./scene/world.js");
    const language = getLanguage();
    world = await createWorld({
      canvas: $("#world"), projects: PROJECTS, categories: CATEGORIES, applications: APPLICATIONS, profile: PROFILE, language,
      onProgress: (p, key) => intro.progress(p, key)
    });
    if (getLanguage() !== language) world.setLanguage(getLanguage());   // (switched on the intro while the shop was being built)
    audio.setListenerSource(() => world.getListener());   // the shop's sound follows the visitor (the street through the door)
  } catch (error) {
    console.error("3D store failed to start", error);
    loading3d = false;
    intro.hideLoading();
    pendingEntry = null;
    showDirectory(t("loading.error"), { offerText: true });
    return;
  }

  // `?stats=1`: the real-hardware stats overlay (F3 or ` toggles it): loaded only when asked for (docs/PERFORMANCE.md)
  if (params.has("stats") && params.get("stats") !== "0") {
    import("./ui/stats.js").then(({ createStats }) => createStats({ world, gpu: world.gpuInfo?.() || "" })).catch((error) => console.warn("Stats overlay unavailable.", error));
  }

  dock = createRecordDock({ world, findEntity, categories: CATEGORIES, onShowSheet: showSheet, onHideSheet: hideSheet, sfx });
  assistant = createAssistant({
    world, client, findEntity, sfx,
    onAction: (action) => {
      if (action.type === "about") return showAbout();
      if (action.type === "cv") return showCv();
      if (action.type === "contact") return showContact();
      assistant.close();
      const kind = action.type === "app" ? "app" : "project";
      world.focus(kind, action.id);
      clearTimeout(presentTimer);
      presentTimer = setTimeout(() => { if (inStore && !world.getHeld() && !directory.isVisible() && !info.open && $("#site-header").hidden) world.presentProject(action.id); }, 1500);
    }
  });
  menu = createMenu({
    world, audio, radio, isTouch, ensureAudio, toast, onLanguage: changeLanguage,
    canWalk, getNav: () => navMode,
    onNav: (mode) => {
      if (!canWalk || mode === navMode) return;
      navMode = mode === "walk" ? "walk" : "fixed";
      setPref("nav", navMode);
      world.setNavigation(navMode);
      hud.refresh(); hud.showHint();
      toast(navMode === "walk" ? t("menu.navWalk", { keys: moveKeys().join("") }) : t("menu.navFixed"), { duration: 4800 });
    },
    onGo: (target) => {
      if (target === "shopkeeper") assistant.open();
      else if (target === "about") { world.lookAtRegion("about"); showAbout(); }
      else if (target === "cv") showCv();
      else if (target === "contact") showContact();
      else if (target === "directory") showDirectory();
      else if (target === "leave") leaveStore();
    }
  });

  world.setNavigation(navMode);
  world.on("walk", (state) => hud.setWalk(state));
  // Esc while walking first releases the pointer lock (the browser keeps that key press): open the menu as Esc does in the fixed view
  world.on("walk-escape", () => { if (inStore && !walkBlocking()) menu.show(); });
  // Walking pauses (and the pointer lock is released) while a record is in hand or a panel, dialog, chat, menu or the 2D collection is
  // open; closing it resumes. One observer on the layers' hidden / open state, instead of a call in every open / close path.
  const walkBlocking = () => !!(world.getHeld() || assistant.isOpen() || menu.isOpen() || info.open || !liner.hidden || directory.isVisible());
  const syncWalk = () => world.setWalkSuspended(walkBlocking());
  const layerObserver = new MutationObserver(syncWalk);
  for (const id of ["site-header", "assistant", "liner-panel", "info-dialog", "mode-2d", "record-dock"]) {
    const el = document.getElementById(id);
    if (el) layerObserver.observe(el, { attributes: true, attributeFilter: ["hidden", "open"] });
  }
  world.on("hover", (h) => hud.onHover(h));
  world.on("sound", (name) => sfx(name));
  world.on("held", (h) => { dock.update(h); hud.suppressHint(!!h); syncWalk(); });
  world.on("select", (sel) => handleSelect(sel));
  world.on("quality", (q) => { if (q.reason === "auto") toast(t("toast.quality", { tier: q.tier || "" })); });
  world.on("context-lost", () => { contextLost = true; toast(t("toast.contextLost")); showDirectory(t("toast.contextLost"), { offerText: true }); });
  world.on("perf-floor", (info) => onPerfFloor(info));
  world.on("cue", (name) => {
    if (name === "lights-on") sfx("lights-on");
    if (name === "neon-on") sfx("neon-on");
    if (name === "doors-open") sfx("door-open");
    if (name === "doors-close") sfx("door-close");
  });
  world.on("arrived", () => {
    showSkip(false);
    inStore = true;
    intro.hide();
    hud.setVisible(true);
    world.setActive(true);
    if (pendingDirect) { pendingDirect = false; world.lookAtRegion("gondola"); }
  });
  world.on("closed", () => { inStore = false; intro.show({ returning: true }); });

  function handleSelect(sel) {
    switch (sel.kind) {
      case "shopkeeper": assistant.open(); break;
      case "about": showAbout(); break;
      case "cv": sfx("page"); showCv(); break;
      case "contact": sfx("page"); showContact(); break;
      case "poster": sfx("paper"); openInfo(renderPoster({ title: sel.title || sel.id.toUpperCase(), project: sel.project || null }, { onProject: (id) => { info.close(); goToRecord(id); } })); break;
      case "story": {
        // the shopkeeper's objects: a short décor story, with the sound of the thing being handled (the till's bell and drawer, paper...)
        sfx({ register: "register", notebook: "page", photo: "paper", "winehouse-tape": "secret" }[sel.id] || "cat-tap");
        const text = `${t(`story.${sel.id}.title`)} — ${t(`story.${sel.id}.text`)}`;
        toast(text, { duration: Math.max(6000, text.length * 55) });
        break;
      }
      case "secret": sfx("cat-tap"); setTimeout(() => sfx("secret"), 250); toast(t("secret.cat"), { duration: 4800 }); break;
      case "turntable": toggleMusic(); break;
      default: break;
    }
  }
  // walk / turn to a project record and take it out (the poster dialogs' "see the real project", like the shopkeeper's pointers)
  function goToRecord(id) {
    world.focus("project", id);
    clearTimeout(presentTimer);
    presentTimer = setTimeout(() => { if (inStore && !world.getHeld() && !directory.isVisible() && !info.open && $("#site-header").hidden) world.presentProject(id); }, 1500);
  }
  async function toggleMusic() {
    if (!audio.music.isEnabled()) { await ensureAudio({ music: true }); radio.expand(); toast(t("secret.turntableOn")); sfx("needle-drop"); return; }
    const wasPlaying = audio.music.isPlaying(); // the player's state changes asynchronously: announce the action, not a guess
    if (!wasPlaying) sfx("needle-drop");        // the needle goes back on the record (brief §12.3: a record placed on a deck)
    audio.music.toggle();
    toast(wasPlaying ? t("secret.turntableOff") : t("secret.turntableOn"));
  }

  // ------------------------------------------------------------------ enter / leave
  // "Passer l'intro": shown during the opening sequence only (click, or Esc / Enter / Space while it plays)
  const skipBtn = $("#intro-skip");
  function showSkip(on) {
    if (!skipBtn) return;
    skipBtn.hidden = !on;
    if (on) requestAnimationFrame(() => skipBtn.focus({ preventScroll: true }));
  }
  function skipOpening() { if (world?.skipIntro?.()) { showSkip(false); sfx("click"); } }
  skipBtn?.addEventListener("click", skipOpening);
  let pendingDirect = false;
  async function enterStore({ sound, direct = false, queued = false }) {
    if (inStore || intro.getState() === "opening") return;
    // Audio starts only from this explicit click, and only if the visitor chose sound.
    if (!world) {
      // phase 15: the 3D shop is still being built: the visit waits for it (the click's audio starts now, inside the gesture)
      if (pendingEntry) return;
      pendingEntry = { sound, direct };
      if (sound) ensureAudio({ music: true }).catch(() => {});
      intro.queue();
      return;
    }
    const returning = isReturningVisitor();   // (read before markVisited: a return visit gets the shorter opening, brief §5.3)
    markVisited();
    if (sound && !queued) { ensureAudio({ music: true }).catch(() => {}); }
    intro.opening();
    pendingDirect = direct;
    world.openStore({ instant: direct || reducedMotion, brisk: returning });
    if (!direct && !reducedMotion) showSkip(true);
    if (sound) radio.expand();
    // the engine is the source of truth: "enter without sound" really disables SFX and ambience, not just the checkboxes
    audio.setSfxEnabled(!!sound); audio.setAmbienceEnabled(!!sound);
    $("#opt-sfx").checked = !!sound; $("#opt-ambience").checked = !!sound; $("#opt-music").checked = !!sound;
  }
  function leaveStore() {
    if (!inStore) return;
    hud.setVisible(false); hideSheet(); assistant.close(); dock.update(null);
    audio.stop(); radio.setEnabled(false);
    toast(t("toast.leaving"));
    world.closeStore();
  }

  // ------------------------------------------------------------------ keyboard
  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (!inStore && world?.isOpening?.() && !typing && (e.key === "Escape" || e.key === "Enter" || e.key === " ")) {
      if (e.target === skipBtn && e.key !== "Escape") return;   // the button's own activation handles Enter / Space
      e.preventDefault(); skipOpening(); return;
    }
    if (e.key === "Escape") {
      if (info.open) return; // the native dialog closes itself (checked first so Esc never also leaves the 2D directory)
      if (menu && menu.isOpen() && performance.now() - menu.openedAt() < 300) return; // the Esc that released the walking pointer lock just opened it
      if (directory.isVisible()) { if ((world || loading3d) && !contextLost) hideDirectory(); return; }
      if (!inStore) return;
      if (assistant.isOpen()) return assistant.close();
      if (!$("#site-header").hidden) return menu.hide();
      if (!liner.hidden && !world.getHeld()) return hideSheet();
      if (world.getHeld()) return world.releaseHeld();
      menu.show();
      return;
    }
    if (!inStore || typing || info.open) return;
    // letter shortcuts must not fire while a control (chip, menu or dock button, link) has the focus
    // (except the record dock's own buttons, which take the focus when a record is pulled out with the keyboard: F / O / D / R
    // still work from there; Enter / Space stay with the focused button)
    const inDock = !!(e.target && e.target.closest && e.target.closest("#record-dock"));
    if (!inDock && e.target && e.target.closest && e.target.closest("button, a, [role=dialog], #assistant, #site-header")) return;
    const held = world.getHeld();
    if (held && held.kind !== "app") {
      if (e.key === "f" || e.key === "F") world.flipRecord();
      if (e.key === "o" || e.key === "O") world.toggleSleeve();
      if (e.key === "d" || e.key === "D") dock.read();
      // Enter / Space: one key walks through the record (front -> verso -> open -> closed)
      // (only once it is in hand: the Enter that took it out of the crate must not also turn it)
      if (!inDock && (e.key === "Enter" || e.key === " ") && !e.repeat && ["inspect", "flipped", "open"].includes(held.state)) { e.preventDefault(); world.nextRecordStep?.(); }
    }
    if (held && (e.key === "r" || e.key === "R")) world.releaseHeld();
  });

  // ------------------------------------------------------------------ language refresh
  function wireLanguage() {
    onLanguage(() => {
      applyTranslations();
      document.title = t("site.title");
      intro.refresh(); hud.refresh(); directory.refresh(); perfNotice.refresh();
      for (const el of $$("[data-lang]")) el.setAttribute("aria-pressed", String(el.dataset.lang === getLanguage()));
      if (world) {
        world.setLanguage(getLanguage());
        dock && dock.rerender();
        assistant && assistant.refreshLanguage();
        const held = world.getHeld();
        if (linerRef && !liner.hidden) showSheet(linerRef);
        void held;
      }
      radio.render();
    });
    for (const el of $$("[data-lang]")) el.setAttribute("aria-pressed", String(el.dataset.lang === getLanguage()));
  }
  // the 3D street takes over from the painted one (the intro stays as it is: it was already up, or the 2D collection is open)
  loading3d = false;
  intro.ready();
  if (pendingEntry && !directory.isVisible()) { const entry = pendingEntry; pendingEntry = null; enterStore({ ...entry, queued: true }); }
  pendingEntry = null;
  // debug only: perfFloor() simulates the world's "perf-floor" event (used by scripts/a11y.mjs to audit the notice)
  if (params.get("debug")) { window.__store = { world, audio, client, perfFloor: (info) => onPerfFloor(info) }; }
  void L;
}
