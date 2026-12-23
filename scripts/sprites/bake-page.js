// The sprite bake, browser side: loads a character, poses it for every frame of its sheet (scripts/sprites/frames.js), draws each frame
// with the illustration renderer (illustrate.js) and packs the frames into webp atlases + one JSON per character and tier.
import * as THREE from "three";
import { loadCharacter } from "../../src/scene/character.js";
import { createIllustrator, crop } from "./illustrate.js";
import { CAST } from "./frames.js";

const BASE = "../../assets/characters/";
let renderer = null;
function getRenderer() {
  if (renderer) return renderer;
  const canvas = document.getElementById("c");
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  return renderer;
}

const loaded = new Map();
async function setup(id) {
  if (loaded.has(id)) return loaded.get(id);
  const spec = CAST[id];
  const c = await loadCharacter(spec.model || id, { lod: spec.lod || "hi", base: BASE, merge: false, outline: false, quality: "high" });
  const ill = createIllustrator(getRenderer(), c, spec.illustrate || {});
  for (const p of spec.props?.(THREE) || []) ill.addProp(p.mesh, p.bone);
  const ctx = { c, ill, spec };
  loaded.set(id, ctx);
  return ctx;
}

// the frame list of a character: [{ name, view, pose, face, variants, hi }]
function frameList(spec) {
  const out = [];
  for (const f of spec.frames) for (const view of f.views) out.push({ ...f, view, name: `${f.pose.name}@${view}` });
  return out;
}

/** Bakes one frame (preview / debugging): returns the frame record with its canvas. */
export async function previewFrame(id, poseName, view, { ppm = null, hi = false } = {}) {
  const { c, ill, spec } = await setup(id);
  const f = spec.frames.find((x) => x.pose.name === poseName) || spec.frames[0];
  spec.apply(c, f.pose, view, THREE);
  const r = ill.frame(view, ppm || (hi ? spec.hiPpm : spec.ppm), { face: f.face, variants: f.variants, cropY: hi ? spec.bustY : null, ss: hi ? 2 : spec.ss });
  show(r);
  return { w: r.w, h: r.h, rect: r.rect, patches: Object.keys(r.patches), url: r.canvas.toDataURL("image/png") };
}

function show(r) {
  const out = document.getElementById("out");
  const wrap = document.createElement("div");
  wrap.appendChild(r.canvas);
  for (const [name, p] of Object.entries(r.patches)) { const t = document.createElement("div"); t.textContent = name; t.appendChild(p.canvas); wrap.appendChild(t); }
  out.appendChild(wrap);
}

// ------------------------------------------------------------------------------------------------ packing
// Shelf packing (tallest first) into one atlas of width `maxW`; returns the atlas canvas and each item's position.
function pack(items, maxW = 2048, pad = 2) {
  // try a few widths, keep the smallest atlas
  let best = null;
  for (const w of [1024, 1280, 1536, 1792, 2048].filter((w) => w <= maxW && items.every((it) => it.canvas.width + 2 * pad <= w))) {
    const r = shelf(items, w, pad);
    if (!best || r.W * r.H < best.W * best.H) best = { ...r, w };
  }
  return draw(items, shelf(items, best ? best.w : maxW, pad), pad);
}
function shelf(items, maxW, pad) {
  const sorted = items.slice().sort((a, b) => b.canvas.height - a.canvas.height || b.canvas.width - a.canvas.width);
  let x = pad, y = pad, rowH = 0, W = 0;
  for (const it of sorted) {
    const w = it.canvas.width, h = it.canvas.height;
    if (x + w + pad > maxW) { x = pad; y += rowH + pad; rowH = 0; }
    it.x = x; it.y = y; x += w + pad; rowH = Math.max(rowH, h); W = Math.max(W, x);
  }
  const H = y + rowH + pad;
  return { W: Math.ceil(W / 4) * 4, H: Math.ceil(H / 4) * 4 };
}
function draw(items, size) {
  const cv = document.createElement("canvas"); cv.width = size.W; cv.height = size.H;
  const g = cv.getContext("2d");
  for (const it of items) {
    g.drawImage(it.canvas, it.x, it.y);
    // bleed the border pixels into the padding (no seams under bilinear filtering)
    g.drawImage(it.canvas, 0, 0, it.canvas.width, 1, it.x, it.y - 1, it.canvas.width, 1);
    g.drawImage(it.canvas, 0, it.canvas.height - 1, it.canvas.width, 1, it.x, it.y + it.canvas.height, it.canvas.width, 1);
    g.drawImage(it.canvas, 0, 0, 1, it.canvas.height, it.x - 1, it.y, 1, it.canvas.height);
    g.drawImage(it.canvas, it.canvas.width - 1, 0, 1, it.canvas.height, it.x + it.canvas.width, it.y, 1, it.canvas.height);
  }
  return cv;
}

function scaled(canvas, k) {
  const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(canvas.width * k)); cv.height = Math.max(1, Math.round(canvas.height * k));
  const g = cv.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(canvas, 0, 0, cv.width, cv.height);
  return cv;
}

/**
 * Bakes the whole sheet of a character. Returns { json, files: { name: dataURL } } for the tiers: "" (medium / high) and ".low" (half size).
 * opts: { quality (webp 0..1), preview (also show the frames on the page) }.
 */
export async function bakeCharacter(id, { quality = 0.8, preview = false } = {}) {
  const { c, spec } = await setup(id);
  const t0 = performance.now();
  const frames = [];
  for (const f of frameList(spec)) {
    spec.apply(c, f.pose, f.view, THREE);
    const r = (await setup(id)).ill.frame(f.view, spec.ppm, { face: f.face, variants: f.variants, ss: spec.ss });
    r.name = f.name; r.pose = f.pose.name; r.loop = f.pose.loop || null;
    // phase 22: `late: true` drawings go to a second atlas (<id><tier>.late.webp) that the runtime loads after the visitor is in the shop
    r.late = !!f.late;
    // the hi bust: `hi: true` (every view of the frame) or a list of views
    if (spec.hiPpm && (f.hi === true || (Array.isArray(f.hi) && f.hi.includes(f.view)))) {
      const hr = (await setup(id)).ill.frame(f.view, spec.hiPpm, { face: f.face, variants: f.variants, ss: 2, cropY: spec.bustY });
      r.hi = hr;
    }
    frames.push(r);
    if (preview) show(r);
  }
  const out = { files: {}, json: null };
  const cell = (it) => [it.x, it.y, it.canvas.width, it.canvas.height];
  // the hi busts (the chat close-up): one atlas shared by every tier, loaded only when the camera comes close
  const hiItems = [];
  for (const r of frames) if (r.hi) {
    r.hi.item = { canvas: r.hi.canvas }; hiItems.push(r.hi.item);
    for (const p of Object.values(r.hi.patches)) { p.item = { canvas: p.canvas }; hiItems.push(p.item); }
  }
  const hiAtlas = hiItems.length ? pack(hiItems, 2048) : null;
  if (hiAtlas) out.files[`${id}.hi.webp`] = hiAtlas.toDataURL("image/webp", quality);
  // the low tier's bust: the same atlas at half size (same layout, every cell halved)
  const hiAtlasLow = hiAtlas ? scaled(hiAtlas, 0.5) : null;
  // the low tier is encoded a little harder (its budget is ~500 KB for the whole cast)
  // phase 10: -0.2 (was -0.14), room for the talk and 3/4 drawings; phase 12: -0.25 (the larger heads and the deeper shadow tone)
  const lowQuality = Math.max(0.5, quality - (spec.lowQualityDrop ?? 0.25));
  if (hiAtlasLow) out.files[`${id}.hi.low.webp`] = hiAtlasLow.toDataURL("image/webp", lowQuality);
  for (const tier of ["", ".low"]) {
    // the low tier's scale: half size, or the sheet's own `lowScale` (phase 10: the street walkers, only ever seen from afar)
    const k = tier ? spec.lowScale || 0.5 : 1;
    const items = [], lateItems = [];
    for (const r of frames) {
      const list = r.late ? lateItems : items;
      r[tier + "item"] = { canvas: k === 1 ? r.canvas : scaled(r.canvas, k) };
      list.push(r[tier + "item"]);
      for (const p of Object.values(r.patches)) { p[tier + "item"] = { canvas: k === 1 ? p.canvas : scaled(p.canvas, k) }; list.push(p[tier + "item"]); }
    }
    const atlas = pack(items, spec.atlasW || 2048);
    out.files[`${id}${tier}.webp`] = atlas.toDataURL("image/webp", tier ? lowQuality : quality);
    const late = lateItems.length ? pack(lateItems, spec.atlasW || 2048) : null;
    if (late) out.files[`${id}${tier}.late.webp`] = late.toDataURL("image/webp", tier ? lowQuality : quality);
    const json = {
      id, version: 1, ppm: spec.ppm * k, atlas: `${id}${tier}.webp`, size: [atlas.width, atlas.height],
      lateAtlas: late ? `${id}${tier}.late.webp` : undefined, lateSize: late ? [late.width, late.height] : undefined,
      hiAtlas: hiAtlas ? `${id}.hi${tier}.webp` : null, hiSize: hiAtlas ? (tier ? [hiAtlasLow.width, hiAtlasLow.height] : [hiAtlas.width, hiAtlas.height]) : null,
      hiPpm: hiAtlas ? spec.hiPpm * k : null,
      views: spec.views, side: spec.side,
      frames: frames.map((r) => {
        const it = r[tier + "item"];
        const fr = {
          pose: r.pose, loop: r.loop || undefined, view: r.view, rect: r.rect.map((v) => +v.toFixed(4)), cell: cell(it), late: r.late ? 1 : undefined,
          patches: Object.fromEntries(Object.entries(r.patches).map(([n, p]) => [n, { px: [p.x, p.y, p.w, p.h].map((v) => +(v * k).toFixed(2)), cell: cell(p[tier + "item"]) }]))
        };
        if (r.hi) {
          const half = (c) => c.map((v) => +(v * k).toFixed(2));
          fr.hi = {
            rect: r.hi.rect.map((v) => +v.toFixed(4)), cell: half(cell(r.hi.item)),
            patches: Object.fromEntries(Object.entries(r.hi.patches).map(([n, p]) => [n, { px: half([p.x, p.y, p.w, p.h]), cell: half(cell(p.item)) }]))
          };
        }
        return fr;
      })
    };
    out.files[`${id}${tier}.json`] = "data:application/json," + encodeURIComponent(JSON.stringify(json));
    if (!tier) out.json = json;
    if (preview) { const d = document.createElement("div"); d.appendChild(atlas); document.getElementById("out").appendChild(d); }
  }
  out.ms = Math.round(performance.now() - t0);
  return out;
}

export { crop };
