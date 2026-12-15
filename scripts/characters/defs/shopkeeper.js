// The shopkeeper (the shop's AI host, behind the counter) — phase-8 cast, ANIME style (docs/ART_DIRECTION.md section 6.1).
// Outfit from the owner's reference renders: a blue wool flat cap, a chunky striped knit sweater (navy, mid-blue, grey-blue and cream stripes,
// blue sleeves with stripes), a white shirt collar at the neck, patterned suspenders over the sweater, jeans; slender build; short black curly
// hair under the cap; deep-brown skin; a short, tidy beard. The references are used ONLY for clothing, colours, silhouette and the generic hair
// type: the face is an original anime design (head-anime.js + the drawn features below), no real person is depicted or meant to be
// recognisable, and no existing anime character is copied.
import { buildHeadAnime } from "../head-anime.js";
import { capPart, sweaterParts, shirtCollarPart, suspenderParts, legParts } from "../parts-shopkeeper.js";
import { animeCapCurls } from "../parts-anime.js";

const SKIN = [0.4, 0.255, 0.19];
const HAIR = [0.05, 0.04, 0.042];

function hair(ctx) { return [...animeCapCurls(ctx, { color: HAIR, skin: SKIN }), capPart(ctx)]; }
function garments(ctx) {
  const { q } = ctx;
  const S = sweaterParts(q);
  const L = legParts(q);
  return [...S.parts, shirtCollarPart(q, S), ...suspenderParts(q, S, L.shape), ...L.parts];
}

export default {
  id: "shopkeeper",
  headScale: 1.0,
  skin: SKIN,
  headBuilder: buildHeadAnime,
  headAO: 0.08,
  bake: { ao: 0.35, folds: 0.5 },
  hands: { real: true, size: 0.98, width: 0.96, curl: 0.7, spread: 0.8, thumbOut: 0.1, palm: [0.58, 0.4, 0.33], nail: [0.55, 0.4, 0.35], knuckle: [0.36, 0.23, 0.17] },
  // budgets: hi <= 1.7 MB / ~110k tris (high tier only), lo <= 650 KB / ~41k tris
  lods: {
    hi: { head: { h: 0.0014, tris: 14000 }, hair: { h: 0.0018, tris: 12000 }, hand: { h: 0.0021, tris: 3600 } },
    lo: { head: { h: 0.0022, tris: 6000 }, hair: { h: 0.003, tris: 5200 }, hand: { h: 0.0034, tris: 1100 } }
  },
  head: { skin: SKIN, faceW: 0.98, jaw: 1.06, chin: 1.05, chinLen: 0.92, cheek: 0.96, nose: 0.92, neck: 0.98, eyeGap: 0.0305, eyeY: -0.004, mouthY: -0.0565, noseY: -0.0265, neckShade: 0.22, earRed: 0.15 },
  // the drawn face (character-toon.js): calm, friendly eyes with warm brown irises, straight full brows, a tidy short beard
  face: {
    // phase 9 (feature animation, calmer): moderately sized eyes, a simple iris, a clean upper lid line with no flick, a hint of lower lid
    eye: { inner: [-0.0128, -0.001], outer: [0.0156, 0.0022], up: 0.0078, upPeak: -0.08, upPow: 0.58, low: 0.0052, lowPeak: 0.18, lowPow: 0.95,
      lashW: 0.0012, flick: 0.0012, iris: [0.0067, 1.1, 0.0005, -0.0006], irisColor: [0.5, 0.31, 0.18], irisDark: [0.16, 0.08, 0.05],
      lash: [0.07, 0.04, 0.035], sclera: [0.95, 0.93, 0.9], pupil: 0.42, lowerLash: 0.2, crease: 0.35, highlight: 0.27 },
    brow: { x0: 0.0085, x1: 0.0475, dy: 0.0172, arch: 0.0022, w0: 0.0025, w1: 0.0011, tilt: 0.0012, color: [0.06, 0.045, 0.042] },
    mouth: { w: 0.0118, line: 0.00055, color: [0.16, 0.07, 0.06], inner: [0.3, 0.08, 0.08], tongue: [0.7, 0.36, 0.35], tick: 0.4 },
    nose: { x: 0.0022, k: 0.5, len: 0.0026 },
    blush: { x: 0.036, y: -0.021, k: 0.1, r: 0.012, color: [0.62, 0.28, 0.24] },
    beard: { color: [0.1, 0.064, 0.052], moustache: 1, top: 0.8 }
  },
  style: { skin: SKIN, toon: { hair: [0.6, 0.05, 0.25, 9] }, outline: { px: 1.3, maxW: 0.0024 } },
  hair, garments
};
