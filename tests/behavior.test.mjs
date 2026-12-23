// The living shop (phase 9c): the pure behaviour logic of src/scene/behavior-core.js, run on the baked shop's real colliders
// (assets/shop/shop.json) and on the layout's footprints. No DOM, no WebGL.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createRng, wrapAngle, turnToward, yawOf, inflate, insideBox, segmentHitsBox, segmentClear, buildNavGraph, findPath, pathLength,
  distToSegment, spotsFromColliders, planVisit, createSpotBook, chooseSpot, createShopper, keeperNext, SHOPPER
} from "../src/scene/behavior-core.js";
import { ROOM, CAMERA, SHOPKEEPER_POS } from "../src/scene/layout.js";
import { pickThrough } from "../src/scene/cutout-logic.js";

const shop = JSON.parse(readFileSync(new URL("../assets/shop/shop.json", import.meta.url), "utf8"));
const COLLIDERS = shop.colliders;
const BOUNDS = { x0: ROOM.x0, z0: ROOM.zBack, x1: ROOM.x1, z1: ROOM.zFront };
const RADIUS = 0.28;
const KEEP_CLEAR = [{ ax: CAMERA.position.x, az: CAMERA.position.z, bx: SHOPKEEPER_POS.x, bz: SHOPKEEPER_POS.z, d: 0.7 }];
const SPOTS = spotsFromColliders(COLLIDERS, { radius: RADIUS, bounds: BOUNDS, keepClear: KEEP_CLEAR });
const GRAPH = buildNavGraph(COLLIDERS, { radius: RADIUS, bounds: BOUNDS, points: SPOTS });
const freeOf = (x, z, r = RADIUS - 0.02) => !COLLIDERS.some((b) => insideBox(x, z, inflate(b, r)));

// ------------------------------------------------------------------------------------------------ helpers
test("the seeded random source repeats, differs by seed and stays in [0, 1)", () => {
  const a = createRng(7), b = createRng(7), c = createRng(8);
  const sa = Array.from({ length: 50 }, a), sb = Array.from({ length: 50 }, b), sc = Array.from({ length: 50 }, c);
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, sc);
  assert.ok(sa.every((v) => v >= 0 && v < 1));
});

test("angles: wrap, turn by at most a step the short way, yaw of a direction", () => {
  assert.ok(Math.abs(wrapAngle(3 * Math.PI) - Math.PI) < 1e-9 || Math.abs(wrapAngle(3 * Math.PI) + Math.PI) < 1e-9);
  assert.equal(turnToward(0, 1, 0.25), 0.25);
  assert.equal(turnToward(0, 0.1, 0.25), 0.1);
  // from just below pi to just above -pi: the short way crosses pi
  assert.ok(turnToward(3.0, -3.0, 0.1) > 3.0);
  assert.ok(Math.abs(yawOf(0, 1)) < 1e-9);
  assert.ok(Math.abs(yawOf(1, 0) - Math.PI / 2) < 1e-9);
});

test("segments against boxes", () => {
  const b = { x0: 0, z0: 0, x1: 1, z1: 1 };
  assert.equal(segmentHitsBox(-1, 0.5, 2, 0.5, b), true);
  assert.equal(segmentHitsBox(-1, 1.5, 2, 1.5, b), false);
  assert.equal(segmentHitsBox(-1, 1, 2, 1, b), false, "grazing the edge is not a hit");
  assert.equal(segmentHitsBox(-1, -1, -0.5, -0.5, b), false);
  assert.equal(segmentClear(-1, 0.5, 2, 0.5, [b]), false);
  // a box holding an end point is ignored (leaving a margin)
  assert.equal(segmentClear(0.5, 0.5, 3, 0.5, [b]), true);
  assert.ok(Math.abs(distToSegment(0, 1, -1, 0, 1, 0) - 1) < 1e-9);
});

// ------------------------------------------------------------------------------------------------ spots and graph on the real shop
test("standing spots: in front of the racks, facing them, walkable, clear of the line to the shopkeeper", () => {
  assert.ok(SPOTS.length >= 10, `${SPOTS.length} spots`);
  const kinds = new Set(SPOTS.map((s) => s.kind));
  for (const k of ["crate", "wall", "shelf", "listen", "counter"]) assert.ok(kinds.has(k), `a ${k} spot`);
  for (const s of SPOTS) {
    assert.ok(freeOf(s.x, s.z), `${s.id} is free`);
    assert.ok(s.x > ROOM.x0 + RADIUS && s.x < ROOM.x1 - RADIUS && s.z > ROOM.zBack + RADIUS && s.z < ROOM.zFront - RADIUS, `${s.id} in the room`);
    assert.ok(distToSegment(s.x, s.z, ...[KEEP_CLEAR[0].ax, KEEP_CLEAR[0].az, KEEP_CLEAR[0].bx, KEEP_CLEAR[0].bz]) >= 0.7, `${s.id} clear of the boss line`);
    // facing the furniture: a step forward from the spot is (nearly) blocked, a step back is free
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    assert.ok(!freeOf(s.x + fx * 0.6, s.z + fz * 0.6, 0.05) || s.kind === "listen" || s.kind === "wall", `${s.id} faces its rack`);
    assert.ok(freeOf(s.x - fx * 0.3, s.z - fz * 0.3, 0.1), `${s.id} has room behind`);
  }
  // the island's head (the project crates the visitor looks at) stays free
  const island = COLLIDERS.find((c) => c.name === "island");
  assert.ok(!SPOTS.some((s) => s.z > island.z1 - 0.5 && s.x > island.x0 - 0.8 && s.x < island.x1 + 0.8), "no spot at the island's head");
  // spots are not on top of each other
  for (const a of SPOTS) for (const b of SPOTS) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 0.7);
});

test("the waypoint graph links every spot to every other one, round the furniture", () => {
  for (const a of SPOTS) for (const b of SPOTS) {
    if (a === b) continue;
    const path = findPath(GRAPH, a.x, a.z, b.x, b.z);
    assert.ok(path, `${a.id} -> ${b.id}`);
    // every leg is clear of the (inflated) furniture, and inside the room
    let px = a.x, pz = a.z;
    for (const p of path) {
      assert.ok(segmentClear(px, pz, p.x, p.z, GRAPH.boxes), `${a.id} -> ${b.id}: leg clear`);
      assert.ok(p.x >= ROOM.x0 && p.x <= ROOM.x1 && p.z >= ROOM.zBack && p.z <= ROOM.zFront);
      px = p.x; pz = p.z;
    }
    assert.equal(path[path.length - 1].x, b.x);
    // not absurdly long: under 3x the straight line + 2 m
    assert.ok(pathLength(path, a.x, a.z) < 3 * Math.hypot(a.x - b.x, a.z - b.z) + 2);
  }
});

test("a temporary obstacle (the visitor) makes the path go round it, or fail when it walls the way", () => {
  const g = buildNavGraph([{ x0: -0.2, z0: -1, x1: 0.2, z1: 1, name: "post" }], { radius: 0.2, bounds: { x0: -3, z0: -3, x1: 3, z1: 3 } });
  const straight = findPath(g, -1, 2, 1, 2);
  assert.equal(straight.length, 1);
  const around = findPath(g, -1, 2, 1, 2, [{ x0: -0.3, z0: 1.7, x1: 0.3, z1: 2.3 }]);
  assert.ok(around && around.length > 1, "goes round the visitor");
  for (let i = 0, px = -1, pz = 2; i < around.length; px = around[i].x, pz = around[i].z, i++) {
    assert.ok(!segmentHitsBox(px, pz, around[i].x, around[i].z, { x0: -0.3, z0: 1.7, x1: 0.3, z1: 2.3 }));
  }
  const walled = findPath(g, -1, 0, 1, 0, [{ x0: -3, z0: -3, x1: 3, z1: -0.9 }, { x0: -3, z0: 0.9, x1: 3, z1: 3 }]);
  assert.equal(walled, null);
});

// ------------------------------------------------------------------------------------------------ plans, reservations
test("visit plans: digging, pulling a record out and reading it, looking up; positive durations", () => {
  const rng = createRng(3);
  const acts = new Set();
  for (let i = 0; i < 200; i++) for (const k of ["crate", "wall", "shelf", "listen", "counter"]) {
    const p = planVisit(k, rng);
    assert.ok(p.length >= 1);
    for (const s of p) { assert.ok(s.dur > 0 && s.dur < 15, `${k}: ${s.act} ${s.dur}`); acts.add(s.act); }
    if (k === "crate") {
      assert.equal(p[0].act, "dig");
      const i0 = p.findIndex((s) => s.act === "pull");
      if (i0 >= 0) assert.equal(p[i0 + 1].act, "read", "a pulled record is read, then put back");
    }
  }
  for (const a of ["dig", "pull", "read", "look", "glance", "nod", "listen", "stand"]) assert.ok(acts.has(a), a);
});

test("spot reservations: one customer per spot, released when leaving", () => {
  const book = createSpotBook();
  assert.equal(book.reserve("s1", "A"), true);
  assert.equal(book.reserve("s1", "B"), false);
  assert.equal(book.reserve("s1", "A"), true, "idempotent for the owner");
  book.release("s1", "B");
  assert.equal(book.ownerOf("s1"), "A", "only the owner releases");
  book.release("s1", "A");
  assert.equal(book.reserve("s1", "B"), true);
  // chooseSpot never returns a spot someone else holds, nor a recent one
  const rng = createRng(9);
  for (const s of SPOTS.slice(1)) book.reserve(s.id, "X");
  for (let i = 0; i < 20; i++) assert.equal(chooseSpot(SPOTS, book, "A", { rng }).id, SPOTS[0].id);
  assert.equal(chooseSpot(SPOTS, book, "A", { rng, recent: [SPOTS[0].id] }), null);
});

// ------------------------------------------------------------------------------------------------ the customers' state machine
function simulate({ seconds = 240, player = null, seedA = 11, seedB = 23, dt = 1 / 30, onStep = null } = {}) {
  const book = createSpotBook();
  const startA = SPOTS.find((s) => s.id.startsWith("left")), startB = SPOTS.find((s) => s.id === "cd") || SPOTS[1];
  const A = createShopper({ id: "A", graph: GRAPH, spots: SPOTS, book, rng: createRng(seedA), x: startA.x, z: startA.z, firstSpot: startA });
  const B = createShopper({ id: "B", graph: GRAPH, spots: SPOTS, book, rng: createRng(seedB), x: startB.x, z: startB.z, firstSpot: startB });
  // what each one sees of the other (people.js keeps the same persistent objects): position, id (right of way), walking or standing
  const pa = { x: 0, z: 0, id: "A", walking: false }, pb = { x: 0, z: 0, id: "B", walking: false };
  const envA = { player, others: [pb] }, envB = { player, others: [pa] };
  const log = { A: [], B: [], minGap: Infinity, minPlayer: Infinity, maxWalk: 0, blocked: 0, walking: 0 };
  const walkStart = { A: -1, B: -1 };
  for (let t = 0; t < seconds; t += dt) {
    pa.x = A.state.x; pa.z = A.state.z; pb.x = B.state.x; pb.z = B.state.z;
    pa.walking = A.state.mode === "walk"; pb.walking = B.state.mode === "walk";
    const a = A.update(dt, envA), b = B.update(dt, envB);
    for (const [s, l, k] of [[a, log.A, "A"], [b, log.B, "B"]]) {
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.yaw) && Number.isFinite(s.phase), "finite state");
      // walks end (no dancing round each other forever); little time spent stopped in the middle of a walk
      if (s.mode === "walk") { if (walkStart[k] < 0) walkStart[k] = t; log.maxWalk = Math.max(log.maxWalk, t - walkStart[k]); log.walking += dt; if (s.act === "stand") log.blocked += dt; }
      else walkStart[k] = -1;
      if (!l.length || l[l.length - 1] !== s.act) l.push(s.act);
      if (s.mode === "walk") assert.ok(freeOf(s.x, s.z, 0.12), `walks clear of furniture (${s.x.toFixed(2)}, ${s.z.toFixed(2)})`);
      if (player) log.minPlayer = Math.min(log.minPlayer, Math.hypot(s.x - player.x, s.z - player.z));
    }
    if (a.spot && b.spot) assert.notEqual(a.spot.id, b.spot.id, "never the same spot");
    log.minGap = Math.min(log.minGap, Math.hypot(a.x - b.x, a.z - b.z));
    onStep?.(t, a, b);
  }
  return log;
}

test("two customers live their life: walk, dig, pull a record out, read it, look, glance; never the same spot, never through furniture", () => {
  const log = simulate({ seconds: 600 });
  for (const who of ["A", "B"]) {
    const acts = new Set(log[who]);
    for (const a of ["walk", "dig", "look"]) assert.ok(acts.has(a), `${who} ${a}: ${log[who].join(" ")}`);
    assert.ok(log[who].filter((a) => a === "walk").length >= 4, `${who} moves between several spots`);
  }
  assert.ok(new Set([...log.A, ...log.B]).has("pull") && new Set([...log.A, ...log.B]).has("read"), "someone pulls a record out and reads it");
  // phase 10: they used to cross ~0.45 m apart (the paper cards overlapped on screen); now the one who yields makes room early
  assert.ok(log.minGap > 0.6, `customers keep apart (${log.minGap.toFixed(2)} m)`);
  assert.ok(log.maxWalk < 25, `every walk ends (longest ${log.maxWalk.toFixed(1)} s)`);
  assert.ok(log.blocked < 0.08 * log.walking, `rarely stopped on the way (${(100 * log.blocked / log.walking).toFixed(1)} %)`);
});

test("customers are not synchronised: different seeds, different lives", () => {
  const a = simulate({ seconds: 60, seedA: 11, seedB: 23 }), b = simulate({ seconds: 60, seedA: 11, seedB: 23 });
  assert.deepEqual(a.A, b.A, "deterministic for a seed");
  assert.notDeepEqual(a.A.slice(0, 8), a.B.slice(0, 8));
});

test("the visitor standing in an aisle: customers wait or side-step, never walk into their personal space", () => {
  // the visitor stands in the left aisle and in the right aisle (two runs)
  for (const player of [{ x: -2.1, z: -0.5 }, { x: 2.1, z: -1.2 }, { x: 0, z: -3.2 }]) {
    const log = simulate({ seconds: 200, player });
    assert.ok(log.minPlayer > SHOPPER.personal * 0.55, `kept clear of the visitor at (${player.x}, ${player.z}): ${log.minPlayer.toFixed(2)} m`);
    assert.ok(log.A.includes("walk") && log.B.includes("walk"), "and still move round the shop");
    assert.ok(log.maxWalk < 30, `no endless walk (${log.maxWalk.toFixed(1)} s)`);
  }
});

test("a huge dt (a hidden tab coming back) is clamped: no jump, no NaN", () => {
  const book = createSpotBook();
  const s = SPOTS[0];
  const A = createShopper({ id: "A", graph: GRAPH, spots: SPOTS, book, rng: createRng(1), x: s.x, z: s.z });
  let prev = { x: A.state.x, z: A.state.z };
  for (const dt of [0.016, 30, NaN, -1, Infinity, 0.016, 5]) {
    const st = A.update(dt, { player: null, others: [] });
    assert.ok(Number.isFinite(st.x) && Number.isFinite(st.z) && Number.isFinite(st.yaw));
    assert.ok(Math.hypot(st.x - prev.x, st.z - prev.z) <= SHOPPER.speed * 0.1 + 0.31, "moves at most one clamped step (or a step back)");
    prev = { x: st.x, z: st.z };
  }
});

// ------------------------------------------------------------------------------------------------ the shopkeeper
test("the shopkeeper's chores: never twice the same in a row, idle spells between them, all chores happen", () => {
  const rng = createRng(5);
  let prev = null;
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const n = keeperNext(prev, rng);
    assert.ok(n.dur > 0);
    if (prev && prev !== "idle") assert.equal(n.act, "idle");
    else assert.notEqual(n.act, "idle");
    assert.notEqual(n.act, prev);
    seen.add(n.act);
    prev = n.act;
  }
  for (const a of ["idle", "sort", "wipe", "deck"]) assert.ok(seen.has(a), a);
});

// ------------------------------------------------------------------------------------------------ phase 10: talking to the visitor
function oneShopper(seed = 11, start = SPOTS.find((s) => s.id.startsWith("left"))) {
  const book = createSpotBook();
  const S = createShopper({ id: "A", graph: GRAPH, spots: SPOTS, book, rng: createRng(seed), x: start.x, z: start.z, firstSpot: start });
  return { S, book };
}
const env0 = { player: null, others: [] };

test("engaged at a rack: the visit's schedule is paused, the customer turns to face the visitor, then resumes where it was", () => {
  const { S } = oneShopper();
  for (let i = 0; i < 30; i++) S.update(1 / 30, env0);
  const st = S.state;
  assert.equal(st.mode, "act");
  const before = { stepI: st.stepI, stepT: st.stepT, x: st.x, z: st.z, spot: st.spot.id };
  const visitor = { x: st.x + 1.2, z: st.z + 0.6 };
  S.engage(visitor.x, visitor.z);
  assert.equal(S.isEngaged(), true);
  for (let i = 0; i < 30 * 20; i++) S.update(1 / 30, env0);          // a long talk: 20 s
  assert.equal(st.mode, "engaged");
  assert.equal(st.act, "talk");
  assert.equal(st.facing, true, "faces the visitor");
  assert.ok(Math.abs(wrapAngle(yawOf(visitor.x - st.x, visitor.z - st.z) - st.yaw)) < 0.05);
  assert.equal(st.stepI, before.stepI, "the visit did not move on while talking");
  assert.ok(Math.abs(st.stepT - before.stepT) < 1e-9, "the step timer is paused");
  assert.equal(st.x, before.x); assert.equal(st.z, before.z);
  assert.equal(st.spot.id, before.spot, "keeps its spot");
  // following the visitor round
  S.engage(st.x - 1, st.z - 0.2);
  for (let i = 0; i < 30; i++) S.update(1 / 30, env0);
  assert.ok(Math.abs(wrapAngle(yawOf(-1, -0.2) - st.yaw)) < 0.1, "keeps facing the visitor who moves");
  S.disengage();
  assert.equal(S.isEngaged(), false);
  assert.equal(st.mode, "act");
  // back to the rack and on with its life
  for (let i = 0; i < 30 * 2; i++) S.update(1 / 30, env0);
  assert.ok(Math.abs(wrapAngle(st.spot.yaw - st.yaw)) < 0.05, "turns back to the rack");
  let walked = false;
  for (let i = 0; i < 30 * 60 && !walked; i++) walked = S.update(1 / 30, env0).mode === "walk";
  assert.ok(walked, "goes on to another spot afterwards");
});

test("engaged mid-walk: stops politely (eases out, a few centimetres), never through furniture, then walks on to the same spot", () => {
  const { S } = oneShopper(11);
  const st = S.state;
  let n = 0;
  while (!(st.mode === "walk" && st.v > 0.5) && n++ < 30 * 120) S.update(1 / 30, env0);
  assert.equal(st.mode, "walk", "found a customer walking");
  const goal = st.spot.id, at = { x: st.x, z: st.z };
  S.engage(st.x + 2, st.z);
  S.update(1 / 30, env0);
  assert.equal(st.act, "walk", "still stepping while it slows down");
  for (let i = 0; i < 30 * 3; i++) S.update(1 / 30, env0);
  const slid = Math.hypot(st.x - at.x, st.z - at.z);
  assert.ok(slid > 0.01 && slid < 0.2, `eased out over ${slid.toFixed(3)} m`);
  assert.ok(freeOf(st.x, st.z, 0.12), "stopped clear of the furniture");
  assert.equal(st.act, "talk");
  assert.equal(st.facing, true);
  // paused: 10 s of talking, no movement
  const still = { x: st.x, z: st.z };
  for (let i = 0; i < 300; i++) S.update(1 / 30, env0);
  assert.equal(st.x, still.x); assert.equal(st.z, still.z);
  S.disengage();
  assert.equal(st.mode, "walk");
  assert.equal(st.spot.id, goal, "heads for the same spot");
  let arrived = false;
  for (let i = 0; i < 30 * 30 && !arrived; i++) { S.update(1 / 30, env0); arrived = st.mode === "act"; assert.ok(freeOf(st.x, st.z, 0.12)); }
  assert.ok(arrived, "and gets there");
  assert.equal(st.spot.id, goal);
});

test("engage / disengage are idempotent and safe from any state; an engaged customer is an obstacle the other one walks round", () => {
  const { S } = oneShopper(3);
  S.disengage();                                    // not engaged: nothing happens
  assert.equal(S.isEngaged(), false);
  S.engage(0, 0); S.engage(NaN, 1); S.engage(1, 1);
  assert.equal(S.isEngaged(), true);
  for (const dt of [0.016, 40, NaN, -2]) { const st = S.update(dt, env0); assert.ok(Number.isFinite(st.x) && Number.isFinite(st.yaw)); }
  S.disengage(); S.disengage();
  assert.equal(S.isEngaged(), false);
  // A talks to the visitor for a minute; B lives round it and never comes closer than the personal space
  let minGap = Infinity;
  simulate({ seconds: 120, onStep: () => {} });
  const book = createSpotBook();
  const sa = SPOTS.find((s) => s.id.startsWith("left")), sb = SPOTS.find((s) => s.id === "cd") || SPOTS[1];
  const A = createShopper({ id: "A", graph: GRAPH, spots: SPOTS, book, rng: createRng(11), x: sa.x, z: sa.z, firstSpot: sa });
  const B = createShopper({ id: "B", graph: GRAPH, spots: SPOTS, book, rng: createRng(23), x: sb.x, z: sb.z, firstSpot: sb });
  const pa = { x: sa.x, z: sa.z, id: "A", walking: false }, pb = { x: sb.x, z: sb.z, id: "B", walking: false };
  for (let t = 0; t < 180; t += 1 / 30) {
    if (t > 5 && t < 65) A.engage(A.state.x + 1, A.state.z); else if (t >= 65) A.disengage();
    pa.x = A.state.x; pa.z = A.state.z; pa.walking = A.state.mode === "walk";
    pb.x = B.state.x; pb.z = B.state.z; pb.walking = B.state.mode === "walk";
    A.update(1 / 30, { player: null, others: [pb] }); B.update(1 / 30, { player: null, others: [pa] });
    minGap = Math.min(minGap, Math.hypot(A.state.x - B.state.x, A.state.z - B.state.z));
  }
  assert.ok(minGap > 0.55, `B keeps its distance from the engaged A (${minGap.toFixed(2)} m)`);
});

// Phase 17: the walk test's flaky "crosshair on the shopkeeper from the aisle": a regular walking up the right aisle to the counter sits on
// the very line from the visitor to the shopkeeper. A passer-by no longer hides him; anything stopped (or anything else) still does.
test("aim: a customer walking past does not hide the shopkeeper, a stopped one does", () => {
  const walking = (...flags) => (i) => !!flags[i];
  assert.equal(pickThrough([], walking()), -1);
  assert.equal(pickThrough(["shopkeeper"], walking(false)), 0);
  assert.equal(pickThrough(["customer", "shopkeeper"], walking(true, false)), 1, "through a passer-by to the shopkeeper");
  assert.equal(pickThrough(["customer", "customer", "shopkeeper"], walking(true, true, false)), 2, "through two passers-by");
  assert.equal(pickThrough(["customer", "shopkeeper"], walking(false, false)), 0, "a customer standing (browsing, talking) is what the aim meets");
  assert.equal(pickThrough(["customer", "project", "shopkeeper"], walking(true, false, false)), 0, "a record between: the passer-by, as before");
  assert.equal(pickThrough(["customer", "project"], walking(true, false)), 0, "only the shopkeeper is seen through a passer-by");
  assert.equal(pickThrough(["project", "shopkeeper"], walking(false, false)), 0);
});
