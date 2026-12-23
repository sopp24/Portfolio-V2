// The sheets of the drawn cast (phase 9b): for every character, its views, poses and face states, and how a pose is applied to the 3D rig
// before it is drawn (scripts/sprites/illustrate.js). Views are degrees around the character: 0 = front, 180 = back, the sign = the side the
// camera is on (+ = the character's left). Only one side is drawn: the runtime mirrors it for the other side (src/scene/cutout.js), so each
// sheet is drawn on the side the visitor mostly sees (`side`).
import { applyShopkeeperPose } from "../../src/scene/people.js";
import { applyWalkPose, GAIT } from "../../src/scene/character-walkers.js";

const deg = (d) => (d * Math.PI) / 180;
// the head turns towards the viewer of the view (partly): the drawn figure acknowledges the visitor, like a paper cutout turning to face you
function lookAtView(c, view, THREE, { look = 0.6, y = 1.62, smile = 0.2, yawLimit = 0.8 } = {}) {
  const r = deg(view);
  const target = new THREE.Vector3(Math.sin(r) * 3, y, Math.cos(r) * 3);
  c.root.updateMatrixWorld(true);
  for (let i = 0; i < 3; i++) c.animateFace(10, 0, { lookAt: target, look, smile, headYawLimit: yawLimit });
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
// The street walkers only ever walk along the pavement, so the visitor sees them from the side, coming in three-quarter front and going in
// three-quarter back (phase 10: the 3/4 drawings replace the straight front / back ones, which flipped too abruptly from the side view;
// mirrored for the other direction). Drawn at 150 px/m, 54 px/m on the low tier (phase 12) (seen from the shop, 5-12 m away).
const walkerSheet = (id) => ({
  lod: "lo", ppm: 150, lowScale: 0.36, ss: 3, side: 1, views: [45, 90, 135],
  illustrate: { face: { eyeUp: 1.3, eyeLow: 1.0, irisScale: 1.3, lashScale: 2.0 } },
  fps: { walk: 0 },
  frames: [
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ pose: { name: "walk" + k, kind: "walk", ph: (k / 8) * Math.PI * 2, loop: "walk" }, views: [90], face: { smile: 0.15 } })),
    ...[0, 1, 2, 3, 4, 5].map((k) => ({ pose: { name: "walkf" + k, kind: "walk", ph: (k / 6) * Math.PI * 2, loop: "walkf" }, views: [45, 135], face: { smile: 0.15 } }))
  ],
  apply(c, pose) {
    if (!c.userData) c.userData = {};
    if (!c.userData.rest) c.userData.rest = Object.fromEntries(Object.entries(c.bones).map(([n, b]) => [n, b.position.clone()]));
    applyWalkPose(c.bones, c.userData.rest, GAIT[id], pose.ph);
  }
});


// ------------------------------------------------------------------------------------------------ the customers' attitudes (phase 9c)
// Bake-only poses on the shared 18-bone rig (the runtime only shows the drawings). Conventions: spine / chest rotation.x > 0 bends forward,
// upperArm rotation.x < 0 lifts the arm forward, z lifts it sideways (+ for .L, - for .R), foreArm rotation.x < 0 bends the elbow; the head
// is turned by Character.animateFace (restPitch > 0 looks down, restYaw > 0 turns to the character's left, +x).
const CUSTOMER_GAIT = { scale: 1.0, amp: 0.27, arms: 0.7 };
function restOf(c) {
  if (!c.userData) c.userData = {};
  if (!c.userData.rest) c.userData.rest = Object.fromEntries(Object.entries(c.bones).map(([n, b]) => [n, b.position.clone()]));
  return c.userData.rest;
}
function resetPose(c) {
  const rest = restOf(c);
  for (const [n, b] of Object.entries(c.bones)) { b.rotation.set(0, 0, 0); b.position.copy(rest[n]); }
}
// the head: settle animateFace on a turn (yaw, pitch) or, with look > 0, partly towards the viewer of the view
function head(c, THREE, view, { look = 0, yaw = 0, pitch = 0, smile = 0.15 } = {}) {
  const r = deg(view);
  const target = new THREE.Vector3(Math.sin(r) * 3, 1.6, Math.cos(r) * 3);
  c.root.updateMatrixWorld(true);
  for (let i = 0; i < 4; i++) c.animateFace(10, 0, { lookAt: look > 0 ? target : null, look, restYaw: yaw, restPitch: pitch, smile, headYawLimit: 0.85, headPitchLimit: 0.45 });
}
function setArm(b, side, up, fore, hand = [0, 0, 0]) {
  b[`upperArm.${side}`].rotation.set(...up);
  b[`foreArm.${side}`].rotation.set(...fore);
  b[`hand.${side}`].rotation.set(...hand);
}
// a relaxed stance: weight on one leg (w = +-1), arms loose
function stance(b, w = 1, breath = 0) {
  b.hips.rotation.set(0, 0.03 * w, 0.025 * w);
  b["upLeg.L"].rotation.set(-0.02, 0, -0.03 * w + 0.02);
  b["upLeg.R"].rotation.set(0.04, 0, -0.03 * w - 0.02);
  b["lowLeg.L"].rotation.set(w < 0 ? 0.08 : 0.01, 0, 0);
  b["lowLeg.R"].rotation.set(w > 0 ? 0.08 : 0.01, 0, 0);
  b["foot.L"].rotation.set(w < 0 ? -0.06 : 0, 0, 0);
  b["foot.R"].rotation.set(w > 0 ? -0.06 : 0, 0, 0);
  b.spine.rotation.set(0.02 + 0.008 * breath, 0, -0.02 * w);
  b.chest.rotation.set(0.0 + 0.012 * breath, 0, -0.012 * w);
  setArm(b, "L", [0.04, 0, 0.08], [-0.2, 0, 0], [-0.1, 0, 0]);
  setArm(b, "R", [0.04, 0, -0.08], [-0.2, 0, 0], [-0.1, 0, 0]);
}
function showProps(c, names) {
  c.root.traverse((o) => { if (o.userData?.prop) o.visible = names.includes(o.userData.prop); });
}
// the sleeve held up in both hands in front of the face: `turn` = 0 the cover faces the customer, 1 turned round to read the back
function holdUp(b, turn) {
  b.spine.rotation.set(0.0, 0, 0);
  b.chest.rotation.set(-0.02, 0, 0);
  setArm(b, "R", [-0.72, 0.0, 0.3], [-1.05, 0, 0], [0.1, 0.0, 0.0]);
  setArm(b, "L", [-0.68, 0.0, -0.3], [-1.1, 0, 0], [0.1, 0.0, 0.0]);
  void turn;
}
/** The customers' pose library: p.kind in stand / look / glance / nod / dig / pull / read / walk. */
function customerPose(c, p, view, THREE, side) {
  resetPose(c);
  const b = c.bones;
  const front = Math.abs(view) < 90;   // the face is towards the viewer
  switch (p.kind) {
    case "walk": {
      applyWalkPose(b, restOf(c), CUSTOMER_GAIT, p.ph);
      head(c, THREE, view, { pitch: 0.06, smile: 0.12 });
      showProps(c, []);
      return;
    }
    case "stand":
      stance(b, p.w ?? 1, p.breath ?? 0);
      head(c, THREE, view, { look: front ? 0.45 : 0, pitch: 0.04, smile: 0.2 });
      break;
    case "look":     // looking at the shelves / posters above: chin up, leaning back a little
      stance(b, -1, 0);
      b.spine.rotation.x = -0.03; b.chest.rotation.x = -0.04;
      setArm(b, "R", [0.08, 0, -0.06], [-0.28, 0, 0], [-0.15, 0, 0]);
      setArm(b, "L", [0.1, 0, 0.07], [-0.22, 0, 0], [-0.1, 0, 0]);
      head(c, THREE, view, { pitch: -0.32, yaw: 0.12 * side, smile: 0.1 });
      break;
    case "glance":   // looking round the room (towards the viewer)
      stance(b, 1, 0);
      b.chest.rotation.y = 0.12 * side;
      head(c, THREE, view, { look: front ? 0.95 : 0, yaw: 0.7 * side, pitch: -0.04, smile: 0.3 });
      break;
    case "nod":      // a small nod (to the shopkeeper, to the music)
      stance(b, 1, 0);
      head(c, THREE, view, { look: front ? 0.3 : 0, pitch: 0.34, smile: 0.55 });
      break;
    case "dig": {    // bent over a crate, flipping through the records (f = 0..2: the hand along the stack)
      const f = p.f ?? 0;
      b.hips.rotation.set(0.05, 0, 0.01);
      b["upLeg.L"].rotation.set(-0.12, 0, 0.02); b["upLeg.R"].rotation.set(-0.06, 0, -0.02);
      b["lowLeg.L"].rotation.set(0.14, 0, 0); b["lowLeg.R"].rotation.set(0.08, 0, 0);
      b["foot.L"].rotation.set(0.0, 0, 0); b["foot.R"].rotation.set(0.0, 0, 0);
      b.spine.rotation.set(0.3, 0, 0);
      b.chest.rotation.set(0.2, 0.04 * (f - 1), 0);
      setArm(b, "R", [-0.55 - 0.12 * f, 0, -0.05], [-0.55 - 0.22 * f, 0, 0], [0.45 - 0.25 * f, 0, 0]);
      setArm(b, "L", [-0.62, 0, 0.12], [-0.5, 0, 0], [0.3, 0, 0]);
      head(c, THREE, view, { pitch: 0.42, yaw: 0.06 * (f - 1), smile: 0.1 });
      showProps(c, []);
      return;
    }
    case "talk": {   // phase 10: turned to the visitor who talks to them (front drawing); g = 1: a small gesture
      const g = p.g ?? 0, lively = p.lively;
      stance(b, lively ? -1 : 1, 0);
      if (lively) {
        // B, enthusiastic (phase 11): laughing with a hand on her hip (0), then a friendly wave, the other hand still on the hip (1)
        setArm(b, "R", [0.22, 0, -0.85], [-0.15, 0, 1.45], [0.1, 0, 0.35]);
        if (g) setArm(b, "L", [-0.25, 0, 1.25], [-0.2, 0, 1.5], [0.0, 0, 0.25]);
        else setArm(b, "L", [0.04, 0, 0.12], [-0.3, 0, 0], [-0.1, 0, 0]);
        b.chest.rotation.z += 0.04;
        head(c, THREE, view, { look: 0.95, yaw: g ? 0.08 : -0.06, pitch: -0.08, smile: 1 });
      } else {
        // A, laid-back: weight on one leg, a hand at his pocket (0), then (phase 11) running a hand through his hair with a cheeky grin (1)
        if (g) {
          setArm(b, "R", [-0.35, 0, -2.05], [-0.25, 0, -1.85], [0.2, 0, -0.5]);
          setArm(b, "L", [0.06, 0, 0.06], [-0.55, 0, 0], [-0.2, 0, 0]);
          b.chest.rotation.z -= 0.03;
          head(c, THREE, view, { look: 0.95, yaw: -0.06, pitch: 0.06, smile: 0.9 });
        } else {
          setArm(b, "R", [0.06, 0, -0.04], [-0.55, 0, 0], [-0.2, 0, 0]);
          head(c, THREE, view, { look: 0.95, yaw: 0.04, pitch: 0.02, smile: 0.4 });
        }
      }
      showProps(c, []);
      return;
    }
    case "give": {   // phase 13, the walk-in at the counter: the record held out over the counter to the shopkeeper
      stance(b, 1, 0);
      b.chest.rotation.set(0.04, 0, 0);
      setArm(b, "R", [-1.05, 0.0, 0.1], [-0.45, 0, 0], [0.15, 0.0, 0.0]);
      setArm(b, "L", [0.04, 0, 0.1], [-0.3, 0, 0], [-0.1, 0, 0]);
      head(c, THREE, view, { pitch: 0.05, yaw: 0.0, smile: 0.5 });
      showProps(c, ["sleeve"]);
      return;
    }
    case "pull":
    case "read": {
      stance(b, 1, 0);
      holdUp(b, p.kind === "read" ? 1 : 0);
      head(c, THREE, view, { pitch: 0.2, yaw: 0.0, smile: p.kind === "read" ? 0.15 : 0.35 });
      showProps(c, [p.kind === "read" ? "sleeve-back" : "sleeve"]);
      return;
    }
    default:
      stance(b, 1, 0);
  }
  showProps(c, []);
}
// the record the customers pull out: a sleeve held in the right hand (front: a drawn cover; the "read" drawing shows it turned round, the
// back's text towards the customer and the cover towards the viewer)
function heldSleeve(THREE, colours, back) {
  const map = coverTexture(THREE, (g, s) => {
    g.fillStyle = colours[0]; g.fillRect(0, 0, s, s);
    g.fillStyle = colours[1]; g.beginPath(); g.arc(s * 0.5, s * 0.55, s * 0.28, 0, Math.PI * 2); g.fill();
    g.fillStyle = colours[2]; g.fillRect(s * 0.12, s * 0.1, s * 0.55, s * 0.07);
  });
  const backMap = coverTexture(THREE, (g, s) => {
    g.fillStyle = "#efe6d2"; g.fillRect(0, 0, s, s);
    g.fillStyle = "#3a302c";
    for (let i = 0; i < 9; i++) g.fillRect(s * 0.12, s * (0.14 + i * 0.075), s * (0.35 + ((i * 37) % 30) / 100), s * 0.03);
    g.fillStyle = colours[0]; g.fillRect(s * 0.62, s * 0.72, s * 0.24, s * 0.16);
  });
  const geo = new THREE.BoxGeometry(0.31, 0.31, 0.004);
  // box faces: +x, -x, +y, -y, +z, -z
  const edge = new THREE.MeshLambertMaterial({ color: 0xd8cbb0 });
  const mats = [edge, edge, edge, edge, new THREE.MeshLambertMaterial({ map: back ? backMap : map }), new THREE.MeshLambertMaterial({ map: back ? map : backMap })];
  const mesh = new THREE.Mesh(geo, mats);
  // in the right hand, held up by its lower corner, the face towards +z of the hand
  mesh.position.set(0.1, -0.1, 0.06); mesh.rotation.set(1.15, 0, 0.3);
  mesh.userData.prop = back ? "sleeve-back" : "sleeve";
  mesh.visible = false;
  return mesh;
}
const STAND = (extra = {}) => [
  { pose: { name: "stand0", kind: "stand", breath: 1, w: 1, loop: "stand" }, ...extra },
  { pose: { name: "stand1", kind: "stand", breath: -1, w: 1, loop: "stand" }, ...extra }
];
function customerSheet({ side, ppm = 200, face, colours, lively = false, inflate = null, extraFrames = [] }) {
  const V = [45 * side, 135 * side];
  return {
    // phase 12: the low tier at 0.46 (not half) size: room in the 500 KB budget for the larger heads
    lod: "hi", ppm, ss: 3, side, views: V, lowScale: 0.46,
    illustrate: { face, inflate },
    props: (THREE) => [{ mesh: heldSleeve(THREE, colours, false), bone: "hand.R" }, { mesh: heldSleeve(THREE, colours, true), bone: "hand.R" }],
    frames: [
      ...[0, 1, 2, 3, 4, 5].map((k) => ({ pose: { name: "walk" + k, kind: "walk", ph: (k / 6) * Math.PI * 2, loop: "walk" }, views: V })),
      ...STAND({ views: V, variants: BLINK }),
      { pose: { name: "look", kind: "look" }, views: V, variants: BLINK },
      { pose: { name: "glance", kind: "glance" }, views: V, variants: BLINK },
      { pose: { name: "nod", kind: "nod" }, views: V, face: { lids: 0.4 } },
      ...[0, 1, 2].map((f) => ({ pose: { name: "dig" + f, kind: "dig", f, loop: "dig" }, views: V, face: { lids: 0.5, smile: 0.1 } })),
      { pose: { name: "pull", kind: "pull" }, views: V, variants: BLINK, face: { lids: 0.35, smile: 0.3 } },
      { pose: { name: "read", kind: "read" }, views: V, variants: BLINK, face: { lids: 0.45, smile: 0.1 } },
      // phase 10: talking to the visitor (front view only: the customer turns to face whoever talks to them), with the mouth shapes
      { pose: { name: "talk0", kind: "talk", g: 0, lively, loop: "talk" }, views: [0], variants: TALK_VARIANTS, face: { smile: lively ? 0.9 : 0.4, brow: lively ? 0.45 : 0 } },
      { pose: { name: "talk1", kind: "talk", g: 1, lively, loop: "talk" }, views: [0], variants: TALK_VARIANTS, face: { smile: lively ? 0.9 : 0.75, brow: lively ? 0.6 : 0.3 } },
      ...extraFrames
    ],
    apply(c, pose, view, THREE) { customerPose(c, pose, view, THREE, side); }
  };
}

// The walk-in (phase 13): a passer-by who comes in from the street now and then (people.js + behavior-core.js createWalkIn), browses a
// rack, sometimes buys a record (holds it out over the counter: "give") and leaves. Built like the street walkers (lo level of detail), drawn
// like the customers in three-quarter front / back (mirrored for the other side), fewer drawings (two digging, one holding a record up;
// phase 15: one front talking drawing with mouth shapes, it can be talked to).
// Its sheet loads lazily, once the shop is on screen.
function walkInSheet({ ppm = 150, colours }) {
  const V = [45, 135];
  return {
    // 165 px/m (phase 15: it is talked to up close; the street walkers stay at 150); one drawing for pulling a record out and reading it ("read")
    lod: "lo", ppm, ss: 3, side: 1, views: V, lowScale: 0.38,
    // phase 15: talked to from a metre or two, so its talking drawing also has a whole-figure version at hiPpm (cutout.js swaps it in
    // when the figure fills the view: hiBelow)
    hiPpm: 330, bustY: [-0.02, 1.9],
    illustrate: { face: { eyeUp: 1.3, eyeLow: 1.02, irisScale: 1.3, lashScale: 1.6, browScale: 1.2, mouthWeight: 1.4 } },
    props: (THREE) => [{ mesh: heldSleeve(THREE, colours, false), bone: "hand.R" }, { mesh: heldSleeve(THREE, colours, true), bone: "hand.R" }],
    frames: [
      ...[0, 1, 2, 3, 4, 5].map((k) => ({ pose: { name: "walk" + k, kind: "walk", ph: (k / 6) * Math.PI * 2, loop: "walk" }, views: V })),
      ...STAND({ views: V, variants: BLINK }),
      { pose: { name: "look", kind: "look" }, views: V, variants: BLINK },
      { pose: { name: "dig0", kind: "dig", f: 0, loop: "dig" }, views: V, face: { lids: 0.5, smile: 0.1 } },
      { pose: { name: "dig1", kind: "dig", f: 2, loop: "dig" }, views: V, face: { lids: 0.5, smile: 0.1 } },
      { pose: { name: "read", kind: "read" }, views: V, face: { lids: 0.45, smile: 0.1 } },
      { pose: { name: "give", kind: "give" }, views: V, variants: BLINK, face: { smile: 0.5 } },
      { pose: { name: "nod", kind: "nod" }, views: V, face: { lids: 0.4 } },
      // phase 17: looking over at the visitor who comes close while it browses (people.js: the card turns part of the way, so only the
      // three-quarter front is drawn), with a whole-figure close-up like its talking drawing (it is seen from a metre or so)
      { pose: { name: "glance", kind: "glance" }, views: [45], variants: BLINK, face: { smile: 0.25 }, hi: [45] },
      // phase 15: talkable (a few words to the visitor): one front drawing with the mouth shapes, a hand at the pocket
      { pose: { name: "talk0", kind: "talk", g: 0, loop: "talk" }, views: [0], variants: TALK_VARIANTS, face: { smile: 0.5, brow: 0.2 }, hi: [0] }
    ],
    apply(c, pose, view, THREE) { customerPose(c, pose, view, THREE, 1); }
  };
}

// ------------------------------------------------------------------------------------------------ the shopkeeper's counter life
// phase 13: the paper bag he slips a sale into (kraft paper, a folded top edge; plain, no print)
function bagProp(THREE) {
  const kraft = coverTexture(THREE, (g, s) => {
    g.fillStyle = "#c39a62"; g.fillRect(0, 0, s, s);
    g.fillStyle = "#a9814d"; g.fillRect(0, 0, s, s * 0.12);
    g.strokeStyle = "rgba(90,60,30,0.35)"; g.lineWidth = 2;
    for (const x of [0.08, 0.92]) { g.beginPath(); g.moveTo(s * x, s * 0.12); g.lineTo(s * x, s); g.stroke(); }
  }, 64);
  const mat = new THREE.MeshLambertMaterial({ map: kraft });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 0.07), [mat, mat, new THREE.MeshLambertMaterial({ color: 0x5a4430 }), mat, mat, mat]);
  // held by its top edge in the left hand (the forearm raised ~2 rad: the box turned back upright, hanging under the hand)
  mesh.position.set(0.0, 0.09, -0.15); mesh.rotation.set(2.0, 0, 0);
  mesh.userData.prop = "bag";
  mesh.visible = false;
  return mesh;
}
function discProp(THREE) {
  const label = coverTexture(THREE, (g, s) => {
    g.fillStyle = "#151214"; g.fillRect(0, 0, s, s);
    g.strokeStyle = "#2c2629"; g.lineWidth = 1;
    for (let r = s * 0.2; r < s * 0.5; r += 4) { g.beginPath(); g.arc(s / 2, s / 2, r, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = "#e9b949"; g.beginPath(); g.arc(s / 2, s / 2, s * 0.17, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#151214"; g.beginPath(); g.arc(s / 2, s / 2, s * 0.02, 0, Math.PI * 2); g.fill();
  });
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.004, 40), [new THREE.MeshLambertMaterial({ color: 0x151214 }), new THREE.MeshLambertMaterial({ map: label }), new THREE.MeshLambertMaterial({ map: label })]);
  mesh.position.set(0.0, -0.1, 0.12); mesh.rotation.set(Math.PI / 2, 0, 0);
  mesh.userData.prop = "disc";
  mesh.visible = false;
  return mesh;
}
// phase 18: a prop placed in the character's own space (metres, x = his left, z = forwards), wherever the posed hands are; every prop
// goes back to where it was attached (its hand) before each pose, so the other drawings keep their props as they were
function propHome(o) {
  if (!o.userData.home) o.userData.home = { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() };
  return o.userData.home;
}
function resetProps(c) {
  c.root.traverse((o) => { if (o.userData?.prop) { const h = propHome(o); o.position.copy(h.p); o.quaternion.copy(h.q); o.scale.copy(h.s); } });
}
function handAt(c, side, THREE) {
  c.root.updateMatrixWorld(true);
  return c.root.worldToLocal(c.bones[`hand.${side}`].getWorldPosition(new THREE.Vector3()));
}
// a hand brought to a point (character space) by bending the shoulder (forwards, sideways) and the elbow: a few rounds of coordinate descent
// from the given start (the arm keeps the attitude it starts from, only nudged until the hand is there)
function reachTo(c, side, target, THREE, start) {
  const up = c.bones[`upperArm.${side}`], fore = c.bones[`foreArm.${side}`];
  up.rotation.set(start[0], 0, start[1]); fore.rotation.set(start[2], 0, 0);
  c.root.updateMatrixWorld(true);
  const p = new THREE.Vector3(), goal = c.root.localToWorld(target.clone());
  const err = () => { up.updateMatrixWorld(true); return c.bones[`hand.${side}`].getWorldPosition(p).distanceTo(goal); };
  const knobs = [[up.rotation, "x"], [up.rotation, "z"], [fore.rotation, "x"]];
  let best = err();
  for (let step = 0.2; step > 0.004; step *= 0.6) {
    for (let round = 0; round < 6; round++) {
      let moved = false;
      for (const [r, k] of knobs) for (const d of [step, -step]) {
        r[k] += d;
        if (k === "x" && r === fore.rotation && (r[k] > 0 || r[k] < -2.4)) { r[k] -= d; continue; }
        const e = err();
        if (e < best - 1e-5) { best = e; moved = true; } else r[k] -= d;
      }
      if (!moved) break;
    }
  }
  return best;
}
function placeProp(c, THREE, name, pos, rot) {
  c.root.updateMatrixWorld(true);
  c.root.traverse((o) => {
    if (o.userData?.prop !== name) return;
    propHome(o);
    const m = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1));
    m.premultiply(c.root.matrixWorld);
    o.parent.updateMatrixWorld(true);
    new THREE.Matrix4().copy(o.parent.matrixWorld).invert().multiply(m).decompose(o.position, o.quaternion, o.scale);
  });
}
// counter poses (the counter top is at ~1.02 m, a hand's reach in front of him): sorting a stack of records, wiping a record with a cloth,
// lowering a record onto the turntable; phase 18, short gestures: sliding a record into its sleeve, setting the needle down on the
// counter turntable (it stands a little to his left, ~0.65 m in front of him)
function keeperChores(c, pose, view, THREE) {
  const b = c.bones;
  resetProps(c);
  b.hips.rotation.set(0, 0, 0.01);
  b.spine.rotation.set(0.16, 0, 0);
  b.chest.rotation.set(0.12, 0, 0);
  let props = [];
  const disc = (rx, pos) => c.root.traverse((o) => { if (o.userData?.prop === "disc") { o.rotation.set(rx, 0, 0); o.position.set(...pos); } });
  if (pose.kind === "sort") {          // flipping a stack on the counter: both hands forward-down, the right hand lifting a sleeve
    const f = pose.f, fa = Math.min(1, f);
    b.spine.rotation.set(0.2 - 0.06 * (f === 2 ? 1 : 0), 0, 0); b.chest.rotation.set(0.12 - 0.05 * (f === 2 ? 1 : 0), 0.05 * (fa ? 1 : -1), 0);
    setArm(b, "R", [-0.62 - 0.2 * fa, 0, 0.22], [-0.7 - 0.35 * fa, 0, 0], [0.3 - 0.4 * fa, 0, 0]);
    setArm(b, "L", [-0.6, 0, -0.2], [-0.65, 0, 0], [0.3, 0, 0]);
    // phase 10: the head only slightly lowered (it hid his face under the cap); "sortup" (f = 2) looks up at the shop between two sleeves
    if (f === 2) head(c, THREE, view, { look: Math.abs(view) > 100 ? 0 : 0.7, pitch: -0.02, yaw: 0.0, smile: 0.35 });
    else head(c, THREE, view, { pitch: 0.13, yaw: 0.07 * (f ? 1 : -1), smile: 0.2 });
  } else if (pose.kind === "wipe") {   // a record held up in the left hand, the right hand wiping across it
    const f = pose.f;
    b.spine.rotation.set(0.05, 0, 0); b.chest.rotation.set(0.03, 0, 0);
    setArm(b, "L", [-0.72, 0, -0.22], [-1.25, 0, 0], [0.1, 0, 0]);
    setArm(b, "R", [-0.7, 0, 0.18 + 0.14 * f], [-1.35 - 0.12 * f, 0, 0], [0.0, 0, 0.1 * f]);
    disc(Math.PI / 2 + 1.15, [0.06, -0.1, 0.1]);
    head(c, THREE, view, { pitch: 0.17, yaw: 0.05, smile: 0.3 });
    props = ["disc"];
  } else if (pose.kind === "serve") {  // phase 13: serving a walk-in: takes the record held out over the counter (0), slips it into a bag (1)
    const f = pose.f;
    b.spine.rotation.set(0.1, 0, 0); b.chest.rotation.set(0.05, f ? 0.0 : -0.08, 0);
    if (!f) {
      setArm(b, "R", [-1.25, 0, 0.18], [-0.55, 0, 0], [0.2, 0, 0]);
      setArm(b, "L", [-0.62, 0, -0.18], [-0.62, 0, 0], [0.3, 0, 0]);
      head(c, THREE, view, { look: Math.abs(view) > 100 ? 0 : 0.55, pitch: 0.02, smile: 0.7 });
      props = ["sleeve"];
    } else {
      setArm(b, "L", [-0.85, 0, -0.3], [-1.15, 0, 0], [0.0, 0, 0]);
      setArm(b, "R", [-0.95, 0, 0.32], [-1.2, 0, 0], [0.45, 0, 0]);
      head(c, THREE, view, { pitch: 0.16, yaw: -0.05, smile: 0.55 });
      props = ["bag", "sleeve"];
    }
  } else if (pose.kind === "deck") {   // lowering a record onto the turntable (both hands forward over the counter)
    const f = pose.f;
    b.spine.rotation.set(0.18 + 0.08 * f, 0, 0); b.chest.rotation.set(0.12 + 0.06 * f, -0.06, 0);
    setArm(b, "L", [-0.95 + 0.25 * f, 0, -0.1], [-0.6 + 0.15 * f, 0, 0], [0.0, 0, 0]);
    setArm(b, "R", [-0.92 + 0.25 * f, 0, 0.12], [-0.65 + 0.15 * f, 0, 0], [0.0, 0, 0]);
    disc(Math.PI / 2 + 1.45, [-0.06, -0.08, 0.14]);
    head(c, THREE, view, { pitch: 0.18, yaw: 0.0, smile: 0.3 });
    props = ["disc"];
  } else if (pose.kind === "sleeve") {  // phase 18: the sleeve upright in his right hand, the record slid down into it from the left (0: half in, 1: home)
    const f = pose.f, V = (x, y, z) => new THREE.Vector3(x, y, z);
    b.spine.rotation.set(0.07, 0, 0); b.chest.rotation.set(0.03, 0.04, 0);
    // the sleeve's left edge in the right hand, the record's top edge in the left hand (above the counter top, 1.02 m)
    const sleeve = V(0.06, 1.19, 0.34), disc = V(0.075, 1.19 + (f ? 0.04 : 0.14), 0.328);
    reachTo(c, "R", V(sleeve.x - 0.13, sleeve.y - 0.01, sleeve.z - 0.01), THREE, [-0.5, 0.3, -1.3]);
    reachTo(c, "L", V(disc.x + 0.11, disc.y + 0.05, disc.z - 0.02), THREE, [-0.6, -0.3, -1.4]);
    b["hand.R"].rotation.set(0.1, 0, 0.2); b["hand.L"].rotation.set(0.3, 0, 0.1);
    placeProp(c, THREE, "sleeve", sleeve, [0, 0, 0.05]);
    placeProp(c, THREE, "disc", disc, [Math.PI / 2, 0, 0.05]);
    head(c, THREE, view, { pitch: 0.15 - 0.05 * f, yaw: 0.04, smile: 0.3 + 0.15 * f });
    props = ["sleeve", "disc"];
  } else if (pose.kind === "needle") { // phase 18: leaning over the deck, his left hand on the tone arm (0), then the needle down, the hand lifting off (1)
    const f = pose.f;
    b.spine.rotation.set(0.17 - 0.05 * f, 0, 0); b.chest.rotation.set(0.1 - 0.04 * f, 0.12, 0);
    reachTo(c, "L", new THREE.Vector3(0.36, f ? 1.22 : 1.13, f ? 0.42 : 0.5), THREE, [-1.0, 0.2, -0.4]);
    b["hand.L"].rotation.set(f ? -0.2 : 0.35, 0, 0.15);
    setArm(b, "R", [-0.62, 0, 0.16], [-0.6, 0, 0], [0.3, 0, 0]);
    head(c, THREE, view, f
      ? { look: Math.abs(view) > 100 ? 0 : 0.5, pitch: 0.04, yaw: 0.1, smile: 0.55 }
      : { pitch: 0.14, yaw: 0.2, smile: 0.25 });
  }
  showProps(c, props);
}

export const CAST = {
  shopkeeper: {
    lod: "hi", ppm: 240, ss: 3, hiPpm: 820, side: -1, views: [0, -45, 180],
    // the chat bust: a height band (metres) drawn at hiPpm for the poses seen in the chat (front view only: the chat camera sees him from the front)
    bustY: [1.1, 2.1],
    // phase 12: the curl highlights keep their own paint tone (ends: the lightest few percent of the hair seed a cluster)
    illustrate: { snapMaterials: { hair: { k: 3, merge: 0.06, ends: true } }, face: { blush: 0.2, blushColor: [0.86, 0.34, 0.3], lashScale: 2.2, flick: 0.0014, crease: 0, browScale: 1.15, eyeUp: 1.3, eyeLow: 1.05, irisScale: 1.3, irisAspect: 1.22, mouthLine: [0.1, 0.04, 0.04], mouthWeight: 1.9, lipTick: [0.62, 0.38, 0.3], iris: [0.1, 0.055, 0.04], irisLo: [0.32, 0.18, 0.1],
      // phase 10: talking shapes that read under the beard: taller and wider, teeth showing, a lighter inside, a warm lip rim
      mouthOpen: 2.0, mouthOpenW: 1.35, mouthW: 0.95, teethAll: true, mouthIn: [0.52, 0.2, 0.18], tongue: [0.88, 0.5, 0.46], lipRim: [0.5, 0.29, 0.22], lipRimAlpha: 0.85, lipRimW: 0.0024 } },
    props: (THREE) => [{ mesh: discProp(THREE), bone: "hand.L" }, { mesh: bagProp(THREE), bone: "hand.L" }, { mesh: heldSleeve(THREE, ["#2f6f5e", "#f1d9a8", "#1f1a24"], false), bone: "hand.R" }],
    frames: [
      { pose: { name: "idle0", kind: "idle", t: T_BREATH[0], sway: -1, loop: "idle" }, views: [0, -45, 180], face: { smile: 0.5 }, variants: TALK_VARIANTS, hi: [0] },
      { pose: { name: "idle1", kind: "idle", t: T_BREATH[1], sway: 0, loop: "idle" }, views: [0, -45], face: { smile: 0.5 }, variants: BLINK },
      { pose: { name: "idle2", kind: "idle", t: T_BREATH[2], sway: 1, loop: "idle" }, views: [0, -45], face: { smile: 0.5 }, variants: BLINK },
      { pose: { name: "wave0", kind: "wave", t: 0.3, w: -1, loop: "wave" }, views: [0, -45], face: { smile: 1, brow: 0.6 }, variants: BLINK, hi: [0] },
      { pose: { name: "wave1", kind: "wave", t: 0.3, w: 1, loop: "wave" }, views: [0, -45], face: { smile: 1, brow: 0.6 }, variants: BLINK, hi: [0] },
      { pose: { name: "talk0", kind: "talk", t: 0.45, loop: "talk" }, views: [0, -45], face: { smile: 0.3 }, variants: TALK_VARIANTS, hi: [0] },
      { pose: { name: "talk1", kind: "talk", t: 1.7, loop: "talk" }, views: [0, -45], face: { smile: 0.3, brow: 0.4 }, variants: TALK_VARIANTS, hi: [0] },
      // the counter life (seen from the shop: front and three-quarter). Phase 22: `late`: the chores, the serving and the gestures are in a
      // second atlas loaded once the visitor is in the shop (the first visit's budget); until then he idles (people.js: c.has(pose))
      ...[0, 1].map((f) => ({ late: true, pose: { name: "sort" + f, kind: "sort", f, t: 0.6, loop: "sort" }, views: [0, -45], face: { lids: 0.5, smile: 0.2 } })),
      { late: true, pose: { name: "sortup", kind: "sort", f: 2, t: 0.6 }, views: [0, -45], face: { smile: 0.35 }, variants: BLINK },
      ...[0, 1].map((f) => ({ late: true, pose: { name: "wipe" + f, kind: "wipe", f, t: 0.6, loop: "wipe" }, views: [0, -45], face: { lids: 0.45, smile: 0.25 } })),
      ...[0, 1].map((f) => ({ late: true, pose: { name: "deck" + f, kind: "deck", f, t: 0.6, loop: "deck" }, views: [0, -45], face: { lids: 0.5, smile: 0.3 } })),
      // phase 13: serving a walk-in at the counter (takes the record, slips it into a paper bag)
      { late: true, pose: { name: "serve0", kind: "serve", f: 0, t: 0.6, loop: "serve" }, views: [0, -45], variants: BLINK, face: { smile: 0.7 } },
      { late: true, pose: { name: "serve1", kind: "serve", f: 1, t: 0.6, loop: "serve" }, views: [0, -45], face: { lids: 0.45, smile: 0.5 } },
      // phase 18: short gestures between the chores (people.js + behavior-core.js createKeeperLife), each one handing back to the idle
      // drawings (talking can start from any of them), and a small nod for the visitor who pulls a record out within his view
      ...[0, 1].map((f) => ({ late: true, pose: { name: "sleeve" + f, kind: "sleeve", f, t: 0.6 }, views: [0, -45], face: { lids: 0.45, smile: 0.3 } })),
      ...[0, 1].map((f) => ({ late: true, pose: { name: "needle" + f, kind: "needle", f, t: 0.6 }, views: [0, -45], face: f ? { smile: 0.5 } : { lids: 0.5, smile: 0.25 } })),
      { late: true, pose: { name: "nod", kind: "nod", t: T_BREATH[1] }, views: [0, -45], face: { lids: 0.35, smile: 0.7 } }
    ],
    apply(c, pose, view, THREE) {
      applyShopkeeperPose(c, pose.t, { greeting: pose.kind === "wave" ? 1 : 0, talking: pose.kind === "talk" ? 1 : 0 });
      if (["sort", "wipe", "deck", "serve", "sleeve", "needle"].includes(pose.kind)) { keeperChores(c, pose, view, THREE); return; }
      resetProps(c);
      showProps(c, []);
      if (pose.sway) {
        // phase 11: a light, graceful weight shift through the idle loop (the hips swing over one leg, the shoulders answer)
        const b = c.bones, w = pose.sway;
        b.hips.rotation.z += 0.05 * w; b.hips.rotation.y += 0.04 * w;
        b["upLeg.L"].rotation.z -= 0.045 * w; b["upLeg.R"].rotation.z -= 0.045 * w;
        b[w > 0 ? "lowLeg.R" : "lowLeg.L"].rotation.x += 0.1; b[w > 0 ? "upLeg.R" : "upLeg.L"].rotation.x -= 0.05;
        b.spine.rotation.z -= 0.035 * w; b.chest.rotation.z -= 0.02 * w;
      }
      if (pose.kind === "wave") {
        // a drawn "hello": the hand up by the head, waving from the elbow (the 3D wave holds the arm out level, which reads stiff on paper)
        const b = c.bones;
        b["upperArm.L"].rotation.set(-0.25, 0, 1.25);
        b["foreArm.L"].rotation.set(-0.2, 0, 1.45 + 0.22 * pose.w);
        b["hand.L"].rotation.set(0.0, 0, 0.25 * pose.w);
      }
      if (pose.kind === "nod") {
        // phase 18: a small nod to the visitor (the head dips, the eyes stay on them)
        lookAtView(c, view, THREE, { look: 0.55, smile: 0.7 });
        c.root.updateMatrixWorld(true);
        for (let i = 0; i < 3; i++) c.animateFace(10, 0, { lookAt: null, look: 0, restPitch: 0.3, restYaw: 0.0, smile: 0.7, headPitchLimit: 0.45 });
        return;
      }
      lookAtView(c, view, THREE, { look: Math.abs(view) > 100 ? 0 : 0.65, smile: pose.kind === "wave" ? 1 : 0.25 });
    }
  },
  // the customers (phase 9c): they move round the shop (people.js + behavior-core.js), so they are drawn in three-quarter front and
  // three-quarter back (mirrored for the other side, Paper Mario style): walking, standing, looking up at the shelves, glancing round,
  // nodding, digging through a crate, pulling a record out and reading its back
  "visitor-a": customerSheet({
    side: 1,
    face: { eyeUp: 1.32, eyeLow: 1.02, irisScale: 1.32, irisAspect: 1.24, lashScale: 2.0, browScale: 1.2, mouthOpen: 1.6, mouthOpenW: 1.25, mouthW: 0.9, teethAll: true, mouthWeight: 1.5 },
    colours: ["#e0552f", "#f6e7c8", "#2a1f2e"]
  }),
  "visitor-b": customerSheet({
    side: -1,
    face: { eyeUp: 1.32, eyeLow: 1.02, irisScale: 1.32, irisAspect: 1.24, lashScale: 2.2, crease: 0.35, browScale: 1.0, mouthLine: [0.45, 0.16, 0.14], mouthOpen: 1.65, mouthOpenW: 1.3, mouthW: 0.9, teethAll: true, mouthWeight: 1.5 },
    colours: ["#3d6fb0", "#f2c94c", "#f6efe0"],
    lively: true,
    // phase 10: her high-waisted jeans (and belt) win over the cropped blazer where they meet: a clean waistline in the back views
    inflate: { jeans: 0.012, belt: 0.016, buckle: 0.016 }
  }),
  "walker-a": walkerSheet("walker-a"),
  "walker-b": walkerSheet("walker-b"),
  "walker-c": walkerSheet("walker-c"),
  "walkin-a": walkInSheet({ ppm: 165, colours: ["#e9c46a", "#264653", "#f4efe6"] })
};
