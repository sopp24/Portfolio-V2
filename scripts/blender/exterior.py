"""SIDE A RECORDS, the outside: the storefront, the building's brick facade, the pavement, the street and the facades across it, a plane
tree and a lamp post. Built in three.js world metres like the interior (shoplib.py), baked with daylight (sun + sky) into their own
lightmap atlas (the exterior atlas: `lightmap-ext.webp`), so the intro shot, the doors opening and the views through the windows show the
same warm, realistic light as the inside of the shop.

Used by build_shop.py: `make_textures(save, ph)` composes the exterior textures (assets/shop/tex/x-*.webp, sky.webp) and `build(X, L, ...)`
adds the geometry to the exterior Builder. Every texture is CC0 (Poly Haven) or drawn here (awning, foliage, facades across the street,
sky): no brand, logo, sign text or artwork from anywhere else. The shop's fascia lettering is painted at runtime (src/scene/shop.js) on the
`x_sign` quad, so the bake lights it but no text is baked into a file.
"""
import math

import numpy as np

import brush as BRUSH
import paint as PAINT
import shoplib as S

# Runtime material table (shop.json -> materials). `lightmap: "ext"` = the exterior atlas; colours are linear and multiply the map.
GREEN = [.030, .088, .056]        # the shopfront paint (deep bottle green), linear
MATERIALS = {
    "x_brick":     {"map": "x-brick", "normalMap": "x-brick-n", "roughness": .9, "normalScale": .9, "color": [1, 1, 1], "lightmap": "ext"},
    "x_paint":     {"map": "x-paint", "normalMap": "wood-n", "roughness": .5, "normalScale": .25, "color": GREEN, "lightmap": "ext", "envMapIntensity": .28},
    "x_paint_red": {"map": "x-paint", "normalMap": "wood-n", "roughness": .45, "normalScale": .25, "color": [.2, .022, .018], "lightmap": "ext"},
    "x_frame":     {"map": "x-paint", "roughness": .5, "color": [.78, .75, .69], "lightmap": "ext"},
    "x_stone":     {"map": "x-stone", "roughness": .8, "color": [1, 1, 1], "lightmap": "ext"},
    "x_pave":      {"map": "x-pave", "normalMap": "x-pave-n", "roughness": .85, "normalScale": .8, "color": [1, 1, 1], "lightmap": "ext"},
    "x_asphalt":   {"map": "x-asphalt", "roughness": .92, "color": [1, 1, 1], "lightmap": "ext"},
    "x_line":      {"roughness": .7, "color": [.78, .77, .72], "lightmap": "ext"},
    "x_awning":    {"map": "x-awning", "roughness": .95, "color": [1, 1, 1], "lightmap": "ext"},
    "x_glass":     {"roughness": .06, "metalness": .1, "color": [.018, .022, .026], "envMapIntensity": 1.4, "lightmap": "ext"},
    "x_iron":      {"roughness": .45, "metalness": .55, "color": [.016, .022, .019], "lightmap": "ext"},
    "x_brass":     {"roughness": .32, "metalness": .9, "color": [.62, .45, .2], "lightmap": "ext"},
    "x_lamp":      {"roughness": .2, "color": [.9, .86, .74], "lightmap": "ext"},
    "x_bark":      {"map": "x-bark", "normalMap": "x-bark-n", "roughness": .95, "normalScale": 1, "color": [1, 1, 1], "lightmap": "ext"},
    "x_leaves":    {"map": "x-leaves", "roughness": .8, "color": [1, 1, 1], "lightmap": "ext"},
    "x_sign":      {"atlas": "sign", "normalMap": "wood-n", "roughness": .42, "normalScale": .2, "color": [1, 1, 1], "lightmap": "ext", "envMapIntensity": .35},
}
# what the bake sees for materials whose look is painted at runtime
BAKE_ALBEDO = {"x_sign": (.05, .09, .065)}


def _smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def paint_clump(img, cx, cy, rx, ry, rng, cols, n=28, rmin=.28, rmax=.5, hl=.55):
    """Phase 14 (a hand-painted summer street): a clump of foliage painted like a film background's bush, a union of round leaf masses
    in three or four flat greens, the lit ones on top and to the sun side (upper left), each with a lighter cap. img: HxWx3 linear (in
    place); cx, cy, rx, ry in pixels; cols: (dark, mid, light, highlight) linear."""
    H, W = img.shape[:2]
    blobs = []
    for _ in range(n):
        a = rng.random() * 2 * math.pi
        d = math.sqrt(rng.random())
        bx, by = cx + math.cos(a) * d * rx * .78, cy + math.sin(a) * d * ry * .78
        r = (rmin + (rmax - rmin) * rng.random()) * min(rx, ry)
        lit = float(np.clip(.5 - .55 * (by - cy) / max(ry, 1) - .25 * (bx - cx) / max(rx, 1) + (rng.random() - .5) * .35, 0, 1))
        blobs.append((lit, bx, by, r))
    blobs.sort()
    for lit, bx, by, r in blobs:
        y0, y1 = int(max(0, by - r - 2)), int(min(H, by + r + 2))
        x0, x1 = int(max(0, bx - r - 2)), int(min(W, bx + r + 2))
        if y1 <= y0 or x1 <= x0:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
        wob = 1 + .12 * np.sin(np.arctan2(yy - by, xx - bx) * 5 + bx)
        dd = np.hypot(xx - bx, yy - by) / (r * wob)
        k = np.clip((1 - dd) * r * .9, 0, 1)[..., None]
        c = cols[0] + (cols[1] - cols[0]) * min(1, lit * 2) + (cols[2] - cols[1]) * max(0, lit * 2 - 1)
        img[y0:y1, x0:x1] = img[y0:y1, x0:x1] * (1 - k) + c * k
        if lit > hl:                                    # the sunlit cap of the leaf mass
            dc = np.hypot(xx - (bx - r * .22), yy - (by - r * .3)) / (r * .55 * wob)
            kc = np.clip((1 - dc) * r * .6, 0, 1)[..., None] * (lit - hl) / (1 - hl)
            img[y0:y1, x0:x1] = img[y0:y1, x0:x1] * (1 - kc) + cols[3] * kc


def paint_flowers(img, x0, x1, y, h, rng, n, palette):
    """Small painted flower heads (dots with a lighter centre) over a band of foliage (pixels)."""
    H, W = img.shape[:2]
    for _ in range(n):
        fx, fy = x0 + rng.random() * (x1 - x0), y - rng.random() * h
        c = palette[int(rng.random() * len(palette))]
        r = 1.1 + rng.random() * 1.3
        ya, yb, xa, xb = int(max(0, fy - r - 1)), int(min(H, fy + r + 2)), int(max(0, fx - r - 1)), int(min(W, fx + r + 2))
        if yb <= ya or xb <= xa:
            continue
        yy, xx = np.mgrid[ya:yb, xa:xb].astype(np.float32)
        k = np.clip(r + .5 - np.hypot(xx - fx, yy - fy), 0, 1)[..., None]
        img[ya:yb, xa:xb] = img[ya:yb, xa:xb] * (1 - k) + c * k


# =================================================================================================== textures
def make_textures(save, ph):
    """Compose the exterior textures into assets/shop/tex/ (save(name, srgb_array, quality, low) as in build_shop.make_textures)."""
    lin, srgb = S.srgb_to_linear, S.linear_to_srgb
    rng = np.random.default_rng(97)

    # brick (phase 12, a painted background's brick): a warm wash of brick colour with only SOME bricks drawn (lighter or darker patches,
    # a few broken mortar strokes), like a background painter indicating the bond instead of a photo of every brick. Tile = .9 m:
    # 4 bricks of 22.5 cm across, 12 courses of 7.5 cm (stretcher bond).
    N = 1024
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    rngb = np.random.default_rng(41)
    wash = S.fbm(N, 3, 61, 3)
    # phase 13: a browner terracotta (the warm grade turned the old one salmon), with broad brown / burnt patches in the wash
    base = lin(np.array([.45, .3, .25]))[None, None] * (.84 + .26 * wash)[..., None]
    base *= 1 + .06 * (S.fbm(N, 9, 62, 2) - .5)[..., None] * np.array([1.0, .6, .3])      # warm / cool drift within the wash
    burnt = _smooth(.5, .75, S.fbm(N, 5, 66, 3))[..., None]
    base *= 1 - burnt * (1 - np.array([.72, .68, .76]))                                   # brown-violet burnt patches
    rows, cols = 12, 4
    ch, cw = N / rows, N / cols
    row = (yy // ch).astype(int)
    off = np.where(row % 2 == 1, cw / 2, 0)
    col = (((xx + off) // cw) % cols).astype(int)
    fy = (yy % ch) / ch
    fx = ((xx + off) % cw) / cw
    drawn = rngb.random((rows, cols)) < .6
    tone = np.sign(rngb.random((rows, cols)) - .45) * (.12 + .16 * rngb.random((rows, cols)))
    hue = rngb.random((rows, cols))
    wob = (S.fbm(N, 24, 63, 2) - .5) * .12                                             # hand-drawn, slightly uneven brick edges
    inner = _smooth(.0, .09, np.minimum(fy + wob, 1 - fy - wob)) * _smooth(.0, .035, np.minimum(fx + wob * .5, 1 - fx - wob * .5))
    k = drawn[row, col] * inner
    tint = np.stack([1 + tone[row, col] * (1 + .4 * hue[row, col]), 1 + tone[row, col] * .9, 1 + tone[row, col] * (.7 - .5 * hue[row, col])], -1)
    # phase 13: the drawn bricks in a small palette of brick colours (brown, ochre, burnt purple-brown, red) instead of one hue
    pal = np.array([[.8, .76, .8], [1.12, 1.06, .9], [.66, .58, .7], [1.06, .84, .78]], np.float32)
    kind = rngb.integers(0, 4, (rows, cols))
    tint = tint * pal[kind[row, col]]
    b = base * (1 + (tint - 1) * k[..., None])
    # mortar: broken light strokes under / beside the drawn bricks only (and a few stray ones), never a full grid
    brk = S.fbm(N, 16, 64, 2)
    under = _smooth(.2, .04, fy) * (drawn[row, col] | (rngb.random((rows, cols)) < .15)[row, col]) * _smooth(.42, .6, brk)
    side = _smooth(.05, .01, np.minimum(fx, 1 - fx)) * drawn[row, col] * _smooth(.48, .64, brk)
    mort = S.box_blur(np.clip(np.maximum(under, side), 0, 1).astype(np.float32), 2, 2) * .42
    b = b * (1 - mort[..., None]) + lin(np.array([.78, .68, .56]))[None, None] * mort[..., None]
    b *= (1 - .1 * _smooth(.55, 1.0, yy / N) * (S.fbm(N, 5, 65, 2) > .5))[..., None]        # a little soot in patches
    save("x-brick", srgb(b.astype(np.float32)), 82, True)
    hgt = S.box_blur((k * .6 + (1 - mort) * .4).astype(np.float32), 2, 2)
    save("x-brick-n", S.resize(S.normal_from_height(hgt, 1.2).astype(np.float32), 512), 88, False)

    # paint: near-white satin paint over timber (the runtime colour tints it): faint grain + brush strokes, a few worn specks
    w = S.luminance(lin(S.load_image(ph("wood_table_worn", "Diffuse"))))
    w = (w - w.mean()) / (w.std() + 1e-6)
    p = .82 + .025 * np.clip(w, -2.5, 2.5) + .03 * (S.fbm(1024, 6, 5, 3) - .5)
    p = S.resize(np.repeat(p[..., None], 3, 2).astype(np.float32), 512)
    save("x-paint", srgb(p), 80, False)

    # stone: granite / limestone plinth, sills and kerb, lighter and warmer than the source
    g = lin(S.load_image(ph("granite_tile", "Diffuse")))
    gl = S.luminance(g); gl = gl / gl.mean()
    st = lin(np.array([.62, .6, .56]))[None, None] * (.75 + .25 * gl)[..., None]
    save("x-stone", srgb(S.resize(st, 512)), 80, False)

    # pavement slabs
    pv = lin(S.load_image(ph("concrete_pavement", "Diffuse")))
    pv = (pv * .45 + S.luminance(pv)[..., None] * .55) * np.array([1.0, .99, .97]) * 1.08    # less pink: a grey-beige concrete
    save("x-pave", srgb(pv), 80, True, post=lambda a: BRUSH.painted_joints(a, nx=3, ny=6, seed=71, width=5, dark=.68, stagger=True))   # phase 15: 60 x 30 cm slabs drawn by hand
    save("x-pave-n", S.resize(S.load_image(ph("concrete_pavement", "nor_gl")), 512), 88, False)

    # asphalt
    a = lin(S.load_image(ph("asphalt_02", "Diffuse")))
    save("x-asphalt", srgb(S.resize(a, 512)), 82, False)

    # bark (plane tree)
    save("x-bark", S.resize(S.load_image(ph("bark_platanus", "Diffuse")), 512), 84, False)
    save("x-bark-n", S.resize(S.load_image(ph("bark_platanus", "nor_gl")), 256), 88, False)

    # foliage (phase 12: lush painted clumps): a sap-green ground, then rounded leaf-clusters dabbed in three greens (deep blue-green,
    # sap, warm yellow-green), each cluster a scalloped disc with a lighter upper rim; soft and saturated, few dark gaps. Tileable.
    N = 512
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    greens = [lin(np.array(c)) for c in ((.13, .3, .22), (.26, .46, .2), (.42, .58, .2), (.6, .7, .3))]
    f = np.zeros((N, N, 3), np.float32) + greens[1] * .8
    for _ in range(300):
        cx, cy = rng.random() * N, rng.random() * N
        r = 12 + rng.random() * 18
        dx = (xx - cx + N / 2) % N - N / 2
        dy = (yy - cy + N / 2) % N - N / 2
        ang = np.arctan2(dy, dx)
        rr = np.sqrt(dx * dx + dy * dy) / (r * (1 + .12 * np.sin(ang * (5 + int(rng.integers(0, 3))) + rng.random() * 6)))
        m = rr < 1
        t = rng.random()
        c0 = greens[0] if t < .14 else greens[1] if t < .66 else greens[2]
        rim = np.clip((-dy / r) * .5 + .5, 0, 1) * _smooth(.55, 1.0, rr)                       # the lit upper edge of the clump
        cc = c0[None, None] * (1 - .25 * _smooth(.2, 1.0, rr))[..., None] + (greens[3] - c0)[None, None] * (rim * .55)[..., None]
        f[m] = cc[m]
    f *= (.9 + .2 * S.fbm(N, 4, 13, 3))[..., None]
    save("x-leaves", srgb(f), 84, False)

    # awning canvas: wide bottle-green and cream stripes, woven texture, sun-faded toward the outer edge (v = 1)
    A = 512
    yy, xx = np.mgrid[0:A, 0:A].astype(np.float32)
    stripe = ((xx // (A / 8)) % 2 == 0)
    c_g = lin(np.array([.12, .25, .19])); c_c = lin(np.array([.86, .82, .7]))
    aw = np.where(stripe[..., None], c_g[None, None], c_c[None, None]).astype(np.float32)
    weave = .94 + .06 * ((np.sin(xx * 1.9) * np.sin(yy * 1.9)) > 0)
    aw *= weave[..., None] * (.92 + .1 * S.fbm(A, 5, 21, 3))[..., None]
    aw = aw * (1 + .12 * (yy / A))[..., None]
    save("x-awning", srgb(aw), 80, False)

    # facades across the street: four 6 m x 12 m modules side by side (brick, cream render, ochre render, grey stone), ground-floor shops
    # without lettering, three floors of tall windows with frames, shutters and balcony rails. 42.7 px / m.
    FW, FH = 256, 512
    ppm = FW / 6.0
    out = np.zeros((FH, FW * 4, 3), np.float32)
    brick = S.resize(lin(S.load_image(ph("large_red_bricks", "Diffuse"))), int(2.0 * ppm), int(2.0 * ppm))
    plaster = lin(S.load_image(ph("plaster_grey_04", "Diffuse")))
    plaster = S.resize(plaster, int(1.5 * ppm), int(1.5 * ppm))
    pl = S.luminance(plaster); pl = pl / pl.mean()
    bases = [None, lin(np.array([.78, .72, .6])), lin(np.array([.74, .58, .36])), lin(np.array([.6, .59, .56]))]
    shop_cols = [lin(np.array(c)) for c in ([.1, .14, .22], [.35, .08, .06], [.14, .2, .12], [.12, .12, .13])]
    rng2 = np.random.default_rng(5)
    for k in range(4):
        m = np.zeros((FH, FW, 3), np.float32)
        ty, tx = np.mgrid[0:FH, 0:FW]
        if k == 0:
            m = brick[ty % brick.shape[0], tx % brick.shape[1]]
        else:
            m = bases[k][None, None] * (.8 + .2 * pl[ty % pl.shape[0], tx % pl.shape[1]])[..., None]
        Y = lambda y_m: int(FH - y_m * ppm)          # noqa: E731  (metres above the pavement -> row)
        X = lambda x_m: int(x_m * ppm)               # noqa: E731
        # ground floor shop: painted fascia band and dark glazing with a lit interior hint
        m[Y(3.6):Y(3.0)] = shop_cols[k]
        m[Y(3.0):Y(0.0), X(.3):X(5.7)] = shop_cols[k] * .8
        gl0 = lin(np.array([.05, .06, .07]))
        m[Y(2.85):Y(.5), X(.55):X(3.6)] = gl0 + lin(np.array([.35, .28, .18])) * rng2.random() * .5
        m[Y(2.6):Y(0.0), X(4.0):X(5.4)] = gl0 * 1.2
        m[Y(3.0):Y(2.92)] *= .5
        # cornice over the ground floor
        m[Y(3.75):Y(3.6)] = m[Y(3.75):Y(3.6)] * 1.15 + .02
        m[Y(3.62):Y(3.58)] *= .55
        # three floors of windows (two per module), with frames, a sill shadow, shutters on some modules, balcony rails on the first
        for fl in range(3):
            y0 = 4.4 + fl * 2.6
            for wx in (1.1, 3.6):
                x0, x1, ya, yb = wx, wx + 1.15, y0, y0 + 1.75
                fr = lin(np.array([.86, .84, .8]))
                m[Y(yb + .08):Y(ya - .05), X(x0 - .08):X(x1 + .08)] = fr
                sky = lin(np.array([.5, .6, .72]))
                for r_ in range(Y(yb), Y(ya)):
                    t = (r_ - Y(yb)) / max(1, Y(ya) - Y(yb))
                    m[r_, X(x0):X(x1)] = gl0 * (1 - .4 * t) + sky * .35 * (1 - t) ** 2
                m[Y(yb):Y(ya), X((x0 + x1) / 2) - 1:X((x0 + x1) / 2) + 1] = fr
                m[Y(ya + .95):Y(ya + .9), X(x0):X(x1)] = fr
                if rng2.random() < .3:                                    # a curtain half drawn
                    m[Y(yb):Y(ya + .3), X(x0):X(x0 + .35)] = lin(np.array([.8, .74, .62])) * .7
                m[Y(ya - .05):Y(ya - .12), X(x0 - .1):X(x1 + .1)] *= .55  # sill shadow
                if k in (1, 2):                                          # louvred shutters folded back
                    shc = lin(np.array([.3, .38, .32])) if k == 1 else lin(np.array([.42, .44, .46]))
                    for sx0 in (x0 - .62, x1 + .1):
                        m[Y(yb):Y(ya), X(sx0):X(sx0 + .5)] = shc
                        for r_ in range(Y(yb), Y(ya), 3):
                            m[r_, X(sx0):X(sx0 + .5)] *= .7
                if fl == 0:                                              # wrought-iron rail
                    m[Y(ya + .95):Y(ya + .92), X(x0 - .1):X(x1 + .1)] = .02
                    for xr in np.arange(x0 - .05, x1 + .1, .12):
                        m[Y(ya + .95):Y(ya), X(xr):X(xr) + 1] = .03
        # phase 14 (a lush painted summer street): the ground floor glass catches the sky and a warm-lit room instead of a black hole,
        # striped awnings over two of the shops, flower boxes under most windows, ivy up two of the buildings, potted shrubs by the doors
        for r_ in range(Y(2.85), Y(.5)):
            t = (r_ - Y(2.85)) / max(1, Y(.5) - Y(2.85))
            m[r_, X(.55):X(3.6)] = lin(np.array([.46, .55, .6])) * (1 - t) ** 1.5 * .8 + lin(np.array([.5, .38, .24])) * t * .55 + .01
        if k in (1, 3):
            awc = (lin(np.array([.86, .82, .7])), lin(np.array([.62, .16, .12]) if k == 1 else np.array([.12, .4, .42])))
            for xs in range(X(.2), X(5.8)):
                stripe = awc[int((xs - X(.2)) / (.3 * ppm)) % 2]
                m[Y(3.0):Y(2.35), xs] = stripe * np.linspace(1.08, .82, Y(2.35) - Y(3.0))[:, None]
                sc = int(3 * abs(math.sin((xs - X(.2)) / (.3 * ppm) * math.pi)))          # scalloped edge
                m[Y(2.35):Y(2.35) + sc, xs] = stripe * .8
            m[Y(2.35) + 3:Y(2.35) + 9, X(.2):X(5.8)] *= .6                                 # its soft shadow on the glass
        leaf = [lin(np.array(c)) for c in ([.09, .22, .16], [.2, .42, .22], [.42, .64, .27], [.7, .8, .4])]
        flowers = [lin(np.array(c)) for c in ([.86, .2, .16], [.95, .55, .62], [.96, .93, .86], [.95, .72, .2])]
        for fl in range(3):
            y0 = 4.4 + fl * 2.6
            for wx in (1.1, 3.6):
                if rng2.random() < .75:
                    bx0, bx1 = X(wx - .05), X(wx + 1.2)
                    paint_clump(m, (bx0 + bx1) / 2, Y(y0 - .02), (bx1 - bx0) * .55, 6, rng2, leaf, n=14, rmin=.5, rmax=.9)
                    m[Y(y0 - .08):Y(y0 - .3), bx0:bx1] = lin(np.array([.36, .22, .14]) if k != 1 else np.array([.2, .34, .26]))
                    paint_flowers(m, bx0 + 2, bx1 - 2, Y(y0 - .02), 6, rng2, 14, flowers)
        if k in (0, 3):                                                       # ivy up one side, from the pavement to the second floor
            xs = X(.35) if k == 0 else X(5.65)
            for yv in np.arange(.3, 9.5, .55):
                w = 1.1 - yv / 12
                paint_clump(m, xs + (rng2.random() - .5) * 8, Y(yv), w * ppm * .5, .5 * ppm, rng2, leaf, n=6, rmin=.4, rmax=.75)
        for dx in (.25, 5.75):                                                # potted shrubs either side of the shop door / window
            paint_clump(m, X(dx), Y(.55), .38 * ppm, .5 * ppm, rng2, leaf, n=14)
            m[Y(.32):Y(0.0), X(dx - .2):X(dx + .2)] = lin(np.array([.6, .32, .2]))
        # parapet and roof line
        m[Y(12.0):Y(11.6)] = m[Y(12.0):Y(11.6)] * 1.1 + .015
        m[Y(11.62):Y(11.55)] *= .5
        out[:, k * FW:(k + 1) * FW] = m
    out[:, ::FW] *= .7                                                      # party walls between buildings
    save("x-facades", srgb(out), 84)      # phase 14: a 512 px version for the low tier (it is ~15 m away)

    # the view through the back window (an emissive plane behind it): a defocused courtyard facade in daylight (from the module above)
    st = np.zeros((384, 512, 3), np.float32)
    mod = out[int(FH * .25):int(FH * .25) + 384, FW:FW * 3]
    st[:] = S.resize(mod, 512, 384)
    # phase 14: a green courtyard - a sunlit tree crown over the far wall and climbing plants (a summer film's window, not a grey wall)
    rngc = np.random.default_rng(23)
    leafc = [lin(np.array(c)) for c in ([.1, .26, .18], [.24, .5, .24], [.5, .72, .3], [.8, .88, .48])]
    sky = lin(np.array([.62, .78, .92]))
    for r_ in range(0, 110):
        st[r_] = st[r_] * (r_ / 110) ** 2 + sky * (1 - (r_ / 110) ** 2)
    paint_clump(st, 330, 70, 230, 120, rngc, leafc, n=70, rmin=.16, rmax=.32)
    paint_clump(st, 40, 150, 90, 160, rngc, leafc, n=34, rmin=.2, rmax=.38)
    paint_clump(st, 470, 300, 80, 110, rngc, leafc, n=28, rmin=.2, rmax=.4)
    st = st * .9 + lin(np.array([.55, .62, .72])) * .1
    st = S.box_blur(st, 3, 3, wrap=False)
    save("street", srgb(st * 1.1), 86, False)


def render_sky(sun_dir, out_path, CACHE):
    """Sky for the runtime backdrop sphere and the bake: Blender's physical sky (multiple scattering), without the sun disc, + soft clouds.
    Returns the world strength that makes the sky's mean upper-hemisphere radiance ~0.75 (the bake's daylight level)."""
    import bpy
    sc = bpy.context.scene
    world = sky_world(sun_dir, 1.0)
    sc.world = world
    cam = bpy.data.objects.new("sky_cam", bpy.data.cameras.new("sky_cam"))
    sc.collection.objects.link(cam)
    cam.data.type = "PANO"
    cam.data.panorama_type = "EQUIRECTANGULAR"
    cam.rotation_euler = (math.pi / 2, 0, 0)       # looking along +y (Blender) = three.js -z
    sc.camera = cam
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 4
    sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = 1024, 512
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "OPEN_EXR"
    path = CACHE + "/sky.exr"
    sc.render.filepath = path
    hidden = [o for o in sc.objects if o.type == "MESH" and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    bpy.ops.render.render(write_still=True)
    for o in hidden:
        o.hide_render = False
    bpy.data.objects.remove(cam)
    img = bpy.data.images.load(path, check_existing=False)
    a = np.array(img.pixels[:], np.float32).reshape(512, 1024, img.channels)[::-1][..., :3]
    bpy.data.images.remove(img)
    upper = a[:256]
    strength = .75 / max(1e-4, float(upper.mean()))
    # display version (phase 9): a painted golden-afternoon sky drawn by paint.painted_sky (gradient, glow, strata, cel-shaded cumulus);
    # the physical sky above only sets the bake's daylight level
    out = PAINT.painted_sky(2048, 1024, sun_dir)
    S.save_image(out, out_path, 86)
    return strength


def sky_world(sun_dir, strength, tint=None):
    import bpy
    world = bpy.data.worlds.get("sky") or bpy.data.worlds.new("sky")
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "MULTIPLE_SCATTERING"
    sky.sun_disc = False
    sun = -np.asarray(sun_dir, dtype=np.float64)
    sun /= np.linalg.norm(sun)
    b = S.to_blender(sun)
    sky.sun_elevation = math.asin(max(-1, min(1, b[2])))
    sky.sun_rotation = math.atan2(b[0], b[1]) % (2 * math.pi)     # (checked: the glow lines up with a marker placed along the sun)
    sky.air_density = 1.0
    sky.aerosol_density = 1.6
    if tint is not None:            # phase 9: the bake's skylight is tinted violet-blue (cool shade against the golden sun)
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 1.0
        a_in = next(i for i in mul.inputs if i.name == "A" and i.type == "RGBA")
        b_in = next(i for i in mul.inputs if i.name == "B" and i.type == "RGBA")
        nt.links.new(sky.outputs["Color"], a_in)
        b_in.default_value = (*tint, 1.0)
        nt.links.new(next(o for o in mul.outputs if o.type == "RGBA"), bg.inputs["Color"])
    else:
        nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = strength
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return world


# =================================================================================================== geometry
def build(X, XF, L, anchors):
    """The exterior: storefront joinery, the building's facade, pavement, road, the facades across the street, a plane tree, a lamp post.
    X: S.Builder (lightmapped, exterior atlas); XF: the facades across the street (unlit, pre-shaded, no shadow in the bake: the low sun
    would otherwise put the whole storefront in their shade)."""
    R, F = L["ROOM"], L["FRONT"]
    zF = R["zFront"]
    T = .3
    zo = zF + T                          # outer face of the front wall
    wa, wb, dr = F["windowA"], F["windowB"], F["door"]
    sill, lintel, door_top = F["sill"], F["lintel"], F["doorTop"]
    SX0, SX1 = -3.9, 3.9                 # the shopfront: painted timber over the brick
    FAS0, FAS1, COR = 3.0, 3.62, 3.82    # fascia bottom / top, cornice top
    dp = .1                              # pilaster depth in front of the brick
    X.density = 1.0

    # ---------------------------------------------------------------- brick facade with the neighbours' ground floors
    holes = [(SX0, SX1, -1, COR)]
    nb = [(-5.9, -4.9, 0, 2.6, "x_paint_red"), (-8.8, -6.6, .9, 2.6, "x_glass"), (5.0, 7.2, 0, 3.3, "x_paint"), (8.0, 9.6, .9, 2.6, "x_glass")]
    upper = []
    for fl, y0 in enumerate((4.7, 7.6)):
        for x in (-8.4, -6.2, -3.3, -1.1, 1.1, 3.3, 6.2, 8.4):
            upper.append((x - .55, x + .55, y0, y0 + 1.8))
    allh = holes + [h[:4] for h in nb] + upper
    X.wall("x_brick", ("z", zo), -10.5, 10.5, 0, 4.25, allh, tile=.9)
    X.density = .35                                                    # above the shop: seen from the pavement only, at a distance
    X.wall("x_brick", ("z", zo), -10.5, 10.5, 4.25, 11.2, allh, tile=.9)
    X.density = 1.0
    X.density = .55
    for (a0, a1, b0, b1, mat) in nb:                                   # recessed doors and windows of the neighbours
        rd = .22
        X.box("x_brick", (.002, b1 - b0, rd), (a0, (b0 + b1) / 2, zo - rd / 2), faces=["px"], tile=.9, grain="z")
        X.box("x_brick", (.002, b1 - b0, rd), (a1, (b0 + b1) / 2, zo - rd / 2), faces=["nx"], tile=.9, grain="z")
        X.box("x_brick", (a1 - a0, .002, rd), ((a0 + a1) / 2, b1, zo - rd / 2), faces=["ny"], tile=.9)
        if b0 > .1:
            X.box("x_stone", (a1 - a0 + .1, .06, rd + .08), ((a0 + a1) / 2, b0 - .03, zo - rd / 2 + .04), tile=1)
        X.box(mat, (a1 - a0, b1 - b0, .04), ((a0 + a1) / 2, (b0 + b1) / 2, zo - rd), faces=["pz"], tile=1, grain="y")
        if mat != "x_glass":                                            # panelled door: raised panels
            for k in range(2):
                pw = (a1 - a0) / 2 - .12
                px = a0 + .08 + pw / 2 + k * ((a1 - a0) / 2 - .04)
                X.box(mat, (pw, (b1 - b0) * .38, .025), (px, b0 + (b1 - b0) * .28, zo - rd + .03), faces=["pz", "px", "nx", "py", "ny"])
                X.box(mat, (pw, (b1 - b0) * .38, .025), (px, b0 + (b1 - b0) * .72, zo - rd + .03), faces=["pz", "px", "nx", "py", "ny"])
            X.box("x_brass", (.03, .03, .06), (a1 - .12 if a1 - a0 < 1.5 else (a0 + a1) / 2, b0 + 1.05, zo - rd + .05))
        else:
            X.box("x_frame", (a1 - a0, .05, .06), ((a0 + a1) / 2, b0 + (b1 - b0) * .7, zo - rd + .02))
            X.box("x_frame", (.05, b1 - b0, .06), ((a0 + a1) / 2, (b0 + b1) / 2, zo - rd + .02))
    X.bevel = False                                                    # phase 12: no bevels up there (seen from the street only)
    for (a0, a1, b0, b1) in upper:                                     # upper floors: recessed windows, white frames, stone sills
        rd = .2
        X.density = .4
        X.box("x_brick", (.002, b1 - b0, rd), (a0, (b0 + b1) / 2, zo - rd / 2), faces=["px"], tile=.9, grain="z")
        X.box("x_brick", (.002, b1 - b0, rd), (a1, (b0 + b1) / 2, zo - rd / 2), faces=["nx"], tile=.9, grain="z")
        X.box("x_brick", (a1 - a0, .002, rd), ((a0 + a1) / 2, b1, zo - rd / 2), faces=["ny"], tile=.9)
        X.box("x_stone", (a1 - a0 + .16, .07, rd + .1), ((a0 + a1) / 2, b0 - .035, zo - rd / 2 + .05), tile=1)
        X.box("x_stone", (a1 - a0 + .16, .16, .04), ((a0 + a1) / 2, b1 + .08, zo + .02), tile=1, faces=["pz", "py", "ny", "px", "nx"])
        X.box("x_glass", (a1 - a0, b1 - b0, .02), ((a0 + a1) / 2, (b0 + b1) / 2, zo - rd), faces=["pz"])
        fz = zo - rd + .03
        for (sx, sy, cx, cy) in (((a1 - a0), .06, (a0 + a1) / 2, b0 + .03), ((a1 - a0), .06, (a0 + a1) / 2, b1 - .03),
                                 (.06, (b1 - b0), a0 + .03, (b0 + b1) / 2), (.06, (b1 - b0), a1 - .03, (b0 + b1) / 2),
                                 (.045, (b1 - b0), (a0 + a1) / 2, (b0 + b1) / 2), ((a1 - a0), .045, (a0 + a1) / 2, b0 + (b1 - b0) * .7)):
            X.box("x_frame", (sx, sy, .05), (cx, cy, fz), faces=["pz", "px", "nx", "py", "ny"])
        X.box("x_iron", (a1 - a0 + .1, .025, .025), ((a0 + a1) / 2, b0 + .95, zo + .05))   # guard rail (garde-corps)
        for xr in np.linspace(a0 - .03, a1 + .03, 9):
            X.box("x_iron", (.012, .95, .012), (xr, b0 + .475, zo + .05))
    X.bevel = None
    X.density = .5
    X.box("x_stone", (21.0, .22, .3), (0, 4.1, zo + .1), tile=1, faces=["pz", "py", "ny"])           # string course over the ground floor
    X.box("x_stone", (21.0, .3, .4), (0, 11.2 - .15, zo + .15), tile=1, faces=["pz", "py", "ny"])    # cornice under the roof
    X.density = 1.0

    # ---------------------------------------------------------------- the shopfront (painted timber, dark green)
    PL = [(SX0, wa["x0"]), (wa["x1"], dr["x0"]), (dr["x1"], wb["x0"]), (wb["x1"], SX1)]
    for (a, b_) in PL:
        cx = (a + b_) / 2
        X.box("x_stone", (b_ - a + .04, .14, dp + .06), (cx, .07, zo + (dp + .06) / 2), tile=1)                          # stone base
        X.box("x_paint", (b_ - a, FAS0 - .14, dp), (cx, .14 + (FAS0 - .14) / 2, zo + dp / 2), tile=.8, grain="y")       # pilaster
        X.box("x_paint", (b_ - a - .08, FAS0 - .5, .02), (cx, .3 + (FAS0 - .5) / 2, zo + dp + .01), tile=.8, grain="y", faces=["pz", "px", "nx", "py", "ny"])
        X.box("x_paint", (b_ - a + .06, .12, dp + .08), (cx, FAS0 - .06, zo + (dp + .08) / 2), tile=.8)               # capital
    # stall risers under the windows: panelled, on the stone plinth
    for w in (wa, wb):
        a, b_ = w["x0"], w["x1"]
        cx = (a + b_) / 2
        X.box("x_stone", (b_ - a, .14, .12), (cx, .07, zo + .06), tile=1)
        X.box("x_paint", (b_ - a, sill - .14, .05), (cx, .14 + (sill - .14) / 2, zo + .025), tile=.8)
        n = max(1, round((b_ - a) / 1.1))
        pw = (b_ - a - .12) / n
        for k in range(n):
            px = a + .06 + pw * (k + .5)
            X.box("x_paint", (pw - .1, sill - .4, .025), (px, .14 + (sill - .14) / 2, zo + .06), faces=["pz", "px", "nx", "py", "ny"])
        X.box("x_paint", (b_ - a + .1, .05, .2), (cx, sill - .025, zo + .02), tile=.8)                                  # sill
        # window frame: outer frame, mullions, transom; the glass panes stay at runtime (room.js)
        fz = zF + .18
        X.box("x_paint", (b_ - a, .07, .1), (cx, lintel - .035, fz))
        X.box("x_paint", (b_ - a, .05, .1), (cx, sill + .025, fz))
        X.box("x_paint", (.07, lintel - sill, .1), (a + .035, (sill + lintel) / 2, fz))
        X.box("x_paint", (.07, lintel - sill, .1), (b_ - .035, (sill + lintel) / 2, fz))
        X.box("x_paint", (b_ - a, .06, .1), (cx, 2.4, fz))
        nm = 2 if b_ - a > 2.2 else 1
        for k in range(1, nm + 1):
            X.box("x_paint", (.05, lintel - sill, .09), (a + (b_ - a) * k / (nm + 1), (sill + lintel) / 2, fz))
        # small glazing bars in the transom lights
        for k in range(1, (nm + 1) * 2):
            X.box("x_paint", (.025, lintel - 2.43, .06), (a + (b_ - a) * k / ((nm + 1) * 2), (2.43 + lintel) / 2, fz))
        # interior side: a wooden sill board (the interior atlas would be better, but it is in the joinery's light)
        X.box("x_paint", (b_ - a + .04, .04, .2), (cx, sill + .02, zF + .06), tile=.8)
    # door: frame, transom bar and transom light bars, a stone threshold
    a, b_ = dr["x0"], dr["x1"]
    cx = (a + b_) / 2
    fz = zF + .18
    X.box("x_paint", (.08, lintel, .12), (a + .04, lintel / 2, fz))
    X.box("x_paint", (.08, lintel, .12), (b_ - .04, lintel / 2, fz))
    X.box("x_paint", (b_ - a, .07, .12), (cx, lintel - .035, fz))
    X.box("x_paint", (b_ - a, .08, .14), (cx, door_top + .04, fz))
    for k in range(1, 4):
        X.box("x_paint", (.025, lintel - door_top - .1, .06), (a + (b_ - a) * k / 4, (door_top + .08 + lintel - .07) / 2, fz))
    X.box("x_stone", (b_ - a + .1, .03, .42), (cx, .015, zF + .21), tile=1)
    # head board between the openings' tops and the fascia
    X.box("x_paint", (SX1 - SX0, FAS0 - lintel + .02, .06), (0, (lintel + FAS0) / 2 - .01, zo + .03), tile=.8)
    # fascia: a moulded board; its face is the sign (x_sign: the lettering is painted at runtime on this quad)
    X.box("x_paint", (SX1 - SX0 + .1, FAS1 - FAS0, .16), (0, (FAS0 + FAS1) / 2, zo + .08), tile=.8, faces=["py", "ny", "px", "nx"])
    sx0, sx1, sy0, sy1 = SX0 + .05, SX1 - .05, FAS0 + .02, FAS1 - .02
    sz = zo + .16
    X.quad("x_sign", [(sx0, sy0, sz), (sx1, sy0, sz), (sx1, sy1, sz), (sx0, sy1, sz)], [(0, 0), (1, 0), (1, 1), (0, 1)])
    X.box("x_paint", (SX1 - SX0 + .1, .04, .05), (0, FAS0 + .02, sz + .02), tile=.8)                                 # bottom bead
    X.box("x_paint", (SX1 - SX0 + .2, .07, .22), (0, FAS1 + .035, zo + .11), tile=.8)                               # cornice
    X.box("x_paint", (SX1 - SX0 + .32, .1, .3), (0, FAS1 + .07 + .05, zo + .15), tile=.8)
    X.box("x_paint", (SX1 - SX0 + .4, .04, .34), (0, COR - .02, zo + .17), tile=.8)
    X.box("x_iron", (SX1 - SX0 + .4, .01, .34), (0, COR + .005, zo + .17))                                          # lead flashing
    for sx in (-1, 1):                                                                                          # console brackets
        bx = sx * (SX1 - .12)
        X.box("x_paint", (.22, FAS1 - FAS0 + .35, .26), (bx, (FAS0 + FAS1) / 2 - .17, zo + .13), tile=.8, grain="y")
        X.prism("x_paint", [(-.13, 0), (.13, 0), (.13, .18), (-.13, .05)], .2, (bx, FAS0 - .5, zo + .1), rot=(0, math.pi / 2, 0))
    anchors["fascia"] = [0, (sy0 + sy1) / 2, sz]

    # ---------------------------------------------------------------- awnings over the two windows (retractable canvas, iron arms)
    for w in (wa, wb):
        a, b_ = w["x0"] - .12, w["x1"] + .12
        cx = (a + b_) / 2
        reach, drop = .95, .5
        y_top, z_top = FAS0 - .03, zo + .08
        ln = math.hypot(reach, drop)
        ang = math.atan2(drop, reach)
        cz = z_top + reach / 2
        cy = y_top - drop / 2
        X.box("x_awning", (b_ - a, .012, ln), (cx, cy, cz), rot=(ang, 0, 0), tile=1, faces=["py", "ny"], uv_offset=(0, 0))
        # the stripes run down the slope: UV u = x across the awning, v = along the slope (texture: 8 stripes per metre-ish)
        X.box("x_awning", (b_ - a, .2, .012), (cx, y_top - drop - .1 + .005, z_top + reach), tile=1, faces=["pz", "nz"])
        X.box("x_iron", (b_ - a + .04, .05, .05), (cx, y_top, z_top), tile=1)                                         # roller box
        X.box("x_iron", (b_ - a, .025, .025), (cx, y_top - drop, z_top + reach))                                     # front bar
        for sx in (a + .05, b_ - .05):
            X.box("x_iron", (.02, .02, ln), (sx, cy - .015, cz), rot=(ang, 0, 0))

    # ---------------------------------------------------------------- pavement, kerb, road, far pavement
    pz0, pz1 = zo, zF + 3.55                    # pavement (to the kerb)
    kz = pz1 + .18
    road_y = -.13
    X.density = .7
    for (x0, x1, dens) in ((-14, -4.5, .4), (-4.5, 4.5, .85), (4.5, 14, .4)):
        X.density = dens
        X.quad("x_pave", [(x0, 0, pz1), (x1, 0, pz1), (x1, 0, pz0), (x0, 0, pz0)], [(x0 / 1.8, -pz1 / 1.8), (x1 / 1.8, -pz1 / 1.8), (x1 / 1.8, -pz0 / 1.8), (x0 / 1.8, -pz0 / 1.8)])
    X.density = .5
    X.box("x_stone", (28, .02, kz - pz1), (0, -.01, (pz1 + kz) / 2), tile=1.2, faces=["py"])
    X.box("x_stone", (28, -road_y, .02), (0, road_y / 2, kz - .01), tile=1.2, faces=["pz"])
    X.density = .22
    rz0, rz1 = kz, kz + 10.0
    for (x0, x1) in ((-34, -12), (-12, 12), (12, 34)):
        X.quad("x_asphalt", [(x0, road_y, rz1), (x1, road_y, rz1), (x1, road_y, rz0), (x0, road_y, rz0)], [(x0 / 3, -rz1 / 3), (x1 / 3, -rz1 / 3), (x1 / 3, -rz0 / 3), (x0 / 3, -rz0 / 3)])
    for xx in np.arange(-33, 33, 4.5):                                      # centre line
        X.quad("x_line", [(xx, road_y + .003, (rz0 + rz1) / 2 + .06), (xx + 2.2, road_y + .003, (rz0 + rz1) / 2 + .06), (xx + 2.2, road_y + .003, (rz0 + rz1) / 2 - .06), (xx, road_y + .003, (rz0 + rz1) / 2 - .06)], [(0, 0), (1, 0), (1, 1), (0, 1)])
    X.quad("x_line", [(-34, road_y + .003, rz0 + .45), (34, road_y + .003, rz0 + .45), (34, road_y + .003, rz0 + .35), (-34, road_y + .003, rz0 + .35)], [(0, 0), (1, 0), (1, 1), (0, 1)])
    X.density = .15
    X.box("x_stone", (68, -road_y, .02), (0, road_y / 2, rz1 + .01), tile=1.2, faces=["nz"])
    fz0, fz1 = rz1, rz1 + 3.0
    X.quad("x_pave", [(-34, 0, fz1), (34, 0, fz1), (34, 0, fz0), (-34, 0, fz0)], [(-34 / 1.8, -fz1 / 1.8), (34 / 1.8, -fz1 / 1.8), (34 / 1.8, -fz0 / 1.8), (-34 / 1.8, -fz0 / 1.8)])

    # ---------------------------------------------------------------- facades across the street (atlas modules; they cast no shadow)
    X.density = .12
    rngf = np.random.default_rng(12)
    x = -36.0
    while x < 36:
        k = int(rngf.integers(0, 4))
        mods = int(rngf.integers(1, 3))
        w_ = 6.0 * mods
        h = 12.0
        z = fz1 + rngf.random() * .25
        for j in range(mods):
            xa, xb = x + j * 6, x + (j + 1) * 6
            XF.quad("x_facades", [(xb, 0, z), (xa, 0, z), (xa, h, z), (xb, h, z)], [(k * .25, 0), ((k + 1) * .25, 0), ((k + 1) * .25, 1), (k * .25, 1)])
        x += w_
    far_facades = fz1

    # ---------------------------------------------------------------- plane tree (in a cast-iron grate) and a lamp post
    rngt = np.random.default_rng(3)
    tx, tz = -5.4, pz1 - .75
    X.density = .5
    X.box("x_iron", (1.2, .02, 1.2), (tx, .005, tz), faces=["py"])
    for k in range(-4, 5):
        X.box("x_iron", (1.1, .024, .02), (tx, .012, tz + k * .12), faces=["py"])
    X.density = .45
    X.cylinder("x_bark", .17, 3.6, (tx, 1.8, tz), segments=12, tile=1.0, radius_top=.12, caps=False)
    for (ax, az, ln, r0) in ((.55, .25, 1.9, .1), (-.5, -.3, 1.7, .09), (.1, -.6, 1.6, .08)):
        dirv = np.array([ax, 1.0, az]); dirv /= np.linalg.norm(dirv)
        c = np.array([tx, 3.3, tz]) + dirv * ln / 2
        rx = math.atan2(dirv[2], dirv[1]); rz = -math.atan2(dirv[0], math.hypot(dirv[1], dirv[2]))
        X.cylinder("x_bark", r0, ln, tuple(c), rot=(rx, 0, rz), segments=8, tile=1.0, radius_top=r0 * .55, caps=False)
    X.density = .3
    for (dx, dy, dz, r) in ((0, 5.3, 0, 1.6), (1.1, 4.7, .5, 1.2), (-1.2, 4.8, -.3, 1.25), (.3, 6.2, -.4, 1.2), (-.4, 4.5, .9, 1.0), (.8, 5.6, -1.0, 1.1), (-1.0, 5.9, .7, 1.0)):
        blob(X, "x_leaves", (tx + dx, dy, tz + dz), r, rngt)
    lx, lz = 5.2, pz1 - .35
    X.density = .5
    X.cylinder("x_iron", .14, .5, (lx, .25, lz), segments=8, radius_top=.09)
    X.cylinder("x_iron", .075, 3.4, (lx, .5 + 1.7, lz), segments=10, radius_top=.05, caps=False)
    for (yy, r) in ((.55, .11), (1.2, .085), (3.9, .07)):
        X.cylinder("x_iron", r, .06, (lx, yy, lz), segments=10)
    X.box("x_iron", (.26, .03, .26), (lx, 3.97, lz))
    for sx in (-1, 1):
        for sz_ in (-1, 1):
            X.box("x_iron", (.018, .42, .018), (lx + sx * .11, 4.2, lz + sz_ * .11))
    X.box("x_lamp", (.2, .36, .2), (lx, 4.2, lz))
    X.prism("x_iron", [(-.17, 0), (.17, 0), (0, .2)], .34, (lx, 4.41, lz))
    X.cylinder("x_iron", .02, .12, (lx, 4.66, lz), segments=6)
    anchors["street-lamp"] = [lx, 4.2, lz]
    anchors["tree"] = [tx, 0, tz]
    X.density = 1.0
    return {"far_z": far_facades, "pavement": (pz0, pz1), "road": (rz0, rz1, road_y)}


def blob(X, mat, center, radius, rng, sub=2):
    """A lumpy foliage mass: an icosphere displaced by low-frequency noise (box-projected UVs)."""
    t = (1 + 5 ** .5) / 2
    v = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
         (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    verts = [np.array(p, dtype=np.float64) / np.linalg.norm(p) for p in v]
    faces = f
    for _ in range(sub):
        cache = {}
        nf = []

        def mid(a, b):
            key = (min(a, b), max(a, b))
            if key not in cache:
                m = verts[a] + verts[b]
                verts.append(m / np.linalg.norm(m))
                cache[key] = len(verts) - 1
            return cache[key]
        for (a, b, c) in faces:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            nf += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        faces = nf
    ph = rng.random(6) * 6.28
    c = np.asarray(center, dtype=np.float64)
    pts = []
    for p in verts:
        d = 1 + .16 * math.sin(3 * p[0] + ph[0]) * math.sin(2.5 * p[1] + ph[1]) + .1 * math.sin(5 * p[2] + ph[2]) + .06 * math.sin(7 * p[0] + 4 * p[1] + ph[3])
        q = p * radius * d
        q[1] *= .78
        pts.append(c + q)
    part = X.part(mat)
    for (a, b, cc) in faces:
        tri = [pts[a], pts[b], pts[cc]]
        n = np.cross(tri[1] - tri[0], tri[2] - tri[0])
        part.add_face(tri, S.box_uv(tri, n, 1.4))
