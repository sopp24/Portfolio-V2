// Synthesized sound effects. No audio files: everything is generated with the Web Audio API,
// so the effects are original and license-free. Every effect is randomized slightly on each play.
// Phase 19 (brief §12.3, "never repetitive"): the handling sounds have several variants (a different gesture, not just another pitch),
// picked so the same variant never plays twice in a row (`createVariantPicker`), with a pitch and a gain jitter on top and a minimum gap
// per sound (a burst of clicks plays once). Provenance: every sound is synthesized here at run time (oscillators and filtered white
// noise from Math.random); no recording, sample or sound library is used (src/audio/README.md).
//
// `createSfx(ctx, out)` works with any BaseAudioContext (live or Offline), which keeps it testable.

const MAX_VOICES = 70;
const rnd = (a, b) => a + Math.random() * (b - a);
const num = (v, fallback) => (Number.isFinite(v) ? v : fallback);
const pos = (v, fallback = 0.0001) => Math.max(0.0001, num(v, fallback));

const noiseCache = new WeakMap();

/** Shared 3 s white-noise buffer per context (also used by ambience.js). */
export function getNoiseBuffer(ctx) {
  let buffer = noiseCache.get(ctx);
  if (buffer) return buffer;
  const length = Math.floor(ctx.sampleRate * 3);
  buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  noiseCache.set(ctx, buffer);
  return buffer;
}

function freq(v, f) {
  const nyquist = v.ctx.sampleRate / 2 - 200;
  return Math.min(nyquist, Math.max(20, num(f, 1000) * v.r));
}

function release(v, nodes) {
  v.count.n++;
  const last = nodes[0];
  last.onended = () => {
    v.count.n--;
    for (const node of nodes) { try { node.disconnect(); } catch { /* already disconnected */ } }
  };
}

/** Filtered noise burst. o: { f, f2, type, q, dur, peak, attack, shape: 'decay'|'swell' } */
function noiseBurst(v, t, o) {
  if (v.count.n > MAX_VOICES) return;
  const { ctx } = v;
  const dur = pos(o.dur, 0.05);
  const peak = pos(num(o.peak, 0.1) * v.g);
  const attack = Math.min(pos(o.attack, 0.003), dur * 0.6);
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = o.type || "bandpass";
  filter.frequency.setValueAtTime(freq(v, o.f), t);
  if (o.f2) filter.frequency.exponentialRampToValueAtTime(freq(v, o.f2), t + dur);
  filter.Q.value = num(o.q, 0.8);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  if (o.shape === "swell") {
    gain.gain.linearRampToValueAtTime(peak, t + dur * 0.45);
    gain.gain.linearRampToValueAtTime(0.0001, t + dur);
  } else {
    gain.gain.linearRampToValueAtTime(peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  src.connect(filter);
  filter.connect(gain);
  gain.connect(v.out);
  src.start(t, rnd(0, 1.4), dur + 0.05);
  release(v, [src, filter, gain]);
}

/** Oscillator tone with exponential decay. o: { f, f2, type, dur, peak, attack, lp } */
function tone(v, t, o) {
  if (v.count.n > MAX_VOICES) return;
  const { ctx } = v;
  const dur = pos(o.dur, 0.2);
  const peak = pos(num(o.peak, 0.1) * v.g);
  const attack = Math.min(pos(o.attack, 0.004), dur * 0.6);
  const osc = ctx.createOscillator();
  osc.type = o.type || "sine";
  osc.frequency.setValueAtTime(freq(v, o.f), t);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(freq(v, o.f2), t + dur);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(peak, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const nodes = [osc, gain];
  if (o.lp) {
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = freq(v, o.lp);
    osc.connect(lp);
    lp.connect(gain);
    nodes.push(lp);
  } else osc.connect(gain);
  gain.connect(v.out);
  osc.start(t);
  osc.stop(t + dur + 0.05);
  release(v, nodes);
}

/** Small metallic bell: inharmonic partials with shorter decay for the upper ones. */
function bell(v, t, o) {
  const ratios = o.ratios || [1, 2.76, 5.4];
  const amps = [1, 0.5, 0.22];
  ratios.forEach((ratio, i) => {
    tone(v, t, { f: o.f * ratio, dur: o.dur / (1 + i * 0.7), peak: o.peak * amps[i % 3], attack: 0.002 });
  });
}

function rustle(v, t, count, span, o) {
  for (let i = 0; i < count; i++) {
    noiseBurst(v, t + rnd(0, span), {
      type: "bandpass", f: rnd(o.lo, o.hi), q: rnd(0.5, 2.5), dur: rnd(0.02, 0.09),
      peak: o.peak * rnd(0.3, 1), attack: 0.004
    });
  }
}

function thud(v, t, size = 1) {
  tone(v, t, { f: 95, f2: 50, dur: 0.18, peak: 0.34 * size, attack: 0.003 });
  noiseBurst(v, t, { type: "lowpass", f: 320, q: 0.6, dur: 0.09, peak: 0.2 * size, attack: 0.002 });
}

const DEFS = {
  hover(v, t) {
    noiseBurst(v, t, { type: "highpass", f: 5200, q: 0.7, dur: 0.03, peak: 0.05, attack: 0.002 });
  },
  // (v.k = the variant, 0..VARIANTS[name]-1)
  click(v, t) {
    if (v.k === 1) {        // a softer, lower switch
      tone(v, t, { f: 1250, f2: 700, dur: 0.05, peak: 0.1, attack: 0.001 });
      noiseBurst(v, t, { type: "bandpass", f: 2400, q: 1.4, dur: 0.022, peak: 0.11, attack: 0.001 });
    } else if (v.k === 2) { // a click and its little rebound
      tone(v, t, { f: 2000, f2: 1100, dur: 0.035, peak: 0.1, attack: 0.001 });
      noiseBurst(v, t, { type: "bandpass", f: 3600, q: 1.2, dur: 0.016, peak: 0.1, attack: 0.001 });
      noiseBurst(v, t + rnd(0.022, 0.034), { type: "bandpass", f: 3000, q: 1.4, dur: 0.012, peak: 0.045, attack: 0.001 });
    } else {
      tone(v, t, { f: 1800, f2: 900, dur: 0.045, peak: 0.12, attack: 0.001 });
      noiseBurst(v, t, { type: "bandpass", f: 3200, q: 1.2, dur: 0.02, peak: 0.12, attack: 0.001 });
    }
  },
  // a record pulled out of its crate: the sleeve scraping past its neighbours, then the small knock of the stack settling
  "vinyl-pull"(v, t) {
    if (v.k === 1) {        // a quick pull that catches halfway
      noiseBurst(v, t, { type: "bandpass", f: 600, f2: 1600, q: 1.1, dur: 0.16, peak: 0.3, shape: "swell" });
      noiseBurst(v, t + 0.17, { type: "bandpass", f: 1600, f2: 3200, q: 1.1, dur: 0.2, peak: 0.3, shape: "swell" });
      noiseBurst(v, t + 0.16, { type: "highpass", f: 4200, dur: 0.012, peak: 0.07 });
      thud(v, t + 0.36, 0.55);
    } else if (v.k === 2) { // slow and careful, a brush of card against card
      noiseBurst(v, t, { type: "bandpass", f: 700, f2: 2200, q: 1, dur: 0.5, peak: 0.26, shape: "swell" });
      rustle(v, t + 0.08, 3, 0.36, { lo: 1800, hi: 3800, peak: 0.12 });
      thud(v, t + 0.46, 0.6);
    } else {
      noiseBurst(v, t, { type: "bandpass", f: 800, f2: 2800, q: 1.1, dur: 0.38, peak: 0.34, shape: "swell" });
      for (let i = 0; i < 3; i++) noiseBurst(v, t + rnd(0.05, 0.3), { type: "highpass", f: 4000, dur: 0.012, peak: 0.08 });
      thud(v, t + 0.34, 0.7);
    }
  },
  "vinyl-return"(v, t) {
    if (v.k === 1) {        // dropped back in briskly
      noiseBurst(v, t, { type: "bandpass", f: 3000, f2: 900, q: 1.1, dur: 0.26, peak: 0.3, shape: "swell" });
      noiseBurst(v, t + 0.12, { type: "highpass", f: 4200, dur: 0.012, peak: 0.06 });
      thud(v, t + 0.24, 1);
    } else if (v.k === 2) { // slid home slowly, the neighbours rattle a little
      noiseBurst(v, t, { type: "bandpass", f: 2400, f2: 700, q: 1, dur: 0.42, peak: 0.26, shape: "swell" });
      thud(v, t + 0.4, 0.8);
      rustle(v, t + 0.42, 2, 0.08, { lo: 1400, hi: 2600, peak: 0.07 });
    } else {
      noiseBurst(v, t, { type: "bandpass", f: 2800, f2: 800, q: 1.1, dur: 0.34, peak: 0.3, shape: "swell" });
      thud(v, t + 0.3, 0.9);
    }
  },
  flip(v, t) {
    const fast = v.k === 1 ? 0.75 : 1;
    noiseBurst(v, t, { type: "bandpass", f: 500, f2: 2400, q: 0.9, dur: 0.14 * fast, peak: 0.34, shape: "swell" });
    noiseBurst(v, t + 0.12 * fast, { type: "bandpass", f: 2400, f2: 700, q: 0.9, dur: 0.15 * fast, peak: 0.28, shape: "swell" });
    if (v.k === 2) noiseBurst(v, t + 0.27, { type: "lowpass", f: 900, q: 0.8, dur: 0.035, peak: 0.14 });   // lands on the palm
    else noiseBurst(v, t + 0.27 * fast, { type: "bandpass", f: 2200, q: 1.5, dur: 0.02, peak: 0.16 });
  },
  "sleeve-open"(v, t) {
    rustle(v, t, v.k === 1 ? 5 : 8, v.k === 1 ? 0.5 : 0.7, { lo: 1500, hi: v.k === 1 ? 3600 : 4200, peak: 0.34 });
    noiseBurst(v, t, { type: "bandpass", f: v.k === 1 ? 520 : 420, f2: 300, q: 1.4, dur: v.k === 1 ? 0.3 : 0.38, peak: 0.26, shape: "swell" });
  },
  "sleeve-close"(v, t) {
    const end = v.k === 1 ? 0.3 : v.k === 2 ? 0.48 : 0.4;
    rustle(v, t, v.k === 2 ? 6 : 5, end - 0.02, { lo: 1400, hi: 3600, peak: 0.3 });
    noiseBurst(v, t + end, { type: "bandpass", f: v.k === 1 ? 850 : 700, q: 1.2, dur: 0.05, peak: 0.26 });
  },
  "disc-slide"(v, t) {
    const long = v.k === 1 ? 0.75 : 0.55;
    noiseBurst(v, t, { type: "bandpass", f: v.k === 1 ? 1700 : 2000, f2: 4500, q: 0.8, dur: long, peak: 0.2, shape: "swell" });
    noiseBurst(v, t + 0.04, { type: "highpass", f: 6500, dur: long - 0.05, peak: 0.07, shape: "swell" });
    rustle(v, t, 4, long - 0.1, { lo: 2500, hi: 5000, peak: 0.1 });
  },
  // a record placed on a deck and the needle set down (the turntable, the shopkeeper changing the record and his needle gesture)
  "needle-drop"(v, t) {
    let at = t;
    if (v.k === 1) { DEFS.tonearm(v, t); at = t + rnd(0.14, 0.2); }   // the cueing lever first, then the arm comes down
    const soft = v.k === 2 ? 0.65 : 1;
    tone(v, at, { f: 72, f2: 40, dur: 0.28, peak: 0.42 * soft, attack: 0.003 });
    noiseBurst(v, at, { type: "lowpass", f: 220, dur: 0.22, peak: 0.25 * soft, attack: 0.002 });
    const pops = Math.floor(v.k === 2 ? rnd(20, 28) : rnd(12, 20));
    for (let i = 0; i < pops; i++) {
      noiseBurst(v, at + 0.06 + rnd(0, 0.7), { type: "bandpass", f: rnd(2200, 4200), q: 1.2, dur: rnd(0.004, 0.012), peak: rnd(0.05, 0.22) * (v.k === 2 ? 0.7 : 1), attack: 0.001 });
    }
    if (v.k === 2) noiseBurst(v, at + rnd(0.25, 0.5), { type: "bandpass", f: 3000, q: 1, dur: 0.01, peak: 0.24, attack: 0.001 });   // one louder pop
    noiseBurst(v, at + 0.1, { type: "lowpass", f: 130, dur: 1.1, peak: 0.12, shape: "swell" });
  },
  // the small mechanical noise of the tonearm: the cueing lever, the arm lifted off its rest
  tonearm(v, t) {
    const f = v.k === 1 ? 1100 : v.k === 2 ? 1600 : 1350;
    tone(v, t, { f, f2: f * 0.55, dur: 0.03, peak: 0.08, attack: 0.001 });
    noiseBurst(v, t, { type: "bandpass", f: f * 2.1, q: 1.6, dur: 0.014, peak: 0.1, attack: 0.001 });
    noiseBurst(v, t + rnd(0.045, 0.07), { type: "lowpass", f: 480, q: 0.7, dur: 0.05, peak: 0.08, attack: 0.002 });   // the lever's damped travel
    if (v.k === 2) noiseBurst(v, t + rnd(0.1, 0.13), { type: "bandpass", f: 2600, q: 1.5, dur: 0.01, peak: 0.05, attack: 0.001 });
  },
  "door-open"(v, t) {
    tone(v, t, { f: 900, f2: 420, dur: 0.03, peak: 0.14, attack: 0.001 });
    noiseBurst(v, t, { type: "bandpass", f: 1500, q: 1.5, dur: 0.03, peak: 0.3 });
    noiseBurst(v, t + 0.06, { type: "bandpass", f: 1100, q: 1.5, dur: 0.04, peak: 0.26 });
    const strikes = Math.floor(rnd(4, 6));
    let at = t + 0.14;
    for (let i = 0; i < strikes; i++) {
      bell(v, at, { f: rnd(2300, 3300), dur: Math.max(0.3, 0.9 - i * 0.12), peak: 0.1 * (1 - i * 0.1), ratios: [1, 2.7, 5.2] });
      at += rnd(0.07, 0.14);
    }
  },
  "door-close"(v, t) {
    thud(v, t, 1);
    noiseBurst(v, t, { type: "bandpass", f: 900, q: 1, dur: 0.05, peak: 0.24 });
    bell(v, t + 0.05, { f: rnd(2400, 3000), dur: 0.35, peak: 0.05, ratios: [1, 2.7, 5.2] });
    bell(v, t + 0.14, { f: rnd(2600, 3200), dur: 0.25, peak: 0.03, ratios: [1, 2.7, 5.2] });
  },
  "neon-on"(v, t) {
    const ticks = [0, 0.08, 0.15, 0.3, 0.38, 0.5];
    for (const dt of ticks) {
      noiseBurst(v, t + dt, { type: "highpass", f: 3000, dur: 0.015, peak: 0.28, attack: 0.001 });
      tone(v, t + dt, { f: 100, type: "sawtooth", dur: 0.045, peak: 0.07, lp: 500, attack: 0.002 });
    }
    // Rising buzz that settles into a faint steady hum, then fades (the ambience takes over).
    const { ctx } = v;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = freq(v, 100);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = freq(v, 520);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.setValueAtTime(0.0001, t + 0.55);
    gain.gain.linearRampToValueAtTime(pos(0.04 * v.g), t + 0.72);
    gain.gain.exponentialRampToValueAtTime(pos(0.012 * v.g), t + 1.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(v.out);
    osc.start(t + 0.5);
    osc.stop(t + 1.55);
    release(v, [osc, lp, gain]);
  },
  "lights-on"(v, t) {
    tone(v, t, { f: 140, f2: 70, dur: 0.12, peak: 0.28, attack: 0.002 });
    noiseBurst(v, t, { type: "bandpass", f: 2500, q: 1.2, dur: 0.02, peak: 0.28 });
    for (const dt of [0.1, 0.2, 0.28]) {
      noiseBurst(v, t + dt, { type: "highpass", f: 3500, dur: 0.012, peak: 0.2 });
      tone(v, t + dt, { f: 100, type: "sawtooth", dur: 0.06, peak: 0.09, lp: 600 });
    }
    tone(v, t + 0.36, { f: 100, type: "sawtooth", dur: 0.7, peak: 0.05, lp: 480, attack: 0.1 });
  },
  register(v, t) {
    noiseBurst(v, t, { type: "bandpass", f: 3000, q: 1.5, dur: 0.04, peak: 0.34 });
    tone(v, t + 0.03, { f: 220, f2: 120, dur: 0.09, peak: 0.2 });
    if (v.k === 1) {        // the drawer first, the bell when it is fully out
      noiseBurst(v, t + 0.06, { type: "lowpass", f: 650, f2: 1400, q: 0.8, dur: 0.3, peak: 0.3, shape: "swell" });
      bell(v, t + 0.34, { f: 2050, dur: 0.85, peak: 0.11, ratios: [1, 1.5, 2.76] });
      thud(v, t + 0.36, 0.55);
    } else {
      noiseBurst(v, t + 0.12, { type: "lowpass", f: 700, f2: 1500, q: 0.8, dur: 0.26, peak: 0.3, shape: "swell" });
      bell(v, t + 0.1, { f: 2200, dur: 0.9, peak: 0.12, ratios: [1, 1.5, 2.76] });
      thud(v, t + 0.4, 0.5);
    }
  },
  "cat-tap"(v, t) {
    const f = v.k === 1 ? rnd(3000, 3200) : v.k === 2 ? rnd(2450, 2600) : rnd(2700, 2900);
    tone(v, t, { f: 3200, dur: 0.04, peak: 0.12, attack: 0.001 });
    bell(v, t, { f, dur: v.k === 1 ? 0.24 : 0.32, peak: 0.07, ratios: [1, 2.4, 4.6] });
    if (v.k === 2) { tone(v, t + 0.09, { f: 3000, dur: 0.03, peak: 0.06, attack: 0.001 }); bell(v, t + 0.09, { f: f * 1.02, dur: 0.22, peak: 0.035, ratios: [1, 2.4, 4.6] }); }
  },
  // an object handled (picked up, turned in the hand, put down): a light knock of plastic or wood, a short slide, the set-down
  handle(v, t) {
    const body = v.k === 1 ? 420 : v.k === 2 ? 260 : 340;
    noiseBurst(v, t, { type: "lowpass", f: body * 2, q: 0.8, dur: 0.04, peak: 0.16, attack: 0.002 });
    tone(v, t, { f: body, f2: body * 0.6, dur: 0.05, peak: 0.08, attack: 0.002 });
    noiseBurst(v, t + 0.05, { type: "bandpass", f: 1600, f2: v.k === 2 ? 2600 : 3400, q: 0.9, dur: v.k === 1 ? 0.12 : 0.18, peak: 0.08, shape: "swell" });
    const down = t + (v.k === 1 ? rnd(0.2, 0.26) : rnd(0.28, 0.38));
    noiseBurst(v, down, { type: "lowpass", f: body * 2.4, q: 0.8, dur: 0.035, peak: 0.13, attack: 0.002 });
    tone(v, down, { f: body * 1.1, f2: body * 0.7, dur: 0.045, peak: 0.06, attack: 0.002 });
  },
  secret(v, t) {
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((f, i) => {
      const at = t + i * 0.14;
      tone(v, at, { f, dur: 1.1, peak: 0.12, attack: 0.006 });
      tone(v, at, { f: f * 2, type: "triangle", dur: 0.7, peak: 0.04, attack: 0.006 });
    });
    tone(v, t + 0.42, { f: 1046.5, dur: 1.0, peak: 0.05, attack: 0.01 });
  },
  paper(v, t) {
    if (v.k === 1) {        // one crisp sheet lifted
      noiseBurst(v, t, { type: "bandpass", f: 2500, f2: 5000, q: 0.9, dur: 0.16, peak: 0.2, shape: "swell" });
      rustle(v, t + 0.1, 2, 0.12, { lo: 3000, hi: 5200, peak: 0.16 });
    } else if (v.k === 2) { // a softer shuffle
      rustle(v, t, 6, 0.4, { lo: 1500, hi: 3500, peak: 0.2 });
    } else rustle(v, t, 4, 0.32, { lo: 2200, hi: 5200, peak: 0.28 });
  },
  // phase 10: a customer's paper speech bubble unfolds (a soft paper flick and a tiny low "pop" of card), and turns to the next line
  bubble(v, t) {
    noiseBurst(v, t, { type: "bandpass", f: 2600, f2: 4200, q: 0.8, dur: 0.11, peak: 0.13, shape: "swell" });
    rustle(v, t + 0.05, 2, 0.06, { lo: 3200, hi: 5200, peak: 0.07 });
    tone(v, t + 0.01, { f: 420, f2: 300, dur: 0.06, peak: 0.035, attack: 0.002 });
  },
  "bubble-next"(v, t) {
    noiseBurst(v, t, { type: "bandpass", f: 3000, f2: 4600, q: 0.9, dur: 0.07, peak: 0.07, shape: "swell" });
  },
  page(v, t) {
    const d = v.k === 1 ? 0.26 : v.k === 2 ? 0.12 : 0.18;   // a slow turn, a quick flick
    noiseBurst(v, t, { type: "bandpass", f: 2000, f2: 4500, q: 0.9, dur: d, peak: 0.28, shape: "swell" });
    rustle(v, t + d * 0.66, v.k === 2 ? 2 : 3, 0.12, { lo: 3000, hi: 5500, peak: 0.12 });
    if (v.k === 1) noiseBurst(v, t + d + 0.02, { type: "bandpass", f: 3800, q: 1.6, dur: 0.012, peak: 0.1, attack: 0.001 });   // the page snaps flat
  },
  "chat-open"(v, t) {
    noiseBurst(v, t, { type: "bandpass", f: 3500, q: 1.5, dur: 0.012, peak: 0.12 });
    bell(v, t, { f: 1760, dur: 0.7, peak: 0.12, ratios: [1, 2.76, 4.2] });
  },
  "chat-message"(v, t) {
    noiseBurst(v, t, { type: "bandpass", f: 2500, q: 1.4, dur: 0.015, peak: 0.2 });
    tone(v, t, { f: 600, f2: 300, dur: 0.03, peak: 0.07, attack: 0.001 });
  },
  error(v, t) {
    tone(v, t, { f: 90, f2: 60, dur: 0.22, peak: 0.24, attack: 0.004 });
    noiseBurst(v, t, { type: "lowpass", f: 250, dur: 0.1, peak: 0.14 });
  },
  // phase 12, game feel: very soft footsteps (a heel, then the sole) on the cement tiles, the lounge rug and the entrance mat; the shop bell
  // at the door; the customers' and the shopkeeper's small sounds (a record flipped in a crate, a sleeve pulled out), played quiet and
  // panned by distance (footsteps.js spatial)
  "step-tile"(v, t) {
    noiseBurst(v, t, { type: "lowpass", f: rnd(700, 950), q: 0.7, dur: rnd(0.045, 0.06), peak: 0.05, attack: 0.002 });
    tone(v, t, { f: rnd(105, 125), f2: 70, dur: 0.06, peak: 0.022, attack: 0.002 });
    noiseBurst(v, t + rnd(0.035, 0.05), { type: "bandpass", f: rnd(2600, 3400), q: 1.1, dur: 0.025, peak: 0.012, attack: 0.002 });
  },
  "step-rug"(v, t) {
    noiseBurst(v, t, { type: "lowpass", f: rnd(300, 380), q: 0.6, dur: rnd(0.07, 0.09), peak: 0.045, attack: 0.006 });
    tone(v, t, { f: 85, f2: 55, dur: 0.07, peak: 0.014, attack: 0.004 });
  },
  "step-mat"(v, t) {
    noiseBurst(v, t, { type: "lowpass", f: 560, q: 0.6, dur: 0.065, peak: 0.06, attack: 0.003 });
    rustle(v, t + 0.01, 3, 0.06, { lo: 1600, hi: 3200, peak: 0.03 });
  },
  "shop-bell"(v, t) {
    const strikes = Math.floor(rnd(2, 4));
    let at = t;
    for (let i = 0; i < strikes; i++) {
      bell(v, at, { f: rnd(2500, 2900), dur: Math.max(0.35, 0.8 - i * 0.15), peak: 0.055 * (1 - i * 0.2), ratios: [1, 2.7, 5.2] });
      at += rnd(0.09, 0.15);
    }
  },
  "crate-flip"(v, t) {
    const n = Math.floor(rnd(2, 4)) + (v.k === 2 ? 1 : 0);
    const lo = v.k === 1 ? 1100 : 1400, hi = v.k === 1 ? 2000 : 2400, step = v.k === 2 ? [0.07, 0.1] : [0.09, 0.14];
    for (let i = 0; i < n; i++) {
      const at = t + i * rnd(step[0], step[1]);
      noiseBurst(v, at, { type: "bandpass", f: rnd(lo, hi), q: 1.1, dur: rnd(0.025, 0.04), peak: 0.09, attack: 0.002 });
      noiseBurst(v, at + 0.012, { type: "lowpass", f: 420, dur: 0.03, peak: 0.04, attack: 0.002 });
    }
  },
  "sleeve-rustle"(v, t) {
    const d = v.k === 1 ? 0.22 : v.k === 2 ? 0.4 : 0.3;
    noiseBurst(v, t, { type: "bandpass", f: v.k === 2 ? 750 : 900, f2: 2600, q: 1, dur: d, peak: 0.1, shape: "swell" });
    rustle(v, t + 0.05, v.k === 2 ? 4 : 3, d * 0.75, { lo: 2200, hi: 4200, peak: 0.04 });
  },
  zoom(v, t) {
    noiseBurst(v, t, { type: "bandpass", f: 700, f2: 1200, q: 0.8, dur: 0.25, peak: 0.07, shape: "swell" });
  }
};

export const SFX_NAMES = Object.keys(DEFS);

// phase 19: how many variants each sound has (the others have one, still jittered), and the minimum gap between two plays of a sound
export const VARIANTS = {
  click: 3, "vinyl-pull": 3, "vinyl-return": 3, flip: 3, "sleeve-open": 2, "sleeve-close": 3, "disc-slide": 2, "needle-drop": 3, tonearm: 3,
  register: 2, "cat-tap": 3, handle: 3, paper: 3, page: 3, "crate-flip": 3, "sleeve-rustle": 3
};
export const MIN_GAP = {
  hover: 0.07, "chat-message": 0.03, "step-tile": 0.12, "step-rug": 0.12, "step-mat": 0.12, "shop-bell": 1.5, "crate-flip": 0.4, "sleeve-rustle": 0.6,
  click: 0.06, "vinyl-pull": 0.3, "vinyl-return": 0.3, flip: 0.18, "sleeve-open": 0.25, "sleeve-close": 0.25, "disc-slide": 0.35,
  "needle-drop": 0.9, tonearm: 0.35, register: 1, "cat-tap": 0.2, handle: 0.3, paper: 0.18, page: 0.25, secret: 1, "door-open": 0.6,
  "door-close": 0.6, "chat-open": 0.3, bubble: 0.08, error: 0.2, zoom: 0.15
};
export const DEFAULT_GAP = 0.025;
export const JITTER = { gain: [0.86, 1.08], rate: [0.94, 1.06] };

/**
 * The variant picker (pure: `rng` and `now` are given). pick(name, count, now, gap) returns the variant to play, never the one played last
 * for that name (when it has more than one), or -1 while the minimum gap since the last play of that name has not passed (a refused play
 * does not restart the gap).
 */
export function createVariantPicker({ rng = Math.random } = {}) {
  const lastVariant = new Map();
  const lastTime = new Map();
  return {
    pick(name, count = 1, now = 0, gap = 0) {
      const t0 = lastTime.get(name);
      if (t0 !== undefined && now - t0 < gap) return -1;
      lastTime.set(name, now);
      const n = Math.max(1, Math.floor(count) || 1);
      if (n === 1) { lastVariant.set(name, 0); return 0; }
      const prev = lastVariant.get(name);
      let k = Math.min(n - 1, Math.floor(rng() * (prev === undefined ? n : n - 1)));
      if (prev !== undefined && k >= prev) k = (k + 1) % n;
      lastVariant.set(name, k);
      return k;
    },
    last: (name) => lastVariant.get(name),
    reset() { lastVariant.clear(); lastTime.clear(); }
  };
}
// phase 12: opts.pan (-1..1) routes a sound through one of a few shared stereo panners (quantised: no node per sound)
const PAN_STEPS = [-0.8, -0.45, -0.15, 0.15, 0.45, 0.8];

export function createSfx(ctx, out) {
  const count = { n: 0 };
  const picker = createVariantPicker();
  let panners = null;
  function pannedOut(pan) {
    if (!Number.isFinite(pan) || Math.abs(pan) < 0.08 || typeof ctx.createStereoPanner !== "function") return out;
    if (!panners) {
      panners = PAN_STEPS.map((p) => { const node = ctx.createStereoPanner(); node.pan.value = p; node.connect(out); return node; });
    }
    let best = 0;
    for (let i = 1; i < PAN_STEPS.length; i++) if (Math.abs(PAN_STEPS[i] - pan) < Math.abs(PAN_STEPS[best] - pan)) best = i;
    return panners[best];
  }

  function play(name, opts = {}) {
    const def = DEFS[name];
    if (!def || !ctx || !out) return false;
    try {
      const now = ctx.currentTime;
      const k = picker.pick(name, VARIANTS[name] || 1, now, MIN_GAP[name] ?? DEFAULT_GAP);
      if (k < 0) return false;
      const v = {
        ctx, out: pannedOut(opts.pan), count, k,
        g: pos(num(opts.gain, 1), 1) * rnd(JITTER.gain[0], JITTER.gain[1]),
        r: pos(num(opts.rate, 1), 1) * rnd(JITTER.rate[0], JITTER.rate[1])
      };
      def(v, now + 0.005);
      return true;
    } catch (error) {
      return false;
    }
  }

  return { play, has: (name) => name in DEFS, names: SFX_NAMES, lastVariant: (name) => picker.last(name) };
}
