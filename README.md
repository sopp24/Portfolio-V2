# Adam Soppelsa — Projects Store

**Résumé (FR).** Portfolio web immersif : un disquaire indépendant des années 90 en 3D (Three.js), en plein jour, dans une direction artistique de « game hub » stylisé (couleurs franches, néons qui restent allumés au soleil, typographie large, HUD en verre dépoli). Il est vu à la première personne depuis une position fixe — on tourne la tête et on zoome, on ne se déplace pas. Chaque projet est un vinyle que l'on sort du bac, retourne, ouvre et replace ; les applications ont leur propre rayon « SOPP AGENTS » ; le patron de la boutique est un agent IA (réel seulement une fois le Worker déployé avec une clé ; sinon mode catalogue, annoncé comme tel), entouré de deux clients en tenues années 80. Site statique pour GitHub Pages, bilingue FR/EN, avec une alternative 2D et une version texte accessible sans JavaScript ni 3D (`texte.html` / `text.html`). Les pochettes sont des visuels provisoires ; le CV, l'e-mail, les réseaux, l'intitulé du Master 2 et la date de disponibilité restent à fournir (voir `docs/CONTENT.md`). Aucune mesure de performance sur appareil réel n'a encore été faite (objectif : 60 images/s sur un laptop moyen, non vérifié) : le budget par niveau de qualité et la régulation adaptative sont décrits dans `docs/PERFORMANCE.md`, et `HEADED=1 npm run perf` mesure les images/s sur sa propre machine.

---

An immersive portfolio set in a 1990s independent record shop ("SIDE A / RECORDS"), rendered **by day** with a modern, game-like art direction: hard sunlight with coloured shadows, saturated colour blocking, neon that survives the sun, a punchy filmic grade, wide display type and a frosted-paper HUD (see [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md)). The visitor stands at one fixed spot, looks around and zooms; projects are physical vinyl records filed in six category bins, web applications have their own rack, and the shop boss answers recruiters' questions (real AI only after the backend is deployed; otherwise a labelled catalogue mode). Two decorative customers in 1980s clothes browse the bins. A 2D collection and a static text version (no JavaScript, no WebGL) are the accessible/fallback paths.

The look is the ceiling of a **procedural, no-build, browser-rendered** scene: stylised and game-like, not photoreal and not console-grade (no baked global illumination, no photoscanned or hand-authored high-resolution assets).

## Quick start

```bash
npm install
npm run dev        # http://localhost:8080/
npm run check      # syntax, data, paths, secrets, sizes
npm test           # shopkeeper knowledge / FAQ / Worker tests + UI guards (fonts, FR/EN strings) + text version
npm run sync       # regenerate the index.html summary and the text version from src/data (after editing content)
npm run a11y       # axe-core + Playwright audit (needs `npm run dev` running and Playwright installed; not in CI)
HEADED=1 npm run perf   # frame rate per quality tier on THIS machine's GPU (needs `npm run dev` and Playwright; see docs/PERFORMANCE.md)
```

Requires Node 22+ (development only: the site has no build step; Three.js is vendored). Deployment and the optional AI backend: [docs/DEPLOY.md](docs/DEPLOY.md), [docs/BACKEND.md](docs/BACKEND.md).

## Accessible versions

| | Needs | URL |
| --- | --- | --- |
| 3D shop | JavaScript + WebGL2 | `index.html` |
| 2D collection | JavaScript | `index.html?mode=2d` (also opened automatically without WebGL, after a WebGL context loss or a 3D failure) |
| Text version | nothing | `texte.html` (FR) · `text.html` (EN) |

The text version is generated from `src/data` by `npm run sync` (never edit it by hand; `npm run check` fails when it is stale). Visitors reach it from the first Tab stop of the page ("Version texte / Text version", visible on focus), the intro (next to the 2D link), the menu, the 2D collection (header, footer and fallback notices), the `<noscript>` block, the fallback shown when the app cannot start in an old browser, and the notice that appears if the 3D cannot hold ~30 fps even at its lightest setting. Details, audit results and what remains to verify by hand: [docs/ACCESSIBILITY_PERFORMANCE.md](docs/ACCESSIBILITY_PERFORMANCE.md) §1.

## Controls

On a desktop (mouse + keyboard) the visitor **walks around the shop**; touch devices keep the fixed camera. The menu ("Vue") switches
between "Se balader" and "Vue fixe" on desktop (stored preference, walking by default).

| | Desktop: walking (default) | Desktop: fixed view | Smartphone / tablet |
| --- | --- | --- | --- |
| Move | `W A S D` (`Z Q S D` on AZERTY), arrow up / down; Shift = faster | — | — |
| Look around | Mouse with pointer lock (click on the shop to engage, `Esc` releases); arrow left / right turn; Page Up / Page Down tilt | Move the mouse (view follows the pointer, calm in the centre); arrow keys | Drag; optional gyroscope (permission) |
| Zoom | Mouse wheel | Mouse wheel; `+` / `-` | Pinch |
| Pick | Centre crosshair + `E` (or click); without the lock, hover + click as in the fixed view | Click a record, app case, the shopkeeper, the CV folder, business cards, the about plaque… | Tap |
| Handle a record | Drag to spin; `F` flip, `O` open, `D` details, `R` put back (walking pauses meanwhile) | Same | Same, via on-screen buttons |
| Menu | `Esc` (also releases the mouse look) | `Esc` | Menu button |
| Re-centre | Menu | Menu | Menu / on-screen button |
| Position | Free inside the shop (collisions against the shop's colliders; never through the counter) | Fixed at the entrance | Fixed at the entrance |

Walking lives in `src/controls/walk.js` (pure movement / collision maths in `walk-core.js`, tested by `tests/walk.test.mjs`), the fixed
view in `src/controls/look.js`, the HUD and menu in `src/ui/*`. Keyboard-only use and the accessibility notes:
[docs/ACCESSIBILITY_PERFORMANCE.md](docs/ACCESSIBILITY_PERFORMANCE.md) §1.8.

## Structure

```
index.html            document shell, import map, meta tags, 2D fallback markup, noscript / boot fallbacks
texte.html, text.html static accessible text version (FR / EN), generated by scripts/sync-static.mjs
styles/app.css        UI styling
styles/text.css       text version styling
src/main.js           entry
src/app.js            orchestrator (world ↔ UI ↔ audio ↔ AI)
src/core/             i18n, storage
src/ui/               intro, header, hud, record-dock, panels, assistant, directory2d, radio, toast
src/scene/            world, layout, room, furniture, props, details (neon, stickers, pennants), people (+ character*.js: rigged 3D
                      characters; people-legacy.js: fallback), records, artwork, assets, textures, materials, environment (day IBL),
                      reflection (planar floor, high tier), lighting (sun + coloured fills), postfx (single grade pass), interaction,
                      quality (tiers), util, kit
src/controls/look.js  fixed-position look controls (touch, "Vue fixe")
src/controls/walk.js  desktop walking (walk-core.js: pure movement / collisions)
src/audio/            synthesized SFX/ambience + YouTube music (README inside)
src/ai/               shopkeeper client + local FAQ
src/data/             projects, applications, profile, knowledge  ← edit content here
worker/               Cloudflare Worker (AI proxy)
vendor/               Three.js r187 + add-ons (minified, generated by `npm run vendor`)
assets/fonts/         self-hosted fonts (Unbounded, Space Grotesk, JetBrains Mono) + their OFL licences, see fonts.css
assets/characters/    baked 3D characters (boss + 2 customers, hi/lo level of detail)
scripts/              dev server, vendor build, checks, sync-static (summary + text version), a11y (axe audit);
                      scripts/characters/ = character sculpt + bake pipeline
tests/                node:test suite (AI/Worker, UI guards, text version) + visual harnesses
docs/                 documentation
```

## Documentation

- [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md): the v2 brief (palette, type system, UI language, 3D language, cast, definition of done)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): decisions, modules, type system, render pipeline, camera/interaction rules, limitations
- [docs/CONTENT.md](docs/CONTENT.md): add/remove projects and apps, CV, links, profile fields, languages
- [docs/DEPLOY.md](docs/DEPLOY.md): local run, GitHub Pages, Worker, YouTube, domain, rollback
- [docs/BACKEND.md](docs/BACKEND.md): AI Worker, configuration, costs, privacy, threat model
- [docs/SHOPKEEPER.md](docs/SHOPKEEPER.md): how the shopkeeper's catalogue mode answers (never invents), the question/answer audit table, the easter eggs
- [docs/CHARACTERS.md](docs/CHARACTERS.md): how the rigged 3D characters are sculpted, baked, loaded and animated; how to change them (`npm run bake:characters`)
- [docs/ACCESSIBILITY_PERFORMANCE.md](docs/ACCESSIBILITY_PERFORMANCE.md): a11y (text version, fallbacks, `npm run a11y`), quality tiers, test protocol
- [docs/PERFORMANCE.md](docs/PERFORMANCE.md): the 60 fps budget per tier, the adaptive governor, `npm run perf` on real hardware
- [src/audio/README.md](src/audio/README.md): audio engine and YouTube limits

## Status

<!-- STATUS:BEGIN -->
Legend: **V** = built and verified in headless Chromium (software renderer) only · **D** = works but needs real-device verification · **X** = needs an external service or content from the owner · **N** = not feasible as asked.

| Area | State | Notes |
| --- | --- | --- |
| 3D shop, laid out after the owner's photos (central island of crates with the 6 category crates in front, wall runs with LP ledges, blue back window, counter, SOPP rack, about corner, listening corner) | V | Renders with no console errors; look/composition checked by screenshots. Frame rate on real GPUs: **D**. |
| Baked realistic shop (phase 5): static set built and light-baked in Blender (CC0 Poly Haven textures, one 2K lightmap), loaded as a meshopt GLB; dynamic records, signs and characters lit by a capture of the baked shop | V (headless) / D | Checked by screenshots on the software renderer; rebuilt with `npm run bake:shop` (about 11 min). Frame rate on real GPUs: **D**. |
| Type system and HUD UI (Unbounded display, Space Grotesk UI, JetBrains Mono HUD; frosted-paper cards, keycap chips, corner brackets) | V (headless) | Text contrast on the real rendered pixels was measured for the intro (desktop and phone) and fixed where it fell under 4.5:1. Screen-reader and real-device passes: **D**. |
| Rigged 3D characters: the shop boss (blue flat cap, striped knit sweater, suspenders, jeans) and two decorative 1980s customers (denim jacket with rolled cuffs; mustard blazer and big curly hair), all with original faces | V (headless) / D | Procedural SDF sculpts; believable at shop distance and in the chat zoom, simpler than hand-sculpted characters. |
| Desktop walking (ZQSD/WASD/arrows, mouse look with pointer lock, collisions, crosshair + E) and the fixed camera (touch devices, or "Vue fixe" in the menu) | V (headless) / D | Pointer lock checked with synthetic events only; needs a real mouse/trackpad pass in Chrome, Firefox and Safari. |
| Touch look/pinch/tap and gyroscope | D | Code complete; no real phone tested; iOS permission flow untested. |
| Pick, hover, extract, spin, flip, open sleeve, return | V (harness API) / D | |
| Intro: closed → open sequence with doors, neon, dolly; "Passer l'intro / Skip intro" button (and Esc / Enter / Space) while it plays; returning-visitor shortcut; loading bar driven by the real downloads (the baked shop's GLB by bytes, then each file) | V (harness) | Audio cues need a listening pass: **D**. |
| Shop dressing (brief §3.3): CDs and cassettes in the cube shelf, hand-written prices (day-glo stars, masking tape, price stickers on the second-hand covers), worn sleeves (ring wear, dog-ears, a mended seam), stickers on the furniture, notes on the counter, and the shopkeeper's objects with a short story (cash register, personal cassette stereo, day-one photo, orders notebook) + a "Winehouse" cassette easter egg | V (headless) | Checked by screenshots from the home view and walking, FR and EN; stories open as a toast with their own sound. All of it is décor: no real brand, artist or cover; Davis Miles / STORY. stay off the walls until confirmed. |
| Bilingual FR/EN (UI + painted signs + liner notes) | D | Mechanism in place; full read-through still to do. |
| UI shell (intro, Esc menu, record dock, liner sheet, shopkeeper chat in catalogue mode, About/CV/Contact, 2D collection, desktop + 390 px mobile layout) | V (headless) | Driven end to end with Playwright; no console errors. Real-device pass still needed: **D**. |
| 2D alternative collection (text-accessible fallback) | V (headless) / D | Verified with `?mode=2d` and with WebGL removed; keyboard pass (focus order, dialogs, Esc, focus restore, nothing focusable under it) driven with Playwright. Screen-reader pass: **D**. |
| Static text version (`texte.html` / `text.html`, no JavaScript, no WebGL) and its entry points (skip link, intro, menu, 2D, noscript, boot fallback, performance-floor notice) | V (headless) / D | Generated from `src/data`, checked by `npm run check` and `tests/text.test.mjs`; `npm run a11y` (axe-core, WCAG 2.2 A/AA + best practices): 0 violations on the 13 audited views; contrast measured on rendered pixels; 320 px, dark mode and print checked. No real screen reader was available: **D**. |
| Quality tiers + 60 fps governor (target: 60 fps on an average laptop) | V (budgets, simulation) / D (fps) | Per-tier budgets counted with the probe (medium: 9 lights per pixel, ~550 draws per frame, 3 passes); the governor (`src/scene/governor.js`) is unit-tested on simulated devices. The 60 fps target has **not** been measured on real hardware (software renderer only): run `HEADED=1 npm run perf` on the device. See `docs/PERFORMANCE.md`. |
| Synthesized SFX + ambience (Web Audio) | V (levels, no errors) / D | Not judged by ear. |
| YouTube soundtrack (`mM1dIwGO00w`, the owner's choice; the brief named `RSXMwOvUui4`) | X / D | Unreachable from the build sandbox (code paths checked against a scripted stand-in of the IFrame API). **Random start in a live stream is only possible if it exposes a DVR window** (the point is drawn in the last 2 h) — reported honestly on the radio card; guaranteed random start: **N**. |
| Shopkeeper AI | X | Real only after deploying the Worker with `AI_API_KEY`. Until then catalogue mode (labelled). Answer quality untested against a live model. |
| Sleeve artwork | X | All 10 sleeves are generated and provisional. Final art: set `cover.front` / `cover.back` (image URLs) on a project — consumed by `src/scene/records.js` (not yet tested with a real image). |
| CV PDF, e-mail, LinkedIn/Instagram/music links | X | Placeholders in `src/data/profile.js`; nothing fake is shown. |
| Master 2 title/institution/availability date, project years, internship validation | X | Never invented; see `PROFILE_PENDING` (printed by `npm run check`). |
| SOPP Agents application URLs | D | The 8 entries were not re-verified against the live site from the sandbox. |
| GitHub Pages deployment | D | Workflows written; first deploy not yet run. Set Pages source to "GitHub Actions". |
| Abuse protection of the AI Worker | D | The per-IP rate limit and daily budget live in isolate memory (best effort). For real protection bind a Cloudflare rate-limit/KV namespace (see `docs/BACKEND.md`) and keep a spend cap at the provider. |
| Content-Security-Policy | N | Not shipped: it has to be validated against the YouTube player and the Worker URL once those are final. |
| Console / GTA-class rendering | N | Stylised procedural assets (including the characters) with real-time lighting and post-processing; no baked GI, no photoscanned or hand-authored high-resolution assets. The goal is a modern game-like look within those limits. |
<!-- STATUS:END -->

## Credits and licences

Three.js (MIT). Fonts, self-hosted from `@fontsource` under the SIL Open Font License 1.1 (licence texts in `assets/fonts/OFL-*.txt`): **Unbounded** (© The Unbounded Project Authors), **Space Grotesk** (© The Space Grotesk Project Authors) and **JetBrains Mono** (© The JetBrains Mono Project Authors). All artwork, audio and models in the store are generated at runtime or baked from code in this repository; fictional bands and posters are scenery, not real releases. The characters are original creations: reference images were used for clothing, materials and proportions only, never for faces. This repository contains no secrets: the AI key lives only in the Cloudflare Worker.
