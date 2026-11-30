// The boss's head (art direction v2, revised cast): an ORIGINAL face built from scratch in the same interface as head.js / head-v2.js
// (HEAD-LOCAL coordinates: origin = skull centre, +z forward, +x = the character's left), so character-builder.js, jawWeight() and the
// runtime eye / lid builder work unchanged.
//
// Design: realistic-leaning but smooth and matte. Proportions are chosen for this character, NOT measured on any photograph: a long,
// lean oval face with a strong squared brow bone, deep-set eyes, a straight nose of medium width with a rounded tip and visible alar
// creases, a wide mouth with a pronounced cupid's bow and a full lower lip, a soft cleft chin and a firm jaw with a visible masseter.
// Every number below is a parameter of this one face.
import { ellipsoid, ellipsoidRot, capsule, union, subtract, smoothstep, mix, clamp, fromFn } from "./sdf.js";
import { surfaceZ } from "./head.js";

export const HEAD_SHOPKEEPER_DEFAULTS = {
  skin: [0.3, 0.205, 0.17], lipColor: [0.3, 0.16, 0.15], blush: 0.35,
  faceW: 1, jaw: 1, chin: 1, cheek: 1, nose: 1, lip: 1, ear: 1, neck: 1, browRidge: 1,
  eyeGap: 0.0325, eyeY: 0.011, eyeDepth: 0.0078, eyeR: 0.0135
};

export function buildHeadShopkeeper(opts = {}) {
  const P = { ...HEAD_SHOPKEEPER_DEFAULTS, ...opts };
  const W = P.faceW, e = P.eyeGap, ey = P.eyeY;
  const MY = -0.0598; // mouth line (jawWeight() reads P.mouthY)

  // --- skull ---------------------------------------------------------------------------------------------------------
  const cranium = ellipsoid(0, 0.032, -0.012, 0.0695 * W, 0.084, 0.093);
  const forehead = ellipsoid(0, 0.028, 0.04, 0.057 * W, 0.072, 0.057);
  const faceMass = ellipsoid(0, -0.031, 0.03, 0.0535 * W, 0.066, 0.0635);
  const cheekbones = [-1, 1].map((s) => ellipsoidRot(s * 0.0425 * W, -0.014, 0.0505, 0.0208 * P.cheek, 0.0160 * P.cheek, 0.0215 * P.cheek, 0, s * 0.3, 0));
  // mandible: jaw line from just under the ear to the chin, a squarer angle (masseter) and a firm chin
  const jawLines = [-1, 1].map((s) => capsule([s * 0.0475 * W, -0.032, -0.012], [s * 0.0235 * P.jaw, -0.0845, 0.049], 0.0198 * P.jaw, 0.0178 * P.jaw));
  const masseter = [-1, 1].map((s) => ellipsoidRot(s * 0.0505 * W * P.jaw, -0.044, 0.002, 0.0105, 0.022, 0.019, 0, 0, s * 0.12));
  const chin = ellipsoid(0, -0.0895, 0.0575, 0.0232 * P.chin * P.jaw, 0.0185 * P.chin, 0.0208 * P.chin);
  const neck = capsule([0, -0.07, -0.03], [0, -0.22, -0.018], 0.0365 * P.neck, 0.04 * P.neck);
  const scm = [-1, 1].map((s) => capsule([s * 0.028, -0.078, -0.036], [s * 0.012, -0.19, 0.006], 0.0075 * P.neck, 0.0082 * P.neck));
  const adams = ellipsoid(0, -0.152, 0.019, 0.0065, 0.0095, 0.0075);

  let skull = union(0.03, cranium, forehead, faceMass, ...cheekbones);
  skull = union(0.02, skull, ...jawLines, chin, ...masseter);
  skull = union(0.026, skull, neck);
  skull = union(0.014, skull, ...scm, adams);

  // --- brow bone + orbital rim --------------------------------------------------------------------------------------
  const brow = [-1, 1].map((s) => capsule([s * 0.007, 0.0385, 0.0805], [s * 0.0515, 0.0345, 0.058], 0.0094 * P.browRidge, 0.0085 * P.browRidge));
  const glabella = ellipsoid(0, 0.036, 0.082, 0.013, 0.010, 0.008);
  skull = union(0.018, skull, ...brow, glabella);

  // --- nose: straight bridge, medium width, rounded tip, defined alae -----------------------------------------------
  const N = P.nose;
  const bridge = capsule([0, 0.02, 0.0785], [0, -0.0165, 0.0975], 0.0072 * N, 0.0104 * N);
  const tip = ellipsoid(0, -0.0238, 0.1008, 0.0104 * N, 0.0096 * N, 0.0106 * N);
  const wings = [-1, 1].map((s) => ellipsoidRot(s * 0.0135 * N, -0.0255, 0.0915, 0.0086 * N, 0.0098 * N, 0.0090 * N, 0, 0, s * 0.3));
  skull = union(0.011, skull, bridge, tip, ...wings);
  // alar creases (where the wings meet the cheek) + nostril openings seen from below
  const nostrils = [-1, 1].map((s) => ellipsoidRot(s * 0.0074 * N, -0.0335, 0.0965, 0.0052, 0.0034, 0.0075, 0.3, 0, s * 0.1));
  skull = nostrils.reduce((acc, n) => subtract(acc, n, 0.003), skull);

  // --- mouth: wide, full lips, cupid's bow, soft corners ----------------------------------------------------------------
  const L = P.lip;
  const lipU = ellipsoid(0, MY + 0.0052, 0.0838, 0.0205 * L, 0.0086 * L, 0.0142);
  const bowBumps = [-1, 1].map((s) => ellipsoid(s * 0.0058, MY + 0.0095, 0.0875, 0.0058, 0.0042, 0.0075));
  const lipD = ellipsoid(0, MY - 0.0072, 0.0806, 0.0192 * L, 0.0115 * L, 0.0142);
  const corners = [-1, 1].map((s) => ellipsoid(s * 0.0205 * L, MY - 0.0006, 0.0735, 0.006, 0.0058, 0.0064));
  const lips = union(0.0035, lipU, lipD, ...bowBumps, ...corners);
  skull = union(0.006, skull, lips);
  // mouth slit and cavity (the jaw bone opens it)
  const slit = ellipsoid(0, MY, 0.0845, 0.0158 * L, 0.0009, 0.0145);
  const cavity = ellipsoid(0, MY - 0.0024, 0.056, 0.0138 * L, 0.0088, 0.034);
  skull = subtract(skull, slit, 0.002);
  skull = subtract(skull, cavity, 0.008);
  // upper and lower teeth + a tongue inside the mouth (seen when the jaw opens while he talks); they sit behind the lips
  const teethU = ellipsoid(0, MY + 0.0022, 0.0605, 0.0112 * L, 0.0036, 0.0036);
  const teethL = ellipsoid(0, MY - 0.0052, 0.0585, 0.0102 * L, 0.0034, 0.0034);
  const tongue = ellipsoid(0, MY - 0.0078, 0.052, 0.0092 * L, 0.0034, 0.0165);
  skull = union(0.0008, skull, teethU, teethL, tongue);

  // --- eyes: the runtime places a sphere (radius P.eyeR) at each eye centre and covers it with two skin lid shells (radius 1.1 R).
  // The skull gets a soft orbital mound that follows those shells, and an almond-shaped fissure (a lens-shaped cut, corners lower
  // outside) is carved through it, so the globe sits between its lids instead of in a hole. -------------------------------------
  const eyeCenters = [], sockets = [], mounds = [];
  const lidR = P.eyeR * 1.1;
  for (const s of [-1, 1]) {
    const z0 = surfaceZ(skull, s * e, ey, 0.16, 0.02);
    const c = [s * e, ey, z0 - P.eyeDepth];
    eyeCenters.push(c);
    mounds.push(ellipsoidRot(c[0] + s * 0.0012, c[1] + 0.0006, c[2] + 0.0004, lidR + 0.0042, lidR - 0.0004, lidR + 0.0006, 0, 0, s * -0.1));
    // the almond: centred a little above the ball centre, wider than tall, slightly tilted (outer corner lower)
    sockets.push(ellipsoidRot(c[0] + s * 0.0006, c[1] - 0.0004, z0 + 0.0004, P.eyeR * 0.98, P.eyeR * 0.60, 0.0125, 0, 0, s * -0.12));
  }
  skull = union(0.012, skull, ...mounds);
  skull = sockets.reduce((acc, sock) => subtract(acc, sock, 0.0022), skull);

  // --- ears: helix + lobe, shaped concha ---------------------------------------------------------------------------------
  const ears = [-1, 1].map((s) => {
    const x0 = s * 0.0765 * W;
    const helix = ellipsoidRot(x0, 0.004, -0.015, 0.0075 * P.ear, 0.0275 * P.ear, 0.0185 * P.ear, 0, s * -0.2, s * 0.1);
    const lobe = ellipsoidRot(x0 - s * 0.001, -0.0235, -0.007, 0.0065 * P.ear, 0.0095 * P.ear, 0.0095 * P.ear, 0, s * -0.2, 0);
    const concha = ellipsoidRot(s * 0.0705 * W, 0.003, -0.0065, 0.0105 * P.ear, 0.0135 * P.ear, 0.0105 * P.ear, 0, s * -0.2, 0);
    const antihelix = ellipsoidRot(x0 - s * 0.0045, 0.007, -0.0165, 0.0035, 0.012 * P.ear, 0.0065, 0, s * -0.2, s * 0.1);
    return union(0.004, subtract(union(0.003, helix, lobe), concha, 0.0045), antihelix);
  });
  skull = union(0.009, skull, ...ears);

  // soft dents (smooth gaussian pushes of the surface, no pits): temples, cheek hollows, nasolabial folds, lid crease, tear trough,
  // philtrum, mentolabial groove, chin cleft. Each: a, b = segment ends (head-local, on the surface), w = half width, amp = depth (+ in, - out)
  const surfZ = (x, y, z0 = 0.0) => surfaceZ(skull, x, y, 0.16, z0);
  const onFace = (x, y, lift = 0) => [x, y, surfZ(x, y) + lift];
  const D = [];
  for (const s of [-1, 1]) {
    D.push({ a: onFace(s * 0.0225, -0.0345), b: onFace(s * 0.0285, -0.0585), w: 0.0045, amp: 0.0016 });                  // nasolabial fold
    D.push({ a: onFace(s * 0.0285, -0.0585), b: onFace(s * 0.0305, -0.0725), w: 0.0035, amp: 0.0008 });                  // marionette hint
    D.push({ a: onFace(s * (e - 0.012), ey + 0.0225), b: onFace(s * (e + 0.014), ey + 0.0205), w: 0.0034, amp: 0.0012 });     // upper lid crease
    D.push({ a: onFace(s * (e - 0.012), ey - 0.0195), b: onFace(s * (e + 0.017), ey - 0.0165), w: 0.0036, amp: 0.0011 });     // tear trough
    D.push({ a: [s * 0.0655 * W, 0.028, 0.034], b: [s * 0.0655 * W, 0.036, 0.016], w: 0.013, amp: 0.0010 });                  // temple
    D.push({ a: onFace(s * 0.043 * W, -0.035), b: onFace(s * 0.047 * W, -0.043), w: 0.012, amp: 0.0004 });                    // under the cheekbone
    D.push({ a: onFace(s * 0.0065, MY + 0.0185), b: onFace(s * 0.0065, MY + 0.0112), w: 0.0022, amp: 0.0007 });               // philtral column groove
  }
  D.push({ a: onFace(0, MY + 0.0148), b: onFace(0, MY + 0.0148), w: 0.0035, amp: 0.0008 });
  D.push({ a: onFace(-0.011, MY - 0.0172), b: onFace(0.011, MY - 0.0172), w: 0.0032, amp: 0.0021 });                          // mentolabial groove
  D.push({ a: onFace(0, -0.1005), b: onFace(0, -0.1055), w: 0.0028, amp: 0.0011 });                                          // chin cleft
  const gs = (p, q) => {
    const abx = q.b[0] - q.a[0], aby = q.b[1] - q.a[1], abz = q.b[2] - q.a[2];
    const l2 = abx * abx + aby * aby + abz * abz || 1e-9;
    const t = clamp(((p[0] - q.a[0]) * abx + (p[1] - q.a[1]) * aby + (p[2] - q.a[2]) * abz) / l2, 0, 1);
    const dx = p[0] - q.a[0] - abx * t, dy = p[1] - q.a[1] - aby * t, dz = p[2] - q.a[2] - abz * t;
    return q.amp * Math.exp(-(dx * dx + dy * dy + dz * dz) / (q.w * q.w));
  };
  const raw = skull;
  const dented = fromFn((x, y, z) => {
    let v = raw.d(x, y, z);
    if (v > 0.012 || v < -0.012) return v;
    const pt = [x, y, z];
    for (let i = 0; i < D.length; i++) v += gs(pt, D[i]);
    return v;
  }, raw.c, raw.r + 0.01);
  skull = dented;
  const finalSkull = skull;

  // --- colour map: matte brown skin, restrained warmth, shadows in the recesses --------------------------------------
  const base = P.skin;
  const gauss = (p, c, sx, sy, sz) => Math.exp(-(((p[0] - c[0]) / sx) ** 2 + ((p[1] - c[1]) / sy) ** 2 + ((p[2] - c[2]) / sz) ** 2));
  const tint = (col, to, k) => [mix(col[0], to[0], k), mix(col[1], to[1], k), mix(col[2], to[2], k)];
  const colorFn = (p) => {
    let c = base.slice();
    c = tint(c, [c[0] * 1.07, c[1] * 1.08, c[2] * 1.08], smoothstep(0.0, 0.08, p[1]) * 0.55); // forehead a touch lighter
    c = tint(c, [c[0] * 0.9, c[1] * 0.88, c[2] * 0.9], smoothstep(-0.08, -0.15, p[1]) * 0.8); // neck cooler / darker
    const B = P.blush;
    for (const s of [-1, 1]) {
      c = tint(c, [0.5, 0.24, 0.17], B * 0.32 * gauss(p, [s * 0.05 * W, -0.018, 0.058], 0.03, 0.026, 0.03)); // cheek warmth
      c = tint(c, [0.46, 0.24, 0.19], 0.3 * gauss(p, [s * 0.0765 * W, 0.0, -0.014], 0.011, 0.028, 0.02)); // ears (inner side)
      c = tint(c, [0.2, 0.115, 0.09], 0.24 * gauss(p, [s * (e + 0.003), ey - 0.014, 0.074], 0.021, 0.0085, 0.02)); // under-eye shadow
      c = tint(c, [0.26, 0.15, 0.11], 0.3 * gauss(p, [s * e, ey + 0.0185, 0.077], 0.024, 0.0065, 0.02)); // upper lid crease
      c = tint(c, [0.27, 0.15, 0.11], 0.13 * gauss(p, [s * 0.0265, -0.0325, 0.082], 0.006, 0.015, 0.012)); // nasolabial fold
    }
    c = tint(c, [0.45, 0.24, 0.18], B * 0.4 * gauss(p, [0, -0.026, 0.108], 0.015, 0.012, 0.015)); // nose tip warmth
    const dl = lips.d(p[0], p[1], p[2]);
    const lipT = 1 - smoothstep(-0.0004, 0.0016, dl);
    const lc = p[1] > MY - 0.0005 ? [P.lipColor[0] * 0.92, P.lipColor[1] * 0.9, P.lipColor[2] * 0.92] : P.lipColor;
    c = tint(c, lc, lipT);
    const ds = slit.d(p[0], p[1], p[2]);
    const dc = cavity.d(p[0], p[1], p[2]);
    if (dc < 0.002 || ds < 0.0006) c = tint(c, [0.05, 0.018, 0.017], 1 - smoothstep(-0.0015, 0.002, Math.min(ds * 2.5, dc)));
    const dtU = teethU.d(p[0], p[1], p[2]), dtL = teethL.d(p[0], p[1], p[2]), dtg = tongue.d(p[0], p[1], p[2]);
    if (dtU < 0.0012 || dtL < 0.0012) c = tint(c, [0.6, 0.56, 0.5], 1 - smoothstep(-0.0008, 0.0012, Math.min(dtU, dtL)));
    else if (dtg < 0.0012) c = tint(c, [0.26, 0.085, 0.085], 1 - smoothstep(-0.0008, 0.0012, dtg));
    const dn = Math.min(nostrils[0].d(p[0], p[1], p[2]), nostrils[1].d(p[0], p[1], p[2]));
    if (dn < 0.004) c = tint(c, [0.1, 0.04, 0.035], (1 - smoothstep(-0.001, 0.004, dn)) * 0.85);
    const dsock = Math.min(...sockets.map((so) => so.d(p[0], p[1], p[2])));
    if (dsock < 0.003) c = tint(c, [0.2, 0.115, 0.095], 0.55 * (1 - smoothstep(-0.003, 0.0025, dsock)));
    return c;
  };

  P.mouthY = MY;
  return { P, shape: finalSkull, raw: skull, eyeCenters, colorFn, lips, slit, cavity, sockets, bounds: { min: [-0.12, -0.27, -0.14], max: [0.12, 0.15, 0.16] } };
}
