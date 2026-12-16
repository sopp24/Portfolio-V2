"""Painted-texture filters for the baked shop (phase 8: "soft painted, like hand-painted anime film backgrounds").

Pure numpy (no bpy): build_shop.py / exterior.py run every albedo through `paintify` before saving it, so the CC0 photo textures and the
drawn ones (tiles, rug, facades...) read as gouache / watercolour paint: simplified detail (a soft generalised Kuwahara filter: flat
patches with kept edges), a slight hand wobble on drawn shapes, broad brush strokes along a chosen direction, gentle warm / cool colour
variation, a soft value posterisation (painted planes of light) and a little pigment pooling at the edges of the patches.
All filters wrap around, so tileable textures stay tileable. Deterministic (fixed seeds).

Inputs and outputs are HxWx3 float arrays in display (sRGB) encoding, 0..1: painters mix in perceptual space.
"""
import math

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
             dab_across=40, dab2=.0, dab_soft=1, sat=.0, warmcool=.0, bevel=.0, bevel_r=2, stroke2=.0, smear=0, seed=0):
    """The painted look for one albedo (see the module docstring). Every amount can be 0.
    kuwa / kuwa2: Kuwahara radii (two passes = broader patches); wobble: hand wobble in px; stroke: brush-stroke value modulation;
    tint: warm / cool hue drift over `tint_cells` blotches; value_var: broad value blotches; poster: soft value posterisation;
    pool: pigment pooling (darker rims on the patches); detail: how much of the original fine detail comes back (0 = fully painted);
    flatten: pull every pixel toward the texture's mean colour (simpler, more graphic fields).
    Phase 9 ("playable animated film"): sat: saturation boost; warmcool: the lights of the texture lean warm and its darks cool;
    bevel: a painted edge highlight on the upper-left side of every value edge and a darker crevice on the other side (bevel_r: its
    width in px); stroke2: soft, visible brush strokes (long thin dabs along `axis`, a second hand over the dabs); smear: drag the
    paint along `axis` over this many px first (photo grain and knots melt into long, simple strokes)."""
    a = np.clip(srgb.astype(np.float32), 0, 1)
    h, w = a.shape[:2]
    src = a
    if wobble > 0:
        a = warp(a, wobble, wobble_cells, seed + 101)
    if smear > 0 and axis in ("x", "y"):
        ax = 1 if axis == "x" else 0
        acc = a.copy()
        for k in range(1, smear + 1):
            acc += np.roll(a, k, ax) + np.roll(a, -k, ax)
        a = acc / (2 * smear + 1)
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
    if stroke2 > 0:
        sv, sh = dabs(h, w, seed + 31, max(2, dab_along // 2), dab_across * 3, axis, wobble=.5)
        sv, sh = _blur1(_blur1(sv)), _blur1(sh)
        a = a * (1 + stroke2 * 2 * sv[..., None]) * (1 + stroke2 * sh[..., None] * np.array([1.0, .3, -1.0], np.float32))
    if bevel > 0:
        lum = (a * LUMA).sum(-1)
        b = lum
        for _ in range(bevel_r):
            b = _blur1(b)
        d = (np.roll(np.roll(b, bevel_r, 0), bevel_r, 1) - np.roll(np.roll(b, -bevel_r, 0), -bevel_r, 1))   # up-left minus down-right
        e = np.clip(d * 18, -1, 1)
        hi = np.clip(-e, 0, 1)[..., None] * np.array([1.0, .96, .86], np.float32)                     # warm highlight
        lo = np.clip(e, 0, 1)[..., None] * np.array([.86, .86, 1.0], np.float32)                      # cool crevice
        a = a * (1 + bevel * hi) * (1 - bevel * .8 * lo)
    if warmcool > 0:
        lum = (a * LUMA).sum(-1)
        t = np.clip((lum - lum.mean()) / (lum.std() * 2 + 1e-4), -1, 1)[..., None]
        a = a * (1 + warmcool * t * np.array([1.0, .2, -1.0], np.float32))
    if sat > 0:
        lum = (a * LUMA).sum(-1)[..., None]
        a = lum + (a - lum) * (1 + sat)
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
    # interior (phase 9: flatter fields, broader Kuwahara, visible soft strokes, painted bevels on drawn shapes, warmer lights / cooler darks,
    # a little more saturation)
    # phase 11 (pure painted background): plaster in soft mottled washes, the floor's motif hand-drawn and softer, a matt painted ceiling
    "plaster":   dict(kuwa=5, kuwa2=4, axis=None, stroke=0, tint=.06, tint_cells=3, value_var=.06, poster=.12, pool=.02, flatten=.65,
                      dab=.014, dab_hue=.012, dab_along=12, dab_across=12, dab2=.6, dab_soft=3, stroke2=.02, sat=.06, warmcool=.02, seed=1),
    "floor":     dict(kuwa=4, kuwa2=3, wobble=4.0, wobble_cells=10, axis=None, stroke=0, tint=.06, value_var=.05, poster=.1, pool=.06,
                      flatten=.3, dab=.035, dab_hue=.03, dab_across=18, dab2=.6, dab_soft=3, stroke2=.03, bevel=.06, bevel_r=2, sat=.1,
                      warmcool=.04, seed=2),
    "ceiling":   dict(kuwa=4, wobble=2.0, axis=None, stroke=0, tint=.05, value_var=.05, poster=0, pool=.02, flatten=.45,
                      dab=.03, dab_hue=.02, dab_across=8, dab2=.5, dab_soft=3, stroke2=.02, bevel=.05, sat=.06, seed=3),
    "wood":      dict(smear=10, kuwa=6, kuwa2=4, axis="x", stroke=0, tint=.05, value_var=.04, poster=.3, pool=.05, flatten=.5,
                      dab=.06, dab_hue=.05, dab_along=4, dab_across=26, dab2=.4, stroke2=.05, bevel=.1, sat=.14, warmcool=.06, seed=4),
    "wood-dark": dict(smear=22, kuwa=6, kuwa2=4, axis="y", stroke=0, tint=.05, value_var=.04, poster=.3, pool=.05, flatten=.6,
                      dab=.06, dab_hue=.05, dab_along=4, dab_across=26, dab2=.4, stroke2=.05, bevel=.08, sat=.1, warmcool=.06, seed=5),
    "leather":   dict(kuwa=6, kuwa2=4, axis=None, stroke=0, tint=.05, value_var=.05, poster=.3, pool=.05, flatten=.45,
                      dab=.06, dab_hue=.05, dab_across=10, dab2=.5, stroke2=.03, bevel=.1, sat=.12, warmcool=.06, seed=6),
    "rug":       dict(kuwa=3, wobble=2.5, wobble_cells=12, axis=None, stroke=0, tint=.05, value_var=.05, poster=.15, pool=.08,
                      dab=.04, dab_hue=.03, dab_across=26, dab2=.5, dab_soft=2, bevel=.12, sat=.12, warmcool=.04, seed=7),
    "cardboard": dict(kuwa=4, axis="x", stroke=0, tint=.05, value_var=.05, poster=.25, pool=.03, flatten=.45,
                      dab=.05, dab_hue=.04, dab_along=5, dab_across=16, dab2=.4, stroke2=.04, sat=.14, warmcool=.05, seed=8),
    "pegboard":  dict(kuwa=1, wobble=1.0, axis=None, stroke=0, tint=.05, value_var=.05, poster=.2, pool=.04, flatten=.3,
                      dab=.04, dab_hue=.03, dab_across=12, dab2=.5, dab_soft=2, bevel=.15, bevel_r=1, sat=.12, seed=9),
    "spines":    dict(kuwa=1, wobble=1.0, axis="y", stroke=0, tint=.03, value_var=.04, poster=.15, pool=.05, dab=.04, dab_hue=.02,
                      dab_along=6, dab_across=40, bevel=.1, bevel_r=1, sat=.12, seed=10),
    "stack":     dict(kuwa=1, wobble=1.0, axis="x", stroke=0, tint=.03, value_var=.05, poster=.15, pool=.04, dab=.05, dab_hue=.03,
                      dab_along=8, dab_across=50, bevel=.1, bevel_r=1, sat=.12, seed=11),
    # outside (exterior.py)
    "x-brick":   dict(kuwa=4, wobble=1.8, axis="x", stroke=0, tint=.06, value_var=.05, poster=.2, pool=.08, flatten=.45,
                      dab=.05, dab_hue=.04, dab_along=10, dab_across=30, dab2=.5, bevel=.14, sat=.14, warmcool=.05, seed=21),
    "x-paint":   dict(kuwa=3, axis="x", stroke=0, tint=.0, value_var=.03, poster=0, pool=0, flatten=.4, dab=.035, dab_along=6,
                      dab_across=24, dab2=.5, dab_soft=2, stroke2=.03, sat=.1, seed=22),
    "x-stone":   dict(kuwa=4, axis=None, stroke=0, tint=.05, value_var=.05, poster=.2, pool=.04, flatten=.5, dab=.035, dab_hue=.025,
                      dab_across=16, dab2=.5, dab_soft=2, bevel=.1, sat=.1, warmcool=.05, seed=23),
    "x-pave":    dict(kuwa=4, wobble=1.8, axis=None, stroke=0, tint=.06, value_var=.05, poster=.15, pool=.07, flatten=.45,
                      dab=.035, dab_hue=.03, dab_across=24, dab2=.5, dab_soft=2, bevel=.14, sat=.12, warmcool=.05, seed=24),
    "x-asphalt": dict(kuwa=4, kuwa2=3, axis="x", stroke=0, tint=.05, value_var=.06, poster=.1, pool=.02, flatten=.5,
                      dab=.035, dab_hue=.025, dab_along=8, dab_across=24, dab2=.5, dab_soft=2, stroke2=.03, sat=.08, seed=25),
    "x-bark":    dict(smear=6, kuwa=4, axis="y", stroke=0, tint=.05, value_var=.05, poster=.3, pool=.05, flatten=.4, dab=.06, dab_hue=.03,
                      dab_along=6, dab_across=24, bevel=.12, sat=.1, seed=26),
    "x-leaves":  dict(kuwa=3, axis=None, stroke=0, tint=.07, value_var=.05, poster=.3, pool=.06, dab=.05, dab_hue=.06,
                      dab_across=24, dab2=.5, bevel=.15, sat=.18, warmcool=.08, seed=27),
    "x-awning":  dict(kuwa=3, wobble=1.8, axis="y", stroke=0, tint=.03, value_var=.04, poster=0, pool=.05, flatten=.2,
                      dab=.03, dab_hue=.02, dab_along=6, dab_across=24, dab_soft=2, stroke2=.03, sat=.12, seed=28),
    "x-facades": dict(kuwa=2, wobble=1.4, wobble_cells=24, axis="y", stroke=0, tint=.06, tint_cells=6, value_var=.04, poster=.15,
                      pool=.07, dab=.04, dab_hue=.035, dab_along=24, dab_across=90, dab_soft=1, bevel=.1, bevel_r=1, sat=.12,
                      warmcool=.05, seed=29),
    "street":    dict(kuwa=2, wobble=1.0, axis="y", stroke=0, tint=.04, value_var=.04, poster=.15, pool=.04, dab=.03, dab_hue=.02,
                      dab_along=10, dab_across=40, sat=.1, seed=30),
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


# =================================================================================================== phase 9: the painted sky
def _blur(a, r):
    """Separable box blur, three passes (~gaussian), wraps horizontally, clamps vertically. a: HxW or HxWxC."""
    out = a.astype(np.float32)
    for _ in range(3):
        acc = out.copy()
        for k in range(1, r + 1):
            acc += np.roll(out, k, 1) + np.roll(out, -k, 1)
        out = acc / (2 * r + 1)
        pad = np.concatenate([np.repeat(out[:1], r, 0), out, np.repeat(out[-1:], r, 0)], 0)
        acc = np.zeros_like(out)
        for k in range(0, 2 * r + 1):
            acc += pad[k:k + out.shape[0]]
        out = acc / (2 * r + 1)
    return out


def _hex(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)


def painted_sky(W=2048, H=1024, sun_dir=(.30, -.36, -.88), seed=9):
    """A painted summer-afternoon sky as an equirect panorama (sRGB, HxWx3; u grows to the right of a viewer facing -z, the centre column
    looks along -z, the top row is the zenith; the lower half is a warm grey hidden behind the buildings). Original, drawn here:
    a cream-to-blue gradient warmer round the sun, a soft glow, flat strata near the horizon and big cumulus built from billows
    (a height field of spheres), cel-shaded in three soft tones (cream-white lit tops, pale grey half-tones, lavender-grey undersides) with a warm rim
    where the sun is behind them, then painted (Kuwahara + brush dabs)."""
    rng = np.random.default_rng(seed)
    sd = -np.asarray(sun_dir, np.float64)
    sd /= np.linalg.norm(sd)
    sun_el = math.asin(sd[1])
    sun_az = math.atan2(-sd[0], sd[2])                     # 0 = +z (behind a viewer facing -z), +90 deg = -x
    sun_col = (sun_az / (2 * math.pi) % 1) * W
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    el = (.5 - (yy + .5) / H) * math.pi                     # elevation (rad)
    az = (xx + .5) / W * 2 * math.pi
    daz = np.angle(np.exp(1j * (az - sun_az * 1.0)))       # signed azimuth to the sun, -pi..pi
    near_sun = np.cos(daz) * .5 + .5                        # 1 toward the sun, 0 opposite
    e = np.clip(el / (math.pi / 2), 0, 1)
    # ---- gradient (painters mix in display space)
    # phase 9b: a bright summer late afternoon: a clear blue sky, only a narrow warm cream band at the horizon toward the sun
    hor_sun, hor_far = _hex("#fbeccb"), _hex("#e2ebf0")      # warm cream toward the sun, pale blue-white away from it
    mid_sun, mid_far = _hex("#cfe0ea"), _hex("#8fbde9")
    top = _hex("#3c7bd0")
    hor = hor_far + (hor_sun - hor_far) * near_sun[..., None] ** 1.5
    mid = mid_far + (mid_sun - mid_far) * near_sun[..., None] ** 3
    t1 = _smooth(0, .14, e)[..., None]
    t2 = _smooth(.08, .7, e)[..., None]
    sky = hor + (mid - hor) * t1
    sky = sky + (top - sky) * t2
    # sun glow (no disc: the window frames would clip it), wide and soft
    cosang = np.cos(el) * math.cos(sun_el) * np.cos(daz) + np.sin(el) * math.sin(sun_el)
    ang = np.arccos(np.clip(cosang, -1, 1))
    glow = np.exp(-(ang / .2) ** 2) * .5 + np.exp(-(ang / .55) ** 2) * .18
    sky = sky + (_hex("#fff3d6") - sky) * np.clip(glow, 0, 1)[..., None]
    # ---- flat strata: thin warm streaks near the horizon
    for _ in range(9):
        c = rng.random() * W
        r_el = math.radians(2 + rng.random() * 9)
        w = W * (.06 + rng.random() * .12)
        hgt = H * (.004 + rng.random() * .006)
        row = (.5 - r_el / math.pi) * H
        dx = (xx - c + W / 2) % W - W / 2
        m = np.exp(-(dx / w) ** 2 * 2.5) * np.exp(-((yy - row) / hgt) ** 2)
        m = np.clip(m * 1.6, 0, 1) * (.35 + .4 * rng.random())
        tone = _hex("#fff1dc") + (_hex("#eef1f6") - _hex("#fff1dc")) * (1 - near_sun)[..., None]
        sky = sky + (tone - sky) * m[..., None]
    # ---- cumulus: union of billows -> height field -> normals -> three-tone cel shading
    cover = np.zeros((H, W), np.float32)
    shade = np.zeros((H, W, 3), np.float32)
    deg = W / 360.0
    clouds = []
    for i in range(13):
        tall = i < 5                                                   # a few towering cumulus, then smaller puffs higher up
        for _ in range(60):
            c_az = rng.random() * 360
            c_el = (4 + rng.random() * 10) if tall else (8 + rng.random() * 26)
            wid = deg * ((26 + rng.random() * 22) if tall else (10 + rng.random() * 14))
            ok = all(abs(((c_az - a + 180) % 360) - 180) * deg > (wid + w2) * .55 or abs(c_el - e2) > 14 for a, e2, w2 in clouds)
            near = abs(((c_az - math.degrees(sun_az) + 180) % 360) - 180) < 10 and c_el < 28
            if ok and not near:
                break
        clouds.append((c_az, c_el, wid))
    for k_c, (c_az, c_el, wid) in enumerate(sorted(clouds, key=lambda c: -c[1])):   # high (far) clouds first, low ones overlap them
        tall = wid > deg * 25
        hgt = wid * ((.5 + rng.random() * .25) if tall else (.3 + rng.random() * .15))
        cx = c_az * deg
        base = (.5 - math.radians(c_el) / math.pi) * H                  # flat bottom row
        x0, x1 = int(cx - wid * 1.1) - 4, int(cx + wid * 1.1) + 4
        y0, y1 = max(0, int(base - hgt * 2.6)), min(H // 2, int(base + 6))
        if y1 <= y0:
            continue
        lx = np.arange(x0, x1, dtype=np.float32)
        ly = np.arange(y0, y1, dtype=np.float32)
        X, Y = np.meshgrid(lx, ly)
        hf = np.zeros_like(X) - 1

        def billow(bx, by, r):
            nonlocal hf
            d2 = (X - bx) ** 2 + (Y - by) ** 2
            hf = np.maximum(hf, np.sqrt(np.maximum(r * r - d2, 0)) - (d2 > r * r) * 1e3)
        # cauliflower: a few big domes, medium billows sprouting on their upper surface, small ones on those
        level = []
        nb = 3 + int(wid / deg / 12)
        for k in range(nb):
            u = (k + .2 + rng.random() * .6) / nb * 2 - 1
            env = math.cos(u * math.pi / 2) ** .8
            r = hgt * (.32 + .38 * env) * (.85 + .3 * rng.random())
            level.append((cx + u * wid * .5, base - r * (.25 + .45 * env), r))
        for gen, (count, size) in enumerate(((2.2, .5), (2.0, .45))):
            nxt = []
            for bx, by, r in level:
                for _ in range(int(count + rng.random() * 2)):
                    th = math.radians(25 + rng.random() * 130)            # on the upper half of the parent
                    rr = r * size * (.7 + .5 * rng.random())
                    nxt.append((bx + math.cos(th) * r * .82, by - math.sin(th) * r * .82, rr))
            for bb in level:
                billow(*bb)
            level = nxt
        for bb in level:
            billow(*bb)
        flat = _smooth(base + 1.5, base - 2.5, Y + (np.sin(X * .05 + c_az) * 1.2))   # the flat, slightly wavy base
        m = np.clip(hf / 2.5, 0, 1) * flat
        if m.max() <= 0:
            continue
        hs = _blur(np.maximum(hf, 0), 4)
        gy, gx = np.gradient(hs)
        n = np.stack([-gx, gy, np.ones_like(gx) * 1.1], -1)            # image x right, y up, z toward the viewer
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        d_az = math.radians(((math.degrees(sun_az) - c_az + 180) % 360) - 180)
        # the sun in the cloud's frame (x right = growing u, y up, z toward the viewer); u grows away from the sun's azimuth sign
        L = np.array([-math.sin(d_az) * math.cos(sun_el), math.sin(sun_el) + .35, -math.cos(d_az) * math.cos(sun_el)])
        L /= np.linalg.norm(L)
        lit = (n * L).sum(-1)
        depth_in = np.clip((base - Y) / max(hgt, 1), 0, 1)                # 0 at the base .. 1 at the top
        lit = lit + .3                                                    # bright summer cumulus: mostly white, shade only low down
        lit = lit - .65 * (1 - _smooth(.05, .5, depth_in))               # lavender undersides
        backlit = _smooth(-.2, -.8, L[2])
        rim = (1 - n[..., 2]) ** 1.5 * np.clip((n[..., :2] * L[:2]).sum(-1) * 2, 0, 1) * backlit
        # three soft cel tones
        c_sh, c_mid, c_lit, c_hi = _hex("#b8bbd9"), _hex("#eceaf2"), _hex("#fffaf0"), _hex("#ffffff")   # white cumulus, lavender-grey undersides
        t_mid = _smooth(-.4, -.26, lit)[..., None]
        t_lit = _smooth(.04, .18, lit)[..., None]
        c_sh = c_sh + (c_mid - c_sh) * .45 * backlit                        # toward the sun: glowing, lighter shade (silver lining)
        col = c_sh + (c_mid - c_sh) * t_mid
        col = col + (c_lit - col) * t_lit
        col = col + (c_hi - col) * np.clip(rim * 2.4, 0, 1)[..., None]
        haze = .28 * (1 - _smooth(3, 18, c_el))                           # far, low clouds melt into the horizon
        col = col + (np.array(sky[y0:y1][:, np.arange(x0, x1) % W].mean((0, 1))) - col) * haze
        cols = np.arange(x0, x1) % W
        for j, cc in enumerate(cols):
            a = m[:, j:j + 1]
            cover[y0:y1, cc] = np.maximum(cover[y0:y1, cc], a[:, 0])
            shade[y0:y1, cc] = shade[y0:y1, cc] * (1 - a) + col[:, j] * a
    cover = np.clip(_blur(cover, 1) * 1.15, 0, 1)
    sky = sky * (1 - cover[..., None]) + np.where(cover[..., None] > 0, shade / np.maximum(cover[..., None], 1e-3) * cover[..., None], 0)
    sky[H // 2:] = _hex("#9a8f86")
    sky = np.clip(sky, 0, 1)
    up = paintify(sky[:H // 2], kuwa=2, axis="x", stroke=0, tint=.025, tint_cells=6, value_var=.015, poster=0, pool=0, dab=.018,
                  dab_hue=.012, dab_along=40, dab_across=60, dab_soft=2, seed=seed + 40)
    sky[:H // 2] = up
    return sky.astype(np.float32)
