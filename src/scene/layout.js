// Single source of truth for the shop's geometry. All values in metres.
// Axes: +x = right (as seen from the visitor), +y = up, -z = toward the back of the shop.
// The visitor stands at CAMERA.position facing -z. The storefront is behind them (+z).
//
// Floor plan: "les plans du disquaire" (the owner's photos of a real independent record shop, see docs/ART_DIRECTION.md §8).
// A long room with ONE central island of white crates on blue steel racks running from the entrance toward the back, an aisle on each
// side, the same crates-on-racks along both side walls under warm wood LP ledges, a blue gridded window in the back wall with black
// speakers either side, and the counter with the decks at the back. From the fixed camera it reads like the owner's photo 21: standing
// at the entrance, looking down the island.
//
//   z  4.9  ┌──────────── storefront (window A │ door │ window B) ─────────────┐
//            │ window display, floor lamp      camera (0,1.64,3.0)   SOPP AGENTS│
//            │                                                        rack (apps)│
//      2.2   │ ┌wall run L┐                                           arcade     │
//      0.55  │ │ crates   │   ┌── island head: row 1 (3 category crates) ──┐     │
//     -0.09  │ │ on racks │   ├── row 2 (3 category crates, +.26 m)     ──┤ ┌wall run R┐
//     -0.75  │ │ + 2 LP   │   │   island tail: filler crates (3 rows)     │ │ + 3 LP   │
//            │ │ ledges   │   │                                           │ │ ledges   │
//     -2.05  │ │          │   └───────────────────────────────────────────┘ └──────────┘ CD rack
//     -2.75  │ └──────────┘                                                ┌counter (boss)┐
//            │ about corner     listening corner   ┌ blue back window ┐ staff-picks unit │
//     -5.5   └─────────────── back wall: speaker │ window + SIDE A neon │ speaker ───────┘
import * as THREE from "three";

export const ROOM = {
  x0: -3.7, x1: 3.7, zBack: -5.5, zFront: 4.9, height: 3.3,
  get width() { return this.x1 - this.x0; },
  get depth() { return this.zFront - this.zBack; },
  get cx() { return (this.x0 + this.x1) / 2; },
  get cz() { return (this.zFront + this.zBack) / 2; }
};

export const CAMERA = {
  position: new THREE.Vector3(0, 1.64, 3.0),
  fov: 55,
  // Look limits relative to "straight toward the back wall"
  yawLimit: THREE.MathUtils.degToRad(118),
  pitchUp: THREE.MathUtils.degToRad(34),
  pitchDown: THREE.MathUtils.degToRad(40),
  zoomMinFov: 30,
  zoomMaxFov: 62
};

// Front wall openings (x ranges), sill/lintel heights
export const FRONT = {
  windowA: { x0: -3.4, x1: -.4 },
  door: { x0: -.05, x1: 1.45 },
  windowB: { x0: 1.75, x1: 3.4 },
  sill: .85, lintel: 2.95, doorTop: 2.5
};

// ---------------------------------------------------------------------------------------------
// Crates and racks (photos 20-24): white wooden crates on blue powder-coated steel racks, records upright in their sleeves, fronts to the
// entrance (+z). One record column = a sleeve (.314) plus air. Crates are open boxes: low front, taller sides and back.
// ---------------------------------------------------------------------------------------------
export const CRATE = {
  col: .345,          // record column pitch across a crate
  wall: .018,         // board thickness
  gap: .012,          // gap between neighbouring crates on a rack
  floor: .02,         // floor board
  riser: .05,         // category crates: the stack stands on a riser so the title band at the foot of the front sleeve clears the front board
  front: .075, frontFiller: .11, side: .26, back: .3,
  pitch: .0112        // record pitch inside a stack
};

// The central island (axis x = 0, the camera's axis). Its FRONT END is the "head": two rows of category crates (the 10 projects, filed by
// their main category), each labelled by a hand-lettered card: row 1's card is taped on the crate front (under the covers); row 2 is
// stepped up so its covers clear row 1's record stacks from the fixed camera, and its card is a divider tab standing up behind the front
// records (anything below them is hidden by row 1). Behind the head the island continues toward the back as filler crates at row-2 height.
// `cols` is the minimum number of record columns across (the head adds columns if a category ever outgrows it); 7 columns = crates of
// 3 | 2 | 2 columns. Sight-lines (camera at 1.64 m, home pitch -2 deg, fov 55): row 1's card bottom stays above the frame's lower edge.
export const ISLAND = {
  cx: 0, cols: 7,
  head: [
    { frontZ: .25, depth: .62, rackTop: .44, card: .2 },    // row 1, nearest the visitor (sleeves stand at .51, the cards hang to .32)
    { frontZ: -.39, depth: .62, rackTop: .76, card: .17, tabAbove: .125 }   // row 2 (sleeves at .83, tab tops at ~1.27)
  ],
  tail: { frontZ: -1.05, rows: 2, depth: .58, rowGap: .04, rackTop: .76 },   // two rows (the renders keep the floor open behind the island)
  lowerShelf: .12,
  get width() { return this.cols * CRATE.col + 3 * 2 * CRATE.wall + 2 * CRATE.gap + .04; },
  get x0() { return this.cx - this.width / 2; },
  get x1() { return this.cx + this.width / 2; },
  get backZ() { return this.tail.frontZ - this.tail.rows * (this.tail.depth + this.tail.rowGap) + this.tail.rowGap; }
};

// Wall runs: the same crates on racks along both side walls (two record columns deep, records facing the entrance), with warm wood LP
// ledges above (records displayed face-out) and framed gold records / posters / vinyl clocks higher up. The right run is shorter: the
// SOPP AGENTS rack keeps the front of the right wall, a CD rack and the counter the back.
export const WALL_UNIT = {
  depth: 2 * CRATE.col + 2 * CRATE.wall + .03,
  rackTop: .55, crateDepth: .6, crateGap: .03, lowerShelf: .12
};
export const WALL_RUNS = {
  left: { side: -1, z0: -2.75, z1: 2.2, ledges: [1.4, 1.8] },
  right: { side: 1, z0: -2.05, z1: .45, ledges: [1.4, 1.8, 2.2] }
};
export const LEDGE = { depth: .075, lip: .035 };
// CD / cassette cube shelf on the right wall between the wall run and the counter (renders 28/35: a tall wooden cube shelf)
export const CD_RACK = { z0: -3.05, z1: -2.15, depth: .36, height: 2.12, cols: 3, rows: 6 };

// Back wall: a big blue-tinted gridded steel window (bright, slightly emissive) centred on the end of the island, the SIDE A neon above
// it, black speakers either side. It stays well left of the boss on screen, so it never back-lights his face.
export const BACK_WINDOW = { x0: -.95, x1: .75, y0: .95, y1: 2.45, cols: 5, rows: 4 };
export const NEON_SIGN = { x: -.1, y: 2.84, width: 2.2, height: .55 };

// Ceiling (photos 23-24): deep-blue recessed rectangles between sky-blue downstand beams, each holding long fluorescent tubes. The
// spot lights of lighting.js keep their positions inside the coffers and read as the tubes' light.
// Baked shop (renders 25-35): white 0.6 m suspended ceiling tiles under dark-stained timber beams (two long beams front to back, four
// cross beams, a perimeter cornice), bare fluorescent tubes in the bays and black track rails carrying warm spots (TRACKS).
export const CEILING = {
  drop: .22, beam: .2, perimeter: .16, tile: .6,
  xBeams: [-1.3, 1.3],
  zBeams: [3.2, 1.1, -1.1, -3.3],
  tubes: { center: [-.45, .45], side: [2.5], length: 1.2 }   // tube x offsets (side ones mirrored for the left column), one tube pair per bay
};
// Track lighting: rails under the beams, each spot aimed at a point (they are baked into the lightmap; world.js keeps a few of them as
// real-time lights for the dynamic objects: `live` = the tier that still lights the records / characters with it).
export const TRACKS = {
  y: 3.06,
  rails: [{ x: -2.05, z0: 4.0, z1: -4.6 }, { x: 2.05, z0: 4.0, z1: -4.6 }, { x0: -1.2, x1: 1.2, z: -3.3 }],
  spots: [
    { at: [-2.05, 3.1], aim: [-3.6, 1.7, 2.4] }, { at: [-2.05, 1.5], aim: [-3.6, 1.6, .9] }, { at: [-2.05, -.15], aim: [-3.6, 1.6, -.7] },
    { at: [-2.05, -1.8], aim: [-3.6, 1.6, -2.3] }, { at: [-2.05, -3.7], aim: [-3.55, 1.7, -4.4] },
    { at: [-2.05, .55], aim: [-.55, .8, -.05], live: "low" }, { at: [-2.05, -1.0], aim: [-.45, .9, -1.6] },
    { at: [2.05, 2.7], aim: [3.6, 1.7, 2.0], live: "medium" }, { at: [2.05, 1.1], aim: [3.6, 1.6, .5] }, { at: [2.05, -.6], aim: [3.6, 1.6, -1.2] },
    { at: [2.05, -2.4], aim: [3.5, 1.4, -2.6] }, { at: [2.05, -3.75], aim: [2.6, 1.3, -4.1], live: "low" },
    { at: [2.05, .55], aim: [.55, .8, -.05], live: "medium" }, { at: [2.05, -1.0], aim: [.45, .9, -1.6] },
    { at: [-.9, -3.3], aim: [-1.9, 2.0, -5.5] }, { at: [-.1, -3.3], aim: [-.1, 2.7, -5.5] }, { at: [.75, -3.3], aim: [1.9, 2.2, -5.4] }
  ]
};

export const SUN = {
  // Direction light TRAVELS (from the window into the shop): toward +x, downward, toward -z
  direction: new THREE.Vector3(.42, -.62, -.66).normalize(),
  color: 0xffe2b8
};

export const COUNTER = { x: 2.5, z: -3.62, width: 2.3, depth: .72, height: 1.02 };
export const SHOPKEEPER_POS = new THREE.Vector3(2.6, 0, -4.35);
// Top of the staff-picks unit behind the counter (a shelf speaker stands on it). Its "hero bay" behind the boss is a light pegboard.
export const UNIT_TOP = 2.2;
export const BACK_UNIT = { x0: COUNTER.x - COUNTER.width / 2 - .05, x1: ROOM.x1 - .02, depth: .44, bayX0: 2.36 };
// Lounge corner (renders 28/30: a worn leather sofa on a rug, back left, behind the island) and the target neon on the back wall
export const LOUNGE = { sofa: { x: -2.3, z: -5.0, width: 1.8, depth: .86 }, rug: { x: -2.2, z: -4.25, width: 2.3, depth: 1.6 } };
export const TARGET_NEON = { x: -1.95, y: 2.55, radius: .3 };

// Legacy name: the central fixture used to be a two-tier "gondola". Kept for callers that only need the island's front centre.
export const GONDOLA = { cx: ISLAND.cx, frontZ: ISLAND.head[0].frontZ, rearZ: ISLAND.head[1].frontZ };

// Footprints (x0,z0,x1,z1) used for the baked floor ambient-occlusion
const wallX = (side) => (side < 0 ? [ROOM.x0, ROOM.x0 + WALL_UNIT.depth] : [ROOM.x1 - WALL_UNIT.depth, ROOM.x1]);
// (also the walking fallback when the baked shop's colliders are not loaded: see world.getColliders())
export const FOOTPRINTS = [
  [ISLAND.x0, ISLAND.backZ, ISLAND.x1, ISLAND.head[0].frontZ],                          // central island
  [wallX(-1)[0], WALL_RUNS.left.z0, wallX(-1)[1], WALL_RUNS.left.z1],                    // left wall run
  [wallX(1)[0], WALL_RUNS.right.z0, wallX(1)[1], WALL_RUNS.right.z1],                    // right wall run
  [ROOM.x1 - CD_RACK.depth, CD_RACK.z0, ROOM.x1, CD_RACK.z1],                            // CD cube shelf
  [COUNTER.x - COUNTER.width / 2, COUNTER.z - COUNTER.depth / 2, COUNTER.x + COUNTER.width / 2, COUNTER.z + COUNTER.depth / 2],
  [3.35, .4, 3.7, 3.4],         // apps rack
  [-3.7, -5.4, -3.3, -3.2],     // about corner
  [-3.7, 4.4, -.2, 4.9],        // window display (left window)
  [LOUNGE.sofa.x - LOUNGE.sofa.width / 2, LOUNGE.sofa.z - LOUNGE.sofa.depth / 2, LOUNGE.sofa.x + LOUNGE.sofa.width / 2, LOUNGE.sofa.z + LOUNGE.sofa.depth / 2]   // sofa
];

// ---------------------------------------------------------------------------------------------
// The island plan (pure data, shared by shopfit.js and the Blender build: scripts/blender/export_layout.mjs): two rows of category
// crates sharing one column pattern (so the crates line up down the island). Row 1's cards may hang lower than row 2's, so they are taller
// and can take two lines: the categories with the longest labels go to row 1. Each row keeps the data's order from left to right.
// ---------------------------------------------------------------------------------------------
// Short category names for the divider cards (keyed by the data's category ids; any other category falls back to its data label).
export const TAB_LABELS = {
  communication: { fr: "COMMUNICATION", en: "COMMUNICATION" },
  "graphic-design": { fr: "DESIGN & DA", en: "DESIGN & ART DIR." },
  "audiovisual-music": { fr: "AUDIOVISUEL", en: "AUDIOVISUAL" },
  "web-development": { fr: "WEB & APPS", en: "WEB & APPS" },
  data: { fr: "DATA", en: "DATA" },
  "project-management": { fr: "PROJETS & ÉVÉNEMENTS", en: "PROJECTS & EVENTS" }
};
export const labelOf = (cat, lang) => TAB_LABELS[cat.id]?.[lang] || String(cat[lang] || cat.fr || cat.id).toUpperCase();
export function planIsland(projects, categories) {
  const byCat = new Map(categories.map((c) => [c.id, projects.filter((p) => p.categories[0] === c.id)]));
  const len = (cat) => Math.max(labelOf(cat, "fr").length, labelOf(cat, "en").length);
  const half = Math.ceil(categories.length / 2);
  const longest = new Set(categories.slice().sort((a, b) => len(b) - len(a) || categories.indexOf(a) - categories.indexOf(b)).slice(0, half));
  const rows = [categories.filter((c) => longest.has(c)), categories.filter((c) => !longest.has(c))].map((cats) => cats.map((cat) => {
    const items = byCat.get(cat.id) || [];
    if (items.length > 6 && typeof console !== "undefined") console.warn(`Category "${cat.id}" has ${items.length} projects; only 6 fit one crate.`);
    return { cat, items: items.slice(0, 6), cols: Math.max(2, Math.min(6, items.length)) };
  }));
  // shared column pattern (element-wise max) so the crates line up down the island; pad to the minimum width (extra column: middle crate)
  const k = Math.max(...rows.map((r) => r.length));
  const pattern = Array.from({ length: k }, (_, i) => Math.max(...rows.map((r) => r[i]?.cols || 0)));
  while (pattern.reduce((a, b) => a + b, 0) < ISLAND.cols) pattern[Math.floor(k / 2)]++;
  for (const r of rows) r.forEach((c, i) => { c.cols = pattern[i]; });
  const widths = pattern.map((cols) => cols * CRATE.col + 2 * CRATE.wall);
  const span = widths.reduce((a, b) => a + b, 0) + CRATE.gap * (k - 1);
  const xs = []; let x = ISLAND.cx - span / 2;
  for (const w of widths) { xs.push(x + w / 2); x += w + CRATE.gap; }
  return { rows, pattern, widths, xs, span };
}
