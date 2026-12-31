"""Paints the coat of the hind by place on her body, from photographs looked at: one even brown, a darker line down
the back, a paler belly, cream behind, legs that end nearly black, a grey-brown face. Of the coat that came with the
body (doe.webp, which the fawn is painted from too) only the fine hair is kept: its large patches read as marble.
Needs numpy, ffmpeg and cwebp.   python3 scripts/creatures/hind_coat.py src/assets/creatures
"""
import numpy as np
import young_coats as yc
from young_coats import ramp


def box(a, r):
    """Mean over a square of 2r+1, along both sides."""
    for axis in (0, 1):
        p = np.cumsum(np.insert(np.pad(a, [(r + 1, r) if k == axis else (0, 0) for k in range(2)], 'edge'), 0, 0, axis), axis)
        n = a.shape[axis]
        a = (np.take(p, np.arange(2 * r + 2, n + 2 * r + 2), axis) - np.take(p, np.arange(1, n + 1), axis)) / (2 * r + 1)
    return a


def over(base, colour, k): return base * (1 - k[..., None]) + np.asarray(colour) * k[..., None]


def hind():
    head, arrays = yc.body('doe'); image = yc.picture('doe').astype(np.float64); size = image.shape[:2]
    every = list(range(len(head['bones'])))
    fur = {**arrays, 'index': arrays['index'].reshape(-1, 3)[(arrays['coat'][:, 2][arrays['index'].reshape(-1, 3)] < 0.5).all(1)]}
    at = yc.lay(fur, every, size, yc.FLIP); skin = ~np.isnan(at[..., 0]); at = np.nan_to_num(at)
    turned = {**fur, 'position': arrays['normal'][:, :3].astype(np.float32) / 127}
    up = np.nan_to_num(yc.lay(turned, every, size, yc.FLIP)[..., 1])
    trunk = yc.trunk_of(head, ['Hip', 'Backbone', 'Loin', 'Backbone.001', 'Backbone.002', 'Neck'])
    down, _ = yc.girth(at, arrays, trunk)
    x, y, z = np.abs(at[..., 0]), at[..., 1], at[..., 2]

    grey = image.mean(-1); own = skin.astype(np.float64)
    soft = box(grey * own, 9) / np.maximum(box(own, 9), 1e-3)
    hair = np.clip(grey / np.maximum(soft, 0.05), 0.6, 1.45)

    coat = np.broadcast_to(np.array([0.505, 0.350, 0.205]), image.shape).copy()
    coat = over(coat, [0.44, 0.335, 0.225], ramp(z, 0.36, 0.60) * 0.8)                               # the neck is greyer
    coat = over(coat, [0.62, 0.500, 0.350], ramp(-up, 0.25, 0.85) * ramp(y, 0.60, 0.68) * (1 - ramp(z, 0.45, 0.6)))  # belly
    coat = over(coat, [0.315, 0.220, 0.140], (1 - ramp(down, 0.015, 0.085)) * ramp(y, 1.0, 1.08) * ramp(z, -0.62, -0.5) * (1 - ramp(z, 0.66, 0.8)) * 0.8)
    leg = 1 - ramp(y, 0.42, 0.72)
    coat = over(coat, [0.365, 0.265, 0.175], leg)
    coat = over(coat, [0.150, 0.115, 0.085], (1 - ramp(y, 0.05, 0.34)) * 0.9)
    behind = (1 - ramp(z, -0.635, -0.565)) * ramp(y, 0.80, 0.94) * (1 - ramp(x, 0.085, 0.135))
    coat = over(coat, [0.80, 0.690, 0.490], behind)
    tail = (1 - ramp(z, -0.67, -0.65)) * ramp(y, 0.90, 0.95) * (1 - ramp(x, 0.045, 0.055))
    coat = over(coat, [0.56, 0.390, 0.230], tail * ramp(up, -0.2, 0.4))

    # The face keeps its drawing (nose, lips, the inside of the ears), only its chalk goes.
    face = ramp(z, 0.60, 0.72) * ramp(y, 1.20, 1.27)
    drawn = np.array([0.52, 0.420, 0.315]) * np.clip(grey / 0.56, 0.12, 1.45)[..., None]
    drawn = over(drawn, [0.74, 0.660, 0.540], ramp(-up, 0.1, 0.7) * ramp(z, 0.78, 0.86) * ramp(grey, 0.25, 0.4) * 0.8)  # the chin
    drawn = over(drawn, np.array([0.38, 0.285, 0.190]), ramp(up, 0.2, 0.75) * (1 - ramp(z, 0.84, 0.93)) * 0.6 * ramp(grey, 0.2, 0.35))
    ear = ramp(x, 0.075, 0.095) * ramp(y, 1.40, 1.45)
    coat = coat * hair[..., None]
    coat = coat * (1 - face[..., None]) + drawn * face[..., None]
    coat = np.where(ear[..., None] > 0.5, np.array([0.46, 0.360, 0.255]) * np.clip(grey / 0.48, 0.3, 1.6)[..., None], coat)
    out = np.where(skin[..., None], coat, image)
    # Past the edges of the skin its colour goes on, or seams show when the picture is made smaller.
    fill, w = out * own[..., None], own
    for r in (2, 6, 16):
        k = box(own, r); near = np.stack([box(out[..., i] * own, r) for i in range(3)], -1) / np.maximum(k, 1e-6)[..., None]
        take = (w == 0) & (k > 1e-6) & (grey > 0.03) if r < 16 else (w == 0) & (k > 1e-6) & (grey > 0.12)
        fill[take] = near[take]; w = np.where(take, 1, w)
    yc.write('hind', np.where(w[..., None] > 0, fill, image), 2048)


if __name__ == '__main__': hind()
