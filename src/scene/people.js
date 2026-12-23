// The people of the shop: the shopkeeper (interactive AI host), two customers (the regulars) and, now and then, a walk-in from the street
// (phase 13).
// Phase 9b: by default they are DRAWN paper cutouts (cutout.js: sheets of drawings baked by scripts/sprites from the rigged 3D characters,
// Paper Mario style: billboards that flip between front / three-quarter / side / back drawings). The rigged 3D characters (scripts/characters,
// character.js) are kept behind `?chars=3d`; if neither can be loaded the procedural fallback in people-legacy.js keeps the shop alive.
import * as THREE from "three";
import { SHOPKEEPER_POS, ROOM, WALL_UNIT, WALL_RUNS, CD_RACK, CAMERA, FOOTPRINTS, FRONT } from "./layout.js";
// phase 10 (load diet): the rigged 3D characters and the procedural fallback are loaded only when used (`?chars=3d`, or no drawings)
const loadCharacter = async (...args) => (await import("./character.js")).loadCharacter(...args);
import { loadSheet, createCutout, setCutoutCamera, setCutoutTier, createContactShadow } from "./cutout.js";
import {
  createRng, buildNavGraph, spotsFromColliders, createSpotBook, createShopper, keeperNext, insideBox, yawOf, turnToward,
  createWalkIn, createMeeting, createNotice, createGroove, WALKIN, breathOf, glanceTurn, createKeeperLife, greetGate, keeperLateDue
} from "./behavior-core.js";
import { buildTalkLines, createTalkBook, createWalkInTalkBook, resolveLine, lineTimes, walkedAway, TALK } from "./talk-core.js";
import { createBubble } from "./bubble.js";
import { labelOf } from "./layout.js";
import { translate } from "../core/i18n.js";
import { spatial } from "../audio/footsteps.js";
import { emitSound } from "../audio/sound-bus.js";
import { PROJECTS, CATEGORIES } from "../data/projects.js";
import { APPLICATIONS } from "../data/applications.js";
let legacy = null;
const loadLegacy = async () => (legacy ??= await import("./people-legacy.js"));

/** true when the page asks for the rigged 3D characters (`?chars=3d`) instead of the drawn cutouts. */
export const CHARS_3D = (() => { try { return new URLSearchParams(globalThis.location?.search || "").get("chars") === "3d"; } catch { return false; } })();

const BASE = new URL("../../assets/characters/", import.meta.url).href;
// Level of detail: only the shopkeeper (the hero, framed close up in the chat) gets the hi mesh, and only on the high tier. The decorative
// customers always use lo: they are never seen closer than shop distance, and characters are the biggest triangle cost of a frame
// (drawn again in the shadow and AO passes). The quality id is passed through so the low tier also gets the cheapest shaders.
const lodFor = (quality, hero) => (hero && quality.id === "high" ? "hi" : "lo");
const ease = (t) => t * t * (3 - 2 * t);
const smooth = THREE.MathUtils.smoothstep;
// 0 outside [a, b], 1 inside, eased over `fade` seconds at both ends
const span = (t, a, b, fade) => smooth(t, a, a + fade) * (1 - smooth(t, b - fade, b));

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
// the drawn cast (phase 9b)
// ---------------------------------------------------------------------------------------------
// the shop's light on the paper: a gentle warm multiply (the drawings keep their colours), warmer on the side the low sun comes from
const SHOP_TINT = [1.0, 0.975, 0.94], SHOP_WARM = [0.07, 0.04, 0.0];
async function loadCutout(id, ctx, opts = {}) {
  if (ctx.camera) setCutoutCamera(ctx.camera);
  setCutoutTier(ctx.quality?.id);
  try {
    const sheet = await loadSheet(id, { low: ctx.quality?.id === "low" });
    return createCutout(sheet, { tint: SHOP_TINT, warm: SHOP_WARM, secondary: !ctx.reducedMotion, ...opts });
  } catch (error) {
    console.warn(`Drawn character "${id}" could not be loaded; trying the 3D one.`, error);
    return null;
  }
}
// blinking and talking for a cutout (the drawn patches): a blink every 2.5-6 s (sometimes a double blink), a new mouth shape every
// ~0.1 s while talking, with short pauses between phrases
const MOUTHS = ["a", "e", "o", "i", "a", null, "u", "e", "a", "o", null, "i", "e", "a", "u", "o"];
function driveFace(f, dt, elapsed, talking) {
  f.nextBlink = (f.nextBlink ?? 1 + Math.random() * 3) - dt;
  if (f.nextBlink <= 0) { f.blinkT = 0.13; f.nextBlink = Math.random() < 0.15 ? 0.3 : 2.5 + Math.random() * 3.5; }
  f.blinkT = Math.max(0, (f.blinkT || 0) - dt);
  let mouth = null;
  if (talking) {
    f.mouthT = (f.mouthT || 0) - dt;
    if (f.mouthT <= 0) { f.mouthK = ((f.mouthK || 0) + 1 + (Math.random() < 0.25 ? 1 : 0)) % MOUTHS.length; f.mouthT = 0.08 + Math.random() * 0.09; }
    const pause = 0.55 + 0.45 * Math.sin(elapsed * 1.7 + 0.6) * Math.sin(elapsed * 0.9);
    mouth = pause > 0.12 ? MOUTHS[f.mouthK] : null;
  }
  const out = f.out || (f.out = { blink: 0, mouth: null });   // reused: no allocation per frame
  out.blink = f.blinkT > 0 ? 1 : 0; out.mouth = mouth;
  return out;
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
  if (!CHARS_3D) {
    const cut = await loadCutout("shopkeeper", ctx, { name: "shopkeeper", pull: 0.06, defaultPose: "idle0" });
    if (cut) return buildDrawnShopkeeper(ctx, cut);
  }
  const c = await load("shopkeeper", ctx.quality, { hero: true });
  if (!c) { await loadLegacy(); const rig = legacy.buildShopkeeper(ctx); rig.legacy = true; return rig; }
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

// The drawn shopkeeper: the card stands where the 3D one stood (same anchor, same facing, same pick / focus contract). The chat zoom frames
// head and shoulders (the hi-res drawn bust takes over when the camera is that close).
const DRAWN_FOCUS_FOV = 8, DRAWN_FOCUS_Y = 1.6;
function buildDrawnShopkeeper(ctx, cut) {
  const anchor = new THREE.Group();
  anchor.name = "shopkeeper-anchor";
  const at = anchorOf(ctx, "shopkeeper") || SHOPKEEPER_POS;
  anchor.position.set(at.x, at.y + FOCUS_LIFT, at.z);
  cut.root.position.set(0, -FOCUS_LIFT, 0);
  cut.root.rotation.y = -0.2;
  anchor.add(cut.root);
  anchor.userData.pick = { kind: "shopkeeper", id: "shopkeeper" };
  anchor.userData.markerHeight = 1.9 - FOCUS_LIFT;
  anchor.userData.focusFov = DRAWN_FOCUS_FOV;
  anchor.userData.focusY = DRAWN_FOCUS_Y - FOCUS_LIFT;
  // pick proxies (invisible): the head and the body
  const mat = new THREE.MeshBasicMaterial({ visible: false });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), mat);
  head.position.set(0, EYE_Y - 0.02 - FOCUS_LIFT, 0);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 10), mat);
  torso.position.set(0, 1.25 - FOCUS_LIFT, 0);
  anchor.add(head, torso);
  ctx.scene.add(anchor);
  ctx.pickRoots.push(anchor);
  cut.play("idle", 1.4, { pingPong: true });
  listenForRecords();
  const rig = { cutout: cut, root: anchor, greeting: 0, talking: 0, face: {}, camera: ctx.camera || null, reduced: !!ctx.reducedMotion };
  anchor.userData.keeper = rig;     // debugging / tests/visual: his life (rig.life, behavior-core.js createKeeperLife)
  return rig;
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
  // (opts is the frame's own object, world.js: the gated flag replaces the raw one)
  opts.greeting = greetGate(rig.greetHeld ??= { t: 0 }, !!opts.greeting, dt);
  if (rig.legacy) return legacy.updateShopkeeper(rig, dt, elapsed, opts);
  if (rig.cutout) return updateDrawnShopkeeper(rig, dt, elapsed, opts);
  const { cameraPosition, greeting = false, talking = false, beat = 0 } = opts;
  const c = rig.char, b = c.bones;
  rig.greeting += ((greeting ? 1 : 0) - rig.greeting) * (1 - Math.exp(-5 * dt));
  rig.talking += ((talking ? 1 : 0) - rig.talking) * (1 - Math.exp(-6 * dt));
  applyShopkeeperPose(c, elapsed, { greeting: ease(rig.greeting), talking: rig.talking, beat });
  c.animateFace(dt, elapsed, { lookAt: cameraPosition, look: 0.5 + 0.45 * Math.max(rig.talking, ease(rig.greeting)), talk: rig.talking, smile: 0.25 + 0.75 * ease(rig.greeting), headYawLimit: 0.8 });
  b.head.rotation.x += Math.sin(elapsed * 4.2) * 0.02 * beat; // nodding to the music
}

// The drawn shopkeeper's life behind the counter (phase 9c): between idle spells (looking round the shop: the idle drawings look at the
// viewer) he sorts a stack of records, wipes a record, puts one on the turntable (behavior-core.js keeperNext: seeded, never twice the same
// chore). He stops and looks up when the visitor comes near or zooms in on him (the chat), waves when greeted, talks when the AI answers.
// Phase 18: short gestures between the chores (a record slid into its sleeve, the needle set down), dropped on the spot when he is talked
// to; a look over (and now and then a nod) when the visitor pulls a record out within his view (behavior-core.js createKeeperLife).
const KEEPER_ATTEND = { distance: 3.4, viewHeight: 3.2 };
// Phase 12: the cast's small sounds when the visitor is near (a record flipped while digging or sorting, a sleeve pulled out), quiet,
// panned by distance and side (footsteps.js spatial), throttled: one every `gap` seconds at most for the whole cast.
const AMBIENT = { digEvery: [1.3, 3.0], near: 1.2, far: 6.5, min: 0.06, gap: 0.35, gain: 0.85 };
const ambientState = { last: -Infinity };
const ambListener = { x: 0, z: 0, rx: 1, rz: 0 };
function ambientSound(camera, camPos, x, z, name, elapsed) {
  if (!camera || !camPos || elapsed - ambientState.last < AMBIENT.gap) return;
  const m = camera.matrixWorld.elements;
  ambListener.x = camPos.x; ambListener.z = camPos.z; ambListener.rx = m[0]; ambListener.rz = m[2];
  const sp = spatial(ambListener, { x, z }, AMBIENT);
  if (sp.gain < AMBIENT.min) return;
  ambientState.last = elapsed;
  emitSound(name, { gain: sp.gain * AMBIENT.gain, pan: sp.pan, rate: 0.94 + Math.random() * 0.12, ambient: true });
}
// Phase 13: the shop's events heard from where they happen (a door, the register): spatial like the ambient sounds, but never throttled
// (they are rare) and heard from further away (the whole shop)
function placeSound(camera, camPos, x, z, name, { near = 1.5, far = 11, gain = 1 } = {}) {
  if (!camera || !camPos) return;
  const m = camera.matrixWorld.elements;
  ambListener.x = camPos.x; ambListener.z = camPos.z; ambListener.rx = m[0]; ambListener.rz = m[2];
  const sp = spatial(ambListener, { x, z }, { near, far });
  if (sp.gain < 0.03) return;
  emitSound(name, { gain: sp.gain * gain, pan: sp.pan, rate: 0.96 + Math.random() * 0.08, ambient: true });
}
// What the shopkeeper and the customers share (phase 13): the music (the customers nod along), the walk-in waiting at the counter (the
// shopkeeper serves it). Set by the updates (the shopkeeper's runs first, world.js), read by the other one.
const SHOP_LIFE = { beat: 0, walkIn: null, keeper: null, record: { kind: null, x: 0, z: 0 } };
// Phase 18: the visitor's records (interaction.js sends the window event "sidea:record" { action: "pull" | "back", x, z } when a record
// leaves its bin and when it is home again): the shopkeeper looks over. One listener for the page; the latest event waits for his update.
let recordListening = false;
function listenForRecords() {
  if (recordListening || typeof globalThis.addEventListener !== "function") return;
  recordListening = true;
  globalThis.addEventListener("sidea:record", (e) => {
    const d = e?.detail;
    if (!d || (d.action !== "pull" && d.action !== "back") || !Number.isFinite(d.x) || !Number.isFinite(d.z)) return;
    SHOP_LIFE.record.kind = d.action; SHOP_LIFE.record.x = d.x; SHOP_LIFE.record.z = d.z;
  });
}
// what he notices: a bin within ~80 degrees of where he faces, and the visitor inside the shop
const KEEPER_VIEW = Math.cos((80 * Math.PI) / 180);
const SERVE = { look: 0.5, take: 2.1, bag: 4.3, bye: 1.3, turn: 3.0 };
const SORT_LOOK = { every: 3.4, hold: 1.1 };
function updateDrawnShopkeeper(rig, dt, elapsed, { greeting = false, talking = false, beat = 0, cameraPosition = null } = {}) {
  const c = rig.cutout;
  dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
  SHOP_LIFE.beat = beat; SHOP_LIFE.keeper = rig;
  rig.greeting += ((greeting ? 1 : 0) - rig.greeting) * (1 - Math.exp(-8 * dt));
  rig.talking += ((talking ? 1 : 0) - rig.talking) * (1 - Math.exp(-8 * dt));
  // phase 18: the chores, the short gestures and the reactions (behavior-core.js createKeeperLife)
  const life = rig.life || (rig.life = createKeeperLife({ rng: createRng(5) }));
  rig.root.getWorldPosition(keeperTmp);
  // phase 22: his chores and gestures are drawn in a second atlas (cutout.js loadLate), fetched once the visitor has spent a few seconds in
  // the shop (not during the intro: the first visit's budget). Until then they do not exist (c.has): he looks round the shop instead
  // (phase 23: counted in wall-clock seconds, each frame's share capped at 0.5 s for a hidden tab: the frame step is clamped to 0.1 s, so
  // at a few frames per second, the weak devices and the software renderers, "6 s" of frame time took half a minute or more and the
  // sheet came very late)
  if (!rig.lateAsked) {
    const inside = !!cameraPosition && cameraPosition.x > ROOM.x0 && cameraPosition.x < ROOM.x1 && cameraPosition.z > ROOM.zBack && cameraPosition.z < ROOM.zFront;
    if (keeperLateDue(rig, inside, typeof performance !== "undefined" ? performance.now() / 1000 : null, dt)) { rig.lateAsked = true; c.loadLate?.(); }
  }
  // the visitor close by, or the camera zoomed on him (the chat framing)
  let attend = false;
  if (cameraPosition) {
    const d = Math.hypot(cameraPosition.x - keeperTmp.x, cameraPosition.z - keeperTmp.z);
    const cam = rig.camera;
    const viewH = cam?.isPerspectiveCamera ? 2 * Math.hypot(d, cameraPosition.y - keeperTmp.y - 1.4) * Math.tan((cam.fov * Math.PI) / 360) : Infinity;
    attend = d < KEEPER_ATTEND.distance || viewH < KEEPER_ATTEND.viewHeight;
  }
  // a short delay before he goes back to his chores
  rig.attend = attend ? 1.5 : Math.max(0, (rig.attend || 0) - dt);
  // phase 13: a walk-in waits at the counter with a record: he turns to it, takes the record, slips it into a bag, rings it up, waves
  // goodbye (not while greeting or talking to the visitor: the walk-in waits, or gives up after a while)
  const wi = SHOP_LIFE.walkIn, ws = wi?.state;
  const serving = !!ws && ws.wantsServe && ws.mode === "pay" && rig.greeting < 0.5 && rig.talking < 0.5 && !greeting && !talking && c.has("serve0");
  rig.serveT = serving ? (rig.serveT || 0) + dt : 0;
  if (!serving) rig.bagged = false;
  if (!serving && rig.sold) { rig.bye = SERVE.bye; rig.sold = false; }
  rig.bye = Math.max(0, (rig.bye || 0) - dt);
  // phase 18: greeted or talked to (E, a click, a tap), even mid-gesture: the gesture is dropped this very frame (the raw flags, not the
  // eased ones) and the wave / talk drawings dissolve in over the drawing he was in (cutout.js poseFade), nothing to wait for
  const greet = greeting || rig.greeting > 0.5, talk = !greet && (talking || rig.talking > 0.5);
  const busy = greet || talk || serving || rig.bye > 0 || rig.attend > 0;
  // the visitor's record (pulled out / put back) within his view: he looks over (rate-limited in createKeeperLife)
  const rec = SHOP_LIFE.record;
  if (rec.kind) {
    const kind = rec.kind; rec.kind = null;
    const visitorIn = !!cameraPosition && cameraPosition.x > ROOM.x0 && cameraPosition.x < ROOM.x1 && cameraPosition.z > ROOM.zBack && cameraPosition.z < ROOM.zFront;
    const dx = rec.x - keeperTmp.x, dz = rec.z - keeperTmp.z, dist = Math.hypot(dx, dz);
    const yaw = rig.baseYaw ?? c.root.rotation.y;
    const inView = visitorIn && dist > 1e-3 && (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / dist > KEEPER_VIEW;
    if (!busy) life.react(kind, { inView, dist, reduced: rig.reduced });
  }
  const st = life.update(dt, busy);
  // he turns a little towards whoever he serves, or (phase 18, not under reduced motion) towards the visitor he looks over at
  const baseYaw = rig.baseYaw ?? (rig.baseYaw = c.root.rotation.y);
  let wantYaw = baseYaw;
  if (serving || rig.bye > 0) wantYaw = Math.max(-1.0, Math.min(0.6, yawOf((ws?.x ?? keeperTmp.x) - keeperTmp.x, (ws?.z ?? keeperTmp.z + 1) - keeperTmp.z)));
  else if (st.look > 0 && !rig.reduced && cameraPosition) wantYaw = Math.max(-1.0, Math.min(0.6, baseYaw + glanceTurn(baseYaw, yawOf(cameraPosition.x - keeperTmp.x, cameraPosition.z - keeperTmp.z), 0.45)));
  c.root.rotation.y = turnToward(c.root.rotation.y, wantYaw, SERVE.turn * dt);
  if (greet) c.play("wave", 5.5);
  else if (talk) c.play("talk", 1.6);
  else if (serving) {
    const t = rig.serveT;
    if (t < SERVE.look) c.play("idle", 1.3, { pingPong: true });
    else if (t < SERVE.take) { c.setPose("serve0"); wi.serve("take"); }
    else if (t < SERVE.bag) {
      if (!rig.bagged) { rig.bagged = true; placeSound(rig.camera, cameraPosition, keeperTmp.x, keeperTmp.z, "sleeve-rustle", { gain: 0.8 }); }
      c.setPose("serve1"); wi.serve("bag");
    } else {
      if (!rig.sold) { rig.sold = true; placeSound(rig.camera, cameraPosition, keeperTmp.x, keeperTmp.z, "register", { gain: 0.75 }); }
      c.play("idle", 1.3, { pingPong: true }); wi.serve("done");
    }
  } else if (rig.bye > 0) c.play("wave", 5.5);
  else if (rig.attend > 0 || !c.has("sort0")) c.play("idle", 1.3, { pingPong: true });
  else if (st.look > 0) {
    // looking over at the visitor (the idle drawings look at whoever sees them), a small nod now and then (none under reduced motion)
    if (st.nod && c.has("nod")) c.setPose("nod"); else c.play("idle", 1.3, { pingPong: true });
  } else if (st.act === "sort") {
    // sorting: between two sleeves he looks up at the shop for a moment (phase 10: his face stays readable)
    // phase 12: now and then a record flipped in his stack
    rig.flip = (rig.flip ?? 1.5) - dt;
    if (rig.flip <= 0) { rig.flip = AMBIENT.digEvery[0] + Math.random() * (AMBIENT.digEvery[1] - AMBIENT.digEvery[0]); ambientSound(rig.camera, cameraPosition, keeperTmp.x, keeperTmp.z, "crate-flip", elapsed); }
    if (c.has("sortup") && st.t % SORT_LOOK.every > SORT_LOOK.every - SORT_LOOK.hold) c.setPose("sortup");
    else c.play("sort", 1.25 + 0.3 * Math.sin(elapsed * 0.7));
  }
  else if (st.act === "wipe" && c.has("wipe0")) c.play("wipe", 2.6, { pingPong: true });
  else if (st.act === "deck" && c.has("deck0") && c.has("deck1")) {
    // phase 13: changing the record on the deck: lifts it off, lowers the next one, the needle drops (heard when near)
    const lower = st.t >= st.dur * 0.55;
    // phase 19: the tonearm lifted off the record first (a small mechanical click), then the needle drop
    if (!lower && !rig.armUp) { rig.armUp = true; placeSound(rig.camera, cameraPosition, keeperTmp.x, keeperTmp.z, "tonearm", { near: 1.2, far: 6, gain: 0.5 }); }
    if (lower) rig.armUp = false;
    if (lower && !rig.dropped) { rig.dropped = true; placeSound(rig.camera, cameraPosition, keeperTmp.x, keeperTmp.z, "needle-drop", { near: 1.2, far: 6.5, gain: 0.55 }); }
    if (!lower) rig.dropped = false;
    c.setPose(lower ? "deck1" : "deck0");
  }
  else if (st.pose && c.has(st.pose)) {
    // phase 18, a short gesture: its drawings in turn (the last step hands back to the idle drawings); its small sound when near
    if (st.pose !== rig.gesturePose) {
      if (st.pose === "needle0") placeSound(rig.camera, cameraPosition, keeperTmp.x, keeperTmp.z, "tonearm", { near: 1.2, far: 6, gain: 0.45 });
      else if (st.pose === "needle1") placeSound(rig.camera, cameraPosition, keeperTmp.x, keeperTmp.z, "needle-drop", { near: 1.2, far: 6.5, gain: 0.5 });
      else if (st.pose === "sleeve1") ambientSound(rig.camera, cameraPosition, keeperTmp.x, keeperTmp.z, "sleeve-rustle", elapsed);
    }
    c.setPose(st.pose);
  }
  else c.play("idle", 1.3, { pingPong: true });
  rig.gesturePose = st.pose;
  c.setFace(driveFace(rig.face, dt, elapsed, rig.talking > 0.5));
  // a little bounce to the music (the card's own height) and, phase 16, a slow breath; neither under reduced motion
  const bounce = rig.reduced ? 0 : Math.max(0, Math.sin(elapsed * 4.2)) * 0.006 * beat;
  const breath = breathOf(elapsed, 0.4, { reduced: rig.reduced, standing: rig.greeting < 0.5 });
  c.root.scale.set(1 + bounce, 1 + bounce + breath, 1 + bounce);
  c.update(dt);
}
const keeperTmp = new THREE.Vector3();

// ---------------------------------------------------------------------------------------------
// customers
// ---------------------------------------------------------------------------------------------
export async function buildCustomers(ctx) {
  if (!CHARS_3D) {
    const [ca, cb] = await Promise.all([loadCutout("visitor-a", ctx, { name: "customer-a", pull: 0.3, defaultPose: "stand0" }), loadCutout("visitor-b", ctx, { name: "customer-b", pull: 0.3, defaultPose: "stand0" })]);
    if (ca && cb) return buildDrawnCustomers(ctx, ca, cb);
  }
  const [a, b] = await Promise.all([load("visitor-a", ctx.quality), load("visitor-b", ctx.quality)]);
  if (!a || !b) { await loadLegacy(); const list = legacy.buildCustomers(ctx); list.legacy = true; return list; }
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
  // the CD case the second customer takes from the shelf now and then (phase 9: she turns to the room to look at it)
  const cdCell = ctx.assets.decor.cells[5] || cell;
  const cdGeo = new THREE.BoxGeometry(0.125, 0.142, 0.01);
  const cdUv = cdGeo.attributes.uv;
  for (let i = 0; i < cdUv.count; i++) cdUv.setXY(i, cdCell.u0 + cdUv.getX(i) * (cdCell.u1 - cdCell.u0), cdCell.v0 + cdUv.getY(i) * (cdCell.v1 - cdCell.v0));
  const cd = new THREE.Mesh(cdGeo, new THREE.MeshStandardMaterial({ map: ctx.assets.decor.texture, roughness: 0.35 }));
  cd.name = "customer-cd";
  cd.position.set(...CD_CASE.position);
  cd.rotation.set(...CD_CASE.rotation);
  cd.visible = false;
  b.bones["hand.R"].add(cd);
  b.props = { cd };
  ctx.scene.add(a.root, b.root);
  const list = [{ char: a, kind: "browser" }, { char: b, kind: "cd" }];
  return list;
}

// where the customers stand (the baked shop's anchors, else the layout) and how they face: A side-on at the left wall's crates, B at the
// CD rack on the right wall
function customerPlaces(ctx) {
  const leftFace = ROOM.x0 + WALL_UNIT.depth + .012;
  const atA = anchorOf(ctx, "customer-a"), atB = anchorOf(ctx, "customer-b");
  return {
    a: atA || new THREE.Vector3(leftFace + .33, 0, Math.min(WALL_RUNS.left.z1 - .5, -1.25)), aYaw: -Math.PI / 2 + 0.1,
    b: atB || new THREE.Vector3(ROOM.x1 - CD_RACK.depth - .4, 0, (CD_RACK.z0 + CD_RACK.z1) / 2 + .02), bYaw: Math.PI / 2 - 0.1
  };
}
// ---------------------------------------------------------------------------------------------
// the living customers (phase 9c)
// ---------------------------------------------------------------------------------------------
// The two drawn customers wander round the shop on their own (behavior-core.js): to a crate, a wall rack, the CD shelf, the listening
// corner, the counter, the lounge... They dig through the records (flipping drawings), now and then pull one out and look at it, turn it
// round to read the back, put it back, step back to look up at the ledges and posters, glance round the room, nod to the shopkeeper or to
// the music, then move on. They walk round the furniture on a waypoint graph built from the shop's colliders, never share a spot, wait or
// side-step for the visitor (personal space ~0.8 m) and for each other. Seeded randomness: the same shop every visit, never in sync.
const CUSTOMER_LIFE = {
  radius: 0.28,
  a: { seed: 11, scale: 0.99, digFps: 1.7, speed: 0.84 },
  b: { seed: 23, scale: 0.95, digFps: 2.2, speed: 0.78 }
};
// the shop's furniture as named boxes: the baked shop's colliders, else the layout's footprints (same names)
const FOOTPRINT_NAMES = ["island", "wall-run-left", "wall-run-right", "cd-shelf", "counter", "apps-rack", "about-corner", "window-display", "sofa"];
function shopColliders(ctx) {
  const baked = ctx.baked?.getColliders?.();
  if (Array.isArray(baked) && baked.length) return baked;
  const boxes = FOOTPRINTS.map(([x0, z0, x1, z1], i) => ({ x0, z0, x1, z1, name: FOOTPRINT_NAMES[i] || "box-" + i }));
  return boxes.concat([{ x0: ROOM.x0 - 0.3, z0: ROOM.zBack - 0.3, x1: ROOM.x1 + 0.3, z1: ROOM.zBack, name: "wall-back" }]);
}
// the contact shadows world.js lays at the customers' anchors: adopted, so they walk with them (or a new one)
function adoptShadow(ctx, at, root) {
  let found = null;
  ctx.scene.traverse((o) => {
    if (found || !o.isMesh || o.parent !== ctx.scene || !o.geometry?.parameters || o.geometry.type !== "PlaneGeometry") return;
    if (o.material?.transparent && o.material.color?.getHex?.() === 0x000000 && Math.abs(o.position.x - at.x) < 0.02 && Math.abs(o.position.z - at.z) < 0.02 && o.position.y < 0.02) found = o;
  });
  const shadow = found || createContactShadow(0.7, 0.55, 0.45);
  if (found) { ctx.scene.remove(found); found.position.set(0, found.position.y, 0); found.scale.set(0.8, 0.75, 1); }
  root.add(shadow);
  return shadow;
}
function buildDrawnCustomers(ctx, ca, cb) {
  const at = customerPlaces(ctx);
  const colliders = shopColliders(ctx);
  const bounds = { x0: ROOM.x0, z0: ROOM.zBack, x1: ROOM.x1, z1: ROOM.zFront };
  const keeper = anchorOf(ctx, "shopkeeper") || SHOPKEEPER_POS;
  const home = ctx.baked?.anchor?.("home-camera") || CAMERA.position;
  // no customer parks on the line from the visitor's home to the shopkeeper (the chat's sight line)
  const keepClear = [{ ax: home.x, az: home.z, bx: keeper.x, bz: keeper.z, d: 0.7 }];
  const spots = spotsFromColliders(colliders, { radius: CUSTOMER_LIFE.radius, bounds, keepClear });
  const graph = buildNavGraph(colliders, { radius: CUSTOMER_LIFE.radius, bounds, points: spots });
  const book = createSpotBook();
  const nearest = (p) => spots.reduce((best, s) => (!best || Math.hypot(s.x - p.x, s.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z) ? s : best), null);
  const list = [];
  for (const [key, cut, anchor, kind] of [["a", ca, at.a, "browser"], ["b", cb, at.b, "cd"]]) {
    const cfg = CUSTOMER_LIFE[key];
    cut.root.scale.setScalar(cfg.scale);
    ctx.scene.add(cut.root);
    adoptShadow(ctx, anchor, cut.root);
    const first = spots.length ? nearest(anchor) : null;
    const shopper = spots.length
      ? createShopper({ id: key, graph, spots, book, rng: createRng(cfg.seed), x: anchor.x, z: anchor.z, firstSpot: first, speed: cfg.speed })
      : null;
    // what the other customer sees of this one: where, who (the right of way: A before B), walking or standing (people never cross close)
    const pos = { x: anchor.x, z: anchor.z, id: key, walking: false };
    cut.root.position.set(anchor.x, 0, anchor.z);
    cut.root.rotation.y = key === "a" ? at.aYaw : at.bYaw;
    // `char.root` keeps the 3D contract (world.js: the walking visitor steps round them, the floor mirror leaves them out)
    const entry = { key, char: { root: cut.root }, cutout: cut, kind, face: {}, shopper, pos, env: { player: null, others: [], calm: !!ctx.reducedMotion }, cfg, act: null, actT: 0, proxy: null,
      // phase 13: looking up at the visitor who comes close, nodding / tapping a foot to the music (seeded, each its own rhythm)
      notice: createNotice({ rng: createRng(cfg.seed + 101) }), groove: createGroove({ rng: createRng(cfg.seed + 202) }), baseScale: cfg.scale };
    cut.root.userData.life = entry;   // debugging / tests/visual: the customer's state machine
    if (shopper) entry.proxy = addCustomerProxy(ctx, cut.root, key);
    list.push(entry);
  }
  // each one sees the other (persistent objects: no allocation per frame)
  list[0].env.others.push(list[1].pos); list[1].env.others.push(list[0].pos);
  list.life = { spots, graph, camera: ctx.camera || null, player: { x: 0, z: 0 }, tmp: new THREE.Vector3(), inside: 0, door: createDoorState(), reduced: !!ctx.reducedMotion };
  list.talk = createTalk(ctx, list);
  for (const cu of list) if (cu.proxy) cu.proxy.userData.talk = list.talk.handle(cu);
  // phase 13: B now and then shows A a record (a brief two-person moment)
  const isFree = (x, z) => !graph.boxes.some((b) => insideBox(x, z, b)) && (!graph.bounds || (x > graph.bounds.x0 && x < graph.bounds.x1 && z > graph.bounds.z0 && z < graph.bounds.z1));
  if (list[0].shopper && list[1].shopper) list.life.meeting = createMeeting({ shower: list[1].shopper, viewer: list[0].shopper, rng: createRng(41), isFree });
  // phase 13: the walk-in (not under reduced motion: like the street walkers, it only adds busyness). Its card and sheet come later
  // (loadWalkIn); its root exists now, so world.js counts it among the characters (the walking visitor steps round it, the mirror skips it)
  if (!ctx.reducedMotion && spots.length) {
    const w = buildWalkIn(ctx, { graph, spots, book, colliders });
    list.push(w);
    for (const cu of list) if (cu !== w) { cu.env.others.push(w.pos); w.others.push(cu.pos); }
    list.life.walkIn = w;
    // phase 15: talkable too (a few words, a real crate worth a look; talked to again, a polite goodbye and it goes)
    w.talkBook = list.talk.bookFor();
    w.proxy = addWalkInProxy(ctx, w);
    w.proxy.userData.talk = list.talk.handle(w);
  }
  for (const cu of list) cu.char.root.userData.shop = list.life;    // debugging / tests/visual: the shop's shared life (the meeting, the door)
  return list;
}

// ---------------------------------------------------------------------------------------------
// the walk-in (phase 13)
// ---------------------------------------------------------------------------------------------
// Every few minutes (seeded, one at a time) a passer-by comes in from the street (behavior-core.js createWalkIn): walks along the pavement,
// pushes the door (it swings open, the bell rings), browses a rack or two (the same spots, reservations and manners as the regulars: it
// yields to them and to the visitor), sometimes buys a record (walks to the counter; the shopkeeper turns to it, takes the record, slips it
// into a bag, rings it up and waves), then leaves through the door and walks off down the street. Phase 15: talkable while it browses
// (createTalk below: a greeting, a real crate worth a look; talked to again, a polite goodbye and it leaves). Its sheet
// (assets/sprites/characters/walkin-a) is loaded a few seconds after the visitor is in the shop, never before the first paint.
const WALKIN_LIFE = { id: "walkin-a", seed: 31, scale: 0.97, digFps: 1.9, loadAfter: 4 };
// where it pays: in front of the counter's left end (beside the line from the visitor's home to the shopkeeper), facing him
function payPoint(colliders, keeper) {
  const c = colliders.find((b) => b.name === "counter");
  if (!c) return null;
  const x = c.x0 + 0.25, z = c.z1 + CUSTOMER_LIFE.radius + 0.09;
  return { x, z, yaw: yawOf(keeper.x - x, keeper.z - z) };
}
function buildWalkIn(ctx, { graph, spots, book, colliders }) {
  const root = new THREE.Group();
  root.name = "customer-walkin";
  root.position.set(99, 0, 99);
  root.visible = false;
  root.add(createContactShadow(0.7, 0.55, 0.45));
  ctx.scene.add(root);
  const keeper = anchorOf(ctx, "shopkeeper") || SHOPKEEPER_POS;
  const doorX = (FRONT.door.x0 + FRONT.door.x1) / 2, zF = ROOM.zFront;
  const opts = { ...WALKIN, street: { ...WALKIN.street, z: zF + 1.1 }, door: { ...WALKIN.door, x: doorX, zWall: zF, zIn: zF - 0.7, zOut: zF + 0.7 } };
  const api = createWalkIn({ id: "w", graph, spots, book, rng: createRng(WALKIN_LIFE.seed), pay: payPoint(colliders, keeper), opts });
  const w = {
    key: "w", walkIn: true, api, char: { root }, root, cutout: null, loading: null, ctx, face: {}, cfg: { ...WALKIN_LIFE }, act: null, actT: 0,
    pos: { x: 99, z: 99, id: "w", walking: false }, others: [], env: { player: null, others: null, active: false, ready: false },
    tint: [...SHOP_TINT], outside: -1, loadIn: WALKIN_LIFE.loadAfter,
    // phase 16: like the regulars, it looks over at the visitor who comes close while it browses (a part turn of the card)
    notice: createNotice({ rng: createRng(WALKIN_LIFE.seed + 101) }), glance: 0
  };
  w.env.others = w.others;
  root.userData.life = w;      // debugging / tests/visual
  SHOP_LIFE.walkIn = api;
  return w;
}
// its pick proxy (kind "customer", id "customer-w"): it only answers the pointer while the walk-in can be talked to (inside, browsing,
// away from the doorway: it never stops to chat in the way) or is talking; otherwise rays go through it
function addWalkInProxy(ctx, w) {
  const proxy = addCustomerProxy(ctx, w.root, "w");
  const hit = THREE.Mesh.prototype.raycast;
  proxy.raycast = function (raycaster, hits) {
    if (w.root.visible && w.cutout && (w.api.state.talking || w.api.talkable())) hit.call(this, raycaster, hits);
  };
  return proxy;
}
function loadWalkIn(w) {
  w.loading = loadCutout(WALKIN_LIFE.id, w.ctx, { name: "customer-walkin", pull: 0.3, defaultPose: "stand0" }).then((cut) => {
    if (!cut) return;
    cut.root.scale.setScalar(w.cfg.scale);
    w.root.add(cut.root);
    w.cutout = cut;
  }).catch(() => { /* no walk-in: the shop carries on */ });
}
// the street's daylight on the card outside, the shop's warm light inside (eased across the doorway)
const STREET_TINT = [1.0, 0.99, 0.96];
function updateWalkIn(w, life, player, dt, elapsed, talk) {
  if (!w.cutout && !w.loading && player) { w.loadIn -= dt; if (w.loadIn <= 0) loadWalkIn(w); }
  w.env.player = player; w.env.active = !!player; w.env.ready = !!w.cutout;
  const st = w.api.update(dt, w.env);
  const ev = w.api.events;
  // a new visit: it greets the visitor again; phase 23: its card dissolves in on the pavement every visit (only the first did; seen
  // from a window, the next ones popped in)
  for (let i = 0; i < ev.length; i++) if (ev[i] === "spawn") { w.talkBook?.reset(); w.cutout?.fadeInAgain?.(); }
  w.root.visible = st.visible && !!w.cutout;
  w.root.position.set(st.visible ? st.x : 99, 0, st.visible ? st.z : 99);
  // what the regulars see of it: inside only
  w.pos.x = st.inside ? st.x : 99; w.pos.z = st.inside ? st.z : 99; w.pos.walking = st.act === "walk";
  for (let i = 0; i < ev.length; i++) if (ev[i] === "door") life.door.walkInAt = elapsed;
  const c = w.cutout;
  if (!c || !st.visible) return;
  // phase 16: a glance at the visitor close by while it browses (not while talking: the talk turns it to the visitor already)
  const browsing = st.mode === "browse" && !st.talking && (st.act === "dig" || st.act === "look" || st.act === "stand" || st.act === "read");
  const near = player ? Math.hypot(player.x - st.x, player.z - st.z) : Infinity;
  const glancing = w.notice.update(dt, near, browsing);
  const want = glancing && player ? glanceTurn(st.yaw, yawOf(player.x - st.x, player.z - st.z)) : 0;
  w.glance += (want - w.glance) * (1 - Math.exp(-7 * dt));
  if (Math.abs(w.glance) < 0.002) w.glance = 0;
  c.root.rotation.y = st.yaw + w.glance;
  const out = THREE.MathUtils.smoothstep(st.z, ROOM.zFront - 0.5, ROOM.zFront + 0.5);
  if (Math.abs(out - w.outside) > 0.01) {
    w.outside = out;
    for (let i = 0; i < 3; i++) w.tint[i] = SHOP_TINT[i] + (STREET_TINT[i] - SHOP_TINT[i]) * out;
    c.setTint(w.tint);
  }
  const speaking = !!talk?.speaking(w);
  showAct(w, st, dt, elapsed, speaking);
  // it looks up from the crate (phase 17: its own glance drawing, three-quarter front, with a close-up version: cutout.js hiBelow)
  if (glancing) c.setPose(c.has("glance") ? "glance" : "stand0");
  const breath = breathOf(elapsed, WALKIN_LIFE.seed, { standing: st.act !== "walk" });
  c.root.scale.set(w.cfg.scale, w.cfg.scale * (1 + breath), w.cfg.scale);
  c.setFace(driveFace(w.face, dt, elapsed, speaking));
  c.update(dt);
}

// The shop door (phase 13): it opens for whoever comes through, the walk-in or the visitor walking up to it, and swings shut behind them
// (the visitor's own way in opens it: world.js, with the OPEN sign; once the visitor has been inside a few seconds it closes behind them).
// room.js listens for the window event "sidea:door" { open } (the door only: the sign keeps the shop's state).
const DOOR = { settle: 3.5, close: 1.1, playerNear: 1.3 };
function createDoorState() { return { known: false, open: true, inT: 0, idle: 0, walkInAt: -Infinity, detail: { open: false } }; }
function sendDoor(door, open) {
  door.open = open;
  door.detail.open = open;
  try { globalThis.dispatchEvent?.(new CustomEvent("sidea:door", { detail: door.detail })); } catch { /* no DOM */ }
}
function updateDoor(life, player, walkIn, dt) {
  const door = life.door, doorX = (FRONT.door.x0 + FRONT.door.x1) / 2, zF = ROOM.zFront;
  if (!player) { door.known = false; door.inT = 0; door.open = true; return; }     // outside: world.js owns the door (opening / closing the shop)
  door.inT += dt;
  const w = walkIn?.api.state;
  const forWalkIn = !!w && w.atDoor;
  const forPlayer = Math.abs(player.x - doorX) < 1.1 && player.z > zF - DOOR.playerNear;
  const want = forWalkIn || forPlayer;
  const at = life.camera ? life.tmp : null;
  if (!door.known) {
    // the visitor just came in through the open door: it swings shut behind them
    if (door.inT > DOOR.settle && !want) { door.known = true; sendDoor(door, false); placeSound(life.camera, at, doorX, zF, "door-close", { gain: 0.6 }); }
    return;
  }
  if (want) {
    door.idle = 0;
    if (!door.open) { sendDoor(door, true); placeSound(life.camera, at, doorX, zF, "door-open", { gain: forWalkIn ? 0.9 : 0.5 }); }
  } else if (door.open) {
    door.idle += dt;
    if (door.idle > DOOR.close) { sendDoor(door, false); placeSound(life.camera, at, doorX, zF, "door-close", { gain: 0.7 }); }
  }
}

// ---------------------------------------------------------------------------------------------
// talking to the customers (phase 10)
// ---------------------------------------------------------------------------------------------
// Each customer carries an invisible pick proxy (kind "customer": interaction.js shows "E - Talk" and calls its `talk` handle). Talking:
// the customer stops politely (behavior-core.js "engaged": its schedule paused), turns to the visitor (the paper flips to the front
// drawing), a paper speech bubble unfolds by its head (bubble.js) and it talks (mouth patches) through 2-4 short lines (talk-core.js: shop
// small talk, pointers to real projects / apps from src/data, suggestions). E / click / tap moves on; a line also moves on by itself after
// a while; the last one closes; walking away (> 2.5 m) closes. Then the customer goes back to their business. The text is mirrored into
// an aria-live region (the HUD listens to the window event "sidea:talk"). Only one conversation at a time.
function addCustomerProxy(ctx, root, key) {
  const proxy = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 1.15, 4, 10), new THREE.MeshBasicMaterial({ visible: false }));   // feet to the top of the hair
  proxy.name = "customer-" + key + "-pick";
  proxy.position.set(0, 0.96, 0);
  proxy.userData.pick = { kind: "customer", id: "customer-" + key };
  proxy.userData.markerHeight = 1.1;
  // phase 17: walking past (not stopped at a rack, not talking): the visitor's aim goes through them to the shopkeeper (interaction.js)
  proxy.userData.inTransit = () => !!root.userData.life?.pos?.walking;
  root.add(proxy);
  ctx.pickRoots.push(proxy);
  return proxy;
}
const TALK_SEEDS = { a: 131, b: 257, w: 389 };
const HEAD_Y = 1.6;     // m above the feet (before the customer's scale): the bubble's tail points beside the head
function createTalk(ctx, list) {
  const bubble = createBubble({ reducedMotion: !!ctx.reducedMotion });
  ctx.scene.add(bubble.root);
  const pools = buildTalkLines({ projects: PROJECTS, categories: CATEGORIES, applications: APPLICATIONS, binLabel: labelOf });
  for (const cu of list) cu.talkBook = createTalkBook(pools[cu.key] || pools.a, createRng(TALK_SEEDS[cu.key] || 7));
  // the regulars talk through their shopper (behavior-core.js createShopper); the walk-in (phase 15) through its own api (createWalkIn),
  // which also says whether it can be talked to now and sends it on its way after a goodbye
  const engage = (cu, x, z) => (cu.walkIn ? cu.api.engage(x, z) : cu.shopper.engage(x, z));
  const disengage = (cu, leave) => (cu.walkIn ? cu.api.disengage({ leave }) : cu.shopper.disengage());
  const facing = (cu) => (cu.walkIn ? cu.api.state.facing : cu.shopper.state.facing);
  const canTalk = (cu) => (cu?.walkIn ? cu.api.state.talking || cu.api.talkable() : !!cu?.shopper);
  const s = { cu: null, lines: null, i: 0, phase: "off", t: 0, speak: 0, hold: 0, startDist: 0, lang: ctx.lang, sound: null };
  const cam = new THREE.Vector3(), anchor = new THREE.Vector3(), size = new THREE.Vector2();
  const lang = () => (ctx.lang === "en" ? "en" : "fr");
  const announce = (cu, text) => {
    try { globalThis.dispatchEvent?.(new CustomEvent("sidea:talk", { detail: { speaker: cu ? translate(lang(), `customer.${cu.key}.name`) : "", text, lang: lang() } })); } catch { /* no DOM */ }
  };
  const sound = (name) => { try { s.sound?.(name); } catch { /* never blocks */ } };
  function say(keepTime = false) {
    const text = resolveLine(s.lines[s.i], lang(), translate);
    const last = s.i >= s.lines.length - 1;
    const tm = lineTimes(text, last);
    s.speak = tm.speak; s.hold = tm.hold; s.lang = lang();
    if (!keepTime) s.t = 0;
    s.phase = "line";
    bubble.show(text, { more: !last });
    announce(s.cu, text);
  }
  function distTo(cu) { return Math.hypot(cam.x - cu.pos.x, cam.z - cu.pos.z); }
  function open(cu) {
    if (s.cu === cu && s.phase !== "closing") return advance();
    if (!canTalk(cu)) return false;
    if (s.cu) finish();
    ctx.camera?.getWorldPosition(cam);
    const lines = cu.walkIn ? cu.talkBook.next({ tired: cu.api.talkedOut() }) : cu.talkBook.next();
    if (!lines.length) return false;
    if (cu.walkIn && !engage(cu, cam.x, cam.z)) return false;
    s.cu = cu; s.lines = lines; s.i = 0; s.phase = "turn"; s.t = 0;
    s.startDist = distTo(cu);
    if (!cu.walkIn) engage(cu, cam.x, cam.z);
    return true;
  }
  function advance() {
    if (!s.cu) return false;
    if (s.phase === "turn") { say(); sound("bubble"); return true; }
    if (s.phase !== "line") return false;
    if (s.i < s.lines.length - 1) { s.i++; say(); sound("bubble-next"); } else close();
    return true;
  }
  function close() {
    if (!s.cu || s.phase === "closing") return;
    s.phase = "closing"; s.t = 0;
    bubble.hide();
    announce(null, "");
  }
  function finish() {
    if (s.cu) disengage(s.cu, !!s.lines?.leave);
    s.cu = null; s.phase = "off"; s.lines = null;
    bubble.hide();
  }
  function update(dt, camera) {
    const cu = s.cu;
    if (cu && camera) {
      camera.getWorldPosition(cam);
      s.t += dt;
      if (s.phase !== "closing") engage(cu, cam.x, cam.z);            // keeps facing the visitor who moves round
      const away = walkedAway(distTo(cu), s.startDist);
      if (s.phase === "turn") {
        if (away) finish();
        else if ((s.t > TALK.turnDelay && facing(cu)) || s.t > 1.4) { say(); sound("bubble"); }
      } else if (s.phase === "line") {
        if (lang() !== s.lang) say(true);                               // the visitor switched language mid-line
        if (away) close();
        else if (s.t > s.hold) advance();
      } else if (s.phase === "closing" && s.t > TALK.closeDelay) finish();
    }
    // the bubble beside the speaker's head (it keeps following while it folds away)
    const at = cu || s.last;
    if (cu) s.last = cu;
    if (at && camera && bubble.visible()) {
      anchor.set(at.pos.x, HEAD_Y * at.cfg.scale, at.pos.z);
      const h = ctx.renderer?.getSize ? ctx.renderer.getSize(size).y : 720;
      bubble.update(dt, camera, anchor, { viewHeight: h || 720, headOffset: 0.15 * at.cfg.scale });
    }
  }
  return {
    bubble, open, advance, close, update,
    /** Is this customer talking (the mouth moves)? */
    speaking: (cu) => s.cu === cu && s.phase === "line" && s.t < s.speak,
    isOpen: () => !!s.cu && s.phase !== "closing",
    state: () => ({ who: s.cu?.key || null, phase: s.phase, line: s.i, lines: s.lines?.length || 0, leave: !!s.lines?.leave, text: bubble.state().text }),
    /** The walk-in's conversations (phase 15), from the same data pools. */
    bookFor: () => createWalkInTalkBook(pools.w, createRng(TALK_SEEDS.w)),
    // the handle a customer's pick proxy carries (interaction.js)
    handle: (cu) => ({
      open: () => open(cu), advance, close,
      isOpen: () => s.cu === cu && s.phase !== "closing",
      bind({ sound: fn } = {}) { if (typeof fn === "function") s.sound = fn; }
    })
  };
}
// the drawing for an act a sheet does not have (the walk-in's smaller sheet)
const FALLBACK_POSE = { pull: "read", glance: "look", give: "read", read: "stand0", look: "stand0" };
// What a customer's act looks like on paper: a drawing, a loop of drawings, or two drawings alternated (a nod, nodding to the music)
function showAct(cu, st, dt, elapsed, speaking = false) {
  const c = cu.cutout;
  if (cu.act !== st.act) { cu.act = st.act; cu.actT = 0; }
  cu.actT += dt;
  switch (st.act) {
    case "walk": c.setPhase("walk", st.phase); break;
    case "dig": c.play("dig", cu.cfg.digFps * (0.85 + 0.3 * Math.sin(elapsed * 0.37 + cu.cfg.seed)), { pingPong: true }); break;
    case "pull": case "read": case "look": case "glance": case "give": c.setPose(c.has(st.act) ? st.act : FALLBACK_POSE[st.act]); break;
    case "nod": c.setPose(cu.actT % 0.8 < 0.38 ? "nod" : "stand0"); break;
    case "listen": c.setPose((cu.actT + cu.cfg.seed) % 0.95 < 0.32 ? "nod" : "stand0"); break;
    case "talk":
      // turned to the visitor: the front drawings (talking, with a small gesture now and then); still turning: standing
      if (st.facing && c.has("talk0")) {
        if (speaking) c.play("talk", 0.9); else c.setPose("talk0");
      } else c.play("stand", 0.7);
      break;
    default: c.play("stand", 0.7);
  }
}
function updateDrawnCustomers(customers, dt, elapsed) {
  const life = customers.life;
  dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
  // the visitor: the camera, when it is inside the shop
  let player = null;
  if (life?.camera) {
    life.camera.getWorldPosition(life.tmp);
    if (life.tmp.x > ROOM.x0 && life.tmp.x < ROOM.x1 && life.tmp.z > ROOM.zBack && life.tmp.z < ROOM.zFront) { life.player.x = life.tmp.x; life.player.z = life.tmp.z; player = life.player; }
  }
  const music = SHOP_LIFE.beat > 0.5;
  // phase 13: B shows A a record now and then (called off when the visitor talks to one of them)
  life?.meeting?.update(dt, { player, busy: !!customers.talk?.isOpen() });
  for (const cu of customers) {
    if (cu.walkIn) { updateWalkIn(cu, life, player, dt, elapsed, customers.talk); continue; }
    const c = cu.cutout;
    const speaking = !!customers.talk?.speaking(cu);
    if (cu.shopper) {
      cu.env.player = player;
      const st = cu.shopper.update(dt, cu.env);
      cu.pos.x = st.x; cu.pos.z = st.z; cu.pos.walking = st.mode === "walk";
      c.root.position.set(st.x, 0, st.z);
      c.root.rotation.y = st.yaw;
      const prevAct = cu.act;
      showAct(cu, st, dt, elapsed, speaking);
      // phase 13, small life: a look up at the visitor who comes close; nodding / tapping a foot to the record that plays (standing poses)
      const atRack = st.mode === "act" && !speaking;
      const near = player ? Math.hypot(player.x - st.x, player.z - st.z) : Infinity;
      if (cu.notice.update(dt, near, atRack && (st.act === "dig" || st.act === "look" || st.act === "stand" || st.act === "read"))) c.setPose("glance");
      // (phase 16: no nodding / foot tapping under reduced motion; a slow breath on the card while standing, none under reduced motion)
      const reduced = !!life?.reduced;
      const groove = reduced ? 0 : cu.groove.update(dt, music, atRack && (st.act === "stand" || st.act === "look" || st.act === "read"));
      const beat = Math.max(0, Math.sin(elapsed * 8.4 + cu.cfg.seed));
      if (groove === 1 && !cu.notice.state.on && beat > 0.55) c.setPose("nod");
      const tap = groove === 2 ? beat * beat : 0;
      const breath = breathOf(elapsed, cu.cfg.seed, { reduced, standing: st.act !== "walk" });
      c.root.scale.set(cu.baseScale, cu.baseScale * (1 + 0.009 * tap + breath), cu.baseScale);
      // phase 12: digging -> a record flipped now and then; pulling one out -> the sleeve's rustle (only near the visitor)
      if (player) {
        if (st.act === "dig") {
          cu.flip = (cu.flip ?? 0.8) - dt;
          if (cu.flip <= 0) { cu.flip = AMBIENT.digEvery[0] + Math.random() * (AMBIENT.digEvery[1] - AMBIENT.digEvery[0]); ambientSound(life.camera, life.tmp, st.x, st.z, "crate-flip", elapsed); }
        } else if (st.act === "pull" && prevAct !== "pull") ambientSound(life.camera, life.tmp, st.x, st.z, "sleeve-rustle", elapsed);
      }
    } else c.play("stand", 0.7);
    c.setFace(driveFace(cu.face, dt, elapsed, speaking));
    c.update(dt);
  }
  if (life) updateDoor(life, player, life.walkIn, dt);
  customers.talk?.update(dt, life?.camera);
}

export function updateCustomers(customers, dt, elapsed) {
  if (!customers) return;
  if (customers.legacy) return legacy.updateCustomers(customers, dt, elapsed);
  if (customers.life) { updateDrawnCustomers(customers, dt, elapsed); return; }
  const [A, B] = customers;
  if (A) applyCustomerPose(A.char, "browser", dt, elapsed);
  if (B) applyCustomerPose(B.char, "cd", dt, elapsed);
}

// Where customer B holds the CD case in her right hand (hand bone space); exported for tests/visual/character.html (pose=cd shows a stand-in).
export const CD_CASE = { position: [0.0, -0.09, 0.012], rotation: [-1.1, 0, 0] };

// The customers' poses (bones + face): "browser" = customer A flipping through a crate, "cd" = customer B at the CD shelf. Exported for
// tests/visual/character.html. Phase 9: both mostly face the walls, so now and then they turn towards the room and the visitor sees them
// in three-quarter view: A straightens up and glances over his left shoulder (every ~17 s, ~4 s); B takes a CD from the shelf, turns to the
// room to look at it, lifts her eyes to the room, then puts it back (every ~22 s, ~10 s). Positive yaw turns A towards the room (his local
// +x is the shop's front), negative yaw turns B towards it.
export function applyCustomerPose(c, kind, dt, elapsed) {
  const b = c.bones;
  if (kind === "browser") {
    const ph = (elapsed + 5) % 17;
    const g = ease(span(ph, 11, 15.4, 1.2));                      // the glance
    const flip = Math.sin(elapsed * 1.1) * (1 - 0.8 * g);
    b.hips.rotation.set(0, 0.05 * g, Math.sin(elapsed * 0.4) * 0.01);
    // Looking down into the bin: most of the bend is in the back, the head only tilts a little; for the glance he straightens a little
    // and turns his shoulders and head towards the room
    b.spine.rotation.set(0.27 - 0.1 * g + Math.sin(elapsed * 1.1) * 0.015, 0.1 * g, 0);
    b.chest.rotation.set(0.17 - 0.07 * g + Math.sin(elapsed * 1.5) * 0.008, 0.16 * g, 0);
    b["upperArm.R"].rotation.set(-0.62 - flip * 0.1, 0, 0.08);
    b["foreArm.R"].rotation.set(-0.8 - flip * 0.14, 0, 0);
    b["hand.R"].rotation.set(0.35 + flip * 0.1, 0, 0);
    b["upperArm.L"].rotation.set(-0.58 + flip * 0.08, 0, -0.1);
    b["foreArm.L"].rotation.set(-0.75, 0, 0);
    c.animateFace(dt, elapsed, { lookAt: null, look: 0, restPitch: (0.2 + Math.sin(elapsed * 0.7) * 0.04) * (1 - g) - 0.1 * g, restYaw: Math.sin(elapsed * 0.3) * 0.22 * (1 - g) + 0.8 * g });
    return;
  }
  const ph = (elapsed + 3) % 22;
  const take = ease(span(ph, 9, 19.2, 1.3));                      // the CD in her hand, in front of her
  const turn = ease(span(ph, 9.5, 18.6, 1.6));                    // her shoulders turned to the room
  const up = ease(span(ph, 14.4, 17.6, 0.8));                     // she lifts her eyes to the room
  b.hips.rotation.set(0, -0.13 * turn, Math.sin(elapsed * 0.35) * 0.012);
  b.spine.rotation.set(0.04 + 0.05 * take * (1 - up), -0.2 * turn, 0);
  b.chest.rotation.set(0.02 + Math.sin(elapsed * 1.4 + 1) * 0.008, -0.26 * turn, 0);
  // right arm: reaching to the shelf, or holding the CD case low in front of her chest
  const reach = Math.sin(elapsed * 0.5) * 0.05 * (1 - take);
  b["upperArm.R"].rotation.set(-1.25 * (1 - take) - 0.42 * take + reach, 0, 0.12 - 0.3 * take);
  b["foreArm.R"].rotation.set(-0.55 * (1 - take) - 1.6 * take, 0, 0);
  b["hand.R"].rotation.set(0.2 * (1 - take) - 0.1 * take, 0, -0.25 * take);
  b["upperArm.L"].rotation.set(-0.08 - 0.06 * take, 0, -0.12);
  b["foreArm.L"].rotation.set(-0.35 - 0.25 * take, 0, 0);
  if (c.props?.cd) c.props.cd.visible = take > 0.55;
  const restYaw = (0.1 + Math.sin(elapsed * 0.25) * 0.12) * (1 - take) - 0.3 * take * (1 - up) - 0.78 * up;
  const restPitch = (-0.03 + Math.sin(elapsed * 0.4) * 0.03) * (1 - take) + 0.3 * take * (1 - up) - 0.04 * up;
  c.animateFace(dt, elapsed, { lookAt: null, look: 0, restPitch, restYaw, headYawLimit: 0.9 });
}
