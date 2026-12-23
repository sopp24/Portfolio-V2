# Updating the content

All content lives in `src/data/` (`projects.js`, `applications.js`, `profile.js`, `music.js`). The 3D shop, the 2D collection, the
text version (`texte.html` / `text.html`), the crawlable summary and the structured data of `index.html`, and the shopkeeper's knowledge
are all generated from these files: nothing else has to be edited by hand for a content change.

## 0. The routine, for any change (step by step)

1. Edit the data file (sections below). Every visible text is a pair `{ fr: "…", en: "…" }`: write both. A field you do not have
   yet is `null` (or simply left out): the site hides it and the shopkeeper says he does not know. Never invent a year, figure, tool,
   role or link to fill a gap.
2. Put new files (covers, images, CV, documents) under `assets/` and refer to them with a **relative** path (`assets/covers/x.webp`,
   never `/assets/…`: the site lives in a sub-folder on GitHub Pages).
3. `npm run sync` — regenerates the text version, the summary in `index.html`, the JSON-LD and the CSP.
4. `npm run check` — must end with `OK`. It fails, naming the project and the field, on:
   - a missing translation: a `{ fr, en }` pair with one side empty, at any depth (also `work` lists of different lengths, `skills`
     and `skillsEn` that do not match one to one);
   - an unknown field (a typo such as `titel`), a duplicate `id` / `slug`, an unknown category id;
   - a file that does not exist (cover, image, document, CV), an `http://` or root-relative `/` path;
   - a broken id: a project id still used by the code's per-project tables after a rename or removal (`src/scene/artwork.js` drawn
     sleeves, `src/ai/local-faq.js` search words, `src/scene/talk-core.js`);
   - a historical fact without its flag: every `education`, `experience`, music project and the music figures need
     `confirmed: true` or `confirmed: false`;
   - a stale generated file (`npm run sync` not run), a missing or wrong CSP, a tracker or remote script, a new-tab link without
     `rel="noopener"`, a key-like secret.
   It also prints the pending information still expected from the owner, and warns when a project has neither its own cover nor a
   drawn sleeve (it then gets the generic one).
5. `npm test` (the shopkeeper's answers, the text version, the UI strings in both languages).
6. `npm run dev`, look at the change in the shop, the 2D collection (`?mode=2d`) and the text version, in French and in English.
7. Commit and push to `main`: the Pages workflow runs the same checks and publishes.

## 1. Add or edit a project

Append an object to `PROJECTS` in `src/data/projects.js` (copy an existing one). The number of records is never hard-coded: the bins,
the 2D collection, the counts in the texts and the shopkeeper follow the data.

| Field | Type | Shown | Notes |
| --- | --- | --- | --- |
| `id` | string, unique | everywhere (anchors `#project-<id>`, AI markers `[[project:<id>]]`) | Never reuse or rename lightly: check names every table that uses it. |
| `slug` | string, unique | — | URL-friendly name. |
| `year` | integer or `null` | sleeve back, notes | `null` = "year to confirm" (never shown blank). |
| `categories` | ids from `CATEGORIES` | bins, filters | **The first id is the bin that holds the record**; the others are tags. |
| `artwork` | 3 hex colours `[main, accent, dark]` | generated sleeve | Palette of the provisional sleeve and label. |
| `title`, `short` | `{ fr, en }` | everywhere | Required in both languages. |
| `context`, `challenge`, `role`, `outcome` | `{ fr, en }` or left out | sleeve back, liner notes, text version | Leave out rather than write an empty string. |
| `goals` | `{ fr, en }` or left out | text version only for now | The brief's "Objectifs". The liner notes, the sleeve and the shopkeeper do not read it yet (requested). |
| `work` | `{ fr: [...], en: [...] }` | the "tracklist" | Same number of items in both languages. |
| `skills`, `skillsEn` | string lists | chips | One to one (same order, same length). |
| `tools` | string list | chips | Software names, the same in both languages. Only tools the owner confirmed. |
| `collaborators` | string list | "with" | Confirmed names only. |
| `cover` | `{ front, back }` paths | the 3D sleeve | Final art; see below. |
| `images` | `[{ src, alt: { fr, en } }]` | liner notes (gallery), text version (links) | `alt` describes the picture, in both languages. |
| `documents`, `videos`, `links` | `[{ url, label: { fr, en } }]` | liner notes and text version (link list) | A PDF under `assets/docs/` or an `https://` URL. |
| `externalUrl` | `https://…` or `null` | first link of the list | The project's own site. |
| `visualStatus` | `"provisional"` / `"final"` | "provisional artwork" note | `"provisional"` until the real cover is in. |
| `status` | `"published"` or left out | — | There is no draft mode yet: `npm run check` refuses any other value. To hold a project back, keep it out of `PROJECTS`. |

Limits to know (checked in the code, not assumed):

- **A category crate holds at most 6 featured records** (the front end of the central island, `src/scene/shopfit.js`; a crate is 2 to 6 record columns wide and the island grows with it). A 7th project whose first category is the same will exist in data, the 2D directory and the shopkeeper's knowledge, but **will not appear as a 3D record** (a console warning says so). Give it a different first category.
- The category crates stand in **two rows** at the front of the island: the half of the categories with the longest labels in the lower front row (label card on the crate front), the others in the raised second row (divider tab). Six categories fit the room as built; more would widen the island toward the wall runs (check the home view).

### Final cover art

1. Export the front (and, if there is one, the back) as a square image, ideally 1024 px, WebP or JPEG, into `assets/covers/`
   (e.g. `assets/covers/rapmap-front.webp`).
2. In the project: `cover: { front: "assets/covers/rapmap-front.webp", back: "assets/covers/rapmap-back.webp" }` and
   `visualStatus: "final"`.
3. `npm run check` (fails if a file is missing), then look at the record in the shop: `src/scene/records.js` loads `cover.front` onto the
   sleeve front and `cover.back` onto its back; until then the sleeve is drawn by `drawProjectCover()` (`src/scene/artwork.js`, one
   composition per project id, a generic one otherwise). The image path has been exercised only with generated art so far: check the
   first real cover by eye (orientation, colours).

## 2. Remove a project

Delete its object from `PROJECTS`, then `npm run sync` and `npm run check`. The record disappears from its bin, the 2D collection, the
text version and the shopkeeper's knowledge. If `check` reports the id in `src/scene/artwork.js`, `src/ai/local-faq.js` or
`src/scene/talk-core.js`, remove that entry too (those tables give a project its drawn sleeve, its search words, and keep customers
from pointing at it). If it was a featured record, its bin shows filler sleeves in that slot.

## 3. Add an application to the SOPP Agents rack

Append to `APPLICATIONS` in `src/data/applications.js`: `id`, `name`, `category {fr,en}`, `description {fr,en}`, `url` (http/https), `repository` (http/https). Do not describe features the app does not have.

The rack lays cases out in **4 columns × 2 rows = 8** (`buildAppsRack` in `src/scene/props.js` computes `rows = ceil(n / 4)`). With 9+ apps a third row is generated but the back board (2.45 m tall), the header sign and the ceiling were sized for two rows, so it would collide with the ceiling. **Up to 8 apps: data-only change. Beyond 8: ask for a layout change** (second rack or taller board). `npm run check` warns above 8.

## 4. Categories

Edit `CATEGORIES` in `src/data/projects.js` (`id`, `fr`, `en`). Keep six for the 3D island as built. The hand-lettered card or tab on each category crate comes from `TAB_LABELS` in `src/scene/shopfit.js` (falls back to the category label in capitals if the id is not listed there).

## 5. CV (PDF)

1. Put the file in `assets/cv/` (e.g. `assets/cv/Adam-Soppelsa-CV.pdf`). One PDF serves both languages; for two, add the second file
   and mention it in the panel texts (ask for the UI change: today there is one `cv.url`).
2. In `src/data/profile.js` set `cv.url` to the **relative** path `"assets/cv/Adam-Soppelsa-CV.pdf"` and `cv.updated` (ISO date).
3. `npm run sync` and `npm run check` (fails if the path does not exist). The folder on the counter, the About panel, the 2D collection,
   the text version and the shopkeeper then offer the download. Until then they say the updated version is coming; no fake CV exists.

## 6. Email and links

(After any change: `npm run sync` — the links also go into the text version and the structured data's `sameAs` — then `npm run check`.)

In `src/data/profile.js`:
- `contact.email`: set to the confirmed address. The candidate address from the old portfolio is deliberately **not** in the repository until the owner confirms it.
- `contact.links[]`: set `url` (must be `https://…`) for `linkedin`, `instagram`, `spotify`, `youtube`; add entries `{ id, label, url }` for others. Links with `url: null` are hidden. GitHub is pre-filled (`https://github.com/sopp24`, derived from the verified app repositories).

## 7. Master 2 and availability

In `profile.status`: `degreeTitle`, `institution`, `availableFromDate` (ISO date). Today only "Master 2", "graduating soon", "available from September" and "open to international" are confirmed. `education[]` / `experience[]` entries have `confirmed: false`: they are shown (and spoken by the shopkeeper) as history "to be confirmed". After you validate one, set `confirmed: true` and fill missing fields (e.g. `institution`). The music figures (`music.historical`: 12 years, "13 millions") are likewise unconfirmed and are not presented as current facts.

Note: the two personal records on the About shelf ("Davis Miles", "STORY.") are defined in `MUSIC_PROJECTS` in `src/data/music.js` (palette, short text, `confirmed`) and mirrored by name in `profile.music.projects`. Edit both until they are unified.

## 8. Add a language

Not a data-only change. Touch, at minimum:
- `src/core/i18n.js`: add the UI strings for the new code and the language switch entry.
- Every data text object (`{ fr, en }`) gains a third key; `scripts/check.mjs` currently requires `fr` and `en` only.
- `src/scene/artwork.js` `LABELS` (liner-notes headings) and `src/scene/shopfit.js` `TAB_LABELS`, plus the `draw(lang)` sign functions in `shopfit.js`, `furniture.js`, `props.js`, `room.js` — several index `[lang]` with a French fallback, but `LABELS[lang]` has **no** fallback and would throw.
- `src/data/knowledge.js`, `worker/prompt.js` and `src/ai/local-faq.js` (language detection and canned sentences).
- `src/audio` is language-free.

## 9. Shopkeeper knowledge

It is **generated** by `src/data/knowledge.js` from `projects.js`, `applications.js` and `profile.js` — there is no separate file to edit. Unconfirmed facts are tagged `historical-unconfirmed`; missing ones are listed in `notProvided`. Behaviour rules live in `worker/prompt.js` (kept separate from the knowledge). After changing data run `npm test`; see `docs/BACKEND.md` for deployment.

How the shopkeeper answers without an AI (catalogue mode), the phase 20 question-and-answer audit, the SOPP Agents hub links and the
easter eggs are in [`docs/SHOPKEEPER.md`](SHOPKEEPER.md).

## 10. Decorative artwork

The fictional bands, posters, stickers and filler covers are generated in `src/scene/artwork.js` (`DECOR_BANDS`, `DECOR_PALETTES`, `POSTER_DEFS`, `drawStickerAtlas`). They are scenery, **not deliverables**:

- Three posters are décor nods to Adam's own projects ("Winehouse", "RAPMAP", "#JUGAR SI QUIERES"): a `project` field gives the id of the project record they point to. Their small print says "DÉCOR", the poster dialog says it again (FR / EN) and offers a "See the real project" button that takes the visitor to the real record. The other five posters are fictional bands.
- A few stickers name projects too (`WINEHOUSE`, `RAPMAP`, `#JUGAR SI QUIERES`, `SWIM SYNC`, `EXPO DATA`, `SOPP24`): typographic shop stickers, not the projects' real identities.
- **Davis Miles and STORY.** stay off the walls, posters and stickers while `confirmed: false` in `src/data/music.js` / `profile.music.projects`: they only appear as the two records on the About shelf, flagged "to confirm". (They used to be on a poster and a sticker; removed in Dec. 2026.)
- Used-stock details are part of the decorative covers (`secondHand` in `artwork.js`): price stickers written in marker, ring wear, dog-eared corners, a mended seam. Project sleeves are never priced or damaged.
- Hand-written prices and notes (`PRICE_STARS`, `TAPE_LABELS` in `src/scene/shopfit.js`, localized) and the shop dressing of `src/scene/dressing.js`: CDs and cassettes in the cube shelf, stickers on the furniture, and the shopkeeper's objects with a short story (cash register, personal cassette stereo, day-one photo, orders notebook, the "Winehouse" cassette easter egg). Their texts are in `src/core/i18n.js` (`story.<id>.title` / `.text`, FR and EN); they are décor stories about the fictional shop, never facts about Adam. Add one: an object in `dressing.js` (`storyRoot(ctx, "<id>", ...)`) and its two strings per language.

Edit those arrays to change the look.

## 11. Provisional vs final

| Item | State |
| --- | --- |
| Project sleeves, back covers, inner spreads | Generated, provisional (`visualStatus`). |
| Decorative covers, posters, stickers, prices, shop dressing and its stories | Generated scenery, permanent unless you change it. |
| Davis Miles / STORY. sleeves | Generated placeholders; visuals and details to confirm. |
| App cases | Generated from name/category; no screenshots. |
| CV, email, social links, Master 2 title/institution/date | Pending (`PROFILE_PENDING`). |
| Project years (8 of 10) | `null` until provided. |
