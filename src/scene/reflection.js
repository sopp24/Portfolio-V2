// Planar floor reflection (high tier): the shop is rendered once more through a mirror at y = 0 into a
// reduced-resolution HDR target (mip-mapped), then blended into the glossy graphic floor's shader with a Fresnel term, a
// roughness-driven prefilter (mip level) and an edge fade. Sunlit crates, sleeves, windows and neon glint in the sealed floor like a
// polished game-hub floor. Round-2 changes: the old fixed 9-tap kernel on a half-res target drew stepped horizontal streaks from the
// ceiling fixtures and signs, and the 0.13 base gain lifted the dark tiles to periwinkle. Now: a 5-tap disc rotated per pixel by
// interleaved-gradient noise on top of a mip prefilter (smooth, no banding), a physical-ish Fresnel (low head-on, strong at grazing),
// a distance fade, and the ceiling + characters are left out of the mirror pass (they only produced milky veils and cost).
import * as THREE from "three";

export function createFloorReflection({ renderer, scene, camera, material, hide = [], scale = .5 }) {
  const size = new THREE.Vector2();
  const target = new THREE.WebGLRenderTarget(256, 256, {
    type: THREE.HalfFloatType, samples: 0, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter
  });
  const virtualCamera = new THREE.PerspectiveCamera();
  const textureMatrix = new THREE.Matrix4();
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), -.003);
  const uniforms = {
    tReflect: { value: target.texture },
    uReflMatrix: { value: textureMatrix },
    uReflStrength: { value: 1 },
    uReflTexel: { value: new THREE.Vector2(1 / 256, 1 / 256) },
    // box-projected room probe (tiers without the planar mirror): a cube capture of the lit shop, sampled along the reflection ray
    // corrected to the room's box, so the island, the blue window and the tubes appear where they really are in the tiles
    tProbe: { value: null },
    uProbeStrength: { value: 0 },
    uBoxMin: { value: new THREE.Vector3() },
    uBoxMax: { value: new THREE.Vector3() },
    uProbePos: { value: new THREE.Vector3() }
  };
  let enabled = true;
  let frame = 0;

  // chain with a patch the material already carries (the baked shop's lightmap patch, shop.js)
  const prevCompile = material.onBeforeCompile, prevKey = material.customProgramCacheKey?.() || "";
  material.onBeforeCompile = (shader, r) => {
    prevCompile?.call(material, shader, r);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform mat4 uReflMatrix;\nvarying vec4 vReflUv;\nvarying vec3 vReflWorld;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvReflUv = uReflMatrix * modelMatrix * vec4(transformed, 1.0);\nvReflWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D tReflect;\nuniform float uReflStrength;\nuniform vec2 uReflTexel;\nvarying vec4 vReflUv;\nvarying vec3 vReflWorld;\nuniform samplerCube tProbe;\nuniform float uProbeStrength;\nuniform vec3 uBoxMin, uBoxMax, uProbePos;")
      .replace("#include <opaque_fragment>", `
        if (uReflStrength > 0.0) {
          vec2 ruv = vReflUv.xy / vReflUv.w;
          // glossy-floor prefilter: the mip level follows the surface roughness and the distance from the camera (far tiles smear more), and
          // a 5-tap disc, rotated per pixel by interleaved-gradient noise and stretched vertically in mirror space (a vertical sign smears
          // downward on a sealed floor), averages what the mip chain cannot. The rotation turns banding into fine grain the grade hides.
          float dist = length(vViewPosition);
          float blur = 1.2 + roughnessFactor * 5.0 + dist * 0.09;
          float lod = clamp(log2(blur) - 0.2, 0.0, 4.5);
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float ang = ign * 6.2831853;
          vec2 rot = vec2(cos(ang), sin(ang));
          vec2 px = uReflTexel * blur * vec2(0.8, 1.5);
          vec2 o1 = vec2(rot.x, rot.y) * px, o2 = vec2(-rot.y, rot.x) * px;
          vec3 refl = textureLod(tReflect, ruv, lod).rgb * 0.36;
          refl += textureLod(tReflect, ruv + o1, lod).rgb * 0.16;
          refl += textureLod(tReflect, ruv - o1, lod).rgb * 0.16;
          refl += textureLod(tReflect, ruv + o2, lod).rgb * 0.16;
          refl += textureLod(tReflect, ruv - o2, lod).rgb * 0.16;
          float ndv = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
          float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
          float mask = smoothstep(0.75, 0.25, roughnessFactor);
          // fade the mirror image out toward the edge of the reflection target (no smeared border) and tame fireflies from HDR glints
          vec2 edge = smoothstep(0.0, 0.07, ruv) * (1.0 - smoothstep(0.93, 1.0, ruv));
          // soft-knee: dull mid-tones stay out of the mirror (they only greyed the deep blue tiles), bright things (sleeves, sun patches, neon, windows) shine
          refl = max(refl - vec3(0.16), 0.0) * 1.25;
          refl = min(refl, vec3(2.4)) * edge.x * edge.y;
          float far = 1.0 - smoothstep(5.0, 13.0, dist) * 0.6;
          outgoingLight += refl * uReflStrength * (0.03 + 0.6 * fres) * (0.35 + 0.65 * mask) * far;
        }
        #ifdef ENVMAP_TYPE_PMREM
        else if (uProbeStrength > 0.0) {
          vec3 vdir = normalize(vReflWorld - cameraPosition);
          vec3 wn = transformDirectionByInverseViewMatrix(normal, viewMatrix);
          vec3 r = reflect(vdir, wn);
          vec3 tMax = (uBoxMax - vReflWorld) / r, tMin = (uBoxMin - vReflWorld) / r;
          vec3 tFar = max(tMax, tMin);
          vec3 hit = vReflWorld + r * min(min(tFar.x, tFar.y), tFar.z);
          vec3 dir = normalize(hit - uProbePos);
          // the reflective layer of the sealed tiles is the clearcoat (the base is matte cement)
          float rr = roughnessFactor;
          #ifdef USE_CLEARCOAT
            rr = min(rr, material.clearcoatRoughness + 0.08);
          #endif
          vec3 refl = textureLod(tProbe, dir, roughnessToMip(clamp(rr * 0.8 + 0.04, 0.0, 1.0))).rgb;
          float ndv = clamp(dot(-vdir, wn), 0.0, 1.0);
          float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
          float mask = smoothstep(0.75, 0.25, rr);
          refl = min(max(refl - vec3(0.16), 0.0) * 1.25, vec3(2.4));
          float far = 1.0 - smoothstep(5.0, 13.0, length(vViewPosition)) * 0.6;
          outgoingLight += refl * uProbeStrength * (0.03 + 0.6 * fres) * (0.35 + 0.65 * mask) * far;
        }
        #endif
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => "floorReflection" + prevKey;
  material.needsUpdate = true;

  const mirrorPos = new THREE.Vector3(), camPos = new THREE.Vector3(), view = new THREE.Vector3(), lookAt = new THREE.Vector3(), tgt = new THREE.Vector3();
  const rotation = new THREE.Matrix4();
  const normal = new THREE.Vector3(0, 1, 0);
  const origin = new THREE.Vector3(0, 0, 0);
  // What the mirror sees where the hidden ceiling would be: a soft warm-grey (not the bright sky haze the main pass clears to)
  const prevClear = new THREE.Color();
  const mirrorClear = new THREE.Color(0xb9b2c4);

  function resize() {
    renderer.getDrawingBufferSize(size);
    const w = Math.max(128, Math.round(size.x * scale)), h = Math.max(128, Math.round(size.y * scale));
    if (w !== target.width || h !== target.height) {
      target.setSize(w, h);
      uniforms.uReflTexel.value.set(1 / w, 1 / h);
    }
  }

  function update() {
    if (!enabled) return;
    frame++;
    if (frame % 2) return; // alternate frames: camera motion is slow, this halves the cost
    camPos.setFromMatrixPosition(camera.matrixWorld);
    view.subVectors(origin, camPos);
    if (view.dot(normal) > 0) return;
    view.reflect(normal).negate().add(origin);
    rotation.extractRotation(camera.matrixWorld);
    lookAt.set(0, 0, -1).applyMatrix4(rotation).add(camPos);
    tgt.subVectors(origin, lookAt).reflect(normal).negate().add(origin);
    virtualCamera.position.copy(view);
    virtualCamera.up.set(0, 1, 0).applyMatrix4(rotation).reflect(normal);
    virtualCamera.lookAt(tgt);
    virtualCamera.far = camera.far; virtualCamera.near = camera.near;
    virtualCamera.fov = camera.fov; virtualCamera.aspect = camera.aspect;
    virtualCamera.updateProjectionMatrix();
    virtualCamera.updateMatrixWorld();
    virtualCamera.matrixWorldInverse.copy(virtualCamera.matrixWorld).invert();
    textureMatrix.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1);
    textureMatrix.multiply(virtualCamera.projectionMatrix).multiply(virtualCamera.matrixWorldInverse);

    resize();
    const prevTarget = renderer.getRenderTarget();
    const prevAuto = renderer.shadowMap.autoUpdate;
    const prevClip = renderer.clippingPlanes;
    const prevXr = renderer.xr.enabled;
    renderer.getClearColor(prevClear); const prevClearAlpha = renderer.getClearAlpha();
    renderer.setClearColor(mirrorClear, 1);
    const states = hide.map((o) => o.visible);
    hide.forEach((o) => { o.visible = false; });
    renderer.shadowMap.autoUpdate = false;
    renderer.xr.enabled = false;
    renderer.clippingPlanes = [clip];
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, virtualCamera);
    renderer.setRenderTarget(prevTarget);
    renderer.clippingPlanes = prevClip;
    renderer.shadowMap.autoUpdate = prevAuto;
    renderer.xr.enabled = prevXr;
    renderer.setClearColor(prevClear, prevClearAlpha);
    hide.forEach((o, i) => { o.visible = states[i]; });
  }

  return {
    update,
    setEnabled(v) { enabled = !!v; uniforms.uReflStrength.value = enabled ? 1 : 0; },
    // the room probe takes over whenever the planar mirror is off (see captureRoomProbe in world.js)
    setProbe(texture, { min, max, position, strength = 1 } = {}) {
      uniforms.tProbe.value = texture || null;
      uniforms.uProbeStrength.value = texture ? strength : 0;
      if (min) uniforms.uBoxMin.value.copy(min);
      if (max) uniforms.uBoxMax.value.copy(max);
      if (position) uniforms.uProbePos.value.copy(position);
    },
    probeState: () => ({ texture: !!uniforms.tProbe.value, strength: uniforms.uProbeStrength.value }),
    boost: (k) => { if (uniforms.tProbe.value) uniforms.uProbeStrength.value = k; },   // dev / tuning only
    dispose() { target.dispose(); uniforms.tProbe.value?.dispose?.(); }
  };
}
