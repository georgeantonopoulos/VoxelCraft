"""Paints the coats of robin, blue tit and goldfinch onto the small bird: every texel is looked up on the body, and the
feathers of the first bird stay as light and dark under the new colours.
Needs numpy, ffmpeg and cwebp.   python3 scripts/creatures/bird_coats.py src/assets/creatures
"""
import subprocess, sys
import numpy as np
import young_coats as Y
from young_coats import body, lay, ramp

ROOT, SIDE = sys.argv[1], 1024


def read(name):
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', f'{ROOT}/{name}.webp', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'])
    return np.frombuffer(raw, np.uint8).reshape(SIDE, SIDE, 4).astype(np.float32) / 255


def write(name, rgb, alpha):
    image = (np.clip(np.dstack([rgb, alpha]), 0, 1) * 255 + 0.5).astype(np.uint8)
    head = f'P7\nWIDTH {SIDE}\nHEIGHT {SIDE}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n'.encode()
    subprocess.run(['cwebp', '-quiet', '-exact', '-q', '88', '-o', f'{ROOT}/{name}.webp', '--', '-'], input=head + image.tobytes(), check=True)


def soft(a, r):
    """Mean of the square of 2r+1 round each texel."""
    for axis in (0, 1):
        c = np.cumsum(np.pad(a, [(r + 1, r) if i == axis else (0, 0) for i in range(2)], 'edge'), axis)
        a = (np.take(c, range(2 * r + 1, c.shape[axis]), axis) - np.take(c, range(0, c.shape[axis] - 2 * r - 1), axis)) / (2 * r + 1)
    return a


def spread(at):
    """Places for the texels beside the skin too, so no old colour shows at a seam."""
    at = at.copy()
    for _ in range(12):
        gap = np.isnan(at[..., 0])
        if not gap.any(): break
        for shift, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
            near = np.roll(at, shift, axis); take = np.isnan(at[..., 0]) & ~np.isnan(near[..., 0]); at[take] = near[take]
    return at


head, arrays = body('bird')
names = [b['name'] for b in head['bones']]
def bones(*starts): return [i for i, n in enumerate(names) if n.startswith(starts)]
old = read('bird'); alpha = old[..., 3]
def share(*starts): return np.nan_to_num(spread(lay(arrays, bones(*starts), (SIDE, SIDE), True))[..., 3])

at = spread(lay(arrays, list(range(len(names))), (SIDE, SIDE), True))
skin = ~np.isnan(at[..., 0])
x, y, z = np.abs(np.nan_to_num(at[..., 0])), np.nan_to_num(at[..., 1]), np.nan_to_num(at[..., 2])
wing, tail, bill = share('fan', 'arm', 'Wing'), share('t_feather'), share('beak')
leg = share('shin', 'foot', 'toes', 't_index', 't_middle', 't_thumb', 't_ring')
# Which way the skin looks: the upper side of a wing or its lining.
turned = dict(arrays); turned['position'] = arrays['normal'][:, :3].astype(np.float32) / 127
up = np.nan_to_num(spread(lay(turned, [0], (SIDE, SIDE), True))[..., 1])

grey = old[..., :3].mean(-1)
feathers = np.clip(grey / np.maximum(0.06, soft(grey, 24)), 0.55, 1.5)
rand = np.random.default_rng(3)
grain = soft(rand.normal(0, 1, (SIDE, SIDE)), 2) * 5 * 0.5 + soft(rand.normal(0, 1, (SIDE, SIDE)), 6) * 13 * 0.5
rag = 0.0011 * np.clip(grain, -2, 2)  # feathers do not end at a line (m)
EYE = (0.0142, 0.082, 0.142)
eye = np.sqrt((x - EYE[0]) ** 2 * 0.3 + (y - EYE[1]) ** 2 + (z - EYE[2]) ** 2)


class Coat:
    def __init__(self, colour): self.rgb = np.ones((SIDE, SIDE, 3), np.float32) * colour
    def lay(self, colour, share): self.rgb = self.rgb * (1 - share[..., None]) + np.array(colour, np.float32) * share[..., None]
    def done(self, name, legs, beak, eye_ring=None):
        self.lay(legs, ramp(leg, 0.3, 0.7)); self.lay(beak, ramp(bill, 0.45, 0.6))
        soft_ = self.rgb.mean(-1, keepdims=True); rgb = (soft_ + (self.rgb - soft_) * 0.84) * 0.8 * (0.35 + 0.65 * feathers[..., None])  # feathers, not paint
        if eye_ring is not None: rgb = rgb * (1 - near(eye, 0.0046, 0.0008)[..., None]) + np.array(eye_ring) * near(eye, 0.0046, 0.0008)[..., None]
        ball = near(eye, 0.0036, 0.0005)[..., None]; rgb = rgb * (1 - ball) + np.array([0.025, 0.018, 0.015]) * ball
        write(name, np.where(skin[..., None], rgb, old[..., :3]), alpha)


def near(d, r, soft_): return 1 - ramp(d, r - soft_, r + soft_)
def above(v, edge, soft_=0.003): return ramp(v + rag, edge - soft_, edge + soft_)


wings, tails = ramp(wing, 0.35, 0.65), ramp(tail, 0.35, 0.65)
trunk = (1 - wings) * (1 - tails)
top = ramp(up, -0.15, 0.25)
edges = np.clip((feathers - 0.8) * 1.8, 0, 1)  # the pale rims of the flight feathers


def robin():
    c = Coat((0.36, 0.3, 0.2))                                        # olive brown above
    belly = 1 - above(y, 0.066 + 0.05 * np.clip(0.06 - z, 0, 1), 0.006)
    c.lay((0.8, 0.77, 0.7), belly * trunk)
    c.lay((0.6, 0.5, 0.36), near(np.abs(y - 0.064), 0.006, 0.006) * near(z, 0.075, 0.02) * trunk)  # buff flanks
    # Orange from the brow over the face down to the breast, a blue-grey band round it.
    line = 0.0835 - 0.42 * np.clip(0.128 - z, 0, 1) + 0.35 * np.clip(z - 0.136, 0, 1)
    reach = np.minimum((line - y) * 0.9, (z - 0.074) * 0.8 + (0.06 - y) * 0.25)
    c.lay((0.47, 0.5, 0.52), ramp(reach + rag, -0.0085, -0.004) * trunk)
    c.lay((0.86, 0.33, 0.07), ramp(reach + rag, -0.0012, 0.0014) * trunk)
    c.lay((0.33, 0.27, 0.19), wings * top); c.lay((0.46, 0.38, 0.26), wings * top * edges * 0.6); c.lay((0.62, 0.55, 0.46), wings * (1 - top))
    c.lay((0.34, 0.26, 0.18), tails)
    c.done('bird-robin', (0.36, 0.22, 0.16), (0.12, 0.09, 0.08))


def blue_tit():
    c = Coat((0.45, 0.5, 0.26))                                       # moss green back
    c.lay((0.9, 0.78, 0.2), (1 - above(y, 0.081, 0.004)) * trunk)
    c.lay((0.2, 0.24, 0.32), near(x, 0.0022, 0.0015) * (1 - above(y, 0.06, 0.004)) * near(z, 0.09, 0.015) * trunk)  # a dark streak on the belly
    face = ramp(z + rag, 0.119, 0.123)
    c.lay((0.93, 0.94, 0.94), face)
    c.lay((0.17, 0.4, 0.74), above(y - 0.12 * np.clip(0.142 - z, 0, 1), 0.0905, 0.0012) * face)  # the blue cap, white under it
    ink = (0.05, 0.08, 0.2)
    c.lay(ink, near(np.abs(y - 0.0815 - 0.02 * (z - 0.14)), 0.0019, 0.0009) * ramp(z, 0.12, 0.124) * face)  # through the eye
    c.lay(ink, near(np.abs(z + rag - 0.1215), 0.0032, 0.0012) * (1 - tails) * (1 - wings))  # the collar
    c.lay(ink, near(np.hypot(x * 0.8, y - 0.055), 0.0085, 0.0015) * ramp(z, 0.118, 0.124))  # the bib
    c.lay((0.93, 0.94, 0.9), near(np.abs(z - 0.112), 0.004, 0.003) * above(y, 0.094, 0.002) * trunk)  # a pale nape
    c.lay((0.24, 0.38, 0.58), wings * top); c.lay((0.42, 0.54, 0.66), wings * top * edges * 0.55)
    c.lay((0.93, 0.94, 0.94), wings * top * near(np.abs(z - 0.078 + 0.05 * (x - 0.06) + rag), 0.0028, 0.0015) * near(x, 0.115, 0.01))
    c.lay((0.66, 0.7, 0.72), wings * (1 - top)); c.lay((0.24, 0.4, 0.6), tails)
    c.done('bird-bluetit', (0.3, 0.36, 0.44), (0.1, 0.1, 0.12))


def goldfinch():
    c = Coat((0.56, 0.38, 0.21))                                      # tawny back
    c.lay((0.93, 0.89, 0.82), (1 - above(y, 0.066, 0.006)) * trunk)
    c.lay((0.68, 0.46, 0.25), near(np.hypot((z - 0.1) * 0.8, y - 0.066), 0.012, 0.008) * ramp(x, 0.006, 0.014) * trunk)  # buff on each side of the breast
    c.lay((0.92, 0.88, 0.82), near(np.abs(z + 0.004), 0.012, 0.006) * trunk)  # white rump
    face = ramp(z + rag * 0.6, 0.1195, 0.1225)
    c.lay((0.93, 0.9, 0.84), face)
    c.lay((0.04, 0.035, 0.04), face * np.maximum(above(y, 0.0895, 0.0012), near(np.abs(z - 0.1235), 0.0032, 0.0012) * above(y, 0.071, 0.002)))
    c.lay((0.72, 0.04, 0.05), ramp(z + rag * 0.6 - 0.2 * np.abs(y - 0.077), 0.1355, 0.1375) * near(y, 0.0945, 0.0015))
    c.lay((0.05, 0.04, 0.04), near(np.hypot(z - 0.149, y - 0.0795), 0.0028, 0.001) * trunk)
    c.lay((0.05, 0.045, 0.045), wings * top)
    c.lay((0.95, 0.74, 0.05), wings * top * near(np.abs(z - 0.072 + rag), 0.0095, 0.002) * ramp(x, 0.055, 0.062) * near(x, 0.185, 0.006))
    c.lay((0.92, 0.9, 0.86), wings * top * near(z, 0.037, 0.002) * edges)  # white tips
    c.lay((0.7, 0.68, 0.64), wings * (1 - top))
    c.lay((0.05, 0.045, 0.045), tails); c.lay((0.93, 0.92, 0.9), tails * near(z, -0.127, 0.003))
    c.done('bird-goldfinch', (0.62, 0.42, 0.34), (0.82, 0.72, 0.62))


if __name__ == '__main__': robin(); blue_tit(); goldfinch()
