// The baked shop's files, requested by main.js rather than once world.js asks for them. This module is tiny on purpose (it imports
// quality.js only): it picks the tier, reads the manifest (preloaded by index.html) and starts the requests shop.js and greenery.js would
// make, which then take them over (takeEarly) or find them in the page's memory cache (the decor atlas, an <img> in three's CORS mode).
// Started once three.js has arrived, with fetch() (see prefetchShop; docs/PERFORMANCE.md "Loading, phase 16").
import { detectTier } from "./quality.js";

const SHOP = new URL("../../assets/shop/", import.meta.url);
const DECOR = new URL("../../assets/sprites/decor/", import.meta.url);

// textures the first load leaves out (shop.js): the 3D leaf masses of the street tree, only used if the paper decor fails
export const DEFERRED_TEXTURES = new Set(["x-leaves"]);

/**
 * The baked shop's files for a tier, as shop.js loads them: { lightmap, extLightmap, volume, sky, textures, deferred, placeholder, texUrl }.
 * textures: Map(name -> { url, srgb }) of the first frame's critical path (the street, the storefront, the facades, the sky).
 * the interior's maps (materials without the exterior lightmap whose albedo is in the placeholder sheet) are `deferred`:
 * Map(name -> { url, srgb, kind: "color" | "normal" | "roughness" }), drawn first from the 128 px `placeholder` sheet
 * ({ url, size, cols, names }) and swapped for the full maps once they arrive (shop.js). Textures are WebP (manifest
 * textures.ext; JPEG before).
 */
export function shopFiles(manifest, low) {
  const lowSet = new Set(manifest.textures.low || []);
  const ext = manifest.textures.ext || "jpg";
  const texUrl = (name) => new URL(`${manifest.textures.dir}/${name}${low && lowSet.has(name) ? manifest.textures.lowSuffix : ""}.${ext}`, SHOP).href;
  const lightmap = manifest.lightmap.files[low ? "1024" : "2048"] || manifest.lightmap.files["1024"];
  const extDef = manifest.lightmapExt || null;
  const extFile = extDef ? extDef.files[low ? "512" : "1024"] || extDef.files["1024"] : null;
  const ph = manifest.textures.placeholder || null;
  const phNames = new Set(ph?.names || []);
  const textures = new Map(), deferred = new Map();
  for (const def of Object.values(manifest.materials)) {
    const interior = def.lightmap !== "ext" && phNames.has(def.map || def.emissiveMap);
    for (const key of ["map", "normalMap", "roughnessMap", "emissiveMap"]) {
      if (!def[key] || (low && (key === "normalMap" || key === "roughnessMap")) || DEFERRED_TEXTURES.has(def[key])) continue;
      const entry = { url: texUrl(def[key]), srgb: key === "map" || key === "emissiveMap" };
      if (interior) deferred.set(def[key], { ...entry, kind: key === "normalMap" ? "normal" : key === "roughnessMap" ? "roughness" : "color" });
      else textures.set(def[key], entry);
    }
  }
  for (const name of textures.keys()) deferred.delete(name);   // (a map shared with an exterior material stays critical: none today)
  return {
    lightmap: new URL(lightmap, SHOP).href,
    extLightmap: extFile ? new URL(extFile, SHOP).href : null,
    volume: manifest.volume ? new URL(manifest.volume.file, SHOP).href : null,
    sky: manifest.sky ? texUrl(manifest.sky.map) : null,
    placeholder: ph && deferred.size ? { url: new URL(`${manifest.textures.dir}/${ph.file}`, SHOP).href, size: ph.size, cols: ph.cols, names: ph.names } : null,
    textures, deferred, texUrl
  };
}

// The manifest, fetched once (index.html preloads it): shop.js takes the same promise (when it was read twice, the second read, after the
// scripts, came back late on a slow link and held the GLB's parse up).
let manifestPromise = null;
export function shopManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch(new URL("shop.json", SHOP)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`shop.json: HTTP ${r.status}`))));
    manifestPromise.catch(() => { manifestPromise = null; });   // (a failed read is retried by the next caller)
  }
  return manifestPromise;
}
// The geometry's URL: the gzipped GLB where the browser can inflate it (DecompressionStream: Safari 16.4+), the plain one otherwise.
export function glbUrl(manifest) {
  return new URL(manifest.glbGzip && typeof DecompressionStream === "function" ? manifest.glbGzip : manifest.glb || "shop.glb", SHOP).href;
}

// the shop's files are requested with fetch() and handed over as responses (takeEarly(url), once): shop.js decodes the images
// off the main thread (createImageBitmap), not inside the first frame's uploads as <img> elements were.
// Whoever asks first makes the request: a loader that gets here before the prefetch (no early response yet) marks the file as taken.
const early = new Map(), taken = new Set();
export function takeEarly(url) {
  const p = early.get(url);
  if (p) early.delete(url);
  else taken.add(url);
  return p || null;
}
// returns a promise settled once the whole body is in (`whole`: the response is read through a tee for that) or right away
function warmFetch(url, { whole = false } = {}) {
  if (early.has(url) || taken.has(url)) return Promise.resolve();
  let body = Promise.resolve();
  const p = fetch(url).then((r) => {
    if (!r.ok) return Promise.reject(new Error(`${url}: HTTP ${r.status}`));
    if (!whole || !r.body || typeof r.body.tee !== "function") return r;
    const [a, b] = r.body.tee();
    body = (async () => { const reader = b.getReader(); while (!(await reader.read()).done); })().catch(() => {});
    return new Response(a, { status: r.status, statusText: r.statusText, headers: r.headers });
  });
  p.catch(() => {});
  early.set(url, p);
  return p.then(() => body, () => {});
}

const warm = [];   // (kept referenced until the loaders have their own requests going)
function warmImage(url, cors) {
  const img = new Image();
  if (cors) img.crossOrigin = "anonymous";   // three's TextureLoader / ImageLoader default: the cache entry must match its mode
  img.decoding = "async";
  img.src = url;
  warm.push(img);
}

// three.js has been downloaded: its modulepreload hint (index.html) has loaded, or, without one, the module itself is in
function engineArrived() {
  const link = [...document.querySelectorAll('link[rel="modulepreload"]')].find((l) => /three\.module[^/]*\.js$/.test(l.href));
  if (!link) return import("three").catch(() => null);
  if (performance.getEntriesByName?.(link.href).some((e) => e.responseEnd > 0)) return Promise.resolve();
  return new Promise((resolve) => {
    link.addEventListener("load", resolve, { once: true });
    link.addEventListener("error", resolve, { once: true });
    import("three").catch(() => null).then(resolve);
  });
}

// the shop's files are requested once the 3D engine's script is in (three.js, the largest module), not alongside it. A slow
// link is shared between the requests in flight: started with the scripts, the shop's ~800 KB held the scripts up until all of
// it had arrived (~11 s on Fast 3G) and nothing could be built before. Now the scripts come first, the engine evaluates and builds the
// procedural parts (materials, artwork, environment: ~2-3 s on a slow phone) while the shop's files arrive; the link stays busy all along.
export function prefetchShop(search = location.search) {
  const params = new URLSearchParams(search);
  if (params.has("procedural") || params.get("mode") === "2d") return;
  let low;
  try { low = detectTier(search).id === "low"; } catch { return; }
  const manifest = shopManifest();
  manifest.catch(() => { /* the shop's own loader reports it */ });
  // the canvas artwork's type (artwork.js ensureFonts waits for these, up to 4 s, before printing the sleeves and signs): the cuts the
  // page's own text does not use were only requested then, sharing the link with the shop's files (~4 s on Fast 3G); now with the scripts.
  // (phase 23: the shipped cuts only, assets/fonts/fonts.css: the canvas's two Unbounded aliases share the 900 / 800 files)
  try { for (const f of ['800 40px "Unbounded"', '400 40px "Unbounded Black"', '400 40px "Unbounded Bold"', '700 24px "JetBrains Mono"']) document.fonts?.load?.(f, "Aa0").catch?.(() => {}); } catch { /* a nicety */ }
  engineArrived().then(() => manifest).then((m) => {
    performance.mark?.("prefetch:shop");   // (load profiling)
    // two waves (phase 23): the geometry and the two lightmaps, then, once the geometry is in, the rest of the first frame's files.
    // On a slow link the requests in flight share it: all together, the GLB came in last (~4 s after the scripts on Fast 3G) and the
    // build waited for it; now the shop is built while the street's images arrive (shop.js). (Over HTTP/1.1 index.html has requested
    // the GLB already, ahead of the 3D engine's modules: this fetch takes that response over.)
    const f = shopFiles(m, low);
    const glb = warmFetch(glbUrl(m), { whole: true });
    for (const url of [f.lightmap, f.extLightmap]) if (url) warmFetch(url);
    glb.then(() => {
      // the paper decor's atlas (greenery.js: the street's ivy, window boxes and trees are part of the intro shot)
      warmImage(new URL(low ? "decor-1k.webp" : "decor.webp", DECOR).href, true);
      for (const url of [f.volume, f.sky, f.placeholder?.url, ...[...f.textures.values()].map((t) => t.url)]) if (url) warmFetch(url);
    });
    // (the interior's full maps wait: shop.js asks for them once the first frame's files are in)
    setTimeout(() => { warm.length = 0; early.clear(); }, 60000);
  }).catch(() => { /* the shop's own loader reports it */ });
}
