"""
Makes a red fox of a public domain dog (see docs/CREDITS.md), for bake.py:
takes off its hair pieces and teeth, shuts the mouth, fines the muzzle down,
gives the legs something to be moved by, and paints the coat by place on the body.

Lengths here are the model's own (about 5.6 from nose to tail tip); it faces -Y.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

FEET = dict(FL='LeftHand', FR='RightHand', BL='LeftFoot', BR='RightFoot')
NOSE_Y, EYES_Y = -1.94, -1.46


def pieces(bm):
    seen = set()
    for f in bm.faces:
        if f in seen:
            continue
        seen.add(f)
        todo, piece = [f], []
        while todo:
            g = todo.pop()
            piece.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen:
                        seen.add(h)
                        todo.append(h)
        yield piece


def prepare(rig, mesh):
    # Everything into plain metres with Z up, or the gaits would push the feet sideways.
    mesh.data.transform(mesh.matrix_world)
    rig.data.transform(rig.matrix_world)
    rig.matrix_world = Matrix()
    mesh.parent = rig
    mesh.matrix_parent_inverse = Matrix()
    mesh.matrix_basis = Matrix()

    mesh.data.materials.append(bpy.data.materials.new('Eye'))
    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    drop, eyes = [], set()
    for piece in pieces(bm):
        verts = {v for f in piece for v in f.verts}
        if len(verts) > 1000:
            continue
        if len(verts) > 300:
            eyes |= verts
            for f in piece:
                f.material_index = 1
        else:
            drop += piece  # hair pieces and teeth
    bmesh.ops.delete(bm, geom=drop, context='FACES')

    # The mouth shut, and a fine muzzle: a dog's is broad and deep.
    group = bm.verts.layers.deform.active
    jaw = mesh.vertex_groups['b_Jaw'].index
    hinge = Vector((0, -1.40, 2.36))
    for v in bm.verts:
        w = v[group].get(jaw, 0)
        if w:
            v.co = v.co.lerp(hinge + Matrix.Rotation(math.radians(-7), 3, 'X') @ (v.co - hinge), w)
        if v.co.z > 2.1 and v.co.y < EYES_Y:
            k = min(1.0, (EYES_Y - v.co.y) / (EYES_Y - NOSE_Y))
            k = k * k * (3 - 2 * k)
            v.co.x *= 1 - 0.36 * k
            v.co.z += (2.40 - v.co.z) * 0.24 * k
            v.co.y -= 0.10 * k
        # Eyes open: the dog's lids hang half shut.
        if v.co.y < -1.38 and v.co.z > 2.5 and v not in eyes:
            across = 1 - min(1.0, abs(abs(v.co.x) - 0.165) / 0.13) ** 2
            over = max(0.0, 1 - abs(v.co.z - 2.69) / 0.07)
            below = max(0.0, 1 - abs(v.co.z - 2.61) / 0.05)
            v.co.z += across * (0.042 * over - 0.012 * below)
        # The bare end of the tail, drawn back into its fur.
        if v.co.y > 3.6:
            v.co = v.co.lerp(Vector((0, 3.42, 1.70)), 0.95)
        # Paws: neat, not a puppy's.
        if v.co.z < 0.3:
            side = math.copysign(0.29, v.co.x)
            v.co.x += (side - v.co.x) * 0.3
    bm.to_mesh(mesh.data)
    bm.free()

    # Handles for the legs: one per paw, at the ball of the foot.
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    bones = rig.data.edit_bones
    for b in bones:
        b.use_connect = False
    for leg, name in FEET.items():
        paw = bones[f'b_{name}02']
        h = bones.new(f'IK_{leg}')
        h.head, h.tail, h.roll = paw.head.copy(), paw.tail.copy(), paw.roll
        h.use_deform = False
    bpy.ops.object.mode_set(mode='POSE')
    for leg, name in FEET.items():
        limb = rig.pose.bones[f'b_{name}01']
        ik = limb.constraints.new('IK')
        ik.target, ik.subtarget, ik.chain_count = rig, f'IK_{leg}', 3
        copy = rig.pose.bones[f'b_{name}02'].constraints.new('COPY_ROTATION')
        copy.target, copy.subtarget = rig, f'IK_{leg}'
    bpy.ops.object.mode_set(mode='OBJECT')


def lean(rig, name, degrees):
    """Nose down (+) or up (-) about the joint."""
    bpy.context.view_layer.update()
    b = rig.pose.bones[name]
    at = b.matrix.translation.copy()
    b.matrix = Matrix.Translation(at) @ Matrix.Rotation(math.radians(degrees), 4, 'X') @ Matrix.Translation(-at) @ b.matrix


def stand(rig):
    """A fox carries its head low and its brush lower."""
    lean(rig, 'b_Neck', 30)
    lean(rig, 'b_Head', -24)
    for name, d in (('b_Tail01', -26), ('b_Tail02', -10), ('b_Tail03', 10), ('b_Tail04', 12)):
        lean(rig, name, d)
    bpy.context.view_layer.update()


smooth = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))


class Places:
    """Where each point of the body is, 0..1 per place. Built once, used by the coat and the paint."""

    def __init__(self, P, N, index, joint, weight, part, L):
        of = lambda *names: np.clip(sum(np.where(joint == index[n], weight, 0).sum(1) for n in names if n in index), 0, 1)
        x, y, z = P[:, 0] / L, P[:, 1] / L, P[:, 2] / L
        self.eye = part == 1
        self.head = of('b_Head', 'b_Jaw')
        self.neck = of('b_Neck', 'b_Spine03')
        self.tail = of('b_Tail01', 'b_Tail02', 'b_Tail03', 'b_Tail04')
        front = z.max()
        self.ear = self.head * smooth(0.512, 0.528, y)
        self.muzzle = self.head * smooth(front - 0.115, front - 0.06, z)
        self.nose = smooth(front - 0.0135, front - 0.009, z) * smooth(0.405, 0.411, y)
        self.legs = (1 - smooth(0.16, 0.24, y)) * (1 - self.tail)
        self.under = smooth(0.05, 0.75, -N[:, 1])
        self.y, self.z, self.x, self.n = y, z, x, N
        self.tip = smooth(0.80, 0.87, (front - z) / (front - z.min()))


def coat(p):
    """Length of the hair (metres)."""
    hair = 0.024 * (1 - 0.72 * p.legs)
    hair = hair + 0.016 * p.neck * (1 - p.head) + 0.026 * p.tail
    ruff = p.head * smooth(0.02, 0.05, np.abs(p.x)) * (1 - p.muzzle) * (1 - smooth(0.44, 0.48, p.y))
    hair = hair * (1 - 0.72 * p.head) + 0.016 * ruff
    hair = hair * (1 - 0.72 * p.muzzle) * (1 - 0.6 * p.ear) * (1 - p.nose) * smooth(0.008, 0.03, p.y)
    hair[p.eye] = 0
    return hair


def paint(p, P):
    """Colour of each point (as seen on screen, 0..1)."""
    mix = lambda c, tint, k: c + (np.array(tint) - c) * np.clip(k, 0, 1)[:, None]
    rust, deep, white, black = (0.66, 0.33, 0.13), (0.46, 0.21, 0.09), (0.90, 0.86, 0.79), (0.075, 0.06, 0.052)
    c = np.tile(np.array(rust), (len(P), 1))
    c = mix(c, deep, smooth(0.35, 0.95, p.n[:, 1]) * (1 - p.head) * 0.75)
    # White: under the chin, down the throat and chest, along the belly.
    throat = p.neck * smooth(0.25, 0.75, p.n[:, 2] * 0.8 - p.n[:, 1] * 0.7) * (1 - p.legs)
    c = mix(c, white, np.maximum(p.under * (1 - p.legs) * (1 - p.tail) * 0.9, throat))
    # Face: white along the lips and cheeks, a dusky line from the eye to the nose.
    low = 1 - smooth(0.408, 0.424, p.y + 0.10 * (p.z - p.z.max() + 0.1))
    c = mix(c, white, p.head * low)
    c = mix(c, black, p.ear * smooth(0.0, 0.4, -p.n[:, 2]) * 0.95)
    c = mix(c, (0.80, 0.72, 0.62), p.ear * smooth(0.25, 0.6, p.n[:, 2]))
    # Black stockings and paws, the brush dusky with a white tip.
    c = mix(c, black, (1 - smooth(0.10, 0.19, p.y)) * (1 - p.tail))
    c = mix(c, deep, p.tail * 0.55)
    c = mix(c, white, p.tail * p.tip)
    c = mix(c, (0.03, 0.026, 0.026), p.nose)
    # Eyes: amber with a dark pupil and rim.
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
        # Front and back of the eye share their place in the picture, so both are painted alike.
        u, v = np.abs(d @ (across / np.linalg.norm(across))), np.abs(d @ up)
        slit = np.hypot(u / 0.17, v / 0.46)
        ring = np.hypot(u, v)
        iris = np.where(slit[:, None] < 1, (0.02, 0.014, 0.01), np.where(ring[:, None] < 0.74, (0.47, 0.25, 0.06), (0.07, 0.045, 0.03)))
        # Dark rims, as if drawn round with ink.
        near = np.linalg.norm(P - centre, axis=1) / (np.ptp(q[:, 1]) / 2)
        c = mix(c, (0.09, 0.05, 0.035), p.head * (1 - smooth(1.05, 1.32, near)) * 0.9)
        c[e] = iris
    return np.clip(c, 0, 1)


def bake_paint(colour, UV, F, side):
    """Per-point colours to a picture, over every triangle, with the edges run out."""
    out, have = np.zeros((side, side, 3), np.float32), np.zeros((side, side), bool)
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
        value = colour[f[0]] * u[..., None] + colour[f[1]] * v[..., None] + colour[f[2]] * (1 - u - v)[..., None]
        out[y0:y1 + 1, x0:x1 + 1][inside] = value[inside]
        have[y0:y1 + 1, x0:x1 + 1] |= inside
    for _ in range(24):
        near = sum(np.roll(have, d, ax).astype(np.float32) for ax in (0, 1) for d in (1, -1))
        total = sum(np.roll(out * have[..., None], d, ax) for ax in (0, 1) for d in (1, -1))
        fill = ~have & (near > 0)
        out[fill] = total[fill] / near[fill][:, None]
        have |= fill
    # Hair is never one colour: fine grizzle and broader patches.
    rng = np.random.default_rng(5)
    fine = rng.normal(size=(side, side))
    broad = np.kron(rng.normal(size=(side // 16, side // 16)), np.ones((16, 16)))
    for _ in range(3):
        fine = (fine + np.roll(fine, 1, 0) + np.roll(fine, -1, 0)) / 2.2
        broad = sum(np.roll(broad, d, ax) for ax in (0, 1) for d in (6, -6)) / 4
    return np.clip(out * (1 + 0.05 * fine + 0.10 * broad)[..., None], 0, 1)
