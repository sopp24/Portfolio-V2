// The painted summer sky, drawn per pixel on the sky dome (ART_DIRECTION.md section 11.5). The bake's painted panorama
// (tex/sky.jpg, 2048 px over 360 degrees) reads soft and blocky from the street, where one texel covers four screen pixels; this shader
// draws the same sky at any resolution: the same gradient (clear blue, deeper at the zenith, a narrow warm cream band toward the sun), the
// same soft glow and thin strata, and the same big cumulus, built the same way as scripts/blender/paint.py painted_sky: a union of
// spheres ("billows": a few big domes, smaller billows sprouting on their upper half, smaller ones on those, flat bases), cel-shaded in
// three soft tones (cream-white lit tops, pale lavender-grey half tones and undersides, a warm rim where the sun is behind them), with a
// little brush wobble on the edges and the tone boundaries. All original, drawn here.
//
// Cost: the clouds are generated once in JS (deterministic) and stored in a small float texture (64 billows x ~18 clouds); a sky pixel tests
// the clouds' boxes and only walks the billows of the one or two clouds it falls in. No extra draw (it replaces the dome's material), and
// the dome is drawn after the opaque scene (room.js), so only the sky's visible pixels are shaded. The low tier keeps the texture
// (quality.proceduralSky). The clouds drift very slowly (still with reduced motion).
//
//   const sky = createSkyMaterial({ sunDir, reducedMotion });   // sunDir: the direction the sunlight TRAVELS (lighting.js DAY_SUN)
//   mesh.material = sky; ...; sky.userData.update(elapsedSeconds); sky.color.setScalar(boost);
import * as THREE from "three";

const MAX_CLOUDS = 24, MAX_BILLOWS = 64;

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const wrap180 = (a) => ((a + 540) % 360) - 180;

/** The cumulus: [{ az, el (base, degrees), hgt, billows: [[x, y, r], ...] (degrees of arc, relative to the base centre) }], far first. */
export function planClouds({ sunAz = 0, seed = 9 } = {}) {
  const rand = mulberry(seed * 7919 + 13);
  const placed = [];
  // a few towering cumulus low over the roofs, smaller puffs higher up, a few small high ones for whoever looks up from the street
  for (let i = 0; i < 18; i++) {
    const tall = i < 5, high = i >= 13;
    let c = null;
    for (let tries = 0; tries < 80; tries++) {
      const az = rand() * 360;
      const el = tall ? 4 + rand() * 9 : high ? 30 + rand() * 18 : 9 + rand() * 22;
      const wid = tall ? 32 + rand() * 24 : high ? 9 + rand() * 8 : 12 + rand() * 15;     // bigger cumulus
      const ok = placed.every((p) => Math.abs(wrap180(az - p.az)) > (wid + p.wid) * .55 || Math.abs(el - p.el) > 14);
      const nearSun = Math.abs(wrap180(az - sunAz)) < 12 && el < 30;
      c = { az, el, wid };
      if (ok && !nearSun) break;
    }
    placed.push(c);
  }
  placed.sort((a, b) => b.el - a.el);           // high (far) clouds first: the low ones overlap them
  return placed.map(({ az, el, wid }) => {
    const tall = wid > 30;
    const hgt = wid * (tall ? .5 + rand() * .22 : .3 + rand() * .15);
    // cauliflower: a few big domes, medium billows on their upper half, small ones on those (paint.py painted_sky)
    let level = [];
    const nb = 3 + Math.floor(wid / 12);
    for (let k = 0; k < nb; k++) {
      const u = (k + .2 + rand() * .6) / nb * 2 - 1;
      const env = Math.cos(u * Math.PI / 2) ** .8;
      const r = hgt * (.32 + .38 * env) * (.85 + .3 * rand());
      level.push([u * wid * .5, r * (.25 + .45 * env), r]);
    }
    const billows = [...level];
    for (const [count, size] of [[2.2, .5], [1.6, .45]]) {
      const next = [];
      for (const [bx, by, r] of level) {
        for (let n = Math.floor(count + rand() * 2); n > 0; n--) {
          const th = (25 + rand() * 130) * Math.PI / 180;
          next.push([bx + Math.cos(th) * r * .82, by + Math.sin(th) * r * .82, r * size * (.7 + .5 * rand())]);
        }
      }
      billows.push(...next);
      level = next;
    }
    // keep the biggest billows when a cloud has more than the texture row holds (the smallest add the least)
    billows.sort((a, b) => b[2] - a[2]);
    return { az, el, hgt, phase: rand() * 6.283, billows: billows.slice(0, MAX_BILLOWS) };
  });
}

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.);
  vDir = wp.xyz - cameraPosition;            // the view direction: the sky is at infinity (no parallax when walking)
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */`
#define MAXC ${MAX_CLOUDS}
uniform sampler2D tBillows;                  // x, y, r (degrees of arc, from the cloud's base centre), one row per cloud
uniform vec4 uCloudA[MAXC];                  // azimuth, base elevation, height (degrees), phase
uniform vec4 uCloudB[MAXC];                  // billow count, box xMin, xMax, yMax
uniform int uCount;
uniform vec4 uStrata[9];                     // azimuth, elevation, half width, thickness (degrees)
uniform float uStrataA[9];
uniform vec3 uSun;                           // toward the sun
uniform float uSunAz;                        // radians (0 = +z, growing toward -x)
uniform float uDrift;                        // degrees
uniform float uTop;                          // highest cloud top (degrees)
uniform vec3 color;                          // light multiplier (world.js: the street reads brighter from inside)
varying vec3 vDir;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }

void main() {
  vec3 d = normalize(vDir);
  float el = degrees(asin(clamp(d.y, -1., 1.)));
  float az = degrees(atan(-d.x, d.z));
  float daz = radians(az) - uSunAz;
  float nearSun = cos(daz) * .5 + .5;
  float e = clamp(el / 90., 0., 1.);
  // ---- gradient (display space, like the painter): cream toward the sun at the horizon, pale blue-white away from it, deep blue overhead
  vec3 hor = mix(vec3(.886, .922, .941), vec3(.984, .925, .796), pow(nearSun, 1.5));
  vec3 mid = mix(vec3(.561, .741, .914), vec3(.812, .878, .918), pow(nearSun, 3.));
  vec3 sky = mix(hor, mid, smoothstep(0., .14, e));
  sky = mix(sky, vec3(.235, .482, .816), smoothstep(.08, .7, e));
  float ang = acos(clamp(dot(d, uSun), -1., 1.));
  float glow = exp(-pow(ang / .2, 2.)) * .5 + exp(-pow(ang / .55, 2.)) * .18;
  sky = mix(sky, vec3(1., .953, .839), clamp(glow, 0., 1.));
  // thin warm strata near the horizon
  vec3 tone = mix(vec3(1., .945, .863), vec3(.933, .945, .965), 1. - nearSun);
  if (el < 16.) for (int i = 0; i < 9; i++) {
    vec4 s = uStrata[i];
    float dx = mod(az - s.x + 540., 360.) - 180.;
    float m = exp(-dx * dx / (s.z * s.z) * 2.5) * exp(-pow((el - s.y) / s.w, 2.));
    sky = mix(sky, tone, clamp(m * 1.6, 0., 1.) * uStrataA[i]);
  }
  // a faint gouache wash (long horizontal dabs)
  sky *= 1. + (vnoise(vec2(az * .45, el * 1.6)) - .5) * .035;
  vec3 col = sky;
  // ---- cumulus
  if (el > -1.5 && el < uTop) {
    float ce = cos(radians(el));
    // brush wobble of the edges: the sample point drifts a little (degrees)
    vec2 pw = vec2(az, el) + (vec2(vnoise(vec2(az, el) * 1.7), vnoise(vec2(el, az) * 1.7 + 7.3)) - .5) * .32;
    float aa = degrees(length(fwidth(d))) * .75 + .02;     // one screen pixel, in degrees: crisp at any resolution
    for (int i = 0; i < MAXC; i++) {
      if (i >= uCount) break;
      vec4 A = uCloudA[i], B = uCloudB[i];
      vec2 p = vec2((mod(pw.x - A.x - uDrift + 540., 360.) - 180.) * ce, pw.y - A.y);
      if (p.x < B.y || p.x > B.z || p.y < -1. || p.y > B.w) continue;
      int n = int(B.x);
      float kk = max(.25, .035 * A.z);                     // soft merge between billows (paint.py blurs the height field)
      float hm = -1., S = 0., sd = -1e3;
      vec3 N = vec3(0.);
      for (int k = 0; k < ${MAX_BILLOWS}; k++) {
        if (k >= n) break;
        vec3 s = texelFetch(tBillows, ivec2(k, i), 0).xyz;
        vec2 q = p - s.xy;
        float d2 = dot(q, q), r2 = s.z * s.z;
        sd = max(sd, (r2 - d2) / (2. * s.z));              // ~ signed distance to the billow's rim (positive inside)
        if (d2 >= r2) continue;
        float h = sqrt(r2 - d2);
        vec3 nn = vec3(q, h * 1.1) / s.z;
        if (h > hm) { float w = hm < 0. ? 0. : exp((hm - h) / kk); S = S * w + 1.; N = N * w + nn; hm = h; }
        else if (h > hm - 5. * kk) { float w = exp((h - hm) / kk); S += w; N += nn * w; }   // (far below the top billow: no weight)
      }
      float base = .22 * sin(p.x * .35 + A.w);           // a flat, slightly wavy base
      float cov = smoothstep(-aa, aa, sd) * smoothstep(base - aa, base + aa + .12, p.y);
      if (cov <= 0.) continue;
      vec3 nrm = S > 0. ? normalize(N) : vec3(0., 0., 1.);
      // the sun in the cloud's frame (x right = growing azimuth, y up, z toward the viewer)
      float dA = uSunAz - radians(A.x + uDrift);
      float sunEl = asin(uSun.y);
      vec3 L = normalize(vec3(-sin(dA) * cos(sunEl), sin(sunEl) + .35, -cos(dA) * cos(sunEl)));
      float depthIn = clamp(p.y / max(A.z, 1.), 0., 1.);
      float lit = dot(nrm, L) + .3 - .65 * (1. - smoothstep(.05, .5, depthIn));
      lit += (vnoise(p * 1.1 + A.w) - .5) * .12;            // broken, painted tone boundaries
      float backlit = smoothstep(-.2, -.8, L.z);
      float rim = pow(1. - nrm.z, 1.5) * clamp(dot(nrm.xy, L.xy) * 2., 0., 1.) * backlit;
      vec3 cSh = mix(vec3(.722, .733, .851), vec3(.925, .918, .949), .45 * backlit);
      vec3 c = mix(cSh, vec3(.925, .918, .949), smoothstep(-.4, -.26, lit));
      c = mix(c, vec3(1., .98, .941), smoothstep(.04, .18, lit));
      c = mix(c, vec3(1.), clamp(rim * 2.4, 0., 1.));
      c = mix(c, sky, .28 * (1. - smoothstep(3., 18., A.y)));   // far, low clouds melt into the horizon
      col = mix(col, c, cov);
    }
  }
  col = mix(col, vec3(.604, .561, .525), smoothstep(-.5, -2., el));   // below the horizon (hidden by the street)
  // ---- the distant town, painted on the horizon in two hazy layers (roofs, a few chimneys, rounded tree masses), like the far
  // plane of a background painting: seen only down the street, where the facades open onto the sky. It runs down below the horizon,
  // so the street's far end meets painted roofs, not the dome's ground colour.
  if (el < 7.) {
    float aa2 = degrees(length(fwidth(d))) * .75 + .02;
    for (int layer = 0; layer < 2; layer++) {
      float Ly = float(layer);
      float x = az / mix(2.2, 3.4, Ly) + Ly * 37.3;
      float bi = floor(x), fx = fract(x);
      float h0 = hash(vec2(bi, 3.1 + Ly)), h1 = hash(vec2(bi, 7.7 + Ly)), h2 = hash(vec2(bi, 11.3 + Ly));
      float hb = mix(.7, 2.4, h0) * mix(1., 1.7, Ly);
      float roof = h1 > .55 ? (1. - abs(fx * 2. - 1.)) * .55 * mix(1., 1.6, Ly) : 0.;
      float chim = h2 > .72 && abs(fx - .3) < .06 ? .45 : 0.;
      // tree masses: a continuous, lumpy canopy line that rises only in some stretches
      float tm = smoothstep(.5, .72, vnoise(vec2(az * .09 + Ly * 5.3, 2.7)));
      float tree = tm * (1.3 + 1.5 * vnoise(vec2(az * .8 + Ly * 3.1, 9.1)) + .35 * vnoise(vec2(az * 2.6, 4.4 + Ly))) * mix(1., 1.4, Ly);
      float sil = max(hb + max(roof, chim), tree) + (vnoise(vec2(az * 3., Ly)) - .5) * .12;
      float cov = smoothstep(sil + aa2, sil - aa2, el) * smoothstep(-3.5, -2.5, el);
      if (cov <= 0.) continue;
      vec3 far = mix(vec3(.66, .7, .82), vec3(.78, .74, .74), pow(nearSun, 2.));      // hazy blue-violet, warmer toward the sun
      vec3 c = mix(sky, far * mix(.98, .86, Ly), mix(.42, .62, Ly));
      float bld = hb + max(roof, chim);
      c = mix(c, c * vec3(.88, 1.01, .9), smoothstep(bld - .05, bld + .15, el) * step(bld, tree) * .7);   // trees above the roofs: a touch greener
      c = mix(c, sky, .22 * smoothstep(sil * .6, -1., el));                         // haze thickens toward the ground
      c *= 1. + .06 * smoothstep(sil - .35, sil, el) * nearSun;                    // a lit upper edge toward the sun
      col = mix(col, c, cov);
    }
  }
  gl_FragColor = vec4(toLinear(col) * color, 1.);
  #include <colorspace_fragment>
}`;

/** The sky dome's material (a ShaderMaterial with a `color` multiplier, like the MeshBasicMaterial it replaces). */
export function createSkyMaterial({ sunDir = new THREE.Vector3(.288, -.276, -.917), reducedMotion = false, seed = 9 } = {}) {
  const toSun = sunDir.clone().normalize().negate();
  const sunAz = Math.atan2(-toSun.x, toSun.z);
  const clouds = planClouds({ sunAz: sunAz * 180 / Math.PI, seed }).slice(0, MAX_CLOUDS);
  const data = new Float32Array(MAX_BILLOWS * clouds.length * 4);
  const A = [], B = [];
  let top = 0;
  clouds.forEach((c, i) => {
    let x0 = 1e3, x1 = -1e3, y1 = 0;
    c.billows.forEach(([x, y, r], k) => {
      data.set([x, y, r, 0], (i * MAX_BILLOWS + k) * 4);
      x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r);
    });
    A.push(new THREE.Vector4(c.az, c.el, c.hgt, c.phase));
    B.push(new THREE.Vector4(c.billows.length, x0 - .5, x1 + .5, y1 + .5));
    top = Math.max(top, c.el + y1 + 1);
  });
  while (A.length < MAX_CLOUDS) { A.push(new THREE.Vector4()); B.push(new THREE.Vector4()); }
  const tex = new THREE.DataTexture(data, MAX_BILLOWS, Math.max(1, clouds.length), THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  const rand = mulberry(seed * 31 + 5);
  const strata = [], strataA = [];
  for (let i = 0; i < 9; i++) {
    strata.push(new THREE.Vector4(rand() * 360, 2 + rand() * 9, 360 * (.06 + rand() * .12) * .5, 180 * (.004 + rand() * .006)));
    strataA.push(.35 + .4 * rand());
  }
  const material = new THREE.ShaderMaterial({
    name: "paintedSky", vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      tBillows: { value: tex }, uCloudA: { value: A }, uCloudB: { value: B }, uCount: { value: clouds.length },
      uStrata: { value: strata }, uStrataA: { value: strataA }, uSun: { value: toSun }, uSunAz: { value: sunAz },
      uDrift: { value: 0 }, uTop: { value: top }, color: { value: new THREE.Color(1, 1, 1) }
    }
  });
  material.color = material.uniforms.color.value;
  material.userData.update = (t) => { material.uniforms.uDrift.value = reducedMotion ? 0 : (t * .025) % 360; };
  const dispose = material.dispose.bind(material);
  material.dispose = () => { tex.dispose(); dispose(); };
  return material;
}

// Cloud shadows (medium / high, never with reduced motion): soft, cool patches drifting slowly down the street on the sunlit outside (the
// exterior bake's street, pavement and storefront, shop.js; the courtyard, courtyard.js) under the cumulus. One shared uniform set, so every
// surface sees the same clouds; a surface projects its world position along the sun onto the cloud layer, so the shadows slide up a
// facade as they cross the pavement. Off (uCloudAmt = 0): one uniform test per pixel.
export const CLOUD_SHADOW = {
  uniforms: {
    uCloudT: { value: 0 },                                   // seconds (the drift)
    uCloudAmt: { value: 0 },                                 // 0: off; the depth of a shadow (subtle: ~.3)
    uCloudSun: { value: new THREE.Vector2(-1.043, 3.32) }    // the sun's travel direction, xz / y (lighting.js DAY_SUN): the projection
  },
  glsl: /* glsl */`
uniform float uCloudT;
uniform float uCloudAmt;
uniform vec2 uCloudSun;
float cloudHash( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 15731.743 ); }
float cloudNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( cloudHash( i ), cloudHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( cloudHash( i + vec2( 0.0, 1.0 ) ), cloudHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
// how much of the sun a cloud takes at world point w (0 .. uCloudAmt)
float cloudShade( vec3 w ) {
  if ( uCloudAmt <= 0.0 ) return 0.0;
  vec2 c = ( w.xz - w.y * uCloudSun ) / 8.0 + vec2( uCloudT * 0.06, uCloudT * 0.015 );   // patches ~8 m across, ~0.5 m/s along the street
  float n = cloudNoise( c ) * 0.7 + cloudNoise( c * 2.7 + 7.1 ) * 0.3;
  return smoothstep( 0.46, 0.6, n ) * uCloudAmt;
}
// the light a cloud leaves: the sky's cool blue rather than plain grey
vec3 cloudTint( float k ) { return mix( vec3( 1.0 ), vec3( 0.66, 0.73, 0.9 ), k ); }
`,
  /** Per frame: the drift clock, and whether the shadows show at all (amount 0 on low and with reduced motion). */
  update(t, amount) { this.uniforms.uCloudT.value = t; this.uniforms.uCloudAmt.value = amount; }
};
