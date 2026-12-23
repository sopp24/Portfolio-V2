// The world: renderer, scene assembly, intro choreography, render loop, quality governor and the
// public API the UI talks to. Nothing here knows about DOM panels: the UI subscribes to events.
import * as THREE from "three";
import { ROOM, CAMERA, ISLAND, WALL_RUNS, BACK_WINDOW } from "./layout.js";
import { detectTier, manualTier, stepDown, TIERS, prefersReducedMotion } from "./quality.js";
import { createUpgrader, upgradeAllowed, readRecord, writeRecord } from "./upgrade.js";
import { createGovernor } from "./governor.js";
import { createMaterials } from "./materials.js";
import { buildAssets, atlasPlane } from "./assets.js";
import { createEnvironment } from "./environment.js";
import { createFillerSystem } from "./records.js";
import { StaticBatcher, disposeObject } from "./util.js";
import { buildRoom } from "./room.js";
import { buildWallDisplays, buildCounter, buildShelving, buildWindowDisplay } from "./furniture.js";
import { buildShopFit } from "./shopfit.js";
import {
  buildTurntable, buildCounterClutter, buildSpeakers, buildLuckyCat, buildDocuments, buildAppsRack, buildAboutCorner, buildListeningCorner, buildClutter, buildPlant
} from "./props.js";
// (people.js, the cast, is imported when the cast is built: it and its behaviour / talk / bubble modules are not part of the first load)
let peopleModule = null;
const importPeople = () => import("./people.js").then((m) => (peopleModule = m));
import * as cutoutModule from "./cutout.js";
import { buildLighting, HAZE } from "./lighting.js";
import { buildDetails } from "./details.js";
import { buildDressing } from "./dressing.js";
import { createPostFX, precompilePostFX, loadExtraPasses, markCrisp, markNoInk } from "./postfx.js";
import { createInteraction } from "./interaction.js";
import { createFloorReflection } from "./reflection.js";
import { loadBakedShop, fetchBakedShop, loadShopTexture, createShopProbeCapture } from "./shop.js";
import { buildGreenery, GREENERY_COLLIDERS } from "./greenery.js";
import { addContactShadow } from "./kit.js";
import { createLookControls } from "../controls/look.js";
import { createWalkControls } from "../controls/walk.js";
import { COUNTER } from "./layout.js";
import { ensureRecordDetail } from "./records.js";
import { MUSIC_PROJECTS } from "../data/music.js";

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
// the textures held by a set of objects (materials, { texture } records, arrays: two levels deep), each once
function texturesIn(roots) {
  const found = new Set();
  const visit = (v, depth) => {
    if (!v || typeof v !== "object" || depth > 3) return;
    if (v.isTexture) { if (v.image) found.add(v); return; }
    if (v.isMaterial) { for (const k of Object.keys(v)) if (v[k]?.isTexture && v[k].image) found.add(v[k]); return; }
    if (v.isObject3D || ArrayBuffer.isView(v) || v instanceof HTMLElement) return;
    for (const k of Object.keys(v)) visit(v[k], depth + 1);
  };
  for (const r of roots) visit(r, 0);
  return [...found];
}
async function preuploadWhile(renderer, pending, roots) {
  let done = false;
  pending.then(() => { done = true; }, () => { done = true; });
  await Promise.resolve();
  if (done) return;
  for (const t of texturesIn(roots)) {
    if (done) return;
    try { renderer.initTexture(t); } catch { /* uploaded at first use instead */ }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}
const STALL_S = 20;
// rejects when `promise` has made no progress (lastProgress() unchanged) for STALL_S seconds; its own result otherwise
function stallGuard(promise, lastProgress) {
  return new Promise((resolve, reject) => {
    let awake = performance.now();   // (a hidden tab's network is throttled and its timers slowed: that time is not a stall)
    const timer = setInterval(() => {
      const now = performance.now();
      if (document.hidden) { awake = now; return; }
      if (now - Math.max(lastProgress(), awake) > STALL_S * 1000) { clearInterval(timer); reject(new Error(`no progress for ${STALL_S} s`)); }
    }, 1000);
    promise.then((v) => { clearInterval(timer); resolve(v); }, (e) => { clearInterval(timer); reject(e); });
  });
}
const idle = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 800 }) : setTimeout(fn, 60));

export { MUSIC_PROJECTS };

// Draw-budget diet for a tier (tiers that set `casterMin` / `lowDetail`; see quality.js). Pure render-cost cuts, never visible geometry that the
// visitor can interact with:
//  * small meshes stop casting into the sun shadow map (their shadow is a few texels; the shadow pass re-draws every caster),
//  * on the lowest tier the records and app cases (~7 meshes each, 30+ objects sitting in bins) stop casting too: their shadows live inside the
//    bins and the shadow pass was spending ~170 draws on them,
//  * meshes flagged `userData.lowHide` (decoration other files may mark: wires, far micro props) are hidden on the lowest tier.
// They still RECEIVE shadows and stay pickable; skinned meshes (characters) keep casting.
const _sphere = new THREE.Sphere();
const TIER_RANK = { low: 0, medium: 1, high: 2 };
function applyDetailBudget(scene, quality) {
  // light budget: lights tagged userData.minTier above this tier leave the light loop (a manual step back up brings them back)
  const rank = TIER_RANK[quality.id] ?? 2;
  let lights = 0;
  scene.traverse((o) => {
    if (!o.isLight) return;
    if (o.userData.minTier) {
      const allowed = rank >= (TIER_RANK[o.userData.minTier] ?? 0);
      if (!allowed && o.visible) { o.visible = false; o.userData.budgetHidden = true; }
      else if (allowed && o.userData.budgetHidden) { o.visible = true; o.userData.budgetHidden = false; }
    }
    if (o.visible && !o.isAmbientLight) lights++;
  });
  if (!quality.casterMin && !quality.lowDetail) return { uncast: 0, hidden: 0, lights };
  let uncast = 0, hidden = 0;
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (quality.lowDetail && o.userData?.lowHide && o.visible) { o.visible = false; hidden++; return; }
    if (!o.isMesh || !o.castShadow || o.isSkinnedMesh || o.isInstancedMesh) return;
    let pick = null;
    for (let p = o; p && !pick; p = p.parent) pick = p.userData?.pick || null;
    if (pick) {
      if (quality.lowDetail && (pick.kind === "project" || pick.kind === "music" || pick.kind === "app")) { o.castShadow = false; uncast++; }
      return;   // anything else the visitor can click keeps its shadow
    }
    const geometry = o.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    _sphere.copy(geometry.boundingSphere).applyMatrix4(o.matrixWorld);
    if (_sphere.radius < quality.casterMin) { o.castShadow = false; uncast++; }
  });
  return { uncast, hidden, lights };
}

export async function createWorld({ canvas, projects, categories, applications, profile, language = "fr", onProgress = () => {}, tier = null }) {
  const listeners = new Map();
  const on = (name, cb) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(cb); return () => listeners.get(name).delete(cb); };
  const emit = (name, payload) => { for (const cb of listeners.get(name) || []) { try { cb(payload); } catch (error) { console.error(error); } } };

  const reducedMotion = prefersReducedMotion();
  let quality = tier || detectTier();
  let manualQuality = !!tier || !!manualTier();      // a hand-picked tier: the auto-upgrade (upgrade.js) never overrides it
  const steps = { done: 0, total: 22, net: 0, label: "" };   // (total: the progress() calls below, on every path)
  // the loading screen's value = the downloads (the baked shop's files, 45 %) + the build steps (55 %), both real and monotonic
  // (the downloads now start first and overlap the CPU-bound setup, so a step-only bar would sit still while the files arrive)
  const useBaked = !new URLSearchParams(location.search).has("procedural");
  const report = () => onProgress(useBaked ? .45 * steps.net + .55 * steps.done / steps.total : steps.done / steps.total, steps.label);
  // (a performance mark per step: "world:<step>", for load profiling, docs/PERFORMANCE.md)
  const progress = (label) => { steps.done = Math.min(steps.total, steps.done + 1); steps.label = label; report(); performance.mark?.(`world:${label}`); };
  // everything the first frame needs is requested at once, before the CPU-bound setup below: the baked shop's files (all of them
  // together, shop.js fetchBakedShop), the cast's drawing sheets (cutout.js caches them: people.js picks the same promises up) and the
  // paper decor's atlas (greenery.js: the ivy, window boxes and street trees of the intro shot).
  // phase 19: a stalled connection (a request that never answers, no error either) must not hold the loader forever: with no progress
  // on the shop's files for STALL_S seconds, the procedural shop is built instead (the same path as a failed download). Any progress
  // (a chunk of the GLB, a texture in) restarts the wait, so a slow link is never cut off.
  let lastNet = performance.now();
  const shopFiles = useBaked ? stallGuard(fetchBakedShop(quality, { onProgress: (f) => { lastNet = performance.now(); steps.net = Math.max(steps.net, f); report(); } }), () => lastNet) : null;
  shopFiles?.catch(() => {});
  const captureShots = !!new URLSearchParams(location.search).get("capture");
  // the cast's sheets are fetched after the intro is up (loadPeople), not with the shop's files (they shared the slow link with them)
  const chars3d = new URLSearchParams(location.search).get("chars") === "3d";   // (people.js CHARS_3D)
  if (!chars3d && captureShots) for (const id of ["shopkeeper", "visitor-a", "visitor-b"]) cutoutModule.loadSheet(id, { low: quality.id === "low" }).catch(() => {});
  // (its atlas is requested with the shop's second wave, once the geometry is in: prefetch.js, shop.js fetchBakedShop)
  const greeneryReady = buildGreenery({ quality, exterior: useBaked, after: shopFiles });
  greeneryReady.catch(() => {});

  // --------------------------------------------------------------------------------- renderer
  // `?capture=1` = deterministic frames for screenshots/tests: keep the drawing buffer and freeze the adaptive governor (a software
  // renderer would otherwise lower the pixel ratio / tier mid-capture and make every screenshot a different quality).
  const captureMode = captureShots;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", alpha: false, stencil: false, preserveDrawingBuffer: captureMode });
  // phase 23: a cutout's late atlas (the shopkeeper's chores and gestures, cutout.js loadLate) goes up to the GPU in an idle task once
  // decoded, before the cutouts switch to it: the first frame that bound it uploaded it (a hitch on his first chore). (The hook is
  // cutout.js setLateUploader, when present: the late drawings wait for this promise.)
  cutoutModule.setLateUploader?.((texture) => new Promise((resolve) => idle(() => {
    if (!disposed) { try { renderer.initTexture(texture); } catch { /* uploaded at first use */ } }
    resolve();
  })));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Tone mapping + grade live in ONE custom pass (postfx.js: colour-preserving "Neutral" shoulder + filmic grade); the renderer itself
  // only writes linear HDR into the composer, so no renderer tone mapping here.
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false; // reset once per frame (below): otherwise stats() only ever sees the last post-processing pass
  const deviceRatio = window.devicePixelRatio || 1;
  let ratio = Math.min(deviceRatio, quality.dprCap);
  renderer.setPixelRatio(ratio);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(HAZE.color, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, window.innerWidth / window.innerHeight, .08, 120);
  camera.position.copy(CAMERA.position);
  scene.add(camera);

  // --------------------------------------------------------------------------------- context
  const musicProjects = MUSIC_PROJECTS;
  const ctx = {
    scene, quality, lang: language, camera, renderer, reducedMotion,
    owned: [], localized: [], pickRoots: [], lights: {}, neonMaterials: [], neonLights: [], updaters: [], decorMaterial: null
  };
  progress("renderer");

  const materials = createMaterials(quality, () => progress("materials"), { quick: useBaked });   // (full-size textures: introJobs below)
  ctx.materials = materials;
  await nextFrame();

  const assets = await buildAssets(quality, applications, () => progress("artwork"), language);
  ctx.assets = assets;
  ctx.localized.push({ texture: assets.poster.texture, draw: assets.poster.redraw });
  await nextFrame();

  scene.environment = createEnvironment(renderer, { size: quality.envSize });
  materials.applyEnvironment?.(scene.environment); // glossy materials reflect the daylight stand-in a bit harder than matte ones
  const dayEnvironment = scene.environment;
  progress("environment");

  // The baked shop (assets/shop, built and light-baked in Blender: scripts/blender/README.md). It replaces the procedural room, shop fit and
  // furniture (the builders below skip what it provides when ctx.baked is set); `?procedural=1` or a failed load keeps the procedural shop.
  let baked = null;
  // while the shop's files are still on their way (a slow link), the textures that already exist (the procedural materials, the
  // artwork atlases) go to the GPU, one per task: a canvas is painted at its first upload, and these uploads were ~2 s of the first frame
  // on a slow phone. It stops as soon as the files are in (on a fast link it does nothing: they are).
  if (shopFiles) await preuploadWhile(renderer, shopFiles, [materials, assets]);
  if (shopFiles) {
    try { baked = await loadBakedShop(ctx, { files: shopFiles }); } catch (error) { console.warn("Baked shop unavailable: building the procedural shop.", error); }
  }
  if (!baked) { steps.net = 1; report(); }
  ctx.baked = baked;
  // the second wave of the shop's files (the street's maps, the sky, the light volume, the placeholders) arrives while the shop is
  // built below: each image goes to the GPU in its own task as it comes in, not inside the first frame (phase 23)
  const uploads = [];
  let uploading = null;
  const uploadNext = () => {
    const t = uploads.shift();
    if (t) { try { renderer.initTexture(t); } catch { /* uploaded at first use */ } }
    uploading = uploads.length ? setTimeout(uploadNext, 0) : null;
  };
  baked?.onTexture((t) => { uploads.push(t); if (!uploading) uploading = setTimeout(uploadNext, 0); });
  // the procedural shop's room (painted walls, ceiling, street: room-procedural.js) is only downloaded when it is the one being built
  ctx.proceduralRoom = baked ? null : await import("./room-procedural.js");
  // the paper-cutout floor plants (greenery.js) stand in the walkable area's corners: their footprints join the shop's colliders now (the
  // cutouts themselves load after the first frame), so the walk controls and the walking customers avoid them from the start
  if (baked) baked.colliders.push(...GREENERY_COLLIDERS.map((c) => ({ ...c })));
  // the plane tree's crown is repainted as paper billboards (greenery.js): its 3D leaf masses are hidden from the start (they would show
  // for a moment before the cutouts arrive) and come back only if the decor atlas cannot be loaded (their shadow stays in the bake)
  const treeLeaves = (baked?.exteriorMeshes || []).filter((o) => o.userData.bakedMaterial === "x_leaves");
  for (const o of treeLeaves) o.visible = false;
  if (baked) {
    // the realistic shop: neutral blacks (the v2 palette's blacks are navy inks: they read blue next to the baked timber and metal)
    for (const [key, hex] of [["blackMetal", 0x1b1b1c], ["plasticBlack", 0x151515], ["rubber", 0x18181a], ["fabricBlack", 0x161617]]) materials[key]?.color?.setHex(hex);
  }
  const anchorAt = (name, fallback) => baked?.anchor(name)?.toArray() || fallback;
  progress("shop");

  // shared helper materials / batching
  const batcher = new StaticBatcher();
  ctx.batcher = batcher;
  ctx.edgeMaterial = new THREE.MeshStandardMaterial({ color: 0xe8dec8, roughness: .9, normalMap: materials.cardboard.normalMap, normalScale: new THREE.Vector2(.5, .5) });
  ctx.paperNormal = materials.cardboard.normalMap;
  const decorMaterial = new THREE.MeshStandardMaterial({ map: assets.decor.texture, roughness: .6, metalness: 0, envMapIntensity: .7, name: "decor" });
  const posterMaterial = new THREE.MeshStandardMaterial({ map: assets.poster.texture, roughness: .72, envMapIntensity: .5, name: "poster" });
  const stickerMaterial = new THREE.MeshStandardMaterial({ map: assets.sticker.texture, roughness: .5, alphaTest: .45, envMapIntensity: .6, name: "sticker" });
  ctx.owned.push(ctx.edgeMaterial, decorMaterial, posterMaterial, stickerMaterial);
  ctx.batchDecor = (geometry, position, rotation, options = {}) => batcher.add(geometry, decorMaterial, position, rotation, { cast: false, ...options });
  ctx.batchPoster = (geometry, position, rotation, options = {}) => batcher.add(geometry, posterMaterial, position, rotation, { cast: false, ...options });
  ctx.sticker = (index, position, rotation, size = .12) => {
    const cell = assets.sticker.cells[index % assets.sticker.cells.length];
    batcher.add(atlasPlane(size, size, cell), stickerMaterial, position, rotation, { cast: false });
  };
  // ~2300 sleeves stand in the crates of the island and the wall runs (one InstancedMesh, 6 draws a pass whatever the count)
  ctx.filler = createFillerSystem({ decorAtlas: assets.decor, quality, edgeMaterial: ctx.edgeMaterial, capacity: 2600 });
  // baked shop: the sleeves standing in the crates take their diffuse light from the baked light volume (shop.js), not from the probe and
  // the shadow-free spots: deep in a crate they darken, the crate walls shade them, the spots' pools land on them (no extra draw)
  if (baked?.volume) {
    const [, , , , face, back] = ctx.filler.mesh.material;
    baked.patchVolumeMaterial(face, { instanced: true });
    baked.patchVolumeMaterial(back, { instanced: true });
    baked.patchVolumeMaterial(ctx.edgeMaterial);
  }
  progress("setup");

  // --------------------------------------------------------------------------------- build
  const room = buildRoom(ctx);
  progress("room");
  await nextFrame();
  // the owner's plans: the central island (category crates + the project records at its front end), the wall runs and LP ledges
  const gondola = buildShopFit(ctx, projects, categories);
  const wall = buildWallDisplays(ctx, assets);
  buildCounter(ctx);
  buildShelving(ctx);
  buildWindowDisplay(ctx, assets);
  progress("furniture");
  await nextFrame();

  const turntable = buildTurntable(ctx, anchorAt("turntable", [2.78, 1.02 + .006, -3.64]));
  buildTurntable(ctx, anchorAt("turntable-2", [3.33, 1.02 + .006, -3.5]), { decorative: true, rotationY: -.12 });   // second deck (the owner's photos show several)
  buildCounterClutter(ctx);
  buildSpeakers(ctx);
  const cat = buildLuckyCat(ctx);
  const docs = buildDocuments(ctx, profile);
  const rack = buildAppsRack(ctx, applications);
  const about = buildAboutCorner(ctx, profile, musicProjects);
  buildListeningCorner(ctx);
  buildClutter(ctx);
  buildDetails(ctx);
  buildDressing(ctx, { atlas: gondola.atlas, projects, categories });   // CDs / tapes, prices, stickers, the boss's objects with a story
  if (baked) {
    // plants of the lounge and the back wall (procedural leaves, placed at the baked anchors), soft contact shadows under the cast
    // (no shadow maps in the baked shop: the room's shadows are in the lightmap)
    // (the potted plants are painted paper cutouts now: greenery.js; the 3D ones come back only if the atlas fails, below)
    for (const name of ["customer-a", "customer-b", "shopkeeper"]) {
      const p = baked.anchor(name);
      if (p) addContactShadow(ctx, { x: p.x, z: p.z, width: .8, depth: .7, opacity: .42 });
    }
  }
  // the procedural 3D potted plants of the baked shop: only a fallback for the painted ones (greenery.js) if the cutout atlas fails
  const build3DPlants = () => {
    for (const name of ["plant-lounge", "plant-window", "plant-door", "plant-counter"]) {
      const a = baked.anchors.get(name);
      if (a) buildPlant(ctx, a.position.x, 0, a.position.z, a.scale || 1.4, { "plant-lounge": 2, "plant-window": 5, "plant-door": 4, "plant-counter": 3 }[name]);
    }
    for (const [x, seed] of [[-.28, 3], [1.72, 7]]) buildPlant(ctx, x, 0, ROOM.zFront + .74, 1.7, seed, { pot: 0x5f6462 });
    buildPlant(ctx, ROOM.x0 + .25, 1.57, -4.85, .55, 1);                  // the about corner's shelf
  };
  // greenery and small life as painted paper cutouts (greenery.js, paper.js) arrive after the first frame (loadGreenery below)
  let greenery = null;
  progress("props");
  await nextFrame();

  // the shopkeeper and the customers join after the intro is up (loadPeople, below): behind the closed shopfront they are not
  // needed for the first view, and their drawings were ~330 KB of the slow link before it. ?capture=1 keeps them in the load.
  let shopkeeper = null, customers = null;
  if (captureShots) { const P = await importPeople(); shopkeeper = await P.buildShopkeeper(ctx); customers = await P.buildCustomers(ctx); }
  progress("people");

  const staticRoot = new THREE.Group();
  staticRoot.name = "static";
  scene.add(staticRoot);
  batcher.build(staticRoot, "static");
  progress("batch");

  const lighting = buildLighting(ctx);
  progress("lighting");
  // Baked shop: the image-based light of everything dynamic is the lit shop itself (one cube capture, lights and neon on), not the daylight
  // stand-in; the street outside keeps the daylight one.
  // captured while the intro is on screen (one cube face per idle task, startShopProbe below), not in the load: the closed
  // shop seen from the street does not need it, and it was ~6 s of a slow phone's CPU before the intro. Entering finishes it at once.
  let shopProbe = null, shopProbeJob = null;
  const PROBE_AT = baked?.anchor("probe") || new THREE.Vector3(ISLAND.cx, 1.3, .2);
  const applyShopProbe = (texture) => {
    shopProbe = texture;
    if (!texture) return;
    scene.environment = texture;
    materials.applyEnvironment?.(texture);
    room.exterior?.traverse((o) => { if (o.material?.isMeshStandardMaterial) o.material.envMap = dayEnvironment; });
    baked.setExteriorEnvironment(dayEnvironment);
    if (!probeTexture) probeTexture = texture;   // (the floor's room probe: captureRoomProbe)
  };
  if (baked) {
    let saved = null;
    shopProbeJob = createShopProbeCapture(renderer, scene, PROBE_AT, {
      size: quality.envSize || 128, hide: [lighting.dust, lighting.shafts].filter(Boolean),
      before: () => { saved = lighting.getLevels(); lighting.setShopLights(true, true); lighting.setNeon(true, true); },
      after: () => lighting.setLevels(saved)
    });
  }
  const finishShopProbe = () => { if (!shopProbeJob) return; const job = shopProbeJob; shopProbeJob = null; applyShopProbe(job.finish()); };

  const records = [...gondola.records, ...about.records];
  const apps = rack.cards;
  const pickRoots = ctx.pickRoots;
  void wall; void docs; void cat;

  // The mirror pass leaves out what only produced milky veils or cost triangles: the floor itself, light shafts, dust, the ceiling sheet (the
  // fixtures and sign wires hanging from it smeared into horizontal streaks) and the characters (3 skinned meshes re-drawn for a blur).
  const ceilingSheet = scene.children.find((o) => o.isMesh && o.material?.name === "ceilingSky");
  const characterRootsOf = (keeper, list) => [keeper?.root, ...(Array.isArray(list) ? list.map((c) => c.char?.root || c.root) : [])].filter(Boolean);
  const reflectionHide = [room.floor, baked?.floor, lighting.shafts, lighting.dust, ceilingSheet, ...characterRootsOf(shopkeeper, customers)].filter(Boolean);
  const reflection = createFloorReflection({ renderer, scene, camera, material: baked?.materials.get("floor") || materials.floor, hide: reflectionHide, scale: quality.reflScale ?? .5 });
  reflection.setEnabled(!!quality.reflections);
  // --------------------------------------------------------------------------------- post + controls + interaction
  await loadExtraPasses(quality);   // (high tier only: GTAO / depth of field, a separate vendored bundle)
  const makePostFX = (q = quality, pixelRatio = ratio) => createPostFX({ renderer, scene, camera, quality: q, width: window.innerWidth, height: window.innerHeight, pixelRatio, aoHide: [lighting.shafts], reducedMotion });
  let postfx = makePostFX();
  progress("postfx");

  const interfaceSelector = "#site-header, .screen-overlay, .record-dock, .liner-panel, .dialog, dialog, .mode-2d, .assistant, .mobile-controls, button, a, input, select, textarea, .toast, .radio-card, .hud-card";
  const isOverInterface = (target) => target instanceof Element && !!target.closest(interfaceSelector) && target !== canvas;
  let interaction = null;
  const look = createLookControls({
    camera, canvas, reducedMotion, isOverInterface,
    onPointer: (p) => interaction?.setPointer(p),
    onTap: (p) => interaction?.handleTap(p)
  });
  // ---- navigation: "fixed" (look.js: the fixed camera, touch and the "Vue fixe" option) or "walk" (walk.js: desktop first-person walking).
  // The app picks the mode (world.setNavigation); interaction.js talks to whichever is active through `controls`.
  let nav = "fixed";
  let navBlend = null;        // a short camera blend when the mode changes inside the shop
  let apiRef = null;          // the public API (below): the environment exposes its colliders there (getColliders)
  const blockersOf = (list) => (Array.isArray(list) ? list : []).map((c) => c?.char?.root || c?.root).filter(Boolean);
  const walkBlockers = blockersOf(customers);   // (late customers join it: loadPeople)
  const walkTmp = new THREE.Vector3();
  const walk = createWalkControls({
    camera, canvas, reducedMotion,
    getColliders: () => (apiRef && typeof apiRef.getColliders === "function" ? apiRef.getColliders() : null),
    // the decorative customers stand in the aisles: the visitor walks around them, not through them
    getDynamicColliders: () => walkBlockers.map((o) => { o.getWorldPosition(walkTmp); return { x0: walkTmp.x - .22, z0: walkTmp.z - .22, x1: walkTmp.x + .22, z1: walkTmp.z + .22 }; }),
    onInteract: () => interaction?.activateAimed(),
    onEscape: () => emit("walk-escape", {}),
    onState: (s) => { if (nav === "walk") interaction?.setAim(s.aim); emit("walk", { ...s, mode: nav }); }
  });
  walk.setEnabled(false);
  const controls = {
    setPointerLock: (v) => (nav === "walk" ? walk : look).setPointerLock(v),
    setZoom: (fov) => (nav === "walk" ? walk : look).setZoom(fov),
    getHome: () => (nav === "walk" ? walk : look).getHome(),
    getTargetFov: () => (nav === "walk" ? walk : look).getTargetFov()
  };
  interaction = createInteraction({
    scene, camera, canvas, pickRoots, records, apps, quality, getLanguage: () => ctx.lang, getPostfx: () => postfx, look: controls, reducedMotion,
    onEmptyClick: () => { if (nav === "walk") walk.requestLock(); },
    onHover: (info) => emit("hover", info),
    onSelect: (info) => emit("select", info),
    onHeldChange: (info) => emit("held", info),
    onSound: (name) => emit("sound", name),
    // a record held close to the camera would be blown out by the lights standing right behind the visitor (bounce, street, sky fill, sun)
    onHold: (amount) => lighting.setHold(amount)
  });
  progress("controls");

  // --------------------------------------------------------------------------------- crisp mask (painted look)
  // the paint stage of postfx.js smooths the image into paint patches, except where text and artwork must stay sharp: project sleeves,
  // every localized canvas (signs, cards, tabs, apps, plaque, CV, contact cards, the poster atlas), the neon boards and the fascia
  // meshes flagged `userData.noInk` (the characters: they draw their own outline) are left out of the ink lines and the
  // smoothing (markNoInk). Characters that load later (the street walkers) are picked up by a slow re-scan during the first minute.
  const crispMaps = new Set(ctx.localized.map((l) => l.texture));
  const CRISP_NAMES = new Set(["sleeveFace", "sleeveBack", "sleeveInner", "poster", "x_sign", "signUnlit", "neon"]);   // (+ the neon lettering: no hand wobble)
  // cel look: the dynamic props lose most of their PBR realism (clearcoat glints, strong environment reflections); vinyl, glass
  // and lenses keep a hint of it. Character materials (noInk) belong to the characters pipeline and are left alone.
  const KEEP_GLOSS = /vinyl|glass|lens|disc|neon/i;
  const celMaterial = (m) => {
    if (!m || m.userData.celDone || m.userData.baked || !m.isMeshStandardMaterial) return;
    m.userData.celDone = true;
    if (KEEP_GLOSS.test(m.name || "")) return;
    if (m.clearcoat) m.clearcoat *= .2;
    m.envMapIntensity = (m.envMapIntensity ?? 1) * .45;
    if (m.roughness < .55) m.roughness = .55 + (m.roughness * .3);
  };
  const markInkMasks = () => {
    scene.traverse((o) => {
      if (!o.isMesh) return;
      let ink = true;
      for (let q = o; q; q = q.parent) if (q.userData?.noInk) { ink = false; break; }
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m) continue;
        if (!ink) { if (quality.paint) markNoInk(m); continue; }
        celMaterial(m);
        if (quality.paint && (CRISP_NAMES.has(m.name) || (m.map && (crispMaps.has(m.map) || m.map.userData?.crisp)))) markCrisp(m);
      }
    });
  };
  markInkMasks();
  let inkScanAt = 1.5;

  // --------------------------------------------------------------------------------- draw budget + shadow cadence
  const budget = applyDetailBudget(scene, quality);
  // Shadow maps are updated by hand, once per Nth frame (quality.shadowEvery): with autoUpdate on, three.js re-renders every shadow map on EVERY
  // renderer.render() call, and the composer calls it more than once per frame (the main pass, and the GTAO normal pre-pass on the high tier), so the sun
  // and the spot shadow were drawn twice per frame. The sun, the room and the dapple canopy are slow, so every 2nd (high, medium) or 3rd (low) frame is plenty.
  let shadowFrame = 0;
  const applyShadowCadence = () => { renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true; };
  applyShadowCadence();

  // --------------------------------------------------------------------------------- compile
  scene.traverse((o) => { if (o.isMesh && o.material && !o.userData.pick) o.frustumCulled = o.frustumCulled; });
  // (without KHR_parallel_shader_compile, compileAsync is the same blocking compile plus a console warning: compile() directly)
  const parallelCompile = !!renderer.getContext().getExtension("KHR_parallel_shader_compile");
  // without parallel compilation, the up-front compile of EVERY program blocked the load for seconds on a slow device (most of
  // them for the inside of the shop): the first frame compiles what the street view shows, the rest is compiled in pieces while the intro
  // is on screen (introJobs: compileRest) and is ready before the doors open. ?capture=1 keeps the full compile.
  if (parallelCompile) { try { await renderer.compileAsync(scene, camera); } catch { renderer.compile(scene, camera); } }
  else if (captureMode) renderer.compile(scene, camera);
  progress("shaders");

  // --------------------------------------------------------------------------------- state machine: intro / open
  const state = {
    open: false, transition: null, active: false, musicPlaying: false, greeting: false, talking: false, hidden: false,
    elapsed: 0, fade: 1
  };
  // the intro shot: from across the pavement, the whole shopfront with its fascia (baked shop), else the closer procedural framing
  const exteriorPose = baked
    ? { position: new THREE.Vector3(1.0, 1.58, 11.2), target: new THREE.Vector3(.6, 1.95, 5.2), fov: 46 }
    : { position: new THREE.Vector3(.55, 1.62, 9.4), target: new THREE.Vector3(.35, 1.42, 4.9), fov: 44 };
  const tmpLook = new THREE.Matrix4();
  const homeQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(look.getHome().pitch, 0, 0, "YXZ"));
  const exteriorQuat = new THREE.Quaternion();
  tmpLook.lookAt(exteriorPose.position, exteriorPose.target, new THREE.Vector3(0, 1, 0));
  exteriorQuat.setFromRotationMatrix(tmpLook);

  function placeCameraExterior(time) {
    const drift = reducedMotion ? 0 : 1;
    camera.position.copy(exteriorPose.position);
    camera.position.x += Math.sin(time * .17) * .12 * drift;
    camera.position.y += Math.sin(time * .23) * .015 * drift;
    camera.quaternion.copy(exteriorQuat);
    if (Math.abs(camera.fov - exteriorPose.fov) > .01) { camera.fov = exteriorPose.fov; camera.updateProjectionMatrix(); }
  }

  // closed state at start
  room.snapDoors(false);
  lighting.setShopLights(false, true);
  lighting.setNeon(false, true);
  placeCameraExterior(0);
  postfx.setFade(1);

  // Eye adaptation: the street is in full sun and the shop interior is lit for a bright, airy read, so one fixed exposure cannot serve both (the facade,
  // awnings and pavement clip to pastel at the interior exposure). The grade exposure follows how far the visitor is inside: low on the pavement,
  // rising through the doors during the intro dolly (and falling again when the shop closes).
  const EXPOSURE_IN = postfx.grade.uniforms.uExposure.value, EXPOSURE_OUT = EXPOSURE_IN * .8;
  const inside = () => {
    const tr = state.transition;
    if (!tr) return state.open ? 1 : 0;
    const u = tr.t < 0 ? 0 : Math.min(1, tr.t / tr.duration);
    const smooth = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
    return tr.kind === "open" ? smooth((u - .3) / .5) : 1 - smooth(u / .6);
  };
  let insideNow = 0;
  // baked shop: what is only visible through the storefront (see the render loop)
  const STOREFRONT_BOX = new THREE.Box3(new THREE.Vector3(ROOM.x0 - .3, 0, ROOM.zFront - .05), new THREE.Vector3(ROOM.x1 + .3, 3.1, ROOM.zFront + .35));
  const outsideFrustum = new THREE.Frustum(), outsideMat = new THREE.Matrix4();
  const outsideObjects = baked ? [...baked.exteriorMeshes.filter((o) => !treeLeaves.includes(o)), room.exterior, room.sky].filter(Boolean) : [];
  let outsideShown = true;

  // Paper-cutout greenery: its atlas is requested after the cast (greeneryReady above) and the cards join the scene once the shop
  // has drawn its first frame, so it never delays first paint. The street layer joins the meshes skipped when the storefront is out of
  // view; the street's only with the baked exterior.
  let greeneryRequested = false;
  function loadGreenery() {
    greeneryRequested = true;
    greeneryReady.then((g) => {
      if (disposed) { g.dispose(); return; }
      greenery = g;
      scene.add(g.inside.group);
      if (g.outside) {
        scene.add(g.outside.group);
        g.outside.group.visible = outsideShown;
        outsideObjects.push(g.outside.group);
      }
      // the cutouts inside follow the shop lights like the lightmap (shop.js: .26 + .74 x level); the street ones keep the daylight
      // (still under reduced motion: no sway, no breeze, no wing beats)
      ctx.updaters.push((dt, t) => { g.update(reducedMotion ? 0 : t); g.inside.setLevel(.3 + .7 * (lighting.getLevel?.() ?? 1)); });
    }).catch((error) => {
      // no cutouts: the plane tree gets its 3D crown back
      console.warn("Paper decor unavailable.", error);
      for (const o of treeLeaves) { o.visible = outsideShown; outsideObjects.push(o); }
      const leafMat = treeLeaves[0]?.material;            // (their texture is not part of the first load: shop.js DEFERRED_TEXTURES)
      if (leafMat && !leafMat.map) {
        leafMat.color.setRGB(.2, .36, .16);
        loadShopTexture("x-leaves").then((t) => { if (disposed) return t.dispose(); leafMat.map = t; leafMat.color.setRGB(1, 1, 1); leafMat.needsUpdate = true; }, () => {});
      }
      if (baked && !disposed) build3DPlants();          // and the shop its 3D potted plants
    });
  }

  const cues = [];
  function schedule(delay, name) { cues.push({ at: state.elapsed + delay, name }); }
  function runCues() {
    for (let i = cues.length - 1; i >= 0; i--) {
      if (state.elapsed >= cues[i].at) { const cue = cues.splice(i, 1)[0]; handleCue(cue.name); }
    }
  }
  function handleCue(name) {
    emit("cue", name);
    if (name === "lights-on") lighting.setShopLights(true);
    if (name === "neon-on") lighting.setNeon(true);
    if (name === "doors-open") room.openDoors();
    if (name === "doors-close") room.closeDoors();
    if (name === "lights-off") { lighting.setShopLights(false); lighting.setNeon(false); }
    if (name === "greet") state.greeting = true;
    if (name === "greet-end") state.greeting = false;
  }

  // instant: reduced motion and "go straight to the projects" (a 0.9 s settle). brisk (phase 19, a returning visitor, brief §5.3): the
  // same opening, shortened (the lights, neon and doors in 0.4 s, a 2.4 s dolly: 2.8 s in all instead of 5.3), the greeting kept.
  function openStore({ instant = false, brisk = false } = {}) {
    if (state.open || state.transition) return;
    finishShopProbe();   // (normally done during the intro already)
    state.open = true;
    interaction.setActive(false);
    cues.length = 0;
    if (instant) {
      lighting.setShopLights(true); lighting.setNeon(true); room.openDoors();
      state.transition = { kind: "open", t: 0, duration: .9, from: camera.position.clone(), fromQuat: camera.quaternion.clone(), fromFov: camera.fov };
      emit("cue", "lights-on"); emit("cue", "neon-on");
      schedule(.1, "doors-open");
    } else if (brisk) {
      schedule(0, "lights-on");
      schedule(.15, "neon-on");
      schedule(.35, "doors-open");
      schedule(1.4, "greet"); schedule(3.2, "greet-end");
      state.transition = { kind: "open", t: -.4, duration: 2.4, from: camera.position.clone(), fromQuat: camera.quaternion.clone(), fromFov: camera.fov };
    } else {
      schedule(0, "lights-on");
      schedule(.5, "neon-on");
      schedule(1.5, "doors-open");
      schedule(2.4, "greet"); schedule(4.4, "greet-end");
      state.transition = { kind: "open", t: -1.9, duration: 3.4, from: camera.position.clone(), fromQuat: camera.quaternion.clone(), fromFov: camera.fov };
    }
  }

  // "Passer l'intro" (brief §5.4): the lights, neon and doors switch on at once and the dolly cuts to its last stretch (~0.7 s to settle)
  function skipIntro() {
    const tr = state.transition;
    if (!tr || tr.kind !== "open") return false;
    for (let i = cues.length - 1; i >= 0; i--) {
      if (cues[i].name === "greet") cues.splice(i, 1);
      else cues[i].at = state.elapsed;
    }
    tr.t = Math.max(tr.t, tr.duration * .8);
    return true;
  }

  function closeStore() {
    if (!state.open || state.transition) return;
    interaction.release();
    interaction.setActive(false);
    look.setPointerLock(false);
    walk.setActive(false); walk.setPointerLock(false); navBlend = null;
    state.open = false;
    state.greeting = false;
    cues.length = 0;
    schedule(.1, "doors-close");
    schedule(1.8, "lights-off");
    state.transition = { kind: "close", t: 0, duration: 2.8, from: camera.position.clone(), fromQuat: camera.quaternion.clone(), fromFov: camera.fov };
  }

  const easeIO = (t) => t * t * (3 - 2 * t);
  const tmpQ = new THREE.Quaternion();
  function updateTransition(dt) {
    const tr = state.transition;
    if (!tr) return false;
    tr.t += dt;
    if (tr.t < 0) { if (tr.kind === "open") placeCameraExterior(state.elapsed); return true; }
    const u = Math.min(1, tr.t / tr.duration);
    const e = easeIO(u);
    const lookState = look.getState();
    if (tr.kind === "open") {
      // dolly from the pavement, through the open doors, to the fixed visitor position
      const toPos = CAMERA.position.clone();
      const mid = new THREE.Vector3(.6, 1.6, 6.2);
      const q1 = tr.from.clone().lerp(mid, Math.min(1, e * 1.6));
      camera.position.copy(q1).lerp(toPos, Math.max(0, (e - .35) / .65));
      const homeQ = homeQuat.clone();
      tmpQ.slerpQuaternions(tr.fromQuat, homeQ, easeIO(Math.min(1, e * 1.15)));
      camera.quaternion.copy(tmpQ);
      camera.fov = THREE.MathUtils.lerp(tr.fromFov, CAMERA.fov, e);
      camera.updateProjectionMatrix();
      void lookState;
      if (u >= 1) {
        state.transition = null;
        camera.position.copy(CAMERA.position);
        look.recenter();
        if (nav === "walk") { walk.place(CAMERA.position.x, CAMERA.position.z, 0, look.getHome().pitch); walk.setActive(true); }
        interaction.setActive(true);
        state.active = true;
        probeAt = state.elapsed + .8;   // capture the lit shop for the floor's box-projected reflections, once the lights have settled
        emit("arrived", {});
      }
    } else {
      camera.position.copy(tr.from).lerp(exteriorPose.position, e);
      tmpQ.slerpQuaternions(tr.fromQuat, exteriorQuat, e);
      camera.quaternion.copy(tmpQ);
      camera.fov = THREE.MathUtils.lerp(tr.fromFov, exteriorPose.fov, e);
      camera.updateProjectionMatrix();
      if (u >= 1) { state.transition = null; state.active = false; emit("closed", {}); }
    }
    return true;
  }

  // --------------------------------------------------------------------------------- language
  function drawLocalized(lang) {
    for (const item of ctx.localized) {
      const canvasEl = item.draw(lang);
      const texture = item.texture;
      texture.image = canvasEl;
      texture.needsUpdate = true;
    }
  }
  function setLanguage(lang) {
    if (lang === ctx.lang) return;
    ctx.lang = lang;
    drawLocalized(lang);
    for (const rec of records) rec.detailLang = null;
    interaction.refreshLanguage();
    queueDetails();
  }
  let detailQueue = [];
  function queueDetails() {
    detailQueue = records.slice();
    const step = () => {
      const rec = detailQueue.shift();
      if (!rec || disposed) return;
      try { ensureRecordDetail(rec, ctx.lang, quality); } catch (error) { console.warn("detail texture", error); }
      idle(step);
    };
    idle(step);
  }
  let disposed = false;
  queueDetails();

  // --------------------------------------------------------------------------------- loop + governor
  const clock = { last: performance.now(), getDelta() { const now = performance.now(); const d = (now - this.last) / 1000; this.last = now; this.lastDt = d; return d; }, start() { this.last = performance.now(); } };
  let governor = null;   // created below, once setQuality / applySize exist (see governor.js)
  let paintOffByGovernor = false;   // the painting filter was turned off by the governor (it may bring it back)
  // Room probe (tiers with quality.probe): ONE cube capture of the lit shop from the middle of the island, prefiltered like the daylight
  // environment (same size, so it shares its shader constants), then sampled by the floor along box-projected reflection rays.
  // About seven renders once, after arrival; nothing per frame.
  let probeAt = Infinity, probeTexture = shopProbe;   // (baked shop: the shop probe serves the floor too: applyShopProbe)
  const PROBE_POS = PROBE_AT;
  function captureRoomProbe() {
    probeAt = Infinity;
    if (!quality.probe || quality.reflections) { reflection.setProbe(null); return; }
    if (!probeTexture) {
      const size = quality.envSize || 128;
      const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
      const cubeCamera = new THREE.CubeCamera(.05, 40, cube);
      cubeCamera.position.copy(PROBE_POS);
      const veils = [lighting.shafts, lighting.dust].filter(Boolean);
      const was = veils.map((o) => o.visible);
      veils.forEach((o) => { o.visible = false; });
      try {
        cubeCamera.update(renderer, scene);
        const pmrem = new THREE.PMREMGenerator(renderer);
        probeTexture = pmrem.fromCubemap(cube.texture).texture;
        pmrem.dispose();
      } catch (error) { console.warn("Room probe unavailable.", error); }
      finally { veils.forEach((o, i) => { o.visible = was[i]; }); cube.dispose(); }
    }
    if (probeTexture) reflection.setProbe(probeTexture, { min: new THREE.Vector3(ROOM.x0, 0, ROOM.zBack), max: new THREE.Vector3(ROOM.x1, ROOM.height, ROOM.zFront), position: PROBE_POS, strength: baked ? .2 : 2.2 });   // (the baked floor already carries its light: only a hint of sheen on the painted tiles)
  }
  let raf = 0;
  let paused = false;
  const camPos = new THREE.Vector3();

  // ---- navigation mode (see `controls` above)
  const navQuat = new THREE.Quaternion();
  function updateControls(dt) {
    if (nav === "walk") walk.update(dt); else look.update(dt);
    if (navBlend) {
      navBlend.t = Math.min(1, navBlend.t + dt / (reducedMotion ? .3 : .9));
      const e = easeIO(navBlend.t);
      navQuat.copy(camera.quaternion);
      camera.position.lerpVectors(navBlend.from, camera.position, e);
      camera.quaternion.slerpQuaternions(navBlend.fromQuat, navQuat, e);
      if (navBlend.t >= 1) navBlend = null;
    }
  }
  function setNavigation(mode) {
    const next = mode === "walk" ? "walk" : "fixed";
    if (next === nav) return nav;
    const inside = state.open && !state.transition;
    const from = camera.position.clone(), fromQuat = camera.quaternion.clone();
    if (next === "walk") {
      // start walking from the fixed spot, looking where the fixed view looked
      const s = look.getState();
      walk.place(CAMERA.position.x, CAMERA.position.z, s.yaw, s.pitch);
      walk.setZoom(look.getTargetFov());
    } else {
      const s = walk.getState();
      walk.releaseLock();
      look.setPose(s.yaw, s.pitch);
    }
    nav = next;
    look.setEnabled(nav === "fixed");
    walk.setEnabled(nav === "walk");
    walk.setActive(nav === "walk" && inside);
    const holding = interaction.isHeld();     // a record in hand freezes whichever controls are active
    look.setPointerLock(nav === "fixed" && holding);
    walk.setPointerLock(nav === "walk" && holding);
    interaction.setAim(nav === "walk" ? walk.getAim() : "pointer");
    if (inside) navBlend = { from, fromQuat, t: 0 };
    emit("walk", { enabled: nav === "walk", active: nav === "walk" && inside, locked: walk.isLocked(), aim: walk.getAim(), blocked: walk.isBlocked(), mode: nav });
    return nav;
  }

  let profiling = false, cpuMs = null;   // the stats overlay (?stats=1, src/ui/stats.js) turns the CPU timing of the frame on
  // Phones, battery and heat: on the low tier, a view at rest (the camera still for 1.5 s, or the closed shop's slow drift) is
  // drawn on every other display frame (30 fps on a 60 Hz screen); any movement, a transition or a tier change restores the full rate on
  // the next frame. The governor ignores the capped frames (adapt). A hidden tab draws nothing at all (as before).
  const capPose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  let capped = false, capSkip = false, capStill = 0, capLast = 0;
  function frame(now = performance.now()) {
    raf = requestAnimationFrame(frame);
    if (document.hidden || disposed || paused) { capped = false; return; }
    if (capped && (capSkip = !capSkip)) return;
    tick();
    const moved = camera.position.distanceToSquared(capPose.p) > 1e-8 || 1 - Math.abs(camera.quaternion.dot(capPose.q)) > 1e-9;
    capPose.p.copy(camera.position); capPose.q.copy(camera.quaternion);
    const dtCap = capLast ? Math.min(.1, (now - capLast) / 1000) : 0;
    capLast = now;
    capStill = moved ? 0 : capStill + dtCap;
    capped = quality.id === "low" && !captureMode && !state.transition && (capStill > 1.5 || !state.open);
  }
  function tick() {
    const t0 = profiling ? performance.now() : 0;
    const dt = Math.min(clock.getDelta(), .1);
    state.elapsed += dt;
    const elapsed = state.elapsed;
    runCues();
    const transitioning = updateTransition(dt);
    if (!transitioning) {
      if (state.open) updateControls(dt);
      else placeCameraExterior(elapsed);
    }
    for (const fn of room.updaters) fn(dt, elapsed);
    for (const fn of ctx.updaters) fn(dt, elapsed);
    lighting.update(dt, elapsed);
    interaction.update(dt, elapsed);
    camera.getWorldPosition(camPos);
    // animated props
    const propState = { playing: state.musicPlaying };
    ctx.pickRoots.forEach((root) => root.userData.update?.(dt, elapsed, propState));
    if (peopleModule) {
      peopleModule.updateShopkeeper(shopkeeper, dt, elapsed, { cameraPosition: camPos, greeting: state.greeting, talking: state.talking, beat: state.musicPlaying ? 1 : 0 });
      peopleModule.updateCustomers(customers, dt, elapsed);
    }
    // (no extra ramp in ?capture=1 frames, so a screenshot taken right after the open is never under-exposed, nor with reduced motion: inside() is already smooth)
    insideNow = captureMode || reducedMotion ? inside() : insideNow + (inside() - insideNow) * (1 - Math.exp(-6 * dt));
    lighting.setInside?.(insideNow);   // baked shop: the sun lights the street, not the room (the lightmap has the daylight inside)
    if (baked) {
      baked.setInside(insideNow); room.sky?.material.color.setScalar(baked.exteriorBoost());   // the street reads brighter from inside
      // the outside is only seen through the storefront: inside the shop, with the storefront out of the frustum, its meshes (whose bounding
      // spheres hold the whole street, the camera included) are skipped instead of drawn behind the visitor
      camera.updateMatrixWorld();
      outsideFrustum.setFromProjectionMatrix(outsideMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const show = camera.position.z > ROOM.zFront - .02 || outsideFrustum.intersectsBox(STOREFRONT_BOX);
      if (show !== outsideShown) { outsideShown = show; for (const o of outsideObjects) o.visible = show; }
    }
    postfx.setStrength({ exposure: EXPOSURE_OUT + (EXPOSURE_IN - EXPOSURE_OUT) * insideNow });
    if (state.elapsed >= probeAt) captureRoomProbe();
    if (state.elapsed >= inkScanAt && inkScanAt < 60) { inkScanAt += 1.5; markInkMasks(); }
    reflection.update();
    renderer.shadowMap.needsUpdate = (shadowFrame++ % (quality.shadowEvery || 1)) === 0;
    renderer.info.reset();
    // the governor and the auto-upgrade decide BEFORE the frame is drawn: a new resolution or tier resizes (clears) the canvas,
    // and drawing right after it in the same task means the cleared buffer is never presented (it used to show for a frame, and for the
    // whole shader compile of a tier step: a blank cream screen on a slow device)
    adapt(dt);
    autoUpgrade(dt);
    postfx.render(dt, elapsed);
    if (!greeneryRequested) loadGreenery();
    if (profiling) { const d = performance.now() - t0; cpuMs = cpuMs === null ? d : cpuMs + (d - cpuMs) * .1; }
  }

  // Adaptive quality, aiming at 60 fps: dynamic resolution first, then the tier (logic and thresholds in governor.js).
  const ratioCap = () => Math.min(deviceRatio, quality.dprCap);
  governor = createGovernor({
    getRatio: () => ratio,
    getCap: ratioCap,
    setRatio: (next) => { ratio = next; applySize(); emit("quality", { reason: "dpr", ratio, tier: quality.id }); },
    canStepDown: () => !!stepDown(quality),
    stepDown: () => {
      // a high tier chosen by the auto-upgrade that cannot hold any more: remembered, so the next visit starts on medium
      if (quality.id === "high" && autoHigh) { autoHigh = false; writeRecord({ fail: Date.now() }); }
      setQuality(stepDown(quality), true);
    },
    onFloor: ({ ratio: r, frameMs }) => emit("perf-floor", { tier: quality.id, ratio: r, frameMs }),
    // the painting filter (postfx.js createPaintPass) is the governor's FIRST lever: off before the resolution or the tier
    // drops, back (as a probe) only once the resolution is at its cap again
    effectOn: () => !!postfx.state.paintPass?.enabled,
    canDisableEffect: () => !!postfx.state.paintPass?.enabled,
    disableEffect: () => { postfx.state.paintPass.enabled = false; paintOffByGovernor = true; emit("quality", { reason: "effect", tier: quality.id, ratio, paint: false }); },
    canEnableEffect: () => paintOffByGovernor && !!postfx.state.paintPass && !postfx.state.paintPass.enabled,
    enableEffect: () => { postfx.state.paintPass.enabled = true; paintOffByGovernor = false; emit("quality", { reason: "effect", tier: quality.id, ratio, paint: true }); }
  });
  let lastDecision = null, skipSample = 0;
  function adapt(dt) {
    lastDecision = null;
    if (captureMode) return;
    if (skipSample > 0) { skipSample--; return; }              // a frame after a probe render (startShopProbe): not a sign of a slow device
    if (state.transition && state.transition.t < 0) return;   // waiting on the doors: nothing is being rendered at full cost yet
    if (capped) return;                                       // a 30 fps frame of a view at rest (frame): not a sign of a slow device
    lastDecision = governor.sample(dt);
  }

  // ---- auto-upgrade (upgrade.js): a medium device with headroom tries high, keeps it if it holds, else goes back for good
  let autoHigh = quality.id === "high" && !manualQuality && readRecord()?.tier === "high";   // started on high thanks to an earlier verdict
  let switching = false, stillFor = 0;
  const lastCam = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  const reducedData = !!window.matchMedia?.("(prefers-reduced-data: reduce)").matches;
  const saveData = !!navigator.connection?.saveData;
  let upgrader = !captureMode && upgradeAllowed({ tier: quality.id, manual: manualQuality, record: readRecord(), saveData, reducedData }) ? createUpgrader() : null;
  navigator.getBattery?.().then((b) => { if (!b.charging && b.level < .3) upgrader?.stop("battery low"); }).catch(() => {});
  function autoUpgrade(dt) {
    // the camera at rest (the switch happens then: nothing on screen moves much while the new tier compiles)
    camera.updateMatrixWorld();
    const moved = lastCam.p.distanceToSquared(camera.position) > 1e-8 || Math.abs(lastCam.q.dot(camera.quaternion)) < .9999999;
    lastCam.p.copy(camera.position); lastCam.q.copy(camera.quaternion);
    stillFor = moved ? 0 : stillFor + dt;
    if (!upgrader) return;
    const quiet = lastDecision === null || lastDecision === "ok";
    const phase = upgrader.status().phase;
    if ((phase === "warmup" || phase === "trial") && !quiet && lastDecision !== "warmup") { applyVerdict(upgrader.abort("governor")); return; }
    const stable = quiet && ratio >= ratioCap() - .01 && !!postfx.state.paintPass?.enabled && !state.transition;
    applyVerdict(upgrader.sample(clock.lastDt ?? dt, { stable }));
  }
  function autoStatus() {
    if (manualQuality) return "manual tier";
    if (upgrader) return upgrader.status().note;
    if (autoHigh) return "high (kept on an earlier visit)";
    const r = readRecord();
    return r?.fail ? `medium (high did not hold, ${new Date(r.fail).toLocaleDateString()})` : "off";
  }
  function applyVerdict(d) {
    if (!d) return;
    if (d.action === "try") {
      switchTier(TIERS.high, "upgrade").then((ok) => { if (ok) upgrader?.trialStarted(); else upgrader?.stop("high unavailable"); });
    } else if (d.action === "keep") {
      autoHigh = true; writeRecord({ tier: "high", at: Date.now(), hz: Math.round(d.hz) });
      emit("quality", { reason: "upgrade-kept", tier: quality.id, ratio });
    } else if (d.action === "revert") {
      writeRecord({ fail: Date.now(), reason: d.reason });
      if (quality.id === "high") switchTier(TIERS.medium, "upgrade-revert");
      emit("quality", { reason: "upgrade-reverted", tier: "medium", ratio, why: d.reason });
    }
  }
  // An invisible tier switch: the extra passes are fetched first (no frame waits on the network), the switch waits for the camera to rest
  // (up to 30 s), then the new tier's chain is built and its first frame rendered in the same task, so the canvas never shows a cleared
  // buffer and the one longer frame (the new passes' shaders compile) is a still image. A medium <-> high switch keeps the scene's lights
  // (lighting.setQuality never adds lights back), so the scene's own shaders are already compiled.
  // the next tier's chain, built and its programs compiled in the background while the current one keeps rendering (needs
  // KHR_parallel_shader_compile: without it the compile would block the main thread anyway, so the switch frame keeps it, as before)
  let prebuilt = null;
  async function prebuildChain(next) {
    if (!parallelCompile || prebuilt?.quality === next) return;
    const pf = makePostFX(next, Math.min(deviceRatio, next.dprCap));
    prebuilt = { quality: next, postfx: pf };
    try { await precompilePostFX(renderer, scene, camera, pf); } catch { /* compiled on its first frame */ }
  }
  async function switchTier(next, reason) {
    if (switching || disposed) return false;
    switching = true;
    try {
      if (!(await loadExtraPasses(next))) return false;
      await prebuildChain(next);
      const t0 = performance.now();
      while (!disposed && (stillFor < 1 || state.transition || document.hidden) && performance.now() - t0 < 30000) await nextFrame();
      if (disposed || manualQuality || quality.id === next.id) return false;
      setQuality(next, true, reason);
      clock.getDelta();
      tick();
      clock.getDelta();                  // the compile frame is not a frame the governor or the trial should judge
      return true;
    } finally { switching = false; }
  }

  function applySize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    postfx.resize(w, h, ratio);
  }

  function setQuality(next, auto = false, reason = null) {
    if (!next || next.id === quality.id) return;
    quality = next;
    ctx.quality = next;
    reflection.setEnabled(!!next.reflections);
    if (state.active) captureRoomProbe(); else reflection.setProbe(null);
    lighting.setQuality?.(next);
    room.setSkyQuality?.(next);
    ratio = Math.min(deviceRatio, quality.dprCap);
    postfx.dispose();
    postfx = prebuilt?.quality === next ? prebuilt.postfx : makePostFX();
    if (prebuilt && prebuilt.postfx !== postfx) prebuilt.postfx.dispose();
    prebuilt = null;
    paintOffByGovernor = false;      // a fresh chain starts with its tier's painting filter on (the governor may turn it off again)
    // a manual step up to high: its extra passes arrive a moment later, then the chain is rebuilt with them
    if (postfx.missingExtras) loadExtraPasses(next).then((ok) => { if (ok && !disposed && quality === next && postfx.missingExtras) { postfx.dispose(); postfx = makePostFX(); applySize(); } });
    lighting.sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
    lighting.sun.shadow.map?.dispose(); lighting.sun.shadow.map = null;
    applyDetailBudget(scene, quality);
    applyShadowCadence();
    governor?.reset();
    applySize();
    if (!auto) { try { localStorage.setItem("store.quality", next.id); } catch { /* ignore */ } }
    emit("quality", { reason: reason || (auto ? "auto" : "manual"), tier: next.id, ratio });
  }

  function onResize() { applySize(); }
  window.addEventListener("resize", onResize);
  const onContextLost = (event) => { event.preventDefault(); emit("context-lost", {}); };
  canvas.addEventListener("webglcontextlost", onContextLost);
  const onVisibility = () => { if (!document.hidden) clock.getDelta(); };
  document.addEventListener("visibilitychange", onVisibility);

  performance.mark?.("world:built");
  // ---- the first frame's warm-up (phase 23), while the last files arrive. Without KHR_parallel_shader_compile (software GL, some
  // phones) the first frame waited for ~40 shader links in a row and uploaded every painted canvas: the programs of what the intro
  // shot draws (inside the camera's frustum) are requested now (compile() only queues them: the GPU process links them while this thread
  // goes on), then the textures go up, one per task.
  let warmTarget = null;
  const frustumCompile = (root) => {
    if (parallelCompile || captureMode) return;
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const done = new Set();
    // (the scene is drawn into the post chain's linear HDR target: compiled with no target bound, the programs would be the
    // sRGB-output variants, and the first frame would compile its own)
    const prevTarget = renderer.getRenderTarget();
    warmTarget ||= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    renderer.setRenderTarget(warmTarget);
    root.traverseVisible((o) => {
      if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material || o.children.length) return;
      if (o.frustumCulled && !(o.isSprite ? frustum.intersectsSprite(o) : frustum.intersectsObject(o))) return;
      const g = o.geometry, mats = Array.isArray(o.material) ? o.material : [o.material];
      const key = mats.map((m) => m.uuid).join(",") + [o.isInstancedMesh, o.isSkinnedMesh, o.isPoints, o.isLine, o.receiveShadow, !!g?.attributes?.color, !!g?.morphAttributes?.position, !!g?.attributes?.uv1, !!g?.attributes?.tangent].join("");
      if (done.has(key)) return;
      done.add(key);
      try { renderer.compile(o, camera, scene); } catch { /* compiled on first use */ }
    });
    renderer.setRenderTarget(prevTarget);
  };
  const uploadPending = async () => {
    // (what can be drawn: hidden meshes, e.g. the other tiers' or the night's, keep theirs off the GPU until they are shown)
    const mats = new Set();
    scene.traverseVisible((o) => { for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) mats.add(m); });
    // (in slices of ~150 ms: one task per texture spent more time between the tasks than in them on a throttled phone)
    let slice = performance.now();
    for (const t of texturesIn([...mats])) {
      if (t.version === 0 || renderer.properties.get(t).__version === t.version) continue;
      try { renderer.initTexture(t); } catch { /* uploaded at first use */ }
      if (performance.now() - slice > 150) { await new Promise((resolve) => setTimeout(resolve, 0)); slice = performance.now(); }
    }
  };
  frustumCompile(scene);
  performance.mark?.("world:warm-compiled");
  const uploaded = uploadPending().then(() => performance.mark?.("world:warm-uploaded"));
  // the first frame needs the second wave (an image that never comes, with no progress on the link for STALL_S seconds, is drawn later)
  if (baked) {
    await stallGuard(baked.texturesReady, () => lastNet).catch(() => {});
    performance.mark?.("world:textures-in");
    while (uploads.length) { uploadNext(); await new Promise((resolve) => setTimeout(resolve, 0)); }
  }
  await uploaded;
  // the paper decor is part of the intro shot (ivy, window boxes, flower clumps, the street trees): its atlas was requested with the
  // second wave, so it is normally here by now; wait for it a little (6 s at most) and add it before the first frame, its shaders compiled with
  // the rest, instead of letting it pop in over the closed shopfront. Later than that, it joins when it arrives.
  const greeneryOnTime = await Promise.race([greeneryReady.then(() => true, () => false), new Promise((resolve) => setTimeout(() => resolve(false), 6000))]);
  if (greeneryOnTime) {
    loadGreenery();
    await greeneryReady.catch(() => null);
    if (greenery) { try { if (parallelCompile) await renderer.compileAsync(scene, camera); else if (captureMode) renderer.compile(scene, camera); else { frustumCompile(greenery.inside.group); if (greenery.outside) frustumCompile(greenery.outside.group); } } catch { /* compiled on first use (the first frame, without parallel compilation) */ } }
    await uploadPending();
  }
  progress("ready");
  onProgress(1, "ready");
  clock.start();
  frame();
  warmTarget?.dispose(); warmTarget = null;
  performance.mark?.("world:first-frame");
  // what the closed shopfront does not need runs while the intro is on screen, one piece per idle task: the full-size procedural
  // textures (createMaterials quick), then the shop probe (one cube face per task). The governor skips the frames right after each piece
  // (a long task is not a slow device). Entering finishes the probe at once (openStore); the textures go on in the background.
  const introJobs = [...materials.upgradeTextures()];
  if (!parallelCompile && !captureMode) {
    // compileRest: the scene's programs, a few top-level objects per task (compile(object, camera, scene) takes the lights from the scene;
    // an object holding lights is left to its first frame: three would count its lights twice and compile the wrong variants)
    const holdsLight = (o) => { let found = false; o.traverse((c) => { if (c.isLight) found = true; }); return found; };
    const parts = scene.children.filter((o) => !o.isLight && !holdsLight(o));
    for (let i = 0; i < parts.length; i += 6) {
      const chunk = parts.slice(i, i + 6);
      introJobs.push(() => { for (const o of chunk) if (o.parent === scene) { try { renderer.compile(o, camera, scene); } catch { /* compiled on first use */ } } });
    }
  }
  if (shopProbeJob) for (let i = 0; i < 7; i++) introJobs.push(() => { if (!shopProbeJob) return; const t = shopProbeJob.step(); if (shopProbeJob.done) { shopProbeJob = null; applyShopProbe(t); } });
  let introJobsRunning = false;
  const runIntroJobs = () => {
    if (disposed || !introJobs.length) { introJobsRunning = false; return; }
    introJobsRunning = true;
    if (paused || document.hidden) { setTimeout(runIntroJobs, 500); return; }
    try { introJobs.shift()(); } catch (error) { console.warn("Deferred build step failed.", error); }
    skipSample = 2;
    idle(runIntroJobs);
  };
  if (captureMode) while (introJobs.length) introJobs.shift()();   // (?capture=1: screenshots are taken from a finished shop)
  // the interior's full maps replace their placeholders as they come in, one per idle task with its upload (shop.js deferredSwaps)
  if (baked) {
    if (captureMode) for (const swap of await baked.deferredSwaps) swap();
    else baked.deferredSwaps.then((swaps) => {
      if (disposed || !swaps.length) return;
      for (const swap of swaps) introJobs.push(() => { const t = swap(); if (t) renderer.initTexture(t); });
      if (!introJobsRunning) { introJobsRunning = true; idle(runIntroJobs); }
    }, () => {});
  }
  // the cast (see "people" above): built on a staging list of pick roots, then bound the way createInteraction binds those it starts with
  // (rest pose for the hover, the speech bubbles' paper sound), so nothing half-built is ever raycast or updated
  const loadPeople = async () => {
    if (captureShots || disposed) return;
    const stage = { ...ctx, pickRoots: [] };
    let keeper = null, list = null;
    try { const P = await importPeople(); keeper = await P.buildShopkeeper(stage); list = await P.buildCustomers(stage); } catch (error) { console.warn("Characters unavailable.", error); }
    if (disposed) return;
    for (const root of stage.pickRoots) {
      if (!root.userData.home) root.userData.home = { position: root.position.clone(), quaternion: root.quaternion.clone(), scale: root.scale.clone() };
      root.userData.hover = 0;
      root.userData.talk?.bind?.({ sound: (name) => emit("sound", name) });
      ctx.pickRoots.push(root);
    }
    reflectionHide.push(...characterRootsOf(keeper, list));
    walkBlockers.push(...blockersOf(list));
    applyDetailBudget(scene, quality);
    markInkMasks();
    shopkeeper = keeper; customers = list;
  };
  setTimeout(() => { loadPeople(); }, 200);

  introJobsRunning = true;
  setTimeout(() => idle(runIntroJobs), 400);

  // --------------------------------------------------------------------------------- public API
  const api = {
    on, getTier: () => quality.id, getTiers: () => Object.keys(TIERS),
    setQuality: (id) => {
      if (!TIERS[id]) return;
      manualQuality = true; upgrader?.stop("manual tier"); autoHigh = false;
      const before = quality;
      setQuality(TIERS[id]);
      // the menu's choice: draw the new tier's first frame now (same task as the resize), so the canvas never shows a cleared buffer
      if (quality !== before && !disposed && !paused && !document.hidden) { clock.getDelta(); tick(); clock.getDelta(); }
    },
    setLanguage, openStore, closeStore, skipIntro,
    // the soundscape's listener (audio/engine.js setListenerSource): where the eye is on the floor, its right vector, and how far inside
    // the shop it is (0 in the street at the intro .. 1 inside: the eye adaptation's own factor)
    getListener: () => { const e = camera.matrixWorld.elements; return { x: camera.position.x, z: camera.position.z, rx: e[0], rz: e[2], inside: insideNow }; },
    isOpening: () => state.transition?.kind === "open",
    isOpen: () => state.open && !state.transition,
    recenter: () => (nav === "walk" ? walk.recenter() : look.recenter()),
    setPresentShift: (v) => interaction.setScreenShift(v),
    zoomBy: (delta) => controls.setZoom(controls.getTargetFov() + delta),
    // navigation: "walk" (desktop first-person walking, walk.js) or "fixed" (look.js); the app chooses (device + stored preference)
    setNavigation, getNavigation: () => nav,
    // the UI has a panel / dialog / menu / chat open: walking pauses and the pointer lock is released (closing resumes)
    setWalkSuspended: (v) => walk.setBlocked("ui", !!v),
    requestWalkLock: () => (nav === "walk" ? walk.requestLock() : false),
    getWalkState: () => ({ mode: nav, locked: walk.isLocked(), aim: walk.getAim(), blocked: walk.isBlocked(), colliders: walk.getColliderSource(), ...walk.getState() }),
    setPaused(v) { paused = !!v; if (!paused) clock.start(); },
    setHints: (v) => interaction.setHints(v),
    enableGyro: () => look.enableGyroscope(),
    disableGyro: () => look.disableGyroscope(),
    isGyroEnabled: () => look.isGyroEnabled(),
    flipRecord: () => interaction.flip(),
    toggleSleeve: () => interaction.toggleOpen(),
    nextRecordStep: () => interaction.next(),        // Interaction.js: Enter / Space walks through the record in hand
    releaseHeld: () => interaction.release(),
    getHeld: () => interaction.getHeld(),
    presentProject: (id) => interaction.present(id),
    setActive: (v) => { const on = !!v && state.open && !state.transition; interaction.setActive(on); walk.setActive(nav === "walk" && on); },
    // point the camera at something and pulse it (used for the shopkeeper's recommendations and the chat).
    // Framing hints, all optional (the framing is safe when they are absent):
    //   root.userData.focusFov = vertical fov of the framing (default: shopkeeper 27, everything else 40),
    //   root.userData.focusY   = metres ABOVE the root's world position to aim at (default: shopkeeper 1.42, everything else .2).
    // The shopkeeper hero zoom is a tight telephoto framing of the face (set focusFov ~10, focusY = anchor-to-eye offset), so two screen-space
    // offsets keep the face clear of the chat panel: `lift` raises the subject (fraction of the viewport height, the bottom sheet on a phone)
    // and `shift` pushes it to the right (fraction of the viewport width, the left-docked panel on desktop). Both default to what the CSS
    // layout of the assistant panel needs, so callers that pass nothing still get a face that is not covered.
    focus(kind, id, { lift, shift } = {}) {
      let root = interaction.findRoot(kind === "app" ? "app" : kind, id);
      if (!root) root = interaction.findRoot(null, id);
      if (!root) return false;
      const point = root.getWorldPosition(new THREE.Vector3());
      const isKeeper = root.userData.pick.kind === "shopkeeper";
      point.y += root.userData.focusY ?? (isKeeper ? 1.42 : .2);
      const fov = root.userData.focusFov ?? (isKeeper ? 27 : 40);
      const w = window.innerWidth, h = window.innerHeight;
      // layout of the assistant panel (styles/app.css): docked on the left (max 430 px) from 861 px wide up, or min(380px, 46vw) on short landscape
      // screens; a bottom sheet (70 % of the height) at 860 px and below. Callers may pass their own shift, and a larger lift.
      const shortLandscape = h <= 520 && w > h;
      const sheet = w <= 860 && !shortLandscape;
      lift = Math.max(lift ?? 0, isKeeper && sheet ? .36 : 0);   // a caller can only raise the face further, never bury it behind the sheet
      if (shift === undefined) {
        const panel = shortLandscape ? Math.min(380, w * .46) : Math.min(430, w - 29);
        shift = isKeeper && !sheet ? (panel + 22) / (2 * w) : 0;
      }
      if (nav === "walk") {
        // walking: step up to the counter when the way is free (and come back when the chat closes), otherwise frame him from here;
        // the fixed-view fov is rescaled by distance so the framing stays the same
        const spot = isKeeper ? { x: COUNTER.x - .2, z: COUNTER.z + COUNTER.depth / 2 + .95 } : null;
        walk.focusOn(point, { fov, reference: CAMERA.position, spot, lift, shift, hold: isKeeper ? 600 : 4.5, restore: isKeeper });
      } else look.lookAtPoint(point, { fov, hold: isKeeper ? 600 : 4.5, lift, shift });
      interaction.pulse(root.userData.pick.kind, id, 5);
      return true;
    },
    lookAtRegion(name) {
      // ("gondola" = the island's head, where the category crates and the projects are: the name is the UI's contract)
      const regions = {
        about: new THREE.Vector3(ROOM.x0 + .2, 1.8, -4.3), counter: new THREE.Vector3(2.2, 1.3, -3.7), apps: new THREE.Vector3(ROOM.x1 - .2, 1.6, 1.85),
        gondola: new THREE.Vector3(ISLAND.cx, .8, (ISLAND.head[0].frontZ + ISLAND.head[1].frontZ) / 2 - .3), window: new THREE.Vector3(0, 1.8, ROOM.zFront),
        left: new THREE.Vector3(ROOM.x0, 1.6, (WALL_RUNS.left.z0 + WALL_RUNS.left.z1) / 2), back: new THREE.Vector3((BACK_WINDOW.x0 + BACK_WINDOW.x1) / 2, 1.8, ROOM.zBack)
      };
      const p = regions[name];
      if (p) (nav === "walk" ? walk : look).lookAtPoint(p, { fov: 46, hold: 6 });
    },
    setShopkeeper({ greeting, talking } = {}) { if (greeting !== undefined) state.greeting = !!greeting; if (talking !== undefined) state.talking = !!talking; },
    greetShopkeeper() { state.greeting = true; schedule(2.2, "greet-end"); },
    setMusicPlaying(v) { state.musicPlaying = !!v; },
    getRecordCount: () => records.length,
    getProjectsInStore: () => gondola.records.map((r) => r.project.id),
    // walking: 2D boxes { x0, z0, x1, z1 } in world metres (walls and furniture footprints) from the baked shop's colliders; null = use the
    // floor plan (layout.js FOOTPRINTS). Anchors: where the dynamic objects stand (name -> Vector3), see docs/ARCHITECTURE.md.
    getColliders: () => (baked ? baked.getColliders() : null),
    getAnchor: (name) => baked?.anchor(name) || null,
    isBaked: () => !!baked,
    stats() { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, ratio, tier: quality.id, shadowEvery: quality.shadowEvery, budget, cpuMs: profiling ? cpuMs : null, paint: postfx.state.paintPass ? (postfx.state.paintPass.enabled ? "on" : paintOffByGovernor ? "off (auto)" : "off") : "not on this tier", auto: autoStatus() }; },
    // the stats overlay: CPU time of the world's frame (two clock reads a frame while on) and the GPU's name (WEBGL_debug_renderer_info)
    setProfiling(v) { profiling = !!v; if (!profiling) cpuMs = null; },
    gpuInfo() {
      try {
        const gl = renderer.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info");
        return String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || "");
      } catch { return ""; }
    },
    resize: onResize,
    _debug: {
      scene, camera, renderer, look, walk, interaction, state, postfx: () => postfx, lighting, room, ctx, reflection,
      // tests: drive the auto-upgrade's verdicts without a 60 fps GPU (a software renderer never qualifies on its own)
      upgrade: { verdict: (d) => { upgrader ??= createUpgrader(); if (d.action === "try") upgrader.stop("test"); applyVerdict({ hz: 60, ...d }); }, status: autoStatus, switching: () => switching },
      frameCap: () => capped
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      interaction.destroy(); look.destroy(); walk.destroy(); postfx.dispose(); prebuilt?.postfx.dispose();
      greenery?.dispose(); shopProbeJob?.dispose();
      disposeObject(scene);
      materials.dispose();
      renderer.dispose();
    }
  };
  apiRef = api;
  return api;
}
