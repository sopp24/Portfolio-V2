// One command for the baked shop (docs: scripts/blender/README.md):
//   npm run bake:shop                       full build: layout, textures, scene, 2K lightmap bake, GLB export + gltfpack
//   npm run bake:shop -- --lightmap 1024 --samples 32      quick draft bake
// BLENDER_PY = the Python that has the `bpy` module (default scripts/blender/.venv/bin/python).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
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
