"""Baked light volume for the records standing in the crates (filler sleeves and project records): the sleeves are dynamic, instanced
objects, so they cannot carry lightmap texels. Instead the bake samples the shop's light on a 3D grid over the crates: the irradiance a
sleeve face would receive at each point (crate walls' shadow, depth in the crate, the track spots' pools, the room's bounce light), for a
face looking toward the entrance (+z, tilted up like the leaning sleeves) and one looking toward the back (-z).

How: one object of invisible vertical slices (one plane per grid row in z, facing +z, and the same planes facing -z), each slice a tile
of an atlas image; Cycles bakes DIFFUSE irradiance on them with every other object of the scene in place (the slices are invisible to
rays, the bake-only record-stack stand-ins are hidden so the volume shows the crate itself, not a solid block). Texels that fell inside
geometry (black) are filled from their neighbours. Written as `light-volume.webp` (tiles: z slices, front set on top, back set below),
encoded like the lightmap (srgb(irradiance / lightmap scale)); `shop.json -> volume` has the grid. src/scene/shop.js turns it into a
3D texture that the sleeves' shaders sample per fragment.
"""
import math

import bpy
import numpy as np

import shoplib as S

TILT = .3   # the sampling normal leans up like the sleeves (they lean back ~0.16 rad) and catches the ceiling spots


def grid(L):
    """The volume's box (three.js metres) and resolution: the crates of the island and of both wall runs, from below the crate floors to
    above the sleeve tops."""
    R, WR = L["ROOM"], L["WALL_RUNS"]
    z0 = min(WR["left"]["z0"], WR["right"]["z0"], L["ISLAND"]["backZ"]) - .12
    z1 = max(WR["left"]["z1"], WR["right"]["z1"], L["ISLAND"]["head"][0]["frontZ"]) + .12
    lo = (R["x0"], .38, z0)
    hi = (R["x1"], 1.34, z1)
    step = .06
    n = [int(math.ceil((hi[i] - lo[i]) / step)) for i in range(3)]
    hi = tuple(lo[i] + n[i] * step for i in range(3))
    return lo, hi, n


def build(L, collection):
    lo, hi, (nx, ny, nz) = grid(L)
    cols = int(math.ceil(math.sqrt(nz * ny / nx * 2)))        # tiles per atlas row: about square overall (2 sets)
    rows = int(math.ceil(nz / cols))
    W, H = cols * nx, rows * ny * 2
    dx, dy, dz = [(hi[i] - lo[i]) / n for i, n in enumerate((nx, ny, nz))]
    verts, faces, uvs = [], [], []
    for s in (0, 1):               # 0: faces +z (front of the sleeves), 1: faces -z
        for k in range(nz):
            z = lo[2] + (k + .5) * dz
            c, r = k % cols, k // cols
            u0, v0 = c * nx / W, (r * ny + s * rows * ny) / H
            u1, v1 = u0 + nx / W, v0 + ny / H
            p = [(lo[0], lo[1], z), (hi[0], lo[1], z), (hi[0], hi[1], z), (lo[0], hi[1], z)]
            t = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            if s == 1:
                p = [p[1], p[0], p[3], p[2]]
                t = [t[1], t[0], t[3], t[2]]
            b = len(verts)
            verts += p
            faces.append((b, b + 1, b + 2, b + 3))
            uvs += t
    me = bpy.data.meshes.new("light_volume")
    me.from_pydata(S.to_blender(np.array(verts)).tolist(), [], faces)
    uv = me.uv_layers.new(name="UV0")
    uv.data.foreach_set("uv", np.array(uvs, np.float32).ravel())
    # material: white diffuse whose shading normal is forced per set (+z or -z, tilted up): 2 material slots
    for s, nz_ in ((0, 1.0), (1, -1.0)):
        mat = bpy.data.materials.new(f"volume_{s}")
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
        bsdf.inputs["Roughness"].default_value = 1.0
        n = S.to_blender(np.array([0, TILT, nz_ * math.sqrt(1 - TILT * TILT)]))
        vec = nt.nodes.new("ShaderNodeCombineXYZ")
        for i in range(3):
            vec.inputs[i].default_value = float(n[i])
        nt.links.new(vec.outputs[0], bsdf.inputs["Normal"])
        me.materials.append(mat)
    me.polygons.foreach_set("material_index", [0] * nz + [1] * nz)
    obj = bpy.data.objects.new("light_volume", me)
    collection.objects.link(obj)
    for prop in ("visible_camera", "visible_diffuse", "visible_glossy", "visible_transmission", "visible_volume_scatter", "visible_shadow"):
        setattr(obj, prop, False)
    obj["volume"] = {"lo": lo, "hi": hi, "n": (nx, ny, nz), "tiles": (cols, rows), "size": (W, H)}
    return obj


def bake(obj, samples, hide=()):
    info = obj["volume"].to_dict()
    W, H = info["size"]
    img = bpy.data.images.new("light_volume", W, H, alpha=True, float_buffer=True)
    for slot in obj.material_slots:
        nt = slot.material.node_tree
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = img
        nt.nodes.active = n
    was = [(o, o.hide_render) for o in hide]
    for o in hide:
        o.hide_render = True
    sc = bpy.context.scene
    keep = sc.cycles.samples
    sc.cycles.samples = samples
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer="UV0", margin=0, use_clear=True)
    sc.cycles.samples = keep
    for o, h in was:
        o.hide_render = h
    a = np.array(img.pixels[:], np.float32).reshape(H, W, 4)[..., :3]
    return info, a


def to_grid(info, a):
    """Atlas (rows bottom-up, as Blender stores pixels) -> two float arrays [nz, ny, nx, 3] (front, back), holes filled, lightly smoothed."""
    nx, ny, nz = info["n"]
    cols, rows = info["tiles"]
    out = []
    for s in (0, 1):
        g = np.zeros((nz, ny, nx, 3), np.float32)
        for k in range(nz):
            c, r = k % cols, k // cols
            y0 = r * ny + s * rows * ny
            g[k] = a[y0:y0 + ny, c * nx:(c + 1) * nx]
        out.append(fill_and_smooth(g))
    return out


def fill_and_smooth(g):
    lum = g.mean(-1)
    bad = lum < 1e-4 * max(1e-6, float(np.percentile(lum, 95)))
    for _ in range(12):                                  # fill texels inside geometry from valid neighbours (6-neighbourhood)
        if not bad.any():
            break
        acc = np.zeros_like(g); cnt = np.zeros(g.shape[:3], np.float32)
        for ax in range(3):
            for d in (-1, 1):
                sh = np.roll(g, d, ax); sb = np.roll(~bad, d, ax)
                acc += sh * sb[..., None]; cnt += sb
        fill = bad & (cnt > 0)
        g[fill] = acc[fill] / cnt[fill][..., None]
        bad = bad & ~fill
    k = np.array([.25, .5, .25], np.float32)             # 1-2-1 along x and z (the noise of the bake), y kept sharp (crate depth)
    for ax in (0, 2):
        g = k[0] * np.roll(g, 1, ax) + k[1] * g + k[2] * np.roll(g, -1, ax)
    return g


def encode(info, grids, scale, path):
    """Write the atlas image (tiles top-down for the file) and return the manifest entry."""
    nx, ny, nz = info["n"]
    cols, rows = info["tiles"]
    W, H = cols * nx, rows * ny * 2
    img = np.zeros((H, W, 3), np.float32)
    for s, g in enumerate(grids):
        enc = S.linear_to_srgb(np.clip(g / scale, 0, 1))
        for k in range(nz):
            c, r = k % cols, k // cols
            # file rows top-down: set s, tile row r, slice row y (y up -> row from the bottom of the tile)
            top = s * rows * ny + r * ny
            img[top:top + ny, c * nx:(c + 1) * nx] = enc[k][::-1]
    S.save_image(img, path, 88)
    return {"file": "light-volume.webp", "min": [round(v, 4) for v in info["lo"]], "max": [round(v, 4) for v in info["hi"]], "size": [nx, ny, nz],
            "tiles": [cols, rows], "sets": ["front", "back"], "tilt": TILT,
            "note": "file tiles: z slices left-to-right then top-down, front set (+z faces) in the top half, back set below; each tile is one z slice, x across, y up (row 0 = top)"}
