// The baked shop: the static environment (room shell, ceiling and beams, track rails, crates and stands, ledges, counter, shelves, sofa,
// back window...) built and light-baked in Blender by scripts/blender/build_shop.py, loaded here from assets/shop/:
//   shop.glb   geometry (meshopt-compressed by gltfpack), one mesh per material, TEXCOORD_1 = lightmap atlas; empties "anchor:<name>"
//              (where the dynamic, procedural objects go) and "collider:<name>" (2D walking boxes), with their values in glTF extras
//   shop.json  material table, lightmap files + scale, the same anchors / colliders
//   lightmap-2k.webp / lightmap-1k.webp   srgb(irradiance / scale)
//   tex/*.webp tiling CC0 textures (assets/shop/CREDITS.md), *-512 variants for the low tier; interior-ph.webp:
//              the interior maps' 128 px placeholders (see placeholderTextures)
//   lightmap-ext.webp (-512)              the exterior atlas: the storefront, the building's facade, the pavement and the street, baked
//              with daylight (sun + physical sky); materials with `lightmap: "ext"` (not dimmed with the shop lights)
//   light-volume.webp                     the light of the crates on a 3D grid (scripts/blender/volume.py): the filler sleeves and the
//              project records standing in the crates take their diffuse light from it (patchVolumeMaterial), so they sit in the bake
//   tex/sky.webp                          the sky backdrop (Blender's physical sky + drawn clouds, the sky of the bake)
// Lightmapped materials take their diffuse light from the lightmap only: the shader drops the image-based diffuse and the real-time
// lights' diffuse term (both are already in the bake), and keeps their SPECULAR (track spots glinting on the sealed floor, the room probe
// reflected by wood and leather). Dynamic objects (apps, characters) are lit by the probe captured from this shop + a few spots.
import * as THREE from "three";
import { GLTFLoader, MeshoptDecoder } from "three-addons";
import { makeNeonMaterial } from "./materials.js";
import { NEON } from "./room.js";
import { createCanvas } from "./util.js";
import { FONT } from "./artwork.js";
import { installCourtyard } from "./courtyard.js";
import { CLOUD_SHADOW } from "./sky.js";
import { BACK_WINDOW, ROOM } from "./layout.js";
import { shopFiles, shopManifest, takeEarly, glbUrl } from "./prefetch.js";
import { sealSlits } from "./set-core.js";

const BASE = new URL("../../assets/shop/", import.meta.url);

// Painted light, cel light ("playable animated film", ART_DIRECTION.md section 11): the baked irradiance goes through
// a painter's ramp before it lights the albedo. Its value (relative to a fully lit texel, `ref` = the lightmap intensity, so the ramp
// follows the shop-lights dimmer) is compressed (uPaintGamma) and pulled toward three soft bands, like cel animation over a painted
// background: SHADOW (cool violet-blue), HALF (the track spots' and the bounce's light, neutral-warm) and LIT (the golden sun patches,
// warm). The band edges are soft smoothsteps (no posterisation banding), and part of the continuous gradient is kept inside each band
// (uPaintBands < 1). The deepest shade gets a cool wash (no dead blacks). The hue of the bake (golden sun, violet sky fill) is kept.
// Shared by the lightmapped materials and the light volume of the records, so the sleeves sit in the same painted light.
const paintSet = ({ cool, half, warm, lift, bands, gamma, t, v, soft }) => ({
  uPaintCool: { value: new THREE.Color(...cool) }, uPaintHalf: { value: new THREE.Color(...half) }, uPaintWarm: { value: new THREE.Color(...warm) },
  uPaintLift: { value: lift }, uPaintBands: { value: bands }, uPaintGamma: { value: gamma },
  uPaintT: { value: new THREE.Vector2(...t) }, uPaintV: { value: new THREE.Vector3(...v) }, uPaintSoft: { value: soft }
});
export const PAINT_LIGHT = {
  interior: paintSet({ cool: [.82, .86, 1.22], half: [1.03, 1.0, .96], warm: [1.14, 1.0, .8], lift: .03, bands: .78, gamma: 1, t: [.07, .16], v: [.13, .25, .68], soft: .025 }),
  exterior: paintSet({ cool: [.84, .88, 1.2], half: [1.03, 1.0, .96], warm: [1.08, 1.0, .88], lift: .02, bands: .55, gamma: 1, t: [.09, .3], v: [.1, .2, .6], soft: .03 }),
  // the light volume (records and sleeves in the crates, which move with the hand): no cel bands, the same warm light / cool
  // (teal-violet) shade tint over the continuous light, with wide transitions, so a moving sleeve never steps from band to band
  volume: paintSet({ cool: [.84, .93, 1.12], half: [1.04, 1.0, .93], warm: [1.12, 1.0, .82], lift: .03, bands: .12, gamma: 1, t: [.07, .2], v: [.13, .25, .68], soft: .09 })
};
const PAINT_LIGHT_GLSL = /* glsl */`
uniform vec3 uPaintCool;
uniform vec3 uPaintHalf;
uniform vec3 uPaintWarm;
uniform float uPaintLift;
uniform float uPaintBands;
uniform float uPaintGamma;
uniform vec2 uPaintT;
uniform vec3 uPaintV;
uniform float uPaintSoft;
vec3 paintLight( vec3 irr, float ref ) {
  float L = dot( irr, vec3( 0.2126, 0.7152, 0.0722 ) ) / max( ref, 1e-4 );
  float s = pow( max( L, 0.0 ), uPaintGamma );                       // compressed value: the shade opens up
  float kHalf = smoothstep( uPaintT.x - uPaintSoft, uPaintT.x + uPaintSoft, s );
  float kLit = smoothstep( uPaintT.y - uPaintSoft, uPaintT.y + uPaintSoft, s );
  // cel bands, each keeping a little of its own gradient (relative to its threshold) so the planes stay painted, not flat stickers
  float band = mix( mix( uPaintV.x, uPaintV.y, kHalf ), uPaintV.z, kLit );
  float inBand = s - mix( mix( uPaintT.x * 0.6, ( uPaintT.x + uPaintT.y ) * 0.5, kHalf ), uPaintT.y + 0.2, kLit );
  float v = mix( s, max( band + inBand * 0.35, 0.0 ), uPaintBands );
  vec3 tint = mix( mix( uPaintCool, uPaintHalf, kHalf ), uPaintWarm, kLit );
  return irr * ( v / max( L, 1e-4 ) ) * tint + uPaintLift * ref * uPaintCool * ( 1.0 - smoothstep( 0.0, 0.3, v ) );
}`;
// lights_fragment_maps without the IBL diffuse (the bake holds the indirect light), the lightmap through the painted ramp; direct lights
// keep their specular only
const MAPS_NO_IBL_DIFFUSE = THREE.ShaderChunk.lights_fragment_maps
  .replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "")
  .replace("irradiance += lightMapIrradiance;", "irradiance += paintLight( lightMapIrradiance, lightMapIntensity );");
// the shipped lightmaps are PAINTED offline (scripts/blender/paint_light.py: tonal masses, the ramp above with hand-drawn band
// edges, cool shade / warm light, painted bounce, corners, edge highlights, brush dabs). Their texels already hold the painted light
// (stored / headroom, `manifest.lightmap.painted`), so the shader only multiplies: no ramp math per pixel.
const MAPS_PAINTED = THREE.ShaderChunk.lights_fragment_maps.replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "");
// Exterior surfaces (sunLit): the real-time sun casts no shadow in the baked shop, so its glint is kept only where the bake says the sun
// reaches (the daylight atlas is several times brighter in the sun than in the shade).
// a painted glint on window glass (a soft diagonal streak and a thin one, in world space, so it holds still on the pane while
// the camera moves): a background painter's highlight instead of a mirror reflection.
const GLASS_GLINT = /* glsl */`
  {
    float gd = fract( ( vGlintW.x * 0.8 + vGlintW.y * 0.6 ) * 0.45 );
    float gw = smoothstep( 0.09, 0.0, abs( gd - 0.3 ) ) * 0.7 + smoothstep( 0.025, 0.0, abs( gd - 0.42 ) );
    outgoingLight = mix( outgoingLight, vec3( 0.95, 0.93, 0.88 ) * max( 0.35, dot( outgoingLight, vec3( 0.3, 0.59, 0.11 ) ) * 3.0 ), gw * 0.2 );
  }`;
export function patchBakedMaterial(material, { sunLit = false, painted = 0, glint = false } = {}) {
  const lum = painted ? `dot( lightMapTexel.rgb * ${painted.toFixed(4)}, vec3( 0.3, 0.59, 0.11 ) )` : "dot( lightMapTexel.rgb, vec3( 0.3, 0.59, 0.11 ) )";
  material.onBeforeCompile = (shader) => {
    if (!painted) Object.assign(shader.uniforms, sunLit ? PAINT_LIGHT.exterior : PAINT_LIGHT.interior);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + (painted ? "" : PAINT_LIGHT_GLSL))
      .replace("#include <lights_fragment_maps>", painted ? MAPS_PAINTED : MAPS_NO_IBL_DIFFUSE)
      // Cel look: no specular glints from the real-time lights on painted surfaces (only a faint sun sheen outside, where the
      // bake says the sun reaches)
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n\treflectedLight.directDiffuse *= 0.0;" +
        (sunLit ? `\n\treflectedLight.directSpecular *= 0.3 * smoothstep( ${painted ? "0.5, 0.95" : "0.32, 0.75"}, ${lum} );` : "\n\treflectedLight.directSpecular *= 0.0;"));
    // the street under the cumulus: drifting cloud shadows where the bake says the sun reaches (sky.js CLOUD_SHADOW; amount 0 = off)
    if (sunLit) {
      Object.assign(shader.uniforms, CLOUD_SHADOW.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vCloudW;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCloudW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vCloudW;" + CLOUD_SHADOW.glsl)
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse *= cloudTint( cloudShade( vCloudW ) * smoothstep( ${painted ? "0.3, 0.75" : "0.2, 0.55"}, ${lum} ) );`);
    }
    if (glint) {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vGlintW;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlintW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vGlintW;")
        .replace("#include <opaque_fragment>", GLASS_GLINT + "\n#include <opaque_fragment>");
    }
  };
  material.customProgramCacheKey = () => (sunLit ? "bakedLMsunC" : "bakedLM") + (painted ? "P" + painted.toFixed(4) : "") + (glint ? "G" : "");
  material.userData.baked = true;
  return material;
}

// the shop's images are decoded off the main thread (createImageBitmap on the fetched bytes: prefetch.js requested most of them
// already) instead of by an <img> on the main thread at its first upload, inside the first frame. The bitmap keeps the file's orientation
// (glTF's, as `flipY = false` did) and its colour values (no conversion for data maps, as three does for NoColorSpace textures); the shop's
// images are opaque. An <img> stands in where createImageBitmap is missing or refuses (it decodes the same cached bytes).
// (imageOrientation "from-image": the files carry no EXIF rotation, so it is the stored orientation; "none", the same thing here,
// is deprecated in Chromium and reported as such by Lighthouse)
const imageElement = (url) => new Promise((resolve, reject) => {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => resolve(img); img.onerror = () => reject(new Error(`${url}: image failed`));
  img.src = url;
});
async function decodeImage(url, srgb = true, response = null) {
  if (typeof createImageBitmap !== "function") return imageElement(url);
  try {
    const res = await (response || takeEarly(url) || fetch(url));
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const blob = await res.blob();
    return await createImageBitmap(blob, { imageOrientation: "from-image", premultiplyAlpha: "none", colorSpaceConversion: srgb ? "default" : "none" });
  } catch { return imageElement(url); }
}
// a shop texture: the object at once (materials take it and their programs compile before the image is in), its image when decoded
function shopTexture({ srgb = true, anisotropy = 4, channel = 0 } = {}) {
  const t = new THREE.Texture();
  t.flipY = false;                                   // glTF UV convention (the GLB's UVs come from Blender's exporter)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = channel === 1 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  t.channel = channel;
  return t;
}
// fills `t` (shopTexture) with the decoded image of `url`; resolves to the texture
function fillTexture(t, url, srgb) {
  return decodeImage(url, srgb).then((image) => { t.image = image; t.needsUpdate = true; return t; });
}
function loadTexture(url, { srgb = true, anisotropy = 4, channel = 0 } = {}) {
  return fillTexture(shopTexture({ srgb, anisotropy, channel }), url, srgb);
}
// a texture whose image could not be loaded draws as a plain white texel (the material's own colour), as a missing map did before
const blankImage = (fill = "#fff") => { const c = document.createElement("canvas"); c.width = c.height = 1; const g = c.getContext("2d"); g.fillStyle = fill; g.fillRect(0, 0, 1, 1); return c; };

// Covers and posters are painted at runtime (artwork.js atlases). The GLB stores them as quads whose UV0.u = cell index + u (and v in
// glTF orientation): remap each vertex onto the atlas cell.
// Bakes up to Dec 2026 mirrored about one LP-ledge cover in five (a "flip" for variety): mirrored lettering read as a bug. Those quads are
// recognised by their UV winding (opposite to the rest of the mesh) and un-mirrored here, so an older GLB displays correctly too.
function remapAtlasUVs(geometry, atlas) {
  const uv = geometry.attributes.uv;
  if (!uv || !atlas?.cells?.length) return;
  const mirrored = new Uint8Array(uv.count);
  const index = geometry.index;
  if (index) {
    const area = (a, b, c) => (uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a)) - (uv.getX(c) - uv.getX(a)) * (uv.getY(b) - uv.getY(a));
    const signs = [];
    for (let t = 0; t < index.count; t += 3) signs.push(Math.sign(area(index.getX(t), index.getX(t + 1), index.getX(t + 2))));
    const usual = signs.reduce((a, b) => a + b, 0) >= 0 ? 1 : -1;
    signs.forEach((sg, k) => { if (sg && sg !== usual) for (let j = 0; j < 3; j++) mirrored[index.getX(k * 3 + j)] = 1; });
  }
  const arr = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) {
    const x = uv.getX(i), y = uv.getY(i);
    const cellIndex = Math.floor(x + (mirrored[i] ? -1e-6 : 0));
    const cell = atlas.cells[((cellIndex % atlas.cells.length) + atlas.cells.length) % atlas.cells.length];
    const raw = x - cellIndex, fu = mirrored[i] ? 1 - raw : raw, fv = 1 - y;
    arr[i * 2] = cell.u0 + fu * (cell.u1 - cell.u0);
    arr[i * 2 + 1] = cell.v0 + fv * (cell.v1 - cell.v0);
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(arr, 2));
}

// The fascia over the storefront: gilded lettering on the shopfront's green paint, a double gold line, the small print at both ends.
// Painted here (not baked into a file) so it uses the site's display face; the GLB's `x_sign` quad carries it, lit by the exterior bake.
export function drawFascia(width = 2048) {
  const W = width, H = Math.round(width * .0752);     // the board is 7.7 x 0.58 m
  const c = createCanvas(W, H), g = c.getContext("2d");
  g.fillStyle = "#2c4b3c"; g.fillRect(0, 0, W, H);
  const grain = g.createLinearGradient(0, 0, 0, H);
  grain.addColorStop(0, "rgba(255,255,255,.05)"); grain.addColorStop(.5, "rgba(0,0,0,0)"); grain.addColorStop(1, "rgba(0,0,0,.12)");
  g.fillStyle = grain; g.fillRect(0, 0, W, H);
  const gold = (y0, y1) => { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, "#f1d48f"); gr.addColorStop(.45, "#c99a45"); gr.addColorStop(.55, "#b2832f"); gr.addColorStop(1, "#e2bd6c"); return gr; };
  // double line, inset from the brackets that cover the ends of the board
  const ins = W * .045;
  g.strokeStyle = gold(0, H); g.lineWidth = H * .028; g.strokeRect(ins, H * .1, W - ins * 2, H * .8);
  g.lineWidth = H * .01; g.strokeRect(ins + H * .06, H * .16, W - ins * 2 - H * .12, H * .68);
  g.textAlign = "center"; g.textBaseline = "middle";
  const title = "SIDE A RECORDS";
  let px = H * .5;
  g.font = `900 ${px}px ${FONT.display}`;
  while (g.measureText(title).width > W * .6 && px > 10) { px -= 2; g.font = `900 ${px}px ${FONT.display}`; }
  // engraved gilding: a dark offset, then the gold face, then a fine light edge on top
  g.fillStyle = "rgba(10,20,14,.7)"; g.fillText(title, W / 2 + H * .012, H * .53 + H * .016);
  g.fillStyle = gold(H * .28, H * .78); g.fillText(title, W / 2, H * .53);
  g.lineWidth = Math.max(1, H * .006); g.strokeStyle = "rgba(255,240,200,.55)"; g.strokeText(title, W / 2, H * .53);
  const small = (text, x) => {
    let sp = H * .15;
    g.font = `700 ${sp}px ${FONT.ui}`;
    while (g.measureText(text).width > W * .14 && sp > 8) { sp -= 1; g.font = `700 ${sp}px ${FONT.ui}`; }
    g.fillStyle = gold(H * .4, H * .62); g.fillText(text, x, H * .52);
  };
  small("PROJECTS STORE", W * .135); small("ADAM SOPPELSA", W * .865);
  for (const x of [W * .225, W * .775]) { g.fillStyle = gold(H * .45, H * .6); g.beginPath(); g.arc(x, H * .52, H * .035, 0, Math.PI * 2); g.fill(); }
  return c;
}

// ---------------------------------------------------------------------------------------------
// Light volume (scripts/blender/volume.py): irradiance on a 3D grid over the crates, for faces looking toward the entrance (+z) and
// toward the back (-z). Materials patched with patchVolumeMaterial take their diffuse light from it inside the grid (the image-based
// diffuse and the real-time lights' diffuse fade out there; the specular stays, darkened in the crevices) and fall back to the regular
// lighting outside it (a record carried to the camera).
// The crevice term: a sleeve standing in a stack only shows the top of its faces (the neighbours cover the rest); faces flagged as
// exposed (the front of the first sleeve, the back of the last) are lit in full. Fillers carry the flags per instance (instanceExposed),
// records per material (userData.volExposed).
// ---------------------------------------------------------------------------------------------
// The two Data3DTextures exist from the start (their size is in the manifest): the materials patched with them compile and the build goes
// on while the image is still on its way (phase 23); fillVolume writes the texels in once it is decoded.
function createVolumeTextures(def) {
  const [nx, ny, nz] = def.size;
  return [0, 1].map(() => {
    const t = new THREE.Data3DTexture(new Uint16Array(nx * ny * nz * 4), nx, ny, nz);
    t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false; t.unpackAlignment = 1;
    return t;
  });
}
function fillVolume([front, back], image, def) {
  const [nx, ny, nz] = def.size, [cols, rows] = def.tiles;
  const W = cols * nx;
  const c = createCanvas(image.width, image.height), g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  const px = g.getImageData(0, 0, image.width, image.height).data;
  const lut = new Uint16Array(256);
  for (let i = 0; i < 256; i++) { const v = i / 255; lut[i] = THREE.DataUtils.toHalfFloat(v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4)); }
  const one = THREE.DataUtils.toHalfFloat(1);
  [front, back].forEach((t, set) => {
    const data = t.image.data;
    for (let k = 0; k < nz; k++) {
      const cx = (k % cols) * nx, r = Math.floor(k / cols);
      for (let y = 0; y < ny; y++) {
        const row = set * rows * ny + r * ny + (ny - 1 - y);
        for (let x = 0; x < nx; x++) {
          const si = (row * W + cx + x) * 4, di = ((k * ny + y) * nx + x) * 4;
          data[di] = lut[px[si]]; data[di + 1] = lut[px[si + 1]]; data[di + 2] = lut[px[si + 2]]; data[di + 3] = one;
        }
      }
    }
    t.needsUpdate = true;
  });
}

const VOL_VERT_HEAD = /* glsl */`
varying vec3 vVolPos;
varying vec3 vVolLocal;
varying vec3 vVolLocalN;
#ifdef VOL_INSTANCED
attribute vec2 instanceExposed;
varying vec2 vVolExposed;
#endif`;
const VOL_VERT_BODY = /* glsl */`
{
  vec4 volP = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
  volP = instanceMatrix * volP;
  #endif
  vVolPos = ( modelMatrix * volP ).xyz;
  vVolLocal = position;
  vVolLocalN = normal;
  #ifdef VOL_INSTANCED
  vVolExposed = instanceExposed;
  #endif
}`;
const VOL_FRAG_HEAD = /* glsl */`
uniform highp sampler3D volFront;
uniform highp sampler3D volBack;
uniform vec3 volMin;
uniform vec3 volMax;
uniform float volIntensity;
uniform float volCrevice;
uniform vec2 volExposed;
varying vec3 vVolPos;
varying vec3 vVolLocal;
varying vec3 vVolLocalN;
#ifdef VOL_INSTANCED
varying vec2 vVolExposed;
#endif`;
// computed at the top of lights_fragment_maps: volK (how much the volume replaces the regular light), volIrr, volAO
const VOL_FRAG_LIGHT = /* glsl */`
vec3 volUvw = ( vVolPos - volMin ) / ( volMax - volMin );
vec3 volEdge = smoothstep( vec3( 0.0 ), vec3( 0.04 ), volUvw ) * smoothstep( vec3( 1.0 ), vec3( 0.96 ), volUvw );
float volK = volEdge.x * volEdge.y * volEdge.z;
vec3 volWn = inverseTransformDirection( normal, viewMatrix );
float volF = smoothstep( -0.35, 0.35, volWn.z );
vec3 volIrr = mix( texture( volBack, volUvw ).rgb, texture( volFront, volUvw ).rgb, volF ) * volIntensity;
#ifdef VOL_INSTANCED
vec2 volExp = vVolExposed;
#else
vec2 volExp = volExposed;
#endif
float volT = clamp( vVolLocal.y / VOL_SLEEVE + 0.5, 0.0, 1.0 );
float volCrev = mix( volCrevice, 1.0, pow( smoothstep( 0.55, 1.0, volT ), 1.6 ) );
float volAO = volCrev;
if ( vVolLocalN.z > 0.5 ) volAO = mix( volCrev, 1.0, volExp.x );
else if ( vVolLocalN.z < -0.5 ) volAO = mix( volCrev, 1.0, volExp.y );
else if ( vVolLocalN.y > 0.5 ) volAO = 1.0;
irradiance += paintLight( volIrr * volAO, volIntensity ) * volK;
`;

const EXT_INSIDE = 1.0;   // how much brighter the street reads from inside the shop than from the pavement
const MAPS_VOLUME = THREE.ShaderChunk.lights_fragment_maps.replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "iblIrradiance += getIBLIrradiance( geometryNormal ) * ( 1.0 - volK );");

/**
 * every file of the baked shop, in two waves: the manifest, then the GLB and the two lightmaps; once the GLB is in, the light volume,
 * the sky, the placeholders and the street's material textures. It resolves with the first wave (the build needs nothing else); the
 * second fills texture objects that already exist (`texturesReady`). world.js calls it before its CPU-bound setup (materials, sleeve
 * artwork), so the downloads overlap that work, and builds the shop while the second wave arrives. onProgress(f): f = 0..1, the GLB by
 * bytes (most of the payload, 55 %), then every other file as it completes (45 %). Real progress only: 1 means every file has arrived.
 */
// textures of meshes hidden from the start, fetched only if they are ever shown (the plane tree's 3D leaf masses: world.js shows them, and
// loads their texture with loadShopTexture, only when the painted decor atlas fails)
// (DEFERRED_TEXTURES and the file list live in prefetch.js since main.js requests the same images at once)
export function loadShopTexture(name) {
  return loadTexture(new URL(`tex/${name}.${texExt}`, BASE).href, { srgb: true, anisotropy: 1 });
}

// the GLB as shipped gzipped (manifest.glbGzip, scripts/blender/bake.mjs: 454 -> 220 KB on the critical path; GitHub Pages
// does not compress .glb), inflated here with DecompressionStream; browsers without it (Safari < 16.4), or a failed request, load the
// plain GLB. A server that already sent it with Content-Encoding: gzip hands over the inflated bytes: checked by the magic number.
async function fetchGlbBuffer(manifest, onBytes) {
  const read = async (url) => {
    const res = await (takeEarly(url) || fetch(url));   // (prefetch.js started it, normally)
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const total = Number(res.headers.get("content-length")) || 0;
    if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
    const parts = [], reader = res.body.getReader();
    for (let n = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); n += value.length; onBytes(Math.min(1, n / total));
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  };
  const plain = new URL(manifest.glb, BASE).href;
  const url = glbUrl(manifest);
  if (url !== plain) {
    try {
      const bytes = await read(url);
      if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    } catch (error) { console.warn("Gzipped shop geometry unavailable, loading the plain GLB.", error); }
  }
  const bytes = await read(plain);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

// the interior's maps start as 128 px placeholders cut from one sheet (prefetch.js shopFiles: `deferred`, `placeholder`);
// normal and roughness maps start flat (a 1 px canvas: a canvas, not a DataTexture, so the full image can replace it). Same settings as
// loadTexture, so the swap changes nothing but the detail.
function placeholderTexture(image, { srgb, anisotropy }) {
  const t = new THREE.Texture(image);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  if (image) t.needsUpdate = true;
  return t;
}
// the placeholders' texture objects are made at once (flat normal / roughness maps complete; the colour maps empty until the sheet is in:
// fillPlaceholders), so the materials can be made before the sheet has arrived
function placeholderTextures(f, quality, textures) {
  const flat = (rgb) => { const c = document.createElement("canvas"); c.width = c.height = 1; const g = c.getContext("2d"); g.fillStyle = rgb; g.fillRect(0, 0, 1, 1); return c; };
  for (const [name, { srgb, kind }] of f.deferred) {
    const image = kind === "normal" ? flat("rgb(128,128,255)") : kind === "roughness" ? flat("#fff") : null;
    textures.set(name, placeholderTexture(image, { srgb, anisotropy: quality.anisotropy }));
  }
}
async function fillPlaceholders(f, textures) {
  const { url, size, cols, names } = f.placeholder;
  let sheet = null;
  try { sheet = await decodeImage(url); } catch (error) { console.warn("Interior placeholders unavailable.", error); }
  const filled = [];
  for (const [name, { kind }] of f.deferred) {
    if (kind !== "color") continue;
    const t = textures.get(name), i = names.indexOf(name);
    if (!t) continue;
    let image;
    if (sheet && i >= 0) {
      image = document.createElement("canvas"); image.width = image.height = size;
      image.getContext("2d").drawImage(sheet, (i % cols) * size, Math.floor(i / cols) * size, size, size, 0, 0, size, size);
    } else { image = document.createElement("canvas"); image.width = image.height = 1; const g = image.getContext("2d"); g.fillStyle = "#888"; g.fillRect(0, 0, 1, 1); }
    t.image = image; t.needsUpdate = true;
    filled.push(t);
  }
  return filled;
}
// Resolves (once all are decoded) to one swap per map, not applied: world.js applies them one per idle task, each followed by its upload,
// with the frame governor told to skip the frames after it (twelve uploads in one frame read as a slow device and dropped the tier).
// A swap returns the texture it changed.
function loadDeferredTextures(f, textures, quality) {
  if (!f.deferred.size) return Promise.resolve([]);
  return Promise.all([...f.deferred].map(async ([name, { url, srgb }]) => {
    try {
      const image = await decodeImage(url, srgb);
      return () => {
        const t = textures.get(name);
        if (!t) return null;
        t.dispose();                       // (the GPU storage is sized for the placeholder: three re-allocates on the next upload)
        t.image = image; t.anisotropy = quality.anisotropy; t.needsUpdate = true;
        return t;
      };
    } catch (error) { console.warn("shop texture", name, error); return null; }
  })).then((swaps) => swaps.filter(Boolean));
}
let texExt = "webp";   // (manifest textures.ext, read by fetchBakedShop)

export function fetchBakedShop(quality, { onProgress = () => {} } = {}) {
  const low = quality.id === "low";
  const prog = { glb: 0, files: 0, total: 1 };
  const report = () => onProgress(Math.min(1, .55 * prog.glb + .45 * (prog.files / prog.total)));
  const done = (value) => { prog.files++; report(); return value; };
  return (async () => {
    const manifest = await shopManifest();
    const gltfLoader = new GLTFLoader();
    gltfLoader.setMeshoptDecoder(MeshoptDecoder);
    // the files of this tier (prefetch.js, shared with main.js's early requests): textures used by the materials (normal / roughness maps
    // are skipped on the low tier)
    const f = shopFiles(manifest, low);
    texExt = manifest.textures.ext || "jpg";
    const wanted = f.textures;
    prog.total = 3 + (f.sky ? 1 : 0) + (f.placeholder ? 1 : 0) + wanted.size;
    // phase 23: two waves. The geometry and the two lightmaps first (what the build needs, and what decides the materials: a shop
    // without its lightmap is the procedural one); the street's maps, the sky, the light volume and the placeholders once the
    // geometry is in (prefetch.js requests them in the same order). Their texture objects exist from the start: world.js builds the
    // shop while they arrive, and waits for `texturesReady` before the first frame.
    const textures = new Map();
    for (const [name, { srgb }] of wanted) textures.set(name, shopTexture({ srgb, anisotropy: quality.anisotropy }));
    if (f.placeholder) placeholderTextures(f, quality, textures);
    const skyMap = f.sky ? shopTexture({ srgb: true, anisotropy: 1 }) : null;
    const volDef = manifest.volume || null;
    const volume = volDef && f.volume ? createVolumeTextures(volDef) : null;
    const filled = [];   // textures whose image is in, not yet handed to the caller's upload hook (onTexture)
    let onTexture = null;
    const arrived = (t) => { if (!t) return t; if (onTexture) onTexture(t); else filled.push(t); return t; };
    const glbIn = fetchGlbBuffer(manifest, (k) => { prog.glb = k; report(); });
    glbIn.catch(() => {});
    const second = glbIn.catch(() => null).then(() => Promise.all([
      skyMap ? fillTexture(skyMap, f.sky, true).then(arrived, () => { skyMap.image = blankImage("#a9c8e4"); skyMap.needsUpdate = true; }).then(done) : null,
      volume ? decodeImage(f.volume).then((image) => { fillVolume(volume, image, volDef); arrived(volume[0]); arrived(volume[1]); }).then(() => true, () => false).then(done) : done(null),
      ...[...wanted].map(([name, { url, srgb }]) => {
        const t = textures.get(name);
        return fillTexture(t, url, srgb).then(arrived, (error) => { console.warn("shop texture", name, error); t.image = blankImage(); t.needsUpdate = true; }).then(done);
      }),
      f.placeholder ? fillPlaceholders(f, textures).then((list) => { for (const t of list) arrived(t); }).then(done) : null
    ]));
    // the lightmaps' responses are awaited (a missing interior lightmap means the procedural shop; a missing exterior one, the interior
    // lightmap on the street too), their images not: they are decoded and uploaded while the shop is built, like the second wave
    const respond = (url) => { const r = (takeEarly(url) || fetch(url)).then((res) => (res.ok ? res : Promise.reject(new Error(`${url}: HTTP ${res.status}`)))); r.catch(() => {}); return r; };
    const lmRes = respond(f.lightmap), extRes = f.extLightmap ? respond(f.extLightmap) : null;
    const [gltf, lightMap, extLightMap] = await Promise.all([
      Promise.all([glbIn, MeshoptDecoder.ready]).then(([buffer]) => gltfLoader.parseAsync(buffer, BASE.href)).then((v) => { prog.glb = 1; report(); return v; }),
      lmRes.then(() => shopTexture({ srgb: true, anisotropy: 1, channel: 1 })),
      extRes ? extRes.then(() => shopTexture({ srgb: true, anisotropy: 1, channel: 1 }), () => null) : null
    ]);
    // (a lightmap that answered but cannot be decoded: a neutral grey, the shop evenly lit)
    const fillLightmap = (t, url, res) => decodeImage(url, true, res).then((image) => { t.image = image; t.needsUpdate = true; arrived(t); }, () => { t.image = blankImage("#7a7a7a"); t.needsUpdate = true; }).then(done);
    const lightmapsIn = Promise.all([fillLightmap(lightMap, f.lightmap, lmRes), extLightMap ? fillLightmap(extLightMap, f.extLightmap, extRes) : done(null)]);
    // the interior's full maps, requested once the first frame's files are in, swapped into the same texture objects as they arrive
    const volumeOk = volume ? second.then(([, ok]) => ok) : Promise.resolve(false);
    const texturesReady = Promise.all([second, lightmapsIn]).then(() => true);
    const deferredSwaps = texturesReady.then(() => loadDeferredTextures(f, textures, quality));
    return {
      manifest, gltf, lightMap, extLightMap, skyMap, textures, volume, volumeOk, texturesReady, deferredSwaps,
      // the textures that are in, then each one as it arrives (world.js uploads them while the shop is being built)
      onTexture(cb) { onTexture = cb; for (const t of filled.splice(0)) cb(t); }
    };
  })();
}

export async function loadBakedShop(ctx, { files = null, onProgress = () => {} } = {}) {
  const { quality, assets } = ctx;
  const low = quality.id === "low";
  const loaded = await (files || fetchBakedShop(quality, { onProgress }));
  const { manifest, gltf, lightMap, extLightMap, skyMap, textures, deferredSwaps = Promise.resolve([]) } = loaded;
  const extDef = manifest.lightmapExt || null;
  const volDef = manifest.volume || null;
  lightMap.generateMipmaps = true;
  if (skyMap) skyMap.flipY = true;   // (set before its image is in: the upload reads it)

  const LM_BASE = Math.PI * manifest.lightmap.scale;      // three.js: indirect diffuse = lightMap * intensity * albedo / PI
  const EXT_BASE = Math.PI * (extDef?.scale ?? 1) * (extDef?.gain ?? 1);
  // painted atlases store painted light / headroom (the warm lights may exceed the bake's reference)
  const LM_PAINTED = manifest.lightmap.painted?.headroom || 0, EXT_PAINTED = extLightMap && extDef?.painted?.headroom || 0;
  const state = { level: 1, gain: manifest.lightmap.gain ?? 1, inside: 0 };
  const lit = [], emissive = [], neon = [];
  const materials = new Map();
  let fascia = null;
  const fasciaTexture = () => {
    if (fascia) return fascia;
    fascia = new THREE.CanvasTexture(drawFascia(low ? 1024 : 2048));
    fascia.colorSpace = THREE.SRGBColorSpace; fascia.anisotropy = quality.anisotropy; fascia.flipY = false;
    ctx.owned.push(fascia);
    return fascia;
  };
  const makeMaterial = (name) => {
    if (materials.has(name)) return materials.get(name);
    const def = manifest.materials[name] || { color: [.7, .7, .7], roughness: .8 };
    let mat;
    if (def.neon) {
      mat = makeNeonMaterial(name === "neon_cyan" ? NEON.cyan : NEON.coral, def.intensity ?? 3);
      ctx.neonMaterials.push(mat); ctx.owned.push(mat);
      neon.push(mat);
    } else if (def.emissive || def.emissiveMap) {
      mat = new THREE.MeshBasicMaterial({ name, map: textures.get(def.emissiveMap) || null, fog: !!def.fog });
      mat.userData.emissive = new THREE.Color(...(def.emissive || [1, 1, 1]));
      mat.userData.intensity = def.intensity ?? 1;
      mat.userData.ramp = name === "tube" || name === "lens";
      mat.userData.outside = name.startsWith("x_");
      mat.color.copy(mat.userData.emissive).multiplyScalar(mat.userData.intensity);
      emissive.push(mat);
    } else {
      const atlas = def.atlas === "decor" ? assets.decor : def.atlas === "poster" ? assets.poster : null;
      const ext = def.lightmap === "ext" && extLightMap;
      mat = new THREE.MeshStandardMaterial({
        // painted metal reads as a dark or pale paint, not a CG reflector (glass keeps its own values)
        name, color: new THREE.Color(...(def.color || [1, 1, 1])), roughness: def.roughness ?? .8, metalness: (def.metalness ?? 0) * (name.includes("glass") ? 1 : .4),
        map: atlas ? atlas.texture : def.atlas === "sign" ? fasciaTexture() : textures.get(def.map) || null,
        normalMap: textures.get(def.normalMap) || null, roughnessMap: textures.get(def.roughnessMap) || null,
        lightMap: ext ? extLightMap : lightMap, lightMapIntensity: ext ? EXT_BASE : LM_BASE,
        // painted surfaces barely reflect (a hint of sheen on the sealed floor and the glass only)
        envMapIntensity: (def.envMapIntensity ?? (def.reflective ? .9 : .55)) * (def.reflective ? .35 : .22)
      });
      if (mat.normalMap) mat.normalScale.setScalar(def.normalScale ?? .6);
      mat.userData.lightMapGain = def.lightMapGain ?? 1;      // per-material trim of the bake (manifest)
      mat.userData.exterior = !!ext;                          // the daylight atlas: never dimmed with the shop lights
      // glass: its CG reflection turned down, a painted glint instead
      if (name.includes("glass")) mat.envMapIntensity *= .4;
      patchBakedMaterial(mat, { sunLit: !!ext, painted: ext ? EXT_PAINTED : LM_PAINTED, glint: name.includes("glass") });
      lit.push(mat);
    }
    ctx.owned.push(mat);
    materials.set(name, mat);
    return mat;
  };

  const root = gltf.scene;
  root.name = "bakedShop";
  const anchors = new Map();
  const colliders = [];
  const meshes = [];
  root.traverse((o) => {
    const ud = o.userData || {};
    if (ud.anchor) anchors.set(ud.anchor, { position: o.getWorldPosition(new THREE.Vector3()), scale: ud.scale ?? 1, object: o });
    if (ud.collider) colliders.push({ name: ud.collider, x0: ud.x0, z0: ud.z0, x1: ud.x1, z1: ud.z1 });
    if (!o.isMesh) return;
    const name = o.material?.name || "";
    o.material.dispose?.();
    const mat = makeMaterial(name);
    const atlasName = manifest.materials[name]?.atlas;
    if (atlasName === "decor" || atlasName === "poster") remapAtlasUVs(o.geometry, atlasName === "decor" ? assets.decor : assets.poster);
    o.material = mat;
    o.castShadow = false; o.receiveShadow = false;
    o.userData.bakedMaterial = name;
    meshes.push(o);
  });
  root.updateMatrixWorld(true);
  root.traverse((o) => { o.matrixAutoUpdate = false; });
  sealSlits(meshes.filter((o) => o.userData.bakedMaterial === "plaster").map((o) => o.geometry));
  // the view through the back window is a parallax-correct courtyard (courtyard.js: one shader on the backdrop quad, the shop's
  // own textures) instead of the flat painted facade
  const backdrop = meshes.find((o) => o.userData.bakedMaterial === "street");
  if (backdrop) {
    try {
      installCourtyard(backdrop, { window: BACK_WINDOW, zBack: ROOM.zBack, owned: ctx.owned, textures: { facades: textures.get("x-facades"), brick: textures.get("x-brick"), pave: textures.get("x-pave"), sky: skyMap } });
    } catch (error) { console.warn("Courtyard backdrop unavailable.", error); }
  }
  ctx.scene.add(root);
  // manifest values back up the GLB (and are the only source if a future export drops the extras)
  if (!anchors.size) for (const [k, v] of Object.entries(manifest.anchors || {})) anchors.set(k, { position: new THREE.Vector3(v[0], v[1], v[2]), scale: v[3] ?? 1 });
  if (!colliders.length) colliders.push(...(manifest.colliders || []));

  // the light volume of the crates (see createVolumeTextures / fillVolume / patchVolumeMaterial)
  // (its texels arrive with the second wave: fetchBakedShop. If the image fails, the box moves out of the world and the patched
  // materials fall back to the regular light: volK = 0 everywhere)
  let volume = null;
  if (volDef && loaded.volume) {
    const [front, back] = loaded.volume;
    ctx.owned.push(front, back);
    volume = {
      def: volDef,
      uniforms: {
        volFront: { value: front }, volBack: { value: back },
        volMin: { value: new THREE.Vector3(...volDef.min) }, volMax: { value: new THREE.Vector3(...volDef.max) },
        volIntensity: { value: LM_BASE }, volCrevice: { value: .14 }
      }
    };
    loaded.volumeOk.then((ok) => {
      if (ok) return;
      console.warn("Light volume unavailable.");
      volume.uniforms.volMin.value.setScalar(1e5); volume.uniforms.volMax.value.setScalar(1e5 + 1);
    });
  }
  const apply = () => {
    const k = state.level;
    // closed shop: daylight only (about a quarter of the bake), lights on: the full bake
    // the street seen from inside reads brighter than the shop (daylight), like the eye adapted to the interior (world.js eye adaptation)
    const out = 1 + EXT_INSIDE * state.inside;
    for (const m of lit) m.lightMapIntensity = m.userData.exterior ? EXT_BASE * (EXT_PAINTED || 1) * (m.userData.lightMapGain ?? 1) * out : LM_BASE * (LM_PAINTED || 1) * (m.userData.lightMapGain ?? 1) * state.gain * (.26 + .74 * k);
    if (volume) volume.uniforms.volIntensity.value = LM_BASE * state.gain * (.26 + .74 * k);
    for (const m of emissive) {
      const on = m.userData.ramp ? .05 + .95 * k : m.userData.outside ? out : 1;
      m.color.copy(m.userData.emissive).multiplyScalar(m.userData.intensity * on);
    }
  };
  apply();
  return {
    root, meshes, anchors, colliders, manifest, materials, lightMap,
    deferredSwaps,   // resolves to the swaps that put the interior's full maps in place of their placeholders (world.js)
    // resolves once the second wave is in (the street's maps, the sky, the light volume, the placeholders: the first frame waits for it);
    // onTexture(cb): cb(texture) for each of them that is in, then for each one as it arrives (world.js uploads them meanwhile)
    texturesReady: loaded.texturesReady || Promise.resolve(true),
    onTexture: loaded.onTexture || (() => {}),
    floor: meshes.find((o) => o.userData.bakedMaterial === "floor") || null,
    anchor: (name) => anchors.get(name)?.position.clone() || null,
    setLevel(k) { state.level = k; apply(); },
    // world.js eye adaptation: 0 on the pavement, 1 inside the shop
    setInside(k) { if (Math.abs(k - state.inside) < 1e-3) return; state.inside = k; apply(); },
    exteriorBoost: () => 1 + EXT_INSIDE * state.inside,
    setGain(g) { state.gain = g; apply(); },
    // the baked look for procedural fixtures (no lightmap UVs there): same textures on a regular material, lit by the probe + spots
    plainMaterial(name) {
      const key = "plain:" + name;
      if (materials.has(key)) return materials.get(key);
      const src = makeMaterial(name);
      const mat = new THREE.MeshStandardMaterial({ name: key, color: src.color.clone(), map: src.map, normalMap: src.normalMap, roughness: src.roughness, metalness: src.metalness, envMapIntensity: .8 });
      if (mat.normalMap) mat.normalScale.copy(src.normalScale);
      ctx.owned.push(mat);
      materials.set(key, mat);
      return mat;
    },
    getColliders: () => colliders.map(({ x0, z0, x1, z1, name }) => ({ x0, z0, x1, z1, name })),
    skyMap,
    sunDir: manifest.sky?.sunDir || null,     // the bake's sun (the direction its light travels): the painted sky's glow and cloud light (sky.js)
    volume,
    // the outside's meshes (exterior atlas + the unlit facades across the street): world.js hides them while the storefront is out of view
    exteriorMeshes: meshes.filter((o) => o.userData.bakedMaterial?.startsWith("x_")),
    // records and filler sleeves standing in the crates: diffuse light from the baked light volume (see VOL_FRAG_LIGHT)
    patchVolumeMaterial(material, { instanced = false, exposed = [0, 0] } = {}) {
      if (!volume || !material || material.userData.volumePatched) return material;
      material.userData.volumePatched = true;
      material.userData.volExposed = new THREE.Vector2(...exposed);
      const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey?.bind(material);
      material.onBeforeCompile = (shader, renderer) => {
        prev?.call(material, shader, renderer);
        Object.assign(shader.uniforms, volume.uniforms, PAINT_LIGHT.volume, { volExposed: { value: material.userData.volExposed } });
        shader.defines = { ...(shader.defines || {}), VOL_SLEEVE: "0.314" };
        if (instanced) shader.defines.VOL_INSTANCED = "";
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\n" + VOL_VERT_HEAD)
          .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\n" + VOL_VERT_BODY);
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\n" + VOL_FRAG_HEAD + PAINT_LIGHT_GLSL)
          .replace("#include <lights_fragment_maps>", VOL_FRAG_LIGHT + "\n" + MAPS_VOLUME)
          .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n\treflectedLight.directDiffuse *= 1.0 - volK;\n\treflectedLight.directSpecular *= mix( 1.0, volAO, volK );\n\treflectedLight.indirectSpecular *= mix( 1.0, volAO, volK );");
      };
      material.customProgramCacheKey = () => (prevKey ? prevKey() : "") + "|vol" + (instanced ? "I" : "");
      material.needsUpdate = true;
      return material;
    },
    // dynamic objects pick up the shop's light from the environment: give every glossy material that had the daylight stand-in the probe
    setEnvironment(texture) { for (const m of lit) if (!m.userData.exterior) m.envMap = texture; },
    // the outside reflects the daylight environment, not the shop's interior probe
    setExteriorEnvironment(texture) { for (const m of lit) if (m.userData.exterior) m.envMap = texture; }
  };
}

// One cube capture of the lit shop, prefiltered for image-based lighting: the ambient and reflections of every dynamic object (records,
// apps, props, characters) and the specular of the baked surfaces. Spread over several tasks (one cube face per step(), then the
// prefilter), so it runs while the intro is on screen instead of in the load (it cost ~6 s of a slow phone's CPU there). before() /
// after() wrap every render (the lights on for it, then back). step() returns the texture once done (null before); finish() runs what
// is left at once.
export function createShopProbeCapture(renderer, scene, position, { size = 128, hide = [], before = () => {}, after = () => {} } = {}) {
  const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cubeCamera = new THREE.CubeCamera(.05, 40, cube);
  cubeCamera.position.copy(position);
  cubeCamera.updateMatrixWorld(true);
  if (cubeCamera.coordinateSystem !== renderer.coordinateSystem) { cubeCamera.coordinateSystem = renderer.coordinateSystem; cubeCamera.updateCoordinateSystem(); }
  let face = 0, texture = null, failed = false;
  const run = (fn) => {
    const was = hide.map((o) => o.visible);
    hide.forEach((o) => { o.visible = false; });
    const target = renderer.getRenderTarget(), activeFace = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    const shadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    before();
    try { fn(); } catch (error) { failed = true; console.warn("Shop probe unavailable.", error); }
    finally {
      after();
      renderer.setRenderTarget(target, activeFace, level);
      renderer.shadowMap.autoUpdate = shadowAuto;
      hide.forEach((o, i) => { o.visible = was[i]; });
    }
  };
  const step = () => {
    if (texture || failed) return texture;
    if (face < 6) {
      const f = face++;
      run(() => { renderer.setRenderTarget(cube, f); renderer.render(scene, cubeCamera.children[f]); });
      return null;
    }
    run(() => {
      const pmrem = new THREE.PMREMGenerator(renderer);
      texture = pmrem.fromCubemap(cube.texture).texture;
      pmrem.dispose();
    });
    cube.dispose();
    return texture;
  };
  return {
    step,
    finish() { while (!texture && !failed) step(); return texture; },
    get done() { return !!texture || failed; },
    dispose() { cube.dispose(); texture?.dispose(); }
  };
}
