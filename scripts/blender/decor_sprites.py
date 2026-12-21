"""SIDE A RECORDS, phase 9b: the paper-cutout decor atlas (ART_DIRECTION.md section 11).

Greenery and small life drawn as flat painted cards (2D gouache cutouts placed in 3D, src/scene/paper.js + greenery.js): potted and
hanging plants for the shop, ivy, window boxes and flower clumps (daisies, lavender, hydrangeas, geraniums) for the storefront, a bench,
painted tree canopies, a sparrow-like bird and butterflies. Everything is original and drawn here in code (PIL shapes at 2x, then a gouache
pass in numpy and a warm brown hairline: phase 14, it was a cream paper edge); no image is copied from anywhere.

Output: assets/sprites/decor/decor.webp (2048 wide), decor-1k.webp (half size, low tier) and decor.json (frame rects in pixels, pivots).
Run: `npm run sprites:decor` (system python3 with numpy + Pillow; no Blender needed). Deterministic (fixed seeds).
"""
import json
import math
import os

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "assets", "sprites", "decor")
SS = 3                     # supersampling of the PIL drawing
EDGE = 2                   # the outline, px (final resolution); phase 14: a hairline (it was a 5 px cream paper edge: a sticker)
PAD = 4 + EDGE             # inner margin of every frame: room for the edge
# phase 14 (a painted film, the cast's treatment: scripts/sprites/illustrate.js): a warm brown hand-drawn hairline instead of the cream
# paper border, the shade pulled toward the shop's blue-violet, the lights a touch warmer
INK = np.array([.29, .18, .14])
INK_LIGHT = np.array([.42, .29, .23])
SHADE = np.array([.86, .88, 1.14])


def hx(h, a=255):
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def mix(c1, c2, t):
    a, b = hx(c1) if isinstance(c1, str) else c1, hx(c2) if isinstance(c2, str) else c2
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(4))


def jit(c, rng, amt=10):
    c = hx(c) if isinstance(c, str) else c
    d = rng.integers(-amt, amt + 1)
    return tuple(int(np.clip(c[i] + d + rng.integers(-amt // 3, amt // 3 + 1), 0, 255)) if i < 3 else c[3] for i in range(4))


class Card:
    """A frame being painted: coordinates in final pixels, y down, (0, 0) top-left of the frame."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.im = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im)

    def _p(self, pts):
        return [(float(x) * SS, float(y) * SS) for x, y in pts]

    def poly(self, pts, col):
        self.d.polygon(self._p(pts), fill=col)

    def ell(self, cx, cy, rx, ry, col):
        self.d.ellipse([(cx - rx) * SS, (cy - ry) * SS, (cx + rx) * SS, (cy + ry) * SS], fill=col)

    def line(self, pts, col, w):
        self.d.line(self._p(pts), fill=col, width=max(1, int(round(w * SS))), joint="curve")
        r = w / 2
        for x, y in (pts[0], pts[-1]):
            self.ell(x, y, r, r, col)

    def rect(self, x0, y0, x1, y1, col):
        self.d.rectangle([x0 * SS, y0 * SS, x1 * SS, y1 * SS], fill=col)


def rot(x, y, a):
    c, s = math.cos(a), math.sin(a)
    return x * c - y * s, x * s + y * c


def curve(p0, p1, p2, n=16):
    """Quadratic Bezier points."""
    t = np.linspace(0, 1, n)[:, None]
    p0, p1, p2 = map(np.asarray, (p0, p1, p2))
    return [tuple(v) for v in (1 - t) ** 2 * p0 + 2 * (1 - t) * t * p1 + t * t * p2]


# ------------------------------------------------------------------------------------------------- painted leaves and flowers
LIGHT = (-.6, -.8)          # light comes from the upper left (image space)


def leaf(c, x, y, L, W, ang, base, lit, dark, rng, shape=.9, tipcurl=0.0, vein=True):
    """A gouache leaf: base colour, the half facing the light painted lighter, a darker midrib."""
    n = 14
    up, lo = [], []
    for t in np.linspace(0, 1, n):
        w = W * math.sin(math.pi * min(1, t * 1.05)) ** shape * (1 - .35 * t)
        bend = tipcurl * L * t * t
        up.append(rot(t * L, -w + bend, ang))
        lo.append(rot(t * L, w + bend, ang))
    pts = [(x + a, y + b) for a, b in up + lo[::-1]]
    c.poly(pts, jit(base, rng, 8))
    # which half faces the light
    nx, ny = rot(0, -1, ang)
    upper_lit = nx * LIGHT[0] + ny * LIGHT[1] > 0
    half = up if upper_lit else lo
    mid = [rot(t * L, tipcurl * L * t * t, ang) for t in np.linspace(0, 1, n)]
    pts2 = [(x + a, y + b) for a, b in half + mid[::-1]]
    c.poly(pts2, jit(lit, rng, 8))
    if vein:
        c.line([(x + a, y + b) for a, b in mid[: n - 2]], jit(dark, rng, 6), max(.8, W * .09))


def ivy_leaf(c, x, y, s, ang, base, lit, dark, rng):
    """Three-lobed ivy-like leaf (generic), drawn as three overlapping pointed lobes."""
    for da, k in ((-1.0, .72), (1.0, .72), (0.0, 1.0)):
        leaf(c, x, y, s * k, s * .42 * k, ang + da, base, lit, dark, rng, shape=.8, vein=False)
    c.line([(x, y), (x + rot(s * .7, 0, ang)[0], y + rot(s * .7, 0, ang)[1])], jit(dark, rng, 6), max(.7, s * .06))


def daisy(c, x, y, r, rng, petal="#fbf8ef", shade="#c9c6dc", centre="#f2b632"):
    k = 11 + int(rng.integers(0, 4))
    a0 = rng.random() * 6.28
    for i in range(k):
        a = a0 + i / k * 2 * math.pi
        px, py = x + math.cos(a) * r * .55, y + math.sin(a) * r * .42
        col = mix(petal, shade, .55) if math.sin(a) > .35 else jit(petal, rng, 4)
        leaf(c, x, y, r, r * .26, a, col, col, col, rng, shape=.7, vein=False)
    c.ell(x, y, r * .32, r * .28, hx(centre))
    c.ell(x - r * .08, y - r * .08, r * .16, r * .13, hx("#ffd96a"))


def floret_ball(c, x, y, r, rng, cols):
    """Hydrangea-like ball: many small four-petal florets, shaded from the upper left."""
    c.ell(x, y, r, r * .92, jit(cols[1], rng, 6))
    for _ in range(int(r * r * .09) + 20):
        a, d = rng.random() * 6.28, math.sqrt(rng.random()) * r * .9
        fx, fy = x + math.cos(a) * d, y + math.sin(a) * d * .92
        lit = ((fx - x) * LIGHT[0] + (fy - y) * LIGHT[1]) / r
        col = cols[2] if lit > .25 else cols[1] if lit > -.35 else cols[0]
        s = r * .12
        for q in range(4):
            qa = q * math.pi / 2 + rng.random()
            c.ell(fx + math.cos(qa) * s * .6, fy + math.sin(qa) * s * .6, s * .55, s * .5, jit(col, rng, 6))
        c.ell(fx, fy, s * .18, s * .18, hx("#f6f0ff"))


def pot(c, cx, y_top, w, h, rng, base="#c4693f", lit="#e59c63", shade="#8b4636", rim=True):
    """Terracotta pot: a trapezoid, light band on the left, shade on the right, a rim."""
    b = w * .74
    c.poly([(cx - w / 2, y_top), (cx + w / 2, y_top), (cx + b / 2, y_top + h), (cx - b / 2, y_top + h)], hx(base))
    c.poly([(cx - w / 2, y_top), (cx - w * .12, y_top), (cx - b * .1, y_top + h), (cx - b / 2, y_top + h)], hx(lit))
    c.poly([(cx + w * .28, y_top), (cx + w / 2, y_top), (cx + b / 2, y_top + h), (cx + b * .3, y_top + h)], hx(shade))
    if rim:
        rh = h * .2
        c.rect(cx - w / 2 - w * .04, y_top - rh * .2, cx + w / 2 + w * .04, y_top + rh, hx(base))
        c.rect(cx - w / 2 - w * .04, y_top - rh * .2, cx - w * .1, y_top + rh, hx(lit))
        c.rect(cx + w * .3, y_top - rh * .2, cx + w / 2 + w * .04, y_top + rh, hx(shade))
        c.rect(cx - w / 2 - w * .04, y_top + rh * .82, cx + w / 2 + w * .04, y_top + rh * 1.05, mix(shade, base, .3))


GREENS = dict(base="#4b8a3f", lit="#93c255", dark="#2c5a35", deep="#2a4a48")


# ------------------------------------------------------------------------------------------------- the frames
def f_leafy(rng):                  # potted leafy plant (broad leaves)
    c = Card(300, 360)
    cx = 150
    for i in range(11):
        a = -math.pi / 2 + (i / 10 - .5) * 2.6 + rng.normal(0, .12)
        L = 120 + rng.random() * 60
        sx, sy = cx + rng.normal(0, 6), 250
        ex, ey = sx + math.cos(a) * L * .55, sy + math.sin(a) * L * .55
        c.line(curve((sx, sy), (sx + (ex - sx) * .2, ey + 30), (ex, ey), 10), hx("#3f6e33"), 3.2)
        shade = (i % 3 == 0)
        leaf(c, ex, ey, 70 + rng.random() * 30, 34 + rng.random() * 8, a + rng.normal(0, .25),
             GREENS["deep"] if shade else GREENS["base"], GREENS["base"] if shade else GREENS["lit"], GREENS["dark"], rng, shape=.75)
    pot(c, cx, 250, 130, 96, rng)
    return c


def f_snake(rng):                  # tall blade plant
    c = Card(220, 420)
    cx = 110
    for i in range(9):
        a = -math.pi / 2 + (i / 8 - .5) * .9 + rng.normal(0, .06)
        L = 220 + rng.random() * 110 - abs(i - 4) * 18
        sx = cx + (i - 4) * 7
        leaf(c, sx, 330, L, 17 + rng.random() * 5, a, "#3f7a46" if i % 2 else "#2f5f45", "#7fb45a", "#24483b", rng, shape=.55, vein=False)
        # pale banding along the blade
        for k in range(5):
            t = .2 + k * .14
            bx, by = rot(t * L, 0, a)
            c.line([(sx + bx - 6, 330 + by), (sx + bx + 6, 330 + by - 2)], hx("#a9cf7f", 150), 1.4)
    pot(c, cx, 326, 120, 84, rng, base="#e9dfcf", lit="#fbf6ec", shade="#b8aea6")
    c.rect(cx - 40, 340, cx + 40, 352, hx("#5aa3a7"))      # a painted glaze band
    c.rect(cx - 40, 340, cx - 12, 352, hx("#86c6c4"))
    return c


def f_hanging(rng):                # hanging pot with trailing vines (pivot: the hook at the top)
    c = Card(300, 480)
    cx, py = 150, 150
    for dx in (-58, 0, 58):
        c.line([(cx, 12), (cx + dx, py)], hx("#8a6a48"), 2.2)
    c.ell(cx, 12, 6, 6, hx("#6d5a46"))
    # trailing strands with heart leaves
    for s in range(7):
        x0 = cx - 62 + s * 21 + rng.normal(0, 4)
        L = 140 + rng.random() * 210
        sway = rng.normal(0, 22)
        pts = curve((x0, py + 30), (x0 + sway, py + 30 + L * .5), (x0 + sway * .3, py + 30 + L), 24)
        c.line(pts, hx("#3d6b34"), 2.4)
        for k in range(3, len(pts), 3):
            x, y = pts[k]
            side = 1 if k % 6 == 0 else -1
            leaf(c, x, y, 26 + rng.random() * 9, 13, math.pi / 2 + side * .9 + rng.normal(0, .2),
                 GREENS["base"] if (k // 3) % 3 else GREENS["deep"], "#a4cd5c", GREENS["dark"], rng, shape=.65)
    # a crown of leaves over the rim
    for i in range(9):
        a = -math.pi + i / 8 * math.pi + rng.normal(0, .15)
        leaf(c, cx + math.cos(a) * 30, py + 20, 44, 21, a, GREENS["base"], GREENS["lit"], GREENS["dark"], rng, shape=.7)
    # the pot: a round bowl
    c.d.chord([(cx - 66) * SS, (py - 40) * SS, (cx + 66) * SS, (py + 70) * SS], 0, 180, fill=hx("#d9cbb3"))
    c.d.chord([(cx - 66) * SS, (py - 40) * SS, (cx + 10) * SS, (py + 70) * SS], 90, 180, fill=hx("#f2e8d4"))
    c.rect(cx - 68, py + 10, cx + 68, py + 18, hx("#b9705a"))
    return c


def f_ivy_tall(rng):               # ivy climbing a wall (bottom pivot)
    c = Card(240, 760)
    for strand in range(3):
        x = 120 + (strand - 1) * 34
        pts = [(x, 750)]
        y = 750
        while y > 40 - strand * 10:
            y -= 18
            x += rng.normal(0, 7) + math.sin(y * .03 + strand) * 2
            x = float(np.clip(x, 40, 200))
            pts.append((x, y))
        c.line(pts, hx("#5b4a33"), 2.6 if strand == 1 else 1.8)
        for k in range(1, len(pts), 1):
            if rng.random() < .25:
                continue
            px, py = pts[k]
            side = 1 if (k + strand) % 2 else -1
            s = 26 + rng.random() * 12 - k * .12
            shade = rng.random() < .3
            ivy_leaf(c, px + side * 4, py, s, (-math.pi / 2) + side * (.9 + rng.random() * .5),
                     GREENS["deep"] if shade else "#3f7d3c", "#4f8a3f" if shade else "#8ab84e", "#28503a", rng)
    return c


def f_garland(rng):                # ivy swag (top pivot), for the window head
    c = Card(760, 230)
    pts = curve((14, 22), (380, 120), (746, 22), 40)
    c.line(pts, hx("#5b4a33"), 2.4)
    for k in range(len(pts)):
        x, y = pts[k]
        for _ in range(2):
            ivy_leaf(c, x + rng.normal(0, 6), y + rng.normal(0, 5), 22 + rng.random() * 12, math.pi / 2 + rng.normal(0, .9),
                     "#3f7d3c" if rng.random() < .7 else GREENS["deep"], "#8ab84e", "#28503a", rng)
    for d in range(6):                                                # dangling strands
        x0, y0 = pts[4 + d * 6]
        L = 40 + rng.random() * 70
        sp = curve((x0, y0), (x0 + rng.normal(0, 10), y0 + L * .6), (x0 + rng.normal(0, 8), y0 + L), 10)
        c.line(sp, hx("#5b4a33"), 1.5)
        for k in range(2, len(sp), 2):
            ivy_leaf(c, sp[k][0], sp[k][1], 17 + rng.random() * 6, math.pi / 2 + rng.normal(0, .8), "#3f7d3c", "#8ab84e", "#28503a", rng)
    return c


def leaf_clump(c, x0, x1, y_base, h, rng, n=40):
    for _ in range(n):
        x = x0 + rng.random() * (x1 - x0)
        a = -math.pi / 2 + rng.normal(0, .7)
        shade = rng.random() < .35
        leaf(c, x, y_base, h * (.5 + rng.random() * .5), h * .14, a, GREENS["deep"] if shade else GREENS["base"],
             GREENS["base"] if shade else GREENS["lit"], GREENS["dark"], rng, shape=.6, vein=False)


def f_daisies(rng):
    c = Card(320, 230)
    leaf_clump(c, 40, 280, 222, 90, rng)
    heads = []
    for _ in range(14):
        x, y = 40 + rng.random() * 240, 40 + rng.random() * 110
        c.line([(x + rng.normal(0, 6), 222), (x, y)], hx("#4f8a3f"), 2)
        heads.append((x, y))
    for x, y in sorted(heads, key=lambda h: h[1]):
        daisy(c, x, y, 20 + rng.random() * 8, rng)
    return c


def f_lavender(rng):
    c = Card(300, 270)
    for _ in range(26):
        x = 60 + rng.random() * 180
        top = 30 + rng.random() * 90
        tx = x + (x - 150) * .5 + rng.normal(0, 8)
        c.line(curve((x, 262), ((x + tx) / 2, 180), (tx, top + 40), 10), hx("#7d9a6a"), 1.8)
        for k in range(9):                                       # the flower spike: stacked buds
            t = k / 8
            bx, by = tx + rng.normal(0, 1.5), top + 44 - t * 50
            col = "#6c5aa8" if rng.random() < .4 else "#8e78c8" if bx < 150 else "#7564b4"
            c.ell(bx, by, 5.2 - t * 1.6, 6.5 - t * 2, jit(col, rng, 8))
        c.ell(tx - 1.5, top + 8, 2.2, 3, hx("#b9a8e6"))
    for _ in range(18):                                          # grey-green leaves at the base
        x = 70 + rng.random() * 160
        leaf(c, x, 262, 50 + rng.random() * 30, 5, -math.pi / 2 + rng.normal(0, .5), "#7d9a77", "#a9c09a", "#566e55", rng, vein=False)
    return c


def f_hydrangea(rng):
    c = Card(360, 300)
    for _ in range(24):
        x, y = 40 + rng.random() * 280, 130 + rng.random() * 120
        shade = rng.random() < .4
        leaf(c, x, y, 60 + rng.random() * 20, 26, rng.random() * 6.28, GREENS["deep"] if shade else "#3d7a3c", "#6fa84a", GREENS["dark"], rng)
    blues = ("#5b63b0", "#7f8fd6", "#b3c2f2")
    pinks = ("#a5588c", "#d27fb0", "#f2b9d6")
    for i, (x, y, r) in enumerate(((95, 120, 62), (205, 95, 70), (280, 150, 52), (150, 180, 50), (60, 200, 40))):
        floret_ball(c, x, y, r, rng, pinks if i == 2 else blues)
    return c


def f_geranium(rng):
    c = Card(240, 260)
    for _ in range(16):
        a = -math.pi / 2 + rng.normal(0, .8)
        x, y = 120 + rng.normal(0, 30), 160
        c.ell(x + math.cos(a) * 40, y + math.sin(a) * 30, 22, 18, jit("#4c8a40" if rng.random() < .6 else "#33603d", rng, 8))
        c.ell(x + math.cos(a) * 40 - 5, y + math.sin(a) * 30 - 5, 12, 9, jit("#86b955", rng, 8))
    for (x, y) in ((80, 70), (130, 50), (175, 80), (115, 100)):
        c.line([(x, y), (120, 160)], hx("#4f7d3a"), 2)
        for _ in range(16):
            a, d = rng.random() * 6.28, rng.random() * 22
            col = "#f05a4a" if (math.cos(a) * LIGHT[0] + math.sin(a) * LIGHT[1]) > 0 else "#c23a3e"
            c.ell(x + math.cos(a) * d, y + math.sin(a) * d, 8, 7, jit(col, rng, 10))
        c.ell(x - 5, y - 6, 5, 4, hx("#ff8f7a"))
    pot(c, 120, 168, 120, 84, rng)
    return c


def f_windowbox(rng):
    c = Card(660, 240)
    # trailing ivy over the front, flowers behind, the green planter
    for _ in range(26):
        x = 20 + rng.random() * 620
        c.line([(x, 220), (x + rng.normal(0, 8), 150 + rng.random() * 30)], hx("#4f8a3f"), 2)
    leaf_clump(c, 20, 640, 168, 70, rng, n=60)
    for _ in range(10):
        x, y = 40 + rng.random() * 580, 40 + rng.random() * 70
        c.line([(x, y), (x + rng.normal(0, 10), 170)], hx("#4f7d3a"), 2)
        for _ in range(12):
            a, d = rng.random() * 6.28, rng.random() * 20
            col = "#f05a4a" if (math.cos(a) * LIGHT[0] + math.sin(a) * LIGHT[1]) > 0 else "#c23a3e"
            c.ell(x + math.cos(a) * d, y + math.sin(a) * d, 7, 6, jit(col, rng, 10))
    for _ in range(9):
        x, y = 40 + rng.random() * 580, 70 + rng.random() * 70
        c.line([(x, y), (x + rng.normal(0, 8), 170)], hx("#4f8a3f"), 1.8)
        daisy(c, x, y, 15 + rng.random() * 5, rng)
    for _ in range(6):
        x = 60 + rng.random() * 540
        c.line([(x, 92), (x, 170)], hx("#7d9a6a"), 1.6)
        for k in range(7):
            c.ell(x + rng.normal(0, 1), 90 - k * 7, 4, 5, jit("#7564b4", rng, 8))
    c.rect(10, 165, 650, 232, hx("#245c3e"))                     # the planter (shopfront green)
    c.rect(10, 165, 650, 176, hx("#3e7d57"))
    c.rect(10, 222, 650, 232, hx("#183f2c"))
    for x in (20, 640):
        c.rect(x - 6, 165, x + 6, 232, hx("#1d4a33"))
    for s in range(5):                                           # ivy trailing over the front of the box
        x0 = 50 + s * 135 + rng.normal(0, 10)
        sp = curve((x0, 170), (x0 + 14, 205), (x0 + 4, 236), 8)
        c.line(sp, hx("#5b4a33"), 1.5)
        for k in range(1, len(sp), 2):
            ivy_leaf(c, sp[k][0], sp[k][1], 16, math.pi / 2 + rng.normal(0, .7), "#3f7d3c", "#8ab84e", "#28503a", rng)
    return c


def f_bench(rng):
    c = Card(500, 290)
    wood, wl, wd = "#b9773f", "#dfa060", "#7e4d2d"
    iron, il = "#244c3a", "#3f7058"
    for x in (60, 440):                                          # legs and arms (cast iron, painted green)
        c.poly([(x - 14, 150), (x + 14, 150), (x + 20, 280), (x + 4, 280), (x, 190), (x - 4, 280), (x - 20, 280)], hx(iron))
        c.poly([(x - 14, 150), (x - 2, 150), (x - 8, 280), (x - 20, 280)], hx(il))
        c.line(curve((x, 60), (x + (24 if x < 200 else -24), 110), (x, 160), 10), hx(iron), 9)
    for k in range(4):                                           # backrest slats
        y = 40 + k * 26
        c.rect(36, y, 464, y + 17, hx(wood))
        c.rect(36, y, 464, y + 5, hx(wl))
        c.rect(36, y + 14, 464, y + 17, hx(wd))
    for k in range(3):                                           # seat slats, seen a little from above
        y = 165 + k * 16
        c.poly([(28 - k * 4, y), (472 + k * 4, y), (474 + k * 4, y + 12), (26 - k * 4, y + 12)], hx(wood))
        c.poly([(28 - k * 4, y), (472 + k * 4, y), (472 + k * 4, y + 4), (28 - k * 4, y + 4)], hx(wl))
    c.rect(20, 213, 480, 220, hx(wd))
    return c


def canopy(c, cx, cy, rx, ry, rng, n=70, holes=6):
    """A painted tree crown: overlapping scalloped leaf masses, dark below / right, light above / left, a few sky holes."""
    cols = ("#2c5440", "#3e7a45", "#5f9e4a", "#9cc95c", "#d2e58a")
    blobs = []
    for _ in range(n):
        a, d = rng.random() * 6.28, math.sqrt(rng.random())
        r = (rx + ry) * (.1 + rng.random() * .08)
        x, y = cx + math.cos(a) * d * (rx - r * 1.15), cy + math.sin(a) * d * (ry - r * 1.05)
        blobs.append((x, y, r))
    for x, y, r in sorted(blobs, key=lambda b: -b[1]):          # back (low) first: upper masses overlap
        lit = ((x - cx) / rx * LIGHT[0] + (y - cy) / ry * LIGHT[1])
        k = int(np.clip(1.6 + lit * 1.6 + rng.normal(0, .35), 0, 3))
        for q in range(9):                                       # scalloped mass: a ring of small round leaf clusters
            qa = q / 9 * 6.28
            c.ell(x + math.cos(qa) * r * .62, y + math.sin(qa) * r * .55, r * .5, r * .45, jit(cols[k], rng, 6))
        c.ell(x, y, r * .75, r * .66, jit(cols[k], rng, 6))
        if k >= 2:                                                # sunlit tops: lighter dabs on the upper left of the mass
            for _ in range(4):
                c.ell(x - r * .35 + rng.normal(0, r * .15), y - r * .35 + rng.normal(0, r * .12), r * .22, r * .16, jit(cols[k + 1], rng, 8))


def f_canopy_a(rng):
    c = Card(540, 440)
    canopy(c, 270, 220, 220, 170, rng)
    return c


def f_canopy_b(rng):
    c = Card(440, 370)
    canopy(c, 220, 185, 176, 140, rng, n=55)
    return c


def f_tree(rng):                   # a whole street tree: trunk + crown
    c = Card(480, 760)
    trunk = "#7a6a58"
    c.poly([(222, 760), (258, 760), (252, 420), (246, 330), (234, 330), (228, 420)], hx(trunk))
    c.poly([(222, 760), (236, 760), (234, 420), (230, 340), (228, 420)], hx("#a08f78"))
    for (x1, y1) in ((150, 300), (340, 290), (250, 220)):
        c.line([(240, 470), (x1, y1)], hx(trunk), 12)
    for _ in range(14):                                          # plane-tree bark patches
        y = 480 + rng.random() * 260
        c.ell(240 + rng.normal(0, 6), y, 6 + rng.random() * 5, 9 + rng.random() * 8, hx("#b8ab92"))
    canopy(c, 240, 270, 220, 230, rng, n=90, holes=10)
    return c


def f_butterfly(rng, a="#f29a38", b="#ffd36b"):
    c = Card(100, 80)
    for s in (-1, 1):
        c.poly([(50, 40), (50 + s * 44, 8), (50 + s * 48, 30), (50 + s * 14, 44)], hx(a))
        c.poly([(50, 42), (50 + s * 36, 50), (50 + s * 30, 72), (50 + s * 8, 58)], hx(b))
        c.ell(50 + s * 36, 20, 5, 4, hx("#3a2a24"))
        c.ell(50 + s * 30, 30, 3, 3, hx("#fff6e0"))
    c.line([(50, 26), (50, 62)], hx("#3a2a24"), 4)
    c.line([(50, 26), (44, 12)], hx("#3a2a24"), 1.2)
    c.line([(50, 26), (56, 12)], hx("#3a2a24"), 1.2)
    return c


def f_bird(rng):                   # a small generic songbird, perched, side view
    c = Card(120, 96)
    c.ell(58, 54, 34, 26, hx("#8a6248"))                         # body
    c.ell(52, 62, 26, 16, hx("#efe0c8"))                         # pale belly
    c.poly([(30, 44), (4, 34), (8, 46), (30, 54)], hx("#5f4334"))  # tail
    c.ell(82, 36, 18, 17, hx("#8a6248"))                         # head
    c.ell(80, 31, 13, 8, hx("#5e4535"))                          # cap
    c.ell(88, 36, 3.2, 3.2, hx("#1e1614"))                       # eye
    c.ell(89, 35, 1.1, 1.1, hx("#ffffff"))
    c.poly([(98, 37), (112, 40), (98, 43)], hx("#e1a43e"))      # beak
    c.poly([(40, 46), (70, 40), (78, 56), (46, 66)], hx("#6d4c38"))   # wing
    for k in range(3):
        c.line([(48 + k * 8, 50), (60 + k * 8, 62)], hx("#4a3428"), 1.5)
    c.line([(54, 78), (52, 90)], hx("#8b6a50"), 2)
    c.line([(64, 78), (66, 90)], hx("#8b6a50"), 2)
    return c


def f_tuft(rng):
    c = Card(210, 120)
    for _ in range(40):
        x = 30 + rng.random() * 150
        a = -math.pi / 2 + (x - 105) / 160 + rng.normal(0, .25)
        L = 40 + rng.random() * 60
        leaf(c, x, 116, L, 3.5, a, "#5b8f3f" if rng.random() < .6 else "#3d6c3c", "#a6c95c", "#2f5536", rng, shape=.5, vein=False)
    for _ in range(4):
        x, y = 40 + rng.random() * 130, 30 + rng.random() * 40
        daisy(c, x, y, 7, rng, petal="#fff7e8")
    return c


def f_succulent(rng):
    c = Card(160, 170)
    for ring, (n, L, col, lit) in enumerate(((9, 56, "#6f9e8c", "#a6cdb8"), (7, 40, "#7fb09a", "#bfe0c9"), (5, 24, "#93c1a7", "#d8f0dc"))):
        for i in range(n):
            a = -math.pi + (i + .5) / n * math.pi + (ring * .2)
            leaf(c, 80, 92, L, L * .38, a, col, lit, "#4f7a6c", rng, shape=.9, vein=False)
            c.ell(80 + math.cos(a) * L * .9, 92 + math.sin(a) * L * .9, 2.5, 2.5, hx("#d98a8a"))
    pot(c, 80, 96, 98, 64, rng, base="#5b7fb3", lit="#86a8d6", shade="#3e5c8a")
    return c


# ---- phase 11: painted clutter (life of the shop): boxes, notes, cuttings, a cushion. Writing is suggested by squiggles, never letters.
def scribble(c, x, y, w, rng, col="#3b3550", width=2.0):
    """A line of 'handwriting': a wavy stroke with small loops, no letters."""
    pts, t = [], 0.0
    while t < w:
        loop = rng.random() < .35
        amp = 3 + rng.random() * 4
        for k in range(6):
            a = k / 6 * math.pi * 2
            pts.append((x + t + (math.cos(a) * 3 if loop else k * 1.2), y - abs(math.sin(a)) * amp * (1 if loop else .5) + rng.normal(0, .6)))
        t += 8 + rng.random() * 6
        if rng.random() < .18:                     # a word gap
            c.line(pts, hx(col), width); pts = []; t += 7
    if len(pts) > 1:
        c.line(pts, hx(col), width)


def box(c, x, y, w, h, top, rng, base="#c99a62", lit="#e3b97f", dark="#8f6a42"):
    """A cardboard box seen a little from above: front face, top face (lit), flaps, tape, a marker label."""
    c.rect(x, y, x + w, y + h, jit(base, rng, 6))
    c.poly([(x, y), (x + w, y), (x + w - top * .25, y - top), (x + top * .25, y - top)], jit(lit, rng, 6))
    c.poly([(x + w * .48, y), (x + w * .52, y), (x + w * .51, y - top), (x + w * .49, y - top)], hx("#b9a37f"))      # tape on the lid
    c.rect(x + w * .47, y, x + w * .53, y + h * .3, hx("#bda882"))
    c.rect(x + w - 7, y, x + w, y + h, hx(dark))                                                                    # shade side
    c.rect(x, y + h - 5, x + w, y + h, hx(dark))
    lx, ly = x + w * .14, y + h * .45
    c.rect(lx - 4, ly - 14, lx + w * .42, ly + 12, hx("#f3ead3"))                                                  # a paper label
    scribble(c, lx, ly, w * .34, rng, "#2f3550", 2.2)


def f_boxes(rng):                  # storage boxes stacked on a unit, with a rolled poster
    c = Card(300, 330)
    box(c, 14, 196, 230, 124, 34, rng)
    box(c, 50, 92, 170, 96, 28, rng, "#c08e5a", "#ddb07a", "#875f3b")
    c.poly([(238, 320), (262, 320), (292, 40), (272, 36)], hx("#e0d8c4"))                                           # rolled poster leaning
    c.poly([(238, 320), (246, 320), (279, 38), (272, 36)], hx("#f6efdd"))
    c.ell(282, 38, 11, 5, hx("#c8bea6"))
    return c


def f_notes(rng):                  # hand-written notes and a receipt, taped / pinned
    c = Card(270, 210)
    slips = [(20, 18, 110, 92, -4, "#f7f0da"), (122, 10, 112, 80, 5, "#f8e7a8"), (40, 100, 100, 96, 3, "#f4d8d0"), (150, 96, 96, 104, -3, "#e6efdc")]
    for x, y, w, h, deg, col in slips:
        a = math.radians(deg); cx, cy = x + w / 2, y + h / 2
        corners = [rot(px - cx, py - cy, a) for px, py in ((x, y), (x + w, y), (x + w, y + h), (x, y + h))]
        c.poly([(cx + px + 3, cy + py + 4) for px, py in corners], hx("#cbbf9f"))                                      # soft drop
        c.poly([(cx + px, cy + py) for px, py in corners], jit(col, rng, 5))
        for k in range(int(h // 22)):
            ox, oy = rot(-w / 2 + 10, -h / 2 + 22 + k * 20, a)
            scribble(c, cx + ox, cy + oy, w * (.55 + .3 * rng.random()), rng, "#3a3a5a", 1.8)
        tx, ty = rot(0, -h / 2, a)
        c.rect(cx + tx - 16, cy + ty - 6, cx + tx + 16, cy + ty + 5, hx("#e8e2cc"))                                  # tape
    c.ell(196, 104, 5, 5, hx("#d9503f"))                                                                            # a pin
    return c


def f_cuttings(rng):               # plant cuttings rooting in a glass jar
    c = Card(150, 240)
    c.rect(38, 128, 112, 226, hx("#d9e8e2"))                                                                        # the jar (pale glass)
    c.rect(38, 160, 112, 226, hx("#b4d5d2"))                                                                        # water
    c.rect(34, 120, 116, 130, hx("#e3ece6"))
    for k in range(4):
        x0 = 75 + (k - 1.5) * 9
        tip = (x0 + rng.normal(0, 22), 20 + rng.random() * 40)
        stem = curve((x0, 214), (x0 + rng.normal(0, 8), 130), tip, 12)
        c.line(stem, hx("#5d7d3c"), 2.4)
        for j in range(3, len(stem) - 4, 3):
            ang = (-1) ** j * (.6 + rng.random() * .5) - math.pi / 2
            leaf(c, stem[j][0], stem[j][1], 26 + rng.random() * 10, 12, ang, "#4f8a43", "#94c25a", "#2f5a34", rng)
        leaf(c, tip[0], tip[1], 22, 10, -math.pi / 2 + rng.normal(0, .4), "#4f8a43", "#94c25a", "#2f5a34", rng)
    c.rect(42, 134, 49, 220, hx("#f4f8f4"))                                                                         # glint
    return c


def f_cushion(rng):                # a plump striped cushion for the bench
    c = Card(330, 104)
    c.ell(165, 56, 160, 44, hx("#c7604a"))
    for k in range(-5, 6):                                                                                           # painted stripes
        x = 165 + k * 28
        hh = 41 * math.sqrt(max(0.0, 1 - ((x - 165) / 158) ** 2))
        c.poly([(x - 6, 56 - hh), (x + 6, 56 - hh), (x + 4, 56 + hh), (x - 8, 56 + hh)], hx("#e9c98f"))
    c.ell(165, 40, 140, 18, hx("#d77a62"))                                                                         # the soft top light
    c.ell(165, 84, 150, 14, hx("#9e4636"))
    for x in (95, 165, 235):
        c.ell(x, 56, 4, 4, hx("#7b3428"))
    return c


def f_blob(rng):                   # soft contact shadow (alpha only, no paper edge)
    return None


FRAMES = [
    # name, painter, pivot (bottom: the card stands on its lower edge; top: hangs from its upper edge; center: billboards)
    ("tree", f_tree, "bottom"), ("ivy_tall", f_ivy_tall, "bottom"), ("garland", f_garland, "top"), ("windowbox", f_windowbox, "bottom"),
    ("canopy_a", f_canopy_a, "center"), ("hanging", f_hanging, "top"), ("canopy_b", f_canopy_b, "center"), ("snake", f_snake, "bottom"),
    ("leafy", f_leafy, "bottom"), ("hydrangea", f_hydrangea, "bottom"), ("bench", f_bench, "bottom"), ("lavender", f_lavender, "bottom"),
    ("geranium", f_geranium, "bottom"), ("daisies", f_daisies, "bottom"), ("succulent", f_succulent, "bottom"), ("tuft", f_tuft, "bottom"),
    ("bird", f_bird, "bottom"), ("butterfly", f_butterfly, "center"), ("butterfly2", lambda r: f_butterfly(r, "#8fc3f0", "#fdf3c4"), "center"),
    ("blob", f_blob, "center"),
    ("boxes", f_boxes, "bottom"), ("notes", f_notes, "center"), ("cuttings", f_cuttings, "bottom"), ("cushion", f_cushion, "bottom"),
]


# ------------------------------------------------------------------------------------------------- gouache pass and paper edge
def vnoise(h, w, cell, rng):
    gh, gw = h // cell + 2, w // cell + 2
    g = rng.random((gh, gw)).astype(np.float32)
    yy = np.linspace(0, gh - 1.001, h)
    xx = np.linspace(0, gw - 1.001, w)
    y0, x0 = yy.astype(int), xx.astype(int)
    fy, fx = (yy - y0)[:, None], (xx - x0)[None, :]
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a = g[y0][:, x0] * (1 - fx) + g[y0][:, x0 + 1] * fx
    b = g[y0 + 1][:, x0] * (1 - fx) + g[y0 + 1][:, x0 + 1] * fx
    return a * (1 - fy) + b * fy


def dilate(m, r):
    out = m.copy()
    for i in range(r):
        p = np.pad(out, 1)
        if i % 2 == 0:      # square
            out = np.max([p[dy:dy + m.shape[0], dx:dx + m.shape[1]] for dy in range(3) for dx in range(3)], axis=0)
        else:               # cross: square + cross alternate -> a rounder (octagonal) edge
            out = np.max([p[1:-1, 1:-1], p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]], axis=0)
    return out


def box_blur(a, r):
    if r <= 0:
        return a
    k = 2 * r + 1
    p = np.pad(a, ((r, r), (r, r)) + ((0, 0),) * (a.ndim - 2), mode="edge")
    c = np.cumsum(np.cumsum(p, 0), 1)
    c = np.pad(c, ((1, 0), (1, 0)) + ((0, 0),) * (a.ndim - 2))
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


def finish(card, rng):
    """Downsample, gouache texture (soft value wash, dry-brush streaks, paper tooth), the painted light, then the hairline."""
    im = card.im.resize((card.w, card.h), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255
    rgb, al = a[..., :3], a[..., 3]
    h, w = al.shape
    wash = vnoise(h, w, 38, rng) - .5
    streak = vnoise(h, w * 1, 6, rng)                       # dry-brush: fine noise smeared along a random direction
    ang = rng.random() * math.pi
    sx, sy = int(round(math.cos(ang) * 5)), int(round(math.sin(ang) * 5))
    streak = (streak + np.roll(streak, (sy, sx), (0, 1)) + np.roll(streak, (-sy, -sx), (0, 1))) / 3 - .5
    tooth = rng.random((h, w)).astype(np.float32) - .5
    rgb = rgb * (1 + .09 * wash[..., None] + .07 * streak[..., None] + .025 * tooth[..., None])
    # the painted light (phase 14): shade toward the shop's blue-violet, lights a touch warmer (cream-gold), as the decor's painted ramp
    lum = rgb.mean(-1, keepdims=True)
    k_sh = np.clip((.5 - lum) / .35, 0, 1) ** 1.2 * .55
    k_li = np.clip((lum - .62) / .3, 0, 1) * .5
    rgb = rgb * (1 + k_sh * (SHADE - 1)) * (1 + k_li * (np.array([1.05, 1.02, .93]) - 1))
    rgb = np.clip(rgb, 0, 1)
    # the line: a hand-drawn warm brown hairline round the silhouette (pressure varies along it), drawn just outside the painted shape and
    # over its anti-aliased rim; the cards' own painted marks stay as they are
    solid = (al > .5).astype(np.float32)
    ring = np.clip(box_blur(dilate(solid, 1), 1) * 1.6 - box_blur(solid, 1) * .55, 0, 1) * (1 - solid * .85)
    pressure = .62 + .38 * vnoise(h, w, 9, rng)
    line_a = np.clip(ring * 1.1, 0, 1)                                        # (the pressure is in the colour: a noisy alpha compresses badly)
    line_col = INK + (INK_LIGHT - INK) * (1 - pressure)[..., None]
    out_rgb = line_col * (1 - al[..., None]) + rgb * al[..., None]
    rim = np.clip(al * (1 - solid) + (al > .05) * (al < .95), 0, 1)[..., None] * .6          # the shape's own soft rim: half line
    out_rgb = out_rgb * (1 - rim) + line_col * rim
    out_a = np.maximum(line_a, al)
    out_rgb = np.where(out_a[..., None] < .02, INK, out_rgb)                    # empty texels: one flat colour (no noise to compress)
    return np.concatenate([out_rgb, out_a[..., None]], -1)


def blob_frame(w=128, h=64):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = ((xx - w / 2 + .5) / (w / 2 - 4)) ** 2 + ((yy - h / 2 + .5) / (h / 2 - 3)) ** 2
    al = np.clip(1 - d, 0, 1) ** 1.6
    return np.concatenate([np.zeros((h, w, 3), np.float32), al[..., None]], -1)


def build():
    os.makedirs(OUT, exist_ok=True)
    images = []
    for i, (name, fn, pivot) in enumerate(FRAMES):
        rng = np.random.default_rng(100 + i)
        if name == "blob":
            img = blob_frame()
        else:
            card = fn(rng)
            # leave the inner margin for the paper edge: paint into a padded card
            pad = Card(card.w + 2 * PAD, card.h + 2 * PAD)
            pad.im.paste(card.im, (PAD * SS, PAD * SS))
            img = finish(pad, rng)
        images.append((name, pivot, img))
    # shelf packing, tallest first
    W, gap = 2048, 4
    order = sorted(range(len(images)), key=lambda k: -images[k][2].shape[0])
    x = y = shelf = 0
    rects = {}
    for k in order:
        h, w = images[k][2].shape[:2]
        if x + w > W:
            x, y, shelf = 0, y + shelf + gap, 0
        rects[k] = (x, y, w, h)
        x += w + gap
        shelf = max(shelf, h)
    H = int(math.ceil((y + shelf) / 64) * 64)
    atlas = np.zeros((H, W, 4), np.float32)
    atlas[..., :3] = INK                          # transparent texels carry the line's colour: no light fringes when filtered
    meta = {"size": [W, H], "edge": EDGE, "frames": {}}
    for k, (name, pivot, img) in enumerate(images):
        x, y, w, h = rects[k]
        if name == "blob":
            atlas[y:y + h, x:x + w, 3] = img[..., 3]
            atlas[y:y + h, x:x + w, :3] = 0
        else:
            atlas[y:y + h, x:x + w] = img
        meta["frames"][name] = {"rect": [x, y, w, h], "pivot": pivot}
    rgba = (np.clip(atlas, 0, 1) * 255 + .5).astype(np.uint8)
    # quality 80 / 76: the gouache flats compress well; the pair stays under ~400 KB (phase 14: decor.webp ~250 KB, decor-1k.webp ~150 KB)
    # phase 14: the hairline lets the leaves' own gaps show (the old 5 px paper edge filled them): a richer alpha, compressed lossy (70)
    Image.fromarray(rgba, "RGBA").save(os.path.join(OUT, "decor.webp"), quality=80, method=6, alpha_quality=70)
    Image.fromarray(rgba, "RGBA").resize((W // 2, H // 2), Image.LANCZOS).save(os.path.join(OUT, "decor-1k.webp"), quality=76, method=6, alpha_quality=70)
    with open(os.path.join(OUT, "decor.json"), "w") as f:
        json.dump(meta, f, indent=1)
    print(f"[decor] {len(images)} frames, atlas {W}x{H}")


if __name__ == "__main__":
    build()
