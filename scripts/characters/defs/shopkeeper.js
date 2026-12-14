// The shopkeeper (the shop's AI host, behind the counter) — phase-5 cast, realistic style (docs/ART_DIRECTION.md section 6.1).
// Outfit from the owner's reference renders: a blue wool flat cap, a chunky striped knit sweater (navy, mid-blue, grey-blue and cream stripes,
// blue sleeves with stripes), a white shirt collar at the neck, patterned suspenders over the sweater, jeans; slender build; short black curly
// hair under the cap; matte deep-brown skin. The references are used ONLY for clothing, materials, colours, silhouette, the generic hair type and
// the skin finish: the face is an original design (head-shopkeeper.js, with a short trimmed beard), no real person is depicted or meant to be
// recognisable.
import { buildHeadShopkeeper, BOSS_LIDS } from "../head-shopkeeper.js";
import { curlyHair, capPart, sweaterParts, shirtCollarPart, suspenderParts, legParts } from "../parts-shopkeeper.js";

const SKIN = [0.3, 0.205, 0.17];
// brows: hair-like strands (realism kit), an original shape: a full inner head, a low soft arch, a short tail
const BROWS = { strands: true, color: [0.045, 0.036, 0.033], x0: 0.0118, x1: 0.0562, y: 0.0258, arch: 0.0056, tail: 0.0016, peak: 0.62, h: 0.0049, density: 1, seed: 7 };

function hair(ctx) { return [...curlyHair(ctx, { skin: SKIN }), capPart(ctx)]; }
function garments(ctx) {
  const { q } = ctx;
  const S = sweaterParts(q);
  const L = legParts(q);
  return [...S.parts, shirtCollarPart(q, S), ...suspenderParts(q, S, L.shape), ...L.parts];
}

export default {
  id: "shopkeeper",
  headScale: 1.0, // adult proportions: about 23 cm chin to crown for a 1.79 m figure (1 / 7.7)
  skin: SKIN,
  headBuilder: buildHeadShopkeeper,
  headAO: 0.3,
  // realism kit: five-finger hands (slender, long fingers), palms lighter
  hands: { real: true, size: 0.98, width: 0.94, curl: 0.7, spread: 0.8, thumbOut: 0.1, palm: [0.55, 0.38, 0.32], nail: [0.52, 0.38, 0.34], knuckle: [0.24, 0.16, 0.135] },
  // a short, trimmed beard and moustache (part of the original face design)
  beard: { material: "beard", color: [0.03, 0.026, 0.025], thick: 0.0015, moustache: 0.0014, relief: 0.00035, top: [[0, -0.0375], [0.016, -0.04], [0.03, -0.05], [0.045, -0.045], [0.056, -0.03], [0.064, -0.006]], tris: [3600, 1200] },
  // budgets: hi <= 1.7 MB / ~105k tris (high tier only), lo <= 650 KB / ~40k tris
  lods: {
    hi: { head: { h: 0.0012, tris: 18000 }, hair: { h: 0.0016, tris: 14000 }, hand: { h: 0.0021, tris: 3600 }, brow: { h: 0.0011, tris: 1300 } },
    lo: { head: { h: 0.0019, tris: 8000 }, hair: { h: 0.003, tris: 5200 }, hand: { h: 0.0034, tris: 1100 }, brow: { h: 0.0014, tris: 420 } }
  },
  head: { skin: SKIN, lids: BOSS_LIDS, brows: BROWS },
  brows: BROWS,
  // real eyes (realism kit, character.js): iris texture, bulged cornea, lids with thickness, lashes, caruncle, eye occlusion
  eyes: { real: true, iris: [0.2, 0.115, 0.065], irisR: 29.5, pupil: 0.4, lashes: { upper: 28, lower: 10, length: 0.0052, color: [0.03, 0.024, 0.022] }, caruncle: [0.24, 0.125, 0.11], seed: 4 },
  style: { skin: SKIN, skinMatte: 1, lidRim: [0.11, 0.07, 0.06], lipGloss: 0.5, hairGloss: 0.7 },
  hair, garments
};
