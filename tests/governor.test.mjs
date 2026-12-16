// The 60 fps governor (src/scene/governor.js), driven by simulated devices: frame time = CPU + GPU cost x pixels (ratio²) x tier weight,
// shown on a v-synced 60 Hz display (a frame that misses 16.7 ms waits for the next refresh).
import test from "node:test";
import assert from "node:assert/strict";
import { createGovernor, GOVERNOR } from "../src/scene/governor.js";

const TIERS = ["high", "medium", "low"];
const CAP = { high: 2, medium: 1.5, low: 1.25 };
const WEIGHT = { high: 1.7, medium: 1, low: .62 };
const VSYNC = 1000 / 60;

function simulate({ tier = "medium", deviceRatio = 1.5, cpuMs = 4, gpuMs, seconds = 120, fixedDeltaMs = null, effectGpuMs = null, log = null }) {
  // gpuMs = GPU time of the MEDIUM tier at ratio 1; effectGpuMs = the painting filter's extra GPU time at ratio 1 (null: no effect lever)
  const dev = { tier, ratio: Math.min(deviceRatio, CAP[tier]), floors: 0, tierChanges: 0, ratioChanges: 0, effect: effectGpuMs != null, effectOffAuto: false, effectChanges: 0 };
  let gov;
  const io = {
    getRatio: () => dev.ratio,
    getCap: () => Math.min(deviceRatio, CAP[dev.tier]),
    setRatio: (r) => { dev.ratio = r; dev.ratioChanges++; },
    canStepDown: () => TIERS.indexOf(dev.tier) < TIERS.length - 1,
    stepDown: () => { dev.tier = TIERS[TIERS.indexOf(dev.tier) + 1]; dev.ratio = Math.min(deviceRatio, CAP[dev.tier]); dev.tierChanges++; gov.reset(); },
    onFloor: () => { dev.floors++; }
  };
  if (effectGpuMs != null) Object.assign(io, {
    effectOn: () => dev.effect, canDisableEffect: () => dev.effect,
    disableEffect: () => { dev.effect = false; dev.effectOffAuto = true; dev.effectChanges++; },
    canEnableEffect: () => !dev.effect && dev.effectOffAuto,
    enableEffect: () => { dev.effect = true; dev.effectOffAuto = false; dev.effectChanges++; }
  });
  gov = createGovernor(io);
  let t = 0, frames = 0, onTime = 0;
  const lastHalf = { frames: 0, onTime: 0 };
  while (t < seconds * 1000) {
    const work = cpuMs + (gpuMs + (dev.effect ? effectGpuMs : 0)) * dev.ratio * dev.ratio * WEIGHT[dev.tier];
    const delta = fixedDeltaMs ?? Math.ceil(work / VSYNC - 1e-9) * VSYNC;
    t += delta; frames++;
    if (delta <= VSYNC + .01) onTime++;
    if (t > seconds * 500) { lastHalf.frames++; if (delta <= VSYNC + .01) lastHalf.onTime++; }
    const d = gov.sample(delta / 1000);
    if (log && d && d !== "ok" && d !== "warmup") log.push(d);
  }
  return { ...dev, frames, onTime: onTime / frames, steady: lastHalf.onTime / lastHalf.frames };
}

test("an average laptop that is GPU-bound at full resolution settles at 60 fps by lowering the resolution, not the tier", () => {
  // medium tier at ratio 1.5 = 4 + 10 x 2.25 = 26.5 ms (~38 fps before the governor)
  const r = simulate({ tier: "medium", deviceRatio: 1.5, cpuMs: 4, gpuMs: 10 });
  assert.equal(r.tier, "medium");
  assert.ok(r.ratio < 1.15 && r.ratio >= GOVERNOR.floor, `ratio ${r.ratio}`);
  assert.ok(r.steady > .9, `on-time frames in the second minute: ${r.steady}`);
  assert.equal(r.floors, 0);
});

test("a fast device keeps full resolution and its tier, with no changes at all", () => {
  const r = simulate({ tier: "high", deviceRatio: 2, cpuMs: 3, gpuMs: 1.5 });
  assert.equal(r.tier, "high");
  assert.equal(r.ratio, 2);
  assert.equal(r.ratioChanges, 0);
  assert.equal(r.onTime, 1);
});

test("a device that starts below its cap probes upward and keeps a probe that holds", () => {
  const r = simulate({ tier: "medium", deviceRatio: 1.5, cpuMs: 3, gpuMs: 4, seconds: 30 });
  assert.equal(r.ratio, 1.5);
  // simulate a device started at a low ratio: the probe raises it back
  let ratio = .8, sets = 0;
  const gov = createGovernor({ getRatio: () => ratio, getCap: () => 1.5, setRatio: (x) => { ratio = x; sets++; }, canStepDown: () => true, stepDown: () => {}, onFloor: () => {} });
  for (let i = 0; i < 60 * 40; i++) gov.sample(VSYNC / 1000);
  assert.ok(ratio > 1.3, `ratio after 40 good seconds: ${ratio}`);
  assert.ok(sets >= 5);
});

test("probes that fail back off instead of oscillating", () => {
  // the cap is too heavy by a hair: every probe up fails; the governor must not keep bouncing every few seconds
  const r = simulate({ tier: "medium", deviceRatio: 1.5, cpuMs: 4, gpuMs: 6, seconds: 300 });
  assert.ok(r.ratioChanges < 30, `ratio changes in 5 minutes: ${r.ratioChanges}`);
  assert.ok(r.steady > .95, `steady on-time frames: ${r.steady}`);
});

test("a browser that caps rAF at 30 fps (battery saver) is recognised by one check window, then left alone", () => {
  const r = simulate({ tier: "high", deviceRatio: 2, cpuMs: 3, gpuMs: 1, fixedDeltaMs: 1000 / 30 });
  assert.equal(r.tier, "high");
  assert.equal(r.ratio, 2);
  assert.equal(r.ratioChanges, 2);   // one second at the floor, then back to full resolution for good
  assert.equal(r.floors, 0);
});

test("a very slow device steps down to the lowest tier, then reports the performance floor exactly once", () => {
  const r = simulate({ tier: "high", deviceRatio: 2, cpuMs: 30, gpuMs: 60, seconds: 90 });
  assert.equal(r.tier, "low");
  assert.ok(r.ratio <= GOVERNOR.floor + .01);
  assert.equal(r.floors, 1);
});

test("warm-up: the first seconds after a (re)build never change anything", () => {
  let ratio = 1.5, sets = 0;
  const gov = createGovernor({ getRatio: () => ratio, getCap: () => 1.5, setRatio: (x) => { ratio = x; sets++; }, canStepDown: () => true, stepDown: () => { sets++; }, onFloor: () => {} });
  for (let i = 0; i < 20; i++) gov.sample(.1);   // 2 s of 10 fps (shader compile)
  assert.equal(sets, 0);
});

test("the painting filter is the first lever: a device slow only because of it turns it off and keeps its resolution and tier", () => {
  // medium at ratio 1.5: 3 + 4 x 2.25 = 12 ms without the filter, 3 + 7 x 2.25 = 18.75 ms with it
  const log = [];
  const r = simulate({ tier: "medium", deviceRatio: 1.5, cpuMs: 3, gpuMs: 4, effectGpuMs: 3, seconds: 300, log });
  assert.equal(log[0], "effect-off", `first decision: ${log[0]}`);
  assert.equal(r.tier, "medium");
  assert.equal(r.ratio, 1.5);
  assert.ok(!log.includes("ratio-down") && !log.includes("tier"), log.join(","));
  assert.ok(r.effectChanges < 16, `filter toggles in 5 minutes: ${r.effectChanges}`);   // probes back off (20 s .. 160 s)
  assert.ok(r.steady > .95, `steady on-time frames: ${r.steady}`);
});

test("a slow device drops the painting filter before the resolution, then lowers the resolution", () => {
  const log = [];
  const r = simulate({ tier: "medium", deviceRatio: 1.5, cpuMs: 4, gpuMs: 10, effectGpuMs: 4, log });
  assert.equal(log[0], "effect-off");
  assert.ok(log.indexOf("ratio-down") > 0, log.join(","));
  assert.equal(r.effect, false);
  assert.equal(r.tier, "medium");
});

test("a device with headroom keeps the painting filter, and the filter comes back after a slow spell", () => {
  const fast = simulate({ tier: "medium", deviceRatio: 1.5, cpuMs: 3, gpuMs: 2, effectGpuMs: 1.5, seconds: 60 });
  assert.equal(fast.effect, true);
  assert.equal(fast.effectChanges, 0);
  // a temporary slow spell (a background tab hogging the GPU), then normal frames: the filter is restored
  let effect = true, off = false, ratio = 1.5;
  const gov = createGovernor({
    getRatio: () => ratio, getCap: () => 1.5, setRatio: (x) => { ratio = x; }, canStepDown: () => false, stepDown: () => {}, onFloor: () => {},
    effectOn: () => effect, canDisableEffect: () => effect, disableEffect: () => { effect = false; off = true; },
    canEnableEffect: () => off && !effect, enableEffect: () => { effect = true; off = false; }
  });
  for (let i = 0; i < 60 * 4; i++) gov.sample(VSYNC / 1000);
  for (let i = 0; i < 30 * 2; i++) gov.sample(2 * VSYNC / 1000);
  assert.equal(effect, false);
  for (let i = 0; i < 60 * 60; i++) gov.sample(VSYNC / 1000);
  assert.equal(effect, true);
  assert.equal(ratio, 1.5);
});
