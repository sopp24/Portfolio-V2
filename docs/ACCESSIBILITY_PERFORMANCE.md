# Accessibility and performance

## 1. Accessibility

### 1.1 Three ways in

| Version | Needs | How a visitor reaches it |
| --- | --- | --- |
| **3D shop** (`index.html`) | JavaScript (ES modules + import maps) and WebGL2 | Default. |
| **2D collection** (`index.html?mode=2d`, `src/ui/directory2d.js`) | JavaScript | Intro link, menu "COLLECTION 2D", the "Aller au contenu / Skip to content" skip link, the performance-floor notice, and automatically when WebGL2 is missing, when the WebGL context is lost, or when the 3D fails to start. |
| **Text version** (`texte.html` FR, `text.html` EN) | Nothing: no JavaScript, no WebGL | The first Tab stop of `index.html` ("Version texte / Text version" skip link, visible on focus), the intro link next to the 2D one, the menu ("VERSION TEXTE"), the 2D collection header and footer, the 2D notice shown without WebGL / after a context loss / after a 3D failure, the performance-floor notice, the `<noscript>` block, the boot fallback (below) and the crawlable summary block. Links follow the interface language (`a[data-text-version]`, updated by `applyTranslations()`). |

### 1.2 The text version

- **Generated, never hand-edited.** `scripts/sync-static.mjs` writes `texte.html` and `text.html` from `src/data` (with the shared labels of `src/core/i18n.js` through its pure `translate()`; wording used only by these pages lives in the script's `TEXT` table). `npm run sync` regenerates them; `npm run check` fails when they are out of date; `tests/text.test.mjs` checks content, structure and links. Edit the data, then run `npm run sync`.
- **Content.** Profile and availability (with the pending degree title / institution and the exact availability date flagged), skills, background (flagged "to be confirmed", as in the About sheet); every project grouped by its main bin with all the fields the data holds (year or "to be confirmed", all categories, context, challenge, role, work, skills, tools / collaborators / outcome / links when present, the "details pending" note); the 8 SOPP Agents applications with links to the app and its repository; music (practices, releases with their confirmation state, the historical figures flagged as being verified); résumé and contact (only confirmed links; the CV and e-mail lines say they are pending while the data has none). Nothing is completed or invented.
- **Structure.** `lang` on `<html>` and on the other-language link, one `h1`, logical `h2`→`h4`, landmarks (`header`, `nav` with an in-page table of contents, `main`, `footer`), lists and definition lists, a visible skip link, "back to contents" links, descriptive link texts ("Open Veille hebdomadaire", "Veille hebdomadaire GitHub repository"), and a visible ↗ plus a spoken "(another site)" on links to other sites. Nothing opens a new window. `canonical` + `hreflang` pair, listed in `sitemap.xml`, published by `.github/workflows/pages.yml`.
- **Styling** (`styles/text.css`, self-contained): v2 palette and fonts with system fallbacks (readable when the fonts fail), every text pair ≥ 4.5:1 (most ≥ 7:1; measured on rendered pixels, light and dark), a two-colour focus ring, ≤ 44 rem measure, no horizontal scroll at 320 px, single column that reflows at 200–400 % zoom, `prefers-color-scheme: dark`, smooth scrolling only without `prefers-reduced-motion`, `forced-colors` borders, and a print stylesheet (no navigation, URLs printed after external links, no shadows).

### 1.3 When the app cannot start

- **JavaScript off:** the `<noscript>` block at the top of `<body>` links to both text pages, the static summary is shown, and the "Version texte" skip link stays usable.
- **Module script cannot run** (no ES modules or import maps, a module that fails to load or parse): `src/main.js` sets `<html data-boot>` as soon as it runs; a small classic inline script (no inline event-handler attributes) checks it after `load` and otherwise adds `boot-failed`, which reveals `#boot-fallback` (a heading and links to both text pages) and the static summary instead of an endless loading screen. If a Content-Security-Policy is added later, this inline script needs its hash (or a nonce) in `script-src`.
- **`boot()` throws:** `main.js` adds `boot-failed` and puts the summary links back in the Tab order.

### 1.4 Performance-floor notice (contract with `src/scene/world.js`)

The world emits `perf-floor` (`{ tier, ratio, frameMs }`) at most once per session when even the lowest tier at its minimum resolution stays under ~30 fps. `src/app.js` listens and `src/ui/perf-notice.js` shows a polite notice: `role="status"` region that exists empty in the DOM (so it is announced when it fills), no focus move, reachable right after the MENU button in the Tab order, buttons "COLLECTION 2D", "VERSION TEXTE", "RESTER EN 3D" (Esc also dismisses it; focus then returns to the MENU button). It never switches mode by itself, shows once per session, and is not shown when the 2D collection is already open. With `?debug=1`, `window.__store.perfFloor()` simulates the event (used by `npm run a11y`).

### 1.5 In the app

| Topic | What exists |
| --- | --- |
| **2D alternative** | `src/ui/directory2d.js`: the full collection (6 categories, 10 projects, 8 applications, about, contact, CV) as normal HTML with filters. It is not a bare list: it keeps categories, sleeves and detail sheets. Its status note is a live region only when the collection opens (not on every filter or language re-render). |
| **Keyboard** | Desktop walking (`src/controls/walk.js`, default on desktop, see §1.8): arrow up / down walk, arrow left / right turn, `W A S D` (`Z Q S D` on AZERTY, same physical keys) move, Page Up / Page Down look up / down, `Home` levels the view, Shift walks faster, `E` (or Enter with nothing focused) uses what the crosshair aims at. Fixed view (`src/controls/look.js`, touch and the "Vue fixe" option): arrow keys look around, `+` / `-` zoom, and "Parcourir la boutique au clavier" (phase 21, §1.9) goes from object to object. Both ignore keys while typing in inputs, inside panels / dialogs / the menu / the 2D collection, and with Ctrl/Alt/Meta. Esc opens the menu in the store. Menu and chat keep the focus inside while open, Esc closes them and focus returns to what opened them; the 2D project / About / CV / Contact sheets are native modal dialogs (Esc, focus restored to the sleeve or button). The liner sheet is a non-modal panel: closing it returns focus to the dock button. Held record: flip / open / details / put back are real buttons in the record dock (phase 14: taken with the keyboard, the focus moves to the dock's first button; `F` flip, `O` open / close, `D` read the notes, `R` or Esc put it back, Enter / Space walk through front -> back -> open -> closed; when it is back in its slot the focus returns to what took it). A `role=status` line announces each step (taken, back side, open, closed, put back). Under prefers-reduced-motion every step is instant. Touch: swipe to turn, tap the record to open, pinch to zoom. |
| **Focus** | `:focus-visible` ring (ink + sun) everywhere; the 2D scroll container has `scroll-padding` so a focused element never sits under its sticky bar (WCAG 2.4.11); while the 2D collection covers the store, every other layer is `inert` (no hidden focus stop under it); the intro only takes the focus for its main button if the visitor has not already focused something (e.g. the skip link during loading). |
| **Reduced motion** | `prefers-reduced-motion` is read by `quality.js` and `world.js`: camera sway and exterior drift off, intro/outro and record flights shortened to ~0.35–0.6 s; CSS animations and transitions are cut to ~0 and the intro ticker stops. |
| **Skipping the intro** | While the opening sequence plays (first visit, no reduced motion), a "Passer l'intro / Skip intro" button takes the focus; it, Esc, Enter or Space switch the lights and doors on at once and cut the dolly to its last ~0.7 s. A returning visitor is offered "Ce n’est pas ta première visite ? Va directement aux projets." (local flag, no account). |
| **No forced sound** | Nothing plays before an explicit choice ("enter with / without sound"); no `AudioContext` and no YouTube request before it; SFX, ambience and music have separate switches; the music can be disabled completely (`music.disable()` destroys the player). Phase 19: play / pause, music volume and mute, general volume, "Mute" (settings kept) and "Sound off" (everything stopped), the same in the menu and on the radio card, all buttons / checkboxes / ranges with names (toggles with `aria-pressed`), 44 px targets on touch; the settings are remembered (`store.sound`) but a new visit always starts silent; a music failure is said in words on the radio card (a live region) with a retry. See `src/audio/README.md`. |
| **Touch** | Drag, pinch, tap; gyro is opt-in with permission and a real-sensor check; the 3D can be left for the 2D version at any time. |
| **Controls always discoverable** | Recenter, language switch, "show interactive objects" (hints markers) and close/return controls live in the menu / dock; hints are off by default to preserve realism. |
| **Contrast / text** | In-scene text is generated at readable sizes (liner notes auto-fit between ~15–27 px in a 1024 px texture) and the full details are also provided as HTML panels, where WCAG contrast applies. Text over the 3D scene (intro links, performance notice) was measured on rendered pixels (≥ 5.2:1). Provisional / unconfirmed information is labelled. |
| **Links to other sites** | In the app they open a new tab: the ↗ icon is the visual cue and a visually hidden "(nouvel onglet / new tab)" (plus the application name on the 2D cards) is spoken. |
| **Skip links / landmarks / alt** | `index.html` starts with a `nav` of two skip links ("Version texte", then "Aller au contenu" → the 2D collection), landmarks, an accessible name on the canvas, and text alternatives for sleeves in the directory. |
| **Language** | `lang` follows the selected language; FR/EN complete (brief §14). |

### 1.6 Automated audit: `npm run a11y`

`scripts/a11y.mjs` drives Chromium with Playwright and runs `axe-core` (pinned devDependency) with the WCAG 2.0 / 2.1 / 2.2 A + AA and best-practice rules. It serves nothing: start `npm run dev` first. Playwright is not a dependency of the project (install it globally if needed: `npm i -g playwright && npx playwright install chromium`). It is **not** part of `npm test` nor of CI (no browser there).

```bash
npm run dev                               # terminal 1
npm run a11y                              # terminal 2: everything (about 2–3 min on a software renderer)
npm run a11y -- --skip-3d                 # only what needs no WebGL (about 10 s)
npm run a11y -- --only=text-fr,2d-en --verbose --json=a11y.json
```

Scenarios: `text-fr`, `text-en`, `2d-fr` (desktop), `2d-en` (390 px phone), `2d-sheet-fr` (project sheet dialog), `2d-about-en` (About dialog), `nowebgl-fr` (WebGL removed: automatic 2D + notice), then one 3D page at `?quality=low&debug=1` with reduced motion: `intro-fr`, `intro-en`, `menu-fr` (menu open), `chat-fr` (shopkeeper chat), `sheet-3d-fr` (record in hand + liner sheet), `perf-notice-fr` (simulated event), `notes-phone-fr` / `notes-back-fr` (phone notes and the way back), `keynav-fr` (fixed view: Tab reaches "Parcourir la boutique au clavier", the card takes the focus and announces, → moves) and `keynav-en` (Enter pulls the focused record out, putting it back returns the focus to the card, the card follows a language switch, Esc leaves without opening the menu). It prints violations by impact (with the failing selectors) and the rules axe could not decide ("needs review"), and exits 1 on any serious or critical violation or a page that fails to load. A 3D step that cannot be reached in time is reported as "not reached" (fails only with `--strict`; raise `--timeout-3d=<s>` on slow machines).

Results in this environment (headless Chromium, SwiftShader):

| | critical | serious | moderate | minor |
| --- | --- | --- | --- | --- |
| Before this pass (11 scenarios audited, text pages absent) | 0 | 0 | 0 | 1 (`aria-allowed-role`: the menu was a `<header role="dialog">`) |
| After (13 scenarios) | 0 | 0 | 0 | 0 |
| Phase 21 (17 scenarios, keyboard browsing included) | 0 | 0 | 0 | 0 |

Also fixed from the "needs review" list: `aria-label` on the chat suggestions `div` without a role (now `role="group"`). What stays "needs review" is `color-contrast` where text sits on gradients, translucent glass or the canvas: axe cannot compute those. The relevant nodes (text pages in light and dark, 2D links and notes, intro links, performance notice) were measured instead on rendered pixels with the text hidden: all ≥ 4.5:1, most ≥ 7:1.

### 1.7 Keyboard and screen-reader pass

Done with Playwright keyboard driving and by reading the markup, **not** with a real screen reader (none is available in this environment): tab order and visible focus on the text pages and in the 2D collection; first Tab stop = text-version skip link; menu and chat trap the focus, Esc closes them and restores it; native dialogs in 2D trap, close on Esc and restore focus; nothing focusable under the 2D overlay; the performance notice does not steal focus; live regions (`#toast`, chat log, 2D note, performance notice, loading) are polite and fire only on real changes.

Still to verify by a person: NVDA + Firefox/Chrome, JAWS, VoiceOver on macOS and iOS, TalkBack (reading order of the text pages, announcement of the performance notice and of the 2D note, dialogs), Windows High Contrast, real browser zoom at 200–400 % on the app (the text pages were checked at 320 px and at the 640 px equivalent of 200 %), and the screen-reader behaviour of the 3D scene itself (a canvas is opaque to assistive tech: the 2D collection and the text version are the accessible paths).

### 1.8 Navigation: walking (desktop) and the fixed view

| | Desktop (fine pointer, keyboard) | Touch devices |
| --- | --- | --- |
| Default | **Walking** (`src/controls/walk.js`) | **Fixed view** (`src/controls/look.js`), unchanged |
| Switch | Menu → Vue → "Se balader / Vue fixe" (`aria-pressed` buttons, stored in `localStorage` `store.nav`) | not offered |

- **Detection.** `src/app.js` walks only when `matchMedia("(pointer: fine)")` matches and `(pointer: coarse)` does not (and `isTouchDevice()` is false). A keyboard cannot be detected; a desktop visitor without one keeps the mouse (hover + click work as before) and the fixed view in the menu.
- **Keyboard-only visitors** can do everything without a mouse: arrow keys walk and turn, Page Up / Page Down tilt the view toward the crates, `E` (or Enter when no control has the focus) uses the object under the centre crosshair, exactly like a click (present a record, open an app case, talk to the shopkeeper, CV, contact cards, about plaque, cat, turntable). The crosshair widens into a ring and the hover label names the object and the action. The Tab order is unchanged: skip links ("Version texte", "Aller au contenu" → 2D collection) first, the MENU button, then whatever panel is open; the canvas takes no focus (keys reach the shop while the focus is on the page body or the MENU button). The 2D collection and the text version stay the complete accessible paths.
- **Pointer lock.** A click on empty floor / walls engages mouse look (the cursor disappears, the crosshair picks; a click or `E` uses the object). `Esc` releases it, and the same press opens the menu as in the fixed view (the browser keeps that key press for itself; `walk.js` reports the unlock and the menu ignores an Esc arriving within 300 ms of opening). A prompt "[CLIC] Regarder à la souris" appears under the crosshair while the lock is off, then fades.
- **Pauses.** Walking pauses and the lock is released while a record or app case is in hand, or the menu, the chat, the liner sheet, an info dialog or the 2D collection is open (one `MutationObserver` on those layers in `app.js` → `world.setWalkSuspended`). Closing resumes; a closing click re-engages mouse look if it was on (Esc does not count as a user gesture, so after Esc the prompt shows instead).
- **Motion.** Speed 1.45 m/s (Shift 2.6 m/s) with eased acceleration (~0.35 s) and deceleration; a very subtle head-bob (≈ 1 cm) that is **off with `prefers-reduced-motion`**, which also shortens the programmatic glides (chat, recenter) to ~0.45 s. No camera bank, no idle sway while walking.
- **Collisions.** The visitor is a 0.25 m circle against the 2D boxes of `world.getColliders()` (the baked shop), or the floor-plan footprints of `src/scene/layout.js` when those are missing, plus the staff side of the counter and the two decorative customers. It slides along walls, cannot leave the room or cross the counter. The logic is pure (`src/controls/walk-core.js`) and tested by `tests/walk.test.mjs`.
- **Shopkeeper chat.** Opening the chat while walking glides the visitor to a spot in front of the counter when the straight way there is free, otherwise frames the shopkeeper from where they stand (the zoom is rescaled by distance); closing the chat glides back to where they were.
- **Verified** (Playwright, headless Chromium, SwiftShader; frames driven by hand because the software renderer runs at ~3 fps): keys, Shift, turning, collisions (island, counter, walls, storefront) with the baked colliders, crosshair hover and `E`, record hand / put back pauses and resumes, click-to-lock, Esc → menu, chat glide and restore, the mode switch and its stored preference, and a touch device (Pixel 7 emulation) keeping the fixed view with no walking UI. Headless Chromium reports no `movementX` under pointer lock, so mouse look was checked with synthetic movement events. **Not verified:** a real screen reader, real hardware frame rates, Firefox / Safari pointer-lock behaviour.

### 1.9 Keyboard browsing of the shop in the fixed view (phase 21)

In the fixed view (touch devices, and the "Vue fixe" option on desktop) the objects were reachable only by pointing. Now:

- **Entry point.** A skip-style button, **"Parcourir la boutique au clavier" / "Browse the shop by keyboard"** (`#keynav-start`), sits in the Tab order right after the two skip links and before MENU; it shows at the top of the screen when it has the focus, and the fixed view's keycap legend names it (`[TAB] Parcourir au clavier`). The canvas is still not a tab stop (since phase 22 it has `tabindex="-1"`: a close that would drop the focus on the page lands it there, §1.10); nothing else in the Tab order moved. It is not offered while walking (the crosshair and `E` do that job there).
- **The card** (`#keynav`, `tabindex=-1`, a named group described by its key help) takes the focus: area · position ("Les bacs de projets · 2 sur 33"), the object's name, "Entrée : <what it does>" (the same wording as the hover label), and the keys. `←` / `→` next / previous object, `↑` / `↓` next / previous area, `Home` / `End`, `Enter` / `Space` act, `Esc` leave.
- **Reading order.** `src/scene/keynav-core.js` (pure, `tests/keynav.test.mjs`): areas in a fixed order (the shopkeeper; the project crates; the About shelf with Adam's own records; the apps rack; around the counter: register, notebook, CV folder, personal stereo, photo, turntable, contact cards, cat, tape; the posters), and inside an area left to right as seen from the view's home direction, so the order never depends on where the visitor happens to look. The walking customers are not in the list.
- **In the scene.** The focused object gets its hover reaction and a sun-yellow ring on an ink edge drawn over the scene (`interaction.js` `keyNav`), sized to the object and never under ~6 % of the view; the camera turns to it (`look.js` frames it through a `sidea:frame` event on the canvas), **at once with `prefers-reduced-motion`** (no glide). Pointer picking pauses while the keyboard holds the focus.
- **Acting.** Enter does exactly what a click does (pull the record out, open the app case, talk to the shopkeeper, the About / CV / contact / poster panels, the stories, the turntable). Each of those hands the focus back to its opener when it closes, so the visitor lands on the card again and goes on from the same object.
- **Leaving.** `Esc` hides the card, recentres the view and gives the focus back to the button (the Esc does not also open the menu). `Tab` / `Shift+Tab` simply leave the card (no focus trap): browsing ends where it is and the view stays.
- **Announcements.** A polite live region (`#keynav-live`) reads "<name>. Entrée : <action>. <area>, <n> sur <total>." on every move, and "Navigation au clavier terminée." on leaving; FR / EN follow the language switch, even with the card open.
- **Verified** (Playwright, SwiftShader): desktop FR, desktop EN with reduced motion (instant turn checked on the camera), phone FR: 15–16 checks each, 0 console errors; `npm run a11y` `keynav-fr` / `keynav-en` with axe 0 / 0 / 0 / 0. **Not verified:** a real screen reader.

### 1.10 Monkey test of every interaction (phase 22)

A seeded Playwright fuzzer (`scripts/fuzz.cjs`, with the dev server running: `NODE_PATH=$(npm root -g) node scripts/fuzz.cjs <seed>
<desktop|phone> <fr|en> <low|medium> [seconds]`, `FUZZ_RAPID=1` for bursts; exit code 1 on a failed invariant) fires random but plausible input for several minutes: clicks and taps on records, bins, the shopkeeper, the
customers and the story objects (double clicks too); `E`, `Esc`, `Enter`, `Tab`, `Shift+Tab`, the arrows, `F` / `O` / `D` / `R`, `Home` /
`End`; the dock and the notes' buttons; keyboard browsing (enter, moves, act); the chat opened from the menu or the scene, questions,
chips, closed with its button or `Esc`; the menu and its items (language, sound switches, hints, walk / fixed, the 2D collection, leave
the shop); drags, wheel, the phone's zoom / recentre buttons; window resizes and phone rotations. The menu's items are only pressed
through the open menu, as a visitor would. The action sequence depends on the seed only (each step's own draws come from a per-step
generator), the timing of the software renderer aside.

After every step: no console error, the dock's title present when it is shown. After each close of a panel that had the focus, and every
6–12 steps (a quiet pause, the framings' holds waited out): the dock or the notes shown exactly when a record is in hand; no notes
without a record; no record stuck on its way back; no `inert` / `aria-hidden` left on the shop without the 2D view; the menu button
there; the keyboard card not left "away" with nothing open; in the fixed view with nothing open, no camera framing held and no hero zoom;
the shopkeeper not talking, greeting or attending with no chat open; the frame counter still moving; and, after a close, the focus not
on `<body>`.

Runs (desktop 1280×720, phone 390×844 touch; ~200–300 s each): seeds 1, 11–14 (first pass), 101–108 (the eight device × language ×
tier pairs), 201–204 (bursts). Bugs found and fixed (regressions: `tests/fuzz.test.mjs`, plus the browser probe `regress.cjs`):

| Bug (seed) | Before | After |
| --- | --- | --- |
| Leaving the shop from the menu with nothing in hand (seed 1) | `TypeError` in `record-dock.js` (the screen-reader line read the title of a record that was not there): `leaveStore` stopped halfway, the HUD hidden and the shop never closed, the intro never came back | `dockAnnouncements()` (pure) says nothing for nothing; back at the intro, no error |
| A panel opened from the 3D view with the pointer (About board, a story, the chat), closed by a click on the dialog's backdrop or with its opener gone (seeds 1, 14) | the focus fell on `<body>`: the next `Tab` restarted from the skip links, a borrowed keyboard card stayed "away" | `src/ui/focus-landing.js`: two frames after a close, a focus left on `<body>` goes back into a panel still open, else to the keyboard card it was borrowed from, else to the shop's canvas (`tabindex="-1"`, not a tab stop); never while walking with the pointer locked or in the 2D view |
| The opening's greeting skipped after the wave began (`Esc` / `Enter` / the skip button), or the shop left mid-wave (seed 203, bursts) | the scene's greeting flag lost its "greet-end" cue and stayed on: the shopkeeper waved for ever and, busy, never went back to his chores (probe `greet.cjs`: still `wave1`, eased greeting 1, seven frame-seconds later) | `greetGate()` (`behavior-core.js`, used by `people.js`): a greeting flag held on past 5 s is ignored until it drops (the real ones last 2–2.2 s, ~4.4 s when two overlap); probe: greeting 0, back to `idle`. (The flag itself lives in `world.js`; a fix at the source is proposed to its owner.) |

Not bugs (the invariant was made exact instead): a framing's hold is counted in frame time with the frame step clamped, so at a software
renderer's few fps the About framing (6 s) lasts far longer in wall time; the scene pauses under the 2D view, so the shopkeeper's eased
"talking" waits there and settles when it closes; on a phone the notes (a bottom sheet) take the dock's place; following the text
version's link leaves the page (the fuzzer comes back and enters again).

#### Phase 23: walking, the 2D collection, the text version (fuzzer v2)

**Running it.** `npm run fuzz` (with `npm run dev` in another terminal) is one short run: seed 1, desktop, FR, low, **60 s**. The full
form is `npm run fuzz -- <seed> <desktop|phone> <fr|en> <low|medium> [seconds]`; `FUZZ_NAV=walk|fixed` fixes the desktop's starting way
of getting around (else the seed picks it), `FUZZ_RAPID=1` gives bursts, `FUZZ_OUT=dir` says where the step log goes. Playwright is
found as for `npm run a11y` (the project's, else the global one); without a server on `PORT` (default 8080) it stops at once. Exit code
1 on a failed invariant, 2 when it cannot run.

**New actions.** Walking (desktop): movement keys held for 0.15–1.6 s (WASD, ZQSD, the arrows, with Shift), sometimes with `Esc`, the
chat, a record or the menu pressed while they are held; a click on the scene (takes the pointer lock); mouse look under the lock
(synthetic `movementX/Y`); `E` / Enter at the crosshair. The 2D collection: the category filter (not under an open sheet, which a
visitor cannot reach), a sleeve or the About / contact / CV buttons opened and closed (`Esc`, the close button, or left open), the
collection's FR / EN switch. The text version: followed from the menu or the collection, then back by its own links, to the 3D shop or
to the 2D page and from there into the shop ("enter the 3D shop" reloads without the fuzzer's query; the fuzzer adds it back).

**New invariants.** After every step: the camera's position, rotation and field of view finite; the walk state finite; walking, the
visitor's circle inside the room and out of every collider. After each close and quiet pause: no pointer lock while a panel is open
(record, chat, menu, sheet, notes, 2D); the crosshair shown exactly when the walk state says the centre aims and nothing blocks it, never
in the fixed view.

Runs (200 s each, desktop 1280×720, phone 390×844 touch): seeds 601–608 (the eight device × language × tier pairs; the desktop runs
started walking but one, 608 in bursts), then, with the fixes, 611–618 (the eight pairs again: three desktop runs walking, one fixed,
one in bursts) and 601 again: **0 invariant failures, 0 console errors** in all ten; `npm run fuzz` (seed 1, 60 s): 0. Bugs found and
fixed:

| Bug (seed) | Before | After |
| --- | --- | --- |
| The 2D collection re-rendered under an open sheet (its opener replaced), then the sheet closed (seed 11) | Chrome kept the focus on the closed dialog's (invisible) close button, then dropped it on `<body>`: the next `Tab` restarted from the skip links | `directory2d.js` gives the sleeves and the About / contact / CV buttons a key (`data-focus-key`) and remembers the last one opened; a re-render keeps the focus on a sleeve by its key; `focus-landing.js` treats a focus left in a closed dialog as dropped and, in the 2D view (the shop behind it or `?mode=2d` alone), after a sheet closes, lands it on the opener's re-rendered twin, else the collection's title (`tabindex="-1"`). Not after a click on the page's text. Test: `tests/fuzz.test.mjs` (`focusLanding`, `twoDTarget`); probe `d2rerender.cjs` |
| "The shopkeeper" in the About / CV sheet opened over the 2D collection (found while tracing seed 601) | the sheet closed and the chat opened under the collection (z-index below it, inert): nothing seen, the chat left open in the shop | Over the 2D collection those sheets do not offer the shopkeeper; the CV sheet says "open the About sheet" instead of "ask the shopkeeper" (`panels.js shopkeeperOffered`, i18n `cv.askAbout`). Test: `tests/fuzz.test.mjs`; probe `d2ask.cjs` |

Not bugs (the fuzzer was made exact): a random click that followed a link (the text version) made the next snapshot fail (the page was
gone); the way out of the shop is a camera move counted in frame time, longer than the settle pause at medium on a software renderer
(the fuzzer now waits for the intro, up to a minute, and enters again); entering the shop again starts with the focus on `<body>`, as a
new page does (not a "close"); `selectOption` changed the 2D filter under a modal sheet, which a visitor cannot do; a double click on a
sheet's backdrop (seed 601, step 115): the first click closes the sheet and the focus goes back to its sleeve, the second lands on the
page's own background and the browser puts the focus on `<body>` (the next Tab goes on from that point), as on any page (the fuzzer counts
such presses on nothing focusable and leaves those closes alone).

#### Brief §19 requirements

| §19 requirement | Where it stands |
| --- | --- |
| 2D alternative | The 2D collection (`#mode-2d`, skip link "Aller au contenu", menu, intro, automatic without WebGL) and the text version (`texte.html` / `text.html`, no JavaScript). |
| Keyboard navigation where possible | Walking: arrows / WASD, `E`. Fixed view: arrows look, `+`/`-` zoom, and keyboard browsing of every object (§1.9). Record in hand: dock buttons + `F` / `O` / `D` / `R`. Menu, chat, panels, dialogs: Tab, Esc, focus restored. |
| Sufficient contrast | axe: 0 contrast violations in 17 scenarios; text over gradients / the canvas measured on rendered pixels (≥ 4.5:1). The keyboard ring is sun on ink, readable on the walls and the crates. |
| Readable text | HTML panels for every detail (liner notes, About, CV, contact); in-scene text auto-fitted; the keyboard card uses the hover label's type scale. |
| Text alternatives | Canvas accessible name (now naming keyboard browsing too), sleeve alternatives in 2D, live regions for the record steps, the customers' lines, the keyboard focus, the radio's state. |
| Clearly identifiable controls | Named buttons with visible focus; the keycap legend per way of getting around (now with `[TAB]` in the fixed view); hover label and keyboard card say what an object does before it is used. |
| Reduced motion | Shorter flights and glides, no sway or bank, CSS animations off; keyboard browsing turns the view instantly. |
| Turning the music off | Separate music switch, "Mute" and "Sound off" in the menu and on the radio card; nothing plays before the visitor's choice. |
| Accessible phone controls | Recenter / zoom buttons (44 px), drag / pinch / tap, a first tap lifts a sleeve and names it, the 2D collection one tap away. |
| Look around | Mouse / drag / arrows (fixed), mouse look + keys (walking); first-visit tips. |
| Back to the starting position | Menu → RECENTRER, the phone's recenter button, `Esc` in keyboard browsing. |
| Select a record · see a project | Click / tap (twice on touch) / `E` / Enter in keyboard browsing; then the dock's "Lire les notes" or `D`. |
| Close a presentation | Dock "Remettre dans le bac" / `R` / `Esc`; the notes' close button; Esc on every panel and dialog. |
| Use the AI assistant | The shopkeeper (click, `E`, keyboard browsing: first object), menu → LE DISQUAIRE; works offline in catalogue mode. |
| Change language | Intro and menu FR / EN switches; everything open (record, notes, chat, keyboard card) re-renders in place. |

## 2. Performance

The 60 fps budget, the per-tier counts (before/after phase 2), the governor and how to measure on real hardware are in
**[`docs/PERFORMANCE.md`](PERFORMANCE.md)**. Summary:

### Tiers (`src/scene/quality.js`)

| | `high` | `medium` | `low` |
| --- | --- | --- | --- |
| Selected when | discrete GPU (also Apple Pro/Max/Ultra) on a desktop/laptop with a fine pointer | integrated / entry-level GPU: Intel (not Arc), AMD APU, Apple M-series base chip or unnamed "Apple GPU", NVIDIA MX; or ≤ 4 cores / ≤ 4 GB | software rendering; phones and small screens (medium on high-end non-integrated) |
| Lights per lit pixel | 23 | 9 | 6 |
| Procedural texture size | 1024 | 1024 | 512 |
| Sleeve cover size | 1024 | 768 | 512 |
| Sun shadow map (updated every Nth frame) | 2048² (2) | 1024² (2) | 1024² (3) |
| Pixel-ratio cap (dynamic resolution floor 0.6) | 2 | 1.5 | 1.25 |
| Anti-aliasing | 4× MSAA | temporal AA while the camera is still, FXAA-lite while it moves | FXAA-lite in the grade pass |
| Floor reflections | planar mirror | box-projected room probe (one capture after arrival) | none |
| GTAO ambient occlusion, planar floor reflection | yes | no | no |
| Bloom | full resolution | half resolution | no |
| Depth of field while holding a record | yes | no | no |
| Drawn cast (sprite sheets) | full size, + the chat close-up sheet | full size, + the chat close-up sheet | half size (`*.low.*`) |
| Sunbeams through the shopfront, dust motes | yes, 420 | yes, 300 | no beams, 90 motes |
| Anisotropy | 8 | 4 | 2 |

Override: `?quality=high|medium|low`, or the menu ("Qualité 3D", stored in localStorage). The adaptive governor (`src/scene/governor.js`)
aims at 60 fps: dynamic resolution first, then the tier (never up); on the lowest tier at the floor it emits `perf-floor` once and the app
offers the 2D and text versions (section 1.4). Automatic step-downs are not stored.

Structural budget: static props merged per material, filler records instanced, light shafts in one mesh, record interiors drawn only while
held, character parts merged per material, shared atlases for decor/posters/stickers, lazy liner-note textures (generated on idle, per
language), render loop paused when the tab is hidden, picking throttled to pointer movement / 8 Hz.

### Targets (goals, not results)

| Device class | Target |
| --- | --- |
| Average laptop (integrated GPU), `medium` | **60 fps** at native resolution, the governor lowering the resolution if needed |
| Recent desktop or laptop with a discrete GPU, `high` | 60 fps at 1080p |
| Mid-range phone, `low` | ≥ 30 fps, first interactive frame < 8 s on 4G |
| Payload (first visit, measured, decoded bytes) | low ≤ 3.95 MB (3.77 MB at phase 21), medium ≤ 4.6 MB; breakdown and method in `docs/PERFORMANCE.md` |

### Honest measurement status

- **Measured here:** only that the scene builds and renders without console errors in headless Chromium on a **software renderer (SwiftShader)**; first load took ≈ 7 s there (texture/artwork generation is CPU work, and software GL compiles shaders slowly) — not representative of GPUs. Draw-call/triangle counts come from `renderer.info` in the same environment.
- **Not measured:** frame rate or GPU memory on any real GPU, any phone, thermal behaviour, battery, load on slow networks, the effect of the governor in the field. **No fps claim is made anywhere in this repository.**

### Manual test protocol

1. Devices: a recent desktop (Chrome + Firefox + Safari), one older laptop with integrated graphics, one mid-range Android phone, one iPhone (iOS Safari: gyro permission and audio unlock).
2. For each: load the deployed URL cold (DevTools Network "Fast 3G" once, then normal), note time to the "open" button and to the first interactive frame.
3. Force each tier with `?quality=high`, `?quality=medium`, `?quality=low`; look around for 60 s, open and flip 3 records, open the shopkeeper chat. Record fps from DevTools Performance (or the browser's FPS meter) and watch for hitching when a record is opened (detail textures) and when the language is switched.
4. Or run the probe on the device: `npm run dev`, then `HEADED=1 npm run perf` (frame rate per tier and view, see `docs/PERFORMANCE.md`).
   Read renderer statistics: the test harness `tests/visual/harness.html` exposes `window.__world`, so `__world.stats()` returns `{ calls, triangles, textures, geometries, ratio, tier }` (note `calls` counts the composer's passes in the last pass only; use the Spector.js extension for a full capture). The main application exposes the same object only if a debug flag was implemented in `src/app.js` — at the time of writing, check `grep -n debug src/app.js`; if absent, use the harness page for statistics.
5. Check the governor: throttle the CPU (DevTools 6× slowdown) and confirm the tier steps down and the visual remains acceptable.
6. Reduced motion: enable the OS setting and confirm no camera drift and short transitions.
7. Context loss: in Chrome run `__world._debug.renderer.getContext().getExtension('WEBGL_lose_context').loseContext()` in the harness and confirm the `context-lost` event (the app must show the 2D collection).
8. Console: no errors or unhandled rejections during all of the above.

### Capturing visual regressions

The harness plus Playwright (`require('playwright')`, Chromium with `--use-angle=swiftshader --enable-unsafe-swiftshader`) was used to take screenshots (`http://localhost:8080/tests/visual/harness.html?quality=medium&capture=1`, then `window.__world.openStore({instant:true})` and `window.__world._debug.look.setPose(yaw, pitch, fov)`). This verifies composition and errors, not speed.
