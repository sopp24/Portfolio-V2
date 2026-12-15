// Anime head (phase 8): one parametric, ORIGINAL face sculpt for the whole cast, in the same interface as head.js / head-shopkeeper.js
// (HEAD-LOCAL coordinates: origin = skull centre, +z forward, +x = the character's left), so character-builder.js and the hair / cap
// builders (which lay their shapes on `raw`) keep working.
//
// Style: clean, simplified shapes that toon-shade well. A slightly larger cranium, a smooth face front with no eye sockets (the eyes,
// brows and mouth are DRAWN by the runtime shader, character-toon.js), soft full cheeks, a clean jaw tapering to a soft chin, a small
// nose (a fine ridge and a rounded tip), no sculpted lips, simple ears, a slender neck. Every number is a parameter of this one design;
// no face (real or drawn) was measured or copied.
//
// Returns { P, shape, raw, eyeCenters, colorFn, landmarks, face, normalFn, bounds }: `face` holds the drawn-feature layout (head-local
// metres) for the manifest, `normalFn` the softened shading normals of the face (anime faces shade as one smooth form).
import { ellipsoid, ellipsoidRot, ellipsoidAxes, capsule, union, subtract, smoothstep, mix, clamp, fromFn, smax, noise3 } from "./sdf.js";
import { surfaceZ } from "./head.js";
import { tintC, shade, v3 } from "./realism.js";

export const ANIME_HEAD_DEFAULTS = {
  skin: [0.9, 0.72, 0.6],
  skull: 1, faceW: 1, cheek: 1, jaw: 1, chin: 1, chinLen: 1, nose: 1, ear: 1, neck: 1, forehead: 1, brow: 1,
  // drawn features (head-local): eye centre (x of the centre, y), mouth y, nose tip y
  eyeGap: 0.0305, eyeY: -0.004, mouthY: -0.058, noseY: -0.026,
  neckShade: 0.2, earRed: 0.25, hairline: 0.07
};

function earShape(s, P, skull) {
  const E = P.ear;
  const tilt = 0.25, out = 0.32;
  const V = [0, Math.cos(tilt), -Math.sin(tilt)];
  const U0 = [0, -Math.sin(tilt), -Math.cos(tilt)];
  const W0 = [s, 0, 0];
  const U = v3.add(v3.mul(U0, Math.cos(out)), v3.mul(W0, Math.sin(out)));
  const W = v3.sub(v3.mul(W0, Math.cos(out)), v3.mul(U0, Math.sin(out)));
  let x0 = 0.05;
  while (x0 < 0.1 && skull.d(s * x0, -0.006, -0.012) < 0) x0 += 0.0005;
  const O = [s * (x0 - 0.002), -0.006, -0.012];
  const at = (u, v, w) => v3.add(O, v3.add(v3.mul(U, u * E), v3.add(v3.mul(V, v * E), v3.mul(W, w * E))));
  // a simple, rounded ear: a plate with a thick rolled rim and a soft bowl (reads cleanly with an outline)
  const plate = ellipsoidAxes(at(0.011, 0.001, 0.0016), U, V, W, 0.0155 * E, 0.027 * E, 0.0048 * E);
  const rim = [];
  const N = 9;
  for (let i = 0; i < N; i++) {
    const a0 = (25 + (i / N) * 220) * Math.PI / 180, a1 = (25 + ((i + 1) / N) * 220) * Math.PI / 180;
    const p0 = at(0.0112 - 0.0142 * Math.cos(a0), 0.002 + 0.0262 * Math.sin(a0), 0.0034), p1 = at(0.0112 - 0.0142 * Math.cos(a1), 0.002 + 0.0262 * Math.sin(a1), 0.0034);
    rim.push(capsule(p0, p1, 0.0027 * E, 0.0027 * E));
  }
  const lobe = ellipsoidAxes(at(0.0095, -0.019, 0.0016), U, V, W, 0.0082 * E, 0.0085 * E, 0.0038 * E);
  let ear = union(0.003, plate, ...rim, lobe);
  ear = subtract(ear, ellipsoidAxes(at(0.0085, -0.001, 0.0058), U, V, W, 0.0078 * E, 0.0125 * E, 0.0048 * E), 0.0024);
  return { shape: ear, O, at, U, V, W };
}

export function buildHeadAnime(opts = {}) {
  const P = { ...ANIME_HEAD_DEFAULTS, ...opts };
  const W = P.faceW, J = P.jaw, C = P.chin, CL = P.chinLen, K = P.cheek, N = P.nose;
  const MY = P.mouthY;

  // --- skull and face masses (a touch larger cranium than a real head, a smaller lower face) ---------------------------------
  const cranium = ellipsoid(0, 0.033, -0.015, 0.0735 * P.skull * W, 0.0905 * P.skull, 0.0955 * P.skull);
  const forehead = ellipsoid(0, 0.036, 0.022, 0.0615 * W, 0.068 * P.forehead, 0.0605);
  const faceFront = ellipsoid(0, -0.012, 0.03, 0.054 * W, 0.064, 0.05);
  const cheeks = [-1, 1].map((s) => ellipsoid(s * 0.035 * W, -0.033, 0.04, 0.026 * K, 0.026 * K, 0.028 * K));
  // jaw: ear -> chin, a clean taper; the chin a small soft point
  const jawL = [-1, 1].map((s) => capsule([s * 0.051 * W, -0.022, -0.02], [s * 0.016 * J, -0.084 * CL, 0.05], 0.0145 * J, 0.0118 * J));
  const lowerFace = ellipsoid(0, -0.054, 0.032, 0.041 * W * J, 0.04 * CL, 0.046);
  const chin = ellipsoid(0, -0.088 * CL, 0.055, 0.0145 * C, 0.0118 * C, 0.0135 * C);
  // the muzzle: a soft forward fullness under the nose (the profile does not cave in where the mouth is drawn)
  const muzzle = ellipsoid(0, -0.049, 0.057, 0.026, 0.017, 0.015);
  let skull = union(0.028, cranium, forehead, faceFront, ...cheeks);
  skull = union(0.02, skull, ...jawL, lowerFace, chin);
  skull = union(0.016, skull, muzzle);
  // the face front: gently flattened over the eye band (the drawn eyes sit on a calm surface)
  const preFlat = skull;
  skull = fromFn((x, y, z) => {
    const d = preFlat.d(x, y, z);
    if (z < 0.03 || d > 0.02) return d;
    const band = 1 - smoothstep(0.02, 0.042, Math.abs(y + 0.002));
    if (band <= 0) return d;
    const zc = 0.0715 - 7.2 * x * x - 2.6 * (y + 0.004) * (y + 0.004);
    return mix(d, smax(d, z - zc, 0.012), band);
  }, preFlat.c, preFlat.r);
  // brow: a very soft ridge (a calm forehead-to-eye transition)
  const browR = [-1, 1].map((s) => capsule([s * 0.008, 0.024, 0.07], [s * 0.046, 0.022, 0.054], 0.006 * P.brow, 0.005 * P.brow));
  skull = union(0.02, skull, ...browR);

  // --- neck: a slender elliptic column ------------------------------------------------------------------------------------------
  const NK = P.neck;
  const neckCol = fromFn((x, y, z) => {
    const t = clamp((-0.055 - y) / 0.2, 0, 1);
    const zc = mix(-0.032, -0.02, t), a = mix(0.0425, 0.055, Math.pow(t, 0.9)) * NK, b = mix(0.044, 0.05, t) * NK;
    const rho = Math.hypot(x / a, (z - zc) / b);
    const dr = (rho - 1) * Math.min(a, b) * 0.95;
    return smax(dr, smax(y - (-0.03), (-0.275) - y, 0.01), 0.01);
  }, [0, -0.16, -0.025], 0.16);
  skull = union(0.016, skull, neckCol);

  // --- nose: a fine ridge and a small rounded tip ----------------------------------------------------------------------------------
  const ny = P.noseY;
  const zAt = (x, y) => surfaceZ(skull, x, y, 0.16, 0.0);
  const zRoot = zAt(0, ny + 0.026), zTip = zAt(0, ny + 0.002);
  const ridge = capsule([0, ny + 0.026, zRoot - 0.0035], [0, ny + 0.0015, zTip + 0.0105 * N], 0.0034 * N, 0.0042 * N);
  const tip = ellipsoid(0, ny, zTip + 0.0098 * N, 0.0052 * N, 0.0044 * N, 0.0052 * N);
  const wings = [-1, 1].map((s) => ellipsoid(s * 0.0058 * N, ny + 0.0008, zTip + 0.0052 * N, 0.0042 * N, 0.0036 * N, 0.0042 * N));
  skull = union(0.0085, skull, ridge, tip, ...wings);

  // --- ears ----------------------------------------------------------------------------------------------------------------------------
  const bare = skull;   // the hair is laid on this (before the ears)
  const ears = [-1, 1].map((s) => earShape(s, P, skull));
  skull = union(0.0045, skull, ...ears.map((e) => e.shape));
  const finalSkull = skull;

  // --- drawn-feature layout (head-local metres), written into the manifest for the runtime face shader ------------------------------
  const eyeZ = zAt(P.eyeGap, P.eyeY);
  const eyeCenters = [[-P.eyeGap, P.eyeY, eyeZ], [P.eyeGap, P.eyeY, eyeZ]];
  const noseTip = [0, ny, zAt(0, ny)];
  const landmarks = { eyes: eyeCenters, noseTip, mouth: [0, MY, zAt(0, MY)], chin: [0, -0.09 * CL, zAt(0, -0.09 * CL)], jawY: -0.088 * CL, hairline: P.hairline, ears: ears.map((e) => e.at(0.011, 0, 0.003)) };

  // the jaw edge (where the face turns under towards the neck) at |x| = 0, 0.01 .. 0.07: the drawn beard follows it
  const jawEdge = [];
  for (let i = 0; i < 7; i++) {
    const x = i * 0.01;
    let prev = zAt(x, -0.044), edge = -0.044;
    for (let y = -0.046; y > -0.13; y -= 0.002) {
      const z = zAt(x, y);
      if ((z - prev) / 0.002 < -1.25 || z < 0.0) { edge = y + 0.001; break; }
      prev = z; edge = y;
    }
    jawEdge.push(+edge.toFixed(4));
  }
  jawEdge.push(+(jawEdge[6] + 0.016).toFixed(4));

  // --- colour: a flat base skin, the neck a step darker under the jaw (painted shadow), warmer ears ----------------------------------
  const base = P.skin;
  const jawLine = (x) => -0.07 * CL - 0.022 * (1 - smoothstep(0.0, 0.05, Math.abs(x)));   // where the jaw underside meets the neck
  const colorFn = (p) => {
    let c = base.slice();
    // neck shadow: a soft painted band under the jaw (the shop has no shadow maps; anime shading always puts the neck in the head's shade)
    const under = smoothstep(jawLine(p[0]) + 0.004, jawLine(p[0]) - 0.008, p[1]) * smoothstep(-0.012, 0.02, p[2] + 0.02 * (1 - smoothstep(-0.2, -0.1, p[1]))) * (1 - smoothstep(-0.11, -0.25, p[1]));
    c = tintC(c, [c[0] * 0.8, c[1] * 0.72, c[2] * 0.74], under * P.neckShade * 2.2);
    // a faint warmth on the cheeks and the nose tip (the drawn blush adds the visible part)
    for (const e of ears) {
      const q = v3.sub(p, e.O);
      const u = v3.dot(q, e.U), v = v3.dot(q, e.V), w = v3.dot(q, e.W);
      if (Math.abs(u - 0.008) < 0.03 && Math.abs(v) < 0.04 && w > -0.004) c = tintC(c, [c[0] * 1.02, c[1] * 0.86, c[2] * 0.84], P.earRed * Math.exp(-(((u - 0.008) / 0.012) ** 2 + (v / 0.02) ** 2)));
    }
    return c;
  };

  // softened face normals: the front of the face shades like one smooth, slightly flattened form (classic anime face shading), the
  // nose keeps a little of its own shape; the neck, the ears and the back of the head keep their real normals
  const fc = [0, -0.012, -0.03];
  // the neck column's own radial normal (horizontal, from its axis): the head's neck end and the chest part that continues it (customer B's
  // neck column) shade with the SAME normals where they cross, so the crossing of the two meshes never shows as a jagged tone line
  const neckNormal = (p) => {
    const t = clamp((-0.055 - p[1]) / 0.2, 0, 1);
    const zc = mix(-0.032, -0.02, t), a = mix(0.0425, 0.055, Math.pow(t, 0.9)) * NK, b = mix(0.044, 0.05, t) * NK;
    const r = [p[0] / (a * a), 0, (p[2] - zc) / (b * b)], l = Math.hypot(r[0], r[2]) || 1;
    return [r[0] / l, 0, r[2] / l];
  };
  const normalFn = (p, n) => {
    const wn = smoothstep(-0.16, -0.22, p[1]);
    if (wn > 0) {
      const r = neckNormal(p), m = [mix(n[0], r[0], wn), mix(n[1], r[1], wn), mix(n[2], r[2], wn)], l = Math.hypot(m[0], m[1], m[2]) || 1;
      return [m[0] / l, m[1] / l, m[2] / l];
    }
    const w = smoothstep(0.012, 0.045, p[2]) * (1 - smoothstep(-0.075, -0.1, p[1])) * (1 - smoothstep(0.045, 0.065, p[1])) * (1 - smoothstep(0.045, 0.062, Math.abs(p[0])));
    if (w <= 0) return n;
    let s = v3.sub(p, fc); s = [s[0] * 0.75, s[1] * 0.7, s[2] * 1.25];
    const sl = Math.hypot(s[0], s[1], s[2]) || 1;
    const nose = Math.exp(-((p[0] / 0.008) ** 2 + ((p[1] - ny - 0.01) / 0.018) ** 2)) * smoothstep(0.075, 0.085, p[2]);
    const k = w * (0.72 - 0.35 * nose);
    const m = [mix(n[0], s[0] / sl, k), mix(n[1], s[1] / sl, k), mix(n[2], s[2] / sl, k)];
    const l = Math.hypot(m[0], m[1], m[2]) || 1;
    return [m[0] / l, m[1] / l, m[2] / l];
  };

  P.mouthY = MY;
  P.noJaw = true;
  return {
    P, shape: finalSkull, raw: finalSkull, bare, eyeCenters, colorFn, normalFn, landmarks,
    lobes: ears.map((e) => e.at(0.0095, -0.0205, 0.0016)),
    // the neck column (customer B's chest part continues it into the jacket opening) and its colour field
    neckAxis: { a: [0, -0.055, -0.032], b: [0, -0.255, -0.02], ra: 0.0432 * NK, rb: 0.0525 * NK }, neckSkin: colorFn, neckNormal,
    face: { eyeY: P.eyeY, eyeGap: P.eyeGap, mouthY: MY, noseY: ny, noseZ: noseTip[2], jaw: jawEdge, eyeZ: +eyeZ.toFixed(4), mouthZ: +landmarks.mouth[2].toFixed(4) },
    bounds: { min: [-0.12, -0.28, -0.14], max: [0.12, 0.15, 0.16] }
  };
}
