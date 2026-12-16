// Customer B (decor, browsing the wall shelves / CD cubes) — docs/ART_DIRECTION.md section 6.3: a woman.
// Phase 11: an homage to a mid-1980s pop look, carried ONLY by the clothes, the hair, the accessories, the silhouette, the colours and the
// signature poses: huge auburn / copper ringlets, a white ribbed tank knotted at the waist with a small silver star brooch, the owner's
// mustard cropped blazer worn open, light-wash jeans, hoop earrings; a radiant laugh, a hand on her hip, a friendly wave. The face is an
// original drawn design (head-anime.js + the features below): no real person's features are portrayed, and no name is used anywhere.
import { buildHeadAnime } from "../head-anime.js";
import { curlyVolumeHair, garments } from "../parts-visitor-b.js";

const SKIN = [0.66, 0.45, 0.33];
// honey-brown curls: a warm light-brown base, honey highlights, darker roots and crevices
// phase 11: auburn / copper ringlets
const HAIR = { base: [0.62, 0.29, 0.14], light: [0.84, 0.47, 0.24], dark: [0.36, 0.14, 0.07], root: [0.28, 0.1, 0.05] };
function hair(ctx) { return curlyVolumeHair(ctx, { ...HAIR, anime: { cell: 0.028, relief: 0.52, ringR: 0.0075, ringCount: 70, ringLen: 1.15, front: 0.05, flat: 0.45, frame: true } }); }

export default {
  id: "visitor-b",
  skin: SKIN,
  headScale: 1.12, headPivot: -0.1,   // phase 12: a slightly larger head (reads at shop distance), grown about the chin, slimmer neck
  headBuilder: buildHeadAnime,
  headAO: 0.08,
  bake: { ao: 0.35, folds: 0.5 },
  hands: { real: true, size: 0.9, width: 0.9, curl: 0.42, spread: 1.0, thumbOut: 0.25, palm: [0.8, 0.62, 0.52], nail: [0.78, 0.56, 0.5], knuckle: [0.58, 0.38, 0.28] },
  // budgets: lo <= 650 KB / ~35k tris (the shop always loads lo for the customers); hi is kept for the harness
  lods: {
    hi: { head: { h: 0.0014, tris: 12000 }, hair: { h: 0.0022, tris: 22000 }, hand: { h: 0.0021, tris: 3000 } },
    lo: { head: { h: 0.0022, tris: 5000 }, hair: { h: 0.0028, tris: 10000 }, hand: { h: 0.0032, tris: 900 } }
  },
  head: { skin: SKIN, skull: 0.98, faceW: 0.96, jaw: 0.9, chin: 0.85, chinLen: 0.86, cheek: 1.1, nose: 0.78, ear: 0.92, neck: 0.8, forehead: 0.98, eyeGap: 0.0302, eyeY: -0.006, mouthY: -0.0545, noseY: -0.027, neckShade: 0.14, earRed: 0.2, hairline: 0.05 },
  // the drawn face: big warm eyes with dark-brown irises and full upper lashes with a lifted flick, softly arched brows, a light blush
  face: {
    // phase 9 (feature animation, calmer): warm, moderately sized eyes, a simple iris, a clean upper lash line with a small lifted flick
    eye: { inner: [-0.0126, -0.0004], outer: [0.016, 0.0024], up: 0.0094, upPeak: -0.1, upPow: 0.52, low: 0.0062, lowPeak: 0.18, lowPow: 0.88,
      lashW: 0.00145, flick: 0.0032, iris: [0.0076, 1.1, 0.0004, -0.0008], irisColor: [0.48, 0.29, 0.16], irisDark: [0.15, 0.075, 0.045],
      lash: [0.08, 0.045, 0.035], sclera: [0.97, 0.95, 0.92], pupil: 0.46, lowerLash: 0.3, crease: 0.4, highlight: 0.3 },
    brow: { x0: 0.009, x1: 0.047, dy: 0.0205, arch: 0.0042, w0: 0.0016, w1: 0.0007, tilt: 0.0022, color: [0.22, 0.12, 0.07] },
    mouth: { w: 0.0108, line: 0.0005, color: [0.42, 0.16, 0.14], inner: [0.38, 0.1, 0.1], tongue: [0.82, 0.42, 0.4], tick: 0.45 },
    nose: { x: 0.002, k: 0.38, len: 0.0021 },
    blush: { x: 0.036, y: -0.023, k: 0.2, r: 0.014, color: [0.86, 0.42, 0.36] }
  },
  style: { skin: SKIN, toon: { hair: [0.55, 0.05, 0.22, 9], form: [0.62, 0] }, outline: { px: 1.25, maxW: 0.0026 } },
  hair,
  garments
};
