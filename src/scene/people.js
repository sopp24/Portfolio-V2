// The people of the shop: a rigged, sculpted shopkeeper (interactive AI host) and two customers.
// Characters are baked offline (scripts/characters) and loaded here; if the files cannot be loaded the
// procedural fallback in people-legacy.js is used so the shop is never empty.
import * as THREE from "three";
import { SHOPKEEPER_POS, ROOM, WALL_UNIT, WALL_RUNS, CD_RACK } from "./layout.js";
import { loadCharacter } from "./character.js";
import * as legacy from "./people-legacy.js";

const BASE = new URL("../../assets/characters/", import.meta.url).href;
// Level of detail: only the shopkeeper (the hero, framed close up in the chat) gets the hi mesh, and only on the high tier. The decorative
// customers always use lo: they are never seen closer than shop distance, and characters are the biggest triangle cost of a frame
// (drawn again in the shadow and AO passes). The quality id is passed through so the low tier also gets the cheapest shaders.
const lodFor = (quality, hero) => (hero && quality.id === "high" ? "hi" : "lo");
const ease = (t) => t * t * (3 - 2 * t);

async function load(id, quality, { hero = false } = {}) {
  const lod = lodFor(quality, hero);
  // the outline (one extra draw) is on for every character, except the decorative customers on the low tier
  const options = { base: BASE, quality: quality.id, outline: hero || quality.id !== "low" };
  try { return await loadCharacter(id, { lod, ...options }); }
  catch (error) {
    if (lod === "hi") { try { return await loadCharacter(id, { lod: "lo", ...options }); } catch { /* fall through */ } }
    console.warn(`Character "${id}" could not be loaded; using the procedural fallback.`, error);
    return null;
  }
}

// Placement anchors, names "shopkeeper", "customer-a", "customer-b": the baked shop's anchors (ctx.baked.anchor(name), from
// assets/shop/shop.json / shop.glb), else ctx.anchors[name] ([x, y, z]) or a scene object named "anchor:<name>"; otherwise the layout.js
// positions are used. Returns a Vector3 or null.
function anchorOf(ctx, name) {
  const baked = ctx.baked?.anchor?.(name);
  if (baked && baked.isVector3) return baked.clone();
  const a = ctx.anchors?.[name];
  if (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)) return new THREE.Vector3(a[0], a[1], a[2]);
  if (a && a.isVector3) return a.clone();
  const o = ctx.scene?.getObjectByName?.("anchor:" + name);
  if (o) { o.updateWorldMatrix(true, false); return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); }
  return null;
}

function addPickProxies(character, { headRadius = 0.17, headY = 0.1 } = {}) {
  const mat = new THREE.MeshBasicMaterial({ visible: false });
  const head = new THREE.Mesh(new THREE.SphereGeometry(headRadius, 12, 10), mat);
  head.position.set(0, headY, 0.01);
  character.bones.head.add(head);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.42, 4, 10), mat);
  torso.position.set(0, 0.0, 0);
  character.bones.chest.add(torso);
  const arms = [];
  for (const side of ["L", "R"]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.4, 4, 8), mat);
    arm.position.set(0, -0.15, 0);
    character.bones[`upperArm.${side}`].add(arm);
    arms.push(arm);
  }
}

// ---------------------------------------------------------------------------------------------
// shopkeeper
// ---------------------------------------------------------------------------------------------
// The character hangs from an invisible anchor lifted by FOCUS_LIFT (the pick root; its marker height is relative to it).
// world.focus('shopkeeper') aims at anchor + focusY with a telephoto focusFov: the chat hero zoom frames the face.
// Eye height of the baked boss is about 1.676 m (head centre 1.665), so focusY = 1.67 - FOCUS_LIFT.
const BOSS_SCALE = 1.0;
const FOCUS_LIFT = 0.17;
const EYE_Y = 1.67;

export async function buildShopkeeper(ctx) {
  const c = await load("shopkeeper", ctx.quality, { hero: true });
  if (!c) { const rig = legacy.buildShopkeeper(ctx); rig.legacy = true; return rig; }
  const anchor = new THREE.Group();
  anchor.name = "shopkeeper-anchor";
  const at = anchorOf(ctx, "shopkeeper") || SHOPKEEPER_POS;
  anchor.position.set(at.x, at.y + FOCUS_LIFT, at.z);
  c.root.position.set(0, -FOCUS_LIFT, 0);
  c.root.rotation.y = -0.2;
  c.root.scale.setScalar(BOSS_SCALE);
  anchor.add(c.root);
  anchor.userData.pick = { kind: "shopkeeper", id: "shopkeeper" };
  anchor.userData.markerHeight = 1.9 - FOCUS_LIFT;
  anchor.userData.focusFov = 7.5;
  anchor.userData.focusY = EYE_Y * BOSS_SCALE - FOCUS_LIFT;
  addPickProxies(c, { headRadius: 0.2, headY: 0.1 });
  ctx.scene.add(anchor);
  ctx.pickRoots.push(anchor);
  return { char: c, root: anchor, greeting: 0, talking: 0 };
}

// The shopkeeper's body pose (bones only; the face is animated by Character.animateFace): counter pose, breathing, greeting wave (greeting
// 0..1, eased), gesturing while talking (talking 0..1), a little bounce to the music (beat 0..1). Exported for tests/visual/character.html.
export function applyShopkeeperPose(c, elapsed, { greeting = 0, talking = 0, beat = 0 } = {}) {
  const b = c.bones, g = greeting, t = talking;
  const breathe = Math.sin(elapsed * 1.5);
  b.hips.rotation.set(0, 0, Math.sin(elapsed * 0.35) * 0.015);
  b.spine.rotation.set(0.06 + breathe * 0.008, 0, 0);
  b.chest.rotation.set(0.03 + breathe * 0.012 + Math.sin(elapsed * 4.2) * 0.006 * beat, Math.sin(elapsed * 0.3) * 0.02, 0);
  // character's left arm = +x side (screen right): rests on the counter, or waves
  b["upperArm.L"].rotation.set(-0.8 * (1 - g) - 0.15 * g, 0, -0.1 + g * 1.55 + Math.sin(elapsed * 0.8) * 0.01);
  b["foreArm.L"].rotation.set(-0.42 * (1 - g) - 0.55 * g + Math.sin(elapsed * 2.3) * 0.12 * t, 0, 0);
  b["hand.L"].rotation.set(0.1, 0, Math.sin(elapsed * 10) * 0.4 * g);
  // right arm: holding a sleeve near the register, gesturing while talking
  b["upperArm.R"].rotation.set(-0.72 - Math.sin(elapsed * 3.1) * 0.06 * t, 0, 0.1);
  b["foreArm.R"].rotation.set(-0.62 - 0.18 * t * (0.5 + 0.5 * Math.sin(elapsed * 2.6)), 0, 0);
  b["hand.R"].rotation.set(0.15, 0, 0);
}

export function updateShopkeeper(rig, dt, elapsed, opts) {
  if (!rig) return;
  if (rig.legacy) return legacy.updateShopkeeper(rig, dt, elapsed, opts);
  const { cameraPosition, greeting = false, talking = false, beat = 0 } = opts;
  const c = rig.char, b = c.bones;
  rig.greeting += ((greeting ? 1 : 0) - rig.greeting) * (1 - Math.exp(-5 * dt));
  rig.talking += ((talking ? 1 : 0) - rig.talking) * (1 - Math.exp(-6 * dt));
  applyShopkeeperPose(c, elapsed, { greeting: ease(rig.greeting), talking: rig.talking, beat });
  c.animateFace(dt, elapsed, { lookAt: cameraPosition, look: 0.5 + 0.45 * Math.max(rig.talking, ease(rig.greeting)), talk: rig.talking, smile: 0.25 + 0.75 * ease(rig.greeting), headYawLimit: 0.8 });
  b.head.rotation.x += Math.sin(elapsed * 4.2) * 0.02 * beat; // nodding to the music
}

// ---------------------------------------------------------------------------------------------
// customers
// ---------------------------------------------------------------------------------------------
export async function buildCustomers(ctx) {
  const [a, b] = await Promise.all([load("visitor-a", ctx.quality), load("visitor-b", ctx.quality)]);
  if (!a || !b) { const list = legacy.buildCustomers(ctx); list.legacy = true; return list; }
  // A browses the left wall run (crates at hip height, like the v2 floor bins his pose was made for), side-on to the visitor;
  // B reaches up to the CD rack on the right wall, in front of the counter but clear of the line from the visitor to the boss.
  const leftFace = ROOM.x0 + WALL_UNIT.depth + .012;
  const atA = anchorOf(ctx, "customer-a"), atB = anchorOf(ctx, "customer-b");
  if (atA) a.root.position.copy(atA); else a.root.position.set(leftFace + .33, 0, Math.min(WALL_RUNS.left.z1 - .5, -1.25));
  a.root.rotation.y = -Math.PI / 2 + 0.1;
  a.root.scale.setScalar(0.99);
  if (atB) b.root.position.copy(atB); else b.root.position.set(ROOM.x1 - CD_RACK.depth - .4, 0, (CD_RACK.z0 + CD_RACK.z1) / 2 + .02);
  b.root.rotation.y = Math.PI / 2 - 0.1;
  b.root.scale.setScalar(0.95);
  // the record the first customer is flipping through
  const cell = ctx.assets.decor.cells[3];
  const geo = new THREE.BoxGeometry(0.31, 0.31, 0.004);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, cell.u0 + uv.getX(i) * (cell.u1 - cell.u0), cell.v0 + uv.getY(i) * (cell.v1 - cell.v0));
  const sleeve = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: ctx.assets.decor.texture, roughness: 0.6 }));
  sleeve.position.set(0.0, -0.11, 0.045);
  sleeve.rotation.set(0.15, 0, 0);
  sleeve.castShadow = true;
  a.bones["hand.R"].add(sleeve);
  ctx.scene.add(a.root, b.root);
  const list = [{ char: a, kind: "browser" }, { char: b, kind: "cd" }];
  return list;
}

export function updateCustomers(customers, dt, elapsed) {
  if (!customers) return;
  if (customers.legacy) return legacy.updateCustomers(customers, dt, elapsed);
  const [A, B] = customers;
  if (A) applyCustomerPose(A.char, "browser", dt, elapsed);
  if (B) applyCustomerPose(B.char, "cd", dt, elapsed);
}

// The customers' poses (bones + face): "browser" = customer A flipping through a crate, "cd" = customer B reaching to the CD shelf.
// Exported for tests/visual/character.html.
export function applyCustomerPose(c, kind, dt, elapsed) {
  const b = c.bones;
  if (kind === "browser") {
    const flip = Math.sin(elapsed * 1.1);
    b.hips.rotation.set(0, 0, Math.sin(elapsed * 0.4) * 0.01);
    // Looking down into the bin: most of the bend is in the back. A strong head-bone pitch would part the lips (the jaw follows the head
    // fully, the upper lip is partly weighted to the neck), so the head itself only tilts a little.
    b.spine.rotation.set(0.27 + Math.sin(elapsed * 1.1) * 0.015, 0, 0);
    b.chest.rotation.set(0.17 + Math.sin(elapsed * 1.5) * 0.008, 0, 0);
    b["upperArm.R"].rotation.set(-0.62 - flip * 0.1, 0, 0.08);
    b["foreArm.R"].rotation.set(-0.8 - flip * 0.14, 0, 0);
    b["hand.R"].rotation.set(0.35 + flip * 0.1, 0, 0);
    b["upperArm.L"].rotation.set(-0.58 + flip * 0.08, 0, -0.1);
    b["foreArm.L"].rotation.set(-0.75, 0, 0);
    c.animateFace(dt, elapsed, { lookAt: null, look: 0, restPitch: 0.2 + Math.sin(elapsed * 0.7) * 0.04, restYaw: Math.sin(elapsed * 0.3) * 0.22 });
    return;
  }
  b.hips.rotation.set(0, 0, Math.sin(elapsed * 0.35) * 0.012);
  b.spine.rotation.set(0.04, 0, 0);
  b.chest.rotation.set(0.02 + Math.sin(elapsed * 1.4 + 1) * 0.008, 0, 0);
  b["upperArm.R"].rotation.set(-1.25 + Math.sin(elapsed * 0.5) * 0.05, 0, 0.12);
  b["foreArm.R"].rotation.set(-0.55, 0, 0);
  b["hand.R"].rotation.set(0.2, 0, 0);
  b["upperArm.L"].rotation.set(-0.08, 0, -0.12);
  b["foreArm.L"].rotation.set(-0.35, 0, 0);
  c.animateFace(dt, elapsed, { lookAt: null, look: 0, restPitch: -0.03 + Math.sin(elapsed * 0.4) * 0.03, restYaw: 0.1 + Math.sin(elapsed * 0.25) * 0.12 });
}
