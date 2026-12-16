// Realism kit: shared helpers for believable adult characters (docs/CHARACTERS.md, "Realism kit").
// Everything here is OPT-IN: nothing in the older characters changes unless their definition calls these helpers or sets the
// matching options (def.brows.strands, def.eyes.real, def.style.lips, ...).
//
//   small maths       rng, v3, polyTube, shapeCloud, surfaceBumps
//   face skin         faceTone            (vertex-colour tone map of a face: redder ears / nose / cheeks, darker lids and under-eye, ...)
//   brows             browStrandParts     (hair-like brows: many thin tapered strands in the brow shape, soft feathered edge)
//   hair              scatterRoots, coilLock, clumpLock, hairPart (coils / feathered clumps on a hair cap, with a darker root layer)
//   hands             realHandPart        (five fingers with three phalanges, knuckles, nails, a real thumb, relaxed curl, light palms)
//   facial hair       beardPart           (short trimmed beard + moustache shell over the skin, skinned with the jaw)
//   volume hair       curlVolumeHair      (big curly hair: a volume with curl clusters and ringlets, see below)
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
    if (u < -0.08 - 0.05 * (C.b.innerSoft || 0) || u > 1.06) return null;
    const uc = clamp(u, 0, 1);
    const yc = C.centre(uc), hh = C.half(uc);
    const v = (y - yc) / hh;
    if (Math.abs(v) > 1.5) return null;
    const soft = C.b.softness;
    const kAcross = 1 - smoothstep(1 - soft, 1 + soft, Math.abs(v));
    const is = C.b.innerSoft || 0;   // phase 7: a softer inner head (lo brows: no blunt, cut-off inner end)
    const kEnds = smoothstep(-0.07 - 0.04 * is, 0.1 + 0.14 * is, u) * (1 - smoothstep(0.88, 1.06, u));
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
  const hi = q.brow.h < 0.0013;
  // def.brows.lo = { ... }: overrides for the low LOD only (phase 7: customer A's lo brows broke into tufts). Extra options used there:
  //   edgeMin (strands root only where the mask coverage is above it), clip (a strand stops where it would leave the mask: no stray hair
  //   beyond the brow's outline), smooth (blend radius between the strands and the layer, metres)
  const b = { color: [0.05, 0.04, 0.036], density: 1, len: 1, lift: 0.0003, layer: 1, seed: 7, material: "skin", edgeMin: 0, clip: false, ...(def.brows || {}), ...((!hi && def.brows && def.brows.lo) || {}) };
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
      if (!m || m.k < b.edgeMin || rand() > m.k * (0.6 + 0.4 * (1 - u * 0.5))) continue;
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
        if (b.clip && k > 1) { const mk = mask(s * p[0], p[1]); if (!mk || mk.k < 0.25) break; }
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
      tones.push((clamp(1 - m.k, 0, 1) * 0.45 + (rand() < 0.15 ? 0.2 : 0)) * (b.toneVar ?? 1));   // toneVar < 1: calmer strand tones (lo: big triangles turn tone changes into blotches)
    }
    const cloud = strands.length ? shapeCloud(strands, { k: hi ? 0.0002 : 0.0003, cell: 0.006 }) : null;
    const smoothK = b.smooth ?? 0.00012;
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
    const shape = cloud && b.layer > 0 ? { c: layer.c, r: layer.r + 0.01, d: (x, y, z) => smin(layer.d(x, y, z), cloud.d(x, y, z), smoothK * HS) } : cloud || layer;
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
      name, material: b.material, shape, min: bb.min, max: bb.max, h, tris: q.brow.tris, lipschitz: 1.3, error: hi ? 0.035 : 0.05,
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
// far: locks may hang far from the cap (phase 11: long curls falling to the shoulders); otherwise they are ignored > 5 cm away from it
export function hairPart(ctx, { name = "hair", cap = null, locks = [], k = 0.003, capK = 0.004, color, h, tris, error = 0.006, bounds, hairline = null, skinEdge = null, ao = { small: 0.005, large: 0.02, strength: 0.65 }, lipschitz = 1.5, cell = 0.03, far = false }) {
  const cloud = locks.length ? shapeCloud(locks, { k, cell }) : null;
  const local = cap && cloud ? fromFn((x, y, z) => {
    const a = cap.d(x, y, z);
    if (a > 0.05) return far ? Math.min(a, cloud.d(x, y, z)) : a;
    return smin(a, cloud.d(x, y, z), capK);
  }, cap.c, cap.r + (far ? 0.2 : 0.06)) : (cap || cloud);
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
      // phase 12 (C.shine = { color, k }): a light crescent on the upper front of each round curl (curl clusters carry their axis), so a
      // mass of black curls still reads as curls at shop distance
      const L = cloud.shapes[id];
      if (C.shine && L.ax && dLock > -0.003) {
        const qx = lp[0] - L.c[0], qy = lp[1] - L.c[1], qz = lp[2] - L.c[2];
        const ql = Math.hypot(qx, qy, qz) || 1;
        const lx = L.ax[0] * 0.8, ly = L.ax[1] * 0.8 + 0.75, lz = L.ax[2] * 0.8 + 0.3;
        const ll = Math.hypot(lx, ly, lz) || 1;
        const dd = (qx * lx + qy * ly + qz * lz) / (ql * ll);
        c = tintC(c, C.shine.color, smoothstep(C.shine.lo ?? 0.5, C.shine.hi ?? 0.78, dd) * (C.shine.k ?? 1) * smoothstep(0.0005, 0.004, dCap));
      }
    } else {
      c = (C.cap || C.root).slice();
      // the cap's very edge takes the skin colour (its stepped low-LOD silhouette fades into the skin); locks hanging below it keep theirs
      if (hairline && skinEdge) c = tintC(c, skinEdge, clamp(hairline(lp), 0, 1));
    }
    // roots: darker and denser near the scalp
    if (cap) c = tintC(c, C.root, (1 - smoothstep(-0.002, 0.006, dCap)) * 0.6);
    return c;
  };
  const b = bounds || { min: [-0.135, -0.1, -0.17], max: [0.135, 0.2, 0.15] };
  return {
    name, material: "hair", shape: world, min: b.min.map((v, i) => v * hs + hc[i]), max: b.max.map((v, i) => v * hs + hc[i]), h, tris, lipschitz, error,
    color: withAO(colorFn, world, ao), rigid: "head", lockBorder: true, cloud
  };
}

// ---------------------------------------------------------------------------------------------
// HANDS (character space). realHandPart(): a believable adult hand built in the wrist frame of the skeleton's rest pose (the arms hang at
// the sides, palms facing the thighs): an elliptic wrist, a palm with thenar / hypothenar pads and a flatter back, the metacarpal heads as
// knuckle bumps on the back of the hand, four fingers of three phalanges each (joint creases, PIP / DIP knuckles, finger pads, nails) and a
// thumb (metacarpal + two phalanges, nail) that leaves the palm at the side. Relaxed curl (curl 0 = flat, 1 = relaxed, 1.6 = loose fist).
// Colours: back of the hand = skin (knuckles a touch darker / redder), palm and the palmar side of the fingers lighter (opts.palm), nails
// paler with a light free edge, fingertips a little redder. The fingers are rigid on the hand bone (the skeleton has no finger bones).
// opts = { name, side (+1 left, -1 right), skin, palm, nail, size (1 = ~19 cm long), width (1), curl, spread, thumbOut (0..1), q (LOD),
//   fore, bone, upper (bone names for the weights), wrist, elbow (rest joints; default: rig.js) }
// ---------------------------------------------------------------------------------------------
export function realHandPart(o) {
  const s = o.side;
  const size = o.size ?? 1, wid = (o.width ?? 1) * size;
  const curl = o.curl ?? 1, spread = o.spread ?? 1;
  const hi = o.q.hand.h < 0.003;
  const fat = (hi ? 1 : 1.14) * (o.fat ?? 1);
  const Wr = o.wrist || [s * 0.285, 0.89, 0.02], El = o.elbow || [s * 0.24, 1.145, 0];
  const F = v3.norm(v3.sub(Wr, El));
  const N = v3.norm(v3.sub([-s, 0, 0], v3.mul(F, v3.dot([-s, 0, 0], F))));   // the way the palm faces
  let T = [0, 0, 1];
  T = v3.norm(v3.sub(v3.sub(T, v3.mul(F, v3.dot(T, F))), v3.mul(N, v3.dot(T, N))));  // thumb side
  const at = (f, t, n) => v3.add(Wr, v3.add(v3.mul(F, f * size), v3.add(v3.mul(T, t * wid), v3.mul(N, n * size))));
  const turn = (dir, to, ang) => v3.turn(dir, to, ang);
  const E = (c, rt, rf, rn) => ellipsoidAxes(c, T, F, N, rt * wid, rf * size, rn * size);
  // wrist, palm (a flatter back, a fuller palm), thenar and hypothenar pads
  const wrist = union(0.01, E(at(-0.035, 0, 0.0), 0.027, 0.05, 0.0185), E(at(0.004, 0, 0.001), 0.0295, 0.03, 0.0175));
  const palm = E(at(0.05, 0.0, 0.0), 0.04, 0.05, 0.0128);
  const palmPad = E(at(0.06, -0.004, 0.0055), 0.036, 0.04, 0.0105);
  const thenar = E(at(0.034, 0.022, 0.009), 0.019, 0.032, 0.0145);
  const web = E(at(0.064, 0.028, 0.004), 0.009, 0.022, 0.008);
  const hypo = E(at(0.045, -0.026, 0.006), 0.012, 0.032, 0.011);
  let shape = union(0.012, wrist, palm, palmPad, thenar, hypo, web);
  // fingers: [lateral offset (+ = thumb side), MCP f, lengths of the 3 phalanges, radius scale, curl scale]
  const FING = [[0.0255, 0.093, [0.043, 0.025, 0.02], 0.99, 0.85], [0.0085, 0.096, [0.047, 0.029, 0.021], 1.0, 1.0], [-0.0092, 0.093, [0.044, 0.027, 0.021], 0.95, 1.08], [-0.0262, 0.085, [0.034, 0.02, 0.018], 0.84, 1.2]];
  const nails = [], knuckles = [], tips = [];
  const fingers = FING.map(([off, f0, L, rk, ck], i) => {
    const base = at(f0, off, -0.0015);
    const c = curl * ck;
    let d = turn(F, T, (off / 0.026) * 0.1 * spread);                   // a little fan
    const d1 = turn(d, N, c * 0.32), d2 = turn(d1, N, c * 0.62), d3 = turn(d2, N, c * 0.42);
    const p1 = v3.add(base, v3.mul(d1, L[0] * size)), p2 = v3.add(p1, v3.mul(d2, L[1] * size)), p3 = v3.add(p2, v3.mul(d3, L[2] * size));
    const r = [0.0098, 0.0089, 0.0079, 0.0068].map((v) => v * rk * fat * size);
    const tube = polyTube([base, v3.lerp(base, p1, 0.5), p1, v3.lerp(p1, p2, 0.5), p2, v3.lerp(p2, p3, 0.6), p3],
      [r[0], r[0] * 0.93, r[1] * 1.02, r[1] * 0.92, r[2] * 1.02, r[2] * 0.95, r[3]]);
    // joints: slightly wider knuckles on the back (-N), finger pads on the palm side (+N)
    const back = (p, d0, k) => v3.add(p, v3.mul(N, -k));
    const parts = [tube];
    parts.push(ellipsoidAxes(back(p1, d1, r[1] * 0.28), T, d1, N, r[1] * 1.04, r[1] * 0.95, r[1] * 0.8));
    parts.push(ellipsoidAxes(back(p2, d2, r[2] * 0.25), T, d2, N, r[2] * 1.02, r[2] * 0.9, r[2] * 0.78));
    const pad = v3.add(v3.lerp(p2, p3, 0.55), v3.mul(N, r[3] * 0.3));
    parts.push(ellipsoidAxes(pad, T, d3, N, r[3] * 1.02, L[2] * size * 0.42, r[3] * 0.85));
    knuckles.push(back(base, d1, 0.004), back(p1, d1, r[1] * 0.6), back(p2, d2, r[2] * 0.6));
    nails.push({ a: v3.lerp(p2, p3, 0.35), b: p3, d: d3, r: r[3] });
    tips.push(p3);
    return union(0.0022, ...parts);
  });
  // metacarpal heads: the knuckle ridge on the back of the hand
  const mcp = FING.map(([off, f0], i) => E(at(f0 - 0.006, off, -0.0085), 0.0095 * (i === 3 ? 0.85 : 1), 0.0105, 0.0072));
  shape = union(0.006, shape, ...mcp);
  shape = union(0.0042, shape, ...fingers);
  // thumb: leaves the palm at the side, angled forward and towards the palm
  const cmc = at(0.012, 0.022, 0.006);
  const t0 = v3.norm(v3.add(v3.add(v3.mul(F, 0.86), v3.mul(T, 0.22 + 0.45 * (o.thumbOut ?? 0.5))), v3.mul(N, 0.42)));
  const tm = v3.add(cmc, v3.mul(t0, 0.042 * size));
  const t1d = turn(turn(t0, N, 0.3 * curl), T, -0.15), t2d = turn(t1d, N, 0.38 * curl);
  const tp1 = v3.add(tm, v3.mul(t1d, 0.032 * size)), tp2 = v3.add(tp1, v3.mul(t2d, 0.028 * size));
  const tr = [0.0155, 0.0118, 0.0106, 0.0088].map((v) => v * fat * size);
  const thumb = polyTube([cmc, v3.lerp(cmc, tm, 0.5), tm, v3.lerp(tm, tp1, 0.5), tp1, v3.lerp(tp1, tp2, 0.6), tp2], [tr[0], tr[0] * 0.95, tr[1] * 1.05, tr[1] * 0.95, tr[2] * 1.02, tr[2] * 0.96, tr[3]]);
  const thumbPad = ellipsoidAxes(v3.add(v3.lerp(tp1, tp2, 0.55), v3.mul(N, tr[3] * 0.3)), T, t2d, N, tr[3] * 1.05, 0.013 * size, tr[3] * 0.85);
  shape = union(0.007, shape, union(0.003, thumb, thumbPad));
  nails.push({ a: v3.lerp(tp1, tp2, 0.4), b: tp2, d: t2d, r: tr[3] });
  knuckles.push(v3.add(tm, v3.mul(N, -0.006)), v3.add(tp1, v3.mul(N, -tr[2] * 0.6)));
  tips.push(tp2);
  // nails: a thin raised plate on the back of each distal phalanx
  const nailShapes = nails.map((n) => {
    const c = v3.add(v3.lerp(n.a, n.b, 0.55), v3.mul(N, -n.r * 0.72));
    return ellipsoidAxes(c, T, n.d, N, n.r * 0.72, v3.len(v3.sub(n.b, n.a)) * 0.6, n.r * 0.34);
  });
  shape = union(0.0012, shape, ...nailShapes);
  const skin = o.skin;
  const palmC = o.palm || tintC(skin, [0.78, 0.58, 0.5], 0.3);
  const nailC = o.nail || tintC(skin, [0.86, 0.68, 0.64], 0.5);
  const knC = o.knuckle || [skin[0] * 0.86, skin[1] * 0.8, skin[2] * 0.8];
  const colorFn = (p, n) => {
    // palm side: signed distance along N from the hand's mid-plane, and the surface normal
    const rel = v3.sub(p, Wr);
    const side = n ? v3.dot(n, N) : v3.dot(rel, N);
    let c = tintC(skin, palmC, smoothstep(-0.15, 0.55, side) * smoothstep(-0.02, 0.02, v3.dot(rel, F)));
    let kn = 0;
    for (const k of knuckles) kn = Math.max(kn, Math.exp(-((v3.len(v3.sub(p, k)) / 0.0055) ** 2)));
    c = tintC(c, knC, kn * 0.55 * smoothstep(0.2, -0.4, side));
    let tipR = 0;
    for (const t of tips) tipR = Math.max(tipR, Math.exp(-((v3.len(v3.sub(p, t)) / 0.011) ** 2)));
    c = [c[0] * (1 + 0.06 * tipR), c[1] * (1 - 0.03 * tipR), c[2] * (1 - 0.02 * tipR)];
    for (const ns of nailShapes) {
      const d = ns.d(p[0], p[1], p[2]);
      if (d < 0.0008) c = tintC(c, nailC, 1 - smoothstep(-0.0003, 0.0008, d));
    }
    // wrist: towards the forearm the colour returns to the plain skin tone
    return tintC(c, skin, smoothstep(-0.005, -0.04, v3.dot(rel, F)));
  };
  const bb = boundsFrom([Wr, at(-0.06, 0, 0), at(0.2, 0, 0), at(0.1, 0.075, 0.05), at(0.1, -0.06, -0.04), at(0.12, 0, 0.09)], 0.02);
  return {
    name: o.name, material: "skin", shape, min: bb.min, max: bb.max, h: o.q.hand.h, tris: o.q.hand.tris, error: hi ? 0.006 : 0.012,
    color: withAO(colorFn, shape, { small: 0.004, large: 0.018, strength: 0.4 }),
    weights: (p) => proximityWeights(p, [o.fore, o.bone], { power: 4, soft: 0.015 }), lockBorder: false
  };
}

// ---------------------------------------------------------------------------------------------
// FACIAL HAIR (head-local mask, character-space part). A short trimmed beard and moustache as HAIR DENSITY rather than a painted slab:
//   beardDensity(head, def) -> (x, y, z) head-local -> 0..1: the density of the beard hairs (moustache over the upper lip, the chin and the jaw line
//     up to the sideburns), dense in the middle, thinning over ~1 cm at the cheek line and the neckline into sparse hairs, a little patchy on the
//     upper cheeks, a thin bare margin at the lips;
//   beardShadow(head, def) -> (p, c) => c: the faint shadow the sparse hairs leave on the skin itself (the head's colour, also under the shell);
//   beardPart(): a shell over the skin, as thick as the density allows (1.2 .. 1.5 mm where dense, a soft lumpy relief), sinking under the skin
//     where the density is low (no slab edge: the shell surfaces gradually). Its vertex colour is the SKIN under the beard and its `density`
//     channel the hair density: the runtime beard material draws that many short hairs over the skin (character-core.js beardMaterial), so up
//     close the edge is sparse hairs, far away the average tone. Skinned with the head's own weights (jaw included): it follows the jaw.
// def.beard = { color (hair, sRGB), thick (m), moustache (m), relief (m), top ([[x, y], ...]: the cheek line), neck (y of the neckline), seed, tris }
// ---------------------------------------------------------------------------------------------
export function beardDensity(head, def) {
  const b = { seed: 3, ...(def.beard || {}) };
  const L = head.landmarks || {};
  void L;
  const MY = head.P.mouthY ?? -0.06;
  const lips = head.lips;
  const line = (pts, x) => { // piecewise-linear y(x) through [[x, y], ...]
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 0; i < pts.length - 1; i++) if (x <= pts[i + 1][0]) return mix(pts[i][1], pts[i + 1][1], smoothstep(pts[i][0], pts[i + 1][0], x));
    return pts[pts.length - 1][1];
  };
  const top = b.top || [[0, -0.0375], [0.016, -0.04], [0.03, -0.047], [0.045, -0.036], [0.056, -0.016], [0.064, 0.006]];
  const cav = head.cavity || null, slit = head.slit || null;
  return (x, y, z) => {
    const ax = Math.abs(x);
    // nothing grows inside the mouth (the cavity walls and the lip seam are skin of the same surface)
    if (cav && cav.d(x, y, z) < 0.004) return 0;
    if (slit && slit.d(x, y, z) < 0.003) return 0;
    // the cheek line, a little irregular (hairs do not stop on a ruled line)
    const yt = line(top, ax) + (noise3(x * 160 + b.seed, y * 40, z * 160) - 0.5) * 0.004;
    let m = smoothstep(yt + 0.006, yt - 0.014, y);
    // the lower edge: under the chin / jaw, fading on the neck (a trimmed neckline)
    const yn = mix(b.neck ?? -0.112, -0.085, smoothstep(0.02, 0.06, ax)) + (z < 0 ? 0.03 * smoothstep(0.0, -0.03, z) : 0);
    m *= smoothstep(yn - 0.01, yn + 0.008, y);
    m *= smoothstep(-0.042, -0.012, z);                                   // not behind the jaw angle
    if (ax > 0.058) m *= smoothstep(-0.036, -0.004, z) * (1 - smoothstep(0.0, 0.014, y - yt)); // sideburns thin out towards the ear
    // keep the lips clear (a thin bare margin) and thin the moustache towards the corners
    if (lips) { const dl = lips.d(x, y, z); m *= smoothstep(0.0005, 0.0024, dl); }
    if (y > MY && y < -0.03 && ax < 0.03) m *= 1 - 0.3 * smoothstep(0.014, 0.03, ax);
    // patchy upper cheeks and a soft density variation everywhere (hair grows in patches)
    m *= 1 - 0.14 * smoothstep(-0.075, -0.035, y) * smoothstep(0.028, 0.05, ax);
    m *= 0.86 + 0.14 * noise3(x * 90, y * 90 + b.seed, z * 90);
    return clamp(m, 0, 1);
  };
}
export function beardShadow(head, def) {
  const dens = beardDensity(head, def);
  const hair = (def.beard && def.beard.color) || [0.03, 0.026, 0.025];
  return (p, c) => {
    const m = dens(p[0], p[1], p[2]);
    if (m <= 0.002) return c;
    // sparse hairs read as a cool, darker shadow on the skin; under the dense beard the skin is a little darker still
    return tintC(c, [mix(c[0], hair[0], 0.3), mix(c[1], hair[1], 0.3), mix(c[2], hair[2], 0.25)], 0.55 * smoothstep(0.0, 0.5, m));
  };
}
export function beardPart(head, def, q, HS, weights, skinColor = null) {
  const hc = HEAD_C;
  const b = { color: [0.03, 0.025, 0.024], thick: 0.0028, moustache: 0.0024, relief: 0.0007, seed: 3, ...(def.beard || {}) };
  const sk = head.raw;
  const MY = head.P.mouthY ?? -0.06;
  const hi = q.brow.h < 0.0013;
  const dens = beardDensity(head, def);
  const sink = 0.0002;
  const T = (x, y, z, m) => {
    const mu = y > MY - 0.002 && y < -0.032 && Math.abs(x) < 0.03 ? b.moustache : b.thick * (y < -0.075 ? 1.12 : 1);
    // soft lumps (hair clumps), no fine noise: the hairs themselves are drawn by the shader
    const rel = (noise3(x * 220, y * 220 + b.seed, z * 220) - 0.5) * b.relief + (noise3(x * 95 + b.seed, y * 95, z * 95) - 0.5) * b.relief * 0.8;
    const k = smoothstep(0.12, 0.7, m);
    return (mu + sink) * Math.pow(k, 0.8) + rel * k;
  };
  const local = (x, y, z) => [(x - hc[0]) / HS, (y - hc[1]) / HS, (z - hc[2]) / HS];
  const shape = {
    c: [hc[0], hc[1] - 0.07 * HS, hc[2] + 0.04 * HS], r: 0.12 * HS,
    d: (x, y, z) => {
      const [lx, ly, lz] = local(x, y, z);
      if (ly > 0.02 || ly < -0.15 || lz < -0.06) return 0.01;
      const ds = sk.d(lx, ly, lz);
      if (ds > 0.008 || ds < -0.006) return Math.abs(ds) * HS;
      const m = dens(lx, ly, lz);
      if (m < 0.1) return Math.max(0.0015, Math.abs(ds)) * HS;
      const t = T(lx, ly, lz, m);
      return Math.max(ds + sink - t, -(ds + 0.0007), (0.12 - m) * 0.004) * HS;
    }
  };
  // vertex colour: the skin under the beard (the head's own colour, with the beard's shadow): the hairs are added by the runtime material
  const shadow = beardShadow(head, def);
  const skinAt = skinColor || ((lp) => (head.colorFn ? head.colorFn(lp) : def.skin));
  const color = (p) => {
    const lp = local(p[0], p[1], p[2]);
    return shadow(lp, skinAt(lp));
  };
  return {
    name: "beard", material: b.material || "beard", shape,
    min: [-0.075 * HS + hc[0], -0.135 * HS + hc[1], -0.045 * HS + hc[2]], max: [0.075 * HS + hc[0], 0.015 * HS + hc[1], 0.115 * HS + hc[2]],
    h: hi ? 0.0009 : 0.0013, tris: hi ? (b.tris?.[0] ?? 5000) : (b.tris?.[1] ?? 1300), lipschitz: 1.4, error: hi ? 0.03 : 0.05,
    color: withAO(color, shape, { small: 0.0015, large: 0.006, strength: 0.18 }), weights, lockBorder: false,
    density: (p) => { const lp = local(p[0], p[1], p[2]); return dens(lp[0], lp[1], lp[2]); }
  };
}

// ---------------------------------------------------------------------------------------------
// MOUTH INTERIOR (head-local). mouthInterior(): what shows when the jaw opens while talking: the upper and lower teeth as two bands along a
// curved dental arch (the incisors in front, the arch curving back to the premolars), the lower ones a little behind the upper (overbite), the
// tongue lying low behind the lower teeth. color(p, c) paints them: off-white teeth with darker separations between the crowns, shading to
// shadow towards the back of the mouth and the corners; the tongue a muted red, darker deeper in.
// o = { MY (mouth line), front (z of the upper incisors' face), halfW (half width of the visible arch), depth (how far the arch curves back),
//   upper: [y bottom (incisal edge), y top], lower: [y bottom, y top (incisal edge)], thick (crown thickness), overbite, tooth (sRGB),
//   tongueC (sRGB) }. The bite plane (between the two incisal edges) is returned as `bite` for jawWeight (P.mouthInner).
// ---------------------------------------------------------------------------------------------
export function mouthInterior(o) {
  const MY = o.MY, front = o.front, hw = o.halfW ?? 0.0195, depth = o.depth ?? 0.017, th = o.thick ?? 0.0062, ob = o.overbite ?? 0.0016;
  // the two rows are ~2.8 mm apart at rest (hidden behind the closed lips): two voxels at least, so the bake never fuses them into one surface
  // that the jaw would stretch into a membrane
  const up = o.upper || [MY + 0.0004, MY + 0.0088], lo = o.lower || [MY - 0.0098, MY - 0.0024];
  const toothC = o.tooth || [0.74, 0.7, 0.62], tongueC = o.tongueC || [0.42, 0.16, 0.15];
  // the arch: a polyline in x / z (centre line of the crowns), with its arc length from the middle
  const archPts = (zf) => {
    const pts = [];
    for (let i = -6; i <= 6; i++) { const x = (i / 6) * hw * 1.15; pts.push([x, zf - th / 2 - depth * Math.pow(Math.abs(x) / hw, 2.1)]); }
    const s = [0];
    for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const mid = s[6];
    return { pts, s: s.map((v) => v - mid) };
  };
  const near = (A, x, z) => {
    let best = Infinity, bs = 0;
    for (let i = 0; i < A.pts.length - 1; i++) {
      const a = A.pts[i], b = A.pts[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez;
      const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / l2, 0, 1);
      const d = Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t);
      if (d < best) { best = d; bs = A.s[i] + (A.s[i + 1] - A.s[i]) * t; }
    }
    return { d: best, s: bs };
  };
  const AU = archPts(front), AL = archPts(front - ob);
  const band = (A, y0, y1) => {
    const yc = (y0 + y1) / 2, yh = (y1 - y0) / 2, rr = 0.0009;
    return fromFn((x, y, z) => {
      const n = near(A, x, z);
      const qx = n.d - th / 2 + rr, qy = Math.abs(y - yc) - yh + rr;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rr;
    }, [0, yc, front - depth / 2], hw + depth);
  };
  const teethU = band(AU, up[0], up[1]), teethL = band(AL, lo[0], lo[1]);
  const tongue = ellipsoidAxes([0, lo[0] - 0.0005, front - 0.021], [1, 0, 0], [0, 1, 0], [0, 0, 1], hw * 0.62, 0.0042, 0.018);
  // crown boundaries along the arch (metres of arc length from the middle): central incisors, laterals, canines, premolars
  const gaps = [0, 0.0086, 0.0153, 0.0228, 0.0298, 0.0365];
  const color = (p, c) => {
    const dU = teethU.d(p[0], p[1], p[2]), dL = teethL.d(p[0], p[1], p[2]), dT = tongue.d(p[0], p[1], p[2]);
    // depth: 1 at the front of the incisors, 0 a couple of centimetres back (in the mouth's shadow)
    const deep = smoothstep(front - 0.014, front - 0.0015, p[2]);
    if (dU < 0.0012 || dL < 0.0012) {
      const A = dU < dL ? AU : AL;
      const s = Math.abs(near(A, p[0], p[2]).s);
      let g = 0;
      for (const b of gaps) g = Math.max(g, Math.exp(-(((s - b) / 0.0005) ** 2)));
      const edge = dU < dL ? smoothstep(up[0] + 0.0017, up[0], p[1]) : smoothstep(lo[1] - 0.0017, lo[1], p[1]);   // translucent incisal edge
      // (brighter than the target: the head's baked AO darkens the inside of the mouth a lot); the incisal edge greyer and darker (translucent,
      // and what shows through the lip seam at rest), the arch darkening fast towards the back and the sides
      let tc = [toothC[0] * 1.15 * (1 - 0.58 * edge), toothC[1] * 1.15 * (1 - 0.56 * edge), toothC[2] * 1.15 * (1 - 0.5 * edge)];
      tc = shade(tc, (1 - 0.3 * g) * mix(0.22, 1, Math.pow(deep, 1.2)));
      return tintC(c, tc.map((v) => Math.min(1, v)), 1 - smoothstep(-0.0004, 0.001, Math.min(dU, dL)));
    }
    if (dT < 0.0015) return tintC(c, shade(tongueC, mix(0.35, 0.85, deep)), 1 - smoothstep(-0.0006, 0.0015, dT));
    return c;
  };
  return { teethU, teethL, tongue, color, bite: (up[0] + lo[1]) / 2 };
}
