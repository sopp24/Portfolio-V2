# Performance: the 60 fps budget

Target: **60 fps on an average laptop** (integrated GPU: Intel UHD / Iris Xe, AMD APU, Apple M-series base chip, NVIDIA MX), at the
laptop's native resolution, with the adaptive governor allowed to lower the resolution. Nothing here is a measured frame rate on real
hardware: this repository is built and checked with a software renderer. The budgets below are counted; the frame rate has to be
measured on the device with `HEADED=1 npm run perf` (see the end).

## Tier selection (`src/scene/quality.js`)

| GPU reported by the browser | Starting tier |
| --- | --- |
| Software rendering (SwiftShader, llvmpipe, …) | low |
| Phones and tablets (coarse pointer, small screen) | low (medium on high-end non-integrated) |
| Intel (except Arc), AMD APUs ("Radeon Graphics"), Apple M1/M2/M3 base chips, unnamed "Apple GPU" (Safari), NVIDIA MX | **medium** |
| Everything else (discrete GPUs, Apple Pro/Max/Ultra) | high |

`?quality=high|medium|low` forces a tier, and so does the menu ("Qualité 3D", stored). The governor can step a tier down at runtime,
never up. Phase 13: a device that starts on medium and has headroom is offered high by the auto-upgrade (`src/scene/upgrade.js`, see
"Auto-upgrade to high" below); a kept high is remembered and the next visit starts on high.

## Per-tier budget

The current numbers per tier, desktop and phone, are in "Audit, cleanup and robustness (phase 17)" below. The table here is the phase-2
budget work: counted with the probe on the home view (one full frame including the sun's shadow pass), 1280×720, before (`main` at the
end of phase 1) and after phase 2:

| Tier | Lights per lit pixel | Draw calls (shadow pass) | Post passes | Resolution cap |
| --- | --- | --- | --- | --- |
| high | 23 → 23 | 1446 (435) → 979 (255) | scene + GTAO + bloom + grade, 4× MSAA, planar reflection | DPR 2 |
| **medium** | **20 → 9** | **805 (277) → 550 (181)** | scene + bloom (half resolution) + grade with FXAA-lite (was + SMAA, + sharpen) | DPR 1.5 |
| low | 16 → 6 | 653 (145) → 464 (109) | scene + grade with FXAA-lite | DPR 1.25 |

What changed:

- **Light budget.** Every lit pixel evaluates every visible light, so the light count is the main fragment cost. Each light carries
  `userData.minTier`; `applyDetailBudget()` (world.js) hides the ones a tier cannot afford (they leave the shader's light loop; a manual
  step back up shows them again). Medium keeps the sun, the sky fill, the hemisphere, three ceiling spots (invisible since the phase 3 layout, read as light from the fluorescent tubes; the shopkeeper's key first), the
  SOPP rack spot, the counter lamp and one (merged) window bounce. The faint neon spills, the practical lamps' lights, the second bounce and
  the shopkeeper's rim light are high-only. The mean luminance of the home view is unchanged (0.564 vs 0.567).
- **Draw calls.** Light shafts are one mesh (32 → 1). A record standing in a bin draws only its sleeve: the disc and the gatefold faces
  are shown while it is held (11 → 4 draws per record, 9 → 4 in the shadow pass). Character parts are merged per material when loaded
  (about 23 → 7 meshes per character, in both passes). Customers skip the cornea shell and catch-light (never seen up close).
- **Post chain (medium).** SMAA (three full-screen passes) is replaced by the FXAA-lite already inside the grade pass, the unsharp mask
  is off, and the bloom mip chain runs at half resolution.
- **Characters.** Only the shopkeeper uses the hi mesh, and only on high; customers always use lo.

## The baked shop (phase 5)

The static environment is now a Blender-built, light-baked GLB (`docs/ARCHITECTURE.md`, `scripts/blender/README.md`). Its light is a
texture fetch: no shadow maps at all, fewer real-time lights, ~20 draws for the whole static shop. Counted with the probe (1280×720, one
full frame), the procedural shop of phase 4 (`?procedural=1`, still the fallback) vs the baked shop:

| Tier | View | Lights | Draw calls (shadow pass) | Triangles |
| --- | --- | --- | --- | --- |
| high | home | 23 → **7** | 955 (277) → **599 (0)** | 1.12 M → **541 k** |
| **medium** | home | 9 → **5** | 520 (179) → **308 (0)** | 462 k → **215 k** |
| medium | left (40°) / right (-50°) | 9 → 5 | 381 / 452 → **192 / 245** | 423 k / 438 k → **178 k / 193 k** |
| low | home | 6 → **3** | 435 (110) → **292 (0)** | 458 k → **215 k** |

- Real-time lights in baked mode: the street sun (fades to 0 inside, kept in the loop so no shader recompiles), the track spots that
  light dynamic objects (`TRACKS.spots[].live`: 2 on low, 4 on medium), + the shopkeeper's rim and the floor lamp on high. On baked
  surfaces they only add specular (the shader patch in `shop.js` drops their diffuse, already in the bake).
- Payload of the shop: medium / high ≈ 3.5 MB (GLB 0.37 MB with the outside, 2K interior lightmap 0.48 MB, 1K exterior lightmap
  0.13 MB, light volume 0.08 MB, textures ≈ 2.4 MB incl. sky and exterior); low ≈ 1.6 MB (1K interior and 512 px exterior lightmaps,
  512 px albedo, no normal / roughness maps). Add-ons bundle +74 KB (GLTFLoader + meshopt decoder).
- Phase 6 (realistic outside + records in the bake's light), medium, same probe: home 308 → **302** draws, 215 k → **210 k** triangles,
  5 lights (unchanged); left 192 → 183, right 245 → 236. The outside replaced ~50 procedural street draws by ~17 GLB primitives, and
  world.js hides them (with the street props and the sky) whenever the camera is inside and the storefront is out of the frustum: their
  bounding spheres hold the whole street, camera included, so frustum culling alone would draw them behind the visitor. The light volume
  costs one 3D-texture fetch per fragment of the sleeves and records, no extra draw.
- Load: one cube capture of the lit shop (`createShopProbeCapture`, ~7 small renders, spread over idle tasks during the intro since phase 15) replaces the daylight probe for dynamic objects
  and the floor's box-projected gloss; nothing per frame.
- The remaining cost at the home view is the dynamic layer: records, filler sleeves, tabs, apps, signs and the characters (~250 draws of
  the 308 on medium, and most of the triangles: the characters).

Open issues (honest): the passers-by are simple procedural figures (better proportions and everyday colours, but no faces or cloth);
the light volume is 6 cm coarse and has one direction per side (front / back), so it captures crate depth, wall shade and spot pools but
not the shadow of one record on its neighbour (a crevice term in the shader stands in for that); the view through the back window is a
drawn, blurred facade; the lightmap is a single 2K atlas (≈ 1-2 cm per texel on big surfaces, coarser on small parts),
so contact shadows of thin parts are soft; the "lights off" intro state only dims the bake (a second bake would be needed for a true
daylight-only state); no fps measured on real hardware.

## The painted look (phase 8)

Counted with the probe (medium, 1280×720, one full frame), `HEAD` before phase 8 vs after (the characters were being reworked in
parallel, so the triangle count also moves with their new meshes):

| View | Lights | Draw calls | Triangles | Post passes |
| --- | --- | --- | --- | --- |
| home | 5 → 5 | 307 → 258 | 213 k → 280 k | unchanged: scene, TAA (resolve + copy), bloom (half res), grade |
| left (40°) / right (-50°) | 5 → 5 | 183 / 240 → 154 / 197 | 175 k / 190 k → 266 k / 266 k | unchanged |

- The paint stage adds **no pass**: it lives in the grade pass (16 bilinear taps of Kuwahara smoothing + 5 depth taps for the ink lines
  + a few ALU ops for the paper on medium / high; paper only on low). The ink lines need a depth texture on the composer's scene target
  (no extra draw). The bloom threshold is lower and its radius wider (same passes). The crisp mask is the scene target's alpha (no pass).
- The painted light ramp is a few ALU ops in the baked materials' and the records' shaders (no texture).
- Flyers: ~40 quads more in the static mesh (same draws).
- Payload of the shop: medium / high 3.46 → **2.29 MB**, low 1.60 → 1.36 MB (painted textures compress far better than photo detail).
- Not measured: the frame time of the paint stage on a real integrated GPU (`HEADED=1 npm run perf`). If it is too heavy on a given
  laptop, `quality.medium.paint.paint = 0` drops the 16 smoothing taps and keeps the lines, or the governor steps down to low.

## Playable animated film, paper cutouts (phase 9)

Counted with the probe (medium, 1280×720, SwiftShader, one full frame; the characters were reworked into paper cutouts in parallel, so
the triangle count mostly moves with them):

| View | Draw calls | Triangles | Render CPU (median) | Post passes |
| --- | --- | --- | --- | --- |
| home | 258 → 257 | 280 k → 72 k | 2.3 ms | unchanged: scene, TAA (resolve + copy), bloom (half res), grade |
| left / right / front | 154 / 197 / — → 152 / 197 / 91 | 266 k → 58 k / 58 k / 51 k | 1.2–2 ms | unchanged |
| low, home | — → 240 | 72 k | 2.4 ms | scene, grade |

- **No new pass.** The edge (ink) needs no extra pass: it runs inside the TAA resolve when TAA is active (so the line is anti-aliased and
  does not shimmer with the jitter), else in the grade; 9 depth taps (thin + wide cross) and two value-noise lookups, only on pixels with
  a depth break. On the decor it is a faint soft darker edge (no crease taps used: `edgeCrease` 0). The cel ramp is ALU in the baked
  materials' shaders.
- **Paper cutouts: 2 draws per layer.** All cards of a layer are one InstancedMesh (unlit, alpha-tested, sway in the vertex shader) and
  their shadows another: inside layer 2 draws, street layer 2 draws (skipped with the street when the storefront is out of view), about
  70 quads. One atlas: `decor.webp` 222 KB (medium / high), `decor-1k.webp` 128 KB (low); 351 KB on disk with the json.
- **Load order.** The atlas is requested only after the shop's first rendered frame (`world.js loadGreenery`): it never delays first
  paint; the floor plants' colliders are static (`greenery.js GREENERY_COLLIDERS`) and join the shop's colliders at load.
- **Sunbeams** in the baked shop: one additive mesh (medium / high); dust motes 220 (medium) / 420 (high) / 0 (low).
- **Payload of the shop:** medium / high **2.28 MB** (phase 8: 2.29), low 1.40 MB (1.36); the painted sky is 83 KB, the lightmaps are a
  little larger with the sun's long patches (2K: 380 KB).
- Animation time is the world's clamped clock (`dt` ≤ 0.1 s): nothing jumps after a hidden tab.
- Not measured: frame time on a real integrated GPU (`HEADED=1 npm run perf`); the probe numbers are CPU submit cost under SwiftShader.

## Stats overlay, lighter load (phase 10)

### `?stats=1`: the stats overlay (`src/ui/stats.js`)

Add `?stats=1` to the URL (for example `index.html?stats=1`, or with `&tier=medium`). A small panel at the top right shows:

| Row | Meaning |
| --- | --- |
| fps | smoothed frames per second (exponential average of the frame time) |
| 1% low 10s | average fps of the slowest 1 % of frames over the last 10 s (and the plain average) |
| frame | smoothed frame time, and the worst frame of the last 10 s |
| cpu | time spent in the world's frame function (update + submit), smoothed; GPU time is not included |
| tier / scale | quality tier, pixel ratio and render scale as a share of the device pixel ratio (the governor moves both) |
| draws / tris | draw calls and triangles of the last frame (`renderer.info`, all passes) |
| gpu | renderer string (`WEBGL_debug_renderer_info` when the browser exposes it) |

**F3** or **`** (backquote) hides and shows it (ignored while typing in a field). **Copy** puts one line on the clipboard, to paste in
an issue or a chat, for example:

```text
SIDE A stats | tier medium | scale 1.00/1 dpr | 1280x720 css = 1280x720 px | fps avg 59.8 / 1% low 52.1 over 10.0 s | frame max 24.1 ms | cpu 2.31 ms | 257 draws, 72k tris | GPU ANGLE (…) | Chrome 158
```

It has no cost when absent: `app.js` imports the module only when the parameter is present, and the per-frame CPU timing in
`world.js` runs only after the overlay turns it on (`world.setProfiling(true)`). The overlay samples with its own `requestAnimationFrame`
and ignores hidden-tab gaps (≥ 1 s), so a tab switch does not pollute the 1 % low.

### Payload and load (before → after, medium, 1280×720)

| | Phase 9 | Phase 10 |
| --- | --- | --- |
| Transferred on load (medium, sum of fetched files) | 5.93 MB | 5.63 MB |
| Requests on load | 132 (6.07 MB raw) | 131 (5.76 MB raw) |
| JavaScript on load, raw / gzip | 2.02 MB / 642 KB | 1.67 MB / 495 KB |
| `vendor/three-addons.min.js` | 446 KB | 95 KB (+ 98 KB `three-addons-extra.min.js`, high tier only; 38 KB since phase 17, SMAA removed) |
| Last script loaded (20 Mbit/s, 40 ms RTT) | 2.22 s | 2.12 s |

What moved off the default load path (all through `import()`, no bundler):

- **Unused / high-only addons.** GTAO, SMAA and Bokeh moved to `vendor/three-addons-extra.min.js`, fetched by `postfx.js
  loadExtraPasses()` only when a tier enables AO, SMAA or depth of field (high), and again if the governor or the tier menu switches to
  such a tier later; OutputPass and RectAreaLight (never used) were dropped. `npm run vendor` builds both bundles reproducibly.
- **3D characters** (`character.js`, `character-core.js`, `character-toon.js`, about 55 KB of code plus 5.65 MB of meshes) load only with
  `?chars=3d`; **legacy people** (`people-legacy.js`) only when the drawn cast is unavailable.
- **Procedural shop** (`room-procedural.js`, 35 KB, split out of `room.js`): only with `?procedural=1` or when the baked shop fails.
- The sun-dappled 3D tree crown of the baked street is hidden from the start; it comes back only if the cutout atlas fails to load.

Load times under SwiftShader vary by ±20 % between runs (shader compilation dominates): medium, page to "ready" 15.0 s → 12.8 s; throttled run 13.9 s → 15.9 s (another agent's parallel character work added about 50 KB of scripts between the two runs). Treat
these as "no regression", not as a gain; the transferred bytes are the reliable number.

### Render cost (medium, probe, SwiftShader)

| View | Draw calls | Triangles | Render CPU (median) |
| --- | --- | --- | --- |
| home | 257 | 71.8 k | 2.3 ms (4.2 ms on shadow frames) |
| left / right / front | 105 / 130 / 87 | — | — |

- **Painted sky** (`src/scene/sky.js`, medium / high): a procedural shader on the dome instead of the 2K panorama, crisp at any
  resolution. Up to 24 clouds of ≤ 64 billows each in a float texture; each pixel tests a cloud's bounding box before its billows,
  and the dome is drawn **after** the opaque shop (`renderOrder` 50), so early-z leaves it only the visible sky pixels. Street view
  frame under SwiftShader: 395 ms (texture) → 409 ms (shader), +3.5 %; from inside the shop it costs only the windows. Low keeps the
  panorama texture (one fetch).
- **Paper cards that turn.** Floor, shelf and street plants are `turn` cards: they keep their authored angle and rotate in the vertex
  shader only by the part of the view angle beyond ±30–40°, so they never thin to a line; grass tufts and daisies are crossed pairs.
  No draw-call change (still one InstancedMesh per layer, a handful of extra instances).
- **TAA on swaying cards**: they write a distinct mask value (0.15), and the resolve gives the current frame at least half the weight
  there, so leaves do not ghost while the rest of the image keeps full accumulation.
- **Shader warm-up** uses `compileAsync` only when `KHR_parallel_shader_compile` exists (no console warning elsewhere).
- **WebGL context loss** shows the 2D collection (existing path, re-tested with `WEBGL_lose_context`); animation time stays clamped after
  a hidden tab.

## Pure painted background (phase 11)

Medium, 1280x720, SwiftShader probe (one full frame; CPU submit cost, not a frame rate):

| View | Phase 10 | Phase 11 |
| --- | --- | --- |
| home: draws / triangles | 257 / 71.8 k | 245 / 70.3 k |
| home: render CPU median | 2.3 ms | 1.7-2.8 ms (run-to-run noise) |
| left / right / front: draws | — | 144 / 194 / 87 |

- **Painted lightmaps cost nothing per frame, and save ALU**: the painter's ramp, colour shift, bounce glow, corners, wear and edge
  highlights are baked into the atlases offline (`paint_light.py`); the lightmapped materials no longer run the cel-ramp function per
  pixel (they multiply the texel). The painted atlases compress better: `lightmap-2k.webp` 380 → 271 KB, `lightmap-1k` 158 → 116 KB, exterior 122 → 105 KB.
- **Six 3D potted plants → paper cards**: about 3 draws each (pot, soil, leaf instances) leave; the cards join the existing instanced
  layers (no new draw). Net −12 draws on the home view.
- **Haze + hand wobble** (grade pass, medium / high): one depth tap and two value-noise lookups for the wobble, one extra colour tap where
  it applies, the haze reuses the ink's depth read. No new pass, no new render target.
- **Low tier sky**: the per-pixel painted sky now also runs on low: +2-10 % of a street frame under SwiftShader (178 → 182-197 ms; noise),
  nothing inside the shop except through the windows (the dome draws after the opaque scene).
- **Payload**: baked shop 2.28 → **2.14 MB** (medium / high), 1.40 → 1.34 MB (low); decor sprites 351 → **387 KB** (four new frames,
  budget 400 KB).

## Painted film background (phase 12)

Medium, 1280x720, SwiftShader probe (one full frame; CPU submit cost, not a frame rate):

| View | Phase 11 | Phase 12 |
| --- | --- | --- |
| home: draws / triangles | 245 / 70.3 k | 247 / 73.6 k |
| left / right / counter: draws | 144 / 194 / — | 146 / 205 / 204 |
| left / right / counter: triangles | 56.6 k / 57.6 k / — | 59.9 k / 60.8 k / 64.7 k |
| home: render CPU median | 2.8 ms | 2.5 ms |

- **Bevels** (`shoplib.py bevel_faces`): +3.3 k triangles on the home view, no extra draw (same merged meshes). GLB 374 → 454 KB
  (normals and the extra vertices; metal kept sharp, boards round their top edges only, the upper facade stays sharp to hold it there).
- **The painting filter** (`postfx.js createPaintPass`, medium / high): two half-resolution passes (structure tensor 8 taps; the
  anisotropic Kuwahara, radius 2 half-res px on medium, `AKF_R` 2, ~13 taps inside the oriented ellipse; radius 2.4, `AKF_R` 3 on high)
  and a 4-tap edge-aware upsample in the grade; it replaces the grade's former full-resolution 16-tap Kuwahara. Skipped under depth of
  field (the chat zoom). Measured with `gl.readPixels` after each frame (median of 9, SwiftShader at 1280x720, software rasterised, so
  every pixel costs CPU), final settings:

  | | frame, filter off | frame, filter on | filter |
  | --- | --- | --- | --- |
  | medium (home / left / counter) | 534 / 638 / 591 ms | 838 / 969 / 900 ms | +304-331 ms (+52-57 %) |
  | high (home / left / counter) | 868 / 983 / 924 ms | 1341 / 1437 / 1407 ms | +455-484 ms |
  | low (no filter) | 290 / 259 / 309 ms | — | — |

  (The first phase-12 cut, radius 3 / `AKF_R` 3, cost +680 ms on medium.) On a hardware GPU the filter is ALU-bound at half
  resolution: at 1920x1080, 0.52 M pixels x ~30 fetches (tensor, smoothing, kernel), an estimated 0.5-1 ms on a mid-range GPU (from the
  tap count; no hardware GPU was available here to measure it).
- **The governor's first lever** (`governor.js`, `world.js`): any slow window while the filter is on turns the filter off before the
  resolution or the tier moves; it comes back last, as a probe, once the resolution is at its cap and 4 windows were good (a slow probe
  window turns it off again and the next probe waits 20 s, 40 s, ... 160 s). The stats overlay (`?stats=1`) has a "paint filter" row
  (on / off (auto) / off / not on this tier), also in the copied report. Under SwiftShader the filter is off within the first second;
  frames there are still > 48 ms, so the tier then drops to low as before.
- **The crisp mask survives the TAA** (fix): the TAA copied its resolve back with a `MeshBasicMaterial`, and three.js forces alpha to 1
  on opaque materials, so at rest every pixel read as "decor" (covers, signs, characters and cards were painted over and hazed like the
  wall). The copy is now an alpha-preserving shader; the light shafts, dust and neon glow blend colour only (alpha kept). Check:
  scratch `crispcheck.cjs` compares the sharpness (mean |laplacian|) of the crisp-mask pixels with the filter on and off: x1.00 on the
  home, counter and left views (it was x0.73 on the island covers before the fix).
- **Painted glints** (glass streak, vinyl wedges): a few ALU in the existing material shaders, no texture, no draw.
- **Distant town** in the sky shader: evaluated only below 7 degrees of elevation (a handful of hashes and value-noise lookups, two
  layers); street frame cost within run-to-run noise.
- **Low haze**: three.js fog on the baked materials (`quality.lowHaze`), no pass.
- **Payload**: baked shop 2.14 → **2.09 MB** (medium / high; the painted lightmaps compress better), 1.34 → **1.38 MB** (low, budget
  1.4 MB); GLB 374 → 454 KB.

## Auto-upgrade, painted wood (phase 13)

### Auto-upgrade to high (`src/scene/upgrade.js`, driven by `world.js`)

Owner's measurement on medium (Apple M4, Chrome, 1920x992, `?stats=1`): 75.0 fps average, 1 % low 70.1 fps over 10 s, frame max
14.3 ms, cpu 1.53 ms, 232 draws, 72 k triangles: at the 75 Hz display rate with room to spare, yet the detection keeps base M chips on
medium. The auto-upgrade uses that headroom carefully:

1. **Who may try**: the detected tier is medium, no manual tier (the menu's choice, `store.quality` or `?quality=` always wins), no
   failed trial in the last 14 days, not in capture mode, and no saving hint: `prefers-reduced-data`, `navigator.connection.saveData`,
   or a battery under 30 % and not charging (`navigator.getBattery`, where available) stop it.
2. **Baseline** (9 s): only stable frames count: the governor quiet, full resolution (ratio at its cap), painting filter on, no
   intro / outro transition, no hitch (> 250 ms resets the window). The display's refresh rate is the median frame rate snapped to
   60 / 75 / 90 / 100 / 120 / 144 / 165 / 240 Hz (nothing is tried under 50 Hz: a 30 fps battery cap). It tries high only if the
   average is >= 97 % of the refresh rate and the 1 % low >= 90 % of it (owner's M4: 75.0 / 70.1 at 75 Hz qualifies).
3. **Switch**: high's extra pass code (GTAO, Bokeh) is loaded first; the switch waits until the camera has been still for 1 s; the
   composer is rebuilt and high's first frame is rendered in the same task (no cleared canvas, no black flash). The shader compile for
   the new passes still happens on that frame: one long frame while the view is at rest (a held image, not a visible hitch). Lights and
   materials keep their shader variants (`lighting.setQuality` only ever removes lights).
4. **Trial**: 2 s of warm-up ignored, then 7 s measured. High is **kept** if the average is still >= 97 % of the refresh rate, the
   1 % low >= 95 % of the baseline's 1 % low and >= 88 % of the refresh rate. Otherwise (or on a hitch, or any governor decision during
   the trial) it goes back to medium the same way and records the failure.
5. **Remembered per device** (`localStorage` `store.autoTier`, every access in try/catch): `{ tier: "high", at, hz }` starts the next
   visit on high (`quality.js startTier`); `{ fail, reason }` blocks new trials for 14 days. If the governor later steps a kept high
   down, a failure is recorded too, so a device that cannot hold high in real use goes back to starting on medium.
6. **`?stats=1`**: a new "auto tier" row (and in the copied report): `measuring`, `no headroom (61 fps, 1% low 48, 60 Hz)`,
   `trying high`, `high kept`, `reverted (high: 66 fps, 1% low 51)` / `reverted (hitch)`, `high (kept on an earlier visit)`,
   `medium (high did not hold, <date>)`, `manual tier`, or the reason it stopped (saving hint, low battery); `off` when not eligible.

Tests: `tests/upgrade.test.mjs` (8 tests: refresh rate and 1 % low, the owner's M4 profile tries and keeps high, a dropping high
reverts, the trial's warm-up is not judged, no headroom / 30 fps cap / unstable frames never try, abort / hitch / stop, who may try and
the start tier, storage that throws). Live (SwiftShader, scratch `upgrade-live.cjs`, verdicts forced through `_debug.upgrade`): low ->
high -> medium, stats rows correct, `store.autoTier` written, no console error. A real trial needs a hardware GPU: under SwiftShader
the baseline never qualifies (as it should).

### What high adds, and its fixes

High over medium: MSAA x4, half-resolution GTAO contact shadows, planar floor reflections, depth of field in the chat, DPR cap 2,
1024 px covers, 420 dust motes, 4 spotlights with shadows, street bounce, 256 px environment, 2048 shadow map.

- **Sharpen fix**: high's unsharp mask (0.16) ran over the whole decor, re-sharpening what the painting filter had smoothed (gritty
  next to medium). It now only touches crisp pixels (covers, signs) when the painting filter is on, as on medium.
- **No TAA on high**: tried in phase 13 and dropped. With GTAO the jittered half-resolution AO frayed every inked edge into dark specks
  (the TAA's neighbourhood clamp lets the noisy current frame through at edges), even with the AO moved before the resolve. High keeps
  MSAA x4 for its edges, as in phase 12.
- `crispcheck.cjs` on high: x0.99 / x1.00 / x1.00 (home / counter / left), PASS.

### Painted detail cost

- **Plank gaps, brick, wear**: textures and lightmap only (no runtime cost). Shop payload: **2.13 MB** on medium / high (budget 2.3),
  **1.39 MB** on low (budget 1.4; the low lightmap and `-512` textures). `npm run check`: 0 warnings.
- **Colour pencil** (grade): one texture fetch on the dominant world plane plus a few ALU, decor pixels within 9 m only. **Ink weight
  and breaks**: two value-noise lookups per inked pixel (in the TAA resolve on medium, in the grade otherwise). No extra pass or draw:
  home view 247 draws / 73.6 k triangles (as in phase 12).
- Frame cost, medium 1280x720, SwiftShader (software: every pixel costs CPU), median of 9 frames, the phase-12 tree and this one served
  side by side and measured alternately, twice:

  | medium (home / counter / left) | filter off | filter on |
  | --- | --- | --- |
  | phase 12, run 1 / run 2 | 551 / 625 / 769 · 625 / 657 / 699 ms | 885 / 942 / 1250 · 943 / 1000 / 1044 ms |
  | phase 13, run 1 / run 2 | 718 / 654 / 832 · 721 / 869 / 798 ms | 1075 / 992 / 1371 · 938 / 1302 / 1416 ms |

  Run-to-run noise is +-15 % here; the trend is roughly +5-15 % of a software frame for the pencil and the ink noise. On a hardware GPU
  that is a fraction of a millisecond at 1080p (one fetch and ~40 ALU per pixel); the owner's M4 had ~1 ms of slack per frame at 75 Hz.
  If it shows up in a real `?stats=1` report, `paint.pencil: 0` on medium removes the pencil block (a uniform branch).
- **With the walk-in customer inside** (scratch `walkin-perf.cjs`: the walk-in's first visit brought forward, test only; medium
  `capture=1`, 1280x720): medium 1018 ms with the filter / 658 ms without; a manual switch to high with the walk-in still walking:
  1346 / 863 ms (phase 12 high home: 1341 / 868). No console error; the door opened for it (progress 1) and swung shut behind it.

## Sound (phase 19)

Brief §18: nothing for the sound before the visitor asks for it, nothing that keeps costing after.

- **Before opt-in:** no `AudioContext`, no node, no buffer. `sfx.js` and `ambience.js` (24 + 18 KB) are no longer in the modulepreload block:
  `engine.start()` imports them inside the click. On the critical path stay `engine.js`, `sound-bus.js`, `ambience-plan.js` (pure, 5 KB),
  `footsteps.js` (scene code needs it) and the YouTube wrapper (no request before `enable()`). There is no audio file to download or
  decode, before or after.
- **After opt-in** (Playwright probe, the soundscape and effects on, 2 min): 40 persistent nodes; ~130–220 short-lived nodes created a
  minute (the one-shots and effects), at most 2–3 one-shot voices at once (capped at 24), each freeing its nodes when it ends; ~2.1 MB of
  loop buffers at 8 / 16 / 22 kHz plus the effects' shared 3 s noise buffer. JS heap over the 2 min: medium 16.8 → 16.6 MB, low 15.9 →
  16.2 MB (stable).
- **DSP** (this sandbox's CPU, 60 s rendered offline at 48 kHz stereo): the beds 1.9 s (~3 % of one core in real time); with the one-shots,
  driven through 150 suspend / resume round-trips of the offline context, 4.8 s (an upper bound: the round-trips cost most of it). The
  scheduler is one 400 ms timer, only while the soundscape runs.
- **No leak:** 10 × the shop's sound off / on and 10 × the menu open / closed: the same 40 persistent nodes, heap +0.2 MB.
- **Hidden tab:** the context is suspended (no audio thread work at all) and a playing music paused; resumed on return only if it was on.

## Summer-afternoon light and air (phase 18)

What it adds (ART_DIRECTION.md section 18): the sunbeams rebuilt as camera-facing bands (one mesh, as before), the dust inside them,
cloud shadows in the exterior bake's and the courtyard's shaders (`sky.js CLOUD_SHADOW`, one uniform test per pixel when off), a door
draught in the paper cards' vertex shader (`uBreeze`) and one more card in the inside layer. No new texture, file or pass.

| Tier | Viewport | Draw calls | Triangles | Textures | CPU ms | Frame ms (SwiftShader) |
| --- | --- | --- | --- | --- | --- | --- |
| low | 1280×720 | 233 → 232 | 77.5k → 77.5k | 128 → 127 | 4.4 → 4.5 | 314 → 319 |
| low | 390×844 | 103 → 102 | 55.5k → 55.5k | 126 → 125 | 2.5 → 3.0 | 206 → 208 |
| medium | 1280×720 | 251 → 251 | 79.9k → 80.4k | 156 → 156 | 5.2 → 5.5 | 1101 → 992 |
| medium | 390×844 | 119 → 119 | 58.0k → 58.5k | 154 → 153 | 3.3 → 4.1 | 844 → 778 |
| high | 1280×720 | 480 → 480 | 159.8k → 160.8k | 159 → 158 | 7.5 → 7.6 | 1685 → 1487 |
| high | 390×844 | 222 → 222 | 115.8k → 116.9k | 159 → 158 | 5.3 → 4.7 | 2261 → 2068 |

`probe17`, same method as the phase 17 table (the triangle change is the characters' work landing in the same tree). Draw calls are
unchanged on medium / high and one fewer on low: the dust now lives inside the beams, and low has neither (the baked low tier never had
the beams; its 90 motes floated alone). CPU ms is within noise: the same probe run alternately on the previous tree and this one, phone
size, reads 3.6 / 4.5 ms vs 3.8 / 3.4 ms on medium and 2.7 / 2.8 vs 2.8 / 2.7 ms on low. First visit (same static server for both trees):
medium 4.42 → 4.20 MB, low 3.84 → 3.88 MB (the characters' sprites move both; this phase's code is +2.6 KB gzipped).

## Loading, phase 23: the 3D shop under 20 s again

The goal of phase 16 ("Loading, phase 16"): the 3D shop ready in at most 20 s on Chrome "Fast 3G" + 4x CPU, desktop and phone.
Phase 21 measured 22.7–22.9 s on the phone. Where the time went (phone, auto tier low, HTTP/1.1, `world:*` marks and the request
waterfall): the ~80 module scripts held the six connections until ~11 s; the shop's files, requested once three.js was in, queued behind
them, all at once, so the GLB (292 KB, the build's first need) came in last at ~15.7 s; then the build (3.2 s), then a first frame of
~2.7 s (SwiftShader has no `KHR_parallel_shader_compile`: ~38 shader links in a row, and every painted canvas uploaded in that frame).

- **Two waves** (`prefetch.js`, `shop.js fetchBakedShop`). First the GLB and the two lightmaps (what the build needs, and what decides
  the materials); once the GLB is in, the rest of the first frame's files (the light volume, the sky, the street's maps, the interior
  placeholders, the paper decor's atlas). The texture objects of the second wave exist from the start (empty, filled when their image is
  decoded), so `world.js` builds the shop while they arrive and uploads each one in its own task as it comes in (`onTexture`); it waits
  for `texturesReady` (under the same stall guard as the rest) before the first frame. The lightmaps' responses are awaited, their images
  not: a lightmap that is missing still means the procedural shop; one that answers but cannot be decoded is a neutral grey.
- **The GLB requested before the 3D engine's scripts, over HTTP/1.1 only** (`index.html`, generated by `scripts/sync-static.mjs`): a
  `preload as=fetch` of `shop.glb.gz` between the app's module hints and the engine's, when the navigation's `nextHopProtocol` is
  HTTP/1.x and `DecompressionStream` exists. The GLB is then in at ~9.9 s (13.4 s with the two waves alone, 15.7 s before). Over HTTP/2 (GitHub Pages) the requests
  share one connection and the GLB would share the link with three.js: it is requested once three.js is in, as before. The same request
  is taken over by `prefetch.js` (no second download; the request count is unchanged).
- **The first frame's warm-up** (`world.js`, before the first frame, while the second wave arrives): the programs of what the intro shot
  draws (the objects inside the camera's frustum, one per material and variant) are compiled against a linear target like the post
  chain's (compiled with no target bound they were the sRGB-output variants, and the first frame compiled its own); the GPU process
  links them while the main thread goes on. Then every texture not yet on the GPU is uploaded, in slices of ~150 ms. The first frame
  went from ~2.7 s to ~0.6 s on the throttled phone.
- **The paper decor after the geometry** (`greenery.js buildGreenery({ after })`): its atlas no longer shares the link with the GLB.
- **The shopkeeper's late atlas without a hitch** (`world.js` → `cutout.js setLateUploader`): his chores' and gestures' drawings
  (`shopkeeper.late.webp`, fetched after 6 s inside) are uploaded in an idle task once decoded, before the cutouts switch to them; the
  first frame that bound them uploaded the 1232×1804 atlas (54 ms inside that frame on SwiftShader, medium). Now: 0 big uploads inside
  a frame, no long frame when it arrives.

Measured with `loadrun` (cold cache, the Pages-like server: gzip, `max-age=600`; Fast 3G 562 ms / 180 KB/s, 4x CPU, SwiftShader;
"before" = phase 22, `6a92654`, measured the same day; the machine was shared with other runs, load average 3–4.7, which inflates
every number a little):

| | Before (phase 22) | After (phase 23) |
| --- | --- | --- |
| Phone (390×844, auto tier = low), HTTP/1.1: 3D ready | 23.2 / 24.3 s | **18.9 / 19.4 / 19.3 / 18.8 s** |
| Desktop `?quality=low`, HTTP/1.1: 3D ready | 21.2 / 26.7 s | **18.4 / 18.6 / 19.9 / 19.0 s** |
| Desktop `?quality=medium`, HTTP/1.1 | 25.4 s | 21.4 s |
| Phone `?quality=medium`, HTTP/1.1 | — | 21.9 s |
| Phone, HTTP/2 | 21.4 s | 18.2 s |
| Desktop `?quality=low`, HTTP/2 | 24.1 s | 16.2 s |
| With the subset web fonts (characters' phase 23 change, in the tree): phone / desktop low, HTTP/1.1 | — | 17.6 s / 17.2 s |
| First paint / intro shown (phone, HTTP/1.1) | 2.0 s / 7.3 s | 1.9–2.0 s / 7.3 s |
| Transferred (phone; requests) | 2 415 KB; 141 | 2 419 KB; 141 |

First-visit bytes (`bytes.cjs`, 25 s without entering, decoded): low 3.69 → 3.70 MB (+12 KB of source, mostly comments, ~3 KB
gzipped; no new file), medium 4.11 → 4.38 MB, under the 4.6 MB budget: the cast's drawings, fetched once the intro is ready, now
arrive inside the 25 s window (over 60 s: 5.00 → 5.02 MB, the same files). With the subset fonts in the tree: low 3.61 MB, medium
4.03 MB.

"3D ready" is the moment the intro's buttons enter the 3D shop (`ready3d`, the method of phases 16 and 21). The intro shot is the same
picture as before (compared side by side, phone and desktop high). After the change the critical path is the CPU, not the link: on
the phone every file is in by ~15 s and the build, the warm-up and the first frame run from ~13 s to ~19 s. What is left: the builders'
own CPU (`shopfit.js` ~0.9 s, the record sleeves ~0.5 s, the localized canvases ~0.45 s, the neon canvases ~0.35 s at 4x), and, over
HTTP/1.1, the module count (a bundle would remove ~5 s of round trips; the site has no build step).

### Fonts (phase 23)

Subsets built by `npm run fonts` (fontTools 4.55.3 + brotli 1.1.0, `assets/fonts/subset.json`) to the 174 characters the site uses,
8 faces (Unbounded 800/900, Space Grotesk 400–700, JetBrains Mono 500/700): 201.6 KB / 11 files → 77.5 KB / 8; first visit 203.7 →
80.8 KB on the wire; the intro's three preloads 56.8 → 30.9 KB; all `font-display: swap`; the canvas aliases share the same files.
`artwork.js ensureFonts` waits only for shipped cuts. First-visit bytes with the subsets: low 3.61 MB, medium 4.03–4.43 MB.

## Payload, phase 21: the low tier back under budget

Budget: what a first visit downloads in its first 25 s without entering (decoded bytes, `bytes.cjs`-style count of every response):
low ≤ 3.95 MB, medium ≤ 4.6 MB. At phase 20 the low tier was at 3.97 MB.

| Change | low | medium | How |
| --- | --- | --- | --- |
| three.js tree-shaken | −104 KB | −104 KB | `vendor/three.module.min.js` 731 → 627 KB: `scripts/vendor.mjs` re-exports only the 136 names the site uses (`scripts/three-usage.mjs`); `npm run check` (g) fails on a class the bundle lacks |
| Low-tier lightmaps re-encoded | −45 KB | — | `lightmap-1k.webp` 122 → 87 KB (q92 → q88) and `lightmap-ext-512.webp` 45 → 35 KB (q90 → q85), from the 2k / 1k maps downscaled. Fidelity against the full map downscaled is unchanged (PSNR 41.4 vs 41.3 dB interior, 35.5 vs 35.3 dB exterior). `build_shop.py` writes these qualities on the next bake |
| The chat's knowledge and catalogue answers loaded on demand (characters agent) | −65 KB | −65 KB | `local-faq.js` and `knowledge.js` leave the first load |

Result (same tree, 1280×720): **low 3.97 → 3.76–3.79 MB** (3.83 MB from this tier's own changes alone). Medium is **4.37 MB**
when the medium shopkeeper drawing (`shopkeeper.webp`, 378 KB) has not arrived within the 25 s window and **4.74 MB** when it has.
It is that one file which decides whether the medium count is over the budget: the sprites belong to the cast pipeline
(`docs/CHARACTERS.md`).

Phase 22 closed the medium gap: the shopkeeper's drawing is now two atlases. The first holds idle, talk and wave
(`shopkeeper.webp` 378 → 139 KB, low 125 → 48 KB); the chores and gestures (`shopkeeper[.low].late.webp`, 230 / 77 KB) are
fetched after 6 s inside the shop, and he never starts a gesture before they arrive (`docs/CHARACTERS.md`). First-visit bytes:
**low 3.73 MB, medium 4.16 MB** (five medium runs 4.16–4.17 MB, one 4.40 MB under concurrent CPU load).

Considered and left: moving `UnrealBloomPass` (off on low) out of the first bundle saves only 9.5 KB and would delay the
pipeline's construction; the two heaviest font weights are both used by the painted signage; no source exists to re-encode the
medium / high textures without a second generation of loss.

Load time, Fast 3G + 4× CPU throttling, SwiftShader, cold cache, the Pages-like server (gzip, `max-age=600`), two runs each:

| | Before (phase 20) | After |
| --- | --- | --- |
| Phone (390×844, auto tier = low): transferred | 2 494 KB | 2 407 KB |
| Phone: first paint / intro / 3D ready | 1.9 s / 7.2 s / 21.3 and 24.7 s | 1.9 s / 6.9 s / 22.9 and 22.7 s |
| Desktop `?quality=low`: transferred | 2 524 KB | 2 438 KB |
| Desktop low: first paint / intro / 3D ready | 2.0 s / 7.1 s / 23.9 and 22.1 s | 1.9 s / 7.1 s / 23.8 and 24.2 s |

The 3D-ready time is within the ±20 % run-to-run spread of SwiftShader (shader compilation dominates): no regression, and no gain
claimed. The bytes are the reliable number.

## Audit, cleanup and robustness (phase 17)

### Per-frame cost per tier, phase 14 → phase 17

`probe17` (scratch tool, same method on both trees): the harness (`tests/visual/harness.html?capture=1`), shop open, home view, after
the intro's idle jobs; one full frame with the sun's shadow pass for draw calls and triangles; `renderer.info.memory` for textures and
geometries; **CPU ms** = median of 15 `postfx.render()` calls (the CPU's share: scene traversal, state, draw submission); **frame ms** =
median of 7 renders each closed by a 1-pixel `readPixels` (CPU + the software GPU). Phase 14 is the merge `5026087` served from a
worktree. SwiftShader: draw calls, triangles and textures are exact, the milliseconds compare the two trees only (a real GPU is 50-200x
faster). Phone = 390×844 at DPR 2 (the buffer is the tier's cap).

| Tier | Viewport | Draw calls | Triangles | Textures | Geometries | CPU ms | Frame ms (SwiftShader) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| low | 1280×720 | 233 → 233 | 75.4k → 77.5k | 128 → 128 | 278 → 278 | 4.3 → 4.4 | 317 → 314 |
| low | 390×844 (487×1055) | 103 → 103 | 53.4k → 55.5k | 126 → 126 | 278 → 278 | 2.6 → 2.5 | 201 → 206 |
| medium | 1280×720 | 249 → 251 | 77.9k → 79.9k | 156 → 156 | 281 → 281 | 6.1 → 5.2 | 1096 → 1101 |
| medium | 390×844 (585×1266) | 119 → 119 | 55.9k → 58.0k | 154 → 154 | 281 → 281 | 3.9 → 3.3 | 844 → 844 |
| high | 1280×720 | 480 → 480 | 155.6k → 159.8k | 162 → 159 | 274 → 274 | 7.2 → 7.5 | 1693 → 1685 |
| high | 390×844 (780×1688) | 222 → 222 | 111.7k → 115.8k | 159 → 159 | 274 → 274 | 5.4 → 5.3 | 2224 → 2261 |

Two phases of features later (paper wind, sunbeams with dust, drawn edges, physical records, the cast's new drawings) the frame costs
the same: the same draw calls (+2 on medium), +2.6-3.7 % triangles (the drawn edges
of the GLB, `hand_wobble`), the same textures, frame time within noise. GPU memory is flat across tier switches and resizes (the
`renderer.info.memory` counts after 3 low ↔ medium cycles, 3 resizes and 3 medium ↔ high cycles; a resize leaked one depth texture
until the fix below).

### Cleanup

| Removed | Why it was dead | Bytes |
| --- | --- | --- |
| SMAA: the `smaa` tier key, its branch in `postfx.js`, `SMAAPass` in `scripts/addons-extra-entry.js` | no tier enabled it since phase 2 (medium: FXAA-lite / TAA, high: 4x MSAA), yet its lookup textures shipped in the high tier's bundle | `three-addons-extra.min.js` 100,263 → 38,852 B (-61.4 KB, high tier) |
| 18 material keys (`wallCream` ... `wallMint`, `ceilingTile`, `pine`, `plasticInk`, `plasticPaper`, `plasticViolet`, `vinylLabelPaper`, `screenGreen`, `ledRed`, `hairBrown`) and the two texture sets only they used (pine wood, ceiling tiles) | read by no builder (grep: no property access, no string key, no dynamic access) | -1.6 KB `materials.js`; two canvas texture sets fewer to paint: at 128 px in the load and at full size in the intro's idle jobs (baked shop), at full size in the load (procedural shop) |
| `checkerFloorSet`, `ceilingTileSet`, `softRectTexture`, `verticalGradientTexture` (`textures.js`) | no caller after the floor became tiles and the ceiling coffers | -5.2 KB |
| `captureShopProbe` (`shop.js`) | replaced by `createShopProbeCapture` (phase 15) | -1.1 KB |
| `startTransition`, `tmpQuat` (`world.js`), `GONDOLA` (`layout.js`), `STORY_IDS` (`dressing.js`), `SHADE_OUT` (`greenery.js`), `mirrorPos` (`reflection.js`), the `grade` and `spots` tier keys (`quality.js`), an unused constant in `scripts/addons-entry.js` | no reader | ~1.1 KB |
| "phase N" narration in the comments of the render / shop / loading modules and the bake scripts (~200 lines), stale history (a lightmap note from phase 9, "JPEG before") | kept the reason, dropped the date | ~2 KB |

First-load JavaScript of the render modules: -9.2 KB net (the fixes below add 0.6 KB to `postfx.js` and `materials.js`). No asset is unreferenced: every tracked file under `assets/shop`,
`assets/loading`, `assets/sprites/decor` and `vendor` is requested by a load of low, medium, high, `?procedural=1`, `?capture=1` or the
2D mode, except deliberate fallbacks (`shop.glb`: browsers without `DecompressionStream` or a failed `shop.glb.gz`; `tex/x-leaves.webp`:
the street tree's 3D leaves if the paper decor fails; `CREDITS.md`). The progress bar's step total was stale (27 for 24 steps, 22 now):
it is the count of `progress()` calls, the same on every path.

### Robustness

| Case | Result |
| --- | --- |
| `shop.json`, `shop.glb(.gz)`, a lightmap or the light volume 404, or the whole `assets/shop/` offline | the procedural shop, intro on time (12 s on SwiftShader), the shop opens and renders, no page error. Fixed: in that fallback the materials' 128 px placeholders were upgraded in place while the murals' normal maps (clones) shared their GPU storage: `texSubImage2D` overflow. The upgrade now gives each texture a new source |
| a tiling texture (`tex/`) 404 | that material keeps its placeholder, the baked shop stays |
| the decor atlas 404 | the procedural 3D plants stand in |
| WebGL context lost at any build step, or inside the shop, restored or not | the 2D collection with a notice, no stuck loader; "Enter the 3D store" reloads (the GPU state built at load is not rebuilt in place) |
| tab hidden (and the page frozen) during the load, and inside | nothing drawn while hidden, the load completes once shown, frames resume |
| phone rotated / window resized mid-session (390×844 ↔ 844×390 ↔ 360×640, all tiers) | canvas, camera aspect and post chain follow, no horizontal scroll. Fixed: on medium / high the composer's two targets shared one depth texture that a resize never reallocated, an incomplete framebuffer (a stretched stale picture, ~250 GL errors): each target now owns its depth texture, freed and resized with it |

### Brief §18 and the render / performance items of §28

| Criterion | Status | Evidence |
| --- | --- | --- |
| §18 initial load time | met | phase 23: 3D ready 18.4–19.9 s on Fast 3G + 4x CPU over HTTP/1.1 (phone low, desktop low; four runs each), 16.2–18.2 s over HTTP/2 (GitHub Pages) ("Loading, phase 23"; 22.7–22.9 s at phase 21) |
| §18 camera fluidity | met | damped walking with collisions on desktop (`walk.js`) and the damped fixed view on touch (`look.js`), TAA at rest on medium, the 60 fps governor (resolution first, then the tier), no held frame on a tier switch |
| §18 animation cost | met | low tier: 30 fps at rest; hidden tab: no frame; reduced motion: no sway, breeze, cloud drift or grain motion; the breeze and sway are vertex-only; idle jobs pause while hidden |
| §18 texture quality | met | WebP per file at the PSNR of the former JPEG; crisp mask for covers and lettering (`crispcheck` PASS on medium / high) |
| §18 GPU memory | met, fixed | flat `renderer.info.memory` across tier switches and resizes (a depth-texture leak per resize fixed in this phase); low loads 512 px maps and half-size neon glows; postfx `dispose` frees its depth textures |
| §18 cover loading | met (records: characters agent) | per-tier cover size (`coverSize` 512 / 768 / 1024), detail textures on demand (`ensureRecordDetail`) |
| §18 model loading | met | GLB meshopt + gzip, 291 KB on the critical path; plain-GLB and procedural fallbacks tested (404, offline) |
| §18 audio playback | not in this area | (audio modules) |
| §18 interaction responsiveness | met | `walk.cjs` all tiers PASS (collisions, picks, chat glide, mode switch) |
| §18 mobile compatibility | met, fixed | phone loads 16.5 / 20.6 s; touch; rotation mid-session fixed (see Robustness) |
| §18 no unused resources | met | cleanup above: -61 KB high-tier bundle, -9.2 KB first-load JS, 2 texture sets fewer, no unreferenced asset |
| §18 quality levels, average phone | met | 3 tiers, GPU-class detection, governor, auto-upgrade; phones start on low (medium on strong non-integrated GPUs) |
| §18 realistic targets checked on several device classes | partly | budgets and loads measured on desktop / phone / tablet profiles under SwiftShader and throttling; real-GPU frame rates need `HEADED=1 npm run perf` on the devices ("Measuring on real hardware") |
| §28.1 a real 3D shop, §28.13 covers as 3D objects | met | baked GLB + lightmaps; sleeves are meshes with front / back / inner faces |
| §28.4 the camera stays physically fixed | met | look / zoom only; walking is the visitor's own choice on desktop (collisions) |
| §28.27 mobile optimised | met | low tier, frame cap, rotation, phone loads above |
| §28.28 2D alternative | met | `?mode=2d`, and the automatic fallback on no WebGL2, context loss or a failed build |
| §28.29 performance tested, §28.30 blocking errors fixed | met | this table and the probe table; the rotation and fallback GL errors fixed |
| §28.31 project organised cleanly | met | cleanup above; `npm run check` 0 warnings |
| §28.32 GitHub Pages | met | static, no build step; the GLB shipped gzipped because Pages does not compress `.glb` |
| §28.33 documentation | met | `ARCHITECTURE.md` (module map, failure paths) and this file follow the code |

## Loading, phase 16

The goal: the 3D shop ready in at most 20 s on Chrome "Fast 3G" + 4x CPU, desktop and phone (27-29 s in phase 15).

- **Fewer bytes on the critical path.** Shop textures and the sky in WebP (quality per file matched to the JPEG it replaces, 80-90;
  `scripts/blender/README.md`): the baked shop goes from 2.27 to 1.62 MB on medium / high and from 1.38 MB to 1015 KB on low. The GLB is
  also shipped gzipped (`shop.glb.gz`, inflated with `DecompressionStream`; GitHub Pages does not compress `.glb`): 291 KB instead of
  518 KB (it carries the phase-16 drawn edges and 16-bit positions; phase 15's GLB was 444 KB raw).
- **The interior after the first frame.** The closed shopfront needs the street, the storefront and the sky; the interior's maps are
  drawn first from a 26 KB sheet of 128 px tiles (`tex/interior-ph.webp`) and swapped for the full maps once the first frame's files are in
  (`prefetch.js shopFiles().deferred`, `shop.js`), one per idle task with its upload, the frame governor skipping the frames after each
  (in one frame, twelve uploads read as a slow device and dropped medium to low). The swap keeps the texture objects: no pop beyond detail.
- **Scripts first, then the shop.** The link is shared between the requests in flight: started with the scripts (phase 15), the shop's
  ~800 KB held the 3D engine's script up until it had all arrived (three.js landed at ~10.7 s), and nothing could be built before that.
  `prefetch.js` now requests the shop's files when three.js has arrived (its modulepreload's `load` event): the engine evaluates and
  builds the procedural parts (materials, artwork, environment) while the shop's files arrive. `shop.json` and `decor.json` are
  preloaded before the module hints (on HTTP/1.1 the manifest came last, behind ~70 modules), and the manifest is read once (`shop.js`
  read it a second time, late). The GLB is no longer preloaded by `index.html`.
- **No double download.** `shop.js` takes the prefetched responses over (`takeEarly`): whoever asks first makes the request (a race
  between the two had every shop file requested twice on a slow link).
- **The artwork's type with the scripts.** `artwork.js ensureFonts` waits (up to 4 s) for four cuts the page's own text does not use;
  they were requested only then, in the middle of the shop's files. `prefetch.js` asks for them at start.
- **Less on the first frame.** The shop's images are decoded off the main thread (`createImageBitmap` on the fetched bytes; `<img>`
  before, decoded inside the first frame's uploads); the textures that already exist are uploaded while the shop's files are still on
  their way (`world.js preuploadWhile`); the neon sign's canvas is half size on the low tier (its large glows were the slowest canvas of
  the first frame); `people.js` is imported when the cast is built, after the intro is ready (no longer in the first module graph).
- **Marks for profiling**: `world:<step>` for each build step, `world:first-frame`, `prefetch:shop`, `intro:ready` (the moment the 3D
  shop can be entered; the `loadrun` poll lagged it by 2-3 s on the slow profile, so the table below uses the mark).
- **Measured** (`loadrun`, cold cache, Fast 3G 562 ms / 180 KB/s, 4x CPU, SwiftShader; baseline = the phase-15 build re-measured the
  same day; HTTP/1.1 is the method of phases 14-15, HTTP/2 is what GitHub Pages serves):

  | | first paint | intro interactive | 3D ready | Enter -> inside | longest task | KB before 3D ready |
  | --- | --- | --- | --- | --- | --- | --- |
  | desktop 1280x720, HTTP/1.1, phase 15 | 1.98 s | 6.2 s | 25.7 s | 19.6 s | 6.4 s | 2797 |
  | desktop 1280x720, HTTP/1.1, phase 16 | 1.84 s | 6.8 s | **20.1 s** | 14.3 s | 4.1 s | 2212 |
  | desktop 1280x720, HTTP/2, phase 15 | 1.92 s | 5.8 s | 23.6 s | 20.1 s | 7.5 s | 2779 |
  | desktop 1280x720, HTTP/2, phase 16 | 1.91 s | 5.0 s | **16.8 s** | 13.8 s | 4.7 s | 2192 |
  | phone 390x844, HTTP/1.1, phase 15 | 1.88 s | 6.2 s | 24.8 s | 9.2 s | 4.7 s | 2766 |
  | phone 390x844, HTTP/1.1, phase 16 | 1.81 s | 7.1 s | **20.6 s** | 13.0 s | 2.0 s | 1968 |
  | phone 390x844, HTTP/2, phase 15 | 1.96 s | 6.0 s | 22.7 s | 9.9 s | 5.7 s | 2749 |
  | phone 390x844, HTTP/2, phase 16 | 1.91 s | 4.9 s | **16.5 s** | 9.1 s | 3.7 s | 2161 |

  Run-to-run spread on this machine is about +-1.5 s. Unthrottled (SwiftShader), phone and tablet are ready in 2.9 / 2.8 s (2.7 / 2.5 s
  in phase 15: the shop's files now wait for three.js, and the GLB is heavier). What is left on HTTP/1.1 is latency: the ~70 small
  modules on six connections take until ~10.5 s at 562 ms a round trip, whatever their size (a bundle would remove it; the site has no
  build step). On HTTP/1.1 the intro shows ~0.8 s later than in phase 15 (the artwork's four font files share the six connections with
  the app's modules); on HTTP/2 it shows ~0.8 s earlier.
- **Per-frame cost** (medium, SwiftShader, `framecost` home pose): same draw calls (6249), triangles +2.6 % (the drawn edges: the GLB
  has 29.6k triangles instead of 24.9k), frame time within noise. The street's breeze is vertex-only (`paper.js uWind`).

## Loading on slow devices (phase 15)

The goal: on Chrome "Fast 3G" + 4x CPU, an intro you can use long before the 3D is built, and the 3D itself sooner.

- **The intro is interactive at once.** `app.js` shows the intro (title, Enter with / without sound, 2D collection, text version, language)
  over the painted shopfront as soon as the page has booted (`intro.show({ pending: true })`; the loading screen stays behind it as the
  backdrop, `.loading.is-backdrop`). The Enter buttons carry a thin progress bar (the real loading progress) while the 3D is built.
  Pressing Enter before then queues the entry (`intro.queue()`: the status chip says the loading percentage; the audio is unlocked inside
  the click) and the shop opens by itself as soon as the scene is ready (`intro.ready()`). The 2D collection opened during the loading
  comes back to the pending intro (no reload, the downloads go on); the language switch applies to the world when it is ready.
- **Images requested before the app's modules.** `src/main.js` runs `prefetch.js prefetchShop()` and only then imports `app.js`:
  it reads the tier (`quality.js detectTier`), fetches `shop.json` and warms that tier's lightmaps, light volume, sky, every shop
  texture and the decor atlas with `<img crossorigin>` requests, which the loaders later reuse from the memory cache (no double
  download). `shop.json` and `decor.json` are preloaded at normal priority (the GLB stays low).
- **Less CPU before the first frame** (`world.js`):
  - the shop's reflection probe (6 cube faces + PMREM, 6.6 s under the profile) is captured one face per idle task after the intro is
    shown (`shop.js createShopProbeCapture`), finished at the latest when the doors open;
  - the procedural material textures are first drawn at 128 px and redrawn at full size in idle tasks (`materials.js` `quick` /
    `upgradeTextures`, same texture objects);
  - `util.js addGrain` is a GPU-side overlay pattern (no `getImageData` readback: 2.7 s → ~0);
  - without `KHR_parallel_shader_compile` (software WebGL, some phones), the up-front compile of every program is skipped: the first frame
    compiles what the street view shows, the rest is compiled in idle tasks, a few objects at a time;
  - the cast (shopkeeper, customers, walkers) is built 200 ms after the intro is ready, their sprite sheets loaded then;
  - `?capture=1` keeps everything synchronous (shots and visual tests).
  The idle jobs pause while the tab is hidden and the frame governor skips two samples after each job, so they never trigger a tier drop.
- **Measured** (`loadrun`, same profile as phase 14: cold cache, gzip, Fast 3G 562 ms / 180 KB/s, 4x CPU, SwiftShader):

  | | first paint | intro interactive | 3D ready | Enter -> inside | longest task | KB before 3D ready |
  | --- | --- | --- | --- | --- | --- | --- |
  | desktop 1280x720, phase 14 | 1.92 s | 35.8 s | 35.8 s | 16.0 s | 12.9 s | 2768 |
  | desktop 1280x720, phase 15 | 1.86 s | **6.2 s** | **27.4-29.0 s** | 16.3-18.8 s | 5.3-6.2 s | 2797 |
  | phone 390x844, phase 14 | 1.88 s | 35.3 s | 35.3 s | 11.1 s | 10.5 s | 2737 |
  | phone 390x844, phase 15 | 1.86 s | **6.2 s** | **27.3 s** | 11.1 s | 4.7 s | 2767 |

  Unthrottled (SwiftShader): desktop 3D ready 13.4 s → 8.8-9.0 s; phone and tablet intro interactive 0.26 / 0.23 s, 3D ready 5.5 / 5.2 s.
  What is left on the slow profile is the network itself (all 2.4 MB are in by ~19.8 s, an effective ~125 KB/s: the shop's files now
  start at 1.7-11 s, before the module graph has finished) and ~7 s of shop build, first frame and its shader compile on a 4x-throttled
  software renderer after the last file (much shorter on a real GPU). Going lower needs fewer bytes (the payload is at its budget).

## Loading, tier switch, phones (phase 14)

### Loading

- **Everything requested at once.** `index.html` carries a generated block (`scripts/sync-static.mjs preloadBlock`, between
  `PRELOAD:BEGIN` / `END`, refreshed by `npm run sync`) that turns the whole ES module graph (main app 28 modules, then the 3D world's 41,
  three.js first) into `modulepreload` hints, and low-priority `preload as=fetch` hints for `shop.json`, `shop.glb` and `decor.json`. The
  baked shop's files are fetched together (`shop.js fetchBakedShop`: the GLB, the lightmaps, the light volume, the sky and every material
  texture in parallel; they used to wait for the GLB) and requested before the CPU-bound world setup, along with the cast's drawing
  sheets and the decor atlas. The 3D tree's leaf texture (`x-leaves`, 47 KB) is no longer part of the first load (its meshes are hidden;
  fetched only if the decor atlas fails).
- **Real progress.** The loading percentage is 45 % network (the shop files by bytes and count) + 55 % build steps (27 of them).
- **Painted first frame.** The loading screen is a painted picture of the shopfront (`assets/loading/shopfront-wide.webp` 54 KB, `-tall`
  23 KB, preloaded with `fetchpriority=high`, one of the two by aspect ratio), coloured in by the real progress (CSS `--p`).
- **Measured** (`loadrun.cjs`: cold cache, a GitHub-Pages-like server with gzip, Chrome "Fast 3G" 562 ms / 180 KB/s and 4x CPU
  throttling, SwiftShader: software WebGL, so the CPU phases are far longer than on a real GPU):

  | | first contentful paint | 3D intro ready (interactive) | Enter -> inside | longest task |
  | --- | --- | --- | --- | --- |
  | desktop 1280x720, phase 13 | 1.67 s | 41.9 s | 13.9 s | 8.6 s |
  | desktop 1280x720, phase 14 | 1.90 s (painted shopfront) | 37.5 s | 12.8 s | 13.7 s |
  | phone 390x844 DPR 3, phase 13 | 1.77 s | 37.0 s | 9.4 s | - |
  | phone 390x844 DPR 3, phase 14 | 1.84 s (painted shopfront) | 34.5 s | 11.1 s | 10.5 s |

  Unthrottled tablet (768x1024): FCP 0.21 s, intro 11.8 s. Bytes before the intro: 2.82 MB -> 2.74-2.82 MB. Network is no longer on the
  critical path (every file is in by ~26 s on Fast 3G); what remains is module evaluation and the world build on a 4x-throttled
  software renderer, and the one synchronous shader compile (SwiftShader has no parallel shader compile; on a GPU with
  `KHR_parallel_shader_compile` the compile runs off the main thread). Enter -> inside is noisy (+-2 s) under this throttling.
- **Payload**: baked shop 2.18 MB on medium / high (budget 2.3), **1.36 MB on low** (budget 1.4: ~40 KB of margin, up from ~10: the
  facades across the street get a 512 px version for low, `x-leaves` is deferred). `npm run check`: 0 warnings.

### The tier switch (medium -> high) without a held frame

The auto-upgrade (phase 13) used to build high's post chain and compile its shaders in the switch frame. Now `world.js switchTier`
first builds the high chain in the background and compiles all its programs (`postfx.js precompilePostFX`: every pass material as a
full-screen quad into a render target, the last pass to the screen, and the GTAO / depth-of-field override materials on the scene's own
meshes) with `renderer.compileAsync`, while medium keeps rendering; the switch then reuses that chain (setQuality 1 ms instead of 17 ms,
no compile). Only with `KHR_parallel_shader_compile` (otherwise the compile would block anyway, and the old path is kept). SwiftShader
lacks the extension, so this was verified with the extension faked (`switchframe.cjs FAKEPAR=1`): the first high frame costs what a
normal high frame costs. Also: the governor and the auto-upgrade now decide before the frame is drawn (a resize clears the canvas: it
used to show a blank frame), and a manual tier change draws its first frame in the same task.
Other first-use programs: the scene's own materials (hidden ones included: walk-ins, records) are compiled with the scene before the
intro; the chat's depth of field is part of high's precompiled chain.

### Phones: idle frame cap

On the low tier, a view at rest (the camera still for 1.5 s, or the closed shop's slow drift on the intro) is drawn on every other
display frame (30 fps at 60 Hz); any movement or transition restores the full rate on the next frame, and the governor ignores the
capped frames. A hidden tab draws nothing (as before). Measured (`capcheck.cjs`, phone, low): intro 23 draws / 45 rAF, inside at rest
47 / 95, inside while turning 49 / 50.

## Image quality at no per-frame cost (phase 4)

- **Temporal anti-aliasing at rest** (medium, `quality.taa`, `postfx.js`). The camera stands still most of the time (it only turns and
  zooms). While image motion stays under ~1/12 px per frame, each frame is rendered with a Halton sub-pixel jitter and blended into a
  history buffer clamped to the current 3×3 neighbourhood (animated characters do not ghost). Cost while active: one 9-tap resolve and
  one copy at full resolution; while the camera moves the pass is skipped and the grade's FXAA-lite takes over.
- **Room probe** (medium, `quality.probe`, `world.js` + `reflection.js`). One cube capture of the lit shop (about seven renders, once,
  after arrival), prefiltered at the daylight environment's size, sampled by the floor's clearcoat along box-projected rays: the island,
  the window and the tubes glint in the tiles where they really are. High keeps the planar mirror; when the mirror is off its taps are
  skipped.
- **Baked coffer shading**: the ceiling panels darken into their corners and along the beams through a mask painted once at load.
- **Sun angle**: high enough that the dappled window patches land on the floor, never on the project covers.

## The 60 fps governor (`src/scene/governor.js`)

Pure logic, unit-tested with simulated devices (`tests/governor.test.mjs`). Every frame's delta is fed in; decisions are taken on 1 s
windows after a 2.5 s warm-up (shader compilation).

0. Phase 12: the painting filter (medium / high) is the first lever. Any slow window (> 18.5 ms) while it is on turns it off (nothing
   else moves that window); it comes back last, as a probe, once the ratio is at its cap again and 4 windows were good (backing off
   like the ratio probes). The stats overlay shows its state.
1. Under ~54 fps (> 18.5 ms): pixel ratio −10 % (−20 % under ~33 fps), down to a floor of 0.6.
2. Under ~21 fps (> 48 ms): the tier steps down at once.
3. At the floor, two windows under ~45 fps step the tier down (high → medium → low).
4. On low at the floor, three windows under ~30 fps emit `perf-floor` once; the app then offers the 2D collection and the text version
   (it never switches by itself).
5. A 60 Hz display never reports less than 16.7 ms, so headroom is probed: after 4 good windows the ratio goes up 7 %; a probe that makes
   the next window slow is undone and the next probe waits 20 s, then 40 s, … up to 160 s.
6. A steady ~33.3 ms with no jitter is either a browser capping rAF at 30 fps (battery saver) or a GPU-bound frame that always just misses
   the refresh. One window at the resolution floor tells them apart: if it is still 33.3 ms it is a cap (the ratio goes back, nothing else
   changes), otherwise it was load.

Simulated laptops (frame time = CPU + GPU × pixels, on a v-synced 60 Hz screen) settle at 60 fps for 99 % of frames within seconds, by
lowering the resolution (for example a GPU that needs 26 ms at DPR 1.5 settles near DPR 1.1). These are models, not measurements.

## Measuring on real hardware

```bash
npm run dev                       # terminal 1
HEADED=1 npm run perf             # terminal 2: opens a real browser window on this machine's GPU
```

Options: `TIERS=medium`, `POSES=home,bins,counter,rack`, `SECONDS=8`, `SIZE=1920x1080`, `--json`. Keep the window visible and the laptop
on mains power. It prints, per tier and view: lights, draw calls, triangles, post passes, then the median fps, the 95th percentile frame
time and the share of frames that met a 60 Hz refresh, measured with the governor frozen (so each tier is shown at its full resolution;
in normal use the governor would lower the resolution until 60 fps holds). Headless (no `HEADED`), it runs on SwiftShader: the budgets are
right, the frame rates are meaningless.

## Known costs and limits

- First load compiles about 120 shader programs. With `KHR_parallel_shader_compile` (Chrome on real GPUs) this runs off the main thread; the
  software renderer used here does not have it, so the build appears to block the page for several seconds there.
- The sun's shadow map is re-rendered every 2nd frame (every 3rd on low): frame costs alternate slightly.
- Not measured: real frame rates, GPU memory, thermals, battery. No fps figure in this repository is a measurement.
