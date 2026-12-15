// Writes the shop layout (src/scene/layout.js, the single source of truth) and the island plan (from the project data) as JSON for the
// Blender build (build_shop.py). Coordinates are three.js world metres: +x right, +y up, -z toward the back wall.
//   node scripts/blender/export_layout.mjs [out.json]
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as L from "../../src/scene/layout.js";
import { PROJECTS, CATEGORIES } from "../../src/data/projects.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] || path.join(here, ".cache", "layout.json");

const plain = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v && v.isVector3 ? [v.x, v.y, v.z] : v)));
const plan = L.planIsland(PROJECTS, CATEGORIES);
const C = L.COUNTER;

// Dynamic objects the runtime builds procedurally (records, apps, signs, turntables, characters, ...) are placed at these anchors.
// The Blender build writes each one as an empty "anchor:<name>" in the GLB (position, and rotation about y in `rotY`).
const anchors = {
  "home-camera": [L.CAMERA.position.x, L.CAMERA.position.y, L.CAMERA.position.z],
  probe: [L.ISLAND.cx, 1.3, .2],
  shopkeeper: [L.SHOPKEEPER_POS.x, 0, L.SHOPKEEPER_POS.z],
  "customer-a": [L.ROOM.x0 + L.WALL_UNIT.depth + .012 + .33, 0, Math.min(L.WALL_RUNS.left.z1 - .5, -1.25)],
  "customer-b": [L.ROOM.x1 - L.CD_RACK.depth - .4, 0, (L.CD_RACK.z0 + L.CD_RACK.z1) / 2 + .02],
  counter: [C.x, C.height, C.z],
  turntable: [2.78, C.height + .006, -3.64],
  "turntable-2": [3.33, C.height + .006, -3.5],
  "apps-rack": [L.ROOM.x1 - .08, 0, 1.95],
  about: [L.ROOM.x0, 0, -4.3],
  "neon-sign": [L.NEON_SIGN.x, L.NEON_SIGN.y, L.ROOM.zBack],
  "back-window": [(L.BACK_WINDOW.x0 + L.BACK_WINDOW.x1) / 2, (L.BACK_WINDOW.y0 + L.BACK_WINDOW.y1) / 2, L.ROOM.zBack]
};
// the category crates' front record slots (row r, crate i): where the project records stand
plan.rows.forEach((row, r) => {
  const def = L.ISLAND.head[r];
  row.forEach((c, i) => {
    const z1 = def.frontZ;
    anchors[`crate-${r}-${i}`] = [plan.xs[i], def.rackTop + L.CRATE.floor + L.CRATE.riser, z1 - L.CRATE.wall - .03];
  });
});

const data = {
  generatedBy: "scripts/blender/export_layout.mjs",
  ROOM: { x0: L.ROOM.x0, x1: L.ROOM.x1, zBack: L.ROOM.zBack, zFront: L.ROOM.zFront, height: L.ROOM.height },
  CAMERA: { position: L.CAMERA.position, fov: L.CAMERA.fov },
  FRONT: L.FRONT, CRATE: L.CRATE,
  ISLAND: { ...L.ISLAND, width: L.ISLAND.width, x0: L.ISLAND.x0, x1: L.ISLAND.x1, backZ: L.ISLAND.backZ },
  PLAN: { pattern: plan.pattern, widths: plan.widths, xs: plan.xs, span: plan.span, rows: plan.rows.map((row) => row.map((c) => ({ cat: c.cat.id, items: c.items.length, cols: c.cols }))) },
  WALL_UNIT: L.WALL_UNIT, WALL_RUNS: L.WALL_RUNS, LEDGE: L.LEDGE, CD_RACK: L.CD_RACK,
  BACK_WINDOW: L.BACK_WINDOW, NEON_SIGN: L.NEON_SIGN, CEILING: L.CEILING, TRACKS: L.TRACKS,
  COUNTER: L.COUNTER, SHOPKEEPER_POS: L.SHOPKEEPER_POS, UNIT_TOP: L.UNIT_TOP, BACK_UNIT: L.BACK_UNIT,
  LOUNGE: L.LOUNGE, TARGET_NEON: L.TARGET_NEON,
  SUN_DIR: [.288, -.276, -.917],     // = lighting.js DAY_SUN.direction (the runtime sun): phase 9, a low golden-hour sun (~16 deg) through the storefront
  SLEEVE: { size: .314 },
  ATLAS: { decorCells: 16, posterCells: 12, posterAspect: 720 / 512 },
  anchors
};
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(plain(data), null, 1));
console.log("layout ->", path.relative(process.cwd(), out));
