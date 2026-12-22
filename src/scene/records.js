// The vinyl assets: a physically-built record (phase 14: a rigid sleeve with a painted spine, the disc inside sliding out of its open edge),
// and instanced "filler" sleeves that make the bins feel full without hundreds of draw calls.
import * as THREE from "three";
import { rng, createCanvas, textureFrom, noiseField, grayCanvas, canvasFromImageData, normalFromHeight, mixHex, addGrain } from "./util.js";
import { drawProjectCover, drawProjectBack, projectTheme, FONT } from "./artwork.js";
import { labelOf } from "./layout.js";
import { CATEGORIES } from "../data/projects.js";

// size: the square sleeve; depth: the rigid sleeve's thickness, cardboard and the disc inside (phase 14: one rigid sleeve, no gatefold);
// slide: how far the disc comes out of the open edge, as a fraction of the size (enough to show the whole label).
export const SLEEVE = { size: .314, depth: .0058, disc: .3048 / 2, slide: .68 };

// A box whose faces are listed as 6 materials [+x, -x, +y, -y, +z, -z]. Consecutive faces that share a material become ONE draw
// group (a sleeve = edge x4 + front + back is 3 draws instead of 6; a record is 12 of them).
export function boxMesh(w, h, d, faceMats) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uniq = [...new Set(faceMats)];
  geo.clearGroups();
  let start = 0;
  for (let i = 1; i <= 6; i++) {
    if (i === 6 || faceMats[i] !== faceMats[start]) { geo.addGroup(start * 6, (i - start) * 6, uniq.indexOf(faceMats[start])); start = i; }
  }
  return new THREE.Mesh(geo, uniq);
}
const RING = Math.PI * 2;

// ---------------------------------------------------------------------------------------------
// Vinyl grooves: concentric micro-rings as normal + roughness maps (shared by every disc)
// ---------------------------------------------------------------------------------------------
let grooveSet = null;
export function getGrooveSet(quality) {
  if (grooveSet) return grooveSet;
  const size = quality.id === "low" ? 512 : 1024;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const noise = noiseField(size, 40, 3);
  const c = size / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot(x - c, y - c) / c; // 0..1 across the disc diameter
    const i = y * size + x;
    // lead-in, three "tracks" with brighter lanes between, run-out
    const groove = Math.sin(r * 620) * .5 + .5;
    const lane = (r > .39 && r < .43) || (r > .6 && r < .625) || (r > .8 && r < .82) ? 1 : 0;
    height[i] = groove * (lane ? .08 : .55) + (noise[i] - .5) * .08;
    rough[i] = .3 + (lane ? .12 : 0) + (noise[i] - .5) * .1 + groove * .08;
  }
  const normal = textureFrom(canvasFromImageData(normalFromHeight(height, size, 1.4), size), { srgb: false, repeat: false, anisotropy: 4 });
  const roughness = textureFrom(grayCanvas(rough, size), { srgb: false, repeat: false, anisotropy: 4 });
  grooveSet = { normal, roughness };
  return grooveSet;
}

// Phase 12: the painted glint of a disc (a vinyl face drawn as a CircleGeometry in its local xy plane): two soft wedges of light across
// the grooves, at right angles to the viewer's direction in the disc's plane (so they stay put while the disc spins, like the highlight
// a background painter puts on a record), instead of a CG reflection. The disc's clearcoat is turned down to a hint.
export function paintedDiscGlint(material, radius, strength = .2) {
  if (!material || material.userData.discGlint) return material;
  material.userData.discGlint = true;
  if (material.clearcoat) material.clearcoat *= .35;
  material.envMapIntensity = (material.envMapIntensity ?? 1) * .5;
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.uniforms.uDiscR = { value: radius };
    shader.uniforms.uDiscGlint = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vDiscP;\nvarying vec2 vDiscCam;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvDiscP = position.xy;\nvDiscCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xy;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vDiscP;\nvarying vec2 vDiscCam;\nuniform float uDiscR, uDiscGlint;")
      .replace("#include <opaque_fragment>", `
        {
          vec2 dp = vDiscP / uDiscR;
          float dr = length(dp);
          vec2 axis = length(vDiscCam) > 1e-3 ? normalize(vec2(-vDiscCam.y, vDiscCam.x)) : vec2(.7071, -.7071);
          float a = abs(dot(dp / max(dr, 1e-4), axis));
          float wedge = smoothstep(.88, .985, a) * smoothstep(.36, .46, dr) * (1. - smoothstep(.86, .97, dr));
          outgoingLight += vec3(1., .95, .86) * wedge * uDiscGlint;
        }
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey() : "") + "|discGlint";
  material.needsUpdate = true;
  return material;
}

function discMaterials(quality, materials) {
  const grooves = getGrooveSet(quality);
  const face = new THREE.MeshPhysicalMaterial({
    color: 0x090909, roughness: 1, metalness: .2, clearcoat: .6, clearcoatRoughness: .12,
    normalMap: grooves.normal, normalScale: new THREE.Vector2(.7, .7), roughnessMap: grooves.roughness,
    envMapIntensity: 1.1, name: "discFace"
  });
  if ("anisotropy" in face) face.anisotropy = .8;
  paintedDiscGlint(face, SLEEVE.disc);
  return { face, rim: materials.vinyl };
}

const lum = (hex) => { const v = parseInt(String(hex).replace("#", "").slice(0, 6), 16); return (((v >> 16) & 255) * .2126 + ((v >> 8) & 255) * .7152 + (v & 255) * .0722) / 255; };
const shortTitle = (project) => {
  const t = String((project.title && project.title.fr) || project.id);
  return t.split(/\s+[—–-]\s+/)[0].toUpperCase();
};

// The centre label, in the project's own colours (artwork.js projectTheme): a gouache field, a ring in the accent, the short title, the
// catalogue line; painted, not printed: soft uneven rings and paper grain. 512 px: the label reads in the visitor's hands.
function labelTexture(project, index) {
  const size = 512, c = createCanvas(size), g = c.getContext("2d"), m = size / 2;
  const [main, accent, dark] = projectTheme(project);
  const rand = rng(index * 31 + 7);
  const disc = (r, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(m, m, r, 0, RING); g.fill(); };
  disc(m, main);
  // gouache: a few translucent strokes of a lighter and a darker tone of the field
  for (let i = 0; i < 14; i++) {
    g.strokeStyle = i % 2 ? mixHex(main, "#fff6e3", .16) : mixHex(main, dark, .14);
    g.globalAlpha = .18 + rand() * .12; g.lineWidth = 14 + rand() * 20; g.lineCap = "round";
    const a0 = rand() * RING, r = m * (.35 + rand() * .55);
    g.beginPath(); g.arc(m + (rand() - .5) * 6, m + (rand() - .5) * 6, r, a0, a0 + .6 + rand() * 1.4); g.stroke();
  }
  g.globalAlpha = 1;
  // accent ring (hand-drawn: two passes slightly off-centre)
  g.strokeStyle = accent; g.lineWidth = 13;
  for (const o of [0, 1]) { g.beginPath(); g.arc(m + o * 1.5, m - o, m * .84 - o * 2, 0, RING); g.stroke(); }
  g.strokeStyle = dark; g.globalAlpha = .55; g.lineWidth = 3; g.beginPath(); g.arc(m, m, m * .955, 0, RING); g.stroke(); g.globalAlpha = 1;
  const ink = lum(main) > .58 ? dark : "#fff6e3";
  g.fillStyle = ink; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `900 34px ${FONT.display}`;
  g.fillText("SIDE A", m, m - 118);
  let title = shortTitle(project);
  let px = 46;
  g.font = `900 ${px}px ${FONT.display}`;
  while (px > 20 && g.measureText(title).width > size * .7) { px -= 2; g.font = `900 ${px}px ${FONT.display}`; }
  if (g.measureText(title).width > size * .7) title = title.slice(0, 16) + "…";
  g.fillText(title, m, m + 74);
  g.font = `700 19px ${FONT.mono}`;
  g.fillText(`CAT. ${String(index + 1).padStart(3, "0")} · 33⅓`, m, m + 122);
  g.font = `700 16px ${FONT.mono}`;
  g.fillText(project.year ? String(project.year) : "SIDE A RECORDS", m, m + 152);
  // spindle: a small accent ring and the hole
  disc(26, accent); disc(10, "#141016");
  addGrain(c, .035, index + 101);
  const t = textureFrom(c, { srgb: true, repeat: false });
  t.userData.crisp = true;
  return t;
}

// The two side edges of the rigid sleeve, in one narrow strip texture (64 x 1024; the box's +x / -x faces are remapped onto its two
// halves): left half the SPINE (the project's colour, its title lettered along it), right half the OPEN EDGE (gouache cardboard, the
// dark slit of the opening, a lighter rubbed rim). Painted, with grain.
function edgeStripTexture(project, index) {
  const W = 64, H = 1024, c = createCanvas(W, H), g = c.getContext("2d");
  const [main, accent, dark] = projectTheme(project);
  const rand = rng(index * 17 + 3);
  // spine
  g.fillStyle = dark; g.fillRect(0, 0, W / 2, H);
  g.fillStyle = mixHex(dark, main, .35); g.fillRect(3, 0, W / 2 - 6, H);
  g.fillStyle = accent; g.fillRect(3, H - 96, W / 2 - 6, 64);
  g.save();
  g.translate(W / 4, H / 2); g.rotate(-Math.PI / 2);
  g.fillStyle = lum(mixHex(dark, main, .35)) > .55 ? dark : "#fff6e3";
  g.textAlign = "center"; g.textBaseline = "middle";
  let px = 20; const title = `${shortTitle(project)}  ·  SIDE A ${String(index + 1).padStart(3, "0")}`;
  g.font = `900 ${px}px ${FONT.display}`;
  while (px > 11 && g.measureText(title).width > H * .74) { px -= 1; g.font = `900 ${px}px ${FONT.display}`; }
  g.fillText(title, -40, 1);
  g.restore();
  // open edge: cardboard, the slit, rubbed rims
  g.fillStyle = "#d9c9a6"; g.fillRect(W / 2, 0, W / 2, H);
  for (let y = 0; y < H; y += 6) { g.fillStyle = `rgba(${rand() < .5 ? "255,246,227" : "120,92,60"},${.05 + rand() * .07})`; g.fillRect(W / 2, y, W / 2, 3 + rand() * 6); }
  g.fillStyle = "#3a2a24"; g.fillRect(W / 2 + 12, 10, 8, H - 20);
  g.fillStyle = "rgba(30,20,24,.35)"; g.fillRect(W / 2 + 10, 10, 12, H - 20);
  g.fillStyle = "rgba(255,246,227,.55)"; g.fillRect(W / 2, 0, 3, H); g.fillRect(W - 3, 0, 3, H);
  addGrain(c, .05, index + 77);
  return textureFrom(c, { srgb: true, repeat: false, anisotropy: 4 });
}

// Phase 14: the handling wear of a sleeve that has lived in a crate (gouache-soft, on top of artwork.js's print finish): rubbed edges and
// corners, a faint ring where the disc presses, a couple of tiny dents. Kept to the margins so the cover itself stays crisp.
export function sleeveWear(canvas, seed = 1, strength = 1) {
  const g = canvas.getContext("2d"), { width: w, height: h } = canvas;
  const rand = rng(seed * 7 + 1), k = w / 1024;
  g.save();
  // rubbed edges: short pale strokes hugging the four sides
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < 26; i++) {
      const along = rand(), len = (30 + rand() * 110) * k, depth = (1.5 + rand() * 4.5) * k;
      g.fillStyle = `rgba(255,248,232,${(.08 + rand() * .16) * strength})`;
      if (side === 0) g.fillRect(along * w, 0, len, depth);
      else if (side === 1) g.fillRect(along * w, h - depth, len, depth);
      else if (side === 2) g.fillRect(0, along * h, depth, len);
      else g.fillRect(w - depth, along * h, depth, len);
    }
  }
  // corners: soft rounded rub
  for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h]]) {
    const r = (22 + rand() * 26) * k, grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, `rgba(255,248,232,${.42 * strength})`); grad.addColorStop(1, "rgba(255,248,232,0)");
    g.fillStyle = grad; g.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  // ring wear: a broken pale circle
  g.strokeStyle = `rgba(255,250,240,${.05 * strength})`; g.lineWidth = 16 * k;
  for (let i = 0; i < 5; i++) { const a = rand() * RING; g.beginPath(); g.arc(w / 2, h / 2, w * .465, a, a + .5 + rand() * .7); g.stroke(); }
  // two small dents on the open (right) edge
  for (let i = 0; i < 2; i++) {
    const y = (.2 + rand() * .6) * h;
    g.fillStyle = `rgba(40,28,30,${.16 * strength})`; g.fillRect(w - 5 * k, y, 5 * k, (3 + rand() * 4) * k);
  }
  g.restore();
  return canvas;
}

// UVs of the box's +x (open edge) and -x (spine) faces onto the two halves of the edge strip
function remapEdgeUVs(geometry) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < 8; i++) uv.setX(i, (i < 4 ? .5 : 0) + uv.getX(i) * .5);
  uv.needsUpdate = true;
}

// ---------------------------------------------------------------------------------------------
// A single physical record (phase 14): a RIGID sleeve (front, back, painted spine, open edge, cardboard top and bottom) with the disc
// inside; facing +z, spine on the left (-x), opening on the right (+x) where `disc` slides out. 4 draws in a bin (edges, cardboard,
// front, back); the disc (5) only while it is out.
// ---------------------------------------------------------------------------------------------
export function createRecord({ project, index, quality, materials, edgeMaterial, paperNormal, kind = "project" }) {
  const { size: S, depth: D, disc: R } = SLEEVE;
  const group = new THREE.Group();
  group.name = "record:" + project.id;

  const frontCanvas = sleeveWear(drawProjectCover(project, index, quality.coverSize), index + 1);
  const frontTexture = textureFrom(frontCanvas, { srgb: true, repeat: false, anisotropy: quality.anisotropy });

  // Final artwork hook: set `project.cover.front` (image URL) to replace the generated provisional sleeve.
  if (project.cover && project.cover.front) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { frontTexture.image = img; frontTexture.needsUpdate = true; };
    img.onerror = () => console.warn("Cover image failed to load:", project.cover.front);
    img.src = project.cover.front;
  }

  const makeFace = (map, name) => new THREE.MeshPhysicalMaterial({
    map, roughness: .62, metalness: 0, clearcoat: .14, clearcoatRoughness: .4, normalMap: paperNormal || null,
    normalScale: new THREE.Vector2(.3, .3), envMapIntensity: .7, name
  });
  const frontMat = makeFace(frontTexture, "sleeveFace");
  const backMat = new THREE.MeshStandardMaterial({ color: 0xe9dfc8, roughness: .8, normalMap: paperNormal || null, normalScale: new THREE.Vector2(.3, .3), name: "sleeveBack" });
  const stripMat = new THREE.MeshStandardMaterial({ map: edgeStripTexture(project, index), roughness: .82, name: "sleeveSpine" });
  const edge = edgeMaterial;

  // in hand the printed faces are lit like paper under a lamp (interaction.js raises `emissive`; the maps are bound from the start so the
  // program never changes when a record is taken); the verso's small print samples a sharper mip
  frontMat.emissiveMap = frontTexture; frontMat.emissive.setRGB(0, 0, 0);
  backMat.emissive.setRGB(0, 0, 0);
  sharperMap(backMat);
  const sleeve = boxMesh(S, S, D, [stripMat, stripMat, edge, edge, frontMat, backMat]);
  remapEdgeUVs(sleeve.geometry);
  sleeve.castShadow = true; sleeve.receiveShadow = true;
  sleeve.name = "sleeve";
  group.add(sleeve);

  // the disc, inside the sleeve (hidden until it slides out)
  const discGroup = new THREE.Group();
  const dm = discMaterials(quality, materials);
  const faceGeo = new THREE.CircleGeometry(R, 96);
  const faceA = new THREE.Mesh(faceGeo, dm.face);
  faceA.position.z = .0006;
  const faceB = new THREE.Mesh(faceGeo, dm.face);
  faceB.rotation.y = Math.PI; faceB.position.z = -.0006;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(R, R, .0012, 96, 1, true), dm.rim);
  rim.rotation.x = Math.PI / 2;
  const labelMat = new THREE.MeshStandardMaterial({ map: labelTexture(project, index), roughness: .78, name: "discLabel" });
  const label = new THREE.Mesh(new THREE.CircleGeometry(.05, 48), labelMat);
  label.position.z = .00075;
  const labelB = label.clone(); labelB.rotation.y = Math.PI; labelB.position.z = -.00075;
  discGroup.add(faceA, faceB, rim, label, labelB);
  discGroup.traverse((o) => { o.castShadow = o !== label && o !== labelB; });
  group.add(discGroup);

  const state = {
    kind, project, index, group, sleeve, disc: discGroup, frontMat, backMat, stripMat,
    detailLang: null, detailCache: new Map(), hiBack: null, frontTexture, labelMat, discHome: discGroup.position.clone()
  };
  group.userData.record = state;
  group.userData.kind = kind;
  group.userData.projectId = project.id;
  setRecordInterior(state, false);
  return state;
}

// Draw-call diet: the disc (5 draws) is only drawn while it is out of its sleeve.
export function setRecordInterior(record, on) {
  record.disc.visible = !!on;
}

// The verso of a record in a language, built once per language (artwork.js drawProjectBack, phase 15: the title, a short summary and a
// few labelled rows, large enough to read in hand without zooming; the full notes are the HTML liner panel — from src/data only).
// the crate it stands in (its first category), by the label on the crate's card
function crateOf(project, lang) {
  const c = CATEGORIES.find((k) => k.id === project.categories?.[0]);
  return c ? labelOf(c, lang) : "";
}
export function ensureRecordDetail(record, lang, quality) {
  if (record.detailLang === lang) return;
  let back = record.detailCache.get(lang);
  if (!back) {
    const size = quality.id === "low" ? 768 : 1024;
    back = textureFrom(drawProjectBack(record.project, lang, record.index, size, { crate: crateOf(record.project, lang) }), { srgb: true, repeat: false, anisotropy: quality.anisotropy });
    if (record.project.cover && record.project.cover.back) {
      const img = new Image(); img.crossOrigin = "anonymous";
      img.onload = () => { back.image = img; back.needsUpdate = true; };
      img.src = record.project.cover.back;
    }
    record.detailCache.set(lang, back);
  }
  if (!record.hiBack || record.hiBack.lang !== lang) setBackMap(record, back);
  record.detailLang = lang;
}
function setBackMap(record, map) {
  const m = record.backMat;
  m.map = map; m.emissiveMap = map; m.color.set(0xd9d3c6); m.needsUpdate = true;   // just under white: lit paper never clips
}
// small print on a square seen whole: a mip one level sharper than the default choice (text reads; nothing shimmers at that size)
function sharperMap(material) {
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", "#ifdef USE_MAP\n\tdiffuseColor *= texture2D( map, vMapUv, -0.9 );\n#endif");
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey() : "") + "|sharpMap";
}

// Phase 14: the record in the visitor's hands gets a sharper verso (2048 px; 1536 on the light tier) so its small print reads when it is
// held close or zoomed; dropped (and freed) when it goes back in its bin.
// Phase 16: on a small screen (a phone: the sleeve in hand is ~330 css px wide) the verso in hand is laid out with larger rows and fewer
// words (`large`: rows >= 46 px of 1024, two skills), so they read at about 14-15 css px instead of ~10 even on the light tier at 1x.
export const smallScreen = () => Math.min(globalThis.innerWidth || 1280, globalThis.innerHeight || 720) < 600;
export function ensureRecordHiBack(record, lang, quality) {
  if (record.project.cover && record.project.cover.back) return;      // a supplied image is used as it is
  const large = smallScreen();
  if (record.hiBack && record.hiBack.lang === lang && record.hiBack.large === large) return;
  dropRecordHiBack(record);
  const size = quality.id === "low" ? 1536 : 2048;
  const texture = textureFrom(drawProjectBack(record.project, lang, record.index, size, { crate: crateOf(record.project, lang), large }), { srgb: true, repeat: false, anisotropy: quality.anisotropy });
  record.hiBack = { lang, large, texture };
  setBackMap(record, texture);
}
export function dropRecordHiBack(record) {
  if (!record.hiBack) return;
  const { texture } = record.hiBack;
  record.hiBack = null;
  const back = record.detailLang && record.detailCache.get(record.detailLang);
  if (back) setBackMap(record, back);
  texture.dispose();
}

export function disposeRecord(record) {
  record.frontTexture.dispose();
  record.labelMat.map?.dispose();
  record.stripMat.map?.dispose();
  dropRecordHiBack(record);
  for (const back of record.detailCache.values()) back.dispose();
}

// ---------------------------------------------------------------------------------------------
// Slot shadows (phase 14): the soft contact shadow a record in a crate throws on the sleeve standing behind it (the strip of that sleeve
// that shows above it), fading while the record is out of its slot. All the records' quads in ONE mesh (one draw, vertex alpha).
// ---------------------------------------------------------------------------------------------
export function createSlotShadows(records, { behind = .0185, rise = .065, opacity = .42 } = {}) {
  const list = records.filter((r) => r.group.userData.home && r.kind === "project");
  const S = SLEEVE.size;
  const n = list.length;
  const position = new Float32Array(n * 4 * 3), color = new Float32Array(n * 4 * 4), index = [];
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  list.forEach((rec, i) => {
    const home = rec.group.userData.home;
    m.compose(home.position, home.quaternion, home.scale);
    // a quad on the sleeve behind, from a little under the record's top edge up the strip that shows above it
    const y0 = S / 2 - .02, y1 = S / 2 + rise, x = S / 2 * 1.02;
    [[-x, y0], [x, y0], [x, y1], [-x, y1]].forEach(([qx, qy], k) => {
      v.set(qx, qy, -behind).applyMatrix4(m);
      position.set([v.x, v.y, v.z], (i * 4 + k) * 3);
      color.set([.11, .09, .16, k < 2 ? opacity : 0], (i * 4 + k) * 4);   // cool shadow tone, strongest along the record's top edge
    });
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  const colorAttr = new THREE.BufferAttribute(color, 4);
  geometry.setAttribute("color", colorAttr);
  geometry.setIndex(index);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, name: "slotShadow" });
  material.polygonOffset = true; material.polygonOffsetFactor = -1; material.polygonOffsetUnits = -2;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "slot-shadows"; mesh.renderOrder = 2; mesh.frustumCulled = false;
  mesh.userData.noPick = true;
  const level = new Float32Array(n).fill(1);
  return {
    mesh,
    // 1 = the record in its slot, 0 = out
    set(record, value) {
      const i = list.indexOf(record);
      if (i < 0 || Math.abs(level[i] - value) < .002) return;
      level[i] = value;
      colorAttr.setW(i * 4, opacity * value); colorAttr.setW(i * 4 + 1, opacity * value);
      colorAttr.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); }
  };
}

// ---------------------------------------------------------------------------------------------
// Instanced filler sleeves with per-instance atlas cell
// ---------------------------------------------------------------------------------------------
export function createFillerSystem({ decorAtlas, quality, edgeMaterial, capacity = 1300 }) {
  const { size: S } = SLEEVE;
  const geometry = new THREE.BoxGeometry(S, S, .0032);
  const uvAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  // per sleeve: is its +z / -z face exposed (front of the first sleeve of a column, back of the last)? Read by the baked light volume's
  // crevice term (shop.js patchVolumeMaterial): the faces pressed against a neighbour only show their top edge.
  const exposedAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  const faceMat = new THREE.MeshStandardMaterial({ map: decorAtlas.texture, roughness: .62, metalness: 0, envMapIntensity: .7, name: "fillerFace" });
  faceMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 instanceUV;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = instanceUV.xy + vMapUv * instanceUV.zw;\n#endif");
  };
  faceMat.customProgramCacheKey = () => "fillerFace";
  // plain back paper: a warm mid grey (a light cream read as glowing blocks in the baked shop, seen from behind the crates)
  const back = new THREE.MeshStandardMaterial({ color: 0xb3a892, roughness: .9, name: "fillerBack" });
  const mesh = new THREE.InstancedMesh(geometry, [edgeMaterial, edgeMaterial, edgeMaterial, edgeMaterial, faceMat, back], capacity);
  mesh.geometry.setAttribute("instanceUV", uvAttr);
  mesh.geometry.setAttribute("instanceExposed", exposedAttr);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.count = 0;
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  const rand = rng(1234);
  let n = 0;

  // Add a row of records standing in a bin. `origin` is the world position of the first slot
  // (bottom of the sleeves at origin.y); records pack along the bin's local -z (rotated by rotY)
  // and lean backwards by `lean` radians.
  const rotation = new THREE.Quaternion();
  const local = new THREE.Vector3();
  // backFirst: the first N sleeves stand back to front (plain back paper toward the visitor), e.g. the front of a crate column that holds
  // no project, so it never passes for a clickable project record
  const rows = [];
  function addRow(parent, { origin, rotY = 0, width = S, count, lean = .16, pitch = .0105, skip = 0, jitter = .004, backFirst = 0 }) {
    rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    const row = { start: n, count: 0, x: origin[0], z: origin[2], rotY, skip };
    for (let i = 0; i < count; i++) {
      if (n >= capacity) { console.warn("Filler sleeves: capacity reached, some records are not drawn."); break; }
      const cell = decorAtlas.cells[Math.floor(rand() * decorAtlas.cells.length)];
      const flip = rand() < .5;
      uvAttr.setXYZW(n, flip ? cell.u1 : cell.u0, cell.v0, flip ? cell.u0 - cell.u1 : cell.u1 - cell.u0, cell.v1 - cell.v0);
      const first = i === 0 && skip === 0 ? 1 : 0, last = i === count - 1 ? 1 : 0, reversed = i < backFirst;
      exposedAttr.setXY(n, reversed ? last : first, reversed ? first : last);
      const l = lean + (rand() - .5) * .05 + (i > count * .6 ? (i - count * .6) * .006 : 0);
      local.set((rand() - .5) * jitter, S / 2 * Math.cos(l) + (rand() - .5) * .006, -(i + skip) * pitch).applyQuaternion(rotation);
      dummy.position.set(origin[0] + local.x, origin[1] + local.y, origin[2] + local.z);
      dummy.quaternion.copy(rotation);
      dummy.rotateX(-l);
      dummy.rotateY((rand() - .5) * .03 + (i < backFirst ? Math.PI : 0));
      dummy.scale.set(width / S, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix);
      n++; row.count++;
    }
    rows.push(row);
    mesh.count = n;
    uvAttr.needsUpdate = true;
    exposedAttr.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    if (!mesh.parent) parent.add(mesh);
  }
  // Phase 14: the sleeves standing right behind a record that is pulled out (or put back) part a little: dragged up by the friction, pushed
  // back by the fingers, then they drop and settle with a small bounce (a damped spring per sleeve). Only the few instances concerned are
  // rewritten (an update range), and only while they move.
  function findColumn(x, z, tolerance = .05) {
    let best = null, bestD = tolerance;
    for (const row of rows) {
      if (!row.skip || !row.count) continue;
      const d = Math.hypot(row.x - x, row.z - z);
      if (d < bestD) { bestD = d; best = row; }
    }
    return best;
  }
  const nm = new THREE.Matrix4(), nr = new THREE.Matrix4(), nt = new THREE.Matrix4(), nAxis = new THREE.Vector3(), nUp = new THREE.Vector3(), nPivot = new THREE.Vector3();
  function createNudge(row, count = 3) {
    const k = Math.min(count, row.count);
    const base = new Float32Array(k * 16), pivots = new Float32Array(k * 3), springs = new Float32Array(k * 4);   // angle, vel, lift, vel
    for (let i = 0; i < k; i++) {
      mesh.getMatrixAt(row.start + i, nm); nm.toArray(base, i * 16);
      nUp.setFromMatrixColumn(nm, 1).normalize();
      nPivot.setFromMatrixPosition(nm).addScaledVector(nUp, -S / 2);
      pivots.set([nPivot.x, nPivot.y, nPivot.z], i * 3);
    }
    nAxis.set(1, 0, 0).applyAxisAngle(nUp.set(0, 1, 0), row.rotY);
    const axis = nAxis.clone();
    let moving = false;
    function write() {
      for (let i = 0; i < k; i++) {
        const angle = springs[i * 4], lift = springs[i * 4 + 2];
        nt.makeTranslation(-pivots[i * 3], -pivots[i * 3 + 1], -pivots[i * 3 + 2]);
        nr.makeRotationAxis(axis, angle).multiply(nt);
        nt.makeTranslation(pivots[i * 3], pivots[i * 3 + 1] + lift, pivots[i * 3 + 2]);
        nm.fromArray(base, i * 16);
        nt.multiply(nr).multiply(nm);
        mesh.setMatrixAt(row.start + i, nt);
      }
      const attr = mesh.instanceMatrix;
      if (attr.clearUpdateRanges) { attr.clearUpdateRanges(); attr.addUpdateRange(row.start * 16, k * 16); }
      attr.needsUpdate = true;
    }
    return {
      // amount: 0 = at rest, 1 = parted as far as they go (the record half out of its slot); dt: the frame time
      update(amount, dt) {
        if (!moving && amount <= 0) return;
        moving = true;
        const h = Math.min(dt, .05);
        let energy = 0;
        for (let i = 0; i < k; i++) {
          const fall = 1 / (1 + i * 1.6);
          const targets = [-.06 * amount * fall, .012 * amount * fall];
          for (let c = 0; c < 2; c++) {
            const j = i * 4 + c * 2;
            const a = (targets[c] - springs[j]) * 210 - springs[j + 1] * 11;
            springs[j + 1] += a * h; springs[j] += springs[j + 1] * h;
            energy += Math.abs(springs[j]) + Math.abs(springs[j + 1]) * .05;
          }
        }
        if (amount <= 0 && energy < 2e-5) {
          springs.fill(0); moving = false;
        }
        write();
      },
      reset() { springs.fill(0); moving = false; write(); },
      get moving() { return moving; }
    };
  }
  const system = { mesh, addRow, findColumn, createNudge, get count() { return n; } };
  fillerSystems.length = 0;          // one shop at a time: the latest system is the live one (interaction.js looks the columns up here)
  fillerSystems.push(system);
  return system;
}
export const fillerSystems = [];

export { RING, mixHex };
