// Customer A (decor, browsing the crates) — phase-5 cast, realistic style (docs/ART_DIRECTION.md section 6.2): a slim young man.
// Outfit from the owner's reference renders: a stone-washed blue denim jacket with the cuffs rolled back over a pale dotted lining and a pin or
// two (generic shapes), a pale blue / white check shirt, high-waisted straight jeans, white leather sneakers with a plain red side panel (no
// brand mark), short brown feathered hair. The references are used ONLY for the clothes, colours, silhouette and generic hair type: the face is
// an original design (head-visitor-a.js), no real person is depicted or meant to be recognisable.
import { buildHeadVisitorA, VA_LIDS, VA_SKIN } from "../head-visitor-a.js";
import { featheredHair, denimParts, shirtParts, cuffParts, jeansPartsA, sneakerParts, trimParts } from "../parts-visitor-a.js";

const SKIN = VA_SKIN;
// brows: hair-like strands (realism kit), customer A's own shape: fairly straight and full, a low arch, a short tail; a little darker than his hair
const BROWS = { strands: true, color: [0.17, 0.11, 0.07], x0: 0.0118, x1: 0.0572, y: 0.0281, arch: 0.0038, tail: 0.0018, peak: 0.6, h: 0.0048, density: 1.15, len: 0.82, lift: 0.0002, seed: 13,
  // phase 7, lo only: a fuller base layer carries the shape (strands mostly sunk in it, blended softly), roots only well inside the outline and
  // strands stop at it (no stray hair at the inner end), so the 400-triangle brow reads as one continuous brow instead of tufts
  lo: { layer: 2.2, lift: 0.0001, edgeMin: 0.35, clip: true, smooth: 0.00022, innerSoft: 1, toneVar: 0.45 } };

// medium brown, warm; lighter sun-faded tips, darker roots
const HAIR = { base: [0.33, 0.22, 0.13], light: [0.5, 0.36, 0.22], dark: [0.17, 0.11, 0.065] };
function hair(ctx) { return featheredHair(ctx, HAIR); }
function garments(ctx) {
  const { q } = ctx;
  const D = denimParts(q);
  const S = shirtParts(q, D.shape), J = jeansPartsA(q, D.shape);
  return [...D.parts, ...S.parts, ...cuffParts(q, SKIN), ...J.parts, ...sneakerParts(q), ...trimParts(q, D.shape)];
}

export default {
  id: "visitor-a",
  skin: SKIN,
  headScale: 1.0, // real proportions: the head is ~23 cm chin to crown (about 1/7.7 of his height), ~15 cm wide
  headBuilder: buildHeadVisitorA,
  headAO: 0.3,
  hands: { real: true, size: 1.0, width: 1.0, curl: 0.75, spread: 0.9, thumbOut: 0.15 },
  // budgets: lo <= 650 KB / ~35k tris (the shop always loads lo for the customers); hi is kept for the harness
  lods: {
    hi: { head: { h: 0.0013, tris: 17000 }, hair: { h: 0.0021, tris: 20000 }, brow: { h: 0.0011, tris: 1300 }, hand: { h: 0.0022, tris: 3200 } },
    lo: { head: { h: 0.0019, tris: 7200 }, brow: { h: 0.0014, tris: 700 }, hair: { h: 0.0029, tris: 6000 }, hand: { h: 0.0034, tris: 1000 } }
  },
  head: { skin: SKIN, lids: VA_LIDS, brows: BROWS },
  brows: BROWS,
  // real eyes (realism kit): a 24 mm globe (head P.eyeR = 12 mm) with a bulged cornea; irisR 29 deg on that globe = an ~11.6 mm iris
  eyes: { real: true, lidColor: [0.73, 0.54, 0.45], iris: [0.3, 0.36, 0.26], irisR: 29, pupil: 0.38, lashes: { upper: 22, lower: 9, length: 0.005, color: [0.12, 0.08, 0.05] }, seed: 9 },
  style: { skin: SKIN, skinMatte: 0.3, lidRim: [0.5, 0.34, 0.31], lipGloss: 0.25, hairGloss: 0.55 },
  hair, garments
};
