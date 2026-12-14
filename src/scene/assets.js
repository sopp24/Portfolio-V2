// Builds the shared artwork atlases (decor covers, posters, stickers) and exposes UV helpers.
import * as THREE from "three";
import { drawDecorAtlas, drawPosterAtlas, drawStickerAtlas, drawAppCase, ensureFonts, tex, projectTheme, PALETTE } from "./artwork.js";
import { textureFrom } from "./util.js";

export async function buildAssets(quality, applications, onStep = () => {}, lang = "fr") {
  await ensureFonts();
  onStep("fonts");
  const decor = drawDecorAtlas(quality.id === "low" ? 256 : 512);
  const decorTexture = textureFrom(decor.canvas, { srgb: true, repeat: false, anisotropy: quality.anisotropy });
  onStep("covers");
  const posterSize = quality.id === "low" ? [256, 360] : [512, 720];
  const poster = drawPosterAtlas(...posterSize, 4, 3, lang);
  const posterTexture = textureFrom(poster.canvas, { srgb: true, repeat: false, anisotropy: quality.anisotropy });
  onStep("posters");
  const sticker = drawStickerAtlas(quality.id === "low" ? 128 : 256);
  const stickerTexture = textureFrom(sticker.canvas, { srgb: true, repeat: false, anisotropy: quality.anisotropy });
  onStep("stickers");
  return {
    decor: { ...decor, texture: decorTexture },
    // the posters' décor notices are localized: world.js registers `redraw` with the other localized textures
    poster: { ...poster, texture: posterTexture, redraw: (l) => drawPosterAtlas(...posterSize, 4, 3, l).canvas },
    sticker: { ...sticker, texture: stickerTexture },
    applications
  };
}

// Plane geometry whose UVs are remapped to an atlas cell (cell: {u0,v0,u1,v1}).
const planeCache = new Map();
export function atlasPlane(width, height, cell, flipU = false) {
  const key = [width, height, cell.u0, cell.v0, cell.u1, cell.v1, flipU].join("|");
  let g = planeCache.get(key);
  if (g) return g;
  g = new THREE.PlaneGeometry(width, height);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    uv.setXY(i, cell.u0 + (flipU ? 1 - u : u) * (cell.u1 - cell.u0), cell.v0 + v * (cell.v1 - cell.v0));
  }
  planeCache.set(key, g);
  return g;
}

export { drawAppCase, tex, projectTheme, PALETTE };
