// A lived-in, hand-painted shop: festoon string lights swagged along two of the ceiling's cross beams, warm glass bulbs on a
// dark flex. Built once, three draw calls in all: the bulbs (one instanced sphere), their soft halos (one point cloud: a painted glow that
// also reads on the low tier, which has no bloom) and the flex (one line strip per run, merged). lighting.js drives their brightness with the
// shop lights (setLevel): dim glass in daylight with the lights off, warm points of light once they are on. Nothing moves: no per-frame cost.
import * as THREE from "three";
import { festoonPoints } from "./set-core.js";
import { markNoInk } from "./postfx.js";
import { softDotTexture } from "./textures.js";

export { festoonPoints };

const KEEP_MASK = {      // additive, the destination alpha (the postfx mask) kept as is (as lighting.js ADD_KEEP_MASK)
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor
};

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
