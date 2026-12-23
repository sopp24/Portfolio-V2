// Pure logic of the shop's living characters (people.js, phase 9c): the customers wander from rack to rack and the shopkeeper keeps busy
// behind the counter. Here: a seeded random source, a waypoint graph built from the shop's colliders (world.getColliders() / the baked
// shop's named boxes), shortest paths, the standing spots in front of each crate / rack / shelf (facing it), what a customer does at a
// spot (a visit plan), spot reservations (two customers never head for the same spot), the customer's state machine (walk with ease in /
// out, turn, wait or side-step for the visitor and the other customer, act) and the shopkeeper's chores. Phase 13: the walk-in who comes
// in from the street now and then (createWalkIn), a customer showing the other one a record (createMeeting), looking up at the visitor
// (createNotice), reacting to the music (createGroove). No three.js, no allocation in the per-frame updates (the walk-in builds its
// shopper when it steps in): unit-tested in tests/behavior.test.mjs and tests/walkin.test.mjs.

// ------------------------------------------------------------------------------------------------ small helpers
/** A seeded random source (mulberry32): () => [0, 1). The same seed always gives the same life. */
export function createRng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const range = (rng, a, b) => a + (b - a) * rng();
export const wrapAngle = (a) => { const t = (a + Math.PI) % (Math.PI * 2); return (t < 0 ? t + Math.PI * 2 : t) - Math.PI; };
/** Turns angle `a` toward `b` (radians) by at most `step`. */
export function turnToward(a, b, step) {
  const d = wrapAngle(b - a);
  return Math.abs(d) <= step ? b : a + Math.sign(d) * step;
}
/** The yaw that faces direction (dx, dz): 0 faces +z (a character's front), pi / 2 faces +x. */
export const yawOf = (dx, dz) => Math.atan2(dx, dz);

// ------------------------------------------------------------------------------------------------ small life (phase 16)
/**
 * A paper cutout breathing: the card rises a hair (a fraction of its height, ~0.35 %) on a slow breath (~4 s, each character its own
 * phase), only standing (never walking: the walk drawings bob already) and never under reduced motion. Pure: no allocation.
 */
export const BREATH = { amp: 0.0035, rate: 1.55 };
export function breathOf(elapsed, seed = 0, { standing = true, reduced = false } = {}) {
  if (reduced || !standing || !Number.isFinite(elapsed)) return 0;
  return BREATH.amp * Math.sin(elapsed * BREATH.rate + seed * 1.7);
}
/**
 * A glance turns the card part of the way (`share`) from where it faces (`base`) toward the visitor (`to`): the drawing then flips toward the
 * three-quarter front, the paper way of looking over at someone. Returns the turn to add to `base` (radians, the short way round); none
 * for a visitor more than `behind` rad off (nobody looks straight over their back), so the wanted turn never flips sides. The caller eases
 * its current turn toward this one (no wrap-around jump: turns stay within +-share * behind).
 */
export function glanceTurn(base, to, share = 0.6, behind = 2.5) {
  if (!Number.isFinite(base) || !Number.isFinite(to)) return 0;
  const d = wrapAngle(to - base);
  return Math.abs(d) <= behind ? d * share : 0;
}

// ------------------------------------------------------------------------------------------------ geometry
export const inflate = (b, r) => ({ x0: b.x0 - r, z0: b.z0 - r, x1: b.x1 + r, z1: b.z1 + r, name: b.name });
export const insideBox = (x, z, b, eps = 1e-6) => x > b.x0 + eps && x < b.x1 - eps && z > b.z0 + eps && z < b.z1 - eps;
/** Does segment a-b pass through the open interior of box b? (slab test) */
export function segmentHitsBox(ax, az, bx, bz, b) {
  const dx = bx - ax, dz = bz - az;
  let t0 = 0, t1 = 1;
  const clip = (p, q) => {
    if (Math.abs(p) < 1e-12) return q > 0;
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    return true;
  };
  const e = 1e-6;
  if (!clip(-dx, ax - (b.x0 + e)) || !clip(dx, (b.x1 - e) - ax) || !clip(-dz, az - (b.z0 + e)) || !clip(dz, (b.z1 - e) - az)) return false;
  return t1 - t0 > 1e-9;
}
/** Is segment a-b clear of all boxes? Boxes holding an end point are ignored (a character standing inside a margin may leave it). */
export function segmentClear(ax, az, bx, bz, boxes) {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (insideBox(ax, az, b) || insideBox(bx, bz, b)) continue;
    if (segmentHitsBox(ax, az, bx, bz, b)) return false;
  }
  return true;
}
const inBounds = (x, z, B) => !B || (x >= B.x0 && x <= B.x1 && z >= B.z0 && z <= B.z1);
const blockedAt = (x, z, boxes) => boxes.some((b) => insideBox(x, z, b));

// ------------------------------------------------------------------------------------------------ the waypoint graph
/**
 * A visibility graph for a walker of `radius`: the corners of every (inflated) collider plus extra `points` (the standing spots), linked
 * where the straight line between them is clear. colliders: [{ x0, z0, x1, z1, name }]; bounds: the walkable rectangle (the room).
 * Returns { nodes: [{ x, z }], adj: [[{ j, d }]], boxes (inflated), bounds, radius }.
 */
export function buildNavGraph(colliders, { radius = 0.3, margin = 0.06, bounds = null, points = [] } = {}) {
  const boxes = colliders.map((b) => inflate(b, radius));
  const B = bounds ? { x0: bounds.x0 + radius, z0: bounds.z0 + radius, x1: bounds.x1 - radius, z1: bounds.z1 - radius } : null;
  const nodes = [];
  const push = (x, z) => { if (inBounds(x, z, B) && !blockedAt(x, z, boxes) && !nodes.some((n) => Math.hypot(n.x - x, n.z - z) < 0.05)) nodes.push({ x, z }); };
  for (const b of boxes) {
    const m = margin;
    push(b.x0 - m, b.z0 - m); push(b.x1 + m, b.z0 - m); push(b.x0 - m, b.z1 + m); push(b.x1 + m, b.z1 + m);
  }
  for (const p of points) push(p.x, p.z);
  const adj = nodes.map(() => []);
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], c = nodes[j];
    if (segmentClear(a.x, a.z, c.x, c.z, boxes)) { const d = Math.hypot(a.x - c.x, a.z - c.z); adj[i].push({ j, d }); adj[j].push({ j: i, d }); }
  }
  return { nodes, adj, boxes, bounds: B, radius };
}

/**
 * Shortest path from (ax, az) to (bx, bz) through the graph. `extra`: temporary obstacles (boxes, not inflated: the visitor, a customer).
 * Returns the points to walk through (the goal last, the start excluded) or null.
 */
export function findPath(graph, ax, az, bx, bz, extra = null) {
  const all = extra && extra.length ? graph.boxes.concat(extra) : graph.boxes;
  if (segmentClear(ax, az, bx, bz, all)) return [{ x: bx, z: bz }];
  const { nodes, adj } = graph, n = nodes.length;
  const S = n, G = n + 1;
  const dist = new Float64Array(n + 2).fill(Infinity), prev = new Int32Array(n + 2).fill(-1), done = new Uint8Array(n + 2);
  const P = (i) => (i === S ? { x: ax, z: az } : i === G ? { x: bx, z: bz } : nodes[i]);
  const clearExtra = (p, q) => !extra || !extra.length || segmentClear(p.x, p.z, q.x, q.z, extra);
  // waypoints inside a temporary obstacle are out of use
  if (extra && extra.length) for (let i = 0; i < n; i++) if (blockedAt(nodes[i].x, nodes[i].z, extra)) done[i] = 1;
  dist[S] = 0;
  for (;;) {
    let u = -1, best = Infinity;
    for (let i = 0; i < n + 2; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u < 0 || u === G) break;
    done[u] = 1;
    const pu = P(u);
    const relax = (v, d) => { if (!done[v] && dist[u] + d < dist[v]) { dist[v] = dist[u] + d; prev[v] = u; } };
    if (u === S) {
      for (let v = 0; v < n; v++) if (segmentClear(ax, az, nodes[v].x, nodes[v].z, all)) relax(v, Math.hypot(nodes[v].x - ax, nodes[v].z - az));
    } else {
      for (const e of adj[u]) if (clearExtra(pu, nodes[e.j])) relax(e.j, e.d);
      if (segmentClear(pu.x, pu.z, bx, bz, all)) relax(G, Math.hypot(bx - pu.x, bz - pu.z));
    }
  }
  if (!Number.isFinite(dist[G])) return null;
  const out = [];
  for (let v = G; v !== S && v >= 0; v = prev[v]) out.push(P(v));
  return out.reverse().map((p) => ({ x: p.x, z: p.z }));
}
export function pathLength(points, x = points[0]?.x ?? 0, z = points[0]?.z ?? 0) {
  let L = 0, px = x, pz = z;
  for (const p of points) { L += Math.hypot(p.x - px, p.z - pz); px = p.x; pz = p.z; }
  return L;
}
/** Distance from point p to segment a-b (2D). */
export function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
  const t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)) : 0;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

// ------------------------------------------------------------------------------------------------ the standing spots
/**
 * Standing spots from the shop's named colliders (the baked shop's boxes; the layout's footprints carry the same names): in front of
 * each crate run / rack / shelf, facing it. kinds: crate (dig through records), wall (look up at the ledges / posters), shelf, listen (the
 * listening corner), counter (a nod to the shopkeeper). `keepClear`: segments [{ ax, az, bx, bz, d }] no spot may stand near (the line
 * from the visitor's home to the shopkeeper, so a customer never parks in front of him). Returns [{ id, x, z, yaw, kind }].
 */
export function spotsFromColliders(colliders, { radius = 0.3, gap = 0.42, keepClear = [], bounds = null } = {}) {
  const by = (name) => colliders.find((c) => c.name === name);
  const spots = [];
  const add = (id, x, z, yaw, kind) => spots.push({ id, x: +x.toFixed(3), z: +z.toFixed(3), yaw, kind });
  const along = (z0, z1, step) => { const n = Math.max(1, Math.round((z1 - z0) / step)); return Array.from({ length: n }, (_, i) => z0 + ((i + 0.5) * (z1 - z0)) / n); };
  const L = by("wall-run-left");
  if (L) along(L.z0 + 0.2, L.z1 - 0.3, 1.0).forEach((z, i) => add(`left-${i}`, L.x1 + gap, z, -Math.PI / 2, i % 2 ? "wall" : "crate"));
  const R = by("wall-run-right");
  if (R) along(R.z0 + 0.2, R.z1 - 0.2, 0.9).forEach((z, i) => add(`right-${i}`, R.x0 - gap, z, Math.PI / 2, i % 2 ? "wall" : "crate"));
  const I = by("island");
  if (I) {
    // the island's sides (its head, the project crates, stays free for the visitor)
    along(I.z0 + 0.3, I.z1 - 0.9, 0.95).forEach((z, i) => {
      add(`island-l${i}`, I.x0 - gap, z, Math.PI / 2, "crate");
      add(`island-r${i}`, I.x1 + gap, z, -Math.PI / 2, "crate");
    });
  }
  const cd = by("cd-shelf");
  if (cd) add("cd", cd.x0 - gap, (cd.z0 + cd.z1) / 2, Math.PI / 2, "shelf");
  const hifi = by("hifi-tower");
  if (hifi) add("listen", hifi.x0 - gap - 0.05, (hifi.z0 + hifi.z1) / 2, Math.PI / 2, "listen");
  const counter = by("counter");
  if (counter) add("counter", counter.x0 - gap + 0.1, counter.z1 - 0.12, Math.PI / 2, "counter");
  const sofa = by("sofa");
  if (sofa) add("lounge", (sofa.x0 + sofa.x1) / 2, sofa.z1 + gap + 0.15, Math.PI, "wall");
  const back = by("wall-back");
  if (back) add("window", -0.1, back.z1 + 0.6, Math.PI, "wall");
  // keep the spots a walker can stand on, away from the kept-clear lines and from each other
  const boxes = colliders.map((b) => inflate(b, radius - 0.04));
  const B = bounds ? { x0: bounds.x0 + radius, z0: bounds.z0 + radius, x1: bounds.x1 - radius, z1: bounds.z1 - radius } : null;
  const out = [];
  for (const s of spots) {
    if (!inBounds(s.x, s.z, B) || blockedAt(s.x, s.z, boxes)) continue;
    if (keepClear.some((k) => distToSegment(s.x, s.z, k.ax, k.az, k.bx, k.bz) < (k.d ?? 0.6))) continue;
    if (out.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < 0.7)) continue;
    out.push(s);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ what a customer does at a spot
/** Acts: walk, stand, dig, pull, read, look, glance, nod, listen. A visit plan: [{ act, dur, back? (metres: a step back first) }]. */
export function planVisit(kind, rng) {
  const s = [];
  const add = (act, a, b, extra) => s.push({ act, dur: range(rng, a, b), ...extra });
  if (kind === "crate") {
    add("dig", 4.5, 10);
    if (rng() < 0.7) { add("pull", 2.2, 3.4); add("read", 1.8, 3.2); if (rng() < 0.2) add("glance", 1.0, 1.8); add("dig", 1.2, 2.2); }
    if (rng() < 0.5) add("dig", 2.5, 6);
    if (rng() < 0.45) add("look", 2.0, 4.0, { back: 0.3 });
  } else if (kind === "wall" || kind === "shelf") {
    add("look", 3.0, 6.0);
    if (rng() < 0.5) add("glance", 1.2, 2.2);
    if (rng() < 0.45) add("look", 2.0, 4.0);
  } else if (kind === "listen") {
    add("stand", 0.8, 1.6);
    add("listen", 6, 12);
  } else if (kind === "counter") {
    add("stand", 0.8, 1.8);
    add("nod", 1.0, 1.4);
    add("stand", 1.6, 3.5);
  } else add("stand", 2, 4);
  if (rng() < 0.4) add("glance", 1.2, 2.6);
  if (rng() < 0.35) add("stand", 0.6, 1.4);
  return s;
}

/** Spot reservations: a spot belongs to one customer from the moment it heads for it until it leaves. */
export function createSpotBook() {
  const owner = new Map();
  return {
    reserve(id, who) { const o = owner.get(id); if (o !== undefined && o !== who) return false; owner.set(id, who); return true; },
    release(id, who) { if (owner.get(id) === who) owner.delete(id); },
    isFree: (id, who) => { const o = owner.get(id); return o === undefined || o === who; },
    ownerOf: (id) => owner.get(id)
  };
}

const KIND_WEIGHT = { crate: 3, wall: 1.3, shelf: 1.1, listen: 0.7, counter: 0.6 };
/** Picks the next spot: free, not recently visited, weighted by kind and by a comfortable walking distance. */
export function chooseSpot(spots, book, who, { rng, x = 0, z = 0, recent = [] } = {}) {
  let total = 0;
  const w = spots.map((s) => {
    if (!book.isFree(s.id, who) || recent.includes(s.id)) return 0;
    const d = Math.hypot(s.x - x, s.z - z);
    const v = (KIND_WEIGHT[s.kind] ?? 1) / (1 + Math.abs(d - 3) * 0.35);
    total += v;
    return v;
  });
  if (total <= 0) return null;
  let r = rng() * total;
  for (let i = 0; i < spots.length; i++) { r -= w[i]; if (r <= 0 && w[i] > 0) return spots[i]; }
  return spots[w.findLastIndex((v) => v > 0)] || null;
}

// ------------------------------------------------------------------------------------------------ a customer
export const SHOPPER = {
  speed: 0.82,         // m/s, cruising
  accel: 1.4,          // m/s2 (ease in)
  decel: 1.1,          // m/s2 (ease out before the spot)
  turnRate: 5.5,       // rad/s while walking
  settleRate: 3.0,     // rad/s turning to face the rack
  faceRate: 4.0,       // rad/s turning to face the visitor who talks to them (the "engaged" state)
  stride: 1.3,         // m per gait cycle (two steps): drives the walk drawings
  personal: 0.8,       // m: the visitor's personal space (a customer waits / side-steps)
  // phase 10: two customers crossing kept too close (the paper cards overlapped on screen). The one who yields (the second by id, or the
  // one meeting a customer standing still) sees the other from `others` metres ahead and side-steps early, round a wider box; the one with
  // the right of way only reacts inside `othersPriority` (it carries on while the other makes room: no mirrored dance).
  others: 1.5,         // m: how far ahead another customer in the lane makes the one who yields slow down
  othersPriority: 0.85,// m: the same for the one with the right of way
  otherPersonal: 0.62, // m: no customer comes closer than this to another one (whatever the lane)
  lane: { player: 0.6, other: 0.62 },   // m: half-width of the walking lane checked for the visitor / the other customer
  maxRepaths: 6,       // side-steps in one walk before choosing another spot (no dancing round each other)
  retry: 0.5,          // s between two attempts to side-step a blocker (the first one at once)
  giveUp: 4.5          // s of waiting before choosing another spot
};

/**
 * A customer's life: plan -> walk -> act at the spot -> plan... update(dt, env) mutates and returns the state
 * { x, z, yaw, act, phase (walk phase, radians), mode, spot, facing }. env: { player: { x, z } | null, others: [{ x, z, id?, walking? }] }
 * (`id`: who has the right of way when two customers meet, the smaller id; `walking: false`: a customer standing still, which the other
 * always walks round early).
 * Phase 10, talking to the visitor: engage(x, z) puts the customer in the "engaged" state: it stops politely (eases out along its way),
 * turns to face (x, z) (call again to follow the visitor), and its schedule is paused (the visit's step timer, the idle timer and the
 * walk all wait; its spot stays reserved). disengage() resumes exactly where it was: the visit goes on, a walk is re-planned from where it
 * stopped. `facing` is true once it faces the visitor (within ~20 degrees).
 */
export function createShopper({ id, graph, spots, book, rng, x, z, yaw = 0, speed = SHOPPER.speed, firstSpot = null, maxVisits = Infinity }) {
  const st = { id, x, z, yaw, act: "stand", phase: 0, mode: "plan", spot: null, path: null, pathI: 0, v: 0, retry: 0, stuck: 0, repaths: 0,
    steps: null, stepI: 0, stepT: 0, idle: 0, recent: [], walked: 0, baseX: x, baseZ: z, speed, dirX: Math.sin(yaw), dirZ: Math.cos(yaw),
    engagedFrom: null, engagedAct: null, lookX: 0, lookZ: 0, facing: false, visits: 0, goal: null, roomX: 0, roomZ: 0 };
  // phase 18: making room for the visitor who walks right up to it at a rack (the offset is added to where it stands)
  const room = createMakeRoom();
  let roomOthers = null;
  const roomFree = (x, z) => {
    if (graph.boxes.some((b) => insideBox(x, z, b))) return false;
    if (graph.bounds && !(x > graph.bounds.x0 && x < graph.bounds.x1 && z > graph.bounds.z0 && z < graph.bounds.z1)) return false;
    if (roomOthers) for (const o of roomOthers) if (Math.hypot(o.x - x, o.z - z) < SHOPPER.otherPersonal) return false;
    return true;
  };
  if (firstSpot && book.reserve(firstSpot.id, id)) {
    // starts at its first spot, already busy
    st.spot = firstSpot; st.x = firstSpot.x; st.z = firstSpot.z; st.yaw = firstSpot.yaw;
    st.mode = "act"; st.steps = planVisit(firstSpot.kind, rng); st.stepI = 0; st.stepT = range(rng, 0, 2); st.baseX = st.x; st.baseZ = st.z;
    st.act = st.steps[0].act;
  }
  const extraBox = [{ x0: 0, z0: 0, x1: 0, z1: 0 }];
  const setBox = (p, h) => { const b = extraBox[0]; b.x0 = p.x - h; b.x1 = p.x + h; b.z0 = p.z - h; b.z1 = p.z + h; return extraBox; };

  function leave() {
    if (st.spot && st.spot.kind !== "goal") { book.release(st.spot.id, id); st.recent.push(st.spot.id); if (st.recent.length > 3) st.recent.shift(); }
    st.spot = null; st.mode = "plan";
  }
  const idleFor = (a, b) => { st.mode = "idle"; st.idle = range(rng, a, b); st.act = "stand"; };
  function plan(env) {
    const p = env?.player;
    if (st.goal) {
      // phase 13: walking to a given point (the counter, the door, beside another customer), not to a rack: no booking, no visit
      const g = st.goal;
      if (p && Math.hypot(p.x - g.x, p.z - g.z) < 0.45) { idleFor(0.5, 1.0); return; }
      const path = findPath(graph, st.x, st.z, g.x, g.z, p && Math.hypot(p.x - st.x, p.z - st.z) > 0.5 ? setBox(p, 0.45) : null) || findPath(graph, st.x, st.z, g.x, g.z);
      if (!path) { idleFor(0.8, 1.6); return; }
      st.spot = g; st.path = path; st.pathI = 0; st.mode = "walk"; st.retry = 0; st.stuck = 0; st.repaths = 0; st.act = "walk";
      return;
    }
    // phase 13: a passer-by browses a rack or two, then it is done (createWalkIn decides what comes next)
    if (st.visits >= maxVisits) { st.mode = "done"; st.act = "stand"; return; }
    const next = chooseSpot(spots, book, id, { rng, x: st.x, z: st.z, recent: st.recent });
    if (!next || !book.reserve(next.id, id)) { st.mode = "idle"; st.idle = range(rng, 0.8, 2); st.act = "stand"; return; }
    // the visitor is an obstacle from the start (unless standing on the spot: then the customer picks another one)
    if (p && Math.hypot(p.x - next.x, p.z - next.z) < 0.7) { book.release(next.id, id); st.mode = "idle"; st.idle = range(rng, 0.5, 1.2); st.act = "stand"; return; }
    const path = findPath(graph, st.x, st.z, next.x, next.z, p && Math.hypot(p.x - st.x, p.z - st.z) > 0.5 ? setBox(p, 0.45) : null);
    if (!path) { book.release(next.id, id); st.mode = "idle"; st.idle = range(rng, 0.8, 2); st.act = "stand"; return; }
    st.spot = next; st.path = path; st.pathI = 0; st.mode = "walk"; st.retry = 0; st.stuck = 0; st.repaths = 0; st.act = "walk";
  }
  // something in the way: the visitor or the other customer in the walking lane ahead (lateral distance), or the visitor right next to it
  // (personal space); passing alongside is fine, someone behind is ignored
  function inWay(p, dirX, dirZ, lateral, ahead, personal) {
    const dx = p.x - st.x, dz = p.z - st.z, d = Math.hypot(dx, dz);
    const along = dx * dirX + dz * dirZ;
    if (d < personal && along > -0.1 * d) return true;
    if (along <= 0 || along > ahead) return false;
    return Math.abs(dx * dirZ - dz * dirX) < lateral;
  }
  function blockerAhead(env, dirX, dirZ) {
    const L = SHOPPER.lane;
    if (env?.player && inWay(env.player, dirX, dirZ, L.player, SHOPPER.personal + 0.2, SHOPPER.personal * 0.62)) return env.player;
    const others = env?.others || [];
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      // right of way: the smaller id, unless the other one stands still (then it is simply an obstacle to walk round early)
      const priority = o.walking !== false && o.id !== undefined && String(id) < String(o.id);
      if (inWay(o, dirX, dirZ, L.other, priority ? SHOPPER.othersPriority : SHOPPER.others, SHOPPER.otherPersonal)) return o;
    }
    return null;
  }

  // ---- the engaged state (talking to the visitor)
  // `act` (phase 13): what it does while turned to (x, z): "talk" (the visitor talks to it, the default) or e.g. "nod" (another customer
  // shows it a record)
  function engage(px, pz, { act = null } = {}) {
    if (st.mode !== "engaged") { st.engagedFrom = st.mode; st.mode = "engaged"; st.facing = false; }
    if (Number.isFinite(px) && Number.isFinite(pz)) { st.lookX = px; st.lookZ = pz; }
    st.engagedAct = act;
    return st;
  }
  function disengage() {
    if (st.mode !== "engaged") return st;
    const from = st.engagedFrom;
    st.engagedFrom = null; st.engagedAct = null; st.facing = false; st.v = 0;
    if (from === "walk" && st.spot) {
      // walk on to the same spot, from where it stopped
      const path = findPath(graph, st.x, st.z, st.spot.x, st.spot.z);
      if (path) { st.path = path; st.pathI = 0; st.mode = "walk"; st.retry = 0; st.stuck = 0; st.repaths = 0; st.act = "stand"; }
      else { leave(); st.mode = "idle"; st.idle = 0.6; st.act = "stand"; }
    } else if (from === "act" && st.spot) { st.mode = "act"; st.act = st.steps[st.stepI]?.act || "stand"; }
    else { st.mode = from === "idle" ? "idle" : "plan"; st.act = "stand"; }
    return st;
  }
  function updateEngaged(dt) {
    if (st.v > 0) {
      // a polite stop: ease out along the way it was walking (at most ~10 cm), then turn
      st.v = Math.max(0, st.v - SHOPPER.decel * 3 * dt);
      const step = st.v * dt;
      st.x += st.dirX * step; st.z += st.dirZ * step;
      st.walked += step;
      st.phase = (st.walked / SHOPPER.stride) * Math.PI * 2;
    }
    const dx = st.lookX - st.x, dz = st.lookZ - st.z;
    if (st.v < 0.05 && dx * dx + dz * dz > 1e-4) {
      const want = yawOf(dx, dz);
      st.yaw = turnToward(st.yaw, want, SHOPPER.faceRate * dt);
      st.facing = Math.abs(wrapAngle(want - st.yaw)) < 0.35;
    }
    st.act = st.v > 0.05 ? "walk" : st.engagedAct || "talk";
    return st;
  }

  // ---- phase 13: walking to a point (the counter, the door, beside another customer); `act`: what it does once there
  function goTo(gx, gz, gyaw = NaN, { act = "stand" } = {}) {
    if (!Number.isFinite(gx) || !Number.isFinite(gz)) return st;
    const engaged = st.mode === "engaged";
    if (st.spot && st.spot.kind !== "goal") leave();
    st.spot = null;
    if (engaged) { st.mode = "engaged"; st.engagedFrom = "plan"; } else st.mode = "plan";
    st.goal = { id: "goal:" + id, x: gx, z: gz, yaw: gyaw, kind: "goal", act };
    return st;
  }
  function clearGoal() {
    if (!st.goal) return st;
    st.goal = null;
    if (st.spot?.kind === "goal") st.spot = null;
    if (st.mode === "engaged") st.engagedFrom = "plan";
    else if (st.mode === "arrived" || st.mode === "walk" || st.mode === "idle") { st.mode = "plan"; st.act = "stand"; }
    return st;
  }

  function update(dt, env = null) {
    dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    if (st.mode === "engaged") return updateEngaged(dt);
    if (st.mode === "done") { st.act = "stand"; return st; }
    if (st.mode === "arrived") {
      const g = st.goal;
      if (g && Number.isFinite(g.yaw)) st.yaw = turnToward(st.yaw, g.yaw, SHOPPER.settleRate * dt);
      st.act = g?.act || "stand";
      return st;
    }
    if (st.mode === "idle") { st.idle -= dt; st.act = "stand"; if (st.idle <= 0) st.mode = "plan"; return st; }
    if (st.mode === "plan") { plan(env); if (st.mode !== "walk") return st; }
    if (st.mode === "walk") {
      const t = st.path[st.pathI];
      let dx = t.x - st.x, dz = t.z - st.z;
      const d = Math.hypot(dx, dz);
      const dirX = d > 1e-6 ? dx / d : Math.sin(st.yaw), dirZ = d > 1e-6 ? dz / d : Math.cos(st.yaw);
      st.dirX = dirX; st.dirZ = dirZ;
      let remaining = d;
      for (let i = st.pathI + 1, px = t.x, pz = t.z; i < st.path.length; px = st.path[i].x, pz = st.path[i].z, i++) remaining += Math.hypot(st.path[i].x - px, st.path[i].z - pz);
      const blocker = blockerAhead(env, dirX, dirZ);
      if (blocker) {
        st.v = Math.max(0, st.v - SHOPPER.decel * 2.5 * dt);
        st.stuck += dt;
        st.retry -= dt;
        if (st.retry <= 0) {
          // side-step: a new path round the blocker (taken only if its first leg leads away from it); else wait a moment
          st.retry = SHOPPER.retry;
          const half = blocker === env.player ? SHOPPER.lane.player + 0.05 : SHOPPER.lane.other + 0.08;
          st.repaths++;
          const path = findPath(graph, st.x, st.z, st.spot.x, st.spot.z, setBox(blocker, half));
          if (path && !segmentHitsBox(st.x, st.z, path[0].x, path[0].z, extraBox[0])) {
            // a detour much longer than the way left (round the whole island because someone stands in the only aisle): go elsewhere
            if (pathLength(path, st.x, st.z) > remaining * 1.8 + 1.5) { leave(); st.mode = "idle"; st.idle = range(rng, 0.4, 1.0); st.act = "stand"; return st; }
            const lx = path[0].x - st.x, lz = path[0].z - st.z, ll = Math.hypot(lx, lz) || 1;
            const bx = blocker.x - st.x, bz = blocker.z - st.z, bl = Math.hypot(bx, bz) || 1;
            if ((lx * bx + lz * bz) / (ll * bl) < 0.5) { st.path = path; st.pathI = 0; st.v = Math.max(st.v, 0.15); }
          }
        }
        if (st.v < 0.05) st.act = "stand";
        if (st.stuck > SHOPPER.giveUp || st.repaths > SHOPPER.maxRepaths) { leave(); idleFor(0.5, 1.5); }
        return st;
      }
      st.retry = 0; st.stuck = Math.max(0, st.stuck - dt * 0.25);
      const vMax = Math.min(st.speed, Math.sqrt(2 * SHOPPER.decel * remaining) + 0.12);
      st.v = Math.min(vMax, st.v + SHOPPER.accel * dt);
      const step = Math.min(st.v * dt, d);
      st.x += dirX * step; st.z += dirZ * step;
      st.walked += step;
      st.phase = (st.walked / SHOPPER.stride) * Math.PI * 2;
      if (d > 0.02) st.yaw = turnToward(st.yaw, yawOf(dirX, dirZ), SHOPPER.turnRate * dt);
      st.act = st.v > 0.05 ? "walk" : "stand";
      if (d - step < 0.02) {
        st.pathI++;
        if (st.pathI >= st.path.length) {
          st.x = st.spot.x; st.z = st.spot.z; st.baseX = st.x; st.baseZ = st.z; st.v = 0; room.reset(); st.roomX = st.roomZ = 0;
          if (st.spot.kind === "goal") { st.mode = "arrived"; st.act = st.spot.act || "stand"; return st; }
          st.mode = "act"; st.steps = planVisit(st.spot.kind, rng); st.stepI = 0; st.stepT = 0; st.act = st.steps[0].act;
        }
      }
      return st;
    }
    // act at the spot: face the rack, play the steps
    st.yaw = turnToward(st.yaw, st.spot.yaw, SHOPPER.settleRate * dt);
    const s = st.steps[st.stepI];
    st.stepT += dt;
    st.act = s.act;
    if (s.back) {
      // a step back from the rack (to look up at the ledges), eased over 0.8 s
      const u = Math.min(1, st.stepT / 0.8), e = u * u * (3 - 2 * u);
      const nx = st.baseX + st.roomX - Math.sin(st.spot.yaw) * s.back * e, nz = st.baseZ + st.roomZ - Math.cos(st.spot.yaw) * s.back * e;
      // phase 23 (cast pass): walked backwards, not slid 30 cm in the "look" drawing: the walk drawings run back by the distance (the
      // phase stays the walked distance's, so the next walk carries on from there)
      const back = Math.hypot(nx - st.x, nz - st.z);
      if (back > 1e-5) { st.walked -= back; st.phase = (st.walked / SHOPPER.stride) * Math.PI * 2; st.act = "walk"; }
      st.x = nx; st.z = nz;
    }
    // phase 18: a little step aside for the visitor (and back), on top of where it stands; standing while it moves
    if (env?.player || room.state.on || room.state.moving) {
      roomOthers = env?.others || null;
      const r = room.update(dt, env?.player || null, st.x - st.roomX, st.z - st.roomZ, st.spot.yaw, roomFree, !!env?.calm);
      st.x += r.x - st.roomX; st.z += r.z - st.roomZ; st.roomX = r.x; st.roomZ = r.z;
      if (r.moving) st.act = "stand";
    }
    if (st.stepT >= s.dur) {
      st.stepI++; st.stepT = 0;
      if (st.stepI >= st.steps.length) { st.visits++; leave(); }
    }
    return st;
  }
  return { state: st, update, engage, disengage, goTo, clearGoal, isEngaged: () => st.mode === "engaged", release: () => leave(), room: room.state };
}

// ------------------------------------------------------------------------------------------------ the shopkeeper
// phase 18: two short gestures join the chores: sliding a record into its sleeve, setting the needle down on the counter turntable. Each is
// a few drawings in a row and always ends on the idle drawings (`READY`: talking can start from there at once); see createKeeperLife.
// Phase 22 (fuzzer): the greeting flag (world.js: the opening's "greet" / "greet-end" cues, greetShopkeeper, the chat) can be left on: the
// opening skipped after the wave began drops its "greet-end" cue, and so does leaving the shop mid-wave. He waved for ever (and, busy,
// never went back to his chores). A greeting is short (2-2.2 s, ~4.4 s when two overlap): past GREET_MAX of a flag held on, it is
// ignored until the flag drops. `g` keeps the time held ({ t }); returns the flag to use.
export const GREET_MAX = 5;
export function greetGate(g, flag, dt) {
  if (!flag) { g.t = 0; return false; }
  g.t += Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
  return g.t <= GREET_MAX;
}

export const KEEPER_GESTURES = {
  sleeve: [{ pose: "sleeve0", dur: 1.0 }, { pose: "sleeve1", dur: 0.9 }, { pose: null, dur: 0.5 }],
  needle: [{ pose: "needle0", dur: 1.1 }, { pose: "needle1", dur: 1.0 }, { pose: null, dur: 0.5 }]
};
const gestureLength = (g) => g.reduce((t, s) => t + s.dur, 0);
const KEEPER_ACTS = [
  { act: "sort", w: 2.4, a: 5, b: 10 },
  { act: "wipe", w: 1.4, a: 4, b: 7 },
  { act: "deck", w: 0.8, a: 2.4, b: 3.4 },
  { act: "sleeve", w: 1.5, gesture: true },
  { act: "needle", w: 1.0, gesture: true }
];
const actDur = (c, rng) => (c.gesture ? gestureLength(KEEPER_GESTURES[c.act]) : range(rng, c.a, c.b));
/** The shopkeeper's next chore after `prev` (never twice the same; an idle spell, looking round the shop, between two chores). */
export function keeperNext(prev, rng) {
  if (prev && prev !== "idle") return { act: "idle", dur: range(rng, 3, 7.5) };
  const choices = KEEPER_ACTS.filter((c) => c.act !== prev);
  let r = rng() * choices.reduce((s, c) => s + c.w, 0);
  for (const c of choices) { r -= c.w; if (r <= 0) return { act: c.act, dur: actDur(c, rng) }; }
  const c = choices[choices.length - 1];
  return { act: c.act, dur: actDur(c, rng) };
}

/**
 * The shopkeeper's life behind the counter (phase 18): the chores and the short gestures in turn (keeperNext), interrupted at once by the
 * visitor, and his reactions to the visitor's records.
 * update(dt, busy) -> state { act, t, dur, pose, ready, look, nod }: `busy` (talking, greeting, serving, the visitor close by) stops
 * whatever he was doing on the spot (interrupt) and holds him on the idle drawings; `pose` is a gesture's drawing (null: the act's own loop
 * or the idle drawings), `ready` is true when the drawing shown is one talking can start from without a change of attitude.
 * interrupt(): back to the idle drawings this very frame (the E key / a tap mid-gesture: no wait for the gesture to finish).
 * react(kind, { inView, dist, reduced }): the visitor pulled a record out ("pull") or put it back ("back") within his view: he looks over
 * (`look` > 0 while he does; on a pull from close enough, sometimes a small nod: `nod`), rate-limited (REACT): returns whether he reacts.
 */
export const REACT = {
  far: 8.5,                 // m: further than that he does not notice
  pull: { hold: [1.3, 1.9], gap: 12 },     // s: how long he looks; the least time since his last reaction
  back: { hold: [0.7, 1.0], gap: 3 },
  nodWithin: 6, nodChance: 0.5, nodAt: 0.45, nodLength: 0.5,
  perWindow: 3, window: 60  // at most 3 reactions a minute
};
export function createKeeperLife({ rng, react = REACT } = {}) {
  const s = { act: "idle", t: 0, dur: range(rng, 2, 5), pose: null, ready: true, look: 0, lookT: 0, nodAt: -1, nod: false, clock: 0, last: -Infinity, reacts: 0, interrupted: 0 };
  const times = new Float64Array(react.perWindow).fill(-Infinity);   // the last reactions (ring): no allocation
  let ring = 0;
  function interrupt() {
    if (s.act !== "idle" || s.pose) s.interrupted++;
    // the act is over (resumed after a fresh idle spell): never back into the middle of a gesture
    s.act = "idle"; s.t = 0; s.dur = range(rng, 2.5, 5); s.pose = null; s.ready = true;
    return s;
  }
  function update(dt, busy = false) {
    dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    s.clock += dt;
    if (s.look > 0) {
      s.lookT += dt;
      s.look = Math.max(0, s.look - dt);
      s.nod = s.nodAt >= 0 && s.lookT >= s.nodAt && s.lookT < s.nodAt + react.nodLength;
      if (s.look <= 0) { s.nod = false; s.nodAt = -1; }
    }
    if (busy) { if (s.act !== "idle" || s.pose) interrupt(); s.look = 0; s.nod = false; return s; }
    if (s.look > 0) { s.ready = true; return s; }          // looking over at the visitor: the act waits (a gesture was dropped)
    s.t += dt;
    if (s.t >= s.dur) { const n = keeperNext(s.act, rng); s.act = n.act; s.dur = n.dur; s.t = 0; }
    s.pose = null;
    const g = KEEPER_GESTURES[s.act];
    if (g) {
      let t = s.t;
      for (const step of g) { if (t < step.dur) { s.pose = step.pose; break; } t -= step.dur; }
    }
    s.ready = s.act === "idle" || (!!g && !s.pose);
    return s;
  }
  function reactTo(kind, { inView = true, dist = 0, reduced = false } = {}) {
    const r = react[kind];
    if (!r || !inView || !(dist <= react.far)) return false;
    if (s.clock - s.last < r.gap) return false;
    if (s.clock - times[ring] < react.window) return false;             // the oldest of the last `perWindow` reactions is within the window
    s.last = s.clock; times[ring] = s.clock; ring = (ring + 1) % times.length; s.reacts++;
    if (s.act !== "idle" || s.pose) interrupt();                           // he drops the gesture to look over (it never resumes halfway)
    s.look = range(rng, r.hold[0], r.hold[1]); s.lookT = 0; s.nod = false;
    s.nodAt = kind === "pull" && !reduced && dist <= react.nodWithin && rng() < react.nodChance ? react.nodAt : -1;
    return true;
  }
  return { state: s, update, interrupt, react: reactTo };
}

/**
 * Making room (phase 18): a customer standing at a rack steps aside a little (`step` m, along the rack, away from the visitor) when the
 * visitor walks right up to them (closer than `near` m for `delay` s), and back once the visitor has moved off (further than `far` m for
 * `back` s); then not again for `cooldown` s. Never into furniture or another customer (`free(x, z)`), never under reduced motion (`calm`).
 * update(dt, player, x, z, yaw, free, calm) -> state { x, z (the offset from the spot, eased), on, moving }; reset() when the spot changes.
 */
export const MAKE_ROOM = { near: 0.72, far: 1.25, step: 0.3, delay: 0.4, back: 1.4, cooldown: 9, speed: 0.5 };
export function createMakeRoom(opts = MAKE_ROOM) {
  const o = { ...MAKE_ROOM, ...opts };
  const s = { x: 0, z: 0, tx: 0, tz: 0, on: false, t: 0, away: 0, cool: 0, moving: false, count: 0 };
  function reset() { s.x = s.z = s.tx = s.tz = 0; s.on = false; s.t = s.away = 0; s.moving = false; }
  function update(dt, player, x, z, yaw, free = null, calm = false) {
    dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    s.cool = Math.max(0, s.cool - dt);
    const d = player ? Math.hypot(player.x - x - s.x, player.z - z - s.z) : Infinity;
    if (calm) { if (s.on) { s.on = false; s.cool = o.cooldown; } s.tx = s.tz = 0; }
    else if (!s.on) {
      s.t = d < o.near && s.cool <= 0 ? s.t + dt : 0;
      if (s.t > o.delay) {
        s.t = 0;
        const rx = Math.cos(yaw), rz = -Math.sin(yaw);               // along the rack (the customer's right)
        const away = (x - player.x) * rx + (z - player.z) * rz;
        const first = away >= 0 ? 1 : -1;
        for (const side of [first, -first]) {
          const tx = rx * o.step * side, tz = rz * o.step * side;
          if ((!free || free(x + tx, z + tz)) && Math.hypot(player.x - x - tx, player.z - z - tz) > d) { s.on = true; s.tx = tx; s.tz = tz; s.count++; break; }
        }
        if (!s.on) s.cool = o.cooldown;                              // boxed in: stays put (a look up is all it does), tries later
      }
    } else {
      s.away = d > o.far ? s.away + dt : 0;
      if (s.away > o.back) { s.on = false; s.away = 0; s.tx = s.tz = 0; s.cool = o.cooldown; }
    }
    const ex = s.tx - s.x, ez = s.tz - s.z, e = Math.hypot(ex, ez);
    const step = Math.min(e, o.speed * dt);
    s.moving = e > 0.005;
    if (e > 1e-6) { s.x += (ex / e) * step; s.z += (ez / e) * step; }
    return s;
  }
  return { state: s, update, reset };
}

// ------------------------------------------------------------------------------------------------ small life details (phase 13)
/**
 * Noticing the visitor: when the visitor comes close (< near m) to a customer who is standing at a rack, it looks up at them for a moment
 * (`hold` s), then not again for a while (`cooldown` s) nor before the visitor has stepped away (> far m) and come back. update(dt, dist, can)
 * returns true while it looks (can: the customer is free to look up: at a rack, not walking, not talking).
 */
export function createNotice({ rng, near = 1.7, far = 2.4, hold = [1.1, 1.9], cooldown = [14, 30] } = {}) {
  const s = { on: false, t: 0, cool: range(rng, 1.5, 4), close: false };
  return {
    state: s,
    update(dt, dist, can) {
      dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
      s.cool = Math.max(0, s.cool - dt);
      const near_ = Number.isFinite(dist) && dist < near;
      if (s.on) {
        s.t -= dt;
        if (s.t <= 0 || !can) { s.on = false; s.cool = range(rng, cooldown[0], cooldown[1]); }
      } else if (near_ && !s.close && can && s.cool <= 0) { s.on = true; s.t = range(rng, hold[0], hold[1]); }
      if (near_) s.close = true; else if (!Number.isFinite(dist) || dist > far) s.close = false;
      return s.on;
    }
  };
}

/**
 * Reacting to the music: now and then (every `every` s, seeded) while the record plays, a customer nods along or taps a foot for a few
 * seconds. update(dt, music, can) returns 0 (nothing), 1 (nodding) or 2 (tapping a foot).
 */
export function createGroove({ rng, every = [14, 38], dur = [2.6, 5.2], tap = 0.4 } = {}) {
  const s = { kind: 0, t: range(rng, 4, every[1]) };
  return {
    state: s,
    update(dt, music, can) {
      dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
      s.t -= dt;
      if (s.kind) { if (s.t <= 0 || !music || !can) { s.kind = 0; s.t = range(rng, every[0], every[1]); } }
      else if (s.t <= 0) {
        if (music && can) { s.kind = rng() < tap ? 2 : 1; s.t = range(rng, dur[0], dur[1]); }
        else s.t = range(rng, 2, 5);
      }
      return s.kind;
    }
  };
}

/**
 * A two-person moment: now and then one customer (`shower`) walks over to the other one (`viewer`) at its rack and shows it the record it
 * found (holds it up, the cover towards the other); the viewer turns to it and nods; then both go back to their business. Shoppers from
 * createShopper; `isFree(x, z)`: a point a customer may stand on (the graph's inflated boxes and bounds). update(dt, { player, busy })
 * (busy: the visitor is talking to one of them) returns the state { mode: "wait" | "approach" | "show", t, x, z }.
 */
const MEETING = { every: [80, 170], first: [35, 70], show: [3.4, 5.2], beside: 0.74, approachMax: 18 };
export function createMeeting({ shower, viewer, rng, isFree, opts = MEETING } = {}) {
  const s = { mode: "wait", t: range(rng, opts.first[0], opts.first[1]), x: 0, z: 0, count: 0 };
  const okViewer = () => viewer.state.mode === "act" && ["dig", "look", "read", "stand", "glance"].includes(viewer.state.act) && viewer.state.stepT > 0.6;
  const okShower = () => ["act", "idle", "plan", "walk"].includes(shower.state.mode) && !shower.state.goal;
  function end(wait) {
    if (s.mode === "show" && viewer.isEngaged()) viewer.disengage();
    if (shower.state.goal) shower.clearGoal();
    s.mode = "wait"; s.t = wait;
  }
  return {
    state: s,
    update(dt, { player = null, busy = false } = {}) {
      dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
      if (busy && s.mode !== "wait") { if (shower.state.goal) shower.clearGoal(); s.mode = "wait"; s.t = range(rng, 20, 40); return s; }
      s.t -= dt;
      if (s.mode === "wait") {
        if (s.t > 0 || busy) return s;
        if (!okViewer() || !okShower()) { s.t = range(rng, 3, 7); return s; }
        // a point beside the viewer, along its rack (either side), facing it
        const v = viewer.state, rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
        const order = rng() < 0.5 ? [1, -1] : [-1, 1];
        let found = false;
        for (const k of order) {
          const x = v.x + rx * opts.beside * k, z = v.z + rz * opts.beside * k;
          if (!isFree(x, z) || (player && Math.hypot(player.x - x, player.z - z) < 0.9)) continue;
          s.x = x; s.z = z; found = true; break;
        }
        if (!found) { s.t = range(rng, 6, 12); return s; }
        shower.goTo(s.x, s.z, yawOf(v.x - s.x, v.z - s.z), { act: "read" });
        s.mode = "approach"; s.t = opts.approachMax;
      } else if (s.mode === "approach") {
        // the viewer moved on, or the way is too long: another time
        if (viewer.state.mode !== "act" || s.t <= 0) { end(range(rng, 15, 30)); return s; }
        if (shower.state.mode === "arrived") {
          viewer.engage(shower.state.x, shower.state.z, { act: "nod" });
          s.mode = "show"; s.t = range(rng, opts.show[0], opts.show[1]); s.count++;
        }
      } else if (s.mode === "show") {
        if (s.t <= 0) end(range(rng, opts.every[0], opts.every[1]));
      }
      return s;
    }
  };
}

// ------------------------------------------------------------------------------------------------ a walk-in customer (phase 13)
/**
 * Timings and places of the passer-by who comes into the shop now and then: it walks along the pavement (street.z), pushes the door
 * (door.x, from zOut outside to zIn inside), browses one or two racks (a createShopper with maxVisits), sometimes buys (walks to the
 * counter's pay point, waits for the shopkeeper to serve it), then leaves through the door and walks off down the street.
 */
export const WALKIN = {
  first: [35, 70],          // s of the visit (the visitor inside the shop) before the first one
  every: [140, 280],        // s between two (never two at once: one walk-in at a time)
  street: { z: 6.0, from: 9.5, speed: 1.05 },
  door: { x: 0.7, zOut: 5.6, zWall: 4.9, zIn: 4.2, near: 1.8, lane: 0.42 },
  speed: 0.84,              // m/s inside
  visits: [1, 2],
  buy: 0.6,
  payWait: 22,              // s at the counter waiting for the shopkeeper (busy with the visitor) before leaving without buying
  doorWait: 7,              // s the visitor may stand in the doorway before the walk-in turns back (coming in) / squeezes past (leaving)
  exitMax: 40,              // s from "leaving" to the door: then it walks out regardless of the visitor (round the furniture still)
  // phase 15, talking to it: only while it browses or walks to the counter, never within `talkClear` m of the doorway (it never stops
  // to chat in the way in or out); after `talkMax` s of talking in one visit it excuses itself and leaves
  talkClear: 1.6,
  talkMax: 40
};
const STRIDE = 1.3;
/**
 * createWalkIn({ id, graph, spots, book, rng, pay: { x, z, yaw }, counterSpot (a spot id kept free while it pays), opts }).
 * update(dt, env) with env { player, others, active (the visitor is in the shop: the clock runs), ready (its drawing is loaded) } returns
 * the state { mode, x, z, yaw, act, phase, visible, inside, atDoor, wantsServe, serve, cycles, bought }; `events` (strings, cleared at
 * every update): spawn, door (it reaches the door: open it), enter, buy, paid, exit, gone, abort.
 * serve(phase): the shopkeeper's side of the sale: "take" (takes the record), "bag" (slips it into a bag), "done".
 * Modes: away -> street-in -> door-in -> browse -> (to-counter -> pay ->) to-door -> door-out -> street-out -> away.
 */
export function createWalkIn({ id = "w", graph, spots, book, rng, pay = null, counterSpot = "counter", opts = WALKIN } = {}) {
  const O = opts, D = O.door;
  const st = { id, mode: "away", t: range(rng, O.first[0], O.first[1]), modeT: 0, x: 99, z: 99, yaw: 0, act: "stand", phase: 0, v: 0, walked: 0,
    visible: false, inside: false, atDoor: false, wantsServe: false, serve: null, dir: 1, buys: false, visits: 1, cycles: 0, bought: 0,
    wait: 0, laneX: D.x, leg: 0, after: 0, knocked: false, retries: 0,
    // phase 15: talking to the visitor (engaged: its shopper part stands still facing them), how long this visit, leaving after a talk
    talking: false, talkT: 0, facing: false, leaveAfterTalk: false };
  const events = [];
  let shopper = null;
  // phase 23 (cast pass): the walk drawings' phase runs on across the hand-overs between the scripted walking (street, doorway) and the
  // shopper inside (whose own phase starts at 0): it went back half a drawing at the door coming in, and jumped to wherever the street
  // counter had stopped going out. Both now add their steps to one phase.
  let shopperPhase = 0;
  const TAU = Math.PI * 2;
  const inEnv = { player: null, others: null };

  function setMode(m) { st.mode = m; st.modeT = 0; st.wait = 0; st.leg = 0; st.after = 0; }
  // scripted walking (the street, the doorway): eases in / out, turns smoothly, drives the walk drawings
  function walkTo(tx, tz, dt, speed, stop = true) {
    const dx = tx - st.x, dz = tz - st.z, d = Math.hypot(dx, dz);
    if (d < 0.02) { st.x = tx; st.z = tz; return true; }
    const vMax = stop ? Math.min(speed, Math.sqrt(2 * SHOPPER.decel * d) + 0.12) : speed;
    st.v = Math.min(vMax, st.v + SHOPPER.accel * dt);
    const step = Math.min(st.v * dt, d);
    st.x += (dx / d) * step; st.z += (dz / d) * step;
    st.walked += step; st.phase += (step / STRIDE) * TAU;
    st.yaw = turnToward(st.yaw, yawOf(dx, dz), SHOPPER.turnRate * dt);
    st.act = "walk";
    return d - step < 0.02;
  }
  function halt(dt) { st.v = Math.max(0, st.v - SHOPPER.decel * 2.5 * dt); if (st.v < 0.05) st.act = "stand"; }
  // the visitor in the doorway, ahead in the lane (or right next to it): wait; the lane away from them
  function doorBlocked(p, dirZ) {
    if (!p) return false;
    const dx = p.x - st.x, dz = p.z - st.z;
    if (Math.hypot(dx, dz) < 0.36) return true;
    const along = dz * dirZ;
    return along > 0 && along < 1.1 && Math.abs(p.x - st.laneX) < 0.36 && Math.abs(dx) < 0.62;
  }
  const laneFor = (p) => (p && Math.abs(p.x - D.x) < 0.8 && p.z > D.zIn - 1.4 ? (p.x >= D.x ? D.x - D.lane : D.x + D.lane) : D.x);
  // is the visitor near the straight way from here to (tx, tz)?
  const inTheWay = (p, tx, tz, r) => !!p && distToSegment(p.x, p.z, st.x, st.z, tx, tz) < r;
  function goOut() {
    st.wantsServe = false; st.serve = null;
    book.release(counterSpot, id);
    st.dir = rng() < 0.5 ? 1 : -1;            // which way it walks off
    st.laneX = laneFor(lastPlayer);
    if (shopper) shopper.goTo(st.laneX, exitZ(lastPlayer, st.laneX), 0);
    setMode("to-door");
  }
  // where the shopper part of the way out ends, in the doorway's lane: as near the door as the visitor (standing there) leaves room for
  function exitZ(p, lane) {
    if (!p) return D.zIn;
    let best = D.zIn, bestD = -1;
    for (const z of [D.zIn, D.zIn - 0.6, D.zIn - 1.2]) {
      const d = Math.hypot(p.x - lane, p.z - z);
      if (d >= 0.8) return z;
      if (d > bestD) { bestD = d; best = z; }
    }
    return best;
  }
  let lastPlayer = null;
  function talkable() {
    return !!shopper && (st.mode === "browse" || st.mode === "to-counter") && !st.leaveAfterTalk &&
      Math.hypot(st.x - D.x, st.z - D.zIn) > (O.talkClear ?? 1.6);
  }

  function update(dt, env = {}) {
    dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    events.length = 0;
    st.modeT += dt;
    const p = env.player || null;
    lastPlayer = p;
    switch (st.mode) {
      case "away": {
        st.visible = false; st.inside = false; st.x = 99; st.z = 99; st.act = "stand";
        if (env.active) st.t -= dt;
        if (st.t <= 0 && env.ready !== false) {
          st.dir = rng() < 0.5 ? 1 : -1;
          st.x = -st.dir * O.street.from; st.z = O.street.z; st.yaw = yawOf(st.dir, 0); st.v = O.street.speed;
          st.buys = rng() < O.buy; st.visits = O.visits[0] + Math.floor(rng() * (O.visits[1] - O.visits[0] + 1));
          st.visible = true; st.laneX = D.x; st.retries = 0;
          setMode("street-in"); events.push("spawn");
        }
        break;
      }
      case "street-in": {
        // along the pavement, then a gentle turn into the doorway
        if (st.leg === 0) { if (walkTo(D.x - st.dir * 0.45, O.street.z, dt, O.street.speed, false)) st.leg = 1; }
        else if (walkTo(D.x, D.zOut, dt, O.street.speed * 0.85)) setMode("door-in");
        break;
      }
      case "door-in": {
        // through the doorway in a straight lane (its middle, or the half away from the visitor standing there)
        if (st.leg === 0) { st.laneX = laneFor(p); st.leg = 1; }
        // the visitor in the lane, or standing just inside the door (where it would step in): it waits, then changes its mind
        const crowded = p && Math.hypot(p.x - st.laneX, p.z - D.zIn) < 0.85;
        if (doorBlocked(p, -1) || crowded) {
          st.wait += dt; halt(dt);
          if (st.wait > 1.2 && st.z > D.zWall + 0.2) st.laneX = laneFor(p);
          if (st.wait >= O.doorWait) {
            // it changes its mind: back out of the doorway (if it had stepped in) and off the way it came
            st.dir = -st.dir; events.push("abort");
            if (st.z > D.zWall) setMode("street-out"); else { setMode("door-out"); st.leg = 1; }
          }
          break;
        }
        if (st.leg === 1) { if (walkTo(st.laneX, D.zWall + 0.3, dt, O.speed, false)) st.leg = 2; }
        else if (walkTo(st.laneX, D.zIn, dt, O.speed)) {
          st.inside = true;
          shopper = createShopper({ id, graph, spots, book, rng, x: st.x, z: st.z, yaw: st.yaw, speed: O.speed, maxVisits: st.visits });
          shopperPhase = shopper.state.phase;
          setMode("browse"); events.push("enter");
        }
        break;
      }
      case "browse":
      case "to-counter":
      case "to-door": {
        inEnv.player = st.mode === "to-door" && st.modeT > O.exitMax ? null : p;
        inEnv.others = env.others || null;
        const s = shopper.update(dt, inEnv);
        st.x = s.x; st.z = s.z; st.yaw = s.yaw; st.act = s.act; st.phase += s.phase - shopperPhase; shopperPhase = s.phase; st.v = s.v; st.facing = !!s.facing;
        // talking: its business waits (no timer runs out mid-sentence); a talk that ended with a goodbye sends it on its way
        if (st.talking) { st.talkT += dt; st.modeT -= dt; break; }
        if (st.leaveAfterTalk && st.mode !== "to-door") { st.leaveAfterTalk = false; goOut(); break; }
        if (st.mode === "browse" && (s.mode === "done" || (st.modeT > 150 && s.mode !== "walk"))) {
          if (st.buys && pay && book.reserve(counterSpot, id)) { shopper.goTo(pay.x, pay.z, pay.yaw); setMode("to-counter"); }
          else goOut();
        } else if (st.mode === "to-counter") {
          if (s.mode === "arrived") { st.wantsServe = true; st.serve = "wait"; setMode("pay"); events.push("buy"); }
          else if (st.modeT > 45) goOut();
        } else if (st.mode === "to-door") {
          // near the door with a straight way to it (round no furniture): the last metres in the doorway's lane (scripted, it squeezes
          // past a visitor standing in the doorway, see door-out)
          const lane = laneFor(p);
          const g = shopper.state.goal;
          if (g && p && Math.hypot(p.x - g.x, p.z - g.z) < 0.7 && s.mode !== "arrived" && (Math.abs(g.x - lane) > 0.1 || Math.abs(g.z - exitZ(p, lane)) > 0.1)) shopper.goTo(lane, exitZ(p, lane), 0);
          if (s.mode === "arrived" || (Math.hypot(st.x - lane, st.z - D.zIn) < 1.7 && segmentClear(st.x, st.z, lane, D.zIn, graph.boxes) && !inTheWay(p, lane, D.zIn, 0.5))) { st.laneX = lane; setMode("door-out"); }
        }
        break;
      }
      case "pay": {
        st.v = 0;
        if (pay) st.yaw = turnToward(st.yaw, pay.yaw, SHOPPER.settleRate * dt);
        if (st.serve === "take") st.act = "give";
        else if (st.serve === "done") {
          st.act = "nod"; st.after += dt;
          if (st.after > 1.1) { st.after = 0; st.bought++; events.push("paid"); goOut(); }
        } else st.act = st.serve === "bag" ? "stand" : st.modeT % 6 > 4.6 ? "glance" : "stand";
        if (st.serve === "wait" && st.modeT > O.payWait) goOut();
        break;
      }
      case "door-out": {
        // to the doorway's lane (the visitor near that way: wait, then round them with the shopper's paths), then straight out (the
        // visitor ahead in the lane: the other half of the doorway; after a long wait it squeezes past)
        const room = st.wait > O.doorWait * 0.5 ? 0.34 : 0.45;     // after a while it squeezes past (a hand's breadth closer)
        if (st.leg === 0 && st.retries < 3 && (inTheWay(p, st.laneX, D.zIn, room) || (p && Math.hypot(p.x - st.x, p.z - st.z) < 0.34))) {
          st.wait += dt; halt(dt);
          if (st.wait > 1.2) { const l = laneFor(p); if (!inTheWay(p, l, D.zIn, room)) st.laneX = l; }
          if (st.wait > O.doorWait && shopper) { st.retries++; const l = laneFor(p); shopper.goTo(l, exitZ(p, l), 0); setMode("to-door"); }
          break;
        }
        if (st.leg === 1 && doorBlocked(p, 1) && st.wait < O.doorWait * 2) {
          st.wait += dt; halt(dt);
          if (st.wait > 1.2) st.laneX = laneFor(p);
          break;
        }
        if (st.leg === 0) { if (walkTo(st.laneX, D.zIn, dt, O.speed, false)) st.leg = 1; }
        else if (st.leg === 1) {
          if (walkTo(st.laneX, D.zOut, dt, O.speed, false)) st.leg = 2;
          if (st.inside && st.z > D.zWall + 0.25) { st.inside = false; events.push("exit"); }
        } else {
          if (st.inside) { st.inside = false; events.push("exit"); }
          if (walkTo(D.x + st.dir * 0.45, O.street.z, dt, O.street.speed, false)) setMode("street-out");
        }
        break;
      }
      case "street-out": {
        st.inside = false;
        if (walkTo(st.dir * O.street.from, O.street.z, dt, O.street.speed, false)) {
          shopper = null; st.cycles++; st.talkT = 0; st.leaveAfterTalk = false; st.talking = false;
          setMode("away"); st.t = range(rng, O.every[0], O.every[1]); st.visible = false; st.x = 99; st.z = 99;
          events.push("gone");
        }
        break;
      }
    }
    st.atDoor = st.visible && Math.hypot(st.x - D.x, st.z - D.zWall) < D.near && (st.mode === "door-in" || st.mode === "door-out" || st.mode === "street-in" || st.mode === "to-door");
    if (st.mode === "street-in" && st.atDoor && st.z < D.zOut + 0.6 && !st.knocked) { st.knocked = true; events.push("door"); }
    if ((st.mode === "to-door" || st.mode === "door-out") && st.atDoor && !st.knocked) { st.knocked = true; events.push("door"); }
    if (st.mode === "browse" || st.mode === "away") st.knocked = false;
    return st;
  }
  return {
    state: st, events, update,
    shopper: () => shopper,
    /** Can the visitor talk to it now? Inside, browsing or on its way to the counter, away from the doorway, not leaving. */
    talkable,
    /** Has it talked long enough this visit (it excuses itself and goes)? */
    talkedOut: () => st.talkT >= (O.talkMax ?? 40),
    /** The talk handle (people.js): engage(x, z) stops it facing the visitor; disengage({ leave }) resumes (or sends it off politely). */
    engage(x, z) {
      if (!shopper || (!st.talking && !talkable())) return false;
      st.talking = true; shopper.engage(x, z);
      return true;
    },
    disengage({ leave = false } = {}) {
      if (!st.talking) return;
      st.talking = false; st.facing = false;
      if (shopper) shopper.disengage();
      if (leave) st.leaveAfterTalk = true;
    },
    serve(phase) { if (st.mode === "pay" && ["take", "bag", "done"].includes(phase)) st.serve = phase; },
    /** Starts one now (tests, debugging): the next update brings it in from the street. */
    soon(t = 0) { if (st.mode === "away") st.t = t; }
  };
}

// The shopkeeper's late sheet (phase 22, people.js): asked for after KEEPER_LATE_AFTER s inside the shop.
export const KEEPER_LATE_AFTER = 6;
/** The time inside the shop before the late sheet is asked for: wall-clock seconds (now, s; null: the frame steps), a frame's share capped
 * at 0.5 s. Pure on `clock` ({ insideT, insideAt }): tests/walkin.test.mjs. people.js asks once it is true. */
export function keeperLateDue(clock, inside, now, dt) {
  if (!inside) { clock.insideAt = null; return false; }
  clock.insideT = (clock.insideT || 0) + (now === null ? dt : clock.insideAt != null ? Math.min(Math.max(now - clock.insideAt, 0), 0.5) : 0);
  clock.insideAt = now;
  return clock.insideT >= KEEPER_LATE_AFTER;
}
