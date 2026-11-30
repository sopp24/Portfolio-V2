// Parts of customer B (scripts/characters/defs/visitor-b.js): big voluminous 1980s golden-blond hair, black leather biker jacket (lapels, diagonal zip,
// epaulettes, studs, snaps, belt), black scoop top, wide black belt with a silver buckle, high-waisted tapered leopard-print trousers, black pointed
// ankle boots, gold hoop earrings, a small red ribbon pin. Everything is an SDF sculpt in character space (metres, feet at y = 0, facing +z, the
// character's LEFT is +x), baked by bake.mjs. Shared helpers (sdf.js, parts.js, rig.js, util.js) are imported read-only; everything specific to this
// character lives here.
import {
  ellipsoid, ellipsoidAxes, ellipsoidRot, capsule, torus, roundBox, plane, strand, ribbon, union, subtract, intersect, displace, fromFn,
  smoothstep, mix, clamp, noise3, len3, smin, smax
} from "./sdf.js";
import { hairLine, hairShell, scalpPoint, withAO, boundsFrom, tint, bodyWeights, softFolds, BODY_BONES, LEG_BONES } from "./parts.js";
import { surfaceZ } from "./head.js";
import { proximityWeights, JOINTS, BONE_INDEX } from "./rig.js";
import { norm3, sub3, add3, scale3, cross3, dot3 } from "./util.js";

export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// ---------------------------------------------------------------------------------------------
// HAIR — locks that follow an implicit "hair volume": each lock is a flat lens-section ribbon whose centre line is integrated over the surface of the
// volume (a flow direction + sideways waves), so the big layered waves drape naturally over the crown, the sides and down the back.
// ---------------------------------------------------------------------------------------------
const gradOf = (S, p, e = 0.0015) => norm3([S.d(p[0] + e, p[1], p[2]) - S.d(p[0] - e, p[1], p[2]), S.d(p[0], p[1] + e, p[2]) - S.d(p[0], p[1] - e, p[2]), S.d(p[0], p[1], p[2] + e) - S.d(p[0], p[1], p[2] - e)]);
function snapToSurface(S, p, iters = 3) {
  let q = p;
  for (let i = 0; i < iters; i++) {
    const d = S.d(q[0], q[1], q[2]);
    const g = gradOf(S, q);
    q = [q[0] - g[0] * d, q[1] - g[1] * d, q[2] - g[2] * d];
  }
  return q;
}

// Integrate a lock's centre line over the surface S (head-local). flow(p, u) = desired travel direction (u = 0..1 along the lock),
// wave = { A (m), wl (m), phase }: sideways S-curve; off0/off1 = distance of the centre line above the surface at the root / tip; flick = extra
// lift of the last third (tips curling away from the surface).
function driftLock(S, start, flow, { steps = 40, ds = 0.0085, A = 0, wl = 0.12, phase = 0, off0 = 0.004, off1 = 0.006, flick = 0, yEnd = -1e9, ripple = 0 } = {}) {
  let p = snapToSurface(S, start);
  const path = [], nrm = [];
  let dirPrev = [0, -1, 0];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const n = gradOf(S, p);
    const off = off0 + (off1 - off0) * u + flick * Math.pow(Math.max(0, (u - 0.62) / 0.38), 2) + ripple * Math.sin(u * 17 + phase);
    path.push([p[0] + n[0] * off, p[1] + n[1] * off, p[2] + n[2] * off]);
    nrm.push(n);
    if (p[1] < yEnd) break;
    const f = flow(p, u);
    let t = sub3(f, scale3(n, dot3(f, n)));
    let tl = len3(t[0], t[1], t[2]);
    t = tl < 1e-4 ? dirPrev : scale3(t, 1 / tl);
    const lat = cross3(n, t);
    const s = i * ds;
    const tilt = A * (2 * Math.PI / wl) * -Math.sin((2 * Math.PI * s) / wl + phase);
    let dir = norm3(add3(t, scale3(lat, tilt)));
    dirPrev = dir;
    p = snapToSurface(S, add3(p, scale3(dir, ds)), 2);
  }
  return { path, nrm };
}

// ---------------------------------------------------------------------------------------------
// The hair: (1) a smooth big volume (teased crown, full sides, long back cascade) whose surface is carved into layered, wavy locks by an analytic
// stripe field (the locks run along the flow: meridians around the crown whorl, S-warped), (2) free tubes for the flared tips, the feathered
// wings at the temples and a few loose locks (these make the silhouette), (3) a painted colour per lock: golden base, lighter streaks, darker
// roots and creases. The colour is baked into the vertex colours (no textures).
// ---------------------------------------------------------------------------------------------
const hash1 = (i) => { let h = Math.imul(i | 0, 374761393) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };

export function bigHair(ctx, { seed = 7, base, light, dark, root }) {
  const { q, HS, hc, local, head } = ctx;
  const sk = head.bare;
  const rand = rng(seed);
  const lowLod = q.hair.h > 0.003;
  const ampK = lowLod ? 1.5 : 1.0;
  const jit = (a) => (rand() - 0.5) * 2 * a;

  // hairline: a soft front line slightly lower at the temples (a faint widow's peak at the parting), sides and nape
  const PART = 0.012;
  const line = (x, z) => {
    const wf = smoothstep(0.0, 0.055, z), wb = smoothstep(-0.015, -0.075, z);
    const ax = Math.abs(x);
    const wob = 0.0014 * Math.sin(x * 190 + z * 40) + 0.002 * Math.sin(x * 83 + 1.3);
    const yf = 0.08 - 0.036 * smoothstep(0.028, 0.07, ax) + 0.005 * Math.exp(-(((x - PART) / 0.022) ** 2)) + wob;
    const ys = 0.03 + wob * 0.5;
    const yb = -0.06 + Math.max(0, ax - 0.05) * 1.2;
    return wf * yf + wb * yb + (1 - wf - wb) * ys;
  };
  const yFront = (x) => line(x, 0.07);
  const scalp = hairShell(sk, line, { thick: 0.0075, thin: 0.003, feather: 0.022 });

  // the hair volume
  const vol = union(0.05,
    ellipsoid(0, 0.082, -0.022, 0.087, 0.088, 0.102), // teased crown
    ellipsoid(0, 0.092, 0.016, 0.074, 0.052, 0.056), // lift over the forehead
    ellipsoidRot(-0.086, 0.012, -0.02, 0.044, 0.098, 0.084, 0, 0, -0.1), // fullness at the sides
    ellipsoidRot(0.086, 0.012, -0.02, 0.044, 0.098, 0.084, 0, 0, 0.1),
    ellipsoid(0, -0.03, -0.088, 0.098, 0.14, 0.078), // back mass
    ellipsoid(0, -0.15, -0.115, 0.108, 0.13, 0.056), // cascade down the back
    ellipsoidRot(-0.1, -0.09, -0.012, 0.03, 0.095, 0.05, 0, 0, -0.12), // side-front locks resting on the shoulders
    ellipsoidRot(0.1, -0.09, -0.012, 0.03, 0.095, 0.05, 0, 0, 0.12)
  );
  // the face zone stays free: in front of z = -0.005, |x| < 0.066 and below the front hairline
  const faceFree = (x, y, z) => Math.min(0.066 - Math.abs(x), z + 0.005, yFront(x) - y);
  const clip = (d, x, y, z, k = 0.014) => smax(d, faceFree(x, y, z), k);
  const massD = (x, y, z) => smin(vol.d(x, y, z), sk.d(x, y, z) - 0.008, 0.02);

  // ---- the stripe field: lock coordinate phi (radians) around the crown whorl, twisted (the fringe is swept to her right) and warped into S-waves
  const N = 25;
  const lockInfo = (x, y, z) => {
    const az = Math.atan2(x, z + 0.03) + 0.95 * smoothstep(0.17, -0.02, y);
    const n1 = noise3(x * 26 + 3.1, y * 26, z * 26 + 7.7) - 0.5;
    const phi = N * az + 3.4 * Math.sin(21 * y + 1.7 * az + 0.6) + 1.7 * Math.sin(46 * y - 2.6 * az + 1.0) + 1.1 * Math.sin(70 * y + 5 * az) + 5.5 * n1;
    const f = phi / (2 * Math.PI);
    const id = Math.floor(f);
    return { id, fr: f - id, phi };
  };
  const ridgeProfile = (fr) => Math.pow(Math.sin(Math.PI * fr), 0.75);
  const reliefAmp = 0.0038 * ampK;
  const massWithRelief = (x, y, z) => {
    const dm = massD(x, y, z);
    if (dm > 0.03 || dm < -0.04) return dm;
    const { id, fr, phi } = lockInfo(x, y, z);
    const low = 1 + 0.7 * smoothstep(0.0, -0.2, y);
    const a = reliefAmp * low * (0.5 + 1.0 * hash1(id * 7 + 3));
    // a second, broader layer of locks, and big soft waves in the volume
    const f2 = phi / (4 * Math.PI) + 0.31;
    const r2 = 0.0032 * ampK * ridgeProfile(f2 - Math.floor(f2));
    const az0 = Math.atan2(x, z + 0.03);
    const wave = 0.0055 * ampK * Math.sin(3.4 * az0 + 24 * y + 1.2) + 0.003 * ampK * Math.sin(41 * y - 5 * x + 2 * az0);
    return dm - a * ridgeProfile(fr) - r2 + wave;
  };

  // ---- free tubes: tips, wings, loose locks
  const tubes = [];
  const tubeColor = (k) => (k > 0 ? tint(base, light, Math.min(1, k)) : tint(base, dark, Math.min(1, -k)));
  const Smass = { c: vol.c, r: vol.r + 0.1, d: (x, y, z) => clip(massD(x, y, z), x, y, z) };
  const root3 = (az, el) => scalpPoint(Smass, az, el, [0, 0.03, -0.01]).p;
  const tube = (start, flow, o, rad, k) => {
    const { path } = driftLock(Smass, start, flow, o);
    const n = path.length;
    const radii = path.map((_, i) => rad * (0.35 + 0.65 * Math.sin(Math.min(1, (i / (n - 1)) * 1.25) * Math.PI * 0.5)) * (1 - 0.85 * Math.pow(i / (n - 1), 2.2)));
    tubes.push({ shape: strand(path, radii, 0.004), color: tubeColor(k) });
  };
  // 1. layered tips of the back cascade: tubes flaring away from the surface at the lower edge (two rows)
  for (let row = 0; row < 2; row++) {
    for (let az = -172 + row * 6; az <= 172; az += 9) {
      if (Math.abs(az) < 94) continue;
      const r0 = root3(az + jit(3), -26 + row * 14 + jit(5));
      tube(r0, (p, u) => [Math.sin((az * Math.PI) / 180) * 0.3, -1, -0.15], { steps: 22 - row * 4, ds: 0.0075, A: 0.011, wl: 0.1, phase: rand() * 6.28, off0: 0.004, off1: 0.012 + 0.006 * row, flick: 0.036, yEnd: -0.31 }, 0.0105 - 0.0015 * row, clamp(0.15 + jit(0.9), -0.6, 1));
    }
  }
  // 2. the ends resting on the shoulders (they stop on the shoulder line) and the side locks framing the face
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const r0 = root3(s * (84 + i * 7), -14 + jit(6));
      tube(r0, (p, u) => [s * 0.35, -1, 0.3 * (s < 0 ? 1 : -0.4)], { steps: 16, ds: 0.0075, A: 0.01, wl: 0.1, phase: rand() * 6.28, off0: 0.004, off1: 0.012, flick: 0.03, yEnd: -0.2 }, 0.0105, clamp(0.2 + jit(0.9), -0.6, 1));
    }
  }
  // 3. feathered wings at the temples: swept up and back, tips flicking out
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const r0 = root3(s * (50 + i * 8), 42 + jit(5) + (i % 2) * 7);
      tube(r0, (p, u) => [s * 0.55, 0.5 - 0.6 * u, -1], { steps: 20, ds: 0.0085, A: 0.011, wl: 0.1, phase: rand() * 6.28, off0: 0.006, off1: 0.018, flick: 0.034 }, 0.011, clamp(0.35 + jit(0.7), -0.5, 1));
    }
  }
  const tubesShape = tubes.length ? union(0.01, ...tubes.map((t) => t.shape)) : null;
  const hairLocal = {
    c: vol.c, r: vol.r + 0.12,
    d: (x, y, z) => {
      let d = smin(scalp.d(x, y, z), clip(massWithRelief(x, y, z), x, y, z), 0.006);
      if (tubesShape) d = smin(d, tubesShape.d(x, y, z), 0.008);
      return smax(d, faceFree(x, y, z), 0.004);
    }
  };
  const hairWorld = ctx.place(hairLocal);
  const bounds = { min: [-0.2 * HS + hc[0], -0.34 * HS + hc[1], -0.23 * HS + hc[2]], max: [0.2 * HS + hc[0], 0.23 * HS + hc[1], 0.14 * HS + hc[2]] };

  // ---- colour: one tone per lock (hash), darker roots / creases, lighter tips
  const lockTone = (id) => {
    const h = hash1(id * 13 + 5), h2 = hash1(id * 29 + 11);
    let k = (h - 0.5) * 0.7;
    if (h2 < 0.26) k = 0.55 + 0.45 * hash1(id + 77); // bleached highlight streak
    else if (h2 > 0.88) k = -0.5 - 0.3 * hash1(id + 91); // darker lowlight
    return tubeColor(k);
  };
  const colorFn = (p) => {
    const lp = local(p);
    // free tubes keep their own colour
    for (const t of tubes) if (t.shape.d(lp[0], lp[1], lp[2]) < 0.0008) return tint(t.color, root, 0.0);
    const { id, fr } = lockInfo(lp[0], lp[1], lp[2]);
    let c = lockTone(id);
    const crease = 1 - Math.pow(Math.sin(Math.PI * fr), 0.5); // 1 at the edges between locks
    c = tint(c, root, 0.55 * crease * crease);
    // darker roots near the scalp, slightly brighter lower down (the ends are sun-bleached)
    const rootT = 1 - smoothstep(0.0, 0.05, lp[1] - line(lp[0], lp[2]));
    c = tint(c, root, rootT * 0.55);
    c = tint(c, light, 0.2 * smoothstep(-0.02, -0.2, lp[1]));
    return c;
  };
  return [{
    name: "hair", material: "hair", shape: hairWorld, ...bounds, h: q.hair.h, tris: q.hair.tris,
    color: withAO(colorFn, hairWorld, { small: 0.006, large: 0.03, strength: 0.55 }),
    weights: (p) => {
      // the hair follows the head; the ends resting on the shoulders blend towards the chest so they do not cut through the jacket when the head turns
      const t = smoothstep(1.445, 1.56, p[1]);
      if (t > 0.999) return { index: [BONE_INDEX.head, 0, 0, 0], weight: [1, 0, 0, 0] };
      const out = [{ bi: BONE_INDEX.head, w: t }, { bi: BONE_INDEX.chest, w: (1 - t) * 0.65 }, { bi: BONE_INDEX.neck, w: (1 - t) * 0.35 }].filter((e) => e.w > 0);
      const index = [0, 0, 0, 0], weight = [0, 0, 0, 0];
      out.forEach((e, i) => { index[i] = e.bi; weight[i] = e.w; });
      return { index, weight };
    },
    lockBorder: true
  }];
}

// ---------------------------------------------------------------------------------------------
// shared helpers for the garments
// ---------------------------------------------------------------------------------------------
const frac = (v) => v - Math.floor(v);
const fbm = (x, y, z, s) => 0.6 * noise3(x * s, y * s, z * s) + 0.3 * noise3(x * s * 2.1 + 5.2, y * s * 2.1, z * s * 2.1 + 1.3) + 0.1 * noise3(x * s * 4.3, y * s * 4.3 + 3.1, z * s * 4.3);
const normalAt = (shape, p, e = 0.002) => norm3([shape.d(p[0] + e, p[1], p[2]) - shape.d(p[0] - e, p[1], p[2]), shape.d(p[0], p[1] + e, p[2]) - shape.d(p[0], p[1] - e, p[2]), shape.d(p[0], p[1], p[2] + e) - shape.d(p[0], p[1], p[2] - e)]);
// piecewise-linear interpolation of [[y, v], ...]
const interp = (pts, y) => {
  if (y <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) if (y <= pts[i + 1][0]) return mix(pts[i][1], pts[i + 1][1], (y - pts[i][0]) / (pts[i + 1][0] - pts[i][0]));
  return pts[pts.length - 1][1];
};
// the point of `shape`'s front surface at (x, y) and its normal
const onFront = (shape, x, y, lift = 0) => {
  const z = surfaceZ(shape, x, y, 0.3, 0.0);
  const n = normalAt(shape, [x, y, z]);
  return { p: [x + n[0] * lift, y + n[1] * lift, z + n[2] * lift], n };
};
// a small dome (stud / snap) sitting on a surface: radius r, height h (sunk by a third)
function domeAt(p, n, r, h, sink = 0.33) {
  const up = Math.abs(n[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const ax = norm3(cross3(up, n)), ay = norm3(cross3(n, ax));
  const c = [p[0] + n[0] * h * (1 - sink * 2), p[1] + n[1] * h * (1 - sink * 2), p[2] + n[2] * h * (1 - sink * 2)];
  return ellipsoidAxes(c, ax, ay, n, r, r, h);
}
// chain of tapered capsules through points
function tubeThrough(points, radii, k = 0.004) {
  const caps = [];
  for (let i = 0; i < points.length - 1; i++) caps.push(capsule(points[i], points[i + 1], radii[i], radii[i + 1]));
  return union(k, ...caps);
}
// distance (metres) from (x, y) to a polyline in the (x, y) plane
function polyDist2(x, y, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], abx = b[0] - a[0], aby = b[1] - a[1];
    const l2 = abx * abx + aby * aby || 1e-9;
    const t = clamp(((x - a[0]) * abx + (y - a[1]) * aby) / l2, 0, 1);
    best = Math.min(best, Math.hypot(x - a[0] - abx * t, y - a[1] - aby * t));
  }
  return best;
}
const line1 = (d, w, soft = 0.0012) => 1 - smoothstep(w - soft, w + soft, d);

// Elliptical loft along y: sections [y, cx, cz, rx, rz] (Catmull-Rom between them). Distance is the iq ellipse approximation in the xz plane combined with
// flat caps at the ends: an approximate SDF that never over-estimates much, so the mesher and the smooth blends behave.
function loft(secs) {
  const n = secs.length, y0 = secs[0][0], y1 = secs[n - 1][0];
  const at = (y) => {
    let i = 0;
    while (i < n - 2 && y > secs[i + 1][0]) i++;
    const t = clamp((y - secs[i][0]) / (secs[i + 1][0] - secs[i][0]), 0, 1);
    const P = (j) => secs[clamp(j, 0, n - 1)];
    const out = [0, 0, 0, 0];
    for (let a = 0; a < 4; a++) {
      const p0 = P(i - 1)[a + 1], p1 = P(i)[a + 1], p2 = P(i + 1)[a + 1], p3 = P(i + 2)[a + 1];
      out[a] = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
    }
    return out;
  };
  let maxR = 0, cyc = 0;
  for (const s of secs) { maxR = Math.max(maxR, s[3], s[4] + Math.abs(s[1]) + Math.abs(s[2])); cyc += s[0]; }
  return {
    c: [0, (y0 + y1) / 2, 0], r: (y1 - y0) / 2 + maxR + 0.05,
    d: (x, y, z) => {
      const [cx, cz, rx, rz] = at(clamp(y, y0, y1));
      const px = (x - cx) / rx, pz = (z - cz) / rz;
      const k0 = Math.hypot(px, pz), k1 = Math.hypot(px / rx, pz / rz);
      const a = k1 < 1e-9 ? -Math.min(rx, rz) : (k0 * (k0 - 1)) / k1;
      const b = Math.max(y0 - y, y - y1);
      return a > 0 || b > 0 ? Math.hypot(Math.max(a, 0), Math.max(b, 0)) : Math.max(a, b);
    }
  };
}
const inset = (shape, o) => ({ c: shape.c, r: shape.r, d: (x, y, z) => shape.d(x, y, z) + o }); // o > 0 shrinks

// ---- torso: the jacket's outer surface (a fitted, cropped biker jacket: narrow waist, hips just covered)
const TORSO_SECS = [
  [0.965, 0.0, 0.160, 0.108],
  [1.02, 0.0, 0.158, 0.106],
  [1.095, 0.002, 0.153, 0.1],
  [1.17, 0.006, 0.152, 0.103],
  [1.245, 0.01, 0.162, 0.112],
  [1.315, 0.008, 0.171, 0.12],
  [1.385, 0.0, 0.173, 0.11],
  [1.435, -0.008, 0.162, 0.1],
  [1.475, -0.014, 0.125, 0.084],
  [1.52, -0.016, 0.07, 0.06]
];
const torsoLoft = loft(TORSO_SECS);
const NECK_AXIS = [[0, 1.41, -0.012], [0, 1.7, -0.012]];

// the opening of the jacket: x of the left (+x) and right (-x) front edges against y; the left edge is the diagonal zip line
const EDGE_L = [[0.98, 0.172], [1.1, 0.12], [1.2, 0.083], [1.3, 0.054], [1.38, 0.036], [1.44, 0.02], [1.48, 0.0]];
const EDGE_R = [[0.98, -0.1], [1.1, -0.092], [1.2, -0.086], [1.3, -0.085], [1.38, -0.09], [1.44, -0.08], [1.48, -0.06]];
const TOP_EASE = 0.0085; // the top's surface lies this much below the jacket's
