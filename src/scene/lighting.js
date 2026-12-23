// Lighting: shadow-casting sun through the storefront, invisible ceiling spots that read as the fluorescent tubes' light, the SIDE A
// neon over the back window, the window neons, volumetric-looking light shafts and drifting dust motes. Shop lights and neon turn on
// when the store "opens".
import * as THREE from "three";
import { ROOM, FRONT, NEON_SIGN, ISLAND, WALL_RUNS, TRACKS } from "./layout.js";
import { mergeGeometries } from "three-addons";
import { createCanvas, textureFrom, rng } from "./util.js";
import { shaftTexture, softDotTexture } from "./textures.js";
import * as ART from "./artwork.js";
import { buildFestoons } from "./festoon.js";
import { CLOUD_SHADOW } from "./sky.js";

// Additive glows (light shafts, dust, the neon backing) add colour only: the destination alpha is the postfx mask (postfx.js markCrisp:
// covers and signs under a shaft must stay crisp), so it is kept as is (AdditiveBlending would add the glow's alpha to it).
const ADD_KEEP_MASK = {
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor
};

// Art direction v2 daylight rig (docs/ART_DIRECTION.md §5). One strong warm sun through the windows (hard-ish shadows),
// a cool lavender sky fill and a cool street bounce for COLOURED shadows, a warm floor bounce, warm practicals, neon that
// survives the sun. The sun sits low so the window patterns travel deep into the shop (they reach the gondola and the aisle in
// front of the counter, i.e. they are in the home frame) and a high-key ambient keeps vertical surfaces bright: BRIGHT daylight,
// not a lit arcade at dusk (round-1 review: mean luminance .35-.44 -> target >= .50).
export const DAY_SUN = {
  // direction light TRAVELS (from the windows into the shop): toward +x, downward, toward -z
  // Golden late afternoon, ART_DIRECTION.md section 11: a low sun (~16 deg) straight through the storefront, so the window
  // patches stretch down the shop; = export_layout.mjs SUN_DIR (the sun of the bake)
  direction: new THREE.Vector3(.288, -.276, -.917).normalize(),
  color: 0xffe0b0,   // a summer sun, warm cream-gold (it was 0xffc98e: orange): the patches read as warm light against the violet shade
  intensity: 12
};
const SUN_DISTANCE = 30;
export const HAZE = { color: 0xd6e8f2, near: 7, far: 64 };
const ENV_BASE = .58;      // diffuse IBL for materials without their own envMap (walls, wood, paper, cloth): the main ambient of vertical surfaces
const HEMI = .22;          // sky-vs-ground whisper, every tier
const SKY_FILL = 1.8;      // cool shadow-free directional "sky" from the storefront side (coloured shadows)
const CLOUD_DEPTH = .38;    // cloud shadows on the sunlit street: how much of the sun a passing cloud takes (very subtle)
const BOUNCE = 2.2;   // warm floor-bounce points beside the windows (they stand 1 m from the sill: keep them gentle or the sill clips)
const FONT_FALLBACK = '"Unbounded Black", "Unbounded", "Arial Black", Arial, sans-serif';

// Sunbeams: each streak is ONE ribbon around its own axis (the line from the glass along the sun), turned to face the camera, so it reads
// as a band of light from every side and only foreshortens when seen down its length (sheets fixed in space turned into a flat haze
// over the whole view whenever the camera looked along them: the home view, with the sun behind it). Mesh at the origin, world space.
const SHAFT_VERT = /* glsl */`
attribute float aSeed;
attribute float aSide;
attribute float aWidth;
attribute float aGain;
attribute vec3 aAxis;
varying vec2 vUv;
varying float vDist;
varying float vSeed;
varying float vY;
varying float vGain;
void main() {
  vUv = uv;
  vSeed = aSeed;
  vGain = aGain;
  vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
  vec3 c = cross(aAxis, normalize(cameraPosition - p));
  float l = length(c);
  vec3 side = l > 1e-4 ? c / l : vec3(1.0, 0.0, 0.0);
  p += side * aSide * aWidth * (0.5 + 0.3 * uv.y);          // a little wider toward its end: the light spreads
  vGain *= smoothstep(0.02, 0.12, l);                        // exactly end-on (looking straight down the beam) it would be a sliver: let it go
  vY = p.y;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const SHAFT_FRAG = /* glsl */`
uniform sampler2D map;
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTime;
uniform vec2 uLow;
uniform vec2 uNear;
varying vec2 vUv;
varying float vDist;
varying float vSeed;
varying float vY;
varying float vGain;
void main() {
  float a = texture2D(map, vUv).a;
  float drift = 0.8 + 0.2 * sin(uTime * 0.3 + vSeed * 6.2831 + vUv.y * 4.0);   // a slow breathing of the air (frozen with reduced motion)
  float fade = smoothstep(uNear.x, uNear.y, vDist);   // nothing right in front of the visitor: a near streak would veil the whole view
  float low = smoothstep(uLow.x, uLow.y, vY);   // the beams live in the air above the bins: the labels, covers and signs stay clean
  float alpha = a * fade * drift * low * vGain * uIntensity;
  gl_FragColor = vec4(uColor * alpha, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const DUST_VERT = /* glsl */`
attribute float aPhase;
attribute float aSize;
uniform float uTime;
uniform float uScale;
varying float vTwinkle;
void main() {
  vec3 p = position;
  p.x += sin(uTime * 0.11 + aPhase * 17.0) * 0.18 + sin(uTime * 0.37 + aPhase * 5.0) * 0.04;
  p.y += sin(uTime * 0.09 + aPhase * 23.0) * 0.10 - mod(uTime * 0.012 + aPhase * 3.0, 1.0) * 0.0;
  p.z += cos(uTime * 0.13 + aPhase * 11.0) * 0.18;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(0.5, -mv.z), 1.0, 9.0);
  vTwinkle = 0.45 + 0.55 * sin(uTime * (0.6 + aPhase) + aPhase * 40.0);
}`;
const DUST_FRAG = /* glsl */`
uniform sampler2D map;
uniform float uIntensity;
varying float vTwinkle;
void main() {
  float a = texture2D(map, gl_PointCoord).a;
  float alpha = a * vTwinkle * uIntensity;
  gl_FragColor = vec4(vec3(1.0, 0.92, 0.78) * alpha, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Neon sign face: ink panel, two lines of tube lettering (SIDE A coral / RECORDS cyan) and a pill-shaped tube border.
// (half size on the low tier, k = .5: its glows are large software blurs, the slowest canvas of the first frame on a slow
// device, and the sign is small there; every length below scales with k)
function neonTexture(k = 1) {
  const W = 2048 * k, H = 512 * k;
  let c = null;
  try { c = ART.drawNeonBoard?.([["SIDE A", "#ff8a95", "#ff4a5e"], ["RECORDS", "#8ff6ff", "#19d5e8"]], { width: W, height: H, bg: "#141c44" }); } catch { c = null; }
  if (!c) {
    c = createCanvas(W, H);
    const g = c.getContext("2d");
    g.fillStyle = "#141c44"; g.fillRect(0, 0, W, H);
    g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
    const tube = (text, y, size, color, glow) => {
      g.font = `900 ${size}px ${FONT_FALLBACK}`;
      g.shadowColor = glow; g.shadowBlur = 36; g.lineWidth = 12; g.strokeStyle = glow; g.globalAlpha = .6; g.strokeText(text, W / 2, y);
      g.shadowBlur = 14; g.lineWidth = 7; g.strokeStyle = color; g.globalAlpha = 1; g.strokeText(text, W / 2, y);
      g.shadowBlur = 0; g.lineWidth = 2.5; g.strokeStyle = "#ffffff"; g.globalAlpha = .9; g.strokeText(text, W / 2, y);
    };
    g.scale(k, k);
    tube("SIDE A", 160, 270, "#ff8a95", "#ff4a5e");
    tube("RECORDS", 400, 150, "#8ff6ff", "#19d5e8");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1; g.shadowBlur = 0;
  }
  // tube border (pill) - drawn over the text canvas so the sign reads as a framed game-hub marquee
  const g = c.getContext("2d");
  const r = 56 * k, m = 26 * k;
  const pill = () => { g.beginPath(); g.moveTo(m + r, m); g.arcTo(W - m, m, W - m, H - m, r); g.arcTo(W - m, H - m, m, H - m, r); g.arcTo(m, H - m, m, m, r); g.arcTo(m, m, W - m, m, r); g.closePath(); };
  g.save();
  g.shadowColor = "#6b4dff"; g.shadowBlur = 40 * k; g.lineWidth = 16 * k; g.strokeStyle = "#6b4dff"; g.globalAlpha = .55; pill(); g.stroke();
  g.shadowBlur = 14 * k; g.lineWidth = 9 * k; g.strokeStyle = "#a995ff"; g.globalAlpha = 1; pill(); g.stroke();
  g.shadowBlur = 0; g.lineWidth = Math.max(1.5, 3 * k); g.strokeStyle = "#ffffff"; g.globalAlpha = .9; pill(); g.stroke();
  g.restore();
  const t = textureFrom(c, { srgb: true, repeat: false, anisotropy: 4 });
  t.userData.crisp = true;          // lettering: no paint smoothing (postfx.js markCrisp)
  return t;
}
function openNeonTexture() {
  let c = null;
  try { c = ART.drawOpenNeon?.("OPEN", { width: 512, height: 256, color: "#9dffd9", glow: "#3ee6a8", bg: "#141c44" }); } catch { c = null; }
  if (!c) {
    c = createCanvas(512, 256);
    const g = c.getContext("2d");
    g.fillStyle = "#141c44"; g.fillRect(0, 0, 512, 256);
    g.textAlign = "center"; g.textBaseline = "middle"; g.font = `900 130px ${FONT_FALLBACK}`;
    g.shadowColor = "#3ee6a8"; g.shadowBlur = 30; g.lineWidth = 8; g.strokeStyle = "#9dffd9"; g.strokeText("OPEN", 256, 128);
    g.shadowBlur = 0; g.lineWidth = 3; g.strokeStyle = "#ffffff"; g.strokeText("OPEN", 256, 128);
  }
  const t = textureFrom(c, { srgb: true, repeat: false });
  t.userData.crisp = true;
  return t;
}

// Foliage dapple: alpha-only leaf clusters. Used by an invisible, shadow-only canopy standing in the sun's path outside the windows, so the
// sun reaches the shop as moving leaf-shaped light patches (the "tree across the street" every game daylight hub has).
function dappleTexture() {
  const S = 512;
  const c = createCanvas(S, S);
  const g = c.getContext("2d");
  const rand = rng(31);
  g.clearRect(0, 0, S, S);
  g.fillStyle = "#fff";
  for (let i = 0; i < 112; i++) {   // ~30% of the sun is intercepted by leaves: patches stay big enough to read as patches
    const x = rand() * S, y = rand() * S, rx = 11 + rand() * 20, ry = 6 + rand() * 11, a = rand() * Math.PI;
    for (const ox of [0, -S, S]) for (const oy of [0, -S, S]) {   // wrap so the texture tiles
      if (ox && (x + ox < -40 || x + ox > S + 40)) continue;
      if (oy && (y + oy < -40 || y + oy > S + 40)) continue;
      g.beginPath(); g.ellipse(x + ox, y + oy, rx, ry, a, 0, Math.PI * 2); g.fill();
    }
  }
  const t = textureFrom(c, { srgb: false, repeat: true, anisotropy: 2 });
  t.repeat.set(2.2, 1.1);
  return t;
}

// Real-time copies of the track spots that carry `live` (layout.js TRACKS): they light the records, apps and characters like the bake lights
// the room (the baked surfaces only take their specular glint). Ordered by priority: the shopkeeper's key first.
function bakedSpots() {
  const tiers = { low: 0, medium: 1, high: 2 };
  return TRACKS.spots.filter((s) => s.live).sort((a, b) => tiers[a.live] - tiers[b.live]).map((s) => ({
    pos: [s.at[0], TRACKS.y - .12, s.at[1]], at: s.aim, intensity: 16, angle: .5, tier: s.live, color: 0xffeacc
  }));
}

export function buildLighting(ctx) {
  const { scene, quality, materials: m } = ctx;
  const out = { updaters: [], lights: ctx.lights };
  const SUN_DIR = DAY_SUN.direction;
  // Baked shop (ctx.baked, shop.js): the lightmap holds the room's light. The rig keeps only what the dynamic objects need (a few
  // shadow-free track spots matching the bake, the probe as ambient), the sun for the street outside (it fades out as the visitor
  // steps in: setInside), the neons, the sunbeams on medium / high (quality.bakedShafts). No shadow maps, no fills or bounces.
  const baked = !!ctx.baked;
  const ENV = baked ? 1 : ENV_BASE;
  // IBL carries the coloured ambient (see environment.js); direct lights add the sun, fills and practicals on top.
  scene.environmentIntensity = ENV;
  // low has no depth texture, so the painted aerial haze of medium / high (postfx.js) rides in the materials' own fog there: a
  // warm light haze from 2.2 m that reaches ~.2 across the street (no extra pass)
  if (baked && quality.lowHaze) scene.fog = new THREE.Fog(new THREE.Color(...quality.lowHaze.color), quality.lowHaze.near, quality.lowHaze.far);
  else if (baked) scene.fog = new THREE.Fog(HAZE.color, 16, 95);
  else if (quality.hazeFog) scene.fog = new THREE.Fog(HAZE.color, HAZE.near, HAZE.far);
  else scene.fog = new THREE.Fog(HAZE.color, 10, 60);
  const addLit = (...objs) => { if (!baked) scene.add(...objs); };   // fills and bounces the bake replaces stay out of the scene

  // ---------------------------------------------------------------- sun (the one hard, warm key light)
  // the low sun meets the storefront-facing verticals (island front, crates) almost head-on; the procedural shop takes less of it
  const SUN_I = DAY_SUN.intensity * (baked ? 1 : .6);
  const sun = new THREE.DirectionalLight(DAY_SUN.color, SUN_I);
  const target = new THREE.Object3D();
  target.position.set(0, 0, -.5);
  sun.target = target;
  sun.position.copy(target.position).addScaledVector(SUN_DIR, -SUN_DISTANCE);
  sun.castShadow = !baked;
  sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
  sun.shadow.bias = -.0004;
  sun.shadow.normalBias = .03;
  sun.shadow.radius = quality.sunSoft ?? 2;
  scene.add(sun, target);
  ctx.lights.sun = sun;
  // Tight orthographic bounds: project the room box into light space so every shadow texel lands inside the shop
  // (v1 used a fixed 14.4 m frustum: ~2x blurrier shadows for the same map size).
  const probe = new THREE.OrthographicCamera();
  const corner = new THREE.Vector3(), lo = new THREE.Vector3(), hi = new THREE.Vector3();
  const aimSun = (direction) => {
    sun.position.copy(target.position).addScaledVector(direction, -SUN_DISTANCE);
    probe.position.copy(sun.position);
    probe.lookAt(target.position);
    probe.updateMatrixWorld(true);
    const inv = probe.matrixWorldInverse.copy(probe.matrixWorld).invert();
    lo.set(Infinity, Infinity, Infinity); hi.set(-Infinity, -Infinity, -Infinity);
    for (const x of [ROOM.x0 - .4, ROOM.x1 + .4]) for (const y of [-.05, ROOM.height + .2]) for (const z of [ROOM.zBack - .3, ROOM.zFront + .5]) {
      corner.set(x, y, z).applyMatrix4(inv);
      lo.min(corner); hi.max(corner);
    }
    const cam = sun.shadow.camera;
    cam.left = lo.x - .2; cam.right = hi.x + .2; cam.bottom = lo.y - .2; cam.top = hi.y + .2;
    cam.near = Math.max(.5, -hi.z - 14); cam.far = -lo.z + 3;   // near leaves room for the leaf canopy standing ~9 m outside the windows
    cam.updateProjectionMatrix();
  };
  aimSun(SUN_DIR);
  out.aimSun = aimSun; // dev/tuning: re-aim the sun (shafts keep the built direction)

  // Shadow-only leaf canopy (layer 1 is enabled on the sun's shadow camera only, so no camera ever sees it).
  let canopy = null;
  if (quality.dapple && !baked) {
    sun.shadow.camera.layers.enable(1);
    const dappleMat = new THREE.MeshBasicMaterial({ map: dappleTexture(), alphaTest: .5, side: THREE.DoubleSide, colorWrite: false, depthWrite: false });
    canopy = new THREE.Mesh(new THREE.PlaneGeometry(11, 6), dappleMat);
    canopy.layers.set(1);
    canopy.castShadow = true;
    canopy.frustumCulled = false;
    canopy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), SUN_DIR.clone().negate());
    canopy.userData.home = new THREE.Vector3(0, 1.9, ROOM.zFront).addScaledVector(SUN_DIR, -9);
    canopy.position.copy(canopy.userData.home);
    scene.add(canopy);
    out.canopy = canopy;
  }

  // ---------------------------------------------------------------- sky fill (cool, shadow-free): coloured shadows
  // Lights what the visitor sees (surfaces facing the windows) with a lavender-blue sky tint, so sun shadows are violet, not grey.
  const skyFill = new THREE.DirectionalLight(0xc4cfff, quality.skyFill ? SKY_FILL : 0);
  skyFill.position.set(-2.5, 7, 11);
  skyFill.target.position.set(0, .5, -1);
  skyFill.userData.base = skyFill.intensity;
  addLit(skyFill, skyFill.target);
  ctx.lights.skyFill = skyFill;

  // ---------------------------------------------------------------- ceiling spots (invisible): the light of the fluorescent tubes
  // Light budget (60 fps on integrated GPUs): every light is evaluated for EVERY lit pixel, so the tiers carry different counts. All the
  // lights are built on every tier; each carries userData.minTier and world.js (applyDetailBudget) hides the ones a tier cannot afford
  // (hidden lights leave the shader's light loop; a manual step back up shows them again). Order = priority: the counter key (the shopkeeper)
  // first, then the island head and the left wall run. The owner's plans light the shop with ceiling tubes, so there are no visible spot
  // heads or track rails any more: the spots keep their positions inside the ceiling coffers (room.js) and read as the tubes' light.
  const head = ISLAND.head[0], left = WALL_RUNS.left;
  const spotDefs = baked ? bakedSpots() : [
    { pos: [2.5, 3.16, -2.4], at: [2.56, 1.38, -3.95], intensity: 8.5, angle: .52, tier: "low" },   // counter key: aimed at the shopkeeper's chest/face (and the counter top), not just the counter
    { pos: [-.2, 3.16, .9], at: [ISLAND.cx, .75, head.frontZ - .45], intensity: 5.5, angle: .62, tier: "medium" },   // the island head (category crates)
    { pos: [-2.0, 3.16, .9], at: [ROOM.x0 + .35, 1.2, (left.z0 + left.z1) / 2 + .6], intensity: 5.5, angle: .62, tier: "medium" },   // left wall run + ledges
    { pos: [-2.4, 3.16, 3.9], at: [-3.0, 1.0, 4.2], intensity: 8, angle: .7, tier: "high" },
    { pos: [-.8, 3.16, -.7], at: [ISLAND.cx - .2, .9, ISLAND.tail.frontZ - .9], intensity: 5.5, angle: .55, tier: "high" },   // island tail
    { pos: [-2.6, 3.16, -2.2], at: [-3.5, 1.6, -1.2], intensity: 8.5, angle: .55, tier: "high" },
    { pos: [.4, 3.16, 3.9], at: [1.0, 1.0, 4.4], intensity: 7.5, angle: .8, tier: "high" }
  ];
  const rails = [];
  spotDefs.forEach((def, i) => {
    const light = new THREE.SpotLight(def.color ?? 0xfff1dc, def.intensity, 11, def.angle, .8, 2);   // cool-white tube light with a whisper of warmth
    light.position.set(...def.pos);
    light.target.position.set(...def.at);
    light.userData.minTier = def.tier;
    light.castShadow = !baked && i < quality.spotShadows;
    if (light.castShadow) { light.shadow.mapSize.set(1024, 1024); light.shadow.bias = -.0005; light.shadow.normalBias = .03; light.shadow.camera.near = .5; light.shadow.camera.far = 10; }
    scene.add(light, light.target);
    light.userData.base = def.intensity;
    rails.push(light);
  });
  ctx.lights.spots = rails;
  if (!baked) {
    const rackSpot = new THREE.SpotLight(0xd4f4ff, 11, 9, .8, .85, 2);
    rackSpot.userData.minTier = "medium";
    rackSpot.position.set(1.4, 3.15, 1.95);
    rackSpot.target.position.set(3.5, 1.5, 1.95);
    scene.add(rackSpot, rackSpot.target);
    rackSpot.userData.base = 11;
    rails.push(rackSpot);
  }

  // Hero rim light: a cool, narrow spot from behind-right that outlines the shopkeeper's hair and shoulder against the warm key
  // (game-hub "kicker"). Only medium/high; it follows the shop-lights ramp like the track spots.
  if (quality.rim) {
    const rim = new THREE.SpotLight(baked ? 0xffe4c2 : 0x9fe6ff, baked ? 7 : 12, 6.5, .34, 1, 2);
    rim.userData.minTier = "high";
    rim.position.set(3.45, 2.7, -5.3);
    rim.target.position.set(2.6, 1.5, -4.35);
    rim.userData.base = 12;
    scene.add(rim, rim.target);
    rails.push(rim);
    ctx.lights.rim = rim;
  }

  // counter lamp (practical)
  const counterLamp = new THREE.PointLight(0xffd8a4, 1.4, 4.5, 2);
  counterLamp.position.set(2.5, 1.9, -3.1);
  addLit(counterLamp);
  ctx.lights.counter = counterLamp;

  // ---------------------------------------------------------------- bounce
  // Warm floor bounce (sunlit boards re-emit) near the storefront so the window side never goes black; the cool street bounce
  // (high tier) tints undersides and floor edges blue. The hemisphere is a whisper of sky-vs-ground colour for every tier.
  const fill = new THREE.HemisphereLight(0xd8e6ff, 0xf4e4c8, HEMI);
  addLit(fill);
  ctx.lights.fill = fill;
  const bounce = new THREE.PointLight(0xffeccc, BOUNCE, 8, 2);
  bounce.position.set(-1.2, 1.4, 3.9);
  bounce.userData.base = BOUNCE;
  addLit(bounce);
  const bounce2 = new THREE.PointLight(0xffeccc, BOUNCE, 8, 2);
  bounce2.position.set(2.2, 1.4, 3.6);
  bounce2.userData.base = BOUNCE;
  bounce2.userData.minTier = "high";
  addLit(bounce2);
  ctx.lights.bounce = [bounce, bounce2];
  // medium / low carry ONE bounce: placed between the two windows and brighter, so the storefront side keeps its warm fill
  const placeBounce = (q) => {
    const solo = q.id !== "high";
    bounce.position.set(solo ? .5 : -1.2, 1.4, solo ? 3.75 : 3.9);
    bounce.userData.base = solo ? BOUNCE * 1.75 : BOUNCE;
    bounce.intensity = bounce.userData.base * (1 - .88 * state.hold);
  };
  if (quality.streetBounce && !baked) {
    const street = new THREE.PointLight(0x8fb4ff, 6, 8, 2);
    street.position.set(.2, .35, ROOM.zFront + 1.6);
    street.userData.base = 6;
    scene.add(street);
    ctx.lights.street = street;
  }

  // ---------------------------------------------------------------- neon signs
  // Neon must survive the sun: bright HDR emissive on an ink panel + coloured point lights (they bloom and tint the wall).
  // Unlit (MeshBasic): the ink panel stays deep ink in any light (a lit/specular material veils it with sky reflections), only the tubes glow.
  // the SIDE A neon hangs over the blue back window, at the end of the island (layout.js NEON_SIGN)
  const neonMat = new THREE.MeshBasicMaterial({ map: neonTexture(ctx.quality.id === "low" ? .5 : 1), color: 0x000000, fog: false });
  const NS = NEON_SIGN;
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(NS.width, NS.height), neonMat);
  neon.position.set(NS.x, NS.y, ROOM.zBack + .045);
  scene.add(neon);
  const boardMat = new THREE.MeshStandardMaterial({ color: 0x1a2250, roughness: .62, metalness: 0, name: "neonBoard" });
  const board = new THREE.Mesh(new THREE.BoxGeometry(NS.width * 1.054, NS.height * 1.2, .04), boardMat);
  board.position.set(NS.x, NS.y, ROOM.zBack + .02);
  scene.add(board);
  const neonLight = new THREE.PointLight(0xff5b6e, 0, 5, 2);
  neonLight.userData.minTier = "high";
  neonLight.position.set(NS.x - .4, NS.y - .1, ROOM.zBack + .5);
  addLit(neonLight);   // (baked shop: the sign's glow on the wall is in the lightmap)
  const neonLight2 = new THREE.PointLight(0x19d5e8, 0, 4, 2);
  neonLight2.userData.minTier = "high";
  neonLight2.position.set(NS.x + .6, NS.y - .3, ROOM.zBack + .6);
  addLit(neonLight2);
  ctx.lights.neon = [neonLight, neonLight2];

  const openMat = new THREE.MeshBasicMaterial({ map: openNeonTexture(), color: 0x000000, side: THREE.DoubleSide, fog: false });
  const openSign = new THREE.Mesh(new THREE.PlaneGeometry(.62, .31), openMat);
  openSign.position.set(2.55, 2.15, ROOM.zFront - .05);
  scene.add(openSign);
  const openLight = new THREE.PointLight(0x3ee6a8, 0, 3, 2);
  openLight.userData.minTier = "high";
  openLight.position.set(2.55, 2.1, ROOM.zFront - .5);
  addLit(openLight);
  for (const x of [-.12, .12]) {
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(.002, .002, .45, 4), m.steel);
    chain.position.set(2.55 + x * 2, 2.15 + .38, ROOM.zFront - .05);
    scene.add(chain);
  }
  // "LP" and "33 1/3" tube signs hanging in the left window (owner's plans, photos 23-24): tubes only, no board (additive: the black of
  // the canvas adds nothing, so the glass and the street stay visible around the lettering). One canvas, one merged mesh, one draw.
  const lpCanvas = (() => {
    const c = createCanvas(1024, 384), g = c.getContext("2d");
    g.fillStyle = "#000"; g.fillRect(0, 0, 1024, 384);
    let a = null, b = null;
    try {
      a = ART.drawNeonBoard?.([["LP", "#ff8a95", "#ff4a5e"]], { width: 512, height: 384, bg: "#000000" });
      b = ART.drawNeonBoard?.([["33⅓", "#8ff6ff", "#19d5e8"], ["RPM", "#ffe08a", "#ffc83d"]], { width: 512, height: 384, bg: "#000000" });
    } catch { a = b = null; }
    if (a) g.drawImage(a, 0, 0); if (b) g.drawImage(b, 512, 0);
    return c;
  })();
  const lpTex = textureFrom(lpCanvas, { srgb: true, repeat: false, anisotropy: 4 });
  const lpMat = new THREE.MeshBasicMaterial({ map: lpTex, color: 0x000000, transparent: true, ...ADD_KEEP_MASK, depthWrite: false, side: THREE.DoubleSide, fog: false });
  {
    const quad = (u0, u1, w, h, x, y) => {
      const q = new THREE.PlaneGeometry(w, h); const uv = q.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, u0 + uv.getX(i) * (u1 - u0));
      q.translate(x, y, 0); return q;
    };
    const z = ROOM.zFront - .02;
    const geo = mergeGeometries([quad(0, .5, .74, .55, -2.8, 2.0), quad(.5, 1, .62, .46, -1.0, 2.08)]);
    const lp = new THREE.Mesh(geo, lpMat);
    lp.position.z = z; lp.renderOrder = 4;
    scene.add(lp);
    const chains = new THREE.Mesh(mergeGeometries([-3.05, -2.55, -1.25, -.75].map((x) => new THREE.CylinderGeometry(.002, .002, .62, 4).translate(x, 2.6, z))), m.steel);
    scene.add(chains);
  }

  // ---------------------------------------------------------------- light shafts + dust
  const dir = SUN_DIR.clone();
  const shaftTex = shaftTexture(96, 512, 7);
  const shaftGroup = new THREE.Group();
  const shaftMats = [];
  const openings = [{ ...FRONT.windowA, y0: FRONT.sill + .25, y1: FRONT.lintel - .05 }, { ...FRONT.windowB, y0: FRONT.sill + .25, y1: FRONT.lintel - .05 },
    { x0: FRONT.door.x0, x1: FRONT.door.x1, y0: .6, y1: FRONT.doorTop - .05 }];
  const rand = rng(5);
  // the baked shop gets its sunbeams back (golden late afternoon: medium / high, `quality.bakedShafts`; none on low)
  const SHAFT_BASE = baked ? 1.5 : 1.2;    // additive on a high-key interior: they only read on the wood, the shade and the ceiling (side views)
  const BEAM_END_Y = .9;          // the streaks stop above the bins (they fade out below ~1.7 m anyway: uLow)
  const streaks = [];             // { a: start on the glass, b: end, width, gain } (the dust motes below live inside them)
  if (quality.shafts && (!baked || quality.bakedShafts)) {
    for (const win of openings) {
      const w = win.x1 - win.x0;
      // a few distinct bands (the light through the panes) with clear air between them
      const count = Math.max(2, Math.round(w / .6));
      for (let i = 0; i < count; i++) {
        const band = { x: win.x0 + (i + .5) / count * w + (rand() - .5) * .14, width: .22 + rand() * .3, gain: .5 + rand() * .5 };
        const y = win.y0 + .3 + rand() * (win.y1 - win.y0 - .3);
        const a = new THREE.Vector3(band.x, y, ROOM.zFront - .1);
        // down to above the bins, and no farther than the side wall
        const toWall = dir.x > 0 ? (ROOM.x1 - .1 - band.x) / dir.x : dir.x < 0 ? (ROOM.x0 + .1 - band.x) / dir.x : Infinity;
        const length = Math.min((y - BEAM_END_Y) / -dir.y, toWall);
        if (length < 1) continue;
        streaks.push({ a, b: a.clone().addScaledVector(dir, length), width: band.width, gain: band.gain });
      }
    }
    const pos = [], uv = [], seed = [], side = [], width = [], gain = [], axis = [], index = [];
    for (const st of streaks) {
      const base = pos.length / 3, ax = st.b.clone().sub(st.a).normalize(), sd = rand();
      for (const [p, sideK, u, v] of [[st.a, -1, 0, 0], [st.a, 1, 1, 0], [st.b, 1, 1, 1], [st.b, -1, 0, 1]]) {
        pos.push(p.x, p.y, p.z); uv.push(u, v); seed.push(sd); side.push(sideK); width.push(st.width); gain.push(st.gain); axis.push(ax.x, ax.y, ax.z);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    // every streak goes into ONE mesh (one draw call)
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("aSeed", new THREE.Float32BufferAttribute(seed, 1));
    g.setAttribute("aSide", new THREE.Float32BufferAttribute(side, 1));
    g.setAttribute("aWidth", new THREE.Float32BufferAttribute(width, 1));
    g.setAttribute("aGain", new THREE.Float32BufferAttribute(gain, 1));
    g.setAttribute("aAxis", new THREE.Float32BufferAttribute(axis, 3));
    g.setIndex(index);
    const mat = new THREE.ShaderMaterial({
      vertexShader: SHAFT_VERT, fragmentShader: SHAFT_FRAG, transparent: true, depthWrite: false, ...ADD_KEEP_MASK, side: THREE.DoubleSide,
      uniforms: { map: { value: shaftTex }, uColor: { value: baked ? new THREE.Color(1, .88, .66) : new THREE.Color(1, .9, .7) }, uIntensity: { value: SHAFT_BASE }, uTime: { value: 0 }, uLow: { value: new THREE.Vector2(1, 1.7) }, uNear: { value: new THREE.Vector2(.3, 1.3) } }
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false; mesh.renderOrder = 4;
    shaftGroup.add(mesh);
    shaftMats.push(mat);
    scene.add(shaftGroup);
  }

  // dust motes inside the beams
  let dust = null;
  if (quality.dust > 0 && streaks.length) {
    const count = quality.dust;
    const positions = new Float32Array(count * 3), phases = new Float32Array(count), sizes = new Float32Array(count);
    const p = new THREE.Vector3(), off = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const st = streaks[Math.floor(rand() * streaks.length)];
      p.copy(st.a).lerp(st.b, Math.pow(rand(), 1.4));        // more of them near the glass, where the beam is brightest
      off.set(rand() - .5, rand() - .5, rand() - .5).multiplyScalar(st.width * .8);
      p.add(off);
      positions.set([p.x, Math.max(1.2, p.y), p.z], i * 3);
      phases[i] = rand(); sizes[i] = .8 + rand() * 1.8;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, transparent: true, depthWrite: false, ...ADD_KEEP_MASK,
      uniforms: { map: { value: softDotTexture(64) }, uTime: { value: 0 }, uScale: { value: 46 }, uIntensity: { value: .95 } }
    });
    dust = new THREE.Points(geo, mat);
    dust.frustumCulled = false; dust.renderOrder = 5;
    scene.add(dust);
  }

  // festoon string lights along two cross beams (festoon.js), following the shop lights
  const festoons = buildFestoons({ scene, quality });

  // ---------------------------------------------------------------- state
  const state = { level: 0, target: 0, neon: 0, neonTarget: 0, flicker: 0, hold: 0, inside: baked ? 0 : 1, clouds: !!quality.cloudShadows };
  const sunLevel = () => SUN_I * (baked ? 1 - state.inside : 1) * (1 - .22 * state.hold);
  placeBounce(quality);
  const apply = () => {
    const level = state.level;
    for (const s of rails) s.intensity = s.userData.base * level;
    ctx.lights.counter.intensity = 1.4 * level;
    if (ctx.lights.lamp) ctx.lights.lamp.intensity = 1.4 * level;
    if (ctx.lights.floorLamp) ctx.lights.floorLamp.intensity = 2.4 * level;
    ctx.baked?.setLevel(level);
    m.tube.color.setRGB(.96, 1, .98).multiplyScalar(.3 + 3.4 * level);
    m.bulb.color.setRGB(1, .86, .62).multiplyScalar(.25 + 3.8 * level);
    festoons.setLevel(level);
    const neonOn = state.neon;
    neonMat.color.setScalar(.05 + 3.6 * neonOn);   // faint tube outlines while off, white-hot tubes on
    neonLight.intensity = 3.6 * neonOn; neonLight2.intensity = 2.2 * neonOn;
    openMat.color.setScalar(.05 + 3 * neonOn); openLight.intensity = 2.2 * neonOn;
    lpMat.color.setScalar(.04 + 2.4 * neonOn);
    for (const mat of ctx.neonMaterials || []) mat.emissiveIntensity = (mat.userData.neonBase ?? 1) * neonOn;
    for (const l of ctx.neonLights || []) l.intensity = l.userData.base * neonOn;
  };
  out.getLevel = () => state.level;   // shop lights 0..1 (greenery.js dims the paper cutouts inside with it)
  // the shop probe is captured during the intro (world.js): lights and neon on for its renders, then back exactly as they were
  out.getLevels = () => ({ level: state.level, target: state.target, neon: state.neon, neonTarget: state.neonTarget });
  out.setLevels = (l) => { Object.assign(state, l); apply(); };
  out.setShopLights = (on, instant = false) => { state.target = on ? 1 : 0; if (instant) { state.level = state.target; apply(); } };
  out.setNeon = (on, instant = false) => { state.neonTarget = on ? 1 : 0; if (instant) { state.neon = state.neonTarget; apply(); } };
  // A record held right under the visitor's nose sits next to every light that stands behind the camera: dim them so it never blows out.
  out.setHold = (amount) => {
    state.hold = amount;
    for (const l of ctx.lights.bounce || []) l.intensity = (l.userData.base ?? BOUNCE) * (1 - .88 * amount);
    if (ctx.lights.street) ctx.lights.street.intensity = ctx.lights.street.userData.base * (1 - .9 * amount);
    skyFill.intensity = skyFill.userData.base * (1 - .45 * amount);
    sun.intensity = sunLevel();
    scene.environmentIntensity = ENV * (1 - .18 * amount);
  };
  // Tier step-down at runtime: drop the optional lights/softness (the rebuilt composer handles the passes).
  out.setQuality = (q) => {
    placeBounce(q);
    state.clouds = !!q.cloudShadows;
    skyFill.userData.base = q.skyFill ? SKY_FILL : 0; skyFill.intensity = skyFill.userData.base * (1 - .45 * state.hold);
    // lights a lower tier does not carry leave the shader's light loop altogether (visible = false), not just dim to zero
    if (ctx.lights.street && !q.streetBounce) { ctx.lights.street.userData.base = 0; ctx.lights.street.intensity = 0; ctx.lights.street.visible = false; }
    if (ctx.lights.rim && !q.rim) { ctx.lights.rim.userData.base = 0; ctx.lights.rim.intensity = 0; ctx.lights.rim.visible = false; }
    sun.shadow.radius = q.sunSoft ?? 2;
    for (const l of rails) if (l.castShadow && (q.spotShadows ?? 0) < 1) { l.castShadow = false; l.shadow.map?.dispose(); l.shadow.map = null; }
  };
  out.update = (dt, elapsed) => {
    state.level += (state.target - state.level) * (1 - Math.exp(-3 * dt));
    // neon: stuttering ignition then a faint breathing hum
    if (state.neonTarget > state.neon) state.flicker += dt;
    // reduced motion: a plain smooth ramp (no ~10 Hz stutter, no hum) and frozen shaft/dust drift
    const motion = ctx.reducedMotion ? 0 : 1;
    const ignite = state.neonTarget > .5 ? Math.min(1, state.flicker / 1.1) : 0;
    const stutter = ignite < 1 && motion ? (Math.sin(elapsed * 61) > .2 || Math.sin(elapsed * 23) > .5 ? 1 : .08) : 1;
    state.neon = state.neonTarget > .5 ? ignite * stutter * (.96 + Math.sin(elapsed * 2.1) * .04 * motion) : state.neon * (1 - Math.min(1, dt * 8));
    if (state.neonTarget < .5) state.flicker = 0;
    apply();
    if (canopy && !ctx.reducedMotion) {
      const sway = canopy.userData.sway ||= { right: new THREE.Vector3(), up: new THREE.Vector3() };
      sway.right.set(1, 0, 0).applyQuaternion(canopy.quaternion); sway.up.set(0, 1, 0).applyQuaternion(canopy.quaternion);
      canopy.position.copy(canopy.userData.home).addScaledVector(sway.right, Math.sin(elapsed * .21) * .5 + Math.sin(elapsed * .53) * .08).addScaledVector(sway.up, Math.sin(elapsed * .17) * .22);
    }
    const drift = motion ? elapsed : 0;
    for (const mat of shaftMats) { mat.uniforms.uTime.value = drift; }
    if (dust) dust.material.uniforms.uTime.value = drift;
    CLOUD_SHADOW.update(elapsed, state.clouds && motion ? CLOUD_DEPTH : 0);   // the street's drifting cloud shadows (off: low, reduced motion)
  };
  // baked shop: the sun only lights the street; it fades as the visitor comes in (world.js passes its eye-adaptation "inside" factor)
  out.setInside = (k) => { if (!baked || Math.abs(k - state.inside) < 1e-3) return; state.inside = k; sun.intensity = sunLevel(); };
  out.setShaftIntensity = (v) => { for (const mat of shaftMats) mat.uniforms.uIntensity.value = v; };
  out.dust = dust;
  out.festoons = festoons.group;
  out.shafts = shaftGroup;
  out.sun = sun;
  out.skyFill = skyFill;
  out.apply = apply;
  apply();
  return out;
}
