// The shop's soundscape ("Son de la boutique"), all synthesised here: nothing is downloaded or decoded.
//
// Two groups, mixed by where the visitor stands (ambience-plan.js streetMix, fed by world.getListener() on the scheduler's own tick):
//  - the ROOM: a low room tone, a faint mains hum from the lights, the vinyl-crackle bed of the shop's own record (almost gone while the
//    YouTube music plays), a rare creak of the floor;
//  - the STREET through the open door: a distant traffic hush, a summer breeze in the leaves, and sparse one-shots (a car or a scooter
//    passing, a bicycle bell, sparrows, a few swifts screaming past, a phrase of cicadas). It goes through one low-pass and one panner:
//    clear in the street (the intro), louder and brighter near the door, muffled and low at the back of the shop, heard from the door's
//    side.
// Never repetitive: the beds are loops of different lengths (7.3, 11.9, 5.3, 6.7, 9.1 s) under slow modulations at unrelated rates, so they
// never line up the same way twice; the one-shots are randomised in every parameter, spaced by ambience-plan.js (own gaps per kind, a
// global minimum gap, never the same sound twice in a row). Reduced motion (`calm`): the one-shots are sparser and softer, nothing
// sudden. Cost: ~40 persistent nodes, the one-shots' few nodes while they sound; ~2.1 MB of buffers (8 / 16 / 22 kHz: no bed is
// stored at the context's rate);
// one 400 ms timeout chain, only while running.
import { getNoiseBuffer } from "./sfx.js";
import { createPlanner, streetMix } from "./ambience-plan.js";

const BED = 0.14;   // the record's crackle, under the street (never masking it)
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** A mono buffer at its own (low) sample rate, looped seamlessly (crossfaded ends). fill(data, rate) writes the samples. */
function loopBuffer(ctx, seconds, rate, fill) {
  const length = Math.floor(rate * seconds);
  const buffer = ctx.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  fill(data, rate);
  const fade = Math.floor(rate * 0.3);
  for (let i = 0; i < fade; i++) { const k = i / fade; data[length - fade + i] = data[length - fade + i] * (1 - k) + data[i] * k; }
  return buffer;
}
const brown = (gain) => (data) => { let last = 0; for (let i = 0; i < data.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; data[i] = last * gain; } };
const pink = (data) => {
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < data.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0527;
    data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
  }
};
const crackle = (big) => (data, rate) => {
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.02;   // surface hiss
  const pops = Math.floor((data.length / rate) * rnd(4, 7));
  for (let p = 0; p < pops; p++) {
    const at = Math.floor(Math.random() * (data.length - 200));
    const amp = (Math.random() < big ? rnd(0.35, 0.6) : rnd(0.05, 0.2)) * (Math.random() < 0.5 ? -1 : 1);
    const size = Math.floor(rnd(3, 30));
    for (let i = 0; i < size; i++) data[at + i] += amp * Math.exp(-i / (size * 0.3)) * (i % 2 ? 1 : -0.6);
  }
};

export function createAmbience(ctx, destination, { calm = false, getListener = null } = {}) {
  let running = false;
  let g = null;               // the persistent graph: { fade, duck, room, street, streetLp, streetPan, bed }
  let nodes = [];             // persistent nodes to tear down
  let transients = 0;         // one-shot voices sounding now (a cap: never a pile-up)
  let timer = null, teardownTimer = null;
  let planner = null;
  let musicActive = false;
  const peak = calm ? 0.6 : 1;   // reduced motion: softer one-shots
  const bedLevel = calm ? BED * 0.75 : BED;   // and a quieter crackle without its big pops (no sudden click)

  const track = (...list) => { nodes.push(...list); return list[0]; };
  const gain = (v, to) => { const n = ctx.createGain(); n.gain.value = v; if (to) n.connect(to); return track(n); };
  const filter = (type, f, q, to) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q) n.Q.value = q; if (to) n.connect(to); return track(n); };
  const lfo = (hz, depth, param, t) => { const o = ctx.createOscillator(); o.frequency.value = hz; const d = gain(depth); o.connect(d); d.connect(param); o.start(t); track(o); };
  const loop = (buffer, to, t) => { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.connect(to); s.start(t, Math.random() * (buffer.duration - 0.5)); return track(s); };
  const panner = (to) => {
    if (typeof ctx.createStereoPanner !== "function") return to;
    const p = ctx.createStereoPanner(); p.connect(to); return track(p);
  };

  function build() {
    const t = ctx.currentTime;
    const fade = gain(0.0001, destination);
    fade.gain.setValueAtTime(0.0001, t);
    fade.gain.linearRampToValueAtTime(1, t + 2.5);
    const duck = gain(musicActive ? 0.55 : 1, fade);
    const room = gain(1, duck);
    const streetPan = panner(duck);
    const street = gain(0.6, streetPan);
    const streetLp = filter("lowpass", 2500, 0.5, street);

    // ROOM: tone, hum, the crackle bed
    loop(loopBuffer(ctx, 7.3, 8000, brown(3.5)), filter("lowpass", 480, 0, gain(0.05, room)), t);
    const hum = gain(calm ? 0.7 : 1, room);
    const humLfo = gain(0.25);
    const drift = ctx.createOscillator(); drift.frequency.value = 0.07; drift.connect(humLfo); drift.start(t); track(drift);
    for (const [f, level] of [[50, 0.004], [100, 0.0024], [150, 0.001], [300, 0.0004]]) {
      const o = ctx.createOscillator(); o.frequency.value = f; humLfo.connect(o.frequency); o.connect(gain(level, hum)); o.start(t); track(o);
    }
    const bed = gain(musicActive ? 0.03 : bedLevel, room);
    loop(loopBuffer(ctx, 9.1, 16000, crackle(calm ? 0 : 0.12)), filter("highpass", 350, 0, bed), t);

    // STREET: a distant traffic hush (its own swell), a breeze in the leaves (two gust rates that never line up)
    const hushGain = gain(0.11, streetLp);
    lfo(0.043, 0.035, hushGain.gain, t);
    loop(loopBuffer(ctx, 11.9, 8000, brown(3.5)), filter("lowpass", 320, 0, hushGain), t);
    const breeze = gain(0.03, streetLp);
    lfo(0.031, 0.014, breeze.gain, t);
    lfo(0.083, 0.009, breeze.gain, t);
    loop(loopBuffer(ctx, 5.3, 16000, pink), filter("bandpass", 1800, 0.5, breeze), t);
    // the open air: a high, airy rustle (only heard clearly near the door and outside: the street's low-pass takes it away inside)
    const air = gain(0.022, streetLp);
    lfo(0.057, 0.008, air.gain, t);
    loop(loopBuffer(ctx, 6.7, 22050, pink), filter("highpass", 3200, 0, air), t);

    g = { fade, duck, room, street, streetLp, streetPan, bed };
    planner = createPlanner({ start: t, gapScale: calm ? 1.6 : 1 });
    applyMix(true);
  }

  // where the visitor stands -> the street's level, brightness and side; the room tone's level
  function applyMix(now = false) {
    if (!g) return;
    let listener = null;
    try { listener = getListener?.() || null; } catch { listener = null; }
    const m = streetMix(listener || { inside: 1, x: 0, z: 3 });
    const t = ctx.currentTime, tau = now ? 0.01 : 0.35;
    g.street.gain.setTargetAtTime(m.gain * 0.6, t, tau);
    g.streetLp.frequency.setTargetAtTime(m.cutoff, t, tau);
    g.room.gain.setTargetAtTime(m.room, t, tau);
    if (g.streetPan.pan) g.streetPan.pan.setTargetAtTime(m.pan, t, tau);
  }

  // ------------------------------------------------------------------ one-shots (each frees its nodes when it ends)
  // list[0] is the source that ends last: its end frees every node of the one-shot
  function voice(list) {
    transients++;
    list[0].onended = () => { transients--; for (const n of list) { try { n.disconnect(); } catch { /* noop */ } } };
  }
  function env(node, t, level, attack, dur) {
    node.gain.setValueAtTime(0.0001, t);
    node.gain.linearRampToValueAtTime(level * peak, t + attack);
    node.gain.linearRampToValueAtTime(0.0001, t + dur);
  }
  function sweepPan(to, t, dur, from, end) {
    if (typeof ctx.createStereoPanner !== "function") return { node: to, list: [] };
    const p = ctx.createStereoPanner(); p.connect(to);
    p.pan.setValueAtTime(from, t); p.pan.linearRampToValueAtTime(end, t + dur);
    return { node: p, list: [p] };
  }

  const SHOTS = {
    // a car passing in the street: a band of road noise rising and falling, crossing the stereo field
    car(t, variant) {
      const dur = rnd(3.2, 6) + variant * 0.6;
      const src = ctx.createBufferSource(); src.buffer = getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 0.7;
      const f0 = rnd(170, 260) * (variant === 2 ? 0.75 : 1);   // variant 2: a van, lower
      bp.frequency.setValueAtTime(f0, t); bp.frequency.linearRampToValueAtTime(f0 * 3, t + dur * 0.5); bp.frequency.linearRampToValueAtTime(f0, t + dur);
      const a = ctx.createGain(); env(a, t, rnd(0.035, 0.06), dur * 0.48, dur);
      const side = Math.random() < 0.5 ? -1 : 1, pan = sweepPan(g.streetLp, t, dur, 0.8 * side, -0.8 * side);
      src.connect(bp); bp.connect(a); a.connect(pan.node);
      src.start(t, rnd(0, 1.5), dur + 0.1);
      voice([src, bp, a, ...pan.list]);
    },
    // a scooter: a small two-stroke buzz with a Doppler dip, passing
    scooter(t, variant) {
      const dur = rnd(3.5, 5.5);
      const o = ctx.createOscillator(); o.type = "sawtooth";
      const f = rnd(95, 135) * (variant ? 1.25 : 1);
      o.frequency.setValueAtTime(f * 1.06, t); o.frequency.linearRampToValueAtTime(f * 1.04, t + dur * 0.45); o.frequency.linearRampToValueAtTime(f * 0.92, t + dur * 0.6);
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900;
      const a = ctx.createGain(); env(a, t, rnd(0.008, 0.013), dur * 0.5, dur);
      const side = Math.random() < 0.5 ? -1 : 1, pan = sweepPan(g.streetLp, t, dur, 0.85 * side, -0.85 * side);
      o.connect(lp); lp.connect(a); a.connect(pan.node);
      o.start(t); o.stop(t + dur + 0.05);
      voice([o, lp, a, ...pan.list]);
    },
    // a bicycle bell going by: one, two or three rings of a small inharmonic bell
    bell(t, variant) {
      const rings = variant + 1, f = rnd(2300, 2900), pan = sweepPan(g.streetLp, t, 1.6, rnd(-0.6, 0.6), rnd(-0.6, 0.6));
      const out = ctx.createGain(); out.gain.value = calm ? 0.5 : 1; out.connect(pan.node);
      const list = [];
      for (let r = 0; r < rings; r++) {
        const at = t + r * rnd(0.16, 0.24);
        for (const [ratio, level] of [[1, 0.012], [2.76, 0.006], [5.4, 0.003]]) {
          const o = ctx.createOscillator(); o.frequency.value = f * ratio;
          const a = ctx.createGain(); a.gain.setValueAtTime(0.0001, at); a.gain.linearRampToValueAtTime(level * peak, at + (calm ? 0.02 : 0.004)); a.gain.exponentialRampToValueAtTime(0.0001, at + 0.9 / ratio + 0.3);
          o.connect(a); a.connect(out); o.start(at); o.stop(at + 1.3); list.push(o, a);
        }
      }
      voice([list[list.length - 2], ...list, out, ...pan.list]);   // (the last ring's top partial ends last)
    },
    // sparrows: a few short chirps, each a quick upward or falling sweep; four kinds of phrase
    sparrows(t, variant) {
      const notes = [[2, 0.11], [3, 0.09], [5, 0.07], [1, 0.25]][variant];
      const pan = sweepPan(g.streetLp, t, 1, rnd(-0.7, 0.7), rnd(-0.7, 0.7));
      const o = ctx.createOscillator(); o.type = "sine";
      const a = ctx.createGain(); a.gain.value = 0.0001;
      const level = rnd(0.004, 0.008) * peak;
      let at = t;
      for (let i = 0; i < notes[0]; i++) {
        const len = notes[1] * rnd(0.7, 1.2), f0 = rnd(3000, 4200), up = variant === 3 ? 0.8 : Math.random() < 0.6 ? 1.35 : 0.75;
        o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f0 * up, at + len);
        a.gain.setValueAtTime(0.0001, at); a.gain.linearRampToValueAtTime(level, at + 0.01); a.gain.linearRampToValueAtTime(0.0001, at + len);
        at += len + rnd(0.04, 0.12);
      }
      o.connect(a); a.connect(pan.node); o.start(t); o.stop(at + 0.05);
      voice([o, a, ...pan.list]);
    },
    // swifts: two to four thin, buzzing screams sweeping across overhead
    swifts(t, variant) {
      const birds = variant + 2, list = [];
      let lastSrc = null;
      const out = ctx.createGain(); out.gain.value = 1; out.connect(g.streetLp); list.push(out);
      for (let b = 0; b < birds; b++) {
        const at = t + b * rnd(0.12, 0.35), dur = rnd(0.35, 0.7);
        const src = ctx.createBufferSource(); src.buffer = getNoiseBuffer(ctx);
        const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 9;
        const f = rnd(5200, 7200);
        bp.frequency.setValueAtTime(f, at); bp.frequency.exponentialRampToValueAtTime(f * 0.8, at + dur);
        const am = ctx.createGain(); am.gain.value = 0.5;
        const trill = ctx.createOscillator(); trill.type = "square"; trill.frequency.value = rnd(35, 55);
        const depth = ctx.createGain(); depth.gain.value = 0.5; trill.connect(depth); depth.connect(am.gain);
        const a = ctx.createGain(); env(a, at, rnd(0.018, 0.03), dur * 0.3, dur);
        const side = Math.random() < 0.5 ? -1 : 1, pan = sweepPan(out, at, dur, 0.9 * side, -0.4 * side);
        src.connect(bp); bp.connect(am); am.connect(a); a.connect(pan.node);
        src.start(at, rnd(0, 2), dur + 0.05); trill.start(at); trill.stop(at + dur + 0.05);
        list.push(src, bp, am, trill, depth, a, ...pan.list);
        lastSrc = src;
      }
      voice([lastSrc, ...list]);
    },
    // cicadas in the trees: a pulsing high buzz swelling up, holding and dying away (a summer afternoon, far off)
    cicadas(t, variant) {
      const dur = rnd(6, 12) + variant * 3;
      const src = ctx.createBufferSource(); src.buffer = getNoiseBuffer(ctx); src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = rnd(4300, 5600); bp.Q.value = 4;
      const am = ctx.createGain(); am.gain.value = 0.5;
      const pulse = ctx.createOscillator(); pulse.frequency.value = rnd(28, 46);
      const depth = ctx.createGain(); depth.gain.value = 0.5; pulse.connect(depth); depth.connect(am.gain);
      const a = ctx.createGain(); a.gain.setValueAtTime(0.0001, t); a.gain.linearRampToValueAtTime(rnd(0.006, 0.011) * peak, t + 2);
      a.gain.setValueAtTime(rnd(0.006, 0.011) * peak, t + dur - 2.5); a.gain.linearRampToValueAtTime(0.0001, t + dur);
      const pan = sweepPan(g.streetLp, t, dur, pick([-0.5, 0.5]), rnd(-0.3, 0.3));
      src.connect(bp); bp.connect(am); am.connect(a); a.connect(pan.node);
      src.start(t, rnd(0, 2)); src.stop(t + dur + 0.05); pulse.start(t); pulse.stop(t + dur + 0.05);
      voice([src, bp, am, pulse, depth, a, ...pan.list]);
    },
    // the floor (or a shelf) creaking somewhere in the shop
    creak(t, variant) {
      const dur = rnd(0.5, 1.2) * (variant === 2 ? 1.6 : 1);
      const o = ctx.createOscillator(); o.type = "sawtooth";
      const f = rnd(85, 140) * (variant === 1 ? 1.4 : 1);
      o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * rnd(0.85, 1.2), t + dur);
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = rnd(260, 420); bp.Q.value = 8;
      const a = ctx.createGain(); env(a, t, 0.008, dur * 0.4, dur);
      o.connect(bp); bp.connect(a); a.connect(g.room);
      o.start(t); o.stop(t + dur + 0.05);
      voice([o, bp, a]);
    }
  };

  // one scheduling step: the mix follows the listener, the one-shots due in the next 1.5 s are scheduled on the audio clock
  function pump() {
    if (!running || !planner) return;
    applyMix();
    const now = ctx.currentTime;
    for (const e of planner.due(now + 1.5)) {
      if (transients > 24) continue;              // (a backgrounded tab that caught up: never a pile-up)
      try { SHOTS[e.kind](Math.max(e.at, now + 0.02), e.variant); } catch { /* one lost sound, never a broken bed */ }
    }
  }
  function tick() {
    timer = null;
    if (!running) return;
    pump();
    timer = setTimeout(tick, 400);
  }

  function teardown() {
    if (teardownTimer !== null) { clearTimeout(teardownTimer); teardownTimer = null; }
    if (timer !== null) { clearTimeout(timer); timer = null; }
    for (const node of nodes) {
      try { if (typeof node.stop === "function") node.stop(); } catch { /* not started */ }
      try { node.disconnect(); } catch { /* already */ }
    }
    nodes = []; g = null; planner = null;
  }

  return {
    start() {
      if (running) return;
      teardown();
      running = true;
      build();
      tick();
    },
    stop() {
      if (!running) return;
      running = false;
      if (timer !== null) { clearTimeout(timer); timer = null; }
      if (g) {
        const t = ctx.currentTime;
        g.fade.gain.cancelScheduledValues(t);
        g.fade.gain.setValueAtTime(Math.max(0.0001, g.fade.gain.value), t);
        g.fade.gain.linearRampToValueAtTime(0.0001, t + 0.35);
      }
      teardownTimer = setTimeout(teardown, 500);
    },
    /** Duck the whole bed while the YouTube music plays; the crackle bed then almost disappears. */
    setMusicActive(active) {
      musicActive = !!active;
      if (!running || !g) return;
      const t = ctx.currentTime;
      g.duck.gain.setTargetAtTime(musicActive ? 0.55 : 1, t, 0.6);
      g.bed.gain.setTargetAtTime(musicActive ? 0.03 : bedLevel, t, 0.8);
    },
    /** re-read the listener now (a jump: the intro's door opening, a teleport) */
    refreshMix: () => applyMix(true),
    /** one scheduling step now (an OfflineAudioContext render drives it from ctx.suspend(); the live tick does the same every 400 ms) */
    pump,
    isRunning: () => running,
    stats: () => ({ running, persistent: nodes.length, transients,
      street: g ? { gain: +g.street.gain.value.toFixed(3), cutoff: Math.round(g.streetLp.frequency.value), room: +g.room.gain.value.toFixed(3), pan: +(g.streetPan.pan?.value ?? 0).toFixed(2) } : null }),
    dispose() { running = false; teardown(); }
  };
}
