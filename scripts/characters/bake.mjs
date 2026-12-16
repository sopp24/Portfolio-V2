// Bakes all characters: node scripts/characters/bake.mjs [id ...] [--lod hi|lo|both]
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { buildCharacter } from "./character-builder.js";
import { bakePart, packParts } from "./bake-lib.js";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../assets/characters");
mkdirSync(out, { recursive: true });
const args = process.argv.slice(2);
const lodArg = args.includes("--lod") ? args[args.indexOf("--lod") + 1] : "both";
const ids = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--lod");
const all = ["visitor-a", "shopkeeper", "visitor-b", "walker-a", "walker-b", "walker-c", "walkin-a"];   // walker-*: street passers-by, walkin-a: the walk-in (lo only)
const lods = lodArg === "both" ? ["hi", "lo"] : [lodArg];
const only = process.env.PARTS ? process.env.PARTS.split(",") : null;
// OUT_ID=<name> writes <name>.<lod>.* instead of <id>.<lod>.* (work-in-progress bakes that do not touch the shipped files)
const outId = process.env.OUT_ID || null;

for (const id of ids.length ? ids : all) {
  const def = (await import(`./defs/${id}.js`)).default;
  // def.onlyLods: characters baked at some levels of detail only (the street walkers: lo)
  for (const lod of lods.filter((l) => !def.onlyLods || def.onlyLods.includes(l))) {
    console.log(`\n== ${id} (${lod}) ==`);
    const built = buildCharacter(def, lod);
    const parts = [];
    for (const spec of built.parts) { if (only && !only.includes(spec.name)) continue; parts.push(bakePart(spec)); }
    const { bin, manifest } = packParts(parts, built.manifest);
    const name = outId || id;
    writeFileSync(path.join(out, `${name}.${lod}.bin`), bin);
    writeFileSync(path.join(out, `${name}.${lod}.json`), JSON.stringify(manifest));
    console.log(`  -> ${outId || id}.${lod}: ${(bin.length / 1024).toFixed(0)} KB, ${parts.reduce((s, p) => s + p.indexCount / 3, 0)} tris`);
  }
}
