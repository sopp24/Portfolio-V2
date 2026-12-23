# Characters

**What the visitor sees: a drawn cast.** The shopkeeper (the boss, the shop's AI host), the two regulars, the walk-in and the street
walkers are **2D hand-drawn paper cutouts** standing in the 3D shop (since phase 9b; see the next section): sheets of drawings baked
offline (`scripts/sprites/`) into `assets/sprites/characters/`, one quad each at runtime (`src/scene/cutout.js`).

**Behind them: rigged 3D sources.** The drawings are made from rigged 3D characters, sculpted and baked offline by a small,
dependency-light pipeline in `scripts/characters/` (`assets/characters/`). They give the drawings their poses, outfits and proportions and
are only loaded at runtime with `?chars=3d` (a debugging / comparison path). The sections from "The cast" on ("Anime pass (phase 8)",
"Film cel pass (phase 9)", the realism kit, LODs, behaviour) describe those 3D sources and their history.

Outfits, colours, silhouettes and generic hair types follow the owner's references; **faces are original** (the references show or imitate
real, famous people: no face is copied, nobody is named, no real brand logo is used, no existing character from a studio is copied).

## Drawn cast and living shop (phases 9b / 9c: the default)

Since phase 9b the cast the visitor sees is **drawn**: 2D hand-drawn characters standing in the 3D shop as **paper cutouts** (Paper Mario
staging), in a warm feature-animation drawing style (round soft faces, a dark iris with one or two catch-lights and a simple upper lash
line, a tiny nose line, a small mouth, a soft blush; clean dark-brown ink of varying weight; flat cel colour with one soft shadow tone). The
rigged 3D characters below are the **source** of the drawings (poses, outfits, proportions) and stay available behind `?chars=3d`.

**Offline: the sprite bake (`scripts/sprites/`, `npm run bake:sprites [-- --only id,id] [--quality 0.8]`).** Headless Chromium
(SwiftShader) opens `sprite-bake.html`, poses each 3D character for every frame (`frames.js`) and draws it with `illustrate.js`:
orthographic per view, float passes (line ids / depth / normals, a lit pass and an albedo pass), per-material k-means colour snapping to flat
cel paint relit by one soft shadow tone, ink stamped at silhouettes / id changes / depth steps / hair creases (heavier on the shadow side,
value noise), a 2D-drawn face (eyes, brows, nose, mouth shapes, blush) mapped on the head, supersampling, then a cream paper border with a
darker hairline (the paper's thickness). Blink and mouth shapes are small patches. Frames are shelf-packed into webp atlases + one JSON per
character and tier (`assets/sprites/characters/<id>.json|.webp`, `<id>.low.*` at half size for the low tier, `shopkeeper.hi.webp` /
`.hi.low.webp`: the chat bust at 820 px/m, front view only, loaded when the camera zooms in). Phase 22: frames marked `late: true` in
`frames.js` (the shopkeeper's chores, serving and gestures) are packed into a second atlas, `<id>[.low].late.webp` (`lateAtlas` /
`lateSize` in the JSON, `late: 1` on the frame), which `cutout.js` loads only when asked (`loadLate()`, people.js: ~6 s after the visitor
is inside): the first visit fetches the 139 KB first atlas (idle, talk, wave) instead of the whole 378 KB sheet.

| Sheet | Views (mirrored for the other side) | Drawings |
| --- | --- | --- |
| `shopkeeper` | front, 3/4, back | idle (3, breathing; talk mouths a/i/u/e/o + blink), wave (2), talk (2), sort a stack (2) + look up between two sleeves (`sortup`), wipe a record (2), put a record on the deck (2), slide a record into its sleeve (2, phase 18), set the needle down (2, phase 18), a small nod (phase 18); hi bust for idle / wave / talk |
| `visitor-a`, `visitor-b` | 3/4 front, 3/4 back (+ front for talk) | walk cycle (6), stand (2, breathing), look up at the shelves, glance round, nod, dig through a crate (3), pull a record out, read its back (the sleeve turned round), talk to the visitor (2, front, mouths + blink; A: hand at pocket / hand through his hair, B: hand on hip / waving) |
| `walker-a/b/c` | side (8 walk), 3/4 front and 3/4 back (6 walk each) | the street passers-by (150 px/m, 60 px/m on low) |
| `walkin-a` (phase 13) | 3/4 front, 3/4 back (+ front for talk) | the walk-in: walk cycle (6), stand (2), look up, dig (2), hold a record up (`read`), hold it out over the counter (`give`), nod, glance at the visitor (3/4 front only, phase 17), talk (front, mouths + blink, phase 15); whole-figure close-ups (330 px/m) for talk and glance (165 px/m, 63 px/m on low; lazy) |

The shopkeeper's sheet also has **serve0 / serve1** (phase 13: takes the record held out over the counter, slips it into a plain kraft
paper bag), front and 3/4.

Payload (phase 18, `npm run check` prints it): **1.40 MB** for medium / high (of which the shopkeeper's 106 KB close-up, the walk-in's
150 KB sheet and 28 KB close-ups are lazy), **554 KB** on low (budget 1.47 MB / 588 KB since phase 18: the phase 17 figures + 150 KB /
60 KB for the shopkeeper's gestures; enforced by `tests/cutout.test.mjs`; the low tier is encoded at webp quality 0.55, the customers' low
sheets at 0.46 scale, the walk-in's at 0.38 and the walkers' at 0.36 to make room). History: phase 12 1.18 MB / 489 KB, phase 13 1.34 MB /
556 KB, phase 14 re-bake 1.27 MB / 507 KB, phase 15 1.30 MB / 521 KB, phase 17 1.32 MB / 528 KB, phase 18 +82 KB / +26 KB (five new
drawings of the shopkeeper, front and three-quarter).
with `?chars=3d` or if a sheet fails to load).

**Runtime (`src/scene/cutout.js`, pure logic in `cutout-logic.js`).** One alpha-tested quad per character: a cylindrical billboard in the
vertex shader (upright for every camera), a slight paper curl and sway, pulled a little towards the camera in depth so a card never dips
into the shelf behind it; the drawing is chosen from the camera's angle round the character (hysteresis) and a change of drawing or side
plays the **paper flip** (the width goes to 0 and back, swapping at the middle); the scene light is only a gentle tint (warmer on the sun
side); it writes the postfx "no ink" mask (`userData.noInk`, like the decor's paper cards) and dissolves in (dithered) when it first shows.
The per-frame update allocates nothing (cached view lists, candidates and atlas uvs; `flipState` writes into an object).

**The living shop (`src/scene/behavior-core.js`, pure, `tests/behavior.test.mjs`; wired in `people.js`).**
* The customers have no fixed spot. A waypoint graph is built from the shop's named colliders (`world.getColliders()` / the baked shop's
  boxes; the layout's footprints carry the same names): the inflated corners of every box plus the standing spots, linked where the line
  is clear. Standing spots stand in front of each crate run / wall rack / the CD shelf / the listening corner / the counter end / the lounge
  / the back window, facing it; none on the island's head (the project crates) and none near the line from the visitor's home to the
  shopkeeper (the chat's sight line).
* A customer picks a free spot (reserved: never two on one spot; not one of its last three; weighted by kind and a comfortable distance),
  walks there along the shortest path (ease in / out, turning with the paper flip, the walk drawings driven by the distance walked), then
  plays a visit plan: at a crate, dig through the records, often pull one out, look at it, turn it round to read the back, put it back,
  sometimes step back to look up at the ledges; at a wall or shelf, look up, glance round; at the listening corner, nod to the music; at the
  counter, a nod to the shopkeeper. Seeded randomness (A: 11, B: 23): varied, never in sync, the same life on every visit.
* The visitor is an obstacle from the start of a walk; a customer who finds the visitor (lane half-width 0.6 m, personal space ~0.5-0.8 m)
  or the other customer (lane 0.45 m) in its way slows down and side-steps at once along a new path round them, waits if there is none,
  and picks another spot after 4.5 s or 6 side-steps (no dancing round each other). dt is clamped (a hidden tab coming back: no jump, no NaN).
* The shopkeeper keeps busy between idle spells (looking round the shop: the idle drawings look at the viewer): sorting a stack, wiping a
  record, putting one on the turntable (never twice the same chore). He stops and looks up when the visitor comes within 3.4 m or zooms in on
  him (the chat framing), waves when greeted, talks (mouth patches) when the AI answers. E to talk, the pick proxies and the chat framing
  (`focusFov` 8, `focusY` 1.6 m above the floor) are unchanged.
* The contact shadows world.js lays at the customers' anchors are adopted by the customers (they walk with them).

**Talking customers (phase 10: `talk-core.js` pure + `tests/talk.test.mjs`, `bubble.js`, wired in `people.js` / `interaction.js`).**
* Each drawn customer carries an invisible pick capsule (`kind: "customer"`, feet to the top of the hair). Aimed at (crosshair within
  4.5 m in walk mode, hover / tap in the fixed view) the HUD shows "Un habitué · E — Parler" / "A regular · E — Talk".
* E / click / tap opens a conversation: the customer's schedule pauses (behavior-core `engage(x, z)`: a walking customer eases to a stop
  where it stands, then turns to the visitor at `faceRate`; `facing` once within 0.35 rad), the paper flips to the front **talk** drawing
  (mouth patches driven while a line is being "spoken") and a **paper speech bubble** unfolds beside the head. E / click / tap anywhere
  (on the customer too) moves to the next line; a line also moves on by itself after 4.2-8.5 s (by its length); the last one closes; walking
  away (> 2.5 m, or 0.9 m further than where the talk started) closes; leaving the 3D, opening another object or another customer closes.
  `disengage()` then resumes the schedule (back to the same spot if it was walking, the same visit step if it was at a spot).
* The bubble: a cream paper card with a wobbly ink outline and a tail, the text drawn crisp on a fixed-size canvas (one texture, never
  resized: only a uv sub-rect changes), a camera-facing quad that writes the postfx **crisp** mask (0.5) itself (`userData.crisp`,
  `noInkMarked`: no Kuwahara smoothing, no ink pass). Its world size keeps ~1 CSS px per drawn px, clamped so a one-line card stays
  0.2-0.8 m tall (the clamp is on the scale, so every line has the same type size) and never wider than 90 % of the screen; it opens on
  the side with room (hysteresis) and slides back inside a narrow screen. A soft paper sfx on open / next line (the sfx toggle applies).
  Every line is mirrored into `#talk-live` (`role=status`, `aria-live=polite`; the HUD listens to the window event `sidea:talk`).
* **Content** (FR / EN in `i18n.js`, keys `talk.a.*` / `talk.b.*`): shop small talk; pointers built from `src/data` only (a real project
  title + its real crate label, a real SOPP Agents app + its real category; `POINTER_EXCLUDE` leaves out the entries whose titles name a
  real artist or brand); suggestions (the shopkeeper, the SOPP Agents rack, the About shelf, the 2D collection, the text version). Nothing about Adam
  beyond what the data says, no real people, artists or brands (`tests/talk.test.mjs` checks every line). A (laid-back digger) and B
  (enthusiastic, points things out) each have their own decks, shuffled and seeded, never the same line twice in a row; the first talk is
  greet + pointer + suggestion, later ones 2-4 lines.
* Street walkers and the `?chars=3d` customers are not interactive.

**Personal space (phase 10).** The customers yield earlier when they cross: lane 0.62 m for the other customer (was 0.45), personal space
0.62 m, and a right of way (the one whose id sorts first keeps going; the other stops sooner). A side-step much longer than the rest of the
walk (> 1.8 x + 1.5 m) gives up the spot instead (no laps round the island). Simulated minimum gap between the two: > 0.6 m.

**Sprite fixes (phase 10).** The shopkeeper's chores lower his head less (sort 0.13 rad, wipe 0.17, deck 0.18: the face stays under the
cap brim) and he looks up from the stack for ~1 s every 3.4 s (`sortup`); his talking mouths are taller / wider with teeth on every open
shape, a lighter inside and a warm lip rim (`mouthOpen`, `mouthOpenW`, `teethAll`, `lipRim` in `illustrate.js`), readable under the
beard. B's jeans and belt are pushed out a few millimetres where they meet the cropped blazer (`illustrate.inflate`): a clean waistline in
the back views. The walkers turn through 3/4 drawings instead of straight front / back ones.

Look at them with `tests/visual/cutout.html` (`id`, `pose`, `loop`, `yaw`, `spin`, `lineup=1`, `low=1`, and `map=1&speed=4&player=x,z`:
the living shop from above with the graph, the spots and both customers).

## Homage cast and painted drawing (phase 11)

The owner chose a **clear homage** to three 1980s looks. Everything recognisable that is not a face is pushed (outfits, hair, accessories,
silhouettes, signature poses, palettes); the faces stay original drawn designs in the spirit of each look (skin tone, hair, expression,
age), never the real people's features; no names anywhere; no logos; no studio character copied (docs/ART_DIRECTION.md section 6).
* **Shopkeeper** (`defs/shopkeeper.js`, `parts-shopkeeper.js`, `parts-anime.js`): the cap worn tilted (`capPart(ctx, { tilt })` rolls the
  sculpt and its colours; the hair under it is cut a little higher, `capLift`); shoulder-length loose curls (shortened in phase 12, below) (`animeCapCurls(ctx, { long })`:
  a two-layer curtain of round curl clusters round the sides and the back, flaring over the jaw, opening in front of the face; built with
  `hairPart(..., { far: true })`, which keeps locks that hang more than 5 cm away from the scalp shell); clean-shaven; the sweater in
  navy / slate / grey / cream bands with thin gold pinstripes and colour-blocked sleeves; cream / grey suspenders; dark jeans. The idle
  loop carries a light weight shift (`sway` in frames.js). Hair budget 26k / 9k triangles (hi / lo).
* **Customer A** (`defs/visitor-a.js`, `parts-visitor-a.js`): a two-tone stonewash jacket (darker yoke and sleeve panels), a beige
  polka-dot cuff lining, a tiny guitar pin next to the round badge, a cassette player in the lower right pocket with a thin wire to the
  collar (all in the `snaps` part), a 16 mm white / blue check in the shirt's vertex colours, light-wash tapered jeans, swept-back hair.
  `talk1` runs a hand through his hair with a grin.
* **Customer B** (`defs/visitor-b.js`, `parts-visitor-b.js`): auburn / copper ringlets, a ribbed tank knotted above the belt, a silver
  star brooch (`brooch` part), more open hands (`curl` 0.42: no fists). `talk0`: laughing, a hand on her hip; `talk1`: the same with a
  friendly wave. The jeans and belt are pushed out 12 / 16 mm in the drawing (`illustrate.inflate`): a clean waistline in every back view.
* **Drawing** (`scripts/sprites/illustrate.js`): the cel snap now paints the light in two tones as well (`flat` 0.85: lit, or ONE cool
  shadow tone [0.72, 0.7, 0.84] with a short soft step round a lit / albedo ratio of 0.9), and the vertex colours are posterised harder (k 4
  for cloth, 2 for skin, 3 for hair, 8 for the knit's bands): flat paint instead of render gradients. Mouth shapes are bigger for everyone
  (`mouthOpen`, `mouthOpenW`, `mouthW`, `mouthWeight` in the sheets' face styles).

## Readability and the shorter curls (phase 12)

* **Head size** (`character-builder.js`): `headScale: 1.12` with `headPivot: -0.1` for the three shop characters: the head grows about a
  point near the chin instead of the skull centre, so the chin keeps its place above the collar (the shared `HEAD_C` is shifted for the
  duration of the build and recorded in the face manifest, `headC`). Necks slimmed (`head.neck` 0.88 / 0.86 / 0.8).
* **Shopkeeper's hair** (`defs/shopkeeper.js`, `parts-anime.js`): short loose curls, `animeCapCurls(ctx, { long: CURLS })` with a high
  `bottom` (-0.026, head-local: the bottom of the ears / the nape), a small `flare` and tighter curls (`rr0`, `rrGrow`); `shine` puts a
  light crescent on the upper front of every curl cluster (`hairPart` colour option `C.shine`, realism.js; curl clusters carry their axis),
  and the sprite bake keeps it as its own paint tone (`snapMaterials.hair.ends` in frames.js).
* **Accessories**: customer A's cassette player 80 x 108 mm (was 72 x 100), light body, white edge highlight, cream cassette label; the wire
  6 mm thick. Customer B's brooch 35 mm across, darker points round a white heart.
* **Drawing** (`illustrate.js`): `bold = clamp(sqrt(480 / ppm), 1, 1.5)` scales the face strokes and shapes of the small frames (not the
  bust); the cel snap's shadow tone is [0.53, 0.53, 0.69] (was [0.72, 0.7, 0.84]).
* **Budget**: the low tier draws the customers at 0.46 (not 0.5) scale and the walkers at 0.36 (was 0.4), and encodes a notch harder
  (webp quality - 0.25): 489 KB on low, 1.18 MB on medium / high.

## Shop life: the walk-in, small details, in-betweens (phase 13)

**The walk-in** (`behavior-core.js` `createWalkIn`, pure, `tests/walkin.test.mjs`; wired in `people.js`). Every few minutes (the first
35-70 s into the visit, then every 140-280 s; seeded; one at a time; the clock only runs while the visitor is in the shop) a passer-by
walks along the pavement, turns into the doorway, **pushes the door** (it swings open, the door sound with its bell) and steps in. Inside
it is an ordinary shopper (`createShopper` with `maxVisits` 1-2: the same spots, reservations, lanes, right of way - it yields to the
regulars and to the visitor). Then 60 % of the time it **buys**: walks to the pay point in front of the counter's left end (beside the
chat's sight line), the counter spot reserved; the shopkeeper turns to it (his card turns a little towards the customer), takes the record
(`serve0`; the walk-in holds it out, `give`), slips it into a bag (`serve1`, a paper rustle), rings it up (the register) and waves
goodbye while the walk-in nods and leaves. If he is busy greeting or talking to the visitor it waits, and gives up after 22 s. It leaves
through the door (open again, shut behind it) and walks off down the street, either way.
* Modes: `away -> street-in -> door-in -> browse -> (to-counter -> pay ->) to-door -> door-out -> street-out -> away`; `events` (spawn,
  door, enter, buy, paid, exit, gone, abort) drive the sounds and the door.
* **No deadlock with the visitor in the doorway**: the doorway is walked in a straight lane (its middle, or the half away from the visitor
  standing there, 0.42 m off the middle); coming in, a visitor in that lane or just inside the door makes it wait, then (after 7 s) change
  its mind and walk on; going out, the shopper part of the way ends as near the door as the visitor leaves room for, and the last metres
  are scripted: it waits for the visitor to move, then squeezes past (0.34 m instead of 0.45 m); after 40 s it walks out regardless of
  the visitor (still round the furniture). Tested with the visitor standing at nine places in and around the doorway, stepping in while it
  leaves, and pacing across it.
* Talkable since phase 15 (below); not under prefers-reduced-motion (like the street walkers). Its root exists
  from the start (world.js counts it among the characters: the walking visitor steps round it, the floor mirror skips it); its card and
  sheet load 4 s after the visitor is first inside, never before the first paint. Outside, its card takes the street's daylight tint.
* **The door** (`people.js` `updateDoor`, room.js listens for the window event `sidea:door` `{ open }`: the door leaves only, the OPEN sign
  keeps the shop's state). It opens for the walk-in (1.8 m from the door) and for the visitor walking up to it (1.3 m), and swings shut 1.1 s
  after nobody needs it; the visitor's own way in (world.js opens doors and sign together) shuts behind them 3.5 s after they are inside.
  When the visitor is outside, world.js owns the door again.

**Small life details** (pure helpers in `behavior-core.js`, tested in `tests/walkin.test.mjs`).
* `createNotice`: a regular at a rack looks up at the visitor (`glance`) when they come within 1.7 m, for 1.1-1.9 s, then not again until
  they have stepped away (> 2.4 m) and 14-30 s have passed.
* `createGroove`: while a record plays (the shopkeeper's `beat`), now and then (every 14-38 s, 2.6-5.2 s long, seeded per customer) a
  regular standing at a rack nods on the beat (`nod`) or taps a foot (the card bobs 0.9 %), each on its own phase.
* `createMeeting`: every 80-170 s (first after 35-70 s), when A is busy at a rack, B walks over to a free point beside it (0.74 m along the
  rack, never near the visitor), turns to A and holds up the record she found (`read`: the cover towards A); A turns to her and nods
  (`engage(x, z, { act: "nod" })`); 3.4-5.2 s later both carry on. Called off if the visitor talks to either of them.
* The shopkeeper's "deck" chore is changing the record on the turntable: lifts it off, lowers the next one, the needle drops (heard near).
* Shopper additions: `goTo(x, z, yaw, { act })` / `clearGoal()` (walking to a point that is not a rack: no booking, no visit; mode
  `arrived`), `maxVisits` (mode `done`), `engage(..., { act })`.

**In-betweens** (`cutout.js` + `cutout-logic.js` `phaseBlend` / `loopBlend` / `poseFade`, tested in `tests/cutout.test.mjs`). The card
draws two drawings at once and cross-fades them: where both are paper their colours mix, where only one is a 4 x 4 dither dissolves it
(still alpha-tested: no blending, no sorting). Within a loop the next drawing dissolves in over the middle 45 % of each step (walks: the
step between two of the six drawings becomes a short in-between; timed loops - idle breathing, digging, wiping - hold their drawing, then
dissolve into the next as the step ends); a pose change (stand -> dig, dig -> pull, a glance) fades the old drawing out over 0.14 s. Not
while the paper flips (the flip is the transition), not on the chat's hi bust, not while a mouth or blink patch shows. The card's quad
covers both drawings (their union rectangle); no new drawings, no extra draw call, two more texture reads per pixel.

## Talking to the walk-in (phase 15)

The passer-by can be talked to like the regulars (E / click / tap; the same paper bubble, mouth shapes and `sidea:talk` mirror; its hover
label is "A passer-by" / "Un client de passage"):
* **When**: only inside, while it browses or walks to the counter, and more than 1.6 m from the doorway (`WALKIN.talkClear`): it never stops
  to chat in the way in or out. Its pick proxy lets rays through the rest of the time (`people.js addWalkInProxy`).
* **What** (`talk-core.js` `TALK_KEYS.w`, `createWalkInTalkBook`, FR + EN): the first time, 2-3 short lines: a greeting, sometimes a word
  about the shop, then a real crate worth a look (a category that holds at least one project, named by the label on its card). Nothing
  about Adam, a project, a person or a brand (tested). Talked to again in the same visit, or after 40 s of talking (`WALKIN.talkMax`), it
  says a polite goodbye and leaves through the door without stopping at the counter.
* **While it talks** its visit waits (`createWalkIn` `engage` / `disengage({ leave })`: no timer runs out mid-sentence); the counter spot
  it may have reserved is released when it leaves. Tests: `tests/walkin.test.mjs` (talkable only away from the doorway, timers wait,
  the goodbye sends it out, a visitor in the doorway is never kept waiting), `tests/talk.test.mjs` (lines, crates, conversations).
* **Drawing**: one front talking drawing with the mouth shapes, plus a whole-figure version at 330 px/m (`hiPpm`, `bustY` [-0.02, 1.9])
  that cutout.js swaps in when it fills the view; the sheet itself went from 150 to 165 px/m. Drawn cast after this: 1.30 MB on medium /
  high, 521 KB on low (budgets 1.35 MB / 560 KB).

## Small life (phase 16)

What was already there (kept): blinks for every drawn face (`driveFace`: every 2.5-6 s, sometimes double), the drawn breathing poses
(`stand0` / `stand1`, the shopkeeper's `idle` loop), the shopkeeper's chores (sorting a stack with a look up now and then, wiping a record,
changing the record on the deck, serving the walk-in), the regulars digging through a crate, pulling a sleeve out and reading its back,
looking up at the visitor who comes close (`createNotice`) and nodding / tapping a foot to the music (`createGroove`).

Added, with no new drawing (the sheets and budgets were unchanged; phase 17 then gave the walk-in its own glance drawing, below):
* **A breath on the card** (`behavior-core.js` `breathOf`, `BREATH`): the card rises by ~0.35 % on a slow ~4 s breath, each character on
  its own phase, only while standing (never walking). Shopkeeper, regulars and walk-in.
* **The walk-in looks over at the visitor** who comes within 1.7 m while it browses (its own `createNotice`; not while talking, the talk
  turns it already): it looks up from the crate (a standing drawing) and its card turns part of the way toward the visitor
  (`glanceTurn`: 60 % of the angle, the short way round, none for a visitor behind it), so the drawing flips toward the three-quarter
  front; eased in and out, about 1-2 s, then a 14-30 s cool-down.
* **Reduced motion**: no card breathing, no nodding or foot tapping to the music for the regulars, no music bounce for the shopkeeper
  (the walk-in was already off; the regulars still go about the shop at a walk). Blinks and the drawn poses stay.
* Tests: `tests/walkin.test.mjs` (the breath's amplitude, phases and reduced-motion / walking cut-offs; the glance's short way round,
  its cap and the visitor-behind case).

## Phase 17: aiming past a passer-by, the walk-in's glance up close

* **The crosshair and a passer-by** (`cutout-logic.js` `pickThrough`, used by `interaction.js pick`): the aim lands on the nearest pickable
  thing, except that a customer only walking past (`pos.walking`: in transit, not stopped at a rack, not talking; the pick proxy's
  `userData.inTransit`) does not hide the shopkeeper behind them. Why: the regulars' and the walk-in's way to the counter runs up the right
  aisle, straight along the line from a visitor standing there to the shopkeeper, so the crosshair (and E) went to whoever was walking up
  to the counter (the walk test's flaky "crosshair on the shopkeeper from the aisle", seen in about 1 % of samples over a few minutes). A
  customer standing or talking still stops the aim, and nothing else is seen through a passer-by. Tests: `tests/behavior.test.mjs`.
* **The walk-in's glance** now has its own drawing (`glance`, three-quarter front only: the card turns part of the way toward the visitor,
  see phase 16) with a whole-figure close-up at 330 px/m like its talking drawing, so it no longer shows the 165 px/m sheet upscaled when
  the visitor is a metre away. It shows for the whole glance, whatever it was doing (it looks up from the crate). +18 KB medium / high,
  +7 KB low.

## Phase 18: a living shop (gestures, reactions, making room, trailing edges)

* **The shopkeeper's short gestures** (`frames.js` `keeperChores` kinds `sleeve` / `needle`; `behavior-core.js` `KEEPER_GESTURES`,
  `createKeeperLife`; `people.js updateDrawnShopkeeper`): between the idle spells, besides sorting, wiping and changing the record, he slides
  a record into its sleeve (`sleeve0`: the record half in, `sleeve1`: home; 2.4 s) or leans over the counter turntable and sets the needle
  down (`needle0` / `needle1`, the needle drop heard when near; 2.6 s). Each gesture is a few drawings in a row (a 0.14 s dissolve between
  them, cutout.js `poseFade`) and always ends on the idle drawings, the ones talking starts from. The bake places the props where the posed
  hands are (`placeProp`, `reachTo`: a small coordinate-descent reach for the arm; the props go back to their hands for the other drawings).
* **Talking interrupts at once**: E, a click or a tap on him mid-gesture (or mid-chore) drops what he was doing on that very frame
  (`createKeeperLife.update(dt, busy)` / `interrupt()`; the greeting is read from the raw flag, not the eased one) and the wave dissolves in
  over the drawing he was in. He never resumes a gesture halfway: after the chat, an idle spell, then a new act from its start. His pick
  proxies hang from the anchor, not the drawing, so a gesture never moves what the pointer or a finger has to hit.
* **Reactions to the visitor's records**: `interaction.js` sends the window event `sidea:record` { action: `pull` | `back`, x, z } when a
  record leaves its bin and when it is home again. If the bin is within his view (~80 degrees either side of where he faces, 8.5 m at most)
  and he is free (not talking, serving or already looking at a visitor close by), he looks over: the idle drawings (they look at whoever
  sees them), his card turned part of the way (`glanceTurn`, 0.45), 1.3-1.9 s for a pull, 0.7-1.0 s for a put-back; on a pull from within
  6 m, half the time, a small nod (`nod`). Rate limits (`REACT`): 12 s since his last reaction before a pull counts, 3 s before a put-back,
  never more than 3 a minute. Under reduced motion: the look only (no card turn, no nod).
* **Making room** (`behavior-core.js` `createMakeRoom`, inside `createShopper`): a regular standing at a rack whom the visitor walks right up
  to (closer than 0.72 m for 0.4 s) steps 0.3 m aside along the rack, away from the visitor (never towards them, never into furniture or
  the other customer; boxed in, it stays put), at a step's pace, standing; back once the visitor has gone (further than 1.25 m for 1.4 s);
  then not again for 9 s. Never under reduced motion (`env.calm`). No new words: nobody says anything that is not in `src/data`.
* **Trailing edges** (`cutout.js`, `uLag`): when a card moves across the view or turns, its outer edges (hair, a coat's hem, a sleeve) trail
  a little and swing back (a damped spring, at most 3.5 cm, more towards the top, none at the feet). Only the card's outer columns bend
  (|x| > 0.16 m from the axis): the face and the middle of the body never move, so the close-ups stay as sharp as drawn. A vertex bend on a
  12 x 8 grid instead of 6 x 1; off on the low tier (the old 6 x 1 card) and under reduced motion (the walkers read the media query).
* **Seen from a phone** (fixed view, no walking): the shopkeeper is about 160 px tall once the view is turned to the counter, enough to read
  the gestures and the look; a single tap on him mid-gesture opens the chat.
* Tests: `tests/behavior.test.mjs` (the scheduler and the interrupt, the reaction limits and nods, making room on its own and in the shop),
  `tests/cutout.test.mjs` (the budget).

## Phase 23: the cast in motion (feet, the door)

Looked at in motion at medium (the two regulars and the walk-in: a per-frame probe of position, turn, drawing, view, card scale and
contact shadow; then the same logic at 30 Hz over the real shop for 20 minutes, `behavior-core.js` alone). No pop inside the shop
(the walk-in shows and hides 9.5 m along the pavement, to the side of the shop front), no teleport (> 0.2 m in a frame), no drawing
flicker (A → B → A within 0.2 s, the loops aside), the contact shadow always on and under the feet (a child of the card's root). Fixed:

* **The walk-in's stride at the door.** Its walk drawings are driven by the distance walked (1.3 m a cycle). Coming in, the shopper that
  takes over inside started its own count at 0: the drawing went back half a step at the threshold; going out, the street's count resumed
  where it had stopped minutes before: a jump. `createWalkIn` now adds both counts' steps to one phase (`shopperPhase`), so the legs carry
  on through the door both ways. Test: `tests/walkin.test.mjs` (the phase moves by the distance walked, never more, through a whole
  visit; it failed before: the phase fell back ~50 rad at the door).
* **The step back from a crate** (a regular, or the walk-in, steps 0.3 m back to look up at the wall): it slid backwards in the "look"
  drawing for 0.8 s (up to 0.56 m/s: the feet skating). It is now walked backwards: the walk drawings run back by the distance (`walked`
  goes down, so the next walk carries on from there), then the "look" drawing once it stands. Probe (`castsim.mjs`, 20 min): 15 + 9 + 1
  slides of ~0.7 s each before, none after.

* **The walk-in's card on every visit.** It dissolved in (0.5 s) only the first time it showed; on its later visits it popped in on the
  pavement (seen from close to a window). `cutout.js fadeInAgain()`, called on its `spawn` event. Test: `tests/cutout.test.mjs`.

* **The shopkeeper's late sheet came very late on slow devices.** It is asked for after 6 s inside the shop, but those seconds were
  counted in frame steps, clamped to 0.1 s: at a few frames per second "6 s" lasted much longer (headless, desktop medium: 41 s after
  entering). Now wall-clock seconds (`behavior-core.js keeperLateDue`, a frame's share capped at 0.5 s for a hidden tab, time outside the
  shop not counted): probe `keeperlate.cjs`, desktop medium, phone medium and phone low: asked for as the opening ends (~6 s after the
  click), never during the intro. And (the decor agent's hook) the late atlas is uploaded in an idle task before the cutouts switch to it
  (`cutout.js setLateUploader`, called by `world.js`). Test: `tests/walkin.test.mjs` (2, 5, 30 and 60 fps all ask at 6 s).

Left as it is: making room (0.3 m along the rack at 0.5 m/s) still moves in the standing drawings (a side step has no drawing; the walk
drawings face forward); the shopkeeper stays behind the counter and was not part of this pass.

## In the painted decor (phase 14)

The drawn cast was re-styled to sit in the hand-painted animation background rather than on top of it (`scripts/sprites/illustrate.js`,
`npm run bake:sprites`, all sheets re-baked):
* **One cool shadow tone**: the cel snap multiplies the shadow side by a blue-violet (`[0.54, 0.51, 0.72]`), the colour of the decor's
  shadows, instead of a neutral darkening.
* **A warm rim where lit**: a thin cream band (`WARM_RIM`) inside the silhouette on the side facing the light (normal . light from the
  bake's info pass), so a figure picks up the shop's warm light like the furniture does.
* **Warm-brown line art of varying weight** (`INK` [0.29, 0.18, 0.14]): heavier silhouette, lighter inner lines and creases; never black.
* **No sticker outline**: the paper border is a hairline (`border` .0028), in a darker paper brown, so the figure does not read as a
  sticker pasted on the painting.
* **Contact shadows** (`cutout.js createContactShadow`): the same cool blue-violet, denser under the feet.
Budgets after the re-bake: drawn cast 1.27 MB on medium / high (was 1.37 MB), 507 KB on low (was 556 KB).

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
| `scripts/characters/parts-anime.js` | phase 8: anime hair: `animeHair` (a mass cut at the hairline + bold leaf locks laid on the mass or hugging the skin), `animeSweptHair` (customer A; phase 9: a few large clumps and a wind-swept fringe), `animeCapCurls` (the shopkeeper's curl clusters under the cap) |
| `scripts/characters/realism.js` | realism kit (phase 5-7; still used: hair roots / coils / `hairPart`, `realHandPart` five-finger hands; the strand brows, beard and mouth interior are no longer used by the anime cast) |
| `scripts/characters/garments.js` | shared garment helpers: torso / sleeve shapes, buttons and pins on a surface, `zoneWeights` (volume-based skinning), `jeansParts` |
| `scripts/characters/character-builder.js` | LOD budgets (`LODS`, overridable per character with `def.lods`), brows, assembly of a character from its definition |
| `scripts/characters/head.js`, `head-v2.js`, `head-<id>.js` | older face builders (realistic phase 5-7 faces), kept for reference; `head.js surfaceZ` / `jawWeight` are still shared |
| `scripts/characters/parts-<id>.js`, `defs/<id>.js` | one garment (and older hair) module and one definition per character (`shopkeeper`, `visitor-a`, `visitor-b`, `walkers`) |
| `scripts/characters/bake.mjs` | bake entry point |
| `src/scene/character.js` | runtime loader: all parts merged into ONE skinned mesh (+ the outline), face animation (head / eye tracking, blink, visemes, smile) |
| `src/scene/character-toon.js` | the anime uber material (phase 9: one gathered key light, two tones + a core shadow, violet shade, golden rim; drawn face with a view-aware projection; hair sheen; prints) and the inverted-hull outline (below) |
| `src/scene/character-core.js` | binary parser, geometry / skeleton builders, quality tiers, `createCharacterMaterial` (harness swatches) |
| `src/scene/people.js` | places, poses and animates the three characters; `people-legacy.js` is the procedural fallback used if the files cannot load |

## The cast

| Id | Who | Outfit (from the references) | Anime design (original) |
| --- | --- | --- | --- |
| `shopkeeper` | the shop's AI host, behind the counter (hero, framed close in the chat) | blue wool flat cap (eight panels, button, short brim); chunky striped knit sweater (navy / mid-blue / grey-blue / cream stripes, blue sleeves with stripes, ribbed crew neck, cuffs, hem) tucked into high-waisted jeans; white shirt collar; patterned suspenders (sliders, clips, X back); dark brown shoes | deep-brown skin; calm, friendly eyes with warm brown irises and a strong upper lash line; straight full brows; a tidy short beard (a band along the jaw edge, a full chin, sideburns, a thin moustache) drawn as one clean shape; short black curls under the cap as round curl clusters and a few fat curls under the brim |
| `visitor-a` | young man browsing the crates (decor) | boxy stone-washed denim jacket (stand collar, yoke, pockets, buttons), cuffs rolled over a pale dotted lining, two generic pins; gingham shirt over a dark red tee; high-waisted straight jeans, dark belt; white sneakers with a plain red side panel | fair skin with a light blush; open, curious eyes with hazel-green irises; swept brown 1980s hair in a few large clumps (phase 9): from a parting on his left the top sweeps up, back and to his right, the clump tips lifting off the crown; a messy, slightly wind-swept fringe across the forehead (one clump lifted at his right temple, a short wisp at the parting); sides brushed back over the ears; flicked ends at the nape |
| `visitor-b` | woman at the wall shelves / CD cubes (decor) | mustard-yellow cropped blazer (notched lapels, one button, flap pockets, sleeves pushed up) over a white tank; light-blue high-waisted jeans, slim tan belt; brown ankle boots; small gold hoops | warm medium-brown skin with a light blush; warm eyes, dark-brown irises, a clean upper lash line with a small lifted flick; softly arched brows; big curly honey-brown hair as large round curl clusters with plump ringlets at the outline, brought forward and lower in phase 9 (a curly fringe over the top of the forehead, fuller temples framing the face) |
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

## Film cel pass (phase 9)

Goal: the characters belong to a playable, hand-painted animated film in golden late-afternoon light (the environment is repainted in the
same pass: a low golden sun through the storefront, 2-3 band cel light, warm light / cool violet shade, coloured ink lines).

**One key light** (`character-toon.js TOON_DIRECT / TOON_END`). Every scene light (directional, point, spot, whatever the environment
provides) is *gathered*, not shaded: its unshadowed colour, its direction weighted by its brightness, its shadow-map term. The sum becomes ONE
key per fragment (the brightness-weighted mean direction; light that arrives from opposite sides cancels and is added to the flat ambient
instead), shaded once. So a character shows **two tones** (lit / shade) with a soft but defined terminator (a slight painted wobble from a
bind-pose noise, so it sticks to the cloth), plus a **core shadow** on large cloth forms only (`ramp.z/w`): never more than three, under any
number of lights (fixes the phase-8 "more than three tones"). The shade level is held between fixed ratios of the lit level (`shadeR`:
0.5..0.64 of the lit luminance under a clear key, up to 0.8 with no clear key), so the cel contrast reads the same under a bright sun, a dim
spot or the ambient alone. Robust to whatever lights exist: no light at all gives a soft top light from the ambient.
* **Shade colour**: the local colour shifted cool / violet (`shadeCloth`, `shadeHair`; warm rose on skin, `shadeSkin`; only the hue counts,
  normalised to its luminance) and a little more saturated (`gain.w`): never grey or black.
* **Golden rim**: a warm rim on the silhouette on the key side (the low sun catching the edge), tinted golden (`gain.z`).
* **Skin**: two tones only, the terminator further round (the face more still, in one calm lit tone; it fades back to the skin terminator
  under the jaw so the head's neck and the other skin parts shade alike), a soft blush in the drawn face. Skin ignores shadow maps
  (`form.y = 0`): the jaw's and the hair's self-shadow on a neck is a coarse, jagged shape. Cloth and hair take the key's cast shadow as the
  same cel step, softened so shadow-map texels never draw a stair line.
* **Hair**: shades partly as one mass (`form.x`, a normal from a point inside the head, skinned like the real one): big painted shadow
  shapes instead of a blotch per curl; a soft painted sheen on the crown (`hair`), on the lit side only.
* **Prints** (gingham, dots) keep their pattern with a slightly soft, brushed edge.

**Line**: the inverted hull is inked **#3a2628** (the film's warm plum ink) tinted ~30 % towards a dark version of the local colour
(`createOutlineMaterial({ color, tint })`), boldest on the hair (it carries the silhouette, x1.18), thinner on the skin (x0.8) and the face
(x0.5), constant in pixels up to ~2.5 m then thinning to 55 % by ~9 m (`far`), so far characters never get a heavy line. **Contract with
the environment**: every character mesh (the merged skinned mesh, its outline, all LODs, the walkers, their outlines and contact shadows)
carries `object.userData.noInk = true`; the shop's post ink pass (`postfx.js markNoInk`) leaves them out (no double lines).

**Faces, feature animation** (`def.face`, `character-toon.js toonFace`): calmer and more grown-up than phase 8: moderately sized eyes
(lower lid arches), a simple painted iris (its colour, a darker upper part in one soft step, a thin rim, a pupil) with one clear catch-light
and a small second one, a clean upper lid line with a small flick (B) or none (the men), a hint of lower lid, a faint crease; expressive
brows, a small nose tick, a soft blush. Blink, iris tracking, visemes, smile and brow raise unchanged.
**View-aware projection**: the 2D design was projected along the head's forward axis, so at strong side angles the far eye shrank to a
sliver and the near one smeared round the cheek. It is now projected along a direction between the head's forward axis and the camera
(`face.project`, 0.42; the camera is brought into the head's bind-pose space per draw, `uCamH`), through the surface depth of the eye band
and of the mouth (`face.eyeZ`, `face.mouthZ`, written by the head builder): from the front nothing changes, turned away the features keep
their shape like a 2D animator's turnaround (they slide a few millimetres on the skin at most).

**Fixes**: customer A's hair is no longer a helmet (see the cast table); customer B's forehead is framed by the curls (`anime.frame`, the
hairline at 0.05); B's neck / chest seam: the chest part's neck column copies the head's neck colour exactly where they cross, takes the
same radial neck normals (`head-anime.js neckNormal`), sits 4 mm inside the head's neck at the top (the lo meshes never cross there), and
the cast-shadow stair line on skin is gone (see Skin). The crisp alpha (0.5) is only written on the face proper and only into a render
target (drawn straight to a canvas it let the page show through the face: a lighter neck above a darker chest in the harness).

**Poses** (`people.js applyCustomerPose`): the customers mostly face the walls, so now and then they turn to the room and the visitor sees
them in three-quarter view: A straightens a little and glances over his left shoulder towards the room (every ~17 s, ~4 s); B takes a CD
case from the shelf (a small prop in her right hand, `b.props.cd`), turns her shoulders to the room to look at it, lifts her eyes to the
room, then reaches back to the shelf (every ~22 s, ~10 s). The harness shows them with `pose=browse&t=8.5`, `pose=cd&t=10.5` / `t=13.2`.

**Golden-hour check**: the harness rig `light=golden` (a low golden sun from the storefront side, violet sky fill, warm bounce, two warm
ceiling spots; `shadow=0` turns the sun's shadow map off).

## Realism kit (phase 5-7: `scripts/characters/realism.js`, opt-in per definition)

> Superseded for faces by the anime pass: the bake helpers stay in `realism.js` (hands, hair roots and coils are still used), but the runtime
> parts (real eyes with cornea, lids and tear lines; the beard material) were removed from `character.js` / `character-core.js` in phase 8
> and are no longer described here.

* **Brows** (`def.brows.strands`): a soft base layer plus tapered strands in a herringbone. **Face tone**: `faceTone()` (redder ears / nose /
  cheeks, darker lids and crease, light-catching planes, mottling).
* **Hands** (`def.hands = { real: true, size, width, curl, spread, thumbOut, palm, nail, knuckle }`): `realHandPart()`, five fingers with three
  phalanges, joint knuckles and metacarpal ridge, finger pads, raised nails, a thumb with a thenar web, lighter palms. Rigid on the hand bone.
* **Beard** (`def.beard = { material, color, thick, moustache, relief, top, neck, tris }`): hair DENSITY, not a painted slab. `beardDensity()`
  is the density field (dense in the middle, thinning over ~1-1.5 cm at the cheek line, the sideburns and the neckline, a little patchy, a
  thin bare margin at the lips, nothing inside the mouth). `beardPart()` is a shell as thick as the density allows (~1.5 mm where dense, soft
  lumps) that sinks under the skin where the density is low, so it surfaces gradually; its vertex colour is the skin under it and the bake
  writes the density as an extra per-vertex byte (`spec.density`, read at runtime as the `density` attribute). (The phase 5-7 `beard` material that drew short hairs from it is gone: the toon look draws a tidy beard in the face shader.) `beardShadow()` puts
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
`parts=a,b`, `base=<path>`, plus `light=day` (the old daylight shop rig), `light=warm` (a neutral warm interior rig, a stand-in for the baked warm shop), `light=golden` (phase 9: low golden sun + violet sky + warm spots, `shadow=0`), `tier=low|medium|high`, `yaw=`, `bg=`, `mat=<material>:<parts|*|clothes>[:rrggbb]`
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

## Behaviour (`people.js`, the 3D characters, `?chars=3d`)

The drawn default is described in "Drawn cast and living shop" above.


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

### The drawn cast (what the visitor sees)

* **Fixed drawings.** Each character is a set of pre-drawn poses in three views (the shopkeeper: front, three-quarter, back; the regulars
  and the walk-in: front and two three-quarters; the street walkers: three-quarters and side; the other side is the same drawing mirrored). Between two views the card does
  a short paper flip; there is no continuous turn, and a pose that was not drawn in a view falls back to the nearest one.
* **Few poses, short loops.** Movement is two or three drawings per loop with dissolved in-betweens (phase 13), not frame-by-frame
  animation: walking, digging, waving or talking read as a drawn loop, and limbs never reach for an arbitrary point.
* **No lip-sync.** Talking cycles five mouth shapes over the drawing at random (with pauses); they do not follow the words. No expressions
  beyond what was drawn into each pose, plus blinking.
* **A flat card.** The figure is one billboarded quad with a slight curl: from very close or from above it reads as paper; it casts only a
  soft contact shadow; scene light is a gentle tint (no relighting of the drawing); the edges' trail (phase 18) is a small bend of the card.
* **Resolution.** The body drawings are 150-240 px/m depending on the character (half on the low tier); sharper versions exist only for
  what is seen up close (the shopkeeper's chat bust at 820 px/m, the walk-in's talking drawing at 330 px/m).
* **The shopkeeper's chores and gestures arrive late (phase 22).** They are in a second atlas fetched once the visitor has spent ~6 s in
  the shop; until then he idles and looks round the shop (nothing half drawn ever shows). On a failed fetch he simply keeps idling.
* Only verified with a software renderer (SwiftShader): no measurement on a real GPU, no fps claim.

### The rigged 3D sources (`?chars=3d`)

* Procedural, browser-rendered geometry: SDF sculpt, one vertex-colour map, no hand-authored UV textures. The anime look comes from the
  drawn face, the cel ramps and the outline over simplified sculpts; it is clearly simpler than a hand-modelled anime game character (no
  hand-painted hair cards, no per-shot face normal tweaks). Stripes and pattern edges are vertex colours, so they step slightly at close range
  on `lo`.
* Cloth is skinned, not simulated; hair does not move.
* Facial animation: blink, eye / head tracking, talking mouth shapes (cycled, not lip-synced to the text), smile, brow raise. No other
  expressions.
* One gathered key light: where two strong lights come from very different directions (e.g. a spot above and the sun from the side), the
  key is their mean, so neither light's own terminator is drawn (a painter's simplification, by design). The outline is an inverted hull:
  very thin open shells can show a dark rim, and at grazing angles a crease can show a short line.
* The drawn features are 2D shapes projected on the face partly towards the camera: in a strict profile the far eye is hidden by the nose
  bridge only approximately (no occlusion test), and the features slide a few millimetres on the skin as the camera orbits.
* Only verified with a software renderer (SwiftShader).

## Street walkers (phase 7, anime since phase 8)

Three lightweight passers-by (`defs/walker-a|b|c.js`, shared `parts-walkers.js`): original anime faces (the anime head and a bold drawn
face), chunky anime haircuts (`animeHair`), everyday 1980s/90s clothes, no logos; baked `lo` only (`def.onlyLods`), about 6.3-7k triangles
and 100-110 KB each. At runtime `src/scene/character-walkers.js` merges each into one skinned mesh with the anime uber material (+ its
outline and its shadow decal: 3 draws, only while walking by) with a procedural walk cycle tied to the distance walked and a blink every few
metres. `room.js` street life uses them on the baked shop; the old mannequins stay as the fallback.

Notes: the shopkeeper's suspender straps are meshed at 1.6 mm on both LODs (thinner voxels folded the two-sided shell and showed its dark
underside).
