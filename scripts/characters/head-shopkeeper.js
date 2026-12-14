// The boss's head (art direction v2, realism pass): an ORIGINAL adult face built from scratch in the same interface as head.js / head-v2.js
// (HEAD-LOCAL coordinates: origin = skull centre, +z forward, +x = the character's left), so character-builder.js, jawWeight() and the
// runtime eye / lid builder work unchanged.
//
// Design: a believable adult man, sculpted from anatomical landmarks (not measured on any photograph): adult proportions at headScale 1
// (about 23 cm chin to crown, 14.5 cm wide), eyes at mid-height of the head, one eye width between the eyes; an oval face with soft
// cheekbones, a straight nose with a rounded, fairly broad tip and visible alar wings, full lips (the lower one fuller) under a short
// philtrum, a defined jaw angle and a rounded chin, sculpted ears (helix, antihelix, concha, tragus, lobe) between eye and nose-base
// height, a real neck (sterno-mastoid ridges, larynx). Subtle asymmetry. Every number below is a parameter of this one face.
//
// The eye region matches the runtime eyes of character.js ("real" eyes, def.eyes.real): the almond fissure cut here is the runtime lid
// lines (def.eyes.lids, passed in as P.lids) opened by a small margin, so the runtime lid margins sit just inside the skin's fold.
import { ellipsoid, ellipsoidRot, ellipsoidAxes, capsule, union, subtract, smoothstep, mix, clamp, fromFn, smax } from "./sdf.js";
import { surfaceZ } from "./head.js";
import { translate } from "./util.js";
import { polyTube, surfaceBumps, faceTone, gauss3, tintC, shade, v3, mouthInterior } from "./realism.js";

// Lid lines shared with the runtime eyes (head-local metres, relative to the eye centre; x > 0 = towards the temple).
// inner / outer: the corners [x, y]; upper / lower: height of the lid margin at the top of its arch (above / below the corner line);
// pow: fullness of the arch; peak: where the arch peaks (-1 inner corner .. 1 outer corner).
export const BOSS_LIDS = {
  inner: [-0.0136, -0.0010], outer: [0.0156, 0.0010],
  upper: 0.0050, upperPow: 0.62, upperPeak: -0.12,
  lower: 0.0054, lowerPow: 0.8, lowerPeak: 0.18
};

export const HEAD_SHOPKEEPER_DEFAULTS = {
  skin: [0.3, 0.205, 0.17], lipColor: [0.28, 0.15, 0.14], lipLower: [0.36, 0.2, 0.19], blush: 0.35,
  faceW: 1, jaw: 1, chin: 1, cheek: 1, nose: 1, noseW: 1, lip: 1, lipFull: 1, ear: 1, neck: 1, browRidge: 1,
  eyeGap: 0.031, eyeY: 0.006, eyeR: 0.012, eyeZ: 0.0632, lids: BOSS_LIDS, hairline: 0.082
};

// y of a lid line at the fissure coordinate u (-1 inner corner .. 1 outer corner), relative to the eye centre
export function lidLine(L, u, upper) {
  const t = (clamp(u, -1, 1) + 1) / 2;
  const base = mix(L.inner[1], L.outer[1], t);
  const pk = upper ? L.upperPeak : L.lowerPeak;
  // skewed arch: u is remapped so the arch peaks at `pk`
  const v = u < pk ? (u - pk) / (1 + pk) : (u - pk) / (1 - pk);
  const arch = Math.pow(Math.max(0, 1 - v * v), upper ? L.upperPow : L.lowerPow);
  return upper ? base + L.upper * arch : base - L.lower * arch;
}

function earShape(s, P, skull) {
  const E = P.ear;
  const tilt = 0.27, out = 0.36; // tilted back ~15 deg, standing off the head ~20 deg at the back
  const V = [0, Math.cos(tilt), -Math.sin(tilt)];
  const U0 = [0, -Math.sin(tilt), -Math.cos(tilt)];
  const W0 = [s, 0, 0];
  const U = v3.add(v3.mul(U0, Math.cos(out)), v3.mul(W0, Math.sin(out)));
  const W = v3.sub(v3.mul(W0, Math.cos(out)), v3.mul(U0, Math.sin(out)));
  // attachment: just outside the skull surface at the tragus
  let x0 = 0.05;
  while (x0 < 0.1 && skull.d(s * x0, -0.004, -0.014) < 0) x0 += 0.0005;
  const O = [s * (x0 - 0.0015), -0.004, -0.014];
  const at = (u, v, w) => v3.add(O, v3.add(v3.mul(U, u * E), v3.add(v3.mul(V, v * E), v3.mul(W, w * E))));
  const ring = (a0, a1, n, w, r0, r1) => {
    const pts = [], rad = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = (a0 + (a1 - a0) * t) * Math.PI / 180;
      pts.push(at(0.0112 - 0.0156 * Math.cos(a), 0.003 + 0.0292 * Math.sin(a), w));
      rad.push((r0 + (r1 - r0) * t) * E);
    }
    return polyTube(pts, rad);
  };
  const plate = ellipsoidAxes(at(0.0112, 0.0015, 0.0012), U, V, W, 0.0164 * E, 0.0305 * E, 0.0042 * E);
  const helix = ring(28, 252, 22, 0.0032, 0.0022, 0.0027);
  const crus = polyTube([at(-0.0035, 0.0105, 0.0026), at(0.0015, 0.0085, 0.0022), at(0.0065, 0.0075, 0.0012)], [0.0024 * E, 0.002 * E, 0.0014 * E]);
  const antihelix = union(0.0016,
    polyTube([at(0.0155, -0.0125, 0.0028), at(0.019, -0.002, 0.0032), at(0.0188, 0.0085, 0.003), at(0.0135, 0.0215, 0.0026)], [0.0021 * E, 0.0023 * E, 0.002 * E, 0.0015 * E]),
    polyTube([at(0.0188, 0.0085, 0.003), at(0.0105, 0.0125, 0.0026), at(0.0035, 0.0128, 0.002)], [0.0018 * E, 0.0015 * E, 0.0012 * E])
  );
  const tragus = ellipsoidAxes(at(-0.0038, -0.0058, 0.0035), U, V, W, 0.0034 * E, 0.0052 * E, 0.0032 * E);
  const antitragus = ellipsoidAxes(at(0.0135, -0.0138, 0.0034), U, V, W, 0.0042 * E, 0.0032 * E, 0.0028 * E);
  const lobe = ellipsoidAxes(at(0.0098, -0.0212, 0.0014), U, V, W, 0.0088 * E, 0.0088 * E, 0.0036 * E);
  let ear = union(0.0026, plate, helix, crus, lobe);
  ear = union(0.0016, ear, antihelix, tragus, antitragus);
  // concha bowl and the scapha groove under the helix rim
  const concha = ellipsoidAxes(at(0.0078, -0.0015, 0.0052), U, V, W, 0.0078 * E, 0.0098 * E, 0.0052 * E);
  ear = subtract(ear, concha, 0.0018);
  // canal shadow pit at the front of the concha
  ear = subtract(ear, ellipsoidAxes(at(0.0025, -0.0035, 0.002), U, V, W, 0.0028 * E, 0.0032 * E, 0.006 * E), 0.0016);
  return { shape: ear, O, at, U, V, W };
}

export function buildHeadShopkeeper(opts = {}) {
  const P = { ...HEAD_SHOPKEEPER_DEFAULTS, ...opts };
  const L = P.lids;
  const W = P.faceW, J = P.jaw, N = P.nose, NW = P.noseW;
  const e = P.eyeGap, ey = P.eyeY, R = P.eyeR;
  const MY = -0.0605; // mouth line (jawWeight() reads P.mouthY)

  // --- skull and face masses ----------------------------------------------------------------------------------------
  const cranium = ellipsoid(0, 0.03, -0.017, 0.0705 * W, 0.0875, 0.094);
  const forehead = ellipsoid(0, 0.038, 0.025, 0.0575 * W, 0.068, 0.0595);
  const midface = ellipsoid(0, -0.031, 0.0285, 0.0465 * W, 0.05, 0.0545);
  const cheekbones = [-1, 1].map((s) => ellipsoidRot(s * 0.0462 * W, -0.0095, 0.0485, 0.0202 * P.cheek, 0.0128 * P.cheek, 0.0188 * P.cheek, 0, s * 0.42, s * -0.12));
  const arches = [-1, 1].map((s) => capsule([s * 0.0545 * W, -0.005, 0.038], [s * 0.0638 * W, -0.007, 0.0], 0.0076, 0.0068));
  // mandible: ramus (ear -> jaw angle) and body (jaw angle -> chin), with the soft tissue over it
  const ramus = [-1, 1].map((s) => capsule([s * 0.049 * W, -0.014, -0.025], [s * 0.0432 * J, -0.0765, -0.02], 0.0102, 0.0105));
  const body = [-1, 1].map((s) => capsule([s * 0.0432 * J, -0.0765, -0.02], [s * 0.017 * P.chin, -0.0945, 0.063], 0.0105, 0.0118));
  const chin = ellipsoid(0, -0.0895, 0.0695, 0.0188 * P.chin, 0.0158 * P.chin, 0.0182 * P.chin);
  const mentalis = ellipsoid(0, -0.0848, 0.0795, 0.0122 * P.chin, 0.0112, 0.0086);
  // the lower face: one smooth U-shaped mass from jaw to jaw (no separate jowl / snout blobs) and the dental arch the lips sit on
  const lowerFace = ellipsoid(0, -0.0625, 0.0355, 0.0425 * W, 0.0385, 0.0505);
  const arch = ellipsoid(0, -0.0585, 0.0625, 0.0268, 0.0205, 0.0278);
  const upperLipSkin = ellipsoid(0, -0.0462, 0.0832, 0.0205, 0.0122, 0.011);
  // soft fill between the nose and the cheek (no deep nasojugal valley)
  const nasoCheek = [-1, 1].map((s) => ellipsoidRot(s * 0.0205, -0.0105, 0.0685, 0.0105, 0.0145, 0.0085, 0, s * 0.5, 0));
  let skull = union(0.028, cranium, forehead, midface, ...cheekbones);
  skull = union(0.014, skull, ...arches);
  skull = union(0.016, skull, ...ramus, ...body, chin, lowerFace);
  skull = union(0.012, skull, mentalis, arch, upperLipSkin);
  skull = union(0.012, skull, ...nasoCheek);

  // --- neck: an elliptic column (slender adult male, ~36 cm round), sterno-mastoids, larynx ---------------------------------
  const NK = P.neck;
  const neckCol = fromFn((x, y, z) => {
    const t = clamp((-0.06 - y) / 0.2, 0, 1);
    const zc = mix(-0.036, -0.021, t), a = mix(0.0455, 0.0575, Math.pow(t, 0.8)) * NK, b = mix(0.0462, 0.0518, t) * NK;
    const rho = Math.hypot(x / a, (z - zc) / b);
    const dr = (rho - 1) * Math.min(a, b) * 0.95;
    return smax(dr, smax(y - (-0.035), (-0.275) - y, 0.01), 0.01);
  }, [0, -0.16, -0.025], 0.16);
  const scm = [-1, 1].map((s) => capsule([s * 0.0475, -0.03, -0.046], [s * 0.0125, -0.212, 0.022], 0.0088 * NK, 0.0085 * NK));
  const larynx = ellipsoid(0, -0.1285, 0.0172, 0.0082, 0.0125, 0.0068);
  skull = union(0.013, skull, neckCol);
  skull = union(0.012, skull, ...scm, larynx);

  // --- brow ridge, glabella, temples --------------------------------------------------------------------------------
  const BR = P.browRidge;
  const brows = [-1, 1].map((s) => capsule([s * 0.0075, 0.0335, 0.0805], [s * 0.0505, 0.0305, 0.0605], 0.0075 * BR, 0.006 * BR));
  const glabella = ellipsoid(0, 0.0325, 0.0808, 0.0118, 0.0088, 0.0068);
  skull = union(0.016, skull, ...brows, glabella);

  // --- nose: straight dorsum, rounded and fairly broad tip, alar wings, columella, nostrils ------------------------------------
  const NZ = [0, 0, 0];
  const dorsum = capsule([0, 0.0195, 0.0772], [0, -0.0135, 0.1003], 0.0052 * N, 0.0078 * N);
  const sidewalls = [-1, 1].map((s) => capsule([s * 0.0058, 0.01, 0.0762], [s * 0.0095 * NW, -0.018, 0.0888], 0.0058, 0.0068));
  const tipC = ellipsoid(0, -0.0228, 0.1012, 0.0087 * NW * N, 0.0077 * N, 0.0079 * N);
  const domes = [-1, 1].map((s) => ellipsoid(s * 0.0042 * NW, -0.0232, 0.1036, 0.0059 * N, 0.006 * N, 0.0062 * N));
  const columella = capsule([0, -0.0295, 0.1012], [0, -0.0358, 0.0915], 0.0032, 0.0034);
  // alar wings: wedge-shaped, tucked against the tip and the cheek (not separate balls)
  const alae = [-1, 1].map((s) => ellipsoidRot(s * 0.0126 * NW, -0.0283, 0.0888, 0.0056 * N, 0.0068 * N, 0.0094 * N, 0.12, s * 0.5, s * 0.18));
  let nose = union(0.008, dorsum, ...sidewalls);
  nose = union(0.006, nose, tipC, ...domes, columella);
  nose = union(0.0058, nose, ...alae);
  skull = union(0.0135, skull, nose);
  // nostrils: openings seen from below, a darker shadow in their throat
  const nostrils = [-1, 1].map((s) => ellipsoidRot(s * 0.0076 * NW, -0.0327, 0.0942, 0.0038 * NW, 0.0023, 0.0062, 0.36, s * 0.18, s * 0.2));
  skull = nostrils.reduce((acc, n) => subtract(acc, n, 0.002), skull);

  // --- mouth: full lips (the lower one fuller), cupid's bow, philtrum columns, vermilion edge, soft corners ----------------
  const LP = P.lip, LF = P.lipFull, MW = 0.0258 * LP; // half width: the corners fall roughly under the inner edge of the irises
  // phase 6: the lips taper into the corners (an outer, thinner, set-back segment on each side) and the corners are small and tucked in (a
  // commissure, not a bulge); the tubercle and the fuller lower-lip centre stay
  const upperTub = ellipsoid(0, MY + 0.0052, 0.0938, 0.0082, 0.0058 * LF, 0.0066 * LF);
  const upperSides = [-1, 1].map((s) => ellipsoidRot(s * 0.0098, MY + 0.0046, 0.0902, 0.0092 * LP, 0.0051 * LF, 0.0068 * LF, 0, s * 0.42, s * 0.1));
  const upperOuter = [-1, 1].map((s) => ellipsoidRot(s * 0.0178 * LP, MY + 0.0026, 0.0856, 0.0074 * LP, 0.0033 * LF, 0.0056 * LF, 0, s * 0.62, s * 0.18));
  const lowerLip = [-1, 1].map((s) => ellipsoidRot(s * 0.0066, MY - 0.0058, 0.0899, 0.0102 * LP, 0.0073 * LF, 0.0083 * LF, -0.12, s * 0.32, s * -0.06));
  const lowerOuter = [-1, 1].map((s) => ellipsoidRot(s * 0.0168 * LP, MY - 0.0031, 0.0852, 0.0074 * LP, 0.0037 * LF, 0.0056 * LF, 0, s * 0.62, s * -0.16));
  const lowerMid = ellipsoid(0, MY - 0.0062, 0.0915, 0.0088, 0.007 * LF, 0.0071 * LF);
  const cornersM = [-1, 1].map((s) => ellipsoid(s * (MW - 0.0028), MY + 0.0001, 0.0772, 0.0031, 0.0034, 0.0042));
  const lipsU = union(0.0026, upperTub, ...upperSides, ...upperOuter);
  const lipsD = union(0.0028, ...lowerLip, lowerMid, ...lowerOuter);
  const lips = union(0.002, lipsU, lipsD);           // the vermilion (colour, gloss, the beard's bare margin)
  skull = union(0.0034, skull, lips);
  skull = union(0.0036, skull, ...cornersM);
  // philtrum columns (two soft ridges from the bow peaks to the columella base)
  const philtrum = [-1, 1].map((s) => capsule([s * 0.0046, MY + 0.0098, 0.0905], [s * 0.0032, -0.0362, 0.0885], 0.0017, 0.0015));
  skull = union(0.0026, skull, ...philtrum);
  // mouth slit (closed, a slight upward curl at the corners) and the cavity behind it (the jaw bone opens it while talking)
  const slit = fromFn((x, y, z) => {
    const u = x / MW;
    const yl = MY + 0.0006 * (1 - u * u) + 0.0007 * u * u * u * u;
    return Math.max(Math.abs(y - yl) - 0.0004, Math.abs(x) - MW * 0.96, 0.066 - z);
  }, [0, MY, 0.085], 0.04);
  // (the slit is open towards +z, so the set-back needs no change)
  const cavity = ellipsoid(0, MY - 0.0026, 0.0585, 0.0195 * LP, 0.0092, 0.0295);
  // the vestibule: a thin hollow behind the lips across the whole mouth (the opened seam always looks into the mouth, never into the head)
  const vestibule = ellipsoid(0, MY - 0.0008, 0.0805, MW * 1.0, 0.0042, 0.0085);
  skull = subtract(skull, slit, 0.0016);
  skull = subtract(skull, cavity, 0.007);
  skull = subtract(skull, vestibule, 0.003);
  // teeth on a curved dental arch and the tongue (realism kit); the jaw split inside the mouth is sharp at the bite plane (P.mouthInner)
  // (the upper incisors reach ~1.7 mm under the lip line: they show under the upper lip when the jaw opens; the rows are 2.8 mm apart)
  const mouthIn = mouthInterior({ MY, front: 0.0832, halfW: 0.0182 * LP, depth: 0.016, tooth: [0.7, 0.66, 0.58], upper: [MY - 0.0017, MY + 0.0072], lower: [MY - 0.0112, MY - 0.0045] });
  skull = union(0.0008, skull, mouthIn.teethU, mouthIn.teethL, mouthIn.tongue);
  P.mouthInner = { bite: mouthIn.bite, zMax: 0.0875, halfW: 0.021, mw: MW, cutW: MW * 0.74 };

  // --- eyes ------------------------------------------------------------------------------------------------------------
  // The runtime places a sphere of radius R at each eye centre and covers it with lid shells (character.js, real eyes). Here: the orbit
  // hollow under the brow, the lid mound over the globe, the almond fissure (the runtime lid lines opened by a margin), the lid crease,
  // the lower-lid edge and the tear trough. Slight asymmetry: the left eye sits 0.4 mm higher.
  const eyeCenters = [], fissures = [];
  for (const s of [-1, 1]) {
    const c = [s * e, ey + (s > 0 ? 0.0004 : 0), P.eyeZ];
    eyeCenters.push(c);
    // orbit hollow (between the brow ridge and the globe) and the soft lid mound over the globe
    skull = subtract(skull, ellipsoidRot(c[0] + s * 0.0015, c[1] + 0.0058, c[2] + 0.0105, 0.0185, 0.0105, 0.0105, 0.3, 0, s * -0.1), 0.0085);
    const mound = ellipsoidRot(c[0] + s * 0.0008, c[1] - 0.0002, c[2] + 0.0004, R + 0.0058, R + 0.0026, R + 0.0022, 0, s * 0.12, s * -0.05);
    skull = union(0.0055, skull, mound);
  }
  // the fissure: an extruded almond (runtime lid lines + margin), open towards the globe
  const marginU = 0.0019, marginL = 0.0008;
  for (let i = 0; i < 2; i++) {
    const c = eyeCenters[i], s = c[0] > 0 ? 1 : -1;
    const x0 = L.inner[0] - 0.0008, x1 = L.outer[0] + 0.0006, xm = (x0 + x1) / 2, hw = (x1 - x0) / 2;
    const cut = fromFn((x, y, z) => {
      const lx = (x - c[0]) * s, ly = y - c[1];
      const u = (lx - xm) / hw;
      const yu = lidLine(L, u, true) + marginU * Math.sqrt(Math.max(0, 1 - u * u)), yl = lidLine(L, u, false) - marginL * Math.sqrt(Math.max(0, 1 - u * u));
      const dy = Math.max(ly - yu, yl - ly) * 0.85;
      const dx = Math.abs(lx - xm) - hw;
      const dz = c[2] + 0.002 - z;
      return Math.max(dy, dx, dz);
    }, [c[0], c[1], c[2] + R], 0.03);
    fissures.push(cut);
    skull = subtract(skull, cut, 0.0014);
  }

  // --- ears -----------------------------------------------------------------------------------------------------------
  const ears = [-1, 1].map((s) => earShape(s, P, skull));
  skull = union(0.0042, skull, ...ears.map((e2) => e2.shape));

  // --- soft surface detail: lid crease, lower-lid edge, tear trough, nasolabial fold, alar crease, temples, philtrum groove,
  //     mentolabial groove, chin dimple, under-cheekbone hollow, jaw definition. (a, b: segment ends ON the surface; amp + = in)
  const zs = skull;
  const onFace = (x, y, lift = 0) => [x, y, surfaceZ(zs, x, y, 0.16, 0.0) + lift];
  const D = [];
  for (const s of [-1, 1]) {
    const c = eyeCenters[s < 0 ? 0 : 1];
    const ex = (lx) => c[0] + s * lx;
    D.push({ a: onFace(ex(-0.011), c[1] + 0.0098), b: onFace(ex(0.003), c[1] + 0.0118), w: 0.0019, amp: 0.0009 });   // lid crease (inner half)
    D.push({ a: onFace(ex(0.003), c[1] + 0.0118), b: onFace(ex(0.0165), c[1] + 0.0068), w: 0.0019, amp: 0.0009 });   // lid crease (outer half)
    D.push({ a: onFace(ex(-0.009), c[1] - 0.0088), b: onFace(ex(0.012), c[1] - 0.0082), w: 0.0015, amp: -0.0004 });  // lower-lid tarsal edge
    D.push({ a: onFace(ex(-0.012), c[1] - 0.0112), b: onFace(ex(0.0035), c[1] - 0.0158), w: 0.0036, amp: 0.0008 });  // tear trough
    D.push({ a: onFace(ex(0.0035), c[1] - 0.0158), b: onFace(ex(0.019), c[1] - 0.0128), w: 0.0045, amp: 0.0005 });   // palpebro-malar groove
    D.push({ a: onFace(s * 0.0198 * NW, -0.0215), b: onFace(s * 0.0232 * NW, -0.0312), w: 0.0016, amp: 0.0011 });   // alar crease
    D.push({ a: onFace(s * 0.0084 * NW, -0.0268), b: onFace(s * 0.0132 * NW, -0.0218), w: 0.0011, amp: 0.00045 });  // supra-alar groove (wing / tip)
    D.push({ a: onFace(s * 0.0225 * NW, -0.0305), b: onFace(s * 0.029, -0.051), w: 0.0045, amp: 0.0006 });          // nasolabial fold
    D.push({ a: onFace(s * 0.029, -0.051), b: onFace(s * 0.031, -0.0625), w: 0.0032, amp: 0.0004 });
    D.push({ a: onFace(s * (MW + 0.0018), MY + 0.003), b: onFace(s * (MW + 0.0012), MY - 0.0035), w: 0.0018, amp: 0.0003 }); // mouth corner (commissure)
    D.push({ a: [s * 0.0645 * W, 0.034, 0.03], b: [s * 0.066 * W, 0.038, 0.012], w: 0.012, amp: 0.0011 });              // temple
    D.push({ a: onFace(s * 0.044 * W, -0.031), b: onFace(s * 0.049 * W, -0.042), w: 0.0125, amp: 0.0004 });            // under the cheekbone
    D.push({ a: onFace(s * 0.0034, MY + 0.0185), b: onFace(s * 0.003, MY + 0.0098), w: 0.0013, amp: -0.0004 });         // philtral columns (crisper)
  }
  D.push({ a: onFace(0, MY + 0.0185), b: onFace(0, MY + 0.011), w: 0.0022, amp: 0.0006 });                                // philtrum groove
  D.push({ a: onFace(-0.0105, MY - 0.0152), b: onFace(0.0105, MY - 0.0152), w: 0.0028, amp: 0.0014 });                    // mentolabial groove
  D.push({ a: onFace(0, -0.094), b: onFace(0, -0.097), w: 0.0024, amp: 0.0005 });                                         // chin dimple
  D.push({ a: onFace(-0.009, 0.0205), b: onFace(0.009, 0.0205), w: 0.0048, amp: 0.0016 });                                  // nasion (root of the nose)
  // vermilion border ("white roll"): a fine raised line along the upper lip edge
  for (const s of [-1, 1]) {
    D.push({ a: onFace(s * 0.0003, MY + 0.0083), b: onFace(s * 0.0056, MY + 0.0098), w: 0.0007, amp: -0.00032 });
    D.push({ a: onFace(s * 0.0056, MY + 0.0098), b: onFace(s * 0.0165, MY + 0.0062), w: 0.0007, amp: -0.0003 });
    D.push({ a: onFace(s * 0.0165, MY + 0.0062), b: onFace(s * (MW - 0.0012), MY + 0.0014), w: 0.0007, amp: -0.00022 });
  }
  skull = surfaceBumps(skull, D, { band: 0.01 });
  const finalSkull = skull;

  // --- landmarks (head-local) used by the tone map, the brows and the hair ----------------------------------------------------
  const noseTip = [0, -0.0235, surfaceZ(finalSkull, 0, -0.0235, 0.16, 0.0)];
  const mouth = [0, MY, surfaceZ(finalSkull, 0, MY + 0.003, 0.16, 0.0)];
  const landmarks = {
    eyes: eyeCenters, noseTip, mouth, mouthW: MW, chin: [0, -0.095, 0.089], jawY: -0.1, hairline: P.hairline,
    ears: ears.map((e2) => e2.at(0.011, 0.0, 0.003)), browY: 0.031
  };

  // --- colour map: matte deep-brown skin with realistic tone variation --------------------------------------------------------
  const base = P.skin;
  const tone = faceTone(landmarks, { depth: 1, red: 0.9 * (P.blush / 0.35), seed: 5 });
  const neckShade = (p) => smoothstep(-0.09, -0.16, p[1]);
  const colorFn = (p) => {
    let c = base.slice();
    c = tone(p, c);
    c = tintC(c, [c[0] * 0.93, c[1] * 0.91, c[2] * 0.92], neckShade(p) * 0.6);   // neck a touch darker / cooler than the face
    // lips: two-tone (darker brown-mauve upper lip, a warmer, lighter lower lip centre), soft edge (the vermilion border)
    const dl = lips.d(p[0], p[1], p[2]);
    const lipT = 1 - smoothstep(-0.0002, 0.0014, dl);
    if (lipT > 0) {
      const lowerC = tintC(P.lipColor, P.lipLower, gauss3(p, [0, MY - 0.0048, 0.096], 0.012, 0.004, 0.01));
      const lc = p[1] > MY + 0.0003 ? P.lipColor : lowerC;
      c = tintC(c, lc, lipT * 0.92);
    }
    // inside the mouth: the inner lips a moist dark red, the cavity darker deeper in; then the teeth and the tongue
    const ds = slit.d(p[0], p[1], p[2]), dc = Math.min(cavity.d(p[0], p[1], p[2]), vestibule.d(p[0], p[1], p[2]));
    if (dc < 0.002 || ds < 0.0008) {
      const inC = tintC([0.2, 0.065, 0.06], [0.035, 0.012, 0.012], 1 - smoothstep(0.06, 0.086, p[2]));
      c = tintC(c, inC, 1 - smoothstep(-0.0012, 0.0018, Math.min(ds * 2.2, dc)));
    }
    c = mouthIn.color(p, c);
    // nostrils (dark throat), the alar crease a little darker
    const dn = Math.min(nostrils[0].d(p[0], p[1], p[2]), nostrils[1].d(p[0], p[1], p[2]));
    if (dn < 0.004) c = tintC(c, [0.08, 0.035, 0.03], (1 - smoothstep(-0.0016, 0.003, dn)) * 0.8);
    // the fissure walls: shadowed skin rolling into the eye
    const df = Math.min(fissures[0].d(p[0], p[1], p[2]), fissures[1].d(p[0], p[1], p[2]));
    if (df < 0.003) c = tintC(c, shade(base, 0.62), 0.3 * (1 - smoothstep(-0.002, 0.0028, df)));
    // ears: the concha and the canal darker (shadow), the rim slightly redder (thin skin)
    for (const e2 of ears) {
      const q = v3.sub(p, e2.O);
      const u = v3.dot(q, e2.U), v = v3.dot(q, e2.V), w = v3.dot(q, e2.W);
      if (Math.abs(u - 0.008) < 0.03 && Math.abs(v) < 0.04 && w > -0.004) {
        c = shade(c, 1 - 0.32 * Math.exp(-(((u - 0.0045) / 0.006) ** 2 + ((v + 0.003) / 0.008) ** 2)) * smoothstep(-0.001, 0.003, w));
      }
    }
    return c;
  };

  P.mouthY = MY;
  return {
    P, shape: finalSkull, raw: finalSkull, eyeCenters, colorFn, lips, slit, cavity, landmarks, lids: L,
    lipRegion: { c: [0, MY - 0.001, 0.0905], r: [MW + 0.003, 0.0125, 0.012] },
    bounds: { min: [-0.12, -0.28, -0.14], max: [0.12, 0.15, 0.16] }
  };
}
