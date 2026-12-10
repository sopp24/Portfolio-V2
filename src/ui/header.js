// Discreet menu: appears with Escape (desktop) or the MENU button (touch), never permanently.
import { $, $$, trapFocus, syncRange } from "./dom.js";
import { t } from "../core/i18n.js";
import { getPref, setPref } from "../core/storage.js";

export function createMenu({ world, audio, radio, isTouch, onGo, onLanguage, ensureAudio, toast, canWalk = false, getNav = () => "fixed", onNav = () => {} }) {
  const menu = $("#site-header");
  const button = $("#menu-button");
  let open = false;

  const opt = {
    music: $("#opt-music"), sfx: $("#opt-sfx"), ambience: $("#opt-ambience"), volume: $("#opt-volume"),
    hints: $("#opt-hints"), gyro: $("#opt-gyro"), gyroRow: $("#opt-gyro-row"), quality: $("#opt-quality")
  };

  // Gyroscope control only where the sensor API exists and the device is touch-first.
  opt.gyroRow.hidden = !(isTouch && "DeviceOrientationEvent" in window);
  // "Se balader" / "Vue fixe": desktop only (fine pointer + keyboard); touch keeps the fixed camera
  const navRow = $("#opt-nav-row");
  const navButtons = $$("[data-nav]", menu);
  navRow.hidden = !canWalk;
  function syncNav() { for (const b of navButtons) b.setAttribute("aria-pressed", String(b.dataset.nav === getNav())); }

  function sync() {
    const state = audio.getState();
    opt.music.checked = !!(state.music && state.music.state && !["off", "error", "blocked"].includes(state.music.state));
    opt.sfx.checked = !!state.sfx;
    opt.ambience.checked = !!state.ambience;
    opt.volume.value = String(Math.round((state.master ?? .7) * 100));
    syncRange(opt.volume);
    opt.gyro.checked = world.isGyroEnabled();
    const stored = getPref("quality");
    opt.quality.value = stored && ["high", "medium", "low"].includes(stored) ? stored : "auto";
    syncNav();
  }

  let opener = null; // focus goes back to what opened the menu (WCAG 2.4.3)
  let openedAt = 0;
  function show() {
    if (open) return;
    openedAt = performance.now();
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    open = true; menu.hidden = false; button.setAttribute("aria-expanded", "true"); sync();
    $("#menu-close").focus({ preventScroll: true });
  }
  function hide() {
    if (!open) return;
    open = false; menu.hidden = true; button.setAttribute("aria-expanded", "false");
    if (opener && opener.isConnected && !opener.hidden && opener !== document.body) opener.focus({ preventScroll: true });
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    opener = null;
  }
  function toggle() { open ? hide() : show(); }

  button.addEventListener("click", toggle);
  $("#menu-close").addEventListener("click", hide);
  // (an Esc that released the walking pointer lock opens the menu: the same key press must not close it again)
  menu.addEventListener("keydown", (event) => { trapFocus(menu, event); if (event.key === "Escape") { event.stopPropagation(); if (performance.now() - openedAt > 300) hide(); } });

  // audio ------------------------------------------------------------------
  opt.music.addEventListener("change", async () => {
    if (opt.music.checked) {
      await ensureAudio({ music: true });
      radio.setEnabled(true);
      radio.expand();
    } else {
      audio.music.disable();
      radio.setEnabled(false);
    }
    sync();
  });
  opt.sfx.addEventListener("change", async () => { if (opt.sfx.checked) await ensureAudio({ music: false }); audio.setSfxEnabled(opt.sfx.checked); sync(); });
  opt.ambience.addEventListener("change", async () => { if (opt.ambience.checked) await ensureAudio({ music: false }); audio.setAmbienceEnabled(opt.ambience.checked); sync(); });
  opt.volume.addEventListener("input", () => { syncRange(opt.volume); audio.setMasterVolume(Number(opt.volume.value) / 100); });

  // view -------------------------------------------------------------------
  $("#opt-recenter").addEventListener("click", () => { world.recenter(); hide(); });
  opt.hints.addEventListener("change", () => world.setHints(opt.hints.checked));
  for (const b of navButtons) b.addEventListener("click", () => { onNav(b.dataset.nav); syncNav(); });
  opt.gyro.addEventListener("change", async () => {
    if (opt.gyro.checked) {
      const ok = await world.enableGyro();
      if (!ok) { opt.gyro.checked = false; toast(t("menu.gyroUnavailable")); } else toast(t("menu.gyroOn"));
    } else { world.disableGyro(); toast(t("menu.gyroOff")); }
  });
  opt.quality.addEventListener("change", () => {
    const value = opt.quality.value;
    if (value === "auto") { setPref("quality", ""); try { localStorage.removeItem("store.quality"); } catch { /* ignore */ } }
    else { setPref("quality", value); world.setQuality(value); }
  });

  // navigation -------------------------------------------------------------
  for (const el of $$("[data-go]", menu)) el.addEventListener("click", () => { hide(); onGo(el.dataset.go); });
  $("#opt-leave").addEventListener("click", () => { hide(); onGo("leave"); });
  for (const el of $$("[data-lang]", menu)) el.addEventListener("click", () => onLanguage(el.dataset.lang));

  return { show, hide, toggle, isOpen: () => open, sync, openedAt: () => openedAt };
}
