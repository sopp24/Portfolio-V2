// Device-aware quality tiers. The tier decides texture sizes, shadow resolution and which
// post-processing passes run. The adaptive governor in world.js can step the tier down at runtime.
//
// Art direction v2 ("Midnight Video, but by day") adds the look knobs below. Every new effect is gated here so the
// low tier stays cheap:
//   grade       - strength of the display grade extras (split tone, vibrance, vignette tint, grain)
//   sharpen     - unsharp amount applied inside the grade pass (4 extra taps)  [0 = off]
//   smaa        - SMAA edge anti-aliasing after the grade (3 extra full-screen passes: no tier uses it any more, high has 4x MSAA)
//   fxaa        - edge-adaptive FXAA-lite inside the grade pass (medium and low: 0 extra passes, 4 taps on flat areas)
//   bloomStrength / bloomRadius / bloomThreshold - HDR bloom (neon + windows + sun glints)
//   probe       - box-projected reflections of the lit shop on the floor (one cube capture after arrival; tiers without the planar mirror)
//   taa         - temporal anti-aliasing while the camera is still (postfx.js): supersampled edges at rest for ~2 cheap full-screen passes
//   bloomScale  - resolution factor of the bloom chain (.5 on medium: the glow is soft anyway, the chain costs a quarter)
//   skyFill     - cool shadow-free "sky" directional fill (coloured shadows). Cheap (no shadow map), so every tier has it
//   rim         - narrow cool spot that outlines the shopkeeper against the warm key (a SpotLight: medium / high only)
//   streetBounce - cool street bounce point lights through the windows
//   hazeFog     - atmospheric depth haze (scene.fog) tinted with the sky colour
//   envSize     - PMREM source resolution for the daylight image-based light
//   sunSoft     - sun shadow radius (higher = softer penumbra)
//   dapple      - shadow-only moving leaf canopy in the sun's path (leaf-shaped sunlight patches)
//   aoScale     - GTAO resolution factor (high: half resolution, the blur pass hides the difference)
//   reflScale   - planar floor reflection resolution factor
//   shadowEvery - shadow maps are re-rendered every Nth frame (the sun and the room are static; only the characters, doors and the leaf canopy
//                 move, slowly): 2 on high and medium, 3 on low (the high tier's shadow passes re-draw the hi-LOD characters, ~2 M triangles each)
//   casterMin   - sun shadow pass diet: meshes whose bounding sphere is smaller than this (metres) stop casting (0 = everything casts)
//   lowDetail   - hide objects flagged `userData.lowHide` (decoration other files can mark: wires, far micro props)
// Phase 8, the painted look ("soft painted, like hand-painted anime film backgrounds", ART_DIRECTION.md section 10):
//   paint       - the paint stage folded into the grade pass (postfx.js): { paint: Kuwahara smoothing 0..1 (16 taps), radius: tap spacing,
//                 edge: depth ink-line strength (5 depth taps + a depth texture on the scene target), edgeWidth, edgeFar } | null (low)
//   paper       - static paper / canvas tooth (every tier: a few ALU ops)
//   look        - the painted grade dials (grade uniforms of postfx.js), shared by every tier
// Phase 9, "playable animated film" (golden late afternoon, ART_DIRECTION.md section 11):
//   paint.edge / edgeWidth / edgeThick - the hand-drawn ink (postfx.js): coloured plum-brown lines, thick on silhouettes (edgeThick x the
//                 crease width), thin on creases, wobbling with the world position; the smoothing (paint.paint) is lighter than phase 8
//   paint.edgeCrease / edgeSoft - (phase 9b, "more painted-anime, paper cutouts") the decor has NO drawn lines: creases off, and the
//                 silhouette ink becomes a faint, soft darker painted edge (edgeSoft 1 = the local colour darker and cooler, 0 = plum line);
//                 the lines belong to the characters (their own outline, `userData.noInk`) and to the paper cutouts' cream edge (paper.js)
//   proceduralSky - (phase 10) the baked shop's sky dome is drawn per pixel (sky.js: crisp at any resolution); phase 11: low too (only the
//                 visible sky pixels pay, after the opaque scene; +2-10 % of a street frame under SwiftShader)
//   paint.haze / paint.wobble - (phase 11, "pure painted background") painted aerial perspective (a warm light haze with depth) and a hand
//                 wobble of the decor's edges (px, anchored in the world); both need the depth texture (medium / high)
//   bakedShafts - additive sunbeams from the storefront in the baked shop (one draw); dust motes ride in them (`dust`, medium / high)

import { readRecord, startTier } from "./upgrade.js";

// (phase 9: punchier and warmer for the golden afternoon: more contrast and colour, warm lights, violet shade)
// phase 11: painted aerial perspective (postfx.js uHaze): amount at infinity, start and falloff distances (m), the haze colour (linear)
const HAZE = { amount: .3, near: 2.6, far: 13, color: [.8, .78, .72] };   // phase 14: a soft cream-grey air (it was ochre: part of the orange cast)
// phase 12: the painting filter (postfx.js createPaintPass): amount over the decor, kernel radius and tap bound (half-resolution px),
// sector hardness / sharpness, and the edge-aware upsampling's likeness weight
const AKF_MEDIUM = { amount: .65, radius: 2, taps: 2, hard: 16, sharp: 10, edge: 30 };
const AKF_HIGH = { amount: .65, radius: 2.4, taps: 3, hard: 16, sharp: 10, edge: 30 };
// phase 12 (a hand-painted film background): more designed colour, less grey: teal / blue-green shade, clear warm cream lights, a richer
// but soft saturation (the muted colours gain the most), a teal-violet black level
const PAINTED_LOOK = {
  // phase 14 (a summer film): cream lights instead of orange ones, teal-blue shade, a touch less exposure (the floor was blowing to cream)
  uExposure: .88, uContrast: 1.3, uPivot: .3, uSat: 1.24, uVibrance: .65, uShadowTint: [.84, .94, 1.2], uHighlightTint: [1.02, 1.0, .95],
  uCurve: .15, uBlack: [.05, .058, .072], uVignette: .15, uGrain: .016
};
export const TIERS = {
  high: {
    id: "high", textureSize: 1024, coverSize: 1024, shadowMap: 2048, dprCap: 2, msaa: 4,
    ao: true, reflections: true, bloom: true, grade: 1, dof: true, shafts: true, dust: 420, spots: 4, anisotropy: 8, spotShadows: 1,
    sharpen: .16, smaa: false, fxaa: false, taa: false, bloomStrength: .24, bloomRadius: .8, bloomThreshold: 2.2, bloomScale: 1, skyFill: true, rim: true, streetBounce: true, hazeFog: true, envSize: 256, sunSoft: 2.4, dapple: true,
    aoScale: .5, reflScale: .5, shadowEvery: 2, casterMin: 0, lowDetail: false,
    paint: { paint: .5, radius: 1.4, edge: .6, edgeWidth: .9, edgeThick: 1.6, edgeFar: 12, edgeCrease: .45, edgeSoft: .52, haze: HAZE, wobble: 1.3, akf: AKF_HIGH, pencil: .28 }, paper: .045, look: PAINTED_LOOK, bakedShafts: true, proceduralSky: true
  },
  medium: {
    id: "medium", textureSize: 1024, coverSize: 768, shadowMap: 1024, dprCap: 1.5, msaa: 0,
    ao: false, reflections: false, bloom: true, grade: 1, dof: false, shafts: true, dust: 300, spots: 3, anisotropy: 4, spotShadows: 0,
    sharpen: 0, smaa: false, fxaa: true, taa: true, probe: true, bloomStrength: .22, bloomRadius: .75, bloomThreshold: 2.2, bloomScale: .5, skyFill: true, rim: true, streetBounce: false, hazeFog: true, envSize: 128, sunSoft: 2, dapple: true,
    aoScale: .5, reflScale: .5, shadowEvery: 2, casterMin: 0, lowDetail: false,
    paint: { paint: .45, radius: 1.2, edge: .6, edgeWidth: .8, edgeThick: 1.5, edgeFar: 10, edgeCrease: .45, edgeSoft: .52, haze: HAZE, wobble: 1.3, akf: AKF_MEDIUM, pencil: .28 }, paper: .042, look: PAINTED_LOOK, bakedShafts: true, proceduralSky: true
  },
  low: {
    id: "low", textureSize: 512, coverSize: 512, shadowMap: 1024, dprCap: 1.25, msaa: 0,
    ao: false, reflections: false, bloom: false, grade: 1, dof: false, shafts: true, dust: 90, spots: 1, anisotropy: 2, spotShadows: 0,
    sharpen: 0, smaa: false, fxaa: true, bloomStrength: 0, bloomRadius: .5, bloomThreshold: 1.2, skyFill: true, rim: false, streetBounce: false, hazeFog: true, envSize: 64, sunSoft: 1.5, dapple: false,
    aoScale: .5, reflScale: .5, shadowEvery: 3, casterMin: .22, lowDetail: true,
    paint: null, paper: .02, look: PAINTED_LOOK, proceduralSky: true, lowHaze: { color: [.5, .43, .41], near: 2.2, far: 60 }
  }
};

// WEBGL_debug_renderer_info through a throw-away context (released at once). Returns "" when the browser hides it.
let gpuName = null;
export function gpuRenderer() {
  if (gpuName !== null) return gpuName;
  gpuName = "";
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (gl) {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      gpuName = String((info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || "");
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch { gpuName = ""; }
  return gpuName;
}
// "software" = no GPU at all (the browser rasterises on the CPU): start on low. "integrated" = shared-memory or entry-level GPUs that cannot
// carry the high tier's four extra scene passes (GTAO pre-pass, planar reflection, spot shadow, MSAA) at 60 fps: start on medium. That is the
// "average laptop" class: Intel UHD / Iris Xe, AMD APUs, Apple M-series base chips (MacBook Air class: Chrome names the chip, Safari only says
// "Apple GPU", so an unnamed Apple GPU is treated the same way) and NVIDIA's entry-level MX laptop chips. The 60 fps governor (governor.js)
// still adapts the resolution, and steps down further if needed (it never steps up a tier).
export function gpuClass(name = gpuRenderer()) {
  if (/swiftshader|llvmpipe|softpipe|software|basic render|lavapipe|mesa offscreen/i.test(name)) return "software";
  if (/intel(?!.*\barc\b)|\bmali\b|adreno|powervr|videocore|vivante|radeon\(tm\) graphics|radeon graphics|vega \d|\bamd custom gpu\b/i.test(name)) return "integrated";
  if (/\bapple m\d+\b(?!\s*(pro|max|ultra))|^apple gpu$|\bmx ?\d{2,3}\b/i.test(name.trim())) return "integrated";
  return "discrete";
}

/** A tier chosen by hand (?quality= or the menu, `store.quality`): the auto-upgrade (upgrade.js) never overrides it. */
export function manualTier(search = location.search) {
  const forced = new URLSearchParams(search).get("quality");
  if (forced && TIERS[forced]) return TIERS[forced];
  let stored = null;
  try { stored = localStorage.getItem("store.quality"); } catch { /* storage may be blocked */ }
  return stored && TIERS[stored] ? TIERS[stored] : null;
}

export function detectTier(search = location.search) {
  const manual = manualTier(search);
  if (manual) return manual;
  // phase 13: a previous visit's auto-upgrade verdict (upgrade.js): a kept high starts on high (only from a detected medium)
  return TIERS[startTier(detectAuto().id, { record: readRecord() })];
}

function detectAuto() {
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  const memory = Number(navigator.deviceMemory) || 0;
  const cores = Number(navigator.hardwareConcurrency) || 0;
  const smallScreen = Math.min(screen.width, screen.height) < 600;
  const gpu = gpuClass();
  if (gpu === "software") return TIERS.low;
  if (coarse || smallScreen) return memory >= 6 && cores >= 8 && gpu !== "integrated" ? TIERS.medium : TIERS.low;
  if (gpu === "integrated" || (memory && memory <= 4) || (cores && cores <= 4)) return TIERS.medium;
  return TIERS.high;
}

export function stepDown(tier) {
  if (tier.id === "high") return TIERS.medium;
  if (tier.id === "medium") return TIERS.low;
  return null;
}

export function prefersReducedMotion() {
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
