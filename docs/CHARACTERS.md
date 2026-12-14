# Characters

The shopkeeper (the boss, the shop's AI host) and the two customers are **rigged 3D characters**, not primitives glued together.
They are sculpted and baked offline by a small, dependency-light pipeline in `scripts/characters/`, then loaded at runtime from
`assets/characters/`.

Phase-5 cast (see `docs/ART_DIRECTION.md` §6): a **realistic** style with new outfits from the owner's target renders. Outfits, materials,
colours, silhouettes, generic hair type and skin finish follow the references; **faces are original** (the references show or imitate real,
famous people: no face is copied, nobody is named, no real brand logo is used).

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
| `scripts/characters/realism.js` | realism kit: face tone map, strand brows, hair coils / clumps / caps, `realHandPart` (five-finger hands), `beardDensity` / `beardShadow` / `beardPart`, `mouthInterior` (dental arch, tongue) |
| `scripts/characters/garments.js` | shared garment helpers: torso / sleeve shapes, buttons and pins on a surface, `zoneWeights` (volume-based skinning), `jeansParts` |
| `scripts/characters/character-builder.js` | LOD budgets (`LODS`, overridable per character with `def.lods`), brows, assembly of a character from its definition |
| `scripts/characters/head.js`, `head-v2.js` | older shared face builders (realistic / stylised), kept for reference |
| `scripts/characters/head-<id>.js`, `parts-<id>.js`, `defs/<id>.js` | one face builder, one garment/hair module and one definition per character (`shopkeeper`, `visitor-a`, `visitor-b`) |
| `scripts/characters/bake.mjs` | bake entry point |
| `src/scene/character.js` | runtime loader: skinned parts, procedural eyes (sclera/iris sphere, additive cornea shell, lids, catch-light), face animation |
| `src/scene/character-core.js` | binary parser, geometry/skeleton builders and the character materials (below) |
| `src/scene/people.js` | places, poses and animates the three characters; `people-legacy.js` is the procedural fallback used if the files cannot load |

## The cast

| Id | Who | Outfit (from the references) | Materials |
| --- | --- | --- | --- |
| `shopkeeper` | the shop's AI host, behind the counter (hero, framed close in the chat) | blue wool flat cap (eight panels, button, short brim); chunky striped knit sweater (navy / mid-blue / grey-blue / cream stripes, blue sleeves with stripes, ribbed crew neck, cuffs, hem) tucked into high-waisted jeans; white shirt collar at the neck; patterned woven suspenders (front sliders and clips, X back); dark brown shoes; short black curls under the cap; short trimmed beard (original face); matte deep-brown skin; slender build | `knit`, `wool`, `webbing`, `metal`, `cloth`, `denim`, `shoe`, `hair`, `beard`, `skin` |
| `visitor-a` | young man browsing the crates (decor) | boxy stone-washed denim jacket (stand collar, yoke, chest and lower flap pockets, buttons, top-stitching), cuffs rolled over a pale dotted lining, two generic pins; gingham shirt over a dark red tee; high-waisted straight jeans, dark belt; white leather low-top sneakers with a plain red side panel; short brown feathered hair | `denim`, `lining`, `gingham`, `soft`, `metal`, `leather`, `shoe`, `hair`, `skin` |
| `visitor-b` | woman at the wall shelves / CD cubes (decor) | mustard-yellow cropped blazer (notched lapels, one button, flap pockets, sleeves pushed up) over a white tank; light-blue high-waisted jeans, slim tan belt; brown ankle boots; small gold hoops; big curly honey-brown hair | `cloth`, `soft`, `denim`, `leather`, `metal`, `plain`, `shoe`, `hair`, `skin` |

## Realism kit (`scripts/characters/realism.js`, opt-in per definition)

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

## Runtime materials (`character-core.js`)

Every part names a material in the manifest; unknown names fall back to `cloth`. All are `MeshPhysicalMaterial`s patched with a small shader
kit (triplanar detail faded by pixel footprint, so nothing shimmers at shop distance).

| Material | Look |
| --- | --- |
| `skin` | wrapped diffuse with a tinted terminator (cheap subsurface scattering), soft rim. `style.skinMatte` (0..1): 1 = matte (roughness 0.7, specular 0.3, no clearcoat, faint pore relief at close range). The richness terms of the matte finish (saturation, warm ambient, red terminator) scale with how deep `style.skin` is, so light skin does not turn orange. |
| `leather` | clearcoat 0.6, roughness 0.3, large irregular pebble grain on the base layer only (smooth coat highlights) |
| `denim` | matte twill (subtle diagonal rib + weft flecks at close range) and a stretched stone-wash lightness breakup |
| `nylon` | satin, sheen tinted by the dye colour (orange stays orange) |
| `metal` | metalness 0.92, roughness 0.24, boosted environment reflection (buckles, snaps, studs, hoops) |
| `hair` | glossy clearcoat band; the response follows the vertex colour: near-black hair gets a neutral sheen and rim (stays black), blond a warm golden sheen |
| `cloth`, `soft`, `plain`, `shoe` | woven/soft fabrics, brows, shoes |
| `knit` | chunky wool knit: stockinette stitch columns (bump + darker valleys, oriented triplanar on the bind pose) at close range, faded out by pixel footprint; very rough with a fuzzy sheen. Stripes are vertex colours |
| `wool` | felted wool (the cap): matte, soft sheen tinted by the dye, fine fibre bump |
| `webbing` | woven straps: a fine weave bump (no crumpled fbm relief) |
| `lining`, `gingham` | cotton prints drawn in the shader (a dot print, a gingham check) over plain vertex colours, faded to the print's mean tint by footprint (a vertex-colour print aliases at this density) |
| `beard` | short beard / stubble: the vertex colour is the skin under the beard, the `density` attribute the hair density; short hairs (`stubbleTexture`, ~22 per 9 mm tile, ids thresholded by the density) drawn over the skin at close range with a fine hair bump, faded by pixel footprint to the Poisson-average tone; very rough, faint neutral sheen, polygon offset over the skin. Low tier: the average tone only |

Tiers: `low` = no texture fetch and no clearcoat on fabrics/hair; `medium` = one triplanar fetch per detail layer; `high` = everything (pores
included). `people.js` passes the shop's quality id to `loadCharacter()`.

**Eyes** (`def.eyes = { iris, size, lid, lowerLid, irisR, pupil, lidScale, catch, sclera }`): `lid` is how far the upper lid is RAISED (higher =
more open), `irisR` the iris angular radius in degrees. The cornea is a black additive glossy shell: it only adds reflections, so dark irises
stay readable in daylight.

## Regenerating

```bash
npm install                                    # installs meshoptimizer (mesh simplification) for the bake script
npm run bake:characters                        # all characters, both levels of detail
node scripts/characters/bake.mjs shopkeeper    # one character, both LODs
node scripts/characters/bake.mjs visitor-a --lod lo
# work in progress without touching the shipped files (written as assets/characters/<name>.<lod>.*; delete them before committing):
OUT_ID=shopkeeper-wip node scripts/characters/bake.mjs shopkeeper --lod lo
```

Outputs: `assets/characters/<id>.<lod>.json` (manifest: bones, parts, materials, style, eyes) and `<id>.<lod>.bin` (quantised geometry,
colours, skin indices/weights). Commit them: the site is served as static files.

Look at a character with the harness `tests/visual/character.html` (query: `id`, `lod`, `cam`, `target`, `fov`, `look`, `env`, `key`, `exp`,
`pose=counter|wave|talk|browse|cd` (the exact shop poses from `people.js` `applyShopkeeperPose` / `applyCustomerPose`; `t=<s>` freezes the clock),
`parts=a,b`, `base=<path>`, plus `light=day` (the old daylight shop rig), `light=warm` (a neutral warm interior rig, a stand-in for the baked warm shop), `tier=low|medium|high`, `matte=0..1`, `yaw=`, `bg=`, `mat=<material>:<parts|*|clothes>[:rrggbb]`
to force a material, `swatch=<material>[:hex],...` for material swatches without a character), e.g.
`http://localhost:8080/tests/visual/character.html?id=shopkeeper&lod=hi&light=day&cam=0.42,1.74,1.0&target=-0.01,1.67,0&fov=20`.

## Level of detail and budgets

* `hi`: the shopkeeper only, on the high tier (budget <= 1.7 MB / ~110 k triangles). `lo`: everything else (shopkeeper <= 650 KB / ~41 k;
  customers <= 650 KB / ~35 k). Actual numbers are printed by the bake (`-> <id>.<lod>: <KB>, <tris>`); see the phase-5 report for the current
  values. The customers' `hi` files are kept for the harness; the shop does not load them.
* The customers always load `lo`, also on the high tier: they are never seen closer than shop distance, and characters are the biggest
  triangle cost of a frame (drawn again in the shadow and AO passes).
* Thin parts (brows, beard, straps) need a sensible simplifier `error`: too low and the triangle target is ignored, too high and a thin
  two-sided shell crumples.

## Behaviour (`people.js`)

Placement: each character stands at an anchor read from the environment if it provides one (the baked shop's `ctx.baked.anchor(name)`, else
`ctx.anchors[name]` or a scene object named `anchor:<name>`, names `shopkeeper`, `customer-a`, `customer-b`, as in `assets/shop/shop.json`), else at the `layout.js` positions.

Customers: A bends over a bin flipping a record (the bend is in the back, the head only tilts a little: a strong head-bone pitch parts
the lips); B reaches to the CD shelf. Neither talks.

Shopkeeper: counter pose, breathing, **greeting wave** (`world.greetShopkeeper()`), head and eye tracking of the camera, **jaw while talking**
(`world.setShopkeeper({ talking: true })`), random blinking, nodding to the music, invisible **pick proxies** (head, torso, arms).
The character hangs from an invisible `shopkeeper-anchor` lifted by 0.17 m. `world.focus('shopkeeper')` aims at
`anchor + userData.focusY` (eye height) with `userData.focusFov = 7.5`: the chat hero zoom frames head and shoulders, pushed aside so the chat
panel (left dock on desktop, bottom sheet on phones) does not cover the face.

## Limits (honest)

* Procedural, browser-rendered geometry: SDF sculpt, one vertex-colour map, no hand-authored UV textures, no baked GI. Faces are believable
  at shop distance and in the chat zoom but clearly simpler than a hand-sculpted console character; "console NPC quality" is the ambition,
  not the claim. Stripes, check and print edges are vertex colours or shader prints, so they step slightly at close range on `lo`.
* Cloth is skinned, not simulated; hair does not move.
* Facial animation: blink, eye/head tracking, jaw while talking (up to ~8.6 deg). No visemes or expression blend shapes.
* The opened lip seam is about one voxel wide at rest: very close up a thin muted line shows between the closed lips; on the low LOD a
  couple of pixel-sized slivers can show at the mouth corners when the jaw is fully open.
* Only verified with a software renderer (SwiftShader): no measurement on a real GPU.

## Street walkers (phase 7)

Three lightweight passers-by (`defs/walker-a|b|c.js`, shared `parts-walkers.js`): original generic faces, everyday 1980s/90s clothes, no
logos; baked `lo` only (`def.onlyLods`), about 7k triangles and 110 KB each, eyes baked. At runtime `src/scene/character-walkers.js`
merges each into one skinned mesh (2 draws with its shadow decal, only while walking by) with a procedural walk cycle tied to the
distance walked. `room.js` street life uses them on the baked shop; the old mannequins stay as the fallback.

Notes: brow strands accept a per-LOD override `def.brows.lo` (`edgeMin`, `clip`, `smooth`, `toneVar`, `innerSoft`); the shopkeeper's
suspender straps are meshed at 1.6 mm on both LODs (thinner voxels folded the two-sided shell and showed its dark underside).
