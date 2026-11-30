// Parts of the boss (scripts/characters/defs/shopkeeper.js): short dense black curls, red leather jacket with black V-bands, quilted
// stand-up collar, pushed-up sleeves with forearm straps, slim red trousers, white socks, black loafers, small metal trims.
// Everything is an SDF sculpt in character space (metres, feet at y = 0, facing +z, the character's LEFT is +x), baked by bake.mjs.
// Shared helpers (sdf.js, parts.js, rig.js, util.js) are imported read-only; everything specific to this character lives here.
import {
  ellipsoid, ellipsoidAxes, ellipsoidRot, capsule, torus, roundBox, strand, union, subtract, fromFn,
  smoothstep, mix, clamp, noise3, len3, smin, smax
} from "./sdf.js";
import { hairShell, scalpPoint, withAO, boundsFrom, BODY_BONES, bodyWeights } from "./parts.js";
import { surfaceZ } from "./head.js";
import { proximityWeights } from "./rig.js";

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
const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
};
const tintC = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

// polyline with a radius per point: nearest-point distance (min over capsules). Cheap enough for ~20 points.
export function polyTube(pts, radii) {
  const n = pts.length - 1;
  let cx = 0, cy = 0, cz = 0;
  for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; }
  cx /= pts.length; cy /= pts.length; cz /= pts.length;
  let R = 0;
  for (const p of pts) R = Math.max(R, len3(p[0] - cx, p[1] - cy, p[2] - cz));
  const rmax = Math.max(...radii);
  return {
    c: [cx, cy, cz], r: R + rmax,
    d: (x, y, z) => {
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[i + 1];
        const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
        const l2 = abx * abx + aby * aby + abz * abz || 1e-9;
        const t = clamp(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / l2, 0, 1);
        const dx = x - a[0] - abx * t, dy = y - a[1] - aby * t, dz = z - a[2] - abz * t;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - (radii[i] + (radii[i + 1] - radii[i]) * t);
        if (d < best) best = d;
      }
      return best;
    }
  };
}

// Many small shapes with a uniform grid: only the shapes whose bounding sphere is near the query point are evaluated, and they are
// merged with a smooth minimum. Used for the hundreds of hair curls.
export function shapeCloud(shapes, { k = 0.003, cell = 0.03 } = {}) {
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const s of shapes) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], s.c[a] - s.r); mx[a] = Math.max(mx[a], s.c[a] + s.r); }
  const dim = [0, 1, 2].map((a) => Math.max(1, Math.ceil((mx[a] - mn[a]) / cell)));
  const grid = new Array(dim[0] * dim[1] * dim[2]);
  const idx = (i, j, l) => i + dim[0] * (j + dim[1] * l);
  const margin = k + 0.004;
  shapes.forEach((s, id) => {
    const lo = [0, 1, 2].map((a) => Math.max(0, Math.floor((s.c[a] - s.r - margin - mn[a]) / cell)));
    const hi = [0, 1, 2].map((a) => Math.min(dim[a] - 1, Math.floor((s.c[a] + s.r + margin - mn[a]) / cell)));
    for (let l = lo[2]; l <= hi[2]; l++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) {
      const gi = idx(i, j, l);
      (grid[gi] || (grid[gi] = [])).push(id);
    }
  });
  const cx = (mn[0] + mx[0]) / 2, cy = (mn[1] + mx[1]) / 2, cz = (mn[2] + mx[2]) / 2;
  const R = len3(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2;
  const nearest = (x, y, z) => { // id of the closest shape (for colours)
    const i = Math.floor((x - mn[0]) / cell), j = Math.floor((y - mn[1]) / cell), l = Math.floor((z - mn[2]) / cell);
    if (i < 0 || j < 0 || l < 0 || i >= dim[0] || j >= dim[1] || l >= dim[2]) return -1;
    const list = grid[idx(i, j, l)];
    if (!list) return -1;
    let best = Infinity, bi = -1;
    for (const id of list) { const d = shapes[id].d(x, y, z); if (d < best) { best = d; bi = id; } }
    return bi;
  };
  return {
    c: [cx, cy, cz], r: R + k, nearest,
    d: (x, y, z) => {
      const i = Math.floor((x - mn[0]) / cell), j = Math.floor((y - mn[1]) / cell), l = Math.floor((z - mn[2]) / cell);
      if (i < 0 || j < 0 || l < 0 || i >= dim[0] || j >= dim[1] || l >= dim[2]) return 1;
      const list = grid[idx(i, j, l)];
      if (!list) return 1;
      let cur = Infinity;
      for (let q = 0; q < list.length; q++) {
        const s = list[q];
        const sh = shapes[s];
        const lower = len3(x - sh.c[0], y - sh.c[1], z - sh.c[2]) - sh.r;
        if (cur < Infinity && lower > cur + k) continue;
        const v = sh.d(x, y, z);
        cur = cur === Infinity ? v : smin(cur, v, k);
      }
      return cur === Infinity ? 1 : cur;
    }
  };
}

// ---------------------------------------------------------------------------------------------
// HAIR: short dense black curls. A dense cap (the volume) + about 300 springy curls that crawl over it (crawlLock: evenly spread roots,
// flow away from the crown, helix around the path) + ten loose wavy curls on the forehead (their own finer part). HEAD-LOCAL coordinates.
// ---------------------------------------------------------------------------------------------
// a loose, wavy curl hanging from p (the fringe)
function looseCurl({ p, dir, len, amp, waves, r, droop, side = 1 }) {
  const a = v3.norm(dir);
  let u = v3.cross(a, [0, 0, 1]);
  if (v3.len(u) < 0.2) u = v3.cross(a, [1, 0, 0]);
  u = v3.norm(u);
  const w = v3.cross(a, u);
  const M = 18, pts = [], rad = [];
  for (let i = 0; i <= M; i++) {
    const t = i / M, ang = waves * 2 * Math.PI * t;
    const rho = amp * (0.3 + 0.7 * t);
    pts.push([
      p[0] + a[0] * len * t + u[0] * Math.cos(ang) * rho * side + w[0] * Math.sin(ang) * rho,
      p[1] + a[1] * len * t + u[1] * Math.cos(ang) * rho * side + w[1] * Math.sin(ang) * rho - droop * t * t,
      p[2] + a[2] * len * t + u[2] * Math.cos(ang) * rho * side + w[2] * Math.sin(ang) * rho
    ]);
    rad.push(r * (1 - 0.72 * Math.pow(t, 1.6)));
  }
  return polyTube(pts, rad);
}

// A lock that crawls over the hair surface: starts at `start`, walks along `dir0` (bending down with gravity and clinging to `surf` at height
// `hover`), then winds a helix of radius A (wavelength wl) around that path, so it reads as a springy curl lying on the scalp.
// Returns a polyTube (radius profile `r`, tapering to the tip).
function crawlLock(surf, start, dir0, { len, step = 0.0032, hover = 0.0036, grav = 0.3, A = 0.0042, wl = 0.017, phase = 0, r = 0.004, helix = 1, tipCurl = 0 }) {
  const N = Math.max(7, Math.round(len / step));
  const c = [], nn = [];
  let p = start.slice(), dir = v3.norm(dir0);
  for (let i = 0; i <= N; i++) {
    let g = gradOf(surf, p, 0.002);
    c.push(p.slice()); nn.push(g);
    // follow the surface: remove most of the normal component, add gravity, then step
    const dn = v3.dot(dir, g);
    dir = v3.norm(v3.add(v3.sub(dir, v3.mul(g, dn * 0.9)), v3.mul([0, -1, 0], grav * (0.4 + i / N) * 0.5)));
    p = v3.add(p, v3.mul(dir, step));
    const d = surf.d(p[0], p[1], p[2]);
    p = v3.sub(p, v3.mul(g, (d - hover) * 0.75));
  }
  const pts = [], rad = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = c[Math.max(0, i - 1)], b = c[Math.min(N, i + 1)];
    const T = v3.norm(v3.sub(b, a));
    const nrm = v3.norm(v3.sub(nn[i], v3.mul(T, v3.dot(nn[i], T))));
    const B = v3.cross(T, nrm);
    const ramp = smoothstep(0, 0.12, t) * (1 - 0.35 * t) * (1 + tipCurl * smoothstep(0.55, 1, t));
    const ph = phase + (c.length > 1 ? (i * step / wl) * Math.PI * 2 : 0);
    const off = A * ramp * helix;
    pts.push(v3.add(c[i], v3.add(v3.mul(nrm, Math.sin(ph) * off * 0.9), v3.mul(B, Math.cos(ph) * off))));
    rad.push(r * (t < 0.06 ? 0.75 + t * 4 : 1) * (1 - 0.45 * t * t));
  }
  return polyTube(pts, rad);
}

export function curlyHair(ctx, opt = {}) {
  const { q, HS, hc, local, head } = ctx;
  const HAIR = opt.color || [0.045, 0.038, 0.036];
  const sk = head.raw;
  const hi = q.hair.h < 0.0025;
  const g3 = (x, y, z, c, sx, sy, sz) => Math.exp(-(((x - c[0]) / sx) ** 2 + ((y - c[1]) / sy) ** 2 + ((z - c[2]) / sz) ** 2));
  // the hairline by azimuth around the skull (0 = straight ahead, 90 = above the ear, 180 = nape): high on the forehead, down to a short
  // sideburn at the temples, clear of the ear, then down to the nape. A soft wobble keeps the edge natural.
  const knots = [[0, 0.08], [30, 0.074], [50, 0.052], [63, 0.03], [73, 0.022], [81, 0.038], [100, 0.04], [113, 0.03], [128, 0.0], [150, -0.04], [180, -0.06]];
  const line = (x, z) => {
    const a = (Math.atan2(Math.abs(x), z + 0.012) * 180) / Math.PI;
    let i = 0;
    while (i < knots.length - 2 && a > knots[i + 1][0]) i++;
    const t = smoothstep(knots[i][0], knots[i + 1][0], a);
    return mix(knots[i][1], knots[i + 1][1], t) + 0.0014 * Math.sin(x * 210 + z * 40) + 0.0018 * Math.sin(x * 97 + 1.3);
  };
  // thickness fields (metres): volume on top and front-top, fuller sides above the ears, soft pad at the back of the head
  const extra = (x, y, z) =>
    0.028 * g3(x, y, z, [0, 0.108, 0.02], 0.068, 0.05, 0.08) +
    0.012 * g3(x, y, z, [0, 0.094, 0.064], 0.055, 0.032, 0.04) +
    0.017 * g3(x, y, z, [-0.074, 0.066, -0.005], 0.036, 0.055, 0.075) + 0.017 * g3(x, y, z, [0.074, 0.066, -0.005], 0.036, 0.055, 0.075) +
    0.006 * g3(x, y, z, [0, 0.05, -0.085], 0.07, 0.06, 0.04);
  const cap = hairShell(sk, line, { thick: 0.0105, thin: 0.0032, feather: 0.034, extra });
  const surf = cap.solid;
  const rand = rng(opt.seed ?? 11);
  const C = [0, 0.032, -0.012];     // rays are cast from here
  const crown = [0.004, 0.118, -0.03]; // the whorl: hair flows away from it

  // scale of everything per level of detail: lo cannot carry the fine curls, so it gets fewer, chunkier ones
  const S = hi ? 1 : 1.55;
  const r0 = hi ? 0.0040 : 0.0062;
  const locks = [];
  const roots = [];
  const minD = (hi ? 0.0112 : 0.0165) * (opt.spacing ?? 1);
  const tryLock = (az, el, o = {}) => {
    const { p, n } = scalpPoint(surf, az, el, C);
    const hl = line(p[0], p[2]);
    if (p[1] < hl + (o.margin ?? 0.0)) return false;
    for (const q2 of roots) { const dx = p[0] - q2[0], dy = p[1] - q2[1], dz = p[2] - q2[2]; if (dx * dx + dy * dy + dz * dz < minD * minD * (o.dens ?? 1)) return false; }
    roots.push(p);
    // growth direction: away from the crown, along the surface, with some randomness
    let away = v3.sub(p, crown);
    away = v3.norm(v3.sub(away, v3.mul(n, v3.dot(away, n))));
    const side = v3.cross(n, away);
    const ang = (rand() - 0.5) * 2 * (o.spread ?? 0.9);
    let dir = v3.add(v3.mul(away, Math.cos(ang)), v3.mul(side, Math.sin(ang)));
    dir = v3.add(dir, v3.mul(n, (o.lift ?? 0.25) * (0.5 + rand())));
    const k = 0.85 + 0.35 * rand();
    locks.push(crawlLock(surf, v3.sub(p, v3.mul(n, 0.0035)), dir, {
      len: (o.len ?? 0.036) * (0.8 + 0.5 * rand()) * (hi ? 1 : 1.2), grav: o.grav ?? 0.3, hover: 0.0034 * S * (0.9 + 0.3 * rand()),
      A: (0.0042 * S) * k * (rand() < 0.28 ? 0.45 : 1), wl: (0.0165 * S) * (0.85 + 0.35 * rand()), phase: rand() * 6.28, r: r0 * (0.9 + 0.25 * rand()), tipCurl: rand() < 0.4 ? 0.5 : 0
    }));
    return true;
  };
  // 1) the mass: roots spread evenly over the scalp (Poisson-style rejection), coverage first
  const target = Math.round((opt.count ?? 330) / (S * S));
  for (let i = 0; i < target * 14 && locks.length < target; i++) {
    const az = (rand() * 2 - 1) * 180;
    const el = (Math.asin(clamp(-0.45 + rand() * 1.45, -1, 1)) * 180) / Math.PI;
    tryLock(az, el, { margin: 0.006 * rand() });
  }
  // 2) lower edge (temples, behind the ears, nape): short locks hanging along the hairline so the cap never shows an edge
  for (let i = 0, got = 0; i < 4000 && got < Math.round(110 / S); i++) {
    const az = (rand() * 2 - 1) * 180, el = -50 + rand() * 62;
    if (Math.abs(az) < 60) continue; // the front hairline has its own fringe below
    const { p } = scalpPoint(surf, az, el, C);
    if (p[1] > line(p[0], p[2]) + 0.014 || p[1] < line(p[0], p[2]) - 0.001) continue;
    if (tryLock(az, el, { len: 0.026, grav: 0.8, lift: 0.1, dens: 0.55, spread: 0.6 })) got++;
  }
  // 3) front hairline: a row of curls leaning forward / down over the forehead edge
  for (let i = 0, got = 0; i < 4000 && got < Math.round(30 / S); i++) {
    const az = (rand() * 2 - 1) * 70, el = 5 + rand() * 60;
    const { p } = scalpPoint(surf, az, el, C);
    if (p[1] > line(p[0], p[2]) + 0.022 || p[1] < line(p[0], p[2]) - 0.001) continue;
    if (tryLock(az, el, { len: 0.021, grav: 0.5, lift: 0.5, dens: 0.5, spread: 0.5 })) got++;
  }
  // 4) silhouette breakers: a few curls sticking out on the top and sides
  for (let i = 0, got = 0; i < 2500 && got < Math.round(80 / S); i++) {
    const az = (rand() * 2 - 1) * 180, el = 8 + rand() * 78;
    const { p } = scalpPoint(surf, az, el, C);
    if (p[1] < line(p[0], p[2]) + 0.025) continue;
    if (tryLock(az, el, { len: 0.046, lift: 1.1, grav: 0.1, dens: 0.3, spread: 1.4 })) got++;
  }
  const cloud = shapeCloud(locks, { k: hi ? 0.0034 : 0.005, cell: 0.03 });
  const hairLocal = fromFn((x, y, z) => {
    const a = cap.d(x, y, z);
    if (a > 0.04) return a;
    return smin(a, cloud.d(x, y, z), 0.005);
  }, cap.c, cap.r + 0.06);
  const hairWorld = ctx.place(hairLocal);
  const bounds = { min: [-0.135 * HS + hc[0], -0.092 * HS + hc[1], -0.165 * HS + hc[2]], max: [0.135 * HS + hc[0], 0.19 * HS + hc[1], 0.14 * HS + hc[2]] };
  const parts = [{
    name: "hair", material: "hair", shape: hairWorld, ...bounds, h: q.hair.h, tris: q.hair.tris, lipschitz: 1.5, error: hi ? 0.0045 : 0.014,
    color: withAO((p) => {
      const lp = local(p);
      const id = cloud.nearest(lp[0], lp[1], lp[2]);
      const kk = id < 0 ? 1 : 0.8 + 0.4 * ((id * 2654435761 >>> 0) % 1000) / 1000;
      const top = smoothstep(0.02, 0.1, lp[1]) * 0.3;
      return [HAIR[0] * kk * (1 + top * 0.5), HAIR[1] * kk * (1 + top * 0.3), HAIR[2] * kk * (1 + top * 0.2)];
    }, hairWorld, { small: 0.005, large: 0.022, strength: 0.7 }),
    rigid: "head", lockBorder: true
  }];
  // 5) loose curls falling on the forehead and the temples: thin wavy locks, their own part (finer voxel)
  const fr = [];
  const rF = hi ? 0.0036 : 0.0042;
  const fringe = [
    [-0.046, 0.082, 0.8, 0.04], [-0.032, 0.085, 0.3, 0.046], [-0.017, 0.086, -0.1, 0.038], [-0.004, 0.087, 0.2, 0.048], [0.009, 0.087, -0.3, 0.04],
    [0.024, 0.086, 0.1, 0.045], [0.04, 0.083, -0.4, 0.038], [0.052, 0.075, -0.8, 0.032]
  ];
  fringe.forEach(([x, y, bend, L], i) => {
    const z = hairFrontZ(sk, x, y);
    fr.push(looseCurl({
      p: [x, y + 0.002, z - 0.003], dir: [bend * 0.016 + (rand() - 0.5) * 0.01, -0.03 - 0.008 * rand(), 0.011 + 0.006 * rand()], len: L * (0.9 + 0.3 * rand()),
      amp: 0.0055 + 0.002 * rand(), waves: 2.0 + rand() * 1.2, r: rF * (0.92 + 0.2 * rand()), droop: 0.0035, side: i % 2 ? 1 : -1
    }));
  });
  const fringeShape = shapeCloud(fr, { k: 0.002, cell: 0.03 });
  const fringeLocal = fromFn((x, y, z) => fringeShape.d(x, y, z), fringeShape.c, fringeShape.r + 0.01);
  const fringeWorld = ctx.place(fringeLocal);
  const fb = boundsFrom([[-0.08 * HS + hc[0], 0.02 * HS + hc[1], 0.05 * HS + hc[2]], [0.08 * HS + hc[0], 0.105 * HS + hc[1], 0.13 * HS + hc[2]]], 0.006);
  parts.push({
    name: "hairFringe", material: "hair", shape: fringeWorld, ...fb, h: hi ? 0.0012 : 0.0018, tris: hi ? 4200 : 1400, lipschitz: 1.5, error: hi ? 0.006 : 0.014,
    color: withAO(() => [HAIR[0] * 1.1, HAIR[1] * 1.1, HAIR[2] * 1.1], fringeWorld, { small: 0.004, large: 0.012, strength: 0.4 }), rigid: "head", lockBorder: true
  });
  return parts;
}

// z of the hair surface in front of the forehead at (x, y) (head-local): just in front of the skull
function hairFrontZ(sk, x, y) {
  let z = 0.14;
  while (z > 0.0 && sk.d(x, y, z) > 0) z -= 0.002;
  return z;
}

// ---------------------------------------------------------------------------------------------
// BODY GEOMETRY (character space)
// ---------------------------------------------------------------------------------------------
// hi / lo budget picker (the character builder gives hi bodies a 5.5 mm voxel, lo bodies 8 mm)
const isHi = (q) => q.body.h < 0.007;
export const armOf = (s) => ({ sh: [s * 0.185, 1.425, 0], el: [s * 0.24, 1.145, 0], wr: [s * 0.285, 0.89, 0.02] });
const gradOf = (sdf, p, e = 0.0015) => {
  const g = [sdf.d(p[0] + e, p[1], p[2]) - sdf.d(p[0] - e, p[1], p[2]), sdf.d(p[0], p[1] + e, p[2]) - sdf.d(p[0], p[1] - e, p[2]), sdf.d(p[0], p[1], p[2] + e) - sdf.d(p[0], p[1], p[2] - e)];
  return v3.norm(g);
};
// Newton-project a point onto the zero level set of an SDF
export function snapToSurface(sdf, p, iters = 7) {
  let q = p.slice();
  for (let i = 0; i < iters; i++) {
    const d = sdf.d(q[0], q[1], q[2]);
    const g = gradOf(sdf, q);
    q = [q[0] - g[0] * d, q[1] - g[1] * d, q[2] - g[2] * d];
  }
  return q;
}
// Catmull-Rom through control points, `per` samples per span
function spline3(pts, per = 8) {
  const out = [];
  const P = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const q = [0, 1, 2].map((a) => 0.5 * ((2 * P(i)[a]) + (-P(i - 1)[a] + P(i + 1)[a]) * t + (2 * P(i - 1)[a] - 5 * P(i)[a] + 4 * P(i + 1)[a] - P(i + 2)[a]) * t * t + (-P(i - 1)[a] + 3 * P(i)[a] - 3 * P(i + 1)[a] + P(i + 2)[a]) * t * t * t));
      out.push(q);
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}
// A band lying on a surface: control points [x, y, z, width] (z is only a starting guess), snapped on `surf`. Returns f(x, y, z) -> signed
// "inside" distance in metres (positive inside the band; the band half-width varies along the path).
export function surfaceBand(surf, ctrl, per = 7) {
  const dense = spline3(ctrl.map((c) => [c[0], c[1], c[2], c[3]].slice(0, 4)).map((c) => c), per);
  // spline3 works on 3 axes: interpolate the width separately
  const w = spline3(ctrl.map((c) => [c[3], 0, 0]), per).map((c) => c[0]);
  const pts = dense.map((c) => snapToSurface(surf, [c[0], c[1], c[2]]));
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const ab = v3.sub(b, a);
    segs.push({ a, ab, l2: v3.dot(ab, ab) || 1e-9, w0: w[i], w1: w[i + 1] });
  }
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  const wmax = Math.max(...w);
  for (const p of pts) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a] - wmax - 0.01); mx[a] = Math.max(mx[a], p[a] + wmax + 0.01); }
  return (x, y, z) => {
    if (x < mn[0] || x > mx[0] || y < mn[1] || y > mx[1] || z < mn[2] || z > mx[2]) return -1;
    let best = -1;
    for (let i = 0; i < segs.length; i++) {
      const sg = segs[i];
      const t = clamp(((x - sg.a[0]) * sg.ab[0] + (y - sg.a[1]) * sg.ab[1] + (z - sg.a[2]) * sg.ab[2]) / sg.l2, 0, 1);
      const dx = x - sg.a[0] - sg.ab[0] * t, dy = y - sg.a[1] - sg.ab[1] * t, dz = z - sg.a[2] - sg.ab[2] * t;
      const v = sg.w0 + (sg.w1 - sg.w0) * t - Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (v > best) best = v;
    }
    return best;
  };
}

// elliptic loft (hem -> chest) used for the jacket body: knots [y, a (half width), b (half depth), zc]
function loft(knots, k = 0.004) {
  const ys = knots.map((q) => q[0]);
  const at = (y) => {
    if (y <= ys[0]) return knots[0];
    if (y >= ys[ys.length - 1]) return knots[knots.length - 1];
    let i = 0;
    while (y > ys[i + 1]) i++;
    const t = smoothstep(ys[i], ys[i + 1], y);
    const A = knots[i], B = knots[i + 1];
    return [y, mix(A[1], B[1], t), mix(A[2], B[2], t), mix(A[3], B[3], t)];
  };
  const y0 = ys[0], y1 = ys[ys.length - 1];
  return fromFn((x, y, z) => {
    const kn = at(y);
    const px = x / kn[1], pz = (z - kn[3]) / kn[2];
    const rho = Math.sqrt(px * px + pz * pz);
    const dr = (rho - 1) * Math.min(kn[1], kn[2]) * 0.92;
    return smax(dr, smax(y0 - y, y - y1, k), k);
  }, [0, (y0 + y1) / 2, 0], 0.5);
}

// distance along / around an arm axis a -> b : { t (0..1 along), r (radial distance), ang }
function axisFrame(a, b) {
  const ab = v3.sub(b, a), l = v3.len(ab), u = v3.mul(ab, 1 / l);
  let e1 = v3.cross(u, [0, 0, 1]);
  if (v3.len(e1) < 0.2) e1 = v3.cross(u, [1, 0, 0]);
  e1 = v3.norm(e1);
  const e2 = v3.cross(u, e1);
  return (x, y, z) => {
    const d = [x - a[0], y - a[1], z - a[2]];
    const s = v3.dot(d, u);
    const p1 = v3.dot(d, e1), p2 = v3.dot(d, e2);
    return { s, t: s / l, r: Math.hypot(p1, p2), ang: Math.atan2(p2, p1), len: l };
  };
}

// ---------------------------------------------------------------------------------------------
// LEATHER FOLDS: soft, glossy, large-scale undulations + a few pinch creases. Returns metres (+ = outwards).
// ---------------------------------------------------------------------------------------------
// Smooth drape wrinkles: domain-warped directional waves in patches (soft pinched valleys, wide glossy ridges) + big lumps. No ridged noise:
// sharp ridge lines turned into stair-steps at the voxel scale.
let FOLD_FINE = 1; // set per level of detail by jacketParts (the lo voxel cannot carry the fine crinkles)
function leatherFolds(x, y, z, amp = 1) {
  const w1 = noise3(x * 5 + 2, y * 5, z * 5 + 7) - 0.5;
  const w2 = noise3(x * 5 + 9, y * 5 + 3, z * 5) - 0.5;
  const lump = noise3(x * 6.5 + 3.1, y * 5.0, z * 6.5 + 1.7) - 0.5;
  const e1 = 0.15 + 0.85 * smoothstep(0.3, 0.7, noise3(x * 4 + 1, y * 4, z * 4 + 5));
  const e2 = 0.15 + 0.85 * smoothstep(0.3, 0.7, noise3(x * 4 + 6, y * 4 + 2, z * 4));
  const s1 = Math.sin((x * 0.35 - y * 0.9 + z * 0.2) * 66 + w1 * 8);
  const s2 = Math.sin((-x * 0.6 - y * 0.7 + z * 0.3) * 50 + w2 * 8 + 1.7);
  const sH = Math.sin(y * 108 + w1 * 10 + x * 12);
  const waist = smoothstep(1.2, 1.1, y);
  const sharp = (v) => Math.pow(0.5 + 0.5 * v, 1.8) - 0.33;
  // second octave: crinkles about 16 mm apart, in patches, anisotropic (they run across the chest and above the belt, diagonally from the
  // armholes), about 2.5 mm deep
  let fine = 0;
  if (FOLD_FINE > 0) {
    // meandering creases: the direction rotates slowly over the surface and the phase is strongly warped, so they never read as ribbing
    const pe = smoothstep(0.42, 0.74, noise3(x * 6 + 11, y * 6 + 2, z * 6 + 3));
    const pe2 = smoothstep(0.44, 0.76, noise3(x * 5.5 + 4, y * 5.5 + 8, z * 5.5 + 13));
    const w3 = noise3(x * 8 + 5, y * 8 + 1, z * 8) - 0.5;
    const w4 = noise3(x * 13 + 2, y * 13 + 9, z * 13 + 6) - 0.5;
    const a1 = 6.28 * noise3(x * 2.6 + 7, y * 2.6, z * 2.6 + 1), a2 = 6.28 * noise3(x * 2.4 + 3, y * 2.4 + 5, z * 2.4);
    const c1 = Math.sin((x * Math.cos(a1) * 0.8 + y * Math.sin(a1) + z * 0.25 * Math.cos(a1 * 2)) * 300 + w3 * 9 + w4 * 4);
    const c2 = Math.sin((x * Math.cos(a2) + y * Math.sin(a2) * 0.7 + z * 0.2) * 260 + w3 * 8 + w4 * 5 + 2.1);
    const belt = smoothstep(1.2, 1.04, y) * smoothstep(0.96, 1.0, y);
    // the sleeves have their own bunching: keep the crinkles to the torso (fading out over the shoulder / upper arm)
    const torso = 1 - smoothstep(0.1, 0.17, Math.abs(x));
    fine = FOLD_FINE * 0.0024 * torso * (pe * (0.7 + 0.6 * belt) * sharp(c1) + pe2 * 0.8 * sharp(c2));
  }
  return amp * (0.0104 * lump + 0.0046 * e1 * sharp(s1) + 0.0034 * e2 * sharp(s2) + 0.0038 * waist * sharp(sH) + fine);
}

// ---------------------------------------------------------------------------------------------
// COLOURS
// ---------------------------------------------------------------------------------------------
export const RED = [0.64, 0.04, 0.05];
export const RED_RIM = [0.68, 0.075, 0.045];
export const BLACK_LEATHER = [0.05, 0.05, 0.056];
const SILVER = [0.62, 0.63, 0.66];
const GUNMETAL = [0.2, 0.2, 0.22];
const WHITE_SOCK = [0.86, 0.86, 0.84];

// ---------------------------------------------------------------------------------------------
// RED LEATHER JACKET: body + sleeves (pushed up, bunched), black V-bands, shoulder / outer-sleeve bands, placket, snap flap pocket,
// slanted zip pocket, quilted stand-up collar, ribbed waistband, belt, forearm straps, metal trims.
// Returns a list of part specs (character space).
// ---------------------------------------------------------------------------------------------
const STRAP_S = 0.097; // forearm strap position along the sleeve (from the elbow)
export function jacketParts(q, { skin }) {
  const parts = [];
  const CUFF_T = 0.5; // the sleeve ends half way down the forearm
  const sleeves = [1, -1].map((s) => {
    const { sh, el, wr } = armOf(s);
    const cuff = v3.lerp(el, wr, CUFF_T);
    const u = v3.norm(v3.sub(wr, el));
    const frame = axisFrame(el, wr);
    const sC = v3.len(v3.sub(cuff, el));
    // bunched, compressed sleeve below the elbow: ring folds with an irregular phase
    const bunch = (x, y, z) => {
      const f = frame(x, y, z);
      if (f.s < -0.02 || f.s > sC + 0.03) return 0;
      const env = smoothstep(0.004, 0.034, f.s) * (1 - 0.5 * smoothstep(sC - 0.02, sC, f.s)) * (1 - 0.8 * smoothstep(0.024, 0.012, Math.abs(f.s - STRAP_S)));
      const warp = noise3(x * 24, y * 24, z * 24) - 0.5;
      const lump = noise3(x * 11 + 3 * s, y * 11, z * 11) - 0.5;
      const amp = 0.5 + 1.0 * noise3(f.ang * 1.3 + 4 * s, f.s * 20, 3.3);
      const sh = f.s + 0.011 * Math.cos(f.ang + 0.8 * s) + 0.012 * lump; // tilted, irregular rings
      const r1 = Math.pow(Math.abs(Math.sin((sh / 0.0265) * Math.PI + 3.0 * warp)), 0.7);
      const r2 = Math.pow(Math.abs(Math.sin((sh / 0.0132) * Math.PI + 0.8 + 2.0 * warp)), 0.8);
      return env * (amp * (0.0044 * r1 - 0.0027) + 0.0016 * (r2 - 0.62) + 0.0034 * lump);
    };
    const upper = capsule(sh, el, 0.0405, 0.0392);
    const delt = ellipsoid(sh[0] + s * 0.004, sh[1] - 0.002, sh[2], 0.0415, 0.043, 0.041);
    const elbow = ellipsoid(el[0] + s * 0.004, el[1] - 0.004, el[2] - 0.012, 0.0432, 0.049, 0.0425);
    const lowerRaw = capsule(el, v3.add(cuff, v3.mul(u, 0.03)), 0.0432, 0.0495);
    const lower = { c: lowerRaw.c, r: lowerRaw.r + 0.01, d: (x, y, z) => lowerRaw.d(x, y, z) - bunch(x, y, z) };
    let sl = union(0.026, upper, delt, elbow, lower);
    const slFull = sl; // flat end at the cuff (the rolled rim is added below)
    sl = { c: slFull.c, r: slFull.r, d: (x, y, z) => smax(slFull.d(x, y, z), (x - cuff[0]) * u[0] + (y - cuff[1]) * u[1] + (z - cuff[2]) * u[2], 0.002) };
    const rim = torus(v3.add(cuff, v3.mul(u, 0.0015)), u, 0.0462, 0.0064);
    sl = union(0.006, sl, rim);
    const hole = capsule(v3.sub(cuff, v3.mul(u, 0.04)), v3.add(cuff, v3.mul(u, 0.12)), 0.0338, 0.0338);
    sl = subtract(sl, hole, 0.003);
    return { s, sh, el, wr, cuff, u, shape: sl, sC, frame };
  });

  // torso
  const body = loft([
    [0.985, 0.1395, 0.0925, 0.0], [1.04, 0.145, 0.096, 0.0], [1.12, 0.143, 0.095, 0.0], [1.21, 0.144, 0.097, 0.002],
    [1.30, 0.143, 0.1, 0.004], [1.38, 0.152, 0.097, 0.002], [1.43, 0.15, 0.09, -0.002]
  ], 0.008);
  const upperChest = ellipsoid(0, 1.402, 0.0, 0.146, 0.07, 0.09);
  const trap = ellipsoid(0, 1.468, -0.018, 0.078, 0.036, 0.066);
  const shoulders = [-1, 1].map((s) => capsule([s * 0.05, 1.456, -0.012], [s * 0.19, 1.418, 0], 0.041, 0.0475));
  // the body without the arms: what the torso bones own (used by jacketWeights)
  const torsoCore = union(0.04, body, upperChest, trap, ...[-1, 1].map((s) => capsule([s * 0.05, 1.456, -0.012], [s * 0.115, 1.44, -0.006], 0.041, 0.043)));
  // the torso masses blend softly; the sleeves join with a tight blend so no web forms between the arm and the body (the arms hang 5 cm away)
  let base = union(0.022, union(0.06, body, upperChest, trap, ...shoulders), ...sleeves.map((sl) => sl.shape));
  base = subtract(base, capsule([0, 1.4, -0.012], [0, 1.72, -0.012], 0.05, 0.05), 0.01);
  const baseJ = { c: base.c, r: base.r, d: base.d };

  // black bands, laid on the base surface
  const bandCtrl = (s) => [
    // V-band: shoulder -> apex low centre (wide at the shoulder, narrow at the apex)
    [[s * 0.152, 1.452, 0.01, 0.031], [s * 0.132, 1.41, 0.07, 0.0275], [s * 0.1, 1.325, 0.1, 0.021], [s * 0.066, 1.215, 0.105, 0.0175], [s * 0.034, 1.118, 0.098, 0.014], [s * 0.01, 1.062, 0.095, 0.0115]],
    // shoulder band: neck base -> outer shoulder, then down the outer sleeve to the cuff
    [[s * 0.07, 1.492, -0.012, 0.0135], [s * 0.12, 1.485, -0.01, 0.0135], [s * 0.17, 1.468, -0.008, 0.0135], [s * 0.226, 1.41, -0.006, 0.0135], [s * 0.246, 1.30, -0.004, 0.0135], [s * 0.262, 1.19, -0.004, 0.0135], [s * 0.275, 1.1, -0.006, 0.0135], [s * 0.285, 1.04, -0.008, 0.0135]]
  ];
  const bands = [1, -1].flatMap((s) => bandCtrl(s)).map((c) => surfaceBand(baseJ, c));
  const bandVal = (x, y, z) => {
    let b = -1;
    for (let i = 0; i < bands.length; i++) { const v = bands[i](x, y, z); if (v > b) b = v; }
    return b;
  };
  FOLD_FINE = isHi(q) ? 1 : 0.55;
  const upperFrames = [1, -1].map((s) => axisFrame(armOf(s).sh, armOf(s).el));
  const gate = (z, z0 = 0.02) => smoothstep(z0, z0 + 0.025, z);
  // emboss field (metres, + = outwards): bands, placket, snap flap pocket, zip pocket + creases
  const decor = (x, y, z) => {
    let e = 0;
    const bv = bandVal(x, y, z);
    if (bv > -0.003) e += 0.0036 * smoothstep(-0.0006, 0.0022, bv);
    const ax = Math.abs(x);
    // placket (front centre) with stitch grooves and the centre slit
    if (ax < 0.03 && z > 0.02 && y > 1.03 && y < 1.472) {
      const g = gate(z) * smoothstep(1.03, 1.06, y) * smoothstep(1.472, 1.45, y);
      e += g * (0.0022 * smoothstep(0.0195, 0.0165, ax) - 0.0011 * Math.exp(-(((ax - 0.0215) / 0.0014) ** 2)) - 0.0016 * Math.exp(-((x / 0.0011) ** 2)));
    }
    // snap flap pocket (wearer's right chest)
    if (x < -0.04 && x > -0.14 && y > 1.19 && y < 1.3 && z > 0.02) {
      const cx = -0.09, cy = 1.247, hw = 0.032, hh = 0.034, r = 0.012;
      const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r;
      const d2 = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      e += gate(z) * (0.0032 * smoothstep(0.0008, -0.0016, d2) - 0.0011 * Math.exp(-(((d2 + 0.0042) / 0.0011) ** 2)) - 0.0012 * Math.exp(-((d2 / 0.0011) ** 2)));
    }
    // slanted zip pocket (wearer's left, lower front)
    if (x > 0.05 && x < 0.15 && y > 1.0 && y < 1.16 && z > 0.02) {
      const A = [0.07, 1.137], B = [0.119, 1.041];
      const abx = B[0] - A[0], aby = B[1] - A[1], l2 = abx * abx + aby * aby;
      const t = clamp(((x - A[0]) * abx + (y - A[1]) * aby) / l2, 0, 1);
      const dd = Math.hypot(x - A[0] - abx * t, y - A[1] - aby * t);
      e += gate(z) * (-0.0024 * Math.exp(-((dd / 0.0028) ** 2)) + 0.0019 * Math.exp(-(((dd - 0.0095) / 0.0048) ** 2)));
    }
    // back yoke seam (a stitched horizontal seam across the shoulder blades) and the set-in sleeve seams around the arm holes
    if (z < -0.02 && ax < 0.17 && y > 1.3 && y < 1.44) {
      const yS = 1.376 - 0.03 * (ax / 0.15) ** 2;
      const g = smoothstep(-0.02, -0.05, z);
      e -= g * (0.0016 * Math.exp(-(((y - yS) / 0.0016) ** 2)) + 0.0006 * Math.exp(-(((y - yS + 0.0085) / 0.0013) ** 2)));
    }
    for (let i = 0; i < 2; i++) {
      const f = upperFrames[i](x, y, z);
      if (f.r < 0.075 && f.r > 0.03 && Math.abs(f.s + 0.016) < 0.006) {
        e -= 0.0014 * Math.exp(-(((f.s + 0.016) / 0.0017) ** 2)) * smoothstep(0.075, 0.06, f.r) * smoothstep(0.03, 0.04, f.r);
      }
    }
    return e;
  };
  const folds = (x, y, z) => {
    const nearPlacket = 1 - 0.5 * smoothstep(0.04, 0.0, Math.abs(x)) * (z > 0 ? 1 : 0);
    const sleeveCalm = 1;
    return leatherFolds(x, y, z, 1.0) * nearPlacket * sleeveCalm;
  };
  const jacketShape = fromFn((x, y, z) => {
    const d = baseJ.d(x, y, z);
    if (d > 0.03 || d < -0.03) return d;
    return d - decor(x, y, z) - folds(x, y, z);
  }, base.c, base.r + 0.04);

  const colorJ = (p) => {
    const bv = bandVal(p[0], p[1], p[2]);
    const g = (noise3(p[0] * 3 + 2, p[1] * 3, p[2] * 3) - 0.5) * 0.06;
    let c = [RED[0] + g, RED[1] + g * 0.2, RED[2] + g * 0.2];
    const f = leatherFolds(p[0], p[1], p[2], 1.0);
    c = shade(c, 1 + clamp(f * 38, -0.28, 0.14));
    // rim at the cuffs
    for (const sl of sleeves) {
      const dd = Math.hypot(p[0] - sl.cuff[0], p[1] - sl.cuff[1], p[2] - sl.cuff[2]);
      c = tintC(c, RED_RIM, 1 - smoothstep(0.052, 0.07, dd));
    }
    if (bv > -0.001) c = tintC(c, BLACK_LEATHER, smoothstep(-0.0008, 0.0006, bv));
    return c;
  };
  parts.push({
    name: "jacket", material: "leather", shape: jacketShape, ...boundsFrom([[-0.36, 0.95, -0.17], [0.36, 1.64, 0.17]], 0.02),
    h: q.body.h * 0.66, tris: isHi(q) ? 26500 : 7600, lipschitz: 2.0, error: 0.02,
    color: withAO(colorJ, jacketShape, { small: 0.012, large: 0.06, strength: 0.38 }),
    weights: jacketWeights(sleeves, torsoCore), lockBorder: true
  });
  return { parts, jacketShape, baseJ, sleeves, bandVal };
}

// Skin weights of the jacket (and everything that lives in its shape, V-bands included). Plain proximity skinning pulled the torso side
// into the raised arm (a torn cape under the armpit in the greeting wave), so the weights are decided by WHICH volume a vertex belongs to:
// the sleeve tube follows the arm bones, the torso follows hips / spine / chest, and the two only blend inside a narrow band (about 2 cm)
// at the armpit. `sleeves[i].shape` is the sleeve SDF, `torsoCore` the SDF of the body without the arms.
const armWeights = (p) => proximityWeights(p, ["upperArm.L", "foreArm.L", "upperArm.R", "foreArm.R"], { power: 4, soft: 0.02 });
const TORSO_BONES = ["hips", "spine", "chest", "neck"];
function jacketWeights(sleeves, torsoCore, { lo = -0.006, hi = 0.012 } = {}) {
  const arms = [["upperArm.L", "foreArm.L"], ["upperArm.R", "foreArm.R"]];
  return (p) => {
    const i = p[0] >= 0 ? 0 : 1;
    const dA = sleeves[i].shape.d(p[0], p[1], p[2]);
    const dT = torsoCore.d(p[0], p[1], p[2]);
    const k = smoothstep(lo, hi, dT - dA); // 0 = torso, 1 = arm
    const acc = new Map();
    if (k < 0.999) {
      const w = proximityWeights(p, TORSO_BONES, { power: 4, soft: 0.02 });
      w.index.forEach((bi, j) => { if (w.weight[j] > 0) acc.set(bi, (acc.get(bi) || 0) + w.weight[j] * (1 - k)); });
    }
    if (k > 0.001) {
      const w = proximityWeights(p, arms[i], { power: 4, soft: 0.02 });
      w.index.forEach((bi, j) => { if (w.weight[j] > 0) acc.set(bi, (acc.get(bi) || 0) + w.weight[j] * k); });
    }
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((t, e) => t + e[1], 0) || 1;
    const index = [0, 0, 0, 0], weight = [0, 0, 0, 0];
    top.forEach((e, j) => { index[j] = e[0]; weight[j] = e[1] / sum; });
    return { index, weight };
  };
}

// ---------------------------------------------------------------------------------------------
// QUILTED STAND-UP COLLAR: a thick ring around the neck, horizontal stitched channels, open and flared at the front, tall at the sides.
// ---------------------------------------------------------------------------------------------
export function collarPart(q) {
  const yb = 1.45;
  const zN = (y) => -0.015 + (y - 1.46) * 0.09; // the axis leans slightly forward going up
  const deg = Math.PI / 180;
  const shell = fromFn((x, y, z) => {
    const dx = x, dz = z - zN(y);
    const rho = Math.hypot(dx, dz);
    const th = Math.abs(Math.atan2(dx, dz)); // 0 at the front
    const hy = clamp((y - 1.47) / 0.13, 0, 1);
    const flare = smoothstep(80 * deg, 12 * deg, th) * 0.036 * Math.pow(hy, 1.25);
    const R = 0.0615 + 0.006 * hy + flare;
    const yTop = 1.598 - 0.054 * smoothstep(100 * deg, 22 * deg, th);
    const T = 0.0125 + 0.0032 * smoothstep(yTop - 0.016, yTop, y);
    let d = Math.abs(rho - R) - T / 2;
    // stitched quilting channels: rounded pillows, sharp grooves
    const ph = (y - 1.452) / 0.0122;
    const pillow = Math.pow(Math.abs(Math.sin(Math.PI * ph)), 0.55);
    const a = 0.0017 * smoothstep(1.456, 1.472, y);
    d += a * (0.62 - pillow);
    // front opening (a V that widens upwards), bottom, rounded top edge
    const thCut = (4 + 40 * smoothstep(1.462, 1.565, y)) * deg;
    d = smax(d, (thCut - th) * Math.max(rho, 0.03), 0.004);
    d = smax(d, yb - y, 0.004);
    d = smax(d, y - yTop, 0.0045);
    return d;
  }, [0, 1.53, 0], 0.2);
  const colorC = (p) => {
    const g = (noise3(p[0] * 3 + 9, p[1] * 3, p[2] * 3) - 0.5) * 0.05;
    let c = [RED[0] + g, RED[1] + g * 0.2, RED[2] + g * 0.2];
    // darker, stitched grooves
    const ph = (p[1] - 1.452) / 0.0122;
    const pillow = Math.pow(Math.abs(Math.sin(Math.PI * ph)), 0.55);
    c = shade(c, 0.78 + 0.22 * pillow);
    return c;
  };
  return {
    name: "collar", material: "leather", shape: shell, ...boundsFrom([[-0.13, 1.44, -0.1], [0.13, 1.61, 0.14]], 0.01),
    h: q.small.h * 0.78, tris: isHi(q) ? 4000 : 1900, lipschitz: 2.2, error: 0.015,
    color: withAO(colorC, shell, { small: 0.006, large: 0.03, strength: 0.6 }), rigid: "chest", lockBorder: false
  };
}

// ---------------------------------------------------------------------------------------------
// WAISTBAND (red rib), BELT STRAP + BUCKLE, FOREARM STRAPS + BUCKLES, METAL TRIMS
// ---------------------------------------------------------------------------------------------
const WAIST = { y: 0.99, a: 0.1425, b: 0.0955, zc: 0.0 }; // the jacket's waist ellipse (matches the loft knots at y ~ 1.0)
const ellipseRho = (x, z, a, b, zc) => Math.hypot(x / a, (z - zc) / b);
const ellipseRadial = (x, z, a, b, zc) => (ellipseRho(x, z, a, b, zc) - 1) * Math.min(a, b) * 0.92;

export function waistParts(q) {
  const parts = [];
  // ribbed waistband (about 5 cm): vertical ribs, slightly flared under the belt, rounded lower edge, tucked under the jacket hem
  const band = fromFn((x, y, z) => {
    const fl = 0.003 * smoothstep(0.985, 0.95, y);
    const a = WAIST.a - 0.0005 + fl, b = WAIST.b + 0.0015 + fl;
    const ang = Math.atan2(x / a, (z - WAIST.zc) / b);
    let d = ellipseRadial(x, z, a, b, WAIST.zc);
    d -= 0.0007 * (Math.abs(Math.sin(ang * 46)) - 0.6) * smoothstep(0.952, 0.975, y);
    d = smax(d, smax(0.943 - y, y - 1.03, 0.007), 0.006);
    return d;
  }, [0, 0.99, 0], 0.3);
  parts.push({
    name: "waistband", material: "leather", shape: band, ...boundsFrom([[-0.17, 0.93, -0.12], [0.17, 1.06, 0.12]], 0.01),
    h: q.small.h * 0.8, tris: isHi(q) ? 2600 : 900, lipschitz: 1.8, error: 0.004,
    color: withAO((p) => shade(RED_RIM, 0.94 + 0.1 * (noise3(p[0] * 40, p[1] * 40, p[2] * 40) - 0.5)), band, { small: 0.006, large: 0.03, strength: 0.4 }),
    weights: bodyWeights(["hips", "spine", "chest"]), lockBorder: false
  });
  // belt strap: flat black band round the waist over the rib, with a doubled tail near the buckle (wearer's left hip)
  const BY = WAIST.y, BW = 0.0145, BT = 0.0026, bA = WAIST.a + 0.0, bB = WAIST.b + 0.0;
  const th0 = 62 * Math.PI / 180; // buckle azimuth from the front towards +x
  const belt = fromFn((x, y, z) => {
    const ang = Math.atan2(x / bA, (z - WAIST.zc) / bB);
    const tail = smoothstep(th0 - 0.12, th0 + 0.06, ang) * smoothstep(th0 + 0.62, th0 + 0.42, ang) * 0.0042;
    const r = ellipseRadial(x, z, bA, bB, WAIST.zc) - (0.0036 + tail);
    const qx = Math.abs(y - BY) - BW + 0.0012, qy = Math.abs(r) - BT + 0.0012;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.0012;
  }, [0, BY, 0], 0.3);
  parts.push({
    name: "belt", material: "leather", shape: belt, ...boundsFrom([[-0.17, 0.96, -0.12], [0.17, 1.04, 0.12]], 0.01),
    h: q.small.h * 0.8, tris: isHi(q) ? 1100 : 440, lipschitz: 1.5, error: 0.015,
    color: withAO(() => BLACK_LEATHER, belt, { small: 0.005, large: 0.02, strength: 0.4 }), weights: bodyWeights(["hips", "spine", "chest"]), lockBorder: false
  });
  return parts;
}

export function strapParts(q, J) {
  const parts = [];
  // forearm straps (black leather ring around the bunched sleeve + a tail) — skinned like the sleeve
  const shapes = J.sleeves.map((sl) => {
    const frame = sl.frame;
    const A = v3.add(sl.el, v3.mul(sl.u, STRAP_S));
    const out = v3.norm(v3.sub([sl.s * 0.85, 0, 0.5], v3.mul(sl.u, v3.dot([sl.s * 0.85, 0, 0.5], sl.u))));
    const tang = v3.norm(v3.cross(sl.u, out));
    const R0 = 0.0528, HT = 0.0027, HW = 0.0118;
    const ring = fromFn((x, y, z) => {
      const f = frame(x, y, z);
      const ds = f.s - STRAP_S;
      if (Math.abs(ds) > 0.05) return 0.05;
      // angle relative to the buckle direction
      const rel = [x - A[0], y - A[1], z - A[2]];
      const phi = Math.atan2(v3.dot(rel, tang), v3.dot(rel, out));
      const tail = smoothstep(-0.02, 0.1, phi) * smoothstep(0.85, 0.7, phi) * 0.0036;
      const qx = Math.abs(ds) - HW + 0.0012, qy = Math.abs(f.r - R0 - tail) - HT + 0.0012;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.0012;
    }, A, 0.1);
    return { ring, A, out, tang, u: sl.u };
  });
  const straps = union(0.001, ...shapes.map((s) => s.ring));
  parts.push({
    name: "straps", material: "leather", shape: straps, ...boundsFrom([[-0.34, 1.0, -0.1], [0.34, 1.1, 0.1]], 0.01),
    h: q.small.h * 0.8, tris: isHi(q) ? 1400 : 440, lipschitz: 1.5, error: 0.015,
    color: withAO(() => BLACK_LEATHER, straps, { small: 0.005, large: 0.02, strength: 0.4 }),
    weights: armWeights, lockBorder: false
  });
  return { parts, strapInfo: shapes };
}

// a rectangular buckle frame lying on a surface: centre c, normal n (outward), tangent t, up axis
function buckleFrame(c, n, t, up, hx, hy, bar, thick, tongue = true) {
  const outer = roundBox(c, t, up, n, hx, hy, thick, thick * 0.6);
  const inner = roundBox(c, t, up, n, hx - bar, hy - bar, thick * 2, 0.001);
  let frame = subtract(outer, inner, 0.001);
  if (tongue) frame = union(0.0008, frame, capsule(v3.sub(c, v3.mul(t, hx - bar * 0.5)), v3.add(c, v3.mul(t, hx * 0.1)), bar * 0.42, bar * 0.36));
  return frame;
}

export function trimParts(q, J) {
  const parts = [];
  const S = J.jacketShape;
  const zAt = (x, y) => surfaceZ(S, x, y, 0.2, 0.0);
  const items = [];
  // snaps on the placket and the flap pocket, zip pull
  for (const y of [1.438, 1.38, 1.32, 1.26, 1.2]) items.push(ellipsoid(0.0, y, zAt(0, y) - 0.0004, 0.0056, 0.0056, 0.0042));
  items.push(ellipsoid(-0.09, 1.225, zAt(-0.09, 1.225) - 0.0004, 0.0056, 0.0056, 0.0042));
  const zp = [0.073, 1.131];
  items.push(union(0.001, ellipsoid(zp[0], zp[1], zAt(zp[0], zp[1]) + 0.0015, 0.0042, 0.0058, 0.0032), capsule([zp[0], zp[1] - 0.004, zAt(zp[0], zp[1]) + 0.002], [zp[0] + 0.004, zp[1] - 0.014, zAt(zp[0] + 0.004, zp[1] - 0.014) + 0.002], 0.002, 0.0026)));
  // belt buckle at the wearer's left hip
  const th0 = 62 * Math.PI / 180;
  const bx = WAIST.a * Math.sin(th0) * 1.0, bz = WAIST.zc + WAIST.b * Math.cos(th0) * 1.0;
  const nrm = v3.norm([bx / (WAIST.a * WAIST.a), 0, (bz - WAIST.zc) / (WAIST.b * WAIST.b)]);
  const tan = v3.norm(v3.cross([0, 1, 0], nrm));
  const bc = [bx + nrm[0] * 0.0112, WAIST.y, bz + nrm[2] * 0.0112];
  items.push(buckleFrame(bc, nrm, tan, [0, 1, 0], 0.0185, 0.0185, 0.0044, 0.0026));
  const metal = union(0.0008, ...items);
  const metalColor = (p) => {
    // buckle frames silver, snaps gunmetal-dark
    return p[1] < 1.03 && p[1] > 0.96 ? SILVER : GUNMETAL;
  };
  parts.push({
    name: "trims", material: "metal", shape: metal, ...boundsFrom([[-0.17, 0.95, -0.12], [0.17, 1.46, 0.14]], 0.01),
    h: 0.0016, tris: isHi(q) ? 1500 : 800, color: withAO(metalColor, metal, { small: 0.003, large: 0.012, strength: 0.25 }), weights: bodyWeights(["hips", "spine", "chest"]), lockBorder: false
  });
  // forearm strap buckles (their own part: skinned to the arm bones)
  const armItems = J.strapInfo.map((si) => {
    const c = v3.add(si.A, v3.mul(si.out, 0.0578));
    return buckleFrame(c, si.out, si.tang, si.u, 0.0135, 0.0158, 0.0038, 0.0024);
  });
  const armMetal = union(0.0008, ...armItems);
  parts.push({
    name: "armTrims", material: "metal", shape: armMetal, ...boundsFrom([[-0.34, 1.0, -0.1], [0.34, 1.12, 0.1]], 0.01),
    h: 0.0016, tris: isHi(q) ? 900 : 460, color: withAO(() => SILVER, armMetal, { small: 0.003, large: 0.012, strength: 0.25 }), weights: armWeights, lockBorder: false
  });
  return parts;
}

// ---------------------------------------------------------------------------------------------
// BARE FOREARMS (matte brown skin) from inside the sleeve to the wrist (the hands are built by character-builder.js)
// ---------------------------------------------------------------------------------------------
export function forearmParts(q, skin) {
  const parts = [];
  for (const [name, s, fore, hand, up] of [["armL", 1, "foreArm.L", "hand.L", "upperArm.L"], ["armR", -1, "foreArm.R", "hand.R", "upperArm.R"]]) {
    const { el, wr } = armOf(s);
    const m1 = v3.lerp(el, wr, 0.3), m2 = v3.lerp(el, wr, 0.72);
    const arm = union(0.03,
      capsule(v3.sub(el, [0, 0.02, 0]), m1, 0.032, 0.0305),
      capsule(m1, m2, 0.0305, 0.0272),
      capsule(m2, v3.add(wr, v3.mul(v3.norm(v3.sub(wr, el)), 0.012)), 0.0272, 0.0262),
      ellipsoidAxes(v3.lerp(el, wr, 0.2), [s, 0, 0], v3.norm(v3.sub(wr, el)), [0, 0, 1], 0.0215, 0.07, 0.0215) // the forearm muscle belly
    );
    parts.push({
      name, material: "skin", shape: arm, ...boundsFrom([el, wr, [s * 0.3, 0.86, 0.04], [s * 0.2, 1.17, -0.04]], 0.04),
      h: isHi(q) ? 0.0023 : 0.0036, tris: isHi(q) ? 1500 : 460,
      color: withAO((p) => tintC(skin, shade(skin, 0.92), clamp((p[1] - 0.95) * 4, 0, 0.6)), arm, { small: 0.008, large: 0.03, strength: 0.3 }),
      weights: (p) => proximityWeights(p, [up, fore, hand], { power: 4, soft: 0.015 }), lockBorder: false
    });
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------
// SLENDER HANDS: long, thin, separate fingers (the shared hand is a compact, chunky one). Built in the same wrist frame as the shared hand
// (which the definition shrinks to a hidden stub inside the wrist), skinned to the forearm / hand bones.
// ---------------------------------------------------------------------------------------------
export function slenderHandParts(q, skin) {
  const parts = [];
  const fat = isHi(q) ? 1 : 1.3; // the lo voxel needs thicker fingers
  for (const [name, s, bone, fore] of [["palmL", 1, "hand.L", "foreArm.L"], ["palmR", -1, "hand.R", "foreArm.R"]]) {
    const W = [s * 0.285, 0.89, 0.02];
    const F = v3.norm(v3.sub(W, [s * 0.24, 1.145, 0]));
    const N = v3.norm(v3.sub([-s, 0, 0], v3.mul(F, v3.dot([-s, 0, 0], F))));
    let T = [0, 0, 1];
    T = v3.norm(v3.sub(v3.sub(T, v3.mul(F, v3.dot(T, F))), v3.mul(N, v3.dot(T, N))));
    const at = (f, t, n) => v3.add(W, v3.add(v3.mul(F, f), v3.add(v3.mul(T, t), v3.mul(N, n))));
    const toward = (dir, to, ang) => v3.norm(v3.add(v3.mul(dir, Math.cos(ang)), v3.mul(to, Math.sin(ang))));
    const palm = ellipsoidAxes(at(0.043, 0, 0), T, F, N, 0.032, 0.044, 0.0142);
    const wrist = capsule(at(-0.03, 0, 0), at(0.012, 0, 0), 0.0228, 0.0248);
    const thenar = ellipsoidAxes(at(0.033, 0.027, 0.004), T, F, N, 0.016, 0.025, 0.0135);
    const body = union(0.006, palm, wrist, thenar);
    const offs = [0.0245, 0.0082, -0.0082, -0.0245], lens = [0.084, 0.096, 0.09, 0.07], curl = 0.95;
    const tips = [];
    const fingers = offs.map((off, i) => {
      const base = at(0.082, off, 0.0);
      const c = curl * (0.3 + i * 0.08);
      const d0 = v3.norm(v3.add(F, v3.mul(T, off * 1.6)));
      const dirs = [toward(d0, N, c * 0.5), toward(d0, N, c * 1.3), toward(d0, N, c * 2.0)];
      const p1 = v3.add(base, v3.mul(dirs[0], lens[i] * 0.43)), p2 = v3.add(p1, v3.mul(dirs[1], lens[i] * 0.33)), p3 = v3.add(p2, v3.mul(dirs[2], lens[i] * 0.24));
      tips.push({ p: p3, d: dirs[2] });
      const k = i === 3 ? 0.88 : 1;
      return strand([base, p1, p2, p3], [0.0072 * k * fat, 0.0067 * k * fat, 0.006 * k * fat, 0.0049 * k * fat], 0.002);
    });
    const tb = at(0.03, 0.03, 0.006);
    const d1 = v3.norm(v3.add(v3.add(v3.mul(F, 0.7), v3.mul(T, 0.62)), v3.mul(N, 0.1)));
    const d2 = v3.norm(v3.add(v3.add(v3.mul(F, 0.8), v3.mul(T, 0.3)), v3.mul(N, 0.4)));
    const d3 = v3.norm(v3.add(v3.add(v3.mul(F, 0.7), v3.mul(T, 0.15)), v3.mul(N, 0.65)));
    const t1 = v3.add(tb, v3.mul(d1, 0.037)), t2 = v3.add(t1, v3.mul(d2, 0.031)), t3 = v3.add(t2, v3.mul(d3, 0.027));
    const thumb = strand([tb, t1, t2, t3], [0.0112 * fat, 0.0096 * fat, 0.0082 * fat, 0.0069 * fat], 0.002);
    tips.push({ p: t3, d: d3 });
    const shape = union(0.0032, body, ...fingers, thumb);
    const b = boundsFrom([W, at(0.22, 0, 0), at(0.1, 0.07, 0.05), at(0.1, -0.07, -0.05)], 0.03);
    const color = withAO((p) => {
      let c = tintC(skin, [skin[0] * 0.92, skin[1] * 0.85, skin[2] * 0.85], clamp(0.5 - (p[1] - 0.72) * 2.2, 0, 0.6));
      for (const t of tips) { // light nails on the back of each fingertip
        const dx = p[0] - t.p[0], dy = p[1] - t.p[1], dz = p[2] - t.p[2];
        if (dx * dx + dy * dy + dz * dz < 0.0085 * 0.0085 && dx * N[0] + dy * N[1] + dz * N[2] < -0.0008) c = tintC(c, [0.5, 0.33, 0.28], 0.55);
      }
      return c;
    }, shape, { strength: 0.35 });
    parts.push({
      name, material: "skin", shape, min: b.min, max: b.max, h: isHi(q) ? 0.0026 : 0.0036, tris: isHi(q) ? 3000 : 1100, color,
      weights: (p) => proximityWeights(p, [fore, bone], { power: 4, soft: 0.015 }), lockBorder: false
    });
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------
// SLIM STRAIGHT RED TROUSERS (satin-matte, pressed creases, slightly short), WHITE SOCKS, BLACK LOAFERS
// ---------------------------------------------------------------------------------------------
const PANTS = [0.57, 0.035, 0.045];
export function legParts(q) {
  const parts = [];
  const HEM = 0.128;
  const hip = (s) => [s * 0.088, 0.905, 0.0], knee = (s) => [s * 0.099, 0.52, 0.012], ank = (s) => [s * 0.1, HEM - 0.01, -0.006];
  const pelvis = loft([[0.8, 0.07, 0.078, 0.0], [0.86, 0.118, 0.088, 0.0], [0.94, 0.134, 0.094, 0.0], [1.02, 0.134, 0.09, 0.0]], 0.01);
  let shape = union(0.04, pelvis, ...[-1, 1].flatMap((s) => [capsule(hip(s), knee(s), 0.066, 0.051), capsule(knee(s), ank(s), 0.051, 0.0435)]));
  // calves / knees: a little shape
  const sockHole = [-1, 1].map((s) => capsule([ank(s)[0], 0.04, ank(s)[2] + 0.002], [ank(s)[0], 0.2, ank(s)[2] + 0.002], 0.0315, 0.0315));
  const creases = (x, y, z) => {
    let e = 0;
    for (const s of [-1, 1]) {
      const cx = s * (0.092 + (0.1 - 0.092) * clamp((0.93 - y) / 0.41, 0, 1) * 1.0);
      const cz = 0.0;
      const dxn = x - (y > 0.52 ? mix(s * 0.09, s * 0.099, (0.93 - y) / 0.41) : mix(s * 0.099, s * 0.1, (0.52 - y) / 0.4));
      if (Math.abs(dxn) < 0.02 && z > 0.02 && y < 0.92 && y > HEM) e += 0.0016 * Math.exp(-((dxn / 0.0024) ** 2)) * smoothstep(0.92, 0.84, y) * smoothstep(HEM, HEM + 0.03, y);
    }
    const w = (noise3(x * 12 + 1, y * 8, z * 12) - 0.5) * 0.0045 + (noise3(x * 26, y * 20 + 3, z * 26) - 0.5) * 0.0022;
    // soft breaks at the knees and above the hem
    const brk = Math.sin(y * 150 + noise3(x * 10, y * 10, z * 10) * 5) * 0.0013 * (Math.exp(-(((y - 0.5) / 0.05) ** 2)) + Math.exp(-(((y - HEM - 0.05) / 0.035) ** 2)));
    return e + w + brk;
  };
  const trousersRaw = fromFn((x, y, z) => {
    let d = shape.d(x, y, z);
    for (let i = 0; i < 2; i++) d = smax(d, -sockHole[i].d(x, y, z), 0.003);
    d = smax(d, HEM - y, 0.0025);
    d = smax(d, y - 1.0, 0.01);
    if (Math.abs(d) < 0.02) d -= creases(x, y, z);
    return d;
  }, shape.c, shape.r + 0.05);
  parts.push({
    name: "trousers", material: "cloth", shape: trousersRaw, ...boundsFrom([[-0.24, HEM - 0.01, -0.16], [0.24, 1.04, 0.15]], 0.02),
    h: q.legs.h * 0.8, tris: isHi(q) ? 2400 : 1500, lipschitz: 1.5, error: 0.02,
    color: withAO((p) => shade(PANTS, 1 + (noise3(p[0] * 9, p[1] * 9, p[2] * 9) - 0.5) * 0.18), trousersRaw, { small: 0.01, large: 0.05, strength: 0.55 }),
    weights: bodyWeights(LEG_BONES_), lockBorder: false
  });
  for (const [side, bone, lowBone] of [[1, "foot.L", "lowLeg.L"], [-1, "foot.R", "lowLeg.R"]]) {
    const a = ank(side);
    // white sock: a tube from the loafer opening up inside the trouser leg
    const sock = capsule([a[0], 0.055, a[2] + 0.003], [a[0], HEM + 0.045, a[2] + 0.003], 0.0322, 0.0312);
    const sockEnd = { c: sock.c, r: sock.r, d: (x, y, z) => smax(sock.d(x, y, z), 0.045 - y, 0.004) };
    parts.push({
      name: side > 0 ? "socksL" : "socksR", material: "cloth", shape: sockEnd, ...boundsFrom([[a[0] - 0.05, 0.04, -0.06], [a[0] + 0.05, HEM + 0.05, 0.06]], 0.01),
      h: 0.0024, tris: isHi(q) ? 600 : 300, color: withAO((p) => WHITE_SOCK.map((v) => v * (0.97 + 0.06 * (noise3(p[0] * 60, p[1] * 60, p[2] * 60) - 0.5))), sockEnd, { small: 0.004, large: 0.02, strength: 0.35 }),
      rigid: bone, lockBorder: false
    });
    const L = loafer(side);
    parts.push({
      name: side > 0 ? "shoeL" : "shoeR", material: "shoe", shape: L, ...boundsFrom([[side * 0.1 - 0.06, 0.0, -0.09], [side * 0.1 + 0.06, 0.14, 0.2]], 0.012),
      h: q.shoe.h * 0.8, tris: isHi(q) ? 1000 : 460, lipschitz: 1.6, error: 0.015,
      color: withAO((p) => (p[1] < 0.024 ? [0.07, 0.06, 0.058] : [0.035, 0.032, 0.036]), L, { small: 0.006, large: 0.025, strength: 0.5 }), rigid: bone, lockBorder: false
    });
  }
  return parts;
}
const LEG_BONES_ = ["hips", "spine", "upLeg.L", "lowLeg.L", "foot.L", "upLeg.R", "lowLeg.R", "foot.R"];

// a black leather loafer: low vamp, moc toe, apron seam, heel, thin sole; the opening shows the white sock
function loafer(side) {
  const x = side * 0.1;
  const sole = roundBox([x, 0.0085, 0.038], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.0325, 0.0085, 0.104, 0.0065);
  const heel = roundBox([x, 0.0195, -0.03], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.0285, 0.0115, 0.026, 0.006);
  const toe = ellipsoid(x, 0.026, 0.1, 0.0335, 0.026, 0.046);
  const vamp = ellipsoid(x, 0.03, 0.05, 0.0345, 0.036, 0.076);
  const quarter = ellipsoid(x, 0.036, -0.026, 0.0345, 0.043, 0.05);
  let up = union(0.014, toe, vamp, quarter);
  // the foot opening: an oval cut from the top at the ankle (the white sock shows through), the vamp stays over the instep
  up = subtract(up, ellipsoidRot(x, 0.1, -0.014, 0.0275, 0.046, 0.054, -0.3, 0, 0), 0.006);
  // moc-toe apron ridge + penny-keeper strap
  const apron = ellipsoidRot(x, 0.054, 0.088, 0.03, 0.0035, 0.011, -0.55, 0, 0);
  const strap = capsule([x - 0.026, 0.064, 0.038], [x + 0.026, 0.064, 0.038], 0.0036, 0.0036);
  let s = union(0.008, up, apron);
  s = union(0.004, s, strap);
  s = union(0.006, s, sole);
  s = union(0.006, s, heel);
  return s;
}
