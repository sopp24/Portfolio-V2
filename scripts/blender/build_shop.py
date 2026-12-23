"""SIDE A RECORDS: builds the static shop in Blender, bakes its lighting into a lightmap atlas and exports it for the site.

    <venv>/bin/python scripts/blender/build_shop.py [--stage all|textures|paint|preview] [--lightmap 2048] [--samples 160]

See scripts/blender/README.md (venv, one-command build with `npm run bake:shop`). Inputs: scripts/blender/.cache/layout.json
(node scripts/blender/export_layout.mjs) and the Poly Haven textures (python3 scripts/blender/fetch_textures.py). Outputs in assets/shop/:
shop.glb (geometry, anchors, colliders; compressed by gltfpack in the npm script), lightmap-2k.webp / lightmap-1k.webp, tex/*.webp,
shop.json (materials, lightmap scale, anchors, colliders) and CREDITS.md. Deterministic: fixed seeds, no time-dependent input.
"""
import argparse
import json
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

import shoplib as S  # noqa: E402
import exterior as EXT  # noqa: E402
import paint as PAINT  # noqa: E402
import brush as BRUSH  # noqa: E402
import volume as VOL  # noqa: E402
import paint_light as PLIGHT  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
CACHE = os.path.join(HERE, ".cache")
OUT = os.path.join(ROOT, "assets", "shop")
TEX = os.path.join(OUT, "tex")
PH = os.path.join(CACHE, "polyhaven")

ap = argparse.ArgumentParser()
ap.add_argument("--stage", default="all")
ap.add_argument("--lightmap", type=int, default=2048)
ap.add_argument("--samples", type=int, default=96)        # the shipped bake
ap.add_argument("--lightmap-ext", type=int, default=0)    # exterior atlas size (default: half the interior one)
ap.add_argument("--volume-samples", type=int, default=0)  # light-volume bake samples (default: 2/3 of --samples)
ap.add_argument("--preview", default="")          # comma list of preview views to render after building the scene
ap.add_argument("--preview-samples", type=int, default=48)
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:])

L = json.load(open(os.path.join(CACHE, "layout.json")))
ROOM, CRATE, ISL, PLAN = L["ROOM"], L["CRATE"], L["ISLAND"], L["PLAN"]
H = ROOM["height"]
LOG = []


def log(*a):
    msg = " ".join(str(x) for x in a)
    LOG.append(msg)
    print("[shop]", msg, flush=True)


def ph(asset, key):
    info = json.load(open(os.path.join(PH, asset, "info.json")))
    return os.path.join(PH, asset, os.path.basename(info["files"][key]))


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# =================================================================================================== 1. textures
# Phase 14 ("a real hand-painted film, in 3D"): the palette pass. After painting, each albedo is pulled toward a summer-film palette:
# (hue shift in degrees, saturation x, value x, warm/cool drift). The phase-13 wood read saturated orange (hue 24, saturation .85) and
# muddy under the warm light; painted backgrounds use warm ochre timber, cream plaster, natural greens, small red / teal accents. The
# drift paints broad warmer / cooler patches inside a surface (a gouache wash is never one flat colour).
PALETTE = {
    "wood": (8, .62, 1.16, .07), "wood-dark": (8, .7, 1.12, .06), "leather": (4, .72, 1.05, .05), "cardboard": (3, .8, 1.04, .05),
    "plaster": (5, .66, 1.04, .06), "ceiling": (3, .78, 1.0, .05), "pegboard": (5, .66, 1.02, .05), "floor": (3, .8, 1.02, .05),
    "rug": (0, .9, 1.04, .04), "stack": (0, .9, 1.0, .03), "spines": (0, .92, 1.0, .0),
    "x-brick": (3, .82, .98, .06), "x-pave": (0, 1.0, 1.0, .05), "x-facades": (0, 1.08, 1.03, .05), "x-paint": (0, 1.05, 1.0, .03),
    "x-awning": (0, 1.05, 1.02, .0), "street": (-4, .9, 1.02, .04),
}


def _rgb2hsv(a):
    mx, mn = a.max(-1), a.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    nz = d > 1e-6
    hr = np.where(mx == r, ((g - b) / np.maximum(d, 1e-6)) % 6, 0)
    hg = np.where(mx == g, (b - r) / np.maximum(d, 1e-6) + 2, 0)
    hb = np.where(mx == b, (r - g) / np.maximum(d, 1e-6) + 4, 0)
    h = np.where(nz, np.where(mx == r, hr, np.where(mx == g, hg, hb)), 0) / 6
    sat = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    return h, sat, mx


def _hsv2rgb(h, sat, v):
    i = np.floor(h * 6).astype(int) % 6
    f = h * 6 - np.floor(h * 6)
    p, q, t = v * (1 - sat), v * (1 - f * sat), v * (1 - (1 - f) * sat)
    choices = [np.stack(c, -1) for c in ((v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q))]
    out = np.zeros(h.shape + (3,), np.float32)
    for k in range(6):
        out = np.where((i == k)[..., None], choices[k], out)
    return out


def palette(name, a):
    """The phase-14 palette pass on an sRGB albedo (float 0..1 or 0..255): see PALETTE."""
    if name not in PALETTE or a.ndim != 3 or a.shape[2] < 3:
        return a
    dh, ks, kv, drift = PALETTE[name]
    scale = 255.0 if a.max() > 1.5 else 1.0
    x = np.clip(a[..., :3].astype(np.float32) / scale, 0, 1)
    h, sat, v = _rgb2hsv(x)
    h = (h + dh / 360.0) % 1.0
    y = _hsv2rgb(h, np.clip(sat * ks, 0, 1), np.clip(v * kv, 0, 1))
    if drift:
        n = S.fbm(max(a.shape[0], a.shape[1]), 3, 4000 + sum(map(ord, name)), 3)[:a.shape[0], :a.shape[1]]
        w = (n - .5) * 2 * drift
        y = y * (1 + w[..., None] * np.array([1.0, .25, -1.0], np.float32))
    out = np.clip(y, 0, 1) * scale
    return out if a.shape[2] == 3 else np.concatenate([out, a[..., 3:]], -1)


def _streaks(h, w, seed, along=96, across=2):
    """Long soft brush streaks along x (0..1, mean ~.5): noise stretched along the grain."""
    rng = np.random.default_rng(seed)
    n = rng.random((h, max(4, -(-w // along)))).astype(np.float32)
    a = np.repeat(n, along, 1)[:, :w]
    a = np.roll(a, int(rng.integers(0, along)), 1)
    for ax, r in ((1, along // 2), (0, across)):
        acc = a.copy()
        for k in range(1, r + 1):
            acc += np.roll(a, k, ax) + np.roll(a, -k, ax)
        a = acc / (2 * r + 1)
    return (a - a.min()) / (np.ptp(a) + 1e-6)


def painted_boards(srgb, *, boards=8, seed=0, gap=4.0, dark=.5, joints=.6, streak=.1, checks=0):
    """Phase 13: boards drawn over a painted wood texture (sRGB, grain along x, tiles in both directions). Gaps between boards are hand-
    drawn darker lines of varying width and pressure (with a lighter lip on one side, the painted bevel), each board gets its own tone and
    hue, some boards an end joint; long brush streaks run along the grain; `checks` thin dry cracks for the heavy timber."""
    a = np.clip(srgb.astype(np.float32), 0, 1).copy()
    h, w = a.shape[:2]
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    widths = rng.uniform(.75, 1.25, boards)
    edges = np.cumsum(widths) / widths.sum() * h                     # the board boundaries (the last one = h = 0: tiles)
    wob = (S.fbm(w, 6, seed + 1, 3)[0] - .5) * 3.0                   # the hand's wobble along a gap (px), one row of a noise field
    pres = .55 + .45 * S.fbm(w, 9, seed + 2, 3)[1]                    # brush pressure along a gap
    wid = gap * (.7 + .6 * S.fbm(w, 5, seed + 3, 2)[2])               # gap width along x
    yb = (yy - wob[None, :]) % h
    board = np.searchsorted(edges, yb, side="right") % boards
    line = np.zeros((h, w), np.float32); lip = np.zeros((h, w), np.float32)
    for k, e in enumerate(edges):
        d = (yb - (e % h) + h / 2) % h - h / 2                         # signed distance to this gap (px), wraps
        p = np.roll(pres, int(k * 97))[None, :]
        line = np.maximum(line, _sm(wid[None, :] * .5 + 1.2, wid[None, :] * .5 - .6, np.abs(d)) * p)
        lip = np.maximum(lip, _sm(wid[None, :] * .5 + 4, wid[None, :] * .5 + 1, d) * (d > 0) * p)
    # end joints: a short vertical gap across a board, at a random x per board
    for b in range(boards):
        if rng.random() > joints:
            continue
        jx = rng.uniform(0, w)
        lo, hi = (edges[b - 1] % h if b else 0.0), edges[b] % h or h
        dx = np.abs((xx - jx + w / 2) % w - w / 2)
        inb = (yb >= lo) & (yb < hi)
        line = np.maximum(line, _sm(gap * .6 + 1, gap * .6 - .5, dx) * inb * .85)
    tone = rng.uniform(-1, 1, boards).astype(np.float32)
    hue = rng.uniform(-1, 1, boards).astype(np.float32)
    a *= (1 + .13 * tone[board])[..., None] * (1 + .035 * hue[board][..., None] * np.array([1.0, .2, -1.0], np.float32))
    st = _streaks(h, w, seed + 4) - .5
    st2 = _streaks(h, w, seed + 5, along=40, across=1) - .5
    a *= (1 + streak * (st + .6 * st2))[..., None]
    if checks:
        for _ in range(checks):                                        # dry cracks: thin, tapered, along the grain
            cx, cy, ln = rng.uniform(0, w), rng.uniform(0, h), rng.uniform(.08, .22) * w
            t = np.clip(((xx - cx) % w) / ln, 0, 1) * (((xx - cx) % w) < ln)
            taper = np.sin(np.pi * t)
            dy = np.abs((yy - cy - 3 * np.sin(t * 5) + h / 2) % h - h / 2)
            line = np.maximum(line, _sm(1.4 * taper + .3, .2, dy) * taper * .7)
    shade = np.array([.62, .58, .66], np.float32)                     # the gap: the wood's colour, darker and a little cooler
    a = a * (1 - dark * line[..., None] * (1 - shade)) * (1 - dark * .6 * line)[..., None]
    a = a * (1 + .1 * lip)[..., None]
    return np.clip(a, 0, 1)


def _sm(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# Phase 16: the shipped textures are WebP (every target browser decodes it, like the lightmaps; ~35 % smaller than the JPEGs at the same
# fidelity). WEBP_Q: per file, the lowest WebP quality whose PSNR against the painted array matched the former JPEG's, floored at 80 (below
# it WebP smooths the brushwork) and capped at 90. Files not listed: former JPEG quality + 4, in 80..90.
TEX_EXT = "webp"
WEBP_Q = {"cardboard": 86, "ceiling": 82, "floor": 86, "floor-512": 82, "floor-n": 82, "floor-r": 90, "leather": 90, "leather-512": 86,
          "leather-n": 90, "pegboard": 86, "plaster": 90, "plaster-512": 86, "plaster-n": 80, "rug": 82, "rug-512": 80, "rug-n": 86,
          "spines": 82, "stack": 86, "street": 90, "wood": 90, "wood-512": 82, "wood-dark": 90, "wood-dark-512": 86, "wood-n": 90,
          "x-asphalt": 90, "x-awning": 82, "x-bark": 90, "x-bark-n": 82, "x-brick": 90, "x-brick-512": 86, "x-brick-n": 86, "x-facades": 82,
          "x-facades-512": 80, "x-leaves": 82, "x-paint": 90, "x-pave": 86, "x-pave-512": 80, "x-pave-n": 86, "x-stone": 90}


def webp_q(name, jpeg_q):
    return WEBP_Q.get(name, min(90, max(80, jpeg_q + 4)))


def low_list():
    suffix = "-512." + TEX_EXT
    return sorted(f[:-len(suffix)] for f in os.listdir(TEX) if f.endswith(suffix))


# Phase 16: the interior's textures are not on the street view's critical path: the first frame uses 128 px placeholders packed in one
# sheet (tex/interior-ph.webp, one request), the full maps are loaded right after and swapped in (src/scene/shop.js). PLACEHOLDERS holds
# the 128 px versions made by save(); write_placeholders() packs them (8 per row) and placeholder_manifest() describes the sheet.
INTERIOR_TEXTURES = ("plaster", "floor", "ceiling", "wood", "wood-dark", "leather", "rug", "cardboard", "pegboard", "spines", "stack", "street")
PLACEHOLDERS = {}
PH_SIZE, PH_COLS = 128, 6


def write_placeholders():
    names = [n for n in INTERIOR_TEXTURES if n in PLACEHOLDERS]
    if not names:
        return 0
    rows = (len(names) + PH_COLS - 1) // PH_COLS
    sheet = np.zeros((rows * PH_SIZE, PH_COLS * PH_SIZE, 3), np.float32)
    for i, n in enumerate(names):
        r, c = divmod(i, PH_COLS)
        sheet[r * PH_SIZE:(r + 1) * PH_SIZE, c * PH_SIZE:(c + 1) * PH_SIZE] = PLACEHOLDERS[n]
    json.dump(names, open(os.path.join(CACHE, "interior-ph.json"), "w"))
    return S.save_image(sheet, os.path.join(TEX, "interior-ph." + TEX_EXT), 82)


def placeholder_manifest():
    path = os.path.join(CACHE, "interior-ph.json")
    if not os.path.exists(path):
        return {}
    return {"placeholder": {"file": "interior-ph." + TEX_EXT, "size": PH_SIZE, "cols": PH_COLS, "names": json.load(open(path))}}


def make_textures():
    """Compose the shipped textures (assets/shop/tex/). Albedo maps are sRGB WebP (phase 16; JPEG before), normal maps OpenGL convention."""
    os.makedirs(TEX, exist_ok=True)
    rng = np.random.default_rng(7)
    sizes = {}

    def save(name, a, q=84, low=True, post=None):
        # (phase 16: written as WebP, `q` is the former JPEG quality; WEBP_Q holds the WebP quality matched per file, see below)
        a = PAINT.apply(name, a)          # phase 8: every albedo is painted (paint.py), normal maps keep only their broad relief
        a = BRUSH.apply(name, a)          # phase 15: then repainted stroke by stroke (brush.py)
        if post is not None:
            a = post(a)                   # phase 13: drawn over the painting (plank gaps, brush streaks: they must stay crisp)
        a = palette(name, a)              # phase 14: the summer-film palette (see PALETTE)
        if name in BRUSH.SAVE_SIZE and max(a.shape[:2]) > BRUSH.SAVE_SIZE[name]:     # phase 15: broad strokes keep at a lower resolution
            k = BRUSH.SAVE_SIZE[name] / max(a.shape[:2])
            a = S.resize(a, int(round(a.shape[1] * k)), int(round(a.shape[0] * k)))
        if os.environ.get("TEX_DUMP"):     # (the final arrays, for format / quality comparisons)
            os.makedirs(os.environ["TEX_DUMP"], exist_ok=True); np.save(os.path.join(os.environ["TEX_DUMP"], name + ".npy"), a.astype(np.float16))
        sizes[name] = S.save_image(a, os.path.join(TEX, name + "." + TEX_EXT), webp_q(name, q))
        if name in INTERIOR_TEXTURES:
            PLACEHOLDERS[name] = S.resize(a, PH_SIZE, PH_SIZE)
        if low and max(a.shape[:2]) > 512:   # the low tier loads the 512 px versions (wide ones too: phase 14)
            # (phase 15: a lower JPEG quality for the low tier: its phones have no painting filter, the brush strokes carry the look)
            sizes[name + "-512"] = S.save_image(S.resize(a, 512, int(512 * a.shape[0] / a.shape[1])), os.path.join(TEX, name + "-512." + TEX_EXT), webp_q(name + "-512", q - 10))

    # ---- walls: warm grey-beige plaster with a large-scale patina
    d = S.load_image(ph("plastered_wall", "Diffuse"))
    lum = S.luminance(S.srgb_to_linear(d)); lum /= lum.mean()
    patina = S.fbm(1024, 3, 11, 4)
    base = S.srgb_to_linear(np.array([0.8, 0.7, 0.54]))           # phase 12: a warm ochre-cream plaster (a painted background's wall, not grey)
    lin = base[None, None, :] * (lum ** 0.85)[..., None] * (0.78 + 0.42 * patina)[..., None]
    save("plaster", S.linear_to_srgb(lin))
    n = S.load_image(ph("plastered_wall", "nor_gl"))
    save("plaster-n", S.resize(S.soften_normal(n, .8), 512), 90, low=False)

    # ---- floor: encaustic cement tiles, 2 x 2 tiles per texture repeat (original circle motif over a cement base)
    N, T = 1024, 512
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    u = (xx % T) / T - .5; v = (yy % T) / T - .5
    aa = 3.5 / T                                                   # phase 11: a soft, painted edge (was 1.5 px)
    d0 = np.sqrt(u * u + v * v)
    dc = np.sqrt((np.abs(u) - .5) ** 2 + (np.abs(v) - .5) ** 2)

    def band(dist, r, w):
        return smooth(w + aa, w - aa, np.abs(dist - r))

    def disc(dist, r):
        return smooth(r + aa, r - aa, dist)
    ink = np.maximum(band(d0, .29, .052), disc(d0, .07))           # the "target": a ring and a dot
    ink2 = np.maximum(band(dc, .215, .038), disc(dc, .085))         # quarter rings at the corners (full circles across four tiles)
    edge = np.minimum(np.abs(np.abs(u) - .5), np.abs(np.abs(v) - .5))
    grout = smooth(2.2 / T, .8 / T, edge)
    cement = S.load_image(ph("plastered_wall_04", "Diffuse"))
    cl = S.luminance(S.srgb_to_linear(cement)); cl = (cl - cl.mean()) / (cl.std() + 1e-6)
    wear = S.fbm(N, 6, 23, 4)
    # phase 11 (painted background): the motif no longer dominates the room: a dusty rose-brown ink close in value to the warm cement,
    # worn through where feet pass, each tile a slightly different hand-mixed tone, less photographic grain
    c_base = S.srgb_to_linear(np.array([0.74, 0.68, 0.58]))
    c_ink = S.srgb_to_linear(np.array([0.57, 0.46, 0.41]))
    c_ink2 = S.srgb_to_linear(np.array([0.66, 0.6, 0.52]))
    c_grout = S.srgb_to_linear(np.array([0.6, 0.56, 0.5]))
    tj = np.random.default_rng(31).random((N // T, N // T, 3)).astype(np.float32) - .5
    tone = (1 + np.array([.05, .035, .02], np.float32) * tj[(yy // T).astype(int), (xx // T).astype(int)] * 2)
    ink_w = ink * (1 - .5 * smooth(.45, .8, wear))                   # worn ink where feet pass
    col = c_base[None, None] * (1 - ink_w[..., None]) + c_ink[None, None] * ink_w[..., None]
    col = col * (1 - ink2[..., None] * (1 - .35 * smooth(.5, .85, wear))[..., None]) + c_ink2[None, None] * (ink2 * (1 - .35 * smooth(.5, .85, wear)))[..., None]
    col = col * (1 + .045 * np.clip(cl, -2.5, 2.5))[..., None] * tone
    col = col * (1 - grout[..., None]) + c_grout[None, None] * grout[..., None]
    save("floor", S.linear_to_srgb(col), 86)
    r = S.load_image(ph("smooth_concrete_floor", "Rough"))[..., 0]
    rr = .48 + .24 * (r - r.min()) / (np.ptp(r) + 1e-6)          # phase 11: a matt painted floor (only a faint sheen)
    rr = rr * (1 - grout) + .85 * grout
    save("floor-r", np.repeat(S.resize(rr[..., None], 512)[..., :1], 3, 2), 88, low=False)
    hgt = -grout * 1.0
    nrm = S.normal_from_height(S.box_blur(hgt, 1, 1), 3.0)
    det = S.soften_normal(S.load_image(ph("plastered_wall_04", "nor_gl")), .35)
    save("floor-n", S.resize(S.blend_normals(nrm, det), 512), 90, low=False)

    # ---- ceiling: 0.6 m mineral-fibre tiles in a white T-bar grid (one tile per repeat)
    st = S.load_image(ph("white_stucco", "Diffuse"))
    sl = S.luminance(S.srgb_to_linear(st)); sl /= sl.mean()
    tile = S.srgb_to_linear(np.array([0.88, 0.82, 0.7]))[None, None] * (0.93 + 0.07 * sl)[..., None]      # phase 12: warm cream
    M = 1024
    yy, xx = np.mgrid[0:M, 0:M].astype(np.float32)
    e = np.minimum(np.minimum(xx, M - 1 - xx), np.minimum(yy, M - 1 - yy))
    bar = smooth(19, 17, e)
    gap = smooth(23, 21, e) - bar
    col = tile * (1 - bar[..., None]) + S.srgb_to_linear(np.array([0.9, 0.86, 0.78]))[None, None] * bar[..., None]
    col *= (1 - .1 * gap)[..., None]                               # phase 11: a softer grid (painted, not a crisp T-bar)
    save("ceiling", S.resize(S.linear_to_srgb(col), 512), 78, low=False)

    # ---- woods: worn stained wood (crates, stands, counter), dark-stained timber (beams, trims)
    # phase 13: the wood is drawn as a background painter does it: boards with darker painted gaps between them (a lighter lip on one
    # side), each board its own tone, an end joint here and there, and long brush streaks along the grain (drawn over the painted texture,
    # see painted_boards). 1 m per repeat: 8 boards of ~12.5 cm (crates, counter, shelves), 4 wide planks for the dark timber.
    w = S.load_image(ph("wood_table_worn", "Diffuse"))
    wl = S.srgb_to_linear(w) * np.array([1.2, 1.0, .82]) * 1.2      # phase 8: warm honey (painted palette)
    save("wood", S.linear_to_srgb(wl), post=lambda a: painted_boards(a, boards=8, seed=31, gap=14, dark=.62, joints=.7, streak=.16))   # phase 14: wider, darker gaps (they read at mid distance)
    save("wood-n", S.resize(S.load_image(ph("wood_table_worn", "nor_gl")), 512), 90, low=False)
    wd = S.srgb_to_linear(S.load_image(ph("wood_table_001", "Diffuse")))
    wd = np.ascontiguousarray(np.rot90(wd))                      # phase 13: its grain along u, like the boards it covers (was across them)
    g = S.luminance(wd)[..., None]
    wd = (wd * .8 + g * .2) * np.array([1.2, .84, .58])          # phase 8: milk-chocolate timber, not near-black
    save("wood-dark", S.linear_to_srgb(wd), post=lambda a: painted_boards(a, boards=4, seed=32, gap=8, dark=.62, joints=.35, streak=.16, checks=14))

    # ---- leather sofa
    le = S.srgb_to_linear(S.load_image(ph("fabric_leather_02", "Diffuse"))) * .78
    save("leather", S.linear_to_srgb(le))
    save("leather-n", S.resize(S.load_image(ph("fabric_leather_02", "nor_gl")), 512), 90, low=False)

    # ---- rug: an original medallion rug (red field, navy border, cream lines), pile from the carpet normal map
    R = 1024
    yy, xx = np.mgrid[0:R, 0:R].astype(np.float32)
    x = (xx + .5) / R; y = (yy + .5) / R
    red = S.srgb_to_linear(np.array([0.50, 0.12, 0.09])); navy = S.srgb_to_linear(np.array([0.11, 0.13, 0.24]))
    cream = S.srgb_to_linear(np.array([0.80, 0.70, 0.52])); gold = S.srgb_to_linear(np.array([0.70, 0.48, 0.16]))
    abrash = 1 + .1 * (S.fbm(R, 4, 41, 3) - .5)
    col = red[None, None] * abrash[..., None]
    bd = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y))
    border = (bd < .11).astype(np.float32)
    col = col * (1 - border[..., None]) + navy[None, None] * border[..., None]
    for edge_at in (.025, .1, .118):
        line = smooth(.0045, .002, np.abs(bd - edge_at))
        col = col * (1 - line[..., None]) + cream[None, None] * line[..., None]
    # border motif: small diamonds marching round the band
    t = np.where(np.minimum(x, 1 - x) < np.minimum(y, 1 - y), y, x)
    dm = np.abs(((t * 22) % 1) - .5) + np.abs((bd - .062) / .028)
    motif = smooth(.42, .36, dm) * (bd < .1) * (bd > .03)
    col = col * (1 - motif[..., None]) + gold[None, None] * motif[..., None]
    # central medallion and corner spandrels (lozenges)
    cx, cy = x - .5, y - .5
    loz = np.abs(cx) / .28 + np.abs(cy) / .36
    for rad, c in ((1.0, navy), (.82, cream), (.7, red * 1.15), (.45, gold), (.32, navy), (.15, cream)):
        m = smooth(rad + .012, rad - .012, loz)
        col = col * (1 - m[..., None]) + c[None, None] * m[..., None]
    for sx in (-1, 1):
        for sy in (-1, 1):
            q = np.abs(cx - sx * .39) / .1 + np.abs(cy - sy * .39) / .1
            m = smooth(1.02, .98, q) * (bd > .12)
            col = col * (1 - m[..., None]) + navy[None, None] * m[..., None]
    pile = S.fbm(R, 64, 5, 2)
    col *= (.9 + .2 * pile)[..., None]
    save("rug", S.linear_to_srgb(col))
    save("rug-n", S.resize(S.soften_normal(S.load_image(ph("dirty_carpet", "nor_gl")), .7), 512), 90, low=False)

    # ---- cardboard (storage boxes), pegboard (the hero bay behind the boss)
    C = 512
    cb = S.srgb_to_linear(np.array([0.60, 0.46, 0.31]))[None, None] * (0.88 + .22 * S.fbm(C, 6, 3, 4))[..., None]
    flute = .97 + .03 * np.sin(np.arange(C) / C * 2 * math.pi * 90)[None, :, None]
    save("cardboard", S.linear_to_srgb(cb * flute), 80, low=False)
    yy, xx = np.mgrid[0:C, 0:C].astype(np.float32)
    pb = S.srgb_to_linear(np.array([0.70, 0.55, 0.38]))[None, None] * (0.92 + .14 * S.fbm(C, 8, 9, 3))[..., None]
    pitch = C / 16
    hd = np.sqrt(((xx % pitch) - pitch / 2) ** 2 + ((yy % pitch) - pitch / 2) ** 2)
    hole = smooth(4.2, 3.0, hd)
    pb = pb * (1 - .85 * hole[..., None])
    save("pegboard", S.linear_to_srgb(pb), 84, low=False)

    # ---- CD / cassette spines for the cube shelf (two rows of plain spines per cube, original colours, no text)
    sp = np.zeros((C, C, 3), np.float32) + S.srgb_to_linear(np.array([0.08, 0.07, 0.06]))
    pal = [S.srgb_to_linear(np.array(c)) for c in [(.85, .82, .74), (.15, .15, .17), (.72, .18, .14), (.16, .32, .55), (.85, .62, .16), (.22, .45, .3), (.55, .55, .58), (.9, .9, .88), (.45, .2, .4), (.82, .4, .2)]]
    for row, (y0, y1) in enumerate(((int(C * .53), int(C * .94)), (int(C * .07), int(C * .48)))):
        xpos = 6
        while xpos < C - 6:
            wpx = int(rng.integers(9, 15)) if row else int(rng.integers(12, 19))
            if rng.random() < .04:
                xpos += wpx * 2
                continue
            c = pal[int(rng.integers(0, len(pal)))] * (0.8 + 0.4 * rng.random())
            top = y0 + int(rng.integers(0, 10))
            sp[top:y1, xpos:xpos + wpx - 1] = c
            if rng.random() < .7:
                ly = top + int((y1 - top) * (.25 + .4 * rng.random()))
                sp[ly:ly + 18, xpos + 2:xpos + wpx - 3] = np.clip(c * .3 + .55, 0, 1)
            sp[top:y1, xpos + wpx - 1] *= .5
            xpos += wpx
    save("spines", S.linear_to_srgb(sp), 86, low=False)

    # ---- record stacks seen from above (top edges of sleeves in the storage boxes)
    stk = np.zeros((C, C, 3), np.float32)
    ypos = 0
    while ypos < C:
        hpx = int(rng.integers(3, 7))
        c = pal[int(rng.integers(0, len(pal)))] * (0.7 + 0.5 * rng.random())
        stk[ypos:ypos + hpx] = c
        stk[ypos + hpx - 1:ypos + hpx] *= .45
        ypos += hpx
    stk *= (0.9 + 0.2 * S.fbm(C, 8, 77, 2))[..., None]
    save("stack", S.linear_to_srgb(stk), 86, low=False)

    # ---- outside: storefront paint, brick, stone, pavement, asphalt, awning, foliage, bark, the facades across the street, and the
    # view through the back window (exterior.py)
    EXT.make_textures(save, ph)
    sizes["interior-ph"] = write_placeholders()
    # (phase 16: the JPEGs of earlier bakes are replaced by the WebP files; the display sky is written by the full build only)
    for f in os.listdir(TEX):
        if f.endswith(".jpg") and not (f == "sky.jpg" and not os.path.exists(os.path.join(TEX, "sky." + TEX_EXT))):
            os.remove(os.path.join(TEX, f))
    return sizes


# =================================================================================================== 2. scene
def tex(name):
    return os.path.join(TEX, name + "." + TEX_EXT)


# Runtime material table (written to shop.json; world.js / shop.js turn each name into a MeshStandardMaterial). `tile` is already in
# the GLB's UV0 (metres / tile), so every repeat is 1.
MATERIALS = {
    "plaster":    {"map": "plaster", "normalMap": "plaster-n", "roughness": .92, "normalScale": .55, "color": [1, 1, 1], "lightMapGain": 1.05},
    "floor":      {"map": "floor", "normalMap": "floor-n", "roughnessMap": "floor-r", "roughness": 1, "normalScale": .6, "color": [1, 1, 1], "reflective": True},
    "ceiling":    {"map": "ceiling", "roughness": .95, "color": [1, 1, 1], "lightMapGain": .72},
    "wood":       {"map": "wood", "normalMap": "wood-n", "roughness": .62, "normalScale": .5, "color": [1, 1, 1]},
    "wood_dark":  {"map": "wood-dark", "normalMap": "wood-n", "roughness": .5, "normalScale": .45, "color": [1, 1, 1]},
    "leather":    {"map": "leather", "normalMap": "leather-n", "roughness": .48, "normalScale": .7, "color": [1, 1, 1]},
    "rug":        {"map": "rug", "normalMap": "rug-n", "roughness": 1, "normalScale": 1, "color": [1, 1, 1]},
    "cardboard":  {"map": "cardboard", "roughness": .9, "color": [1, 1, 1]},
    "pegboard":   {"map": "pegboard", "roughness": .85, "color": [1, 1, 1]},
    "spines":     {"map": "spines", "roughness": .35, "color": [1, 1, 1]},
    "stack":      {"map": "stack", "roughness": .55, "color": [1, 1, 1]},
    "metal_black": {"roughness": .42, "metalness": .55, "color": [.035, .035, .037]},
    "metal_white": {"roughness": .45, "metalness": .2, "color": [.85, .85, .83]},
    "plastic_beige": {"roughness": .45, "color": [.66, .62, .54]},
    "paper":      {"roughness": .9, "color": [.86, .84, .79]},
    "decor":      {"atlas": "decor", "roughness": .55, "color": [1, 1, 1]},
    "poster":     {"atlas": "poster", "roughness": .7, "color": [1, 1, 1]},
    # unlit / emissive (no lightmap)
    "tube":       {"emissive": [1.0, .93, .82], "intensity": 2.3},      # phase 11: a warm painted glow, not a hard white CG strip
    "lens":       {"emissive": [1.0, .82, .6], "intensity": 3.0},
    "street":     {"emissiveMap": "street", "intensity": 1.35},
    "neon_coral": {"emissive": [1.0, .36, .29], "intensity": 3.2, "neon": True},
    "neon_cyan":  {"emissive": [.1, .84, .91], "intensity": 3.4, "neon": True},
    # outside (exterior.py): lightmapped by the exterior atlas; the facades across the street are pre-shaded and unlit (they cast no shadow)
    **EXT.MATERIALS,
    "x_facades":  {"emissiveMap": "x-facades", "emissive": [.92, .93, 1.0], "intensity": 1.16, "fog": True},   # phase 9: backlit by the low sun (cool; phase 14: lighter, a luminous summer shade)
}
LIT = [k for k, v in MATERIALS.items() if "emissive" not in v and "emissiveMap" not in v]
# the day: the runtime sun of lighting.js (DAY_SUN.direction, the direction the light travels), the sun of the bake
SUN_DIR = np.array(L.get("SUN_DIR", [.50, -.46, -.73]), dtype=np.float64)
SUN_DIR /= np.linalg.norm(SUN_DIR)
SUN_ENERGY = 28.0                   # W/m2: a low sun gives little to the floor (sin 16 deg), so it is strong: its patches are several times the spots
SUN_COLOR = (1.0, .7, .42)          # linear: warm summer late-afternoon gold (~#ffdbad; phase 9b: less orange than #ffb46a)
SKY_TINT = (.62, .66, 1.0)          # the sky's light inside the shop: violet-blue shade (~#6c6fa8 against the warm sun)


def make_materials():
    m = MATERIALS
    for name in LIT:
        d = m[name]
        if name in EXT.BAKE_ALBEDO:
            S.principled(name, color=EXT.BAKE_ALBEDO[name], rough=d.get("roughness", .6))
            continue
        S.principled(name, color=tuple(d.get("color", [1, 1, 1])), rough=d.get("roughness", .6), metal=d.get("metalness", 0),
                     albedo=tex(d["map"]) if "map" in d else None, normal=tex(d["normalMap"]) if "normalMap" in d else None,
                     normal_strength=d.get("normalScale", .6))
    S.principled("x_facades", emission=(1, 1, 1), emission_strength=.7, albedo=tex("x-facades"))
    # covers and posters bake with a mid, slightly warm albedo (their art is painted at runtime: artwork.js)
    for name, c in (("decor", (.42, .34, .3)), ("poster", (.55, .48, .42))):
        S.principled(name, color=c, rough=.6)
    S.principled("tube", emission=(1.0, .93, .82), emission_strength=2.2)      # phase 9: the tubes are a soft fill, the sun leads
    S.principled("lens", emission=(1.0, .82, .6), emission_strength=30)
    S.principled("street", emission=(1, 1, 1), emission_strength=2.6, albedo=tex("street"))
    S.principled("neon_coral", emission=(1.0, .3, .22), emission_strength=40)
    S.principled("neon_cyan", emission=(.1, .84, .95), emission_strength=40)
    S.principled("proxy", color=(.32, .27, .24), rough=.7)                       # bake-only stand-ins (record stacks, signs, props)
    S.principled("neon_proxy", emission=(.62, .3, 1.0), emission_strength=5)       # the SIDE A sign's glow on the back wall


def build_scene():
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    scene = bpy.context.scene
    cols = {k: bpy.data.collections.new(k) for k in ("LM", "LMX", "EMIT", "FAR", "BAKEONLY", "VOLUME", "MARKERS")}
    for c in cols.values():
        scene.collection.children.link(c)
    make_materials()
    B = S.Builder()          # lightmapped static geometry
    E = S.Builder()          # emissive (exported, unlit)
    P = S.Builder()          # bake-only stand-ins
    X = S.Builder()          # outside: lightmapped by the exterior atlas
    XF = S.Builder()         # the facades across the street (unlit)
    rng = np.random.default_rng(31)
    # phase 12 (docs/ART_DIRECTION.md section 13): soft hand-made forms. The joinery, crates, shelves, counter, frames and the storefront
    # get rounded edges (bevels of ~0.5-1.5 cm, smooth normals across them: they catch the painted light), and the crates and storage
    # boxes a tiny hand-built irregularity (own seeded stream: the cover sequence of `rng` is unchanged)
    B.bevel_mats = {"wood", "wood_dark", "plastic_beige"}
    X.bevel_mats = {"x_paint", "x_paint_red", "x_frame", "x_stone"}
    hand = np.random.default_rng(1201)
    x0, x1, zb, zf = ROOM["x0"], ROOM["x1"], ROOM["zBack"], ROOM["zFront"]
    W, D = x1 - x0, zf - zb
    anchors = dict(L["anchors"])
    colliders = []

    def collider(name, a, b, c, d):
        colliders.append({"name": name, "x0": round(min(a, c), 3), "z0": round(min(b, d), 3), "x1": round(max(a, c), 3), "z1": round(max(b, d), 3)})

    # ------------------------------------------------------------------------- shell
    fu, fv = W / 9, D / 13            # floor: 18 x 26 tiles of ~0.4 m (two per texture repeat), aligned wall to wall
    B.quad("floor", [(x0, 0, zf), (x1, 0, zf), (x1, 0, zb), (x0, 0, zb)], [(0, 0), (W / fu, 0), (W / fu, D / fv), (0, D / fv)])
    pl = 2.0
    B.quad("plaster", [(x0, 0, zf), (x0, 0, zb), (x0, H, zb), (x0, H, zf)], [(-zf / pl, 0), (-zb / pl, 0), (-zb / pl, H / pl), (-zf / pl, H / pl)])   # faces +x
    B.quad("plaster", [(x1, 0, zb), (x1, 0, zf), (x1, H, zf), (x1, H, zb)], [(zb / pl, 0), (zf / pl, 0), (zf / pl, H / pl), (zb / pl, H / pl)])       # faces -x
    bw = L["BACK_WINDOW"]
    wx0, wx1, wy0, wy1 = bw["x0"], bw["x1"], bw["y0"], bw["y1"]

    def wall_rect(z, xa, xb, ya, yb, facing):          # a plaster rectangle in a wall plane z = const facing +z (back) or -z (front)
        if xb - xa < 1e-4 or yb - ya < 1e-4:
            return
        if facing > 0:
            B.quad("plaster", [(xa, ya, z), (xb, ya, z), (xb, yb, z), (xa, yb, z)], [(xa / pl, ya / pl), (xb / pl, ya / pl), (xb / pl, yb / pl), (xa / pl, yb / pl)])
        else:
            B.quad("plaster", [(xb, ya, z), (xa, ya, z), (xa, yb, z), (xb, yb, z)], [(-xb / pl, ya / pl), (-xa / pl, ya / pl), (-xa / pl, yb / pl), (-xb / pl, yb / pl)])
    wall_rect(zb, x0, wx0, 0, H, 1); wall_rect(zb, wx1, x1, 0, H, 1); wall_rect(zb, wx0, wx1, 0, wy0, 1); wall_rect(zb, wx0, wx1, wy1, H, 1)
    rd = .24                                            # back window reveal
    for (a, b_, c, d, n) in ((wx0, wy0, wx0, wy1, "px"), (wx1, wy0, wx1, wy1, "nx")):
        B.box("plaster", (.002, wy1 - wy0, rd), (a, (wy0 + wy1) / 2, zb - rd / 2), faces=[n], tile=pl, grain="z")
    B.box("plaster", (wx1 - wx0, .002, rd), ((wx0 + wx1) / 2, wy1, zb - rd / 2), faces=["ny"], tile=pl)
    B.box("wood_dark", (wx1 - wx0 + .12, .045, rd + .14), ((wx0 + wx1) / 2, wy0 - .0225, zb - rd / 2 + .07), tile=1, grain="x")   # sill
    # front wall (interior face) with the storefront openings; the frames, glass, doors and the facade stay procedural (room.js)
    F = L["FRONT"]
    opens = [(F["windowA"]["x0"], F["windowA"]["x1"], F["sill"], F["lintel"]), (F["door"]["x0"], F["door"]["x1"], 0, F["lintel"]), (F["windowB"]["x0"], F["windowB"]["x1"], F["sill"], F["lintel"])]
    xs = [x0] + [v for o in opens for v in (o[0], o[1])] + [x1]
    for i in range(0, len(xs), 2):
        wall_rect(zf, xs[i], xs[i + 1], 0, H, -1)
    for (oa, ob, ya, yb) in opens:
        wall_rect(zf, oa, ob, 0, ya, -1); wall_rect(zf, oa, ob, yb, H, -1)
        T = .3
        B.box("plaster", (.002, yb - ya, T), (oa, (ya + yb) / 2, zf + T / 2), faces=["px"], tile=pl, grain="z")
        B.box("plaster", (.002, yb - ya, T), (ob, (ya + yb) / 2, zf + T / 2), faces=["nx"], tile=pl, grain="z")
        B.box("plaster", (ob - oa, .002, T), ((oa + ob) / 2, yb, zf + T / 2), faces=["ny"], tile=pl)
    # baseboards (dark timber)
    bb = .11
    B.box("wood_dark", (.016, bb, D), (x0 + .008, bb / 2, (zb + zf) / 2), grain="z", faces=["px", "py"])
    B.box("wood_dark", (.016, bb, D), (x1 - .008, bb / 2, (zb + zf) / 2), grain="z", faces=["nx", "py"])
    B.box("wood_dark", (W, bb, .016), ((x0 + x1) / 2, bb / 2, zb + .008), faces=["pz", "py"])
    for i in range(0, len(xs), 2):
        if xs[i + 1] - xs[i] > .02:
            B.box("wood_dark", (xs[i + 1] - xs[i], bb, .016), ((xs[i] + xs[i + 1]) / 2, bb / 2, zf - .008), faces=["nz", "py"])

    # ------------------------------------------------------------------------- ceiling: tiles, timber beams, cornice, tubes
    CE = L["CEILING"]
    ct = CE["tile"]
    B.quad("ceiling", [(x0, H, zb), (x1, H, zb), (x1, H, zf), (x0, H, zf)], [(x0 / ct, -zb / ct), (x1 / ct, -zb / ct), (x1 / ct, -zf / ct), (x0 / ct, -zf / ct)])
    B.groups["ceiling"] = "ceiling"
    bm, dr, pr = CE["beam"], CE["drop"], CE["perimeter"]
    yb_ = H - dr / 2
    hidden_top = ["px", "nx", "ny", "pz", "nz"]
    for xb in CE["xBeams"]:
        B.box("wood_dark", (bm, dr, D), (xb, yb_, (zb + zf) / 2), grain="z", faces=["px", "nx", "ny"])
    spans = [(x0 + pr, CE["xBeams"][0] - bm / 2), (CE["xBeams"][0] + bm / 2, CE["xBeams"][1] - bm / 2), (CE["xBeams"][1] + bm / 2, x1 - pr)]
    for zb2 in CE["zBeams"]:
        for (a, b_) in spans:
            B.box("wood_dark", (b_ - a, dr * .92, bm), ((a + b_) / 2, H - dr * .46, zb2), grain="x", faces=["ny", "pz", "nz"])
    B.box("wood_dark", (pr, dr, D), (x0 + pr / 2, yb_, (zb + zf) / 2), grain="z", faces=["px", "ny"])
    B.box("wood_dark", (pr, dr, D), (x1 - pr / 2, yb_, (zb + zf) / 2), grain="z", faces=["nx", "ny"])
    B.box("wood_dark", (W - 2 * pr, dr, pr), ((x0 + x1) / 2, yb_, zb + pr / 2), grain="x", faces=["pz", "ny"])
    B.box("wood_dark", (W - 2 * pr, dr, pr), ((x0 + x1) / 2, yb_, zf - pr / 2), grain="x", faces=["nz", "ny"])
    bays = [zf - pr] + CE["zBeams"] + [zb + pr]
    tube_x = list(CE["tubes"]["center"]) + [s * v for v in CE["tubes"]["side"] for s in (-1, 1)]
    for i in range(len(bays) - 1):
        zc = (bays[i] + bays[i + 1]) / 2
        for tx in tube_x:
            ln = CE["tubes"]["length"]
            # bare batten: a slim white rail on the tiles, the tube on two clips below it (it lights the tiles around it too)
            B.box("metal_white", (.045, .025, ln + .08), (tx, H - .0125, zc), faces=["ny", "px", "nx", "pz", "nz"])
            E.cylinder("tube", .016, ln, (tx, H - .085, zc), rot=(math.pi / 2, 0, 0), segments=10, caps=False)
            for s in (-1, 1):
                B.box("metal_white", (.03, .07, .02), (tx, H - .06, zc + s * (ln / 2 + .015)), faces=["ny", "px", "nx", "pz", "nz"])

    # ------------------------------------------------------------------------- track rails and spots
    TR = L["TRACKS"]
    ty = TR["y"]
    for r in TR["rails"]:
        if "x" in r:
            B.box("metal_black", (.034, .034, abs(r["z1"] - r["z0"])), (r["x"], ty, (r["z0"] + r["z1"]) / 2), grain="z")
            for zz in np.arange(min(r["z0"], r["z1"]) + .4, max(r["z0"], r["z1"]), 2.0):   # hangers up to the tiles / beams
                B.box("metal_black", (.012, H - ty - .017, .012), (r["x"], (H + ty) / 2, zz))
        else:
            B.box("metal_black", (abs(r["x1"] - r["x0"]), .034, .034), ((r["x0"] + r["x1"]) / 2, ty, r["z"]), grain="x")
    spot_lights = []
    for i, sp in enumerate(TR["spots"]):
        rail = sp["at"]
        pos = np.array([rail[0], ty - .03, rail[1]])
        aim = np.array(sp["aim"], dtype=np.float64)
        dirv = aim - pos
        dirv /= np.linalg.norm(dirv)
        B.box("metal_black", (.05, .03, .06), (pos[0], ty - .025, pos[2]))
        B.box("metal_black", (.014, .06, .014), (pos[0], ty - .06, pos[2]))
        pivot = pos + np.array([0, -.09, 0])
        # the can: a cylinder whose axis follows the aim direction
        ydir = dirv
        xdir = np.cross([0, 1, 0], ydir); xdir = xdir / (np.linalg.norm(xdir) or 1) if np.linalg.norm(xdir) > 1e-6 else np.array([1, 0, 0])
        zdir = np.cross(xdir, ydir)
        Rm = np.stack([xdir, ydir, zdir], 1)
        center = pivot + ydir * .05
        p = B.part("metal_black")
        seg = 14
        for kind, (r0, r1, h0, h1) in (("side", (.042, .046, -.08, .08)),):
            for s in range(seg):
                a0, a1 = 2 * math.pi * s / seg, 2 * math.pi * (s + 1) / seg
                q = [Rm @ np.array(v) + center for v in [(math.cos(a0) * r0, h0, math.sin(a0) * r0), (math.cos(a0) * r1, h1, math.sin(a0) * r1), (math.cos(a1) * r1, h1, math.sin(a1) * r1), (math.cos(a1) * r0, h0, math.sin(a1) * r0)]]
                p.add_face(q, [(s / seg, 0), (s / seg, 1), ((s + 1) / seg, 1), ((s + 1) / seg, 0)])
        back = [Rm @ np.array((math.cos(a) * .042, -.08, math.sin(a) * .042)) + center for a in np.linspace(0, 2 * math.pi, seg, endpoint=False)]
        p.add_face(back, [(0, 0)] * seg)
        lens = [Rm @ np.array((math.cos(a) * .038, .075, math.sin(a) * .038)) + center for a in np.linspace(0, 2 * math.pi, seg, endpoint=False)][::-1]
        E.part("lens").add_face(lens, [(0, 0)] * seg)
        spot_lights.append((center + ydir * .08, ydir, sp))

    # ------------------------------------------------------------------------- crates and stands
    WOOD, STAND = "wood", "wood_dark"

    def crate(x, y, z, width, depth, front, side, back, mat=WOOD):
        t, fl = CRATE["wall"], CRATE["floor"]
        B.jitter((x, y, z), yaw=(hand.random() - .5) * .016, offset=((hand.random() - .5) * .004, 0, 0))
        B.box(mat, (width, fl, depth), (x, y + fl / 2, z), grain="x", faces=["py", "pz", "nz", "px", "nx"])
        B.box(mat, (width, front, t), (x, y + front / 2, z + depth / 2 - t / 2), grain="x")
        B.box(mat, (width, back, t), (x, y + back / 2, z - depth / 2 + t / 2), grain="x")
        fr = min(1, (front + .05) / side)
        prof = [(-(depth - 2 * t) / 2, 0), ((depth - 2 * t) / 2, 0), ((depth - 2 * t) / 2, side * fr), (-(depth - 2 * t) / 2, side)]
        for sx in (-1, 1):
            # profile in the (z, y) plane, extruded along x: rotate the prism so its depth axis is x
            B.prism(mat, prof, t, (x + sx * (width / 2 - t / 2), y, z), rot=(0, -math.pi / 2, 0), grain="z")
        B.jitter(None)

    def stand(xa, xb, za, zb2, top, lower=.12, every=1.2, along="x"):
        lx, lz = xb - xa, zb2 - za
        cx, cz = (xa + xb) / 2, (za + zb2) / 2
        u, ah = .05, .06
        length = lx if along == "x" else lz
        n = max(1, round(length / every))
        for i in range(n + 1):
            t = i / n
            if along == "x":
                px_ = xa + u / 2 + (lx - u) * t
                for pz_ in (za + u / 2, zb2 - u / 2):
                    B.box(STAND, (u, top, u), (px_, top / 2, pz_), grain="y")
            else:
                pz_ = za + u / 2 + (lz - u) * t
                for px_ in (xa + u / 2, xb - u / 2):
                    B.box(STAND, (u, top, u), (px_, top / 2, pz_), grain="y")
        for yy_ in (top - ah / 2, lower + ah / 2):
            B.box(STAND, (lx, ah, .022), (cx, yy_, za + .011), grain="x")
            B.box(STAND, (lx, ah, .022), (cx, yy_, zb2 - .011), grain="x")
            B.box(STAND, (.022, ah, lz - .044), (xa + .011, yy_, cz), grain="z")
            B.box(STAND, (.022, ah, lz - .044), (xb - .011, yy_, cz), grain="z")
        B.box(WOOD, (lx - .03, .018, lz - .03), (cx, lower + .009, cz), grain="x" if along == "x" else "z", faces=["py", "pz", "nz", "px", "nx"])
        B.box(STAND, (lx - .03, .018, lz - .03), (cx, top - .009, cz), grain="x" if along == "x" else "z", faces=["py"])

    def storage_boxes(xa, xb, za, zb2, y, along="x", seed=1):
        r = np.random.default_rng(seed)
        length = (xb - xa) if along == "x" else (zb2 - za)
        across = (zb2 - za) if along == "x" else (xb - xa)
        n = max(1, round(length / .5))
        for i in range(n):
            if r.random() < .12:
                continue
            c = (xa if along == "x" else za) + (i + .5) * length / n
            w = length / n - .03
            dd = across - .05
            h = .2 + r.random() * .04
            bx, bz = (c, (za + zb2) / 2) if along == "x" else ((xa + xb) / 2, c)
            sx, sz = (w, dd) if along == "x" else (dd, w)
            t = .006
            B.jitter((bx, y, bz), yaw=(hand.random() - .5) * .09, offset=((hand.random() - .5) * .012, 0, (hand.random() - .5) * .01))
            B.box("cardboard", (sx, h, t), (bx, y + h / 2, bz + sz / 2 - t / 2), faces=["pz", "nz", "py"])
            B.box("cardboard", (sx, h, t), (bx, y + h / 2, bz - sz / 2 + t / 2), faces=["pz", "nz", "py"])
            B.box("cardboard", (t, h, sz - 2 * t), (bx - sx / 2 + t / 2, y + h / 2, bz), faces=["px", "nx", "py"])
            B.box("cardboard", (t, h, sz - 2 * t), (bx + sx / 2 - t / 2, y + h / 2, bz), faces=["px", "nx", "py"])
            top = y + h - .035 - r.random() * .03
            B.quad("stack", [(bx - sx / 2 + t, top, bz + sz / 2 - t), (bx + sx / 2 - t, top, bz + sz / 2 - t), (bx + sx / 2 - t, top, bz - sz / 2 + t), (bx - sx / 2 + t, top, bz - sz / 2 + t)],
                   [(0, 0), (sx * 2, 0), (sx * 2, sz * 2), (0, sz * 2)] if along == "x" else [(0, 0), (sz * 2, 0), (sz * 2, sx * 2), (0, sx * 2)])
            B.jitter(None)

    def stack_proxy(x, floor_y, front_z, depth, width=.31, height=.3):
        P.box("proxy", (width, height, depth), (x, floor_y + height / 2, front_z - depth / 2))

    # ---- island head: category crates (the project records stand in them: dynamic)
    span = PLAN["span"]
    for r, row in enumerate(PLAN["rows"]):
        d = ISL["head"][r]
        za, zb2 = d["frontZ"] - d["depth"], d["frontZ"]
        stand(-span / 2 - .02, span / 2 + .02, za, zb2, d["rackTop"], ISL["lowerShelf"])
        storage_boxes(-span / 2 + .03, span / 2 - .03, za + .03, zb2 - .03, ISL["lowerShelf"] + .018, "x", 5 + r)
        for i, c in enumerate(row):
            bx, width = PLAN["xs"][i], PLAN["widths"][i]
            front = r == 0
            crate(bx, d["rackTop"], (za + zb2) / 2, width, d["depth"], CRATE["front"], .2 if front else CRATE["side"], .2 if front else CRATE["back"])
            B.box(WOOD, (width - 2 * CRATE["wall"] - .004, CRATE["riser"], d["depth"] - 2 * CRATE["wall"] - .01), (bx, d["rackTop"] + CRATE["floor"] + CRATE["riser"] / 2, (za + zb2) / 2), faces=["py", "pz"])
            floor_y = d["rackTop"] + CRATE["floor"] + CRATE["riser"]
            for ci in range(c["cols"]):
                colx = bx - width / 2 + CRATE["wall"] + (ci + .5) * CRATE["col"]
                stack_proxy(colx, floor_y, zb2 - CRATE["wall"] - .03, .38)
    # ---- island tail: filler crates
    T_ = ISL["tail"]
    for r in range(T_["rows"]):
        zb2 = T_["frontZ"] - r * (T_["depth"] + T_["rowGap"])
        za = zb2 - T_["depth"]
        stand(-span / 2 - .02, span / 2 + .02, za, zb2, T_["rackTop"], ISL["lowerShelf"])
        storage_boxes(-span / 2 + .03, span / 2 - .03, za + .03, zb2 - .03, ISL["lowerShelf"] + .018, "x", 11 + r)
        for i, width in enumerate(PLAN["widths"]):
            bx = PLAN["xs"][i]
            crate(bx, T_["rackTop"], (za + zb2) / 2, width, T_["depth"], CRATE["frontFiller"], CRATE["side"], CRATE["back"])
            for ci in range(PLAN["pattern"][i]):
                stack_proxy(bx - width / 2 + CRATE["wall"] + (ci + .5) * CRATE["col"], T_["rackTop"] + CRATE["floor"], zb2 - CRATE["wall"] - .025, .45)
    collider("island", ISL["x0"] - .03, ISL["backZ"] - .03, ISL["x1"] + .03, ISL["head"][0]["frontZ"] + .03)

    # ---- wall runs: crates on stands, LP ledges with face-out covers
    WU, LE = L["WALL_UNIT"], L["LEDGE"]
    cells = L["ATLAS"]["decorCells"]

    def decor_quad(corners, cell, flip=False):
        us = [.002, .998, .998, .002] if not flip else [.998, .002, .002, .998]
        vs = [.002, .002, .998, .998]
        B.quad("decor", corners, [(cell + u_, v_) for u_, v_ in zip(us, vs)])

    for side_name in ("left", "right"):
        run = L["WALL_RUNS"][side_name]
        s = run["side"]
        nx = -s
        wallx = x0 if s < 0 else x1
        ux0 = wallx + .012 if s < 0 else wallx - .012 - WU["depth"]
        ux1 = ux0 + WU["depth"]
        ux = (ux0 + ux1) / 2
        stand(ux0, ux1, run["z0"], run["z1"], WU["rackTop"], WU["lowerShelf"], along="z")
        storage_boxes(ux0 + .03, ux1 - .03, run["z0"] + .03, run["z1"] - .03, WU["lowerShelf"] + .018, "z", 3 if s < 0 else 4)
        step = WU["crateDepth"] + WU["crateGap"]
        n = int((run["z1"] - run["z0"] + WU["crateGap"]) // step)
        used = n * step - WU["crateGap"]
        start = run["z1"] - (run["z1"] - run["z0"] - used) / 2
        width = WU["depth"] - .03
        for i in range(n):
            z1_ = start - i * step
            cz = z1_ - WU["crateDepth"] / 2
            crate(ux, WU["rackTop"], cz, width, WU["crateDepth"], CRATE["frontFiller"], CRATE["side"], CRATE["back"])
            for ci in range(2):
                stack_proxy(ux - width / 2 + CRATE["wall"] + (ci + .5) * CRATE["col"], WU["rackTop"] + CRATE["floor"], z1_ - CRATE["wall"] - .025, .42)
        collider("wall-run-" + side_name, x0 if s < 0 else ux0 - .03, run["z0"] - .02, ux1 + .03 if s < 0 else x1, run["z1"] + .02)
        ln = run["z1"] - run["z0"]
        czr = (run["z0"] + run["z1"]) / 2
        for y in run["ledges"]:
            B.box(WOOD, (LE["depth"], .022, ln), (wallx + nx * LE["depth"] / 2, y, czr), grain="z")
            B.box(WOOD, (.012, LE["lip"], ln), (wallx + nx * (LE["depth"] - .006), y + LE["lip"] / 2, czr), grain="z")
            for zz in np.arange(run["z0"] + .2, run["z1"], 1.15):
                B.box("metal_black", (.05, .045, .012), (wallx + nx * .026, y - .033, zz))
            count = int(ln // .335)
            pitch = ln / count
            tilt = .09
            gap = False
            for k in range(count):
                if not gap and k > 0 and rng.random() < .05:
                    gap = True
                    continue
                gap = False
                zc = run["z0"] + (k + .5) * pitch + (rng.random() - .5) * .01
                sz = L["SLEEVE"]["size"]
                bot = wallx + nx * (LE["depth"] - .02)
                topx = bot - nx * sz * math.sin(tilt)
                y0_, y1_ = y + .012, y + .012 + sz * math.cos(tilt)
                # the cover faces the room (normal ~ +nx)
                za_, zb_ = (zc + sz / 2, zc - sz / 2) if nx > 0 else (zc - sz / 2, zc + sz / 2)
                # (the third draw used to mirror one cover in five: mirrored lettering read as a bug; it is still drawn so the sequence stays)
                decor_quad([(bot, y0_, za_), (bot, y0_, zb_), (topx, y1_, zb_), (topx, y1_, za_)], int(rng.integers(0, cells)), rng.random() < 0)

    # ------------------------------------------------------------------------- CD / cassette cube shelf (right wall)
    CD = L["CD_RACK"]
    cx1 = x1 - .01
    cx0 = cx1 - CD["depth"]
    cza, czb = CD["z0"], CD["z1"]
    ch = CD["height"]
    t = .022
    B.box(WOOD, (CD["depth"], ch, t), ((cx0 + cx1) / 2, ch / 2, cza + t / 2), grain="y")
    B.box(WOOD, (CD["depth"], ch, t), ((cx0 + cx1) / 2, ch / 2, czb - t / 2), grain="y")
    B.box(WOOD, (CD["depth"], t, czb - cza), ((cx0 + cx1) / 2, ch - t / 2, (cza + czb) / 2), grain="z")
    B.box(WOOD, (.012, ch, czb - cza), (cx1 - .006, ch / 2, (cza + czb) / 2), grain="y", faces=["nx"])
    rows_y = np.linspace(.06, ch - t, CD["rows"] + 1)
    for yy_ in rows_y:
        B.box(WOOD, (CD["depth"], t, czb - cza - 2 * t), ((cx0 + cx1) / 2, yy_, (cza + czb) / 2), grain="z")
    cw = (czb - cza - 2 * t) / CD["cols"]
    for k in range(1, CD["cols"]):
        zz = cza + t + k * cw
        B.box(WOOD, (CD["depth"], ch - .06, t * .8), ((cx0 + cx1) / 2, (ch + .06) / 2, zz), grain="y")
    B.box(STAND, (CD["depth"] - .02, .06, czb - cza), ((cx0 + cx1) / 2 + .01, .03, (cza + czb) / 2), grain="z", faces=["nx", "py"])
    for ri in range(CD["rows"]):
        for k in range(CD["cols"]):
            ya, yb2 = rows_y[ri] + t / 2, rows_y[ri + 1] - t / 2
            za, zb2 = cza + t + k * cw + .01, cza + t + (k + 1) * cw - .01
            if (ri * 3 + k) % 7 == 3:          # a cube showing a record face-out
                decor_quad([(cx0 + .1, ya, za + .02), (cx0 + .1, ya, zb2 - .02), (cx0 + .14, yb2 - .01, zb2 - .02), (cx0 + .14, yb2 - .01, za + .02)], int(rng.integers(0, cells)))
                continue
            xx_ = cx0 + .14 + rng.random() * .03
            hh = min(yb2 - ya - .01, .3)
            v0 = 0 if ri % 2 else .5
            B.quad("spines", [(xx_, ya, za), (xx_, ya, zb2), (xx_, ya + hh, zb2), (xx_, ya + hh, za)], [(0, v0), (1, v0), (1, v0 + .5), (0, v0 + .5)])
    collider("cd-shelf", cx0 - .02, cza - .02, x1, czb + .02)

    # ------------------------------------------------------------------------- counter, cash register, back unit (staff picks + pegboard bay)
    C = L["COUNTER"]
    cxm, czm, cw_, cd_, chh = C["x"], C["z"], C["width"], C["depth"], C["height"]
    B.box(WOOD, (cw_, chh - .1, cd_), (cxm, (chh - .1) / 2 + .05, czm), grain="y", faces=["px", "nx", "pz", "nz"])
    B.box("metal_black", (cw_ - .04, .05, cd_ - .04), (cxm, .025, czm), faces=["px", "nx", "pz", "nz"])
    for k in range(9):                                           # front panel battens
        B.box(STAND, (.035, chh - .16, .014), (cxm - cw_ / 2 + .12 + k * (cw_ - .24) / 8, chh / 2, czm + cd_ / 2 + .007), grain="y")
    B.box(STAND, (cw_ + .08, .05, cd_ + .08), (cxm, chh - .025, czm), grain="x")
    B.box(STAND, (cw_ + .02, .03, .02), (cxm, .065, czm + cd_ / 2 + .01), grain="x")
    # cash register (vintage beige body, dark key bed and display) at the left end of the counter
    rx, rz = cxm - cw_ / 2 + .32, czm + .02
    B.box("plastic_beige", (.36, .14, .4), (rx, chh + .07, rz))
    B.prism("plastic_beige", [(-.2, 0), (.08, 0), (.2, .1), (-.2, .1)], .36, (rx, chh + .14, rz), rot=(0, math.pi / 2, 0))
    B.box("metal_black", (.3, .012, .16), (rx, chh + .2, rz + .1), rot=(-.45, 0, 0))
    B.box("plastic_beige", (.16, .1, .06), (rx + .05, chh + .3, rz - .12))
    B.box("metal_black", (.13, .04, .005), (rx + .05, chh + .31, rz - .088))
    B.box("plastic_beige", (.34, .06, .38), (rx, chh + .03, rz + .01))
    anchors["register"] = [rx, chh, rz]
    # back unit: dark frame, cubbies with face-out records on the left, a pegboard bay behind the boss
    BU = L["BACK_UNIT"]
    ux0, ux1 = BU["x0"], BU["x1"]
    ud = BU["depth"]
    uz = zb + ud / 2 + .01
    uh = L["UNIT_TOP"]
    bay = BU["bayX0"]
    B.box(STAND, (ux1 - ux0, .06, ud), ((ux0 + ux1) / 2, uh - .03, uz), grain="x")
    for xx_ in (ux0 + .0175, (ux0 + bay) / 2, bay, ux1 - .0175):
        B.box(STAND, (.035, uh, ud), (xx_, uh / 2, uz), grain="y")
    for i, sy in enumerate((.12, .6, 1.08, 1.56)):
        if i == 3:
            B.box(STAND, (bay - ux0, .035, ud), ((ux0 + bay) / 2, sy, uz), grain="x")
        else:
            B.box(STAND, (ux1 - ux0, .035, ud), ((ux0 + ux1) / 2, sy, uz), grain="x")
    B.box(WOOD, (ux1 - ux0 - .05, uh - .1, .02), ((ux0 + ux1) / 2, (uh - .1) / 2 + .05, zb + .02), grain="x", faces=["pz"])
    pw = ux1 - bay - .05
    B.box("pegboard", (pw, uh - 1.16, .012), ((bay + ux1) / 2, (1.1 + uh - .06) / 2, zb + .045), faces=["pz"], tile=.4)
    for k in range(4):
        B.box(WOOD, ((ux1 - ux0) / 4 - .06, .4, .014), (ux0 + ((ux1 - ux0) / 4) * (k + .5), .36, uz + ud / 2 + .007), grain="y")
    for lvl, sy in enumerate((.6, 1.08, 1.56)):
        for k in range(2):
            cxc = ux0 + (bay - ux0) * (k + .5) / 2
            if (lvl, k) == (2, 0):
                continue                                         # a plant (procedural) stands there
            for j in range(1 + (lvl + k) % 2):
                ssz = .3
                pxc = cxc + (j - .5 * ((lvl + k) % 2)) * .2
                zf_ = uz + ud / 2 - .1 - j * .004
                decor_quad([(pxc - ssz / 2, sy + .018, zf_), (pxc + ssz / 2, sy + .018, zf_), (pxc + ssz / 2, sy + .018 + ssz * math.cos(.12), zf_ - ssz * math.sin(.12)), (pxc - ssz / 2, sy + .018 + ssz * math.cos(.12), zf_ - ssz * math.sin(.12))], int(rng.integers(0, cells)))
    collider("counter", cxm - cw_ / 2 - .05, zb, x1, czm + cd_ / 2 + .05)
    P.box("proxy", (.34, 1.05, .3), (cxm - cw_ / 2 - .4, .58, czm - .35))                 # the hi-fi tower (procedural)

    # ------------------------------------------------------------------------- phase 9b: leaf casters for the paper-cutout greenery
    # (src/scene/greenery.js: the flower boxes on the storefront sills and the hanging plants inside; same positions). The cutouts are
    # runtime cards; these bake-only leaves put their shadows in the lightmap, so the low sun's window patches come out dappled.
    rngl = np.random.default_rng(91)
    zo_ = L["ROOM"]["zFront"] + .3

    def leaves(cx, cy, cz, sx, sy, sz, n):
        for _ in range(n):
            P.box("proxy", (.05 + rngl.random() * .05, .035 + rngl.random() * .03, .004),
                  (cx + (rngl.random() - .5) * sx, cy + (rngl.random() - .5) * sy, cz + (rngl.random() - .5) * sz),
                  rot=(rngl.random() * 3.1, rngl.random() * 3.1, rngl.random() * 3.1))
    for (lbx, lbw) in ((-2.62, 1.3), (-1.18, 1.3), (2.58, 1.3)):        # flower boxes on the sills: foliage and flowers .85 .. 1.25 m
        leaves(lbx, 1.02, zo_ + .16, lbw, .36, .14, 70)
    # hanging plants (phase 10: moved into the gaps between the window neons, shorter; the current lightmaps were baked with the phase-9
    # places, -2.75 / -1.05 / 2.6: the dapples deep in the shop do not tell, the next bake follows these)
    for (hx_, hz_, hh_) in ((-1.87, L["ROOM"]["zFront"] - .45, .82), (-3.32, L["ROOM"]["zFront"] - .42, .78), (3.2, L["ROOM"]["zFront"] - .42, .8)):
        leaves(hx_, 3.08 - hh_ * .5, hz_, .45, hh_ * .7, .16, 36)

    # ------------------------------------------------------------------------- lounge: leather sofa on a rug (back left)
    LG = L["LOUNGE"]
    so, rg = LG["sofa"], LG["rug"]
    B.quad("rug", [(rg["x"] - rg["width"] / 2, .006, rg["z"] + rg["depth"] / 2), (rg["x"] + rg["width"] / 2, .006, rg["z"] + rg["depth"] / 2), (rg["x"] + rg["width"] / 2, .006, rg["z"] - rg["depth"] / 2), (rg["x"] - rg["width"] / 2, .006, rg["z"] - rg["depth"] / 2)], [(0, 0), (1, 0), (1, 1), (0, 1)])
    sofa_parts = []
    sx_, sz_, sw, sd = so["x"], so["z"], so["width"], so["depth"]
    sofa_parts.append(((sw, .2, sd - .1), (sx_, .26, sz_ + .02), (0, 0, 0)))              # base
    for k in (-1, 1):
        sofa_parts.append(((sw / 2 - .17, .14, sd - .3), (sx_ + k * (sw / 4 - .04), .43, sz_ + .1), (0, 0, 0)))   # seat cushions
        sofa_parts.append(((.17, .5, sd - .04), (sx_ + k * (sw / 2 - .085), .4, sz_), (0, 0, 0)))                  # arms
        sofa_parts.append(((sw / 2 - .17, .42, .18), (sx_ + k * (sw / 4 - .04), .66, sz_ - sd / 2 + .19), (-.16, 0, 0)))  # back cushions
    sofa_parts.append(((sw, .62, .16), (sx_, .47, sz_ - sd / 2 + .08), (0, 0, 0)))       # back frame
    for (size, cen, rot) in sofa_parts:
        sb = S.Builder()
        sb.box("leather", size, cen, rot=rot, tile=.8)
        obj = sb.objects(cols["LM"], "sofa_", merge=True)[0]
        bev = obj.modifiers.new("bevel", "BEVEL"); bev.width = .035; bev.segments = 3; bev.limit_method = "NONE"
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.modifier_apply(modifier="bevel")
        obj.data.shade_smooth()
        obj.data.attributes["lm_scale"].data.foreach_set("value", [1.0] * len(obj.data.polygons))   # one connected island per cushion
        obj.select_set(False)
    for k in (-1, 1):
        for kz in (-1, 1):
            B.cylinder(STAND, .025, .16, (sx_ + k * (sw / 2 - .08), .08, sz_ + kz * (sd / 2 - .1)), segments=8)
    collider("sofa", sx_ - sw / 2 - .02, sz_ - sd / 2, sx_ + sw / 2 + .02, sz_ + sd / 2 + .02)

    # ------------------------------------------------------------------------- back window: steel grid, street beyond
    gx = [wx0 + (wx1 - wx0) * k / bw["cols"] for k in range(bw["cols"] + 1)]
    gy = [wy0 + (wy1 - wy0) * k / bw["rows"] for k in range(bw["rows"] + 1)]
    fz = zb - .14
    for k, xx_ in enumerate(gx):
        wdt = .06 if k in (0, len(gx) - 1) else .03
        B.box("metal_black", (wdt, wy1 - wy0, .05), (xx_ + (wdt / 2 if k == 0 else -wdt / 2 if k == len(gx) - 1 else 0), (wy0 + wy1) / 2, fz), grain="y")
    for k, yy_ in enumerate(gy):
        hgt = .06 if k in (0, len(gy) - 1) else .03
        B.box("metal_black", (wx1 - wx0, hgt, .05), ((wx0 + wx1) / 2, yy_ + (hgt / 2 if k == 0 else -hgt / 2 if k == len(gy) - 1 else 0), fz), grain="x")
    sw2, sh2 = (wx1 - wx0) * 2.0, (wy1 - wy0) * 1.7
    scx, scy, scz = (wx0 + wx1) / 2, (wy0 + wy1) / 2 + .1, zb - 1.0
    E.quad("street", [(scx - sw2 / 2, scy - sh2 / 2, scz), (scx + sw2 / 2, scy - sh2 / 2, scz), (scx + sw2 / 2, scy + sh2 / 2, scz), (scx - sw2 / 2, scy + sh2 / 2, scz)], [(0, 0), (1, 0), (1, 1), (0, 1)])

    # ------------------------------------------------------------------------- neons: the target on the back wall (exported), SIDE A glow (bake only)
    TN = L["TARGET_NEON"]
    tz = zb + .035
    E.torus("neon_coral", TN["radius"], .011, (TN["x"], TN["y"], tz), seg=64, tseg=6)
    E.torus("neon_cyan", TN["radius"] * .66, .011, (TN["x"], TN["y"], tz), seg=56, tseg=6)
    E.torus("neon_coral", TN["radius"] * .28, .011, (TN["x"], TN["y"], tz), seg=40, tseg=6)
    B.box("metal_black", (TN["radius"] * 2.3, TN["radius"] * 2.3, .012), (TN["x"], TN["y"], zb + .006), faces=["pz"])
    anchors["target-neon"] = [TN["x"], TN["y"], tz]
    NS = L["NEON_SIGN"]
    P.quad("neon_proxy", [(NS["x"] - NS["width"] / 2, NS["y"] - NS["height"] / 2, zb + .06), (NS["x"] + NS["width"] / 2, NS["y"] - NS["height"] / 2, zb + .06), (NS["x"] + NS["width"] / 2, NS["y"] + NS["height"] / 2, zb + .06), (NS["x"] - NS["width"] / 2, NS["y"] + NS["height"] / 2, zb + .06)], [(0, 0), (1, 0), (1, 1), (0, 1)])

    # ------------------------------------------------------------------------- posters (original art painted at runtime: artwork.js poster atlas)
    pa = L["ATLAS"]["posterAspect"]
    pcells = L["ATLAS"]["posterCells"]

    def poster(wall, along, y, scale, cell, framed=None):
        w = .5 * scale
        h = w * pa
        if wall == "back":
            z = zb + .004
            corners = [(along - w / 2, y - h / 2, z + .006), (along + w / 2, y - h / 2, z + .006), (along + w / 2, y + h / 2, z + .006), (along - w / 2, y + h / 2, z + .006)]
            B.box("paper", (w + .02, h + .02, .004), (along, y, z), faces=["pz"])
        elif wall == "counter":
            z = czm + cd_ / 2 + .016
            corners = [(along - w / 2, y - h / 2, z + .002), (along + w / 2, y - h / 2, z + .002), (along + w / 2, y + h / 2, z + .002), (along - w / 2, y + h / 2, z + .002)]
        else:
            s = -1 if wall == "left" else 1
            xw = (x0 + .006) if s < 0 else (x1 - .006)
            nx_ = -s
            corners = [(xw, y - h / 2, along + nx_ * w / 2), (xw, y - h / 2, along - nx_ * w / 2), (xw, y + h / 2, along - nx_ * w / 2), (xw, y + h / 2, along + nx_ * w / 2)]
            B.box("paper", (.004, h + .02, w + .02), (xw - nx_ * .004, y, along), faces=["px" if s < 0 else "nx"])
        B.quad("poster", corners, [(cell + .002, .002), (cell + .998, .002), (cell + .998, .998), (cell + .002, .998)])
        if framed:
            fw = .03
            if wall == "back":
                for (sw_, sh_, dx, dy) in ((w + .02 + 2 * fw, fw, 0, (h + .02) / 2 + fw / 2), (w + .02 + 2 * fw, fw, 0, -(h + .02) / 2 - fw / 2), (fw, h + .02, -(w + .02) / 2 - fw / 2, 0), (fw, h + .02, (w + .02) / 2 + fw / 2, 0)):
                    B.box(framed, (sw_, sh_, .03), (along + dx, y + dy, zb + .015))
            else:
                s = -1 if wall == "left" else 1
                xw = (x0 + .015) if s < 0 else (x1 - .015)
                for (sw_, sh_, dz, dy) in ((w + .02 + 2 * fw, fw, 0, (h + .02) / 2 + fw / 2), (w + .02 + 2 * fw, fw, 0, -(h + .02) / 2 - fw / 2), (fw, h + .02, -(w + .02) / 2 - fw / 2, 0), (fw, h + .02, (w + .02) / 2 + fw / 2, 0)):
                    B.box(framed, (.03, sh_, sw_), (xw, y + dy, along + dz))
    # phase 8 (renders 25-35, shop photos 29/31/34/36): the walls are covered. Hand-taped flyers and gig posters, slightly askew, fill the
    # gaps between the frames: a collage round the target neon, a row under the LP ledges (behind the records), the wall beside the
    # counter, the piers of the storefront. Same original poster atlas (artwork.js), smaller and rotated a few degrees.
    def flyer(wall, along, y, scale, cell, rot=0.0, d=.003):
        w = .5 * scale
        h = w * pa
        ca, sa = math.cos(rot), math.sin(rot)

        def pt(a, b, off):        # (a, b) in the wall plane (a along the wall, b up) -> 3D, off = distance from the wall
            if wall == "back":
                return (along + a, y + b, zb + off)
            if wall == "front":
                return (along - a, y + b, zf - off)
            if wall == "left":
                return (x0 + off, y + b, along - a)
            return (x1 - off, y + b, along + a)

        def rect(sw, sh, off):
            return [pt(ca * u - sa * v, sa * u + ca * v, off) for (u, v) in ((-sw / 2, -sh / 2), (sw / 2, -sh / 2), (sw / 2, sh / 2), (-sw / 2, sh / 2))]
        B.quad("paper", rect(w + .012, h + .012, d), [(0, 0), (1, 0), (1, 1), (0, 1)])
        B.quad("poster", rect(w, h, d + .002), [(cell + .002, .002), (cell + .998, .002), (cell + .998, .998), (cell + .002, .998)])
    fr_ = np.random.default_rng(83)
    tilt = lambda: (fr_.random() - .5) * .12          # noqa: E731  (+-3.4 degrees)
    # back wall, left: round the target neon and above the sofa
    for (al, yy_, sc, cell) in ((-1.98, 1.72, .5, 9), (-2.2, 2.05, .36, 11), (-3.55, 2.32, .42, 8), (-2.98, 2.3, .4, 10), (-1.75, 1.2, .38, 2), (-3.52, 1.18, .36, 5)):
        flyer("back", al, yy_, sc, cell % pcells, tilt())
    # back wall, right of the window
    flyer("back", 1.0, 1.3, .42, 8 % pcells, tilt()); flyer("back", 1.12, 2.42, .36, 11 % pcells, tilt())
    # under the LP ledges, behind the records of the wall runs (only their tops show over the sleeves, like the renders)
    for side_name, zs in (("left", (1.72, .98, .12, -.78, -1.58, -2.38)), ("right", (.12, -.72, -1.62))):
        for k, zz in enumerate(zs):
            flyer(side_name, zz, 1.13 + (fr_.random() - .5) * .06, .42 + fr_.random() * .06, int(fr_.integers(0, pcells)), tilt())
    # right wall beside the counter (behind the boss, renders 27/35)
    for (cell, yy_, zz, sc, rot) in ((8, 2.15, -3.45, .7, 0), (9, 1.55, -3.95, .5, tilt()), (10, 2.5, -4.3, .62, 0), (11, 1.75, -4.62, .45, tilt()),
                                     (2, 2.7, -3.85, .4, tilt()), (5, 1.5, -3.35, .36, tilt()), (7, 2.05, -4.95, .42, tilt())):
        flyer("right", zz, yy_, sc, cell % pcells, rot)
    # storefront piers (inside face of the front wall)
    flyer("front", (F["windowA"]["x1"] + F["door"]["x0"]) / 2, 1.62, .5, 1 % pcells, tilt())
    flyer("front", (F["door"]["x1"] + F["windowB"]["x0"]) / 2, 1.55, .44, 9 % pcells, tilt())
    flyer("front", (F["door"]["x1"] + F["windowB"]["x0"]) / 2, 2.1, .4, 6 % pcells, tilt())
    # back wall, left of the window (above the sofa), around the target neon
    poster("back", -3.22, 1.72, .95, 0, "wood_dark"); poster("back", -2.62, 1.62, .8, 4); poster("back", -3.25, 2.7, .7, 6)
    poster("back", -1.32, 1.55, .66, 2); poster("back", -1.3, 2.22, .58, 5, "metal_black"); poster("back", -2.6, 2.72, .62, 7)
    # back wall, right: above the staff-picks unit, and the strip between the window and the unit
    poster("back", 2.2, 2.72, .62, 1, "metal_black"); poster("back", 2.82, 2.74, .6, 3); poster("back", 3.4, 2.72, .58, 0, "wood_dark")
    poster("back", 1.06, 1.85, .44, 7)
    # left wall, street end (above the window display and the floor lamp)
    for (cell, y, z, sc, fr) in ((0, 2.0, 2.75, 1.0, "wood_dark"), (5, 2.06, 3.5, .95, None), (2, 1.98, 4.25, .9, None), (6, 2.75, 3.12, .78, None), (3, 2.72, 3.88, .78, "metal_black")):
        poster("left", z, y, sc, cell, fr)
    # right wall over the CD shelf, and the counter front
    poster("right", (CD["z0"] + CD["z1"]) / 2, 2.72, .7, 1, "metal_black")
    poster("counter", cxm - .62, .55, .5, 4); poster("counter", cxm + .66, .6, .44, 6)

    # ------------------------------------------------------------------------- remaining colliders: walls, fixtures built at runtime
    collider("wall-left", x0 - .3, zb - .3, x0, zf + .3); collider("wall-right", x1, zb - .3, x1 + .3, zf + .3)
    collider("wall-back", x0 - .3, zb - .3, x1 + .3, zb); collider("wall-front", x0 - .3, zf, x1 + .3, zf + .3)
    collider("apps-rack", 3.32, .35, x1, 3.45)
    collider("about-corner", x0, -5.2, x0 + .38, -3.4)
    collider("window-display", x0, 4.35, -.2, zf)
    collider("floor-lamp-plant", x0, 3.7, -3.0, 4.65)
    collider("hifi-tower", cxm - cw_ / 2 - .62, czm - .55, cxm - cw_ / 2 - .18, czm - .12)
    for name, (px_, pz_, sc) in {"plant-lounge": (-3.38, -5.12, 1.5), "plant-window": (-1.2, -5.2, 1.25), "plant-counter": (3.45, -4.7, 1.9), "plant-door": (-3.3, 4.4, 1.5)}.items():
        anchors[name] = [px_, 0, pz_, sc]
    collider("plant-lounge", -3.62, -5.4, -3.12, -4.86); collider("plant-window", -1.42, -5.45, -.98, -4.95)

    # ------------------------------------------------------------------------- outside: storefront, facade, pavement, street (exterior.py)
    EXT.build(X, XF, L, anchors)

    # ------------------------------------------------------------------------- phase 16: hand-drawn wobble on long straight edges
    # (beams, trims, crates, shelves, counter, the storefront's frames and cornice, the facades across the street; not the walls, floor
    # and ceiling: their cells meet in T-junctions that a wobble would open). Drawn, not broken: a few millimetres inside, ~2 cm far away.
    # Inside, only up and down (horizontal members bend; no face moves toward the camera through the category labels, cards and covers
    # placed in front of it at runtime: the island's rail crossed its labels) and not near the walls (wall runs, ledges, frames, racks).
    wob = 0
    walls = ((0, x0), (0, x1), (2, zb), (2, zf), (1, H))     # (what touches the walls and the ceiling stays on them: shoplib.hand_wobble pins)
    for builder, mats, kw in () if os.environ.get("SHOP_WOBBLE") == "0" else ((B, ("wood", "pegboard", "cardboard", "metal_black"), dict(amp=.004, wavelength=2.6, max_edge=1.2, seed=161, pins=walls, axes=(0, 1, 0), vertical=1, calm=walls[:4])),
                              (B, ("wood_dark",), dict(amp=.006, wavelength=3.0, max_edge=1.4, seed=162, pins=walls, axes=(0, 1, 0), vertical=1, calm=walls[:4])),
                              (X, ("x_frame", "x_paint", "x_paint_red", "x_stone", "x_iron"), dict(amp=.004, wavelength=3.0, max_edge=1.4, seed=163)),
                              (XF, tuple(XF.parts), dict(amp=.02, wavelength=4.5, max_edge=2.0, seed=164, vertical=.7))):
        for m in mats:
            if m in builder.parts:
                wob += S.hand_wobble(builder.parts[m], **kw)
    log(f"hand wobble: {wob} vertices added on long edges")

    # ------------------------------------------------------------------------- objects
    lm_objs = B.objects(cols["LM"], "lm_")
    X.objects(cols["LMX"], "x_", merge="density")      # welded: coplanar wall cells unwrap as one island (no seams on the brick)
    for o in XF.objects(cols["FAR"], "far_"):
        o["unlit"] = True
        o.visible_shadow = False
    em_objs = E.objects(cols["EMIT"], "emit_")
    P.objects(cols["BAKEONLY"], "proxy_")
    for o in em_objs:
        o["unlit"] = True
    # markers: anchors and colliders as empties (exported as glTF nodes; extras carry the original names and values)
    for name, v in anchors.items():
        e = bpy.data.objects.new("anchor:" + name, None)
        e.empty_display_type = "ARROWS"; e.empty_display_size = .15
        e.location = Vector(S.to_blender(v[:3]).tolist())
        e["anchor"] = name
        if len(v) > 3:
            e["scale"] = float(v[3])
        cols["MARKERS"].objects.link(e)
    for c in colliders:
        e = bpy.data.objects.new("collider:" + c["name"], None)
        e.empty_display_type = "CUBE"
        cx_, cz_ = (c["x0"] + c["x1"]) / 2, (c["z0"] + c["z1"]) / 2
        e.location = Vector(S.to_blender([cx_, 1.0, cz_]).tolist())
        e.scale = Vector(((c["x1"] - c["x0"]) / 2, (c["z1"] - c["z0"]) / 2, 1.0))
        for k in ("x0", "z0", "x1", "z1"):
            e[k] = c[k]
        e["collider"] = c["name"]
        cols["MARKERS"].objects.link(e)
    # ------------------------------------------------------------------------- lights (bake): spots, world daylight
    for i, (pos, dirv, sp) in enumerate(spot_lights):
        ld = bpy.data.lights.new(f"spot{i}", "SPOT")
        ld.energy = 55                        # phase 9: the golden sun dominates; the track spots are a warm, dimmer accent
        ld.color = (1.0, .74, .5)
        ld.spot_size = math.radians(50)        # phase 8: wider, softer pools and soft shadow edges (painted light)
        ld.spot_blend = .78
        ld.shadow_soft_size = .09
        ob = bpy.data.objects.new(f"spot{i}", ld)
        ob.location = Vector(S.to_blender(pos).tolist())
        ob.rotation_mode = "QUATERNION"
        ob.rotation_quaternion = Vector(S.to_blender(dirv).tolist()).to_track_quat("-Z", "Y")
        cols["BAKEONLY"].objects.link(ob)
    # the sun (phase 9, golden late afternoon): low (~21 deg), golden (#ffb46a-ish) and strong, it comes in through the storefront and
    # lays long window-and-mullion patches across the floor and the crates; it lights the inside and the outside (no light linking).
    # The sky world is tinted violet-blue (exterior.sky_world), so whatever the sun misses sits in cool shade.
    ld = bpy.data.lights.new("sun", "SUN")
    ld.energy = SUN_ENERGY
    ld.color = SUN_COLOR
    ld.angle = math.radians(1.6)
    sun = bpy.data.objects.new("sun", ld)
    sun.rotation_mode = "QUATERNION"
    sun.rotation_quaternion = Vector(S.to_blender(SUN_DIR).tolist()).to_track_quat("-Z", "Y")
    cols["BAKEONLY"].objects.link(sun)
    log("scene:", sum(len(o.data.polygons) for o in lm_objs), "lightmapped polygons in", len(lm_objs), "materials;", len(anchors), "anchors;", len(colliders), "colliders")
    return anchors, colliders


# =================================================================================================== 3. bake
def setup_cycles(samples):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 6
    sc.cycles.diffuse_bounces = 4
    sc.cycles.glossy_bounces = 1
    sc.cycles.transmission_bounces = 1
    sc.cycles.sample_clamp_indirect = 6
    sc.cycles.seed = 3
    sc.render.threads_mode = "AUTO"
    sc.view_settings.view_transform = "Standard"


def join_lightmapped(collection="LM", name="shop_static"):
    objs = list(bpy.data.collections[collection].objects)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    return obj


def lightmap_uvs(obj, shape="AABB"):
    t0 = time.time()
    me = obj.data
    lm = me.uv_layers.new(name="LM")
    me.uv_layers.active = lm
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    factors = np.zeros(len(me.polygons), np.float32)
    me.attributes["lm_scale"].data.foreach_get("value", factors)
    n = S.scale_uv_islands(obj, "LM", factors)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="AXIS_ALIGNED", scale=True, margin_method="FRACTION", margin=.0022, shape_method=shape)
    bpy.ops.object.mode_set(mode="OBJECT")
    me.uv_layers["UV0"].active_render = True
    log(f"lightmap UVs: {len(me.polygons)} faces, {n} low-density islands, {time.time() - t0:.1f}s")


def bake(obj, size, samples):
    setup_cycles(samples)
    sc = bpy.context.scene
    img = bpy.data.images.new("lightmap_" + obj.name, size, size, alpha=True, float_buffer=True)
    nimg = bpy.data.images.new("lm_normal_" + obj.name, size, size, alpha=True, float_buffer=True)
    nodes = []
    for slot in obj.material_slots:
        nt = slot.material.node_tree
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = img
        nt.nodes.active = n
        nodes.append((nt, n))
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    sc.render.bake.margin = 8
    sc.render.bake.margin_type = "EXTEND"
    t0 = time.time()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer="LM", margin=8, margin_type="EXTEND", use_clear=True)
    bake_s = time.time() - t0
    log(f"bake {obj.name}: {size}px, {samples} samples, {bake_s:.0f}s")
    for nt, n in nodes:
        n.image = nimg
    sc.cycles.samples = 1
    bpy.ops.object.bake(type="NORMAL", normal_space="OBJECT", uv_layer="LM", margin=8, margin_type="EXTEND", use_clear=True)
    for nt, n in nodes:
        nt.nodes.remove(n)
    lm = np.array(img.pixels[:], np.float32).reshape(size, size, 4)
    nrm = np.array(nimg.pixels[:], np.float32).reshape(size, size, 4)
    return lm, nrm, bake_s


def denoise(lm, nrm, tag="lightmap"):
    """OIDN (Blender's compositor Denoise node, CPU) on the baked lightmap, with the baked normals as the guide."""
    size = lm.shape[0]
    src = bpy.data.images.new("dn_src", size, size, alpha=True, float_buffer=True)
    src.pixels.foreach_set(lm.ravel())
    nsrc = bpy.data.images.new("dn_nrm", size, size, alpha=True, float_buffer=True)
    nn = nrm.copy(); nn[..., :3] = nn[..., :3] * 2 - 1
    nsrc.pixels.foreach_set(nn.ravel())
    sc = bpy.data.scenes.new("denoise")
    cam = bpy.data.objects.new("dn_cam", bpy.data.cameras.new("dn_cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 1
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.resolution_percentage = 100
    sc.render.compositor_device = "CPU"
    sc.view_settings.view_transform = "Standard"
    ng = bpy.data.node_groups.new("dn", "CompositorNodeTree")
    sc.compositing_node_group = ng
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    a = ng.nodes.new("CompositorNodeImage"); a.image = src
    b = ng.nodes.new("CompositorNodeImage"); b.image = nsrc
    dn = ng.nodes.new("CompositorNodeDenoise")
    dn.inputs["HDR"].default_value = True
    out = ng.nodes.new("NodeGroupOutput")
    ng.links.new(a.outputs[0], dn.inputs["Image"])
    ng.links.new(b.outputs[0], dn.inputs["Normal"])
    ng.links.new(dn.outputs[0], out.inputs[0])
    path = os.path.join(CACHE, tag + "-denoised.exr")
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=sc.name)
    res = bpy.data.images.load(path, check_existing=False)
    outp = np.array(res.pixels[:], np.float32).reshape(size, size, res.channels)
    bpy.data.scenes.remove(sc)
    return outp[..., :3]


def encode_lightmap(lm_rgb, alpha):
    valid = alpha > .5
    peak = np.max(lm_rgb, axis=2)
    scale = float(np.percentile(peak[valid], 99.6)) if valid.any() else 1.0
    enc = S.linear_to_srgb(np.clip(lm_rgb / scale, 0, 1))
    return enc[::-1], scale        # rows top-down for saving


def _denoised(tag):
    """The cached denoised bake (rows bottom-up, as Blender stores images): `.npy` when present, else the EXR (converted once)."""
    npy = os.path.join(CACHE, tag + "-denoised.npy")
    if os.path.exists(npy):
        return np.load(npy).astype(np.float32)
    img = bpy.data.images.load(os.path.join(CACHE, tag + "-denoised.exr"), check_existing=False)
    a = np.array(img.pixels[:], np.float32).reshape(img.size[1], img.size[0], img.channels)[..., :3]
    np.save(npy, a.astype(np.float16))
    return a


def paint_lights(scale=None, scale_x=None):
    """Phase 11 (docs/ART_DIRECTION.md section 12): the painted light. Repaints the cached denoised bakes (interior + exterior atlases) with
    paint_light.py, using the exported raw GLB for the geometry, writes the shipped lightmaps and records their headroom in shop.json
    (`lightmap.painted`, `lightmapExt.painted`); the runtime then skips its cel ramp. `--stage paint` runs only this (~1.5 min)."""
    t0 = time.time()
    path = os.path.join(OUT, "shop.json")
    man = json.load(open(path))
    scale = scale or man["lightmap"]["scale"]
    scale_x = scale_x or man["lightmapExt"]["scale"]
    glb = PLIGHT.read_glb(os.path.join(CACHE, "shop-raw.glb"))
    for mesh, tag, kind, sc, key, files, q in (
            ("shop_static", "lightmap", "interior", scale, "lightmap", (("2048", "lightmap-2k.webp"), ("1024", "lightmap-1k.webp")), 92),
            ("shop_exterior", "lightmap-ext", "exterior", scale_x, "lightmapExt", (("1024", "lightmap-ext.webp"), ("512", "lightmap-ext-512.webp")), 90)):
        E = _denoised(tag)[::-1] / sc
        size = E.shape[0]
        tri = PLIGHT.triangles(glb[mesh])
        tid, bary = PLIGHT.rasterize(tri, size)
        out = PLIGHT.paint_light(E, tri, tid, bary, kind=kind, room={**ROOM, "counter": L["COUNTER"]} if kind == "interior" else None, log=log)
        K = float(max(1.0, np.percentile(out[tid >= 0].max(1), 99.8)))
        enc = S.linear_to_srgb(np.clip(out / K, 0, 1))
        for px, name in files:
            if int(px) > size and key == "lightmap":
                continue
            S.save_image(enc if int(px) == size else S.resize(enc, int(px)), os.path.join(OUT, name), q)
        man[key]["painted"] = {"headroom": round(K, 4), "note": "texel = painted light / (scale * headroom): paint_light.py folded the painter's ramp in"}
        log(f"painted {kind} light: {size}px, headroom {K:.3f}")
    man["materials"] = MATERIALS
    with open(path, "w") as f:
        json.dump(man, f, indent=1)
    log(f"paint lights: {time.time() - t0:.0f}s")


# =================================================================================================== 4. export
def export(anchors, colliders, lm_scale, bake_info, tex_sizes, ext_scale=None, volume=None, sky_strength=None):
    sc = bpy.context.scene
    for c in ("BAKEONLY", "VOLUME"):
        for o in list(bpy.data.collections[c].objects):
            bpy.data.objects.remove(o)
    raw = os.path.join(CACHE, "shop-raw.glb")
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.export_scene.gltf(filepath=raw, export_format="GLB", export_texcoords=True, export_normals=True, export_materials="EXPORT",
                              export_image_format="NONE", export_extras=True, export_yup=True, export_apply=True, export_lights=False,
                              export_cameras=False, use_selection=False, use_active_scene=True, export_animations=False)
    log("raw glb:", os.path.getsize(raw), "bytes")
    manifest = {
        "version": 1,
        "generatedBy": "scripts/blender/build_shop.py",
        "glb": "shop.glb",
        "lightmap": {"files": {"2048": "lightmap-2k.webp", "1024": "lightmap-1k.webp"}, "scale": round(lm_scale, 5), "gain": .9, "encoding": "srgb",
                     "note": "texel = srgb(irradiance / scale); the runtime multiplies by scale (and pi: three.js divides indirect diffuse by pi); gain = exposure trim of the bake vs the site's grade"},
        "lightmapExt": {"files": {"1024": "lightmap-ext.webp", "512": "lightmap-ext-512.webp"}, "scale": round(ext_scale or 1, 5), "gain": .5,
                        "note": "the exterior atlas (materials with lightmap: ext): daylight, sun + sky; not dimmed with the shop lights"},
        "volume": volume,
        "sky": {"map": "sky", "worldStrength": round(sky_strength or 0, 4), "sunDir": [round(float(v), 4) for v in SUN_DIR]},
        "materials": MATERIALS,
        "textures": {"dir": "tex", "ext": TEX_EXT, "lowSuffix": "-512", "low": low_list(), **placeholder_manifest()},
        "anchors": {k: [round(float(x), 4) for x in v] for k, v in anchors.items()},
        "colliders": colliders,
        "bake": bake_info,
    }
    with open(os.path.join(OUT, "shop.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    # credits
    lines = ["# Baked shop: texture credits", "", "Every source texture is CC0 1.0 (public domain dedication) from Poly Haven. The build",
             "(`scripts/blender/build_shop.py`, `exterior.py`) tints, composes and resizes them; the floor motif, rug pattern, CD spines,",
             "record stacks, pegboard, cardboard, awning stripes, foliage, the facades across the street (windows, shutters, shopfronts",
             "without lettering), the view through the back window and the sky (Blender's physical sky model + drawn clouds) are drawn",
             "by the build itself (original, no third-party artwork). Lightmaps and the light volume are baked from this repository's own scene.",
             "", "| Asset | Source | Authors | Licence | Used for |", "| --- | --- | --- | --- | --- |"]
    for d in sorted(os.listdir(PH)):
        p = os.path.join(PH, d, "info.json")
        if os.path.exists(p):
            i = json.load(open(p))
            lines.append(f"| {i['name']} (`{i['id']}`) | {i['url']} | {', '.join(i['authors'])} | CC0 1.0 | {i['use']} |")
    lines += ["", "Downloaded by `scripts/blender/fetch_textures.py` (Poly Haven API). No real album art, logo, poster or brand is used anywhere:",
              "covers and posters are painted at runtime by `src/scene/artwork.js` (original, fictional); the shop's fascia lettering is",
              "painted at runtime too (`src/scene/shop.js`)."]
    with open(os.path.join(OUT, "CREDITS.md"), "w") as f:
        f.write("\n".join(lines) + "\n")


# =================================================================================================== preview renders (development aid)
VIEWS = {   # three.js camera position, yaw / pitch (degrees, like look.js), vertical fov
    "home": ((0, 1.64, 3.0), 0, -2, 55), "counter": ((0, 1.64, 3.0), -35, -8, 40), "left": ((0, 1.64, 3.0), 40, -4, 55),
    "right": ((0, 1.64, 3.0), -50, -4, 55), "back": ((0, 1.64, 3.0), 0, 6, 40), "front": ((0, 1.64, -2.6), 180, 0, 60),
    "intro": ((.9, 1.6, 10.8), 4, 4, 46), "street": ((0, 1.64, 4.0), 180, 0, 60),
}


def preview(names, samples):
    setup_cycles(samples)
    sc = bpy.context.scene
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 960, 540
    sc.render.image_settings.file_format = "PNG"
    cam = bpy.data.objects.get("preview_cam") or bpy.data.objects.new("preview_cam", bpy.data.cameras.new("preview_cam"))
    if cam.name not in sc.collection.objects:
        sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.sensor_fit = "VERTICAL"
    cam.data.clip_start = .05
    for name in names:
        pos, yaw, pitch, fov = VIEWS[name]
        cam.data.angle = math.radians(fov)
        cam.location = Vector(S.to_blender(pos).tolist())
        y, p = math.radians(yaw), math.radians(pitch)
        fwd = np.array([-math.sin(y) * math.cos(p), math.sin(p), -math.cos(y) * math.cos(p)])
        cam.rotation_mode = "QUATERNION"
        cam.rotation_quaternion = Vector(S.to_blender(fwd).tolist()).to_track_quat("-Z", "Y")
        sc.render.filepath = os.path.join(CACHE, f"preview-{name}.png")
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        log(f"preview {name}: {time.time() - t0:.0f}s")


# =================================================================================================== main
def main():
    t_all = time.time()
    os.makedirs(OUT, exist_ok=True)
    tex_sizes = {}
    if args.stage in ("all", "textures"):
        t0 = time.time()
        tex_sizes = make_textures()
        log(f"textures: {len(tex_sizes)} files, {sum(tex_sizes.values()) / 1024:.0f} KB, {time.time() - t0:.0f}s")
        if args.stage == "textures":
            # phase 14: keep the shipped manifest in step (the material table and the low tier's texture list) without a re-bake
            path = os.path.join(OUT, "shop.json")
            if os.path.exists(path):
                man = json.load(open(path))
                man["materials"] = MATERIALS
                man["textures"].update({"ext": TEX_EXT, "low": low_list(), **placeholder_manifest()})
                with open(path, "w") as f:
                    json.dump(man, f, indent=1)
            return
    if args.stage == "paint":
        paint_lights()
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    anchors, colliders = build_scene()
    if args.stage in ("scene", "glb"):    # geometry checks: triangles per object; "glb" also unwraps and writes .cache/shop-test.glb
        for o in sorted(bpy.data.objects, key=lambda o: o.name):
            if o.type == "MESH":
                log(f"{o.name}: {sum(len(p.vertices) - 2 for p in o.data.polygons)} tris")
        if args.stage == "glb":
            lightmap_uvs(join_lightmapped("LM", "shop_static"))
            lightmap_uvs(join_lightmapped("LMX", "shop_exterior"), "CONCAVE")
            for c in ("BAKEONLY", "VOLUME"):
                for o in list(bpy.data.collections[c].objects):
                    bpy.data.objects.remove(o)
            bpy.ops.export_scene.gltf(filepath=os.path.join(CACHE, "shop-test.glb"), export_format="GLB", export_texcoords=True, export_normals=True,
                                      export_materials="EXPORT", export_image_format="NONE", export_extras=True, export_yup=True, export_apply=True,
                                      export_lights=False, export_cameras=False, use_selection=False, use_active_scene=True, export_animations=False)
        return
    # phase 9: the low golden sun skims over the street, so the facades across it (unlit, pre-shaded) leave the bake altogether: with
    # visible_shadow off they still shaded the storefront in Cycles. They are shown again for the export.
    far = list(bpy.data.collections["FAR"].objects)
    for o in far:
        o.hide_render = True
    sky_strength = EXT.render_sky(SUN_DIR, os.path.join(TEX, "sky." + TEX_EXT), CACHE)
    bpy.context.scene.world = EXT.sky_world(SUN_DIR, sky_strength, tint=SKY_TINT)
    log(f"sky: world strength {sky_strength:.3f}")
    if args.preview:
        preview(args.preview.split(","), args.preview_samples)
    if args.stage == "preview":
        return
    obj = join_lightmapped("LM", "shop_static")
    lightmap_uvs(obj)
    ext = join_lightmapped("LMX", "shop_exterior")
    lightmap_uvs(ext, "CONCAVE")          # (the facades are islands with holes: the openings' space is packed too)
    vol = VOL.build(L, bpy.data.collections["VOLUME"])
    size = args.lightmap
    ext_size = args.lightmap_ext or max(512, size // 2)
    lm, nrm, bake_s = bake(obj, size, args.samples)
    lmx, nrmx, bake_x = bake(ext, ext_size, max(16, args.samples * 2 // 3))
    t0 = time.time()
    proxies = [o for o in bpy.data.collections["BAKEONLY"].objects if o.type == "MESH"]
    vinfo, vraw = VOL.bake(vol, args.volume_samples or max(16, args.samples * 2 // 3), hide=proxies)
    bake_v = time.time() - t0
    log(f"bake light volume: {vinfo['n']}, {bake_v:.0f}s")
    t0 = time.time()
    den = denoise(lm, nrm, "lightmap")
    denx = denoise(lmx, nrmx, "lightmap-ext")
    log(f"denoise: {time.time() - t0:.0f}s")
    np.save(os.path.join(CACHE, "lightmap-denoised.npy"), den.astype(np.float16))
    np.save(os.path.join(CACHE, "lightmap-ext-denoised.npy"), denx.astype(np.float16))
    # the scales of the encoding (the shipped atlases are written by paint_lights after the export: phase 11)
    _, scale = encode_lightmap(den, lm[..., 3])
    _, scale_x = encode_lightmap(denx, lmx[..., 3])
    volume = VOL.encode(vinfo, VOL.to_grid(vinfo, vraw), scale, os.path.join(OUT, "light-volume.webp"))
    bake_info = {"size": size, "samples": args.samples, "seconds": round(bake_s), "exterior": {"size": ext_size, "seconds": round(bake_x)},
                 "volume": {"seconds": round(bake_v)}, "denoise": "OIDN (compositor, normal guide)", "blender": bpy.app.version_string,
                 "faces": len(obj.data.polygons), "facesExterior": len(ext.data.polygons)}
    for o in far:
        o.hide_render = False
    export(anchors, colliders, scale, bake_info, tex_sizes, ext_scale=scale_x, volume=volume, sky_strength=sky_strength)
    paint_lights(scale, scale_x)
    log(f"done in {time.time() - t_all:.0f}s")


main()
