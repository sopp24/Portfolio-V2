// Anime hair (phase 8): bold, shaped locks and clean curl clusters that read with cel shading and an outline (the runtime adds the
// highlight band, character-toon.js). Head-local sculpts (origin = skull centre, +z forward, +x = the character's left), placed with
// ctx.place and rigid on the head bone, like the other hair builders.
import { ellipsoid, sphere, union, fromFn, smoothstep, mix, clamp, smin, smax, noise3, capsule } from "./sdf.js";
import { hairShell, scalpLeaf, scalpPoint, boundsFrom } from "./parts.js";
import { rng, v3, tintC, scatterRoots, hairPart, polyTube } from "./realism.js";
import { bossHairline, capBandY } from "./parts-shopkeeper.js";

// A round curl cluster: a sphere sitting on the hair surface, slightly flattened along the normal, with a soft spiral dent (a drawn curl).
function curlBall(p, n, r, { flat = 0.78, spin = 0 } = {}) {
  const c = v3.add(p, v3.mul(n, r * 0.45));
  const ax = v3.norm(n);
  return {
    c, r: r * 1.1, ax, rr: r,
    d: (x, y, z) => {
      const q = [x - c[0], y - c[1], z - c[2]];
      const h = q[0] * ax[0] + q[1] * ax[1] + q[2] * ax[2];
      const t = [q[0] - h * ax[0], q[1] - h * ax[1], q[2] - h * ax[2]];
      const rt = Math.hypot(t[0], t[1], t[2]);
      const k = Math.sqrt((rt / r) ** 2 + (h / (r * flat)) ** 2);
      let d = (k - 1) * r * flat;
      // a shallow spiral groove on the cap of the curl
      if (spin && h > 0 && rt < r) d += spin * r * 0.08 * Math.max(0, Math.sin(Math.atan2(t[0] + t[2] * 0.3, t[1] + 1e-6) * 1 + rt / r * 9)) * (h / r);
      return d;
    }
  };
}

// ---------------------------------------------------------------------------------------------
// SHOPKEEPER: short black curls under the flat cap, as anime curl clusters: a lumpy cloud of round clusters below the cap band (temples,
// over the ears, the back, the nape), sideburns that meet the drawn beard, and a few fat curls peeking from under the brim.
// ---------------------------------------------------------------------------------------------
export function animeCapCurls(ctx, opt = {}) {
  const { q, head } = ctx;
  const HAIR = opt.color || [0.05, 0.04, 0.042];
  const sk = head.raw;
  const hi = q.hair.h < 0.0022;
  const line = (x, z) => bossHairline(x, z) + 0.004;
  const shell = hairShell(sk, line, { thick: 0.0062, thin: 0.0014, feather: 0.016 });
  // (the hair under the cap is cut away a little higher when the cap is worn tilted: opt.capLift)
  const capCut = fromFn((x, y, z) => smax(shell.d(x, y, z), y - (capBandY(x, z) + 0.01 + (opt.capLift || 0)), 0.004), shell.c, shell.r);
  const surf = shell.solid;
  const C = [0, 0.03, -0.015];
  const locks = [];
  const rand = rng(opt.seed ?? 5);
  // the cloud of clusters
  const below = ({ p }) => p[1] > line(p[0], p[2]) + 0.003 && p[1] < capBandY(p[0], p[2]) + 0.002;
  const R = 0.0082;
  const roots = scatterRoots(surf, { count: 130, minDist: R * 1.3, seed: 31, C, accept: below, sample: (r) => [(r() * 2 - 1) * 180, -45 + r() * 80] });
  for (const { p, n } of roots) locks.push(curlBall(p, n, R * (0.82 + 0.36 * rand()), { flat: 0.86 }));
  // the edge of the hairline: smaller clusters, so the silhouette breaks up neatly
  const edge = scatterRoots(surf, {
    count: 60, minDist: R * 1.05, seed: 37, C, existing: roots.map((r) => r.p), sample: (r) => [(r() * 2 - 1) * 180, -50 + r() * 80],
    accept: ({ p }) => { const h = p[1] - line(p[0], p[2]); return h > 0.0 && h < 0.008 && p[1] < capBandY(p[0], p[2]); }
  });
  for (const { p, n } of edge) locks.push(curlBall(p, n, R * (0.55 + 0.2 * rand()), { flat: 0.7 }));
  // fat curls peeking from under the brim (forehead) and at the temples
  for (const [x, rr, drop] of [[-0.034, 0.0072, 0.003], [-0.012, 0.0082, 0.006], [0.012, 0.0076, 0.004], [0.033, 0.0068, 0.002]]) {
    const y = capBandY(x, 0.08) - drop;
    let z = 0.14;
    while (z > 0 && surf.d(x, y, z) > 0) z -= 0.001;
    const n = v3.norm([x * 2, 0.3, 1]);
    locks.push(curlBall([x, y, z - 0.001], n, rr, { flat: 0.8 }));
  }
  // phase 11 (opt.long): loose curls falling from under the cap to the shoulders, framing the face: a curtain of round curl clusters
  // round the sides and the back, hugging the skull under the band and flaring out a little towards the ends (bigger, looser curls
  // lower down, a soft spiral on each); none in front of the face (the curtain starts behind the cheekbones and opens towards the chin)
  // phase 12 (short: opt.long with a high `bottom`, a small `flare` and tighter curls `rr0` / `rrGrow`): the same curtain stopping at the
  // bottom of the ears and the nape
  if (opt.long) {
    const L = { top: 0.035, bottom: opt.long.bottom ?? -0.165, flare: 0.048, tuck: 0.016, rr0: 0.0105, rrGrow: 0.0075, rad: 0.09, ...opt.long };
    const rows = Math.max(2, Math.round((L.top - L.bottom) / 0.016));
    for (const layer of [0, 1]) for (let r = 0; r <= rows; r++) {
      const t = r / rows, y = L.top + (L.bottom - L.top) * t - layer * 0.008;
      // flares out over the ears and the jaw, then tucks its ends in a little above the shoulders; the inner layer fills the curtain
      const rad = L.rad + L.flare * smoothstep(0.0, 0.75, t) - L.tuck * smoothstep(0.8, 1, t) - layer * 0.016;
      const rr = L.rr0 + L.rrGrow * t;
      const a0 = (L.front ?? 62) - 14 * t + layer * 6;        // degrees from the front: the curtain frames the face, opening towards the chin
      const n = Math.round(((360 - 2 * a0) * Math.PI / 180) * rad / (rr * 1.35));
      for (let i = 0; i <= n; i++) {
        const a = ((a0 + (360 - 2 * a0) * (i + ((r + layer) % 2) * 0.5) / (n + 0.5)) * Math.PI) / 180 + (rand() - 0.5) * 0.06;
        const rj = rad + (rand() - 0.5) * 0.01, yj = y + (rand() - 0.5) * 0.008 - (r === rows ? rand() * 0.016 : 0);
        const p = [Math.sin(a) * rj, yj, Math.cos(a) * rj - 0.012];
        const nrm = v3.norm([Math.sin(a), 0.15, Math.cos(a)]);
        locks.push(curlBall(p, nrm, rr * (0.85 + 0.3 * rand()), { flat: 0.82, spin: 1 }));
      }
    }
  }
  const skinEdge = (opt.skin || [0.4, 0.255, 0.19]).map((v) => v * 0.55);
  const part = hairPart(ctx, {
    name: "hair", cap: capCut, locks, k: opt.long ? 0.003 : 0.0022, capK: 0.003, far: !!opt.long,
    color: { root: HAIR.map((v) => v * 0.7), base: HAIR, tip: HAIR.map((v) => v * 1.25), var: 0.15, ...(opt.shine ? { shine: opt.shine } : {}) },
    h: q.hair.h, tris: q.hair.tris, error: hi ? 0.01 : 0.02,
    bounds: opt.long ? { min: [-0.18, Math.max(-0.28, (opt.long.bottom ?? -0.165) - 0.05), -0.19], max: [0.18, 0.1, 0.14] } : { min: [-0.125, -0.075, -0.16], max: [0.125, 0.1, 0.14] },
    hairline: (lp) => 1 - smoothstep(0.0, 0.004, lp[1] - line(lp[0], lp[2])), skinEdge,
    ao: { small: 0.004, large: 0.016, strength: 0.5 }
  });
  delete part.cloud;
  return [part];
}

// A set of bold anime locks (leaf-shaped: wide in the middle, pointed tips) laid on a hair surface. spec: [angles, w, t, opts] per lock,
// angles = [[azimuth, elevation], ...] in degrees (parts.js scalpPoint), w / t = half width / half thickness (metres).
function leafLocks(surf, specs, { wscale = 1, tmin = 0, wmin = 0, center } = {}) {
  return specs.map(([angles, w, t, o = {}]) => scalpLeaf(surf, angles, Math.max(wmin, w * wscale), Math.max(tmin, t * wscale), null, { n: 14, tip: 0.06, lift: 0.5, ...o, ...(center ? { center } : {}) }).shape);
}

// ---------------------------------------------------------------------------------------------
// Generic anime hair: a voluminous mass (the skull offset by a thickness that grows from the hairline to the crown, plus extra volumes),
// cut at the hairline and out of the face, with bold pointed locks: some laid on the mass (`on: "mass"`), some hugging the skin (the
// fringe and the side locks hanging over the forehead and the temples: `on: "skin"`). Colours: a flat base, a darker under-layer at the
// roots, a touch lighter on the lock tips (the runtime adds the highlight band and the cel shading).
// o = { line(x, z) -> y of the hairline, thick (top thickness), thin (at the hairline), feather, volumes: [shapes], skinLift, locks: [[angles,
//   w, t, { on, ...scalpLeaf opts }]], base, dark, light, cut(x, y, z) -> > 0 outside the allowed region (e.g. the face), name }
// ---------------------------------------------------------------------------------------------
export function animeHair(ctx, o) {
  const { q, head } = ctx;
  const sk = head.bare || head.raw;
  const hi = q.hair.h < 0.0024;
  const ws = hi ? 1 : 1.1;
  const line = o.line;
  const thick = o.thick ?? 0.012, thin = o.thin ?? 0.003, feather = o.feather ?? 0.03;
  const vols = o.volumes?.length ? union(0.03, ...o.volumes) : null;
  const full = (x, y, z) => {
    let d = sk.d(x, y, z) - thick;
    if (vols) d = smin(d, vols.d(x, y, z), 0.03);
    return d;
  };
  const massSolid = { c: sk.c, r: sk.r + 0.08, d: full };
  const mass = fromFn((x, y, z) => {
    const h = y - line(x, z);
    const t = smoothstep(0.0, feather, h);
    let d = sk.d(x, y, z) - (thin + (thick - thin) * t);
    d = smax(d, -h, 0.004);
    // the volumes are not cut by the hairline (a bob hangs below it); their own shapes keep the face clear
    if (vols) d = smin(d, vols.d(x, y, z), 0.02);
    if (o.cut) d = smax(d, o.cut(x, y, z), 0.004);
    return d;
  }, sk.c, sk.r + 0.08);
  const skinSurf = { c: sk.c, r: sk.r + 0.02, d: (x, y, z) => sk.d(x, y, z) - (o.skinLift ?? 0.0035) };
  const C = [0, 0.02, -0.01];
  const locks = [];
  for (const [angles, w, t, lo = {}] of o.locks || []) {
    const surf = lo.on === "skin" ? skinSurf : massSolid;
    const L = scalpLeaf(surf, angles, Math.max(q.hair.h * 1.2, w * ws), Math.max(q.hair.h * 0.75, t * ws), null, { n: 14, tip: 0.05, lift: 0.5, center: C, ...lo });
    locks.push(o.cut ? { c: L.shape.c, r: L.shape.r, d: (x, y, z) => smax(L.shape.d(x, y, z), o.cut(x, y, z) - 0.002, 0.003) } : L.shape);
  }
  const part = hairPart(ctx, {
    name: o.name || "hair", cap: mass, locks, k: hi ? 0.0014 : 0.002, capK: hi ? 0.0026 : 0.0034,
    color: { root: o.dark, base: o.base, tip: tintC(o.base, o.light, 0.3), var: 0.08, cap: tintC(o.base, o.dark, 0.25) },
    h: q.hair.h, tris: q.hair.tris, error: hi ? 0.008 : 0.016, bounds: o.bounds || { min: [-0.15, -0.12, -0.17], max: [0.15, 0.18, 0.17] },
    hairline: (lp) => 1 - smoothstep(0.0, 0.005, lp[1] - line(lp[0], lp[2])), skinEdge: tintC(o.skinEdge || o.base, o.dark, 0.3),
    ao: { small: 0.004, large: 0.02, strength: 0.45 }
  });
  delete part.cloud;
  return [part];
}

// ---------------------------------------------------------------------------------------------
// CUSTOMER A (phase 9; phase 11: swept BACK, voluminous, no fringe): brown 1980s hair in a FEW LARGE CLUMPS (a thin mass under them, not a helmet): from a parting on his left the
// top sweeps up, back and to his right in broad clumps whose tips lift off the crown (the silhouette breaks); a messy, slightly wind-swept
// fringe of uneven clumps falls across the forehead to his right (one lifted by the wind, one short wisp at the parting); the sides are
// brushed back over the ears; uneven clumps at the back and flicked ends at the nape.
// ---------------------------------------------------------------------------------------------
export function animeSweptHair(ctx, { base, dark, light, seed = 3 } = {}) {
  const rand = rng(seed);
  const j = (a) => (rand() - 0.5) * 2 * a;
  const line = (x, z) => {
    const ax = Math.abs(x);
    const wf = smoothstep(0.0, 0.055, z), wb = smoothstep(-0.015, -0.075, z);
    const yf = 0.064 - 0.02 * (ax / 0.06) ** 2, ys = 0.016, yb = -0.05 + Math.max(0, ax - 0.045) * 1.2;
    return wf * yf + wb * yb + (1 - wf - wb) * ys;
  };
  const M = { on: "mass" }, K = { on: "skin" };
  // (elevations are measured from the skull centre: the front hairline is at about 22 deg, the brows at about -10 deg)
  const locks = [
    // phase 11: swept back, voluminous: no fringe on the forehead; the front clumps rise from the hairline and sweep up and back over a
    // full front volume, their tips lifting off the crown; one loose clump falls a little at his right temple
    [[[34, 26], [30, 46], [22, 68], [14, 92], [8, 116]], 0.022, 0.0062, { ...M, lift: 0.85, flick: 0.004, tip: 0.05 }],
    [[[12, 28], [8, 50], [2, 74], [-4, 98], [-8, 122]], 0.024, 0.0066, { ...M, lift: 0.9, flick: 0.005, tip: 0.05 }],
    [[[-12, 28], [-14, 50], [-18, 74], [-22, 98], [-26, 120]], 0.023, 0.0064, { ...M, lift: 0.9, flick: 0.005, tip: 0.05 }],
    [[[-34, 26], [-36, 46], [-42, 68], [-50, 90]], 0.02, 0.006, { ...M, lift: 0.8, flick: 0.006, tip: 0.05 }],
    [[[-30, 24], [-40, 14], [-46, 4]], 0.011, 0.0042, { ...K, lift: 0.85, flick: 0.004, tip: 0.05 }],
    // the top: broad clumps swept up and back from the front hairline, their tips lifting off the crown
    [[[30, 52], [16, 72], [2, 94], [-8, 114], [-12, 130]], 0.026, 0.0066, { ...M, lift: 0.6, flick: 0.0035, tip: 0.05 }],
    [[[4, 54], [-16, 70], [-34, 90], [-46, 110]], 0.026, 0.0066, { ...M, lift: 0.65, flick: 0.0045, tip: 0.05 }],
    [[[-22, 50], [-42, 60], [-60, 76], [-76, 94]], 0.024, 0.0062, { ...M, lift: 0.65, flick: 0.005, tip: 0.05 }],
    [[[50, 48], [60, 64], [72, 82], [86, 102]], 0.021, 0.0058, { ...M, lift: 0.6, flick: 0.0035, tip: 0.05 }],
    [[[38, 66], [36, 90], [44, 112], [64, 128]], 0.022, 0.006, { ...M, lift: 0.55, flick: 0.003, tip: 0.05 }]
  ];
  // the sides, brushed back over the ears (a lock in front of each ear)
  for (const s of [-1, 1]) {
    locks.push([[[s * 50, 34], [s * 55, 16], [s * 59, -2], [s * 62, -18]], 0.0115, 0.004, { ...K, lift: 0.85, flick: 0.0015, tip: 0.04 }]);
    locks.push([[[s * 66, 42], [s * 80, 26], [s * 94, 10], [s * 106, -4]], 0.019, 0.0054, { ...K, lift: 0.9, flick: 0.004, tip: 0.05 }]);
    locks.push([[[s * 88, 52], [s * 106, 36], [s * 122, 18], [s * 136, 0]], 0.022, 0.006, { ...M, lift: 0.6, flick: 0.006, tip: 0.05 }]);
  }
  // the back: uneven clumps down the back of the head, flicked ends at the nape
  for (let i = 0; i < 6; i++) {
    const a0 = 180 + (i - 2.5) * 27 + j(4);
    locks.push([[[a0, 104], [a0 + j(4), 74], [a0 + j(5), 44], [a0 + j(6), 14], [a0 + j(8), -12 + j(6) - (i % 2) * 8]], 0.022, 0.0058, { ...M, lift: 0.55, flick: 0.004 + (i % 2) * 0.003, tip: 0.05 }]);
  }
  for (const a0 of [158, 182, 205]) locks.push([[[a0, 14], [a0 + j(5), -14], [a0 + j(8), -36 + j(4)]], 0.016, 0.005, { ...M, lift: 0.55, flick: 0.006, tip: 0.05 }]);
  const g = (c, r) => ellipsoid(c[0], c[1], c[2], r[0], r[1], r[2]);
  return animeHair(ctx, {
    line, thick: 0.0085, thin: 0.0035, feather: 0.026, base, dark, light, skinEdge: ctx.head.colorFn([0, 0.06, 0.08]),
    // (phase 11: a fuller front volume for the swept-back quiff)
    volumes: [g([-0.002, 0.1, 0.022], [0.056, 0.036, 0.066]), g([0, 0.088, 0.062], [0.05, 0.03, 0.034]), g([0.058, 0.046, -0.02], [0.022, 0.036, 0.055]), g([-0.058, 0.046, -0.02], [0.022, 0.036, 0.055])],
    // keep the face and the eyes clear (the fringe stops above the brows, the side locks outside the eye corners)
    cut: (x, y, z) => (z > 0.03 && Math.abs(x) < 0.048 ? 0.017 - y : -1),
    locks
  });
}
