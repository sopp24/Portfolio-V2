// The drawn paper cutouts (phase 9b): the pure logic of src/scene/cutout-logic.js (which drawing for a camera angle, the paper flip, frame
// timing), and the baked sheets themselves (assets/sprites/characters: every frame inside its atlas, the poses the runtime plays exist,
// the payload budget). No DOM, no WebGL.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { angleDiff, viewAngle, viewCandidates, selectView, flipState, loopFrame, phaseFrame, phaseBlend, loopBlend, poseFade } from "../src/scene/cutout-logic.js";

const DIR = new URL("../assets/sprites/characters/", import.meta.url);
const sheet = (name) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));

test("view angle: 0 in front, +90 on the character's left (+x), 180 behind; follows the character's yaw", () => {
  const near = (a, b) => assert.ok(angleDiff(a, b) < 1e-6, `${a} vs ${b}`);
  near(viewAngle(0, { x: 0, z: 0 }, { x: 0, z: 5 }), 0);
  near(viewAngle(0, { x: 0, z: 0 }, { x: 5, z: 0 }), 90);
  near(viewAngle(0, { x: 0, z: 0 }, { x: -5, z: 0 }), -90);
  near(viewAngle(0, { x: 0, z: 0 }, { x: 0, z: -5 }), 180);
  // turned to face +x: a camera at +z is now on its right
  near(viewAngle(Math.PI / 2, { x: 0, z: 0 }, { x: 0, z: 5 }), -90);
  near(viewAngle(0, { x: 1, z: 1 }, { x: 1, z: 1 }), 0);
});

test("view candidates: three-quarter views are mirrored for the other side, front and back are not", () => {
  const c = viewCandidates([0, 45, 180]);
  assert.equal(c.length, 4);
  assert.ok(c.some((v) => v.view === 45 && v.mirror && v.angle === -45));
  assert.equal(c.filter((v) => v.view === 0).length, 1);
  assert.equal(viewCandidates([0, 45, 180]) === viewCandidates([0, 45, 180]), false, "cached per array, not per content");
  const views = [45, 135];
  assert.equal(viewCandidates(views), viewCandidates(views), "same array: same candidates (no allocation per frame)");
});

test("select view: nearest drawing, with hysteresis on the boundary", () => {
  const views = [45, 135];
  assert.deepEqual(pick(selectView(30, views)), [45, false]);
  assert.deepEqual(pick(selectView(-30, views)), [45, true]);
  assert.deepEqual(pick(selectView(170, views)), [135, false]);
  assert.deepEqual(pick(selectView(-170, views)), [135, true]);
  // at 92 deg the nearest is 135, but the current 45 is kept within the hysteresis
  const cur = selectView(80, views);
  assert.deepEqual(pick(selectView(92, views, cur, 8)), [45, false]);
  assert.deepEqual(pick(selectView(110, views, cur, 8)), [135, false]);
  function pick(v) { return [v.view, v.mirror]; }
});

test("paper flip: width 1 -> 0 -> 1, the drawing swaps at the middle; writes into `out`", () => {
  assert.equal(flipState(0).scale, 1);
  assert.ok(flipState(0.1, 0.2).scale < 1e-9);
  assert.equal(flipState(0.09, 0.2).swapped, false);
  assert.equal(flipState(0.11, 0.2).swapped, true);
  assert.deepEqual(flipState(0.3, 0.2), { scale: 1, swapped: true, done: true });
  const out = {};
  assert.equal(flipState(0.05, 0.2, out), out);
});

test("loop frames: plain and ping-pong; phase frames for walk cycles", () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((k) => loopFrame(3, k, 1)), [0, 1, 2, 0, 1]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((k) => loopFrame(3, k, 1, true)), [0, 1, 2, 1, 0, 1]);
  assert.equal(loopFrame(1, 5, 2), 0);
  assert.equal(loopFrame(4, 5, 0), 0);
  assert.equal(phaseFrame(6, 0), 0);
  assert.equal(phaseFrame(6, Math.PI), 3);
  assert.equal(phaseFrame(6, -Math.PI / 3), 5);
  assert.equal(phaseFrame(6, Math.PI * 2 - 0.01), 0);
});

test("in-betweens (phase 13): a loop dissolves from one drawing to the next, consistent with the plain loop; a pose change fades out", () => {
  const o = {};
  // width 0 is the plain loop
  for (let ph = -7; ph < 14; ph += 0.13) {
    const b = phaseBlend(6, ph, 0, o);
    assert.equal(b.t < 0.5 ? b.a : b.b, phaseFrame(6, ph));
  }
  for (let t = 0; t < 5; t += 0.037) {
    const b = loopBlend(3, t, 1.7, true, 0.4, o);
    assert.equal(b.a, loopFrame(3, t, 1.7, true));
    assert.ok(b.t >= 0 && b.t <= 1);
  }
  // the blend rises across the middle of a walk step, and is 0 / 1 away from it
  assert.equal(phaseBlend(6, 0, 0.5, o).t, 0);
  assert.ok(Math.abs(phaseBlend(6, (0.5 / 6) * Math.PI * 2, 0.5, o).t - 0.5) < 1e-9);
  assert.equal(phaseBlend(6, (0.9 / 6) * Math.PI * 2, 0.5, o).t, 1);
  assert.equal(phaseBlend(6, (5.9 / 6) * Math.PI * 2, 0.5, o).b, 0, "wraps round");
  // a timed loop holds its drawing, then dissolves into the next one as the step ends (ping-pong: back the other way)
  assert.equal(loopBlend(3, 0.1, 1, false, 0.4, o).t, 0);
  assert.ok(loopBlend(3, 0.9, 1, false, 0.4, o).t > 0.5);
  assert.deepEqual([loopBlend(3, 2.5, 1, true, 0.4, o).a, o.b], [2, 1]);
  for (const bad of [NaN, Infinity]) { phaseBlend(6, bad, 0.5, o); assert.ok(o.t === 0 && o.a === 0); loopBlend(3, 1, bad, false, 0.5, o); assert.equal(o.t, 0); }
  // the old pose's share after a pose change: 1 -> 0 over the fade, eased
  assert.equal(poseFade(0, 0.14), 1);
  assert.ok(poseFade(0.07, 0.14) > 0.3 && poseFade(0.07, 0.14) < 0.7);
  assert.equal(poseFade(0.2, 0.14), 0);
  assert.equal(poseFade(0.05, 0), 0);
});

// ------------------------------------------------------------------------------------------------ the baked sheets
const CAST = ["shopkeeper", "visitor-a", "visitor-b", "walker-a", "walker-b", "walker-c", "walkin-a"];
// the poses / loops people.js and character-walkers.js play
const NEEDS = {
  shopkeeper: ["idle0", "wave0", "wave1", "talk0", "talk1", "sort0", "sort1", "sortup", "wipe0", "wipe1", "deck0", "deck1", "serve0", "serve1"],
  "visitor-a": ["walk0", "walk5", "stand0", "stand1", "look", "glance", "nod", "dig0", "dig1", "dig2", "pull", "read", "talk0", "talk1"],
  "visitor-b": ["walk0", "walk5", "stand0", "stand1", "look", "glance", "nod", "dig0", "dig1", "dig2", "pull", "read", "talk0", "talk1"],
  "walker-a": ["walk0", "walkf0"], "walker-b": ["walk0", "walkf0"], "walker-c": ["walk0", "walkf0"],
  // phase 13: the walk-in (people.js WALKIN_POSES: what each of its acts shows)
  "walkin-a": ["walk0", "walk5", "stand0", "stand1", "look", "dig0", "dig1", "read", "give", "nod"]
};

test("every sheet (both tiers): frames and patches inside their atlas, the poses the runtime plays are drawn", () => {
  for (const id of CAST) for (const tier of ["", ".low"]) {
    const s = sheet(`${id}${tier}.json`);
    assert.equal(s.atlas, `${id}${tier}.webp`);
    const inside = (c, size, what) => assert.ok(c[0] >= 0 && c[1] >= 0 && c[0] + c[2] <= size[0] + 0.01 && c[1] + c[3] <= size[1] + 0.01, `${id}${tier} ${what}`);
    for (const f of s.frames) {
      // phase 22: a `late` drawing lives in the second atlas
      const size = f.late ? s.lateSize : s.size;
      if (f.late) assert.ok(s.lateAtlas === `${id}${tier}.late.webp` && s.lateSize, `${id}${tier} late atlas`);
      inside(f.cell, size, f.name);
      assert.ok(f.rect[2] > f.rect[0] && f.rect[3] > f.rect[1], `${f.name} rect`);
      for (const [n, p] of Object.entries(f.patches || {})) inside(p.cell, size, `${f.name}/${n}`);
      if (f.hi) {
        assert.ok(s.hiAtlas && s.hiSize, "hi atlas");
        inside(f.hi.cell, s.hiSize, `${f.name} hi`);
        for (const [n, p] of Object.entries(f.hi.patches || {})) inside(p.cell, s.hiSize, `${f.name} hi/${n}`);
      }
    }
    const poses = new Set(s.frames.map((f) => f.pose));
    for (const p of NEEDS[id]) assert.ok(poses.has(p), `${id}${tier} has ${p}`);
    if (s.hiAtlas) assert.equal(s.hiAtlas, `${id}.hi${tier}.webp`);
  }
  // phase 10: the customers talk to the visitor from the front, with the mouth shapes; the walkers turn through three-quarter drawings
  for (const id of ["visitor-a", "visitor-b"]) {
    const t = sheet(`${id}.json`).frames.find((f) => f.pose === "talk0" && f.view === 0);
    assert.ok(t && t.patches.a && t.patches.o && t.patches.blink, `${id} talk0 front with mouths`);
  }
  for (const id of ["walker-a", "walker-b", "walker-c"]) {
    const views = new Set(sheet(`${id}.json`).frames.filter((f) => f.loop === "walkf").map((f) => f.view));
    assert.deepEqual([...views].sort((a, b) => a - b), [45, 135], `${id} three-quarter walks`);
  }
  // the chat bust exists for the front view of the poses seen in the chat
  const sk = sheet("shopkeeper.json");
  for (const p of ["idle0", "talk0", "talk1", "wave0", "wave1"]) assert.ok(sk.frames.some((f) => f.pose === p && f.view === 0 && f.hi), `${p} hi`);
  assert.ok(sk.frames.find((f) => f.pose === "idle0" && f.view === 0).hi.patches.a, "talking mouths on the bust");
});

// phase 13: + the walk-in's sheet (loaded lazily, once the shop is on screen) and the shopkeeper's serving drawings; phase 18: + his short
// gestures and nod (the cast's budget raised by 150 KB / 60 KB for them, from 1.32 MB / 528 KB)
test("payload budget: the drawn cast is <= 1.47 MB at medium / high and <= 588 KB on the low tier", () => {
  const files = readdirSync(DIR);
  const size = (f) => statSync(new URL(f, DIR)).size;
  const low = files.filter((f) => f.includes(".low.")).reduce((s, f) => s + size(f), 0);
  const main = files.filter((f) => !f.includes(".low.")).reduce((s, f) => s + size(f), 0);
  assert.ok(main <= 1.47 * 1024 * 1024, `medium/high ${(main / 1024).toFixed(0)} KB`);
  assert.ok(low <= 588 * 1024, `low ${(low / 1024).toFixed(0)} KB`);
  assert.ok(!files.some((f) => f.includes("-wip")), "no trial bakes left");
});

// phase 22: the shopkeeper's first-visit sheet holds what he shows at once (idle, talk, wave, with the chat bust); his chores, the serving
// and the phase-18 gestures are in the late atlas (fetched once the visitor is in the shop), so the medium first visit stays in budget
test("shopkeeper sheet split: idle / talk / wave first, chores and gestures in the late atlas, both tiers", () => {
  for (const tier of ["", ".low"]) {
    const s = sheet(`shopkeeper${tier}.json`);
    const first = new Set(s.frames.filter((f) => !f.late).map((f) => f.pose));
    const late = new Set(s.frames.filter((f) => f.late).map((f) => f.pose));
    for (const p of ["idle0", "idle1", "idle2", "talk0", "talk1", "wave0", "wave1"]) assert.ok(first.has(p), `${tier} ${p} in the first atlas`);
    for (const p of ["sort0", "sort1", "sortup", "wipe0", "wipe1", "deck0", "deck1", "serve0", "serve1", "sleeve0", "sleeve1", "needle0", "needle1", "nod"]) assert.ok(late.has(p) && !first.has(p), `${tier} ${p} late`);
    // the chat close-up never waits for the late atlas
    for (const f of s.frames) if (f.hi) assert.ok(!f.late, `${f.pose} bust is a first drawing`);
  }
  const size = (f) => statSync(new URL(f, DIR)).size;
  assert.ok(size("shopkeeper.webp") <= 160 * 1024, `first atlas ${(size("shopkeeper.webp") / 1024).toFixed(0)} KB`);
});

// Phase 23, cast pass: the walk-in's card dissolves in on the pavement on every visit (only its first visit did; the next ones popped in,
// visible from the shop's windows). people.js calls fadeInAgain() on the walk-in's "spawn" event.
test("cutout: fadeInAgain() dissolves the card in again, as on its first show", async () => {
  const { createCutout, indexSheet } = await import("../src/scene/cutout.js");
  const meta = JSON.parse(readFileSync(new URL("../assets/sprites/characters/walkin-a.json", import.meta.url), "utf8"));
  const c = createCutout({ meta, index: indexSheet(meta), texture: null }, { defaultPose: "stand0" });
  const fade = c.material.uniforms.uFade;
  assert.equal(fade.value, 0, "first show: from nothing");
  for (let i = 0; i < 10; i++) c.update(0.1, null);
  assert.equal(fade.value, 1);
  c.fadeInAgain();
  assert.equal(fade.value, 0, "a new visit: from nothing again");
  c.update(0.1, null);
  assert.ok(fade.value > 0 && fade.value < 1, "and dissolving in over fadeIn");
  const people = readFileSync(new URL("../src/scene/people.js", import.meta.url), "utf8");
  assert.match(people, /"spawn"\) \{[^}]*fadeInAgain/, "people.js: on the walk-in's spawn");
});
