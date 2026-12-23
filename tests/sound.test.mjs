// Phase 19 (brief §12): the sound controls' state machine and the effects' variant picker, pure, under node.
import test from "node:test";
import assert from "node:assert/strict";
import {
  SOUND_DEFAULTS, parseSoundPrefs, serializeSoundPrefs, initialSound, soundStep, soundTargets, createSoundControls
} from "../src/audio/sound-controls.js";
import { createVariantPicker, createSfx, SFX_NAMES, VARIANTS, MIN_GAP, DEFAULT_GAP } from "../src/audio/sfx.js";

// a seeded generator (mulberry32), so the picker's runs are reproducible
function rng(seed = 7) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ------------------------------------------------------------------ variant picker
test("variant picker: never the same variant twice in a row, every variant used", () => {
  for (const count of [2, 3, 5]) {
    const p = createVariantPicker({ rng: rng(count) });
    const seen = new Array(count).fill(0);
    let prev = -1;
    for (let i = 0; i < 3000; i++) {
      const k = p.pick("vinyl-pull", count, i, 0.3);
      assert.ok(k >= 0 && k < count, `variant in range (${k})`);
      assert.notEqual(k, prev, `no immediate repeat (count ${count}, play ${i})`);
      seen[k]++; prev = k;
    }
    for (const n of seen) assert.ok(n > 3000 / count * 0.7, `each variant is used often enough (${seen})`);
  }
});

test("variant picker: the minimum gap refuses a burst, without restarting the gap", () => {
  const p = createVariantPicker({ rng: rng(1) });
  assert.ok(p.pick("click", 3, 10, 0.06) >= 0);
  assert.equal(p.pick("click", 3, 10.02, 0.06), -1);
  assert.equal(p.pick("click", 3, 10.05, 0.06), -1);
  assert.ok(p.pick("click", 3, 10.061, 0.06) >= 0, "the gap counts from the last sound that played, not the refused ones");
  // the gap is per sound: another one plays at once
  assert.ok(p.pick("paper", 3, 10.062, 0.18) >= 0);
});

test("variant picker: a single-variant sound and an extreme generator", () => {
  const p = createVariantPicker({ rng: () => 0.9999999 });
  for (let i = 0; i < 5; i++) assert.equal(p.pick("hover", 1, i, 0), 0);
  let prev = -1;
  for (let i = 0; i < 20; i++) { const k = p.pick("page", 3, i, 0); assert.ok(k >= 0 && k < 3); assert.notEqual(k, prev); prev = k; }
  const z = createVariantPicker({ rng: () => 0 });
  prev = -1;
  for (let i = 0; i < 20; i++) { const k = z.pick("page", 3, i, 0); assert.notEqual(k, prev); prev = k; }
});

// a do-nothing Web Audio context: enough for createSfx to build its graphs under node
function fakeContext() {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
  const node = () => ({ connect() {}, disconnect() {}, start() {}, stop() {}, frequency: param(), Q: param(), gain: param(), pan: param(), onended: null });
  let created = 0;
  const ctx = {
    currentTime: 0, sampleRate: 44100,
    createBuffer: (ch, length) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => { created++; return node(); },
    createBiquadFilter: () => { created++; return node(); },
    createGain: () => { created++; return node(); },
    createOscillator: () => { created++; return node(); },
    createStereoPanner: () => { created++; return node(); },
    get created() { return created; }
  };
  return ctx;
}

test("effects: the brief's handling sounds have several variants and a minimum gap; every effect plays", () => {
  for (const name of ["vinyl-pull", "vinyl-return", "needle-drop", "tonearm", "click", "handle", "cat-tap", "paper", "page", "flip", "sleeve-open", "sleeve-close", "register", "crate-flip", "sleeve-rustle"]) {
    assert.ok(SFX_NAMES.includes(name), `${name} exists`);
    assert.ok((VARIANTS[name] || 1) >= 2, `${name} has variants`);
    assert.ok((MIN_GAP[name] ?? DEFAULT_GAP) >= 0.06, `${name} has a minimum gap`);
  }
  const ctx = fakeContext();
  const sfx = createSfx(ctx, { connect() {} });
  for (const name of SFX_NAMES) { ctx.currentTime += 2; assert.equal(sfx.play(name, { gain: 0.8, pan: 0.5 }), true, `${name} plays`); }
  assert.equal(sfx.play("not-a-sound"), false);
  // a burst of the same sound plays once, and consecutive plays never repeat a variant
  ctx.currentTime += 5;
  assert.equal(sfx.play("vinyl-pull"), true);
  assert.equal(sfx.play("vinyl-pull"), false);
  let prev = sfx.lastVariant("vinyl-pull");
  for (let i = 0; i < 30; i++) { ctx.currentTime += 1; sfx.play("vinyl-pull"); const k = sfx.lastVariant("vinyl-pull"); assert.notEqual(k, prev); prev = k; }
});

// ------------------------------------------------------------------ sound controls
test("sound prefs: parse is tolerant, serialize round-trips", () => {
  assert.deepEqual(parseSoundPrefs(null), { ...SOUND_DEFAULTS });
  assert.deepEqual(parseSoundPrefs("{not json"), { ...SOUND_DEFAULTS });
  const p = parseSoundPrefs('{"music":false,"sfx":true,"ambience":"yes","master":7,"musicVolume":-1,"muted":true}');
  assert.equal(p.music, false); assert.equal(p.ambience, SOUND_DEFAULTS.ambience);
  assert.equal(p.master, 1); assert.equal(p.musicVolume, 0); assert.equal(p.muted, true);
  assert.deepEqual(parseSoundPrefs(serializeSoundPrefs(p)), p);
});

test("sound controls: a new visit is silent whatever was remembered; only a voluntary action starts sound", () => {
  const s0 = initialSound({ music: true, sfx: true, ambience: true });
  assert.equal(soundTargets(s0).running, false);
  // levels and mutes are remembered but never start anything
  for (const a of [{ type: "master", value: 0.4 }, { type: "musicVolume", value: 0.2 }, { type: "mute", on: false }, { type: "musicMute", on: true }, { type: "off" }, { type: "leave" }]) {
    assert.equal(soundTargets(soundStep(s0, a)).running, false, `${a.type} starts nothing`);
  }
  // "enter without sound": nothing
  const silent = soundStep(s0, { type: "enter", sound: false });
  assert.deepEqual(soundTargets(silent), { ...soundTargets(silent), running: false, music: false, sfx: false, ambience: false });
  // "enter with sound": the remembered mix
  const mix = soundStep(initialSound({ music: false, sfx: true, ambience: true, muted: true }), { type: "enter", sound: true });
  const tg = soundTargets(mix);
  assert.equal(tg.running, true); assert.equal(tg.music, false); assert.equal(tg.sfx, true); assert.equal(tg.ambience, true);
  assert.equal(mix.prefs.muted, false, "asking for sound lifts a remembered mute");
  // nothing remembered on: "with sound" means everything
  const none = soundStep(initialSound({ music: false, sfx: false, ambience: false }), { type: "enter", sound: true });
  assert.deepEqual([none.live.music, none.live.sfx, none.live.ambience], [true, true, true]);
});

test("sound controls: switches, mute, music mute, full disable, leave", () => {
  let s = soundStep(initialSound(), { type: "enter", sound: false });
  s = soundStep(s, { type: "sfx", on: true });            // effects alone, from the menu
  let tg = soundTargets(s);
  assert.equal(tg.running, true); assert.equal(tg.sfx, true); assert.equal(tg.music, false); assert.equal(tg.ambience, false);
  assert.equal(s.prefs.sfx, true);
  s = soundStep(s, { type: "music", on: true });
  s = soundStep(s, { type: "sfx", on: false });           // effects off: the music is untouched
  tg = soundTargets(s);
  assert.equal(tg.sfx, false); assert.equal(tg.music, true);
  s = soundStep(s, { type: "master", value: 0.5 });
  s = soundStep(s, { type: "musicVolume", value: 0.6 });
  tg = soundTargets(s);
  assert.equal(tg.master, 0.5); assert.ok(Math.abs(tg.musicVolume - 0.3) < 1e-9, "the general volume scales the music");
  s = soundStep(s, { type: "mute", on: true });
  tg = soundTargets(s);
  assert.equal(tg.master, 0); assert.equal(tg.musicMuted, true); assert.equal(tg.music, true, "mute keeps the settings");
  s = soundStep(s, { type: "mute", on: false });
  s = soundStep(s, { type: "musicMute", on: true });
  tg = soundTargets(s);
  assert.equal(tg.master, 0.5, "the music's mute leaves the effects alone"); assert.equal(tg.musicMuted, true);
  const off = soundStep(s, { type: "off" });
  assert.deepEqual([soundTargets(off).running, soundTargets(off).music], [false, false]);
  assert.deepEqual(off.prefs, s.prefs, "full disable keeps the remembered mix");
  const back = soundStep(off, { type: "enter", sound: true });
  assert.equal(back.live.music, true); assert.equal(back.live.sfx, false);
  assert.equal(soundTargets(soundStep(back, { type: "leave" })).running, false);
  assert.equal(soundStep(back, { type: "nonsense" }), back);
});

// a fake engine with the public surface createSoundControls uses
function fakeEngine() {
  const listeners = new Set();
  const log = [];
  const engine = { started: false, sfx: true, ambience: true, master: 0.8 };
  const music = { enabled: false, playing: false, volume: 0.5, muted: false, status: "off" };
  const emit = () => { for (const cb of listeners) cb({ ...engine, music: { state: music.status } }); };
  const audio = {
    start: async () => { log.push("start"); engine.started = true; emit(); },
    stop: () => { log.push("stop"); engine.started = false; music.enabled = false; music.playing = false; music.status = "off"; emit(); },
    setSfxEnabled: (v) => { engine.sfx = v; emit(); },
    setAmbienceEnabled: (v) => { engine.ambience = v; emit(); },
    setMasterVolume: (v) => { engine.master = v; emit(); },
    getState: () => ({ ...engine, music: { state: music.status } }),
    on: (_, cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    music: {
      enable: async () => { log.push("enable"); music.enabled = true; music.status = "loading"; },
      disable: () => { log.push("disable"); music.enabled = false; music.playing = false; music.status = "off"; },
      play: () => { log.push("play"); if (music.enabled) { music.playing = true; music.status = "playing"; } },
      pause: () => { log.push("pause"); music.playing = false; music.status = "paused"; },
      setVolume: (v) => { music.volume = v; }, setMuted: (v) => { music.muted = v; },
      isEnabled: () => music.enabled, isPlaying: () => music.playing, getStatus: () => ({ state: music.status })
    }
  };
  return { audio, engine, music, log, emit };
}

test("sound controls drive the engine: nothing at boot, the remembered levels applied, effects muted alone", () => {
  const stored = new Map([["sound", serializeSoundPrefs({ music: true, sfx: true, ambience: false, master: 0.4, musicVolume: 0.5, musicMuted: true })]]);
  const store = { get: (k) => stored.get(k) ?? null, set: (k, v) => stored.set(k, v) };
  const f = fakeEngine();
  const c = createSoundControls({ audio: f.audio, store });
  assert.deepEqual(f.log, [], "no engine start, no player before a choice");
  assert.equal(f.engine.master, 0.4); assert.equal(f.music.muted, true); assert.ok(Math.abs(f.music.volume - 0.2) < 1e-9);
  c.enter(true);
  assert.deepEqual(f.log.slice(0, 3), ["start", "enable", "play"]);
  assert.equal(f.engine.sfx, true); assert.equal(f.engine.ambience, false, "the remembered mix: no shop sound");
  assert.equal(f.music.muted, false, "entering with sound lifts the music's mute");
  c.setSfx(false);
  assert.equal(f.engine.sfx, false); assert.equal(f.music.enabled, true, "muting the effects leaves the music playing");
  assert.equal(JSON.parse(stored.get("sound")).sfx, false, "remembered");
  c.pause(); assert.equal(f.music.playing, false);
  c.toggle(); assert.equal(f.music.playing, true);
  c.setMuted(true); assert.equal(f.engine.master, 0); assert.equal(f.music.muted, true);
  c.setMuted(false); assert.equal(f.engine.master, 0.4);
  c.allOff();
  assert.equal(f.music.enabled, false); assert.equal(f.engine.started, false);
  assert.equal(JSON.parse(stored.get("sound")).music, true, "full disable is for this visit; the remembered mix stays");
  // the engine started by another path (the turntable): the controls follow
  f.engine.started = true; f.music.enabled = true; f.engine.sfx = false; f.engine.ambience = false; f.emit();
  assert.equal(c.getState().live.music, true); assert.equal(c.getState().consent, true);
  c.dispose();
});

test("sound controls: enter without sound never creates anything", () => {
  const f = fakeEngine();
  const c = createSoundControls({ audio: f.audio });
  c.enter(false);
  c.setMaster(0.9); c.setMusicVolume(0.1); c.setMusicMuted(true); c.setMuted(true); c.setMuted(false); c.allOff(); c.leave();
  assert.deepEqual(f.log, []);
  c.play();   // play is a voluntary action: the music (only) turns on
  assert.deepEqual(f.log.slice(0, 3), ["start", "enable", "play"]);
  assert.equal(f.engine.sfx, false); assert.equal(f.engine.ambience, false);
});
