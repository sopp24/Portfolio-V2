// Frame-rate and render-budget probe for the 3D shop. Needs the dev server (`npm run dev`) and Playwright with Chromium
// (`npm i -D playwright && npx playwright install chromium` if they are not installed).
//
//   npm run perf                      headless: software rendering (SwiftShader), so the fps are NOT meaningful, only the budgets are
//   HEADED=1 npm run perf             a real window on this machine's GPU: real frame rates (keep the window visible, plug the laptop in)
//   TIERS=medium POSES=home npm run perf -- --json
//
// For each tier and view it reports: the GPU the browser uses, lights in the shader loop, draw calls and triangles of one full frame
// (shadow map included), the post passes, then the frame rate over SECONDS seconds of the real render loop (median fps, 95th percentile
// frame time, share of frames that met a 60 Hz refresh). The adaptive governor is frozen during the run (`capture=1`) so every tier is
// measured at its own full resolution; in normal use the governor lowers the resolution until 60 fps holds.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { console.error("Playwright is not installed: npm i -D playwright && npx playwright install chromium"); process.exit(2); }

const BASE = process.env.BASE || "http://localhost:8080/";
const HEADED = !!process.env.HEADED;
const SECONDS = Number(process.env.SECONDS || 8);
const TIERS = (process.env.TIERS || "high,medium,low").split(",");
const POSES = { home: [0, -2, 55], bins: [40, -4, 55], counter: [-19.8, -1.2, 30], rack: [-75, 12, 50] };
const poseNames = (process.env.POSES || "home,bins,counter").split(",").filter((n) => POSES[n]);
const json = process.argv.includes("--json");
const [w, h] = (process.env.SIZE || "1920x1080").split("x").map(Number);

const args = HEADED ? ["--ignore-gpu-blocklist", "--enable-gpu-rasterization"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"];
const browser = await chromium.launch({ headless: !HEADED, args });
const report = [];
try {
  for (const tier of TIERS) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${BASE}tests/visual/harness.html?quality=${tier}&capture=1`);
    await page.waitForFunction(() => window.__ready, null, { timeout: 300000 });
    await page.evaluate(() => window.__world.openStore({ instant: true }));
    await page.waitForFunction(() => window.__world._debug.state.active, null, { timeout: 300000 });
    await page.waitForTimeout(2000);
    for (const name of poseNames) {
      const [yaw, pitch, fov] = POSES[name];
      const row = await page.evaluate(async ([y, p, f, seconds]) => {
        const W = window.__world, d = W._debug, r = d.renderer, gl = r.getContext();
        d.look.setPose(y * Math.PI / 180, p * Math.PI / 180, f);
        await new Promise((res) => setTimeout(res, 1500));
        const dbg = gl.getExtension("WEBGL_debug_renderer_info");
        const gpu = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
        let lights = 0;
        d.scene.traverse((o) => { if (o.isLight && !o.isAmbientLight) { let v = o.visible; for (let q = o.parent; q; q = q.parent) if (!q.visible) v = false; if (v) lights++; } });
        // one full frame with the shadow map
        r.shadowMap.needsUpdate = true; r.info.reset();
        d.postfx().render(1 / 60, d.state.elapsed);
        const calls = r.info.render.calls, triangles = r.info.render.triangles;
        const passes = (d.postfx().composer?.passes || []).filter((x) => x.enabled).length;
        // the real loop
        const deltas = [];
        await new Promise((res) => { let last = performance.now(); const end = last + seconds * 1000; const tick = (now) => { deltas.push(now - last); last = now; if (now < end) requestAnimationFrame(tick); else res(); }; requestAnimationFrame(tick); });
        deltas.shift();
        const sorted = [...deltas].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)], p95 = sorted[Math.floor(sorted.length * .95)];
        const onTime = deltas.filter((x) => x <= 1000 / 60 + 2).length / deltas.length;
        return { gpu, lights, calls, triangles, passes, ratio: r.getPixelRatio(), buffer: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`, fps: +(1000 / median).toFixed(1), p95ms: +p95.toFixed(1), onTime60: +(onTime * 100).toFixed(1) };
      }, [yaw, pitch, fov, SECONDS]);
      report.push({ tier, view: name, ...row, errors: errors.length });
      if (!json) console.log(`${tier.padEnd(6)} ${name.padEnd(8)} ${row.buffer.padEnd(10)} lights ${String(row.lights).padStart(2)}  draws ${String(row.calls).padStart(4)}  tris ${String(row.triangles).padStart(8)}  passes ${row.passes}  | ${String(row.fps).padStart(5)} fps median, p95 ${row.p95ms} ms, ${row.onTime60}% of frames at 60 Hz`);
    }
    if (!json && errors.length) console.log("  page errors:", errors.join(" | "));
    await page.close();
  }
} finally {
  await browser.close();
}
if (json) console.log(JSON.stringify(report, null, 1));
else {
  console.log(`GPU: ${report[0]?.gpu || "?"}${HEADED ? "" : "  (software rendering: frame rates are not meaningful; run with HEADED=1 on real hardware)"}`);
}
