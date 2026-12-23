// Phase 12, game feel: the pure parts of the walking sounds (no DOM, no audio: tested in tests/footsteps.test.mjs).
//  - createStepper / stepTick: a footstep every stride of distance actually walked, in step with the head bob (walk.js feeds it the
//    distance and the speed ratio), alternating feet, louder at walking speed than at a slow walk, silent at a crawl (a slide along a wall);
//  - surfaceAt: what is underfoot (the cement tiles, the entrance mat, the lounge rug);
//  - createDoorBell / doorTick: the shop bell rings once when the visitor reaches the entrance door, and re-arms only after they
//    have walked back into the shop (no ringing while lingering at the door);
//  - spatial: a cheap distance gain + stereo pan for the customers' and the shopkeeper's small sounds.
import { ROOM, FRONT, LOUNGE } from "../scene/layout.js";
import { WALK } from "../controls/walk-core.js";

export const STEP = {
  stride: WALK.stride, // metres per step: the head bob's own step (walk-core.js), so a foot lands at the bottom of each bob
  minSpeed: 0.18,      // below this speed ratio no step is played (a crawl, a slide along a wall)
  gain: [0.5, 0.88],   // quiet at a slow walk, fuller at walking speed (still very soft: the sounds are quiet themselves)
  runGain: 0.12        // running (Shift) lands heavier: up to full gain (phase 19)
};

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export function createStepper() { return { last: null, k: 0, side: 0 }; }

/**
 * stepTick(state, walked, speedRatio) -> null, or { side (0 left / 1 right), gain (0..1), rate (pitch) } when a foot lands.
 * `walked` is the total distance walked so far (it only grows; a smaller value means a reset), `speedRatio` the current speed / walking
 * speed. A foot lands each time `walked` crosses (k + 0.5) strides: where headBob() (walk-core.js) is at its lowest. Mutates state.
 */
export function stepTick(state, walked, speedRatio) {
  if (!Number.isFinite(walked) || !Number.isFinite(speedRatio)) return null;
  const k = Math.floor(walked / STEP.stride - 0.5);
  if (state.last === null || walked < state.last) { state.last = walked; state.k = k; return null; }
  state.last = walked;
  if (k <= state.k) return null;
  state.k = k;                                     // a teleport or a long frame: one step, not a burst
  if (speedRatio < STEP.minSpeed) return null;
  const run = clamp((speedRatio - 1) / 0.6, 0, 1);
  state.side ^= 1;
  const gain = STEP.gain[0] + (STEP.gain[1] - STEP.gain[0]) * clamp((speedRatio - STEP.minSpeed) / (1 - STEP.minSpeed), 0, 1) + STEP.runGain * run;
  return { side: state.side, gain, rate: (state.side ? 1.03 : 0.97) * (1 + 0.04 * run) };
}

// The entrance mat (details.js: 1.0 x 0.64 m, in front of the door) and the lounge rug (layout.js LOUNGE.rug); the rest is tiles.
export const MAT = { x0: 0.2, x1: 1.2, z0: ROOM.zFront - 0.94, z1: ROOM.zFront - 0.3 };
const RUG = { x0: LOUNGE.rug.x - LOUNGE.rug.width / 2, x1: LOUNGE.rug.x + LOUNGE.rug.width / 2, z0: LOUNGE.rug.z - LOUNGE.rug.depth / 2, z1: LOUNGE.rug.z + LOUNGE.rug.depth / 2 };
const inside = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** "mat" | "rug" | "tile" at the floor point (x, z) */
export function surfaceAt(x, z) {
  if (inside(MAT, x, z)) return "mat";
  if (inside(RUG, x, z)) return "rug";
  return "tile";
}

// The door threshold: the band of floor just inside the entrance door. The bell rings on entering it; it re-arms once the visitor is
// back in the shop, past `rearm` metres from the front wall.
export const DOOR = { x0: FRONT.door.x0 - 0.15, x1: FRONT.door.x1 + 0.15, depth: 0.85, rearm: 1.6 };

export function createDoorBell() { return { armed: false, primed: false }; }

/** doorTick(state, x, z) -> true once when the visitor reaches the door (inside / outside transition). Mutates state. */
export function doorTick(state, x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const fromFront = ROOM.zFront - z;
  const atDoor = fromFront <= DOOR.depth && x >= DOOR.x0 && x <= DOOR.x1;
  // armed only once the visitor has been inside the shop, away from the door (no ring when a walk starts at the door)
  if (fromFront >= DOOR.rearm) { state.armed = true; return false; }
  if (atDoor && state.armed) { state.armed = false; return true; }
  return false;
}

/**
 * spatial(listener {x, z, rx, rz} (rx, rz: the listener's right vector on the floor), source {x, z}, {near, far}) -> { gain, pan }.
 * gain 1 within `near` metres, falling to 0 at `far` (squared, so far sounds fade quickly); pan -1 (left) .. 1 (right), narrowed close by.
 */
export function spatial(listener, source, { near = 1.2, far = 7 } = {}) {
  const dx = source.x - listener.x, dz = source.z - listener.z;
  const d = Math.hypot(dx, dz);
  const k = clamp(1 - (d - near) / (far - near), 0, 1);
  const rl = Math.hypot(listener.rx, listener.rz) || 1;
  const side = d > 1e-4 ? (dx * listener.rx + dz * listener.rz) / (d * rl) : 0;
  return { gain: k * k, pan: clamp(side * clamp(d / 1.5, 0.3, 1) * 0.85, -0.85, 0.85) };
}
