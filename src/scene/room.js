// Room shell after the owner's plans ("les plans du disquaire", docs/ART_DIRECTION.md §8), in the v2 daylight game-hub language:
// sponge-painted sky-blue walls (one painted mural per wall, with the shade of the ledges and crates baked in), light grey patterned
// cement tiles, a coffered ceiling (deep-blue recesses between sky-blue beams, long fluorescent tubes), a blue gridded steel window in the
// back wall, a modern shop-front (ink frames, coral doors, striped awnings, neon trim) and a stylised daylight street (flat-colour towers,
// cel clouds, a coral hatchback). Coordinates come from src/scene/layout.js.
import * as THREE from "three";
import { ROOM, FRONT, FOOTPRINTS, CEILING, BACK_WINDOW, WALL_RUNS, WALL_UNIT, LEDGE, CD_RACK } from "./layout.js";
import { createCanvas, textureFrom, rng, applyBoxUV, woodBox, StaticBatcher, roundRectPath } from "./util.js";
import { spongeCanvas } from "./textures.js";
import { drawSignBoard, FONT } from "./artwork.js";
import { makeNeonMaterial } from "./materials.js";
import { loadWalkers } from "./character-walkers.js";

// ---------------------------------------------------------------------------------------------
// shared set-dressing tokens (albedo-side colours of the day palette) and helpers, re-used by furniture / props / details
// ---------------------------------------------------------------------------------------------
export const PAL = Object.freeze({
  ink: "#2a3366", ink0: "#12162b", paper: "#fff6e3", cream: "#f3e8cf", teal: "#16adbb", coral: "#f4604f", sun: "#f7bd32",
  cyan: "#17c4d6", violet: "#6a50f0", mint: "#35d99d", sky: "#9ed8ff"
});
// saturated UI-token hexes for emissives (neon keeps its glow in daylight)
export const NEON = Object.freeze({ coral: 0xff5b4a, cyan: 0x19d5e8, sun: 0xffc83d, violet: 0x6b4dff, mint: 0x3ee6a8, paper: 0xfff6e3 });

// Largest pixel size <= startPx at which `text` fits `maxW` (wide display faces overflow small boards otherwise).
export function fitPx(g, text, family, weight, maxW, startPx, minPx = 10) {
  let px = startPx;
  for (; px > minPx; px -= 2) { g.font = `${weight} ${px}px ${family}`; if (g.measureText(text).width <= maxW) break; }
  g.font = `${weight} ${px}px ${family}`;
  return px;
}

// One emissive material per neon colour for the whole set (the static batcher merges per material: a fresh material per tube is a draw call each).
// It joins ctx.neonMaterials, so it follows the lights-on ramp like every other tube.
export function neonShared(ctx, hex, base = 3) {
  ctx.neonKit = ctx.neonKit || new Map();
  let mat = ctx.neonKit.get(hex);
  if (!mat) { mat = makeNeonMaterial(hex, base); ctx.neonMaterials.push(mat); ctx.owned.push(mat); ctx.neonKit.set(hex, mat); }
  return mat;
}

// Merge a group's loose, static, single-material meshes into one mesh per material (draw calls follow the number of materials,
// not the number of parts: the mini keyboard alone was 44 draws). `keep` meshes (animated / mirrored ones) stay as they are.
// Negative-scale children must be kept: baking a mirrored matrix into the geometry would flip its winding.
export function bakeStatic(group, keep = []) {
  const sb = new StaticBatcher();
  let baked = 0;
  for (const child of [...group.children]) {
    if (!child.isMesh || child.isInstancedMesh || Array.isArray(child.material) || keep.includes(child)) continue;
    child.updateMatrix();
    sb.add(child.geometry, child.material, undefined, undefined, { matrix: child.matrix, cast: child.castShadow, receive: child.receiveShadow });
    group.remove(child); baked++;
  }
  if (baked) sb.build(group, "baked");
  return group;
}

// Fallback-safe material lookup (the material library is shared with other agents).
export const pickMat = (m, ...keys) => { for (const k of keys) if (m[k]) return m[k]; return m.painted || m.wall; };

// ---------------------------------------------------------------------------------------------
// floor ambient occlusion (kept from v1, lighter: the v2 floor is bright and clean)
// ---------------------------------------------------------------------------------------------
function bakeFloorAO(quality) {
  const cw = quality.id === "low" ? 256 : 512;
  const ch = Math.round(cw * ROOM.depth / ROOM.width);
  const canvas = createCanvas(cw, ch);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cw, ch);
  const X = (x) => ((x - ROOM.x0) / ROOM.width) * cw;
  const Z = (z) => ((z - ROOM.zBack) / ROOM.depth) * ch;
  const edgeSize = cw * .07;
  const edge = (x0, y0, x1, y1, a) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, "rgba(0,0,0,0)"); return g; };
  ctx.fillStyle = edge(0, 0, edgeSize, 0, .42); ctx.fillRect(0, 0, edgeSize, ch);
  ctx.fillStyle = edge(cw, 0, cw - edgeSize, 0, .42); ctx.fillRect(cw - edgeSize, 0, edgeSize, ch);
  ctx.fillStyle = edge(0, 0, 0, edgeSize, .46); ctx.fillRect(0, 0, cw, edgeSize);
  ctx.fillStyle = edge(0, ch, 0, ch - edgeSize, .3); ctx.fillRect(0, ch - edgeSize, cw, edgeSize);
  // furniture contact shadows (offset trick: shadowBlur works everywhere, unlike ctx.filter)
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.8)";
  ctx.shadowBlur = cw * .026;
  ctx.shadowOffsetX = cw * 4;
  ctx.fillStyle = "#000";
  for (const [x0, z0, x1, z1] of FOOTPRINTS) ctx.fillRect(X(x0) - cw * 4, Z(z0), X(x1) - X(x0), Z(z1) - Z(z0));
  ctx.restore();
  return textureFrom(canvas, { srgb: false, repeat: false, channel: 1, anisotropy: 2 });
}

// ---------------------------------------------------------------------------------------------
// sky: vivid daylight gradient + flat cel clouds, painted on an equirect canvas for the backdrop sphere
// ---------------------------------------------------------------------------------------------
function skyTexture() {
  const W = 1024, H = 512;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#3f8fe8"); grad.addColorStop(.3, "#6db7f5"); grad.addColorStop(.46, "#b5e1fb"); grad.addColorStop(.5, "#fff0d2"); grad.addColorStop(.56, "#ffe7bd"); grad.addColorStop(1, "#ffd9a0");
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const rand = rng(404);
  const cloud = (x, y, s) => {
    const blobs = [[0, 0, 1], [-1.0, .22, .72], [1.05, .2, .8], [-.45, -.34, .78], [.5, -.3, .66], [1.7, .34, .5], [-1.7, .36, .55]];
    const draw = (dx, dy, color) => {
      g.fillStyle = color; g.beginPath();
      for (const [bx, by, br] of blobs) { g.moveTo(x + (bx * s + dx) + br * s * .5, y + by * s * .5 + dy); g.arc(x + bx * s + dx, y + by * s * .5 + dy, br * s * .5, 0, Math.PI * 2); }
      g.fill();
      g.fillRect(x - 2.0 * s + dx, y + .1 * s + dy, 4.0 * s, .22 * s); // flat bottom
    };
    draw(0, s * .1, "#bcd4fb");     // cool underside
    draw(0, 0, "#ffffff");
  };
  for (let i = 0; i < 22; i++) cloud(rand() * W, H * (.16 + rand() * .26), 26 + rand() * 34);
  return textureFrom(canvas, { srgb: true, repeat: false, anisotropy: 2 });
}

// ---------------------------------------------------------------------------------------------
// street towers: flat, saturated blocks with crisp window grids (unlit, so they stay vivid)
// ---------------------------------------------------------------------------------------------
function towerTexture(seed, base, trim, cols, rows) {
  const rand = rng(seed);
  const W = 256, H = 512;
  const canvas = createCanvas(W, H);
  const g = canvas.getContext("2d");
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  const lg = g.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, "rgba(255,255,255,.18)"); lg.addColorStop(.6, "rgba(255,255,255,0)"); lg.addColorStop(1, "rgba(18,22,43,.28)");
  g.fillStyle = lg; g.fillRect(0, 0, W, H);
  const cw = W / cols, rh = H / rows;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const wx = x * cw + cw * .2, wy = y * rh + rh * .16, ww = cw * .6, wh = rh * .56;
    const sky = g.createLinearGradient(0, wy, 0, wy + wh); sky.addColorStop(0, "#d9f1ff"); sky.addColorStop(1, "#7cc2f2");
    g.fillStyle = rand() < .2 ? "#ffd98a" : sky; g.fillRect(wx, wy, ww, wh);
    if (rand() < .3) { g.fillStyle = trim; g.fillRect(wx, wy, ww, wh * (.2 + rand() * .3)); } // blind
    g.fillStyle = "rgba(18,22,43,.35)"; g.fillRect(wx, wy + wh, ww, rh * .06); // sill
    g.fillStyle = "rgba(255,255,255,.55)"; g.fillRect(wx + ww * .08, wy + wh * .08, ww * .12, wh * .84); // glint
  }
  g.fillStyle = trim; g.fillRect(0, 0, W, 10); g.fillRect(0, H - 14, W, 14);
  return textureFrom(canvas, { srgb: true, repeat: true, anisotropy: 2 });
}

// ---------------------------------------------------------------------------------------------
// wall murals: one painted canvas per wall (coordinates are in world metres along the wall). Owner's plans: sponge-painted sky blue, with
// the soft shade of what stands against the wall baked in (crates on their racks, the LP ledges and their records, the bulkhead line).
// ---------------------------------------------------------------------------------------------
function makePainter(kind, ppm) {
  const side = kind !== "back";
  const c0 = side ? ROOM.zBack : ROOM.x0, c1 = side ? ROOM.zFront : ROOM.x1;
  const flip = kind === "left";           // left wall: u runs front -> back
  const len = c1 - c0, H = ROOM.height;
  const W = Math.round(len * ppm), Hh = Math.round(H * ppm);
  const canvas = createCanvas(W, Hh);
  const g = canvas.getContext("2d");
  const X = (c) => (flip ? c1 - c : c - c0) * ppm;
  const Y = (y) => (H - y) * ppm;
  const rect = (a, b, y0, y1, color) => { const xa = X(a), xb = X(b); g.fillStyle = color; g.fillRect(Math.min(xa, xb), Y(y1), Math.abs(xb - xa), (y1 - y0) * ppm); };
  return { canvas, g, X, Y, rect, c0, c1, len, H, ppm, W, Hh };
}

let spongeTile = null;
function paintMural(kind, ppm) {
  const P = makePainter(kind, ppm);
  const { g, rect, c0, c1, H, Y, X } = P;
  // sponge paint: the tileable sponge canvas as a pattern, one tile = 1.1 m, offset per wall so the corners do not repeat
  spongeTile = spongeTile || spongeCanvas(512, 17);
  const pat = g.createPattern(spongeTile, "repeat");
  const k = 1.1 * ppm / spongeTile.width, off = { left: 0, right: 173, back: 311 }[kind];
  if (pat.setTransform && typeof DOMMatrix !== "undefined") pat.setTransform(new DOMMatrix().translateSelf(off, off * .6).scaleSelf(k, k));
  g.fillStyle = pat; g.fillRect(0, 0, P.W, P.Hh);
  const sh = (a) => `rgba(28,42,110,${a})`;
  // a soft-edged shade (blurred on every side: the canvas shadow-offset trick, which works without ctx.filter)
  const soft = (a, b, y0, y1, alpha, blur) => {
    const xa = X(a), xb = X(b), off = P.W * 2;
    g.save(); g.shadowColor = sh(alpha); g.shadowBlur = blur * ppm; g.shadowOffsetX = off; g.fillStyle = "#000";
    g.fillRect(Math.min(xa, xb) - off, Y(y1), Math.abs(xb - xa), (y1 - y0) * ppm);
    g.restore();
  };
  if (kind !== "back") {
    const run = kind === "left" ? WALL_RUNS.left : WALL_RUNS.right;
    soft(run.z0 + .05, run.z1 - .05, -.2, WALL_UNIT.rackTop + .3, .2, .14);       // the crates on their rack shade the wall behind them
    for (const y of run.ledges) soft(run.z0 + .03, run.z1 - .03, y - .1, y - .005, .3, .05);   // under each LP ledge
    if (kind === "right") soft(CD_RACK.z0 + .05, CD_RACK.z1 - .05, -.2, 2.4, .16, .12);         // behind the CD rack
  } else {
    const w = BACK_WINDOW;
    soft(w.x0 - .06, w.x1 + .06, w.y0 - .08, w.y1 + .04, .22, .1);                 // the window reveal
  }
  // baked soft occlusion: bulkhead line, floor line, corners (a blue-violet tinted shade, not grey)
  const vGrad = (y0, y1, a) => { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, sh(a)); gr.addColorStop(1, sh(0)); return gr; };
  g.fillStyle = vGrad(0, .5 * ppm, .3); g.fillRect(0, 0, P.W, .5 * ppm);
  g.fillStyle = vGrad(P.Hh, P.Hh - .22 * ppm, .28); g.fillRect(0, P.Hh - .22 * ppm, P.W, .22 * ppm);
  const hGrad = (x0, x1, a) => { const gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, sh(a)); gr.addColorStop(1, sh(0)); return gr; };
  g.fillStyle = hGrad(0, .45 * ppm, .26); g.fillRect(0, 0, .45 * ppm, P.Hh);
  g.fillStyle = hGrad(P.W, P.W - .45 * ppm, .26); g.fillRect(P.W - .45 * ppm, 0, .45 * ppm, P.Hh);
  void c0; void c1; void H; void rect; void LEDGE;
  return P.canvas;
}

// Back window (owner's plans, photos 21-22): blue-tinted glass in a black steel grid, daylight behind it. Self-lit, kept to a bright mid
// blue so it glows without blooming and never turns the boss (far right of it on screen) into a silhouette.
function backWindowCanvas(ppm) {
  const w = BACK_WINDOW, W = Math.round((w.x1 - w.x0) * ppm), H = Math.round((w.y1 - w.y0) * ppm);
  const c = createCanvas(W, H), g = c.getContext("2d");
  const rand = rng(88);
  const frame = Math.round(.05 * ppm), bar = Math.round(.028 * ppm);
  g.fillStyle = "#1a2038"; g.fillRect(0, 0, W, H);
  const pw = (W - frame * 2 - bar * (w.cols - 1)) / w.cols, ph = (H - frame * 2 - bar * (w.rows - 1)) / w.rows;
  for (let r = 0; r < w.rows; r++) for (let q = 0; q < w.cols; q++) {
    const x = frame + q * (pw + bar), y = frame + r * (ph + bar);
    const t = r / (w.rows - 1);
    const gr = g.createLinearGradient(x, y, x + pw * .4, y + ph);
    const lift = rand() * .12;
    gr.addColorStop(0, `rgb(${Math.round(120 + 60 * (1 - t) + 40 * lift)},${Math.round(176 + 40 * (1 - t) + 30 * lift)},255)`);
    gr.addColorStop(1, `rgb(${Math.round(52 + 30 * (1 - t))},${Math.round(104 + 40 * (1 - t))},${Math.round(222 + 20 * (1 - t))})`);
    g.fillStyle = gr; g.fillRect(x, y, pw, ph);
    // frosted glass speckle + a soft diagonal reflection
    for (let i = 0; i < pw * ph / 90; i++) { g.fillStyle = `rgba(255,255,255,${(rand() * .06).toFixed(3)})`; g.fillRect(x + rand() * pw, y + rand() * ph, 1.5, 1.5); }
    g.save(); g.beginPath(); g.rect(x, y, pw, ph); g.clip();
    g.fillStyle = "rgba(255,255,255,.1)"; g.beginPath(); g.moveTo(x + pw * .1, y + ph); g.lineTo(x + pw * .45, y + ph); g.lineTo(x + pw * .95, y); g.lineTo(x + pw * .6, y); g.closePath(); g.fill();
    g.restore();
    g.strokeStyle = "rgba(10,14,40,.35)"; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, pw - 2, ph - 2);
  }
  // one pane left ajar (brighter daylight), a highlight along the top rail
  const oq = 3, or = 1, ox = frame + oq * (pw + bar), oy = frame + or * (ph + bar);
  g.fillStyle = "rgba(225,240,255,.55)"; g.fillRect(ox + pw * .08, oy + ph * .06, pw * .84, ph * .88);
  g.fillStyle = "rgba(255,255,255,.18)"; g.fillRect(0, 0, W, frame * .35);
  return c;
}

// Mask over the whole ceiling plane (u: x0 -> x1, v: zBack -> zFront): 1 in the open middle of each coffer, darker toward the beams
// and the perimeter, a little darker still in the corners.
function cofferMask(width) {
  const C = CEILING, W = width, H = Math.round(width * ROOM.depth / ROOM.width);
  const c = createCanvas(W, H), g = c.getContext("2d");
  const X = (x) => (x - ROOM.x0) / ROOM.width * W, Z = (z) => (ROOM.zFront - z) / ROOM.depth * H;   // canvas row 0 = front (texture v = 1)
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  const p = C.perimeter, soft = .34;
  const xEdges = [ROOM.x0 + p, ...C.xBeams.flatMap((x) => [x - C.beam / 2, x + C.beam / 2]), ROOM.x1 - p].sort((a, b) => a - b);
  const zEdges = [ROOM.zFront - p, ...C.zBeams.flatMap((z) => [z + C.beam / 2, z - C.beam / 2]), ROOM.zBack + .1].sort((a, b) => b - a);
  g.globalCompositeOperation = "multiply";
  const band = (x0, y0, x1, y1, fromX, fromY, toX, toY) => {
    const gr = g.createLinearGradient(fromX, fromY, toX, toY);
    gr.addColorStop(0, "rgb(120,120,128)"); gr.addColorStop(.45, "rgb(205,205,210)"); gr.addColorStop(1, "#fff");
    g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  };
  for (let i = 0; i < xEdges.length; i += 2) for (let j = 0; j < zEdges.length; j += 2) {
    const ax = X(xEdges[i]), bx = X(xEdges[i + 1]), az = Z(zEdges[j]), bz = Z(zEdges[j + 1]);
    const sx = soft / ROOM.width * W, sz = soft / ROOM.depth * H;
    band(ax, az, ax + sx, bz, ax, 0, ax + sx, 0); band(bx - sx, az, bx, bz, bx, 0, bx - sx, 0);
    band(ax, az, bx, az + sz, 0, az, 0, az + sz); band(ax, bz - sz, bx, bz, 0, bz, 0, bz - sz);
  }
  g.globalCompositeOperation = "source-over";
  const tex = textureFrom(c, { srgb: false, repeat: false });
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

// A compact hatchback for the street (baked shop): extruded side profile with wheel arches, a glass cabin under a painted roof,
// rubber tyres on alloy rims, bumpers, lamps. Faces +x. About 6 draws once merged per material (bakeStatic). Generic: no make, no badge.
export function makeCar(ctx, paint = 0x2e3b4a) {
  const g = new THREE.Group();
  const mats = {
    paint: new THREE.MeshPhysicalMaterial({ color: paint, roughness: .42, metalness: .3, clearcoat: .45, clearcoatRoughness: .2, envMapIntensity: 1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0b0f14, roughness: .16, metalness: .2, envMapIntensity: 1.2 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: .85 }),
    rim: new THREE.MeshStandardMaterial({ color: 0x9a9da2, roughness: .3, metalness: .85 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: .6 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: .4, emissive: 0x1a1814 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x8a1410, roughness: .2, emissive: 0x2a0402 })
  };
  ctx.owned.push(...Object.values(mats));
  const W = 1.72;
  const body = new THREE.Shape();
  body.moveTo(-2.0, .3);
  body.lineTo(-1.72, .3); body.absarc(-1.3, .34, .42, Math.PI, 0, true); body.lineTo(.88, .3);
  body.absarc(1.3, .34, .42, Math.PI, 0, true); body.lineTo(2.0, .3);
  body.lineTo(2.04, .52); body.quadraticCurveTo(2.02, .7, 1.8, .76); body.lineTo(.9, .88); body.lineTo(-1.85, .92);
  body.quadraticCurveTo(-2.04, .88, -2.04, .62); body.lineTo(-2.0, .3);
  const bodyGeo = new THREE.ExtrudeGeometry(body, { depth: W - .12, bevelEnabled: true, bevelThickness: .06, bevelSize: .05, bevelSegments: 3, curveSegments: 10 });
  bodyGeo.translate(0, 0, -(W - .12) / 2);
  const add = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0]) => { const mesh = new THREE.Mesh(geo, mat); mesh.position.set(...pos); mesh.rotation.set(...rot); g.add(mesh); return mesh; };
  add(bodyGeo, mats.paint);
  // cabin: glass all round, a painted roof and pillars
  const cab = new THREE.Shape();
  cab.moveTo(.88, .86); cab.lineTo(.2, 1.36); cab.lineTo(-1.3, 1.4); cab.lineTo(-1.82, .9); cab.lineTo(.88, .86);
  const cabGeo = new THREE.ExtrudeGeometry(cab, { depth: W - .3, bevelEnabled: true, bevelThickness: .04, bevelSize: .03, bevelSegments: 2 });
  cabGeo.translate(0, 0, -(W - .3) / 2);
  add(cabGeo, mats.glass);
  add(new THREE.BoxGeometry(1.52, .05, W - .26), mats.paint, [-.55, 1.42, 0]);
  for (const z of [-(W - .3) / 2 - .02, (W - .3) / 2 + .02]) {
    add(new THREE.BoxGeometry(.09, .52, .05), mats.paint, [-.45, 1.13, z]);                    // B pillar
    add(new THREE.BoxGeometry(.12, .55, .05), mats.paint, [-1.58, 1.14, z], [0, 0, .75]);      // C pillar
    add(new THREE.BoxGeometry(.06, .6, .05), mats.paint, [.53, 1.12, z], [0, 0, -.9]);         // A pillar
  }
  // wheels
  const tyre = new THREE.CylinderGeometry(.31, .31, .2, 22); tyre.rotateX(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(.2, .2, .205, 16); rim.rotateX(Math.PI / 2);
  for (const x of [-1.3, 1.3]) for (const z of [-W / 2 + .14, W / 2 - .14]) { add(tyre, mats.rubber, [x, .31, z]); add(rim, mats.rim, [x, .31, z]); }
  // bumpers, lamps, mirrors
  add(new THREE.BoxGeometry(.12, .16, W - .06), mats.trim, [2.04, .4, 0]);
  add(new THREE.BoxGeometry(.12, .16, W - .06), mats.trim, [-2.05, .4, 0]);
  for (const z of [-.62, .62]) {
    add(new THREE.BoxGeometry(.05, .1, .3), mats.lamp, [2.03, .66, z]);
    add(new THREE.BoxGeometry(.05, .12, .22), mats.tail, [-2.06, .74, z]);
    add(new THREE.BoxGeometry(.1, .07, .12), mats.paint, [.72, .98, z > 0 ? W / 2 + .03 : -W / 2 - .03]);
  }
  add(new THREE.BoxGeometry(.04, .11, .5), mats.trim, [-2.07, .55, 0]);                         // plate recess (blank)
  bakeStatic(g);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return g;
}

export function buildRoom(ctx) {
  const { scene, batcher: B, materials: m, quality } = ctx;
  const out = { updaters: [], texturesToDispose: [] };
  const H = ROOM.height;
  const zF = ROOM.zFront;
  const frame = pickMat(m, "paintedInk", "paintedGreen");
  const inkLacquer = pickMat(m, "lacquerInk", "paintedInk");
  const neonCyan = neonShared(ctx, NEON.cyan, 3.3), neonCoral = neonShared(ctx, NEON.coral, 3.1);

  // Baked shop (ctx.baked, shop.js): the floor, walls, ceiling, back window and the interior of the front wall come from the GLB; this file
  // then only builds the storefront (frames, sills, glass, doors, open/closed card) and the street.
  out.floor = null;
  if (!ctx.baked) {
  // ---------------------------------------------------------------- floor: light grey patterned cement tiles, ~0.31 m, aligned to the room
  const floorGeo = new THREE.PlaneGeometry(ROOM.width, ROOM.depth);
  floorGeo.setAttribute("uv1", floorGeo.attributes.uv.clone());
  const tilesX = 24, tilesZ = 34, perRepeat = 8;       // 8 tiles per texture repeat -> 0.308 x 0.306 m tiles, exact fit wall to wall
  for (const t of [m.floor.map, m.floor.normalMap, m.floor.roughnessMap]) if (t) t.repeat.set(tilesX / perRepeat, tilesZ / perRepeat);
  const ao = bakeFloorAO(quality);
  m.floor.aoMap = ao;
  m.floor.aoMapIntensity = .9;
  const floor = new THREE.Mesh(floorGeo, m.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(ROOM.cx, 0, ROOM.cz);
  floor.receiveShadow = true;
  scene.add(floor);
  out.floor = floor;

  // ---------------------------------------------------------------- walls: structure + one painted mural per wall
  const wallT = .22;
  const wallMat = m.wall;
  B.add(applyBoxUV(new THREE.BoxGeometry(wallT, H, ROOM.depth + .5), 1.6), wallMat, [ROOM.x0 - wallT / 2, H / 2, ROOM.cz], [0, 0, 0], { cast: true });
  B.add(applyBoxUV(new THREE.BoxGeometry(wallT, H, ROOM.depth + .5), 1.6), wallMat, [ROOM.x1 + wallT / 2, H / 2, ROOM.cz], [0, 0, 0], { cast: true });
  B.add(applyBoxUV(new THREE.BoxGeometry(ROOM.width + .6, H, wallT), 1.6), wallMat, [ROOM.cx, H / 2, ROOM.zBack - wallT / 2], [0, 0, 0], { cast: true });
  {
    const ppm = quality.id === "high" ? 210 : quality.id === "medium" ? 150 : 96;
    const mural = (kind, w, pos, rotY) => {
      const tex = textureFrom(paintMural(kind, ppm), { srgb: true, repeat: false, anisotropy: quality.anisotropy });
      const normal = m.wall.normalMap ? m.wall.normalMap.clone() : null;
      if (normal) { normal.wrapS = normal.wrapT = THREE.RepeatWrapping; normal.repeat.set(w / 1.6, H / 1.6); normal.needsUpdate = true; }
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0, normalMap: normal, normalScale: normal ? new THREE.Vector2(.3, .3) : undefined, name: "mural" });
      ctx.owned.push(mat, tex);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, H), mat);
      mesh.position.set(...pos); mesh.rotation.y = rotY; mesh.receiveShadow = true;
      scene.add(mesh);
      return mesh;
    };
    mural("left", ROOM.depth, [ROOM.x0 + .003, H / 2, ROOM.cz], Math.PI / 2);
    mural("right", ROOM.depth, [ROOM.x1 - .003, H / 2, ROOM.cz], -Math.PI / 2);
    mural("back", ROOM.width, [ROOM.cx, H / 2, ROOM.zBack + .003], 0);
  }
  // baseboard (ink, crisp); the ceiling's perimeter bulkhead (below) closes the wall tops
  const lengthZ = ROOM.depth;
  for (const x of [ROOM.x0, ROOM.x1]) {
    const s = x < 0 ? 1 : -1;
    B.box(.03, .09, lengthZ, frame, [x + s * .02, .045, ROOM.cz], [0, 0, 0], { bevel: .004 });
  }
  B.box(ROOM.width, .09, .03, frame, [ROOM.cx, .045, ROOM.zBack + .02], [0, 0, 0], { bevel: .004 });

}
    // ---------------------------------------------------------------- front wall with openings (interior face cream, bulkheads ink)
  const T = .3;
  const zc = zF + T / 2;
  const pillar = (x0, x1) => B.add(applyBoxUV(new THREE.BoxGeometry(x1 - x0, H, T), 1.6), m.wall, [(x0 + x1) / 2, H / 2, zc]);
  if (!ctx.baked) {
    pillar(ROOM.x0 - .3, FRONT.windowA.x0);
    pillar(FRONT.windowA.x1, FRONT.door.x0);
    pillar(FRONT.door.x1, FRONT.windowB.x0);
    pillar(FRONT.windowB.x1, ROOM.x1 + .3);
  }
  const bulk = (x0, x1) => B.add(applyBoxUV(new THREE.BoxGeometry(x1 - x0, FRONT.sill, T), 1.6), pickMat(m, "paintedInk", "paintedGreen"), [(x0 + x1) / 2, FRONT.sill / 2, zc]);
  if (!ctx.baked) {
    bulk(FRONT.windowA.x0, FRONT.windowA.x1);
    bulk(FRONT.windowB.x0, FRONT.windowB.x1);
  }
  const header = (x0, x1, y0) => B.add(applyBoxUV(new THREE.BoxGeometry(x1 - x0, H - y0, T), 1.6), m.wall, [(x0 + x1) / 2, y0 + (H - y0) / 2, zc]);
  if (!ctx.baked) {
    header(FRONT.windowA.x0, FRONT.windowA.x1, FRONT.lintel);
    header(FRONT.windowB.x0, FRONT.windowB.x1, FRONT.lintel);
    header(FRONT.door.x0, FRONT.door.x1, FRONT.lintel);
  }
  // Baked shop: the storefront joinery (pilasters, stall risers, frames, transoms, sills, fascia, awnings), the building's facade, the
  // pavement and the street are in the GLB (scripts/blender/exterior.py, lit by the exterior bake). Only the glass, the doors and the
  // OPEN/CLOSED card stay here (dynamic), plus the passers-by and the passing car.
  const B0 = B;
  const skip = { add() {}, box() {} };
  const BF = ctx.baked ? skip : B0;       // fixtures the baked storefront replaces
  // exterior skin: teal pillars and headers so the shop-front reads as one bold colour block (coral awnings + kick panels, ink frames)
  if (!ctx.baked) {
    const skin = new THREE.MeshStandardMaterial({ color: 0x0c8693, roughness: .85, name: "facadeTeal" }); // deeper than the interior teal: it sits in direct sun
    ctx.owned.push(skin);
    const zs = zF + T + .004;
    const skinBox = (x0, x1, y0, y1) => B.add(applyBoxUV(new THREE.BoxGeometry(x1 - x0, y1 - y0, .008), 1.6), skin, [(x0 + x1) / 2, (y0 + y1) / 2, zs], [0, 0, 0], { cast: false });
    skinBox(ROOM.x0 - .3, FRONT.windowA.x0, 0, H); skinBox(FRONT.windowA.x1, FRONT.door.x0, 0, H);
    skinBox(FRONT.door.x1, FRONT.windowB.x0, 0, H); skinBox(FRONT.windowB.x1, ROOM.x1 + .3, 0, H);
    skinBox(FRONT.windowA.x0, FRONT.windowA.x1, FRONT.lintel, H); skinBox(FRONT.windowB.x0, FRONT.windowB.x1, FRONT.lintel, H); skinBox(FRONT.door.x0, FRONT.door.x1, FRONT.lintel, H);
  }
  // window and door frames (ink), slim mullions, transom bars
  const fz = zF - .02;
  const addFrame = (x0, x1, y0, y1, mullions = []) => {
    const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    BF.box(w, .06, .12, frame, [cx, y1 - .03, fz], [0, 0, 0], { bevel: .008, tile: .5 });
    BF.box(w, .06, .12, frame, [cx, y0 + .03, fz], [0, 0, 0], { bevel: .008, tile: .5 });
    BF.box(.06, h, .12, frame, [x0 + .03, cy, fz], [0, 0, 0], { bevel: .008, tile: .5 });
    BF.box(.06, h, .12, frame, [x1 - .03, cy, fz], [0, 0, 0], { bevel: .008, tile: .5 });
    for (const mx of mullions) BF.box(.04, h, .09, frame, [mx, cy, fz], [0, 0, 0], { bevel: .006, tile: .5 });
  };
  addFrame(FRONT.windowA.x0, FRONT.windowA.x1, FRONT.sill, FRONT.lintel, [-2.15, -1.65]);
  addFrame(FRONT.windowB.x0, FRONT.windowB.x1, FRONT.sill, FRONT.lintel, [2.55]);
  BF.box(FRONT.windowA.x1 - FRONT.windowA.x0, .04, .09, frame, [(FRONT.windowA.x0 + FRONT.windowA.x1) / 2, 2.35, fz], [0, 0, 0], { bevel: .006 });
  BF.box(FRONT.windowB.x1 - FRONT.windowB.x0, .04, .09, frame, [(FRONT.windowB.x0 + FRONT.windowB.x1) / 2, 2.35, fz], [0, 0, 0], { bevel: .006 });
  // cyan neon along the top of both windows (shop-front glow, visible from the street)
  for (const w of [FRONT.windowA, FRONT.windowB]) BF.add(new THREE.BoxGeometry(w.x1 - w.x0 - .12, .014, .014), neonCyan, [(w.x0 + w.x1) / 2, FRONT.lintel - .075, zF + .0], [0, 0, 0], { cast: false, receive: false });
  // door frame + transom
  const dcx = (FRONT.door.x0 + FRONT.door.x1) / 2;
  BF.box(FRONT.door.x1 - FRONT.door.x0, .08, .14, frame, [dcx, FRONT.doorTop + .04, fz], [0, 0, 0], { bevel: .008 });
  BF.box(.08, FRONT.doorTop, .14, frame, [FRONT.door.x0 + .04, FRONT.doorTop / 2, fz], [0, 0, 0], { bevel: .008 });
  BF.box(.08, FRONT.doorTop, .14, frame, [FRONT.door.x1 - .04, FRONT.doorTop / 2, fz], [0, 0, 0], { bevel: .008 });
  BF.box(FRONT.door.x1 - FRONT.door.x0, .05, .1, frame, [dcx, FRONT.lintel - .025, fz], [0, 0, 0], { bevel: .006 });
  // sill boards (interior): crisp cream lacquer with ink edge
  for (const w of [FRONT.windowA, FRONT.windowB]) BF.box(w.x1 - w.x0 + .2, .05, .3, pickMat(m, "lacquerPaper", "paintedCream"), [(w.x0 + w.x1) / 2, FRONT.sill + .025, zF - .08], [0, 0, 0], { bevel: .01 });

  // glass (double-sided, never casts shadows so the sun reaches the floor)
  const glassGroup = new THREE.Group();
  const glassPane = (x0, x1, y0, y1) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), m.glass);
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, ctx.baked ? zF + .18 : zF + .1);   // (baked: in the middle of the GLB's frames)
    mesh.renderOrder = 3;
    glassGroup.add(mesh);
  };
  glassPane(FRONT.windowA.x0, FRONT.windowA.x1, FRONT.sill, FRONT.lintel);
  glassPane(FRONT.windowB.x0, FRONT.windowB.x1, FRONT.sill, FRONT.lintel);
  glassPane(FRONT.door.x0, FRONT.door.x1, FRONT.doorTop + .08, FRONT.lintel - (ctx.baked ? .07 : .06));
  scene.add(glassGroup);

  // ---------------------------------------------------------------- doors (animated): coral lacquer leaves, steel pulls
  const doorLeaves = [];
  // baked shop: the shopfront's green paint (the same texture and colour as the GLB's joinery), brass push bars and kick plates
  const doorMat = ctx.baked ? ctx.baked.plainMaterial("x_paint") : pickMat(m, "lacquerCoral", "paintedCoral");
  const brass = ctx.baked ? pickMat(m, "brass", "steel") : m.steel;
  const mkLeaf = (hingeX, dir) => {
    const pivot = new THREE.Group();
    pivot.position.set(hingeX, 0, ctx.baked ? zF + .1 : zF + .02);
    const width = (FRONT.door.x1 - FRONT.door.x0) / 2 - .04;
    const leaf = new THREE.Group();
    const h = FRONT.doorTop - .06;
    const stile = (x, w) => { const mesh = new THREE.Mesh(woodBox(w, h, .05, { bevel: .01, tile: .5 }), doorMat); mesh.position.set(dir * x, h / 2 + .03, 0); mesh.castShadow = true; leaf.add(mesh); };
    stile(.05, .1); stile(width - .05, .1);
    for (const y of [.12, h - .06]) { const rail = new THREE.Mesh(woodBox(width, y === .12 ? .22 : .12, .05, { bevel: .01, tile: .5 }), doorMat); rail.position.set(dir * width / 2, y + .03, 0); rail.castShadow = true; leaf.add(rail); }
    const mid = new THREE.Mesh(woodBox(width, .06, .05, { bevel: .006, tile: .5 }), doorMat); mid.position.set(dir * width / 2, h * .46, 0); leaf.add(mid);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(width - .14, h - .52), m.glass);
    glass.position.set(dir * width / 2, h * .53, 0); glass.renderOrder = 3; leaf.add(glass);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(.013, .013, .5, 12), brass);
    bar.position.set(dir * (width - .1), 1.05, .05); bar.castShadow = true; leaf.add(bar);
    if (ctx.baked) {
      const bar2 = bar.clone(); bar2.position.z = -.05; leaf.add(bar2);
      for (const z of [.027, -.027]) { const kick = new THREE.Mesh(new THREE.BoxGeometry(width - .02, .16, .003), brass); kick.position.set(dir * width / 2, .12, z); leaf.add(kick); }
    }
    pivot.add(leaf);
    scene.add(pivot);
    doorLeaves.push({ pivot, dir });
    return pivot;
  };
  mkLeaf(FRONT.door.x0 + .02, 1);
  mkLeaf(FRONT.door.x1 - .02, -1);
  // OPEN/CLOSED card hanging on the door (turns when the shop opens)
  const signPivot = new THREE.Group();
  signPivot.position.set(dcx - .22, 1.62, ctx.baked ? zF + .04 : zF - .05);
  const mkFace = (label, bg, fg, flip) => {
    const c = createCanvas(512, 300); const g = c.getContext("2d");
    g.fillStyle = bg; g.fillRect(0, 0, 512, 300);
    g.strokeStyle = fg; g.lineWidth = 8; g.strokeRect(14, 14, 484, 272);
    g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle";
    fitPx(g, label[0], FONT.display, 900, 420, 110); g.fillText(label[0], 256, 118);
    g.font = `700 36px ${FONT.mono}`; g.fillText(label[1], 256, 226);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(.26, .152), new THREE.MeshStandardMaterial({ map: textureFrom(c, { srgb: true, repeat: false }), roughness: .5 }));
    mesh.rotation.y = flip ? 0 : Math.PI;
    mesh.position.z = flip ? .002 : -.002;
    mesh.castShadow = false;
    return mesh;
  };
  // Face toward the street (+z) first: CLOSED. Face toward the shop (-z): OPEN.
  if (ctx.baked) signPivot.add(mkFace(["FERMÉ", "CLOSED"], "#efe5cf", "#7c2219", true), mkFace(["OUVERT", "OPEN"], "#efe5cf", "#24503b", false));
  else signPivot.add(mkFace(["FERMÉ", "CLOSED"], PAL.coral, PAL.ink, true), mkFace(["OUVERT", "OPEN"], PAL.mint, PAL.ink, false));
  const string = new THREE.Mesh(new THREE.CylinderGeometry(.002, .002, .12, 4), m.steel);
  string.position.y = .13; signPivot.add(string);
  scene.add(signPivot);

  if (!ctx.baked) {
  // ---------------------------------------------------------------- ceiling (owner's plans, photos 23-24): deep-blue coffers between sky-blue
  // downstand beams, two long fluorescent tubes in white housings per coffer. The coffer field is one plane (it blocks the sun: daylight
  // enters through the windows only); beams, housings and tubes are static-batched (3 draws). The spot lights of lighting.js sit inside the
  // coffers and read as the tubes' light.
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.width, ROOM.depth), pickMat(m, "ceilingDeep", "ceilingPlain"));   // material name "ceilingSky": left out of the floor mirror
  // baked coffer shading: each coffer darkens softly into its corners and along the beams (painted once into a mask that multiplies the
  // colour AND the glow), so the ceiling reads as recessed panels instead of one flat blue sheet. No per-frame cost.
  if (ceiling.material.name === "ceilingSky") {
    const mask = cofferMask(quality.id === "low" ? 256 : 512);
    ceiling.material.map = mask; ceiling.material.emissiveMap = mask; ceiling.material.needsUpdate = true;
    ctx.owned.push(mask);
  }
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(ROOM.cx, H, ROOM.cz);
  ceiling.receiveShadow = false;
  ceiling.castShadow = true;
  scene.add(ceiling);
  {
    const C = CEILING, beamMat = pickMat(m, "beamBlue", "ceilingPlain"), y = H - C.drop / 2, p = C.perimeter;
    const beam = (w, d, x, z) => B.box(w, C.drop, d, beamMat, [x, y, z], [0, 0, 0], { bevel: .008, tile: 1.4, cast: false });
    beam(p, ROOM.depth, ROOM.x0 + p / 2, ROOM.cz); beam(p, ROOM.depth, ROOM.x1 - p / 2, ROOM.cz);
    beam(ROOM.width - 2 * p, p, ROOM.cx, ROOM.zFront - p / 2);
    beam(ROOM.width - 2 * p, .1, ROOM.cx, ROOM.zBack + .05);                         // back: a slim one (the SIDE A neon hangs below)
    for (const xb of C.xBeams) beam(C.beam, ROOM.depth - p - .1, xb, ROOM.cz - (p - .1) / 2);
    for (const zb of C.zBeams) beam(ROOM.width - 2 * p, C.beam, ROOM.cx, zb);
    const edges = [ROOM.zFront - p, ...C.zBeams, ROOM.zBack + .1];
    const housing = pickMat(m, "lacquerPaper", "paintedCream");
    const tubeGeo = new THREE.CylinderGeometry(.017, .017, 1, 10, 1, true);
    const xs = [...C.tubes.center, ...C.tubes.side, ...C.tubes.side.map((v) => -v)];
    for (let i = 0; i < edges.length - 1; i++) {
      const z0 = edges[i + 1] + (i + 1 < edges.length - 1 ? C.beam / 2 : 0), z1 = edges[i] - (i > 0 ? C.beam / 2 : 0);
      const len = z1 - z0 - .4, zc = (z0 + z1) / 2;
      for (const x of xs) {
        B.box(.1, .03, len + .06, housing, [x, H - .018, zc], [0, 0, 0], { bevel: .006, cast: false, receive: false });
        B.add(tubeGeo, m.tube, [x, H - .05, zc], [Math.PI / 2, 0, 0], { cast: false, receive: false, scale: [1, len, 1] });
      }
    }
  }

  // ---------------------------------------------------------------- back window (blue gridded steel glazing) with a reveal and a sill
  {
    const w = BACK_WINDOW, ww = w.x1 - w.x0, wh = w.y1 - w.y0, cx = (w.x0 + w.x1) / 2;
    const ppm = quality.id === "low" ? 180 : 320;
    const tex = textureFrom(backWindowCanvas(ppm), { srgb: true, repeat: false, anisotropy: quality.anisotropy });
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.06, 1.06, 1.06), name: "backWindow" });
    ctx.owned.push(mat, tex);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), mat);
    glass.position.set(cx, (w.y0 + w.y1) / 2, ROOM.zBack + .008);
    scene.add(glass);
    out.backWindow = glass;
    const steel = pickMat(m, "paintedInk", "paintedGreen");
    B.box(ww + .16, .045, .16, pickMat(m, "lacquerPaper", "paintedCream"), [cx, w.y0 - .022, ROOM.zBack + .08], [0, 0, 0], { bevel: .008 });
    B.box(ww + .1, .05, .05, steel, [cx, w.y1 + .025, ROOM.zBack + .025], [0, 0, 0], { bevel: .004, cast: false });
    for (const x of [w.x0 - .025, w.x1 + .025]) B.box(.05, wh + .1, .05, steel, [x, (w.y0 + w.y1) / 2, ROOM.zBack + .025], [0, 0, 0], { bevel: .004, cast: false });
  }

}
  // ---------------------------------------------------------------- exterior
  const exterior = new THREE.Group();
  let car = null, carMat = null, toon = null;
  if (!ctx.baked) {
    // ---------------------------------------------------------------- exterior: facade, awnings, pavement, street
  const facade = new THREE.Mesh(applyBoxUV(new THREE.BoxGeometry(ROOM.width + 1.2, 1.3, .24), 1.6), frame);
  facade.position.set(ROOM.cx, H + .62, zF + .12); facade.castShadow = true; facade.receiveShadow = true; exterior.add(facade);
  const signTex = textureFrom(drawSignBoard("SIDE A RECORDS", { width: 2048, height: 380, bg: PAL.ink, fg: PAL.paper, border: PAL.sun, sub: "PROJECTS STORE · ADAM SOPPELSA" }), { srgb: true, repeat: false, anisotropy: quality.anisotropy });
  const fascia = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 1.0), new THREE.MeshStandardMaterial({ map: signTex, roughness: .5, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: .16 }));
  fascia.position.set(ROOM.cx, H + .62, zF + .245); exterior.add(fascia);
  // neon trim above and below the fascia (picked up by bloom from the street)
  for (const [y, mat] of [[H + .62 + .53, neonCyan], [H + .62 - .53, neonCoral]]) {
    const tube = new THREE.Mesh(new THREE.BoxGeometry(5.4, .028, .028), mat); tube.position.set(ROOM.cx, y, zF + .255); exterior.add(tube);
  }
  // lower exterior panels: coral under the windows
  for (const [x0, x1] of [[FRONT.windowA.x0, FRONT.windowA.x1], [FRONT.windowB.x0, FRONT.windowB.x1]]) {
    const panel = new THREE.Mesh(woodBox(x1 - x0 - .1, FRONT.sill - .15, .05, { bevel: .015, tile: .8 }), pickMat(m, "paintedCoral", "painted"));
    panel.position.set((x0 + x1) / 2, FRONT.sill / 2, zF + .32); panel.castShadow = true; exterior.add(panel);
  }
  // striped awnings over both windows (flat cel colours, scalloped valance)
  {
    const stripes = (w) => {
      const S = 512, c = createCanvas(S, 256), g = c.getContext("2d");
      const n = Math.max(6, Math.round(w / .22)), sw = S / n;
      for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? PAL.paper : PAL.coral; g.fillRect(i * sw, 0, sw + 1, 256); }
      const lg = g.createLinearGradient(0, 0, 0, 256); lg.addColorStop(0, "rgba(255,255,255,.15)"); lg.addColorStop(1, "rgba(34,22,86,.22)");
      g.fillStyle = lg; g.fillRect(0, 0, S, 256);
      return textureFrom(c, { srgb: true, repeat: false, anisotropy: 2 });
    };
    const valance = (w) => {
      const S = 512, c = createCanvas(S, 64), g = c.getContext("2d");
      const n = Math.max(6, Math.round(w / .22)), sw = S / n;
      for (let i = 0; i < n; i++) {
        g.fillStyle = i % 2 ? PAL.paper : PAL.coral;
        g.beginPath(); g.moveTo(i * sw, 0); g.lineTo((i + 1) * sw + 1, 0); g.lineTo((i + 1) * sw + 1, 36); g.arc(i * sw + sw / 2, 36, sw / 2 + .5, 0, Math.PI); g.lineTo(i * sw, 36); g.closePath(); g.fill();
      }
      return textureFrom(c, { srgb: true, repeat: false, anisotropy: 2 });
    };
    const mk = (x0, x1) => {
      const w = x1 - x0 + .24, cxm = (x0 + x1) / 2;
      const top = { y: 3.02, z: zF + .3 }, drop = .42, reach = .8;
      const len = Math.hypot(reach, drop), ang = Math.atan2(drop, reach);
      const sheetTex = stripes(w), valTex = valance(w);
      ctx.owned.push(sheetTex, valTex);
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, len), new THREE.MeshStandardMaterial({ map: sheetTex, roughness: .85, side: THREE.DoubleSide }));
      sheet.position.set(cxm, top.y - drop / 2, top.z + reach / 2);
      sheet.rotation.x = -(Math.PI / 2 - ang);
      const val = new THREE.Mesh(new THREE.PlaneGeometry(w, .16), new THREE.MeshStandardMaterial({ map: valTex, roughness: .85, side: THREE.DoubleSide, transparent: true, alphaTest: .5 }));
      val.position.set(cxm, top.y - drop - .08 + .02, top.z + reach);
      exterior.add(sheet, val);
      for (const sx of [-w / 2 + .05, w / 2 - .05]) {
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(.01, .01, len + .05, 8), m.steel);
        rod.position.set(cxm + sx, top.y - drop / 2 - .02, top.z + reach / 2);
        rod.rotation.set(Math.PI / 2 + ang, 0, 0);
        exterior.add(rod);
      }
    };
    mk(FRONT.windowA.x0, FRONT.windowA.x1);
    mk(FRONT.windowB.x0, FRONT.windowB.x1);
  }
  // pavement + curb + road (flat ink asphalt with a dashed sun line)
  const pave = new THREE.Mesh(new THREE.PlaneGeometry(40, 3.2), m.pavement);
  for (const t of [m.pavement.map, m.pavement.normalMap, m.pavement.roughnessMap]) if (t) t.repeat.set(40 / 1.2, 3.2 / 1.2);
  pave.rotation.x = -Math.PI / 2; pave.position.set(0, .001, zF + 1.9); pave.receiveShadow = true; exterior.add(pave);
  const roadTex = (() => {
    const c = createCanvas(1024, 256), g = c.getContext("2d");
    g.fillStyle = "#3a4062"; g.fillRect(0, 0, 1024, 256);
    g.fillStyle = PAL.sun; for (let x = 20; x < 1024; x += 128) g.fillRect(x, 120, 72, 12);
    g.fillStyle = "rgba(255,246,227,.55)"; g.fillRect(0, 232, 1024, 8);
    return textureFrom(c, { srgb: true, repeat: false, anisotropy: 4 });
  })();
  ctx.owned.push(roadTex);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(60, 18), new THREE.MeshStandardMaterial({ map: roadTex, roughness: .9 }));
  road.rotation.x = -Math.PI / 2; road.position.set(0, -.12, zF + 12.6); road.rotation.z = Math.PI; exterior.add(road);
  const curb = new THREE.Mesh(new THREE.BoxGeometry(40, .14, .22), new THREE.MeshStandardMaterial({ color: 0xe9dcc2, roughness: .9 }));
  curb.position.set(0, -.02, zF + 3.6); exterior.add(curb);
  // sandwich board + planters by the door (cheap, readable from the entrance dolly)
  {
    const board = new THREE.Group();
    board.position.set(1.95, 0, zF + 1.15); board.rotation.y = -.25;
    const tex = textureFrom((() => {
      const c = createCanvas(256, 360), g = c.getContext("2d");
      g.fillStyle = PAL.ink; g.fillRect(0, 0, 256, 360);
      g.fillStyle = PAL.coral; g.fillRect(0, 0, 256, 26); g.fillStyle = PAL.sun; g.fillRect(0, 334, 256, 26);
      g.fillStyle = PAL.paper; g.textAlign = "center"; g.textBaseline = "middle";
      fitPx(g, "SIDE A", FONT.display, 900, 200, 52); g.fillText("SIDE A", 128, 130);
      g.fillStyle = PAL.cyan; g.font = `700 20px ${FONT.mono}`; g.fillText("PROJECTS STORE", 128, 190);
      g.fillStyle = PAL.sun; g.beginPath(); g.arc(128, 262, 40, 0, Math.PI * 2); g.fill(); g.fillStyle = PAL.ink; g.beginPath(); g.arc(128, 262, 14, 0, Math.PI * 2); g.fill();
      return c;
    })(), { srgb: true, repeat: false, anisotropy: 4 });
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: .6 });
    ctx.owned.push(faceMat, tex);
    for (const s of [-1, 1]) {
      const side = new THREE.Group();
      side.rotation.y = s > 0 ? 0 : Math.PI;
      const leg = new THREE.Mesh(woodBox(.6, .92, .03, { bevel: .01, tile: .6 }), frame);
      leg.position.set(0, .45, .09); leg.rotation.x = -.2; side.add(leg);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(.52, .74), faceMat);
      face.position.set(0, .45, .09 + .0165 / Math.cos(.2)); face.rotation.x = -.2;
      side.add(face);
      board.add(side);
    }
    exterior.add(board);
    const potMat = new THREE.MeshStandardMaterial({ color: 0xf0e4c9, roughness: .5 }), potInk = new THREE.MeshStandardMaterial({ color: 0x1b2145, roughness: .45 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x35d99d, roughness: .6, flatShading: true });
    ctx.owned.push(potMat, potInk, leafMat);
    for (const [x, mat] of [[-.02, potInk], [1.65, potMat]]) {
      const planter = new THREE.Group();
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(.2, .16, .42, 20), mat); pot.position.set(x, .21, zF + .7); planter.add(pot);
      for (let i = 0; i < 9; i++) { const lf = new THREE.Mesh(new THREE.ConeGeometry(.045, .6 + (i % 3) * .12, 5), leafMat); const a = i / 9 * Math.PI * 2; lf.position.set(x + Math.cos(a) * .08, .42 + .3, zF + .7 + Math.sin(a) * .08); lf.rotation.set(Math.sin(a) * .35, 0, -Math.cos(a) * .35); planter.add(lf); }
      exterior.add(bakeStatic(planter));
    }
  }
  // opposite towers: flat saturated blocks with crisp window grids
  const rand = rng(5);
  const towerPalette = [[PAL.coral, PAL.ink], [PAL.sun, PAL.coral], [PAL.cyan, PAL.ink], [PAL.violet, PAL.sun], [PAL.mint, PAL.ink], [PAL.paper, PAL.coral], [PAL.sky, PAL.violet], [PAL.teal, PAL.sun]];
  let bx = -26, ti = 0;
  while (bx < 26) {
    const w = rand.range(5, 9), h = rand.range(9, 15);
    const [base, trim] = towerPalette[ti++ % towerPalette.length];
    const tex = towerTexture(Math.floor(rand() * 999), base, trim, Math.round(w / 1.6), Math.round(h / 3));
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 6), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.05, 1.05, 1.05), fog: false }));
    b.position.set(bx + w / 2, h / 2, zF + 23);
    exterior.add(b);
    bx += w + .15;
    out.texturesToDispose.push(tex);
  }
  // parked car, lamp post, tree, bench and bike on the street (seen through the windows). Everything uses the same 4-step cel ramp as the
  // flat-colour towers (v1's faceted blobs and a dark smooth car lump read as 2005 mobile next to them).
  const ramp = (() => {
    const t = new THREE.DataTexture(new Uint8Array([96, 168, 226, 255]), 4, 1, THREE.RedFormat);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
    return t;
  })();
  ctx.owned.push(ramp);
  toon = (color) => { const mat = new THREE.MeshToonMaterial({ color, gradientMap: ramp }); ctx.owned.push(mat); return mat; };
  carMat = toon(0xff6a55);
  const creamMat = toon(0xfff1d2);
  const glassMat = toon(0x8fd2ff);
  const tireMat = toon(0x232a57);
  const stripeMat = toon(0xffc83d);
  car = new THREE.Group();
  car.position.set(-1.7, 0, zF + 5.6);
  car.rotation.y = .04;
  const add = (geo, mat, pos, rot) => { const mesh = new THREE.Mesh(geo, mat); mesh.position.set(...pos); if (rot) mesh.rotation.set(...rot); mesh.castShadow = true; mesh.receiveShadow = true; car.add(mesh); return mesh; };
  add(woodBox(4.2, .62, 1.7, { bevel: .22, tile: 2 }), carMat, [0, .58, 0]);
  add(woodBox(2.3, .55, 1.55, { bevel: .2, tile: 2 }), carMat, [-.1, 1.08, 0]);
  add(woodBox(2.1, .36, 1.6, { bevel: .12, tile: 2 }), glassMat, [-.1, 1.1, 0]);
  add(woodBox(2.24, .05, 1.2, { bevel: .02, tile: 2 }), stripeMat, [-.1, 1.38, 0]);
  add(woodBox(4.22, .06, 1.72, { bevel: .02, tile: 2 }), creamMat, [0, .45, 0]);
  for (const x of [-1.4, 1.4]) for (const z of [-.85, .85]) {
    add(new THREE.CylinderGeometry(.33, .33, .22, 24), tireMat, [x, .33, z], [Math.PI / 2, 0, 0]);
    add(new THREE.CylinderGeometry(.17, .17, .235, 16), creamMat, [x, .33, z], [Math.PI / 2, 0, 0]);
  }
  for (const z of [-.6, .6]) add(new THREE.SphereGeometry(.12, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .92, .7).multiplyScalar(2.5) }), [2.1, .66, z]);
  bakeStatic(car);
  exterior.add(car);
  const post = new THREE.Group();
  post.position.set(3.4, 0, zF + 3.3);
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a3366, roughness: .45, metalness: .5 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.05, .08, 4.2, 10), iron); pole.position.y = 2.1; pole.castShadow = true; post.add(pole);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(.2, 14, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, .9, .65).multiplyScalar(2) })); lamp.position.y = 4.35; post.add(lamp);
  exterior.add(post);
  // street tree on the pavement: smooth canopy of overlapping spheres, a lit top lobe, ink-violet trunk
  const tree = new THREE.Group();
  tree.position.set(-4.5, 0, zF + 2.9);
  tree.scale.setScalar(.72);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.12, .18, 2.6, 12), toon(0x5a4668)); trunk.position.y = 1.3; tree.add(trunk);
  const leafDark = toon(0x16a06c), leafLight = toon(0x49c987);
  const canopy = [[0, 3.2, 0, 1.15], [-.85, 3.0, .3, .85], [.85, 3.05, -.2, .9], [.1, 4.0, .1, .85], [-.35, 3.7, -.7, .7], [.5, 3.6, .7, .7]];
  canopy.forEach(([x, y, z, r], i) => { const blob = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), i === 3 ? leafLight : leafDark); blob.position.set(x, y, z); tree.add(blob); });
  bakeStatic(tree);
  exterior.add(tree);
  // pavement bench (ink frame, sun slats) facing the shop, and a coral bike propped against the lamp post (not on the low tier: draw-call diet)
  if (quality.id !== "low") {
    const bench = new THREE.Group();
    bench.position.set(-2.3, 0, zF + 2.7);
    const ink = toon(0x2a3366), slat = toon(0xffc83d);
    for (const sx of [-.7, .7]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(.06, .45, .5), ink); leg.position.set(sx, .225, 0); bench.add(leg); }
    for (let i = 0; i < 4; i++) { const sl = new THREE.Mesh(new THREE.BoxGeometry(1.6, .04, .1), slat); sl.position.set(0, .46, -.17 + i * .115); bench.add(sl); }
    for (let i = 0; i < 3; i++) { const sl = new THREE.Mesh(new THREE.BoxGeometry(1.6, .1, .035), slat); sl.position.set(0, .66 + i * .13, -.24); sl.rotation.x = -.12; bench.add(sl); }
    bench.rotation.y = Math.PI;      // back to the street, seat facing the shop
    exterior.add(bakeStatic(bench));
    const bike = new THREE.Group();
    bike.position.set(3.05, 0, zF + 3.05);
    bike.rotation.y = -.35;
    const frameM = toon(0xff6a55), tyre = toon(0x232a57);
    for (const wx of [-.42, .42]) { const wheel = new THREE.Mesh(new THREE.TorusGeometry(.33, .028, 8, 28), tyre); wheel.position.set(wx, .36, 0); bike.add(wheel); }
    const bar = (x0, y0, x1, y1) => { const len = Math.hypot(x1 - x0, y1 - y0); const m1 = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, len, 8), frameM); m1.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0); m1.rotation.z = Math.atan2(-(x1 - x0), y1 - y0); bike.add(m1); };
    bar(-.42, .36, -.1, .72); bar(-.1, .72, .3, .72); bar(.3, .72, .42, .36); bar(-.1, .72, -.05, .36); bar(-.42, .36, -.05, .36); bar(-.05, .36, .3, .72);
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(.2, .035, .09), tyre); saddle.position.set(-.12, .77, 0); bike.add(saddle);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(.05, .035, .5), tyre); handle.position.set(.31, .78, 0); bike.add(handle);
    exterior.add(bakeStatic(bike));
    // painted sun stripe along the curb and a vinyl-disc decal on the pavement in front of the left window (the pavement was one empty lilac field)
    const curbStripe = new THREE.Mesh(new THREE.BoxGeometry(40, .012, .07), toon(0xffc83d)); curbStripe.position.set(0, .052, zF + 3.52); exterior.add(curbStripe);
    const dc = createCanvas(512), dg = dc.getContext("2d"), DR = 256;
    const dring = (r, color) => { dg.fillStyle = color; dg.beginPath(); dg.arc(DR, DR, r * DR, 0, Math.PI * 2); dg.fill(); };
    dring(1, PAL.paper); dring(.94, PAL.coral); dring(.82, PAL.ink); dring(.62, PAL.sun); dring(.54, PAL.ink); dring(.3, PAL.cyan); dring(.06, PAL.paper);
    const dTex = textureFrom(dc, { srgb: true, repeat: false, anisotropy: 4 });
    const dMat = new THREE.MeshStandardMaterial({ map: dTex, transparent: true, roughness: .8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
    ctx.owned.push(dTex, dMat);
    const decal = new THREE.Mesh(new THREE.CircleGeometry(.85, 48), dMat);
    decal.rotation.set(-Math.PI / 2, 0, .5); decal.position.set(-1.7, .006, zF + 1.8); decal.receiveShadow = true; decal.renderOrder = 1;
    exterior.add(decal);
  }
  } else {
    // Baked shop: the facade, awnings, pavement, street, tree and lamp post are in the GLB. Dynamic extras: a chalkboard A-frame by the
    // door (wood frame, chalk lettering) and a car parked across the street (makeCar; a second one drives past now and then).
    const board = new THREE.Group();
    board.position.set(1.95, 0, zF + 1.05); board.rotation.y = -.25;
    const tex = textureFrom((() => {
      const c = createCanvas(256, 360), g = c.getContext("2d");
      g.fillStyle = "#26292a"; g.fillRect(0, 0, 256, 360);
      const r = rng(17);
      for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${(r() * .05).toFixed(3)})`; g.fillRect(r() * 256, r() * 360, 2 + r() * 10, 1 + r() * 2); }   // chalk dust
      g.fillStyle = "rgba(240,236,224,.92)"; g.textAlign = "center"; g.textBaseline = "middle";
      fitPx(g, "SIDE A", FONT.display, 900, 200, 50); g.fillText("SIDE A", 128, 92);
      g.font = `700 22px ${FONT.ui}`; g.fillText("RECORDS", 128, 140);
      g.strokeStyle = "rgba(240,236,224,.7)"; g.lineWidth = 3; g.beginPath(); g.moveTo(60, 170); g.lineTo(196, 170); g.stroke();
      g.font = `600 19px ${FONT.ui}`; g.fillStyle = "rgba(232,200,120,.9)"; g.fillText("VINYLES · PROJETS", 128, 205); g.fillText("VINYL · PROJECTS", 128, 233);
      g.strokeStyle = "rgba(240,236,224,.75)"; g.lineWidth = 3; g.beginPath(); g.arc(128, 290, 34, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(128, 290, 9, 0, Math.PI * 2); g.stroke();
      return c;
    })(), { srgb: true, repeat: false, anisotropy: 4 });
    const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: .9 });
    const wood = ctx.baked.plainMaterial("wood");
    ctx.owned.push(faceMat, tex);
    for (const s of [-1, 1]) {
      const side = new THREE.Group();
      side.rotation.y = s > 0 ? 0 : Math.PI;
      const leg = new THREE.Mesh(woodBox(.6, .92, .03, { bevel: .008, tile: .6 }), wood);
      leg.position.set(0, .45, .09); leg.rotation.x = -.2; side.add(leg);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(.5, .72), faceMat);
      face.position.set(0, .46, .09 + .0165 / Math.cos(.2)); face.rotation.x = -.2;
      side.add(face);
      board.add(side);
    }
    exterior.add(board);
    const parked = makeCar(ctx, 0x2e3b4a);
    parked.position.set(-2.6, -.13, zF + 13.0); parked.rotation.y = Math.PI;
    exterior.add(parked);
    car = makeCar(ctx, 0xb9b4a8);
  }
  // sky: the baked shop's physical sky (Cycles equirect, u growing to the right of a viewer facing -z; the sphere's u grows to the
  // left, a quarter turn round: flip and shift), else the painted cel sky
  let skyMap = ctx.baked?.skyMap || null;
  if (skyMap) { skyMap.wrapS = THREE.RepeatWrapping; skyMap.repeat.x = -1; skyMap.offset.x = .25; skyMap.needsUpdate = true; }
  const sky = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), new THREE.MeshBasicMaterial({ map: skyMap || skyTexture(), side: THREE.BackSide, fog: false, depthWrite: false, color: skyMap ? new THREE.Color(1, 1, 1) : new THREE.Color(1.28, 1.28, 1.28) }));
  sky.renderOrder = -10;
  sky.position.set(0, 0, 0);
  scene.add(sky);
  exterior.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  scene.add(exterior);

  // ---------------------------------------------------------------- street life: passers-by and the odd car, seen through the windows
  {
    const rr = rng(2024);
    const real = !!ctx.baked;   // baked shop: everyday clothes (navy, camel, olive, charcoal, burgundy coats; denim and dark trousers)
    const skins = real ? [0xd9a582, 0xa8714f, 0x6e4630, 0xe8c0a0] : [0xf0b899, 0xc48a68, 0x8a5a3c, 0xf5d2b2];
    const coats = real ? [0x2b3446, 0x7a5c3e, 0x4e5338, 0x3a3a3c, 0x5e2626, 0x6d6658, 0x2f4a5a] : [0x19d5e8, 0xff5b4a, 0x8b73ff, 0xffc83d, 0x3ee6a8, 0xfff6e3, 0xff8fb0];
    const trousers = real ? [0x2a3346, 0x23252b, 0x4b5a72, 0x5a5146] : [0x2d3a78, 0xf0e4c9, 0x4a68ad, 0x3a4062];
    const std = (color, roughness = .6) => { const mat = new THREE.MeshStandardMaterial({ color, roughness }); ctx.owned.push(mat); return mat; };
    const limb = new THREE.CapsuleGeometry(.062, .56, 4, 10);
    const arm = new THREE.CapsuleGeometry(.045, .46, 4, 10);
    const torsoGeo = new THREE.CapsuleGeometry(.165, .42, 6, 14);
    torsoGeo.scale(1, 1, .78);
    const headGeo = new THREE.SphereGeometry(.105, 20, 16);
    headGeo.scale(.9, 1.08, .95);
    const hairGeo = new THREE.SphereGeometry(.116, 20, 14, 0, Math.PI * 2, 0, Math.PI * .56);
    const quiffGeo = new THREE.SphereGeometry(.07, 14, 10);
    const shoeGeo = new THREE.CapsuleGeometry(.05, .12, 4, 8);
    const handGeo = new THREE.SphereGeometry(.045, 10, 8);
    const hoodGeo = new THREE.TorusGeometry(.12, .045, 8, 18);
    const packGeo = new THREE.BoxGeometry(.24, .3, .12, 2, 2, 2);
    const walkers = [];
    // baked shop: tapered limbs, a coat with shoulders and a hem, a neck, smaller hands and shoes (the v2 capsule figures read as toys
    // next to the realistic storefront)
    const R = real ? (() => {
      const lathe = (pts, seg = 14) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
      const coatGeo = lathe([[.0, .78], [.17, .8], [.18, 1.0], [.165, 1.2], [.2, 1.42], [.16, 1.5], [.06, 1.53], [0, 1.53]]);
      coatGeo.scale(1, 1, .72);
      const thigh = new THREE.CylinderGeometry(.068, .05, .86, 10); thigh.translate(0, -.43, 0);
      const armG = new THREE.CylinderGeometry(.048, .036, .6, 10); armG.translate(0, -.3, 0);
      const neck = new THREE.CylinderGeometry(.045, .05, .1, 10);
      const head = new THREE.SphereGeometry(.098, 20, 16); head.scale(.86, 1.08, .94);
      const hair = new THREE.SphereGeometry(.104, 18, 12, 0, Math.PI * 2, 0, Math.PI * .5); hair.scale(.9, 1.05, 1);
      const shoe = new THREE.BoxGeometry(.09, .07, .24); shoe.translate(0, 0, .04);
      const hand = new THREE.SphereGeometry(.036, 10, 8); hand.scale(.8, 1.2, .9);
      const bag = new THREE.BoxGeometry(.07, .3, .26);
      return { coatGeo, thigh, armG, neck, head, hair, shoe, hand, bag };
    })() : null;
    for (let i = 0; i < (real ? 3 : 4); i++) {
      const g = new THREE.Group();
      if (R) {
        const cloth = (hex) => { const mat = new THREE.MeshStandardMaterial({ color: hex, roughness: .85 }); ctx.owned.push(mat); return mat; };
        const coat = cloth(coats[Math.floor(rr() * coats.length)]), pants = cloth(trousers[Math.floor(rr() * trousers.length)]);
        const skin = std(skins[Math.floor(rr() * skins.length)], .55), hair = std([0x1d1a18, 0x3b2a1e, 0x6b5440, 0x8a8178][Math.floor(rr() * 4)], .5);
        const shoe = std([0x1b1a1a, 0x3b2a20, 0x2a2a30][Math.floor(rr() * 3)], .5);
        const height = .95 + rr() * .1;
        g.add(new THREE.Mesh(R.coatGeo, coat));
        const neck = new THREE.Mesh(R.neck, skin); neck.position.y = 1.56; g.add(neck);
        const head = new THREE.Mesh(R.head, skin); head.position.y = 1.68; g.add(head);
        const cap = new THREE.Mesh(R.hair, hair); cap.position.set(0, 1.7, -.012); cap.rotation.x = -.2; g.add(cap);
        const pivots = [-1, 1].map((side) => {
          const leg = new THREE.Group(); leg.position.set(side * .085, .9, 0);
          leg.add(new THREE.Mesh(R.thigh, pants));
          const foot = new THREE.Mesh(R.shoe, shoe); foot.position.set(0, -.86, 0); leg.add(foot);
          const swing = new THREE.Group(); swing.position.set(side * .205, 1.44, 0);
          swing.add(new THREE.Mesh(R.armG, coat));
          const handM = new THREE.Mesh(R.hand, skin); handM.position.y = -.63; swing.add(handM);
          g.add(leg, swing);
          return { leg, swing, side };
        });
        if (i % 2 === 1) { const bag = new THREE.Mesh(R.bag, std([0x3b2a1e, 0x1d1d1f][i % 2], .6)); bag.position.set(.25, .98, 0); g.add(bag); }
        g.scale.setScalar(height);
        g.visible = false;
        exterior.add(g);
        walkers.push({ g, pivots, x: 0, dir: 1, speed: 1.1, wait: i === 0 ? .4 : 4 + i * 6 + rr() * 10, phase: rr() * 6, z: zF + 1.5 + i * .38 + rr() * .1, first: true });
        continue;
      }
      const coat = std(coats[Math.floor(rr() * coats.length)]), pants = std(trousers[Math.floor(rr() * trousers.length)]), skin = std(skins[Math.floor(rr() * skins.length)], .5), hair = std((real ? [0x1d1a18, 0x3b2a1e, 0x6b5440, 0x8a8178] : [0x1d1a18, 0x4a3425, 0xf0b23a, 0x6b4dff])[Math.floor(rr() * 4)], .4);
      const shoe = std((real ? [0x1b1a1a, 0x3b2a20, 0xd9d4c8, 0x2a2a30] : [0xfff6e3, 0xff5b4a, 0x19d5e8, 0xffc83d])[Math.floor(rr() * 4)], .45);
      const height = .93 + rr() * .12;
      const torso = new THREE.Mesh(torsoGeo, coat); torso.position.y = 1.2;
      const head = new THREE.Mesh(headGeo, skin); head.position.y = 1.76;
      const cap = new THREE.Mesh(hairGeo, hair); cap.position.set(0, 1.775, -.01); cap.rotation.x = -.15;
      const quiff = new THREE.Mesh(quiffGeo, hair); quiff.position.set(0, 1.86, .06); quiff.scale.set(1.2, .7, 1.1);
      const hood = new THREE.Mesh(hoodGeo, coat); hood.position.set(0, 1.56, 0); hood.rotation.x = Math.PI / 2;
      const pivots = [-1, 1].map((side) => {
        const leg = new THREE.Group(); leg.position.set(side * .09, .9, 0);
        const m1 = new THREE.Mesh(limb, pants); m1.position.y = -.4; leg.add(m1);
        const foot = new THREE.Mesh(shoeGeo, shoe); foot.position.set(0, -.88, .05); foot.rotation.x = Math.PI / 2; leg.add(foot);
        const swing = new THREE.Group(); swing.position.set(side * .22, 1.42, 0);
        const m2 = new THREE.Mesh(arm, coat); m2.position.y = -.28; swing.add(m2);
        const hand = new THREE.Mesh(handGeo, skin); hand.position.y = -.58; swing.add(hand);
        g.add(leg, swing);
        return { leg, swing, side };
      });
      g.add(torso, head, cap, quiff, hood);
      if (i % 2 === 0) { const pack = new THREE.Mesh(packGeo, std(coats[(i + 3) % coats.length], .7)); pack.position.set(0, 1.25, -.16); g.add(pack); }
      g.scale.setScalar(height);
      g.visible = false;
      exterior.add(g);
      walkers.push({ g, pivots, x: 0, dir: 1, speed: 1.1, wait: i === 0 ? .4 : 4 + i * 6 + rr() * 10, phase: rr() * 6, z: zF + 1.5 + rr() * 1.4, first: true });
    }
    // a second car that drives past now and then (sun-yellow cab)
    let traffic = car;
    if (!ctx.baked) {
      traffic = car.clone(true);
      const trafficMat = toon(0xffc83d);
      traffic.traverse((o) => { if (o.isMesh && o.material === carMat) o.material = trafficMat; });
    }
    traffic.visible = false; traffic.position.set(0, ctx.baked ? -.13 : 0, ctx.baked ? zF + 6.4 : zF + 9.2); traffic.rotation.y = 0;
    exterior.add(traffic);
    const car2 = { g: traffic, x: 0, dir: 1, speed: 7, wait: 12 + rr() * 20 };
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Baked shop: the procedural figures are replaced by the baked walker characters as soon as they load (character-walkers.js: one
    // skinned draw each, original generic faces, everyday 80s / 90s clothes, a procedural walk cycle on the 18-bone rig). They only exist
    // in the frame while they walk by (hidden otherwise) and never stop in front of the storefront.
    let envRef = null;   // an exterior standard material: world.js gives those the daylight environment after buildRoom (copied lazily)
    if (real) {
      loadWalkers().then((list) => {
        list.slice(0, walkers.length).forEach((c, i) => {
          const w = walkers[i];
          for (const child of [...w.g.children]) w.g.remove(child);
          w.pivots = [];
          w.g.scale.setScalar(c.scale);
          w.g.add(c.root);
          w.walker = c;
        });
      });
      exterior.traverse((o) => { if (!envRef && o.isMesh && o.material?.isMeshStandardMaterial) envRef = o.material; });
    }
    out.street = { walkers };
    out.updaters.push((dt, elapsed = 0) => {
      if (reduced) return;
      for (const w of walkers) {
        // the first one enters from just outside the intro frame (it used to pop up in front of the window), the others from further away
        if (w.wait > 0) { w.wait -= dt; if (w.wait <= 0) { w.dir = rr() < .5 ? -1 : 1; w.speed = .9 + rr() * .5; w.x = -w.dir * (w.first ? 7.5 : 11); w.first = false; w.g.visible = true; w.g.rotation.y = w.dir > 0 ? Math.PI / 2 : -Math.PI / 2; } continue; }
        w.x += w.dir * w.speed * dt;
        if (w.walker) {
          const c = w.walker;
          if (envRef && c.material.envMap !== envRef.envMap) { c.material.envMap = envRef.envMap; c.material.needsUpdate = true; }
          c.pose(w.phase + (w.x * w.dir) * (Math.PI * 2) / c.cycle);
          c.setHeading(w.g.rotation.y);
          w.g.position.set(w.x, 0, w.z);
        } else {
          const ph = (w.x * 3.2) + w.phase;
          for (const { leg, swing, side } of w.pivots) { leg.rotation.x = Math.sin(ph + (side > 0 ? 0 : Math.PI)) * .55; swing.rotation.x = Math.sin(ph + (side > 0 ? Math.PI : 0)) * .4; }
          w.g.position.set(w.x, Math.abs(Math.sin(ph)) * .025, w.z);
        }
        if (Math.abs(w.x) > 12) { w.g.visible = false; w.wait = 14 + rr() * 40; }
      }
      if (car2.wait > 0) { car2.wait -= dt; if (car2.wait <= 0) { car2.dir = rr() < .5 ? -1 : 1; car2.x = -car2.dir * 24; car2.g.visible = true; car2.g.rotation.y = car2.dir > 0 ? 0 : Math.PI; if (ctx.baked) car2.g.position.z = car2.dir > 0 ? zF + 10.6 : zF + 6.6; } }
      else {
        car2.x += car2.dir * car2.speed * dt;
        car2.g.position.x = car2.x;
        if (Math.abs(car2.x) > 25) { car2.g.visible = false; car2.wait = 30 + rr() * 50; }
      }
      void elapsed;
    });
  }

  // ---------------------------------------------------------------- door/sign animation hook
  let progress = 0, target = 0, signFlip = 0, signTarget = 0;
  out.openDoors = () => { target = 1; signTarget = 1; };
  out.closeDoors = () => { target = 0; signTarget = 0; };
  out.snapDoors = (open) => { progress = target = open ? 1 : 0; signFlip = signTarget = open ? 1 : 0; apply(); };
  out.doorProgress = () => progress;
  const apply = () => {
    const ease = progress * progress * (3 - 2 * progress);
    for (const leaf of doorLeaves) leaf.pivot.rotation.y = leaf.dir * ease * 1.45;
    signPivot.rotation.y = signFlip * Math.PI;
  };
  out.updaters.push((dt) => {
    const k = 1 - Math.exp(-2.6 * dt);
    progress += (target - progress) * k;
    signFlip += (signTarget - signFlip) * (1 - Math.exp(-5 * dt));
    apply();
  });
  out.signPivot = signPivot;
  out.glassGroup = glassGroup;
  out.sky = sky;
  out.exterior = exterior;
  void inkLacquer;
  return out;
}
