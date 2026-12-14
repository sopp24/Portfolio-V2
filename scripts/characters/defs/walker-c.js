// Street passer-by C (phase 7): an older man in an olive-green zip blouson (stand collar, ribbed cuffs and hem), light grey trousers and dark
// shoes, short grey hair receding at the temples. Generic, original anime face (head-anime.js parameters, drawn features), plain colours, no logo: nobody real is
// depicted or meant to be recognisable.
import { walkerDef } from "../parts-walkers.js";

export default walkerDef({
  id: "walker-c",
  skin: [0.84, 0.66, 0.56],
  face: { faceW: 1.0, jaw: 1.02, chin: 0.98, nose: 1.1, noseLen: 1.05, noseTip: 1.1, brow: 1.05, lip: 0.94, lipFull: 0.8, age: 0.9, hollow: 0.35, lipColor: [0.66, 0.44, 0.42], blush: 0.4 },
  hair: { color: [0.6, 0.58, 0.56], tip: [0.78, 0.76, 0.74], line: { front: 0.074, sideRecede: 0.05, side: 0.016, back: -0.052 }, thick: 0.0062, grey: 0.3,
    locks: [[[[12, 66], [2, 56], [-8, 46], [-16, 40]], 0.013, 0.0045, { on: "skin", lift: 0.8 }], [[[58, 34], [64, 20], [68, 8]], 0.011, 0.004, { on: "skin", lift: 0.8 }], [[[-58, 34], [-64, 20], [-68, 8]], 0.011, 0.004, { on: "skin", lift: 0.8 }]] },
  brows: [0.42, 0.4, 0.37],
  iris: [0.3, 0.38, 0.45],
  top: { kind: "jacket", W: 0.88, g: 0.011, hemY: 0.99, collar: "stand", placket: "zip", colors: { main: [0.3, 0.32, 0.2], band: [0.22, 0.23, 0.15] } },
  legs: { plain: true, colors: { base: [0.46, 0.46, 0.45], fade: [0.52, 0.52, 0.5], deep: [0.33, 0.33, 0.33], thread: [0.44, 0.44, 0.43] }, thigh: 0.09, ankle: 0.06 },
  shoes: { upper: [0.1, 0.09, 0.09], sole: [0.05, 0.05, 0.05] }
});
