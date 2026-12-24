"""Per-point values to a picture, over every triangle of a mesh, with the edges run out."""
import numpy as np


def rasterize(values, UV, F, side, grow=24):
    out, have = np.zeros((side, side, values.shape[1]), np.float32), np.zeros((side, side), bool)
    for f in F:
        a, b, c = UV[f] * side
        x0, x1 = max(0, int(min(a[0], b[0], c[0])) - 1), min(side - 1, int(max(a[0], b[0], c[0])) + 1)
        y0, y1 = max(0, int(min(a[1], b[1], c[1])) - 1), min(side - 1, int(max(a[1], b[1], c[1])) + 1)
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(det) < 1e-9:
            continue
        u = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / det
        v = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / det
        inside = (u >= -0.02) & (v >= -0.02) & (u + v <= 1.02)
        value = values[f[0]] * u[..., None] + values[f[1]] * v[..., None] + values[f[2]] * (1 - u - v)[..., None]
        out[y0:y1 + 1, x0:x1 + 1][inside] = value[inside]
        have[y0:y1 + 1, x0:x1 + 1] |= inside
    for _ in range(grow):
        near = sum(np.roll(have, d, ax).astype(np.float32) for ax in (0, 1) for d in (1, -1))
        total = sum(np.roll(out * have[..., None], d, ax) for ax in (0, 1) for d in (1, -1))
        fill = ~have & (near > 0)
        out[fill] = total[fill] / near[fill][:, None]
        have |= fill
    return out, have
