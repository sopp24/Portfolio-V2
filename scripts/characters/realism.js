// Realism kit: shared helpers for believable adult characters (docs/CHARACTERS.md, "Realism kit").
// Everything here is OPT-IN: nothing in the older characters changes unless their definition calls these helpers or sets the
// matching options (def.brows.strands, def.eyes.real, def.style.lips, ...).
//
//   small maths       rng, v3, polyTube, shapeCloud, surfaceBumps
//   face skin         faceTone            (vertex-colour tone map of a face: redder ears / nose / cheeks, darker lids and under-eye, ...)
//   brows             browStrandParts     (hair-like brows: many thin tapered strands in the brow shape, soft feathered edge)
//   hair              scatterRoots, coilLock, clumpLock, hairPart (coils / feathered clumps on a hair cap, with a darker root layer)
//   hands             realHand            (five fingers with three phalanges, knuckles, nails, a real thumb, relaxed curl, light palms)
//   cloth             bendFolds, edgeRoll (compression folds on the inner side of a bending joint, rolled garment edges)
//
// Coordinates: head helpers work in HEAD-LOCAL space (origin = skull centre, +z forward, +x = the character's left), body helpers in
// CHARACTER space (metres, feet at y = 0, facing +z). Every shape is an SDF { d(x, y, z), c, r } like sdf.js.
import { capsule, ellipsoidAxes, union, fromFn, smoothstep, mix, clamp, noise3, len3, smin, smax } from "./sdf.js";
import { surfaceZ } from "./head.js";
import { withAO, boundsFrom, scalpPoint } from "./parts.js";
import { proximityWeights, HEAD_C } from "./rig.js";

// ---------------------------------------------------------------------------------------------
// small maths
// ---------------------------------------------------------------------------------------------
export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  // rotate `dir` toward `to` by `ang` radians (both unit, roughly orthogonal)
  turn: (dir, to, ang) => { const c = Math.cos(ang), s = Math.sin(ang); const l = Math.hypot(dir[0] * c + to[0] * s, dir[1] * c + to[1] * s, dir[2] * c + to[2] * s) || 1; return [(dir[0] * c + to[0] * s) / l, (dir[1] * c + to[1] * s) / l, (dir[2] * c + to[2] * s) / l]; }
};
export const tintC = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
export const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
export const gauss3 = (p, c, sx, sy, sz) => Math.exp(-(((p[0] - c[0]) / sx) ** 2 + ((p[1] - c[1]) / sy) ** 2 + ((p[2] - c[2]) / sz) ** 2));
export function gradOf(sdf, p, e = 0.0015) {
  const g = [sdf.d(p[0] + e, p[1], p[2]) - sdf.d(p[0] - e, p[1], p[2]), sdf.d(p[0], p[1] + e, p[2]) - sdf.d(p[0], p[1] - e, p[2]), sdf.d(p[0], p[1], p[2] + e) - sdf.d(p[0], p[1], p[2] - e)];
  return v3.norm(g);
}
export function snapTo(sdf, p, iters = 6) {
  let q = p.slice();
  for (let i = 0; i < iters; i++) { const d = sdf.d(q[0], q[1], q[2]); const g = gradOf(sdf, q, 0.0008); q = v3.sub(q, v3.mul(g, d)); }
  return q;
}

// Polyline with a radius per point: the nearest-point distance (minimum over the capsules). Cheap enough for ~30 points.
export function polyTube(pts, radii) {
  const n = pts.length - 1;
  let cx = 0, cy = 0, cz = 0;
  for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; }
  cx /= pts.length; cy /= pts.length; cz /= pts.length;
  let R = 0;
  for (const p of pts) R = Math.max(R, len3(p[0] - cx, p[1] - cy, p[2] - cz));
  const rmax = Math.max(...radii);
  const segs = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[i + 1];
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    segs.push({ a, ab, l2: ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1e-12, r0: radii[i], r1: radii[i + 1] });
  }
  return {
    c: [cx, cy, cz], r: R + rmax,
    d: (x, y, z) => {
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        const s = segs[i], a = s.a, ab = s.ab;
        const t = clamp(((x - a[0]) * ab[0] + (y - a[1]) * ab[1] + (z - a[2]) * ab[2]) / s.l2, 0, 1);
        const dx = x - a[0] - ab[0] * t, dy = y - a[1] - ab[1] * t, dz = z - a[2] - ab[2] * t;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - (s.r0 + (s.r1 - s.r0) * t);
        if (d < best) best = d;
      }
      return best;
    }
  };
}

// Many small shapes in a uniform grid: only the shapes whose bounding sphere is near the query point are evaluated, merged with a smooth
// minimum (k). Used for hundreds of curls, brow hairs, ... `nearest(x, y, z)` returns the index of the closest shape (for colours), -1 if none.
export function shapeCloud(shapes, { k = 0.003, cell = 0.03 } = {}) {
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const s of shapes) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], s.c[a] - s.r); mx[a] = Math.max(mx[a], s.c[a] + s.r); }
  const dim = [0, 1, 2].map((a) => Math.max(1, Math.ceil((mx[a] - mn[a]) / cell)));
  const grid = new Array(dim[0] * dim[1] * dim[2]);
  const idx = (i, j, l) => i + dim[0] * (j + dim[1] * l);
  const margin = k + 0.004;
  shapes.forEach((s, id) => {
    const lo = [0, 1, 2].map((a) => Math.max(0, Math.floor((s.c[a] - s.r - margin - mn[a]) / cell)));
    const hi = [0, 1, 2].map((a) => Math.min(dim[a] - 1, Math.floor((s.c[a] + s.r + margin - mn[a]) / cell)));
    for (let l = lo[2]; l <= hi[2]; l++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) {
      const gi = idx(i, j, l);
      (grid[gi] || (grid[gi] = [])).push(id);
    }
  });
  const cx = (mn[0] + mx[0]) / 2, cy = (mn[1] + mx[1]) / 2, cz = (mn[2] + mx[2]) / 2;
  const R = len3(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) / 2;
  const listAt = (x, y, z) => {
    const i = Math.floor((x - mn[0]) / cell), j = Math.floor((y - mn[1]) / cell), l = Math.floor((z - mn[2]) / cell);
    if (i < 0 || j < 0 || l < 0 || i >= dim[0] || j >= dim[1] || l >= dim[2]) return null;
    return grid[idx(i, j, l)] || null;
  };
  const nearest = (x, y, z) => {
    const list = listAt(x, y, z);
    if (!list) return -1;
    let best = Infinity, bi = -1;
    for (const id of list) { const d = shapes[id].d(x, y, z); if (d < best) { best = d; bi = id; } }
    return bi;
  };
  return {
    c: [cx, cy, cz], r: R + k, nearest, shapes,
    d: (x, y, z) => {
      const list = listAt(x, y, z);
      if (!list) return cell * 0.5;
      let cur = Infinity;
      for (let q = 0; q < list.length; q++) {
        const sh = shapes[list[q]];
        const lower = len3(x - sh.c[0], y - sh.c[1], z - sh.c[2]) - sh.r;
        if (cur < Infinity && lower > cur + k) continue;
        const v = sh.d(x, y, z);
        cur = cur === Infinity ? v : smin(cur, v, k);
      }
      return cur === Infinity ? cell * 0.5 : cur;
    }
  };
}

// Smooth surface bumps / grooves on a shape: each item { a, b (segment ends), w (half width), amp (metres, + = pushed IN, - = out) }
// adds a gaussian profile around the segment. Only evaluated in a thin band around the surface (|d| < band).
export function surfaceBumps(shape, items, { band = 0.012 } = {}) {
  const segs = items.map((q) => {
    const ab = v3.sub(q.b, q.a);
    const reach = q.w * 3;
    return { ...q, ab, l2: v3.dot(ab, ab) || 1e-12, mn: [0, 1, 2].map((i) => Math.min(q.a[i], q.b[i]) - reach), mx: [0, 1, 2].map((i) => Math.max(q.a[i], q.b[i]) + reach) };
  });
  return fromFn((x, y, z) => {
    let v = shape.d(x, y, z);
    if (v > band || v < -band) return v;
    for (let i = 0; i < segs.length; i++) {
      const q = segs[i];
      if (x < q.mn[0] || y < q.mn[1] || z < q.mn[2] || x > q.mx[0] || y > q.mx[1] || z > q.mx[2]) continue;
      const t = clamp(((x - q.a[0]) * q.ab[0] + (y - q.a[1]) * q.ab[1] + (z - q.a[2]) * q.ab[2]) / q.l2, 0, 1);
      const dx = x - q.a[0] - q.ab[0] * t, dy = y - q.a[1] - q.ab[1] * t, dz = z - q.a[2] - q.ab[2] * t;
      v += q.amp * Math.exp(-(dx * dx + dy * dy + dz * dz) / (q.w * q.w));
    }
    return v;
  }, shape.c, shape.r + 0.01);
}

// ---------------------------------------------------------------------------------------------
// FACE SKIN TONE (head-local). Realistic tone variation baked in the vertex colours, on top of the base skin colour:
//   redder: ears, nose tip, cheeks (blood flow);   darker: eyelids, lid crease, under-eye, around the mouth, under the jaw, hairline;
//   lighter: forehead centre, nose bridge, cheekbone tops (where deep skin catches light);   low-frequency mottling.
// L = landmarks (head-local): { eyes: [[x,y,z], [x,y,z]], noseTip: [x,y,z], mouth: [x,y,z] (centre of the lip line), mouthW (half width),
//   ears: [[x,y,z], [x,y,z]], chin: [x,y,z], hairline (y of the front hairline), jawY (y of the jaw line) }.
// o = strengths (0 disables a term): { red, lids, underEye, perioral, highlight, ears, neck, mottle, depth (0 light .. 1 deep skin) }.
// Returns (p, c) => c' : apply to a colour that already holds the base skin colour.
// ---------------------------------------------------------------------------------------------
export function faceTone(L, o = {}) {
  const k = { red: 1, lids: 1, underEye: 1, perioral: 1, highlight: 1, ears: 1, neck: 1, mottle: 1, depth: 1, seed: 3, ...o };
  const [eL, eR] = L.eyes;
  const deep = clamp(k.depth, 0, 1);
  return (p, c) => {
    let out = c.slice();
    const base = c;
    const lum = 0.2126 * base[0] + 0.7152 * base[1] + 0.0722 * base[2] + 1e-4;
    // blood-rich, warmer areas: redness = more red, less green / blue, at the same lightness
    const redden = (col, amt) => [col[0] * (1 + 0.1 * amt), col[1] * (1 - 0.1 * amt), col[2] * (1 - 0.06 * amt)];
    let red = 0;
    for (const s of [-1, 1]) {
      const eye = s > 0 ? (eL[0] > 0 ? eL : eR) : (eL[0] > 0 ? eR : eL);
      red += 0.55 * gauss3(p, [eye[0] + s * 0.016, eye[1] - 0.03, eye[2] - 0.002], 0.016, 0.014, 0.03);    // cheeks
      red += 0.25 * gauss3(p, [s * (L.mouthW ?? 0.025), (L.mouth?.[1] ?? -0.06), (L.mouth?.[2] ?? 0.09) - 0.005], 0.007, 0.008, 0.02); // mouth corners
    }
    red += 0.7 * gauss3(p, L.noseTip, 0.011, 0.009, 0.014);                                                     // nose tip + alae
    if (L.ears) for (const ear of L.ears) red += 0.8 * k.ears * gauss3(p, ear, 0.01, 0.026, 0.02);              // ears
    if (L.chin) red += 0.2 * gauss3(p, L.chin, 0.014, 0.01, 0.02);
    out = redden(out, clamp(red * k.red, 0, 1.2));
    let dark = 0;
    for (const eye of [eL, eR]) {
      const sx = Math.sign(eye[0]);
      dark += 0.17 * k.lids * gauss3(p, [eye[0] + sx * 0.002, eye[1] + 0.007, eye[2] + 0.008], 0.014, 0.007, 0.016);       // upper lid
      dark += 0.13 * k.lids * gauss3(p, [eye[0] + sx * 0.001, eye[1] + 0.0125, eye[2] + 0.006], 0.016, 0.0035, 0.016);     // lid crease
      dark += 0.17 * k.underEye * gauss3(p, [eye[0] - sx * 0.003, eye[1] - 0.0115, eye[2] + 0.007], 0.012, 0.0055, 0.016); // under-eye
      dark += 0.12 * k.underEye * gauss3(p, [eye[0] - sx * 0.012, eye[1] - 0.002, eye[2] + 0.004], 0.0045, 0.008, 0.014);   // inner corner
    }
    if (L.mouth) dark += 0.09 * k.perioral * gauss3(p, [L.mouth[0], L.mouth[1] - 0.002, L.mouth[2] - 0.004], 0.03, 0.022, 0.03);
    if (L.jawY !== undefined) dark += 0.16 * k.neck * smoothstep(L.jawY + 0.012, L.jawY - 0.03, p[1]) * smoothstep(-0.02, 0.04, p[2] + 0.04);
    if (L.hairline !== undefined) dark += 0.12 * smoothstep(L.hairline - 0.018, L.hairline + 0.004, p[1]) * smoothstep(0.0, 0.05, p[2]);
    out = shade(out, 1 - clamp(dark, 0, 0.45));
    // light-catching planes: forehead centre, nose bridge, cheekbone tops (stronger on deep skin)
    let hl = 0;
    hl += 0.5 * gauss3(p, [0, (L.hairline ?? 0.08) - 0.03, 0.09], 0.024, 0.018, 0.03);
    hl += 0.6 * gauss3(p, [0, L.noseTip[1] + 0.03, L.noseTip[2] - 0.016], 0.005, 0.016, 0.016);
    for (const eye of [eL, eR]) hl += 0.35 * gauss3(p, [eye[0] * 1.35, eye[1] - 0.017, eye[2] + 0.002], 0.011, 0.007, 0.02);
    hl *= k.highlight * (0.35 + 0.65 * deep);
    out = [out[0] * (1 + 0.075 * hl) + 0.01 * hl, out[1] * (1 + 0.085 * hl) + 0.008 * hl, out[2] * (1 + 0.08 * hl) + 0.006 * hl];
    // mottling: soft, low-frequency patches (+-3 %), no white noise
    if (k.mottle > 0) {
      const n = noise3(p[0] * 60 + k.seed, p[1] * 60, p[2] * 60) - 0.5 + (noise3(p[0] * 150, p[1] * 150 + k.seed, p[2] * 150) - 0.5) * 0.5;
      const m = 1 + n * 0.07 * k.mottle;
      out = [out[0] * m, out[1] * (1 + n * 0.08 * k.mottle), out[2] * (1 + n * 0.085 * k.mottle)];
    }
    // keep the overall lightness of the skin (the terms above only redistribute it)
    void lum;
    return out;
  };
}

// ---------------------------------------------------------------------------------------------
// BROWS (head-local). A brow is a 2D mask on the face (x = distance from the mid-line, y = height): a tall head at the inner end, an arched
// body, a thin tail. b = { x0, x1 (inner / outer end), y (height of the inner head's centre), arch (rise of the body, metres), tail (drop
// of the tail end), h (half height of the head), length (scales x1 - x0) }.
// browMask(b)(ax, y) -> { k: 0..1 coverage (soft edge), u: 0..1 along the brow, v: -1..1 across (bottom .. top) } or null outside.
// ---------------------------------------------------------------------------------------------
export const BROW_DEFAULTS = { x0: 0.0115, x1: 0.0565, y: 0.0262, arch: 0.0062, tail: 0.0012, peak: 0.66, h: 0.0052, length: 1, softness: 0.25 };
export function browCurve(b0) {
  const b = { ...BROW_DEFAULTS, ...b0 };
  const x1 = b.x0 + (b.x1 - b.x0) * b.length;
  const centre = (u) => {
    // rises to the arch peak, then falls to the tail
    const up = u < b.peak ? Math.sin((u / b.peak) * Math.PI / 2) : 1 - (1 - Math.cos(((u - b.peak) / (1 - b.peak)) * Math.PI / 2)) * (1 + b.tail / Math.max(b.arch, 1e-4));
    return b.y + b.arch * up;
  };
  const half = (u) => b.h * (u < 0.16 ? 0.62 + 0.38 * Math.sin((Math.max(0, u) / 0.16) * Math.PI / 2) : mix(1, 0.2, Math.pow((u - 0.16) / 0.84, 1.25)));
  return { b, x0: b.x0, x1, centre, half };
}
export function browMask(b0) {
  const C = browCurve(b0);
  return (ax, y) => {
    const u = (ax - C.x0) / (C.x1 - C.x0);
    if (u < -0.08 || u > 1.06) return null;
    const uc = clamp(u, 0, 1);
    const yc = C.centre(uc), hh = C.half(uc);
    const v = (y - yc) / hh;
    if (Math.abs(v) > 1.5) return null;
    const soft = C.b.softness;
    const kAcross = 1 - smoothstep(1 - soft, 1 + soft, Math.abs(v));
    const kEnds = smoothstep(-0.07, 0.1, u) * (1 - smoothstep(0.88, 1.06, u));
    return { k: kAcross * kEnds, u: uc, v };
  };
}

// Hair-like brows: a thin, soft-edged base layer lying on the skin (the dense part of the brow, combed with fine grooves along the hair
// direction, its colour fading into the skin at the edge: no slab edge) and many thin tapered strands on top, rooted inside the brow mask,
// growing up at the inner head, then laterally, the upper and lower rows converging on the centre line (herringbone), the tail pointing
// slightly down. hi: ~220 fine strands; lo: ~50 (the layer carries the shape). One part per brow, rigid on the head.
// def.brows = { strands: true, color, x0, x1, y, arch, tail, peak, h, length, density (1), r (strand radius, metres; default by LOD), voxel,
//   len (strand length scale, 1), lift (how far strands rise off the skin, metres), layer (0..1, base-layer strength), seed,
//   material ("skin": matte, blends into the face and shares the skin draw call; "hair" for glossy brows),
//   skin (edge-blend colour, defaults to def.skin) }
export function browStrandParts(head, def, q, HS = 1) {
  const hc = HEAD_C;
  const b = { color: [0.05, 0.04, 0.036], density: 1, len: 1, lift: 0.0003, layer: 1, seed: 7, material: "skin", ...(def.brows || {}) };
  const hi = q.brow.h < 0.0013;
  const r0 = b.r ?? (hi ? 0.00027 : 0.00042);
  const h = b.voxel ?? (hi ? 0.00028 : 0.00042);
  const C = browCurve(b);
  const mask = browMask(b);
  const sk = head.raw;
  const skinC = b.skin || def.skin || [0.3, 0.2, 0.17];
  const toLocal = (p) => [(p[0] - hc[0]) / HS, (p[1] - hc[1]) / HS, (p[2] - hc[2]) / HS];
  // hair direction (angle in the face plane, 0 = lateral) at a point of the mask
  const dirAt = (m) => {
    const headZone = 1 - smoothstep(0.08, 0.26, m.u);
    const conv = -m.v * 0.3 * (1 - headZone);
    const slope = (C.centre(Math.min(1, m.u + 0.05)) - C.centre(Math.max(0, m.u - 0.05))) / (0.1 * (C.x1 - C.x0));
    return { ang: mix(Math.atan(slope) + conv, 1.25 - 0.25 * (m.v + 1) * 0.5, headZone), headZone };
  };
  const parts = [];
  for (const [name, s] of [["browL", 1], ["browR", -1]]) {
    const rand = rng((b.seed + (s > 0 ? 11 : 29)) >>> 0);
    const strands = [], tones = [];
    const target = Math.round((hi ? 220 : 50) * b.density);
    const roots = [];
    const minD = (hi ? 0.0011 : 0.0024) / Math.sqrt(b.density);
    for (let i = 0; i < target * 40 && strands.length < target; i++) {
      const ax = C.x0 - 0.001 + rand() * (C.x1 - C.x0 + 0.002);
      const u = (ax - C.x0) / (C.x1 - C.x0);
      const yc = C.centre(clamp(u, 0, 1)), hh = C.half(clamp(u, 0, 1));
      const y = yc + (rand() * 2 - 1) * hh * 1.05;
      const m = mask(ax, y);
      if (!m || rand() > m.k * (0.6 + 0.4 * (1 - u * 0.5))) continue;
      if (roots.some((r) => Math.hypot(r[0] - ax, r[1] - y) < minD)) continue;
      roots.push([ax, y]);
      const { ang: a0, headZone } = dirAt(m);
      const ang = a0 + (rand() - 0.5) * 0.28;
      const L = (hi ? 0.0068 : 0.0072) * b.len * mix(0.75, 1.05, rand()) * (m.u > 0.85 ? 0.75 : 1) * (headZone > 0.5 ? 0.75 : 1);
      // walk over the skin
      const pts = [], rad = [];
      const n = 4;
      let p = [s * ax, y, surfaceZ(sk, s * ax, y, 0.16, 0.0) - 0.0001];
      const d2 = [Math.cos(ang) * s, Math.sin(ang), 0];
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const g = gradOf(sk, p, 0.0008);
        const lift = b.lift * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.5) * (1 - 0.5 * t) + (b.layer > 0 ? 0.0004 * m.k * (1 - t) : 0);
        pts.push(v3.add(p, v3.mul(g, lift + 0.00005)));
        rad.push(r0 * (k === 0 ? 0.9 : mix(1, 0.35, Math.pow(t, 1.2))) * mix(0.85, 1.1, rand()));
        let dir = v3.sub(d2, v3.mul(g, v3.dot(d2, g)));
        dir = v3.norm(dir);
        p = v3.add(p, v3.mul(dir, L / n));
        p = v3.sub(p, v3.mul(g, sk.d(p[0], p[1], p[2])));
      }
      strands.push(polyTube(pts.map((c) => [c[0] * HS + hc[0], c[1] * HS + hc[1], c[2] * HS + hc[2]]), rad.map((r) => r * HS)));
      tones.push(clamp(1 - m.k, 0, 1) * 0.45 + (rand() < 0.15 ? 0.2 : 0));
    }
    const cloud = strands.length ? shapeCloud(strands, { k: hi ? 0.0002 : 0.0003, cell: 0.006 }) : null;
    // base layer: from 0.5 mm under the skin to 0.12 .. 0.55 mm above it (by coverage), cut where the coverage fades out; fine combed grooves
    const layerT = 0.00014 * b.layer;
    const layer = {
      c: [s * 0.034 * HS + hc[0], 0.03 * HS + hc[1], 0.075 * HS + hc[2]], r: 0.04 * HS,
      d: (x, y, z) => {
        const lp = toLocal([x, y, z]);
        if (lp[0] * s < 0.004) return 0.002;
        const m = mask(s * lp[0], lp[1]);
        if (!m || m.k < 0.04) return 0.0015;
        const ds = sk.d(lp[0], lp[1], lp[2]);
        if (ds > 0.004 || ds < -0.004) return Math.abs(ds) * HS;
        const { ang } = dirAt(m);
        const across = (-Math.sin(ang) * s * lp[0] + Math.cos(ang) * lp[1]) / 0.00075 + 2 * noise3(lp[0] * 900, lp[1] * 900, 1.7);
        const groove = 0.00005 * (Math.pow(Math.abs(Math.sin(Math.PI * across)), 0.6) - 0.6) * m.k;
        const top = ds - (0.0001 + layerT * Math.pow(m.k, 0.8)) - groove;
        const bottom = -(ds + 0.0005);
        return Math.max(top, bottom, (0.06 - m.k) * 0.004) * HS;
      }
    };
    const shape = cloud && b.layer > 0 ? { c: layer.c, r: layer.r + 0.01, d: (x, y, z) => smin(layer.d(x, y, z), cloud.d(x, y, z), 0.00012 * HS) } : cloud || layer;
    const ptsAll = [];
    for (let u = 0; u <= 1.001; u += 0.1) ptsAll.push([s * (C.x0 + (C.x1 - C.x0) * u) * HS + hc[0], C.centre(u) * HS + hc[1], surfaceZ(sk, s * (C.x0 + (C.x1 - C.x0) * u), C.centre(u), 0.16, 0) * HS + hc[2]]);
    const bb = boundsFrom(ptsAll, 0.011 * HS);
    const color = (p) => {
      const lp = toLocal(p);
      const m = mask(s * lp[0], lp[1]);
      const cov = m ? m.k : 0;
      let c = tintC(skinC.map((v) => v * 0.85), b.color, Math.pow(cov, 0.8) * 0.68);  // the layer: skin at the edge -> brow colour inside
      if (cloud) {
        const ds = cloud.d(p[0], p[1], p[2]);
        if (ds < 0.0003 * HS) {
          const id = cloud.nearest(p[0], p[1], p[2]);
          const t = id < 0 ? 0.3 : tones[id];
          c = tintC(c, tintC(b.color, skinC, t * 0.5), 1 - smoothstep(0.0, 0.0003 * HS, ds));
        }
      }
      return c;
    };
    parts.push({
      name, material: b.material, shape, min: bb.min, max: bb.max, h, tris: q.brow.tris, lipschitz: 1.3, error: 0.006,
      color: withAO(color, shape, { small: 0.0008, large: 0.003, strength: 0.25 }), rigid: "head", lockBorder: false
    });
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------
// HAIR (head-local). Build a hair part from a CAP (the root layer: a shell over the scalp, thin at the hairline so it feathers into the
// skin, e.g. parts.js hairShell(...)) and LOCKS laid over it:
//   scatterRoots(surf, opts)   evenly spread roots on the hair surface (Poisson-style rejection), filtered by your own `accept`;
//   coilLock(surf, root, dir)  a springy coil / ringlet that crawls over the surface (tight curls, afro-textured, permed hair);
//   waveLock(opts)             a loose wavy curl hanging free (fringe curls, flyaways);
//   clumpLock(path, opts)      a feathered clump: a flattened lock made of several sub-strands with grooves between them and split,
//                              tapered tips (straight / wavy hair: quiffs, feathered 80s layers, fringes);
//   hairPart(ctx, opts)        unions cap + locks (grid-accelerated), colours them (darker, denser roots, per-lock tone, lighter tips),
//                              bakes AO and returns the part spec (rigid on the head).
// ---------------------------------------------------------------------------------------------
// opts: { count, minDist, seed, C (ray centre, head-local), sample(rand) -> [azimuth, elevation] (degrees, see parts.js scalpPoint),
//   accept({ p, n, az, el }, rand) -> boolean, tries }
export function scatterRoots(surf, { count, minDist, seed = 1, C = [0, 0.032, -0.012], sample = null, accept = null, tries = 30, existing = [] }) {
  const rand = rng(seed);
  const roots = [];
  const all = existing.slice();
  const pick = sample || ((r) => [(r() * 2 - 1) * 180, (Math.asin(clamp(-0.45 + r() * 1.45, -1, 1)) * 180) / Math.PI]);
  for (let i = 0; i < count * tries && roots.length < count; i++) {
    const [az, el] = pick(rand);
    const { p, n } = scalpPoint(surf, az, el, C);
    if (accept && !accept({ p, n, az, el }, rand)) continue;
    let ok = true;
    for (const q of all) { const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2]; if (dx * dx + dy * dy + dz * dz < minDist * minDist) { ok = false; break; } }
    if (!ok) continue;
    all.push(p);
    roots.push({ p, n, az, el });
  }
  return roots;
}

// A coil crawling over `surf` (an SDF of the hair surface): starts at `start`, walks along dir0 (bent by gravity, clinging to the surface at
// height `hover`), and winds a helix of radius A and pitch wl around that path. opts: { len, step, hover, grav, A, wl, phase, r (tube
// radius), tipCurl (0..1: the tip winds into a tighter ringlet), lift (0..1: how much the coil rises off the surface towards its end),
// frizz (random jitter, metres), seed }
export function coilLock(surf, start, dir0, { len, step = 0.0028, hover = 0.0032, grav = 0.3, A = 0.003, wl = 0.009, phase = 0, r = 0.0022, tipCurl = 0, lift = 0, frizz = 0, seed = 1 }) {
  const N = Math.max(8, Math.round(len / step));
  const c = [], nn = [];
  let p = start.slice(), dir = v3.norm(dir0);
  for (let i = 0; i <= N; i++) {
    const g = gradOf(surf, p, 0.002);
    c.push(p.slice()); nn.push(g);
    const dn = v3.dot(dir, g);
    dir = v3.norm(v3.add(v3.sub(dir, v3.mul(g, dn * 0.9)), v3.mul([0, -1, 0], grav * (0.4 + i / N) * 0.5)));
    p = v3.add(p, v3.mul(dir, step));
    const d = surf.d(p[0], p[1], p[2]);
    const want = hover + lift * 0.006 * (i / N) ** 2;
    p = v3.sub(p, v3.mul(g, (d - want) * 0.75));
  }
  const rand = rng(seed);
  const pts = [], rad = [];
  let ph = phase;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = c[Math.max(0, i - 1)], b = c[Math.min(N, i + 1)];
    const T = v3.norm(v3.sub(b, a));
    const nrm = v3.norm(v3.sub(nn[i], v3.mul(T, v3.dot(nn[i], T))));
    const B = v3.cross(T, nrm);
    const tight = 1 + tipCurl * smoothstep(0.55, 1, t);
    const ramp = smoothstep(0, 0.12, t) * (1 - 0.3 * t) * (1 - 0.35 * tipCurl * smoothstep(0.6, 1, t));
    ph += (step / wl) * Math.PI * 2 * tight;
    const off = A * ramp;
    let q = v3.add(c[i], v3.add(v3.mul(nrm, Math.sin(ph) * off * 0.9), v3.mul(B, Math.cos(ph) * off)));
    if (frizz > 0) q = v3.add(q, [(rand() - 0.5) * frizz, (rand() - 0.5) * frizz, (rand() - 0.5) * frizz]);
    pts.push(q);
    rad.push(r * (t < 0.06 ? 0.75 + t * 4 : 1) * (1 - 0.5 * t * t));
  }
  return polyTube(pts, rad);
}

// A loose wavy curl hanging from p: { p, dir, len, amp (wave radius), waves (turns), r, droop, side (+1 / -1 handedness), n (samples) }
export function waveLock({ p, dir, len, amp, waves, r, droop = 0, side = 1, n = 18 }) {
  const a = v3.norm(dir);
  let u = v3.cross(a, [0, 0, 1]);
  if (v3.len(u) < 0.2) u = v3.cross(a, [1, 0, 0]);
  u = v3.norm(u);
  const w = v3.cross(a, u);
  const pts = [], rad = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, ang = waves * 2 * Math.PI * t;
    const rho = amp * (0.3 + 0.7 * t);
    pts.push([
      p[0] + a[0] * len * t + u[0] * Math.cos(ang) * rho * side + w[0] * Math.sin(ang) * rho,
      p[1] + a[1] * len * t + u[1] * Math.cos(ang) * rho * side + w[1] * Math.sin(ang) * rho - droop * t * t,
      p[2] + a[2] * len * t + u[2] * Math.cos(ang) * rho * side + w[2] * Math.sin(ang) * rho
    ]);
    rad.push(r * (1 - 0.72 * Math.pow(t, 1.6)));
  }
  return polyTube(pts, rad);
}

// A feathered clump: a lock that is wide and thin (lens cross-section) along `path` (points, head-local), made of `strands` parallel
// sub-strands: grooves run along it, and the last `split` fraction separates into tapered tips that fan out a little. The flat side faces
// away from `center` (lies on the head like hair). opts: { width: [w0, w1], thick: [t0, t1], strands (3..6), groove (0..1 depth),
// split (0..0.6), fan (radians), center, twist (radians over the length), seed }
export function clumpLock(path, { width = [0.012, 0.006], thick = [0.004, 0.0018], strands = 4, groove = 0.35, split = 0.3, fan = 0.25, center = [0, 0.02, -0.01], twist = 0, seed = 1 } = {}) {
  const n = path.length - 1;
  let cx = 0, cy = 0, cz = 0;
  for (const q of path) { cx += q[0]; cy += q[1]; cz += q[2]; }
  cx /= path.length; cy /= path.length; cz /= path.length;
  let R = 0;
  for (const q of path) R = Math.max(R, len3(q[0] - cx, q[1] - cy, q[2] - cz));
  const rand = rng(seed);
  const jitter = Array.from({ length: strands }, () => (rand() - 0.5) * 0.4);
  const tipLen = Array.from({ length: strands }, () => 1 - rand() * 0.25 * split);
  const wmax = Math.max(width[0], width[1]), tmax = Math.max(thick[0], thick[1]);
  return {
    c: [cx, cy, cz], r: R + wmax + tmax,
    d: (x, y, z) => {
      let best = Infinity, bt = 0, qx = 0, qy = 0, qz = 0, tx0 = 0, ty0 = 0, tz0 = 0;
      for (let i = 0; i < n; i++) {
        const a = path[i], b = path[i + 1];
        const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
        const l2 = abx * abx + aby * aby + abz * abz || 1e-12;
        const t = clamp(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / l2, 0, 1);
        const px = a[0] + abx * t, py = a[1] + aby * t, pz = a[2] + abz * t;
        const dd = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2;
        if (dd < best) { best = dd; bt = (i + t) / n; qx = px; qy = py; qz = pz; const l = Math.sqrt(l2); tx0 = abx / l; ty0 = aby / l; tz0 = abz / l; }
      }
      // local frame: N = away from the head centre (thin axis), S = across the lock (wide axis)
      let nx = qx - center[0], ny = qy - center[1], nz = qz - center[2];
      const tn = nx * tx0 + ny * ty0 + nz * tz0;
      nx -= tn * tx0; ny -= tn * ty0; nz -= tn * tz0;
      const nl = len3(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      let sx = ty0 * nz - tz0 * ny, sy = tz0 * nx - tx0 * nz, sz = tx0 * ny - ty0 * nx;
      if (twist) { const ca = Math.cos(twist * bt), sa = Math.sin(twist * bt); const nx2 = nx * ca + sx * sa, ny2 = ny * ca + sy * sa, nz2 = nz * ca + sz * sa; sx = sx * ca - nx * sa; sy = sy * ca - ny * sa; sz = sz * ca - nz * sa; nx = nx2; ny = ny2; nz = nz2; }
      const vx = x - qx, vy = y - qy, vz = z - qz;
      const vn = vx * nx + vy * ny + vz * nz, vs = vx * sx + vy * sy + vz * sz;
      const prof = Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + bt * 0.88)), 0.55);
      const w = mix(width[0], width[1], bt) * Math.max(0.15, prof), th = mix(thick[0], thick[1], bt) * Math.max(0.3, prof);
      // sub-strands: positions across the lock; past the split point they separate and fan out
      const sp = smoothstep(1 - split, 1, bt);
      let dmin = Infinity;
      for (let k = 0; k < strands; k++) {
        const off = ((k + 0.5) / strands - 0.5) * 2 + jitter[k] * 0.3;           // -1 .. 1 across
        const cs = off * w * (1 + sp * fan * 2.5);
        const rs = (w / strands) * (1.25 - 0.6 * sp) * (bt > tipLen[k] ? Math.max(0, 1 - (bt - tipLen[k]) * 12) : 1);
        const rt = th * (1 - 0.45 * sp);
        if (rs <= 1e-5) continue;
        const ds = Math.sqrt(((vs - cs) / rs) ** 2 + (vn / rt) ** 2);
        const dk = (ds - 1) * Math.min(rs, rt);
        dmin = sp > 0.02 ? Math.min(dmin, dk) : smin(dmin === Infinity ? dk : dmin, dk, groove > 0 ? Math.min(rs, rt) * (1.2 - groove) : 0.001);
      }
      // the solid lens core keeps the lock in one piece before the split (grooves only on the surface)
      const core = (Math.sqrt((vs / (w * 0.92)) ** 2 + (vn / (th * 0.8)) ** 2) - 1) * Math.min(w, th) * 0.92;
      return sp < 0.5 ? smin(dmin, core + th * 0.25 * groove * (1 - sp), th * 0.5) : dmin;
    }
  };
}

// Union of a cap and locks, coloured and AO-baked. opts: { name, cap (SDF, head-local), locks (SDFs, head-local), k (lock blend), capK,
//   color: { root, base, tip, var (0..1 per-lock tone spread), cap (root-layer colour) }, h, tris, error, bounds (head-local {min, max}),
//   hairline(lp) -> 0..1 (1 at the hairline edge: colour fades towards skinEdge), skinEdge, ao }. ctx = the character-builder context.
export function hairPart(ctx, { name = "hair", cap = null, locks = [], k = 0.003, capK = 0.004, color, h, tris, error = 0.006, bounds, hairline = null, skinEdge = null, ao = { small: 0.005, large: 0.02, strength: 0.65 }, lipschitz = 1.5, cell = 0.03 }) {
  const cloud = locks.length ? shapeCloud(locks, { k, cell }) : null;
  const local = cap && cloud ? fromFn((x, y, z) => {
    const a = cap.d(x, y, z);
    if (a > 0.05) return a;
    return smin(a, cloud.d(x, y, z), capK);
  }, cap.c, cap.r + 0.06) : (cap || cloud);
  const world = ctx.place(local);
  const C = { root: [0.02, 0.018, 0.018], base: [0.04, 0.034, 0.032], tip: [0.06, 0.05, 0.045], var: 0.35, cap: null, ...color };
  const hs = ctx.HS, hc = ctx.hc;
  const colorFn = (p) => {
    const lp = ctx.local(p);
    let c;
    const dCap = cap ? cap.d(lp[0], lp[1], lp[2]) : 1;
    const id = cloud ? cloud.nearest(lp[0], lp[1], lp[2]) : -1;
    const dLock = id >= 0 ? cloud.shapes[id].d(lp[0], lp[1], lp[2]) : 1;
    if (id >= 0 && dLock < dCap + 0.0008) {
      const kk = 1 + C.var * ((((id * 2654435761) >>> 0) % 1000) / 1000 - 0.5);
      // distance from the cap = how far out on the lock (tips lighter)
      const out = cap ? smoothstep(0.0, 0.012, dCap) : 0.5;
      c = tintC(C.base, C.tip, out).map((v) => v * kk);
    } else {
      c = (C.cap || C.root).slice();
    }
    // roots: darker and denser near the scalp
    if (cap) c = tintC(c, C.root, (1 - smoothstep(-0.002, 0.006, dCap)) * 0.6);
    if (hairline && skinEdge) c = tintC(c, skinEdge, clamp(hairline(lp), 0, 1));
    return c;
  };
  const b = bounds || { min: [-0.135, -0.1, -0.17], max: [0.135, 0.2, 0.15] };
  return {
    name, material: "hair", shape: world, min: b.min.map((v, i) => v * hs + hc[i]), max: b.max.map((v, i) => v * hs + hc[i]), h, tris, lipschitz, error,
    color: withAO(colorFn, world, ao), rigid: "head", lockBorder: true, cloud
  };
}
