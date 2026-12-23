// Audio engine for the store: synthesized SFX + the shop's soundscape (Web Audio) and optional YouTube music.
// Completely silent until `start()` is called from a user gesture: no AudioContext, no buffer, and the effects' and the soundscape's
// code is not even loaded before (they are imported inside start()). Every method is safe to call before start() and after dispose().
//
// Rules (docs/ARCHITECTURE.md, "Sound"): music, effects and the shop's sound ("Son de la boutique") switch independently; the volume
// slider drives the master gain; a hidden tab suspends everything (the context and a playing music) and coming back resumes only what was
// on; reduced motion mutes nothing but tames sudden peaks (a gentler, lower compressor; sparser, softer one-shots in the soundscape).

import { createYouTubeMusic, DEFAULT_VIDEO_ID } from "./youtube-music.js";
import { busGains } from "./ambience-plan.js";

const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

export function createAudioEngine(options = {}) {
  const music = createYouTubeMusic({ videoId: options.youtubeVideoId || DEFAULT_VIDEO_ID });
  const listeners = new Set();
  const calm = !!options.reducedMotion;
  const doc = typeof document !== "undefined" ? document : null;

  let ctx = null;
  let nodes = null;        // { sfxBus, ambBus, compressor, fade, master }
  let sfxApi = null;
  let ambience = null;
  let loading = null;      // the lazy import of the effects and the soundscape (inside start())
  let started = false;
  let sfxEnabled = true;
  let ambienceEnabled = true;
  let master = clamp01(options.master ?? 0.7);   // = the menu's volume slider default (index.html #opt-volume)
  let hidden = !!doc?.hidden;
  let musicWasPlaying = false;
  let suspendTimer = null;
  let disposed = false;
  let getListener = null;

  function emit() {
    for (const cb of [...listeners]) { try { cb(getState()); } catch { /* ignore listener errors */ } }
  }
  function getState() {
    return { started, sfx: sfxEnabled, ambience: ambienceEnabled, music: music.getStatus(), master, hidden };
  }

  const offMusic = music.on("change", (status) => {
    if (ambience) ambience.setMusicActive(status.state === "playing");
    emit();
  });

  function levels() { return busGains({ started, sfx: sfxEnabled, ambience: ambienceEnabled, master, hidden }); }
  function applyLevels(seconds = 0.08) {
    if (!ctx || !nodes) return;
    const l = levels();
    try { ramp(nodes.sfxBus.gain, l.sfx, seconds); ramp(nodes.ambBus.gain, l.ambience, seconds); ramp(nodes.master.gain, l.master, seconds); } catch { /* closed */ }
  }

  // the context and the bus graph, synchronously (inside the click: iOS only unlocks audio there)
  function buildGraph() {
    const AudioContextClass = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (!AudioContextClass) return false;
    ctx = new AudioContextClass({ latencyHint: "interactive" });
    const sfxBus = ctx.createGain();
    const ambBus = ctx.createGain();
    sfxBus.gain.value = 0; ambBus.gain.value = 0;
    const compressor = ctx.createDynamicsCompressor();
    // reduced motion: an earlier, firmer, slower-releasing compressor (no sudden loud event; nothing muted)
    compressor.threshold.value = calm ? -24 : -16;
    compressor.knee.value = 24;
    compressor.ratio.value = calm ? 6 : 3;
    compressor.attack.value = calm ? 0.002 : 0.005;
    compressor.release.value = calm ? 0.35 : 0.2;
    const fade = ctx.createGain();
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    sfxBus.connect(compressor);
    ambBus.connect(compressor);
    compressor.connect(fade);
    fade.connect(masterGain);
    masterGain.connect(ctx.destination);
    nodes = { sfxBus, ambBus, compressor, fade, master: masterGain };
    return true;
  }
  // the effects and the soundscape: loaded on the first start only (not on the page's critical path)
  function loadVoices() {
    if (!loading) {
      loading = Promise.all([import("./sfx.js"), import("./ambience.js")]).then(([s, a]) => {
        if (disposed || !ctx) return;
        sfxApi = s.createSfx(ctx, nodes.sfxBus);
        ambience = a.createAmbience(ctx, nodes.ambBus, { calm, getListener: () => getListener?.() });
      });
    }
    return loading;
  }

  function ramp(param, value, seconds) {
    const t = ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.linearRampToValueAtTime(value, t + seconds);
  }

  async function start({ music: wantMusic = false } = {}) {
    if (disposed) return;
    if (wantMusic) {
      // Do not await: the YouTube player may take seconds (or be blocked); the visitor must not wait.
      music.enable().catch(() => {});
      music.play();
    }
    try {
      if (suspendTimer !== null) { clearTimeout(suspendTimer); suspendTimer = null; }
      if (!ctx && !buildGraph()) { started = false; emit(); return; }
      const resumed = ctx.state === "suspended" && !hidden ? ctx.resume() : null;   // (called inside the gesture, awaited below)
      started = true;
      applyLevels(0.05);
      ramp(nodes.fade.gain, 1, 0.4);
      emit();
      if (resumed) await resumed;
      await loadVoices();
      if (!started || disposed) return;
      if (ambienceEnabled && ambience) ambience.start();
      ambience?.setMusicActive(music.getStatus().state === "playing");
    } catch (error) {
      started = false;
    }
    emit();
  }

  function stop() {
    if (disposed) return;
    music.disable();
    musicWasPlaying = false;
    if (ctx && started) {
      try {
        ambience?.stop();
        ramp(nodes.fade.gain, 0.0001, 0.4);
        if (suspendTimer !== null) clearTimeout(suspendTimer);
        suspendTimer = setTimeout(() => {
          suspendTimer = null;
          if (ctx && !started) ctx.suspend().catch(() => {});
        }, 600);
      } catch { /* context already closed */ }
    }
    started = false;
    emit();
  }

  // a hidden tab: the context is suspended (no CPU, no sound) and a playing music paused; visible again, only what was on comes back
  function onVisibility() {
    const now = !!doc?.hidden;
    if (now === hidden) return;
    hidden = now;
    if (hidden) {
      musicWasPlaying = music.isPlaying();
      if (musicWasPlaying) music.pause();
      if (ctx && ctx.state === "running") ctx.suspend().catch(() => {});
    } else {
      if (ctx && started) ctx.resume().catch(() => {});
      if (musicWasPlaying && started && music.isEnabled()) music.play();
      musicWasPlaying = false;
    }
    applyLevels(0.05);
    emit();
  }
  doc?.addEventListener?.("visibilitychange", onVisibility);

  function sfx(name, opts) {
    if (!started || hidden || !sfxEnabled || !sfxApi || !ctx || ctx.state === "closed") return;
    try { sfxApi.play(name, opts || {}); } catch { /* never throws */ }
  }

  function setSfxEnabled(value) {
    sfxEnabled = !!value;
    applyLevels();
    emit();
  }

  function setAmbienceEnabled(value) {
    ambienceEnabled = !!value;
    applyLevels();
    if (ambience && started) {
      if (ambienceEnabled) ambience.start();
      else ambience.stop();
    }
    emit();
  }

  function setMasterVolume(v) {
    master = clamp01(v);
    applyLevels();
    emit();
  }

  function on(eventName, cb) {
    if (eventName !== "change" || typeof cb !== "function") return () => {};
    listeners.add(cb);
    return () => listeners.delete(cb);
  }

  function dispose() {
    if (disposed) return;
    doc?.removeEventListener?.("visibilitychange", onVisibility);
    if (suspendTimer !== null) { clearTimeout(suspendTimer); suspendTimer = null; }
    offMusic();
    music.dispose();
    if (ambience) ambience.dispose();
    if (nodes) {
      for (const node of Object.values(nodes)) { try { node.disconnect(); } catch { /* noop */ } }
    }
    if (ctx) { try { ctx.close().catch(() => {}); } catch { /* noop */ } }
    ctx = null; nodes = null; sfxApi = null; ambience = null;
    started = false;
    disposed = true;
    listeners.clear();
  }

  return {
    start, stop, sfx, setSfxEnabled, setAmbienceEnabled,
    setMasterVolume, getMasterVolume: () => master,
    /** fn() -> { x, z, rx, rz, inside } (world.getListener): the soundscape follows the visitor (read on its own 400 ms tick) */
    setListenerSource(fn) { getListener = typeof fn === "function" ? fn : null; ambience?.refreshMix?.(); },
    /** for the probes: context state, levels, the soundscape's node counts */
    stats: () => ({ context: ctx ? ctx.state : "none", sampleRate: ctx?.sampleRate || 0, levels: levels(), ambience: ambience?.stats?.() || null, loaded: !!sfxApi }),
    music, getState, on, dispose
  };
}
