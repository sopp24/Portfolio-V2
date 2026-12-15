// Anime (cel / toon) shading for the baked characters (phase 8, repainted in phase 9 as the cels of a hand-painted animated film). One uber
// material per character draws every part (a per-vertex part id picks the look), and an optional inverted-hull outline is the only extra draw.
//
//  * Light (phase 9): the scene's lights are GATHERED into ONE key light per fragment (their brightness-weighted mean direction and summed
//    colour; light arriving from opposite sides cancels into flat ambient), so a character shows two tones (lit / shade, a soft but defined
//    terminator with a slight painted wobble) plus a core shadow on large cloth forms only: never more than three, whatever the number of
//    lights. The shade is the local colour shifted cool / violet (warm rose on skin) and a little more saturated, held between fixed ratios
//    of the lit tone; the environment (the shop's probe) is a flat ambient; a warm golden rim catches the key side of the silhouette; stepped
//    highlights on leather and metal only. A cast shadow from the key is the same cel step as its terminator.
//  * Face: eyes, brows, mouth (talking shapes), nose tick, blush and the shopkeeper's tidy beard are DRAWN in the fragment shader on the
//    head mesh from its bind-pose position (head-local metres), projected partly towards the camera (curvature correction): crisp at any zoom,
//    independent of the mesh density, animated by uniforms (blink, iris tracking, visemes, smile, brow raise). No eye meshes, no mouth interior.
//  * Hair: a soft painted sheen on the crown, on the lit side only. Prints (gingham check, dotted lining) are drawn analytically from the
//    bind-pose position (no textures), with a slightly soft, painted edge.
//  * Outline: a second SkinnedMesh sharing the geometry and the skeleton, back faces pushed out along the skinned normal by a width that
//    is constant in pixels (clamped in metres, thinner with distance), coloured #3a2628 tinted towards the local colour. Every character mesh
//    carries userData.noInk: the environment's post ink pass skips it (no double lines).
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
uniform vec4 uFaceZ;      // surface depth of the eye band, of the mouth (head-local z), projection blend towards the camera, 0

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
    vec3 e = mix(uSclera, uSclera * 0.86, far);
    // the upper lid's soft shadow on the white (a cool painted band)
    e = mix(e, uSclera * vec3(0.76, 0.76, 0.88), smoothstep(yU - 0.003, yU - 0.0004, q.y) * 0.8);
    vec2 ic = vec2(uIris.z + uState.x * side, uIris.w + uState.y);
    vec2 ie = (q - ic) / vec2(uIris.x, uIris.x * uIris.y);
    float r = length(ie);
    float iaa = aa / uIris.x;
    float irisM = 1.0 - smoothstep(1.0 - iaa, 1.0 + iaa, r);
    // a simple painted iris (feature-animation style): its colour, a darker upper part in one soft step, a thin darker rim, a pupil
    vec3 ir = mix(uIrisC, uIrisD, smoothstep(0.02, 0.34, ie.y) * 0.8);
    ir = mix(ir, uIrisD * 0.75, smoothstep(0.82, 0.97, r) * 0.65 * (1.0 - far * 0.6));
    float pr = length(ie / vec2(uEyeMisc.x, uEyeMisc.x * 1.12));
    ir = mix(ir, uIrisD * 0.35, (1.0 - smoothstep(1.0 - iaa / uEyeMisc.x, 1.0 + iaa / uEyeMisc.x, pr)) * (1.0 - far * 0.7));
    // the upper lid's shadow on the iris
    ir = mix(ir, ir * 0.55, smoothstep(yU - 0.0028, yU - 0.0002, q.y) * 0.75);
    e = mix(e, ir, irisM);
    // highlights: one clear catch-light up and towards the nose side, a smaller one low on the other side (they follow the iris)
    float hs = uEyeMisc.w;
    vec2 h1 = (q - (ic + vec2(-0.32 * side, 0.42) * uIris.x * vec2(1.0, uIris.y))) / (uIris.x * hs * vec2(1.0, 1.25));
    float h1m = 1.0 - smoothstep(1.0 - 2.0 * iaa / hs, 1.0 + 2.0 * iaa / hs, length(h1));
    vec2 h2 = (q - (ic + vec2(0.36 * side, -0.46) * uIris.x * vec2(1.0, uIris.y))) / (uIris.x * hs * 0.42);
    float h2m = (1.0 - smoothstep(1.0 - 3.0 * iaa / hs, 1.0 + 3.0 * iaa / hs, length(h2))) * (1.0 - far);
    e = mix(e, vec3(1.0), max(h1m * 0.92, h2m * 0.6) * (1.0 - blink));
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
  float th = uEyePow.z * (0.7 + 0.4 * smoothstep(-0.8, 0.85, u)) * mix(1.0, 0.75, blink);
  th = max(th, aa * (0.85 + 0.35 * far));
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

// h = head-local position, n = bind normal (head-local orientation), vh = direction to the camera (head-local), returns the face colour;
// eyeMask marks the eyes (kept bright)
vec3 toonFace(vec3 col, vec3 h, vec3 n, vec3 vh, inout float eyeMask) {
  if (uFaceA.w < 0.5 || h.z < 0.0) return col;
  // Curvature correction: the 2D design is projected onto the face along a direction between the head's forward axis and the view, through
  // a reference depth (the eye band, the mouth). Seen from the front nothing changes; turned away, the far eye no longer shrinks to a sliver
  // and the near eye no longer smears round the cheek (a 2D animator's turnaround cheat). The features slide a few mm on the skin at most.
  vec3 pd = normalize(mix(vec3(0.0, 0.0, 1.0), vh, uFaceZ.z));
  vec2 slope = clamp(pd.xy / max(pd.z, 0.5), vec2(-0.75), vec2(0.75));
  float zf = mix(uFaceZ.y, uFaceZ.x, smoothstep(uMouth.x, uFaceA.y, h.y));
  vec3 h3 = h;
  h = vec3(h.xy - slope * (h.z - zf), h.z);
  float aa = max(max(fwidth(h.x), fwidth(h.y)) * 0.8, 0.00004);
  float side = h.x >= 0.0 ? 1.0 : -1.0;
  float mouthMask = 0.0;
  // blush (under the beard and the features)
  if (uBlush.z > 0.0) {
    vec2 bq = vec2((abs(h.x) - uBlush.x) / uBlush.w, (h.y - uBlush.y) / (uBlush.w * 0.55));
    col = mix(col, uBlushC, uBlush.z * exp(-dot(bq, bq)));
  }
  col = toonBeard(col, h3, n, aa);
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
varying vec3 vFormN;
uniform vec4 uRamp;      // terminator (n.l), softness, core-shadow edge (n.l), core-shadow strength
uniform vec4 uGain;      // key gain, ambient gain, golden rim strength, shadow saturation
uniform vec4 uShadeR;    // shadow / lit luminance ratio: min, max under a strong key, max with no clear key, paint wobble
uniform vec3 uShadeCloth; uniform vec3 uShadeSkin; uniform vec3 uShadeHair;
uniform vec4 uHair;      // band latitude, band width, strength, zig-zag count
uniform vec3 uHairHi;    // band colour multiplier
uniform vec3 uCheckC; uniform vec3 uDotC;
uniform float uBend;     // ambient normal bend towards the camera
uniform vec4 uForm;      // hair: how much it shades as one mass (the form normal), cast-shadow weight on skin (0: skin ignores shadow maps), 0, 0
uniform float uCrispOut; // 1 while rendering into a render target (the shop's post chain reads the crisp mask from the alpha)
uniform vec3 uCamH;      // the camera in the head's bind-pose space (the drawn features are projected partly towards it)
// per fragment: the part's look (TOON_SURFACE) and the light gathered by RE_Direct_Toon (ONE key light, see TOON_END)
float toonSpecK; float toonSpecEdge; float toonFlat; vec3 toonShade; float toonRimK; float toonTerm; float toonCore; float toonCrisp; float toonBandM; float toonShW; float toonFormK;
vec3 toonKeyDir = vec3( 0.0 ); vec3 toonKeyCol = vec3( 0.0 ); float toonKeyW = 0.0; float toonKeySh = 0.0; float toonSh = 1.0;
float toonLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
// a cheap smooth value noise (the painted wobble of the terminator)
float toonHash( vec3 p ) { return fract( sin( dot( p, vec3( 17.13, 41.71, 29.37 ) ) ) * 43758.55 ); }
float toonNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( toonHash( i ), toonHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( toonHash( i + vec3( 0, 1, 0 ) ), toonHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( toonHash( i + vec3( 0, 0, 1 ) ), toonHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( toonHash( i + vec3( 0, 1, 1 ) ), toonHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
${FACE_GLSL}
`;

// Every scene light is GATHERED, not shaded: its unshadowed colour, its direction weighted by its brightness, and its shadow. TOON_END turns
// the sum into ONE key light (the brightness-weighted mean direction; light that cancels out, e.g. two spots from opposite sides, becomes flat
// ambient) and shades with it once: two tones (plus a core shadow on large cloth forms) whatever the number of lights.
const TOON_DIRECT = /* glsl */`
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  float l = toonLum( directLight.color );
  toonKeyDir += directLight.direction * l;
  toonKeyCol += directLight.color;
  toonKeyW += l;
  toonKeySh += l * toonSh;
  toonSh = 1.0;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Toon
`;

const TOON_MAPS = /* glsl */`
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
  {
    vec3 toonBent = normalize( mix( geometryNormal, geometryViewDir, uBend ) );
    iblIrradiance += getIBLIrradiance( toonBent );
    if ( toonSpecK > 1.0 ) radiance += getIBLRadiance( geometryViewDir, geometryNormal, 0.35 );
  }
#endif
`;

const TOON_END = /* glsl */`
{
  vec3 N = geometryNormal, V = geometryViewDir;
  // hair shades partly as ONE mass (a normal from the head's centre): big painted shadow shapes instead of a blotch per curl
  if ( toonFormK > 0.0 ) N = normalize( mix( N, normalize( vFormN ), toonFormK ) );
  float kw = max( toonKeyW, 1e-6 );
  float kl = length( toonKeyDir );
  // the key: the brightness-weighted mean direction of every light (no light: from above, the painter's default)
  vec3 L = kl > 1e-5 ? toonKeyDir / kl : normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
  float coh = clamp( kl / kw, 0.0, 1.0 );
  vec3 keyC = toonKeyCol * coh;
  vec3 amb = ( irradiance + iblIrradiance ) * uGain.y + toonKeyCol * ( 1.0 - coh ) * 0.4;
  float shf = toonKeyW > 1e-6 ? toonKeySh / kw : 1.0;
  // the terminator: soft but defined, a little painted wobble (bind-pose noise: it sticks to the cloth), a touch of AA from fwidth
  float ndl = dot( N, L ) + ( toonNoise( vBind * 38.0 ) - 0.5 ) * uShadeR.w * ( 1.0 - toonFlat );
  float s = uRamp.y + fwidth( ndl ) * 0.5;
  // a cast shadow from the key: the same cel step, soft enough that shadow-map texels never draw a jagged line. Skin ignores it by default
  // (uForm.y): the self-shadow of the jaw and the hair on a neck is a jagged, coarse shape; the neck's painted shade is in its colour
  float shStep = mix( 1.0, smoothstep( 0.12, 0.88, shf ), toonShW );
  float lit = smoothstep( toonTerm - s, toonTerm + s, ndl ) * shStep;
  lit = mix( lit, max( lit, 0.85 ), toonFlat );
  float core = ( 1.0 - smoothstep( uRamp.z - s * 1.5, uRamp.z + s * 1.5, ndl ) ) * toonCore;
  // albedo: the hair band is a painted highlight on the LIT side only (never a fourth tone in the shade)
  vec3 alb = diffuseColor.rgb;
  alb = mix( alb, alb * uHairHi + 0.03, toonBandM * lit );
  // two light levels: lit = ambient + key, shade = ambient (+ a little key), the shade held between fixed ratios of the lit level so the cel
  // contrast reads the same under a bright sun, a dim spot or the ambient alone
  vec3 Elit = amb + keyC * uGain.x;
  vec3 Esh = amb + keyC * uGain.x * 0.1;
  float Ll = max( toonLum( Elit ), 1e-6 ), Ls = max( toonLum( Esh ), 1e-6 );
  float keyR = toonLum( keyC * uGain.x ) / Ll;
  float r = clamp( Ls / Ll, uShadeR.x, mix( uShadeR.z, uShadeR.y, smoothstep( 0.1, 0.45, keyR ) ) );
  Esh *= r * Ll / Ls;
  // the shade colour: the local colour shifted cool / violet (warm rose on skin) and a little more saturated, never grey
  vec3 tint = toonShade / max( toonLum( toonShade ), 1e-3 );
  vec3 cs = alb * Esh * tint;
  float cl0 = toonLum( cs );
  cs = max( mix( vec3( cl0 ), cs, uGain.w ), vec3( 0.0 ) );
  cs *= 1.0 - 0.2 * core;
  vec3 cl = alb * Elit;
  vec3 col = mix( cs, cl, lit );
  // a warm golden rim on the key side of the silhouette (the low sun catching the edge)
  float fres = smoothstep( 0.58, 0.86, 1.0 - saturate( dot( N, V ) ) );
  float rimSide = smoothstep( -0.05, 0.4, dot( N, L ) ) * shStep;
  col += fres * rimSide * toonRimK * uGain.z * keyC * mix( alb, vec3( toonLum( alb ) ), 0.3 ) * vec3( 1.0, 0.86, 0.62 ) * coh;
  reflectedLight.directDiffuse = col * RECIPROCAL_PI;
  reflectedLight.indirectDiffuse = vec3( 0.0 );
  // stepped highlights (leather, shoes, metal) from the key only
  if ( toonSpecK > 0.0 ) {
    vec3 hv = normalize( L + V );
    float sp = smoothstep( toonSpecEdge - 0.012, toonSpecEdge + 0.012, dot( N, hv ) ) * lit;
    reflectedLight.directSpecular += keyC * sp * toonSpecK * 0.08;
  }
  if ( toonSpecK > 1.0 ) reflectedLight.indirectSpecular += radiance * diffuseColor.rgb * 0.6;
}
`;

// per-part look, after the vertex colour is applied (diffuseColor = vertex colour)
const TOON_SURFACE = /* glsl */`
{
  int tid = int( vMat + 0.5 );
  toonSpecK = 0.0; toonSpecEdge = 0.97; toonFlat = 0.0; toonShade = uShadeCloth; toonRimK = 1.0; toonTerm = uRamp.x; toonCore = uRamp.w; toonCrisp = 0.0;
  toonBandM = 0.0; toonShW = 1.0; toonFormK = 0.0;
  vec3 hl = ( vBind - uHeadC ) / uFaceA.z;
  // skin: two tones only, the terminator further round (faces stay in one calm, lit tone)
  if ( tid == 0 || tid == 1 ) { toonShade = uShadeSkin; toonRimK = 0.9; toonTerm = uRamp.x - 0.14; toonCore = 0.0; toonShW = uForm.y; }
  if ( tid == 1 ) {
    float em = 0.0;
    // the camera in head-local space: the drawn features are projected partly along the view (curvature correction, see toonFace)
    vec3 vh = normalize( uCamH - vBind );
    diffuseColor.rgb = toonFace( diffuseColor.rgb, hl, normalize( vBindN ), vh, em );
    // the face shades in one calm tone (a terminator further round), the neck below the jaw exactly like the other skin parts (the chest
    // and hands): where the head's neck meets a skin part, both shade the same and the seam never shows
    toonFlat = em; toonCrisp = step( -0.115, hl.y ); toonTerm = uRamp.x - 0.14 - 0.1 * smoothstep( -0.13, -0.09, hl.y );
  }
  if ( tid == 2 || tid == 15 ) {
    toonShade = uShadeHair; toonCore = 0.0;
    if ( tid == 2 ) toonFormK = uForm.x;
    if ( tid == 2 && uHair.z > 0.0 ) {
      vec3 dh = normalize( hl - vec3( 0.0, 0.015, -0.012 ) );
      float lon = atan( dh.x, dh.z );
      // a soft painted sheen on the crown (a few broad teeth, not a glossy ring), on the side facing the camera
      float u = lon * uHair.w / 6.2831853;
      float zig = abs( fract( u ) - 0.5 ) * 2.0;
      float tooth = fract( sin( floor( u ) * 91.7 ) * 4375.85 );
      float fw = max( fwidth( dh.y ), 1e-4 );
      float topE = uHair.x + uHair.y * ( 0.45 + 0.25 * tooth );
      float botE = uHair.x - uHair.y * 0.35 - uHair.y * ( 0.6 + 0.9 * tooth ) * pow( 1.0 - zig, 2.0 );
      float band = smoothstep( botE - fw * 2.0, botE + fw * 2.0, dh.y ) * ( 1.0 - smoothstep( topE - fw * 3.0, topE + fw * 3.0, dh.y ) );
      float facing = smoothstep( 0.05, 0.5, normalize( vNormal ).z ) * smoothstep( -0.2, 0.25, dh.z + 0.25 );
      toonBandM = band * facing * uHair.z;
    }
  }
  if ( tid == 6 || tid == 12 ) { toonSpecK = 0.55; toonSpecEdge = 0.965; }
  if ( tid == 7 ) { toonSpecK = 1.6; toonSpecEdge = 0.9; toonRimK = 1.4; toonCore = 0.0; }
  if ( tid == 11 ) toonCore = 0.0;
  if ( tid == 8 || tid == 9 ) {
    vec3 an = abs( normalize( vBindN ) );
    vec2 uv = an.x > an.y && an.x > an.z ? vBind.zy : ( an.y > an.z ? vBind.xz : vBind.xy );
    // painted prints: a slightly soft edge (a brush, not a vector), fading to the mean colour by pixel footprint
    if ( tid == 8 ) {
      uv /= 0.0085;
      float fw = max( fwidth( uv.x ), fwidth( uv.y ) ) + 0.06;
      float sx = smoothstep( 0.5 - fw, 0.5 + fw, fract( uv.x ) ), sy = smoothstep( 0.5 - fw, 0.5 + fw, fract( uv.y ) );
      float sq = mix( sx + sy, 1.0, smoothstep( 0.25, 0.6, fw ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, uCheckC, 0.3 * sq );
    } else {
      uv /= 0.0062;
      float fw = max( fwidth( uv.x ), fwidth( uv.y ) ) + 0.04;
      vec2 f = fract( uv + vec2( 0.5 * step( 0.5, fract( uv.y * 0.5 ) ), 0.0 ) ) - 0.5;
      float d = smoothstep( 0.2 + fw, 0.2 - fw, length( f ) );
      d = mix( d, 0.13, smoothstep( 0.2, 0.5, fw ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, uDotC, 0.8 * d );
    }
  }
}
`;

// ---------------------------------------------------------------------------------------------
// materials
// ---------------------------------------------------------------------------------------------
// ramp: [terminator n.l, softness, core-shadow edge n.l, core-shadow strength (cloth)]; gain: [key, ambient, golden rim, shadow saturation];
// shadeR: [shadow / lit luminance ratio min, max under a strong key, max with no clear key, terminator paint wobble]; shade*: the shadow hue
// (normalised to its luminance: only the hue shift counts); hair: [band latitude, width, strength, teeth]
export const TOON_DEFAULTS = {
  ramp: [0.04, 0.045, -0.5, 1.0], form: [0.5, 0.0], gain: [0.9, 1.0, 0.55, 1.16], shadeR: [0.5, 0.64, 0.8, 0.07], bend: 0.7,
  shadeCloth: [0.8, 0.8, 1.1], shadeSkin: [1.0, 0.8, 0.86], shadeHair: [0.84, 0.8, 1.08],
  hair: [0.62, 0.05, 0.3, 9], hairHi: [1.28, 1.24, 1.16], check: [0.36, 0.5, 0.86], dots: [0.55, 0.22, 0.18]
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
    uState2: { value: new THREE.Vector4(0, 0, 0, 0) },
    uFaceZ: { value: new THREE.Vector4(F.eyeZ ?? 0.07, F.mouthZ ?? 0.07, F.project ?? 0.42, 0) }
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
    uRamp: { value: new THREE.Vector4(...T.ramp) }, uGain: { value: new THREE.Vector4(...T.gain) }, uShadeR: { value: new THREE.Vector4(...T.shadeR) }, uBend: { value: T.bend },
    uCamH: { value: new THREE.Vector3(0, 1.66, 2) }, uCrispOut: { value: 1 }, uForm: { value: new THREE.Vector4(...T.form, 0, 0) },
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
      .replace("#include <common>", `#include <common>\n${idAttr}varying vec3 vBind;\nvarying vec3 vBindN;\nvarying float vMat;\nvarying vec3 vFormN;\nuniform vec3 uHeadC;\nuniform vec4 uFaceA;`)
      // the form normal: from a point inside the head (hair shades as one mass), skinned and taken to view space like the real normal
      .replace("#include <skinnormal_vertex>", `#include <skinnormal_vertex>
vec3 toonFormN = position - ( uHeadC + vec3( 0.0, 0.012, -0.018 ) * uFaceA.z );
#ifdef USE_SKINNING
toonFormN = ( skinMatrix * vec4( toonFormN, 0.0 ) ).xyz;
#endif
vFormN = normalMatrix * toonFormN;`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBind = position; vBindN = normal; vMat = toonMat;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${TOON_PARS}`)
      .replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>\n${TOON_DIRECT}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${TOON_SURFACE}`)
      // every light's shadow is kept apart from its colour (toonSh): the key's cast shadow becomes the same cel step as its terminator
      .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \?/g, "toonSh = ( directLight.visible && receiveShadow ) ?"))
      .replace("#include <lights_fragment_maps>", TOON_MAPS)
      .replace("#include <lights_fragment_end>", TOON_END)
      // the drawn face stays crisp under the shop's painterly smoothing (postfx.js: alpha 0.5 = the crisp mask, like markCrisp)
      // (only into a render target: drawn straight to a canvas, alpha 0.5 would let the page show through the face)
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\nif ( toonCrisp > 0.5 && uCrispOut > 0.5 ) gl_FragColor.a = 0.5;");
  };
  mat.customProgramCacheKey = () => "toon-v2" + (fixedId === null ? "" : ":" + fixedId);
  // the camera in the head's bind-pose space (the space of the drawn face): the features are projected partly towards it
  mat.onBeforeRender = (renderer, scene, camera, geometry, object) => {
    uniforms.uCrispOut.value = renderer.getRenderTarget() ? 1 : 0;
    if (face) headCamera(object, camera, uniforms.uCamH.value);
  };
  return mat;
}

const _m = new THREE.Matrix4(), _cam = new THREE.Vector3();
// Camera position in the bind-pose space of a skinned mesh's head bone (identity bind pose if the mesh is not skinned).
function headCamera(object, camera, out) {
  _cam.setFromMatrixPosition(camera.matrixWorld);
  const sk = object.skeleton;
  let i = object.userData.toonHeadIndex;
  if (sk && i === undefined) { i = sk.bones.findIndex((b) => b.name === "head"); object.userData.toonHeadIndex = i; }
  if (!sk || i < 0) { out.copy(_cam).applyMatrix4(_m.copy(object.matrixWorld).invert()); return; }
  // skinned world position of a head vertex = matrixWorld * bindMatrixInverse * bone.matrixWorld * boneInverse * bindMatrix * position
  _m.copy(object.matrixWorld).multiply(object.bindMatrixInverse).multiply(sk.bones[i].matrixWorld).multiply(sk.boneInverses[i]).multiply(object.bindMatrix);
  out.copy(_cam).applyMatrix4(_m.invert());
}

/**
 * Inverted-hull outline: back faces of the same skinned geometry, pushed out along the skinned normal by `px` pixels (clamped to
 * [minW, maxW] metres and thinned with distance, so a far character never gets a heavy line), coloured #3a2628 (the film's warm plum ink)
 * tinted towards the local colour. Bolder on the hair (the silhouette), thinner on the face, the straps and the metal.
 * opts: { px, minW, maxW, color (sRGB ink), tint (0..1 towards the local colour), far: [start, end metres, width factor at end] }.
 */
export function createOutlineMaterial({ px = 1.3, minW = 0.00025, maxW = 0.0026, color = [0.227, 0.149, 0.157], tint = 0.32, far = [2.5, 9, 0.55] } = {}) {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, name: "toon-outline" });
  const uniforms = { uPx: { value: 0.001 }, uW: { value: new THREE.Vector2(minW, maxW) }, uLineC: { value: v3(color) }, uTint: { value: tint }, uFar: { value: new THREE.Vector3(...far) } };
  mat.userData.outline = { uniforms, px };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float toonMat;\nuniform float uPx;\nuniform vec2 uW;\nuniform vec3 uFar;")
      .replace("#include <skinning_vertex>", `#include <skinning_vertex>
float toonOW = 0.0;
{
  float os = 1.0;
  if ( abs( toonMat - 1.0 ) < 0.5 ) os = 0.5;           // face: thin (no dark rim round the nose and the chin)
  else if ( abs( toonMat - 0.0 ) < 0.5 ) os = 0.8;      // skin (neck, hands)
  else if ( abs( toonMat - 2.0 ) < 0.5 ) os = 1.18;     // hair: the boldest line, it carries the silhouette
  else if ( abs( toonMat - 11.0 ) < 0.5 ) os = 0.3;     // webbing straps
  else if ( abs( toonMat - 7.0 ) < 0.5 ) os = 0.45;     // metal bits
  vec4 omv = modelViewMatrix * vec4( transformed, 1.0 );
  float dist = -omv.z;
  float fade = mix( 1.0, uFar.z, smoothstep( uFar.x, uFar.y, dist ) );
  float ow = clamp( dist * uPx * fade, uW.x, uW.y ) * os;
  transformed += normalize( objectNormal ) * ow;
  toonOW = ow;
}`)
      // pushed back along the view ray by a few widths: the hull stays hidden in shallow creases (nose, collar) and only shows at silhouettes
      .replace("#include <project_vertex>", `#include <project_vertex>
mvPosition.xyz += normalize( mvPosition.xyz ) * toonOW * 3.0;
gl_Position = projectionMatrix * mvPosition;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uLineC;\nuniform float uTint;")
      .replace("#include <color_fragment>", `#include <color_fragment>
{
  // the ink, tinted towards a dark, saturated version of the local colour (a line on a mustard sleeve is a warmer brown than on denim)
  vec3 c = diffuseColor.rgb;
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = max( mix( vec3( l ), c, 1.4 ), vec3( 0.0 ) );
  vec3 local = c * ( dot( uLineC, vec3( 0.2126, 0.7152, 0.0722 ) ) / max( l, 0.02 ) );
  diffuseColor.rgb = mix( uLineC, min( local, vec3( 0.12 ) ), uTint );
}`);
  };
  mat.customProgramCacheKey = () => "toon-outline-v2";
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
  outline.userData.noInk = true;      // the environment's post ink pass skips the characters (they carry their own line)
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
