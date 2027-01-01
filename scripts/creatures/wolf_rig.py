"""
Makes a grey wolf of the same public domain dog as the fox (see docs/CREDITS.md), for bake.py:
longer legs, a long broad muzzle, small slanting eyes, short ears, a deep ruff and a grizzled coat.

Lengths here are the model's own (about 5.6 from nose to tail tip); it faces -Y.
"""
import math

import numpy as np
from mathutils import Vector

import fox_rig
from fox_rig import EYES_Y, NOSE_Y, bake_paint, lean, smooth  # noqa: F401 (bake_paint is asked for by bake.py)

KNEE, LONGER = 1.25, 0.62  # below this height the legs, and how much longer they are
NAPE = Vector((0, -1.05, 2.25))
LONG = 5.30  # nose to tail once the muzzle has grown
EYE = Vector((0.165, -1.47, 2.645))


def shape(v, eye):
    c = v.co
    if c.z > 2.1 and c.y < EYES_Y:
        k = min(1.0, (EYES_Y - c.y) / (EYES_Y - NOSE_Y))
        k = k * k * (3 - 2 * k)
        c.x *= 1 + 0.12 * k
        c.z += (c.z - 2.40) * 0.10 * k
        c.y -= 0.05 * k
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
    # In its winter coat the neck is as thick as the head, and goes into the shoulders without a waist.
    a, b = Vector((0, -0.30, 1.80)), Vector((0, -1.22, 2.42))
    t = max(0.0, min(1.0, (c - a).dot(b - a) / (b - a).length_squared))
    k = float(smooth(1.30, 1.60, c.z) * smooth(0.25, -0.35, c.y) * smooth(-1.42, -1.16, c.y))
    mid = a.lerp(b, t)
    c.x += (c.x - mid.x) * 0.34 * k
    c.z += (c.z - mid.z) * (0.30 if c.z < mid.z else 0.16) * k
    # Hair fills the hollow of the loins: the line of the belly is nearly level.
    k = float(smooth(1.85, 1.35, c.z) * smooth(-0.55, 0.15, c.y) * smooth(1.35, 0.75, c.y)) if c.z > 0.95 and abs(c.x) < 0.5 else 0.0
    c.z -= 0.17 * k * (1 - (abs(c.x) / 0.5) ** 2)
    c.x *= 1 + 0.12 * float(smooth(1.15, 1.6, c.z) * smooth(-0.9, -0.3, c.y) * smooth(1.6, 1.0, c.y))
    # Great paws, that carry it on snow.
    if c.z < 0.34:
        k, side = 1 - max(0.0, c.z - 0.2) / 0.14 if c.z > 0.2 else 1.0, math.copysign(0.29, c.x)
        c.x += (c.x - side) * 0.28 * k
    # Hind paws as long as a wolf's: the dog's are drawn up to a stump.
    if c.z < 0.30 and 0.9 < c.y < 1.42:
        k = 1 - max(0.0, c.z - 0.12) / 0.18
        c.y -= (1.42 - c.y) * 0.42 * k
        c.z *= 1 - 0.18 * k
    # The tail: shorter than a fox's, and slimmer.
    if c.y > 1.9:
        c.y = 1.9 + (c.y - 1.9) * 0.80
        c.x *= 0.85
    # Deep in the chest, drawn up at the loins.
    k = float(smooth(1.75, 1.15, c.z) * smooth(0.75, -0.35, c.y) * smooth(-1.45, -1.0, c.y)) if c.z > 0.95 else 0.0
    c.z -= 0.13 * k * (1 - min(1.0, abs(c.x) / 0.42))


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
    lean(rig, 'b_Neck', 40)
    lean(rig, 'b_Head', -30)
    for name, d in (('b_Tail01', -34), ('b_Tail02', -8), ('b_Tail03', 4), ('b_Tail04', 8)):
        lean(rig, name, d)


def coat(p):
    """Length of the hair (metres)."""
    hair = 0.050 * (1 - 0.70 * p.legs)
    back = smooth(0.45, 0.95, p.n[:, 1]) * (1 - p.head) * (1 - p.tail)
    hair = hair + 0.052 * p.neck * (1 - p.head) * (1 - p.legs) + 0.016 * p.tail + 0.014 * back + 0.014 * p.under * (1 - p.legs) * (1 - p.head)
    ruff = p.head * smooth(0.02, 0.05, np.abs(p.x)) * (1 - p.muzzle) * (1 - smooth(0.44, 0.48, p.y))
    hair = hair * (1 - 0.80 * p.head) + 0.075 * ruff
    hair = hair * (1 - 0.76 * p.muzzle) * (1 - 0.55 * p.ear) * (1 - p.nose) * smooth(0.008, 0.03, p.y)
    hair[p.eye] = 0
    return hair


def paint(p, P):
    """Colour of each point (as seen on screen, 0..1)."""
    mix = lambda c, tint, k: c + (np.array(tint) - c) * np.clip(k, 0, 1)[:, None]
    grey, saddle, buff, cream, black = (0.64, 0.60, 0.54), (0.27, 0.25, 0.235), (0.74, 0.68, 0.59), (0.86, 0.83, 0.77), (0.055, 0.05, 0.048)
    c = np.tile(np.array(grey), (len(P), 1))
    # A dark saddle that runs from the neck to the tail, buff legs, a pale belly and throat.
    c = mix(c, saddle, smooth(0.05, 0.85, p.n[:, 1]) * (1 - p.head) * (1 - p.legs) * 0.80)
    c = mix(c, buff, p.legs * 0.85)
    # Dark pads under pale paws.
    c = mix(c, (0.10, 0.09, 0.085), p.legs * smooth(0.15, 0.6, -p.n[:, 1]) * (1 - smooth(0.012, 0.03, p.y)))
    throat = p.neck * smooth(0.35, 0.85, p.n[:, 2] * 0.8 - p.n[:, 1] * 0.7) * (1 - p.legs)
    c = mix(c, cream, np.maximum(p.under * (1 - p.legs) * (1 - p.tail) * 0.85, throat * 0.8))
    # Face: a dark brow and bridge, white along the lips and cheeks.
    c = mix(c, (0.40, 0.37, 0.34), p.head * smooth(0.0, 0.6, p.n[:, 1]) * (1 - p.muzzle) * 0.9)
    cheek = p.head * (1 - p.muzzle) * (1 - p.ear) * smooth(0.35, 0.8, np.abs(p.n[:, 0])) * (1 - smooth(0.455, 0.475, p.y))
    c = mix(c, (0.80, 0.77, 0.71), cheek * 0.85)
    c = mix(c, (0.44, 0.38, 0.32), p.muzzle * smooth(-0.1, 0.7, p.n[:, 1]) * 0.85)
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
        iris = np.where(ring[:, None] < 0.30, (0.015, 0.012, 0.01), np.where(ring[:, None] < 0.76, (0.42, 0.31, 0.14), (0.05, 0.038, 0.03)))
        near = np.linalg.norm(P - centre, axis=1) / (np.ptp(q[:, 1]) / 2)
        # A pale spot over each eye.
        brow = np.linalg.norm(P - centre - np.array((side * 0.004, np.ptp(q[:, 1]) * 1.25, 0)), axis=1) / np.ptp(q[:, 1])
        c = mix(c, (0.78, 0.74, 0.67), p.head * (1 - smooth(0.35, 0.85, brow)) * 0.8)
        c = mix(c, (0.05, 0.04, 0.035), p.head * (1 - smooth(1.15, 1.9, near)) * 0.95)
        c[e] = iris
    # Guard hairs: locks with dark tips, over the back, neck and flanks.
    rng = np.random.default_rng(11)
    dark = (1 - p.head * 0.7) * (1 - p.legs) * smooth(-0.35, 0.5, p.n[:, 1]) * rng.random(len(P)) ** 1.5
    c = mix(c, black, dark * 0.42)
    return np.clip(c, 0, 1)
