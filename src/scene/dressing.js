// Shop dressing (brief §3.3 "les détails du magasin"): the things a real 90s record shop is full of, on top of the baked shell.
//   * CDs and cassettes filling the baked cube shelf on the right wall (jewel cases and tapes, spines from one generated atlas: no real
//     names or logos), with hand-written price tapes on the shelf edges;
//   * stickers on the furniture (the shared sticker atlas: shop slang and décor nods to Adam's projects) and hand-written notes taped to
//     the counter (cells of the shop-fit atlas, localized);
//   * the boss's personal objects, each with a short story (pick kind "story", texts in src/core/i18n.js "story.<id>.*"): the old cash
//     register (baked: an invisible pick box), his Walkman with orange foam headphones, the photo pinned behind the counter, the orders
//     notebook, and an easter egg: a home-made "Winehouse" cassette tucked in the tape shelf (a nod to Adam's album, labelled as décor).
// Draw cost: the cases, stickers and notes join the static batch (1 draw for the cases, 0 for the rest: they share existing materials);
// each story object is one small mesh sharing one material (4 draws), the register box is never drawn.
import * as THREE from "three";
import { mergeGeometries } from "three-addons";
import { ROOM, CD_RACK, COUNTER, ISLAND, BACK_UNIT, planIsland } from "./layout.js";
import { rng, createCanvas, textureFrom } from "./util.js";
import { atlasPlane } from "./assets.js";
import { localizedTexture } from "./kit.js";
import { FONT, drawMarker } from "./artwork.js";

const PI = Math.PI;
export const STORY_IDS = ["register", "walkman", "photo", "notebook", "winehouse-tape"];

// The baked cube shelf (scripts/blender/build_shop.py, "CD / cassette cube shelf"): same numbers, so the cases sit in its cubes.
function cubeShelf() {
  const t = .022, x1 = ROOM.x1 - .01, x0 = x1 - CD_RACK.depth, za = CD_RACK.z0, zb = CD_RACK.z1, h = CD_RACK.height;
  const rows = Array.from({ length: CD_RACK.rows + 1 }, (_, i) => .06 + (h - t - .06) * i / CD_RACK.rows);
  const cw = (zb - za - 2 * t) / CD_RACK.cols;
  const cube = (ri, k) => ({ y0: rows[ri] + t / 2, y1: rows[ri + 1] - t / 2, z0: za + t + k * cw + t * .45, z1: za + t + (k + 1) * cw - t * .45 });
  const faceOut = (ri, k) => (ri * 3 + k) % 7 === 3;      // those cubes show a record face-out (baked)
  return { t, x0, x1, za, zb, h, rows, cube, faceOut };
}

// ------------------------------------------------------------------------------------------ spine atlas (CDs + cassettes)
const SPINE = { W: 512, H: 512, cols: 32, cdH: 200, tapeY: 208, tapeH: 104, plasticY: 320 };
const CASE_COLOURS = ["#141414", "#f1ece0", "#8f1d22", "#1f5d63", "#c9962b", "#1d2a55", "#e6dcc3", "#4a2d6b", "#2f6b3a", "#d8562e", "#9aa3ad", "#3b3b3b"];
function drawSpines() {
  const { W, H, cols } = SPINE, w = W / cols;
  const c = createCanvas(W, H), g = c.getContext("2d");
  const rand = rng(808);
  g.fillStyle = "#222"; g.fillRect(0, 0, W, H);
  const bars = (x, y, sw, sh, col) => {             // the title and artist as thin bars (unreadable at shelf distance, never real words)
    g.fillStyle = col;
    let yy = y;
    while (yy < y + sh) { const len = sh * (.06 + rand() * .2); g.fillRect(x + sw * .3, yy, sw * .4, Math.min(len, y + sh - yy)); yy += len + sh * (.02 + rand() * .04); }
  };
  for (let i = 0; i < cols; i++) {
    // CD spine (jewel case insert): colour field, a label band, title bars, a small square logo at the foot
    const x = i * w, base = CASE_COLOURS[Math.floor(rand() * CASE_COLOURS.length)];
    const light = ["#f1ece0", "#e6dcc3", "#c9962b", "#9aa3ad"].includes(base);
    g.fillStyle = base; g.fillRect(x, 0, w, SPINE.cdH);
    if (rand() < .5) { g.fillStyle = CASE_COLOURS[Math.floor(rand() * CASE_COLOURS.length)]; g.fillRect(x, SPINE.cdH * (.72 + rand() * .1), w, SPINE.cdH * .08); }
    bars(x, SPINE.cdH * .08, w, SPINE.cdH * .58, light ? "#1a1a1a" : "#f3eee2");
    g.fillStyle = light ? "#1a1a1a" : "#f3eee2"; g.fillRect(x + w * .25, SPINE.cdH * .88, w * .5, w * .5);
    g.fillStyle = "rgba(255,255,255,.18)"; g.fillRect(x, 0, 1, SPINE.cdH);        // the case's hinge catches the light
    g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(x + w - 1, 0, 1, SPINE.cdH);
    // cassette spine (J-card): shell colour ends, a paper label; one in three is a home-made mixtape with marker scribbles
    const ty = SPINE.tapeY, th = SPINE.tapeH, shell = rand() < .6 ? "#1b1b1d" : CASE_COLOURS[Math.floor(rand() * CASE_COLOURS.length)];
    g.fillStyle = shell; g.fillRect(x, ty, w, th);
    const mix = rand() < .33;
    g.fillStyle = mix ? "#f4efe3" : CASE_COLOURS[Math.floor(rand() * CASE_COLOURS.length)]; g.fillRect(x + 1, ty + th * .08, w - 2, th * .84);
    if (mix) {
      g.strokeStyle = rand() < .5 ? "#1f3fae" : "#c8312b"; g.lineWidth = 1.4; g.beginPath();
      for (let yy = ty + th * .14; yy < ty + th * .84; yy += 3 + rand() * 4) g.lineTo(x + w * (.3 + rand() * .4), yy);
      g.stroke();
    } else bars(x, ty + th * .14, w, th * .7, "#f3eee2");
    g.fillStyle = "rgba(0,0,0,.3)"; g.fillRect(x + w - 1, ty, 1, th);
  }
  // plastic swatches: smoked jewel case, black tape shell
  g.fillStyle = "#3a3f44"; g.fillRect(0, SPINE.plasticY, W / 2, H - SPINE.plasticY);
  g.fillStyle = "#151517"; g.fillRect(W / 2, SPINE.plasticY, W / 2, H - SPINE.plasticY);
  return c;
}
// a box whose -x face (the spine, facing the room) shows one atlas strip; every other face is plastic
function caseGeometry(w, h, d, strip, plastic) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  for (let k = 0; k < uv.count; k++) {
    const face = Math.floor(k / 4);
    if (face === 1) { const u = uv.getX(k), v = uv.getY(k); uv.setXY(k, strip.u0 + u * (strip.u1 - strip.u0), strip.v0 + v * (strip.v1 - strip.v0)); }
    else uv.setXY(k, plastic.u, plastic.v);
  }
  return geo;
}

function fillCubeShelf(ctx) {
  const S = cubeShelf();
  const map = textureFrom(drawSpines(), { srgb: true, repeat: false, anisotropy: ctx.quality.anisotropy });
  // a touch darker than the canvas: the cubes are deep and the baked shelf around them is in shade
  const material = new THREE.MeshStandardMaterial({ map, color: 0xb9b2a6, roughness: .3, metalness: 0, envMapIntensity: .55, name: "cdCases" });
  ctx.owned.push(material, map);
  const { W, H, cols } = SPINE, sw = W / cols;
  const rect = (x, y, w, h) => ({ u0: x / W, u1: (x + w) / W, v0: 1 - (y + h) / H, v1: 1 - y / H });
  const cdStrip = (i) => rect(i * sw + .5, 0, sw - 1, SPINE.cdH);
  const tapeStrip = (i) => rect(i * sw + .5, SPINE.tapeY, sw - 1, SPINE.tapeH);
  const smoked = { u: .25, v: 1 - (SPINE.plasticY + 40) / H }, black = { u: .75, v: 1 - (SPINE.plasticY + 40) / H };
  const cache = new Map();
  const geo = (kind, i, w, h, d) => {
    const key = kind + i + "|" + w + h + d;
    if (!cache.has(key)) cache.set(key, caseGeometry(w, h, d, kind === "cd" ? cdStrip(i) : tapeStrip(i), kind === "cd" ? smoked : black));
    return cache.get(key);
  };
  const rand = rng(97);
  const B = ctx.batcher;
  const front = S.x0 + .012;                            // spines flush with the shelf's front edge
  let winehouse = null;
  for (let ri = 0; ri < CD_RACK.rows; ri++) {
    for (let k = 0; k < CD_RACK.cols; k++) {
      if (S.faceOut(ri, k)) continue;
      const c = S.cube(ri, k);
      const tapes = ri < 2;
      if (tapes) {
        // two tiers of cassettes standing spine-out (a few missing: sold, or out for a listen)
        const d = .07, hh = .109, th = .0172;
        for (let tier = 0; tier < 2; tier++) {
          let z = c.z0 + .004;
          const y = c.y0 + tier * (hh + .002);
          while (z + th < c.z1 - .002) {
            if (rand() < .05) { z += th * (1 + Math.floor(rand() * 2)); continue; }
            if (ri === 0 && k === 1 && tier === 0 && !winehouse && z > c.z0 + .1) { winehouse = { x: front + d / 2 - .03, y: y + hh / 2, z: z + th / 2 }; z += th + .0008; continue; }
            B.add(geo("tape", Math.floor(rand() * cols), d, hh, th), material, [front + d / 2, y + hh / 2, z + th / 2], [0, 0, 0], { cast: false });
            z += th + .0008;
          }
        }
      } else {
        // a row of jewel cases (now and then a slim single or a fat double), the last ones leaning; some cubes carry a few lying flat on top
        const d = .142, hh = .125;
        let z = c.z0 + .003, lean = 0;
        const stop = c.z1 - .003 - (rand() < .45 ? .03 + rand() * .06 : 0);
        while (z < stop) {
          const th = rand() < .08 ? .0072 : rand() < .06 ? .024 : .0104;
          if (z + th > stop) break;
          B.add(geo("cd", Math.floor(rand() * cols), d, hh, th), material, [front + d / 2, c.y0 + hh / 2, z + th / 2], [0, 0, 0], { cast: false });
          z += th + .0006;
        }
        if (stop < c.z1 - .03) {                      // the gap: the next case leans into it
          lean = .18 + rand() * .2;
          const th = .0104;
          B.add(geo("cd", Math.floor(rand() * cols), d, hh, th), material, [front + d / 2, c.y0 + hh / 2 * Math.cos(lean) + th / 2 * Math.sin(lean), z + hh / 2 * Math.sin(lean)], [-lean, 0, 0], { cast: false });
        }
        if (rand() < .4) {
          const n = 2 + Math.floor(rand() * 4);
          for (let j = 0; j < n; j++) B.add(geo("cd", Math.floor(rand() * cols), d, .0104, hh), material, [front + d / 2 + (rand() - .5) * .01, c.y0 + hh + .0055 + j * .0106, (c.z0 + c.z1) / 2 + (rand() - .5) * .03], [0, (rand() - .5) * .08, 0], { cast: false });
        }
      }
    }
  }
  return { shelf: S, winehouse };
}

// ------------------------------------------------------------------------------------------ the story objects' atlas
const SA = { W: 1024, H: 512 };
const SWATCH = { black: 0, grey: 1, silver: 2, foam: 3, paper: 4, cream: 5, walnut: 6, pencil: 7, graphite: 8, violet: 9, red: 10, brass: 11, beige: 12, pin: 13 };
const SWATCH_HEX = ["#161618", "#4a4d52", "#b9bcc0", "#f07a1a", "#f6f1e6", "#e9dfc6", "#5a3a22", "#f2c230", "#2b2b2e", "#5b3fd1", "#c8312b", "#c99a3e", "#d9cdb2", "#e8443a"];
const REG = { walkman: [0, 32, 256, 187], photo: [256, 32, 160, 192], notebook: [416, 32, 400, 280], tapeSpine: [816, 32, 200, 32], tapeFace: [816, 80, 200, 128] };
const regionUV = ([x, y, w, h]) => ({ u0: x / SA.W, u1: (x + w) / SA.W, v0: 1 - (y + h) / SA.H, v1: 1 - y / SA.H });
const swatchUV = (i) => ({ u: (i * 32 + 16) / SA.W, v: 1 - 16 / SA.H });

function drawStoryAtlas(lang) {
  const c = createCanvas(SA.W, SA.H), g = c.getContext("2d");
  const fr = lang === "fr";
  g.fillStyle = "#777"; g.fillRect(0, 0, SA.W, SA.H);
  SWATCH_HEX.forEach((hex, i) => { g.fillStyle = hex; g.fillRect(i * 32, 0, 32, 32); });
  // Walkman lid seen from above: brushed blue-grey body, the tape window with its reels, the transport keys, a small "auto reverse" line
  {
    const [x, y, w, h] = REG.walkman;
    const grad = g.createLinearGradient(x, y, x + w, y + h); grad.addColorStop(0, "#5f6f86"); grad.addColorStop(1, "#3f4a5c");
    g.fillStyle = grad; g.fillRect(x, y, w, h);
    g.fillStyle = "rgba(255,255,255,.06)"; for (let k = 0; k < h; k += 3) g.fillRect(x, y + k, w, 1);
    g.fillStyle = "#1c2026"; g.fillRect(x + w * .1, y + h * .16, w * .62, h * .6);
    g.fillStyle = "#e9e2d0"; g.fillRect(x + w * .14, y + h * .22, w * .54, h * .2);
    g.fillStyle = "#c8312b"; g.fillRect(x + w * .14, y + h * .42, w * .54, h * .04);
    for (const fx of [.26, .56]) { g.fillStyle = "#0d0f12"; g.beginPath(); g.arc(x + w * fx, y + h * .58, h * .11, 0, PI * 2); g.fill(); g.fillStyle = "#cfc8b8"; g.beginPath(); g.arc(x + w * fx, y + h * .58, h * .05, 0, PI * 2); g.fill(); }
    drawMarker(g, fr ? "FACE B" : "SIDE B", x + w * .41, y + h * .37, { px: h * .1, color: "#1f3fae", seed: 4 });
    ["#d9d9d9", "#d9d9d9", "#e8443a", "#d9d9d9"].forEach((col, k) => { g.fillStyle = col; g.fillRect(x + w * .78, y + h * (.16 + k * .16), w * .14, h * .11); });
    g.fillStyle = "#c9ced6"; g.font = `700 ${Math.round(h * .07)}px ${FONT.mono}`; g.textBaseline = "alphabetic"; g.fillText("AUTO REVERSE · DOLBY B", x + w * .1, y + h * .92);
  }
  // the photo pinned behind the counter: the shopfront on a sunny morning, faded colour print with a white border and a date stamp
  const photo = ([x, y, w, h], seed, stamp) => {
    const r = rng(seed);
    g.fillStyle = "#f4efe4"; g.fillRect(x, y, w, h);
    const ix = x + w * .07, iy = y + w * .07, iw = w * .86, ih = h * .72;
    const sky = g.createLinearGradient(0, iy, 0, iy + ih); sky.addColorStop(0, "#9cc3d9"); sky.addColorStop(1, "#d9c7a4");
    g.fillStyle = sky; g.fillRect(ix, iy, iw, ih);
    g.fillStyle = "#b9876a"; g.fillRect(ix, iy + ih * .18, iw, ih * .82);                        // brick facade
    g.fillStyle = "#2e5240"; g.fillRect(ix + iw * .06, iy + ih * .36, iw * .88, ih * .64);      // green shopfront
    g.fillStyle = "#e3c56c"; g.fillRect(ix + iw * .1, iy + ih * .4, iw * .8, ih * .1);          // gilded fascia
    g.fillStyle = "#2e5240"; g.font = `900 ${Math.round(ih * .07)}px ${FONT.display}`; g.textAlign = "center"; g.fillText("SIDE A", ix + iw / 2, iy + ih * .48); g.textAlign = "left";
    g.fillStyle = "#9db8c4"; g.fillRect(ix + iw * .12, iy + ih * .56, iw * .3, ih * .4); g.fillRect(ix + iw * .58, iy + ih * .56, iw * .3, ih * .4);   // windows
    for (let k = 0; k < 6; k++) { g.fillStyle = ["#e8443a", "#f2c230", "#1f5d63", "#f4efe4"][k % 4]; g.fillRect(ix + iw * (.14 + (k % 3) * .09), iy + ih * (.7 + Math.floor(k / 3) * .12), iw * .07, ih * .09); }
    g.fillStyle = "#3b2a1d"; g.fillRect(ix + iw * .44, iy + ih * .56, iw * .12, ih * .44);    // door
    g.fillStyle = "rgba(255,214,150,.22)"; g.fillRect(ix, iy, iw, ih);                           // faded print
    for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(255,255,255,${r() * .08})`; g.fillRect(ix + r() * iw, iy + r() * ih, 2, 2); }
    g.fillStyle = "#ff8a1f"; g.font = `700 ${Math.round(h * .05)}px ${FONT.mono}`; g.fillText(stamp, ix + iw * .62, iy + ih * .95);
    drawMarker(g, fr ? "LE 1ER JOUR !" : "DAY ONE!", x + w / 2, y + h * .92, { px: h * .07, color: "#1f3fae", seed: seed });
  };
  photo(REG.photo, 3, "'94 06 18");
  // the orders notebook, open: squared paper, hand-written wanted list (fictional bands from the shop's own décor), crossed-out lines
  {
    const [x, y, w, h] = REG.notebook;
    g.fillStyle = "#f6f1e6"; g.fillRect(x, y, w, h);
    g.strokeStyle = "rgba(60,90,160,.18)"; g.lineWidth = 1;
    for (let k = 0; k < w; k += 12) { g.beginPath(); g.moveTo(x + k, y); g.lineTo(x + k, y + h); g.stroke(); }
    for (let k = 0; k < h; k += 12) { g.beginPath(); g.moveTo(x, y + k); g.lineTo(x + w, y + k); g.stroke(); }
    g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(x + w / 2 - 2, y, 4, h);                     // the spine fold
    const lines = fr
      ? ["COMMANDES", "THE LOW TIDES — 1ER PRESSAGE", "KOMETA 9 (MAXI)", "SALON ROUGE · VELOURS", "MIDI MOTEL ?? RAPPELER", "PAPER ANIMALS — K7"]
      : ["ORDERS", "THE LOW TIDES — 1ST PRESSING", "KOMETA 9 (12\")", "SALON ROUGE · VELOURS", "MIDI MOTEL ?? CALL BACK", "PAPER ANIMALS — TAPE"];
    lines.forEach((line, k) => {
      const left = k < 3 ? x + 12 : x + w / 2 + 12, row = k < 3 ? k : k - 3;
      drawMarker(g, line, left, y + 44 + row * 74, { px: k === 0 ? 24 : 15, color: k === 0 ? "#c8312b" : "#2a2a33", maxW: w / 2 - 26, align: "left", seed: 30 + k, weight: k === 0 ? 700 : 500 });
      if (k === 2 || k === 5) { g.strokeStyle = "#2a2a33"; g.lineWidth = 2; g.beginPath(); g.moveTo(left, y + 38 + row * 74); g.lineTo(left + w / 2 - 34, y + 34 + row * 74); g.stroke(); }
    });
  }
  // the home-made "Winehouse" cassette: violet shell, paper J-card spine lettered in marker
  {
    const [x, y, w, h] = REG.tapeSpine;
    g.fillStyle = "#5b3fd1"; g.fillRect(x, y, w, h);
    g.fillStyle = "#f4efe3"; g.fillRect(x + w * .06, y + h * .12, w * .88, h * .76);
    drawMarker(g, "WINEHOUSE", x + w / 2, y + h * .76, { px: h * .58, color: "#5b3fd1", maxW: w * .8, seed: 12 });
    const [fx, fy, fw, fh] = REG.tapeFace;
    g.fillStyle = "#4a33b0"; g.fillRect(fx, fy, fw, fh);
    g.fillStyle = "#f4efe3"; g.fillRect(fx + fw * .1, fy + fh * .1, fw * .8, fh * .5);
    drawMarker(g, "WINEHOUSE", fx + fw / 2, fy + fh * .44, { px: fh * .2, color: "#5b3fd1", maxW: fw * .7, seed: 13 });
  }
  return c;
}

// a geometry whose UVs all point at one swatch (or, with `face` + `region`, one face showing an atlas region)
function painted(geo, swatch, faces = null) {
  const uv = geo.attributes.uv, s = swatchUV(swatch);
  const r = faces ? regionUV(faces.region) : null;
  for (let k = 0; k < uv.count; k++) {
    if (r && Math.floor(k / 4) === faces.face) { const u = uv.getX(k), v = uv.getY(k); uv.setXY(k, r.u0 + u * (r.u1 - r.u0), r.v0 + v * (r.v1 - r.v0)); }
    else uv.setXY(k, s.u, s.v);
  }
  return geo;
}
function planeIn(w, h, region) {
  const geo = new THREE.PlaneGeometry(w, h), uv = geo.attributes.uv, r = regionUV(region);
  for (let k = 0; k < uv.count; k++) uv.setXY(k, r.u0 + uv.getX(k) * (r.u1 - r.u0), r.v0 + uv.getY(k) * (r.v1 - r.v0));
  return geo;
}
const place = (geo, position, rotation = [0, 0, 0]) => geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(1, 1, 1)));

function storyRoot(ctx, id, parts, material, position, rotationY = 0, markerHeight = .12) {
  const root = new THREE.Group();
  root.position.set(...position);
  root.rotation.y = rotationY;
  if (parts) {
    const mesh = new THREE.Mesh(mergeGeometries(parts, false), material);
    mesh.name = "story:" + id;
    root.add(mesh);
  }
  root.userData.pick = { kind: "story", id };
  root.userData.markerHeight = markerHeight;
  root.userData.basePosition = root.position.clone();
  ctx.scene.add(root);
  ctx.pickRoots.push(root);
  return root;
}

// ------------------------------------------------------------------------------------------ public builder
export function buildDressing(ctx, { atlas, projects, categories }) {
  const out = { stories: [] };
  const B = ctx.batcher;
  const baked = ctx.baked;
  const sticker = (i, pos, rot, size) => ctx.sticker(i, pos, rot, size);
  const atlasItem = (key) => { try { return atlas?.item(key) || null; } catch { return null; } };
  const tape = (key, pos, rot, scale = 1) => { const it = atlasItem(key); if (it) B.add(atlasPlane(it.w * scale, it.h * scale, it.cell), atlas.material, pos, rot, { cast: false }); };

  // ---- CDs and cassettes in the baked cube shelf (the procedural shop has its own CD rack: furniture.js buildShelving)
  let cubes = null;
  if (baked) {
    cubes = fillCubeShelf(ctx);
    const S = cubes.shelf;
    // price tapes on the shelf edges: CDs above, tapes under the board over the cassette rows
    tape("tape6", [S.x0 - .003, S.rows[4] - .022, S.za + (S.zb - S.za) * .78], [0, -PI / 2, -.03]);
    tape("tape7", [S.x0 - .003, S.rows[2] - .022, S.za + (S.zb - S.za) * .5], [0, -PI / 2, .04]);
    tape("price4", [S.x0 - .003, S.rows[1] - .03, S.za + (S.zb - S.za) * .16], [0, -PI / 2, .4], .8);
    tape("price1", [S.x0 - .003, S.rows[5] - .03, S.za + (S.zb - S.za) * .2], [0, -PI / 2, -.3], .8);
    // the shelf's side panel faces the entrance above the wall run: a few stickers, as a regular would have stuck them there
    const sz = S.zb + .002;
    sticker(0, [S.x0 + .12, 1.42, sz], [0, 0, .12], .13);
    sticker(17, [S.x0 + .25, 1.18, sz], [0, 0, -.2], .11);
    sticker(2, [S.x0 + .16, .98, sz], [0, 0, .05], .1);
    sticker(19, [S.x0 + .26, 1.72, sz], [0, 0, -.1], .09);
  }

  // ---- stickers on the furniture: the counter front, the cash register, the island's outer crate sides (seen from the aisles)
  const cz = COUNTER.z + COUNTER.depth / 2 + .017;         // in front of the counter's battens
  if (baked) {
    // (bright ones: the counter front is dark timber in the shade of its own top)
    sticker(2, [COUNTER.x - .05, .52, cz], [0, 0, -.08], .13);
    sticker(16, [COUNTER.x - .98, .33, cz], [0, 0, .1], .13);
    sticker(15, [COUNTER.x + .98, .38, cz], [0, 0, .15], .11);
    sticker(18, [COUNTER.x + .22, .26, cz], [0, 0, -.12], .11);
    // hand-written notes taped to the counter front (localized cells of the shop-fit atlas)
    tape("tape8", [COUNTER.x + .66, .9, cz + .001], [0, 0, .03]);
    tape("tape9", [COUNTER.x - .2, .9, cz + .001], [0, 0, -.02], .9);
    const reg = baked.anchor("register");
    if (reg) sticker(10, [reg.x + .1, reg.y + .085, reg.z + .203], [0, 0, .2], .055);
  }
  const plan = planIsland(projects, categories);
  const left = ISLAND.cx - plan.span / 2 - .004, right = ISLAND.cx + plan.span / 2 + .004;
  const rowsZ = [...ISLAND.head.map((d) => ({ z: d.frontZ - d.depth / 2, y: d.rackTop })), ...Array.from({ length: ISLAND.tail.rows }, (_, r) => ({ z: ISLAND.tail.frontZ - r * (ISLAND.tail.depth + ISLAND.tail.rowGap) - ISLAND.tail.depth / 2, y: ISLAND.tail.rackTop }))];
  [[left, -PI / 2, [16, 3, 11, 6]], [right, PI / 2, [5, 12, 9, 14]]].forEach(([x, ry, ids], side) => rowsZ.forEach((row, r) => {
    if ((r + side) % 2 && r !== 0) return;
    sticker(ids[r % ids.length], [x, row.y + .1 + (r % 2) * .03, row.z + (side ? -.06 : .06)], [0, ry, (((r * 7 + side * 3) % 5) - 2) * .08], r === 0 ? .1 : .12);
  }));

  // ---- the story objects (one shared, localized material; each object is one mesh)
  const storyMap = localizedTexture(ctx, drawStoryAtlas, { mipmaps: true });
  const storyMat = new THREE.MeshStandardMaterial({ map: storyMap, roughness: .55, metalness: 0, envMapIntensity: .7, name: "storyObjects" });
  ctx.owned.push(storyMat);
  const top = COUNTER.height;

  // the cash register (baked into the GLB): an invisible box makes it pickable; nothing is drawn
  if (baked?.anchor("register")) {
    const reg = baked.anchor("register");
    const root = storyRoot(ctx, "register", null, storyMat, [reg.x, reg.y, reg.z], 0, .42);
    const box = new THREE.Mesh(new THREE.BoxGeometry(.4, .36, .44), new THREE.MeshBasicMaterial());
    ctx.owned.push(box.material);
    box.position.y = .18; box.visible = false;            // raycasts still hit invisible meshes; the renderer skips them
    root.add(box);
    out.stories.push(root);
  }

  // the boss's Walkman and his orange foam headphones, next to the CV folder
  {
    const parts = [];
    parts.push(place(painted(new THREE.BoxGeometry(.112, .03, .082), SWATCH.grey, { face: 2, region: REG.walkman }), [0, .015, 0]));
    parts.push(place(painted(new THREE.BoxGeometry(.02, .006, .012), SWATCH.silver), [.04, .033, -.048]));          // belt-clip hinge
    // headphones: a thin steel band in a half loop, two orange foam pads
    const band = painted(new THREE.TorusGeometry(.075, .0035, 6, 20, PI), SWATCH.silver);
    parts.push(place(band, [-.13, .006, .03], [-PI / 2, 0, .3]));
    for (const s of [-1, 1]) {
      const a = .3 + (s < 0 ? PI : 0);
      parts.push(place(painted(new THREE.CylinderGeometry(.03, .03, .022, 14), SWATCH.foam), [-.13 + Math.cos(a) * .075, .011, .03 - Math.sin(a) * .075]));
    }
    parts.push(place(painted(new THREE.CylinderGeometry(.0018, .0018, .16, 4), SWATCH.black), [-.04, .002, .05], [0, 0, PI / 2 - .05]));  // cable
    out.stories.push(storyRoot(ctx, "walkman", parts, storyMat, [COUNTER.x - .17, top + .002, COUNTER.z - .02], -.55, .12));
  }

  // the orders notebook, open, with a pencil
  {
    const parts = [];
    parts.push(place(planeIn(.25, .175, REG.notebook), [0, .007, 0], [-PI / 2, 0, 0]));
    parts.push(place(painted(new THREE.BoxGeometry(.256, .006, .18), SWATCH.red), [0, .003, 0]));                     // cover + pages
    parts.push(place(painted(new THREE.CylinderGeometry(.0035, .0035, .16, 6), SWATCH.pencil), [.03, .011, .1], [0, 0, PI / 2 - .2]));
    parts.push(place(painted(new THREE.ConeGeometry(.0035, .012, 6), SWATCH.graphite), [.11, .011 + .0028, .084], [0, 0, -PI / 2 - .2]));
    out.stories.push(storyRoot(ctx, "notebook", parts, storyMat, [COUNTER.x - .43, top + .001, COUNTER.z - .23], .12, .1));
  }

  // the photo pinned on the pegboard behind the counter, right of the boss (baked shop: the procedural back wall has no pegboard there)
  if (baked) {
    const parts = [];
    parts.push(place(planeIn(.12, .144, REG.photo), [0, 0, .002], [0, 0, -.06]));
    parts.push(place(painted(new THREE.SphereGeometry(.007, 8, 6), SWATCH.pin), [-.004, .062, .008]));
    const zPeg = ROOM.zBack + .045 + .008;
    out.stories.push(storyRoot(ctx, "photo", parts, storyMat, [BACK_UNIT.x0 + (BACK_UNIT.x1 - BACK_UNIT.x0) * .82, 1.62, zPeg], 0, .14));
  }

  // easter egg: the "Winehouse" cassette, pulled 3 cm out of the tape shelf (a nod to Adam's album; a décor object, not a release)
  if (cubes?.winehouse) {
    const w = cubes.winehouse;
    const root = storyRoot(ctx, "winehouse-tape", null, storyMat, [w.x, w.y, w.z], 0, .1);
    // a box's -x face maps u along z and v along y: build it lying down (109 mm along z, 17 mm along y) so the J-card lettering runs
    // along the spine, then stand it up
    const spine = painted(new THREE.BoxGeometry(.07, .0172, .109), SWATCH.violet, { face: 1, region: REG.tapeSpine });
    const mesh = new THREE.Mesh(spine, storyMat);
    mesh.rotation.x = PI / 2;
    mesh.name = "story:winehouse-tape";
    root.add(mesh);
    out.stories.push(root);
  }
  return out;
}
