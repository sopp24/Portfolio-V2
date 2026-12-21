// The illustration renderer of the sprite bake (phase 9b, "2D hand-drawn paper cutouts"): turns a posed, rigged 3D character into a flat
// hand-drawn figure, the way a 2D animator would draw over a 3D layout.
//   1. colour pass: the character's toon material under ONE key light (upper left, fixed in camera space) and a flat ambient: flat cel fills
//      with one soft shadow tone. The vertex colours are posterised per part first (k-means), so baked AO gradients become flat paint while
//      stripes and prints survive. The shader's drawn face is switched off (the beard stays): the face is drawn in 2D (step 4).
//   2. info pass: per-part line id, view depth, view normal, the key's n.l, a head mask (float render target).
//   3. ink: lines stamped as discs on the boundaries found in the info pass: silhouette (bold), part boundaries and occlusion contours
//      (medium), creases (thin, hair clumps only by default). The weight swells on the shadow side and wavers slowly along the line, like a
//      brush; dark sepia, a little tinted by the local colour.
//   4. face: a 2D drawing (eyes = dark iris with two highlights and an upper lash line, brows, a tiny nose line, a small mouth, soft blush),
//      laid on the head surface (a height field of the head mesh, posed with the head bone) and clipped by the head mask: hair and hands
//      cover it, a turned head foreshortens it like a drawing. Variants (blink, mouth shapes) are re-drawn for the runtime patches.
//   5. supersampled down, then the paper: a cream border of constant width in metres with a darker hairline at its edge (paper thickness).
// Runs in the browser (scripts/sprites/sprite-bake.html) on a WebGL2 context.
import * as THREE from "three";

// phase 14 (the painted-film cast): a warm brown line (not black), the paper border down to a soft hairline of the same brown (the
// figures sit in the painted decor like drawn animation characters, not stickers), a cooler shadow tone, a warm rim on the lit edge
export const INK = [0.29, 0.18, 0.14];         // sRGB 0..1, the warm brown line
export const PAPER = [0.52, 0.38, 0.31];       // the hairline border: a lighter brown that melts into the line
export const PAPER_EDGE = [0.42, 0.29, 0.23];  // its outer edge
export const WARM_RIM = [1.0, 0.87, 0.68];     // the warm light caught on the lit edge (sRGB)

// ------------------------------------------------------------------------------------------------ small helpers
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const s2l = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const l2s = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
function hash2(x, y) { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const css = (c, a = 1) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ------------------------------------------------------------------------------------------------ materials
const INFO_VS = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
varying vec3 vN; varying float vZ;
void main() {
  #include <skinbase_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 mv = modelViewMatrix * vec4( transformed, 1.0 );
  vN = normalize( normalMatrix * objectNormal );
  vZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const INFO_FS = /* glsl */`
uniform float uId; uniform float uHead; uniform float uHair; uniform int uMode; uniform vec3 uLightV;
varying vec3 vN; varying float vZ;
void main() {
  vec3 n = normalize( vN );
  if ( uMode == 0 ) gl_FragColor = vec4( uId, vZ, n.x, n.y );
  else gl_FragColor = vec4( dot( n, uLightV ), n.z, uHead, uHair );
}`;
function infoMaterial(id, head, hair) {
  return new THREE.ShaderMaterial({
    vertexShader: INFO_VS, fragmentShader: INFO_FS,
    uniforms: { uId: { value: id }, uHead: { value: head ? 1 : 0 }, uHair: { value: hair ? 1 : 0 }, uMode: { value: 0 }, uLightV: { value: new THREE.Vector3() } }
  });
}

// The toon fragment code draws the face; the bake draws it in 2D instead: everything but the beard is switched off.
function stripDrawnFace(material) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace("if (uBlush.z > 0.0) {", "if (false) {")
      .replace("if (uNose.z > 0.0) {", "if (false) {")
      .replace("if (abs(q.y) < 0.03 && abs(q.x) < 0.032) col = toonEye", "if (false) col = toonEye")
      .replace("if (abs(h.y - uBrow.z) < 0.014) col = toonBrow", "if (false) col = toonBrow")
      .replace("if (abs(h.y - uMouth.x) < 0.016 && abs(h.x) < uMouth.y * 1.6) col = toonMouth", "if (false) col = toonMouth");
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => key() + "|sprite";
  material.needsUpdate = true;
}

// Posterise the vertex colours of each part: k-means in linear RGB (k <= 5), clusters closer than `merge` folded together. Baked AO and the
// painted fold gradients become flat paint, stripes / prints / two-tone parts keep their colours.
function posterise(geometry, { k = 5, merge = 0.045, keep = 0 } = {}) {
  const attr = geometry.attributes.color, a = attr.array, n = attr.count;
  if (!n) return;
  const lum = (i) => 0.2126 * a[i * 3] + 0.7152 * a[i * 3 + 1] + 0.0722 * a[i * 3 + 2];
  // seeds: spread along the luminance range
  const order = [...Array(n).keys()].sort((x, y) => lum(x) - lum(y));
  let C = [];
  for (let j = 0; j < k; j++) { const i = order[Math.min(n - 1, Math.floor((j + 0.5) / k * n))]; C.push([a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]); }
  const assign = new Int32Array(n);
  for (let it = 0; it < 12; it++) {
    const sum = C.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let j = 0; j < C.length; j++) {
        const dr = a[i * 3] - C[j][0], dg = a[i * 3 + 1] - C[j][1], db = a[i * 3 + 2] - C[j][2];
        const d = dr * dr * 0.3 + dg * dg * 0.5 + db * db * 0.2;
        if (d < bd) { bd = d; best = j; }
      }
      assign[i] = best;
      const s = sum[best]; s[0] += a[i * 3]; s[1] += a[i * 3 + 1]; s[2] += a[i * 3 + 2]; s[3]++;
    }
    C = C.map((c, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c));
  }
  // merge near clusters (in perceptual-ish sRGB distance), weighted by population
  const pop = new Array(C.length).fill(0);
  for (let i = 0; i < n; i++) pop[assign[i]]++;
  const target = C.map((_, j) => j);
  const srgb = C.map((c) => c.map(l2s));
  for (let x = 0; x < C.length; x++) for (let y = x + 1; y < C.length; y++) {
    const d = Math.hypot(srgb[x][0] - srgb[y][0], srgb[x][1] - srgb[y][1], srgb[x][2] - srgb[y][2]);
    if (d < merge) {
      const tx = target[x], ty = target[y];
      const big = pop[tx] >= pop[ty] ? tx : ty, small = big === tx ? ty : tx;
      for (let j = 0; j < target.length; j++) if (target[j] === small) target[j] = big;
    }
  }
  // the final colour of each cluster = the population-weighted mean of what merged into it
  const acc = C.map(() => [0, 0, 0, 0]);
  for (let j = 0; j < C.length; j++) { const t = target[j]; acc[t][0] += C[j][0] * pop[j]; acc[t][1] += C[j][1] * pop[j]; acc[t][2] += C[j][2] * pop[j]; acc[t][3] += pop[j]; }
  for (let i = 0; i < n; i++) {
    const t = target[assign[i]], s = acc[t];
    for (let c = 0; c < 3; c++) a[i * 3 + c] = a[i * 3 + c] * keep + (s[c] / s[3]) * (1 - keep);
  }
  attr.needsUpdate = true;
}

// ------------------------------------------------------------------------------------------------ the head surface (for the 2D face)
// A height field of the head part in head-local metres (origin = face.headC, +z forward): the front-most z per (x, y) cell.
function headHeightField(geometry, headC, HS, { x0 = -0.11, x1 = 0.11, y0 = -0.14, y1 = 0.12, cell = 0.0006 } = {}) {
  const W = Math.ceil((x1 - x0) / cell), H = Math.ceil((y1 - y0) / cell);
  const z = new Float32Array(W * H).fill(-1);
  const p = geometry.attributes.position.array, idx = geometry.index.array;
  const P = (i) => [(p[i * 3] - headC[0]) / HS, (p[i * 3 + 1] - headC[1]) / HS, (p[i * 3 + 2] - headC[2]) / HS];
  for (let t = 0; t < idx.length; t += 3) {
    const A = P(idx[t]), B = P(idx[t + 1]), C = P(idx[t + 2]);
    const ax = (A[0] - x0) / cell, ay = (A[1] - y0) / cell, bx = (B[0] - x0) / cell, by = (B[1] - y0) / cell, cx = (C[0] - x0) / cell, cy = (C[1] - y0) / cell;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxX = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const minY = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxY = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(den) < 1e-12) continue;
    for (let yy = minY; yy <= maxY; yy++) for (let xx = minX; xx <= maxX; xx++) {
      const px = xx + 0.5, py = yy + 0.5;
      const w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den, w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den, w2 = 1 - w0 - w1;
      if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
      const zz = w0 * A[2] + w1 * B[2] + w2 * C[2];
      const k = yy * W + xx;
      if (zz > z[k]) z[k] = zz;
    }
  }
  const at = (x, y) => {
    const fx = (x - x0) / cell - 0.5, fy = (y - y0) / cell - 0.5;
    const xi = Math.max(0, Math.min(W - 2, Math.floor(fx))), yi = Math.max(0, Math.min(H - 2, Math.floor(fy)));
    const u = clamp01(fx - xi), v = clamp01(fy - yi);
    const g = (i, j) => z[j * W + i];
    return g(xi, yi) * (1 - u) * (1 - v) + g(xi + 1, yi) * u * (1 - v) + g(xi, yi + 1) * (1 - u) * v + g(xi + 1, yi + 1) * u * v;
  };
  const normal = (x, y) => {
    const e = 0.002;
    const dx = (at(x + e, y) - at(x - e, y)) / (2 * e), dy = (at(x, y + e) - at(x, y - e)) / (2 * e);
    return new THREE.Vector3(-dx, -dy, 1).normalize();
  };
  return { at, normal };
}

// ------------------------------------------------------------------------------------------------ the bake context
/**
 * Creates the illustration renderer for one loaded character (src/scene/character.js Character built with merge: false, outline: false).
 * opts: { lineGroups: (partName, material) => line id (parts that share one never get a line between them), creaseParts: Set of part
 * names that get crease lines (hair), face: style of the drawn face (see drawFace), posterise: per-part options or false }.
 */
export function createIllustrator(renderer, character, opts = {}) {
  const c = character;
  const manifest = c.manifest;
  const scene = new THREE.Scene();
  scene.add(c.root);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 14);
  // the key light, fixed in camera space (upper left, a little in front), and a flat ambient: lit = albedo, shade = albedo x ~0.68
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  const amb = new THREE.AmbientLight(0xffffff, 0.98);
  scene.add(key, key.target, amb);
  const LIGHT_CAM = new THREE.Vector3(-0.62, 0.55, 0.56).normalize();

  // ---- materials
  const toon = c.material;
  stripDrawnFace(toon);
  const T = toon.userData.toon;
  T.uRamp.value.set(0.06, 0.05, -0.5, 0.0);           // terminator, softness, (no core shadow)
  T.uGain.value.set(0.9, 1.0, 0.0, 1.1);              // no golden rim, a little shadow saturation
  T.uShadeR.value.set(0.66, 0.68, 0.7, 0.025);        // the one shadow tone at ~0.67 of the lit tone, a hint of wobble
  T.uBend.value = 0.0;
  if (opts.form) T.uForm.value.x = opts.form;
  const parts = manifest.parts;
  const lineIds = new Map();
  let nextId = 2;
  const groupOf = opts.lineGroups || ((name, mat) => (mat === "skin" ? "skin" : name));
  const infoMats = new Map();
  for (const part of parts) {
    const g = groupOf(part.name, part.material);
    if (!lineIds.has(g)) lineIds.set(g, g === "skin" ? 1 : nextId++);
    const mesh = c.meshes[part.name];
    mesh.castShadow = mesh.receiveShadow = false;
    infoMats.set(mesh, infoMaterial(lineIds.get(g), part.name === "head", part.material === "hair" || part.material === "fur"));
    mesh.userData.partName = part.name;
    mesh.userData.toonMaterial = mesh.material;
    // phase 10: a garment pushed out a few millimetres along its normals (opts.inflate = { part: metres }): where an inner garment
    // pokes through it in a pose (customer B's cropped blazer over her high-waisted jeans, seen from the back), the outer one wins and its
    // hem stays the clean edge of its mesh instead of a ragged intersection line
    const grow = opts.inflate?.[part.name];
    if (grow) {
      const P = mesh.geometry.attributes.position, Nn = mesh.geometry.attributes.normal;
      for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) + Nn.getX(i) * grow, P.getY(i) + Nn.getY(i) * grow, P.getZ(i) + Nn.getZ(i) * grow);
      P.needsUpdate = true;
      mesh.geometry.computeBoundingSphere();
    }
    if (opts.posterise !== false) {
      // phase 11: flatter paint (fewer, broader colours per part; the knit keeps its bands)
      const po = (opts.posterise && opts.posterise[part.name]) || (part.material === "skin" ? { k: 2, merge: 0.1 } : part.material === "hair" ? { k: 3, merge: 0.1 }
        : part.material === "knit" ? { k: 8, merge: 0.06 } : { k: 4, merge: 0.1 });
      posterise(mesh.geometry, po);
    }
  }
  // the cel snap per line group, by material: denim / wool / leather / skin are flat paint (their mottling goes), knit / prints keep colours
  const SNAP = { denim: { k: 2, merge: 0.3 }, wool: { k: 2, merge: 0.12 }, leather: { k: 2, merge: 0.12 }, shoe: { k: 2, merge: 0.12 }, skin: { k: 4, merge: 0.1, ends: true },
    hair: { k: 3, merge: 0.09 }, cloth: { k: 3, merge: 0.1 }, soft: { k: 2, merge: 0.12 }, webbing: { k: 2, merge: 0.12 }, lining: { k: 4, merge: 0.08 }, ...(opts.snapMaterials || {}) };
  const groupMaterial = new Map();
  for (const part of parts) { const id = lineIds.get(groupOf(part.name, part.material)); if (!groupMaterial.has(id)) groupMaterial.set(id, part.material); }
  const snapOf = (id) => SNAP[groupMaterial.get(id)] || null;
  const creaseIds = new Set(parts.filter((p) => (opts.creaseParts ? opts.creaseParts.has(p.name) : p.material === "hair")).map((p) => lineIds.get(groupOf(p.name, p.material))));
  const props = [];        // extra meshes (a record sleeve, a CD case): drawn and inked like a part
  function addProp(mesh, boneName) {
    const id = nextId++;
    mesh.userData.toonMaterial = mesh.material;
    infoMats.set(mesh, infoMaterial(id, false, false));
    c.bones[boneName].add(mesh);
    props.push(mesh);
    return mesh;
  }

  // ---- head surface
  const F = manifest.face || null;
  const headMesh = c.meshes.head;
  const HS = F?.HS ?? 1, headC = F?.headC || [0, 1.665, 0.005];
  const hf = F ? headHeightField(headMesh.geometry, headC, HS) : null;
  const headBoneIndex = headMesh.skeleton.bones.findIndex((b) => b.name === "head");
  // the drawn face's colours, from the manifest (the 3D face's design): a darker iris than the 3D one (a 2D eye reads as one dark shape)
  const dark = (c, k) => c && c.map((v) => v * k);
  const faceDefaults = F ? {
    skin: manifest.style?.skin, iris: dark(F.eye.irisDark, 0.85), irisLo: dark(F.eye.irisColor, 0.85), lash: F.eye.lash, brow: F.brow?.color,
    blushColor: F.blush?.color, blush: F.blush?.k ? 0.32 : 0.16, flick: Math.max(0.0012, (F.eye.flick || 0) * 0.8)
  } : {};
  for (const k of Object.keys(faceDefaults)) if (faceDefaults[k] == null) delete faceDefaults[k];

  // ---- camera for a view
  function setView(phiDeg, rect) {
    const phi = THREE.MathUtils.degToRad(phiDeg);
    camera.position.set(Math.sin(phi) * 6, 0, Math.cos(phi) * 6);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.left = rect[0]; camera.right = rect[2]; camera.bottom = rect[1]; camera.top = rect[3];
    camera.near = 0.1; camera.far = 14;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    // the key in world space: fixed relative to the camera
    const L = LIGHT_CAM.clone().transformDirection(camera.matrixWorld);
    key.position.copy(L).multiplyScalar(5);
    key.target.position.set(0, 0, 0);
    key.target.updateMatrixWorld();
  }

  function setMaterials(mode) {
    c.root.traverse((o) => {
      if (!o.isMesh || !o.userData.toonMaterial) return;
      if (mode === "toon") o.material = o.userData.toonMaterial;
      else if (!infoMats.has(o)) return;
      else { const m = infoMats.get(o); m.uniforms.uMode.value = mode === "info0" ? 0 : 1; m.uniforms.uLightV.value.copy(LIGHT_CAM); o.material = m; }
    });
  }

  // ---- passes
  let rt = null;
  function passes(W, H, { colour = true } = {}) {
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    c.root.updateMatrixWorld(true);
    if (!rt || rt.width !== W || rt.height !== H) {
      rt?.dispose();
      rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    }
    const read = (mode) => {
      setMaterials(mode);
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      const buf = new Float32Array(W * H * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
      return buf;
    };
    // flip to top-down rows
    const flip = (src, stride) => {
      const out = new src.constructor(src.length), row = W * stride;
      for (let y = 0; y < H; y++) out.set(src.subarray((H - 1 - y) * row, (H - y) * row), y * row);
      return out;
    };
    const info0 = flip(read("info0"), 4);
    if (!colour) { renderer.setRenderTarget(null); setMaterials("toon"); return { info0 }; }
    const info1 = flip(read("info1"), 4);
    // colour (linear): the cel-lit pass, and the albedo (the same material lit everywhere: the terminator pushed round the back)
    const lit = flip(read("toon"), 4);
    const term = T.uRamp.value.x;
    T.uRamp.value.x = -4;
    const alb = flip(read("toon"), 4);
    T.uRamp.value.x = term;
    renderer.setRenderTarget(null);
    const col = celSnap(lit, alb, snapOf, groupBlur(alb, info0, W, H, Math.max(1, Math.round((opts.snap?.blur ?? 0.0035) * camPpm()))), info0, W, H, opts.snap || {});
    return { col, info0, info1 };
  }

  const camPpm = () => renderer.getSize(new THREE.Vector2()).x / (camera.right - camera.left);

  // ---- coverage bounds of a view (metres, camera space) at a coarse resolution
  function bounds(phiDeg, probe = [-1.1, -0.1, 1.1, 2.2], ppm = 60) {
    setView(phiDeg, probe);
    const W = Math.round((probe[2] - probe[0]) * ppm), H = Math.round((probe[3] - probe[1]) * ppm);
    const { info0 } = passes(W, H, { colour: false });
    let x0 = W, x1 = -1, y0 = H, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (info0[(y * W + x) * 4] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    return [probe[0] + x0 / ppm, probe[3] - (y1 + 1) / ppm, probe[0] + (x1 + 1) / ppm, probe[3] - y0 / ppm];
  }

  // ---- ink
  function inkLines(buf, W, H, ss, ppm, style) {
    const { info0, info1, col } = buf;
    const ink = new Float32Array(W * H);
    const tint = new Float32Array(W * H * 3);   // the local colour under the line (for the tint)
    const px = 1 / (ppm * ss);                  // metres per sample
    const rSil = style.sil * ss, rIn = style.inner * ss, rCr = style.crease * ss;
    const stamp = (x, y, r, i) => {
      const R = r + 1, xa = Math.max(0, Math.floor(x - R)), xb = Math.min(W - 1, Math.ceil(x + R)), ya = Math.max(0, Math.floor(y - R)), yb = Math.min(H - 1, Math.ceil(y + R));
      for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) {
        const d = Math.hypot(xx + 0.5 - x, yy + 0.5 - y);
        const a = clamp01(r - d + 0.5);
        const k = yy * W + xx;
        if (a > ink[k]) {
          ink[k] = a;
          tint[k * 3] = col[i * 4]; tint[k * 3 + 1] = col[i * 4 + 1]; tint[k * 3 + 2] = col[i * 4 + 2];
        }
      }
    };
    const weight = (i, x, y) => {
      const ndl = info1[i * 4];
      const shade = 1 - smooth(-0.1, 0.25, ndl);
      const n = vnoise(x / (26 * ss), y / (26 * ss));
      return (0.82 + 0.4 * shade) * (0.8 + 0.42 * n);
    };
    const covered = (i) => info0[i * 4] > 0.5;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        const ci = covered(i), cj = covered(j);
        const bx = x + 0.5 + dx * 0.5, by = y + 0.5 + dy * 0.5;
        if (ci !== cj) { const f = ci ? i : j; stamp(bx, by, rSil * weight(f, bx, by), f); continue; }
        if (!ci) continue;
        const idI = Math.round(info0[i * 4]), idJ = Math.round(info0[j * 4]);
        const zi = info0[i * 4 + 1], zj = info0[j * 4 + 1];
        const front = zi <= zj ? i : j;
        if (idI !== idJ) { stamp(bx, by, rIn * weight(front, bx, by), front); continue; }
        // occlusion contour inside one part: a depth step much larger than the surface slope explains
        const nzi = info1[i * 4 + 1], nzj = info1[j * 4 + 1];
        const nz = Math.max(0.08, Math.min(nzi, nzj));
        const slope = Math.min(6, Math.sqrt(Math.max(0, 1 - nz * nz)) / nz);
        if (Math.abs(zi - zj) > style.depthStep + px * slope * 2.5) { stamp(bx, by, rIn * weight(front, bx, by), front); continue; }
        if (rCr > 0 && creaseIds.has(idI)) {
          const ni = [info0[i * 4 + 2], info0[i * 4 + 3], nzi], nj = [info0[j * 4 + 2], info0[j * 4 + 3], nzj];
          const dot = ni[0] * nj[0] + ni[1] * nj[1] + ni[2] * nj[2];
          if (dot < style.creaseDot) stamp(bx, by, rCr * weight(front, bx, by), front);
        }
      }
    }
    return { ink, tint };
  }

  // ---- the drawn face
  const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _n = new THREE.Vector3();
  function headMatrix() {
    const sk = headMesh.skeleton;
    headMesh.updateMatrixWorld(true);
    return new THREE.Matrix4().copy(headMesh.matrixWorld).multiply(headMesh.bindMatrixInverse).multiply(sk.bones[headBoneIndex].matrixWorld)
      .multiply(sk.boneInverses[headBoneIndex]).multiply(headMesh.bindMatrix);
  }
  // head-local (x, y) on the face surface -> sample pixel (x, y), facing (0..1)
  function facePoint(M, x, y, W, H, lift = 0.0004) {
    const z = hf.at(x, y) + lift;
    _v.set(headC[0] + HS * x, headC[1] + HS * y, headC[2] + HS * z).applyMatrix4(M);
    const n = hf.normal(x, y);
    _n.copy(n).transformDirection(M);
    const toCam = new THREE.Vector3().subVectors(camera.position, _v).normalize();
    // ortho: the view direction is the camera's -z
    const viewDir = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld).negate();
    void toCam;
    const facing = _n.dot(viewDir);
    _v.project(camera);
    return { x: (_v.x * 0.5 + 0.5) * W, y: (1 - (_v.y * 0.5 + 0.5)) * H, facing };
  }

  function drawFace(ctx, W, H, faceState, style) {
    if (!F || !hf) return null;
    const M = headMatrix();
    const fs = { blink: 0, lids: 0, smile: 0.2, mouth: null, brow: 0, look: [0, 0], ...faceState };
    const E = F.eye, Br = F.brow, Mo = F.mouth, Bl = F.blush || {}, N = F.nose || {};
    const P = (x, y) => facePoint(M, x, y, W, H);
    // metres -> sample pixels at the face (for stroke widths)
    const a0 = P(0, E.c[1]), a1 = P(0.01, E.c[1]), a2 = P(0, E.c[1] + 0.01);
    const unit = Math.max(Math.hypot(a1.x - a0.x, a1.y - a0.y), Math.hypot(a2.x - a0.x, a2.y - a0.y)) / 0.01;
    const vis = (f) => smooth(0.12, 0.38, f);
    const boxes = { eyes: null, mouth: null };
    const grow = (key, pts, pad) => {
      for (const p of pts) {
        const b = boxes[key] || (boxes[key] = [Infinity, Infinity, -Infinity, -Infinity]);
        b[0] = Math.min(b[0], p.x - pad); b[1] = Math.min(b[1], p.y - pad); b[2] = Math.max(b[2], p.x + pad); b[3] = Math.max(b[3], p.y + pad);
      }
    };
    const poly = (pts) => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); };
    // a variable-width stroke (screen polygon)
    const vstroke = (pts, widths, color, alpha = 1) => {
      if (pts.length < 2) return;
      const L = [], R = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let tx = b.x - a.x, ty = b.y - a.y; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
        const w = widths[i] / 2;
        L.push({ x: pts[i].x - ty * w, y: pts[i].y + tx * w }); R.push({ x: pts[i].x + ty * w, y: pts[i].y - tx * w });
      }
      ctx.beginPath();
      L.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i].x, R[i].y);
      ctx.closePath();
      ctx.fillStyle = css(color, alpha);
      ctx.fill();
      // round caps
      for (const i of [0, pts.length - 1]) { ctx.beginPath(); ctx.arc(pts[i].x, pts[i].y, widths[i] / 2, 0, Math.PI * 2); ctx.fill(); }
    };
    const N_ = 18;
    const curve = (fn) => { const out = []; for (let i = 0; i <= N_; i++) out.push(fn(i / N_)); return out; };
    const lash = style.lash || E.lash || [0.08, 0.05, 0.05];
    const irisC = style.iris || [0.17, 0.1, 0.07], irisLo = style.irisLo || [0.36, 0.22, 0.14];
    const sclera = style.sclera || [0.99, 0.97, 0.93];
    const skin = style.skin || [0.9, 0.7, 0.55];
    const browC = style.brow || Br.color || [0.1, 0.07, 0.05];

    // ---- blush (under everything)
    if ((style.blush ?? 0.3) > 0) {
      for (const s of [-1, 1]) {
        const bx = s * (Bl.x ?? 0.036), by = (Bl.y ?? -0.021) - 0.002, r = (Bl.r ?? 0.012) * 1.25;
        const c0 = P(bx, by), cx = P(bx + r, by), cy = P(bx, by + r * 0.6);
        const f = vis(c0.facing);
        if (f <= 0) continue;
        ctx.save();
        ctx.setTransform(cx.x - c0.x, cx.y - c0.y, cy.x - c0.x, cy.y - c0.y, c0.x, c0.y);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        const bc = style.blushColor || [0.94, 0.52, 0.48];
        g.addColorStop(0, css(bc, (style.blush ?? 0.3) * f));
        g.addColorStop(0.55, css(bc, (style.blush ?? 0.3) * 0.55 * f));
        g.addColorStop(1, css(bc, 0));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
    // ---- nose: one small line on the shadow side (the character's left, +x: the key comes from the viewer's left)
    {
      const nx = (N.x ?? 0.0022) + 0.0015, ny = N.y ?? -0.03;
      const pts = [[nx + 0.0006, ny + 0.0075], [nx + 0.0016, ny + 0.0025], [nx + 0.0002, ny - 0.0004], [nx - 0.0026, ny - 0.0008]].map(([x, y]) => P(x, y));
      const f = vis(Math.min(pts[1].facing, pts[2].facing));
      if (f > 0) vstroke(pts, [0.2, 0.75, 0.75, 0.25].map((k) => k * 0.0009 * unit * style.weight), mixc(INK, skin, 0.45), f);
    }
    // ---- eyes
    const lidsK = clamp01(Math.max(fs.lids, fs.blink));
    for (const s of [-1, 1]) {
      const cx = s * E.c[0], cy = E.c[1];
      const A = [cx + s * E.inner[0], cy + E.inner[1]], B = [cx + s * E.outer[0], cy + E.outer[1]];
      const up = E.up * (style.eyeUp ?? 1.05), low = E.low * (style.eyeLow ?? 0.85);
      const lerp = (u) => [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u];
      const upper0 = (u) => { const p = lerp(u); return [p[0], p[1] + up * Math.sin(Math.PI * Math.pow(u, 0.9))]; };
      const closed = (u) => { const p = lerp(u); return [p[0], p[1] - up * 0.28 * Math.sin(Math.PI * u) - up * 0.1]; };
      const upper = (u) => { const a = upper0(u), b = closed(u); return [a[0] + (b[0] - a[0]) * lidsK, a[1] + (b[1] - a[1]) * lidsK]; };
      const lower = (u) => { const p = lerp(u); return [p[0], p[1] - low * Math.sin(Math.PI * Math.pow(u, 1.1))]; };
      const ctr = P(cx, cy);
      const f = vis(ctr.facing);
      if (f <= 0) continue;
      const U = curve((u) => P(...upper(u))), Lw = curve((u) => P(...lower(u)));
      grow("eyes", U.concat(Lw), 0.006 * unit);
      const browPad = P(cx, cy + 0.02); grow("eyes", [browPad], 0.002 * unit);
      if (fs.blink < 0.99) {
        // the white and the iris, clipped to the open eye
        ctx.save();
        poly(U.concat(Lw.slice().reverse())); ctx.closePath();
        ctx.fillStyle = css(sclera, f); ctx.fill();
        ctx.clip();
        const ix = cx + s * E.iris[2] + fs.look[0], iy = cy + E.iris[3] + up * 0.12 + fs.look[1];
        const rx = E.iris[0] * (style.irisScale ?? 1.08), ry = rx * (style.irisAspect ?? 1.28);
        const ic = P(ix, iy), irx = P(ix + rx, iy), iry = P(ix, iy + ry);
        ctx.save();
        ctx.setTransform(irx.x - ic.x, irx.y - ic.y, iry.x - ic.x, iry.y - ic.y, ic.x, ic.y);
        const g = ctx.createLinearGradient(0, -1, 0, 1);
        g.addColorStop(0, css(irisC, f)); g.addColorStop(0.55, css(irisC, f)); g.addColorStop(1, css(irisLo, f));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
        // highlights: a big one up towards the light, a small one below (always toward the viewer's left: the key's side)
        const hs = s * 0 - 1;   // screen-left in head-local x is -x for a front view
        ctx.fillStyle = css([1, 1, 1], f * 0.98);
        ctx.beginPath(); ctx.ellipse(hs * 0.32, -0.38, 0.3, 0.27, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = css([1, 1, 1], f * 0.8);
        ctx.beginPath(); ctx.ellipse(-hs * 0.36, 0.42, 0.13, 0.12, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.restore();
        // the lower lid: a short soft stroke towards the outer corner
        const lw = curve((u) => P(...lower(0.45 + 0.5 * u)));
        vstroke(lw, lw.map((_, i) => (0.25 + 0.6 * Math.sin(Math.PI * i / N_)) * E.lashW * 0.7 * unit * style.weight), mixc(lash, skin, 0.35), f * (style.lowerLid ?? 0.75));
      }
      // the upper lash line: the boldest stroke of the face, thicker towards the outer corner, with a small flick
      const lashW = E.lashW * (style.lashScale ?? 2.1) * unit * style.weight;
      const UL = fs.blink >= 0.99 ? curve((u) => P(...closed(u))) : U;
      const flickLen = (style.flick ?? 0.0025) * (1 - 0.5 * lidsK);
      const fl = P(B[0] + s * flickLen, B[1] + flickLen * (fs.blink >= 0.99 ? -0.1 : 0.15));
      const pts = UL.concat(flickLen > 0 ? [fl] : []);
      vstroke(pts, pts.map((_, i) => lashW * (i === pts.length - 1 && flickLen > 0 ? 0.25 : 0.45 + 0.75 * Math.pow(i / N_, 0.7))), lash, f);
      // a faint lid crease
      if ((style.crease ?? 0) > 0 && fs.blink < 0.99) {
        const cr = curve((u) => { const p = upper0(0.25 + 0.65 * u); return P(p[0], p[1] + up * 0.55); });
        vstroke(cr, cr.map((_, i) => lashW * 0.28 * Math.sin(Math.PI * i / N_)), mixc(lash, skin, 0.4), f * style.crease);
      }
    }
    // ---- brows
    for (const s of [-1, 1]) {
      const raise = fs.brow * 0.0022;
      const bp = (t) => [s * (Br.x0 + (Br.x1 - Br.x0) * t), Br.y + (style.browY ?? 0) + Br.arch * 4 * t * (1 - t) - Br.tilt * t + raise * (1 - 0.4 * t)];
      const pts = curve((t) => P(...bp(t)));
      const f = vis(pts[N_ >> 1].facing);
      if (f <= 0) continue;
      grow("eyes", pts, 0.003 * unit);
      vstroke(pts, pts.map((_, i) => { const t = i / N_; return (Br.w0 + (Br.w1 - Br.w0) * t) * 2 * (style.browScale ?? 0.9) * unit * Math.min(1, t / 0.12 + 0.35) * Math.min(1, (1 - t) / 0.15 + 0.2); }), browC, f);
    }
    // ---- mouth
    {
      const my = Mo.y, w = Mo.w * (style.mouthW ?? 0.78);
      const shape = fs.mouth;
      const ctr = P(0, my);
      const f = vis(ctr.facing);
      if (f > 0) {
        const mc = style.mouthLine || [0.33, 0.13, 0.11];
        const SH = { a: [0.8, 0.0078, 0], i: [0.95, 0.003, 1], u: [0.4, 0.0048, 0], e: [0.76, 0.0048, 1], o: [0.52, 0.0072, 0] };
        if (!shape || !SH[shape]) {
          const sm = fs.smile;
          const pts = curve((u) => { const x = (u * 2 - 1) * w; return P(x, my + 0.0016 * sm * (x / w) ** 2 - 0.0005 * sm); });
          grow("mouth", pts, 0.004 * unit);
          vstroke(pts, pts.map((_, i) => 0.00085 * (style.mouthWeight ?? 1) * unit * style.weight * (0.35 + 0.65 * Math.sin(Math.PI * i / N_))), mc, f);
          // a tiny lower-lip touch
          const lp = curve((u) => P((u * 2 - 1) * w * 0.32, my - 0.0042));
          vstroke(lp, lp.map((_, i) => 0.0006 * unit * Math.sin(Math.PI * i / N_)), style.lipTick || mixc(mc, skin, 0.55), f * 0.5);
        } else {
          // phase 10: mouthOpen / mouthOpenW scale the open shapes (the shopkeeper's read too small under his beard), teethAll shows the
          // upper teeth on every open shape, lipRim draws a soft light rim round the opening (it separates the mouth from a dark beard)
          const [kw, oh0, teeth0] = SH[shape];
          const oh = oh0 * (style.mouthOpen ?? 1), teeth = teeth0 || (style.teethAll && shape !== "u");
          const ow = w * kw * (style.mouthOpenW ?? 1);
          const top = (u) => { const x = (u * 2 - 1) * ow; return [x, my + 0.0007 - 0.0006 * (1 - (x / ow) ** 2)]; };
          const bot = (u) => { const x = (u * 2 - 1) * ow; const k = Math.sin(Math.PI * u); return [x, my + 0.0007 - oh * Math.pow(k, shape === "o" || shape === "u" ? 0.55 : 0.8)]; };
          const T_ = curve((u) => P(...top(u))), B_ = curve((u) => P(...bot(u)));
          grow("mouth", T_.concat(B_), 0.004 * unit);
          if (style.lipRim) {
            const rim = T_.concat(B_.slice().reverse(), [T_[0]]);
            vstroke(rim, rim.map(() => (style.lipRimW ?? 0.0022) * unit * style.weight), style.lipRim, f * (style.lipRimAlpha ?? 0.6));
          }
          const inner = style.mouthIn || [0.42, 0.13, 0.12];
          ctx.save();
          poly(T_.concat(B_.slice().reverse())); ctx.closePath();
          ctx.fillStyle = css(inner, f); ctx.fill();
          ctx.clip();
          // tongue
          const tc = P(0, my - oh * 0.95), tx = P(ow * 0.62, my - oh * 0.95), ty = P(0, my - oh * 0.95 + oh * 0.5);
          ctx.save(); ctx.setTransform(tx.x - tc.x, tx.y - tc.y, ty.x - tc.x, ty.y - tc.y, tc.x, tc.y);
          ctx.fillStyle = css(style.tongue || [0.86, 0.45, 0.42], f); ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
          if (teeth) {
            const tt = curve((u) => P(...top(u)));
            const tb = curve((u) => { const p = top(u); return P(p[0], p[1] - oh * 0.38); });
            poly(tt.concat(tb.reverse())); ctx.closePath(); ctx.fillStyle = css([0.99, 0.97, 0.94], f); ctx.fill();
          }
          ctx.restore();
          vstroke(T_, T_.map((_, i) => 0.0009 * unit * style.weight * (0.4 + 0.6 * Math.sin(Math.PI * i / N_))), mc, f);
          vstroke(B_, B_.map((_, i) => 0.0005 * unit * style.weight * Math.sin(Math.PI * i / N_)), mc, f * 0.8);
        }
      }
    }
    return boxes;
  }

  // ---- one frame
  /**
   * Draws the character as posed now, seen from `view` degrees (0 = front; + = the camera on the character's left), at `ppm` pixels per
   * metre. opts: { rect (metres, camera space: [x0, y0, x1, y1]; default = the coverage bounds + margin), ss (supersampling), face (state),
   * variants: { name: faceState } re-drawn for the runtime patches, style: line / face / paper style, crop: [x0, y0, x1, y1] (the hi bust:
   * drawn with a margin, cropped after) }.
   */
  function frame(view, ppm, o = {}) {
    const style = { sil: 0.98, inner: 0.55, crease: 0.38, creaseDot: 0.6, depthStep: 0.02, border: 0.0028, weight: 1, rim: 0.016, rimK: 0.42, ...(opts.style || {}), ...(o.style || {}) };
    const ss = o.ss || 3;
    const margin = style.border + 0.012;
    let rect = o.rect;
    if (!rect) {
      const b = bounds(view);
      rect = [b[0] - margin, b[1] - margin, b[2] + margin, b[3] + margin];
      // the hi bust: the full width, cut to a height band (drawn with a margin below, cropped after: the border stays continuous)
      if (o.cropY) { rect[1] = Math.max(rect[1], o.cropY[0] - 0.08); o = { ...o, crop: [rect[0], o.cropY[0], rect[2], Math.min(rect[3], o.cropY[1])] }; }
    }
    // snap to the pixel grid of this ppm (so every frame of the character shares one grid)
    rect = [Math.floor(rect[0] * ppm) / ppm, Math.floor(rect[1] * ppm) / ppm, Math.ceil(rect[2] * ppm) / ppm, Math.ceil(rect[3] * ppm) / ppm];
    const w = Math.round((rect[2] - rect[0]) * ppm), h = Math.round((rect[3] - rect[1]) * ppm);
    const W = w * ss, H = h * ss;
    setView(view, rect);
    const buf = passes(W, H);
    const { ink, tint } = inkLines(buf, W, H, ss, ppm, style);
    // the head mask (the face drawing is clipped to the head part's visible pixels)
    const headMask = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) headMask[i] = buf.info1[i * 4 + 2] > 0.5 && buf.info0[i * 4] > 0.5 ? 1 : 0;
    const faceStyle0 = { weight: 1, ...faceDefaults, ...(opts.face || {}), ...(o.faceStyle || {}) };
    // phase 12 (readable at shop distance): the smaller the drawing (ppm), the bolder the face: heavier lash lines and brows, slightly
    // larger eyes and irises, a heavier, wider mouth. 1 for the chat bust (hiPpm); ~1.3-1.45 for the shop frames. opts.bold = { ref, max }
    const B = { ref: 480, max: 1.5, ...(opts.bold || {}) };
    const bold = o.bold ?? clamp(Math.sqrt(B.ref / ppm), 1, B.max);
    const fsMul = (k, by, def) => (faceStyle0[k] ?? def) * (1 + (bold - 1) * by);
    const faceStyle = bold > 1.001 ? {
      ...faceStyle0, bold, weight: fsMul("weight", 1, 1), lashScale: fsMul("lashScale", 0.6, 2.1), browScale: fsMul("browScale", 1.2, 0.9),
      irisScale: fsMul("irisScale", 0.6, 1.08), eyeUp: fsMul("eyeUp", 0.8, 1.05), eyeLow: fsMul("eyeLow", 0.5, 0.85),
      mouthW: fsMul("mouthW", 0.5, 0.78), mouthOpenW: fsMul("mouthOpenW", 0.3, 1), mouthWeight: fsMul("mouthWeight", 0.5, 1),
      lowerLid: Math.min(1, fsMul("lowerLid", 0.6, 0.75))
    } : faceStyle0;
    // phase 14: the warm rim: a band just inside the silhouette, on the side the key lights (n.l), as if the shop's warm light caught it
    const rimA = new Float32Array(W * H);
    if (style.rimK > 0) {
      const outside = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) outside[i] = buf.info0[i * 4] > 0.5 ? 0 : 1;
      const dIn = distanceField(outside, W, H), rw = Math.max(1.5 * ss, style.rim * ppm * ss);
      for (let i = 0; i < W * H; i++) if (!outside[i]) rimA[i] = (1 - smooth(0, rw, dIn[i])) * smooth(0.2, 0.65, buf.info1[i * 4]) * style.rimK;
    }
    const composite = (faceState) => {
      // colour + face layer + ink at the supersampled size
      const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      const g = cv.getContext("2d");
      const layer = document.createElement("canvas"); layer.width = W; layer.height = H;
      const lg = layer.getContext("2d");
      const boxes = faceState ? drawFace(lg, W, H, faceState, faceStyle) : null;
      const face = lg.getImageData(0, 0, W, H).data;
      const img = g.createImageData(W, H), d = img.data, col = buf.col;
      for (let i = 0; i < W * H; i++) {
        let r = col[i * 4], gg = col[i * 4 + 1], b = col[i * 4 + 2], a = col[i * 4 + 3];
        const rk = rimA[i];
        if (rk > 0) { r += (WARM_RIM[0] * 255 - r) * rk; gg += (WARM_RIM[1] * 255 - gg) * rk; b += (WARM_RIM[2] * 255 - b) * rk; }
        const fa = (face[i * 4 + 3] / 255) * headMask[i];
        if (fa > 0) { r += (face[i * 4] - r) * fa; gg += (face[i * 4 + 1] - gg) * fa; b += (face[i * 4 + 2] - b) * fa; }
        const k = ink[i];
        if (k > 0) {
          // the ink, a little tinted by the local colour (darkened)
          const t = style.inkTint ?? 0.22;
          const ir = (INK[0] * (1 - t) + (tint[i * 3] / 255) * 0.45 * t) * 255, ig = (INK[1] * (1 - t) + (tint[i * 3 + 1] / 255) * 0.45 * t) * 255, ib = (INK[2] * (1 - t) + (tint[i * 3 + 2] / 255) * 0.45 * t) * 255;
          const ka = Math.max(a / 255, k);
          // ink over (premultiplied mix), coverage = union
          r = (r * (a / 255) * (1 - k) + ir * k) / ka; gg = (gg * (a / 255) * (1 - k) + ig * k) / ka; b = (b * (a / 255) * (1 - k) + ib * k) / ka;
          a = ka * 255;
        }
        d[i * 4] = r; d[i * 4 + 1] = gg; d[i * 4 + 2] = b; d[i * 4 + 3] = a;
      }
      return { img, boxes };
    };
    const finish = (img) => paperize(downsample(img.data, W, H, ss), w, h, style.border * ppm, style);
    const base = composite(o.face || {});
    const out = { view, ppm, rect, w, h, canvas: finish(base.img), patches: {} };
    // runtime patches: the eye region (blink) and the mouth region (shapes), in frame pixels, re-drawn with the variant face
    if (o.variants && base.boxes) {
      for (const [name, state] of Object.entries(o.variants)) {
        const key = name === "blink" ? "eyes" : "mouth";
        const box = base.boxes[key];
        if (!box) continue;
        const v = composite({ ...(o.face || {}), ...state });
        const vb = v.boxes?.[key];
        const bx = vb ? [Math.min(box[0], vb[0]), Math.min(box[1], vb[1]), Math.max(box[2], vb[2]), Math.max(box[3], vb[3])] : box;
        const px0 = Math.max(0, Math.floor(bx[0] / ss) - 1), py0 = Math.max(0, Math.floor(bx[1] / ss) - 1);
        const px1 = Math.min(w, Math.ceil(bx[2] / ss) + 1), py1 = Math.min(h, Math.ceil(bx[3] / ss) + 1);
        if (px1 <= px0 || py1 <= py0) continue;
        const full = finish(v.img);
        out.patches[name] = { x: px0, y: py0, w: px1 - px0, h: py1 - py0, canvas: crop(full, px0, py0, px1 - px0, py1 - py0) };
      }
    }
    if (o.crop) {
      // the hi bust: cut the frame down to the crop rect (metres)
      const cx0 = Math.max(0, Math.round((o.crop[0] - rect[0]) * ppm)), cy0 = Math.max(0, Math.round((rect[3] - o.crop[3]) * ppm));
      const cx1 = Math.min(w, Math.round((o.crop[2] - rect[0]) * ppm)), cy1 = Math.min(h, Math.round((rect[3] - o.crop[1]) * ppm));
      out.canvas = crop(out.canvas, cx0, cy0, cx1 - cx0, cy1 - cy0);
      for (const p of Object.values(out.patches)) { p.x -= cx0; p.y -= cy0; }
      out.rect = [rect[0] + cx0 / ppm, rect[3] - cy1 / ppm, rect[0] + cx1 / ppm, rect[3] - cy0 / ppm];
      out.w = cx1 - cx0; out.h = cy1 - cy0;
    }
    return out;
  }

  return { scene, camera, frame, bounds, addProp, setView, lineIds, headMatrix };
}

// ------------------------------------------------------------------------------------------------ 2D steps


// A box blur (two passes) that only averages pixels of the same line group: the triangle-stepped boundaries of the vertex colours (a stripe
// of the knit, the edge of a print) become smooth curves before the cel snap turns them back into crisp paint.
function groupBlur(src, info0, W, H, r) {
  const id = new Int32Array(W * H);
  for (let i = 0; i < W * H; i++) id[i] = info0[i * 4] > 0.5 ? Math.round(info0[i * 4]) : 0;
  let a = src, b = new Float32Array(src.length);
  for (let pass = 0; pass < 2; pass++) {
    // horizontal then vertical
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x, g = id[i];
        if (!g) { b[i * 4] = a[i * 4]; b[i * 4 + 1] = a[i * 4 + 1]; b[i * 4 + 2] = a[i * 4 + 2]; b[i * 4 + 3] = a[i * 4 + 3]; continue; }
        let r0 = 0, g0 = 0, b0 = 0, n = 0;
        for (let k = -r; k <= r; k++) {
          const xx = x + dx * k, yy = y + dy * k;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const j = yy * W + xx;
          if (id[j] !== g) continue;
          r0 += a[j * 4]; g0 += a[j * 4 + 1]; b0 += a[j * 4 + 2]; n++;
        }
        b[i * 4] = r0 / n; b[i * 4 + 1] = g0 / n; b[i * 4 + 2] = b0 / n; b[i * 4 + 3] = a[i * 4 + 3];
      }
      const t = a === src ? new Float32Array(src.length) : a; a = b; b = t;
    }
  }
  return a;
}

// Cel snap: the albedo of every line group is snapped to its few flat colours (k-means over its pixels), then re-lit by the cel pass's own
// light ratio (lit / albedo, per channel): the boundaries between colours (stripes, prints, a beard) become crisp paint, while the one soft
// shadow tone and its violet shift stay exactly as the toon shader drew them. Output: sRGB bytes, alpha = coverage.
function celSnap(lit, alb, snapOf, albBlur, info0, W, H, base = {}) {
  const out = new Uint8ClampedArray(W * H * 4);
  const groups = new Map();
  for (let i = 0; i < W * H; i++) {
    if (info0[i * 4] < 0.5) continue;
    const id = Math.round(info0[i * 4]);
    let g = groups.get(id);
    if (!g) groups.set(id, (g = []));
    g.push(i);
  }
  const toS = (i) => [l2s(Math.max(0, albBlur[i * 4])), l2s(Math.max(0, albBlur[i * 4 + 1])), l2s(Math.max(0, albBlur[i * 4 + 2]))];
  for (const [gid, idx] of groups) {
    const { k = 6, merge = 0.055, ends = false } = { ...base, ...(snapOf(gid) || {}) };
    // k-means on a sample of the group's albedo (sRGB)
    const step = Math.max(1, Math.floor(idx.length / 6000));
    const S = [];
    for (let j = 0; j < idx.length; j += step) S.push(toS(idx[j]));
    S.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]));
    const kk = Math.min(k, S.length);
    let C = [];
    // seeds along the luminance range; `ends`: from the 1st to the 99th percentile, so a small dark patch (a beard on a front face) keeps a colour
    const at = (j) => (ends && kk > 1 ? 0.01 + 0.98 * j / (kk - 1) : (j + 0.5) / kk);
    for (let j = 0; j < kk; j++) C.push(S[Math.min(S.length - 1, Math.floor(at(j) * S.length))].slice());
    const near = (p) => { let b = 0, bd = Infinity; for (let j = 0; j < C.length; j++) { const d = (p[0] - C[j][0]) ** 2 * 0.3 + (p[1] - C[j][1]) ** 2 * 0.5 + (p[2] - C[j][2]) ** 2 * 0.2; if (d < bd) { bd = d; b = j; } } return b; };
    for (let it = 0; it < 10; it++) {
      const acc = C.map(() => [0, 0, 0, 0]);
      for (const p of S) { const a = acc[near(p)]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++; }
      C = C.map((c, j) => (acc[j][3] ? [acc[j][0] / acc[j][3], acc[j][1] / acc[j][3], acc[j][2] / acc[j][3]] : c));
      // fold clusters that are nearly the same colour
      for (let x = 0; x < C.length; x++) for (let y = C.length - 1; y > x; y--) {
        if (Math.hypot(C[x][0] - C[y][0], C[x][1] - C[y][1], C[x][2] - C[y][2]) < merge) C.splice(y, 1);
      }
    }
    const CL = C.map((c) => c.map(s2l));
    // phase 11 (`flat`): the light itself is painted in two tones as well: the lit side flat, the shadow side ONE cool tone, with a short
    // soft step between them (the toon's gradients, rim and form shading mostly go: a cel painted by hand, not a render)
    // phase 12: the shadow tone is deeper and cooler (~25 % darker on screen, blue kept higher), so the drawings read as shaded
    // phase 14: the shadow tone takes the decor's blue-violet shade (a touch more violet, as cool as the painted shop's shadows)
    const { flat = 0.85, split = 0.9, soft = 0.06, shadow = [0.54, 0.51, 0.72] } = { ...base, ...(snapOf(gid) || {}) };
    for (const i of idx) {
      const a = [Math.max(0, alb[i * 4]), Math.max(0, alb[i * 4 + 1]), Math.max(0, alb[i * 4 + 2])];
      const t = CL[near(toS(i))];
      const la = 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2], ll = 0.2126 * lit[i * 4] + 0.7152 * lit[i * 4 + 1] + 0.0722 * lit[i * 4 + 2];
      const lr = la > 1e-4 ? ll / la : 1;
      const sun = smooth(split - soft, split + soft, lr);
      for (let ch = 0; ch < 3; ch++) {
        let r = a[ch] > 0.01 ? Math.max(0, lit[i * 4 + ch]) / a[ch] : lr;
        r = r + ((shadow[ch] + (1 - shadow[ch]) * sun) - r) * flat;
        out[i * 4 + ch] = Math.round(255 * l2s(Math.min(1, t[ch] * Math.min(1.6, r))));
      }
      out[i * 4 + 3] = 255;
    }
  }
  return out;
}

function downsample(src, W, H, ss) {
  const w = W / ss, h = H / ss, out = new Float32Array(w * h * 4), n = ss * ss;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
      const k = ((y * ss + j) * W + x * ss + i) * 4, al = src[k + 3] / 255;
      r += src[k] * al; g += src[k + 1] * al; b += src[k + 2] * al; a += al;
    }
    const o = (y * w + x) * 4;
    out[o] = a > 0 ? r / a : 0; out[o + 1] = a > 0 ? g / a : 0; out[o + 2] = a > 0 ? b / a : 0; out[o + 3] = a / n;
  }
  return out;
}

// 1D squared-distance transform (Felzenszwalb & Huttenlocher)
function edt1(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
export function distanceField(mask, w, h) {
  const INF = 1e20, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = mask[i] ? 0 : INF;
  const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = g[y * w + x]; edt1(f, h, d, v, z); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; edt1(f, w, d, v, z); for (let x = 0; x < w; x++) g[y * w + x] = Math.sqrt(d[x]); }
  return g;
}

// The paper: the figure on a cream border of `R` pixels (constant in metres), the outermost pixel a little darker (the paper's thickness).
function paperize(img, w, h, R, style) {
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = img[i * 4 + 3] > 0.5 ? 1 : 0;
  const dist = distanceField(mask, w, h);
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const g = cv.getContext("2d"), out = g.createImageData(w, h), d = out.data;
  const paper = style.paper || PAPER, edge = style.paperEdge || PAPER_EDGE;
  for (let i = 0; i < w * h; i++) {
    const t = dist[i];
    const pa = clamp01(R - t + 0.5);                          // the paper's coverage
    const e = smooth(R - 1.6, R - 0.2, t) * (style.edge ?? 0.85);   // the hairline at its edge
    const pr = paper[0] + (edge[0] - paper[0]) * e, pg = paper[1] + (edge[1] - paper[1]) * e, pb = paper[2] + (edge[2] - paper[2]) * e;
    const fa = img[i * 4 + 3];
    const a = fa + pa * (1 - fa);
    if (a <= 0) continue;
    d[i * 4] = (img[i * 4] * fa + pr * 255 * pa * (1 - fa)) / a;
    d[i * 4 + 1] = (img[i * 4 + 1] * fa + pg * 255 * pa * (1 - fa)) / a;
    d[i * 4 + 2] = (img[i * 4 + 2] * fa + pb * 255 * pa * (1 - fa)) / a;
    d[i * 4 + 3] = a * 255;
  }
  g.putImageData(out, 0, 0);
  return cv;
}

export function crop(canvas, x, y, w, h) {
  const cv = document.createElement("canvas"); cv.width = Math.max(1, w); cv.height = Math.max(1, h);
  cv.getContext("2d").drawImage(canvas, x, y, w, h, 0, 0, w, h);
  return cv;
}
