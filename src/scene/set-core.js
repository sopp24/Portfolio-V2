// Pure helpers of the set (no rendering, no add-ons: unit-tested in node, tests/set.test.mjs): the festoon runs' geometry (festoon.js)
// and the seal for the baked shell's hairline slits (shop.js).
import * as THREE from "three";
import { ROOM, CEILING, TRACKS } from "./layout.js";

/** Festoon runs: along the cross beams at z = +-1.1 (layout CEILING.zBeams), hung off the beam's face, scalloped between hooks.
 *  `off`: how far in front of the beam's face (m). 3 cm put the back run through the two track spots at z -1.0 (x -+2.05: the flex
  *  and a bulb went through their cans, phase 22); at 10 cm every run keeps ~6 cm clear of every can (tests/set.test.mjs). */
export function festoonPoints({ spacing = .27, sag = .17, hooks = 6, off = .1 } = {}) {
  const top = ROOM.height - CEILING.drop - .015;
  const runs = [];
  for (const zb of [1.1, -1.1]) {
    const z = zb + (zb > 0 ? -1 : 1) * (CEILING.beam / 2 + off);
    const x0 = ROOM.x0 + .08, x1 = ROOM.x1 - .08, span = (x1 - x0) / hooks;
    const bulbs = [], flex = [];
    const at = (x) => {
      const u = ((x - x0) / span) % 1;
      return new THREE.Vector3(x, top - sag * 4 * u * (1 - u), z);
    };
    for (let x = x0; x <= x1 + 1e-6; x += span / 16) flex.push(at(Math.min(x, x1)));
    for (let x = x0 + spacing * .5; x < x1; x += spacing) bulbs.push(at(x).add(new THREE.Vector3(0, -.035, 0)));
    runs.push({ bulbs, flex });
  }
  return runs;
}

/** The track spots' cans as build_shop.py builds them (rail at TRACKS.y, pivot 9 cm under it, a 16 cm can of radius ~4.6 cm aimed at
 *  `aim`): { a, b, r } segment ends and radius, for clearance checks. */
export function spotCans() {
  return TRACKS.spots.map((sp) => {
    const pivot = new THREE.Vector3(sp.at[0], TRACKS.y - .03 - .09, sp.at[1]);
    const dir = new THREE.Vector3(...sp.aim).sub(pivot).normalize();
    const c = pivot.clone().addScaledVector(dir, .05);
    return { a: c.clone().addScaledVector(dir, -.08), b: c.clone().addScaledVector(dir, .08), r: .046, top: TRACKS.y };
  });
}

// Close the hairline slits where the openings' reveals meet the wall faces: build_shop.py set each reveal plane 1 mm inside its opening
// (a .002 box centred on the edge), one quantum of gltfpack's ~1 mm position grid, so a slit of sky showed along every opening edge: a
// sparkle line at grazing angles (phase 22; fixed in build_shop.py for the next bake). The wall planes (normals along z: the back and
// front walls) keep their vertices; every other vertex lying on (within one grid step of) a wall plane has each coordinate that is
// within one step of a wall vertex's coordinate in that plane snapped onto it: the reveals' front edges land on the openings' edges,
// intermediate vertices included. Nothing moves more than ~1 mm. Integer (quantized) positions in their own units; float ones on `step`.
export function sealSlits(geometries, { step = .0012 } = {}) {
  let moved = 0;
  for (const g of geometries) {
    const a = g.attributes.position, n = g.attributes.normal;   // (gltfpack: interleaved, quantized: go through getX / setXYZ)
    const arr = a.isInterleavedBufferAttribute ? a.data.array : a.array;
    const q = arr instanceof Float32Array || arr instanceof Float64Array ? step : 1;
    const wall = (i) => !n || Math.abs(n.getZ(i)) > .9 * Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
    const planes = [];                                           // { z, xs, ys } per wall plane
    for (let i = 0; i < a.count; i++) {
      if (!wall(i)) continue;
      const z = a.getZ(i);
      let pl = planes.find((p) => Math.abs(p.z - z) < q * .5);
      if (!pl) planes.push(pl = { z, xs: [], ys: [] });
      pl.xs.push(a.getX(i)); pl.ys.push(a.getY(i));
    }
    const near = (v, list) => { for (const w of list) if (w !== v && Math.abs(w - v) <= q * 1.5) return w; return v; };
    let here = 0;
    for (let i = 0; i < a.count; i++) {
      if (wall(i)) continue;
      const z = a.getZ(i), pl = planes.find((p) => Math.abs(p.z - z) <= q * 1.5);
      if (!pl) continue;
      const x = a.getX(i), y = a.getY(i), nx = near(x, pl.xs), ny = near(y, pl.ys);
      if (nx === x && ny === y && pl.z === z) continue;
      a.setXYZ(i, nx, ny, pl.z); here++;
    }
    if (here) { (a.isInterleavedBufferAttribute ? a.data : a).needsUpdate = true; g.computeBoundingBox?.(); g.computeBoundingSphere?.(); }
    moved += here;
  }
  return moved;
}
