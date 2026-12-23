// Bakes the drawn cast (phase 9b): `npm run bake:sprites [-- --only shopkeeper,visitor-a] [--quality 0.8]`.
// Serves the repository on a free local port, opens scripts/sprites/sprite-bake.html in headless Chromium (Playwright: `npm i -g playwright`
// and `npx playwright install chromium` if missing) and writes assets/sprites/characters/<id>.json / .webp (medium + high), <id>.low.json /
// .low.webp (the half-size set for the low tier) and <id>.hi.webp (the chat bust, when the sheet has one).
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = path.join(root, "assets/sprites/characters");
const args = process.argv.slice(2);
const opt = (name, def = null) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : def; };
const ALL = ["shopkeeper", "visitor-a", "visitor-b", "walker-a", "walker-b", "walker-c", "walkin-a"];
const only = opt("only") ? opt("only").split(",") : ALL;
const quality = Number(opt("quality", "0.8"));
const outId = opt("out-suffix", "");     // e.g. "-wip": writes <id>-wip.* (a trial bake that the runtime does not load)

const require = createRequire(import.meta.url);
let playwright = null;
for (const name of ["playwright", "playwright-core"]) { try { playwright = require(name); break; } catch { /* next */ } }
if (!playwright) { console.error("Playwright is not installed: npm i -g playwright && npx playwright install chromium"); process.exit(2); }

const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".bin": "application/octet-stream", ".webp": "image/webp", ".png": "image/png" };
const server = createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = path.join(root, path.normalize(p));
    if (!file.startsWith(root) || file.includes("node_modules")) { res.writeHead(403).end(); return; }
    if (!(await stat(file)).isFile()) throw new Error("dir");
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
    res.end(await readFile(file));
  } catch { res.writeHead(404).end("Not found"); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const browser = await playwright.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl"] });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`http://127.0.0.1:${port}/scripts/sprites/sprite-bake.html`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  await mkdir(outDir, { recursive: true });
  for (const id of only) {
    const t0 = Date.now();
    const r = await page.evaluate(([id, quality]) => window.bakeCharacter(id, { quality }), [id, quality]);
    let total = 0;
    for (const [name, url] of Object.entries(r.files)) {
      const comma = url.indexOf(",");
      const isB64 = url.slice(0, comma).endsWith(";base64");
      const data = isB64 ? Buffer.from(url.slice(comma + 1), "base64") : Buffer.from(decodeURIComponent(url.slice(comma + 1)), "utf8");
      let file = name.replace(id, id + outId);
      if (outId && name.endsWith(".json")) {
        // point the trial json at the trial atlases
        const j = JSON.parse(data.toString("utf8"));
        j.atlas = j.atlas.replace(id, id + outId); if (j.hiAtlas) j.hiAtlas = j.hiAtlas.replace(id, id + outId);
        if (j.lateAtlas) j.lateAtlas = j.lateAtlas.replace(id, id + outId);
        await writeFile(path.join(outDir, file), JSON.stringify(j));
      } else await writeFile(path.join(outDir, file), data);
      total += data.length;
      console.log(`  ${file.padEnd(26)} ${(data.length / 1024).toFixed(1).padStart(7)} KB`);
    }
    console.log(`${id}: ${r.json.frames.length} frames, ${(total / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
} finally {
  await browser.close();
  server.close();
}
