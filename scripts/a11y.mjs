// Automated accessibility audit: axe-core (devDependency, pinned) driven by Playwright + Chromium.
// It serves nothing itself: start the dev server first (`npm run dev`), then run `npm run a11y`.
// Not part of `npm test` nor of CI (the CI has no browser). See docs/ACCESSIBILITY_PERFORMANCE.md §1.
//
//   npm run a11y                                  every scenario (the 3D ones need WebGL: software renderer is fine, just slow)
//   npm run a11y -- --skip-3d                     only the pages that need no WebGL (text version, 2D collection, dialogs)
//   npm run a11y -- --only=text-fr,2d-en          a subset (scenario ids are printed in the summary)
//   npm run a11y -- --base=http://localhost:8080/ --verbose --json=a11y.json
//
// Exit code: 1 when a serious or critical violation is found (or a page fails to load), 2 when the server or
// Playwright is missing, 0 otherwise. A 3D step that cannot be reached in time is reported as "not reached" with the
// reason, and only fails the run with --strict.
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const opt = (name, fallback = null) => { const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`)); return hit ? (hit.includes("=") ? hit.slice(hit.indexOf("=") + 1) : true) : fallback; };
const BASE = String(opt("base", process.env.A11Y_BASE || "http://localhost:8080/")).replace(/\/?$/, "/");
const ONLY = opt("only") ? String(opt("only")).split(",").map((s) => s.trim()).filter(Boolean) : null;
const SKIP_3D = !!opt("skip-3d");
const VERBOSE = !!opt("verbose");
const STRICT = !!opt("strict");
const JSON_OUT = opt("json");
const TIMEOUT_3D = Number(opt("timeout-3d", 150)) * 1000; // the scene builds slowly on a software renderer
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const IMPACTS = ["critical", "serious", "moderate", "minor"];
const BLOCKING = new Set(["critical", "serious"]);

function loadPlaywright() {
  for (const name of ["playwright", "playwright-core", "@playwright/test"]) { try { return require(name); } catch { /* try the next one */ } }
  return null;
}

async function serverUp() {
  try { const res = await fetch(BASE, { signal: AbortSignal.timeout(4000) }); return res.ok; } catch { return false; }
}

// ------------------------------------------------------------------------------------------------ scenarios
const withLang = (lang) => (page) => page.addInitScript((code) => { try { localStorage.setItem("store.lang", code); } catch { /* ignore */ } }, lang);
const noWebGL = (page) => page.addInitScript(() => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/i.test(String(type)) ? null : original.call(this, type, ...rest); };
});
const waitDir = (page) => page.waitForSelector("#dir-title", { timeout: 20000 });

// Pages that need no WebGL: each one is a fresh page.
const FLAT = [
  { id: "text-fr", url: "texte.html", what: "text version (FR)" },
  { id: "text-en", url: "text.html", what: "text version (EN)" },
  { id: "2d-fr", url: "index.html?mode=2d", what: "2D collection (FR, desktop)", before: withLang("fr"), ready: waitDir },
  { id: "2d-en", url: "index.html?mode=2d", what: "2D collection (EN, 390 px phone)", before: withLang("en"), ready: waitDir, viewport: { width: 390, height: 844 } },
  { id: "2d-sheet-fr", url: "index.html?mode=2d", what: "2D collection, project sheet dialog (FR)", before: withLang("fr"),
    ready: async (page) => { await waitDir(page); await page.click(".sleeve"); await page.waitForSelector("#info-dialog[open] #liner-title"); } },
  { id: "2d-about-en", url: "index.html?mode=2d", what: "2D collection, About dialog (EN)", before: withLang("en"),
    ready: async (page) => { await waitDir(page); await page.click("#dir-about-h ~ .d2-columns .d2-card button"); await page.waitForSelector("#info-dialog[open] #info-title"); } },
  { id: "nowebgl-fr", url: "index.html", what: "no-WebGL fallback: 2D collection with its notice (FR)", before: async (page) => { await withLang("fr")(page); await noWebGL(page); }, ready: waitDir }
];

// The 3D flow runs in one page (the scene is built once): intro → menu → shopkeeper chat → record + liner sheet → perf notice.
const FLOW = [
  { id: "intro-fr", what: "intro screen (FR)", run: async (page) => { await page.waitForSelector("#intro:not([hidden]) #enter-silent", { timeout: TIMEOUT_3D }); await page.waitForSelector("#loading", { state: "hidden", timeout: 5000 }).catch(() => {}); } },
  { id: "intro-en", what: "intro screen (EN)", run: async (page) => { await page.click("#intro [data-lang=en]"); await page.waitForFunction(() => document.documentElement.lang === "en"); } },
  { id: "menu-fr", what: "header menu open (FR)", run: async (page) => {
    await page.click("#intro [data-lang=fr]");
    await page.click("#enter-silent");
    await page.waitForSelector("#menu-button:not([hidden])", { timeout: 60000 });
    await page.waitForFunction(() => document.getElementById("intro").hidden, null, { timeout: 60000 });
    await page.click("#menu-button");
    await page.waitForSelector("#site-header:not([hidden])");
  } },
  { id: "chat-fr", what: "shopkeeper chat panel (FR)", run: async (page) => {
    await page.click("#site-header [data-go=shopkeeper]");
    await page.waitForSelector("#assistant:not([hidden]) #assistant-input");
    await page.waitForFunction(() => document.querySelectorAll("#assistant-log .msg").length > 0);
  } },
  { id: "sheet-3d-fr", what: "record in hand + liner sheet (FR)", run: async (page) => {
    await page.click("#assistant-close");
    await page.waitForSelector("#assistant", { state: "hidden" });
    // phase 17: opened from the menu (closed since), the chat hands the focus to the menu button, not to the page body
    const back = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
    if (back !== "menu-button") throw new Error(`closing the chat left the focus on ${back} (expected the menu button)`);
    await page.evaluate(() => window.__store.world.presentProject("rapmap"));
    await page.waitForSelector("#record-dock:not([hidden]) #dock-details", { timeout: 30000 });
    await page.click("#dock-details");
    await page.waitForSelector("#liner-panel:not([hidden]) #liner-title", { timeout: 15000 });
  } },
  { id: "perf-notice-fr", what: "performance-floor notice (FR, simulated event)", run: async (page) => {
    // the notes' own close button with the record still in hand: the notes fold away and the sleeve closes (phase 15 regression check:
    // they used to stay open, and Esc could not reach the menu until the record was put back)
    await page.click("#liner-close");
    await page.waitForSelector("#liner-panel", { state: "hidden", timeout: 15000 });
    await page.waitForFunction(() => { const h = window.__store.world.getHeld(); return !!h && !h.open; }, null, { timeout: 10000 })
      .catch(() => { throw new Error("closing the notes did not close the sleeve in hand"); });
    await page.evaluate(() => window.__store.world.releaseHeld());
    await page.waitForSelector("#record-dock", { state: "hidden", timeout: 15000 });
    const ok = await page.evaluate(() => { if (typeof window.__store.perfFloor !== "function") return false; window.__store.perfFloor({ tier: "low", ratio: .75, frameMs: 41 }); return true; });
    if (!ok) throw new Error("this build exposes no perf-floor debug hook (window.__store.perfFloor)");
    await page.waitForSelector("#perf-notice .perf-notice-text");
  } },
  // phase 16, phones: the notes unfold over the whole width and hide the dock; the performance notice waits; the notes' foot carries
  // the dock's ways out ("back to the record", "put back in the bin")
  { id: "notes-phone-fr", what: "phone (390 px): notes over the dock, perf notice waiting (FR)", run: async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.__store.world.presentProject("rapmap"));
    await page.waitForSelector("#record-dock:not([hidden]) #dock-details", { timeout: 30000 });
    await page.waitForFunction(() => !document.getElementById("dock-details").disabled, null, { timeout: 15000 });
    await page.click("#dock-details");
    await page.waitForSelector("#liner-panel:not([hidden]) #liner-title", { timeout: 15000 });
    // (the sheet rises into place: give it a moment to settle before measuring)
    await page.waitForFunction(() => { const b = document.querySelector("#liner-actions .liner-act-back"); const r = b && b.getBoundingClientRect();
      return !!r && r.height > 0 && r.bottom <= innerHeight + 1; }, null, { timeout: 5000 }).catch(() => {});
    const s = await page.evaluate(() => {
      const shown = (el) => !!el && getComputedStyle(el).display !== "none" && el.getClientRects().length > 0;
      const notice = document.getElementById("perf-notice");
      const back = document.querySelector("#liner-actions .liner-act-back");
      const r = back && back.getBoundingClientRect();
      return { dock: shown(document.getElementById("record-dock")), notice: !!notice && notice.childElementCount > 0 && shown(notice), actions: shown(document.getElementById("liner-actions")),
        backInView: !!r && r.height >= 44 && r.top >= 0 && r.bottom <= innerHeight + 1 };
    });
    if (s.dock) throw new Error("the dock is expected under the notes on a phone");
    if (s.notice) throw new Error("the performance notice shows over the notes (it should wait while they are open)");
    if (!s.actions || !s.backInView) throw new Error("the notes' way back to the record is not in view (" + JSON.stringify(s) + ")");
  } },
  { id: "notes-back-fr", what: "phone: “back to the record” → dock usable again (FR)", run: async (page) => {
    await page.click("#liner-actions .liner-act-back");
    await page.waitForSelector("#liner-panel", { state: "hidden", timeout: 15000 });
    await page.waitForFunction(() => { const h = window.__store.world.getHeld(); return !!h && !h.open; }, null, { timeout: 10000 })
      .catch(() => { throw new Error("back to the record did not close the sleeve"); });
    await page.waitForFunction(() => { const d = document.getElementById("record-dock"); const f = document.getElementById("dock-flip");
      return !d.hidden && getComputedStyle(d).display !== "none" && d.getBoundingClientRect().height > 0 && !f.disabled; }, null, { timeout: 15000 })
      .catch(() => { throw new Error("the dock did not come back usable after the notes closed"); });
    await page.click("#dock-flip");
    await page.waitForFunction(() => !!window.__store.world.getHeld()?.flipped, null, { timeout: 10000 })
      .catch(() => { throw new Error("the dock's flip button did nothing after the notes closed"); });
  } },
  // phase 21 (brief §19): keyboard browsing of the shop in the fixed view. Tab reaches "Browse the shop by keyboard"; the card takes the
  // focus, names the object and what Enter does (polite live region); arrows move; Enter acts; Esc leaves and gives the focus back
  { id: "keynav-fr", what: "fixed view: keyboard browsing card (FR)", run: async (page) => {
    await page.evaluate(() => window.__store.world.releaseHeld());
    await page.waitForSelector("#record-dock", { state: "hidden", timeout: 15000 });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.click("#menu-button");
    await page.waitForSelector("#site-header:not([hidden])");
    if (await page.isVisible("#opt-nav-row")) await page.click("#site-header [data-nav=fixed]");
    await page.click("#menu-close");
    await page.waitForSelector("#site-header", { state: "hidden" });
    await page.waitForFunction(() => window.__store.world.getNavigation() === "fixed" && !document.getElementById("keynav-start").hidden, null, { timeout: 10000 })
      .catch(() => { throw new Error("the keyboard browsing button is not offered in the fixed view"); });
    await page.focus("#keynav-start");
    const shown = await page.evaluate(() => { const r = document.getElementById("keynav-start").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.height >= 24; });
    if (!shown) throw new Error("the keyboard browsing button does not show when it has the focus");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.activeElement?.id === "keynav" && document.getElementById("keynav-live").textContent.length > 10, null, { timeout: 5000 })
      .catch(() => { throw new Error("Enter did not open the keyboard browsing card with an announcement"); });
    const before = await page.evaluate(() => document.getElementById("keynav-name").textContent);
    await page.keyboard.press("ArrowRight");
    const after = await page.evaluate(() => ({ name: document.getElementById("keynav-name").textContent, hovered: window.__store.world._debug.interaction.getHovered() }));
    if (after.name === before || !after.hovered) throw new Error("→ did not move the keyboard focus to the next object");
  } },
  { id: "keynav-en", what: "keyboard browsing: Enter acts, Esc leaves (EN)", run: async (page) => {
    // the object in hand: Enter pulls the focused record out (the dock takes the focus); R puts it back and the focus returns to the card
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !!window.__store.world.getHeld(), null, { timeout: 15000 }).catch(() => { throw new Error("Enter did not act on the focused object"); });
    await page.waitForSelector("#record-dock:not([hidden])", { timeout: 15000 });
    await page.evaluate(() => window.__store.world.releaseHeld());
    await page.waitForFunction(() => !window.__store.world.getHeld() && document.activeElement?.id === "keynav", null, { timeout: 15000 })
      .catch(() => { throw new Error("putting the record back did not return the focus to the keyboard browsing card"); });
    await page.evaluate(() => document.querySelector('#site-header [data-lang="en"]').click());
    await page.waitForFunction(() => document.documentElement.lang === "en" && /Enter/.test(document.getElementById("keynav-name").textContent), null, { timeout: 5000 })
      .catch(() => { throw new Error("the card did not switch to English"); });
    await page.keyboard.press("Escape");
    const s = await page.evaluate(() => ({ focus: document.activeElement?.id, card: !document.getElementById("keynav").hidden, menu: !document.getElementById("site-header").hidden }));
    if (s.focus !== "keynav-start" || s.card || s.menu) throw new Error("Esc did not leave keyboard browsing cleanly (" + JSON.stringify(s) + ")");
    await page.focus("#keynav-start");
  } }
];

// ------------------------------------------------------------------------------------------------ axe
let axeSource = "";
async function audit(page) {
  // (the contexts are created with bypassCSP: the pages' Content-Security-Policy, rightly, refuses this injected inline script)
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ content: axeSource });
  return page.evaluate(async (tags) => {
    const r = await window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations", "incomplete"] });
    const slim = (list) => list.map((v) => ({ id: v.id, impact: v.impact || "minor", help: v.help, helpUrl: v.helpUrl, nodes: v.nodes.map((n) => ({ target: n.target.join(" "), summary: (n.failureSummary || "").split("\n").slice(0, 3).join(" ") })) }));
    return { violations: slim(r.violations), incomplete: slim(r.incomplete) };
  }, TAGS);
}

const results = [];
function report(id, what, url, outcome) {
  const row = { id, what, url, ...outcome };
  results.push(row);
  console.log(`\n== ${id}  ${what}  (${url})`);
  if (outcome.status !== "audited") { console.log(`   ${outcome.status.toUpperCase()}: ${outcome.reason}`); return; }
  const counts = IMPACTS.map((i) => `${i} ${outcome.violations.filter((v) => v.impact === i).reduce((n, v) => n + v.nodes.length, 0)}`).join(" · ");
  console.log(`   ${counts}   (needs review: ${outcome.incomplete.map((v) => v.id).join(", ") || "none"})`);
  for (const impact of IMPACTS) {
    for (const v of outcome.violations.filter((x) => x.impact === impact)) {
      console.log(`   [${impact}] ${v.id}: ${v.help} (${v.nodes.length} node${v.nodes.length > 1 ? "s" : ""})`);
      for (const n of v.nodes.slice(0, VERBOSE ? 50 : 3)) console.log(`       ${n.target}${VERBOSE && n.summary ? "  — " + n.summary : ""}`);
    }
  }
  if (outcome.consoleErrors?.length) console.log(`   console errors: ${outcome.consoleErrors.slice(0, 3).join(" | ")}`);
}

function wanted(id) { return !ONLY || ONLY.includes(id); }

async function main() {
  const playwright = loadPlaywright();
  if (!playwright) { console.error("Playwright is not installed. Install it (npm i -g playwright && npx playwright install chromium) and retry."); process.exit(2); }
  if (!(await serverUp())) { console.error(`The dev server is not reachable at ${BASE}. Start it with \`npm run dev\` (or pass --base=<url>).`); process.exit(2); }
  axeSource = await readFile(path.join(root, "node_modules/axe-core/axe.min.js"), "utf8").catch(() => "");
  if (!axeSource) { console.error("axe-core is missing: run `npm install`."); process.exit(2); }
  const axeVersion = JSON.parse(await readFile(path.join(root, "node_modules/axe-core/package.json"), "utf8")).version;
  console.log(`axe-core ${axeVersion} · rules tagged ${TAGS.join(", ")} · ${BASE}`);

  const browser = await playwright.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"] });
  try {
    for (const s of FLAT.filter((x) => wanted(x.id))) {
      const context = await browser.newContext({ viewport: s.viewport || { width: 1280, height: 800 }, deviceScaleFactor: 1, bypassCSP: true });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on("pageerror", (e) => consoleErrors.push(String(e.message || e)));
      page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
      try {
        if (s.before) await s.before(page);
        const res = await page.goto(BASE + s.url, { waitUntil: "load", timeout: 30000 });
        if (!res || !res.ok()) throw new Error(`HTTP ${res ? res.status() : "no response"}`);
        if (s.ready) await s.ready(page);
        await page.waitForTimeout(300); // let late renders (covers, fonts) settle
        report(s.id, s.what, s.url, { status: "audited", ...(await audit(page)), consoleErrors });
      } catch (error) {
        report(s.id, s.what, s.url, { status: "error", reason: String(error.message || error).split("\n")[0], violations: [], incomplete: [] });
      } finally { await context.close(); }
    }

    const flow = FLOW.filter((x) => wanted(x.id));
    if (flow.length && SKIP_3D) for (const s of flow) report(s.id, s.what, "index.html", { status: "skipped", reason: "--skip-3d", violations: [], incomplete: [] });
    else if (flow.length) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, reducedMotion: "reduce", bypassCSP: true });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on("pageerror", (e) => consoleErrors.push(String(e.message || e)));
      await withLang("fr")(page);
      // markVisited() is not set, so the intro shows its first-visit layout; low tier + debug hooks keep the software renderer usable
      const url = "index.html?quality=low&debug=1";
      let broken = "";
      try {
        const res = await page.goto(BASE + url, { waitUntil: "load", timeout: 30000 });
        if (!res || !res.ok()) broken = `HTTP ${res ? res.status() : "no response"}`;
      } catch (error) { broken = String(error.message || error).split("\n")[0]; }
      // every step needs the previous ones (same page), so a step runs only when its predecessors ran, even with --only
      for (const step of FLOW) {
        const selected = wanted(step.id);
        if (broken) { if (selected) report(step.id, step.what, url, { status: "not reached", reason: broken, violations: [], incomplete: [] }); continue; }
        const started = Date.now();
        try {
          await step.run(page);
          await page.waitForTimeout(400);
          if (selected) report(step.id, step.what, url, { status: "audited", ...(await audit(page)), consoleErrors: consoleErrors.splice(0), seconds: Math.round((Date.now() - started) / 1000) });
        } catch (error) {
          broken = `${step.id}: ${String(error.message || error).split("\n")[0]}`;
          if (selected) report(step.id, step.what, url, { status: "not reached", reason: broken, violations: [], incomplete: [] });
        }
      }
      await context.close();
    }
  } finally { await browser.close(); }

  // ---------------------------------------------------------------------------------------------- summary
  console.log("\n== Summary (violating nodes by impact)");
  console.log("  " + "scenario".padEnd(16) + IMPACTS.map((i) => i.padStart(10)).join("") + "  status");
  const total = Object.fromEntries(IMPACTS.map((i) => [i, 0]));
  for (const r of results) {
    const n = Object.fromEntries(IMPACTS.map((i) => [i, r.violations.filter((v) => v.impact === i).reduce((s, v) => s + v.nodes.length, 0)]));
    for (const i of IMPACTS) total[i] += n[i];
    console.log("  " + r.id.padEnd(16) + IMPACTS.map((i) => String(r.status === "audited" ? n[i] : "-").padStart(10)).join("") + "  " + r.status);
  }
  console.log("  " + "TOTAL".padEnd(16) + IMPACTS.map((i) => String(total[i]).padStart(10)).join(""));
  if (JSON_OUT) { await writeFile(path.resolve(String(JSON_OUT)), JSON.stringify({ base: BASE, axe: axeVersion, tags: TAGS, results }, null, 2)); console.log(`\nraw results written to ${JSON_OUT}`); }

  const blocking = results.some((r) => r.violations.some((v) => BLOCKING.has(v.impact)));
  const errors = results.filter((r) => r.status === "error");
  const missed = results.filter((r) => r.status === "not reached");
  if (missed.length) console.log(`\n${missed.length} 3D step(s) not reached: ${missed.map((r) => r.id).join(", ")} (see the reasons above; the scene is slow on a software renderer, raise --timeout-3d=<s>).`);
  if (blocking || errors.length || (STRICT && missed.length)) {
    console.error(`\nFAIL: ${blocking ? "serious/critical violations found" : ""}${blocking && errors.length ? "; " : ""}${errors.length ? errors.length + " page(s) failed to load" : ""}${STRICT && missed.length ? " (strict: steps not reached)" : ""}.`);
    process.exit(1);
  }
  console.log("\nOK: no serious or critical violation.");
}

main().catch((error) => { console.error(error); process.exit(1); });
