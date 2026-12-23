"""Derives art for thawed ground from the painted sprites.

1. t_meadow: a seamless texture of short grass and soil.
2. n_<sprite>: the same picture with the snow taken off, for every sprite that carries a noticeable amount of it.
Usage: python tools/thawart.py [sheet.png]
"""
import glob, os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'sprites')
SKIP = ('n_', 't_', 'item_', 'ic_', 'player', 'runner', 'spitter', 'brute', 'boss', 'crew', 'escort', 'belt_rollers', 'pist', 'rifl', 'node_', 'pad', 'd_snowdrift', 'd_decal', 'd_bed', 'd_board', 'd_lab', 'west_', 'fastbelt', 'unloader', 'drone', 'miner_fan', 'd_grate', 'd_vent', 'arc', 'gun')


def meadow(n=512, seed=4):
    r = np.random.default_rng(seed)

    def tile(k, octaves=4):
        a = np.zeros((n, n)); amp = 1
        for _ in range(octaves):
            g = r.random((k, k)); g = np.pad(g, ((0, 1), (0, 1)), mode='wrap')
            yy, xx = np.mgrid[0:n, 0:n] / n * k; i, j = yy.astype(int), xx.astype(int); u, v = yy - i, xx - j
            u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v)
            a += amp * ((g[i, j] * (1 - v) + g[i, j + 1] * v) * (1 - u) + (g[i + 1, j] * (1 - v) + g[i + 1, j + 1] * v) * u); amp *= .55; k *= 2
        return (a - a.min()) / (a.max() - a.min())
    m, big = tile(6), tile(3, 3)
    base = np.stack([44 + 26 * m, 44 + 24 * m, 30 + 16 * m], -1)
    im = Image.fromarray(base.astype(np.uint8)); q = 2; big_im = im.resize((n * q, n * q), Image.BICUBIC); d = ImageDraw.Draw(big_im)
    pts = r.random((21000, 2)); order = np.argsort(pts[:, 1])
    cols = np.array([[62, 78, 38], [78, 92, 44], [96, 106, 56], [52, 68, 34], [112, 116, 66], [84, 82, 48]])
    for i in order:
        x, y = pts[i] * n; b = big[int(y), int(x)]
        if r.random() > .35 + 1.0 * b: continue
        h = r.uniform(4, 11) * (.7 + .6 * b); lean = r.normal(0, .35); c = cols[r.integers(6)] * r.uniform(.62, 1.12); w = r.uniform(1.6, 3.2)
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                X, Y = (x + ox) * q, (y + oy) * q
                if -40 < X < n * q + 40 and -40 < Y < n * q + 40:
                    tip = (X + lean * h * q, Y - h * q); d.polygon([(X - w, Y), tip, (X + w, Y)], fill=tuple(int(v) for v in c)); d.line([(X, Y), tip], fill=tuple(int(min(255, v * 1.18)) for v in c), width=1)
    return big_im.resize((n, n), Image.LANCZOS)


def thaw(im):
    a = np.asarray(im.convert('RGBA')).astype(np.float32); rgb, al = a[..., :3], a[..., 3]; hi, lo = rgb.max(-1), rgb.min(-1); sat = (hi - lo) / np.maximum(hi, 1); solid = al > 40
    cold = rgb[..., 2] >= rgb[..., 0] - 4
    core = solid & cold & (hi > 158) & (sat < .30); core = nd.binary_opening(core, iterations=1); lab, n = nd.label(core)
    if n:
        size = nd.sum(core, lab, range(1, n + 1)); core = np.isin(lab, 1 + np.flatnonzero(size > max(18, solid.sum() * .0006)))
    near = nd.binary_dilation(core, iterations=5); snow = nd.binary_dilation(core, iterations=1) | (near & solid & cold & (hi > 112) & (sat < .34)); snow = nd.binary_dilation(snow, iterations=1) & solid
    share = core.sum() / max(1, solid.sum())
    if share < .012: return None, share
    # Fill from the closest clean paint, soften, then lay the grain of the original relief back over it.
    keep = solid & ~snow
    if keep.sum() < 50: return None, share
    idx = nd.distance_transform_edt(~keep, return_indices=True)[1]; fill = rgb[idx[0], idx[1]]
    for s in (2.2, 1.2): fill = np.where(snow[..., None], np.stack([nd.gaussian_filter(np.where(snow, fill[..., c], rgb[..., c]) * solid, s) / np.maximum(.2, nd.gaussian_filter(solid.astype(np.float32), s)) for c in range(3)], -1), rgb)
    lum = rgb.mean(-1); hf = lum - nd.gaussian_filter(lum, 3); fill = fill * (.92 + np.clip(hf / 150, -.25, .25))[..., None] * .93
    w = nd.gaussian_filter(snow.astype(np.float32), .8)[..., None]; out = rgb * (1 - w) + fill * w
    # Snow that only hung in the air over the outline disappears with it.
    alpha = al.copy(); rim = solid & snow & (nd.distance_transform_edt(solid) < 2.2); alpha[rim] *= .55
    return Image.fromarray(np.dstack([np.clip(out, 0, 255), alpha]).astype(np.uint8), 'RGBA'), share


if '--sprites' not in sys.argv: meadow().save(os.path.join(root, 't_meadow.webp'), quality=86)
done = []
for p in sorted(glob.glob(os.path.join(root, '*.png')) + glob.glob(os.path.join(root, '*.webp'))):
    k = os.path.splitext(os.path.basename(p))[0]
    if k in ('t_rubble', 't_dirty', 't_face'): # these repeat: work on a wrapped copy and cut the middle out again
        a = np.asarray(Image.open(p).convert('RGBA')); m = 32; v = 0 if k == 't_face' else m; out, share = thaw(Image.fromarray(np.pad(a, ((v, v), (m, m), (0, 0)), mode='wrap')))
        if out is not None: out.crop((m, v, m + a.shape[1], v + a.shape[0])).convert('RGB' if a[..., 3].min() > 250 else 'RGBA').save(os.path.join(root, 'n_' + k + '.webp'), quality=88, method=4); print(k, round(share, 3))
        continue
    if k.startswith(SKIP) or k.endswith(('_glow', '_off', '_red')): continue
    im = Image.open(p); out, share = thaw(im)
    if out is None: continue
    out.save(os.path.join(root, 'n_' + k + '.webp'), quality=88, method=4); done.append((k, im.convert('RGBA'), out)); print(f'{k:20s} {share:.3f}')
if len(sys.argv) > 1 and not sys.argv[1].startswith('--'):
    W = 8; c = 190; rows = -(-len(done) // (W // 2)); sheet = Image.new('RGB', (W * c, rows * c), (70, 78, 84))
    for i, (k, a, b) in enumerate(done):
        for j, q in enumerate((a, b)): t = q.copy(); t.thumbnail((c - 8, c - 8)); sheet.paste(t, ((i % (W // 2) * 2 + j) * c + 4, i // (W // 2) * c + 4), t)
    sheet.save(sys.argv[1])
