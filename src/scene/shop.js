// The baked shop: the static environment (room shell, ceiling and beams, track rails, crates and stands, ledges, counter, shelves, sofa,
// back window...) built and light-baked in Blender by scripts/blender/build_shop.py, loaded here from assets/shop/:
//   shop.glb   geometry (meshopt-compressed by gltfpack), one mesh per material, TEXCOORD_1 = lightmap atlas; empties "anchor:<name>"
//              (where the dynamic, procedural objects go) and "collider:<name>" (2D walking boxes), with their values in glTF extras
//   shop.json  material table, lightmap files + scale, the same anchors / colliders
//   lightmap-2k.webp / lightmap-1k.webp   srgb(irradiance / scale)
//   tex/*.jpg  tiling CC0 textures (assets/shop/CREDITS.md), *-512 variants for the low tier
// Lightmapped materials take their diffuse light from the lightmap only: the shader drops the image-based diffuse and the real-time
// lights' diffuse term (both are already in the bake), and keeps their SPECULAR (track spots glinting on the sealed floor, the room probe
// reflected by wood and leather). Dynamic objects (records, apps, characters) are lit by the probe captured from this shop + a few spots.
import * as THREE from "three";
import { GLTFLoader, MeshoptDecoder } from "three-addons";
import { makeNeonMaterial } from "./materials.js";
import { NEON } from "./room.js";

const BASE = new URL("../../assets/shop/", import.meta.url);

// lights_fragment_maps without the IBL diffuse (the bake holds the indirect light); direct lights keep their specular only
const MAPS_NO_IBL_DIFFUSE = THREE.ShaderChunk.lights_fragment_maps.replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "");
export function patchBakedMaterial(material) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_fragment_maps>", MAPS_NO_IBL_DIFFUSE)
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n\treflectedLight.directDiffuse *= 0.0;");
  };
  material.customProgramCacheKey = () => "bakedLM";
  material.userData.baked = true;
  return material;
}

function loadTexture(loader, url, { srgb = true, anisotropy = 4, channel = 0 } = {}) {
  return new Promise((resolve, reject) => {
    loader.load(url, (t) => {
      t.flipY = false;                                   // glTF UV convention (the GLB's UVs come from Blender's exporter)
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = channel === 1 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      t.anisotropy = anisotropy;
      t.channel = channel;
      resolve(t);
    }, undefined, reject);
  });
}

// Covers and posters are painted at runtime (artwork.js atlases). The GLB stores them as quads whose UV0.u = cell index + u (and v in
// glTF orientation): remap each vertex onto the atlas cell.
function remapAtlasUVs(geometry, atlas) {
  const uv = geometry.attributes.uv;
  if (!uv || !atlas?.cells?.length) return;
  const arr = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) {
    const x = uv.getX(i), y = uv.getY(i);
    const index = Math.floor(x);
    const cell = atlas.cells[((index % atlas.cells.length) + atlas.cells.length) % atlas.cells.length];
    const fu = x - index, fv = 1 - y;
    arr[i * 2] = cell.u0 + fu * (cell.u1 - cell.u0);
    arr[i * 2 + 1] = cell.v0 + fv * (cell.v1 - cell.v0);
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(arr, 2));
}

export async function loadBakedShop(ctx) {
  const { quality, assets } = ctx;
  const low = quality.id === "low";
  const manifest = await (await fetch(new URL("shop.json", BASE))).json();
  await MeshoptDecoder.ready;
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();
  const lmFile = manifest.lightmap.files[low ? "1024" : "2048"] || manifest.lightmap.files["1024"];
  const lowSet = new Set(manifest.textures.low || []);
  const texUrl = (name) => new URL(`${manifest.textures.dir}/${name}${low && lowSet.has(name) ? manifest.textures.lowSuffix : ""}.jpg`, BASE).href;

  const [gltf, lightMap] = await Promise.all([
    gltfLoader.loadAsync(new URL(manifest.glb, BASE).href),
    loadTexture(texLoader, new URL(lmFile, BASE).href, { srgb: true, anisotropy: 1, channel: 1 })
  ]);
  lightMap.generateMipmaps = true;

  // textures used by the materials (normal / roughness maps are skipped on the low tier)
  const wanted = new Map();
  for (const def of Object.values(manifest.materials)) {
    for (const key of ["map", "normalMap", "roughnessMap", "emissiveMap"]) {
      if (!def[key] || (low && (key === "normalMap" || key === "roughnessMap"))) continue;
      wanted.set(def[key], key === "map" || key === "emissiveMap");
    }
  }
  const textures = new Map();
  await Promise.all([...wanted].map(async ([name, srgb]) => {
    try { textures.set(name, await loadTexture(texLoader, texUrl(name), { srgb, anisotropy: quality.anisotropy })); } catch (error) { console.warn("shop texture", name, error); }
  }));

  const LM_BASE = Math.PI * manifest.lightmap.scale;      // three.js: indirect diffuse = lightMap * intensity * albedo / PI
  const state = { level: 1, gain: manifest.lightmap.gain ?? 1 };
  const lit = [], emissive = [], neon = [];
  const materials = new Map();
  const makeMaterial = (name) => {
    if (materials.has(name)) return materials.get(name);
    const def = manifest.materials[name] || { color: [.7, .7, .7], roughness: .8 };
    let mat;
    if (def.neon) {
      mat = makeNeonMaterial(name === "neon_cyan" ? NEON.cyan : NEON.coral, def.intensity ?? 3);
      ctx.neonMaterials.push(mat); ctx.owned.push(mat);
      neon.push(mat);
    } else if (def.emissive || def.emissiveMap) {
      mat = new THREE.MeshBasicMaterial({ name, map: textures.get(def.emissiveMap) || null, fog: false });
      mat.userData.emissive = new THREE.Color(...(def.emissive || [1, 1, 1]));
      mat.userData.intensity = def.intensity ?? 1;
      mat.userData.ramp = name === "tube" || name === "lens";
      mat.color.copy(mat.userData.emissive).multiplyScalar(mat.userData.intensity);
      emissive.push(mat);
    } else {
      const atlas = def.atlas === "decor" ? assets.decor : def.atlas === "poster" ? assets.poster : null;
      mat = new THREE.MeshStandardMaterial({
        name, color: new THREE.Color(...(def.color || [1, 1, 1])), roughness: def.roughness ?? .8, metalness: def.metalness ?? 0,
        map: atlas ? atlas.texture : textures.get(def.map) || null,
        normalMap: textures.get(def.normalMap) || null, roughnessMap: textures.get(def.roughnessMap) || null,
        lightMap, lightMapIntensity: LM_BASE, envMapIntensity: def.envMapIntensity ?? (def.reflective ? .9 : .55)
      });
      if (mat.normalMap) mat.normalScale.setScalar(def.normalScale ?? .6);
      mat.userData.lightMapGain = def.lightMapGain ?? 1;      // per-material trim of the bake (manifest)
      patchBakedMaterial(mat);
      lit.push(mat);
    }
    ctx.owned.push(mat);
    materials.set(name, mat);
    return mat;
  };

  const root = gltf.scene;
  root.name = "bakedShop";
  const anchors = new Map();
  const colliders = [];
  const meshes = [];
  root.traverse((o) => {
    const ud = o.userData || {};
    if (ud.anchor) anchors.set(ud.anchor, { position: o.getWorldPosition(new THREE.Vector3()), scale: ud.scale ?? 1, object: o });
    if (ud.collider) colliders.push({ name: ud.collider, x0: ud.x0, z0: ud.z0, x1: ud.x1, z1: ud.z1 });
    if (!o.isMesh) return;
    const name = o.material?.name || "";
    o.material.dispose?.();
    const mat = makeMaterial(name);
    if (manifest.materials[name]?.atlas) remapAtlasUVs(o.geometry, manifest.materials[name].atlas === "decor" ? assets.decor : assets.poster);
    o.material = mat;
    o.castShadow = false; o.receiveShadow = false;
    o.userData.bakedMaterial = name;
    meshes.push(o);
  });
  root.updateMatrixWorld(true);
  root.traverse((o) => { o.matrixAutoUpdate = false; });
  ctx.scene.add(root);
  // manifest values back up the GLB (and are the only source if a future export drops the extras)
  if (!anchors.size) for (const [k, v] of Object.entries(manifest.anchors || {})) anchors.set(k, { position: new THREE.Vector3(v[0], v[1], v[2]), scale: v[3] ?? 1 });
  if (!colliders.length) colliders.push(...(manifest.colliders || []));

  const apply = () => {
    const k = state.level;
    // closed shop: daylight only (about a quarter of the bake), lights on: the full bake
    for (const m of lit) m.lightMapIntensity = LM_BASE * (m.userData.lightMapGain ?? 1) * state.gain * (.26 + .74 * k);
    for (const m of emissive) {
      const on = m.userData.ramp ? .05 + .95 * k : 1;
      m.color.copy(m.userData.emissive).multiplyScalar(m.userData.intensity * on);
    }
  };
  apply();
  return {
    root, meshes, anchors, colliders, manifest, materials, lightMap,
    floor: meshes.find((o) => o.userData.bakedMaterial === "floor") || null,
    anchor: (name) => anchors.get(name)?.position.clone() || null,
    setLevel(k) { state.level = k; apply(); },
    setGain(g) { state.gain = g; apply(); },
    // the baked look for procedural fixtures (no lightmap UVs there): same textures on a regular material, lit by the probe + spots
    plainMaterial(name) {
      const key = "plain:" + name;
      if (materials.has(key)) return materials.get(key);
      const src = makeMaterial(name);
      const mat = new THREE.MeshStandardMaterial({ name: key, color: src.color.clone(), map: src.map, normalMap: src.normalMap, roughness: src.roughness, metalness: src.metalness, envMapIntensity: .8 });
      if (mat.normalMap) mat.normalScale.copy(src.normalScale);
      ctx.owned.push(mat);
      materials.set(key, mat);
      return mat;
    },
    getColliders: () => colliders.map(({ x0, z0, x1, z1, name }) => ({ x0, z0, x1, z1, name })),
    // dynamic objects pick up the shop's light from the environment: give every glossy material that had the daylight stand-in the probe
    setEnvironment(texture) { for (const m of lit) m.envMap = texture; }
  };
}

// One cube capture of the lit shop, prefiltered for image-based lighting: the ambient and reflections of every dynamic object (records,
// apps, props, characters) and the specular of the baked surfaces. About seven renders, once at load (no per-frame cost).
export function captureShopProbe(renderer, scene, position, { size = 128, hide = [] } = {}) {
  const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cubeCamera = new THREE.CubeCamera(.05, 40, cube);
  cubeCamera.position.copy(position);
  const was = hide.map((o) => o.visible);
  hide.forEach((o) => { o.visible = false; });
  const prevEnv = scene.environment;
  let texture = null;
  try {
    cubeCamera.update(renderer, scene);
    const pmrem = new THREE.PMREMGenerator(renderer);
    texture = pmrem.fromCubemap(cube.texture).texture;
    pmrem.dispose();
  } catch (error) { console.warn("Shop probe unavailable.", error); }
  finally { hide.forEach((o, i) => { o.visible = was[i]; }); cube.dispose(); scene.environment = prevEnv; }
  return texture;
}
