// Parts of customer B (scripts/characters/defs/visitor-b.js): big voluminous 1980s golden-blond hair, black leather biker jacket (lapels, diagonal zip,
// epaulettes, studs, snaps, belt), black scoop top, wide black belt with a silver buckle, high-waisted tapered leopard-print trousers, black pointed
// ankle boots, gold hoop earrings, a small red ribbon pin. Everything is an SDF sculpt in character space (metres, feet at y = 0, facing +z, the
// character's LEFT is +x), baked by bake.mjs. Shared helpers (sdf.js, parts.js, rig.js, util.js) are imported read-only; everything specific to this
// character lives here.
import {
  ellipsoid, ellipsoidAxes, ellipsoidRot, capsule, torus, roundBox, plane, strand, ribbon, union, subtract, displace,
  smoothstep, mix, clamp, noise3, smin, smax
} from "./sdf.js";
import { hairShell, withAO, boundsFrom, tint, bodyWeights, LEG_BONES, sleeve } from "./parts.js";
import { BONE_INDEX, proximityWeights } from "./rig.js";
import { lobePoint } from "./head-visitor-b.js";
import { norm3, sub3, add3, scale3, cross3 } from "./util.js";

// ---------------------------------------------------------------------------------------------
// HAIR (head-local coordinates, placed by ctx.place). Big feathered 1980s hair, built from two layers:
//  1. a smooth big volume (teased crown, full sides, long back cascade) whose surface is carved into layered locks by an analytic stripe field
//     (the stripes run from a whorl at the back of the crown, swept and waved). The field is PERIODIC around the head (integer harmonics of the
//     azimuth, lock ids taken modulo the lock count), so there is no seam at the back. Three relief scales (locks, pairs of locks, sub-locks) plus a
//     fine strand ripple on hi. Each lock ends at its own length in a blunt rounded tip (layered, feathered ends, no drips). Each lock has its own
//     tone (golden base, pale highlight streaks, a few deeper lowlights), with lighter sub-lock streaks and slightly darker roots and creases;
//  2. a thin scalp shell that feathers into the skin at the hairline.
// ---------------------------------------------------------------------------------------------
const hash1 = (i) => { let h = Math.imul(i | 0, 374761393) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };

export function bigHair(ctx, { base, light, dark, root }) {
  const { q, HS, hc, local, head } = ctx;
  const sk = head.bare;
  const lowLod = q.hair.h > 0.003;
  const ampK = lowLod ? 1.3 : 1.0;

  // ---- hairline: a soft front line, lower at the temples (a faint widow's peak at the parting), sides and nape
  const PART = 0.012;
  const line = (x, z) => {
    const wf = smoothstep(0.0, 0.055, z), wb = smoothstep(-0.015, -0.075, z);
    const ax = Math.abs(x);
    const wob = 0.0014 * Math.sin(x * 190 + z * 40) + 0.002 * Math.sin(x * 83 + 1.3);
    const yf = 0.07 - 0.034 * smoothstep(0.028, 0.07, ax) + 0.004 * Math.exp(-(((x - PART) / 0.022) ** 2)) + wob;
    const ys = 0.026 + wob * 0.5;
    const yb = -0.064 + Math.max(0, ax - 0.05) * 1.2;
    return wf * yf + wb * yb + (1 - wf - wb) * ys;
  };
  const yFront = (x) => line(x, 0.07);
  const scalp = hairShell(sk, line, { thick: 0.0075, thin: 0.003, feather: 0.026 });

  // ---- the volume
  const vol = union(0.05,
    ellipsoid(0, 0.09, -0.032, 0.09, 0.106, 0.108),                                // teased crown
    ellipsoid(0, 0.106, -0.006, 0.076, 0.062, 0.062),                              // lift over the forehead (behind the hairline)
    ellipsoidRot(-0.098, 0.0, -0.05, 0.052, 0.112, 0.07, 0, 0, -0.1),             // fullness at the sides (the front stops about at the ears)
    ellipsoidRot(0.098, 0.0, -0.05, 0.052, 0.112, 0.07, 0, 0, 0.1),
    ellipsoid(0, -0.04, -0.09, 0.11, 0.16, 0.074),                                 // back mass
    ellipsoid(0, -0.16, -0.106, 0.12, 0.115, 0.05),                                // cascade down the back
    ellipsoidRot(-0.112, -0.105, -0.04, 0.034, 0.108, 0.05, 0, 0, -0.1),           // side locks resting on the shoulders
    ellipsoidRot(0.112, -0.105, -0.04, 0.034, 0.108, 0.05, 0, 0, 0.1)
  );
  const massD = (x, y, z) => smin(vol.d(x, y, z), sk.d(x, y, z) - 0.008, 0.02);

  // ---- the lock field: lock coordinate phi (radians) around the whorl, twisted (the fringe is swept to her right) and warped into S-waves.
  // Only integer multiples of the azimuth appear, and N is even (the pair term uses phi / 2), so everything is continuous across the back.
  const N = 16;
  const lockInfo = (x, y, z) => {
    const az = Math.atan2(x, z + 0.04) + 0.9 * smoothstep(0.17, -0.02, y);
    const n1 = noise3(x * 18 + 3.1, y * 18, z * 18 + 7.7) - 0.5;
    const phi = N * az + 3.0 * Math.sin(17 * y + az + 0.6) + 1.0 * Math.sin(38 * y - 2 * az + 1.0) + 2.2 * n1;
    const f = phi / (2 * Math.PI);
    const k = Math.floor(f);
    return { id: ((k % N) + N) % N, fr: f - k, phi };
  };
  const ridgeProfile = (fr) => Math.pow(Math.sin(Math.PI * fr), 0.62);
  const frac = (v) => v - Math.floor(v);
  const reliefAmp = 0.0064 * ampK;
  // each lock ends at its own length, in a blunt rounded tip (the hem rises only near the lock edges)
  const HEM = -0.274;
  const hemOf = (x, z, li) => HEM + 0.012 * Math.sin(x * 38 + z * 16) + 0.026 * (hash1(li.id * 5 + 2) - 0.45) + 0.018 * (1 - Math.sqrt(Math.sin(Math.PI * li.fr)));
  const massWithRelief = (x, y, z) => {
    const dm0 = massD(x, y, z);
    if (dm0 > 0.035 || dm0 < -0.045) return smax(dm0, HEM - 0.02 - y, 0.02);
    const li = lockInfo(x, y, z);
    const { id, fr, phi } = li;
    const dm = smax(dm0, hemOf(x, z, li) - y, 0.01);
    // each lock swells and fades along its length (leaf-like layering): amplitude follows a slow wave of y, different for every lock
    const sw = 0.5 + 0.5 * Math.sin(14 * y + hash1(id * 3 + 1) * 6.28);
    const a = reliefAmp * (0.45 + 0.9 * hash1(id * 7 + 3)) * (0.35 + 0.65 * sw);
    const r2 = 0.0034 * ampK * ridgeProfile(frac(phi / (4 * Math.PI) + 0.31));      // pairs of locks
    const r3 = (lowLod ? 0.0008 : 0.0011) * ridgeProfile(frac((3 * phi) / (2 * Math.PI) + 0.17)); // sub-locks
    const az0 = Math.atan2(x, z + 0.03);
    const wave = 0.0038 * ampK * Math.sin(3 * az0 + 20 * y + 1.2);
    const fine = lowLod ? 0 : 0.0004 * Math.sin(8 * phi + 9 * y + 2.0 * (noise3(x * 70, y * 25, z * 70) - 0.5));
    return dm - a * ridgeProfile(fr) - r2 - r3 + wave - fine;
  };
  // the face stays free: in front of z = -0.005, inside |x| < xLim(y), below the front hairline. Below the cheeks the curtains stand further out.
  // The cut walls (the inner side of the curtains) get a vertical strand relief so they do not read as a flat membrane.
  const xLim = (y) => 0.066 + 0.03 * smoothstep(-0.02, -0.12, y);
  const faceFree = (x, y, z) => Math.min(
    xLim(y) - Math.abs(x) + 0.0016 * Math.sin(z * 310 + 3 * Math.sin(y * 40)),
    z + 0.005 + 0.0016 * Math.sin(x * 290 + 3 * Math.sin(y * 37)),
    yFront(x) - y);
  const clip = (d, x, y, z, k = 0.026) => smax(d, faceFree(x, y, z), k);

  const hairLocal = {
    c: vol.c, r: vol.r + 0.12,
    d: (x, y, z) => {
      const ds = scalp.d(x, y, z), dm = clip(massWithRelief(x, y, z), x, y, z);
      // near the front and side hairline the hair thickens gradually from the thin scalp shell (no wig-like awning over the forehead)
      const t = 1 - (1 - smoothstep(0.0, 0.06, y - line(x, z))) * smoothstep(-0.025, 0.03, z);
      const d = t > 0.999 ? smin(ds, dm, 0.006) : ds + (smin(ds, dm, 0.006) - ds) * t;
      return smax(d, faceFree(x, y, z), 0.004);
    }
  };
  const hairWorld = ctx.place(hairLocal);
  const bounds = { min: [-0.2 * HS + hc[0], -0.34 * HS + hc[1], -0.23 * HS + hc[2]], max: [0.2 * HS + hc[0], 0.23 * HS + hc[1], 0.14 * HS + hc[2]] };

  // ---- colour: one tone per lock (hash), lighter sub-lock streaks, darker roots / creases, sun-lightened ends
  const tone = (k) => (k > 0 ? tint(base, light, Math.min(1, k)) : tint(base, dark, Math.min(1, -k)));
  const lockTone = (id) => {
    const h = hash1(id * 13 + 5), h2 = hash1(id * 29 + 11);
    let k = (h - 0.5) * 0.45;
    if (h2 < 0.44) k = 0.5 + 0.5 * hash1(id + 77);        // champagne highlight streak
    else if (h2 > 0.88) k = -0.45 - 0.3 * hash1(id + 91); // deeper honey lowlight
    return tone(k);
  };
  const colorFn = (p) => {
    const lp = local(p);
    const { id, fr, phi } = lockInfo(lp[0], lp[1], lp[2]);
    let c = lockTone(id);
    // sub-lock streaks (three per lock) and, on hi, fine strands
    const sub = Math.sin(3 * phi + hash1(id * 17 + 9) * 6.28);
    c = sub > 0 ? tint(c, light, 0.26 * sub) : tint(c, dark, -0.1 * sub);
    if (!lowLod) { const st = Math.sin(9 * phi + 7 * lp[1]); c = st > 0 ? tint(c, light, 0.1 * st) : tint(c, dark, -0.07 * st); }
    const crease = 1 - Math.pow(Math.sin(Math.PI * fr), 0.5);
    c = tint(c, root, 0.32 * crease * crease);
    const rootT = 1 - smoothstep(0.0, 0.07, lp[1] - line(lp[0], lp[2]));
    c = tint(c, root, rootT * 0.25 * (1 - 0.5 * smoothstep(-0.01, 0.03, lp[2])));
    c = tint(c, light, 0.24 * smoothstep(-0.04, -0.22, lp[1])); // sun-lightened lengths and ends
    // the inner side of the hair behind the neck and beside the cheeks stays a little in shadow
    const inner = smoothstep(0.125, 0.085, Math.abs(lp[0])) * smoothstep(-0.03, -0.09, lp[1]) * smoothstep(0.04, -0.04, lp[2]);
    c = [c[0] * (1 - 0.18 * inner), c[1] * (1 - 0.2 * inner), c[2] * (1 - 0.22 * inner)];
    return c;
  };
  return [{
    name: "hair", material: "hair", shape: hairWorld, ...bounds, h: q.hair.h, tris: q.hair.tris,
    // baked AO, eased off along the hairline (the thin feathered edge sits on the skin and would otherwise get a dark wig-like rim)
    color: (() => {
      const ao = withAO(colorFn, hairWorld, { small: 0.006, large: 0.035, strength: 0.45, occluders: ctx.headShape });
      return (p, n) => {
        const lp = local(p);
        const e = (1 - smoothstep(0.004, 0.035, lp[1] - line(lp[0], lp[2]))) * smoothstep(-0.03, 0.02, lp[2]);
        return e > 0.001 ? tint(ao(p, n), colorFn(p), 0.7 * e) : ao(p, n);
      };
    })(),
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
// GARMENTS. Everything below is built in CHARACTER space (metres, y up, +z forward, +x = her left).
// Layers, from the inside out (offsets from the "body" loft, positive = outwards):
//   chest skin -0.0035 | black top -0.002 | trousers / belt 0 .. +0.006 | jacket cut floor -0.0075 | jacket +0.0125 (+ plates)
// The jacket is a solid whose front is opened by a wedge-shaped cut that stops 7.5 mm under the body, so the top, the belt and the trousers
// show through; the jacket never has to be a hollow shell. Raised details (lapels, epaulettes, hem band, cuffs, welts) are "plates": slabs that
// follow the jacket surface, limited by a 2D polygon / slab (see plate()).
// ---------------------------------------------------------------------------------------------
const isHi = (q) => q.body.h < 0.007;
const T = (q, hi, lo) => (isHi(q) ? hi : lo);
const hash3i = (x, y, z) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };
const fbm = (x, y, z, s) => 0.6 * noise3(x * s, y * s, z * s) + 0.3 * noise3(x * s * 2.1 + 5.2, y * s * 2.1, z * s * 2.1 + 1.3) + 0.1 * noise3(x * s * 4.3, y * s * 4.3 + 3.1, z * s * 4.3);
const normalAt = (shape, p, e = 0.0015) => norm3([shape.d(p[0] + e, p[1], p[2]) - shape.d(p[0] - e, p[1], p[2]), shape.d(p[0], p[1] + e, p[2]) - shape.d(p[0], p[1] - e, p[2]), shape.d(p[0], p[1], p[2] + e) - shape.d(p[0], p[1], p[2] - e)]);
const interp = (pts, y) => { // piecewise-linear interpolation of [[y, v], ...]
  if (y <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) if (y <= pts[i + 1][0]) return mix(pts[i][1], pts[i + 1][1], (y - pts[i][0]) / (pts[i + 1][0] - pts[i][0]));
  return pts[pts.length - 1][1];
};
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cr = (p0, p1, p2, p3, t) => 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
// Catmull-Rom through 3D points -> dense polyline
function spline3(pts, per = 8) {
  const out = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const P = (j) => pts[Math.max(0, Math.min(n - 1, j))];
    for (let s = 0; s < per; s++) { const t = s / per; out.push([0, 1, 2].map((a) => cr(P(i - 1)[a], P(i)[a], P(i + 1)[a], P(i + 2)[a], t))); }
  }
  out.push(pts[n - 1]);
  return out;
}

// signed distance to a 2D polygon (iq's sdPolygon)
function polySD(x, y, P) {
  let d = (x - P[0][0]) * (x - P[0][0]) + (y - P[0][1]) * (y - P[0][1]), s = 1;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const ex = P[j][0] - P[i][0], ey = P[j][1] - P[i][1], wx = x - P[i][0], wy = y - P[i][1];
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
    const bx = wx - ex * t, by = wy - ey * t;
    d = Math.min(d, bx * bx + by * by);
    const c1 = y >= P[i][1], c2 = y < P[j][1], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}
const polyBounds = (P) => { const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]); const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, r: Math.hypot(x1 - x0, y1 - y0) / 2 }; };
// a polygon in the (x, y) plane, extruded along z (zc, zr = centre and half-length used for the bounding sphere)
function prismXY(P, zc = 0.05, zr = 0.3) { const b = polyBounds(P); return { c: [b.cx, b.cy, zc], r: b.r + zr, d: (x, y) => polySD(x, y, P) }; }
// a polygon in the (x, z) plane, extruded along y between y0 and y1
function prismXZ(P, y0, y1) { const b = polyBounds(P); return { c: [b.cx, (y0 + y1) / 2, b.cy], r: b.r + (y1 - y0) / 2, d: (x, y, z) => Math.max(polySD(x, z, P), y0 - y, y - y1) }; }
// a slab / plate that follows `base`'s surface from `down` below to `up` above it, limited by `region` (a shape whose d < 0 inside)
function plate(base, region, up, down, k = 0.0016) {
  return {
    c: region.c, r: region.r + up + 0.03,
    d: (x, y, z) => {
      const r = region.d(x, y, z);
      if (r > 0.02) return r;
      const b = base.d(x, y, z);
      return smax(smax(b - up, -b - down, k), r, k);
    }
  };
}

// Elliptical loft along y: sections [y, cx, cz, rx, rz] (Catmull-Rom between them), flat caps at both ends.
function loft(secs) {
  const n = secs.length, y0 = secs[0][0], y1 = secs[n - 1][0];
  const at = (y) => {
    let i = 0;
    while (i < n - 2 && y > secs[i + 1][0]) i++;
    const t = clamp((y - secs[i][0]) / (secs[i + 1][0] - secs[i][0]), 0, 1);
    const P = (j) => secs[clamp(j, 0, n - 1)];
    const out = [0, 0, 0, 0];
    for (let a = 0; a < 4; a++) out[a] = cr(P(i - 1)[a + 1], P(i)[a + 1], P(i + 1)[a + 1], P(i + 2)[a + 1], t);
    return out;
  };
  let maxR = 0;
  for (const s of secs) maxR = Math.max(maxR, s[3] + Math.abs(s[1]), s[4] + Math.abs(s[2]));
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
const grow = (shape, o) => ({ c: shape.c, r: shape.r + Math.abs(o), d: (x, y, z) => shape.d(x, y, z) - o }); // o > 0 grows

// the point where a ray from o along d first enters `shape` (marching, then bisection)
function rayHit(shape, o, d, t0 = 0, t1 = 0.6, step = 0.003) {
  let t = t0;
  while (t < t1 && shape.d(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t) > 0) t += step;
  let lo = Math.max(t0, t - step), hi = t;
  for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (shape.d(o[0] + d[0] * m, o[1] + d[1] * m, o[2] + d[2] * m) > 0) lo = m; else hi = m; }
  const tt = (lo + hi) / 2;
  const p = [o[0] + d[0] * tt, o[1] + d[1] * tt, o[2] + d[2] * tt];
  return { p, n: normalAt(shape, p) };
}
const frontOf = (shape, x, y) => rayHit(shape, [x, y, 0.32], [0, 0, -1], 0, 0.42);   // surface seen from the front at (x, y)
const topOf = (shape, x, z) => rayHit(shape, [x, 1.65, z], [0, -1, 0], 0, 0.4);       // surface seen from above at (x, z)

// ---- the body loft (what lies under the clothes) -------------------------------------------------------------------------------
// sections [y, cx, cz, rx, rz]: a waist about 1.5 cm narrower than before, a small lumbar curve (the back comes forward at the waist), the seat
// further back, and a flatter chest loft so the bust (separate ellipsoids) shows in profile
const BODY_SECS = [
  [0.85, 0, -0.004, 0.155, 0.100],
  [0.93, 0, -0.006, 0.160, 0.106],
  [0.99, 0, -0.002, 0.155, 0.102],
  [1.06, 0, 0.006, 0.137, 0.092],
  [1.13, 0, 0.010, 0.117, 0.084],
  [1.20, 0, 0.010, 0.122, 0.087],
  [1.27, 0, 0.004, 0.136, 0.092],
  [1.33, 0, 0.0, 0.146, 0.096],
  [1.39, 0, -0.002, 0.150, 0.092],
  [1.44, 0, -0.006, 0.128, 0.078],
  [1.485, 0, -0.012, 0.075, 0.056],
  [1.53, 0, -0.013, 0.036, 0.034],
  [1.58, 0, -0.013, 0.033, 0.032]
];
// the opening of the jacket: the left (+x) edge is the diagonal zip line; the right (-x) edge hangs almost straight. [x, y] from the collar to the hem.
const EDGE_L = [[0.075, 1.58], [0.028, 1.50], [0.030, 1.44], [0.041, 1.38], [0.056, 1.30], [0.084, 1.20], [0.120, 1.10], [0.150, 1.02], [0.172, 0.95], [0.182, 0.86]];
const EDGE_R = [[-0.075, 1.58], [-0.046, 1.50], [-0.060, 1.44], [-0.080, 1.38], [-0.090, 1.30], [-0.093, 1.20], [-0.096, 1.10], [-0.100, 1.02], [-0.104, 0.95], [-0.106, 0.86]];
const edgeX = (E, y) => interp(E.map((p) => [p[1], p[0]]).reverse(), y);
const sortY = (E) => E.slice().sort((a, b) => a[1] - b[1]);
// the neckline of the black top (a wide scoop): y of the edge at x
const necklineY = (x) => 1.305 + 9.5 * x * x;

let _shapes = null;
function sharedShapes() {
  if (_shapes) return _shapes;
  const S = {};
  const bust = [-1, 1].map((s) => ellipsoid(s * 0.05, 1.287, 0.052, 0.056, 0.054, 0.056));
  S.body = union(0.04, loft(BODY_SECS), ...bust);
  S.floor = grow(S.body, -0.0075);

  // ---- the jacket
  const JOFF = 0.0135;
  const hemY = (x, z) => 0.958 + 0.014 * smoothstep(-0.02, 0.11, z) - 0.012 * smoothstep(0.0, -0.1, z);
  const bodyClip = { c: S.body.c, r: S.body.r + 0.02, d: (x, y, z) => smax(smax(S.body.d(x, y, z) - JOFF, y - 1.5, 0.02), hemY(x, z) - y, 0.004) };
  const slL = sleeve(1, { r: [0.056, 0.05, 0.043], cuff: 0.004, hole: 0.03 }), slR = sleeve(-1, { r: [0.056, 0.05, 0.043], cuff: 0.004, hole: 0.03 });
  S.sleeves = [slL, slR];
  const yokes = [-1, 1].map((s) => capsule([s * 0.05, 1.462, -0.012], [s * 0.17, 1.43, 0.0], 0.046, 0.054));
  const collarLoft = loft([[1.44, 0, -0.014, 0.1, 0.078], [1.466, 0, -0.015, 0.084, 0.07], [1.497, 0, -0.016, 0.077, 0.068], [1.526, 0, -0.016, 0.083, 0.073]]);
  const neckHole = capsule([0, 1.40, -0.016], [0, 1.75, -0.02], 0.053, 0.053);
  const torso = union(0.03, bodyClip, ...yokes, collarLoft);
  let jb = union(0.014, torso, slL.shape, slR.shape);
  jb = subtract(jb, neckHole, 0.006);
  S.jacketBase = jb;
  // what the torso bones own (jacketWeights): the body without the arms, the yokes stopping short of the shoulder joint
  S.torsoCore = union(0.03, bodyClip, ...[-1, 1].map((s) => capsule([s * 0.05, 1.462, -0.012], [s * 0.115, 1.445, -0.006], 0.046, 0.05)), collarLoft);

  // ---- plates (raised leather panels)
  const plates = [];
  const lapel = (outer, E, dx, y0, y1) => {
    const inner = sortY(E).filter((p) => p[1] >= y0 && p[1] <= y1).map((p) => [p[0] + dx, p[1]]);
    return outer.concat(inner);
  };
  S.lapelL = lapel([[0.03, 1.512], [0.074, 1.514], [0.108, 1.47], [0.121, 1.442], [0.158, 1.408], [0.168, 1.352], [0.160, 1.282], [0.138, 1.222]], EDGE_L, -0.012, 1.215, 1.44).slice();
  S.lapelR = lapel([[-0.046, 1.512], [-0.078, 1.514], [-0.108, 1.472], [-0.121, 1.444], [-0.156, 1.41], [-0.165, 1.35], [-0.156, 1.28], [-0.132, 1.222]], EDGE_R, 0.012, 1.215, 1.44).slice();
  plates.push(plate(jb, prismXY(S.lapelL, 0.1, 0.12), 0.0048, 0.01), plate(jb, prismXY(S.lapelR, 0.1, 0.12), 0.0048, 0.01));
  // epaulettes (a strap from the collar to the sleeve seam, pointed at the sleeve end)
  S.epaulette = [[0.06, -0.034], [0.06, 0.028], [0.176, 0.036], [0.198, 0.0], [0.176, -0.036]];
  for (const s of [-1, 1]) plates.push(plate(jb, prismXZ(S.epaulette.map(([x, z]) => [s * x, z]), 1.40, 1.62), 0.0048, 0.012));
  // hem band + cuff bands
  plates.push(plate(jb, { c: [0, 0.97, 0], r: 0.3, d: (x, y, z) => Math.max(y - (hemY(x, z) + 0.034), Math.abs(x) - 0.215) }, 0.0045, 0.01));
  for (const sl of S.sleeves) {
    const u = norm3(sub3(sl.wr, sl.el)), C = [sl.wr[0] - u[0] * 0.03, sl.wr[1] - u[1] * 0.03, sl.wr[2] - u[2] * 0.03];
    plates.push(plate(jb, { c: C, r: 0.09, d: (x, y, z) => Math.abs((x - C[0]) * u[0] + (y - C[1]) * u[1] + (z - C[2]) * u[2]) - 0.0185 }, 0.0036, 0.01));
  }
  let jp = union(0.003, jb, ...plates);
  // the opening
  S.wedge = EDGE_R.concat(EDGE_L.slice().reverse());
  const floorS = S.floor;
  const wedgeCut = { c: [0, 1.25, 0.1], r: 0.5, d: (x, y, z) => Math.max(polySD(x, y, S.wedge), -z, -floorS.d(x, y, z)) };
  let jc = subtract(jp, wedgeCut, 0.003);
  // top-stitching: a fine groove 6 mm inside the edge of the lapels, epaulettes and hem band
  const stitchLine = (d) => Math.exp(-(((d + 0.006) / 0.0009) ** 2));
  S.stitch = (x, y, z) => {
    let v = 0;
    if (z > 0.02) v = Math.max(stitchLine(polySD(x, y, S.lapelL)), stitchLine(polySD(x, y, S.lapelR)));
    if (y > 1.4 && Math.abs(z) < 0.05) v = Math.max(v, stitchLine(polySD(Math.abs(x), z, S.epaulette)));
    if (Math.abs(x) < 0.205) v = Math.max(v, Math.exp(-(((y - (hemY(x, z) + 0.0285)) / 0.0009) ** 2)));
    return v;
  };
  jc = displace(jc, (x, y, z) => leatherCreases(x, y, z) + 0.0011 * S.stitch(x, y, z));
  S.jacket = jc;
  S.hemY = hemY;
  return (_shapes = S);
}

// leather creases: narrow valleys (soft crest between them) at the elbows and wrists, ruched forearms, a few diagonal pulls at the waist
const valley = (ph) => Math.pow(0.5 + 0.5 * Math.sin(ph), 3);
function leatherCreases(x, y, z) {
  const ax = Math.abs(x);
  const n1 = noise3(x * 13 + 2.1, y * 13, z * 13 + 5.3) - 0.5, n2 = noise3(x * 31, y * 31 + 1.7, z * 31) - 0.5;
  let v = 0.0034 * n1 + 0.0011 * n2;
  const arm = smoothstep(0.2, 0.235, ax) * smoothstep(0.82, 0.9, y);
  if (arm > 0) {
    // a few soft bends at the inner elbow and a slight stacking above the cuff (no ring stack: that read as latex)
    const elbow = Math.exp(-(((y - 1.14) / 0.06) ** 2));
    v += arm * (0.0028 * elbow * valley(y * 105 + n1 * 9 + z * 30) + 0.001 * smoothstep(1.06, 0.96, y) * valley(y * 90 + n1 * 8 + 1) + 0.0009 * smoothstep(1.3, 1.2, y) * valley(y * 60 + x * 40 + n1 * 6 + 2));
  }
  // the body: pulls from the waist, soft vertical drape at the sides
  const body = smoothstep(0.205, 0.17, ax);
  v += body * (0.0019 * valley(y * 60 + x * 70 + n1 * 5 + 1.3) * smoothstep(1.05, 1.15, y) * smoothstep(1.36, 1.25, y) + 0.0012 * valley(x * 120 + n1 * 5));
  return v;
}

// ---------------------------------------------------------------------------------------------
// colours
// ---------------------------------------------------------------------------------------------
const LEATHER = [0.052, 0.05, 0.056];
const LEATHER_WORN = [0.13, 0.115, 0.105];
const SILVER = [0.82, 0.84, 0.88], GUNMETAL = [0.3, 0.31, 0.34], GOLD = [0.96, 0.76, 0.32];

// ---------------------------------------------------------------------------------------------
// parts
// ---------------------------------------------------------------------------------------------
// Skin weights of the jacket and of everything that sits on it (trim). Plain proximity skinning pulled the torso flank and hem into the raised
// right arm (a cape / bat-wing flap under the armpit in her shop pose), so the weights are decided by WHICH volume a vertex belongs to: the
// sleeve tube follows the arm bones, the torso follows hips / spine / chest / neck, and the two only blend inside a narrow band (about 2 cm) at
// the armpit and the shoulder seam (same approach as the shopkeeper's jacket).
const TORSO_BONES = ["hips", "spine", "chest", "neck"];
const ARM_PAIRS = [["upperArm.L", "foreArm.L"], ["upperArm.R", "foreArm.R"]];
// mix weight sets: pairs = [[{index, weight}, factor], ...] -> the 4 strongest bones, normalised
function blendWeights(pairs) {
  const acc = new Map();
  for (const [w, f] of pairs) {
    if (f <= 0) continue;
    w.index.forEach((bi, j) => { if (w.weight[j] > 0) acc.set(bi, (acc.get(bi) || 0) + w.weight[j] * f); });
  }
  const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((t, e) => t + e[1], 0) || 1;
  const index = [0, 0, 0, 0], weight = [0, 0, 0, 0];
  top.forEach((e, j) => { index[j] = e[0]; weight[j] = e[1] / sum; });
  return { index, weight };
}
function jacketWeights({ lo = -0.006, hi = 0.012 } = {}) {
  const S = sharedShapes();
  return (p) => {
    const i = p[0] >= 0 ? 0 : 1; // S.sleeves[0] is her left (+x)
    const dA = S.sleeves[i].shape.d(p[0], p[1], p[2]);
    const dT = S.torsoCore.d(p[0], p[1], p[2]);
    const k = smoothstep(lo, hi, dT - dA); // 0 = torso, 1 = arm
    if (k < 0.001) return proximityWeights(p, TORSO_BONES, { power: 4, soft: 0.02 });
    if (k > 0.999) return proximityWeights(p, ARM_PAIRS[i], { power: 4, soft: 0.02 });
    return blendWeights([[proximityWeights(p, TORSO_BONES, { power: 4, soft: 0.02 }), 1 - k], [proximityWeights(p, ARM_PAIRS[i], { power: 4, soft: 0.02 }), k]]);
  };
}

function jacketPart(q) {
  const S = sharedShapes();
  const colorFn = (p) => {
    const cv = leatherCreases(p[0], p[1], p[2]);
    const st = S.stitch(p[0], p[1], p[2]);
    const wear = smoothstep(-0.0008, -0.0038, cv) * (0.5 + 0.5 * noise3(p[0] * 40, p[1] * 40, p[2] * 40));
    let c = tint(LEATHER, LEATHER_WORN, 0.48 * wear);
    // a little lived-in variation: soft lighter patches on the elbows, shoulders and hem, and a fine grain
    const rub = smoothstep(0.55, 0.85, noise3(p[0] * 9 + 4.2, p[1] * 9, p[2] * 9 + 1.7));
    c = tint(c, LEATHER_WORN, 0.22 * rub);
    const g = (noise3(p[0] * 7 + 1.1, p[1] * 7, p[2] * 7) - 0.5) * 0.016 + (noise3(p[0] * 90, p[1] * 90, p[2] * 90) - 0.5) * 0.01;
    c = [c[0] + g, c[1] + g, c[2] + g];
    c = tint(c, [0.2, 0.19, 0.18], 0.55 * st);
    const k = 1 - 0.32 * smoothstep(0.0022, 0.0075, cv);
    return [c[0] * k, c[1] * k, c[2] * k];
  };
  return {
    name: "jacket", material: "leather", shape: S.jacket, min: [-0.345, 0.84, -0.2], max: [0.345, 1.6, 0.21],
    h: T(q, 0.0027, 0.0042), tris: T(q, 15000, 5600), color: withAO(colorFn, S.jacket, { small: 0.01, large: 0.05, strength: 0.55 }),
    weights: jacketWeights(), lockBorder: true
  };
}

// The chest skin seen in the jacket opening. Its upper end is a NECK COLUMN that copies the head's neck (head-visitor-b.js neckAxis, placed in
// character space) 1.2 mm inside it and flares into the chest with a soft blend, so the head's neck tube enters the chest at a shallow angle
// (no shelf at y about 1.38-1.42); the colour uses the head's own neck skin function, so there is no colour step either.
function chestPart(q, ctx) {
  const S = sharedShapes();
  const { head, HS, hc, local } = ctx;
  const toChar = (v) => [hc[0] + v[0] * HS, hc[1] + v[1] * HS, hc[2] + v[2] * HS];
  const ax = head.neckAxis;
  const nA = toChar(ax.a), nB = toChar(ax.b);
  const rA = ax.ra * HS - 0.0012, rB = ax.rb * HS - 0.0012;
  // the column, from below the chest surface to just under the jaw
  const tUp = (1.585 - nB[1]) / (nA[1] - nB[1]), tDn = (1.39 - nB[1]) / (nA[1] - nB[1]);
  const at = (t) => [nB[0] + (nA[0] - nB[0]) * t, nB[1] + (nA[1] - nB[1]) * t, nB[2] + (nA[2] - nB[2]) * t];
  const column = capsule(at(tDn), at(tUp), rB + (rA - rB) * tDn, rB + (rA - rB) * tUp);
  const base = {
    c: S.body.c, r: S.body.r,
    d: (x, y, z) => smax(smax(smax(S.body.d(x, y, z) + 0.0035, necklineY(x) - 0.007 - y, 0.004), y - 1.5, 0.012), Math.abs(x) - 0.118, 0.01)
  };
  // collar bones
  const bones = [-1, 1].map((s) => {
    const pts = [[0.024, 1.455], [0.06, 1.447], [0.1, 1.434]].map(([x, y]) => frontOf(base, s * x, y).p);
    return strand(pts.map((p) => [p[0], p[1], p[2] - 0.0008]), [0.0048, 0.0052, 0.0044], 0.003);
  });
  const torsoSkin = union(0.014, union(0.03, base, column), ...bones);
  const shape = { c: torsoSkin.c, r: torsoSkin.r, d: (x, y, z) => smax(torsoSkin.d(x, y, z), -z - 0.034, 0.01) };
  const colorFn = (p) => {
    let c = head.neckSkin(local(p));
    c = tint(c, [0.9, 0.55, 0.47], 0.08 * Math.exp(-(((p[0]) / 0.05) ** 2 + ((p[1] - 1.385) / 0.05) ** 2))); // a flush on the upper chest
    c = tint(c, [c[0] * 0.9, c[1] * 0.85, c[2] * 0.85], 0.35 * smoothstep(1.36, 1.3, p[1]) * Math.exp(-((p[0] / 0.06) ** 2))); // the cleavage shadow
    return c;
  };
  return {
    name: "chest", material: "skin", shape, min: [-0.13, 1.28, -0.08], max: [0.13, 1.62, 0.13], h: T(q, 0.0021, 0.0032), tris: T(q, 2400, 900),
    color: withAO(colorFn, shape, { small: 0.006, large: 0.03, strength: 0.3 }), lockBorder: false,
    // the chest as before; the neck column takes the head part's neck weights (character-builder headWeights: head / neck / chest, power 5)
    weights: (p) => {
      const t = smoothstep(1.42, 1.47, p[1]);
      const a = t < 1 ? proximityWeights(p, ["chest", "neck", "spine"], { power: 4, soft: 0.02 }) : null;
      const b = t > 0 ? proximityWeights(p, ["head", "neck", "chest"], { power: 5, soft: 0.01 }) : null;
      return !b ? a : !a ? b : blendWeights([[a, 1 - t], [b, t]]);
    }
  };
}

function topPart(q) {
  const S = sharedShapes();
  const base = grow(S.body, -0.002);
  const shape = {
    c: base.c, r: base.r,
    d: (x, y, z) => {
      let d = smax(smax(smax(smax(base.d(x, y, z), y - necklineY(x), 0.003), 1.15 - y, 0.004), Math.abs(x) - 0.125, 0.006), -z - 0.025, 0.006);
      const edge = necklineY(x) - y;
      d -= 0.0016 * (1 - smoothstep(0.0, 0.011, edge)); // the rolled neckline
      d += 0.0012 * (noise3(x * 55, y * 55, z * 55) - 0.5);
      return d;
    }
  };
  const colorFn = (p) => {
    const edge = necklineY(p[0]) - p[1];
    let c = [0.043, 0.043, 0.049];
    c = tint(c, [0.085, 0.082, 0.09], 0.5 * (1 - smoothstep(0.0, 0.007, edge)));
    const f = (noise3(p[0] * 90, p[1] * 90, p[2] * 90) - 0.5) * 0.012;
    return [c[0] + f, c[1] + f, c[2] + f];
  };
  return {
    name: "top", material: "knit", shape, min: [-0.14, 1.13, -0.04], max: [0.14, 1.47, 0.14], h: T(q, 0.0022, 0.0034), tris: T(q, 2400, 1000),
    color: withAO(colorFn, shape, { small: 0.01, large: 0.04, strength: 0.5 }), weights: bodyWeights(["chest", "spine", "neck"]), lockBorder: false
  };
}

// ---- trousers: high-waisted, full at the hips and thighs, tapered to the ankle
const LEG = (s) => ({ hip: [s * 0.088, 0.905, 0.0], knee: [s * 0.098, 0.52, 0.014], ankle: [s * 0.1, 0.115, -0.006] });
let _trousers = null;
function trousersShape() {
  if (_trousers) return _trousers;
  const S = sharedShapes();
  const waistTop = 1.172;
  const pelvis = { c: S.body.c, r: S.body.r, d: (x, y, z) => smax(S.body.d(x, y, z), y - waistTop, 0.008) };
  const legs = [-1, 1].map((s) => {
    const L = LEG(s);
    const thigh = capsule(L.hip, L.knee, 0.092, 0.069), shin = capsule(L.knee, L.ankle, 0.069, 0.0525);
    const kneeCap = ellipsoid(L.knee[0], L.knee[1] + 0.005, L.knee[2] + 0.014, 0.058, 0.06, 0.05);
    return union(0.03, thigh, shin, kneeCap);
  });
  let shape = union(0.045, pelvis, ...legs);
  for (const s of [-1, 1]) { const L = LEG(s); shape = subtract(shape, capsule([L.ankle[0], 0.03, L.ankle[2]], [L.ankle[0], 0.16, L.ankle[2]], 0.0385, 0.0385), 0.004); }
  shape = subtract(shape, plane([0, 0.072, 0], [0, 1, 0]), 0.003);
  const creased = displace(shape, (x, y, z) => {
    const ax = Math.abs(x);
    const n1 = noise3(x * 12 + 3.3, y * 12, z * 12) - 0.5;
    let v = 0.0022 * n1 + 0.0006 * (noise3(x * 30, y * 30, z * 30) - 0.5);
    v += 0.0018 * smoothstep(0.36, 0.1, y) * valley(y * 100 + n1 * 5 + (x > 0 ? 0 : 2));          // fabric stacking above the ankle
    v += 0.0013 * Math.exp(-(((y - 0.52) / 0.05) ** 2)) * valley(y * 120 + n1 * 6 + z * 30);         // behind the knees
    const crotch = Math.exp(-(((y - 0.86) / 0.07) ** 2)) * smoothstep(0.12, 0.02, ax);
    v += 0.0014 * crotch * valley((x * 140 + y * 70) + n1 * 4);                                         // pulls from the crotch
    return v;
  });
  return (_trousers = { shape: creased, plain: shape });
}

// leopard print: a light tan ground with near-black rosettes. Two offset layers of 3D cells (so the pattern is dense everywhere on the legs, whatever
// the depth of the feature points); each rosette is a ring around a feature point, kept well inside its cell (no polygonal outlines), broken into
// 3-5 crescents (the gaps come from a smooth noise of the direction from the centre), around a slightly deeper tan-amber centre; some cells hold a
// small solid spot instead. hi: tight, crisp crescents; lo: bigger cells, wider and softer rings with a filled centre, so the coarse mesh renders
// soft dark blobs with a lighter heart instead of shards.
const LEO = { base: [0.79, 0.655, 0.46], light: [0.88, 0.79, 0.62], warm: [0.7, 0.54, 0.34], centre: [0.6, 0.42, 0.24], dark: [0.055, 0.04, 0.03] };
function leopardLayer(c, p, hiQ, cell, off, seed) {
  const s = 1 / cell;
  const x = p[0] * s + off, y = p[1] * s + off * 0.7, z = p[2] * s + off * 0.4;
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let b1 = 9, h1 = 0, f1 = null, c1 = null;
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const cx = ix + dx, cy = iy + dy, cz = iz + dz;
    const fx = cx + 0.25 + 0.5 * hash3i(cx + 11 + seed, cy, cz), fy = cy + 0.25 + 0.5 * hash3i(cx, cy + 17 + seed, cz), fz = cz + 0.25 + 0.5 * hash3i(cx, cy, cz + 23 + seed);
    const d = Math.hypot(x - fx, y - fy, z - fz);
    if (d < b1) { b1 = d; h1 = hash3i(cx + seed, cy, cz); f1 = [fx, fy, fz]; c1 = [cx, cy, cz]; }
  }
  const hr = hash3i(c1[0] + 5 + seed, c1[1], c1[2]);
  if (h1 < 0.72) {
    // direction from the rosette centre: drives the irregular outline, the crescent thickness and the gaps
    const ux = (x - f1[0]) / (b1 || 1), uy = (y - f1[1]) / (b1 || 1), uz = (z - f1[2]) / (b1 || 1);
    const na = noise3(ux * 1.6 + hr * 13, uy * 1.6 + h1 * 7, uz * 1.6 + 2.1);
    const brk = noise3(ux * 2.1 + hr * 17, uy * 2.1 + h1 * 11, uz * 2.1);
    const R = ((hiQ ? 0.29 : 0.3) + 0.06 * hr) * (0.84 + 0.32 * na);            // rosette radius (cell units), lumpy outline
    const w = hiQ ? (0.07 + 0.012 * noise3(p[0] * 70, p[1] * 70 + 3, p[2] * 70)) * (0.65 + 0.6 * brk) : 0.1;
    const ring = Math.exp(-(((b1 - R) / w) ** 2));
    const solid = smoothstep(hiQ ? 0.36 : 0.3, hiQ ? 0.48 : 0.46, brk);            // 3-5 crescents with gaps
    const inner = 1 - smoothstep(R - Math.max(w, 0.05) * 1.3, R - Math.max(w, 0.05) * 0.4, b1);
    c = tint(c, LEO.centre, inner * (hiQ ? 0.45 : 0.55));
    c = tint(c, LEO.dark, clamp(ring * (hiQ ? 0.05 + 1.0 * solid : 0.5 + 0.42 * solid), 0, 1) * (hiQ ? 0.97 : 0.86));
  } else if (h1 < 0.9) {
    const R = (hiQ ? 0.1 : 0.13) + 0.05 * hr;                                    // a small solid spot
    c = tint(c, LEO.dark, (1 - smoothstep(R * 0.6, R * (hiQ ? 1.05 : 1.35), b1)) * 0.95);
  }
  return c;
}
function leopard(p, hiQ) {
  const nb = fbm(p[0] + 4.1, p[1], p[2], 7);
  let c = tint(LEO.base, LEO.light, smoothstep(0.4, 0.8, nb) * 0.45);
  c = tint(c, LEO.warm, smoothstep(0.5, 0.2, nb) * 0.25);
  const cell = hiQ ? 0.062 : 0.074;
  c = leopardLayer(c, p, hiQ, cell, 0, 0);
  c = leopardLayer(c, p, hiQ, cell * 1.13, 0.5, 101);
  if (hiQ) { // small filler spots between the rosettes
    const s2 = 1 / 0.034, x = p[0] * s2 + 0.3, y = p[1] * s2, z = p[2] * s2 + 0.6;
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let b1 = 9, h = 1;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy, cz = iz + dz;
      const d = Math.hypot(x - cx - 0.3 - 0.4 * hash3i(cx + 41, cy, cz), y - cy - 0.3 - 0.4 * hash3i(cx, cy + 43, cz), z - cz - 0.3 - 0.4 * hash3i(cx, cy, cz + 47));
      if (d < b1) { b1 = d; h = hash3i(cx + 53, cy, cz); }
    }
    const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    if (h < 0.4 && lum > 0.5) c = tint(c, LEO.dark, (1 - smoothstep(0.12, 0.2, b1)) * 0.9);
  }
  return c;
}

function trousersPart(q) {
  const { shape } = trousersShape();
  const hiQ = isHi(q);
  const colorFn = (p) => {
    let c = leopard(p, hiQ);
    const hem = 1 - smoothstep(0.07, 0.115, p[1]);
    c = tint(c, [c[0] * 0.8, c[1] * 0.78, c[2] * 0.8], hem * 0.5);
    return c;
  };
  return {
    name: "trousers", material: "cloth", shape, min: [-0.215, 0.07, -0.16], max: [0.215, 1.22, 0.16], h: T(q, 0.0025, 0.0044), tris: T(q, 18000, 5800),
    color: withAO(colorFn, shape, { small: 0.012, large: 0.05, strength: 0.2 }), weights: bodyWeights(LEG_BONES), lockBorder: true
  };
}

// ---- belt: a wide black leather belt on the waistband, holes, a keeper
const BELT_Y = [1.133, 1.18];
function beltPart(q) {
  const S = sharedShapes();
  const waist = { c: S.body.c, r: S.body.r, d: (x, y, z) => S.body.d(x, y, z) };
  const region = { c: [0, 1.157, 0.05], r: 0.25, d: (x, y, z) => Math.max(y - BELT_Y[1], BELT_Y[0] - y, Math.abs(x) - 0.14, -z - 0.005) };
  let shape = plate(waist, region, 0.0068, 0.003, 0.0012);
  // punch holes to the wearer's left of the buckle, and a keeper loop
  const holes = [];
  for (let i = 0; i < 5; i++) { const x = 0.052 + i * 0.0185; const f = frontOf(waist, x, 1.157); holes.push(ellipsoidAxes(lerp3(f.p, f.n, 0.0055), [1, 0, 0], [0, 1, 0], f.n, 0.0042, 0.0042, 0.0042)); }
  for (const h of holes) shape = subtract(shape, h, 0.0008);
  const kp = frontOf(waist, 0.098, 1.157);
  const keeper = plate(waist, { c: [0.098, 1.157, 0.08], r: 0.06, d: (x, y, z) => Math.max(Math.abs(x - 0.098) - 0.0048, Math.abs(y - 1.157) - 0.027, -z) }, 0.0105, 0.004, 0.0012);
  shape = union(0.002, shape, keeper);
  const colorFn = (p) => {
    const hole = holes.reduce((m, h) => Math.min(m, h.d(p[0], p[1], p[2])), 1);
    let c = tint([0.045, 0.043, 0.048], [0.1, 0.092, 0.085], 0.35 * (noise3(p[0] * 60, p[1] * 60, p[2] * 60)));
    c = tint(c, [0.11, 0.1, 0.095], 0.6 * (1 - smoothstep(0.0003, 0.0018, Math.abs(p[1] - BELT_Y[1] + 0.0016))));  // stitched edge, lighter
    c = tint(c, [0.02, 0.02, 0.02], 0.9 * (1 - smoothstep(0.0, 0.0022, hole + 0.0012)));
    return c;
  };
  return {
    name: "belt", material: "leather", shape, min: [-0.15, BELT_Y[0] - 0.01, -0.02], max: [0.15, BELT_Y[1] + 0.01, 0.13], h: T(q, 0.0017, 0.0026), tris: T(q, 1800, 600),
    color: withAO(colorFn, shape, { small: 0.004, large: 0.02, strength: 0.5 }), weights: bodyWeights(["hips", "spine", "chest"]), lockBorder: false
  };
}

// ---- pointed ankle boots, small heel
function bootShape(s) {
  const x = s * 0.1;
  const shaft = capsule([x, 0.175, -0.012], [x, 0.075, -0.008], 0.0335, 0.0365);
  const counter = ellipsoid(x, 0.062, -0.026, 0.0345, 0.05, 0.038);
  const instep = ellipsoidAxes([x, 0.058, 0.04], [1, 0, 0], [0, 0.96, 0.28], [0, -0.28, 0.96], 0.034, 0.03, 0.085);
  const toeBox = ellipsoid(x, 0.024, 0.108, 0.0325, 0.0235, 0.072);
  const point = capsule([x, 0.021, 0.128], [x, 0.0125, 0.2], 0.0185, 0.0075);
  let b = union(0.018, shaft, counter, instep, toeBox);
  b = union(0.012, b, point);
  // heel block, arch lifted between the ball and the heel, flat sole
  const heel = capsule([x, 0.043, -0.036], [x, 0.0035, -0.034], 0.0185, 0.0165);
  b = union(0.01, b, heel);
  b = subtract(b, ellipsoid(x, -0.004, 0.034, 0.06, 0.03, 0.036), 0.012);
  b = union(0.008, b, ellipsoid(x, 0.03, 0.0, 0.031, 0.018, 0.03));
  b = subtract(b, plane([0, 0, 0], [0, 1, 0]), 0.002);
  return smaxShape(b, (x2, y) => y - 0.17, 0.004);   // the top opening is hidden by the trousers
}
const smaxShape = (a, f, k) => ({ c: a.c, r: a.r, d: (x, y, z) => smax(a.d(x, y, z), f(x, y, z), k) });
function bootsPart(q) {
  const L = bootShape(1), R = bootShape(-1);
  const shape = union(0.004, L, R);
  const colorFn = (p) => {
    let c = [0.034, 0.032, 0.036];
    c = tint(c, [0.07, 0.065, 0.066], 0.4 * smoothstep(0.012, 0.06, p[1]));
    const sole = 1 - smoothstep(0.0075, 0.0105, p[1]);
    c = tint(c, [0.2, 0.17, 0.14], sole * 0.0);
    c = tint(c, [0.07, 0.055, 0.05], sole);
    const heelZ = 1 - smoothstep(-0.058, -0.012, p[2]);
    c = tint(c, [0.06, 0.05, 0.045], heelZ * (1 - smoothstep(0.03, 0.05, p[1])));
    return c;
  };
  return {
    name: "boots", material: "leather", shape, min: [-0.15, 0.0, -0.08], max: [0.15, 0.18, 0.23], h: T(q, 0.0021, 0.0033), tris: T(q, 4200, 1500),
    color: withAO(colorFn, shape, { small: 0.006, large: 0.03, strength: 0.55 }), weights: bodyWeights(["lowLeg.L", "foot.L", "lowLeg.R", "foot.R"], { power: 5, soft: 0.01 }), lockBorder: false
  };
}

// ---- metal trim (zips with a tooth strip, studs, snaps, buckles), the hoop earrings and the ribbon pin
// a zip: a flattened strip following a polyline on the jacket, its surface crenellated along the length (the teeth)
function zipStrip(path, { w = 0.0021, th = 0.0013, pitch = 0.0052, bump = 0.0005 } = {}) {
  const P = path.map((e) => e.p), N = path.map((e) => e.n), arc = [0];
  for (let i = 1; i < P.length; i++) arc.push(arc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]));
  let cx = 0, cy = 0, cz = 0;
  for (const p of P) { cx += p[0]; cy += p[1]; cz += p[2]; }
  cx /= P.length; cy /= P.length; cz /= P.length;
  let R = 0;
  for (const p of P) R = Math.max(R, Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz));
  const aspect = w / th;
  return {
    c: [cx, cy, cz], r: R + w + 0.01,
    d: (x, y, z) => {
      let best = Infinity, bi = 0, bt = 0;
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], b = P[i + 1], abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
        const l2 = abx * abx + aby * aby + abz * abz || 1e-9;
        const t = clamp(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / l2, 0, 1);
        const dx = x - a[0] - abx * t, dy = y - a[1] - aby * t, dz = z - a[2] - abz * t;
        const dd = dx * dx + dy * dy + dz * dz;
        if (dd < best) { best = dd; bi = i; bt = t; }
      }
      const a = P[bi], b = P[bi + 1];
      const qx = a[0] + (b[0] - a[0]) * bt, qy = a[1] + (b[1] - a[1]) * bt, qz = a[2] + (b[2] - a[2]) * bt;
      const nx = N[bi][0] + (N[bi + 1][0] - N[bi][0]) * bt, ny = N[bi][1] + (N[bi + 1][1] - N[bi][1]) * bt, nz = N[bi][2] + (N[bi + 1][2] - N[bi][2]) * bt;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const vx = x - qx, vy = y - qy, vz = z - qz;
      const vn = (vx * nx + vy * ny + vz * nz) / nl;
      const vt2 = vx * vx + vy * vy + vz * vz - vn * vn;
      const s = arc[bi] + bt * (arc[bi + 1] - arc[bi]);
      const rr = w + bump * Math.sin((2 * Math.PI * s) / pitch);
      return (Math.sqrt(Math.max(vt2, 0) + vn * vn * aspect * aspect) - rr) / aspect;
    }
  };
}
const domeAt = (p, n, r, h, sink = 0.33) => {
  const up = Math.abs(n[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const ax = norm3(cross3(up, n)), ay = norm3(cross3(n, ax));
  const c = [p[0] + n[0] * h * (1 - sink * 2), p[1] + n[1] * h * (1 - sink * 2), p[2] + n[2] * h * (1 - sink * 2)];
  return ellipsoidAxes(c, ax, ay, n, r, r, h);
};
// a snap = a flat disc with a raised centre
function snapAt(p, n, r, h) {
  const up = Math.abs(n[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const ax = norm3(cross3(up, n)), ay = norm3(cross3(n, ax));
  const base = roundBox([p[0] + n[0] * h * 0.1, p[1] + n[1] * h * 0.1, p[2] + n[2] * h * 0.1], ax, ay, n, r, r, h * 0.45, h * 0.4);
  return union(0.0012, base, domeAt(p, n, r * 0.55, h, 0.0));
}
function bucklePlate(c, ax, ay, az, hx, hy, hz, round, holeX, holeY) {
  const outer = roundBox(c, ax, ay, az, hx, hy, hz, round);
  const hole = roundBox(c, ax, ay, az, holeX, holeY, hz * 3, round * 0.7);
  return subtract(outer, hole, 0.0008);
}

let _belt = null;
function beltShapes() {
  if (_belt) return _belt;
  const S = sharedShapes();
  const waist = { c: S.body.c, r: S.body.r, d: (x, y, z) => S.body.d(x, y, z) };
  _belt = { waist, buckleP: frontOf({ c: S.body.c, r: S.body.r, d: (x, y, z) => S.body.d(x, y, z) - 0.0068 }, 0.0, 0.5 * (BELT_Y[0] + BELT_Y[1])) };
  return _belt;
}

function trimShapes(q) {
  const S = sharedShapes();
  const J = S.jacket;
  const hi = isHi(q);
  const bright = [], dark = [];
  const sc = hi ? 1 : 1.3; // coarser levels get slightly bigger studs
  const zipPath = (pts, lift = 0.0012) => pts.map(([x, y]) => { const f = frontOf(J, x, y); return { p: [f.p[0] + f.n[0] * lift, f.p[1] + f.n[1] * lift, f.p[2] + f.n[2] * lift], n: f.n }; });
  // the long diagonal zip on the closure flap
  const zy = [];
  for (let y = 1.5; y >= 0.975; y -= 0.014) zy.push(y);
  const mainPath = zipPath(zy.map((y) => [edgeX(EDGE_L, y) + 0.0058, y]));
  bright.push(zipStrip(mainPath, { pitch: hi ? 0.0056 : 0.0075, bump: hi ? 0.0006 : 0.0009 }));
  // slider and pull tab at the bottom
  const sl = mainPath[mainPath.length - 3];
  const slDir = norm3(sub3(mainPath[mainPath.length - 1].p, mainPath[mainPath.length - 6].p));
  const slAx = norm3(cross3(slDir, sl.n));
  dark.push(roundBox(lerp3(sl.p, sl.n, 0.0024), slAx, slDir, sl.n, 0.0072, 0.0105, 0.0028, 0.0022));
  const pullC = add3(add3(sl.p, scale3(sl.n, 0.0042)), scale3(slDir, -0.0205));
  dark.push(roundBox(pullC, slAx, slDir, norm3(cross3(slAx, slDir)), 0.0042, 0.0125, 0.0014, 0.0012));
  // pocket zips
  const pocket = (a, b) => { const pts = []; for (let i = 0; i <= 8; i++) pts.push([a[0] + (b[0] - a[0]) * (i / 8), a[1] + (b[1] - a[1]) * (i / 8)]); bright.push(zipStrip(zipPath(pts, 0.0008), { w: 0.0019, th: 0.0012, pitch: hi ? 0.0052 : 0.0072 })); };
  pocket([0.115, 1.15], [0.131, 1.176]);
  pocket([-0.109, 1.075], [-0.127, 1.034]);
  // studs and snaps
  const dome = (p, n, r, h) => bright.push(domeAt(p, n, r * sc, h * sc));
  for (const sgn of [-1, 1]) {
    for (const [x, y] of [[0.15, 1.388], [0.157, 1.35], [0.155, 1.31], [0.148, 1.27]]) { const f = frontOf(J, sgn * x, y); dome(f.p, f.n, 0.0034, 0.0027); }
    for (const zRow of [-0.015, 0.014]) {
      for (let i = 0; i < 5; i++) {
        if (!hi && i % 2) continue;
        const x = 0.094 + i * 0.0195, z = zRow + (zRow > 0 ? -0.0008 * i : 0.0008 * i);
        const f = topOf(J, sgn * x, z); dome(f.p, f.n, 0.0033, 0.0027);
      }
    }
    { const f = topOf(J, sgn * 0.076, 0.002); bright.push(snapAt(f.p, f.n, 0.0058 * sc, 0.0042)); }          // epaulette snap
    { const f = frontOf(J, sgn * 0.099, 1.463); bright.push(snapAt(f.p, f.n, 0.0048 * sc, 0.0036)); }        // collar snap
    // cuff: a snap and a short zip on the outer side
    const slv = S.sleeves[sgn > 0 ? 0 : 1], u = norm3(sub3(slv.wr, slv.el));
    const cuffC = [slv.wr[0] - u[0] * 0.03, slv.wr[1] - u[1] * 0.03, slv.wr[2] - u[2] * 0.03];
    const out = rayHit(J, [cuffC[0] + sgn * 0.2, cuffC[1], cuffC[2] - 0.01], [-sgn, 0, 0], 0, 0.3);
    bright.push(snapAt(out.p, out.n, 0.0047 * sc, 0.0036));
    const zp = []; for (let i = 0; i <= 5; i++) { const t = i / 5; const c2 = [cuffC[0] - u[0] * 0.02 + u[0] * 0.04 * t, cuffC[1] - u[1] * 0.02 + u[1] * 0.04 * t, cuffC[2] - u[2] * 0.02 + u[2] * 0.04 * t]; const h = rayHit(J, [c2[0] + sgn * 0.2, c2[1], c2[2] + 0.03], norm3([-sgn, 0, -0.35]), 0, 0.3); zp.push({ p: lerp3(h.p, h.n, 0.0009), n: h.n }); }
    bright.push(zipStrip(zp, { w: 0.0019, th: 0.0012, pitch: hi ? 0.005 : 0.007 }));
  }
  // hem band buckle (wearer's left)
  {
    const th = (52 * Math.PI) / 180, dir = [Math.sin(th), 0, Math.cos(th)];
    const yh = 0.982;
    const h = rayHit(J, [dir[0] * 0.3, yh, dir[2] * 0.3], [-dir[0], 0, -dir[2]], 0, 0.35);
    const tang = [Math.cos(th), 0, -Math.sin(th)];
    const c = lerp3(h.p, h.n, 0.0016);
    bright.push(bucklePlate(c, tang, [0, 1, 0], h.n, 0.0165, 0.0135, 0.0027, 0.0022, 0.0098, 0.0075));
    bright.push(roundBox(lerp3(c, h.n, 0.0016), tang, [0, 1, 0], h.n, 0.0016, 0.0125, 0.0022, 0.0012));
  }
  // the big belt buckle
  {
    const bp = beltShapes().buckleP;
    const c = lerp3(bp.p, bp.n, 0.0036);
    const az = bp.n, ax = [1, 0, 0], ay = norm3(cross3(az, ax));
    bright.push(bucklePlate(c, ax, ay, az, 0.0315, 0.0225, 0.0034, 0.0032, 0.0238, 0.0152));
    bright.push(roundBox(lerp3(c, az, 0.0012), ax, ay, az, 0.0016, 0.0158, 0.0026, 0.0012)); // the centre bar
    bright.push(capsule(add3(c, scale3(az, 0.0034)), add3(add3(c, scale3(ax, 0.0495)), scale3(az, 0.0034)), 0.0014, 0.001)); // the prong
  }
  return { bright, dark };
}

function trimPart(q) {
  const { bright, dark } = trimShapes(q);
  const shape = union(0.0012, ...bright, ...dark);
  const darkU = union(0.001, ...dark);
  const colorFn = (p) => {
    if (darkU.d(p[0], p[1], p[2]) < 0.0006) return GUNMETAL;
    return tint(SILVER, [0.55, 0.57, 0.62], 0.45 * (noise3(p[0] * 120, p[1] * 120, p[2] * 120)));
  };
  return {
    name: "trim", material: "metal", shape, min: [-0.345, 0.86, -0.08], max: [0.345, 1.52, 0.2], h: T(q, 0.0017, 0.0024), tris: T(q, 5600, 2000), error: 0.05,
    color: withAO(colorFn, shape, { small: 0.003, large: 0.012, strength: 0.4 }), weights: jacketWeights(), lockBorder: false
  };
}

// gold hoop earrings, rigid on the head (the lobes of head-visitor-b.js: VB_LOBE in head-local units, head scale HS about the head centre hc)
function hoopsPart(q, ctx) {
  const { HS, hc } = ctx;
  const R = 0.0195, r = 0.0019;
  const hoops = [-1, 1].map((s) => {
    const lp = lobePoint(ctx.head, s);
    const lobe = [lp[0] * HS + hc[0], lp[1] * HS + hc[1], lp[2] * HS + hc[2]];
    const c = [lobe[0] + s * 0.0012, lobe[1] - R + 0.0022, lobe[2] - 0.0012];   // the hoop passes through the lobe
    const n = norm3([s * 1, 0, 0.14]);
    return torus(c, n, R, r);
  });
  const shape = union(0.0008, ...hoops);
  return {
    name: "hoops", material: "metal", shape, min: [-0.11, 1.56, -0.04], max: [0.11, 1.67, 0.06], h: T(q, 0.0009, 0.0014), tris: T(q, 1200, 500), error: 0.03,
    color: () => GOLD, rigid: "head", lockBorder: false
  };
}

// a small red ribbon pin on the left lapel (the awareness-ribbon loop and two crossed tails)
function ribbonPart(q) {
  const S = sharedShapes();
  const f = frontOf(S.jacket, 0.123, 1.345);
  const n = f.n;
  const X = norm3(sub3([1, 0, 0], scale3(n, n[0]))), Y = norm3(cross3(n, X));
  const at = (u, v, lift = 0.0016) => add3(add3(add3(f.p, scale3(X, u)), scale3(Y, v)), scale3(n, lift));
  const tilt = (18 * Math.PI) / 180, ct = Math.cos(tilt), st = Math.sin(tilt);
  const rot = (u, v) => [u * ct - v * st, u * st + v * ct];
  const P = (u, v, l) => { const [a, b] = rot(u, v); return at(a, b, l); };
  const center = [0.04, 1.3, -0.12];
  const loopPts = [[0, 0.002], [-0.0068, 0.0105], [-0.0065, 0.0185], [0, 0.0235], [0.0065, 0.0185], [0.0068, 0.0105], [0, 0.002]].map(([u, v]) => P(u, v, 0.0019));
  const loop = ribbon(spline3(loopPts, 4), [0.0033, 0.0031], [0.0016, 0.0016], center);
  const t1 = ribbon([P(0, 0.002, 0.0024), P(-0.004, -0.008, 0.0024), P(-0.011, -0.0215, 0.0024)], [0.0034, 0.0029], [0.0014, 0.0014], center);
  const t2 = ribbon([P(0, 0.002, 0.0027), P(0.004, -0.008, 0.0027), P(0.0105, -0.0212, 0.0027)], [0.0034, 0.0029], [0.0014, 0.0014], center);
  const shape = union(0.0008, loop, t1, t2);
  const b = boundsFrom([P(0, 0.025, 0), P(-0.014, -0.025, 0), P(0.014, -0.025, 0), P(0, 0, 0.008)], 0.01);
  return {
    name: "ribbon", material: "cloth", shape, ...b, h: T(q, 0.0007, 0.0011), tris: T(q, 700, 360),
    color: withAO(() => [0.78, 0.07, 0.1], shape, { small: 0.002, large: 0.008, strength: 0.4 }), weights: bodyWeights(["chest", "spine"]), lockBorder: false
  };
}

export function garments(ctx) {
  const { q } = ctx;
  return [jacketPart(q), chestPart(q, ctx), topPart(q), trousersPart(q), beltPart(q), bootsPart(q), trimPart(q), hoopsPart(q, ctx), ribbonPart(q)];
}
