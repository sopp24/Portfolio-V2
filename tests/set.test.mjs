// Phase 22 (visual QA of the set): regression guards for the bugs the shot grid found. Pure geometry, no rendering.
//   - the festoon runs keep clear of the track spots' cans and under the beams;
//   - the paper cards standing on the floor stay inside the room and out of the furniture whichever way they turn; the sofa's cushions
//     stay on their seats;
//   - the seal for the baked shell's hairline slits (the reveals 1 mm inside the openings) closes them and moves nothing else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { festoonPoints, spotCans, sealSlits } from "../src/scene/set-core.js";
import { insideCards } from "../src/scene/greenery.js";
import { ROOM, CEILING, LOUNGE } from "../src/scene/layout.js";

const frames = JSON.parse(readFileSync(new URL("../assets/sprites/decor/decor.json", import.meta.url), "utf8")).frames;
const shop = JSON.parse(readFileSync(new URL("../assets/shop/shop.json", import.meta.url), "utf8"));
// the baked shop's colliders, but not the walls (checked against the room box) nor the plant spots the cards stand in
const FURNITURE = shop.colliders.filter((c) => !c.name.startsWith("wall-") || c.name.startsWith("wall-run")).filter((c) => !c.name.includes("plant"));

const segDist = (p, a, b) => {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq()));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
};

test("festoons: clear of every track spot can, under the beams, over the heads", () => {
  const cans = spotCans();
  let min = Infinity;
  for (const run of festoonPoints()) {
    for (const p of [...run.flex, ...run.bulbs]) {
      for (const c of cans) min = Math.min(min, segDist(p, c.a, c.b) - c.r);
      assert.ok(p.y <= ROOM.height - CEILING.drop - .01, `festoon point ${p.toArray()} up in the beam`);
      assert.ok(p.y >= 2.6, `festoon point ${p.toArray()} too low`);
    }
  }
  // a bulb is 2.4 cm across its radius: 4.5 cm leaves a visible gap
  assert.ok(min >= .045, `festoon ${min.toFixed(3)} m from a spot can`);
  // the old offset (3 cm off the beam's face) went through the cans at z -1.0: the check catches it
  let old = Infinity;
  for (const run of festoonPoints({ off: .03 })) for (const p of [...run.flex, ...run.bulbs]) for (const c of cans) old = Math.min(old, segDist(p, c.a, c.b) - c.r);
  assert.ok(old < 0);
});

test("floor cards: inside the room and out of the furniture at every turn", () => {
  const floor = insideCards().filter((c) => c.position[1] < .05 && frames[c.frame].pivot === "bottom");
  assert.ok(floor.length >= 6);
  for (const c of floor) {
    const [x, , z] = c.position, r = frames[c.frame].rect, w = c.width ?? c.height * r[2] / r[3];
    const lim = c.mode === "turn" ? (c.turn ?? .6) : 0;
    for (let k = -4; k <= 4; k++) {
      const yaw = (c.yaw || 0) + lim * k / 4, ax = Math.cos(yaw), az = -Math.sin(yaw);
      for (let s = -1; s <= 1; s += .25) {
        const px = x + ax * w / 2 * s, pz = z + az * w / 2 * s;
        assert.ok(px >= ROOM.x0 - .03 && px <= ROOM.x1 + .03 && pz >= ROOM.zBack - .03 && pz <= ROOM.zFront + .03, `${c.frame} at ${x},${z} goes through a wall`);
        for (const b of FURNITURE) {
          // (the counter's collider takes in the staff side behind it, where the snake plant stands)
          if (b.name === "counter" && pz < -4.1) continue;
          // (the about corner is two wall shelves from 1 m up: a lower plant stands under them)
          if (b.name === "about-corner" && c.height < .95) continue;
          assert.ok(!(px > b.x0 + .03 && px < b.x1 - .03 && pz > b.z0 + .03 && pz < b.z1 - .03), `${c.frame} at ${x},${z} goes through ${b.name}`);
        }
      }
    }
  }
});

test("sofa cushions: fixed, leaning back, each within the sofa's seat", () => {
  const cushions = insideCards().filter((c) => c.frame === "cushion");
  assert.equal(cushions.length, 2);
  const s = LOUNGE.sofa, arm = .17, seatX0 = s.x - s.width / 2 + arm, seatX1 = s.x + s.width / 2 - arm;
  for (const c of cushions) {
    const r = frames.cushion.rect, w = c.height * r[2] / r[3];
    assert.ok(!c.mode || c.mode === "fixed", "a turning cushion swings through the arms");
    assert.ok(c.lean > .2, "upright, a cushion reads as a sliver from a standing eye height");
    assert.ok(c.position[0] - w / 2 >= seatX0 - .01 && c.position[0] + w / 2 <= seatX1 + .01, `cushion at x ${c.position[0]} overhangs an arm`);
    assert.ok(c.position[2] > s.z - s.depth / 2 && c.position[2] < s.z + s.depth / 2);
  }
});

test("sealSlits: closes a reveal's 1 mm slit, quantized interleaved or float, and leaves the rest", () => {
  // a back wall piece left of an opening (normal +z) and the opening's reveal 1 mm inside the edge (normal +x), one quad each
  const wallQ = [[-2, 0, 0], [-.95, 0, 0], [-.95, 3, 0], [-2, 3, 0]];
  const sillQ = [[-.95, 0, 0], [.75, 0, 0], [.75, .95, 0], [-.95, .95, 0]];
  const revealQ = [[-.949, .95, 0], [-.949, .95, -.24], [-.949, 2.45, -.24], [-.949, 2.45, 0], [-.949, 1.7, 0]];   // (+ a mid-edge vertex)
  const pos = [...wallQ, ...sillQ, ...revealQ], nrm = [...wallQ.map(() => [0, 0, 1]), ...sillQ.map(() => [0, 0, 1]), ...revealQ.map(() => [1, 0, 0])];
  // float
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos.flat(), 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm.flat(), 3));
  assert.ok(sealSlits([g]) >= 3);
  const P = g.attributes.position;
  const reveal = [8, 9, 10, 11, 12];
  for (const i of [8, 11, 12]) assert.ok(Math.abs(P.getX(i) + .95) < 1e-6, `front edge vertex ${i} on the opening's edge`);
  for (const i of [9, 10]) assert.ok(Math.abs(P.getX(i) + .949) < 1e-6 && Math.abs(P.getZ(i) + .24) < 1e-6, "the deep edge stays");
  for (let i = 0; i < 8; i++) assert.deepEqual([P.getX(i), P.getY(i), P.getZ(i)].map((v) => +v.toFixed(4)), pos[i], "the wall keeps its vertices");
  assert.equal(reveal.length, 5);
  // quantized (gltfpack: Uint16 positions on a ~1 mm grid, interleaved with a pad), the same shape
  const q = (v) => Math.round((v + 5) / .0011);
  const data = new Uint16Array(pos.length * 4);
  pos.forEach((p, i) => data.set([q(p[0]), q(p[1]), q(p[2]), 0], i * 4));
  const ib = new THREE.InterleavedBuffer(data, 4);
  const gq = new THREE.BufferGeometry();
  gq.setAttribute("position", new THREE.InterleavedBufferAttribute(ib, 3, 0));
  gq.setAttribute("normal", new THREE.Float32BufferAttribute(nrm.flat(), 3));
  assert.ok(sealSlits([gq]) >= 3);
  const Q = gq.attributes.position;
  for (const i of [8, 11, 12]) assert.equal(Q.getX(i), q(-.95));
  for (const i of [9, 10]) assert.equal(Q.getX(i), q(-.949));
  assert.equal(sealSlits([gq]), 0, "idempotent");
});
