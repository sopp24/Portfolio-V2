// Phase 19: the shop's soundscape, its pure parts (src/audio/ambience-plan.js) and the engine's silence before opt-in.
import test from "node:test";
import assert from "node:assert/strict";
import { createPlanner, ONE_SHOTS, GLOBAL_GAP, streetMix, busGains, DOOR_POINT } from "../src/audio/ambience-plan.js";
import { FRONT, ROOM } from "../src/scene/layout.js";
import { createStepper, stepTick } from "../src/audio/footsteps.js";
import { WALK } from "../src/controls/walk-core.js";

function seeded(seed = 7) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// an hour of the scheduler, polled like ambience.js (every 0.4 s, 1.5 s ahead)
function run(opts = {}, seconds = 3600) {
  const planner = createPlanner({ rng: seeded(opts.seed ?? 7), ...opts });
  const events = [];
  for (let now = 0; now < seconds; now += 0.4) events.push(...planner.due(now + 1.5));
  return events;
}

test("one-shots: every kind plays, in time order, never closer than the global gap", () => {
  for (const seed of [1, 7, 42, 99]) {
    const events = run({ seed });
    for (const kind of Object.keys(ONE_SHOTS)) assert.ok(events.some((e) => e.kind === kind), `${kind} plays within an hour (seed ${seed})`);
    for (let i = 1; i < events.length; i++) {
      assert.ok(events[i].at >= events[i - 1].at, "in order");
      assert.ok(events[i].at - events[i - 1].at >= GLOBAL_GAP - 1e-9, `gap ${events[i].at - events[i - 1].at} >= ${GLOBAL_GAP}`);
    }
    assert.ok(events[0].at >= 2, "nothing in the first two seconds");
  }
});

test("one-shots: each kind keeps its own minimum gap", () => {
  const events = run({ seed: 3 });
  for (const [kind, { gap }] of Object.entries(ONE_SHOTS)) {
    const times = events.filter((e) => e.kind === kind).map((e) => e.at);
    for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= gap[0] - 1e-9, `${kind}: ${times[i] - times[i - 1]} >= ${gap[0]}`);
  }
});

test("one-shots: never the same sound twice in a row, variants all used", () => {
  for (const seed of [2, 11, 23]) {
    const events = run({ seed });
    for (let i = 1; i < events.length; i++) {
      assert.notEqual(`${events[i].kind}:${events[i].variant}`, `${events[i - 1].kind}:${events[i - 1].variant}`, "no repeat in a row");
    }
    for (const [kind, { variants }] of Object.entries(ONE_SHOTS)) {
      const seen = new Set(events.filter((e) => e.kind === kind).map((e) => e.variant));
      for (const v of seen) assert.ok(v >= 0 && v < variants);
      if (events.filter((e) => e.kind === kind).length >= 8) assert.equal(seen.size, variants, `${kind}: all ${variants} variants heard`);
      // the same kind's consecutive events always differ in variant
      const own = events.filter((e) => e.kind === kind);
      for (let i = 1; i < own.length; i++) if (variants > 1) assert.notEqual(own[i].variant, own[i - 1].variant, `${kind} variant repeats`);
    }
  }
});

test("one-shots: sparse (a few per minute), sparser with reduced motion", () => {
  const normal = run({ seed: 5 }).length / 60, calm = run({ seed: 5, gapScale: 1.6 }).length / 60;
  assert.ok(normal > 2 && normal < 20, `per minute: ${normal}`);
  assert.ok(calm < normal * 0.8, `calm ${calm} < ${normal}`);
});

test("the street: clear outside, louder and brighter near the door, muffled deep inside, heard from the door's side", () => {
  assert.equal(DOOR_POINT.x, (FRONT.door.x0 + FRONT.door.x1) / 2, "door x matches layout.js");
  assert.equal(DOOR_POINT.z, ROOM.zFront, "door z matches layout.js");
  const out = streetMix({ x: 0.7, z: 8, inside: 0 });
  const door = streetMix({ x: 0.7, z: 4.2, inside: 1 });
  const home = streetMix({ x: 0, z: 3, inside: 1 });
  const back = streetMix({ x: 0, z: -4.5, inside: 1 });
  assert.ok(out.gain >= door.gain && door.gain > home.gain && home.gain > back.gain, "louder toward the door");
  assert.ok(out.cutoff > door.cutoff && door.cutoff > home.cutoff && home.cutoff > back.cutoff, "brighter toward the door");
  assert.ok(back.cutoff < 1200 && out.cutoff > 10000);
  assert.ok(out.room < 0.3 && home.room === 1, "the room tone belongs inside");
  // facing into the shop (right vector -x... looking toward -z the right is +x): the door at x 0.7 is to the right of x -2
  assert.ok(streetMix({ x: -2, z: 2, rx: 1, rz: 0, inside: 1 }).pan > 0.2, "door on the right");
  assert.ok(streetMix({ x: 3, z: 2, rx: 1, rz: 0, inside: 1 }).pan < -0.2, "door on the left");
  assert.equal(streetMix({ x: 3, z: 8, rx: 1, rz: 0, inside: 0 }).pan, 0, "outside: all around");
});

test("volume routing: silent before start and while hidden; music, effects and the shop's sound are independent", () => {
  assert.deepEqual(busGains({ started: false }), { sfx: 0, ambience: 0, master: 0 }, "nothing before opt-in");
  assert.deepEqual(busGains({ started: true, hidden: true }), { sfx: 0, ambience: 0, master: 0 }, "hidden tab: silent");
  const all = busGains({ started: true, master: 0.7 });
  assert.ok(all.sfx > 0 && all.ambience > 0 && all.master === 0.7);
  const noAmb = busGains({ started: true, ambience: false, master: 0.7 });
  assert.equal(noAmb.ambience, 0); assert.equal(noAmb.sfx, all.sfx, "the shop's sound off leaves the effects");
  const noSfx = busGains({ started: true, sfx: false, master: 0.7 });
  assert.equal(noSfx.sfx, 0); assert.equal(noSfx.ambience, all.ambience, "effects off leaves the shop's sound");
  assert.equal(busGains({ started: true, master: 0 }).master, 0, "volume 0 = mute");
  assert.equal(busGains({ started: true, master: 3 }).master, 1, "clamped");
  assert.equal(busGains({ started: true, master: NaN }).master, 0);
});

test("the engine creates no audio context and loads no voices before start()", async () => {
  const { createAudioEngine } = await import("../src/audio/engine.js");
  const engine = createAudioEngine();
  assert.equal(engine.stats().context, "none");
  assert.equal(engine.stats().loaded, false);
  engine.sfx("click");                                // safe, silent
  engine.setAmbienceEnabled(true); engine.setMasterVolume(0.5);
  assert.equal(engine.stats().context, "none");
  assert.equal(engine.getState().master, 0.5);
  engine.dispose();
});

test("footsteps follow the pace: slow < walk < run, never above full gain", () => {
  const first = (ratio) => { const st = createStepper(); stepTick(st, 0, 0); for (let w = 0.02; w < 3; w += 0.02) { const s = stepTick(st, w, ratio); if (s) return s; } return null; };
  const slow = first(0.4), walk = first(1), run = first(WALK.run / WALK.speed);
  assert.ok(slow.gain < walk.gain && walk.gain < run.gain, `${slow.gain} < ${walk.gain} < ${run.gain}`);
  assert.ok(run.gain <= 1 + 1e-9);
});
