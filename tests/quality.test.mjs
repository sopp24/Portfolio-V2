// Tier selection and tier budgets (src/scene/quality.js): the "average laptop" class must start on medium, and medium must stay cheap.
import test from "node:test";
import assert from "node:assert/strict";
import { gpuClass, TIERS, stepDown } from "../src/scene/quality.js";

test("GPU classes: average laptops start on medium, software rendering on low", () => {
  const cases = [
    ["ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)", "integrated"],
    ["ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)", "integrated"],
    ["ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)", "integrated"],
    ["ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)", "integrated"],
    ["ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)", "integrated"],
    ["Apple GPU", "integrated"],
    ["ANGLE (NVIDIA, NVIDIA GeForce MX450 Direct3D11 vs_5_0 ps_5_0, D3D11)", "integrated"],
    ["ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)", "discrete"],
    ["ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)", "discrete"],
    ["ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)", "discrete"],
    ["ANGLE (Intel, Intel(R) Arc(TM) A370M Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)", "discrete"],
    ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)", "software"],
    ["llvmpipe (LLVM 15.0.7, 256 bits)", "software"]
  ];
  for (const [name, expected] of cases) assert.equal(gpuClass(name), expected, name);
});

test("medium (the laptop tier) carries no full-screen extras: no AO, no reflection, no SMAA, no sharpen, half-resolution bloom", () => {
  const m = TIERS.medium;
  assert.equal(m.ao, false);
  assert.equal(m.reflections, false);
  assert.equal(m.smaa, false);
  assert.equal(m.fxaa, true);
  assert.equal(m.sharpen, 0);
  assert.equal(m.msaa, 0);
  assert.ok(m.bloomScale <= .5);
  assert.equal(m.taa, true);     // smooth edges at rest for ~2 cheap passes, nothing while moving
  assert.equal(m.probe, true);   // floor reflections from one capture, nothing per frame
  assert.ok(m.dprCap <= 1.5);
});

test("tiers step down high -> medium -> low and stop", () => {
  assert.equal(stepDown(TIERS.high).id, "medium");
  assert.equal(stepDown(TIERS.medium).id, "low");
  assert.equal(stepDown(TIERS.low), null);
});
