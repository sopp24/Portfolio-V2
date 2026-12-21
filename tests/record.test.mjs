// Phase 14: the record-handling state machine (src/scene/record-core.js): bin -> pulled -> inspect -> flipped -> open -> back to the bin,
// interruptions, double-clicks, Esc (put back) in every state, drags and swipes, reduced motion.
import test from "node:test";
import assert from "node:assert/strict";
import { createRecordMachine, RECORD_TIMING } from "../src/scene/record-core.js";

const DT = 1 / 60;
// run until `pred` holds (or fail after `max` seconds); returns the events seen on the way
function until(m, pred, max = 6) {
  const seen = [];
  for (let t = 0; t < max; t += DT) {
    if (pred()) return seen;
    m.update(DT);
    for (const e of m.drain()) seen.push(typeof e === "string" ? e : e.name);
  }
  assert.fail(`timed out in phase ${m.phase()} (carry ${m.state.carry.toFixed(3)}, flip ${m.state.flip.toFixed(3)}, open ${m.state.open.toFixed(3)}, reveal ${m.state.reveal.toFixed(3)})`);
}
const run = (m, seconds) => { const seen = []; for (let t = 0; t < seconds; t += DT) { m.update(DT); for (const e of m.drain()) seen.push(typeof e === "string" ? e : e.name); } return seen; };
const settle = (m) => until(m, () => m.settled());

test("full handling: bin -> pull -> fly -> inspect -> flipped -> open -> back to the bin", () => {
  const m = createRecordMachine();
  assert.equal(m.phase(), "bin");
  assert.ok(m.take());
  const phases = new Set();
  const out = until(m, () => { phases.add(m.phase()); return m.phase() === "inspect"; });
  assert.deepEqual([...phases], ["pull", "fly", "inspect"]);
  assert.deepEqual(out.filter((e) => e !== "take"), ["lifted", "in-hand"]);
  // the whole way out takes pull + fly
  const m2 = createRecordMachine(); m2.take();
  let t = 0; while (m2.phase() !== "inspect") { m2.update(DT); t += DT; }
  assert.ok(Math.abs(t - (RECORD_TIMING.pull + RECORD_TIMING.fly)) < .05, `way out ${t.toFixed(2)} s`);

  run(m, .3);
  assert.ok(m.flip());
  const flipEvents = settle(m);
  assert.equal(m.phase(), "flipped"); assert.equal(m.side(), "back");
  assert.ok(flipEvents.includes("side"));

  run(m, .3);
  assert.ok(m.setOpen(true));
  // opening from the verso turns the record back first, then slides the disc out, then unfolds the notes
  const openEvents = settle(m);
  assert.equal(m.phase(), "open"); assert.equal(m.side(), "front");
  assert.equal(m.state.open, 1); assert.equal(m.state.reveal, 1);
  const order = openEvents.filter((e) => ["side", "disc-out", "opened", "revealed"].includes(e));
  assert.deepEqual(order, ["side", "disc-out", "opened", "revealed"]);

  run(m, .3);
  assert.ok(m.back());
  const backEvents = settle(m);
  assert.equal(m.phase(), "bin");
  assert.equal(m.state.carry, 0); assert.equal(m.state.open, 0); assert.equal(m.state.reveal, 0); assert.equal(m.state.flip, 0);
  // the reverse motion, in order: the notes fold, the disc goes in, the record leaves the hand, passes over its slot, drops in
  const rev = backEvents.filter((e) => ["closed", "leave-hand", "over-slot", "in-slot"].includes(e));
  assert.deepEqual(rev, ["closed", "leave-hand", "over-slot", "in-slot"]);
});

test("the way back is the way out reversed: carry runs the same path down to exactly 0", () => {
  const m = createRecordMachine();
  m.take(); settle(m);
  run(m, .3);
  m.back();
  const samples = [];
  until(m, () => { samples.push(m.state.carry); return m.phase() === "bin"; });
  for (let i = 1; i < samples.length; i++) assert.ok(samples[i] <= samples[i - 1] + 1e-12, "monotonic way back");
  assert.equal(m.state.carry, 0);
});

test("Esc (put back) in every state ends in the bin, and does nothing in the bin", () => {
  const states = {
    pull: (m) => { m.take(); until(m, () => m.phase() === "pull" && m.state.carry > .05); },
    fly: (m) => { m.take(); until(m, () => m.phase() === "fly" && m.state.carry > .7); },
    inspect: (m) => { m.take(); settle(m); },
    flipping: (m) => { m.take(); settle(m); run(m, .3); m.flip(); run(m, .2); },
    flipped: (m) => { m.take(); settle(m); run(m, .3); m.flip(); settle(m); },
    opening: (m) => { m.take(); settle(m); run(m, .3); m.setOpen(true); run(m, .35); },
    open: (m) => { m.take(); settle(m); run(m, .3); m.setOpen(true); settle(m); },
    dragging: (m) => { m.take(); settle(m); m.dragStart(); m.dragTo(.4); },
    returning: (m) => { m.take(); settle(m); run(m, .3); m.back(); run(m, .2); }
  };
  for (const [name, prepare] of Object.entries(states)) {
    const m = createRecordMachine();
    prepare(m);
    run(m, .3);
    const took = m.back();
    assert.equal(took, name !== "returning", `${name}: back() accepted`);
    until(m, () => m.phase() === "bin", 6);
    assert.equal(m.state.carry, 0, name); assert.equal(m.state.open, 0, name); assert.equal(m.state.flip, 0, name); assert.equal(m.state.reveal, 0, name);
  }
  const idle = createRecordMachine();
  assert.equal(idle.back(), false, "Esc in the bin is not taken (the app opens the menu instead)");
});

test("interruptions: a put-back while it is still coming out turns round at once; a take while it goes back brings it back", () => {
  const m = createRecordMachine();
  m.take();
  until(m, () => m.state.carry > .5);
  const peak = m.state.carry;
  m.back();
  m.update(DT);
  assert.ok(m.state.carry < peak, "turns round at once");
  until(m, () => m.phase() === "return" && m.state.carry < .3);
  run(m, .3);
  assert.ok(m.take(), "taken again on its way back");
  until(m, () => m.phase() === "inspect");
  // flip and open asked for while it is still flying: they wait for the hands, then play
  const f = createRecordMachine();
  f.take(); run(f, .2);
  assert.ok(f.flip());
  assert.equal(f.state.flip, 0);
  settle(f);
  assert.equal(f.phase(), "flipped");
});

test("double-clicks count once", () => {
  const m = createRecordMachine();
  assert.ok(m.take()); assert.equal(m.take(), false);
  settle(m);
  run(m, .3);
  assert.ok(m.flip());
  m.update(.05);
  assert.equal(m.flip(), false, "second click of a double-click on flip is ignored");
  settle(m);
  assert.equal(m.side(), "back");
  run(m, .3);
  assert.ok(m.toggleOpen());
  m.update(.05);
  assert.equal(m.toggleOpen(), false, "double-click on open");
  settle(m);
  assert.equal(m.phase(), "open");
  run(m, .3);
  assert.ok(m.back()); assert.equal(m.back(), false);
  settle(m);
  assert.equal(m.phase(), "bin");
  // two separate clicks (slower than a double-click) both count
  const s = createRecordMachine();
  s.take(); settle(s); run(s, .3);
  s.flip(); run(s, .35); s.flip();
  settle(s);
  assert.equal(s.side(), "front");
});

test("open and flip exclude each other: flipping an open sleeve puts the disc back first", () => {
  const m = createRecordMachine();
  m.take(); settle(m); run(m, .3);
  m.setOpen(true); settle(m);
  run(m, .3);
  assert.ok(m.flip());
  let sawFlipWithDiscOut = false;
  until(m, () => { if (Math.abs(m.state.flip) > 1e-6 && m.state.open > 0) sawFlipWithDiscOut = true; return m.settled(); });
  assert.equal(sawFlipWithDiscOut, false);
  assert.equal(m.phase(), "flipped"); assert.equal(m.state.open, 0);
});

test("Enter / Space walks through the record: front -> verso -> open -> closed", () => {
  const m = createRecordMachine();
  m.take(); settle(m);
  const seen = [];
  for (let i = 0; i < 3; i++) { run(m, .3); assert.ok(m.next()); settle(m); seen.push(m.phase()); }
  assert.deepEqual(seen, ["flipped", "open", "inspect"]);
  const app = createRecordMachine({ canFlip: false });
  app.take(); settle(app);
  assert.equal(app.next(), false); assert.equal(app.flip(), false); assert.equal(app.setOpen(true), false);
});

test("drag and swipe turn the record by hand", () => {
  const m = createRecordMachine();
  assert.equal(m.dragStart(), false, "no drag in the bin");
  m.take(); settle(m);
  assert.ok(m.dragStart());
  m.dragTo(.3);
  assert.equal(m.state.flip, .3);
  m.dragEnd(0);
  settle(m);
  assert.equal(m.side(), "front", "a nudge springs back");
  run(m, .3);
  m.dragStart(); m.dragTo(.3); m.dragEnd(3);
  settle(m);
  assert.equal(m.side(), "back", "a quick swipe turns it over");
  assert.equal(m.state.flipTarget, 1);
  run(m, .3);
  m.dragStart(); m.dragTo(-1.05); m.dragEnd(0);
  settle(m);
  assert.equal(m.side(), "front");
  run(m, .3);
  m.dragStart(); m.dragTo(-.7); m.dragEnd(0);
  settle(m);
  assert.equal(m.state.flipTarget, -1, "the other way round");
  // no drag while the disc is out
  run(m, .3);
  m.setOpen(true); settle(m);
  assert.equal(m.dragStart(), false);
});

test("reduced motion: every request lands at once", () => {
  const m = createRecordMachine({ reduced: true });
  m.take(); m.update(DT);
  assert.equal(m.phase(), "inspect");
  run(m, .3); m.flip(); m.update(DT);
  assert.equal(m.phase(), "flipped"); assert.equal(Math.abs(m.state.flip), 1);
  run(m, .3); m.setOpen(true); m.update(DT);
  assert.equal(m.phase(), "open"); assert.equal(m.state.reveal, 1);
  run(m, .3); m.back(); m.update(DT);
  assert.equal(m.phase(), "bin");
});

test("stress: random requests never leave the record stuck or half-open in the bin", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let round = 0; round < 40; round++) {
    const m = createRecordMachine();
    for (let i = 0; i < 200; i++) {
      const r = rnd();
      if (r < .15) m.take(); else if (r < .3) m.flip(rnd() < .5 ? 1 : -1); else if (r < .45) m.toggleOpen(); else if (r < .5) m.back();
      else if (r < .55) { if (m.dragStart()) { m.dragTo((rnd() - .5) * 3); m.dragEnd((rnd() - .5) * 6); } } else if (r < .6) m.next();
      run(m, rnd() * .4);
      const s = m.state;
      assert.ok(s.carry >= 0 && s.carry <= 1 && s.open >= 0 && s.open <= 1 && s.reveal >= 0 && s.reveal <= 1);
      if (s.carry < 1) assert.equal(s.open, 0, "the disc is only out in hand");
      if (s.open > 0) assert.ok(Math.abs(s.flip) <= RECORD_TIMING.flipGate + 1e-9, "the disc is only out with the front toward the visitor");
    }
    m.back();
    until(m, () => m.phase() === "bin", 8);
  }
});
