# Delivery: Adam Soppelsa — Projects Store

The handover document. For each part of the brief's closing sections (§24 to §29): what was asked, its status, and the evidence (a
file, a test, a check or a measured run). The last section lists exactly what the owner still has to provide and where it goes.

Evidence was gathered on the final state of phase 23 (December 2026) in headless Chromium on a software renderer (SwiftShader),
through the dev server. "Headless" results say nothing about frame rate on real hardware, real phones, screen readers or listening.

**Status words.**
- **done**: implemented and verified (how is named).
- **done (headless)**: verified in headless Chromium only; a real-device pass is still worth doing.
- **configuration**: works once a service is configured (the AI Worker).
- **external**: needs an external account or service.
- **owner**: waiting for information or files from the owner.
- **not feasible**: not possible as asked under current conditions (the reason is given).

**Owner decision that overrides the brief.** The owner asked for walking on desktop (ZQSD / WASD, mouse look, collisions), and the
fixed view on touch devices, or by choice in the menu ("Vue fixe"). This replaces the brief's "fixed camera, no movement" wherever it
appears: §24 phase 3, rule 5 of §26, and criteria 4 and 7 of §28.

**The checks named below.**
- `npm test`: node:test suite, 187 tests, 0 failures.
- `npm run check`: syntax, content schema, paths, secrets, sizes, trackers, CSP, three.js exports, generated files.
- `npm run a11y`: axe-core on 17 views (text pages, 2D, no-WebGL, intro, menu, chat, record sheet, phone notes, keyboard browsing; FR and EN): 0 violations.
- UI tours (desktop medium 1280×720 FR and EN, phone low 390×844): intro, entering, picking, flipping, opening and returning a
  record, the menu, About, CV, Contact, the chat and the 2D collection, with no console error.
- The walk test (`walk.cjs`) on each tier.
- The sound opt-in test (desktop and phone).
- The language-switch test (FR → EN with a record in hand).
- The load runs (each tier, procedural shop, 2D, phone; console errors and CSP refusals counted).
- The fault-injection runs: missing GLB, missing lightmap, missing JSON, offline, hidden tab, rotation.
- The CSP probe (violations counted on every path, with the YouTube API stubbed in the shape of the real one).
- Byte counts and Lighthouse.

## §24 Development order

The ten phases of §24 are covered. The project was built in iterations (phases 1–21 of this repository), and each is documented
where it landed (`docs/ART_DIRECTION.md`, `docs/PERFORMANCE.md`, `docs/CHARACTERS.md`, `docs/ARCHITECTURE.md` §10–§12).

| Brief phase | Status | Where |
| --- | --- | --- |
| 1 Analysis and design (references, old portfolio, art direction, architecture, data, deploy constraints) | done | `docs/ART_DIRECTION.md`, `docs/ARCHITECTURE.md` §1–§3; the projects come from the previous portfolio (`src/data/projects.js`) |
| 2 3D environment (shop, walls / floor / ceiling, shelves, central island, counter, decor, characters, lighting, textures, identity) | done | the baked shop (`scripts/blender/`, `assets/shop/`), `src/scene/*`, the drawn cast (`docs/CHARACTERS.md`) |
| 3 Camera and navigation (mouse, touch, gyroscope, limits, inertia, zoom, re-centre, Esc, mobile) | done, with the owner's walking decision | `src/controls/look.js` (fixed view, touch, gyroscope), `walk.js` (desktop); walk test |
| 4 Vinyls and collection (record, sleeves, discs, labels, bins, categories, extract, close-up, flip, open, contents, put back) | done | `src/scene/records.js`, `record-core.js`, `artwork.js`; `tests/record.test.mjs`; UI tours |
| 5 Portfolio content (10 projects, categories, provisional visuals, sheets, SOPP Agents, About, music, CV, contacts) | done, owner (CV, links, final visuals) | `src/data/*`; `docs/CONTENT.md` |
| 6 AI agent (character, interaction, chat UI, knowledge base, secure backend, provider, languages, errors, tests, no hallucination) | done, configuration (real AI needs the Worker) | `src/ui/assistant.js`, `src/ai/*`, `src/data/knowledge.js`, `worker/`; `tests/ai.test.mjs`; `docs/SHOPKEEPER.md` |
| 7 Sound and immersion (YouTube, random start, opt-in, controls, effects, transitions, opening, easter eggs) | done (headless), external (YouTube) | `src/audio/*`; sound test; `docs/SHOPKEEPER.md` (easter eggs) |
| 8 Bilingual and responsive (FR, EN, switch, desktop, tablet, phone, gyroscope, 2D) | done (headless) | `src/core/i18n.js`, `tests/i18n.test.mjs`, `tests/ui.test.mjs`; language test; phone tour |
| 9 Optimisation and tests (models, textures, performance, fluidity, interactions, AI, links, audio, translation, responsive, console, deploy) | done (headless) | `docs/PERFORMANCE.md`, `docs/ACCESSIBILITY_PERFORMANCE.md`; the checks above. Real-hardware frame rate not measured |
| 10 GitHub and delivery (architecture, README, repository, workflows, Pages, backend, environment variables, adding projects, limits, final result) | done | `README.md`, `.github/workflows/`, `docs/DEPLOY.md`, `docs/BACKEND.md`, `docs/CONTENT.md`, this file |

## §25 Deliverables

| Deliverable | Status | Evidence |
| --- | --- | --- |
| **Code:** all files, full contents, clear structure, modular, no pseudocode for essential features | done | the repository; `docs/ARCHITECTURE.md` §2 (module map) and §12 (the 18 areas of §16) |
| **3D environment:** scene, models, textures, materials, lighting, animations, interactions | done (headless) | baked shop + painted decor + drawn cast; `docs/ART_DIRECTION.md` §10–§18; UI tours |
| **Portfolio:** ten projects, categories, SOPP Agents rack, About, CV, Contact, French, English | done, owner | 10 projects in 6 bins, 8 apps (`npm test`); About corner, CV folder and contact card; FR / EN everywhere. The CV file and most links are owner items |
| **AI agent:** interface, architecture, backend, knowledge base, configuration, information protection, services and costs | done, configuration | chat UI and catalogue mode; Cloudflare Worker (`worker/`); knowledge generated from the data; `docs/BACKEND.md` (setup, costs §5, privacy §6, threat model) |
| **Documentation:** README, installation, launch, development, build, deployment, environment variables, architecture, technologies, resources, adding projects, known limits, maintenance | done | `README.md`; `docs/DEPLOY.md` (install, launch, build = none, deploy, environment variables); `docs/ARCHITECTURE.md` (architecture, technologies, limits §11); `docs/PERFORMANCE.md` (resources); `docs/CONTENT.md` (adding projects); maintenance below |
| **Verification:** an honest list (finished / tested / works under configuration / external service / awaiting resources / not feasible) | done | this file |

**Maintenance.**
- Before every push, run `npm run check` and `npm test`; the CI runs both and blocks the deploy.
- After a content change, run `npm run sync`.
- Run `npm run vendor` only to upgrade three.js or the fonts, or when check (g) asks for it.
- After a visual change, re-run `npm run a11y` and Lighthouse.
- Run `HEADED=1 npm run perf` on real devices.
- Keep the provider key's spend limit at the provider.

## §26 Absolute rules

| Rule | Status | Evidence |
| --- | --- | --- |
| 1 Not a mock-up: a working site | done | deployed on GitHub Pages by the workflow; every feature below works end to end in the tours |
| 2 No fake interactions: every clickable element does what it announces | done (headless) | UI tours and keyboard tours drive every control; the decor objects that look interactive (the shopkeeper's things, posters) open their story or poster card; no dead button found. `npm run check` validates the data's links (https only, local files present) and every new-tab link's `rel` |
| 3 No fake AI: a real AI once configured, the limitation stated otherwise | done, configuration | without the Worker the chat says "Mode catalogue · IA non connectée" and never claims to be an AI (`docs/SHOPKEEPER.md`); with it, a real provider through `worker/` (`docs/BACKEND.md`) |
| 4 No invented content | done | nothing is filled in for a missing fact (`null` → hidden or "to confirm"); historical facts carry `confirmed: false` (check fails without it); `tests/unconfirmed.test.mjs` and `tests/seo.test.mjs` keep unconfirmed facts out of the published pages and the JSON-LD; the shopkeeper answers "not in my collection" (74-question audit, `docs/SHOPKEEPER.md`). Decor (fictional bands, posters) is marked as decor |
| 5 No free movement | overridden by the owner | desktop walking by the owner's decision (see the top). The fixed view stays on touch devices and in the menu |
| 6 No invasive classic menu | done | the shop fills the screen; the header appears with `Esc` or the menu button only |
| 7 Performance first | done (headless) | tiers, a 60 fps governor that lowers resolution and then the tier, effects only where a tier can afford them, payload budgets (`docs/PERFORMANCE.md`). No real-hardware frame rate yet |
| 8 Real responsive: touch and gyroscope | done (headless) | touch look, pinch and tap, on-screen record buttons, optional gyroscope with the iOS permission prompt (`look.js enableGyroscope`); phone tour at 390×844; rotation test. No real phone tested |
| 9 Scalable architecture | done | data-driven (`docs/CONTENT.md`); adding a project touches no camera or bin code (`docs/ARCHITECTURE.md` §12) |
| 10 Security: no secret in the frontend | done | check's secret scan plus a history scan (166 commits, phase 20); the key only in the Worker; CSP on every page |
| 11 Real deployment on GitHub Pages, services documented | done | `.github/workflows/pages.yml`; `docs/DEPLOY.md`, `docs/BACKEND.md` |
| 12 Artistic coherence | done | one direction: a hand-painted animated-film set in 3D (`docs/ART_DIRECTION.md`) |
| 13 Missing information: placeholder prepared and flagged | done | `PROFILE_PENDING`, printed by every `npm run check`; the site says "to come" / "to confirm" |
| 14 No re-asking of decided points | done | no question was put back to the owner on decided points; owner decisions recorded where they apply |

## §27 Points that must stay editable

| Point | Where | Without touching the logic |
| --- | --- | --- |
| New projects; projects to remove | `src/data/projects.js` | yes (`docs/CONTENT.md` §1, §2) |
| Master 2 information | `PROFILE.status` (`degreeTitle`, `institution`, `availableFromDate`), `PROFILE.education` | yes |
| New career information | `PROFILE.experience` (with `confirmed`) | yes |
| Updated CV | the PDF in `assets/cv/` and `PROFILE.cv.url` | yes |
| Professional links | `PROFILE.contact` | yes |
| New music | the owner's records: `src/data/music.js`; the radio: `DEFAULT_VIDEO_ID` in `src/audio/youtube-music.js` | data for the records; one constant for the radio |
| Final visuals | `cover.front` / `cover.back` and `visualStatus: "final"` per project | yes |
| Art-direction remarks | the palette tokens in `styles/app.css`, sleeve palettes (`artwork`) in the data; the scene itself is code | palettes yes; scene changes are code |
| Provisional information identifiable and replaceable | `confirmed: false`, `visualStatus: "provisional"`, `null` fields, `PROFILE_PENDING` | yes |

## §28 Final validation criteria

| # | Criterion | Status | Fresh evidence |
| --- | --- | --- | --- |
| 1 | A real 3D shop | done (headless) | the baked shop renders on every tier and with the procedural fallback: 7 loads with 0 console errors (low, medium, high, both procedural, phone, and 2D) |
| 2 | The atmosphere of a 1990s independent record shop | done | bins of LPs, CD and cassette shelves, counter and turntable, hand-written prices, posters and stickers of fictional bands (`docs/ART_DIRECTION.md` §8–§18) |
| 3 | Rich in detail and coherent | done (headless) | one painted direction across decor, cast and UI; the crispness check passes on 3/3 views (medium) |
| 4 | The camera stays physically fixed | overridden by the owner | walking on desktop; fixed view on touch and in the menu. Walk test: low 35/0, medium 36/0, high 35/0, collisions included (never through the counter, never out of the room) |
| 5 | Look around with the mouse | done (headless) | walk test: pointer-lock mouse look; fixed view: the view follows the pointer |
| 6 | Touch control and gyroscope on a phone | done (headless) | phone tour at 390×844 (drag, pinch, tap, on-screen record buttons); gyroscope behind a permission prompt (`look.js enableGyroscope`). No real phone tested |
| 7 | Zoom without moving the character | done, adapted | wheel / `+` `-` / pinch change the field of view only; the walk itself is the owner's decision |
| 8 | The header appears with Esc on desktop | done (headless) | walk test: Esc releases the mouse and opens the menu, Esc closes it; UI tours |
| 9 | An immersive arrival | done (headless) | the intro from the street, door and dolly into the shop, skippable; UI tours (`intro-closed` → `inside`) |
| 10 | The visitor chooses to turn sound on or not | done (headless) | sound test (desktop and phone, 54/0 each): nothing loads or plays before the choice; silent entry keeps every switch off |
| 11 | Shelves organised by category | done | 6 category crates, each holding its own records; `npm test` (data) |
| 12 | The ten projects are in | done | 10 projects (`npm test`, `tests/text.test.mjs`) |
| 13 | Sleeves are real 3D objects | done | `src/scene/records.js`: a sleeve, a disc and labels with thickness, drawn front and back |
| 14 | Records can be pulled out of the bins | done (headless) | UI tours: `present-record` |
| 15 | Sleeves can be flipped and opened | done (headless) | UI tours: `flip`, `open-sleeve`, `details`, `return-record`; `tests/record.test.mjs` |
| 16 | Each project has a readable sheet, as complete as the information allows | done | liner notes, 2D sheet and text version from the same data; empty fields hidden; FR → EN switch with a record in hand: 12/0 |
| 17 | SOPP Agents has its own rack | done | 8 applications in their rack, with the link to the SOPP Agents hub (`docs/SHOPKEEPER.md`) |
| 18 | The career is part of the shop | done, owner | the About corner, the CV folder and contact card on the counter, the shopkeeper; confirmed facts only, the rest flagged |
| 19 | The CV can be opened and downloaded as soon as the file is provided | owner | the download path is wired everywhere (folder, About, 2D, text version, shopkeeper); `npm run check` fails if `cv.url` points to a missing file |
| 20 | Professional links work as soon as they are configured | done, owner | GitHub works; the others appear when set (`npm run check` requires https) |
| 21 | The shopkeeper is really connected to an AI | configuration | the Worker and a provider key (`docs/BACKEND.md`); until then catalogue mode, stated as such |
| 22 | The agent answers questions about the career | done | 74-question audit (`docs/SHOPKEEPER.md`), `tests/ai.test.mjs` |
| 23 | The agent invents nothing | done | catalogue mode answers only from the data, refuses invented names and private matters, and names unconfirmed facts as such; the Worker's instructions forbid invention (`worker/prompt.js`); adversarial tests in `tests/ai.test.mjs` |
| 24 | A configurable sound atmosphere | done (headless), external | ambience, effects and the radio, each switchable, volumes by keyboard (sound test); the live YouTube stream is unreachable from the sandbox (checked against a stand-in of the API) |
| 25 | Discreet sound effects on interactions | done (headless) | sound test: effects on / off; levels checked, not judged by ear |
| 26 | Fully bilingual | done | `tests/i18n.test.mjs` and `tests/ui.test.mjs` (FR / EN key parity), language-switch test, both text pages; the a11y run includes EN views |
| 27 | An optimised mobile version | done (headless) | low tier on phones, phone tour, phone load 31.8 s to entered, rotation test; payload under budget (low 3.61 MB, phase 23) |
| 28 | A 2D alternative | done | `?mode=2d`, automatic without WebGL; a11y scenarios `2d-*` and `nowebgl-fr`: 0 violations |
| 29 | Performance is tested | done (headless) | budgets per tier, the governor's unit tests, payload and Fast 3G load times (`docs/PERFORMANCE.md`); **no real-hardware frame rate yet** (owner item 13) |
| 30 | Blocking errors are fixed | done | 0 console errors on every load and tour; fault injection (missing GLB / lightmap / JSON, offline, hidden tab, rotation): all pass; CSP: 0 violations on the text pages, 2D, each tier entered with sound, menu, music and chat, and the stubbed YouTube player on `youtube-nocookie.com` |
| 31 | The project is cleanly organised | done | `docs/ARCHITECTURE.md` §2 and §12; `npm run check`: OK, 0 warnings |
| 32 | Deployable on GitHub Pages | done | the Pages workflow (check, test, publish); deployed at each merge to `main` |
| 33 | The documentation lets someone take the project over and evolve it | done | `README.md`, `docs/*`, this file |

## §29 Final instruction

| Ask | Status | Evidence |
| --- | --- | --- |
| A shop where every element serves the discovery of the profile, not a portfolio dressed as a shop | done | records = projects, bins = categories, the SOPP Agents rack = the apps, the About corner, the CV folder and contact card on the counter, the shopkeeper = the guide |
| Pleasant to explore and handle, efficient as a recruiting tool | done (headless) | records in hand, the walk; and the fast paths: the menu (About / CV / Contact / 2D), the 2D collection, the text version, the structured data (Lighthouse SEO 100) |
| Original but efficient; take initiative | done | the painted film set, the drawn cast, the catalogue-mode shopkeeper that never invents, the text and 2D versions |
| Respect the fundamental rules | done, with the owner's walking decision | §26 above |
| Functional, clean, scalable, publishable | done, owner | published on GitHub Pages; the owner items below are content, not code |

## Other brief sections closed this phase

| Brief | Status | Evidence |
| --- | --- | --- |
| §19 Keyboard access to the 3D shop | done (headless) | the `#keynav-start` button (a skip-link) opens the `#keynav` card in the fixed view: ←/→ move between objects, ↑/↓ between areas, Enter acts, Esc re-centres, every step announced in an `aria-live` region. a11y scenarios `keynav-fr` / `keynav-en`: 0 violations; `tests/keynav.test.mjs`. Table: `docs/ACCESSIBILITY_PERFORMANCE.md` §1.9 |
| §23 Tone of voice | done | the site says "tu" in French everywhere, generated pages included; the shopkeeper's register: `docs/SHOPKEEPER.md` "Voice and tone" |
| §16, §17, §20, §21, §22 | done | `docs/ARCHITECTURE.md` §12 (phase 20 audit) |

## The final run (phase 23)

| Check | Result |
| --- | --- |
| `npm test` | 208 passed, 0 failed |
| `npm run check` | OK, 0 warnings |
| `npm run a11y` | 17 / 17 scenarios audited, 0 violations of any impact |
| UI tours: desktop FR, desktop EN, phone | 0 console errors |
| Walk test: low / medium / high | 35 / 36 / 35 passed, 0 failed |
| Sound opt-in | 54 / 54 passed, 0 failed |
| Language switch with a record in hand | 12 passed, 0 failed |
| Keyboard browsing of the fixed view | 15 / 15 (desktop FR), 16 / 16 (EN, reduced motion), 15 / 15 (phone) |
| Interaction fuzzer (`npm run fuzz`, `scripts/fuzz.cjs`, phases 22–23) | about 50 seeded runs over desktop / phone, FR / EN, low / medium, bursts, desktop walking, the 2D collection and the text version included: 5 bugs found and fixed (`docs/ACCESSIBILITY_PERFORMANCE.md` §1.10), then 0 invariant failures, 0 errors |
| See-through seams (`npm run seams`, low) | 34 spots × 24 views: 0 views over the limit, worst 59 px |
| Loads: low, medium, high, procedural, 2D, rare modes (`chars=3d`, visual harness) | 0 console errors, 0 CSP refusals |
| Fault injection: missing GLB, lightmap or JSON; offline; hidden tab; rotation | all passed |
| CSP probe | 0 violations everywhere (see criterion 30) |
| Crispness (medium, high) | all views pass |
| Lighthouse 12 (phase 21): `index.html` (low), `texte.html`, `text.html` | accessibility 100, best practices 100, SEO 100 each |
| First-visit bytes (25 s, decoded) | low **3.61 MB** (budget 3.95); medium **4.03–4.43 MB** (budget 4.6; the cast's drawings now fall inside the 25 s window since the intro is ready sooner): font subsets (`npm run fonts`), the shopkeeper's chores and gestures a second drawing fetched once inside the shop (`docs/CHARACTERS.md`) |
| Load time, Fast 3G + 4× CPU (phase 23, HTTP/1.1) | 3D ready in 16.7–17.6 s on the phone (low) and 16.8 s on desktop `?quality=low` with the font subsets (18.4–19.9 s without them; 22.7–22.9 s at phase 21); 16.2–18.2 s over HTTP/2; 2 419 KB transferred (phone) |

## What the owner must provide

| # | What | Where it goes | Then |
| --- | --- | --- | --- |
| 1 | The CV (PDF) | `assets/cv/<name>.pdf`; `PROFILE.cv.url` = that relative path, `PROFILE.cv.updated` = its date (`src/data/profile.js`) | `npm run sync`, `npm run check` |
| 2 | The professional e-mail address | `PROFILE.contact.email` | same |
| 3 | LinkedIn, Instagram, Spotify, YouTube URLs (https) | `PROFILE.contact.links[].url` | same; they also enter the JSON-LD `sameAs` |
| 4 | Master 2: exact title, institution, availability date | `PROFILE.status.degreeTitle`, `.institution`, `.availableFromDate` (ISO date) | same |
| 5 | Confirmation of the education and internship history from the old portfolio | `PROFILE.education[]`, `PROFILE.experience[]`: set `confirmed: true`, fill the missing fields | same |
| 6 | Confirmation of the music figures (years of practice, "13 millions") and of Davis Miles / STORY. | `PROFILE.music.historical.confirmed`, `src/data/music.js` (`confirmed`) | same |
| 7 | The years of 8 projects (rapmap, winehouse-promo, wero, student-housing, winehouse-amy, smac, jugar-si-quieres, portfolio-v1) | `year` in `src/data/projects.js` | same |
| 8 | Who did what in the collective projects whose split is not documented (RAPMAP, student housing, #JugarSiQuieres, SWIM SYNC, Portfolio V1) | `role` / `collaborators` in `src/data/projects.js` | same |
| 9 | Final sleeve artwork (front, optionally back) for the 10 projects | `assets/covers/`; `cover.front` / `cover.back`, `visualStatus: "final"` | same; check the first one by eye |
| 10 | The real AI: a Cloudflare account, a provider API key with a spend limit at the provider; optionally a KV namespace for a daily budget shared by all Worker instances | `docs/BACKEND.md` §2 (deploy the Worker, `wrangler secret put AI_API_KEY`); the Worker URL in `<meta name="assistant-endpoint">` (`index.html`) | `npm run sync` (CSP), `npm run check` |
| 11 | A decision on the candidate e-mail address that is still in two old commits (d0004a5, 86f11fd) | rewriting history is the owner's call | — |
| 12 | Optional: a custom domain | `docs/DEPLOY.md` "Custom domain later" | — |
| 13 | Real-device passes the sandbox cannot do: frame rate (`HEADED=1 npm run perf`), a real phone (touch, gyroscope permission on iOS), a screen reader, a listening pass of the sound, the live YouTube random start | `docs/PERFORMANCE.md` "Measuring on real hardware", `docs/ACCESSIBILITY_PERFORMANCE.md` | report back what differs |
