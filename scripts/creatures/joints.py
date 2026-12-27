"""
Joints the source models lack, put in after posing, for bake.py: a deer's stifle and elbow, a bend
in its long neck and back, a jaw that chews, a tail to lift; ears for fox, wolf and boar; hooves for the boar.

Everything here is in the game's space: metres, +Z ahead, +Y up. A new joint lies still within its
parent in every pose of the file; the game moves it.
"""
import numpy as np


def smooth(a, b, x):
    k = np.clip((x - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def spin(q, v):
    """Turn v by the quaternions q (x y z w)."""
    u, w = q[..., :3], q[..., 3:4]
    t = 2 * np.cross(u, v)
    return v + w * t + np.cross(u, t)


class Joints:
    def __init__(self, names, parents, rest, joint, weight, poses, P):
        self.names, self.parents = list(names), list(parents)
        self.rest = [np.array(r, np.float64) for r in rest]
        self.poses = np.array(poses, np.float64)  # frame, bone, 7
        self.P = P
        self.full = np.zeros((len(P), len(self.names)))
        np.add.at(self.full, (np.arange(len(P))[:, None], joint), weight)

    def at(self, name):
        return self.names.index(name)

    def merge(self, a, b):
        """`a` gives its skin to `b` and goes."""
        i, j = self.at(a), self.at(b)
        self.full[:, j] += self.full[:, i]
        self.full = np.delete(self.full, i, 1)
        self.poses = np.delete(self.poses, i, 1)
        self.parents = [j if p == i else p for p in self.parents]
        del self.names[i], self.parents[i], self.rest[i]
        self.parents = [p - (p > i) for p in self.parents]

    def hang(self, a, b):
        self.parents[self.at(a)] = self.at(b)

    def move(self, name, to):
        """Its pivot elsewhere in the same limb: no pose looks any different."""
        i, to = self.at(name), np.array(to, np.float64)
        r = self.rest[i]
        back = r[3:] * np.array([-1, -1, -1, 1])
        self.poses[:, i, :3] += spin(self.poses[:, i, 3:], np.broadcast_to(spin(back, to - r[:3]), (len(self.poses), 3)))
        r[:3] = to

    def split(self, parent, name, to, share, children=()):
        """A joint in the skin of `parent`: `share` (0..1 per point) of it follows the new one."""
        i = self.at(parent)
        self.names.append(name)
        self.parents.append(i)
        self.rest.append(self.rest[i].copy())
        self.poses = np.concatenate([self.poses, self.poses[:, i:i + 1]], 1)
        moved = self.full[:, i] * np.clip(share, 0, 1)
        self.full[:, i] -= moved
        self.full = np.concatenate([self.full, moved[:, None]], 1)
        for c in children:
            self.hang(c, name)
        self.move(name, to)

    def along(self, a, b):
        """How far each point is from a to b, 0..1 beyond both ends too."""
        a, b = np.array(a), np.array(b)
        return (self.P - a) @ (b - a) / ((b - a) @ (b - a))

    def soften(self, F, keep, times):
        """Each point takes on some of its neighbours' bones: no creases where a leg meets the belly. `keep`: bones whose skin stays as it is."""
        _, place = np.unique(np.round(self.P, 5), axis=0, return_inverse=True)  # points split for the picture are one point
        place = place.reshape(-1)
        n = place.max() + 1
        w = np.zeros((n, self.full.shape[1]))
        count = np.bincount(place, minlength=n)[:, None]
        np.add.at(w, place, self.full)
        w /= count
        f = place[F]
        a = np.concatenate([f[:, 0], f[:, 1], f[:, 2], f[:, 1], f[:, 2], f[:, 0]])
        b = np.concatenate([f[:, 1], f[:, 2], f[:, 0], f[:, 0], f[:, 1], f[:, 2]])
        near = np.maximum(np.bincount(a, minlength=n), 1)[:, None]
        stays = np.clip(w[:, [i for i, name in enumerate(self.names) if keep(name)]].sum(1, keepdims=True) * 3, 0, 1)
        for _ in range(times):
            around = np.zeros_like(w)
            np.add.at(around, a, w[b])
            w += (around / near - w) * 0.6 * (1 - stays)
        self.full = w[place]

    def trunk(self, legs, spine, even=False):
        """The belly and the breast hang on the back, not on the legs: a leg that folds would pull them up like an empty bag.
        `legs`: (upper bone, lower bone, all its bones, way, belly): way +1 behind (the trunk lies ahead of it), -1 in front,
        and how low the trunk hangs there (m). `spine`: bones of the back from the rump on; `even`: their own borders are
        hard and are laid anew."""
        x, y, z = np.abs(self.P[:, 0]), self.P[:, 1], self.P[:, 2]
        at = [self.at(b) for b in spine]
        where = np.array([self.rest[i][2] for i in at])
        # Each bone of the back holds the skin from its own joint to the next: full in the middle of that.
        mids = np.append((where[:-1] + where[1:]) / 2, where[-1] + 0.05)
        share = np.stack([np.interp(z, mids, np.eye(len(at))[k]) for k in range(len(at))], 1)
        if even:
            held = self.full[:, at].sum(1, keepdims=True)
            self.full[:, at] = held * share
        for upper, lower, bones, way, low in legs:
            a, b = self.rest[self.at(upper)][:3], self.rest[self.at(lower)][:3]
            h = a[1]
            # The front edge of the thigh (the back edge of the upper arm): beyond it is flank.
            edge = np.interp(y, [b[1], a[1]], [b[2] + way * 0.085 * h, a[2] + way * 0.10 * h])
            own = smooth(0.07 * h, -0.05 * h, (z - edge) * way) * smooth(0.25, 0.75, x / np.abs(b[0]))
            own = np.maximum(own, smooth(low - 0.005 * h, low - 0.05 * h, y))  # below the belly there is only leg
            for i in (self.at(n) for n in bones):
                gone = self.full[:, i] * (1 - own)
                self.full[:, i] -= gone
                self.full[:, at] += gone[:, None] * share

    def ordered(self):
        """Parents before children (as the game turns them), and the four strongest bones of each point."""
        order, left = [], list(range(len(self.names)))
        while left:
            for i in left[:]:
                if self.parents[i] < 0 or self.parents[i] in order:
                    order.append(i)
                    left.remove(i)
        self.full = self.full[:, order]
        new = {o: n for n, o in enumerate(order)}
        joint = np.argsort(-self.full, 1, kind='stable')[:, :4]
        weight = np.take_along_axis(self.full, joint, 1)
        joint = np.where(weight > 1e-4, joint, 0)
        weight = weight / weight.sum(1, keepdims=True)
        return ([self.names[o] for o in order], [new.get(self.parents[o], -1) for o in order],
                [self.rest[o] for o in order], joint, weight.astype(np.float32), self.poses[:, order].astype(np.float32))


def deer(j, big):
    """`big`: the stag; he stands further back in his file than the doe."""
    P, y, z = j.P, j.P[:, 1], j.P[:, 2]
    if not big:  # the handles of its rig had taken hold of the skin
        for a, b in (('IK-Backleg_L', 'Backleg_L.002'), ('IK-Backleg_R', 'Backleg_R.002'), ('IK-Frontleg_L', 'Frontleg_L.002'),
                     ('IK-Frontleg_R', 'Frontleg_R.002'), ('IK-Head', 'Head'), ('IK-Hip', 'Hip'), ('IK-Backbone', 'Backbone.001')):
            j.merge(a, b)
    hip, stifle, hock = ((0.15, 1.01, -0.60), (0.17, 0.77, -0.47), (0.15, 0.53, -0.80)) if big else ((0.12, 0.93, -0.46), (0.145, 0.71, -0.33), (0.15, 0.46, -0.60))
    top, elbow, knee = ((0.15, 0.93, 0.22), (0.15, 0.68, 0.17), (0.13, 0.45, 0.28)) if big else ((0.12, 0.92, 0.18), (0.11, 0.67, 0.13), (0.09, 0.45, 0.22))
    for s, k in (('L', 1), ('R', -1)):
        m = np.array([k, 1, 1])
        j.move(f'Backleg_{s}', np.array(hip) * m)
        j.split(f'Backleg_{s}', f'Stifle_{s}', np.array(stifle) * m, smooth(0.30, 0.66, j.along(np.array(hip) * m, np.array(hock) * m)), [f'Backleg_{s}.001'])
        j.move(f'Frontleg_{s}', np.array(top) * m)
        j.split(f'Frontleg_{s}', f'Elbow_{s}', np.array(elbow) * m, smooth(0.36, 0.64, j.along(np.array(top) * m, np.array(knee) * m)), [f'Frontleg_{s}.001'])
    a, b = j.rest[j.at('Backbone.002')][:3], j.rest[j.at('Head')][:3]
    j.split('Backbone.002', 'Neck', a + (b - a) * 0.5, smooth(0.25, 0.75, j.along(a, b)), ['Head'])
    a, b = j.rest[j.at('Backbone')][:3], j.rest[j.at('Backbone.001')][:3]
    j.split('Backbone', 'Loin', a + (b - a) * 0.5, smooth(0.2, 0.8, j.along(a, b)), ['Backbone.001'])
    if big:
        j.split('Hip', 'Tail', (0, 1.12, -0.86), smooth(0.865, 0.90, -z) * (y > 0.9))
    else:
        j.split('Hip', 'Tail', (0, 1.12, -0.61), np.where(y > 1.07, smooth(0.60, 0.65, -z), smooth(0.642, 0.662, -z)) * (y > 0.85) * (np.abs(P[:, 0]) < 0.06))
        # The mouth is a real gap: what lies under it is jaw, and behind its corner the cheek stretches.
        gap = 0.003 + 0.05 * (1 - smooth(0.76, 0.875, z))
        j.split('Head', 'Jaw', (0, 1.32, 0.72), smooth(-gap, gap * 0.4, 1.2705 - y) * smooth(0.74, 0.86, z))


def ears(j, head, share):
    """Two ears out of the head, each turning about the middle of its own root."""
    for s, m in (('L', 1), ('R', -1)):
        mine = np.where(j.P[:, 0] * m > 0, share, 0)
        root = np.clip(1 - np.abs(mine - 0.4) / 0.35, 0, 1) * (j.full[:, j.at(head)] > 0.5)
        at = (j.P * root[:, None]).sum(0) / root.sum()
        j.split(head, f'Ear_{s}', at, mine)


def canine(j, fox):
    x, y, z = np.abs(j.P[:, 0]), j.P[:, 1], j.P[:, 2]
    # Above a slanting line from the crown to the cheek, and no further forward or back than the root of the ear.
    line, soft, near, far = (y - (0.590 - 0.5 * x), 0.018, 0.382, 0.428) if fox else (y - (1.004 - 0.6 * x), 0.028, 0.470, 0.545)
    ears(j, 'b_Head', smooth(0, soft, line) * smooth(near - 0.016, near + 0.004, z) * np.maximum(smooth(far, far - 0.012, z), smooth(2 * soft, 3 * soft, line)) * (x > 0.012))


def boar(j):
    x, y, z = np.abs(j.P[:, 0]), j.P[:, 1], j.P[:, 2]
    for a in ('body_L', 'body_R', 'tail'):  # its hips were no bone of the skin: these hung on nothing
        j.hang(a, 'body')
    ears(j, 'head', smooth(0.150, 0.172, x) * smooth(0.53, 0.56, y) * smooth(0.385, 0.41, z))
    for leg in ('body.001_L', 'body.001_R', 'body_L', 'body_R'):
        low = f'{leg}.002'
        at = j.rest[j.at(low)][:3]
        near = (j.full[:, j.at(low)] > 0.5) & (y < 0.09) & (y > 0.05)
        to = j.P[near].mean(0)
        j.split(low, f'{leg}.hoof', to, 1 - smooth(0.05, 0.10, y))


def named(*names):
    """The bones of a leg by side (0, 1) and number from the top."""
    return lambda side, k: names[k].replace('?', 'LR'[side])


HIND, FORE = named('Backleg_?', 'Stifle_?', 'Backleg_?.001'), named('Frontleg_?', 'Elbow_?', 'Frontleg_?.001')
BACK = ['Hip', 'Backbone', 'Loin', 'Backbone.001', 'Backbone.002']
# Whose trunk needs it: the legs (names, way, height of the belly there), and the bones of the back.
TRUNKS = {
    'doe': ([(HIND, 1, 0.65), (FORE, -1, 0.69)], BACK),
    'stag': ([(HIND, 1, 0.64), (FORE, -1, 0.69)], BACK),
    'boar': ([(named('body_?.001', 'body_?.003', 'body_?.002'), 1, 0.31), (named('body.001_?.001', 'body.001_?.003', 'body.001_?.002'), -1, 0.355)], ['body', 'body.001', 'body.002'], True),
}


def add(kind, F, *skeleton):
    j = Joints(*skeleton)
    if kind in ('doe', 'stag'):
        deer(j, kind == 'stag')
    elif kind in ('fox', 'wolf'):
        canine(j, kind == 'fox')
    elif kind == 'boar':
        boar(j)
    keep = lambda n: any(k in n for k in ('ead', 'Jaw', 'Eye', 'Ear', 'nose', 'hoof', '02', '03', 'ail') if not (k in ('02', '03') and ('Spine' in n or 'Leg' in n or 'body' in n))) or n.endswith('leg_L.002') or n.endswith('leg_R.002')
    j.soften(F, keep, 7 if kind in ('fox', 'wolf') else 5)
    if kind in TRUNKS:  # after the smoothing, which spreads the hold of the legs; then a little of it over the new borders
        legs, *back = TRUNKS[kind]
        j.trunk([(f(s, 0), f(s, 1), [f(s, k) for k in range(3)], way, low) for f, way, low in legs for s in (0, 1)], *back)
        j.soften(F, keep, 3)
    return j.ordered()
