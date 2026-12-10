// Customer A (decor) — art direction v2, revised cast: a slim, tall young man in 1980s clothes (docs/ART_DIRECTION.md section 6.2).
// Outfit from the owner's reference sheet: orange quilted down vest over a stone-washed denim jacket with the sleeves rolled back
// (cream lining; the brief's small dot print is not baked, it aliased at this vertex density), pale blue / white check shirt with the collar out, high-waisted straight stone-washed jeans, brown belt,
// white high-top sneakers. Short feathered light-brown hair with a lifted quiff. The photograph is used ONLY for the clothes, colours,
// silhouette and pose: the face is an original design (head-visitor-a.js), no real person is depicted or meant to be recognisable.
import { buildHeadVisitorA, VA_LIDS, VA_SKIN } from "../head-visitor-a.js";
import { featheredHair, denimParts, vestParts, shirtParts, cuffParts, jeansParts, sneakerParts, trimParts } from "../parts-visitor-a.js";

const SKIN = VA_SKIN;
// brows: hair-like strands (realism kit), customer A's own shape: fairly straight and full, a low arch, a short tail; a little darker than his hair
const BROWS = { strands: true, color: [0.3, 0.215, 0.14], x0: 0.0118, x1: 0.0572, y: 0.0281, arch: 0.0038, tail: 0.0018, peak: 0.6, h: 0.0048, density: 1.15, len: 0.82, lift: 0.0002, seed: 13 };

const HAIR = { base: [0.64, 0.51, 0.34], light: [0.84, 0.72, 0.52], dark: [0.38, 0.29, 0.18] };
function hair(ctx) { return featheredHair(ctx, HAIR); }
function garments(ctx) {
  const { q } = ctx;
  const D = denimParts(q), V = vestParts(q);
  const S = shirtParts(q, D.shape), J = jeansParts(q, V.shape, D.shape);
  return [...D.parts, ...V.parts, ...S.parts, ...cuffParts(q, SKIN), ...J.parts, ...sneakerParts(q), ...trimParts(q, V.shape, D.shape)];
}

export default {
  id: "visitor-a",
  skin: SKIN,
  headScale: 1.0, // real proportions: the head is ~23 cm chin to crown (about 1/7.7 of his height), ~15 cm wide
  headBuilder: buildHeadVisitorA,
  headAO: 0.3,
  handSize: 1.04,
  handCurl: 0.7,
  lods: {
    hi: { head: { h: 0.0013, tris: 17500 }, hair: { h: 0.0021, tris: 22000 }, brow: { h: 0.0011, tris: 1300 }, hand: { h: 0.0026, tris: 3000 } },
    lo: { head: { h: 0.002, tris: 6200 }, brow: { h: 0.0014, tris: 420 }, hair: { h: 0.0033, tris: 5200 }, hand: { h: 0.004, tris: 1000 } }
  },
  head: { skin: SKIN, lids: VA_LIDS, brows: BROWS },
  brows: BROWS,
  // real eyes (realism kit, character.js): a 24 mm globe (head P.eyeR = 12 mm) with a bulged cornea; irisR 30 deg on that globe = a 12 mm iris
  // (the runtime measures irisR on the globe: 33 deg would be 13 mm); lids along VA_LIDS, lashes.
  eyes: { real: true, iris: [0.36, 0.44, 0.3], irisR: 30, pupil: 0.38, lashes: { upper: 24, lower: 10, length: 0.0062, color: [0.24, 0.17, 0.11] }, seed: 9 },
  // skinMatte 0.3: matte but not chalky; the runtime scales the matte finish's richness terms by skin depth, so this light skin stays rosy, not orange
  style: { skin: SKIN, skinMatte: 0.3, lidRim: [0.5, 0.34, 0.31], lipGloss: 0.25 },
  hair, garments
};
