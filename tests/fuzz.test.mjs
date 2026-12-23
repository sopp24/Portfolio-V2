// Phase 22: regressions for the bugs the seeded monkey test found (scratchpad fuzz.cjs; seeds and before / after in
// docs/ACCESSIBILITY_PERFORMANCE.md §1.10). One test per fix; the browser-side repro is the fuzzer's seed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dockAnnouncements } from "../src/ui/record-dock.js";
import { focusLanding, twoDTarget } from "../src/ui/focus-landing.js";
import { shopkeeperOffered } from "../src/ui/panels.js";

test("dock: nothing in hand before and after (leaving the shop empty-handed) says nothing and does not throw", () => {
  assert.deepEqual(dockAnnouncements(null, null), []);
  assert.deepEqual(dockAnnouncements(null, { kind: "project", side: "front" }, "X"), [["dock.sr.taken", { title: "X" }]]);
  assert.deepEqual(dockAnnouncements({ title: "X", side: "front" }, null), [["dock.sr.back", { title: "X" }]]);
  assert.deepEqual(dockAnnouncements({ side: "front", revealed: false, open: true }, { kind: "project", side: "back", inHand: true, revealed: true, open: false }).map((x) => x[0]),
    ["dock.sr.back-side", "dock.sr.open", "dock.sr.closed"]);
  assert.deepEqual(dockAnnouncements({ side: "front" }, { kind: "app", side: "back", inHand: true }), []);
});

test("focus landing: a close that drops the focus on <body> lands it on the keyboard card (borrowed) or the shop", () => {
  const base = { inShop: true, bodyFocused: true, pointerLock: false, twoD: false, keynavAway: false };
  assert.equal(focusLanding(base), "canvas");
  assert.equal(focusLanding({ ...base, keynavAway: true }), "keynav");
  assert.equal(focusLanding({ ...base, bodyFocused: false }), null, "a panel's own focus return wins");
  assert.equal(focusLanding({ ...base, pointerLock: true }), null, "walking with the pointer locked");
  // phase 23: a sheet closed over the 2D collection after it re-rendered (its opener replaced): back into the collection
  assert.equal(focusLanding({ ...base, twoD: true }), "twoD", "the 2D view: its last opener, else its title");
  assert.equal(focusLanding({ ...base, twoD: true, inShop: false }), "twoD", "the 2D page alone (?mode=2d) too");
  assert.equal(focusLanding({ ...base, twoD: true, panelOpen: true }), "panel", "a sheet still open over the 2D view: into it");
  assert.equal(focusLanding({ ...base, twoD: true, pointerLock: true }), null);
  assert.equal(focusLanding({ ...base, inShop: false }), null, "the intro");
  assert.equal(focusLanding({ ...base, panelOpen: true, keynavAway: true }), "panel", "dropped inside a panel still open: back into it");
});

test("focus landing (phase 23): in the 2D collection, the last opener's re-rendered twin, else the title", () => {
  // the fuzzer's case: a sheet opened from a sleeve, the collection re-rendered under it (filter / language), the sheet closed
  const title = { id: "dir-title" }, a = { dataset: { focusKey: "project:p1" } }, b = { dataset: { focusKey: "project:p2" } };
  const root = (last, items) => ({ dataset: last ? { lastOpened: last } : {}, querySelectorAll: () => items, querySelector: (s) => (s === "#dir-title" ? title : null) });
  assert.equal(twoDTarget(root("project:p2", [a, b])), b);
  assert.equal(twoDTarget(root("project:p9", [a, b])), title, "the opener filtered out: the title");
  assert.equal(twoDTarget(root("", [a, b])), title);
  assert.equal(twoDTarget(null), null);
});

test("sheets (phase 23): over the 2D collection the About / CV sheets do not offer the shopkeeper (the chat is in the 3D shop)", () => {
  const ask = () => {};
  assert.equal(shopkeeperOffered(ask, false), true, "in the shop: offered");
  assert.equal(shopkeeperOffered(ask, true), false, "over the 2D collection: not offered (it opened an unseen chat)");
  assert.equal(shopkeeperOffered(undefined, false), false);
});

test("shopkeeper: a greeting flag left on (the opening skipped mid-wave, the shop left mid-wave) stops after GREET_MAX", async () => {
  const { greetGate, GREET_MAX } = await import("../src/scene/behavior-core.js");
  const g = { t: 0 };
  let on = 0, t = 0;
  for (; t < 30; t += 1 / 30) if (greetGate(g, true, 1 / 30)) on += 1 / 30;
  assert.ok(Math.abs(on - GREET_MAX) < 0.05, `waved ${on.toFixed(2)} s of 30`);
  assert.equal(greetGate(g, false, 1 / 30), false);
  assert.equal(greetGate(g, true, 1 / 30), true, "a new greeting after the flag dropped");
  // the real ones are shorter: an opening's 2 s and the chat's 2.2 s overlapping still wave throughout
  const h = { t: 0 };
  for (let k = 0; k < 4.4 * 30; k++) assert.equal(greetGate(h, true, 1 / 30), true);
  assert.equal(greetGate({ t: 0 }, true, NaN), true, "a bad frame step counts as none");
});
