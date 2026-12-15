// Entry bundled by scripts/vendor.mjs into vendor/three-addons.min.js.
// Only the add-ons the store actually uses are exported, keeping the payload small. Phase 10: the high tier's passes (GTAO, depth of
// field, SMAA) moved to scripts/addons-extra-entry.js (loaded on demand), and the unused OutputPass and RectAreaLightUniformsLib (its
// lookup tables alone were 240 KB) are gone: 436 KB -> ~95 KB.
const J = "../node_modules/three/examples/jsm/";
export { EffectComposer } from "../node_modules/three/examples/jsm/postprocessing/EffectComposer.js";
export { RenderPass } from "../node_modules/three/examples/jsm/postprocessing/RenderPass.js";
export { ShaderPass } from "../node_modules/three/examples/jsm/postprocessing/ShaderPass.js";
export { UnrealBloomPass } from "../node_modules/three/examples/jsm/postprocessing/UnrealBloomPass.js";
export { mergeGeometries } from "../node_modules/three/examples/jsm/utils/BufferGeometryUtils.js";
export { RoundedBoxGeometry } from "../node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js";
// baked shop (assets/shop/shop.glb, docs/ARCHITECTURE.md): glTF loader + the meshopt decoder (EXT_meshopt_compression, written by gltfpack)
export { GLTFLoader } from "../node_modules/three/examples/jsm/loaders/GLTFLoader.js";
export { MeshoptDecoder } from "../node_modules/three/examples/jsm/libs/meshopt_decoder.module.js";
