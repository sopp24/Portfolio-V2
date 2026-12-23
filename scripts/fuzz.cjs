// Phase 22: seeded monkey test of the shop's interactions (docs/ACCESSIBILITY_PERFORMANCE.md §1.10). Random but plausible input
// sequences (mouse, keys, touch, panels, chat, menu, language, sound, 2D, walk/fixed, resize) with invariants checked after every step,
// and "settled" invariants after quiet pauses and after every close of a panel that had the focus.
// Phase 23 (v2): walking on desktop (the pointer lock taken with a click and released with Esc, mouse look while locked, movement keys
// held across other actions: the menu, the chat, a record), the 2D collection (filter, open a sleeve / an app, close, switch language,
// back to the shop) and the text version's links followed and back; and the walk invariants (no pointer lock left with a panel open,
// the crosshair as the walk state says, a finite camera, the visitor inside the room and outside every collider).
// usage: (a server on PORT, default 8080: npm run dev)  NODE_PATH=$(npm root -g) node scripts/fuzz.cjs <seed> [desktop|phone] [fr|en]
//        [low|medium] [seconds=60]   (FUZZ_RAPID=1: bursts; FUZZ_NAV=walk|fixed: the desktop's starting way of getting around, else
//        from the seed; FUZZ_OUT=dir: where the step log goes, default the system temp dir). `npm run fuzz`: one short run.
// Reproducible: the same seed gives the same action sequence (timing of the software renderer aside). Every action is logged with its
// step. Exit code 1 when an invariant failed. Needs Playwright (as npm run a11y) and runs Chromium with SwiftShader.
// Playwright is not a dependency of the project (as for npm run a11y): the project's own, else the global one
function loadPlaywright() {
  for (const name of ["playwright", "playwright-core"]) { try { return require(name); } catch { /* next */ } }
  try { const root = require("child_process").execSync("npm root -g", { encoding: "utf8" }).trim(); return require(require("path").join(root, "playwright")); } catch { return null; }
}
const playwright = loadPlaywright();
if (!playwright) { console.error("Playwright is not installed. Install it (npm i -g playwright && npx playwright install chromium) and retry."); process.exit(2); }
const { chromium } = playwright;
const fs = require("fs");
const path = require("path");
const [seedArg = "1", device = "desktop", lang = "fr", quality = "low", secsArg = "60"] = process.argv.slice(2);
const RAPID = process.env.FUZZ_RAPID === "1";   // bursts: shorter gaps between steps, fewer quiet pauses
const seed = Number(seedArg) >>> 0, phone = device === "phone", SECONDS = Number(secsArg);
const OUT = process.env.FUZZ_OUT || path.join(require("os").tmpdir(), "sidea-fuzz"); fs.mkdirSync(OUT, { recursive: true });
const PORT = process.env.PORT || 8080;
const tag = `s${seed}-${device}-${lang}-${quality}${process.env.FUZZ_RAPID === "1" ? "-rapid" : ""}`;

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// the sequence of actions comes from the seed alone; each step's own draws (where to click, how long to wait) come from a per-step
// generator, so an action that finds nothing to do does not shift the rest of the run
const master = mulberry32(seed);
let rng = master;
const pick = (a) => a[Math.floor(rng() * a.length)];
const int = (a, b) => a + Math.floor(rng() * (b - a + 1));

(async () => {
  const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--autoplay-policy=no-user-gesture-required"] });
  const ctx = await b.newContext({ ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 720 } }), locale: lang === "en" ? "en-GB" : "fr-FR" });
  await ctx.route(/https?:\/\/[^/]*(youtube|ytimg|googlevideo)[^/]*\//, (route) => route.abort("blockedbyclient"));
  const seededNav = rng() < 0.5 ? "fixed" : "walk";
  const startNav = phone ? null : (process.env.FUZZ_NAV || seededNav);
  // a press on the page itself (text, a background: nothing focusable under it) puts the focus on <body>, the browser's own way (and the
  // next Tab goes on from there): counted, so that a close followed by such a press is not taken for a lost focus
  await ctx.addInitScript(() => { window.__fuzzPlain = 0; document.addEventListener("pointerdown", (e) => { if (!(e.target instanceof Element) || !e.target.closest("button, a[href], input, select, textarea, summary, [tabindex], dialog, canvas")) window.__fuzzPlain++; }, true); });
  await ctx.addInitScript(([l, n]) => { try { if (sessionStorage.getItem("fuzz.init")) return; sessionStorage.setItem("fuzz.init", "1"); localStorage.setItem("store.lang", l); localStorage.setItem("store.hints", JSON.stringify({ done: [], skipped: true })); if (n) localStorage.setItem("store.nav", n); } catch {} }, [lang, startNav]);
  const p = await ctx.newPage();
  const errors = [], failures = [], log = [];
  let navigations = 0;
  p.on("framenavigated", (f) => { if (f === p.mainFrame()) { navigations++; if (step) console.log("NAVIGATED " + f.url()); } });
  p.on("pageerror", (e) => errors.push("PAGEERR " + (e.stack || e.message).slice(0, 400)));
  p.on("console", (m) => { if (m.type() === "error" && !/GPU stall|willRead|Failed to load resource|ERR_BLOCKED|youtube/i.test(m.text())) errors.push("console: " + m.text().slice(0, 300)); });
  let step = 0, lastAction = "";
  const fail = (what, detail) => { const f = `step ${step} after [${lastAction}]: ${what} ${detail ? JSON.stringify(detail) : ""}`; if (!failures.some((x) => x.endsWith(what + " " + (detail ? JSON.stringify(detail) : "")))) failures.push(f); console.log("INVARIANT " + f); };

  const URL = `http://localhost:${PORT}/index.html?quality=${quality}&debug=1&lang=${lang}`;
  if (!(await fetch(`http://localhost:${PORT}/`, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok, () => false))) { console.error(`No server on port ${PORT}: start npm run dev first.`); await b.close(); process.exit(2); }
  // coming back from the text version (its links are plain index.html / index.html?mode=2d) or the 2D page's "enter the 3D shop" (an
  // empty query): the same page with the fuzzer's query, so its debug hooks are there
  await ctx.route((u) => u.pathname === "/index.html" && !u.searchParams.has("debug"), (route) => {
    const u = new globalThis.URL(route.request().url());
    for (const [k, v] of new globalThis.URL(URL).searchParams) if (!u.searchParams.has(k)) u.searchParams.set(k, v);
    return route.fulfill({ status: 302, headers: { location: u.href } });
  });
  await p.goto(URL);
  await p.waitForSelector("#intro:not([hidden]) #enter-silent", { timeout: 240000 });
  const enter = async () => {
    await p.evaluate(() => document.getElementById(Math.random() < 2 ? "enter-silent" : "enter-sound").click());
    await p.waitForFunction(() => window.__store?.world?._debug?.state?.active, null, { timeout: 240000 });
  };
  await enter();
  await p.waitForTimeout(1500);

  // ---- the state the invariants read ----
  const snap = () => p.evaluate(() => {
    const w = window.__store.world, d = w._debug, $ = (s) => document.querySelector(s);
    const vis = (el) => !!el && !el.hidden && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden";
    const held = w.getHeld();
    const keeperRoot = d.ctx.pickRoots.find((r) => r.userData.pick?.kind === "shopkeeper");
    const k = keeperRoot?.userData.keeper;
    const ae = document.activeElement;
    return {
      inStore: !$("#intro") || $("#intro").hidden, active: d.state.active, open: d.state.open, held, nav: w.getNavigation(),
      dock: vis($("#record-dock")), dockTitle: $("#dock-title")?.textContent || "", liner: vis($("#liner-panel")), chat: vis($("#assistant")),
      plain: window.__fuzzPlain || 0, menu: vis($("#site-header")), dialog: !!$("#info-dialog")?.open, twoD: vis($("#mode-2d")), keynav: vis($("#keynav")), keynavAway: $("#keynav")?.classList.contains("is-away"),
      menuButton: vis($("#menu-button")), intro: vis($("#intro")),
      inert: [...document.querySelectorAll("[inert]")].map((e) => e.id || e.className || e.tagName),
      ariaHiddenExp: $("#experience")?.getAttribute("aria-hidden"),
      focus: ae ? (ae === document.body ? "BODY" : ae.id || ae.tagName + "." + (ae.className || "")) : "NONE",
      focusIn: ae && ae.closest ? (ae.closest("#assistant") ? "assistant" : ae.closest("#site-header") ? "menu" : ae.closest("#record-dock") ? "dock" : ae.closest("#liner-panel") ? "liner" : ae.closest("#info-dialog") ? "dialog" : ae.closest("#mode-2d") ? "2d" : ae.closest("#keynav") ? "keynav" : "") : "",
      gliding: d.look.isGliding?.() || false, fov: d.camera.fov, talking: d.state.talking, greeting: d.state.greeting,
      keeperTalking: k ? k.talking : 0, keeperAttend: k ? k.attend || 0 : 0, keeperGreeting: k ? k.greeting || 0 : 0, frame: d.renderer.info.render.frame, hiddenDoc: document.hidden,
      pointerLock: !!document.pointerLockElement, walk: w.getWalkState?.() || null, heldVisible: held ? true : false,
      crosshair: vis($("#crosshair")), hud: vis($("#menu-button")) && !vis($("#intro")),
      cameraOk: [d.camera.position.x, d.camera.position.y, d.camera.position.z, d.camera.quaternion.x, d.camera.quaternion.y, d.camera.quaternion.z, d.camera.quaternion.w, d.camera.fov].every(Number.isFinite),
      boxes: w.getNavigation() === "walk" ? d.walk.getColliders() : null
    };
  });
  const room = await p.evaluate(async () => { const L = await import("/src/scene/layout.js"); const W = await import("/src/controls/walk-core.js"); return { x0: L.ROOM.x0, x1: L.ROOM.x1, z0: L.ROOM.zBack, z1: L.ROOM.zFront, r: W.WALK.radius }; });

  // a pick root of a kind on screen (fixed or walk camera), as page coordinates
  const target = (kind, r) => p.evaluate(([kind, r]) => {
    const d = window.__store.world._debug, cam = d.camera;
    const roots = d.ctx.pickRoots.filter((x) => x.userData.pick?.kind === kind && x.visible !== false);
    if (!roots.length) return null;
    const root = roots[Math.floor(r * roots.length)];
    const v = root.getWorldPosition(new cam.position.constructor());
    v.y += kind === "shopkeeper" ? 1.1 : kind === "customer" ? 1.0 : 0.08;
    v.project(cam);
    if (v.z > 1 || Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95) return null;
    const c = d.renderer.domElement.getBoundingClientRect();
    return { x: c.left + (v.x + 1) / 2 * c.width, y: c.top + (1 - v.y) / 2 * c.height, id: root.userData.pick.id };
  }, [kind, r]);
  const tapAt = async (x, y) => { if (phone) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); };
  const clickIfVisible = async (sel) => { const el = await p.$(sel); if (!el || !(await el.isVisible())) return false; const box = await el.boundingBox(); if (!box) return false; await tapAt(box.x + box.width / 2, box.y + box.height / 2); return true; };
  const domClick = (sel) => p.evaluate((s) => { const el = document.querySelector(s); if (el) el.click(); return !!el; }, sel);
  // the menu's items are only reachable through the open menu (as a visitor would): open it first, then press the item
  const viaMenu = async (sel) => {
    if (!(await p.isVisible("#site-header"))) { if (!(await clickIfVisible("#menu-button"))) return false; await p.waitForTimeout(int(0, 1) ? 60 : 400); }
    return clickIfVisible(sel);
  };

  // ---- the actions (weights) ----
  const KINDS = ["project", "project", "project", "music", "app", "shopkeeper", "story", "about", "cv", "contact", "poster", "turntable", "secret", "customer"];
  const KEYS = phone ? ["Escape", "Enter", "Tab"] : ["e", "E", "Escape", "Enter", " ", "Tab", "Shift+Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "f", "o", "d", "r", "Home", "End", "w", "s"];
  const SIZES = phone ? [[390, 844], [844, 390], [360, 740], [414, 896]] : [[1280, 720], [1024, 768], [1440, 900], [800, 600], [1280, 720]];
  const actions = [
    [14, "clickObject", async () => { const kind = pick(KINDS); const t = await target(kind, rng()); if (!t) return `clickObject ${kind}: off screen`; await tapAt(t.x, t.y); if (rng() < 0.3) { await p.waitForTimeout(int(30, 250)); await tapAt(t.x, t.y); } return `clickObject ${kind}:${t.id}`; }],
    [5, "clickRandom", async () => { const vp = p.viewportSize(); const x = int(20, vp.width - 20), y = int(60, vp.height - 60); await tapAt(x, y); return `clickRandom ${x},${y}`; }],
    [12, "key", async () => { const k = pick(KEYS); await p.keyboard.press(k); return `key ${k}`; }],
    [8, "dockButton", async () => { const ids = ["#dock-flip", "#dock-open", "#dock-details", "#dock-return", "#dock-app-return", "#liner-close", "#liner-actions button"]; const s = pick(ids); const ok = await clickIfVisible(s); return `dockButton ${s}${ok ? "" : " (not shown)"}`; }],
    [4, "chatOpen", async () => { if (rng() < 0.5) { const ok = await viaMenu("#site-header [data-go=shopkeeper]"); return "chatOpen (menu)" + (ok ? "" : " (none)"); } const t = await target("shopkeeper", 0); if (t) await tapAt(t.x, t.y); return "chatOpen (click)"; }],
    [4, "chatClose", async () => { if (rng() < 0.5) { const ok = await clickIfVisible("#assistant-close"); return "chatClose button" + (ok ? "" : " (not shown)"); } await p.keyboard.press("Escape"); return "chatClose Esc"; }],
    [3, "chatAsk", async () => { if (!(await p.isVisible("#assistant-input"))) return "chatAsk (no chat)"; if (rng() < 0.5 && await clickIfVisible("#assistant-chips button")) return "chatAsk chip"; await p.fill("#assistant-input", pick(["Parle-moi de SWIM SYNC", "What does he do?", "CV ?", "Contact", "qui es-tu"])); await p.keyboard.press("Enter"); return "chatAsk typed"; }],
    [5, "menu", async () => { if (rng() < 0.6) { const ok = await clickIfVisible("#menu-button") || await clickIfVisible("#menu-close"); return "menu toggle" + (ok ? "" : " (none)"); } await p.keyboard.press("Escape"); return "menu Esc"; }],
    [4, "menuGo", async () => { const g = pick(["about", "cv", "contact", "directory", "shopkeeper"]); const ok = await viaMenu(`#site-header [data-go=${g}]`); return `menuGo ${g}` + (ok ? "" : " (none)"); }],
    [4, "lang", async () => { const l = pick(["fr", "en"]); const ok = await viaMenu(`#site-header [data-lang=${l}]`); return `lang ${l}` + (ok ? "" : " (none)"); }],
    [3, "sound", async () => { const s = pick(["#opt-music", "#opt-sfx", "#opt-ambience", "#opt-mute", "#opt-sound-off", "#opt-hints"]); const ok = await viaMenu(`label:has(${s}) .switch-ui, ${s}:not([type=checkbox])`); return `sound ${s}` + (ok ? "" : " (none)"); }],
    [2, "twoD", async () => { if (await p.isVisible("#mode-2d")) { if (rng() < 0.5) await clickIfVisible("#dir-primary"); else await p.keyboard.press("Escape"); return "twoD back"; } const ok = await viaMenu("#site-header [data-go=directory]"); return "twoD open" + (ok ? "" : " (none)"); }],
    [2, "twoDsheet", async () => { if (!(await p.isVisible("#mode-2d"))) return "twoDsheet (no 2D)"; const ok = await clickIfVisible(".sleeve"); return "twoDsheet" + (ok ? "" : " (none)"); }],
    [phone ? 0 : 2, "nav", async () => { const n = pick(["walk", "fixed"]); const ok = await viaMenu(`#site-header [data-nav=${n}]`); return `nav ${n}` + (ok ? "" : " (none)"); }],
    [3, "resize", async () => { const [w, h] = pick(SIZES); await p.setViewportSize({ width: w, height: h }); return `resize ${w}x${h}`; }],
    [phone ? 0 : 4, "keynav", async () => { await p.focus("#keynav-start").catch(() => {}); if (!(await p.evaluate(() => document.activeElement?.id === "keynav-start"))) return "keynav (not offered)"; await p.keyboard.press("Enter"); const n = int(0, 4); for (let i = 0; i < n; i++) await p.keyboard.press(pick(["ArrowRight", "ArrowRight", "ArrowDown", "ArrowLeft"])); if (rng() < 0.6) await p.keyboard.press("Enter"); return `keynav ${n} moves`; }],
    [phone ? 0 : 3, "drag", async () => { const vp = p.viewportSize(); const x = int(200, vp.width - 200), y = int(200, vp.height - 200); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + int(-160, 160), y + int(-60, 60), { steps: 4 }); await p.mouse.up(); return `drag ${x},${y}`; }],
    [phone ? 0 : 2, "wheel", async () => { await p.mouse.wheel(0, pick([-240, -120, 120, 240])); return "wheel"; }],
    [phone ? 3 : 0, "mobileButton", async () => { const s = pick(["#mc-recenter", "#mc-zoom-in", "#mc-zoom-out"]); const ok = await clickIfVisible(s); return `mobile ${s}${ok ? "" : " (none)"}`; }],
    // (the way out is a camera move counted in frame time: at a software renderer's few fps on medium it outlasts the settle pause; wait
    // for the intro, up to a minute, then enter again)
    [1, "leave", async () => { if (!(await viaMenu("#opt-leave"))) return "leave (none)"; await p.waitForTimeout(int(200, 2500)); const intro = await p.waitForSelector("#intro:not([hidden]) #enter-silent", { state: "visible", timeout: 60000 }).then(() => true, () => false); if (intro) await enter(); return `leave and back (${intro ? "intro shown" : "no intro"})`; }],
    [6, "wait", async () => { const ms = int(40, 1400); await p.waitForTimeout(ms); return `wait ${ms}`; }],
    // ---- v2: walking (desktop) ----
    [phone ? 0 : 6, "walkMove", async () => {
      const keys = pick([["w"], ["s"], ["a"], ["d"], ["w", "a"], ["w", "d"], ["ArrowUp"], ["ArrowLeft"], ["z"], ["q"], ["w", "Shift"]]);
      for (const k of keys) await p.keyboard.down(k);
      const ms = int(150, 1600); let mid = "";
      // something else while the keys are held: the menu, the chat, a record (the keys must not stay "held" after)
      if (rng() < 0.35) { const r = rng(); await p.waitForTimeout(int(50, 400)); if (r < 0.3) { await p.keyboard.press("Escape"); mid = " + Esc"; } else if (r < 0.55) { mid = (await viaMenu("#site-header [data-go=shopkeeper]")) ? " + chat" : ""; } else if (r < 0.8) { const t = await target("project", rng()); if (t) { await tapAt(t.x, t.y); mid = " + record"; } } else { mid = (await clickIfVisible("#menu-button")) ? " + menu" : ""; } }
      await p.waitForTimeout(ms);
      for (const k of keys.reverse()) await p.keyboard.up(k);
      return `walkMove ${keys.join("+")} ${ms} ms${mid}`;
    }],
    [phone ? 0 : 4, "walkLock", async () => { const vp = p.viewportSize(); const x = int(vp.width * .3, vp.width * .7), y = int(vp.height * .3, vp.height * .7); await p.mouse.click(x, y); return `walkLock click ${x},${y}`; }],
    [phone ? 0 : 4, "walkLook", async () => {
      // mouse look under the pointer lock: synthetic movementX / Y (a locked pointer has no position to move to)
      const n = int(2, 8), dx = int(-60, 60), dy = int(-25, 25);
      await p.evaluate(([n, dx, dy]) => { for (let i = 0; i < n; i++) document.dispatchEvent(new MouseEvent("mousemove", { movementX: dx, movementY: dy, bubbles: true })); }, [n, dx, dy]);
      return `walkLook ${n}×(${dx},${dy})`;
    }],
    [phone ? 0 : 2, "walkE", async () => { await p.keyboard.press(pick(["e", "E", "Enter"])); return "walkE"; }],
    // ---- v2: the 2D collection ----
    // (selectOption sets the value even under a modal sheet, which a visitor cannot: with a sheet open, nothing)
    [3, "twoDfilter", async () => { if (!(await p.isVisible("#dir-filter"))) return "twoDfilter (no 2D)"; if (await p.evaluate(() => !!document.querySelector("#info-dialog")?.open)) return "twoDfilter (a sheet is open)"; const opts = await p.$$eval("#dir-filter option", (o) => o.map((x) => x.value)); const v = pick(opts); await p.selectOption("#dir-filter", v); return `twoDfilter "${v}"`; }],
    [3, "twoDitem", async () => {
      if (!(await p.isVisible("#mode-2d"))) return "twoDitem (no 2D)";
      const els = await p.$$("#mode-2d .sleeve, #mode-2d .d2-section button");
      const vis = []; for (const e of els) if (await e.isVisible()) vis.push(e);
      if (!vis.length) return "twoDitem (none)";
      const el = pick(vis); await el.scrollIntoViewIfNeeded().catch(() => {}); const bx = await el.boundingBox(); if (!bx) return "twoDitem (gone)";
      const what = await el.evaluate((e) => e.dataset.focusKey || e.textContent.trim().slice(0, 24)).catch(() => "?");
      await tapAt(bx.x + bx.width / 2, bx.y + Math.min(bx.height / 2, 40)); await p.waitForTimeout(int(100, 900));
      const r = rng(); let close = "";
      if (r < 0.4) { await p.keyboard.press("Escape"); close = " Esc"; } else if (r < 0.7) { close = (await clickIfVisible("#info-close")) ? " close" : ""; }
      return `twoDitem ${what}${close}`;
    }],
    [2, "twoDlang", async () => { const l = pick(["fr", "en"]); const ok = await clickIfVisible(`#dir-lang-${l}`); return `twoDlang ${l}` + (ok ? "" : " (no 2D)"); }],
    // ---- v2: the text version, and back with its own links ----
    [1, "textVersion", async () => {
      const ok = (await p.isVisible("#mode-2d")) ? await clickIfVisible("#dir-text") : await viaMenu('#site-header a[data-text-version]');
      if (!ok) return "textVersion (none)";
      await p.waitForURL(/text[e]?\.html/, { timeout: 30000 }).catch(() => {});
      await p.waitForTimeout(int(300, 2000));
      const to = pick(['a[href="index.html"]', 'a[href="index.html?mode=2d"]']);
      const link = await p.$(to); if (!link) return "textVersion (no link back)";
      await link.click();
      await p.waitForURL(/index\.html\?/, { timeout: 60000 }).catch(() => {});
      if (/mode=2d/.test(p.url())) {
        // the 2D page alone: a look, then its "enter the 3D shop" (an empty query, routed back to the fuzzer's)
        await p.waitForSelector("#mode-2d:not([hidden])", { timeout: 60000 }).catch(() => {});
        if (rng() < 0.5) await clickIfVisible(`#dir-lang-${pick(["fr", "en"])}`);
        await p.waitForTimeout(int(200, 1200));
        await clickIfVisible("#dir-primary");
        await p.waitForURL((u) => !/mode=2d/.test(u.href), { timeout: 60000 }).catch(() => {});
      }
      await p.waitForSelector("#intro:not([hidden]) #enter-silent", { timeout: 240000 }); await enter(); await p.waitForTimeout(1500);
      return `textVersion and back by ${to.includes("2d") ? "the 2D collection" : "the 3D link"}`;
    }]
  ];
  const totalW = actions.reduce((s, a) => s + a[0], 0);
  const choose = () => { let r = rng() * totalW; for (const a of actions) { r -= a[0]; if (r <= 0) return a; } return actions[actions.length - 1]; };

  // ---- invariants ----
  let lastErrors = 0;
  const strict = async () => {
    const s = await snap();
    if (errors.length > lastErrors) { for (const e of errors.slice(lastErrors)) fail("console error", e); lastErrors = errors.length; }
    // the dock's title is the record in hand (the dock shows nothing else)
    if (s.dock && s.held && !s.dockTitle) fail("dock shown without a title", { held: s.held });
    if (!s.cameraOk) fail("camera with a NaN / infinite value", {});
    if (s.walk && ![s.walk.x, s.walk.z, s.walk.yaw, s.walk.pitch].every(Number.isFinite)) fail("walk state not finite", s.walk);
    // the visitor inside the room and out of every (static) collider, give or take the push-out's own slack
    if (s.nav === "walk" && s.walk && s.boxes) {
      const R = room.r - 0.03, { x, z } = s.walk;
      if (x < room.x0 + R - 0.02 || x > room.x1 - R + 0.02 || z < room.z0 + R - 0.02 || z > room.z1 - R + 0.02) fail("visitor outside the room", { x, z });
      const inBox = s.boxes.find((b) => { const cx = Math.min(Math.max(x, b.x0), b.x1), cz = Math.min(Math.max(z, b.z0), b.z1); return (x - cx) ** 2 + (z - cz) ** 2 < R * R; });
      if (inBox) fail("visitor inside a collider", { x: +x.toFixed(3), z: +z.toFixed(3), box: inBox });
    }
    return s;
  };
  const settled = async (why) => {
    // quiet: no input for a while (the framings hold 4.5 s, a region shown by the shopkeeper 6 s; records fly back in ~1 s)
    await p.waitForTimeout(5200);
    let s = await snap();
    // (a framing's hold is counted in frame time, and the frame step is clamped: at a software renderer's few fps it lasts far longer
    // than its seconds; wait for it, up to 25 s, before calling it stuck)
    for (let i = 0; s.gliding && s.nav === "fixed" && i < 25; i++) { await p.waitForTimeout(1000); s = await snap(); }
    const nothingOpen = !s.held && !s.chat && !s.menu && !s.dialog && !s.twoD && !s.liner && !(s.keynav && !s.keynavAway) && !s.intro;
    if (s.intro) return s;    // left the shop: nothing to check inside
    // (on a phone the notes, a bottom sheet, take the dock's place: their back bar puts the record back)
    if ((s.dock || s.liner) !== !!s.held || (s.dock && !s.held)) fail("dock / notes and held disagree", { dock: s.dock, liner: s.liner, held: s.held });
    if (s.liner && !s.held) fail("liner notes open without a record in hand", {});
    if (s.held && s.held.state === "returning") fail("a record stuck returning", s.held);
    if (!s.twoD && s.inert.length) fail("inert left on", { inert: s.inert });
    if (s.ariaHiddenExp === "true" && !s.twoD) fail("#experience aria-hidden with no 2D view", {});
    if (!s.menuButton && !s.twoD) fail("menu button hidden in the shop", {});
    if (s.keynav && s.keynavAway && !s.held && !s.chat && !s.dialog && !s.liner) fail("keyboard card left away (invisible) with nothing open", { focus: s.focus });
    if (nothingOpen && s.nav === "fixed" && s.gliding) fail("camera left in a framing with nothing open", { fov: s.fov });
    if (nothingOpen && s.fov < 20) fail("camera left zoomed (hero framing) with nothing open", { fov: s.fov });
    // (the 2D view pauses the scene: his eased values wait there and settle once it closes)
    if (!s.chat && !s.twoD && (s.talking || s.keeperTalking > 0.5)) fail("shopkeeper talking with no chat", { talking: s.talking, rig: s.keeperTalking });
    // (what he shows: world.js's own flag can stay on, people.js greetGate caps it, phase 22)
    if (!s.chat && !s.twoD && s.keeperGreeting > 0.5) fail("shopkeeper stuck greeting", { flag: s.greeting, rig: s.keeperGreeting });
    // attending = the visitor close by or the view zoomed on him; in the fixed view with nothing open, the view is back home (far)
    if (nothingOpen && s.nav === "fixed" && !s.twoD && s.keeperAttend > 0) fail("shopkeeper stuck attending with no chat open", { fov: s.fov });
    // walking: a panel open releases the pointer lock; the crosshair shows exactly when the walk state says it aims
    const panelOpen = !!(s.held || s.chat || s.menu || s.dialog || s.twoD || s.liner);
    if (panelOpen && s.pointerLock) fail("pointer lock kept with a panel open", { held: !!s.held, chat: s.chat, menu: s.menu, dialog: s.dialog, liner: s.liner });
    if (s.nav === "walk" && s.walk && s.hud) {
      const want = !s.walk.blocked && s.walk.aim === "center";
      if (s.crosshair !== want) fail("crosshair disagrees with the walk state", { crosshair: s.crosshair, aim: s.walk.aim, blocked: s.walk.blocked, locked: s.walk.locked });
    }
    if (s.nav !== "walk" && s.crosshair) fail("crosshair shown in the fixed view", {});
    if (!s.twoD && !s.hiddenDoc) { const f0 = s.frame; await p.waitForTimeout(900); const f1 = (await snap()).frame; if (!(f1 > f0)) fail("frame loop stopped", { f0, f1 }); }
    return s;
  };

  const t0 = Date.now();
  let quietEvery = int(6, 12), sinceQuiet = 0;
  while ((Date.now() - t0) / 1000 < SECONDS) {
    step++;
    // a link followed elsewhere (a sheet's page): a visitor's own choice, not a bug; come back and enter again
    if (!/\/index\.html\?/.test(p.url()) || /mode=2d/.test(p.url())) {
      console.log(`LEFT to ${p.url()} (step ${step}), coming back`); log.push(`${step} LEFT to ${p.url()}`);
      await p.goto(URL); await p.waitForSelector("#intro:not([hidden]) #enter-silent", { timeout: 240000 }); await enter(); await p.waitForTimeout(1500);
    }
    // back at the intro (a way out that came late): enter again
    if (await p.isVisible("#intro:not([hidden]) #enter-silent").catch(() => false)) { log.push(`${step} at the intro: entering again`); await enter(); await p.waitForTimeout(1500); }
    const before = await snap().catch(() => null), navBefore = navigations;
    rng = master; const [, name, fn] = choose(); rng = mulberry32((master() * 4294967296) >>> 0);
    try { lastAction = await fn(); } catch (e) { lastAction = `${name} threw ${String(e.message).split("\n")[0].slice(0, 120)}`; }
    log.push(`${step} ${lastAction}`); console.log(`${step} ${lastAction}`);
    await p.waitForTimeout(RAPID ? int(0, 40) : int(20, 160));
    // (a link followed by the step, e.g. a random click on the text version's: the page is gone, nothing to read; the loop comes back)
    const s = await strict().catch((e) => { if (navigations === navBefore && /\/index\.html\?/.test(p.url())) fail("snapshot failed", String(e.message).slice(0, 200)); return null; });
    // a close: the focus was in a panel before; after things settle it must not be on <body>
    const PANEL_OF = { assistant: "chat", menu: "menu", dock: "dock", liner: "liner", dialog: "dialog", "2d": "twoD", keynav: "keynav" };
    // (not when the step left the page and came back: a fresh page starts with the focus on <body>)
    // (nor when it went out to the intro and in again: entering the shop starts afresh, the focus on <body> as on a new page)
    const closing = before && before.focusIn && s && !s[PANEL_OF[before.focusIn]] && navigations === navBefore && !/^leave and back/.test(lastAction) && s.plain === before.plain;
    sinceQuiet++;
    if (closing || sinceQuiet >= quietEvery) {
      const st = await settled(closing ? "close" : "quiet");
      if (closing && st && !st.intro && st.focus === "BODY" && !st.pointerLock) fail(`focus lost to <body> after closing the ${before.focusIn}`, { action: lastAction, nav: st.nav });
      sinceQuiet = 0; quietEvery = RAPID ? int(12, 24) : int(6, 12);
    }
  }
  await settled("end");
  const s = await snap();
  fs.writeFileSync(path.join(OUT, tag + ".log"), log.join("\n") + "\n\nFAILURES\n" + failures.join("\n") + "\n\nERRORS\n" + errors.join("\n"));
  console.log(`=== fuzz v2 ${tag}${phone ? "" : " (start: " + startNav + ")"}: ${step} steps in ${Math.round((Date.now() - t0) / 1000)} s, ${failures.length} invariant failures, ${errors.length} errors; final ${JSON.stringify({ held: s.held, nav: s.nav, focus: s.focus })}`);
  await b.close();
  if (failures.length) process.exitCode = 1;
})().catch((e) => { console.error("FUZZ CRASH", e); process.exit(2); });
