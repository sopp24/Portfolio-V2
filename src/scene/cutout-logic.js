// Pure logic of the drawn paper cutouts (src/scene/cutout.js): which drawing to show for a camera angle, the paper flip, frame timing.
// No three.js: unit-tested in tests/cutout.test.mjs.

const wrap180 = (a) => { let x = ((a + 180) % 360 + 360) % 360 - 180; if (x === -180) x = 180; return x; };
export const angleDiff = (a, b) => Math.abs(wrap180(a - b));

/**
 * The camera's angle around a character, in degrees: 0 = in front, +90 = on the character's left (its local +x), +-180 = behind.
 * facingYaw: the character's yaw (radians about +y; 0 faces +z); pos / cam: {x, z}.
 */
export function viewAngle(facingYaw, pos, cam) {
  const dx = cam.x - pos.x, dz = cam.z - pos.z;
  const fwdX = Math.sin(facingYaw), fwdZ = Math.cos(facingYaw);       // local +z in world
  const rightX = Math.cos(facingYaw), rightZ = -Math.sin(facingYaw);  // local +x in world
  const f = dx * fwdX + dz * fwdZ, r = dx * rightX + dz * rightZ;
  if (Math.abs(f) < 1e-9 && Math.abs(r) < 1e-9) return 0;
  return wrap180((Math.atan2(r, f) * 180) / Math.PI);
}

/** The drawings a sheet offers: each drawn view as is, and mirrored for the other side (front and back are never mirrored). Cached per array. */
const candidateCache = new WeakMap();
export function viewCandidates(views) {
  const cached = candidateCache.get(views);
  if (cached) return cached;
  const out = [];
  for (const v of views) {
    out.push({ view: v, angle: wrap180(v), mirror: false });
    if (angleDiff(v, 0) > 1 && angleDiff(v, 180) > 1) out.push({ view: v, angle: wrap180(-v), mirror: true });
  }
  candidateCache.set(views, out);
  return out;
}

/**
 * Picks the drawing for a camera angle: the nearest candidate, but the current one is kept until another is nearer by `hysteresis`
 * degrees (no flicker on the boundary). Returns { view, mirror, angle }.
 */
export function selectView(theta, views, current = null, hysteresis = 8) {
  const cands = viewCandidates(views);
  let best = null, bd = Infinity;
  for (const c of cands) { const d = angleDiff(theta, c.angle); if (d < bd - 1e-9) { bd = d; best = c; } }
  if (current) {
    let cur = null;
    for (const c of cands) if (c.view === current.view && c.mirror === current.mirror) { cur = c; break; }
    if (cur && angleDiff(theta, cur.angle) <= bd + hysteresis) return cur;
  }
  return best;
}

/**
 * The paper flip (Paper Mario): the card's horizontal scale goes 1 -> 0 -> 1 over `duration` seconds and the drawing is swapped at the
 * middle. Returns { scale (0..1), swapped (the new drawing shows), done } (written into `out` when given: no allocation per frame).
 */
export function flipState(t, duration = 0.2, out = {}) {
  if (t >= duration) { out.scale = 1; out.swapped = true; out.done = true; return out; }
  const u = Math.max(0, t) / duration;
  out.scale = Math.abs(Math.cos(Math.PI * u)); out.swapped = u >= 0.5; out.done = false;
  return out;
}

/** Frame index of a loop of `count` drawings at `fps` after `time` seconds; pingPong plays 0 1 2 1 0 1 ... */
export function loopFrame(count, time, fps, pingPong = false) {
  if (count <= 1 || !(fps > 0)) return 0;
  const k = Math.floor(Math.max(0, time) * fps);
  if (!pingPong || count < 3) return k % count;
  const period = 2 * count - 2, m = k % period;
  return m < count ? m : period - m;
}

/** Frame index for a cyclic phase (radians; a walk cycle): `count` drawings drawn at phases k / count x 2 pi; the nearest one. */
export function phaseFrame(count, phase) {
  const u = ((phase / (Math.PI * 2)) % 1 + 1) % 1;
  return Math.round(u * count) % count;
}

// ------------------------------------------------------------------------------------------------ in-betweens (phase 13)
// A hand-animated film rather than a slideshow: between two drawings of a loop the card cross-fades over the middle `width` of the step
// (0: no in-between, the nearest drawing; 1: a continuous blend). { a, b, t }: show drawing a, blended towards b by t (0..1, eased).
const smooth01 = (x) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
function blendStep(f, width) {
  if (!(width > 0)) return f < 0.5 ? 0 : 1;
  const w = Math.min(1, width);
  return smooth01((f - (0.5 - w / 2)) / w);
}
/** The in-between of a phase-driven loop (the walks): drawings a, b = a + 1 and the blend t (consistent with phaseFrame at width 0). */
export function phaseBlend(count, phase, width = 0.5, out = {}) {
  if (!(count > 1) || !Number.isFinite(phase)) { out.a = 0; out.b = 0; out.t = 0; return out; }
  const u = (((phase / (Math.PI * 2)) % 1) + 1) % 1 * count;
  const k = Math.floor(u);
  out.a = k % count; out.b = (k + 1) % count; out.t = blendStep(u - k, width);
  return out;
}
/** The in-between of a timed loop (consistent with loopFrame: a = loopFrame(time), b = the next drawing it plays). */
export function loopBlend(count, time, fps, pingPong = false, width = 0.5, out = {}) {
  if (!(count > 1) || !(fps > 0) || !Number.isFinite(fps)) { out.a = 0; out.b = 0; out.t = 0; return out; }
  const u = Math.max(0, Number.isFinite(time) ? time : 0) * fps;
  const k = Math.floor(u);
  out.a = loopFrame(count, k / fps + 1e-9, fps, pingPong);
  out.b = loopFrame(count, (k + 1) / fps + 1e-9, fps, pingPong);
  // the last part of each step only (the drawing holds, then dissolves into the next one as the step ends: timed loops are slow)
  const w = Math.min(1, Math.max(0, width));
  out.t = w > 0 && out.a !== out.b ? smooth01((u - k - (1 - w)) / w) : 0;
  return out;
}
/** The short cross-fade when a character changes pose (dig -> pull, stand -> walk): the old drawing's share, 1 -> 0 over `duration`. */
export function poseFade(t, duration = 0.14) {
  if (!(duration > 0) || !(t < duration)) return 0;
  return 1 - smooth01(Math.max(0, t) / duration);
}

// ------------------------------------------------------------------------------------------------ aiming past a passer-by (phase 17)
// (here, not in behavior-core.js, so that interaction.js, loaded with the shop, does not pull the lazily loaded behaviour logic in early)
/**
 * Which of the things the visitor's aim crosses (nearest first) it lands on. The nearest wins, with one exception: a customer who is only
 * walking past (in transit, not stopped at a rack or talking) does not hide the shopkeeper behind them. The regulars' and the walk-in's
 * way to the counter runs up the aisles, straight along the line from the visitor to the counter, so without this the crosshair (and E)
 * went to whoever happened to walk up to the counter instead of the shopkeeper the visitor was looking at. Anything else still stops at
 * the passer-by (they can be talked to: they stop). `kinds[i]` is a pick kind; `transit(i)` says whether hit i is a passer-by.
 * Returns the index chosen, or -1 for none. Pure.
 */
export function pickThrough(kinds, transit) {
  if (!kinds || !kinds.length) return -1;
  if (kinds[0] !== "customer" || !transit(0)) return 0;
  for (let i = 1; i < kinds.length; i++) {
    if (kinds[i] === "shopkeeper") return i;
    if (kinds[i] !== "customer" || !transit(i)) break;     // something solid behind the passer-by: the passer-by is what the aim meets
  }
  return 0;
}
