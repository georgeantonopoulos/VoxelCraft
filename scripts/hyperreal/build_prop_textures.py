"""Worked wood and hand stone from CC0 photo scans (polyhaven.com) -> public/textures/props/.

<name>-color.webp (albedo, sRGB, its mean brought to MEAN so the game can tint
it to any wood or stone) and <name>-surface.webp (normal x, normal y, roughness).
Downloads go to output/ph/src.

  output/venv/bin/python scripts/hyperreal/build_prop_textures.py
"""
import io, json, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / 'output/ph/src'
OUT = ROOT / 'public/textures/props'
MEAN = 0.25  # linear; keep in step with SCAN_MEAN in src/core/graphics/scans.ts
KINDS = ('Diffuse', 'nor_gl', 'Rough', 'AO')


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'asset-fetch'})).read()


def load(scan, res):
    files = None
    out = {}
    for kind in KINDS:
        p = CACHE / scan / f'{kind}-{res}.jpg'
        p.parent.mkdir(parents=True, exist_ok=True)
        if not p.exists():
            files = files or json.loads(fetch(f'https://api.polyhaven.com/files/{scan}'))
            p.write_bytes(fetch(files[kind][res]['jpg']['url']))
        im = Image.open(p)
        out[kind] = im.convert('RGB') if kind in ('Diffuse', 'nor_gl') else im.convert('L')
    return out


to_lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
to_srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-8) ** (1 / 2.4) - 0.055)
u8 = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
arr = lambda im, size: np.asarray(im.resize(size, Image.LANCZOS)).astype(np.float32) / 255


def write(name, maps, size, sat, contrast=1.0, grain=0.0):
    """maps: the four images, already cut to what is wanted (grain up the image)."""
    c, n, r, ao = (arr(maps[k], size) for k in KINDS)
    c = to_lin(c)
    luma = (c @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    if grain:  # late wood stands a little lower than it is dark: relief from the picture itself
        h = np.sqrt(luma[..., 0]) * grain
        n = n.copy()
        n[..., 0] -= (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
        n[..., 1] += (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    c = luma + (c - luma) * sat
    c = np.maximum(c, 1e-4)
    m = c.reshape(-1, 3).mean(0)
    c = m * (c / m) ** contrast
    c = c * (MEAN / c.reshape(-1, 3).mean(0)) * (0.5 + 0.5 * ao[..., None]) / (0.5 + 0.5 * ao.mean())
    Image.fromarray(u8(to_srgb(c))).save(OUT / f'{name}-color.webp', quality=86, method=6)
    Image.fromarray(u8(np.dstack([n[..., 0], n[..., 1], r]))).save(OUT / f'{name}-surface.webp', quality=88, method=6)
    print(name, size)


def upright(maps):
    """A quarter turn, so grain that ran across runs up. The relief turns with it."""
    out = {k: im.transpose(Image.ROTATE_90) for k, im in maps.items()}
    n = np.asarray(out['nor_gl']).copy()
    # Turned anticlockwise: what pointed right now points up, what pointed up points left.
    out['nor_gl'] = Image.fromarray(np.dstack([255 - n[..., 1], n[..., 0], n[..., 2]]))
    return out


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    write('stone', load('rock_boulder_dry', '2k'), (1024, 1024), 0.55, 1.15)
    write('flint', load('dark_rock_02', '2k'), (512, 512), 0.7, 0.8)
    # One board out of a wall of them, between its seams.
    wall = load('hinoki_planks', '4k')
    w = wall['Diffuse'].width
    rows = np.asarray(wall['Diffuse'].convert('L')).astype(np.float32).mean(1)
    dark = rows < np.median(rows) * 0.86
    edges = [0] + [i for i in range(1, w) if dark[i] != dark[i - 1]] + [w]
    boards = sorted(((b - a, a, b) for a, b in zip(edges, edges[1:]) if not dark[a]), reverse=True)
    print('boards (rows):', boards[:8])
    _, a, b = boards[0]
    a, b = a + 14, b - 14
    board = upright({k: im.crop((0, a * im.width // w, im.width, b * im.width // w)) for k, im in wall.items()})
    write('timber', board, (512, 2048), 0.8, 1.35, grain=2.5)
    print('board is', round((b - a) / w * 1.89, 3), 'm wide, 1.89 m long')
    print('MB', round(sum(f.stat().st_size for f in OUT.glob('*.webp')) / 1e6, 1))
