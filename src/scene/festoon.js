// Phase 14 (a lived-in, hand-painted shop): festoon string lights swagged along two of the ceiling's cross beams, warm glass bulbs on a
// dark flex. Built once, three draw calls in all: the bulbs (one instanced sphere), their soft halos (one point cloud: a painted glow that
// also reads on the low tier, which has no bloom) and the flex (one line strip per run, merged). lighting.js drives their brightness with the
// shop lights (setLevel): dim glass in daylight with the lights off, warm points of light once they are on. Nothing moves: no per-frame cost.
import * as THREE from "three";
import { ROOM, CEILING } from "./layout.js";
import { markNoInk } from "./postfx.js";
import { softDotTexture } from "./textures.js";

const KEEP_MASK = {      // additive, the destination alpha (the postfx mask) kept as is (as lighting.js ADD_KEEP_MASK)
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor
};

/** Festoon runs: along the cross beams at z = +-1.1 (layout CEILING.zBeams), hung off the beam's face, scalloped between hooks. */
export function festoonPoints({ spacing = .27, sag = .17, hooks = 6 } = {}) {
  const top = ROOM.height - CEILING.drop - .015;
  const runs = [];
  for (const zb of [1.1, -1.1]) {
    const z = zb + (zb > 0 ? -1 : 1) * (CEILING.beam / 2 + .03);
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

export function buildFestoons({ scene, quality }) {
  const runs = festoonPoints();
  const bulbs = runs.flatMap((r) => r.bulbs);
  const group = new THREE.Group();
  group.name = "festoons";
  // bulbs: unlit warm glass (HDR when lit: the bloom of medium / high picks them up), no painting filter or ink over them
  const bulbMat = markNoInk(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
  const geo = new THREE.SphereGeometry(.024, quality.id === "low" ? 6 : 8, quality.id === "low" ? 4 : 6);
  geo.scale(1, 1.25, 1);
  const inst = new THREE.InstancedMesh(geo, bulbMat, bulbs.length);
  const m = new THREE.Matrix4();
  bulbs.forEach((p, i) => inst.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  group.add(inst);
  // halos: a soft painted glow round each bulb
  const haloGeo = new THREE.BufferGeometry().setFromPoints(bulbs);
  const haloMat = new THREE.PointsMaterial({ map: softDotTexture(64), size: .2, sizeAttenuation: true, transparent: true, depthWrite: false, fog: false, color: 0xffffff, ...KEEP_MASK });
  const halos = new THREE.Points(haloGeo, haloMat);
  halos.renderOrder = 5;
  group.add(halos);
  // flex: one merged line set (segments)
  const seg = [];
  for (const r of runs) for (let i = 1; i < r.flex.length; i++) seg.push(r.flex[i - 1], r.flex[i]);
  const flex = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg), new THREE.LineBasicMaterial({ color: 0x2b2420, fog: false }));
  group.add(flex);
  for (const o of group.children) { o.matrixAutoUpdate = false; o.updateMatrix(); }
  scene.add(group);

  let last = -1;
  const setLevel = (level) => {
    if (Math.abs(level - last) < .002) return;
    last = level;
    bulbMat.color.setRGB(1, .8, .52).multiplyScalar(.55 + 2.9 * level);
    haloMat.color.setRGB(1, .74, .42).multiplyScalar(.04 + .4 * level);
  };
  setLevel(1);
  return { group, setLevel, count: bulbs.length };
}
