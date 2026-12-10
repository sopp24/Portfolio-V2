// Shared garment builders for the phase-5 cast (character space: metres, feet at y = 0, facing +z, the character's LEFT is +x).
//   helpers      fbm, frac, line1, polyDist2, normalAt, dome (buttons / snaps / pins on a surface), torsoBody, armSleeve, armFrame
//   weights      zoneWeights: sleeve tubes follow the arm bones, the body follows the torso bones, a narrow blend band at the armpit
//   jeans        jeansParts: high-waisted five-pocket jeans (stone-wash colours, top-stitching, belt loops), optional belt + buckle
// Each character module (parts-<id>.js) builds its own outfit from these plus its own pieces.
import { ellipsoid, ellipsoidAxes, capsule, roundBox, plane, union, subtract, displace, fromFn, smoothstep, mix, clamp, noise3, smax } from "./sdf.js";
import { withAO, boundsFrom, tint, bodyWeights, softFolds, LEG_BONES } from "./parts.js";
import { surfaceZ } from "./head.js";
import { proximityWeights } from "./rig.js";
import { norm3, sub3, add3, scale3 } from "./util.js";

export const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
export const fbm = (x, y, z, s) => 0.6 * noise3(x * s, y * s, z * s) + 0.3 * noise3(x * s * 2.1 + 5.2, y * s * 2.1, z * s * 2.1 + 1.3) + 0.1 * noise3(x * s * 4.3, y * s * 4.3 + 3.1, z * s * 4.3);
export const frac = (v) => v - Math.floor(v);
export const line1 = (d, w, soft = 0.0012) => 1 - smoothstep(w - soft, w + soft, d); // 1 on a line of half-width w
// triangle budget by level of detail (hi bodies get a 5.5 mm voxel, lo 8 mm)
export const T = (q, hiN, loN) => (q.body.tris > 15000 ? hiN : loN);
export const isHi = (q) => q.body.tris > 15000;

export const normalAt = (shape, p, e = 0.002) => norm3([
  shape.d(p[0] + e, p[1], p[2]) - shape.d(p[0] - e, p[1], p[2]), shape.d(p[0], p[1] + e, p[2]) - shape.d(p[0], p[1] - e, p[2]), shape.d(p[0], p[1], p[2] + e) - shape.d(p[0], p[1], p[2] - e)
]);
// a small dome (button / snap / pin) sitting on the front surface of `shape` at (x, y): radius r, height h (sunk by `sink`)
export function dome(shape, x, y, r, h, sink = 0.35, zFrom = 0.3) {
  const z = surfaceZ(shape, x, y, zFrom, 0.0);
  const n = normalAt(shape, [x, y, z]);
  const ax = norm3([n[2], 0, -n[0]]);
  const ay = norm3([n[1] * ax[2] - n[2] * ax[1], n[2] * ax[0] - n[0] * ax[2], n[0] * ax[1] - n[1] * ax[0]]);
  const c = [x + n[0] * h * (1 - sink * 2), y + n[1] * h * (1 - sink * 2), z + n[2] * h * (1 - sink * 2)];
  return { shape: ellipsoidAxes(c, ax, ay, n, r, r, h), p: [x, y, z], n, ax, ay, c };
}
// distance (metres) from (x, y) to a polyline in the (x, y) plane
export function polyDist2(x, y, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], abx = b[0] - a[0], aby = b[1] - a[1];
    const l2 = abx * abx + aby * aby || 1e-9;
    const t = clamp(((x - a[0]) * abx + (y - a[1]) * aby) / l2, 0, 1);
    best = Math.min(best, Math.hypot(x - a[0] - abx * t, y - a[1] - aby * t));
  }
  return best;
}
// torso body of a garment: shoulders, ribcage, abdomen, hem. W = body width factor, g = thickness over the skin, flare = extra hem width
export function torsoBody({ W = 0.86, g = 0, flare = 0, hemY = 0.99, shoulders = true, reach = null, shR = 0, chest = 1, bust = null } = {}) {
  const rch = reach ?? 0.19 * W;
  const rib = ellipsoid(0, 1.285, -0.006, 0.172 * W + g, 0.2 + g * 0.7, 0.108 * chest + g);
  const abd = ellipsoid(0, 1.09, 0, 0.158 * W + g + flare * 0.6, 0.16, 0.102 + g + flare * 0.6);
  const hem = ellipsoid(0, 0.99, 0, 0.17 * W + g + flare, 0.085, 0.112 + g + flare);
  const list = [rib, abd, hem];
  if (bust) for (const s of [-1, 1]) list.push(ellipsoid(s * bust.x, bust.y, bust.z, bust.r + g, bust.r * 0.9 + g, bust.r * 0.85 + g));
  if (shoulders) {
    for (const s of [-1, 1]) list.push(capsule([s * 0.06 * W, 1.455, -0.012], [s * rch, 1.428 + shR, 0], 0.056 + g, 0.059 + g));
    list.push(ellipsoid(0, 1.478, -0.022, 0.118 * W + g, 0.04 + g, 0.085 + g * 0.8));
  }
  return subtract(union(0.06, ...list), plane([0, hemY, 0], [0, 1, 0]), 0.004);
}
// the skeleton's rest joints of one arm
export const ARM = (s) => ({ sh: [s * 0.18, 1.43, 0], el: [s * 0.24, 1.145, 0.0], wr: [s * 0.285, 0.89, 0.02] });
// a sleeve: shoulder -> elbow -> `end` (a fraction of the forearm, 1 = the wrist), hollow at the end so the forearm / hand emerges
export function armSleeve(s, r, { end = 1, hole = 0.031, back = 0.05 } = {}) {
  const { sh, el, wr } = ARM(s);
  const dir = norm3(sub3(wr, el));
  const tip = add3(el, scale3(sub3(wr, el), end));
  let sl = union(0.03, capsule(sh, el, r[0], r[1]), capsule(el, sub3(tip, scale3(dir, back)), r[1], r[2]), ellipsoid(el[0] + s * 0.004, el[1] - 0.004, el[2] - 0.01, r[1] + 0.001, r[1] + 0.003, r[1] + 0.002));
  sl = subtract(sl, capsule(add3(tip, scale3(dir, -0.14)), add3(tip, scale3(dir, 0.1)), hole, hole), 0.004);
  return { shape: sl, sh, el, wr, dir, tip };
}
// distance along / around the forearm axis for a point: along = metres from the wrist (negative towards the elbow)
export function armFrame(s) {
  const { el, wr } = ARM(s);
  const dir = norm3(sub3(wr, el));
  return (p) => {
    const v = sub3(p, wr);
    const along = v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2];
    const rad = [v[0] - dir[0] * along, v[1] - dir[1] * along, v[2] - dir[2] * along];
    return { along, rad: Math.hypot(rad[0], rad[1], rad[2]) };
  };
}

// Skin weights by VOLUME: plain proximity skinning lets the arm bones pull a garment's front panels and sides when the arms come forward or
// up (a torn cape under the armpit). Here the sleeve tube follows the arm bones, the body follows hips / spine / chest / neck, and the two only
// blend inside a narrow band (lo .. hi metres of `dTorso - dSleeve`) at the armpit and the shoulder seam.
const TORSO_BONES = ["hips", "spine", "chest", "neck"];
export function zoneWeights(sleeves, torsoCore, { lo = -0.006, hi = 0.014, torsoBones = TORSO_BONES } = {}) {
  const arms = [["upperArm.L", "foreArm.L", "hand.L"], ["upperArm.R", "foreArm.R", "hand.R"]];
  return (p) => {
    const i = p[0] >= 0 ? 0 : 1;
    const dA = sleeves[i].d(p[0], p[1], p[2]);
    const dT = torsoCore.d(p[0], p[1], p[2]);
    const k = smoothstep(lo, hi, dT - dA); // 0 = torso, 1 = arm
    const acc = new Map();
    const addW = (w, f) => w.index.forEach((bi, j) => { if (w.weight[j] > 0) acc.set(bi, (acc.get(bi) || 0) + w.weight[j] * f); });
    if (k < 0.999) addW(proximityWeights(p, torsoBones, { power: 4, soft: 0.02 }), 1 - k);
    if (k > 0.001) addW(proximityWeights(p, arms[i], { power: 4, soft: 0.02 }), k);
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((t, e) => t + e[1], 0) || 1;
    const index = [0, 0, 0, 0], weight = [0, 0, 0, 0];
    top.forEach((e, j) => { index[j] = e[0]; weight[j] = e[1] / sum; });
    return { index, weight };
  };
}

// ---------------------------------------------------------------------------------------------
// HIGH-WAISTED FIVE-POCKET JEANS (+ optional belt and buckle)
// o = { colors: { base, fade, deep, thread }, waist: { a, b, top, belt }, hem, legs: { hip, thigh, knee, calf, ankle }, pelvis: [a, b], hole (leg
//   opening radius), holeZ, wash (0..1), belt: { color, edge } | null, buckle (sRGB) | null, occluders, budget: [hi, lo], name }
// ---------------------------------------------------------------------------------------------
export const JEANS_C = { base: [0.38, 0.51, 0.72], fade: [0.62, 0.74, 0.9], deep: [0.24, 0.34, 0.54], thread: [0.88, 0.68, 0.38] };
const ellCyl = (yc, hh, a, b, r = 0.01) => fromFn((x, y, z) => {
  const rho = (Math.sqrt((x / a) ** 2 + (z / b) ** 2) - 1) * Math.min(a, b);
  return smax(rho, Math.abs(y - yc) - hh, r);
}, [0, yc, 0], 0.3);
export function jeansParts(q, o = {}) {
  const C = o.colors || JEANS_C;
  const WA = { a: 0.147, b: 0.108, top: 1.13, belt: 1.108, ...(o.waist || {}) };
  const HEM = o.hem ?? 0.148;
  const Lg = { hip: 0.093, thigh: 0.089, knee: 0.0625, calf: 0.0625, ankle: 0.0585, ...(o.legs || {}) };
  const [pa, pb] = o.pelvis || [0.147, 0.107];
  const hole = o.hole ?? 0.0495;
  const pelvis = ellipsoid(0, 0.985, -0.004, pa, 0.14, pb);
  const waist = ellCyl((WA.top + 1.0) / 2, (WA.top - 1.0) / 2 + 0.01, WA.a, WA.b);
  const sides = [-1, 1].map((s) => {
    const hip = [s * Lg.hip, 0.95, 0], knee = [s * 0.1, 0.52, 0.012], ankle = [s * 0.1, 0.1, -0.01];
    return [capsule(hip, knee, Lg.thigh, Lg.knee), capsule(knee, ankle, Lg.calf, Lg.ankle), ellipsoid(knee[0], knee[1], knee[2] + 0.011, Lg.knee * 0.8, 0.052, Lg.knee * 0.69), capsule([ankle[0], ankle[1] - 0.04, ankle[2]], [ankle[0], ankle[1] + 0.2, ankle[2]], Lg.ankle, Lg.ankle)];
  });
  let shape = union(0.04, pelvis, union(0.025, waist, pelvis), ...sides.flat());
  for (const s of [-1, 1]) shape = subtract(shape, capsule([s * 0.1, -0.02, o.holeZ ?? -0.012], [s * 0.1, HEM + 0.07, o.holeZ ?? -0.012], hole, hole), 0.004);
  shape = subtract(shape, plane([0, HEM, 0], [0, 1, 0]), 0.004);
  shape = subtract(shape, plane([0, WA.top, 0], [0, -1, 0]), 0.004);
  const fx = softFolds({ amp: 0.0028, scale: 1.5 });
  const legFolds = (x, y, z) => {
    const ax = Math.abs(x);
    if (y > 0.9 || ax < 0.02) return 0;
    const hemE = Math.exp(-(((y - (HEM + 0.04)) / 0.06) ** 2));
    const knee = Math.exp(-(((y - 0.52) / 0.06) ** 2));
    const n = noise3(x * 16, y * 16, z * 16);
    return 0.0024 * hemE * Math.sin(y * 105 + n * 5) + 0.0021 * knee * Math.sin(y * 150 + n * 6 + (z > 0 ? 0 : 2)) + 0.0006 * fx(x, y, z) / 0.0028;
  };
  shape = displace(shape, (x, y, z) => legFolds(x, y, z) + fx(x, y, z) * 0.3);
  const { base, fade, deep, thread } = C;
  const wash = o.wash ?? 1;
  const pocketF = (s) => [[s * 0.056, WA.top - 0.002], [s * 0.066, WA.top - 0.03], [s * 0.088, WA.top - 0.06], [s * 0.118, WA.top - 0.086], [s * 0.134, WA.top - 0.104]];
  const flyPts = [[0.012, WA.top - 0.002], [0.013, WA.top - 0.055], [0.02, WA.top - 0.08], [0.026, WA.top - 0.1]];
  const backPocket = (s) => [[s * 0.03, 1.04], [s * 0.075, 1.035], [s * 0.1, 1.035], [s * 0.1, 0.985], [s * 0.065, 0.945], [s * 0.03, 0.985], [s * 0.03, 1.04]];
  const bandY = WA.top - 0.038;
  const color = (p) => {
    const [x, y, z] = p;
    const ax = Math.abs(x);
    const n1 = fbm(x + 2.1, y, z, 10), n2 = fbm(x, y + 1.3, z + 0.4, 26), n3 = noise3(x * 70, y * 8, z * 70);
    const thigh = Math.exp(-(((y - 0.82) / 0.2) ** 2)) * (z > -0.02 ? 1 : 0.5);
    const knee = Math.exp(-(((y - 0.52) / 0.09) ** 2)) * (z > 0 ? 1 : 0.7);
    const whisk = Math.exp(-(((y - 1.02) / 0.05) ** 2)) * smoothstep(0.03, 0.09, ax) * (0.45 + 0.55 * noise3(x * 6, y * 70, z * 6));
    let c = tint(base, fade, clamp((0.18 + 0.4 * smoothstep(0.42, 0.7, n1) + 0.26 * thigh + 0.24 * knee + 0.3 * whisk) * wash, 0, 0.85));
    c = tint(c, deep, smoothstep(0.4, 0.26, n1) * 0.28);
    c = mulc(c, 0.94 + 0.12 * n2 + 0.04 * (n3 - 0.5));
    c = tint(c, deep, (1 - smoothstep(HEM, HEM + 0.08, y)) * 0.4);
    c = tint(c, deep, smoothstep(0.045, 0.01, ax) * smoothstep(0.62, 0.9, y) * 0.35);
    if (y > bandY - 0.002) {
      c = tint(c, deep, 0.25 * smoothstep(bandY - 0.002, bandY + 0.008, y));
      const ang = Math.atan2(x / WA.a, z / WA.b), aStep = Math.PI * 2 / 7;
      const da = Math.abs(((ang + aStep * 0.5 + 0.12) % aStep + aStep) % aStep - aStep * 0.5);
      c = tint(c, mulc(deep, 1.05), (1 - smoothstep(0.045, 0.06, da * 0.125)) * 0.5);
    }
    let st = 0;
    if (z > 0.0 && y > 1.0) st = Math.max(line1(polyDist2(ax, y, pocketF(1)), 0.0019), line1(polyDist2(x, y, flyPts), 0.0019), line1(Math.abs(y - bandY), 0.0017) * smoothstep(0.0, 0.02, z));
    if (z < 0.0 && y > 0.93) st = Math.max(st, line1(polyDist2(ax, y, backPocket(1)), 0.0019), line1(Math.abs(y - bandY), 0.0017));
    st = Math.max(st, line1(Math.abs(y - (HEM + 0.018)), 0.0017));
    return tint(c, thread, st * 0.8);
  };
  const [tHi, tLo] = o.budget || [10000, 4000];
  const parts = [{
    name: o.name || "jeans", material: "denim", shape, ...boundsFrom([[-0.25, HEM - 0.01, -0.17], [0.25, WA.top + 0.01, 0.2]], 0.02), h: q.legs.h * 0.78, tris: T(q, tHi, tLo),
    color: withAO(color, shape, { small: 0.012, large: 0.05, strength: 0.55, occluders: o.occluders || null }), weights: bodyWeights(LEG_BONES), lockBorder: false
  }];
  if (o.belt) {
    const a = WA.a + 0.0015, b = WA.b + 0.0015, yb = WA.belt, hx = 0.0045, hy = o.belt.h ?? 0.0128, rr = 0.0018;
    const belt = fromFn((x, y, z) => {
      const rho = (Math.sqrt((x / a) ** 2 + (z / b) ** 2) - 1) * 0.125;
      const px = Math.abs(rho) - hx + rr, py = Math.abs(y - yb) - hy + rr;
      return Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - rr;
    }, [0, yb, 0], 0.3);
    const BELT = o.belt.color || [0.34, 0.2, 0.1];
    parts.push({
      name: "belt", material: "leather", shape: belt, ...boundsFrom([[-0.17, yb - 0.02, -0.13], [0.17, yb + 0.02, 0.14]], 0.01), h: q.small.h * 1.3, tris: T(q, 1600, 450), error: T(q, 0.05, 0.1),
      color: withAO((p) => {
        let c = BELT;
        c = tint(c, o.belt.edge || [0.62, 0.45, 0.24], line1(Math.abs(Math.abs(p[1] - yb) - (hy - 0.003)), 0.0013) * 0.6);
        return mulc(c, 0.92 + 0.12 * noise3(p[0] * 40, p[1] * 40, p[2] * 40));
      }, belt, { small: 0.006, large: 0.02, strength: 0.4, occluders: shape }), weights: bodyWeights(["hips", "spine", "upLeg.L", "upLeg.R"]), lockBorder: false
    });
    if (o.buckle) {
      const bz = b + hx * 0.8 + 0.0025;
      const frame = subtract(roundBox([0, yb, bz], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.0225, hy + 0.0037, 0.0034, 0.003), roundBox([0, yb, bz], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.0138, hy - 0.004, 0.006, 0.002), 0.002);
      const prong = capsule([-0.0095, yb, bz], [0.0105, yb, bz + 0.0006], 0.0021, 0.0017);
      const buckle = union(0.0015, frame, prong);
      parts.push({
        name: "buckle", material: "metal", shape: buckle, ...boundsFrom([[-0.03, yb - 0.022, bz - 0.01], [0.03, yb + 0.022, bz + 0.01]], 0.004), h: T(q, 0.0011, 0.0016), tris: T(q, 900, 300), error: 0.05,
        color: withAO(() => o.buckle, buckle, { small: 0.003, large: 0.01, strength: 0.35 }), weights: bodyWeights(["hips", "spine"]), lockBorder: false
      });
    }
  }
  return { parts, shape, waist: WA, hem: HEM };
}
