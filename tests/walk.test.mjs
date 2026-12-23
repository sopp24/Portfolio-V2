// Walking (desktop first-person mode): the pure movement / collision logic of src/controls/walk-core.js. No DOM, no WebGL.
// The floor plan (src/scene/layout.js) is the fallback collider set, so the tests also check the shop is walkable with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  WALK, actionForKey, axesFrom, wishVelocity, approachVelocity, headBob, normalizeBoxes, roomBounds, staffZone, fallbackColliders,
  pushOutOfBox, resolveCircle, moveCircle, isFree, nearestFree, pathClear, wrapAngle, shortestTo,
  bumperPads, bumperRadii, cushionMotion, boxDistance, boxGap, isPassage
} from "../src/controls/walk-core.js";
import { ROOM, FOOTPRINTS, COUNTER, CAMERA, SHOPKEEPER_POS } from "../src/scene/layout.js";

const R = WALK.radius;
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// walk for `seconds` with held actions, like the controller's frame loop (60 fps)
function simulate({ x, z, yaw = 0, held = [], seconds = 1, boxes = [], bounds = null }) {
  const keys = new Set(held);
  let vel = { x: 0, z: 0 }, pos = { x, z };
  const dt = 1 / 60;
  let maxSpeed = 0;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    vel = approachVelocity(vel, wishVelocity(axesFrom(keys), yaw), dt);
    const moved = moveCircle(pos, vel.x * dt, vel.z * dt, R, boxes, bounds);
    if (moved.hit) vel = { x: (moved.x - pos.x) / dt, z: (moved.z - pos.z) / dt };
    pos = { x: moved.x, z: moved.z };
    maxSpeed = Math.max(maxSpeed, Math.hypot(vel.x, vel.z));
  }
  return { ...pos, vel, maxSpeed };
}

// ------------------------------------------------------------------------------------------------ keys

test("keys: physical WASD = ZQSD on AZERTY, arrows walk and turn, E interacts", () => {
  assert.equal(actionForKey({ code: "KeyW", key: "z" }), "forward");     // AZERTY Z is the physical W key
  assert.equal(actionForKey({ code: "KeyA", key: "q" }), "left");        // AZERTY Q is the physical A key
  assert.equal(actionForKey({ code: "KeyS", key: "s" }), "back");
  assert.equal(actionForKey({ code: "KeyD", key: "d" }), "right");
  assert.equal(actionForKey({ code: "ArrowUp", key: "ArrowUp" }), "forward");
  assert.equal(actionForKey({ code: "ArrowDown", key: "ArrowDown" }), "back");
  assert.equal(actionForKey({ code: "ArrowLeft", key: "ArrowLeft" }), "turnLeft");
  assert.equal(actionForKey({ code: "ArrowRight", key: "ArrowRight" }), "turnRight");
  assert.equal(actionForKey({ code: "ShiftLeft", key: "Shift" }), "run");
  assert.equal(actionForKey({ code: "KeyE", key: "e" }), "interact");
  assert.equal(actionForKey({ code: "KeyQ", key: "a" }), null);           // a physical Q (QWERTY) is not a movement key
  // no code (some virtual keyboards): the printed letter decides, both layouts
  assert.equal(actionForKey({ code: "", key: "Z" }), "forward");
  assert.equal(actionForKey({ code: "", key: "q" }), "left");
  assert.equal(actionForKey({ code: "", key: "x" }), null);
});

test("movement: forward follows the view, diagonals are not faster, Shift is", () => {
  const f = wishVelocity({ forward: 1, strafe: 0, run: false }, 0);
  assert.ok(near(f.x, 0) && near(f.z, -WALK.speed), "yaw 0 walks toward the back of the shop (-z)");
  const r = wishVelocity({ forward: 0, strafe: 1, run: false }, 0);
  assert.ok(near(r.x, WALK.speed) && near(r.z, 0), "strafe right is +x");
  const turned = wishVelocity({ forward: 1, strafe: 0, run: false }, Math.PI / 2);
  assert.ok(near(turned.x, -WALK.speed) && near(turned.z, 0), "a quarter turn left walks toward -x");
  const diag = wishVelocity({ forward: 1, strafe: 1, run: false }, .3);
  assert.ok(near(Math.hypot(diag.x, diag.z), WALK.speed));
  const run = wishVelocity({ forward: 1, strafe: 0, run: true }, 0);
  assert.ok(near(Math.hypot(run.x, run.z), WALK.run) && WALK.run > WALK.speed);
  assert.deepEqual(wishVelocity({ forward: 0, strafe: 0, run: true }, 1), { x: 0, z: 0 });
  assert.deepEqual(axesFrom(new Set(["forward", "back", "left"])), { forward: 0, strafe: -1, turn: 0, pitch: 0, run: false });
});

test("movement: smooth acceleration and deceleration, then an exact stop", () => {
  let vel = { x: 0, z: 0 };
  const wish = { x: 0, z: -WALK.speed };
  vel = approachVelocity(vel, wish, 1 / 60);
  assert.ok(Math.abs(vel.z) > 0 && Math.abs(vel.z) < WALK.speed * .3, "no instant top speed");
  for (let i = 0; i < 60; i++) vel = approachVelocity(vel, wish, 1 / 60);
  assert.ok(Math.abs(vel.z + WALK.speed) < .01, "reaches walking speed within a second");
  const after = approachVelocity(vel, { x: 0, z: 0 }, 1 / 60);
  assert.ok(Math.abs(after.z) < Math.abs(vel.z) && Math.abs(after.z) > 0, "eases to a stop");
  for (let i = 0; i < 120; i++) vel = approachVelocity(vel, { x: 0, z: 0 }, 1 / 60);
  assert.deepEqual(vel, { x: 0, z: 0 });
  // frame-rate independence: 30 fps and 120 fps end up at the same speed after the same time
  let a = { x: 0, z: 0 }, b = { x: 0, z: 0 };
  for (let i = 0; i < 9; i++) a = approachVelocity(a, wish, 1 / 30);
  for (let i = 0; i < 36; i++) b = approachVelocity(b, wish, 1 / 120);
  assert.ok(Math.abs(a.z - b.z) < 1e-9);
});

test("head-bob: very subtle, none at rest or with reduced motion", () => {
  let maxY = 0;
  for (let d = 0; d < 3; d += .01) maxY = Math.max(maxY, Math.abs(headBob(d, 1).y));
  assert.ok(maxY > 0 && maxY <= .015, `bob amplitude ${maxY} m`);
  assert.deepEqual(headBob(1.3, 0), { y: 0, x: 0 });
  assert.deepEqual(headBob(1.3, 1, { reducedMotion: true }), { y: 0, x: 0 });
});

// ------------------------------------------------------------------------------------------------ collisions

test("colliders: boxes are normalised from objects or arrays, malformed ones dropped", () => {
  assert.deepEqual(normalizeBoxes([{ x0: 2, z0: 3, x1: 1, z1: -1 }, [0, 0, 1, 1], null, { x0: 1 }, [0, NaN, 1, 1]]),
    [{ x0: 1, z0: -1, x1: 2, z1: 3 }, { x0: 0, z0: 0, x1: 1, z1: 1 }]);
});

test("collisions: a circle is pushed out of a box, also from inside", () => {
  const box = { x0: 0, z0: 0, x1: 1, z1: 1 };
  const p = { x: 1.1, z: .5 };
  assert.equal(pushOutOfBox(p, R, box), true);
  assert.ok(near(p.x, 1 + R) && near(p.z, .5));
  const corner = { x: 1.1, z: 1.1 };
  pushOutOfBox(corner, R, box);
  assert.ok(near(Math.hypot(corner.x - 1, corner.z - 1), R), "rounded around the corner");
  const inside = { x: .9, z: .5 };
  pushOutOfBox(inside, R, box);
  assert.ok(near(inside.x, 1 + R), "leaves by the nearest face");
  assert.equal(pushOutOfBox({ x: 2, z: 2 }, R, box), false);
});

test("collisions: walking into a wall slides along it instead of stopping", () => {
  const wall = { x0: -5, z0: -1.1, x1: 5, z1: -1 };           // a wall across the way, 1 m ahead
  // walk diagonally (forward + right) into it for two seconds
  const end = simulate({ x: 0, z: 0, held: ["forward", "right"], seconds: 2, boxes: [wall] });
  assert.ok(end.z >= -1 + R - 1e-6, "never inside the wall");
  assert.ok(near(end.z, -1 + R, 1e-3), "stays against it");
  assert.ok(end.x > 1.2, `kept moving sideways along it (x = ${end.x.toFixed(2)})`);
});

test("collisions: no tunnelling through a thin collider, even at a long frame", () => {
  const thin = { x0: -2, z0: -1.01, x1: 2, z1: -1 };           // 1 cm thick
  const moved = moveCircle({ x: 0, z: 0 }, 0, -3, R, [thin], null);   // a 3 m jump in one call
  assert.ok(moved.z > -1, "stopped in front of it");
  assert.equal(moved.hit, true);
});

test("room: the visitor never leaves the shop (bounds are the room shrunk by the radius)", () => {
  const bounds = roomBounds(ROOM, R);
  for (const [held, yaw] of [[["forward"], 0], [["back"], 0], [["left"], 0], [["right"], 0], [["forward"], 2.4]]) {
    const end = simulate({ x: 0, z: 3, held, yaw, seconds: 12, boxes: [], bounds });
    assert.ok(end.x >= ROOM.x0 + R - 1e-9 && end.x <= ROOM.x1 - R + 1e-9 && end.z >= ROOM.zBack + R - 1e-9 && end.z <= ROOM.zFront - R + 1e-9,
      `left the room walking ${held} (${end.x.toFixed(2)}, ${end.z.toFixed(2)})`);
  }
});

test("floor plan: the entrance is free, the counter and the staff side are not, the aisles are walkable", () => {
  const boxes = fallbackColliders({ footprints: FOOTPRINTS, counter: COUNTER, room: ROOM });
  const bounds = roomBounds(ROOM, R);
  assert.ok(boxes.length >= FOOTPRINTS.length + 1);
  assert.ok(isFree(CAMERA.position.x, CAMERA.position.z, R, boxes, bounds), "the fixed camera spot is free (walking starts there)");
  assert.equal(isFree(COUNTER.x, COUNTER.z, R, boxes, bounds), false, "inside the counter");
  assert.equal(isFree(SHOPKEEPER_POS.x, SHOPKEEPER_POS.z, R, boxes, bounds), false, "behind the counter, where the boss stands");
  const staff = staffZone(COUNTER, ROOM);
  assert.ok(staff.z1 >= COUNTER.z + COUNTER.depth / 2 - 1e-9 && staff.x1 === ROOM.x1);
  // walk straight at the counter from the shop floor: stopped in front of it
  const start = { x: COUNTER.x, z: COUNTER.z + COUNTER.depth / 2 + 1.2 };
  assert.ok(isFree(start.x, start.z, R, boxes, bounds), "the spot in front of the counter is free");
  const end = simulate({ ...start, held: ["forward"], seconds: 4, boxes, bounds });
  assert.ok(end.z >= COUNTER.z + COUNTER.depth / 2 + R - 1e-3, `walked into the counter (z = ${end.z.toFixed(3)})`);
  // there is a free path from the entrance down the right aisle to the counter (the chat glide uses it)
  const front = nearestFree(COUNTER.x - .2, COUNTER.z + COUNTER.depth / 2 + .95, R, boxes, bounds);
  assert.ok(isFree(front.x, front.z, R, boxes, bounds));
  const via = { x: 1.9, z: 1.2 };
  assert.ok(pathClear(CAMERA.position.x, CAMERA.position.z, via.x, via.z, R, boxes, bounds) && pathClear(via.x, via.z, front.x, front.z, R, boxes, bounds),
    "the right aisle leads to the counter");
});

test("collisions: corners between two boxes settle without jitter", () => {
  const boxes = [{ x0: -1, z0: -1, x1: 0, z1: 0 }, { x0: 0, z0: -1, x1: 1, z1: -.5 }];
  const p = { x: .05, z: -.2 };
  resolveCircle(p, R, boxes, null, 8);
  assert.ok(isFree(p.x, p.z, R, boxes, null), `still overlapping at (${p.x}, ${p.z})`);
  const again = { ...p };
  resolveCircle(again, R, boxes, null, 8);
  assert.ok(near(again.x, p.x) && near(again.z, p.z), "a resolved position is stable");
});

test("spawn: nearestFree moves a covered spot to the closest free one", () => {
  const boxes = [{ x0: -.5, z0: -.5, x1: .5, z1: .5 }];
  const p = nearestFree(0, 0, R, boxes, roomBounds(ROOM, R));
  assert.ok(isFree(p.x, p.z, R, boxes, roomBounds(ROOM, R)));
  assert.ok(Math.hypot(p.x, p.z) < .5 + R + .08, "close to the wanted spot");
  assert.deepEqual(nearestFree(2, 2, R, boxes, null), { x: 2, z: 2 });
});

test("angles: wrapping and shortest turns", () => {
  assert.ok(near(wrapAngle(Math.PI * 3), -Math.PI) || near(wrapAngle(Math.PI * 3), Math.PI));
  assert.ok(near(wrapAngle(-Math.PI / 2), -Math.PI / 2));
  assert.ok(near(shortestTo(3, -3), 3 + (2 * Math.PI - 6)), "turns through PI, not the long way");
});

// ---- the soft bumper (phase 23): tall furniture keeps the eye ~50 cm away, smoothly, without closing any passage
const SHOP_BOXES = JSON.parse(readFileSync(new URL("../assets/shop/shop.json", import.meta.url), "utf8")).colliders;
// walks the circle with the controller's own loop (walk.js update: approachVelocity, then moveCircle with the frame time)
function walkFor(pos, wish, boxes, seconds, dt = 1 / 60) {
  const bounds = roomBounds(ROOM, R);
  let p = { ...pos }, vel = { x: 0, z: 0 };
  const track = [];
  for (let t = 0; t < seconds; t += dt) {
    vel = approachVelocity(vel, wish, dt);
    const m = moveCircle(p, vel.x * dt, vel.z * dt, R, boxes, bounds, undefined, dt);
    if (m.hit) vel = { x: (m.x - p.x) / dt, z: (m.z - p.z) / dt };
    p = { x: m.x, z: m.z };
    track.push(p);
  }
  return { p, track };
}

test("bumper: only the named tall boxes get a pad, cut down where a passage would close", () => {
  const boxes = bumperPads(normalizeBoxes(SHOP_BOXES), ROOM, R);
  const by = (n) => boxes.find((b) => b.name === n);
  assert.equal(by("apps-rack").pad, WALK.bumper.pad);
  assert.equal(by("counter").pad, WALK.bumper.pad);
  assert.equal(by("island").pad, undefined, "the crates stay diggable at arm's length");
  assert.equal(by("wall-run-left").pad, undefined);
  assert.equal(by("about-corner").pad, WALK.bumper.pad, "the nook between it and the left wall run is no passage");
  assert.equal(isPassage(by("about-corner"), by("wall-run-left"), ROOM, R), false);
  assert.equal(isPassage(by("island"), by("counter"), ROOM, R), true);
  // every passage stays walkable with the pads: 2 r + both pads + margin
  for (const a of boxes) for (const b of boxes) {
    if (a === b) continue;
    const gap = boxGap(a, b);
    if (gap < 2 * R + WALK.bumper.margin || !isPassage(a, b, ROOM, R)) continue;
    assert.ok(gap + 1e-9 >= 2 * R + (a.pad || 0) + (b.pad || 0) + WALK.bumper.margin, `${a.name} / ${b.name}: ${gap.toFixed(2)}`);
  }
  // a pad that would narrow a 0.9 m aisle to nothing is cut down
  const tight = bumperPads([{ x0: 0, z0: 0, x1: 1, z1: 1, name: "counter" }, { x0: 0, z0: 1.75, x1: 1, z1: 2 }], null, R);
  assert.ok(near(tight[0].pad, .75 - 2 * R - WALK.bumper.margin, 1e-9));
  assert.equal(bumperRadii({ x: 5, z: 5 }, R, [{ x0: 0, z0: 0, x1: 1, z1: 1 }]), null, "no pad, no change to the plain collisions");
});

test("bumper: walking at the SOPP AGENTS rack stops ~50 cm from it, smoothly, and slides along it", () => {
  const boxes = bumperPads(normalizeBoxes(SHOP_BOXES).concat(fallbackColliders({ counter: COUNTER, room: ROOM })), ROOM, R);
  const rack = boxes.find((b) => b.name === "apps-rack");
  // run straight at it (Shift: 2.6 m/s) from the aisle
  const { p, track } = walkFor({ x: 1.9, z: 1.6 }, { x: WALK.run, z: 0 }, boxes, 3);
  const d = boxDistance(p.x, p.z, rack);
  assert.ok(near(d, R + WALK.bumper.pad, 2e-3), `stops at r + pad (${d.toFixed(3)})`);
  // no overshoot and no jitter: the distance only ever shrinks, then holds still
  let prev = Infinity;
  for (const q of track) { const dq = boxDistance(q.x, q.z, rack); assert.ok(dq <= prev + 1e-9 && dq >= R + WALK.bumper.pad - 1e-6); prev = dq; }
  const last = track.slice(-60);
  assert.ok(Math.hypot(last[0].x - p.x, last[0].z - p.z) < 5e-4, "at rest against it (under half a millimetre in the last second)");
  const settle = track.findIndex((q) => boxDistance(q.x, q.z, rack) < R + WALK.bumper.pad + .005);
  assert.ok(settle > 0 && settle < 90, `settled within 5 mm in ${(settle / 60).toFixed(2)} s`);
  // the cushion: the last frames before the zone are slower than the run
  const speeds = track.slice(1).map((q, i) => Math.hypot(q.x - track[i].x, q.z - track[i].z) * 60);
  const reach = track.findIndex((q) => boxDistance(q.x, q.z, rack) < R + WALK.bumper.pad + .01);
  assert.ok(reach > 0 && speeds[reach - 1] < WALK.run * .5, `eased in (${speeds[reach - 1].toFixed(2)} m/s)`);
  // pressing into it diagonally slides along its face (no sticking)
  const slide = walkFor(p, { x: WALK.speed * .7, z: WALK.speed * .7 }, boxes, 1);
  assert.ok(slide.p.z > p.z + .6, `slides along (${p.z.toFixed(2)} -> ${slide.p.z.toFixed(2)})`);
  assert.ok(near(boxDistance(slide.p.x, slide.p.z, rack), R + WALK.bumper.pad, 2e-3));
  // and walking away is never held
  const away = walkFor(p, { x: -WALK.speed, z: 0 }, boxes, .5);
  assert.ok(away.p.x < p.x - .4);
});

test("bumper: inside the zone (a glide, a spawn) the visitor is let out gently; the counter keeps its hard line", () => {
  const boxes = bumperPads(normalizeBoxes(SHOP_BOXES).concat(fallbackColliders({ counter: COUNTER, room: ROOM })), ROOM, R);
  const rack = boxes.find((b) => b.name === "apps-rack");
  const start = { x: rack.x0 - R - .02, z: 1.6 };                     // 27 cm: well inside the zone
  // walking along it eases the circle out at `relax` m/s at most, never a jump
  const { track } = walkFor(start, { x: 0, z: WALK.speed }, boxes, 1.2);
  let prev = boxDistance(start.x, start.z, rack);
  for (const q of track) { const dq = boxDistance(q.x, q.z, rack); assert.ok(dq - prev <= WALK.bumper.relax / 60 + 1e-6 && dq >= prev - 1e-9); prev = dq; }
  assert.ok(near(prev, R + WALK.bumper.pad, 2e-3), `out of the zone after a second (${prev.toFixed(3)})`);
  // the counter, from the right aisle (walk.cjs): stopped ~50 cm from its face, never through it
  const c = walkFor({ x: 2.3, z: -2.2 }, { x: 0, z: -WALK.speed }, boxes, 3).p;
  const counter = boxes.find((b) => b.name === "counter");
  assert.ok(c.z >= counter.z1 + R + WALK.bumper.pad - 2e-3 && c.z < counter.z1 + R + WALK.bumper.pad + 2e-3, `z=${c.z.toFixed(3)}`);
  // the bay between the right wall run and the counter stays open, up to the CD shelf's own bumper
  const cd = boxes.find((b) => b.name === "cd-shelf");
  const pass = walkFor({ x: 2.2, z: -2.65 }, { x: WALK.speed, z: 0 }, boxes, 1.5).p;
  assert.ok(near(pass.x, cd.x0 - R - cd.pad, 2e-3) && near(pass.z, -2.65, 1e-6), `walks into the bay (${pass.x.toFixed(3)}, ${pass.z.toFixed(3)})`);
  assert.ok(Number.isFinite(cushionMotion({ x: 0, z: 0 }, 1, 0, [], null).dx));
});
