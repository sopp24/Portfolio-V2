// Customer A (decor, browsing the crates) — phase-8 cast, ANIME style (docs/ART_DIRECTION.md section 6.2): a slim young man.
// Outfit from the owner's reference renders: a stone-washed blue denim jacket with the cuffs rolled back over a pale dotted lining and a pin or
// two (generic shapes), a pale blue / white check shirt, high-waisted straight jeans, white sneakers with a plain red side panel (no brand
// mark), short brown feathered hair. The references are used ONLY for the clothes, colours, silhouette and generic hair type: the face is an
// original anime design (head-anime.js + the drawn features below), no real person is depicted or meant to be recognisable, and no existing
// anime character is copied.
import { buildHeadAnime } from "../head-anime.js";
import { denimParts, shirtParts, cuffParts, jeansPartsA, sneakerParts, trimParts } from "../parts-visitor-a.js";
import { animeSweptHair } from "../parts-anime.js";

const SKIN = [0.97, 0.8, 0.68];
// warm medium brown, darker under-layer, lighter tips
const HAIR = { base: [0.45, 0.29, 0.17], light: [0.62, 0.44, 0.27], dark: [0.25, 0.15, 0.09] };
function hair(ctx) { return animeSweptHair(ctx, HAIR); }
function garments(ctx) {
  const { q } = ctx;
  const D = denimParts(q);
  const S = shirtParts(q, D.shape), J = jeansPartsA(q, D.shape);
  return [...D.parts, ...S.parts, ...cuffParts(q, SKIN), ...J.parts, ...sneakerParts(q), ...trimParts(q, D.shape)];
}

export default {
  id: "visitor-a",
  skin: SKIN,
  headScale: 1.0,
  headBuilder: buildHeadAnime,
  headAO: 0.08,
  bake: { ao: 0.35, folds: 0.5 },
  hands: { real: true, size: 1.0, width: 1.0, curl: 0.75, spread: 0.9, thumbOut: 0.15, palm: [0.98, 0.78, 0.68], nail: [0.98, 0.82, 0.75], knuckle: [0.9, 0.68, 0.58] },
  // budgets: lo <= 650 KB / ~35k tris (the shop always loads lo for the customers); hi is kept for the harness
  lods: {
    hi: { head: { h: 0.0014, tris: 12000 }, hair: { h: 0.0019, tris: 14000 }, hand: { h: 0.0022, tris: 3200 } },
    lo: { head: { h: 0.0022, tris: 5200 }, hair: { h: 0.0028, tris: 6000 }, hand: { h: 0.0034, tris: 1000 } }
  },
  head: { skin: SKIN, faceW: 0.97, jaw: 0.98, chin: 0.95, chinLen: 0.9, cheek: 1.02, nose: 0.86, neck: 0.96, eyeGap: 0.0302, eyeY: -0.0035, mouthY: -0.0545, noseY: -0.0255, neckShade: 0.18, earRed: 0.3 },
  // the drawn face: open, curious eyes with hazel-green irises, softly arched brows a shade darker than his hair
  face: {
    // phase 9 (feature animation, calmer): moderately sized eyes, a simple iris, a clean upper lid line, a hint of lower lid
    eye: { inner: [-0.0128, -0.0006], outer: [0.0158, 0.0022], up: 0.0086, upPeak: -0.12, upPow: 0.55, low: 0.0058, lowPeak: 0.2, lowPow: 0.9,
      lashW: 0.0011, flick: 0.0012, iris: [0.0071, 1.1, 0.0005, -0.0007], irisColor: [0.42, 0.52, 0.3], irisDark: [0.14, 0.18, 0.09],
      lash: [0.2, 0.11, 0.06], sclera: [0.97, 0.95, 0.92], pupil: 0.44, lowerLash: 0.2, crease: 0.35, highlight: 0.28 },
    brow: { x0: 0.0085, x1: 0.048, dy: 0.0178, arch: 0.003, w0: 0.0022, w1: 0.0009, tilt: 0.0015, color: [0.27, 0.16, 0.09] },
    mouth: { w: 0.0112, line: 0.0005, color: [0.5, 0.24, 0.2], inner: [0.42, 0.12, 0.12], tongue: [0.86, 0.46, 0.44], tick: 0.35 },
    nose: { x: 0.0022, k: 0.42, len: 0.0024 },
    blush: { x: 0.035, y: -0.021, k: 0.18, r: 0.013, color: [0.98, 0.6, 0.55] }
  },
  style: { skin: SKIN, toon: { hair: [0.62, 0.05, 0.28, 9], form: [0.4, 0] }, outline: { px: 1.25, maxW: 0.0026 } },
  hair, garments
};
