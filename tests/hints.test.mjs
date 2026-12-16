// Phase 12: the first-visit tips' state machine (src/ui/hints-core.js) and the walking sounds' pure parts (src/audio/footsteps.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HINT_STEPS, stepsFor, createHintState, parseHints, serializeHints, currentHint, hintProgress, completeHint, skipHints, hintsFinished, hintKey
} from "../src/ui/hints-core.js";
import { STEP, createStepper, stepTick, surfaceAt, MAT, createDoorBell, doorTick, DOOR, spatial } from "../src/audio/footsteps.js";
import { ROOM, LOUNGE } from "../src/scene/layout.js";
import { WALK, headBob } from "../src/controls/walk-core.js";

test("tips: walking goes move -> look -> crate -> talk; the fixed views (mouse, touch) have nothing to walk", () => {
  assert.deepEqual(stepsFor("walk"), ["move", "look", "crate", "talk"]);
  assert.deepEqual(stepsFor("fixed"), ["look", "crate", "talk"]);
  assert.deepEqual(stepsFor("touch"), ["look", "crate", "talk"]);
  const st = createHintState();
  assert.equal(currentHint(st, "walk"), "move");
  assert.equal(currentHint(st, "touch"), "look");
  assert.deepEqual(hintProgress(st, "walk"), { index: 1, total: 4 });
  assert.ok(completeHint(st, "move"));
  assert.equal(currentHint(st, "walk"), "look");
  assert.deepEqual(hintProgress(st, "walk"), { index: 2, total: 4 });
  assert.equal(completeHint(st, "move"), false, "a step done twice changes nothing");
  assert.equal(completeHint(st, "dance"), false, "an unknown action is ignored");
});

test("tips: an action done early is skipped later; all done -> finished; skipping ends them", () => {
  const st = createHintState();
  completeHint(st, "talk");                    // talked before anything else
  completeHint(st, "move");
  assert.equal(currentHint(st, "walk"), "look");
  completeHint(st, "look");
  assert.equal(currentHint(st, "walk"), "crate", "talk is already done: crate is the last one left");
  assert.equal(hintsFinished(st, "walk"), false);
  completeHint(st, "crate");
  assert.equal(currentHint(st, "walk"), null);
  assert.ok(hintsFinished(st, "walk"));
  const sk = createHintState();
  completeHint(sk, "look");
  assert.ok(skipHints(sk));
  assert.equal(skipHints(sk), false);
  assert.equal(currentHint(sk, "walk"), null);
  assert.equal(hintsFinished(sk, "walk"), false, "skipped is not finished (no 'all set' message)");
});

test("tips: a fixed-view visitor who later walks still gets the walking tip", () => {
  const st = createHintState();
  for (const s of stepsFor("touch")) completeHint(st, s);
  assert.ok(hintsFinished(st, "fixed"));
  assert.equal(currentHint(st, "walk"), "move");
});

test("tips: remembered as JSON; broken or foreign storage values start fresh", () => {
  const st = createHintState();
  completeHint(st, "look"); completeHint(st, "move");
  const text = serializeHints(st);
  assert.deepEqual(JSON.parse(text), { done: ["move", "look"], skipped: false });
  const back = createHintState(parseHints(text));
  assert.equal(currentHint(back, "walk"), "crate");
  for (const bad of [null, "", "{", "42", "null", "[]"]) {
    const s = createHintState(parseHints(bad));
    assert.equal(currentHint(s, "walk"), "move", String(bad));
  }
  const odd = createHintState(parseHints(JSON.stringify({ done: ["move", "hack", 3], skipped: "yes" })));
  assert.deepEqual([...odd.done], ["move"]);
  assert.equal(odd.skipped, false);
  assert.equal(currentHint(createHintState(parseHints(JSON.stringify({ skipped: true }))), "touch"), null);
});

test("tips: every step has its text in both languages for its modes", async () => {
  const src = await import("node:fs").then((fs) => fs.readFileSync(new URL("../src/core/i18n.js", import.meta.url), "utf8"));
  const split = src.indexOf("\n  en: {");
  for (const mode of ["walk", "fixed", "touch"]) for (const step of stepsFor(mode)) {
    const key = hintKey(step, mode);
    assert.ok(src.slice(0, split).includes(`"${key}"`), `fr ${key}`);
    assert.ok(src.slice(split).includes(`"${key}"`), `en ${key}`);
  }
  assert.equal(hintKey("look", "vr"), "hint.look.fixed");
  assert.deepEqual(HINT_STEPS, ["move", "look", "crate", "talk"]);
});

// ---- footsteps
function walkFor(st, metres, speedRatio, dx = 0.02) {
  const steps = [];
  let walked = st.last ?? 0;
  for (let d = 0; d < metres - 1e-9; d += dx) { walked += dx; const s = stepTick(st, walked, speedRatio); if (s) steps.push({ at: walked, ...s }); }
  return steps;
}

test("footsteps: one step per stride walked, on the head bob's low points, alternating feet", () => {
  const st = createStepper();
  stepTick(st, 0, 0);
  const steps = walkFor(st, 10, 1);
  assert.ok(Math.abs(steps[0].at - STEP.stride * 0.5) < 0.03, `first step at ${steps[0].at}`);
  for (const s of steps) {
    const bob = headBob(s.at, 1);
    assert.ok(bob.y < -WALK.bob * 0.45, `the foot lands at the bottom of the bob (${bob.y.toFixed(4)})`);
  }
  const gaps = steps.slice(1).map((s, i) => s.at - steps[i].at);
  for (const g of gaps) assert.ok(Math.abs(g - STEP.stride) < 0.03, `stride ${g}`);
  for (let i = 1; i < steps.length; i++) assert.notEqual(steps[i].side, steps[i - 1].side);
  assert.ok(steps.every((s) => s.gain > 0 && s.gain <= 1 && s.rate > 0.9 && s.rate < 1.1));
  // cadence at walking speed: about two steps a second
  const perSecond = WALK.speed / STEP.stride;
  assert.ok(perSecond > 1.7 && perSecond < 2.3, `${perSecond.toFixed(2)} steps/s`);
});

test("footsteps: a slow walk is quieter than walking or running; a crawl (a slide along a wall) is silent", () => {
  const run = createStepper(); stepTick(run, 0, 0);
  const rs = walkFor(run, 5, 1.8);
  const slow = createStepper(); stepTick(slow, 0, 0);
  const ss = walkFor(slow, 5, 0.5);
  assert.ok(ss[0].gain < rs[0].gain);
  assert.ok(rs[0].rate * rs[1].rate > ss[0].rate * ss[1].rate, "running is a touch brighter");
  const crawl = createStepper(); stepTick(crawl, 0, 0);
  assert.equal(walkFor(crawl, 5, STEP.minSpeed * 0.5).length, 0);
});
test("footsteps: tiles, the entrance mat and the lounge rug", () => {
  assert.equal(surfaceAt(0, 2), "tile");
  assert.equal(surfaceAt((MAT.x0 + MAT.x1) / 2, (MAT.z0 + MAT.z1) / 2), "mat");
  assert.equal(surfaceAt(LOUNGE.rug.x, LOUNGE.rug.z), "rug");
  assert.equal(surfaceAt(-3.5, -1), "tile");
});

test("door bell: rings once on reaching the door from inside the shop, again only after walking back in", () => {
  const b = createDoorBell();
  const cx = 0.7;
  const at = (fromFront) => doorTick(b, cx, ROOM.zFront - fromFront);
  assert.equal(at(0.5), false, "a walk that starts at the door does not ring");
  assert.equal(at(3), false);
  let rings = 0;
  for (let f = 3; f >= 0.3; f -= 0.05) if (at(f)) rings++;
  assert.equal(rings, 1);
  for (let k = 0; k < 20; k++) assert.equal(at(0.4 + 0.3 * Math.sin(k)), false, "lingering at the door: silent");
  assert.equal(at(1.2), false, "not far enough back in");
  assert.equal(at(0.5), false);
  at(DOOR.rearm + 0.1);
  assert.equal(at(0.5), true, "back in, then out again: rings");
  const side = createDoorBell(); doorTick(side, -3, 0);
  assert.equal(doorTick(side, -3, ROOM.zFront - 0.4), false, "at the front wall but not at the door: silent");
});

test("spatial: loud and centred close by, fading with distance, panned to the side it comes from", () => {
  const L = { x: 0, z: 0, rx: 1, rz: 0 };   // facing -z: right is +x
  const close = spatial(L, { x: 0.2, z: -0.5 });
  assert.equal(close.gain, 1);
  assert.ok(Math.abs(close.pan) < 0.3);
  const right = spatial(L, { x: 4, z: 0 }), left = spatial(L, { x: -4, z: 0 });
  assert.ok(right.pan > 0.5 && left.pan < -0.5);
  assert.ok(right.gain > 0 && right.gain < 1);
  assert.equal(spatial(L, { x: 0, z: -20 }).gain, 0);
  const g = [1, 2, 3, 4, 5, 6].map((d) => spatial(L, { x: 0, z: -d }).gain);
  for (let i = 1; i < g.length; i++) assert.ok(g[i] <= g[i - 1]);
});
