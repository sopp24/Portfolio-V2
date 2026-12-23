// Phase 23: the web fonts are subsets (scripts/fonts.mjs): every character the site uses that a face has must be in its subset, the
// shipped files are the ones the build wrote (a re-copy of the full cuts, e.g. by an older vendor step, shows here), fonts.css declares
// exactly them with font-display: swap, the pages preload only faces the first view draws, and the OFL notices travel with them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectCodepoints } from "../scripts/font-chars.mjs";
import { woff2Cmap } from "./woff2-cmap.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FONTS = path.join(root, "assets/fonts");
const manifest = JSON.parse(readFileSync(path.join(FONTS, "subset.json"), "utf8"));
const ch = (c) => `${String.fromCodePoint(c)} (U+${c.toString(16).toUpperCase().padStart(4, "0")})`;

test("fonts: every used character a face has is in its subset (else: npm run fonts)", () => {
  const used = collectCodepoints(root);
  for (const [file, info] of Object.entries(manifest.files)) {
    const cmap = woff2Cmap(readFileSync(path.join(FONTS, file)));
    const absent = new Set(info.absent);
    const missing = used.filter((c) => !cmap.has(c) && !absent.has(c));
    assert.deepEqual(missing.map(ch), [], `${file}: used but not in the subset`);
    // the basics, whatever the sources say
    for (const s of "AZaz09éèàçœÉÀÇŒ’«»–—…€") assert.ok(cmap.has(s.codePointAt(0)), `${file} has ${s}`);
  }
});

test("fonts: the shipped files are the subset build, and only those", () => {
  const shipped = readdirSync(FONTS).filter((f) => f.endsWith(".woff2")).sort();
  assert.deepEqual(shipped, Object.keys(manifest.files).sort(), "assets/fonts holds exactly the built faces");
  for (const [file, info] of Object.entries(manifest.files)) {
    const sha = createHash("sha256").update(readFileSync(path.join(FONTS, file))).digest("hex");
    assert.equal(sha, info.sha256, `${file} is not the subset build (npm run fonts)`);
  }
  assert.equal(manifest.hinting, false);
});

test("fonts: fonts.css declares the built faces with font-display: swap; preloads are built faces the intro draws", () => {
  const css = readFileSync(path.join(FONTS, "fonts.css"), "utf8");
  const faces = [...css.matchAll(/@font-face \{([^}]*)\}/g)].map((m) => m[1]);
  assert.equal(faces.length, Object.keys(manifest.files).length + 2, "the built faces + the two canvas aliases");
  for (const f of faces) assert.match(f, /font-display: swap/);
  for (const file of Object.keys(manifest.files)) assert.ok(css.includes(`url("${file}")`), `${file} declared`);
  for (const page of ["index.html", "text.html", "texte.html"]) {
    const html = readFileSync(path.join(root, page), "utf8");
    for (const m of html.matchAll(/<link rel="preload" href="assets\/fonts\/([^"]+)"/g)) assert.ok(manifest.files[m[1]], `${page} preloads ${m[1]}, which is not shipped`);
  }
  // the intro's title (Unbounded 900), its text (Space Grotesk 500) and its status line (JetBrains Mono 500)
  const index = readFileSync(path.join(root, "index.html"), "utf8");
  for (const f of ["unbounded-latin-900-normal.woff2", "space-grotesk-latin-500-normal.woff2", "jetbrains-mono-latin-500-normal.woff2"]) assert.ok(index.includes(`assets/fonts/${f}`), `index preloads ${f}`);
});

test("fonts: the SIL OFL notice of each family ships with it, and none has a Reserved Font Name", () => {
  for (const fam of new Set(Object.keys(manifest.files).map((f) => f.replace(/-latin-.*/, "")))) {
    const lic = path.join(FONTS, `OFL-${fam}.txt`);
    assert.ok(existsSync(lic), lic);
    const text = readFileSync(lic, "utf8");
    assert.match(text, /SIL Open Font License, Version 1\.1/);
    // a Reserved Font Name is declared after the copyright line ("with Reserved Font Name ..."): a subset could not keep the name then
    assert.doesNotMatch(text.split("\n")[0], /Reserved Font Name/i, `${fam}: Reserved Font Name`);
  }
});

// the scripts' font loads (artwork.js FONT_REQUESTS, prefetch.js) name shipped faces: a weight that is not shipped would fall back to the
// nearest one (no error, no extra file), but the list would say something untrue about what is waited for
test("fonts: the scripts load only shipped faces (or the canvas aliases)", () => {
  const shipped = new Set(Object.values(manifest.files).map((f) => `${f.weight} ${f.family}`));
  for (const file of ["src/scene/artwork.js", "src/scene/prefetch.js"]) {
    const src = readFileSync(path.join(root, file), "utf8");
    const loads = [...src.matchAll(/'(\d{3}) \d+px "([^"]+)"'/g)];
    assert.ok(loads.length, `${file}: font loads found`);
    for (const [, w, fam] of loads) assert.ok(/^Unbounded (Black|Bold)$/.test(fam) || shipped.has(`${w} ${fam}`), `${file}: ${w} "${fam}" is not a shipped face`);
  }
});
