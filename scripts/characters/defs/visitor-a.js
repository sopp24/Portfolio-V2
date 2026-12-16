// Customer A (decor, browsing the crates) — docs/ART_DIRECTION.md section 6.2: a slim young man.
// Phase 11: an homage to a mid-1980s film-hero look, carried ONLY by the clothes, the hair, the accessories, the silhouette, the colours and a
// signature pose: an oversized two-tone stonewashed denim jacket (darker yoke and sleeve panels), the cuffs rolled over a brown / beige
// polka-dot lining, two small generic pins (a tiny guitar, a round badge), a portable cassette player in the lower pocket with a thin
// headphone wire, a white / blue check shirt, light-wash tapered jeans, white sneakers with a plain red stripe (no logo shape), swept-back
// voluminous brown hair; a boyish grin, a hand run through his hair. The face is an original drawn design (head-anime.js + the features
// below): no real person's features are portrayed, no film character is copied, and no name is used anywhere.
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
  headScale: 1.12, headPivot: -0.1,   // phase 12: a slightly larger head (reads at shop distance), grown about the chin, slimmer neck
  headBuilder: buildHeadAnime,
  headAO: 0.08,
  bake: { ao: 0.35, folds: 0.5 },
  hands: { real: true, size: 1.0, width: 1.0, curl: 0.75, spread: 0.9, thumbOut: 0.15, palm: [0.98, 0.78, 0.68], nail: [0.98, 0.82, 0.75], knuckle: [0.9, 0.68, 0.58] },
  // budgets: lo <= 650 KB / ~35k tris (the shop always loads lo for the customers); hi is kept for the harness
  lods: {
    hi: { head: { h: 0.0014, tris: 12000 }, hair: { h: 0.0019, tris: 14000 }, hand: { h: 0.0022, tris: 3200 } },
    lo: { head: { h: 0.0022, tris: 5200 }, hair: { h: 0.0028, tris: 6000 }, hand: { h: 0.0034, tris: 1000 } }
  },
  head: { skin: SKIN, faceW: 0.97, jaw: 0.98, chin: 0.95, chinLen: 0.9, cheek: 1.02, nose: 0.86, neck: 0.86, eyeGap: 0.0302, eyeY: -0.0035, mouthY: -0.0545, noseY: -0.0255, neckShade: 0.18, earRed: 0.3 },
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
