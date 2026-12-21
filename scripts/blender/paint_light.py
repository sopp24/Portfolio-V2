"""Painted light (phase 11: "pure painted background, light 3D", docs/ART_DIRECTION.md section 12).

The baked lightmaps hold physically based irradiance: correct, but it reads as a CG render (smooth falloffs, noise, hard shadow-map
edges, every texel its own value). A background painter simplifies the light into a few tonal masses with soft, slightly irregular
edges, shifts the shadows cool (violet-blue) and the lights warm, lets warm light glow onto what sits next to a sun patch, darkens and
cools the far corners, catches the edges of furniture with a highlight, and leaves the marks of the brush. This module does that to the
denoised bake, offline, in the atlas, with the scene's geometry at hand (world position, normal, surface direction of every texel), so
the result is seamless across UV islands (every pattern is computed in world space) and costs nothing at runtime.

Pure numpy (no bpy, no scipy). Used by build_shop.py (`--stage paint` repaints the cached bake in ~1 min; the full build calls it after
the export). Inputs: the denoised irradiance (HxWx3, linear, rows top-down = glTF v) and the exported raw GLB (positions, normals, UV0,
lightmap UVs). Output: texels in the runtime's lightmap encoding (irradiance / scale) AFTER the painter's ramp: the runtime then only
multiplies (shop.js: `manifest.lightmap.painted`), the cel ramp of phase 9 is folded in here.
"""
import json
import math
import struct

import numpy as np

LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)


# =================================================================================================== geometry: GLB reader + rasterizer
def read_glb(path):
    """{mesh name: [primitive dict(material, P, N, UV0, UV1, I)]} for the primitives that have lightmap UVs (TEXCOORD_1)."""
    b = open(path, "rb").read()
    jl = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    off = 20 + jl
    bl = struct.unpack("<I", b[off:off + 4])[0]
    blob = b[off + 8:off + 8 + bl]

    def acc(i):
        a = j["accessors"][i]
        bv = j["bufferViews"][a["bufferView"]]
        comp = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a["componentType"]]
        n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(blob, comp, a["count"] * n, start).reshape(a["count"], n)
    out = {}
    for m in j["meshes"]:
        prims = []
        for p in m["primitives"]:
            at = p["attributes"]
            if "TEXCOORD_1" not in at:
                continue
            prims.append(dict(material=j["materials"][p["material"]]["name"], P=acc(at["POSITION"]).astype(np.float64),
                              UV0=acc(at["TEXCOORD_0"]).astype(np.float64), UV1=acc(at["TEXCOORD_1"]).astype(np.float64),
                              I=acc(p["indices"]).reshape(-1, 3).astype(np.int64)))
        if prims:
            out[m["name"]] = prims
    return out


class _UF:
    def __init__(self, n):
        self.p = np.arange(n)

    def find(self, a):
        p = self.p
        r = a
        while p[r] != r:
            r = p[r]
        while p[a] != r:
            p[a], a = r, p[a]
        return r

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[max(ra, rb)] = min(ra, rb)


def triangles(prims):
    """Flatten primitives into per-triangle arrays: world corners, lightmap UV corners, face normal, material index, surface tangent (+u of
    the texture UVs, the grain direction), and the hard convex edges of each triangle's planar face (for the painted edge highlights)."""
    P, UV, T0, M = [], [], [], []
    mats = []
    for k, pr in enumerate(prims):
        I = pr["I"]
        P.append(pr["P"][I]); UV.append(pr["UV1"][I]); T0.append(pr["UV0"][I])
        M.append(np.full(len(I), k)); mats.append(pr["material"])
    P = np.concatenate(P); UV = np.concatenate(UV); T0 = np.concatenate(T0); M = np.concatenate(M)
    e1 = P[:, 1] - P[:, 0]; e2 = P[:, 2] - P[:, 0]
    n = np.cross(e1, e2)
    area = np.linalg.norm(n, axis=1)
    n = n / np.maximum(area, 1e-12)[:, None]
    # tangent = world direction of +u in UV0 (solve the 2x2 UV system per triangle)
    du1 = T0[:, 1] - T0[:, 0]; du2 = T0[:, 2] - T0[:, 0]
    det = du1[:, 0] * du2[:, 1] - du2[:, 0] * du1[:, 1]
    det = np.where(np.abs(det) < 1e-12, 1e-12, det)
    tan = (e1 * du2[:, 1:2] - e2 * du1[:, 1:2]) / det[:, None]
    tan = tan - n * (tan * n).sum(1, keepdims=True)
    tl = np.linalg.norm(tan, axis=1)
    fallback = np.where(np.abs(n[:, 1:2]) > .9, np.array([[1.0, 0, 0]]), np.array([[0, 1.0, 0]]))
    tan = np.where(tl[:, None] > 1e-9, tan / np.maximum(tl, 1e-12)[:, None], fallback)
    # ---- topology on welded positions: planar faces and their hard convex edges
    key = np.round(P.reshape(-1, 3) * 2000).astype(np.int64)          # 0.5 mm weld
    _, vid = np.unique(key, axis=0, return_inverse=True)
    vid = vid.reshape(-1, 3)
    edges = {}
    for t in range(len(P)):
        for a in range(3):
            i, j = vid[t, a], vid[t, (a + 1) % 3]
            edges.setdefault((min(i, j), max(i, j)), []).append((t, a))
    uf = _UF(len(P))
    hard = []                                                          # (triangle, edge index) convex hard edges
    cent = P.mean(1)
    for (i, j), lst in edges.items():
        for t, a in lst:
            others = [u for u, _ in lst if u != t]
            if not others:
                continue
            for u in others:
                if (n[t] * n[u]).sum() > .94 and M[t] == M[u]:          # coplanar neighbour: the same painted face
                    uf.union(t, u)
            nb = [u for u in others if (n[t] * n[u]).sum() <= .94]
            if nb and any(((cent[u] - (P[t, a] + P[t, (a + 1) % 3]) / 2) * n[t]).sum() < -1e-4 for u in nb):
                hard.append((t, a))
    face = np.array([uf.find(t) for t in range(len(P))])
    segs = {}
    for t, a in hard:
        segs.setdefault(face[t], []).append((P[t, a], P[t, (a + 1) % 3]))
    return dict(P=P, UV=UV, n=n, tan=tan, mat=M, mats=mats, area=area, face=face, segs=segs)


def rasterize(tri, size):
    """Per texel: the triangle that covers its centre (-1: none) and the barycentrics. Rows top-down (glTF v)."""
    tid = np.full((size, size), -1, np.int32)
    bary = np.zeros((size, size, 3), np.float32)
    uv = tri["UV"] * size
    for t in range(len(uv)):
        a, b, c = uv[t]
        x0 = max(int(math.floor(min(a[0], b[0], c[0]) - .5)), 0); x1 = min(int(math.ceil(max(a[0], b[0], c[0]) + .5)), size - 1)
        y0 = max(int(math.floor(min(a[1], b[1], c[1]) - .5)), 0); y1 = min(int(math.ceil(max(a[1], b[1], c[1]) + .5)), size - 1)
        if x1 < x0 or y1 < y0:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5)
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12:
            continue
        w0 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d
        w1 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d
        w2 = 1 - w0 - w1
        ins = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6)
        if not ins.any():
            continue
        yy, xx = np.nonzero(ins)
        tid[yy + y0, xx + x0] = t
        bary[yy + y0, xx + x0] = np.stack([w0[ins], w1[ins], w2[ins]], -1)
    return tid, bary


def dilate(a, mask, iters=8):
    """Fill the gutters around the UV islands from their edges (like the bake's EXTEND margin), so bilinear / mip sampling never pulls
    in an unpainted texel."""
    a = a.copy()
    m = mask.astype(np.float32)
    for _ in range(iters):
        acc = np.zeros_like(a); cnt = np.zeros_like(m)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            acc += np.roll(np.roll(a * m[..., None], dy, 0), dx, 1)
            cnt += np.roll(np.roll(m, dy, 0), dx, 1)
        grow = (m == 0) & (cnt > 0)
        a[grow] = acc[grow] / cnt[grow][:, None]
        m = np.where(grow, 1.0, m)
    return a


# =================================================================================================== world-space noise (seamless across islands)
def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.uint64) * np.uint64(73856093)) ^ (iy.astype(np.uint64) * np.uint64(19349663)) ^ \
        (iz.astype(np.uint64) * np.uint64(83492791)) ^ np.uint64((seed * 2654435761) & 0xFFFFFFFF)
    h ^= h >> np.uint64(13)
    h *= np.uint64(0x5bd1e995)
    h ^= h >> np.uint64(15)
    return (h & np.uint64(0xFFFFFF)).astype(np.float32) / float(0xFFFFFF)


def vnoise3(p, cell, seed):
    """Value noise at world points p (N,3), lattice spacing `cell` metres, 0..1."""
    q = p / cell + 1000.0
    i = np.floor(q).astype(np.int64)
    f = (q - i).astype(np.float32)
    f = f * f * (3 - 2 * f)
    out = 0
    for dz in (0, 1):
        for dy in (0, 1):
            for dx in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out = out + w * _hash(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
    return out


def fbm3(p, cell, seed, octaves=3):
    out, amp, tot = 0, 1.0, 0.0
    for o in range(octaves):
        out = out + vnoise3(p, cell / 2 ** o, seed + 17 * o) * amp
        tot += amp
        amp *= .5
    return out / tot


def dabs2(a, b, seed, soft=6.0):
    """Soft brush dabs on surface coordinates (a, b) in dab units (one jittered dab per unit cell, each with its own value); -0.5..0.5."""
    ia, ib = np.floor(a).astype(np.int64), np.floor(b).astype(np.int64)
    num = 0; den = 0
    for db in (-1, 0, 1):
        for da in (-1, 0, 1):
            ca, cb = ia + da, ib + db
            z = np.zeros_like(ca)
            ja = _hash(ca, cb, z, seed); jb = _hash(ca, cb, z + 7, seed); v = _hash(ca, cb, z + 13, seed) - .5
            d2 = (a - (ca + ja)) ** 2 + (b - (cb + jb)) ** 2
            w = np.exp(-soft * d2)
            num = num + w * v; den = den + w
    return num / np.maximum(den, 1e-6)


# =================================================================================================== island-aware filters
def diffuse(a, label, iters, weight_fn=None):
    """Smooth `a` (HxWxC) only between 4-neighbours of the same UV island (label >= 0): iterated averaging, ~gaussian of radius
    sqrt(iters). `weight_fn(a, neighbour)` optionally lowers the weight across big value steps (edge-aware: tonal masses keep their
    shapes while their insides even out)."""
    a = a.astype(np.float32)
    for _ in range(iters):
        acc = a.copy(); cnt = np.ones(a.shape[:2], np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nb = np.roll(np.roll(a, dy, 0), dx, 1)
            same = (np.roll(np.roll(label, dy, 0), dx, 1) == label) & (label >= 0)
            w = same.astype(np.float32)
            if weight_fn is not None:
                w = w * weight_fn(a, nb)
            acc += nb * w[..., None]
            cnt += w
        a = acc / cnt[..., None]
    return a


def _smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# =================================================================================================== the painter
# The painter's ramp (was shop.js PAINT_LIGHT_GLSL, phase 9): values relative to a fully lit texel, three soft bands (shadow / half /
# lit) keeping part of their own gradient, each with its tint; the deepest shade gets a cool lift (no dead blacks).
# Phase 12 (a hand-painted film background): designed colour instead of grey. The light is a clear warm cream / ochre, the shade a deep
# teal blue-green (the bake's violet sky fill, kept in part, turns it violet in the deepest corners), the band edges a little crisper.
RAMPS = {
    # phase 14 (a hand-painted summer film): shade painted teal / blue-violet, half tones a neutral cream, the light a cream-gold instead
    # of orange (the phase-12 ramp, warm=(1.24, 1.04, .68), gave the whole room an orange cast)
    "interior": dict(cool=(.7, .86, 1.24), half=(1.03, 1.0, .92), warm=(1.13, 1.05, .84), lift=.05, bands=.86, t=(.07, .16),
                     v=(.13, .26, .7), soft=.022),
    "exterior": dict(cool=(.72, .88, 1.26), half=(1.04, 1.0, .93), warm=(1.12, 1.04, .84), lift=.035, bands=.66, t=(.09, .3),
                     v=(.1, .21, .62), soft=.028),
}
EDGE_MATS = {"wood", "wood_dark", "metal_white", "metal_black", "cardboard", "plastic_beige", "pegboard",
             "x_frame", "x_paint", "x_paint_red", "x_stone", "x_brick", "x_iron", "x_lamp", "x_brass"}


def paint_light(E, tri, tid, bary, *, kind="interior", room=None, seed=0, log=print):
    """E: HxWx3 irradiance / scale (linear, rows top-down). Returns the painted texels (same encoding, may exceed 1 in the warm lights)."""
    R = RAMPS[kind]
    H, W = E.shape[:2]
    cov = tid >= 0
    t_cov = tid[cov]
    b_cov = bary[cov]
    pos = (tri["P"][t_cov] * b_cov[..., None]).sum(1).astype(np.float32)
    nrm = tri["n"][t_cov].astype(np.float32)
    tan = tri["tan"][t_cov].astype(np.float32)
    matname = np.array(tri["mats"])[tri["mat"][t_cov]]
    label = np.full((H, W), -1, np.int64)
    label[cov] = tri["face"][t_cov]                     # planar faces: no smoothing across a box edge or between islands
    E = E.astype(np.float32)

    # ---- 1. simplify: a little plain smoothing (bake noise, speckles), then an edge-aware pass (tonal masses even out, keep shapes)
    logL = np.log(np.maximum((E * LUMA).sum(-1), 1e-4))[..., None]
    lg = diffuse(logL, label, 4)
    lg = diffuse(lg, label, 30, lambda a, nb: np.exp(-((a[..., 0] - nb[..., 0]) / .22) ** 2))
    L0 = np.maximum((E * LUMA).sum(-1), 1e-6)
    chroma = diffuse(E / L0[..., None], label, 12)      # the bake's hue, smoothed (golden sun, violet sky fill)
    s = np.exp(lg[..., 0])[cov]
    chroma = chroma[cov]
    if kind == "interior":                              # the sky fill's violet is a tint of the shade, not its whole colour
        chroma = 1 + (chroma - 1) * .6

    # ---- 2. the painter's ramp, with hand-drawn band edges (thresholds wobble in world space)
    wob = (fbm3(pos, .45, seed + 1) - .5) * 2
    t0 = R["t"][0] * (1 + .22 * wob); t1 = R["t"][1] * (1 + .16 * wob)
    soft = R["soft"]
    kh = _smooth(t0 - soft, t0 + soft, s)
    kl = _smooth(t1 - soft, t1 + soft, s)
    vx, vy, vz = R["v"]
    band = (vx + (vy - vx) * kh) * (1 - kl) + vz * kl
    inband = s - ((t0 * .6 + ((t0 + t1) * .5 - t0 * .6) * kh) * (1 - kl) + (t1 + .2) * kl)
    v = s + (np.maximum(band + inband * .35, 0) - s) * R["bands"]

    # ---- 3. brush marks: soft dabs along the surface's grain (wood along its boards, plaster in round dabs, floor across the room)
    bit = np.cross(nrm, tan)
    big = np.isin(matname, ["plaster", "ceiling", "floor", "x_brick", "x_pave", "x_asphalt", "x_stone"])
    da = np.where(big, .38, .12); db = np.where(big, .13, .05)                # broad strokes on the big surfaces, small ones on furniture
    a = (pos * tan).sum(1) / da; b = (pos * bit).sum(1) / db
    d1 = dabs2(a, b, seed + 3)
    d2 = dabs2(a * 2.3 + 17.1, b * 2.3 - 5.3, seed + 4)
    v = v * (1 + .12 * d1 + .05 * d2)
    hue_d = dabs2(a * .7 + 3.1, b * .7 + 9.2, seed + 6)                      # each stroke mixed a little warmer or cooler
    # ---- 4. colour: cool shade, neutral half tones, warm light; a slow warm / cool drift over the surfaces
    cool, half, warm = (np.array(R[k], np.float32) for k in ("cool", "half", "warm"))
    tint = (cool + (half - cool) * kh[:, None]) * (1 - kl[:, None]) + warm * kl[:, None]
    drift = (fbm3(pos, 1.6, seed + 5) - .5) * 2
    tint = tint * (1 + (.05 * drift + .06 * hue_d)[:, None] * np.array([1.0, .25, -1.0], np.float32))
    out = chroma * v[:, None] * tint
    out = out + R["lift"] * cool * (1 - _smooth(0, .3, v))[:, None]

    if kind == "interior" and room is not None:
        x0, x1, zb, zf, hgt = room["x0"], room["x1"], room["zBack"], room["zFront"], room["height"]
        px, py, pz = pos[:, 0], pos[:, 1], pos[:, 2]
        # ---- 5. painted bounce: the sun patches glow onto what is near them (a coarse voxel splat of the lit band, blurred)
        cell = .1
        gmin = np.array([x0 - .2, -.1, zb - .2], np.float32)
        dims = np.ceil((np.array([x1 + .2, hgt + .2, zf + .4], np.float32) - gmin) / cell).astype(int)
        gi = np.clip(((pos - gmin) / cell).astype(int), 0, dims - 1)
        flat = np.ravel_multi_index(gi.T, dims)
        lit = np.zeros(int(np.prod(dims)), np.float32); allv = np.zeros_like(lit)
        np.add.at(lit, flat, kl * np.maximum(s - t1, 0))
        np.add.at(allv, flat, 1.0)
        lit = lit.reshape(dims); allv = allv.reshape(dims)
        for ax in range(3):
            for _ in range(3):
                for g in (lit, allv):
                    acc = g.copy()
                    for k in range(1, 4):
                        acc += np.roll(g, k, ax) + np.roll(g, -k, ax)
                    g[...] = acc / 7
        glow = (lit / np.maximum(allv, 1e-3)).ravel()[flat]
        glow = np.clip(glow * 2.2, 0, .35) * (1 - .6 * kl)
        out = out + glow[:, None] * np.array([1.0, .88, .68], np.float32) * .6          # phase 14: a cream bounce, not an orange one
        # ---- 6. atmosphere: a warm haze of light near the storefront, the far corners and the room's edges darker and cooler
        front = np.exp(-np.maximum(zf - pz, 0) / 1.6)
        out = out + (front * .05)[:, None] * np.array([1.0, .93, .8], np.float32)
        # distance to the nearest room plane other than the one a texel lies on (= to the wall / floor / ceiling junctions)
        planes = np.sort(np.stack([px - x0, x1 - px, pz - zb, (zf - pz) * 1.6, py, hgt - py], 1), 1)
        corner = 1 - _smooth(0, .9, planes[:, 1])
        back = _smooth(zf - 2, zb, pz)                                          # 0 at the front .. 1 at the back wall
        ceil_ = _smooth(hgt - 1.2, hgt, py)
        shade = 1 - .24 * corner - .2 * back * (1 - kl) - .22 * ceil_
        # phase 14: the deep corners painted warm-dark (a red-brown umber, like a painter's ambient occlusion), the back and the ceiling cooler
        out = out * shade[:, None] * (1 + (.3 * corner)[:, None] * np.array([.05, -.05, -.1], np.float32)
                                      + (np.maximum(.12 * back + .15 * ceil_, 0))[:, None] * np.array([-.02, -.04, .08], np.float32))
        # ---- 7. painted wear: plaster in soft mottled washes, a grimy warm band where the walls meet the floor, scuffed floor edges
        plaster = np.isin(matname, ["plaster", "ceiling"])
        mott = (fbm3(pos, .8, seed + 11) - .5) * 2
        out = out * (1 + .07 * mott * plaster)[:, None]
        wall = plaster & (np.abs(nrm[:, 1]) < .3)
        edge_h = .2 + .16 * fbm3(pos * np.array([1, 0, 1], np.float32), .35, seed + 12)
        grime = (1 - _smooth(.02, edge_h, py)) * wall
        out = out * (1 - .16 * grime)[:, None] * (1 + (.16 * grime)[:, None] * np.array([.05, 0, -.08], np.float32))
        floor = matname == "floor"
        dist_wall = np.minimum(np.minimum(px - x0, x1 - px), pz - zb)
        dirt = (1 - _smooth(.05, .5, dist_wall)) * floor * (.6 + .4 * fbm3(pos, .25, seed + 13))
        # phase 13: the floor's worn path, where the visitors walk (door -> in front of the island -> along its right -> the counter):
        # polished lighter and a little greyer, with more scuffs along it
        path_pts = np.array([[.7, zf - .2], [.7, 1.5], [1.9, .9], [1.9, -2.3], [room.get("counter", {}).get("x", 2.5) - .2, -2.9],
                             [-.9, 1.5], [-2.2, .6]], np.float32)
        segs = [(0, 1), (1, 2), (2, 3), (3, 4), (1, 5), (5, 6)]
        pd = np.full(len(px), 1e9, np.float32)
        for i0, i1 in segs:
            A, Bp = path_pts[i0], path_pts[i1]
            ab = Bp - A
            q = np.stack([px, pz], 1) - A
            tt = np.clip((q @ ab) / max(float(ab @ ab), 1e-6), 0, 1)
            pd = np.minimum(pd, np.linalg.norm(q - tt[:, None] * ab[None], axis=1))
        worn = (1 - _smooth(.15, .75 + .25 * fbm3(pos, .6, seed + 15), pd)) * floor * (.55 + .45 * fbm3(pos, .3, seed + 16))
        scuff = np.clip((dabs2(px / .09, pz / .03, seed + 14) - .3) * 5, 0, 1) * floor * .7 * (1 + 1.6 * worn)
        out = out * (1 - .14 * dirt - .08 * scuff)[:, None]
        lum_o = out.mean(1, keepdims=True)
        out = (out + (lum_o - out) * (.3 * worn)[:, None]) * (1 + .15 * worn)[:, None]       # phase 14: the path a notch clearer
        # the counter: its top worn lighter where hands rest and cards slide (the front half, the middle), grime at its back and its ends;
        # its front panel rubbed paler at knee height
        C = room.get("counter")
        if C:
            cx, cz, cw, cd, chh = C["x"], C["z"], C["width"], C["depth"], C["height"]
            onc = (np.abs(px - cx) < cw / 2 + .06) & (np.abs(pz - cz) < cd / 2 + .06)
            top = onc & (py > chh - .03) & (nrm[:, 1] > .7)
            fz = (pz - (cz - cd / 2)) / cd                                       # 0 back .. 1 front
            rub = _smooth(.3, .95, fz) * (1 - _smooth(.25, .5, np.abs(px - cx) / cw)) * (.6 + .4 * fbm3(pos, .12, seed + 17))
            grime_c = (1 - _smooth(.0, .22, fz)) + (1 - _smooth(.0, .12, (cw / 2 - np.abs(px - cx)) / cw))
            out = out * (1 + (.22 * rub - .16 * np.clip(grime_c, 0, 1)) * top)[:, None]
            front = onc & (pz > cz + cd / 2 - .02) & (nrm[:, 2] > .7) & (py > .35) & (py < .75)
            knee = (1 - _smooth(.05, .2, np.abs(py - .55))) * (.5 + .5 * fbm3(pos, .1, seed + 18))
            out = out * (1 + .13 * knee * front)[:, None]
            log(f"counter wear: {int(top.sum())} top texels, {int(front.sum())} front texels; floor path: {int((worn > .1).sum())} texels")

    # ---- 8. painted edges: a warm highlight along the convex edges of the furniture and the joinery (a brush line, broken by noise)
    em = np.isin(matname, list(EDGE_MATS))
    if em.any() and tri["segs"]:
        face_cov = tri["face"][t_cov]
        dist = np.full(len(t_cov), 1e9, np.float32)
        idx = np.nonzero(em)[0]
        order = idx[np.argsort(face_cov[idx], kind="stable")]
        fsorted = face_cov[order]
        starts = np.flatnonzero(np.r_[True, fsorted[1:] != fsorted[:-1]])
        ends = np.r_[starts[1:], len(order)]
        for s0, s1 in zip(starts, ends):
            sg = tri["segs"].get(fsorted[s0])
            if not sg or len(sg) > 48:
                continue
            sel = order[s0:s1]
            p = pos[sel].astype(np.float64)
            best = np.full(len(sel), 1e9)
            for A, B in sg:
                ab = B - A
                tt = np.clip(((p - A) @ ab) / max(ab @ ab, 1e-12), 0, 1)
                d = np.linalg.norm(p - (A + tt[:, None] * ab), axis=1)
                best = np.minimum(best, d)
            dist[sel] = best
        brk = _smooth(.3, .62, fbm3(pos, .09, seed + 9, 2))                   # the line breaks here and there, like a dry brush
        width = .02 if kind == "interior" else .035
        k = (1 - _smooth(width * .35, width, dist)) * (.55 + .45 * brk)
        up = np.clip(nrm[:, 1] * .5 + .6, .3, 1)                               # the edges facing up catch more light
        out = out * (1 + k * .45 * up)[:, None] + (k * .05 * up)[:, None] * np.array([1.0, .9, .72], np.float32)
        log(f"painted edges: {int((k > .05).sum())} texels")

    res = np.zeros((H, W, 3), np.float32)
    res[cov] = out
    res = dilate(res, cov, 10)
    return res
