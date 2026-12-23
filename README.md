# Adam Soppelsa — Projects Store

**Résumé (FR).** Portfolio web immersif : on pousse la porte de SIDE A Records, un disquaire indépendant, et chaque projet d'Adam
Soppelsa est un vinyle rangé dans l'un des six bacs par catégorie. La boutique est peinte à la main comme le décor d'un film d'animation
(un théâtre de papier : décors peints, traits d'encre, papier découpé, posés dans une vraie 3D), par un après-midi d'été sous les
cumulus. Sur ordinateur on s'y promène (ZQSD / WASD et la souris) ; sur téléphone et tablette la vue reste fixe à l'entrée (glisser,
pincer, toucher). On sort un disque du bac, on le retourne, on l'ouvre et on le repose ; les applications ont leur propre présentoir
« SOPP AGENTS ». Le patron, une silhouette de papier découpé comme les clients, répond aux questions : en mode catalogue (sans IA, il ne
répond qu'à partir des données du site et le dit), ou par une vraie IA une fois le Worker déployé avec une clé. Le son ne démarre
qu'après le choix du visiteur. Site statique pour GitHub Pages, bilingue FR / EN, avec une collection 2D et une version texte lisible
sans JavaScript ni 3D (`texte.html` / `text.html`). Le CV, l'e-mail, les réseaux, l'intitulé du Master 2 et les pochettes définitives
restent à fournir : la liste exacte est dans [docs/DELIVERY.md](docs/DELIVERY.md).

---

**SIDE A Records** is an immersive portfolio: the visitor steps into an independent record shop where each project is a vinyl record
filed in one of six category bins, and the web applications have their own "SOPP AGENTS" rack.

- **Look.** A hand-painted animated-film set built in real 3D: painted decor with ink lines, pencil and paper grain over a light-baked
  shop (Blender), a summer afternoon with cumulus, warm sunbeams through the shopfront and drifting cloud shadows. Style only: nothing is
  taken from any film or studio, and there is no real brand, artist or cover anywhere ([docs/ART_DIRECTION.md](docs/ART_DIRECTION.md)).
- **Moving around.** Desktop: walk through the shop (ZQSD / WASD / arrows, mouse look with pointer lock, a crosshair and `E` to pick);
  "Vue fixe" in the menu keeps the camera at the entrance. Touch devices: fixed view at the entrance (drag, pinch, tap, optional
  gyroscope).
- **Records.** Pick a record, spin it, flip it to read the back, open the sleeve to read its liner notes, put it back.
- **People.** The shopkeeper, two customers, a walk-in and passers-by are drawn paper cutouts standing in the 3D shop. Their outfits
  are a homage to famous 1980s looks; every face is an original drawing and nobody is named.
- **The shopkeeper.** In catalogue mode he answers only from the site's data (projects, apps, profile), says when he does not know and
  points to the contact. A real AI is used only once the Cloudflare Worker is deployed with a provider key ([docs/BACKEND.md](docs/BACKEND.md)).
- **Sound.** Opt-in: nothing plays until the visitor enters with sound. Then a synthesised shop ambience, effects and the radio (an
  official YouTube player on `youtube-nocookie.com`), each switchable in the menu.
- **No 3D needed.** A 2D collection (`?mode=2d`, also the automatic fallback without WebGL) and a static text version without
  JavaScript (`texte.html` / `text.html`) carry the same content.
- **Quality tiers.** Detected per device and adjusted live by a frame-rate governor: low (phones, weak GPUs), medium, high (adds
  depth of field, ambient occlusion, floor reflections). Override with `?quality=low|medium|high` or in the menu.

## Run, test, deploy

```bash
npm ci
npm run dev                # http://localhost:8080/
npm run check              # syntax, content schema, paths, secrets, sizes, trackers, CSP, three.js exports, generated files
npm test                   # unit tests: data, text version, UI strings, shopkeeper, Worker, walking, audio, SEO
npm run sync               # regenerate the text version, the crawlable summary, the JSON-LD, the CSP, 404, robots, sitemap
npm run a11y               # axe-core audit of 17 views (needs `npm run dev` and Playwright's Chromium)
HEADED=1 npm run perf      # frame rate per tier on this machine's GPU (docs/PERFORMANCE.md)
```

Node 22+, for development only: there is no build step, the repository is the site (three.js is vendored by `npm run vendor`).
Pushing to `main` runs the checks and publishes to GitHub Pages; the fresh-clone recipe, the base path, caching and the CSP are in
[docs/DEPLOY.md](docs/DEPLOY.md).

| Version | Needs | URL |
| --- | --- | --- |
| 3D shop | JavaScript + WebGL2 | `index.html` |
| 2D collection | JavaScript | `index.html?mode=2d` |
| Text version | nothing | `texte.html` (FR) · `text.html` (EN) |

## Editing the content

Projects, categories, apps, profile, CV and links live in `src/data/`. Edit them, then `npm run sync` and `npm run check`, which fail on
a missing translation, file or id, or an unflagged historical fact. Step by step: [docs/CONTENT.md](docs/CONTENT.md).

## Controls

| | Desktop: walking (default) | Desktop: fixed view | Phone / tablet |
| --- | --- | --- | --- |
| Move | `W A S D` (`Z Q S D` on AZERTY), arrows up / down; Shift = faster | — | — |
| Look | Mouse with pointer lock (click the shop; `Esc` releases); arrows left / right; Page Up / Down | Mouse; arrow keys | Drag; optional gyroscope |
| Zoom | Wheel | Wheel; `+` / `-` | Pinch |
| Pick | Crosshair + `E` (or click) | Click | Tap |
| Record in hand | Drag to spin; `F` flip, `O` open, `D` details, `R` put back | Same | On-screen buttons |
| Menu | `Esc` | `Esc` | Menu button |

Keyboard-only use: [docs/ACCESSIBILITY_PERFORMANCE.md](docs/ACCESSIBILITY_PERFORMANCE.md).

## Structure

```
index.html, texte.html, text.html, 404.html   the shell (import map, CSP, meta, 2D markup) and the generated pages
styles/               app.css (UI), text.css (text version)
src/main.js, app.js   entry and orchestrator (world <-> UI <-> audio <-> shopkeeper)
src/scene/            the 3D shop: baked shop, painted decor, records, lighting, post-processing (painting filter, grade), tiers
src/controls/         walking (desktop) and the fixed view (touch)
src/ui/               intro, menu, HUD, record dock, liner notes, chat, 2D collection, radio
src/audio/            synthesised ambience and effects, YouTube radio
src/ai/, worker/      shopkeeper client, catalogue mode, Cloudflare Worker (AI proxy)
src/data/             projects, applications, profile, music, knowledge   <- the content
assets/               baked shop, textures, drawn cast and decor sprites, fonts (+ OFL licences), loading and social images
vendor/               three.js r187 and add-ons (tree-shaken, `npm run vendor`)
scripts/              dev server, checks, sync, vendor, a11y, perf; Blender, sprite and character bake pipelines
tests/                node:test suite and visual harnesses
docs/                 documentation
```

## Documentation

- [docs/DELIVERY.md](docs/DELIVERY.md): the handover: what the brief asked, its status with evidence, and what the owner still has to provide
- [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md): the art direction, phase by phase
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): technical decisions, modules, render pipeline, security and data protection, brief conformance
- [docs/CONTENT.md](docs/CONTENT.md): editing projects, categories, apps, covers, CV, links, languages
- [docs/DEPLOY.md](docs/DEPLOY.md): local run, GitHub Pages, base path, caching, CSP, the Worker, custom domain, rollback
- [docs/BACKEND.md](docs/BACKEND.md): the AI Worker: configuration, costs, privacy, threat model
- [docs/SHOPKEEPER.md](docs/SHOPKEEPER.md): how the shopkeeper's catalogue mode answers, the question / answer audit, the easter eggs
- [docs/CHARACTERS.md](docs/CHARACTERS.md): the drawn cast: how the sprites are baked from the 3D sources, behaviour, budgets
- [docs/ACCESSIBILITY_PERFORMANCE.md](docs/ACCESSIBILITY_PERFORMANCE.md): accessibility (text version, fallbacks, `npm run a11y`), test protocol
- [docs/PERFORMANCE.md](docs/PERFORMANCE.md): budgets per tier, the adaptive governor, payload, `npm run perf`
- [src/audio/README.md](src/audio/README.md): the audio engine and the YouTube limits

## Limits

Measured only in headless Chromium on a software renderer: no frame-rate figure exists for real hardware yet (`HEADED=1 npm run perf`
on the device). No real phone, screen reader or ear has checked it. The sleeves are generated provisional artwork. The full list,
with what is done, tested, configuration-dependent or waiting for the owner, is in [docs/DELIVERY.md](docs/DELIVERY.md).

## Credits and licences

three.js (MIT). Fonts self-hosted from `@fontsource` under the SIL Open Font License 1.1 (licences in `assets/fonts/OFL-*.txt`):
**Unbounded**, **Space Grotesk** and **JetBrains Mono** (© their project authors). Shop textures from Poly Haven (CC0), repainted. All
other artwork, the cast, the audio and the models are generated or baked from code in this repository. The bands, posters and covers
in the decor are fictional scenery, not real releases. The repository holds no secret: the AI key lives only in the Cloudflare Worker.
