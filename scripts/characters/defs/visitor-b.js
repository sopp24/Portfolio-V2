// Customer B (decor, browsing the wall shelves / CD cubes) — phase-5 cast, realistic style (docs/ART_DIRECTION.md section 6.3): a woman.
// Outfit from the owner's reference renders: a mustard-yellow cropped blazer (sleeves pushed up) over a white tank, light-blue high-waisted jeans,
// brown boots, big voluminous curly light-brown / honey hair. The references are used ONLY for the clothes, colours, silhouette, the generic hair
// type and the skin finish: the face is an original design (head-visitor-b.js), no real person is depicted or meant to be recognisable.
import { buildHeadVisitorB, VB_LIDS, VB_SKIN } from "../head-visitor-b.js";
import { curlyVolumeHair, garments } from "../parts-visitor-b.js";

const SKIN = VB_SKIN;
// brows: hair-like strands (realism kit), her own shape: groomed, a soft arch at two thirds, a tapered tail; dark brown
const BROWS = { strands: true, color: [0.12, 0.075, 0.05], x0: 0.0122, x1: 0.0562, y: 0.0276, arch: 0.0055, tail: 0.0024, peak: 0.64, h: 0.0038, density: 1.0, len: 0.85, lift: 0.0002, seed: 21 };
// honey-brown curls: a warm light-brown base, honey highlights, darker roots and crevices
const HAIR = { base: [0.5, 0.32, 0.16], light: [0.76, 0.54, 0.3], dark: [0.26, 0.15, 0.07], root: [0.2, 0.12, 0.06] };
function hair(ctx) { return curlyVolumeHair(ctx, HAIR); }

export default {
  id: "visitor-b",
  skin: SKIN,
  headScale: 1.0, // real proportions: about 22 cm chin to crown
  headBuilder: buildHeadVisitorB,
  headAO: 0.3,
  hands: { real: true, size: 0.9, width: 0.9, curl: 0.7, spread: 0.9, thumbOut: 0.2, palm: [0.78, 0.6, 0.5], nail: [0.72, 0.5, 0.45] },
  // budgets: lo <= 650 KB / ~35k tris (the shop always loads lo for the customers); hi is kept for the harness
  lods: {
    hi: { head: { h: 0.0013, tris: 17000 }, brow: { h: 0.0011, tris: 1200 }, hair: { h: 0.0022, tris: 26000 }, hand: { h: 0.0021, tris: 3000 } },
    lo: { head: { h: 0.0019, tris: 6800 }, brow: { h: 0.0014, tris: 380 }, hair: { h: 0.0027, tris: 10900 }, hand: { h: 0.0032, tris: 900 } }
  },
  head: { skin: SKIN, lids: VB_LIDS, brows: BROWS },
  brows: BROWS,
  // real eyes (realism kit): a 23.6 mm globe (head P.eyeR), irisR 29.5 deg = an ~11.6 mm iris, dark brown, mascara'd lashes
  eyes: { real: true, lidColor: [0.57, 0.38, 0.28], iris: [0.24, 0.14, 0.08], irisR: 29.5, pupil: 0.38, lashes: { upper: 30, lower: 12, length: 0.0068, color: [0.035, 0.03, 0.028] }, seed: 17 },
  style: { skin: SKIN, skinMatte: 0.65, lidRim: [0.16, 0.1, 0.08], lipGloss: 0.5, hairGloss: 0.28 },
  hair,
  garments
};
