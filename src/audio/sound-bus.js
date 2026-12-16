// Phase 12: a tiny sound bus. Scene code (walk.js footsteps and the door bell, people.js the customers' small sounds) never holds the
// audio engine: it dispatches a window event, and the app plays it through the engine (which already respects the sound toggles, the
// mute and the master volume). `ambient` sounds (footsteps, the customers' record flips) are left out when the visitor prefers reduced
// motion: they only add busyness. The HUD listens too (the first-visit tips advance on the first footsteps).
export const SOUND_EVENT = "sidea:sound";

export function emitSound(name, opts = null) {
  try { globalThis.dispatchEvent?.(new CustomEvent(SOUND_EVENT, { detail: { name, ...(opts || {}) } })); } catch { /* no DOM (tests) */ }
}

/** play(name, { gain, pan, rate }) for every sound event; returns the unsubscribe function. */
export function listenSounds(play, { reducedMotion = false } = {}) {
  const onSound = (e) => {
    const d = e?.detail;
    if (!d || typeof d.name !== "string") return;
    if (d.ambient && reducedMotion) return;
    try { play(d.name, { gain: d.gain, pan: d.pan, rate: d.rate }); } catch { /* never blocks */ }
  };
  try { globalThis.addEventListener?.(SOUND_EVENT, onSound); } catch { return () => {}; }
  return () => { try { globalThis.removeEventListener?.(SOUND_EVENT, onSound); } catch { /* noop */ } };
}
