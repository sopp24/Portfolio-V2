// Discreet menu: appears with Escape (desktop) or the MENU button (touch), never permanently.
import { $, $$, ico, trapFocus, syncRange } from "./dom.js";
import { t } from "../core/i18n.js";
import { getPref, setPref } from "../core/storage.js";

export function createMenu({ world, audio, radio, isTouch, onGo, onLanguage, toast, canWalk = false, getNav = () => "fixed", onNav = () => {} }) {
  const menu = $("#site-header");
  const button = $("#menu-button");
  let open = false;

  const opt = {
    music: $("#opt-music"), sfx: $("#opt-sfx"), ambience: $("#opt-ambience"), volume: $("#opt-volume"),
    musicPlay: $("#opt-music-play"), musicMute: $("#opt-music-mute"), musicVolume: $("#opt-music-volume"), musicStatus: $("#opt-music-status"),
    mute: $("#opt-mute"), soundOff: $("#opt-sound-off"),
    hints: $("#opt-hints"), gyro: $("#opt-gyro"), gyroRow: $("#opt-gyro-row"), quality: $("#opt-quality")
  };

  // Gyroscope control only where the sensor API exists and the device is touch-first.
  opt.gyroRow.hidden = !(isTouch && "DeviceOrientationEvent" in window);
  // "Se balader" / "Vue fixe": desktop only (fine pointer + keyboard); touch keeps the fixed camera
  const navRow = $("#opt-nav-row");
  const navButtons = $$("[data-nav]", menu);
  navRow.hidden = !canWalk;
  function syncNav() { for (const b of navButtons) b.setAttribute("aria-pressed", String(b.dataset.nav === getNav())); }

  // phase 19: the sound group mirrors the shared sound controls (the same state as the radio card): what is on in this visit, the
  // remembered volumes and mutes
  const sound = radio.controls;
  function setRange(input, value) {
    const v = String(Math.round(value * 100));
    if (input.value !== v && document.activeElement !== input) input.value = v;
    syncRange(input);
  }
  function syncSound() {
    const { prefs, live, consent } = sound.getState();
    const playing = audio.music.isPlaying();
    opt.music.checked = consent && live.music;
    opt.sfx.checked = consent && live.sfx;
    opt.ambience.checked = consent && live.ambience;
    setRange(opt.volume, prefs.master);
    setRange(opt.musicVolume, prefs.musicVolume);
    opt.musicPlay.replaceChildren(ico(playing ? "pause" : "play"));
    opt.musicPlay.setAttribute("aria-label", playing ? t("audio.pause") : t("audio.play"));
    opt.musicMute.replaceChildren(ico(prefs.musicMuted || prefs.muted ? "mute" : "volume"));
    opt.musicMute.setAttribute("aria-pressed", String(!!prefs.musicMuted));
    opt.mute.setAttribute("aria-pressed", String(!!prefs.muted));
    opt.musicStatus.textContent = radio.statusText();
  }
  sound.on("change", () => { if (open) syncSound(); });
  audio.on("change", () => { if (open) syncSound(); });

  function sync() {
    syncSound();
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

  // audio (every switch is the visitor's own gesture: the audio engine and the YouTube player are created inside it, never before) ----
  opt.music.addEventListener("change", () => { sound.setMusic(opt.music.checked); if (opt.music.checked) radio.expand(); });
  opt.musicPlay.addEventListener("click", () => { const wasOn = sound.getState().live.music; sound.toggle(); if (!wasOn) radio.expand(); });
  opt.musicMute.addEventListener("click", () => sound.setMusicMuted(!sound.getState().prefs.musicMuted));
  opt.musicVolume.addEventListener("input", () => { syncRange(opt.musicVolume); sound.setMusicVolume(Number(opt.musicVolume.value) / 100); });
  opt.sfx.addEventListener("change", () => sound.setSfx(opt.sfx.checked));
  opt.ambience.addEventListener("change", () => sound.setAmbience(opt.ambience.checked));
  opt.volume.addEventListener("input", () => { syncRange(opt.volume); sound.setMaster(Number(opt.volume.value) / 100); });
  opt.mute.addEventListener("click", () => {
    const on = !sound.getState().prefs.muted;
    sound.setMuted(on);
    toast(t(on ? "audio.toast.muted" : "audio.toast.unmuted"));
  });
  opt.soundOff.addEventListener("click", () => { sound.allOff(); toast(t("audio.toast.allOff")); });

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
