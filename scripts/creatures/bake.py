"""
Turns a rigged Blender animal into what the game draws: one mesh with a coat
(length and lie of the hair per vertex), soft shading, and its skeleton's poses.

  blender -b --factory-startup --disable-autoexec -P scripts/creatures/bake.py -- <kind> <file.blend> <out dir>

Source models are public domain (CC0): see docs/CREDITS.md. Output, read by
`src/features/creatures/body/creatureFile.ts`:
  <kind>.bin   "VCRE", header length, JSON header, then the arrays it lists
  <kind>.webp  colours, one tile per source texture

Axes: Blender's animals face -Y with Z up; the game's face +Z with Y up.
"""
import json
import math
import os
import struct
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

kind, source, out_dir = sys.argv[sys.argv.index('--') + 1:][:3]

# What each animal needs, by name. Lengths in metres in the game.
#   height: ground to the top of `mesh`'s first entry; tiles: material -> (image, tile column, row)
#   coat: hair length by place; clips: name -> (action, first, last, step)
DEER_GAIT = dict(
    feet=dict(BL='IK-Backleg_L', FL='IK-Frontleg_L', BR='IK-Backleg_R', FR='IK-Frontleg_R'),
    hip='IK-Hip', chest='IK-Backbone', head='IK-Head', ground_bones=('IK-Hip', 'IK-Backbone', 'IK-Head'))
SPECS = {
    'doe': dict(
        length=1.45, warm=0.3, axis_meshes=['Body'], level=1, tiles=2,
        images={'body': ('doe-body', 0, 0), 'head': ('doe-head', 1, 0), 'Eye': (None, 0, 1)},
        clips=dict(idle=('Idle.000', 0, 160, 4), look=('LookAround.000', 0, 150, 3), graze=('Eat.001', 0, 118, 2), run=('Run', 0, 13, 1)),
        stand='Stand', gait=DEER_GAIT),
    'stag': dict(
        length=1.72, warm=0.26, axis_meshes=['Body'], level=1, tiles=2,
        images={'Body': ('body', 0, 0), 'Head': ('head', 1, 0), 'Antlers': ('deer-antlers.png', 1, 1), 'Eye': (None, 0, 1)},
        clips=dict(idle=('Idle.000', 0, 160, 4), look=('LookAround.000', 0, 140, 3), graze=('Eat.001', 0, 118, 2), run=('Run', 0, 14, 1)),
        stand='Stand', gait={**DEER_GAIT, 'feet': dict(BL='IK-Backleg_L', FL='IK-Fronleg_L', BR='IK-Backleg_R', FR='IK-Frontleg_R')}),
    'hare': dict(
        length=0.5, warm=0.2, dark=0.74, crumbs=10, axis_meshes=['Rabbit'], level=1, tiles=1, skip=['Fur'],
        images={'Fur.001': ('rabbot-skinn', 0, 0)},
        clips=dict(idle=('Sitting.000', 0, 550, 8), look=('Guarding', 0, 400, 6), run=('Running', 0, 16, 1), hop=('Jump', 0, 24, 1)),
        stand=None, gait=None),
    'bird': dict(
        length=0.27, axis_meshes=['Bird_YBShrike'], level=1, tiles=1, images={'shrike': ('bird_shrike1_diff', 0, 0)},
        clips={}, stand=None, gait=None),
    'fish': dict(
        length=0.34, axis_meshes=['Sardinicus'], level=1, tiles=1,
        images={'Fish': ('Fish', 0, 0), 'Fish-PL': ('Fish', 0, 0), 'Eyes.001': ('Fish', 0, 0)},
        clips=dict(swim=('swim', 0, 80, 2)), stand=None, gait=None),
    'pike': dict(
        length=0.95, axis_meshes=['Esox-Lucios'], level=1, tiles=1, picture='tex/ESOX-V2.1001.png', images=None,
        clips=dict(still=('Idle', 0, 480, 12), swim=('Swiming-Slow', 0, 180, 6), dash=('Swiming-Fast', 0, 60, 2)), stand=None, gait=None),
    'boar': dict(
        length=1.42, warm=0.0, dark=1.75, axis_meshes=['boar_mesh.000'], level=2, tiles=1, faces=1, uv='UVMap',
        images={'Material': ('boar', 0, 0)}, clips={}, stand='default',
        gait=dict(feet=dict(BL='body_L.004', FL='body.001_L.004', BR='body_R.004', FR='body.001_R.004'),
                  hip='Hips', chest='body.001', head='head', ground_bones=('Hips', 'body.001', 'head'))),
    'fox': dict(
        length=1.12, axis_meshes=['dog2'], level=1, tiles=1, images={'dog2Mat': ('Texture1', 0, 0), 'Eye': ('Texture1', 0, 0)},
        clips={}, stand=None, reach=0.5,
        gait=dict(feet=dict(BL='IK_BL', FL='IK_FL', BR='IK_BR', FR='IK_FR'), hip='b_Hip', chest='b_Spine03', head='b_Head',
                  ground_bones=('b_Hip', 'b_Spine03', 'b_Head'))),
    'wolf': dict(
        length=1.68, axis_meshes=['dog2'], level=1, tiles=1, images={'dog2Mat': ('Texture1', 0, 0), 'Eye': ('Texture1', 0, 0)},
        clips={}, stand=None, reach=0.84,
        gait=dict(feet=dict(BL='IK_BL', FL='IK_FL', BR='IK_BR', FR='IK_FR'), hip='b_Hip', chest='b_Spine03', head='b_Head',
                  ground_bones=('b_Hip', 'b_Spine03', 'b_Head'))),
    # Grown here, not taken from a file: give `-` as its source.
    'rootling': dict(
        length=0.8, scale=1.0, axis_meshes=['body'], level=0, tiles=1,
        images={m: (m, 0, 0) for m in ('Bark', 'Eye', 'Leaf', 'Stem')}, clips={}, stand=None, reach=0.55,
        gait=dict(feet=dict(BL='IK_BL', BR='IK_BR'), hip='hip', chest='chest', head='head', ground_bones=('hip', 'chest', 'head'))),
    'butterfly': dict(
        length=0.048, axis_meshes=['Butterfly'], level=0, tiles=1, uv='UVMap', images={'Butterfly': ('butterfly-skin', 0, 0)},
        clips=dict(fly=('Flying', 0, 10, 1), open=('Sitting1', 0, 1, 1), shut=('Sitting2', 0, 1, 1)), stand=None, gait=None),
}
spec = SPECS[kind]
FACES = spec.get('faces', -1)  # which way along Blender's Y the animal looks
PLAIN = kind in ('fish', 'pike', 'bird', 'butterfly')  # pictures with holes, no coat
if kind == 'bird':
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import bird_rig
canine = None
if kind in ('fox', 'wolf'):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    canine = __import__(f'{kind}_rig')
if kind == 'rootling':
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import rootling_rig
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import joints as joints_

if kind == 'rootling':
    rootling_rig.build()
else:
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(source), use_scripts=False)
scene = bpy.context.scene
if spec.get('picture'):  # painted across tiles: only the first holds colours
    painted = bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(source)), spec['picture']))
    spec['images'] = {m.name: (painted.name, 0, 0) for m in bpy.data.materials}
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == rig and o.name not in spec.get('skip', [])]
if spec.get('crumbs'):  # whiskers: loose bits of a few faces, black sticks at our scale
    import bmesh
    for o in meshes:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        seen, drop = set(), []
        for face in bm.faces:
            if face in seen:
                continue
            seen.add(face)
            todo, piece = [face], []
            while todo:
                f = todo.pop()
                piece.append(f)
                for e in f.edges:
                    for g in e.link_faces:
                        if g not in seen:
                            seen.add(g)
                            todo.append(g)
            if len(piece) < spec['crumbs']:
                drop += piece
        bmesh.ops.delete(bm, geom=drop, context='FACES')
        bm.to_mesh(o.data)
        bm.free()
for o in bpy.data.objects:
    o.hide_viewport = False
    o.hide_set(False)
if kind == 'bird':
    bird_rig.add_fan(rig, meshes[0])
if canine:
    canine.prepare(rig, meshes[0])
    bpy.context.view_layer.update()

# ---- space: Blender's metres to the game's ----
main = next(o for o in meshes if o.name == spec['axis_meshes'][0])
corners = [rig.matrix_world.inverted() @ (main.matrix_world @ Vector(c)) for c in main.bound_box]
size = max(c.y for c in corners) - min(c.y for c in corners)
scale = spec.get('scale') or spec['length'] / size
TURN = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))  # (x, y, z) -> (x, z, -y)
if FACES > 0:
    TURN = TURN @ Matrix.Rotation(math.pi, 4, 'Z')
rest_z = min((rig.matrix_world @ rig.matrix_world.inverted() @ o.matrix_world @ Vector(c)).z for o in meshes for c in o.bound_box)
mid_y = (max(c.y for c in corners) + min(c.y for c in corners)) / 2
CENTRE = Matrix.Translation(Vector((0, -(rig.matrix_world @ Vector((0, mid_y, 0))).y, 0 if kind in ('fish', 'pike') else -rest_z)))
SPACE = TURN @ Matrix.Scale(scale, 4) @ CENTRE  # from Blender's world


def rigid(m):
    """Position and turn of a bone in the game's space."""
    g = SPACE @ rig.matrix_world @ m
    q = (TURN @ (rig.matrix_world.to_3x3().normalized().to_4x4()) @ m.to_3x3().normalized().to_4x4()).to_quaternion()
    return g.translation, q


# ---- bones that move the skin ----
used = set()
for o in meshes:
    names = [g.name for g in o.vertex_groups]
    halved = any(m.type == 'MIRROR' for m in o.modifiers)
    for v in o.data.vertices:
        for g in v.groups:
            if g.weight > 1e-3 and g.group < len(names):
                used.add(names[g.group])
                if halved:  # its mirror hangs on the bones of the other side
                    used.add(bpy.utils.flip_name(names[g.group]))
bones = [b for b in rig.data.bones if b.name in used and b.use_deform]
index = {b.name: i for i, b in enumerate(bones)}
rest = [rigid(b.matrix_local) for b in bones]


def nearest_kept(b):
    while b and b.name not in index:
        b = b.parent
    return index[b.name] if b else -1


parents = [nearest_kept(b.parent) for b in bones]


def nearest_bone(at):
    """The bone a loose point lies closest to."""
    def away(b):
        a, z = rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local
        k = min(1, max(0, (at - a).dot(z - a) / max((z - a).length_squared, 1e-9)))
        return (at - (a + (z - a) * k)).length
    return min(range(len(bones)), key=lambda i: away(bones[i]))

# ---- mesh ----
rig.data.pose_position = 'REST'
for o in meshes:
    for m in list(o.modifiers):
        if m.type != 'MIRROR':  # half an animal is drawn, the other half is its mirror
            o.modifiers.remove(m)
    for p in o.data.polygons:
        p.use_smooth = True
    if spec['level']:
        s = o.modifiers.new('smooth', 'SUBSURF')
        s.levels = spec['level']
        s.boundary_smooth = 'PRESERVE_CORNERS'
graph = bpy.context.evaluated_depsgraph_get()

positions, normals, uvs, joints, weights, tile_of, faces = [], [], [], [], [], [], []
seen = {}
tiles = spec['tiles']
for o in meshes:
    e = o.evaluated_get(graph)
    me = e.to_mesh(preserve_all_data_layers=True, depsgraph=graph)
    me.calc_loop_triangles()
    uv = (me.uv_layers[spec['uv']] if 'uv' in spec else me.uv_layers[0]).data
    to_game = SPACE @ o.matrix_world
    turn = to_game.to_3x3().normalized()
    group = [index.get(g.name, -1) for g in o.vertex_groups]
    mats = [m.name if m else None for m in me.materials]
    normal = me.corner_normals
    for t in me.loop_triangles:
        image, col, row = spec['images'][mats[t.material_index]]
        tri = []
        for li in t.loops:
            vi = me.loops[li].vertex_index
            u = uv[li].uv
            n = normal[li].vector
            key = (o.name, vi, round(u.x, 4), round(u.y, 4), round(n.x, 2), round(n.y, 2), round(n.z, 2), t.material_index)
            k = seen.get(key)
            if k is None:
                k = seen[key] = len(positions)
                v = me.vertices[vi]
                positions.append(to_game @ v.co)
                normals.append((turn @ n).normalized())
                uvs.append(((min(max(u.x, 0.002), 0.998) + col) / tiles, (min(max(u.y, 0.002), 0.998) + row) / tiles))
                w = sorted(((g.weight, group[g.group]) for g in v.groups if group[g.group] >= 0 and g.weight > 1e-4), reverse=True)[:4]
                w = w or [(1, nearest_bone(o.matrix_world @ v.co))]  # left loose by its maker
                total = sum(x for x, _ in w)
                w += [(0, 0)] * (4 - len(w))
                joints.append([j for _, j in w])
                weights.append([x / total for x, _ in w])
                tile_of.append((image, mats[t.material_index], o.name))
            tri.append(k)
        faces.append(tri)
    e.to_mesh_clear()

P = np.array([p[:] for p in positions], np.float32)
N = np.array([n[:] for n in normals], np.float32)
UV = np.array(uvs, np.float32)
F = np.array(faces, np.uint32)
print(kind, 'vertices', len(P), 'triangles', len(F), 'bones', len(bones), 'size', P.max(0) - P.min(0))

# ---- soft shading: how much of the sky each point sees ----
tree = BVHTree.FromPolygons([Vector(p) for p in P.tolist()], F.tolist())
rng = np.random.default_rng(7)
rays = rng.normal(size=(64, 3))
rays /= np.linalg.norm(rays, axis=1, keepdims=True)
reach = spec['length'] * 0.35
open_sky = np.ones(len(P), np.float32)
for i in range(len(P)):
    n = Vector(N[i].tolist())
    o_ = Vector(P[i].tolist()) + n * spec['length'] * 0.004
    hit = total = 0.0
    for d in rays:
        c = float(d @ N[i])
        if c <= 0.05:
            continue
        total += c
        h = tree.ray_cast(o_, Vector(d.tolist()), reach)
        if h[0] is not None:
            hit += c * (1 - h[3] / reach)
    open_sky[i] = 1 - hit / max(total, 1e-6)

# ---- coat: hair length, and the way it lies ----
L = spec['length']
head = index.get('Head', index.get('head'))
joint = np.array(joints)
weight = np.array(weights, np.float32)
of_head = np.where(joint == head, weight, 0).sum(1) if head is not None else np.zeros(len(P))
smooth = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
length = np.zeros(len(P), np.float32)
flow = np.zeros((len(P), 3), np.float32)
part = np.zeros(len(P), np.float32)  # 0 coat or skin, 1 dark eye, 2 antler, 3 eye with its own colours, 4 one that glows
for i, (image, mat, mesh) in enumerate(tile_of):
    if mat.startswith('Eye'):
        part[i] = 1
    elif mat == 'Antlers':
        part[i] = 2
top = P[:, 1].max()
if kind == 'boar':  # tusks: the pale corner of its picture
    part[(UV[:, 0] > 0.14) & (UV[:, 0] < 0.265) & (UV[:, 1] > 0.835)] = 2
if canine:
    places = canine.Places(P, N, index, joint, weight, part, L)
if kind == 'rootling':
    back = np.array(SPACE.inverted())
    own_P = P @ back[:3, :3].T + back[:3, 3]
    own_N = N @ back[:3, :3].T
    own_mat = np.array([('Bark', 'Eye', 'Leaf', 'Stem').index(m) for _, m, _ in tile_of], np.float32)
if kind in ('doe', 'stag', 'hare', 'boar', 'fox', 'wolf', 'rootling'):
    body = part == 0
    y, z = P[:, 1], P[:, 2]
    front = z.max()
    legs = 1 - smooth(0.30 * L, 0.46 * L, y)
    if kind == 'hare':
        legs = 1 - smooth(0.04 * L, 0.14 * L, y)
        base = 0.013
        length[:] = base * (1 - 0.55 * legs) * (1 - 0.55 * np.clip(of_head, 0, 1))
        ears = np.zeros(len(P))
        for n_ in ('Ear_L', 'Ear_R'):
            ears = np.maximum(ears, np.where(joint == index[n_], weight, 0).sum(1))
        length *= 1 - 0.75 * np.clip(ears, 0, 1)
        nose = smooth(front - 0.025 * L, front - 0.002 * L, z)
        length *= 1 - 0.9 * nose
    elif canine:
        length[:] = canine.coat(places)
        legs = places.legs
    elif kind == 'rootling':
        length[:] = rootling_rig.coat(own_P, own_N, own_mat != 0)
        legs = 0 * y
    elif kind == 'boar':
        # Bristles: short on the legs and face, a crest from the brow over the shoulders.
        spine = np.exp(-(P[:, 0] / (0.045 * L)) ** 2) * smooth(0.25, 0.75, N[:, 1])
        crest = spine * smooth(-0.32 * L, 0.12 * L, z) * (1 - smooth(0.36 * L, 0.42 * L, z))
        length[:] = 0.036 * (1 - 0.6 * legs) * (1 - 0.5 * np.clip(of_head, 0, 1)) + 0.06 * crest
        nose_ = np.where(joint == index['nose'], weight, 0).sum(1)
        length *= (1 - 0.8 * np.clip(nose_, 0, 1)) * smooth(0.03 * L, 0.06 * L, y)
    else:
        neck = np.where((joint == index['Backbone.002']) | (joint == index['Backbone.001']), weight, 0).sum(1)
        length[:] = 0.013 * (1 - 0.68 * legs)
        length += np.clip(neck, 0, 1) * (1 - np.clip(of_head, 0, 1)) * (0.05 if kind == 'stag' else 0.005) * smooth(0.45 * L, 0.6 * L, y)
        length *= 1 - 0.7 * np.clip(of_head, 0, 1)
        nose = smooth(front - 0.045 * L, front - 0.012 * L, z)
        hoof = 1 - smooth(0.035 * L, 0.05 * L, y)
        length *= (1 - nose) * (1 - hoof)
    length[~body] = 0
    # Hair lies backwards and down; on the legs down; on the face back from the nose.
    want = np.stack([0 * y, -0.45 - 1.4 * legs, -1.0 + 0.85 * legs], 1)
    want += np.stack([np.sign(P[:, 0]) * 0.25, 0 * y, 0 * y], 1)
    want = want - N * (want * N).sum(1, keepdims=True)
    flow = want / np.maximum(np.linalg.norm(want, axis=1, keepdims=True), 1e-4)

# Strands per texture unit, from how large one tile is on the body.
density = np.zeros(len(P), np.float32)
for name in {t for t in tile_of}:
    member = np.array([t == name for t in tile_of])
    f = F[member[F[:, 0]]]
    a = np.linalg.norm(np.cross(P[f[:, 1]] - P[f[:, 0]], P[f[:, 2]] - P[f[:, 0]]), axis=1)
    d1, d2 = UV[f[:, 1]] - UV[f[:, 0]], UV[f[:, 2]] - UV[f[:, 0]]
    b = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0])
    density[member] = math.sqrt(a.sum() / max(b.sum(), 1e-9))  # metres per texture unit

# ---- poses ----
rig.data.pose_position = 'POSE'
if not rig.animation_data:
    rig.animation_data_create()


def use(action):
    rig.animation_data.action = action
    if action is not None and len(getattr(action, 'slots', [])):
        rig.animation_data.action_slot = action.slots[0]


def read_pose():
    g = bpy.context.evaluated_depsgraph_get()
    r = rig.evaluated_get(g)
    row = []
    for b in bones:
        p, q = rigid(r.pose.bones[b.name].matrix)
        row.append([*p, q.x, q.y, q.z, q.w])
    return row


clips, frames = {}, []


def add_clip(name, rows, seconds, stride=0.0, loop=True):
    # Each turn takes the short way from the one before it.
    a = np.array(rows, np.float32)
    for f in range(1, len(a)):
        flip = (a[f, :, 3:] * a[f - 1, :, 3:]).sum(1) < 0
        a[f, flip, 3:] *= -1
    clips[name] = dict(first=len(frames), count=len(rows), seconds=round(seconds, 4), stride=round(stride, 4), loop=loop)
    frames.extend(a)


fps = 30.0 if kind == 'hare' else 24.0
for name, (action, first, last, step) in spec['clips'].items():
    use(bpy.data.actions[action])
    rows = []
    for f in range(first, last, step):
        scene.frame_set(f)
        rows.append(read_pose())
    # How far one round of a run carries the animal: the longest sweep of a foot on the ground, backwards.
    add_clip(name, rows, (last - first) / fps)

if kind == 'bird':
    for name, (seconds, loop, poses) in bird_rig.clips(bird_rig.Bird(rig)).items():
        rows = []
        for pose in poses:
            pose()
            rows.append(read_pose())
        add_clip(name, rows, seconds, loop=loop)

if kind == 'hare':  # none of its clips stands; as it was drawn, it does
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    add_clip('stand', [read_pose()], 1.0)

if spec['gait']:
    g = spec['gait']
    if spec['stand']:
        use(bpy.data.actions[spec['stand']])
        scene.frame_set(0)
    elif canine:
        canine.stand(rig)
    bpy.context.view_layer.update()
    names = [*g['feet'].values(), *g['ground_bones']]
    base = {n: rig.pose.bones[n].matrix.copy() for n in names}
    add_clip('stand', [read_pose()], 1.0)
    use(None)
    unit = 1 / scale

    def gait(name, order, duty, stride, lift, bob, nod, seconds, count, rock=False, peak=(0.35, 0.85)):
        """`rock`: a gallop, hips and shoulders rising in turn, once a round."""
        rows = []
        for f in range(count):
            t = f / count
            for n, m in base.items():
                rig.pose.bones[n].matrix = m
            bpy.context.view_layer.update()
            for leg, bone in g['feet'].items():
                u = (t + order[leg]) % 1.0
                reach_ = stride * duty
                if u < duty:  # on the ground, carried back by the walk
                    along, up, roll = 0.5 - u / duty, 0.0, 0.0
                    roll = 0.45 * max(0.0, (u / duty - 0.78) / 0.22) ** 2
                else:  # through the air: up and folded early, reaching late
                    s = (u - duty) / (1 - duty)
                    e_ = s * s * (3 - 2 * s)
                    along = e_ - 0.5
                    up = math.sin(math.pi * min(1.0, s * 1.08)) ** 1.3 * lift * (1.15 if leg[0] == 'B' else 1.0)
                    roll = 0.45 * (1 - s) ** 2 + 0.75 * math.sin(math.pi * s) * (1 - s)
                m = base[bone]
                move = Matrix.Translation(Vector((0, FACES * along * reach_ * unit, max(0.0, up) * unit)))
                pivot = m.translation
                turn_ = Matrix.Translation(pivot) @ Matrix.Rotation(-FACES * roll, 4, 'X') @ Matrix.Translation(-pivot)
                rig.pose.bones[bone].matrix = move @ turn_ @ m
            w = 2 * math.pi
            for b_, amount, phase in ((g['hip'], 1.0, 0.0), (g['chest'], 0.8, 0.25), (g['head'], 0.9, 0.25)):
                dz = math.cos(2 * w * (t + phase)) * bob * amount
                if rock:
                    dz = math.cos(w * (t - peak[b_ != g['hip']])) * bob * amount
                dy = 0.0
                if b_ == g['head']:
                    dz = dz * 0.4 + math.cos(2 * w * (t + phase) + 1.2) * nod
                    dy = math.sin(2 * w * (t + phase) + 1.2) * nod * 0.8
                dx = math.sin(w * (t + phase)) * bob * 0.7 if b_ != g['head'] else 0.0
                rig.pose.bones[b_].matrix = Matrix.Translation(Vector((dx, dy, dz)) * unit) @ base[b_]
            bpy.context.view_layer.update()
            rows.append(read_pose())
        add_clip(name, rows, seconds, stride)

    k = spec.get('reach') or L / (2.1 if kind == 'boar' else 1.62)  # a boar's legs are short for its length
    if kind == 'rootling':
        pair = dict(BL=0.0, BR=0.5)
        gait('walk', pair, 0.60, 0.95 * k, 0.09 * k, 0.018 * k, 0.012 * k, 0.8, 24)
        gait('trot', pair, 0.36, 2.0 * k, 0.17 * k, 0.05 * k, 0.012 * k, 0.4, 20)
        gait('run', dict(BL=0.0, BR=0.1), 0.24, 4.0 * k, 0.34 * k, 0.17 * k, 0.0, 0.3, 24, rock=True, peak=(0.62, 0.65))
    else:
        gait('walk', dict(BL=0.0, FL=0.75, BR=0.5, FR=0.25), 0.64, 1.02 * k, 0.085 * k, 0.012 * k, 0.022 * k, 0.95, 24)
        gait('trot', dict(BL=0.0, FL=0.5, BR=0.5, FR=0.0), 0.44, 1.75 * k, 0.15 * k, 0.03 * k, 0.012 * k, 0.56, 20)
    if kind == 'boar' or canine:
        gait('run', dict(BL=0.0, BR=0.1, FL=0.5, FR=0.62), 0.32, 2.6 * k, 0.17 * k, 0.05 * k, 0.0, 0.42, 20, rock=True)

# ---- joints its maker left out ----
names, rests = [b.name for b in bones], [(*p, q.x, q.y, q.z, q.w) for p, q in rest]
if kind in ('doe', 'stag', 'fox', 'wolf', 'boar'):
    names, parents, rests, joint, weight, frames = joints_.add(kind, F.astype(np.int64), names, parents, rests, joint, weight, frames, P)

# ---- colours ----
SIDE = 1024
atlas = np.zeros((SIDE * tiles, SIDE * tiles, 4), np.float32)
if canine:
    atlas[..., :3] = canine.bake_paint(canine.paint(places, P), UV, F, SIDE)
    atlas[..., 3] = 1
if kind == 'rootling':
    atlas[..., :3] = rootling_rig.paint(own_P, own_N, own_mat, UV, F, SIDE)
    atlas[..., 3] = 1
for mat, (image, col, row) in ({} if canine or kind == 'rootling' else spec['images']).items():
    if image is None:
        atlas[row * SIDE:(row + 1) * SIDE, col * SIDE:(col + 1) * SIDE] = (0.035, 0.02, 0.012, 1)
        continue
    img = bpy.data.images[image]
    if tuple(img.size) != (SIDE, SIDE):
        img.scale(SIDE, SIDE)
    px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(img.size[1], img.size[0], 4)
    # Pixels no triangle uses take the colour of their neighbours, so edges never show the paper colour.
    member = np.array([t[1] == mat or PLAIN for t in tile_of])
    mask = np.zeros((SIDE, SIDE), bool)
    local = (UV * tiles - np.array([col, row])) * SIDE
    for f in F[member[F[:, 0]]]:
        a, b, c = local[f]
        x0, x1 = int(max(0, math.floor(min(a[0], b[0], c[0])))), int(min(SIDE - 1, math.ceil(max(a[0], b[0], c[0]))))
        y0, y1 = int(max(0, math.floor(min(a[1], b[1], c[1])))), int(min(SIDE - 1, math.ceil(max(a[1], b[1], c[1]))))
        if x1 <= x0 or y1 <= y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(det) < 1e-9:
            continue
        u = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / det
        v = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / det
        mask[y0:y1 + 1, x0:x1 + 1] |= (u >= 0) & (v >= 0) & (u + v <= 1)
    blue = (px[..., 2] > 0.5) & (px[..., 2] > px[..., 0] * 1.6) & (px[..., 2] > px[..., 1] * 1.4)
    if kind == 'stag':
        for _ in range(4):
            blue |= np.roll(blue, 1, 0) | np.roll(blue, -1, 0) | np.roll(blue, 1, 1) | np.roll(blue, -1, 1)
    good = mask & ~blue
    rgb = np.where(good[..., None], px, 0)
    have = good.astype(np.float32)
    for _ in range(40):
        s = sum(np.roll(rgb * have[..., None], d, ax) for ax in (0, 1) for d in (1, -1))
        n_ = sum(np.roll(have, d, ax) for ax in (0, 1) for d in (1, -1))
        fill = (have == 0) & (n_ > 0)
        rgb[fill] = s[fill] / n_[fill][:, None]
        have[fill] = 1
    if not PLAIN:
        rgb[..., 3] = 1
        # The photos lean to purple; real coats are tan to umber: less red over green, no blue over green.
        r, g_, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
        if mat == 'Antlers':  # bone and bark, not brass
            grey = rgb[..., :3].mean(-1, keepdims=True)
            rgb[..., :3] = (rgb[..., :3] * 0.35 + grey * np.array([0.72, 0.62, 0.5], np.float32) * 0.65) * 0.8
        warm = 0.0 if mat == 'Antlers' else spec.get('warm', 0.0)
        rgb[..., :3] *= spec.get('dark', 1.0)
        g_ += np.maximum(0, r - g_) * warm
        b[:] = np.minimum(b, g_ * ((0.80 if kind == 'hare' else 0.90) if warm else 1.0))
    if kind == 'boar':  # grizzled: black-brown bristles with pale tips, not a tiger
        grey = rgb[..., :3].mean(-1, keepdims=True)
        rgb[..., :3] = (grey + (rgb[..., :3] - grey) * 0.62) * np.array([1.0, 0.93, 0.8], np.float32)
        rgb[..., :3] = np.clip((rgb[..., :3] - 0.09) * 1.25 + 0.07, 0.02, 1)
        ys, xs = np.mgrid[0:SIDE, 0:SIDE] / SIDE
        eye = np.hypot(xs - 0.695, (ys - 0.18) * 0.7) < 0.03  # painted white: a small dark eye instead
        rgb[eye & (grey[..., 0] > 0.2), :3] = (0.03, 0.018, 0.01)
    if kind == 'butterfly':  # powder, not print: deeper orange, cream spots
        grey = rgb[..., :3].mean(-1, keepdims=True)
        rgb[..., :3] = (grey + (rgb[..., :3] - grey) * 0.86) * np.array([0.86, 0.72, 0.8], np.float32)
    if kind == 'bird':  # ash and umber, only the bill stays yellow
        grey = rgb[..., :3].mean(-1, keepdims=True)
        vivid = smooth(0.28, 0.5, (rgb[..., 0] - rgb[..., 2])[..., None])
        rgb[..., :3] = (grey + (rgb[..., :3] - grey) * (0.42 + 0.5 * vivid)) * (0.86 + 0.1 * vivid)
    atlas[row * SIDE:(row + 1) * SIDE, col * SIDE:(col + 1) * SIDE] = rgb
os.makedirs(out_dir, exist_ok=True)
picture = bpy.data.images.new('atlas', SIDE * tiles, SIDE * tiles, alpha=True)
picture.pixels.foreach_set(atlas.ravel())
picture.file_format = 'WEBP'
picture.save(filepath=os.path.join(os.path.abspath(out_dir), f'{kind}.webp'), quality=88)

# The same wings in other colours.
if kind == 'butterfly':
    pale = atlas[..., 0] - atlas[..., 2]
    ink = 1 - smooth(0.12, 0.4, atlas[..., :3].max(-1))
    for name, tint, edge in (('blue', (0.16, 0.36, 0.82), (0.05, 0.05, 0.09)), ('white', (0.88, 0.87, 0.74), (0.2, 0.19, 0.16))):
        wing = atlas.copy()
        shade = 0.75 + 0.5 * (atlas[..., 1] - atlas[..., 1].mean())
        field = np.clip(smooth(0.05, 0.3, pale) + smooth(0.5, 0.8, atlas[..., 2]) * (name == 'white'), 0, 1)
        # Fewer dark veins than a monarch: they fade into the colour.
        field = np.maximum(field, (1 - field) * ink * (0.72 if name == 'white' else 0.45) * (atlas[..., 3] > 0.5))
        for c in range(3):
            wing[..., c] = np.clip(tint[c] * shade * field + edge[c] * (1 - field), 0, 1)
        other = bpy.data.images.new(name, SIDE * tiles, SIDE * tiles, alpha=True)
        other.pixels.foreach_set(wing.ravel())
        other.file_format = 'WEBP'
        other.save(filepath=os.path.join(os.path.abspath(out_dir), f'butterfly-{name}.webp'), quality=88)

# ---- file ----
to_i8 = lambda a: np.clip(np.round(a * 127), -127, 127).astype(np.int8)
to_u8 = lambda a: np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
w8 = to_u8(weight)
w8[np.arange(len(w8)), w8.argmax(1)] += (255 - w8.astype(np.int32).sum(1)).astype(np.uint8)  # exactly one in total
arrays = dict(
    position=P.astype(np.float32),
    normal=to_i8(np.concatenate([N, np.zeros((len(N), 1))], 1)),
    flow=to_i8(np.concatenate([flow, open_sky[:, None]], 1)),
    skin=UV.astype(np.float32),
    coat=np.stack([length, density, np.where(part == 1, {'fox': 3, 'wolf': 3, 'rootling': 4}.get(kind, 1), part)], 1).astype(np.float32),
    joint=joint.astype(np.uint8),
    weight=w8,
    index=F.astype(np.uint16 if len(P) < 65536 else np.uint32),
    poses=np.array(frames, np.float32),
)
header = dict(kind=kind, bones=[dict(name=n, parent=parents[i], rest=[round(float(x), 6) for x in rests[i]]) for i, n in enumerate(names)], clips=clips, arrays={})
blob = b''
for name, a in arrays.items():
    blob += b'\0' * (-len(blob) % 4)
    header['arrays'][name] = dict(type=a.dtype.name, size=int(a.shape[-1]) if name != 'index' else 1, offset=len(blob), length=int(a.size))
    blob += a.tobytes()
text = json.dumps(header, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
with open(os.path.join(out_dir, f'{kind}.bin'), 'wb') as f:
    f.write(b'VCRE' + struct.pack('<I', len(text)) + text + blob)
print('wrote', kind, 8 + len(text) + len(blob), 'bytes; clips', {k: (v['count'], v['seconds']) for k, v in clips.items()})
