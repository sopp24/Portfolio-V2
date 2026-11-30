// Customer B's head (art direction v2, revised cast): an ORIGINAL adult-woman face built from scratch with the same interface as head.js /
// head-v2.js (HEAD-LOCAL coordinates: origin = skull centre, +z forward, +x = the character's left), so character-builder.js, jawWeight()
// and the runtime eye / lid builder work unchanged.
//
// Design: a soft oval face (moderate, rounded cheekbones, a softly rounded jaw with a clear jaw-neck break, a small rounded chin), a small straight
// nose with a slightly lifted rounded tip, full lips (a soft cupid's bow, fuller lower lip), almond eyes with the outer corners lifted that sit
// BETWEEN their lids (an orbital mound with an almond fissure carved through it, as in head-shopkeeper.js, instead of a hole), a natural neck
// (about 9-10 cm wide, sternocleidomastoids), small ears with a visible lobe (the hoop earrings hang from it). Makeup is baked in the vertex colours
// (rose lips, warm taupe lid shadow, a lash line with a short flick at the outer corner, peach blush). All proportions are chosen for this character
// (they are NOT measured on any photograph); every number below is a parameter.
import { ellipsoid, ellipsoidRot, capsule, union, subtract, smoothstep, mix, clamp, fromFn, noise3 } from "./sdf.js";
import { surfaceZ } from "./head.js";

export const HEAD_VISITOR_B_DEFAULTS = {
  skin: [0.8, 0.6, 0.49], lipColor: [0.7, 0.37, 0.37], blush: 0.5, makeup: 1,
  faceW: 1, jaw: 1, chin: 1, cheek: 1, nose: 1, noseTip: 1, noseUp: 1, lip: 1, lipFull: 1, mouthW: 1,
  ear: 1, neck: 1, browRidge: 1, eyeGap: 0.0305, eyeY: 0.0088, eyeR: 0.0139, eyeDepth: 0.0076, eyeTilt: 0.09, lidScale: 1.1,
  lidRim: [0.12, 0.07, 0.06]
};

// landmarks (head-local): mouth line, lobe of the ear (hoopsPart() in parts-visitor-b.js hangs the earrings there)
export const VB_MOUTH_Y = -0.0525;
export const VB_LOBE = [0.0706, -0.0262, -0.0075];

export function buildHeadVisitorB(opts = {}) {
  const P = { ...HEAD_VISITOR_B_DEFAULTS, ...opts };
  const W = P.faceW, e = P.eyeGap, ey = P.eyeY;
  const MY = VB_MOUTH_Y; // jawWeight() reads P.mouthY

  // --- skull & face masses ------------------------------------------------------------------------------------------
  const cranium = ellipsoid(0, 0.032, -0.012, 0.0655 * W, 0.083, 0.09);
  const forehead = ellipsoid(0, 0.028, 0.037, 0.0555 * W, 0.066, 0.053);
  const faceMass = ellipsoid(0, -0.026, 0.031, 0.049 * W, 0.057, 0.0615);
  const cheekbones = [-1, 1].map((s) => ellipsoidRot(s * 0.0425 * W, -0.0125, 0.0465, 0.0198 * P.cheek, 0.0158 * P.cheek, 0.0198 * P.cheek, 0, s * 0.3, 0));
  // mandible: ramus (under the ear -> jaw angle) and body (jaw angle -> chin), slim and rounded; a small rounded chin
  const J = P.jaw;
  const gon = (s) => [s * 0.0388 * W * J, -0.0555, -0.01];
  const ramus = [-1, 1].map((s) => capsule([s * 0.0425 * W, -0.02, -0.018], gon(s), 0.0108, 0.0104 * J));
  const jawBody = [-1, 1].map((s) => capsule(gon(s), [s * 0.0175 * J, -0.0812, 0.052], 0.0104 * J, 0.0118));
  const chin = ellipsoid(0, -0.0792, 0.0622, 0.0192 * P.chin, 0.0134 * P.chin, 0.0172 * P.chin);
  // neck: about 9 cm wide under the jaw, 10 cm at the base; the head sits on it (no forward "turkey" lean), sternocleidomastoids from behind the ear
  const N = P.neck;
  const NECK_A = [0, -0.062, -0.024], NECK_B = [0, -0.222, -0.016];
  const neck = capsule(NECK_A, NECK_B, 0.0392 * N, 0.0452 * N);
  const scm = [-1, 1].map((s) => capsule([s * 0.031, -0.068, -0.034], [s * 0.012, -0.196, 0.016], 0.0056 * N, 0.0068 * N));
  let skull = union(0.026, cranium, forehead, faceMass, ...cheekbones);
  skull = union(0.018, skull, ...ramus, ...jawBody, chin);
  skull = union(0.022, skull, neck); // a tight blend keeps the jaw-neck break
  skull = union(0.014, skull, ...scm);
  const bare = skull; // before the ears and brow ridge: the hair is laid on this

  // --- brow ridge (soft, low) ---------------------------------------------------------------------------------------------
  const ridge = [-1, 1].map((s) => capsule([s * 0.008, 0.0262, 0.0795], [s * 0.052, 0.0232, 0.0575], 0.0076 * P.browRidge, 0.007 * P.browRidge));
  skull = union(0.02, skull, ...ridge);

  // --- nose: slim straight bridge, small rounded slightly lifted tip, small wings ---------------------------------------------
  const NS = P.nose, up = 0.0012 * P.noseUp;
  const NY = -0.0058; // the whole nose sits this much lower than in the first sculpt
  const bridge = capsule([0, 0.017 + NY * 0.3, 0.0768], [0, -0.0155 + NY + up, 0.0948], 0.0051 * NS, 0.0076 * NS);
  const tip = ellipsoid(0, -0.0188 + NY + up, 0.0992, 0.0082 * NS * P.noseTip, 0.0077 * NS, 0.0087 * NS);
  const wings = [-1, 1].map((s) => ellipsoidRot(s * 0.0089 * NS, -0.0228 + NY + up, 0.0902, 0.0055 * NS, 0.0064 * NS, 0.0062 * NS, 0, 0, s * 0.35));
  skull = union(0.011, skull, bridge, tip, ...wings);
  const nostrils = [-1, 1].map((s) => ellipsoidRot(s * 0.0054 * NS, -0.0258 + NY + up, 0.0922, 0.0025, 0.0019, 0.0046, 0.3, 0, s * 0.1));
  skull = nostrils.reduce((acc, n) => subtract(acc, n, 0.0026), skull);

  // --- lips: full, a soft cupid's bow, fuller lower lip, corners tucked in ----------------------------------------------------------
  const L = P.lip, MW = P.mouthW, LF = P.lipFull;
  const lipU = ellipsoid(0, MY + 0.0052, 0.0826, 0.0186 * L * MW, 0.0073 * L * LF, 0.0116);
  const bow = [-1, 1].map((s) => ellipsoid(s * 0.0058, MY + 0.0094, 0.0858, 0.0058, 0.0036, 0.0062));
  const lipD = ellipsoid(0, MY - 0.0062, 0.0796, 0.0168 * L * MW, 0.0082 * L * LF, 0.0118);
  const corners = [-1, 1].map((s) => ellipsoid(s * 0.019 * MW, MY + 0.0004, 0.0722, 0.0048, 0.0046, 0.005));
  const lips = union(0.0036, lipU, lipD, ...bow, ...corners);
  skull = union(0.006, skull, lips);
  // mouth slit and cavity (the jaw bone opens it), then teeth and a tongue behind the lips (seen in the talk pose)
  // the slit: a thin cut at the very front (the lips touch, a dark line), opening wider behind it into the cavity, so the mesh holds a real
  // opening that the jaw can pull apart (talk pose) without stretching a sheet of lip skin
  const slit = union(0.0008,
    ...[-1, 1].map((sd) => ellipsoidRot(sd * 0.0082 * MW, MY + 0.0002, 0.0838, 0.0098 * MW, 0.0005, 0.0132, 0, 0, sd * 0.06)),
    ellipsoid(0, MY + 0.0001, 0.0775, 0.0165 * MW, 0.0016, 0.0108));
  const cavity = ellipsoid(0, MY - 0.0026, 0.054, 0.0136 * MW, 0.0082, 0.029);
  skull = subtract(skull, slit, 0.001);
  skull = subtract(skull, cavity, 0.004);
  const teethU = ellipsoid(0, MY + 0.0036, 0.0585, 0.0112 * MW, 0.0034, 0.0036);
  const teethL = ellipsoid(0, MY - 0.0058, 0.057, 0.01 * MW, 0.0032, 0.0034);
  const tongue = ellipsoid(0, MY - 0.0084, 0.051, 0.0092 * MW, 0.0034, 0.015);
  skull = union(0.0008, skull, teethU, teethL, tongue);

  // --- eyes: the runtime places a ball (radius eyeR) at each eye centre and covers it with two skin lid shells (radius lidScale * eyeR).
  // The skull gets a soft orbital mound that follows those shells, and an almond-shaped fissure (outer corners lifted) is carved through it, so the
  // ball sits between its lids instead of in a dark hole. ---------------------------------------------------------------------------------
  const eyeCenters = [], sockets = [], mounds = [];
  const R = P.eyeR, lidR = R * P.lidScale;
  for (const s of [-1, 1]) {
    const z0 = surfaceZ(skull, s * e, ey, 0.16, 0.02);
    const c = [s * e, ey, z0 - P.eyeDepth];
    eyeCenters.push(c);
    mounds.push(ellipsoidRot(c[0] + s * 0.0012, c[1] + 0.0006, c[2] + 0.0004, lidR + 0.0044, lidR - 0.0002, lidR + 0.0008, 0, 0, s * -0.08));
    sockets.push(ellipsoidRot(c[0] + s * 0.0007, c[1] + 0.0002, z0 + 0.0004, R * 1.0, R * 0.6, 0.0125, 0, 0, s * P.eyeTilt));
  }
  skull = union(0.012, skull, ...mounds);
  skull = sockets.reduce((acc, sock) => subtract(acc, sock, 0.0022), skull);

  // --- ears: small, close to the head, a clear lobe for the earrings --------------------------------------------------------
  const earX = 0.0715 * W;
  const EY = -0.0042; // ear height offset
  const ears = [-1, 1].map((s) => {
    const x0 = s * earX;
    const helix = ellipsoidRot(x0, 0.004 + EY, -0.014, 0.0078 * P.ear, 0.0235 * P.ear, 0.0165 * P.ear, 0, s * -0.14, s * 0.08);
    const lobe = ellipsoidRot(x0 - s * 0.0006, -0.0205 + EY, -0.0075, 0.0058 * P.ear, 0.0092 * P.ear, 0.0086 * P.ear, 0, s * -0.14, 0);
    const concha = ellipsoidRot(s * 0.0645 * W, 0.003 + EY, -0.0065, 0.0082 * P.ear, 0.0108 * P.ear, 0.0088 * P.ear, 0, s * -0.14, 0);
    const antihelix = ellipsoidRot(x0 - s * 0.004, 0.007 + EY, -0.0165, 0.003, 0.0105 * P.ear, 0.0058, 0, s * -0.14, s * 0.08);
    return union(0.004, subtract(union(0.003, helix, lobe), concha, 0.004), antihelix);
  });
  skull = union(0.009, skull, ...ears);

  // --- soft dents: temples, nasolabial folds, lid crease, tear trough, philtrum, chin ------------------------------------------
  const surfZ = (x, y, z0 = 0.0) => surfaceZ(skull, x, y, 0.16, z0);
  const onFace = (x, y, lift2 = 0) => [x, y, surfZ(x, y) + lift2];
  const D = [];
  for (const s of [-1, 1]) {
    D.push({ a: onFace(s * 0.0222, -0.035), b: onFace(s * 0.0262, -0.051), w: 0.0042, amp: 0.0007 });                     // nasolabial fold (faint)
    D.push({ a: onFace(s * (e - 0.012), ey + 0.0182), b: onFace(s * (e + 0.0145), ey + 0.0172), w: 0.0028, amp: 0.0009 }); // upper lid crease
    D.push({ a: onFace(s * (e - 0.011), ey - 0.0168), b: onFace(s * (e + 0.014), ey - 0.0148), w: 0.0034, amp: 0.0005 });  // tear trough
    D.push({ a: [s * 0.0645 * W, 0.028, 0.034], b: [s * 0.0645 * W, 0.036, 0.016], w: 0.013, amp: 0.0011 });               // temple
    D.push({ a: onFace(s * 0.04 * W, -0.04), b: onFace(s * 0.043 * W, -0.047), w: 0.011, amp: 0.0002 });                   // under the cheekbone
    D.push({ a: onFace(s * 0.0058, MY + 0.0185), b: onFace(s * 0.0058, MY + 0.0112), w: 0.0021, amp: 0.0006 });            // philtrum column
  }
  D.push({ a: onFace(-0.01, MY - 0.0178), b: onFace(0.01, MY - 0.0178), w: 0.0032, amp: 0.0013 });                         // mentolabial groove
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

  // --- colour map: natural skin with a little hue variation, restrained warmth, natural 1980s makeup ----------------------------------
  const base = P.skin;
  const gauss = (p, c, sx, sy, sz) => Math.exp(-(((p[0] - c[0]) / sx) ** 2 + ((p[1] - c[1]) / sy) ** 2 + ((p[2] - c[2]) / sz) ** 2));
  const tint = (col, to, k) => [mix(col[0], to[0], k), mix(col[1], to[1], k), mix(col[2], to[2], k)];
  const MK = P.makeup, B = P.blush;
  // the skin of the neck (also used by the chest part so the two meet without a colour step)
  const neckSkin = (p) => {
    let c = base.slice();
    const n = noise3(p[0] * 60 + 2.3, p[1] * 60, p[2] * 60 + 1.1) - 0.5, n2 = noise3(p[0] * 17, p[1] * 17 + 4.2, p[2] * 17) - 0.5;
    c = [c[0] * (1 + 0.035 * n2 + 0.012 * n), c[1] * (1 + 0.02 * n2 + 0.012 * n), c[2] * (1 + 0.02 * n2 + 0.012 * n)];
    c = tint(c, [c[0] * 0.96, c[1] * 0.935, c[2] * 0.94], smoothstep(-0.07, -0.13, p[1]) * 0.7); // neck a touch cooler
    return c;
  };
  const colorFn = (p) => {
    let c = neckSkin(p);
    c = tint(c, [c[0] * 1.03, c[1] * 1.04, c[2] * 1.05], smoothstep(0.0, 0.07, p[1]) * 0.5); // forehead a touch lighter
    for (const s of [-1, 1]) {
      c = tint(c, [0.9, 0.52, 0.44], Math.min(1, B * 0.4 * gauss(p, [s * 0.045 * W, -0.016, 0.056], 0.026, 0.02, 0.03))); // peach blush on the cheekbones
      c = tint(c, [0.86, 0.48, 0.4], Math.min(1, 0.32 * gauss(p, [s * earX, EY, -0.012], 0.012, 0.03, 0.022))); // ears
      c = tint(c, [0.66, 0.47, 0.45], 0.16 * gauss(p, [s * e, ey - 0.0125, 0.074], 0.018, 0.008, 0.02)); // under-eye shadow
      c = tint(c, [0.78, 0.5, 0.44], 0.26 * gauss(p, [s * (e - 0.0135), ey, 0.077], 0.004, 0.005, 0.012)); // inner eye corner
      // eye makeup: warm taupe over the lid (stronger at the outer half), a soft crease and a brow-bone highlight
      c = tint(c, [0.54, 0.38, 0.34], MK * 0.36 * gauss(p, [s * (e + 0.003), ey + 0.0105, 0.077], 0.016, 0.0058, 0.02));
      c = tint(c, [0.42, 0.28, 0.26], MK * 0.22 * gauss(p, [s * (e + 0.004), ey + 0.0175, 0.074], 0.017, 0.0035, 0.02));
      c = tint(c, [c[0] * 1.06, c[1] * 1.05, c[2] * 1.04], MK * 0.45 * gauss(p, [s * (e + 0.004), ey + 0.026, 0.07], 0.018, 0.005, 0.02));
      // cheekbone highlight (subtle: the skin is matte)
      c = tint(c, [c[0] * 1.04, c[1] * 1.035, c[2] * 1.02], 0.35 * gauss(p, [s * 0.05 * W, -0.006, 0.053], 0.014, 0.009, 0.02));
      c = tint(c, [0.7, 0.47, 0.42], 0.1 * gauss(p, [s * 0.024, -0.042, 0.08], 0.005, 0.012, 0.012)); // nasolabial shade
    }
    c = tint(c, [0.88, 0.53, 0.46], Math.min(1, B * 0.3 * gauss(p, [0, -0.0255, 0.1], 0.012, 0.011, 0.0145))); // nose tip
    c = tint(c, [0.86, 0.55, 0.48], 0.12 * gauss(p, [0, MY - 0.03, 0.065], 0.016, 0.01, 0.02)); // chin warmth
    // lips: rose, upper lip a shade darker, a lighter centre on the lower lip (highlight), a soft lip line
    const dl = lips.d(p[0], p[1], p[2]);
    const lipT = 1 - smoothstep(-0.0005, 0.0012, dl);
    const lipC = p[1] > MY + 0.0002 ? [P.lipColor[0] * 0.9, P.lipColor[1] * 0.86, P.lipColor[2] * 0.9] : P.lipColor;
    const lipH = p[1] < MY - 0.003 ? 0.42 * gauss(p, [0, MY - 0.0076, 0.091], 0.007, 0.0032, 0.01) : 0.18 * gauss(p, [0, MY + 0.0062, 0.0915], 0.006, 0.0022, 0.01);
    c = tint(c, tint(lipC, [0.86, 0.5, 0.5], lipH), lipT);
    c = tint(c, [c[0] * 0.9, c[1] * 0.82, c[2] * 0.82], 0.35 * Math.exp(-((dl / 0.0009) ** 2)) * smoothstep(MY - 0.016, MY - 0.012, p[1])); // lip rim
    // mouth: dark warm walls, then the teeth and the tongue
    const ds = slit.d(p[0], p[1], p[2]);
    const dc = cavity.d(p[0], p[1], p[2]);
    if (dc < 0.003 || ds < 0.0008) c = tint(c, [0.1, 0.03, 0.03], 1 - smoothstep(-0.0016, 0.0022, Math.min(ds * 2.5, dc)));
    // the closed lip seam: dark, so the thin skin band that the jaw stretches in the talk pose reads as the inside of the mouth
    if (Math.abs(p[0]) < 0.018 * MW && p[2] > 0.07) c = tint(c, [0.16, 0.05, 0.05], (1 - smoothstep(0.0005, 0.0014, Math.abs(p[1] - MY - 0.0002))) * (1 - smoothstep(0.012, 0.0175, Math.abs(p[0]) / MW)));
    const dtU = teethU.d(p[0], p[1], p[2]), dtL = teethL.d(p[0], p[1], p[2]), dtg = tongue.d(p[0], p[1], p[2]);
    if (dtU < 0.0012 || dtL < 0.0012) c = tint(c, [0.78, 0.74, 0.68], 1 - smoothstep(-0.0008, 0.0012, Math.min(dtU, dtL)));
    else if (dtg < 0.0012) c = tint(c, [0.52, 0.2, 0.2], 1 - smoothstep(-0.0008, 0.0012, dtg));
    const dn = Math.min(nostrils[0].d(p[0], p[1], p[2]), nostrils[1].d(p[0], p[1], p[2]));
    if (dn < 0.004) c = tint(c, [0.36, 0.17, 0.15], (1 - smoothstep(-0.001, 0.0035, dn)) * 0.55);
    // the eye fissure: a soft pink-brown rim, then the lash line (dark, thicker along the upper lid, a short flick at the lifted outer corner)
    let dsock = 1, sIdx = 0;
    for (let i = 0; i < 2; i++) { const d = sockets[i].d(p[0], p[1], p[2]); if (d < dsock) { dsock = d; sIdx = i; } }
    if (dsock < 0.004) {
      const s = sIdx ? 1 : -1, ec = eyeCenters[sIdx];
      c = tint(c, [0.5, 0.33, 0.31], 0.45 * (1 - smoothstep(-0.002, 0.0028, dsock)));
      const upper = smoothstep(ec[1] - 0.002, ec[1] + 0.003, p[1]);
      const outer = smoothstep(0.004, 0.012, s * (p[0] - ec[0]));
      c = tint(c, P.lidRim, MK * (0.3 + 0.62 * upper + 0.08 * outer) * (1 - smoothstep(-0.0025, 0.0024 + 0.0012 * upper * outer, dsock)));
    }
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, ec = eyeCenters[i];
      const flick = gauss(p, [s * (e + R * 1.02), ec[1] + 0.0036, ec[2] + 0.009], 0.0026, 0.0011, 0.01);
      c = tint(c, P.lidRim, MK * 0.75 * flick);
    }
    return c;
  };

  P.mouthY = MY;
  return { P, shape: finalSkull, raw: skull, bare, eyeCenters, colorFn, neckSkin, lips, slit, cavity, sockets, neckAxis: { a: NECK_A, b: NECK_B, ra: 0.0392 * N, rb: 0.0452 * N }, bounds: { min: [-0.12, -0.27, -0.14], max: [0.12, 0.15, 0.16] } };
}
