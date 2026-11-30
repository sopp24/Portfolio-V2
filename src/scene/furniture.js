// Furniture & displays, art direction v2: the central two-tier gondola with COLOUR-CODED category bins (every bin, its front
// plate and its hanging sign share one accent), wall-hung sleeves on ink rails, painted floor dig bins, shelving, the
// "SIDE A" checkout counter, the staff-picks wall behind it, the window display.
// Layout, pick roots and bin/record coordinates are unchanged (src/scene/layout.js is the contract).
import * as THREE from "three";
import { ROOM, GONDOLA, COUNTER, FRONT, SHOPKEEPER_POS, CAMERA, UNIT_TOP } from "./layout.js";
import { rng, woodBox, createCanvas, textureFrom } from "./util.js";
import { SLEEVE, createRecord } from "./records.js";
import { atlasPlane } from "./assets.js";
import { addSign, addBin, addContactShadow, addCardboardBox, localizedTexture } from "./kit.js";
import { FONT, drawSignBoard } from "./artwork.js";
import { PAL, NEON, fitPx, pickMat, neonShared } from "./room.js";

const TAB_LABELS = {
  communication: { fr: "COMMUNICATION", en: "COMMUNICATION" },
  "graphic-design": { fr: "DESIGN & DA", en: "DESIGN & ART DIR." },
  "audiovisual-music": { fr: "AUDIOVISUEL", en: "AUDIOVISUAL" },
  "web-development": { fr: "WEB & APPS", en: "WEB & APPS" },
  data: { fr: "DATA", en: "DATA" },
  "project-management": { fr: "PROJETS & ÉVÉNEMENTS", en: "PROJECTS & EVENTS" }
};

const INK_TEXT = "#0b0d1d";   // lettering on the light sign fills (darker than the UI ink: the grade lifts blacks a little)

// One accent per bin: `paint` = lacquer for the bin body, `sign` = hanging-sign background, `signFg` = its lettering (chosen for a measured
// >= 4.5:1 in the render: ink0 on the light accents, paper on a deepened violet), `text` = lettering on the ink plates.
function accentSet(ctx) {
  const m = ctx.materials;
  let sky = null;
  const getSky = () => {
    if (sky) return sky;
    const base = m.lacquerCyan || m.paintedCyan;
    sky = base.clone(); sky.color.set(0x8fcff5); sky.name = "lacquerSky";
    ctx.owned.push(sky);
    return sky;
  };
  return [
    { id: "coral", paint: pickMat(m, "lacquerCoral", "paintedCoral"), sign: "#ff7a68", signFg: INK_TEXT, text: "#ff7a6c" },
    { id: "violet", paint: pickMat(m, "lacquerViolet", "paintedViolet"), sign: "#4a33d6", signFg: PAL.paper, text: "#b7a9ff" },
    { id: "cyan", paint: pickMat(m, "lacquerCyan", "paintedCyan"), sign: PAL.cyan, signFg: INK_TEXT, text: "#5fe4f2" },
    { id: "mint", paint: pickMat(m, "lacquerMint", "paintedMint"), sign: PAL.mint, signFg: INK_TEXT, text: "#7ff0c4" },
    { id: "sun", paint: pickMat(m, "lacquerSun", "paintedSun"), sign: PAL.sun, signFg: INK_TEXT, text: "#ffd25e" },
    { id: "sky", get paint() { return getSky(); }, sign: PAL.sky, signFg: INK_TEXT, text: "#b9e4ff" }
  ];
}

// Aisle signs say the short category name (the bin plate says the same): big wide-display lettering that survives the 4-5 m view from
// the entrance. Two lines only where one would be too small (the long "projects & events").
const SIGN_LINES = {
  communication: { fr: ["COMMUNICATION"], en: ["COMMUNICATION"] },
  "graphic-design": { fr: ["DESIGN & DA"], en: ["DESIGN & ART DIR."] },
  "audiovisual-music": { fr: ["AUDIOVISUEL"], en: ["AUDIOVISUAL"] },
  "web-development": { fr: ["WEB & APPS"], en: ["WEB & APPS"] },
  data: { fr: ["DATA"], en: ["DATA"] },
  "project-management": { fr: ["PROJETS &", "ÉVÉNEMENTS"], en: ["PROJECTS &", "EVENTS"] }
};
function drawAisleSign(lines, { width, height, bg, fg }) {
  const c = createCanvas(width, height), g = c.getContext("2d");
  g.fillStyle = bg; g.fillRect(0, 0, width, height);
  // ink end caps carrying the coral / sun / cyan belt ticks
  const cap = Math.round(height * (lines.length > 1 ? .13 : .2));
  g.fillStyle = PAL.ink0; g.fillRect(0, 0, cap, height); g.fillRect(width - cap, 0, cap, height);
  const tick = cap * .46, ty = height * .2, th = (height - ty * 2) / 3;
  [PAL.coral, PAL.sun, PAL.cyan].forEach((col, i) => { g.fillStyle = col; for (const x of [(cap - tick) / 2, width - cap + (cap - tick) / 2]) g.fillRect(x, ty + i * th, tick, th - 4); });
  const area = width - cap * 2 - height * .2;
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = fg;
  let px = height * (lines.length > 1 ? .33 : .6);
  for (const line of lines) px = Math.min(px, fitPx(g, line, FONT.display, 900, area, px, 16));
  const lead = px * 1.12;
  lines.forEach((line, i) => { g.font = `900 ${px}px ${FONT.display}`; g.fillText(line, width / 2, height / 2 + (i - (lines.length - 1) / 2) * lead + px * .04); });
  return c;
}

const neonOf = neonShared;

// ---------------------------------------------------------------------------------------------
// Central gondola: 2 tiers x 3 bins, each bin = 3 columns of records
// ---------------------------------------------------------------------------------------------
const RISER = .045;
export function buildGondola(ctx, projects, categories) {
  const B = ctx.batcher, m = ctx.materials;
  const out = { records: [], bins: [] };
  const { cx, frontZ, rearZ, frontY, rearY, binGap, binDepth } = GONDOLA;
  const ink = pickMat(m, "paintedInk", "paintedGreen");
  const cream = pickMat(m, "lacquerPaper", "paintedCream");
  const accents = accentSet(ctx);
  const neonCyan = neonOf(ctx, NEON.cyan, 3.2), neonCoral = neonOf(ctx, NEON.coral, 3);
  // Scales with the collection: the bins are split over two tiers and each bin widens with its project count.
  const byCategory = new Map(categories.map((c) => [c.id, projects.filter((p) => p.categories[0] === c.id)]));
  const half = Math.ceil(categories.length / 2);
  const tierDefs = [
    { z: frontZ, y: frontY, cats: categories.slice(0, half), tier: "front" },
    { z: rearZ, y: rearY, cats: categories.slice(half), tier: "rear" }
  ];
  for (const tier of tierDefs) {
    tier.bins = tier.cats.map((cat) => {
      const count = (byCategory.get(cat.id) || []).length;
      if (count > 6) console.warn(`Category "${cat.id}" has ${count} projects; only 6 fit one bin.`);
      const cols = Math.min(6, Math.max(3, count));
      return { cat, cols, width: cols * .37 - .01, accent: accents[categories.indexOf(cat) % accents.length] };
    });
    tier.span = tier.bins.reduce((sum, b) => sum + b.width, 0) + binGap * Math.max(0, tier.bins.length - 1);
    let x = cx - tier.span / 2;
    for (const bin of tier.bins) { bin.x = x + bin.width / 2; x += bin.width + binGap; }
  }
  const span = Math.max(...tierDefs.map((t) => t.span));

  // structure: powder-coated ink frames with cream lacquer tops, a coloured under-glow, stock boxes underneath
  for (const tier of tierDefs) {
    const depth = binDepth + .14;
    const span = tier.span;
    B.box(span + .12, .05, depth, cream, [cx, tier.y - .025, tier.z], [0, 0, 0], { bevel: .01, tile: 1.1 });
    B.box(span + .12, .11, .03, ink, [cx, tier.y - .105, tier.z + depth / 2 - .015], [0, 0, 0], { bevel: .006 });
    // the wall's coral / sun / cyan belt, repeated on the fixture's front apron so furniture and architecture read as one system
    [["lacquerCoral", "paintedCoral", -.079], ["lacquerSun", "paintedSun", -.097], ["lacquerCyan", "paintedCyan", -.115]].forEach(([a, b, dy]) => {
      B.box(span + .1, .012, .006, pickMat(m, a, b), [cx, tier.y + dy, tier.z + depth / 2 + .002], [0, 0, 0], { bevel: .002, cast: false });
    });
    B.box(span + .12, .06, .03, ink, [cx, tier.y - .08, tier.z - depth / 2 + .015], [0, 0, 0], { bevel: .006 });
    for (const lx of [-span / 2 + .03, -span / 6, span / 6, span / 2 - .03]) {
      for (const lz of [depth / 2 - .05, -depth / 2 + .05]) B.box(.05, tier.y - .05, .05, m.blackMetal, [cx + lx, (tier.y - .05) / 2, tier.z + lz], [0, 0, 0], { bevel: .006, grain: "y" });
    }
    B.box(span, .025, depth - .08, cream, [cx, .22, tier.z], [0, 0, 0], { bevel: .005 });
    // neon under-glow (front tier cyan, rear tier coral): the "game shelf" light line
    B.add(new THREE.BoxGeometry(span - .1, .014, .014), tier.tier === "front" ? neonCyan : neonCoral, [cx, tier.y - .162, tier.z + depth / 2 - .03], [0, 0, 0], { cast: false, receive: false });
    addContactShadow(ctx, { x: cx, z: tier.z, width: span + .5, depth: depth + .5, opacity: .5 });
  }
  // three coloured stock crates under the front tier (palette paint, ink tape, wordmark label); the rest of the lower shelf stays clean
  [["coral", -.3], ["sun", 0], ["cyan", .3]].forEach(([paint, k], i) => {
    const span = tierDefs[0].span;
    addCardboardBox(ctx, .34, .24, .3, [cx + k * span / 1.05 + (i - 1) * .02, .234 + .12, frontZ + .02], (i - 1) * .06, 0, paint);
  });

  const filler = ctx.filler;
  let recordIndex = 0;
  for (const tier of tierDefs) {
    tier.bins.forEach(({ cat, cols: colCount, width: binWidth, x: bx, accent }) => {
      // the front board is low (.075) and the stacks stand on a riser (.045), so the title band at the foot of the front sleeve clears it
      addBin(ctx, { x: bx, y: tier.y, z: tier.z, width: binWidth, depth: binDepth, frontHeight: .075, sideHeight: .26, backHeight: .3, material: accent.paint });
      B.box(binWidth - .04, RISER, binDepth - .045, accent.paint, [bx, tier.y + .02 + RISER / 2, tier.z - .0125], [0, 0, 0], { bevel: .004 });
      const floorY = tier.y + .02 + RISER;
      const items = byCategory.get(cat.id) || [];
      out.bins.push({ category: cat, x: bx, y: tier.y, z: tier.z, tier: tier.tier, projects: items });
      const cols = Array.from({ length: colCount }, (_, i) => (i - (colCount - 1) / 2) * .37);
      cols.forEach((cxLocal, ci) => {
        const colX = bx + cxLocal;
        const lean = .15;
        const frontSlotZ = tier.z + binDepth / 2 - .05;
        const project = items[ci];
        // filler stacks behind the front slot (or including it when there is no project)
        const skip = project ? 2 : 0;
        filler.addRow(ctx.scene, { origin: [colX, floorY, frontSlotZ], width: SLEEVE.size, count: project ? 34 : 38, lean, skip, pitch: .0112, jitter: .006 });
        if (project) {
          const rec = createRecord({ project, index: recordIndex++, quality: ctx.quality, materials: m, edgeMaterial: ctx.edgeMaterial, paperNormal: ctx.paperNormal });
          const g = rec.group;
          g.position.set(colX, floorY + .018 + (SLEEVE.size / 2) * Math.cos(lean), frontSlotZ);
          g.rotation.x = -lean;
          g.userData.home = { parent: ctx.scene, position: g.position.clone(), quaternion: g.quaternion.clone(), scale: g.scale.clone() };
          g.userData.pick = { kind: "project", id: project.id };
          ctx.scene.add(g);
          out.records.push(rec);
          ctx.pickRoots.push(g);
        }
      });
      // front plate with the category name (localized): near-black ink plate, lettering in the bin's accent. Unlit (self-lit): a lit plate washed to
      // lavender under the sky fill and the accent lettering fell to ~2:1.
      const plateTexture = localizedTexture(ctx, (lang) => drawSignBoard((TAB_LABELS[cat.id] || { fr: cat.fr, en: cat.en })[lang] || cat.fr, { width: 1024, height: 128, bg: PAL.ink0, fg: accent.text, border: accent.text, font: FONT.display }));
      const plateMat = new THREE.MeshBasicMaterial({ map: plateTexture, color: new THREE.Color(.96, .96, .96), name: "binPlate" });
      ctx.owned.push(plateMat);
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(.6, .075), plateMat);
      plate.position.set(bx, tier.y + .0375, tier.z + binDepth / 2 + .001);
      plate.userData.signage = { category: cat.id, tier: "plate-" + tier.tier };
      ctx.scene.add(plate);
      // price / promo stickers, 40 % larger than v1 so the mono figures stay legible from the entrance
      ctx.sticker(4 + (recordIndex % 4), [bx + binWidth / 2 - .105, tier.y + .045, tier.z + binDepth / 2 + .003], [0, 0, 0], .14);
      ctx.sticker(12 + (recordIndex % 4), [bx - binWidth / 2 + .105, tier.y + .045, tier.z + binDepth / 2 + .003], [0, 0, 0], .14);
    });
  }

  // hanging aisle signs: accent panel on two thin ink rods, one per bin. Unlit (self-lit panel, colours as painted): lit, the lavender sky fill
  // washed the fills out to pastel and the lettering fell below 4.5:1 (measured 2.3:1 on the violet one; all six are >= 4.8:1 now). The rear
  // row is taller (it sits 1.1 m further away and 0.6 m higher) so its lettering stays >= 12 px at 1280x720; the front row clears it
  // (staggered heights) so the rear row is never hidden.
  tierDefs.forEach((tier) => {
    tier.bins.forEach(({ cat, x: bx, width: bw, accent }) => {
      const front = tier.tier === "front";
      const y = front ? 2.24 : 2.84;
      const z = tier.z + .02;
      const sw = Math.min(1.5, bw + .04), sh = front ? .22 : .32;
      const lines = SIGN_LINES[cat.id] || { fr: [(cat.fr || "").toUpperCase()], en: [(cat.en || cat.fr || "").toUpperCase()] };
      const px = 2048 / 1.5; // ~1365 canvas px per metre keeps the letter edges crisp
      const sign = addSign(ctx, {
        draw: (lang) => drawAisleSign(lines[lang] || lines.fr, { width: Math.round(sw * px), height: Math.round(sh * px), bg: accent.sign, fg: accent.signFg }),
        width: sw, height: sh, position: [bx, y, z], rotationX: .0, unlit: true, gain: .94
      });
      sign.userData.aisleSign = { category: cat.id, tier: tier.tier };
      // two ink rods (a hair thicker than v1's 8 mm steel ones, which aliased into white scratches)
      for (const sx of [-sw / 2 + .08, sw / 2 - .08]) {
        B.add(new THREE.CylinderGeometry(.007, .007, ROOM.height - y - .06, 6), ink, [bx + sx, y + (ROOM.height - y) / 2 - .02, z - .01], [0, 0, 0], { cast: false });
      }
      B.box(sw + .04, sh + .02, .035, accent.paint, [bx, y, z - .02], [0, 0, 0], { bevel: .008 });
      B.box(sw + .08, .014, .045, ink, [bx, y - sh / 2 - .018, z - .02], [0, 0, 0], { bevel: .004 });
    });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Floor dig bins along the left wall (decorative crates full of records), one accent each
// ---------------------------------------------------------------------------------------------
export function buildDigBins(ctx) {
  const B = ctx.batcher, m = ctx.materials, filler = ctx.filler;
  const accents = accentSet(ctx);
  const x = ROOM.x0 + .42, y = .5;
  const zs = [-2.35, -1.2, -.05, 1.1];
  const order = [accents[4], accents[2], accents[0], accents[3]];
  zs.forEach((z, i) => {
    // low ink trestle + painted crate
    for (const dz of [-.46, .46]) for (const dx of [-.16, .16]) B.box(.045, y, .045, m.blackMetal, [x + dx, y / 2, z + dz], [0, 0, 0], { bevel: .005, grain: "y" });
    B.box(.36, .03, 1.0, m.blackMetal, [x, .14, z], [0, 0, 0], { bevel: .005 });
    addBin(ctx, { x, y, z, width: 1.1, depth: .5, rotY: Math.PI / 2, frontHeight: .1, sideHeight: .26, backHeight: .3, material: order[i].paint });
    const floorY = y + .02;
    for (let col = 0; col < 3; col++) {
      filler.addRow(ctx.scene, { origin: [x + .24, floorY, z + (col - 1) * .36], rotY: Math.PI / 2, count: 34, lean: .15 + (i % 2) * .03, pitch: .0112 });
    }
    // divider tab: paper card, ink lettering (mono-width display)
    const label = [{ fr: "NOUVEAUTÉS", en: "NEW ARRIVALS" }, { fr: "COUPS DE CŒUR", en: "STAFF PICKS" }, { fr: "ROCK / POP", en: "ROCK / POP" }, { fr: "ÉLECTRO / HOUSE", en: "ELECTRO / HOUSE" }][i];
    const tabMat = new THREE.MeshStandardMaterial({ map: localizedTexture(ctx, (lang) => drawSignBoard(label[lang] || label.fr, { width: 1024, height: 205, bg: PAL.paper, fg: PAL.ink, border: PAL.ink, font: FONT.display })), roughness: .6 });
    ctx.owned.push(tabMat);
    const tab = new THREE.Mesh(new THREE.PlaneGeometry(.5, .1), tabMat);
    tab.position.set(x + .22, floorY + .38, z);
    tab.rotation.set(0, Math.PI / 2, 0);
    ctx.scene.add(tab);
    addContactShadow(ctx, { x: x + .02, z, width: .9, depth: 1.5, opacity: .45 });
    ctx.sticker(4 + (i % 4), [x + .275, y + .06, z - .35], [0, Math.PI / 2, 0], .1);
  });
  return zs;
}

// ---------------------------------------------------------------------------------------------
// Wall-hung sleeves (left wall), poster collage (back wall), reference-style grid
// ---------------------------------------------------------------------------------------------
export function buildWallDisplays(ctx, assets) {
  const B = ctx.batcher, m = ctx.materials;
  const rand = rng(41);
  const cells = assets.decor.cells;
  const cell = .335;
  const rows = [1.52, 1.52 + cell, 1.52 + cell * 2];
  // left wall grid (hangs on ink rails over the teal field)
  const z0 = -2.85, cols = 11;
  rows.forEach((y, r) => {
    B.box(.02, .02, cols * cell + .06, m.blackMetal, [ROOM.x0 + .03, y + .17, z0 + cols * cell / 2 - cell / 2], [0, 0, 0], { bevel: .004 });
    for (let c = 0; c < cols; c++) {
      const ref = cells[Math.floor(rand() * cells.length)];
      const z = z0 + c * cell;
      const geom = atlasPlane(SLEEVE.size, SLEEVE.size, ref, rand() < .08);
      ctx.batchDecor(geom, [ROOM.x0 + .042, y, z], [0, Math.PI / 2, (rand() - .5) * .012]);
      B.add(new THREE.BoxGeometry(.006, SLEEVE.size, SLEEVE.size), m.paper, [ROOM.x0 + .036, y, z], [0, 0, 0], { receive: true });
    }
    void r;
  });
  // stickers on the grid rail
  for (let i = 0; i < 6; i++) ctx.sticker(i, [ROOM.x0 + .04, 2.35 + rand.range(-.08, .08), z0 + 1 + i * .55], [0, Math.PI / 2, 0], .12);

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
  // back wall: a collage left of the neon sign and a row above the staff-picks unit (kept above the speakers so the boss bay stays clean)
  const layout = [
    [0, -3.2, 2.1, 1.1], [1, -2.62, 2.18, 1.1], [2, -2.04, 2.08, 1.1], [3, -3.0, 1.38, 1.0], [4, -2.22, 1.45, 1.0], [5, -1.5, 2.12, 1.05], [6, -1.45, 1.4, 1.0],
    [7, .75, 2.78, 1.15], [1, 1.45, 2.86, 1.05], [2, 2.15, 2.82, 1.0], [0, 2.85, 2.84, 1.1]
  ];
  const interactive = [];
  layout.forEach(([ci, x, y, s]) => {
    placePoster(pcells[ci], x, y, zb, 0, s, "back");
  });
  // left wall (street end) collage
  [[0, 2.25, 1.9, 1.25], [1, 2.4, 2.6, 1.15], [2, 2.2, 3.3, 1.2], [4, 2.45, 4.0, 1.1], [5, 1.6, 2.0, 1.05], [6, 1.62, 2.65, 1.05], [3, 1.6, 3.3, 1.05], [7, 1.68, 3.95, 1.1], [0, 2.95, 2.5, 1.0], [2, 2.95, 3.55, 1.0]]
    .forEach(([ci, y, z, s]) => placePoster(pcells[ci], ROOM.x0 + .03, y, z, Math.PI / 2, s, "left"));
  // right wall above the shelving
  [[1, 2.85, -2.5, 1.2], [3, 2.9, -1.7, 1.1], [5, 2.85, -.9, 1.15], [7, 2.8, -.2, 1.1]]
    .forEach(([ci, y, z, s]) => placePoster(pcells[ci], ROOM.x1 - .03, y, z, -Math.PI / 2, s, "right"));
  // two interactive framed prints on the left wall above the sleeve grid: slim ink frames on a paper mat
  const printDefs = [pcells[3], pcells[6]];
  const frameMat = pickMat(m, "lacquerInk", "paintedInk");
  printDefs.forEach((cellDef, i) => {
    const w = .62, h = w * (poster.cellHeight / poster.cellWidth);
    const group = new THREE.Group();
    const z = i === 0 ? -1.9 : -.35;
    group.position.set(ROOM.x0 + .06, 2.62, z);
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
    group.userData.pick = { kind: "poster", id: cellDef.id };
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

// Right wall CD / cassette shelving: ink frame, cream shelves, day-palette spines, cyan under-shelf glow on two levels
export function buildShelving(ctx) {
  const B = ctx.batcher, m = ctx.materials;
  const rand = rng(61);
  const ink = pickMat(m, "paintedInk", "paintedGreen");
  const cream = pickMat(m, "lacquerPaper", "paintedCream");
  const neonCyan = neonOf(ctx, NEON.cyan, 3);
  const x = ROOM.x1 - .15;
  const zMin = -2.95, zMax = -.35;
  const unitDepth = .3;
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
  const ink = pickMat(m, "paintedInk", "paintedGreen");
  B.box(2.7, .22, .5, pickMat(m, "lacquerViolet", "paintedViolet"), [cx, y + .11, ROOM.zFront - .3], [0, 0, 0], { bevel: .01 });
  // coral, not sun: a pale-yellow lacquer clips to white where the sun lands on it (the stage sits right in the beam)
  B.box(2.0, .22, .4, pickMat(m, "lacquerCoral", "paintedCoral"), [cx, y + .33, ROOM.zFront - .35], [0, 0, 0], { bevel: .01 });
  B.box(2.74, .03, .54, ink, [cx, y + .005, ROOM.zFront - .3], [0, 0, 0], { bevel: .004 });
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
  const sc = (idx, px, py, s) => { ctx.sticker(idx, [px, py, ROOM.zFront + .098], [0, Math.PI, 0], s); ctx.sticker(idx, [px, py, ROOM.zFront + .102], [0, 0, 0], s); };
  sc(2, cx - 1.2, 1.2, .26); sc(6, cx + 1.15, 1.95, .22); sc(9, cx - .15, 2.05, .2);
}
