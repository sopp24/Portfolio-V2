// Customer B (decor) — art direction v2, revised cast: a woman in 1980s clothes (docs/ART_DIRECTION.md section 6.3).
// Outfit from the owner's reference sheet: big voluminous golden-blond feathered hair, black leather biker jacket (wide notched lapels,
// diagonal zip, epaulettes, studs) over a black scoop top, wide black belt with a silver buckle, high-waisted tapered leopard-print trousers,
// black pointed ankle boots, gold hoop earrings, a small red ribbon pin on the lapel. The photograph is used ONLY for the clothes, materials,
// colours, silhouette and pose: the face is an original design (head-visitor-b.js), no real person is depicted or meant to be recognisable.
import { buildHeadVisitorB } from "../head-visitor-b.js";
import { bigHair, garments } from "../parts-visitor-b.js";

const SKIN = [0.82, 0.64, 0.54];
// golden blond: a warm honey base, pale champagne highlight streaks, a few deeper honey lowlights, slightly darker roots
const HAIR = { base: [0.85, 0.69, 0.43], light: [1.0, 0.93, 0.75], dark: [0.6, 0.44, 0.24], root: [0.58, 0.43, 0.24] };
function hair(ctx) { return bigHair(ctx, HAIR); }

export default {
  id: "visitor-b",
  skin: SKIN,
  headScale: 1.1,
  headBuilder: buildHeadVisitorB,
  headAO: 0.3,
  handSize: 0.93,
  handCurl: 0.7,
  // budgets: hi <= about 1.7 MB / 110k tris (high tier only), lo <= about 650 KB / 35k tris (medium and low tiers)
  lods: {
    hi: { head: { h: 0.0015, tris: 19000 }, brow: { h: 0.0011, tris: 700 }, hair: { h: 0.0021, tris: 24000 }, hand: { h: 0.0026, tris: 2800 } },
    lo: { head: { h: 0.0021, tris: 6700 }, brow: { h: 0.0014, tris: 300 }, hair: { h: 0.0034, tris: 7400 }, hand: { h: 0.004, tris: 800 } }
  },
  head: { skin: SKIN, faceW: 1.0, jaw: 1.0, chin: 1.0, cheek: 1.0, nose: 0.92, noseTip: 0.95, lip: 1.0, lipFull: 1.0, mouthW: 1.0, neck: 1.0, browRidge: 0.8, eyeR: 0.0139, blush: 0.5 },
  brows: { slab: true, color: [0.42, 0.3, 0.17], thick: 0.6, arch: 0.75, tilt: -0.15, length: 0.96, inner: 0.66, y: -0.0032 },
  eyes: { iris: [0.34, 0.44, 0.5], size: 1.03, lid: 0.42, lowerLid: 0.0, irisR: 44, pupil: 0.42, lidScale: 1.1, catch: 0.12 },
  style: { skin: SKIN, skinMatte: 0.5, lidRim: [0.07, 0.045, 0.04] },
  hair,
  garments
};
