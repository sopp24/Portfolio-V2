// Customer B (decor) — art direction v2, revised cast: a woman in 1980s clothes (docs/ART_DIRECTION.md section 6.3).
// Outfit from the owner's reference sheet: big voluminous golden-blond feathered hair, black leather biker jacket (wide notched lapels,
// diagonal zip, epaulettes, studs) over a black scoop top, wide black belt with a silver buckle, high-waisted tapered leopard-print trousers,
// black pointed ankle boots, gold hoop earrings, a small red ribbon pin on the lapel. The photograph is used ONLY for the clothes, materials,
// colours, silhouette and pose: the face is an original design (head-visitor-b.js), no real person is depicted or meant to be recognisable.
import { buildHeadVisitorB, VB_LIDS, VB_SKIN } from "../head-visitor-b.js";
import { bigHair, garments } from "../parts-visitor-b.js";

const SKIN = VB_SKIN;
// brows: hair-like strands (realism kit), her own shape: groomed, a clear arch at two thirds, a tapered tail; golden brown (a shade darker than
// her hair, as natural blond brows are)
const BROWS = { strands: true, color: [0.4, 0.29, 0.18], x0: 0.0122, x1: 0.0562, y: 0.0276, arch: 0.0062, tail: 0.0026, peak: 0.66, h: 0.0036, density: 1.0, len: 0.85, lift: 0.0002, seed: 21 };
// golden blond: a warm honey base, pale champagne highlight streaks, a few deeper honey lowlights, slightly darker roots
const HAIR = { base: [0.85, 0.69, 0.43], light: [1.0, 0.93, 0.75], dark: [0.6, 0.44, 0.24], root: [0.58, 0.43, 0.24] };
function hair(ctx) { return bigHair(ctx, HAIR); }

export default {
  id: "visitor-b",
  skin: SKIN,
  headScale: 1.0, // real proportions: about 22 cm chin to crown, 14 cm wide
  headBuilder: buildHeadVisitorB,
  headAO: 0.3,
  handSize: 0.93,
  handCurl: 0.7,
  // budgets: hi <= about 1.7 MB / 110k tris (high tier only), lo <= about 650 KB / 35k tris (medium and low tiers)
  lods: {
    hi: { head: { h: 0.0013, tris: 18500 }, brow: { h: 0.0011, tris: 1300 }, hair: { h: 0.0021, tris: 24000 }, hand: { h: 0.0026, tris: 2800 } },
    lo: { head: { h: 0.002, tris: 6200 }, brow: { h: 0.0014, tris: 420 }, hair: { h: 0.0034, tris: 7400 }, hand: { h: 0.004, tris: 800 } }
  },
  head: { skin: SKIN, lids: VB_LIDS, brows: BROWS },
  brows: BROWS,
  // real eyes (realism kit): a 23.6 mm globe (head P.eyeR), irisR 30 deg = an ~11.8 mm iris, lids along VB_LIDS, mascara'd lashes
  eyes: { real: true, iris: [0.38, 0.5, 0.6], irisR: 30, pupil: 0.38, lashes: { upper: 30, lower: 13, length: 0.0074, color: [0.05, 0.042, 0.04] }, seed: 17 },
  style: { skin: SKIN, skinMatte: 0.3, lidRim: [0.07, 0.045, 0.04], lipGloss: 0.55 },
  hair,
  garments
};
