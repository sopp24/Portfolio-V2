// Small building blocks shared by the furniture / props builders.
import * as THREE from "three";
import { createCanvas, textureFrom, roundRectPath } from "./util.js";
import { drawSignBoard, FONT } from "./artwork.js";

// A localized canvas texture: `draw(lang)` returns a canvas. Re-rendered on language change.
export function localizedTexture(ctx, draw, options = {}) {
  const texture = textureFrom(draw(ctx.lang), { srgb: true, repeat: false, anisotropy: ctx.quality.anisotropy, ...options });
  ctx.localized.push({ texture, draw });
  return texture;
}

// Painted board sign (plane) — either fixed text or a function of language.
// `unlit: true` makes it a self-lit panel (MeshBasicMaterial, colours exactly as painted): the shop's lavender sky fill and IBL wash every lit
// colour toward pastel, which dropped aisle-sign contrast far below its canvas value. `gain` scales the panel so paper-white lettering does not
// clip into the bloom.
export function addSign(ctx, { text, draw = null, width = 1, height = .25, position, rotationY = 0, rotationX = 0, bg, fg, border, sub, font, emissive = 0, unlit = false, gain = .92, parent = null }) {
  const drawer = draw || ((lang) => drawSignBoard(typeof text === "function" ? text(lang) : text, {
    width: Math.round(width * 1024), height: Math.round(height * 1024), bg, fg, border, font, sub: typeof sub === "function" ? sub(lang) : sub
  }));
  const texture = localizedTexture(ctx, drawer);
  const material = unlit
    ? new THREE.MeshBasicMaterial({ map: texture, color: new THREE.Color(gain, gain, gain), name: "signUnlit" })
    : new THREE.MeshStandardMaterial({ map: texture, roughness: .88, metalness: 0, envMapIntensity: .35, emissive: emissive ? new THREE.Color(0xffffff) : new THREE.Color(0), emissiveMap: emissive ? texture : null, emissiveIntensity: emissive });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  mesh.position.set(...position);
  mesh.rotation.set(rotationX, rotationY, 0, "YXZ");
  mesh.castShadow = false;
  (parent || ctx.scene).add(mesh);
  ctx.owned.push(material);
  return mesh;
}

// Soft contact-shadow decal lying on a horizontal surface (alpha-blended black quad).
let decalTexture = null;
export function addContactShadow(ctx, { x, y = .004, z, width, depth, opacity = .5, rotationY = 0 }) {
  if (!decalTexture) {
    const c = createCanvas(128);
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, "rgba(0,0,0,1)"); grad.addColorStop(.55, "rgba(0,0,0,.55)"); grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    decalTexture = textureFrom(c, { srgb: false, repeat: false, mipmaps: false });
  }
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, map: decalTexture, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
  mesh.rotation.set(-Math.PI / 2, 0, rotationY);
  mesh.position.set(x, y, z);
  mesh.renderOrder = 1;
  ctx.scene.add(mesh);
  ctx.owned.push(mat);
  return mesh;
}

// Wooden record bin (open-top crate) added to the batcher. Local origin = bottom centre; opening faces +z.
export function addBin(ctx, { x, y, z, width = 1.18, depth = .5, rotY = 0, frontHeight = .1, sideHeight = .27, backHeight = .3, material = null }) {
  const B = ctx.batcher, wood = material || ctx.materials.oak;
  const t = .02;
  const place = (lx, ly, lz) => {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    return [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  };
  const rot = [0, rotY, 0];
  B.box(width, t, depth, wood, place(0, t / 2, 0), rot, { bevel: .004 });
  B.box(width, frontHeight, t, wood, place(0, frontHeight / 2, depth / 2 - t / 2), rot, { bevel: .004 });
  B.box(width, backHeight, t, wood, place(0, backHeight / 2, -depth / 2 + t / 2), rot, { bevel: .004 });
  for (const sx of [-1, 1]) B.box(t, sideHeight, depth - t * 2, wood, place(sx * (width / 2 - t / 2), sideHeight / 2, 0), rot, { bevel: .004 });
  return { inner: { floor: y + t, front: z + depth / 2 - t, width: width - t * 2 } };
}
export { FONT };

// A stock crate in the day palette (flat lacquer body, ink tape over the top seam and down one face, a paper label with a
// wide-display wordmark). It replaces the realistic v1 cardboard: colour blocking, not texture noise.
// `face` = the yaw (relative to the box) of the labelled face. `paint` = one of coral | sun | cyan | mint | violet | sky | ink.
const CRATE_PAINT = { coral: ["lacquerCoral", "paintedCoral"], sun: ["lacquerSun", "paintedSun"], cyan: ["lacquerCyan", "paintedCyan"], mint: ["lacquerMint", "paintedMint"], violet: ["lacquerViolet", "paintedViolet"], ink: ["lacquerInk", "paintedInk"], sky: ["lacquerCyan", "paintedCyan"] };
export function addCardboardBox(ctx, w, h, d, position, rotY = 0, face = 0, paint = "sun") {
  const B = ctx.batcher, m = ctx.materials;
  if (!ctx.boxKit) {
    const c = createCanvas(256, 160);
    const g = c.getContext("2d");
    g.fillStyle = "#FFF6E3"; g.fillRect(0, 0, 256, 160);
    g.fillStyle = "#12162B"; g.fillRect(0, 0, 256, 12);
    g.fillStyle = "#FF5B4A"; g.fillRect(0, 148, 86, 12); g.fillStyle = "#FFC83D"; g.fillRect(86, 148, 86, 12); g.fillStyle = "#19D5E8"; g.fillRect(172, 148, 84, 12);
    g.textBaseline = "middle"; g.textAlign = "left";
    g.fillStyle = "#12162B"; g.font = `900 44px ${FONT.display}`; g.fillText("SIDE A", 16, 58);
    g.font = `700 20px ${FONT.mono}`; g.fillText("STOCK 0042 · 33⅓", 16, 100);
    g.fillStyle = "#FF5B4A"; roundRectPath(g, 188, 34, 56, 56, 12); g.fill();
    g.fillStyle = "#FFF6E3"; g.beginPath(); g.moveTo(216, 42); g.lineTo(236, 66); g.lineTo(224, 66); g.lineTo(224, 84); g.lineTo(208, 84); g.lineTo(208, 66); g.lineTo(196, 66); g.closePath(); g.fill();
    const label = textureFrom(c, { srgb: true, repeat: false, anisotropy: ctx.quality.anisotropy });
    const labelMat = new THREE.MeshStandardMaterial({ map: label, roughness: .6, envMapIntensity: .5, name: "boxLabel" });
    const tapeMat = new THREE.MeshStandardMaterial({ color: 0x1b2145, roughness: .35, metalness: 0, envMapIntensity: .8, name: "tape" });
    ctx.owned.push(labelMat, tapeMat, label);
    ctx.boxKit = { labelMat, tapeMat, labelGeo: new THREE.PlaneGeometry(1, .625), stripGeo: new THREE.BoxGeometry(1, 1, 1) };
  }
  const { labelMat, tapeMat, labelGeo, stripGeo } = ctx.boxKit;
  const [lacquerKey, paintedKey] = CRATE_PAINT[paint] || CRATE_PAINT.sun;
  B.box(w, h, d, m[lacquerKey] || m[paintedKey] || m.painted, position, [0, rotY, 0], { bevel: .012, tile: .5 });
  const at = (x, y, z, yaw = 0) => {
    const a = rotY + yaw, ox = x * Math.cos(rotY) + z * Math.sin(rotY), oz = -x * Math.sin(rotY) + z * Math.cos(rotY);
    return { pos: [position[0] + ox, position[1] + y, position[2] + oz], rot: [0, a, 0] };
  };
  const top = at(0, h / 2 + .0016, 0);
  B.add(stripGeo, tapeMat, top.pos, top.rot, { cast: false, scale: [w * .15, .0032, d + .004] });
  // the labelled face: half-extent depends on whether it is a long or a short side
  const half = Math.abs(Math.cos(face)) * d / 2 + Math.abs(Math.sin(face)) * w / 2;
  const fx = Math.sin(face), fz = Math.cos(face);
  const label = at(fx * (half + .0026) + fz * w * .2, -h * .02, fz * (half + .0026) - fx * w * .2, face);
  B.add(labelGeo, labelMat, label.pos, label.rot, { cast: false, scale: [Math.min(w, d) * .62, Math.min(w, d) * .62, 1] });
}
