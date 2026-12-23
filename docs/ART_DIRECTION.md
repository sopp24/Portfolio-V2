# Art direction

> **Current state (phase 21, December 2026).** SIDE A Records is a **hand-painted animated-film set built in real 3D**: a paper theatre
> of painted decor, ink lines, pencil and paper grain over a light-baked shop, on a **summer afternoon** under cumulus (sunbeams through
> the shopfront, drifting cloud shadows, a breeze at the door). The visitor **walks** on desktop and has a **fixed view** on touch
> devices. The cast are **drawn paper cutouts** whose outfits are a homage to famous 1980s looks, with original faces and nobody named
> (§6). Style only: nothing from any film or studio, no real brand, artist or cover.
>
> This file is a log, newest direction last: §10 (phase 8, soft painted) and §11–§18 (phases 9–18) describe what is on screen now.
> §1–§5 and §7 are the **phase-1 brief** ("Midnight Video, but by day": a game hub in hard daylight, fixed camera) that those phases
> replaced. Of it, only the palette tokens (§2, still the UI's CSS variables) and the type system (§3) are current; read the rest as
> history.

## Phase-1 brief (superseded): "Midnight Video, but by day"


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

## 6. Characters — phase-8 cast (anime style, same outfits), painted as film cels in phase 9

> **Current state (since phase 9b): a drawn cast.** What the visitor sees are 2D hand-drawn **paper cutouts** in the 3D shop (warm
> feature-animation drawing, flat cel colour with one soft shadow tone, dark-brown ink, a cream paper border), baked from the rigged
> characters described below (`docs/CHARACTERS.md` "Drawn cast and living shop"). The rigged 3D cast is their source and only shows with
> `?chars=3d`. This section is kept as the history and the target the sources were built to; the likeness rule applies to both.

The cast keeps its people and outfits (phase 5, from the owner's outfit references `images/{26.jpg, 32.jpg, 33.webp}` and shop renders
`images/{35, 27, 30}.jpg`) and is redrawn as **anime characters** that belong in the soft, painted shop of §10: clean shapes, drawn faces,
soft cel shading, a thin coloured outline. Target (phase 8, for the 3D sources): a polished anime film / game look, appealing and professional, never cute-for-its-own-sake.

**Likeness rule (hard; phase 11: "clear homage").** The references show or imitate real, famous people. Since phase 11 the owner wants
the cast to read as a clear **homage** to three 1980s looks (a music-video outfit, a film hero's outfit, a pop singer's photo), so we push
everything that is NOT a face: outfits, hair, accessories, silhouettes, signature poses, colour palettes. Every face stays an **original**
drawn design "in the spirit" of the look (skin tone, hair, expression, age) but never the real person's features (no reference face is
matched); nobody is named anywhere (site, code, comments, docs, commit text, reports); no studio's character is copied; no real brand
logos or marks (the sneakers carry a plain red stripe, the pins are a generic tiny guitar and a round badge, the cassette player and the
star brooch are generic shapes).

**Phase 9: cels of a hand-painted animated feature, golden late afternoon (`docs/CHARACTERS.md` "Film cel pass").** The shop is now a
playable hand-painted film (soft painted feature look, golden low sun through the storefront); the characters are its cels:
- Light: ONE key per character (all scene lights gathered into one direction and colour; light from opposite sides becomes flat ambient),
  **two tones** (lit / shade) with a soft but defined, slightly painted terminator, plus a core shadow on large cloth forms only: never more
  than three tones. Shade = the local colour shifted cool / violet and a little more saturated (warm rose on skin), never grey or black; a
  warm **golden rim** on the key side of the silhouette. Skin very soft and warm, two tones, a soft blush. Hair shades as one mass.
- Line: the outline is inked **#3a2628** tinted towards the local colour; boldest on the hair (the silhouette), thin on the face; constant in
  pixels near, thinner with distance. Every character mesh carries `userData.noInk`: the environment's ink pass skips them (no double line).
- Faces: feature animation rather than gacha: moderately sized eyes, a simple iris with one clear catch-light (and a small second one),
  a clean upper lid line (a small flick for customer B, none for the men), a hint of lower lid, expressive brows, a small nose tick, a soft
  blush. The features are projected partly towards the camera, so they hold their shape at strong side angles.
- Staging (3D, `?chars=3d`): the customers face the walls; now and then they turn to the room (A glances over his shoulder, B looks at a
  CD she took from the shelf, then up at the room), so the visitor sees them in three-quarter view.

**Phase 9b / 9c: drawn paper cutouts in the 3D shop, and a living shop (the default; `docs/CHARACTERS.md` "Drawn cast and living shop").**
The cast is redrawn in a warm feature-animation drawing style and stands in the room as 2D paper cutouts (Paper Mario staging): the same
people and outfits, original faces (only the drawing style is borrowed: no character from any film is copied, nobody is identified).
- Drawing: round, soft faces; eyes = a dark iris with one or two catch-lights and a simple upper lash line; a tiny nose line; a small,
  expressive mouth; a soft pink blush. Clean dark-brown ink (#33211f) of varying weight (heavier on the shadow side and the silhouette).
  Flat cel colour with ONE soft shadow tone; hair drawn as clumps with a few strand lines; stripes and prints kept crisp.
- Paper: a thin cream border (~1.2 cm) with a darker hairline for the paper's thickness, a soft contact shadow, cylindrical billboarding,
  a slight curl and sway; turning (or the visitor walking round) plays the paper flip to the other drawing (front / three-quarter / back,
  mirrored for the other side). The scene light is only a gentle tint, warmer on the sun side. The chat close-up shows a large, crisp drawn
  bust (front view).
- Life: the customers wander from rack to rack (dig through a crate, pull a record out and look at it, turn it round to read the back, put
  it back, step back to look up at the ledges and posters, glance round the room, nod to the shopkeeper or to the music), never in sync and
  never through the furniture or the visitor; the shopkeeper sorts records, wipes one, puts one on the turntable, and looks up when the
  visitor comes near.

**Anime treatment (all characters, `docs/CHARACTERS.md` "Anime pass").**
- Proportions: elegant and stylised: a slightly larger cranium, a smooth face front with no sockets, soft cheeks, a clean jaw tapering to a
  soft chin, a small nose, simple ears, a slender neck; real adult body proportions are kept (no chibi).
- Drawn face (shader, crisp at any zoom): large eyes between two lid curves, a tall iris dark at the top and clear at the bottom, a pupil,
  two highlights that follow the iris, a strong upper lash line with a flick, a lighter lower lash line, a double-lid crease; expressive
  tapered brows; a small nose tick; a mouth line that opens into talking shapes (visemes, tongue, upper teeth) and curves into a smile; a
  light blush. Blink and eye tracking as before.
- Hair: bold shaped clumps on a thin mass or clean curl clusters, a soft painted sheen on the crown (lit side only).
- Shading: see phase 9 above (one key, two tones + core shadow, violet shade, golden rim), a flat ambient from the shop's probe, stepped
  highlights on leather and metal only.
- Line: an inverted-hull outline (#3a2628 tinted to the local colour, never black), constant in pixels, clamped in metres, hidden in
  creases; one extra draw per character (off for the customers on the low tier).
- Clothes: the phase-5 sculpts with flatter colours (baked AO scaled down) and simpler folds; prints (gingham, dots), stripes and patterns kept.

### 6.1 The shopkeeper (the shop's AI host, behind the counter; framed close in the chat)
- Outfit (phase 11, homage to a 1983 music-video look): blue wool flat cap (eight panels, covered button, short brim) worn slightly
  tilted; chunky knit sweater in broad horizontal bands of navy, slate blue, grey and cream with thin gold pinstripes, the sleeves in big
  colour blocks (a light grey-blue upper sleeve, a strong blue forearm), ribbed crew neck, cuffs and hem; a white shirt collar peeking out;
  light cream / grey woven suspenders (sliders, clips, X back); dark jeans; dark brown shoes.
- Drawn design (original face): a slim young man, warm brown skin, clean-shaven; calm, soft eyes with warm brown irises; straight, full
  brows; short loose black curls under the cap (phase 12, shortened: a tight-to-medium curl mass at the temples and sideburns, round the
  ears, ending at the bottom of the ears and the nape; a few curls under the brim), each curl with a light crescent on top so the black
  mass reads as curls across the shop. A gentle, shy smile at rest; a light, graceful weight shift through the idle loop.
- Keeps all behaviour: counter pose, greeting wave, head / eye tracking, talking (drawn mouth shapes), blink, pick proxies, chat focus.

### 6.2 Customer A (decor, browsing the crates) — a slim young man
- Outfit (phase 11, homage to a 1985 film hero's outfit): an oversized two-tone stonewashed denim jacket (a lighter body, darker yoke and
  upper-sleeve panels; stand collar, flap pockets, copper snaps), cuffs rolled over a beige lining with brown polka dots; two small generic
  pins (a tiny guitar, a round badge); a portable cassette player in the lower pocket (phase 12: larger, light metal, a white edge
  highlight and a cream cassette label in its window) with a dark headphone wire up to the collar; a white /
  blue check shirt over a dark red tee; light-wash, high-waisted tapered jeans, dark belt; worn white sneakers with a plain red stripe.
- Drawn design (original face): fair skin with a light blush; open, curious eyes; swept-back, voluminous brown hair (no fringe, a full
  front lifting up and back off the forehead). Boyish and friendly; his signature gesture runs a hand through his hair with a cheeky grin.

### 6.3 Customer B (decor, at the wall shelves / CD cubes) — a woman
- Outfit (phase 11, homage to a mid-1980s pop look): the owner's mustard cropped blazer worn open over a white ribbed tank knotted at the
  waist, a silver star brooch (phase 12: larger, darker points round a white heart, so it shows on the white top); light-wash high-waisted jeans, slim tan belt; brown ankle boots; gold hoops.
- Drawn design (original face): warm medium-brown skin with a light blush; warm eyes, a clean upper lash line; huge voluminous
  auburn / copper ringlets. A radiant, laughing smile; her signatures are a hand on her hip and a friendly raised-hand wave.

### Drawing the cast (phase 11: more painted, less rendered)
- Flat cel colour: fewer, broader colours per part; the light itself painted in two tones (lit, and ONE cool shadow tone with a short soft
  step), so the toon's gradients, rims and form shading mostly go. Clean ink with weight variation, hair as drawn masses with a few strand
  lines, simple faces (dark iris, one or two highlights, a small nose line, an expressive mouth, a blush); mouths drawn larger for talking.

### Readable at shop distance (phase 12)
- Proportions: the three shop characters have a slightly larger head (x 1.12, the Ghibli balance), grown about the chin (`headPivot`) so
  the chin stays above the collar and the figure gains a little height, with a slimmer neck so the silhouette stays elegant.
- The smaller the drawing, the bolder the face: the shop frames (240 / 200 px per metre) draw heavier lash lines and brows, slightly larger
  eyes and irises, a wider, heavier mouth (x ~1.4-1.5 at those sizes, `opts.bold` in illustrate.js); the chat bust (820 px/m) is unchanged.
- The shadow tone is visible again: still two tones, the shadow ~25 % darker on screen and cool-shifted (linear [0.53, 0.53, 0.69] of the
  lit tone; it was [0.72, 0.7, 0.84], too close to the lit tone once in sRGB, which read as unshaded).
- Small signature accessories are a little larger and carry a white highlight (customer A's cassette player, customer B's brooch).

### 6.4 Street walkers
Three passers-by in the same treatment at very low cost (~6-7k triangles, ~100 KB each): bold, simple drawn faces that read from the
street, chunky anime haircuts (a side parting, a dark bob with a straight-cut fringe, short grey hair), everyday 1980s / 90s clothes in
plain colours, no logo.
They walk past in profile and turn through three-quarter drawings (front when coming, back when going), not straight front / back ones.

### 6.5 Talking to the customers (phase 10)
- The customers can be talked to (E / click / tap). They stop, turn to the visitor (a front "talk" drawing: A relaxed, a hand at his
  pocket, then a hand run through his hair with a grin; B lively, laughing with a hand on her hip, then waving) and talk with the mouth shapes.
- Their words appear in a **paper speech bubble**: the same cream paper as the cutouts' border, a wobbly dark-brown ink outline
  (#33211f) and a short tail towards the head, the shop's UI type (600 weight) in dark ink, a small ink arrow when there is more. It
  unfolds like paper (short, soft overshoot; instant with reduced motion), always faces the camera, stays crisp (no painterly smoothing)
  and readable at any distance.
- Tone: friendly, short, a little personality (A a laid-back digger, B enthusiastic). They only talk about the shop, point at real
  records / apps by their real titles and crates, or suggest the shopkeeper, the SOPP Agents rack, the About shelf, the 2D collection or
  the text version. Never invented facts about Adam or his work, never real people, artists or brands.
- The shopkeeper's face stays readable while he works (head only slightly lowered, looking up between sleeves); his talking mouth is
  drawn bigger, with teeth and a warm lip rim so it reads under the beard.

### 6.6 Shop life (phase 13)
- **The walk-in**: now and then a passer-by comes in from the street, a young man in 1980s everyday clothes (a navy knit jumper with a
  brick-red yoke and a thin cream stripe, light stone-wash jeans, white trainers, dark hair with volume on top). Original generic face,
  plain colours, no logo or lettering, nobody real. Drawn like the regulars (three-quarter drawings, the larger head), a little lighter
  (150 px/m). He pushes the door, browses a rack, sometimes buys a record (the shopkeeper takes it, slips it into a plain kraft paper bag,
  rings it up, waves) and walks off down the street.
- **Small, varied, never in sync**: a regular looks up when the visitor comes close; nods or taps a foot to the record now and then; B
  sometimes walks over to show A a record she found, A turns to her and nods; the shopkeeper changes the record on the deck.
- **Movement like a hand-animated film**: between two drawings the card cross-fades (colours mix where both drawings are paper, a fine
  dither elsewhere), so a walk step or a breath is an in-between rather than a cut, and a change of pose is a quick dissolve; the paper
  flip stays the transition between views.

### 6.7 Records in hand and the painted-film UI (phase 14)
- **The record is the object, not a web sheet.** Clicking a sleeve pulls it up out of its slot (tilted back a little, the filler sleeves
  beside it part and lean), then it flies to the camera on a soft arc with a slight paper wobble and settles, large enough to read. It
  turns over for real (drag / swipe, F, the dock button): a rigid sleeve with a painted spine, a slit open edge, front and back faces.
  "Open" slides the black disc partly out (its label in the project's colours, the painted groove glint), and the liner notes unfold
  beside it (below it on a phone) one block after another. Putting it back plays the same motion in reverse, into exactly its slot.
- **Sleeves look painted, covers stay crisp.** Gouache cardboard with rubbed edges, corners and a faint ring (`sleeveWear`), a painted
  spine strip; the front and back art keep their full resolution (the crisp mask). A soft cool shadow darkens the slot while it is empty.
- **The cast sits in the decor** (re-baked sprites): flat cel colour with ONE cool blue-violet shadow tone (the decor's shadow colour),
  a warm cream rim where the light comes from, thin warm-brown line art of varying weight (heavier on the silhouette, light inside,
  never black), and only a hairline of paper at the edge (no white sticker outline). Contact shadows are the same cool blue-violet.
- **UI as part of the film**: the record dock, liner notes, tips, HUD chips, hover labels, toasts, menu button and speech bubbles use
  warm paper (`#fbf0da`), warm-brown ink (`#3a2620`, never black), a brown hairline, slightly uneven radii and a soft warm drop shadow;
  a yellow gouache stroke under the liner headings. Text contrast stays AA; `prefers-contrast` and forced colours fall back to plain
  high-contrast panels.

### 6.8 Phase 15: a verso you can read, sleeves that invite the hand, a passer-by who talks
- **The verso reads at the default in-hand size** (laptop 1280x720 and phone 390x844) without zooming: the title in big display
  letters, one punchy summary (the data's `short`) in large type beside a bar of the project's colour, then labelled rows (my role: its
  first sentence; skills: the first three; year or "to confirm"; the crate), and a dark footer inviting to the full notes ("Read the
  notes"). Laid out at the largest scale that fits (a one-line title leaves room: everything grows). Covers unchanged.
- **A sleeve you can take** rises a little out of the stack and leans towards you on its bottom edge, and its cover warms as if it caught
  the light (no outline, no icon); the cursor becomes an open hand. **Put back**, it settles: a small dip and a wobble (not under reduced
  motion).
- **The walk-in talks** (see `docs/CHARACTERS.md`): a few words, a real crate worth a look, a polite goodbye.

### 6.9 Phase 16: phones first, and a cast that breathes
- **The verso on a phone** (the smaller side of the screen under 600 px) is drawn in its *large* layout while in hand: rows ~58 px of
  1024 (labels 34), two skills instead of three, the title capped at 84 px; on the light tier at 1x the rows read at about 15-18 css px.
  The rest of the time (and on larger screens) the verso keeps its phase 15 layout. No change to the render scale.
- **A touch "hover"**: a first tap on a sleeve (or a press held still ~0.3 s) lifts it with the same warm glow as the desktop hover and names
  it ("Tap again to pull it out"); a second tap pulls it out. Looking round (a drag) puts it down and never pulls; so does a tap elsewhere
  or six seconds without touching.
- **The notes on a phone** cover the dock, so their foot carries the dock's two ways out, always in view: "Back to the record" (sun yellow,
  the notes fold away, the dock comes back) and "Put back in the bin". The performance notice waits while the notes are open (as for the
  chat). Short landscape screens keep the side-by-side layout.
- **The cast breathes**: a slow rise of the card (~0.35 %, ~4 s, each its own phase) while standing, on top of the drawn breathing poses;
  the walk-in now looks over at a visitor who comes close while it browses (a part turn of the card, never over its back). Under reduced
  motion: no card breathing, no nodding or foot tapping to the music, no bounce (blinks and the drawn poses stay).
- **Phase 17**: the walk-in's glance has its own three-quarter-front drawing with a whole-figure close-up (no upscaled sheet a metre
  away), and a customer walking past no longer steals the crosshair from the shopkeeper (see `docs/CHARACTERS.md`).
- **Phase 18, a living shop**: the shopkeeper has two short drawn gestures between his chores (sliding a record into its sleeve, setting
  the needle down), each ending on the idle drawings so talking starts at once; he looks over (sometimes with a small nod) when the
  visitor pulls a record out within his view, briefly when it goes back; a regular steps aside a little for a visitor who comes right up
  to it. The cards' outer edges (hair, hems) trail a little when a figure turns or walks, the face never bends. Under reduced motion only
  the looks remain (no card turn, no nod, no step aside, no trailing). See `docs/CHARACTERS.md`.

## 7. Definition of done (visual) — phase-1 brief, superseded

> The current checks are the before / after shots of each phase section (§10–§18) and `docs/DELIVERY.md` §28.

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

## 10. Phase 8: "soft painted" (hand-painted anime-background look, kept professional)

> Status: implemented (December 2026). The owner asked for a more manga visual direction that stays professional, and chose **soft
> painted, like hand-painted anime film backgrounds**: gouache / watercolour feel, warm soft light, painted textures, very discreet
> outlines, nostalgic and welcoming. The look is ORIGINAL: no studio's characters, frames, backgrounds or assets are copied or traced; the
> layout and the elements stay those of the owner's target renders (`images/25, 27, 28, 30, 35`) and shop photos (`29, 31, 34, 36`).
> The characters' anime pass is a separate workstream (`docs/CHARACTERS.md`).

What makes the look, from the most to the least important:

1. **Painted textures** (`scripts/blender/paint.py`, applied to every albedo the Blender build saves: `PRESETS`). Each texture goes
   through a soft generalised Kuwahara filter (CG / photo detail settles into flat paint patches, edges stay), a hand wobble on drawn
   shapes (tile rings, rug, facades), brush dabs (a jittered cellular field with wobbly edges, each dab its own value and warm / cool
   hue, stretched along the grain), broad warm / cool washes, a soft value posterisation and a little pigment pooling at the patch edges.
   Normal maps keep only their broad relief (`NORMALS`). Palette moved warmer and lighter: cream plaster, cream tiles with warm charcoal
   rings, honey crates, milk-chocolate timber (no near-black wood). The sky is repainted: deeper blue, cumulus with clean edges, sunlit
   tops and lavender undersides.
2. **Painted light**. The bake is softer (wider spot pools with soft edges, more fill from the fluorescent bays), and at runtime the baked
   irradiance goes through a painter's ramp (`shop.js PAINT_LIGHT`): its value is pulled toward a few soft bands, the shade opens up and
   turns slightly cool, the light turns warm, the deepest shade gets a cool wash (no dead blacks). The records in the crates (light
   volume) use the same ramp, and the probe captured from the shop carries it to the characters and props.
3. **The paint stage** of the grade pass (`postfx.js`, medium / high): a soft Kuwahara smoothing of the frame (16 bilinear taps), very
   discreet ink lines from the depth buffer (silhouettes and creases, one buffer pixel, tinted from the local colour toward a warm
   plum-brown, never black, fading out beyond ~9-11 m), a static paper tooth, and a warm, low-contrast painted grade (lifted warm black
   level, cool-violet shade, warm highlights, softer S-curve) with a wider, softer bloom. Low tier: painted textures, painted light, grade
   and paper, no smoothing and no lines.
4. **Crisp text and artwork**: project sleeves, app cases, signs, hand-lettered cards and tabs, posters, the neon boards and the fascia
   write alpha = 0.5 into the scene target (`postfx.js markCrisp`, applied by `world.js`); the smoothing and the sharpening skip / target
   them, so every title stays as sharp as before. The held record is never smoothed (the depth-of-field pass rewrites the alpha, so the
   smoothing is off while it runs).
5. **UI coherence** (`styles/app.css`, "painted coherence pass"): a faint paper tooth on the cards, warm soft shadows, warm plum scrims on
   the loading screen and the intro. Text colours, sizes and focus rings are unchanged.

What was added from the references (they show walls covered edge to edge): hand-taped flyers and gig posters, slightly askew, around the
target neon, beside the window, under the LP ledges behind the records, on the right wall beside the counter (behind the boss) and on the
storefront piers; four more fictional shop-event posters in the atlas (record fair, open decks, listening club, tape swap: 12 designs).
Everything else of the renders' list (timber beams and track spots, plaster, LP ledges, crates with divider tabs and price stickers, the
two-tier island, wall crates with boxes, counter with register and decks, cube shelf, sofa corner, plants, gridded window, SIDE A neon,
ring tiles) was already in the shop.

Rules kept: no real album cover, artist, brand, logo or person; all artwork original (`artwork.js`); project covers crisp; nothing
invented about the owner; `src/data/*` unchanged.

## 11. Phase 9: playable animated film, golden afternoon (environment)

> Status: implemented (December 2026). The owner asked to "redo the record shop in 2D, but one I can move through in 3D, like an animated
> game", and chose **"playable animated film"**: the shop stays real 3D and walkable, but every angle should read like a frame of a
> high-end 2D animated feature, in a **warm summer late afternoon**. A second note during the phase ("more painted-anime, 2D but in 3D,
> like a paper-cutout adventure game; work the visuals more") moved it further: **painted gouache backgrounds with no ink lines** (the lines
> belong to the characters, who become drawn paper cutouts: §6 and `docs/CHARACTERS.md`), a **bright blue sky with big white cumulus**, and
> **lush greenery and small life as 2D painted paper cutouts placed in 3D**. Only the general painting style is taken from the references
> (gouache backgrounds, soft warm light and cool shade, painted clouds and foliage): no character, creature, building, prop, frame or logo
> of any studio, film or game; every element is the shop's own and drawn in code.

What makes it, from the most to the least important:

1. **Warm late-afternoon light, baked** (`scripts/blender/build_shop.py`, `exterior.py`). A low sun (~16° above the horizon,
   `SUN_DIR` `[.288, -.276, -.917]` = `lighting.js DAY_SUN.direction`), warm gold (linear `(1, .7, .42)`, ~#ffdbad: golden but not an
   orange haze) and strong (28 W/m²: a low sun gives little to a floor), comes straight in through the storefront and lights the inside
   AND the outside (no light linking any more): long window-and-mullion patches stretch down both aisles, the island's base and the right
   wall run catch the sun, the awnings cut the top of the beams, and the flower boxes on the sills and the hanging plants break the patches
   into **dappled light** (bake-only leaf casters at the cutouts' places). The sky's light is tinted violet-blue (`SKY_TINT (.62, .66, 1)`),
   so everything the sun misses sits in cool blue-violet shade. Track spots (140 → 55 W) and tubes (emission 6 → 2.2) are kept but dimmer:
   the sun leads. Exposure trimmed so nothing clips (lightmap gain .9, ceiling .72): contrast and colour, not a bright flat room.
   Outside: the storefront is front-lit, the awnings and the tree throw long shadows, the facades across the street (unlit, pre-shaded)
   are tinted cool and left out of the bake (they shaded the storefront).
2. **Painted surfaces, no drawn lines on the decor.** Textures (`scripts/blender/paint.py`): flatter fields (stronger flatten, broader
   Kuwahara, wood grain dragged into long strokes: `smear`), soft visible brush strokes (`stroke2`), painted bevels (a warm highlight on the
   upper-left of every drawn edge, a cool crevice on the other side: tile rings and joints, planks, bricks, pavement), slightly more
   saturation, warm lights / cool darks (`warmcool`). Post (`src/scene/postfx.js INK_GLSL`, medium / high): painted backgrounds have no
   outlines, so the decor gets at most a faint, soft **darker painted edge** at big silhouettes (`paint.edgeSoft` .85: the local colour,
   darker and cooler, on the near side of a depth break; no crease lines: `edgeCrease` 0; half strength), with a pressure that wobbles with
   the world position (never crawls). The ink machinery stays for a plum-brown line (#3a2628) where a tier or a later pass wants one. The
   phase-8 Kuwahara smoothing is lighter. Contract with the characters: meshes under `userData.noInk` write the mask .25 (`markNoInk`) and
   get neither smoothing nor edge; `markCrisp` (covers, signs, cards, posters) keeps text sharp.
3. **Cel light** (`src/scene/shop.js PAINT_LIGHT`). The baked irradiance is pulled into three soft bands (shadow / half / lit) with soft
   edges and a little of each band's own gradient kept; shadows tinted blue-violet, half tones neutral, the sun band warm. The same ramp
   lights the records in the crates (light volume) and, through the probe, the dynamic props. PBR realism removed: no real-time specular
   on painted surfaces, reflections cut to a hint (sealed floor, glass, vinyl), clearcoat on props mostly off (`world.js celMaterial`).
4. **Paper cutouts** (`src/scene/paper.js`, `greenery.js`; atlas `assets/sprites/decor/`, painted by `scripts/blender/decor_sprites.py`).
   Flat gouache cards with a cream paper edge (5 px, a slightly darker rim), each with a faint cast shadow (a soft, blurred copy of its
   silhouette on the wall behind it, or a soft ellipse on the ground), gently swaying: inside, hanging plants under the ceiling by the
   windows and over the aisles, ivy trailing along the top of the side walls, a leafy plant, a blade plant and a geranium in the free
   corners, plants on the CD shelf, the staff-picks unit and the counter; outside, ivy climbing the brick either side of the shopfront,
   flower boxes on the shop windows' sills and on every upper-floor sill, lavender, hydrangeas, geraniums and daisies along the facade,
   a bench and flowers under the plane tree (whose crown is repainted as paper billboards; its 3D leaves step aside), street trees along
   the pavements, a small bird on an awning bar, the lamp post and the bench, and butterflies round the flowers. 20 frames, all drawn in
   code (gouache shapes, a value wash, dry-brush streaks, paper tooth); all original. The atlas loads after the shop's first frame (never
   delays first paint); the floor plants have colliders (`GREENERY_COLLIDERS`, added to the shop's at load); the inside cards dim with
   the shop lights like the lightmap.
   Phase 10: free-standing cards (floor, shelf and counter plants, street flowers, birds, the bench) are **turn** cards: they keep the
   angle they were placed at and only turn by the part of the view angle past ~30–40°, so a plant seen from the side never thins to a
   line; grass tufts and the daisies under the tree are crossed pairs. Wall cards (ivy, garlands, flower boxes) stay fixed. Hanging
   plants are three, by the storefront (left of the door, the left window corner, the right window corner), clear of the about board,
   the posters, the gold frames and the SOPP Agents rack; the garlands skip the rack and the frames. The 3D crown of the plane tree is
   hidden from the first frame (no flash of 3D leaves before the cutouts arrive) and only comes back if the atlas fails.
5. **Painted sky**. Medium / high (phase 10): drawn by a shader on the dome (`src/scene/sky.js`), the same recipe as the bake's
   `paint.painted_sky` (sun azimuth from the bake manifest) but resolution-independent, so it stays crisp when the visitor looks up from
   the street, with a very slow drift of the clouds (none with reduced motion). Low: the baked panorama (`tex/sky.webp`, 2048 x 1024). A
   clear summer blue (deep at the zenith, paler
   lower), only a narrow warm cream band at the horizon toward the sun, a soft glow, thin strata, big cumulus built from billows (a height
   field of spheres sprouting smaller billows: "cauliflower" tops, flat bases), cel-shaded white: cream-white lit tops, pale grey half
   tones, lavender-grey undersides, a warm rim where the sun is behind them; then painted. Seen over the street and through the windows.
6. **Sunbeams and dust** (`lighting.js`, medium / high: `quality.bakedShafts`). Soft golden light ribbons from the storefront openings in
   the baked shop (one draw), slow dust motes in them (none on low).
7. **Grade** (`quality.js PAINTED_LOOK`): exposure .9, contrast 1.26, saturation 1.14, vibrance .24, gently warm highlights (1.05, 1, .92),
   cool shade.

Low tier: painted textures, the cel bands (part of the material shader), the sky, the paper cutouts (half-size atlas) and the grade; no edge
pass, no smoothing, no beams or dust. Rules kept: no real album cover, artist, brand, logo or person; all artwork original; covers, signs
and text crisp (the cutouts sit clear of the covers and the fascia lettering); `src/data/*` unchanged.

## 12. Phase 11: pure painted background, light 3D (environment)

> Status: implemented (December 2026). The owner asked to "rework the decor: pure painted-anime background with light 3D" and chose: **keep
> free walking, but the whole decor reads as a hand-painted background painting**: light and shadow painted into the surfaces, softened
> forms, details painted rather than modelled, the 3D only felt when you move. Style only: no character, creature, building, prop, frame
> or logo of any film or studio; no real brand, artist or cover.

What changed, from the most to the least important:

1. **Painted light, offline** (`scripts/blender/paint_light.py`, `build_shop.py --stage paint`). The denoised bake is repainted in the
   atlas with the scene's geometry at hand (every texel knows its world position, normal and grain direction, rasterized from the
   exported GLB), so every pattern is computed in world space and runs seamlessly across UV islands:
   - **tonal masses**: a little plain smoothing (bake noise), then an edge-aware smoothing inside each planar face: the insides of the
     masses even out, their shapes stay;
   - **the painter's ramp** of phase 9 (shadow / half / lit bands with tints) is folded in, its band edges wobbling in world space (hand
     drawn, not iso-lines). Shade is cool but not lilac (the bake's violet sky fill is kept at 60 %), half tones warm-neutral, sun warm;
   - **brush marks**: soft dabs along each surface's grain (broad 38 x 13 cm strokes on walls, floor and ceiling, small ones on the
     furniture), each stroke a little warmer or cooler, plus a slow warm / cool drift;
   - **painted bounce**: a coarse voxel splat of the sun patches, blurred: a warm glow on whatever stands next to them;
   - **atmosphere**: warm light near the storefront, the room's junctions (wall / wall, wall / floor, wall / ceiling) darker and cooler,
     the back of the shop and the ceiling a step darker (the ceiling now sits in shadow, as painters leave it);
   - **painted wear**: soft mottled washes on the plaster, a grimy warm band where the walls meet the floor (its top edge wavers), dirt
     along the floor's edges and sparse scuffs;
   - **painted edges**: a warm highlight along every convex hard edge of the furniture and joinery (crates, stands, shelves, beams,
     storefront frames, sills, brick reveals), broken by noise like a dry brush: no geometry, no extra draw.
   The runtime only multiplies the painted atlas (`shop.json lightmap.painted.headroom`): the per-pixel cel ramp of the lightmapped
   materials is gone (the records' light volume keeps the runtime ramp with the same values). Same for the exterior atlas.
2. **Painted surfaces** (`build_shop.py make_textures`, `paint.py PRESETS`): the circle-tile floor no longer dominates (a dusty rose-brown
   motif close in value to warm cement, soft painted edges, worn through where feet pass, each tile a slightly different hand-mixed tone,
   less photo grain, matt); plaster in soft mottled washes (fewer faceted dabs); the ceiling grid painted soft instead of a crisp T-bar.
3. **Soften the 3D** (runtime): painted metal (metalness x .4 on the baked materials, glass unchanged), the floor matt (only a faint
   sheen), the fluorescent tubes a warm painted glow (2.3 instead of 3.2) instead of hard white strips. Post (`postfx.js`, medium / high,
   needs the depth texture): **painted aerial perspective** (the back of the shop and the far street melt into a warm light haze;
   `quality.paint.haze`) and a **hand wobble** (`paint.wobble`, 1.3 px): the decor is sampled through a small offset field anchored in the
   world, so long straight CG edges waver like brush lines, stable while walking; text, covers, signs, neon lettering, characters and paper
   cards are never displaced (mask). Smoothing (Kuwahara) and paper tooth are a little stronger.
4. **Painted extras** (paper cutouts, `decor_sprites.py` + `greenery.js`): storage boxes and a rolled poster on the staff-picks unit,
   hand-written notes taped to the CD shelf's end (squiggles, never letters), cuttings rooting in a jar on the counter, a striped cushion
   on the street bench. The baked shop's six procedural 3D potted plants (glossy lathe pots and leaf quads) are painted paper plants now
   (the 3D ones come back only if the atlas fails); nothing new stands on the floor (the aisles stay walkable). Sunbeams and dust motes
   (medium / high) are unchanged. **Sky**: the per-pixel painted sky of phase 10 now also draws on low (crisp from the street).

Low tier: the painted lightmaps, textures and cutouts, the painted sky; no haze, wobble or smoothing (no depth texture).
Not done: rounder silhouettes in the geometry (bevels would need a re-bake and more triangles; the painted edges carry it). Done in
phase 12 (section 13).

## 13. Phase 12: the whole decor as a painted film background, with perspective (environment)

> Status: implemented (December 2026). The owner: "I want the WHOLE decor to be [painted-anime] - as if I were inside a [hand-painted
> animated] film, but with the possibility of perspective." Every frame should read as a hand-painted background plate that happens to
> have parallax, not a softened 3D render. Style only, as before: nothing from any film or studio, no real brand, artist or cover.

1. **The painting filter** (`postfx.js createPaintPass`, medium / high): an anisotropic Kuwahara filter with polynomial sector weights
   (8 sectors), oriented by the image's smoothed colour structure tensor, at half resolution, on the frame the TAA resolve has already
   stabilised (no shimmer at rest). Two half-resolution passes (tensor, filter); the grade upsamples the result edge-aware (4 taps) and
   lays it over the decor only. Text, covers and signs (`markCrisp`), the characters (`markNoInk`) and the paper cards keep their own
   pixels, and their pixels are never painted into the decor around them (their taps are skipped). It replaces the grade's 16-tap
   Kuwahara. Low keeps the painted textures and lightmaps only (no filter: software GPUs). `quality.paint.akf`.
   After the lead's review: a small kernel (radius 2 half-res px on medium, 2.4 on high), strong edge preservation (hardness 16,
   sharpness 10) and a 0.65 mix, so it flattens CG noise into clean patches (gouache, not oil) and keeps window bars, rails, awning
   stripes and lettering; and the crisp mask now really survives to the grade (the TAA's copy used to reset it to "decor" at rest), so
   covers, signs, posters and labels are as sharp as with the filter off. The 60 fps governor drops the filter first.
2. **Ghibli-like palette and values** (`paint_light.py RAMPS`, `quality.js PAINTED_LOOK`): designed colour instead of grey. Light is a clear
   warm cream / ochre, shade a deep teal blue-green, the deepest corners violet; band edges crisper (clear light shapes against shadow
   shapes); the grade's saturation and vibrance up (the muted colours gain the most), a teal-violet black level.
3. **Real roundness** (`shoplib.py bevel_faces`, full re-bake): the joinery, crates, shelves, counter, island, frames, storefront
   pilasters, sills and cornices have rounded edges (0.5 to 1.5 cm, one or two segments, smooth normals across the round that start
   from the faces they round, so the edges catch the painted light). Boards (crate panels and dividers, shelves, ledges) and small
   pieces round only the edges around their top faces (the ones that catch the light: soft hand-planed tops); the upper floors of the
   facade stay sharp (seen from the street only). The crates and storage boxes get a tiny hand-built irregularity (under half a degree of
   yaw and a few millimetres for the crates, ~2.5 degrees for the boxes; colliders, anchors and interaction meshes unchanged).
4. **Painted glints**: window glass (baked `x_glass`; the storefront glass already had its painted sheen) gets a soft diagonal streak in
   world space instead of a mirror reflection; vinyl faces (records in hand, the turntable) get two soft wedges of light at right angles
   to the viewer, which stay put while the disc spins (`records.js paintedDiscGlint`); their clearcoat is turned down to a hint.
5. **Outside**: the brick is a painted brick (a warm terracotta wash with only some bricks drawn, broken mortar strokes, a little soot:
   `exterior.py`); the plane tree's foliage is lush painted clumps (four greens, lit upper rims); taller, wider cumulus; a distant painted
   town (two hazy blue-violet layers of roofs, chimneys and rounded tree masses, warmer toward the sun, the haze thickening toward the
   ground) on the horizon down the street (`sky.js`, in the sky shader: no extra draw, no texture).
6. **Low tier parity**: the warm aerial haze rides in the materials' fog on low (`quality.lowHaze`, no extra pass).
7. **Records in the crates**: the light volume's runtime ramp is a gentle one now (`PAINT_LIGHT.volume`: warm light / teal shade over the
   continuous light, no cel bands), so a sleeve moving in the hand never steps from band to band.

Not done in phase 12 (next candidates): the wood planks are still the painted-photo grain (no brush-stroke planks with darker painted
gaps, no colour-pencil detail layer); the filter runs on the raw frame while the camera moves (the TAA only resolves at rest), so it
is calm at rest and slightly livelier in motion; low has no filter (painted textures, painted lightmaps and the haze in the fog only).

## 14. Phase 13: painted wood, pencil, edge lines, wear; a browner brick (environment)

> Status: implemented (December 2026). The interior was the weak part of phase 12: the planks were still painted-photo grain. Style
> only, as before: nothing from any film or studio, no real brand, artist or cover.

1. **Wood as brush strokes** (`build_shop.py painted_boards`, applied after `paint.py` paints the wood textures): each board is laid in
   as its own stroke (a slight tone and hue shift per board, long dry-brush streaks along the grain, a few dry cracks on the dark timber),
   separated by **darker painted gaps** that wobble, change width and pressure along their length, with a light lip on one side (the
   board edge catching the light) and some end joints. `wood` (crates, counter top, shelves): 8 boards per metre, gap ~9 px of 1024,
   0.72 dark; `wood-dark` (cabinets, counter front, ceiling beams): 4 wide planks, gap ~8 px, 0.62 dark. The gaps are deliberately
   wider than a real joint: the painting filter (AKF) erases thin dark lines at a distance. The `wood-dark` source is now rotated so
   its grain runs along the boards (it ran across them), and `paint.py`'s `wood-dark` preset strokes along x to match.
2. **Colour-pencil / brush detail layer** (`postfx.js`, grade, `quality.paint.pencil` 0.2 on medium / high; 0.28 since phase 14): a small tiling stroke
   texture (drawn once on a canvas: cool darker hatching, a little cross-hatching, warm light strokes) projected in world space on the
   decor's dominant plane, so it sticks to the walls and floor instead of the screen. Cool hatching in the shade, warm strokes in the
   light, faded out beyond ~9 m; decor pixels only (covers, signs, characters and cards untouched). Subtle on purpose: it reads as
   tooth on the large surfaces, not as a pattern.
3. **Thin irregular edge lines** (`postfx.js INK_GLSL`, `quality.paint.edge` 0.6, `edgeCrease` 0.45, `edgeSoft` 0.42): the depth ink
   now varies its weight along a line (world-anchored noise, 0.55 to 1.5 times the base width), draws creases (the inside corners of
   beams, joinery and boxes) only where the line is heavy, and breaks off now and then, like a background painter's darker edge line
   rather than a CG outline. On medium, the TAA resolve flags inked decor pixels (alpha 0.88) so the painting filter keeps the thin lines.
4. **Painted wear** (`paint_light.py`, step 7, on the baked lightmap): a worn path on the floor from the door to the counter and to the
   left wall (more scuffs, a little lighter and less saturated), a rubbed, lighter front edge in the middle of the counter top with
   darker grime at the back and the ends, and a knee-height rub on the counter's front panel.
5. **Street brick** (`exterior.py`): the phase-12 brick read salmon under the warm grade. The wash is now a browner, less saturated
   terracotta with broad burnt brown-violet patches, more of the bricks are drawn, and each drawn brick takes one of four brick colours
   (brown, ochre, burnt purple-brown, red), so the facade reads as old fired brick, not pink render.
6. **The high tier** (what it adds over medium: MSAA x4, half-res GTAO contact shadows, planar floor reflections, depth of field in the
   chat, 2x pixel-ratio cap, 1024 px covers, more dust and spotlights, spot shadows): its unsharp mask was applied to the whole decor
   (fixed: the sharpening now only touches crisp pixels when the painting filter is on, as on medium), which made high look gritty next
   to medium. TAA was tried on high and dropped: with GTAO the jittered half-resolution AO frayed every inked edge into dark specks
   (MSAA x4 already smooths high's edges).

## 15. Phase 14: inside a painted summer film (environment)

> Status: implemented (December 2026). The owner's brief: the shop should feel like walking into a hand-painted animation background,
> not a CG render under a paint filter. Style only, as before: nothing from any film or studio, no real brand, artist or cover.

1. **Palette and light** (no orange cast): every shop texture goes through a per-material palette pass after the painting
   (`build_shop.py PALETTE` / `palette()`: hue shift, saturation and value per material, and a slow warm / cool drift inside each surface),
   so the wood is an ochre and not orange, the plaster a cream, the floor and ceiling quieter. The painted light ramp (`paint_light.py
   RAMPS`) puts the shade in teal / blue-violet, keeps the half tones neutral cream and the light cream-gold (it was orange); the corners
   are a warm dark, not grey. The runtime lights follow (`lighting.js`: a cream-gold sun and spots, a cool sky hemisphere) and the grade
   (`quality.js PAINTED_LOOK`: more saturation and vibrance, cool shadow tint) and the aerial haze is a soft cream-grey air.
2. **Air**: the window sunbeams are stronger (shaft intensity 0.4, colour cream-gold), the dust motes in them larger, brighter and more
   numerous (300 on medium, 90 on low, which had none).
3. **Lived in**: festoon string lights scalloped along two ceiling cross beams (`festoon.js`: warm glass bulbs, a soft halo each, a dark
   flex; they follow the shop lights), cushions on the lounge sofa, a plant hanging over the counter, delivery boxes by the back wall
   (with a collider), on top of the plants, cuttings, notes and boxes of phase 11.
4. **A lush street through the windows**: the facades across the street (`exterior.py`) get flower boxes under most windows, ivy up two
   buildings, potted shrubs at the shop doors, striped awnings over two shops and ground-floor glass that catches the sky and a warm-lit
   room (it was a black hole); they are lit a little brighter (a luminous shade). Three more painted trees across the street and a row of
   shrubs, hydrangeas and grasses along its shopfronts (`greenery.js`, tint `GLOW_OUT`: backlit by the low sun). Through the back window,
   the courtyard's tree crown now fills the top of the view in summer greens (`courtyard.js`).
5. **Paper cards, no stickers** (`decor_sprites.py`): the 5 px cream paper border is gone; the cards get the cast's treatment
   (`docs/CHARACTERS.md`): a warm brown hand-drawn hairline (its colour varies with the pen's pressure), shade pulled toward the shop's
   blue-violet and lights a touch warmer, so the plants sit in the painting instead of on it. The leaves' own gaps now show (the border
   filled them). Covers, posters and signs stay crisp (`crispcheck` PASS on medium and high).
6. **Detail that reads**: wider, darker plank gaps on the crates and the counter (`wood`: 14 px of 1024, 0.62 dark; they read at mid
   distance), the colour-pencil layer up from 0.2 to 0.28, the floor path and counter wear in the painted light a notch stronger.
7. **The loading screen is the shopfront itself** (`index.html #loading .loading-art`, `assets/loading/`): the closed shop at the intro's
   own framing (captured from the live scene, wide and tall versions), first as a pencil under-drawing, coloured in from left to right
   by the real loading progress, then cross-faded into the live 3D intro at the same framing. The progress card is a small label at the
   foot of the picture.

## 16. Phase 15: every surface painted by hand (environment)

> Status: implemented (December 2026). The owner's brief: being inside a hand-painted animated film in 3D, not a 3D shop under a paint
> filter. Style only, as before: nothing from any film or studio, no real brand, artist or cover.

1. **Painted albedo maps** (`scripts/blender/brush.py`, run by `build_shop.py save()` on every shop and street texture): each map is
   repainted offline by a gouache stroke synthesis, like a background painter would do it at the scale the camera sees. A soft
   underpainting with warm / cool and value blotches, then three layers of flat-brush strokes, big to small (about 1-4 cm on the near
   surfaces, larger on the facades across the street), laid along the material's direction (wood grain, plank length, slab rows; the
   reference's own edges where they are clear), with soft edges, a dry-brush trail and a slightly darker rim. Each material is limited to
   3-8 colour families (k-means of its reference), with broken colour (a stroke now and then from the neighbouring family), value and
   warm / cool variation: the plaster is painted in creams, greys and blue-violets; the wood in ochres and browns, its gaps and joints
   kept dark; the rug's pattern is repainted, not printed; the facades' brick bond and sills, and the pavement joints, are redrawn as
   wobbly hand lines (`lines`, `painted_joints`: 60 x 30 cm slabs, a lit lip, a tone per slab). A few hand-placed accents per material
   (`paint_accents`: stains, scuffs). The plaster was calmed after a first pass (value and warm / cool jitter down) so that in shade it
   reads as painted plaster and never as camouflage.
2. **Light stays baked and painted** (`paint_light.py`, unchanged): the albedo now carries the brushwork, so it survives the runtime
   painting filter (Kuwahara / AKF) instead of being flattened by it. Covers, posters and signs stay crisp (`crispcheck` PASS).
3. **Less CG silhouettes**: the grade's edge wobble has a second, slower octave (`postfx.js`), so long straight edges drift like a hand
   line over their length and not only jitter, and the ink lines are softer (`quality.js edgeSoft` 0.42 → 0.52 on medium and high). No
   geometry jitter was added to the bake (it would need a full lightmap re-bake).
4. **Budget**: the broad maps are saved at 768 px (painted maps lose nothing at that size), the low-tier `-512` versions 10 JPEG points
   lower: 2.27 MB on medium / high (budget 2.3), 1.38 MB on low (budget 1.4).

## 17. Phase 16: drawn edges, calm plaster, a breeze (environment)

> Status: implemented (December 2026). Same brief: inside a hand-painted animated film in 3D. Style only: nothing from any film or
> studio, no real brand, artist or cover. What already existed was checked first and kept (window light shafts with drifting dust,
> `lighting.js`; slow cloud drift, `sky.js uDrift`; foliage sway, `paper.js`).

1. **Long edges drawn by hand** (`scripts/blender/shoplib.py hand_wobble`, `build_shop.py`): the beams, trims, shelves, crates, counter,
   wall runs, the storefront's frames and cornice and the facades across the street are split along their long edges and bent by a slow
   3D field, like a line drawn freehand over a few metres: 4-6 mm inside (wavelength 2.6-3 m), 4 mm on the storefront, 2 cm on the
   facades across the street. Drawn, not broken: inside, the field only moves things up and down (the horizontal members bend; no
   face comes toward the camera through the category labels, cards and covers placed in front of it at runtime: a first version let
   the island's front rail cross its labels) and fades out within 10-25 cm of the walls (the wall runs, ledges under the covers, poster
   frames, the apps rack and the about corner stay as they were); what touches the ceiling stays on it, nothing lifts off the floor,
   the colliders and anchors do not move (the walk is unchanged). The lightmaps are re-baked on the new geometry. Walls, floor and
   ceiling stay straight (their cells meet in T-junctions).
2. **Calmer plaster near the eye** (`brush.py` `plaster`): broader, softer, glazed strokes (80 / 44 / 22 px layers, 75 % opacity) with
   less value and warm / cool spread, a stronger underpainting; it no longer reads busy or dappled at close range (the wall behind the
   long crate run), closer to the calm pier plaster. The stains stay as accents.
3. **A breeze in the street** (`paper.js uWind`, the outside paper layer of `greenery.js`): gusts travel through the ivy, window boxes
   and trees (a slow wave across the street plus a slower swell), so the leaves move together in puffs rather than each on its own
   clock. Vertex-only, no extra draw. Off under reduced motion (the foliage then stands still, as the shafts' dust and the clouds do).

## 18. Phase 18: summer-afternoon light and air (environment)

> Status: implemented (December 2026). Same brief: inside a hand-painted animated film in 3D, a summer afternoon under cumulus. Style
> only: nothing from any film or studio, no real brand, artist or cover. Judged from before / after shots of the same poses (home, the
> OG view at 1200 x 630, a phone, the side wall, the shopfront at the intro, near the door).

1. **Sunbeams through the shopfront** (`lighting.js`, medium / high; none on low): the beams were flat sheets fixed in space, which only
   read as a veil when the camera looked along them and vanished otherwise. Each beam is now one ribbon around its own axis (from the
   glass along the bake's sun), turned to face the camera, a flat-topped band with soft, defined edges (`textures.js shaftTexture`),
   a few per opening with clear air between them, stopped by the side walls. They live in the air above the bins: they fade out below
   ~1.7 m and within ~1.3 m of the eye, so the covers, the island's category labels (COMMUNICATION, DESIGN & DA, AUDIOVISUEL, DATA,
   PROJETS & ÉVÉNEMENTS) and the posters keep their colour (the OG view is unchanged). The sun comes in low from behind the home view,
   so there the beams are a warm lift at most; they read as warm diagonal bands on the side walls, near the storefront and from the
   street through the glass. The dust motes now float inside the beams (more near the glass). Additive and soft: on a high-key
   interior they only show against the wood, the shade and the ceiling, which is the intent (painted air, not fog). Reduced motion:
   the beams' breathing and the dust stand still.
2. **Cloud shadows** (`sky.js CLOUD_SHADOW`, medium / high; none on low or under reduced motion): soft patches about 8 m across drift
   along the street at ~0.5 m/s over everything the bake says the sun reaches (the street, the pavement, the storefront and the
   facade at the intro; the courtyard behind the back window). Very subtle: a shadow dims the sunlit surfaces by about a tenth and
   leaves the sky's cool blue there, never plain grey; a surface projects its position along the sun onto the cloud layer, so a patch slides up a facade as it
   crosses the pavement. In the exterior bake's shader (no extra draw, no new texture).
3. **Warm bounce / cool shade: left as it was.** Two grade variants were shot against the current one (cooler shade and warmer lights;
   warmer overall). The painted lightmap already carries the warm floor bounce and the violet shade, and neither variant read better
   than the current grade, so nothing changed (no rebake either).
4. **A draught at the door** (`paper.js uBreeze`, `greenery.js`): the open door lets the street's gusts in: the paper cards within
   ~1.6 m of it catch them, and a small hanging plant now hangs just inside the door, above head height, swaying in puffs. Same atlas,
   same draw call; still under reduced motion.
