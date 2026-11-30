// The boss / shopkeeper ("le patron de la boutique") — art direction v2, revised cast.
// Built from the owner's model sheet: red glossy leather jacket with two black V-bands and a quilted stand-up collar, sleeves pushed up
// with black straps, slim red trousers, white socks, black loafers, deep brown MATTE skin, short dense black curls, slender build.
// The photographs are used ONLY for clothing, materials, silhouette, pose and skin finish: the face is an original design
// (head-shopkeeper.js), no real person is depicted or meant to be recognisable.
import { buildHeadShopkeeper } from "../head-shopkeeper.js";
import { curlyHair, jacketParts, collarPart, waistParts, strapParts, trimParts, forearmParts, legParts } from "../parts-shopkeeper.js";

const SKIN = [0.3, 0.205, 0.17];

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
  parts.push(...legParts(q));
  return parts;
}

export default {
  id: "shopkeeper",
  headScale: 1.04,
  skin: SKIN,
  headBuilder: buildHeadShopkeeper,
  headAO: 0.3,
  handSize: 1.1,
  lods: {
    hi: { head: { h: 0.0014, tris: 18000 }, hair: { h: 0.0019, tris: 24000 }, hand: { h: 0.0026, tris: 2800 }, brow: { h: 0.0011, tris: 700 } },
    lo: { head: { h: 0.0022, tris: 7500 }, hair: { h: 0.0034, tris: 8500 }, hand: { h: 0.004, tris: 900 }, brow: { h: 0.0014, tris: 340 } }
  },
  head: { skin: SKIN, faceW: 1.03, jaw: 1.06, nose: 0.96 },
  brows: { thick: 0.95, arch: 0.5, tilt: 0.08, y: -0.003, length: 1.0, color: [0.07, 0.052, 0.05] },
  eyes: { iris: [0.17, 0.1, 0.06], size: 0.92, lid: 0.4, irisR: 50, pupil: 0.45 },
  style: { skin: SKIN, skinMatte: 1, lidRim: [0.11, 0.07, 0.06] },
  hair, garments
};
