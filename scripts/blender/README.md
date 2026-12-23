# Baked shop: Blender pipeline

The static environment of the shop (room shell, ceiling tiles and timber beams, track rails and spots, fluorescent tubes, floor, back
window and street, crates and stands, storage boxes, LP ledges, counter and cash register, staff-picks wall, CD cube shelf, leather sofa
and rug, posters) and its outside (the painted-timber storefront with its fascia, awnings, frames and stall risers, the building's brick
facade, the pavement, kerb and road, the facades across the street, a plane tree and a lamp post: `exterior.py`) are built by code in
Blender, their lighting is baked with Cycles (the inside into one lightmap atlas, the outside, in daylight, into a second one) and the
result is exported for the site to `assets/shop/`. A third bake samples the light of the crates on a 3D grid (`volume.py`) for the
records standing in them. Everything dynamic, interactive or localized (records and their covers, filler sleeves, tabs and cards, apps,
the about corner, turntables, CV folder, contact cards, signs, the doors and their glass, passers-by and cars, characters) stays
procedural in `src/scene/` and is placed at the exported anchors.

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
3. `<blender python> scripts/blender/build_shop.py`: composes the shipped textures (`assets/shop/tex/`, the exterior ones in
   `exterior.py`), builds the scene, renders the sky (`tex/sky.webp`), unwraps the lightmap UVs of the inside and the outside, bakes both
   atlases and the light volume, denoises, encodes, exports `.cache/shop-raw.glb`, writes `assets/shop/shop.json` and `CREDITS.md`.
4. gltfpack: `assets/shop/shop.glb` (meshopt compression, quantised positions/normals, float UVs, node names and extras kept), then
   `shop.glb.gz` (phase 16, the copy the site loads where the browser can inflate it).

Phase 8 (the painted look, `docs/ART_DIRECTION.md` §10): every texture the build saves goes through `paint.py` (pure numpy):
`PRESETS` holds the per-texture painting (soft Kuwahara, hand wobble, brush dabs, warm / cool washes, soft posterisation), `NORMALS`
flattens the normal maps. `--stage textures` re-runs only this step (~50 s) and is enough to look at a texture change in the site (the
textures are loaded at runtime; only the bounce colours in the lightmap would lag until the next full bake). The sky (`exterior.py
render_sky`) is repainted the same way.

Phase 9 (§11) adds to `paintify`: `smear` (drags the grain along an axis into long strokes before the flatten: wood, bark), `stroke2`
(long soft dabs), `bevel` / `bevel_r` (a painted edge: warm highlight up-left of every drawn edge, cool crevice on the other side),
`warmcool` (warm lights / cool darks, relative to the luminance) and `sat`; the presets are flatter (stronger flatten, larger Kuwahara).

Phase 11 (§12, "pure painted background"): the shipped lightmaps are **painted** offline by `paint_light.py` (pure numpy): the
denoised bake is repainted in the atlas with the geometry of the exported raw GLB (every texel's world position, normal and grain
direction, rasterized from `TEXCOORD_1`), so every pattern is in world space and seamless across islands: edge-aware tonal masses, the
painter's ramp with hand-drawn band edges (folded in from the runtime), brush dabs along the grain, painted bounce (a voxel splat of the
sun patches), warm storefront light, darker and cooler junctions, wear (plaster mottling, grime at the skirting, floor dirt and scuffs) and
warm highlights on every convex hard edge of the furniture and joinery. The texels are stored / `headroom` (`shop.json lightmap.painted`);
the runtime only multiplies. `--stage paint` repaints the cached bake (`.cache/lightmap-denoised.npy`, `lightmap-ext-denoised.npy` or
`.exr`, `shop-raw.glb`) in under a minute; the full build calls it after the export. The light volume keeps its runtime ramp.

Phase 12 (§13): **real roundness**. `Builder.box` / `prism` route the materials in `bevel_mats` (inside: wood, dark wood, beige plastic;
outside: paints, frames, stone) through `shoplib.bevel_faces` (bmesh bevel, 1 or 2 segments, radius 22 % of the smallest dimension,
0.5-1.5 cm): the original faces keep flat normals and the round gets normals that start from the faces it joins (custom split normals,
stored in the corner attribute `cn` until the weld). Thin boards and small pieces round only the edges around their top faces;
`X.bevel = False` turns it off for a block (the upper facade windows); `B.jitter(pivot, yaw, lean, offset)` gives a few millimetres of
hand-built irregularity to the visual meshes (crates, storage boxes; colliders and anchors are built separately). Lightmap islands now
take the texel density of their largest face, so a rounded edge does not shrink its board's island. The palette was re-graded in
`paint_light.py RAMPS` (warm cream light, blue-green shade, violet corners) and the brick is a designed painted brick (`exterior.py`).

Phase 13 (§14): **painted planks**. `save(name, a, q, low, post=fn)` runs `post` on the texture after `paint.py` has painted it;
`build_shop.py painted_boards(srgb, boards, seed, gap, dark, joints, streak, checks)` lays each board in as its own stroke (tone and hue
per board, dry-brush streaks from `_streaks`, optional dry cracks) with wobbly darker gaps of varying width and pressure, a light lip on
one side and end joints. `wood`: 8 boards / m, gap 9 px of 1024, dark 0.72; `wood-dark`: 4 planks, gap 8 px, dark 0.62, cracks (its
source is rotated with `np.rot90` so the grain runs along u like the boards; `paint.py`'s `wood-dark` preset strokes along x). The gaps
are wider than real joints on purpose (the runtime painting filter erases thin dark lines at a distance). **Wear** (`paint_light.py`
step 7, on the cached lightmap bake, `--stage paint`): a worn path on the floor (door → counter, door → left wall: more scuffs, a little
lighter and greyer), a rubbed front edge and darker back / ends on the counter top (`room["counter"]` is the counter box from
`layout.js`), a knee-height rub on its front panel. **Brick** (`exterior.py`): a browner, less saturated terracotta wash with burnt
brown-violet patches, 60 % of the bricks drawn, each in one of four brick colours.

Phase 14 (§15): **a painted summer palette**. `save()` runs `palette(name, a)` after `post`: `PALETTE[name] = (hue shift deg,
saturation x, value x, drift)`, an HSV remap per material plus a slow warm / cool drift inside the surface (exterior textures too).
`paint_light.py RAMPS`: shade teal / blue-violet, half tones neutral cream, light cream-gold (no orange), warm-dark corners; the floor
path and counter wear a notch stronger. `wood` gaps 14 px, dark 0.62 (they read at mid distance). `exterior.py`: the facades across
the street get flower boxes, ivy, potted shrubs, awnings and lit ground-floor glass (`paint_clump`, `paint_flowers`), the back-window
view a green courtyard; `x-facades` now has a `-512` version (low tier: `save()` makes one when either side exceeds 512 px). `--stage
textures` also refreshes `shop.json`'s material table and low-tier texture list, so a texture change needs no re-bake.
`decor_sprites.py` (`npm run sprites:decor`): the cards' cream paper border is replaced by a warm brown hairline, the shade pulled
toward blue-violet (lossy alpha 70: the leaves' gaps now show).

Phase 15 (§16): **every surface repainted by brush strokes** (`brush.py`). `save()` now runs `PAINT.apply` (the phase-8 posterise /
Kuwahara pass), then `BRUSH.apply(name, a)`, then `post`, then `palette()`, then an optional down-size (`BRUSH.SAVE_SIZE`: the broad maps
plaster, leather, x-brick, floor and rug at 768 px), and the `-512` low-tier versions are saved 10 JPEG points lower. `brush_paint`
rebuilds the albedo with a gouache stroke synthesis: a blurred underpainting with warm / cool and value blotches, then 3 layers of
flat-brush strokes (big → small) on a jittered grid, oriented along the material's grain or along the reference's own edges where they
are coherent (structure tensor), each stroke in the reference colour pulled toward one of the material's 3-8 k-means colour families
(sometimes the neighbouring one: broken colour), with value and warm / cool jitter, soft width-scaled edges, a dry-brush bristle trail, a
slightly darker rim, and fading where it would cross an edge of the reference (so plank gaps, joints and the rug's border survive).
`lines` re-adds the reference's thin structural lines (brick bond, facade sills, pavement joints), wobbled like a hand-drawn line.
`paint_accents` places a few stains and scuffs per material; `painted_joints` (used by `x-pave`, 60 x 30 cm slabs, staggered) draws
the joints by hand with a lit lip and a tone per slab. Presets per material in `brush.PRESETS`; the seed is hashed from the texture
name (deterministic). Cost: `--stage textures` ~3 min. Budget after the pass: 2.27 MB medium / high, 1.38 MB low.

Phase 16 (§17): **WebP textures, a gzipped GLB, interior placeholders, a hand-drawn wobble.**
- Textures are saved as WebP (`TEX_EXT`), at a quality per file (`WEBP_Q`, 80-90) chosen to match the JPEG it replaces in PSNR against
  the painted array (`TEX_DUMP=<dir>` dumps the arrays), never below 80 (the rug's weave smoothed out at 62). The `-512` low-tier
  versions use their own entry (`webp_q(name + "-512", ...)`). Same look, 2.27 → 1.54 MB on medium / high, 1.38 → 0.94 MB on low.
  The sky is `tex/sky.webp`. Old `.jpg` files in `tex/` are removed by the textures step.
- `INTERIOR_TEXTURES` are also packed as 128 px tiles into `tex/interior-ph.webp` (6 columns, ~26 KB; `placeholder_manifest()` →
  `shop.json textures.placeholder`): the runtime draws the inside from these first and swaps the full maps in when they arrive
  (`src/scene/prefetch.js shopFiles` `deferred`). Normal and roughness maps start flat.
- `bake.mjs` gzips the packed GLB (`shop.glb.gz`, level 9, `shop.json glbGzip`: 518 → 291 KB; GitHub Pages does not compress `.glb`).
  The runtime inflates it with `DecompressionStream` and falls back to `shop.glb` without it. gltfpack now quantises positions on 16
  bits (`-vp 16`): it uses one grid for the whole scene, ~70 m wide with the street, and at 14 bits (~4 mm) the 2 mm gaps between a
  poster and its paper backing, or a flyer and the wall, survived or not depending on the scene's bounds (the wobble moved them: the
  paper covered the posters). 16 bits is ~1 mm, +29 KB gzipped. `npm run bake:shop -- --pack` re-packs the last export without Blender.
- `shoplib.hand_wobble(part, amp, wavelength, max_edge, seed, vertical)`: edges longer than `max_edge` are split (shared edges stay
  welded: one cache per vertex pair; UVs and normals interpolated) and every vertex is displaced by a sum of three slow sines, so long
  straight edges bend like a drawn line. Applied in `build_scene()` to the inside's wood, dark wood, pegboard, cardboard and black
  metal (4-6 mm, λ 2.6-3 m, split every 1.2-1.4 m), the storefront's frames, paint, stone and iron (4 mm, λ 3 m) and the facades
  across the street (2 cm, λ 4.5 m); not to the walls, floor and ceiling (their cells meet in T-junctions a wobble would open), nor to
  the colliders or anchors (the walk is unchanged). The vertical component fades to 0 within 6 cm of the floor (feet stay on the
  ground); `pins` keep what touches a wall or the ceiling on it (within 1.5 cm, only the wobble along the plane). Inside, `axes=(0, 1, 0)`
  (up and down only: no face moves toward the camera through the runtime labels, cards and covers in front of it) and `calm=` the four
  walls (no wobble within 10 cm of a wall, full from 25 cm: wall runs, ledges, frames, racks). `SHOP_WOBBLE=0`
  builds without it. Cost: 3,007 vertices, 24.9k → 29.6k triangles in the GLB (+42 KB gzipped; splitting every 0.3 m doubled the
  triangles and cost +108 KB), and a full re-bake (the lightmaps follow the new geometry: ~18 min on 4 cores).

Options of `build_shop.py` (after `--`): `--lightmap 2048|1024` (the interior atlas; the exterior one is half of it unless
`--lightmap-ext N`), `--samples N` (bake samples; the exterior and the volume take 2/3 of it unless `--volume-samples N`),
`--stage textures|paint|preview|scene|glb|all` (`scene` builds the scene and logs the triangles per object; `glb` also unwraps and exports
`.cache/shop-test.glb`, to measure the GLB size of a geometry change without baking), `--preview home,counter,left,right,back,front,intro,street` (Cycles renders of those views into
`.cache/preview-*.png`, for look development).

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
| Exterior | its own atlas, 1024² (512² derived for the low tier), concave packing, 64 samples, sun + sky; `srgb(irradiance / scale)`, own scale |
| Light volume | 124 x 17 x 87 points (6 cm), two sets (+z / -z faces), 64 samples, holes filled, WebP q88 (`light-volume.webp`, 78 KB) |
| Time | draft 1K / 32 samples ≈ 2.5 min; full 2K / 96 samples: interior bake 747 s, exterior 60 s, volume 58 s, whole build 908 s (≈ 15 min; bake log: `shop.json` → `bake`) |

Lights in the bake (phase 9, warm summer late afternoon): a low sun along `lighting.js DAY_SUN` (`SUN_DIR` in `export_layout.mjs`,
~16° above the horizon, `SUN_COLOR` linear (1, .7, .42) ≈ #ffdbad, `SUN_ENERGY` 28, angle 1.6°), Blender's physical sky (multiple
scattering, no sun disc; its strength is set so the sky's mean radiance is ~0.75) multiplied by `SKY_TINT` (.62, .66, 1: a violet-blue
fill), the track spots of `layout.js TRACKS` (warm 2900 K, 55 W: dimmed, the sun leads), the emissive tubes (2.2), the target neon, a
stand-in for the SIDE A sign's glow and the street plane behind the back window (emissive). The sun is no longer light-linked: it lights
the outside AND comes in through the storefront (window-and-mullion patches down both aisles, the awnings cut the top of the beams).
The facades across the street are unlit (pre-shaded, tinted cool: `emissive` (.86, .84, 1)) and are hidden from the render during the
bake (`hide_render` on the FAR collection, restored before the export): even with `visible_shadow` off they shaded the storefront.
Bake-only stand-ins (record stacks in every crate column, the hi-fi tower) put the shadows of the runtime objects into the bake without
being exported; phase 9b adds bake-only leaf casters at the paper cutouts' places (the flower boxes on the storefront sills and the
hanging plants inside, `src/scene/greenery.js`): their shadows break the sun's window patches into dappled light. Phase 10
moved the hanging plants (three, by the storefront) and moved their casters in `build_shop.py` to match; the committed lightmaps were not
re-baked, so their dapples still sit at the phase-9 places until the next `npm run bake:shop`. Gains in `shop.json`:
lightmap `gain` .9 (was 1.7), exterior `gain` .5 (the sun doubled the exterior scale), ceiling `lightMapGain` .72, plaster 1.05 (nothing
clips); the runtime cel ramp (`shop.js PAINT_LIGHT`) does the rest.

The display sky (`tex/sky.webp`, 2048 x 1024; `sky.jpg` before phase 16) is painted, not rendered: `paint.painted_sky(W, H, sun_dir)` draws a clear summer blue
with a narrow warm cream band at the horizon toward the sun, the sun's glow, thin strata and 13 white cumulus (a height field of sphere
billows, three cel tones from cream-white to lavender-grey + a backlit rim, haze near the horizon), then paints it like the textures. The physical sky render (`.cache/sky.exr`) is kept only to set the world strength.
At runtime the panorama is the sky of the low tier (and the image seen through the back window); medium and high draw the same recipe
with a shader (`src/scene/sky.js`, sun azimuth from `shop.json sky.sunDir`), crisp at any resolution.

Paper-cutout decor (phase 9b): `scripts/blender/decor_sprites.py` (`npm run sprites:decor`, system `python3` with numpy + Pillow, no
Blender, ~15 s) paints the greenery and small life of `src/scene/greenery.js` (plants, ivy, flower boxes and clumps, a bench, tree crowns
and street trees, a bird, butterflies, a soft shadow blob) as gouache shapes with a cream paper edge, packs them into
`assets/sprites/decor/decor.webp` (2048 x 1728, ~215 KB), `decor-1k.webp` (low tier, ~125 KB) and `decor.json` (frame rects and pivots). Drawn in
code, deterministic, no external image.

Draft caveat: `-- --lightmap 1024 --samples 32` writes only `lightmap-1k.webp`; medium / high load `lightmap-2k.webp`, so to look at a
draft in the browser copy the 1k file over the 2k one (and re-run the full bake before committing).

### The outside (`exterior.py`)

Painted-timber shopfront in bottle green (pilasters on stone bases, panelled stall risers, frames with mullions and transom lights, a
moulded fascia and cornice on console brackets), green-and-cream canvas awnings on iron arms over both windows, the building in brick
(upper floors with recessed windows, stone sills and guard rails; the neighbours' doors and windows), concrete-slab pavement, a granite
kerb, asphalt with a centre line, the far pavement and a row of 6 m facade modules across the street (one drawn atlas: brick, cream and
ochre render, grey stone; shutters, balcony rails, ground-floor shops without lettering), a plane tree in a cast-iron grate, a lamp post.
The fascia's lettering is painted at runtime on the `x_sign` quad (`shop.js drawFascia`, the site's display face): no text is baked.
Exterior materials are named `x_*` and carry `lightmap: "ext"` in `shop.json`.

### The light volume (`volume.py`)

The records and filler sleeves are dynamic (instanced) and have no lightmap texels. The build bakes DIFFUSE irradiance on invisible
vertical slices over the crates (a 6 cm grid: 124 x 17 x 87 points over the island and both wall runs, two sets: faces looking toward the
entrance and toward the back, tilted up like the leaning sleeves) with the record-stack stand-ins hidden, so it holds the crate walls'
shadow, the depth in the crate and the spots' pools. Texels inside geometry are filled from their neighbours; the atlas is written as
`light-volume.webp`, encoded like the lightmap. The runtime turns it into two 3D textures (`shop.js decodeVolume`) and
`patchVolumeMaterial` makes the sleeves' and the project records' diffuse light come from it (plus a crevice term: a sleeve pressed in a
stack only shows the top of its faces); no extra draw, no shadow map.

## What the GLB contains (the runtime contract)

* One mesh per material (`shop_static`: 17 lightmapped primitives with `TEXCOORD_1`; `shop_exterior`: the `x_*` primitives on the
  exterior atlas; plus unlit `tube`, `lens`, `street`, `neon_*`, `x_facades`).
  Material names map to `shop.json → materials` (textures, roughness...); `src/scene/shop.js` builds the three.js materials.
* `decor` / `poster` quads (face-out LPs, posters) carry atlas-coded UVs (`u = cell index + u`): the runtime paints them with the
  original artwork atlases of `src/scene/artwork.js`, so no artwork is baked into a file.
* Empties `anchor:<name>` (glTF extras `{ anchor, scale? }`): `home-camera`, `probe`, `shopkeeper`, `customer-a`, `customer-b`, `counter`,
  `register`, `turntable`, `turntable-2`, `apps-rack`, `about`, `neon-sign`, `target-neon`, `back-window`, `crate-<row>-<i>` (front record
  slot of each category crate), `plant-*` (with `scale`), `fascia`, `street-lamp`, `tree`.
* Empties `collider:<name>` (extras `{ collider, x0, z0, x1, z1 }`, world metres): walls, island, wall runs, CD shelf, counter + the area
  behind it, sofa, apps rack, about corner, window display, floor lamp, hi-fi tower, plants. `world.getColliders()` returns them.

Changing the layout: edit `src/scene/layout.js`, re-run `npm run bake:shop`, commit `assets/shop/`. The procedural builders read the same
file, so dynamic objects keep matching the baked furniture.

Note (phase 7): the back-window backdrop baked here is replaced at runtime by an interior-mapped courtyard (`src/scene/courtyard.js`); the `street` texture now only feeds the bake.
