// Phase 23: the characters the site can draw with its web fonts, gathered from the files that hold its text (shared by scripts/fonts.mjs,
// which subsets the fonts to them, and tests/fonts.test.mjs, which fails when a used character is missing from a subset).
//   - every character of the pages (index, the text versions, 404), the styles (generated content) and src/**/*.js: the data, the
//     interface strings (i18n), the chat's catalogue answers and the painted signage are all there (a superset: comments count too);
//   - both cases of each (text-transform: uppercase in the CSS and on the signs);
//   - EXTRA: the printable ASCII range, the French alphabet and common punctuation, for the AI shopkeeper's free replies.
// Characters a font never had (box drawing, arrows in the display face...) fall back to the system font, as before the subset.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export const PAGES = ["index.html", "text.html", "texte.html", "404.html"];
export const DIRS = [["src", ".js"], ["styles", ".css"]];
export const EXTRA = "àâäæçéèêëîïôöœùûüÿÀÂÄÆÇÉÈÊËÎÏÔÖŒÙÛÜŸ‘’“”«»‹›–—…•·€§×°©®™\u00a0\u202f";

function walk(dir, ext, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out); else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

/** The source files read, relative to the repository root. */
export function sourceFiles(root) {
  return [...PAGES, ...DIRS.flatMap(([d, ext]) => walk(path.join(root, d), ext).map((f) => path.relative(root, f)))].sort();
}

/** The code points to keep (sorted numbers). */
export function collectCodepoints(root) {
  const set = new Set();
  const add = (ch) => { if ([...ch].length !== 1) return; const cp = ch.codePointAt(0); if (cp >= 0x20 && !(cp >= 0x7f && cp < 0xa0)) set.add(cp); };
  for (let c = 0x20; c < 0x7f; c++) add(String.fromCharCode(c));
  const text = sourceFiles(root).map((f) => readFileSync(path.join(root, f), "utf8")).join("") + EXTRA;
  for (const ch of text) { add(ch); add(ch.toUpperCase()); add(ch.toLowerCase()); }
  return [...set].sort((a, b) => a - b);
}
