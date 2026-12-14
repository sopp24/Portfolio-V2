// Street passer-by A (phase 7, seen through the windows and in the intro): a man in his forties in a knee-length stone-coloured raincoat
// with a darker collar, navy trousers and brown leather shoes, short dark-brown side-parted hair. Generic, original anime face (head-anime.js
// parameters, drawn features), plain colours, no logo: nobody real is depicted or meant to be recognisable.
import { walkerDef } from "../parts-walkers.js";

export default walkerDef({
  id: "walker-a",
  skin: [0.78, 0.6, 0.48],
  face: { faceW: 1.03, jaw: 1.08, chin: 1.05, nose: 1.06, noseLen: 1.1, brow: 1.1, lip: 0.96, lipFull: 0.85, age: 0.45, lipColor: [0.62, 0.4, 0.36], hollow: 0.2 },
  hair: { color: [0.24, 0.16, 0.11], line: { front: 0.066, sideRecede: 0.03, side: 0.018, back: -0.05 }, thick: 0.0085, top: 0.6, grey: 0.1,
    // a side parting on his left: three locks swept across the forehead, one over each temple
    locks: [
      [[[34, 56], [26, 42], [16, 30], [6, 22]], 0.014, 0.005, { on: "skin", lift: 0.8 }], [[[18, 58], [8, 44], [-4, 32], [-16, 24]], 0.015, 0.005, { on: "skin", lift: 0.8 }],
      [[[0, 60], [-12, 46], [-24, 34], [-36, 26]], 0.015, 0.005, { on: "skin", lift: 0.8 }],
      [[[54, 40], [60, 24], [64, 10]], 0.012, 0.0045, { on: "skin", lift: 0.8 }], [[[-54, 40], [-60, 24], [-64, 10]], 0.012, 0.0045, { on: "skin", lift: 0.8 }]
    ] },
  iris: [0.22, 0.15, 0.09],
  top: { kind: "coat", W: 0.86, g: 0.012, hemY: 0.56, collar: "lapel", placket: "off", colors: { main: [0.55, 0.48, 0.36], band: [0.4, 0.35, 0.26] } },
  legs: { plain: true, colors: { base: [0.13, 0.15, 0.22], fade: [0.18, 0.2, 0.27], deep: [0.09, 0.1, 0.15], thread: [0.15, 0.17, 0.24] } },
  shoes: { upper: [0.22, 0.13, 0.08], sole: [0.08, 0.06, 0.05] }
});
