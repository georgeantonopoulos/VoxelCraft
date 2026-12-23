"""Poses for the bird: its model comes with a skeleton but no movement.

Blender's space: the bird looks along -Y, its left wing is +X, up is +Z. At
rest the wings are spread flat: along the wing is +X, front to back is +Y.
"""
import math
import bpy
from mathutils import Matrix, Vector

FAN = [0.0, 30.0, 60.0, 90.0]  # degrees round the wrist, wing tip to innermost flight feather
ARM = [0.0, 0.5]  # where the feathers of the forearm are rooted, elbow to wrist (the wrist itself is the last of the fan)
SIDES = ((1, 'L'), (-1, 'R'))


def wing(side, part):
    names = {'L': ('Wing.L', 'Wing.001.L', 'Wing.002.L'), 'R': ('Wing.R', 'Wing.001.R', 'Wing.002.R')}
    return names[side][part]


def add_fan(rig, mesh):
    """Skin the wings afresh: feathers rooted along the forearm, and a fan of them round the wrist.

    The model's own wing groups are half misnamed, and its wings cannot shut.
    """
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for sign, s in SIDES:
        arm, hand = rig.data.edit_bones[wing(s, 1)], rig.data.edit_bones[wing(s, 2)]
        made = [(f'fan.{i}.{s}', hand, hand.head.copy(), math.radians(a)) for i, a in enumerate(FAN)]
        made += [(f'arm.{i}.{s}', arm, arm.head.lerp(arm.tail, u), math.pi / 2) for i, u in enumerate(ARM)]
        for name, parent, at, r in made:
            b = rig.data.edit_bones.new(name)
            b.head, b.tail = at, at + Vector((sign * math.cos(r), math.sin(r), 0)) * 0.03
            b.parent, b.use_deform = parent, True
    bpy.ops.object.mode_set(mode='OBJECT')
    to_rig = rig.matrix_world.inverted() @ mesh.matrix_world
    step = lambda a, b, x: min(1.0, max(0.0, (x - a) / (b - a)))
    for sign, s in SIDES:
        elbow, wrist = (rig.data.bones[wing(s, k)].head_local for k in (1, 2))
        old = {g.index for g in mesh.vertex_groups if g.name.lower().endswith('.' + s.lower()) and g.name.lower().startswith(('wing', 'w_feather'))}
        new = {n: mesh.vertex_groups.new(name=n) for n in [f'fan.{i}.{s}' for i in range(len(FAN))] + [f'arm.{i}.{s}' for i in range(len(ARM))]}
        upper = next(g for g in mesh.vertex_groups if g.name == wing(s, 0))
        for v in mesh.data.vertices:
            w = sum(g.weight for g in v.groups if g.group in old)
            if w <= 0:
                continue
            for k in [g.group for g in v.groups if g.group in old]:
                mesh.vertex_groups[k].remove([v.index])
            p = to_rig @ v.co
            out = sign * p.x
            share = {}
            if out >= abs(wrist.x):
                a = min(90.0, max(0.0, math.degrees(math.atan2(p.y - wrist.y, out - abs(wrist.x))))) if (p.xy - wrist.xy).length > 0.002 else 45.0
                k = min(int(a / 30), 2)
                share = {f'fan.{k}.{s}': 1 - (a / 30 - k), f'fan.{k + 1}.{s}': a / 30 - k}
            else:
                u = (out - abs(elbow.x)) / (abs(wrist.x) - abs(elbow.x))
                if u >= 0.5:
                    share = {f'arm.1.{s}': 2 - 2 * u, f'fan.3.{s}': 2 * u - 1}
                elif u >= 0:
                    share = {f'arm.0.{s}': 1 - 2 * u, f'arm.1.{s}': 2 * u}
                else:  # inside the elbow: front edge on the upper arm, the feathers behind it with the elbow
                    t = max(step(-0.026, -0.012, p.y), step(-1.0, 0.0, u) ** 2)
                    share = {f'arm.0.{s}': t, upper.name: 1 - t}
            for n, x in share.items():
                if x > 0:
                    (upper if n == upper.name else new[n]).add([v.index], w * x, 'ADD')


class Bird:
    def __init__(self, rig):
        self.rig = rig
        self.rest = {b.name: b.matrix_local.copy() for b in rig.data.bones}

    def clear(self):
        for b in self.rig.pose.bones:
            b.matrix_basis = Matrix()
        bpy.context.view_layer.update()

    def turn(self, name, axis, degrees):
        """Turn a bone (and all it carries) about its own joint."""
        b = self.rig.pose.bones[name]
        at = b.matrix.translation.copy()
        b.matrix = Matrix.Translation(at) @ Matrix.Rotation(math.radians(degrees), 4, axis) @ Matrix.Translation(-at) @ b.matrix
        bpy.context.view_layer.update()

    def move(self, name, by):
        b = self.rig.pose.bones[name]
        b.matrix = Matrix.Translation(Vector(by)) @ b.matrix
        bpy.context.view_layer.update()

    def lay(self, name, sign, along, back):
        """Lay a wing bone so that 'along the wing' and 'front to back' point these ways (given for the left)."""
        a = Vector((sign * along[0], along[1], along[2])).normalized()
        c = Vector((sign * back[0], back[1], back[2]))
        c = (c - a * a.dot(c)).normalized()
        frame = Matrix((a, c, a.cross(c) * sign)).transposed()
        rest = Matrix(((sign, 0, 0), (0, 1, 0), (0, 0, 1)))
        b = self.rig.pose.bones[name]
        r = (frame @ rest.inverted()).to_4x4()
        m = r @ self.rest[name].to_3x3().to_4x4()
        m.translation = b.matrix.translation
        b.matrix = m
        bpy.context.view_layer.update()

    def wings(self, raise_, sweep, twist, elbow, wrist, tip, close=0.0):
        """Spread wings. Degrees: up from level, back from straight out, leading edge down, folding at elbow and wrist, tip bent up."""
        for sign, s in SIDES:
            def frame(up, back_, tw):
                m = Matrix.Rotation(-math.radians(up), 3, 'Y') @ Matrix.Rotation(math.radians(back_), 3, 'Z') @ Matrix.Rotation(math.radians(tw), 3, 'X')
                return m @ Vector((1, 0, 0)), m @ Vector((0, 1, 0))
            self.lay(wing(s, 0), sign, *frame(raise_, sweep, twist))
            self.lay(wing(s, 1), sign, *frame(raise_, sweep - elbow, twist))
            self.lay(wing(s, 2), sign, *frame(raise_ + tip, sweep - elbow + wrist, twist))
            for i, a in enumerate(FAN):
                self.lay(f'fan.{i}.{s}', sign, *frame(raise_ + tip, sweep - elbow + wrist - a * close, twist))
            for i in range(len(ARM)):
                self.lay(f'arm.{i}.{s}', sign, *frame(raise_, sweep - elbow * (1 - 0.5 * i), twist))

    def fold(self):
        """Wings shut along the flanks: elbow up and back, wrist low at the breast, every feather pointing at the tail."""
        for sign, s in SIDES:
            self.turn(f'shoulder.{s}', 'Z', sign * 46)
        body = self.rig.pose.bones['ribcage'].matrix.to_3x3() @ self.rest['ribcage'].to_3x3().inverted()
        for sign, s in SIDES:
            def way(v):
                w = body @ Vector((sign * v[0], v[1], v[2]))
                return Vector((sign * w.x, w.y, w.z))

            def feather(angle, up, tilt):
                """The frame of a feather that now points back and `up` degrees up, and at rest stood `angle` round the wing."""
                r = math.radians(up - angle)
                b, u = Vector((-0.2, 1, 0)).normalized(), Vector((-tilt, 0, 1)).normalized()
                return way(b * math.cos(r) + u * math.sin(r)), way(u * math.cos(r) - b * math.sin(r))
            self.lay(wing(s, 0), sign, way((-0.05, 0.75, 0.5)), way((-0.5, -0.4, 1)))
            self.lay(wing(s, 1), sign, way((-0.06, -0.95, -0.3)), way((-0.1, 0.3, -0.95)))
            self.lay(wing(s, 2), sign, *feather(0, 3, 0.1))
            for i, a in enumerate(FAN):
                self.lay(f'fan.{i}.{s}', sign, *feather(a, 2 + a * 0.1, 0.12 + 0.2 * i / 3))
            self.lay(f'arm.1.{s}', sign, *feather(90, 10, 0.6))
            self.lay(f'arm.0.{s}', sign, *feather(90, 5, 1.6))

    def feet_tucked(self, amount=1.0):
        for _, s in SIDES:
            self.move(f'foot_ctl.{s}', (0, 0.034 * amount, 0.036 * amount))
            self.turn(f'foot_ctl.{s}', 'X', 105 * amount)

    def tail(self, spread, lift=0.0):
        self.turn('tail_base', 'X', lift)
        for sign, s in SIDES:
            self.turn(f't_feather.{s}', 'Z', sign * (26 - 38 * spread) if spread < 1 else -sign * 12 * (spread - 1))


def clips(bird):
    """name -> (seconds, loop, [a function that sets the pose, one a frame])"""
    def flap(t):
        w = 2 * math.pi * t
        up = math.cos(w)  # 1 top, -1 bottom
        rising = max(0.0, -math.sin(w))
        bird.clear()
        bird.move('pelvis_control', (0, 0, -0.004 * math.sin(w)))
        bird.turn('pelvis_control', 'X', -6)
        bird.turn('neck', 'X', 5)
        bird.turn('beak.B', 'X', 0)
        bird.feet_tucked()
        bird.tail(0.25)
        bird.wings(raise_=12 + 46 * up, sweep=4 + 16 * rising, twist=14 * math.sin(w), elbow=20 * rising, wrist=46 * rising,
                   tip=20 * math.sin(w) * (1 if math.sin(w) > 0 else 0.9), close=0.28 * rising)

    def glide(t):
        w = 2 * math.pi * t
        bird.clear()
        bird.turn('pelvis_control', 'X', -3)
        bird.turn('neck', 'X', 3)
        bird.feet_tucked()
        bird.tail(0.7)
        bird.wings(raise_=9 + 1.5 * math.sin(w), sweep=8, twist=0, elbow=6, wrist=16, tip=-4 + 2 * math.sin(w + 1), close=0.06)

    def land(t):
        w = 2 * math.pi * t
        up = math.cos(w)
        bird.clear()
        bird.turn('pelvis_control', 'X', -42)
        bird.turn('neck', 'X', 30)
        bird.feet_tucked(0.15)
        bird.tail(1.6, 12)
        bird.wings(raise_=34 + 34 * up, sweep=-6, twist=-24, elbow=0, wrist=10, tip=14 * math.sin(w))

    def upright(lean=-27):
        bird.clear()
        bird.turn('pelvis_control', 'X', lean)
        bird.turn('neck', 'X', 14)
        bird.turn('head', 'X', 10)
        bird.tail(0.0, 16)

    def stand(t):
        w = 2 * math.pi * t
        upright(-27 + 0.8 * math.sin(w))
        bird.fold()

    # A small bird does not turn its head, it snaps it from one place to the next.
    PLACES = [(0, 0), (48, 4), (48, -10), (-30, 0), (-62, 6), (-8, -8)]

    def look(t):
        k = t * len(PLACES)
        i, u = int(k) % len(PLACES), k % 1
        u = min(1.0, u / 0.14)
        u = u * u * (3 - 2 * u)
        a, b = PLACES[i - 1], PLACES[i]
        upright()
        bird.fold()
        bird.turn('head', 'Z', a[0] + (b[0] - a[0]) * u)
        bird.turn('head', 'X', a[1] + (b[1] - a[1]) * u)

    def peck(t):
        u = max(0.0, math.sin(math.pi * min(1.0, t / 0.8))) ** 0.7 if t < 0.8 else 0.0
        jab = 1 + 0.12 * math.sin(2 * math.pi * t * 5) * u
        upright(-27 + 52 * u * jab)
        bird.fold()
        bird.turn('neck', 'X', 34 * u)
        bird.turn('head', 'X', 12 * u)

    def hop(t):
        u = math.sin(math.pi * min(1.0, t / 0.75)) if t < 0.75 else 0.0
        upright(-27 + 10 * u)
        for _, s in SIDES:
            bird.move(f'foot_ctl.{s}', (0, 0.010 * u, 0.006 * u))
        bird.fold()

    def times(f, n, wraps=True):
        return [(lambda t=i / (n if wraps else n - 1): f(t)) for i in range(n)]

    return {
        'fly': (0.2, True, times(flap, 16)),
        'glide': (2.4, True, times(glide, 12)),
        'land': (0.16, True, times(land, 12)),
        'stand': (2.2, True, times(stand, 10)),
        'look': (4.8, True, times(look, 96)),
        'peck': (1.1, True, times(peck, 26)),
        'hop': (0.32, True, times(hop, 12)),
    }
