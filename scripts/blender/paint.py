"""Painted-texture filters for the baked shop (phase 8: "soft painted, like hand-painted anime film backgrounds").

Pure numpy (no bpy): build_shop.py / exterior.py run every albedo through `paintify` before saving it, so the CC0 photo textures and the
drawn ones (tiles, rug, facades...) read as gouache / watercolour paint: simplified detail (a soft generalised Kuwahara filter: flat
patches with kept edges), a slight hand wobble on drawn shapes, broad brush strokes along a chosen direction, gentle warm / cool colour
variation, a soft value posterisation (painted planes of light) and a little pigment pooling at the edges of the patches.
All filters wrap around, so tileable textures stay tileable. Deterministic (fixed seeds).

Inputs and outputs are HxWx3 float arrays in display (sRGB) encoding, 0..1: painters mix in perceptual space.
"""
import numpy as np

LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)


def _smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def _box_fwd(a, r):
    """Mean over the window [y, y + r] x [x, x + r] (wraps)."""
    acc = a.copy()
    for k in range(1, r + 1):
        acc += np.roll(a, -k, axis=1)
    out = acc.copy()
    for k in range(1, r + 1):
        out += np.roll(acc, -k, axis=0)
    return out / float((r + 1) ** 2)


def kuwahara(a, r, sharp=8.0):
    """Generalised (soft) Kuwahara: each pixel takes the mean of its four (r+1)^2 quadrants, weighted toward the flattest ones. Flattens
    texture noise into paint patches while edges stay put (a pixel near an edge takes the quadrant on its own side)."""
    if r < 1:
        return a
    a = a.astype(np.float32)
    m = _box_fwd(a, r)
    m2 = _box_fwd(a * a, r)
    num = np.zeros_like(a)
    den = np.zeros(a.shape[:2], np.float32)
    for sy in (0, r):
        for sx in (0, r):
            mu = np.roll(np.roll(m, sy, 0), sx, 1)
            var = np.maximum((np.roll(np.roll(m2, sy, 0), sx, 1) - mu * mu).sum(-1), 0)
            w = 1.0 / (1e-4 + var * 1e3) ** (sharp / 4)
            num += mu * w[..., None]
            den += w
    return num / den[..., None]


def noise2(h, w, cy, cx, seed):
    """Tileable value noise, 0..1, cx lattice cells across the width and cy down the height (anisotropic when cx != cy)."""
    rng = np.random.default_rng(seed)
    g = rng.random((cy, cx)).astype(np.float32)

    def axis(n, cells):
        t = np.linspace(0, cells, n, endpoint=False, dtype=np.float32)
        i0 = np.floor(t).astype(int)
        f = t - i0
        return i0, (i0 + 1) % cells, f * f * (3 - 2 * f)
    y0, y1, fy = axis(h, cy)
    x0, x1, fx = axis(w, cx)
    a = g[np.ix_(y0, x0)]; b = g[np.ix_(y0, x1)]; c = g[np.ix_(y1, x0)]; d = g[np.ix_(y1, x1)]
    fx = fx[None, :]; fy = fy[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm2(h, w, cy, cx, seed, octaves=3, gain=0.5):
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += noise2(h, w, cy * 2 ** o, cx * 2 ** o, seed + 31 * o) * amp
        tot += amp
        amp *= gain
    return out / tot


def strokes(h, w, seed, axis="x", along=3, across=40, octaves=3):
    """Brush strokes: noise stretched along `axis` ("x", "y" or None for round dabs), 0..1."""
    if axis == "x":
        return fbm2(h, w, across, along, seed, octaves)
    if axis == "y":
        return fbm2(h, w, along, across, seed, octaves)
    return fbm2(h, w, across, across, seed, octaves)


def dabs(h, w, seed, along=10, across=40, axis="x", wobble=.35):
    """Brush dabs: a jittered cellular field (each cell = one dab with its own random value and hue offset, crisp but wobbly edges),
    stretched along `axis`. Returns (value, hue) fields in -0.5..0.5. Tileable: `along` / `across` are dab counts over the texture."""
    rng = np.random.default_rng(seed)
    if axis == "y":
        nx, ny = across, along
    elif axis == "x":
        nx, ny = along, across
    else:
        nx = ny = across
    jit = rng.random((ny, nx, 2)).astype(np.float32)
    val = rng.random((ny, nx)).astype(np.float32) - .5
    hue = rng.random((ny, nx)).astype(np.float32) - .5
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    # cell coordinates, with a smooth wobble so the dab boundaries look brushed rather than polygonal
    u = xx / w * nx + (fbm2(h, w, max(1, ny // 2), max(1, nx // 2), seed + 1, 2) - .5) * 2 * wobble
    v = yy / h * ny + (fbm2(h, w, max(1, ny // 2), max(1, nx // 2), seed + 2, 2) - .5) * 2 * wobble
    iu, iv = np.floor(u).astype(int), np.floor(v).astype(int)
    best = np.full((h, w), 1e9, np.float32)
    out_v = np.zeros((h, w), np.float32)
    out_h = np.zeros((h, w), np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cu, cv = iu + dx, iv + dy
            cx, cy = cu % nx, cv % ny
            px = cu + jit[cy, cx, 0]
            py = cv + jit[cy, cx, 1]
            d = (u - px) ** 2 + (v - py) ** 2
            m = d < best
            best = np.where(m, d, best)
            out_v = np.where(m, val[cy, cx], out_v)
            out_h = np.where(m, hue[cy, cx], out_h)
    return out_v, out_h


def _blur1(a):
    """3x3 tent blur (wraps): softens dab edges to a painted, not pixel-hard, boundary."""
    b = (np.roll(a, 1, 0) + 2 * a + np.roll(a, -1, 0)) / 4
    return (np.roll(b, 1, 1) + 2 * b + np.roll(b, -1, 1)) / 4


def warp(a, amp, cells, seed):
    """Hand wobble: displace the image by a smooth tileable offset field of +-amp pixels (bilinear, wraps)."""
    if amp <= 0:
        return a
    h, w = a.shape[:2]
    cy = max(1, round(cells * h / max(h, w))); cx = max(1, round(cells * w / max(h, w)))
    dx = (fbm2(h, w, cy, cx, seed, 2) - .5) * 2 * amp
    dy = (fbm2(h, w, cy, cx, seed + 7, 2) - .5) * 2 * amp
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    sx, sy = xx + dx, yy + dy
    x0 = np.floor(sx).astype(int); y0 = np.floor(sy).astype(int)
    fx = (sx - x0)[..., None]; fy = (sy - y0)[..., None]
    x0 %= w; y0 %= h
    x1 = (x0 + 1) % w; y1 = (y0 + 1) % h
    return (a[y0, x0] * (1 - fx) + a[y0, x1] * fx) * (1 - fy) + (a[y1, x0] * (1 - fx) + a[y1, x1] * fx) * fy


def soft_posterize(a, levels=5, softness=.3, amount=.3):
    """Pull the value toward `levels` flat steps (soft edges between them): painted planes of light. Hue and chroma are kept."""
    if amount <= 0:
        return a
    lum = np.maximum((a * LUMA).sum(-1), 1e-4)
    x = lum * levels
    i = np.floor(x)
    f = x - i
    q = (i + _smooth(.5 - softness / 2, .5 + softness / 2, f)) / levels
    k = 1 + amount * (q / lum - 1)
    return a * k[..., None]


def paintify(srgb, *, kuwa=3, kuwa2=0, wobble=0.0, wobble_cells=8, stroke=.06, axis="x", along=3, across=40, tint=.035,
             tint_cells=3, value_var=.05, poster=.25, levels=5, pool=.05, detail=.0, flatten=.0, dab=.0, dab_hue=.0, dab_along=10,
             dab_across=40, dab2=.0, dab_soft=1, seed=0):
    """The painted look for one albedo (see the module docstring). Every amount can be 0.
    kuwa / kuwa2: Kuwahara radii (two passes = broader patches); wobble: hand wobble in px; stroke: brush-stroke value modulation;
    tint: warm / cool hue drift over `tint_cells` blotches; value_var: broad value blotches; poster: soft value posterisation;
    pool: pigment pooling (darker rims on the patches); detail: how much of the original fine detail comes back (0 = fully painted);
    flatten: pull every pixel toward the texture's mean colour (simpler, more graphic fields)."""
    a = np.clip(srgb.astype(np.float32), 0, 1)
    h, w = a.shape[:2]
    src = a
    if wobble > 0:
        a = warp(a, wobble, wobble_cells, seed + 101)
    if flatten > 0:
        a = a + (a.reshape(-1, 3).mean(0)[None, None] - a) * flatten
    a = kuwahara(a, kuwa)
    if kuwa2:
        a = kuwahara(a, kuwa2)
    if detail > 0:
        a = a + (src - kuwahara(src, max(1, kuwa))) * detail
    if pool > 0:
        lum = (a * LUMA).sum(-1)
        gy, gx = np.gradient(lum)
        g = np.sqrt(gx * gx + gy * gy)
        a = a * (1 - pool * _smooth(.004, .03, g))[..., None]
    a = soft_posterize(a, levels, .35, poster)
    cy = max(1, round(tint_cells * h / max(h, w))); cx = max(1, round(tint_cells * w / max(h, w)))
    if tint > 0:
        t = (fbm2(h, w, cy, cx, seed + 3, 3) - .5) * 2           # -1 cool .. +1 warm
        a = a * (1 + tint * t[..., None] * np.array([1.0, .25, -1.0], np.float32))
    if value_var > 0:
        v = fbm2(h, w, cy * 2, cx * 2, seed + 5, 3) - .5
        a = a * (1 + value_var * 2 * v[..., None])
    if stroke > 0:
        s = strokes(h, w, seed + 11, axis, along, across) - .5
        a = a * (1 + stroke * 2 * s[..., None])
    if dab > 0 or dab_hue > 0:
        dv, dh = dabs(h, w, seed + 21, dab_along, dab_across, axis)
        if dab2 > 0:                                                # a second, finer layer of dabs over the first
            dv2, dh2 = dabs(h, w, seed + 23, dab_along * 2, dab_across * 2, axis)
            dv, dh = dv + dv2 * dab2, dh + dh2 * dab2
        for _ in range(dab_soft):
            dv, dh = _blur1(dv), _blur1(dh)
        a = a * (1 + dab * 2 * dv[..., None]) * (1 + dab_hue * 2 * dh[..., None] * np.array([1.0, .3, -1.0], np.float32))
    return np.clip(a, 0, 1)


def paint_normal(nrm, k=.35, r=2):
    """Painted surfaces keep only the broad relief: flatten a tangent-space normal map (0..1) and smooth its micro detail."""
    a = nrm.astype(np.float32) * 2 - 1
    a = kuwahara(a * .5 + .5, r) * 2 - 1 if r else a
    a[..., :2] *= k
    a /= np.linalg.norm(a, axis=-1, keepdims=True) + 1e-6
    return a * .5 + .5


# Per-texture settings (texture file name -> paintify / paint_normal arguments), tuned at the resolution each file is saved at.
# Directions follow the texture's grain: "x" = along the image width, "y" = along its height, None = round dabs.
PRESETS = {
    # interior
    "plaster":   dict(kuwa=4, kuwa2=3, axis=None, stroke=0, tint=.06, tint_cells=4, value_var=.06, poster=.12, pool=.02, flatten=.3,
                      dab=.022, dab_hue=.02, dab_along=24, dab_across=24, dab2=.7, dab_soft=3, seed=1),
    "floor":     dict(kuwa=3, wobble=2.5, wobble_cells=10, axis=None, stroke=0, tint=.04, value_var=.04, poster=.1, pool=.06, flatten=.1,
                      dab=.02, dab_hue=.018, dab_across=26, dab2=.6, dab_soft=3, seed=2),
    "ceiling":   dict(kuwa=2, wobble=1.2, axis=None, stroke=0, tint=.03, value_var=.03, poster=0, pool=.03, flatten=.2,
                      dab=.015, dab_hue=.012, dab_across=10, dab2=.5, dab_soft=2, seed=3),
    "wood":      dict(kuwa=4, kuwa2=2, axis="x", stroke=0, tint=.04, value_var=.05, poster=.25, pool=.05, flatten=.3,
                      dab=.07, dab_hue=.04, dab_along=5, dab_across=34, dab2=.5, seed=4),
    "wood-dark": dict(kuwa=4, kuwa2=2, axis="y", stroke=0, tint=.04, value_var=.04, poster=.25, pool=.05, flatten=.35,
                      dab=.08, dab_hue=.04, dab_along=5, dab_across=34, dab2=.5, seed=5),
    "leather":   dict(kuwa=5, kuwa2=3, axis=None, stroke=0, tint=.04, value_var=.06, poster=.25, pool=.05, flatten=.3,
                      dab=.06, dab_hue=.04, dab_across=12, dab2=.6, seed=6),
    "rug":       dict(kuwa=2, wobble=2.0, wobble_cells=12, axis=None, stroke=0, tint=.04, value_var=.05, poster=.1, pool=.06,
                      dab=.04, dab_hue=.03, dab_across=30, dab2=.5, dab_soft=2, seed=7),
    "cardboard": dict(kuwa=3, axis="x", stroke=0, tint=.04, value_var=.06, poster=.2, pool=.03, flatten=.3,
                      dab=.05, dab_hue=.03, dab_along=6, dab_across=20, dab2=.5, seed=8),
    "pegboard":  dict(kuwa=1, wobble=.8, axis=None, stroke=0, tint=.04, value_var=.06, poster=.15, pool=.04, flatten=.2,
                      dab=.04, dab_hue=.03, dab_across=12, dab2=.5, dab_soft=2, seed=9),
    "spines":    dict(kuwa=1, wobble=1.0, axis="y", stroke=0, tint=.03, value_var=.04, poster=.1, pool=.05, dab=.04, dab_hue=.02,
                      dab_along=6, dab_across=40, seed=10),
    "stack":     dict(kuwa=1, wobble=1.0, axis="x", stroke=0, tint=.03, value_var=.05, poster=.1, pool=.04, dab=.05, dab_hue=.03,
                      dab_along=8, dab_across=50, seed=11),
    # outside (exterior.py)
    "x-brick":   dict(kuwa=3, wobble=1.5, axis="x", stroke=0, tint=.05, value_var=.05, poster=.15, pool=.07, flatten=.35,
                      dab=.05, dab_hue=.04, dab_along=10, dab_across=30, dab2=.5, seed=21),
    "x-paint":   dict(kuwa=2, axis="x", stroke=0, tint=.0, value_var=.03, poster=0, pool=0, flatten=.3, dab=.03, dab_along=6,
                      dab_across=24, dab2=.5, dab_soft=2, seed=22),
    "x-stone":   dict(kuwa=3, axis=None, stroke=0, tint=.04, value_var=.05, poster=.15, pool=.04, flatten=.4, dab=.03, dab_hue=.02,
                      dab_across=16, dab2=.5, dab_soft=2, seed=23),
    "x-pave":    dict(kuwa=3, wobble=1.5, axis=None, stroke=0, tint=.05, value_var=.05, poster=.12, pool=.06, flatten=.35,
                      dab=.03, dab_hue=.025, dab_across=26, dab2=.5, dab_soft=2, seed=24),
    "x-asphalt": dict(kuwa=3, kuwa2=2, axis="x", stroke=0, tint=.04, value_var=.06, poster=.1, pool=.02, flatten=.4,
                      dab=.03, dab_hue=.02, dab_along=8, dab_across=24, dab2=.5, dab_soft=2, seed=25),
    "x-bark":    dict(kuwa=3, axis="y", stroke=0, tint=.04, value_var=.05, poster=.25, pool=.05, flatten=.3, dab=.06, dab_hue=.03,
                      dab_along=6, dab_across=24, seed=26),
    "x-leaves":  dict(kuwa=2, axis=None, stroke=0, tint=.06, value_var=.05, poster=.2, pool=.05, dab=.05, dab_hue=.05,
                      dab_across=24, dab2=.5, seed=27),
    "x-awning":  dict(kuwa=2, wobble=1.5, axis="y", stroke=0, tint=.03, value_var=.04, poster=0, pool=.05, flatten=.15,
                      dab=.03, dab_hue=.02, dab_along=6, dab_across=24, dab_soft=2, seed=28),
    "x-facades": dict(kuwa=1, wobble=1.2, wobble_cells=24, axis="y", stroke=0, tint=.05, tint_cells=6, value_var=.04, poster=.1,
                      pool=.06, dab=.04, dab_hue=.03, dab_along=24, dab_across=90, dab_soft=1, seed=29),
    "street":    dict(kuwa=2, wobble=1.0, axis="y", stroke=0, tint=.04, value_var=.04, poster=.1, pool=.04, dab=.03, dab_hue=.02,
                      dab_along=10, dab_across=40, seed=30),
}
# normal maps: painted surfaces keep their broad relief only (slopes x k, micro detail smoothed by a radius-r Kuwahara)
NORMALS = {"plaster-n": (.35, 2), "floor-n": (.6, 1), "wood-n": (.45, 2), "leather-n": (.4, 3), "rug-n": (.5, 1),
           "x-brick-n": (.6, 1), "x-pave-n": (.5, 2), "x-bark-n": (.55, 1)}


def apply(name, a):
    """The painted version of a texture about to be saved (unchanged when the name has no preset)."""
    if name in PRESETS:
        return paintify(a, **PRESETS[name])
    if name in NORMALS:
        k, r = NORMALS[name]
        return paint_normal(a, k, r)
    return a
