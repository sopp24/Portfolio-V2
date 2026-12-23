// See-through check for the baked shop (phase 22): from a grid of standing spots over the whole walkable floor, 8 headings x 3 pitches,
// render the view with each mesh's own face culling and a shader that compares the visible surface's distance with the eye ray's exit
// from the room box. A pixel whose surface lies beyond a wall, the floor or the ceiling (and not through the door, a window or the back
// window), or with nothing at all behind it, is a hole in the set: a seam crack, an open edge, the void behind the walls. Needs the dev
// server (`npm run dev`) and Playwright with Chromium, like perf.mjs. Software rendering is fine: nothing here is timed.
//
//   npm run seams                    low tier, a spot every 1.5 m (~6 min with SwiftShader)
//   TIER=high STEP=1 npm run seams   another tier (same shell, more props), a denser grid
//
// Exits 1 when a view shows more than MAX holed pixels (default 100, at 1280 x 720): the 1 mm slits along the openings' reveals of the
// phase-21 bake showed 700 to 1400 in the views along the back wall; what is left are isolated T-junction pixels and one-pixel rows
// along the beams at grazing angles (worst ~60 a view, phase 22).
// Left out: the cast, paper cards, particles, lines, instanced records (they reshape or scatter their vertices in their own shaders and
// are not the shell), see-through layers that write no depth (beams, haze).
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { console.error("Playwright is not installed: npm i -D playwright && npx playwright install chromium"); process.exit(2); }

const BASE = process.env.BASE || "http://localhost:8080/";
const TIER = process.env.TIER || "low";
const STEP = Number(process.env.STEP || 1.5);
const MAX = Number(process.env.MAX || 100);
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"] });
let failed = 0, views = 0, worst = { holes: 0 };
try {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}tests/visual/harness.html?quality=${TIER}&capture=1`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 300000 });
  if (await page.evaluate(() => window.__ready === "error")) throw new Error("the world failed to load: " + (await page.evaluate(() => (window.__logs || []).join(" | "))));
  await page.evaluate(() => window.__world.openStore({ instant: true }));
  await page.waitForFunction(() => window.__world._debug.state.active, null, { timeout: 300000 });
  await page.evaluate(() => window.__world.setNavigation("walk"));
  await page.waitForTimeout(3000);
  await page.evaluate(async () => {
    const THREE = await import("three");
    const L = await import("/src/scene/layout.js");
    const { scene, camera, renderer } = window.__world._debug;
    const R = L.ROOM, F = L.FRONT, B = L.BACK_WINDOW, W = 1280, H = 720;
    const uniforms = {
      uMin: { value: new THREE.Vector3(R.x0, 0, R.zBack) }, uMax: { value: new THREE.Vector3(R.x1, R.height, R.zFront) },
      uDoor: { value: new THREE.Vector4(F.door.x0, F.door.x1, -.05, F.lintel) },
      uWinA: { value: new THREE.Vector4(F.windowA.x0, F.windowA.x1, F.sill, F.lintel) },
      uWinB: { value: new THREE.Vector4(F.windowB.x0, F.windowB.x1, F.sill, F.lintel) },
      uBack: { value: new THREE.Vector4(B.x0, B.x1, B.y0, B.y1) },
      uInvVP: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2(W, H) }
    };
    const base = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `void main() { vec4 w = vec4(position, 1.);
        #ifdef USE_INSTANCING
          w = instanceMatrix * w;
        #endif
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * w; }`,
      // the surface's world position from the window coordinates and the depth (a varying is mis-interpolated by SwiftShader on
      // near-clipped triangles); 10 cm of tolerance past the shell, 5 cm round the openings
      fragmentShader: `uniform mat4 uInvVP; uniform vec2 uRes; uniform vec3 uMin, uMax; uniform vec4 uDoor, uWinA, uWinB, uBack;
        bool inR(vec2 p, vec4 r) { return p.x >= r.x - .05 && p.x <= r.y + .05 && p.y >= r.z - .05 && p.y <= r.w + .05; }
        void main() {
          vec4 c = uInvVP * vec4(gl_FragCoord.xy / uRes * 2. - 1., gl_FragCoord.z * 2. - 1., 1.);
          vec3 d = c.xyz / c.w - cameraPosition; float t = length(d); d /= t;
          vec3 inv = 1. / (abs(d) + 1e-6) * sign(d + 1e-9);
          vec3 tt = mix((uMin - cameraPosition) * inv, (uMax - cameraPosition) * inv, step(0., d));
          float te = min(tt.x, min(tt.y, tt.z));
          if (t <= te + .1) { gl_FragColor = vec4(0., 0., 0., 1.); return; }
          vec3 p = cameraPosition + d * te;
          bool ok = te == tt.z && (d.z > 0. ? inR(p.xy, uDoor) || inR(p.xy, uWinA) || inR(p.xy, uWinB) : inR(p.xy, uBack));
          gl_FragColor = vec4(ok ? 0. : 1., 0., 0., 1.);
        }`
    });
    const mats = [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide].map((side) => { const m = base.clone(); m.uniforms = uniforms; m.side = side; return m; });
    const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: true }), buf = new Uint8Array(W * H * 4);
    window.__holes = () => {
      const hidden = [], swapped = [];
      scene.traverse((o) => {
        if (!o.visible) return;
        const m = Array.isArray(o.material) ? o.material[0] : o.material;
        if (o.isInstancedMesh || o.isSkinnedMesh || o.isPoints || o.isSprite || o.isLine || m?.uniforms?.uNormalPass || o.geometry?.attributes?.aFrame || (m && m.transparent && !m.depthWrite)) { hidden.push(o); o.visible = false; return; }
        if (o.isMesh && m) { swapped.push([o, o.material]); o.material = mats[m.side ?? 0]; }
      });
      const bg = scene.background, fog = scene.fog; scene.background = null; scene.fog = null;
      const prev = renderer.getRenderTarget(), cc = new THREE.Color(); renderer.getClearColor(cc); const ca = renderer.getClearAlpha();
      camera.updateMatrixWorld();
      uniforms.uInvVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
      try {
        renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, camera);
        renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
      } finally {
        renderer.setRenderTarget(prev); renderer.setClearColor(cc, ca); scene.background = bg; scene.fog = fog;
        for (const [o, m] of swapped) o.material = m;
        for (const o of hidden) o.visible = true;
      }
      let leak = 0, empty = 0;
      for (let i = 0; i < W * H * 4; i += 4) { if (buf[i + 3] === 0) empty++; else if (buf[i] > 127) leak++; }
      return { leak, empty };
    };
  });
  const seen = new Set();
  for (let x = -3.3; x <= 3.31; x += STEP) for (let z = -5.1; z <= 4.61; z += STEP) {
    const at = await page.evaluate(([x, z]) => window.__world._debug.walk.place(x, z, 0, 0), [x, z]);
    const key = `${at.x.toFixed(1)},${at.z.toFixed(1)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (let k = 0; k < 8; k++) for (const pitch of [-38, 0, 30]) {
      const r = await page.evaluate(([yaw, pitch]) => {
        window.__world._debug.walk.setPose(yaw * Math.PI / 180, pitch * Math.PI / 180, 55);
        return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(window.__holes()))));
      }, [k * 45, pitch]);
      views++;
      const holes = r.leak + r.empty;
      if (holes > worst.holes) worst = { holes, at: key, yaw: k * 45, pitch, ...r };
      if (holes > MAX) { failed++; console.log(`FAIL  at ${key}  yaw ${k * 45}  pitch ${pitch}: ${r.leak} px through the shell, ${r.empty} px onto nothing`); }
    }
  }
  if (errors.length) { console.log("page errors:", errors.join(" | ")); failed++; }
  console.log(`${TIER}: ${seen.size} spots, ${views} views, ${failed} over ${MAX} holed px; worst ${worst.holes} px` + (worst.at ? ` at ${worst.at} yaw ${worst.yaw} pitch ${worst.pitch}` : ""));
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
