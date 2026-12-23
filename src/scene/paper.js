// Paper cutouts in 3D (ART_DIRECTION.md section 11): flat painted cards with a cream paper edge (the edge is painted in the
// atlas: scripts/blender/decor_sprites.py), standing, hanging or billboarding in the world, swaying gently, each with a faint cast shadow
// (a darker, blurred copy of its silhouette just behind it, or a soft ellipse on the ground). One atlas, one InstancedMesh for every card
// and one for every shadow: two draw calls per layer, whatever the number of cards.
//
// Generic: the decor (greenery.js) uses it; anything else that wants the paper-cutout look can reuse it.
//
//   const atlas = await loadPaperAtlas(new URL("../../assets/sprites/decor/", import.meta.url), { low });
//   const layer = createPaperCards(atlas, cards, { name: "decor-inside" });
//   scene.add(layer.group); ...; layer.update(elapsedSeconds); ...; layer.dispose();
//
// A card: { frame: "leafy",            frame name in the atlas json (its pivot: bottom = stands on its lower edge, top = hangs from its
//                                      upper edge, center)
//           position: [x, y, z],        world metres (the pivot point)
//           height: 1.2,                metres (width follows the frame's aspect; `width` overrides)
//           yaw: 0,                     card facing (radians about +y; 0 = faces +z)
//           lean: 0,                    tips the card's top back, away from its face (radians): a cushion against a sofa back, seen
//                                      from a standing eye height above it
//           mode: "fixed" | "billboard" | "flutter" | "turn"   billboard: turns about y to face the camera; flutter: billboard + wing beat
//                                      + drift; turn: keeps its yaw until the camera is more than `turn` off its axis, then turns
//                                      just enough to stay within it (never seen edge-on: floor plants, flower clumps, the bench)
//           turn: .6,                   turn mode: the largest view angle off the card's axis (radians, default ~34 deg)
//           cross: false,               a second card at 90 deg through the same point (bushy plants seen from every side; instanced too)
//           sway: .05, speed: 1, phase,  gentle bend (local units at the free end), its speed and phase (random by default)
//           flip: false,                mirror the card
//           tint: [r, g, b],            multiplies the painted colour (light level: shade < 1 < sun)
//           shadow: "drop" | "ground" | "none",   drop: a soft copy behind the card (on the wall it stands against); ground: an ellipse
//           shadowOffset: [x, y, z],    drop shadow offset in the card's own frame (x right, y up, z out of the card; default [.05,-.04,-.03])
//           shadowSize: [w, d] }        ground ellipse size in metres (default: .9 x card width, .35 x card width)
// Options: { name, shadowAlpha (.3), shadowColor, noInk (true: the cards write the postfx mask "no ink, no smoothing": the paper edge is
//            their line), wind (0..1: the street's gusts on every card), breeze ({ x, z, radius, strength }: the gusts on the cards near a
//            point only, e.g. the draught at an open door) }
import * as THREE from "three";

const VERT = /* glsl */`
#include <common>
#include <fog_pars_vertex>
attribute vec4 aFrame;    // u0, v0, du, dv (du < 0: mirrored)
attribute vec4 aSway;     // amplitude, phase, speed, mode (0 fixed, 1 billboard, 2 flutter, 3 turn + the largest view angle / 10)
attribute vec4 aTint;     // rgb tint, pivot (0 bottom, 1 top, .5 centre)
uniform float uTime;
uniform float uWind;      // the street's breeze (0 indoors): gusts travelling down the street, coming and going
uniform vec4 uBreeze;     // a local draught (the open door): centre x, z, reach (m), strength; the cards within it catch the gusts too
varying vec2 vUv;
varying vec3 vTint;
varying float vMove;
void main() {
  vec3 p = position;                       // unit plane: x -.5 .. .5, y 0 .. 1
  float pivot = aTint.w;
  p.y -= pivot;
  float centre = step(.25, pivot) * step(pivot, .75);
  float w = mix(abs(p.y), .55, centre);    // 0 at the pivot -> 1 at the free end
  float mode = aSway.w;
  float t = uTime * aSway.z + aSway.y;
  float s = aSway.x * (sin(t) + .4 * sin(t * 2.17 + 1.3)) * w * w;
  vec3 io = instanceMatrix[3].xyz;
  float gust = .5 + .5 * sin(dot(io.xz, vec2(.31, .17)) - uTime * .8);
  gust *= .6 + .4 * sin(uTime * .21 + io.x * .05);
  float wind = uWind + uBreeze.w * (1. - smoothstep(uBreeze.z * .4, uBreeze.z, distance(io.xz, uBreeze.xy)));
  s *= 1. + wind * (2.4 * gust * gust - .3);
  p.x += s;
  p.z += s * .4;
  if (mode > 1.5 && mode < 2.5) p.x *= .18 + .82 * abs(sin(uTime * 10.5 + aSway.y * 3.));   // wing beat
  vec3 world;
  if (mode > 2.5) {
    // turn: the card's own frame, turned about y by just what keeps the camera within the limit of its axis (continuous everywhere but
    // straight behind the card, where nobody stands: these cards stand against walls, in corners, on counters)
    vec3 o = instanceMatrix[3].xyz;
    float lim = fract(mode) * 10.;
    vec2 nrm = normalize(instanceMatrix[2].xz + vec2(1e-6));
    vec2 d = normalize(cameraPosition.xz - o.xz + vec2(1e-4));
    float a = atan(nrm.x * d.y - nrm.y * d.x, dot(nrm, d));   // signed angle from the card's normal to the camera (about -y)
    float turn = a - clamp(a, -lim, lim);
    float c = cos(turn), sn = sin(turn);
    mat2 rot = mat2(c, sn, -sn, c);           // rotation by +turn in the (x, z) plane
    vec3 X = instanceMatrix[0].xyz, Y = instanceMatrix[1].xyz, Z = instanceMatrix[2].xyz;
    X.xz = rot * X.xz; Y.xz = rot * Y.xz; Z.xz = rot * Z.xz;   // (Y.xz: a leaning card)
    world = o + X * p.x + Y * p.y + Z * p.z;
  } else if (mode > .5) {
    vec3 o = instanceMatrix[3].xyz;
    float lx = length(instanceMatrix[0].xyz), ly = length(instanceMatrix[1].xyz);
    if (mode > 1.5) o += vec3(sin(t * .31) * .6, sin(t * .53) * .2 + .06 * sin(t * 1.9), cos(t * .23) * .5);
    vec2 d = normalize(cameraPosition.xz - o.xz + vec2(1e-4));
    vec3 right = vec3(d.y, 0., -d.x);
    world = o + right * p.x * lx + vec3(0., p.y * ly, 0.) + vec3(d.x, 0., d.y) * p.z * lx;
  } else {
    world = (instanceMatrix * vec4(p, 1.)).xyz;
  }
  vec4 mvPosition = viewMatrix * modelMatrix * vec4(world, 1.);
  gl_Position = projectionMatrix * mvPosition;
  vUv = aFrame.xy + vec2(uv.x * aFrame.z, uv.y * aFrame.w);
  vTint = aTint.rgb;
  vMove = step(1e-4, aSway.x) + step(1.5, mode) * step(mode, 2.5);   // swaying or fluttering: tagged for the TAA (postfx.js)
  #include <fog_vertex>
}`;

const FRAG = /* glsl */`
#include <common>
#include <fog_pars_fragment>
uniform sampler2D map;
uniform float uShadow, uMask, uMaskMove, uLevel;
uniform vec3 uShadowColor;
varying vec2 vUv;
varying vec3 vTint;
varying float vMove;
void main() {
  if (uShadow > 0.) {
    float a = texture2D(map, vUv, 2.).a * uShadow;
    if (a < .004) discard;
    gl_FragColor = vec4(uShadowColor, a);
  } else {
    vec4 c = texture2D(map, vUv);
    if (c.a < .5) discard;
    gl_FragColor = vec4(c.rgb * vTint * uLevel, vMove > .5 ? uMaskMove : uMask);
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const PIVOT = { bottom: 0, top: 1, center: .5 };

/** Loads `decor.json` + its atlas from `base` (a URL ending in "/"); `low` takes the half-size atlas. */
export async function loadPaperAtlas(base, { low = false, anisotropy = 4, name = "decor" } = {}) {
  const meta = await (await fetch(new URL(`${name}.json`, base))).json();
  const texture = await new THREE.TextureLoader().loadAsync(new URL(low ? `${name}-1k.webp` : `${name}.webp`, base).href);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.flipY = true;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return { texture, meta };
}

function frameOf(atlas, name) {
  const f = atlas.meta.frames[name];
  if (!f) throw new Error(`paper: no frame "${name}"`);
  const [W, H] = atlas.meta.size, [x, y, w, h] = f.rect;
  // flipY texture: v grows upward from the bottom row of the image
  return { u0: x / W, v0: 1 - (y + h) / H, du: w / W, dv: h / H, aspect: w / h, pivot: PIVOT[f.pivot] ?? 0 };
}

function makeMaterial(atlas, shadow, { shadowAlpha, shadowColor, mask, maskMove, wind = 0, breeze = null }) {
  return new THREE.ShaderMaterial({
    name: shadow ? "paper-shadow" : "paper-card",
    vertexShader: VERT, fragmentShader: FRAG, fog: true, side: THREE.DoubleSide,
    transparent: shadow, depthWrite: !shadow,
    polygonOffset: shadow, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      map: { value: null }, uTime: { value: 0 }, uLevel: { value: 1 }, uShadow: { value: shadow ? shadowAlpha : 0 }, uMask: { value: mask }, uMaskMove: { value: maskMove },
      uShadowColor: { value: new THREE.Color(...shadowColor) }, uWind: { value: wind },
      uBreeze: { value: breeze ? new THREE.Vector4(breeze.x, breeze.z, breeze.radius, breeze.strength ?? 1) : new THREE.Vector4(0, 0, 1, 0) }
    }])
  });
}

function instanced(atlas, material, rows) {
  const geo = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0);
  const n = Math.max(1, rows.length);
  const frame = new Float32Array(n * 4), sway = new Float32Array(n * 4), tint = new Float32Array(n * 4);
  const mesh = new THREE.InstancedMesh(geo, material, n);
  rows.forEach((r, i) => {
    frame.set(r.frame, i * 4); sway.set(r.sway, i * 4); tint.set(r.tint, i * 4);
    mesh.setMatrixAt(i, r.matrix);
  });
  mesh.count = rows.length;
  geo.setAttribute("aFrame", new THREE.InstancedBufferAttribute(frame, 4));
  geo.setAttribute("aSway", new THREE.InstancedBufferAttribute(sway, 4));
  geo.setAttribute("aTint", new THREE.InstancedBufferAttribute(tint, 4));
  material.uniforms.map.value = atlas.texture;
  mesh.frustumCulled = false;       // a handful of quads spread over the street: one draw, no culling bookkeeping
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Builds the cards (and their shadows) of one layer: two InstancedMeshes in `group`. */
export function createPaperCards(atlas, cards, { name = "paper", shadowAlpha = .3, shadowColor = [.1, .09, .17], noInk = true, wind = 0, breeze = null } = {}) {
  const rand = mulberry(cards.length * 7919 + 17);
  const cardRows = [], shadowRows = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  const off = new THREE.Vector3();
  const blob = atlas.meta.frames.blob ? frameOf(atlas, "blob") : null;
  // a crossed card: a second, slightly smaller card at 90 deg through the same point (it casts no second shadow)
  const all = cards.flatMap((c) => (c.cross ? [c, { ...c, cross: false, yaw: (c.yaw || 0) + Math.PI / 2, height: c.height * .94, flip: !c.flip, shadow: "none", phase: undefined }] : [c]));
  for (const c of all) {
    const f = frameOf(atlas, c.frame);
    const h = c.height, w = c.width ?? h * f.aspect;
    const mode = c.mode === "billboard" ? 1 : c.mode === "flutter" ? 2 : c.mode === "turn" ? 3 + Math.min(.157, Math.max(.001, c.turn ?? .6) / 10) : 0;
    const flip = !!c.flip;
    const frame = flip ? [f.u0 + f.du, f.v0, -f.du, f.dv] : [f.u0, f.v0, f.du, f.dv];
    const sway = [c.sway ?? .05, c.phase ?? rand() * 6.283, (c.speed ?? 1) * (.8 + .4 * rand()), mode];
    const tint = [...(c.tint || [1, 1, 1]), f.pivot];
    e.set(-(c.lean || 0), c.yaw || 0, c.roll || 0, "YXZ"); q.setFromEuler(e);
    pos.fromArray(c.position); scl.set(w, h, 1);
    m.compose(pos, q, scl);
    cardRows.push({ frame, sway, tint, matrix: m.clone() });
    const sh = c.shadow ?? (mode ? "none" : "drop");
    if (sh === "drop") {
      const o = c.shadowOffset || [.05, -.04, -.03];
      off.set(o[0], o[1], o[2]).applyQuaternion(q);
      m.compose(pos.clone().add(off), q, scl);
      shadowRows.push({ frame, sway, tint, matrix: m.clone() });
    } else if (sh === "ground" && blob) {
      const [gw, gd] = c.shadowSize || [w * .9, w * .35];
      e.set(-Math.PI / 2, c.yaw || 0, 0, "YXZ"); q.setFromEuler(e);
      const gp = new THREE.Vector3(c.position[0], (c.groundY ?? (f.pivot === 0 ? c.position[1] : 0)) + .006, c.position[2]);
      m.compose(gp, q, new THREE.Vector3(gw, gd, 1));
      shadowRows.push({ frame: [blob.u0, blob.v0, blob.du, blob.dv], sway: [0, 0, 0, 0], tint: [1, 1, 1, .5], matrix: m.clone() });
    }
  }
  const group = new THREE.Group();
  group.name = name;
  // mask .25 = no ink, no smoothing; .15 = the same, and moving (swaying): the TAA resolve keeps less history there (no ghost trails)
  const opts = { shadowAlpha, shadowColor, mask: noInk ? .25 : 1, maskMove: noInk ? .15 : 1, wind, breeze };
  const cardMesh = instanced(atlas, makeMaterial(atlas, false, opts), cardRows);
  cardMesh.name = `${name}-cards`;
  cardMesh.renderOrder = 1;
  group.add(cardMesh);
  let shadowMesh = null;
  if (shadowRows.length) {
    shadowMesh = instanced(atlas, makeMaterial(atlas, true, opts), shadowRows);
    shadowMesh.name = `${name}-shadows`;
    shadowMesh.renderOrder = 2;
    group.add(shadowMesh);
  }
  // the postfx mask scan (world.js markInkMasks) must leave these materials alone: they write their own mask
  group.traverse((o) => { if (o.material) o.material.userData.paper = true; });
  return {
    group, cards: cardMesh, shadows: shadowMesh, count: cardRows.length,
    update(time) {
      cardMesh.material.uniforms.uTime.value = time;
      if (shadowMesh) shadowMesh.material.uniforms.uTime.value = time;
    },
    /** light level of the whole layer (multiplies every card's tint; a uniform: free to call every frame) */
    setLevel(k) { cardMesh.material.uniforms.uLevel.value = k; },
    dispose() {
      for (const mesh of [cardMesh, shadowMesh]) if (mesh) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
    }
  };
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
