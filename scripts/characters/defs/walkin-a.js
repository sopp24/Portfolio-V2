// The walk-in (phase 13): a passer-by who comes into the shop now and then, browses a rack or two, sometimes buys a record and walks off
// down the street. A young man in 1980s everyday clothes: a navy knit jumper with a brick-red yoke over the chest and a thin cream stripe
// under it, light stone-wash jeans and white trainers, dark hair with volume on top. Built like the street walkers (parts-walkers.js), with a
// finer level of detail (he comes close to the visitor in the shop). Generic, original anime face (head-anime.js parameters, drawn
// features), plain colours, no logo or lettering: nobody real is depicted or meant to be recognisable.
import { walkerDef, WALKER_LODS } from "../parts-walkers.js";

const def = walkerDef({
  id: "walkin-a",
  skin: [0.7, 0.52, 0.4],
  face: { faceW: 0.97, jaw: 0.96, chin: 1.0, cheek: 1.02, nose: 1.0, noseLen: 1.0, brow: 1.0, lip: 1.0, lipFull: 0.95, age: 0.1, lipColor: [0.58, 0.36, 0.32] },
  hair: { color: [0.12, 0.09, 0.08], line: { front: 0.07, sideRecede: 0.02, side: 0.018, back: -0.05 }, thick: 0.0095, top: 1.0,
    // volume on top, swept up and back, a short lock falling over the forehead
    locks: [
      [[[10, 64], [6, 52], [0, 40], [-8, 30]], 0.015, 0.005, { on: "skin", lift: 0.8 }],
      [[[56, 40], [60, 26], [64, 12]], 0.012, 0.0045, { on: "skin", lift: 0.8 }], [[[-56, 40], [-60, 26], [-64, 12]], 0.012, 0.0045, { on: "skin", lift: 0.8 }]
    ] },
  brows: [0.1, 0.07, 0.06], browThick: 1.0,
  iris: [0.2, 0.13, 0.08],
  top: { kind: "knit", W: 0.86, g: 0.012, hemY: 0.95, collar: "rib", r: [0.056, 0.05, 0.045], block: { y1: 1.31 },
    colors: { main: [0.12, 0.15, 0.3], accent: [0.62, 0.19, 0.15], trim: [0.88, 0.84, 0.74], band: [0.09, 0.11, 0.22] } },
  legs: { colors: { base: [0.46, 0.56, 0.7], fade: [0.68, 0.76, 0.86], deep: [0.3, 0.38, 0.52], thread: [0.8, 0.66, 0.44] }, wash: 1, thigh: 0.088, ankle: 0.056 },
  shoes: { upper: [0.92, 0.91, 0.88], sole: [0.8, 0.78, 0.74] }
});
// the cast's proportions (phase 12: the larger heads of the shopkeeper and the customers), a finer mesh than the street walkers (seen
// from 1-2 m in the shop)
def.headScale = 1.1; def.headPivot = -0.1;
const L = WALKER_LODS.lo;
def.lods = { lo: { ...L, head: { h: 0.0027, tris: 3000 }, hair: { h: 0.004, tris: 1300 }, hand: { h: 0.0045, tris: 220 }, body: { h: 0.0085, tris: 2300 }, legs: { h: 0.009, tris: 1500 } } };
export default def;
