// Entry bundled by scripts/vendor.mjs into vendor/three-addons-extra.min.js (load diet): the post passes only the high tier uses
// (GTAO ambient occlusion, depth of field). src/scene/postfx.js imports this bundle on demand (loadExtraPasses), so the
// medium and low tiers never download it. "three" stays external (the page's import map); the few add-on helpers these passes share
// with the main bundle (Pass, FullScreenQuad, CopyShader) are duplicated here, a few KB.
export { GTAOPass } from "../node_modules/three/examples/jsm/postprocessing/GTAOPass.js";
export { BokehPass } from "../node_modules/three/examples/jsm/postprocessing/BokehPass.js";
