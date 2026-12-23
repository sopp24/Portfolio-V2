// Phase 23: builds the self-hosted web fonts, subset to the characters the site uses (scripts/font-chars.mjs), from the @fontsource
// packages in node_modules (the "latin" cuts), and writes assets/fonts/fonts.css and assets/fonts/subset.json (what was built, from what,
// with which tools; tests/fonts.test.mjs reads it). Usage: `npm run fonts` (PYTHON=/path/to/python to pick the interpreter).
//
// Tools: fontTools 4.55.3 (pyftsubset) + brotli 1.1.0 for WOFF2, e.g. `python3 -m venv .venv && .venv/bin/pip install fonttools==4.55.3
// brotli==1.1.0 && PYTHON=.venv/bin/python npm run fonts`. Another version warns (the output may differ by a few bytes).
//
// What is kept: the glyphs of the used characters, the layout features the text needs (kerning, the standard ligatures, the marks,
// locl / ccmp, case, tabular figures: `font-variant-numeric: tabular-nums` in the CSS). Dropped: hinting (the browsers rasterise WOFF2 web
// fonts without it), the code ligatures of the mono face (calt: ~11 KB a weight; the site's mono labels are words and numbers), the fraction
// and numerator / denominator alternates. Weights: only the ones the pages and the canvas signs use (FACES below; the others fall back to
// the nearest shipped weight, as the CSS font matching does).
//
// Licence: the three families are under the SIL Open Font License 1.1 with no Reserved Font Name (see the OFL-*.txt copyright lines), so a
// subset (a "Modified Version") may keep its name; the licence and the copyright notice travel with the files (copied below, and the
// fonts keep their name table).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectCodepoints, sourceFiles } from "./font-chars.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(root, "assets/fonts");
const TOOLS = { fontTools: "4.55.3", brotli: "1.1.0" };
const FEATURES = ["ccmp", "locl", "kern", "liga", "rlig", "mark", "mkmk", "case", "tnum"];
// family, package, weight, use (docs/ART_DIRECTION.md §3)
export const FACES = [
  ["Unbounded", "unbounded", 800, "subtitles, cards, sleeve titles; the canvas signs' bold cut"],
  ["Unbounded", "unbounded", 900, "titles, signage (the canvas signs' black cut)"],
  ["Space Grotesk", "space-grotesk", 400, "body text"],
  ["Space Grotesk", "space-grotesk", 500, "UI"],
  ["Space Grotesk", "space-grotesk", 600, "UI emphasis, canvas labels"],
  ["Space Grotesk", "space-grotesk", 700, "buttons, strong"],
  ["JetBrains Mono", "jetbrains-mono", 500, "HUD, labels"],
  ["JetBrains Mono", "jetbrains-mono", 700, "keycaps, tags, canvas price tags"]
];
const ALIASES = [["Unbounded Black", "unbounded", 900], ["Unbounded Bold", "unbounded", 800]];
const fileOf = (pkg, weight) => `${pkg}-latin-${weight}-normal.woff2`;

const python = process.env.PYTHON || "python3";
const run = (args, opts = {}) => execFileSync(python, args, { encoding: "utf8", ...opts });
let versions;
try { versions = JSON.parse(run(["-c", "import json, fontTools, brotli; print(json.dumps({'fontTools': fontTools.version, 'brotli': brotli.__version__}))"])); }
catch { console.error(`fonts: needs Python with fontTools ${TOOLS.fontTools} and brotli ${TOOLS.brotli} (set PYTHON). See the header of scripts/fonts.mjs.`); process.exit(2); }
for (const [k, v] of Object.entries(TOOLS)) if (versions[k] !== v) console.warn(`fonts: ${k} ${versions[k]} (built with ${v} so far: the files may differ by a few bytes)`);

const codepoints = collectCodepoints(root);
const tmp = mkdtempSync(path.join(tmpdir(), "fonts-"));
const unicodes = path.join(tmp, "unicodes.txt");
writeFileSync(unicodes, codepoints.map((c) => "U+" + c.toString(16).toUpperCase().padStart(4, "0")).join("\n"));
const cmapOf = (file) => JSON.parse(run(["-c", "import json, sys; from fontTools.ttLib import TTFont; print(json.dumps(sorted(TTFont(sys.argv[1]).getBestCmap().keys())))", file]));

const manifest = { generatedBy: "scripts/fonts.mjs", tools: versions, features: FEATURES, hinting: false, codepoints: codepoints.length, sources: sourceFiles(root).length, files: {} };
let before = 0, after = 0;
for (const [family, pkg, weight] of FACES) {
  const file = fileOf(pkg, weight);
  const src = path.join(root, "node_modules/@fontsource", pkg, "files", file);
  if (!existsSync(src)) { console.error(`fonts: ${src} is missing (npm install)`); process.exit(2); }
  const dst = path.join(OUT, file);
  run(["-m", "fontTools.subset", src, `--unicodes-file=${unicodes}`, "--flavor=woff2", "--no-hinting", `--layout-features=${FEATURES.join(",")}`, `--output-file=${dst}`]);
  const have = new Set(cmapOf(src));
  const kept = new Set(cmapOf(dst));
  // the used characters this face never had: they fall back to the system font (recorded, so the test knows them)
  const absent = codepoints.filter((c) => !have.has(c));
  const lost = codepoints.filter((c) => have.has(c) && !kept.has(c));
  if (lost.length) { console.error(`fonts: ${file} lost ${lost.map((c) => String.fromCodePoint(c)).join("")}`); process.exit(1); }
  const bytes = statSync(dst).size;
  before += statSync(src).size; after += bytes;
  manifest.files[file] = { family, weight, bytes, sourceBytes: statSync(src).size, sha256: createHash("sha256").update(readFileSync(dst)).digest("hex"), mapped: kept.size, absent };
}
rmSync(tmp, { recursive: true, force: true });
// the weights no longer shipped
const shipped = new Set(FACES.map(([, pkg, w]) => fileOf(pkg, w)));
for (const f of readdirSync(OUT)) if (f.endsWith(".woff2") && !shipped.has(f)) rmSync(path.join(OUT, f));
for (const pkg of new Set(FACES.map(([, p]) => p))) copyFileSync(path.join(root, "node_modules/@fontsource", pkg, "LICENSE"), path.join(OUT, `OFL-${pkg}.txt`));

const css = [
  "/* Self-hosted fonts (no third-party requests), SIL Open Font License 1.1 (OFL-*.txt). Paths are relative to this file.",
  "   GENERATED by scripts/fonts.mjs (`npm run fonts`): subsets of the @fontsource latin cuts to the characters the site uses",
  "   (assets/fonts/subset.json). Type system of art direction v2 (docs/ART_DIRECTION.md section 3):",
  ...FACES.map(([family, , w, use]) => `     ${family.padEnd(15)}${String(w).padEnd(5)}${use}`),
  "   font-display: swap: the text shows at once in the fallback face and swaps when the file arrives (never invisible). */",
  ...FACES.map(([family, pkg, w]) => `@font-face { font-family: "${family}"; font-style: normal; font-weight: ${w}; font-display: swap; src: url("${fileOf(pkg, w)}") format("woff2"); }`),
  "/* canvas-only aliases (src/scene/artwork.js FONT.display / displayBold): every weight drawn with the black / bold cut. Same URLs as",
  "   above: the browser shares the file, nothing more is downloaded, and nothing at all until a sign asks for them. */",
  ...ALIASES.map(([family, pkg, w]) => `@font-face { font-family: "${family}"; font-style: normal; font-weight: 100 900; font-display: swap; src: url("${fileOf(pkg, w)}") format("woff2"); }`)
].join("\n") + "\n";
writeFileSync(path.join(OUT, "fonts.css"), css);
writeFileSync(path.join(OUT, "subset.json"), JSON.stringify(manifest, null, 1) + "\n");
console.log(`fonts: ${FACES.length} faces, ${codepoints.length} code points, ${(before / 1024).toFixed(1)} KB of source cuts -> ${(after / 1024).toFixed(1)} KB`);
