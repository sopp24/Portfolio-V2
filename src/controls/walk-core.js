// Pure walking logic (no DOM, no three.js): key mapping, acceleration, head-bob, and circle-vs-box collisions on the floor plan.
// Everything here works on plain numbers so it runs under `node --test` (tests/walk.test.mjs). The browser controller (walk.js)
// feeds it keyboard state, the colliders of the shop and the frame time, and applies the result to the camera.
//
// Coordinates follow src/scene/layout.js: x = right, z = toward the storefront (+z), the visitor is a circle on the floor (x, z).
// A collider is an axis-aligned 2D box { x0, z0, x1, z1 } (the environment's `world.getColliders()`), the room is a box the circle
// may never leave.

export const WALK = {
  eye: 1.64,                 // eye height (m), the fixed camera's height
  radius: .25,               // the visitor's footprint (m)
  speed: 1.45,               // walking speed (m/s)
  run: 2.6,                  // with Shift (m/s)
  accel: 8.5,                // 1/s: how fast the velocity reaches the wished one (exponential), ~0.35 s to full speed
  decel: 10.5,               // 1/s: stopping is a bit quicker than starting
  turnRate: 1.9,             // keyboard turn speed (rad/s), arrow left / right
  turnAccel: 9,              // 1/s
  pitchRate: 1.1,            // keyboard pitch speed (rad/s), Page Up / Page Down
  sensitivity: .0022,        // mouse look (rad per pixel at the home field of view)
  pitchUp: 1.05,             // look limits (rad): ~60 deg up
  pitchDown: 1.22,           //                    ~70 deg down (records sit in crates at knee height)
  stride: .74,               // metres per step (head-bob period is two steps)
  bob: .011,                 // head-bob amplitude (m) at walking speed: very subtle
  maxStep: .1,               // collision sub-step (m): must stay below the radius so no thin collider can be tunnelled through
  // the soft bumper (phase 23): tall furniture (a board, a rack, the counter) keeps the eye at r + pad from its collider (its face is
  // ~5 cm inside it: ~50 cm), instead of the footprint's 25 cm that filled the screen with it. The last `cushion` before that slows
  // the approach down (no wall hit at full speed); inside the zone (a glide, a spawn) the visitor is let out, eased by `relax` m/s.
  bumper: { pad: .2, cushion: .16, relax: .5, margin: .1, names: ["apps-rack", "cd-shelf", "counter", "about-corner", "hifi-tower"] }
};

// Physical keys (KeyboardEvent.code) so WASD on QWERTY and ZQSD on AZERTY are the same keys; `key` is only a fallback for
// keyboards that report no code. Arrow left / right TURN (keyboard-only visitors have no mouse to look with).
const CODE_ACTIONS = {
  KeyW: "forward", ArrowUp: "forward",
  KeyS: "back", ArrowDown: "back",
  KeyA: "left", KeyD: "right",
  ArrowLeft: "turnLeft", ArrowRight: "turnRight",
  PageUp: "lookUp", PageDown: "lookDown", Home: "level",
  ShiftLeft: "run", ShiftRight: "run",
  KeyE: "interact", Enter: "interact", NumpadEnter: "interact"
};
const KEY_ACTIONS = { w: "forward", z: "forward", s: "back", a: "left", q: "left", d: "right", e: "interact", shift: "run" };

export function actionForKey({ code, key } = {}) {
  if (code && CODE_ACTIONS[code]) return CODE_ACTIONS[code];
  if (!code && key) return KEY_ACTIONS[String(key).toLowerCase()] || null;
  return null;
}

// held actions -> { forward: -1..1, strafe: -1..1, turn: -1..1, pitch: -1..1, run: bool }
export function axesFrom(held) {
  const has = (a) => (held.has ? held.has(a) : !!held[a]);
  return {
    forward: (has("forward") ? 1 : 0) - (has("back") ? 1 : 0),
    strafe: (has("right") ? 1 : 0) - (has("left") ? 1 : 0),
    turn: (has("turnLeft") ? 1 : 0) - (has("turnRight") ? 1 : 0),
    pitch: (has("lookUp") ? 1 : 0) - (has("lookDown") ? 1 : 0),
    run: has("run")
  };
}

// Wished ground velocity (m/s) for the axes and the view yaw (rad, three.js convention: yaw 0 looks toward -z, positive turns left).
export function wishVelocity({ forward, strafe, run }, yaw, { speed = WALK.speed, runSpeed = WALK.run } = {}) {
  let f = forward, s = strafe;
  const len = Math.hypot(f, s);
  if (len < 1e-6) return { x: 0, z: 0 };
  f /= len; s /= len;                       // diagonals are not faster
  const v = run ? runSpeed : speed;
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  return { x: (-sin * f + cos * s) * v, z: (-cos * f - sin * s) * v };
}

// Exponential approach of the velocity to the wished one: smooth acceleration and deceleration, frame-rate independent.
export function approachVelocity(vel, wish, dt, { accel = WALK.accel, decel = WALK.decel } = {}) {
  const speeding = wish.x * wish.x + wish.z * wish.z > 1e-8;
  const k = 1 - Math.exp(-(speeding ? accel : decel) * dt);
  const x = vel.x + (wish.x - vel.x) * k, z = vel.z + (wish.z - vel.z) * k;
  // settle to an exact stop instead of creeping forever
  if (!speeding && x * x + z * z < 1e-6) return { x: 0, z: 0 };
  return { x, z };
}

// Scalar version (keyboard turn / pitch rates).
export function approach(value, target, rate, dt) { return value + (target - value) * (1 - Math.exp(-rate * dt)); }

// Head-bob offsets (m) from the distance walked and the speed ratio (0..1+). Zero with reduced motion.
export function headBob(distance, speedRatio, { reducedMotion = false, amplitude = WALK.bob, stride = WALK.stride } = {}) {
  if (reducedMotion || speedRatio <= 0) return { y: 0, x: 0 };
  const a = amplitude * Math.min(1.25, speedRatio);
  const phase = (distance / stride) * Math.PI;           // one vertical cycle per step, one lateral cycle per two steps
  return { y: -Math.abs(Math.sin(phase)) * a + a * .5, x: Math.sin(phase * .5) * a * .35 };
}

// ---------------------------------------------------------------------------------------------- colliders

// Accepts boxes as objects { x0, z0, x1, z1 } (any corner order) or arrays [x0, z0, x1, z1]; drops anything malformed.
export function normalizeBoxes(list) {
  const out = [];
  for (const b of list || []) {
    const v = Array.isArray(b) ? b : b && [b.x0, b.z0, b.x1, b.z1];
    if (!v || v.length < 4 || !v.slice(0, 4).every(Number.isFinite)) continue;
    const x0 = Math.min(v[0], v[2]), x1 = Math.max(v[0], v[2]), z0 = Math.min(v[1], v[3]), z1 = Math.max(v[1], v[3]);
    if (x1 - x0 < 1e-4 && z1 - z0 < 1e-4) continue;
    const box = { x0, z0, x1, z1 };
    if (!Array.isArray(b) && typeof b.name === "string") box.name = b.name;
    out.push(box);
  }
  return out;
}

// The area the circle's CENTRE may occupy: the room shrunk by the radius.
export function roomBounds(room, radius = WALK.radius) {
  return { x0: room.x0 + radius, x1: room.x1 - radius, z0: room.zBack + radius, z1: room.zFront - radius };
}

// The staff side of the counter: from the counter's front edge to the back wall, from its left end to the right wall. The boss and
// the decks live there; visitors stay on the shop floor (and can never walk through the counter itself).
export function staffZone(counter, room) {
  return { x0: counter.x - counter.width / 2, z0: room.zBack, x1: room.x1, z1: counter.z + counter.depth / 2 };
}

// Fallback colliders when the environment does not provide any: the floor-AO footprints of layout.js plus the staff zone.
export function fallbackColliders({ footprints = [], counter = null, room = null } = {}) {
  const boxes = normalizeBoxes(footprints);
  if (counter && room) boxes.push(staffZone(counter, room));
  return boxes;
}

// ---------------------------------------------------------------------------------------------- soft bumper
// Gap between two boxes (0 when they touch or overlap).
export function boxGap(a, b) {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1), dz = Math.max(0, a.z0 - b.z1, b.z0 - a.z1);
  return Math.hypot(dx, dz);
}
// Distance from (x, z) to a box (0 inside).
export function boxDistance(x, z, b) {
  return Math.hypot(x - Math.min(Math.max(x, b.x0), b.x1), z - Math.min(Math.max(z, b.z0), b.z1));
}
// Whether the gap between two boxes is a way through: the corridor between them (along the side they share) must open into the room
// at both ends; one that runs into the room's wall is a nook, not a passage (diagonal gaps, no shared side, always count).
export function isPassage(a, b, room, r = WALK.radius) {
  if (!room) return true;
  const zGap = Math.max(a.z0 - b.z1, b.z0 - a.z1) > 0, xGap = Math.max(a.x0 - b.x1, b.x0 - a.x1) > 0;
  if (zGap === xGap) return true;
  const [lo, hi, min, max] = zGap ? [Math.max(a.x0, b.x0), Math.min(a.x1, b.x1), room.x0, room.x1] : [Math.max(a.z0, b.z0), Math.min(a.z1, b.z1), room.zBack, room.zFront];
  return lo - min >= 2 * r && max - hi >= 2 * r;
}
// Gives the named tall boxes their bumper pad (box.pad, metres added to the visitor's radius), each one cut down where it would narrow
// a passage below 2 r + margin: against another padded box, half the spare room each; against a plain box or the room's wall, all of
// it. Gaps already too narrow to walk through (2 r + margin) and nooks against the wall (isPassage) do not limit anything.
// Returns new boxes.
export function bumperPads(boxes, room = null, r = WALK.radius, { pad = WALK.bumper.pad, margin = WALK.bumper.margin, names = WALK.bumper.names } = {}) {
  const wanted = new Set(names);
  const out = boxes.map((b) => (b.name && wanted.has(b.name) ? { ...b, pad } : { ...b }));
  const walls = [];
  if (room) {
    const t = 1;
    walls.push({ x0: room.x0 - t, z0: room.zBack - t, x1: room.x0, z1: room.zFront + t }, { x0: room.x1, z0: room.zBack - t, x1: room.x1 + t, z1: room.zFront + t },
      { x0: room.x0 - t, z0: room.zBack - t, x1: room.x1 + t, z1: room.zBack }, { x0: room.x0 - t, z0: room.zFront, x1: room.x1 + t, z1: room.zFront + t });
  }
  for (const b of out) {
    if (!b.pad) continue;
    let limit = b.pad;
    for (const o of out.concat(walls)) {
      if (o === b) continue;
      const spare = boxGap(b, o) - 2 * r - margin;
      if (spare < 0 || (!walls.includes(o) && !isPassage(b, o, room, r))) continue;
      limit = Math.min(limit, o.pad ? spare / 2 : spare);
    }
    b.pad = Math.max(0, limit);
    if (!b.pad) delete b.pad;
  }
  return out;
}
// The radius each box is kept at during one move from `p`: r for a plain box; for a padded one r + pad, or, if the circle already
// stands inside the zone, its present distance plus `relax * dt` (it may go out, not further in). The cushion is applied to the motion
// (moveCircle). Returns an array parallel to `boxes`, or null when no box is padded.
export function bumperRadii(p, r, boxes, dt = 0, relax = WALK.bumper.relax) {
  let radii = null;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b.pad) continue;
    radii ||= boxes.map(() => r);
    radii[i] = Math.min(r + b.pad, Math.max(r, boxDistance(p.x, p.z, b) + relax * dt));
  }
  return radii;
}
// Slows the part of a motion (dx, dz) from p that heads into a padded box over the `cushion` before its zone. Returns { dx, dz, eased }.
export function cushionMotion(p, dx, dz, boxes, radii, cushion = WALK.bumper.cushion) {
  let eased = false;
  if (!radii) return { dx, dz, eased };
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b.pad) continue;
    const cx = Math.min(Math.max(p.x, b.x0), b.x1), cz = Math.min(Math.max(p.z, b.z0), b.z1);
    const d = Math.hypot(p.x - cx, p.z - cz);
    if (d < 1e-9 || d >= radii[i] + cushion) continue;
    const nx = (p.x - cx) / d, nz = (p.z - cz) / d;
    const into = -(dx * nx + dz * nz);
    if (into <= 0) continue;
    const k = Math.min(1, Math.max(0, (d - radii[i]) / cushion));
    dx += nx * into * (1 - k); dz += nz * into * (1 - k);
    eased = true;
  }
  return { dx, dz, eased };
}

// Pushes the circle (p.x, p.z, radius r) out of one box. Returns true when it moved.
export function pushOutOfBox(p, r, b) {
  const cx = Math.min(Math.max(p.x, b.x0), b.x1), cz = Math.min(Math.max(p.z, b.z0), b.z1);
  let dx = p.x - cx, dz = p.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2), k = (r - d) / d;
    p.x += dx * k; p.z += dz * k;
    return true;
  }
  // centre inside the box: leave by the nearest face
  const left = p.x - b.x0, right = b.x1 - p.x, back = p.z - b.z0, front = b.z1 - p.z;
  const m = Math.min(left, right, back, front);
  if (m === left) p.x = b.x0 - r; else if (m === right) p.x = b.x1 + r; else if (m === back) p.z = b.z0 - r; else p.z = b.z1 + r;
  return true;
}

export function clampToBounds(p, bounds) {
  if (!bounds) return false;
  const x = Math.min(Math.max(p.x, bounds.x0), bounds.x1), z = Math.min(Math.max(p.z, bounds.z0), bounds.z1);
  const moved = x !== p.x || z !== p.z;
  p.x = x; p.z = z;
  return moved;
}

// Separates the circle from every box (a few passes settle corners where two boxes meet), then keeps it inside the room.
export function resolveCircle(p, r, boxes, bounds, passes = 4, radii = null) {
  let hit = false;
  for (let i = 0; i < passes; i++) {
    let moved = false;
    for (let j = 0; j < boxes.length; j++) if (pushOutOfBox(p, radii ? radii[j] : r, boxes[j])) moved = true;
    if (clampToBounds(p, bounds)) moved = true;
    hit = hit || moved;
    if (!moved) break;
  }
  return hit;
}

// Moves the circle by (dx, dz) in sub-steps shorter than the radius, resolving after each one: the push-out removes only the part
// of the motion that goes into a wall, so the visitor SLIDES along it. Padded boxes (bumperPads) hold the circle at their bumper
// radius (bumperRadii, eased by cushionMotion; `dt` = the frame time, for the zone's release); the plain radius wins over them: a last
// pass keeps the hard collisions exact. Returns { x, z, hit }.
export function moveCircle(pos, dx, dz, r, boxes, bounds, maxStep = Math.min(WALK.maxStep, r * .5), dt = 0) {
  const p = { x: pos.x, z: pos.z };
  const radii = bumperRadii(p, r, boxes, 0);
  let hit = false;
  // (the cushion slows the motion, not the velocity: fed back as a hit, the approach crawled for seconds)
  if (radii) ({ dx, dz } = cushionMotion(p, dx, dz, boxes, radii));
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / maxStep));
  for (let i = 0; i < steps; i++) {
    p.x += dx / steps; p.z += dz / steps;
    if (resolveCircle(p, r, boxes, bounds, 4, radii)) hit = true;
  }
  if (radii) {
    // the release from inside a zone: not a hit (it would turn into momentum and carry the visitor past the zone's edge)
    if (dt > 0) resolveCircle(p, r, boxes, bounds, 4, bumperRadii(p, r, boxes, dt));
    if (resolveCircle(p, r, boxes, bounds)) hit = true;
  }
  return { x: p.x, z: p.z, hit };
}

export function overlaps(x, z, r, b) {
  const cx = Math.min(Math.max(x, b.x0), b.x1), cz = Math.min(Math.max(z, b.z0), b.z1);
  return (x - cx) ** 2 + (z - cz) ** 2 < r * r - 1e-9;
}

export function isFree(x, z, r, boxes, bounds) {
  if (bounds && (x < bounds.x0 - 1e-9 || x > bounds.x1 + 1e-9 || z < bounds.z0 - 1e-9 || z > bounds.z1 + 1e-9)) return false;
  return !boxes.some((b) => overlaps(x, z, r, b));
}

// Nearest free spot to (x, z) (rings of candidates, 5 cm apart), e.g. to spawn safely when a collider covers the entrance.
export function nearestFree(x, z, r, boxes, bounds, { step = .05, maxRadius = 3 } = {}) {
  if (isFree(x, z, r, boxes, bounds)) return { x, z };
  for (let ring = step; ring <= maxRadius; ring += step) {
    const n = Math.max(8, Math.round((2 * Math.PI * ring) / step));
    let best = null, bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, px = x + Math.cos(a) * ring, pz = z + Math.sin(a) * ring;
      if (isFree(px, pz, r, boxes, bounds)) { const d = (px - x) ** 2 + (pz - z) ** 2; if (d < bestD) { bestD = d; best = { x: px, z: pz }; } }
    }
    if (best) return best;
  }
  const p = { x, z };
  resolveCircle(p, r, boxes, bounds, 8);
  return p;
}

// Whether a circle can travel in a straight line from a to b without touching a box (sampled every few centimetres).
export function pathClear(ax, az, bx, bz, r, boxes, bounds) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / .04));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (!isFree(ax + (bx - ax) * t, az + (bz - az) * t, r, boxes, bounds)) return false;
  }
  return true;
}

// Angle helpers
export const wrapAngle = (a) => { const t = (a + Math.PI) % (Math.PI * 2); return (t < 0 ? t + Math.PI * 2 : t) - Math.PI; };
export const shortestTo = (from, to) => from + wrapAngle(to - from);
