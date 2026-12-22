// Phase 15: the baked shop's images requested as soon as the page starts (main.js), not once the whole 3D module graph has arrived.
// On a slow link the scripts took the first ~9 s alone, and the shop's lightmaps, textures and the paper decor only started after them
// (docs/PERFORMANCE.md "Loading, phase 15"). This module is tiny on purpose (it imports quality.js only): it picks the tier, reads the
// manifest (already preloaded by index.html) and starts the same image requests shop.js and greenery.js will make, the same way
// (<img>, CORS mode as three's TextureLoader), so theirs are served from the page's memory cache instead of fetched a second time.
import { detectTier } from "./quality.js";

const SHOP = new URL("../../assets/shop/", import.meta.url);
const DECOR = new URL("../../assets/sprites/decor/", import.meta.url);

// textures the first load leaves out (shop.js): the 3D leaf masses of the street tree, only used if the paper decor fails
export const DEFERRED_TEXTURES = new Set(["x-leaves"]);

/** The baked shop's files for a tier, as shop.js loads them: { lightmap, extLightmap, volume, sky, textures: Map(name -> { url, srgb }) }. */
export function shopFiles(manifest, low) {
  const lowSet = new Set(manifest.textures.low || []);
  const texUrl = (name) => new URL(`${manifest.textures.dir}/${name}${low && lowSet.has(name) ? manifest.textures.lowSuffix : ""}.jpg`, SHOP).href;
  const lightmap = manifest.lightmap.files[low ? "1024" : "2048"] || manifest.lightmap.files["1024"];
  const extDef = manifest.lightmapExt || null;
  const extFile = extDef ? extDef.files[low ? "512" : "1024"] || extDef.files["1024"] : null;
  const textures = new Map();
  for (const def of Object.values(manifest.materials)) {
    for (const key of ["map", "normalMap", "roughnessMap", "emissiveMap"]) {
      if (!def[key] || (low && (key === "normalMap" || key === "roughnessMap")) || DEFERRED_TEXTURES.has(def[key])) continue;
      textures.set(def[key], { url: texUrl(def[key]), srgb: key === "map" || key === "emissiveMap" });
    }
  }
  return {
    lightmap: new URL(lightmap, SHOP).href,
    extLightmap: extFile ? new URL(extFile, SHOP).href : null,
    volume: manifest.volume ? new URL(manifest.volume.file, SHOP).href : null,
    sky: manifest.sky ? texUrl(manifest.sky.map) : null,
    textures, texUrl
  };
}

const warm = [];   // (kept referenced until the loaders have their own requests going)
function warmImage(url, cors) {
  const img = new Image();
  if (cors) img.crossOrigin = "anonymous";   // three's TextureLoader / ImageLoader default: the cache entry must match its mode
  img.decoding = "async";
  img.src = url;
  warm.push(img);
}

export function prefetchShop(search = location.search) {
  const params = new URLSearchParams(search);
  if (params.has("procedural") || params.get("mode") === "2d") return;
  let low;
  try { low = detectTier(search).id === "low"; } catch { return; }
  // the paper decor's atlas (greenery.js: the street's ivy, window boxes and trees are part of the intro shot)
  warmImage(new URL(low ? "decor-1k.webp" : "decor.webp", DECOR).href, true);
  fetch(new URL("shop.json", SHOP)).then((r) => r.json()).then((manifest) => {
    const f = shopFiles(manifest, low);
    warmImage(f.lightmap, true);
    if (f.extLightmap) warmImage(f.extLightmap, true);
    if (f.volume) warmImage(f.volume, false);   // (shop.js loads the light volume with a plain <img>)
    if (f.sky) warmImage(f.sky, true);
    for (const { url } of f.textures.values()) warmImage(url, true);
    setTimeout(() => { warm.length = 0; }, 60000);
  }).catch(() => { /* the shop's own loader reports it */ });
}
