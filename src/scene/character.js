// A baked, rigged character in the scene: skinned parts + procedurally built eyes (sclera, iris, cornea),
// blinking eyelids, jaw, eye/head tracking and helpers to pose the skeleton.
import * as THREE from "three";
import { loadCharacterFiles, buildGeometry, buildSkeleton, createCharacterMaterial, resolveTier, skinMaterial } from "./character-core.js";

const clamp = THREE.MathUtils.clamp;

// ---------------------------------------------------------------------------------------------
// eye textures (cached per colour)
// ---------------------------------------------------------------------------------------------
const eyeTextures = new Map();
// iris: sRGB colour; irisDeg: angular radius of the iris on the eyeball (36 = natural, 42-46 = big stylised eyes); pupil: pupil/iris ratio
function eyeTexture(iris, irisDeg = 36, pupilRatio = 0.42) {
  const key = iris.join(",") + "|" + irisDeg + "|" + pupilRatio;
  if (eyeTextures.has(key)) return eyeTextures.get(key);
  const W = 1024, H = 512;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#efeae4"; g.fillRect(0, 0, W, H);
  // sclera: soft warm shading toward the corners (lids cast a soft shadow) and a few faint capillaries
  const sh = g.createLinearGradient(0, 0, W, 0); sh.addColorStop(0, "rgba(190,140,120,.3)"); sh.addColorStop(.25, "rgba(255,255,255,0)"); sh.addColorStop(.75, "rgba(255,255,255,0)"); sh.addColorStop(1, "rgba(190,140,120,.3)");
  g.fillStyle = sh; g.fillRect(0, 0, W, H);
  const cx = W * 0.25, cy = H * 0.5, R = (irisDeg / 360) * W; // iris radius in px (1024 px = 360 degrees)
  g.strokeStyle = "rgba(200,90,80,.1)"; g.lineWidth = 1.2;
  for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * (R + 12), cy + Math.sin(a) * (R + 12)); g.quadraticCurveTo(cx + Math.cos(a + .2) * (R + 45), cy + Math.sin(a + .2) * (R + 45), cx + Math.cos(a + .1) * (R + 100), cy + Math.sin(a + .1) * (R + 100)); g.stroke(); }
  const col = (k, a = 1) => `rgba(${Math.min(255, Math.round(iris[0] * 255 * k))},${Math.min(255, Math.round(iris[1] * 255 * k))},${Math.min(255, Math.round(iris[2] * 255 * k))},${a})`;
  // iris body (lighter ring near the pupil, dark limbal ring at the edge: the stylised "dark eye" read)
  const body = g.createRadialGradient(cx, cy, R * 0.1, cx, cy, R);
  body.addColorStop(0, col(1.5)); body.addColorStop(.5, col(1.05)); body.addColorStop(.86, col(.6)); body.addColorStop(1, col(.2));
  g.fillStyle = body; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  // radial fibres (soft)
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2 + ((i * 7919) % 100) * 0.0004;
    g.strokeStyle = col(i % 2 ? 1.7 : .5, .22); g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * R * .34, cy + Math.sin(a) * R * .34); g.lineTo(cx + Math.cos(a) * R * (.8 + (i % 5) * .03), cy + Math.sin(a) * R * (.8 + (i % 5) * .03)); g.stroke();
  }
  // pupil + soft edge
  const pr = R * pupilRatio;
  const pupil = g.createRadialGradient(cx, cy, pr * .55, cx, cy, pr * 1.1);
  pupil.addColorStop(0, "#030303"); pupil.addColorStop(.75, "#050505"); pupil.addColorStop(1, "rgba(5,5,5,0)");
  g.fillStyle = pupil; g.beginPath(); g.arc(cx, cy, pr * 1.1, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.wrapS = THREE.RepeatWrapping;
  eyeTextures.set(key, tex);
  return tex;
}

function lidGeometry(radius, skin, rimColor, lower = false) {
  const g = lower
    ? new THREE.SphereGeometry(radius, 28, 12, 0, Math.PI * 2, Math.PI * 0.72, Math.PI * 0.28)
    : new THREE.SphereGeometry(radius, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.58);
  const pos = g.attributes.position; const colors = new Float32Array(pos.count * 3);
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const base = skin.map(lin), rim = rimColor.map(lin);
  for (let i = 0; i < pos.count; i++) {
    const theta = Math.acos(clamp(pos.getY(i) / radius, -1, 1)) / Math.PI; // 0 at the pole
    const edge = lower ? clamp((0.72 - theta) / 0.05 + 1, 0, 1) * 0 : clamp((theta - 0.5) / 0.075, 0, 1);
    for (let k = 0; k < 3; k++) colors[i * 3 + k] = base[k] + (rim[k] - base[k]) * edge;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

// ---------------------------------------------------------------------------------------------
// REAL EYES (realism kit, opt-in with def.eyes.real). The head builder writes the globe radius and the lid lines into the head part
// (extra.eyeR, extra.lids); everything else is built here:
//   - an iris / sclera texture painted per pixel in sphere coordinates: radial stroma fibres, crypts, a lighter collarette, contraction
//     furrows, a dark limbal ring, a pupillary ruff; a warm off-white sclera, darker and pinker towards the corners, faint vessels;
//   - a cornea: the additive black glossy shell (reflections only, so dark irises never wash out in daylight), BULGED over the iris so the
//     highlight sits and moves on the iris like a real cornea;
//   - lids with thickness: shells whose edge follows the almond lid lines, a rounded margin (dark lash line, moist pink-brown waterline),
//     the lashes (thin tapered two-sided cards, upper denser and longer) and the caruncle merged into the lid geometry (no extra draw);
//   - an eye-occlusion shell (fixed to the head): soft shadow under the upper lid and in the corners.
// def.eyes = { real: true, iris, irisR (deg), pupil, seed, sclera, lidColor, lashes: { upper, lower, length, color }, cornea (0..1),
//   occlusion (0..1), catch (0 = none), closeU, closeL }
// ---------------------------------------------------------------------------------------------
// y of a lid line at the fissure coordinate u (-1 inner .. 1 outer corner), relative to the eye centre. Same maths as
// scripts/characters/head-shopkeeper.js lidLine(): keep the two in sync (the head's fissure is cut from these lines).
export function lidLine(L, u, upper) {
  const t = (clamp(u, -1, 1) + 1) / 2;
  const base = L.inner[1] + (L.outer[1] - L.inner[1]) * t;
  const pk = upper ? L.upperPeak : L.lowerPeak;
  const v = u < pk ? (u - pk) / (1 + pk) : (u - pk) / (1 - pk);
  const arch = Math.pow(Math.max(0, 1 - v * v), upper ? L.upperPow : L.lowerPow);
  return upper ? base + L.upper * arch : base - L.lower * arch;
}

const realEyeTextures = new Map();
function hash1(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function vnoise1(x, seed) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash1(i + seed * 101) * (1 - u) + hash1(i + 1 + seed * 101) * u; }
function vnoise2(x, y, seed) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hash1(a * 57 + b * 131 + seed * 977);
  return (h(i, j) * (1 - ux) + h(i + 1, j) * ux) * (1 - uy) + (h(i, j + 1) * (1 - ux) + h(i + 1, j + 1) * ux) * uy;
}
// iris: sRGB colour; irisDeg: angular radius of the iris on the globe; pupil: pupil / iris ratio; size: texture width (height = width / 2)
function realEyeTexture({ iris, irisDeg = 33, pupil = 0.4, seed = 1, sclera = [0.9, 0.86, 0.8], size = 2048 }) {
  const key = [iris.join(","), irisDeg, pupil, seed, sclera.join(","), size].join("|");
  if (realEyeTextures.has(key)) return realEyeTextures.get(key);
  const W = size, H = size / 2;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const img = g.createImageData(W, H), d = img.data;
  const toLin = (v) => v; // painted in sRGB, the texture is tagged sRGB
  const ir = iris.map(toLin), sc = sclera.map(toLin);
  const deg = Math.PI / 180, R = irisDeg * deg;
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - (y + 0.5) / H) * Math.PI;
    for (let x = 0; x < W; x++) {
      const lon = ((x + 0.5) / W - 0.25) * 2 * Math.PI;
      const cl = Math.cos(lat);
      const ang = Math.acos(Math.max(-1, Math.min(1, cl * Math.cos(lon))));   // angle from the front of the globe
      const phi = Math.atan2(Math.sin(lat), cl * Math.sin(lon));               // around the iris centre
      const r = ang / R;
      let col;
      // sclera: warm off-white, darker / pinker / a little pigmented towards the corners, cooler grey next to the limbus, faint vessels
      const side = Math.min(1, Math.max(0, (Math.abs(lon) / deg - 30) / 55));
      const vert = Math.min(1, Math.max(0, (Math.abs(lat) / deg - 25) / 40));
      let s0 = sc[0] * (1 - 0.13 * side - 0.08 * vert), s1 = sc[1] * (1 - 0.17 * side - 0.1 * vert), s2 = sc[2] * (1 - 0.18 * side - 0.1 * vert);
      s0 += 0.04 * side; s1 -= 0.005 * side;
      const nearL = Math.max(0, 1 - Math.abs(r - 1.12) / 0.25);
      s0 -= 0.04 * nearL; s1 -= 0.03 * nearL; s2 -= 0.01 * nearL;
      const vn = vnoise2(lon * 22, lat * 22, seed) * 0.6 + vnoise2(lon * 60, lat * 60, seed + 3) * 0.4;
      const vessel = Math.pow(Math.max(0, 1 - Math.abs(vnoise2(lon * 9 + 4, lat * 30, seed + 7) - 0.5) * 22), 2) * side * 0.5;
      s0 = s0 * (1 + (vn - 0.5) * 0.04) - 0.02 * vessel; s1 = s1 * (1 + (vn - 0.5) * 0.04) - 0.16 * vessel; s2 = s2 * (1 + (vn - 0.5) * 0.04) - 0.14 * vessel;
      col = [s0, s1, s2];
      if (r < 1.12) {
        // iris
        const p = pupil;
        const rc = p + (1 - p) * 0.36 + 0.035 * (vnoise1(phi * 9, seed + 2) - 0.5);    // collarette radius (wavy)
        const fib = vnoise1(phi * 140 + r * 9 + vnoise1(phi * 12, seed) * 3, seed + 1);   // radial stroma fibres
        const fib2 = vnoise1(phi * 320 + r * 24, seed + 5);
        const crypt = Math.max(0, vnoise2(phi * 14, r * 9, seed + 9) - 0.68) * 3.2 * (r > rc - 0.05 && r < rc + 0.3 ? 1 : 0.35);
        const furrow = Math.pow(Math.abs(Math.sin((r - 0.7) * 38 + vnoise1(phi * 6, seed + 4) * 2)), 14) * (r > 0.66 && r < 0.95 ? 1 : 0) * 0.5;
        let k = 0.78 + 0.5 * (fib - 0.5) + 0.25 * (fib2 - 0.5);                          // brightness modulation
        if (r < rc) k *= 0.86 + 0.25 * (r - p) / Math.max(0.01, rc - p);              // pupillary zone
        k *= 1 + 0.5 * Math.exp(-(((r - rc) / 0.045) ** 2));                            // lighter collarette ridge
        k *= 1 - 0.55 * Math.min(1, crypt) - furrow;                                    // crypts and furrows
        k *= 1 - 0.7 * Math.pow(Math.min(1, Math.max(0, (r - 0.8) / 0.2)), 1.6);       // dark limbal ring
        // warmer, lighter tones on the collarette, a cooler base towards the limbus
        const warm = Math.exp(-(((r - rc) / 0.1) ** 2));
        let ic = [ir[0] * k * (1 + 0.25 * warm), ir[1] * k * (1 + 0.12 * warm), ir[2] * k * (1 - 0.05 * warm)];
        // pupil with a dark pupillary ruff
        const pe = Math.min(1, Math.max(0, (r - p) / 0.04));
        ic = [ic[0] * pe + 0.012 * (1 - pe), ic[1] * pe + 0.01 * (1 - pe), ic[2] * pe + 0.01 * (1 - pe)];
        if (r > p && r < p + 0.06) { const ruff = 1 - (r - p) / 0.06; ic = ic.map((v) => v * (1 - 0.5 * ruff)); }
        // limbus: blend into the sclera over a few degrees
        const t = Math.min(1, Math.max(0, (r - 0.97) / 0.15));
        col = [ic[0] * (1 - t) + col[0] * t, ic[1] * (1 - t) + col[1] * t, ic[2] * (1 - t) + col[2] * t];
      }
      const o = (y * W + x) * 4;
      d[o] = Math.max(0, Math.min(255, col[0] * 255)); d[o + 1] = Math.max(0, Math.min(255, col[1] * 255)); d[o + 2] = Math.max(0, Math.min(255, col[2] * 255)); d[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.wrapS = THREE.RepeatWrapping;
  realEyeTextures.set(key, tex);
  return tex;
}

// The cornea: the front cap of a sphere (radius 1.006 R), bulged over the iris (+bulge R at the centre, smooth to zero at 1.2 x the iris).
function corneaGeometry(R, irisDeg, bulge = 0.075) {
  const g = new THREE.SphereGeometry(R * 1.006, 36, 20, Math.PI / 2 - 1.2, 2.4, Math.PI / 2 - 1.2, 2.4);
  const p = g.attributes.position, v = new THREE.Vector3();
  const lim = (irisDeg * 1.25 * Math.PI) / 180;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.acos(Math.max(-1, Math.min(1, v.z / v.length())));
    const k = a < lim ? Math.pow(Math.cos((a / lim) * Math.PI / 2), 1.6) : 0;
    v.multiplyScalar(1 + bulge * k);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// Lid shell with a rounded margin, lashes and (lower lid) the caruncle, in holder space (x = character x, the eye centre at 0).
// L: lid lines in head-local metres (x > 0 towards the temple), HS: head scale, side: +1 left eye / -1 right eye.
function realLidGeometry({ R, Rl, L, HS, side, upper, skin, edge, wet, lashes }) {
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const cSkin = skin.map(lin), cEdge = edge.map(lin), cWet = wet.map(lin);
  const x0 = L.inner[0], x1 = L.outer[0], xm = (x0 + x1) / 2, hw = (x1 - x0) / 2;
  const NL = 34, lmax = 1.35; // lateral columns, max lateral angle (rad)
  const t = Rl - R, dA = t / Rl;
  // rows: margin (inner wet surface -> edge -> lash line) then the outer skin up / down to the pole
  const margin = [[R + 0.03 * t, 0.5 * dA, "wet"], [R + 0.15 * t, -0.55 * dA, "wet"], [R + 0.55 * t, -0.95 * dA, "edge"], [Rl - 0.12 * t, -0.6 * dA, "edge"], [Rl, 0, "skin"]];
  const outer = [0.04, 0.1, 0.2, 0.34, 0.52, 0.75, 1.05, 1.45, 1.95, 2.5];
  const rows = margin.length + outer.length;
  const pos = [], col = [], idx = [];
  const sgn = upper ? 1 : -1;
  const edgePsi = [];
  for (let i = 0; i <= NL; i++) {
    const lam = -lmax + (2 * lmax * i) / NL;
    const xh = Rl * Math.sin(lam);                    // holder x
    const lx = (xh * side) / HS;                      // head-local, + = towards the temple
    const u = (lx - xm) / hw;
    const ye = lidLine(L, u, upper) * HS;
    const psiE = Math.asin(clamp(ye / (Rl * Math.cos(lam)), -0.97, 0.97));
    edgePsi.push(psiE);
    for (let r = 0; r < rows; r++) {
      let rad, psi, kind;
      if (r < margin.length) { rad = margin[r][0]; psi = psiE + sgn * margin[r][1]; kind = margin[r][2]; }
      else { rad = Rl; psi = psiE + sgn * outer[r - margin.length]; kind = "skin"; if (upper ? psi > 2.7 : psi < -2.7) psi = sgn * 2.7; }
      pos.push(rad * Math.sin(lam), rad * Math.cos(lam) * Math.sin(psi), rad * Math.cos(lam) * Math.cos(psi));
      const c = kind === "wet" ? cWet : kind === "edge" ? cEdge : (r === margin.length ? cEdge.map((v, k) => (v + cSkin[k]) / 2) : cSkin);
      col.push(c[0], c[1], c[2]);
    }
  }
  for (let i = 0; i < NL; i++) for (let r = 0; r < rows - 1; r++) {
    const a = i * rows + r, b = (i + 1) * rows + r, c2 = a + 1, d2 = b + 1;
    if (upper) idx.push(a, b, c2, b, d2, c2); else idx.push(a, c2, b, b, c2, d2);   // outward normals
  }
  // lashes: two-sided tapered cards rooted on the lash line, upper ones curling up, lower ones down
  if (lashes && lashes.count > 0) {
    const rand = mulberry(lashes.seed ?? 1);
    const cl = lashes.color.map(lin);
    const n = lashes.count;
    for (let k = 0; k < n; k++) {
      const uu = -0.92 + (1.84 * (k + 0.5 + (rand() - 0.5) * 0.6)) / n;   // fissure coordinate
      const lx = xm + uu * hw;
      const lam = Math.asin(clamp((lx * HS * side) / Rl, -0.99, 0.99));
      const ye = lidLine(L, uu, upper) * HS;
      const psiE = Math.asin(clamp(ye / (Rl * Math.cos(lam)), -0.97, 0.97)) - sgn * 0.55 * dA;
      const rr = Rl - 0.1 * t;
      const base = new THREE.Vector3(rr * Math.sin(lam), rr * Math.cos(lam) * Math.sin(psiE), rr * Math.cos(lam) * Math.cos(psiE));
      const nrm = base.clone().normalize();
      const upv = new THREE.Vector3(0, Math.cos(psiE), -Math.sin(psiE)).multiplyScalar(sgn);   // along the lid, away from the opening
      const lat = new THREE.Vector3(1, 0, 0);
      // length profile: short at the inner corner, longest past the centre, a little shorter at the outer end
      const prof = (0.45 + 0.55 * THREE.MathUtils.smoothstep(uu, -1, 0.25)) * (1 - 0.25 * THREE.MathUtils.smoothstep(uu, 0.65, 1));
      const len = lashes.length * prof * (0.7 + 0.45 * rand()) * (upper ? 1 : 0.5);
      const clump = Math.sin(k * 2.39996) * 0.12;                            // neighbours lean together in small clumps
      const fan = side * ((uu - 0.05) * 0.45 + clump + (rand() - 0.5) * 0.14); // outer lashes fan out, inner ones in
      const curl = 0.75 + 0.5 * rand();
      const w0 = (upper ? 0.00042 : 0.0003) * HS * (0.75 + 0.5 * rand());
      const pts = [];
      const S = 3;
      for (let j = 0; j <= S; j++) {
        const tt = j / S;
        const a = Math.sin(tt * Math.PI / 2) * 0.9 + 0.1 * tt;            // outwards
        const b = (upper ? -0.22 * tt + 1.05 * tt * tt : 0.1 * tt + 0.55 * tt * tt) * curl;   // then curling away from the opening
        pts.push(base.clone().addScaledVector(nrm, len * a).addScaledVector(upv, len * b).addScaledVector(lat, len * fan * tt));
      }
      const start = pos.length / 3;
      for (let j = 0; j <= S; j++) {
        const w = w0 * (1 - 0.9 * Math.pow(j / S, 0.8));
        for (const sx of [-0.5, 0.5]) { const q = pts[j].clone().addScaledVector(lat, w * sx * 2); pos.push(q.x, q.y, q.z); col.push(cl[0], cl[1], cl[2]); }
      }
      const back = pos.length / 3;
      for (let j = 0; j <= S; j++) {
        const w = w0 * (1 - 0.9 * Math.pow(j / S, 0.8));
        for (const sx of [-0.5, 0.5]) { const q = pts[j].clone().addScaledVector(lat, w * sx * 2); pos.push(q.x, q.y, q.z); col.push(cl[0], cl[1], cl[2]); }
      }
      for (let j = 0; j < S; j++) {
        const a = start + j * 2, b = a + 1, c3 = a + 2, d3 = a + 3;
        idx.push(a, b, c3, b, d3, c3);
        const a2 = back + j * 2, b2 = a2 + 1, c4 = a2 + 2, d4 = a2 + 3;
        idx.push(a2, c4, b2, b2, c4, d4);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.edgePsi = edgePsi;
  return g;
}
function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// caruncle (tear duct): a small pink-brown ellipsoid at the inner corner, merged into the lower lid geometry
function caruncleGeometry({ R, L, HS, side, color }) {
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const g = new THREE.SphereGeometry(1, 10, 8);
  const x = (L.inner[0] + 0.0016) * HS * side, y = (L.inner[1] + 0.0002) * HS;
  const z = Math.sqrt(Math.max(0, (R * 1.02) ** 2 - x * x - y * y));
  g.scale(0.0017 * HS, 0.0016 * HS, 0.0011 * HS);
  g.rotateY(side * 0.9);
  g.translate(x, y, z);
  const n = g.attributes.position.count, c = color.map(lin), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.deleteAttribute("uv");
  return g;
}
// tear line (realism kit): the wet meniscus where the lower lid margin meets the globe, and a thinner one under the upper lid. A narrow strip on a
// sphere just outside the globe, from the lid's wet margin a little way onto the eye, bulged so its normals tilt towards the opening (it catches
// the lights as a thin bright line). Drawn with the cornea's additive glossy material: it only adds reflections.
function tearLineGeometry({ R, L, HS, side, upper = false, width = 0.0007 }) {
  const x0 = L.inner[0], x1 = L.outer[0], xm = (x0 + x1) / 2, hw = (x1 - x0) / 2;
  const N = 30, rows = 4, pos = [], nrm = [], idx = [];
  const sgn = upper ? 1 : -1;
  for (let i = 0; i <= N; i++) {
    const u = -0.94 + (1.88 * i) / N;
    const lx = xm + u * hw;
    const lam = Math.asin(clamp((lx * HS * side) / R, -0.99, 0.99));
    const ye = lidLine(L, u, upper) * HS;
    const psiE = Math.asin(clamp(ye / (R * Math.cos(lam)), -0.97, 0.97));
    const taper = Math.pow(Math.max(0, 1 - u * u), 0.35);
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;                                  // 0 at the lid margin -> 1 towards the opening
      const psi = psiE - sgn * (0.15 + t) * (width * HS * taper) / R;
      const rad = R * (1.004 + 0.012 * Math.sin(Math.PI * t) * taper);
      const p = new THREE.Vector3(rad * Math.sin(lam), rad * Math.cos(lam) * Math.sin(psi), rad * Math.cos(lam) * Math.cos(psi));
      pos.push(p.x, p.y, p.z);
      const n = p.clone().normalize();
      const tilt = new THREE.Vector3(0, Math.cos(psi), -Math.sin(psi)).multiplyScalar(-sgn * 0.7 * Math.cos(Math.PI * t));
      n.add(tilt).normalize();
      nrm.push(n.x, n.y, n.z);
    }
  }
  for (let i = 0; i < N; i++) for (let r = 0; r < rows; r++) {
    const a = i * (rows + 1) + r, b = a + rows + 1;
    if (upper) idx.push(a, a + 1, b, b, a + 1, b + 1); else idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}
// eye occlusion: a transparent dark shell just in front of the globe, fixed to the head; vertex alpha from the lid lines
function occlusionGeometry({ R, L, HS, side, strength = 1 }) {
  const g = new THREE.SphereGeometry(R * 1.085, 30, 18, Math.PI / 2 - 1.1, 2.2, Math.PI / 2 - 0.95, 1.9);
  g.deleteAttribute("uv");
  const p = g.attributes.position, n = p.count, col = new Float32Array(n * 4);
  const x0 = L.inner[0], x1 = L.outer[0], xm = (x0 + x1) / 2, hw = (x1 - x0) / 2;
  for (let i = 0; i < n; i++) {
    const lx = (p.getX(i) * side) / HS, ly = p.getY(i) / HS;
    const u = (lx - xm) / hw;
    const yU = lidLine(L, u, true), yL = lidLine(L, u, false);
    const dU = Math.max(0, yU - ly), dL = Math.max(0, ly - yL);
    let a = 0.7 * Math.exp(-dU / (0.13 * R / HS)) + 0.25 * Math.exp(-dL / (0.07 * R / HS)) + 0.45 * THREE.MathUtils.smoothstep(Math.abs(u), 0.5, 1.0);
    a = Math.min(0.78, a) * strength;
    col[i * 4] = 0.03; col[i * 4 + 1] = 0.014; col[i * 4 + 2] = 0.01; col[i * 4 + 3] = a;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 4));
  return g;
}

// ---------------------------------------------------------------------------------------------
export class Character {
  constructor(id) {
    this.id = id;
    this.root = new THREE.Group();
    this.root.name = "character:" + id;
    this.bones = {};
    this.meshes = {};
    this.eyes = [];
    this.state = { blink: 0, nextBlink: 1.5 + Math.random() * 3, headYaw: 0, headPitch: 0, eyeYaw: 0, eyePitch: 0, jaw: 0, talk: 0 };
    this.tmp = { v: new THREE.Vector3(), q: new THREE.Quaternion(), m: new THREE.Matrix4() };
    this.lod = null;
  }

  bone(name) { return this.bones[name]; }

  dispose() {
    this.root.traverse((o) => { o.geometry?.dispose?.(); });
  }

  /**
   * Build everything from a loaded manifest/buffer pair.
   *  - quality: "high" | "medium" | "low" (shading tier; defaults from the level of detail: hi = high, lo = medium)
   *  - skinMatte: 0..1, overrides manifest.style.skinMatte (1 = matte skin, 0 = the original semi-satin look)
   *  - merge: one skinned mesh per MATERIAL instead of one per part (a character is ~7 draw calls instead of ~23, in the main and the shadow
   *    pass). `meshes[partName]` then points at the merged mesh. The character harness turns it off to inspect or re-skin single parts.
   *  - eyeDetail: false drops the cornea shell and the painted catch-light (4 draws), for characters never seen up close
   */
  build(manifest, buffer, { quality = null, lod = null, skinMatte = null, merge = true, eyeDetail = true } = {}) {
    this.eyeDetail = eyeDetail;
    this.manifest = manifest;
    this.tier = resolveTier({ quality, lod: lod ?? manifest.lod });
    this.skinMatte = Math.min(1, Math.max(0, Number(skinMatte ?? manifest.style?.skinMatte ?? 0) || 0));
    // how deep the skin tone is (0 = light, 1 = deep brown): scales the richness terms of the matte skin finish (see skinMaterial)
    const tone = manifest.style?.skin;
    const toneL = Array.isArray(tone) ? 0.2126 * tone[0] + 0.7152 * tone[1] + 0.0722 * tone[2] : 0.3;
    this.skinDepth = 1 - THREE.MathUtils.smoothstep(toneL, 0.22, 0.5);
    // realism kit (characters with real eyes or lip gloss): occlusion-aware skin rim and lip gloss, from the manifest
    const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    const realism = !!(manifest.eyes?.real || manifest.style?.lips);
    const skinLin = Array.isArray(tone) ? tone.map(lin) : null;
    this.skinRimRef = realism && skinLin ? 0.2126 * skinLin[0] + 0.7152 * skinLin[1] + 0.0722 * skinLin[2] : 0;
    this.lips = manifest.style?.lips && skinLin ? { ...manifest.style.lips, ratio: skinLin[0] / Math.max(1e-4, skinLin[1]) } : null;
    const bones = buildSkeleton(manifest);
    for (const b of bones) this.bones[b.name] = b;
    this.root.add(bones[0]);
    this.root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones);
    this.materials = {};
    const groups = new Map();
    for (const part of manifest.parts) {
      const key = merge ? part.material : part.name;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(part);
    }
    for (const parts of groups.values()) {
      const geometries = parts.map((part) => buildGeometry(manifest, part, buffer));
      const geometry = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries);
      // unknown material names fall back to cloth inside createCharacterMaterial (never undefined, never invisible)
      const mat = createCharacterMaterial(parts[0].material, { tier: this.tier, skinMatte: this.skinMatte, skinDepth: this.skinDepth, skinRimRef: this.skinRimRef, lips: this.lips, hairGloss: manifest.style?.hairGloss ?? 1, beard: manifest.style?.beard ?? null });
      const mesh = new THREE.SkinnedMesh(geometry, mat);
      mesh.name = parts.map((part) => part.name).join("+");
      mesh.bind(this.skeleton);
      mesh.frustumCulled = false;
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.raycast = () => {}; // picking uses dedicated proxies
      this.root.add(mesh);
      for (const part of parts) {
        this.materials[part.name] = mat;
        this.meshes[part.name] = mesh;
        if (part.name === "head" && !this.materials.skin) this.materials.skin = mat;
      }
    }
    const headPart = manifest.parts.find((p) => p.name === "head");
    if (headPart && headPart.extra && headPart.extra.eyeCenters) {
      const real = this.manifest.eyes && this.manifest.eyes.real && headPart.extra.eyeR && headPart.extra.lids;
      if (real) this.buildRealEyes(headPart.extra.eyeCenters, headPart.extra.headScale || 1, headPart.extra);
      else this.buildEyes(headPart.extra.eyeCenters, headPart.extra.headScale || 1);
    }
    this.lod = manifest.lod;
    return this;
  }

  buildEyes(centers, HS) {
    const style = this.manifest.style || {};
    const eyeDef = this.manifest.eyes || { iris: [0.3, 0.3, 0.3], size: 1, lid: 0.35 };
    const skin = style.skin || [0.87, 0.63, 0.5];
    const rimColor = (style.lidRim || [skin[0] * 0.45, skin[1] * 0.3, skin[2] * 0.28]);
    const headBone = this.bones.head;
    const R = 0.0135 * HS * (eyeDef.size || 1);
    const tex = eyeTexture(eyeDef.iris, eyeDef.irisR, eyeDef.pupil);
    const skinMat = skinMaterial({ matte: this.skinMatte, tier: this.tier, lid: true, depth: this.skinDepth }); // eyelids follow the skin finish
    const eyeMat = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.28, metalness: 0, envMapIntensity: 0.5, name: "eye" });
    // cornea: a black, additive glossy shell, so it only ADDS specular reflections (wet look, window glints) on top of the iris. A white
    // translucent shell also adds its lit diffuse, which under the shop's bright daylight washed dark irises out into pale slits.
    const corneaMat = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, name: "cornea" });
    const sphereGeo = new THREE.SphereGeometry(R, 40, 28);
    // painted catch-light (stylised characters): a small white disc fixed to the head, upper-left of the pupil, so the eyes always look alive
    const catchMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false, name: "catchlight" });
    const catchGeo = new THREE.CircleGeometry(R * (eyeDef.catch ?? 0.15), 14);
    const corneaGeo = new THREE.SphereGeometry(R * 1.012, 32, 22);
    const lidR = R * (eyeDef.lidScale ?? 1.1);
    const upperGeo = lidGeometry(lidR, skin, rimColor, false);
    const lowerGeo = lidGeometry(lidR, skin, rimColor, true);
    for (const c of centers) {
      const holder = new THREE.Group();
      // eye centre is in character space; convert to head-bone local space
      const world = new THREE.Vector3(...c);
      holder.position.copy(headBone.worldToLocal(world.clone()));
      const ball = new THREE.Mesh(sphereGeo, eyeMat);
      const cornea = this.eyeDetail ? new THREE.Mesh(corneaGeo, corneaMat) : null;
      if (cornea) ball.add(cornea);
      // sphere front is +z at u = 0.25: rotate so the iris faces +z
      ball.rotation.y = 0;
      const upper = new THREE.Mesh(upperGeo, skinMat);
      const lower = new THREE.Mesh(lowerGeo, skinMat);
      holder.add(ball, upper, lower);
      if (eyeDef.catch !== 0 && this.eyeDetail) {
        const spark = new THREE.Mesh(catchGeo, catchMat);
        spark.position.set(-R * 0.3, R * 0.3, R * 1.022 * Math.sqrt(1 - 0.18));
        spark.castShadow = false; spark.raycast = () => {};
        holder.add(spark);
      }
      for (const m of [ball, upper, lower]) { m.castShadow = false; m.receiveShadow = true; m.raycast = () => {}; }
      if (cornea) { cornea.castShadow = false; cornea.raycast = () => {}; }
      headBone.add(holder);
      this.eyes.push({ holder, ball, upper, lower, side: c[0] >= 0 ? 1 : -1, open: -(eyeDef.lid ?? 0.35), lowerOpen: eyeDef.lowerLid ?? 0.04 });
    }
    this.eyeOpen = -(eyeDef.lid ?? 0.35);
    this.setLids(0);
  }

  // realism kit: anatomically placed globe (radius from the head builder), iris texture, bulged cornea, thick lids along the almond lid
  // lines with lashes and caruncle, eye occlusion. Lids are open at rotation 0 and blink by rotating about the eye's x axis.
  buildRealEyes(centers, HS, extra) {
    const style = this.manifest.style || {};
    const E = this.manifest.eyes;
    const skin = style.skin || [0.6, 0.45, 0.38];
    const L = extra.lids;
    const R = extra.eyeR * HS * (E.size || 1);
    const headBone = this.bones.head;
    const hiTex = this.tier === "high";
    const tex = realEyeTexture({ iris: E.iris || [0.25, 0.16, 0.1], irisDeg: E.irisR ?? 33, pupil: E.pupil ?? 0.4, seed: E.seed ?? 1, sclera: E.sclera || [0.86, 0.81, 0.75], size: hiTex ? 2048 : 1024 });
    const skinMat = skinMaterial({ matte: this.skinMatte, tier: this.tier, lid: true, depth: this.skinDepth });
    skinMat.vertexColors = true;
    const eyeMat = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.32, metalness: 0, specularIntensity: 0.6, envMapIntensity: 0.4, name: "eye" });
    const corneaMat = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.03, metalness: 0, transparent: true, opacity: E.cornea ?? 0.62, blending: THREE.AdditiveBlending, depthWrite: false, name: "cornea" });
    const occMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, name: "eye-occlusion" });
    const ballGeo = new THREE.SphereGeometry(R, 40, 26);
    const corneaGeo = corneaGeometry(R, E.irisR ?? 33, E.bulge ?? 0.075);
    const lidC = E.lidColor || skin.map((v) => v * 0.8);
    const edgeC = E.edgeColor || skin.map((v) => v * 0.42);
    const wetC = E.wetColor || [Math.min(1, skin[0] * 1.25 + 0.06), skin[1] * 0.82 + 0.02, skin[2] * 0.85 + 0.02];
    const lash = E.lashes || {};
    const lashColor = lash.color || [0.03, 0.024, 0.022];
    const catchMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false, name: "catchlight" });
    for (const c of centers) {
      const side = c[0] >= 0 ? 1 : -1;
      const holder = new THREE.Group();
      holder.position.copy(headBone.worldToLocal(new THREE.Vector3(...c)));
      const ball = new THREE.Mesh(ballGeo, eyeMat);
      const cornea = this.eyeDetail ? new THREE.Mesh(corneaGeo, corneaMat) : null;
      if (cornea) { cornea.renderOrder = 1; ball.add(cornea); }
      const Ru = R * (E.lidScale ?? 1.09), Rlo = R * ((E.lidScale ?? 1.09) - 0.012);
      const upperGeo = realLidGeometry({ R, Rl: Ru, L, HS, side, upper: true, skin: lidC, edge: edgeC, wet: wetC, lashes: { count: lash.upper ?? 32, length: (lash.length ?? 0.008) * HS, color: lashColor, seed: (E.seed ?? 1) * 7 + side } });
      let lowerGeo = realLidGeometry({ R, Rl: Rlo, L, HS, side, upper: false, skin: lidC, edge: edgeC, wet: wetC, lashes: { count: lash.lower ?? 14, length: (lash.length ?? 0.008) * HS, color: lashColor, seed: (E.seed ?? 1) * 13 + side } });
      lowerGeo = mergeLidGeometries(lowerGeo, caruncleGeometry({ R, L, HS, side, color: E.caruncle || [0.33, 0.17, 0.15] }));
      const upper = new THREE.Mesh(upperGeo, skinMat), lower = new THREE.Mesh(lowerGeo, skinMat);
      holder.add(ball, upper, lower);
      // wet tear lines (the lower one follows the lower lid, the upper one the upper lid, so they blink with them)
      if (this.eyeDetail && (E.tear ?? 1) > 0) {
        for (const [lid, isUpper] of [[lower, false], [upper, true]]) {
          const tl = new THREE.Mesh(tearLineGeometry({ R, L, HS, side, upper: isUpper, width: (isUpper ? 0.00045 : 0.0008) * (E.tear ?? 1) }), corneaMat);
          tl.renderOrder = 1; tl.castShadow = false; tl.raycast = () => {};
          lid.add(tl);
        }
      }
      let occ = null;
      if (this.eyeDetail && (E.occlusion ?? 1) > 0) {
        occ = new THREE.Mesh(occlusionGeometry({ R, L, HS, side, strength: E.occlusion ?? 1 }), occMat);
        occ.renderOrder = 2; occ.castShadow = false; occ.raycast = () => {};
        holder.add(occ);
      }
      if ((E.catch ?? 0) > 0 && this.eyeDetail) {
        const spark = new THREE.Mesh(new THREE.CircleGeometry(R * E.catch, 12), catchMat);
        spark.position.set(-R * 0.28, R * 0.3, R * 1.08);
        spark.renderOrder = 3; spark.castShadow = false; spark.raycast = () => {};
        holder.add(spark);
      }
      for (const m of [ball, upper, lower]) { m.castShadow = false; m.receiveShadow = true; m.raycast = () => {}; }
      if (cornea) { cornea.castShadow = false; cornea.raycast = () => {}; }
      headBone.add(holder);
      // closing angles: the upper lid travels from its open edge to just below the lower lid's edge, the lower lid rises a little
      const psiU = Math.asin(clamp(lidLine(L, 0, true) * HS / Ru, -0.97, 0.97)), psiL = Math.asin(clamp(lidLine(L, 0, false) * HS / Rlo, -0.97, 0.97));
      const closeL = E.closeL ?? -0.14;
      const closeU = E.closeU ?? (psiU - psiL + closeL + 0.12);
      this.eyes.push({ holder, ball, upper, lower, occ, side, real: true, open: 0, lowerOpen: 0, closeU, closeL });
    }
    this.setLids(0);
  }

  // closed = 0 (open) .. 1 (shut)
  setLids(closed) {
    for (const eye of this.eyes) {
      if (eye.real) {
        eye.upper.rotation.x = eye.closeU * closed;
        eye.lower.rotation.x = eye.closeL * closed;
        if (eye.occ) eye.occ.visible = closed < 0.5;
        continue;
      }
      eye.upper.rotation.x = THREE.MathUtils.lerp(eye.open, 1.35, closed);
      eye.lower.rotation.x = THREE.MathUtils.lerp(eye.lowerOpen, -0.28, closed);
    }
  }

  /**
   * opts: { lookAt: Vector3 (world), look: 0..1 (how strongly to face it), talk: 0..1, dt, elapsed, headRange }
   * Applies head/eye tracking, blinking and jaw motion. Body posing is done by the caller via this.bone().
   */
  animateFace(dt, elapsed, { lookAt = null, look = 0.7, talk = 0, headYawLimit = 0.9, headPitchLimit = 0.35, restYaw = 0, restPitch = 0 } = {}) {
    const s = this.state;
    const k = 1 - Math.exp(-6 * dt);
    let yaw = restYaw, pitch = restPitch;
    if (lookAt) {
      const head = this.bones.head;
      head.parent.updateWorldMatrix(true, false);
      const origin = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
      const rootInv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
      const local = lookAt.clone().applyMatrix4(rootInv).sub(origin.clone().applyMatrix4(rootInv));
      const yawTo = Math.atan2(local.x, local.z);
      const pitchTo = -Math.atan2(local.y, Math.hypot(local.x, local.z));
      yaw = clamp(yawTo, -headYawLimit, headYawLimit) * look + restYaw * (1 - look);
      pitch = clamp(pitchTo, -headPitchLimit, headPitchLimit) * look + restPitch * (1 - look);
    }
    s.headYaw += (yaw - s.headYaw) * k;
    s.headPitch += (pitch - s.headPitch) * k;
    const drift = Math.sin(elapsed * 0.6 + this.id.length) * 0.02;
    this.bones.neck.rotation.set(s.headPitch * 0.35, s.headYaw * 0.35, 0);
    this.bones.head.rotation.set(s.headPitch * 0.65 + drift * 0.5, s.headYaw * 0.65 + drift, Math.sin(elapsed * 0.4) * 0.015);
    // eyes lead the head a little
    const eyeYaw = clamp((yaw - s.headYaw * 0.65 - s.headYaw * 0.35) * 1.2, -0.3, 0.3);
    const eyePitch = clamp((pitch - s.headPitch) * 1.2, -0.2, 0.2);
    s.eyeYaw += (eyeYaw - s.eyeYaw) * (1 - Math.exp(-14 * dt));
    s.eyePitch += (eyePitch - s.eyePitch) * (1 - Math.exp(-14 * dt));
    for (const eye of this.eyes) eye.ball.rotation.set(s.eyePitch, s.eyeYaw, 0);
    // blink
    s.nextBlink -= dt;
    if (s.nextBlink <= 0 && s.blink <= 0) { s.blink = 1; s.nextBlink = 2.2 + Math.random() * 3.8; if (Math.random() < 0.15) s.nextBlink = 0.35; }
    if (s.blink > 0) { s.blink = Math.max(0, s.blink - dt * 7.5); }
    const closed = Math.sin(Math.min(1, 1 - s.blink) * Math.PI);
    this.setLids(s.blink > 0 ? closed : 0);
    // jaw (speech): irregular open/close envelope
    s.talk += (talk - s.talk) * (1 - Math.exp(-8 * dt));
    const speech = s.talk * (0.35 + 0.65 * Math.abs(Math.sin(elapsed * 9.3) * Math.sin(elapsed * 5.1 + 1.3)));
    s.jaw += (speech * 0.15 - s.jaw) * (1 - Math.exp(-18 * dt));   // up to ~8.6 deg: the lips part 1-2 cm, the upper teeth show
    this.bones.jaw.rotation.x = s.jaw;
  }
}

// quality: pass the shop's quality id ("high" | "medium" | "low") so low gets the cheapest shaders (lod "lo" alone cannot tell medium from low).
export async function loadCharacter(id, { lod = "hi", base = "assets/characters/", quality = null, skinMatte = null, merge = true, eyeDetail = true } = {}) {
  const { manifest, buffer } = await loadCharacterFiles(`${base}${id}.${lod}`);
  const c = new Character(id);
  return c.build(manifest, buffer, { quality, lod, skinMatte, merge, eyeDetail });
}

// Concatenates skinned part geometries that share a material (same attribute layout: position, normal, color, skinIndex, skinWeight, plus the
// optional density channel when every part carries it).
export function mergeGeometries(geometries) {
  const names = ["position", "normal", "color", "skinIndex", "skinWeight"];
  if (geometries.every((g) => g.attributes.density)) names.push("density");
  let vertices = 0, indices = 0;
  for (const g of geometries) { vertices += g.attributes.position.count; indices += g.index.count; }
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const first = geometries[0].attributes[name];
    const array = new first.array.constructor(vertices * first.itemSize);
    let offset = 0;
    for (const g of geometries) { array.set(g.attributes[name].array, offset); offset += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(array, first.itemSize));
  }
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let at = 0, base = 0;
  for (const g of geometries) {
    const src = g.index.array;
    for (let i = 0; i < src.length; i++) index[at + i] = src[i] + base;
    at += src.length; base += g.attributes.position.count;
    g.dispose();
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

// position + colour (+ normal) merge of two non-indexed / indexed geometries (real eyes: lower lid + caruncle)
function mergeLidGeometries(a, b) {
  const ga = a.index ? a : a.toIndexed?.() || a, gb = b.index ? b : b;
  const out = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "color"]) {
    const A = ga.attributes[name], B = gb.attributes[name];
    const arr = new Float32Array(A.array.length + B.array.length);
    arr.set(A.array, 0); arr.set(B.array, A.array.length);
    out.setAttribute(name, new THREE.BufferAttribute(arr, A.itemSize));
  }
  const na = ga.attributes.position.count;
  const ia = ga.index.array, ib = gb.index.array;
  const idx = new (na + gb.attributes.position.count > 65535 ? Uint32Array : Uint16Array)(ia.length + ib.length);
  idx.set(ia, 0);
  for (let i = 0; i < ib.length; i++) idx[ia.length + i] = ib[i] + na;
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
