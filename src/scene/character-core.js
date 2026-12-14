// Runtime side of the baked characters: binary loader, skeleton, skinned parts and the shading patches
// (fake subsurface scattering for skin, triplanar micro-detail for leather / denim / skin, per-material environment control).
import * as THREE from "three";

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
  // optional per-vertex density (one byte; the beard's hair density, see beardMaterial)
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
// detail 0 (low): no texture fetch in the character shaders at all (flat vertex colours, lighting only, no clearcoat on fabrics and hair);
// detail 1 (medium): ONE triplanar fetch per detail layer (leather grain, denim twill + wash);
// detail 2 (high): everything, including the skin pore layer and the legacy fabric albedo breakup.
// The people code loads the "lo" geometry for both medium and low; pass `quality: ctx.quality.id` to loadCharacter() to tell them apart
// (without it, lod "lo" means "medium").
export const TIER_DETAIL = { low: 0, medium: 1, high: 2 };
export function resolveTier({ quality = null, lod = null } = {}) {
  if (quality && quality in TIER_DETAIL) return quality;
  return lod === "lo" ? "medium" : "high";
}
const detailOf = (tier) => TIER_DETAIL[tier] ?? 2;

// ---------------------------------------------------------------------------------------------
// procedural detail textures (built lazily, once; tileable, mip-mapped, data only)
// ---------------------------------------------------------------------------------------------
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function dataTexture(data, size) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
// 3x3 box blur on a wrapped float field (softens texel stair-steps so the bump derivatives stay smooth)
function blurWrapped(src, size) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += src[((y + dy + size) % size) * size + ((x + dx + size) % size)];
    out[y * size + x] = s / 9;
  }
  return out;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// tileable value-noise fbm (skin pores, stone-wash, legacy fabric detail). R = height.
let noiseTexture = null;
function detailTexture() {
  if (noiseTexture) return noiseTexture;
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const grid = (period, seed) => {
    const rnd = rng(seed);
    const g = new Float32Array(period * period); for (let i = 0; i < g.length; i++) g[i] = rnd();
    return (x, y) => {
      const fx = (x / size) * period, fy = (y / size) * period; const ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy; const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const p = (i, j) => g[((j % period) * period) + (i % period)];
      return (p(ix, iy) * (1 - sx) + p(ix + 1, iy) * sx) * (1 - sy) + (p(ix, iy + 1) * (1 - sx) + p(ix + 1, iy + 1) * sx) * sy;
    };
  };
  const n1 = grid(8, 1), n2 = grid(32, 2), n3 = grid(64, 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = n1(x, y) * 0.3 + n2(x, y) * 0.4 + n3(x, y) * 0.3;
    const i = (y * size + x) * 4; data[i] = data[i + 1] = data[i + 2] = Math.round(v * 255); data[i + 3] = 255;
  }
  noiseTexture = dataTexture(data, size);
  noiseTexture.anisotropy = 1; // the legacy look had none
  return noiseTexture;
}

// Leather grain: a Worley (cellular) "pebble" field, 12 cells per tile. R = height (plateaus, soft creases between cells, per-cell height
// variation), G = per-cell random (0..1, tiny tone variation), B = crease mask (1 on the plateau, 0 in the crease: creases get rougher).
// No white noise anywhere: every texel follows from the cell structure, so it stays calm at distance (and is faded out by footprint in the shader).
export const GRAIN_CELLS = 12;
let grainTex = null;
function grainTexture() {
  if (grainTex) return grainTex;
  const size = 256, N = GRAIN_CELLS, rnd = rng(77);
  const px = new Float32Array(N * N), py = new Float32Array(N * N), wt = new Float32Array(N * N), id = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i;
    px[k] = i + 0.2 + 0.6 * rnd(); py[k] = j + 0.2 + 0.6 * rnd(); wt[k] = 0.72 + 0.28 * rnd(); id[k] = rnd();
  }
  let H = new Float32Array(size * size), C = new Float32Array(size * size), I = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // domain warp (integer frequencies, so the tile stays seamless): cells stretch and shear a little instead of forming a regular mosaic
    const ux = (x + 0.5) / size, uy = (y + 0.5) / size, TAU = Math.PI * 2;
    const fx = (ux + (0.028 * Math.sin(TAU * (2 * uy + 0.31)) + 0.012 * Math.sin(TAU * (5 * ux + 3 * uy + 0.7)))) * N;
    const fy = (uy + (0.028 * Math.sin(TAU * (2 * ux + 0.77)) + 0.012 * Math.sin(TAU * (3 * ux - 5 * uy + 0.2)))) * N;
    const ci = Math.floor(fx), cj = Math.floor(fy);
    let f1 = 9, f2 = 9, best = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = ci + di, jj = cj + dj, wi = ((ii % N) + N) % N, wj = ((jj % N) + N) % N, k = wj * N + wi;
      const d = Math.hypot(fx - (px[k] + (ii - wi)), fy - (py[k] + (jj - wj)));
      if (d < f1) { f2 = f1; f1 = d; best = k; } else if (d < f2) f2 = d;
    }
    const crease = smooth(0, 0.34, f2 - f1);
    const dome = 1 - 0.3 * smooth(0, 0.75, f1);
    const o = y * size + x;
    H[o] = crease * dome * wt[best]; C[o] = crease; I[o] = id[best];
  }
  H = blurWrapped(blurWrapped(H, size), size); C = blurWrapped(C, size);
  const data = new Uint8Array(size * size * 4);
  for (let o = 0; o < size * size; o++) {
    data[o * 4] = Math.round(H[o] * 255); data[o * 4 + 1] = Math.round(I[o] * 255); data[o * 4 + 2] = Math.round(C[o] * 255); data[o * 4 + 3] = 255;
  }
  grainTex = dataTexture(data, size);
  return grainTex;
}

// Denim twill: a 3/1 warp-faced twill, the diagonal denim rib. 12 threads per tile, 16 texels per thread. The rib is a smooth diagonal wave
// (period 4 threads, continuous across the tile), the yarn shows as a gentle per-thread modulation. R = height, G = weft-on-top mask (the lighter
// fleck of the white weft yarn, mean stored in userData.mean so the shader can keep the average colour unchanged), B = per-thread slub (random 0..1).
export const TWILL_THREADS = 12;
let twillTex = null;
function twillTexture() {
  if (twillTex) return twillTex;
  const T = TWILL_THREADS, P = 16, size = T * P, rnd = rng(311);
  const slubWarp = Array.from({ length: T }, rnd), slubWeft = Array.from({ length: T }, rnd);
  let H = new Float32Array(size * size), G = new Float32Array(size * size);
  const B = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = Math.floor(x / P), j = Math.floor(y / P), u = ((x % P) + 0.5) / P, v = ((y % P) + 0.5) / P;
    const d = (x - y) / P;                                           // diagonal coordinate in threads
    const band = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * d / 2), 2.2); // 1 where the weft is on top, 0 on the warp float
    const yarnWarp = Math.pow(Math.sin(Math.PI * u), 0.7), yarnWeft = Math.pow(Math.sin(Math.PI * v), 0.7);
    const slub = band > 0.5 ? slubWeft[j] : slubWarp[i];
    const o = y * size + x;
    H[o] = (0.3 + 0.7 * (1 - band)) * (0.84 + 0.16 * (band * yarnWeft + (1 - band) * yarnWarp)) * (0.95 + 0.1 * slub);
    G[o] = band * (0.45 + 0.55 * yarnWeft); B[o] = slub;
  }
  H = blurWrapped(H, size); G = blurWrapped(G, size);
  const data = new Uint8Array(size * size * 4);
  let meanG = 0;
  for (let o = 0; o < size * size; o++) {
    data[o * 4] = Math.round(Math.min(1, H[o]) * 255); data[o * 4 + 1] = Math.round(G[o] * 255); data[o * 4 + 2] = Math.round(B[o] * 255); data[o * 4 + 3] = 255;
    meanG += data[o * 4 + 1] / 255;
  }
  twillTex = dataTexture(data, size);
  twillTex.userData.mean = meanG / (size * size);
  return twillTex;
}

// Knit (stockinette): columns of V-shaped stitches. KNIT_COLS stitch columns x KNIT_ROWS rows per tile; each stitch is two rounded yarn legs
// meeting at the bottom of the cell. R = height (yarn legs), G = groove mask (1 between the legs / columns: the shadowed valleys), B = per-stitch
// random (a little yarn irregularity). Mean of G in userData.mean (the shader keeps the average tone).
export const KNIT_COLS = 4, KNIT_ROWS = 5;
let knitTex = null;
function knitTexture() {
  if (knitTex) return knitTex;
  const P = 32, W = KNIT_COLS * P, H = KNIT_ROWS * Math.round(P * 0.8), CH = H / KNIT_ROWS, rnd = rng(911);
  const jitter = Array.from({ length: KNIT_COLS * KNIT_ROWS }, rnd);
  let Hh = new Float32Array(W * H), G = new Float32Array(W * H);
  const B = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = Math.floor(x / P), j = Math.floor(y / CH), u = ((x % P) + 0.5) / P, v = ((y % CH) + 0.5) / CH;
    let h = 0;
    for (const sgn of [-1, 1]) {
      // leg: from the bottom centre (0.5, -0.15) up to (0.5 + sgn * 0.42, 1.15); distance to that segment in cell units (x scaled by the cell aspect)
      const ax = 0.5, ay = -0.15, bx = 0.5 + sgn * 0.42, by = 1.15;
      const abx = bx - ax, aby = (by - ay) * 0.8, px = u - ax, py = (v - ay) * 0.8;
      const t = Math.min(1, Math.max(0, (px * abx + py * aby) / (abx * abx + aby * aby)));
      const d = Math.hypot(px - abx * t, py - aby * t) / 0.19;
      h = Math.max(h, Math.sqrt(Math.max(0, 1 - d * d)) * (0.85 + 0.15 * Math.sin(Math.PI * t)));
    }
    const o = y * W + x, r = jitter[j * KNIT_COLS + i];
    Hh[o] = h * (0.9 + 0.1 * r); G[o] = 1 - smooth(0.0, 0.55, h); B[o] = r;
  }
  Hh = blurWrapped2(Hh, W, H); G = blurWrapped2(G, W, H);
  const data = new Uint8Array(W * H * 4);
  let meanG = 0;
  for (let o = 0; o < W * H; o++) { data[o * 4] = Math.round(Hh[o] * 255); data[o * 4 + 1] = Math.round(G[o] * 255); data[o * 4 + 2] = Math.round(B[o] * 255); data[o * 4 + 3] = 255; meanG += data[o * 4 + 1] / 255; }
  knitTex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  knitTex.wrapS = knitTex.wrapT = THREE.RepeatWrapping; knitTex.magFilter = THREE.LinearFilter; knitTex.minFilter = THREE.LinearMipmapLinearFilter;
  knitTex.generateMipmaps = true; knitTex.anisotropy = 4; knitTex.needsUpdate = true;
  knitTex.userData.mean = meanG / (W * H);
  return knitTex;
}
// Stubble / short beard hairs: STUBBLE_HAIRS short, slightly curved, tapered strokes per tile (a tile is ~9 mm on the face at the beard's scale:
// hairs ~1.5-2.4 mm long, ~0.12 mm thick), lying roughly along the texture's v axis (down the face in the front and side projections).
// R = height (round hair profile, tapering to the tip), G = coverage (anti-aliased stroke mask), B = the random id (0..1) of the lowest-id hair
// covering the texel (1 = bare skin): the shader shows a hair where its id is below the local density, so a sparse edge has fewer hairs, not
// lighter ones. userData.k: the Poisson constant of the coverage, cover(density) = 1 - exp(-k density) (the average tone at distance).
export const STUBBLE_HAIRS = 22;   // hairs across one tile (spacing), for the footprint fade
let stubbleTex = null;
function stubbleTexture() {
  if (stubbleTex) return stubbleTex;
  const S = 256, rnd = rng(4242), N = 460;
  const Hh = new Float32Array(S * S), G = new Float32Array(S * S), B = new Float32Array(S * S).fill(1);
  for (let k = 0; k < N; k++) {
    const id = rnd();
    const cx = rnd() * S, cy = rnd() * S;
    const L = (0.16 + 0.1 * rnd()) * S, ang = (rnd() - 0.5) * 0.9, bend = (rnd() - 0.5) * 0.16 * L, w0 = (0.006 + 0.0025 * rnd()) * S;
    const dx = Math.sin(ang), dy = Math.cos(ang);
    const pts = [];
    for (let i = 0; i <= 6; i++) { const t = i / 6 - 0.5; const b = bend * (1 - 4 * t * t); pts.push([cx + dx * L * t + dy * b, cy + dy * L * t - dx * b]); }
    const minX = Math.floor(Math.min(...pts.map((q) => q[0])) - w0 - 2), maxX = Math.ceil(Math.max(...pts.map((q) => q[0])) + w0 + 2);
    const minY = Math.floor(Math.min(...pts.map((q) => q[1])) - w0 - 2), maxY = Math.ceil(Math.max(...pts.map((q) => q[1])) + w0 + 2);
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      let best = Infinity, bt = 0;
      for (let i = 0; i < 6; i++) {
        const a = pts[i], b = pts[i + 1], ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey || 1e-6;
        const t = Math.min(1, Math.max(0, ((x + 0.5 - a[0]) * ex + (y + 0.5 - a[1]) * ey) / l2));
        const d = Math.hypot(x + 0.5 - a[0] - ex * t, y + 0.5 - a[1] - ey * t);
        if (d < best) { best = d; bt = (i + t) / 6; }
      }
      const w = w0 * (1 - 0.65 * bt);                           // root at the top end (hair lies down), tapering to the tip
      if (best > w + 1) continue;
      const o = (((y % S) + S) % S) * S + (((x % S) + S) % S);
      const m = Math.min(1, Math.max(0, w + 0.5 - best));
      const h = Math.sqrt(Math.max(0, 1 - (best / Math.max(w, 0.5)) ** 2)) * (1 - 0.4 * bt);
      G[o] = Math.max(G[o], m); Hh[o] = Math.max(Hh[o], h);
      if (m > 0.3) B[o] = Math.min(B[o], id);
    }
  }
  const data = new Uint8Array(S * S * 4);
  let cover = 0;
  for (let o = 0; o < S * S; o++) {
    data[o * 4] = Math.round(Hh[o] * 255); data[o * 4 + 1] = Math.round(G[o] * 255); data[o * 4 + 2] = Math.round(B[o] * 255); data[o * 4 + 3] = 255;
    cover += G[o];
  }
  stubbleTex = dataTexture(data, S);
  stubbleTex.userData.k = -Math.log(Math.max(1e-3, 1 - cover / (S * S)));
  return stubbleTex;
}
function blurWrapped2(src, W, H) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += src[((y + dy + H) % H) * W + ((x + dx + W) % W)];
    out[y * W + x] = s / 9;
  }
  return out;
}
// Gingham check (customer A's shirt): stripes both ways, darker where they cross. R = coverage (0.5 on a stripe, 1 at a crossing).
let checkTex = null;
function checkTexture() {
  if (checkTex) return checkTex;
  const size = 64, data = new Uint8Array(size * size * 4);
  let mean = 0;
  const band = (u) => smooth(0.0, 0.05, u) * (1 - smooth(0.45, 0.5, u));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = Math.min(1, 0.55 * band((x + 0.5) / size) + 0.55 * band((y + 0.5) / size));
    const o = (y * size + x) * 4; data[o] = data[o + 1] = data[o + 2] = Math.round(k * 255); data[o + 3] = 255; mean += k;
  }
  checkTex = dataTexture(data, size);
  checkTex.userData.mean = mean / (size * size);
  return checkTex;
}
// Dot print (customer A's cuff lining): a staggered lattice of small round dots, 2 per tile. R = dot coverage (soft edge). Mean in userData.mean.
let dotTex = null;
function dotTexture() {
  if (dotTex) return dotTex;
  const size = 64, data = new Uint8Array(size * size * 4);
  let mean = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size;
    let d = 9;
    for (const [cx, cy] of [[0.25, 0.25], [0.75, 0.75]]) for (const ox of [-1, 0, 1]) for (const oy of [-1, 0, 1]) d = Math.min(d, Math.hypot(u - cx - ox, v - cy - oy));
    const k = 1 - smooth(0.085, 0.125, d);
    const o = (y * size + x) * 4; data[o] = data[o + 1] = data[o + 2] = Math.round(k * 255); data[o + 3] = 255; mean += k;
  }
  dotTex = dataTexture(data, size);
  dotTex.userData.mean = mean / (size * size);
  return dotTex;
}

// ---------------------------------------------------------------------------------------------
// shading
// ---------------------------------------------------------------------------------------------
const GLSL_LUMA = "vec3(0.2126, 0.7152, 0.0722)";
const VERT_PARS = "varying vec3 vObjPos; varying vec3 vObjNrm;";

// Bump from a screen-space height derivative, same maths as three's bumpmap chunk (kept for the legacy materials).
const PERTURB = `
vec3 perturbDetail(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection) {
  vec3 vSigmaX = normalize(dFdx(surf_pos.xyz)); vec3 vSigmaY = normalize(dFdy(surf_pos.xyz)); vec3 vN = surf_norm;
  vec3 R1 = cross(vSigmaY, vN); vec3 R2 = cross(vN, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection; vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
vec3 triTex(sampler2D t, vec3 p, vec3 w) {
  return texture2D(t, p.yz).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
}
// Same, for DIRECTIONAL patterns (twill): every projection is oriented as seen from outside (right = +x on the front, -z on the right side...), so
// a diagonal rib keeps its handedness around a limb instead of mirroring into a chevron where two projections meet.
vec3 triTexO(sampler2D t, vec3 p, vec3 n, vec3 w) {
  vec3 s = vec3(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0, n.z < 0.0 ? -1.0 : 1.0);
  return texture2D(t, vec2(-s.x * p.z, p.y)).rgb * w.x + texture2D(t, vec2(p.x, s.y * p.z)).rgb * w.y + texture2D(t, vec2(s.z * p.x, p.y)).rgb * w.z;
}`;

const hash32 = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const colorOf = (c) => new THREE.Color(c);

/**
 * Patches a MeshPhysicalMaterial with (all optional, each one is compiled in only when used):
 *  - legacy triplanar fbm micro-detail: bump (detailBump) and albedo breakup (detailAlbedo), object space, tier-gated;
 *  - sss: wrapped diffuse + tinted terminator (cheap subsurface scattering);  rim: a soft tinted fresnel glow;
 *  - env: { spec, diff:[r,g,b] } per-material scale of the image-based light. (The shop sets scene.environmentIntensity, which three applies to
 *    every material alike: per-material envMapIntensity is ignored there, so reflection strength is controlled here instead.)
 *  - sat: albedo saturation (1 = untouched);  floor: minimum albedo (black metal keeps a reflection);  sheenTint: tint the sheen with the dye colour;
 *  - grain: leather pebble grain { scale, bump, tone, rough }; twill: denim weave { scale, bump, tone }; wash: stone-wash { scale, amount };
 *    pores: skin micro relief { scale, bump } (close range only: faded out by pixel footprint, so no shimmer at shop distance);
 *  - adapt: hair, picks the sheen / terminator / rim colour from the vertex colour: { dark: {sheen, sss, rim}, light: {sheen, sss, rim} }.
 *  - rimOcc: reference albedo luminance (linear). The rim is scaled by (albedo luminance / rimOcc)^2, so creases darkened by the baked AO
 *    (lid folds, nasolabial folds, ear bowls) do not light up with a cool fresnel outline. (realism kit)
 *  - lips: { c, r (character-space ellipsoid), gloss (0..1), ratio (red/green ratio of the base skin, linear) }: inside the ellipsoid, where the
 *    albedo is clearly redder than the skin (the vermilion), roughness drops and the specular rises: lips a little glossier than skin. (realism kit)
 * `detail` is the tier (see TIER_DETAIL).
 */
export function patchCharacterMaterial(material, opts = {}) {
  const o = {
    detailScale: 60, detailBump: 0.4, detailAlbedo: 0.0, sss: null, rim: null, key: "char", detail: 2,
    env: null, sat: 1, floor: 0, sheenTint: 0, grain: null, twill: null, knit: null, print: null, wash: null, pores: null, adapt: null, rimOcc: 0, lips: null,
    stubble: null, ...opts
  };
  const detail = o.detail;
  const legacyBump = detail >= 1 && o.detailBump > 0;
  const legacyAlbedo = detail >= 2 && o.detailAlbedo > 0;
  const useGrain = !!o.grain && detail >= 1, useTwill = !!o.twill && detail >= 1, useWash = !!o.wash && detail >= 1, usePores = !!o.pores && detail >= 2;
  const useKnit = !!o.knit && detail >= 1, usePrint = !!o.print && detail >= 1;
  // stubble: the density attribute is always read (low tier: the average tone only); the hair strokes need a texture fetch (medium and up)
  const stub = o.stubble, useStubTex = !!stub && detail >= 1;
  const useFbm = legacyBump || legacyAlbedo || useWash || usePores;
  const useTri = useFbm || useGrain || useTwill || useKnit || usePrint || useStubTex;
  const sss = o.sss, rim = o.rim, adapt = o.adapt, lips = o.lips, rimOcc = o.rimOcc > 0 && !!rim;
  const twillMean = useTwill ? twillTexture().userData.mean.toFixed(4) : "0.25";
  const knitMean = useKnit ? knitTexture().userData.mean.toFixed(4) : "0.3";
  const printTex = usePrint ? (o.print.pattern === "check" ? checkTexture() : dotTexture()) : null;
  const printMean = usePrint ? printTex.userData.mean.toFixed(4) : "0.1";

  const uniforms = {
    uSSSWrap: { value: sss ? sss.wrap : 0 }, uSSSColor: { value: colorOf(sss ? sss.color : 0xffffff) },
    uRimColor: { value: colorOf(rim ? rim.color : 0x000000) }, uRimPower: { value: rim ? rim.power : 3 }, uRimStrength: { value: rim ? rim.strength : 0 },
    uEnvSpec: { value: o.env?.spec ?? 1 }, uEnvDiff: { value: new THREE.Vector3(...(o.env?.diff || [1, 1, 1])) },
    uSat: { value: o.sat }, uFloor: { value: o.floor }, uSheenTint: { value: o.sheenTint }
  };
  if (useFbm) Object.assign(uniforms, {
    tDetail: { value: detailTexture() }, uDetailScale: { value: o.detailScale }, uDetailBump: { value: o.detailBump }, uDetailAlbedo: { value: o.detailAlbedo }
  });
  if (useWash) Object.assign(uniforms, { uWashScale: { value: o.wash.scale }, uWash: { value: o.wash.amount } });
  if (rimOcc) uniforms.uRimOcc = { value: o.rimOcc };
  if (lips) Object.assign(uniforms, { uLipC: { value: new THREE.Vector3(...lips.c) }, uLipR: { value: new THREE.Vector3(...lips.r) }, uLipGloss: { value: lips.gloss ?? 0.6 }, uLipRatio: { value: lips.ratio ?? 2 } });
  if (usePores) Object.assign(uniforms, { uPoreScale: { value: o.pores.scale }, uPoreBump: { value: o.pores.bump } });
  if (stub) Object.assign(uniforms, {
    uStubHair: { value: stub.hair instanceof THREE.Color ? stub.hair : colorOf(stub.hair) }, uStubK: { value: stubbleTexture().userData.k }, uStubScale: { value: stub.scale ?? 110 }, uStubBump: { value: stub.bump ?? 0.5 },
    uStubSkin: { value: stub.skin ?? 0.85 }
  });
  if (useStubTex) uniforms.tStub = { value: stubbleTexture() };
  if (useGrain) Object.assign(uniforms, {
    tGrain: { value: grainTexture() }, uGrainScale: { value: o.grain.scale }, uGrainBump: { value: o.grain.bump }, uGrainTone: { value: o.grain.tone ?? 0.05 }, uGrainRough: { value: o.grain.rough ?? 0.15 }
  });
  if (useTwill) Object.assign(uniforms, {
    tTwill: { value: twillTexture() }, uTwillScale: { value: o.twill.scale }, uTwillBump: { value: o.twill.bump }, uTwillTone: { value: o.twill.tone ?? 0.4 }
  });
  if (useKnit) Object.assign(uniforms, {
    tKnit: { value: knitTexture() }, uKnitScale: { value: o.knit.scale }, uKnitBump: { value: o.knit.bump }, uKnitTone: { value: o.knit.tone ?? 0.3 }
  });
  if (usePrint) Object.assign(uniforms, {
    tPrint: { value: printTex }, uPrintScale: { value: o.print.scale }, uPrintColor: { value: colorOf(o.print.color) }, uPrintAmount: { value: o.print.amount ?? 1 }
  });
  if (adapt) Object.assign(uniforms, {
    uSheenDark: { value: colorOf(adapt.dark.sheen) }, uSheenLight: { value: colorOf(adapt.light.sheen) },
    uSSSDark: { value: colorOf(adapt.dark.sss) }, uSSSLight: { value: colorOf(adapt.light.sss) },
    uRimDark: { value: colorOf(adapt.dark.rim) }, uRimLight: { value: colorOf(adapt.light.rim) },
    uLightSat: { value: adapt.lightSat ?? 1 }, uLightCoat: { value: adapt.lightCoat ?? 1 },
    uDarkSpec: { value: new THREE.Vector3(...(adapt.darkSpec || [1, 1, 1])) }
  });

  // ---- vertex ----
  const vertexHook = "#include <begin_vertex>\nvObjPos = position; vObjNrm = normal;" + (stub ? " vDens = density;" : "");
  const vertPars = VERT_PARS + (stub ? "\nattribute float density; varying float vDens;" : "");

  // ---- fragment: declarations ----
  let pars = `
varying vec3 vObjPos; varying vec3 vObjNrm;
uniform vec3 uRimColor; uniform float uRimPower; uniform float uRimStrength;
uniform float uEnvSpec; uniform vec3 uEnvDiff; uniform float uSat; uniform float uFloor; uniform float uSheenTint;
uniform float uSSSWrap; uniform vec3 uSSSColor;
vec3 gSSS = vec3(1.0);
${PERTURB}`;
  if (useFbm) pars += "\nuniform sampler2D tDetail; uniform float uDetailScale; uniform float uDetailBump; uniform float uDetailAlbedo;";
  if (useWash) pars += "\nuniform float uWashScale; uniform float uWash;";
  if (usePores) pars += "\nuniform float uPoreScale; uniform float uPoreBump;";
  if (stub) pars += "\nvarying float vDens; uniform vec3 uStubHair; uniform float uStubK; uniform float uStubScale; uniform float uStubBump; uniform float uStubSkin;" + (useStubTex ? " uniform sampler2D tStub;" : "");
  if (useGrain) pars += "\nuniform sampler2D tGrain; uniform float uGrainScale; uniform float uGrainBump; uniform float uGrainTone; uniform float uGrainRough;";
  if (useTwill) pars += "\nuniform sampler2D tTwill; uniform float uTwillScale; uniform float uTwillBump; uniform float uTwillTone;";
  if (rimOcc) pars += "\nuniform float uRimOcc;";
  if (useKnit) pars += "\nuniform sampler2D tKnit; uniform float uKnitScale; uniform float uKnitBump; uniform float uKnitTone;";
  if (usePrint) pars += "\nuniform sampler2D tPrint; uniform float uPrintScale; uniform vec3 uPrintColor; uniform float uPrintAmount;";
  if (lips) pars += "\nuniform vec3 uLipC; uniform vec3 uLipR; uniform float uLipGloss; uniform float uLipRatio; float gLip = 0.0;";
  if (adapt) pars += "\nuniform vec3 uSheenDark; uniform vec3 uSheenLight; uniform vec3 uSSSDark; uniform vec3 uSSSLight; uniform vec3 uRimDark; uniform vec3 uRimLight; uniform float uLightSat; uniform float uLightCoat; uniform vec3 uDarkSpec;";

  // ---- fragment: albedo stage (right after color_fragment) ----
  let albedo = "#include <color_fragment>\n";
  if (useTri) albedo += `
  vec3 cN = normalize(vObjNrm);
  vec3 cW = pow(abs(cN), vec3(4.0)); cW /= (cW.x + cW.y + cW.z + 1e-5);
  float cFoot = length(fwidth(vObjPos)) * 0.7;   // object-space metres covered by one pixel (anti-aliasing of every detail layer)
`;
  if (o.floor > 0) albedo += "  diffuseColor.rgb = max(diffuseColor.rgb, vec3(uFloor));\n";
  if (o.sat !== 1) albedo += `  { float l0 = dot(diffuseColor.rgb, ${GLSL_LUMA}); diffuseColor.rgb = max(mix(vec3(l0), diffuseColor.rgb, uSat), 0.0); }\n`;
  if (useWash) albedo += `  {
    // stone wash: patches where the dye has worn away (lighter, a little desaturated), dye pooling in between. Lightness only: the baked fades stay.
    float wn = triTex(tDetail, vObjPos * uWashScale * vec3(1.0, 0.5, 1.0), cW).r;   // streaks follow the warp (vertical)
    vec3 wc = diffuseColor.rgb; float wl = dot(wc, ${GLSL_LUMA});
    vec3 faded = mix(wc, vec3(wl), 0.3) * 1.34 + vec3(0.008, 0.011, 0.014);
    diffuseColor.rgb = mix(wc, faded, smoothstep(0.46, 0.82, wn) * uWash);
    diffuseColor.rgb *= 1.0 - 0.1 * (1.0 - smoothstep(0.2, 0.44, wn)) * uWash;
  }
`;
  if (useGrain) albedo += `  vec3 cGrain = triTex(tGrain, vObjPos * uGrainScale, cW);
  float cGrainFade = 1.0 - smoothstep(0.25, 0.6, cFoot * uGrainScale * ${GRAIN_CELLS}.0);   // grain cells per pixel
  diffuseColor.rgb *= 1.0 + (cGrain.g - 0.5) * uGrainTone * cGrainFade - (1.0 - cGrain.b) * 0.1 * cGrainFade;
`;
  if (useTwill) albedo += `  vec3 cTwill = triTexO(tTwill, vObjPos * uTwillScale, cN, cW);
  float cTwillFade = 1.0 - smoothstep(0.22, 0.5, cFoot * uTwillScale * ${TWILL_THREADS}.0);   // threads per pixel
  diffuseColor.rgb *= 1.0 + (mix(${twillMean}, cTwill.g, cTwillFade) - ${twillMean}) * uTwillTone + (cTwill.b - 0.5) * 0.1 * cTwillFade;
`;
  if (useKnit) albedo += `  vec3 cKnit = triTexO(tKnit, vObjPos * uKnitScale * vec3(1.0, 1.25, 1.0), cN, cW);
  float cKnitFade = 1.0 - smoothstep(0.2, 0.45, cFoot * uKnitScale * ${KNIT_COLS}.0);   // stitches per pixel
  diffuseColor.rgb *= 1.0 - (mix(${knitMean}, cKnit.g, cKnitFade) - ${knitMean}) * uKnitTone + (cKnit.b - 0.5) * 0.06 * cKnitFade;
`;
  if (usePrint) albedo += `  {
    float pd = triTex(tPrint, vObjPos * uPrintScale, cW).r;
    float pf = 1.0 - smoothstep(0.3, 0.6, cFoot * uPrintScale * 2.0);   // dots per pixel: far away the print is its average tint
    float pl = dot(diffuseColor.rgb, ${GLSL_LUMA});
    diffuseColor.rgb = mix(diffuseColor.rgb, uPrintColor * pl * 1.6, mix(${printMean}, pd, pf) * uPrintAmount * smoothstep(0.3, 0.55, pl));   // light lining only (not the denim roll)
  }
`;
  if (stub) {
    // the vertex colour holds the skin under the beard, vDens the hair density. Far: the average tone (Poisson coverage of the hairs); near: each
    // hair whose id is below the local density is drawn in the hair colour over the (slightly shadowed) skin, faded in by pixel footprint.
    albedo += `  float cDens = clamp(vDens, 0.0, 1.0);
  vec3 cSkinU = diffuseColor.rgb * uStubSkin;
  float cCover = 1.0 - exp(-uStubK * cDens);
`;
    if (useStubTex) albedo += `  vec3 cStub = triTex(tStub, vObjPos * uStubScale, cW);
  float cStubFade = 1.0 - smoothstep(0.6, 1.6, cFoot * uStubScale * ${STUBBLE_HAIRS}.0);   // hair spacings per pixel
  float cHairM = cStub.g * (1.0 - smoothstep(cDens - 0.06, cDens + 0.02, cStub.b));
  diffuseColor.rgb = mix(mix(cSkinU, uStubHair, cCover), mix(cSkinU, uStubHair * (0.75 + 0.5 * cStub.r), cHairM), cStubFade);
`;
    else albedo += "  diffuseColor.rgb = mix(cSkinU, uStubHair, cCover);\n";
  }
  if (legacyAlbedo) albedo += "  diffuseColor.rgb *= 1.0 + (triTex(tDetail, vObjPos * uDetailScale * 0.5, cW).r - 0.5) * uDetailAlbedo;\n";
  if (adapt) albedo += `  float cDark = 1.0 - smoothstep(0.012, 0.075, dot(diffuseColor.rgb, ${GLSL_LUMA}));   // near-black hair (1) .. blond / light hair (0)
  gSSS = mix(uSSSLight, uSSSDark, cDark);
  { float hl = dot(diffuseColor.rgb, ${GLSL_LUMA}); diffuseColor.rgb = max(mix(vec3(hl), diffuseColor.rgb, mix(uLightSat, 1.0, cDark)), 0.0); }   // blond reads golden, black stays untouched
`;
  else albedo += "  gSSS = uSSSColor;\n";
  if (lips) albedo += `  {
    vec3 lq = (vObjPos - uLipC) / uLipR;
    float ratio = diffuseColor.r / max(diffuseColor.g, 1e-4);
    gLip = (1.0 - smoothstep(0.7, 1.0, length(lq))) * smoothstep(uLipRatio * 1.18, uLipRatio * 1.42, ratio);
  }
`;

  // ---- fragment: roughness stage ----
  let roughness = useGrain ? "#include <roughnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor + (1.0 - cGrain.b) * uGrainRough, 0.045, 1.0);   // creases hold dust and dull the coat" : null;
  if (lips) roughness = (roughness || "#include <roughnessmap_fragment>") + "\n  roughnessFactor = mix(roughnessFactor, 0.34, gLip * uLipGloss);   // moist lips";

  // ---- fragment: normal stage ----
  let normalStage = "#include <normal_fragment_maps>\n";
  if (legacyBump || useGrain || useTwill || usePores || useKnit || useStubTex) {
    normalStage += "  {\n    vec2 dHn = vec2(0.0);   // distance-independent slopes (height per cell/thread length), faded by footprint\n";
    if (useGrain) normalStage += `    dHn += vec2(dFdx(cGrain.r), dFdy(cGrain.r)) * (uGrainBump * cGrainFade / max(cFoot * uGrainScale * ${GRAIN_CELLS}.0, 1e-5));\n`;
    if (useTwill) normalStage += `    dHn += vec2(dFdx(cTwill.r), dFdy(cTwill.r)) * (uTwillBump * cTwillFade / max(cFoot * uTwillScale * ${TWILL_THREADS}.0, 1e-5));\n`;
    if (useKnit) normalStage += `    dHn += vec2(dFdx(cKnit.r), dFdy(cKnit.r)) * (uKnitBump * cKnitFade / max(cFoot * uKnitScale * ${KNIT_COLS}.0, 1e-5));\n`;
    if (useStubTex) normalStage += `    { float sh = cStub.r * (1.0 - smoothstep(cDens - 0.06, cDens + 0.02, cStub.b)); dHn += vec2(dFdx(sh), dFdy(sh)) * (uStubBump * cStubFade / max(cFoot * uStubScale * ${STUBBLE_HAIRS}.0, 1e-5)); }\n`;
    if (usePores) normalStage += `    {
      float ph = triTex(tDetail, vObjPos * uPoreScale, cW).r;
      float pf = 1.0 - smoothstep(0.3, 0.75, cFoot * uPoreScale * 64.0);   // finest fbm cells per pixel
      dHn += vec2(dFdx(ph), dFdy(ph)) * (uPoreBump * pf / max(cFoot * uPoreScale * 64.0, 1e-5));
    }
`;
    normalStage += "    dHn *= min(1.0, 1.4 / max(length(dHn), 1e-5));\n";
    if (legacyBump) normalStage += "    float dh = triTex(tDetail, vObjPos * uDetailScale, cW).r;\n    dHn += vec2(dFdx(dh), dFdy(dh)) * uDetailBump;\n";
    normalStage += "    normal = perturbDetail(-vViewPosition, normal, dHn, faceDirection);\n  }\n";
  }

  // ---- fragment: material stage (sheen colour) ----
  let physicalStage = "#include <lights_physical_fragment>\n#ifdef USE_SHEEN\n";
  if (adapt) physicalStage += "  material.sheenColor = mix(uSheenLight, uSheenDark, cDark) * material.sheenColor;\n";
  if (o.sheenTint > 0) physicalStage += "  material.sheenColor *= mix(vec3(1.0), diffuseColor.rgb / max(max(diffuseColor.r, diffuseColor.g), max(diffuseColor.b, 1e-3)), uSheenTint);\n";
  physicalStage += "#endif";
  // near-black hair: cool the specular response (a warm sun on a dim dielectric band reads as brown), blond keeps the warm light
  if (adapt) physicalStage += "\n  material.specularColor *= mix(vec3(1.0), uDarkSpec, cDark);\n#ifdef USE_CLEARCOAT\n  material.clearcoat *= mix(uLightCoat, 1.0, cDark);\n  material.clearcoatF0 *= mix(vec3(1.0), uDarkSpec, cDark);\n#endif";
  if (lips) physicalStage += "\n  material.specularColor *= 1.0 + 1.8 * gLip * uLipGloss; material.specularF90 = mix(material.specularF90, 1.0, gLip * uLipGloss);";
  const hasPhysicalStage = adapt || o.sheenTint > 0 || !!lips;

  // ---- fragment: environment stage ----
  const envStage = `#include <lights_fragment_maps>
#if defined( RE_IndirectSpecular )
  radiance *= uEnvSpec; clearcoatRadiance *= uEnvSpec;
#endif
#if defined( RE_IndirectDiffuse )
  iblIrradiance *= uEnvDiff;
#endif`;

  // ---- fragment: rim ----
  const rimColor = adapt ? "mix(uRimLight, uRimDark, cDark)" : "uRimColor";
  const rimStage = `#include <emissivemap_fragment>
  if (uRimStrength > 0.0) totalEmissiveRadiance += ${rimColor} * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), uRimPower) * uRimStrength${rimOcc ? ` * pow(clamp(dot(diffuseColor.rgb, ${GLSL_LUMA}) / uRimOcc, 0.0, 1.0), 2.0)` : ""};`;

  const sssTarget = "reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );";
  const signature = hash32([vertPars, vertexHook, pars, albedo, roughness, normalStage, physicalStage, envStage, rimStage, sss ? "sss" : "", hasPhysicalStage ? "ps" : ""].join("|"));

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + vertPars)
      .replace("#include <begin_vertex>", vertexHook);
    let physical = THREE.ShaderChunk.lights_physical_pars_fragment;
    if (sss) {
      if (!physical.includes(sssTarget)) console.warn("character-core: three's physical lighting chunk changed, the subsurface wrap is disabled");
      physical = physical.replace(
        sssTarget,
        `{
          float wrapNL = saturate((dot(geometryNormal, directLight.direction) + uSSSWrap) / (1.0 + uSSSWrap));
          vec3 wrapIrr = max(wrapNL - dotNL, 0.0) * directLight.color * gSSS;
          reflectedLight.directDiffuse += (irradiance + wrapIrr) * diffuseBRDF * ( 1.0 - F );
        }`
      );
    }
    let fs = shader.fragmentShader
      .replace("#include <lights_physical_pars_fragment>", physical)
      .replace("#include <common>", "#include <common>\n" + pars)
      .replace("#include <color_fragment>", albedo)
      .replace("#include <normal_fragment_maps>", normalStage)
      .replace("#include <lights_fragment_maps>", envStage)
      .replace("#include <emissivemap_fragment>", rimStage);
    if (roughness) fs = fs.replace("#include <roughnessmap_fragment>", roughness);
    if (hasPhysicalStage) fs = fs.replace("#include <lights_physical_fragment>", physicalStage);
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => "character-" + o.key + "-d" + detail + "-" + signature;
  material.userData.uniforms = uniforms;
  material.userData.tier = detail === 0 ? "low" : detail === 1 ? "medium" : "high";
  return material;
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const mixHex = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);

// Skin, art direction v2: smooth painted-looking skin. A wrapped diffuse with a warm red-orange terminator (cheap subsurface scattering),
// a faint sheen at grazing angles and a soft fresnel rim.
//   matte 0: the original semi-satin look (warm rim, small clearcoat).
//   matte 1: MATTE skin: roughness ~0.7, specularIntensity ~0.3 (low F0 AND low grazing reflection: no plastic highlight, no grey veil on deep tones),
//            no clearcoat lobe at all, a faint COOL rim, saturation +9 % and a warm ambient tint so deep brown stays rich, and a very subtle
//            pore layer that only exists at close range.
//   depth 0..1: how deep the skin tone is (from the manifest's style.skin). The richness terms of the matte finish (saturation boost, warm
//            ambient tint, red-orange terminator) are calibrated for deep brown skin and are scaled by it, so lighter skin does not turn orange.
// realism kit (opt-in): rimRef = linear luminance of the base skin colour (occlusion-aware rim), lips = manifest style.lips (lip gloss).
export function skinMaterial({ matte = 0, tier = "high", lid = false, depth = 1, rimRef = 0, lips = null } = {}) {
  const k = clamp01(matte), detail = detailOf(tier), kd = k * clamp01(depth);
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, metalness: 0, name: lid ? "lid" : "skin",
    roughness: lid ? lerp(0.5, 0.68, k) : lerp(0.6, 0.7, k),
    clearcoat: lid ? (k >= 0.5 ? 0 : 0.1 * (1 - 2 * k)) : (k >= 0.5 ? 0 : 0.04 * (1 - 2 * k)), clearcoatRoughness: 0.5,
    sheen: lid ? lerp(0.4, 0.15, k) : lerp(0.6, 0.2, k),
    sheenColor: lid ? mixHex(0xffd7c0, 0xe6b49a, k) : mixHex(0xffc8a8, 0xe0ac92, k), sheenRoughness: lerp(0.5, 0.72, k),
    specularIntensity: lerp(1, 0.3, k)
  });
  if (lid) {
    return patchCharacterMaterial(m, {
      detailScale: 95, detailBump: lerp(0.25, 0.08, k), sss: { wrap: 0.5, color: 0xff6a4a }, detail,
      env: { spec: lerp(1, 0.6, k) }, sat: 1 + 0.08 * kd, key: "lid"
    });
  }
  return patchCharacterMaterial(m, {
    detailScale: 60, detailBump: lerp(0.05, 0, k), detailAlbedo: 0.0, detail,
    sss: { wrap: lerp(0.5, 0.56, k), color: mixHex(0xc06c5c, 0xc2553c, kd) },
    rim: { color: mixHex(0xf0a888, 0x8aaee0, k), power: lerp(3.2, 3.6, k), strength: lerp(0.08, 0.07, k) },
    env: { spec: lerp(1, 0.55, k), diff: [lerp(1, 1.04, kd), lerp(1, 0.93, kd), lerp(1, 0.86, kd)] },
    sat: 1 + 0.09 * kd,
    pores: k > 0.01 ? { scale: 11, bump: 0.4 * k } : null,
    rimOcc: rimRef, lips,
    key: (k > 0.01 ? "skin-matte" : "skin") + (rimRef ? "-ro" : "") + (lips ? "-lips" : "")
  });
}

export function clothMaterial({ roughness = 0.9, detailScale = 120, bump = 1.2, sheen = 0.12, tier = "high" } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness, metalness: 0, sheen, sheenColor: new THREE.Color(0x8a8a8a), sheenRoughness: 0.9, name: "cloth"
  });
  return patchCharacterMaterial(m, { detailScale, detailBump: bump, detailAlbedo: 0.12, detail: detailOf(tier), key: "cloth" });
}

// Hair, art direction v2: clean and glossy (sculpted clumps, no strands). The sheen / terminator / rim colours follow the vertex colour:
//   near-black hair: neutral (grey sheen, faint neutral rim and wrap, almost neutral specular) with a narrow clearcoat highlight band, so
//                    black stays black: a warm chestnut sheen + copper rim read brown, a blue-tinted one read navy;
//   blond / light hair: warm golden sheen and rim, a golden glow on the terminator.
export function hairMaterial({ roughness = 0.45, clearcoat = 0.28, tier = "high" } = {}) {
  const detail = detailOf(tier);
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness, metalness: 0, clearcoat: detail === 0 ? 0 : clearcoat, clearcoatRoughness: 0.24,
    sheen: 0.5, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.42,
    specularColor: new THREE.Color(1.0, 0.97, 0.94), specularIntensity: 1, name: "hair"
  });
  return patchCharacterMaterial(m, {
    detailScale: 40, detailBump: 0.04, detailAlbedo: 0.0, detail,
    sss: { wrap: 0.2, color: 0x6a4030 },
    rim: { color: 0xe0a070, power: 3.0, strength: 0.1 },
    adapt: {
      dark: { sheen: 0x686a70, sss: 0x6c6a6c, rim: 0x9ea4b0 },
      light: { sheen: 0xffd48c, sss: 0xc88a3c, rim: 0xffd890 },
      lightSat: 1.16, lightCoat: 1.4, darkSpec: [0.95, 0.97, 1.02]
    },
    env: { spec: 1.1 },
    key: "hair"
  });
}

export function plainMaterial({ roughness = 0.6, metalness = 0, clearcoat = 0, tier = "high" } = {}) {
  return patchCharacterMaterial(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness, metalness, clearcoat: detailOf(tier) === 0 ? 0 : clearcoat, clearcoatRoughness: 0.3, name: "plain" }), { detailScale: 80, detailBump: 0.3, detail: detailOf(tier), key: "plain" });
}

// Glossy leather (jackets, belts, straps): a smooth clearcoat over a grained base. The grain bump only perturbs the base layer (three keeps the
// clearcoat on the geometric normal), so the coat's highlight stays smooth on the fold crests while the hide shows large pebble grain at close range.
// Vertex colour drives red or black. Red keeps its chroma (a touch of saturation vs the cool shop ambient); black keeps its depth (low base F0,
// the gloss comes from the coat).
export function leatherMaterial({ roughness = 0.3, clearcoat = 0.6, tier = "high" } = {}) {
  const detail = detailOf(tier);
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness, metalness: 0, clearcoat: detail === 0 ? Math.min(clearcoat, 0.5) : clearcoat, clearcoatRoughness: 0.15,
    sheen: 0, specularIntensity: 0.55, name: "leather"
  });
  return patchCharacterMaterial(m, {
    detail, detailBump: 0, grain: { scale: 18, bump: 0.04, tone: 0.06, rough: 0.2 },
    rim: { color: 0xaec4ff, power: 3.2, strength: 0.03 },
    env: { spec: 1.0, diff: [1, 0.97, 0.95] }, sat: 1.07, key: "leather"
  });
}

// Denim: matte twill. Diagonal 3/1 twill bump + lighter weft flecks (close range, fade out by footprint), roughness ~0.88, almost no sheen, and a
// stone-wash lightness breakup (low frequency, so it stays visible at shop distance) on top of the baked fades.
export function denimMaterial({ tier = "high" } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.88, metalness: 0, sheen: 0.04, sheenColor: new THREE.Color(0x8fa4c4), sheenRoughness: 0.9, specularIntensity: 0.5, name: "denim"
  });
  return patchCharacterMaterial(m, {
    detail: detailOf(tier), detailBump: 0, twill: { scale: 26, bump: 0.14, tone: 0.2 }, wash: { scale: 1.6, amount: 0.38 },
    sss: { wrap: 0.18, color: 0xe6e2f0 }, env: { spec: 0.6 }, key: "denim"
  });
}

// Nylon (quilted down vest, windbreakers): smooth satin. The quilting is geometry, so no bump at all. Roughness ~0.34, a satin sheen tinted with the
// dye colour (orange stays orange, not a white veil), a little clearcoat on medium/high.
export function nylonMaterial({ tier = "high" } = {}) {
  const detail = detailOf(tier);
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.34, metalness: 0, clearcoat: detail === 0 ? 0 : 0.12, clearcoatRoughness: 0.3,
    sheen: 0.3, sheenColor: new THREE.Color(0xffe4c4), sheenRoughness: 0.36, specularIntensity: 0.7, name: "nylon"
  });
  return patchCharacterMaterial(m, {
    detail, detailBump: 0, sss: { wrap: 0.2, color: 0xffd6a8 }, sheenTint: 0.85, env: { spec: 0.95 }, sat: 1.04, key: "nylon"
  });
}

// Metal trims (buckles, snaps, studs, zips, earrings): the vertex colour is the reflectance tint (gold / silver / black). Strong image-based
// reflection (the shop runs the environment at ~0.36, which would make a smooth metal a dark blob) and a reflectance floor so black metal still
// catches the windows.
export function metalMaterial({ tier = "high" } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.92, name: "metal" });
  return patchCharacterMaterial(m, { detail: detailOf(tier), detailBump: 0, env: { spec: 2.0, diff: [1, 1, 1] }, floor: 0.07, key: "metal" });
}

// Soft cloth (hoodie, tee): large-scale soft shading, velvety sheen at the edges, no visible weave.
export function softClothMaterial({ roughness = 0.86, sheenColor = 0x9fb2cc, tier = "high" } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness, metalness: 0, sheen: 0.4, sheenColor: new THREE.Color(sheenColor), sheenRoughness: 0.75, name: "soft" });
  return patchCharacterMaterial(m, { detailScale: 30, detailBump: 0.35, detailAlbedo: 0.04, sss: { wrap: 0.25, color: 0x6a86b8 }, rim: { color: 0x9ab6e8, power: 2.6, strength: 0.14 }, detail: detailOf(tier), key: "soft" });
}

// Knit (chunky wool sweaters): very rough, a fuzzy sheen halo (wool fibres), stitch columns (bump + darker valleys) at close range, faded out by
// pixel footprint at shop distance so nothing shimmers; the stripes are vertex colours.
export function knitMaterial({ tier = "high" } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.96, metalness: 0, sheen: 0.55, sheenColor: new THREE.Color(0xc8ccd8), sheenRoughness: 0.82, specularIntensity: 0.35, name: "knit"
  });
  return patchCharacterMaterial(m, {
    detail: detailOf(tier), detailBump: 0, knit: { scale: 40, bump: 0.22, tone: 0.45 }, sss: { wrap: 0.3, color: 0xb8c4e0 }, sheenTint: 0.6,
    env: { spec: 0.5 }, key: "knit"
  });
}
// Wool cloth (the flat cap): felted, matte, a soft sheen at grazing angles, a fine fibre bump at close range.
export function woolMaterial({ tier = "high" } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.94, metalness: 0, sheen: 0.45, sheenColor: new THREE.Color(0xb8c2d8), sheenRoughness: 0.8, specularIntensity: 0.4, name: "wool" });
  return patchCharacterMaterial(m, { detailScale: 150, detailBump: 0.5, detailAlbedo: 0.06, detail: detailOf(tier), sheenTint: 0.5, env: { spec: 0.6 }, key: "wool" });
}
// Printed cotton lining (customer A's rolled cuffs): plain cloth with a small dot print drawn in the shader (a vertex-colour print aliased),
// faded to the print's average tint by pixel footprint.
export function liningMaterial({ tier = "high", color = 0x8a3a2e } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, sheen: 0.15, sheenColor: new THREE.Color(0xa0a0a0), sheenRoughness: 0.9, name: "lining" });
  return patchCharacterMaterial(m, { detailScale: 120, detailBump: 0.6, detail: detailOf(tier), print: { scale: 80, color, amount: 0.85 }, key: "lining" });
}

// Gingham cotton shirt: the check is drawn in the shader over a plain pale vertex colour (faded to its average tint by pixel footprint).
export function ginghamMaterial({ tier = "high", color = 0x5a7ee0 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, sheen: 0.2, sheenColor: new THREE.Color(0xb0c0e0), sheenRoughness: 0.85, name: "gingham" });
  return patchCharacterMaterial(m, { detailScale: 120, detailBump: 0.5, detail: detailOf(tier), print: { scale: 40, color, amount: 0.62, pattern: "check" }, key: "gingham" });
}

// Short beard / stubble (realism kit): the part's vertex colour is the skin under the beard and its density attribute the hair density
// (scripts/characters/realism.js beardPart). The shader draws short hairs (stubbleTexture) over the skin, as many as the density asks for, so the
// edge is sparse instead of a painted slab; far away the average tone. Matte: very rough, a faint neutral sheen (a black beard stays black), a
// fine hair bump at close range, drawn slightly in front of the skin (polygon offset) where its shell thins out over it.
// hair: sRGB [r, g, b] of the beard hair (manifest style.beard.hair).
export function beardMaterial({ tier = "high", hair = null } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.9, metalness: 0, sheen: 0.18, sheenColor: new THREE.Color(0x5a5c62), sheenRoughness: 0.6, specularIntensity: 0.18, name: "beard",
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4
  });
  const h = hair || [0.03, 0.026, 0.025];
  return patchCharacterMaterial(m, {
    detail: detailOf(tier), detailBump: 0, env: { spec: 0.3 }, sss: { wrap: 0.35, color: 0x8a3a2a },
    stubble: { hair: new THREE.Color().setRGB(h[0], h[1], h[2], THREE.SRGBColorSpace), scale: 110, bump: 0.55, skin: 0.82 }, key: "beard"
  });
}
// Woven webbing (suspender straps, belts of cloth): matte, a fine weave bump at close range only (no crumpled fbm relief).
export function webbingMaterial({ tier = "high" } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, sheen: 0.25, sheenColor: new THREE.Color(0xd0d0d0), sheenRoughness: 0.7, specularIntensity: 0.4, name: "webbing" });
  return patchCharacterMaterial(m, { detail: detailOf(tier), detailBump: 0, twill: { scale: 60, bump: 0.12, tone: 0.5 }, env: { spec: 0.6 }, key: "webbing" });
}

// Every factory takes ({ tier, skinMatte }) and returns a fresh material (materials are never shared between parts).
export const MATERIAL_FACTORY = {
  soft: (opts) => softClothMaterial({ tier: opts?.tier }),
  skin: (opts) => skinMaterial({ matte: opts?.skinMatte ?? 0, tier: opts?.tier, depth: opts?.skinDepth ?? 1, rimRef: opts?.skinRimRef ?? 0, lips: opts?.lips ?? null }),
  cloth: (opts) => clothMaterial({ tier: opts?.tier }),
  knit: (opts) => knitMaterial({ tier: opts?.tier }),
  wool: (opts) => woolMaterial({ tier: opts?.tier }),
  lining: (opts) => liningMaterial({ tier: opts?.tier }),
  gingham: (opts) => ginghamMaterial({ tier: opts?.tier }),
  beard: (opts) => beardMaterial({ tier: opts?.tier, hair: opts?.beard?.hair ?? null }),
  webbing: (opts) => webbingMaterial({ tier: opts?.tier }),
  denim: (opts) => denimMaterial({ tier: opts?.tier }),
  nylon: (opts) => nylonMaterial({ tier: opts?.tier }),
  metal: (opts) => metalMaterial({ tier: opts?.tier }),
  hair: (opts) => hairMaterial({ tier: opts?.tier, clearcoat: 0.28 * (opts?.hairGloss ?? 1), roughness: 0.45 + 0.25 * (1 - (opts?.hairGloss ?? 1)) }),
  fur: (opts) => hairMaterial({ roughness: 0.7, clearcoat: 0.03, tier: opts?.tier }),
  plain: (opts) => plainMaterial({ tier: opts?.tier }),
  shoe: (opts) => plainMaterial({ roughness: 0.46, clearcoat: 0.14, tier: opts?.tier }),
  leather: (opts) => leatherMaterial({ tier: opts?.tier })
};

export const MATERIAL_NAMES = Object.keys(MATERIAL_FACTORY);

/**
 * Builds the material for a baked part. Unknown, missing or misspelled names fall back to cloth (never undefined, never a throw, never invisible).
 */
export function createCharacterMaterial(name, opts = {}) {
  const key = typeof name === "string" ? name.trim().toLowerCase() : "";
  const factory = Object.hasOwn(MATERIAL_FACTORY, key) ? MATERIAL_FACTORY[key] : MATERIAL_FACTORY.cloth;
  try { return factory(opts); }
  catch (error) {
    console.warn(`character-core: material "${name}" failed to build, using cloth`, error);
    return MATERIAL_FACTORY.cloth(opts);
  }
}
