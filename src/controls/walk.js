// First-person WALKING controls (desktop: fine pointer + keyboard). The fixed-position look controls (look.js) stay the touch / "fixed
// view" mode; world.js switches between the two.
//  - Move: WASD (QWERTY) = ZQSD (AZERTY): physical keys, so both layouts work with the same code; arrow up / down walk, arrow left /
//    right turn (keyboard-only visitors have no mouse), Page Up / Page Down look up / down, Home levels the view; Shift walks faster.
//  - Look: the mouse with pointer lock (a click on empty canvas engages it; Esc releases it and the world then opens the menu).
//  - Smooth acceleration / deceleration, a very subtle head-bob (none with reduced motion), collisions as a circle against the 2D
//    boxes of the shop (walk-core.js: slides along walls, never leaves the room, never crosses the counter).
//  - Programmatic glides: look at a point (recommendations, regions), or walk the camera up to a spot (the shopkeeper chat) and back.
// The pure maths lives in walk-core.js (tested under node).
import * as THREE from "three";
import { CAMERA, ROOM, FOOTPRINTS, COUNTER } from "../scene/layout.js";
import {
  WALK, actionForKey, axesFrom, wishVelocity, approachVelocity, approach, headBob, normalizeBoxes, roomBounds, fallbackColliders,
  moveCircle, nearestFree, pathClear, shortestTo, wrapAngle, bumperPads
} from "./walk-core.js";
import { createStepper, stepTick, surfaceAt, createDoorBell, doorTick } from "../audio/footsteps.js";
import { emitSound } from "../audio/sound-bus.js";

const clamp = THREE.MathUtils.clamp;
const easeInOut = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const UI_SELECTOR = "dialog, #mode-2d, #liner-panel, #assistant, #site-header, .record-dock, .perf-notice";
const LOOK_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "Space"]);

// Critically damped smoothing (same spring as look.js): returns [value, velocity].
function damp(current, target, velocity, smooth, dt) {
  const omega = 2 / Math.max(.0001, smooth);
  const x = omega * dt;
  const e = 1 / (1 + x + .48 * x * x + .235 * x * x * x);
  const change = current - target;
  const temp = (velocity + omega * change) * dt;
  return [target + (change + temp) * e, (velocity - omega * temp) * e];
}

export function createWalkControls({
  camera, canvas, reducedMotion = false,
  getColliders = () => null, getDynamicColliders = () => [],
  onInteract = () => {}, onEscape = () => {}, onState = () => {}
}) {
  const home = { yaw: 0, pitch: -.035, fov: CAMERA.fov };
  const R = WALK.radius;
  const bounds = roomBounds(ROOM, R);
  let boxes = [];
  let colliderSource = "layout";

  const pos = { x: CAMERA.position.x, z: CAMERA.position.z };
  let vel = { x: 0, z: 0 };
  let yaw = home.yaw, pitch = home.pitch, targetFov = home.fov;
  let turnVel = 0, pitchVel = 0, yawSpring = 0, pitchSpring = 0;
  let walked = 0, speedRatio = 0, lastAngular = 0;
  // phase 12: footsteps and the shop bell at the door (footsteps.js; played through the sound bus)
  const stepper = createStepper(), doorBell = createDoorBell();
  const keys = new Set();

  let enabled = false;      // the navigation mode is "walk"
  let active = false;       // inside the shop, intro finished
  const blockers = new Set(); // "ui" (a panel / dialog / menu / chat is open), "held" (a record in hand)
  let locked = false, expectUnlock = false, relockOnResume = false;
  let aim = "center";       // "center" = crosshair, "pointer" = the free mouse cursor (pointer not locked)
  let glide = null;         // { aimPoint?, yaw?, pitch?, fov, lift, shift, from?, to?, t, duration, hold, kind }
  let returnPose = null;    // where to go back to after a "restore" focus (the shopkeeper chat)
  let zoomedByGlide = false; // a glide changed the zoom: the next input from the visitor restores the home zoom
  let disposed = false;

  const blocked = () => blockers.size > 0;
  const canMove = () => enabled && active && !blocked() && !(glide && glide.to);

  function snapshot() { return { enabled, active, locked, aim, blocked: blocked(), colliders: colliderSource }; }
  let lastState = "";
  function report() {
    const s = snapshot();
    const key = JSON.stringify(s);
    if (key !== lastState) { lastState = key; onState(s); }
  }
  function setAim(mode) { if (aim !== mode) { aim = mode; report(); } }

  // ---- colliders --------------------------------------------------------------------------
  function refreshColliders() {
    let list = null;
    try { list = getColliders(); } catch (error) { console.warn("Colliders unavailable, using the floor plan.", error); }
    const given = normalizeBoxes(list);
    if (given.length) { boxes = given; colliderSource = "environment"; }
    else { boxes = fallbackColliders({ footprints: FOOTPRINTS, counter: COUNTER, room: ROOM }); colliderSource = "layout"; }
    // the staff side of the counter stays off-limits whatever the environment provides
    if (colliderSource === "environment") boxes.push(...fallbackColliders({ counter: COUNTER, room: ROOM }));
    // the soft bumper of the tall furniture (walk-core.js bumperPads: the named boxes only, so the floor plan's fallback has none)
    boxes = bumperPads(boxes, ROOM, R);
    return boxes;
  }
  function allBoxes() {
    let dyn = [];
    try { dyn = normalizeBoxes(getDynamicColliders()); } catch { dyn = []; }
    return dyn.length ? boxes.concat(dyn) : boxes;
  }

  // ---- pointer lock -----------------------------------------------------------------------
  function requestLock() {
    if (disposed || !enabled || !active || blocked() || locked || !canvas.requestPointerLock) return false;
    try {
      const result = canvas.requestPointerLock();
      if (result && typeof result.catch === "function") result.catch(() => {});
    } catch { return false; }
    return true;
  }
  function releaseLock() {
    if (document.pointerLockElement === canvas) { expectUnlock = true; try { document.exitPointerLock(); } catch { /* ignore */ } }
  }
  function onLockChange() {
    const now = document.pointerLockElement === canvas;
    if (now === locked) return;
    locked = now;
    if (locked) { setAim("center"); releaseLookGlide(); }
    else {
      keys.clear();
      if (expectUnlock) expectUnlock = false;
      // the visitor pressed Esc (or the browser took the lock away): the site's menu flow, as in the fixed view
      else if (enabled && active && !blocked()) onEscape();
    }
    report();
  }
  function onLockError() { expectUnlock = false; report(); }

  // ---- input ------------------------------------------------------------------------------
  function ignored(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return true;
    const target = event.target;
    const tag = target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return true;
    return !!target?.closest?.(UI_SELECTOR);
  }
  function onKeyDown(event) {
    if (disposed || !enabled || !active || ignored(event)) return;
    const action = actionForKey(event);
    if (!action) return;
    if (blocked()) return;
    if (action === "interact") {
      // Enter keeps its normal meaning on a focused control (button, link): only E, or Enter with nothing focused, interacts
      if (event.code !== "KeyE" && event.target && event.target !== document.body && event.target !== canvas) return;
      if (!event.repeat) { event.preventDefault(); onInteract(); }
      return;
    }
    if (action === "level") { lookTo({ pitch: home.pitch, yaw, fov: home.fov, hold: 0 }); event.preventDefault(); return; }
    keys.add(action);
    if (action !== "run") { releaseLookGlide(); if (!locked) setAim("center"); }
    if (LOOK_KEYS.has(event.code)) event.preventDefault();
  }
  function onKeyUp(event) {
    const action = actionForKey(event);
    if (action) keys.delete(action);
    if (event.key === "Shift") keys.delete("run");
  }
  function onMouseMove(event) {
    if (disposed || !enabled || !active) return;
    if (locked) {
      if (blocked() || (glide && glide.to)) return;
      // some browsers report a huge jump on the first event after locking: ignore outliers
      const mx = clamp(event.movementX || 0, -250, 250), my = clamp(event.movementY || 0, -250, 250);
      if (Math.abs(mx) + Math.abs(my) > 2) releaseLookGlide();
      const k = WALK.sensitivity * (camera.fov / home.fov);
      if (!glide) { yaw = wrapAngle(yaw - mx * k); pitch = clamp(pitch - my * k, -WALK.pitchDown, WALK.pitchUp); }
    } else if (event.target === canvas && Math.abs(event.movementX || 0) + Math.abs(event.movementY || 0) > 2) {
      setAim("pointer"); // the free cursor picks again (the existing pointer interaction)
    }
  }
  function onWheel(event) {
    if (disposed || !enabled || !active || blocked()) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1;
    releaseLookGlide();
    targetFov = clamp(targetFov + event.deltaY * unit * .03, CAMERA.zoomMinFov, CAMERA.zoomMaxFov);
  }
  function onBlur() { keys.clear(); }

  // ---- glides -----------------------------------------------------------------------------
  // The visitor takes over (mouse, keys): a programmatic look stops, and a framing zoom eases back to the normal view.
  function releaseLookGlide() {
    if (glide && glide.to) return;   // a walk-up glide finishes on its own
    glide = null;
    if (zoomedByGlide) { targetFov = home.fov; zoomedByGlide = false; }
  }
  function anglesTo(point, from, { fov, lift = 0, shift = 0 }) {
    const dx = point.x - from.x, dy = point.y - WALK.eye, dz = point.z - from.z;
    const fovRad = THREE.MathUtils.degToRad(fov);
    const hFov = 2 * Math.atan(Math.tan(fovRad / 2) * Math.max(.3, camera.aspect));
    return {
      yaw: Math.atan2(-dx, -dz) + shift * hFov,
      pitch: clamp(Math.atan2(dy, Math.hypot(dx, dz)) - lift * fovRad, -WALK.pitchDown, WALK.pitchUp)
    };
  }
  // turn (and zoom) toward fixed angles
  function lookTo({ yaw: y, pitch: p, fov = targetFov, hold = 0 }) {
    glide = { kind: "look", yaw: y, pitch: p, fov, hold, t: 1, duration: 0 };
  }
  // turn toward a world point from where the visitor stands (look.js semantics: fov, hold, lift, shift)
  function lookAtPoint(point, { fov = 44, hold = 3, lift = 0, shift = 0 } = {}) {
    glide = { kind: "look", aimPoint: point.clone(), fov, lift, shift, hold, t: 1, duration: 0 };
  }
  // Frame a subject: walk up to `spot` when the straight way there is free, otherwise frame it from here. `fov` was designed for the
  // fixed camera (`reference`, the entrance): it is rescaled by distance so the subject keeps the same size on screen.
  function focusOn(point, { fov = 40, reference = CAMERA.position, spot = null, lift = 0, shift = 0, hold = 4.5, restore = false } = {}) {
    if (restore && !returnPose) returnPose = { x: pos.x, z: pos.z, yaw, pitch, fov: targetFov };
    if (!restore) returnPose = null;
    let to = null;
    if (spot) {
      const all = allBoxes();
      const free = nearestFree(spot.x, spot.z, R, all, bounds);
      const far = Math.hypot(free.x - pos.x, free.z - pos.z);
      if (far > .3 && pathClear(pos.x, pos.z, free.x, free.z, R * .8, all, bounds)) to = free;
    }
    const at = to || pos;
    const refDist = Math.max(.5, Math.hypot(point.x - reference.x, point.y - reference.y, point.z - reference.z));
    const newDist = Math.max(.5, Math.hypot(point.x - at.x, point.y - WALK.eye, point.z - at.z));
    const framed = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) * refDist / newDist));
    const finalFov = clamp(framed, 8, CAMERA.zoomMaxFov);
    const distance = to ? Math.hypot(to.x - pos.x, to.z - pos.z) : 0;
    glide = {
      kind: to ? "move" : "look", aimPoint: point.clone(), fov: finalFov, lift, shift, hold,
      from: to ? { x: pos.x, z: pos.z } : null, to, t: 0,
      duration: to ? (reducedMotion ? .45 : clamp(.7 + distance * .34, .8, 2.4)) : 0
    };
    vel = { x: 0, z: 0 };
    return !!to;
  }
  // back to where the visitor was before a restore-focus
  function restoreFocus() {
    if (!returnPose) return false;
    const p = returnPose;
    returnPose = null;
    const distance = Math.hypot(p.x - pos.x, p.z - pos.z);
    glide = {
      kind: distance > .02 ? "move" : "look", yaw: p.yaw, pitch: p.pitch, fov: p.fov, hold: 0,
      from: { x: pos.x, z: pos.z }, to: distance > .02 ? { x: p.x, z: p.z } : null, t: 0,
      duration: distance > .02 ? (reducedMotion ? .45 : clamp(.7 + distance * .34, .8, 2.4)) : 0
    };
    return true;
  }

  function updateGlide(d) {
    const g = glide;
    if (g.to) {
      g.t = Math.min(1, g.t + d / Math.max(.001, g.duration));
      const e = easeInOut(g.t);
      const nx = g.from.x + (g.to.x - g.from.x) * e, nz = g.from.z + (g.to.z - g.from.z) * e;
      walked += Math.hypot(nx - pos.x, nz - pos.z);
      speedRatio = Math.hypot(nx - pos.x, nz - pos.z) / Math.max(1e-4, d) / WALK.speed;
      pos.x = nx; pos.z = nz;
    } else speedRatio = 0;
    let ty, tp;
    if (g.aimPoint) ({ yaw: ty, pitch: tp } = anglesTo(g.aimPoint, pos, g));
    else { ty = g.yaw; tp = g.pitch; }
    ty = shortestTo(yaw, ty);
    const smooth = reducedMotion ? .18 : .42;
    [yaw, yawSpring] = damp(yaw, ty, yawSpring, smooth, d);
    [pitch, pitchSpring] = damp(pitch, tp, pitchSpring, smooth, d);
    yaw = wrapAngle(yaw);
    if (g.fov !== undefined) { targetFov = g.fov; zoomedByGlide = Math.abs(g.fov - home.fov) > .5; }
    const settled = (!g.to || g.t >= 1) && Math.abs(wrapAngle(yaw - ty)) < .01 && Math.abs(pitch - tp) < .01;
    if (settled) {
      g.hold -= d;
      if (g.hold <= 0) { glide = null; yawSpring = pitchSpring = 0; }
    }
  }

  // ---- frame ------------------------------------------------------------------------------
  function update(dt) {
    if (disposed) return;
    const d = Math.min(dt, .05);
    const yaw0 = yaw, pitch0 = pitch;
    if (glide) updateGlide(d);
    if (!glide || !glide.to) {
      const axes = canMove() ? axesFrom(keys) : { forward: 0, strafe: 0, turn: 0, pitch: 0, run: false };
      turnVel = approach(turnVel, axes.turn * WALK.turnRate * (axes.run ? 1.35 : 1), WALK.turnAccel, d);
      pitchVel = approach(pitchVel, axes.pitch * WALK.pitchRate, WALK.turnAccel, d);
      if (Math.abs(turnVel) < 1e-4) turnVel = 0;
      if (Math.abs(pitchVel) < 1e-4) pitchVel = 0;
      if (!glide) {
        yaw = wrapAngle(yaw + turnVel * d);
        pitch = clamp(pitch + pitchVel * d, -WALK.pitchDown, WALK.pitchUp);
      }
      const wish = wishVelocity(axes, yaw);
      vel = approachVelocity(vel, wish, d);
      if (vel.x || vel.z) {
        const moved = moveCircle(pos, vel.x * d, vel.z * d, R, allBoxes(), bounds, undefined, d);
        const dx = moved.x - pos.x, dz = moved.z - pos.z;
        // against a wall only the sliding part of the motion survives: keep the velocity honest so stopping stays smooth
        if (moved.hit) vel = { x: dx / d, z: dz / d };
        pos.x = moved.x; pos.z = moved.z;
        walked += Math.hypot(dx, dz);
      }
      speedRatio = Math.hypot(vel.x, vel.z) / WALK.speed;
      if (enabled && active) {
        const step = stepTick(stepper, walked, speedRatio);
        if (step) emitSound("step-" + surfaceAt(pos.x, pos.z), { gain: step.gain, rate: step.rate, ambient: true });
        if (doorTick(doorBell, pos.x, pos.z)) emitSound("shop-bell", { gain: 0.9 });
      }
    }
    const f = camera.fov + (targetFov - camera.fov) * (1 - Math.exp(-6 * d));
    if (Math.abs(f - camera.fov) > .005) { camera.fov = f; camera.updateProjectionMatrix(); }
    const bob = headBob(walked, speedRatio, { reducedMotion });
    camera.position.set(pos.x + Math.cos(yaw) * bob.x, WALK.eye + bob.y, pos.z - Math.sin(yaw) * bob.x);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    lastAngular = (Math.abs(wrapAngle(yaw - yaw0)) + Math.abs(pitch - pitch0)) / Math.max(1e-4, d);
  }

  // ---- lifecycle --------------------------------------------------------------------------
  function setBlocked(source, on) {
    const was = blocked();
    if (on) blockers.add(source); else blockers.delete(source);
    const now = blocked();
    if (now && !was) {
      relockOnResume = locked;
      releaseLock();
      keys.clear();
    } else if (!now && was) {
      restoreFocus();
      // a closing click is a user gesture: walk straight back into mouse look if the visitor was in it (Esc is not one; then the
      // canvas waits for a click, as on arrival)
      if (relockOnResume && (!navigator.userActivation || navigator.userActivation.isActive)) requestLock();
      relockOnResume = false;
    }
    report();
  }

  document.addEventListener("pointerlockchange", onLockChange);
  document.addEventListener("pointerlockerror", onLockError);
  document.addEventListener("mousemove", onMouseMove);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  refreshColliders();

  return {
    update, requestLock, releaseLock, refreshColliders, lookAtPoint, focusOn, restoreFocus,
    setEnabled(v) {
      enabled = !!v;
      if (!enabled) { releaseLock(); keys.clear(); vel = { x: 0, z: 0 }; glide = null; returnPose = null; }
      report();
    },
    setActive(v) {
      active = !!v;
      if (!active) { releaseLock(); keys.clear(); vel = { x: 0, z: 0 }; }
      report();
    },
    setBlocked,
    // interaction.js's "freeze the view" switch (a record in hand), shared with look.js's API
    setPointerLock(v) { setBlocked("held", !!v); },
    isBlocked: blocked,
    isLocked: () => locked,
    getAim: () => aim,
    setAim,
    // stand at (x, z) facing yaw / pitch (radians); a covered spot is moved to the nearest free one
    place(x, z, nextYaw = home.yaw, nextPitch = home.pitch) {
      refreshColliders();
      const p = nearestFree(x, z, R, allBoxes(), bounds);
      pos.x = p.x; pos.z = p.z; vel = { x: 0, z: 0 }; turnVel = pitchVel = 0; yawSpring = pitchSpring = 0;
      yaw = wrapAngle(nextYaw); pitch = clamp(nextPitch, -WALK.pitchDown, WALK.pitchUp);
      glide = null; returnPose = null; walked = 0;
      return { ...p };
    },
    recenter() { returnPose = null; zoomedByGlide = false; lookTo({ yaw: home.yaw, pitch: home.pitch, fov: home.fov, hold: 0 }); targetFov = home.fov; },
    clearReturn() { returnPose = null; },
    hasReturn: () => !!returnPose,
    setZoom(fov) { zoomedByGlide = false; targetFov = clamp(fov, CAMERA.zoomMinFov, CAMERA.zoomMaxFov); },
    getTargetFov: () => targetFov,
    getHome: () => ({ ...home }),
    getState: () => ({ yaw, pitch, fov: camera.fov, x: pos.x, z: pos.z }),
    getPosition: () => ({ x: pos.x, z: pos.z }),
    getVelocity: () => ({ ...vel }),
    getColliders: () => boxes.slice(),
    getColliderSource: () => colliderSource,
    // angular speed of the view (rad/s), like look.getSpeed()
    getSpeed: () => lastAngular,
    isGliding: () => !!glide,
    isMoving: () => Math.hypot(vel.x, vel.z) > .02 || !!(glide && glide.to),
    // Debug / tests: jump straight to a pose
    setPose(nextYaw, nextPitch, fov) {
      glide = null; yaw = wrapAngle(nextYaw); pitch = clamp(nextPitch, -WALK.pitchDown, WALK.pitchUp);
      if (fov) { targetFov = fov; camera.fov = fov; camera.updateProjectionMatrix(); }
    },
    destroy() {
      disposed = true;
      releaseLock();
      document.removeEventListener("pointerlockchange", onLockChange);
      document.removeEventListener("pointerlockerror", onLockError);
      document.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    }
  };
}
