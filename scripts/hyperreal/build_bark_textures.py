"""Tree bark from CC0 photo scans (polyhaven.com) -> public/textures/bark/.

<name>-color.webp (albedo, sRGB, darkened a little in the cracks) and
<name>-surface.webp (normal x, normal y, roughness). Run after nothing else:
downloads go to output/ph/src.

  output/venv/bin/python scripts/hyperreal/build_bark_textures.py
"""
import io, json, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / 'output/ph/src'
OUT = ROOT / 'public/textures/bark'
SIZE = 1024
# file -> (scan, mean albedo in linear RGB, saturation)
BARKS = {
    'oak': ('bark_brown_02', (0.115, 0.098, 0.076), 0.7),
    'pine': ('pine_bark', (0.120, 0.082, 0.058), 0.9),
    'jungle': ('bark_willow_02', (0.092, 0.068, 0.050), 0.95),
    'acacia': ('bark_willow', (0.145, 0.120, 0.090), 0.8),
    'palm': ('palm_tree_bark', (0.165, 0.135, 0.100), 0.8),
}


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'asset-fetch'})).read()


def load(scan, kind, files):
    p = CACHE / scan / f'{kind}.jpg'
    p.parent.mkdir(parents=True, exist_ok=True)
    if not p.exists():
        p.write_bytes(fetch(files[kind]['1k']['jpg']['url']))
    im = Image.open(p)
    if kind in ('Diffuse', 'nor_gl'):
        im = im.convert('RGB')
    a = np.asarray(im.resize((SIZE, SIZE), Image.LANCZOS)).astype(np.float32) / 255
    return a if a.ndim == 2 or kind in ('Diffuse', 'nor_gl') else a[..., 0]


to_lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
to_srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-8) ** (1 / 2.4) - 0.055)
u8 = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)

OUT.mkdir(parents=True, exist_ok=True)
for name, (scan, mean, sat) in BARKS.items():
    files = json.loads(fetch(f'https://api.polyhaven.com/files/{scan}'))
    c = to_lin(load(scan, 'Diffuse', files))
    n = load(scan, 'nor_gl', files)
    r = load(scan, 'Rough', files)
    ao = load(scan, 'AO', files)
    luma = (c @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    c = luma + (c - luma) * sat
    c = c * (np.array(mean, np.float32) / c.reshape(-1, 3).mean(0)) * (0.45 + 0.55 * ao[..., None]) / (0.45 + 0.55 * ao.mean())
    Image.fromarray(u8(to_srgb(c))).save(OUT / f'{name}-color.webp', quality=84, method=6)
    Image.fromarray(u8(np.dstack([n[..., 0], n[..., 1], r]))).save(OUT / f'{name}-surface.webp', quality=86, method=6)
    print(name, scan)
print('MB', round(sum(f.stat().st_size for f in OUT.glob('*.webp')) / 1e6, 1))
