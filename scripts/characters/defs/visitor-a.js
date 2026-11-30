// Customer A (decor) — art direction v2, revised cast: a slim, tall young man in 1980s clothes (docs/ART_DIRECTION.md section 6.2).
// Outfit from the owner's reference sheet: orange quilted down vest over a stone-washed denim jacket with the sleeves rolled back
// (cream dotted lining), pale blue / white check shirt with the collar out, high-waisted straight stone-washed jeans, brown belt,
// white high-top sneakers. Short feathered light-brown hair with a lifted quiff. The photograph is used ONLY for the clothes, colours,
// silhouette and pose: the face is an original design (head-visitor-a.js), no real person is depicted or meant to be recognisable.
import { buildHeadVisitorA } from "../head-visitor-a.js";
import { featheredHair, denimParts, vestParts, shirtParts, cuffParts, jeansParts, sneakerParts, trimParts } from "../parts-visitor-a.js";

const SKIN = [0.77, 0.59, 0.52];

const HAIR = { base: [0.45, 0.35, 0.24], light: [0.64, 0.52, 0.36], dark: [0.29, 0.21, 0.14] };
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
  headScale: 1.1,
  headBuilder: buildHeadVisitorA,
  headAO: 0.3,
  handSize: 1.04,
  handCurl: 0.55,
  lods: {
    hi: { head: { h: 0.0015, tris: 19000 }, hair: { h: 0.0021, tris: 16000 }, brow: { h: 0.0011, tris: 700 }, hand: { h: 0.0026, tris: 3000 } },
    lo: { head: { h: 0.0021, tris: 9000 }, brow: { h: 0.0014, tris: 360 }, hair: { h: 0.0033, tris: 7000 }, hand: { h: 0.004, tris: 1100 } }
  },
  head: { skin: SKIN, faceW: 0.95, lowerW: 0.97, faceLen: 0.93, jaw: 1.0, cheek: 0.75, neck: 1.2, nose: 0.82, noseLen: 0.8, noseTip: 0.92, lipFull: 1.0, blush: 0.34, ear: 0.92, eyeGap: 0.0305, eyeSock: 0.95 },
  brows: { slab: true, color: [0.4, 0.28, 0.16], thick: 0.5, arch: 0.6, tilt: 0.0, length: 1.0, y: 0.002 },
  eyes: { iris: [0.3, 0.36, 0.2], size: 0.86, lid: 0.46, lowerLid: -0.1, irisR: 42, pupil: 0.42, lidScale: 1.035, catch: 0.12 },
  style: { skin: [0.72, 0.54, 0.47], skinMatte: 0.6, lidRim: [0.3, 0.17, 0.14] },
  hair, garments
};
