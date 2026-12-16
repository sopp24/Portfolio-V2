// Parts of customer B (scripts/characters/defs/visitor-b.js), phase-5 cast: big voluminous curly honey-brown hair, a mustard-yellow cropped
// blazer (notched lapels, sleeves pushed up to the forearm, one button) over a white tank, light-blue high-waisted jeans with a slim tan belt,
// brown ankle boots, small gold hoops. Everything is an SDF sculpt in character space (metres, feet at y = 0, facing +z, the character's LEFT
// is +x), baked by bake.mjs; the hair is built head-local and placed with ctx.place.
import {
  ellipsoid, ellipsoidAxes, ellipsoidRot, capsule, torus, roundBox, plane, strand, ribbon, union, subtract, displace, fromFn,
  smoothstep, mix, clamp, noise3, smin, smax
} from "./sdf.js";
import { hairShell, withAO, boundsFrom, tint, bodyWeights, BAKE } from "./parts.js";
import { BONE_INDEX, proximityWeights } from "./rig.js";
import { lobePoint } from "./head-visitor-b.js";
import { norm3, sub3, add3, scale3, cross3 } from "./util.js";
import { armSleeve, ARM, jeansParts, zoneWeights, dome } from "./garments.js";
import { rng, v3, scatterRoots, coilLock, shapeCloud } from "./realism.js";

// ---------------------------------------------------------------------------------------------
// HAIR (head-local, placed by ctx.place): big, voluminous, curly. A rounded mass (full crown, wide sides, chin-to-shoulder length) whose
// surface is made of CURL CLUSTERS: a jittered 3D cell field (one rounded clump per cell, with a spiral groove that reads as a ringlet at close
// range, darker crevices between clumps) + springy ringlets (realism kit coils) around the silhouette, the face and the ends, so the outline is
// broken and curly instead of a smooth helmet. Honey-brown with darker roots and lighter, sun-lightened ends; each clump has its own tone.
// ---------------------------------------------------------------------------------------------
const hash1 = (i) => { let h = Math.imul(i | 0, 374761393) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };
const hash3 = (i, j, k) => { let h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul(k | 0, 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };
export function curlyVolumeHair(ctx, { base, light, dark, root, anime = null }) {
  // anime (phase 8): { cell, ringR, ringCount, ringLen, front, relief, flat }: bigger, rounder curl clusters, fewer plump ringlets, flatter tones
  const A = anime || {};
  const { q, HS, hc, local, head } = ctx;
  const sk = head.bare;
  const hi = q.hair.h < 0.0024;
  const line = (x, z) => {
    const wf = smoothstep(0.0, 0.055, z), wb = smoothstep(-0.015, -0.075, z);
    const ax = Math.abs(x);
    const wob = 0.0016 * Math.sin(x * 190 + z * 40) + 0.002 * Math.sin(x * 83 + 1.3);
    const yf = (A.front ?? 0.074) - 0.03 * smoothstep(0.03, 0.07, ax) + wob;
    return wf * yf + wb * (-0.06 + Math.max(0, ax - 0.05) * 1.2) + (1 - wf - wb) * (0.028 + wob * 0.5);
  };
  const yFront = (x) => line(x, 0.07);
  const scalp = hairShell(sk, line, { thick: 0.007, thin: 0.0025, feather: 0.024 });
  const vol = union(0.05,
    ellipsoid(0, 0.085, -0.025, 0.128, 0.098, 0.13),                 // the crown, wide and high
    ellipsoid(0, 0.1, 0.012, 0.1, 0.06, 0.085),                       // volume over the forehead (behind the hairline)
    ellipsoidRot(-0.105, -0.01, -0.035, 0.07, 0.1, 0.095, 0, 0, -0.12), // full sides
    ellipsoidRot(0.105, -0.01, -0.035, 0.07, 0.1, 0.095, 0, 0, 0.12),
    ellipsoid(0, -0.03, -0.085, 0.13, 0.12, 0.085),                   // the back
    ellipsoidRot(-0.1, -0.085, -0.045, 0.055, 0.06, 0.07, 0, 0, -0.2), // ends above the shoulders
    ellipsoidRot(0.1, -0.085, -0.045, 0.055, 0.06, 0.07, 0, 0, 0.2),
    ellipsoid(0, -0.09, -0.085, 0.11, 0.06, 0.06),
    // phase 9 (A.frame): the curls come forward and lower: a curly fringe over the top of the forehead, fuller temples framing the face
    ...(A.frame ? [
      ellipsoid(0, 0.068, 0.05, 0.088, 0.032, 0.046),
      ellipsoidRot(-0.075, 0.012, 0.028, 0.032, 0.062, 0.042, 0, 0, -0.1), ellipsoidRot(0.075, 0.012, 0.028, 0.032, 0.062, 0.042, 0, 0, 0.1)
    ] : [])
  );
  const massD = (x, y, z) => smin(vol.d(x, y, z), sk.d(x, y, z) - 0.01, 0.025);
  // curl clusters: one rounded clump per jittered cell. Phase 6: a SMOOTH Voronoi distance (log-sum-exp over the neighbours) and a profile with
  // zero slope at its rim, so neighbouring clumps meet in soft rounded valleys instead of V creases (which the low LOD turned into facets);
  // bigger, fewer clumps; a gentle spiral groove on the high LOD only
  const S = A.cell ? A.cell * (hi ? 1 : 1.15) : hi ? 0.019 : 0.0235;
  const cellInfo = (x, y, z) => {
    const gx = x / S, gy = y / S, gz = z / S;
    const ix = Math.floor(gx), iy = Math.floor(gy), iz = Math.floor(gz);
    let f1 = 9, f2 = 9, best = null, sum = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy, cz = iz + dz;
      const px = cx + 0.2 + 0.6 * hash3(cx, cy, cz), py = cy + 0.2 + 0.6 * hash3(cy + 7, cz, cx), pz = cz + 0.2 + 0.6 * hash3(cz + 13, cx, cy);
      const d = Math.hypot(gx - px, gy - py, gz - pz);
      sum += Math.exp(-7 * d);
      if (d < f1) { f2 = f1; f1 = d; best = [cx, cy, cz, px, py, pz]; } else if (d < f2) f2 = d;
    }
    return { f1, f2, id: best, sf: -Math.log(Math.max(sum, 1e-9)) / 7 };
  };
  const curlRelief = (x, y, z) => {
    const { sf, id } = cellInfo(x, y, z);
    const t = clamp(sf / 0.72, 0, 1);
    const ball = (1 - t * t) * (1 - t * t);                                          // a rounded clump, flat-bottomed soft valley
    if (!hi) return S * (A.relief ?? 0.47) * ball;
    // a gentle spiral groove around the clump's axis (a ringlet seen end-on / side-on)
    const ax = (x / S - id[3]), ay = (y / S - id[4]), az = (z / S - id[5]);
    const spiral = Math.sin(Math.atan2(az, ax) * 2 + ay * 6 + hash3(id[0], id[1], id[2]) * 6.28);
    return S * ((A.relief ?? 0.47) * ball + 0.03 * spiral * ball);
  };
  const faceW = A.frame ? 0.064 : 0.068;
  const faceFree = (x, y, z) => Math.min(
    faceW + 0.028 * smoothstep(-0.02, -0.11, y) - Math.abs(x) + 0.004 * Math.sin(z * 250 + 3 * Math.sin(y * 40)),
    z + 0.004 + 0.003 * Math.sin(x * 260 + 3 * Math.sin(y * 37)),
    yFront(x) - y);
  const HEM = -0.13;
  const mass = (x, y, z) => {
    let d = massD(x, y, z);
    d = smax(d, HEM + 0.012 * Math.sin(x * 60 + z * 30) - y, 0.02);
    if (d > 0.04 || d < -0.04) return d;
    return d + 0.012 - curlRelief(x, y, z);
  };
  // ringlets: springy coils on the outer surface around the silhouette, the face and the ends
  const surf = { c: vol.c, r: vol.r + 0.05, d: (x, y, z) => smax(massD(x, y, z), HEM - 0.01 - y, 0.02) };
  const rand = rng(31);
  const locks = [];
  const roots = scatterRoots(surf, {
    count: A.ringCount ? Math.round(A.ringCount * (hi ? 1 : 0.6)) : hi ? 110 : 44, minDist: A.ringCount ? (hi ? 0.036 : 0.048) : hi ? 0.028 : 0.042, seed: 41, C: [0, 0.02, -0.03],
    sample: (r) => [(r() * 2 - 1) * 180, -70 + r() * 150],
    accept: ({ p }) => faceFree(p[0], p[1], p[2]) < -0.006 && (Math.abs(p[0]) > (A.frame ? 0.075 : 0.085) || p[1] > 0.1 || p[1] < -0.06 || p[2] < -0.1)
  });
  let seed = 51;
  for (const { p, n } of roots) {
    const down = v3.norm(v3.sub([0, -1, 0], v3.mul(n, -n[1])));
    const dir = v3.norm(v3.add(v3.add(down, v3.mul(n, 0.25)), [(rand() - 0.5) * 0.6, 0, (rand() - 0.5) * 0.6]));
    locks.push(coilLock(surf, v3.add(p, v3.mul(n, -0.004)), dir, {
      // phase 6: plumper, rounder ringlets (a thicker tube on a smaller helix, finely sampled): springy spirals, not spikes
      len: (hi ? 0.034 : 0.038) * (A.ringLen ?? 1) * (0.75 + 0.5 * rand()), step: hi ? 0.0024 : 0.003, hover: 0.004, grav: 0.35, A: (hi ? 0.0048 : 0.0055) * (A.ringR ? A.ringR / 0.006 : 1) * (0.85 + 0.3 * rand()),
      wl: (hi ? 0.017 : 0.021) * (A.ringR ? A.ringR / 0.006 : 1) * (0.9 + 0.2 * rand()), phase: rand() * 6.28, r: A.ringR ? A.ringR * (hi ? 1 : 1.2) : hi ? 0.0052 : 0.0068, tipCurl: 0.3, lift: 0.12, frizz: 0, seed: seed++
    }));
  }
  const cloud = shapeCloud(locks, { k: hi ? 0.0035 : 0.005, cell: 0.04 });
  const hairLocal = {
    c: vol.c, r: vol.r + 0.12,
    d: (x, y, z) => {
      const ds = scalp.d(x, y, z);
      let dm = smax(mass(x, y, z), faceFree(x, y, z), 0.02);
      if (dm < 0.06) dm = smin(dm, smax(cloud.d(x, y, z), faceFree(x, y, z) + 0.004, 0.004), hi ? 0.004 : 0.006);
      const t = 1 - (1 - smoothstep(0.0, 0.05, y - line(x, z))) * smoothstep(-0.025, 0.03, z);
      const d = t > 0.999 ? smin(ds, dm, 0.006) : ds + (smin(ds, dm, 0.006) - ds) * t;
      return smax(d, faceFree(x, y, z), 0.004);
    }
  };
  const hairWorld = ctx.place(hairLocal);
  const bounds = { min: [-0.21 * HS + hc[0], -0.2 * HS + hc[1], -0.23 * HS + hc[2]], max: [0.21 * HS + hc[0], 0.22 * HS + hc[1], 0.16 * HS + hc[2]] };
  const colorFn = (p) => {
    const lp = local(p);
    const { f1, f2, id } = cellInfo(lp[0], lp[1], lp[2]);
    const h = hash3(id[0] + 3, id[1], id[2]);
    const fl = A.flat ?? 1;
    let c = h < 0.35 ? tint(base, light, (0.25 + 0.6 * hash1(id[0] * 7 + id[2])) * fl) : h > 0.85 ? tint(base, dark, 0.45 * fl) : tint(base, light, (h - 0.5) * 0.4 * fl);
    c = tint(c, dark, (0.4 * (1 - smoothstep(0.0, 0.5, f2 - f1)) + 0.22 * smoothstep(0.35, 0.8, f1)) * fl);   // soft crevices between clumps
    const ringlet = cloud.d(lp[0], lp[1], lp[2]);
    if (ringlet < 0.002) c = tint(c, light, 0.25);                                                   // the springy ringlets catch the light
    const rootT = 1 - smoothstep(0.0, 0.06, lp[1] - line(lp[0], lp[2]));
    c = tint(c, root, rootT * 0.4 * (1 - 0.5 * smoothstep(-0.01, 0.03, lp[2])));
    c = tint(c, light, 0.22 * smoothstep(-0.02, -0.12, lp[1]));                                       // sun-lightened ends
    return c;
  };
  return [{
    name: "hair", material: "hair", shape: hairWorld, ...bounds, h: q.hair.h, tris: q.hair.tris, error: hi ? 0.012 : 0.022, lipschitz: 1.6,
    color: (() => {
      const ao = withAO(colorFn, hairWorld, { small: 0.006, large: 0.035, strength: 0.4, occluders: ctx.headShape });
      return (p, n) => {
        const lp = local(p);
        const e = (1 - smoothstep(0.004, 0.035, lp[1] - line(lp[0], lp[2]))) * smoothstep(-0.03, 0.02, lp[2]);
        return e > 0.001 ? tint(ao(p, n), colorFn(p), 0.7 * e) : ao(p, n);
      };
    })(),
    weights: (p) => {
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
// GARMENTS (character space). Layers from the inside out (offsets from the body loft): chest skin -0.0035 | white tank -0.002 | jeans |
// blazer +0.013 (+ the lapel plates). The blazer is a solid whose front is opened by a cut that stops 7.5 mm under the body (the tank shows).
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

const BODY_SECS = [
  [0.85, 0, -0.004, 0.155, 0.100], [0.93, 0, -0.006, 0.160, 0.106], [0.99, 0, -0.002, 0.155, 0.102], [1.06, 0, 0.006, 0.137, 0.092],
  [1.13, 0, 0.010, 0.117, 0.084], [1.20, 0, 0.010, 0.122, 0.087], [1.27, 0, 0.004, 0.136, 0.092], [1.33, 0, 0.0, 0.146, 0.096],
  [1.39, 0, -0.002, 0.150, 0.092], [1.44, 0, -0.006, 0.128, 0.078], [1.485, 0, -0.012, 0.075, 0.056], [1.53, 0, -0.013, 0.036, 0.034], [1.58, 0, -0.013, 0.033, 0.032]
];
// the opening of the blazer (worn open): [x, y] of her left edge from the collar to the hem; the right edge is its mirror
const EDGE = [[0.072, 1.58], [0.034, 1.5], [0.042, 1.44], [0.058, 1.38], [0.074, 1.3], [0.088, 1.22], [0.1, 1.15], [0.116, 1.07], [0.136, 1.0], [0.16, 0.92]];
const EDGE_L = EDGE, EDGE_R = EDGE.map(([x, y]) => [-x, y]);
const sortY = (E) => E.slice().sort((a, b) => a[1] - b[1]);
const necklineY = (x) => 1.352 + 8.5 * x * x;   // the white tank's scoop neckline
const MUSTARD = [0.84, 0.58, 0.12], MUSTARD_D = [0.62, 0.38, 0.06], MUSTARD_L = [0.92, 0.7, 0.24];
const SLEEVE_END = 0.5;                          // the sleeves are pushed up to half way down the forearm

let _shapes = null;
function sharedShapes() {
  if (_shapes) return _shapes;
  const S = {};
  const bust = [-1, 1].map((s) => ellipsoid(s * 0.05, 1.287, 0.052, 0.056, 0.054, 0.056));
  S.body = union(0.04, loft(BODY_SECS), ...bust);
  S.floor = grow(S.body, -0.0075);
  const JOFF = 0.0135;
  const hemY = (x, z) => 1.0 + 0.008 * smoothstep(-0.02, 0.11, z) - 0.01 * smoothstep(0.0, -0.1, z);
  const bodyClip = { c: S.body.c, r: S.body.r + 0.02, d: (x, y, z) => smax(smax(S.body.d(x, y, z) - JOFF, y - 1.5, 0.02), hemY(x, z) - y, 0.004) };
  // pushed-up sleeves: a little looser, bunched into a soft roll at the end
  const sl = [1, -1].map((s) => {
    const a = armSleeve(s, [0.058, 0.052, 0.049], { end: SLEEVE_END, hole: 0.036, back: 0.0 });
    const u = a.dir, roll = torus(sub3(a.tip, scale3(u, 0.008)), u, 0.046, 0.0095);
    const bunch = (x, y, z) => {
      const v = sub3([x, y, z], a.el), al = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
      const L = SLEEVE_END * 0.27;
      return 0.0032 * Math.exp(-(((al - L + 0.03) / 0.03) ** 2)) * Math.sin(al * 260 + noise3(x * 30, y * 30, z * 30) * 6);
    };
    const shape = union(0.008, { c: a.shape.c, r: a.shape.r + 0.01, d: (x, y, z) => a.shape.d(x, y, z) - bunch(x, y, z) }, subtract(roll, capsule(sub3(a.tip, scale3(u, 0.05)), add3(a.tip, scale3(u, 0.06)), 0.036, 0.036), 0.003));
    return { ...a, shape, s };
  });
  S.sleeves = sl;
  const yokes = [-1, 1].map((s) => capsule([s * 0.05, 1.462, -0.012], [s * 0.172, 1.432, 0.0], 0.047, 0.054));
  const collarLoft = loft([[1.44, 0, -0.014, 0.1, 0.078], [1.466, 0, -0.015, 0.084, 0.07], [1.497, 0, -0.016, 0.077, 0.068], [1.526, 0, -0.016, 0.083, 0.073]]);
  const neckHole = capsule([0, 1.40, -0.016], [0, 1.75, -0.02], 0.053, 0.053);
  const torso = union(0.03, bodyClip, ...yokes, collarLoft);
  let jb = union(0.014, torso, sl[0].shape, sl[1].shape);
  jb = subtract(jb, neckHole, 0.006);
  S.jacketBase = jb;
  S.torsoCore = union(0.03, bodyClip, ...[-1, 1].map((s) => capsule([s * 0.05, 1.462, -0.012], [s * 0.115, 1.445, -0.006], 0.046, 0.05)), collarLoft);
  // notched lapels (raised plates) and two flap pockets at the hem
  const lapel = (outer, E, dx, y0, y1) => outer.concat(sortY(E).filter((p) => p[1] >= y0 && p[1] <= y1).map((p) => [p[0] + dx, p[1]]));
  const LAP = [[0.046, 1.512], [0.078, 1.514], [0.104, 1.474], [0.122, 1.452], [0.15, 1.41], [0.158, 1.35], [0.148, 1.28], [0.112, 1.205]];
  S.lapelL = lapel(LAP, EDGE_L, -0.012, 1.2, 1.44);
  S.lapelR = lapel(LAP.map(([x, y]) => [-x, y]), EDGE_R, 0.012, 1.2, 1.44);
  const plates = [plate(jb, prismXY(S.lapelL, 0.1, 0.12), 0.006, 0.01), plate(jb, prismXY(S.lapelR, 0.1, 0.12), 0.006, 0.01)];
  S.flaps = [-1, 1].map((s) => [[s * 0.095, 1.072], [s * 0.165, 1.068], [s * 0.165, 1.046], [s * 0.095, 1.05]]);
  for (const f of S.flaps) plates.push(plate(jb, prismXY(f, 0.08, 0.1), 0.0028, 0.008));
  let jp = union(0.003, jb, ...plates);
  S.wedge = EDGE_R.concat(EDGE_L.slice().reverse());
  const floorS = S.floor;
  const wedgeCut = { c: [0, 1.25, 0.1], r: 0.5, d: (x, y, z) => Math.max(polySD(x, y, S.wedge), -z, -floorS.d(x, y, z)) };
  let jc = subtract(jp, wedgeCut, 0.003);
  const stitchLine = (d) => Math.exp(-(((d + 0.005) / 0.0008) ** 2));
  S.stitch = (x, y, z) => (z > 0.02 ? Math.max(stitchLine(polySD(x, y, S.lapelL)), stitchLine(polySD(x, y, S.lapelR))) : 0);
  jc = displace(jc, (x, y, z) => clothFolds(x, y, z) + 0.0008 * S.stitch(x, y, z));
  S.jacket = jc;
  S.hemY = hemY;
  return (_shapes = S);
}
// soft cloth folds: a few drape lines at the waist and the elbow, low-frequency lumps
const valley = (ph) => Math.pow(0.5 + 0.5 * Math.sin(ph), 3);
function clothFolds(x, y, z) {
  const ax = Math.abs(x);
  const n1 = noise3(x * 11 + 2.1, y * 11, z * 11 + 5.3) - 0.5, n2 = noise3(x * 26, y * 26 + 1.7, z * 26) - 0.5;
  let v = 0.0036 * n1 + 0.001 * n2;
  const arm = smoothstep(0.2, 0.235, ax) * smoothstep(0.98, 1.05, y);
  if (arm > 0) v += arm * 0.0024 * Math.exp(-(((y - 1.15) / 0.06) ** 2)) * valley(y * 100 + n1 * 9 + z * 30);
  const body = smoothstep(0.205, 0.17, ax);
  v += body * 0.0016 * valley(y * 55 + x * 60 + n1 * 5 + 1.3) * smoothstep(1.02, 1.1, y) * smoothstep(1.3, 1.2, y);
  return v * BAKE.folds;
}

// skin weights: volume zones (see garments.js zoneWeights)
function jacketWeights() {
  const S = sharedShapes();
  return zoneWeights(S.sleeves.map((sl) => sl.shape), S.torsoCore);
}
function blendWeights(pairs) {
  const acc = new Map();
  for (const [w, f] of pairs) { if (f <= 0) continue; w.index.forEach((bi, j) => { if (w.weight[j] > 0) acc.set(bi, (acc.get(bi) || 0) + w.weight[j] * f); }); }
  const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((t, e) => t + e[1], 0) || 1;
  const index = [0, 0, 0, 0], weight = [0, 0, 0, 0];
  top.forEach((e, j) => { index[j] = e[0]; weight[j] = e[1] / sum; });
  return { index, weight };
}

function jacketPart(q) {
  const S = sharedShapes();
  const colorFn = (p) => {
    const [x, y, z] = p;
    // a soft wool / linen blend: a low-frequency value breakup, lighter on the fold crests, darker in the valleys
    const f = clothFolds(x, y, z);
    let c = tint(MUSTARD, f > 0 ? MUSTARD_L : MUSTARD_D, clamp(Math.abs(f) * 90, 0, 0.35));
    c = tint(c, MUSTARD_D, 0.12 * (noise3(x * 20, y * 20, z * 20) - 0.3));
    c = tint(c, MUSTARD_D, 0.5 * S.stitch(x, y, z));
    // the lapels: the facing is a touch lighter, a shadow line along their outer edge (where they lie on the front panel)
    if (z > 0.02) {
      const dl = Math.min(polySD(x, y, S.lapelL), polySD(x, y, S.lapelR));
      c = tint(c, MUSTARD_L, 0.25 * smoothstep(0.0, -0.004, dl));
      c = tint(c, [0.4, 0.24, 0.04], 0.55 * Math.exp(-(((dl - 0.0012) / 0.0016) ** 2)));
    }
    // the under-collar / lapel roll line a touch darker; pocket flap edges
    for (const fl of S.flaps) c = tint(c, MUSTARD_D, 0.4 * Math.exp(-((polySD(x, y, fl) / 0.0012) ** 2)) * (z > 0.03 ? 1 : 0));
    return c;
  };
  return {
    name: "jacket", material: "cloth", shape: S.jacket, min: [-0.345, 0.94, -0.2], max: [0.345, 1.6, 0.21],
    h: T(q, 0.0027, 0.0042), tris: T(q, 15000, 5300), color: withAO(colorFn, S.jacket, { small: 0.01, large: 0.05, strength: 0.55 }),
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
  // phase 9: 1.2 mm inside the head's neck at the bottom (where it takes over), 4 mm at the top: the simplified lo meshes never cross there
  const rA = ax.ra * HS - 0.004, rB = ax.rb * HS - 0.0012;
  // the column, from below the chest surface to just under the jaw
  const tUp = (1.585 - nB[1]) / (nA[1] - nB[1]), tDn = (1.39 - nB[1]) / (nA[1] - nB[1]);
  const at = (t) => [nB[0] + (nA[0] - nB[0]) * t, nB[1] + (nA[1] - nB[1]) * t, nB[2] + (nA[2] - nB[2]) * t];
  const column = capsule(at(tDn), at(tUp), rB + (ax.ra * HS - 0.0012 - rB) * tDn, rB + (rA - rB) * tUp);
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
    // phase 9: where the neck column crosses the head's neck (y > ~1.38) the colour is EXACTLY the head's neck skin (no flush, no AO): the
    // crossing of the two meshes left a jagged tone step across the neck in close-ups
    color: (() => { const ao = withAO(colorFn, shape, { small: 0.006, large: 0.03, strength: 0.3 }); return (p, n) => { const c = ao(p, n), t = smoothstep(1.37, 1.41, p[1]); if (t <= 0) return c; const h = head.neckSkin(local(p)); return [c[0] + (h[0] - c[0]) * t, c[1] + (h[1] - c[1]) * t, c[2] + (h[2] - c[2]) * t]; }; })(), lockBorder: false,
    // phase 9: the neck column shades with the head's neck normals (head-anime.js neckNormal) where the two meshes cross
    ...(head.neckNormal ? { normal: (p, n) => {
      const t = smoothstep(1.375, 1.425, p[1]);
      if (t <= 0) return n;
      const r = head.neckNormal(local(p)), m = [n[0] + (r[0] - n[0]) * t, n[1] + (r[1] - n[1]) * t, n[2] + (r[2] - n[2]) * t], l = Math.hypot(m[0], m[1], m[2]) || 1;
      return [m[0] / l, m[1] / l, m[2] / l];
    } } : {}),
    // the chest as before; the neck column takes the head part's neck weights (character-builder headWeights: head / neck / chest, power 5)
    weights: (p) => {
      const t = smoothstep(1.42, 1.47, p[1]);
      const a = t < 1 ? proximityWeights(p, ["chest", "neck", "spine"], { power: 4, soft: 0.02 }) : null;
      const b = t > 0 ? proximityWeights(p, ["head", "neck", "chest"], { power: 5, soft: 0.01 }) : null;
      return !b ? a : !a ? b : blendWeights([[a, 1 - t], [b, t]]);
    }
  };
}

// the white ribbed tank: a scoop neckline; phase 11: knotted at the waist (a knot just off-centre on the waistband, the fabric gathered
// towards it, two short tails) and a small silver star brooch on the left of the chest
const KNOT = [0.034, 1.182];   // above the belt
function topPart(q) {
  const S = sharedShapes();
  const base = grow(S.body, -0.002);
  const kz = frontOf(base, KNOT[0], KNOT[1]).p;
  const knot = union(0.006, ellipsoid(kz[0], kz[1], kz[2] + 0.008, 0.019, 0.015, 0.014),
    ellipsoidRot(kz[0] + 0.012, kz[1] - 0.024, kz[2] + 0.006, 0.011, 0.022, 0.007, 0, 0, 0.5), ellipsoidRot(kz[0] - 0.01, kz[1] - 0.022, kz[2] + 0.006, 0.01, 0.02, 0.007, 0, 0, -0.35));
  const shape = {
    c: base.c, r: base.r,
    d: (x, y, z) => {
      let d = smax(smax(smax(smax(base.d(x, y, z), y - necklineY(x), 0.003), 1.1 - y, 0.004), Math.abs(x) - 0.13, 0.006), -z - 0.03, 0.006);
      d -= 0.0014 * (1 - smoothstep(0.0, 0.01, necklineY(x) - y));   // the rolled binding at the neckline
      // the fabric gathered towards the knot: a few soft pulls fanning out from it
      const gx = x - KNOT[0], gy = y - KNOT[1], gr = Math.hypot(gx, gy);
      if (gr < 0.12 && z > 0) d -= 0.0022 * Math.max(0, Math.cos(Math.atan2(gy, gx) * 5)) * (1 - smoothstep(0.02, 0.12, gr));
      d += 0.001 * (noise3(x * 55, y * 55, z * 55) - 0.5);
      return smin(d, knot.d(x, y, z), 0.008);
    }
  };
  const colorFn = (p) => {
    let c = [0.93, 0.92, 0.89];
    c = tint(c, [0.84, 0.83, 0.8], 0.4 * (1 - smoothstep(0.0, 0.006, necklineY(p[0]) - p[1])));
    // the rib: fine vertical lines
    c = tint(c, [0.8, 0.8, 0.79], 0.35 * Math.pow(Math.abs(Math.sin(p[0] * 520)), 6));
    return c;
  };
  return {
    name: "top", material: "soft", shape, min: [-0.14, 1.07, -0.045], max: [0.14, 1.47, 0.17], h: T(q, 0.0022, 0.0034), tris: T(q, 3200, 1100),
    color: withAO(colorFn, shape, { small: 0.01, large: 0.04, strength: 0.5, occluders: S.jacket }), weights: bodyWeights(["chest", "spine", "neck"]), lockBorder: false
  };
}
// the star brooch (generic: a plain five-pointed star in polished silver), pinned on the tank, left of the neckline
function broochPart(q) {
  const S = sharedShapes();
  const base = grow(S.body, -0.002);
  const st = dome(base, 0.046, 1.318, 0.0001, 0.0001);
  const shape = fromFn((x, y, z) => {
    const v = sub3([x, y, z], st.p);
    const u = v[0] * st.ax[0] + v[1] * st.ax[1] + v[2] * st.ax[2], w = v[0] * st.ay[0] + v[1] * st.ay[1] + v[2] * st.ay[2], h = v[0] * st.n[0] + v[1] * st.n[1] + v[2] * st.n[2];
    const a = Math.atan2(u, w), r = Math.hypot(u, w);
    const k = Math.abs(((a / (2 * Math.PI / 5)) % 1 + 1) % 1 - 0.5) * 2;   // 1 between two points, 0 on a point
    const R = 0.0175 - 0.0098 * Math.pow(k, 0.9);   // phase 12: larger, so it reads at shop distance
    return smax(r - R, Math.abs(h - 0.0022) - 0.0022 + 0.0016 * (r / 0.0175), 0.0006);
  }, st.p, 0.024);
  return {
    name: "brooch", material: "metal", shape, ...boundsFrom([st.p], 0.025), h: T(q, 0.0009, 0.0014), tris: T(q, 600, 200), error: 0.06,
    color: (p) => { const v = sub3(p, st.p), r = Math.hypot(v[0], v[1]); return r < 0.0055 ? [1, 1, 1] : r > 0.0105 ? [0.42, 0.44, 0.52] : [0.62, 0.64, 0.72]; },   // phase 12: a white heart, darker points (it shows on the white top)
    weights: bodyWeights(["chest", "spine"]), lockBorder: false
  };
}
// the forearm skin under the pushed-up sleeves
function forearmParts(q, skin) {
  return [1, -1].map((s) => {
    const { el, wr } = ARM(s);
    const u = norm3(sub3(wr, el));
    const a = add3(el, scale3(sub3(wr, el), SLEEVE_END - 0.12)), b = sub3(wr, scale3(u, 0.01));
    const arm = union(0.02, capsule(a, b, 0.0305, 0.0262), ellipsoidAxes(add3(el, scale3(sub3(wr, el), 0.38)), [s, 0, 0], u, [0, 0, 1], 0.031, 0.06, 0.03));
    return {
      name: s > 0 ? "forearmL" : "forearmR", material: "skin", shape: arm, ...boundsFrom([a, b], 0.045), h: T(q, 0.0024, 0.0036), tris: T(q, 1200, 400),
      color: withAO(() => skin, arm, { small: 0.008, large: 0.03, strength: 0.3 }),
      weights: (p) => proximityWeights(p, [s > 0 ? "upperArm.L" : "upperArm.R", s > 0 ? "foreArm.L" : "foreArm.R", s > 0 ? "hand.L" : "hand.R"], { power: 4, soft: 0.015 }), lockBorder: false
    };
  });
}
// light-blue high-waisted jeans (garments.js, a woman's fit: fuller hips, a narrow high waist) and a slim tan belt
const B_JEANS = { base: [0.5, 0.63, 0.8], fade: [0.73, 0.82, 0.93], deep: [0.33, 0.44, 0.63], thread: [0.86, 0.68, 0.42] };
function jeansPartsB(q, occluders) {
  return jeansParts(q, {
    colors: B_JEANS, waist: { a: 0.128, b: 0.096, top: 1.165, belt: 1.147 }, hem: 0.085, hole: 0.041, holeZ: -0.008, wash: 0.9, occluders,
    pelvis: [0.152, 0.106], legs: { hip: 0.088, thigh: 0.09, knee: 0.066, calf: 0.064, ankle: 0.058 }, belt: { color: [0.55, 0.36, 0.2], edge: [0.7, 0.52, 0.32], h: 0.0105 }, buckle: [0.86, 0.72, 0.42], budget: [14000, 4300]
  });
}
// brown leather ankle boots: a rounded toe, a low block heel
function bootShape(s) {
  const x = s * 0.1;
  const shaft = capsule([x, 0.165, -0.012], [x, 0.075, -0.008], 0.0345, 0.0375);
  const counter = ellipsoid(x, 0.06, -0.026, 0.035, 0.05, 0.038);
  const instep = ellipsoidAxes([x, 0.056, 0.04], [1, 0, 0], [0, 0.96, 0.28], [0, -0.28, 0.96], 0.035, 0.03, 0.082);
  const toeBox = ellipsoid(x, 0.026, 0.11, 0.034, 0.025, 0.06);
  let b = union(0.018, shaft, counter, instep, toeBox);
  const heel = roundBox([x, 0.02, -0.035], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.026, 0.02, 0.024, 0.005);
  b = union(0.008, b, heel);
  b = union(0.006, b, roundBox([x, 0.006, 0.06], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.034, 0.006, 0.09, 0.005));
  b = subtract(b, plane([0, 0, 0], [0, 1, 0]), 0.002);
  return smaxShape(b, (x2, y) => y - 0.16, 0.004);
}
const smaxShape = (a, f, k) => ({ c: a.c, r: a.r, d: (x, y, z) => smax(a.d(x, y, z), f(x, y, z), k) });
function bootsPart(q) {
  const shape = union(0.004, bootShape(1), bootShape(-1));
  const colorFn = (p) => {
    let c = [0.33, 0.19, 0.09];
    c = tint(c, [0.42, 0.26, 0.13], 0.35 * noise3(p[0] * 30, p[1] * 30, p[2] * 30));
    c = tint(c, [0.2, 0.11, 0.05], 0.4 * smoothstep(0.03, 0.0, p[1] - 0.012));
    if (p[1] < 0.012) c = [0.12, 0.08, 0.05];
    return c;
  };
  return {
    name: "boots", material: "shoe", shape, min: [-0.15, 0.0, -0.08], max: [0.15, 0.17, 0.2], h: T(q, 0.0021, 0.0033), tris: T(q, 3600, 1300),
    color: withAO(colorFn, shape, { small: 0.006, large: 0.03, strength: 0.55 }), weights: bodyWeights(["lowLeg.L", "foot.L", "lowLeg.R", "foot.R"], { power: 5, soft: 0.01 }), lockBorder: false
  };
}
// a covered button at the waist (her left panel) and a smaller one on each cuff roll
function buttonsPart(q) {
  const S = sharedShapes();
  const f = frontOf(S.jacket, EDGE_L[6][0] + 0.016, 1.15);
  const n = f.n, ax = norm3(cross3([0, 1, 0], n)), ay = cross3(n, ax);
  const b = ellipsoidAxes(add3(f.p, scale3(n, 0.0012)), ax, ay, n, 0.0085, 0.0085, 0.0032);
  return {
    name: "buttons", material: "plain", shape: b, ...boundsFrom([f.p], 0.02), h: T(q, 0.0009, 0.0014), tris: T(q, 400, 160),
    color: withAO(() => [0.5, 0.32, 0.08], b, { small: 0.002, large: 0.008, strength: 0.4 }), weights: bodyWeights(["spine", "chest", "hips"]), lockBorder: false
  };
}
function hoopsPart(q, ctx) {
  const { HS, hc } = ctx;
  const R = 0.0135, r = 0.0016;
  const hoops = [-1, 1].map((s) => {
    const lp = ctx.head.lobes ? ctx.head.lobes[s > 0 ? 1 : 0] : lobePoint(ctx.head, s);
    const lobe = [lp[0] * HS + hc[0], lp[1] * HS + hc[1], lp[2] * HS + hc[2]];
    return torus([lobe[0] + s * 0.0012, lobe[1] - R + 0.002, lobe[2] - 0.0012], norm3([s, 0, 0.14]), R, r);
  });
  const shape = union(0.0008, ...hoops);
  return {
    name: "hoops", material: "metal", shape, min: [-0.11, 1.56, -0.04], max: [0.11, 1.67, 0.06], h: T(q, 0.0009, 0.0014), tris: T(q, 900, 360), error: 0.03,
    color: () => [0.96, 0.76, 0.32], rigid: "head", lockBorder: false
  };
}

export function garments(ctx) {
  const { q, def } = ctx;
  const S = sharedShapes();
  return [jacketPart(q), chestPart(q, ctx), topPart(q), broochPart(q), ...forearmParts(q, def.skin), ...jeansPartsB(q, S.jacket).parts, bootsPart(q), buttonsPart(q), hoopsPart(q, ctx)];
}
