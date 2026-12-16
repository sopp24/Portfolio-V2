// The auto-upgrade decisions (src/scene/upgrade.js): when to try the high tier, when to keep it, what is remembered.
import test from "node:test";
import assert from "node:assert/strict";
import { createUpgrader, refreshHz, frameStats, upgradeAllowed, startTier, readRecord, writeRecord, UPGRADE } from "../src/scene/upgrade.js";

// frame times (ms) of a v-synced display: `hz`, with a fraction `miss` of frames that miss one refresh, and a little jitter
function frames(seconds, hz, { miss = 0, jitter = .3, seed = 1 } = {}) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const out = [], v = 1000 / hz;
  for (let t = 0; t < seconds * 1000;) {
    const ms = (rnd() < miss ? 2 * v : v) + (rnd() - .5) * jitter;
    out.push(ms); t += ms;
  }
  return out;
}
function run(up, list, ctx = { stable: true }) {
  for (const ms of list) { const d = up.sample(ms / 1000, ctx); if (d) return d; }
  return null;
}

test("refresh rate and 1% low from frame times", () => {
  assert.equal(refreshHz(frames(5, 75)), 75);
  assert.equal(refreshHz(frames(5, 60, { miss: .1 })), 60);
  assert.equal(refreshHz(frames(5, 144)), 144);
  const s = frameStats(frames(10, 60, { miss: .02 }));
  assert.ok(s.fps > 58 && s.fps < 60, `fps ${s.fps}`);
  assert.ok(s.low1 < 31, `1% low ${s.low1}`);
});

test("a device with headroom on medium (the owner's M4: 75 Hz, 1% low ~70) tries high after the baseline, and keeps a high that holds", () => {
  const up = createUpgrader();
  const base = frames(UPGRADE.baseline + .5, 75, { jitter: 2 });
  const d = run(up, base);
  assert.equal(d?.action, "try");
  assert.equal(d.hz, 75);
  up.trialStarted();
  const keep = run(up, frames(UPGRADE.trialWarmup + UPGRADE.trial + .5, 75, { jitter: 2, seed: 7 }));
  assert.equal(keep?.action, "keep");
  assert.equal(up.status().phase, "done");
});

test("a high tier that drops frames is reverted", () => {
  const up = createUpgrader();
  assert.equal(run(up, frames(UPGRADE.baseline + .5, 60))?.action, "try");
  up.trialStarted();
  const d = run(up, frames(UPGRADE.trialWarmup + UPGRADE.trial + .5, 60, { miss: .08 }));
  assert.equal(d?.action, "revert");
  assert.equal(d.reason, "slow");
});

test("the trial's warm-up (shader compile, the first shadow maps) is not judged", () => {
  const up = createUpgrader();
  run(up, frames(UPGRADE.baseline + .5, 60));
  up.trialStarted();
  const warm = frames(UPGRADE.trialWarmup - .2, 60, { miss: .5 });          // slow, but inside the warm-up
  assert.equal(run(up, warm), null);
  assert.equal(run(up, frames(UPGRADE.trial + 1, 60))?.action, "keep");
});

test("no headroom, no trial: a medium device that misses frames, a 30 fps cap, unstable frames", () => {
  const busy = createUpgrader();
  assert.equal(run(busy, frames(60, 60, { miss: .05 })), null);
  assert.match(busy.status().note, /no headroom/);
  const capped = createUpgrader();
  assert.equal(run(capped, frames(60, 30)), null);
  const unstable = createUpgrader();
  assert.equal(run(unstable, frames(60, 60), { stable: false }), null);
});

test("a governor decision or a hitch during the trial reverts it; stop() ends everything", () => {
  const up = createUpgrader();
  run(up, frames(UPGRADE.baseline + .5, 60));
  up.trialStarted();
  run(up, frames(UPGRADE.trialWarmup + 1, 60));
  assert.equal(up.abort("governor")?.action, "revert");
  assert.equal(up.sample(1 / 60), null);
  const h = createUpgrader();
  run(h, frames(UPGRADE.baseline + .5, 60));
  h.trialStarted();
  run(h, frames(UPGRADE.trialWarmup + 1, 60));
  assert.equal(h.sample(.4)?.reason, "hitch");
  const m = createUpgrader();
  m.stop("manual");
  assert.equal(run(m, frames(30, 60)), null);
});

test("who may try: only an auto medium, no data-saving hints, no recent failure; a kept high starts the next visit", () => {
  const now = Date.now();
  assert.equal(upgradeAllowed({ tier: "medium", manual: false, record: null, now }), true);
  assert.equal(upgradeAllowed({ tier: "medium", manual: true, record: null, now }), false);
  assert.equal(upgradeAllowed({ tier: "low", manual: false, record: null, now }), false);
  assert.equal(upgradeAllowed({ tier: "medium", manual: false, record: null, now, saveData: true }), false);
  assert.equal(upgradeAllowed({ tier: "medium", manual: false, record: null, now, reducedData: true }), false);
  assert.equal(upgradeAllowed({ tier: "medium", manual: false, record: null, now, lowBattery: true }), false);
  assert.equal(upgradeAllowed({ tier: "medium", manual: false, record: { fail: now - 864e5 }, now }), false);
  assert.equal(upgradeAllowed({ tier: "medium", manual: false, record: { fail: now - 30 * 864e5 }, now }), true);
  assert.equal(startTier("medium", { record: { tier: "high" } }), "high");
  assert.equal(startTier("medium", { manual: true, record: { tier: "high" } }), "medium");
  assert.equal(startTier("low", { record: { tier: "high" } }), "low");
  assert.equal(startTier("medium", { record: { fail: now } }), "medium");
});

test("the verdict survives in storage, and a blocked storage is harmless", () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  writeRecord({ tier: "high", at: 1 }, storage);
  assert.deepEqual(readRecord(storage), { tier: "high", at: 1 });
  const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(readRecord(blocked), null);
  assert.doesNotThrow(() => writeRecord({ fail: 1 }, blocked));
});
