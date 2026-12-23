// Room shell after the owner's plans ("les plans du disquaire", docs/ART_DIRECTION.md §8), in the v2 daylight game-hub language:
// sponge-painted sky-blue walls (one painted mural per wall, with the shade of the ledges and crates baked in), light grey patterned
// cement tiles, a coffered ceiling (deep-blue recesses between sky-blue beams, long fluorescent tubes), a blue gridded steel window in the
// back wall, a modern shop-front (ink frames, coral doors, striped awnings, neon trim) and a stylised daylight street (flat-colour towers,
// cel clouds, a coral hatchback). Coordinates come from src/scene/layout.js.
// the builders used only without the baked shop (floor AO, murals, coffers, back window, procedural exterior) live in
// room-procedural.js, which world.js imports only then (ctx.proceduralRoom); the sky dome's painted shader is sky.js.
import * as THREE from "three";
import { ROOM, FRONT } from "./layout.js";
import { createCanvas, textureFrom, rng, applyBoxUV, woodBox, StaticBatcher } from "./util.js";
import { FONT } from "./artwork.js";
import { makeNeonMaterial } from "./materials.js";
import { loadWalkers } from "./character-walkers.js";
import { createSkyMaterial } from "./sky.js";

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
  // the procedural shop's own room (`?procedural=1` or no baked shop): room-procedural.js, imported by world.js only in that case
  const procEnv = (extra) => ({ ctx, scene, B, m, quality, out, H, zF, frame, inkLacquer, neonCyan, neonCoral, ...extra });
  if (!ctx.baked) ctx.proceduralRoom.buildProceduralInterior(procEnv());   // floor, painted walls, baseboards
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
  // a brass saddle on the threshold: it covers the hairline seam between the shop floor (ends at the wall's inner face) and the GLB's
  // doorstep, a dark line along the door seen from inside (phase 22)
  B.box(FRONT.door.x1 - FRONT.door.x0 - .02, .01, .12, brass, [(FRONT.door.x0 + FRONT.door.x1) / 2, .002, zF + .01], [0, 0, 0], { bevel: .002, cast: false });   // (3 mm sunk: no slit under its bevel)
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

  if (!ctx.baked) ctx.proceduralRoom.buildProceduralCeiling(procEnv());   // coffered ceiling, back window
  // ---------------------------------------------------------------- exterior
  const exterior = new THREE.Group();
  let car = null, carMat = null, toon = null;
  if (!ctx.baked) {
    ({ car, carMat, toon } = ctx.proceduralRoom.buildProceduralExterior(procEnv({ exterior })));   // facade, awnings, street, cars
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
  // on the tiers with `proceduralSky` (medium / high) the baked shop's dome draws the same painted sky per pixel (sky.js: crisp
  // at any resolution; the 2048 px panorama read blocky from the street); the panorama stays for the low tier and the back window's yard.
  let skyMap = ctx.baked?.skyMap || null;
  // (its image may still be on its way: shop.js fills it and marks it for upload then)
  if (skyMap) { skyMap.wrapS = THREE.RepeatWrapping; skyMap.repeat.x = -1; skyMap.offset.x = .25; if (skyMap.image) skyMap.needsUpdate = true; }
  const skyTextured = new THREE.MeshBasicMaterial({ map: skyMap || skyTexture(), side: THREE.BackSide, fog: false, depthWrite: false, color: skyMap ? new THREE.Color(1, 1, 1) : new THREE.Color(1.28, 1.28, 1.28) });
  let skyPainted = null;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), skyTextured);
  // drawn LAST among the opaque meshes, at the far end of the depth range: wherever a building, the storefront or a wall is in
  // front, early depth rejection skips the sky's pixels (drawn first, the dome was shaded across the whole screen)
  sky.renderOrder = 50;
  sky.position.set(0, 0, 0);
  scene.add(sky);
  out.setSkyQuality = (q) => {
    const painted = !!(skyMap && q?.proceduralSky);
    if (painted && !skyPainted) {
      const sunDir = ctx.baked?.sunDir ? new THREE.Vector3(...ctx.baked.sunDir) : undefined;
      skyPainted = createSkyMaterial({ sunDir, reducedMotion: !!ctx.reducedMotion });
      ctx.owned.push(skyPainted);
    }
    const next = painted ? skyPainted : skyTextured;
    if (sky.material !== next) { next.color.copy(sky.material.color); sky.material = next; }
  };
  out.setSkyQuality(ctx.quality);
  out.updaters.push((dt, elapsed = 0) => { if (sky.material === skyPainted) skyPainted.userData.update(elapsed); });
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
  // (people.js) the door alone, not the sign: pushed open by whoever comes through (a walk-in, the visitor walking up to it),
  // swinging shut behind them
  globalThis.addEventListener?.("sidea:door", (e) => { target = e?.detail?.open ? 1 : 0; });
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
