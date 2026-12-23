"""Helpers for build_shop.py: geometry in three.js coordinates, texture I/O with numpy, Cycles materials, lightmap UV islands.

Coordinates: everything is authored in three.js world metres (+x right, +y up, -z toward the back wall), exactly like
src/scene/layout.js, and converted to Blender's z-up frame only when a mesh is created (b = (x, -z, y), a proper rotation, so
face winding is kept). The glTF exporter's +Y-up conversion maps it back, so GLB coordinates == three.js coordinates.
"""
import math
import os

import bmesh
import bpy
import numpy as np


# ------------------------------------------------------------------------------------------------ coordinates
def to_blender(v):
    v = np.asarray(v, dtype=np.float64)
    return np.stack([v[..., 0], -v[..., 2], v[..., 1]], axis=-1)


def rot_matrix(rx=0.0, ry=0.0, rz=0.0):
    """Rotation matrix for three.js Euler angles in 'XYZ' order (the default of Object3D.rotation)."""
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    X = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return X @ Y @ Z


# ------------------------------------------------------------------------------------------------ mesh builder
def lm_factor(pts):
    """Lightmap texel-density factor of one face: thin edges (board thickness) and tiny faces take little lightmap space."""
    P = np.asarray(pts, dtype=np.float64)
    edges = np.linalg.norm(np.roll(P, -1, 0) - P, axis=1)
    area = .5 * np.linalg.norm(sum(np.cross(P[i] - P[0], P[i + 1] - P[0]) for i in range(1, len(P) - 1))) if len(P) > 2 else 0
    if edges.min() < .035:
        return .35
    if area < .006:
        return .55
    return 1.0


class Part:
    """One mesh in three.js coordinates: vertices, polygons, a UV0 per polygon corner."""

    def __init__(self):
        self.verts = []        # list of (x, y, z)
        self.faces = []        # list of tuples of vertex indices
        self.uvs = []          # list of lists of (u, v), one per face corner
        self.lm = []           # lightmap texel-density factor per face
        self.normals = []      # per face: None (flat) or one normal per corner (phase 12: rounded bevels, smooth across the bevel)
        self.density = 1.0     # extra density factor for the faces added next (Builder.density: far / hidden surfaces get fewer texels)
        self.xform = None      # (R, pivot, offset): a small hand-built irregularity applied to the faces added next (Builder.xform)

    def _xf(self, pts):
        if self.xform is None:
            return [tuple(map(float, p)) for p in pts]
        R, piv, off = self.xform
        return [tuple(map(float, R @ (np.asarray(p, dtype=np.float64) - piv) + piv + off)) for p in pts]

    def add_face(self, pts, uvs):
        self.lm.append(lm_factor(pts) * self.density)
        base = len(self.verts)
        self.verts.extend(self._xf(pts))
        self.faces.append(tuple(range(base, base + len(pts))))
        self.uvs.append([tuple(map(float, t)) for t in uvs])
        self.normals.append(None)

    def add_mesh(self, verts, faces, uvs, normals, lms):
        """Faces sharing vertices (a bevelled primitive: welded, so its bevel strips unwrap with the faces they round)."""
        base = len(self.verts)
        self.verts.extend(self._xf(verts))
        R = self.xform[0] if self.xform is not None else None
        for f, uv, nr, k in zip(faces, uvs, normals, lms):
            self.faces.append(tuple(base + i for i in f))
            self.uvs.append([tuple(map(float, t)) for t in uv])
            self.normals.append(None if nr is None else [tuple(map(float, (R @ np.asarray(n)) if R is not None else n)) for n in nr])
            self.lm.append(k * self.density)


def bevel_faces(faces, r, segments, min_angle=30.0, top_only=False):
    """Round the sharp edges of one closed (or open) primitive given as polygons (lists of 3D points, three.js metres). Returns
    (verts, faces, normals per corner or None, source face index per face). Normals: the faces keep their flat normal, the bevel faces get
    smooth vertex normals that start from the faces they round, so the edges read soft and catch the light like a hand-made form."""
    bm = bmesh.new()
    vmap = {}
    src = bm.faces.layers.int.new("src")
    for fi, pts in enumerate(faces):
        vs = []
        for p in pts:
            k = tuple(np.round(np.asarray(p, dtype=np.float64), 6))
            if k not in vmap:
                vmap[k] = bm.verts.new(k)
            vs.append(vmap[k])
        if len(set(vs)) < 3:
            continue
        try:
            f = bm.faces.new(vs)
        except ValueError:
            continue
        f[src] = fi
    bm.normal_update()
    edges = [e for e in bm.edges if len(e.link_faces) == 2 and math.degrees(e.calc_face_angle(0.0)) > min_angle
             and (not top_only or max(f.normal.y for f in e.link_faces) > .7)]
    new = set()
    if edges:
        res = bmesh.ops.bevel(bm, geom=edges, offset=r, offset_type="OFFSET", segments=segments, profile=.5, affect="EDGES", clamp_overlap=True)
        new = set(res["faces"])
    bm.normal_update()
    bm.verts.index_update()
    orig_n = {}
    for f in bm.faces:
        if f not in new:
            orig_n[f[src]] = np.array(f.normal)
    keys = list(orig_n)
    N = np.array([orig_n[k] for k in keys]) if keys else np.zeros((0, 3))
    vnorm = {}
    out_f, out_n, out_s = [], [], []
    for f in bm.faces:
        out_f.append([v.index for v in f.verts])
        if f not in new:
            out_n.append(None)
            out_s.append(f[src])
            continue
        nn = []
        for v in f.verts:
            if v.index not in vnorm:
                lf = [g for g in v.link_faces if g not in new]
                use = lf or list(v.link_faces)
                a = sum(np.array(g.normal) * (1.0 if lf else max(g.calc_area(), 1e-9)) for g in use)
                vnorm[v.index] = a / (np.linalg.norm(a) or 1)
            nn.append(vnorm[v.index])
        out_n.append(nn)
        fn = np.array(f.normal)
        out_s.append(keys[int(np.argmax(N @ fn))] if len(keys) else 0)
    verts = [tuple(v.co) for v in bm.verts]
    bm.free()
    return verts, out_f, out_n, out_s


def box_uv(points, normal, tile, grain="x", offset=(0.0, 0.0)):
    """World-space box projection in metres / tile. The texture's grain runs along u: `grain` is the world axis it should follow
    when that axis lies in the face plane (wood boards: grain along the board's length)."""
    n = np.abs(normal)
    axis = int(np.argmax(n))                 # 0: x-facing, 1: y-facing, 2: z-facing
    plane = [a for a in (0, 1, 2) if a != axis]
    g = {"x": 0, "y": 1, "z": 2}[grain]
    if g in plane:
        ua, va = g, [a for a in plane if a != g][0]
    else:
        ua, va = plane[0], plane[1]
    pts = np.asarray(points)
    return [((p[ua] + offset[0]) / tile, (p[va] + offset[1]) / tile) for p in pts]


class Builder:
    """Collects geometry per material name; `objects()` turns each material's geometry into one Blender mesh object."""

    def __init__(self):
        self.parts = {}          # material -> Part
        self.groups = {}         # material -> lightmap density group name (ceiling, hidden, ...)
        self.density = 1.0       # lightmap texel-density factor applied to every face added while it is set
        self.bevel_mats = set()  # phase 12: materials whose boxes and prisms get rounded edges (hand-made, soft forms)
        self.bevel = None        # None: by material; False: off; a float: that radius for everything added while it is set
        self.xform = None        # (R, pivot, offset) applied to everything added while it is set (see jitter())
        self.max_radius = .015

    def part(self, mat):
        if mat not in self.parts:
            self.parts[mat] = Part()
        self.parts[mat].density = self.density
        self.parts[mat].xform = self.xform
        return self.parts[mat]

    def jitter(self, pivot, yaw=0.0, lean=0.0, offset=(0.0, 0.0, 0.0)):
        """A hand-built irregularity (a few degrees, a few millimetres) for what is added until `jitter(None)`."""
        if pivot is None:
            self.xform = None
            return
        self.xform = (rot_matrix(lean, yaw, 0.0), np.asarray(pivot, dtype=np.float64), np.asarray(offset, dtype=np.float64))

    def _bevel_spec(self, mat, dims):
        if self.bevel is False or (mat not in self.bevel_mats and not self.bevel):
            return None
        d = sorted(float(abs(x)) for x in dims)
        if d[0] < .012:
            return None
        r = self.bevel if isinstance(self.bevel, float) else min(self.max_radius, max(.005, .22 * d[0]))
        r = min(r, .3 * d[0])
        thin = d[0] < .03
        seg = 2 if (d[1] >= .18 and d[2] >= .45 and not thin) else 1   # two segments on the big, near forms (counter top, posts, the sills)
        # boards (crate panels and dividers, shelves, ledges) and small pieces (rails, slats): only the edges round a top face, which catch
        # the light and read as soft, hand-planed tops; the rest stays cheap
        return r, seg, thin or (seg == 1 and d[2] < .9)

    def _add_bevelled(self, mat, polys, spec, tile, grain, uv_offset=(0.0, 0.0)):
        r, seg, top = spec
        verts, faces, normals, srcs = bevel_faces(polys, r, seg, top_only=top)
        V = np.asarray(verts, dtype=np.float64)
        lm_src = [lm_factor(p) for p in polys]
        uvs, lms = [], []
        for f, s_ in zip(faces, srcs):
            pts = V[f]
            n = np.cross(pts[1] - pts[0], pts[2] - pts[0])
            if len(pts) > 3:
                n = sum(np.cross(pts[i] - pts[0], pts[i + 1] - pts[0]) for i in range(1, len(pts) - 1))
            n = n / (np.linalg.norm(n) or 1)
            uvs.append(box_uv(pts, n, tile, grain, uv_offset))
            lms.append(lm_src[s_] if s_ < len(lm_src) else 1.0)
        self.part(mat).add_mesh(verts, faces, uvs, normals, lms)

    def wall(self, mat, plane, a0, a1, b0, b1, holes=(), tile=1.0, facing=1, grain="x"):
        """A flat wall rectangle with rectangular holes, split into the grid of the hole edges (cells inside a hole are skipped).
        plane = ("z", value) (a, b = x, y; facing +1 = normal +z) or ("x", value) (a, b = z, y; facing +1 = normal +x)."""
        axis, at = plane
        xs = sorted({a0, a1, *[v for h in holes for v in (h[0], h[1]) if a0 < v < a1]})
        ys = sorted({b0, b1, *[v for h in holes for v in (h[2], h[3]) if b0 < v < b1]})
        for i in range(len(xs) - 1):
            for j in range(len(ys) - 1):
                ca, cb = (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
                if any(h[0] <= ca <= h[1] and h[2] <= cb <= h[3] for h in holes):
                    continue
                xa, xb, ya, yb = xs[i], xs[i + 1], ys[j], ys[j + 1]
                if axis == "z":
                    pts = [(xa, ya, at), (xb, ya, at), (xb, yb, at), (xa, yb, at)] if facing > 0 else [(xb, ya, at), (xa, ya, at), (xa, yb, at), (xb, yb, at)]
                    n = (0, 0, facing)
                else:
                    pts = [(at, ya, xb), (at, ya, xa), (at, yb, xa), (at, yb, xb)] if facing > 0 else [(at, ya, xa), (at, ya, xb), (at, yb, xb), (at, yb, xa)]
                    n = (facing, 0, 0)
                self.part(mat).add_face(pts, box_uv(pts, np.array(n, dtype=np.float64), tile, grain))

    # ---- primitives (sizes and positions in three.js metres)
    def box(self, mat, size, center, rot=(0, 0, 0), tile=1.0, grain="x", faces="all", uv_offset=(0.0, 0.0)):
        w, h, d = size
        hx, hy, hz = w / 2, h / 2, d / 2
        R = rot_matrix(*rot)
        c = np.asarray(center, dtype=np.float64)
        # face: (normal, 4 corners CCW seen from outside)
        defs = {
            "px": ((1, 0, 0), [(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)]),
            "nx": ((-1, 0, 0), [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)]),
            "py": ((0, 1, 0), [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)]),
            "ny": ((0, -1, 0), [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)]),
            "pz": ((0, 0, 1), [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]),
            "nz": ((0, 0, -1), [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)]),
        }
        keep = defs.keys() if faces == "all" else faces
        spec = self._bevel_spec(mat, size)
        if spec:
            polys = [[R @ np.array(q) + c for q in defs[k][1]] for k in keep]
            self._add_bevelled(mat, polys, spec, tile, grain, uv_offset)
            return
        p = self.part(mat)
        for k in keep:
            nrm, corners = defs[k]
            pts = [R @ np.array(q) + c for q in corners]
            wn = R @ np.array(nrm, dtype=np.float64)
            p.add_face(pts, box_uv(pts, wn, tile, grain, uv_offset))

    def quad(self, mat, corners, uvs):
        """Explicit quad (corners CCW seen from the front) with explicit UVs."""
        self.part(mat).add_face(corners, uvs)

    def plane(self, mat, center, width, height, rot=(0, 0, 0), uv=None, tile=None, grain="x"):
        """Vertical plane facing +z before rotation (like THREE.PlaneGeometry)."""
        R = rot_matrix(*rot)
        c = np.asarray(center, dtype=np.float64)
        hw, hh = width / 2, height / 2
        pts = [R @ np.array(q) + c for q in [(-hw, -hh, 0), (hw, -hh, 0), (hw, hh, 0), (-hw, hh, 0)]]
        if uv is None:
            wn = R @ np.array([0, 0, 1.0])
            uv = box_uv(pts, wn, tile or 1.0, grain)
        self.part(mat).add_face(pts, uv)

    def prism(self, mat, profile, depth, center, rot=(0, 0, 0), tile=1.0, grain="x", caps=True):
        """Extrude a 2D profile (x, y pairs, CCW) along z by `depth` (centred), then rotate/translate."""
        R = rot_matrix(*rot)
        c = np.asarray(center, dtype=np.float64)
        prof = [np.array(q, dtype=np.float64) for q in profile]
        n = len(prof)
        front = [R @ np.array([q[0], q[1], depth / 2]) + c for q in prof]
        back = [R @ np.array([q[0], q[1], -depth / 2]) + c for q in prof]
        P_ = np.array(prof)
        spec = self._bevel_spec(mat, (np.ptp(P_[:, 0]), np.ptp(P_[:, 1]), depth)) if caps else None
        if spec:
            polys = [front, back[::-1]] + [[back[i], back[(i + 1) % n], front[(i + 1) % n], front[i]] for i in range(n)]
            self._add_bevelled(mat, polys, spec, tile, grain)
            return
        p = self.part(mat)
        if caps:
            wn = R @ np.array([0, 0, 1.0])
            p.add_face(front, box_uv(front, wn, tile, grain))
            pts = back[::-1]
            p.add_face(pts, box_uv(pts, -wn, tile, grain))
        for i in range(n):
            j = (i + 1) % n
            pts = [back[i], back[j], front[j], front[i]]
            e = prof[j] - prof[i]
            wn = R @ np.array([e[1], -e[0], 0.0])
            wn = wn / (np.linalg.norm(wn) or 1)
            p.add_face(pts, box_uv(pts, wn, tile, grain))

    def cylinder(self, mat, radius, height, center, rot=(0, 0, 0), segments=16, tile=1.0, caps=True, radius_top=None):
        R = rot_matrix(*rot)
        c = np.asarray(center, dtype=np.float64)
        rt = radius if radius_top is None else radius_top
        p = self.part(mat)
        ring_b = [R @ np.array([math.cos(a) * radius, -height / 2, -math.sin(a) * radius]) + c for a in np.linspace(0, 2 * math.pi, segments, endpoint=False)]
        ring_t = [R @ np.array([math.cos(a) * rt, height / 2, -math.sin(a) * rt]) + c for a in np.linspace(0, 2 * math.pi, segments, endpoint=False)]
        circ = 2 * math.pi * max(radius, rt)
        for i in range(segments):
            j = (i + 1) % segments
            u0, u1 = i / segments * circ / tile, (i + 1) / segments * circ / tile
            p.add_face([ring_b[i], ring_b[j], ring_t[j], ring_t[i]], [(u0, 0), (u1, 0), (u1, height / tile), (u0, height / tile)])
        if caps:
            up = R @ np.array([0, 1.0, 0])
            p.add_face(ring_t, box_uv(ring_t, up, tile))
            p.add_face(ring_b[::-1], box_uv(ring_b[::-1], -up, tile))

    def torus(self, mat, radius, tube, center, rot=(0, 0, 0), seg=48, tseg=8):
        """Ring in the xy plane (facing +z) before rotation."""
        R = rot_matrix(*rot)
        c = np.asarray(center, dtype=np.float64)
        p = self.part(mat)
        pts = [[None] * tseg for _ in range(seg)]
        for i in range(seg):
            a = 2 * math.pi * i / seg
            for j in range(tseg):
                b = 2 * math.pi * j / tseg
                r = radius + tube * math.cos(b)
                pts[i][j] = R @ np.array([r * math.cos(a), r * math.sin(a), tube * math.sin(b)]) + c
        for i in range(seg):
            for j in range(tseg):
                i2, j2 = (i + 1) % seg, (j + 1) % tseg
                p.add_face([pts[i][j], pts[i2][j], pts[i2][j2], pts[i][j2]], [(i / seg, j / tseg), ((i + 1) / seg, j / tseg), ((i + 1) / seg, (j + 1) / tseg), (i / seg, (j + 1) / tseg)])

    # ---- Blender objects
    def objects(self, collection, prefix="", merge=False):
        out = []
        for mat, p in self.parts.items():
            if not p.faces:
                continue
            obj = make_mesh_object(prefix + mat, p, mat, collection, merge, .6 if self.groups.get(mat) == "ceiling" else 1.0)
            obj["lm_group"] = self.groups.get(mat, "")
            out.append(obj)
        return out


def make_mesh_object(name, part, mat_name, collection, merge=False, lm_factor=1.0):
    me = bpy.data.meshes.new(name)
    verts = to_blender(np.array(part.verts))
    me.from_pydata(verts.tolist(), [], [list(f) for f in part.faces])
    uv = me.uv_layers.new(name="UV0")
    flat = [t for face in part.uvs for t in face]
    uv.data.foreach_set("uv", np.array(flat, dtype=np.float32).ravel())
    mat = bpy.data.materials.get(mat_name)
    if mat:
        me.materials.append(mat)
    custom = any(n is not None for n in part.normals)
    if custom:                     # per-corner normals ride along as an attribute (welding below keeps the corners), set at the end
        cn = np.zeros((sum(len(f) for f in part.faces), 3), np.float32)
        i = 0
        for f, nr in zip(part.faces, part.normals):
            if nr is not None:
                cn[i:i + len(f)] = to_blender(np.array(nr))
            i += len(f)
        ca = me.attributes.new("cn", "FLOAT_VECTOR", "CORNER")
        ca.data.foreach_set("vector", cn.ravel())
    me.validate(clean_customdata=False)
    attr = me.attributes.new("lm_scale", "FLOAT", "FACE")
    attr.data.foreach_set("value", (np.array(part.lm, np.float32) * lm_factor) if len(part.lm) == len(me.polygons) else np.full(len(me.polygons), lm_factor, np.float32))
    if merge:                      # weld coincident corners (bevels and smooth shading need connected faces; UVs stay per corner)
        bm = bmesh.new()
        bm.from_mesh(me)
        dens = np.array(part.lm, np.float32) * lm_factor
        bm.faces.ensure_lookup_table()
        if merge == "density" and len(dens) == len(bm.faces):     # only between faces of the same lightmap density (scale_uv_islands)
            groups = [list({v for i in np.nonzero(dens == k)[0] for v in bm.faces[int(i)].verts}) for k in np.unique(dens)]
            for vs in groups:
                bmesh.ops.remove_doubles(bm, verts=[v for v in vs if v.is_valid], dist=1e-5)
        else:
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bm.to_mesh(me)
        bm.free()
    if custom:
        set_corner_normals(me)
    obj = bpy.data.objects.new(name, me)
    collection.objects.link(obj)
    return obj


def set_corner_normals(me):
    """Custom split normals from the `cn` corner attribute (zero = the polygon's flat normal), then drop the attribute."""
    nl = len(me.loops)
    cn = np.zeros(nl * 3, np.float32)
    me.attributes["cn"].data.foreach_get("vector", cn)
    cn = cn.reshape(nl, 3)
    pn = np.zeros(len(me.polygons) * 3, np.float32)
    me.polygons.foreach_get("normal", pn)
    pn = pn.reshape(-1, 3)
    li = np.zeros(nl, np.int64)
    for p in me.polygons:
        li[p.loop_start:p.loop_start + p.loop_total] = p.index
    flat = np.linalg.norm(cn, axis=1) < .5
    cn[flat] = pn[li[flat]]
    cn /= np.linalg.norm(cn, axis=1, keepdims=True) + 1e-9
    me.attributes.remove(me.attributes["cn"])
    me.shade_smooth()
    me.normals_split_custom_set(cn.tolist())


# ------------------------------------------------------------------------------------------------ images (numpy, rows top-down, sRGB-encoded values for colour maps)
def load_image(path):
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, img.channels)[::-1]
    bpy.data.images.remove(img)
    if a.shape[2] == 4:
        a = a[..., :3]
    return a


def resize(a, w, h=None):
    h = h or w
    img = bpy.data.images.new("_rs", a.shape[1], a.shape[0], alpha=True, float_buffer=True)
    rgba = np.concatenate([a, np.ones(a.shape[:2] + (4 - a.shape[2],), np.float32)], 2) if a.shape[2] < 4 else a
    img.pixels.foreach_set(rgba[::-1].ravel().astype(np.float32))
    img.scale(w, h)
    out = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1][..., :a.shape[2]]
    bpy.data.images.remove(img)
    return out


def save_image(a, path, quality=85, fmt=None):
    """Save an HxWx3 array (values already in the file's encoding, 0..1) as JPEG / WEBP / PNG."""
    fmt = fmt or {".jpg": "JPEG", ".webp": "WEBP", ".png": "PNG"}[os.path.splitext(path)[1].lower()]
    h, w = a.shape[:2]
    img = bpy.data.images.new("_save", w, h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    rgba = np.concatenate([np.clip(a[..., :3], 0, 1), np.ones((h, w, 1), np.float32)], 2)
    img.pixels.foreach_set(rgba[::-1].ravel().astype(np.float32))
    img.file_format = fmt
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(filepath=path, quality=quality)
    bpy.data.images.remove(img)
    return os.path.getsize(path)


def srgb_to_linear(c):
    c = np.clip(c, 0, None)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def luminance(a):
    return a[..., 0] * 0.2126 + a[..., 1] * 0.7152 + a[..., 2] * 0.0722


def box_blur(a, r, passes=3, wrap=True):
    """Separable box blur (approximates a gaussian after 3 passes); wraps for tileable textures."""
    if r < 1:
        return a
    out = a.astype(np.float32)
    for _ in range(passes):
        for axis in (0, 1):
            if wrap:
                acc = np.zeros_like(out)
                for k in range(-r, r + 1):
                    acc += np.roll(out, k, axis=axis)
                out = acc / (2 * r + 1)
            else:
                pad = [(0, 0)] * out.ndim
                pad[axis] = (r, r)
                p = np.pad(out, pad, mode="edge")
                c = np.cumsum(p, axis=axis, dtype=np.float64)
                c = np.concatenate([np.zeros_like(np.take(c, [0], axis=axis)), c], axis=axis)
                n = out.shape[axis]
                out = ((np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis) - np.take(c, np.arange(0, n), axis=axis)) / (2 * r + 1)).astype(np.float32)
    return out


def value_noise(size, cells, seed, wrap=True):
    """Tileable smooth value noise in 0..1 (size x size), `cells` lattice cells across."""
    rng = np.random.default_rng(seed)
    g = rng.random((cells, cells)).astype(np.float32)
    t = np.linspace(0, cells, size, endpoint=False, dtype=np.float32)
    i0 = np.floor(t).astype(int)
    f = t - i0
    f = f * f * (3 - 2 * f)
    i1 = (i0 + 1) % cells
    a = g[np.ix_(i0, i0)]; b = g[np.ix_(i0, i1)]; c = g[np.ix_(i1, i0)]; d = g[np.ix_(i1, i1)]
    fx = f[None, :]; fy = f[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(size, cells, seed, octaves=4, gain=0.5):
    out = np.zeros((size, size), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += value_noise(size, cells * (2 ** o), seed + o * 17) * amp
        tot += amp
        amp *= gain
    return out / tot


def normal_from_height(hgt, strength=2.0):
    gy, gx = np.gradient(hgt.astype(np.float32))
    n = np.stack([-gx * strength, gy * strength, np.ones_like(hgt)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5          # OpenGL convention (+y up)


def blend_normals(base, detail):
    """Whiteout blend of two tangent-space normal maps stored 0..1."""
    a = base * 2 - 1
    b = detail * 2 - 1
    n = np.stack([a[..., 0] + b[..., 0], a[..., 1] + b[..., 1], a[..., 2] * b[..., 2]], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def soften_normal(nrm, k):
    """Scale a tangent-space normal map's slopes by k (k < 1 = flatter)."""
    a = nrm * 2 - 1
    a[..., :2] *= k
    a /= np.linalg.norm(a, axis=-1, keepdims=True)
    return a * 0.5 + 0.5


# ------------------------------------------------------------------------------------------------ Cycles materials (for the bake: the albedo matters for the bounce light)
def principled(name, color=(0.8, 0.8, 0.8), rough=0.6, metal=0.0, albedo=None, normal=None, emission=None, emission_strength=0.0, normal_strength=0.6):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    if emission is not None:
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = (*emission, 1)
        em.inputs["Strength"].default_value = emission_strength
        if albedo:
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = bpy.data.images.load(albedo, check_existing=True)
            uvn = nt.nodes.new("ShaderNodeUVMap"); uvn.uv_map = "UV0"
            nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
            nt.links.new(tex.outputs["Color"], em.inputs["Color"])
        nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
        return mat
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    uvn = nt.nodes.new("ShaderNodeUVMap"); uvn.uv_map = "UV0"
    if albedo:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(albedo, check_existing=True)
        tex.image.colorspace_settings.name = "sRGB"
        nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        nt.links.new(tex.outputs["Color"], mix.inputs[6])
        mix.inputs[7].default_value = (*color, 1)
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    if normal:
        nt_ = nt.nodes.new("ShaderNodeTexImage")
        nt_.image = bpy.data.images.load(normal, check_existing=True)
        nt_.image.colorspace_settings.name = "Non-Color"
        nt.links.new(uvn.outputs["UV"], nt_.inputs["Vector"])
        nm = nt.nodes.new("ShaderNodeNormalMap"); nm.uv_map = "UV0"; nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(nt_.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


# ------------------------------------------------------------------------------------------------ lightmap UV islands
def scale_uv_islands(obj, uv_name, face_factor):
    """Scale the lightmap UV islands of faces whose factor != 1 around each island's centre (texel-density control: the ceiling and
    hidden faces get fewer texels). `face_factor`: per-polygon factor array."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv = bm.loops.layers.uv[uv_name]
    bm.faces.ensure_lookup_table()
    parent = list(range(len(bm.faces)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def key(l):
        u = l[uv].uv
        return (round(u.x, 6), round(u.y, 6))

    for e in bm.edges:
        fs = e.link_faces
        if len(fs) < 2:
            continue
        for a in range(len(fs)):
            for b in range(a + 1, len(fs)):
                fa, fb = fs[a], fs[b]
                la = [l for l in fa.loops if l.vert in e.verts]
                lb = [l for l in fb.loops if l.vert in e.verts]
                if len(la) == 2 and len(lb) == 2:
                    ka = {l.vert.index: key(l) for l in la}
                    kb = {l.vert.index: key(l) for l in lb}
                    if ka == kb:
                        parent[find(fa.index)] = find(fb.index)
    # phase 12: a bevelled primitive unwraps as islands that mix its faces and their bevel strips; the island takes the factor of its
    # largest face (the strips follow the face they round)
    groups = {}
    for f in bm.faces:
        groups.setdefault(find(f.index), []).append(f)
    islands = {}
    for root, faces in groups.items():
        big = max(faces, key=lambda f: f.calc_area())
        if face_factor[big.index] != 1:
            islands[root] = faces
    for faces in islands.values():
        k = face_factor[max(faces, key=lambda f: f.calc_area()).index]
        us = np.array([[l[uv].uv.x, l[uv].uv.y] for f in faces for l in f.loops])
        c = (us.min(0) + us.max(0)) / 2
        for f in faces:
            for l in f.loops:
                l[uv].uv.x = c[0] + (l[uv].uv.x - c[0]) * k
                l[uv].uv.y = c[1] + (l[uv].uv.y - c[1]) * k
    bm.to_mesh(obj.data)
    bm.free()
    return len(islands)


def hand_wobble(part, amp=.004, wavelength=1.1, max_edge=.3, seed=0, floor_y=0.0, vertical=.5, pins=(), pin_tol=.015, axes=(1, 1, 1),
                calm=(), calm_near=.1, calm_far=.25):
    """Phase 16: a hand-drawn wobble on long straight edges. Edges longer than `max_edge` get extra vertices (shared edges stay welded:
    the new points are shared too), then every vertex moves by one smooth 3D field of `amp` metres (a few sines of `wavelength` and
    longer, a fixed seed): the same field everywhere, so parts that touch keep touching and coincident corners stay together. Vertical
    motion is `vertical` x the horizontal one and fades out at the floor (no furniture lifts off it). Colliders and anchors are not
    geometry and do not move. `pins`: planes ((axis, value), e.g. the room's walls and ceiling) that what touches them stays on: within
    `pin_tol` of one, a vertex keeps only the wobble along the plane (the runtime posters, frames and shelves fixed a few millimetres off
    a wall would otherwise be crossed by a wall run that drifted off it). `axes`: a weight per axis (the inside uses (0, 1, 0): horizontal
    members bend up and down, no face moves toward the camera through the labels, cards and covers placed in front of it at runtime).
    `calm`: planes ((axis, value)) near which the wobble fades out (none within `calm_near`, full from `calm_far`): the walls, where the
    wall runs, ledges, frames and racks carry the runtime covers, posters and cards."""
    if not part.faces:
        return 0
    V = [np.asarray(v, dtype=np.float64) for v in part.verts]
    cache = {}
    new_faces, new_uvs, new_normals = [], [], []
    added = 0
    for f, uv, nr in zip(part.faces, part.uvs, part.normals):
        loop, luv, lnr = [], [], []
        n = len(f)
        for i in range(n):
            a, b = f[i], f[(i + 1) % n]
            loop.append(a); luv.append(uv[i])
            if nr is not None:
                lnr.append(nr[i])
            length = float(np.linalg.norm(V[b] - V[a]))
            cuts = int(math.ceil(length / max_edge)) - 1 if max_edge > 0 else 0
            if cuts <= 0:
                continue
            key = (min(a, b), max(a, b))
            if key not in cache:
                lo, hi = V[key[0]], V[key[1]]
                ids = []
                for k in range(1, cuts + 1):
                    V.append(lo + (hi - lo) * (k / (cuts + 1)))
                    ids.append(len(V) - 1)
                cache[key] = ids
                added += cuts
            ids = cache[key] if a == key[0] else cache[key][::-1]
            for k, vid in enumerate(ids):
                t = (k + 1) / (cuts + 1)
                loop.append(vid)
                luv.append(tuple(float(x) for x in (np.asarray(uv[i]) * (1 - t) + np.asarray(uv[(i + 1) % n]) * t)))
                if nr is not None:
                    m = np.asarray(nr[i]) * (1 - t) + np.asarray(nr[(i + 1) % n]) * t
                    lnr.append(tuple(float(x) for x in m / (np.linalg.norm(m) or 1)))
        new_faces.append(tuple(loop)); new_uvs.append(luv); new_normals.append(lnr if nr is not None else None)
    rng = np.random.default_rng(seed)
    P = np.array(V)
    D = np.zeros_like(P)
    for c in range(3):
        for _ in range(3):
            d = rng.normal(size=3); d /= np.linalg.norm(d)
            lam = wavelength * (1 + .7 * rng.random())
            D[:, c] += np.sin(P @ d * (2 * math.pi / lam) + rng.random() * 2 * math.pi)
    D *= amp / 1.7
    lift = np.clip((P[:, 1] - floor_y) / .06, 0, 1)
    D[:, 1] *= vertical * lift * lift * (3 - 2 * lift)
    for axis, value in pins:
        D[np.abs(P[:, axis] - value) < pin_tol, axis] = 0
    D *= np.asarray(axes, dtype=np.float64)
    if calm:
        dist = np.min(np.stack([np.abs(P[:, axis] - value) for axis, value in calm]), axis=0)
        k = np.clip((dist - calm_near) / (calm_far - calm_near), 0, 1)
        D *= (k * k * (3 - 2 * k))[:, None]
    P = P + D
    part.verts = [tuple(map(float, p)) for p in P]
    part.faces, part.uvs, part.normals = new_faces, new_uvs, new_normals
    return added
