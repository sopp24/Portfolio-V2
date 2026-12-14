// Shop fit after the owner's plans ("les plans du disquaire": photos of a real independent record shop, docs/ART_DIRECTION.md §8).
// White wooden crates on blue powder-coated steel racks, records upright in their sleeves with the fronts to the entrance:
//   * the central ISLAND: its front end (nearest the visitor) holds the six category crates and the ten project records, in two rows
//     (row 2 stepped up so its covers clear row 1 from the fixed camera); it continues toward the back as filler crates;
//   * the two WALL RUNS: the same crates on racks along both side walls, warm wood LP ledges above them (records face-out), and framed
//     gold / platinum records and vinyl-record clocks higher up;
//   * hand-lettered divider tabs and cards (marker caps on white / yellow / tinted cards) instead of printed signage.
// Every repeated part is a plain box in the static batch (12 triangles; there are ~500 of them), every filler sleeve an instance of
// ctx.filler, and every tab, card, gold record, clock and stored-record strip a cell of ONE localized atlas: one material, one draw.
// Nothing here copies the photos' artwork: every label, plaque and record face is original (fictional or SIDE A branding).
import * as THREE from "three";
import { ROOM, CRATE, ISLAND, WALL_UNIT, WALL_RUNS, LEDGE, labelOf, planIsland as planIslandGeometry } from "./layout.js";
import { rng, createCanvas, roundRectPath, mixHex } from "./util.js";
import { SLEEVE, createRecord } from "./records.js";
import { atlasPlane } from "./assets.js";
import { localizedTexture, addContactShadow } from "./kit.js";
import { FONT, drawMarker } from "./artwork.js";
import { PAL } from "./room.js";

const PI = Math.PI;
const ZERO = [0, 0, 0];
const LEAN = .15;
const INK = "#15183a", MARKER_BLUE = "#1f3fae", MARKER_RED = "#c8312b";

// one game-hub accent per category: tints the index card and the strip of tape on the crate
const ACCENTS = [PAL.coral, PAL.violet, PAL.cyan, PAL.mint, PAL.sun, PAL.sky];

// Filler dividers: letters and genre words that read the same in French and English (no artist, label or brand names).
const FILLER_TABS = ["A", "B", "C–D", "E–F", "G", "H–K", "L", "M", "N–O", "P–R", "S", "T–V", "W–Z", "JAZZ", "SOUL", "FUNK", "ROCK", "POP",
  "DISCO", "HOUSE", "REGGAE", "BLUES", "BOSSA", "DUB", "NEW WAVE", "FOLK", "AFRO", "LATIN"];
const SHOP_CARDS = [
  { fr: "NOUVEAUTÉS", en: "NEW IN" }, { fr: "COUPS DE CŒUR", en: "STAFF PICKS" }, { fr: "OCCASIONS", en: "SECOND-HAND" },
  { fr: "ÉDITIONS LIMITÉES", en: "LIMITED EDITIONS" }, { fr: "BACS À 5 €", en: "5 € CRATES" }
];
// Prices written in marker on day-glo stars, and notes on strips of masking tape (the shop's own voice; exported for dressing.js, which
// tapes the CD / cassette prices and the counter notes). Indices are stable: dressing.js refers to them by number.
export const PRICE_STARS = ["5 €", "8 €", "10 €", "12 €", "3 €", "15 €"];
export const TAPE_LABELS = [
  { fr: "OCCASIONS 6 €", en: "USED 6 €" }, { fr: "2 POUR 15 €", en: "2 FOR 15 €" }, { fr: "RARE !", en: "RARE!" },
  { fr: "MAXIS 45 T", en: "12\" SINGLES" }, { fr: "PRESSAGES ORIGINAUX", en: "ORIGINAL PRESSINGS" }, { fr: "ÉTAT TB · 9 €", en: "VG+ · 9 €" },
  { fr: "CD · 6 €", en: "CDs · 6 €" }, { fr: "K7 · 3 €", en: "TAPES · 3 €" }, { fr: "ON RACHÈTE VOS VINYLES", en: "WE BUY RECORDS" },
  { fr: "PAS DE CHÈQUE SANS PIÈCE D’IDENTITÉ", en: "NO CHEQUES WITHOUT ID" }
];
const DAYGLO = ["#ff8a1f", "#f4ff3a", "#ff4fa3", "#59ff5b", "#ffd21f", "#ff6a3d"];
function drawPriceStar(g, x, y, W, H, price, i) {
  const rand = rng(300 + i);
  const cx = x + W / 2, cy = y + H / 2, R = Math.min(W, H) / 2 - 2, n = 14;
  g.beginPath();
  for (let k = 0; k < n * 2; k++) {
    const a = (k / (n * 2)) * PI * 2 + i * .2, r = k % 2 ? R * (.74 + rand() * .05) : R * (.97 - rand() * .04);
    g[k ? "lineTo" : "moveTo"](cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  g.closePath(); g.fillStyle = DAYGLO[i % DAYGLO.length]; g.fill();
  g.strokeStyle = "rgba(0,0,0,.18)"; g.lineWidth = Math.max(1, R * .03); g.stroke();
  drawMarker(g, price, cx, cy + R * .2, { px: R * .62, color: "#15131c", maxW: R * 1.35, seed: 9 + i, slope: (rand() - .5) * .3 });
}
// a strip of masking tape, torn at both ends, lettered in black or red marker
function drawTape(g, x, y, W, H, text, i) {
  const rand = rng(400 + i);
  const t = H * .12;
  g.beginPath(); g.moveTo(x + t, y + t);
  for (let k = 1; k <= 6; k++) g.lineTo(x + W - t - rand() * t, y + t + (H - 2 * t) * k / 6);
  for (let k = 6; k >= 0; k--) g.lineTo(x + t + rand() * t, y + t + (H - 2 * t) * k / 6);
  g.closePath();
  const grad = g.createLinearGradient(0, y, 0, y + H); grad.addColorStop(0, "#f3e7c4"); grad.addColorStop(1, "#e2d2a6");
  g.fillStyle = grad; g.fill();
  g.strokeStyle = "rgba(120,96,50,.25)"; g.lineWidth = 1; g.stroke();
  drawMarker(g, text, x + W / 2, y + H * .7, { px: H * .5, color: i % 3 === 2 ? MARKER_RED : "#16141d", maxW: W * .86, seed: 21 + i, slope: (rand() - .5) * .04 });
}

// ---------------------------------------------------------------------------------------------
// Palette strips: one tiny swatch texture, every coloured strip of tape / trim is a box whose UVs point at one swatch -> one draw
// ---------------------------------------------------------------------------------------------
const SWATCHES = [PAL.coral, PAL.violet, PAL.cyan, PAL.mint, PAL.sun, PAL.sky, PAL.ink, PAL.paper, "#151827"];
function paletteKit(ctx) {
  if (ctx.paletteKit) return ctx.paletteKit;
  const n = SWATCHES.length, c = createCanvas(n * 4, 4), g = c.getContext("2d");
  SWATCHES.forEach((hex, i) => { g.fillStyle = hex; g.fillRect(i * 4, 0, 4, 4); });
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace; map.magFilter = map.minFilter = THREE.NearestFilter; map.generateMipmaps = false;
  const material = new THREE.MeshStandardMaterial({ map, roughness: .45, metalness: 0, envMapIntensity: .8, name: "palette" });
  ctx.owned.push(material, map);
  const box = (w, h, d, hex) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const i = Math.max(0, SWATCHES.indexOf(hex)), u = (i * 4 + 2) / (n * 4);
    const uv = geo.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, u, .5);
    return geo;
  };
  ctx.paletteKit = { material, box, add: (w, h, d, hex, pos, rot = ZERO) => ctx.batcher.add(box(w, h, d, hex), material, pos, rot, { cast: false }) };
  return ctx.paletteKit;
}

// ---------------------------------------------------------------------------------------------
// The shop-fit atlas: cards and tabs (localized), gold records, clocks, stored-record strips. Items are packed on shelves at a fixed
// pixel density; the whole canvas is redrawn on a language change (the layout never moves, so the plane UVs stay valid).
// ---------------------------------------------------------------------------------------------
function createAtlas(ctx, items) {
  const ppm = ctx.quality.id === "low" ? 460 : 920;
  const W = ctx.quality.id === "low" ? 1024 : 2048, pad = 6;
  let x = pad, y = pad, rowH = 0;
  const sorted = items.slice().sort((a, b) => b.h - a.h);
  for (const it of sorted) {
    it.pw = Math.ceil(it.w * ppm * (it.density || 1)); it.ph = Math.ceil(it.h * ppm * (it.density || 1));
    if (x + it.pw + pad > W) { x = pad; y += rowH + pad; rowH = 0; }
    it.px = x; it.py = y; x += it.pw + pad; rowH = Math.max(rowH, it.ph);
  }
  const H = Math.ceil((y + rowH + pad) / 64) * 64;
  for (const it of items) it.cell = { u0: it.px / W, u1: (it.px + it.pw) / W, v0: 1 - (it.py + it.ph) / H, v1: 1 - it.py / H };
  const draw = (lang) => {
    const c = createCanvas(W, H), g = c.getContext("2d");
    g.clearRect(0, 0, W, H);
    for (const it of items) { g.save(); g.beginPath(); g.rect(it.px, it.py, it.pw, it.ph); g.clip(); it.draw(g, it.px, it.py, it.pw, it.ph, lang); g.restore(); }
    return c;
  };
  const map = localizedTexture(ctx, draw);
  const material = new THREE.MeshStandardMaterial({ map, roughness: .72, metalness: 0, alphaTest: .5, envMapIntensity: .55, name: "shopAtlas" });
  ctx.owned.push(material);
  const byKey = new Map(items.map((it) => [it.key, it]));
  return { material, cell: (key) => byKey.get(key).cell, item: (key) => byKey.get(key) };
}

// A card: rounded top corners (a divider's tab) or all four (a taped card), soft shading toward the bottom, a hairline edge, marker caps.
function drawCard(g, x, y, W, H, { fill, ink = MARKER_BLUE, lines = [], seed = 1, visible = 1, tape = null, round = "top" }) {
  const r = Math.min(W, H) * .16;
  g.beginPath();
  if (round === "top") { g.moveTo(x, y + H); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.lineTo(x + W - r, y); g.quadraticCurveTo(x + W, y, x + W, y + r); g.lineTo(x + W, y + H); g.closePath(); }
  else roundRectPath(g, x + 1, y + 1, W - 2, H - 2, r * .6);
  const grad = g.createLinearGradient(0, y, 0, y + H);
  grad.addColorStop(0, fill); grad.addColorStop(1, mixHex(fill, "#7c869c", .22));
  g.fillStyle = grad; g.fill();
  g.strokeStyle = "rgba(18,22,43,.22)"; g.lineWidth = Math.max(1.5, H * .02); g.stroke();
  if (tape) { g.fillStyle = tape; g.globalAlpha = .85; g.fillRect(x + W * .38, y - 2, W * .24, H * .14); g.globalAlpha = 1; }
  const area = H * visible;
  const n = Math.max(1, lines.length);
  const px = Math.min(area / n * .78, H * .7);
  lines.forEach((line, i) => {
    const base = y + area * (i + .5) / n + px * .36;
    drawMarker(g, line, x + W / 2, base, { px, color: ink, maxW: W * .86, seed: seed + i * 5, slope: (((seed * 37) % 7) - 3) * .006 });
  });
}

function drawGoldRecord(g, x, y, W, H, { frame, mat, metal }, seed) {
  const rand = rng(seed);
  g.fillStyle = frame; g.fillRect(x, y, W, H);
  g.fillStyle = "rgba(255,255,255,.14)"; g.fillRect(x, y, W, H * .012); g.fillRect(x, y, W * .012, H);
  const f = W * .07;
  g.fillStyle = mat; g.fillRect(x + f, y + f, W - 2 * f, H - 2 * f);
  const cx = x + W / 2, cy = y + H * .41, R = W * .34;
  const tones = metal === "gold" ? ["#fff4bf", "#f0c44a", "#b07a16"] : metal === "silver" ? ["#ffffff", "#c8ced8", "#7d8796"] : ["#ffffff", "#e3e8ee", "#9aa6b4"];
  const disc = g.createRadialGradient(cx - R * .3, cy - R * .35, R * .1, cx, cy, R);
  disc.addColorStop(0, tones[0]); disc.addColorStop(.55, tones[1]); disc.addColorStop(1, tones[2]);
  g.fillStyle = disc; g.beginPath(); g.arc(cx, cy, R, 0, PI * 2); g.fill();
  g.lineWidth = Math.max(1, R * .006);
  for (let r = R * .4; r < R * .97; r += R * .035) { g.strokeStyle = rand() < .5 ? "rgba(255,255,255,.22)" : "rgba(90,60,10,.16)"; g.beginPath(); g.arc(cx, cy, r, 0, PI * 2); g.stroke(); }
  g.fillStyle = "rgba(255,255,255,.28)"; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, -2.4, -1.95); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, .75, 1.15); g.closePath(); g.fill();
  const lr = R * .3;
  g.fillStyle = metal === "gold" ? PAL.coral : PAL.violet; g.beginPath(); g.arc(cx, cy, lr, 0, PI * 2); g.fill();
  g.fillStyle = PAL.sun; g.beginPath(); g.arc(cx, cy, lr * .82, 0, PI * 2); g.fill();
  g.fillStyle = INK; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `900 ${Math.round(lr * .38)}px ${FONT.display}`; g.fillText("SIDE A", cx, cy);
  g.fillStyle = "#0d0f1c"; g.beginPath(); g.arc(cx, cy, lr * .09, 0, PI * 2); g.fill();
  // plaque: a mini sleeve and engraved lines (no real names: SIDE A store branding)
  const py = y + H * .79, ph = H * .13, pw = W * .62, px0 = cx - pw / 2;
  const plq = g.createLinearGradient(0, py, 0, py + ph); plq.addColorStop(0, "#f3d98a"); plq.addColorStop(1, "#b98a2c");
  g.fillStyle = plq; g.fillRect(px0, py, pw, ph);
  g.fillStyle = [PAL.coral, PAL.cyan, PAL.violet][seed % 3]; g.fillRect(px0 + ph * .12, py + ph * .12, ph * .76, ph * .76);
  g.fillStyle = PAL.sun; g.beginPath(); g.arc(px0 + ph * .5, py + ph * .5, ph * .22, 0, PI * 2); g.fill();
  g.fillStyle = "#4a3410"; g.textAlign = "left"; g.textBaseline = "middle";
  g.font = `700 ${Math.round(ph * .26)}px ${FONT.mono}`; g.fillText("SIDE A RECORDS", px0 + ph * 1.05, py + ph * .34);
  g.font = `500 ${Math.round(ph * .2)}px ${FONT.mono}`; g.fillText(`33⅓ · ${metal === "gold" ? "100 000" : "250 000"}`, px0 + ph * 1.05, py + ph * .7);
  // glass sheen
  const sh = g.createLinearGradient(x, y, x + W, y + H); sh.addColorStop(.3, "rgba(255,255,255,0)"); sh.addColorStop(.42, "rgba(255,255,255,.16)"); sh.addColorStop(.5, "rgba(255,255,255,0)");
  g.fillStyle = sh; g.fillRect(x + f, y + f, W - 2 * f, H - 2 * f);
}

function drawClock(g, x, y, W, H, { label, ring }, seed) {
  const cx = x + W / 2, cy = y + H / 2, R = Math.min(W, H) / 2 - 2;
  g.fillStyle = "#101221"; g.beginPath(); g.arc(cx, cy, R, 0, PI * 2); g.fill();
  g.lineWidth = Math.max(1, R * .008); g.strokeStyle = "rgba(255,246,227,.12)";
  for (let r = R * .42; r < R * .96; r += R * .03) { g.beginPath(); g.arc(cx, cy, r, 0, PI * 2); g.stroke(); }
  g.fillStyle = "rgba(255,255,255,.1)"; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, -2.3, -1.9); g.closePath(); g.fill();
  g.fillStyle = label; g.beginPath(); g.arc(cx, cy, R * .34, 0, PI * 2); g.fill();
  g.strokeStyle = ring; g.lineWidth = R * .03; g.beginPath(); g.arc(cx, cy, R * .28, 0, PI * 2); g.stroke();
  g.fillStyle = PAL.paper;
  for (let i = 0; i < 12; i++) { const a = i * PI / 6; g.save(); g.translate(cx + Math.sin(a) * R * .82, cy - Math.cos(a) * R * .82); g.rotate(a); g.fillRect(-R * .018, -R * (i % 3 ? .04 : .08), R * .036, R * (i % 3 ? .08 : .16)); g.restore(); }
  const hand = (a, len, w, col) => { g.save(); g.translate(cx, cy); g.rotate(a); g.fillStyle = col; roundRectPath(g, -w / 2, -len, w, len + w, w / 2); g.fill(); g.restore(); };
  const t = (seed * 97) % 720;
  hand(t / 720 * PI * 2, R * .5, R * .07, PAL.paper); hand((t % 60) / 60 * PI * 2, R * .74, R * .045, PAL.paper); hand(seed * 1.3, R * .8, R * .015, PAL.coral);
  g.fillStyle = INK; g.beginPath(); g.arc(cx, cy, R * .04, 0, PI * 2); g.fill();
}

// records stored on the lower shelves, seen from above the crate: sleeve edges in paper, card and palette tones
function drawStoredStrip(g, x, y, W, H, seed) {
  const rand = rng(seed);
  g.fillStyle = "#2b2f45"; g.fillRect(x, y, W, H);
  const tones = ["#f1ece0", "#e4ddcc", "#d8d2c4", "#bfc6d2", "#2a2f4a", "#f4604f", "#f7bd32", "#17c4d6", "#6a50f0", "#ffffff", "#e9e4d6"];
  for (let px = x; px < x + W;) {
    const w = 2 + rand() * 4;
    g.fillStyle = tones[Math.floor(rand() * tones.length)];
    g.fillRect(px, y + rand() * H * .12, w - .6, H);
    px += w;
  }
  const shade = g.createLinearGradient(0, y, 0, y + H); shade.addColorStop(0, "rgba(255,255,255,.12)"); shade.addColorStop(.45, "rgba(0,0,0,0)"); shade.addColorStop(1, "rgba(10,12,30,.45)");
  g.fillStyle = shade; g.fillRect(x, y, W, H);
}

// ---------------------------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------------------------
// Side boards of a record crate slope from the tall back to the low front (photos 20, 22): a unit trapezoid prism, scaled per crate.
const sideGeoCache = new Map();
function sideGeometry(frontRatio) {
  const key = frontRatio.toFixed(3);
  if (sideGeoCache.has(key)) return sideGeoCache.get(key);
  const s = new THREE.Shape();
  s.moveTo(-.5, 0); s.lineTo(.5, 0); s.lineTo(.5, frontRatio); s.lineTo(-.5, 1); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  geo.rotateY(-PI / 2); geo.translate(.5, 0, 0);
  sideGeoCache.set(key, geo);
  return geo;
}

// An open crate (floor, low front, sloped sides, back). Origin = bottom centre; the opening faces +z (the entrance).
function crate(ctx, { x, y, z, width, depth, front = CRATE.front, side = CRATE.side, back = CRATE.back }) {
  if (ctx.baked) return;           // the baked shop (shop.js) has the crates, stands, storage boxes and ledges
  const B = ctx.batcher, m = ctx.materials.crateWhite, t = CRATE.wall;
  const flat = { bevel: 0, tile: .7 };
  B.box(width, CRATE.floor, depth, m, [x, y + CRATE.floor / 2, z], ZERO, flat);
  B.box(width, front, t, m, [x, y + front / 2, z + depth / 2 - t / 2], ZERO, flat);
  B.box(width, back, t, m, [x, y + back / 2, z - depth / 2 + t / 2], ZERO, flat);
  const geo = sideGeometry(Math.min(1, (front + .05) / side));
  for (const sx of [-1, 1]) B.add(geo, m, [x + sx * (width / 2 - t / 2), y, z], ZERO, { scale: [t, side, depth - t * 2] });
}

// Blue steel rack under a run of crates: slotted uprights, top beams all round at `top`, a lower shelf deck at `lower`.
function rack(ctx, { x0, x1, z0, z1, top, lower = .12, every = 1.25 }) {
  if (ctx.baked) return;
  const B = ctx.batcher, m = ctx.materials.rackBlue;
  const lx = x1 - x0, lz = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const alongX = lx >= lz, len = alongX ? lx : lz;
  const n = Math.max(1, Math.round(len / every));
  const u = .035, bh = .045, bt = .022;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (alongX) {
      const x = x0 + u / 2 + (lx - u) * t;
      for (const z of [z0 + u / 2, z1 - u / 2]) B.box(u, top, u, m, [x, top / 2, z], ZERO, { bevel: 0, grain: "y", tile: .28 });
      B.box(u * .8, bh, lz - u * 2, m, [x, top - bh / 2, cz], ZERO, { bevel: 0, grain: "z", tile: .28 });
    } else {
      const z = z0 + u / 2 + (lz - u) * t;
      for (const x of [x0 + u / 2, x1 - u / 2]) B.box(u, top, u, m, [x, top / 2, z], ZERO, { bevel: 0, grain: "y", tile: .28 });
      B.box(lx - u * 2, bh, u * .8, m, [cx, top - bh / 2, z], ZERO, { bevel: 0, grain: "x", tile: .28 });
    }
  }
  for (const y of [top - bh / 2, lower + bh / 2]) {
    if (alongX) for (const z of [z0 + bt / 2, z1 - bt / 2]) B.box(lx, bh, bt, m, [cx, y, z], ZERO, { bevel: 0, grain: "x", tile: .28 });
    else for (const x of [x0 + bt / 2, x1 - bt / 2]) B.box(bt, bh, lz, m, [x, y, cz], ZERO, { bevel: 0, grain: "z", tile: .28 });
  }
  B.box(lx - .01, .012, lz - .01, m, [cx, lower + .006, cz], ZERO, { bevel: 0, tile: .28, cast: false });
}

// Lower-shelf storage: low crates of stored records (a strip of sleeve edges seen from above)
function lowerCrates(ctx, atlas, { x0, x1, z0, z1, y, alongX = true, seed = 1 }) {
  if (ctx.baked) return;
  const rand = rng(seed);
  const len = alongX ? x1 - x0 : z1 - z0, across = alongX ? z1 - z0 : x1 - x0;
  const n = Math.max(1, Math.round(len / .56));
  const w = len / n - .02, d = across - .06, h = .2;
  for (let i = 0; i < n; i++) {
    if (rand() < .14) continue;                               // an empty slot now and then
    const c = (alongX ? x0 : z0) + (i + .5) * len / n;
    const x = alongX ? c : (x0 + x1) / 2, z = alongX ? (z0 + z1) / 2 : c;
    crate(ctx, { x, y, z, width: alongX ? w : d, depth: alongX ? d : w, front: .12, side: h, back: h });
    const cell = atlas.cell("stored" + (i % 2));
    const plane = atlasPlane(1, 1, cell);
    // the stored records' top edges, just under the crate rim, tilted toward the aisle
    ctx.batcher.add(plane, atlas.material, [x, y + h - .03, z], [-PI / 2 + .25, alongX ? 0 : PI / 2, 0], { cast: false, scale: [(alongX ? w : w) - .04, (alongX ? d : d) - .04, 1] });
  }
}

// one record column: filler sleeves behind an optional project record, packed toward the back (records face +z)
function fillColumn(ctx, { x, floorY, frontZ, count, skip = 0, jitter = .005, backFirst = 0 }) {
  ctx.filler.addRow(ctx.scene, { origin: [x, floorY, frontZ], width: SLEEVE.size, count, lean: LEAN, skip, pitch: CRATE.pitch, jitter, backFirst });
}

// a divider card standing in a stack at `slot` (records lean back by LEAN): its top shows `above` metres over the sleeves' top edge
function placeTab(ctx, atlas, key, { x, floorY, frontZ, slot, w, h, above, tilt = 0 }) {
  const along = SLEEVE.size + above - h / 2;                                 // from the stack's bottom edge, along the leaning plane
  const z = frontZ - slot * CRATE.pitch + (SLEEVE.size / 2 - along) * Math.sin(LEAN);   // (a stack slot's z is the sleeve's centre)
  ctx.batcher.add(atlasPlane(w, h, atlas.cell(key)), atlas.material, [x, floorY + along * Math.cos(LEAN), z], [-LEAN, 0, tilt], { cast: false });
}

// ---------------------------------------------------------------------------------------------
// The island plan: two rows of category crates sharing one column pattern (so the crates line up down the island), filler tail behind
// ---------------------------------------------------------------------------------------------
function planIsland(projects, categories) {
  // geometry and the row split live in layout.js (shared with the Blender build); the accent tints are decoration
  const plan = planIslandGeometry(projects, categories);
  for (const row of plan.rows) for (const c of row) c.accent = ACCENTS[categories.indexOf(c.cat) % ACCENTS.length];
  return plan;
}

// ---------------------------------------------------------------------------------------------
// Public builders
// ---------------------------------------------------------------------------------------------
export function buildShopFit(ctx, projects, categories) {
  const plan = planIsland(projects, categories);
  const atlas = createShopAtlas(ctx, plan);
  const island = buildIsland(ctx, plan, atlas);
  buildWallRuns(ctx, atlas);
  buildWallArt(ctx, atlas);
  return { ...island, atlas };
}

function createShopAtlas(ctx, plan) {
  const items = [];
  // every category crate is labelled by an index card in its accent tint: taped on the crate front in row 1 (two lines when the label is
  // long), a divider tab standing up behind the front records in row 2
  plan.rows.forEach((row, r) => row.forEach((c, i) => {
    const def = ISLAND.head[r] || ISLAND.head[0], tab = !!def.tabAbove;
    const inner = plan.widths[i] - 2 * CRATE.wall;
    const w = tab ? Math.min(inner - .08, .9) : inner - .05, h = def.card;
    const fill = mixHex(c.accent, "#ffffff", .55);
    items.push({
      key: "cat:" + c.cat.id, w, h,
      draw: (g, x, y, W, H, lang) => {
        const label = labelOf(c.cat, lang);
        const two = !tab && label.length > 13 && label.includes(" & ");
        const lines = two ? [label.split(" & ")[0] + " &", label.split(" & ").slice(1).join(" & ")] : [label];
        drawCard(g, x, y, W, H, { fill, ink: INK, lines, seed: 11 + i + r * 3, round: tab ? "top" : "all", visible: tab ? def.tabAbove / def.card : 1, tape: tab ? null : "rgba(255,255,255,.72)" });
      }
    });
  }));
  FILLER_TABS.forEach((label, i) => {
    const w = label.length > 5 ? .27 : label.length > 2 ? .2 : .15;
    items.push({ key: "tab" + i, w, h: .085, label, draw: (g, x, y, W, H) => drawCard(g, x, y, W, H, { fill: i % 4 === 1 ? "#ffe27a" : "#fbf8ef", ink: i % 5 === 3 ? MARKER_RED : MARKER_BLUE, lines: [label], seed: 40 + i, visible: .72 }) });
  });
  SHOP_CARDS.forEach((label, i) => items.push({ key: "card" + i, w: .5, h: .15, draw: (g, x, y, W, H, lang) => drawCard(g, x, y, W, H, { fill: i % 2 ? "#ffe27a" : "#fbf8ef", ink: i % 2 ? INK : MARKER_BLUE, lines: [label[lang] || label.fr], seed: 70 + i, round: "all", tape: "rgba(255,255,255,.75)" }) }));
  const GOLD = [{ frame: "#15161c", mat: "#b8262f", metal: "gold" }, { frame: "#15161c", mat: "#111321", metal: "platinum" }, { frame: "#8a5a2b", mat: "#f2eee4", metal: "gold" }, { frame: "#15161c", mat: "#2a3fa8", metal: "silver" }];
  GOLD.forEach((v, i) => items.push({ key: "gold" + i, w: .42, h: .54, density: .75, draw: (g, x, y, W, H) => drawGoldRecord(g, x, y, W, H, v, i + 1) }));
  [{ label: PAL.coral, ring: PAL.sun }, { label: PAL.cyan, ring: PAL.paper }].forEach((v, i) => items.push({ key: "clock" + i, w: .38, h: .38, density: .75, draw: (g, x, y, W, H) => drawClock(g, x, y, W, H, v, i + 3) }));
  [0, 1].forEach((i) => items.push({ key: "stored" + i, w: .55, h: .16, density: .6, draw: (g, x, y, W, H) => drawStoredStrip(g, x, y, W, H, 90 + i) }));
  // hand-written prices and notes (brief §3.3): day-glo price stars and strips of masking tape lettered in marker (localized). They are
  // cells of this same atlas, so every one of them is free in draw calls (placed here on the crates, by dressing.js elsewhere).
  PRICE_STARS.forEach((price, i) => items.push({ key: "price" + i, w: .1, h: .1, density: 1.4, draw: (g, x, y, W, H) => drawPriceStar(g, x, y, W, H, price, i) }));
  TAPE_LABELS.forEach((label, i) => {
    const n = Math.max(label.fr.length, label.en.length);
    items.push({ key: "tape" + i, w: n > 14 ? .4 : n > 8 ? .27 : .19, h: .062, density: 1.2, draw: (g, x, y, W, H, lang) => drawTape(g, x, y, W, H, label[lang] || label.fr, i) });
  });
  return createAtlas(ctx, items);
}

function buildIsland(ctx, plan, atlas) {
  const out = { records: [], bins: [] };
  const m = ctx.materials, pal = paletteKit(ctx);
  let recordIndex = 0;
  const rand = rng(77);
  const zOf = (row) => [row.frontZ - row.depth, row.frontZ];
  // ---- head: the category crates
  plan.rows.forEach((row, r) => {
    const def = ISLAND.head[r] || ISLAND.head[ISLAND.head.length - 1];
    const [z0, z1] = zOf(def);
    const front = r === 0;
    rack(ctx, { x0: ISLAND.cx - plan.span / 2 - .01, x1: ISLAND.cx + plan.span / 2 + .01, z0, z1, top: def.rackTop, lower: ISLAND.lowerShelf });
    lowerCrates(ctx, atlas, { x0: ISLAND.cx - plan.span / 2 + .03, x1: ISLAND.cx + plan.span / 2 - .03, z0: z0 + .04, z1: z1 - .04, y: ISLAND.lowerShelf + .012, seed: 5 + r });
    row.forEach((c, i) => {
      const bx = plan.xs[i], width = plan.widths[i], cz = (z0 + z1) / 2;
      // row 1 is shallow-walled (its back board must not hide row 2's covers); row 2 is a full crate
      crate(ctx, { x: bx, y: def.rackTop, z: cz, width, depth: def.depth, front: CRATE.front, side: front ? .2 : CRATE.side, back: front ? .2 : CRATE.back });
      if (!ctx.baked) ctx.batcher.box(width - 2 * CRATE.wall - .004, CRATE.riser, def.depth - 2 * CRATE.wall - .01, m.crateWhite, [bx, def.rackTop + CRATE.floor + CRATE.riser / 2, cz], ZERO, { bevel: 0, cast: false });
      pal.add(width + .004, .014, CRATE.wall + .006, c.accent, [bx, def.rackTop + CRATE.front - .007, z1 - CRATE.wall / 2]);   // accent tape along the front
      const floorY = def.rackTop + CRATE.floor + CRATE.riser;
      const frontSlotZ = z1 - CRATE.wall - .03;
      const start = Math.floor((c.cols - c.items.length) / 2);
      out.bins.push({ category: c.cat, x: bx, y: def.rackTop, z: cz, tier: front ? "front" : "rear", projects: c.items });
      for (let ci = 0; ci < c.cols; ci++) {
        const colX = bx - width / 2 + CRATE.wall + (ci + .5) * CRATE.col;
        const project = c.items[ci - start];
        // a column without a project shows the back of its first sleeve: plain paper, so it never reads as a project cover
        fillColumn(ctx, { x: colX, floorY, frontZ: frontSlotZ, count: project ? 34 : 38, skip: project ? 2 : 0, jitter: .004, backFirst: project ? 0 : 1 });
        if (!project) continue;
        const rec = createRecord({ project, index: recordIndex++, quality: ctx.quality, materials: m, edgeMaterial: ctx.edgeMaterial, paperNormal: ctx.paperNormal });
        // baked shop: the record takes the crate's baked light while it stands in it (cover face exposed, back pressed on the stack)
        ctx.baked?.patchVolumeMaterial(rec.frontMat, { exposed: [1, 0] });
        ctx.baked?.patchVolumeMaterial(rec.backMat, { exposed: [0, 0] });
        const g = rec.group;
        g.position.set(colX, floorY + .018 + (SLEEVE.size / 2) * Math.cos(LEAN), frontSlotZ);
        g.rotation.x = -LEAN;
        g.userData.home = { parent: ctx.scene, position: g.position.clone(), quaternion: g.quaternion.clone(), scale: g.scale.clone() };
        g.userData.pick = { kind: "project", id: project.id };
        ctx.scene.add(g);
        out.records.push(rec);
        ctx.pickRoots.push(g);
      }
      // the category card: taped on the crate front over the front board and the rack beam (row 1: under the covers, never over them),
      // or a divider tab standing behind the front records (row 2: its top shows above them)
      const it = atlas.item("cat:" + c.cat.id);
      if (def.tabAbove) placeTab(ctx, atlas, "cat:" + c.cat.id, { x: bx + (rand() - .5) * .04, floorY, frontZ: frontSlotZ, slot: 1, w: it.w, h: it.h, above: def.tabAbove, tilt: (rand() - .5) * .025 });
      else ctx.batcher.add(atlasPlane(it.w, it.h, it.cell), atlas.material, [bx, def.rackTop + CRATE.front - it.h / 2 - .003, z1 + .005], [-.04, 0, (rand() - .5) * .02], { cast: false });
    });
  });
  // ---- tail: filler crates continuing toward the back at row-2 height, same column pattern
  const T = ISLAND.tail;
  for (let r = 0; r < T.rows; r++) {
    const z1 = T.frontZ - r * (T.depth + T.rowGap), z0 = z1 - T.depth, cz = (z0 + z1) / 2;
    rack(ctx, { x0: ISLAND.cx - plan.span / 2 - .01, x1: ISLAND.cx + plan.span / 2 + .01, z0, z1, top: T.rackTop, lower: ISLAND.lowerShelf });
    lowerCrates(ctx, atlas, { x0: ISLAND.cx - plan.span / 2 + .03, x1: ISLAND.cx + plan.span / 2 - .03, z0: z0 + .04, z1: z1 - .04, y: ISLAND.lowerShelf + .012, seed: 11 + r });
    plan.widths.forEach((width, i) => {
      const bx = plan.xs[i];
      crate(ctx, { x: bx, y: T.rackTop, z: cz, width, depth: T.depth, front: CRATE.frontFiller });
      const floorY = T.rackTop + CRATE.floor, frontSlotZ = z1 - CRATE.wall - .025;
      const cols = plan.pattern[i];
      for (let ci = 0; ci < cols; ci++) fillColumn(ctx, { x: bx - width / 2 + CRATE.wall + (ci + .5) * CRATE.col, floorY, frontZ: frontSlotZ, count: 40 + Math.floor(rand() * 6) });
      // one or two hand-lettered dividers per crate
      const tabs = 1 + (rand() < .5 ? 1 : 0);
      for (let k = 0; k < tabs; k++) {
        const ti = Math.floor(rand() * FILLER_TABS.length), it = atlas.item("tab" + ti);
        const ci = Math.floor(rand() * cols);
        const x = bx - width / 2 + CRATE.wall + (ci + .5) * CRATE.col + (rand() - .5) * .08;
        placeTab(ctx, atlas, "tab" + ti, { x, floorY, frontZ: frontSlotZ, slot: 4 + k * 12 + Math.floor(rand() * 8) + .5, w: it.w, h: it.h, above: .055, tilt: (rand() - .5) * .06 });
      }
    });
  }
  if (!ctx.baked) addContactShadow(ctx, { x: ISLAND.cx, z: (ISLAND.head[0].frontZ + ISLAND.backZ) / 2, width: plan.span + .5, depth: ISLAND.head[0].frontZ - ISLAND.backZ + .5, opacity: .42 });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Wall runs: crates on racks along the side walls, LP ledges above
// ---------------------------------------------------------------------------------------------
function buildWallRuns(ctx, atlas) {
  const m = ctx.materials, B = ctx.batcher;
  const rand = rng(31);
  const cells = ctx.assets.decor.cells;
  let cardIndex = 0, tapeIndex = 0, starIndex = 0;
  for (const run of [WALL_RUNS.left, WALL_RUNS.right]) {
    const s = run.side, nx = -s;                           // nx: wall normal (into the room)
    const wallX = s < 0 ? ROOM.x0 : ROOM.x1;
    const x0 = s < 0 ? wallX + .012 : wallX - .012 - WALL_UNIT.depth, x1 = x0 + WALL_UNIT.depth;
    const ux = (x0 + x1) / 2;
    rack(ctx, { x0, x1, z0: run.z0, z1: run.z1, top: WALL_UNIT.rackTop, lower: WALL_UNIT.lowerShelf });
    lowerCrates(ctx, atlas, { x0: x0 + .03, x1: x1 - .03, z0: run.z0 + .04, z1: run.z1 - .04, y: WALL_UNIT.lowerShelf + .012, alongX: false, seed: s < 0 ? 3 : 4 });
    const step = WALL_UNIT.crateDepth + WALL_UNIT.crateGap;
    const n = Math.floor((run.z1 - run.z0 + WALL_UNIT.crateGap) / step);
    const used = n * step - WALL_UNIT.crateGap, startZ = run.z1 - (run.z1 - run.z0 - used) / 2;
    const width = WALL_UNIT.depth - .03;
    for (let i = 0; i < n; i++) {
      const z1 = startZ - i * step, cz = z1 - WALL_UNIT.crateDepth / 2;
      crate(ctx, { x: ux, y: WALL_UNIT.rackTop, z: cz, width, depth: WALL_UNIT.crateDepth, front: CRATE.frontFiller });
      const floorY = WALL_UNIT.rackTop + CRATE.floor, frontSlotZ = z1 - CRATE.wall - .025;
      for (let ci = 0; ci < 2; ci++) fillColumn(ctx, { x: ux - width / 2 + CRATE.wall + (ci + .5) * CRATE.col, floorY, frontZ: frontSlotZ, count: 36 + Math.floor(rand() * 6) });
      const ti = Math.floor(rand() * FILLER_TABS.length), it = atlas.item("tab" + ti);
      placeTab(ctx, atlas, "tab" + ti, { x: ux + (rand() - .5) * .3, floorY, frontZ: frontSlotZ, slot: 5 + Math.floor(rand() * 14) + .5, w: it.w, h: it.h, above: .055, tilt: (rand() - .5) * .06 });
      // a hand-written shop card taped to every other crate front
      if (i % 2 === 0) {
        const card = atlas.item("card" + (cardIndex++ % SHOP_CARDS.length));
        B.add(atlasPlane(card.w * .78, card.h * .78, card.cell), atlas.material, [ux + (rand() - .5) * .12, WALL_UNIT.rackTop + CRATE.frontFiller - card.h * .3, z1 + .004], [-.05, 0, (rand() - .5) * .06], { cast: false });
      } else {
        // the other crates get a price note on masking tape (the first six tape labels are crate prices)
        const tape = atlas.item("tape" + (tapeIndex++ % 6));
        B.add(atlasPlane(tape.w, tape.h, tape.cell), atlas.material, [ux - .08 + (rand() - .5) * .08, WALL_UNIT.rackTop + CRATE.frontFiller - tape.h * .55, z1 + .005], [-.05, 0, (rand() - .5) * .08], { cast: false });
      }
      // and a day-glo price star on the front corner, toward the aisle
      const star = atlas.item("price" + (starIndex++ % PRICE_STARS.length));
      B.add(atlasPlane(star.w * .9, star.h * .9, star.cell), atlas.material, [ux + nx * (width / 2 - .07), WALL_UNIT.rackTop + CRATE.frontFiller - .035, z1 + .0065], [-.05, 0, rand() * PI], { cast: false });
    }
    // LP ledges: warm wood shelf + lip on small brackets, records displayed face-out leaning on the wall
    const len = run.z1 - run.z0, cz = (run.z0 + run.z1) / 2;
    for (const y of ctx.baked ? [] : run.ledges) {
      B.box(LEDGE.depth, .022, len, m.oak, [wallX + nx * LEDGE.depth / 2, y, cz], ZERO, { bevel: .003, grain: "z", tile: .9 });
      B.box(.012, LEDGE.lip, len, m.oak, [wallX + nx * (LEDGE.depth - .006), y + LEDGE.lip / 2, cz], ZERO, { bevel: .002, grain: "z", tile: .9 });
      for (let z = run.z0 + .2; z < run.z1; z += 1.15) B.box(.05, .045, .012, m.blackMetal, [wallX + nx * .026, y - .033, z], ZERO, { bevel: 0, cast: false });
      const count = Math.floor(len / .335);
      const pitch = len / count;
      const tilt = .09;
      let gap = false;
      for (let k = 0; k < count; k++) {
        if (!gap && k > 0 && rand() < .04) { gap = true; continue; }   // a record out for a listen now and then (never two side by side)
        gap = false;
        const z = run.z0 + (k + .5) * pitch + (rand() - .5) * .01;
        const cell = cells[Math.floor(rand() * cells.length)];
        const bottom = wallX + nx * (LEDGE.depth - .02);
        rand();   // (was a 20 % chance of a mirrored cover: mirrored lettering read as a bug; the draw is kept so the sequence stays put)
        ctx.batchDecor(atlasPlane(SLEEVE.size, SLEEVE.size, cell), [bottom - nx * (SLEEVE.size / 2) * Math.sin(tilt), y + .011 + (SLEEVE.size / 2) * Math.cos(tilt), z], [-tilt, nx > 0 ? PI / 2 : -PI / 2, (rand() - .5) * .015]);
      }
    }
  }
}

// Framed gold / platinum records and vinyl-record clocks over the ledges (positions avoid the interactive prints of furniture.js)
function buildWallArt(ctx, atlas) {
  const B = ctx.batcher, back = ctx.materials.lacquerInk || ctx.materials.paintedInk;
  const place = (key, wall, along, y, scale = 1) => {
    const it = atlas.item(key), w = it.w * scale, h = it.h * scale;
    const round = key.startsWith("clock");
    if (wall === "back") {
      if (!round) B.box(w, h, .02, back, [along, y, ROOM.zBack + .012], ZERO, { bevel: .004, cast: false });
      B.add(atlasPlane(w, h, it.cell), atlas.material, [along, y, ROOM.zBack + (round ? .012 : .024)], ZERO, { cast: false });
      return;
    }
    const s = wall === "left" ? -1 : 1, wallX = s < 0 ? ROOM.x0 : ROOM.x1, nx = -s;
    if (!round) B.box(.02, h, w, back, [wallX + nx * .012, y, along], ZERO, { bevel: .004, cast: false });
    B.add(atlasPlane(w, h, it.cell), atlas.material, [wallX + nx * (round ? .012 : .024), y, along], [0, nx > 0 ? PI / 2 : -PI / 2, 0], { cast: false });
  };
  // left wall (above the two ledges; the interactive prints hang at z -1.9 and -.35)
  place("gold0", "left", 1.55, 2.62); place("clock0", "left", .72, 2.55); place("gold1", "left", -1.12, 2.62); place("gold2", "left", -2.5, 2.6);
  // right wall (above the three ledges)
  place("gold3", "right", -1.65, 2.83, .85); place("clock1", "right", -.85, 2.82, .9); place("gold0", "right", -.05, 2.83, .85);
  // back wall: a clock between the posters on the left
  place("clock1", "back", -2.55, 2.42, .9);
}
