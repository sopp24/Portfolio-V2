"""SIDE A RECORDS, phase 15: every surface repainted with a brush, as a background painter would (docs/ART_DIRECTION.md section 16).

The phase-8..14 textures were photographs (CC0) or procedural patterns, filtered toward paint (paint.py: Kuwahara, wobble, posterize):
they still read as a filtered photo. This pass PAINTS the texture again, stroke by stroke, with the filtered texture only as the
reference for colour and shapes (the "model" the painter looks at):

  1. an underpainting: the reference, broadly blurred (the canvas is never bare);
  2. layers of strokes, big to small: a jittered grid of stroke centres per layer; every stroke is a soft-edged capsule (a flat gouache
     stroke) laid along the surface's form: along the reference's own edges where it has some (the strokes follow a plank, a brick, a
     ring of the floor motif), along the material's grain elsewhere (`grain`, radians; None = any direction, plaster dabs). Its colour
     is the reference's at its centre, pulled toward a few value families (flat planes of colour, not a gradient) with a small warm /
     cool and value variation of its own, and the far end of the stroke runs dry (bristle streaks, the canvas showing through);
  3. the small layers only go where the reference has detail the bigger strokes missed (the painter does not repaint a flat wall ten
     times), plus a share everywhere for life.

Tiles: every stroke wraps around the texture's edges (modular indices), so the result tiles like the source. Deterministic (seeded).
Arrays are sRGB float 0..1, HxWx3, like paint.py. Cost: ~2-8 s per 1024 px texture (numpy, one stamp blend per stroke).
"""
import math

import numpy as np

LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)


def _blur(a, r):
    """Separable box blur, 3 passes (~gaussian of sigma ~r), wraps both ways."""
    r = int(round(r))
    if r < 1:
        return a.astype(np.float32)
    out = a.astype(np.float32)
    for ax in (0, 1):
        for _ in range(3):
            c = np.cumsum(np.concatenate([out.take(range(-r - 1, 0), axis=ax), out, out.take(range(0, r), axis=ax)], axis=ax), axis=ax)
            n = out.shape[ax]
            hi = c.take(range(2 * r + 1, 2 * r + 1 + n), axis=ax)
            lo = c.take(range(0, n), axis=ax)
            out = (hi - lo) / (2 * r + 1)
    return out


def _stamps(width, lengths, n_ang, dry, rng, soft=1.2):
    """Stroke stamps: {(angle bin, length index): (alpha, rim, dy0, dx0)}. A capsule of the given width and length rotated to the bin's
    angle, soft edges, bristle streaks along it that thin toward its far end (dry brush), a slightly heavier start. rim (0..1) peaks at
    the stroke's edge: gouache dries darker where the pigment pools at the edge of a stroke."""
    out = {}
    for li, L in enumerate(lengths):
        half = int(math.ceil(L / 2 + width / 2 + 2))
        yy, xx = np.mgrid[-half:half + 1, -half:half + 1].astype(np.float32)
        nb = max(6, int(width))
        bristle = rng.random(nb).astype(np.float32)          # the same brush for every stroke of this size
        for ai in range(n_ang):
            th = math.pi * ai / n_ang
            c, s = math.cos(th), math.sin(th)
            u = xx * c + yy * s                     # along the stroke
            v = -xx * s + yy * c                    # across
            # a flat brush: square-ish start, the edges soft in proportion to the stroke (a 50 px stroke is not vector-sharp)
            uc = np.clip(u, -L / 2, L / 2)
            d = np.maximum(np.abs(v), np.abs(u - uc) * 1.6 + np.abs(v) * .4)
            w = width / 2 * (1 + .14 * np.sin(u * 1.7 / max(width, 1) + ai))       # a hand, not a ruler
            sf = max(soft, width * .07)
            a0 = np.clip((w - d) / sf + .5, 0, 1)
            rim = np.clip(1 - np.abs(d - (w - sf)) / (sf + 1), 0, 1) * (a0 > 0)
            t = np.clip((u + L / 2) / max(L, 1), 0, 1)                      # 0 at the start, 1 at the end
            k = np.clip((v / max(width, 1) + .5) * (nb - 1), 0, nb - 1)
            b = bristle[np.clip(k.astype(int), 0, nb - 1)]
            dryness = dry * np.clip((t - .45) / .55, 0, 1) ** 1.3          # the far half runs dry
            a = a0 * np.where(b < dryness, .3, 1.0) * (.92 + .08 * (1 - t))
            out[(ai, li)] = (a.astype(np.float32), rim.astype(np.float32), -half, -half)
    return out


def _palette(src, k, rng):
    """The material's colour families: k-means (k colours) over a sample of its pixels."""
    px = src.reshape(-1, 3)
    smp = px[rng.integers(0, len(px), 12000)]
    cen = smp[np.argsort(smp @ LUMA)[np.linspace(0, len(smp) - 1, k).astype(int)]].copy()     # seeded along the value range
    for _ in range(14):
        lab = np.argmin(((smp[:, None, :] - cen[None]) ** 2).sum(-1), 1)
        for j in range(k):
            m = smp[lab == j]
            if len(m):
                cen[j] = m.mean(0)
    return cen.astype(np.float32)


def _noise(H, W, cells, rng):
    """Smooth tileable noise -1..1 (bicubic-ish upsampling of a random lattice, wraps)."""
    g = rng.random((cells, cells)).astype(np.float32) * 2 - 1
    ys = np.arange(H, dtype=np.float32) * cells / H
    xs = np.arange(W, dtype=np.float32) * cells / W
    y0 = np.floor(ys).astype(int); x0 = np.floor(xs).astype(int)
    fy = ys - y0; fx = xs - x0
    fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
    y1 = (y0 + 1) % cells; x1 = (x0 + 1) % cells; y0 %= cells; x0 %= cells
    a = g[np.ix_(y0, x0)] * (1 - fx) + g[np.ix_(y0, x1)] * fx
    b = g[np.ix_(y1, x0)] * (1 - fx) + g[np.ix_(y1, x1)] * fx
    return a * (1 - fy[:, None]) + b * fy[:, None]


def _orientation(lum, r):
    """Edge direction (radians, mod pi) and coherence 0..1 from the structure tensor of a luminance field, smoothed at radius r."""
    gy = (np.roll(lum, -1, 0) - np.roll(lum, 1, 0)) * .5
    gx = (np.roll(lum, -1, 1) - np.roll(lum, 1, 1)) * .5
    jxx, jyy, jxy = _blur(gx * gx, r), _blur(gy * gy, r), _blur(gx * gy, r)
    ang = .5 * np.arctan2(2 * jxy, jxx - jyy) + math.pi / 2          # along the edge (perpendicular to the gradient)
    tr = jxx + jyy
    coh = np.sqrt((jxx - jyy) ** 2 + 4 * jxy * jxy) / (tr + 1e-6)
    mag = np.sqrt(tr)
    return ang, coh, mag


def brush_paint(src, *, seed=0, layers=((14, 1.0), (8, .7), (4, .45)), length=(2.2, 4.5), grain=None, grain_jitter=.25, follow=.8,
                families=5, family_pull=.5, broken=.08, warmcool=.05, value_jitter=.035, dry=.4, rim=.03, under=1.6, under_var=.06,
                detail=.02, edge=.08, opacity=.85, lines=0.0, line_t=.03, accents=None):
    """Repaint `src` (sRGB float HxWx3, tiles) with brush strokes. layers: (stroke width px, share of the grid painted), big first.
    length: stroke length as a multiple of its width (min, max). grain: the material's stroke direction in radians (x = 0, y = pi/2),
    None for any. follow: how much the strokes turn to follow the reference's edges where it has them (0..1).
    families: the material's colour families (k-means); each stroke's colour is pulled toward its family (family_pull 0..1), and a
    `broken` share of strokes takes the neighbouring family instead (broken colour). warmcool / value_jitter: per-stroke hue and value
    variation. dry: dry-brush amount at the stroke's end. rim: the darker pigment edge. under: the underpainting's blur, x the first
    layer's width; under_var: its large warm / cool and value blotches. detail: the reference's local contrast above which the smaller
    layers paint everywhere (below it they paint only their random share). edge: a stroke fades where the reference differs from the
    colour at the stroke's centre by more than this (sRGB distance): strokes stop at a shape's edge instead of smearing across it.
    opacity: each stroke's cover (below 1 the layers glaze over each other). lines: redraw the reference's thin structural lines (joints,
    mortar, seams: its high-pass above line_t, slightly wobbled) over the strokes, x this amount. accents: dict for paint_accents() (stains, scuffs)."""
    rng = np.random.default_rng(seed)
    src = np.clip(src.astype(np.float32), 0, 1)
    H, W = src.shape[:2]
    pal = _palette(_blur(src, 2), families, rng)
    warm = np.array([1.0, .3, -1.0], np.float32)
    n1, n2 = _noise(H, W, 3, rng), _noise(H, W, 5, rng)
    canvas = _blur(src, layers[0][0] * under * .5) * (1 + under_var * n1[..., None] * warm) * (1 + under_var * n2[..., None])
    for wi, (width, share) in enumerate(layers):
        ref = _blur(src, max(1, width * .35))
        lum = ref @ LUMA
        ang, coh, mag = _orientation(lum, max(2, width * .8))
        lengths = [width * (length[0] + (length[1] - length[0]) * f) for f in (0, .5, 1)]
        n_ang = 24
        stamps = _stamps(width, lengths, n_ang, dry, rng)
        step = max(2.0, width * .75)
        gy, gx = np.mgrid[0:H:step, 0:W:step]
        pts = np.stack([gy.ravel(), gx.ravel()], 1) + (rng.random((gy.size, 2)) - .5) * step
        pts = np.mod(pts, [H, W])
        order = rng.permutation(len(pts))
        detail_thr = detail * (1 + wi)
        for i in order:
            y, x = int(pts[i, 0]) % H, int(pts[i, 1]) % W
            if wi > 0 and rng.random() > share and mag[y, x] < detail_thr:
                continue
            # direction: along the reference's edge where it is coherent, else the grain (or any)
            base = grain if grain is not None else rng.random() * math.pi
            base = base + (rng.random() - .5) * 2 * grain_jitter
            k = follow * min(1.0, coh[y, x] * 1.4) * min(1.0, mag[y, x] / (detail_thr + 1e-6))
            th = (base + _angdiff(ang[y, x], base) * k) % math.pi
            ai = int(round(th / math.pi * n_ang)) % n_ang
            li = int(rng.integers(0, len(lengths)))
            a, rm, dy0, dx0 = stamps[(ai, li)]
            # colour: the reference at the centre, pulled toward its family (or the next one: broken colour), a hue and value of its own
            c0 = ref[y, x]
            dist = ((pal - c0) ** 2).sum(-1)
            fam = np.argsort(dist)[1 if rng.random() < broken else 0]
            c = c0 + (pal[fam] - c0) * family_pull
            c = c * (1 + (rng.random() - .5) * 2 * value_jitter) * (1 + (rng.random() - .5) * 2 * warmcool * warm)
            cc = np.clip(c, 0, 1)
            hh, ww = a.shape
            ys = (np.arange(hh) + y + dy0) % H
            xs = (np.arange(ww) + x + dx0) % W
            ix = np.ix_(ys, xs)
            region = canvas[ix]
            diff = np.abs(ref[ix] - c0).sum(-1)
            al = (opacity * a * np.clip(1 - (diff - edge) / edge, 0, 1))[..., None]
            canvas[ix] = region * (1 - al) + cc * (1 - rim * rm[..., None]) * al
    if lines:
        hp = src - _blur(src, 3)
        m = np.clip((np.abs(hp @ LUMA) - line_t) / line_t, 0, 1)[..., None]
        hp = _blur(hp * m, 1)
        dy = np.round(_noise(H, W, 9, rng) * 1.5).astype(int); dx = np.round(_noise(H, W, 9, rng) * 1.5).astype(int)
        yy, xx = np.mgrid[0:H, 0:W]
        canvas = canvas + lines * hp[(yy + dy) % H, (xx + dx) % W]
    if accents:
        canvas = paint_accents(canvas, seed + 7, **accents)
    return np.clip(canvas, 0, 1)


def paint_accents(a, seed, stains=0, scuffs=0, stain_size=(.04, .12), stain_tint=(.86, .8, .7), stain_k=.16, scuff_len=(.03, .1),
                  scuff_k=.14, scuff_grain=None, light=.35):
    """A few hand-placed accents over a painted texture: soft stains (a darker, warmer wash with a darker tide line where it dried) and
    scuffs (short thin dry strokes, darker, or lighter where the surface is worn; along `scuff_grain` if given). Sizes are fractions
    of the texture width. Wraps (the texture still tiles)."""
    rng = np.random.default_rng(seed)
    H, W = a.shape[:2]
    out = a.copy()
    tint = np.array(stain_tint, np.float32)
    for _ in range(stains):
        r = W * (stain_size[0] + (stain_size[1] - stain_size[0]) * rng.random())
        half = int(r * 1.6)
        yy, xx = np.mgrid[-half:half + 1, -half:half + 1].astype(np.float32)
        ang = np.arctan2(yy, xx)
        wob = 1 + .18 * np.sin(3 * ang + rng.random() * 6) + .1 * np.sin(5 * ang + rng.random() * 6)
        d = np.sqrt(xx * xx + yy * yy) / (r * wob)
        body = np.clip((1 - d) / .35, 0, 1) * (.6 + .4 * rng.random())
        tide = np.clip(1 - np.abs(d - .97) / .06, 0, 1)
        y, x = int(rng.integers(0, H)), int(rng.integers(0, W))
        ix = np.ix_((np.arange(2 * half + 1) + y - half) % H, (np.arange(2 * half + 1) + x - half) % W)
        m = (stain_k * body + stain_k * .9 * tide)[..., None]
        out[ix] = out[ix] * (1 - m) + out[ix] * tint * .82 * m
    for _ in range(scuffs):
        L = W * (scuff_len[0] + (scuff_len[1] - scuff_len[0]) * rng.random())
        wdt = max(1.5, L * (.04 + .05 * rng.random()))
        th = (scuff_grain if scuff_grain is not None else rng.random() * math.pi) + (rng.random() - .5) * .5
        half = int(L / 2 + wdt + 2)
        yy, xx = np.mgrid[-half:half + 1, -half:half + 1].astype(np.float32)
        u = xx * math.cos(th) + yy * math.sin(th); v = -xx * math.sin(th) + yy * math.cos(th)
        uc = np.clip(u, -L / 2, L / 2)
        d = np.sqrt((u - uc) ** 2 + v * v)
        taper = 1 - np.abs(uc) / (L / 2) * .6
        m = np.clip((wdt / 2 * taper - d) + .5, 0, 1) * (rng.random((2 * half + 1, 1)) > .25)
        y, x = int(rng.integers(0, H)), int(rng.integers(0, W))
        ix = np.ix_((np.arange(2 * half + 1) + y - half) % H, (np.arange(2 * half + 1) + x - half) % W)
        if rng.random() < light:
            out[ix] = out[ix] + (1 - out[ix]) * (scuff_k * .8 * m)[..., None]
        else:
            out[ix] = out[ix] * (1 - (scuff_k * m)[..., None] * np.array([.9, 1, 1.1], np.float32))
    return np.clip(out, 0, 1)


def _angdiff(a, b):
    """Signed difference a - b between two directions (mod pi), in -pi/2..pi/2."""
    return (a - b + math.pi / 2) % math.pi - math.pi / 2


# Per-texture settings (texture name -> brush_paint keywords). Widths are in texture pixels: plaster 512 px/m (2 m repeat), wood 1024 px/m,
# brick ~1140 px/m, the facades across the street 42 px/m (strokes of 7-15 cm there: they are 15 m away). Names not listed are left as
# they are (normal / roughness maps, record spines and stacks: printed detail, the back-window view: already defocused).
PI2 = math.pi / 2
PRESETS = {
    # (phase 16: calmer near the eye: broad, soft, glazed strokes, little value spread; it read busy / dappled behind the crates)
    "plaster":   dict(grain=.5, grain_jitter=.6, layers=((80, 1), (44, .3), (22, .05)), length=(1.3, 2.2), dry=.25, families=4,
                      family_pull=.4, broken=.05, value_jitter=.035, warmcool=.05, under=1.8, under_var=.07, opacity=.75,
                      accents=dict(stains=6, scuffs=12, stain_size=(.05, .14), scuff_len=(.02, .06), stain_k=.2)),
    "ceiling":   dict(grain=0, grain_jitter=.5, layers=((18, 1), (9, .5), (4, .3)), length=(1.8, 3.5), edge=.06, families=4,
                      value_jitter=.05, warmcool=.07, accents=dict(stains=2, stain_size=(.06, .12), stain_k=.14)),
    "floor":     dict(grain=.3, grain_jitter=.5, layers=((30, 1), (14, .4), (6, .25)), follow=.95, families=5, opacity=.85,
                      family_pull=.55, broken=.12, value_jitter=.07, warmcool=.1, under_var=.1,
                      accents=dict(stains=5, scuffs=30, stain_size=(.04, .09), scuff_len=(.02, .06), scuff_k=.16)),
    "wood":      dict(grain=0, grain_jitter=.06, layers=((28, 1), (14, .6), (6, .3)), length=(3, 6), families=5, value_jitter=.07,
                      warmcool=.07, broken=.12, accents=dict(stains=3, scuffs=26, stain_size=(.03, .07), scuff_len=(.02, .07), scuff_grain=0)),
    "wood-dark": dict(grain=0, grain_jitter=.05, layers=((30, 1), (14, .5), (6, .3)), length=(3, 6), families=4, value_jitter=.07,
                      warmcool=.07, accents=dict(scuffs=30, scuff_len=(.02, .06), scuff_grain=0, light=.6, scuff_k=.2)),
    "leather":   dict(grain=.8, grain_jitter=.8, layers=((24, 1), (12, .5)), length=(1.5, 3), families=4, value_jitter=.07, warmcool=.08,
                      accents=dict(scuffs=18, scuff_len=(.03, .08), light=.7, scuff_k=.18)),
    "rug":       dict(grain=0, grain_jitter=.4, layers=((12, 1), (6, .6), (3, .4)), follow=.95, edge=.07, families=6,
                      value_jitter=.05, warmcool=.07, accents=dict(stains=2, stain_size=(.05, .1), stain_k=.12)),
    "cardboard": dict(grain=0, grain_jitter=.15, layers=((16, 1), (8, .5)), families=4, value_jitter=.06, warmcool=.08,
                      accents=dict(stains=3, scuffs=10, stain_size=(.05, .12), stain_k=.2)),
    "pegboard":  dict(grain=PI2, grain_jitter=.3, layers=((8, 1), (4, .4)), edge=.05, families=3),
    "x-brick":   dict(grain=0, grain_jitter=.08, layers=((22, 1), (10, .6), (5, .4)), follow=.9, edge=.07, families=5, family_pull=.6,
                      lines=.8, value_jitter=.06, warmcool=.08,
                      accents=dict(stains=4, stain_size=(.06, .16), stain_tint=(.8, .8, .78), stain_k=.2)),
    "x-paint":   dict(grain=PI2, grain_jitter=.08, layers=((16, 1), (8, .3)), families=3, value_jitter=.04, warmcool=.04, dry=.25,
                      accents=dict(scuffs=12, scuff_len=(.03, .08), scuff_grain=PI2, light=.6)),
    "x-stone":   dict(grain=0, grain_jitter=.3, layers=((14, 1), (7, .5)), families=4, value_jitter=.06, accents=dict(stains=3)),
    "x-pave":    dict(grain=.3, grain_jitter=.5, layers=((22, 1), (10, .5), (5, .3)), follow=.9, edge=.07, families=5, lines=1.0,
                      value_jitter=.07, warmcool=.1, under_var=.1,
                      accents=dict(stains=6, stain_size=(.05, .12), stain_tint=(.78, .8, .82), stain_k=.2)),
    "x-asphalt": dict(grain=0, grain_jitter=.3, layers=((12, 1), (6, .5)), families=4, value_jitter=.06, warmcool=.08),
    "x-awning":  dict(grain=PI2, grain_jitter=.05, layers=((10, 1), (5, .5)), follow=.95, edge=.07, families=4),
    "x-facades": dict(grain=PI2, grain_jitter=.3, layers=((6, 1), (3, .6)), follow=.95, edge=.06, length=(1.5, 3), families=8,
                      family_pull=.35, lines=.7, line_t=.04),   # (the brick bond and the sills, redrawn: indicated, not photographed)
}

# The painted maps carry broad strokes, not photo detail: these are saved smaller (px, longest side) than they are painted, which keeps the
# shop's texture budget (docs/PERFORMANCE.md) with the strokes still 2-4 cm at the camera's nearest.
SAVE_SIZE = {"plaster": 768, "leather": 768, "x-brick": 768, "floor": 768, "rug": 768}


def apply(name, a):
    """The brush-painted version of a texture about to be saved (unchanged when the name has no preset)."""
    if name not in PRESETS:
        return a
    seed = sum(ord(ch) * (i + 1) for i, ch in enumerate(name)) % 100000
    return brush_paint(a, seed=seed, **PRESETS[name])


def painted_joints(a, *, nx=3, ny=3, seed=0, width=5.0, dark=.6, lip=.25, tone=.07, stagger=False):
    """Slab / tile joints drawn by hand over a painted texture (sRGB HxWx3, tiles): an nx x ny grid (every other row shifted by half a
    slab if `stagger`), each line wobbling and varying in pressure and width, a lighter lip on one side (the painted bevel), each slab a
    slightly different tone. Drawn after the strokes, so the joints stay crisp."""
    rng = np.random.default_rng(seed)
    H, W = a.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    wy = _noise(H, W, 7, rng) * 2.2; wx = _noise(H, W, 7, rng) * 2.2           # the hand's wobble (px)
    pres = .55 + .45 * (_noise(H, W, 11, rng) * .5 + .5)
    wid = width * (.7 + .6 * (_noise(H, W, 6, rng) * .5 + .5))
    ch, cw = H / ny, W / nx
    Y = yy + wy
    row = np.floor(Y / ch).astype(int) % ny
    X = xx + wx + np.where((row % 2 == 1) & stagger, cw / 2, 0)
    fy = (Y % ch); fx = (X % cw)
    dy = np.minimum(fy, ch - fy); dx = np.minimum(fx, cw - fx)
    d = np.minimum(dy, dx)
    line = np.clip((wid * .5 + 1 - d) / 1.6, 0, 1) * pres
    lp = np.clip((wid * .5 + 4 - fy) / 3, 0, 1) * (fy > wid * .5) * pres                       # lit lip under each horizontal joint
    col = np.floor(X / cw).astype(int) % nx
    t = rng.uniform(-1, 1, (ny, nx)).astype(np.float32)[row, col]
    out = a * (1 + tone * t[..., None] * np.array([1, .95, .85], np.float32))
    out = out + (1 - out) * (lip * lp[..., None])
    out = out * (1 - line[..., None] * (1 - dark * np.array([1.0, .97, 1.05], np.float32)))
    return np.clip(out, 0, 1)
