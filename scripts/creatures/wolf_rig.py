"""
Makes a grey wolf of the same public domain dog as the fox (see docs/CREDITS.md), for bake.py:
longer legs, a long broad muzzle, small slanting eyes, short ears, a deep ruff and a grizzled coat.

Lengths here are the model's own (about 5.6 from nose to tail tip); it faces -Y.
"""
import numpy as np
from mathutils import Vector

import fox_rig
from fox_rig import EYES_Y, NOSE_Y, bake_paint, lean, smooth  # noqa: F401 (bake_paint is asked for by bake.py)

KNEE, LONGER = 1.25, 0.34  # below this height the legs, and how much longer they are
NAPE = Vector((0, -1.05, 2.25))
LONG = 5.55  # nose to tail once the muzzle has grown
EYE = Vector((0.165, -1.47, 2.645))


def shape(v, eye):
    c = v.co
    if c.z > 2.1 and c.y < EYES_Y:
        k = min(1.0, (EYES_Y - c.y) / (EYES_Y - NOSE_Y))
        k = k * k * (3 - 2 * k)
        c.x *= 1 - 0.03 * k
        c.z += (2.40 - c.z) * 0.02 * k
        c.y -= 0.30 * k
    # Eyes: small, and closer to a slant. Lids and all are drawn in about the middle of each.
    at = Vector((EYE.x if c.x > 0 else -EYE.x, EYE.y, EYE.z))
    k = max(0.0, 1 - ((c - at).length / 0.26) ** 2)
    if k:
        c.xyz = at + (c - at) * (1 - 0.36 * k)
        c.z += 0.03 * (abs(c.x) - EYE.x) * k
    # Ears: short and wide apart.
    if c.z > 2.86 and c.y > EYES_Y:
        c.z = 2.86 + (c.z - 2.86) * 0.60
    # A big head on a thick neck.
    k = smooth(1.75, 2.35, c.z) * smooth(0.55, 1.15, -c.y)
    c.xyz = NAPE + (c - NAPE) * (1 + 0.15 * float(k))
    # The tail: shorter than a fox's, and slimmer.
    if c.y > 1.9:
        c.y = 1.9 + (c.y - 1.9) * 0.80
        c.x *= 0.85
    # Narrow through the chest.
    if 0.9 < c.z < 2.3 and -1.3 < c.y < 1.6:
        c.x *= 0.93


def stretch(z):
    return z + LONGER * min(1.0, max(0.0, z / KNEE))


def prepare(rig, mesh):
    fox_rig.prepare(rig, mesh, shape, stretch)


def Places(P, N, index, joint, weight, part, L):
    # Heights as the fox has them, so that both are painted by the same places.
    low, more = KNEE / LONG, LONGER / LONG
    return fox_rig.Places(P, N, index, joint, weight, part, L, lambda y: np.where(y > low + more, y - more, y * low / (low + more)))


def stand(rig):
    """A wolf carries its head level with its back and lets its tail hang."""
    lean(rig, 'b_Neck', 26)
    lean(rig, 'b_Head', -20)
    for name, d in (('b_Tail01', -34), ('b_Tail02', -8), ('b_Tail03', 4), ('b_Tail04', 8)):
        lean(rig, name, d)


def coat(p):
    """Length of the hair (metres)."""
    hair = 0.040 * (1 - 0.70 * p.legs)
    back = smooth(0.45, 0.95, p.n[:, 1]) * (1 - p.head) * (1 - p.tail)
    hair = hair + 0.050 * p.neck * (1 - p.head) * (1 - p.legs) + 0.012 * p.tail + 0.012 * back
    ruff = p.head * smooth(0.02, 0.05, np.abs(p.x)) * (1 - p.muzzle) * (1 - smooth(0.44, 0.48, p.y))
    hair = hair * (1 - 0.74 * p.head) + 0.055 * ruff
    hair = hair * (1 - 0.76 * p.muzzle) * (1 - 0.55 * p.ear) * (1 - p.nose) * smooth(0.008, 0.03, p.y)
    hair[p.eye] = 0
    return hair


def paint(p, P):
    """Colour of each point (as seen on screen, 0..1)."""
    mix = lambda c, tint, k: c + (np.array(tint) - c) * np.clip(k, 0, 1)[:, None]
    grey, saddle, buff, cream, black = (0.52, 0.45, 0.37), (0.20, 0.175, 0.155), (0.60, 0.52, 0.42), (0.82, 0.78, 0.71), (0.055, 0.05, 0.048)
    c = np.tile(np.array(grey), (len(P), 1))
    # A dark saddle that runs from the neck to the tail, buff legs, a pale belly and throat.
    c = mix(c, saddle, smooth(0.05, 0.85, p.n[:, 1]) * (1 - p.head) * (1 - p.legs) * 0.92)
    c = mix(c, buff, p.legs * 0.85)
    throat = p.neck * smooth(0.35, 0.85, p.n[:, 2] * 0.8 - p.n[:, 1] * 0.7) * (1 - p.legs)
    c = mix(c, cream, np.maximum(p.under * (1 - p.legs) * (1 - p.tail) * 0.85, throat * 0.8))
    # Face: a dark brow and bridge, white along the lips and cheeks.
    c = mix(c, (0.36, 0.32, 0.28), p.head * smooth(0.0, 0.7, p.n[:, 1]) * (1 - p.muzzle) * 0.8)
    c = mix(c, (0.42, 0.35, 0.28), p.muzzle * 0.75)
    low = 1 - smooth(0.418, 0.440, p.y + 0.10 * (p.z - p.z.max() + 0.1))
    c = mix(c, (0.86, 0.83, 0.77), p.head * low)
    c = mix(c, (0.36, 0.28, 0.21), p.ear * smooth(0.0, 0.4, -p.n[:, 2]))
    c = mix(c, (0.74, 0.68, 0.59), p.ear * smooth(0.25, 0.6, p.n[:, 2]))
    c = mix(c, saddle, p.tail * smooth(0.0, 0.8, p.n[:, 1]) * 0.7)
    c = mix(c, black, p.tail * p.tip * 0.85)
    c = mix(c, (0.035, 0.03, 0.03), p.nose)
    # Eyes: pale amber, a round pupil, black rims.
    for side in (-1, 1):
        e = p.eye & (P[:, 0] * side > 0)
        if not e.any():
            continue
        q = P[e]
        centre = (q.max(0) + q.min(0)) / 2
        d = (q - centre) / np.maximum(np.linalg.norm(q - centre, axis=1, keepdims=True), 1e-9)
        gaze = np.array((side * 0.45, 0.02, 0.89))
        gaze = gaze / np.linalg.norm(gaze)
        across, up = np.cross((0, 1, 0), gaze), np.array((0, 1, 0))
        ring = np.hypot(np.abs(d @ (across / np.linalg.norm(across))), np.abs(d @ up))
        iris = np.where(ring[:, None] < 0.30, (0.015, 0.012, 0.01), np.where(ring[:, None] < 0.76, (0.56, 0.36, 0.11), (0.05, 0.038, 0.03)))
        near = np.linalg.norm(P - centre, axis=1) / (np.ptp(q[:, 1]) / 2)
        c = mix(c, (0.05, 0.04, 0.035), p.head * (1 - smooth(1.15, 1.9, near)) * 0.95)
        c[e] = iris
    # Guard hairs: locks with dark tips, over the back, neck and flanks.
    rng = np.random.default_rng(11)
    dark = (1 - p.head * 0.7) * (1 - p.legs) * smooth(-0.35, 0.5, p.n[:, 1]) * rng.random(len(P)) ** 1.5
    c = mix(c, black, dark * 0.55)
    return np.clip(c, 0, 1)
