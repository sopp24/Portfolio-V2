// The drawn cast as paper cutouts (phase 9b: "2D hand-drawn paper cutouts living in the 3D shop", Paper Mario style). Each character is a
// sheet of drawings (assets/sprites/characters/<id>.json + webp atlas, baked by scripts/sprites from the rigged 3D characters): views
// (front, three-quarter, side, back; the other side is the same drawing mirrored) x poses, plus small patches for blinking and talking.
// At runtime a character is ONE quad:
//   * cylindrical billboard (in the vertex shader, so every camera - the floor mirror, the AO pre-pass - sees it upright and facing it),
//     with a slight paper curl and a sway from the feet;
//   * the drawing chosen from the camera's angle around the character (cutout-logic.js selectView, with hysteresis); a change of drawing
//     or side plays the paper FLIP (the card's width goes to 0 and back, swapping at the middle);
//   * blink / mouth patches replace the eye and mouth regions of the drawing (no extra draw);
//   * a hi-res bust (the shopkeeper's chat close-up) replaces the upper part of the drawing when the camera is close;
//   * the scene's light only as a gentle tint (warmer on the sun side): the drawn colours stay as drawn;
//   * pulled a little towards the camera in depth (`pull`, same projection): a turned card never dips into the shelf behind it;
//   * alpha-tested (no blending): it writes depth, and the postfx mask "no ink, no smoothing" (alpha 0.25) like the decor's paper cards;
//   * phase 13, in-betweens: two drawings at once, cross-faded (where both are paper, their colours mix; where only one is, a dithered
//     dissolve): between the drawings of a loop (the walks, digging...) and for a short moment when the pose changes, so the cast moves like
//     a hand-animated film rather than a slideshow;
//   * phase 18, secondary motion: when the card moves across the view or turns, its outer edges (hair, a hem, a sleeve) trail a little and
//     swing back (a damped spring in update(), a vertex bend in the shader); the middle of the card, the face, never moves.
import * as THREE from "three";
import { viewAngle, selectView, flipState, loopFrame, phaseFrame, phaseBlend, loopBlend, poseFade } from "./cutout-logic.js";

const SPRITE_BASE = new URL("../../assets/sprites/characters/", import.meta.url).href;

// ------------------------------------------------------------------------------------------------ the main camera
// The view (which drawing) follows the visitor's camera, not every camera that renders the scene (the floor mirror, the probe capture).
let mainCamera = null;
export function setCutoutCamera(camera) { mainCamera = camera || null; }

// The quality tier: the low tier loads the half-size sheets. people.js knows the tier (ctx.quality) and hands it over; loaders that do not
// (the street walkers, built by room.js) wait for it, for `timeout` ms at most (then the full-size sheets).
let tierLow = null, tierResolve = null;
const tierReady = new Promise((r) => { tierResolve = r; });
export function setCutoutTier(qualityId) { if (tierLow === null) { tierLow = qualityId === "low"; tierResolve(tierLow); } }
export function cutoutTierLow({ timeout = 15000 } = {}) {
  if (tierLow !== null) return Promise.resolve(tierLow);
  return Promise.race([tierReady, new Promise((r) => setTimeout(() => r(false), timeout))]);
}

// ------------------------------------------------------------------------------------------------ loading
const sheets = new Map();
const loader = new THREE.TextureLoader();
function prepTexture(t, anisotropy = 4) {
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = true;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}
// phase 23: world.js uploads a late atlas in an idle task before the cutouts switch to it (the first frame that bound it uploaded it)
let lateUploader = null;
export function setLateUploader(fn) { lateUploader = typeof fn === "function" ? fn : null; }

/** Loads a character sheet: { meta, texture, hi() } (hi(): the hi-res bust atlas, loaded on first use). low = the half-size set. */
export function loadSheet(id, { base = SPRITE_BASE, low = false } = {}) {
  const key = base + id + (low ? ".low" : "");
  if (sheets.has(key)) return sheets.get(key);
  const p = (async () => {
    const res = await fetch(`${base}${id}${low ? ".low" : ""}.json`);
    if (!res.ok) throw new Error(`cutout: sheet "${id}" missing`);
    const meta = await res.json();
    const texture = prepTexture(await loader.loadAsync(new URL(meta.atlas, base).href));
    texture.name = "cutout:" + id;
    let hiPromise = null, hiTexture = null;
    const hi = () => {
      if (!meta.hiAtlas) return null;
      if (!hiPromise) hiPromise = loader.loadAsync(new URL(meta.hiAtlas, base).href).then((t) => { hiTexture = prepTexture(t); hiTexture.name = "cutout-hi:" + id; return hiTexture; }).catch(() => null);
      return hiTexture;
    };
    // phase 22: the drawings marked `late` (the shopkeeper's chores and gestures) are in a second atlas, loaded on demand (loadLate: people.js
    // asks once the visitor has been in the shop a few seconds). Until it is there those poses do not exist (index, has()): the character
    // never starts them, nothing pops in half drawn. Arrived, the index is rebuilt in place and `epoch` tells the cutouts to forget their caches.
    const sheet = { id, meta, texture, hi, index: indexSheet(meta, false), lateTexture: null, epoch: 0, loadLate: null };
    let latePromise = null;
    sheet.loadLate = () => {
      if (!meta.lateAtlas) return Promise.resolve(null);
      latePromise ??= loader.loadAsync(new URL(meta.lateAtlas, base).href).then(async (t) => {
        const late = prepTexture(t); late.name = "cutout-late:" + id;
        if (lateUploader) { try { await lateUploader(late); } catch { /* uploaded at first use */ } }
        sheet.lateTexture = late;
        Object.assign(sheet.index, indexSheet(meta, true));
        sheet.epoch++;
        return sheet.lateTexture;
      }).catch((error) => { latePromise = null; console.warn(`cutout: the late drawings of "${id}" could not be loaded`, error); return null; });
      return latePromise;
    };
    return sheet;
  })();
  sheets.set(key, p);
  p.catch(() => sheets.delete(key));
  return p;
}

// poses -> views -> frame; loops -> pose names (in the order they were drawn)
export function indexSheet(meta, withLate = true) {
  const poses = new Map(), loops = new Map(), hiPoses = new Set();
  for (const f of meta.frames) {
    if (f.late && !withLate) continue;
    if (!poses.has(f.pose)) poses.set(f.pose, new Map());
    poses.get(f.pose).set(f.view, f);
    if (f.hi) hiPoses.add(f.pose);
    const loop = f.loop || f.pose.replace(/\d+$/, "");
    if (!loops.has(loop)) loops.set(loop, []);
    if (!loops.get(loop).includes(f.pose)) loops.get(loop).push(f.pose);
  }
  // close up, a loop plays only its drawings that have a hi-res bust (when it has any): no sharp/soft flicker
  const hiLoops = new Map();
  for (const [loop, list] of loops) { const h = list.filter((p) => hiPoses.has(p)); if (h.length) hiLoops.set(loop, h); }
  return { poses, loops, hiLoops };
}

// ------------------------------------------------------------------------------------------------ shader
const VERT = /* glsl */`
#include <common>
#include <fog_pars_vertex>
uniform vec4 uRect;      // the drawing's rectangle in metres: x0, y0, width, height (x across the view, y up from the feet)
uniform float uFlipX;    // mirror (-1) x the flip's width (0..1)
uniform float uPull;     // depth pull towards the camera (metres)
uniform vec3 uBend;      // paper curl (metres at 1 m from the axis), sway amplitude (rad), sway phase
uniform float uLag;      // phase 18, secondary motion: how far the loose edges trail (metres, along the card)
varying vec2 vUv;
varying float vSide;     // -1 .. 1 across the card in world terms (the sun-side tint)
void main() {
  vec2 q = position.xy;  // unit plane 0..1
  vUv = q;
  vec3 o = modelMatrix[3].xyz;
  float s = length( modelMatrix[1].xyz );
  vec2 d = normalize( cameraPosition.xz - o.xz + vec2( 1e-4, 0.0 ) );
  vec3 right = vec3( d.y, 0.0, -d.x );
  float x = ( uRect.x + q.x * uRect.z ) * uFlipX;
  float y = uRect.y + q.y * uRect.w;
  // the card sways from the feet and curls a little (a paper cutout, not a screen)
  float sway = uBend.y * sin( uBend.z ) * y;
  float curl = uBend.x * x * x;
  // phase 18: hair and loose clothes trail a little when the figure turns or walks: only the card's outer edges (the face, the body's
  // middle never move: the close-up drawings stay sharp), more towards the top, none at the feet
  float lag = uLag * smoothstep( 0.16, 0.42, abs( x ) ) * smoothstep( 0.1, 1.8, y );
  vec3 world = o + right * ( x + sway * y + lag ) * s + vec3( 0.0, y * s, 0.0 ) - vec3( d.x, 0.0, d.y ) * curl * s;
  vSide = dot( right.xz, normalize( vec2( -0.5, 0.73 ) ) ) * sign( x + 1e-5 ) * clamp( abs( x ) / 0.35, 0.0, 1.0 );
  vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
  float z = -mvPosition.z;
  mvPosition.xyz *= max( z - uPull, 0.05 ) / max( z, 1e-3 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */`
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uMap;
uniform sampler2D uHiMap;
uniform sampler2D uLateMap;  // phase 22: the second atlas (the drawings marked late)
uniform vec2 uLate;          // 1 = drawing 0 / drawing 1 is in the late atlas
uniform vec4 uCell;          // the drawing in the atlas (uv: u0, v0, du, dv)
uniform vec4 uHiRect;        // the part of the drawing covered by the hi bust (frame uv: x, y, w, h); w = 0: none
uniform vec4 uHiCell;
uniform vec4 uP1Rect; uniform vec4 uP1Cell;   // eyes patch (frame uv rect, atlas cell; in the hi atlas when uP1Rect.w < 0 ... see uPatchHi)
uniform vec4 uP2Rect; uniform vec4 uP2Cell;   // mouth patch
uniform vec2 uPatchHi;       // 1 = the patch cell is in the hi atlas (eyes, mouth)
uniform vec3 uTint;          // the light: a gentle multiply
uniform vec3 uWarm;          // extra warmth on the sun side
uniform float uMask;         // the postfx mask written to alpha (0.25: no ink, no smoothing)
uniform float uNormalPass;   // 1 in an override pre-pass (GTAO normals): a flat normal facing the camera
uniform float uFade;         // 0..1: the card appears (a dithered dissolve: no blending, no sorting)
uniform vec4 uSub0;          // the drawing's place on the card (card uv: x, y, w, h): the card covers both drawings of a cross-fade
uniform vec4 uSub1;          // the second drawing (in-between / the pose it leaves)
uniform vec4 uCell2;
uniform float uMix;          // 0..1: the second drawing's share
varying vec2 vUv;
varying float vSide;
bool inRect( vec2 f, vec4 r ) { return r.z > 0.0 && f.x >= r.x && f.y >= r.y && f.x <= r.x + r.z && f.y <= r.y + r.w; }
vec2 cellUv( vec2 f, vec4 r, vec4 c ) { return c.xy + ( f - r.xy ) / r.zw * c.zw; }
float inUnit( vec2 u ) { return step( 0.0, u.x ) * step( 0.0, u.y ) * step( u.x, 1.0 ) * step( u.y, 1.0 ); }
void main() {
  vec2 f = vUv;
  vec2 f0 = ( f - uSub0.xy ) / uSub0.zw;
  vec2 u0 = uCell.xy + clamp( f0, 0.0, 1.0 ) * uCell.zw;
  vec4 c = uLate.x > 0.5 ? texture2D( uLateMap, u0 ) : texture2D( uMap, u0 );
  c.a *= inUnit( f0 );
  if ( inRect( f, uHiRect ) ) c = texture2D( uHiMap, cellUv( f, uHiRect, uHiCell ) );
  if ( inRect( f, uP1Rect ) ) { vec2 u = cellUv( f, uP1Rect, uP1Cell ); c = uPatchHi.x > 0.5 ? texture2D( uHiMap, u ) : uLate.x > 0.5 ? texture2D( uLateMap, u ) : texture2D( uMap, u ); }
  if ( inRect( f, uP2Rect ) ) { vec2 u = cellUv( f, uP2Rect, uP2Cell ); c = uPatchHi.y > 0.5 ? texture2D( uHiMap, u ) : uLate.x > 0.5 ? texture2D( uLateMap, u ) : texture2D( uMap, u ); }
  vec2 g = floor( mod( gl_FragCoord.xy, 4.0 ) );
  float th = ( mod( g.x + g.y * 2.0, 4.0 ) * 4.0 + mod( g.y * 3.0 + g.x, 4.0 ) + 0.5 ) / 16.0;
  if ( uMix > 0.0 ) {
    vec2 f1 = ( f - uSub1.xy ) / uSub1.zw;
    vec2 u1 = uCell2.xy + clamp( f1, 0.0, 1.0 ) * uCell2.zw;
    vec4 c1 = uLate.y > 0.5 ? texture2D( uLateMap, u1 ) : texture2D( uMap, u1 );
    c1.a *= inUnit( f1 );
    bool a0 = c.a >= 0.5, a1 = c1.a >= 0.5;
    if ( a0 && a1 ) c.rgb = mix( c.rgb, c1.rgb, uMix );
    else if ( a1 ) { if ( th < uMix ) c = c1; }
    else if ( a0 && th < uMix ) c.a = 0.0;
  }
  if ( c.a < 0.5 ) discard;
  if ( uFade < 1.0 && th > uFade ) discard;
  if ( uNormalPass > 0.5 ) { gl_FragColor = vec4( 0.5, 0.5, 1.0, 1.0 ); return; }
  vec3 col = c.rgb * uTint * ( 1.0 + uWarm * max( vSide, 0.0 ) );
  gl_FragColor = vec4( col, uMask );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// ------------------------------------------------------------------------------------------------ the cutout
const NONE = new THREE.Vector4(0, 0, 0, 0);
// phase 18, secondary motion: metres of trail per m/s across the view and per rad/s of turn, the spring (stiffness, damping: a soft
// overshoot, ~1.2 Hz) and the most the edges ever trail
const SEC = { walk: 0.022, turn: 0.012, k: 55, damp: 8.5, max: 0.035 };
/**
 * A drawn character. opts: { name, pull (m), curl, sway, tint [r,g,b], warm [r,g,b], mask, flipTime (s), hysteresis (deg), hiBelow (the
 * camera's view height in metres under which the hi bust is used), defaultPose, fadeIn (s: the card dissolves in when it first shows) }.
 * root: place it at the character's feet and turn it (rotation.y) like the 3D character (0 = facing +z).
 */
export function createCutout(sheet, opts = {}) {
  const { meta, index } = sheet;
  // blend: the in-between width of a loop step (0: none); poseFade: the cross-fade when the pose changes (s, 0: none)
  // secondary: the trailing edges (phase 18; off on the low tier and under reduced motion: the caller passes secondary: false)
  const o = { pull: 0.15, curl: 0.05, sway: 0.006, tint: [1, 1, 1], warm: [0.05, 0.03, 0.0], mask: 0.25, flipTime: 0.2, hysteresis: 9, hiBelow: 2.4, fadeIn: 0.5, blend: 0.45, poseFade: 0.14, secondary: true, ...opts };
  if (tierLow) o.secondary = false;
  const root = new THREE.Group();
  root.name = o.name || "cutout:" + meta.id;
  // (phase 18: enough rows and columns for the trailing edges to bend smoothly while the middle column stays put)
  const geometry = o.secondary ? new THREE.PlaneGeometry(1, 1, 12, 8).translate(0.5, 0.5, 0) : new THREE.PlaneGeometry(1, 1, 6, 1).translate(0.5, 0.5, 0);
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uMap: { value: null }, uHiMap: { value: null }, uCell: { value: new THREE.Vector4() }, uHiRect: { value: new THREE.Vector4() }, uHiCell: { value: new THREE.Vector4() },
    uP1Rect: { value: new THREE.Vector4() }, uP1Cell: { value: new THREE.Vector4() }, uP2Rect: { value: new THREE.Vector4() }, uP2Cell: { value: new THREE.Vector4() },
    uPatchHi: { value: new THREE.Vector2() }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uFlipX: { value: 1 }, uPull: { value: o.pull },
    uBend: { value: new THREE.Vector3(o.curl, o.sway, 0) }, uLag: { value: 0 }, uTint: { value: new THREE.Color(...o.tint) }, uWarm: { value: new THREE.Color(...o.warm) },
    uMask: { value: o.mask }, uNormalPass: { value: 0 }, uFade: { value: o.fadeIn > 0 ? 0 : 1 },
    uSub0: { value: new THREE.Vector4(0, 0, 1, 1) }, uSub1: { value: new THREE.Vector4(0, 0, 1, 1) }, uCell2: { value: new THREE.Vector4() }, uMix: { value: 0 },
    uLateMap: { value: null }, uLate: { value: new THREE.Vector2() }
  }]);
  uniforms.uMap.value = sheet.texture;
  uniforms.uHiMap.value = sheet.texture;
  uniforms.uLateMap.value = sheet.lateTexture || sheet.texture;
  let epoch = sheet.epoch ?? 0;
  const material = new THREE.ShaderMaterial({ name: "cutout", vertexShader: VERT, fragmentShader: FRAG, uniforms, fog: true, side: THREE.DoubleSide });
  material.allowOverride = false;          // override pre-passes (GTAO normals) draw it with this material: alpha-tested, see uNormalPass
  material.userData.paper = true;          // it writes its own postfx mask (world.js markInkMasks leaves it alone)
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = (o.name || meta.id) + "-card";
  mesh.frustumCulled = false;              // billboarded in the vertex shader: the geometry's bounds mean nothing
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.raycast = () => {};                 // picking uses proxies
  mesh.userData.noInk = true;
  root.userData.noInk = true;
  mesh.onBeforeRender = (renderer, scene) => { uniforms.uNormalPass.value = scene?.overrideMaterial ? 1 : 0; };
  root.add(mesh);

  const views = meta.views;
  const st = {
    pose: o.defaultPose || meta.frames[0].pose, loop: null, altLoop: null, loopTime: 0, fps: 0, pingPong: false, phase: null,
    shown: null, target: null, flipT: -1, face: { blink: 0, mouth: null }, time: Math.random() * 10, useHi: false, fade: o.fadeIn > 0 ? 0 : 1,
    seenLoop: null, seenPose: null, lastFrame: null, fromFrame: null, fromT: 0
  };
  const blendOut = { a: 0, b: 0, t: 0 };
  const tmpP = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpE = new THREE.Euler(), tmpC = new THREE.Vector3();
  const flip = { scale: 1, swapped: true, done: true };
  // phase 18, secondary motion: a damped spring driven by how fast the card moves across the view and turns (no allocation per frame)
  const sec = { lag: 0, v: 0, x: 0, z: 0, yaw: 0, known: false };

  // the frame for a pose in a view (or the nearest view that has the pose; else the default pose)
  function frameFor(pose, view) {
    const byView = index.poses.get(pose) || index.poses.get(o.defaultPose) || index.poses.values().next().value;
    if (byView.has(view)) return byView.get(view);
    const def = index.poses.get(o.defaultPose || meta.frames[0].pose);
    if (def?.has(view)) return def.get(view);
    return byView.values().next().value;
  }
  function currentPose(loop = st.loop) {
    if (loop) {
      const list = (st.useHi && index.hiLoops.get(loop)) || index.loops.get(loop) || [st.pose];
      const k = st.phase !== null ? phaseFrame(list.length, st.phase) : loopFrame(list.length, st.loopTime, st.fps, st.pingPong);
      return list[k];
    }
    return st.pose;
  }
  // the views that have this pose drawn (cached: the per-frame update allocates nothing)
  const viewCache = new Map();
  function viewsFor(pose, alt = null) {
    const key = alt ? pose + "|" + alt : pose;
    let v = viewCache.get(key);
    if (!v) {
      const byView = index.poses.get(pose);
      v = byView ? [...byView.keys()] : views;
      if (alt) v = [...new Set([...v, ...viewsFor(alt)])];
      viewCache.set(key, v);
    }
    return v;
  }

  const W = meta.size[0], H = meta.size[1];
  // atlas uv of a cell (cached on the cell array itself)
  const uvOf = (cell, hiAtlas = false, late = false) => {
    if (!cell.uv) {
      const w = hiAtlas ? meta.hiSize[0] : late ? meta.lateSize[0] : W, h = hiAtlas ? meta.hiSize[1] : late ? meta.lateSize[1] : H;
      cell.uv = [cell[0] / w, 1 - (cell[1] + cell[3]) / h, cell[2] / w, cell[3] / h];
    }
    return cell.uv;
  };
  const setV4 = (v, a) => v.set(a[0], a[1], a[2], a[3]);
  // patches: the eyes when blinking, the mouth shape when talking (patch px: top-down, in its frame's pixels -> frame uv)
  // the card's rectangle (metres): the drawing's, or the union of both drawings while cross-fading
  const card = { x0: 0, y0: 0, w: 1, h: 1 };
  function setPatch(frame, hi, rect, cell, flag, name) {
    const src = hi || frame;
    const p = name ? src.patches?.[name] : null;
    if (!p) { rect.copy(NONE); return; }
    const r = frame.rect;
    const ppm = hi ? meta.hiPpm : meta.ppm;
    const fx0 = hi ? hi.rect[0] : r[0], fy1 = hi ? hi.rect[3] : r[3];
    const x0 = fx0 + p.px[0] / ppm, y1 = fy1 - p.px[1] / ppm, x1 = x0 + p.px[2] / ppm, y0 = y1 - p.px[3] / ppm;
    rect.set((x0 - card.x0) / card.w, (y0 - card.y0) / card.h, (x1 - x0) / card.w, (y1 - y0) / card.h);
    setV4(cell, uvOf(p.cell, !!hi, !hi && !!frame.late));
    uniforms.uPatchHi.value.setComponent(flag, hi ? 1 : 0);
  }
  const setSub = (v, r) => v.set((r[0] - card.x0) / card.w, (r[1] - card.y0) / card.h, (r[2] - r[0]) / card.w, (r[3] - r[1]) / card.h);
  function apply(frame, mirror, scale, frame2 = null, mix = 0) {
    const r = frame.rect;
    const two = !!frame2 && frame2 !== frame && mix > 0.002;
    let x0 = r[0], y0 = r[1], x1 = r[2], y1 = r[3];
    if (two) { const q = frame2.rect; x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[2]); y1 = Math.max(y1, q[3]); }
    card.x0 = x0; card.y0 = y0; card.w = x1 - x0; card.h = y1 - y0;
    uniforms.uRect.value.set(x0, y0, card.w, card.h);
    uniforms.uFlipX.value = (mirror ? -1 : 1) * Math.max(0.0, scale);
    setV4(uniforms.uCell.value, uvOf(frame.cell, false, !!frame.late));
    uniforms.uLate.value.set(frame.late ? 1 : 0, two && frame2.late ? 1 : 0);
    setSub(uniforms.uSub0.value, r);
    if (two) { setSub(uniforms.uSub1.value, frame2.rect); setV4(uniforms.uCell2.value, uvOf(frame2.cell, false, !!frame2.late)); uniforms.uMix.value = Math.min(1, mix); }
    else uniforms.uMix.value = 0;
    // the hi bust
    const hiTex = st.useHi && frame.hi ? sheet.hi() : null;
    const hi = hiTex ? frame.hi : null;
    if (hi) {
      uniforms.uHiMap.value = hiTex;
      setSub(uniforms.uHiRect.value, hi.rect);
      setV4(uniforms.uHiCell.value, uvOf(hi.cell, true));
    } else uniforms.uHiRect.value.copy(NONE);
    setPatch(frame, hi, uniforms.uP1Rect.value, uniforms.uP1Cell.value, 0, st.face.blink > 0.5 ? "blink" : null);
    setPatch(frame, hi, uniforms.uP2Rect.value, uniforms.uP2Cell.value, 1, st.face.mouth);
  }

  function updateLag(dt, cp) {
    if (dt <= 0) return;
    const dx = tmpP.x - sec.x, dz = tmpP.z - sec.z;
    let yawRate = 0, lateral = 0;
    if (sec.known) {
      const speed = Math.hypot(dx, dz) / dt;
      if (speed < 4) {                              // (a jump - the walk-in placed at the door - is not motion)
        let ex = cp.x - tmpP.x, ez = cp.z - tmpP.z;
        const el = Math.hypot(ex, ez) || 1; ex /= el; ez /= el;
        lateral = (dx * ez - dz * ex) / dt;          // along the card's right (the shader's (d.y, -d.x))
        let dy = tmpE.y - sec.yaw;
        dy = dy > Math.PI ? dy - 2 * Math.PI : dy < -Math.PI ? dy + 2 * Math.PI : dy;
        yawRate = dy / dt;
      }
    }
    sec.x = tmpP.x; sec.z = tmpP.z; sec.yaw = tmpE.y; sec.known = true;
    const target = Math.max(-SEC.max, Math.min(SEC.max, -SEC.walk * lateral - SEC.turn * yawRate));
    sec.v += ((target - sec.lag) * SEC.k - sec.v * SEC.damp) * dt;
    sec.lag += sec.v * dt;
    if (Math.abs(sec.lag) > SEC.max * 1.3) { sec.lag = Math.sign(sec.lag) * SEC.max * 1.3; sec.v = 0; }
    if (Math.abs(sec.lag) < 1e-5 && Math.abs(sec.v) < 1e-4) { sec.lag = 0; sec.v = 0; }
    uniforms.uLag.value = sec.lag * tmpS.x;
  }
  const api = {
    root, mesh, material, sheet,
    /** Show one pose (a drawing name, e.g. "idle0", "glance"). */
    setPose(pose) { st.loop = null; st.altLoop = null; st.pose = pose; st.phase = null; return api; },
    /** Play a loop of drawings (the poses of one loop, e.g. "idle", "wave", "talk", "browse") at fps; pingPong plays back and forth. */
    play(loop, fps = 2, { pingPong = false, restart = false } = {}) {
      if (st.loop !== loop || restart || st.phase !== null) { st.loopTime = 0; }
      st.loop = loop; st.altLoop = null; st.fps = fps; st.pingPong = pingPong; st.phase = null;
      return api;
    },
    /** Drive a loop by a cyclic phase (radians): the walk cycles. altLoop: the same motion drawn in other views (front / back walk). */
    setPhase(loop, phase, altLoop = null) { st.loop = loop; st.altLoop = altLoop; st.phase = phase; return api; },
    /** blink: 0..1 (> 0.5 shows the closed eyes), mouth: null | "a" | "i" | "u" | "e" | "o" */
    setFace({ blink, mouth } = {}) { if (blink !== undefined) st.face.blink = blink; if (mouth !== undefined) st.face.mouth = mouth; return api; },
    setTint(rgb) { uniforms.uTint.value.setRGB(rgb[0], rgb[1], rgb[2]); return api; },
    /** Dissolve in again, as on first show (phase 23: the walk-in, every visit, not only its first). */
    fadeInAgain() { if (o.fadeIn > 0) { st.fade = 0; uniforms.uFade.value = 0; } return api; },
    setWarm(rgb) { uniforms.uWarm.value.setRGB(rgb[0], rgb[1], rgb[2]); return api; },
    /** The drawn poses this sheet has. */
    has(pose) { return index.poses.has(pose); },
    /** phase 22: load the sheet's late drawings (chores, gestures) now; resolves when they can be played (null: none / failed). */
    loadLate() { return sheet.loadLate ? sheet.loadLate() : Promise.resolve(null); },
    loops() { return [...index.loops.keys()]; },
    /**
     * Per frame: dt (s), camera (the visitor's; defaults to setCutoutCamera's). Picks the drawing for the camera's angle (flipping when it
     * changes), advances the loop.
     */
    update(dt, camera = mainCamera) {
      dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
      if (sheet.epoch !== undefined && sheet.epoch !== epoch) { epoch = sheet.epoch; viewCache.clear(); uniforms.uLateMap.value = sheet.lateTexture || sheet.texture; }
      st.time += dt;
      if (st.fade < 1) { st.fade = Math.min(1, st.fade + dt / o.fadeIn); uniforms.uFade.value = st.fade; }
      st.loopTime += dt;
      uniforms.uBend.value.z = st.time * 1.3;
      let theta = 0, viewHeight = Infinity;
      if (camera) {
        root.updateWorldMatrix(true, false);
        root.matrixWorld.decompose(tmpP, tmpQ, tmpS);
        tmpE.setFromQuaternion(tmpQ, "YXZ");
        const cp = camera.getWorldPosition ? camera.getWorldPosition(tmpC) : camera;
        theta = viewAngle(tmpE.y, tmpP, cp);
        st.theta = theta;
        if (o.secondary) updateLag(dt, cp);
        const dist = Math.hypot(cp.x - tmpP.x, cp.y - (tmpP.y + 1.5 * tmpS.y), cp.z - tmpP.z);
        if (camera.isPerspectiveCamera) viewHeight = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      }
      st.useHi = viewHeight < o.hiBelow;
      let pose = currentPose();
      const poseViews = st.altLoop ? viewsFor(pose, currentPose(st.altLoop)) : viewsFor(pose);
      const want = selectView(theta, poseViews, st.target, o.hysteresis);
      if (!st.shown) { st.shown = want; st.target = want; }
      if (want.view !== st.target.view || want.mirror !== st.target.mirror) { st.target = want; st.flipT = 0; }
      let scale = 1;
      if (st.flipT >= 0) {
        st.flipT += dt;
        const fs = flipState(st.flipT, o.flipTime, flip);
        scale = fs.scale;
        if (fs.swapped) st.shown = st.target;
        if (fs.done) st.flipT = -1;
      }
      let loopUsed = st.loop;
      if (st.altLoop && !index.poses.get(pose)?.has(st.shown.view)) { pose = currentPose(st.altLoop); loopUsed = st.altLoop; }
      // phase 13, in-betweens: within a loop, the next drawing dissolves in over the middle of the step (not while flipping, close up on
      // the hi bust, or with a mouth / blink patch showing: those belong to one drawing)
      let frame2 = null, mix = 0;
      const calm = st.flipT < 0 && !st.useHi && !st.face.mouth && !(st.face.blink > 0.5);
      if (o.blend > 0 && loopUsed && calm) {
        const list = index.loops.get(loopUsed);
        if (list && list.length > 1) {
          if (st.phase !== null) phaseBlend(list.length, st.phase, o.blend, blendOut);
          else loopBlend(list.length, st.loopTime, st.fps, st.pingPong, o.blend, blendOut);
          // the drawing shown is the step's first one, blended towards the next (at width 0 this is the plain loop)
          pose = list[blendOut.a];
          if (blendOut.t > 0.002) { frame2 = frameFor(list[blendOut.b], st.shown.view); mix = blendOut.t; }
        }
      }
      st.poseShown = mix > 0.5 && frame2 ? frame2.pose : pose;
      const frame = frameFor(pose, st.shown.view);
      // a new pose: the old drawing dissolves out for a moment (not across a paper flip: the flip is the transition)
      // (what was asked by the end of the frame counts: several calls in one frame, e.g. an act then a glance over it, are one change)
      if (st.loop !== st.seenLoop || (st.loop === null && st.pose !== st.seenPose)) {
        st.seenLoop = st.loop; st.seenPose = st.pose;
        if (o.poseFade > 0 && st.lastFrame && st.flipT < 0 && !st.useHi && st.lastView === st.shown.view && st.lastMirror === st.shown.mirror) { st.fromFrame = st.lastFrame; st.fromT = 0; }
      }
      if (st.fromFrame) {
        st.fromT += dt;
        const k = poseFade(st.fromT, o.poseFade);
        if (k <= 0 || st.flipT >= 0 || st.useHi) st.fromFrame = null;
        else if (st.fromFrame !== frame) { frame2 = st.fromFrame; mix = k; }
      }
      st.lastFrame = frame; st.lastView = st.shown.view; st.lastMirror = st.shown.mirror;
      apply(frame, st.shown.mirror, scale, frame2, mix);
      return api;
    },
    /** state for tests / debugging */
    state() { return { pose: st.poseShown || currentPose(), theta: st.theta, view: st.shown?.view, mirror: st.shown?.mirror, flipping: st.flipT >= 0, hi: st.useHi, lag: uniforms.uLag.value }; },
    dispose() { geometry.dispose(); material.dispose(); }
  };
  return api;
}

// ------------------------------------------------------------------------------------------------ soft contact shadow
let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  // phase 14: the cool blue-violet of the painted decor's shadows (not a grey smudge), with a denser core under the feet
  grad.addColorStop(0, "rgba(44,36,86,0.62)"); grad.addColorStop(0.35, "rgba(48,40,92,0.4)"); grad.addColorStop(0.7, "rgba(52,44,96,0.14)"); grad.addColorStop(1, "rgba(52,44,96,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c); blobTex.colorSpace = THREE.SRGBColorSpace;
  return blobTex;
}
/** A soft ellipse under the feet (width x depth metres): one tiny transparent draw. */
export function createContactShadow(width = 0.7, depth = 0.4, opacity = 0.8) {
  const geo = new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(0, 0.004, 0);
  const mat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, name: "cutout-shadow" });
  mat.userData.paper = true;
  const m = new THREE.Mesh(geo, mat);
  m.name = "cutout-shadow"; m.renderOrder = 1; m.raycast = () => {}; m.userData.noInk = true;
  return m;
}
