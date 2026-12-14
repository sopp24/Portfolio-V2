// Street passer-by B (phase 7): a young woman in a 1990s colour-block windbreaker (teal body, plum yoke over the chest and the shoulders, a
// thin off-white stripe between them), stone-wash jeans and white trainers, a dark jaw-length bob. Generic, original anime face (head-anime.js
// parameters, drawn features), plain colours, no logo or lettering: nobody real is depicted or meant to be recognisable.
import { walkerDef } from "../parts-walkers.js";

export default walkerDef({
  id: "walker-b",
  skin: [0.42, 0.28, 0.21],
  face: { faceW: 0.93, jaw: 0.88, chin: 0.92, cheek: 1.08, nose: 0.94, noseTip: 1.08, brow: 0.9, lip: 1.04, lipFull: 1.2, lipColor: [0.36, 0.2, 0.18], forehead: 1.02 },
  hair: { color: [0.1, 0.075, 0.08], line: { front: 0.066, sideRecede: 0.018, side: 0.02, back: -0.05 }, thick: 0.009, bob: { y: -0.112, w: 0.106, back: 0.116 },
    // a full, straight-cut fringe of five pointed locks down to the brows
    locks: [-30, -15, 0, 15, 30].map((a, i) => [[[a * 0.8, 62], [a * 0.9, 44], [a, 26], [a * 1.05, 8 + (i % 2) * 3]], 0.0155, 0.005, { on: "skin", lift: 0.8 }]) },
  blush: 0.18,
  brows: [0.05, 0.04, 0.035], browThick: 0.75,
  iris: [0.16, 0.1, 0.06],
  top: { kind: "jacket", W: 0.8, g: 0.012, hemY: 0.96, collar: "stand", placket: "zip", r: [0.056, 0.05, 0.045], block: { y1: 1.3 }, colors: { main: [0.07, 0.42, 0.44], accent: [0.36, 0.17, 0.36], trim: [0.86, 0.84, 0.78], band: [0.05, 0.25, 0.27] }, folds: 1.4 },
  legs: { colors: { base: [0.36, 0.47, 0.64], fade: [0.6, 0.7, 0.84], deep: [0.22, 0.3, 0.46], thread: [0.82, 0.66, 0.42] }, wash: 1, thigh: 0.084, ankle: 0.054 },
  shoes: { upper: [0.86, 0.85, 0.82], sole: [0.75, 0.73, 0.7] }
});
