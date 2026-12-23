// Guards for the UI layer and the type system (art direction v2): no orphan or retired fonts, FR/EN parity of the interface
// strings, and every translation key used by the markup or the UI modules exists. Plain node:test, no browser needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFile(path.join(root, p), "utf8");
const FAMILIES = ["Unbounded", "Space Grotesk", "JetBrains Mono"];

async function walk(dir, out = []) {
  for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) await walk(rel, out);
    else out.push(rel);
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ fonts

test("fonts: fonts.css declares only the v2 type system and every file it names exists", async () => {
  const css = await read("assets/fonts/fonts.css");
  const families = [...css.matchAll(/font-family:\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(families.length >= 8, "expected the Unbounded / Space Grotesk / JetBrains Mono faces");
  // (phase 23: plus the canvas's two alias names, "Unbounded Black" / "Unbounded Bold", on the same Unbounded files)
  for (const family of new Set(families)) assert.ok(FAMILIES.includes(family) || /^Unbounded (Black|Bold)$/.test(family), `unexpected family "${family}" in fonts.css`);
  const files = [...css.matchAll(/url\("([^"]+\.woff2)"\)/g)].map((m) => m[1]);
  const onDisk = new Set((await readdir(path.join(root, "assets/fonts"))).filter((f) => f.endsWith(".woff2")));
  for (const file of files) assert.ok(onDisk.has(file), `fonts.css references a missing file: ${file}`);
  // nothing else may sit in assets/fonts (orphans are dead weight, and an unlicensed leftover would still be served by Pages)
  for (const file of onDisk) assert.ok(files.includes(file), `orphan font file not referenced by fonts.css: ${file}`);
});

// Phase 23: assets/fonts holds subsets built by scripts/fonts.mjs (tests/fonts.test.mjs checks them glyph by glyph); their source cuts
// come from the @fontsource packages
test("fonts: package.json's @fontsource packages are the sources of the shipped subsets (and vendor.mjs, if it lists fonts, names them)", async () => {
  const onDisk = (await readdir(path.join(root, "assets/fonts"))).filter((f) => f.endsWith(".woff2")).sort();
  const pkgOf = (file) => file.replace(/-latin-\d+-normal\.woff2$/, "");
  const pkg = JSON.parse(await read("package.json"));
  const declared = Object.keys(pkg.devDependencies || {}).filter((n) => n.startsWith("@fontsource/")).sort();
  assert.deepEqual(declared, [...new Set(onDisk.map((f) => `@fontsource/${pkgOf(f)}`))].sort(), "package.json @fontsource devDependencies differ from the shipped families");
  const vendor = await read("scripts/vendor.mjs");
  const listed = new Set([...vendor.matchAll(/\["([a-z-]+)",\s*"([a-z0-9-]+)"\]/g)].map((m) => `${m[2]}.woff2`));
  if (listed.size) for (const f of onDisk) assert.ok(listed.has(f), `vendor.mjs does not list the source cut of ${f}`);
});

test("fonts: no retired family is named in the shipped markup, styles or UI / scene code", async () => {
  const retired = /\b(Poppins|Anton|Caveat|Permanent Marker|Special Elite|Playfair Display|Dirtyline)\b/;
  const files = ["index.html", "texte.html", "text.html", "styles/app.css", "styles/text.css", ...(await walk("src")).filter((f) => f.endsWith(".js") && !f.startsWith("src/data/"))];
  for (const file of files) {
    const hit = (await read(file)).match(retired);
    assert.equal(hit, null, `${file} still names the retired family "${hit && hit[0]}"`);
  }
});

// ------------------------------------------------------------------------------------------------ i18n

async function stringTables() {
  const src = await read("src/core/i18n.js");
  const start = src.indexOf("const STRINGS = {");
  const split = src.indexOf("\n  en: {", start);
  const end = src.indexOf("\n};", split);
  assert.ok(start >= 0 && split > start && end > split, "could not locate the FR / EN tables in i18n.js");
  const keys = (block) => [...block.matchAll(/^\s*"([^"]+)":/gm)].map((m) => m[1]);
  return { fr: keys(src.slice(start, split)), en: keys(src.slice(split, end)) };
}

test("i18n: the FR and EN interface tables have the same keys and no duplicates", async () => {
  const { fr, en } = await stringTables();
  assert.ok(fr.length > 100, "the French table looks empty");
  assert.equal(new Set(fr).size, fr.length, "duplicate key in the French table");
  assert.equal(new Set(en).size, en.length, "duplicate key in the English table");
  assert.deepEqual(fr.filter((k) => !en.includes(k)), [], "keys missing from the English table");
  assert.deepEqual(en.filter((k) => !fr.includes(k)), [], "keys missing from the French table");
});

test("i18n: every key used by index.html and the UI modules exists", async () => {
  const { fr } = await stringTables();
  const known = new Set(fr);
  const used = new Map();
  const note = (key, where) => { if (key && !key.endsWith(".")) used.set(key, where); };
  const html = await read("index.html");
  for (const m of html.matchAll(/\bdata-i18n(?:-aria|-title|-placeholder)?="([^"]+)"/g)) note(m[1], "index.html");
  const modules = ["src/app.js", ...(await walk("src/ui"))].filter((f) => f.endsWith(".js"));
  for (const file of modules) {
    for (const m of (await read(file)).matchAll(/(?<![\w.$])t\(\s*["']([\w.-]+)["']/g)) note(m[1], file);
  }
  assert.ok(used.size > 40, "expected to find the translation keys of the UI");
  for (const [key, where] of used) assert.ok(known.has(key), `${where} uses the unknown i18n key "${key}"`);
});

// ------------------------------------------------------------------------------------------------ css

test("css: every custom property read without a fallback is defined somewhere in app.css", async () => {
  const css = await read("styles/app.css");
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const missing = new Set();
  for (const m of css.matchAll(/var\(\s*(--[\w-]+)\s*([,)])/g)) if (m[2] === ")" && !defined.has(m[1])) missing.add(m[1]);
  assert.deepEqual([...missing], [], "custom properties used but never defined (typo?)");
  // the palette tokens of ART_DIRECTION.md section 2 must all exist on :root
  const root = css.slice(css.indexOf(":root {"), css.indexOf("}", css.indexOf(":root {")));
  for (const token of ["ink", "paper", "sun", "coral", "cyan", "violet", "mint", "sky"]) assert.match(root, new RegExp(`--${token}:`), `--${token} missing from :root`);
});

test("css: the three font stacks lead with the type-system families and no url() is root-relative", async () => {
  const css = await read("styles/app.css");
  assert.equal(/url\(\s*["']?\/(?!\/)/.test(css), false, "root-relative url() breaks GitHub Pages sub-path hosting");
  const stacks = [...css.matchAll(/--f-(?:display|ui|mono):\s*([^;]+);/g)].map((m) => m[1]);
  assert.equal(stacks.length, 3, "expected the three --f-* font stacks");
  assert.match(stacks[0], /^"Unbounded"/);
  assert.match(stacks[1], /^"Space Grotesk"/);
  assert.match(stacks[2], /^"JetBrains Mono"/);
});
