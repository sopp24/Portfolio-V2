// Runtime side of the baked characters: binary loader, skeleton, quality tiers. The shading (phase 8: anime cel shading, drawn faces,
// outline) lives in character-toon.js; createCharacterMaterial() is kept for the harness (material swatches and overrides).
import * as THREE from "three";
import { createToonMaterial, toonId, TOON_ID } from "./character-toon.js";

// ---------------------------------------------------------------------------------------------
// loading
// ---------------------------------------------------------------------------------------------
const cache = new Map();
export function loadCharacterFiles(base) {
  if (cache.has(base)) return cache.get(base);
  const promise = (async () => {
    const [manifestRes, binRes] = await Promise.all([fetch(base + ".json"), fetch(base + ".bin")]);
    if (!manifestRes.ok || !binRes.ok) throw new Error("Character files missing: " + base);
    return { manifest: await manifestRes.json(), buffer: await binRes.arrayBuffer() };
  })();
  cache.set(base, promise);
  promise.catch(() => cache.delete(base));
  return promise;
}

const srgbToLinear = (() => {
  const table = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; table[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  return table;
})();

export function buildGeometry(manifest, part, buffer) {
  const n = part.vertexCount;
  const q = new Int16Array(buffer, part.pos, n * 3);
  const nrm = new Int8Array(buffer, part.nrm, n * 3);
  const col = new Uint8Array(buffer, part.col, n * 3);
  const sIdx = new Uint8Array(buffer, part.sIdx, n * 4);
  const sWgt = new Uint8Array(buffer, part.sWgt, n * 4);
  const idx = new Uint16Array(buffer, part.idx, part.indexCount);
  const pos = new Float32Array(n * 3), normals = new Float32Array(n * 3), colors = new Float32Array(n * 3);
  const skinIndex = new Uint16Array(n * 4), skinWeight = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    for (let a = 0; a < 3; a++) {
      const ext = part.max[a] - part.min[a];
      pos[v * 3 + a] = part.min[a] + ((q[v * 3 + a] + 32768) / 65535) * ext;
      normals[v * 3 + a] = nrm[v * 3 + a] / 127;
      colors[v * 3 + a] = srgbToLinear[col[v * 3 + a]];
    }
    const l = Math.hypot(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]) || 1;
    normals[v * 3] /= l; normals[v * 3 + 1] /= l; normals[v * 3 + 2] /= l;
    for (let i = 0; i < 4; i++) { skinIndex[v * 4 + i] = sIdx[v * 4 + i]; skinWeight[v * 4 + i] = sWgt[v * 4 + i] / 255; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeight, 4));
  // optional per-vertex density (one byte: the beard's hair density written by the bake; the phase 5-7 beard material that drew it is gone,
  // the toon look ignores it)
  if (part.dens !== undefined) {
    const d8 = new Uint8Array(buffer, part.dens, n), dens = new Float32Array(n);
    for (let v = 0; v < n; v++) dens[v] = d8[v] / 255;
    g.setAttribute("density", new THREE.BufferAttribute(dens, 1));
  }
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

export function buildSkeleton(manifest) {
  const bones = manifest.bones.map((b) => { const bone = new THREE.Bone(); bone.name = b.name; bone.position.set(...b.pos); return bone; });
  manifest.bones.forEach((b, i) => { if (b.parent) bones.find((x) => x.name === b.parent).add(bones[i]); });
  return bones;
}

// ---------------------------------------------------------------------------------------------
// quality tiers
// ---------------------------------------------------------------------------------------------
// low: no outline on the decorative characters (people.js / character-walkers.js), the same shader otherwise; medium / high: everything.
// The people code loads the "lo" geometry for both medium and low; pass `quality: ctx.quality.id` to loadCharacter() to tell them apart
// (without it, lod "lo" means "medium").
const TIER_DETAIL = { low: 0, medium: 1, high: 2 };
export function resolveTier({ quality = null, lod = null } = {}) {
  if (quality && quality in TIER_DETAIL) return quality;
  return lod === "lo" ? "medium" : "high";
}

// ---------------------------------------------------------------------------------------------
// materials
// ---------------------------------------------------------------------------------------------
/**
 * A toon material that draws every vertex as one part kind (the manifest material names: skin, hair, denim, knit, leather, metal, gingham,
 * lining, ...). Unknown, missing or misspelled names fall back to cloth (never undefined, never a throw, never invisible). The characters
 * themselves use one uber material (character.js); this is for the harness swatches and overrides.
 */
export function createCharacterMaterial(name, opts = {}) {
  try { return createToonMaterial({ fixedId: toonId(name), toon: opts.toon || null, name: "toon:" + (name || "cloth") }); }
  catch (error) {
    console.warn(`character-core: material "${name}" failed to build, using cloth`, error);
    return createToonMaterial({ fixedId: TOON_ID.cloth });
  }
}
