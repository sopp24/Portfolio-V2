// Anime (cel / toon) shading for the baked characters (phase 8). One uber material per character draws every part (a per-vertex part id
// picks the look), and an optional inverted-hull outline is the only extra draw.
//
//  * Light: the scene's real lights and its environment (the shop's light probe) still light the characters, but through a soft painted
//    ramp: 2-3 tones per light (a soft terminator and a brighter top band), the environment as a FLAT ambient (one irradiance fetch with
//    the normal bent towards the camera, so it does not model the forms), tinted per part as the shadow colour (cool on clothes and hair,
//    warm on skin) with a little extra saturation, a gentle rim at the silhouette, stepped highlights on leather and metal only.
//  * Face: eyes, brows, mouth (talking shapes), nose tick, blush and the shopkeeper's tidy beard are DRAWN in the fragment shader on the
//    head mesh from its bind-pose position (head-local metres): crisp at any zoom, independent of the mesh density, animated by uniforms
//    (blink, iris tracking, visemes, smile, brow raise). No eye meshes, no mouth interior.
//  * Hair: an anime highlight band (a jagged ring on the crown, on the side facing the camera). Prints (gingham check, dotted lining) are
//    drawn analytically from the bind-pose position (no textures).
//  * Outline: a second SkinnedMesh sharing the geometry and the skeleton, back faces pushed out along the skinned normal by a width that
//    is constant in pixels (clamped in metres), coloured from the surface colour (a dark, saturated version of it).
import * as THREE from "three";

// part id per material name (the manifest's `material` of each part)
export const TOON_ID = {
  skin: 0, face: 1, hair: 2, cloth: 3, denim: 4, knit: 5, leather: 6, metal: 7, gingham: 8, lining: 9, wool: 10, webbing: 11, shoe: 12,
  plain: 13, soft: 14, beard: 15, nylon: 3, fur: 2
};
export function toonId(name, partName = "") {
  if (partName === "head") return TOON_ID.face;
  const key = typeof name === "string" ? name.trim().toLowerCase() : "";
  return Object.hasOwn(TOON_ID, key) ? TOON_ID[key] : TOON_ID.cloth;
}

const lin = (c) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
const v3 = (c) => { const k = lin(c); return new THREE.Vector3(k.r, k.g, k.b); };

// ---------------------------------------------------------------------------------------------
// GLSL
// ---------------------------------------------------------------------------------------------
const FACE_GLSL = /* glsl */`
uniform vec3 uHeadC;
uniform vec4 uFaceA;      // eye gap (x of the eye centre), eye y, head scale, face enabled
uniform vec4 uEyeIn;      // inner corner x, y, outer corner x, y (eye-local metres, x towards the temple)
uniform vec4 uEyeLid;     // upper arch height, upper peak (-1..1), lower arch depth, lower peak
uniform vec4 uEyePow;     // upper pow, lower pow, upper lash width, outer flick length
uniform vec4 uIris;       // iris radius x, aspect (y / x), centre x, centre y
uniform vec4 uEyeMisc;    // pupil ratio, lower lash strength, crease strength, highlight size
uniform vec3 uIrisC; uniform vec3 uIrisD; uniform vec3 uLashC; uniform vec3 uSclera;
uniform vec4 uBrow;       // inner x, outer x, y, arch
uniform vec4 uBrow2;      // inner half thickness, outer half thickness, tilt (outer end lower), 0
uniform vec3 uBrowC;
uniform vec4 uMouth;      // y, half width, line half width, upper-lip tick strength
uniform vec3 uMouthC; uniform vec3 uMouthIn; uniform vec3 uTongue;
uniform vec4 uNose;       // y, x, strength, half length
uniform vec4 uBlush;      // x, y, strength, radius
uniform vec3 uBlushC;
uniform vec4 uBeard;      // enabled, moustache, cheek line height at the sideburn, 0
uniform vec3 uBeardC;
uniform vec4 uJawA; uniform vec4 uJawB;   // the jaw edge's height at |x| = 0, 0.01 .. 0.07 (head-local)
uniform vec4 uState;      // look x, look y (metres), blink 0..1, smile 0..1
uniform vec4 uState2;     // mouth open 0..1, wide 0..1, round 0..1, brow raise 0..1

float toonLidY(float u, vec2 a, vec2 b, float h, float pk, float pw) {
  float t = clamp(u, -1.0, 1.0) * 0.5 + 0.5;
  float base = mix(a.y, b.y, t);
  float v = u < pk ? (u - pk) / (1.0 + pk) : (u - pk) / (1.0 - pk);
  return base + h * pow(max(0.0, 1.0 - v * v), pw);
}
float toonBand(float d, float aa) { return 1.0 - smoothstep(-aa, aa, d); }   // 1 inside (d < 0)

// eye-local q (metres, x towards the temple), side +1 / -1, aa = metres per pixel. Returns the colour, eyeMask = eye white / iris coverage.
vec3 toonEye(vec3 col, vec2 q, float side, float aa, inout float eyeMask) {
  vec2 A = uEyeIn.xy, B = uEyeIn.zw;
  float xm = 0.5 * (A.x + B.x), hw = 0.5 * (B.x - A.x);
  float u = (q.x - xm) / hw;
  float blink = uState.z;
  float smile = uState.w;
  float yU0 = toonLidY(u, A, B, uEyeLid.x, uEyeLid.y, uEyePow.x);
  float yL = toonLidY(u, A, B, -uEyeLid.z, uEyeLid.w, uEyePow.y);
  // a smile lifts the lower lid a little (a softer, happier eye)
  yL += smile * 0.22 * uEyeLid.z * (1.0 - u * u);
  float yC = mix(yL, yU0, 0.18);
  float yU = mix(yU0, yC, blink);
  float far = smoothstep(0.0012, 0.0035, aa);                  // shop distance: fewer, bolder marks
  // ---- the white and the iris
  float dIn = min(min(yU - q.y, q.y - yL), (1.0 - abs(u)) * hw);
  float inside = smoothstep(-aa, aa, dIn) * step(abs(u), 1.2);
  if (inside > 0.0) {
    vec3 e = mix(uSclera, uSclera * 0.8, far);
    // the upper lid's soft shadow on the white
    e = mix(e, uSclera * vec3(0.72, 0.76, 0.86), smoothstep(yU - 0.0032, yU - 0.0004, q.y) * 0.85);
    vec2 ic = vec2(uIris.z + uState.x * side, uIris.w + uState.y);
    vec2 ie = (q - ic) / vec2(uIris.x, uIris.x * uIris.y);
    float r = length(ie);
    float iaa = aa / uIris.x;
    float irisM = 1.0 - smoothstep(1.0 - iaa, 1.0 + iaa, r);
    // iris: dark at the top (under the lid), clear and lighter towards the bottom, a dark rim, a soft lighter crescent low inside
    vec3 ir = mix(uIrisD, uIrisC, smoothstep(0.75, -0.55, ie.y));
    ir = mix(ir, uIrisC * 1.45 + 0.02, smoothstep(0.25, 0.85, -ie.y) * (1.0 - smoothstep(0.55, 0.95, r)) * 0.55 * (1.0 - far));
    ir = mix(ir, uIrisD * 0.55, smoothstep(0.72, 0.98, r) * (1.0 - far * 0.6));
    float pr = length(ie / vec2(uEyeMisc.x, uEyeMisc.x * 1.12));
    ir = mix(ir, uIrisD * 0.35, (1.0 - smoothstep(1.0 - iaa / uEyeMisc.x, 1.0 + iaa / uEyeMisc.x, pr)) * (1.0 - far * 0.7));
    // the upper lid's shadow on the iris
    ir = mix(ir, ir * 0.55, smoothstep(yU - 0.0028, yU - 0.0002, q.y) * 0.75);
    e = mix(e, ir, irisM);
    // highlights: a big soft one up and towards the nose side of the light, a small one low on the other side (they follow the iris)
    float hs = uEyeMisc.w;
    vec2 h1 = (q - (ic + vec2(-0.32 * side, 0.42) * uIris.x * vec2(1.0, uIris.y))) / (uIris.x * hs * vec2(1.0, 1.25));
    float h1m = 1.0 - smoothstep(1.0 - 2.0 * iaa / hs, 1.0 + 2.0 * iaa / hs, length(h1));
    vec2 h2 = (q - (ic + vec2(0.36 * side, -0.46) * uIris.x * vec2(1.0, uIris.y))) / (uIris.x * hs * 0.42);
    float h2m = (1.0 - smoothstep(1.0 - 3.0 * iaa / hs, 1.0 + 3.0 * iaa / hs, length(h2))) * (1.0 - far);
    e = mix(e, vec3(1.0), max(h1m * 0.95, h2m * 0.85) * (1.0 - blink));
    col = mix(col, e, inside);
    eyeMask = max(eyeMask, inside * (0.75 - 0.45 * far));
  }
  // ---- double-lid crease (thin, above the eye, open eyes only)
  float yCr = yU0 + 0.0034 + 0.0008 * u;
  float crease = toonBand(abs(q.y - yCr) - max(0.00022, aa * 0.5), aa) * smoothstep(-0.35, -0.05, u) * (1.0 - smoothstep(0.75, 1.0, u));
  col = mix(col, col * vec3(0.62, 0.52, 0.5), crease * uEyeMisc.z * (1.0 - blink) * (1.0 - far));
  // ---- lower lash line: thin, lighter, on the outer two thirds
  float tl = max(0.0003, aa * 0.6) * (1.0 - smoothstep(0.75, 1.05, u)) * smoothstep(-0.35, 0.2, u);
  float low = toonBand(abs(q.y - yL + 0.00015) - tl, aa) * step(abs(u), 1.05);
  col = mix(col, mix(uLashC, col, 0.35), low * uEyeMisc.y * (1.0 - far * 0.7));
  // ---- upper lash line: thick, thickest towards the outer corner, with a flick past it
  float th = uEyePow.z * (0.55 + 0.6 * smoothstep(-0.8, 0.85, u)) * mix(1.0, 0.75, blink);
  th = max(th, aa * (0.9 + 0.6 * far));
  float dl = q.y - yU;
  float lash = smoothstep(-aa, aa, dl + 0.0003) * (1.0 - smoothstep(th - aa, th + aa, dl)) * step(abs(u), 1.0);
  lash *= smoothstep(-1.02, -0.9, u);                                          // softer inner end
  // the flick: the line continues past the outer corner, rising and tapering
  float uf = (q.x - B.x) / max(1e-4, uEyePow.w);
  float yF = B.y + uf * uEyePow.w * 0.45 * (1.0 - 0.6 * blink);
  float thF = th * (1.0 - uf) * 0.9;
  float flick = (1.0 - smoothstep(thF - aa, thF + aa, abs(q.y - yF - thF * 0.4))) * step(0.0, uf) * step(uf, 1.0);
  col = mix(col, uLashC, max(lash, flick));
  return col;
}

vec3 toonBrow(vec3 col, vec2 p, float aa) {
  float ax = abs(p.x);
  float t = (ax - uBrow.x) / (uBrow.y - uBrow.x);
  float raise = uState2.w;
  float yb = uBrow.z + uBrow.w * 4.0 * t * (1.0 - t) - uBrow2.z * t + raise * (0.0022 + 0.0008 * (1.0 - t));
  float th = mix(uBrow2.x, uBrow2.y, clamp(t, 0.0, 1.0)) * smoothstep(-0.06, 0.1, t) * (1.0 - smoothstep(0.82, 1.02, t));
  th = max(th, aa * 0.6 * step(0.0, t) * step(t, 1.0));
  float m = toonBand(abs(p.y - yb) - th, aa) * step(-0.08, t) * step(t, 1.05);
  return mix(col, uBrowC, m);
}

vec3 toonMouth(vec3 col, vec2 p, float aa, inout float mouthMask) {
  float open = uState2.x, wide = uState2.y, rnd = uState2.z, smile = uState.w;
  float ww = uMouth.y * (1.0 + 0.3 * wide - 0.4 * rnd) * (0.86 + 0.26 * smoothstep(0.0, 0.5, open) + 0.16 * smile);
  float x = p.x / ww;
  float ax = abs(x);
  float yl0 = smile * 0.0042 * (x * x - 0.3) + (1.0 - smile) * 0.0004 * (x * x - 0.3);
  float y = p.y - yl0;
  float H = open * (0.0108 + 0.004 * rnd - 0.003 * wide);
  float body = pow(max(0.0, 1.0 - x * x), mix(0.75, 0.5, rnd));
  float yu = 0.00045 * open * rnd * body + 0.0003 * open;
  float yb = -H * body;
  // opening
  float dO = min(min(yu - y, y - yb), (1.0 - ax) * ww);
  float inM = smoothstep(-aa, aa, dO) * step(0.04, open);
  if (inM > 0.0) {
    vec3 m = uMouthIn;
    float tg = length(vec2(p.x / (ww * 0.62), (y - yb - H * 0.18) / max(1e-4, H * 0.42)));
    m = mix(m, uTongue, (1.0 - smoothstep(0.9, 1.1, tg)) * 0.9);
    float teeth = smoothstep(yu - H * 0.24 - aa, yu - H * 0.24 + aa, y) * smoothstep(0.35, 0.6, open) * (1.0 - rnd * 0.7) * (1.0 - smoothstep(0.55, 0.85, ax));
    m = mix(m, vec3(0.93, 0.92, 0.9), teeth);
    col = mix(col, m, inM);
    mouthMask = max(mouthMask, inM);
  }
  // the mouth line (closed) / the upper edge of the opening: strongest in the middle, tapering to the corners
  float lw = max(uMouth.z * (1.0 - pow(ax, 4.0)) * (1.0 - 0.35 * open), aa * 0.55) * step(ax, 1.0);
  float line = toonBand(abs(y - yu) - lw, aa) * step(ax, 1.02);
  // the lower edge of an open mouth: a thinner line
  float lo = toonBand(abs(y - yb) - lw * 0.55, aa) * step(0.04, open) * step(ax, 1.0);
  col = mix(col, uMouthC, max(line, lo * 0.7));
  // a small tick under the middle of the lower lip (closed mouth only): the lower lip suggested in one stroke
  float tick = toonBand(length(vec2(p.x / 0.0034, (p.y + 0.0042) / 0.00045)) - 1.0, aa / 0.00045) * uMouth.w * (1.0 - open);
  col = mix(col, col * 0.78, tick * 0.6);
  return col;
}

vec3 toonBeard(vec3 col, vec3 h, vec3 n, float aa) {
  if (uBeard.x < 0.5) return col;
  float ax = abs(h.x);
  float my = uMouth.x;
  float py = h.y - my;
  // a short, tidy beard: a band along the jaw edge (uJawA / uJawB: the edge's height at |x| = 0 .. 0.07), full on the chin under the lower lip,
  // up into the sideburns, wrapping a little under the jaw (the neck stays clean); the lips keep a bare margin; a thin moustache.
  float jt = clamp(ax / 0.01, 0.0, 6.999);
  int ji = int(jt);
  float ja[8];
  ja[0] = uJawA.x; ja[1] = uJawA.y; ja[2] = uJawA.z; ja[3] = uJawA.w; ja[4] = uJawB.x; ja[5] = uJawB.y; ja[6] = uJawB.z; ja[7] = uJawB.w;
  float je = mix(ja[ji], ja[ji + 1], jt - float(ji));
  float top = je + mix(0.0105, 0.0072, smoothstep(0.012, 0.04, ax)) * uBeard.z;
  top = mix(my - 0.0044, top, smoothstep(uMouth.y * 0.55, uMouth.y * 2.3, ax));
  top = mix(top, -0.004, smoothstep(0.054, 0.064, ax) * smoothstep(0.006, -0.008, h.z));
  float bottom = je - 0.0055;
  float m = smoothstep(top + aa, top - aa, h.y) * smoothstep(bottom - aa, bottom + aa, h.y) * smoothstep(-0.03, -0.018, h.z);
  float lipO = length(vec2(h.x / (uMouth.y * 1.06), (py + 0.0006) / 0.0034));
  m *= smoothstep(1.0 - aa / 0.0034, 1.0 + aa / 0.0034, lipO);
  float cw = uMouth.y * 1.15;
  float mt = 0.0012 * (1.0 - 0.6 * pow(min(1.0, ax / cw), 2.0));
  float mous = toonBand(abs(py - 0.0039 + 0.0014 * pow(min(1.0, ax / cw), 2.0)) - mt, aa) * step(ax, cw) * uBeard.y;
  m = max(m, mous);
  return mix(col, uBeardC, m * 0.88);
}

// h = head-local position, n = bind normal (head-local orientation), returns the face colour; eyeMask marks the eyes (kept bright)
vec3 toonFace(vec3 col, vec3 h, vec3 n, inout float eyeMask) {
  if (uFaceA.w < 0.5 || h.z < 0.0) return col;
  float aa = max(max(fwidth(h.x), fwidth(h.y)) * 0.8, 0.00004);
  float side = h.x >= 0.0 ? 1.0 : -1.0;
  float mouthMask = 0.0;
  // blush (under the beard and the features)
  if (uBlush.z > 0.0) {
    vec2 bq = vec2((abs(h.x) - uBlush.x) / uBlush.w, (h.y - uBlush.y) / (uBlush.w * 0.55));
    col = mix(col, uBlushC, uBlush.z * exp(-dot(bq, bq)));
  }
  col = toonBeard(col, h, n, aa);
  // nose: one small soft stroke under the tip, on the shadow side
  if (uNose.z > 0.0) {
    vec2 nq = vec2((h.x - uNose.x) / uNose.w, (h.y - uNose.y) / 0.0005);
    float nm = toonBand(length(nq) - 1.0, aa / 0.0005);
    col = mix(col, col * 0.62, nm * uNose.z * (1.0 - smoothstep(0.0015, 0.004, aa)));
  }
  vec2 q = vec2((abs(h.x) - uFaceA.x), h.y - uFaceA.y);
  if (abs(q.y) < 0.03 && abs(q.x) < 0.032) col = toonEye(col, q, side, aa, eyeMask);
  if (abs(h.y - uBrow.z) < 0.014) col = toonBrow(col, h.xy, aa);
  if (abs(h.y - uMouth.x) < 0.016 && abs(h.x) < uMouth.y * 1.6) col = toonMouth(col, vec2(h.x, h.y - uMouth.x), aa, mouthMask);
  eyeMask = max(eyeMask, mouthMask * 0.6);
  return col;
}
`;

const TOON_PARS = /* glsl */`
varying vec3 vBind;
varying vec3 vBindN;
varying float vMat;
uniform vec4 uRamp;      // terminator, softness, top band edge, mid level
uniform vec4 uGain;      // direct gain, ambient gain, rim strength, shadow saturation
uniform vec3 uShadeCloth; uniform vec3 uShadeSkin; uniform vec3 uShadeHair;
uniform vec4 uHair;      // band latitude, band width, strength, zig-zag count
uniform vec3 uHairHi;    // band colour multiplier
uniform vec3 uCheckC; uniform vec3 uDotC;
uniform float uBend;     // ambient normal bend towards the camera
float toonSpecK; float toonSpecEdge; float toonFlat; vec3 toonShade; float toonRimK; vec3 toonAmbient; float toonTwo; float toonCrisp;
float toonRamp(float ndl) {
  float s = uRamp.y;
  float a = smoothstep(uRamp.x - s, uRamp.x + s, ndl);
  float b = smoothstep(uRamp.z - s, uRamp.z + s, ndl);
  // skin: two tones only (lit / shade), the terminator a little further round (faces stay in one calm tone)
  float two = smoothstep(uRamp.x - 0.08 - s, uRamp.x - 0.08 + s, ndl);
  return mix(a * uRamp.w + b * (1.0 - uRamp.w), two, toonTwo);
}
${FACE_GLSL}
`;

const TOON_DIRECT = /* glsl */`
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  float ndl = dot( geometryNormal, directLight.direction );
  float r = toonRamp( ndl );
  r = mix( r, max( r, 0.85 ), toonFlat );
  reflectedLight.directDiffuse += directLight.color * r * BRDF_Lambert( material.diffuseColor ) * uGain.x;
  if ( toonSpecK > 0.0 ) {
    vec3 hv = normalize( directLight.direction + geometryViewDir );
    float s = smoothstep( toonSpecEdge - 0.012, toonSpecEdge + 0.012, dot( geometryNormal, hv ) ) * step( 0.0, ndl );
    reflectedLight.directSpecular += directLight.color * s * toonSpecK * 0.08;
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Toon
`;

const TOON_MAPS = /* glsl */`
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
  {
    vec3 toonBent = normalize( mix( geometryNormal, geometryViewDir, uBend ) + vec3( 0.0, 0.0, 0.0 ) );
    iblIrradiance += getIBLIrradiance( toonBent );
    if ( toonSpecK > 1.0 ) radiance += getIBLRadiance( geometryViewDir, geometryNormal, 0.35 );
  }
#endif
`;

const TOON_END = /* glsl */`
{
  vec3 toonIrr = irradiance + iblIrradiance;
  vec3 ta = material.diffuseColor;
  float tl = dot( ta, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 tsat = max( mix( vec3( tl ), ta, uGain.w ), vec3( 0.0 ) );
  reflectedLight.indirectDiffuse += toonIrr * BRDF_Lambert( tsat ) * toonShade * mix( uGain.y, max( uGain.y, 0.9 ), toonFlat );
  if ( toonSpecK > 1.0 ) reflectedLight.indirectSpecular += radiance * ta * 0.6;
  toonAmbient = toonIrr;
}
`;

// per-part look, after the vertex colour is applied (diffuseColor = vertex colour)
const TOON_SURFACE = /* glsl */`
{
  int tid = int( vMat + 0.5 );
  toonSpecK = 0.0; toonSpecEdge = 0.97; toonFlat = 0.0; toonShade = uShadeCloth; toonRimK = 1.0; toonTwo = 0.0; toonCrisp = 0.0;
  vec3 hl = ( vBind - uHeadC ) / uFaceA.z;
  if ( tid == 0 || tid == 1 ) { toonShade = uShadeSkin; toonRimK = 0.8; toonTwo = 1.0; }
  if ( tid == 1 ) { float em = 0.0; diffuseColor.rgb = toonFace( diffuseColor.rgb, hl, normalize( vBindN ), em ); toonFlat = em; toonCrisp = 1.0; }
  if ( tid == 2 || tid == 15 ) {
    toonShade = uShadeHair;
    if ( tid == 2 && uHair.z > 0.0 ) {
      vec3 dh = normalize( hl - vec3( 0.0, 0.015, -0.012 ) );
      float lon = atan( dh.x, dh.z );
      // the band: a soft top edge, the lower edge breaking into sharp spikes that run down the locks (a painted angel ring)
      float u = lon * uHair.w / 6.2831853;
      float zig = abs( fract( u ) - 0.5 ) * 2.0;
      float tooth = fract( sin( floor( u ) * 91.7 ) * 4375.85 );
      float fw = max( fwidth( dh.y ), 1e-4 );
      float topE = uHair.x + uHair.y * ( 0.45 + 0.25 * tooth );
      float botE = uHair.x - uHair.y * 0.35 - uHair.y * ( 1.2 + 1.4 * tooth ) * pow( 1.0 - zig, 3.0 );
      float band = smoothstep( botE - fw, botE + fw, dh.y ) * ( 1.0 - smoothstep( topE - fw * 2.0, topE + fw * 2.0, dh.y ) );
      float facing = smoothstep( 0.05, 0.5, normalize( vNormal ).z ) * smoothstep( -0.2, 0.25, dh.z + 0.25 );
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * uHairHi + 0.035, band * facing * uHair.z );
    }
  }
  if ( tid == 6 || tid == 12 ) { toonSpecK = 0.55; toonSpecEdge = 0.965; }
  if ( tid == 7 ) { toonSpecK = 1.6; toonSpecEdge = 0.9; toonRimK = 1.4; }
  if ( tid == 8 || tid == 9 ) {
    vec3 an = abs( normalize( vBindN ) );
    vec2 uv = an.x > an.y && an.x > an.z ? vBind.zy : ( an.y > an.z ? vBind.xz : vBind.xy );
    if ( tid == 8 ) {
      uv /= 0.0085;
      float fw = max( fwidth( uv.x ), fwidth( uv.y ) );
      float sx = smoothstep( 0.5 - fw, 0.5 + fw, fract( uv.x ) ), sy = smoothstep( 0.5 - fw, 0.5 + fw, fract( uv.y ) );
      float s = mix( sx + sy, 1.0, smoothstep( 0.25, 0.6, fw ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, uCheckC, 0.34 * s );
    } else {
      uv /= 0.0062;
      float fw = max( fwidth( uv.x ), fwidth( uv.y ) );
      vec2 f = fract( uv + vec2( 0.5 * step( 0.5, fract( uv.y * 0.5 ) ), 0.0 ) ) - 0.5;
      float d = smoothstep( 0.2 + fw, 0.2 - fw, length( f ) );
      d = mix( d, 0.13, smoothstep( 0.2, 0.5, fw ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, uDotC, 0.85 * d );
    }
  }
}
`;

const TOON_RIM = /* glsl */`
{
  float tnv = saturate( dot( geometryNormal, geometryViewDir ) );
  float rim = smoothstep( 0.62, 0.86, 1.0 - tnv ) * toonRimK * uGain.z;
  outgoingLight += rim * toonAmbient * RECIPROCAL_PI * mix( material.diffuseColor, vec3( 1.0 ), 0.3 );
}
`;

// ---------------------------------------------------------------------------------------------
// materials
// ---------------------------------------------------------------------------------------------
export const TOON_DEFAULTS = {
  ramp: [0.0, 0.06, 0.32, 0.86], gain: [0.82, 1.12, 0.45, 1.18], bend: 0.55,
  shadeCloth: [0.86, 0.9, 1.06], shadeSkin: [1.04, 0.9, 0.9], shadeHair: [0.88, 0.9, 1.06],
  hair: [0.62, 0.05, 0.5, 14], hairHi: [1.42, 1.38, 1.34], check: [0.36, 0.5, 0.86], dots: [0.55, 0.22, 0.18]
};

function faceUniforms(face) {
  const F = face || {};
  const E = F.eye || {}, Br = F.brow || {}, M = F.mouth || {}, N = F.nose || {}, Bl = F.blush || {}, Bd = F.beard || null;
  const hc = F.headC || [0, 1.665, 0.005];
  return {
    uHeadC: { value: new THREE.Vector3(...hc) },
    uFaceA: { value: new THREE.Vector4(E.c?.[0] ?? 0.031, E.c?.[1] ?? 0.0, F.HS ?? 1, face ? 1 : 0) },
    uEyeIn: { value: new THREE.Vector4(...(E.inner || [-0.014, -0.001]), ...(E.outer || [0.016, 0.002])) },
    uEyeLid: { value: new THREE.Vector4(E.up ?? 0.008, E.upPeak ?? 0.0, E.low ?? 0.006, E.lowPeak ?? 0.1) },
    uEyePow: { value: new THREE.Vector4(E.upPow ?? 0.6, E.lowPow ?? 0.8, E.lashW ?? 0.0011, E.flick ?? 0.004) },
    uIris: { value: new THREE.Vector4(...(E.iris || [0.0072, 1.2, 0.0, -0.0005])) },
    uEyeMisc: { value: new THREE.Vector4(E.pupil ?? 0.45, E.lowerLash ?? 0.6, E.crease ?? 0.6, E.highlight ?? 0.3) },
    uIrisC: { value: v3(E.irisColor || [0.45, 0.3, 0.18]) },
    uIrisD: { value: v3(E.irisDark || [0.12, 0.07, 0.05]) },
    uLashC: { value: v3(E.lash || [0.08, 0.05, 0.05]) },
    uSclera: { value: v3(E.sclera || [0.97, 0.96, 0.95]) },
    uBrow: { value: new THREE.Vector4(Br.x0 ?? 0.012, Br.x1 ?? 0.052, Br.y ?? 0.03, Br.arch ?? 0.003) },
    uBrow2: { value: new THREE.Vector4(Br.w0 ?? 0.0018, Br.w1 ?? 0.0008, Br.tilt ?? 0.002, 0) },
    uBrowC: { value: v3(Br.color || [0.1, 0.07, 0.05]) },
    uMouth: { value: new THREE.Vector4(M.y ?? -0.056, M.w ?? 0.012, M.line ?? 0.0005, M.tick ?? 0.4) },
    uMouthC: { value: v3(M.color || [0.25, 0.1, 0.09]) },
    uMouthIn: { value: v3(M.inner || [0.36, 0.1, 0.1]) },
    uTongue: { value: v3(M.tongue || [0.78, 0.4, 0.4]) },
    uNose: { value: new THREE.Vector4(N.y ?? -0.028, N.x ?? 0.002, N.k ?? 0.5, N.len ?? 0.0022) },
    uBlush: { value: new THREE.Vector4(Bl.x ?? 0.036, Bl.y ?? -0.02, Bl.k ?? 0, Bl.r ?? 0.012) },
    uBlushC: { value: v3(Bl.color || [0.95, 0.55, 0.5]) },
    uBeard: { value: new THREE.Vector4(Bd ? 1 : 0, Bd?.moustache ?? 1, Bd?.top ?? 0.006, 0) },
    uBeardC: { value: v3(Bd?.color || [0.04, 0.035, 0.035]) },
    uJawA: { value: new THREE.Vector4(...(F.jaw || [-0.095, -0.093, -0.09, -0.084, -0.073, -0.057, -0.045, -0.03]).slice(0, 4)) },
    uJawB: { value: new THREE.Vector4(...(F.jaw || [-0.095, -0.093, -0.09, -0.084, -0.073, -0.057, -0.045, -0.03]).slice(4, 8)) },
    uState: { value: new THREE.Vector4(0, 0, 0, 0) },
    uState2: { value: new THREE.Vector4(0, 0, 0, 0) }
  };
}

/**
 * The character's uber material. opts: { face (manifest.face or null), toon (manifest.style.toon overrides), fixedId (a part id for every
 * vertex: material swatches and single-material overrides), tier }.
 */
export function createToonMaterial({ face = null, toon = {}, fixedId = null, name = "toon" } = {}) {
  const T = { ...TOON_DEFAULTS, ...(toon || {}) };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, name });
  const uniforms = {
    uRamp: { value: new THREE.Vector4(...T.ramp) }, uGain: { value: new THREE.Vector4(...T.gain) }, uBend: { value: T.bend },
    uShadeCloth: { value: new THREE.Vector3(...T.shadeCloth) }, uShadeSkin: { value: new THREE.Vector3(...T.shadeSkin) }, uShadeHair: { value: new THREE.Vector3(...T.shadeHair) },
    uHair: { value: new THREE.Vector4(...T.hair) }, uHairHi: { value: new THREE.Vector3(...T.hairHi) },
    uCheckC: { value: v3(T.check) }, uDotC: { value: v3(T.dots) },
    ...faceUniforms(face)
  };
  mat.userData.toon = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const idAttr = fixedId === null ? "attribute float toonMat;\n" : `const float toonMat = ${Number(fixedId).toFixed(1)};\n`;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${idAttr}varying vec3 vBind;\nvarying vec3 vBindN;\nvarying float vMat;`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBind = position; vBindN = normal; vMat = toonMat;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${TOON_PARS}`)
      .replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>\n${TOON_DIRECT}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${TOON_SURFACE}`)
      .replace("#include <lights_fragment_maps>", TOON_MAPS)
      .replace("#include <lights_fragment_end>", TOON_END)
      .replace("#include <opaque_fragment>", `${TOON_RIM}\n#include <opaque_fragment>`)
      // the drawn face stays crisp under the shop's painterly smoothing (postfx.js: alpha 0.5 = the crisp mask, like markCrisp)
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\nif ( toonCrisp > 0.5 ) gl_FragColor.a = 0.5;");
  };
  mat.customProgramCacheKey = () => "toon-v1" + (fixedId === null ? "" : ":" + fixedId);
  return mat;
}

/**
 * Inverted-hull outline: back faces of the same skinned geometry, pushed out along the skinned normal by `px` pixels (clamped to
 * [minW, maxW] metres), coloured from the vertex colour. opts: { px, minW, maxW, color (sRGB tint), dark }.
 */
export function createOutlineMaterial({ px = 1.3, minW = 0.00025, maxW = 0.0026, color = [1.0, 0.84, 0.74], dark = 0.3 } = {}) {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, name: "toon-outline" });
  const uniforms = { uPx: { value: 0.001 }, uW: { value: new THREE.Vector2(minW, maxW) }, uLineC: { value: v3(color) }, uDark: { value: dark } };
  mat.userData.outline = { uniforms, px };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float toonMat;\nuniform float uPx;\nuniform vec2 uW;")
      .replace("#include <skinning_vertex>", `#include <skinning_vertex>
float toonOW = 0.0;
{
  float os = 1.0;
  if ( abs( toonMat - 1.0 ) < 0.5 ) os = 0.55;          // face: thinner (no dark rim around the nose)
  else if ( abs( toonMat - 11.0 ) < 0.5 ) os = 0.3;     // webbing straps
  else if ( abs( toonMat - 7.0 ) < 0.5 ) os = 0.45;     // metal bits
  vec4 omv = modelViewMatrix * vec4( transformed, 1.0 );
  float ow = clamp( -omv.z * uPx, uW.x, uW.y ) * os;
  transformed += normalize( objectNormal ) * ow;
  toonOW = ow;
}`)
      // pushed back along the view ray by a few widths: the hull stays hidden in shallow creases (nose, collar) and only shows at silhouettes
      .replace("#include <project_vertex>", `#include <project_vertex>
mvPosition.xyz += normalize( mvPosition.xyz ) * toonOW * 3.0;
gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uLineC;\nuniform float uDark;")
      .replace("#include <color_fragment>", `#include <color_fragment>
{
  vec3 c = diffuseColor.rgb;
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = max( mix( vec3( l ), c, 1.35 ), vec3( 0.0 ) );
  diffuseColor.rgb = pow( c, vec3( 1.08 ) ) * uDark * uLineC + uLineC * 0.006;
}`);
  };
  mat.customProgramCacheKey = () => "toon-outline-v1";
  return mat;
}

const _size = new THREE.Vector2();
/** Builds the outline SkinnedMesh for a skinned toon mesh (shares geometry and skeleton). */
export function createOutlineMesh(mesh, opts = {}) {
  const mat = createOutlineMaterial(opts);
  // its own geometry object over the SAME attributes (no copy): its draw range can be emptied for the override passes (the AO pre-pass draws
  // every visible mesh with one material: the hull would only add triangles there)
  const src = mesh.geometry, geometry = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) geometry.setAttribute(name, attr);
  geometry.setIndex(src.index);
  geometry.boundingSphere = src.boundingSphere; geometry.boundingBox = src.boundingBox;
  const outline = new THREE.SkinnedMesh(geometry, mat);
  outline.name = mesh.name + ":outline";
  outline.bind(mesh.skeleton, mesh.bindMatrix);
  outline.frustumCulled = false;
  outline.castShadow = false; outline.receiveShadow = false;
  outline.raycast = () => {};
  outline.userData.outline = true;
  const { uniforms, px } = mat.userData.outline;
  outline.onBeforeRender = (renderer, scene, camera) => {
    geometry.drawRange.count = scene.overrideMaterial ? 0 : Infinity;
    const rt = renderer.getRenderTarget();
    const h = rt ? rt.height : renderer.getDrawingBufferSize(_size).y;
    const fov = camera.isPerspectiveCamera ? THREE.MathUtils.degToRad(camera.getEffectiveFOV()) : 0.8;
    uniforms.uPx.value = (2 * Math.tan(fov / 2) / Math.max(1, h)) * px;
  };
  return outline;
}

/** Face animation state -> uniforms. s: { lookX, lookY (metres), blink, smile, open, wide, round, brow } */
export function setFaceState(material, s) {
  const u = material?.userData?.toon;
  if (!u) return;
  u.uState.value.set(s.lookX ?? 0, s.lookY ?? 0, s.blink ?? 0, s.smile ?? 0);
  u.uState2.value.set(s.open ?? 0, s.wide ?? 0, s.round ?? 0, s.brow ?? 0);
}
