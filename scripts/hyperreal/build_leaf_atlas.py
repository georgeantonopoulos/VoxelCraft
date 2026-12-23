"""Leaf sprays on magenta (make-leaves.mjs) -> public/textures/leaves/<species>.webp.

Keys out the magenta, moves each spray's cut end to the bottom middle of its
quarter, bleeds leaf colour into the empty pixels (so mipmaps keep no magenta or
black rims) and scales the albedo to a plausible leaf reflectance.

  output/venv/bin/python scripts/hyperreal/build_leaf_atlas.py
"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'output/leaves'
OUT = ROOT / 'public/textures/leaves'
CELL = 512
# mean leaf albedo, linear RGB
MEAN = {
    'oak': (0.060, 0.098, 0.022),
    'pine': (0.036, 0.058, 0.022),
    'jungle': (0.042, 0.078, 0.020),
    'acacia': (0.085, 0.105, 0.036),
    'palm': (0.070, 0.105, 0.028),
}
to_lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
to_srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-8) ** (1 / 2.4) - 0.055)

OUT.mkdir(parents=True, exist_ok=True)
for name, mean in MEAN.items():
    im = Image.open(SRC / f'{name}.png').convert('RGB')
    rgb = np.asarray(im.resize((CELL * 2, CELL * 2), Image.LANCZOS)).astype(np.float32) / 255
    # How magenta: red and blue both above green.
    excess = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
    alpha = np.clip(1 - (excess - 0.06) / 0.34, 0, 1)
    # Take the magenta that spilled into soft edges back out.
    spill = np.maximum(excess, 0)[..., None]
    rgb = np.clip(rgb - spill * np.array([1, 0, 1], np.float32), 0, 1)
    sheet = np.zeros((CELL * 2, CELL * 2, 4), np.float32)
    for qy in range(2):
        for qx in range(2):
            a = alpha[qy * CELL:(qy + 1) * CELL, qx * CELL:(qx + 1) * CELL]
            c = rgb[qy * CELL:(qy + 1) * CELL, qx * CELL:(qx + 1) * CELL]
            ys, xs = np.nonzero(a > 0.5)
            foot = xs[ys > ys.max() - 10].mean()
            dx = int(np.clip(round(CELL / 2 - foot), 6 - xs.min(), CELL - 7 - xs.max()))
            dy = CELL - 4 - ys.max()
            cell = np.dstack([c, a])
            sheet[qy * CELL:(qy + 1) * CELL, qx * CELL:(qx + 1) * CELL] = ndimage.shift(cell, (dy, dx, 0), order=1)
    a = sheet[..., 3]
    lin = to_lin(np.clip(sheet[..., :3], 0, 1))
    solid = a > 0.9
    lin *= np.array(mean, np.float32) / lin[solid].mean(0)
    idx = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    lin = np.where(solid[..., None], lin, lin[idx[0], idx[1]])
    rgba = np.dstack([to_srgb(np.clip(lin, 0, 1)), a])
    Image.fromarray((np.clip(rgba, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(OUT / f'{name}.webp', quality=86, method=6, exact=True)
    print(name, 'coverage', round(float((a > 0.5).mean()), 2))
print('MB', round(sum(f.stat().st_size for f in OUT.glob('*.webp')) / 1e6, 1))
