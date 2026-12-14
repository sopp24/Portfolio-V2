// Street passers-by (phase 7): very low-LOD walkers seen through the shop windows and in the intro shot, built with the same SDF pipeline
// as the cast (character space: metres, feet at y = 0, facing +z, the character's LEFT is +x; the shared 18-bone rig). One definition per
// walker (defs/walker-<x>.js) calls walkerDef() with a face (head.js parameters: an original, generic face), a haircut, a top, trousers and
// shoes in everyday 1980s / 90s clothes, plain colours only (no logo, no lettering, no likeness of anyone).
// Budget: <= ~8k triangles and <= ~250 KB per walker (lo only). The runtime (src/scene/character-walkers.js) merges every part into ONE
// skinned mesh with one vertex-colour material: a walker is a single draw call, its eyes are a baked part (no runtime eye meshes).
import { ellipsoid, capsule, torus, union, subtract, intersect, plane, fromFn, smoothstep, mix, clamp, noise3, smax, smin } from "./sdf.js";
import { buildHead } from "./head.js";
import { withAO, boundsFrom, tint, hairShell, hairLine, shoe as shoeShape, softFolds, LEG_BONES } from "./parts.js";
import { torsoBody, armSleeve, zoneWeights, jeansParts, fbm, mulc, line1 } from "./garments.js";
import { proximityWeights } from "./rig.js";
import { norm3 } from "./util.js";

// LOD budgets of a walker (only "lo" is baked: def.onlyLods)
export const WALKER_LODS = {
  lo: {
    head: { h: 0.0034, tris: 1900 }, brow: { h: 0.0022, tris: 50 }, hair: { h: 0.0048, tris: 900 }, hand: { h: 0.0055, tris: 150 },
    body: { h: 0.0105, tris: 1700 }, legs: { h: 0.0105, tris: 1100 }, shoe: { h: 0.007, tris: 180 }, small: { h: 0.005, tris: 120 }
  }
};

// blends two weight functions (k = 0 -> a, 1 -> b), keeping the 4 strongest bones
function blendWeights(wa, wb, k) {
  const acc = new Map();
  const add = (w, f) => w.index.forEach((bi, j) => { if (w.weight[j] > 0) acc.set(bi, (acc.get(bi) || 0) + w.weight[j] * f); });
  if (k < 0.999) add(wa, 1 - k);
  if (k > 0.001) add(wb, k);
  const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((t, e) => t + e[1], 0) || 1;
  const index = [0, 0, 0, 0], weight = [0, 0, 0, 0];
  top.forEach((e, j) => { index[j] = e[0]; weight[j] = e[1] / sum; });
  return { index, weight };
}

// ---------------------------------------------------------------------------------------------
// HAIR (head-local): a scalp shell under a hairline, plus optional volumes: a side-parted top, a bob down to the jaw / shoulders.
// o = { color, tip, line: hairLine options, thick, top (pompadour volume 0..1), bob: { y (lowest point, head-local), w, back }, grey }
// ---------------------------------------------------------------------------------------------
function walkerHair(ctx, o) {
  const { head, q } = ctx;
  const sk = head.raw;
  const line = hairLine(o.line || {});
  let volume = null;
  if (o.top) volume = ellipsoid(0.008, 0.095, 0.012, 0.066, 0.028 + 0.012 * o.top, 0.09);
  if (o.bob) {
    // a bob: a rounded mass from the crown down to o.bob.y, around the back and the sides, open in front of the face
    const B = o.bob;
    const mass = ellipsoid(0, 0.02 - (0.0 - B.y) * 0.25, -0.012, B.w ?? 0.098, 0.1 + (0.0 - B.y) * 0.5, B.back ?? 0.108);
    const open = (x, y, z) => z - (0.012 + 0.75 * Math.max(0, Math.abs(x) - 0.05));          // > 0 in front of the face
    const bob = fromFn((x, y, z) => {
      let d = mass.d(x, y, z);
      d = smax(d, open(x, y, z), 0.01);
      d = smax(d, B.y - y, 0.012);
      // hollow under the bob (the neck and the jaw stay free): nothing inside the head plus a margin
      d = smax(d, -(sk.d(x, y, z) - 0.004), 0.004);
      return d - 0.0015 * (noise3(x * 90, y * 30, z * 90) - 0.5);
    }, [0, -0.02, -0.01], 0.2);
    volume = volume ? union(0.02, volume, bob) : bob;
  }
  const shell = hairShell(sk, line, { thick: o.thick ?? 0.007, thin: 0.0018, feather: 0.018, volume, kVol: 0.02 });
  const groove = (x, y, z) => 0.0011 * Math.sin(Math.atan2(x - 0.02, z + 0.03) * 34 + 6 * (noise3(x * 25, y * 25, z * 25) - 0.5));
  const shape = fromFn((x, y, z) => { const d = shell.d(x, y, z); return Math.abs(d) < 0.006 ? d - groove(x, y, z) : d; }, shell.c, shell.r);
  const world = ctx.place(shape);
  const C = o.color, tip = o.tip || mulc(C, 1.35);
  const color = (p) => {
    const [x, y, z] = ctx.local(p);
    const n = fbm(x + 1.7, y, z, 40);
    let c = tint(mulc(C, 0.8), tip, smoothstep(0.35, 0.75, n) * 0.6);
    if (o.grey) c = tint(c, [0.62, 0.6, 0.57], o.grey * (0.6 + 0.4 * noise3(x * 120, y * 120, z * 120)));
    // the hairline thins into the skin colour (no wig edge at a distance)
    const h = y - line(x, z);
    return tint(ctx.def.skin.map((v) => v * 0.7), c, smoothstep(-0.001, 0.008, h) * 0.7 + 0.3);
  };
  const hs = ctx.HS, hc = ctx.hc;
  const b = { min: [-0.13, -0.16, -0.15], max: [0.13, 0.14, 0.14] };
  return {
    name: "hair", material: "hair", shape: world, min: b.min.map((v, i) => v * hs + hc[i]), max: b.max.map((v, i) => v * hs + hc[i]),
    h: q.hair.h, tris: q.hair.tris, lipschitz: 1.5, error: 0.05,
    color: withAO(color, world, { small: 0.006, large: 0.02, strength: 0.4 }), rigid: "head", lockBorder: false
  };
}

// EYES: two small baked globes (sclera, iris, pupil in vertex colours) in the head's eye sockets, rigid on the head (no runtime eye meshes)
function walkerEyes(ctx, iris) {
  const { head, hc, HS } = ctx;
  const R = (head.P.eyeR ?? 0.0135) * 0.93;
  const cs = head.eyeCenters.map((c) => [c[0] * HS + hc[0], c[1] * HS + hc[1], c[2] * HS + hc[2]]);
  const shape = union(0.001, ...cs.map((c) => ellipsoid(c[0], c[1], c[2], R * HS, R * HS, R * HS)));
  const color = (p) => {
    const c = p[0] >= 0 ? cs[0][0] >= 0 ? cs[0] : cs[1] : cs[0][0] < 0 ? cs[0] : cs[1];
    const v = norm3([p[0] - c[0], p[1] - c[1] + 0.002, p[2] - c[2]]);
    const k = v[2];   // cos of the angle to the gaze (+z)
    let col = [0.78, 0.74, 0.7];
    col = tint(col, iris, smoothstep(0.82, 0.86, k));
    col = tint(col, [0.03, 0.025, 0.02], smoothstep(0.95, 0.97, k));
    return tint(col, [0.35, 0.25, 0.22], 1 - smoothstep(0.2, 0.6, k));   // in the socket's shade
  };
  return {
    name: "eyes", material: "plain", shape, ...boundsFrom(cs, 0.02), h: 0.0022, tris: 120, error: 0.05,
    color, rigid: "head", lockBorder: false
  };
}

// ---------------------------------------------------------------------------------------------
// TOP: jacket / coat / knit. o = { kind: "jacket" | "coat" | "knit", W, g, hemY, colors: { main, accent?, trim? }, block (windbreaker colour
// block: chest band y0..y1 and a white stripe), collar ("stand" | "lapel" | "rib"), placket (a zip / button line), sleeve r }
// ---------------------------------------------------------------------------------------------
function walkerTop(q, o) {
  const W = o.W ?? 0.85, g = o.g ?? 0.009;
  const hemY = o.hemY ?? 0.98;
  const coat = o.kind === "coat";
  const torso = torsoBody({ W, g, flare: o.flare ?? 0.006, hemY: coat ? 0.9 : hemY });
  const torsoCore = torsoBody({ W, g: g - 0.01, hemY: coat ? 0.9 : hemY });
  const r = o.r || [0.054, 0.048, 0.043];
  const sleeves = [1, -1].map((s) => armSleeve(s, r, { end: 1, hole: 0.033, back: 0.03 }));
  const parts = [torso, ...sleeves.map((sl) => sl.shape)];
  // coat skirt: an elliptic cone from the waist down to the hem, open a little at the front (the coat's edges overlap)
  let skirt = null;
  if (coat) {
    skirt = fromFn((x, y, z) => {
      const t = clamp((0.98 - y) / (0.98 - hemY), 0, 1);
      const a = 0.18 * W + g + 0.085 * t, b = 0.118 + g + 0.07 * t;
      const rho = (Math.hypot(x / a, (z + 0.008) / b) - 1) * Math.min(a, b);
      return smax(rho, smax(hemY - y, y - 1.02, 0.01), 0.01);
    }, [0, (hemY + 1.0) / 2, 0], 0.6);
    parts.push(skirt);
  }
  // collar
  let collar;
  if (o.collar === "lapel") collar = torus([0, 1.47, 0.0], norm3([0, 0.85, 0.5]), 0.072, 0.017);
  else if (o.collar === "rib") collar = torus([0, 1.478, -0.008], norm3([0, 0.95, 0.3]), 0.058, 0.012);
  else collar = torus([0, 1.49, -0.01], norm3([0, 0.97, 0.25]), 0.064, 0.016);
  let shape = union(0.04, ...parts);
  shape = union(0.01, shape, collar);
  shape = subtract(shape, capsule([0, 1.43, -0.012], [0, 1.72, -0.012], 0.05, 0.05), 0.008);   // neck hole
  const folds = softFolds({ amp: 0.0035 * (o.folds ?? 1) });
  const raw = shape;
  shape = { c: raw.c, r: raw.r + 0.01, d: (x, y, z) => { const d = raw.d(x, y, z); return Math.abs(d) < 0.02 ? d - folds(x, y, z) : d; } };
  const C = o.colors;
  const color = (p) => {
    const [x, y, z] = p;
    let c = C.main;
    if (o.block) {
      // 90s windbreaker colour block: a yoke over the chest / upper arms in the accent colour and a thin light stripe under it
      const B = o.block;
      const yy = y - 0.08 * Math.max(0, Math.abs(x) - 0.17);
      if (yy > B.y1) c = C.accent;
      c = tint(c, C.trim, line1(Math.abs(yy - B.y1 + 0.012), 0.009, 0.003));
    }
    // hem, cuffs and collar bands
    const wr = Math.min(...sleeves.map((sl) => Math.hypot(x - sl.wr[0], y - sl.wr[1], z - sl.wr[2])));
    const band = Math.max(1 - smoothstep(0.028, 0.04, wr), coat ? 0 : 1 - smoothstep(hemY + 0.02, hemY + 0.035, y), 1 - smoothstep(0.0, 0.006, collar.d(x, y, z)));
    c = tint(c, C.band || mulc(C.main, 0.8), band * (o.kind === "knit" || o.kind === "jacket" ? 0.8 : 0.5));
    if (o.placket && z > 0.05 && y < 1.44) c = tint(c, mulc(c, 0.55), line1(Math.abs(x - (o.placket === "off" ? 0.01 : 0)), 0.0035, 0.002) * 0.8);
    if (o.collar === "lapel" && z > 0.04 && y > 1.27) {
      // the open front of the coat (painted, no cut): a shirt and a dark tie in the V, darker lapel edges along it
      const half = 0.004 + (y - 1.27) * 0.36, ax = Math.abs(x);
      if (ax < half) c = ax < 0.011 && y < 1.45 ? C.tie || [0.2, 0.08, 0.08] : C.shirt || [0.84, 0.85, 0.88];
      c = tint(c, mulc(C.main, 0.6), line1(Math.abs(ax - half), 0.004, 0.002) * 0.7);
    }
    if (o.kind === "knit") c = mulc(c, 0.93 + 0.1 * Math.abs(Math.sin(y * 260 + 2 * noise3(x * 30, y * 30, z * 30))));   // knit rows
    return mulc(c, 0.94 + 0.1 * fbm(x, y, z, 9));
  };
  const zw = zoneWeights(sleeves.map((sl) => sl.shape), torsoCore);
  const legW = (p) => proximityWeights(p, ["hips", "upLeg.L", "upLeg.R"], { power: 4, soft: 0.03 });   // each coat panel follows its own leg
  const weights = coat ? (p) => { const k = smoothstep(1.04, 0.82, p[1]) * 0.95; return k > 0.001 ? blendWeights(zw(p), legW(p), k) : zw(p); } : zw;
  const tris = coat ? Math.round(q.body.tris * 1.4) : q.body.tris;
  return {
    shape,
    part: {
      name: "top", material: "cloth", shape, ...boundsFrom([[-0.36, (coat ? hemY : hemY) - 0.03, -0.2], [0.36, 1.58, 0.2]], 0.02),
      h: q.body.h, tris, lipschitz: 1.6, error: 0.05, color: withAO(color, shape, { small: 0.014, large: 0.06, strength: 0.5 }), weights, lockBorder: false
    }
  };
}

// TROUSERS: the shared five-pocket builder (denim) or plain trousers in any colours (the denim fade turned down)
function walkerLegs(q, o) {
  const plain = o.plain;
  const colors = o.colors;
  const J = jeansParts(q, {
    colors, waist: { a: 0.15, b: 0.112, top: 1.06, belt: 1.04 }, hem: o.hem ?? 0.07, hole: 0.045, wash: plain ? 0.15 : (o.wash ?? 0.8),
    legs: { hip: 0.092, thigh: o.thigh ?? 0.088, knee: 0.064, calf: 0.062, ankle: o.ankle ?? 0.058 }, pelvis: [0.15, 0.11], budget: [q.legs.tris, q.legs.tris], name: "trousers"
  });
  for (const p of J.parts) {
    p.error = 0.05;
    // under a long coat only the legs below its hem (plus an overlap) are kept: the hidden thighs can never poke through the coat in a stride
    if (o.under) { const src = p.shape, top = o.under; p.shape = { c: src.c, r: src.r, d: (x, y, z) => smax(src.d(x, y, z), y - top, 0.004) }; p.max[1] = Math.min(p.max[1], top + 0.02); }
  }
  return J.parts;
}

// SHOES: the shared rounded shoe, rigid on the foot; o = { upper, sole, lace }
function walkerShoes(q, o) {
  const parts = [];
  for (const [side, bone] of [[1, "foot.L"], [-1, "foot.R"]]) {
    const s = shoeShape(side), x = side * 0.1;
    parts.push({
      name: side > 0 ? "shoeL" : "shoeR", material: "shoe", shape: s, ...boundsFrom([[x - 0.06, 0.0, -0.1], [x + 0.06, 0.15, 0.17]], 0.01),
      h: q.shoe.h, tris: q.shoe.tris, error: 0.05, rigid: bone, lockBorder: false,
      color: withAO((p) => (p[1] < 0.03 ? o.sole : o.upper), s, { small: 0.006, large: 0.02, strength: 0.4 })
    });
  }
  return parts;
}

// a walker definition (see defs/walker-*.js)
export function walkerDef(o) {
  return {
    id: o.id,
    onlyLods: ["lo"],
    headScale: 1.0,
    skin: o.skin,
    head: { skin: o.skin, blush: o.blush ?? 0.25, ...o.face },
    headBuilder: buildHead,
    headAO: 0.35,
    brows: { color: o.brows || mulc(o.hair.color, 0.8), thick: o.browThick ?? 0.9 },
    lods: WALKER_LODS,
    minError: 0.05,   // every part may be simplified this far (the shared hand / brow builders default to 0.01, which ignores the budget)
    eyes: { iris: o.iris || [0.25, 0.16, 0.1] },
    style: { skin: o.skin, walker: true },
    hair: (ctx) => [walkerHair(ctx, o.hair), walkerEyes(ctx, o.iris || [0.25, 0.16, 0.1])],
    garments: (ctx) => {
      const { q } = ctx;
      const top = walkerTop(q, o.top);
      const under = o.top.kind === "coat" ? (o.top.hemY ?? 0.56) + 0.2 : null;
      return [top.part, ...walkerLegs(q, { ...o.legs, under }), ...walkerShoes(q, o.shoes)];
    }
  };
}
export { smin, intersect, plane, mix, LEG_BONES };
