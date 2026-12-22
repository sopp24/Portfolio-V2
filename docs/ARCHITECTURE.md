# Architecture

Adam Soppelsa — Projects Store is a static site: HTML + ES modules + one canvas. There is no bundler in the runtime path. GitHub Pages serves the repository files as they are; an optional Cloudflare Worker (`worker/`) is the only server-side piece.

The visual brief (art direction v2, "a video-club game hub, but by day") lives in [ART_DIRECTION.md](ART_DIRECTION.md): palette, type system, UI language, 3D language, cast and definition of done. This file describes how the code delivers it.

## 1. Technology decisions

| Decision | Why | Trade-off |
| --- | --- | --- |
| **No-build static ES modules** (`index.html` + import map → `src/main.js`) | Works on GitHub Pages from a sub-path with no toolchain; every file stays readable; a failed deploy cannot be caused by a bundler. | No tree-shaking of our own code (≈ 0.5 MB of source, served uncompressed-friendly text), no TypeScript. |
| **Three.js r187, vendored** in `vendor/three.module.min.js` + `vendor/three-addons.min.js`, produced by `npm run vendor` (`scripts/vendor.mjs`, esbuild) | No CDN dependency at runtime, exact version pinned, add-ons limited to the list exported by `scripts/addons-entry.js` (EffectComposer, RenderPass, ShaderPass, UnrealBloomPass, GTAOPass, OutputPass, SMAAPass, BokehPass, mergeGeometries, RectAreaLightUniformsLib, RoundedBoxGeometry, GLTFLoader + MeshoptDecoder for the baked shop; OutputPass and RectAreaLightUniformsLib are exported but not currently used: the grade pass replaces OutputPass). The import map maps `three` and `three-addons`. | Upgrading three means re-running `npm run vendor` and re-testing. |
| **Plain Three.js, not React / react-three-fiber** | Smaller payload and faster start (no React runtime, no reconciler); we own the render loop, which matters for the adaptive quality governor, post-processing order and the "frozen camera position" rule; the UI is ordinary DOM. | More imperative code than R3F. |
| **A Blender-built, light-baked environment + procedural dynamic objects** | The static shop (shell, ceiling, track lighting, crates and stands, ledges, counter, shelves, sofa, back window) and its outside (storefront, facade, pavement, street) are modelled by code in Blender (`scripts/blender/`, `npm run bake:shop`), their lighting baked by Cycles into an interior and a daylight exterior lightmap atlas (+ a light volume for the records in the crates), exported as a meshopt-compressed GLB + WebP lightmaps + CC0 tiling textures (`assets/shop/`, ≈ 3.5 MB on medium / high, ≈ 1.6 MB on low). Global illumination, soft shadows and AO come for free at runtime; the static scene is ~20 draw calls. Everything dynamic, interactive or localized (records and covers, apps, signs, tabs, turntables, characters, posters' art) stays procedural and is placed at the GLB's anchors. The only other binary assets are the fonts (≈ 230 KB) and the baked characters (`assets/characters/`, see `docs/CHARACTERS.md`). | Changing the static layout means re-running the bake (≈ 15 min for the 2K + exterior atlases and the volume on 4 CPU cores); the bake is lit for the shop's own lights (the "lights off" state only dims it). |
| **Web Audio synthesis** for SFX/ambience (`src/audio/`) | No audio files to license or download. | Sounds are synthetic; a listening pass by a human is still needed. |
| **YouTube IFrame API** for the music | Official, no re-hosting. | Needs a visible 200×200 player; random start is best-effort (see `src/audio/README.md`). |
| **Cloudflare Worker proxy** for the AI | The provider key can never be in a public static site. | An external account and a key are required for a real AI (see `docs/BACKEND.md`). |

### The baked shop (`assets/shop/`, `src/scene/shop.js`)

1. `src/scene/layout.js` is still the contract: the Blender build reads it (through `scripts/blender/export_layout.mjs`), so the baked
   furniture and the procedural objects agree on every coordinate. Changing the layout = edit `layout.js`, `npm run bake:shop`, commit `assets/shop/`.
2. `shop.js` loads `shop.json` + `shop.glb` (GLTFLoader + MeshoptDecoder, vendored in `scripts/addons-entry.js`), builds one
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

## 2. Module map

| Path | Responsibility |
| --- | --- |
| `index.html`, `styles/app.css` | Document shell, import map, meta (description, OG, `assistant-endpoint`), accessible 2D fallback markup, all overlay UI styling (tokens on `:root`, see §2.1). |
| `assets/fonts/` | `fonts.css` (the only `@font-face` file) plus the 11 vendored woff2 files and the three `OFL-*.txt` licences (see §2.1). |
| `src/main.js` | Entry. Imports `src/app.js`. |
| `src/app.js` | Orchestrator: boots the world, wires UI ↔ world ↔ audio ↔ AI, intro/loading states, first-visit memory, language, mode switching (3D / 2D). |
| `src/core/i18n.js`, `src/core/storage.js` | UI strings (FR/EN) and language helper; safe `localStorage` wrapper (private-mode safe). |
| `src/ui/*` | DOM only: `dom` (helpers: `$`, `h`, `ico`, focus trap, clock), `intro` (closed/open screen, entry with/without sound, returning-visitor shortcut), `header` (Esc / mobile menu drawer), `hud` (hover label, keycap hint chips, status chip, touch buttons), `record-dock` (flip / open / details / put back), `panels` (project liner notes, about, contact, CV, app panel), `assistant` (chat), `directory2d` (accessible 2D collection), `radio` (the visible YouTube player card), `toast`, `stats` (the `?stats=1` overlay: fps, 1 % low, frame / CPU ms, tier, render scale, draws, triangles, GPU, copyable one-line report; imported only when the parameter is present, see `PERFORMANCE.md`). |
| `src/scene/world.js` | `createWorld()`: renderer, assembly, intro/outro camera choreography, render loop, quality governor, event emitter, public API. Phase 12: the governor turns the painting filter off first (`effectOn` / `disableEffect` / `enableEffect`), `stats().paint` reports it. Phase 13: the auto-upgrade (`upgrade.js` decisions; `switchTier` preloads high's passes, waits for a still camera and renders the new tier's first frame in the same task), `stats().auto`; the render body is `tick()`. |
| `src/scene/upgrade.js` | Phase 13, pure logic (unit-tested in `tests/upgrade.test.mjs`): the auto-upgrade from medium to high. Refresh rate and 1 % low from frame times, a stable 9 s baseline, a 7 s trial after a 2 s warm-up, keep / revert verdicts, who may try (manual tier, saving hints, low battery, a recent failure) and the per-device record (`localStorage` `store.autoTier`, try/catch). `quality.js detectTier` starts on high when the record says so. |
| `src/scene/shop.js` | The baked shop: loads `assets/shop/` (GLB, interior + exterior lightmaps, light volume, sky, textures, manifest), lightmapped materials, the fascia lettering, anchors, colliders, the lights-on ramp of the bake and the street's eye adaptation, the light-volume shader patch for records and sleeves (`patchVolumeMaterial`), the shop probe capture (`captureShopProbe`). Phase 14: `fetchBakedShop` requests every file at once (world.js starts it before its CPU-bound setup and passes the result to `loadBakedShop`); `DEFERRED_TEXTURES` / `loadShopTexture` for textures of meshes hidden from the start. Phase 11: the shipped lightmaps are painted offline (`scripts/blender/paint_light.py`); when `shop.json` marks them `painted`, the lightmapped materials only multiply the texel (no runtime cel ramp). Phase 12: a painted diagonal glint on baked glass (`GLASS_GLINT`, mirror reflection turned down) and a gentle, unbanded ramp for the light volume (`PAINT_LIGHT.volume`) so moving sleeves and cards never step between bands. |
| `src/scene/layout.js` | Single source of truth for geometry: room, camera, the owner's-plans floor plan (`CRATE`, `ISLAND` head rows + tail, `WALL_UNIT` / `WALL_RUNS`, `LEDGE`, `CD_RACK`, `BACK_WINDOW`, `NEON_SIGN`, `CEILING`), counter, shopkeeper, sun direction, floor-AO footprints. See §5.1. |
| `src/scene/shopfit.js` | The owner's-plans shop fit: white crates on blue racks, the central island (two rows of category crates holding the project records at its front end, filler crates behind), the two wall runs with their LP ledges, gold records and vinyl clocks, hand-lettered category cards and divider tabs. All tabs, cards, gold records, clocks and stored-record strips are cells of ONE localized atlas (one material, one draw); coloured tape strips share one palette material. **Baked shop:** the crates, stands, storage boxes and ledge boards come from the GLB; this file keeps the records, filler sleeves, tabs, cards, face-out covers of the procedural fallback, gold records and clocks. |
| `src/scene/room.js` | Floor (grey patterned tiles, baked AO), sponge-painted walls (one mural per wall with the racks' and ledges' shade baked in), coffered ceiling (deep-blue recesses, sky-blue beams, fluorescent tubes), the blue gridded back window, storefront, animated doors, open/closed card, exterior facade/street/sky. **Baked shop:** only the glass, the animated doors (green paint, brass), the open/closed card, a chalkboard A-frame, the sky dome (the bake's panorama on low, the procedural painted sky of `sky.js` on medium / high, `setSkyQuality`), passers-by and cars (`makeCar`) are built here; the storefront joinery and the street are in the GLB. The procedural-only builders (floor AO, murals, coffers, back window, exterior) live in `room-procedural.js`, imported by `world.js` only when the baked shop is not used. |
| `src/scene/sky.js` | Phase 10: the painted sky as a shader on the dome (`createSkyMaterial`): sun-side gradient and glow, horizon strata, up to 24 cel-shaded cumulus clouds built from billows (`planClouds`, seeded, sun azimuth from the bake manifest) stored in a small float texture, slow drift (none with reduced motion). Resolution-independent, so the sky stays crisp from the street. Drawn after the opaque scene (early-z). Phase 12: a distant painted town on the horizon (two hazy layers of roofs, chimneys and tree masses, below 7 degrees only), taller cumulus. |
| `src/scene/furniture.js` | Posters and the two interactive framed prints, counter + staff-picks wall (hero backdrop behind the boss), the CD rack, the window display. **Baked shop:** only the two interactive prints and the window display (the counter, staff-picks wall, CD shelf and static posters are baked). |
| `src/scene/details.js` | Game-hub accents: counter toe-kick neon, the neon vinyl, sticker accents, entrance mat, the big vinyl by the door, the belt runner. v2 is clean (no grime or scuffs). **Baked shop:** skipped. |
| `src/scene/dressing.js` | Shop dressing (brief §3.3), baked or procedural: CDs and cassettes in the baked cube shelf (one generated spine atlas, 1 batched draw), hand-written price tapes, stickers on the furniture (sticker atlas), notes on the counter (shop-fit atlas), and the shopkeeper's objects with a story (pick kind `story`: the baked cash register through an invisible pick box, the Walkman, the day-one photo, the orders notebook, the "Winehouse" cassette easter egg; one shared localized material, one mesh each). |
| `src/scene/paper.js` | Phase 9b: generic **paper cutouts** in 3D. `loadPaperAtlas(base, { low })` loads `<name>.json` + its atlas; `createPaperCards(atlas, cards, opts)` builds one InstancedMesh for the cards (alpha-tested, unlit, painted colour × per-card tint, gentle sway from the pivot, modes fixed / billboard / flutter / turn (keeps its authored angle and turns only past a limit, so it never thins edge-on), optional crossed pairs (`cross`), fog) and one for their faint shadows (blurred silhouette behind the card, or a soft ground ellipse): 2 draws per layer. The cards write the postfx mask 0.25 (no ink, no smoothing: the painted cream paper edge is their line), 0.15 for cards that sway (the TAA resolve keeps more of the current frame there: no ghosting). Reusable by anything that wants the paper-edge look. |
| `src/scene/festoon.js` | Phase 14: festoon string lights along two ceiling cross beams (one instanced bulb mesh, one halo point cloud, one line set), brightness driven by the shop lights (`lighting.js`). |
| `src/scene/greenery.js` | Phase 9b: the greenery and small life of the shop and the street as paper cutouts (atlas `assets/sprites/decor/`, painted by `scripts/blender/decor_sprites.py`): an inside layer and an outside layer (joins the street meshes skipped when the storefront is out of view); repaints the plane tree's crown (its 3D leaves are hidden from the first frame, and shown again only if the atlas fails). |
| `src/scene/props.js` | Turntable, counter clutter, speakers, lucky cat, CV folder + business cards, SOPP Agents rack, about corner (corkboard, guitar, keyboard, own records), listening corner, plants. |
| `src/scene/people.js` | Places the shop boss (the interactive AI host: head/eyes track the camera, breathing, blinking, jaw while talking, wave/gestures) and the two decorative 1980s customers; falls back to `people-legacy.js` (old procedural stand-ins) if the baked files cannot load. The 3D characters (`?chars=3d`) and the legacy stand-ins are dynamic imports: not fetched by default. The cast and the likeness rule (original faces, clothing-only references) are in `ART_DIRECTION.md` §6; the sculpt and bake pipeline in `CHARACTERS.md`. |
| `src/scene/character.js`, `character-core.js` | Loader for the baked characters (quantised binary + JSON manifest), skinned meshes + 18-bone skeleton, character materials (skin with optional matte finish, leather, denim, nylon, metal, hair, cloth; triplanar detail faded by footprint, tiered), procedural eyes with lids, face animation. See `docs/CHARACTERS.md`. |
| `src/scene/records.js` | The physical record (phase 14: one rigid sleeve box with a painted spine and open edge, gouache wear on the cover, a disc with its painted label inside; the lazy back texture and a sharper one while in hand), the empty-slot shadows, instanced filler sleeves (and the spring that parts them round a pulled record). Phase 12: `paintedDiscGlint` (two soft painted wedges of light on a vinyl face, facing the viewer, steady while the disc spins; also used on the turntable by `props.js`). |
| `src/scene/artwork.js`, `assets.js` | Canvas artwork: one composition per project sleeve, the sleeve's verso (phase 15 `drawProjectBack`: title, summary, labelled rows and an invitation to the full notes, sized to read in hand without zooming; owned with the record handling), decorative covers/posters/stickers atlases (fictional bands), app cases, sign boards. |
| `src/scene/textures.js`, `materials.js`, `environment.js`, `util.js`, `kit.js` | Procedural PBR texture sets (graphic floor, colour-blocked walls), material library, the daylight PMREM environment (cool lavender sky, warm sunlit floor bounce), noise/canvas/batching helpers, sign/bin/contact-shadow helpers. |
| `src/scene/reflection.js` | Planar floor reflection (high tier only): the room is drawn once more through a mirror into a reduced-resolution mip-mapped HDR target and blended into the floor shader with a Fresnel term, a roughness-driven blur and an edge fade. The ceiling, characters, shafts and dust are left out of the mirror pass. |
| `src/scene/lighting.js` | The day rig (`DAY_SUN`): a low, warm, shadow-casting sun through the windows, a cool shadow-free sky fill and street bounce for coloured shadows, a hemisphere whisper, invisible ceiling spots (they read as the tubes' light), practical lamps, the SIDE A neon over the back window and the window neons, light shafts, dust motes, a shadow-only leaf canopy (dapple), a cool rim spot on the boss; lights-on/neon-on ramps. **Baked shop:** no shadow maps, fills, bounces or shafts; a few shadow-free spots copied from the baked track spots (`TRACKS.spots[].live`), the sun for the street only (`setInside`), the neons; the shop-lights ramp drives the lightmap intensity (`shop.js setLevel`). Phase 12: on low, a warm depth haze through the baked materials' fog (`quality.lowHaze`), no extra pass. |
| `src/scene/postfx.js` | Composer chain (GTAO → bloom → DOF → one **grade** pass, + SMAA on medium). GTAO, Bokeh and SMAA come from `vendor/three-addons-extra.min.js`, loaded by `loadExtraPasses(quality)` only for a tier that uses them. Phase 8: the grade pass also runs the **paint stage** (soft Kuwahara smoothing, depth ink lines, paper tooth; `quality.paint`), skipped on pixels flagged crisp by `markCrisp` (alpha 0.5 in the scene target: sleeves, signs, cards, posters, neon boards). The grade pass does exposure, contrast, split tone, vibrance, a colour-preserving tone map, sRGB encoding, tinted vignette, grain, optional unsharp mask and FXAA-lite (low tier) and the fade; no chromatic aberration. Phase 11: painted aerial perspective (`uHaze`) and a world-anchored hand wobble of the decor's edges (`uWobble`), both from the ink's depth texture, skipped on masked pixels (text, covers, neon, characters, cards). Phase 9: the depth **ink** (`INK_GLSL`) runs inside the TAA resolve when TAA is active (anti-aliased, no jitter shimmer), else in the grade; on the decor it is a faint soft darker painted edge (`paint.edgeSoft`, no crease lines). `markNoInk` (alpha 0.25: no ink, no smoothing) is applied by `world.js` to every mesh under an ancestor with `userData.noInk` (the characters' contract). Phase 12: `createPaintPass` (medium / high, `quality.paint.akf`): a half-resolution structure-tensor + anisotropic Kuwahara pass after TAA and bloom, upsampled edge-aware in the grade over the decor only (masked pixels keep their own colour and are never sampled into it); it replaces the grade's 16-tap Kuwahara. The TAA copies its resolve back with an alpha-preserving shader (a `MeshBasicMaterial` copy forced the mask to 1). Phase 13: the ink varies its weight along a line, draws creases where heavy and breaks off (world-anchored noise); the TAA resolve flags inked decor pixels (alpha 0.88) so the painting filter keeps thin lines; a world-space colour-pencil layer in the grade (`pencilTexture`, `quality.paint.pencil`); the unsharp mask only touches crisp pixels when the painting filter is on. |
| `src/scene/quality.js` | Tier table (`high` / `medium` / `low`): every effect and resolution is a field of the tier, so new effects are gated in one place; device detection (including software / integrated GPU classes), `?quality=` override, step-down. |
| `src/scene/interaction.js` | Picking, hover reaction, the record in hand (pull out of the slot with the neighbours parting, arc to the camera, flip, open, put back; poses fitted to the screen area the dock and the liner notes leave free; zoom and pan on the held record), hints markers, recommendation pulses. |
| `src/scene/record-core.js` | Phase 14, pure logic (unit-tested in `tests/record.test.mjs`): the record-handling state machine. Four channels (carry: slot -> pulled -> in hand; flip; open; notes reveal), the rules between them (open only in hand and front or back up, close before turning or putting back), the double-click guard, drag / swipe turning, reduced motion (instant states) and the events that drive the sounds and the screen-reader messages. |
| `src/controls/look.js` | Fixed-position look controls (mouse, touch, pinch, gyro, keyboard, programmatic look-at): touch devices and the "fixed view" option. |
| `src/controls/walk.js`, `walk-core.js` | Desktop first-person walking (WASD / ZQSD, arrows, pointer-lock mouse look, Shift to walk faster, subtle head-bob), circle-vs-box collisions against `world.getColliders()` (the baked shop's `collider:*` boxes; `layout.js FOOTPRINTS` as the fallback), programmatic glides (look at a point, walk up to the counter for the chat). `walk-core.js` is the pure maths, unit-tested under node. |
| `src/audio/*` | `createAudioEngine()`; see `src/audio/README.md`. |
| `src/ai/*` | `createShopkeeperClient()` (Worker call with fallback) and `local-faq.js` (deterministic catalogue mode). |
| `src/data/*` | `projects.js`, `applications.js`, `profile.js` (validated content), `knowledge.js` (derives the shopkeeper knowledge base from them). Pure modules: no DOM, importable by the Worker. |
| `worker/*` | Cloudflare Worker proxy (`index.js`, `prompt.js`, `providers.js`); see `docs/BACKEND.md`. |
| `scripts/*` | `serve.mjs` (dev server), `vendor.mjs` + `addons-entry.js` / `addons-extra-entry.js` (vendor build: three.js, the core add-ons and the on-demand extra passes, the 11 fonts and their OFL licences), `check.mjs` (checks), `sync-static.mjs` (crawlable summary block; phase 14: also the `PRELOAD` block of `index.html`, the module graph as `modulepreload` hints), `characters/` (sculpt + bake pipeline, `npm run bake:characters`), `blender/` (the baked shop: layout export, texture fetch, Blender build + bake, `npm run bake:shop`; `paint_light.py` paints the baked light offline, `build_shop.py --stage paint`; see `scripts/blender/README.md`). |
| `tests/*` | `ai.test.mjs` (shopkeeper knowledge, FAQ, Worker) and `ui.test.mjs` (UI guards: fonts on disk = `fonts.css` = `vendor.mjs` = `package.json`, no retired family named in the shipped code, FR/EN string parity and every translation key used exists), both node:test; `visual/harness.html` (loads the world for headless screenshots) and `visual/character.html` (single-character viewer). |

### 2.1 Type system and UI layer

Three families, self-hosted from `@fontsource` (SIL OFL 1.1), declared once in `assets/fonts/fonts.css` and used everywhere, DOM and painted in-world text alike:

| Role | Family | Weights | Where |
| --- | --- | --- | --- |
| Display, titles, signage | **Unbounded** | 400, 600, 800, 900 | intro title, dialog / panel headings, neon and sign boards, sleeve lettering (`--f-display` in CSS, `FONT.display` in `src/scene/artwork.js`) |
| UI, body | **Space Grotesk** | 400, 500, 600, 700 | buttons, paragraphs, chat, liner notes (`--f-ui`) |
| HUD, labels, numbers, keycaps | **JetBrains Mono** | 400, 500, 700 | status chip, kickers, chips, hint keycaps; in-world small print and tags (the retired `FONT.marker` / `FONT.type` keys of `artwork.js` alias to it) (`--f-mono`) |

Adding or changing a weight is three edits kept in sync by `tests/ui.test.mjs`: the `@font-face` line, the `fonts` list in `scripts/vendor.mjs` (then `npm run vendor`), and the `@fontsource/*` entry in `package.json`. The v1 faces (a poster/condensed set, a typewriter face, a script face and a commercial display face with a licence question) are gone from the repository, the vendor script and the credits; a test fails if one is named again in the shipped code.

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
  image-based light of everything else is ONE cube capture of the lit baked shop taken at load (`captureShopProbe`, from the island's
  centre), so records, apps and characters sit in the same warm light; the street outside keeps the daylight stand-in of `environment.js`.
- **Direct light** (baked shop): no shadow maps. A few shadow-free spots copy the baked track spots that light dynamic objects (`TRACKS.spots[].live`:
  2 on low, 4 on medium, + rim and neon spill on high); on baked surfaces they only add specular. The sun only lights the street: it fades
  out as the visitor comes in. Contact-shadow decals ground the characters. (Procedural fallback: the daylight rig below.)
- **Direct light** (procedural fallback, `?procedural=1`): one shadow-casting directional "sun" aimed through the storefront, a shadow-free cool sky fill and street-bounce points, a warm floor bounce, 1–4 ceiling spot lights, a few practical point lights (counter, lamp, neon). Neon and shop lights ramp on during the opening sequence.
- **Volumetric look**: additive light-shaft ribbons (custom shader with a camera-distance fade) and GPU-animated dust motes; no ray-marching.
- **Baked ambient occlusion**: furniture footprints and wall edges are baked into the floor's `aoMap`; soft contact-shadow decals elsewhere.
- **Draw-call budget**: `StaticBatcher` merges every static prop per material; filler record sleeves are one `InstancedMesh` with a per-instance atlas cell (patched shader); plants are instanced leaf cards; poster / decor / sticker quads share atlas materials.
- **Floor**: the glossy graphic floor mixes a planar reflection on the high tier (`reflection.js`) and the IBL on the others.
- **Post chain**: `RenderPass` → `GTAOPass` (high only, half resolution) → `UnrealBloomPass` (high / medium) → `BokehPass` (only while a record is held, high only) → one **grade** pass (exposure, contrast, split tone, vibrance, colour-preserving tone map, sRGB, vignette, grain, unsharp mask, FXAA-lite on low, fade) → `SMAAPass` (medium only).
- **Tiers** (`quality.js`): see `docs/ACCESSIBILITY_PERFORMANCE.md`. Detection classes the GPU (`software` → low, `integrated` → medium at most, otherwise by cores / memory / pointer type). A governor in `world.js` samples frame time every ~1.2 s; two consecutive slow samples lower the pixel ratio first, then step the tier down (`high → medium → low`) and rebuild the composer. It never steps up by itself; phase 13: a separate auto-upgrade (`upgrade.js`) may offer high to a medium device with headroom (one measured trial, remembered per device; a manual tier always wins). Shadow maps are refreshed every 2nd or 3rd frame (the room is static; only characters, doors and the leaf canopy move, slowly) and the low tier skips small shadow casters. The 60 fps target on a mid-range laptop is the goal of the next phase and has not been measured.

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
- **Sight-lines** (fixed camera, home pitch -2°, fov 55): row 1's cards stay inside the frame's bottom edge at 1280×720; row 2's covers clear row 1's stacks; the boss, the turntable, the CV folder and the contact cards are not occluded by the island or the customers. Moving any of the head values means re-checking these from the home pose.
- **Batching**: crates and rack parts are plain boxes (12 triangles, ~500 of them) in the static batch; every filler sleeve (~2300) is an instance of `ctx.filler` (capacity 2600, 6 draws per pass whatever the count); tabs, cards and wall art share one atlas material. The ceiling (beams, housings, tubes) is three batched draws plus the coffer plane.

## 6. Interaction model (`interaction.js`)

- Interactive objects are registered as **pick roots** (`ctx.pickRoots`), each with `userData.pick = { kind, id }`: `project`, `music`, `app`, `shopkeeper`, `poster` (with `title` and, for the décor nods, `project`), `cv`, `contact`, `about`, `secret` (cat), `turntable`, `story` (the shopkeeper's objects: a toast with their décor story, see `dressing.js`). A pick box may be an invisible mesh (raycasts hit it, the renderer skips it): the baked cash register.
- Hover = pointer ray (mouse) or tap ray (touch). Reaction is physical only: records lift 3 cm, app cases slide out, small props scale slightly. No outlines or icons; the optional "hints" mode shows soft markers and is off by default.
- Records and app cases are **presented**: lifted out of the bin along an arc, flown to the camera at a distance computed from FOV/aspect so the sleeve fills ~56 % of the screen height (width-limited on portrait), then handled: drag to spin (snaps to front/back), flip to Side B (liner notes), open (hinged cover swings, disc slides out, inner spread = tracklist/credits), return (reverse arc into the exact slot). Detail textures are generated lazily/idle, per language.

## 7. Localisation

Two mechanisms: DOM strings come from `src/core/i18n.js`; everything *painted inside the 3D scene* (the shop-fit atlas of category cards and divider tabs, about plaque, CV folder, contact card, rack header, app cases, liner notes) is a **localized canvas texture** registered in `ctx.localized` with a `draw(lang)` function; `world.setLanguage(lang)` redraws them all and invalidates the record detail cache. Content strings live in the data files as `{ fr, en }` pairs and are validated by `scripts/check.mjs`.

## 8. Security model

No key, token or secret exists in the browser or the repository (`scripts/check.mjs` scans for common patterns). The AI call is `browser → Worker → provider`; the Worker holds `AI_API_KEY` as a Cloudflare secret, enforces an origin allow-list, request limits, rate/budget limits, and keeps instructions separate from knowledge. Origin checks are not authentication: see the threat model in `docs/BACKEND.md`. Nothing is persisted server-side. Local storage holds only preferences (language, sound choice, first-visit flag, quality).

## 9. Failure paths

- **No WebGL2 / shader or context failure** → the 2D directory (`directory2d`) is shown with the same categories, records and applications; a status line explains why.
- **Context lost** → `world` emits `context-lost`; the app switches to the 2D directory (re-tested in phase 10 with `WEBGL_lose_context` after a hidden tab: no page error).
- **Reduced motion** (`prefers-reduced-motion`) → no sway, short transitions, no camera drift.
- **Slow device** → pixel ratio then tier step-down (see §4).
- **Audio / YouTube / AI unavailable** → each reports its state; the visitor sees the status, nothing blocks browsing. AI unreachable → catalogue mode, labelled as such.

## 10. Known limitations

- Performance has been measured only in headless Chromium on a software renderer (SwiftShader): no frame-rate claim exists for real hardware. See `docs/ACCESSIBILITY_PERFORMANCE.md` for the protocol.
- All sleeves are **provisional generated artwork**; `visualStatus: "provisional"` marks them. `cover.front` / `cover.back` are consumed by `records.js` (see `docs/CONTENT.md`) but have not been exercised with a real image yet.
- Project data has no `images`/`videos`/`documents`/`externalUrl` fields yet, although the brief lists them.
- People and furniture are stylised procedural models, not GTA-class photoreal assets (the characters are sculpted and rigged, with eyes, blink, jaw and head tracking, but hair/cloth do not simulate and faces are simpler than a hand-made game hero); there is no screen-space reflection. The baked global illumination covers the static shop and street; the records and sleeves in the crates sample a baked light volume, the other dynamic objects (apps, props, characters, passers-by) get the shop probe and a few spots, not per-object GI.
- The YouTube random start depends on the stream exposing a DVR window; unverified from the build sandbox.
- The AI is real only after the Worker is deployed with a key; the answer quality was not tested against a live model.
- Sound effects are synthesized and were only checked for levels/clipping, not by ear.
- iOS Safari gyroscope/audio and low-end Android were not tested.
