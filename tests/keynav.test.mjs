// Keyboard browsing of the 3D shop (phase 21, brief §19): the pure ordering and key logic (src/scene/keynav-core.js), the lazy catalogue
// of the chat (the first load carries no FAQ / knowledge base), and the page wiring the browser relies on. Plain node:test, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { orderHotspots, keynavStep, moveCursor, isBrowsable, HOTSPOT_GROUPS } from "../src/scene/keynav-core.js";
import { translate } from "../src/core/i18n.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFile(path.join(root, file), "utf8");

test("keynav: objects are grouped by area in a fixed order, and left to right inside an area", () => {
  // the eye at the door looking down -z: x < 0 is on the left
  const groups = orderHotspots([
    { kind: "poster", id: "p1", x: 2, z: -5 },
    { kind: "project", id: "right", x: 1, z: -3 },
    { kind: "project", id: "left", x: -1, z: -3 },
    { kind: "project", id: "middle", x: 0, z: -3 },
    { kind: "shopkeeper", id: "shopkeeper", x: 2, z: -4 },
    { kind: "customer", id: "customer-a", x: 0, z: -2 },
    { kind: "app", id: "a1", x: 3, z: 1 }
  ], { x: 0, z: 0 }, { x: 0, z: -1 });
  assert.deepEqual(groups.map((g) => g.group), ["keeper", "records", "apps", "posters"]);
  assert.deepEqual(groups[1].items.map((i) => i.id), ["left", "middle", "right"]);
  // the customers walk about: not browsable (they are reached by walking up to them)
  assert.ok(!groups.some((g) => g.items.some((i) => i.kind === "customer")));
  assert.equal(isBrowsable("customer"), false);
  for (const kind of ["shopkeeper", "project", "music", "app", "about", "cv", "contact", "turntable", "story", "secret", "poster"]) assert.ok(isBrowsable(kind), kind);
  assert.equal(new Set(HOTSPOT_GROUPS.map((g) => g.id)).size, HOTSPOT_GROUPS.length);
});

test("keynav: the order follows the way the visitor looks", () => {
  const items = [{ kind: "project", id: "ahead", x: 0, z: -3 }, { kind: "project", id: "right", x: 3, z: 0 }];
  assert.deepEqual(orderHotspots(items, { x: 0, z: 0 }, { x: 0, z: -1 })[0].items.map((i) => i.id), ["ahead", "right"]);
  assert.deepEqual(orderHotspots(items, { x: 0, z: 0 }, { x: 1, z: 0 })[0].items.map((i) => i.id), ["ahead", "right"]);
  // looking back at the door (+z): what stood on the right (+x) is now on the left
  assert.deepEqual(orderHotspots(items, { x: 0, z: 0 }, { x: 0, z: 1 })[0].items.map((i) => i.id), ["right", "ahead"]);
  assert.deepEqual(orderHotspots([], { x: 0, z: 0 }), []);
});

test("keynav: keys map to steps; nothing else is taken (Tab stays the page's)", () => {
  assert.equal(keynavStep("ArrowRight"), "next");
  assert.equal(keynavStep("ArrowLeft"), "prev");
  assert.equal(keynavStep("ArrowDown"), "nextGroup");
  assert.equal(keynavStep("ArrowUp"), "prevGroup");
  assert.equal(keynavStep("Home"), "first");
  assert.equal(keynavStep("End"), "last");
  assert.equal(keynavStep("Enter"), "activate");
  assert.equal(keynavStep(" "), "activate");
  assert.equal(keynavStep("Escape"), "leave");
  for (const key of ["Tab", "e", "m", "F", "Shift"]) assert.equal(keynavStep(key), null, key);
});

test("keynav: the cursor moves through areas and wraps both ways", () => {
  const groups = [{ group: "keeper", items: [{ id: "k" }] }, { group: "records", items: [{ id: "a" }, { id: "b" }] }, { group: "posters", items: [{ id: "p" }] }];
  let c = moveCursor(groups, { g: -1, i: -1 }, "next");
  assert.deepEqual(c, { g: 0, i: 0 });
  const seen = [];
  for (let n = 0; n < 5; n++) { seen.push(groups[c.g].items[c.i].id); c = moveCursor(groups, c, "next"); }
  assert.deepEqual(seen, ["k", "a", "b", "p", "k"]);
  assert.deepEqual(moveCursor(groups, { g: 0, i: 0 }, "prev"), { g: 2, i: 0 });
  assert.deepEqual(moveCursor(groups, { g: 1, i: 0 }, "prev"), { g: 0, i: 0 });
  assert.deepEqual(moveCursor(groups, { g: 1, i: 1 }, "nextGroup"), { g: 2, i: 0 });
  assert.deepEqual(moveCursor(groups, { g: 0, i: 0 }, "prevGroup"), { g: 2, i: 0 });
  assert.deepEqual(moveCursor(groups, { g: 1, i: 1 }, "first"), { g: 0, i: 0 });
  assert.deepEqual(moveCursor(groups, { g: 0, i: 0 }, "last"), { g: 2, i: 0 });
  assert.deepEqual(moveCursor(groups, { g: 7, i: 3 }, "next"), { g: 0, i: 0 });   // a stale cursor starts again at the top
  assert.deepEqual(moveCursor([], { g: 0, i: 0 }, "next"), { g: -1, i: -1 });
});

test("keynav: every area has a name in both languages; the page carries the button, the card and its live region", async () => {
  for (const g of HOTSPOT_GROUPS) for (const lang of ["fr", "en"]) assert.notEqual(translate(lang, `keynav.group.${g.id}`), `keynav.group.${g.id}`, `${lang} keynav.group.${g.id}`);
  const html = await read("index.html");
  assert.match(html, /<button[^>]*id="keynav-start"[^>]*data-i18n="keynav.start"/);
  assert.match(html, /id="keynav"[^>]*tabindex="-1"[^>]*aria-describedby="keynav-help"/);
  assert.match(html, /id="keynav-live"[^>]*role="status"[^>]*aria-live="polite"/);
  // the start button comes before the menu button: Tab reaches it right after the skip links
  assert.ok(html.indexOf('id="keynav-start"') < html.indexOf('id="menu-button"'));
});

test("first load: the chat's catalogue (local FAQ + knowledge base) is loaded on first use, not with the page", async () => {
  const client = await read("src/ai/client.js");
  assert.doesNotMatch(client, /^\s*import[^;]*from\s+["']\.\/local-faq\.js["']/m, "client.js must not import local-faq.js statically");
  assert.doesNotMatch(client, /^\s*import[^;]*from\s+["']\.\.\/data\/knowledge\.js["']/m, "client.js must not import knowledge.js statically");
  assert.match(client, /import\(\s*["']\.\/local-faq\.js["']\s*\)/);
  const html = await read("index.html");
  assert.doesNotMatch(html, /modulepreload[^>]*local-faq\.js/);
  assert.doesNotMatch(html, /modulepreload[^>]*knowledge\.js/);
  // the chat's opening suggestions do not wait for it
  const { STARTER_QUESTIONS } = await import("../src/ai/starters.js");
  assert.ok(STARTER_QUESTIONS.fr.length >= 3 && STARTER_QUESTIONS.en.length === STARTER_QUESTIONS.fr.length);
});
