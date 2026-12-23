// Phase 19: the pure parts of the shop's soundscape (no audio, no DOM: tested in tests/ambience.test.mjs).
//  - createPlanner: when the sparse one-shots happen (a car, a scooter, a bicycle bell, sparrows, swifts, cicadas outside; a creak of
//    the floor inside). Each kind keeps its own random gap; any two one-shots are at least GLOBAL_GAP apart; the same sound (kind +
//    variant) never plays twice in a row, so even the commonest one never repeats itself back to back;
//  - streetMix: how the street sounds where the visitor stands: clear in the street (the intro), louder and brighter near the open door,
//    muffled and low deep in the shop, panned toward the door;
//  - busGains: the engine's bus levels from the switches (music, effects and the shop's sound are independent), the volume slider and
//    the tab's visibility.
// No imports: this module (and ambience.js) load only after the visitor opts in to sound.

// gap: [min, max] seconds to the next one of that kind; variants: how many different versions it has (ambience.js draws them);
// street: heard through the door (the street bus: muffled inside) or in the room
export const ONE_SHOTS = {
  car: { gap: [11, 28], variants: 3, street: true },
  scooter: { gap: [55, 120], variants: 2, street: true },
  bell: { gap: [110, 240], variants: 3, street: true },
  sparrows: { gap: [7, 20], variants: 4, street: true },
  swifts: { gap: [28, 70], variants: 3, street: true },
  cicadas: { gap: [45, 110], variants: 2, street: true },
  creak: { gap: [22, 60], variants: 3, street: false }
};
export const GLOBAL_GAP = 1.6;

const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * createPlanner({ rng, kinds, start, gapScale }) -> { due(horizon) -> [{ kind, variant, at }], last }
 * due() returns every one-shot that starts before `horizon` (seconds on the audio clock), in order. gapScale > 1 spaces them out
 * (reduced motion: calmer).
 */
export function createPlanner({ rng = Math.random, kinds = ONE_SHOTS, start = 0, gapScale = 1 } = {}) {
  const names = Object.keys(kinds);
  const draw = (name) => { const [a, b] = kinds[name].gap; return (a + rng() * (b - a)) * gapScale; };
  // the first ones come early but spread out (nothing at second 0, no two kinds at once)
  const next = Object.fromEntries(names.map((n) => [n, start + 2 + rng() * draw(n) * 0.6]));
  const lastVariant = {};
  const state = { lastAt: -Infinity, lastKey: "" };
  return {
    due(horizon) {
      const out = [];
      for (;;) {
        let kind = null;
        for (const n of names) if (next[n] < horizon && (kind === null || next[n] < next[kind])) kind = n;
        if (kind === null) break;
        const at = Math.max(next[kind], state.lastAt + GLOBAL_GAP);
        if (at >= horizon) { next[kind] = at; break; }
        const count = kinds[kind].variants;
        let variant = Math.floor(rng() * count);
        if (count > 1 && (variant === lastVariant[kind] || `${kind}:${variant}` === state.lastKey)) variant = (variant + 1 + Math.floor(rng() * (count - 1))) % count;
        lastVariant[kind] = variant;
        state.lastAt = at; state.lastKey = `${kind}:${variant}`;
        next[kind] = at + draw(kind);
        out.push({ kind, variant, at });
      }
      return out;
    },
    get last() { return { ...state }; }
  };
}

// the open door's centre on the front wall: layout.js (FRONT.door, ROOM.zFront), copied so the audio never pulls three.js in (the test
// checks they agree)
export const DOOR_POINT = { x: 0.7, z: 4.9 };

/**
 * streetMix({ x, z, rx, rz, inside }) -> { gain, cutoff (Hz, the street's low-pass), room (the room tone's level), pan }
 * inside: 0 in the street (the intro) .. 1 in the shop (world.js's eye-adaptation factor). (rx, rz): the listener's right vector.
 */
export function streetMix({ x = 0, z = 0, rx = 1, rz = 0, inside = 1 } = {}) {
  const dx = DOOR_POINT.x - x, dz = DOOR_POINT.z - z;
  const d = Math.hypot(dx, dz);
  const deep = smooth(0.6, 6.5, d);                         // 0 at the door .. 1 at the back of the shop
  const inGain = lerp(0.78, 0.2, deep);
  const inCutoff = 6500 * Math.pow(700 / 6500, deep);        // a little duller with every metre
  const k = clamp(inside, 0, 1);
  const rl = Math.hypot(rx, rz) || 1;
  const side = d > 1e-3 ? (dx * rx + dz * rz) / (d * rl) : 0;
  return {
    gain: lerp(1, inGain, k),
    cutoff: Math.exp(lerp(Math.log(12000), Math.log(inCutoff), k)),
    room: lerp(0.15, 1, k),
    pan: clamp(side * 0.6 * k, -0.6, 0.6) + 0               // outside the street is all around (+ 0: never -0)
  };
}

/** busGains({ started, sfx, ambience, master, hidden }) -> the engine's levels: { sfx, ambience, master } (0 = silent). */
export function busGains({ started = false, sfx = true, ambience = true, master = 0.7, hidden = false } = {}) {
  const on = started && !hidden;
  return { sfx: on && sfx ? 0.9 : 0, ambience: on && ambience ? 0.9 : 0, master: on ? clamp(Number.isFinite(master) ? master : 0, 0, 1) : 0 };
}
