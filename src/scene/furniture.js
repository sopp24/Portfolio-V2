// Furniture & displays: wall posters and the two interactive framed prints, the "SIDE A" checkout counter with the staff-picks wall
// behind it, the CD rack on the right wall, the window display. The crates, racks, LP ledges and the central island of the owner's plans
// are built in shopfit.js; every coordinate comes from src/scene/layout.js.
import * as THREE from "three";
import { ROOM, COUNTER, FRONT, SHOPKEEPER_POS, CAMERA, UNIT_TOP, CD_RACK } from "./layout.js";
import { rng, woodBox, createCanvas, textureFrom } from "./util.js";
import { SLEEVE } from "./records.js";
import { atlasPlane } from "./assets.js";
import { addContactShadow, localizedTexture } from "./kit.js";
import { FONT } from "./artwork.js";
import { PAL, NEON, fitPx, pickMat, neonShared } from "./room.js";

const neonOf = neonShared;

// ---------------------------------------------------------------------------------------------
// Posters (back wall, left wall street end, over the CD rack) and two interactive framed prints over the left LP ledges
// ---------------------------------------------------------------------------------------------
export function buildWallDisplays(ctx, assets) {
  const B = ctx.batcher, m = ctx.materials;
  const rand = rng(41);
  // posters: every poster of a wall sits one STEP in front of the previous one (plane AND paper backing), so overlapping posters stack
  // in a fixed order instead of z-fighting (coplanar overlaps flickered with the camera sway and differed per tier).
  const poster = assets.poster;
  const STEP = .0045, depthOf = new Map();
  const placePoster = (cellDef, x, y, z, rotY, scale = 1, wall = "back") => {
    const w = .5 * scale, h = w * (poster.cellHeight / poster.cellWidth);
    const layer = depthOf.get(wall) || 0;
    depthOf.set(wall, layer + 1);
    const nx = Math.sin(rotY), nz = Math.cos(rotY);                 // wall normal, pointing into the room
    const lift = layer * STEP;
    const geom = atlasPlane(w, h, cellDef);
    ctx.batchPoster(geom, [x + nx * lift, y, z + nz * lift], [0, rotY, (rand() - .5) * .03]);
    // paper backing, slightly larger, just behind this layer's plane and in front of the previous layer's
    const back = [x + nx * (lift - .0016), y, z + nz * (lift - .0016)];
    B.add(new THREE.BoxGeometry(w + .02, h + .02, .002), m.paper, back, [0, rotY, 0], { cast: false });
    return { w, h };
  };
  const pcells = poster.cells;
  const zb = ROOM.zBack + .02;
  // back wall: a collage left of the blue window (above the listening corner; a vinyl clock and the neon vinyl ring sit above it) and a row
  // above the staff-picks unit, right of the shelf speaker (the boss bay below stays clean)
  const layout = [
    [0, -3.25, 1.75, 1.0], [4, -2.6, 1.68, .95], [6, -2.05, 1.62, .9],
    [7, 2.22, 2.78, .9], [1, 2.86, 2.82, .9], [2, 3.42, 2.79, .78]
  ];
  const interactive = [];
  // (baked shop: the static posters are part of the GLB, painted with this same atlas; only the two interactive prints stay here)
  if (!ctx.baked) layout.forEach(([ci, x, y, s]) => {
    placePoster(pcells[ci], x, y, zb, 0, s, "back");
  });
  // left wall (street end, above the floor lamp)
  if (!ctx.baked) [[0, 2.0, 2.75, 1.1], [5, 2.06, 3.5, 1.05], [2, 1.98, 4.25, 1.0], [6, 2.72, 3.12, .85], [3, 2.7, 3.88, .85], [7, 2.72, 4.58, .78]]
    .forEach(([ci, y, z, s]) => placePoster(pcells[ci], ROOM.x0 + .03, y, z, Math.PI / 2, s, "left"));
  // right wall: one over the CD rack (the wall above the LP ledges carries gold records and a clock, see shopfit.js)
  if (!ctx.baked) [[1, 2.8, (CD_RACK.z0 + CD_RACK.z1) / 2, .75]].forEach(([ci, y, z, s]) => placePoster(pcells[ci], ROOM.x1 - .03, y, z, -Math.PI / 2, s, "right"));
  // two interactive framed prints on the left wall above the LP ledges: slim ink frames on a paper mat
  const printDefs = [pcells[3], pcells[6]];
  const frameMat = pickMat(m, "lacquerInk", "paintedInk");
  printDefs.forEach((cellDef, i) => {
    const w = .52, h = w * (poster.cellHeight / poster.cellWidth);
    const group = new THREE.Group();
    const z = i === 0 ? -1.9 : -.35;
    group.position.set(ROOM.x0 + .06, 2.64, z);
    group.rotation.y = Math.PI / 2;
    const art = new THREE.Mesh(atlasPlane(w, h, cellDef), new THREE.MeshStandardMaterial({ map: poster.texture, roughness: .55, envMapIntensity: .6 }));
    art.position.z = .018;
    const frame = new THREE.Group();
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(w + .1, h + .1), m.paper);
    mat.position.z = .0155; frame.add(mat);
    const fw = .035;
    for (const [bw, bh, bx, by] of [[w + .1 + fw * 2, fw, 0, (h + .1) / 2 + fw / 2], [w + .1 + fw * 2, fw, 0, -(h + .1) / 2 - fw / 2], [fw, h + .1, -(w + .1) / 2 - fw / 2, 0], [fw, h + .1, (w + .1) / 2 + fw / 2, 0]]) {
      const bar = new THREE.Mesh(woodBox(bw, bh, .035, { bevel: .006, tile: .5 }), frameMat);
      bar.position.set(bx, by, .017); bar.castShadow = true; frame.add(bar);
    }
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m.glass);
    glass.position.z = .03; glass.renderOrder = 3;
    group.add(art, frame, glass);
    group.userData.pick = { kind: "poster", id: cellDef.id, title: cellDef.def?.title || cellDef.id, project: cellDef.def?.project || null };
    group.userData.basePosition = group.position.clone();
    ctx.scene.add(group);
    ctx.pickRoots.push(group);
    interactive.push(group);
  });
  return { interactive };
}

// ---------------------------------------------------------------------------------------------
// Counter (checkout), staff-picks wall behind it, right-wall shelving
// ---------------------------------------------------------------------------------------------
function drawCounterLogo(lang) {
  const W = 1024, H = 420;
  const c = createCanvas(W, H), g = c.getContext("2d");
  g.fillStyle = PAL.ink; g.fillRect(0, 0, W, H);
  [[PAL.coral, 0], [PAL.sun, .34], [PAL.cyan, .67]].forEach(([col, f]) => { g.fillStyle = col; g.fillRect(W * f, 0, W * .34, 16); g.fillRect(W * (1 - f - .34), H - 16, W * .34, 16); });
  g.fillStyle = "rgba(255,246,227,.06)";
  for (let x = 20; x < W; x += 34) for (let y = 34; y < H - 30; y += 34) { g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill(); }
  // vinyl glyph
  const vx = 200, vy = H / 2, vr = 138;
  g.fillStyle = "#0b0d1d"; g.beginPath(); g.arc(vx, vy, vr, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(255,246,227,.14)"; g.lineWidth = 2;
  for (let r = vr * .42; r < vr * .96; r += vr * .08) { g.beginPath(); g.arc(vx, vy, r, 0, Math.PI * 2); g.stroke(); }
  g.strokeStyle = PAL.paper; g.lineWidth = 5; g.beginPath(); g.arc(vx, vy, vr, 0, Math.PI * 2); g.stroke();
  g.fillStyle = PAL.coral; g.beginPath(); g.arc(vx, vy, vr * .34, 0, Math.PI * 2); g.fill();
  g.fillStyle = PAL.paper; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `900 ${Math.round(vr * .36)}px ${FONT.display}`; g.fillText("A", vx, vy + 3);
  // wordmark
  g.textAlign = "left"; g.textBaseline = "alphabetic";
  const px = fitPx(g, "SIDE A", FONT.display, 900, 560, 180);
  g.fillStyle = PAL.coral; g.fillText("SIDE A", 396 + px * .04, 222 + px * .04);
  g.fillStyle = PAL.paper; g.fillText("SIDE A", 396, 222);
  g.font = `700 30px ${FONT.mono}`; g.fillStyle = PAL.cyan; g.fillText("PROJECTS STORE", 400, 282);
  g.fillStyle = PAL.sun; g.fillText(lang === "fr" ? "33 1/3 TOURS · OUVERT 7/7" : "33 1/3 RPM · OPEN 7/7", 400, 330);
  return c;
}

export function buildCounter(ctx) {
  if (ctx.baked) return { counterTop: COUNTER.height };   // the baked shop has the counter, the register and the staff-picks wall
  const B = ctx.batcher, m = ctx.materials;
  const { x, z, width, depth, height } = COUNTER;
  const ink = pickMat(m, "paintedInk", "paintedGreen");
  const coral = pickMat(m, "lacquerCoral", "paintedCoral");
  const cream = pickMat(m, "lacquerPaper", "paintedCream");
  // ink body with coral slat wings and the "SIDE A" logo plate on the front
  B.box(width, height - .06, depth, ink, [x, (height - .06) / 2, z], [0, 0, 0], { bevel: .012, tile: 1.2 });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      B.box(.1, height * .72, .014, coral, [x + side * (width / 2 - .1 - i * .13), height * .46, z + depth / 2 + .006], [0, 0, 0], { bevel: .005, tile: .6 });
    }
  }
  const logoMat = new THREE.MeshStandardMaterial({ map: localizedTexture(ctx, drawCounterLogo), roughness: .5, emissive: 0xffffff, emissiveIntensity: .08 });
  logoMat.emissiveMap = logoMat.map;
  ctx.owned.push(logoMat);
  const logo = new THREE.Mesh(new THREE.PlaneGeometry(1.2, .492), logoMat);
  logo.position.set(x, height * .46, z + depth / 2 + .0135);
  ctx.scene.add(logo);
  // coral neon frame around the logo plate (a lit "arcade bezel": stays vivid in daylight)
  {
    const tube = neonOf(ctx, NEON.coral, 3), lw = 1.2, lh = .492, t = .012, ly = height * .46, lz = z + depth / 2 + .0135;
    for (const [w, h, dx, dy] of [[lw + t * 2, t, 0, lh / 2 + t / 2], [lw + t * 2, t, 0, -lh / 2 - t / 2], [t, lh, -lw / 2 - t / 2, 0], [t, lh, lw / 2 + t / 2, 0]]) {
      B.add(new THREE.BoxGeometry(w, h, t), tube, [x + dx, ly + dy, lz], [0, 0, 0], { cast: false, receive: false });
    }
  }
  // cream lacquer top with a crisp ink lip, kick plate
  B.box(width + .06, .05, depth + .06, cream, [x, height - .025, z], [0, 0, 0], { bevel: .014, tile: 1.4 });
  B.box(width + .02, .012, depth + .1, ink, [x, height - .058, z + .01], [0, 0, 0], { bevel: .004 });
  B.box(width, .08, depth + .02, m.blackMetal, [x, .04, z], [0, 0, 0], { bevel: .01 });
  addContactShadow(ctx, { x, z: z + .15, width: width + .6, depth: depth + .9, opacity: .5 });
  // card / tray riser on the left end of the counter
  B.box(.7, .05, .44, pickMat(m, "lacquerInk", "paintedInk"), [x - width / 2 + .45, height + .025, z + depth / 2 - .26], [0, 0, 0], { bevel: .006 });

  // STAFF-PICKS WALL behind the counter: ink cube shelves with facing sleeves, plants and toys on the left, and an OPEN "hero bay" behind the
  // boss: no shelf boards, no uprights, a flat cream backdrop with a sun halo + cyan neon ring centred on where his head lands on screen.
  // (Dark curls against a dark frame lost his silhouette; the chat zoom frames his face, so the backdrop must be light and quiet.)
  const ux1 = ROOM.x1 - .02, ux0 = x - width / 2 - .05;
  const uw = ux1 - ux0, ucx = (ux0 + ux1) / 2, uz = ROOM.zBack + .26, ud = .44, uh = UNIT_TOP;
  const shelfY = [.12, .6, 1.08, 1.56];
  const colsN = 4, pitch = uw / colsN;            // (the sleeve rows and the base doors keep the 4-column rhythm)
  const bayX0 = 2.36;                            // the bay spans everything right of here, from the counter top up to the unit's cap
  const leftCols = 2, leftPitch = (bayX0 - ux0) / leftCols;
  const bayInnerX0 = bayX0 + .0175, bayInnerX1 = ux1 - .0175, bayY0 = shelfY[2] + .0175, bayY1 = uh - .06;
  const backZ = uz - ud / 2 + .02;               // centre of the cream back board
  B.box(uw, .06, ud, ink, [ucx, uh - .03, uz], [0, 0, 0], { bevel: .008 });
  B.box(uw, .02, .02, ink, [ucx, uh - .07, uz + ud / 2 - .01], [0, 0, 0], { bevel: .004 });
  // cyan light line under the cap: only over the cubby side, never behind the boss's head (it used to pass straight through his hair)
  B.add(new THREE.BoxGeometry(bayX0 - ux0 - .12, .014, .014), neonOf(ctx, NEON.cyan, 3), [(ux0 + bayX0) / 2, uh - .1, uz + ud / 2 - .006], [0, 0, 0], { cast: false, receive: false });
  B.box(uw - .1, uh - .08, .03, pickMat(m, "paintedCream", "painted"), [ucx, (uh - .08) / 2 + .04, backZ], [0, 0, 0], { bevel: .004 });
  // uprights: left edge, one between the two cubby columns, the bay's left edge (full height) and the right edge; the bay has no other frame
  [ux0 + .0175, ux0 + leftPitch, bayX0, ux1 - .0175].forEach((ux) => B.box(.035, uh, ud, ink, [ux, uh / 2, uz], [0, 0, 0], { bevel: .006 }));
  shelfY.forEach((sy, i) => {
    if (i === 3) B.box(bayX0 - ux0, .035, ud, ink, [(ux0 + bayX0) / 2, sy, uz], [0, 0, 0], { bevel: .006 }); // no board behind the boss's neck
    else B.box(uw, .035, ud, ink, [ucx, sy, uz], [0, 0, 0], { bevel: .006 });
  });
  // base cabinet doors (coral / cream alternate) under the first shelf
  for (let i = 0; i < colsN; i++) B.box(pitch - .09, .42, .012, i % 2 ? cream : coral, [ux0 + (i + .5) * pitch, .36, uz + ud / 2 + .004], [0, 0, 0], { bevel: .004 });
  // the hero backdrop: a painted plane in front of the back board
  {
    const bw = bayInnerX1 - bayInnerX0, bh = bayY1 - bayY0;
    const planeZ = backZ + .018;
    // where the boss's head falls on the backdrop, seen from the fixed visitor camera (a ray from the eye through the head to the plane)
    const headY = 1.68, t = (planeZ - CAMERA.position.z) / (SHOPKEEPER_POS.z - CAMERA.position.z);
    const hx = CAMERA.position.x + (SHOPKEEPER_POS.x - CAMERA.position.x) * t, hy = CAMERA.position.y + (headY - CAMERA.position.y) * t;
    const R = .33;
    const px = 900, ph = Math.round(px * bh / bw);
    const c = createCanvas(px, ph), g = c.getContext("2d");
    const X = (wx) => (wx - bayInnerX0) / bw * px, Y = (wy) => (bayY1 - wy) / bh * ph, k = px / bw;
    g.fillStyle = PAL.paper; g.fillRect(0, 0, px, ph);
    // halftone dots rising from the counter, like the wall murals
    g.fillStyle = "rgba(34,22,86,.05)";
    for (let wy = bayY0 + .05, row = 0; wy < bayY0 + .5; wy += .1, row++) for (let wx = bayInnerX0 + .05 + (row % 2 ? .05 : 0); wx < bayInnerX1; wx += .1) { const r = .022 * (1 - (wy - bayY0) / .5); if (r > .004) { g.beginPath(); g.arc(X(wx), Y(wy), r * k, 0, Math.PI * 2); g.fill(); } }
    const disc = (r, col) => { g.fillStyle = col; g.beginPath(); g.arc(X(hx), Y(hy), r * k, 0, Math.PI * 2); g.fill(); };
    disc(R, PAL.sun); disc(R * .88, "#fbe6a6"); disc(R * .76, PAL.sun);
    // belt along the foot of the bay (the walls' coral / sun / cyan stripe)
    [[PAL.coral, 0], [PAL.sun, .026], [PAL.cyan, .052]].forEach(([col, dy]) => { g.fillStyle = col; g.fillRect(0, Y(bayY0 + dy + .026), px, .026 * k + 1); });
    const tex = textureFrom(c, { srgb: true, repeat: false, anisotropy: ctx.quality.anisotropy });
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: .9, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: .1 });
    ctx.owned.push(mat, tex);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), mat);
    plane.position.set((bayInnerX0 + bayInnerX1) / 2, (bayY0 + bayY1) / 2, planeZ);
    plane.receiveShadow = true;
    ctx.scene.add(plane);
    // a thin cyan tube ring around the halo: the "this is the person to talk to" cue (stays vivid in daylight, picked up by the bloom)
    B.add(new THREE.TorusGeometry(R + .04, .007, 8, 72), neonOf(ctx, NEON.cyan, 3), [hx, hy, planeZ + .012], [0, 0, 0], { cast: false, receive: false });
  }
  // facing sleeves: three levels x four cubbies (the sleeve art is the decor atlas); a few cubbies hold props instead. The bay stays empty.
  const rr = rng(52), cells = ctx.assets.decor.cells;
  const leafFlat = new THREE.MeshStandardMaterial({ color: 0x35d99d, roughness: .55, flatShading: true });
  ctx.owned.push(leafFlat);
  const propAt = { "3-0": "plant", "2-1": "stack", "1-2": "stack" };
  const potMats = [pickMat(m, "plasticCoral", "paintedCoral"), pickMat(m, "plasticSun", "paintedSun"), ink];
  const stackMats = [pickMat(m, "lacquerCoral", "paintedCoral"), pickMat(m, "lacquerCyan", "paintedCyan"), pickMat(m, "lacquerSun", "paintedSun"), pickMat(m, "lacquerViolet", "paintedViolet")];
  for (let lvl = 1; lvl < shelfY.length; lvl++) {
    for (let i = 0; i < leftCols; i++) {              // the hero bay (right of bayX0) stays empty
      const cxCub = ux0 + (i + .5) * leftPitch;
      const prop = propAt[`${lvl}-${i}`];
      const top = shelfY[lvl] + .0175;
      if (prop === "plant") {
        B.add(new THREE.CylinderGeometry(.06, .045, .1, 18), potMats[(lvl + i) % potMats.length], [cxCub, top + .05, uz + ud / 2 - .13]);
        for (let k = 0; k < 7; k++) {
          const a = k / 7 * Math.PI * 2, tall = .2 + (k % 3) * .06;
          B.add(new THREE.ConeGeometry(.03, tall, 5), leafFlat, [cxCub + Math.cos(a) * .035, top + .1 + tall / 2 - .02, uz + ud / 2 - .13 + Math.sin(a) * .035], [Math.sin(a) * .35, 0, -Math.cos(a) * .35], { cast: false });
        }
        continue;
      }
      if (prop === "stack") {
        for (let k = 0; k < 4; k++) B.box(.31 - k * .006, .014, .31, stackMats[(lvl + i + k) % stackMats.length], [cxCub + (k % 2 ? .006 : -.006), top + .007 + k * .0155, uz + ud / 2 - .2], [0, (k - 1.5) * .05, 0], { bevel: .003, cast: false });
        continue;
      }
      const n = rr() < .5 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const ref = cells[Math.floor(rr() * cells.length)];
        const sz = SLEEVE.size * (.92 + rr() * .08);
        const px = cxCub + (n === 2 ? (k - .5) * .21 : (rr() - .5) * .12);
        ctx.batchDecor(atlasPlane(sz, sz, ref), [px, top + sz / 2 * Math.cos(.12), uz + ud / 2 - .09 - k * .004], [-.12, (rr() - .5) * .08, (rr() - .5) * .04], { cast: false });
        B.add(new THREE.BoxGeometry(sz + .008, .004, .03), ink, [px, top + .004, uz + ud / 2 - .085], [0, 0, 0], { cast: false });
      }
    }
  }
  addContactShadow(ctx, { x: ucx, z: uz + .3, width: uw + .3, depth: .8, opacity: .35 });
  return { counterTop: height };
}

// Right wall CD / cassette rack between the LP ledges and the counter: ink back, cream shelves, day-palette spines, cyan glow on two levels
export function buildShelving(ctx) {
  if (ctx.baked) return { zMin: CD_RACK.z0, zMax: CD_RACK.z1 };   // the baked CD cube shelf
  const B = ctx.batcher, m = ctx.materials;
  const rand = rng(61);
  const ink = pickMat(m, "paintedInk", "paintedGreen");
  const cream = pickMat(m, "lacquerPaper", "paintedCream");
  const neonCyan = neonOf(ctx, NEON.cyan, 3);
  const unitDepth = CD_RACK.depth;
  const x = ROOM.x1 - unitDepth / 2;
  const zMin = CD_RACK.z0, zMax = CD_RACK.z1;
  // back panel (ink so every spine pops), cream shelves, violet lacquer uprights + cap (a navy frame on a navy back read as one dead mass),
  // a cyan rim line down each upright's front edge and a sun kick stripe
  const violet = pickMat(m, "lacquerViolet", "paintedViolet"), cyanL = pickMat(m, "lacquerCyan", "paintedCyan"), sunL = pickMat(m, "lacquerSun", "paintedSun");
  B.box(.04, 2.35, zMax - zMin, ink, [ROOM.x1 - .03, 1.2, (zMin + zMax) / 2], [0, 0, 0], { bevel: .004 });
  for (let i = 0; i <= 6; i++) B.box(unitDepth, .025, zMax - zMin, cream, [x, .35 + i * .34, (zMin + zMax) / 2], [0, 0, 0], { bevel: .004, grain: "z" });
  for (const z of [zMin, (zMin + zMax) / 2, zMax]) {
    B.box(unitDepth, 2.4, .035, violet, [x, 1.2, z], [0, 0, 0], { bevel: .004 });
    B.box(.012, 2.4, .012, cyanL, [x - unitDepth / 2 - .001, 1.2, z], [0, 0, 0], { bevel: .002, cast: false });
  }
  B.box(unitDepth, .035, zMax - zMin + .035, violet, [x, 2.42, (zMin + zMax) / 2], [0, 0, 0], { bevel: .004 });
  B.box(.012, .035, zMax - zMin + .035, cyanL, [x - unitDepth / 2 - .001, 2.42, (zMin + zMax) / 2], [0, 0, 0], { bevel: .002, cast: false });
  B.box(unitDepth - .02, .05, zMax - zMin, sunL, [x - .01, .06, (zMin + zMax) / 2], [0, 0, 0], { bevel: .004 });
  for (const i of [3, 6]) B.add(new THREE.BoxGeometry(.012, .012, zMax - zMin - .1), neonCyan, [x - unitDepth / 2 + .02, .35 + i * .34 - .02, (zMin + zMax) / 2], [0, 0, 0], { cast: false, receive: false });
  const palette = [PAL.coral, PAL.sun, PAL.cyan, PAL.violet, PAL.mint, PAL.paper, PAL.sky, "#ff9f2e", PAL.teal, "#e8dcc0", "#ff7aa8", PAL.ink];
  // CD spines (jewel cases) on the upper shelves, cassettes on the lower. Cases are thin along z (the shelf
  // direction) and deep along x, standing spine-out towards the room (-x). Heights, depths and the odd
  // leaning case vary, and most spines carry a pale label strip.
  const cdGeo = new THREE.BoxGeometry(.142, .125, .011);
  const tapeGeo = new THREE.BoxGeometry(.068, .1, .016);
  const labelGeo = new THREE.BoxGeometry(.0012, .05, .0088);
  const mats = palette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: .4, metalness: .0, envMapIntensity: .8 }));
  const labelMats = [PAL.paper, "#ffffff", PAL.sun].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: .55, envMapIntensity: .5 }));
  ctx.owned.push(...mats, ...labelMats);
  for (let shelf = 0; shelf < 6; shelf++) {
    const y = .35 + shelf * .34 + .0125;
    const cassette = shelf < 2;
    let z = zMin + .05;
    while (z < zMax - .04) {
      if (rand() < .015) { z += .035 + rand() * .06; continue; } // a gap where a disc is out being played
      const w = cassette ? .016 : .011;
      const mat = mats[Math.floor(rand() * mats.length)];
      const h = (cassette ? .1 : .125) * (.94 + rand() * .06);
      const depth = cassette ? .068 : .142;
      const lean = rand() < .03 ? rand.range(-.18, .18) : 0;
      const front = x - .035; // spine face sits near the shelf's front edge
      const sx = 1, sy = h / (cassette ? .1 : .125);
      B.add(cassette ? tapeGeo : cdGeo, mat, [front, y + h / 2, z], [0, 0, lean * .35], { cast: false, scale: [sx, sy, 1] });
      if (!cassette && rand() < .72) B.add(labelGeo, labelMats[Math.floor(rand() * labelMats.length)], [front - depth / 2 - .0004, y + h * .62, z], [0, 0, lean * .35], { cast: false, scale: [1, sy, 1] });
      z += w + .0006;
    }
  }
  return { zMin, zMax };
}

// Window display (left window): sun + violet risers, a stage of featured sleeves facing BOTH the shop and the street
export function buildWindowDisplay(ctx, assets) {
  const B = ctx.batcher, m = ctx.materials;
  const cx = (FRONT.windowA.x0 + FRONT.windowA.x1) / 2;
  const y = FRONT.sill + .05;
  // baked shop: stained-wood plinth and riser, black metal record stands (the shop's joinery); procedural shop: the v2 lacquer blocks
  const baked = ctx.baked;
  const ink = baked ? m.blackMetal : pickMat(m, "paintedInk", "paintedGreen");
  B.box(2.7, .22, .5, baked ? baked.plainMaterial("wood_dark") : pickMat(m, "lacquerViolet", "paintedViolet"), [cx, y + .11, ROOM.zFront - .3], [0, 0, 0], { bevel: .01, grain: "x" });
  // coral, not sun: a pale-yellow lacquer clips to white where the sun lands on it (the stage sits right in the beam)
  B.box(2.0, .22, .4, baked ? baked.plainMaterial("wood") : pickMat(m, "lacquerCoral", "paintedCoral"), [cx, y + .33, ROOM.zFront - .35], [0, 0, 0], { bevel: .01, grain: "x" });
  B.box(2.74, .03, .54, baked ? baked.plainMaterial("wood_dark") : ink, [cx, y + .005, ROOM.zFront - .3], [0, 0, 0], { bevel: .004 });
  // its base, down to the floor on a recessed dark toe kick: the stage stood out .5 m from the sill with nothing under it, a slab
  // floating at hip height from the shop floor (phase 22). Inside the window display's footprint (layout.js FOOTPRINTS).
  const baseH = y - .01 - .08;
  B.box(2.72, baseH, .5, baked ? baked.plainMaterial("wood_dark") : pickMat(m, "lacquerViolet", "paintedViolet"), [cx, .08 + baseH / 2, ROOM.zFront - .3], [0, 0, 0], { bevel: .008, grain: "x" });
  B.box(2.64, .08, .44, ink, [cx, .04, ROOM.zFront - .28], [0, 0, 0], { bevel: .003, cast: false });
  for (let i = 0; i < 7; i++) {
    const ref = assets.decor.cells[(i * 3) % assets.decor.cells.length];
    const px = cx - 1.2 + i * .4;
    const g = atlasPlane(SLEEVE.size * .8, SLEEVE.size * .8, ref);
    const tilt = i % 2 ? -.12 : -.16;
    // facing the shop (visitor side) and facing the street (seen from the entrance dolly)
    ctx.batchDecor(g, [px, y + .22 + .13, ROOM.zFront - .12], [tilt, Math.PI, 0]);
    ctx.batchDecor(g, [px, y + .22 + .13, ROOM.zFront - .12 + .012], [-tilt, 0, 0]);
    B.box(.3, .012, .035, ink, [px, y + .222, ROOM.zFront - .17], [0, 0, 0], { bevel: .003, cast: false });
  }
  // window decals (stickers) on the glass, readable from both sides
  const gz = ROOM.zFront + (baked ? .18 : .1);   // the glass (room.js)
  const sc = (idx, px, py, s) => { ctx.sticker(idx, [px, py, gz - .002], [0, Math.PI, 0], s); ctx.sticker(idx, [px, py, gz + .002], [0, 0, 0], s); };
  sc(2, cx - 1.2, 1.2, .26); sc(6, cx + 1.25, 1.62, .2); sc(9, cx - .15, 2.05, .2);   // (clear of the LP / 33 1/3 neons above)
}
