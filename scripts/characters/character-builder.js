// Assembles a full character (skin parts + garments + hair) from a compact definition.
import { buildHead, jawWeight, surfaceZ } from "./head.js";
import { HEAD_C, proximityWeights, boneManifest, BONE_INDEX } from "./rig.js";
import { translate, placeHead, sub3, add3, scale3, norm3 } from "./util.js";
import { strand, ribbon, smoothstep, clamp, mix, union } from "./sdf.js";
import { buildHand, withAO, boundsFrom, tint, BAKE } from "./parts.js";
import { browStrandParts, realHandPart, beardPart, beardShadow, beardDensity } from "./realism.js";

export const LODS = {
  hi: { head: { h: 0.0016, tris: 20000 }, brow: { h: 0.0011, tris: 900 }, hair: { h: 0.003, tris: 13000 }, hand: { h: 0.0026, tris: 3200 }, body: { h: 0.0055, tris: 22000 }, legs: { h: 0.0055, tris: 12000 }, shoe: { h: 0.0038, tris: 2200 }, small: { h: 0.002, tris: 900 } },
  lo: { head: { h: 0.0028, tris: 7000 }, brow: { h: 0.0016, tris: 380 }, hair: { h: 0.0045, tris: 4500 }, hand: { h: 0.004, tris: 1100 }, body: { h: 0.008, tris: 7500 }, legs: { h: 0.008, tris: 4500 }, shoe: { h: 0.0055, tris: 900 }, small: { h: 0.003, tris: 360 } }
};

export function headWeights(head, HS = 1) {
  const hc = HEAD_C;
  return (p) => {
    const local = [(p[0] - hc[0]) / HS, (p[1] - hc[1]) / HS, (p[2] - hc[2]) / HS];
    // anime heads (P.noJaw): the mouth is drawn, nothing is weighted to the jaw (the face is rigid on the head down to the chin)
    const jw = head.P.noJaw ? 0 : jawWeight(local, head.P);
    const base = proximityWeights(p, ["head", "neck", "chest"], { power: 5, soft: 0.01 });
    // phase 6: the face down to the chin is rigid on the head (the neck / chest share only starts under the jaw), so a head pitch moves the
    // upper lip with the jaw and no longer parts the lips (the jaw itself follows the head fully)
    const faceRigid = smoothstep(-0.075, -0.115, local[1]) + (1 - smoothstep(-0.03, 0.0, local[2]));
    const keepBody = clamp(faceRigid, 0, 1);
    const hb = base.index.indexOf(BONE_INDEX.head);
    let moved = 0;
    for (let i = 0; i < 4; i++) if (base.index[i] !== BONE_INDEX.head && base.weight[i] > 0) { moved += base.weight[i] * (1 - keepBody); base.weight[i] *= keepBody; }
    if (moved > 0) { if (hb >= 0) base.weight[hb] += moved; else { const k = base.weight.indexOf(Math.min(...base.weight)); base.index[k] = BONE_INDEX.head; base.weight[k] = moved; } }
    const entries = base.index.map((bi, i) => ({ bi, w: base.weight[i] * (1 - jw) })).filter((e) => e.w > 0);
    if (jw > 0.001) entries.push({ bi: BONE_INDEX.jaw, w: jw });
    entries.sort((a, b) => b.w - a.w);
    const top = entries.slice(0, 4);
    const sum = top.reduce((s, e) => s + e.w, 0) || 1;
    const index = [0, 0, 0, 0], weight = [0, 0, 0, 0];
    top.forEach((e, i) => { index[i] = e.bi; weight[i] = e.w / sum; });
    return { index, weight };
  };
}

// Raw triangles of the lip seam (front of the mouth, between the lip corners) whose vertices fall on both sides of the jaw split.
function lipSeamCut(head, HS) {
  const hc = HEAD_C, P = head.P, M = P.mouthInner, my = P.mouthY;
  const w = (p) => jawWeight([(p[0] - hc[0]) / HS, (p[1] - hc[1]) / HS, (p[2] - hc[2]) / HS], P);
  const slit = head.slit || null;
  const inZone = (p) => {
    const x = (p[0] - hc[0]) / HS, y = (p[1] - hc[1]) / HS, z = (p[2] - hc[2]) / HS;
    // only where the mouth cavity lies behind the seam (M.cutW): elsewhere a cut would open into the solid head and show through it
    if (!(Math.abs(x) < (M.cutW ?? 0.014) && Math.abs(y - my) < 0.005 && z > M.zMax - 0.002)) return false;
    return !slit || slit.d(x, y, z) < 0.0014;   // right at the seam (not the cavity walls)
  };
  return (a, b, c) => {
    if (!inZone(a) && !inZone(b) && !inZone(c)) return false;
    const wa = w(a), wb = w(b), wc = w(c);
    return Math.max(wa, wb, wc) - Math.min(wa, wb, wc) > 0.35;
  };
}

// brows. Two styles:
//  - default: a thin tube following the brow ridge (older characters);
//  - slab: true  -> the v2 "signature brow": a thick, dark, cleanly edged slab (flattened ribbon) that lies on the brow ridge,
//    thick at the inner end, angled, tapering to a point. Tune with def.brows = { slab: true, thick, arch, tilt, y, length, inner, color }.
//  - strands: true -> realism kit: hair-like brows made of many thin tapered strands (realism.js browStrandParts, options there).
export function browParts(head, def, q, HS = 1) {
  const hc = HEAD_C;
  if (def.brows && def.brows.strands) return browStrandParts(head, def, q, HS);
  const b = { thick: 1, arch: 1, tilt: 0, color: [0.1, 0.07, 0.06], length: 1, y: 0, slab: false, inner: 1, ...(def.brows || {}) };
  const parts = [];
  for (const [name, s] of [["browL", 1], ["browR", -1]]) {
    if (b.slab) {
      const xs = [0.007, 0.018, 0.032, 0.047 * b.length, 0.0605 * b.length];
      const ys = [0.0292, 0.0322 + 0.0015 * b.arch, 0.0356 + 0.0022 * b.arch, 0.0352 + 0.0012 * b.arch - 0.002 * b.tilt, 0.0298 - 0.005 * b.tilt].map((y) => y + b.y);
      const pts = xs.map((x, i) => {
        const z = surfaceZ(head.raw, s * x, ys[i], 0.16, 0.0) - 0.0009;
        return [s * x * HS + hc[0], ys[i] * HS + hc[1], z * HS + hc[2]];
      });
      const shape = ribbon(pts, [0.0066 * b.thick * b.inner * HS, 0.0011 * b.thick * HS], [0.0031 * HS, 0.0014 * HS], hc);
      parts.push({
        name, material: "hair", shape, ...boundsFrom(pts, 0.014), h: q.brow.h, tris: q.brow.tris,
        color: withAO(() => b.color, shape, { strength: 0.2 }), rigid: "head", lockBorder: false
      });
      continue;
    }
    const xs = [0.010, 0.022, 0.036, 0.05 * b.length, 0.0625 * b.length];
    const ys = [0.0438, 0.0462 + 0.002 * b.arch, 0.0470 + 0.0035 * b.arch, 0.0452 + 0.002 * b.arch - 0.002 * b.tilt, 0.0405 - 0.004 * b.tilt].map((y) => y + b.y);
    const rs = [0.0044, 0.0046, 0.0042, 0.0031, 0.0014].map((r) => r * b.thick);
    const pts = xs.map((x, i) => {
      const z = surfaceZ(head.raw, s * x, ys[i], 0.16, 0.0) - 0.0006;
      return [s * x * HS + hc[0], ys[i] * HS + hc[1], z * HS + hc[2]];
    });
    const shape = strand(pts, rs.map((r) => r * HS), 0.002 * HS);
    parts.push({
      name, material: "plain", shape, ...boundsFrom(pts, 0.012), h: q.brow.h, tris: q.brow.tris,
      color: withAO(() => b.color, shape, { strength: 0.25 }), rigid: "head", lockBorder: false
    });
  }
  return parts;
}

export function handParts(def, q) {
  const parts = [];
  // realism kit: def.hands = { real: true, size, width, curl, spread, thumbOut, palm, nail, fat } -> realism.js realHandPart (five fingers with
  // three phalanges, knuckles, nails, lighter palms)
  if (def.hands && def.hands.real) {
    for (const [name, s, bone, fore] of [["handL", 1, "hand.L", "foreArm.L"], ["handR", -1, "hand.R", "foreArm.R"]]) {
      parts.push(realHandPart({ ...def.hands, name, side: s, bone, fore, skin: def.skin, q }));
    }
    return parts;
  }
  const sleeveDir = (s) => norm3(sub3([s * 0.285, 0.89, 0.02], [s * 0.24, 1.145, 0.0]));
  for (const [name, s, bone, fore] of [["handL", 1, "hand.L", "foreArm.L"], ["handR", -1, "hand.R", "foreArm.R"]]) {
    const F = sleeveDir(s);
    const hand = buildHand({ wrist: [s * 0.285, 0.89, 0.02], F, N: [-s, 0, 0], curl: def.handCurl ?? 1, size: def.handSize ?? 1 });
    const skin = def.skin;
    const color = withAO((p) => tint(skin, [skin[0] * 0.92, skin[1] * 0.85, skin[2] * 0.85], clamp(0.5 - (p[1] - 0.72) * 2.2, 0, 0.6)), hand.shape, { strength: 0.35 });
    parts.push({
      name, material: "skin", shape: hand.shape, min: hand.min, max: hand.max, h: q.hand.h, tris: q.hand.tris, color,
      weights: (p) => proximityWeights(p, [fore, bone], { power: 4, soft: 0.015 }), lockBorder: false
    });
  }
  return parts;
}

// The drawn-face layout for the runtime (character-toon.js): head-local metres, eye shapes relative to the eye centre (x towards the
// temple). def.face = { eye: {...}, brow: {...}, mouth: {...}, nose: {...}, blush: {...}, beard: {...} | null } (see defs/*.js).
function faceManifest(head, def, HS) {
  const F = def.face || {}, H = head.face;
  return {
    headC: HEAD_C.slice(), HS,
    // the surface depth of the eye band and of the mouth (head-local z): the runtime projects the drawn features through them
    eyeZ: H.eyeZ ?? null, mouthZ: H.mouthZ ?? null, project: F.project ?? 0.42,
    eye: { ...(F.eye || {}), c: [H.eyeGap, H.eyeY] },
    brow: { ...(F.brow || {}), y: H.eyeY + (F.brow?.dy ?? 0.0215) },
    mouth: { ...(F.mouth || {}), y: H.mouthY + (F.mouth?.dy ?? 0) },
    nose: { ...(F.nose || {}), y: H.noseY - (F.nose?.drop ?? 0.0042) },
    blush: F.blush || null,
    beard: F.beard || null,
    jaw: H.jaw || null
  };
}

export function buildCharacter(def, lod = "hi") {
  // def.bake = { ao, folds }: global bake scales for this character (anime: flatter colours, simpler folds); reset at the end
  const prevBake = { ...BAKE };
  Object.assign(BAKE, def.bake || {});
  // phase 12: def.headPivot (head-local y, metres): a head bigger than 1 (def.headScale) grows about this point instead of the skull centre,
  // so a larger head keeps its chin where it was (above the collar) and grows upward. Every head-local placement reads HEAD_C, so the
  // shared centre is shifted for the duration of this build (and recorded in the face manifest), then restored.
  const hc0 = HEAD_C[1];
  const pivot = def.headPivot ?? 0;
  HEAD_C[1] = hc0 + pivot * (1 - (def.headScale ?? 1.1));
  try { return buildCharacterInner(def, lod); } finally { Object.assign(BAKE, prevBake); HEAD_C[1] = hc0; }
}

function buildCharacterInner(def, lod) {
  // def.lods = { hi: {head: {h, tris}, ...}, lo: {...} } overrides the shared LOD budgets for one character (hero characters get a finer head)
  const q = Object.fromEntries(Object.entries(LODS[lod]).map(([k, v]) => [k, { ...v, ...((def.lods && def.lods[lod] && def.lods[lod][k]) || {}) }]));
  const hc = HEAD_C;
  const HS = def.headScale ?? 1.1;
  // def.headBuilder: pass buildHeadV2 (head-v2.js) for the stylised v2 face; default is the realistic head.js face
  const head = (def.headBuilder || buildHead)(def.head);
  // realism kit: under a dense beard the skin surface of the head part is sunk 2.5 mm (never visible there), so the simplified head mesh, which
  // bridges over concave dents (chin dimple, mouth corners, cheek hollows), cannot poke through the thin beard shell
  let headLocal = head.shape;
  if (def.beard) {
    const dens = beardDensity(head, def), base = head.shape;
    headLocal = { c: base.c, r: base.r, d: (x, y, z) => {
      const d = base.d(x, y, z);
      if (d > 0.006 || d < -0.006 || y > 0.02 || y < -0.15 || z < -0.05) return d;
      return d + 0.0025 * smoothstep(0.16, 0.45, dens(x, y, z));
    } };
  }
  const headShape = placeHead(headLocal, hc, HS);
  const local = (p) => [(p[0] - hc[0]) / HS, (p[1] - hc[1]) / HS, (p[2] - hc[2]) / HS];
  const parts = [];
  // realism kit: a bearded face carries the faint shadow of the sparse hairs at the beard's edge in its own colour (beardShadow)
  const bShadow = def.beard ? beardShadow(head, def) : null;
  const skinAt = bShadow ? (lp) => bShadow(lp, head.colorFn(lp)) : (lp) => head.colorFn(lp);
  const hcolor = (p) => skinAt(local(p));
  parts.push({
    name: "head", material: "skin", shape: headShape,
    min: [-0.12 * HS + hc[0], -0.27 * HS + hc[1], -0.14 * HS + hc[2]], max: [0.12 * HS + hc[0], 0.15 * HS + hc[1], 0.16 * HS + hc[2]],
    h: q.head.h, tris: q.head.tris, color: withAO(hcolor, headShape, { small: 0.006, large: 0.03, strength: def.headAO ?? 0.38 }), weights: headWeights(head, HS),
    ...(head.normalFn ? { normal: (p, n) => head.normalFn(local(p), n) } : {}),
    // realism kit (P.mouthInner): open the lip seam (finer than a voxel) in the raw mesh, so the jaw parts the lips instead of stretching them
    ...(head.P.mouthInner ? { cut: lipSeamCut(head, HS) } : {}),
    extra: {
      eyeCenters: head.eyeCenters.map((c) => [c[0] * HS + hc[0], c[1] * HS + hc[1], c[2] * HS + hc[2]]), headScale: HS,
      // realism kit (def.eyes.real): the runtime eyes take the globe radius and the lid lines from the head builder (head-local metres)
      ...(def.eyes && def.eyes.real ? { eyeR: head.P.eyeR, lids: head.lids || null } : {})
    }
  });
  // anime faces draw their brows and beard in the shader (def.face); older faces sculpt them
  if (!def.face) parts.push(...browParts(head, def, q, HS));
  // realism kit: def.beard -> a short trimmed beard and moustache, skinned like the face (it follows the jaw)
  if (def.beard) parts.push(beardPart(head, def, q, HS, headWeights(head, HS), (lp) => head.colorFn(lp)));
  parts.push(...handParts(def, q));
  const ctx = { head, hc, q, def, headShape, HS, local, place: (shape) => placeHead(shape, hc, HS) };
  if (def.hair) parts.push(...def.hair(ctx));
  if (def.garments) parts.push(...def.garments(ctx));
  // def.minError: a floor for every part's simplifier error (very low-LOD characters: the street walkers)
  if (def.minError) for (const p of parts) p.error = Math.max(p.error ?? 0.01, def.minError);
  // realism kit: def.style.lipGloss (0..1) -> the skin shader makes the lips a little glossier inside this ellipsoid (character space)
  const style = { ...(def.style || {}) };
  if (def.beard) style.beard = { hair: def.beard.color || [0.03, 0.026, 0.025] };
  if (style.lipGloss && head.lipRegion) {
    const L = head.lipRegion;
    style.lips = { c: [L.c[0] * HS + hc[0], L.c[1] * HS + hc[1], L.c[2] * HS + hc[2]], r: L.r.map((v) => v * HS), gloss: style.lipGloss, tone: def.head?.lipColor || null };
  }
  const face = def.face && head.face ? faceManifest(head, def, HS) : null;
  return { id: def.id, parts, manifest: { id: def.id, lod, bones: boneManifest(), ...(def.eyes ? { eyes: def.eyes } : {}), ...(face ? { face } : {}), style, headCenter: hc } };
}
