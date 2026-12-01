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

## 6. Characters — revised cast (owner's 2nd reference set)

The owner replaced the first character reference (blue hoodie) with a new **model for the shopkeeper** (full-body figure + two close-ups,
`images/10-12`), and asked for two decorative customers in **1980s clothes** (`images/13` man, `images/14` woman). Reference files:
`/tmp/claude-0/-home-user-Portfolio-V2/2fc7eb57-d3c6-5ae0-a888-d464d9bb8615/images/{10.webp,11.webp,12.webp,13.jpg,14.jpg}`.

**Likeness rule (hard).** The photos show real people. We use them **only for clothing design, materials, colours, silhouette/proportions, pose,
skin finish and hair type/volume**. Faces are **original** (own proportions; do not try to match any reference nose/eyes/mouth/jaw), nobody is
named or identified, and no character is meant to be recognisable as a real person. The owner asked for "100 %": we deliver 100 % of the
outfit, finish and silhouette, not the face.

### 6.1 The boss / shopkeeper ("le patron de la boutique") — from `images/10-12`
- **Jacket**: glossy **red leather** bomber-length jacket. **High stand-up collar with horizontal quilted channels** (stitched ridges),
  collar flares slightly open at the neck. **Two black leather V-bands** on the front: each starts at a shoulder and runs diagonally down to meet
  near the navel (wide at the shoulders, apex low centre). **Black band along the outer sleeve** and across the shoulder top. Chest placket with
  snaps, a snap flap pocket on the chest (wearer's right), a slanted zip pocket on the lower front (wearer's left). Red ribbed waistband with a
  **black belt strap and buckle** at the waist (buckle on wearer's left hip). **Sleeves pushed up** and bunched on the forearm, red cuff edge,
  a **black strap with a buckle** around the upper forearm on each sleeve. Many soft glossy wrinkles/folds.
- **Trousers**: slim, straight, long **red** trousers (satin-matte), slightly short so **white socks** show, **black loafers**.
- **Skin**: deep brown, **matte** (high roughness, very low specular, restrained SSS), smooth, slender hands with long fingers.
- **Hair**: short, dense, **black tight curls**, volume on top, a few loose curls falling on the forehead; glossy sheen, no helmet look.
- **Build**: slender, narrow shoulders, long limbs, relaxed upright stance, arms hanging slightly away from the body.
- Keeps all shopkeeper behaviour (counter, greeting wave, head/eye tracking, jaw while talking, blink, pick proxies, chat focus).

### 6.2 Customer A (man, decor) — from `images/13`
Short feathered hair with a lifted quiff/crown (light brown-blond). **Orange quilted down vest** (channel stitching, stand collar, snaps) over a
**stone-washed denim jacket** (faded patches, sleeves rolled back showing a **cream cuff lining with a small dot print**), **pale blue/white check
shirt** with the collar out, **high-waisted straight stone-washed jeans**, brown belt, white sneakers. Relaxed, hands low.

### 6.3 Customer B (woman, decor) — from `images/14`
**Big voluminous 1980s hair** (long feathered waves, lots of height at the crown, golden-blond with lighter highlights, past the shoulders).
**Black leather biker jacket** (wide notched lapels, diagonal zip, epaulettes, studs, snap collar) over a **black scoop/V top**, wide black belt with a
silver buckle, **high-waisted tapered leopard-print trousers**, gold hoop earrings, small red ribbon pin on the lapel. One hand near the hip pocket.

All three: unique silhouettes, 80s costume language, original faces, same sculpt/shading quality bar (matte skin, glossy leather, believable denim/nylon).

## 7. Definition of done (visual)

- Side-by-side with the owner's model (`images/10`), the boss shows the same outfit, finish and silhouette at the hero zoom (chat focus) and still reads well at shop distance; the face is original. Customers read as 1980s at shop distance (denim + orange down vest; black biker jacket + leopard trousers + big hair).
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

