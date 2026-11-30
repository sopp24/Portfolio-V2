// Customer A (decor) — art direction v2, revised cast: a slim, tall young man in 1980s clothes (docs/ART_DIRECTION.md section 6.2).
// Outfit from the owner's reference sheet: orange quilted down vest over a stone-washed denim jacket with the sleeves rolled back
// (cream dotted lining), pale blue / white check shirt with the collar out, high-waisted straight stone-washed jeans, brown belt,
// white high-top sneakers. Short feathered light-brown hair with a lifted quiff. The photograph is used ONLY for the clothes, colours,
// silhouette and pose: the face is an original design (head-visitor-a.js), no real person is depicted or meant to be recognisable.
import { buildHeadVisitorA } from "../head-visitor-a.js";
import { featheredHair, denimParts, vestParts, shirtParts, cuffParts, jeansParts, sneakerParts, trimParts } from "../parts-visitor-a.js";

const OVR = (typeof process !== "undefined" && process.env && process.env.VA_OVR) ? JSON.parse(process.env.VA_OVR) : {}; // TEMP iteration hook
const SKIN = [0.79, 0.62, 0.55];

const HAIR = { base: [0.64, 0.51, 0.34], light: [0.84, 0.72, 0.52], dark: [0.38, 0.29, 0.18], ...(OVR.hair || {}) };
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
  headScale: OVR.headScale ?? 1.05,
  headBuilder: buildHeadVisitorA,
  headAO: 0.3,
  handSize: 1.04,
  handCurl: 0.7,
  lods: {
    hi: { head: { h: 0.0015, tris: 17000 }, hair: { h: 0.0021, tris: 22000 }, brow: { h: 0.0011, tris: 700 }, hand: { h: 0.0026, tris: 3000 } },
    lo: { head: { h: 0.0021, tris: 5800 }, brow: { h: 0.0014, tris: 340 }, hair: { h: 0.0033, tris: 5200 }, hand: { h: 0.004, tris: 1000 } }
  },
  head: { skin: SKIN, faceW: 1.03, lowerW: 1.08, faceLen: 0.92, jaw: 1.1, chin: 1.08, cheek: 0.9, neck: 1.02, nose: 0.86, noseLen: 0.75, noseTip: 0.95, lip: 1.04, lipFull: 1.15, blush: 0.3, ear: 0.88, eyeGap: 0.031, eyeSock: 1.04, eyeDepth: 0.0094, lipColor: [0.6, 0.3, 0.29], ...(OVR.head || {}) },
  brows: { slab: true, color: [0.42, 0.3, 0.18], thick: 0.85, inner: 0.72, arch: 0.65, tilt: -0.05, length: 1.0, y: 0.0028, ...(OVR.brows || {}) },
  eyes: { iris: [0.3, 0.36, 0.2], size: 0.9, lid: 0.5, lowerLid: -0.05, irisR: 47, pupil: 0.42, lidScale: 1.035, catch: 0.12, ...(OVR.eyes || {}) },
  style: { skin: [0.74, 0.57, 0.5], skinMatte: 0.35, lidRim: [0.3, 0.17, 0.14] },
  hair, garments
};
