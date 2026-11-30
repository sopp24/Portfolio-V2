// Post-processing chain, art direction v2 ("punchy filmic day"):
//   scene (linear HDR) -> GTAO (high) -> bloom -> depth of field (held record, high) -> GRADE (+ SMAA on medium)
// The GRADE pass replaces the old OutputPass + grade pair: ONE full-screen pass does exposure, contrast around mid-grey,
// coloured-shadow / warm-highlight split tone, saturation + vibrance, a colour-preserving tone map (Khronos "PBR Neutral"
// shoulder, so the palette hexes keep their hue), sRGB encoding, a gentle display S-curve, a light tinted vignette,
// fine grain, a luminance unsharp mask (tiers with `sharpen`), an edge-adaptive FXAA-lite (low tier, `fxaa`) and the fade.
// No chromatic aberration. The shadow tint is chroma-aware: it cools warm neutrals (cream walls and tiles go lavender) while
// leaving saturated paints (coral, teal, violet) on their own hue, so a shaded coral wall stays coral instead of drifting crimson.
import * as THREE from "three";
import { EffectComposer, RenderPass, UnrealBloomPass, GTAOPass, BokehPass, ShaderPass, SMAAPass } from "three-addons";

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
    uResolution: { value: new THREE.Vector2(1, 1) }
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uExposure, uContrast, uPivot, uSat, uVibrance, uCurve, uGrain, uGrainAnim, uVignette, uSharpen, uFxaa, uAspect, uFade;
    uniform vec3 uShadowTint, uHighlightTint, uBlack;
    uniform vec2 uResolution;
    varying vec2 vUv;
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
      vec3 hdr = texture2D(tDiffuse, vUv).rgb;
      if (uFxaa > .5) hdr = fxaaLite(vUv, hdr);
      vec3 c = grade(hdr);
      if (uSharpen > .001) {
        // luminance-only unsharp mask in a display-like (compressed) domain: 4 extra taps, no colour fringes, no halo on HDR highlights
        vec2 px = 1. / uResolution;
        float ln = (dot(texture2D(tDiffuse, vUv + vec2(px.x, 0.)).rgb, LUMA) + dot(texture2D(tDiffuse, vUv - vec2(px.x, 0.)).rgb, LUMA)
                  + dot(texture2D(tDiffuse, vUv + vec2(0., px.y)).rgb, LUMA) + dot(texture2D(tDiffuse, vUv - vec2(0., px.y)).rgb, LUMA)) * .25;
        float lc = dot(hdr, LUMA);
        c += clamp(lc / (1. + lc) - ln / (1. + ln), -.08, .08) * uSharpen * 2.4;
      }
      vec3 col = srgbEncode(c);
      col = mix(col, col * col * (3. - 2. * col), uCurve);                // display S-curve: punch without crushing
      col += uBlack * (1. - col);                                         // violet black level (applied before the vignette and grain)
      // light vignette, tinted toward the shadow colour so it reads as sky-blue shade rather than black
      vec2 q = vUv - .5;
      float v = smoothstep(.95, .25, length(q * vec2(uAspect * .8, 1.) * 1.25));
      col *= mix(vec3(1.), mix(vec3(.74, .78, .95), vec3(1.), v), uVignette * 2.);
      // fine grain, luminance-weighted so shadows carry it
      float lum = dot(col, LUMA);
      col += (hash(vUv * uResolution + fract(uTime) * 61. * uGrainAnim) - .5) * uGrain * (1. - lum * .6);
      col *= uFade;
      gl_FragColor = vec4(col, 1.);
    }`
};

export function createPostFX({ renderer, scene, camera, quality, width, height, pixelRatio, aoHide = [], reducedMotion = false }) {
  const target = new THREE.WebGLRenderTarget(width * pixelRatio, height * pixelRatio, {
    type: THREE.HalfFloatType, samples: quality.msaa || 0
  });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
  const state = { ao: null, bloom: null, bokeh: null, smaa: null, dof: 0 };

  composer.addPass(new RenderPass(scene, camera));

  if (quality.ao) {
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
    composer.addPass(bloom);
    state.bloom = bloom;
  }
  if (quality.dof) {
    try {
      const bokeh = new BokehPass(scene, camera, { focus: 1.4, aperture: 0, maxblur: .012 });
      bokeh.enabled = false;
      composer.addPass(bokeh);
      state.bokeh = bokeh;
    } catch (error) { console.warn("DOF unavailable.", error); }
  }
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  grade.uniforms.uResolution.value.set(width * pixelRatio, height * pixelRatio);
  grade.uniforms.uAspect.value = width / height;
  grade.uniforms.uSharpen.value = quality.sharpen || 0;
  grade.uniforms.uFxaa.value = quality.fxaa ? 1 : 0;
  grade.uniforms.uGrainAnim.value = reducedMotion ? 0 : 1; // reduced motion: frozen grain, no flicker
  if (quality.smaa) {
    // SMAA works on perceptual (already graded) values, so it runs after the grade; high uses 4x MSAA instead, low skips AA.
    try {
      const smaa = new SMAAPass();
      composer.addPass(smaa);
      state.smaa = smaa;
    } catch (error) { console.warn("SMAA unavailable.", error); }
  }

  return {
    composer, grade, state,
    render(dt, elapsed) {
      grade.uniforms.uTime.value = elapsed;
      if (state.bokeh) {
        const amount = state.dof;
        state.bokeh.enabled = amount > .02;
        state.bokeh.uniforms.aperture.value = .0017 * amount;
      }
      composer.render(dt);
    },
    setFocus(distance) { if (state.bokeh) state.bokeh.uniforms.focus.value = distance; },
    setDof(amount) { state.dof = amount; },
    setFade(v) { grade.uniforms.uFade.value = v; },
    resize(w, h, ratio) {
      composer.setPixelRatio(ratio);
      composer.setSize(w, h);
      grade.uniforms.uResolution.value.set(w * ratio, h * ratio);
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
    dispose() { for (const pass of composer.passes || []) { try { pass.dispose?.(); } catch { /* ignore */ } } composer.dispose?.(); target.dispose(); }
  };
}
