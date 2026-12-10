# Baked shop: Blender pipeline

The static environment of the shop (room shell, ceiling tiles and timber beams, track rails and spots, fluorescent tubes, floor, back
window and street, crates and stands, storage boxes, LP ledges, counter and cash register, staff-picks wall, CD cube shelf, leather sofa
and rug, posters) is built by code in Blender, its lighting is baked into a lightmap atlas with Cycles, and the result is exported for the
site to `assets/shop/`. Everything dynamic, interactive or localized (records and their covers, filler sleeves, tabs and cards, apps, the
about corner, turntables, CV folder, contact cards, signs, characters) stays procedural in `src/scene/` and is placed at the exported anchors.

## One command

```bash
npm install                      # gltfpack (devDependency) for the final compression
npm run bake:shop                # layout -> textures -> scene -> 2K bake + denoise -> GLB -> gltfpack
npm run bake:shop -- --lightmap 1024 --samples 32       # quick draft (about 2.5 min)
```

`scripts/blender/bake.mjs` runs, in order:

1. `node scripts/blender/export_layout.mjs`: writes `.cache/layout.json` from `src/scene/layout.js` (the single source of truth for every
   coordinate) and the island plan computed from `src/data/projects.js` (`planIsland`, shared with `shopfit.js`).
2. `python3 scripts/blender/fetch_textures.py`: downloads the CC0 source textures from Poly Haven into `.cache/polyhaven/` (skipped
   when already there; plain Python, standard library only).
3. `<blender python> scripts/blender/build_shop.py`: composes the shipped textures (`assets/shop/tex/`), builds the scene, unwraps the
   lightmap UVs, bakes, denoises, encodes the lightmaps, exports `.cache/shop-raw.glb`, writes `assets/shop/shop.json` and `CREDITS.md`.
4. gltfpack: `assets/shop/shop.glb` (meshopt compression, quantised positions/normals, float UVs, node names and extras kept).

Options of `build_shop.py` (after `--`): `--lightmap 2048|1024`, `--samples N` (bake samples), `--stage textures|preview|all`,
`--preview home,counter,left,right,back,front` (Cycles renders of those views into `.cache/preview-*.png`, for look development).

The build is deterministic: fixed seeds for every random choice and for Cycles; same inputs, same outputs (up to the denoiser's float noise).

## Blender Python (the `bpy` module)

The pipeline uses Blender as a Python module (no Blender install, no GUI). Tested with **bpy 5.3.0** on Python 3.13:

```bash
python3.13 -m venv scripts/blender/.venv
scripts/blender/.venv/bin/pip install bpy==5.3.0      # ~400 MB wheel (Linux x86_64 / macOS / Windows)
```

`bake.mjs` uses `scripts/blender/.venv/bin/python` by default; set `BLENDER_PY=/path/to/python` to use another one. bpy wheels exist only
for the Python version Blender itself ships with (3.13 for bpy 5.x). Rendering runs headless on the CPU (Cycles); the denoiser is OIDN
through the compositor's Denoise node, forced to the CPU device (a GPU compositor would need EGL).

## Bake settings and cost (4 CPU cores)

| Setting | Value |
| --- | --- |
| Engine | Cycles, CPU, light tree, 6 bounces (4 diffuse), indirect clamp 6 |
| Bake | DIFFUSE, direct + indirect, no colour: the lightmap stores irradiance; albedo comes from the runtime textures |
| Lightmap | one atlas, 2048² (1024² derived for the low tier), smart-project UVs, texel density scaled per face (big surfaces get the texels, board edges 0.35×, small faces 0.55×, the ceiling 0.6×), 8 px margin |
| Samples | 96 (shipped bake) / 32 (draft), then OIDN with the baked normals as guide |
| Encoding | `srgb(irradiance / scale)` in WebP (q92); `scale` (99.6th percentile) goes to `shop.json`; the runtime sets `lightMapIntensity = π·scale` |
| Time | draft 1K / 32 samples ≈ 1-2.5 min; full 2K / 96 samples: bake 625 s, whole build 645 s (bake log: `shop.json` → `bake`) |

Lights in the bake: the track spots of `layout.js TRACKS` (warm 2900 K spot lights), the emissive tubes, the target neon, a stand-in for
the SIDE A sign's glow, the street plane behind the back window (emissive) and a sky world lighting the storefront. Bake-only stand-ins
(record stacks in every crate column, the hi-fi tower) put the shadows of the runtime objects into the bake without being exported.

## What the GLB contains (the runtime contract)

* One mesh per material (`shop_static`: 17 lightmapped primitives with `TEXCOORD_1`; plus unlit `tube`, `lens`, `street`, `neon_*`).
  Material names map to `shop.json → materials` (textures, roughness...); `src/scene/shop.js` builds the three.js materials.
* `decor` / `poster` quads (face-out LPs, posters) carry atlas-coded UVs (`u = cell index + u`): the runtime paints them with the
  original artwork atlases of `src/scene/artwork.js`, so no artwork is baked into a file.
* Empties `anchor:<name>` (glTF extras `{ anchor, scale? }`): `home-camera`, `probe`, `shopkeeper`, `customer-a`, `customer-b`, `counter`,
  `register`, `turntable`, `turntable-2`, `apps-rack`, `about`, `neon-sign`, `target-neon`, `back-window`, `crate-<row>-<i>` (front record
  slot of each category crate), `plant-*` (with `scale`).
* Empties `collider:<name>` (extras `{ collider, x0, z0, x1, z1 }`, world metres): walls, island, wall runs, CD shelf, counter + the area
  behind it, sofa, apps rack, about corner, window display, floor lamp, hi-fi tower, plants. `world.getColliders()` returns them.

Changing the layout: edit `src/scene/layout.js`, re-run `npm run bake:shop`, commit `assets/shop/`. The procedural builders read the same
file, so dynamic objects keep matching the baked furniture.
