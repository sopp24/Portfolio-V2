// Customer A's head (art direction v2, revised cast): an ORIGINAL young-adult face built from scratch in the same interface as head.js /
// head-v2.js / head-shopkeeper.js (HEAD-LOCAL coordinates: origin = skull centre, +z forward, +x = the character's left), so
// character-builder.js, jawWeight() and the runtime eye / lid builder work unchanged.
//
// Design: a friendly, slightly rounded-square face with a soft jaw, a straight nose with a rounded, very slightly lifted tip, full
// relaxed lips with softly raised corners, low relaxed brows, level eyes, modest ears, light freckles over the nose and cheeks.
// All proportions are chosen for this character (they are NOT measured on any photograph); every number below is a parameter.
import { ellipsoid, ellipsoidRot, capsule, union, subtract, intersect, plane, smoothstep, mix, clamp, fromFn } from "./sdf.js";
import { surfaceZ } from "./head.js";

export const HEAD_VISITOR_A_DEFAULTS = {
  skin: [0.79, 0.58, 0.49], lipColor: [0.62, 0.34, 0.32], blush: 0.5, freckles: 0.42,
  faceW: 1, lowerW: 1, faceLen: 1, jaw: 1, chin: 1, cheek: 1, nose: 1, noseTip: 1, noseLen: 1, lip: 1, lipFull: 1, mouthW: 1, smile: 1,
  ear: 1, neck: 1, browRidge: 1, eyeGap: 0.0322, eyeY: 0.0155, eyeTilt: 0.055, eyeSock: 1, eyeDepth: 0.0083
};

const mulc3 = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

export function buildHeadVisitorA(opts = {}) {
  const P = { ...HEAD_VISITOR_A_DEFAULTS, ...opts };
  const W = P.faceW, LW = P.lowerW, FL = P.faceLen, e = P.eyeGap, ey = P.eyeY;
  const MY = -0.0518; // mouth line (jawWeight() reads P.mouthY)

  // --- skull & face masses ------------------------------------------------------------------------------------------
  const cranium = ellipsoid(0, 0.032, -0.012, 0.0675 * W, 0.084, 0.092);
  const forehead = ellipsoid(0, 0.03, 0.037, 0.0565 * W, 0.07, 0.055);
  // lower face: wide cheeks over a firmer jaw, trimmed by soft jaw planes and an under-jaw plane (smooth-max): a soft squared taper
  const jawA = [0.0535 * W * LW, -0.04, -0.01], jawB = [0.044 * P.jaw, -0.086 * FL, 0.044];
  const jdx = jawB[0] - jawA[0], jdy = jawB[1] - jawA[1], jl = Math.hypot(jdx, jdy);
  const jawN = [-jdy / jl, jdx / jl, 0];
  const cheekMass = ellipsoid(0, -0.018, 0.027, 0.0535 * W * LW, 0.054 * FL, 0.062);
  const jawMass = ellipsoid(0, -0.055 * FL, 0.032, 0.0545 * W * LW, 0.05 * FL, 0.057);
  let faceMass = union(0.03, cheekMass, jawMass);
  for (const s of [-1, 1]) faceMass = intersect(faceMass, plane([s * jawA[0], jawA[1], jawA[2]], [s * jawN[0], jawN[1], 0]), 0.04);
  faceMass = intersect(faceMass, plane([0, -0.0875 * FL, 0.05], [0, -0.97, -0.25]), 0.014);
  const cheekbones = [-1, 1].map((s) => ellipsoid(s * 0.0425 * W * LW, -0.006, 0.047, 0.0185 * P.cheek, 0.0175 * P.cheek, 0.0185 * P.cheek));
    const chinY = -0.0735 * FL;
  const chin = ellipsoid(0, chinY, 0.0685, 0.0225 * P.chin, 0.0175 * P.chin, 0.0205 * P.chin);
  const neck = capsule([0, -0.06, -0.022], [0, -0.23, -0.012], 0.031 * P.neck, 0.0375 * P.neck);
  const scm = [-1, 1].map((s) => capsule([s * 0.031, -0.06, -0.03], [s * 0.0135, -0.2, 0.015], 0.0068, 0.0078));
  const adams = ellipsoid(0, -0.147, 0.0165, 0.0058, 0.0092, 0.0068);
  // soft cheek pads under the cheekbones: a young face, no gaunt hollow between the cheekbone and the jaw
  const cheekPads = [-1, 1].map((s) => ellipsoid(s * 0.038 * W * LW, -0.034, 0.056, 0.019, 0.02, 0.022));
  let skull = union(0.02, cranium, forehead, faceMass, ...cheekbones);
  skull = union(0.022, skull, ...cheekPads);
  skull = union(0.016, skull, chin);
  skull = union(0.042, skull, neck);
  skull = union(0.016, skull, ...scm, adams);
  const bare = skull; // before the ears: the hair is laid on this

  // --- brow ridge (soft, low: relaxed) --------------------------------------------------------------------------------
  const ridge = [-1, 1].map((s) => capsule([s * 0.008, 0.0305, 0.0825], [s * 0.054, 0.0265, 0.0605], 0.0105 * P.browRidge, 0.0092 * P.browRidge));
  skull = union(0.02, skull, ...ridge);

  // --- nose: straight bridge, rounded slightly lifted tip, soft wings ----------------------------------------------------
  const N = P.nose, nz = P.noseLen;
  const bridge = capsule([0, 0.021, 0.0775], [0, -0.0185, 0.0965 + 0.004 * nz], 0.0064 * N, 0.0092 * N);
  const tip = ellipsoid(0, -0.0205, 0.1025 + 0.005 * (nz - 1), 0.0094 * N * P.noseTip, 0.0088 * N, 0.0096 * N);
  const wings = [-1, 1].map((s) => ellipsoidRot(s * 0.0104 * N, -0.0232, 0.0915, 0.0064 * N, 0.0074 * N, 0.007 * N, 0, 0, s * 0.35));
  skull = union(0.011, skull, bridge, tip, ...wings);
  const nostrils = [-1, 1].map((s) => ellipsoidRot(s * 0.006 * N, -0.0298, 0.0945, 0.0029, 0.0021, 0.0054, 0.25, 0, s * 0.1));
  skull = nostrils.reduce((acc, n) => subtract(acc, n, 0.003), skull);

  // --- lips: full relaxed lips, soft cupid's bow, corners a touch raised ----------------------------------------------------
  const L = P.lip, MW = P.mouthW, my = MY;
  // the lips stand ~4-5 mm proud of the face (the bare face is flat at z ~0.093 there), the lower lip a little behind the upper one
  const lipU = ellipsoid(0, my + 0.0046, 0.0862, 0.0188 * L * MW, 0.0060 * L * P.lipFull, 0.0104);
  const bow = [-1, 1].map((s) => ellipsoid(s * 0.0056, my + 0.0078, 0.0884, 0.0052, 0.0030, 0.006));
  const lipD = ellipsoid(0, my - 0.0066, 0.0856, 0.0172 * L * MW, 0.0080 * L * P.lipFull, 0.0108);
  const lift = 0.0009 * P.smile; // corners slightly higher than the centre line: a relaxed, friendly mouth
  const corners = [-1, 1].map((s) => ellipsoid(s * 0.0186 * MW, my + lift, 0.0752, 0.0054, 0.0050, 0.0056));
  const lips = union(0.0038, lipU, lipD, ...bow, ...corners);
  skull = union(0.006, skull, lips);
  const slit = union(0.0008, ...[-1, 1].map((sd) => ellipsoidRot(sd * 0.0092 * MW, my + lift * 0.3, 0.0865, 0.0115 * MW, 0.001, 0.013, 0, 0, sd * 0.07 * P.smile)));
  // the mouth cavity: a rounded pocket behind the lips (it stays clear of the lips' front surface so they keep their volume); the jaw
  // bone opens it when he talks. Inside: an upper and a lower row of teeth and a tongue, so the open mouth is not an empty dark box
  const cavity = ellipsoid(0, my - 0.0022, 0.06, 0.0146 * MW, 0.0086, 0.024);
  skull = subtract(skull, slit, 0.0012);
  skull = subtract(skull, cavity, 0.004);
  const teethU = ellipsoid(0, my + 0.0028, 0.0742, 0.0104 * MW, 0.0032, 0.0042);
  const teethL = ellipsoid(0, my - 0.0048, 0.0724, 0.0094 * MW, 0.0028, 0.004);
  const tongue = ellipsoid(0, my - 0.0078, 0.064, 0.0104 * MW, 0.0038, 0.0155);
  skull = union(0.0008, skull, teethU, teethL, tongue);

  // --- eye sockets: level, rounded almond ----------------------------------------------------------------------------------
  const eyeCenters = [], sockets = [];
  for (const s of [-1, 1]) {
    const z = surfaceZ(skull, s * e, ey, 0.16, 0.02);
    const c = [s * e, ey, z - P.eyeDepth];
    eyeCenters.push(c);
    sockets.push(ellipsoidRot(c[0], c[1] + 0.0006, c[2] + 0.0012, 0.0176 * P.eyeSock, 0.0118 * P.eyeSock, 0.0155, 0, 0, s * -P.eyeTilt));
  }
  skull = sockets.reduce((acc, sock) => subtract(acc, sock, 0.006), skull);

  // --- ears: modest, close to the head, a visible helix and lobe -----------------------------------------------------------
  const ears = [-1, 1].map((s) => {
    const E = P.ear;
    // the ear sits just behind the jaw hinge, its plane turned out a little (back edge off the head), the top leaning back
    const x0 = s * (0.0624 * W + 0.0056);
    const R = [-0.17, s * -0.16, s * 0.06];
    const helix = ellipsoidRot(x0, 0.0045, -0.0135, 0.0062 * E, 0.0235 * E, 0.0158 * E, ...R);
    const lobe = ellipsoidRot(x0 - s * 0.0006, 0.003 - 0.0192 * E, -0.0105, 0.0048 * E, 0.0082 * E, 0.0092 * E, ...R);
    const concha = ellipsoidRot(x0 + s * 0.0048, 0.0036, -0.0125, 0.0048 * E, 0.0128 * E, 0.0078 * E, ...R);
    const tragus = ellipsoidRot(x0 - s * 0.0004, 0.0015, -0.0035, 0.0042 * E, 0.0052 * E, 0.0042 * E, ...R);
    let ear = union(0.007, helix, lobe);
    ear = subtract(ear, concha, 0.0034);
    return union(0.003, ear, tragus);
  });
  skull = union(0.009, skull, ...ears);

  // --- soft dents: temples, nasolabial folds, lid crease, tear trough, philtrum, chin ------------------------------------------
  const surfZ = (x, y, z0 = 0.0) => surfaceZ(skull, x, y, 0.16, z0);
  const onFace = (x, y, lift2 = 0) => [x, y, surfZ(x, y) + lift2];
  const D = [];
  for (const s of [-1, 1]) {
    D.push({ a: onFace(s * 0.0225, -0.032), b: onFace(s * 0.0275, -0.052), w: 0.0046, amp: 0.0011 });                    // nasolabial fold
    D.push({ a: onFace(s * (e - 0.012), ey + 0.0215), b: onFace(s * (e + 0.014), ey + 0.0195), w: 0.0034, amp: 0.001 });     // upper lid crease
    D.push({ a: onFace(s * (e - 0.011), ey - 0.019), b: onFace(s * (e + 0.016), ey - 0.0165), w: 0.0036, amp: 0.0008 });     // tear trough
    D.push({ a: [s * 0.0655 * W, 0.028, 0.034], b: [s * 0.0655 * W, 0.036, 0.016], w: 0.013, amp: 0.0013 });                  // temple
    D.push({ a: onFace(s * 0.0062, MY + 0.0188), b: onFace(s * 0.0062, MY + 0.0112), w: 0.0022, amp: 0.0007 });               // philtrum column
  }
  D.push({ a: onFace(0, MY + 0.015), b: onFace(0, MY + 0.015), w: 0.0035, amp: 0.0007 });
  D.push({ a: onFace(-0.01, MY - 0.0178), b: onFace(0.01, MY - 0.0178), w: 0.0032, amp: 0.0017 });                          // mentolabial groove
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

  // --- colour map: natural fair skin, restrained warmth, light freckles, shadows in the recesses -----------------------------------
  const base = P.skin;
  const gauss = (p, c, sx, sy, sz) => Math.exp(-(((p[0] - c[0]) / sx) ** 2 + ((p[1] - c[1]) / sy) ** 2 + ((p[2] - c[2]) / sz) ** 2));
  const tint = (col, to, k) => [mix(col[0], to[0], k), mix(col[1], to[1], k), mix(col[2], to[2], k)];
  const hash = (i, j, k) => { let h = (i * 374761393 + j * 668265263 + k * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295; };
  // sparse freckles: a jittered lattice (cell 3.4 mm), a dot where the cell's random draw is high, radius 0.7-1.3 mm, soft edge
  const freckle = (p) => {
    const cs = 0.0034, ci = Math.floor(p[0] / cs), cj = Math.floor(p[1] / cs), ck = Math.floor(p[2] / cs);
    let best = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const i = ci + a, j = cj + b, k = ck + c;
      if (hash(i, j, k) < 0.72) continue;
      const cx = (i + hash(i + 7, j, k)) * cs, cy = (j + hash(i, j + 3, k)) * cs, cz = (k + hash(i, j, k + 5)) * cs;
      const r = 0.0007 + 0.0006 * hash(i + 1, j + 9, k + 2);
      const d = Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz);
      best = Math.max(best, 1 - smoothstep(r * 0.5, r * 1.4, d));
    }
    return best;
  };
  const colorFn = (p) => {
    let c = base.slice();
    c = tint(c, [c[0] * 1.035, c[1] * 1.045, c[2] * 1.05], smoothstep(0.0, 0.07, p[1]) * 0.5); // forehead a touch lighter
    c = tint(c, [c[0] * 0.95, c[1] * 0.93, c[2] * 0.94], smoothstep(-0.07, -0.14, p[1]) * 0.8); // neck cooler
    const B = P.blush;
    for (const s of [-1, 1]) {
      c = tint(c, [0.9, 0.44, 0.38], Math.min(1, B * 0.38 * gauss(p, [s * 0.051 * W, -0.014, 0.056], 0.032, 0.028, 0.032))); // cheeks
      c = tint(c, [0.86, 0.46, 0.38], Math.min(1, B * 0.5 * gauss(p, [s * 0.0735 * W, 0.0, -0.012], 0.012, 0.03, 0.022))); // ears
      c = tint(c, [0.62, 0.45, 0.44], 0.12 * gauss(p, [s * e, ey - 0.012, 0.078], 0.02, 0.011, 0.02)); // under-eye shadow
      c = tint(c, [0.78, 0.48, 0.42], 0.4 * gauss(p, [s * e * 0.55, ey + 0.002, 0.08], 0.012, 0.009, 0.014)); // inner eye corner
      c = tint(c, [0.6, 0.4, 0.38], 0.2 * gauss(p, [s * e, ey + 0.0175, 0.075], 0.024, 0.008, 0.02)); // lid crease
    }
    c = tint(c, [0.9, 0.46, 0.4], Math.min(1, B * 0.4 * gauss(p, [0, -0.0225, 0.106], 0.017, 0.015, 0.017))); // nose tip
    // freckles over the nose bridge and cheeks
    const fz = gauss(p, [0, -0.002, 0.095], 0.05, 0.026, 0.03);
    const fk = Math.max(fz, gauss(p, [0.04, -0.01, 0.06], 0.03, 0.02, 0.03), gauss(p, [-0.04, -0.01, 0.06], 0.03, 0.02, 0.03));
    if (P.freckles > 0 && fk > 0.12) c = tint(c, [c[0] * 0.78, c[1] * 0.7, c[2] * 0.66], P.freckles * Math.min(1, fk * 1.3) * freckle(p));
    const dl = lips.d(p[0], p[1], p[2]);
    const lipT = 1 - smoothstep(-0.0004, 0.0016, dl);
    c = tint(c, p[1] > MY - 0.0005 ? [P.lipColor[0] * 0.9, P.lipColor[1] * 0.86, P.lipColor[2] * 0.9] : [P.lipColor[0] * 1.06, P.lipColor[1] * 1.08, P.lipColor[2] * 1.06], lipT);
    c = tint(c, mulc3(c, 0.78), (1 - smoothstep(0.0015, 0.005, Math.abs(p[1] - (MY + 0.0185)))) * smoothstep(0.02, 0.0, Math.abs(p[0])) * 0.22); // shadow under the nose (philtrum)
    const ds = slit.d(p[0], p[1], p[2]);
    const dc = cavity.d(p[0], p[1], p[2]);
    if (dc < 0.004 || ds < 0.0015) c = tint(c, [0.05, 0.018, 0.018], 1 - smoothstep(-0.001, 0.004, Math.min(ds * 2.5, dc)));
    // teeth (off-white, in the mouth's shadow) and the tongue
    const dtU = teethU.d(p[0], p[1], p[2]), dtL = teethL.d(p[0], p[1], p[2]), dtg = tongue.d(p[0], p[1], p[2]);
    if (dtU < 0.0012 || dtL < 0.0012) c = tint(c, [0.52, 0.49, 0.45], 1 - smoothstep(-0.0008, 0.0012, Math.min(dtU, dtL)));
    else if (dtg < 0.0012) c = tint(c, [0.36, 0.12, 0.12], 1 - smoothstep(-0.0008, 0.0012, dtg));
    const dn = Math.min(nostrils[0].d(p[0], p[1], p[2]), nostrils[1].d(p[0], p[1], p[2]));
    if (dn < 0.003) c = tint(c, [0.32, 0.14, 0.12], (1 - smoothstep(-0.001, 0.003, dn)) * 0.5);
    const dsock = Math.min(...sockets.map((so) => so.d(p[0], p[1], p[2])));
    if (dsock < 0.003) c = tint(c, [0.5, 0.33, 0.31], 0.4 * (1 - smoothstep(-0.003, 0.0025, dsock)));
    return c;
  };

  P.mouthY = MY;
  return { P, shape: finalSkull, raw: skull, bare, eyeCenters, colorFn, lips, slit, cavity, sockets, bounds: { min: [-0.12, -0.27, -0.14], max: [0.12, 0.15, 0.16] } };
}
