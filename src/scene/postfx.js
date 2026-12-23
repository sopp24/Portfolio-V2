// Post-processing chain. The painted look ("soft painted, like hand-painted anime film backgrounds") folds a PAINT stage into the grade pass (no
// extra full-screen pass): a soft generalised-Kuwahara smoothing (16 bilinear taps: CG detail settles into paint patches, edges kept), very
// discreet depth-based ink lines (silhouettes + creases, thin, tinted from the local colour, never black, fading with distance), a static
// paper / canvas tooth and a warm, low-contrast painted grade. Text stays crisp: covers, signs, cards and posters write alpha = 0.5 into
// the scene target (markCrisp) and the smoothing skips those pixels. Tiers: high and medium get the whole stage, low only the grade, the
// paper and the lines' cheap cousin (none). Older notes below describe the v2 grade the paint stage builds on.
//
// Post-processing chain, art direction v2 ("punchy filmic day"):
//   scene (linear HDR) -> GTAO (high) -> bloom -> depth of field (held record, high) -> painting filter (medium / high) -> GRADE
//   (TAA right after the scene on medium; high anti-aliases with 4x MSAA, low with the grade's FXAA-lite)
// The GRADE pass replaces the old OutputPass + grade pair: ONE full-screen pass does exposure, contrast around mid-grey,
// coloured-shadow / warm-highlight split tone, saturation + vibrance, a colour-preserving tone map (Khronos "PBR Neutral"
// shoulder, so the palette hexes keep their hue), sRGB encoding, a gentle display S-curve, a light tinted vignette,
// fine grain, a luminance unsharp mask (tiers with `sharpen`), an edge-adaptive FXAA-lite (low tier, `fxaa`) and the fade.
// No chromatic aberration. The shadow tint is chroma-aware: it cools warm neutrals (cream walls and tiles go lavender) while
// leaving saturated paints (coral, teal, violet) on their own hue, so a shaded coral wall stays coral instead of drifting crimson.
import * as THREE from "three";
import { EffectComposer, RenderPass, UnrealBloomPass, ShaderPass } from "three-addons";

// Load diet: the passes only the high tier uses (GTAO, depth of field) live in their own vendored bundle
// (scripts/addons-extra-entry.js -> vendor/three-addons-extra.min.js, ~38 KB), loaded only when a tier asks for them: world.js awaits
// loadExtraPasses(quality) before it builds the post chain; a chain built before they arrive simply runs without them (`missingExtras`).
let EXTRA = null, extraLoading = null;
const needsExtra = (quality) => !!(quality?.ao || quality?.dof);
export function loadExtraPasses(quality) {
  if (EXTRA || !needsExtra(quality)) return Promise.resolve(!!EXTRA || !needsExtra(quality));
  extraLoading ??= import(new URL("../../vendor/three-addons-extra.min.js", import.meta.url).href)
    .then((m) => { EXTRA = m; return true; })
    .catch((error) => { console.warn("High-tier post passes unavailable.", error); extraLoading = null; return false; });
  return extraLoading;
}

// ---------------------------------------------------------------------------------------------
// The ink ("playable animated film"): shared by the grade pass and the TAA resolve. On medium at rest the TAA resolve draws it on
// the jittered frame, so the lines are temporally anti-aliased like the rest of the image (drawn in the grade, they would shimmer with
// the sub-pixel jitter); otherwise (camera moving, high with MSAA) the grade draws it.
const INK_GLSL = /* glsl */`
    uniform sampler2D tDepth;
    uniform float uNear, uFar, uEdge, uEdgeWidth, uEdgeFar, uEdgeThick, uInkCrease, uInkSoft;
    uniform vec3 uEdgeTint;
    uniform mat4 uInvProj, uCamWorld;
    uniform vec2 uInkRes;
    float inkHash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * .1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    // view-space distance from the depth buffer (its reciprocal is linear in screen space on any plane: its second difference is ~0 on
    // flat surfaces and peaks on creases, so creases are found without a normal buffer)
    float inkViewZ(vec2 uv) {
      float d = texture2D(tDepth, uv).x * 2. - 1.;
      return 2. * uNear * uFar / (uFar + uNear - d * (uFar - uNear));
    }
    // ---- ink: a hand-drawn line, coloured, thick on silhouettes, thin on creases ------------------------------
    // The line sits on the NEAR side of a depth break (it belongs to the object in front, like a contour drawn round it), so a mesh
    // excluded from the ink (alpha < .35: the characters draw their own outline) never gets a line, not even on the background
    // pixels round it. Pressure (opacity) wobbles with a low-frequency noise of the WORLD position (reconstructed from the depth), so
    // the irregularity is drawn on the objects and does not crawl when the camera turns or walks.
    float vnoise(vec3 p) {
      vec3 i = floor(p), f = fract(p);
      f = f * f * (3. - 2. * f);
      float k0 = i.z * 17.13, k1 = (i.z + 1.) * 17.13;
      float a = mix(mix(inkHash(i.xy + k0), inkHash(i.xy + vec2(1., 0.) + k0), f.x), mix(inkHash(i.xy + vec2(0., 1.) + k0), inkHash(i.xy + vec2(1., 1.) + k0), f.x), f.y);
      float b = mix(mix(inkHash(i.xy + k1), inkHash(i.xy + vec2(1., 0.) + k1), f.x), mix(inkHash(i.xy + vec2(0., 1.) + k1), inkHash(i.xy + vec2(1., 1.) + k1), f.x), f.y);
      return mix(a, b, f.z);
    }
    vec3 worldAt(vec2 uv) {
      vec4 v = uInvProj * vec4(uv * 2. - 1., texture2D(tDepth, uv).x * 2. - 1., 1.);
      return (uCamWorld * vec4(v.xyz / v.w, 1.)).xyz;
    }
    // 0..1 ink coverage at this pixel
    float inkLines(vec2 uv, float crisp, out float zC) {
      zC = inkViewZ(uv);
      if (zC > uFar * .9) return 0.;
      float fade = 1. - smoothstep(uEdgeFar, uEdgeFar * 2., zC);
      if (fade <= 0.) return 0.;
      // thin taps (creases, ~1 px) and wide taps (silhouettes, uEdgeThick x; thinner with distance). The brush's weight
      // swells and thins along a form (a noise of the world position, so it stays on the object), like a background painter's line
      vec3 wp = worldAt(uv);
      float weight = mix(.55, 1.5, vnoise(wp * 1.3 + 2.7));
      vec2 px = uEdgeWidth / uInkRes;
      float zL = inkViewZ(uv - vec2(px.x, 0.)), zR = inkViewZ(uv + vec2(px.x, 0.)), zD = inkViewZ(uv - vec2(0., px.y)), zU = inkViewZ(uv + vec2(0., px.y));
      vec2 pw = px * uEdgeThick * weight * mix(1., .55, smoothstep(2., 8., zC));
      float wL = inkViewZ(uv - vec2(pw.x, 0.)), wR = inkViewZ(uv + vec2(pw.x, 0.)), wD = inkViewZ(uv - vec2(0., pw.y)), wU = inkViewZ(uv + vec2(0., pw.y));
      // silhouette: a neighbour clearly FARTHER than this pixel (relative step: reads the same near and far)
      float far1 = max(max(zL, zR), max(zD, zU)), far2 = max(max(wL, wR), max(wD, wU));
      float sil = max(smoothstep(.04, .1, (far1 - zC) / zC), smoothstep(.05, .12, (far2 - zC) / zC) * .85);
      // crease: second difference of 1/z (zero on planes, peaks on folds); thin and lighter, none on text and artwork
      float iC = 1. / zC;
      float lap = (abs(1. / zL + 1. / zR - 2. * iC) + abs(1. / zD + 1. / zU - 2. * iC)) / iC;
      float crease = smoothstep(.008, .024, lap) * (1. - sil) * (1. - crisp);
      float ink = max(sil, crease * uInkCrease * smoothstep(.45, 1.1, weight));      // creases: only where the brush is heavier
      if (ink <= .001) return 0.;
      ink *= (.7 + .3 * smoothstep(.2, .7, vnoise(wp * 2.3))) * (.86 + .14 * vnoise(wp * 7.1 + 13.7));
      ink *= smoothstep(.14, .36, vnoise(wp * 1.9 + 5.1));                          // the line breaks off here and there (dry brush)
      return ink * fade;
    }
    // the ink over a colour: the base plum-brown tinted by the local hue (a darker, saturated version of the colour it outlines).
    // alpha = the scene target's mask (markCrisp .5: no crease lines; markNoInk .25: no line at all)
    float gInk;          // the last applyInk's coverage (the TAA resolve marks inked decor pixels so the painting filter keeps them)
    vec3 applyInk(vec3 hdr, vec2 uv, float alpha) {
      gInk = 0.;
      if (uEdge < .001 || alpha < .35) return hdr;
      float crisp = 1. - smoothstep(.6, .9, alpha);
      float zC;
      float ink = inkLines(uv, crisp, zC) * uEdge;
      gInk = ink;
      if (ink <= .001) return hdr;
      float l = dot(hdr, vec3(.2126, .7152, .0722));
      vec3 hue = clamp(hdr / (l + .06), 0., 2.5);
      vec3 inkCol = uEdgeTint * mix(vec3(1.), hue, .45);
      // uInkSoft -> 1: no drawn line, a soft darker painted edge (the local colour, darker and cooler: painted backgrounds have no
      // outlines, the lines belong to the characters)
      inkCol = mix(inkCol, hdr * vec3(.6, .6, .72), uInkSoft);
      return mix(hdr, inkCol, clamp(ink, 0., 1.));
    }
`;
const INK_UNIFORMS = () => ({
  tDepth: { value: null }, uNear: { value: .08 }, uFar: { value: 120 }, uEdge: { value: 0 }, uEdgeWidth: { value: 1 }, uEdgeFar: { value: 9 },
  uEdgeThick: { value: 2 }, uInkCrease: { value: .5 }, uInkSoft: { value: 0 }, uEdgeTint: { value: new THREE.Color(.042, .019, .021) }, uInvProj: { value: new THREE.Matrix4() },
  uCamWorld: { value: new THREE.Matrix4() }, uInkRes: { value: new THREE.Vector2(1, 1) }
});
const INK_KEYS = Object.keys(INK_UNIFORMS());

const GradeShader = {
  name: "StoreGrade",
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uExposure: { value: .95 },
    uContrast: { value: 1.3 },
    uPivot: { value: .3 },
    uSat: { value: 1.12 },
    uVibrance: { value: .22 },
    uShadowTint: { value: new THREE.Color(.98, .96, 1.06) },  // multiplies the darker half of the image: cool lavender, hue-safe for cream (R >= G, so cream never turns khaki or pink)
    uHighlightTint: { value: new THREE.Color(1.07, 1.0, .9) }, // multiplies highlights: warm orange
    uCurve: { value: .3 },
    uGrain: { value: .035 },
    uGrainAnim: { value: 1 },
    uVignette: { value: .17 },
    uSharpen: { value: 0 },
    uBlack: { value: new THREE.Color(.04, .04, .07) },    // display black level: a violet floor so deep ink never reads as dead black (coloured shadows, brief section 2)
    uFxaa: { value: 0 },
    uAspect: { value: 1 },
    uFade: { value: 1 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    // paint stage + ink (INK_UNIFORMS)
    ...INK_UNIFORMS(),
    uInkDone: { value: 0 },        // 1 when the TAA resolve already drew the ink this frame
    uPaint: { value: 0 },          // Kuwahara smoothing amount (0 = off)
    uPaintRadius: { value: 1 },    // tap spacing in buffer pixels
    uPaper: { value: 0 },          // paper / canvas tooth
    uPaperScale: { value: 1 },
    // painted aerial perspective (medium / high: needs the depth texture of the ink): far things melt into a warm, light haze
    uHaze: { value: 0 }, uHazeNear: { value: 2 }, uHazeFar: { value: 14 }, uHazeColor: { value: new THREE.Color(.62, .55, .52) },
    // hand wobble (px): the painted decor is sampled through a small offset field anchored in the world, so long straight CG
    // edges waver like brush lines (stable while the camera moves; text, covers, characters and paper cards are never displaced)
    uWobble: { value: 0 },
    // the painting filter (anisotropic Kuwahara, half resolution: createPaintPass), mixed over the decor
    tAkf: { value: null }, uAkf: { value: 0 }, uAkfRes: { value: new THREE.Vector2(1, 1) }, uAkfEdge: { value: 30 },
    tPencil: { value: null }, uPencil: { value: 0 }, uPencilScale: { value: 3 }
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uExposure, uContrast, uPivot, uSat, uVibrance, uCurve, uGrain, uGrainAnim, uVignette, uSharpen, uFxaa, uAspect, uFade;
    uniform vec3 uShadowTint, uHighlightTint, uBlack;
    uniform vec2 uResolution;
    uniform float uPaint, uPaintRadius, uPaper, uPaperScale, uInkDone, uHaze, uHazeNear, uHazeFar, uWobble;
    uniform vec3 uHazeColor;
    uniform sampler2D tAkf;
    uniform float uAkf, uAkfEdge;
    uniform sampler2D tPencil; uniform float uPencil, uPencilScale;
    uniform vec2 uAkfRes;
    varying vec2 vUv;
    ${INK_GLSL}
    const vec3 LUMA = vec3(.2126, .7152, .0722);

    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * .1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    // Khronos PBR Neutral tone mapper: keeps base colours intact below the shoulder, compresses highlights toward white.
    vec3 toneNeutral(vec3 color) {
      const float startCompression = .8 - .04;
      const float desaturation = .09;
      float x = min(color.r, min(color.g, color.b));
      float offset = x < .08 ? x - 6.25 * x * x : .04;
      color -= offset;
      float peak = max(color.r, max(color.g, color.b));
      if (peak < startCompression) return color;
      float d = 1. - startCompression;
      float newPeak = 1. - d * d / (peak + d - startCompression);
      color *= newPeak / peak;
      float g = 1. - 1. / (desaturation * (peak - newPeak) + 1.);
      return mix(color, vec3(newPeak), g);
    }
    vec3 srgbEncode(vec3 c) {
      c = clamp(c, 0., 1.);
      return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
    }
    // FXAA-lite (low tier): classic 5-tap luma edge search, but every average is taken on compressed (c / (1 + peak)) values so a bright HDR
    // pixel cannot flicker through its neighbours. Flat areas exit after the 4 corner taps.
    vec3 comp(vec3 c) { return c / (1. + max(c.r, max(c.g, c.b))); }
    vec3 uncomp(vec3 x) { return x / (1. - min(max(x.r, max(x.g, x.b)), .985)); }
    vec3 fxaaLite(vec2 uv, vec3 rgbM) {
      vec2 px = 1. / uResolution;
      vec3 cM = comp(rgbM);
      vec3 cNW = comp(texture2D(tDiffuse, uv + vec2(-1., -1.) * px).rgb), cNE = comp(texture2D(tDiffuse, uv + vec2(1., -1.) * px).rgb);
      vec3 cSW = comp(texture2D(tDiffuse, uv + vec2(-1., 1.) * px).rgb), cSE = comp(texture2D(tDiffuse, uv + vec2(1., 1.) * px).rgb);
      float lM = dot(cM, LUMA), lNW = dot(cNW, LUMA), lNE = dot(cNE, LUMA), lSW = dot(cSW, LUMA), lSE = dot(cSE, LUMA);
      float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
      if (lMax - lMin < max(.03, lMax * .12)) return rgbM;                 // not an edge: keep the pixel untouched
      vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
      float reduce = max((lNW + lNE + lSW + lSE) * .03125, 1. / 128.);
      dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), vec2(-6.), vec2(6.)) * px;
      vec3 a = .5 * (comp(texture2D(tDiffuse, uv + dir * (1. / 3. - .5)).rgb) + comp(texture2D(tDiffuse, uv + dir * (2. / 3. - .5)).rgb));
      vec3 b = a * .5 + .25 * (comp(texture2D(tDiffuse, uv + dir * -.5).rgb) + comp(texture2D(tDiffuse, uv + dir * .5).rgb));
      float lB = dot(b, LUMA);
      return uncomp((lB < lMin || lB > lMax) ? a : b);
    }
    // ---- paint stage -------------------------------------------------------------------------------
    // generalised Kuwahara, four quadrants of four bilinear taps (each tap averages 2x2 texels), weighted toward the flattest quadrant
    vec3 kuwahara(vec2 uv, vec3 center) {
      vec2 px = uPaintRadius / uResolution;
      vec3 acc = vec3(0.); float wsum = 0.;
      for (int q = 0; q < 4; q++) {
        vec2 sg = vec2(q == 1 || q == 3 ? -1. : 1., q >= 2 ? -1. : 1.);
        vec3 m = vec3(0.), m2 = vec3(0.);
        for (int t = 0; t < 4; t++) {
          vec2 o = vec2(t == 1 || t == 3 ? 1.5 : .5, t >= 2 ? 1.5 : .5) * sg;
          vec3 c = comp(texture2D(tDiffuse, uv + o * px).rgb);
          m += c; m2 += c * c;
        }
        m *= .25;
        vec3 v = max(m2 * .25 - m * m, 0.);
        float w = 1. / (1. + pow(1200. * (v.r + v.g + v.b), 2.));
        acc += m * w; wsum += w;
      }
      return uncomp(acc / wsum);
    }
    // the half-resolution painting, upsampled edge-aware: the 4 nearest paint texels, weighted bilinearly, by how much of the decor they hold
    // and by their likeness to this pixel (so a patch never smears across a form's edge)
    vec3 akfUp(vec2 uv, vec3 hdr, out float cover) {
      vec2 hp = uv * uAkfRes - .5, f = fract(hp), t = 1. / uAkfRes;
      vec2 b = (floor(hp) + .5) * t;
      vec3 ch = comp(hdr);
      vec4 acc = vec4(0.); float cov = 0.;
      for (int j = 0; j < 4; j++) {
        vec2 o = vec2(j == 1 || j == 3 ? 1. : 0., j >= 2 ? 1. : 0.);
        vec4 p = texture2D(tAkf, b + o * t);
        float wb = (o.x > .5 ? f.x : 1. - f.x) * (o.y > .5 ? f.y : 1. - f.y);
        vec3 d = comp(p.rgb) - ch;
        float w = wb * p.a * exp(-dot(d, d) * uAkfEdge) + 1e-5 * wb;
        acc += vec4(p.rgb * w, w); cov += wb * p.a;
      }
      cover = cov;
      return acc.rgb / acc.w;
    }
    // paper / canvas tooth: fine fibres + a soft mottled wash, static on screen (the image is painted on it)
    float paper(vec2 frag) {
      vec2 p = frag * uPaperScale;
      float fib = hash(floor(p * vec2(.5, 1.6))) * .5 + hash(floor(p * vec2(1.7, .45)) + 17.) * .5;
      vec2 cell = floor(p / 48.), f = fract(p / 48.);
      f = f * f * (3. - 2. * f);
      float a = hash(cell), b = hash(cell + vec2(1., 0.)), c = hash(cell + vec2(0., 1.)), d = hash(cell + vec2(1., 1.));
      float wash = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      return (fib - .5) * .6 + (wash - .5) * .8;
    }

    // HDR (linear) -> graded, tone-mapped, still linear display values
    vec3 grade(vec3 c) {
      c = max(c * uExposure, 0.);
      {
        // contrast around the scene's mid-tone (a bright day scene sits above photographic mid grey). Mostly applied on LUMINANCE (c scaled by
        // the contrasted-luma ratio) so a saturated paint keeps its hue and chroma: a per-channel curve crushes the low channels and turns coral
        // into hot crimson and teal into deep blue. Brighter than the mid-tone, up to 40 % per-channel keeps the punch of saturated colours in the lights.
        float l0 = max(dot(c, LUMA), 1e-5);
        vec3 byLuma = c * (pow(l0 / uPivot, uContrast) * uPivot / l0);
        vec3 byChannel = pow(c / uPivot, vec3(uContrast)) * uPivot;
        c = mix(byLuma, byChannel, .4 * smoothstep(.6 * uPivot, 1.6 * uPivot, l0));   // shadows: luma only (hue-stable, no crushed navy); lights: up to 40 % per-channel
      }
      float l = dot(c, LUMA);
      float mx0 = max(c.r, max(c.g, c.b)), mn0 = min(c.r, min(c.g, c.b));
      float chroma0 = (mx0 - mn0) / (mx0 + 1e-4);
      float keep = 1. - .85 * smoothstep(.45, .9, chroma0);              // saturated paints keep their own hue in shade
      c *= mix(vec3(1.), uShadowTint, (1. - smoothstep(0., .5, l)) * keep);   // coloured shadows
      c *= mix(vec3(1.), uHighlightTint, smoothstep(.55, 2.6, l));      // warm sun highlights
      float l2 = dot(c, LUMA);
      float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
      float chroma = (mx - mn) / (mx + 1e-4);
      c = mix(vec3(l2), c, uSat + uVibrance * (1. - chroma));           // saturation + vibrance (muted colours gain more)
      return toneNeutral(c);
    }
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec2 uv = vUv;
      if (uWobble > .001 && src.a > .9) {
        vec3 wp = worldAt(vUv);
        // plus a slower octave (~60 cm), so a long straight edge bows like a line drawn by hand, not only trembles
        vec2 off = vec2(vnoise(wp * 5.3), vnoise(wp * 5.3 + 31.7)) - .5 + (vec2(vnoise(wp * 1.6 + 7.3), vnoise(wp * 1.6 + 53.1)) - .5) * 1.3;
        vec2 uv2 = vUv + off * 2. * uWobble / uResolution;
        vec4 s2 = texture2D(tDiffuse, uv2);
        if (s2.a > .9) { src.rgb = s2.rgb; uv = uv2; }                   // never pull text, covers or characters across their edges
      }
      vec3 hdr = src.rgb;
      // the mask in the scene target's alpha: 1 = painted, .5 = crisp (markCrisp: covers, signs, cards, posters: no smoothing, no crease
      // lines), .25 = no ink (markNoInk: the characters, which draw their own outline: no smoothing, no line; see applyInk)
      float crisp = 1. - smoothstep(.6, .9, src.a);
      if (uFxaa > .5) hdr = fxaaLite(vUv, hdr);
      if (uPaint > .001 && crisp < .99) hdr = mix(hdr, kuwahara(uv, hdr), uPaint * (1. - crisp));
      if (uAkf > .001 && src.a > .9) { float cov; vec3 pa = akfUp(uv, hdr, cov); hdr = mix(hdr, pa, uAkf * smoothstep(.3, .8, cov)); }
      if (uInkDone < .5) hdr = applyInk(hdr, vUv, src.a);               // (medium at rest: already drawn in the TAA resolve)
      // a colour-pencil / dry-brush layer over the decor's large surfaces, in WORLD space (planar on the surface's main axis, so
      // the strokes lie on the wall or the board and never crawl with the camera): cool hatching that builds up in the shade, a few warm
      // light strokes in the light, fading out with distance. After the painting filter (it would flatten them), decor pixels only.
      if (uPencil > .001 && src.a > .9) {
        vec3 wpP = worldAt(vUv);
        vec3 an = abs(cross(dFdx(wpP), dFdy(wpP)));
        vec2 puv = an.x > an.y && an.x > an.z ? wpP.zy : (an.y > an.z ? wpP.xz : wpP.xy);
        float fadeP = 1. - smoothstep(3.5, 9., inkViewZ(vUv));
        if (fadeP > 0.) {
          vec2 hp = texture2D(tPencil, puv * uPencilScale).rg - .5;
          float shadeP = 1. - smoothstep(.04, .5, dot(hdr, vec3(.2126, .7152, .0722)));
          hdr *= 1. + uPencil * fadeP * (hp.x * (.5 + .9 * shadeP) * vec3(.94, 1., 1.12) + hp.y * .5 * (1. - shadeP) * vec3(1.06, 1., .88));
        }
      }
      if (uHaze > .001) {
        // painted depth: the back of the shop and the far street sit in a soft, warm light haze, like a background painter's aerial
        // perspective (the sky dome, beyond 80 m, is left alone; text and covers keep more of their contrast)
        float z = inkViewZ(vUv);
        float k = uHaze * (1. - exp(-max(z - uHazeNear, 0.) / uHazeFar)) * (1. - step(80., z)) * (1. - .5 * crisp);
        hdr = mix(hdr, uHazeColor * (.55 + .45 * dot(hdr, LUMA) / (dot(hdr, LUMA) + .5)), k);
      }
      vec3 c = grade(hdr);
      if (uSharpen > .001) {
        // luminance-only unsharp mask in a display-like (compressed) domain: 4 extra taps, no colour fringes, no halo on HDR highlights
        vec2 px = 1. / uResolution;
        float ln = (dot(texture2D(tDiffuse, vUv + vec2(px.x, 0.)).rgb, LUMA) + dot(texture2D(tDiffuse, vUv - vec2(px.x, 0.)).rgb, LUMA)
                  + dot(texture2D(tDiffuse, vUv + vec2(0., px.y)).rgb, LUMA) + dot(texture2D(tDiffuse, vUv - vec2(0., px.y)).rgb, LUMA)) * .25;
        float lc = dot(hdr, LUMA);
        // with the paint stage on (the 16-tap smoothing or the painting filter), only the crisp pixels (text, covers) are sharpened: the
        // painted areas keep their soft patches (high sharpened the whole decor again once the filter replaced the smoothing)
        c += clamp(lc / (1. + lc) - ln / (1. + ln), -.08, .08) * uSharpen * 2.4 * mix(1., crisp, step(.001, uPaint + uAkf));
      }
      vec3 col = srgbEncode(c);
      col = mix(col, col * col * (3. - 2. * col), uCurve);                // display S-curve: punch without crushing
      col += uBlack * (1. - col);                                         // violet black level (applied before the vignette and grain)
      // light vignette, tinted toward the shadow colour so it reads as sky-blue shade rather than black
      vec2 q = vUv - .5;
      float v = smoothstep(.95, .25, length(q * vec2(uAspect * .8, 1.) * 1.25));
      col *= mix(vec3(1.), mix(vec3(.74, .78, .95), vec3(1.), v), uVignette * 2.);
      // paper tooth (multiplies, so the lights carry it like pigment on paper)
      if (uPaper > .001) col *= 1. + paper(vUv * uResolution) * uPaper;
      // fine grain, luminance-weighted so shadows carry it
      float lum = dot(col, LUMA);
      col += (hash(vUv * uResolution + fract(uTime) * 61. * uGrainAnim) - .5) * uGrain * (1. - lum * .6);
      col *= uFade;
      gl_FragColor = vec4(col, 1.);
    }`
};

// ---------------------------------------------------------------------------------------------
// Temporal anti-aliasing AT REST ("lisse"): the camera of this shop stands still most of the time (it only turns and zooms). While it is
// still (less than ~1/12 px of image motion per frame, so the idle breathing sway keeps it on), every frame is rendered with a sub-pixel
// jitter (Halton 2,3) and blended into a history buffer: static edges, thin rack beams, sleeve rows and text converge to a supersampled
// image. Moving things (characters breathing, VU meters, neon flicker) cannot ghost: the history is clamped to the current 3x3
// neighbourhood before blending, and the swaying paper cutouts (mask .15) keep at most half of it. When the camera moves, the pass is skipped (zero cost) and the grade's FXAA-lite takes over.
// Cost while active: one 9-tap resolve + one copy at full resolution (no extra scene pass).
const TAA_SHADER = {
  uniforms: { tCurrent: { value: null }, tHistory: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 }, ...INK_UNIFORMS() },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tCurrent, tHistory; uniform vec2 uTexel; uniform float uWeight; varying vec2 vUv;
    ${INK_GLSL}
    vec3 comp(vec3 c) { return c / (1. + max(c.r, max(c.g, c.b))); }
    vec3 uncomp(vec3 c) { return c / (1. - min(max(c.r, max(c.g, c.b)), .995)); }
    void main() {
      vec4 cur4 = texture2D(tCurrent, vUv);
      cur4.rgb = applyInk(cur4.rgb, vUv, cur4.a);
      vec3 cur = comp(cur4.rgb);
      if (uWeight > .999) { gl_FragColor = vec4(uncomp(cur), cur4.a > .9 && gInk > .2 ? .88 : cur4.a); return; }
      vec3 mn = cur, mx = cur;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        if (x == 0 && y == 0) continue;
        vec3 s = comp(texture2D(tCurrent, vUv + vec2(float(x), float(y)) * uTexel).rgb);
        mn = min(mn, s); mx = max(mx, s);
      }
      vec3 hist = clamp(comp(texture2D(tHistory, vUv).rgb), mn, mx);
      // swaying paper cutouts (paper.js: mask .15) keep less history: a sway of a pixel or two would otherwise leave a faint trail
      float w = mix(uWeight, max(uWeight, .5), 1. - step(.2, cur4.a));
      // alpha = the crisp mask (markCrisp), passed through; a decor pixel carrying the ink line gets .88 (still "decor" for the
      // grade, but the painting filter neither samples it nor paints over it: a thin line would otherwise vanish in the filter)
      float a = cur4.a > .9 && gInk > .2 ? .88 : cur4.a;
      gl_FragColor = vec4(uncomp(mix(hist, cur, w)), a);
    }`
};
const HALTON = Array.from({ length: 8 }, (_, i) => {
  const h = (n, b) => { let f = 1, r = 0; for (n += 1; n > 0; n = Math.floor(n / b)) { f /= b; r += f * (n % b); } return r; };
  return [h(i, 2) - .5, h(i, 3) - .5];
});

function createTAAPass() {
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geo = new THREE.PlaneGeometry(2, 2);
  const resolve = new THREE.ShaderMaterial({ ...TAA_SHADER, uniforms: THREE.UniformsUtils.clone(TAA_SHADER.uniforms), depthTest: false, depthWrite: false });
  // the copy back into the composer keeps the alpha (the postfx mask: crisp, no-ink, cards). A MeshBasicMaterial would not: three.js
  // forces alpha to 1 on opaque materials, which wiped the mask on every TAA frame (covers and signs were painted over at rest).
  const copy = new THREE.ShaderMaterial({
    uniforms: { map: { value: null } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: /* glsl */`uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = texture2D(map, vUv); }`
  });
  const quad = new THREE.Mesh(geo, resolve);
  const opts = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  let a = new THREE.WebGLRenderTarget(2, 2, opts), b = new THREE.WebGLRenderTarget(2, 2, opts);
  const pass = {
    enabled: true, needsSwap: true, clear: false, renderToScreen: false,
    active: false, weight: 1, uniforms: resolve.uniforms,
    setSize(w, h) { a.setSize(w, h); b.setSize(w, h); resolve.uniforms.uTexel.value.set(1 / w, 1 / h); pass.reset(); },
    reset() { pass.valid = false; },
    valid: false,
    render(renderer, writeBuffer, readBuffer) {
      if (!pass.active) { pass.needsSwap = false; pass.valid = false; return; }
      pass.needsSwap = true;
      const u = resolve.uniforms;
      u.tCurrent.value = readBuffer.texture; u.tHistory.value = a.texture; u.uWeight.value = pass.valid ? pass.weight : 1;
      quad.material = resolve;
      renderer.setRenderTarget(b); renderer.render(quad, quadCam);
      copy.uniforms.map.value = b.texture; quad.material = copy;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); renderer.render(quad, quadCam);
      [a, b] = [b, a];
      pass.valid = true;
    },
    dispose() { a.dispose(); b.dispose(); geo.dispose(); resolve.dispose(); copy.dispose(); }
  };
  return pass;
}

// ---------------------------------------------------------------------------------------------
// the painting filter ("as if inside a hand-painted film background, with perspective"): an anisotropic Kuwahara filter with
// polynomial sector weights (Kyprianidis et al. 2011), oriented by the image's smoothed structure tensor, run at HALF resolution on the
// frame the TAA resolve has already stabilised (so it does not shimmer at rest). Two half-resolution passes: (1) the colour structure
// tensor (8 taps), (2) the 8-sector filter (a 3x3 tensor smoothing + an elliptic kernel of up to (2R+1)^2 taps) that flattens the CG detail
// into brush-like patches whose edges follow the forms. The grade upsamples it edge-aware (4 taps) and paints it only over the decor
// (mask alpha 1): text, covers and signs (markCrisp), the characters (markNoInk) and the paper cards keep their own pixels, and their
// pixels never bleed into the paint (their taps are skipped). It replaces the grade's 16-tap Kuwahara (the tiers using it set paint = 0).
const PAINT_TENSOR = {
  uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
    vec3 C(float x, float y) { vec3 c = texture2D(tSrc, vUv + vec2(x, y) * uTexel).rgb; return c / (1. + max(c.r, max(c.g, c.b))); }
    void main() {
      vec3 a = C(-1., -1.), b = C(0., -1.), c = C(1., -1.), d = C(-1., 0.), f = C(1., 0.), g = C(-1., 1.), h = C(0., 1.), i = C(1., 1.);
      vec3 gx = (c + 2. * f + i - a - 2. * d - g) * .25, gy = (g + 2. * h + i - a - 2. * b - c) * .25;
      gl_FragColor = vec4(dot(gx, gx), dot(gy, gy), dot(gx, gy), 1.);
    }`
};
const PAINT_AKF = {
  defines: { AKF_R: 3 },
  uniforms: { tSrc: { value: null }, tTensor: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 3 }, uHard: { value: 8 }, uSharp: { value: 8 } },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tSrc, tTensor; uniform vec2 uTexel; uniform float uRadius, uHard, uSharp; varying vec2 vUv;
    void main() {
      // smoothed structure tensor -> orientation and anisotropy
      vec3 t = vec3(0.);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        float w = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.);
        t += texture2D(tTensor, vUv + vec2(float(x), float(y)) * uTexel * 1.5).rgb * w;
      }
      t /= 16.;
      float D = sqrt(max((t.x - t.y) * (t.x - t.y) + 4. * t.z * t.z, 0.));
      float l1 = .5 * (t.x + t.y + D), l2 = .5 * (t.x + t.y - D);
      vec2 ev = vec2(l1 - t.x, -t.z);
      ev = length(ev) > 1e-7 ? normalize(ev) : vec2(0., 1.);
      float phi = -atan(ev.y, ev.x);
      float A = l1 + l2 > 1e-7 ? (l1 - l2) / (l1 + l2) : 0.;
      float ra = uRadius * clamp((1. + A), .1, 2.), rb = uRadius * clamp(1. / (1. + A), .1, 2.);
      float cp = cos(phi), sp = sin(phi);
      mat2 SR = mat2(.5 / ra, 0., 0., .5 / rb) * mat2(cp, -sp, sp, cp);
      float mxx = sqrt(ra * ra * cp * cp + rb * rb * sp * sp), mxy = sqrt(ra * ra * sp * sp + rb * rb * cp * cp);
      const float zeta = .67, zc = .58;
      float eta = (zeta + cos(zc)) / (sin(zc) * sin(zc));
      vec4 m[8]; vec3 s[8];
      for (int k = 0; k < 8; k++) { m[k] = vec4(0.); s[k] = vec3(0.); }
      float valid = 0., total = 0.;
      for (int y = -AKF_R; y <= AKF_R; y++) for (int x = -AKF_R; x <= AKF_R; x++) {
        if (abs(float(x)) > mxx + .5 || abs(float(y)) > mxy + .5) continue;
        vec2 v = SR * vec2(float(x), float(y));
        if (dot(v, v) > .25) continue;
        vec4 c4 = texture2D(tSrc, vUv + vec2(float(x), float(y)) * uTexel);
        total += 1.;
        if (c4.a < .9) continue;                 // text, covers, characters, cards: never painted into the decor
        valid += 1.;
        vec3 c = c4.rgb / (1. + max(c4.r, max(c4.g, c4.b)));
        float w[8]; float z, vxx, vyy, sum = 0.;
        vxx = zeta - eta * v.x * v.x; vyy = zeta - eta * v.y * v.y;
        z = max(0., v.y + vxx); w[0] = z * z; z = max(0., -v.x + vyy); w[2] = z * z;
        z = max(0., -v.y + vxx); w[4] = z * z; z = max(0., v.x + vyy); w[6] = z * z;
        vec2 u = .70710678 * vec2(v.x - v.y, v.x + v.y);
        vxx = zeta - eta * u.x * u.x; vyy = zeta - eta * u.y * u.y;
        z = max(0., u.y + vxx); w[1] = z * z; z = max(0., -u.x + vyy); w[3] = z * z;
        z = max(0., -u.y + vxx); w[5] = z * z; z = max(0., u.x + vyy); w[7] = z * z;
        for (int k = 0; k < 8; k++) sum += w[k];
        float g = exp(-3.125 * dot(v, v)) / max(sum, 1e-6);
        for (int k = 0; k < 8; k++) { float wk = w[k] * g; m[k] += vec4(c * wk, wk); s[k] += c * c * wk; }
      }
      vec4 acc = vec4(0.);
      for (int k = 0; k < 8; k++) {
        if (m[k].w < 1e-5) continue;
        vec3 mu = m[k].rgb / m[k].w;
        vec3 sg = abs(s[k] / m[k].w - mu * mu);
        float w = 1. / (1. + pow(uHard * 1000. * (sg.r + sg.g + sg.b), .5 * uSharp));
        acc += vec4(mu * w, w);
      }
      vec4 c0 = texture2D(tSrc, vUv);
      vec3 o = acc.w > 1e-6 ? acc.rgb / acc.w : c0.rgb / (1. + max(c0.r, max(c0.g, c0.b)));
      o = o / (1. - min(max(o.r, max(o.g, o.b)), .985));
      gl_FragColor = vec4(o, total > 0. ? valid / total : 0.);
    }`
};

function createPaintPass({ radius = 3, taps = 3, hard = 8, sharp = 8 } = {}) {
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geo = new THREE.PlaneGeometry(2, 2);
  const tensorMat = new THREE.ShaderMaterial({ ...PAINT_TENSOR, uniforms: THREE.UniformsUtils.clone(PAINT_TENSOR.uniforms), depthTest: false, depthWrite: false });
  const akfMat = new THREE.ShaderMaterial({ ...PAINT_AKF, defines: { AKF_R: Math.max(2, Math.min(5, taps | 0)) }, uniforms: THREE.UniformsUtils.clone(PAINT_AKF.uniforms), depthTest: false, depthWrite: false });
  akfMat.uniforms.uRadius.value = radius; akfMat.uniforms.uHard.value = hard; akfMat.uniforms.uSharp.value = sharp;
  const quad = new THREE.Mesh(geo, tensorMat);
  const opts = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const tensor = new THREE.WebGLRenderTarget(2, 2, opts), out = new THREE.WebGLRenderTarget(2, 2, opts);
  const pass = {
    enabled: true, needsSwap: false, clear: false, renderToScreen: false, active: true,
    texture: out.texture, size: new THREE.Vector2(2, 2), uniforms: akfMat.uniforms,
    setSize(w, h) {
      const hw = Math.max(2, Math.round(w / 2)), hh = Math.max(2, Math.round(h / 2));
      tensor.setSize(hw, hh); out.setSize(hw, hh); pass.size.set(hw, hh);
      tensorMat.uniforms.uTexel.value.set(1 / hw, 1 / hh); akfMat.uniforms.uTexel.value.set(1 / hw, 1 / hh);
    },
    render(renderer, writeBuffer, readBuffer) {
      if (!pass.active) return;
      tensorMat.uniforms.tSrc.value = readBuffer.texture;
      quad.material = tensorMat; renderer.setRenderTarget(tensor); renderer.render(quad, quadCam);
      akfMat.uniforms.tSrc.value = readBuffer.texture; akfMat.uniforms.tTensor.value = tensor.texture;
      quad.material = akfMat; renderer.setRenderTarget(out); renderer.render(quad, quadCam);
    },
    dispose() { tensor.dispose(); out.dispose(); geo.dispose(); tensorMat.dispose(); akfMat.dispose(); }
  };
  return pass;
}

// ---------------------------------------------------------------------------------------------
// The crisp mask: materials whose detail must stay sharp (project covers, app cases, signs, hand-lettered cards and tabs, posters) write
// alpha = 0.5 into the scene target; the paint stage skips them. Opaque materials draw without blending, so the alpha lands as written; the
// passes in between (TAA, bloom) pass it through. Transparent materials are left alone (their alpha is their coverage).
export function markCrisp(material) {
  if (!material || material.userData.crisp || material.transparent) return material;
  material.userData.crisp = true;
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(/}\s*$/, "\tgl_FragColor.a = 0.5;\n}");
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey() : "") + "|crisp";
  material.needsUpdate = true;
  return material;
}

// The no-ink mask: meshes flagged `userData.noInk` (the characters, which draw their own outline in #3a2628) write
// alpha = 0.25 into the scene target: the paint stage neither smooths nor outlines them (postfx grade: noInk). Like markCrisp, opaque
// materials only (a transparent one's alpha is its coverage).
export function markNoInk(material) {
  if (!material || material.userData.noInkMarked || material.transparent) return material;
  material.userData.noInkMarked = true;
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(/}\s*$/, "\tgl_FragColor.a = 0.25;\n}");
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey() : "") + "|noink";
  material.needsUpdate = true;
  return material;
}

// the colour-pencil strokes (grade uPencil), drawn once on a canvas: R = cool darker hatching (mostly one direction, like a
// hand shading), G = a few lighter warm strokes; 0.5 = no stroke. Tiles; mipmapped, so far surfaces average out smoothly.
let pencilTex = null;
function pencilTexture(renderer) {
  if (pencilTex) return pencilTex;
  const N = 512, c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d");
  g.fillStyle = "rgb(128,128,0)"; g.fillRect(0, 0, N, N);
  let seed = 1301;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  g.lineCap = "round";
  const stroke = (color, angle, spread, len0, len1, w0, w1, alpha) => {
    const x = rnd() * N, y = rnd() * N, a = angle + (rnd() - .5) * spread, len = len0 + rnd() * (len1 - len0), bow = (rnd() - .5) * len * .15;
    const dx = Math.cos(a) * len / 2, dy = Math.sin(a) * len / 2;
    g.strokeStyle = color; g.globalAlpha = alpha * (.6 + .4 * rnd()); g.lineWidth = w0 + rnd() * (w1 - w0);
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      g.beginPath(); g.moveTo(x - dx + ox, y - dy + oy); g.quadraticCurveTo(x + ox - dy * bow / len, y + oy + dx * bow / len, x + dx + ox, y + dy + oy); g.stroke();
    }
  };
  for (let i = 0; i < 950; i++) stroke("rgb(30,128,0)", -.62, .45, 14, 44, 1, 2.4, .42);
  for (let i = 0; i < 260; i++) stroke("rgb(45,128,0)", .75, .4, 10, 30, 1, 2, .3);       // a little cross-hatching
  for (let i = 0; i < 420; i++) stroke("rgb(128,215,0)", -.25, .6, 12, 36, 1.4, 2.8, .45);
  pencilTex = new THREE.CanvasTexture(c);
  pencilTex.wrapS = pencilTex.wrapT = THREE.RepeatWrapping;
  pencilTex.colorSpace = THREE.NoColorSpace;
  pencilTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy?.() || 1);
  return pencilTex;
}

/**
 * compile a post chain's shader programs ahead of its first frame (a tier switch with no held frame). Every material the passes
 * own is compiled as a full-screen quad, into a render target (as the passes draw, except the last one, which draws to the screen: three.js
 * keys programs by output colour space), and the scene pre-passes' override materials (GTAO normals, depth-of-field depth) are compiled
 * on the scene's own meshes (three.js builds one program per kind of mesh: instanced, skinned...). With KHR_parallel_shader_compile the
 * driver compiles off the main thread and the promise resolves once every program is ready.
 */
export async function precompilePostFX(renderer, scene, camera, postfx) {
  const passes = postfx.composer.passes.filter((p) => p.enabled !== false);
  const quads = new Set(), overrides = new Set(), screen = new Set();
  const collect = (obj, into) => {
    for (const v of Object.values(obj || {})) {
      for (const m of Array.isArray(v) ? v : [v]) if (m?.isMaterial) (m.isMeshNormalMaterial || m.isMeshDepthMaterial ? overrides : into).add(m);
    }
  };
  for (const p of passes) collect(p, quads);
  collect(postfx.composer.copyPass, quads);
  collect(passes[passes.length - 1], screen);
  const geo = new THREE.PlaneGeometry(2, 2);
  const sceneOf = (mats) => { const s = new THREE.Scene(); for (const m of mats) { const q = new THREE.Mesh(geo, m); q.frustumCulled = false; s.add(q); } return s; };
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const prev = renderer.getRenderTarget(), waits = [];
  try {
    renderer.setRenderTarget(rt);
    waits.push(renderer.compileAsync(sceneOf(quads), camera));
    for (const m of overrides) {
      const swapped = [];
      scene.traverse((o) => { if (o.isMesh && o.material) { swapped.push([o, o.material]); o.material = m; } });
      try { waits.push(renderer.compileAsync(scene, camera)); } finally { for (const [o, mat] of swapped) o.material = mat; }
    }
    renderer.setRenderTarget(null);
    waits.push(renderer.compileAsync(sceneOf(screen), camera));
  } finally { renderer.setRenderTarget(prev); }
  try { await Promise.all(waits); } finally { rt.dispose(); geo.dispose(); }
}

export function createPostFX({ renderer, scene, camera, quality, width, height, pixelRatio, aoHide = [], reducedMotion = false }) {
  const paint = quality.paint || null;            // the paint stage of this tier (quality.js); null = grade + paper only
  const target = new THREE.WebGLRenderTarget(width * pixelRatio, height * pixelRatio, {
    type: THREE.HalfFloatType, samples: quality.msaa || 0
  });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
  // The ink lines read the scene depth: a depth texture on each of the composer's targets (the RenderPass reports which one it drew
  // into this frame). Each target gets its OWN (a clone of the target would share the depth texture's source: one GPU texture for both),
  // freed and resized with its target: neither a target's setSize nor its dispose does it, so after a resize (a phone turned, a window
  // resized) the colour buffers had the new size and the depth the old one: an incomplete framebuffer (until phase 17).
  if (paint?.edge) for (const rt of [composer.renderTarget1, composer.renderTarget2]) rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height);
  let depthSize = `${composer.renderTarget1.width}x${composer.renderTarget1.height}`;
  const freshDepth = () => {
    const key = `${composer.renderTarget1.width}x${composer.renderTarget1.height}`;
    if (!paint?.edge || key === depthSize) return;
    depthSize = key;
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) { const d = rt.depthTexture; d.dispose(); d.image.width = rt.width; d.image.height = rt.height; }
  };
  const state = { ao: null, bloom: null, bokeh: null, dof: 0 };

  const renderPass = new RenderPass(scene, camera);
  let sceneDepth = null;
  if (paint?.edge) {
    const draw = renderPass.render.bind(renderPass);
    renderPass.render = (r, writeBuffer, readBuffer, ...rest) => { sceneDepth = readBuffer.depthTexture; return draw(r, writeBuffer, readBuffer, ...rest); };
  }
  composer.addPass(renderPass);
  let taa = null;
  if (quality.taa) { taa = createTAAPass(); composer.addPass(taa); state.taa = taa; }

  if (quality.ao && EXTRA) {
    const { GTAOPass } = EXTRA;
    try {
      const ao = new GTAOPass(scene, camera, width, height);
      // Half-resolution AO (normal/depth pre-pass, GTAO and denoise all at aoScale): the pre-pass re-draws the whole scene, and its fill cost
      // is what makes the high tier heavy on weaker GPUs. The Poisson denoise + bilinear upsample hide the difference on soft contact AO.
      const aoScale = quality.aoScale ?? 1;
      if (aoScale < 1) {
        const setSize = ao.setSize.bind(ao);
        ao.setSize = (w, h) => setSize(Math.max(2, Math.round(w * aoScale)), Math.max(2, Math.round(h * aoScale)));
        ao.setSize(width * pixelRatio, height * pixelRatio);
      }
      ao.output = GTAOPass.OUTPUT.Default;
      ao.blendIntensity = .6;
      ao.updateGtaoMaterial({ radius: .55, distanceExponent: 1.5, thickness: 1.2, scale: 1.05, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 12 });
      // GTAO renders every visible mesh (transparent ones too) as solid geometry into its normal/depth pre-pass: hide the additive
      // light-shaft ribbons from it, otherwise their big slanted quads darken half the frame (a hard diagonal edge).
      const aoRender = ao.render.bind(ao);
      ao.render = (...args) => {
        const was = aoHide.map((o) => o.visible);
        aoHide.forEach((o) => { o.visible = false; });
        try { aoRender(...args); } finally { aoHide.forEach((o, i) => { o.visible = was[i]; }); }
      };
      composer.addPass(ao);
      state.ao = ao;
    } catch (error) { console.warn("GTAO unavailable, continuing without it.", error); }
  }
  if (quality.bloom) {
    // soft, wide bloom: neon tubes, bright windows, sun glints on glossy plastic - not a haze over the whole frame
    const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), quality.bloomStrength ?? .26, quality.bloomRadius ?? .6, quality.bloomThreshold ?? 1.1);
    const bloomScale = quality.bloomScale ?? 1;
    if (bloomScale !== 1) {
      // the whole mip chain runs at bloomScale (the final additive blend still covers the full frame)
      const setSize = bloom.setSize.bind(bloom);
      bloom.setSize = (w, h) => setSize(Math.max(4, Math.round(w * bloomScale)), Math.max(4, Math.round(h * bloomScale)));
    }
    // the additive blend back onto the frame keeps the frame's alpha (the crisp mask)
    bloom.blendMaterial.blending = THREE.CustomBlending;
    bloom.blendMaterial.blendSrc = THREE.OneFactor; bloom.blendMaterial.blendDst = THREE.OneFactor;
    bloom.blendMaterial.blendSrcAlpha = THREE.ZeroFactor; bloom.blendMaterial.blendDstAlpha = THREE.OneFactor;
    composer.addPass(bloom);
    state.bloom = bloom;
  }
  if (quality.dof && EXTRA) {
    try {
      const bokeh = new EXTRA.BokehPass(scene, camera, { focus: 1.4, aperture: 0, maxblur: .012 });
      bokeh.enabled = false;
      composer.addPass(bokeh);
      state.bokeh = bokeh;
    } catch (error) { console.warn("DOF unavailable.", error); }
  }
  let paintPass = null;
  if (paint?.akf) { paintPass = createPaintPass(paint.akf); composer.addPass(paintPass); state.paintPass = paintPass; }
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  if (paintPass) { grade.uniforms.tAkf.value = paintPass.texture; grade.uniforms.uAkfEdge.value = paint.akf.edge ?? 30; }
  grade.uniforms.uResolution.value.set(width * pixelRatio, height * pixelRatio);
  grade.uniforms.uInkRes.value.set(width * pixelRatio, height * pixelRatio);
  grade.uniforms.uAspect.value = width / height;
  grade.uniforms.uSharpen.value = quality.sharpen || 0;
  grade.uniforms.uFxaa.value = quality.fxaa ? 1 : 0;
  grade.uniforms.uGrainAnim.value = reducedMotion ? 0 : 1; // reduced motion: frozen grain, no flicker
  // painted look: the tier's grade dials (quality.look) and paint stage (quality.paint)
  if (quality.look) for (const [k, v] of Object.entries(quality.look)) {
    const u = grade.uniforms[k];
    if (!u) continue;
    if (u.value?.isColor) u.value.setRGB(...v); else u.value = v;
  }
  const paintBase = paint?.akf ? 0 : paint?.paint || 0;     // the painting filter replaces the 16-tap smoothing
  if (paintPass) paintPass.amount = paint.akf.amount || 0;   // (the governor and the tuning scripts read / change it at runtime)
  if (paint) {
    const u = grade.uniforms;
    u.uPaint.value = paintBase; u.uPaintRadius.value = (paint.radius || 1) * Math.max(1, pixelRatio / 1.5);
    u.uEdge.value = paint.edge || 0; u.uEdgeWidth.value = Math.max(1, pixelRatio * (paint.edgeWidth || .75));
    u.uEdgeFar.value = paint.edgeFar || 9;
    u.uEdgeThick.value = paint.edgeThick || 2; u.uInkCrease.value = paint.edgeCrease ?? .5; u.uInkSoft.value = paint.edgeSoft ?? 0;
    u.uWobble.value = (paint.wobble || 0) * Math.max(1, pixelRatio);
    if (paint.haze) { u.uHazeNear.value = paint.haze.near; u.uHazeFar.value = paint.haze.far; u.uHazeColor.value.setRGB(...paint.haze.color); }
  }
  grade.uniforms.uPaper.value = quality.paper || 0;
  if (paint?.pencil) { grade.uniforms.tPencil.value = pencilTexture(renderer); grade.uniforms.uPencil.value = paint.pencil; }
  grade.uniforms.uPaperScale.value = 1 / Math.max(1, pixelRatio);

  const taaQ = new THREE.Quaternion(), taaPrevQ = new THREE.Quaternion(), taaSize = new THREE.Vector2();
  const taaP = new THREE.Vector3(), taaPrevP = new THREE.Vector3();
  let taaPrevFov = camera.fov, taaStill = 0, taaFrames = 0;

  return {
    composer, grade, state, missingExtras: needsExtra(quality) && !EXTRA,
    render(dt, elapsed) {
      grade.uniforms.uTime.value = elapsed;
      if (paint) {
        grade.uniforms.tDepth.value = sceneDepth;
        grade.uniforms.uNear.value = camera.near; grade.uniforms.uFar.value = camera.far;
        grade.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse); grade.uniforms.uCamWorld.value.copy(camera.matrixWorld);
        // the depth-of-field pass (high, held record) rewrites the alpha: no smoothing while it runs, so the record in hand stays crisp
        grade.uniforms.uPaint.value = state.dof > .02 ? 0 : paintBase;
        if (paintPass) {
          paintPass.active = paintPass.enabled && state.dof <= .02 && paintPass.amount > 0;
          grade.uniforms.uAkf.value = paintPass.active ? paintPass.amount : 0;
          grade.uniforms.uAkfRes.value.copy(paintPass.size);
        }
        if (paint.edge && !sceneDepth) grade.uniforms.uEdge.value = 0; else if (paint.edge) grade.uniforms.uEdge.value = paint.edge;
        grade.uniforms.uHaze.value = sceneDepth && paint.haze ? paint.haze.amount : 0;
        if (!sceneDepth) grade.uniforms.uWobble.value = 0; else grade.uniforms.uWobble.value = (paint.wobble || 0) * Math.max(1, composer._pixelRatio || 1);
      }
      if (state.bokeh) {
        const amount = state.dof;
        state.bokeh.enabled = amount > .02;
        state.bokeh.uniforms.aperture.value = .0017 * amount;
      }
      if (!taa) { composer.render(dt); return; }
      // image motion since the last frame, in pixels: rotation, zoom and (walking mode) travel, as the parallax of a surface ~1.5 m away
      camera.updateMatrixWorld();
      camera.getWorldQuaternion(taaQ);
      camera.getWorldPosition(taaP);
      const size = renderer.getDrawingBufferSize(taaSize);
      const angle = 2 * Math.acos(Math.min(1, Math.abs(taaQ.dot(taaPrevQ))));
      const pxPerRad = size.y / THREE.MathUtils.degToRad(camera.fov);
      const motion = angle * pxPerRad + Math.abs(camera.fov - taaPrevFov) * 40 + (taaP.distanceTo(taaPrevP) / 1.5) * pxPerRad;
      taaPrevQ.copy(taaQ); taaPrevFov = camera.fov; taaPrevP.copy(taaP);
      taaStill = motion < .08 ? taaStill + 1 : 0;
      taa.active = taaStill >= 2;
      // the ink rides in the TAA resolve while it runs (temporally anti-aliased lines), in the grade otherwise
      const inkInTaa = taa.active && grade.uniforms.uEdge.value > 0;
      for (const k of INK_KEYS) taa.uniforms[k].value = grade.uniforms[k].value;
      if (!inkInTaa) taa.uniforms.uEdge.value = 0;
      grade.uniforms.uInkDone.value = inkInTaa ? 1 : 0;
      if (taa.active) {
        taaFrames = taa.valid ? taaFrames + 1 : 0;
        taa.weight = Math.max(1 / (taaFrames + 1), .1);
        const [jx, jy] = HALTON[taaFrames % HALTON.length];
        camera.setViewOffset(size.x, size.y, jx, jy, size.x, size.y);
      } else taaFrames = 0;
      // FXAA only while moving (the converged history is already anti-aliased); a touch of sharpening offsets the supersampling softness
      grade.uniforms.uFxaa.value = quality.fxaa && !(taa.active && taa.valid) ? 1 : 0;
      grade.uniforms.uSharpen.value = (quality.sharpen || 0) + (taa.active && taa.valid ? .07 : 0);
      try { composer.render(dt); } finally { if (taa.active) camera.clearViewOffset(); }
    },
    setFocus(distance) { if (state.bokeh) state.bokeh.uniforms.focus.value = distance; },
    setDof(amount) { state.dof = amount; },
    setFade(v) { grade.uniforms.uFade.value = v; },
    resize(w, h, ratio) {
      composer.setPixelRatio(ratio);
      composer.setSize(w, h);
      freshDepth();
      grade.uniforms.uResolution.value.set(w * ratio, h * ratio);
      grade.uniforms.uInkRes.value.set(w * ratio, h * ratio);
      if (paint) { grade.uniforms.uPaintRadius.value = (paint.radius || 1) * Math.max(1, ratio / 1.5); grade.uniforms.uEdgeWidth.value = Math.max(1, ratio * (paint.edgeWidth || .75)); }
      grade.uniforms.uPaperScale.value = 1 / Math.max(1, ratio);
      grade.uniforms.uAspect.value = w / h;
    },
    // look dials (exposure, contrast, saturation, vibrance, curve, grain, vignette, sharpen); `ca` is accepted and ignored (no chromatic aberration in v2)
    setStrength({ grain, vignette, exposure, contrast, saturation, vibrance, curve, sharpen, pivot } = {}) {
      const u = grade.uniforms;
      if (grain !== undefined) u.uGrain.value = grain;
      if (vignette !== undefined) u.uVignette.value = vignette;
      if (exposure !== undefined) u.uExposure.value = exposure;
      if (contrast !== undefined) u.uContrast.value = contrast;
      if (saturation !== undefined) u.uSat.value = saturation;
      if (vibrance !== undefined) u.uVibrance.value = vibrance;
      if (curve !== undefined) u.uCurve.value = curve;
      if (pivot !== undefined) u.uPivot.value = pivot;
      if (sharpen !== undefined) u.uSharpen.value = sharpen;
    },
    dispose() { for (const pass of composer.passes || []) { try { pass.dispose?.(); } catch { /* ignore */ } } composer.dispose?.(); target.dispose(); composer.renderTarget1.depthTexture?.dispose(); composer.renderTarget2.depthTexture?.dispose(); }
  };
}
