// Phase 19 (brief §12.2): the visitor's sound controls, one state shared by the menu and the radio card.
//
// Two layers, kept apart on purpose:
//  - `prefs`: what the visitor chose last time (music / effects / shop sound switches, general and music volumes, the two mutes). It is
//    remembered across visits (localStorage, `store.sound`), but a remembered preference never makes a sound by itself;
//  - `live`: what is audible in THIS visit. Every channel starts off; only a voluntary action of this visit turns one on ("enter with
//    sound" on the intro, a switch in the menu, play on the radio, the turntable). "Enter with sound" brings back the remembered mix.
//
// The pure part (parse / serialize / soundStep / soundTargets) is unit-tested in tests/sound.test.mjs; `createSoundControls` applies it to
// the audio engine (engine.js) and the YouTube player (youtube-music.js).

export const SOUND_PREF_KEY = "sound";
export const SOUND_DEFAULTS = Object.freeze({ music: true, sfx: true, ambience: true, master: 0.7, musicVolume: 0.7, musicMuted: false, muted: false });
const CHANNELS = ["music", "sfx", "ambience"];

const clamp01 = (v, fallback) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);
const bool = (v, fallback) => (typeof v === "boolean" ? v : fallback);

/** The remembered preferences from their stored JSON (anything missing or malformed falls back to the default). */
export function parseSoundPrefs(raw) {
  let data = null;
  if (raw && typeof raw === "object") data = raw;
  else if (typeof raw === "string" && raw) { try { data = JSON.parse(raw); } catch { data = null; } }
  const d = data && typeof data === "object" ? data : {};
  return {
    music: bool(d.music, SOUND_DEFAULTS.music),
    sfx: bool(d.sfx, SOUND_DEFAULTS.sfx),
    ambience: bool(d.ambience, SOUND_DEFAULTS.ambience),
    master: clamp01(Number(d.master), SOUND_DEFAULTS.master),
    musicVolume: clamp01(Number(d.musicVolume), SOUND_DEFAULTS.musicVolume),
    musicMuted: bool(d.musicMuted, SOUND_DEFAULTS.musicMuted),
    muted: bool(d.muted, SOUND_DEFAULTS.muted)
  };
}
export function serializeSoundPrefs(prefs) {
  const p = parseSoundPrefs(prefs);
  return JSON.stringify({ ...p, master: Math.round(p.master * 100) / 100, musicVolume: Math.round(p.musicVolume * 100) / 100 });
}

/** A new visit: the remembered preferences, nothing audible. */
export function initialSound(prefs = SOUND_DEFAULTS) {
  return { prefs: parseSoundPrefs(prefs), live: { music: false, sfx: false, ambience: false }, consent: false };
}

/**
 * The state machine. Actions:
 *  { type: "enter", sound }            the intro's choice. With sound: the remembered mix goes live (all three if none was remembered on)
 *                                      and the mutes are lifted (the visitor just asked for sound); without: nothing is live.
 *  { type: "music" | "sfx" | "ambience", on }   a switch (menu, radio, turntable): this visit AND the remembered preference.
 *  { type: "master" | "musicVolume", value }    volumes (0..1): remembered; never start anything.
 *  { type: "mute" | "musicMute", on }           silence everything / the music only, settings kept; never start anything.
 *  { type: "off" }                     full disable: nothing live (player destroyed, audio engine stopped); the remembered mix is kept.
 *  { type: "leave" }                   the visitor leaves the shop: nothing live.
 *  { type: "observe", music, sfx, ambience }    the engine changed without us (an older code path): `live` follows the truth.
 * Returns a new state (the input is never mutated); an unknown action returns the same state.
 */
export function soundStep(state, action) {
  const s = state && state.prefs ? state : initialSound();
  const a = action || {};
  const prefs = { ...s.prefs };
  const live = { ...s.live };
  let consent = s.consent;
  switch (a.type) {
    case "enter":
      if (a.sound) {
        if (!CHANNELS.some((c) => prefs[c])) for (const c of CHANNELS) prefs[c] = true;
        prefs.muted = false; prefs.musicMuted = false;
        for (const c of CHANNELS) live[c] = prefs[c];
        consent = true;
      } else for (const c of CHANNELS) live[c] = false;
      break;
    case "music": case "sfx": case "ambience":
      prefs[a.type] = !!a.on;
      live[a.type] = !!a.on;
      if (a.on) { consent = true; if (prefs.muted) prefs.muted = false; }
      break;
    case "master": prefs.master = clamp01(Number(a.value), prefs.master); break;
    case "musicVolume": prefs.musicVolume = clamp01(Number(a.value), prefs.musicVolume); break;
    case "mute": prefs.muted = !!a.on; break;
    case "musicMute": prefs.musicMuted = !!a.on; break;
    case "off": case "leave": for (const c of CHANNELS) live[c] = false; break;
    case "observe":
      for (const c of CHANNELS) if (typeof a[c] === "boolean") live[c] = a[c];
      if (CHANNELS.some((c) => live[c])) consent = true;
      break;
    default: return s;
  }
  return { prefs, live, consent };
}

/** What the engine and the player should be doing for a state. */
export function soundTargets(state) {
  const { prefs, live, consent } = state;
  const on = (c) => consent && !!live[c];
  return {
    running: on("music") || on("sfx") || on("ambience"),
    music: on("music"), sfx: on("sfx"), ambience: on("ambience"),
    master: prefs.muted ? 0 : prefs.master,
    musicVolume: prefs.musicVolume * prefs.master,   // the general volume scales the radio too
    musicMuted: prefs.muted || prefs.musicMuted
  };
}

/**
 * Drives the audio engine from the state. Every method that can make a sound must be called from the visitor's gesture (a click, a key):
 * the AudioContext and the YouTube player are created inside it, never before.
 * `store` = { get(key), set(key, value) } (src/core/storage.js getPref / setPref); omitted in tests.
 */
export function createSoundControls({ audio, store = null } = {}) {
  const listeners = new Set();
  let state = initialSound(store ? store.get(SOUND_PREF_KEY) : null);
  let applying = false;

  function emit() { for (const cb of [...listeners]) { try { cb(state); } catch { /* a listener never breaks the sound */ } } }
  function remember() { if (store) { try { store.set(SOUND_PREF_KEY, serializeSoundPrefs(state.prefs)); } catch { /* storage may be blocked */ } } }

  function apply() {
    const tg = soundTargets(state);
    applying = true;
    try {
      // levels first (stored by the engine and the player even before they run: no node, no request)
      audio.setMasterVolume(tg.master);
      audio.music.setVolume(tg.musicVolume);
      audio.music.setMuted(tg.musicMuted);
      audio.setSfxEnabled(tg.sfx);
      audio.setAmbienceEnabled(tg.ambience);
      const engine = audio.getState();
      if (tg.running && !engine.started) audio.start({ music: false }).catch(() => {});   // inside the gesture: the AudioContext is created now
      if (tg.music && !audio.music.isEnabled()) { audio.music.enable().catch(() => {}); audio.music.play(); }
      else if (!tg.music && audio.music.isEnabled()) audio.music.disable();
      if (!tg.running && engine.started) audio.stop();
    } finally { applying = false; }
    emit();
  }
  function dispatch(action, { persist = true } = {}) {
    const next = soundStep(state, action);
    if (next === state) return;
    state = next;
    if (persist) remember();
    apply();
  }

  // the engine also changes through older code paths (the app's entry and turntable): `live` mirrors what really plays
  const off = audio.on("change", (engine) => {
    if (applying) return;
    const observed = { music: audio.music.isEnabled(), sfx: !!(engine.started && engine.sfx), ambience: !!(engine.started && engine.ambience) };
    if (observed.music === state.live.music && observed.sfx === state.live.sfx && observed.ambience === state.live.ambience) { emit(); return; }
    state = soundStep(state, { type: "observe", ...observed });
    emit();
  });

  function play() {
    if (!state.consent || !state.live.music) { dispatch({ type: "music", on: true }); return; }
    const now = audio.music.getStatus().state;
    if (now === "error" || now === "blocked" || !audio.music.isEnabled()) audio.music.enable().catch(() => {});
    audio.music.play();
    emit();
  }

  // the remembered levels and mutes are given to the engine and the player now: they only store them (nothing is created)
  apply();

  return {
    getState: () => state,
    targets: () => soundTargets(state),
    /** The intro's choice ("enter with / without sound"). Call it from the click. */
    enter(sound) { dispatch({ type: "enter", sound: !!sound }, { persist: !!sound }); },
    setMusic(on) { dispatch({ type: "music", on: !!on }); },
    setSfx(on) { dispatch({ type: "sfx", on: !!on }); },
    setAmbience(on) { dispatch({ type: "ambience", on: !!on }); },
    setMaster(v) { dispatch({ type: "master", value: v }); },
    setMusicVolume(v) { dispatch({ type: "musicVolume", value: v }); },
    setMuted(on) { dispatch({ type: "mute", on: !!on }); },
    setMusicMuted(on) { dispatch({ type: "musicMute", on: !!on }); },
    /** Play / pause the radio. Play is a voluntary action: it turns the music on if it was off, and tries the player again after an error. */
    play,
    pause() { audio.music.pause(); emit(); },
    toggle() { if (audio.music.isPlaying()) { audio.music.pause(); emit(); } else play(); },
    retry: play,
    /** Full disable: music, effects and shop sound off, the player destroyed, the audio engine stopped. */
    allOff() { dispatch({ type: "off" }, { persist: false }); },
    leave() { dispatch({ type: "leave" }, { persist: false }); },
    on(name, cb) { if (name !== "change" || typeof cb !== "function") return () => {}; listeners.add(cb); return () => listeners.delete(cb); },
    dispose() { off(); listeners.clear(); }
  };
}
