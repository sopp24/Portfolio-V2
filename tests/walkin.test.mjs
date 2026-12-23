// Phase 13: the shop's extra life (src/scene/behavior-core.js): the passer-by who walks in from the street now and then (enter -> browse ->
// buy -> leave), the two-person moment (a customer shows the other one a record), noticing the visitor, reacting to the music. Pure logic,
// the real shop's colliders (assets/shop/shop.json), the same layout as people.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createRng, inflate, insideBox, buildNavGraph, findPath, spotsFromColliders, createSpotBook, createShopper, createWalkIn, createMeeting,
  createNotice, createGroove, WALKIN, breathOf, glanceTurn, BREATH
} from "../src/scene/behavior-core.js";
import { ROOM, CAMERA, SHOPKEEPER_POS } from "../src/scene/layout.js";

const shop = JSON.parse(readFileSync(new URL("../assets/shop/shop.json", import.meta.url), "utf8"));
const COLLIDERS = shop.colliders;
const BOUNDS = { x0: ROOM.x0, z0: ROOM.zBack, x1: ROOM.x1, z1: ROOM.zFront };
const RADIUS = 0.28;
const KEEP_CLEAR = [{ ax: CAMERA.position.x, az: CAMERA.position.z, bx: SHOPKEEPER_POS.x, bz: SHOPKEEPER_POS.z, d: 0.7 }];
const SPOTS = spotsFromColliders(COLLIDERS, { radius: RADIUS, bounds: BOUNDS, keepClear: KEEP_CLEAR });
const GRAPH = buildNavGraph(COLLIDERS, { radius: RADIUS, bounds: BOUNDS, points: SPOTS });
const freeOf = (x, z, r = RADIUS - 0.02) => !COLLIDERS.some((b) => insideBox(x, z, inflate(b, r)));
const PAY = { x: 1.55, z: -2.84, yaw: 2.53 };   // people.js: in front of the counter, beside the line to the shopkeeper
const D = WALKIN.door;
const DT = 1 / 30;

// the shopkeeper's side of a sale (people.js: turns, takes the record, slips it into a bag, the register)
function keeper(W, { busy = () => false } = {}) {
  let t = 0;
  return (dt) => {
    const s = W.state;
    if (s.mode !== "pay" || busy()) { t = 0; return; }
    t += dt;
    if (t > 0.6 && s.serve === "wait") W.serve("take");
    if (t > 2.0 && s.serve === "take") W.serve("bag");
    if (t > 3.8 && s.serve === "bag") W.serve("done");
  };
}
function walkIn(seed = 5, opts) {
  const book = createSpotBook();
  const W = createWalkIn({ graph: GRAPH, spots: SPOTS, book, rng: createRng(seed), pay: PAY, opts });
  return { W, book };
}
// runs one walk-in until it is gone again; returns the events in order and checks every step
function runVisit(W, { player = null, seconds = 400, serve = keeper(W), onStep = null } = {}) {
  W.soon(0);
  const events = [], modes = [];
  let crossedAt = null;
  for (let t = 0; t < seconds; t += DT) {
    const p = typeof player === "function" ? player(t, W.state) : player;
    const prevZ = W.state.z;
    const s = W.update(DT, { player: p, others: [], active: true });
    serve(DT);
    events.push(...W.events);
    if (modes[modes.length - 1] !== s.mode) modes.push(s.mode);
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.yaw) && Number.isFinite(s.phase), "finite state");
    if (s.inside && ["browse", "to-counter", "to-door"].includes(s.mode)) assert.ok(freeOf(s.x, s.z, 0.12), `clear of the furniture (${s.x.toFixed(2)}, ${s.z.toFixed(2)}) ${s.mode}`);
    // it goes through the wall only by the door
    if (s.visible && (prevZ - D.zWall) * (s.z - D.zWall) < 0) { crossedAt = s.x; assert.ok(s.x > -0.05 + 0.2 && s.x < 1.45 - 0.2, `through the doorway (x ${s.x.toFixed(2)})`); }
    onStep?.(t, s);
    if (events.includes("gone")) return { events, modes, t, crossedAt };
  }
  return { events, modes, t: Infinity, crossedAt };
}

test("a walk-in: from the street through the door, browses, buys at the counter, leaves through the door and walks off", () => {
  let bought = 0;
  for (const seed of [5, 9, 14, 21, 33, 40]) {
    const { W, book } = walkIn(seed, { ...WALKIN, buy: 1 });
    const r = runVisit(W);
    assert.ok(Number.isFinite(r.t), `seed ${seed}: the visit ends (${r.modes.join(" > ")})`);
    const order = ["spawn", "door", "enter", "buy", "paid", "door", "exit", "gone"];
    assert.deepEqual(r.events, order, `seed ${seed}: ${r.events.join(" ")}`);
    assert.deepEqual(r.modes, ["street-in", "door-in", "browse", "to-counter", "pay", "to-door", "door-out", "street-out", "away"]);
    assert.ok(r.t < 240, `seed ${seed}: a visit of a few minutes at most (${r.t.toFixed(0)} s)`);
    assert.equal(W.state.visible, false);
    assert.equal(book.ownerOf("counter"), undefined, "the counter spot is free again");
    bought += W.state.bought;
  }
  assert.equal(bought, 6);
});

test("a walk-in who does not buy goes straight back to the door; one the shopkeeper never serves leaves after a while", () => {
  const { W } = walkIn(7, { ...WALKIN, buy: 0 });
  const r = runVisit(W);
  assert.deepEqual(r.events, ["spawn", "door", "enter", "door", "exit", "gone"]);
  const b = walkIn(8, { ...WALKIN, buy: 1 });
  const r2 = runVisit(b.W, { serve: () => {} });
  assert.ok(r2.events.includes("buy") && !r2.events.includes("paid"), r2.events.join(" "));
  assert.ok(Number.isFinite(r2.t) && b.W.state.bought === 0);
});

test("the walk-in waits for its turn: one at a time, every few minutes, only while the visitor is in the shop", () => {
  const { W } = walkIn(3);
  // the visitor outside: nobody comes
  for (let t = 0; t < 300; t += DT) W.update(DT, { player: null, others: [], active: false });
  assert.equal(W.state.mode, "away");
  const serve = keeper(W);
  const spawns = [];
  let visible = 0, t = 0;
  for (; t < 1800; t += DT) {
    W.update(DT, { player: null, others: [], active: true });
    serve(DT);
    if (W.events.includes("spawn")) { assert.equal(spawns.length, W.state.cycles, "never two at once"); spawns.push(t); }
    if (W.state.visible) visible += DT;
  }
  assert.ok(spawns[0] >= WALKIN.first[0] && spawns[0] <= WALKIN.first[1] + 1, `the first one after ~a minute (${spawns[0].toFixed(0)} s)`);
  assert.ok(spawns.length >= 5 && spawns.length <= 11, `${spawns.length} in 30 minutes`);
  for (let i = 1; i < spawns.length; i++) assert.ok(spawns[i] - spawns[i - 1] > WALKIN.every[0], "minutes apart");
  assert.ok(visible / t < 0.6, "the shop is not always busy");
  // not drawn yet: it waits for its drawing
  const late = walkIn(4).W;
  for (let k = 0; k < 120 * 30; k++) late.update(DT, { player: null, others: [], active: true, ready: false });
  assert.equal(late.state.mode, "away");
  late.update(DT, { player: null, others: [], active: true, ready: true });
  assert.equal(late.state.mode, "street-in");
});

test("no deadlock with the visitor in the doorway: the walk-in waits, then changes its mind (coming in) or squeezes past (leaving)", () => {
  const spots = [[0.7, 4.5], [0.7, 4.2], [0.7, 3.9], [0.4, 4.6], [1.0, 4.6], [0.7, 5.0], [0.3, 3.6], [1.1, 3.7], [0.7, 3.3]];
  for (const [x, z] of spots) {
    const { W } = walkIn(11);
    let minD = Infinity;
    const r = runVisit(W, { player: { x, z }, onStep: (t, s) => { if (s.visible) minD = Math.min(minD, Math.hypot(s.x - x, s.z - z)); } });
    assert.ok(Number.isFinite(r.t) && r.t < 260, `visitor at (${x}, ${z}): over in ${r.t.toFixed(0)} s (${r.modes.join(" > ")})`);
    assert.ok(minD > 0.3, `visitor at (${x}, ${z}): never walks into them (${minD.toFixed(2)} m)`);
  }
  // the visitor steps into the doorway while the walk-in is on its way out, and stays there
  for (const [x, z] of [[0.7, 4.3], [0.7, 4.7], [0.3, 4.0]]) {
    const { W } = walkIn(12, { ...WALKIN, buy: 0 });
    let minD = Infinity;
    const there = (s) => ["to-door", "door-out", "street-out", "away"].includes(s.mode);
    const r = runVisit(W, { player: (t, s) => (there(s) ? { x, z } : null), onStep: (t, s) => { if (there(s) && s.visible) minD = Math.min(minD, Math.hypot(s.x - x, s.z - z)); } });
    assert.ok(Number.isFinite(r.t) && r.t < 260, `leaving past (${x}, ${z}): ${r.modes.join(" > ")}`);
    assert.ok(minD > 0.3, `leaving past (${x}, ${z}): squeezes past, never into them (${minD.toFixed(2)} m)`);
    assert.ok(r.events.includes("exit"));
  }
  // the visitor walking back and forth across the doorway
  const { W } = walkIn(13);
  const r = runVisit(W, { player: (t) => ({ x: 0.7 + Math.sin(t * 0.4) * 1.1, z: 4.2 }) });
  assert.ok(Number.isFinite(r.t), r.modes.join(" > "));
});

test("the two-person moment: B walks over to A at its rack and shows it a record; A turns to B and nods; then both carry on", () => {
  const book = createSpotBook();
  const sa = SPOTS.find((s) => s.id.startsWith("left")), sb = SPOTS.find((s) => s.id === "cd") || SPOTS[1];
  const A = createShopper({ id: "a", graph: GRAPH, spots: SPOTS, book, rng: createRng(11), x: sa.x, z: sa.z, firstSpot: sa });
  const B = createShopper({ id: "b", graph: GRAPH, spots: SPOTS, book, rng: createRng(23), x: sb.x, z: sb.z, firstSpot: sb });
  const isFree = (x, z) => x > ROOM.x0 + RADIUS && x < ROOM.x1 - RADIUS && z > ROOM.zBack + RADIUS && z < ROOM.zFront - RADIUS && !GRAPH.boxes.some((b) => insideBox(x, z, b));
  const M = createMeeting({ shower: B, viewer: A, rng: createRng(41), isFree });
  const pa = { x: 0, z: 0, id: "a", walking: false }, pb = { x: 0, z: 0, id: "b", walking: false };
  let shows = 0, showT = 0, sawNod = false, sawRead = false, minGap = Infinity;
  for (let t = 0; t < 900; t += DT) {
    pa.x = A.state.x; pa.z = A.state.z; pa.walking = A.state.mode === "walk";
    pb.x = B.state.x; pb.z = B.state.z; pb.walking = B.state.mode === "walk";
    A.update(DT, { player: null, others: [pb] }); B.update(DT, { player: null, others: [pa] });
    const m = M.update(DT, { player: null });
    minGap = Math.min(minGap, Math.hypot(A.state.x - B.state.x, A.state.z - B.state.z));
    if (m.mode === "show") {
      showT += DT;
      if (A.state.act === "nod" && A.state.facing) sawNod = true;
      if (B.state.act === "read") sawRead = true;
      assert.ok(Math.hypot(A.state.x - B.state.x, A.state.z - B.state.z) < 1.0, "side by side");
    }
    for (const s of [A.state, B.state]) assert.ok(freeOf(s.x, s.z, 0.12) || s.mode !== "walk");
  }
  shows = M.state.count;
  assert.ok(shows >= 3, `it happens now and then (${shows} in 15 min)`);
  assert.ok(showT / shows > 3 && showT / shows < 6, "a brief moment");
  assert.ok(sawNod && sawRead, "A nods at the record B holds up");
  assert.ok(minGap > 0.5, `never on top of each other (${minGap.toFixed(2)} m)`);
  assert.ok(!A.isEngaged() || M.state.mode === "show");
  // the visitor starts talking to one of them: the moment is called off at once
  const M2 = createMeeting({ shower: B, viewer: A, rng: createRng(42), isFree, opts: { every: [5, 6], first: [0, 0.1], show: [4, 5], beside: 0.74, approachMax: 18 } });
  let called = false;
  for (let t = 0; t < 120 && !called; t += DT) {
    A.update(DT, { player: null, others: [pb] }); B.update(DT, { player: null, others: [pa] });
    const before = M2.state.mode;
    M2.update(DT, { busy: before !== "wait" });
    if (before !== "wait") { called = true; assert.equal(M2.state.mode, "wait"); assert.equal(B.state.goal, null); }
  }
  assert.ok(called);
});

test("noticing the visitor: a look up when they come close, not again until they leave and come back after a while", () => {
  const N = createNotice({ rng: createRng(1), cooldown: [10, 12] });
  let on = 0, starts = 0, prev = false;
  const run = (secs, dist, can = true) => { for (let t = 0; t < secs; t += DT) { const v = N.update(DT, dist, can); if (v && !prev) starts++; if (v) on += DT; prev = v; } };
  run(5, 4);           // far: nothing
  assert.equal(starts, 0);
  run(8, 1.2);         // comes close and stays: one look
  assert.equal(starts, 1);
  assert.ok(on > 1 && on < 2);
  run(3, 3);           // steps away and comes back at once: still cooling down
  run(3, 1.2);
  assert.equal(starts, 1);
  run(15, 3); run(2, 1.2);
  assert.equal(starts, 2, "after a while, again");
  run(15, 3); run(2, 1.2, false);
  assert.equal(starts, 2, "busy (walking, talking): no look");
  for (const d of [NaN, Infinity, -1]) assert.equal(typeof N.update(0.016, d, true), "boolean");
});

test("reacting to the music: now and then a nod or a foot tap while a record plays, never in silence, not in sync", () => {
  const a = createGroove({ rng: createRng(11) }), b = createGroove({ rng: createRng(23) });
  let silent = 0, nods = 0, taps = 0, both = 0, onA = 0;
  for (let t = 0; t < 120; t += DT) silent += a.update(DT, false, true) ? 1 : 0;
  assert.equal(silent, 0);
  let pa = 0;
  for (let t = 0; t < 900; t += DT) {
    const ka = a.update(DT, true, true), kb = b.update(DT, true, true);
    if (ka && !pa) (ka === 1 ? nods++ : taps++);
    pa = ka;
    if (ka) onA += DT;
    if (ka && kb) both += DT;
  }
  assert.ok(nods >= 5 && taps >= 3, `nods ${nods}, taps ${taps}`);
  assert.ok(onA / 900 < 0.3, "subtle: most of the time they just browse");
  assert.ok(both < onA * 0.5, "not in sync");
});

test("30 minutes of shop life: two regulars, the walk-ins, the two-person moment and a wandering visitor, no deadlock, no overlap", () => {
  const book = createSpotBook();
  const sa = SPOTS.find((s) => s.id.startsWith("left")), sb = SPOTS.find((s) => s.id === "cd") || SPOTS[1];
  const A = createShopper({ id: "a", graph: GRAPH, spots: SPOTS, book, rng: createRng(11), x: sa.x, z: sa.z, firstSpot: sa, speed: 0.84 });
  const B = createShopper({ id: "b", graph: GRAPH, spots: SPOTS, book, rng: createRng(23), x: sb.x, z: sb.z, firstSpot: sb, speed: 0.78 });
  const W = createWalkIn({ graph: GRAPH, spots: SPOTS, book, rng: createRng(31), pay: PAY });
  const isFree = (x, z) => !GRAPH.boxes.some((b) => insideBox(x, z, b)) && x > ROOM.x0 + RADIUS && x < ROOM.x1 - RADIUS && z > ROOM.zBack + RADIUS && z < ROOM.zFront - RADIUS;
  const M = createMeeting({ shower: B, viewer: A, rng: createRng(41), isFree });
  const pa = { x: 0, z: 0, id: "a", walking: false }, pb = { x: 0, z: 0, id: "b", walking: false }, pw = { x: 99, z: 99, id: "w", walking: false };
  const envA = { player: null, others: [pb, pw] }, envB = { player: null, others: [pa, pw] };
  const serve = keeper(W);
  // the visitor: walks from point to point round the furniture (now and then into the doorway), stops a while
  const rng = createRng(77), player = { x: 0, z: 3 };
  let route = null, ri = 0, pause = 2;
  const goals = [[0.7, 4.3], [0.7, 3.8], [-2, 1.5], [2.2, -2.4], [-0.2, -3.2], [2.0, 2.0], [-2.0, -3.8], [0, 3]];
  let maxWalk = { a: 0, b: 0 }, walkT = { a: 0, b: 0 }, minWalkInGap = Infinity, visit = 0, longestVisit = 0, meetings = 0, sameSpot = 0;
  for (let t = 0; t < 1800; t += DT) {
    if (!route) { pause -= DT; if (pause <= 0) { const g = goals[Math.floor(rng() * goals.length)]; route = findPath(GRAPH, player.x, player.z, g[0], g[1]); ri = 0; } }
    else {
      const q = route[ri], dx = q.x - player.x, dz = q.z - player.z, d = Math.hypot(dx, dz), step = 1.1 * DT;
      if (d <= step) { player.x = q.x; player.z = q.z; if (++ri >= route.length) { route = null; pause = 2 + rng() * 14; } }
      else { player.x += (dx / d) * step; player.z += (dz / d) * step; }
    }
    envA.player = envB.player = player;
    pa.x = A.state.x; pa.z = A.state.z; pa.walking = A.state.mode === "walk";
    pb.x = B.state.x; pb.z = B.state.z; pb.walking = B.state.mode === "walk";
    const w = W.state;
    if (w.inside) { pw.x = w.x; pw.z = w.z; pw.walking = w.act === "walk"; } else { pw.x = 99; pw.z = 99; }
    A.update(DT, envA); B.update(DT, envB);
    W.update(DT, { player, others: [pa, pb], active: true });
    serve(DT);
    M.update(DT, { player });
    for (const [k, s] of [["a", A.state], ["b", B.state]]) {
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z), "finite");
      if (s.mode === "walk") { walkT[k] += DT; maxWalk[k] = Math.max(maxWalk[k], walkT[k]); } else walkT[k] = 0;
    }
    if (A.state.spot && B.state.spot && A.state.spot.id === B.state.spot.id) sameSpot++;
    if (w.inside && w.mode !== "door-in" && w.mode !== "door-out") minWalkInGap = Math.min(minWalkInGap, Math.hypot(w.x - A.state.x, w.z - A.state.z), Math.hypot(w.x - B.state.x, w.z - B.state.z));
    if (w.visible) { visit += DT; longestVisit = Math.max(longestVisit, visit); } else visit = 0;
    meetings = M.state.count;
  }
  assert.equal(sameSpot, 0, "never the same spot");
  assert.ok(maxWalk.a < 30 && maxWalk.b < 30, `every walk ends (${maxWalk.a.toFixed(0)} / ${maxWalk.b.toFixed(0)} s)`);
  assert.ok(W.state.cycles >= 4, `walk-ins come and go (${W.state.cycles})`);
  assert.ok(W.state.bought >= 1, `some buy (${W.state.bought})`);
  assert.ok(longestVisit < 300, `every walk-in leaves again (${longestVisit.toFixed(0)} s)`);
  assert.ok(minWalkInGap > 0.45, `the walk-in keeps its distance from the regulars (${minWalkInGap.toFixed(2)} m)`);
  assert.ok(meetings >= 3, `B shows A a record now and then (${meetings})`);
});

// ---------------------------------------------------------------------------------------------- phase 15: talking to the walk-in
// a walk-in brought in and left browsing (returns at the first moment it can be talked to)
function browsing(seed) {
  const { W, book } = walkIn(seed, { ...WALKIN, buy: 1 });
  W.soon(0);
  for (let t = 0; t < 120; t += DT) {
    W.update(DT, { player: null, others: [], active: true });
    if (W.talkable()) return { W, book };
  }
  throw new Error(`seed ${seed}: never talkable (${W.state.mode})`);
}

test("walk-in talk: only inside, browsing or on its way to the counter, never near the doorway", () => {
  for (const seed of [5, 9, 14]) {
    const { W } = walkIn(seed, { ...WALKIN, buy: 1 });
    W.soon(0);
    let seen = 0;
    for (let t = 0; t < 400; t += DT) {
      const s = W.update(DT, { player: null, others: [], active: true });
      if (W.talkable()) {
        seen++;
        assert.ok(["browse", "to-counter"].includes(s.mode), `talkable in ${s.mode}`);
        assert.ok(Math.hypot(s.x - D.x, s.z - D.zIn) > WALKIN.talkClear, "away from the doorway");
      }
      if (W.events.includes("gone")) break;
    }
    assert.ok(seen > 0, `seed ${seed}: it could be talked to at some point`);
    assert.equal(W.engage(0, 0), false, "not once it is gone");
  }
});

test("walk-in talk: it stops facing the visitor, its timers wait, it resumes after a talk", () => {
  const { W } = browsing(9);
  const mode = W.state.mode;
  assert.ok(W.engage(W.state.x + 1.2, W.state.z));
  let x = W.state.x, z = W.state.z;
  for (let t = 0; t < 200; t += DT) {          // far longer than its browsing would last: it keeps talking
    W.update(DT, { player: { x: W.state.x + 1.2, z: W.state.z }, others: [], active: true });
  }
  assert.equal(W.state.mode, mode, "still where it was in its visit");
  assert.ok(Math.hypot(W.state.x - x, W.state.z - z) < 0.6, "it stood (eased out of a step at most)");
  assert.ok(W.state.facing, "it faces the visitor");
  assert.ok(W.talkedOut(), "talked long enough (it says goodbye next time)");
  W.disengage();
  assert.equal(W.state.talking, false);
  const r = runVisit(W, { seconds: 400 });
  assert.ok(r.events.includes("gone"), "then its visit goes on to the end");
});

test("walk-in talk: a goodbye sends it out through the door (no purchase), the counter stays free", () => {
  for (const seed of [5, 14, 21]) {
    const { W, book } = browsing(seed);
    assert.ok(W.engage(W.state.x, W.state.z + 1));
    for (let t = 0; t < 3; t += DT) W.update(DT, { player: null, others: [], active: true });
    W.disengage({ leave: true });
    assert.equal(W.talkable(), false, "leaving: not talkable again");
    const r = runVisit(W, { seconds: 300 });
    assert.ok(!r.events.includes("buy"), `seed ${seed}: it does not stop at the counter`);
    assert.deepEqual(r.events.filter((e) => e === "exit" || e === "gone"), ["exit", "gone"]);
    assert.equal(book.ownerOf("counter"), undefined);
    assert.equal(W.state.talkT, 0, "the next visit starts fresh");
  }
});

test("walk-in talk: a visitor standing in the doorway is never kept waiting by a talk (talk only away from it)", () => {
  // the visitor talks to it whenever it can, then stands in the doorway; it still gets out
  const { W } = browsing(33);
  W.engage(W.state.x, W.state.z + 1);
  for (let t = 0; t < 4; t += DT) W.update(DT, { player: null, others: [], active: true });
  W.disengage({ leave: true });
  const r = runVisit(W, { player: { x: D.x, z: D.zIn - 0.3 }, seconds: 400 });
  assert.ok(Number.isFinite(r.t), "it leaves");
});

// Phase 16: the cast's small life on paper
test("breath: a hair of rise while standing, none walking or under reduced motion", () => {
  let max = 0;
  for (let t = 0; t < 10; t += 0.05) max = Math.max(max, Math.abs(breathOf(t, 3)));
  assert.ok(max > BREATH.amp * 0.9 && max <= BREATH.amp + 1e-9, "the card rises and falls by at most the breath's amplitude");
  assert.ok(BREATH.amp < 0.006, "barely visible: under a centimetre on a 1.7 m figure");
  for (const t of [0.3, 1.1, 2.7]) {
    assert.equal(breathOf(t, 3, { standing: false }), 0);
    assert.equal(breathOf(t, 3, { reduced: true }), 0);
  }
  assert.notEqual(breathOf(1, 1), breathOf(1, 2), "each character breathes on its own phase");
  assert.equal(breathOf(NaN, 1), 0);
});
test("glance: a part turn toward the visitor, the short way round, never over the back", () => {
  assert.ok(Math.abs(glanceTurn(0, 1, 0.6) - 0.6) < 1e-9);
  assert.ok(Math.abs(glanceTurn(0.4, -0.6, 0.5) + 0.5) < 1e-9, "to the other side too");
  // across the +-pi seam it turns the short way (3 -> -3 is 0.28 rad, not 6)
  const t = glanceTurn(3, -3, 0.5);
  assert.ok(t > 0 && t < 0.2, "the short way round");
  // a visitor right behind: no turn (and so no flip from one side to the other as they pass behind)
  assert.equal(glanceTurn(0, Math.PI - 0.1), 0);
  assert.equal(glanceTurn(0, -Math.PI + 0.1), 0);
  for (let a = -Math.PI; a <= Math.PI; a += 0.05) assert.ok(Math.abs(glanceTurn(0, a)) <= 0.6 * 2.5 + 1e-9);
  assert.equal(glanceTurn(NaN, 1), 0);
});

// Phase 23, cast pass: the walk drawings run on across the hand-overs (street -> doorway -> the shopper inside -> doorway -> street):
// the phase moves by the distance walked, never more (it fell back to 0 at the door coming in, ~50 rad at once, and jumped going out);
// it runs backwards only for the step back from a crate (walked backwards)
test("walk-in: the walk phase is continuous through the door, in and out (no drawing jumps)", () => {
  for (const seed of [5, 9, 17]) {
    const { W } = walkIn(seed);
    let prev = null, maxStep = 0, back = 0;
    const r = runVisit(W, {
      onStep: (t, s) => {
        if (prev && prev.visible && s.visible) {
          const dp = s.phase - prev.phase, moved = Math.hypot(s.x - prev.x, s.z - prev.z);
          if (dp < -1e-9 && prev.mode !== "browse") back++;
          // 1.3 m per cycle (both strides)
          maxStep = Math.max(maxStep, Math.abs(dp) - (moved / 1.3) * Math.PI * 2);
        }
        prev = { ...s };
      }
    });
    assert.ok(r.events.includes("enter") && r.events.includes("gone"), `seed ${seed}: a whole visit`);
    assert.equal(back, 0, `seed ${seed}: the phase goes back only for a step back while browsing`);
    assert.ok(maxStep < 0.05, `seed ${seed}: the phase moves with the feet (excess ${maxStep.toFixed(3)} rad)`);
  }
});

// Phase 23: the shopkeeper's late sheet is asked for after 6 s inside the shop in wall-clock time. Counted in frame steps (clamped to
// 0.1 s), at 2 fps it took 30 s; headless at medium it never came within 25 s of entering (the decor agent's report).
test("shopkeeper late sheet: 6 wall-clock seconds inside, whatever the frame rate; a hidden tab's gap counts 0.5 s at most", async () => {
  const { keeperLateDue, KEEPER_LATE_AFTER } = await import("../src/scene/behavior-core.js");
  assert.equal(KEEPER_LATE_AFTER, 6);
  const at = (fps) => { const c = {}; let t = 100; for (let i = 0; i < 1000; i++) { t += 1 / fps; if (keeperLateDue(c, true, t, Math.min(1 / fps, 0.1))) return t - 100; } return Infinity; };
  for (const fps of [2, 5, 30, 60]) assert.ok(Math.abs(at(fps) - 6) < 0.6, `${fps} fps: asked after ${at(fps).toFixed(2)} s`);
  const c = {};
  keeperLateDue(c, true, 10, 0.016); keeperLateDue(c, true, 40, 0.016);
  assert.ok(c.insideT <= 0.5 + 1e-9, "a 30 s gap (hidden tab) counts 0.5 s");
  keeperLateDue(c, false, 41, 0.016); keeperLateDue(c, true, 50, 0.016);
  assert.ok(c.insideT <= 0.5 + 1e-9, "time outside the shop does not count");
  const d = {}; let n = 0; while (!keeperLateDue(d, true, null, 0.1)) n++;
  assert.ok(n >= 59 && n <= 60, "no clock: the frame steps");
});
