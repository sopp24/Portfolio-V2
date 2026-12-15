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
