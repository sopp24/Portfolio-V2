// Entry bundled by scripts/vendor.mjs into vendor/three-addons.min.js.
// Only the add-ons the store actually uses are exported, keeping the payload small.
const J = "../node_modules/three/examples/jsm/";
export { EffectComposer } from "../node_modules/three/examples/jsm/postprocessing/EffectComposer.js";
export { RenderPass } from "../node_modules/three/examples/jsm/postprocessing/RenderPass.js";
export { ShaderPass } from "../node_modules/three/examples/jsm/postprocessing/ShaderPass.js";
export { UnrealBloomPass } from "../node_modules/three/examples/jsm/postprocessing/UnrealBloomPass.js";
export { GTAOPass } from "../node_modules/three/examples/jsm/postprocessing/GTAOPass.js";
export { OutputPass } from "../node_modules/three/examples/jsm/postprocessing/OutputPass.js";
export { SMAAPass } from "../node_modules/three/examples/jsm/postprocessing/SMAAPass.js";
export { BokehPass } from "../node_modules/three/examples/jsm/postprocessing/BokehPass.js";
export { mergeGeometries } from "../node_modules/three/examples/jsm/utils/BufferGeometryUtils.js";
export { RectAreaLightUniformsLib } from "../node_modules/three/examples/jsm/lights/RectAreaLightUniformsLib.js";
export { RoundedBoxGeometry } from "../node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js";
// baked shop (assets/shop/shop.glb, docs/ARCHITECTURE.md): glTF loader + the meshopt decoder (EXT_meshopt_compression, written by gltfpack)
export { GLTFLoader } from "../node_modules/three/examples/jsm/loaders/GLTFLoader.js";
export { MeshoptDecoder } from "../node_modules/three/examples/jsm/libs/meshopt_decoder.module.js";
