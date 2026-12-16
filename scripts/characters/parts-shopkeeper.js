// Parts of the shopkeeper (scripts/characters/defs/shopkeeper.js; phase 11: banded sweater with gold pinstripes, colour-blocked sleeves, a
// tilted cap, dark jeans), phase-5 cast: a blue wool flat cap with a short brim, short black curls
// showing under it (a few loose curls on the forehead), a chunky striped knit sweater (navy, mid-blue, grey-blue and cream stripes, blue
// sleeves with stripes, ribbed crew neck, cuffs and hem), a white shirt collar at the neck, patterned suspenders with metal clips and
// sliders, high-waisted jeans, dark brown shoes.
// Everything is an SDF sculpt in character space (metres, feet at y = 0, facing +z, the character's LEFT is +x), baked by bake.mjs; the
// cap and the hair are built head-local and placed with ctx.place (rigid on the head bone).
import { ellipsoid, ellipsoidAxes, ellipsoidRot, capsule, torus, roundBox, union, subtract, fromFn, smoothstep, mix, clamp, noise3, len3, smin, smax } from "./sdf.js";
import { hairShell, withAO, boundsFrom, BAKE } from "./parts.js";
import { rng, v3, tintC, shade, scatterRoots, coilLock, waveLock, hairPart, polyTube } from "./realism.js";
import { fbm, frac, line1, zoneWeights, jeansParts, T, isHi, mulc } from "./garments.js";
import { proximityWeights } from "./rig.js";

// ---------------------------------------------------------------------------------------------
// CAP LINE (head-local): the lower edge of the cap band by azimuth around the head (0 = front): low on the upper forehead, above the ears,
// down to the occiput at the back. Hair only grows below it.
// ---------------------------------------------------------------------------------------------
const azOf = (x, z) => Math.atan2(Math.abs(x), z + 0.012);
export const capBandY = (x, z) => 0.079 - 0.04 * Math.pow((1 - Math.cos(azOf(x, z))) / 2, 0.8);

// ---------------------------------------------------------------------------------------------
// HAIR: short, dense, tight black curls under the cap. The root layer (a thin shell over the scalp with a fine coiled relief, thinning to
// under a millimetre at an irregular hairline whose colour fades into the skin) + small coils crawling over it below the cap band (temples,
// above the ears, the back and the nape), and loose curls falling on the forehead from under the band. Built with the realism kit.
// ---------------------------------------------------------------------------------------------
const BOSS_HAIRLINE = [[0, 0.084], [25, 0.079], [45, 0.061], [58, 0.042], [67, 0.03], [75, 0.006], [81, 0.0], [86, 0.036], [100, 0.044], [114, 0.036], [128, 0.002], [150, -0.04], [180, -0.062]];
export function bossHairline(x, z) {
  const a = (Math.atan2(Math.abs(x), z + 0.012) * 180) / Math.PI;
  const K = BOSS_HAIRLINE;
  let i = 0;
  while (i < K.length - 2 && a > K[i + 1][0]) i++;
  const t = smoothstep(K[i][0], K[i + 1][0], a);
  return mix(K[i][1], K[i + 1][1], t) + 0.0014 * Math.sin(x * 210 + z * 40) + 0.0016 * Math.sin(x * 97 + 1.3) + 0.0022 * (noise3(a * 0.35, x * 30, 4.1) - 0.5);
}
function hairFrontZ(sk, x, y) {
  let z = 0.14;
  while (z > 0.0 && sk.d(x, y, z) > 0) z -= 0.002;
  return z;
}
export function curlyHair(ctx, opt = {}) {
  const { q, head } = ctx;
  const HAIR = opt.color || [0.04, 0.034, 0.032];
  const sk = head.raw;
  const hi = q.hair.h < 0.0022;
  const line = bossHairline;
  const g3 = (x, y, z, c, sx, sy, sz) => Math.exp(-(((x - c[0]) / sx) ** 2 + ((y - c[1]) / sy) ** 2 + ((z - c[2]) / sz) ** 2));
  // under the cap the hair is pressed flat; it puffs out a little below the band over the ears and at the back
  const extra = (x, y, z) => 0.009 * g3(x, y, z, [-0.07, 0.045, -0.02], 0.03, 0.03, 0.07) + 0.009 * g3(x, y, z, [0.07, 0.045, -0.02], 0.03, 0.03, 0.07) + 0.006 * g3(x, y, z, [0, 0.03, -0.095], 0.07, 0.04, 0.04);
  const shell = hairShell(sk, line, { thick: 0.0085, thin: 0.0007, feather: 0.022, extra });
  const relief = (x, y, z) => {
    const n1 = noise3(x * 260, y * 260, z * 260), n2 = noise3(x * 120 + 3.1, y * 120, z * 120 + 1.7);
    return (hi ? 0.0008 : 0.0012) * (1.3 * n1 * n1 + 0.7 * n2 - 0.75) * smoothstep(0.0, 0.012, y - line(x, z));
  };
  // the part of the root layer under the cap is cut away (hidden; it would only cost triangles)
  const cap = fromFn((x, y, z) => {
    let d = shell.d(x, y, z);
    d = smax(d, y - (capBandY(x, z) + 0.012), 0.004);
    if (d > 0.006 || d < -0.006) return d;
    return d - relief(x, y, z);
  }, shell.c, shell.r);
  const surf = shell.solid;
  const C = [0, 0.03, -0.015];
  const crown = [0.004, 0.118, -0.035];
  const S = hi ? 1 : 1.45;
  const r0 = hi ? 0.0021 : 0.0032;
  const locks = [];
  let seed = opt.seed ?? 11;
  const rand = rng(seed + 1);
  const grow = (root, o = {}) => {
    const { p, n } = root;
    let away = v3.sub(p, crown);
    away = v3.norm(v3.sub(away, v3.mul(n, v3.dot(away, n))));
    const side = v3.cross(n, away);
    const ang = (rand() - 0.5) * 2 * (o.spread ?? 0.9);
    let dir = v3.add(v3.mul(away, Math.cos(ang)), v3.mul(side, Math.sin(ang)));
    // phase 6: tidy, close-cropped coils (no springy strays): low lift, a small even helix that hugs the head, finely sampled (no zig-zag)
    dir = v3.add(dir, v3.mul(n, (o.lift ?? 0.1) * (0.5 + rand())));
    const k = 0.9 + 0.2 * rand();
    locks.push(coilLock(surf, v3.sub(p, v3.mul(n, 0.003)), dir, {
      len: (o.len ?? 0.013) * (0.85 + 0.3 * rand()) * (hi ? 1 : 1.1), grav: o.grav ?? 0.08, hover: (o.hover ?? 0.0024) * S * (0.9 + 0.2 * rand()), step: hi ? 0.0015 : 0.0024,
      A: 0.0021 * S * k * (o.amp ?? 1), wl: 0.0075 * S * (0.9 + 0.2 * rand()), phase: rand() * 6.28,
      r: r0 * (o.r ?? 1) * (0.92 + 0.16 * rand()), tipCurl: rand() < 0.3 ? 0.4 : 0, lift: o.liftEnd ?? 0, seed: seed++
    }));
  };
  // 1) the mass below the cap band (temples, over and behind the ears, the back, the nape)
  const below = (m) => ({ p }) => p[1] > line(p[0], p[2]) + m && p[1] < capBandY(p[0], p[2]) - 0.002;
  const mass = scatterRoots(surf, { count: Math.round(520 / (S * S)), minDist: (hi ? 0.0066 : 0.0104), seed: seed + 3, C, accept: below(0.004), sample: (r) => [(r() * 2 - 1) * 180, -40 + r() * 75] });
  mass.forEach((r) => grow(r));
  // 2) along the hairline: short, thinner coils hugging the edge
  const edge = scatterRoots(surf, {
    count: Math.round(130 / S), minDist: hi ? 0.0062 : 0.0098, seed: seed + 5, C, existing: mass.map((r) => r.p),
    sample: (r) => [(r() * 2 - 1) * 180, -48 + r() * 70],
    accept: ({ p }) => { const h = p[1] - line(p[0], p[2]); return h > -0.0005 && h < 0.012 && p[1] < capBandY(p[0], p[2]) - 0.002; }
  });
  edge.forEach((r) => grow(r, { len: 0.01, grav: 0.25, lift: 0.05, spread: 0.8, r: 0.8, amp: 0.8, hover: 0.0019 }));
  // 3) a few springier coils escaping from under the band at the sides and the back (breaks the cap's edge)
  const escape = scatterRoots(surf, { count: Math.round(40 / S), minDist: 0.014, seed: seed + 7, C, sample: (r) => [(r() * 2 - 1) * 180, 5 + r() * 40], accept: ({ p }) => Math.abs(p[1] - (capBandY(p[0], p[2]) - 0.006)) < 0.006 && Math.abs(azOf(p[0], p[2])) > 0.75 });
  void escape; // phase 6: no springy strays any more (they read as frizz); the band's edge is broken by the mass itself
  // 4) loose curls falling on the forehead from under the band (and two at the temples)
  const fringe = [[-0.05, 0.5, 0.028], [-0.034, 0.2, 0.034], [-0.017, -0.1, 0.03], [0.0, 0.25, 0.036], [0.018, -0.25, 0.03], [0.035, 0.1, 0.033], [0.05, -0.4, 0.027]];
  const rF = hi ? 0.0019 : 0.0028;
  fringe.forEach(([x, bend, L], i) => {
    const y = capBandY(x, 0.08) + 0.004;
    const z = hairFrontZ(sk, x, y);
    locks.push(waveLock({
      p: [x, y, z + 0.001], dir: [bend * 0.016 + (rand() - 0.5) * 0.008, -0.03 - 0.008 * rand(), 0.014 + 0.006 * rand()], len: L * (0.9 + 0.3 * rand()),
      amp: 0.0042 + 0.0016 * rand(), waves: 2.0 + rand() * 1.1, r: rF * (0.92 + 0.2 * rand()), droop: 0.003, side: i % 2 ? 1 : -1
    }));
  });
  const skinEdge = (opt.skin || [0.3, 0.205, 0.17]).map((v) => v * 0.62);
  const part = hairPart(ctx, {
    name: "hair", cap, locks, k: hi ? 0.0019 : 0.0028, capK: hi ? 0.0026 : 0.0036,
    color: { root: [HAIR[0] * 0.5, HAIR[1] * 0.5, HAIR[2] * 0.52], base: HAIR, tip: [HAIR[0] * 1.45, HAIR[1] * 1.35, HAIR[2] * 1.3], var: 0.4 },
    h: q.hair.h, tris: q.hair.tris, error: hi ? 0.012 : 0.02,
    bounds: { min: [-0.125, -0.075, -0.16], max: [0.125, 0.1, 0.14] },
    hairline: (lp) => 1 - smoothstep(0.0, 0.009, lp[1] - line(lp[0], lp[2])), skinEdge,
    ao: { small: 0.004, large: 0.02, strength: 0.65 }
  });
  delete part.cloud;
  return [part];
}

// ---------------------------------------------------------------------------------------------
// FLAT CAP (head-local): a soft, puffy blue wool crown pulled a little forward, eight panels with stitched seams radiating from a covered
// button, a band hugging the head over the hair, and a short stiff brim that dips slightly. Material: wool (cloth with a fuzzy sheen).
// ---------------------------------------------------------------------------------------------
const CAP_C = { base: [0.2, 0.31, 0.5], dark: [0.12, 0.19, 0.33], light: [0.3, 0.42, 0.62] };
// opt.tilt: worn tilted (phase 11): rolled towards the character's right by `tilt` radians about the skull centre, and a touch back
export function capPart(ctx, opt = {}) {
  const { head, q } = ctx;
  const sk = head.raw;
  const hi = q.hair.h < 0.0022;
  const top = [0, 0.152, 0.016];                                     // the button
  const cushion = ellipsoidRot(0, 0.103, 0.03, 0.1, 0.05, 0.123, 0.16, 0, 0);
  const brimTopY = (x, z) => 0.0835 - Math.max(0, z - 0.07) * 0.3 - 3 * x * x;
  const brim = fromFn((x, y, z) => {
    const plan = (Math.hypot(x / 0.083, (z - 0.06) / 0.094) - 1) * 0.08;
    const slab = Math.abs(y - (brimTopY(x, z) - 0.0032)) - 0.0032;
    return smax(smax(slab, plan, 0.003), 0.045 - z, 0.004);
  }, [0, 0.08, 0.11], 0.1);
  // panel seams: 8 meridians through the button (shallow grooves), + the seam where the crown meets the band
  const seams = (x, y, z) => {
    const a = Math.atan2(x - top[0], z - top[2]);
    const k = Math.abs(((a / (Math.PI / 4)) % 1 + 1) % 1 - 0.5) * 2;   // 1 on a seam
    const dist = (1 - k) * Math.hypot(x - top[0], z - top[2]) * (Math.PI / 8);
    return 0.0009 * Math.exp(-((dist / 0.0016) ** 2)) * smoothstep(0.007, 0.02, Math.hypot(x - top[0], z - top[2]));
  };
  const body = fromFn((x, y, z) => {
    const band = sk.d(x, y, z) - 0.0175;
    let d = smin(band, cushion.d(x, y, z), 0.028);
    d = smax(d, capBandY(x, z) - y, 0.004);
    if (Math.abs(d) < 0.01) {
      d += seams(x, y, z);
      d -= (0.0016 * (noise3(x * 30, y * 30, z * 30) - 0.5) + 0.0008 * (noise3(x * 70 + 2, y * 70, z * 70) - 0.5)) * BAKE.folds * BAKE.folds; // soft wool lumps
    }
    return d;
  }, [0, 0.09, 0.0], 0.2);
  const button = ellipsoid(top[0], top[1] - 0.001, top[2], 0.0075, 0.0038, 0.0075);
  const straight = union(0.0045, union(0.002, body, button), brim);
  const ca = Math.cos(opt.tilt || 0), sa = Math.sin(opt.tilt || 0), PIV = 0.02, BACK = (opt.tilt ? 0.004 : 0);
  // a point of the tilted cap -> the same point on the straight cap (inverse roll about the z axis through [0, PIV, 0])
  const untilt = (x, y, z) => { const yy = y - PIV; return [x * ca + yy * sa, -x * sa + yy * ca + PIV, z + BACK]; };
  const shape = opt.tilt ? fromFn((x, y, z) => straight.d(...untilt(x, y, z)), straight.c, straight.r + 0.02) : straight;
  const world = ctx.place(shape);
  const colorFn = (p) => {
    const [x, y, z] = untilt(...ctx.local(p));
    const n = fbm(x + 3.1, y, z, 60);
    let c = tintC(CAP_C.base, n > 0.5 ? CAP_C.light : CAP_C.dark, Math.abs(n - 0.5) * 0.9);   // heathered wool
    c = mulc(c, 0.95 + 0.1 * noise3(x * 400, y * 400, z * 400));
    const s = seams(x, y, z) / 0.0009;
    c = tintC(c, CAP_C.dark, s * 0.45);
    if (brim.d(x, y, z) < 0.001 && body.d(x, y, z) > 0.001) c = tintC(c, CAP_C.dark, y < brimTopY(x, z) - 0.003 ? 0.5 : 0.15);   // brim (darker underside)
    if (button.d(x, y, z) < 0.0008) c = tintC(c, CAP_C.dark, 0.3);
    return c;
  };
  const hs = ctx.HS, hc = ctx.hc;
  const b = { min: [-0.12, 0.02, -0.15], max: [0.12, 0.17, 0.175] };
  return {
    name: "cap", material: "wool", shape: world, min: b.min.map((v, i) => v * hs + hc[i]), max: b.max.map((v, i) => v * hs + hc[i]),
    h: hi ? 0.0022 : 0.0034, tris: hi ? 7000 : 2300, lipschitz: 1.5, error: hi ? 0.006 : 0.02,
    color: withAO(colorFn, world, { small: 0.006, large: 0.025, strength: 0.5 }), rigid: "head", lockBorder: false
  };
}

// ---------------------------------------------------------------------------------------------
// body helpers
// ---------------------------------------------------------------------------------------------
export const armOf = (s) => ({ sh: [s * 0.185, 1.425, 0], el: [s * 0.24, 1.145, 0], wr: [s * 0.285, 0.89, 0.02] });
const gradOf = (sdf, p, e = 0.0015) => v3.norm([sdf.d(p[0] + e, p[1], p[2]) - sdf.d(p[0] - e, p[1], p[2]), sdf.d(p[0], p[1] + e, p[2]) - sdf.d(p[0], p[1] - e, p[2]), sdf.d(p[0], p[1], p[2] + e) - sdf.d(p[0], p[1], p[2] - e)]);
export function snapToSurface(sdf, p, iters = 7) {
  let q = p.slice();
  for (let i = 0; i < iters; i++) { const d = sdf.d(q[0], q[1], q[2]); const g = gradOf(sdf, q); q = [q[0] - g[0] * d, q[1] - g[1] * d, q[2] - g[2] * d]; }
  return q;
}
function spline3(pts, per = 8) {
  const out = [];
  const P = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < per; k++) {
      const t = k / per;
      out.push([0, 1, 2].map((a) => 0.5 * ((2 * P(i)[a]) + (-P(i - 1)[a] + P(i + 1)[a]) * t + (2 * P(i - 1)[a] - 5 * P(i)[a] + 4 * P(i + 1)[a] - P(i + 2)[a]) * t * t + (-P(i - 1)[a] + 3 * P(i)[a] - 3 * P(i + 1)[a] + P(i + 2)[a]) * t * t * t)));
    }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}
// A band lying on a surface along control points [x, y, z] (z is only a starting guess; snapped onto `surf`), half-width w.
// Returns at(p) -> { inside (metres, > 0 inside the band), along (metres from the start), across (0 centre .. 1 edge) } or null far away.
function surfaceStrap(surf, ctrl, w, per = 7) {
  const pts = spline3(ctrl, per).map((c) => snapToSurface(surf, c));
  const segs = [];
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], ab = v3.sub(pts[i + 1], a), l = v3.len(ab);
    segs.push({ a, ab, l2: l * l || 1e-9, s0: acc, l });
    acc += l;
  }
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a] - w - 0.02); mx[a] = Math.max(mx[a], p[a] + w + 0.02); }
  const at = (x, y, z) => {
    if (x < mn[0] || x > mx[0] || y < mn[1] || y > mx[1] || z < mn[2] || z > mx[2]) return null;
    let best = Infinity, along = 0;
    for (const sg of segs) {
      const t = clamp(((x - sg.a[0]) * sg.ab[0] + (y - sg.a[1]) * sg.ab[1] + (z - sg.a[2]) * sg.ab[2]) / sg.l2, 0, 1);
      const dx = x - sg.a[0] - sg.ab[0] * t, dy = y - sg.a[1] - sg.ab[1] * t, dz = z - sg.a[2] - sg.ab[2] * t;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) { best = d; along = sg.s0 + t * sg.l; }
    }
    const dist = Math.sqrt(best);
    return { inside: w - dist, along, across: dist / w };
  };
  return { at, pts, length: acc, end: pts[pts.length - 1], start: pts[0] };
}
// elliptic loft: knots [y, a (half width), b (half depth), zc]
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
    const rho = Math.hypot(x / kn[1], (z - kn[3]) / kn[2]);
    return smax((rho - 1) * Math.min(kn[1], kn[2]) * 0.92, smax(y0 - y, y - y1, k), k);
  }, [0, (y0 + y1) / 2, 0], 0.5);
}
function axisFrame(a, b) {
  const ab = v3.sub(b, a), l = v3.len(ab), u = v3.mul(ab, 1 / l);
  let e1 = v3.cross(u, [0, 0, 1]);
  if (v3.len(e1) < 0.2) e1 = v3.cross(u, [1, 0, 0]);
  e1 = v3.norm(e1);
  const e2 = v3.cross(u, e1);
  return (x, y, z) => {
    const d = [x - a[0], y - a[1], z - a[2]];
    const s = v3.dot(d, u);
    return { s, t: s / l, r: Math.hypot(v3.dot(d, e1), v3.dot(d, e2)), ang: Math.atan2(v3.dot(d, e2), v3.dot(d, e1)), len: l };
  };
}

// ---------------------------------------------------------------------------------------------
// CHUNKY STRIPED KNIT SWEATER: loose body tucked into the jeans (bloused over the waistband), dropped shoulders, full sleeves bunching above
// ribbed cuffs, ribbed crew neck. Stripes are vertex colours (heathered yarns: each stripe mixes two tones); the knit stitch itself is the
// runtime `knit` material (stitch columns + rows at close range).
// ---------------------------------------------------------------------------------------------
export const KNIT = {
  navy: [0.075, 0.095, 0.18], navy2: [0.11, 0.14, 0.24], blue: [0.14, 0.26, 0.56], blue2: [0.2, 0.33, 0.62],
  grey: [0.33, 0.39, 0.5], grey2: [0.46, 0.52, 0.61], cream: [0.84, 0.8, 0.7], rib: [0.08, 0.1, 0.19],
  // phase 11: slate blue and a thin gold pinstripe between some bands
  slate: [0.24, 0.32, 0.47], slate2: [0.3, 0.38, 0.53], silver: [0.62, 0.65, 0.7], gold: [0.8, 0.62, 0.26], gold2: [0.66, 0.5, 0.2]
};
// torso bands, top to bottom: [y from, y to, colour A, colour B (heather), heather amount]. Phase 11: broad horizontal bands of navy, slate
// blue, grey and cream, thin gold pinstripes between some of them
const TORSO_STRIPES = [
  [1.425, 9, "grey", "grey2", 0.45], [1.417, 1.425, "gold", "gold2", 0.3], [1.372, 1.417, "navy", "navy2", 0.3], [1.364, 1.372, "cream", "cream", 0.1],
  [1.322, 1.364, "slate", "slate2", 0.35], [1.315, 1.322, "gold", "gold2", 0.3], [1.27, 1.315, "cream", "silver", 0.25], [1.263, 1.27, "gold", "gold2", 0.3],
  [1.222, 1.263, "navy", "navy2", 0.3], [1.214, 1.222, "grey2", "grey", 0.3], [1.172, 1.214, "slate", "slate2", 0.35], [1.165, 1.172, "gold", "gold2", 0.3],
  [-9, 1.165, "navy", "navy2", 0.3]
];
// sleeves by distance from the shoulder point along the arm (metres). Phase 11: big colour blocks: the shoulder in the yoke's grey, a light
// grey-blue upper sleeve, a strong blue forearm, divided by a gold and a cream pinstripe
const SLEEVE_STRIPES = [
  [-9, 0.07, "grey", "grey2", 0.45], [0.07, 0.077, "gold", "gold2", 0.3], [0.077, 0.165, "grey2", "silver", 0.3],
  [0.165, 0.172, "cream", "cream", 0.1], [0.172, 9, "blue", "blue2", 0.3]
];
const stripeAt = (list, v) => { for (const s of list) if (v >= s[0] && v < s[1]) return s; return list[list.length - 1]; };
const CUFF_L = 0.055; // rib cuff length
export function sweaterParts(q) {
  const parts = [];
  const sleeves = [1, -1].map((s) => {
    const { sh, el, wr } = armOf(s);
    const u = v3.norm(v3.sub(wr, el));
    const end = v3.add(wr, v3.mul(u, 0.004));                          // the cuff covers the wrist bone
    const cuffA = v3.sub(end, v3.mul(u, CUFF_L));
    const frame = axisFrame(el, end);
    const upFrame = axisFrame(sh, el);
    // bunching above the cuff and in the elbow: irregular ring folds
    const bunch = (x, y, z) => {
      const f = frame(x, y, z);
      if (f.s < -0.06 || f.s > f.len + 0.01) return 0;
      const cuffS = f.len - CUFF_L;
      const env = Math.exp(-(((f.s - (cuffS - 0.035)) / 0.04) ** 2)) * 1.1 + Math.exp(-((f.s / 0.05) ** 2)) * 0.7;
      const warp = noise3(x * 20, y * 20, z * 20) - 0.5;
      const sh2 = f.s + 0.01 * Math.cos(f.ang + 0.8 * s) + 0.01 * warp;
      return env * (0.0042 * (Math.pow(Math.abs(Math.sin((sh2 / 0.024) * Math.PI + 2 * warp)), 0.7) - 0.55));
    };
    const upper = capsule(sh, el, 0.055, 0.0505);
    const delt = ellipsoid(sh[0] + s * 0.002, sh[1] - 0.012, sh[2], 0.053, 0.052, 0.053);
    const elbow = ellipsoid(el[0] + s * 0.004, el[1] - 0.004, el[2] - 0.012, 0.051, 0.054, 0.05);
    const lowerRaw = capsule(el, cuffA, 0.0505, 0.046);
    const lower = { c: lowerRaw.c, r: lowerRaw.r + 0.01, d: (x, y, z) => lowerRaw.d(x, y, z) - bunch(x, y, z) };
    // rib cuff: a slightly narrower tube with vertical ribs, a rounded end
    const cuffRaw = capsule(v3.sub(cuffA, v3.mul(u, 0.006)), end, 0.0385, 0.0362);
    const cuff = { c: cuffRaw.c, r: cuffRaw.r + 0.004, d: (x, y, z) => {
      const f = frame(x, y, z);
      return cuffRaw.d(x, y, z) - 0.0009 * (Math.abs(Math.sin(f.ang * 14)) - 0.55);
    } };
    let sl = union(0.03, upper, delt, elbow, lower);
    sl = smaxShape(sl, (x, y, z) => (x - cuffA[0]) * u[0] + (y - cuffA[1]) * u[1] + (z - cuffA[2]) * u[2] - 0.004, 0.006);
    sl = union(0.008, sl, cuff);
    sl = subtract(sl, capsule(v3.sub(end, v3.mul(u, 0.09)), v3.add(end, v3.mul(u, 0.1)), 0.029, 0.029), 0.003);
    return { s, sh, el, wr, end, cuffA, u, frame, upFrame, shape: sl };
  });
  // torso: tucked into the jeans (the waistband grips it at y ~1.1), bloused above it
  const body = loft([
    [1.04, 0.142, 0.1, 0.0], [1.1, 0.145, 0.102, 0.0], [1.15, 0.163, 0.114, 0.004], [1.21, 0.166, 0.117, 0.007],
    [1.3, 0.163, 0.118, 0.007], [1.38, 0.168, 0.112, 0.003], [1.43, 0.163, 0.1, -0.003]
  ], 0.008);
  const upperChest = ellipsoid(0, 1.405, 0.0, 0.162, 0.072, 0.1);
  const trap = ellipsoid(0, 1.47, -0.018, 0.088, 0.042, 0.074);
  const shoulders = [-1, 1].map((s) => capsule([s * 0.05, 1.456, -0.012], [s * 0.19, 1.414, 0], 0.047, 0.051));
  const torsoCore = union(0.04, body, upperChest, trap, ...[-1, 1].map((s) => capsule([s * 0.05, 1.458, -0.012], [s * 0.118, 1.442, -0.006], 0.048, 0.05)));
  // crew neck rib collar: a ribbed band wall standing around the neck (rounded top, a little higher at the back), rooted in the body
  const nN = v3.norm([0, 0.95, 0.3]);
  const neckC = [0, 1.5, -0.014];
  const collar = fromFn((x, y, z) => {
    const rho = Math.hypot(x / 1.04, z - neckC[2]);
    const a = Math.atan2(x, z - neckC[2]), th = Math.abs(a);
    const top = 1.506 + 0.022 * smoothstep(0.4, 2.7, th);
    let d = Math.abs(rho - 0.0628) - 0.0078;
    d = smax(d, y - top, 0.0065);
    d = smax(d, 1.43 - y, 0.004);
    return d - 0.0007 * (Math.abs(Math.sin(a * 34)) - 0.55) * smoothstep(1.45, 1.47, y);
  }, [0, 1.48, -0.014], 0.12);
  let base = union(0.022, union(0.06, body, upperChest, trap, ...shoulders), ...sleeves.map((sl) => sl.shape));
  base = subtract(base, ellipsoidRot(0, 1.54, -0.012, 0.07, 0.05, 0.084, 0.3, 0, 0), 0.01);
  base = union(0.008, base, collar);
  base = subtract(base, capsule([0, 1.43, -0.016], [0, 1.72, -0.016], 0.0515, 0.0515), 0.004);
  const folds = (x, y, z) => {
    const big = noise3(x * 7 + 3.1, y * 7, z * 7 + 1.7) - 0.5, mid = noise3(x * 15, y * 15 + 5.2, z * 15) - 0.5;
    // blousing over the waistband: soft vertical drape folds
    const blouse = smoothstep(1.2, 1.13, y) * smoothstep(1.09, 1.12, y) * Math.sin(Math.atan2(x, z) * 11 + big * 4) * 0.0035;
    return 0.0042 * big + 0.0018 * mid + blouse;
  };
  // knit rows: a very shallow horizontal rib every 9 mm on the body (chunky yarn), stronger at stripe joins
  const rows = (x, y, z, onSleeve) => (onSleeve ? 0 : 0.00035 * Math.sin((y / 0.009) * Math.PI * 2));
  const sleeveK = (x, y, z) => {
    const i = x >= 0 ? 0 : 1;
    return smoothstep(-0.006, 0.014, torsoCore.d(x, y, z) - sleeves[i].shape.d(x, y, z));
  };
  const shape = fromFn((x, y, z) => {
    const d = base.d(x, y, z);
    if (d > 0.03 || d < -0.03) return d;
    const k = sleeveK(x, y, z);
    // the rib bands (collar, cuffs) keep their own relief
    const dc = collar.d(x, y, z);
    const calm = smoothstep(0.004, 0.012, dc);
    return d - (folds(x, y, z) * (1 - 0.6 * k) + rows(x, y, z, k > 0.5)) * calm;
  }, base.c, base.r + 0.04);
  const tone = (st, x, y, z) => {
    const a = KNIT[st[2]], b = KNIT[st[3]];
    const fleck = noise3(x * 260, y * 260, z * 260);
    return tintC(a, b, st[4] * smoothstep(0.35, 0.75, fleck));
  };
  const color = (p) => {
    const [x, y, z] = p;
    const i = x >= 0 ? 0 : 1;
    const sl = sleeves[i];
    const k = sleeveK(x, y, z);
    let c;
    // stripes follow the knit rows (a little wobble, as hand-knitted)
    const wob = 0.0012 * Math.sin(x * 40 + z * 30);
    const ct = tone(stripeAt(TORSO_STRIPES, y + wob), x, y, z);
    const f = sl.upFrame(x, y, z), f2 = sl.frame(x, y, z);
    const sAlong = f.s < f.len ? f.s : f.len + f2.s;
    const cs = tone(stripeAt(SLEEVE_STRIPES, sAlong + wob), x, y, z);
    c = tintC(ct, cs, k);
    // rib bands: cuffs and collar in the rib colour with a lighter grey-blue edge on the collar
    if (k > 0.5 && f2.s > f2.len - CUFF_L - 0.004) c = tintC(tone(["", "", "blue", "navy", 0.35], x, y, z), KNIT.rib, 0.35);
    const dc = collar.d(x, y, z);
    if (dc < 0.0045) {
      const rim = smoothstep(1.5, 1.51, y - (z < 0 ? 0.016 : 0));
      c = tintC(c, tintC(KNIT.rib, KNIT.grey, rim * 0.7), 1 - smoothstep(0.001, 0.0045, dc));
    }
    // yarn variation: a soft low-frequency value change
    c = mulc(c, 0.94 + 0.12 * fbm(x, y, z, 18));
    return c;
  };
  parts.push({
    name: "sweater", material: "knit", shape, ...boundsFrom([[-0.37, 0.84, -0.18], [0.37, 1.6, 0.18]], 0.02),
    h: q.body.h * 0.64, tris: T(q, 25000, 9600), lipschitz: 1.8, error: 0.02,
    color: withAO(color, shape, { small: 0.012, large: 0.06, strength: 0.42 }),
    weights: zoneWeights(sleeves.map((sl) => sl.shape), torsoCore), lockBorder: true
  });
  return { parts, shape, base, torsoCore, sleeves, collar, neckC, nN };
}
function smaxShape(a, plane, k) { return { c: a.c, r: a.r, d: (x, y, z) => smax(a.d(x, y, z), plane(x, y, z), k) }; }

// ---------------------------------------------------------------------------------------------
// WHITE SHIRT COLLAR at the neck: the collar band inside the crew neck and two points lying out over the rib.
// ---------------------------------------------------------------------------------------------
export function shirtCollarPart(q, S) {
  const nN = S.nN;
  // the collar stand: a white band showing just above the rib all around the neck (higher at the back, open at the front)
  const stand = fromFn((x, y, z) => {
    const c = [0, 1.5, -0.016];
    const rho = Math.hypot(x, z - c[2]);
    const a = Math.abs(Math.atan2(x, z - c[2]));                       // 0 at the front
    const top = 1.517 + 0.02 * smoothstep(0.6, 2.6, a) - 0.004 * smoothstep(0.5, 0.0, a);
    let d = Math.abs(rho - 0.0532) - 0.0022;
    d = smax(d, smax(1.495 - y, y - top, 0.002), 0.002);
    return smax(d, 0.16 - a, 0.002);                                    // a small gap at the throat
  }, [0, 1.52, -0.016], 0.1);
  // the two points: thin triangular sheets lying over the rib collar and the chest, from the fold line down to the tip
  const wing = (s) => {
    const A = [s * 0.006, 1.517], B = [s * 0.047, 1.513], Cp = [s * 0.033, 1.466];
    const edge = (P, Q, x, y) => { const ex = Q[0] - P[0], ey = Q[1] - P[1], l = Math.hypot(ex, ey); return ((x - P[0]) * ey - (y - P[1]) * ex) / l * s; };
    return fromFn((x, y, z) => {
      if (z < 0.0) return 0.02;
      const inside = Math.max(edge(A, B, x, y) * -1, edge(B, Cp, x, y) * -1, edge(Cp, A, x, y) * -1);
      const sheet = Math.abs(S.shape.d(x, y, z) - 0.0032) - 0.0014;
      return smax(sheet, inside - 0.001, 0.0015);
    }, [s * 0.03, 1.51, 0.06], 0.06);
  };
  const shape = union(0.002, stand, wing(1), wing(-1));
  const WHITE = [0.9, 0.9, 0.88];
  return {
    name: "shirt", material: "cloth", shape, ...boundsFrom([[-0.08, 1.46, -0.08], [0.08, 1.56, 0.09]], 0.01),
    h: isHi(q) ? 0.0013 : 0.0019, tris: T(q, 2600, 900), error: T(q, 0.01, 0.03),
    color: withAO(() => WHITE, shape, { small: 0.005, large: 0.02, strength: 0.5, occluders: S.shape }),
    weights: (p) => proximityWeights(p, ["chest", "neck"], { power: 4, soft: 0.02 }), lockBorder: false
  };
}

// ---------------------------------------------------------------------------------------------
// SUSPENDERS: 3.2 cm woven straps over the sweater (front: straight down from the shoulders to clips on the jeans waistband, with a metal
// slider on the chest; back: an X crossing between the shoulder blades), a small woven pattern (grey / off-white with dark edges).
// ---------------------------------------------------------------------------------------------
const STRAP_W = 0.016;
export function suspenderParts(q, S, jeansShape) {
  // taut straps: they ride on the sweater's base surface (without the drape folds) lifted by the fold amplitude, bridging the valleys
  const lifted = (x, y, z) => S.base.d(x, y, z) - (y < 1.22 ? 0.0072 : 0.0058);
  const surf = { c: S.shape.c, r: S.shape.r, d: (x, y, z) => (y < 1.13 ? smin(lifted(x, y, z), jeansShape.d(x, y, z), 0.004) : lifted(x, y, z)) };
  const straps = [];
  for (const s of [-1, 1]) {
    straps.push({ kind: "front", s, st: surfaceStrap(surf, [[s * 0.098, 1.49, -0.02], [s * 0.1, 1.462, 0.04], [s * 0.098, 1.41, 0.1], [s * 0.093, 1.32, 0.13], [s * 0.089, 1.22, 0.13], [s * 0.088, 1.13, 0.12], [s * 0.088, 1.105, 0.115]], STRAP_W) });
    straps.push({ kind: "back", s, st: surfaceStrap(surf, [[s * 0.098, 1.49, -0.02], [s * 0.092, 1.45, -0.08], [s * 0.05, 1.37, -0.115], [0, 1.31, -0.12], [-s * 0.05, 1.23, -0.115], [-s * 0.08, 1.15, -0.105], [-s * 0.085, 1.105, -0.1]], STRAP_W * 0.95) });
  }
  // each strap is an exact flat band: the nearest point on its surface-snapped polyline gives a local frame (tangent, surface normal,
  // binormal) and the section is a rounded rectangle (half-width STRAP_W, half-thickness 1.3 mm), lifted 2 mm off the surface
  const bands = straps.map((sp) => {
    const P = sp.st.pts, segs = [];
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], ab = v3.sub(P[i + 1], a), l2 = v3.dot(ab, ab) || 1e-12;
      const n = gradOf(surf, v3.lerp(a, P[i + 1], 0.5));
      const tt = v3.norm(ab), bn = v3.norm(v3.cross(n, tt)), nn = v3.cross(tt, bn);
      segs.push({ a, ab, l2, nn, bn });
    }
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const p of P) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], p[k] - 0.03); mx[k] = Math.max(mx[k], p[k] + 0.03); }
    const w = sp.kind === "back" ? STRAP_W * 0.95 : STRAP_W;
    return (x, y, z) => {
      if (x < mn[0] || x > mx[0] || y < mn[1] || y > mx[1] || z < mn[2] || z > mx[2]) return 0.02;
      let best = Infinity, sg = null, t = 0;
      for (const q of segs) {
        const tq = clamp(((x - q.a[0]) * q.ab[0] + (y - q.a[1]) * q.ab[1] + (z - q.a[2]) * q.ab[2]) / q.l2, 0, 1);
        const dx = x - q.a[0] - q.ab[0] * tq, dy = y - q.a[1] - q.ab[1] * tq, dz = z - q.a[2] - q.ab[2] * tq;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) { best = d; sg = q; t = tq; }
      }
      const c = v3.add(v3.add(sg.a, v3.mul(sg.ab, t)), v3.mul(sg.nn, 0.0032));
      const v = [x - c[0], y - c[1], z - c[2]];
      const qn = Math.abs(v3.dot(v, sg.nn)) - 0.0013 + 0.0008, qb = Math.abs(v3.dot(v, sg.bn)) - w + 0.0008;
      return Math.hypot(Math.max(qn, 0), Math.max(qb, 0)) + Math.min(Math.max(qn, qb), 0) - 0.0008;
    };
  });
  const shapeD = (x, y, z) => { let d = 0.02; for (const f of bands) d = Math.min(d, f(x, y, z)); return d; };
  const shape = fromFn(shapeD, [0, 1.3, 0], 0.4);
  // woven webbing: off-white with a fine grey herringbone (the `webbing` runtime material carries the weave), dark edge lines and a grey centre
  // stripe running ALONG the strap (lengthwise colour bands keep the simplifier's triangle count low)
  // phase 11: a light cream / grey weave (grey centre stripe, soft grey edge lines)
  const LIGHT = [0.86, 0.82, 0.72], MID = [0.56, 0.55, 0.53], DARK = [0.36, 0.36, 0.37];
  const hiQ = isHi(q);
  const color = (p) => {
    let best = null;
    for (const sp of straps) { const h = sp.st.at(p[0], p[1], p[2]); if (h && (!best || h.inside > best.inside)) best = h; }
    if (!best) return LIGHT;
    const dist = best.across * STRAP_W, u = Math.min(1, Math.sqrt(Math.max(0, dist * dist - 0.0032 * 0.0032)) / STRAP_W);
    let c = tintC(LIGHT, MID, (1 - smoothstep(0.1, 0.2, u)) * 0.6);
    return tintC(c, DARK, smoothstep(0.66, 0.74, u) * (1 - smoothstep(0.84, 0.92, u)) * 0.85);
  };
  // phase 7: the strap is a ~2.6 mm thick two-sided shell. On lo it used a 2.2 mm voxel: surface nets put about one cell through the
  // thickness and folded the shell (~2.5 % flipped triangles in the raw mesh, a quarter after simplification), and the folds showed the
  // underside, which the AO paints near-black (it touches the sweater), as dark speckles. Both LODs now mesh at 1.6 mm (fewer triangles
  // after simplification, not more), and the underside takes the AO of the face above it, so a residual fold reads as strap, not a hole.
  const ao = withAO(color, shape, { small: 0.004, large: 0.015, strength: 0.35, occluders: S.shape });
  const upColor = (p, n) => {
    const g = gradOf(surf, p);
    return ao(p, v3.dot(n, g) < -0.2 ? v3.mul(n, -1) : n);
  };
  const parts = [{
    name: "suspenders", material: "webbing", shape, ...boundsFrom([[-0.14, 1.08, -0.15], [0.14, 1.52, 0.16]], 0.01),
    h: 0.0016, tris: T(q, 4500, 1600), lipschitz: 1.2, error: T(q, 0.02, 0.03),
    color: upColor, weights: zoneWeights(S.sleeves.map((sl) => sl.shape), S.torsoCore), lockBorder: false
  }];
  // metal: clips at the strap ends (a plate with a toothed jaw), sliders on the front straps at the chest
  const metal = [];
  const plate = (pt, along, w, h, t) => {
    const n = gradOf(surf, pt), up = v3.norm(v3.sub(along, v3.mul(n, v3.dot(along, n)))), side = v3.cross(up, n);
    const c = v3.add(pt, v3.mul(n, 0.0045));
    return roundBox(c, side, up, n, w, h, t, Math.min(t, 0.0015));
  };
  for (const sp of straps) {
    const P = sp.st.pts, e = P[P.length - 1], d = v3.norm(v3.sub(P[P.length - 4], e));
    metal.push(plate(v3.add(e, v3.mul(d, 0.012)), d, 0.0135, 0.0125, 0.0022));
    metal.push(plate(v3.add(e, v3.mul(d, 0.004)), d, 0.0105, 0.004, 0.0034)); // the jaw
    if (sp.kind === "front") {
      const k = Math.round(P.length * 0.4), q0 = P[k], dd = v3.norm(v3.sub(P[k - 1], P[k + 1]));
      metal.push(plate(q0, dd, STRAP_W + 0.0028, 0.0085, 0.0018));
    }
  }
  const mShape = union(0.001, ...metal);
  parts.push({
    name: "clips", material: "metal", shape: mShape, ...boundsFrom([[-0.13, 1.08, -0.14], [0.13, 1.45, 0.16]], 0.01),
    h: hiQ ? 0.0011 : 0.0017, tris: T(q, 1800, 600), error: 0.05,
    color: withAO(() => [0.78, 0.76, 0.72], mShape, { small: 0.003, large: 0.01, strength: 0.35 }), weights: zoneWeights(S.sleeves.map((sl) => sl.shape), S.torsoCore), lockBorder: false
  });
  return parts;
}

// ---------------------------------------------------------------------------------------------
// LEGS: high-waisted mid-blue jeans gripping the sweater, dark socks, dark brown leather shoes
// ---------------------------------------------------------------------------------------------
// phase 11: dark jeans
const SHOP_JEANS = { base: [0.12, 0.16, 0.27], fade: [0.24, 0.3, 0.43], deep: [0.07, 0.09, 0.16], thread: [0.7, 0.55, 0.34] };
export function legParts(q) {
  const J = jeansParts(q, {
    colors: SHOP_JEANS, waist: { a: 0.155, b: 0.114, top: 1.128, belt: 1.108 }, hem: 0.062, hole: 0.042, holeZ: 0.005, wash: 0.75,
    legs: { hip: 0.09, thigh: 0.084, knee: 0.06, calf: 0.059, ankle: 0.056 }, pelvis: [0.15, 0.108], budget: [6500, 3000]
  });
  const parts = [...J.parts];
  for (const [side, bone] of [[1, "foot.L"], [-1, "foot.R"]]) {
    const x = side * 0.1;
    const sock = capsule([x, 0.05, -0.004], [x, 0.13, -0.006], 0.0322, 0.0315);
    parts.push({
      name: side > 0 ? "socksL" : "socksR", material: "cloth", shape: sock, ...boundsFrom([[x - 0.05, 0.03, -0.06], [x + 0.05, 0.16, 0.06]], 0.01),
      h: 0.0026, tris: T(q, 400, 160), color: withAO(() => [0.1, 0.1, 0.13], sock, { strength: 0.3 }), rigid: bone, lockBorder: false
    });
    const L = shoe(side);
    parts.push({
      name: side > 0 ? "shoeL" : "shoeR", material: "shoe", shape: L, ...boundsFrom([[x - 0.06, 0.0, -0.09], [x + 0.06, 0.12, 0.2]], 0.012),
      h: q.shoe.h * 0.8, tris: T(q, 1400, 500), lipschitz: 1.6, error: 0.015,
      color: withAO((p) => {
        if (p[1] < 0.022) return [0.06, 0.05, 0.045];
        let c = [0.2, 0.11, 0.06];
        c = mulc(c, 0.9 + 0.2 * noise3(p[0] * 30, p[1] * 30, p[2] * 30));
        // laces on the instep
        if (p[2] > 0.0 && p[2] < 0.07 && Math.abs(p[0] - x) < 0.014 && p[1] > 0.055) c = tintC(c, [0.08, 0.05, 0.03], (1 - smoothstep(0.15, 0.3, Math.abs(frac(p[2] / 0.014) - 0.5) * 2)) * 0.8);
        return c;
      }, L, { small: 0.006, large: 0.025, strength: 0.5 }), rigid: bone, lockBorder: false
    });
  }
  return { parts, shape: J.shape };
}
// a dark brown leather derby: rounded toe, laced instep, low heel, welt
function shoe(side) {
  const x = side * 0.1;
  const sole = roundBox([x, 0.0095, 0.038], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.0345, 0.0095, 0.108, 0.007);
  const heel = roundBox([x, 0.02, -0.032], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.03, 0.012, 0.027, 0.006);
  const toe = ellipsoid(x, 0.03, 0.1, 0.035, 0.027, 0.048);
  const vamp = ellipsoid(x, 0.038, 0.048, 0.037, 0.04, 0.08);
  const quarter = ellipsoid(x, 0.045, -0.024, 0.036, 0.05, 0.052);
  let up = union(0.016, toe, vamp, quarter);
  up = subtract(up, ellipsoidRot(x, 0.106, -0.012, 0.028, 0.04, 0.05, -0.3, 0, 0), 0.006);   // the opening (the sock shows)
  let s = union(0.006, up, sole);
  s = union(0.006, s, heel);
  return s;
}
export { len3 };
