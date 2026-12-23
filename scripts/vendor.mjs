// Rebuilds the vendored runtime files (three.js, add-ons, fonts) from node_modules.
// The site itself needs no build step: these outputs are committed so GitHub Pages can serve them as-is.
import { build } from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const p = (...parts) => path.join(root, ...parts);

await mkdir(p("vendor"), { recursive: true });
await mkdir(p("assets/fonts"), { recursive: true });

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

// Type system of art direction v2 (docs/ART_DIRECTION.md section 3). Only the weights the UI uses are vendored.
const fonts = [
  // display / titles / signage
  ["unbounded", "unbounded-latin-400-normal"], ["unbounded", "unbounded-latin-600-normal"],
  ["unbounded", "unbounded-latin-800-normal"], ["unbounded", "unbounded-latin-900-normal"],
  // UI / body
  ["space-grotesk", "space-grotesk-latin-400-normal"], ["space-grotesk", "space-grotesk-latin-500-normal"],
  ["space-grotesk", "space-grotesk-latin-600-normal"], ["space-grotesk", "space-grotesk-latin-700-normal"],
  // HUD / labels / numbers / keycaps
  ["jetbrains-mono", "jetbrains-mono-latin-400-normal"], ["jetbrains-mono", "jetbrains-mono-latin-500-normal"],
  ["jetbrains-mono", "jetbrains-mono-latin-700-normal"]
];
for (const [pkg, file] of fonts) {
  await copyFile(p("node_modules/@fontsource", pkg, "files", file + ".woff2"), p("assets/fonts", file + ".woff2"));
}
// SIL OFL 1.1 asks that the copyright notice and licence travel with the font files: ship each package's LICENSE next to them.
for (const pkg of new Set(fonts.map(([name]) => name))) {
  await copyFile(p("node_modules/@fontsource", pkg, "LICENSE"), p("assets/fonts", "OFL-" + pkg + ".txt"));
}
console.log(`Vendored three.js (${names.size} exports kept)`, "and", fonts.length, "fonts.");
