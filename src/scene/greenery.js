// Greenery and small life as painted paper cutouts (ART_DIRECTION.md section 11): potted and hanging plants in the shop; ivy,
// window boxes, flower clumps, a bench, painted street trees, a bird or two and butterflies outside. Flat cards placed in 3D (paper.js),
// painted in scripts/blender/decor_sprites.py (assets/sprites/decor/). Two layers, inside and outside (the outside one joins the street
// meshes that are skipped when the storefront is out of view); two draw calls each (cards + their shadows).
import { createPaperCards, loadPaperAtlas } from "./paper.js";
import { ROOM, FRONT } from "./layout.js";

const BASE = new URL("../../assets/sprites/decor/", import.meta.url);
const Y = (deg) => deg * Math.PI / 180;

// light levels (multiply the painted colours; the cards are unlit: their light is painted in)
const SHADE_IN = [.86, .87, .97];       // inside the shop, away from the sun patches
const SUNLIT_IN = [1.02, .97, .88];     // by the storefront, in the afternoon sun
const SUN_OUT = [1.08, 1.02, .9];       // the storefront and the pavement in full sun
const GLOW_OUT = [.94, 1.0, .97];       // the greenery across the street, backlit (a luminous painted shade)

// Footprints of the paper plants standing on the shop floor (x0, z0, x1, z1 metres): world.js adds them to the baked shop's colliders at
// load (the walk controls and the walking customers keep out of them). Keep in step with the floor cards of insideCards().
export const GREENERY_COLLIDERS = [
  { name: "plant-paper-left", x0: -3.7, z0: 2.72, x1: -3.12, z1: 3.18 },
  { name: "plant-paper-window", x0: 3.12, z0: 4.18, x1: 3.7, z1: 4.75 },
  { name: "plant-paper-about", x0: -3.7, z0: -3.34, x1: -3.22, z1: -2.86 },
  { name: "boxes-paper-back", x0: .74, z0: -5.5, x1: 1.3, z1: -4.98 }
];

export function insideCards() {
  const zf = ROOM.zFront;
  return [
    // hanging plants in the shop windows, in the gaps between the window neons (lighting.js: LP x -2.8, 33 1/3 x -1.0, OPEN x 2.55) and
    // short enough to clear their tops (longer, they hung in front of the signs; the lounge corner's one, in front of the about board and
    // the back wall's posters from most of the shop, is gone: the lounge keeps its potted plant)
    { frame: "hanging", position: [-1.87, 3.08, zf - .45], height: .82, mode: "turn", sway: .03, shadow: "none", tint: SUNLIT_IN, flip: true },
    { frame: "hanging", position: [-3.32, 3.08, zf - .42], height: .78, mode: "turn", sway: .03, shadow: "none", tint: SUNLIT_IN },
    { frame: "hanging", position: [3.2, 3.08, zf - .42], height: .8, mode: "turn", sway: .03, shadow: "none", tint: SUNLIT_IN },
    // a small one just inside the door, in its transom (seen from the street at the intro), catching the draught (buildGreenery: DOOR_BREEZE)
    { frame: "hanging", position: [.22, 3.1, zf - .3], height: .58, mode: "turn", sway: .05, speed: .8, shadow: "none", tint: SUNLIT_IN, flip: true },
    // ivy trailing along the top of the side walls, above the frames (bottom ~2.92 m: the frames and the plaque stop at ~2.8) and clear of
    // the SOPP AGENTS rack and its sign (right wall, z .64 .. 3.26) (drop shadow on the plaster)
    ...[-2.2, -.6, 1.0, 2.6].map((z, i) => ({ frame: "garland", position: [ROOM.x0 + .025, 3.15, z], height: .23, yaw: Y(90), sway: .006, flip: i % 2 === 1, shadowOffset: [.05, -.05, -.018], tint: SHADE_IN })),
    ...[-1.4, -.05, 3.85].map((z, i) => ({ frame: "garland", position: [ROOM.x1 - .025, 3.15, z], height: .23, yaw: Y(-90), sway: .006, flip: i % 2 === 0, shadowOffset: [.05, -.05, -.018], tint: SHADE_IN })),
    // floor plants in the free corners (against the walls: no collider needed). "turn": never seen edge-on while walking past (paper.js)
    { frame: "leafy", position: [-3.4, 0, 2.95], height: .95, yaw: Y(90), mode: "turn", turn: .55, sway: .02, shadow: "ground", tint: SHADE_IN },
    { frame: "snake", position: [3.38, 0, 4.42], height: 1.15, yaw: Y(-140), mode: "turn", turn: .55, sway: .015, shadow: "ground", tint: SUNLIT_IN },
    { frame: "geranium", position: [-3.48, 0, -3.1], height: .62, yaw: Y(90), mode: "turn", turn: .55, sway: .02, shadow: "ground", tint: SHADE_IN },
    // on top of the CD shelf and the staff-picks unit, on the counter
    { frame: "leafy", position: [3.5, 2.12, -2.6], height: .52, yaw: Y(-90), mode: "turn", turn: .6, sway: .015, shadow: "drop", shadowOffset: [.04, -.03, -.06], tint: SHADE_IN },
    { frame: "snake", position: [2.05, 2.2, -5.3], height: .55, yaw: 0, mode: "turn", turn: .6, sway: .01, shadow: "drop", shadowOffset: [.05, -.03, -.08], tint: SHADE_IN },
    { frame: "succulent", position: [1.48, 1.02, -3.42], height: .2, yaw: Y(10), mode: "turn", turn: .6, sway: 0, shadow: "ground", tint: SHADE_IN },
    // the potted plants of the baked shop are painted too (they were procedural 3D pots and leaf quads; world.js keeps those as
    // the fallback if this atlas fails): the lounge corner and the back wall, the door corner by the floor lamp, beside the counter
    // (the lounge pair stand clear of the sofa's arms and the wall whichever way they turn: tests/set.test.mjs; the wider corner card
    // went through the sofa's left arm)
    { frame: "leafy", position: [-3.47, 0, -5.02], height: .8, yaw: Y(75), mode: "turn", turn: .35, sway: .02, shadow: "ground", tint: SHADE_IN },
    { frame: "snake", position: [-1.1, 0, -5.2], height: .95, yaw: 0, mode: "turn", turn: .45, sway: .015, shadow: "ground", tint: SHADE_IN, flip: true },
    // (in front of the window display's end: it stood where the display's base now reaches the floor, furniture.js)
    // (a snake plant: a second leafy one a metre from the first, by the floor lamp, read as a copy; it pairs with the right corner's)
    { frame: "snake", position: [-3.42, 0, 3.95], height: 1.0, yaw: Y(62), mode: "turn", turn: .4, sway: .015, shadow: "ground", tint: SUNLIT_IN, flip: true },
    { frame: "leafy", position: [ROOM.x0 + .25, 1.57, -4.85], height: .34, yaw: Y(90), mode: "turn", turn: .6, sway: .012, shadow: "drop", shadowOffset: [.04, -.03, -.05], tint: SHADE_IN },
    { frame: "snake", position: [3.45, 0, -4.7], height: 1.2, yaw: Y(-60), mode: "turn", turn: .4, sway: .015, shadow: "ground", tint: SHADE_IN },
    // the shop's painted clutter (life, not props: nothing here is interactive): cuttings rooting in a jar on the counter,
    // storage boxes and a rolled poster on the staff-picks unit (nothing new on the floor: the aisles stay walkable), hand-written notes taped to the CD shelf's end
    { frame: "cuttings", position: [1.76, 1.02, -3.5], height: .26, yaw: Y(-8), mode: "turn", turn: .6, sway: .004, shadow: "ground", shadowSize: [.16, .07], tint: SHADE_IN },
    { frame: "boxes", position: [3.22, 2.2, -5.27], height: .62, yaw: 0, mode: "turn", turn: .5, sway: 0, shadow: "drop", shadowOffset: [.05, -.03, -.06], tint: SHADE_IN },
    { frame: "notes", position: [3.52, 1.32, -2.135], height: .26, yaw: 0, sway: 0, shadowOffset: [.02, -.02, -.008], tint: SHADE_IN },
    // Lived in: cushions on the lounge sofa, a plant hanging over the counter, the delivery boxes waiting by the back wall
    // (fixed, leaning back on the back cushions, each within its seat cushion: build_shop.py's sofa, seats x -2.71 / -1.89, .73 wide, top at
    // y .5. Turning, the wide cards swung through the sofa's arms and into the corner plant; upright, they read as slivers from above)
    { frame: "cushion", position: [-2.68, .49, -5.06], height: .2, yaw: Y(4), lean: .42, sway: 0, shadow: "drop", shadowOffset: [.03, -.03, -.04], tint: SHADE_IN },
    { frame: "cushion", position: [-1.93, .49, -5.07], height: .19, yaw: Y(-5), lean: .42, sway: 0, shadow: "drop", shadowOffset: [.03, -.03, -.04], tint: SHADE_IN, flip: true },
    { frame: "hanging", position: [3.3, 3.08, -3.75], height: .7, mode: "turn", sway: .025, shadow: "none", tint: SHADE_IN },
    { frame: "boxes", position: [1.02, 0, -5.22], height: .56, yaw: 0, mode: "turn", turn: .5, sway: 0, shadow: "ground", shadowSize: [.55, .3], tint: SHADE_IN }
  ];
}

function outsideCards() {
  const zo = ROOM.zFront + .3;               // outer face of the front wall
  const kerb = ROOM.zFront + 3.55;
  const cards = [
    // ivy climbing the brick either side of the shopfront, and the pilasters' feet
    { frame: "ivy_tall", position: [-4.28, 0, zo + .035], height: 3.7, yaw: 0, sway: .012, shadowOffset: [.06, -.05, -.025], tint: SUN_OUT },
    { frame: "ivy_tall", position: [4.3, 0, zo + .035], height: 3.3, yaw: 0, sway: .012, flip: true, shadowOffset: [.06, -.05, -.025], tint: SUN_OUT },
    { frame: "ivy_tall", position: [-4.75, 4.2, zo + .03], height: 2.4, yaw: 0, sway: .01, shadowOffset: [.06, -.05, -.02], tint: SUN_OUT, flip: true },
    // flower boxes on the shop windows' sills (their leaves are in the bake as shadow casters: build_shop.py, dappled sun inside) and
    // on the upper floor sills
    { frame: "windowbox", position: [-2.62, .76, zo + .16], height: .5, yaw: 0, sway: .008, shadowOffset: [.05, -.05, -.1], tint: SUN_OUT },
    { frame: "windowbox", position: [-1.18, .76, zo + .16], height: .5, yaw: 0, sway: .008, flip: true, shadowOffset: [.05, -.05, -.1], tint: SUN_OUT },
    { frame: "windowbox", position: [2.58, .76, zo + .16], height: .5, yaw: 0, sway: .008, shadowOffset: [.05, -.05, -.1], tint: SUN_OUT },
    ...[-3.3, -1.1, 1.1, 3.3].map((x, i) => ({ frame: "windowbox", position: [x, 4.5, zo + .12], height: .42, width: 1.2, yaw: 0, sway: .006, flip: i % 2 === 1, shadowOffset: [.05, -.05, -.1], tint: SUN_OUT })),
    ...[-3.3, -1.1, 1.1, 3.3].map((x, i) => ({ frame: "windowbox", position: [x, 7.4, zo + .12], height: .42, width: 1.2, yaw: 0, sway: .006, flip: i % 2 === 0, shadowOffset: [.05, -.05, -.1], tint: SUN_OUT })),
    // flower clumps along the facade, the bench and the birds turn just enough never to be seen edge-on ("turn"); the low tufts and the
    // daisies under the tree are crossed cards (two at 90 deg: they read from every side)
    { frame: "lavender", position: [-4.55, 0, zo + .22], height: .62, yaw: 0, mode: "turn", sway: .04, speed: 1.3, shadow: "ground", tint: SUN_OUT },
    { frame: "hydrangea", position: [4.45, 0, zo + .3], height: .82, yaw: Y(-8), mode: "turn", sway: .02, shadow: "ground", tint: SUN_OUT },
    { frame: "geranium", position: [-3.62, 0, zo + .32], height: .55, yaw: 0, mode: "turn", sway: .02, shadow: "ground", tint: SUN_OUT },
    { frame: "daisies", position: [3.72, 0, zo + .3], height: .42, yaw: 0, mode: "turn", sway: .04, speed: 1.4, shadow: "ground", tint: SUN_OUT },
    // the bench and flowers under the plane tree, near the kerb
    { frame: "bench", position: [-3.75, 0, kerb - .7], height: .78, yaw: 0, mode: "turn", turn: .7, sway: 0, shadow: "ground", shadowSize: [1.35, .45], tint: SUN_OUT },
    // the two planters either side of the door (painted; were 3D zinc pots)
    { frame: "leafy", position: [-.28, 0, zo + .44], height: 1.05, yaw: 0, mode: "turn", turn: .6, sway: .02, shadow: "ground", tint: SUN_OUT },
    { frame: "leafy", position: [1.72, 0, zo + .44], height: 1.05, yaw: 0, mode: "turn", turn: .6, sway: .02, shadow: "ground", tint: SUN_OUT, flip: true },
    { frame: "cushion", position: [-3.48, .4, kerb - .66], height: .14, yaw: 0, mode: "turn", turn: .7, sway: 0, shadow: "none", tint: SUN_OUT },
    { frame: "daisies", position: [-5.0, 0, kerb - .2], height: .38, yaw: Y(20), cross: true, sway: .04, speed: 1.3, shadow: "ground", tint: SUN_OUT },
    { frame: "tuft", position: [-5.85, 0, kerb - .5], height: .3, yaw: Y(-30), cross: true, sway: .05, speed: 1.5, shadow: "none", tint: SUN_OUT },
    { frame: "tuft", position: [-4.95, 0, kerb - 1.25], height: .26, yaw: Y(40), cross: true, sway: .05, speed: 1.5, shadow: "none", tint: SUN_OUT, flip: true },
    { frame: "tuft", position: [4.9, 0, zo + .12], height: .24, yaw: 0, cross: true, sway: .05, speed: 1.5, shadow: "none", tint: SUN_OUT },
    // the plane tree's crown, repainted as billboards round the 3D trunk (-5.4, 7.7)
    { frame: "canopy_b", position: [-6.3, 4.7, kerb - 1.15], height: 2.5, mode: "billboard", sway: .015, speed: .5, shadow: "none", tint: [.95, .96, .98], flip: true },
    { frame: "canopy_a", position: [-5.4, 5.45, kerb - .85], height: 3.9, mode: "billboard", sway: .012, speed: .5, shadow: "none", tint: SUN_OUT },
    { frame: "canopy_b", position: [-4.45, 4.55, kerb - .5], height: 2.4, mode: "billboard", sway: .015, speed: .55, shadow: "none", tint: SUN_OUT },
    { frame: "canopy_b", position: [-4.2, 5.9, kerb - .95], height: 2.3, mode: "billboard", sway: .014, speed: .52, shadow: "none", tint: SUN_OUT, flip: true },
    { frame: "canopy_a", position: [-6.4, 6.1, kerb - 1.0], height: 2.8, mode: "billboard", sway: .012, speed: .47, shadow: "none", tint: [.97, .97, .98] },
    { frame: "canopy_b", position: [-5.6, 4.1, kerb - .3], height: 2.0, mode: "billboard", sway: .016, speed: .58, shadow: "none", tint: [.92, .93, .99] },
    // street trees: one further along this pavement, three across the street
    { frame: "tree", position: [9.6, 0, kerb - .55], height: 6.4, mode: "billboard", sway: .01, speed: .45, shadow: "ground", shadowSize: [3.6, 1.6], tint: SUN_OUT },
    { frame: "tree", position: [-11.5, 0, kerb + 11.3], height: 7.0, mode: "billboard", sway: .01, speed: .4, shadow: "ground", shadowSize: [3.8, 1.6], tint: GLOW_OUT },
    { frame: "tree", position: [-1.8, 0, kerb + 11.4], height: 6.6, mode: "billboard", sway: .01, speed: .42, shadow: "ground", shadowSize: [3.6, 1.6], tint: GLOW_OUT, flip: true },
    { frame: "tree", position: [7.4, 0, kerb + 11.2], height: 6.9, mode: "billboard", sway: .01, speed: .44, shadow: "ground", shadowSize: [3.7, 1.6], tint: GLOW_OUT },
    // A lush painted summer street, seen through the door and the windows: more trees across the street, between and behind
    // the first ones, and shrubs, hydrangeas and flower clumps along the far shopfronts (backlit by the low sun: a luminous shade, not grey)
    { frame: "tree", position: [2.9, 0, kerb + 11.9], height: 7.4, mode: "billboard", sway: .01, speed: .41, shadow: "ground", shadowSize: [3.7, 1.6], tint: GLOW_OUT, flip: true },
    { frame: "tree", position: [-6.6, 0, kerb + 12.1], height: 7.8, mode: "billboard", sway: .01, speed: .43, shadow: "ground", shadowSize: [3.8, 1.6], tint: GLOW_OUT },
    { frame: "tree", position: [12.2, 0, kerb + 11.8], height: 7.1, mode: "billboard", sway: .01, speed: .46, shadow: "ground", shadowSize: [3.7, 1.6], tint: GLOW_OUT, flip: true },
    ...[[-9.2, "leafy", 1.25], [-4.3, "hydrangea", 1.0], [-.2, "leafy", 1.3], [1.3, "geranium", .75], [4.9, "hydrangea", 1.05], [9.8, "leafy", 1.2], [-13.4, "hydrangea", .95]]
      .map(([x, frame, h], i) => ({ frame, position: [x, 0, kerb + 12.85], height: h, yaw: Y(180), mode: "turn", turn: .6, sway: .015, shadow: "ground", tint: GLOW_OUT, flip: i % 2 === 1 })),
    ...[-7.6, -2.4, 6.2, 11.0].map((x, i) => ({ frame: "tuft", position: [x, 0, kerb + 12.9], height: .34, yaw: Y(20 * i), cross: true, sway: .04, speed: 1.4, shadow: "none", tint: GLOW_OUT })),
    // a bird on an awning bar, one on the lamp post, one on the bench
    { frame: "bird", position: [-2.2, 2.485, zo + 1.04], height: .13, yaw: 0, mode: "turn", sway: 0, shadow: "none", tint: SUN_OUT },
    { frame: "bird", position: [5.2, 4.765, kerb - .35], height: .15, yaw: 0, mode: "turn", sway: 0, shadow: "none", tint: SUN_OUT, flip: true },
    { frame: "bird", position: [-3.25, .78, kerb - .72], height: .12, yaw: 0, mode: "turn", sway: 0, shadow: "none", tint: SUN_OUT },
    // butterflies round the flowers
    { frame: "butterfly", position: [-4.3, .95, zo + .6], height: .11, mode: "flutter", sway: 0, speed: 1, tint: SUN_OUT },
    { frame: "butterfly2", position: [3.4, 1.15, zo + .7], height: .1, mode: "flutter", sway: 0, speed: .9, tint: SUN_OUT },
    { frame: "butterfly", position: [-5.1, 1.05, kerb - .5], height: .1, mode: "flutter", sway: 0, speed: 1.1, tint: SUN_OUT }
  ];
  return cards;
}

/** Loads the decor atlas and builds both layers. `exterior`: false for the procedural shop (no baked street to dress). */
// after: a promise to wait for (settled either way) before the atlas is requested (world.js: the shop's geometry comes first on a slow link)
export async function buildGreenery({ quality, exterior = true, after = null }) {
  if (after) await Promise.resolve(after).catch(() => {});
  const atlas = await loadPaperAtlas(BASE, { low: quality.id === "low", anisotropy: Math.min(4, quality.anisotropy || 1) });
  // the open door lets the street's breeze in: the cards within ~1.6 m of it catch its gusts (the inside is still otherwise)
  const DOOR_BREEZE = { x: (FRONT.door.x0 + FRONT.door.x1) / 2, z: ROOM.zFront, radius: 1.6, strength: .9 };
  const inside = createPaperCards(atlas, insideCards(), { name: "greenery-inside", breeze: DOOR_BREEZE });
  const outside = exterior ? createPaperCards(atlas, outsideCards(), { name: "greenery-outside", wind: 1 }) : null;   // (wind: the street's breeze)
  return {
    inside, outside,
    update(t) { inside.update(t); outside?.update(t); },
    dispose() { inside.dispose(); outside?.dispose(); atlas.texture.dispose(); }
  };
}
