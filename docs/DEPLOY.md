# Run, check and deploy

## Local

```bash
npm install          # dev dependencies only (three, esbuild, fonts): the site itself has no build step
npm run dev          # static server on http://localhost:8080/ (PORT=9000 npm run dev to change)
npm run check        # syntax, data, paths, secrets, sizes
npm test             # node:test (shopkeeper knowledge, local FAQ, Worker, client)
```

`npm run vendor` regenerates `vendor/three.module.min.js`, `vendor/three-addons.min.js`, `assets/fonts/*.woff2` and the font licences `assets/fonts/OFL-*.txt` from `node_modules`. Run it **only** when upgrading `three` or the fonts (edit `package.json` first), then re-test visually. Commit the regenerated files.

URL parameters: `?quality=high|medium|low` forces a tier (also stored as `store.quality` in localStorage when the governor steps down). Use `tests/visual/harness.html?quality=medium&lang=fr` for the bare world.

Opening `index.html` through `file://` does not work (ES modules + import map); use `npm run dev`.

## From a fresh clone to a published site

Nothing is built: the repository is the site. What has to run is the checks.

```bash
git clone https://github.com/sopp24/Portfolio-V2.git && cd Portfolio-V2
npm ci                      # dev tools only (three and the fonts' sources, esbuild for `npm run vendor`)
npm run check               # syntax, data and content schema, paths, secrets, trackers, CSP, sizes, generated files up to date
npm test                    # unit tests (data, text version, UI strings, audio, AI client and Worker)
npm run dev                 # http://localhost:8080/ — then open /, /?mode=2d, /texte.html, /text.html and /no/such/page (the 404)
# optional, needs Playwright's Chromium (npx playwright install chromium) and the dev server running:
npm run a11y -- --skip-3d   # axe-core on the text pages, the intro, the 2D collection and the panels
```

Then, once per repository: **Settings → Pages → Build and deployment → Source: "GitHub Actions"**, and push to `main`. The workflow
publishes in about two minutes; the URL is in the run's summary and under Settings → Pages.

**Another repository name, a fork or a custom domain:** the site's address lives in one place, `<link rel="canonical">` in
`index.html` (plus the `og:url` / `og:image` / `twitter:image` tags next to it, which `npm run check` requires to be under it). Change it,
run `npm run sync` (it regenerates `texte.html`, `text.html`, `404.html`, `robots.txt`, `sitemap.xml` and the JSON-LD from it) and
`npm run check`. All other paths are relative and need nothing. For the AI backend, also update `ALLOWED_ORIGINS` (`wrangler.jsonc`).

## Environment variables

| Where | Variable | Secret? | Notes |
| --- | --- | --- | --- |
| Frontend (GitHub Pages) | none | — | The only setting is public: the Worker's URL in `<meta name="assistant-endpoint">` (`index.html`); `npm run sync` adds its origin to the CSP's `connect-src` (`npm run check` fails until it has). |
| GitHub Actions | none | — | The Pages workflow uses only GitHub's own OIDC token (`id-token: write`). |
| Worker (Cloudflare) | `AI_API_KEY` | **yes** | `npx wrangler secret put AI_API_KEY` (or an untracked `.dev.vars` locally). Never in the repository. |
| Worker | `ALLOWED_ORIGINS`, `AI_PROVIDER`, `AI_MODEL`, `AI_BASE_URL`, `MAX_OUTPUT_TOKENS`, `RATE_LIMIT_PER_MINUTE`, `DAILY_REQUEST_BUDGET` | no | `wrangler.jsonc` `vars`; listed in `.env.example`. See `docs/BACKEND.md` §3. |

## GitHub Pages

The repository is `sopp24/Portfolio-V2`; the site URL is **https://sopp24.github.io/Portfolio-V2/**.

1. GitHub → Settings → Pages → **Build and deployment → Source: "GitHub Actions"** (one-time).
2. Merge/push to `main`. `.github/workflows/pages.yml` runs `npm ci`, `npm run check`, `npm test`, then publishes only the runtime files (`index.html`, `texte.html`, `text.html`, `404.html`, `styles/`, `src/`, `vendor/`, `assets/`, `robots.txt`, `sitemap.xml`, `.nojekyll`; Markdown files are left out). Docs, tests, worker and scripts are not published.
3. Other branches and pull requests run `.github/workflows/ci.yml` (same checks, no deploy).

**Sub-path safety.** The site is served from `/Portfolio-V2/`, so every local reference is relative (`./src/main.js`, `../fonts/...`). `npm run check` fails on a root-relative `/…` path in `index.html`, CSS `url()` or `fetch()`/`import()` calls. Keep it that way when adding files.

**What GitHub Pages does, and how the site copes** (GitHub's documented behaviour; the live site cannot be reached from the build
sandbox, so the headers below were not observed here):

| Pages behaviour | Consequence | How the site handles it |
| --- | --- | --- |
| Every file is served with `Cache-Control: max-age=600` and an ETag; no header can be configured | A file can be reused from the browser cache for up to 10 minutes after a deploy, without asking the server. File names are not hashed (no build step). | A visit that starts inside those 10 minutes may combine an old cached module with a new one. Low risk (only modules that changed and were cached within the last 10 minutes); if a module fails to load, the boot safety net shows the fallback with the text version, and a reload after 10 minutes is always consistent. Shipping hashed names would need a build step: not worth it at this scale. |
| Text files (HTML, JS, CSS, JSON, SVG) are compressed on the fly; binary types (`.glb`, images, fonts) are not | `shop.glb` (454 KB) would travel uncompressed | The shop ships `shop.glb.gz` (220 KB) next to it: `src/scene/shop.js` inflates it with `DecompressionStream`; a browser without it, or a failed request, loads the plain `shop.glb`. A server that answers with `Content-Encoding: gzip` (the dev server does not; some CDNs do) is detected by the GLB magic number. |
| Any missing path, at any depth, is answered with the site's `404.html` (status 404) | A relative link in it would break at `/Portfolio-V2/a/b/c` | `404.html` is generated with absolute links from the canonical URL, its own CSP and `noindex`; `npm run dev` serves it the same way. |
| No response headers can be set | No HSTS, `frame-ancestors`, `X-Frame-Options`, `Permissions-Policy`, CSP reporting | HTTPS is enforced by Pages itself (Settings → Pages → Enforce HTTPS). The CSP is a `<meta>` in every page (`npm run sync` writes it, see below). Being framed by another site cannot be prevented on Pages; nothing in the site acts on the visitor's behalf, so clickjacking has nothing to steal. |
| Jekyll processing | Files and folders starting with `_` would be dropped | `.nojekyll` is published. |

**Content-Security-Policy.** Every page carries one as `<meta http-equiv>` (generated by `scripts/sync-static.mjs`, verified by
`npm run check`). `index.html`: scripts only from the site itself, plus its three inline scripts by SHA-256 hash (the import map, the
modulepreload block, the boot safety net: any edit to them changes the hash, so run `npm run sync` after touching them), WebAssembly for
the GLB's meshopt decoder (`'wasm-unsafe-eval'`, no `eval`), the YouTube IFrame API (`www.youtube.com`, `s.ytimg.com`) and its player frame
(`www.youtube-nocookie.com`); `connect-src` is the site plus the assistant endpoint's origin; no plugins (`object-src 'none'`),
`base-uri 'self'`. Inline styles are allowed (`style-src 'unsafe-inline'`: the UI sets style attributes; an injected style cannot run script).
`texte.html`, `text.html`, `404.html`: no script at all (`default-src 'none'`). Checked in Chromium with a `securitypolicyviolation`
listener, the policy untouched: the intro, the shop at every tier (and procedural, with the stats overlay, with the 3D characters,
on a phone), the 2D collection, the text pages, the 404, the menu, the shopkeeper chat answering in catalogue mode (empty endpoint),
and the music: YouTube is unreachable from the sandbox, so its hosts were stubbed at the network layer in the shape of the real API
(`www.youtube.com/iframe_api` → a second script from `www.youtube.com/s/player/…` → an `<iframe>` on `www.youtube-nocookie.com/embed/…`):
no violation anywhere. Not observable here: requests the real YouTube player makes from inside its own frame (they are governed by
YouTube's page, not this policy) and any new host a future version of the API script might load; if the radio card shows its error
state, the browser console names the blocked URL: add that host to `appCsp()` in `scripts/sync-static.mjs`.

## AI backend (optional but required for a real AI)

GitHub Pages cannot hold a provider key. Deploy the Cloudflare Worker following `docs/BACKEND.md`, then put its URL in `index.html`:

```html
<meta name="assistant-endpoint" content="https://side-a-shopkeeper.<your-subdomain>.workers.dev">
```

and keep `ALLOWED_ORIGINS` in `wrangler.jsonc` limited to `https://sopp24.github.io`. Until then the site runs in catalogue mode and says so. Never commit a key; `.dev.vars` / `.env` are git-ignored and `npm run check` scans for common key patterns.

## Music (YouTube)

The soundtrack uses the official IFrame player and the video id `DEFAULT_VIDEO_ID` in `src/audio/youtube-music.js` (`mM1dIwGO00w` since 2026-12-16; `createAudioEngine({ youtubeVideoId })` can override it). Things to know: sound starts only after the visitor chooses "enter with sound"; the player must remain visible (≥ 200×200) per YouTube's policy; the random start only works if the stream exposes a DVR window; if embedding is disabled by the owner of the video the UI shows an error state. Details and limits: `src/audio/README.md`. None of this could be tested from the build sandbox.

## Custom domain later

Add a `CNAME` file containing the domain at the repository root *and* copy it in the workflow's "Assemble runtime files" step (or configure the domain in Settings → Pages), set DNS, then change the canonical URL and the three social-image / URL tags in `index.html`, run `npm run sync` (it rewrites `robots.txt`, `sitemap.xml`, the text pages, `404.html` and the JSON-LD from the canonical URL) and update `ALLOWED_ORIGINS` in `wrangler.jsonc`. No code change is needed: all paths are relative.

## Rollback

- Deployment: Actions → "Deploy to GitHub Pages" → re-run the workflow on a previous green commit, or `git revert` the bad commit on `main` and push.
- Worker: `npx wrangler rollback` (or redeploy a previous commit). Disabling the AI instantly is possible by removing the `assistant-endpoint` content (the site falls back to catalogue mode) — and/or deleting the `AI_API_KEY` secret.
- Vendor upgrade gone wrong: `git checkout <previous-commit> -- vendor package.json package-lock.json`.
