# Architecture

Adam Soppelsa — Projects Store is a static site: HTML + ES modules + one canvas. There is no bundler in the runtime path. GitHub Pages serves the repository files as they are; an optional Cloudflare Worker (`worker/`) is the only server-side piece.

The visual brief lives in [ART_DIRECTION.md](ART_DIRECTION.md), phase by phase: since phase 8 the shop is a hand-painted animated-film set in real 3D (painted decor, ink lines, paper cutouts) on a summer afternoon; its §1 to §5 (the phase-1 "game hub by day") only survive in the palette tokens and the type system. This file describes how the code delivers it.

## 1. Technology decisions

| Decision | Why | Trade-off |
| --- | --- | --- |
| **No-build static ES modules** (`index.html` + import map → `src/main.js`) | Works on GitHub Pages from a sub-path with no toolchain; every file stays readable; a failed deploy cannot be caused by a bundler. | No tree-shaking of our own code (≈ 0.5 MB of source, served uncompressed-friendly text), no TypeScript. |
| **Three.js r187, vendored** in `vendor/three.module.min.js` + `vendor/three-addons.min.js` (+ `three-addons-extra.min.js`, on demand), produced by `npm run vendor` (`scripts/vendor.mjs`, esbuild) | No CDN dependency at runtime, exact version pinned. three.js itself is **tree-shaken** to the exports the site uses (`scripts/three-usage.mjs` scans `src/`, `tests/visual/`, `scripts/` and the add-on bundles: 136 names, 731 → 627 KB); `npm run check` (g) fails if code starts using a class the bundle lacks. Add-ons: `scripts/addons-entry.js` (EffectComposer, RenderPass, ShaderPass, UnrealBloomPass, mergeGeometries, RoundedBoxGeometry, GLTFLoader + MeshoptDecoder) and, for the high tier only, `scripts/addons-extra-entry.js` (GTAO, Bokeh), fetched by `postfx.js` when a tier needs them. The import map maps `three` and `three-addons`. | Upgrading three, or using a three.js class for the first time, means re-running `npm run vendor` (check says so) and re-testing. |
| **Plain Three.js, not React / react-three-fiber** | Smaller payload and faster start (no React runtime, no reconciler); we own the render loop, which matters for the adaptive quality governor, post-processing order and the camera rules (walking on desktop, a fixed view on touch); the UI is ordinary DOM. | More imperative code than R3F. |
| **A Blender-built, light-baked environment + procedural dynamic objects** | The static shop (shell, ceiling, track lighting, crates and stands, ledges, counter, shelves, sofa, back window) and its outside (storefront, facade, pavement, street) are modelled by code in Blender (`scripts/blender/`, `npm run bake:shop`), their lighting baked by Cycles into an interior and a daylight exterior lightmap atlas (+ a light volume for the records in the crates), exported as a meshopt-compressed GLB + WebP lightmaps + CC0 tiling textures (`assets/shop/`, ≈ 3.5 MB on medium / high, ≈ 1.6 MB on low). Global illumination, soft shadows and AO come for free at runtime; the static scene is ~20 draw calls. Everything dynamic, interactive or localized (records and covers, apps, signs, tabs, turntables, characters, posters' art) stays procedural and is placed at the GLB's anchors. The only other binary assets are the fonts (≈ 230 KB) and the baked characters (`assets/characters/`, see `docs/CHARACTERS.md`). | Changing the static layout means re-running the bake (≈ 15 min for the 2K + exterior atlases and the volume on 4 CPU cores); the bake is lit for the shop's own lights (the "lights off" state only dims it). |
| **Web Audio synthesis** for SFX/ambience (`src/audio/`) | No audio files to license or download. | Sounds are synthetic; a listening pass by a human is still needed. |
| **YouTube IFrame API** for the music | Official, no re-hosting. | Needs a visible 200×200 player; random start is best-effort (see `src/audio/README.md`). |
| **Cloudflare Worker proxy** for the AI | The provider key can never be in a public static site. | An external account and a key are required for a real AI (see `docs/BACKEND.md`). |

### The baked shop (`assets/shop/`, `src/scene/shop.js`)

1. `src/scene/layout.js` is still the contract: the Blender build reads it (through `scripts/blender/export_layout.mjs`), so the baked
   furniture and the procedural objects agree on every coordinate. Changing the layout = edit `layout.js`, `npm run bake:shop`, commit `assets/shop/`.
2. `shop.js` loads `shop.json` + `shop.glb` (gzipped since phase 16, see 8; GLTFLoader + MeshoptDecoder, vendored in `scripts/addons-entry.js`), builds one
   `MeshStandardMaterial` per baked material (CC0 textures, the lightmap on `uv1` with `lightMapIntensity = π·scale`), and exposes the
   anchors (`anchor:<name>` empties) and the walking colliders (`collider:<name>`; `world.getColliders()`).
3. Lightmapped materials take their diffuse light from the lightmap only: a small shader patch drops the image-based diffuse and the
   real-time lights' diffuse (both are in the bake) and keeps their specular, so the track spots still glint on the sealed floor tiles.
4. With `ctx.baked` set, `room.js`, `shopfit.js`, `furniture.js`, `props.js` and `details.js` skip the parts the GLB provides and build only
   the dynamic / interactive / localized objects (the doors and glass of the storefront, the OPEN / CLOSED card, passers-by and cars
   outside). `?procedural=1`, or a failed load, builds the old procedural shop instead.
5. The cover and poster quads of the GLB carry atlas-coded UVs and are painted with the runtime artwork atlases (`artwork.js`): no artwork
   is baked into a file; the fascia's lettering is drawn at runtime too (`shop.js drawFascia`). Licences and sources:
   `assets/shop/CREDITS.md`. Pipeline: `scripts/blender/README.md`.
6. The outside (storefront, facade, pavement, street, tree, lamp post) is in the same GLB on a second lightmap, baked in daylight (sun +
   physical sky; `lightmap-ext.webp`, materials `x_*` with `lightmap: "ext"`). It is not dimmed with the shop lights; seen from inside it
   is lifted (`setInside`, driven by world.js's eye adaptation) so the street reads as daylight. Exterior surfaces reflect the daylight
   environment, not the shop probe, and the shadowless real-time sun only glints where the bake says the sun reaches.
7. The light volume (`light-volume.webp`, `shop.json → volume`): the crates' baked light on a 3D grid (two 3D textures, faces toward the
   entrance / the back). `patchVolumeMaterial` makes the filler sleeves (per-instance "exposed" flags) and the project records standing in
   the crates take their diffuse light from it, with a crevice term; outside the grid (a record carried to the camera) the material falls
   back to the probe and the spots. Same draws, no shadow maps.
8. Loading (phases 16 and 23; `docs/PERFORMANCE.md` "Loading, phase 16", "Loading, phase 23"). `index.html` preloads `shop.json` and
   `decor.json` first, then the module graph; over HTTP/1.1 (the navigation's `nextHopProtocol`) it also preloads `shop.glb.gz` between
   the app's modules and the 3D engine's. `src/scene/prefetch.js` (run by `main.js`) reads the manifest once (`shopManifest()`, shared
   with `shop.js`) and, as soon as three.js has arrived, requests the tier's files with `fetch()` in two waves: the GLB (`glbUrl`:
   `shop.glb.gz` where `DecompressionStream` exists, `shop.glb` otherwise) and the two lightmaps; once the GLB is in, the light volume,
   the sky, the street's textures, the interior placeholder sheet and the paper decor's atlas. `fetchBakedShop` resolves with the first
   wave (the build starts); the second wave's texture objects already exist and are filled as their images are decoded (`onTexture`:
   `world.js` uploads each in its own task; `texturesReady` gates the first frame). Before the first frame `world.js` compiles the
   programs of what the intro shot draws and uploads the textures not yet on the GPU (the warm-up for GPUs without parallel compile).
   `shop.js` takes each response over once (`takeEarly`: whoever asks first makes the request) and decodes the images off the main thread
   (`createImageBitmap`, an `<img>` where it is missing). The interior's maps (`shopFiles().deferred`) start as 128 px tiles of
   `tex/interior-ph.webp` (normal / roughness maps flat) and are swapped into the same texture objects when the full WebP files arrive
   (`loadDeferredTextures` → `deferredSwaps`: `world.js` applies one per idle task with its upload, the frame governor skipping the
   frames after each; all at once in `?capture=1`). While the shop's files are still on their way, `world.js` uploads
   the textures that already exist (`preuploadWhile`). Each build step sets a `world:<step>` performance mark; `intro:ready` marks the
   moment the 3D shop can be entered.

## 2. Module map

| Path | Responsibility |
| --- | --- |
| `index.html`, `styles/app.css` | Document shell, import map, meta (description, OG, `assistant-endpoint`), accessible 2D fallback markup, all overlay UI styling (tokens on `:root`, see §2.1). |
| `assets/fonts/` | `fonts.css` (the only `@font-face` file) plus the 11 vendored woff2 files and the three `OFL-*.txt` licences (see §2.1). |
| `src/main.js` | Entry. Starts `src/scene/prefetch.js prefetchShop()` (the artwork fonts at once, then the tier's shop files and the decor atlas once the three.js module has arrived; the loaders take the responses over or find them in the memory cache), then imports `src/app.js` dynamically. |
| `src/scene/prefetch.js` | `shopManifest()` (one shared fetch of `shop.json`), `shopFiles(manifest, low)` (the baked shop's file list for a tier, shared with `shop.js`: critical, `deferred` interior maps and their `placeholder` sheet), `glbUrl()` (the gzipped GLB where `DecompressionStream` exists), `takeEarly(url)` (hands a prefetched response over, once), `DEFERRED_TEXTURES`, `prefetchShop()` (skipped for `?procedural` and the 2D mode). Imports only `quality.js`. |
| `src/app.js` | Orchestrator: boots the world, wires UI ↔ world ↔ audio ↔ AI, intro/loading states, first-visit memory, language, mode switching (3D / 2D). Phase 15: the intro is shown (pending) while the world is built; an Enter pressed then is queued (`pendingEntry`) and replayed when the world is ready; the 2D collection opened during the load returns to the pending intro (`loading3d`). `src/ui/intro.js` has the matching states: `backdrop()`, `queue()`, `ready()`, `show({ pending })`. |
| `src/core/i18n.js`, `src/core/storage.js` | UI strings (FR/EN) and language helper; safe `localStorage` wrapper (private-mode safe). |
| `src/ui/*` | DOM only: `dom` (helpers: `$`, `h`, `ico`, focus trap, clock), `intro` (closed/open screen, entry with/without sound, returning-visitor shortcut), `header` (Esc / mobile menu drawer), `hud` (hover label, keycap hint chips, status chip, touch buttons), `record-dock` (flip / open / details / put back), `panels` (project liner notes, about, contact, CV, app panel), `assistant` (chat), `directory2d` (accessible 2D collection), `radio` (the visible YouTube player card), `toast`, `stats` (the `?stats=1` overlay: fps, 1 % low, frame / CPU ms, tier, render scale, draws, triangles, GPU, copyable one-line report; imported only when the parameter is present, see `PERFORMANCE.md`). |
| `src/scene/world.js` | `createWorld()`: renderer, assembly, intro/outro camera choreography, render loop, quality governor, event emitter, public API. Phase 12: the governor turns the painting filter off first (`effectOn` / `disableEffect` / `enableEffect`), `stats().paint` reports it. Phase 13: the auto-upgrade (`upgrade.js` decisions; `switchTier` preloads high's passes, waits for a still camera and renders the new tier's first frame in the same task), `stats().auto`; the render body is `tick()`. Phase 15 (`docs/PERFORMANCE.md`): the intro jobs run in idle tasks after the first frame (full-size material textures, the shop probe, the shader programs where there is no parallel compile); the cast is built just after the intro is ready (`loadPeople`). |
| `src/scene/upgrade.js` | Phase 13, pure logic (unit-tested in `tests/upgrade.test.mjs`): the auto-upgrade from medium to high. Refresh rate and 1 % low from frame times, a stable 9 s baseline, a 7 s trial after a 2 s warm-up, keep / revert verdicts, who may try (manual tier, saving hints, low battery, a recent failure) and the per-device record (`localStorage` `store.autoTier`, try/catch). `quality.js detectTier` starts on high when the record says so. |
| `src/scene/shop.js` | The baked shop: loads `assets/shop/` (GLB, interior + exterior lightmaps, light volume, sky, textures, manifest), lightmapped materials, the fascia lettering, anchors, colliders, the lights-on ramp of the bake and the street's eye adaptation, the light-volume shader patch for records and sleeves (`patchVolumeMaterial`), the shop probe capture (`createShopProbeCapture`, one cube face per step, run in idle tasks by `world.js`). Images are decoded off the main thread (`decodeImage`: `createImageBitmap`); the interior's maps start as 128 px placeholders and `deferredSwaps` puts the full maps in place, one per idle task. Phase 14: `fetchBakedShop` is started by world.js before its CPU-bound setup and its result passed to `loadBakedShop`; phase 23: it resolves with the first wave (GLB, lightmaps), the second wave's textures (`createVolumeTextures` / `fillVolume`, `shopTexture` / `fillTexture`, `fillPlaceholders`) are filled in place as they arrive (`onTexture`, `texturesReady`); `DEFERRED_TEXTURES` / `loadShopTexture` for textures of meshes hidden from the start. Phase 11: the shipped lightmaps are painted offline (`scripts/blender/paint_light.py`); when `shop.json` marks them `painted`, the lightmapped materials only multiply the texel (no runtime cel ramp). Phase 12: a painted diagonal glint on baked glass (`GLASS_GLINT`, mirror reflection turned down) and a gentle, unbanded ramp for the light volume (`PAINT_LIGHT.volume`) so moving sleeves and cards never step between bands. |
| `src/scene/layout.js` | Single source of truth for geometry: room, camera, the owner's-plans floor plan (`CRATE`, `ISLAND` head rows + tail, `WALL_UNIT` / `WALL_RUNS`, `LEDGE`, `CD_RACK`, `BACK_WINDOW`, `NEON_SIGN`, `CEILING`), counter, shopkeeper, sun direction, floor-AO footprints. See §5.1. |
| `src/scene/shopfit.js` | The owner's-plans shop fit: white crates on blue racks, the central island (two rows of category crates holding the project records at its front end, filler crates behind), the two wall runs with their LP ledges, gold records and vinyl clocks, hand-lettered category cards and divider tabs. All tabs, cards, gold records, clocks and stored-record strips are cells of ONE localized atlas (one material, one draw); coloured tape strips share one palette material. **Baked shop:** the crates, stands, storage boxes and ledge boards come from the GLB; this file keeps the records, filler sleeves, tabs, cards, face-out covers of the procedural fallback, gold records and clocks. |
| `src/scene/room.js` | Floor (grey patterned tiles, baked AO), sponge-painted walls (one mural per wall with the racks' and ledges' shade baked in), coffered ceiling (deep-blue recesses, sky-blue beams, fluorescent tubes), the blue gridded back window, storefront, animated doors, open/closed card, exterior facade/street/sky. **Baked shop:** only the glass, the animated doors (green paint, brass), the open/closed card, a chalkboard A-frame, the sky dome (the bake's panorama on low, the procedural painted sky of `sky.js` on medium / high, `setSkyQuality`), passers-by and cars (`makeCar`) are built here; the storefront joinery and the street are in the GLB. The procedural-only builders (floor AO, murals, coffers, back window, exterior) live in `room-procedural.js`, imported by `world.js` only when the baked shop is not used. |
| `src/scene/sky.js` | Phase 10: the painted sky as a shader on the dome (`createSkyMaterial`): sun-side gradient and glow, horizon strata, up to 24 cel-shaded cumulus clouds built from billows (`planClouds`, seeded, sun azimuth from the bake manifest) stored in a small float texture, slow drift (none with reduced motion). Resolution-independent, so the sky stays crisp from the street. Drawn after the opaque scene (early-z). Phase 12: a distant painted town on the horizon (two hazy layers of roofs, chimneys and tree masses, below 7 degrees only), taller cumulus. |
| `src/scene/furniture.js` | Posters and the two interactive framed prints, counter + staff-picks wall (hero backdrop behind the boss), the CD rack, the window display. **Baked shop:** only the two interactive prints and the window display (the counter, staff-picks wall, CD shelf and static posters are baked). |
| `src/scene/details.js` | Procedural-shop accents (phase-1 look): counter toe-kick neon, the neon vinyl, sticker accents, entrance mat, the big vinyl by the door, the belt runner. v2 is clean (no grime or scuffs). **Baked shop:** skipped. |
| `src/scene/dressing.js` | Shop dressing (brief §3.3), baked or procedural: CDs and cassettes in the baked cube shelf (one generated spine atlas, 1 batched draw), hand-written price tapes, stickers on the furniture (sticker atlas), notes on the counter (shop-fit atlas), and the shopkeeper's objects with a story (pick kind `story`: the baked cash register through an invisible pick box, the personal cassette stereo, the day-one photo, the orders notebook, the "Winehouse" cassette easter egg; one shared localized material, one mesh each). |
| `src/scene/paper.js` | Phase 9b: generic **paper cutouts** in 3D. `loadPaperAtlas(base, { low })` loads `<name>.json` + its atlas; `createPaperCards(atlas, cards, opts)` builds one InstancedMesh for the cards (alpha-tested, unlit, painted colour × per-card tint, gentle sway from the pivot, modes fixed / billboard / flutter / turn (keeps its authored angle and turns only past a limit, so it never thins edge-on), optional crossed pairs (`cross`), fog; phase 16: `wind` adds gusts that travel across the layer, used by the street's layer) and one for their faint shadows (blurred silhouette behind the card, or a soft ground ellipse): 2 draws per layer. The cards write the postfx mask 0.25 (no ink, no smoothing: the painted cream paper edge is their line), 0.15 for cards that sway (the TAA resolve keeps more of the current frame there: no ghosting). Reusable by anything that wants the paper-edge look. |
| `src/scene/festoon.js` | Phase 14: festoon string lights along two ceiling cross beams (one instanced bulb mesh, one halo point cloud, one line set), brightness driven by the shop lights (`lighting.js`). |
| `src/scene/greenery.js` | Phase 9b: the greenery and small life of the shop and the street as paper cutouts (atlas `assets/sprites/decor/`, painted by `scripts/blender/decor_sprites.py`): an inside layer and an outside layer (joins the street meshes skipped when the storefront is out of view); repaints the plane tree's crown (its 3D leaves are hidden from the first frame, and shown again only if the atlas fails). |
| `src/scene/props.js` | Turntable, counter clutter, speakers, lucky cat, CV folder + business cards, SOPP Agents rack, about corner (corkboard, guitar, keyboard, own records), listening corner, plants. |
| `src/scene/people.js`, `cutout.js`, `behavior-core.js`, `talk-core.js`, `bubble.js` | The people of the shop: the shopkeeper (the interactive AI host), two regular customers, a walk-in from the street now and then, and the passers-by outside. By default they are **drawn paper cutouts** (`cutout.js`: sheets baked offline by `scripts/sprites/` from the rigged 3D sources, billboards that switch between front / three-quarter / side / back drawings, half-size sheets on low); their behaviour (`behavior-core.js`) and lines (`talk-core.js`, speech bubbles in `bubble.js`) are pure, tested modules. The rigged 3D characters (`?chars=3d`) and the procedural stand-ins of `people-legacy.js` (if no drawing can load) are dynamic imports, not fetched by default; `world.js` imports `people.js` itself dynamically, once the intro is ready. The homage rule (outfits only, original faces, nobody named) is in `ART_DIRECTION.md` §6; the pipeline in `CHARACTERS.md`. |
| `src/scene/character.js`, `character-core.js` (`?chars=3d` only) | Loader for the baked 3D characters, the sources of the drawings (quantised binary + JSON manifest), skinned meshes + 18-bone skeleton, character materials (skin with optional matte finish, leather, denim, nylon, metal, hair, cloth; triplanar detail faded by footprint, tiered), procedural eyes with lids, face animation. See `docs/CHARACTERS.md`. |
| `src/scene/records.js` | The physical record (phase 14: one rigid sleeve box with a painted spine and open edge, gouache wear on the cover, a disc with its painted label inside; the lazy back texture and a sharper one while in hand), the empty-slot shadows, instanced filler sleeves (and the spring that parts them round a pulled record). Phase 12: `paintedDiscGlint` (two soft painted wedges of light on a vinyl face, facing the viewer, steady while the disc spins; also used on the turntable by `props.js`). |
| `src/scene/artwork.js`, `assets.js` | Canvas artwork: one composition per project sleeve, the sleeve's verso (phase 15 `drawProjectBack`: title, summary, labelled rows and an invitation to the full notes, sized to read in hand without zooming; owned with the record handling), decorative covers/posters/stickers atlases (fictional bands), app cases, sign boards. |
| `src/scene/textures.js`, `materials.js`, `environment.js`, `util.js`, `kit.js` | Procedural PBR texture sets (patterned tile floor, sponge-painted walls, oak, plaster, brushed metal, cardboard, fabric, rubber, pavement; the procedural shop and the props use them), material library, the daylight PMREM environment (cool lavender sky, warm sunlit floor bounce), noise/canvas/batching helpers, sign/bin/contact-shadow helpers. Phase 15: `createMaterials(..., { quick })` draws the textures at 128 px first, `upgradeTextures()` redraws them at full size (each into a new texture source: a clone keeps the small one); `util.js addGrain` is a readback-free overlay pattern. |
| `src/scene/reflection.js` | Planar floor reflection (high tier only): the room is drawn once more through a mirror into a reduced-resolution mip-mapped HDR target and blended into the floor shader with a Fresnel term, a roughness-driven blur and an edge fade. The ceiling, characters, shafts and dust are left out of the mirror pass. |
| `src/scene/lighting.js` | The day rig (`DAY_SUN`): a low, warm, shadow-casting sun through the windows, a cool shadow-free sky fill and street bounce for coloured shadows, a hemisphere whisper, invisible ceiling spots (they read as the tubes' light), practical lamps, the SIDE A neon over the back window and the window neons, light shafts, dust motes, a shadow-only leaf canopy (dapple), a cool rim spot on the boss; lights-on/neon-on ramps. **Baked shop:** no shadow maps, fills or bounces; sunbeams and dust motes on medium / high (`quality.bakedShafts`); a few shadow-free spots copied from the baked track spots (`TRACKS.spots[].live`), the sun for the street only (`setInside`), the neons; the shop-lights ramp drives the lightmap intensity (`shop.js setLevel`). Phase 12: on low, a warm depth haze through the baked materials' fog (`quality.lowHaze`), no extra pass. |
| `src/scene/postfx.js` | Composer chain (TAA on medium → GTAO on high → bloom → DOF on high → painting filter on medium / high → one **grade** pass; high anti-aliases with 4x MSAA, medium with TAA at rest and FXAA-lite while moving, low with FXAA-lite). GTAO and Bokeh come from `vendor/three-addons-extra.min.js`, loaded by `loadExtraPasses(quality)` only for a tier that uses them. Phase 8: the grade pass also runs the **paint stage** (soft Kuwahara smoothing, depth ink lines, paper tooth; `quality.paint`), skipped on pixels flagged crisp by `markCrisp` (alpha 0.5 in the scene target: sleeves, signs, cards, posters, neon boards). The grade pass does exposure, contrast, split tone, vibrance, a colour-preserving tone map, sRGB encoding, tinted vignette, grain, optional unsharp mask and FXAA-lite (medium and low) and the fade; no chromatic aberration. Phase 11: painted aerial perspective (`uHaze`) and a world-anchored hand wobble of the decor's edges (`uWobble`), both from the ink's depth texture, skipped on masked pixels (text, covers, neon, characters, cards). Phase 9: the depth **ink** (`INK_GLSL`) runs inside the TAA resolve when TAA is active (anti-aliased, no jitter shimmer), else in the grade; on the decor it is a faint soft darker painted edge (`paint.edgeSoft`, no crease lines). `markNoInk` (alpha 0.25: no ink, no smoothing) is applied by `world.js` to every mesh under an ancestor with `userData.noInk` (the characters' contract). Phase 12: `createPaintPass` (medium / high, `quality.paint.akf`): a half-resolution structure-tensor + anisotropic Kuwahara pass after TAA and bloom, upsampled edge-aware in the grade over the decor only (masked pixels keep their own colour and are never sampled into it); it replaces the grade's 16-tap Kuwahara. The TAA copies its resolve back with an alpha-preserving shader (a `MeshBasicMaterial` copy forced the mask to 1). Phase 13: the ink varies its weight along a line, draws creases where heavy and breaks off (world-anchored noise); the TAA resolve flags inked decor pixels (alpha 0.88) so the painting filter keeps thin lines; a world-space colour-pencil layer in the grade (`pencilTexture`, `quality.paint.pencil`); the unsharp mask only touches crisp pixels when the painting filter is on. |
| `src/scene/quality.js` | Tier table (`high` / `medium` / `low`): every effect and resolution is a field of the tier, so new effects are gated in one place; device detection (including software / integrated GPU classes), `?quality=` override, step-down. |
| `src/scene/interaction.js` | Picking, hover reaction, the record in hand (pull out of the slot with the neighbours parting, arc to the camera, flip, open, put back; poses fitted to the screen area the dock and the liner notes leave free; zoom and pan on the held record), hints markers, recommendation pulses. |
| `src/scene/record-core.js` | Phase 14, pure logic (unit-tested in `tests/record.test.mjs`): the record-handling state machine. Four channels (carry: slot -> pulled -> in hand; flip; open; notes reveal), the rules between them (open only in hand and front or back up, close before turning or putting back), the double-click guard, drag / swipe turning, reduced motion (instant states) and the events that drive the sounds and the screen-reader messages. |
| `src/controls/look.js` | Fixed-position look controls (mouse, touch, pinch, gyro, keyboard, programmatic look-at): touch devices and the "fixed view" option. |
| `src/controls/walk.js`, `walk-core.js` | Desktop first-person walking (WASD / ZQSD, arrows, pointer-lock mouse look, Shift to walk faster, subtle head-bob), circle-vs-box collisions against `world.getColliders()` (the baked shop's `collider:*` boxes; `layout.js FOOTPRINTS` as the fallback), programmatic glides (look at a point, walk up to the counter for the chat). Phase 23: a soft bumper on the tall furniture (`WALK.bumper`: the SOPP AGENTS rack, the CD shelf, the counter, the about corner, the hi-fi tower) keeps the eye ~50 cm from their faces (r + pad from the collider, the last 16 cm eased, let out gently from inside), each pad cut down where it would narrow a passage (`bumperPads`, `isPassage`). `walk-core.js` is the pure maths, unit-tested under node. |
| `src/audio/*` | `createAudioEngine()`; see `src/audio/README.md`. |
| `src/ai/*` | `createShopkeeperClient()` (Worker call with fallback) and `local-faq.js` (deterministic catalogue mode). |
| `src/data/*` | `projects.js`, `applications.js`, `profile.js` (validated content), `knowledge.js` (derives the shopkeeper knowledge base from them). Pure modules: no DOM, importable by the Worker. |
| `worker/*` | Cloudflare Worker proxy (`index.js`, `prompt.js`, `providers.js`); see `docs/BACKEND.md`. |
| `scripts/*` | `serve.mjs` (dev server), `vendor.mjs` + `addons-entry.js` / `addons-extra-entry.js` (vendor build: three.js, the core add-ons and the on-demand extra passes), `fonts.mjs` + `font-chars.mjs` (phase 23: the 8 web-font subsets and their OFL licences, `npm run fonts`), `check.mjs` (checks), `sync-static.mjs` (crawlable summary block; phase 14: also the `PRELOAD` block of `index.html`, the module graph as `modulepreload` hints), `characters/` (sculpt + bake pipeline, `npm run bake:characters`), `blender/` (the baked shop: layout export, texture fetch, Blender build + bake, `npm run bake:shop`; `paint_light.py` paints the baked light offline, `build_shop.py --stage paint`; phase 15: `brush.py` repaints every albedo map with brush strokes; see `scripts/blender/README.md`). |
| `tests/*` | `ai.test.mjs` (shopkeeper knowledge, FAQ, Worker) and `ui.test.mjs` (UI guards: fonts on disk = `fonts.css` = `package.json`; `fonts.test.mjs` checks every used character is in the subsets, no retired family named in the shipped code, FR/EN string parity and every translation key used exists), both node:test; `visual/harness.html` (loads the world for headless screenshots) and `visual/character.html` (single-character viewer). |

### 2.1 Type system and UI layer

Three families, self-hosted from `@fontsource` (SIL OFL 1.1), declared once in `assets/fonts/fonts.css` and used everywhere, DOM and painted in-world text alike:

| Role | Family | Weights | Where |
| --- | --- | --- | --- |
| Display, titles, signage | **Unbounded** | 800, 900 | intro title, dialog / panel headings, neon and sign boards, sleeve lettering (`--f-display` in CSS, `FONT.display` in `src/scene/artwork.js`) |
| UI, body | **Space Grotesk** | 400, 500, 600, 700 | buttons, paragraphs, chat, liner notes (`--f-ui`) |
| HUD, labels, numbers, keycaps | **JetBrains Mono** | 500, 700 | status chip, kickers, chips, hint keycaps; in-world small print and tags (the retired `FONT.marker` / `FONT.type` keys of `artwork.js` alias to it) (`--f-mono`) |

Adding or changing a weight: the `FACES` list in `scripts/fonts.mjs`, then `npm run fonts` (it rewrites `fonts.css` and `subset.json`), with the `@fontsource/*` entry in `package.json`; `tests/fonts.test.mjs` and `tests/ui.test.mjs` keep them in sync. New text with a character outside the subsets fails `tests/fonts.test.mjs`: rerun `npm run fonts`. The v1 faces (a poster/condensed set, a typewriter face, a script face and a commercial display face with a licence question) are gone from the repository, the vendor script and the credits; a test fails if one is named again in the shipped code.

`styles/app.css` is one file organised by section: palette and surface tokens on `:root` (the day palette of `ART_DIRECTION.md` §2: `--ink`, `--paper`, `--sun`, `--coral`, `--cyan`, `--violet`, `--mint`, `--sky`, plus darker `*-ink` variants used for small text so it stays above 4.5:1 on paper), CSS-mask icons (no emoji, no icon font), buttons and controls, then loading, intro, HUD, menu drawer, record dock, project sheet, chat, radio, dialogs, toast, the 2D collection, motion and responsive rules. The overlay language is frosted paper cards with an ink hairline and a hard offset shadow, mono HUD labels, keycap chips and corner brackets (`.brk`, `.hud-frame`); the loader and the intro title are the only dark surfaces. Accessibility rules live next to the components: `:focus-visible` draws a 2 px ink outline plus a 2 px sun ring; the ring travels through the `--ring` custom property, which every component that draws its own offset shadow includes (`box-shadow: var(--sh), var(--ring)`), because a plain `:focus-visible` shadow would lose to the component rule and the ink outline alone disappears on the dark intro and over dark scenery. Then 44 px targets (`pointer: coarse` raises the small ones), and `prefers-reduced-motion`, `prefers-contrast`, `prefers-reduced-transparency` and `forced-colors` blocks at the end of the file. The visually hidden crawlable summary keeps its links out of the Tab order (`app.js`), so focus never lands on something invisible.

The radio card hosts the official YouTube player, which must stay visible at 200×200 whenever music is on, so its layout adapts instead of hiding: it sits above the dock on desktop, moves to the top of the screen on phones while a record is in hand (so it covers the corner of the sleeve, not its title), drops its footnote on windows under 680 px tall, and goes two-column (player | controls) on viewports under 520 px tall (landscape phones). Collapsing it is the visitor's choice and pauses the music.

The intro sits on top of the live street view, so its text contrast depends on what the scene draws behind it: the scrim gradients in `.intro` (one for wide screens, one for phones) are tuned from contrast measured on the rendered pixels, not from the CSS colours alone. Re-measure after changing the exterior look.

## 3. Data flow

```
src/data/{projects,applications,profile}.js ──► src/data/knowledge.js ──► worker (prompt) + src/ai/local-faq.js
          │
          ▼
  createWorld({ projects, categories, applications, profile, language })
          │  builds records / app cases / props from data (no hard-coded counts)
          ▼
  world.on("hover" | "select" | "held" | "cue" | "arrived" | "closed" | "sound" | "quality" | "context-lost")
          │
          ▼
  src/app.js ──► src/ui/* (labels, dock, panels, chat) and src/audio (sound cues)
```

The world never touches UI panels; the UI never touches meshes. The UI calls the world API (`openStore`, `closeStore`, `recenter`, `flipRecord`, `toggleSleeve`, `releaseHeld`, `presentProject`, `focus(kind,id)`, `lookAtRegion`, `setLanguage`, `setHints`, `enableGyro`, `setShopkeeper`, `setMusicPlaying`, `setQuality`, `dispose`). The shopkeeper's recommendation actions (`project`, `app`, `cv`, `contact`, `about`) map onto `focus` / panels.

## 4. Render pipeline

- **Renderer**: WebGL2, no renderer tone mapping (the grade pass does it), sRGB output, PCF shadows, adaptive pixel ratio. Output goes through an `EffectComposer` with a half-float target (MSAA on the high tier).
- **Baked light** (baked shop, `shop.js`): the static scene's diffuse light (direct + bounced, soft shadows, AO) is the lightmap. The
  image-based light of everything else is ONE cube capture of the lit baked shop, taken one face per idle task while the intro is on
  screen (`createShopProbeCapture`, from the island's centre), so records, apps and characters sit in the same warm light; the street outside keeps the daylight stand-in of `environment.js`.
- **Direct light** (baked shop): no shadow maps. A few shadow-free spots copy the baked track spots that light dynamic objects (`TRACKS.spots[].live`:
  2 on low, 4 on medium, + rim and neon spill on high); on baked surfaces they only add specular. The sun only lights the street: it fades
  out as the visitor comes in. Contact-shadow decals ground the characters. (Procedural fallback: the daylight rig below.)
- **Direct light** (procedural fallback, `?procedural=1`): one shadow-casting directional "sun" aimed through the storefront, a shadow-free cool sky fill and street-bounce points, a warm floor bounce, 1–4 ceiling spot lights, a few practical point lights (counter, lamp, neon). Neon and shop lights ramp on during the opening sequence.
- **Volumetric look**: additive light-shaft ribbons (custom shader with a camera-distance fade) and GPU-animated dust motes; no ray-marching.
- **Baked ambient occlusion**: furniture footprints and wall edges are baked into the floor's `aoMap`; soft contact-shadow decals elsewhere.
- **Draw-call budget**: `StaticBatcher` merges every static prop per material; filler record sleeves are one `InstancedMesh` with a per-instance atlas cell (patched shader); plants are instanced leaf cards; poster / decor / sticker quads share atlas materials.
- **Floor**: the glossy graphic floor mixes a planar reflection on the high tier (`reflection.js`) and the IBL on the others.
- **Post chain**: `RenderPass` → `GTAOPass` (high only, half resolution) → `UnrealBloomPass` (high / medium) → `BokehPass` (only while a record is held, high only) → the painting filter (medium / high, half resolution) → one **grade** pass (exposure, contrast, split tone, vibrance, colour-preserving tone map, sRGB, vignette, grain, unsharp mask, FXAA-lite on medium and low, fade). Medium inserts its TAA resolve right after the scene pass; high uses 4x MSAA on the scene target instead.
- **Tiers** (`quality.js`): see `docs/ACCESSIBILITY_PERFORMANCE.md`. Detection classes the GPU (`software` → low, `integrated` → medium at most, otherwise by cores / memory / pointer type). A governor (`governor.js`, fed by `world.js`) averages the frame time over 1 s windows: a slow window turns the painting filter off first, then lowers the pixel ratio (10-20 %), and a very slow one (> 48 ms) steps the tier down (`high → medium → low`) and rebuilds the composer; the resolution and the filter come back by probes when the windows are good. It never steps up a tier by itself; phase 13: a separate auto-upgrade (`upgrade.js`) may offer high to a medium device with headroom (one measured trial, remembered per device; a manual tier always wins). Shadow maps are refreshed every 2nd or 3rd frame (the room is static; only characters, doors and the leaf canopy move, slowly) and the low tier skips small shadow casters. Real-GPU frame rates are measured on the device itself (`HEADED=1 npm run perf`, `docs/PERFORMANCE.md` "Measuring on real hardware"); the per-tier draw calls, triangles and textures are in `docs/PERFORMANCE.md` (phase 17).

## 5. Camera rules (`src/controls/look.js`, `src/controls/walk.js`, `layout.js`)

Two navigation modes, chosen by the app (`world.setNavigation("walk" | "fixed")`, `getNavigation()`); `interaction.js` talks to whichever is
active, and switching inside the shop blends the camera over ~0.9 s.

**Walk** (desktop default: fine pointer + keyboard). The visitor starts at the home spot and walks the shop at eye height 1.64 m: WASD /
ZQSD (physical keys, so QWERTY and AZERTY both work), arrow keys walk and turn, Page Up / Down look up / down, Shift walks faster
(1.45 → 2.6 m/s), the mouse looks around under pointer lock (a click on empty canvas engages it, Esc releases it). The footprint is a
0.25 m circle that slides along the 2D colliders of `world.getColliders()` (walls, island, wall runs, counter and the area behind it, sofa,
shelves...; sub-stepped so nothing thin can be crossed) and around the two customers. Picking aims at the screen centre. The chat focus
walks up to the counter when the way is free, then back.

**Fixed** (touch devices, reduced setups, the "fixed view" option):

- Position is fixed at `CAMERA.position = (0, 1.64, 3.0)` (±4 mm breathing sway, disabled with reduced motion). Only yaw, pitch and FOV change.
- Yaw ±118°, pitch +34° up / −40° down, FOV 30–62° (home 55°). Inertia via exponential smoothing; a shaped response keeps the centre of the screen calm.
- Desktop: the pointer steers the view; wheel zooms; arrow keys look, `+`/`-` zoom. Touch: drag to look, pinch to zoom, tap to pick. Gyro: opt-in, permission-aware (iOS), verified by waiting for real sensor data; relative to the pose when enabled. `recenter()` eases back to the home pose and zoom.
- While a record is held, pointer steering is frozen (`setPointerLock`) and the FOV is reset so the presentation distance is consistent.

### 5.1 Floor plan (owner's plans)

The shop follows the owner's photos of a real record shop (`ART_DIRECTION.md` §8): one long central island of white crates on blue racks on the camera's axis, an aisle on each side, crates on racks along both side walls under LP ledges, the blue gridded window and the SIDE A neon at the end of the island, the counter and the boss back right. `layout.js` holds every coordinate and an ASCII plan; the builders read it and nothing else:

- **Island head** (`ISLAND.head`): two rows of category crates; `shopfit.js` `planIsland` splits the categories in two (the longest labels go to row 1, whose cards hang on the crate fronts and may take two lines), gives every crate `max(2, projects)` record columns, aligns both rows on one column pattern (element-wise max, padded to `ISLAND.cols`) and centres each crate's projects. Row 2 sits 0.32 m higher so its covers clear row 1's record stacks; its labels are divider tabs standing above its covers. More projects or categories widen the island automatically (a warning above 6 projects per crate).
- **Sight-lines** (the home view: the fixed camera on touch and the starting point of the walk; pitch -2°, fov 55): row 1's cards stay inside the frame's bottom edge at 1280×720; row 2's covers clear row 1's stacks; the boss, the turntable, the CV folder and the contact cards are not occluded by the island or the customers. Moving any of the head values means re-checking these from the home pose.
- **Batching**: crates and rack parts are plain boxes (12 triangles, ~500 of them) in the static batch; every filler sleeve (~2300) is an instance of `ctx.filler` (capacity 2600, 6 draws per pass whatever the count); tabs, cards and wall art share one atlas material. The ceiling (beams, housings, tubes) is three batched draws plus the coffer plane.

## 6. Interaction model (`interaction.js`)

- Interactive objects are registered as **pick roots** (`ctx.pickRoots`), each with `userData.pick = { kind, id }`: `project`, `music`, `app`, `shopkeeper`, `poster` (with `title` and, for the décor nods, `project`), `cv`, `contact`, `about`, `secret` (cat), `turntable`, `story` (the shopkeeper's objects: a toast with their décor story, see `dressing.js`). A pick box may be an invisible mesh (raycasts hit it, the renderer skips it): the baked cash register.
- Hover = pointer ray (mouse) or tap ray (touch). Reaction is physical only: records lift 3 cm, app cases slide out, small props scale slightly. No outlines or icons; the optional "hints" mode shows soft markers and is off by default.
- Records and app cases are **presented**: lifted out of the bin along an arc, flown to the camera at a distance computed from FOV/aspect so the sleeve fills ~56 % of the screen height (width-limited on portrait), then handled: drag to spin (snaps to front/back), flip to Side B (liner notes), open (hinged cover swings, disc slides out, inner spread = tracklist/credits), return (reverse arc into the exact slot). Detail textures are generated lazily/idle, per language.

## 7. Localisation

Two mechanisms: DOM strings come from `src/core/i18n.js`; everything *painted inside the 3D scene* (the shop-fit atlas of category cards and divider tabs, about plaque, CV folder, contact card, rack header, app cases, liner notes) is a **localized canvas texture** registered in `ctx.localized` with a `draw(lang)` function; `world.setLanguage(lang)` redraws them all and invalidates the record detail cache. Content strings live in the data files as `{ fr, en }` pairs and are validated by `scripts/check.mjs`.

## 8. Security model and data protection

**Secrets.** No key, token or secret exists in the browser or the repository. `npm run check` scans the shipped and source files for
common key formats (and the CI runs it on every push); the full git history was scanned at phase 20 (166 commits: no API key, token,
private key or `.env` / `.dev.vars` file ever committed). The AI call is `browser → Worker → provider`; the Worker holds `AI_API_KEY` as
a Cloudflare secret, enforces an origin allow-list, request-size limits, a per-IP rate limit and a daily budget, and keeps instructions
(`worker/prompt.js`) separate from knowledge (`src/data/knowledge.js`): a visitor cannot change either. Origin checks are not
authentication: see the threat model in `docs/BACKEND.md`.

**Content-Security-Policy** (meta, generated by `npm run sync`, verified by `npm run check` and `tests/seo.test.mjs`; details and the
GitHub Pages limits in `docs/DEPLOY.md`): scripts only from the site, the three inline scripts by hash, `'wasm-unsafe-eval'` for the
meshopt decoder, YouTube's IFrame API and the `youtube-nocookie.com` player; no plugins; `connect-src` = the site + the assistant
endpoint. The text pages and the 404 run no script at all.

**No third parties by default.** No analytics, tracker, cookie, advertising, web font CDN or remote script: fonts, three.js and every
asset are served by the site (`npm run check` fails on a known tracker or CDN host). Every link that opens a new tab carries
`rel="noopener noreferrer"` (checked). Two third parties exist, both only on the visitor's action: YouTube (privacy-enhanced
`youtube-nocookie.com` player, loaded only when the music is switched on) and, once configured, the AI provider behind the Worker
(only the question and the short conversation of the current page are sent; nothing is stored; a reload forgets it).

**What the browser stores** (`localStorage`, all keys prefixed `store.`, never sent anywhere; no cookie, `sessionStorage` or IndexedDB):

| Key | Written by | Content |
| --- | --- | --- |
| `store.lang` | `src/core/i18n.js` | `fr` / `en`, the chosen language |
| `store.visited` | `src/core/storage.js` | date of the first visit (`YYYY-MM-DD`), to shorten the intro next time |
| `store.sound` | `src/audio/sound-controls.js` | the sound choices (music / effects / ambience on or off, volumes); never starts a sound by itself |
| `store.quality` | `src/ui/header.js`, `src/scene/world.js` | a graphics tier chosen in the menu or stepped down by the governor |
| `store.autoTier` | `src/scene/upgrade.js` | the result of the automatic high-tier trial on this device (tier, date) |
| `store.nav` | `src/app.js` | the last navigation mode (`fixed` / `walk`) |
| `store.hints` | `src/ui/hud.js`, `src/ui/hints-core.js` | which onboarding hints were already shown |

The text version shows the same facts to visitors ("Vie privée" / "Privacy" section of `texte.html` / `text.html`). No personal data
is collected, so there is no consent banner; the e-mail address, once configured, is a plain `mailto:` link.

## 9. Failure paths

- **No WebGL2 / shader or context failure** → the 2D directory (`directory2d`) is shown with the same categories, records and applications; a status line explains why.
- **Context lost** → `world` emits `context-lost`; the app switches to the 2D directory with a notice; "Enter the 3D store" then reloads
  the page (a restored context does not bring back the GPU-side state built at load: the shop probe, the painted canvases' uploads, the
  post chain's targets, so the 3D shop is rebuilt from scratch rather than resumed). Lost during the build (any step from the room to
  the shader compile) or inside the shop, with or without a restore: straight to the 2D directory, no stuck loader (phase 17,
  `WEBGL_lose_context`).
- **A shop file missing** (404, offline) → the manifest, the GLB (gzipped and plain) or the interior lightmap: the procedural shop is
  built instead (`world.js`, "Baked shop unavailable"), the intro comes up as usual. The exterior lightmap: the street takes the interior
  one. A lightmap that answers but cannot be decoded: a neutral grey (phase 23: the lightmaps' images are decoded while the shop is
  built). The light volume (phase 23, it comes with the second wave): the crates' records and sleeves fall back to the probe and the
  spots, the baked shop stays. The sky: a flat sky colour. A tiling texture (`tex/`): that material keeps its placeholder or flat
  colour (white), the baked shop stays. The paper decor's atlas: the procedural 3D plants stand in. (Phase 17: each case
  loaded, entered and rendered with no page error.)
- **A stalled connection** (a shop file that never answers, no error either; phase 19) → `world.js stallGuard`: no progress on the shop's
  files for 20 s (hidden time not counted; any GLB chunk or texture restarts the wait, so a slow link is never cut off) → the procedural
  shop, as for a 404. Measured (`?quality=medium`, the request held forever): the manifest, the GLB, the lightmaps, the textures, or all
  of `assets/shop`, `sprites` and `characters` at once → the intro is ready at 27–39 s, the shop opens. The paper decor's atlas or the
  cast's sheets held → no effect (ready at ~17 s, they are not on the critical path). Not covered: a stalled `assets/fonts/fonts.css` (a
  render-blocking stylesheet in `<head>`: the browser holds the whole page, no script runs).
- **Hidden tab** → the render loop draws nothing (`document.hidden`), the intro's idle jobs wait (`runIntroJobs`), the clock skips the
  hidden time; hidden or frozen during the load, the load finishes when the tab comes back.
- **Resize / phone rotation** → `applySize()`: renderer, camera aspect, composer and its passes; each composer target gets a new depth
  texture when its size changes (`postfx.js freshDepth`: the composer's clone shared one depth texture, and a resize left the depth at the
  old size: an incomplete framebuffer on medium / high until phase 17).
- **Reduced motion** (`prefers-reduced-motion`) → no sway, short transitions, no camera drift.
- **Slow device** → pixel ratio then tier step-down (see §4).
- **Audio / YouTube / AI unavailable** → each reports its state; the visitor sees the status, nothing blocks browsing. AI unreachable → catalogue mode, labelled as such.

## 10. Arrival and sound: audit against the brief (phase 19)

§5 (arrival), §12 (sound), §18 (audio cost). Checked in the running site (`scratchpad` probes: Playwright with an analyser tapped on
everything that reaches the `AudioContext`'s destination, an `OfflineAudioContext` render, request logs) and in `tests/ambience.test.mjs`.

| Brief | Requirement | Where | Status |
| --- | --- | --- | --- |
| §5.1 | First visit: an intro, FERMÉ / OUVERT / EXPÉRIENCE RÉDUITE states, the shop "opens" | `ui/intro.js` (status chip), `world.openStore` (lights, neon, doors, the dolly in; 5.3 s) | OK |
| §5.1 | Allow skipping the intro animations | "Passer l'intro" button + Space / Enter (`skipIntro`: ~0.7 s to settle) | OK |
| §5.2 | Two choices, "Entrer avec le son / sans le son" | `#enter-sound`, `#enter-silent` | OK |
| §5.2 / §12.2 | Never force audio; sound only after a voluntary action | No `AudioContext`, no `sfx.js` / `ambience.js` request before the click (probe: 0 contexts, 0 nodes, levels 0); "sans le son" and "go straight to the projects" keep everything off | OK (fixed: the effects and soundscape code were preloaded) |
| §5.3 | Recognise a return visit, offer « Aller directement aux projets » | `storage.isReturningVisitor`, `#intro-direct` (shown only then); local flag, no account | OK |
| §5.3 | A return visit skips or shortens what a first visit needs | "Enter" on a return visit: the brisk opening (lights, neon, doors in 0.4 s, 2.8 s in all instead of 5.3, the greeting kept); the direct button: 0.9 s, no sound | Fixed (was the full first-visit opening) |
| §5.4 | Real progress, never simulated | the ring and the enter buttons' bar = downloads (45 %) + build steps (55 %), monotonic | OK |
| §5.4 | The loader never sticks | 404 / offline / context lost (phase 17); a stalled request: `stallGuard` → procedural shop (above); the 2D collection is always one button away | Fixed (a stalled GLB or manifest held the loader forever) |
| §12.1 | A real, spatial shop soundscape | `ambience.js`: room tone, hum, crackle, creaks; the street through the door (traffic hush, breeze, air, cars, scooter, bicycle bell, sparrows, swifts, cicadas) | New |
| §12.1 | Louder near the door, muffled deeper inside, clearer at the intro | `streetMix` (listener = `world.getListener`): street gain 0.47 → 0.12 and low-pass 6.5 kHz → 0.75 kHz from the door to the back; outside: full, 12 kHz, room tone 15 %. Measured: 1–3 kHz +7.6 dB, 3–8 kHz +4.4 dB at the door vs the back | OK |
| §12.1 / §12.3 | Never repetitive | beds of 7.3 / 11.9 / 5.3 / 6.7 / 9.1 s under unrelated LFOs; one-shots: a gap range per kind, ≥ 1.6 s apart, never the same sound twice in a row, 2–4 variants each + random parameters (tested over simulated hours) | OK |
| §12.1 | Footsteps vary and match the floor and the pace | one per stride (cadence = speed); tiles / entrance mat / lounge rug; random filter, length, pitch and gain each step, alternating feet; slow < walk < run (phase 19: a run lands heavier) | OK |
| §12.2 | "Son de la boutique" independent of music and effects | its own bus and switch; effects off leaves it on and the reverse (probe) | OK |
| §12.2 | Volume, mute, full disable | slider → master gain (default 0.7 = the slider's, was 0.8); 0 → silence (probe: −999 dB); full disable in the menu (`sound-controls.js`) | OK |
| §12.2 | Hidden tab: suspended; visible: resume only if it was on | `engine.js onVisibility`: context suspended, a playing music paused; back: resumed, and only what was on (probe) | Fixed (only the render loop paused before) |
| §12.2 | Reduced motion mutes nothing, no sudden loud event | footsteps and the cast's small sounds kept (at 70 %, they were dropped); a firmer, slower compressor; one-shots 4.4 dB softer and 1.6× sparser; the crackle without its big pops. The loudest 50 ms of the soundscape stay within ~8 dB of its median level | Fixed (sounds were dropped) |
| §12.3 | Original or licensed | all synthesised at run time (no file, nothing downloaded) | OK |
| §18 | Lazy audio, nothing on the critical path | context and buffers created in the click; `sfx.js` + `ambience.js` (~40 KB) imported then, no decoding at all (no audio file) | Fixed (they were modulepreloaded) |
| §18 | Cost after 2 min, no leak | see `PERFORMANCE.md` "Sound (phase 19)" | OK |

## 11. Known limitations

- Performance has been measured only in headless Chromium on a software renderer (SwiftShader): no frame-rate claim exists for real hardware. See `docs/ACCESSIBILITY_PERFORMANCE.md` for the protocol.
- All sleeves are **provisional generated artwork**; `visualStatus: "provisional"` marks them. `cover.front` / `cover.back` are consumed by `records.js` (see `docs/CONTENT.md`) but have not been exercised with a real image yet.
- The project model accepts `images`, `videos`, `documents`, `links`, `externalUrl`, `tools` and `goals` (validated by `npm run check`, see `docs/CONTENT.md`), but no project uses them yet: the liner-notes rendering of images and links has only been exercised by code review, not with real files. There is no draft/publication status (a `status` other than `"published"` is refused).
- GitHub Pages cannot send security headers (HSTS, frame-ancestors, COOP): the CSP is a `<meta>` (see `docs/DEPLOY.md`). Pages caches files for 10 minutes without hashed names, so a visit in the first minutes after a deploy can mix module versions (a reload fixes it).
- The cast is drawn: paper-cutout sprites baked offline from rigged 3D sources (`docs/CHARACTERS.md`), with a limited set of drawn views and poses; the 3D sources themselves (`?chars=3d`) are simpler than hand-made game characters. Furniture and props are stylised models under the painted look; there is no screen-space reflection. The baked global illumination covers the static shop and street; the records and sleeves in the crates sample a baked light volume, the other dynamic objects (apps, props, characters, passers-by) get the shop probe and a few spots, not per-object GI.
- The YouTube random start depends on the stream exposing a DVR window; unverified from the build sandbox.
- The AI is real only after the Worker is deployed with a key; the answer quality was not tested against a live model.
- Sound effects are synthesized and were only checked for levels/clipping, not by ear.
- iOS Safari gyroscope/audio and low-end Android were not tested.

## 12. Brief conformance: technical sections (phase 20)

Status words: **done** (in the code and checked), **doc** (documented decision), **owner** (waiting for the owner's information or
files), **external** (needs an external account or service), **partial** (part done, the rest named).

### §16 Technical architecture

The brief's 18 responsibilities, and where each lives (§2 has the full module map):

| Brief area | Modules |
| --- | --- |
| UI | `src/ui/*` (`header`, `hud`, `intro`, `panels`, `record-dock`, `directory2d`, `radio`, `assistant`, `toast`, `perf-notice`, `stats`, `dom`), `styles/app.css` |
| 3D scene | `src/scene/world.js` (composition), `shop.js` (baked GLB), `room*.js`, `shopfit.js`, `furniture.js`, `props.js`, `details.js`, `dressing.js`, `greenery.js`, `courtyard.js`, `environment.js`, `sky.js`, `lighting.js`, `postfx.js`, `reflection.js` |
| Camera | `src/controls/look.js`, `walk.js`, `walk-core.js`, `src/scene/layout.js` (views, bounds) |
| Interactions | `src/scene/interaction.js`, `talk-core.js`, `bubble.js` |
| Vinyls | `src/scene/records.js`, `record-core.js`, `artwork.js` (generated sleeves) |
| Shelves / bins | `src/scene/shopfit.js` (category crates sized from the data), `kit.js` |
| Project presentation | `src/ui/panels.js` (liner notes), `src/ui/record-dock.js`, `src/ui/directory2d.js`, the text version (`scripts/sync-static.mjs`) |
| Project data | `src/data/projects.js` (+ `applications.js`, `profile.js`, `music.js`) |
| Translations | `src/core/i18n.js` (UI), `{ fr, en }` pairs in the data, `draw(lang)` textures (§7) |
| Audio | `src/audio/*` |
| AI agent | `src/ui/assistant.js` (interface), `src/ai/local-faq.js` (catalogue mode; behaviour and Q/A audit in `docs/SHOPKEEPER.md`) |
| Knowledge base | `src/data/knowledge.js` (generated from the data) |
| Backend communication | `src/ai/client.js` → `worker/index.js`, `worker/providers.js`, `worker/prompt.js` |
| Settings | `src/core/storage.js`, the menu in `src/ui/header.js`, `src/audio/sound-controls.js` |
| Resource loading | `src/scene/prefetch.js`, `assets.js`, `textures.js`, `shop.js`, `upgrade.js` |
| Performance | `src/scene/quality.js` (tiers), `governor.js` (adaptive), `upgrade.js` (trial), `docs/PERFORMANCE.md` |
| Errors | §9 failure paths: `index.html` boot safety net, `src/main.js` fallbacks, `src/ui/toast.js`, WebGL context loss in `world.js` |
| Deployment | `.github/workflows/pages.yml`, `ci.yml`, `scripts/check.mjs`, `scripts/sync-static.mjs`, `docs/DEPLOY.md` |

| Requirement | Status | Evidence |
| --- | --- | --- |
| §16 Technology choice documented | done | §1 of this file |
| §16.1 Separate modules | done | table above. One overlap to know: `src/scene/world.js` is the composition root and still holds some layout and event glue (≈ 1 170 lines). |
| §16.2 Data separate from the 3D; adding a project touches no camera or bin code | done | records and crates are built from `PROJECTS`; the camera reads only `layout.js`. Per-project *art* tables exist (drawn sleeves in `artwork.js`, search words in `local-faq.js`) and are optional; `npm run check` fails if they name a project that no longer exists. Limit: 6 featured records per category crate (`docs/CONTENT.md`). |
| §16.3 GLB/glTF | done | `assets/shop/shop.glb` (Blender-built, meshopt) + `shop.glb.gz` |
| §16.3 Texture compression | done (WebP), doc | WebP textures and a decor atlas, sized per tier. KTX2/Basis is not used: it would add a WebAssembly transcoder to every load, for GPU-memory savings this small scene does not need. |
| §16.3 Optimisation, progressive loading | done | per-tier asset sets, prefetch during the intro, high-tier upgrade after arrival (`docs/PERFORMANCE.md`) |
| §16.3 Material reuse, instancing | done | shared materials (`materials.js`), `InstancedMesh` in `records.js`, `room.js`, `props.js`, `paper.js`, `festoon.js`, `world.js` |
| §16.3 Baked lighting | done | lightmaps baked in Blender for the static shop |

### §17 GitHub Pages and deployment

| Requirement | Status | Evidence |
| --- | --- | --- |
| Clean repository, README, `.gitignore` | done | `README.md`; `.gitignore` covers `node_modules`, `.env*` (except `.env.example`), `.dev.vars*`, `.wrangler` |
| Build configuration | done, doc | no build step by design (§1); `npm run vendor` regenerates the vendored libraries; `npm run sync` the generated HTML |
| Deploy configuration, Actions workflow | done | `.github/workflows/pages.yml` (check + test, then publish the runtime files only, deploy retried); `ci.yml` on branches and PRs |
| Base path, root not assumed to be `/` | done | relative paths everywhere (`npm run check` fails on a root-relative path); absolute URLs come from the canonical URL only (`docs/DEPLOY.md`) |
| 404 page | done | generated `404.html`: absolute links, own CSP, `noindex`; the dev server serves it like Pages |
| Cache behaviour | doc | Pages' 10-minute cache and unhashed names: consequence and mitigation in `docs/DEPLOY.md` |
| GLB on Pages | done | `shop.glb.gz` inflated in the browser (Pages does not compress binary types), plain `.glb` fallback |
| Publishing instructions, fresh clone | done | `docs/DEPLOY.md` "From a fresh clone to a published site" |
| Environment variables, `.env.example` without secrets | done | `docs/DEPLOY.md` table; `.env.example` / `.dev.vars.example` hold placeholders only |
| Separate backend documented | done | `docs/BACKEND.md` |
| No secrets in the frontend or the repository | done | check scan + history scan (§8) |
| Live headers verified | not checked here | the live site is not reachable from the build sandbox; the GitHub-documented behaviour is assumed |

### §20 SEO and professional presentation

| Requirement | Status | Evidence |
| --- | --- | --- |
| Title, meta description | done | `index.html` (FR), `texte.html` (FR), `text.html` (EN), each with its own |
| Canonical, hreflang | done | canonical on each page; `hreflang` fr / en / x-default between the text pages and in `sitemap.xml` |
| Social sharing, preview image | done | Open Graph + Twitter cards on every page, in the page's language; `assets/og-image.jpg` 1200×630 with a described `alt` |
| Structured data | done | JSON-LD generated from the data: `WebSite`, `Person` (name, headline, configured links, skill families), the projects as `CreativeWork` (year only when known), the SOPP Agents as `WebApplication`. No unconfirmed fact (education, internships, music figures), no e-mail until configured; `tests/seo.test.mjs` enforces it. |
| `robots.txt`, `sitemap.xml` | done | generated from the canonical URL |
| A non-3D version; projects found without WebGL | done | `texte.html` / `text.html` (static, no script, linked from the intro, the menu, the noscript block, the fallback and the footer), the 2D collection `?mode=2d`, the crawlable summary in `index.html` |
| Who / skills / work / CV / contact quickly | done, owner | the text version's table of contents; the CV and e-mail are owner items |
| Lighthouse (local, Chromium headless) | done | Lighthouse 12, headless Chromium, local server. `index.html` (low tier), `texte.html`, `text.html`: accessibility 100, best practices 100, SEO 100 each (before phase 20, `index.html` had best practices 82). Remaining informational notes: the CSP is a `<meta>` (Pages cannot send headers), and its `script-src` lists two YouTube hosts (the IFrame API cannot be loaded by hash). No source maps are shipped for the minified three.js (≈ 4 MB more on Pages). |

### §21 Content management

| Requirement | Status | Evidence |
| --- | --- | --- |
| Projects from data, nothing hard-coded | done | `src/data/projects.js`; counts computed everywhere |
| The brief's fields | done | id, slug, year, categories (first = main), title, short, context, challenge (problem), goals, role, work, tools, skills, outcome (results), collaborators, images, videos, documents, links, externalUrl, cover (front / back), visualStatus. Name = `title`; FR/EN summary = `short`. No publication status: refused by check (no draft mode in the site). `goals` is rendered in the text version only for now. |
| Empty fields hidden | done | every renderer skips absent / empty fields |
| Same for links, languages, CV, career, apps, knowledge | done | `profile.js`, `applications.js`, `music.js`; knowledge generated from them |
| Step by step for the owner | done | `docs/CONTENT.md` §0 to §7 |
| Mistakes caught by `npm run sync` + `npm run check` | done | missing translation (deep), unknown field, missing file, broken id, unflagged historical fact, stale generated file; a negative test injected 10 mistakes and all were caught |
| Provisional information identifiable and replaceable | done | `confirmed: false`, `visualStatus: "provisional"`, `null` fields, `PROFILE_PENDING` (printed by check) |

### §22 Security and data protection

| Requirement | Status | Evidence |
| --- | --- | --- |
| No API key in the frontend; no secret in the repository or its history | done | §8 |
| No sensitive data in public files | done, owner | no address, phone or birth date; the e-mail is absent until confirmed. The candidate e-mail from the previous portfolio is still in two old commits and in `tests/ai.test.mjs` (owner's call: it was already public) |
| No unnecessary collection; no tracker | done | §8; check fails on trackers |
| AI conversations not kept | done | Worker stateless, logs status codes only; the page forgets on reload (`docs/BACKEND.md` §6) |
| AI rate limit, endpoint protection, error handling | done, external | per-IP limit, daily budget (KV), origin allow-list, size limits, timeouts; real only once the Worker is deployed |
| Knowledge separate from instructions; not modifiable by visitors | done | `worker/prompt.js` vs `knowledge.js`; injection tests in `tests/ai.test.mjs`; adversarial questions in `docs/SHOPKEEPER.md` |
| CSP, `noopener` | done | §8; verified with 0 violations in every mode |
| No fake security, nothing claimed unverified | done | limits stated here and in `docs/BACKEND.md` (origin ≠ authentication; Pages headers) |
| Privacy note | done | "Vie privée / Privacy" section of the text version; `docs/BACKEND.md` §6 |

### §25 Deliverables

| Deliverable | Status |
| --- | --- |
| Complete, modular code | done |
| 3D environment | done (stylised procedural + baked shop; see §11 for limits) |
| Portfolio: 10 projects, categories, SOPP Agents rack, About, CV, Contact, FR, EN | done, owner (CV file, e-mail and social links pending) |
| AI agent: interface, architecture, backend, knowledge base, configuration, protection, services and costs | done, external (Worker deployment and a provider key; costs in `docs/BACKEND.md`) |
| Documentation: README, install, launch, development, build, deploy, environment variables, architecture, technologies, resource management, adding projects, known limits, maintenance | done: `README.md`, `docs/DEPLOY.md`, `docs/ARCHITECTURE.md`, `docs/PERFORMANCE.md`, `docs/CONTENT.md`, `docs/BACKEND.md`, `docs/SHOPKEEPER.md`, §11 here; maintenance: `npm run check` + `npm test` before every push, `npm run vendor` only to upgrade three.js or fonts, re-run Lighthouse and the a11y suite after visual changes |
| Verification list | this section and the phase sections above (§10) |

### §27 What must stay editable

| Item | Where | Without code change? |
| --- | --- | --- |
| New projects, removals | `src/data/projects.js` | yes (`docs/CONTENT.md` §1, §2) |
| Master 2 information | `profile.status`, `profile.education` | yes |
| Career information | `profile.experience` (`confirmed`) | yes |
| Updated CV | `assets/cv/` + `profile.cv` | yes |
| Professional links | `profile.contact` | yes |
| New music | the radio stream: `DEFAULT_VIDEO_ID` in `src/audio/youtube-music.js` (one constant); the owner's own records: `src/data/music.js` | one line of code for the stream; data for the records |
| Final visuals | `cover.front` / `cover.back` + `visualStatus` | yes |
| Art direction remarks | `docs/ART_DIRECTION.md`, palettes in the data (`artwork`) and `styles/app.css` tokens | tokens and palettes yes; scene changes are code |
| Provisional information identifiable | `confirmed: false`, `visualStatus: "provisional"`, `null`, `PROFILE_PENDING` | yes |

