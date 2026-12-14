// Customer B's head (realism pass): an ORIGINAL adult woman's face, built with the anatomical head sculptor shared by both customers
// (sculptRealHead in head-visitor-a.js) and her own parameters, lid shape and colour map. HEAD-LOCAL coordinates (origin = skull centre, +z
// forward, +x = the character's left), so character-builder.js, jawWeight() and the runtime eyes work unchanged.
//
// Design (phase-5 cast): a woman in her early thirties with warm medium-brown skin. A head a little smaller than customer A's (about 22 cm chin
// to crown), a ROUND face (full cheeks, a soft wide jaw, a short rounded chin), a soft brow ridge, almond eyes set a little wide, a short nose
// with a broad rounded tip and full alae, full lips, a slender neck, small ears with a clear lobe (the hoops hang from it). Natural makeup is baked
// in the vertex colours (a warm bronze lid shadow, a soft liner, a terracotta blush, a berry-brown lip). All proportions are chosen for this
// character (NOT measured on any photograph); the face is not meant to resemble anyone.
import { smoothstep, noise3 } from "./sdf.js";
import { sculptRealHead, paintSkin, tint3, gauss3 } from "./head-visitor-a.js";

// lid lines (realism-kit format, see VA_LIDS): a slightly larger almond than customer A's, the outer corner lifted
export const VB_LIDS = {
  inner: [-0.0138, -0.0007], outer: [0.0136, 0.0022],
  upper: 0.0045, upperPow: 0.6, upperPeak: -0.04,
  lower: 0.005, lowerPow: 0.9, lowerPeak: 0.25
};
export const VB_SKIN = [0.58, 0.39, 0.29];

const VB_FACE = {
  W: 0.99, cran: [0.03, -0.011, 0.0735, 0.0895, 0.094], fore: [0.038, 0.031, 0.06, 0.068, 0.056],
  eyeY: 0.0108, eyeGap: 0.0318, eyeZ: 0.0688, eyeR: 0.0118, lids: VB_LIDS, lidT: 0.0019, marginU: 0.0015, marginL: 0.0007, fold: 0.7,
  brow: 0.66, browY: 0.0305, glabella: 0.6,
  cheek: 1.02, cheekY: -0.0085, hollow: 0.35, buccal: 1.1, trough: 0.5,
  nose: 0.86, noseW: 1.12, tipY: -0.0215, tipZ: 0.109, hump: 0,
  mouthY: -0.0515, mouthW: 0.0238, lipU: 1.12, lipD: 1.16,
  chinY: -0.0945, chinZ: 0.0845, chinW: 0.96, jawX: 0.046, gonY: -0.067, jaw: 0.96, masseter: 0.7, cheekPad: 1.12,
  earY: -0.002, earLen: 0.0575, ear: 0.92,
  neckR: [0.0425, 0.0465], adams: 0.2, scm: 0.85, hairline: 0.084, nasolabial: 0.55,
  asym: -0.8
};

// the earring hook point on her ear lobe (head-local), for hoopsPart() in parts-visitor-b.js
export function lobePoint(head, s) {
  const f = head.features.earFrames[s > 0 ? 1 : 0];
  const E = head.P.ear, EL = head.P.earLen / 0.0625;
  const a = -0.0045 * E, b = -0.0262 * E * EL;
  return [f.C[0] + f.V[0] * a + f.U[0] * b, f.C[1] + f.V[1] * a + f.U[1] * b, f.C[2] + f.V[2] * a + f.U[2] * b];
}

export function buildHeadVisitorB(opts = {}) {
  return sculptRealHead({ ...VB_FACE, ...opts }, (head) => {
    const { P, features: F } = head;
    const MY = F.MY, e = P.eyeGap;
    const skin = opts.skin || VB_SKIN;
    // 1980s makeup, kept natural: warm taupe shadow over the mobile lid (stronger at the outer half), a soft crease, a brow-bone highlight, a
    // fine liner along the upper lash line ending in a short lifted flick, peach blush on the cheekbones, a touch of contour under them
    const makeup = (p, c) => {
      for (const s of [-1, 1]) {
        const C = F.eyeCenters[s > 0 ? 1 : 0];
        c = tint3(c, [0.42, 0.27, 0.19], 0.34 * gauss3(p, [C[0] + s * 0.0035, C[1] + 0.0078, C[2] + 0.009], 0.0145, 0.0048, 0.014));
        c = tint3(c, [0.33, 0.21, 0.15], 0.22 * gauss3(p, [C[0] + s * 0.005, C[1] + 0.0122, C[2] + 0.006], 0.014, 0.0028, 0.016));
        c = tint3(c, [c[0] * 1.05, c[1] * 1.045, c[2] * 1.04], 0.5 * gauss3(p, [C[0] + s * 0.006, C[1] + 0.0175, C[2] + 0.005], 0.014, 0.0035, 0.016));
        const flick = gauss3(p, [C[0] + s * (VB_LIDS.outer[0] + 0.0026), C[1] + VB_LIDS.outer[1] + 0.0021, C[2] + 0.0075], 0.0022, 0.0009, 0.008);
        c = tint3(c, [0.08, 0.05, 0.04], 0.6 * flick);
        c = tint3(c, [0.66, 0.34, 0.24], 0.25 * gauss3(p, [s * 0.0465 * P.W, -0.012, 0.056], 0.019, 0.013, 0.026));     // blush
        c = tint3(c, [c[0] * 0.93, c[1] * 0.9, c[2] * 0.9], 0.3 * gauss3(p, [s * 0.05 * P.W, -0.032, 0.04], 0.012, 0.008, 0.025)); // contour
      }
      // a soft highlight down the nose bridge and on the cupid's bow
      c = tint3(c, [c[0] * 1.05, c[1] * 1.05, c[2] * 1.045], 0.45 * gauss3(p, [0, P.eyeY - 0.006, 0.1], 0.003, 0.014, 0.012));
      c = tint3(c, [c[0] * 1.04, c[1] * 1.04, c[2] * 1.03], 0.4 * gauss3(p, [0, MY + 0.0102, 0.096], 0.006, 0.0018, 0.008));
      void e; void noise3; void smoothstep;
      return c;
    };
    const paint = paintSkin(head, {
      skin, lip: [0.42, 0.2, 0.19], lash: 1.0, lashColor: [0.06, 0.045, 0.04],
      tone: { red: 0.7, lids: 0.6, underEye: 0.12, perioral: 0.6, highlight: 0.8, ears: 0.8, neck: 0.9, mottle: 0.85, depth: 0.6, seed: 11 },
      extra: makeup
    });
    head.neckSkin = paint; // the chest skin in the jacket opening uses the same colour field (no step at the neck)
    return paint;
  });
}
