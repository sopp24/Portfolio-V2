// One command for the baked shop (docs: scripts/blender/README.md):
//   npm run bake:shop                       full build: layout, textures, scene, 2K lightmap bake, GLB export + gltfpack
//   npm run bake:shop -- --lightmap 1024 --samples 32      quick draft bake
// BLENDER_PY = the Python that has the `bpy` module (default scripts/blender/.venv/bin/python).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const py = process.env.BLENDER_PY || path.join(here, ".venv", "bin", "python");
if (!existsSync(py)) {
  console.error(`No Blender Python at ${py}: create the venv (scripts/blender/README.md) or set BLENDER_PY.`);
  process.exit(1);
}
const run = (cmd, args) => {
  console.log("$", cmd, args.join(" "));
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status || 1);
};
const extra = process.argv.slice(2);
run(process.execPath, [path.join(here, "export_layout.mjs")]);
run("python3", [path.join(here, "fetch_textures.py")]);
run(py, [path.join(here, "build_shop.py"), "--", ...extra]);
// meshopt compression + quantised positions/normals; float UVs (the lightmap and the atlas-coded cover UVs need them), names and extras kept
run(process.execPath, [path.join(root, "node_modules", "gltfpack", "cli.js"), "-i", path.join(here, ".cache", "shop-raw.glb"), "-o", path.join(root, "assets", "shop", "shop.glb"),
  "-cc", "-kn", "-km", "-ke", "-kv", "-vtf"]);
gzipGlb();

// Phase 16: the GLB is also shipped gzipped (meshopt's -cc output is made to be compressed again: 454 -> 220 KB). GitHub Pages does not
// compress model/gltf-binary, so the browser inflates it itself (shop.js: DecompressionStream; browsers without it load shop.glb).
function gzipGlb() {
  const dir = path.join(root, "assets", "shop");
  const glb = readFileSync(path.join(dir, "shop.glb"));
  writeFileSync(path.join(dir, "shop.glb.gz"), gzipSync(glb, { level: 9 }));
  const manifestPath = path.join(dir, "shop.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.glbGzip = "shop.glb.gz";
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
  console.log(`shop.glb ${(glb.length / 1024).toFixed(0)} KB, gzipped ${(readFileSync(path.join(dir, "shop.glb.gz")).length / 1024).toFixed(0)} KB`);
}
