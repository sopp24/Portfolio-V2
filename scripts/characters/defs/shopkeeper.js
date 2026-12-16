// The shopkeeper (the shop's AI host, behind the counter) — docs/ART_DIRECTION.md section 6.1.
// Phase 11: an homage to a 1980s music-video look, carried ONLY by the clothes, the hair, the accessories, the silhouette and the colours:
// a blue wool flat cap worn slightly tilted, short loose black curls under it (temples, round the ears, the nape; a few escaping under
// the brim; phase 12: shortened from shoulder length), a chunky knit sweater in navy / slate /
// grey / cream bands with thin gold pinstripes and colour-blocked sleeves, a white shirt collar, light woven suspenders, dark jeans; a slim
// young man with warm brown skin and a gentle, shy smile. The face is an original drawn design (head-anime.js + the features below): no real
// person's features are portrayed, and no name is used anywhere.
import { buildHeadAnime } from "../head-anime.js";
import { capPart, sweaterParts, shirtCollarPart, suspenderParts, legParts } from "../parts-shopkeeper.js";
import { animeCapCurls } from "../parts-anime.js";

const SKIN = [0.4, 0.255, 0.19];
const HAIR = [0.05, 0.04, 0.042];

const CAP_TILT = 0.12;   // radians, towards his right
// phase 12: short loose curls (a tight-to-medium curl mass ending at the bottom of the ears and the nape), each curl with a light crescent
// on top (shine) so the black curls read as curls from across the shop
const CURLS = { bottom: -0.026, flare: 0.004, tuck: 0.0, rr0: 0.0088, rrGrow: 0.0016, rad: 0.081, front: 70 };
const SHINE = { color: [0.4, 0.34, 0.34], k: 1, lo: 0.32, hi: 0.62 };
function hair(ctx) { return [...animeCapCurls(ctx, { color: HAIR, skin: SKIN, long: CURLS, capLift: 0.008, shine: SHINE }), capPart(ctx, { tilt: CAP_TILT })]; }
function garments(ctx) {
  const { q } = ctx;
  const S = sweaterParts(q);
  const L = legParts(q);
  return [...S.parts, shirtCollarPart(q, S), ...suspenderParts(q, S, L.shape), ...L.parts];
}

export default {
  id: "shopkeeper",
  // phase 12: a slightly larger head (Ghibli proportions, the face reads at shop distance), grown about the chin (headPivot) with a slimmer
  // neck so the silhouette stays elegant
  headScale: 1.12, headPivot: -0.1,
  skin: SKIN,
  headBuilder: buildHeadAnime,
  headAO: 0.08,
  bake: { ao: 0.35, folds: 0.5 },
  hands: { real: true, size: 0.98, width: 0.96, curl: 0.7, spread: 0.8, thumbOut: 0.1, palm: [0.58, 0.4, 0.33], nail: [0.55, 0.4, 0.35], knuckle: [0.36, 0.23, 0.17] },
  // budgets: hi <= 1.7 MB / ~110k tris (high tier only), lo <= 650 KB / ~41k tris
  lods: {
    hi: { head: { h: 0.0014, tris: 14000 }, hair: { h: 0.0018, tris: 26000 }, hand: { h: 0.0021, tris: 3600 } },
    lo: { head: { h: 0.0022, tris: 6000 }, hair: { h: 0.003, tris: 9000 }, hand: { h: 0.0034, tris: 1100 } }
  },
  head: { skin: SKIN, faceW: 0.98, jaw: 1.06, chin: 1.05, chinLen: 0.92, cheek: 0.96, nose: 0.92, neck: 0.88, eyeGap: 0.0305, eyeY: -0.004, mouthY: -0.0565, noseY: -0.0265, neckShade: 0.22, earRed: 0.15 },
  // the drawn face (character-toon.js): calm, friendly eyes with warm brown irises, straight full brows, a gentle smile
  face: {
    // phase 9 (feature animation, calmer): moderately sized eyes, a simple iris, a clean upper lid line with no flick, a hint of lower lid
    eye: { inner: [-0.0128, -0.001], outer: [0.0156, 0.0022], up: 0.0078, upPeak: -0.08, upPow: 0.58, low: 0.0052, lowPeak: 0.18, lowPow: 0.95,
      lashW: 0.0012, flick: 0.0012, iris: [0.0067, 1.1, 0.0005, -0.0006], irisColor: [0.5, 0.31, 0.18], irisDark: [0.16, 0.08, 0.05],
      lash: [0.07, 0.04, 0.035], sclera: [0.95, 0.93, 0.9], pupil: 0.42, lowerLash: 0.2, crease: 0.35, highlight: 0.27 },
    brow: { x0: 0.0085, x1: 0.0475, dy: 0.0172, arch: 0.0022, w0: 0.0025, w1: 0.0011, tilt: 0.0012, color: [0.06, 0.045, 0.042] },
    mouth: { w: 0.0118, line: 0.00055, color: [0.16, 0.07, 0.06], inner: [0.3, 0.08, 0.08], tongue: [0.7, 0.36, 0.35], tick: 0.4 },
    nose: { x: 0.0022, k: 0.5, len: 0.0026 },
    blush: { x: 0.036, y: -0.021, k: 0.14, r: 0.012, color: [0.62, 0.28, 0.24] }
    // phase 11: clean-shaven (a young face; the talking mouth reads at room distance)
  },
  style: { skin: SKIN, toon: { hair: [0.6, 0.05, 0.25, 9] }, outline: { px: 1.3, maxW: 0.0024 } },
  hair, garments
};
