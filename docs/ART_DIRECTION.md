# Art direction v2 — "Midnight Video, but by day"

> Status: implemented (phase 1 of the v2 redesign, November 2026): daylight render, set and signage, UI and fonts, and the revised
> cast of §6 are in the site. The reference site (midnightvideo.cuchillo.rocks) could **not** be opened from the build
> environment (DNS blocked), so this direction is derived from the owner's description ("same DA, but in daytime, a much more modern
> font and global style, game-like, PS5/GTA-grade ambition") and from the character reference image they supplied. Nothing here
> copies the reference site's assets.

## 1. Intent

A **game-like, modern, stylised** record shop, lit by hard **daylight**. Think "AAA stylised third-person game hub": confident colour
blocking, clean sculpted forms, strong rim/key light, neon that is still visible in the sun, bold wide typography, HUD-style UI.
The shop is still a 1990s independent record store (brief unchanged: one room, fixed camera, 10 vinyl projects in 6 bins,
SOPP Agents rack, About corner, interactive shopkeeper) — what changes is the *rendering language* and the *UI language*.

Honest ceiling: this is a no-build, procedural, browser-rendered scene (no photoscans, no baked GI, no hand-authored 4K assets).
"PS5-grade" is the ambition and the benchmark for choices, not a claim about the result.

## 2. Palette (day)

| Token | Hex | Use |
| --- | --- | --- |
| `--ink` | `#12162B` | text on light, deep shadows, outlines, HUD frames |
| `--paper` | `#FFF6E3` | sunlit walls, UI cards |
| `--sun` | `#FFC83D` | key light colour accent, highlights, primary CTA |
| `--coral` | `#FF5B4A` | signage, danger/live dot, hot accents |
| `--cyan` | `#19D5E8` | neon, secondary accent, links, cool fill light |
| `--violet` | `#6B4DFF` | tertiary accent, coloured shadows |
| `--mint` | `#3EE6A8` | success / OPEN state / app rack |
| `--sky` | `#9ED8FF` | window light, fog tint |

Rules: 2–3 accents per surface, never all at once. Shadows are **coloured** (violet/blue fill vs warm sun), not grey. Neon stays on
in daylight (emissive + restrained bloom). Large flat colour fields on walls/furniture, with material detail kept subtle.

## 3. Typography

| Role | Family | Weights | Notes |
| --- | --- | --- | --- |
| Display / titles / signage | **Unbounded** | 600, 800, 900 | wide, uppercase for titles, tight tracking on big sizes |
| UI / body | **Space Grotesk** | 400, 500, 600, 700 | sentence case, 15–17 px body |
| HUD / labels / numbers / keycaps | **JetBrains Mono** | 400, 500, 700 | uppercase, +0.08em tracking, small sizes |

Self-hosted in `assets/fonts/` (already vendored, `assets/fonts/fonts.css`). The old families (Anton, Poppins, Special Elite, Playfair,
Caveat, Permanent Marker, Dirtyline) are **retired** from UI and in-world signage (Dirtyline also had a licence question). Hand-written
price tags may keep a marker face only if it clearly adds value; otherwise use JetBrains Mono.

## 4. UI language (DOM overlay)

- Light **frosted-glass** cards (`--paper` at ~78 % + backdrop blur) with `--ink` text, 1.5 px `--ink` hairline, 18–24 px radius, a hard 4 px offset
  shadow in `--ink` at 12 % for the "game card" feel; dark variant only for the intro/loader.
- **HUD corners**: mono labels ("SIDE A · 14:02 · OPEN"), thin corner brackets, keycap chips (`ESC`, `E`, `F`), pill status chips.
- Buttons: pill or 14 px radius, bold weights, primary = `--sun` fill + `--ink` text, secondary = outline; clear hover/pressed/focus states.
- Motion: short, springy (180–320 ms), `prefers-reduced-motion` respected. No decorative parallax that hurts reading.
- Loading screen: big Unbounded title, real progress (never fake), a spinning vinyl glyph or progress ring.
- Accessibility floor is unchanged: keyboard, focus rings (2 px `--ink` + 2 px `--sun`), contrast ≥ 4.5:1 for text, 44 px touch targets, FR/EN everywhere.

## 5. 3D rendering language

- **Lighting**: one strong warm sun through the windows (hard-ish shadows, coloured by sky fill), cool bounce from the street, warm practicals,
  neon emissives that read in daylight. Light shafts and dust stay. Roof blocks the sun (already fixed).
- **Grade**: filmic-but-punchy — more contrast and saturation than v1, lifted blacks removed, slight teal-orange split, soft bloom,
  subtle grain, gentle vignette, *no* heavy chromatic aberration. Optional light posterisation of shadows is allowed only if it stays subtle.
- **Materials**: stylised PBR. Cleaner albedos, less noisy dirt, bold colour fields, gloss on plastics/neon/vinyl, believable wood/metal.
  (Phase 3 replaced the v2 colour-block walls, ink wainscot and graphic checker floor with the owner's shop: sponge-painted sky-blue walls,
  light grey patterned tiles, white crates on blue racks; see §8.)
- **Props & signage**: modern wide typography in-world (neon, price tags, the SOPP AGENTS and À PROPOS boards), hand-lettered divider tabs
  and cards on the crates (§8), sticker accents, game-hub clarity: interactive objects must remain readable (no clutter that hides records).
- **Perf**: keep the three tiers (high / medium / low). New effects must be gated by tier.

## 6. Characters — phase-5 cast (realistic style, new outfits)

The owner replaced the cast with a **realistic** style and new outfits, from a set of target renders of the shop and outfit references
(`/tmp/claude-0/-home-user-Portfolio-V2/2fc7eb57-d3c6-5ae0-a888-d464d9bb8615/images/{35,27,28,30}.jpg` for the shop renders,
`{26.jpg,33.webp,32.jpg}` for the outfits). Target quality: believable adults at current console NPC quality within what the SDF pipeline
can reach, never uncanny.

**Likeness rule (hard).** The references show or imitate real, famous people. We take **only** clothing, materials, colours, silhouette, the
generic hair type and the skin finish. Every face is **original** (its own proportions; no reference nose, eyes, mouth, jaw or face shape is
matched), nobody is named or identified anywhere (code, docs, commit text), and no character is meant to be recognisable as a real person. No
real brand logos or marks (the sneakers carry a plain red side panel, the pins are a round badge and a star).

**Realism bar (all three).** Head about 1/7.5 of the body (`headScale` 1.0, ~22-23 cm chin to crown); real eyes (an ~11.6 mm iris on a
~24 mm globe, lids with thickness, lashes, caruncle, eye occlusion); hair-like strand brows; five-finger hands with three phalanges, knuckles
and nails, lighter palms; believable lips, nose and ears; skin tone variation baked in the vertex colours; fabrics read through geometry
(folds, ribs, seams, pockets) plus the runtime materials (knit, wool, denim, cotton print, webbing, leather, metal).

### 6.1 The shopkeeper (the shop's AI host, behind the counter; framed close in the chat)
- **Cap**: a blue wool flat cap: a soft, puffy crown pulled a little forward, eight panels with seams and a covered button, a band hugging the
  head, a short stiff brim.
- **Sweater**: a chunky striped knit (navy, mid-blue, grey-blue and cream stripes; a light grey-blue yoke; blue sleeves striped on the upper
  arm), ribbed crew neck, cuffs and hem, tucked into the jeans and bloused over the waistband. The stitch columns are the `knit` material.
- **Shirt collar**: a white collar standing above the crew neck, its two points lying over the rib.
- **Suspenders**: patterned woven straps (off-white, grey centre stripe, dark edges, fine weave), straight down the front with metal sliders
  and clips on the jeans waistband, crossed (X) on the back.
- **Jeans**: high-waisted mid-blue jeans; dark brown leather shoes, dark socks.
- **Body / skin / hair**: slender build; matte deep-brown skin; short black tight curls showing under the cap (temples, over the ears, the
  back) with a few loose curls on the forehead under the brim.
- **Face (original)**: an oval face with soft cheekbones, a straight nose with a broad rounded tip and defined wings, full lips that taper into
  tucked corners, and a **short trimmed beard and moustache** (part of the original design) built as hair density: individual short hairs over
  the skin up close, a soft sparse edge at the cheek line and sideburns, a dark matte short beard at shop distance (never a painted slab).
  Tidy close-cropped coils under the cap (no springy strays).
- Keeps all behaviour: counter pose, greeting wave, head/eye tracking, jaw while talking, blink, pick proxies, chat focus.

### 6.2 Customer A (decor, browsing the crates) — a slim young man
- Stone-washed blue **denim jacket** (boxy, cropped at the waist, stand collar, pointed yoke, chest flap pockets with buttons, lower flap
  pockets, top-stitching), sleeves rolled back over a **pale lining with a small dot print**, two generic pins (a round enamel badge and a
  small star) on his left chest.
- Pale blue / white **check shirt** (collar out over the jacket) over a dark red tee; **high-waisted straight jeans** with a dark belt;
  **white leather low-top sneakers with a plain red side panel** (no logo); short brown feathered hair.
- Face (original): an oval with a shorter midface and lower face (phase 6), fuller cheeks (no gaunt hollow), a defined jaw and firm chin, a
  straight medium nose, a wide mouth, fair slightly ruddy skin; feathered locks with deeper grooves, the hairline fading into the forehead.

### 6.3 Customer B (decor, at the wall shelves / CD cubes) — a woman
- A **mustard-yellow cropped blazer** (notched lapels, one button, flap pockets, sleeves pushed up to the forearm) over a **white tank**;
  **light-blue high-waisted jeans** with a slim tan belt; **brown ankle boots**; small gold hoops.
- **Big voluminous curly hair**, light-brown / honey with darker roots and lighter ends (fewer, rounder curl clusters meeting in soft valleys,
  a soft silhouette, plump springy ringlets at the outline; matte rather than glossy).
- Face (original): a round face with full cheeks, a soft wide jaw and short chin, a short nose with a broad rounded tip, full lips, warm
  medium-brown skin with a light makeup.

All three: matte skin, readable fabrics, original faces, generic accessories only; wet tear lines along the lids, a mouth interior (teeth on a
dental arch, tongue, dark cavity) that shows when the jaw opens; checked under the shop light and a neutral warm light
(`tests/visual/character.html?light=warm`) because the shop's lighting is being re-baked warm.

## 7. Definition of done (visual)

- Side-by-side with the owner's target renders (`images/35, 27, 28, 30`), the shopkeeper shows the same outfit, finish and silhouette at the hero zoom (chat focus) and still reads well at shop distance; the faces are original. The customers read at shop distance (denim jacket + check shirt + red-panel sneakers; mustard blazer + white tank + light jeans + big curly hair).
- Day lighting: mean luminance of the home view >= 0.50, saturated paints keep their hue in shade (no crimson/olive drift), the sun is legible from the home pose.
- The scene reads as "bright, saturated, stylised game hub" at first glance, desktop 1280×720 and mobile 390×844, all three tiers.
- No console errors, all tests green (`npm test`), `npm run check` clean, FR/EN intact, a11y floor intact.
- No old fonts left in UI or signage; no text clipped by the wider typefaces at 390 px.

## 8. Shop layout (owner's plans)

> Status: implemented (phase 3, December 2026). The owner sent photos of a real independent record shop as "les plans du disquaire" and
> asked for the shop to follow them. Reference files: `/tmp/claude-0/-home-user-Portfolio-V2/2fc7eb57-d3c6-5ae0-a888-d464d9bb8615/images/{20.jpg,21.jpg,22.webp,23.webp,24.jpg}`.
> We take the **layout, furniture types and architecture** from them and keep the v2 daylight game-hub rendering (§2-§5). Nothing else is
> copied: no band, artist, logo, poster, album art or brand seen in the photos, and none of the people. Every label, plaque, gold record,
> clock and sleeve in the shop is original (fictional, or SIDE A store branding, or the portfolio's own project names).

### 8.1 What was taken from which photo

| Photo | What it shows | What the shop takes |
| --- | --- | --- |
| 21 | Standing at the entrance, looking down a long central island of white crates on blue racks to a blue gridded window, black speakers either side, LP ledges and frames on the left wall, crates on racks right | **The home composition**: the fixed camera stands at the island's front end and looks down it to the window. Island, wall runs, window, speakers, ledges |
| 20 | Close-up of the crates: records upright in plastic sleeves, fronts to the aisle, hand-lettered tabs (white and yellow cards, marker caps) sticking up; framed gold records, wood ledges with LPs face-out | **Crates, records and tabs**; gold records in black frames on red mats; two wood ledges of LPs on the left wall |
| 22 | Left wall: two or three long wood ledges of face-out LPs over crates on blue racks; framed gold / platinum records, posters, vinyl-record clocks above; a coffered blue ceiling with tubes | **Wall runs** (crates on racks + ledges), the **vinyl clocks**, gold / platinum frames over the ledges |
| 23 | Mottled sponge-painted blue walls, deep-blue recessed ceiling rectangles with long fluorescent tubes, grey patterned floor tiles, tall shop windows with neon "LP" signs | **Walls** (procedural sponge paint), **ceiling** (coffers + tubes), **floor** (grey cement tiles), **window neons** |
| 24 | The whole length: central island, wall racks, a counter with decks and people at the back under a blue coffered ceiling | **Counter at the back** (kept at its v2 place, back right), the length and rhythm of the island |

### 8.2 The plan (all coordinates in `src/scene/layout.js`, the single source of truth)

Room unchanged (x -3.7..3.7, z 4.9 front .. -5.5 back, 3.3 m high); camera unchanged at (0, 1.64, 3.0) facing -z.

- **Central island** (`ISLAND`, axis x = 0, ~2.6 m wide = 7 record columns in crates of 3 | 2 | 2 columns, z 0.25 .. -2.8):
  - *Head, row 1* (front z 0.25, rack top 0.44): three category crates holding the categories with the longest labels; each crate is
    labelled by a hand-lettered index card taped on its front, under the covers.
  - *Head, row 2* (front z -0.39, rack top 0.76: the "gentle step-up", so its covers clear row 1's record stacks from the camera):
    three more category crates; their label is a divider tab standing up behind the front records.
  - The ten project records stand at the front of their category crate (one column each, centred in the crate), all visible and
    clickable from the home view. Every crate is two columns or more, so a one-project category shows one filler column beside it.
  - *Tail* (z -1.05 .. -2.8, rack top 0.76): three rows of filler crates (instanced sleeves) with letter / genre divider tabs.
  - Under every rack: a lower shelf of low crates of stored records.
- **Wall runs** (`WALL_RUNS`, `WALL_UNIT`): white crates on blue racks along the walls, two record columns deep, records facing the
  entrance, a hand-written shop card on every other crate (NOUVEAUTÉS / NEW IN, COUPS DE CŒUR / STAFF PICKS, ...). Left z 2.2 .. -2.75
  with two LP ledges (1.4, 1.8 m); right z 0.45 .. -2.05 with three ledges (1.4, 1.8, 2.2 m). Above them: gold / platinum records,
  vinyl clocks, two interactive framed prints (left), posters.
- **Right wall, front to back**: SOPP AGENTS rack and arcade cabinet (unchanged, z 0.4 .. 4.5), the wall run, a short CD rack
  (`CD_RACK`, z -2.12 .. -3.0, where customer B browses), then the counter.
- **Back**: counter + boss unchanged (`COUNTER` (2.5, -3.62), `SHOPKEEPER_POS` (2.6, 0, -4.35), hero backdrop unchanged); the blue
  gridded window (`BACK_WINDOW`, x -1.2 .. 1.0, y 0.85 .. 2.45) at the end of the island with the SIDE A neon above it (`NEON_SIGN`)
  and a black speaker either side (left on a wall bracket, right on the staff-picks unit); listening corner and À PROPOS corner back left.
  The window is a self-lit mid blue that stays well left of the boss on screen, so it never back-lights his face.
- **Front**: storefront, doors, window display and the intro unchanged; "LP" and "33⅓ RPM" tube signs hang in the left window.
- **Customers**: A browses the left wall run (x -2.6, z -1.25), B reaches up to the CD rack (x 3.0, z -2.54), both clear of the line
  from the camera to the boss.

### 8.3 Look (what the photos give, in our palette)

- **Walls**: sponge-painted sky blue (`textures.js` `spongeCanvas` / `spongeSet`: soft blotches of deeper and paler blue), one mural per
  wall with the shade of the racks and ledges baked in. No wainscot, no colour blocks.
- **Ceiling**: deep-blue coffers between sky-blue downstand beams (`CEILING`), two long fluorescent tubes in white housings per coffer
  (emissive, they feed the bloom). The visible spot heads and track rails of v2 are gone; the spot lights keep their positions inside the
  coffers and read as the tubes' light.
- **Floor**: light grey cement tiles (~0.31 m) with a blue-grey ring-and-star motif, sealed (soft sheen).
- **Crates and racks**: white painted crates with sloped sides on blue powder-coated slotted steel (`rackBlue`, `crateWhite`).
- **Ledges**: warm honey oak with a lip, LPs face-out.
- **Hand lettering**: no marker font file. Tabs and cards use the bold UI face in caps, drawn glyph by glyph with jitter (size, width,
  rotation, baseline drift), a round felt-tip stroke, a second pass where the marker overlapped and dry-ink specks (`artwork.js`
  `drawMarker`). Category cards are index cards tinted with the category accent (coral, violet, cyan, mint, sun, sky); filler tabs are
  white or yellow with blue (sometimes red) marker.
- **Game-hub accents kept**: the SIDE A neon, the counter's coral bezel and logo, the SOPP AGENTS rack, the arcade cabinet, the neon vinyl,
  stickers, the coloured tape on the category crates, the palette in every sleeve, card and poster.


## 9. The baked shop (phase 5: "SIDE A RECORDS", realistic and warm)

> Status: implemented (December 2026). The owner sent target renders of this shop (`images/25.jpg`, `27.jpg`, `28.jpg`, `30.jpg`,
> `35.jpg`) and real-shop photos for materials (`20-24`, `29`, `31`, `34`, `36`). The environment moved from the stylised daylight
> game hub to a realistic, warm record shop, built and light-baked in Blender (`scripts/blender/`, `docs/ARCHITECTURE.md`). Nothing is
> copied from the images beyond architecture, furniture types, materials and light: no album cover, artist, logo, brand or person.
> Every cover, poster and gold record is original (`artwork.js`); the people are the characters pipeline's original cast.

- **Room**: warm grey-beige plaster walls with a soft patina, a white 0.6 m suspended ceiling under dark-stained timber beams (two long
  beams, four cross beams, a cornice), dark timber baseboards. Floor: ~0.4 m encaustic cement tiles (cream-grey, a dark ring-and-dot
  "target" per tile and quarter rings forming circles across the joints), sealed: a soft sheen that reflects the room probe.
- **Light**: black track rails with warm (2900 K) spots painting pools on the walls and the island, bare fluorescent tubes in the bays,
  the SIDE A RECORDS neon and a coral / cyan target neon on the back wall, daylight from the storefront and the street behind the big
  gridded back window. All of it is baked (GI, soft shadows, AO); a few real-time spots light the records and the cast to match.
- **Furniture** (`layout.js`): the central island of category crates in two tiers facing the entrance (stained wood crates on dark
  timber stands, cardboard storage boxes of records below), wall runs of crates on both sides with LP ledges above, the wooden counter
  back right with a vintage cash register and the decks, the staff-picks wall with a pegboard bay behind the boss, a CD / cassette cube
  shelf on the right wall, a worn leather sofa on a medallion rug back left, plants.
- **Outside** (`scripts/blender/exterior.py`, baked with sun + sky into the exterior atlas): a bottle-green painted-timber shopfront
  (pilasters on stone bases, panelled stall risers, frames with mullions and small-paned transom lights, a moulded fascia and cornice on
  console brackets), "SIDE A RECORDS" in gilded lettering on the fascia (painted at runtime in the site's display face), green-and-cream
  canvas awnings over both windows, the building in red brick (upper floors with recessed windows, stone sills, iron guard rails), the
  neighbours' doors, concrete-slab pavement, granite kerb, asphalt, facades across the street (brick, cream and ochre render, grey stone,
  shutters and balcony rails, ground-floor shops without any lettering), a plane tree in a cast-iron grate, a lamp post, Blender's physical
  sky with drawn clouds. Dynamic: the green doors with brass push bars and kick plates, a cream OPEN / CLOSED card, a chalkboard A-frame,
  two zinc planters, passers-by in everyday colours, a generic hatchback parked across the street and another driving past (no make, no
  badge). The intro frames the whole storefront and its fascia; the street reads brighter from inside the shop (eye adaptation).
- **Props in the realistic style**: walnut speaker cabinets with black baffles and worn aluminium trim rings, a vintage arcade cabinet
  (black-painted timber, faded 70s stripes on walnut sides, a backlit cream marquee), the SOPP AGENTS header as a hand-painted walnut sign
  (cream and gold lettering), a stained-wood window display, neutral blacks for metal and plastic.
- **Records in the bake's light**: the filler sleeves and the project records standing in the crates take their diffuse light from a baked
  light volume (`scripts/blender/volume.py`): deeper in a crate they darken, the crate walls shade them, the spots' pools land on them, and
  a sleeve pressed in a stack only shows a lit top edge.
- **Kept from v2**: the in-world typography, the hand-lettered tabs and cards, the original artwork, the SIDE A and target neons, the
  window neons (LP, 33⅓ RPM, OPEN: real tube signs hang in record-shop windows).
- Textures: CC0 (Poly Haven), listed with authors in `assets/shop/CREDITS.md`; the tile motif, rug, street view, CD spines, record stacks,
  pegboard, cardboard, awning, foliage, the facades across the street and the clouds are drawn by the build.
