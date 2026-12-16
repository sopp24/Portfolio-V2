// Parts of customer A (scripts/characters/defs/visitor-a.js), phase-5 cast: short feathered brown hair, a boxy stone-washed denim jacket
// (stand collar, chest flap pockets, sleeves rolled back over a dotted lining, two generic pins; phase 11: two-tone, a cassette player), a pale blue / white check shirt over a
// dark red tee, high-waisted straight jeans with a dark belt, white leather low-top sneakers with a plain red side panel (no logo).
// Everything is an SDF sculpt in character space (metres, feet at y = 0, facing +z, the character's LEFT is +x), baked by bake.mjs.
// Shared helpers (sdf.js, parts.js, rig.js, util.js) are imported read-only; everything specific to this character lives here.
import {
  ellipsoid, ellipsoidAxes, ellipsoidRot, capsule, torus, roundBox, plane, strand, ribbon, union, subtract, intersect, displace, fromFn,
  smoothstep, mix, clamp, noise3, len3, smin, smax
} from "./sdf.js";
import { hairLine, hairShell, scalpPoint, withAO, boundsFrom, tint, bodyWeights, softFolds } from "./parts.js";
import { torsoBody as torsoBodyG, armSleeve as armSleeveG, armFrame, ARM, zoneWeights, jeansParts, dome, fbm, frac, line1, mulc as mulG } from "./garments.js";
import { surfaceZ } from "./head.js";
import { proximityWeights, JOINTS } from "./rig.js";
import { norm3, sub3, add3, scale3 } from "./util.js";

const mulc = mulG;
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

// A hair lock = a lens-section ribbon lying on a surface (same construction as parts.js scalpLeaf, but the path and the radii are kept so
// that hundreds of locks can be merged through a spatial grid, see strandCloud). Path given as [azimuth, elevation] degrees.
// Profile: the root is a little narrower (it dissolves into the shell), full width over the middle, and the tip tapers to `tip` (>= 0.5 so
// that it never falls below the mesh resolution and turns into a thorn).
function strandData(surf, angles, wMax, tMax, color, { lift = 0.45, flick = 0, n = 12, tip = 0.55, center = [0, 0.02, -0.01], rootW = 0.5, sink = 1.25, dive = 0.75 } = {}) {
  const cr = (p0, p1, p2, p3, t) => 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const A = angles, m = A.length - 1, path = [];
  for (let i = 0; i <= n; i++) {
    const u = (i / n) * m, k = Math.min(m - 1, Math.floor(u)), t = u - k;
    const P = (j) => A[Math.max(0, Math.min(m, j))];
    const az = cr(P(k - 1)[0], P(k)[0], P(k + 1)[0], P(k + 2)[0], t), el = cr(P(k - 1)[1], P(k)[1], P(k + 1)[1], P(k + 2)[1], t);
    // elevations above 90 continue over the crown and down the back (azimuth flipped)
    const { p, n: nr } = el > 90 ? scalpPoint(surf, az + 180, 180 - el) : scalpPoint(surf, az, el);
    // the root is sunk into the underlayer (it grows out of it), then the lock lifts off the surface; towards the end it lies down again on
    // the layer below (`dive`: a feathered end, not a blunt finger standing off), unless `flick` lifts the very tip
    const v = i / n;
    const f = flick * Math.pow(Math.max(0, v - 0.45) / 0.55, 2) + tMax * (lift * smoothstep(0, 0.4, v) * (1 - dive * smoothstep(0.6, 1, v)) - sink * (1 - smoothstep(0, 0.3, v)));
    path.push([p[0] + nr[0] * f, p[1] + nr[1] * f, p[2] + nr[2] * f]);
  }
  const prof = (t) => { t = Math.min(1, Math.max(0, t)); const u = Math.max(0, (t - 0.55) / 0.45); return (rootW + (1 - rootW) * smoothstep(0, 0.3, t)) * (tip + (1 - tip) * Math.sqrt(Math.max(0, 1 - u * u))); };
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of path) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a]); mx[a] = Math.max(mx[a], p[a]); }
  return { path, n, wMax, tMax, color, prof, center, mn, mx };
}
let lastStrandT = 0; // (side channel of strandDist) position along the nearest lock, 0 = root .. 1 = tip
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
  lastStrandT = bt;
  const pr = prof(bt), w = wMax * pr, th = tMax * (0.45 + 0.55 * pr);
  let nx = qx - center[0], ny = qy - center[1], nz = qz - center[2];
  const nl = len3(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
  const vx = x - qx, vy = y - qy, vz = z - qz;
  const vn = vx * nx + vy * ny + vz * nz;
  const tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz;
  // a flat lens section: thickest along the middle of the lock, thinning out to its edges (overlapping locks leave soft grooves, not slots)
  const k0 = Math.hypot(len3(tx, ty, tz) / w, vn / th);
  return (k0 - 1) * Math.min(w, th);
}
// Merge many locks: a uniform grid; only the locks registered in the query cell are evaluated (smooth-min k, small so that they stay separate).
// colorAt(p) = { color, t, d, crease }: the nearest lock's colour, its parameter along the lock, the distance to it and how close p is to the
// crease with the next lock (or null in the gaps).
export function strandCloud(strands, { k = 0.0015, cell = 0.016 } = {}) {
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
  const R = len3(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2;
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
    if (!list) return null;
    let best = Infinity, second = Infinity, id = -1, bt = 0;
    for (const i of list) {
      const d = strandDist(strands[i], p[0], p[1], p[2]);
      if (d < best) { second = best; best = d; id = i; bt = lastStrandT; } else if (d < second) second = d;
    }
    // crease = how close the point is to the boundary between the two nearest locks (1 on the boundary)
    return id < 0 || best > 0.004 ? null : { color: strands[id].color, t: bt, d: best, crease: 1 - smoothstep(0.0, 0.0022, second - best) };
  };
  return { shape, colorAt };
}

// ---------------------------------------------------------------------------------------------
// HAIR (head-local): short feathered light-brown hair. A thin dark underlayer (the shell: a skull offset, thicker over the forehead and at the
// crown) covered by layered locks (~1 cm wide, ~1 cm thick, 3-6 cm long) that stay separate: shingled rows swept from the front hairline up
// and back (the quiff), side wings swept back over the temples with their tips flicking out, a short layered back, a crown whorl and a few
// tousled locks. The grooves between locks show the darker underlayer, so it reads as hair, not as a poured cap.
// ---------------------------------------------------------------------------------------------
export function featheredHair(ctx, { base, light, dark, seed = 11 }) {
  const { q, HS, hc, local, head } = ctx;
  const sk = head.bare;
  const rand = rng(seed);
  const lo = q.hair.h > 0.0026;
  const wscale = Math.max(1, q.hair.h / 0.0021); // thicker locks on the low LOD (the voxels are bigger)
  const line = hairLine({ front: 0.075, sideRecede: 0.026, side: 0.036, back: -0.028 });
  const g3 = (x, y, z, c, sx, sy, sz) => Math.exp(-(((x - c[0]) / sx) ** 2 + ((y - c[1]) / sy) ** 2 + ((z - c[2]) / sz) ** 2));
  // thickness of the hair mass over the skull (metres): ~8 mm on the sides and the back, the quiff volume over the forehead, a lift at the crown
  const extra = (x, y, z) =>
    0.010 * g3(x, y, z, [0, 0.112, 0.05], 0.05, 0.04, 0.05) +
    0.005 * g3(x, y, z, [0, 0.12, -0.012], 0.06, 0.04, 0.06);
  const volume = ellipsoid(0, 0.116, 0.036, 0.04, 0.02, 0.05);
  const THICK = 0.0042;
  const cap = hairShell(sk, line, { thick: THICK, thin: 0.002, extra, volume, kVol: 0.03, feather: 0.014 });
  const surf = { c: cap.solid.c, r: cap.solid.r, d: (x, y, z) => smin(cap.solid.d(x, y, z), volume.d(x, y, z) - THICK * 0.6, 0.03) };
  const tone = (k) => (k > 0 ? tint(base, light, Math.min(1, k)) : tint(base, dark, Math.min(1, -k)));
  // lowest elevation (degrees) at an azimuth whose hair-surface point lies `margin` above the hairline: locks start and end above it, so
  // nothing hangs below the hair edge (the old back locks ended under the nape line and read as drips)
  const elCache = new Map();
  const hairlineEl = (az, margin = 0.004) => {
    const key = Math.round(((az % 360) + 540) % 360) + ":" + margin;
    if (elCache.has(key)) return elCache.get(key);
    let r = 40;
    for (let el = -60; el < 80; el += 1) {
      const { p } = scalpPoint(surf, az, el);
      if (p[1] > line(p[0], p[2]) + margin) { r = el; break; }
    }
    elCache.set(key, r);
    return r;
  };
  const strands = [];
  const jit = (a) => (rand() - 0.5) * 2 * a;
  // widths / thicknesses are half-sizes in metres. The locks are flat (a lens ~2.2 cm wide, ~6 mm thick) and mostly buried in the mass:
  // only a few millimetres of relief show, so the hair reads as layered sheets with grooves instead of a bundle of sausages. Minimums keep
  // every lock above the voxel size (thinner tips standing off the surface turned into thorns).
  const hv = q.hair.h / HS;
  const WMIN = 2.8 * hv, TMIN = 1.4 * hv;
  const add = (angles, w, t, k, o) => strands.push(strandData(surf, angles, Math.max(WMIN, w * wscale), Math.max(TMIN, t * wscale), tone(k), o));
  // the low LOD gets fewer, wider locks (S scales the spacing; wscale already widens each lock)
  const S = lo ? 1.3 : 1;
  const SWAY = -10; // the quiff is swept a little towards the character's right: tousled, not a symmetric comb

  // 1. the quiff: four shingled rows of wide flat locks from just above the front hairline, swept up and back over the top, each row's
  // roots covered by the row in front of it; the front row lifts off the forehead (the volume), the tips lie down on the row behind
  const rows = [
    { off: 1.5, span: 32, w: 0.0112, t: 0.0036, flick: 0.002, step: 11, lift: 0.85, range: 64 },
    { off: 14, span: 34, w: 0.0118, t: 0.0036, flick: 0.0018, step: 12, lift: 0.8, range: 60 },
    { off: 27, span: 36, w: 0.0122, t: 0.0036, flick: 0.0015, step: 13, lift: 0.75, range: 56 },
    { off: 40, span: 40, w: 0.0125, t: 0.0035, flick: 0.001, step: 14, lift: 0.7, range: 50 }
  ];
  rows.forEach((row, ri) => {
    const step = row.step * S;
    for (let az = -row.range + (ri % 2) * step * 0.5; az <= row.range; az += step) {
      const a0 = az + jit(2);
      const e0 = hairlineEl(a0, 0.003) + row.off + jit(2);
      const e1 = e0 + row.span * (0.85 + 0.3 * rand());
      const side = Math.abs(az) / 64;
      const conv = 0.84 + 0.08 * side; // converge a little towards the top of the head
      const k = clamp(0.05 + ri * 0.15 + rand() * 0.9 - side * 0.25 - 0.35, -0.7, 1.0);
      const sway = SWAY * (0.4 + 1.2 * rand()) + jit(7);
      add([[a0, e0], [a0 * (1 - (1 - conv) * 0.3) + sway * 0.25, e0 + (e1 - e0) * 0.35], [a0 * (1 - (1 - conv) * 0.7) + sway * 0.7, e0 + (e1 - e0) * 0.72], [a0 * conv + sway, e1]],
        row.w * (1 - 0.15 * side) * (0.75 + 0.55 * rand()), row.t, k, { flick: row.flick * (0.5 + rand()), lift: row.lift, n: 12, tip: 0.35 });
    }
  });
  // 2. over the top: long flat locks continuing the quiff over the crown and a little down the back (el > 90 = past the top)
  for (let az = -54; az <= 54; az += 13 * S) {
    const a0 = az + jit(3), e0 = 64 + jit(3);
    add([[a0, e0], [a0 * 0.95 + jit(3), e0 + 16], [a0 * 0.9 + jit(4), e0 + 32], [a0 * 0.85 + jit(4), e0 + 48 + jit(4)]], 0.0118 * (0.9 + 0.2 * rand()), 0.0035, rand() * 0.8 - 0.2,
      { flick: 0.001, lift: 0.5, n: 12, tip: 0.35 });
  }
  // 3. feathered side wings: from above the temple, swept back (and a little down) over the top of the ear; the ends stay above the hairline
  for (const s of [-1, 1]) {
    for (let r = 0; r < 4; r++) {
      for (let a = 54 + (r % 2) * 6; a <= 116; a += 11 * S) {
        const a0 = a + jit(2.5);
        const e0 = hairlineEl(a0, 0.003) + 2 + r * 11 + jit(2);
        const a1 = a0 + 42 + jit(6);
        const e1 = Math.max(hairlineEl(a1, 0.005) + 1, e0 - 12 + jit(3));
        const k = clamp(0.1 + rand() * 0.7 - r * 0.1, -0.5, 0.9);
        add([[s * a0, e0], [s * (a0 + (a1 - a0) * 0.35), e0 + (e1 - e0) * 0.25], [s * (a0 + (a1 - a0) * 0.72), e0 + (e1 - e0) * 0.7], [s * a1, e1]],
          0.0098 * (0.85 + 0.3 * rand()), 0.0033, k, { flick: 0.001 + 0.001 * rand(), lift: 0.7, n: 12, tip: 0.35 });
      }
    }
  }
  // 4. the back: layered rows of flat locks from the crown down to the nape (each row's roots under the row above); the last row ends on
  // the nape line, so nothing hangs below the hair edge
  for (let r = 0; r < 6; r++) {
    for (let az = -180; az < 180; az += 15 * S) {
      const a0 = az + jit(3) + (r % 2) * 7.5 * S;
      if (Math.abs(a0) < (r < 2 ? 116 : r < 4 ? 120 : 126)) continue; // the back and the lower back-sides only
      const floor = hairlineEl(a0, 0.004);
      const e0 = Math.max(76 - r * 17 + jit(3), floor + 12);
      if (r > 0 && 76 - r * 17 < floor - 8) continue;
      const e1 = Math.max(floor + 0.5, e0 - 36 + jit(4));
      const k = clamp(0.05 + rand() * 0.65 - r * 0.08, -0.5, 0.9);
      const dr = jit(5);
      add([[a0, e0], [a0 + dr * 0.3, e0 - (e0 - e1) * 0.35], [a0 + dr * 0.7, e0 - (e0 - e1) * 0.7], [a0 + dr, e1]],
        0.0122 * (0.85 + 0.3 * rand()), 0.0033, k, { flick: 0.0008 * rand(), lift: 0.6, n: 10, tip: 0.35 });
    }
  }
  // 5. tousled locks lifting off the quiff (few and chunky: silhouette breakers that survive the voxel size)
  const tousle = [[-34, 26, -0.1], [-12, 22, 0.5], [8, 24, 0.2], [28, 28, 0.7], [-22, 40, 0.6], [16, 42, 0.3]];
  tousle.forEach(([az, el, k]) => {
    const a0 = az, e0 = hairlineEl(az, 0.003) + el - 20;
    add([[a0, e0], [a0 * 0.9 + SWAY * 0.3, e0 + 10], [a0 * 0.8 + SWAY * 0.7, e0 + 20], [a0 * 0.72 + SWAY, e0 + 28]], 0.0085, 0.0034, k, { flick: 0.0055 + 0.002 * rand(), lift: 1.1, n: 10, tip: 0.5 });
  });
  const cloud = strandCloud(strands, { k: 0.0009, cell: 0.016 });
  const hairLocal = union(0.0025, cap, cloud.shape);
  const hairWorld = ctx.place(hairLocal);
  const bounds = { min: [-0.15 * HS + hc[0], -0.1 * HS + hc[1], -0.15 * HS + hc[2]], max: [0.15 * HS + hc[0], 0.2 * HS + hc[1], 0.17 * HS + hc[2]] };
  const under = tint(dark, base, 0.35);
  const skinAt = head.colorFn ? (lp) => head.colorFn(lp) : null;
  return [{
    name: "hair", material: "hair", shape: hairWorld, ...bounds, h: q.hair.h, tris: q.hair.tris,
    color: withAO((p) => {
      const lp = local(p);
      const hit = cloud.colorAt(lp);
      // the underlayer between the locks is the dark root colour; locks go lighter towards their tips (sun-bleached ends)
      // phase 6: deeper grooves between the locks (the locks read one by one), the sun-bleached ends a little stronger
      let c = hit ? tint(tint(hit.color, light, smoothstep(0.35, 1.0, hit.t) * 0.36), under, hit.crease * 0.72) : under;
      // roots: darker where the shell is thin (just above the hairline), a warm light on the lifted tips of the quiff
      const hh = lp[1] - line(lp[0], lp[2]);
      const rootT = 1 - smoothstep(0.0, 0.03, hh);
      c = tint(c, dark, rootT * 0.5);
      const topT = smoothstep(0.1, 0.15, lp[1]) * smoothstep(-0.02, 0.05, lp[2]);
      c = tint(c, light, topT * 0.15);
      // the very edge of the shell takes the colour of the skin under it (a few fine hairs over skin): its stepped silhouette, a voxel thick on
      // the low LOD, disappears into the forehead instead of reading as a torn edge
      if (skinAt && hh < 0.008) c = tint(c, tint(skinAt(lp), dark, 0.22), 1 - smoothstep(0.0015, 0.008, hh));
      return c;
    }, hairWorld, { small: 0.005, large: 0.03, strength: 0.7 }),
    rigid: "head", lockBorder: true
  }];
}

// ---------------------------------------------------------------------------------------------
// shared helpers for the garments (garments.js)
// ---------------------------------------------------------------------------------------------
const W = 0.86; // body width factor (slim)
const torsoBody = (o) => torsoBodyG({ W, ...o });
const armSleeve = (s, r) => armSleeveG(s, r);

// ---------------------------------------------------------------------------------------------
// STONE-WASHED DENIM JACKET (boxy, cropped at the waist, open front): a stand collar, a pointed front yoke, two chest flap pockets with a
// button, two lower flap pockets, panel seams, a waistband with side tabs, top-stitching in warm thread, buttons on the placket, sleeves
// rolled back over the forearm (the cuffs are separate parts, cuffParts). Material denim.
// ---------------------------------------------------------------------------------------------
// phase 11: an oversized two-tone stonewash: a lighter body, darker yoke and sleeve patches (`patch`)
export const DENIM_C = { base: [0.36, 0.48, 0.66], fade: [0.6, 0.7, 0.85], deep: [0.2, 0.29, 0.46], thread: [0.84, 0.66, 0.4], patch: [0.17, 0.24, 0.4] };
const DENIM_HEM = 1.0;
const denimOpen = (y) => 0.05 + clamp((y - 1.0) * 0.07, 0, 0.034); // half-width of the open front
// pockets in the (x, y) front plane: rounded rectangles [cx, cy, half-w, half-h]; flaps are the top part
const CHEST_POCKET = (s) => [s * 0.098, 1.305, 0.04, 0.042];
const CHEST_FLAP = (s) => [s * 0.098, 1.343, 0.043, 0.016];
const LOW_FLAP = (s) => [s * 0.104, 1.1, 0.045, 0.017];
const rrect = (x, y, [cx, cy, hw, hh], r = 0.006) => { const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };
// the pointed yoke seam: y of the seam at x (front), lowest in the middle of each panel
const yokeY = (ax) => 1.4 - 0.022 * Math.exp(-(((ax - 0.1) / 0.035) ** 2)) - 0.012 * smoothstep(0.17, 0.2, ax) * 0;
function denimShape() {
  const rs = [0.061, 0.054, 0.05];
  const slL = armSleeve(1, rs), slR = armSleeve(-1, rs);
  const torso = torsoBody({ g: 0.016, flare: 0.012, hemY: DENIM_HEM });
  const vCut = fromFn((x, y, z) => smax(smax(Math.abs(x) - denimOpen(y), 0.9 - y, 0.012), -0.02 - z, 0.01), [0, 1.3, 0.12], 0.5);
  // stand collar: a band standing up around the neck (higher at the back), open at the front
  const collarN = norm3([0, 0.96, 0.27]);
  const collar = union(0.012, torus([0, 1.494, -0.012], collarN, 0.0635, 0.0172), torus([0, 1.518, -0.016], collarN, 0.0615, 0.0135));
  let body = union(0.04, subtract(torso, vCut, 0.012), slL.shape, slR.shape, subtract(collar, vCut, 0.01));
  body = subtract(body, capsule([0, 1.43, -0.01], [0, 1.72, -0.01], 0.0515, 0.0515), 0.01);
  const folds = softFolds({ amp: 0.0036, scale: 1.25 });
  // emboss field (metres, + = out): placket bands, pocket flaps (raised, with a shadowed lower edge), pocket bags, yoke / panel seams, waistband
  const decor = (x, y, z) => {
    if (z < 0.0) {
      // back: yoke seam and two vertical panel seams
      const ax = Math.abs(x);
      let e = 0;
      if (y > 1.33 && y < 1.43 && ax < 0.17) e -= 0.0012 * Math.exp(-(((y - (1.385 - 0.02 * (ax / 0.17) ** 2)) / 0.0017) ** 2));
      if (y < 1.38 && y > DENIM_HEM) e -= 0.001 * Math.exp(-(((ax - 0.075) / 0.0016) ** 2));
      return e + 0.0028 * (1 - smoothstep(1.032, 1.046, y));
    }
    if (y < DENIM_HEM - 0.01 || y > 1.47) return 0;
    let e = 0;
    const ax = Math.abs(x), s = x >= 0 ? 1 : -1;
    const dx = ax - denimOpen(y);
    if (dx > -0.004 && y > 1.0) e += 0.0024 * smoothstep(0.0, 0.004, dx) * (1 - smoothstep(0.03, 0.036, dx));   // placket band
    // chest pockets: the bag (flat, slightly raised), the flap over it (raised more, a shadow line under its edge)
    const dP = rrect(x, y, CHEST_POCKET(s)), dF = rrect(x, y, CHEST_FLAP(s), 0.004);
    e += 0.0012 * smoothstep(0.0015, -0.002, dP);
    e += 0.0028 * smoothstep(0.0012, -0.0018, dF) - 0.0012 * Math.exp(-(((dF - 0.0015) / 0.0016) ** 2)) * (y < CHEST_FLAP(s)[1] ? 1 : 0.2);
    const dL = rrect(x, y, LOW_FLAP(s), 0.004);
    e += 0.0026 * smoothstep(0.0012, -0.0018, dL) - 0.0011 * Math.exp(-(((dL - 0.0015) / 0.0016) ** 2)) * (y < LOW_FLAP(s)[1] ? 1 : 0.2);
    // yoke seam (a shallow groove with a raised edge above it) and the panel seams under the pockets
    if (dx > 0.03 && ax < 0.165) e -= 0.0011 * Math.exp(-(((y - yokeY(ax)) / 0.0018) ** 2));
    if (y < 1.26 && y > 1.03) e -= 0.0009 * Math.exp(-(((ax - 0.118) / 0.0017) ** 2));
    // waistband: a raised band at the hem
    e += 0.003 * (1 - smoothstep(1.034, 1.046, y));
    return e;
  };
  const shape = fromFn((x, y, z) => {
    const d = body.d(x, y, z);
    if (d > 0.03 || d < -0.03) return d;
    return d - folds(x, y, z) - decor(x, y, z);
  }, body.c, body.r + 0.04);
  return { shape, slL, slR, torso, vCut };
}
export function denimParts(q) {
  const D = denimShape();
  const { shape } = D;
  const fa = [armFrame(1), armFrame(-1)];
  const folds = softFolds({ amp: 0.0036, scale: 1.25 });
  const { base, fade, deep, thread } = DENIM_C;
  const color = (p) => {
    const [x, y, z] = p;
    const ax = Math.abs(x), s = x >= 0 ? 1 : -1;
    const n1 = fbm(x + 1.7, y, z, 11), n2 = fbm(x, y + 3.3, z + 0.9, 30);
    const sleeveMask = smoothstep(0.1, 0.18, ax) * (y < 1.5 ? 1 : 0);
    const shoulder = smoothstep(1.33, 1.43, y) * smoothstep(0.1, 0.19, ax);
    const elbow = Math.exp(-(((y - 1.15) / 0.06) ** 2)) * sleeveMask;
    let fadeAmt = smoothstep(0.5, 0.72, n1) * (0.25 + 0.45 * sleeveMask) + 0.3 * shoulder + 0.28 * elbow + 0.08;
    let c = tint(base, fade, clamp(fadeAmt, 0, 0.9));
    c = tint(c, deep, smoothstep(0.42, 0.28, n1) * 0.55 * (0.5 + 0.5 * sleeveMask));
    c = tint(c, fade, clamp((folds(x, y, z) / 0.0036 - 0.4) * 0.25, 0, 0.3) * sleeveMask);
    c = mulc(c, 0.93 + 0.14 * n2);
    // seams and edges are worn lighter (stone wash rubs the raised edges), stitched in warm thread
    let st = 0, worn = 0;
    if (z > 0.02 && y > 1.0) {
      const dx = ax - denimOpen(y);
      st = Math.max(line1(Math.abs(dx - 0.0035), 0.0011), line1(Math.abs(dx - 0.0325), 0.0011));
      worn = Math.exp(-((dx / 0.004) ** 2));
      for (const R of [CHEST_POCKET(s), CHEST_FLAP(s), LOW_FLAP(s)]) {
        const d = rrect(x, y, R, R === CHEST_POCKET(s) ? 0.006 : 0.004);
        st = Math.max(st, line1(Math.abs(d + 0.003), 0.0011));
        worn = Math.max(worn, Math.exp(-((d / 0.003) ** 2)) * 0.8);
      }
      if (dx > 0.03 && ax < 0.165) { st = Math.max(st, line1(Math.abs(y - yokeY(ax) - 0.004), 0.0011)); worn = Math.max(worn, Math.exp(-(((y - yokeY(ax) - 0.003) / 0.004) ** 2)) * 0.7); }
      if (y < 1.26 && y > 1.03) st = Math.max(st, line1(Math.abs(ax - 0.122), 0.0011));
    }
    if (y < 1.05) { st = Math.max(st, line1(Math.abs(y - 1.04), 0.0011)); worn = Math.max(worn, Math.exp(-(((y - 1.046) / 0.004) ** 2)) * 0.7); }
    c = tint(c, fade, worn * 0.35);
    c = tint(c, thread, st * 0.45);
    const f0 = fa[x > 0 ? 0 : 1](p);
    if (sleeveMask > 0.5 && f0.along > -0.1) c = tint(c, deep, smoothstep(-0.1, -0.03, f0.along) * 0.6);
    if (y < 1.046) c = tint(c, deep, 0.12);
    // phase 11: the darker panels: the yoke (front, above the pointed seam; the back above the shoulder blades) and a patch on each upper
    // sleeve, with a soft edge (a stitched-on panel of a darker wash)
    const yokeM = z > 0.02 ? smoothstep(-0.002, 0.003, y - yokeY(ax) - 0.004) * (1 - smoothstep(0.17, 0.2, ax)) : smoothstep(1.36, 1.37, y) * (1 - smoothstep(0.17, 0.2, ax));
    const sleeveM = sleeveMask * smoothstep(1.17, 1.18, y) * (1 - smoothstep(1.36, 1.37, y));
    c = tint(c, DENIM_C.patch, Math.max(yokeM, sleeveM) * 0.75);
    return c;
  };
  const AO = withAO(color, shape, { small: 0.014, large: 0.06, strength: 0.55, occluders: capsule([0, 1.4, -0.012], [0, 1.66, -0.012], 0.04, 0.045) });
  return {
    shape,
    parts: [{
      name: "jacket", material: "denim", shape, ...boundsFrom([[-0.36, 0.86, -0.2], [0.36, 1.66, 0.2]], 0.02), h: q.body.h * 0.6, tris: T(q, 15000, 6200), lipschitz: 1.6, error: 0.02,
      color: AO, weights: zoneWeights([D.slL.shape, D.slR.shape], D.torso), lockBorder: true
    }]
  };
}

// ---------------------------------------------------------------------------------------------
// CHECK SHIRT (pale blue / white gingham) under the jacket: chest + collar, the collar points lying OUT over the denim collar, a narrow open V
// at the neck with a hint of a dark red tee. Gingham in the vertex colours: fine on hi, coarser and softer on lo.
// ---------------------------------------------------------------------------------------------
export const SHIRT_C = { white: [0.94, 0.95, 0.97], blue: [0.4, 0.57, 0.9], tee: [0.5, 0.14, 0.15] };
const SHIRT_V0 = 1.44;
const shirtV = (y) => 0.017 + clamp((y - SHIRT_V0) * 0.3, 0, 0.06);
export function shirtParts(q, denim) {
  const core = torsoBody({ g: 0, flare: 0, hemY: 1.0, shoulders: false });
  const region = ellipsoid(0, 1.25, 0.03, 0.115, 0.32, 0.14);
  const bloused = ellipsoid(0, 1.145, 0.004, 0.12, 0.05, 0.11);
  const cN = norm3([0, 0.95, 0.3]);
  const bandRing = torus([0, 1.497, -0.01], cN, 0.0528, 0.0118);
  const vCut = fromFn((x, y, z) => smax(smax(Math.abs(x) - shirtV(y), SHIRT_V0 - y, 0.01), 0.015 - z, 0.01), [0, 1.47, 0.1], 0.3);
  let body = union(0.02, intersect(core, region, 0.012), bloused);
  body = subtract(body, vCut, 0.008);
  body = union(0.008, body, subtract(bandRing, vCut, 0.004));
  body = subtract(body, capsule([0, 1.42, -0.01], [0, 1.75, -0.01], 0.0495, 0.0495), 0.008);
  const wings = [-1, 1].map((s) => {
    const tx = s * 0.093, ty = 1.425;
    const tz = surfaceZ(denim, tx, ty, 0.3, 0.0) + 0.0035;
    const mx = s * 0.074, my = 1.468, mz = surfaceZ(denim, mx, my, 0.3, 0.0) + 0.0035;
    const bx = s * 0.036, by = 1.503;
    const bz = Math.max(0.06, surfaceZ(denim, bx, by, 0.3, 0.0)) + 0.002;
    return ribbon([[bx, by, bz], [mx, my, mz], [tx, ty, tz]], [0.0235, 0.0042], [0.0042, 0.0026], [0, 1.3, -0.1]);
  });
  const shape = union(0.004, body, ...wings);
  // the gingham check is drawn by the `gingham` runtime material (a vertex-colour check aliased at this density): the vertex colours carry a
  // plain pale shirt, the placket and the buttons
  const { white } = SHIRT_C;
  const color = (p) => {
    const [x, y, z] = p;
    let c = white.slice();
    // phase 11: a white / blue check in the vertex colours as well (16 mm, big enough to survive the drawing at room distance)
    const cx = frac((x + 0.004) / 0.016) < 0.5 ? 1 : 0, cy = frac(y / 0.016) < 0.5 ? 1 : 0;
    c = tint(c, SHIRT_C.blue, (cx + cy) * 0.33);
    if (z > 0.04 && y < 1.43) {
      const by2 = frac((y - 1.12) / 0.075);
      c = tint(c, [0.99, 0.99, 0.97], (1 - smoothstep(0.0028, 0.0042, Math.hypot(x, Math.min(by2, 1 - by2) * 0.075))) * 0.9);
    }
    return c;
  };
  const parts = [{
    name: "shirt", material: "gingham", shape, ...boundsFrom([[-0.15, 0.98, -0.12], [0.15, 1.56, 0.16]], 0.02), h: q.small.h * 1.05, tris: T(q, 6000, 2000),
    color: withAO(color, shape, { small: 0.01, large: 0.04, strength: 0.5, occluders: denim }), weights: bodyWeights(["hips", "spine", "chest", "neck"]), lockBorder: false
  }];
  const teeCore = intersect(torsoBody({ g: -0.0075, flare: 0, hemY: 1.2, shoulders: false }), ellipsoid(0, 1.47, 0.07, 0.07, 0.07, 0.1), 0.01);
  const teeShape = union(0.006, subtract(teeCore, capsule([0, 1.42, -0.01], [0, 1.75, -0.01], 0.0455, 0.0455), 0.006), torus([0, 1.485, -0.006], norm3([0, 0.94, 0.34]), 0.0445, 0.0092));
  parts.push({
    name: "tee", material: "soft", shape: teeShape, ...boundsFrom([[-0.1, 1.38, -0.08], [0.1, 1.56, 0.14]], 0.015), h: q.small.h, tris: T(q, 1200, 400), error: T(q, 0.02, 0.06),
    color: withAO((p) => mulc(SHIRT_C.tee, 0.82 + 0.18 * smoothstep(1.43, 1.49, p[1])), teeShape, { small: 0.01, large: 0.04, strength: 0.65, occluders: shape }), weights: bodyWeights(["chest", "neck", "spine"]), lockBorder: false
  });
  return { parts, shape };
}

// ---------------------------------------------------------------------------------------------
// ROLLED-BACK CUFFS: a pale cotton lining with a small dot print (the `lining` runtime material draws the dots: a vertex-colour print aliased at
// this density) under a narrow denim roll, and the forearm skin inside them.
// ---------------------------------------------------------------------------------------------
// phase 11: a beige lining with brown polka dots
export const CUFF_C = { cream: [0.86, 0.77, 0.61], dot: [0.4, 0.25, 0.15], fold: [0.2, 0.28, 0.45] };
export function cuffParts(q, skin) {
  const parts = [];
  const hiDetail = q.small.h < 0.0026;
  for (const [name, s, fore, hand, up] of [["cuffL", 1, "foreArm.L", "hand.L", "upperArm.L"], ["cuffR", -1, "foreArm.R", "hand.R", "upperArm.R"]]) {
    const { el, wr } = ARM(s);
    const dir = norm3(sub3(wr, el));
    const a = sub3(wr, scale3(dir, 0.1)), b = sub3(wr, scale3(dir, 0.016));
    const tube = capsule(sub3(a, scale3(dir, 0.03)), add3(b, scale3(dir, 0.03)), 0.059, 0.0655);
    const slab = intersect(plane(a, scale3(dir, -1)), plane(b, dir), 0.01);
    const hole = capsule(sub3(wr, scale3(dir, 0.3)), add3(wr, scale3(dir, 0.15)), 0.0318, 0.0318);
    let cuff = subtract(intersect(tube, slab, 0.009), hole, 0.004);
    const along = (p) => { const v = sub3(p, wr); return v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2]; };
    cuff = displace(cuff, (x, y, z) => {
      const al = along([x, y, z]);
      return -0.003 * Math.exp(-(((al + 0.09) / 0.006) ** 2)) + 0.0018 * Math.exp(-(((al + 0.02) / 0.005) ** 2)) + 0.0016 * (noise3(x * 40, y * 40, z * 40) - 0.5);
    });
    const color = (p) => {
      const al = along(p);
      let c = mulc(CUFF_C.cream, 0.97 + 0.05 * fbm(p[0], p[1], p[2], 45));
      // polka dots: a 12 mm lattice, 3 mm dots
      const L = 0.012, dd = Math.hypot(frac(p[0] / L) - 0.5, frac(p[1] / L + 0.5 * Math.floor(p[0] / L)) - 0.5, frac(p[2] / L) - 0.5) * L;
      c = tint(c, CUFF_C.dot, 1 - smoothstep(0.0028, 0.0036, dd));
      c = tint(c, CUFF_C.fold, 1 - smoothstep(-0.087, -0.079, al));   // the denim roll at the top of the cuff
      return mulc(c, 1 - 0.1 * (1 - smoothstep(-0.024, -0.01, al)));
    };
    parts.push({
      name, material: "lining", shape: cuff, ...boundsFrom([a, b, add3(a, [0.07, 0, 0.07]), sub3(b, [0.07, 0, 0.07]), add3(b, [0.07, 0.0, 0]), sub3(a, [0.07, 0, 0.07])], 0.02), h: hiDetail ? q.small.h * 0.85 : q.small.h, tris: T(q, 2000, 600), error: T(q, 0.08, 0.12),
      color: withAO(color, cuff, { small: 0.008, large: 0.03, strength: 0.5 }), weights: (p) => proximityWeights(p, [fore, hand, up], { power: 4, soft: 0.015 }), lockBorder: false
    });
    const fa = capsule(add3(el, scale3(sub3(wr, el), 0.55)), add3(wr, scale3(dir, -0.01)), 0.0335, 0.029);
    parts.push({
      name: name.replace("cuff", "forearm"), material: "skin", shape: fa, ...boundsFrom([add3(el, scale3(sub3(wr, el), 0.5)), add3(wr, scale3(dir, 0.02))], 0.04), h: q.hand.h * 0.9, tris: T(q, 700, 240),
      color: withAO(() => skin, fa, { strength: 0.3 }), weights: (p) => proximityWeights(p, [fore, hand], { power: 4, soft: 0.015 }), lockBorder: false
    });
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------
// HIGH-WAISTED STRAIGHT JEANS (garments.js) + a dark brown belt and a plain silver buckle
// ---------------------------------------------------------------------------------------------
// phase 11: light-wash, tapered to the ankle
export const JEANS_C = { base: [0.5, 0.62, 0.8], fade: [0.74, 0.82, 0.93], deep: [0.34, 0.45, 0.66], thread: [0.86, 0.66, 0.38] };
export function jeansPartsA(q, occluders) {
  return jeansParts(q, {
    colors: JEANS_C, waist: { a: 0.147, b: 0.108, top: 1.13, belt: 1.108 }, hem: 0.072, hole: 0.047, holeZ: 0.0, occluders,
    legs: { hip: 0.095, thigh: 0.088, knee: 0.06, calf: 0.056, ankle: 0.049 }, belt: { color: [0.2, 0.12, 0.07] }, buckle: [0.78, 0.76, 0.72], budget: [10000, 4000]
  });
}

// ---------------------------------------------------------------------------------------------
// WHITE LEATHER LOW-TOP SNEAKERS with a plain red side panel (a simple rounded band along both sides: no logo, no brand mark), a white
// cupsole with a grey groove, a padded collar, laces and a red heel tab. Rigid on the foot bones.
// ---------------------------------------------------------------------------------------------
export function sneakerParts(q) {
  const parts = [];
  for (const [name, s, bone] of [["shoeL", 1, "foot.L"], ["shoeR", -1, "foot.R"]]) {
    const x = s * 0.1;
    const planform = union(0.03, ellipsoid(x, 0.015, -0.016, 0.037, 0.06, 0.064), ellipsoid(x, 0.015, 0.078, 0.047, 0.06, 0.092));
    const sole = intersect(planform, { c: [x, 0.015, 0.04], r: 1, d: (px, py, pz) => Math.max(-py + 0.0005, py - 0.027 - 0.008 * smoothstep(0.09, 0.17, pz)) }, 0.008);
    const toe = ellipsoid(x, 0.046, 0.1, 0.038, 0.026, 0.056);
    const vamp = ellipsoid(x, 0.062, 0.05, 0.0395, 0.034, 0.078);
    const mid = ellipsoid(x, 0.066, 0.0, 0.039, 0.04, 0.06);
    const heel = ellipsoid(x, 0.064, -0.045, 0.0355, 0.044, 0.04);
    const collar = torus([x, 0.09, -0.022], norm3([0, 1, 0.25]), 0.035, 0.0095);
    const tongue = ellipsoidRot(x, 0.096, 0.03, 0.021, 0.04, 0.011, -0.75, 0, 0);
    let sh = union(0.014, toe, vamp, mid, heel, tongue);
    sh = subtract(sh, ellipsoidRot(x, 0.112, -0.018, 0.029, 0.03, 0.045, -0.25, 0, 0), 0.006);   // the foot opening
    sh = union(0.008, sh, collar);
    sh = intersect(sh, plane([0, 0.022, 0], [0, -1, 0]), 0.004);
    sh = union(0.008, sh, sole);
    const WHITE = [0.95, 0.95, 0.94], GREY = [0.6, 0.62, 0.66], RED = [0.72, 0.09, 0.08];
    const color = (p) => {
      const lx = (p[0] - x) * s, ax = Math.abs(p[0] - x);
      if (p[1] < 0.006) return [0.62, 0.6, 0.56];
      if (p[1] < 0.027) return tint([0.93, 0.92, 0.89], GREY, line1(Math.abs(p[1] - 0.016), 0.0011) * 0.9);
      let c = WHITE.slice();
      // laces on the instep
      if (p[1] > 0.062 && p[2] > -0.004 && p[2] < 0.075 && ax < 0.018) { const k = frac((p[2] + 0.004) / 0.015); c = tint(c, [0.86, 0.86, 0.84], (1 - smoothstep(0.12, 0.26, Math.abs(k - 0.5) * 2)) * 0.9); }
      // the plain red side panel: a rounded band from mid-foot to heel, on both sides (below the laces, above the sole)
      if (ax > 0.02) {
        const zc = 0.004, hz = 0.058, yc = 0.047, hy = 0.0125;
        const qz = Math.abs(p[2] - zc) - hz + 0.01, qy = Math.abs(p[1] - yc) - hy + 0.01;
        const d = Math.hypot(Math.max(qz, 0), Math.max(qy, 0)) + Math.min(Math.max(qz, qy), 0) - 0.01;
        c = tint(c, RED, 1 - smoothstep(-0.0006, 0.0008, d));
        c = tint(c, GREY, line1(Math.abs(d + 0.0022), 0.0006) * 0.4);   // stitching just inside the panel edge
      }
      // red heel tab, toe-cap seam, collar lining
      if (p[2] < -0.07 && p[1] > 0.04 && ax < 0.013) c = tint(c, RED, 0.9);
      c = tint(c, GREY, line1(Math.abs(p[2] - 0.086), 0.0011) * 0.5 * (p[1] > 0.03 ? 1 : 0));
      if (p[1] > 0.082) c = tint(c, [0.82, 0.82, 0.8], 0.5);
      return mulc(c, 0.975 + 0.03 * fbm(p[0], p[1], p[2], 30));
    };
    parts.push({
      name, material: "shoe", shape: sh, ...boundsFrom([[x - 0.065, 0.0, -0.1], [x + 0.065, 0.13, 0.2]], 0.01), h: q.shoe.h * 0.8, tris: T(q, 3000, 950), error: T(q, 0.01, 0.02),
      color: withAO(color, sh, { small: 0.008, large: 0.03, strength: 0.5 }), rigid: bone, lockBorder: false
    });
    // white sock just above the collar (under the jeans hem)
    const sock = capsule([x, 0.06, -0.012], [x, 0.13, -0.012], 0.034, 0.033);
    parts.push({ name: s > 0 ? "sockL" : "sockR", material: "cloth", shape: sock, ...boundsFrom([[x - 0.05, 0.04, -0.06], [x + 0.05, 0.15, 0.05]], 0.01), h: 0.003, tris: T(q, 300, 120), color: () => [0.9, 0.9, 0.88], rigid: bone, lockBorder: false });
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------
// METAL TRIM: jacket buttons (placket, pocket flaps, waistband) and two generic pins on the wearer's left chest (a round enamel badge and a
// small five-point star): no lettering, no logo.
// ---------------------------------------------------------------------------------------------
export function trimParts(q, denimShape) {
  const doms = [], colors = [];
  const COPPER = [0.72, 0.52, 0.34], SILVER = [0.8, 0.78, 0.72];
  for (const y of [1.42, 1.34, 1.26, 1.18, 1.1]) { doms.push(dome(denimShape, -(denimOpen(y) + 0.016), y, 0.0068, 0.0036)); colors.push(COPPER); }
  for (const s of [-1, 1]) {
    doms.push(dome(denimShape, CHEST_FLAP(s)[0], CHEST_FLAP(s)[1] - 0.006, 0.0058, 0.0034)); colors.push(COPPER);
    doms.push(dome(denimShape, LOW_FLAP(s)[0], LOW_FLAP(s)[1] - 0.006, 0.0058, 0.0034)); colors.push(COPPER);
    doms.push(dome(denimShape, s * 0.13, 1.025, 0.0055, 0.0032)); colors.push(COPPER);
  }
  // the round badge: a shallow disc; phase 11: a tiny guitar pin (a generic shape: two rounded body lobes, a neck, a head), lying on the surface
  const badge = dome(denimShape, 0.086, 1.392, 0.011, 0.0032, 0.2);
  doms.push(badge); colors.push("badge");
  const st = dome(denimShape, 0.122, 1.412, 0.0001, 0.0001);
  const guitarD = fromFn((x, y, z) => {
    const v = sub3([x, y, z], st.p);
    let u = v[0] * st.ax[0] + v[1] * st.ax[1] + v[2] * st.ax[2], w = v[0] * st.ay[0] + v[1] * st.ay[1] + v[2] * st.ay[2];
    const h = v[0] * st.n[0] + v[1] * st.n[1] + v[2] * st.n[2];
    // tilted 35 degrees
    const ca = Math.cos(0.6), sa = Math.sin(0.6);
    [u, w] = [u * ca - w * sa, u * sa + w * ca];
    const body = Math.min(Math.hypot(u, w + 0.004) - 0.0048, Math.hypot(u, w - 0.0012) - 0.0036);
    const neck = Math.max(Math.abs(u) - 0.0009, Math.abs(w - 0.0075) - 0.0055);
    const headD = Math.max(Math.abs(u) - 0.0016, Math.abs(w - 0.0142) - 0.0017);
    return smax(Math.min(body, neck, headD), Math.abs(h - 0.0011) - 0.0011, 0.0005);
  }, st.p, 0.02);
  doms.push({ shape: guitarD, p: st.p }); colors.push("guitar");
  // phase 11: a portable cassette player in the lower right pocket (its top out of the pocket, a generic shape: no brand), and a thin
  // headphone wire running up the jacket to the collar
  const pl = dome(denimShape, -0.104, 1.085, 0.0001, 0.0001);
  const player = fromFn((x, y, z) => {
    const v = sub3([x, y, z], pl.p);
    const u = v[0] * pl.ax[0] + v[1] * pl.ax[1] + v[2] * pl.ax[2], w = v[0] * pl.ay[0] + v[1] * pl.ay[1] + v[2] * pl.ay[2];
    const h = v[0] * pl.n[0] + v[1] * pl.n[1] + v[2] * pl.n[2];
    const qx = Math.abs(u) - 0.04, qy = Math.abs(w) - 0.054, qz = Math.abs(h - 0.009) - 0.012;   // phase 12: a little larger
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - 0.003;
  }, pl.p, 0.08);
  doms.push({ shape: player, p: pl.p, player: pl }); colors.push("player");
  const wirePts = [[-0.096, 1.142], [-0.088, 1.2], [-0.078, 1.28], [-0.07, 1.36], [-0.064, 1.43], [-0.058, 1.49]].map(([x, y]) => { const d = dome(denimShape, x, y, 0.0001, 0.0001); return add3(d.p, scale3(d.n, 0.0045)); });
  const wire = union(0.002, ...wirePts.slice(1).map((b, i) => capsule(wirePts[i], b, 0.0031, 0.0031)));   // phase 12: thicker, so it reads
  doms.push({ shape: wire, p: wirePts[2] }); colors.push([0.06, 0.06, 0.07]);
  const shape = union(0.0008, ...doms.map((d) => d.shape));
  const bounds = boundsFrom([...doms.map((d) => d.p), add3(pl.p, [0, -0.065, 0]), add3(pl.p, [0, 0.065, 0])], 0.05);
  const color = (p) => {
    let best = Infinity, ci = 0;
    doms.forEach((d, i) => { const v = d.shape.d(p[0], p[1], p[2]); if (v < best) { best = v; ci = i; } });
    if (colors[ci] === "guitar") {
      const v = sub3(p, st.p), w = v[0] * st.ay[0] + v[1] * st.ay[1] + v[2] * st.ay[2];
      return w > 0.006 ? [0.3, 0.2, 0.14] : [0.78, 0.2, 0.14];   // a red body, a brown neck
    }
    if (colors[ci] === "player") {
      const v = sub3(p, pl.p), u = v[0] * pl.ax[0] + v[1] * pl.ax[1] + v[2] * pl.ax[2], w = v[0] * pl.ay[0] + v[1] * pl.ay[1] + v[2] * pl.ay[2];
      const h = v[0] * pl.n[0] + v[1] * pl.n[1] + v[2] * pl.n[2];
      // phase 12: brighter, with a white edge highlight and a cream cassette label in the window, so it reads at shop distance
      if (h > 0.018 && Math.abs(u) < 0.029 && w > -0.014 && w < 0.032) return Math.abs(w - 0.009) < 0.0065 && Math.abs(u) < 0.022 ? [0.93, 0.88, 0.74] : [0.12, 0.12, 0.14];
      if (w > 0.05) return Math.abs(u) < 0.034 ? [0.86, 0.42, 0.18] : [0.3, 0.3, 0.32];               // the keys along the top
      if (h > 0.017 && (u > 0.034 || w < -0.048)) return [0.98, 0.98, 0.99];                           // a white highlight on the edge
      return [0.82, 0.83, 0.86];                                                                        // brushed metal body
    }
    if (colors[ci] !== "badge") return colors[ci];
    const r = Math.hypot(p[0] - badge.p[0], p[1] - badge.p[1]);
    return r < 0.0045 ? [0.9, 0.88, 0.82] : r < 0.0085 ? [0.12, 0.3, 0.62] : [0.74, 0.72, 0.68];   // white centre, blue enamel ring, metal rim
  };
  return [{
    name: "snaps", material: "metal", shape, ...bounds, h: T(q, 0.001, 0.0015), tris: T(q, 4200, 1300), error: 0.06,
    color: withAO(color, shape, { small: 0.003, large: 0.01, strength: 0.35 }), weights: bodyWeights(["chest", "spine", "hips"]), lockBorder: false
  }];
}
