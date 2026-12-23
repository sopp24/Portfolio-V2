// Rebuilds the vendored runtime files (three.js, add-ons) from node_modules. The web fonts are built by scripts/fonts.mjs (`npm run fonts`,
// subsets of the @fontsource cuts), which owns assets/fonts and its licences.
// The site itself needs no build step: these outputs are committed so GitHub Pages can serve them as-is.
import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const p = (...parts) => path.join(root, ...parts);

await mkdir(p("vendor"), { recursive: true });

await build({
  entryPoints: [p("scripts/addons-entry.js")],
  outfile: p("vendor/three-addons.min.js"),
  bundle: true, minify: true, format: "esm", target: "es2020", legalComments: "none",
  external: ["three"]
});
// the high tier's post passes, imported on demand by src/scene/postfx.js (loadExtraPasses)
await build({
  entryPoints: [p("scripts/addons-extra-entry.js")],
  outfile: p("vendor/three-addons-extra.min.js"),
  bundle: true, minify: true, format: "esm", target: "es2020", legalComments: "none",
  external: ["three"]
});

// three.js itself, last: tree-shaken to the exports the site and the two add-on bundles above actually import (scripts/three-usage.mjs;
// `npm run check` fails if a name used later is missing, so using a new three.js class means running `npm run vendor` again).
const { threeNamesUsed } = await import("./three-usage.mjs");
const three = await import(pathToFileURL(p("node_modules/three/build/three.module.js")).href);
const { names } = await threeNamesUsed(root);
const unknown = [...names].filter((n) => !(n in three));
if (unknown.length) console.warn(`not exported by three.js (left out): ${unknown.join(", ")}`);
for (const n of unknown) names.delete(n);
await build({
  stdin: { contents: `export { ${[...names].sort().join(", ")} } from "./node_modules/three/build/three.module.js";\n`, resolveDir: root, sourcefile: "three-entry.js", loader: "js" },
  outfile: p("vendor/three.module.min.js"),
  bundle: true, minify: true, format: "esm", target: "es2020", legalComments: "none"
});

console.log(`Vendored three.js (${names.size} exports kept).`);
