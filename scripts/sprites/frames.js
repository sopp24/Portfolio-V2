// The sheets of the drawn cast (phase 9b): for every character, its views, poses and face states, and how a pose is applied to the 3D rig
// before it is drawn (scripts/sprites/illustrate.js). Views are degrees around the character: 0 = front, 180 = back, the sign = the side the
// camera is on (+ = the character's left). Only one side is drawn: the runtime mirrors it for the other side (src/scene/cutout.js), so each
// sheet is drawn on the side the visitor mostly sees (`side`).
import { applyShopkeeperPose, applyCustomerPose, CD_CASE } from "../../src/scene/people.js";
import { applyWalkPose, GAIT } from "../../src/scene/character-walkers.js";

const deg = (d) => (d * Math.PI) / 180;
// the head turns towards the viewer of the view (partly): the drawn figure acknowledges the visitor, like a paper cutout turning to face you
function lookAtView(c, view, THREE, { look = 0.6, y = 1.62, smile = 0.2, yawLimit = 0.8 } = {}) {
  const r = deg(view);
  const target = new THREE.Vector3(Math.sin(r) * 3, y, Math.cos(r) * 3);
  c.root.updateMatrixWorld(true);
  for (let i = 0; i < 3; i++) c.animateFace(10, 0, { lookAt: target, look, smile, headYawLimit: yawLimit });
}
// the customers' poses are time-driven (people.js applyCustomerPose): settle the head's smoothing at a fixed time
function settleCustomer(c, kind, elapsed) {
  for (let i = 0; i < 60; i++) applyCustomerPose(c, kind, 0.05, elapsed);
}

const T_BREATH = [(3 * Math.PI) / 2 / 1.5, 0, Math.PI / 2 / 1.5];
const TALK_VARIANTS = { blink: { blink: 1 }, a: { mouth: "a" }, i: { mouth: "i" }, u: { mouth: "u" }, e: { mouth: "e" }, o: { mouth: "o" } };
const BLINK = { blink: { blink: 1 } };

// props: illustrated covers (the shop's own sleeves are generated at runtime; these are drawn stand-ins in the same spirit)
function coverTexture(THREE, draw, size = 128) {
  const cv = document.createElement("canvas"); cv.width = cv.height = size;
  draw(cv.getContext("2d"), size);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function sleeveProp(THREE) {
  const map = coverTexture(THREE, (g, s) => {
    g.fillStyle = "#e0552f"; g.fillRect(0, 0, s, s);
    g.fillStyle = "#f6e7c8"; g.beginPath(); g.arc(s * 0.5, s * 0.58, s * 0.3, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#2a1f2e"; g.beginPath(); g.arc(s * 0.5, s * 0.58, s * 0.3, Math.PI, Math.PI * 2); g.fill();
    g.fillStyle = "#f6e7c8"; g.fillRect(s * 0.1, s * 0.1, s * 0.5, s * 0.06);
  });
  const geo = new THREE.BoxGeometry(0.31, 0.31, 0.004);
  const mesh = new THREE.Mesh(geo, [0, 0, 0, 0, 1, 1].map((i) => new THREE.MeshLambertMaterial(i ? { map } : { color: 0xd8cbb0 })));
  mesh.position.set(0.0, -0.11, 0.045); mesh.rotation.set(0.15, 0, 0);
  return mesh;
}
function cdProp(THREE) {
  const map = coverTexture(THREE, (g, s) => {
    g.fillStyle = "#3d6fb0"; g.fillRect(0, 0, s, s);
    g.fillStyle = "#f2c94c"; g.beginPath(); g.arc(s * 0.36, s * 0.4, s * 0.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#f6efe0"; g.fillRect(s * 0.12, s * 0.74, s * 0.76, s * 0.08);
  });
  const geo = new THREE.BoxGeometry(0.125, 0.142, 0.01);
  const mesh = new THREE.Mesh(geo, [0, 0, 0, 0, 1, 1].map((i) => new THREE.MeshLambertMaterial(i ? { map } : { color: 0xe8e4dc })));
  mesh.position.set(...CD_CASE.position); mesh.rotation.set(...CD_CASE.rotation);
  return mesh;
}

const walkerSheet = (id) => ({
  lod: "lo", ppm: 170, ss: 3, side: 1, views: [0, 90, 180],
  illustrate: { face: { eyeUp: 1.3, eyeLow: 1.0, irisScale: 1.3, lashScale: 2.0 } },
  fps: { walk: 0 },
  frames: [
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ pose: { name: "walk" + k, kind: "walk", ph: (k / 8) * Math.PI * 2, loop: "walk" }, views: [90], face: { smile: 0.15 } })),
    ...[0, 1, 2, 3].map((k) => ({ pose: { name: "walkf" + k, kind: "walk", ph: (k / 4) * Math.PI * 2, loop: "walkf" }, views: [0, 180], face: { smile: 0.15 } }))
  ],
  apply(c, pose) {
    if (!c.userData) c.userData = {};
    if (!c.userData.rest) c.userData.rest = Object.fromEntries(Object.entries(c.bones).map(([n, b]) => [n, b.position.clone()]));
    applyWalkPose(c.bones, c.userData.rest, GAIT[id], pose.ph);
  }
});

export const CAST = {
  shopkeeper: {
    lod: "hi", ppm: 260, ss: 3, hiPpm: 820, side: -1, views: [0, -45, -90, 180],
    // the chat bust: a height band (metres) drawn at hiPpm for the poses seen in the chat
    bustY: [1.1, 2.1],
    illustrate: { face: { blush: 0.2, blushColor: [0.86, 0.34, 0.3], lashScale: 2.2, flick: 0.0014, crease: 0, browScale: 1.15, eyeUp: 1.3, eyeLow: 1.05, irisScale: 1.3, irisAspect: 1.22, mouthLine: [0.1, 0.04, 0.04], mouthWeight: 1.5, lipTick: [0.62, 0.38, 0.3], iris: [0.1, 0.055, 0.04], irisLo: [0.32, 0.18, 0.1] } },
    fps: { idle: 1.6, wave: 7, talk: 3 },
    frames: [
      { pose: { name: "idle0", kind: "idle", t: T_BREATH[0], loop: "idle" }, views: [0, -45, -90, 180], face: { smile: 0.25 }, variants: TALK_VARIANTS, hi: true },
      { pose: { name: "idle1", kind: "idle", t: T_BREATH[1], loop: "idle" }, views: [0, -45, -90, 180], face: { smile: 0.25 }, variants: BLINK },
      { pose: { name: "idle2", kind: "idle", t: T_BREATH[2], loop: "idle" }, views: [0, -45, -90, 180], face: { smile: 0.25 }, variants: BLINK },
      { pose: { name: "wave0", kind: "wave", t: 0.3, w: -1, loop: "wave" }, views: [0, -45], face: { smile: 1, brow: 0.6 }, variants: BLINK, hi: true },
      { pose: { name: "wave1", kind: "wave", t: 0.3, w: 1, loop: "wave" }, views: [0, -45], face: { smile: 1, brow: 0.6 }, variants: BLINK, hi: true },
      { pose: { name: "talk0", kind: "talk", t: 0.45, loop: "talk" }, views: [0, -45], face: { smile: 0.3 }, variants: TALK_VARIANTS, hi: true },
      { pose: { name: "talk1", kind: "talk", t: 1.7, loop: "talk" }, views: [0, -45], face: { smile: 0.3, brow: 0.4 }, variants: TALK_VARIANTS, hi: true }
    ],
    apply(c, pose, view, THREE) {
      applyShopkeeperPose(c, pose.t, { greeting: pose.kind === "wave" ? 1 : 0, talking: pose.kind === "talk" ? 1 : 0 });
      if (pose.kind === "wave") {
        // a drawn "hello": the hand up by the head, waving from the elbow (the 3D wave holds the arm out level, which reads stiff on paper)
        const b = c.bones;
        b["upperArm.L"].rotation.set(-0.25, 0, 1.25);
        b["foreArm.L"].rotation.set(-0.2, 0, 1.45 + 0.22 * pose.w);
        b["hand.L"].rotation.set(0.0, 0, 0.25 * pose.w);
      }
      lookAtView(c, view, THREE, { look: Math.abs(view) > 100 ? 0 : 0.65, smile: pose.kind === "wave" ? 1 : 0.25 });
    }
  },
  // customer A: browsing a crate side-on to the room (his +x side faces the shop front: drawn from that side)
  "visitor-a": {
    lod: "hi", ppm: 250, ss: 3, side: 1, views: [0, 45, 90, 135, 180],
    illustrate: { face: { eyeUp: 1.32, eyeLow: 1.02, irisScale: 1.32, irisAspect: 1.24, lashScale: 2.0, browScale: 1.2 } },
    props: (THREE) => [{ mesh: sleeveProp(THREE), bone: "hand.R" }],
    frames: [
      { pose: { name: "browse0", kind: "browser", e: 1.43, loop: "browse" }, views: [0, 45, 90, 135, 180], face: { lids: 0.5, smile: 0.1 }, variants: BLINK },
      { pose: { name: "browse1", kind: "browser", e: 4.28, loop: "browse" }, views: [0, 45, 90, 135, 180], face: { lids: 0.5, smile: 0.1 }, variants: BLINK },
      { pose: { name: "glance", kind: "browser", e: 8.0 }, views: [0, 45, 90, 135, 180], face: { lids: 0, smile: 0.25, brow: 0.3 }, variants: BLINK }
    ],
    apply(c, pose) { settleCustomer(c, "browser", pose.e); }
  },
  // customer B: at the CD shelf (her -x side faces the room: drawn from that side)
  "visitor-b": {
    lod: "hi", ppm: 250, ss: 3, side: -1, views: [0, -45, -90, -135, 180],
    illustrate: { face: { eyeUp: 1.32, eyeLow: 1.02, irisScale: 1.32, irisAspect: 1.24, lashScale: 2.2, crease: 0.35, browScale: 1.0, mouthLine: [0.45, 0.16, 0.14] } },
    props: (THREE) => [{ mesh: cdProp(THREE), bone: "hand.R" }],
    frames: [
      { pose: { name: "reach0", kind: "cd", e: 3.14, cd: false, loop: "reach" }, views: [0, -45, -90, -135, 180], face: { smile: 0.15 }, variants: BLINK },
      { pose: { name: "reach1", kind: "cd", e: -3.0, cd: false, loop: "reach" }, views: [0, -45, -90, -135, 180], face: { smile: 0.15 }, variants: BLINK },
      { pose: { name: "hold", kind: "cd", e: 9.5, cd: true }, views: [0, -45, -90, -135, 180], face: { lids: 0.45, smile: 0.3 }, variants: BLINK },
      { pose: { name: "lookup", kind: "cd", e: 13.0, cd: true }, views: [0, -45, -90, -135, 180], face: { smile: 0.35, brow: 0.3 }, variants: BLINK }
    ],
    apply(c, pose) {
      settleCustomer(c, "cd", pose.e);
      c.root.traverse((o) => { if (o.isMesh && o.geometry?.parameters?.width === 0.125) o.visible = !!pose.cd; });
    }
  },
  "walker-a": walkerSheet("walker-a"),
  "walker-b": walkerSheet("walker-b"),
  "walker-c": walkerSheet("walker-c")
};
