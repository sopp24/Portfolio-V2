// The view through the big back window: a parallax-correct courtyard behind the shop, ray-traced analytically in ONE shader on the
// window's backdrop quad (an "interior mapping" portal: the quad sits in the window reveal, every pixel intersects its view ray with a
// small virtual scene). No extra draw call, no extra texture download: the shop's own CC0 textures (paving, brick, the facade atlas, the sky).
//
// The scene, in world metres behind the back wall (z = zb, the shop looks toward -z): the courtyard paving; a brick garden wall on the left
// and a neighbour's rendered two-storey extension on the right; a low brick garden wall with a timber gate 8 m out; a plane tree in the next
// yard (13 m); the backs of a row of four- / five-storey buildings 24 m out (the shop's facade atlas above a rear ground floor), the sky.
// Lighting matches the baked day: the low warm sun of lighting.js DAY_SUN comes from behind the shop (it travels toward -z), so the shop's
// own building (11.2 m) shades the near courtyard and the garden wall, and only the far facades and the tree's crown are in sun; the shade
// is lit by the sky (and a warm bounce), plus a little contact darkening in the corners and a light aerial haze with distance.
import * as THREE from "three";
import { createCanvas, rng } from "./util.js";
import { CLOUD_SHADOW } from "./sky.js";

const VERT = /* glsl */`
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4( position, 1.0 );
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */`
uniform sampler2D tFacades, tBrick, tPave, tSky, tTree, tProps;
uniform float uHasSky, uZb, uHb, uExposure;
uniform vec3 uSun, uSunCol, uSkyCol, uBounce;
varying vec3 vWorld;
${CLOUD_SHADOW.glsl}
// the virtual scene (see courtyard.js)
const float XL = -4.3, HL = 2.5;            // left garden wall (brick), x and height
const float XR = 3.6, HR = 6.0;             // right: the neighbour's extension (render)
const float DG = 8.0, HG = 1.85;            // low garden wall across the courtyard: distance from the back wall, height
const float DT = 11.5;                      // the tree's plane
const float DF = 24.0, HF = 12.0;           // the far facades
// tree card: x0, y0, width, height (a bigger crown, filling the top of the window from the home view - a green summer garden -
// with the sunlit facades still showing below and to the right of it)
const vec4 TREE = vec4( -6.2, -4.3, 10.6, 12.6 );   // (its foot is below the garden wall: the crown comes down to ~1.6 m)
const float DP = 7.7;                       // the props card (bins, a bicycle, pots) just in front of the garden wall
const vec4 PROPS = vec4( -4.2, 0.0, 7.6, 1.9 );

float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float vnoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
float rect( vec2 p, vec4 r, float soft ) {   // 1 inside [r.x, r.z] x [r.y, r.w]
  vec2 a = smoothstep( r.xy - soft, r.xy + soft, p ) * ( 1.0 - smoothstep( r.zw - soft, r.zw + soft, p ) );
  return a.x * a.y;
}
vec3 tex( sampler2D t, vec2 uv ) { return texture2D( t, uv, 0.7 ).rgb; }   // a touch of defocus: the eye is focused inside the shop

// the rear ground floor of the far buildings (their atlas shows shopfronts): brick, a back door and a small window per 6 m module
vec3 rearGround( vec2 p ) {
  vec3 c = tex( tBrick, p / 0.9 ) * vec3( 0.95, 0.9, 0.88 );
  float m = mod( p.x + 12.0, 6.0 );
  float door = rect( vec2( m, p.y ), vec4( 1.0, 0.0, 2.0, 2.15 ), 0.02 );
  float win = rect( vec2( m, p.y ), vec4( 3.4, 1.0, 4.9, 2.5 ), 0.02 );
  float id = floor( ( p.x + 12.0 ) / 6.0 );
  vec3 doorC = mix( vec3( 0.06, 0.1, 0.08 ), vec3( 0.18, 0.08, 0.05 ), step( 0.5, hash( vec2( id, 3.0 ) ) ) );
  c = mix( c, doorC, door );
  c = mix( c, mix( vec3( 0.03, 0.035, 0.045 ), vec3( 0.12, 0.13, 0.15 ), smoothstep( 1.0, 2.5, p.y ) ), win );
  c = mix( c, vec3( 0.75, 0.73, 0.68 ), rect( vec2( m, p.y ), vec4( 3.3, 0.9, 5.0, 1.0 ), 0.01 ) );            // sill
  c = mix( c, vec3( 0.7, 0.68, 0.64 ), rect( vec2( m, p.y ), vec4( 0.0, 3.62, 6.0, 3.8 ), 0.01 ) );            // string course
  return c;
}
vec3 skyAt( vec3 d ) {
  vec3 grad = mix( vec3( 0.82, 0.78, 0.7 ), vec3( 0.42, 0.56, 0.78 ), smoothstep( 0.0, 0.5, d.y ) );
  if ( uHasSky < 0.5 ) return grad;
  // the sky sphere's mapping (room.js: SphereGeometry uv, repeat.x = -1, offset.x = 0.25)
  float phi = atan( d.z, -d.x );
  float u = 0.25 - phi / 6.2831853;
  float v = 1.0 - acos( clamp( d.y, -1.0, 1.0 ) ) / 3.1415927;
  return texture2D( tSky, vec2( u, v ) ).rgb;
}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize( vWorld - ro );
  float t0 = length( vWorld - ro ) - 0.01;
  float zG = uZb - DG, zT = uZb - DT, zF = uZb - DF;
  float tb = 1e6; int id = 0;
  vec3 n = vec3( 0.0, 0.0, 1.0 );
  float t;
  vec3 p;
  if ( rd.y < -1e-4 ) { t = -ro.y / rd.y; if ( t > t0 && t < tb ) { tb = t; id = 1; } }
  if ( rd.x < -1e-4 ) { t = ( XL - ro.x ) / rd.x; p = ro + rd * t; if ( t > t0 && t < tb && p.y < HL && p.z > zF ) { tb = t; id = 2; } }
  if ( rd.x > 1e-4 ) { t = ( XR - ro.x ) / rd.x; p = ro + rd * t; if ( t > t0 && t < tb && p.y < HR && p.z > zG ) { tb = t; id = 3; } }
  if ( rd.z < -1e-4 ) {
    t = ( zG - ro.z ) / rd.z; p = ro + rd * t; if ( t > t0 && t < tb && p.y < HG && p.x > XL && p.x < XR ) { tb = t; id = 4; }
    t = ( zF - ro.z ) / rd.z; p = ro + rd * t; if ( t > t0 && t < tb && p.y < HF ) { tb = t; id = 6; }
  }
  vec4 tree = vec4( 0.0 );
  if ( rd.z < -1e-4 ) {
    t = ( zT - ro.z ) / rd.z; p = ro + rd * t;
    vec2 tuv = ( p.xy - TREE.xy ) / TREE.zw;
    if ( t > t0 && t < tb && all( greaterThan( tuv, vec2( 0.0 ) ) ) && all( lessThan( tuv, vec2( 1.0 ) ) ) ) {
      tree = texture2D( tTree, tuv, 0.5 );
      if ( tree.a > 0.5 ) { tb = t; id = 5; }
    }
  }
  vec4 prop = vec4( 0.0 );
  if ( rd.z < -1e-4 ) {
    t = ( uZb - DP - ro.z ) / rd.z; p = ro + rd * t;
    vec2 puv = ( p.xy - PROPS.xy ) / PROPS.zw;
    if ( t > t0 && t < tb && all( greaterThan( puv, vec2( 0.0 ) ) ) && all( lessThan( puv, vec2( 1.0 ) ) ) ) {
      prop = texture2D( tProps, puv, 0.3 );
      if ( prop.a > 0.5 ) { tb = t; id = 7; }
    }
  }
  vec3 col;
  if ( id == 0 ) {
    col = skyAt( rd ) * uExposure;
  } else {
    p = ro + rd * tb;
    vec3 alb;
    float ao = 1.0;
    if ( id == 1 ) {          // paving
      n = vec3( 0.0, 1.0, 0.0 );
      alb = tex( tPave, p.xz / 1.8 ) * vec3( 1.08, 1.0, 0.88 );
      float edge = min( min( p.x - XL, XR - p.x ), ( uZb - 0.0 ) - p.z );
      ao = 0.55 + 0.45 * smoothstep( 0.0, 1.2, edge );
      if ( p.z < zG ) ao *= 0.55 + 0.45 * smoothstep( 0.0, 1.0, zG - p.z );
      alb *= 0.9 + 0.2 * vnoise( p.xz * 1.3 );   // damp patches
    } else if ( id == 2 ) {   // left garden wall, brick with a stone coping
      n = vec3( 1.0, 0.0, 0.0 );
      alb = tex( tBrick, vec2( -p.z, p.y ) / 0.9 );
      alb = mix( alb, vec3( 0.62, 0.6, 0.56 ), step( HL - 0.09, p.y ) );
      ao = 0.6 + 0.4 * smoothstep( 0.0, 0.9, p.y );
    } else if ( id == 3 ) {   // the neighbour's rendered extension: a window, a drainpipe
      n = vec3( -1.0, 0.0, 0.0 );
      vec2 q = vec2( uZb - p.z, p.y );
      alb = vec3( 0.7, 0.62, 0.5 ) * ( 0.92 + 0.12 * vnoise( q * 3.0 ) ) * mix( 0.8, 1.0, smoothstep( 0.0, 0.5, p.y ) );
      float w1 = rect( q, vec4( 2.2, 1.1, 3.3, 2.5 ), 0.01 ) + rect( q, vec4( 2.2, 3.6, 3.3, 5.0 ), 0.01 );
      float fr = rect( q, vec4( 2.12, 1.02, 3.38, 2.58 ), 0.01 ) + rect( q, vec4( 2.12, 3.52, 3.38, 5.08 ), 0.01 );
      alb = mix( alb, vec3( 0.86, 0.85, 0.82 ), clamp( fr, 0.0, 1.0 ) );
      alb = mix( alb, mix( vec3( 0.04, 0.045, 0.055 ), vec3( 0.2, 0.22, 0.25 ), smoothstep( 1.1, 2.5, mod( p.y - 1.1, 2.5 ) + 1.1 ) ), clamp( w1, 0.0, 1.0 ) );
      alb = mix( alb, vec3( 0.12, 0.12, 0.12 ), rect( q, vec4( 5.6, 0.0, 5.7, HR ), 0.005 ) );
      ao = 0.6 + 0.4 * smoothstep( 0.0, 0.9, p.y );
    } else if ( id == 4 ) {   // low garden wall with a painted timber gate
      alb = tex( tBrick, p.xy / 0.9 );
      float gate = rect( p.xy, vec4( 0.7, 0.0, 1.7, 1.75 ), 0.01 );
      vec3 gateC = vec3( 0.1, 0.2, 0.15 ) * ( 0.8 + 0.25 * step( 0.5, fract( ( p.x - 0.7 ) / 0.125 ) ) );
      alb = mix( alb, gateC, gate );
      alb = mix( alb, vec3( 0.62, 0.6, 0.56 ), step( HG - 0.08, p.y ) * ( 1.0 - gate ) );
      ao = 0.6 + 0.4 * smoothstep( 0.0, 0.7, p.y );
    } else if ( id == 5 ) {   // plane tree
      alb = tree.rgb;
      n = normalize( vec3( 0.0, 0.5, 1.0 ) );
    } else if ( id == 7 ) {   // bins, a bicycle, pots
      alb = prop.rgb;
      ao = 0.75 + 0.25 * smoothstep( 0.0, 0.6, p.y );
    } else if ( id == 6 ) {   // the backs of the far buildings
      if ( p.y < 3.8 ) alb = rearGround( p.xy );
      else alb = tex( tFacades, vec2( fract( ( p.x + 12.0 ) / 24.0 ), 1.0 - p.y / HF ) );
      ao = 0.75 + 0.25 * smoothstep( 0.0, 1.0, p.y );
    }
    // sun: Lambert x the shop building's shadow (it is 11.2 m tall and lies between the sun and the whole courtyard)
    float ndl = max( dot( n, uSun ), 0.0 );
    float s = ( uZb - p.z ) / max( uSun.z, 1e-3 );
    float yAt = p.y + s * uSun.y;
    float lit = smoothstep( uHb - 0.5, uHb + 0.5, yAt );
    if ( id == 5 ) lit *= 0.55 + 0.45 * vnoise( p.xy * 2.3 );   // dappled crown
    vec3 sunCol = uSunCol * cloudTint( cloudShade( p ) );       // the street's drifting cloud shadows (sky.js)
    vec3 amb = uSkyCol * ( 0.55 + 0.45 * n.y ) + uBounce * ( 0.55 + 0.45 * ( 1.0 - abs( n.y ) ) );
    col = alb * ( sunCol * ndl * lit + amb * ao ) * uExposure;
    // aerial haze toward the far facades
    col = mix( col, skyAt( normalize( vec3( rd.x, 0.05, rd.z ) ) ) * uExposure * 0.9, 1.0 - exp( -tb / 140.0 ) );
  }
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// the plane tree's card (colour + coverage): a trunk forking into boughs and a crown of overlapping leaf clusters, painted once
function treeTexture() {
  const W = 256, H = 320;
  const c = createCanvas(W, H), g = c.getContext("2d");
  const r = rng(77);
  g.clearRect(0, 0, W, H);
  const X = (u) => u * W, Y = (v) => H - v * H;   // v = 0 at the foot
  g.strokeStyle = "rgb(92,82,70)"; g.lineCap = "round";
  const bough = (x0, y0, x1, y1, w) => { g.lineWidth = w; g.beginPath(); g.moveTo(X(x0), Y(y0)); g.quadraticCurveTo(X((x0 + x1) / 2 + (r() - .5) * .05), Y((y0 + y1) / 2), X(x1), Y(y1)); g.stroke(); };
  g.strokeStyle = "rgb(118,108,92)";   // plane-tree bark: light grey-brown
  bough(.42, 0, .44, .46, 11);
  bough(.44, .44, .3, .72, 6); bough(.44, .44, .6, .74, 6); bough(.44, .5, .45, .82, 4);
  // crown: clusters, darker underneath and inside, lighter on top
  for (let i = 0; i < 420; i++) {
    const a = r() * Math.PI * 2, rad = Math.sqrt(r());
    const cx = .45 + Math.cos(a) * rad * .42, cy = .72 + Math.sin(a) * rad * .25;
    if (cy < .46) continue;
    const top = (cy - .47) / .5;
    const k = .42 + .7 * top + (r() - .5) * .4;     // (more light and shade in the crown: it read as one flat green)
    // a summer film's greens (saturated, sap to yellow-green on the sunlit top), not olive
    const gr = [Math.min(255, Math.round(58 * k + 40 * top * top)), Math.min(255, Math.round(140 * k + 12)), Math.min(255, Math.round(50 * k + 6))];
    g.fillStyle = `rgb(${gr[0]},${gr[1]},${gr[2]})`;
    g.beginPath(); g.ellipse(X(cx), Y(cy), 6 + r() * 12, 5 + r() * 9, r() * 3, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// the props card standing in front of the garden wall: two wheelie bins, a bicycle against the wall, terracotta pots with shrubs (generic)
function propsTexture() {
  const W = 512, H = 128, ppm = W / 7.6;    // the card is 7.6 m x 1.9 m
  const c = createCanvas(W, H), g = c.getContext("2d");
  const r = rng(91);
  const X = (m) => m * ppm, Y = (m) => H - m * ppm;
  const box = (x0, x1, y0, y1, col) => { g.fillStyle = col; g.fillRect(X(x0), Y(y1), X(x1 - x0), Y(y0) - Y(y1)); };
  // bins (left): dark green and grey, lids, wheels
  for (const [x, col, lid] of [[.35, "rgb(38,62,46)", "rgb(30,50,37)"], [1.05, "rgb(70,72,76)", "rgb(56,58,62)"]]) {
    box(x, x + .58, .06, 1.02, col); box(x - .03, x + .61, 1.0, 1.08, lid);
    g.fillStyle = "rgb(20,20,22)"; g.beginPath(); g.arc(X(x + .1), Y(.08), X(.08), 0, Math.PI * 2); g.fill();
  }
  // a bicycle leaning on the garden wall: two wheels, a frame, a saddle and bars
  const bx = 2.3;
  g.strokeStyle = "rgb(24,24,26)"; g.lineWidth = 3;
  for (const wx of [bx, bx + 1.05]) { g.beginPath(); g.arc(X(wx), Y(.34), X(.33), 0, Math.PI * 2); g.stroke(); }
  g.strokeStyle = "rgb(120,30,28)"; g.lineWidth = 4;
  g.beginPath(); g.moveTo(X(bx), Y(.34)); g.lineTo(X(bx + .42), Y(.36)); g.lineTo(X(bx + .32), Y(.86)); g.lineTo(X(bx), Y(.34));
  g.moveTo(X(bx + .42), Y(.36)); g.lineTo(X(bx + .9), Y(.84)); g.lineTo(X(bx + .32), Y(.86)); g.moveTo(X(bx + .9), Y(.84)); g.lineTo(X(bx + 1.05), Y(.34)); g.stroke();
  g.fillStyle = "rgb(22,22,24)"; g.fillRect(X(bx + .22), Y(.94), X(.24), 4); g.fillRect(X(bx + .86), Y(1.0), X(.16), 3);
  // pots with shrubs along the wall (right)
  for (let i = 0; i < 4; i++) {
    const x = 4.3 + i * .78 + r() * .2, h = .35 + r() * .15, w = .3 + r() * .12;
    g.fillStyle = "rgb(150,78,48)"; g.beginPath(); g.moveTo(X(x - w / 2), Y(h)); g.lineTo(X(x + w / 2), Y(h)); g.lineTo(X(x + w * .38), Y(0)); g.lineTo(X(x - w * .38), Y(0)); g.fill();
    for (let k = 0; k < 40; k++) {
      const a = r() * Math.PI, rr = (.2 + r() * .25) * (.8 + .4 * r());
      const gk = .6 + .4 * r();
      g.fillStyle = `rgb(${Math.round(70 * gk)},${Math.round(104 * gk)},${Math.round(50 * gk)})`;
      g.beginPath(); g.ellipse(X(x + Math.cos(a) * rr), Y(h + Math.sin(a) * rr * 1.2), 3 + r() * 4, 3 + r() * 3, r() * 3, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Turns the baked window backdrop mesh into the courtyard portal: the quad is moved into the window reveal (so it covers the opening from
 * every angle) and gets the courtyard shader. opts: { window: { x0, x1, y0, y1 }, zBack, textures: { facades, brick, pave, sky }, owned }
 */
export function installCourtyard(mesh, { window: w, zBack, textures, owned = [] }) {
  const tree = treeTexture(), props = propsTexture();
  const sunTravel = new THREE.Vector3(0.50, -0.46, -0.73).normalize();     // lighting.js DAY_SUN.direction (the bake's sun)
  const material = new THREE.ShaderMaterial({
    name: "courtyard",
    vertexShader: VERT, fragmentShader: FRAG,
    uniforms: {
      tFacades: { value: textures.facades || null }, tBrick: { value: textures.brick || null }, tPave: { value: textures.pave || null },
      tSky: { value: textures.sky || null }, tTree: { value: tree }, tProps: { value: props }, uHasSky: { value: textures.sky ? 1 : 0 },
      uZb: { value: zBack }, uHb: { value: 11.2 }, uExposure: { value: 1.2 },
      uSun: { value: sunTravel.clone().negate() },
      uSunCol: { value: new THREE.Color(1.0, 0.74, 0.45).multiplyScalar(2.0) },
      uSkyCol: { value: new THREE.Color(0.42, 0.5, 0.64).multiplyScalar(1.1) },
      uBounce: { value: new THREE.Color(0.66, 0.5, 0.34).multiplyScalar(0.4) },
      ...CLOUD_SHADOW.uniforms
    },
    fog: false
  });
  // the portal: the window opening (plus a little margin under the reveal), 20 cm behind the wall face, behind the steel glazing grid
  const geo = new THREE.PlaneGeometry(w.x1 - w.x0 + 0.04, w.y1 - w.y0 + 0.04);
  geo.translate((w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2, zBack - 0.2);
  mesh.updateWorldMatrix(true, false);
  geo.applyMatrix4(new THREE.Matrix4().copy(mesh.matrixWorld).invert());
  mesh.geometry.dispose();
  mesh.geometry = geo;
  mesh.material = material;
  mesh.frustumCulled = true;
  owned.push(material, tree, props, geo);
  return material;
}
