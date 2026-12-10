// The boss / shopkeeper ("le patron de la boutique") — art direction v2, realism pass.
// Built from the owner's model sheet: red glossy leather jacket with two black V-bands and a quilted stand-up collar, sleeves pushed up
// with black straps, slim red trousers, white socks, black loafers, deep brown MATTE skin, short dense black curls, slender build.
// The photographs are used ONLY for clothing, materials, silhouette, pose, skin finish and the generic hair type: the face is an original
// design (head-shopkeeper.js), no real person is depicted or meant to be recognisable.
import { buildHeadShopkeeper, BOSS_LIDS } from "../head-shopkeeper.js";
import { curlyHair, jacketParts, collarPart, waistParts, strapParts, trimParts, forearmParts, legParts, slenderHandParts } from "../parts-shopkeeper.js";

const SKIN = [0.3, 0.205, 0.17];
// brows: hair-like strands (realism kit), an original shape: a full inner head, a low soft arch, a short tail
const BROWS = { strands: true, color: [0.045, 0.036, 0.033], x0: 0.0118, x1: 0.0562, y: 0.0258, arch: 0.0056, tail: 0.0016, peak: 0.62, h: 0.0049, density: 1, seed: 7 };

function hair(ctx) { return curlyHair(ctx); }
function garments(ctx) {
  const { q } = ctx;
  const parts = [];
  const J = jacketParts(q, { skin: SKIN });
  parts.push(...J.parts);
  parts.push(collarPart(q));
  parts.push(...waistParts(q));
  const S = strapParts(q, J);
  parts.push(...S.parts);
  J.strapInfo = S.strapInfo;
  parts.push(...trimParts(q, J));
  parts.push(...forearmParts(q, SKIN));
  parts.push(...slenderHandParts(q, SKIN));
  parts.push(...legParts(q));
  return parts;
}

export default {
  id: "shopkeeper",
  headScale: 1.0, // adult proportions: about 23 cm chin to crown for a 1.79 m figure (1 / 7.7)
  skin: SKIN,
  headBuilder: buildHeadShopkeeper,
  headAO: 0.3,
  handSize: 0.25, // the shared hand is shrunk to a hidden stub inside the wrist: the visible hands are slenderHandParts()
  lods: {
    hi: { head: { h: 0.0012, tris: 17500 }, hair: { h: 0.0016, tris: 30500 }, hand: { h: 0.005, tris: 120 }, brow: { h: 0.0011, tris: 1300 } },
    lo: { head: { h: 0.0019, tris: 8200 }, hair: { h: 0.003, tris: 9500 }, hand: { h: 0.006, tris: 100 }, brow: { h: 0.0014, tris: 420 } }
  },
  head: { skin: SKIN, lids: BOSS_LIDS, brows: BROWS },
  brows: BROWS,
  // real eyes (realism kit, character.js): iris texture, bulged cornea, lids with thickness and an almond edge, lashes, caruncle, eye occlusion
  eyes: { real: true, iris: [0.2, 0.115, 0.065], irisR: 33, pupil: 0.4, lashes: { upper: 40, lower: 18, length: 0.0068, color: [0.03, 0.024, 0.022] }, seed: 4 },
  style: { skin: SKIN, skinMatte: 1, lidRim: [0.11, 0.07, 0.06], lipGloss: 0.6 },
  hair, garments
};
