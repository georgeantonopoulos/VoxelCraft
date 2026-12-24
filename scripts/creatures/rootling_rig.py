"""
Grows the rootling, the small guide of bark and patience, for bake.py: strands
of root twisted into a body and melted together, bark that follows each strand,
moss where rain would leave it, two lights deep in their hollows, a sprout.

Metres, Z up, facing -Y. Nothing here comes from outside the project.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

from raster import rasterize

BONES = {  # name: (head, tail, parent)
    'hip': ((0, 0, .35), (0, 0, .43), None),
    'chest': ((0, 0, .43), (0, .005, .54), 'hip'),
    'head': ((0, .005, .54), (0, 0, .76), 'chest'),
    'sprout': ((.01, .01, .765), (.0, .02, .86), 'head'),
    'leaf1': ((.0, .02, .86), (.06, .0, .90), 'sprout'),
    'leaf2': ((.0, .02, .86), (-.06, .03, .89), 'sprout'),
}
for side, s in (('L', 1), ('R', -1)):
    BONES.update({
        f'arm_{side}': ((s * .112, .008, .50), (s * .172, .030, .37), 'chest'),
        f'fore_{side}': ((s * .172, .030, .37), (s * .170, -.030, .25), f'arm_{side}'),
        f'hand_{side}': ((s * .170, -.030, .25), (s * .16, -.055, .18), f'fore_{side}'),
        f'thigh_{side}': ((s * .055, 0, .335), (s * .078, -.035, .19), 'hip'),
        f'shin_{side}': ((s * .078, -.035, .19), (s * .078, .015, .05), f'thigh_{side}'),
        f'foot_{side}': ((s * .078, .015, .05), (s * .085, -.075, .012), f'shin_{side}'),
        f'eye_{side}': ((s * .047, -.092, .635), (s * .047, -.125, .635), 'head'),
    })
EYE_R = 0.0265


def roots():
    """Every strand: a list of (x, y, z, radius, bone)."""
    rng = np.random.default_rng(12)
    out = []
    # The trunk: strands winding from the hips up into the head.
    around = 9
    for k in range(around):
        a0, turn = k / around * 2 * math.pi, 1.5 + rng.uniform(-.25, .25)
        line = []
        for z, rx, ry, r, bone in ((.30, .062, .052, .026, 'hip'), (.35, .100, .084, .033, 'hip'), (.42, .108, .092, .033, 'chest'),
                                   (.485, .096, .078, .030, 'chest'), (.535, .074, .064, .026, 'chest'), (.585, .094, .080, .029, 'head'),
                                   (.655, .108, .092, .030, 'head'), (.72, .086, .078, .026, 'head'), (.768, .034, .034, .017, 'head')):
            a = a0 + turn * (z - .3) / .45
            j = rng.normal(0, .004, 3)
            line.append((math.cos(a) * rx + j[0], math.sin(a) * ry + j[1], z + j[2], r * rng.uniform(.88, 1.12), bone))
        out.append(line)
    out.append([(0, 0, .335, .07, 'hip'), (0, 0, .41, .095, 'chest'), (0, 0, .5, .075, 'chest'), (0, .005, .58, .066, 'head'), (0, .005, .66, .082, 'head'), (0, .005, .72, .06, 'head')])
    # Broken root ends at the crown and nape.
    for a, up, l in ((2.4, .5, .07), (.75, .6, .06), (1.6, .25, .075), (3.3, .75, .045), (-.1, .7, .05), (1.2, .9, .05)):
        d = Vector((math.cos(a) * math.cos(up), math.sin(a) * math.cos(up), math.sin(up)))
        b = Vector((d.x * .075, d.y * .066, .70 + d.z * .03))
        bend = Vector((0, .02, .015))
        out.append([(*(b), .017, 'head'), (*(b + d * l * .6 + bend * .3), .011, 'head'), (*(b + d * l * 1.1 + bend), .0045, 'head')])
    for s, side in ((1, 'L'), (-1, 'R')):
        head = 'head'
        # Brow over each eye, and a cheek root under it: hollows, not holes.
        out.append([(s * .006, -.098, .674, .013, head), (s * .040, -.108, .686, .0145, head), (s * .078, -.086, .664, .013, head), (s * .098, -.040, .620, .011, head)])
        out.append([(s * .008, -.098, .645, .012, head), (s * .014, -.105, .606, .011, head), (s * .042, -.100, .588, .0125, head), (s * .078, -.072, .597, .012, head), (s * .098, -.02, .628, .010, head)])
        # Arms: two strands winding, then fingers.
        arm = ((.090, .005, .515, .026, 'chest'), (.128, .012, .485, .026, f'arm_{side}'), (.158, .028, .42, .021, f'arm_{side}'), (.172, .030, .37, .021, f'fore_{side}'),
               (.176, .002, .31, .0175, f'fore_{side}'), (.170, -.030, .25, .019, f'hand_{side}'))
        for w in (0, math.pi, 1.7):
            thin = .72 if w != 1.7 else .5
            out.append([(s * (x + math.cos(w + i * 1.15) * r * .55), y + math.sin(w + i * 1.15) * r * .55, z, r * thin, b) for i, (x, y, z, r, b) in enumerate(arm)])
        for k in range(4):
            f = (k - 1.5) / 1.5
            out.append([(s * .170, -.030 + f * .008, .25, .0105, f'hand_{side}'), (s * (.171 + .008 * (1 - f * f)), -.042 + f * .027 - .006, .212, .0082, f'hand_{side}'),
                        (s * (.161 - .006 * abs(f)), -.055 + f * .034, .182 + abs(f) * .012, .0042, f'hand_{side}')])
        # Legs, and roots for feet.
        leg = ((.052, .005, .36, .042, 'hip'), (.064, -.004, .31, .040, f'thigh_{side}'), (.075, -.026, .235, .031, f'thigh_{side}'), (.078, -.034, .19, .031, f'shin_{side}'),
               (.079, -.008, .115, .025, f'shin_{side}'), (.078, .012, .055, .026, f'foot_{side}'))
        for w in (.4, .4 + 2.1, .4 + 4.2):
            out.append([(s * (x + math.cos(w + i * .8) * r * .5), y + math.sin(w + i * .8) * r * .5, z, r * .68, b) for i, (x, y, z, r, b) in enumerate(leg)])
        for a, l in ((-1.95, .085), (-1.45, .105), (-.95, .09), (-.2, .06), (1.5, .062), (2.6, .048)):
            dx, dy = math.cos(a), math.sin(a)
            wig = rng.uniform(-.012, .012)
            out.append([(s * .078, .012, .05, .015, f'foot_{side}'), (s * (.078 + dx * l * .45), .008 + dy * l * .45, .022, .0115, f'foot_{side}'),
                        (s * (.078 + dx * l * .8 - dy * wig), .006 + dy * l * .8 + dx * wig, .0105, .0075, f'foot_{side}'), (s * (.078 + dx * l * 1.1), .004 + dy * l * 1.1, .005, .0035, f'foot_{side}')])
    # Fine rootlets hanging from the chin and hips, as pulled out of the ground.
    for x, y, z, l, bone in ((-.05, .055, .33, .06, 'hip'), (.03, .06, .335, .075, 'hip'), (.0, -.05, .335, .05, 'hip'), (.045, .072, .56, .05, 'head'), (-.035, .078, .565, .06, 'head')):
        out.append([(x, y, z, .009, bone), (x * 1.15, y * 1.12, z - l * .5, .005, bone), (x * 1.05, y * 1.2, z - l, .0028, bone)])
    return out


def samples(strands, step=.004):
    """Points along every strand: place, radius, strand number, metres along, two directions across it, bone weights."""
    names = [n for n in BONES]
    rows, bones = [], []
    for si, line in enumerate(strands):
        p = np.array([q[:4] for q in line], float)
        ends = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
        across, last, along = None, None, 0.0
        for i in range(len(p) - 1):
            a, b, c, d = ends[i:i + 4]
            n = max(2, int(np.linalg.norm(c[:3] - b[:3]) / step))
            for t in np.arange(n + (i == len(p) - 2)) / n:
                q = .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
                g = .5 * ((c - a) + 2 * (2 * a - 5 * b + 4 * c - d) * t + 3 * (3 * b - a - 3 * c + d) * t * t)[:3]
                g = g / max(np.linalg.norm(g), 1e-9)
                if across is None:
                    across = np.cross(g, (1, .3, .2))
                across = across - g * (across @ g)
                across /= np.linalg.norm(across)
                along += 0 if last is None else np.linalg.norm(q[:3] - last)
                last = q[:3]
                rows.append([*q[:3], max(q[3], .0022), si, along, *across, *np.cross(g, across)])
                w = np.zeros(len(names))
                k = t * t * (3 - 2 * t)
                w[names.index(line[i][4])] += 1 - k
                w[names.index(line[i + 1][4])] += k
                bones.append(w)
    return np.array(rows), np.array(bones), names


def noise(p):
    """Smooth 3D noise, 0..1."""
    i, f = np.floor(p), p - np.floor(p)
    f = f * f * (3 - 2 * f)
    total = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                c = i + np.array((dx, dy, dz))
                h = np.sin(c @ np.array((127.1, 311.7, 74.7))) * 43758.5453
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                total = total + (h - np.floor(h)) * w
    return total


def nearest(P, S):
    """For each place: its strand sample, and how deep in the crack between two strands it lies (0..1)."""
    best, crack = np.zeros(len(P), int), np.zeros(len(P))
    same = S[:, 4][None]
    for a in range(0, len(P), 2000):
        q = P[a:a + 2000]
        d = np.linalg.norm(q[:, None] - S[None, :, :3], axis=2) - S[None, :, 3]
        b = d.argmin(1)
        first = d[np.arange(len(q)), b]
        other = np.where(same == S[b, 4][:, None], 9, d).min(1)
        best[a:a + 2000], crack[a:a + 2000] = b, np.exp(-np.maximum(other - first, 0) / .0032)
    return best, crack


def bark(P, S):
    """Grooves that run along each strand (0 ridge .. 1 groove), and the cracks between strands."""
    b, crack = nearest(P, S)
    s = S[b]
    d = P - s[:, :3]
    u, v = (d * s[:, 6:9]).sum(1), (d * s[:, 9:12]).sum(1)
    l = np.maximum(np.hypot(u, v), 1e-6)
    fine = np.clip(s[:, 3] / .02, .5, 1.8)  # thick strands have more furrows
    q = np.stack([u / l * 3.0 * fine + s[:, 4] * 7.3, v / l * 3.0 * fine + s[:, 4] * 3.1, s[:, 5] * 26], 1)
    ridged = np.abs(noise(q) * 2 - 1) * .62 + np.abs(noise(q * np.array((2.3, 2.3, 2.6)) + 9) * 2 - 1) * .38
    groove = np.clip(1 - ridged * 2.1, 0, 1)
    rings = np.clip(1 - np.abs(noise(np.stack([s[:, 5] * 95, s[:, 4] * 5.1, 0 * l], 1)) * 2 - 1) * 5, 0, 1) * .35  # wrinkles across, as roots have
    return np.maximum(groove, rings), crack, s[:, 3], noise(q * .6 + 31)


ramp = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))


def moss(P, N):
    """Where moss grows (0..1): on the crown, shoulders and back, in patches."""
    patch = noise(P * 21) * .65 + noise(P * 55 + 4) * .35
    up = ramp(-.15, .7, N[:, 2] + .35 * np.clip(N[:, 1], 0, 1))
    high = ramp(.40, .52, P[:, 2]) * (.75 + .25 * ramp(.62, .72, P[:, 2])) + .45 * ramp(.30, .36, P[:, 2]) * (1 - ramp(.36, .44, P[:, 2]))
    face = ramp(-.055, -.085, P[:, 1]) * ramp(.56, .60, P[:, 2]) * (1 - ramp(.685, .70, P[:, 2]))
    return ramp(.42, .62, patch * .62 + up * high * .55) * (1 - face) * ramp(.02, .3, up * high)


STATE = {}


def build():
    """The mesh and its bones, in an empty scene."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    S, W, names = samples(roots())
    STATE['S'] = S

    ball = bmesh.new()
    bmesh.ops.create_icosphere(ball, subdivisions=2, radius=1)
    bv, bf = np.array([v.co[:] for v in ball.verts]), np.array([[v.index for v in f.verts] for f in ball.faces])
    V = (S[:, None, :3] + bv[None] * S[:, None, 3:4]).reshape(-1, 3)
    Fs = (bf[None] + np.arange(len(S))[:, None, None] * len(bv)).reshape(-1, 3)
    me = bpy.data.meshes.new('body')
    me.from_pydata(V.tolist(), [], Fs.tolist())
    body = bpy.data.objects.new('body', me)
    scene.collection.objects.link(body)
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    m = body.modifiers.new('melt', 'REMESH')
    m.mode, m.voxel_size = 'VOXEL', .0042
    bpy.ops.object.modifier_apply(modifier='melt')
    m = body.modifiers.new('soften', 'SMOOTH')
    m.factor, m.iterations = .5, 3
    bpy.ops.object.modifier_apply(modifier='soften')

    me = body.data
    P = np.array([v.co[:] for v in me.vertices])
    N = np.array([v.normal[:] for v in me.vertices])
    groove, crack, r, _ = bark(P, S)
    P = P - N * (groove * np.clip(r * .16, .0008, .0036))[:, None]
    for s in (1, -1):  # hollows for the eyes
        e = np.array((s * .047, -.094, .635))
        d = P - e
        near = np.linalg.norm(d * np.array((1, .55, 1.08)), axis=1)
        k = 1 - ramp(.023, .036, near)
        P[:, 1] += k * np.maximum(0, -.076 - P[:, 1])
    me.vertices.foreach_set('co', P.ravel())
    m = body.modifiers.new('fewer', 'DECIMATE')
    m.ratio = min(1, 23000 / (2 * len(me.polygons)))
    bpy.ops.object.modifier_apply(modifier='fewer')
    me = body.data
    me.materials.append(bpy.data.materials.new('Bark'))

    # Skin weights: the strands' own bones, blended over a finger's width.
    P = np.array([v.co[:] for v in me.vertices])
    weights = np.zeros((len(P), len(names)))
    for a in range(0, len(P), 2000):
        d = np.maximum(np.linalg.norm(P[a:a + 2000, None] - S[None, :, :3], axis=2) - S[None, :, 3], 0)
        d = d - d.min(1, keepdims=True)
        weights[a:a + 2000] = np.exp(-(d / .009) ** 2) @ W
    groups = {n: body.vertex_groups.new(name=n) for n in names}
    for i, row in enumerate(weights / weights.sum(1, keepdims=True)):
        for j in np.argsort(row)[-4:]:
            if row[j] > .01:
                groups[names[j]].add([i], float(row[j]), 'REPLACE')

    parts = [body]

    def part(name, mat, bone, bm):
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        mesh.materials.append(bpy.data.materials.get(mat) or bpy.data.materials.new(mat))
        o = bpy.data.objects.new(name, mesh)
        scene.collection.objects.link(o)
        o.vertex_groups.new(name=bone).add(range(len(mesh.vertices)), 1, 'REPLACE')
        parts.append(o)

    for side, s in (('L', 1), ('R', -1)):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=EYE_R)
        bmesh.ops.translate(bm, verts=bm.verts, vec=BONES[f'eye_{side}'][0])
        part(f'eye{side}', 'Eye', f'eye_{side}', bm)
    # The sprout: a stem and two leaves, folded along the middle.
    base, tip = Vector((.01, .01, .755)), Vector((0, .02, .862))
    bm = bmesh.new()
    rings = []
    for i in range(7):
        t = i / 6
        c = base.lerp(tip, t) + Vector((.012 * math.sin(t * math.pi), 0, 0))
        rings.append([bm.verts.new(c + Vector((math.cos(a), math.sin(a), 0)) * (.0048 - .0018 * t)) for a in np.arange(7) / 7 * 2 * math.pi])
    for a, b in zip(rings, rings[1:]):
        for i in range(7):
            bm.faces.new((a[i], a[(i + 1) % 7], b[(i + 1) % 7], b[i]))
    bm.faces.new(rings[-1])
    part('stem', 'Stem', 'sprout', bm)
    for bone, yaw, size in (('leaf1', -.35, .105), ('leaf2', 2.75, .085)):
        bm = bmesh.new()
        grid = []
        for i in range(11):
            t = i / 10
            wide = size * .30 * math.sin(math.pi * t ** .8) ** .85 * (1 - .25 * t) + .0006
            row = []
            for j in range(7):
                k = (j - 3) / 3
                row.append(bm.verts.new((t * size, k * wide, .42 * size * math.sin(t * 1.9) + abs(k) * wide * .42 - .10 * size * t * t + .003 * math.sin(t * 19 + k * 3) * abs(k))))
            grid.append(row)
        for a, b in zip(grid, grid[1:]):
            for j in range(6):
                bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
        under = bmesh.ops.duplicate(bm, geom=bm.faces[:])['geom']
        faces = [g for g in under if isinstance(g, bmesh.types.BMFace)]
        for v in {v for f in faces for v in f.verts}:
            v.co.z -= .0009
        bmesh.ops.reverse_faces(bm, faces=faces)
        bm.transform(Matrix.Translation(tip) @ Matrix.Rotation(yaw, 4, 'Z'))
        part(bone, 'Leaf', bone, bm)

    # One picture for all of it.
    for o in bpy.data.objects:
        o.select_set(o in parts)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=.004)
    bpy.ops.object.mode_set(mode='OBJECT')

    rig = bpy.data.objects.new('rig', bpy.data.armatures.new('rig'))
    scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for n, (h, t, up) in BONES.items():
        b = rig.data.edit_bones.new(n)
        b.head, b.tail = h, t
        if up:
            b.parent = rig.data.edit_bones[up]
    for leg, side in (('BL', 'L'), ('BR', 'R')):
        foot = rig.data.edit_bones[f'foot_{side}']
        h = rig.data.edit_bones.new(f'IK_{leg}')
        h.head, h.tail, h.roll, h.use_deform = foot.head.copy(), foot.tail.copy(), foot.roll, False
    bpy.ops.object.mode_set(mode='OBJECT')
    for leg, side in (('BL', 'L'), ('BR', 'R')):
        ik = rig.pose.bones[f'shin_{side}'].constraints.new('IK')
        ik.target, ik.subtarget, ik.chain_count = rig, f'IK_{leg}', 2
        turn = rig.pose.bones[f'foot_{side}'].constraints.new('COPY_ROTATION')
        turn.target, turn.subtarget = rig, f'IK_{leg}'
    body.parent = rig


def coat(P, N, bare):
    """Length of the moss (metres); P and N in this file's space."""
    return np.where(bare, 0, moss(P, N) * (.011 + .010 * ramp(.66, .74, P[:, 2])))


def paint(P, N, mats, UV, F, side):
    """The picture. `mats`: 0 bark, 1 eye, 2 leaf, 3 stem."""
    got, have = rasterize(np.concatenate([P, N, mats[:, None]], 1), UV, F, side)
    out = np.zeros((side, side, 3), np.float32)
    p, n, what = got[have][:, :3].astype(float), got[have][:, 3:6].astype(float), np.round(got[have][:, 6])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-6)
    c = np.zeros((len(p), 3))
    mix = lambda c_, tint, k: c_ + (np.array(tint) - c_) * np.clip(k, 0, 1)[:, None]

    w = what == 0
    q = p[w]
    groove, crack, r, broad = bark(q, STATE['S'])
    fleck = noise(q * 420)
    b = mix(np.tile(np.array((.43, .345, .26)), (len(q), 1)), (.30, .215, .15), broad)
    b = mix(b, (.60, .47, .335), (1 - ramp(.006, .013, r)) * .7)  # fine root ends are pale
    b = mix(b, (.115, .08, .058), groove * .85)
    b = mix(b, (.055, .04, .03), crack * .9)
    b *= (.84 + .32 * fleck)[:, None]
    lichen = ramp(.66, .74, noise(q * 60 + 17)) * ramp(.45, .6, noise(q * 260)) * (1 - groove)
    b = mix(b, (.56, .59, .47), lichen * .6)
    for s in (1, -1):  # the hollows are dark
        d = np.linalg.norm((q - np.array((s * .047, -.092, .635))) * np.array((1, .8, 1)), axis=1)
        b = mix(b, (.03, .022, .018), 1 - ramp(.027, .040, d))
    earth = 1 - ramp(.0, .05, q[:, 2])
    b = mix(b, (.17, .12, .08), earth * .5)
    m = moss(q, n[w])
    green = mix(np.tile(np.array((.30, .37, .10)), (len(q), 1)), (.46, .47, .15), noise(q * 38 + 2))
    green = green * (.72 + .5 * fleck)[:, None]
    c[w] = mix(b, 0, 0 * m) * (1 - m[:, None]) + green * m[:, None]

    w = what == 1  # a light, brightest in the middle, dark behind (it turns away to blink)
    q = p[w]
    centre = np.stack([np.sign(q[:, 0]) * .047, 0 * q[:, 0] - .092, 0 * q[:, 0] + .635], 1)
    d = (q - centre) / EYE_R
    off = np.arccos(np.clip(-d[:, 1] / np.maximum(np.linalg.norm(d, axis=1), 1e-6), -1, 1))
    e = mix(np.tile(np.array((.86, 1., .92)), (len(q), 1)), (.30, .84, .76), ramp(.0, .55, off))
    e = mix(e, (.03, .20, .20), ramp(.55, .85, off))
    c[w] = mix(e, (.0, .0, .0), ramp(.95, 1.15, off))

    w = what >= 2
    vein = np.clip(1 - np.abs(noise(p[w] * 130) * 2 - 1) * 4, 0, 1)
    c[w] = mix(np.tile(np.array((.36, .52, .15)), (int(w.sum()), 1)), (.56, .66, .27), vein * .5) * (.85 + .3 * noise(p[w] * 60))[:, None]
    out[have] = c
    return np.clip(out, 0, 1)
