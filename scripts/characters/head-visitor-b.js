// Customer B's head (art direction v2, revised cast): an ORIGINAL adult-woman face built from scratch with the same interface as head.js /
// head-v2.js (HEAD-LOCAL coordinates: origin = skull centre, +z forward, +x = the character's left), so character-builder.js, jawWeight()
// and the runtime eye / lid builder work unchanged.
//
// Design: a soft heart-shaped face (high rounded cheekbones tapering to a small pointed chin), a small straight nose with a rounded,
// slightly lifted tip, a full "bow" mouth with a deep cupid's bow, wide round eyes with the outer corners lifted, thin arched brows (separate
// parts), a slender neck, small ears with a visible lobe (the hoop earrings hang from it). Makeup is baked in the vertex colours (rose-berry lips,
// warm taupe lid shadow, lash line with a small wing, peach blush, a beauty mark). All proportions are chosen for this character (they are NOT
// measured on any photograph); every number below is a parameter.
import { ellipsoid, ellipsoidRot, capsule, union, subtract, intersect, plane, smoothstep, mix, clamp, fromFn } from "./sdf.js";
import { surfaceZ } from "./head.js";

export const HEAD_VISITOR_B_DEFAULTS = {
  skin: [0.8, 0.6, 0.49], lipColor: [0.66, 0.24, 0.27], blush: 0.6, makeup: 1, mole: 1,
  faceW: 1, lowerW: 1, faceLen: 1, jaw: 1, chin: 1, cheek: 1, nose: 1, noseTip: 1, noseLen: 1, noseUp: 1, lip: 1, lipFull: 1, mouthW: 1, smile: 1,
  ear: 1, neck: 1, browRidge: 1, eyeGap: 0.0328, eyeY: 0.0165, eyeTilt: -0.07, eyeSock: 1, lidRim: [0.12, 0.07, 0.06]
};

export function buildHeadVisitorB(opts = {}) {
  const P = { ...HEAD_VISITOR_B_DEFAULTS, ...opts };
  const W = P.faceW, LW = P.lowerW, FL = P.faceLen, e = P.eyeGap, ey = P.eyeY;
  const MY = -0.0495; // mouth line (jawWeight() reads P.mouthY)

  // --- skull & face masses ------------------------------------------------------------------------------------------
  const cranium = ellipsoid(0, 0.032, -0.012, 0.0655 * W, 0.083, 0.09);
  const forehead = ellipsoid(0, 0.03, 0.036, 0.0555 * W, 0.068, 0.054);
  // lower face: cheeks over a narrower jaw, trimmed by soft jaw planes and an under-jaw plane: a soft heart / egg taper
  const jawA = [0.0515 * W * LW, -0.034, -0.01], jawB = [0.0265 * P.jaw, -0.0825 * FL, 0.05];
  const jdx = jawB[0] - jawA[0], jdy = jawB[1] - jawA[1], jl = Math.hypot(jdx, jdy);
  const jawN = [-jdy / jl, jdx / jl, 0];
  const cheekMass = ellipsoid(0, -0.012, 0.029, 0.0575 * W * LW, 0.052 * FL, 0.062);
  const jawMass = ellipsoid(0, -0.05 * FL, 0.03, 0.046 * W * LW, 0.045 * FL, 0.052);
  let faceMass = union(0.03, cheekMass, jawMass);
  for (const s of [-1, 1]) faceMass = intersect(faceMass, plane([s * jawA[0], jawA[1], jawA[2]], [s * jawN[0], jawN[1], 0]), 0.034);
  faceMass = intersect(faceMass, plane([0, -0.0805 * FL, 0.05], [0, -0.97, -0.25]), 0.014);
  const cheekbones = [-1, 1].map((s) => ellipsoid(s * 0.0445 * W * LW, -0.0065, 0.0475, 0.0195 * P.cheek, 0.0175 * P.cheek, 0.0185 * P.cheek));
  const chinY = -0.0675 * FL;
  const chin = ellipsoid(0, chinY, 0.0645, 0.0178 * P.chin, 0.0158 * P.chin, 0.018 * P.chin);
  const neck = capsule([0, -0.06, -0.022], [0, -0.23, -0.014], 0.0262 * P.neck, 0.0325 * P.neck);
  const scm = [-1, 1].map((s) => capsule([s * 0.026, -0.06, -0.026], [s * 0.0115, -0.2, 0.014], 0.0052, 0.0064));
  let skull = union(0.02, cranium, forehead, faceMass, ...cheekbones);
  skull = union(0.016, skull, chin);
  skull = union(0.04, skull, neck);
  skull = union(0.016, skull, ...scm);
  const bare = skull; // before the ears and brow ridge: the hair is laid on this

  // --- brow ridge (soft, low) ---------------------------------------------------------------------------------------------
  const ridge = [-1, 1].map((s) => capsule([s * 0.008, 0.0305, 0.0805], [s * 0.054, 0.0265, 0.058], 0.0078 * P.browRidge, 0.0072 * P.browRidge));
  skull = union(0.022, skull, ...ridge);

  // --- nose: slim straight bridge, small rounded slightly lifted tip, small wings ---------------------------------------------
  const N = P.nose, nz = P.noseLen, up = 0.0012 * P.noseUp;
  const bridge = capsule([0, 0.022, 0.0765], [0, -0.0155 + up, 0.0945 + 0.004 * nz], 0.0052 * N, 0.0078 * N);
  const tip = ellipsoid(0, -0.0185 + up, 0.0995 + 0.005 * (nz - 1), 0.0082 * N * P.noseTip, 0.0078 * N, 0.0088 * N);
  const wings = [-1, 1].map((s) => ellipsoidRot(s * 0.0088 * N, -0.0222 + up, 0.0905, 0.0054 * N, 0.0064 * N, 0.0062 * N, 0, 0, s * 0.35));
  skull = union(0.011, skull, bridge, tip, ...wings);
  const nostrils = [-1, 1].map((s) => ellipsoidRot(s * 0.0053 * N, -0.0272 + up, 0.0925, 0.0028, 0.0022, 0.0052, 0.3, 0, s * 0.1));
  skull = nostrils.reduce((acc, n) => subtract(acc, n, 0.0026), skull);

  // --- lips: full, a deep cupid's bow, fuller lower lip, corners a touch lifted ----------------------------------------------------
  const L = P.lip, MW = P.mouthW, my = MY;
  const lipU = ellipsoid(0, my + 0.0056, 0.0825, 0.0178 * L * MW, 0.0068 * L * P.lipFull, 0.0104);
  const bow = [-1, 1].map((s) => ellipsoid(s * 0.0058, my + 0.0098, 0.0858, 0.0056, 0.0042, 0.0066));
  const lipD = ellipsoid(0, my - 0.0072, 0.0812, 0.0166 * L * MW, 0.0094 * L * P.lipFull, 0.0106);
  const lift = 0.0008 * P.smile;
  const corners = [-1, 1].map((s) => ellipsoid(s * 0.0178 * MW, my + lift, 0.0735, 0.0048, 0.0046, 0.005));
  const lips = union(0.0036, lipU, lipD, ...bow, ...corners);
  skull = union(0.006, skull, lips);
  skull = subtract(skull, ellipsoid(0, my - 0.0158, 0.0848, 0.0105 * MW, 0.0019, 0.006), 0.005); // mentolabial groove
  const slit = union(0.0008, ...[-1, 1].map((sd) => ellipsoidRot(sd * 0.0084 * MW, my + lift * 0.3, 0.0838, 0.0104 * MW, 0.00095, 0.0125, 0, 0, sd * 0.07 * P.smile)));
  const cavity = ellipsoid(0, my - 0.0022, 0.061, 0.0135 * MW, 0.0068, 0.027);
  skull = subtract(skull, slit, 0.0012);
  skull = subtract(skull, cavity, 0.002);

  // --- eye sockets: wide, rounded almond, outer corners lifted ---------------------------------------------------------------
  const eyeCenters = [], sockets = [];
  for (const s of [-1, 1]) {
    const z = surfaceZ(skull, s * e, ey, 0.16, 0.02);
    const c = [s * e, ey, z - 0.0075];
    eyeCenters.push(c);
    sockets.push(ellipsoidRot(c[0], c[1] + 0.0006, c[2] + 0.0012, 0.0182 * P.eyeSock, 0.0122 * P.eyeSock, 0.0155, 0, 0, s * -P.eyeTilt));
  }
  skull = sockets.reduce((acc, sock) => subtract(acc, sock, 0.006), skull);

  // --- ears: small, close to the head, a clear lobe for the earrings --------------------------------------------------------
  const earX = 0.0715 * W * Math.min(1.04, LW);
  const ears = [-1, 1].map((s) => {
    const x0 = s * earX;
    const helix = ellipsoidRot(x0, 0.004, -0.014, 0.0078 * P.ear, 0.0235 * P.ear, 0.0165 * P.ear, 0, s * -0.14, s * 0.08);
    const lobe = ellipsoidRot(x0 - s * 0.0006, -0.0205, -0.0075, 0.0058 * P.ear, 0.0092 * P.ear, 0.0086 * P.ear, 0, s * -0.14, 0);
    const concha = ellipsoidRot(s * 0.0645 * W, 0.003, -0.0065, 0.0082 * P.ear, 0.0108 * P.ear, 0.0088 * P.ear, 0, s * -0.14, 0);
    const antihelix = ellipsoidRot(x0 - s * 0.004, 0.007, -0.0165, 0.003, 0.0105 * P.ear, 0.0058, 0, s * -0.14, s * 0.08);
    return union(0.004, subtract(union(0.003, helix, lobe), concha, 0.004), antihelix);
  });
  skull = union(0.009, skull, ...ears);

  // --- soft dents: temples, nasolabial folds, lid crease, tear trough, philtrum, chin ------------------------------------------
  const surfZ = (x, y, z0 = 0.0) => surfaceZ(skull, x, y, 0.16, z0);
  const onFace = (x, y, lift2 = 0) => [x, y, surfZ(x, y) + lift2];
  const D = [];
  for (const s of [-1, 1]) {
    D.push({ a: onFace(s * 0.0215, -0.03), b: onFace(s * 0.0255, -0.047), w: 0.0042, amp: 0.0008 });                       // nasolabial fold (faint)
    D.push({ a: onFace(s * (e - 0.013), ey + 0.0225), b: onFace(s * (e + 0.015), ey + 0.0205), w: 0.0034, amp: 0.0011 });  // upper lid crease
    D.push({ a: onFace(s * (e - 0.011), ey - 0.0195), b: onFace(s * (e + 0.016), ey - 0.0168), w: 0.0036, amp: 0.0007 });  // tear trough
    D.push({ a: [s * 0.0645 * W, 0.028, 0.034], b: [s * 0.0645 * W, 0.036, 0.016], w: 0.013, amp: 0.0012 });               // temple
    D.push({ a: onFace(s * 0.0058, MY + 0.0185), b: onFace(s * 0.0058, MY + 0.0112), w: 0.0021, amp: 0.0007 });            // philtrum column
  }
  D.push({ a: onFace(-0.01, MY - 0.0175), b: onFace(0.01, MY - 0.0175), w: 0.0032, amp: 0.0015 });                         // mentolabial groove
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

  // --- colour map: natural skin, restrained warmth, natural makeup ----------------------------------------------------------------
  const base = P.skin;
  const gauss = (p, c, sx, sy, sz) => Math.exp(-(((p[0] - c[0]) / sx) ** 2 + ((p[1] - c[1]) / sy) ** 2 + ((p[2] - c[2]) / sz) ** 2));
  const tint = (col, to, k) => [mix(col[0], to[0], k), mix(col[1], to[1], k), mix(col[2], to[2], k)];
  const MK = P.makeup;
  const mole = [-0.0345, -0.0345, 0.0665];
  const colorFn = (p) => {
    let c = base.slice();
    c = tint(c, [c[0] * 1.03, c[1] * 1.04, c[2] * 1.05], smoothstep(0.0, 0.07, p[1]) * 0.5); // forehead a touch lighter
    c = tint(c, [c[0] * 0.95, c[1] * 0.93, c[2] * 0.94], smoothstep(-0.07, -0.14, p[1]) * 0.8); // neck cooler
    const B = P.blush;
    for (const s of [-1, 1]) {
      c = tint(c, [0.92, 0.5, 0.42], Math.min(1, B * 0.42 * gauss(p, [s * 0.047 * W, -0.011, 0.056], 0.03, 0.022, 0.03))); // peach blush on the cheekbones
      c = tint(c, [0.86, 0.46, 0.38], Math.min(1, B * 0.5 * gauss(p, [s * earX, 0.0, -0.012], 0.012, 0.03, 0.022))); // ears
      c = tint(c, [0.62, 0.44, 0.44], 0.2 * gauss(p, [s * e, ey - 0.0125, 0.078], 0.02, 0.011, 0.02)); // under-eye shadow
      c = tint(c, [0.78, 0.48, 0.42], 0.34 * gauss(p, [s * e * 0.55, ey + 0.002, 0.08], 0.012, 0.009, 0.014)); // inner eye corner
      // eye makeup: warm taupe over the lid, a softer crease and a brow-bone highlight
      c = tint(c, [0.5, 0.35, 0.32], MK * 0.42 * gauss(p, [s * (e + 0.001), ey + 0.0105, 0.077], 0.0215, 0.0072, 0.02));
      c = tint(c, [0.36, 0.23, 0.22], MK * 0.3 * gauss(p, [s * (e + 0.004), ey + 0.0205, 0.074], 0.021, 0.0042, 0.02));
      c = tint(c, [c[0] * 1.07, c[1] * 1.06, c[2] * 1.04], MK * 0.5 * gauss(p, [s * (e + 0.004), ey + 0.032, 0.07], 0.022, 0.0065, 0.02));
      // cheekbone highlight (kept subtle: the skin is matte)
      c = tint(c, [c[0] * 1.05, c[1] * 1.04, c[2] * 1.02], 0.4 * gauss(p, [s * 0.052 * W, -0.0005, 0.052], 0.016, 0.01, 0.02));
    }
    c = tint(c, [0.9, 0.5, 0.42], Math.min(1, B * 0.34 * gauss(p, [0, -0.0205, 0.1], 0.0145, 0.013, 0.0145))); // nose tip
    c = tint(c, [0.88, 0.52, 0.45], B * 0.14 * gauss(p, [0, 0.01, 0.09], 0.01, 0.022, 0.014)); // bridge
    // beauty mark
    if (P.mole > 0) c = tint(c, [0.3, 0.17, 0.13], 0.85 * P.mole * gauss(p, mole, 0.0016, 0.0016, 0.012));
    // lips: rose-berry, upper lip a shade darker, a lighter centre on the lower lip, the lip line a touch deeper
    const dl = lips.d(p[0], p[1], p[2]);
    const lipT = 1 - smoothstep(-0.0004, 0.0013, dl);
    const lipC = p[1] > MY - 0.0005 ? [P.lipColor[0] * 0.92, P.lipColor[1] * 0.88, P.lipColor[2] * 0.92] : P.lipColor;
    const lipH = p[1] < MY - 0.0035 ? 0.38 * gauss(p, [0, MY - 0.0078, 0.0905], 0.0075, 0.0034, 0.01) : 0;
    c = tint(c, tint(lipC, [0.8, 0.4, 0.4], lipH), lipT);
    const ds = slit.d(p[0], p[1], p[2]);
    const dc = cavity.d(p[0], p[1], p[2]);
    if (dc < 0.0035 || ds < 0.0015) c = tint(c, [0.16, 0.05, 0.05], 1 - smoothstep(-0.002, 0.0035, Math.min(ds * 2.5, dc)));
    const dn = Math.min(nostrils[0].d(p[0], p[1], p[2]), nostrils[1].d(p[0], p[1], p[2]));
    if (dn < 0.004) c = tint(c, [0.22, 0.09, 0.08], (1 - smoothstep(-0.001, 0.004, dn)) * 0.7);
    // lash line: the rim of the socket, darker and thicker along the upper lid, with a small wing at the outer corner
    const dsock = Math.min(...sockets.map((so) => so.d(p[0], p[1], p[2])));
    if (dsock < 0.003) c = tint(c, [0.45, 0.3, 0.29], 0.55 * (1 - smoothstep(-0.003, 0.0025, dsock)));
    if (dsock < 0.0042) {
      const up = p[1] > ey + 0.0008 ? 1 : 0.45;
      c = tint(c, P.lidRim, MK * (0.82 * up) * (1 - smoothstep(-0.004, 0.0034, dsock)));
    }
    for (const s of [-1, 1]) {
      const wing = gauss(p, [s * (e + 0.0215), ey + 0.0075, 0.07], 0.0042, 0.0016, 0.012);
      c = tint(c, P.lidRim, MK * 0.75 * wing);
    }
    return c;
  };

  P.mouthY = MY;
  return { P, shape: finalSkull, raw: skull, bare, eyeCenters, colorFn, lips, slit, cavity, sockets, bounds: { min: [-0.12, -0.27, -0.14], max: [0.12, 0.15, 0.16] } };
}
