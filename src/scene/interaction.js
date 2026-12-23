// Picking + physical handling of records and application cases.
//  - pointer ray picking (mouse hover / tap) against registered pick roots, or a centre ray (the walking crosshair, `setAim("center")`)
//  - subtle hover reaction (records lift, cases slide out) — no outlines, no icons
//  - "present" (phase 14): a record is pulled up out of its bin, flies to the camera, can be turned over by hand (drag / swipe) or with
//    F, opened (the disc slides out, the liner notes unfold beside it) and put back into exactly its slot (record-core.js drives it).
import * as THREE from "three";
import { SLEEVE, ensureRecordDetail, ensureRecordHiBack, dropRecordHiBack, setRecordInterior, createSlotShadows, fillerSystems } from "./records.js";
import { createRecordMachine } from "./record-core.js";
import { pickThrough } from "./cutout-logic.js";
import { softDotTexture } from "./textures.js";
import { orderHotspots, isBrowsable } from "./keynav-core.js";

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeInOut = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function findPick(object) {
  let o = object;
  while (o) { if (o.userData && o.userData.pick) return o; o = o.parent; }
  return null;
}

export function createInteraction({ scene, camera, canvas, pickRoots, records, apps, quality, getLanguage, postfx: postfxArg, getPostfx, look, onHover, onSelect, onHeldChange, onSound, onHold, onEmptyClick, reducedMotion }) {
  // the post-processing chain is rebuilt on every quality-tier change: always go through the getter, never keep a stale reference
  const fx = () => (getPostfx ? getPostfx() : postfxArg);
  const raycaster = new THREE.Raycaster();
  raycaster.far = 40;
  const ndc = new THREE.Vector2();
  const pointer = { x: 0, y: 0, active: false, dirty: true, type: "mouse" };
  let hovered = null;
  let active = false;
  let held = null;      // { root, record|null, kind, home, t, state, ... }
  let destroyed = false;
  let hints = false;
  const recordByGroup = new Map(records.map((r) => [r.group, r]));
  const markers = new Map();
  const pulses = [];
  let pickTimer = 0;
  // "pointer": the mouse / finger position picks (fixed view, free cursor). "center": the screen centre picks (walking crosshair), within
  // arm's-and-a-few-steps reach so sweeping the view across the shop does not light up (and chirp) everything in sight.
  let aim = "pointer";
  const CENTER_REACH = 4.5;

  // capture rest transforms of non-record pick roots for hover animation
  for (const root of pickRoots) {
    if (!root.userData.home) root.userData.home = { position: root.position.clone(), quaternion: root.quaternion.clone(), scale: root.scale.clone() };
    root.userData.hover = 0;
    root.userData.talk?.bind?.({ sound: (name) => onSound(name) });   // the customers' speech bubbles play their paper sound
  }
  // Phase 10: the customers you can talk to (kind "customer", people.js). Their pick proxy carries a `talk` handle; while a conversation
  // is open, E / click / tap on the customer, or on nothing, moves it on; activating anything else, or the interaction going inactive (a
  // panel, the menu, the chat), closes it.
  let talkRoot = null;
  const talkOpen = () => !!talkRoot && !!talkRoot.userData.talk?.isOpen();
  function closeTalk() { if (talkRoot) talkRoot.userData.talk?.close(); talkRoot = null; }
  function advanceTalk() { if (!talkOpen()) return false; talkRoot.userData.talk.advance(); return true; }

  function markersFor(root) {
    let marker = markers.get(root);
    if (marker) return marker;
    const material = new THREE.SpriteMaterial({ map: softDotTexture(64), color: 0xfff1c9, transparent: true, depthTest: false, depthWrite: false, opacity: .0, blending: THREE.AdditiveBlending });
    marker = new THREE.Sprite(material);
    marker.renderOrder = 20;
    marker.scale.setScalar(.12);
    marker.userData.isMarker = true;
    scene.add(marker);
    markers.set(root, marker);
    return marker;
  }

  function updateMarkers(time) {
    for (const root of pickRoots) {
      const needed = hints || pulses.some((p) => p.root === root);
      const marker = needed ? markersFor(root) : markers.get(root);
      if (!marker) continue;
      const pulse = pulses.find((p) => p.root === root);
      const target = needed && !held ? (hints ? .85 : 0) + (pulse ? 1 : 0) : 0;
      marker.material.opacity += (Math.min(1, target) - marker.material.opacity) * .15;
      const world = root.getWorldPosition(new THREE.Vector3());
      const box = root.userData.markerHeight ?? (root.userData.pick.kind === "shopkeeper" ? 2.0 : root.userData.pick.kind === "project" || root.userData.pick.kind === "music" ? .26 : .3);
      marker.position.set(world.x, world.y + box, world.z);
      const distance = marker.position.distanceTo(camera.position);
      marker.scale.setScalar((.06 + .012 * Math.sin(time * 3 + root.id)) * distance * .5 + .04);
      marker.visible = marker.material.opacity > .02;
    }
  }

  // ------------------------------------------------------------------------------------------
  // picking
  // ------------------------------------------------------------------------------------------
  function pick() {
    if (!active || held) return null;
    if (aim === "center") { ndc.set(0, 0); raycaster.far = CENTER_REACH; }
    else { if (!pointer.active) return null; ndc.set(pointer.nx, pointer.ny); raycaster.far = 40; }
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(pickRoots, true);
    // the pickable things along the ray, nearest first (reused arrays: this runs several times a second)
    hitRoots.length = 0; hitKinds.length = 0;
    for (const hit of hits) {
      if (hit.object.userData?.isMarker) continue;
      const root = findPick(hit.object);
      if (!root || hitRoots[hitRoots.length - 1] === root) continue;
      hitRoots.push(root); hitKinds.push(root.userData.pick.kind);
      if (hitRoots.length >= 4) break;
    }
    // the nearest, except that a customer only walking past does not hide the shopkeeper (behavior-core.js pickThrough). The customer you
    // are talking to has stopped: they stop the ray (a click on them moves the conversation on, never activates what stands behind).
    const i = pickThrough(hitKinds, inTransit);
    return i < 0 ? null : hitRoots[i];
  }
  const hitRoots = [], hitKinds = [];
  const inTransit = (i) => !!hitRoots[i].userData.inTransit?.();

  function setPointer(point) {
    // (a finger that lifted: the sleeve it lifted stays up until the next tap, a drag elsewhere, or the time-out)
    if (!point) { pointer.active = false; if (!touchLift || hovered !== touchLift.root) setHovered(null); return; }
    const rect = canvas.getBoundingClientRect();
    pointer.x = point.x; pointer.y = point.y; pointer.type = point.type || "mouse";
    pointer.nx = ((point.x - rect.left) / rect.width) * 2 - 1;
    pointer.ny = -((point.y - rect.top) / rect.height) * 2 + 1;
    pointer.active = true; pointer.dirty = true;
    // the mouse / a finger takes over from the keyboard browser: its highlight goes (the card keeps its place for the keyboard)
    if (keyRoot) { keyRoot = null; if (keyRing) keyRing.visible = false; }
  }

  function setHovered(root, at = null) {
    if (hovered === root) return;
    hovered = root;
    // a sleeve that can be pulled out shows an open hand (it can be taken); anything else, the pointing hand
    const pull = root && (root.userData.pick.kind === "project" || root.userData.pick.kind === "music");
    canvas.style.cursor = root && aim === "pointer" ? (pull ? "grab" : "pointer") : "";
    let x = pointer.x, y = pointer.y;
    if (aim === "center" || at) { const rect = canvas.getBoundingClientRect(); x = rect.left + rect.width / 2; y = rect.top + rect.height / 2; }
    onHover(root ? { ...root.userData.pick, x, y, aim, touch: !!touchLift && touchLift.root === root, keyboard: !!at } : null);
    if (root && (root.userData.pick.kind === "project" || root.userData.pick.kind === "music" || root.userData.pick.kind === "app")) onSound("hover");
  }

  // Phase 16, touch: the sleeve's "hover" on a phone. A first tap on a sleeve (or a press held still ~0.3 s) lifts it with the warm glow
  // and names it ("tap again to pull it out"); a second tap on it pulls it out. A tap elsewhere, a look-around drag over something else or
  // a few seconds without touching put it down. So looking round or scrolling never pulls a record out by accident.
  const TOUCH_LIFT = { hold: 300, keep: 6000, slop: 10 };
  let touchLift = null;            // { root, at (ms), fresh: lifted by the press that is still ending (its own tap must not pull it) }
  let press = null;                // { id, x, y, timer }
  const liftable = (root) => !!root && (root.userData.pick.kind === "project" || root.userData.pick.kind === "music");
  function liftByTouch(root, fresh) {
    touchLift = { root, at: performance.now(), fresh };
    hovered = null;                // re-announce (the label switches to the touch wording)
    setHovered(root);
  }
  function dropTouchLift() {
    if (!touchLift) return;
    const root = touchLift.root;
    touchLift = null;
    if (hovered === root && !pointer.active) setHovered(null);
  }
  function cancelPress() { if (press) { clearTimeout(press.timer); press = null; } }

  let lastTap = 0, lastTouchUp = -1e9;
  function handleTap(point) {
    if (!active || held) return;
    lastTap = performance.now();
    setPointer(point);
    const root = pick();
    if (point.type === "touch" && liftable(root)) {
      if (touchLift && touchLift.root === root && hovered === root) {
        if (touchLift.fresh) { touchLift.fresh = false; return; }     // the end of the press that lifted it
        touchLift = null;
        activate(root);
        return;
      }
      liftByTouch(root, false);
      return;
    }
    dropTouchLift();
    if (root) activate(root);
    else advanceTalk();
  }

  function handleClick(event) {
    if (event.button !== 0 || !active || held) return;
    if (performance.now() - lastTap < 600) return; // the click synthesized after a touch tap: already handled
    // (phase 16) any click a finger made (a press held to lift a sleeve ends in one): touch goes through handleTap only
    if (event.pointerType === "touch" || performance.now() - lastTouchUp < 800) return;
    // pointer locked (walking): the crosshair is the pointer
    if (document.pointerLockElement === canvas) { const root = hovered || pick(); if (root) activate(root); else advanceTalk(); return; }
    setAim("pointer");
    setPointer({ x: event.clientX, y: event.clientY, type: "mouse" });
    const root = pick();
    if (root) activate(root);
    else if (!advanceTalk()) onEmptyClick?.(event);   // walking: a click on empty canvas engages mouse look (or moves a conversation on)
  }
  // E / Enter while walking: exactly what a click does on the aimed object (or, aiming at nothing, moves a conversation on). Returns
  // whether something was activated.
  function activateAimed() {
    if (!active || held) return false;
    const root = hovered || pick();
    if (root) { activate(root, { keyboard: true }); return true; }
    return advanceTalk();
  }
  function setAim(mode) {
    const next = mode === "center" ? "center" : "pointer";
    if (next === aim) return;
    aim = next;
    pointer.dirty = true; pickTimer = 1;
    setHovered(null);
  }

  function activate(root, opts = {}) {
    const info = root.userData.pick;
    if (talkRoot && root !== talkRoot) closeTalk();
    if (info.kind === "customer") {
      // a customer: talk (the handle opens the conversation, or moves it on when it is already open)
      if (root.userData.talk) { talkRoot = root; root.userData.talk.open(); setHovered(null); pointer.dirty = true; }
      return;
    }
    if (info.kind === "project" || info.kind === "music") {
      const record = recordByGroup.get(root);
      if (record) present(root, record, opts);
    } else if (info.kind === "app") present(root, null, opts);
    else { onSound("click"); onSelect(info, root); }
  }

  canvas.addEventListener("click", handleClick);

  // ------------------------------------------------------------------------------------------
  // presentation (held object), phase 14
  //  A record-core.js machine per object in hand drives four channels; this turns them into poses:
  //  - carry 0..P: the sleeve tilts toward the visitor (a finger hooks its top) and rises straight out of its slot; the sleeves behind it
  //    part and settle (records.js createNudge); its slot shadow fades
  //  - carry P..1: an arc from above the slot to the hands, with a slight paper wobble, settling with a small sway
  //  - in hand: it faces the camera inside the part of the screen the interface leaves free (setScreenShift insets), follows the pointer
  //    with a gentle tilt, pans when zoomed (wheel / pinch); flip = a real half turn (the thickness, spine and open edge show), dragged
  //    or swiped by hand; open = the disc slides out of the open edge, rolling a little, then the liner notes unfold beside it (the UI)
  //  - the way back runs the same path in reverse, down into exactly its slot
  // ------------------------------------------------------------------------------------------
  const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), tmpE = new THREE.Euler();
  const camFwd = new THREE.Vector3(), camRight = new THREE.Vector3(), camUp = new THREE.Vector3();
  const handPos = new THREE.Vector3(), handQ = new THREE.Quaternion();
  const ctrl = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), X_AXIS = new THREE.Vector3(1, 0, 0);
  const S = SLEEVE.size;
  const LIFT = S * .68;                      // how far a record rises out of its slot before it flies
  let insets = { left: 0, right: 0, top: 0, bottom: 120 };   // css px the interface covers (record-dock.js keeps it current)
  let drag = null;
  const pointers = new Map();
  let pinch = null;
  let panX = 0, panY = 0;                    // touch pan when zoomed (-1..1, like the mouse tilt)
  const slotShadows = createSlotShadows(records);
  if (slotShadows.mesh.geometry.index && slotShadows.mesh.geometry.index.count) scene.add(slotShadows.mesh);
  const filler = () => fillerSystems[0] || null;
  let timeScale = 1;                         // debug / shots only (world._debug.interaction.setTimeScale): slow the handling down

  function present(root, record, { keyboard = false } = {}) {
    if (held || destroyed) return;
    look.setPointerLock(true);
    look.setZoom?.(look.getHome().fov);
    setHovered(null);
    const home = root.userData.home;
    const homeUp = new THREE.Vector3(0, 1, 0).applyQuaternion(home.quaternion);
    const machine = createRecordMachine({ reduced: reducedMotion, canFlip: !!record, canOpen: !!record });
    const pulledPos = record
      ? home.position.clone().addScaledVector(homeUp, LIFT)
      : home.position.clone().add(new THREE.Vector3(0, .015, .14).applyQuaternion(home.quaternion));
    const pulledQ = record ? home.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X_AXIS, .14)) : home.quaternion.clone();
    let nudge = null;
    if (record && !reducedMotion) {
      const col = filler()?.findColumn(home.position.x, home.position.z);
      if (col) nudge = filler().createNudge(col, 3);
    }
    held = {
      root, record, kind: root.userData.pick.kind, id: root.userData.pick.id, machine, homeUp, pulledPos, pulledQ, nudge,
      phase: "bin", settle: 0, tiltX: 0, tiltY: 0, time: 0, keyboard, hiTimer: 0
    };
    if (record) {
      ensureRecordDetail(record, getLanguage(), quality);
      // the crates' baked light volume darkens a sleeve's faces pressed against the stack (shop.js patchVolumeMaterial): out of the bin,
      // both faces are in the open
      for (const mat of [record.frontMat, record.backMat]) {
        const e = mat.userData.volExposed;
        if (e) { mat.userData.volExposedHome ??= e.clone(); e.set(1, 1); }
      }
    }
    root.userData.hover = 0;
    root.position.copy(home.position); root.quaternion.copy(home.quaternion); root.scale.copy(home.scale);
    machine.take();
    fx()?.setFocus?.(presentationDistance(0));
    notify();
  }

  // the distance at which the object in hand fills the free part of the screen, and that part's centre (camera-plane offsets at 1 m)
  const view = { dist: .5, ox: 0, oy: 0, tanV: .5, tanH: .8 };
  function frame(open) {
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(1, rect.width), H = Math.max(1, rect.height);
    const x0 = Math.min(insets.left, W * .5), x1 = Math.max(W - insets.right, x0 + W * .35);
    const y0 = Math.min(insets.top, H * .5), y1 = Math.max(H - insets.bottom, y0 + H * .3);
    const fracW = (x1 - x0) / W, fracH = (y1 - y0) / H;
    const tanV = Math.tan(THREE.MathUtils.degToRad(look.getHome().fov) / 2), tanH = tanV * camera.aspect;
    const objW = held.record ? S * (1 + SLEEVE.slide * open) : .3, objH = held.record ? S : .38;
    const dist = Math.max(objH / (2 * tanV * fracH * .8), objW / (2 * tanH * fracW * .82), .4);
    view.dist = dist; view.tanV = tanV; view.tanH = tanH;
    view.ox = (((x0 + x1) / 2) / W * 2 - 1) * tanH * dist;
    view.oy = -(((y0 + y1) / 2) / H * 2 - 1) * tanV * dist;
    return view;
  }
  function presentationDistance(open) { return held ? frame(open).dist : .6; }

  function flipAngle(f, dragging) {
    if (dragging) return Math.PI * f;
    const a = Math.abs(f), sgn = f < 0 ? -1 : 1;
    return sgn * Math.PI * (a <= 1 ? easeInOut(a) : a);
  }

  // the pose in the hands (handPos / handQ), recomputed every frame from the camera (frozen while something is held)
  function computeHand() {
    const h = held, s = h.machine.state;
    camera.updateMatrixWorld();
    camFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const open = h.record ? easeInOut(clamp01((s.open - .05) / .95)) : 0;
    const v = frame(open);
    // zoomed in (wheel / pinch): the record is magnified around the screen centre; the pointer (or a finger) pans across it
    const zoom = clamp01(1 - camera.fov / look.getHome().fov);
    const px = pointer.type === "mouse" ? h.tiltX : panX, py = pointer.type === "mouse" ? h.tiltY : panY;
    const panK = Math.min(1, zoom * 2.2);
    const pairShift = h.record ? -SLEEVE.slide * S * open / 2 : 0;
    const fa = Math.abs(s.flip), turning = Math.sin(Math.PI * Math.min(1, fa));
    handPos.copy(camera.position).addScaledVector(camFwd, v.dist)
      .addScaledVector(camRight, v.ox + pairShift - px * panK * v.tanH * v.dist * .8)
      .addScaledVector(camUp, v.oy + .008 + py * panK * v.tanV * v.dist * .8 + turning * .012);
    const still = 1 - panK;
    tmpE.set(py * .075 * still + turning * .16 + Math.sin(h.time * 13) * .045 * h.settle, flipAngle(s.flip, s.dragging) - px * .11 * still + open * .12, 0, "YXZ");
    handQ.copy(camera.quaternion).multiply(tmpQ2.setFromEuler(tmpE));
  }

  function updateHeld(dt) {
    const h = held, m = h.machine, s = m.state, root = h.root, home = root.userData.home;
    h.time += dt;
    m.update(dt * timeScale);
    for (const e of m.drain()) onMachineEvent(typeof e === "string" ? e : e.name);
    if (!held) return;
    h.settle *= Math.exp(-4.5 * dt);
    computeHand();
    const P = m.P, carry = s.carry;
    if (carry <= P) {
      // in / out of the slot
      const u = P > 0 ? carry / P : 1;
      const tilt = easeOut(clamp01(u / .3)) * .14 * (h.record ? 1 : 0);
      const rise = easeInOut(clamp01((u - .12) / .88));
      root.position.copy(home.position).lerp(h.pulledPos, rise);
      root.quaternion.copy(home.quaternion).multiply(tmpQ.setFromAxisAngle(X_AXIS, tilt));
      root.scale.copy(home.scale);
      h.nudge?.update(u > 0 && u < 1 ? Math.pow(Math.sin(Math.PI * u), .8) : 0, dt);
    } else if (carry < 1) {
      // the arc between the slot and the hands (the same curve both ways)
      const t = (carry - P) / (1 - P), e = easeInOut(t);
      ctrl.copy(h.pulledPos).lerp(handPos, .45); ctrl.y += .2;
      const a = 1 - e;
      root.position.copy(h.pulledPos).multiplyScalar(a * a).addScaledVector(ctrl, 2 * a * e).addScaledVector(handPos, e * e);
      root.quaternion.slerpQuaternions(h.pulledQ, handQ, easeInOut(clamp01(t * 1.12)));
      if (!reducedMotion) {
        const env = Math.sin(Math.PI * t);
        tmpE.set(.1 * env * Math.sin(t * Math.PI * 2.6 + .4), 0, .06 * env * Math.sin(t * Math.PI * 3.4), "XYZ");
        root.quaternion.multiply(tmpQ.setFromEuler(tmpE));
      }
      root.scale.lerpVectors(home.scale, ONE, e);
      h.nudge?.update(0, dt);
    } else {
      // in hand: follow the hand pose (a short smoothing, so a drag or a flip reads as a hand, not a snap)
      const k = s.dragging ? 1 - Math.exp(-30 * dt) : 1 - Math.exp(-16 * dt);
      root.position.lerp(handPos, k);
      root.quaternion.slerp(handQ, k);
      root.scale.copy(ONE);
      h.nudge?.update(0, dt);
      fx()?.setFocus?.(root.position.distanceTo(camera.position));
    }
    // the disc
    if (h.record) {
      const open = easeInOut(clamp01((s.open - .05) / .95));
      setRecordInterior(h.record, s.open > 0);
      h.record.disc.position.x = h.record.discHome.x + SLEEVE.slide * S * open;
      h.record.disc.rotation.z = -open * 1.15;
      slotShadows.set(h.record, 1 - clamp01(carry / P * 1.6));
    }
    const ph = m.phase();
    if (ph !== h.phase) { h.phase = ph; notify(); }
    const hold = easeOut(clamp01((carry - P * .5) / (1 - P * .5)));
    // printed paper under the reading lamp: the faces in hand stay readable whatever the shop's light does behind the visitor
    if (h.record) { h.record.frontMat.emissive.setScalar(.1 * hold); h.record.backMat.emissive.setScalar(.3 * hold); }
    fx()?.setDof?.(hold);
    onHold?.(hold);
  }

  // phase 18: the shop sees the visitor's records come out of their bins and go back (people.js: the shopkeeper looks over); the window event
  // "sidea:record" { action: "pull" | "back", x, z } (the bin's place on the floor)
  const recordAt = new THREE.Vector3();
  function tellShop(action, root) {
    try {
      recordAt.copy(root.userData.home.position);
      root.parent?.localToWorld(recordAt);
      globalThis.dispatchEvent?.(new CustomEvent("sidea:record", { detail: { action, x: recordAt.x, z: recordAt.z } }));
    } catch { /* no DOM (tests) */ }
  }
  function onMachineEvent(name) {
    const h = held;
    const rec = !!h.record;
    switch (name) {
      case "take": onSound(rec ? "crate-flip" : "click"); break;
      case "lifted": if (rec) { onSound("vinyl-pull"); tellShop("pull", h.root); } break;
      case "in-hand":
        h.settle = reducedMotion ? 0 : 1;
        // a sharper verso for the record in hand (drawn after it has landed, so the flight never hitches)
        if (rec) { clearTimeout(h.hiTimer); h.hiTimer = setTimeout(() => { if (held === h && h.record) { try { ensureRecordHiBack(h.record, getLanguage(), quality); } catch (error) { console.warn("verso", error); } } }, 120); }
        notify(); break;
      case "flip": onSound("flip"); notify(); break;
      case "side": notify(); break;
      case "open": onSound("sleeve-open"); notify(); break;
      case "disc-out": onSound("disc-slide"); break;
      case "opened": case "revealed": case "closed": notify(); break;
      case "close": onSound("sleeve-close"); notify(); break;
      case "back": look.setPointerLock(false); look.setZoom?.(look.getHome().fov); notify(); break;
      case "over-slot": onSound(rec ? "vinyl-return" : "click"); break;
      case "in-slot": {
        const root = h.root, home = root.userData.home;
        root.position.copy(home.position); root.quaternion.copy(home.quaternion); root.scale.copy(home.scale);
        if (rec) {
          clearTimeout(h.hiTimer);
          dropRecordHiBack(h.record);
          h.record.disc.position.copy(h.record.discHome); h.record.disc.rotation.z = 0; setRecordInterior(h.record, false);
          slotShadows.set(h.record, 1);
          for (const mat of [h.record.frontMat, h.record.backMat]) if (mat.userData.volExposedHome) mat.userData.volExposed.copy(mat.userData.volExposedHome);
          h.record.frontMat.emissive.setScalar(0); h.record.backMat.emissive.setScalar(0);
        }
        h.nudge?.reset();
        if (rec) { onSound("sleeve-rustle"); tellShop("back", root); }
        // the landing: a short tactile settle in the slot (the hover loop plays it; not under reduced motion)
        root.userData.hover = 0;
        root.userData.settleT = reducedMotion || !rec ? 0 : SETTLE;
        held = null; drag = null; pinch = null; pointers.clear(); panX = panY = 0;
        canvas.style.cursor = "";
        fx()?.setDof?.(0);
        onHold?.(0);
        look.setPointerLock(false);
        notify();
        break;
      }
      default: break;
    }
  }

  function notify() {
    if (!held) { onHeldChange(null); return; }
    const m = held.machine, s = m.state;
    onHeldChange({
      kind: held.kind, id: held.id, state: m.phase(), side: m.side(), flipped: s.flipTarget !== 0, open: s.openTarget === 1,
      revealed: s.reveal >= 1, inHand: s.carry >= 1 && s.carryTarget === 1, canFlip: !!held.record, canOpen: !!held.record, keyboard: held.keyboard
    });
  }

  function flip(dir = 1) { if (held) held.machine.flip(dir); }
  function toggleOpen() { if (held) held.machine.toggleOpen(); }
  function setOpen(on) { if (held) held.machine.setOpen(on); }
  function next() { return held ? held.machine.next() : false; }
  function release() { if (held) held.machine.back(); }
  function refreshLanguage() {
    if (held && held.record) {
      held.record.detailLang = null;
      ensureRecordDetail(held.record, getLanguage(), quality);
      if (held.record.hiBack) ensureRecordHiBack(held.record, getLanguage(), quality);
    }
  }

  // ---- hands on the object: drag / swipe to turn it, tap or click it to open / close, pinch to zoom, drag to pan when zoomed
  const overHeld = (x, y) => {
    if (!held) return false;
    const rect = canvas.getBoundingClientRect();
    ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera); raycaster.far = 40;
    return raycaster.intersectObject(held.root, true).length > 0;
  };
  function onDown(event) {
    if (!held && active && event.pointerType === "touch") {
      // a press held still on a sleeve lifts it (the touch hover); moving the finger (looking round) cancels it
      cancelPress();
      if (touchLift) touchLift.fresh = false;
      const x = event.clientX, y = event.clientY;
      press = { id: event.pointerId, x, y, timer: setTimeout(() => {
        if (!press || held || !active) return;
        press = null;
        setPointer({ x, y, type: "touch" });
        const root = pick();
        if (liftable(root)) liftByTouch(root, true);
      }, TOUCH_LIFT.hold) };
      return;
    }
    if (!held || held.machine.state.carry < 1 || held.machine.state.carryTarget !== 1 || event.button > 0) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, fov: look.getTargetFov?.() ?? camera.fov };
      if (drag?.mode === "turn") held.machine.dragEnd(0);
      drag = null;
      return;
    }
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, t: performance.now(), moved: 0, mode: null, vel: 0, lastX: event.clientX, lastT: performance.now(), panX, panY };
    canvas.setPointerCapture?.(event.pointerId);
  }
  function onMove(event) {
    // a finger that moves is looking round: no lift, and a sleeve lifted before is put down
    if (press && press.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > TOUCH_LIFT.slop) { cancelPress(); dropTouchLift(); }
    if (!held) return;
    const rect = canvas.getBoundingClientRect();
    if (event.pointerType === "mouse") {
      pointer.type = "mouse";
      held.tiltX = THREE.MathUtils.clamp(((event.clientX - rect.left) / rect.width - .5) * 2, -1, 1);
      held.tiltY = THREE.MathUtils.clamp(((event.clientY - rect.top) / rect.height - .5) * 2, -1, 1);
      if (!drag && held.machine.state.carry >= 1) canvas.style.cursor = overHeld(event.clientX, event.clientY) && held.record ? "grab" : "";
    } else pointer.type = event.pointerType || "touch";
    if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      look.setZoom?.(pinch.fov * pinch.d / d);
      return;
    }
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
    if (!drag.mode && drag.moved > 8) {
      const zoomed = camera.fov < look.getHome().fov * .9;
      if (zoomed && event.pointerType !== "mouse") drag.mode = "pan";
      else if (Math.abs(dx) >= Math.abs(dy) * .8 && held.machine.dragStart()) { drag.mode = "turn"; canvas.style.cursor = "grabbing"; }
      else drag.mode = "none";
    }
    const turnPx = Math.max(160, Math.min(rect.width, rect.height) * .42);
    if (drag.mode === "turn") {
      held.machine.dragTo(dx / turnPx);
      const now = performance.now(), ddt = Math.max(1, now - drag.lastT) / 1000;
      drag.vel = drag.vel * .6 + ((event.clientX - drag.lastX) / turnPx / ddt) * .4;
      drag.lastX = event.clientX; drag.lastT = now;
    } else if (drag.mode === "pan") {
      panX = THREE.MathUtils.clamp(drag.panX - dx / (rect.width * .5), -1, 1);
      panY = THREE.MathUtils.clamp(drag.panY - dy / (rect.height * .5), -1, 1);
    }
  }
  function onUp(event) {
    if (event.pointerType === "touch") lastTouchUp = performance.now();
    if (press && press.id === event.pointerId) cancelPress();
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!drag || drag.id !== event.pointerId) return;
    canvas.releasePointerCapture?.(event.pointerId);
    const d = drag; drag = null;
    if (!held) return;
    if (d.mode === "turn") { held.machine.dragEnd(performance.now() - d.lastT > 120 ? 0 : d.vel); canvas.style.cursor = "grab"; return; }
    // a tap / click on the record opens or closes it (a tap beside it does nothing: the dock puts it back)
    if (!d.mode && d.moved < 8 && performance.now() - d.t < 450 && held.record && overHeld(event.clientX, event.clientY)) held.machine.toggleOpen();
  }
  function onCancel(event) {
    if (press && press.id === event.pointerId) cancelPress();
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && drag.id === event.pointerId) { if (drag.mode === "turn") held?.machine.dragEnd(0); drag = null; }
  }
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);

  // ------------------------------------------------------------------------------------------
  // per-frame
  // ------------------------------------------------------------------------------------------
  const up = new THREE.Vector3(0, 1, 0);
  const SETTLE = .55;     // s: a sleeve settling back into its slot
  function update(dt, elapsed) {
    if (destroyed) return;
    pickTimer += dt;
    if (touchLift && (held || !active || performance.now() - touchLift.at > TOUCH_LIFT.keep || (hovered !== touchLift.root && !touchLift.fresh))) dropTouchLift();
    if (active && !held && !keyRoot && (pointer.active || aim === "center") && (pointer.dirty || pickTimer > (aim === "center" ? .08 : .12))) {
      pickTimer = 0; pointer.dirty = false;
      // ... but shows no prompt on their face while the bubble is up (E / click anywhere moves the conversation on)
      const root = pick();
      setHovered(root && root === talkRoot && talkOpen() ? null : root);
    }
    // pulses (AI recommendations)
    for (let i = pulses.length - 1; i >= 0; i--) { pulses[i].time -= dt; if (pulses[i].time <= 0) pulses.splice(i, 1); }
    // hover animation
    for (const root of pickRoots) {
      if (held && held.root === root) continue;
      const hot = root === hovered ? 1 : 0;
      const pulse = pulses.find((p) => p.root === root);
      const target = Math.max(hot, pulse ? .5 + .5 * Math.sin(elapsed * 6) : 0);
      const u = root.userData;
      u.hover += (target - u.hover) * (1 - Math.exp(-12 * dt));
      const settling = u.settleT > 0;
      if (u.hover < .001 && target === 0 && !settling) {
        if (u.hovering) {
          root.position.copy(u.home.position); root.scale.copy(u.home.scale); root.quaternion.copy(u.home.quaternion); u.hovering = false;
          const rec = recordByGroup.get(root);
          if (rec) rec.frontMat.emissive.setScalar(0);
        }
        continue;
      }
      u.hovering = true;
      const kind = u.pick.kind;
      if (kind === "customer") continue;      // the customers' pick proxies walk with them: no hover reaction
      root.position.copy(u.home.position);
      root.scale.copy(u.home.scale);
      if (kind === "project" || kind === "music") {
        // phase 15, a sleeve you can take: it rises a little out of the stack and leans towards you (a finger behind it), and its
        // cover warms as if it caught the light (paper glow, not an outline). Put back, it settles: a small dip and a wobble.
        let lift = .032 * u.hover, lean = reducedMotion ? 0 : .07 * u.hover;
        if (settling) {
          const t = SETTLE - u.settleT;
          u.settleT = Math.max(0, u.settleT - dt);
          const decay = Math.exp(-8.5 * t);
          lift -= .007 * decay * Math.cos(t * 27);
          lean += .05 * decay * Math.sin(t * 23);
        }
        tmpV.copy(up).applyQuaternion(u.home.quaternion).multiplyScalar(lift);
        root.position.add(tmpV);
        // the lean pivots on the sleeve's bottom edge (it stands in the crate: the top comes forward, the bottom stays put)
        tmpV.set(0, -S / 2, 0); tmpV2.copy(tmpV).applyAxisAngle(X_AXIS, lean);
        root.position.add(tmpV.sub(tmpV2).applyQuaternion(u.home.quaternion));
        root.quaternion.copy(u.home.quaternion).multiply(tmpQ.setFromAxisAngle(X_AXIS, lean));
        root.scale.multiplyScalar(1 + .02 * u.hover);
        const rec = recordByGroup.get(root);
        if (rec) rec.frontMat.emissive.setRGB(.24 * u.hover, .21 * u.hover, .15 * u.hover);
      } else if (kind === "app") {
        tmpV.set(0, 0, 1).applyQuaternion(u.home.quaternion).multiplyScalar(.045 * u.hover);
        root.position.add(tmpV);
      } else if (kind === "poster") {
        root.scale.multiplyScalar(1 + .025 * u.hover);
      } else if (u.hoverLift) {
        root.position.y += .012 * u.hover;
        root.scale.multiplyScalar(1 + .03 * u.hover);
      } else if (kind === "secret" || kind === "turntable" || kind === "about" || kind === "story") {
        root.scale.multiplyScalar(1 + .035 * u.hover);
      }
    }
    if (held) updateHeld(dt);
    updateMarkers(elapsed);
    updateKeyRing(elapsed);
  }

  // ------------------------------------------------------------------------------------------
  // Phase 21 (brief §19): keyboard browsing in the fixed view. src/ui/keynav.js drives it (arrows choose, Enter acts, Esc leaves): the
  // focused object gets its hover reaction, a ring drawn in the scene and the camera turned to it (at once with reduced motion), and
  // Enter does exactly what a click on it does. The page receives this API through a window event ("sidea:keynav"), like the talk lines.
  // ------------------------------------------------------------------------------------------
  let keyRoot = null;
  let keyRing = null;
  const keyCenter = new THREE.Vector3();
  const keyBox = new THREE.Box3();
  function ringTexture() {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d");
    // a sun-yellow ring on an ink edge: it reads on the warm walls and on the dark crates alike
    g.lineWidth = 14; g.strokeStyle = "#16182b"; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 7; g.strokeStyle = "#ffd34d"; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  function placeKeyRing(root) {
    if (!keyRing) {
      keyRing = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture(), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      keyRing.renderOrder = 21; keyRing.userData.isMarker = true; keyRing.visible = false;
      scene.add(keyRing);
    }
    keyBox.setFromObject(root);
    keyBox.getCenter(keyCenter);
    // round the object, and never smaller than ~6 % of the view's height (a sleeve across the shop still gets a ring that reads)
    const fit = keyBox.isEmpty() ? .3 : Math.min(1.4, keyBox.getSize(tmpV).length() * .62);
    const size = Math.max(fit, keyCenter.distanceTo(camera.position) * .075);
    keyRing.position.copy(keyCenter);
    keyRing.scale.setScalar(size);
    keyRing.userData.base = size;
  }
  function updateKeyRing(time) {
    if (!keyRing) return;
    keyRing.visible = !!keyRoot && active && !held;
    if (keyRing.visible && !reducedMotion) keyRing.scale.setScalar(keyRing.userData.base * (1 + .04 * Math.sin(time * 4)));
  }
  const keyFov = (kind) => (kind === "shopkeeper" ? 30 : kind === "poster" || kind === "about" ? 44 : 40);
  const keyNav = {
    /** Whether the browser can run now (in the shop, nothing in hand, no panel open). */
    available: () => active && !held && !destroyed,
    /** The objects, grouped and in reading order (left to right from where the visitor looks). */
    list() {
      // (always as seen from the view's home direction, so the order does not change with where the visitor happens to look)
      const eye = camera.getWorldPosition(new THREE.Vector3());
      const home = look?.getHome?.();
      const dir = home && Number.isFinite(home.yaw) ? { x: -Math.sin(home.yaw), z: -Math.cos(home.yaw) } : camera.getWorldDirection(new THREE.Vector3());
      const items = [];
      for (const root of pickRoots) {
        const info = root.userData.pick;
        if (!info || !isBrowsable(info.kind)) continue;
        let visible = true;
        root.traverseAncestors((a) => { if (!a.visible) visible = false; });
        if (!visible || !root.visible) continue;
        const p = root.getWorldPosition(new THREE.Vector3());
        items.push({ kind: info.kind, id: info.id, x: p.x, z: p.z });
      }
      return orderHotspots(items, { x: eye.x, z: eye.z }, { x: dir.x, z: dir.z }).map((g) => ({ group: g.group, items: g.items.map(({ kind, id }) => ({ kind, id })) }));
    },
    /** Highlight one object and turn the camera to it. */
    focus(kind, id) {
      if (!keyNav.available()) return false;
      const root = pickRoots.find((r) => r.userData.pick && r.userData.pick.id === id && r.userData.pick.kind === kind);
      if (!root) return false;
      keyRoot = root;
      placeKeyRing(root);
      hovered = null; setHovered(root, keyCenter);
      canvas.dispatchEvent(new CustomEvent("sidea:frame", { detail: { point: { x: keyCenter.x, y: keyCenter.y, z: keyCenter.z }, fov: keyFov(kind), hold: 3600, instant: !!reducedMotion } }));
      return true;
    },
    /** Enter / Space: what a click on the focused object does. */
    activate() {
      if (!keyRoot || !keyNav.available()) return false;
      const root = keyRoot;
      activate(root, { keyboard: true });
      return true;
    },
    current: () => (keyRoot ? { ...keyRoot.userData.pick } : null),
    /** Leave: the highlight goes; `recenter` brings the view home (Esc), otherwise it stays where it is and the mouse has it back. */
    clear({ recenter = false } = {}) {
      const had = !!keyRoot;
      keyRoot = null;
      if (keyRing) keyRing.visible = false;
      if (had) { setHovered(null); pointer.dirty = true; }
      if (recenter) canvas.dispatchEvent(new CustomEvent("sidea:frame-home", { detail: { instant: !!reducedMotion } }));
      else if (had) canvas.dispatchEvent(new CustomEvent("sidea:frame-release"));
    }
  };
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("sidea:keynav", { detail: keyNav }));

  return {
    update,
    setPointer,
    handleTap,
    keyNav,
    setActive(v) { active = !!v; if (!active) { setHovered(null); closeTalk(); } },   // (a panel / the chat: the ring hides, the key focus stays)
    /** The conversation with a customer: open? (phase 10) */
    isTalking: () => talkOpen(),
    closeTalk,
    setAim, getAim: () => aim, activateAimed,
    getHovered: () => (hovered ? { ...hovered.userData.pick } : null),
    present: (id, opts) => { const root = pickRoots.find((r) => r.userData.pick && r.userData.pick.id === id && (r.userData.pick.kind === "project" || r.userData.pick.kind === "music" || r.userData.pick.kind === "app")); if (root && !held) activate(root, opts); return !!root; },
    flip, toggleOpen, setOpen, next, release, refreshLanguage,
    isHeld: () => !!held,
    getHeld: () => (held ? { kind: held.kind, id: held.id, state: held.machine.phase(), side: held.machine.side(), flipped: held.machine.state.flipTarget !== 0, open: held.machine.state.openTarget === 1, revealed: held.machine.state.reveal >= 1 } : null),
    setTimeScale(k) { timeScale = Math.max(0, +k || 0); },
    /** debug / tests: the channels of the record in hand */
    getHeldState: () => (held ? { ...held.machine.state, phase: held.machine.phase() } : null),
    setHints(v) { hints = !!v; },
    // the part of the screen the interface covers, in css px ({ left, right, top, bottom }; a bare number is the old sideways shift)
    setScreenShift(v) {
      if (v && typeof v === "object") insets = { left: +v.left || 0, right: +v.right || 0, top: +v.top || 0, bottom: +v.bottom || 0 };
      else insets = { ...insets, right: v < 0 ? canvas.clientWidth * -v * 2 : 0 };
    },
    pulse(kind, id, seconds = 5) {
      const root = pickRoots.find((r) => r.userData.pick && r.userData.pick.id === id && (!kind || r.userData.pick.kind === kind));
      if (!root) return null;
      pulses.push({ root, time: seconds });
      return root;
    },
    findRoot(kind, id) { return pickRoots.find((r) => r.userData.pick && r.userData.pick.id === id && (!kind || r.userData.pick.kind === kind)) || null; },
    destroy() {
      cancelPress();
      destroyed = true;
      canvas.removeEventListener("click", handleClick);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      slotShadows.mesh.removeFromParent(); slotShadows.dispose();
      for (const m of markers.values()) { m.material.dispose(); m.removeFromParent(); }
      if (keyRing) { keyRing.material.map.dispose(); keyRing.material.dispose(); keyRing.removeFromParent(); }
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("sidea:keynav", { detail: null }));
    }
  };
}
