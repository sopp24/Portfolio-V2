# Characters

The shopkeeper (the boss, the shop's AI host) and the two customers are **rigged 3D characters**, not primitives glued together.
They are sculpted and baked offline by a small, dependency-light pipeline in `scripts/characters/`, then loaded at runtime from
`assets/characters/`.

Phase-8 cast (see `docs/ART_DIRECTION.md` §6): the same people and outfits, redrawn as **anime** characters that sit in the soft, painted
shop (§10): clean shapes, drawn faces, soft cel shading and a thin coloured outline. Outfits, colours, silhouettes and generic hair types
follow the owner's references; **faces are original** (the references show or imitate real, famous people: no face is copied, nobody is
named, no real brand logo is used, no existing anime character is copied).

## Why this pipeline

* No external model licences: every vertex is generated from code (signed-distance-field sculpting), so the characters are fully original
  and can be re-tuned (face proportions, hair, clothes, colours) by editing numbers.
* No heavy runtime: the shipped files are small quantised binaries loaded with a short parser, no glTF loader.
* Real skeleton: 18 bones (hips → spine → chest → neck → head → jaw, shoulders/arms/hands, legs/feet) with skin weights baked from bone
  proximity, or custom weights where a garment needs them (the jackets), so the characters can be posed and animated in code.

## Files

| File | Role |
| --- | --- |
| `scripts/characters/sdf.js`, `mesher.js`, `rig.js`, `bake-lib.js`, `util.js` | SDF primitives, surface-nets mesher, skeleton and weights, quantised writer |
| `scripts/characters/parts.js` | shared parts: hands, torso/sleeves, legs, shoes, hair helpers, folds, baked AO, weights |
| `scripts/characters/head-anime.js` | phase 8: the anime head (one parametric, original sculpt for the whole cast): a smooth face front with no sockets (the features are drawn), a small nose, simple ears, softened face normals (`normalFn`), the drawn-feature layout (`face`: eye centre, mouth / nose height, the jaw edge for the beard) |
| `scripts/characters/parts-anime.js` | phase 8: anime hair: `animeHair` (a mass cut at the hairline + bold leaf locks laid on the mass or hugging the skin), `animeSweptHair` (customer A), `animeCapCurls` (the shopkeeper's curl clusters under the cap) |
| `scripts/characters/realism.js` | realism kit (phase 5-7; still used: hair roots / coils / `hairPart`, `realHandPart` five-finger hands; the strand brows, beard and mouth interior are no longer used by the anime cast) |
| `scripts/characters/garments.js` | shared garment helpers: torso / sleeve shapes, buttons and pins on a surface, `zoneWeights` (volume-based skinning), `jeansParts` |
| `scripts/characters/character-builder.js` | LOD budgets (`LODS`, overridable per character with `def.lods`), brows, assembly of a character from its definition |
| `scripts/characters/head.js`, `head-v2.js`, `head-<id>.js` | older face builders (realistic phase 5-7 faces), kept for reference; `head.js surfaceZ` / `jawWeight` are still shared |
| `scripts/characters/parts-<id>.js`, `defs/<id>.js` | one garment (and older hair) module and one definition per character (`shopkeeper`, `visitor-a`, `visitor-b`, `walkers`) |
| `scripts/characters/bake.mjs` | bake entry point |
| `src/scene/character.js` | runtime loader: all parts merged into ONE skinned mesh (+ the outline), face animation (head / eye tracking, blink, visemes, smile) |
| `src/scene/character-toon.js` | phase 8: the anime uber material (cel shading, drawn face, hair highlight band, prints) and the inverted-hull outline (below) |
| `src/scene/character-core.js` | binary parser, geometry / skeleton builders, quality tiers, `createCharacterMaterial` (harness swatches) |
| `src/scene/people.js` | places, poses and animates the three characters; `people-legacy.js` is the procedural fallback used if the files cannot load |

## The cast

| Id | Who | Outfit (from the references) | Anime design (original) |
| --- | --- | --- | --- |
| `shopkeeper` | the shop's AI host, behind the counter (hero, framed close in the chat) | blue wool flat cap (eight panels, button, short brim); chunky striped knit sweater (navy / mid-blue / grey-blue / cream stripes, blue sleeves with stripes, ribbed crew neck, cuffs, hem) tucked into high-waisted jeans; white shirt collar; patterned suspenders (sliders, clips, X back); dark brown shoes | deep-brown skin; calm, friendly eyes with warm brown irises and a strong upper lash line; straight full brows; a tidy short beard (a band along the jaw edge, a full chin, sideburns, a thin moustache) drawn as one clean shape; short black curls under the cap as round curl clusters and a few fat curls under the brim |
| `visitor-a` | young man browsing the crates (decor) | boxy stone-washed denim jacket (stand collar, yoke, pockets, buttons), cuffs rolled over a pale dotted lining, two generic pins; gingham shirt over a dark red tee; high-waisted straight jeans, dark belt; white sneakers with a plain red side panel | fair skin with a light blush; open, curious eyes with hazel-green irises; brown hair as an anime cut: a soft volume swept back from a parting on his left, six pointed fringe locks swept across the forehead, side locks over the temples, pointed locks at the nape |
| `visitor-b` | woman at the wall shelves / CD cubes (decor) | mustard-yellow cropped blazer (notched lapels, one button, flap pockets, sleeves pushed up) over a white tank; light-blue high-waisted jeans, slim tan belt; brown ankle boots; small gold hoops | warm medium-brown skin with a light blush; big warm eyes, dark-brown irises, full upper lashes with a lifted flick; softly arched brows; big curly honey-brown hair as large round curl clusters with plump ringlets at the outline |
| `walker-a/b/c` | street passers-by (seen through the windows and in the intro) | a stone raincoat / a colour-block windbreaker / an olive blouson, everyday trousers and shoes | bold, simple drawn faces (read from the street), chunky anime haircuts: a side parting, a dark bob with a straight-cut fringe, short grey hair |

## Anime pass (phase 8)

**Sculpt** (`head-anime.js`, per-character parameters in `def.head`): a slightly larger cranium, a smooth face front gently flattened over
the eye band (no sockets, no sculpted lips), soft cheeks, a clean jaw tapering to a soft chin, a small nose, simple rolled ears, a slender
neck. The face's shading normals are softened towards one smooth form (`normalFn`, baked as the part's normals through `spec.normal` in
`bake-lib.js`): the face shades in one calm tone with a clean shadow shape. Nothing is weighted to the jaw (`P.noJaw`): the mouth is drawn.
Garments keep their sculpts, with the baked AO and the fold reliefs scaled down for the anime characters (`def.bake = { ao, folds }`, the
global `BAKE` scales of `parts.js`): flat, painted colours and simpler, cleaner folds. The brows, beard and eyes are not geometry any more.

**Drawn face** (`def.face`, written into the manifest as `face`, drawn by `character-toon.js toonFace` on the head part from its bind-pose
position, so it is crisp at any zoom and costs no geometry):
* eyes: the eye shape between two lid curves (`eye.inner/outer` corners, `up/low` arch heights, peaks, powers), a white with the upper
  lid's soft shadow, a tall iris (`eye.iris = [radius, aspect, x, y]`, colours `irisColor` / `irisDark`) dark at the top, clear at the
  bottom, with a dark rim and a pupil, two highlights that follow the iris, a thick upper lash line thickening to the outer corner with a
  flick (`lashW`, `flick`), a thinner lower lash line, a double-lid crease. Blink closes the upper lid onto the lower one; eye tracking slides
  the iris (both from `Character.animateFace`). At shop distance the fine marks fade and the lash line keeps a minimum width.
* brows (`brow.x0/x1/dy/arch/w0/w1/tilt`, raised by `brow` expression), mouth (`mouth.w`, line, inner, tongue colours): a line with a soft
  lower-lip tick when closed, open shapes for talking (open / wide / round: visemes A I U E O, a tongue, the upper teeth), a smile curve; a
  nose tick under the tip; a blush (`blush`); the shopkeeper's beard (`beard`: a band along the jaw edge sampled by the head builder,
  `face.jaw`, a full chin, sideburns, a moustache).
* the head part writes alpha 0.5 (the shop's crisp mask, `postfx.js`): the painterly smoothing of the shop's grade pass skips the faces.

**Shading** (`character-toon.js`, one `MeshStandardMaterial` patched per character, one program shared by the whole cast): each scene light
goes through a soft painted ramp (a soft terminator plus a brighter top band; skin uses two tones only), the environment (the shop's probe)
is a flat ambient (one irradiance fetch with the normal bent towards the camera) tinted per part as the shadow colour (cool on clothes and
hair, warm on skin) with a little extra saturation, a gentle rim at the silhouettes, stepped highlights on leather and metal only. A per-
vertex part id (`toonMat`, from the manifest's material names) picks the look: skin, face, hair (the anime highlight band: a jagged ring on
the crown facing the camera, `style.toon.hair = [latitude, width, strength, teeth]`), the gingham check and the dotted lining (drawn from the
bind-pose position, faded to their mean colour by pixel footprint), leather / shoes, metal, cloth. Tunables: `style.toon` (`ramp`, `gain`,
`bend`, shade tints), see `TOON_DEFAULTS`.

**Outline** (`createOutlineMesh`): a second `SkinnedMesh` sharing the geometry and the skeleton, back faces pushed out along the skinned
normal by ~1.2 px (clamped to `minW`..`maxW` metres: thin at chat zoom, never fat at shop distance), pushed back along the view ray so it
only shows at silhouettes, coloured from the surface (a dark, saturated version of the vertex colour, warm-tinted like the shop's ink lines).
Thinner on the face, the straps and the metal. `style.outline = { px, maxW }` per character.

**Draw calls**: a character is ONE skinned mesh plus its outline (two draws; the old realistic characters were ~7 material meshes plus ~16
eye meshes). The outline is off for the decorative customers on the low tier (`people.js`). The walkers: one mesh, the outline and the
contact shadow.

**Animation** (`Character.animateFace`): head / neck tracking as before, the drawn irises lead the head, random blinks, talking mouth shapes
changing every ~0.1 s with short pauses, a smile (the shopkeeper smiles a little at rest and fully while greeting) that lifts the lower lids
and the brows. The jaw bone stays still. The harness can freeze the face: `face=open,wide,round,smile,blink,brow`.

## Realism kit (phase 5-7: `scripts/characters/realism.js`, opt-in per definition)

> Superseded for faces by the anime pass: the bake helpers stay in `realism.js` (hands, hair roots and coils are still used), but the runtime
> parts below (real eyes, tear lines, the beard material) were removed from `character.js` / `character-core.js` in phase 8.

* **Eyes** (`def.eyes.real`): the head builder writes the globe radius and the lid lines; the runtime (`character.js` `buildRealEyes`) builds
  a painted iris / sclera texture, a bulged additive cornea, lids with a rounded margin, lashes (two-sided cards), the caruncle and an
  eye-occlusion shell. `irisR` is the iris angular radius on the globe: 29-30 deg on a 12 mm globe = an ~11.6-12 mm iris.
* **Brows** (`def.brows.strands`): a soft base layer plus tapered strands in a herringbone. **Face tone**: `faceTone()` (redder ears / nose /
  cheeks, darker lids and crease, light-catching planes, mottling).
* **Hands** (`def.hands = { real: true, size, width, curl, spread, thumbOut, palm, nail, knuckle }`): `realHandPart()`, five fingers with three
  phalanges, joint knuckles and metacarpal ridge, finger pads, raised nails, a thumb with a thenar web, lighter palms. Rigid on the hand bone.
* **Beard** (`def.beard = { material, color, thick, moustache, relief, top, neck, tris }`): hair DENSITY, not a painted slab. `beardDensity()`
  is the density field (dense in the middle, thinning over ~1-1.5 cm at the cheek line, the sideburns and the neckline, a little patchy, a
  thin bare margin at the lips, nothing inside the mouth). `beardPart()` is a shell as thick as the density allows (~1.5 mm where dense, soft
  lumps) that sinks under the skin where the density is low, so it surfaces gradually; its vertex colour is the skin under it and the bake
  writes the density as an extra per-vertex byte (`spec.density`, read at runtime as the `density` attribute). The `beard` material draws
  short hairs over the skin, as many as the density asks for (sparse at the edge up close, the average tone far away). `beardShadow()` puts
  the faint shadow of the sparse hairs in the head's own colour, and the head surface is sunk 2.5 mm under the dense beard so the simplified
  head mesh never pokes through the shell. Skinned with the head's weights: it follows the jaw while talking.
* **Mouth interior** (`mouthInterior()`, used by all three heads): the upper and lower teeth as two bands on a curved dental arch (crown
  separations, a darker translucent incisal edge, shading to shadow towards the back), ~2.8 mm apart at rest so the bake never fuses them; a
  tongue; a cavity plus a thin vestibule behind the lips across the whole mouth. `P.mouthInner = { bite, zMax, halfW, mw, cutW }` makes the
  jaw split sharp at the bite plane inside the mouth (`jawWeight`), lets the lip corners blend (they stretch like a commissure), and makes the
  bake open the lip seam (finer than a voxel) in the raw mesh (`spec.cut`, border locked during simplification), so the jaw parts the lips
  instead of stretching a membrane between them. The face down to the chin is rigid on the head bone (`headWeights`): a head pitch no longer
  parts the lips.
* **Hair**: `scatterRoots` + `coilLock` / `waveLock` + `hairPart` (tight curls), `clumpLock` (feathered locks); customer B's big curly hair
  (`parts-visitor-b.js curlyVolumeHair`) is a volume made of rounded curl clusters (a smooth Voronoi field with a zero-slope rim, so clusters
  meet in soft valleys instead of V creases that the low LOD faceted; a gentle spiral groove on hi only) plus plump ringlets at the outline.
  Customer A's feathered hair takes the skin colour at the very edge of its shell (the stepped low-LOD edge disappears into the forehead).
* **Tear lines** (runtime, `character.js tearLineGeometry`): a thin wet meniscus strip along the lower lid margin (and a thinner one under the
  upper lid), drawn with the cornea's additive glossy material and parented to the lids (they blink with them). `def.eyes.tear` scales it
  (0 = off); `def.eyes.caruncle`, `lidColor` set the tear-duct and lid-shell colours.
* **Skinning**: garments use `zoneWeights()` (sleeve tube -> arm bones, body -> torso bones, a ~2 cm blend band at the armpit), so raised or
  forward arms never pull a cape of cloth off the torso.

## Runtime materials (phase 5-7, replaced)

The phase 5-7 realistic materials (`skin`, `leather`, `denim`, `knit`, `wool`, `beard`, ... with triplanar detail textures, clearcoat and
fake subsurface scattering) and the real eyes (globe, cornea, lids, lashes, tear lines) were replaced in phase 8 by the anime uber material
and the drawn face above. The manifest's material names are kept: they select the per-part look (`character-toon.js TOON_ID`), and
`createCharacterMaterial(name)` still builds one look for the harness swatches (`swatch=`) and overrides (`mat=`).

## Regenerating

```bash
npm install                                    # installs meshoptimizer (mesh simplification) for the bake script
npm run bake:characters                        # all characters, both levels of detail
node scripts/characters/bake.mjs shopkeeper    # one character, both LODs
node scripts/characters/bake.mjs visitor-a --lod lo
# work in progress without touching the shipped files (written as assets/characters/<name>.<lod>.*; delete them before committing):
OUT_ID=shopkeeper-wip node scripts/characters/bake.mjs shopkeeper --lod lo
```

Outputs: `assets/characters/<id>.<lod>.json` (manifest: bones, parts, materials, style, the drawn face `face`) and `<id>.<lod>.bin`
(quantised geometry, colours, skin indices/weights). Commit them: the site is served as static files.

Look at a character with the harness `tests/visual/character.html` (query: `id`, `lod`, `cam`, `target`, `fov`, `look`, `env`, `key`, `exp`,
`pose=counter|wave|talk|browse|cd` (the exact shop poses from `people.js` `applyShopkeeperPose` / `applyCustomerPose`; `t=<s>` freezes the clock),
`parts=a,b`, `base=<path>`, plus `light=day` (the old daylight shop rig), `light=warm` (a neutral warm interior rig, a stand-in for the baked warm shop), `tier=low|medium|high`, `yaw=`, `bg=`, `mat=<material>:<parts|*|clothes>[:rrggbb]`
to force a part look, `swatch=<material>[:hex],...` for swatches without a character, `outline=0|1`, `smile=0..1`, and
`face=open,wide,round,smile,blink,brow` to freeze the drawn face, e.g. `face=0.85,0.35,0,0.2,0,0.2` = talking "A"), e.g.
`http://localhost:8080/tests/visual/character.html?id=shopkeeper&lod=hi&light=day&cam=0.42,1.74,1.0&target=-0.01,1.67,0&fov=20`.

## Level of detail and budgets

* `hi`: the shopkeeper only, on the high tier (budget <= 1.7 MB / ~110 k triangles). `lo`: everything else (shopkeeper <= 650 KB / ~41 k;
  customers <= 650 KB / ~35 k; walkers <= ~250 KB / ~8 k). Actual numbers are printed by the bake (`-> <id>.<lod>: <KB>, <tris>`). Phase 8:
  shopkeeper hi 1317 KB / 84 k, lo 532 KB / 34 k; customer A lo 493 KB / 31.5 k; customer B lo ~500 KB / 31.7 k; walkers ~100-110 KB /
  6.3-7 k. The customers' `hi` files (~1.3 MB / ~82 k) are kept for the harness; the shop does not load them.
* The outline draws the character's triangles a second time in the main pass only (it is skipped in the shadow pass, the AO pre-pass and
  the floor reflection).
* The customers always load `lo`, also on the high tier: they are never seen closer than shop distance, and characters are the biggest
  triangle cost of a frame (drawn again in the shadow and AO passes).
* Thin parts (straps) need a sensible simplifier `error`: too low and the triangle target is ignored, too high and a thin two-sided shell
  crumples.

## Behaviour (`people.js`)

Placement: each character stands at an anchor read from the environment if it provides one (the baked shop's `ctx.baked.anchor(name)`, else
`ctx.anchors[name]` or a scene object named `anchor:<name>`, names `shopkeeper`, `customer-a`, `customer-b`, as in `assets/shop/shop.json`), else at the `layout.js` positions.

Customers: A bends over a bin flipping a record (the bend is in the back, the head only tilts a little); B reaches to the CD shelf.
Neither talks.

Shopkeeper: counter pose, breathing, **greeting wave** with a smile (`world.greetShopkeeper()`), head and eye tracking of the camera,
**talking mouth shapes** (`world.setShopkeeper({ talking: true })`), random blinking, nodding to the music, invisible **pick proxies**
(head, torso, arms).
The character hangs from an invisible `shopkeeper-anchor` lifted by 0.17 m. `world.focus('shopkeeper')` aims at
`anchor + userData.focusY` (eye height) with `userData.focusFov = 7.5`: the chat hero zoom frames head and shoulders, pushed aside so the chat
panel (left dock on desktop, bottom sheet on phones) does not cover the face.

## Limits (honest)

* Procedural, browser-rendered geometry: SDF sculpt, one vertex-colour map, no hand-authored UV textures. The anime look comes from the
  drawn face, the cel ramps and the outline over simplified sculpts; it is clearly simpler than a hand-modelled anime game character (no
  hand-painted hair cards, no per-shot face normal tweaks). Stripes and pattern edges are vertex colours, so they step slightly at close range
  on `lo`.
* Cloth is skinned, not simulated; hair does not move.
* Facial animation: blink, eye / head tracking, talking mouth shapes (cycled, not lip-synced to the text), smile, brow raise. No other
  expressions.
* The cel ramp is applied per scene light: under several overlapping lights a surface can show more than three tones. The outline is an
  inverted hull: very thin open shells can show a dark rim, and at grazing angles a crease can show a short line.
* The drawn features are 2D shapes projected on the face along its depth axis: seen strictly from the side they compress like a painted face.
* Only verified with a software renderer (SwiftShader): no measurement on a real GPU, no fps claim.

## Street walkers (phase 7, anime since phase 8)

Three lightweight passers-by (`defs/walker-a|b|c.js`, shared `parts-walkers.js`): original anime faces (the anime head and a bold drawn
face), chunky anime haircuts (`animeHair`), everyday 1980s/90s clothes, no logos; baked `lo` only (`def.onlyLods`), about 6.3-7k triangles
and 100-110 KB each. At runtime `src/scene/character-walkers.js` merges each into one skinned mesh with the anime uber material (+ its
outline and its shadow decal: 3 draws, only while walking by) with a procedural walk cycle tied to the distance walked and a blink every few
metres. `room.js` street life uses them on the baked shop; the old mannequins stay as the fallback.

Notes: the shopkeeper's suspender straps are meshed at 1.6 mm on both LODs (thinner voxels folded the two-sided shell and showed its dark
underside).
