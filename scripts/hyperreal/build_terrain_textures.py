"""Terrain ground layers from CC0 photo scans (polyhaven.com) -> public/textures/ground/.

Per layer: <n>-color.webp (albedo, sRGB) and <n>-surface.webp
(R normal x, G normal y, B roughness packed with ambient occlusion: see pack()),
<n>-height.webp (R height). Albedo is relit to a measured mean so every layer
sits at a plausible real-world reflectance next to the others.

  output/venv/bin/python scripts/hyperreal/build_terrain_textures.py [layer...]
"""
import io, json, sys, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / 'output/ph/src'
OUT = ROOT / 'public/textures/ground'
SIZE = 1024

# channel -> (scan, target mean albedo in linear RGB or None, saturation, contrast)
LAYERS = {
    0: ('leaves_forest_ground', (0.115, 0.078, 0.045), 0.8, 1.0),   # forest litter (under trees)
    1: ('dark_rock_02', (0.055, 0.055, 0.058), 0.5, 1.0),           # bedrock
    2: ('rock_boulder_dry', (0.235, 0.222, 0.200), 0.8, 1.0),       # stone
    3: ('forest_ground_04', (0.120, 0.082, 0.055), 1.0, 1.0),       # dirt
    4: ('leafy_grass', (0.092, 0.112, 0.036), 0.9, 1.0),            # turf between the blades
    5: ('dense_sand', (0.400, 0.325, 0.225), 0.9, 1.0),             # sand
    6: ('snow_02', (0.80, 0.82, 0.85), 0.6, 1.0),                   # snow
    7: ('brown_mud_dry', (0.235, 0.155, 0.095), 1.0, 0.9),          # clay
    8: ('ganges_river_pebbles', (0.180, 0.165, 0.140), 0.9, 1.0),   # river bed and tide line
    9: ('mossy_rock', (0.130, 0.140, 0.080), 1.0, 1.0),             # mossy stone
    10: ('red_sand', (0.400, 0.165, 0.085), 1.0, 1.0),              # red sand
    11: ('cliff_side', (0.300, 0.140, 0.075), 1.0, 1.0),            # terracotta strata
    13: ('forest_leaves_02', (0.085, 0.085, 0.032), 1.0, 1.0),      # jungle floor
    15: ('dark_rock', (0.022, 0.020, 0.028), 0.6, 1.0),             # obsidian
}


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'asset-fetch'})).read()


def maps(scan):
    d = CACHE / scan
    d.mkdir(parents=True, exist_ok=True)
    files = None
    out = {}
    for key, names in {'color': ['Diffuse', 'diff', 'col', 'Color'], 'normal': ['nor_gl'], 'rough': ['Rough', 'rough'],
                       'ao': ['AO', 'ao'], 'height': ['Displacement', 'disp']}.items():
        p = d / f'{key}.png'
        if not p.exists():
            files = files or json.loads(fetch(f'https://api.polyhaven.com/files/{scan}'))
            hit = next((n for n in names if n in files), None)
            if not hit:
                hit = next((n for n in files if key == 'color' and n.lower().startswith(('diff', 'col'))), None)
            if not hit:
                out[key] = None
                continue
            res = files[hit]['1k']
            fmt = 'png' if 'png' in res else 'jpg'
            p.write_bytes(fetch(res[fmt]['url']))
        im = Image.open(p)
        if key in ('color', 'normal'):
            im = im.convert('RGB')
            a = np.asarray(im.resize((SIZE, SIZE), Image.LANCZOS), dtype=np.float32) / 255
        else:
            a = np.asarray(im).astype(np.float32)
            a = a / (65535 if a.max() > 255 else 255)
            if a.ndim == 3:
                a = a[..., 0]
            a = np.asarray(Image.fromarray(a).resize((SIZE, SIZE), Image.LANCZOS))
        out[key] = a
    return out


to_lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
to_srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-8) ** (1 / 2.4) - 0.055)
u8 = lambda a: (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)


def build(layer):
    scan, mean, sat, contrast = LAYERS[layer]
    m = maps(scan)
    c = to_lin(m['color'])
    luma = (c @ np.array([0.2126, 0.7152, 0.0722], np.float32))[..., None]
    c = luma + (c - luma) * sat
    # Broad light/dark blotches repeat visibly across a hillside: flatten the
    # lowest frequencies, keep all the fine detail.
    f = np.fft.rfft2(luma[..., 0])
    fy = np.fft.fftfreq(SIZE)[:, None] * SIZE
    fx = np.fft.rfftfreq(SIZE)[None] * SIZE
    low = np.fft.irfft2(f * np.exp(-(fx ** 2 + fy ** 2) / (2 * 2.2 ** 2)), s=(SIZE, SIZE))
    c = c * (luma.mean() / np.maximum(low, 1e-3))[..., None] ** 0.8
    if mean is not None:
        c = c * (np.array(mean, np.float32) / c.reshape(-1, 3).mean(0))
    avg = c.reshape(-1, 3).mean(0)
    c = np.maximum(avg + (c - avg) * contrast, 0)
    h = m['height'] if m['height'] is not None else luma[..., 0]
    lo, hi = np.percentile(h, [1, 99])
    h = np.clip((h - lo) / max(hi - lo, 1e-4), 0, 1)
    ao = m['ao'] if m['ao'] is not None else np.ones_like(h)
    rough = m['rough'] if m['rough'] is not None else np.full_like(h, 0.9)
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(u8(to_srgb(c))).save(OUT / f'{layer}-color.webp', quality=84, method=6)
    Image.fromarray(u8(np.dstack([m['normal'][..., 0], m['normal'][..., 1], rough]))).save(OUT / f'{layer}-surface.webp', quality=86, method=6)
    Image.fromarray(u8(np.dstack([h, ao, h]))).save(OUT / f'{layer}-height.webp', quality=80, method=6)
    print(layer, scan, 'mean', np.round(c.reshape(-1, 3).mean(0), 3), 'rough', round(float(rough.mean()), 2))


for n in [int(a) for a in sys.argv[1:]] or list(LAYERS):
    build(n)
print('MB', round(sum(f.stat().st_size for f in OUT.glob('*.webp')) / 1e6, 1))
