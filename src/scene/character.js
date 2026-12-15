// A baked, rigged character in the scene (phase 8: anime style). All parts are merged into ONE skinned mesh drawn with the anime uber
// material (character-toon.js: cel shading, drawn face, hair highlight band, prints), plus an optional inverted-hull outline (one more
// draw). The face is drawn by the shader: blinking, iris tracking, talking mouth shapes (visemes), smile and brow raise are uniforms.
import * as THREE from "three";
import { loadCharacterFiles, buildGeometry, buildSkeleton, resolveTier } from "./character-core.js";
import { createToonMaterial, createOutlineMesh, setFaceState, toonId } from "./character-toon.js";

const clamp = THREE.MathUtils.clamp;

// talking mouth shapes: open, wide, round (character-toon.js toonMouth)
const VISEMES = {
  a: [0.85, 0.35, 0.0], i: [0.32, 0.9, 0.0], u: [0.34, 0.0, 0.92], e: [0.55, 0.62, 0.08], o: [0.7, 0.05, 0.78], n: [0.08, 0.2, 0.1]
};
const VISEME_SEQ = ["a", "e", "o", "i", "a", "n", "u", "e", "a", "o", "n", "i", "e", "a", "u", "o"];

// Adds the per-vertex part id (toonMat) to a part geometry.
export function tagGeometry(geometry, part) {
  const n = geometry.attributes.position.count, id = toonId(part.material, part.name);
  geometry.setAttribute("toonMat", new THREE.BufferAttribute(new Float32Array(n).fill(id), 1));
  return geometry;
}

export class Character {
  constructor(id) {
    this.id = id;
    this.root = new THREE.Group();
    this.root.name = "character:" + id;
    this.bones = {};
    this.meshes = {};
    this.eyes = [];
    this.outline = null;
    this.state = { blink: 0, nextBlink: 1.5 + Math.random() * 3, headYaw: 0, headPitch: 0, eyeYaw: 0, eyePitch: 0, jaw: 0, talk: 0, smile: 0,
      open: 0, wide: 0, round: 0, brow: 0, viseme: 0, visemeT: 0 };
    this.face = { lookX: 0, lookY: 0, blink: 0, smile: 0, open: 0, wide: 0, round: 0, brow: 0 };
    this.lod = null;
  }

  bone(name) { return this.bones[name]; }

  dispose() {
    this.root.traverse((o) => { o.geometry?.dispose?.(); });
  }

  /**
   * Build everything from a loaded manifest/buffer pair.
   *  - quality: "high" | "medium" | "low" (tier; defaults from the level of detail: hi = high, lo = medium)
   *  - merge: one skinned mesh for ALL parts (one draw, plus the outline). `meshes[partName]` then points at the merged mesh. The character
   *    harness turns it off to inspect single parts (one mesh per part, same material, no outline).
   *  - outline: draw the inverted-hull outline (one extra draw). Default: on, except on the low tier.
   */
  build(manifest, buffer, { quality = null, lod = null, merge = true, outline = null } = {}) {
    this.manifest = manifest;
    this.tier = resolveTier({ quality, lod: lod ?? manifest.lod });
    const bones = buildSkeleton(manifest);
    for (const b of bones) this.bones[b.name] = b;
    this.root.add(bones[0]);
    this.root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones);
    const material = createToonMaterial({ face: manifest.face || null, toon: manifest.style?.toon || null, name: "toon:" + this.id });
    this.material = material;
    this.materials = {};
    const groups = merge ? [manifest.parts] : manifest.parts.map((p) => [p]);
    for (const parts of groups) {
      const geometries = parts.map((part) => tagGeometry(buildGeometry(manifest, part, buffer), part));
      const geometry = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries);
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.name = merge ? "character-mesh:" + this.id : parts[0].name;
      mesh.bind(this.skeleton);
      mesh.frustumCulled = false;
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.raycast = () => {}; // picking uses dedicated proxies
      mesh.userData.noInk = true; // the environment's post ink pass skips the characters (they carry their own outline)
      this.root.add(mesh);
      for (const part of parts) { this.materials[part.name] = material; this.meshes[part.name] = mesh; }
    }
    this.materials.skin = material;
    const wantOutline = outline ?? this.tier !== "low";
    if (merge && wantOutline) {
      const body = this.meshes[manifest.parts[0].name];
      this.outline = createOutlineMesh(body, manifest.style?.outline || {});
      this.root.add(this.outline);
    }
    this.lod = manifest.lod;
    return this;
  }

  /**
   * opts: { lookAt: Vector3 (world), look: 0..1 (how strongly to face it), talk: 0..1, smile: 0..1, headYawLimit, headPitchLimit,
   * restYaw, restPitch }. Applies head / eye tracking, blinking, the talking mouth shapes and the smile. Body posing is done by the caller.
   */
  animateFace(dt, elapsed, { lookAt = null, look = 0.7, talk = 0, smile = 0, headYawLimit = 0.9, headPitchLimit = 0.35, restYaw = 0, restPitch = 0 } = {}) {
    const s = this.state;
    const k = 1 - Math.exp(-6 * dt);
    let yaw = restYaw, pitch = restPitch;
    if (lookAt) {
      const head = this.bones.head;
      head.parent.updateWorldMatrix(true, false);
      const origin = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
      const rootInv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
      const local = lookAt.clone().applyMatrix4(rootInv).sub(origin.clone().applyMatrix4(rootInv));
      const yawTo = Math.atan2(local.x, local.z);
      const pitchTo = -Math.atan2(local.y, Math.hypot(local.x, local.z));
      yaw = clamp(yawTo, -headYawLimit, headYawLimit) * look + restYaw * (1 - look);
      pitch = clamp(pitchTo, -headPitchLimit, headPitchLimit) * look + restPitch * (1 - look);
    }
    s.headYaw += (yaw - s.headYaw) * k;
    s.headPitch += (pitch - s.headPitch) * k;
    const drift = Math.sin(elapsed * 0.6 + this.id.length) * 0.02;
    this.bones.neck.rotation.set(s.headPitch * 0.35, s.headYaw * 0.35, 0);
    this.bones.head.rotation.set(s.headPitch * 0.65 + drift * 0.5, s.headYaw * 0.65 + drift, Math.sin(elapsed * 0.4) * 0.015);
    // eyes lead the head a little: the drawn irises slide inside the eye shape
    const eyeYaw = clamp((yaw - s.headYaw) * 1.2, -0.3, 0.3);
    const eyePitch = clamp((pitch - s.headPitch) * 1.2, -0.2, 0.2);
    s.eyeYaw += (eyeYaw - s.eyeYaw) * (1 - Math.exp(-14 * dt));
    s.eyePitch += (eyePitch - s.eyePitch) * (1 - Math.exp(-14 * dt));
    // blink
    s.nextBlink -= dt;
    if (s.nextBlink <= 0 && s.blink <= 0) { s.blink = 1; s.nextBlink = 2.2 + Math.random() * 3.8; if (Math.random() < 0.15) s.nextBlink = 0.35; }
    if (s.blink > 0) s.blink = Math.max(0, s.blink - dt * 7.5);
    const closed = s.blink > 0 ? Math.sin(Math.min(1, 1 - s.blink) * Math.PI) : 0;
    // talking: a new mouth shape every ~0.1 s (an irregular rhythm), eased towards it; between phrases the mouth rests
    s.talk += (talk - s.talk) * (1 - Math.exp(-8 * dt));
    s.visemeT -= dt;
    if (s.visemeT <= 0) { s.viseme = (s.viseme + 1 + (Math.random() < 0.25 ? 1 : 0)) % VISEME_SEQ.length; s.visemeT = 0.08 + Math.random() * 0.09; }
    const pause = 0.55 + 0.45 * Math.sin(elapsed * 1.7 + 0.6) * Math.sin(elapsed * 0.9);   // > 0.1: speaking, else a short pause
    const v = VISEMES[pause > 0.12 ? VISEME_SEQ[s.viseme] : "n"];
    const kv = 1 - Math.exp(-20 * dt);
    s.open += (v[0] * s.talk - s.open) * kv;
    s.wide += (v[1] - s.wide) * kv;
    s.round += (v[2] - s.round) * kv;
    s.smile += (smile - s.smile) * (1 - Math.exp(-5 * dt));
    s.brow += ((0.55 * s.smile + 0.25 * s.talk * Math.max(0, Math.sin(elapsed * 2.3))) - s.brow) * (1 - Math.exp(-6 * dt));
    this.bones.jaw.rotation.x = 0;   // the mouth is drawn: the jaw bone stays still (no stretched chin)
    const f = this.face;
    f.lookX = s.eyeYaw * 0.0125; f.lookY = -s.eyePitch * 0.011; f.blink = closed;
    f.open = s.open; f.wide = s.wide; f.round = s.round; f.smile = s.smile; f.brow = s.brow;
    setFaceState(this.material, f);
  }

  // closed = 0 (open) .. 1 (shut): sets the drawn lids directly (tests / harness)
  setLids(closed) { this.face.blink = closed; setFaceState(this.material, this.face); }
}

// quality: pass the shop's quality id ("high" | "medium" | "low") so low gets the cheapest setup (lod "lo" alone cannot tell medium from low).
export async function loadCharacter(id, { lod = "hi", base = "assets/characters/", quality = null, merge = true, outline = null } = {}) {
  const { manifest, buffer } = await loadCharacterFiles(`${base}${id}.${lod}`);
  const c = new Character(id);
  return c.build(manifest, buffer, { quality, lod, merge, outline });
}

// Concatenates skinned part geometries (same attribute layout: position, normal, color, skinIndex, skinWeight, toonMat, plus the optional
// density channel when every part carries it).
export function mergeGeometries(geometries) {
  const names = ["position", "normal", "color", "skinIndex", "skinWeight"];
  if (geometries.every((g) => g.attributes.toonMat)) names.push("toonMat");
  if (geometries.every((g) => g.attributes.density)) names.push("density");
  let vertices = 0, indices = 0;
  for (const g of geometries) { vertices += g.attributes.position.count; indices += g.index.count; }
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const first = geometries[0].attributes[name];
    const array = new first.array.constructor(vertices * first.itemSize);
    let offset = 0;
    for (const g of geometries) { array.set(g.attributes[name].array, offset); offset += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(array, first.itemSize));
  }
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let at = 0, base = 0;
  for (const g of geometries) {
    const src = g.index.array;
    for (let i = 0; i < src.length; i++) index[at + i] = src[i] + base;
    at += src.length; base += g.attributes.position.count;
    g.dispose();
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}
