// Parts of customer A (scripts/characters/defs/visitor-a.js): short feathered light-brown hair with a lifted quiff, orange quilted down vest,
// stone-washed denim jacket with rolled-back cuffs (cream dotted lining), check shirt, high-waisted straight jeans, belt, white high-tops.
// Everything is an SDF sculpt in character space (metres, feet at y = 0, facing +z, the character's LEFT is +x), baked by bake.mjs.
// Shared helpers (sdf.js, parts.js, rig.js, util.js) are imported read-only; everything specific to this character lives here.
import {
  ellipsoid, ellipsoidAxes, ellipsoidRot, capsule, torus, roundBox, plane, strand, ribbon, union, subtract, intersect, displace, fromFn,
  smoothstep, mix, clamp, noise3, len3, smin, smax
} from "./sdf.js";
import { hairLine, hairShell, scalpPoint, withAO, boundsFrom, tint, bodyWeights, softFolds, BODY_BONES, LEG_BONES } from "./parts.js";
import { surfaceZ } from "./head.js";
import { proximityWeights, JOINTS } from "./rig.js";
import { norm3, sub3, add3, scale3 } from "./util.js";

const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
// triangle budget by level of detail: hi (~110k in total) or lo (~42k in total)
const T = (q, hiN, loN) => (q.body.tris > 15000 ? hiN : loN);

// ---------------------------------------------------------------------------------------------
// small utilities
// ---------------------------------------------------------------------------------------------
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

// A hair strand = a lens-section ribbon lying on a surface (same construction as parts.js scalpLeaf, but the path and the radii are kept so
// that hundreds of strands can be merged through a spatial grid, see strandCloud). Path given as [azimuth, elevation] degrees.
function strandData(surf, angles, wMax, tMax, color, { lift = 0.45, flick = 0, n = 12, tip = 0.2, center = [0, 0.02, -0.01], curl = 0 } = {}) {
  const cr = (p0, p1, p2, p3, t) => 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const A = angles, m = A.length - 1, path = [];
  for (let i = 0; i <= n; i++) {
    const u = (i / n) * m, k = Math.min(m - 1, Math.floor(u)), t = u - k;
    const P = (j) => A[Math.max(0, Math.min(m, j))];
    const az = cr(P(k - 1)[0], P(k)[0], P(k + 1)[0], P(k + 2)[0], t), el = cr(P(k - 1)[1], P(k)[1], P(k + 1)[1], P(k + 2)[1], t);
    const { p, n: nr } = scalpPoint(surf, az, el);
    const f = flick * Math.pow(Math.max(0, i / n - 0.5) / 0.5, 2) + tMax * lift * (0.3 + 0.7 * smoothstep(0, 0.3, i / n));
    path.push([p[0] + nr[0] * f, p[1] + nr[1] * f, p[2] + nr[2] * f]);
  }
  // root-heavy profile: blunt (flush with the shell) at the root, fat in the first third, tapering to a point at the tip
  const prof = (t) => { t = Math.min(1, Math.max(0, t)); return Math.max(tip, Math.pow(1 - Math.pow(t, 1.7), 0.7)) * (0.7 + 0.3 * smoothstep(0, 0.22, t)); };
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of path) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a]); mx[a] = Math.max(mx[a], p[a]); }
  return { path, n, wMax, tMax, color, prof, center, mn, mx };
}
function strandDist(s, x, y, z) {
  const { path, n, wMax, tMax, prof, center } = s;
  let best = Infinity, bt = 0, qx = 0, qy = 0, qz = 0;
  for (let i = 0; i < n; i++) {
    const a = path[i], b = path[i + 1];
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const l2 = abx * abx + aby * aby + abz * abz || 1e-9;
    const t = clamp(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / l2, 0, 1);
    const px = a[0] + abx * t, py = a[1] + aby * t, pz = a[2] + abz * t;
    const dd = (x - px) * (x - px) + (y - py) * (y - py) + (z - pz) * (z - pz);
    if (dd < best) { best = dd; bt = (i + t) / n; qx = px; qy = py; qz = pz; }
  }
  const pr = prof(bt), w = wMax * pr, th = tMax * (0.4 + 0.6 * pr);
  let nx = qx - center[0], ny = qy - center[1], nz = qz - center[2];
  const nl = len3(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
  const vx = x - qx, vy = y - qy, vz = z - qz;
  const vn = vx * nx + vy * ny + vz * nz;
  const tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz;
  const k0 = Math.sqrt((len3(tx, ty, tz) / w) ** 2 + (vn / th) ** 2);
  return (k0 - 1) * Math.min(w, th);
}
// Merge many strands: a uniform grid; only the strands registered in the query cell are evaluated (smooth-min k). colorAt = nearest strand.
export function strandCloud(strands, { k = 0.004, cell = 0.016, baseColor = [0.5, 0.4, 0.3] } = {}) {
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  const pad = (s) => Math.max(s.wMax, s.tMax) + k + 0.004;
  for (const s of strands) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], s.mn[a] - pad(s)); mx[a] = Math.max(mx[a], s.mx[a] + pad(s)); }
  const dim = [0, 1, 2].map((a) => Math.max(1, Math.ceil((mx[a] - mn[a]) / cell)));
  const grid = new Array(dim[0] * dim[1] * dim[2]);
  const idx = (i, j, l) => i + dim[0] * (j + dim[1] * l);
  strands.forEach((s, id) => {
    const pd = pad(s);
    const lo = [0, 1, 2].map((a) => Math.max(0, Math.floor((s.mn[a] - pd - mn[a]) / cell)));
    const hi = [0, 1, 2].map((a) => Math.min(dim[a] - 1, Math.floor((s.mx[a] + pd - mn[a]) / cell)));
    for (let l = lo[2]; l <= hi[2]; l++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) {
      const gi = idx(i, j, l);
      (grid[gi] || (grid[gi] = [])).push(id);
    }
  });
  const cx = (mn[0] + mx[0]) / 2, cy = (mn[1] + mx[1]) / 2, cz = (mn[2] + mx[2]) / 2;
  const R = len3(mx[0] - mn[0], my(mx, mn), mx[2] - mn[2]) / 2;
  function my(a, b) { return a[1] - b[1]; }
  const cellOf = (x, y, z) => {
    const i = Math.floor((x - mn[0]) / cell), j = Math.floor((y - mn[1]) / cell), l = Math.floor((z - mn[2]) / cell);
    if (i < 0 || j < 0 || l < 0 || i >= dim[0] || j >= dim[1] || l >= dim[2]) return null;
    return grid[idx(i, j, l)] || null;
  };
  const shape = {
    c: [cx, cy, cz], r: R + k,
    d: (x, y, z) => {
      const list = cellOf(x, y, z);
      if (!list) return 1;
      let cur = Infinity;
      for (let q = 0; q < list.length; q++) {
        const v = strandDist(strands[list[q]], x, y, z);
        cur = cur === Infinity ? v : smin(cur, v, k);
      }
      return cur === Infinity ? 1 : cur;
    }
  };
  const colorAt = (p) => {
    const list = cellOf(p[0], p[1], p[2]);
    if (!list) return baseColor;
    let best = Infinity, col = baseColor;
    for (const id of list) { const d = strandDist(strands[id], p[0], p[1], p[2]); if (d < best) { best = d; col = strands[id].color; } }
    return best < 0.0035 ? col : baseColor;
  };
  return { shape, colorAt };
}

// ---------------------------------------------------------------------------------------------
// HAIR (head-local): short feathered light-brown hair. A thin shell (volume lifted over the forehead and at the crown) covered by ~150 layered
// strand ribbons: shingled rows swept from the front hairline up and back (the quiff), side wings swept back over the temples with
// their tips flicking out, a short layered back, a crown whorl, and thin tousled tips. No helmet, no strand noise.
// ---------------------------------------------------------------------------------------------
export function featheredHair(ctx, { base, light, dark, seed = 11 }) {
  const { q, HS, hc, local, head } = ctx;
  const sk = head.bare;
  const rand = rng(seed);
  const wscale = Math.max(1, q.hair.h / 0.0021); // thicker strands on the low LOD (the voxels are bigger)
  const line = hairLine({ front: 0.081, sideRecede: 0.03, side: 0.038, back: -0.028 });
  const g3 = (x, y, z, c, sx, sy, sz) => Math.exp(-(((x - c[0]) / sx) ** 2 + ((y - c[1]) / sy) ** 2 + ((z - c[2]) / sz) ** 2));
  const extra = (x, y, z) =>
    0.007 * g3(x, y, z, [0, 0.114, 0.05], 0.05, 0.04, 0.05) +
    0.004 * g3(x, y, z, [0, 0.12, -0.015], 0.06, 0.04, 0.06) +
    0.003 * g3(x, y, z, [0.062, 0.05, 0.0], 0.03, 0.05, 0.07) + 0.003 * g3(x, y, z, [-0.062, 0.05, 0.0], 0.03, 0.05, 0.07);
  const volume = ellipsoid(0, 0.119, 0.036, 0.04, 0.022, 0.05);
  const THICK = 0.0042;
  const cap = hairShell(sk, line, { thick: THICK, thin: 0.002, extra, volume, kVol: 0.03, feather: 0.024 });
  const surf = { c: cap.solid.c, r: cap.solid.r, d: (x, y, z) => smin(cap.solid.d(x, y, z), volume.d(x, y, z) - THICK * 0.6, 0.03) };
  const tone = (k) => (k > 0 ? tint(base, light, Math.min(1, k)) : tint(base, dark, Math.min(1, -k)));
  // elevation of the first row of roots: just above the hairline at that azimuth
  const hairlineEl = (az) => {
    for (let el = 4; el < 70; el += 1) {
      const { p } = scalpPoint(surf, az, el);
      if (p[1] > line(p[0], p[2]) + 0.004) return el;
    }
    return 40;
  };
  const strands = [];
  const jit = (a) => (rand() - 0.5) * 2 * a;
  const add = (angles, w, t, k, o) => strands.push(strandData(surf, angles, w * wscale, t, tone(k), o));

  // 1. the quiff: shingled rows from the front hairline up and back (tips lifted off the scalp, flicking up)
  const rows = [{ off: 0, span: 28, w: 0.0082, t: 0.0048, flick: 0.012, step: 8 }, { off: 18, span: 26, w: 0.0088, t: 0.005, flick: 0.011, step: 9 }, { off: 36, span: 24, w: 0.009, t: 0.005, flick: 0.009, step: 10 }];
  rows.forEach((row, ri) => {
    for (let az = -66 + (ri % 2) * row.step * 0.5; az <= 66; az += row.step) {
      const a0 = az + jit(2.5);
      const e0 = (ri === 0 ? hairlineEl(a0) : hairlineEl(a0) + row.off) + jit(1.5);
      const e1 = Math.min(87, e0 + row.span + jit(3));
      const conv = 0.8 - 0.06 * ri;
      const side = Math.abs(az) / 66;
      const k = clamp(0.1 + ri * 0.18 + rand() * 0.95 - side * 0.3 - 0.35, -0.65, 1.0);
      add([[a0, e0], [a0 * (1 - (1 - conv) * 0.35), e0 + (e1 - e0) * 0.4], [a0 * (1 - (1 - conv) * 0.7), e0 + (e1 - e0) * 0.75], [a0 * conv + jit(2), e1]], row.w * (1 - 0.15 * side), row.t, k, { flick: row.flick * (1 - 0.35 * side) * (0.7 + 0.6 * rand()), lift: 0.5, n: 12 });
    }
  });
  // 2. feathered side wings: from above the temple, swept back and down towards (and over) the ear, tips flicking outwards
  for (const s of [-1, 1]) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const a0 = 50 + c * 14 + r * 4 + jit(2), e0 = 62 - r * 18 + jit(3);
        const a1 = a0 + 44 + jit(5) + r * 4, e1 = e0 - 22 - r * 2 + jit(3);
        const k = clamp(0.15 + rand() * 0.6 - r * 0.2, -0.45, 0.9);
        add([[s * a0, e0], [s * (a0 + (a1 - a0) * 0.4), e0 - 6], [s * (a0 + (a1 - a0) * 0.75), e0 + (e1 - e0) * 0.75], [s * a1, Math.max(8, e1)]], 0.0105, 0.0062, k, { flick: 0.006 + 0.002 * r + 0.003 * rand(), lift: 0.5, n: 12 });
      }
    }
  }
  // 3. the back: strands from the top-back down to the nape, tips lifting out a little (layered)
  for (let r = 0; r < 5; r++) {
    for (let az = -176; az <= 176; az += 15) {
      const a0 = az + jit(3) + (r % 2) * 7, e0 = 80 - r * 15 + jit(2);
      if (Math.abs(a0) < (r < 2 ? 128 : 112)) continue; // the back and the lower sides only (the front is the quiff)
      const k = clamp(0.05 + rand() * 0.6 - r * 0.15, -0.45, 0.9);
      add([[a0, e0], [a0 + jit(2), e0 - 8], [a0 + jit(3), e0 - 16], [a0 + jit(3) * 1.5, Math.max(-12, e0 - 26 - 3 * r)]], 0.0108, 0.0064, k, { flick: 0.002 + 0.002 * rand(), lift: 0.4, n: 10, tip: 0.3 });
    }
  }
  // 4. crown whorl: short strands radiating from the crown, lifted
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 360 + jit(8);
    add([[a, 87], [a, 80], [a, 72], [a, 62]], 0.0085, 0.0056, 0.2 + rand() * 0.5, { flick: 0.004, lift: 0.5, n: 8, tip: 0.3 });
  }
  // 5. tousled tips: thin long strands standing off the quiff and the crown
  const tousle = [[-24, 38, -0.1], [-6, 36, 0.5], [12, 37, 0.2], [26, 38, 0.7], [-14, 54, 0.6], [14, 56, 0.3]];
  tousle.forEach(([az, el, k]) => {
    add([[az, el], [az * 0.9, el + 10], [az * 0.75, el + 20], [az * 0.6, el + 28]], 0.0062, 0.0048, k, { flick: 0.008 + 0.004 * rand(), lift: 0.65, n: 10, tip: 0.4 });
  });
  const cloud = strandCloud(strands, { k: 0.0042, cell: 0.016, baseColor: base });
  const hairLocal = union(0.0045, cap, cloud.shape);
  const hairWorld = ctx.place(hairLocal);
  const bounds = { min: [-0.15 * HS + hc[0], -0.1 * HS + hc[1], -0.15 * HS + hc[2]], max: [0.15 * HS + hc[0], 0.2 * HS + hc[1], 0.17 * HS + hc[2]] };
  return [{
    name: "hair", material: "hair", shape: hairWorld, ...bounds, h: q.hair.h, tris: q.hair.tris,
    color: withAO((p) => {
      const lp = local(p);
      let c = cloud.colorAt(lp);
      // roots: darker where the shell is thin (just above the hairline), a warm light on the lifted tips of the quiff
      const rootT = 1 - smoothstep(0.0, 0.03, lp[1] - line(lp[0], lp[2]));
      c = tint(c, dark, rootT * 0.5);
      const topT = smoothstep(0.1, 0.15, lp[1]) * smoothstep(-0.02, 0.05, lp[2]);
      c = tint(c, light, topT * 0.22);
      return c;
    }, hairWorld, { small: 0.007, large: 0.03, strength: 0.6 }),
    rigid: "head", lockBorder: true
  }];
}

// ---------------------------------------------------------------------------------------------
// shared helpers for the garments
// ---------------------------------------------------------------------------------------------
const W = 0.86; // body width factor (slim)
const fbm = (x, y, z, s) => 0.6 * noise3(x * s, y * s, z * s) + 0.3 * noise3(x * s * 2.1 + 5.2, y * s * 2.1, z * s * 2.1 + 1.3) + 0.1 * noise3(x * s * 4.3, y * s * 4.3 + 3.1, z * s * 4.3);
const frac = (v) => v - Math.floor(v);
const normalAt = (shape, p, e = 0.002) => {
  const g = [shape.d(p[0] + e, p[1], p[2]) - shape.d(p[0] - e, p[1], p[2]), shape.d(p[0], p[1] + e, p[2]) - shape.d(p[0], p[1] - e, p[2]), shape.d(p[0], p[1], p[2] + e) - shape.d(p[0], p[1], p[2] - e)];
  return norm3(g);
};
// a small dome (button / snap) sitting on the front surface of `shape` at (x, y): radius r, height h (the dome is sunk by a third)
function dome(shape, x, y, r, h, sink = 0.35) {
  const z = surfaceZ(shape, x, y, 0.3, 0.0);
  const n = normalAt(shape, [x, y, z]);
  let ax = norm3([n[2], 0, -n[0]]); // horizontal axis tangent to the surface
  const ay = norm3([n[1] * ax[2] - n[2] * ax[1], n[2] * ax[0] - n[0] * ax[2], n[0] * ax[1] - n[1] * ax[0]]);
  const c = [x + n[0] * h * (1 - sink * 2), y + n[1] * h * (1 - sink * 2), z + n[2] * h * (1 - sink * 2)];
  return { shape: ellipsoidAxes(c, ax, ay, n, r, r, h), p: [x, y, z] };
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
const line1 = (d, w, soft = 0.0012) => 1 - smoothstep(w - soft, w + soft, d); // 1 on a line of half-width w
// torso body of a garment: shoulders, ribcage, abdomen, hem. g = thickness over the skin, flare = extra width of the hem
function torsoBody({ g = 0, flare = 0, hemY = 0.99, shoulders = true, reach = 0.19 * W, shR = 0 } = {}) {
  const rib = ellipsoid(0, 1.285, -0.006, 0.172 * W + g, 0.2 + g * 0.7, 0.108 + g);
  const abd = ellipsoid(0, 1.09, 0, 0.158 * W + g + flare * 0.6, 0.16, 0.102 + g + flare * 0.6);
  const hem = ellipsoid(0, 0.99, 0, 0.17 * W + g + flare, 0.085, 0.112 + g + flare);
  const list = [rib, abd, hem];
  if (shoulders) {
    for (const s of [-1, 1]) list.push(capsule([s * 0.06 * W, 1.455, -0.012], [s * reach, 1.428 + shR, 0], 0.056 + g, 0.059 + g));
    list.push(ellipsoid(0, 1.478, -0.022, 0.118 * W + g, 0.04 + g, 0.085 + g * 0.8));
  }
  return subtract(union(0.06, ...list), plane([0, hemY, 0], [0, 1, 0]), 0.004);
}
// the arm of a jacket: shoulder -> elbow -> wrist (hollow at the wrist end), the skeleton's rest joints
const ARM = (s) => ({ sh: [s * 0.18, 1.43, 0], el: [s * 0.24, 1.145, 0.0], wr: [s * 0.285, 0.89, 0.02] });
function armSleeve(s, r) {
  const { sh, el, wr } = ARM(s);
  const dir = norm3(sub3(wr, el));
  let sl = union(0.03, capsule(sh, el, r[0], r[1]), capsule(el, sub3(wr, scale3(dir, 0.05)), r[1], r[2]), ellipsoid(el[0] + s * 0.004, el[1] - 0.004, el[2] - 0.01, r[1] + 0.001, r[1] + 0.003, r[1] + 0.002));
  sl = subtract(sl, capsule(add3(wr, scale3(dir, -0.14)), add3(wr, scale3(dir, 0.1)), 0.031, 0.031), 0.004);
  return { shape: sl, sh, el, wr, dir };
}
// distance along / around the forearm axis for a point (for the cuff colouring)
function armFrame(s) {
  const { el, wr } = ARM(s);
  const dir = norm3(sub3(wr, el));
  return (p) => {
    const v = sub3(p, wr);
    const along = v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2]; // 0 at the wrist, negative towards the elbow
    const rad = [v[0] - dir[0] * along, v[1] - dir[1] * along, v[2] - dir[2] * along];
    return { along, rad: Math.hypot(rad[0], rad[1], rad[2]), ang: Math.atan2(rad[2], rad[0] * (s > 0 ? 1 : -1) + rad[1] * 0.0) };
  };
}

// ---------------------------------------------------------------------------------------------
// STONE-WASHED DENIM JACKET: open front with a stitched placket, collar standing up a little, bunched sleeves, faded patches.
// Returns the body part (material denim). The rolled-back cuffs are separate parts (cuffParts).
// ---------------------------------------------------------------------------------------------
export const DENIM_C = { base: [0.29, 0.4, 0.57], fade: [0.56, 0.67, 0.83], deep: [0.19, 0.27, 0.45], thread: [0.84, 0.64, 0.36] };
const VEST_HEM = 0.985, DENIM_HEM = 1.028;
const denimOpen = (y) => 0.044 + clamp((y - 1.0) * 0.06, 0, 0.035); // half-width of the open front
function denimShape() {
  const rs = [0.0585, 0.0515, 0.0475];
  const slL = armSleeve(1, rs), slR = armSleeve(-1, rs);
  const torso = torsoBody({ g: 0.0115, flare: 0.02, hemY: DENIM_HEM });
  // front opening: from the hem up to the collar, a slightly widening V
  const vCut = fromFn((x, y, z) => smax(smax(Math.abs(x) - denimOpen(y), 0.9 - y, 0.012), -0.02 - z, 0.01), [0, 1.3, 0.12], 0.5);
  // collar: a band standing up a little (higher at the back), open at the front
  const collarN = norm3([0, 0.96, 0.27]);
  const collar = union(0.012, torus([0, 1.492, -0.012], collarN, 0.0615, 0.0165), torus([0, 1.51, -0.016], collarN, 0.0605, 0.0125));
  let body = union(0.04, subtract(torso, vCut, 0.012), slL.shape, slR.shape, subtract(collar, vCut, 0.01));
  body = subtract(body, capsule([0, 1.43, -0.01], [0, 1.72, -0.01], 0.0515, 0.0515), 0.01); // neck hole
  // waistband step: the band under the hem is a touch narrower
  const folds = softFolds({ amp: 0.0034, scale: 1.25 });
  const placketRidge = (x, y, z) => {
    if (z < 0.03 || y < 1.0) return 0;
    const dx = Math.abs(x) - denimOpen(y); // > 0 inside the garment
    // raised placket band 3.4 cm wide with a stitched inner edge
    return -0.0022 * smoothstep(0.0, 0.006, dx) * (1 - smoothstep(0.03, 0.036, dx));
  };
  const hemStep = (x, y, z) => 0.0035 * (1 - smoothstep(1.052, 1.066, y));
  const shape = displace(body, (x, y, z) => folds(x, y, z) + placketRidge(x, y, z) + hemStep(x, y, z));
  return { shape, slL, slR, torso, vCut };
}
export function denimParts(q) {
  const D = denimShape();
  const { shape, slL, slR } = D;
  const fa = [armFrame(1), armFrame(-1)];
  const folds = softFolds({ amp: 0.0034, scale: 1.25 });
  const { base, fade, deep, thread } = DENIM_C;
  const color = (p) => {
    const [x, y, z] = p;
    const ax = Math.abs(x);
    const n1 = fbm(x + 1.7, y, z, 11), n2 = fbm(x, y + 3.3, z + 0.9, 30);
    const sleeveMask = smoothstep(0.1, 0.18, ax) * (y < 1.5 ? 1 : 0);
    const shoulder = smoothstep(1.33, 1.43, y) * smoothstep(0.1, 0.19, ax);
    const elbow = Math.exp(-(((y - 1.15) / 0.06) ** 2)) * sleeveMask;
    // stone wash: big light blotches (strongest on the sleeves, shoulders, elbows), darker indigo in between
    let fadeAmt = smoothstep(0.5, 0.72, n1) * (0.25 + 0.45 * sleeveMask) + 0.3 * shoulder + 0.28 * elbow + 0.06;
    let c = tint(base, fade, clamp(fadeAmt, 0, 0.9));
    c = tint(c, deep, smoothstep(0.42, 0.28, n1) * 0.55 * (0.5 + 0.5 * sleeveMask));
    // fine mottling and fold ridges (whiskers) get lighter
    c = tint(c, fade, clamp((folds(x, y, z) / 0.0034 - 0.4) * 0.25, 0, 0.3) * sleeveMask);
    c = mulc(c, 0.93 + 0.14 * n2);
    // top-stitching in a warm thread along the placket edges and the collar rim
    if (z > 0.03 && y > 1.0) {
      const dx = Math.abs(x) - denimOpen(y);
      c = tint(c, thread, Math.max(line1(Math.abs(dx - 0.0035), 0.0018), line1(Math.abs(dx - 0.0335), 0.0018)) * 0.8);
    }
    // sleeve end bunching: darker where the sleeve is folded into the cuff
    const f0 = fa[x > 0 ? 0 : 1](p);
    if (sleeveMask > 0.5 && f0.along > -0.1) c = tint(c, deep, smoothstep(-0.1, -0.03, f0.along) * 0.6);
    // waistband
    if (y < 1.06) c = tint(c, deep, 0.25 * (1 - smoothstep(1.03, 1.06, y)) + 0.1);
    return c;
  };
  const AO = withAO(color, shape, { small: 0.014, large: 0.06, strength: 0.58, occluders: capsule([0, 1.4, -0.012], [0, 1.66, -0.012], 0.04, 0.045) });
  return {
    shape,
    parts: [{
      name: "jacket", material: "denim", shape, ...boundsFrom([[-0.36, 0.86, -0.2], [0.36, 1.66, 0.2]], 0.02), h: q.body.h * 0.62, tris: T(q, 9500, 4300),
      color: AO, weights: bodyWeights(BODY_BONES), lockBorder: true
    }]
  };
}

// ---------------------------------------------------------------------------------------------
// ORANGE QUILTED DOWN VEST: horizontal channels every 6.8 cm (puffy between pinched seams), stand collar, ribbed armholes and hem, open front
// with a snap placket. Material nylon (satin). Worn over the denim jacket: thicker than the jacket by ~2.2 cm + the puff.
// ---------------------------------------------------------------------------------------------
export const VEST_C = { base: [0.9, 0.4, 0.13], dark: [0.66, 0.24, 0.08], rib: [0.74, 0.27, 0.09] };
const QP = 0.068, QY0 = VEST_HEM + 0.012; // quilting period and the first seam
const puffAt = (y) => { const f = frac((y - QY0) / QP); return Math.pow(Math.sin(Math.PI * f), 0.55); };
const vestOpen = (y) => 0.066 + 0.026 * smoothstep(1.05, 1.5, y);
function vestShape() {
  const g = 0.0275;
  const torso = torsoBody({ g, flare: 0.026, hemY: VEST_HEM, reach: 0.118, shR: 0.004 });
  const vCut = fromFn((x, y, z) => smax(smax(Math.abs(x) - vestOpen(y), 0.9 - y, 0.014), -0.02 - z, 0.01), [0, 1.3, 0.14], 0.5);
  const collarCut = fromFn((x, y, z) => smax(Math.abs(x) - 0.046, -z, 0.012), [0, 1.5, 0.06], 0.3); // the front of the stand collar is open
  // armholes: an oval cut through the side, the shoulder strap stays above it
  const holes = [-1, 1].map((s) => ellipsoid(s * 0.215, 1.372, 0.002, 0.095, 0.118, 0.096));
  // stand collar (two rolled rings), open at the front
  const cN = norm3([0, 0.97, 0.2]);
  const collar = union(0.014, torus([0, 1.5, -0.014], cN, 0.0625, 0.0175), torus([0, 1.524, -0.018], cN, 0.0605, 0.0145));
  let body = union(0.05, subtract(subtract(torso, vCut, 0.014), union(0.01, ...holes), 0.016), subtract(collar, collarCut, 0.01));
  body = subtract(body, capsule([0, 1.42, -0.012], [0, 1.74, -0.012], 0.0535, 0.0535), 0.012); // neck hole
  // armhole bindings (thin rolled beads) and the hem roll
  const beads = [-1, 1].map((s) => {
    const c = [s * 0.215, 1.372, 0.002];
    return torus(c, [s, 0, 0], 0.098, 0.0105);
  });
  void beads;
  const noiseF = softFolds({ amp: 0.0026, scale: 1.4 });
  // quilting: puffy channels (outward), pinched at the seams; fades out at the hem roll and the collar top; a little hand-made waviness
  const quilt = (x, y, z) => {
    const yy = y + 0.0035 * Math.sin(x * 21 + 0.7) + 0.0025 * (noise3(x * 9, y * 9, z * 9) - 0.5);
    const edge = smoothstep(VEST_HEM + 0.004, VEST_HEM + 0.03, y) * (1 - smoothstep(1.555, 1.585, y));
    return -0.0064 * puffAt(yy) * edge + noiseF(x, y, z);
  };
  const shape = displace(body, quilt);
  return { shape, torso, vCut, holes };
}
export function vestParts(q) {
  const V = vestShape();
  const { shape, holes } = V;
  const { base, dark, rib } = VEST_C;
  const color = (p) => {
    const [x, y, z] = p;
    const yy = y + 0.0035 * Math.sin(x * 21 + 0.7);
    const f = frac((yy - QY0) / QP);
    const dseam = Math.min(f, 1 - f) * QP; // metres from the nearest seam
    let c = tint(base, mulc(base, 1.04), smoothstep(0.35, 0.5, Math.min(f, 1 - f)) * 0.5);
    // pinched seams are darker (shadow in the crease) with a hint of thread line
    c = tint(c, dark, (1 - smoothstep(0.0, 0.015, dseam)) * 0.55);
    // down-feather mottling: a slight value variation per channel
    c = mulc(c, 0.97 + 0.06 * fbm(x, y, z, 14));
    // ribbed binding: hem and armholes (a darker, flatter orange)
    const hemT = 1 - smoothstep(VEST_HEM + 0.016, VEST_HEM + 0.032, y);
    const hd = Math.min(holes[0].d(x, y, z), holes[1].d(x, y, z));
    const armT = 1 - smoothstep(0.004, 0.02, hd);
    c = tint(c, rib, Math.max(hemT, armT) * 0.8);
    // front opening edge placket (a flatter strip), collar top roll darker
    if (z > 0.04) { const dx = Math.abs(x) - vestOpen(y); c = tint(c, mulc(base, 0.82), (1 - smoothstep(0.0, 0.012, dx)) * 0.5 * (y > 1.0 ? 1 : 0)); }
    c = tint(c, mulc(base, 0.82), smoothstep(1.555, 1.585, y) * 0.5);
    return c;
  };
  const AO = withAO(color, shape, { small: 0.014, large: 0.06, strength: 0.6, occluders: capsule([0, 1.4, -0.012], [0, 1.66, -0.012], 0.04, 0.045) });
  return {
    shape,
    parts: [{
      name: "vest", material: "nylon", shape, ...boundsFrom([[-0.3, 0.95, -0.2], [0.3, 1.62, 0.2]], 0.02), h: q.body.h * 0.62, tris: T(q, 14500, 4800),
      color: AO, weights: bodyWeights(["hips", "spine", "chest", "neck"]), lockBorder: true
    }]
  };
}

// ---------------------------------------------------------------------------------------------
// CHECK SHIRT (pale blue / white gingham) worn under the jackets: chest + collar only (nothing that could poke out of the sleeves), the collar
// points lying OUT over the denim collar, a V at the neck showing a hint of red tee. Gingham is baked into the vertex colours (a readable
// blue/white mix on the low LOD).
// ---------------------------------------------------------------------------------------------
export const SHIRT_C = { white: [0.94, 0.95, 0.97], blue: [0.4, 0.57, 0.9], tee: [0.72, 0.16, 0.14] };
const shirtV = (y) => 0.024 + clamp((y - 1.4) * 0.4, 0, 0.1); // half-width of the unbuttoned V at the neck
export function shirtParts(q, denim) {
  const core = torsoBody({ g: 0, flare: 0, hemY: 1.0, shoulders: false });
  const region = ellipsoid(0, 1.27, 0.03, 0.105, 0.3, 0.14);
  const bloused = ellipsoid(0, 1.155, 0.004, 0.118, 0.05, 0.109); // a little shirt hanging over the waistband
  const cN = norm3([0, 0.95, 0.3]);
  const bandRing = torus([0, 1.497, -0.01], cN, 0.0528, 0.0118);
  const vCut = fromFn((x, y, z) => smax(smax(Math.abs(x) - shirtV(y), 1.4 - y, 0.01), 0.045 - z, 0.01), [0, 1.45, 0.1], 0.3);
  let body = union(0.02, intersect(core, region, 0.012), bloused);
  body = subtract(body, vCut, 0.008);
  body = union(0.008, body, subtract(bandRing, vCut, 0.004));
  body = subtract(body, capsule([0, 1.42, -0.01], [0, 1.75, -0.01], 0.0495, 0.0495), 0.008);
  // collar points: two sheets lying out over the denim collar and the chest (SDF ribbons laid on the denim surface)
  const wings = [-1, 1].map((s) => {
    const tx = s * 0.093, ty = 1.425;
    const tz = surfaceZ(denim, tx, ty, 0.3, 0.0) + 0.0035;
    const mx = s * 0.074, my = 1.468, mz = surfaceZ(denim, mx, my, 0.3, 0.0) + 0.0035;
    const bx = s * 0.036, by = 1.503;
    const bz = Math.max(0.06, surfaceZ(denim, bx, by, 0.3, 0.0)) + 0.002;
    return ribbon([[bx, by, bz], [mx, my, mz], [tx, ty, tz]], [0.0235, 0.0042], [0.0042, 0.0026], [0, 1.3, -0.1]);
  });
  const shape = union(0.004, body, ...wings);
  const { white, blue } = SHIRT_C;
  const detail = 1 - smoothstep(0.0022, 0.0034, q.small.h * 1.4); // 1 on the high LOD (gingham), 0 on the low LOD (an averaged blue / white mix)
  const per = 0.025;
  const avg = tint(white, blue, 0.6);
  const color = (p) => {
    const [x, y, z] = p;
    const sx = frac(x / per), sy = frac(y / per);
    const bx = smoothstep(0.0, 0.1, sx) * (1 - smoothstep(0.5, 0.6, sx));
    const by = smoothstep(0.0, 0.1, sy) * (1 - smoothstep(0.5, 0.6, sy));
    let c = tint(white, blue, Math.min(0.85, 0.42 * bx + 0.42 * by));
    c = tint(avg, c, detail);
    // placket (a darker flat strip down the middle) and little white buttons
    if (z > 0.04 && y < 1.43) {
      const pl = 1 - smoothstep(0.011, 0.014, Math.abs(x));
      c = tint(c, mulc(avg, 0.9), pl * 0.7);
      const by2 = frac((y - 1.12) / 0.075);
      const bd = Math.hypot(x, (Math.min(by2, 1 - by2)) * 0.075);
      c = tint(c, [0.97, 0.97, 0.95], (1 - smoothstep(0.0028, 0.0042, bd)) * 0.9);
    }
    // collar: a slightly stronger blue band at the edge
    return c;
  };
  const parts = [{
    name: "shirt", material: "cloth", shape, ...boundsFrom([[-0.15, 0.98, -0.12], [0.15, 1.56, 0.16]], 0.02), h: q.small.h * 1.05, tris: T(q, 8500, 1300),
    color: withAO(color, shape, { small: 0.01, large: 0.04, strength: 0.5, occluders: denim }), weights: bodyWeights(["hips", "spine", "chest", "neck"]), lockBorder: false
  }];
  // red tee: a crew neck seen through the unbuttoned V
  const teeCore = intersect(torsoBody({ g: -0.0075, flare: 0, hemY: 1.2, shoulders: false }), ellipsoid(0, 1.46, 0.07, 0.08, 0.11, 0.1), 0.01);
  const teeShape = union(0.006, subtract(teeCore, capsule([0, 1.42, -0.01], [0, 1.75, -0.01], 0.0455, 0.0455), 0.006), torus([0, 1.485, -0.006], norm3([0, 0.94, 0.34]), 0.0445, 0.0092));
  parts.push({
    name: "tee", material: "soft", shape: teeShape, ...boundsFrom([[-0.1, 1.32, -0.08], [0.1, 1.56, 0.14]], 0.015), h: q.small.h, tris: T(q, 1800, 600),
    color: withAO(() => SHIRT_C.tee, teeShape, { small: 0.01, large: 0.04, strength: 0.5, occluders: shape }), weights: bodyWeights(["chest", "neck", "spine"]), lockBorder: false
  });
  return { parts, shape };
}

// ---------------------------------------------------------------------------------------------
// ROLLED-BACK CUFFS (cream lining with a small red dot print) + the forearm skin inside them
// ---------------------------------------------------------------------------------------------
export const CUFF_C = { cream: [0.94, 0.89, 0.78], dot: [0.86, 0.42, 0.42], fold: [0.34, 0.44, 0.64] };
export function cuffParts(q, skin) {
  const parts = [];
  const hiDetail = q.small.h < 0.0026;
  for (const [name, s, fore, hand, up] of [["cuffL", 1, "foreArm.L", "hand.L", "upperArm.L"], ["cuffR", -1, "foreArm.R", "hand.R", "upperArm.R"]]) {
    const { el, wr } = ARM(s);
    const dir = norm3(sub3(wr, el));
    const a = sub3(wr, scale3(dir, 0.1)), b = sub3(wr, scale3(dir, 0.012));
    // outer: tapered tube (flares slightly towards the hand) cut by two soft planes = rounded band edges
    const tube = capsule(sub3(a, scale3(dir, 0.03)), add3(b, scale3(dir, 0.03)), 0.0565, 0.0635);
    const slab = intersect(plane(a, scale3(dir, -1)), plane(b, dir), 0.01);
    const hole = capsule(sub3(wr, scale3(dir, 0.3)), add3(wr, scale3(dir, 0.15)), 0.0318, 0.0318);
    let cuff = subtract(intersect(tube, slab, 0.009), hole, 0.004);
    const along = (p) => { const v = sub3(p, wr); return v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2]; };
    const fold = (x, y, z) => {
      const al = along([x, y, z]);
      return -0.0028 * Math.exp(-(((al + 0.092) / 0.006) ** 2)) + 0.0018 * Math.exp(-(((al + 0.016) / 0.005) ** 2)) + 0.0016 * (noise3(x * 40, y * 40, z * 40) - 0.5);
    };
    cuff = displace(cuff, fold);
    // dot lattice basis
    let u = norm3([dir[1] * 0 - dir[2] * 1 * 0 + dir[2], 0, -dir[0]]);
    if (Math.abs(dir[0]) < 1e-3 && Math.abs(dir[2]) < 1e-3) u = [1, 0, 0];
    const vv = norm3([dir[1] * u[2] - dir[2] * u[1], dir[2] * u[0] - dir[0] * u[2], dir[0] * u[1] - dir[1] * u[0]]);
    const sp = 0.0108, R0 = 0.062;
    const color = (p) => {
      const rel = sub3(p, wr);
      const al = rel[0] * dir[0] + rel[1] * dir[1] + rel[2] * dir[2];
      const rad = [rel[0] - dir[0] * al, rel[1] - dir[1] * al, rel[2] - dir[2] * al];
      const ang = Math.atan2(rad[0] * vv[0] + rad[1] * vv[1] + rad[2] * vv[2], rad[0] * u[0] + rad[1] * u[1] + rad[2] * u[2]);
      let c = CUFF_C.cream.slice();
      if (hiDetail) {
        // hexagonal lattice of small dots on the lining (unwrapped: arc length around the cuff x distance along the arm)
        const rowH = sp * 0.866, C = 2 * Math.PI * R0, nCell = Math.round(C / sp), stepA = C / nCell, arc = ang * R0;
        const row = Math.round(al / rowH);
        let best = Infinity;
        for (let dr = -1; dr <= 1; dr++) {
          const r2 = row + dr, aoff = (r2 & 1) ? 0.5 : 0;
          const k = Math.round(arc / stepA - aoff);
          for (let dk = -1; dk <= 1; dk++) {
            let da = (k + dk + aoff) * stepA - arc;
            da -= C * Math.round(da / C);
            best = Math.min(best, Math.hypot(da, r2 * rowH - al));
          }
        }
        c = tint(c, CUFF_C.dot, 1 - smoothstep(0.0016, 0.0027, best));
      } else {
        c = tint(c, CUFF_C.dot, 0.2); // low LOD: the dot print averages to a faint warm tint
      }
      // the denim roll: the sleeve's folded edge at the top of the cuff, a thin darker edge at the hem
      c = tint(c, CUFF_C.fold, 1 - smoothstep(-0.085, -0.076, al) );
      c = mulc(c, 1 - 0.1 * (1 - smoothstep(-0.02, -0.006, al)));
      return c;
    };
    parts.push({
      name, material: "cloth", shape: cuff, ...boundsFrom([a, b, add3(a, [0.07, 0, 0.07]), sub3(b, [0.07, 0, 0.07]), add3(b, [0.07, 0.0, 0]), sub3(a, [0.07, 0, 0.07])], 0.02), h: hiDetail ? q.small.h * 0.85 : q.small.h, tris: T(q, 2600, 600), error: T(q, 0.08, 0.12),
      color: withAO(color, cuff, { small: 0.008, large: 0.03, strength: 0.5 }), weights: (p) => proximityWeights(p, [fore, hand, up], { power: 4, soft: 0.015 }), lockBorder: false
    });
    // forearm skin inside the cuff, matching the hand's wrist
    const fa = capsule(add3(el, scale3(sub3(wr, el), 0.55)), add3(wr, scale3(dir, 0.012)), 0.0305, 0.0272);
    parts.push({
      name: name.replace("cuff", "forearm"), material: "skin", shape: fa, ...boundsFrom([add3(el, scale3(sub3(wr, el), 0.5)), add3(wr, scale3(dir, 0.02))], 0.04), h: q.hand.h * 0.8, tris: T(q, 900, 300),
      color: withAO((p) => tint(skin, [skin[0] * 0.92, skin[1] * 0.85, skin[2] * 0.85], clamp(0.35 - (p[1] - 0.9) * 1.5, 0, 0.5)), fa, { strength: 0.3 }), weights: (p) => proximityWeights(p, [fore, hand], { power: 4, soft: 0.015 }), lockBorder: false
    });
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------
// HIGH-WAISTED STRAIGHT STONE-WASHED JEANS (+ brown belt, metal buckle)
// ---------------------------------------------------------------------------------------------
export const JEANS_C = { base: [0.38, 0.51, 0.72], fade: [0.62, 0.74, 0.9], deep: [0.24, 0.34, 0.54], thread: [0.88, 0.68, 0.38] };
const WAIST = { a: 0.147, b: 0.108, top: 1.13, belt: 1.108 };
// an elliptic cylinder section (rounded) around the y axis: the waist
const ellCyl = (yc, hh, a, b, r = 0.01) => fromFn((x, y, z) => {
  const rho = (Math.sqrt((x / a) ** 2 + (z / b) ** 2) - 1) * Math.min(a, b);
  return smax(rho, Math.abs(y - yc) - hh, r);
}, [0, yc, 0], 0.3);
function jeansShape() {
  const pelvis = ellipsoid(0, 0.985, -0.004, 0.147, 0.14, 0.107);
  const waist = ellCyl(1.065, 0.065, WAIST.a, WAIST.b, 0.012);
  const sides = [-1, 1].map((s) => {
    const hip = [s * 0.093, 0.95, 0], knee = [s * 0.1, 0.52, 0.012], ankle = [s * 0.1, 0.1, -0.01];
    return [capsule(hip, knee, 0.089, 0.0625), capsule(knee, ankle, 0.0625, 0.0585), ellipsoid(knee[0], knee[1], knee[2] + 0.011, 0.05, 0.052, 0.043), capsule([ankle[0], ankle[1] - 0.04, ankle[2]], [ankle[0], ankle[1] + 0.2, ankle[2]], 0.0585, 0.0585)];
  });
  let shape = union(0.04, pelvis, waist, ...sides.flat());
  for (const s of [-1, 1]) shape = subtract(shape, capsule([s * 0.1, 0.0, -0.01], [s * 0.1, 0.3, -0.01], 0.043, 0.043), 0.004);
  shape = subtract(shape, plane([0, 0.07, 0], [0, 1, 0]), 0.004);
  shape = subtract(shape, plane([0, WAIST.top, 0], [0, -1, 0]), 0.004);
  const fx = softFolds({ amp: 0.0028, scale: 1.5 });
  const legFolds = (x, y, z) => {
    const ax = Math.abs(x);
    if (y > 0.9 || ax < 0.02) return 0;
    const hem = Math.exp(-(((y - 0.115) / 0.07) ** 2)); // stacking at the hem
    const knee = Math.exp(-(((y - 0.52) / 0.06) ** 2));
    const n = noise3(x * 16, y * 16, z * 16);
    return 0.0024 * hem * Math.sin(y * 105 + n * 5) + 0.0021 * knee * Math.sin(y * 150 + n * 6 + (z > 0 ? 0 : 2)) + 0.0006 * fx(x, y, z) / 0.0028;
  };
  const loops = (x, y, z) => {
    // belt loops: 7 raised strips 1.1 cm wide on the waistband
    if (y < 1.06 || y > 1.135) return 0;
    const ang = Math.atan2(x / WAIST.a, z / WAIST.b);
    const aStep = Math.PI * 2 / 7;
    const da = Math.abs(((ang + aStep * 0.5 + 0.12) % aStep + aStep) % aStep - aStep * 0.5);
    return -0.0024 * (1 - smoothstep(0.045, 0.07, da * 0.125));
  };
  return displace(shape, (x, y, z) => legFolds(x, y, z) + (y > 1.0 ? loops(x, y, z) * 0 : 0) + fx(x, y, z) * 0.3);
}
export function jeansParts(q, vestShape, denimShape) {
  const shape = jeansShape();
  const { base, fade, deep, thread } = JEANS_C;
  const pocketF = (s) => [[s * 0.056, 1.128], [s * 0.066, 1.1], [s * 0.088, 1.07], [s * 0.118, 1.044], [s * 0.134, 1.026]];
  const flyPts = [[0.012, 1.128], [0.013, 1.075], [0.02, 1.05], [0.026, 1.03]];
  const backPocket = (s) => [[s * 0.03, 1.04], [s * 0.075, 1.035], [s * 0.1, 1.035], [s * 0.1, 0.985], [s * 0.065, 0.945], [s * 0.03, 0.985], [s * 0.03, 1.04]];
  const color = (p) => {
    const [x, y, z] = p;
    const ax = Math.abs(x);
    const n1 = fbm(x + 2.1, y, z, 10), n2 = fbm(x, y + 1.3, z + 0.4, 26), n3 = noise3(x * 70, y * 8, z * 70);
    // stone wash: light thighs and knees, whiskers at the hips, darker at the hem and the crotch
    const thigh = Math.exp(-(((y - 0.82) / 0.2) ** 2)) * (z > -0.02 ? 1 : 0.5);
    const knee = Math.exp(-(((y - 0.52) / 0.09) ** 2)) * (z > 0 ? 1 : 0.7);
    const whisk = Math.exp(-(((y - 1.02) / 0.05) ** 2)) * smoothstep(0.03, 0.09, ax) * (0.45 + 0.55 * noise3(x * 6, y * 70, z * 6));
    let c = tint(base, fade, clamp(0.18 + 0.4 * smoothstep(0.42, 0.7, n1) + 0.26 * thigh + 0.24 * knee + 0.3 * whisk, 0, 0.85));
    c = tint(c, deep, smoothstep(0.4, 0.26, n1) * 0.28);
    c = mulc(c, 0.94 + 0.12 * n2 + 0.04 * (n3 - 0.5));
    c = tint(c, deep, (1 - smoothstep(0.075, 0.16, y)) * 0.5);
    // inner leg seam / crotch darker
    c = tint(c, deep, smoothstep(0.045, 0.01, ax) * smoothstep(0.62, 0.9, y) * 0.35);
    // waistband: a little darker, with the belt loops
    if (y > 1.088) {
      c = tint(c, deep, 0.28 * smoothstep(1.088, 1.098, y));
      const ang = Math.atan2(x / WAIST.a, z / WAIST.b), aStep = Math.PI * 2 / 7;
      const da = Math.abs(((ang + aStep * 0.5 + 0.12) % aStep + aStep) % aStep - aStep * 0.5);
      c = tint(c, mulc(deep, 1.05), (1 - smoothstep(0.045, 0.06, da * 0.125)) * 0.5);
    }
    // top-stitching in warm thread: front pockets, fly, back pockets, waistband seam, side seams, hem
    let st = 0;
    if (z > 0.0 && y > 1.0) { st = Math.max(line1(polyDist2(ax, y, pocketF(1)), 0.0019), line1(polyDist2(x, y, flyPts), 0.0019), line1(Math.abs(y - 1.092), 0.0017) * smoothstep(0.0, 0.02, z)); }
    if (z < 0.0 && y > 0.93) st = Math.max(st, line1(polyDist2(ax, y, backPocket(1)), 0.0019), line1(Math.abs(y - 1.085), 0.0017));
    st = Math.max(st, line1(Math.abs(y - 0.092), 0.0017));
    c = tint(c, thread, st * 0.8);
    return c;
  };
  const AO = withAO(color, shape, { small: 0.012, large: 0.05, strength: 0.55, occluders: vestShape });
  const parts = [{
    name: "jeans", material: "denim", shape, ...boundsFrom([[-0.24, 0.06, -0.17], [0.24, 1.14, 0.2]], 0.02), h: q.legs.h * 0.78, tris: T(q, 10000, 3600),
    color: AO, weights: bodyWeights(LEG_BONES), lockBorder: false
  }];
  // belt: a brown leather band with stitched edges and a row of holes, a short tail, and the metal buckle (separate part)
  const a = WAIST.a + 0.0015, b = WAIST.b + 0.0015, yb = WAIST.belt, hx = 0.0045, hy = 0.0128, rr = 0.0018;
  const belt = fromFn((x, y, z) => {
    const rho = (Math.sqrt((x / a) ** 2 + (z / b) ** 2) - 1) * 0.125;
    const px = Math.abs(rho) - hx + rr, py = Math.abs(y - yb) - hy + rr;
    return Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - rr;
  }, [0, yb, 0], 0.3);
  const BELT = [0.34, 0.2, 0.1];
  parts.push({
    name: "belt", material: "leather", shape: belt, ...boundsFrom([[-0.16, yb - 0.02, -0.12], [0.16, yb + 0.02, 0.13]], 0.01), h: q.small.h * 1.3, tris: T(q, 1600, 450), error: T(q, 0.05, 0.1),
    color: withAO((p) => {
      let c = BELT;
      const edge = Math.abs(p[1] - yb);
      c = tint(c, [0.62, 0.45, 0.24], line1(Math.abs(edge - 0.0098), 0.0013) * 0.7);
      const ang = Math.atan2(p[0], p[2]);
      if (ang < -0.35 && ang > -1.4) { const k = frac((ang + 0.35) / 0.17); c = tint(c, [0.08, 0.05, 0.03], (1 - smoothstep(0.1, 0.2, Math.abs(k - 0.5) * 2)) * (1 - smoothstep(0.0013, 0.0022, Math.abs(p[1] - yb))) * 0.7); }
      return mulc(c, 0.92 + 0.12 * noise3(p[0] * 40, p[1] * 40, p[2] * 40));
    }, belt, { small: 0.006, large: 0.02, strength: 0.4, occluders: shape }), weights: bodyWeights(["hips", "spine", "upLeg.L", "upLeg.R"]), lockBorder: false
  });
  // buckle: a rounded rectangular frame with a prong, at the front centre
  const bz = b + hx * 0.8 + 0.0025;
  const frame = subtract(roundBox([0, yb, bz], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.0225, 0.0165, 0.0034, 0.003), roundBox([0, yb, bz], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.0138, 0.0088, 0.006, 0.002), 0.002);
  const prong = capsule([-0.0095, yb, bz], [0.0105, yb, bz + 0.0006], 0.0021, 0.0017);
  const bar = capsule([-0.0095, yb + 0.0088, bz], [-0.0095, yb - 0.0088, bz], 0.0022, 0.0022);
  const buckle = union(0.0015, frame, prong, bar);
  parts.push({
    name: "buckle", material: "metal", shape: buckle, ...boundsFrom([[-0.03, yb - 0.022, bz - 0.01], [0.03, yb + 0.022, bz + 0.01]], 0.004), h: T(q, 0.0011, 0.0016), tris: T(q, 1400, 500), error: 0.05,
    color: withAO(() => [0.82, 0.78, 0.68], buckle, { small: 0.003, large: 0.01, strength: 0.35 }), weights: bodyWeights(["hips", "spine"]), lockBorder: false
  });
  return { parts, shape };
}

// ---------------------------------------------------------------------------------------------
// WHITE CHUNKY HIGH-TOP SNEAKERS (rigid on the foot bones)
// ---------------------------------------------------------------------------------------------
export function sneakerParts(q) {
  const parts = [];
  for (const [name, s, bone] of [["shoeL", 1, "foot.L"], ["shoeR", -1, "foot.R"]]) {
    const x = s * 0.1;
    // sole: a tapered rounded slab (heel ellipse + wider forefoot ellipse, cut to 3.2 cm), a touch of toe spring
    const slab = intersect(plane([0, 0.0, 0], [0, -1, 0]), plane([0, 0.033, 0], [0, 1, 0]), 0.0);
    const planform = union(0.03, ellipsoid(x, 0.0165, -0.012, 0.0365, 0.06, 0.066), ellipsoid(x, 0.0165, 0.088, 0.0485, 0.06, 0.1));
    const sole = intersect(planform, { c: [x, 0.0165, 0.04], r: 1, d: (px, py, pz) => Math.max(-py + 0.0005, py - 0.0325 - 0.012 * smoothstep(0.1, 0.18, pz)) }, 0.0095);
    void slab;
    // upper: toe cap, vamp, mid-foot, heel counter, high shaft with a padded collar, puffy tongue
    const toeCap = ellipsoid(x, 0.052, 0.112, 0.0385, 0.03, 0.062);
    const vamp = ellipsoid(x, 0.07, 0.056, 0.0395, 0.036, 0.085);
    const mid = ellipsoid(x, 0.082, 0.004, 0.04, 0.05, 0.062);
    const heel = ellipsoid(x, 0.088, -0.044, 0.0355, 0.058, 0.04);
    const shaft = capsule([x, 0.172, -0.016], [x, 0.082, -0.01], 0.0415, 0.0465);
    const collar = torus([x, 0.172, -0.016], [0, 1, 0], 0.0378, 0.0125);
    const tongue = ellipsoidRot(x, 0.13, 0.04, 0.0215, 0.056, 0.0125, -0.42, 0, 0);
    let sh = union(0.014, toeCap, vamp, mid, heel, shaft, tongue);
    sh = union(0.01, sh, collar);
    // the upper sits 3 mm inside the sole's top edge: clip it to above y = 0.026
    sh = intersect(sh, plane([0, 0.024, 0], [0, -1, 0]), 0.004);
    sh = union(0.008, sh, sole);
    const WHITE = [0.97, 0.97, 0.98];
    const color = (p) => {
      const lx = (p[0] - x) * s;
      if (p[1] < 0.0042) return [0.58, 0.6, 0.64]; // outsole
      if (p[1] < 0.032) {
        // midsole: white, a thin grey groove line and a grey welt
        const gl = line1(Math.abs(p[1] - 0.0245), 0.0011);
        return tint([0.95, 0.95, 0.96], [0.6, 0.64, 0.72], gl * 0.6 + (1 - smoothstep(0.006, 0.01, p[1])) * 0.3);
      }
      let c = WHITE.slice();
      // laces: grey bars across the vamp opening
      if (p[1] > 0.07 && p[2] > -0.005 && p[2] < 0.1) { const k = frac((p[2] + 0.005) / 0.018); c = tint(c, [0.74, 0.77, 0.84], (1 - smoothstep(0.1, 0.22, Math.abs(k - 0.5) * 2)) * 0.6 * (Math.abs(lx) < 0.021 ? 1 : 0)); }
      // toe cap perforations
      if (p[2] > 0.1 && p[1] > 0.035 && p[1] < 0.08) { const g = Math.hypot(frac(lx / 0.0085) - 0.5, frac(p[1] / 0.0085) - 0.5); c = tint(c, [0.64, 0.68, 0.76], (1 - smoothstep(0.1, 0.17, g)) * 0.4); }
      // side panel stripe (pale grey-blue, 80s court-shoe style), heel tab, padded collar
      const stripe = (1 - smoothstep(0.006, 0.01, Math.abs(p[1] - (0.075 + 0.35 * (p[2] - 0.0)))));
      if (lx > 0.03) c = tint(c, [0.66, 0.72, 0.84], stripe * 0.65 * smoothstep(-0.03, 0.0, p[2]) * (1 - smoothstep(0.08, 0.1, p[2])));
      if (p[2] < -0.045 && p[1] > 0.075 && p[1] < 0.15 && Math.abs(lx) < 0.012) c = tint(c, [0.62, 0.68, 0.8], 0.8);
      if (p[1] > 0.148) c = tint(c, [0.86, 0.87, 0.9], 0.6);
      return mulc(c, 0.975 + 0.03 * fbm(p[0], p[1], p[2], 30));
    };
    parts.push({
      name, material: "shoe", shape: sh, ...boundsFrom([[x - 0.065, 0.0, -0.1], [x + 0.065, 0.2, 0.2]], 0.01), h: q.shoe.h * 0.8, tris: T(q, 3000, 900),
      color: withAO(color, sh, { small: 0.008, large: 0.03, strength: 0.5 }), rigid: bone, lockBorder: false
    });
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------
// METAL TRIM: vest snaps (+ their flat sockets), denim jacket buttons
// ---------------------------------------------------------------------------------------------
export function trimParts(q, vestShape, denimShape) {
  const doms = [];
  const colors = [];
  const BRASS = [0.86, 0.68, 0.34], SILVER = [0.8, 0.78, 0.72];
  // vest snaps on the wearer's left panel (+x), flat sockets on the right panel
  for (const y of [1.46, 1.37, 1.28, 1.19, 1.1]) {
    const xs = vestOpen(y) + 0.0125;
    const d = dome(vestShape, xs, y, 0.0078, 0.0046);
    doms.push(d); colors.push(BRASS);
    const sk = dome(vestShape, -xs, y, 0.0068, 0.0022, 0.1);
    doms.push(sk); colors.push(mulc(BRASS, 0.7));
  }
  // denim buttons on the placket (wearer's right panel, -x), a few visible between the vest edge and the shirt
  for (const y of [1.42, 1.34, 1.26, 1.18, 1.1]) {
    const xs = -(denimOpen(y) + 0.0125);
    doms.push(dome(denimShape, xs, y, 0.0068, 0.0036)); colors.push(SILVER);
  }
  void colors;
  const shape = union(0.0008, ...doms.map((d) => d.shape));
  const pts = doms.map((d) => d.p);
  const bounds = boundsFrom(pts, 0.02);
  const nearest = (p) => { let best = Infinity, ci = 0; doms.forEach((d, i) => { const v = d.shape.d(p[0], p[1], p[2]); if (v < best) { best = v; ci = i; } }); return colors[ci]; };
  return [{
    name: "snaps", material: "metal", shape, ...bounds, h: T(q, 0.0012, 0.0017), tris: T(q, 2400, 1100), error: 0.06,
    color: withAO((p) => nearest(p), shape, { small: 0.003, large: 0.01, strength: 0.35 }), weights: bodyWeights(["chest", "spine"]), lockBorder: false
  }];
}
