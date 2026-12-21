// The paper speech bubble (phase 10: "customers you can talk to"). Diegetic: a drawn cream paper card with an ink outline and a tail,
// cut out like the characters (a thin cream paper margin and a darker hairline round it), the text drawn crisp into a canvas texture.
//   * ONE quad, billboarded in the vertex shader (always facing the camera, upright on screen), anchored by the tip of its tail next to the
//     speaker's head; it opens on the side of the head with room on screen (the tail is redrawn on the other side when it must flip);
//   * sized for reading: its on-screen size is about constant (the world size follows the distance, clamped so it never towers over the
//     speaker nor shrinks to a stamp), it unfolds with a small paper pop and dissolves in / out (dithered: no blending, no sorting);
//   * pulled towards the camera in depth (same projection): it never dips into the speaker's card or the shelf behind;
//   * alpha-tested and opaque: it writes the postfx mask 0.5 (`markCrisp`'s contract: no painterly smoothing, sharpened) itself, and flags
//     its material so world.js never re-marks it (`userData.noInk` on the mesh: the decor's ink pass leaves it alone);
//   * the canvas is redrawn only when the text, the side or the language changes; the per-frame update allocates nothing.
import * as THREE from "three";
import { FONT } from "./artwork.js";
import { wrapText } from "./talk-core.js";

// phase 14 (the painted film): the paper margin round the card is a thin cream lip now (not a sticker border), the card a gouache cream
const INK = "#3a2620", PAPER = "#fbf0da", HAIR = "#a88c72", CARD = "#fbf0da";
// the bubble's layout in CSS pixels (the texture is drawn at DPR 2)
const L = { dpr: 2, font: 19, lineH: 24, maxText: 250, minText: 64, padX: 15, padY: 11, radius: 15, ink: 2.4, margin: 2.6, tailW: 20, tailH: 17, tailAt: 22, more: 9 };

// the height of a one-line card (CSS px, tail included): the reference of the world-size clamp
const ONE_LINE = L.lineH + 2 * L.padY + L.tailH + 2 * (L.margin + L.ink);

const VERT = /* glsl */`
uniform vec4 uRect;      // the card in units of its height, relative to the tail's tip: x0, y0, width, height (y up)
uniform vec2 uSize;      // world metres per unit: x (with the unfold), y
uniform float uPull;     // depth pull towards the camera (metres)
uniform vec2 uUv;        // the part of the (fixed-size) canvas the card covers, from its top-left corner
varying vec2 vUv;
void main() {
  vUv = vec2( uv.x * uUv.x, 1.0 - ( 1.0 - uv.y ) * uUv.y );
  vec3 o = modelMatrix[3].xyz;
  vec3 right = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] );
  vec3 up = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] );
  vec2 q = uRect.xy + position.xy * uRect.zw;
  vec3 world = o + right * q.x * uSize.x + up * q.y * uSize.y;
  vec4 mv = viewMatrix * vec4( world, 1.0 );
  float z = -mv.z;
  mv.xyz *= max( z - uPull, 0.05 ) / max( z, 1e-3 );
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */`
uniform sampler2D uMap;
uniform float uFade;
uniform float uMask;
uniform float uNormalPass;
varying vec2 vUv;
void main() {
  vec4 c = texture2D( uMap, vUv );
  if ( c.a < 0.5 ) discard;
  if ( uFade < 1.0 ) {
    vec2 g = floor( mod( gl_FragCoord.xy, 4.0 ) );
    float th = ( mod( g.x + g.y * 2.0, 4.0 ) * 4.0 + mod( g.y * 3.0 + g.x, 4.0 ) + 0.5 ) / 16.0;
    if ( th > uFade ) discard;
  }
  if ( uNormalPass > 0.5 ) { gl_FragColor = vec4( 0.5, 0.5, 1.0, 1.0 ); return; }
  gl_FragColor = vec4( c.rgb, uMask );
  #include <colorspace_fragment>
}`;

// a small seeded wobble for the hand-drawn outline
const wob = (i, seed) => { const h = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453; return h - Math.floor(h); };

/**
 * Draws a bubble into `canvas` (from its top-left corner; the canvas keeps its size: a texture's storage cannot grow): the lines of text,
 * tail on the left (side "right": the card opens to the right of the tip) or on the right. Returns { w, h, tipX, tipY } in CSS pixels
 * (tip: the tail's point, from the top-left corner).
 */
export function drawBubble(canvas, lines, { side = "right", more = false, font = FONT.ui, seed = 1 } = {}) {
  const g0 = canvas.getContext("2d");
  g0.font = `600 ${L.font}px ${font}`;
  const textW = Math.max(L.minText, ...lines.map((l) => g0.measureText(l).width));
  const cardW = Math.ceil(textW + 2 * L.padX + (more ? L.more : 0)), cardH = Math.ceil(lines.length * L.lineH + 2 * L.padY);
  const m = L.margin + L.ink;                       // room round the card for the ink and the paper margin
  const W = Math.min(cardW + 2 * m + 2, canvas.width / L.dpr), H = Math.min(cardH + L.tailH + 2 * m + 2, canvas.height / L.dpr);
  const g = canvas.getContext("2d");
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
  const x0 = m + 1, y0 = m + 1, x1 = x0 + cardW, y1 = y0 + cardH, r = L.radius;
  // the tail: from the bottom edge near the side of the tip, curving down to the tip
  const left = side === "right";
  const ta = left ? x0 + L.tailAt : x1 - L.tailAt, tb = left ? ta + L.tailW : ta - L.tailW;
  const tip = { x: left ? x0 + 3 : x1 - 3, y: y1 + L.tailH };
  // the outline: a rounded card with the tail, wobbling a little like a hand-drawn line
  const path = () => {
    g.beginPath();
    const pts = [];
    const arc = (cx, cy, a0, a1) => { for (let k = 0; k <= 6; k++) { const a = a0 + (a1 - a0) * (k / 6); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
    const edge = (ax, ay, bx, by, n) => { for (let k = 1; k < n; k++) pts.push([ax + (bx - ax) * (k / n), ay + (by - ay) * (k / n)]); };
    arc(x0 + r, y0 + r, Math.PI, Math.PI * 1.5);
    edge(x0 + r, y0, x1 - r, y0, 8);
    arc(x1 - r, y0 + r, -Math.PI / 2, 0);
    edge(x1, y0 + r, x1, y1 - r, 4);
    arc(x1 - r, y1 - r, 0, Math.PI / 2);
    // bottom edge, right to left, with the tail
    const [p, q] = left ? [tb, ta] : [ta, tb];
    edge(x1 - r, y1, Math.max(p, q), y1, 4);
    pts.push([Math.max(p, q), y1]);
    pts.push([left ? (tb + tip.x) / 2 + 2 : (tb + tip.x) / 2 - 2, (y1 + tip.y) / 2 + 1], [tip.x, tip.y], [left ? ta + 2 : ta - 2, y1 + L.tailH * 0.35]);
    pts.push([Math.min(p, q), y1]);
    edge(Math.min(p, q), y1, x0 + r, y1, 4);
    arc(x0 + r, y1 - r, Math.PI / 2, Math.PI);
    edge(x0, y1 - r, x0, y0 + r, 4);
    pts.forEach(([x, y], i) => {
      const j = (wob(i, seed) - 0.5) * 0.9;
      if (i) g.lineTo(x + j, y - j * 0.6); else g.moveTo(x + j, y - j * 0.6);
    });
    g.closePath();
  };
  g.lineJoin = "round"; g.lineCap = "round";
  // the paper margin (a cream cut edge round the ink, like the cutouts) with its darker hairline, then the card, then the ink
  path(); g.strokeStyle = HAIR; g.lineWidth = L.ink + 2 * L.margin + 1.6; g.stroke();
  path(); g.strokeStyle = PAPER; g.lineWidth = L.ink + 2 * L.margin; g.stroke();
  path(); g.fillStyle = CARD; g.fill();
  // a little paper tooth (seeded flecks)
  g.save(); path(); g.clip();
  for (let i = 0; i < 70; i++) {
    g.fillStyle = i % 3 ? "rgba(120,90,60,0.05)" : "rgba(255,255,255,0.35)";
    g.fillRect(x0 + wob(i, seed + 3) * cardW, y0 + wob(i, seed + 7) * cardH, 1 + wob(i, seed + 9) * 1.6, 1);
  }
  g.restore();
  path(); g.strokeStyle = INK; g.lineWidth = L.ink; g.stroke();
  // the text
  g.fillStyle = INK;
  g.font = `600 ${L.font}px ${font}`;
  g.textBaseline = "alphabetic";
  lines.forEach((line, i) => g.fillText(line, x0 + L.padX, y0 + L.padY + (i + 1) * L.lineH - 6));
  // more to come: a small ink arrow in the corner
  if (more) {
    const ax = x1 - L.padX + 2, ay = y1 - L.padY - 2;
    g.beginPath(); g.moveTo(ax - 7, ay - 9); g.lineTo(ax, ay - 4.5); g.lineTo(ax - 7, ay); g.closePath(); g.fill();
  }
  return { w: W, h: H, tipX: tip.x, tipY: tip.y };
}

/**
 * The bubble. createBubble() -> { root, show(text, { more, lang }), hide(), update(dt, camera, anchor, opts), visible(), dispose() }.
 * update: `anchor` = a world point beside the speaker's head (the tip of the tail goes there); opts.sideOffset: metres to move the tip
 * away from the head's centre towards the bubble's side; viewHeight: the viewport's height in CSS pixels.
 */
export function createBubble({ name = "speech-bubble", reducedMotion = false } = {}) {
  // one canvas of the largest bubble (6 lines of the widest text), drawn from its top-left corner: the texture is allocated once
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((L.maxText + 2 * L.padX + L.more + 2 * (L.margin + L.ink) + 4) * L.dpr);
  canvas.height = Math.ceil((6 * L.lineH + 2 * L.padY + L.tailH + 2 * (L.margin + L.ink) + 4) * L.dpr);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.name = "speech-bubble";
  texture.userData.crisp = true;
  const uniforms = {
    uMap: { value: texture }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uSize: { value: new THREE.Vector2(0.3, 0.3) },
    uPull: { value: 0.4 }, uUv: { value: new THREE.Vector2(1, 1) }, uFade: { value: 0 }, uMask: { value: 0.5 }, uNormalPass: { value: 0 }
  };
  const material = new THREE.ShaderMaterial({ name: "speech-bubble", vertexShader: VERT, fragmentShader: FRAG, uniforms, side: THREE.DoubleSide });
  material.allowOverride = false;          // override pre-passes (GTAO normals) draw it with this material (see uNormalPass)
  // it writes its own postfx mask (0.5: crisp): world.js's ink-mask scan must not patch it (markNoInk / markCrisp check these flags)
  material.userData.paper = true; material.userData.noInkMarked = true; material.userData.crisp = true;
  const geometry = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name + "-card";
  mesh.frustumCulled = false;              // billboarded in the vertex shader
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 3;
  mesh.userData.noInk = true;
  mesh.onBeforeRender = (renderer, scene) => { uniforms.uNormalPass.value = scene?.overrideMaterial ? 1 : 0; };
  const root = new THREE.Group();
  root.name = name;
  root.userData.noInk = true;
  root.visible = false;
  root.add(mesh);

  const st = { text: "", more: false, side: "right", want: false, fade: 0, pop: 1, popT: 1, size: { w: 1, h: 1, tipX: 0, tipY: 1 }, seed: 1, drawn: "" };
  const tmp = new THREE.Vector3(), camPos = new THREE.Vector3(), camRight = new THREE.Vector3(), camUp = new THREE.Vector3();
  const measureCtx = document.createElement("canvas").getContext("2d");
  let measureFont = "";
  const measure = (s) => measureCtx.measureText(s).width;

  function redraw() {
    const key = st.text + "|" + st.more + "|" + st.side;
    if (key === st.drawn) return;
    st.drawn = key;
    const font = `600 ${L.font}px ${FONT.ui}`;
    if (measureFont !== font) { measureCtx.font = font; measureFont = font; }
    const lines = wrapText(st.text, measure, L.maxText, 6);
    st.size = drawBubble(canvas, lines.length ? lines : [""], { side: st.side, more: st.more, seed: st.seed });
    texture.needsUpdate = true;
    // the card relative to the tip, in units of its height (y up)
    const { w, h, tipX, tipY } = st.size;
    uniforms.uRect.value.set(-tipX / h, -(h - tipY) / h, w / h, 1);
    uniforms.uUv.value.set((w * L.dpr) / canvas.width, (h * L.dpr) / canvas.height);
  }

  const api = {
    root, mesh, material, texture,
    /** Shows a line (a new line pops the paper again). */
    show(text, { more = false } = {}) {
      const changed = text !== st.text;
      st.text = String(text || ""); st.more = !!more; st.want = true;
      if (changed) { st.seed = (st.seed % 97) + 1; st.popT = 0; }
      redraw();
      root.visible = true;
      return api;
    },
    hide() { st.want = false; return api; },
    visible: () => root.visible,
    showing: () => st.want,
    /**
     * Per frame. camera: the visitor's; anchor: world point (the tail's tip) beside the speaker's head; opts: { viewHeight (CSS px),
     * headOffset (m: how far from the anchor the bubble's side moves the tip), minH, maxH (the world height of a one-line card, m) }.
     */
    update(dt, camera, anchor, { viewHeight = 720, headOffset = 0.13, minH = 0.2, maxH = 0.8, scale = 1 } = {}) {
      dt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
      const target = st.want ? 1 : 0;
      st.fade += Math.sign(target - st.fade) * Math.min(Math.abs(target - st.fade), dt / (st.want ? 0.16 : 0.22));
      uniforms.uFade.value = st.fade;
      if (st.fade <= 0 && !st.want) { root.visible = false; return api; }
      root.visible = true;
      if (!camera || !anchor) return api;
      camera.getWorldPosition(camPos);
      camRight.setFromMatrixColumn(camera.matrixWorld, 0);
      camUp.setFromMatrixColumn(camera.matrixWorld, 1);
      const d = Math.max(0.3, camPos.distanceTo(anchor));
      const fovT = Math.tan(THREE.MathUtils.degToRad(camera.fov || 55) / 2);
      // metres per CSS pixel at that distance, so the bubble reads at ~1 CSS px per drawn px; clamped so that a one-line card stays
      // between minH and maxH (m): the clamp is on the scale, not on the card, so every line of a conversation has the same type size
      // (and never wider than 90 % of the screen: a phone held upright)
      const aspect = camera.aspect || 16 / 9;
      const screenW = 2 * d * fovT * aspect;          // the view's width at that distance (m)
      let mpp = THREE.MathUtils.clamp((2 * d * fovT) / Math.max(200, viewHeight) * scale, minH / ONE_LINE, maxH / ONE_LINE);
      mpp = Math.min(mpp, (0.9 * screenW) / Math.max(1, st.size.w));
      const worldH = st.size.h * mpp;
      const unitH = worldH;                           // uRect is in units of the card's height
      // the side with room on screen: the card's right edge must stay inside (else it opens to the left; hysteresis)
      tmp.copy(anchor).project(camera);
      const wN = (2 * worldH * st.size.w / st.size.h) / screenW;   // the card's width in NDC
      const wantSide = st.side === "right" ? (tmp.x + wN > 0.96 && tmp.x - wN > -0.9 ? "left" : "right")
        : (tmp.x - wN < -0.96 && tmp.x + wN < 0.9 ? "right" : "left");
      if (wantSide !== st.side) { st.side = wantSide; redraw(); }
      // the paper pop: a quick unfold from the tail (the width a little behind the height), with a soft overshoot
      if (st.popT < 1) st.popT = Math.min(1, st.popT + dt / (reducedMotion ? 0.08 : 0.26));
      const u = st.popT, k = reducedMotion ? 1 : 1 + 0.07 * Math.sin(Math.PI * Math.min(1, u * 1.15)) * (1 - u);
      const sy = (0.35 + 0.65 * Math.min(1, u * 1.6)) * k, sx = (0.2 + 0.8 * Math.min(1, u * 1.3)) * k;
      uniforms.uSize.value.set(unitH * sx, unitH * sy);
      // the tip beside the head on the bubble's side; lifted if the card would leave the top of the screen
      const side = st.side === "right" ? 1 : -1;
      root.position.copy(anchor).addScaledVector(camRight, side * headOffset);
      // no room on either side (a narrow screen): slide the card back inside the view, the tail still towards the speaker
      const tipX = tmp.x + (2 * side * headOffset) / screenW;
      const over = side > 0 ? tipX + wN - 0.97 : tipX - wN + 0.97;
      if (side * over > 0) root.position.addScaledVector(camRight, (-over * screenW) / 2);
      const topNdc = tmp.y + (worldH * (1 + 0.02)) / (d * fovT);
      if (topNdc > 0.94) root.position.addScaledVector(camUp, -((topNdc - 0.94) * d * fovT));
      uniforms.uPull.value = Math.min(0.6, d * 0.45);
      return api;
    },
    /** The redraw for a new language (the caller re-resolves the text). */
    refresh() { st.drawn = ""; redraw(); return api; },
    state: () => ({ text: st.text, side: st.side, fade: st.fade, more: st.more, size: { ...st.size } }),
    dispose() { geometry.dispose(); material.dispose(); texture.dispose(); }
  };
  return api;
}
