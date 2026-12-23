// Project checks: `npm run check`. Plain Node ESM, no dependencies.
//  (a) syntax of every JS module  (b) data integrity  (c) static paths in index.html (GitHub Pages sub-path safe)
//  (d) secret scan                (e) payload sizes
//  phase 20: (b) also checks every project / application / profile field against the documented schema (docs/CONTENT.md): unknown
//  fields (a typo), FR / EN pairs at any depth (a missing translation), the optional media fields and their files, a broken project id
//  in the code's per-project tables, the `confirmed` flag on every historical fact; (f) the site's safety rules (no third-party
//  tracker or remote script, external links in a new tab carry rel="noopener", the Content-Security-Policy of every page).
import { spawnSync } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rel = (p) => path.relative(root, p).split(path.sep).join("/");
const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);
const section = (title) => console.log("\n== " + title);

async function walk(dir, { skip = [] } = {}) {
  const out = [];
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (skip.includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full, { skip }));
    else out.push(full);
  }
  return out;
}

// ---------------------------------------------------------------- (a) syntax
section("(a) JavaScript syntax (node --check)");
{
  let count = 0;
  const files = [];
  for (const dir of ["src", "worker", "scripts", "tests"]) {
    for (const file of await walk(path.join(root, dir))) if (/\.(m?js)$/.test(file)) files.push(file);
  }
  for (const file of files) {
    const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    count++;
    if (result.status !== 0) fail(`syntax error in ${rel(file)}:\n${(result.stderr || "").trim().split("\n").slice(0, 6).join("\n")}`);
  }
  console.log(`${count} files checked`);
}

// ---------------------------------------------------------------- (b) data integrity
section("(b) Data integrity");
try {
  const load = (p) => import(pathToFileURL(path.join(root, p)).href);
  const { PROJECTS, CATEGORIES } = await load("src/data/projects.js");
  const { APPLICATIONS } = await load("src/data/applications.js");
  const { PROFILE, PROFILE_PENDING } = await load("src/data/profile.js");

  const dupes = (list, key) => list.map((x) => x[key]).filter((v, i, a) => a.indexOf(v) !== i);
  for (const key of ["id", "slug"]) {
    const d = dupes(PROJECTS, key);
    if (d.length) fail(`duplicate project ${key}: ${[...new Set(d)].join(", ")}`);
  }
  const dc = dupes(CATEGORIES, "id");
  if (dc.length) fail(`duplicate category id: ${dc.join(", ")}`);
  const da = dupes(APPLICATIONS, "id");
  if (da.length) fail(`duplicate application id: ${da.join(", ")}`);

  const categoryIds = new Set(CATEGORIES.map((c) => c.id));
  for (const c of CATEGORIES) if (!c.fr || !c.en) fail(`category ${c.id}: missing fr/en label`);
  const nonEmpty = (v) => typeof v === "string" && v.trim().length > 0;
  for (const p of PROJECTS) {
    const where = `project "${p.id}"`;
    if (!nonEmpty(p.id) || !nonEmpty(p.slug)) fail(`${where}: id and slug are required`);
    for (const field of ["title", "short"]) {
      if (!p[field] || !nonEmpty(p[field].fr) || !nonEmpty(p[field].en)) fail(`${where}: ${field} needs non-empty fr and en`);
    }
    if (!Array.isArray(p.categories) || p.categories.length === 0) fail(`${where}: categories must be a non-empty array`);
    else for (const id of p.categories) if (!categoryIds.has(id)) fail(`${where}: unknown category "${id}"`);
    if (p.year !== null && p.year !== undefined && !Number.isInteger(p.year)) fail(`${where}: year must be an integer or null`);
    if (p.artwork && (!Array.isArray(p.artwork) || p.artwork.length !== 3 || !p.artwork.every((c) => /^#[0-9a-f]{6}$/i.test(c)))) fail(`${where}: artwork must be 3 hex colours`);
    for (const field of ["context", "challenge", "goals", "role", "outcome"]) {
      const v = p[field];
      if (v && (typeof v !== "object" || (v.fr && !v.en) || (v.en && !v.fr))) fail(`${where}: ${field} must provide both fr and en`);
    }
    if (p.work) for (const lang of ["fr", "en"]) if (!Array.isArray(p.work[lang])) fail(`${where}: work.${lang} must be an array`);
  }
  // ---- phase 20: the schema of docs/CONTENT.md
  const PROJECT_FIELDS = new Set(["id", "slug", "year", "categories", "artwork", "title", "short", "context", "challenge", "goals", "role", "work",
    "skills", "skillsEn", "tools", "collaborators", "outcome", "visualStatus", "cover", "images", "videos", "documents", "links", "externalUrl", "status"]);
  const localOrHttps = (where, url) => {
    if (!nonEmpty(url)) { fail(`${where}: empty path / URL`); return; }
    if (/^https:\/\//.test(url)) return;
    if (/^(http:|\/)/.test(url)) { fail(`${where}: "${url}" must be https:// or a relative path (GitHub Pages sub-path)`); return; }
    if (!existsSync(path.join(root, url.split(/[?#]/)[0]))) fail(`${where}: file not found: ${url}`);
  };
  const pair = (where, v, { required = false } = {}) => {
    if (v == null) { if (required) fail(`${where}: needs fr and en`); return; }
    if (typeof v !== "object" || !nonEmpty(v.fr) || !nonEmpty(v.en)) fail(`${where}: needs a non-empty fr AND en`);
  };
  // any object, at any depth, that has one of fr / en but not the other is a missing translation
  const bilingual = (where, value, seen = new Set()) => {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    if (!Array.isArray(value) && ("fr" in value || "en" in value)) {
      const fr = value.fr, en = value.en;
      const blank = (x) => x == null || (typeof x === "string" && !x.trim()) || (Array.isArray(x) && !x.length);
      if (blank(fr) !== blank(en)) fail(`${where}: ${blank(fr) ? "fr" : "en"} is missing (the other language has it)`);
      if (Array.isArray(fr) && Array.isArray(en) && fr.length !== en.length) fail(`${where}: fr has ${fr.length} items, en ${en.length}`);
    }
    for (const [k, v] of Object.entries(value)) bilingual(`${where}.${k}`, v, seen);
  };
  const { MUSIC_PROJECTS } = await load("src/data/music.js");
  for (const p of PROJECTS) {
    const where = `project "${p.id}"`;
    for (const key of Object.keys(p)) if (!PROJECT_FIELDS.has(key)) fail(`${where}: unknown field "${key}" (a typo? the fields are listed in docs/CONTENT.md)`);
    bilingual(where, p);
    if ((p.skills || []).length !== (p.skillsEn || []).length) fail(`${where}: skills (${(p.skills || []).length}) and skillsEn (${(p.skillsEn || []).length}) must match one to one`);
    if (p.visualStatus !== undefined && !["provisional", "final"].includes(p.visualStatus)) fail(`${where}: visualStatus must be "provisional" or "final"`);
    // (no part of the site filters on a publication status yet: a "draft" would still be published, so it is refused rather than ignored)
    if (p.status !== undefined && p.status !== "published") fail(`${where}: status "${p.status}" is not supported (only "published"; to hold a project back, keep it out of PROJECTS)`);
    if (p.externalUrl != null && !/^https:\/\/[^\s]+$/.test(p.externalUrl)) fail(`${where}: externalUrl must be https or null`);
    if (p.cover != null) {
      if (typeof p.cover !== "object") fail(`${where}: cover must be { front, back }`);
      else for (const side of ["front", "back"]) if (p.cover[side] != null) localOrHttps(`${where}: cover.${side}`, p.cover[side]);
    }
    // images: { src, alt: { fr, en } } (shown in the liner notes); links / documents / videos: { url, label: { fr, en } } (link list)
    for (const kind of ["images", "videos", "documents", "links"]) {
      if (p[kind] == null) continue;
      if (!Array.isArray(p[kind])) { fail(`${where}: ${kind} must be an array`); continue; }
      p[kind].forEach((m, i) => {
        if (!m || typeof m !== "object") { fail(`${where}: ${kind}[${i}] must be an object`); return; }
        const image = kind === "images";
        localOrHttps(`${where}: ${kind}[${i}].${image ? "src" : "url"}`, image ? m.src : m.url);
        pair(`${where}: ${kind}[${i}].${image ? "alt" : "label"}`, image ? m.alt : m.label, { required: true });
      });
    }
    if (p.tools != null && (!Array.isArray(p.tools) || !p.tools.every(nonEmpty))) fail(`${where}: tools must be an array of names (software names are the same in both languages)`);
  }
  for (const a of APPLICATIONS) bilingual(`application "${a.id}"`, a);
  bilingual("profile", PROFILE);
  for (const m of MUSIC_PROJECTS || []) bilingual(`music project "${m.id}"`, m);
  // every historical fact carries its flag: `confirmed: true` (shown as a fact) or `false` (flagged "to be confirmed", kept out of
  // the AI's verified facts and of the structured data)
  const facts = [
    ...(PROFILE.education || []).map((x) => [`profile.education "${x.id}"`, x]),
    ...(PROFILE.experience || []).map((x) => [`profile.experience "${x.id}"`, x]),
    ...(PROFILE.music?.projects || []).map((x) => [`profile.music.projects "${x.id}"`, x]),
    ...(PROFILE.music?.historical ? [["profile.music.historical", PROFILE.music.historical]] : []),
    ...(MUSIC_PROJECTS || []).map((x) => [`music.js "${x.id}"`, x])
  ];
  for (const [where, x] of facts) if (typeof x.confirmed !== "boolean") fail(`${where}: needs confirmed: true or false (an unconfirmed fact must say so)`);
  // the code's per-project tables (drawn sleeves, the catalogue's search words, the customers' pointing rule): a key that is no longer a
  // project id is a broken reference; a project without a drawn sleeve and without cover.front gets the generic sleeve
  const ids = new Set(PROJECTS.map((p) => p.id));
  const tableKeys = (code, start) => {
    const at = code.indexOf(start);
    if (at < 0) return null;
    let depth = 0, i = code.indexOf("{", at), body = "";
    for (; i < code.length; i++) { const ch = code[i]; if (ch === "{") depth++; if (ch === "}" && --depth === 0) break; if (depth === 1) body += ch; else if (depth > 1 && ch === "\n") body += ch; }
    return [...body.matchAll(/^\s{2}"?([a-z0-9][a-z0-9-]*)"?\s*[:(]/gm)].map((m) => m[1]);
  };
  const artwork = await readFile(path.join(root, "src/scene/artwork.js"), "utf8");
  const painted = tableKeys(artwork, "const COVER = {") || [];
  const aliases = tableKeys(await readFile(path.join(root, "src/ai/local-faq.js"), "utf8"), "const PROJECT_ALIASES = {") || [];
  for (const [file, keys] of [["src/scene/artwork.js COVER", painted], ["src/ai/local-faq.js PROJECT_ALIASES", aliases]]) {
    for (const k of keys) if (!ids.has(k)) fail(`${file}: "${k}" is not a project id (renamed or removed project?)`);
  }
  const exclude = (await readFile(path.join(root, "src/scene/talk-core.js"), "utf8")).match(/POINTER_EXCLUDE = new Set\(\[([^\]]*)\]/);
  for (const k of exclude ? [...exclude[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : []) if (!ids.has(k)) fail(`src/scene/talk-core.js POINTER_EXCLUDE: "${k}" is not a project id`);
  for (const p of PROJECTS) if (!painted.includes(p.id) && !p.cover?.front) warn(`project "${p.id}": no cover.front and no drawn sleeve in artwork.js: it gets the generic sleeve`);

  const used = new Set(PROJECTS.map((p) => p.categories?.[0]));
  for (const c of CATEGORIES) if (!used.has(c.id)) warn(`category "${c.id}" has no project (its bin is empty of featured records)`);

  const isHttp = (u) => typeof u === "string" && /^https?:\/\/[^\s]+$/.test(u);
  for (const a of APPLICATIONS) {
    if (!nonEmpty(a.name)) fail(`application ${a.id}: name required`);
    if (!isHttp(a.url)) fail(`application ${a.id}: url must be http(s)`);
    if (!isHttp(a.repository)) fail(`application ${a.id}: repository must be http(s)`);
    if (!a.description || !nonEmpty(a.description.fr) || !nonEmpty(a.description.en)) fail(`application ${a.id}: description needs fr and en`);
    if (!a.category || !nonEmpty(a.category.fr) || !nonEmpty(a.category.en)) fail(`application ${a.id}: category needs fr and en`);
  }
  if (APPLICATIONS.length > 8) warn(`${APPLICATIONS.length} applications: the SOPP Agents rack lays out 2 rows of 4 (see docs/CONTENT.md)`);

  if (!nonEmpty(PROFILE.name)) fail("profile.name required");
  for (const link of PROFILE.contact?.links || []) {
    if (!nonEmpty(link.id) || !nonEmpty(link.label)) fail("profile.contact.links: id and label required");
    if (link.url !== null && !/^https:\/\/[^\s]+$/.test(link.url)) fail(`profile link "${link.id}": url must be https or null`);
  }
  if (PROFILE.contact?.email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(PROFILE.contact.email)) fail("profile.contact.email must be null or a valid address");
  if (PROFILE.cv?.url !== null && !nonEmpty(PROFILE.cv.url)) fail("profile.cv.url must be null or a path/URL");
  if (PROFILE.cv?.url && !/^https?:/.test(PROFILE.cv.url) && !existsSync(path.join(root, PROFILE.cv.url))) fail(`profile.cv.url points to a missing file: ${PROFILE.cv.url}`);

  console.log(`${PROJECTS.length} projects, ${CATEGORIES.length} categories, ${APPLICATIONS.length} applications`);
  section("Pending information (to be supplied by the owner)");
  const pending = PROFILE_PENDING || [];
  const width = Math.max(...pending.map((x) => x.length), 10);
  console.log("  " + "FIELD".padEnd(width) + "  STATE");
  for (const item of pending) console.log("  " + item.padEnd(width) + "  pending");
  const nullYears = PROJECTS.filter((p) => p.year == null).map((p) => p.id);
  if (nullYears.length) console.log(`  project years not provided: ${nullYears.join(", ")}`);
  const provisional = PROJECTS.filter((p) => p.visualStatus === "provisional").length;
  console.log(`  provisional sleeve artwork: ${provisional}/${PROJECTS.length}`);
} catch (error) {
  fail("data modules could not be imported: " + (error && error.message));
}

// ---------------------------------------------------------------- (c) static paths
section("(c) index.html paths");
{
  const indexPath = path.join(root, "index.html");
  if (!existsSync(indexPath)) warn("index.html not found: static path check skipped");
  else {
    const html = await readFile(indexPath, "utf8");
    const targets = new Set();
    for (const m of html.matchAll(/\b(?:src|href|poster|data-src)\s*=\s*["']([^"']+)["']/gi)) targets.add(m[1]);
    const importMap = html.match(/<script[^>]*type\s*=\s*["']importmap["'][^>]*>([\s\S]*?)<\/script>/i);
    if (importMap) {
      try {
        const map = JSON.parse(importMap[1]);
        for (const v of Object.values(map.imports || {})) targets.add(v);
        for (const scope of Object.values(map.scopes || {})) for (const v of Object.values(scope)) targets.add(v);
      } catch { fail("import map in index.html is not valid JSON"); }
    }
    let checked = 0;
    for (const target of targets) {
      if (/^(https?:|mailto:|tel:|data:|blob:|#|javascript:)/i.test(target) || target.startsWith("//")) continue;
      if (target.startsWith("/")) { fail(`root-relative path "${target}" breaks GitHub Pages sub-path hosting: use a relative path`); continue; }
      const file = path.join(root, target.split(/[?#]/)[0]);
      checked++;
      if (!existsSync(file)) fail(`index.html references a missing file: ${target}`);
    }
    // CSS url(...) in the stylesheets we ship
    for (const dir of ["styles", "assets"]) {
      for (const file of await walk(path.join(root, dir))) {
        if (!file.endsWith(".css")) continue;
        const css = await readFile(file, "utf8");
        for (const m of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
          const u = m[1];
          if (/^(https?:|data:|#)/i.test(u)) continue;
          if (u.startsWith("/")) { fail(`${rel(file)}: root-relative url(${u})`); continue; }
          checked++;
          if (!existsSync(path.resolve(path.dirname(file), u.split(/[?#]/)[0]))) fail(`${rel(file)}: missing file for url(${u})`);
        }
      }
    }
    // absolute "/..." paths inside JS modules that fetch local resources
    for (const file of await walk(path.join(root, "src"))) {
      if (!file.endsWith(".js")) continue;
      const code = await readFile(file, "utf8");
      for (const m of code.matchAll(/\b(?:fetch|import)\(\s*["'`](\/[^"'`/][^"'`]*)["'`]/g)) fail(`${rel(file)}: root-relative path "${m[1]}"`);
    }
    console.log(`${checked} local references verified`);
  }
}

// ---------------------------------------------------------------- (d) secrets
section("(d) Secret scan");
{
  const patterns = [
    [/\bsk-[A-Za-z0-9_-]{20,}/, "provider-style secret key (sk-...)"],
    [/\bsk-ant-[A-Za-z0-9_-]{10,}/, "Anthropic-style key"],
    [/(?:api[_-]?key|secret|token|password)["']?\s*[:=]\s*["'][A-Za-z0-9_\-./+=]{24,}["']/i, "long literal assigned to a key/secret/token/password"],
    [/Bearer\s+ey[A-Za-z0-9_-]{10,}/, "JWT bearer token"],
    [/-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/, "private key block"],
    [/\bghp_[A-Za-z0-9]{30,}/, "GitHub token"],
    [/\bAKIA[0-9A-Z]{16}\b/, "AWS access key id"]
  ];
  const skipDirs = ["node_modules", "vendor", ".git", ".wrangler"];
  const textExt = /\.(m?js|json|jsonc|html|css|md|txt|yml|yaml|xml|toml|example)$|^\.(env|dev\.vars)/;
  let scanned = 0;
  for (const file of await walk(root, { skip: skipDirs })) {
    const base = path.basename(file);
    if (!textExt.test(base) && !/^\.(env|dev\.vars)/.test(base)) continue;
    if (base === "package-lock.json" || base === "check.mjs") continue;
    const info = await stat(file);
    if (info.size > 2_000_000) continue;
    const text = await readFile(file, "utf8");
    scanned++;
    for (const [re, label] of patterns) {
      const m = text.match(re);
      if (m) fail(`possible secret in ${rel(file)}: ${label}`);
    }
  }
  // real env files must never be committed
  for (const name of [".env", ".dev.vars"]) if (existsSync(path.join(root, name))) warn(`${name} exists locally: make sure it stays untracked`);
  console.log(`${scanned} text files scanned`);
}

// ---------------------------------------------------------------- (e) sizes
section("(e) Payload sizes");
{
  const fmt = (n) => (n >= 1048576 ? (n / 1048576).toFixed(2) + " MB" : (n / 1024).toFixed(1) + " KB");
  for (const dir of ["vendor", "assets", "src", "styles"]) {
    const files = await walk(path.join(root, dir));
    let total = 0;
    const rows = [];
    for (const f of files) { const s = (await stat(f)).size; total += s; rows.push([rel(f), s]); }
    console.log(`${dir.padEnd(8)} ${String(files.length).padStart(3)} files  ${fmt(total)}`);
    if (dir === "vendor" || dir === "assets") rows.sort((a, b) => b[1] - a[1]).slice(0, 4).forEach(([f, s]) => console.log(`           ${f}  ${fmt(s)}`));
    if (dir === "assets") {
      // the cast is drawn (assets/sprites/characters); the rigged 3D characters (assets/characters) are only fetched with
      // ?chars=3d (or when the drawings fail to load): judge the default payload without them
      const sum = (list) => list.reduce((n, [, size]) => n + size, 0);
      const chars3d = sum(rows.filter(([f]) => f.startsWith("assets/characters/")));
      const sprites = rows.filter(([f]) => f.startsWith("assets/sprites/characters/"));
      const spritesLow = sum(sprites.filter(([f]) => f.includes(".low."))), spritesMain = sum(sprites) - spritesLow;
      console.log(`           (drawn cast: ${fmt(spritesMain)} on medium/high, ${fmt(spritesLow)} on low; 3D characters, ?chars=3d only: ${fmt(chars3d)})`);
      const hi = chars3d + spritesLow;   // not part of the medium tier's payload
      // the baked shop (assets/shop) is the environment: medium/high fetch the GLB, the 2K lightmap and the 1K textures; low fetches the
      // GLB, the 1K lightmap and the 512 px textures. Budget (docs/PERFORMANCE.md): about 8 MB for everything the medium tier loads.
      // (textures in WebP; the GLB is loaded gzipped where the browser can inflate it, so shop.glb itself, the fallback, is not
      // counted when shop.glb.gz exists; the interior placeholder sheet is part of every tier's load)
      const hasGz = rows.some(([f]) => f === "assets/shop/shop.glb.gz");
      const shop = rows.filter(([f]) => f.startsWith("assets/shop/") && !(hasGz && f === "assets/shop/shop.glb"));
      // (low: the 1K interior and 512 px exterior lightmaps, the -512 variant of every texture that has one, no normal / roughness maps)
      const has512 = new Set(shop.filter(([f]) => /-512\.(jpg|webp)$/.test(f)).map(([f]) => f.replace(/-512\.(jpg|webp)$/, ".$1")));
      const shopLow = shop.filter(([f]) => /lightmap-2k|lightmap-ext\.webp$|-[nr]\.(jpg|webp)$/.test(f) || has512.has(f)).reduce((n, [, size]) => n + size, 0);
      const shopAll = shop.reduce((n, [, size]) => n + size, 0);
      const shopMedium = shopAll - shop.filter(([f]) => /lightmap-1k|lightmap-ext-512|-512\.(jpg|webp)$/.test(f)).reduce((n, [, size]) => n + size, 0);
      console.log(`           (baked shop: ${fmt(shopMedium)} on medium/high, ${fmt(shopAll - shopLow)} on low)`);
      if (shopMedium > 8 * 1048576) warn(`the baked shop is ${fmt(shopMedium)} on the medium tier: over the 8 MB budget`);
      if (total - hi - shopAll > 3 * 1048576) warn(`assets/ is ${fmt(total - hi - shopAll)} without the 3D characters, the low-tier drawings and the baked shop: consider optimising`);
    }
  }
}

// ---------------------------------------------------------------- (f) safety rules
section("(f) Trackers, external links, Content-Security-Policy");
{
  const TRACKERS = /googletagmanager|google-analytics|gtag\(|\bga\(['"]create|facebook\.net|connect\.facebook|hotjar|clarity\.ms|plausible\.io|matomo|segment\.(io|com)|mixpanel|doubleclick|fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com|cdnjs/i;
  const shipped = [];
  for (const file of ["index.html", "texte.html", "text.html", "404.html"]) if (existsSync(path.join(root, file))) shipped.push(path.join(root, file));
  for (const dir of ["src", "styles"]) for (const file of await walk(path.join(root, dir))) if (/\.(js|css|html)$/.test(file)) shipped.push(file);
  let blank = 0;
  for (const file of shipped) {
    const text = await readFile(file, "utf8");
    const m = text.match(TRACKERS);
    if (m) fail(`${rel(file)}: third-party tracker / remote resource "${m[0]}" (everything is self-hosted; see docs/ARCHITECTURE.md, security)`);
    // a link that opens a new tab must not hand the opener to the other site (HTML attributes, and the h() helper's { target, rel })
    for (const tag of text.matchAll(/<a\b[^>]*target=["']_blank["'][^>]*>/gi)) { blank++; if (!/rel=["'][^"']*noopener/i.test(tag[0])) fail(`${rel(file)}: target="_blank" without rel="noopener": ${tag[0].slice(0, 90)}`); }
    for (const obj of text.matchAll(/\{[^{}]*target:\s*["']_blank["'][^{}]*\}/g)) { blank++; if (!/rel:\s*["'][^"']*noopener/.test(obj[0])) fail(`${rel(file)}: target "_blank" without rel "noopener": ${obj[0].slice(0, 90)}`); }
    if (/window\.open\(/.test(text) && !/noopener/.test(text)) fail(`${rel(file)}: window.open without "noopener"`);
  }
  // every page carries a policy; index.html's must allow its own inline scripts by hash (scripts/sync-static.mjs keeps it in step)
  for (const file of ["index.html", "texte.html", "text.html", "404.html"]) {
    const html = existsSync(path.join(root, file)) ? await readFile(path.join(root, file), "utf8") : "";
    const policy = (html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/) || [])[1];
    if (!policy) { fail(`${file}: no Content-Security-Policy <meta> (run npm run sync)`); continue; }
    const directives = Object.fromEntries(policy.replace(/&#39;|&apos;/g, "'").split(";").map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([k, ...v]) => [k, v]));
    if (!directives["object-src"]?.includes("'none'") && !directives["default-src"]?.includes("'none'")) fail(`${file}: the policy must forbid plugins (object-src 'none')`);
    if (!directives["base-uri"]) fail(`${file}: the policy must set base-uri`);
    if ((directives["script-src"] || []).includes("'unsafe-inline'") || (directives["script-src"] || []).includes("'unsafe-eval'")) fail(`${file}: script-src must not allow 'unsafe-inline' / 'unsafe-eval'`);
    if (html.indexOf("Content-Security-Policy") > html.search(/<script/i) && /<script/i.test(html)) fail(`${file}: the policy <meta> must come before the first <script>`);
  }
  // the social cards and the canonical URL agree (a fork or a custom domain changes them together, docs/DEPLOY.md)
  {
    const html = await readFile(path.join(root, "index.html"), "utf8");
    const base = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
    if (!base || !/^https:\/\/.+\/$/.test(base)) fail('index.html: <link rel="canonical"> must be the site\'s https URL, ending with "/"');
    else for (const m of html.matchAll(/<meta (?:property|name)="(og:url|og:image|twitter:image)" content="([^"]+)">/g)) if (!m[2].startsWith(base)) fail(`index.html: ${m[1]} "${m[2]}" is not under the canonical URL ${base}`);
    for (const m of html.matchAll(/<meta (?:property|name)="(og:image|twitter:image)" content="([^"]+)">/g)) if (base && m[2].startsWith(base) && !existsSync(path.join(root, m[2].slice(base.length)))) fail(`index.html: ${m[1]} points to a missing file`);
  }
  console.log(`${shipped.length} shipped files scanned, ${blank} new-tab links checked`);
}

// ---------------------------------------------------------------- (g) the tree-shaken three.js
section("(g) three.js exports used vs vendored");
{
  // vendor/three.module.min.js keeps only the exports the site imports (scripts/vendor.mjs): a class used for the first time must be
  // re-vendored, or it is `undefined` at run time (a crash on the tier or page that uses it, which no other check would see)
  const { threeNamesUsed, bundleExports } = await import(pathToFileURL(path.join(root, "scripts/three-usage.mjs")).href);
  const { names, where } = await threeNamesUsed(root);
  const shipped = bundleExports(await readFile(path.join(root, "vendor/three.module.min.js"), "utf8"));
  let full = null;
  try { full = await import(pathToFileURL(path.join(root, "node_modules/three/build/three.module.js")).href); } catch { /* not installed: only compare with the bundle */ }
  for (const n of names) {
    if (shipped.has(n)) continue;
    if (full && !(n in full)) warn(`${where.get(n)}: "${n}" is not a three.js export (typo?)`);
    else fail(`${where.get(n)}: three.js "${n}" is used but not in vendor/three.module.min.js: run \`npm run vendor\``);
  }
  console.log(`${names.size} three.js names used, ${shipped.size} exported by the vendored build`);
}

console.log("");
for (const w of warnings) console.log("warning: " + w);
if (errors.length) {
  for (const e of errors) console.error("ERROR: " + e);
  console.error(`\n${errors.length} problem(s) found.`);
  process.exit(1);
}
console.log(`OK (${warnings.length} warning${warnings.length === 1 ? "" : "s"}).`);
