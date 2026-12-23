"""Converts delivered source art into game sprites.

Usage: python tools/import_art.py [source_dir]

Every name is looked up folder by folder, the first match wins:
  1. source_dir, if given
  2. ../docs/First-Shift-P0/art
  3. ../docs/First-Shift-Full-Art
  4. ../docs/First-Shift-Sample-Art
source_dir may hold any part of the art; everything it lacks comes from the default folders.

Inside a folder a sprite is taken from:
  1. check/standing-sources/<name>.png  single-frame original with its true proportions
  2. <name>.png                         single frame
  3. <name>@<count>.png                 strip of equal-width frames, one frame is taken (see FRAME)
Sprites in STRIP_FIRST prefer 3 over 1 and 2; their frame is brought back to the proportions in ASPECT.

Accepts real transparency or a flat #FF00FF background, trims, removes key spill, scales down and
writes assets/sprites/<name>.png. Exits with 1 if a sprite has no source at all; an existing sprite
is then left alone. Sprites in OPTIONAL have a built-in vector drawing and are only reported.
The illustrations cover.png and ending.png are looked up in the same folders and written to
assets/pictures/<name>.webp. Needs Pillow and NumPy. Run `node build.mjs` afterwards.
"""
import glob
import os
import re
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'sprites')
DOCS = os.path.join(ROOT, '..', 'docs')
# Source folders in order of preference.
FOLDERS = sys.argv[1:2] + [os.path.join(DOCS, *p) for p in (('First-Shift-P0', 'art'), ('First-Shift-Full-Art',), ('First-Shift-Sample-Art',))]
PICTURES = os.path.join(ROOT, 'assets', 'pictures')
# Longest side of the stored sprite in pixels, about four times the size on screen at default zoom.
SIZE = {'player': 352, 'runner': 320, 'smelter': 352, 'relay': 400, 'rifle': 224, 'hq': 480,
        'spitter': 352, 'brute': 480, 'boss': 640, 'salvager': 400,
        'miner': 352, 'generator': 352, 'assembler': 352, 'drone': 352, 'arc': 224, 'repair': 224,
        'gun': 224, 'gun_barrel': 224}
OPTIONAL = {'spitter', 'brute', 'boss', 'salvager', 'miner', 'generator', 'assembler', 'drone', 'arc', 'repair', 'gun', 'gun_barrel'}
# The runner strip carries the approved cold palette but is squeezed into 5:4 cells.
STRIP_FIRST = {'runner'}
ASPECT = {'runner': 1457 / 1080}
# Illustrations: width in the game file.
PICTURE = {'cover': 1600, 'ending': 1280}
# Strip frame that matches the single-frame original best: standing, cutter open, fire lit, lamp lit.
FRAME = {'player': 0, 'runner': 0, 'smelter': 2, 'relay': 3}


def cut_key(im):
    """Magenta background to alpha. Edge pixels are un-mixed from the key colour instead of being cut off."""
    a = np.asarray(im.convert('RGB')).astype(float)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    spill = np.clip((np.minimum(r, b) - g) / 255, 0, 1)
    alpha = np.clip(1 - spill * 1.15, 0, 1)
    alpha[alpha < 0.12] = 0
    k = np.maximum(alpha, 1e-3)[..., None]
    rgb = np.clip((a - np.array([255, 0, 255]) * (1 - k)) / k, 0, 255)
    return Image.fromarray(np.dstack([rgb, alpha * 255]).round().astype('uint8'), 'RGBA')


def load(name):
    """Returns (image, path of the source), or (None, None)."""
    order = [strip, single] if name in STRIP_FIRST else [single, strip]
    for folder in FOLDERS:
        for find in order:
            im, source = find(folder, name)
            if im is not None:
                return im, source
    return None, None


def label(path):
    """Path for the log: relative to docs/ for the default folders, as given otherwise."""
    path, docs = os.path.abspath(path), os.path.abspath(DOCS)
    return (os.path.relpath(path, docs) if path.startswith(docs + os.sep) else path).replace(os.sep, '/')


def single(folder, name):
    for rel in (os.path.join('check', 'standing-sources', name + '.png'), name + '.png'):
        path = os.path.join(folder, rel)
        if os.path.exists(path):
            return Image.open(path), label(path)
    return None, None


def strip(folder, name):
    for path in sorted(glob.glob(os.path.join(glob.escape(folder), name + '@*.png'))):
        m = re.fullmatch(re.escape(name) + r'@([1-9]\d*)\.png', os.path.basename(path))
        if m:
            im, n = Image.open(path), int(m[1])
            i, w = min(FRAME.get(name, 0), n - 1), im.width // n
            im = im.crop((i * w, 0, (i + 1) * w, im.height))
            return im, f'{label(path)} frame {i + 1}/{n}'
    return None, None


def main():
    if len(sys.argv) > 1 and not os.path.isdir(sys.argv[1]):
        sys.exit('Source folder not found: ' + sys.argv[1])
    os.makedirs(OUT, exist_ok=True)
    missing = []
    for name, size in SIZE.items():
        im, source = load(name)
        if im is None:
            missing.append(name)
            continue
        if 'A' not in im.getbands() or im.getchannel('A').getextrema()[0] == 255:
            im = cut_key(im)
        im = im.convert('RGBA')
        im = im.crop(im.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox())
        if name in ASPECT and re.search(r' frame \d+/\d+$', source):
            im = im.resize((round(im.height * ASPECT[name]), im.height), Image.LANCZOS)
        k = size / max(im.size)
        im = im.convert('RGBa').resize((round(im.width * k), round(im.height * k)), Image.LANCZOS).convert('RGBA')
        out = os.path.join(OUT, name + '.png')
        im.quantize(255, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG).save(out, optimize=True)
        print(f'{name}: {im.width}x{im.height}, {os.path.getsize(out) // 1024} KB, from {source}')
    for name, width in PICTURE.items():
        im, source = next((r for r in (single(d, name) for d in FOLDERS) if r[0]), (None, None))
        if im is not None:
            folder = PICTURES if name != 'cover' else os.path.join(ROOT, 'assets', 'promo')  # the cover is a share picture and is not bundled
            os.makedirs(folder, exist_ok=True)
            im = im.convert('RGB')
            im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
            out = os.path.join(folder, name + '.webp')
            im.save(out, quality=72, method=6)
            print(f'{name}: {im.width}x{im.height}, {os.path.getsize(out) // 1024} KB, from {source}')
        else:
            print(f'{name}: no source')
    for name in sorted(OPTIONAL.intersection(missing)):
        print(f'{name}: no source, the built-in drawing stays in use')
    missing = [m for m in missing if m not in OPTIONAL]
    if missing:
        sys.exit('No source found for: ' + ', '.join(missing))


if __name__ == '__main__':
    main()
