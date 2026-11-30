# Characters

The shopkeeper (the boss, the shop's AI host) and the two customers are **rigged 3D characters**, not primitives glued together.
They are sculpted and baked offline by a small, dependency-light pipeline in `scripts/characters/`, then loaded at runtime from
`assets/characters/`.

Art direction v2 (see `docs/ART_DIRECTION.md` §6): the boss follows the owner's model sheet (red glossy leather jacket with black V-bands,
matte deep-brown skin, tight black curls) and the two customers wear 1980s clothes. Outfits, materials, colours and silhouettes follow the
references; **faces are original** (the references show real people: no face is copied, nobody is named).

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
| `shopkeeper` | the boss, behind the counter | red glossy leather jacket, two raised black V-bands from the shoulders to a low apex, black shoulder/outer-sleeve bands, quilted stand collar, snap placket, chest flap pocket, slanted zip pocket, ribbed waistband, black belt and buckle, pushed-up sleeves with black forearm straps; slim red trousers, white socks, black loafers; tight black curls (about 300 baked curls + a forehead fringe); slender long-fingered hands | `leather`, `metal`, `skin` (matte, `style.skinMatte = 1`), `hair`, `cloth`, `shoe` |
| `visitor-a` | 1980s male customer flipping through a bin (decorative) | orange quilted down vest over a stone-washed denim jacket with rolled cuffs, pale blue/white check shirt, high-waisted jeans, white high-top sneakers, feathered light-brown quiff | `nylon`, `denim`, `cloth`, `soft`, `shoe`, `hair`, `skin` |
| `visitor-b` | 1980s female customer at the CD shelf (decorative) | big golden-blond hair, black leather biker jacket (diagonal zip, studs, epaulettes, red ribbon pin), black scoop top, wide black belt with a silver buckle, high-waisted leopard trousers, pointed ankle boots, gold hoops | `leather`, `metal`, `cloth`, `hair`, `skin`, `shoe` |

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
`pose=talk`, `parts=a,b`, `base=<path>`, plus `light=day`, `tier=low|medium|high`, `matte=0..1`, `yaw=`, `bg=`, `mat=<material>:<parts|*|clothes>[:rrggbb]`
to force a material, `swatch=<material>[:hex],...` for material swatches without a character), e.g.
`http://localhost:8080/tests/visual/character.html?id=shopkeeper&lod=hi&light=day&cam=0.42,1.74,1.0&target=-0.01,1.67,0&fov=20`.

## Level of detail and budgets

* `hi`: the boss only, on the high tier (about 109 k triangles, 1.7 MB). `lo`: everything else (the boss about 41 k triangles, 0.65 MB;
  customer A about 34 k, 0.54 MB; customer B about 35 k, 0.56 MB). The customers' `hi` files (about 105 k / 101 k triangles) are kept for the
  harness and future use; the shop does not load them.
* The customers always load `lo`, also on the high tier: they are never seen closer than shop distance, and characters are the biggest
  triangle cost of a frame (drawn again in the shadow and AO passes).

## Behaviour (`people.js`)

Customers: A bends over a bin flipping a record (the bend is in the back, the head only tilts a little: a strong head-bone pitch parts
the lips); B reaches to the CD shelf. Neither talks.

Shopkeeper: counter pose, breathing, **greeting wave** (`world.greetShopkeeper()`), head and eye tracking of the camera, **jaw while talking**
(`world.setShopkeeper({ talking: true })`), random blinking, nodding to the music, invisible **pick proxies** (head, torso, arms).
The character hangs from an invisible `shopkeeper-anchor` lifted by 0.17 m. `world.focus('shopkeeper')` aims at
`anchor + userData.focusY` (eye height) with `userData.focusFov = 7.5`: the chat hero zoom frames head and shoulders, pushed aside so the chat
panel (left dock on desktop, bottom sheet on phones) does not cover the face.

## Limits (honest)

* Procedural, browser-rendered geometry: SDF sculpt, one vertex-colour map, no hand-authored UV textures, no baked GI. Faces are stylised and
  clearly simpler than a hand-sculpted console character; "console-grade" is the ambition, not the claim.
* Cloth is skinned, not simulated; hair does not move.
* Facial animation: blink, eye/head tracking, jaw while talking. No visemes or expression blend shapes.
* Only verified with a software renderer (SwiftShader): no measurement on a real GPU.
