// Street passers-by. Phase 9b: drawn paper cutouts by default (loadDrawnWalker); the rigged 3D walkers below stay behind `?chars=3d`.
// Phase 7 / 8 (the 3D walkers): the baked walker characters (scripts/characters/defs/walker-*.js, lo only: ~7k
// triangles, ~105 KB each) with a procedural walk cycle on the shared 18-bone rig. Each walker is ONE skinned mesh (all parts merged, the anime
// uber material of character-toon.js with its drawn face) plus its inverted-hull outline and a soft contact shadow: three small draws while it
// walks by, nothing at all while it is hidden. room.js (street life) places them.
import * as THREE from "three";
// (phase 10, load diet: the rigged 3D walker's modules are imported by loadWalker only, for `?chars=3d` or when the drawings are missing)
import { loadSheet, createCutout, cutoutTierLow } from "./cutout.js";

const BASE = new URL("../../assets/characters/", import.meta.url).href;
const WALKER_IDS = ["walker-a", "walker-b", "walker-c"];
// per walker: overall scale (the rig is a 1.79 m figure) and gait (stride amplitude in radians, arm swing factor)
export const GAIT = { "walker-a": { scale: 1.0, amp: 0.26, arms: 0.75 }, "walker-b": { scale: 0.93, amp: 0.32, arms: 0.85 }, "walker-c": { scale: 0.97, amp: 0.26, arms: 0.6 } };
// the sun's horizontal travel direction (lighting.js DAY_SUN: toward +x and -z): the walkers' soft shadows stretch that way
const SUN_XZ = new THREE.Vector2(0.5, -0.73).normalize();
let shadowTex = null;
function shadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement("canvas"); c.width = 128; c.height = 32;
  const g = c.getContext("2d");
  // dark and crisp under the feet, longer and softer toward the tip (a long low-sun shadow), soft sides
  for (let x = 0; x < 128; x++) {
    const u = x / 127, a = Math.max(0, 1 - u) ** 1.4 * (u < 0.08 ? u / 0.08 : 1);
    const grad = g.createLinearGradient(0, 0, 0, 32);
    const w = 0.5 + 0.5 * (1 - u);
    grad.addColorStop(0, "rgba(0,0,0,0)"); grad.addColorStop(0.5 - 0.42 * w, "rgba(0,0,0,0)");
    grad.addColorStop(0.5, `rgba(0,0,0,${(0.55 * a).toFixed(3)})`);
    grad.addColorStop(0.5 + 0.42 * w, "rgba(0,0,0,0)"); grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad; g.fillRect(x, 0, 1, 32);
  }
  shadowTex = new THREE.CanvasTexture(c);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  return shadowTex;
}
const LEG = 0.88;   // hip to ankle (m) at scale 1

/**
 * The walk cycle on the shared 18-bone rig: bones by name, `rest` = their rest positions (Vector3 by name), gait = { scale, amp, arms },
 * ph = walk phase in radians (2 pi per gait cycle = two steps). Also used by the sprite bake (scripts/sprites) for the drawn walk cycles.
 */
export function applyWalkPose(B, rest, gait, ph) {
  const A = gait.amp;
  for (const [side, off] of [["L", 0], ["R", Math.PI]]) {
    const p = ph + off;
    const hip = A * Math.sin(p);                                                     // > 0: the leg is behind the body
    const knee = 0.05 + 0.75 * Math.pow(Math.max(0, -Math.cos(p + 0.75)), 1.5);       // flexed in early / mid swing, straight at heel strike
    const toeOff = 0.4 * Math.pow(Math.max(0, Math.sin(p - 0.25)), 4);               // the heel lifts at the end of the stance
    B[`upLeg.${side}`].rotation.set(hip, 0, 0);
    B[`lowLeg.${side}`].rotation.set(knee, 0, 0);
    B[`foot.${side}`].rotation.set(-(hip + knee) * 0.9 + toeOff, 0, 0);
    const arm = -gait.arms * hip;                                                    // the arm swings against the leg of its side
    B[`upperArm.${side}`].rotation.set(arm, 0, (side === "L" ? 1 : -1) * 0.04);
    B[`foreArm.${side}`].rotation.set(-(0.2 + 0.35 * Math.max(0, -arm)), 0, 0);
    B[`hand.${side}`].rotation.set(-0.1, 0, 0);
  }
  const twist = 0.07 * Math.sin(ph);
  B.hips.position.set(rest.hips.x, rest.hips.y + 0.028 * (Math.abs(Math.cos(ph)) - 0.6) * gait.scale, rest.hips.z);
  B.hips.rotation.set(0.03, twist, 0.025 * Math.cos(ph));
  B.spine.rotation.set(0.02, -twist * 0.6, -0.02 * Math.cos(ph));
  B.chest.rotation.set(0.02, -twist * 0.7, 0);
  B.neck.rotation.set(-0.03, twist * 0.2, 0);
  B.head.rotation.set(-0.02, twist * 0.1, 0);
}

async function loadWalker(id, { base = BASE, outline = true } = {}) {
  const [{ loadCharacterFiles, buildGeometry, buildSkeleton }, { mergeGeometries, tagGeometry }, { createToonMaterial, createOutlineMesh, setFaceState }] =
    await Promise.all([import("./character-core.js"), import("./character.js"), import("./character-toon.js")]);
  const { manifest, buffer } = await loadCharacterFiles(`${base}${id}.lo`);
  const bones = buildSkeleton(manifest);
  const byName = Object.fromEntries(bones.map((b) => [b.name, b]));
  const root = new THREE.Group();
  root.name = "walker:" + id;
  root.add(bones[0]);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const geometry = mergeGeometries(manifest.parts.map((part) => tagGeometry(buildGeometry(manifest, part, buffer), part)));
  // the anime uber material (a MeshStandardMaterial underneath: room.js hands it the daylight environment through material.envMap)
  const material = createToonMaterial({ face: manifest.face || null, toon: manifest.style?.toon || null, name: "walker" });
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = "walker-mesh:" + id;
  mesh.bind(skeleton);
  mesh.frustumCulled = false;            // the skinned bounds do not follow the pose; the group is hidden when off the pavement anyway
  mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.raycast = () => {};
  mesh.userData.noInk = true;            // the environment's post ink pass skips the characters (they carry their own outline)
  root.add(mesh);
  const outlineMesh = outline ? createOutlineMesh(mesh, { px: 1.1, maxW: 0.004, ...(manifest.style?.outline || {}) }) : null;
  if (outlineMesh) root.add(outlineMesh);
  // a soft contact shadow stretched along the low sun (the street's dynamic objects cast no shadow-map shadow): one more tiny draw
  const shadowGeo = new THREE.PlaneGeometry(2.4, 0.62);
  shadowGeo.rotateX(-Math.PI / 2);
  shadowGeo.translate(0.98, 0.006, 0);
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false, name: "walker-shadow" });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.name = "walker-shadow";
  shadow.renderOrder = 1;
  shadow.raycast = () => {};
  shadow.userData.noInk = true;
  root.add(shadow);
  /** Orient the shadow in world space for a walker group turned by `ry` about y. */
  function setHeading(ry) { shadow.rotation.y = Math.atan2(-SUN_XZ.y, SUN_XZ.x) - ry; }
  const gait = GAIT[id] || { scale: 1, amp: 0.4, arms: 0.7 };
  const rest = Object.fromEntries(bones.map((b) => [b.name, b.position.clone()]));
  const B = byName;
  // one gait cycle (two steps) covers 2 x step length; phase in radians, 2 pi per cycle
  const cycle = 2 * 2 * LEG * gait.scale * Math.sin(gait.amp);
  /** Pose for walk phase `ph` (radians). */
  function pose(ph) {
    applyWalkPose(B, rest, gait, ph);
    // a blink now and then (the drawn lids), every ~3.5 m of walking
    const bp = (((ph / (Math.PI * 2)) * 0.45) % 1 + 1) % 1;
    face.blink = bp < 0.035 ? Math.sin((bp / 0.035) * Math.PI) : 0;
    setFaceState(material, face);
  }
  const face = { lookX: 0, lookY: 0, blink: 0, smile: 0.15, open: 0, wide: 0, round: 0, brow: 0 };
  pose(0);
  return { id, root, mesh, material, outline: outlineMesh, shadow, bones: byName, scale: gait.scale, cycle, pose, setHeading, dispose() { geometry.dispose(); material.dispose(); outlineMesh?.material.dispose(); shadowGeo.dispose(); shadowMat.dispose(); } };
}

/**
 * A drawn walker (phase 9b, the default): a paper cutout (cutout.js) with the walk cycle drawn from the side (8 drawings) and from the front
 * and the back (4 each), the drawing picked by the walk phase; it flips when it turns round. Same contract as loadWalker for room.js:
 * { root, material (room.js hands it the daylight environment: unused here), scale, cycle, pose(phase), setHeading(ry), shadow, dispose }.
 */
async function loadDrawnWalker(id, { low = null } = {}) {
  // the half-size drawings on the low tier (people.js hands the tier over: see cutout.js setCutoutTier)
  const sheet = await loadSheet(id, { low: low ?? await cutoutTierLow() });
  // (phase 18: the coat's edges trail a little as they walk by; not under reduced motion)
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cut = createCutout(sheet, { name: "walker:" + id, pull: 0.05, sway: 0.0, curl: 0.04, tint: [1.0, 0.99, 0.96], warm: [0.06, 0.035, 0.0], defaultPose: "walk0", secondary: !reduced });
  const root = new THREE.Group();
  root.name = "walker:" + id;
  root.add(cut.root);
  root.userData.noInk = true;
  const shadowGeo = new THREE.PlaneGeometry(2.4, 0.62);
  shadowGeo.rotateX(-Math.PI / 2);
  shadowGeo.translate(0.98, 0.006, 0);
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false, name: "walker-shadow" });
  shadowMat.userData.paper = true;
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.name = "walker-shadow"; shadow.renderOrder = 1; shadow.raycast = () => {}; shadow.userData.noInk = true;
  root.add(shadow);
  const gait = GAIT[id] || { scale: 1, amp: 0.4, arms: 0.7 };
  const cycle = 2 * 2 * LEG * gait.scale * Math.sin(gait.amp);
  let last = 0;
  return {
    id, root, cutout: cut, shadow, scale: gait.scale, cycle,
    material: { envMap: null, needsUpdate: false },     // room.js's daylight hand-over (the drawing needs none)
    pose(ph) {
      const now = performance.now() / 1000, dt = last ? Math.min(0.1, Math.max(0, now - last)) : 0.016;
      last = now;
      cut.setPhase("walk", ph, "walkf");
      cut.update(dt);
    },
    setHeading(ry) { shadow.rotation.y = Math.atan2(-SUN_XZ.y, SUN_XZ.x) - ry; },
    dispose() { cut.dispose(); shadowGeo.dispose(); shadowMat.dispose(); }
  };
}

// Loads the walkers (drawn cutouts; the rigged 3D ones with `?chars=3d` or when the drawings are missing); resolves to [] if neither can be
// loaded (room.js then keeps its procedural figures).
export async function loadWalkers(ids = WALKER_IDS, options = {}) {
  const want3d = (() => { try { return new URLSearchParams(globalThis.location?.search || "").get("chars") === "3d"; } catch { return false; } })();
  const one = async (id) => {
    if (!want3d) { try { return await loadDrawnWalker(id, options); } catch (error) { console.warn(`Drawn walker "${id}" could not be loaded; trying the 3D one.`, error); } }
    try { return await loadWalker(id, options); } catch (error) { console.warn(`Walker "${id}" could not be loaded.`, error); return null; }
  };
  const out = await Promise.all(ids.map(one));
  return out.filter(Boolean);
}
