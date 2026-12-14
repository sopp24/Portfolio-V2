// Customer A's head (realism pass): an ORIGINAL adult face built in the same interface as head.js / head-shopkeeper.js (HEAD-LOCAL
// coordinates: origin = skull centre, +z forward, +x = the character's left), so character-builder.js, jawWeight() and the runtime eye / lid
// builder work unchanged.
//
// sculptRealHead() is the anatomical head shared by both customers (customer B calls it with her own parameters and colour map, see
// head-visitor-b.js). It follows real adult proportions (head about 1/7.5 of the body: ~23 cm chin to crown, ~15 cm wide, eyes at half the head
// height, an eye ~1/5 of the face width, a ~12 mm iris on a ~24 mm eyeball) and builds the face from its anatomical masses: cranium, frontal and
// occipital bones, zygomatic bones and arches, maxilla and dental arch, mandible (ramus, angle, body, chin) and masseter, brow ridge and orbit,
// eyelids that wrap the runtime eyeball (an almond fissure cut through a lid mound, with a crease and a lower-lid roll), a nose with bridge,
// bilobed tip, columella, alar wings and nostrils, philtrum columns, lips with volume (cupid's bow, tubercle, fuller lower lip, corners), ears
// with helix, antihelix, concha, tragus and lobe, a neck with sternocleidomastoids. A few millimetres of asymmetry keep it from looking cloned.
//
// Customer A: a man in his late twenties / thirties, a friendly open face with a straight nose and a defined but not heavy jaw. All proportions
// are chosen for this character (NOT measured on any photograph); every number below is a parameter.
import { ellipsoid, ellipsoidRot, ellipsoidAxes, capsule, strand, union, subtract, smoothstep, mix, clamp, fromFn, noise3 } from "./sdf.js";
import { surfaceZ } from "./head.js";
import { surfaceBumps, faceTone, mouthInterior } from "./realism.js";

const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const madd = (p, ...terms) => { const o = p.slice(); for (const [v, k] of terms) { o[0] += v[0] * k; o[1] += v[1] * k; o[2] += v[2] * k; } return o; };
export const tint3 = (c, to, k) => [mix(c[0], to[0], k), mix(c[1], to[1], k), mix(c[2], to[2], k)];
export const gauss3 = (p, c, sx, sy, sz) => Math.exp(-(((p[0] - c[0]) / sx) ** 2 + ((p[1] - c[1]) / sy) ** 2 + ((p[2] - c[2]) / sz) ** 2));
export const hash3 = (i, j, k) => { let h = (i * 374761393 + j * 668265263 + k * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };

// Lid lines in the realism-kit format (shared with the runtime "real" eyes, def.eyes.real / def.eyes.lids): head-local metres relative to the
// eye centre, x > 0 towards the temple. inner / outer = the corners [x, y]; upper / lower = height of the lid margin at the top of its arch
// above / below the corner line; pow = fullness of the arch; peak = where the arch peaks (-1 inner corner .. 1 outer corner).
export const VA_LIDS = {
  inner: [-0.0142, -0.0004], outer: [0.0138, 0.0013],
  upper: 0.0044, upperPow: 0.66, upperPeak: -0.14,
  lower: 0.0052, lowerPow: 0.85, lowerPeak: 0.2
};
// y of a lid line at the fissure coordinate u (-1 inner corner .. 1 outer corner), relative to the eye centre (same formula as the kit)
export function lidY(L, u, upper) {
  const t = (clamp(u, -1, 1) + 1) / 2;
  const base = mix(L.inner[1], L.outer[1], t);
  const pk = upper ? L.upperPeak : L.lowerPeak;
  const v = u < pk ? (u - pk) / (1 + pk) : (u - pk) / (1 - pk);
  const arch = Math.pow(Math.max(0, 1 - v * v), upper ? L.upperPow : L.lowerPow);
  return upper ? base + L.upper * arch : base - L.lower * arch;
}

// Male defaults (customer A). Lengths in metres, head-local.
export const REAL_HEAD_DEFAULTS = {
  W: 1,                                  // overall width factor
  cran: [0.031, -0.011, 0.0735, 0.093, 0.0965], // cranium: centre y, centre z, radii x, y, z (crown at y = 0.124, 14.7 cm wide, 19.4 cm long)
  fore: [0.038, 0.031, 0.0595, 0.07, 0.057],    // frontal bone
  eyeY: 0.0105, eyeGap: 0.0318, eyeZ: 0.0698, eyeR: 0.012, lids: VA_LIDS, lidT: 0.0021, marginU: 0.0016, marginL: 0.0007,
  brow: 1, browY: 0.0315, glabella: 1,
  cheek: 1, cheekY: -0.007,
  nose: 1, noseW: 1, tipY: -0.0228, tipZ: 0.1165, hump: 1,
  mouthY: -0.0548, mouthW: 0.0236, lipU: 1, lipD: 1,
  chinY: -0.1035, chinZ: 0.0905, chinW: 1, jawX: 0.0505, gonY: -0.071, jaw: 1, masseter: 1,
  earY: -0.0008, earLen: 0.0625, ear: 1,
  neckR: [0.0505, 0.0545], adams: 1, scm: 1, hairline: 0.088,
  asym: 1
};

// The sculpt. Returns the head interface (P, shape, raw, bare, eyeCenters, colorFn) + named features for the colour maps.
export function sculptRealHead(opts = {}, paint = null) {
  const P = { ...REAL_HEAD_DEFAULTS, ...opts };
  const W = P.W, e = P.eyeGap, ey = P.eyeY, R = P.eyeR, MY = P.mouthY, A = P.asym;
  const [cy, cz, crx, cry, crz] = P.cran;

  // --- skull ---------------------------------------------------------------------------------------------------------------------------
  const cranium = ellipsoid(0, cy, cz, crx * W, cry, crz);
  const frontal = ellipsoid(0, P.fore[0], P.fore[1], P.fore[2] * W, P.fore[3], P.fore[4]);
  const occiput = ellipsoid(0, 0.008, cz - 0.05, 0.057 * W, 0.064, 0.047);
  const parietal = [-1, 1].map((s) => ellipsoid(s * 0.03 * W, 0.068, -0.03, 0.04, 0.045, 0.05)); // the widest part of the skull, above / behind the ears
  // midface (maxilla) and the dental arch under the lips (the "muzzle": the mouth sits on a convex arch, not on a flat plane)
  const maxilla = ellipsoid(0, -0.024, 0.044, 0.046 * W, 0.04, 0.046);
  const arch = ellipsoid(0, MY + 0.003, 0.068, 0.0285 * P.jaw, 0.026, 0.0255);
  // cheekbones (zygoma body) and the zygomatic arches running back to the ear
  const zyg = [-1, 1].map((s) => ellipsoidRot(s * 0.0485 * W, P.cheekY, 0.052, 0.0172 * P.cheek, 0.0145 * P.cheek, 0.019 * P.cheek, 0, s * 0.5, s * 0.15));
  const zygArch = [-1, 1].map((s) => capsule([s * 0.056 * W, P.cheekY + 0.004, 0.036], [s * 0.066 * W, 0.0005, -0.002], 0.0072 * P.cheek, 0.0062));
  // mandible: ramus (under the ear to the jaw angle), body (angle to chin), the chin (mental protuberance) and the masseter over the ramus
  const J = P.jaw;
  const gon = (s) => [s * P.jawX * W, P.gonY, -0.011];
  const ramus = [-1, 1].map((s) => capsule([s * 0.059 * W, -0.006, -0.02], gon(s), 0.0118, 0.0112 * J));
  const jawBody = [-1, 1].map((s) => capsule(gon(s), [s * 0.0205 * P.chinW, P.chinY + 0.0085, P.chinZ - 0.023], 0.0112 * J, 0.0118));
  const chin = ellipsoid(0, P.chinY + 0.0135, P.chinZ - 0.0165, 0.0215 * P.chinW, 0.0148, 0.0166);
  const mentalTub = [-1, 1].map((s) => ellipsoid(s * 0.0105 * P.chinW, P.chinY + 0.01, P.chinZ - 0.012, 0.0085, 0.0085, 0.0085)); // a squarer male chin
  const masseter = [-1, 1].map((s) => ellipsoidRot(s * (P.jawX * W - 0.0008), -0.044, 0.006, 0.0098 * P.masseter, 0.0235, 0.0185, 0, 0, s * 0.1));
  const cheekPad = [-1, 1].map((s) => ellipsoid(s * 0.0385 * W * (P.cheekPad ?? 1), -0.031, 0.058, 0.017, 0.019, 0.0175));
  // the lower face: the mandible body under its soft tissue (the U of the jaw seen from below: front at the chin, sides back to the angle)
  const lowerFace = ellipsoid(0, -0.066, 0.03, 0.0445 * W * P.jaw, 0.034, 0.054);     // front at z ~0.084: behind the lips and the chin
  const jowl = [-1, 1].map((s) => ellipsoid(s * 0.0335 * W * P.jaw, -0.062, 0.05, 0.0145 * P.jaw, 0.021, 0.022));
  // neck: a real adult neck (about 9.5-10 cm wide under the jaw) with sternocleidomastoids, the larynx and a little trapezius at the back
  const [nr0, nr1] = P.neckR;
  const NECK_A = [0, -0.068, -0.03], NECK_B = [0, -0.235, -0.016];
  const neck = capsule(NECK_A, NECK_B, nr0, nr1);
  const scm = [-1, 1].map((s) => capsule([s * 0.044, -0.066, -0.044], [s * 0.012, -0.205, 0.022], 0.0085 * P.scm, 0.0092 * P.scm));
  const larynx = ellipsoid(0, -0.152, 0.029, 0.0075 * P.adams, 0.0115 * P.adams, 0.0085 * P.adams);
  const nape = [-1, 1].map((s) => capsule([s * 0.022, -0.07, -0.066], [s * 0.045, -0.21, -0.058], 0.014, 0.018));
  // the soft tissue under the jaw (parotid and submandibular region): the jaw turns into the neck as a slope, not a shelf
  const submand = [-1, 1].map((s) => ellipsoidRot(s * 0.03 * W, -0.092, -0.004, 0.014, 0.02, 0.026, 0.5, 0, s * 0.25));
  const submental = ellipsoid(0, -0.104, 0.04, 0.02, 0.01, 0.022);
  let skull = union(0.026, cranium, frontal, occiput, ...parietal);
  skull = union(0.024, skull, maxilla, ...zyg);
  skull = union(0.012, skull, ...zygArch);
  skull = union(0.018, skull, ...ramus, ...jawBody, chin, ...masseter);
  skull = union(0.008, skull, ...mentalTub);
  skull = union(0.02, skull, ...cheekPad, arch);
  // phase 6: the buccal fill (soft tissue between the cheekbone and the jaw): no gaunt diagonal hollow from the cheekbone to the jaw angle
  const buccal = [-1, 1].map((s) => ellipsoid(s * 0.0455 * W, -0.043, 0.036, 0.0145, 0.022, 0.024));
  const preAur = [-1, 1].map((s) => ellipsoid(s * 0.0575 * W, -0.031, 0.012, 0.0115, 0.02, 0.02));   // under the zygomatic arch, before the ear
  if ((P.buccal ?? 0) > 0) skull = union(0.02 * P.buccal, skull, ...buccal, ...preAur);
  skull = union(0.022, skull, lowerFace, ...jowl);
  skull = union(0.019, skull, neck, ...nape);
  skull = union(0.016, skull, ...submand, submental);
  skull = union(0.012, skull, ...scm, larynx);
  const bare = skull; // the hair is laid on this (before the ears and the brow ridge)

  // --- brow ridge, glabella, orbit -------------------------------------------------------------------------------------------------------
  const BR = P.brow;
  const browRidge = [-1, 1].map((s) => capsule([s * 0.0085, P.browY + 0.0005, 0.0835], [s * 0.05 * W, P.browY - 0.0035 + (s > 0 ? 0.0006 * A : 0), 0.0625], 0.0096 * BR, 0.0072 * BR));
  const glabella = ellipsoid(0, P.browY + 0.002, 0.0845, 0.012 * P.glabella, 0.0095, 0.0075);
  skull = union(0.016, skull, ...browRidge, glabella);
  // the orbit: a soft hollow under the brow ridge where the eyelids sit
  const orbit = [-1, 1].map((s) => ellipsoidRot(s * (e + 0.0018), ey + 0.0025, P.eyeZ + 0.0095, 0.0205, 0.0172, 0.0135, 0, s * 0.28, 0));
  skull = orbit.reduce((acc, o) => subtract(acc, o, 0.0075), skull);

  // --- eyes: the runtime globe (radius R) at each eye centre. The skull gets a lid mound that wraps it (lid thickness lidT) and an almond
  // fissure cut through the mound along the lid lines (P.lids, the same lines the runtime "real" eyes use for their lid margins), opened by a
  // small margin so the runtime lid margins sit just inside the skin. A lid fold above the crease and a lower-lid roll. -----------------
  const L = P.lids;
  const eyeCenters = [], fissures = [], mounds = [];
  const x0 = L.inner[0] - 0.0008, x1 = L.outer[0] + 0.0006, xm = (x0 + x1) / 2, hw = (x1 - x0) / 2;
  const lens = (lx, ly) => {
    const u = (lx - xm) / hw, q = Math.sqrt(Math.max(0, 1 - u * u));
    const yu = lidY(L, u, true) + P.marginU * q, yl = lidY(L, u, false) - P.marginL * q;
    return Math.max(Math.max(ly - yu, yl - ly) * 0.85, Math.abs(lx - xm) - hw);
  };
  for (const s of [-1, 1]) {
    const C = [s * e, ey + (s > 0 ? 0.0004 * A : 0), P.eyeZ];
    eyeCenters.push(C);
    mounds.push(ellipsoid(C[0] + s * 0.0009, C[1] + 0.0003, C[2] - 0.0004, R + P.lidT + 0.0012, R + P.lidT + 0.0002, R + P.lidT + 0.0004));
    fissures.push({
      c: [C[0], C[1], C[2] + R], r: 0.03, s,
      d: (x, y, z) => Math.max(lens(s * (x - C[0]), y - C[1]), C[2] + 0.002 - z)
    });
  }
  skull = union(0.0065, skull, ...mounds);
  skull = fissures.reduce((acc, f) => subtract(acc, f, 0.0012), skull);
  // the upper-lid fold (the skin between the lid crease and the brow, a soft roll that just overhangs the crease) and the lower-lid roll
  const lidArc = (s, dv, n = 7) => {
    const C = eyeCenters[s > 0 ? 1 : 0], pts = [];
    for (let i = 0; i <= n; i++) {
      const u = -0.92 + 1.84 * (i / n), lx = xm + u * hw;
      const ly = dv > 0 ? lidY(L, u, true) + dv : lidY(L, u, false) + dv;
      const x = C[0] + s * lx, y = C[1] + ly;
      const rr = Math.hypot(x - C[0], y - C[1]);
      const zz = C[2] + Math.sqrt(Math.max(0, (R + P.lidT + 0.0006) ** 2 - rr * rr));
      pts.push([x, y, zz]);
    }
    return pts;
  };
  const folds = [], rolls = [];
  for (const s of [-1, 1]) {
    folds.push(strand(lidArc(s, 0.0085), [0.0009, 0.0014, 0.0018, 0.0019, 0.0018, 0.0015, 0.0011, 0.0008].map((r) => r * (P.fold ?? 1)), 0.002));
    rolls.push(strand(lidArc(s, -0.0026), [0.0004, 0.0007, 0.0009, 0.001, 0.0009, 0.0008, 0.0006, 0.0004], 0.0015));
  }
  skull = union(0.0035, skull, ...folds);
  skull = union(0.002, skull, ...rolls);

  // --- nose: root between the eyes, a straight bridge (a faint nasal hump on the male face), side walls, a bilobed tip, columella, alar wings,
  // nostrils ------------------------------------------------------------------------------------------------------------------------------------
  const N = P.nose, NW = P.noseW, tY = P.tipY, tZ = P.tipZ;
  const tipX = -0.0004 * A; // a hair off centre
  const root = ellipsoid(0, ey + 0.0105, 0.0875, 0.0085 * NW, 0.009, 0.0062);
  const bridge = capsule([0, ey + 0.009, 0.0898], [tipX, tY + 0.0085, tZ - 0.0055], 0.0056 * N * NW, 0.0074 * N * NW);
  const hump = ellipsoid(0, ey - 0.0075, 0.1005, 0.0056 * NW, 0.0085, 0.0032 * Math.max(P.hump, 0.01));
  const sideWalls = ellipsoidRot(0, tY + 0.0105, 0.0925, 0.0128 * N * NW, 0.0215 * N, 0.0115, -0.32, 0, 0);
  const domes = [-1, 1].map((s) => ellipsoid(tipX + s * 0.0036 * NW, tY, tZ - 0.0058, 0.006 * N * NW, 0.0066 * N, 0.0063 * N));
  const supratip = ellipsoid(tipX, tY + 0.0062, tZ - 0.0072, 0.0068 * NW, 0.0062, 0.0058);
  const columella = capsule([tipX, tY - 0.005, tZ - 0.0065], [0, tY - 0.0105, tZ - 0.0185], 0.0034 * NW, 0.0037 * NW);
  const alae = [-1, 1].map((s) => ellipsoidRot(tipX + s * 0.0116 * N * NW, tY - 0.0055, tZ - 0.0205, 0.0057 * N, 0.0064 * N, 0.0078 * N, 0.15, s * 0.45, 0));
  skull = union(0.009, skull, root, sideWalls);
  skull = P.hump > 0 ? union(0.006, skull, bridge, hump, supratip) : union(0.006, skull, bridge, supratip);
  skull = union(0.0042, skull, ...domes, columella);
  skull = union(0.005, skull, ...alae);
  const nostrils = [-1, 1].map((s) => ellipsoidRot(tipX + s * 0.0066 * NW, tY - 0.0092, tZ - 0.0138, 0.0031 * NW, 0.0021, 0.0058, 0.42, s * 0.32, 0));
  skull = nostrils.reduce((acc, n) => subtract(acc, n, 0.0022), skull);

  // --- mouth: philtrum columns, lips with volume, corners -----------------------------------------------------------------------------------------
  const MW = P.mouthW, LU = P.lipU, LD = P.lipD;
  const cornerY = (s) => MY + 0.0004 + (s > 0 ? 0.0003 * A : 0);
  const philtrum = [-1, 1].map((s) => capsule([s * 0.0036, tY - 0.0105, tZ - 0.0205], [s * 0.0058, MY + 0.0085, 0.0948], 0.0021, 0.0026));
  const lipUpper = ellipsoid(0, MY + 0.0046, 0.0912, MW * 0.84, 0.0061 * LU, 0.0086);
  const tubercle = ellipsoid(0, MY + 0.0022, 0.095, 0.0058, 0.0031 * LU, 0.0045);
  const bow = [-1, 1].map((s) => ellipsoid(s * 0.0056, MY + 0.0078 * LU, 0.0932, 0.0056, 0.0027, 0.0045));
  const lipLower = ellipsoid(0, MY - 0.0058 * LD, 0.0898, MW * 0.76, 0.0068 * LD, 0.009);
  const lowerSides = [-1, 1].map((s) => ellipsoid(s * 0.0085, MY - 0.005 * LD, 0.0898, 0.0085, 0.0058 * LD, 0.0068));
  const corners = [-1, 1].map((s) => ellipsoid(s * MW * 0.97, cornerY(s), 0.0795, 0.0034, 0.0034, 0.0036));
  const lips = union(0.0034, lipUpper, lipLower, ...bow, tubercle, ...lowerSides, ...corners);
  skull = union(0.005, skull, ...philtrum);
  skull = union(0.0042, skull, lips);
  // the lip seam (a thin cut at the front, the lips touch), the mouth cavity behind it (the jaw bone opens it), teeth and a tongue
  const slit = union(0.0008,
    ...[-1, 1].map((sd) => ellipsoidRot(sd * 0.0085 * (MW / 0.0236), MY + 0.0002 + (sd > 0 ? 0.00015 * A : 0), 0.0905, 0.0108 * (MW / 0.0236), 0.0006, 0.0125, 0, 0, sd * -0.035)),
    ellipsoid(0, MY + 0.0001, 0.083, 0.0165 * (MW / 0.0236), 0.0015, 0.0105));
  // phase 6 (realism kit): a wider cavity, a thin vestibule behind the lips across the whole mouth, teeth on a curved dental arch and the
  // tongue (mouthInterior); the jaw split inside the mouth is sharp at the bite plane and the lip seam is opened in the bake (P.mouthInner)
  const cavity = ellipsoid(0, MY - 0.0026, 0.0615, 0.0185 * (MW / 0.0236), 0.009, 0.0265);
  const vestibule = ellipsoid(0, MY - 0.0008, 0.081, MW * 0.9, 0.0042, 0.0085);
  skull = subtract(skull, slit, 0.001);
  skull = subtract(skull, cavity, 0.004);
  skull = subtract(skull, vestibule, 0.003);
  const mouthIn = mouthInterior({ MY, front: 0.0835, halfW: 0.0175 * (MW / 0.0236), depth: 0.016, tooth: P.tooth || [0.78, 0.74, 0.66], upper: [MY - 0.0009, MY + 0.0075], lower: [MY - 0.0105, MY - 0.0038] });
  const { teethU, teethL, tongue } = mouthIn;
  skull = union(0.0008, skull, teethU, teethL, tongue);
  P.mouthInner = { bite: mouthIn.bite, zMax: 0.0875, halfW: 0.021, mw: MW, cutW: MW * 0.68 };

  // --- ears: auricle plane turned out at the back (~20 degrees) and leaning back (~15 degrees); helix rim, antihelix with its two crura, concha
  // bowl, tragus, antitragus, a soft lobe. The top of the ear is level with the brows, the lobe with the base of the nose. ------------------------
  const EAR = P.ear, EL = P.earLen;
  const earFrames = [];
  const ears = [-1, 1].map((s) => {
    const n = norm([s * Math.cos(0.36), 0, Math.sin(0.36)]);          // outward face of the auricle
    let U = norm([0, Math.cos(0.26), -Math.sin(0.26)]);              // up along the ear, leaning back
    U = norm(madd(U, [n, -(U[0] * n[0] + U[1] * n[1] + U[2] * n[2])]));
    let V = norm(cross(U, n)); if (V[2] < 0) V = [-V[0], -V[1], -V[2]]; // forward within the ear plane
    const C = [s * (0.0702 * W + 0.0006 * EAR), P.earY, -0.0185];
    earFrames.push({ C, n, U, V, s });
    const at = (a, b, c = 0) => madd(C, [V, a * EAR], [U, b * EAR * (EL / 0.0625)], [n, c * EAR]);
    const disc = ellipsoidAxes(at(-0.0015, 0.0, -0.0006), V, U, n, 0.0158 * EAR, 0.0305 * EAR * (EL / 0.0625), 0.0042 * EAR);
    const rimPts = [[0.0062, 0.0085], [0.0045, 0.022], [-0.002, 0.0298], [-0.0115, 0.0262], [-0.0168, 0.0145], [-0.0178, 0.0], [-0.0158, -0.0125], [-0.0105, -0.0215]];
    const helix = strand(rimPts.map(([a, b], i) => at(a, b, 0.0024 + (i > 1 && i < 6 ? 0.0006 : 0))), [0.0019, 0.0027, 0.003, 0.003, 0.0031, 0.003, 0.0027, 0.0022].map((r) => r * EAR), 0.0022);
    const antihelix = strand([at(-0.0058, -0.0115, 0.0024), at(-0.0085, -0.002, 0.0028), at(-0.0085, 0.0085, 0.0028), at(-0.0045, 0.0185, 0.0024)], [0.0021, 0.0025, 0.0024, 0.0016].map((r) => r * EAR), 0.002);
    const crusInf = strand([at(-0.0085, 0.0075, 0.0026), at(-0.003, 0.0118, 0.0024), at(0.0035, 0.012, 0.0018)], [0.0019, 0.0017, 0.0012].map((r) => r * EAR), 0.0016);
    const lobe = ellipsoidAxes(at(-0.0055, -0.0245, 0.0004), V, U, n, 0.0082 * EAR, 0.0078 * EAR, 0.0036 * EAR);
    const tragus = ellipsoidAxes(at(0.0102, -0.0042, 0.0016), V, U, n, 0.0034 * EAR, 0.0046 * EAR, 0.0028 * EAR);
    const antitragus = ellipsoidAxes(at(-0.0035, -0.0162, 0.0022), V, U, n, 0.0034 * EAR, 0.0028 * EAR, 0.0022 * EAR);
    const concha = ellipsoidAxes(at(0.0012, -0.0035, 0.0042), V, U, n, 0.0082 * EAR, 0.0118 * EAR, 0.0058 * EAR);
    const scapha = ellipsoidAxes(at(-0.011, 0.012, 0.0045), V, U, n, 0.0042 * EAR, 0.012 * EAR, 0.0026 * EAR);
    let ear = union(0.0028, disc, helix, lobe);
    ear = union(0.0018, ear, antihelix, crusInf, antitragus);
    ear = subtract(ear, concha, 0.0024);
    ear = subtract(ear, scapha, 0.0016);
    return union(0.0014, ear, tragus);
  });
  skull = union(0.0042, skull, ...ears);

  // --- soft dents (gaussian pushes of the surface): temples, nasion, alar creases, nasolabial folds (faint), philtrum groove, mentolabial
  // groove, cheek hollow under the zygoma, tear trough, the upper-lid crease (under the fold) ------------------------------------------------------
  const surfZ = (x, y, z0 = 0.0) => surfaceZ(skull, x, y, 0.16, z0);
  const onFace = (x, y, lift = 0) => [x, y, surfZ(x, y) + lift];
  const D = [];
  const nl = P.nasolabial ?? 1;
  for (const s of [-1, 1]) {
    const C = eyeCenters[s > 0 ? 1 : 0];
    D.push({ a: onFace(s * 0.0205 * NW, tY - 0.002), b: onFace(s * 0.0225, MY - 0.002), w: 0.0042, amp: 0.0009 * nl });        // nasolabial fold
    D.push({ a: onFace(s * 0.0163 * NW, tY + 0.003), b: onFace(s * 0.0166 * NW, tY - 0.008), w: 0.0016, amp: 0.0007 });      // alar-facial groove
    D.push({ a: onFace(C[0] + s * 0.0145, C[1] + 0.0095), b: onFace(C[0] - s * 0.007, C[1] + 0.0098), w: 0.0024, amp: 0.0007 }); // lid crease (under the fold)
    D.push({ a: onFace(C[0] - s * 0.009, C[1] - 0.0115), b: onFace(C[0] + s * 0.01, C[1] - 0.0138), w: 0.0036, amp: 0.0007 * (P.trough ?? 1) });  // tear trough / lid-cheek junction
    D.push({ a: [s * 0.0655 * W, 0.03, 0.04], b: [s * 0.0675 * W, 0.04, 0.016], w: 0.014, amp: 0.0016 });                        // temple
    D.push({ a: onFace(s * 0.043 * W, -0.032), b: onFace(s * 0.046 * W, -0.045), w: 0.011, amp: 0.0007 * (P.hollow ?? 1) });     // under the cheekbone
    D.push({ a: onFace(s * 0.0055, MY + 0.0175), b: onFace(s * 0.0058, MY + 0.0098), w: 0.0017, amp: -0.0004 });                // philtral columns (raise)
  }
  for (const s of [-1, 1]) D.push({ a: onFace(s * (P.mouthW + 0.003), MY + 0.001), b: onFace(s * (P.mouthW + 0.004), MY - 0.003), w: 0.0026, amp: 0.0006 * (P.cornerDent ?? 1) }); // mouth corners
  D.push({ a: onFace(0, MY + 0.017), b: onFace(0, MY + 0.0095), w: 0.0024, amp: 0.0006 });                                         // philtrum groove
  D.push({ a: onFace(-0.011, MY - 0.0158), b: onFace(0.011, MY - 0.0158), w: 0.0032, amp: 0.0016 });                              // mentolabial groove
  D.push({ a: onFace(0, ey + 0.012), b: onFace(0, ey + 0.012), w: 0.0055, amp: 0.0008 });                                          // nasion
  if (P.extraDents) D.push(...P.extraDents(onFace));
  const raw = skull;
  const shape = surfaceBumps(raw, D, { band: 0.01 });

  P.mouthY = MY; // jawWeight() reads it
  const F = { lips, slit, cavity, vestibule, mouthIn, teethU, teethL, tongue, nostrils, fissures, eyeCenters, mounds, folds, ears, earFrames, MY, tY, tZ, lens, xm, hw };
  const head = {
    P, shape, raw, bare, eyeCenters, lips, slit, cavity, sockets: fissures, features: F, lids: L,
    lipRegion: { c: [0, MY - 0.0008, 0.0915], r: [P.mouthW + 0.003, 0.0118, 0.011] },
    neckAxis: { a: NECK_A, b: NECK_B, ra: nr0, rb: nr1 },
    bounds: { min: [-0.12, -0.27, -0.14], max: [0.12, 0.15, 0.16] }
  };
  head.colorFn = paint ? paint(head) : () => [0.8, 0.62, 0.54];
  return head;
}

// --- shared skin painting (both customers) ------------------------------------------------------------------------------------------------------
// The realism kit's faceTone() does the tone variation of the face (redder ears / nose / cheeks, darker lids, crease and under-eye, perioral and
// jaw-line shade, light-catching planes, mottling); on top of it: the lips (a natural lip colour with a ~1 mm soft border, a lower-lip sheen),
// the mouth interior, the nostrils, the fissure walls (a wet pink-brown rim, the caruncle pink in the inner corner, a soft dark lash line along
// the upper lid) and the character's own extras (`look.extra`: stubble, freckles, makeup).
export function paintSkin(head, look) {
  const { P, features: F } = head;
  const MY = F.MY, L = P.lids;
  const tone = faceTone({
    eyes: F.eyeCenters, noseTip: [0, F.tY, F.tZ - 0.004], mouth: [0, MY, 0.093], mouthW: P.mouthW,
    ears: F.earFrames.map((f) => [f.C[0], f.C[1], f.C[2]]), chin: [0, P.chinY + 0.014, P.chinZ - 0.004], hairline: P.hairline, jawY: P.gonY + 0.004
  }, { depth: 0, ...(look.tone || {}) });
  return (p) => {
    let c = tone(p, look.skin);
    c = tint3(c, [c[0] * 0.985, c[1] * 0.985, c[2] * 1.0], smoothstep(-0.085, -0.15, p[1]) * 0.6); // the neck a touch cooler
    if (look.extra) c = look.extra(p, c);
    // lips: a natural lip colour with a soft border (the vermilion fades into the skin over ~1 mm), the upper lip a shade darker
    const dl = F.lips.d(p[0], p[1], p[2]);
    const lipT = (1 - smoothstep(-0.0006, 0.0011, dl)) * smoothstep(MY - 0.016, MY - 0.0115, p[1]);
    if (lipT > 0) {
      const up = p[1] > MY + 0.0002;
      let lc = up ? [look.lip[0] * 0.9, look.lip[1] * 0.86, look.lip[2] * 0.88] : look.lip;
      lc = tint3(lc, [lc[0] * 1.1, lc[1] * 1.12, lc[2] * 1.1], up ? 0 : 0.5 * gauss3(p, [0, MY - 0.006, 0.097], 0.008, 0.003, 0.01)); // lower-lip sheen
      c = tint3(c, lc, lipT);
    }
    // mouth: lip seam, cavity walls, teeth, tongue
    // the inner lips a moist dark red, the cavity darker deeper in, then the teeth and the tongue (mouthInterior)
    const ds = F.slit.d(p[0], p[1], p[2]), dc = Math.min(F.cavity.d(p[0], p[1], p[2]), F.vestibule.d(p[0], p[1], p[2]));
    if (dc < 0.002 || ds < 0.0006) {
      const inC = tint3([0.3, 0.1, 0.09], [0.05, 0.016, 0.016], 1 - smoothstep(0.062, 0.088, p[2]));
      c = tint3(c, inC, 1 - smoothstep(-0.0012, 0.0016, Math.min(ds * 2.2, dc)));
    }
    if (Math.abs(p[0]) < P.mouthW * 0.85 && p[2] > 0.075) c = tint3(c, [0.26, 0.1, 0.1], 0.55 * (1 - smoothstep(0.0003, 0.001, Math.abs(p[1] - MY - 0.0002))) * (1 - smoothstep(P.mouthW * 0.45, P.mouthW * 0.82, Math.abs(p[0]))));
    c = F.mouthIn.color(p, c);
    // nostrils: dark inside, a soft warm shade at the rim
    const dn = Math.min(F.nostrils[0].d(p[0], p[1], p[2]), F.nostrils[1].d(p[0], p[1], p[2]));
    if (dn < 0.0012) c = tint3(c, [0.3, 0.13, 0.11], (1 - smoothstep(-0.0015, 0.0008, dn)) * 0.7);
    // eye fissure walls: a wet pink-brown rim rolling into the eye, the caruncle pink at the inner corner, the lash line on the upper lid
    for (let i = 0; i < 2; i++) {
      const fz = F.fissures[i], s = fz.s, C = F.eyeCenters[i];
      const df = fz.d(p[0], p[1], p[2]);
      if (df > 0.0035) continue;
      const lx = s * (p[0] - C[0]), ly = p[1] - C[1];
      const u = (lx - F.xm) / F.hw;
      const rim = 1 - smoothstep(-0.0008, 0.0024, df);
      c = tint3(c, [0.62, 0.4, 0.38], 0.5 * rim);
      c = tint3(c, [0.8, 0.47, 0.46], (1 - smoothstep(-0.88, -0.66, u)) * (1 - smoothstep(-0.0006, 0.0018, df)));
      const upper = smoothstep(-0.0004, 0.0018, ly - mix(L.inner[1], L.outer[1], clamp((u + 1) / 2, 0, 1)));
      const lashK = look.lash * (0.25 + 0.75 * upper) * smoothstep(-0.85, -0.55, u);
      c = tint3(c, look.lashColor, lashK * (1 - smoothstep(-0.0006, 0.001 + 0.0008 * upper, df)));
    }
    return c;
  };
}

// Customer A: fair, slightly ruddy skin, a light stubble shadow over the jaw, chin and upper lip, a few faint freckles over the nose.
export const VA_SKIN = [0.78, 0.6, 0.5];
export function buildHeadVisitorA(opts = {}) {
  return sculptRealHead({
    // customer A's own face: a slightly long oval with a defined jaw and a firm chin, a straight, medium nose, a wide mouth with medium lips,
    // deep-ish set eyes (phase 5: shorter, less projecting nose; wider mouth; stronger chin; a narrower lower face)
    // phase 6: a shorter midface and lower face (nose tip, mouth and chin raised, the jaw angle a little higher), a touch wider
    W: 0.985, jaw: 0.98, jawX: 0.0478, chinW: 1.02, chinZ: 0.0915, chinY: -0.0975, gonY: -0.0685, masseter: 0.85, brow: 1.05, nose: 0.88, noseW: 0.92, hump: 0.3,
    tipZ: 0.1095, tipY: -0.0222, mouthW: 0.0258, mouthY: -0.0528, lipU: 1.08, lipD: 1.1, fold: 0.8, cheekPad: 0.92, nasolabial: 0.45, hollow: 0.45, buccal: 0.8, trough: 0.5,
    ...opts
  }, (head) => {
    const { P, features: F } = head;
    const MY = F.MY;
    const skin = opts.skin || VA_SKIN;
    // beard shadow (a man in his thirties, shaved this morning): the upper lip, the chin, the jaw line and under the jaw, a cool darker
    // tone with a fine stipple of short hairs; it fades out on the cheeks and stops at the lips
    const stubble = (p, c) => {
      const ax = Math.abs(p[0]);
      const offLips = smoothstep(0.0003, 0.0018, F.lips.d(p[0], p[1], p[2]));
      const upperLip = gauss3(p, [0, MY + 0.0105, 0.094], 0.019, 0.0058, 0.025);
      const chin = smoothstep(MY - 0.007, MY - 0.014, p[1]) * (1 - smoothstep(0.03, 0.05, ax)) * smoothstep(-0.13, -0.105, p[1]);
      const jaw = smoothstep(0.028, 0.045, ax) * smoothstep(-0.032, -0.06, p[1]) * smoothstep(-0.125, -0.1, p[1]) * smoothstep(-0.03, 0.0, p[2]);
      const under = smoothstep(-0.085, -0.1, p[1]) * smoothstep(-0.13, -0.11, p[1]) * smoothstep(-0.01, 0.02, p[2]);
      const k = Math.max(upperLip, chin, jaw, under * 0.8) * offLips;
      if (k <= 0.002) return c;
      const stip = noise3(p[0] * 1100, p[1] * 1100, p[2] * 1100);
      return tint3(c, [c[0] * 0.8, c[1] * 0.8, c[2] * 0.85], k * (0.17 + 0.13 * stip));
    };
    const freckles = (p, c) => {
      const fz = Math.max(gauss3(p, [0, P.eyeY - 0.012, 0.1], 0.03, 0.012, 0.03), gauss3(p, [0.038, -0.006, 0.07], 0.018, 0.012, 0.02), gauss3(p, [-0.038, -0.006, 0.07], 0.018, 0.012, 0.02));
      if (fz < 0.15) return c;
      const cs = 0.0036, ci = Math.floor(p[0] / cs), cj = Math.floor(p[1] / cs), ck = Math.floor(p[2] / cs);
      let best = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) {
        const i = ci + a, j = cj + b, k = ck + d;
        if (hash3(i, j, k) < 0.78) continue;
        const cx = (i + hash3(i + 7, j, k)) * cs, cyy = (j + hash3(i, j + 3, k)) * cs, czz = (k + hash3(i, j, k + 5)) * cs;
        const r = 0.0006 + 0.0005 * hash3(i + 1, j + 9, k + 2);
        best = Math.max(best, 1 - smoothstep(r * 0.5, r * 1.5, Math.hypot(p[0] - cx, p[1] - cyy, p[2] - czz)));
      }
      return tint3(c, [c[0] * 0.86, c[1] * 0.79, c[2] * 0.75], 0.26 * Math.min(1, fz * 1.4) * best);
    };
    return paintSkin(head, {
      skin, lip: [0.7, 0.45, 0.43], lash: 0.8, lashColor: [0.22, 0.15, 0.11],
      tone: { red: 0.9, lids: 0.6, underEye: 0.12, perioral: 0.6, highlight: 0.6, ears: 1, neck: 1, mottle: 1, seed: 5 },
      extra: (p, c) => freckles(p, stubble(p, c))
    });
  });
}
