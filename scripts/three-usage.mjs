// Which three.js exports the site uses: the vendored vendor/three.module.min.js keeps only those (scripts/vendor.mjs, tree-shaken
// by esbuild: ~730 KB -> ~630 KB), and `npm run check` fails if a name the code uses is missing from it (a newly used three.js
// class needs `npm run vendor`).
// Counted: every THREE-dot-name and every named import from "three" in src/, tests/visual/ and scripts/ (the browser pages of the
// sprite and character bakes use the same import map), plus the imports of the vendored add-on bundles (built with "three" external).
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const SCAN = ["src", "tests/visual", "scripts"];
const ADDONS = ["vendor/three-addons.min.js", "vendor/three-addons-extra.min.js"];

async function files(dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) await files(f, out);
    else if (/\.(m?js|html)$/.test(e.name)) out.push(f);
  }
  return out;
}

const importList = (list) => list.split(",").map((n) => n.trim().split(/\s+as\s+/)[0]).filter((n) => /^[A-Za-z_$][\w$]*$/.test(n));

/** { names: Set of export names, where: Map name -> first file using it } */
export async function threeNamesUsed(root) {
  const names = new Set(), where = new Map();
  const add = (n, f) => { if (!names.has(n)) { names.add(n); where.set(n, path.relative(root, f)); } };
  for (const dir of SCAN) {
    if (!existsSync(path.join(root, dir))) continue;
    for (const f of await files(path.join(root, dir))) {
      const text = await readFile(f, "utf8");
      for (const m of text.matchAll(/\bTHREE\.([A-Za-z_$][\w$]*)/g)) add(m[1], f);
      for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']three["']/g)) for (const n of importList(m[1])) add(n, f);
    }
  }
  for (const rel of ADDONS) {
    const f = path.join(root, rel);
    if (!existsSync(f)) continue;
    const text = await readFile(f, "utf8");
    for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"three"/g)) for (const n of importList(m[1])) add(n, f);
  }
  return { names, where };
}

/** The export names of an ES module bundle's final `export { a as B, ... }` statement(s). */
export function bundleExports(code) {
  const out = new Set();
  for (const m of code.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) { const bits = part.trim().split(/\s+as\s+/); if (bits[0]) out.add(bits[1] || bits[0]); }
  return out;
}
