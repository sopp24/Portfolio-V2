// Adaptive quality governor, aiming at 60 fps. Pure logic (no three.js, no DOM), so it can be unit-tested with simulated frame times
// (tests/governor.test.mjs). world.js feeds it every frame's delta and applies its decisions.
//
// The average frame time is sampled over 1 s windows (the first seconds after a (re)build only warm up: shader compile). An optional
// EFFECT (the painting filter, phase 12) is the first lever, resolution the second (dynamic resolution between `floor` and the tier's
// cap), the tier the third:
//   * any slow window (> 18.5 ms) while the effect is on turns it off and waits a window (it is the most expensive optional pass and the
//     least needed: the painted textures and lightmaps carry the look without it);
//   * the effect comes back last, when the resolution is back at its cap and 4 more windows were good: a PROBE like the ratio's (back
//     off if the next window is slow: 20 s, 40 s, ... up to 160 s);
//   * a window under ~54 fps (> 18.5 ms) lowers the pixel ratio by 10 %, under ~33 fps (> 30 ms) by 20 %;
//   * a window under ~21 fps (> 48 ms) steps the tier down at once (resolution alone will not rescue such a device);
//   * at the resolution floor, two windows under ~45 fps (> 22 ms) step the tier down (high -> medium -> low);
//   * on the lowest tier at the floor, three windows under ~30 fps (> 33.5 ms) report the performance floor ONCE (the app may offer the
//     2D collection and the text version; it never switches by itself);
//   * headroom cannot be measured on a v-synced display (a 60 Hz screen never reports less than 16.7 ms), so after 4 good windows the ratio
//     PROBES 7 % up; if the next window is slow it goes back and the next probe waits (20 s, then 40 s, ... up to 160 s);
//   * a steady ~33.3 ms with almost no jitter is ambiguous: a browser that caps rAF at 30 fps (battery saver), or a GPU-bound frame that
//     always just misses the 60 Hz refresh. One window at the resolution floor tells them apart: if it still shows ~33.3 ms it is a cap
//     (the ratio goes back and the cap is remembered until the pattern changes), otherwise it was load and the governor carries on.
export const GOVERNOR = {
  window: 1, warmup: 2.5, floor: .6,
  slowMs: 18.5, verySlowMs: 30, tierMs: 22, severeMs: 48, floorMs: 33.5,
  probeGain: 1.07, goodWindows: 4, backoff: 20, maxBackoff: 160
};

/**
 * @param {object} io
 *   getRatio(): current pixel ratio; getCap(): the tier's ratio cap; setRatio(r): apply a ratio (clamped by the caller's renderer);
 *   canStepDown(): a cheaper tier exists; stepDown(): switch to it (the caller resets its ratio to the new cap and calls reset());
 *   onFloor({ ratio, frameMs }): the lowest tier at the floor is still too slow (called at most once).
 *   Optional, the effect lever: effectOn(): the effect is running; canDisableEffect(): it can be turned off; disableEffect();
 *   canEnableEffect(): it was turned off by the governor and can come back; enableEffect().
 */
export function createGovernor(io, options = {}) {
  const G = { ...GOVERNOR, ...options };
  const s = { acc: 0, sq: 0, frames: 0, cooldown: G.warmup, clock: 0, slow: 0, verySlow: 0, good: 0, probe: null, upBlockedUntil: 0, backoff: G.backoff, floorSent: false, capCheck: null, capped: false };
  const clampRatio = (r) => Math.max(G.floor, Math.min(io.getCap(), r));
  const change = (r) => { const next = clampRatio(r); if (Math.abs(next - io.getRatio()) < .01) return false; io.setRatio(next); return true; };

  function decide(avg, jitter) {
    const steady30 = avg > 31.5 && avg < 35 && jitter < 1.2;
    if (s.capCheck) {
      const { from } = s.capCheck;
      s.capCheck = null;
      if (steady30) { change(from); s.capped = true; s.slow = s.verySlow = s.good = 0; return "capped"; }
      change(from * .8); s.cooldown = 1; return "ratio-down";   // it was load: carry on from one notch below where it started
    }
    if (s.probe?.effect && avg > G.slowMs) {
      io.disableEffect();
      s.probe = null; s.upBlockedUntil = s.clock + s.backoff; s.backoff = Math.min(G.maxBackoff, s.backoff * 2);
      s.good = 0; s.cooldown = 1.5;
      return "effect-back";
    }
    if (avg > G.slowMs && !s.capped && io.effectOn?.() && io.canDisableEffect?.()) {
      io.disableEffect(); s.good = 0; s.cooldown = 1;
      return "effect-off";
    }
    if (steady30 && s.capped) return "capped";
    if (!steady30) s.capped = false;
    if (steady30 && !s.probe && io.getRatio() > G.floor + .01) {
      s.capCheck = { from: io.getRatio() };
      change(G.floor);
      return "cap-check";
    }
    const atFloor = io.getRatio() <= G.floor + .01;
    if (s.probe && avg > G.slowMs) {
      change(s.probe.from);
      s.probe = null; s.upBlockedUntil = s.clock + s.backoff; s.backoff = Math.min(G.maxBackoff, s.backoff * 2);
      s.cooldown = 1.5;
      return "probe-back";
    }
    if (avg > G.slowMs) {
      s.good = 0;
      if (avg > G.severeMs && io.canStepDown()) { io.stepDown(); return "tier"; }
      if (!atFloor) { change(io.getRatio() * (avg > G.verySlowMs ? .8 : .9)); s.cooldown = 1; return "ratio-down"; }
      s.slow = avg > G.tierMs ? s.slow + 1 : 0;
      s.verySlow = avg > G.floorMs ? s.verySlow + 1 : 0;
      if (io.canStepDown() && s.slow >= 2) { s.slow = 0; io.stepDown(); return "tier"; }
      if (!io.canStepDown() && s.verySlow >= 3 && !s.floorSent) { s.floorSent = true; io.onFloor({ ratio: io.getRatio(), frameMs: Math.round(avg) }); return "floor"; }
      return "slow";
    }
    s.slow = s.verySlow = 0;
    if (s.probe) { s.probe = null; s.backoff = G.backoff; }   // the probe held: keep it
    s.good++;
    if (s.good >= G.goodWindows && io.getRatio() < io.getCap() - .01 && s.clock >= s.upBlockedUntil) {
      const from = io.getRatio();
      if (change(from * G.probeGain)) { s.probe = { from }; s.good = 0; s.cooldown = .5; return "probe-up"; }
    }
    if (s.good >= G.goodWindows && io.getRatio() >= io.getCap() - .01 && s.clock >= s.upBlockedUntil && io.canEnableEffect?.()) {
      io.enableEffect(); s.probe = { effect: true }; s.good = 0; s.cooldown = .5;
      return "effect-probe";
    }
    return "ok";
  }

  return {
    /** feed one frame (seconds); returns the decision taken at the end of a window, else null */
    sample(dt) {
      const ms = dt * 1000;
      s.acc += ms; s.sq += ms * ms; s.frames++;
      s.cooldown -= dt; s.clock += dt;
      if (s.acc < G.window * 1000) return null;
      const avg = s.acc / s.frames;
      const jitter = Math.sqrt(Math.max(0, s.sq / s.frames - avg * avg));
      s.acc = 0; s.sq = 0; s.frames = 0;
      if (s.cooldown > 0) return "warmup";
      return decide(avg, jitter);
    },
    /** after a tier change or a rebuild: warm up again, forget streaks and probes (the performance-floor report stays sent) */
    reset() { s.acc = s.sq = s.frames = 0; s.cooldown = G.warmup; s.slow = s.verySlow = s.good = 0; s.probe = null; s.capCheck = null; },
    state: () => ({ ...s })
  };
}
