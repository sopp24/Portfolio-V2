// Customer B (decor) — art direction v2, revised cast: a woman in 1980s clothes (docs/ART_DIRECTION.md section 6.3).
// Outfit from the owner's reference sheet: big voluminous golden-blond feathered hair, black leather biker jacket (wide notched lapels,
// diagonal zip, epaulettes, studs) over a black scoop top, wide black belt with a silver buckle, high-waisted tapered leopard-print trousers,
// black pointed ankle boots, gold hoop earrings, a small red ribbon pin on the lapel. The photograph is used ONLY for the clothes, materials,
// colours, silhouette and pose: the face is an original design (head-visitor-b.js), no real person is depicted or meant to be recognisable.
import { buildHeadVisitorB } from "../head-visitor-b.js";
import { bigHair } from "../parts-visitor-b.js";

const SKIN = [0.8, 0.6, 0.49];
const HAIR = { base: [0.82, 0.63, 0.32], light: [0.98, 0.88, 0.62], dark: [0.56, 0.38, 0.17], root: [0.4, 0.27, 0.12] };
function hair(ctx) { return bigHair(ctx, HAIR); }

export default {
  id: "visitor-b",
  skin: SKIN,
  headScale: 1.06,
  headBuilder: buildHeadVisitorB,
  headAO: 0.3,
  handSize: 0.93,
  handCurl: 0.7,
  lods: {
    hi: { head: { h: 0.0015, tris: 22000 }, hair: { h: 0.0021, tris: 30000 } },
    lo: { head: { h: 0.0021, tris: 9000 }, brow: { h: 0.0014, tris: 380 }, hair: { h: 0.0034, tris: 12000 } }
  },
  head: { skin: SKIN, nose: 0.92, browRidge: 0.8, eyeSock: 0.95 },
  brows: { slab: true, color: [0.34, 0.23, 0.12], thick: 0.4, arch: 1.5, tilt: 0.12, length: 1.0, y: -0.0018 },
  eyes: { iris: [0.36, 0.42, 0.24], size: 0.9, lid: 0.45, lowerLid: 0.0, irisR: 40, pupil: 0.42, lidScale: 1.05, catch: 0.12 },
  style: { skin: SKIN, skinMatte: 0.5, lidRim: [0.12, 0.07, 0.06] },
  hair
};
