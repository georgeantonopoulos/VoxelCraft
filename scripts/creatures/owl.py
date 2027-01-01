"""Makes the tawny owl from nothing: body, head with its face, every flight feather on a bone of its own, plumage and poses.
Needs numpy, ffmpeg and cwebp.   python3 scripts/creatures/owl.py src/assets/creatures
The game's space: it looks along +Z, up is +Y, its left is +X. Metres. Feathers are drawn lying along +X with their upper
side to +Y, all at the origin: only the poses say where they sit.
"""
import json, struct, subprocess, sys
import numpy as np

ROOT = sys.argv[1]
SIDE = 1024
rand = np.random.default_rng(11)


def ramp(x, a, b):
    k = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def unit(v): v = np.asarray(v, float); return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def about(axis, degrees):
    x, y, z = unit(axis); a = np.radians(degrees); K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K


# --- the body: rings from tail to crown --------------------------------------
#             height  half width  front   back
RINGS = np.array([
    [0.040, 0.004, 0.004, 0.004], [0.050, 0.034, 0.034, 0.034], [0.070, 0.058, 0.060, 0.050], [0.100, 0.076, 0.078, 0.062], [0.140, 0.087, 0.090, 0.070],
    [0.180, 0.090, 0.090, 0.073], [0.220, 0.089, 0.083, 0.074], [0.250, 0.086, 0.075, 0.073], [0.275, 0.086, 0.069, 0.074], [0.305, 0.088, 0.066, 0.077],
    [0.335, 0.090, 0.064, 0.079], [0.360, 0.083, 0.058, 0.073], [0.382, 0.066, 0.047, 0.058], [0.398, 0.040, 0.030, 0.036], [0.405, 0.004, 0.004, 0.004]])
NECK, EYE = 0.262, np.array([0.0305, 0.330])


def ring(v):
    """Height, half width, front and back at a place 0..1 along the body, smooth between the rings above."""
    f = np.clip(v, 0, 1) * (len(RINGS) - 1); i = np.clip(np.floor(f).astype(int), 0, len(RINGS) - 2); t = (f - i)[..., None]
    p = lambda k: RINGS[np.clip(k, 0, len(RINGS) - 1)]
    a, b, c, d = p(i - 1), p(i), p(i + 1), p(i + 2)
    out = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3)
    out[..., 1:] = np.maximum(out[..., 1:], 0.0005)
    return np.moveaxis(out, -1, 0)


def skin_at(u, v):
    """A place on the body: u round it (0 = back, 0.5 = front), v from the tail to the crown."""
    y, wide, front, back = ring(v); a = u * 2 * np.pi
    s, c = np.sin(a), -np.cos(a)  # c: +1 in front
    face = ramp(y, 0.27, 0.30) * (1 - ramp(y, 0.375, 0.40))
    flat = 1 - 0.36 * face * ramp(c, 0, 0.5)
    x = wide * np.sign(s) * np.abs(s) ** flat
    z = np.where(c > 0, front, back) * np.sign(c) * np.abs(c) ** flat
    # Two shallow dishes round the eyes, a rim about them, a ridge between.
    d = np.hypot(np.abs(x) - EYE[0], (y - EYE[1]) * 0.95); fore = ramp(c, 0.1, 0.4) * face
    z = z + fore * (0.006 * np.exp(-((d - 0.043) / 0.010) ** 2) - 0.010 * np.exp(-(d / 0.022) ** 2) + 0.006 * np.exp(-(x / 0.008) ** 2) * (1 - ramp(y, 0.34, 0.37)))
    return np.stack([x, y, z], -1)


class Mesh:
    def __init__(self): self.P, self.N, self.F, self.UV, self.C, self.J, self.W, self.T, self.n = [], [], [], [], [], [], [], [], 0

    def add(self, P, N, tris, uv, joint, weight, coat=(0, 0.3, 0), flow=(0, 0, 0), sky=1.0):
        k = len(P); J, W = np.zeros((k, 4), int), np.zeros((k, 4))
        joint, weight = np.asarray(joint), np.asarray(weight, float)
        J[:, :joint.shape[-1]] = joint; W[:, :weight.shape[-1]] = weight
        self.P.append(P); self.N.append(N); self.UV.append(uv); self.J.append(J); self.W.append(W)
        self.C.append(np.broadcast_to(np.asarray(coat, float), (k, 3))); self.F.append(np.column_stack([np.broadcast_to(np.asarray(flow, float), (k, 3)), np.broadcast_to(sky, k)]))
        self.T.append(np.asarray(tris) + self.n); self.n += k


def grid(rows, cols, turned=False):
    a = (np.arange(rows - 1)[:, None] * cols + np.arange(cols - 1)).ravel(); t = np.concatenate([np.stack([a, a + cols, a + 1], 1), np.stack([a + 1, a + cols, a + cols + 1], 1)])
    return t[:, ::-1] if turned else t


def facing(P, tris):
    N = np.zeros_like(P); f = np.cross(P[tris[:, 1]] - P[tris[:, 0]], P[tris[:, 2]] - P[tris[:, 0]])
    for i in range(3): np.add.at(N, tris[:, i], f)
    return unit(N)


# --- bones --------------------------------------------------------------------
PRIMARIES, SECONDARIES, TAIL = 9, 9, 9
bones, number = [], {}
def bone(name, parent=None, at=(0, 0, 0)): number[name] = len(bones); bones.append(dict(name=name, parent=-1 if parent is None else number[parent], rest=[*map(float, at), 0.0, 0.0, 0.0, 1.0])); return number[name]
SURFACE = lambda x, y: skin_front(x, y)
def skin_front(x, y):
    u, v = np.meshgrid(np.linspace(0.25, 0.75, 400), np.linspace(0.5, 1, 400)); p = skin_at(u, v)
    return p[np.unravel_index(np.argmin(np.hypot(p[..., 0] - x, p[..., 1] - y)), u.shape)][2]
bone('body'); bone('head', 'body', (0, NECK, 0)); bone('beak.T', 'head', (0, 0.312, 0.082))
eye_z = skin_front(*EYE) - 0.0035
for s, k in (('L', 1), ('R', -1)): bone(f'lid.{s}', 'head', (k * EYE[0], EYE[1], eye_z))
for s in 'LR':
    bone(f'leg.{s}', 'body', (0.034 if s == 'L' else -0.034, 0.075, 0.012)); bone(f'foot.{s}', f'leg.{s}', (0.034 if s == 'L' else -0.034, 0.012, 0.014))
for s in 'LR':
    for n, p in (('upper', 'body'), ('fore', f'upper.{s}'), ('hand', f'fore.{s}')): bone(f'{n}.{s}', p)
    for i in range(SECONDARIES): bone(f'sec{i}.{s}', f'fore.{s}')
    for i in range(PRIMARIES): bone(f'prim{i}.{s}', f'hand.{s}')
for i in range(TAIL): bone(f'tail{i}', 'body')

# --- where things lie on the picture: x, y, width, height in shares of it (y down) ------------------------------
BODY = (0.0, 0.0, 1.0, 0.56)
FEATHER = {'prim': (0.0, 0.57, 0.5, 0.085), 'sec': (0.0, 0.665, 0.5, 0.085), 'tail': (0.0, 0.76, 0.5, 0.085), 'covert': (0.0, 0.855, 0.32, 0.075), 'small': (0.34, 0.855, 0.16, 0.075),
           'primU': (0.5, 0.57, 0.5, 0.085), 'secU': (0.5, 0.665, 0.5, 0.085), 'tailU': (0.5, 0.76, 0.5, 0.085)}
PLAIN = {'eye': (0.02, 0.96), 'beak': (0.18, 0.96), 'toe': (0.26, 0.96), 'claw': (0.34, 0.96), 'arm': (0.42, 0.96)}
# What wears a short coat needs room of its own: hairs are sown by the place on the picture.
ROOM = {'leg': (0.52, 0.862, 0.22, 0.066), 'lid': (0.76, 0.862, 0.045, 0.045)}
m = Mesh()

# Body and head, one skin.
rows, cols = 76, 81
V, U = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 1, cols), indexing='ij')
P = skin_at(U.ravel(), V.ravel()); tris = grid(rows, cols)
N = facing(P, tris)
seam = np.arange(rows) * cols; both = unit(N[seam] + N[seam + cols - 1]); N[seam] = both; N[seam + cols - 1] = both
if (N * (P - [0, 0.2, 0])).sum(1).mean() < 0: tris = tris[:, ::-1]; N = -N
head = ramp(P[:, 1], 0.215, 0.292); front = ramp(P[:, 2], 0.0, 0.04)
d = np.hypot(np.abs(P[:, 0]) - EYE[0], P[:, 1] - EYE[1]); infront = ramp(P[:, 2], 0.03, 0.05)
disc = infront * (1 - ramp(d, 0.034, 0.046)) * ramp(P[:, 1], 0.27, 0.285)
long = 0.0085 + 0.004 * ramp(P[:, 1], 0.09, 0.15) * (1 - ramp(P[:, 1], 0.24, 0.27)) * front
long = long * (1 - 0.72 * disc) * (1 - infront * (1 - ramp(d, 0.014, 0.022)))
down = np.tile([0.0, -1.0, 0.0], (len(P), 1)); away = np.column_stack([np.sign(P[:, 0]) * (np.abs(P[:, 0]) - EYE[0]), P[:, 1] - EYE[1], np.zeros(len(P))])
flow = unit(down * (1 - disc)[:, None] + unit(away) * disc[:, None]); flow = unit(flow - N * (flow * N).sum(1, keepdims=True)) * 0.9
sky = 0.72 + 0.28 * ramp(P[:, 1], 0.05, 0.2) - 0.16 * np.exp(-((P[:, 1] - 0.262) / 0.016) ** 2) * front
uv = np.column_stack([BODY[0] + U.ravel() * BODY[2], BODY[1] + V.ravel() * BODY[3]])
m.add(P, N, tris, uv, np.tile([number['body'], number['head']], (len(P), 1)), np.column_stack([1 - head, head]), np.column_stack([long, np.full(len(P), 0.62), np.zeros(len(P))]), flow, sky)


def spot(name, n, across=1):
    if name in ROOM: x, y, w, t = ROOM[name]; k = np.arange(n); return np.column_stack([x + w * (k % across) / max(1, across - 1), y + t * (k // across) / max(1, n // across - 1)])
    x, y = PLAIN[name]; return np.tile([x, y], (n, 1))


def ball(at, r, name, joint, kind, lat=12, lon=18, cut=None, coat=0.0):
    """`cut`: only the half in front of it (a lid)."""
    a, b = np.meshgrid(np.linspace(0, np.pi * (cut or 1), lat), np.linspace(0, 2 * np.pi, lon), indexing='ij')
    n = np.stack([np.sin(a) * np.cos(b), np.sin(a) * np.sin(b), np.cos(a)], -1).reshape(-1, 3)
    t = grid(lat, lon); p = n * r + at
    if (facing(p, t) * n).sum() < 0: t = t[:, ::-1]
    m.add(p, n, t, spot(name, len(p), lon), np.full((len(p), 1), number[joint]), np.ones((len(p), 1)), (coat, 0.62 if coat else 0.3, kind), (0, -0.8, 0))


def tube(points, radii, name, joint, kind=2, sides=8, coat=0.0, sky=0.85):
    points = np.asarray(points, float); along = unit(np.gradient(points, axis=0)); side = unit(np.cross(along, [0.31, 0.2, 0.93])); up = np.cross(side, along)
    a = np.linspace(0, 2 * np.pi, sides + 1); n = (side[:, None] * np.cos(a)[None, :, None] + up[:, None] * np.sin(a)[None, :, None])
    p = (points[:, None] + n * np.asarray(radii)[:, None, None]).reshape(-1, 3); n = n.reshape(-1, 3); t = grid(len(points), sides + 1)
    if (facing(p, t) * n).sum() < 0: t = t[:, ::-1]
    m.add(p, n, t, spot(name, len(p), sides + 1), np.full((len(p), 1), number[joint]), np.ones((len(p), 1)), (coat, 0.6 if coat > 0.003 else 0.05, kind), np.repeat(along * 0.8, sides + 1, 0), sky)


for s, k in (('L', 1), ('R', -1)):
    c = np.array([k * EYE[0], EYE[1], eye_z])
    ball(c, 0.0146, 'eye', 'head', 1)
    ball(c, 0.0151, 'lid', f'lid.{s}', 0, cut=0.5, coat=0.0012)
u = np.linspace(0, 1, 9); bz = skin_front(0, 0.316)
tube(np.column_stack([u * 0, 0.324 - 0.004 * u - 0.024 * u ** 2, bz - 0.006 + 0.020 * np.sin(u * 2.2)]), 0.0068 * (1 - u ** 1.6) + 0.0004, 'beak', 'beak.T', 2, 10)
for s, k in (('L', 1), ('R', -1)):
    x = k * 0.034
    tube([[x, 0.085, 0.010], [x, 0.06, 0.012], [x, 0.035, 0.014], [x, 0.014, 0.014], [x, 0.008, 0.014]], [0.024, 0.022, 0.016, 0.012, 0.004], 'leg', f'leg.{s}', 0, 12, 0.009)
    for a, l in ((-24, 0.030), (4, 0.034), (32, 0.029), (178, 0.022)):
        r = np.radians(a * k); w = np.array([np.sin(r), 0, np.cos(r)]); at = np.array([x, 0, 0.014]); bend = np.array([0, 0.006, 0.010, 0.006])
        tube(at + w * l * np.array([0, 0.4, 0.75, 1.0])[:, None] + [0, 1, 0] * bend[:, None], [0.0065, 0.0062, 0.0056, 0.004], 'toe', f'foot.{s}', 0, 8, 0.0014)
        q = np.linspace(0, 1, 5)[:, None]
        tube(at + w * (l + 0.013 * np.sin(q * 1.5)) + [0, 1, 0] * (0.006 - 0.013 * q ** 2), 0.0028 * (1 - q[:, 0]) + 0.0002, 'claw', f'foot.{s}', 2, 6)


def feather(name, joint, long, wide, start=0.0, lift=0.0, lean=0.0, camber=0.16, droop=0.03, under=None, put=None):
    """A feather with both its sides. `lean` sets the quill off the middle, toward the front of the wing; that is -Z on the left wing."""
    n, k = 11, 5
    a, b = np.meshgrid(np.linspace(0, 1, n), np.linspace(-1, 1, k), indexing='ij')
    half = wide / 2 * (0.42 + 0.58 * ramp(a, 0, 0.3)) * np.sqrt(np.clip(1 - np.clip((a - 0.80) / 0.202, 0, 1) ** 2.2, 0, 1))
    z = half * (b + lean * (1 - np.abs(b)))
    x = start + long * a - 0.10 * wide * np.abs(b) ** 2 * ramp(a, 0.6, 1)
    y = lift - camber * wide * b ** 2 * (0.5 + 0.5 * a) - droop * long * a ** 2
    p = np.stack([x, y, z], -1).reshape(-1, 3); t = grid(n, k)
    nrm = facing(p, t)
    if nrm[:, 1].mean() < 0: t = t[:, ::-1]; nrm = -nrm
    if put: p = put[0] + p @ put[1].T; nrm = nrm @ put[1].T  # one that sits on the skin itself
    for flip, tile in ((False, name), (True, under or name)):
        X, Y, w, h = FEATHER[tile]
        uv = np.column_stack([X + (0.01 + 0.98 * a.ravel()) * w, Y + (0.5 + 0.47 * b.ravel()) * h])
        m.add(p - (nrm * 0.0006 if flip else 0), -nrm if flip else nrm, t[:, ::-1] if flip else t, uv, np.full((len(p), 1), number[joint]), np.ones((len(p), 1)), (0, 0.3, 0), (0, 0, 0), 0.82 if flip else 1.0)


UPPER, FORE, HAND = 0.085, 0.120, 0.080
PLONG = [0.150, 0.170, 0.186, 0.198, 0.206, 0.208, 0.202, 0.188, 0.164]  # from the wrist outwards
SLONG = [0.118, 0.130, 0.138, 0.144, 0.146, 0.147, 0.147, 0.148, 0.149]  # from the body to the wrist
for s, k in (('L', 1), ('R', -1)):
    for i in range(PRIMARIES):
        feather('prim', f'prim{i}.{s}', PLONG[i], 0.043 - 0.0012 * i, 0, 0.0006 * i, 0.25 * k, under='primU')
        feather('covert', f'prim{i}.{s}', 0.078, 0.036, -0.004, 0.0035 + 0.0004 * i)
        feather('small', f'prim{i}.{s}', 0.042, 0.032, -0.008, 0.0062 + 0.0004 * i)
    for i in range(SECONDARIES):
        feather('sec', f'sec{i}.{s}', SLONG[i], 0.046, 0, 0.0005 * i, 0.12 * k, under='secU')
        feather('covert', f'sec{i}.{s}', 0.084, 0.040, -0.004, 0.0040 + 0.0004 * i)
        feather('small', f'sec{i}.{s}', 0.046, 0.036, -0.010, 0.0072 + 0.0004 * i)
    # The arm itself, feathered short: along +X from its joint.
    for n, l, r in (('upper', UPPER, 0.013), ('fore', FORE, 0.011), ('hand', HAND, 0.0085)):
        q = np.linspace(-0.05, 1.05, 7); tube(np.column_stack([q * l, q * 0, q * 0 + 0.0]), r * np.array([0.5, 1, 1, 0.97, 0.94, 0.85, 0.4]), 'arm', f'{n}.{s}', 0, 10, 0.006)
for i in range(TAIL): feather('tail', f'tail{i}', 0.150 - 0.0016 * (i - 4) ** 2, 0.036, 0, -0.0005 * abs(i - 4), under='tailU')

# The shoulders: feathers of the back that lie over the roots of the shut wing. They belong to the body.
def on_skin(turn, y, out):
    """A place on the skin, `turn` degrees round from the back (+ to its left), and which way is out there."""
    v = np.linspace(0, 1, 400); v = v[np.argmin(np.abs(ring(v)[0] - y))]; u = (turn / 360) % 1
    p, q, r = skin_at(np.array([u, u + 0.004, u]), np.array([v, v, v + 0.004])); n = unit(np.cross(q - p, r - p))
    if np.dot(n, p - [0, y, 0]) < 0: n = -n
    return p + n * out, n


def frame(along, up):
    a = unit(along); u = unit(np.asarray(up, float) - a * np.dot(a, up)); return np.stack([a, u, np.cross(a, u)], 1)


for r_, (top, low, count, long, out) in enumerate(((0.198, 0.150, 9, 0.066, 0.0235), (0.222, 0.176, 9, 0.060, 0.0225), (0.244, 0.202, 8, 0.054, 0.0190), (0.262, 0.224, 7, 0.048, 0.0140))):
    for k in (1, -1):
        for i in range(count):
            q = (i + 0.5 * (r_ % 2)) / (count - 0.5); turn = 12 + 100 * q + rand.normal(0, 2.6); fall = 0.010 * np.sin(q * np.pi)
            p, n = on_skin(k * turn, top - fall + rand.normal(0, 0.002), 0.004); e, _ = on_skin(k * (turn * 0.93), low - fall, out)
            feather('covert' if (i + r_) % 3 == 0 else 'small', 'body', long, 0.036, 0, 0.0002 * i, put=(p, frame(e - p, n)))

# --- poses --------------------------------------------------------------------
def quat(R):
    w = np.sqrt(max(0, 1 + R[0, 0] + R[1, 1] + R[2, 2])) / 2
    if w > 1e-3: return np.array([(R[2, 1] - R[1, 2]) / (4 * w), (R[0, 2] - R[2, 0]) / (4 * w), (R[1, 0] - R[0, 1]) / (4 * w), w])
    e, v = np.linalg.eigh((R + R.T) / 2); return np.append(v[:, 2], 0)


class Stance:
    def __init__(self, lean, hip=(0, 0.1, 0), rise=0.0, look=0.0):
        """`lean`: degrees forward from upright (90 flies level). `look`: how far down the head looks."""
        self.at = {}; self.R = about([1, 0, 0], lean); self.hip = np.array(hip, float); self.rise = np.array([0, rise, 0])
        self.at['body'] = (self.hip + self.rise - self.R @ self.hip, self.R)
        self.H = about([1, 0, 0], look); neck = self.place([0, NECK, 0.0]); self.at['head'] = (neck, self.H)
        for n in ('beak.T', 'lid.L', 'lid.R'): self.at[n] = (neck + self.H @ (np.array(bones[number[n]]['rest'][:3]) - [0, NECK, 0]), self.H)

    def place(self, p): return self.hip + self.rise + self.R @ (np.asarray(p, float) - self.hip)

    def feet(self, tuck):
        for s in 'LR':
            r = np.array(bones[number[f'leg.{s}']]['rest'][:3]); f = np.array(bones[number[f'foot.{s}']]['rest'][:3])
            if tuck == 0: self.at[f'leg.{s}'] = (r, np.eye(3)); self.at[f'foot.{s}'] = (f, np.eye(3)); continue
            R = self.R @ about([1, 0, 0], -78 * tuck + 0); at = self.place(r)
            self.at[f'leg.{s}'] = (at, R); self.at[f'foot.{s}'] = (at + R @ (f - r), R @ about([1, 0, 0], 60 * tuck))

    def tail(self, spread, lift=0.0):
        root = self.place([0, 0.085, -0.045]); down, back = self.R @ [0, -1, 0], self.R @ [0, 0, -1]
        R = about([1, 0, 0], lift); down, back = R @ down, R @ back
        for i in range(TAIL):
            a = np.radians((i - 4) * spread); side = np.array([1.0, 0, 0])
            along = down * np.cos(a) + side * np.sin(a) + back * 0.10
            self.at[f'tail{i}'] = (root + side * (i - 4) * 0.0035 - back * 0.0012 * abs(i - 4), frame(along, back + side * 0.05 * (i - 4)))

    def wings(self, raise_, sweep, twist, elbow, wrist, tip, close=0.0, pitch=0.0):
        """As in bird_rig.py: up from level, back from straight out, leading edge down, folding at elbow and wrist, tip bent up."""
        for s, k in (('L', 1), ('R', -1)):
            mirror = np.diag([k, 1, 1.0]); tilt = about([1, 0, 0], pitch)
            def F(up, back, tw=twist):  # along the wing, its upper side, front to back
                M = tilt @ about([0, 0, 1], up) @ about([0, 1, 0], back) @ about([1, 0, 0], tw)
                return M @ [1, 0, 0], M @ [0, 1, 0], M @ [0, 0, -1]
            def lay(name, at, along, up): self.at[name] = (mirror @ at, frame(mirror @ along, mirror @ up))
            at = mirror @ self.place([k * 0.052, 0.236, -0.030])
            a, u, _ = F(raise_, sweep); lay(f'upper.{s}', at, a, u); at = at + a * UPPER
            a, u, b = F(raise_, sweep - elbow); lay(f'fore.{s}', at, a, u)
            for i in range(SECONDARIES):
                q = i / (SECONDARIES - 1); r = np.radians(97 - 10 * q); w = a * np.cos(r) + b * np.sin(r)
                lay(f'sec{i}.{s}', at + a * FORE * (-0.42 + 1.40 * q) + b * 0.004, w, u)
            at = at + a * FORE
            a, u, b = F(raise_ + tip, sweep - elbow + wrist); lay(f'hand.{s}', at, a, u)
            for i in range(PRIMARIES):
                q = i / (PRIMARIES - 1); r = np.radians((84 - 72 * q) * (1 - close) + 90 * close); w = a * np.cos(r) + b * np.sin(r)
                lay(f'prim{i}.{s}', at + a * HAND * (0.05 + 0.95 * q) + b * 0.003, w, u + a * -0.10 * q)

    def fold(self, puff=0.0):
        """Shut along the flanks: the arm hidden under the breast's side, secondaries over the primaries, tips to the tail."""
        for s, k in (('L', 1), ('R', -1)):
            on = lambda turn, y, out: on_skin(k * turn, y, out)
            for n, (a, y0, b, y1) in {'upper': (92, 0.235, 78, 0.17), 'fore': (92, 0.21, 78, 0.12), 'hand': (90, 0.19, 78, 0.12)}.items():
                p, _ = on(a, y0 - 0.02, -0.030); q, _ = on(b, y1 - 0.02, -0.030); self.at[f'{n}.{s}'] = (self.place(p), self.R @ frame(q - p, [k, 0, 0]))
            for i in range(SECONDARIES):
                q = i / (SECONDARIES - 1); p, n = on(30 + 74 * q, 0.206 - 0.012 * q * q, 0.0035 + 0.0008 * i)
                e, _ = on(20 + 58 * q, 0.088 + 0.012 * q, 0.0125 + 0.0008 * i + puff)
                self.at[f'sec{i}.{s}'] = (self.place(p), self.R @ frame(e - p, n))
            for i in range(PRIMARIES):
                q = i / (PRIMARIES - 1); p, n = on(98 - 28 * q, 0.186 - 0.010 * q, 0.0015)
                e, _ = on(44 - 20 * q, 0.072, 0.0100 - 0.0006 * i + puff)
                self.at[f'prim{i}.{s}'] = (self.place(p), self.R @ frame(e - p, n))

    def row(self): return np.concatenate([np.append(self.at[b['name']][0], quat(self.at[b['name']][1])) for b in bones])


def perch(t):
    w = 2 * np.pi * t; b = np.sin(w)
    s = Stance(9 + 0.5 * b, (0, 0.05, 0), 0.0, 2 + 0.4 * b); s.feet(0); s.tail(1.4); s.fold(0.0009 * b); return s


def fly(t):
    """Slow and deep, with a quick upstroke of half shut wings. No sound."""
    w = 2 * np.pi * t; up = np.cos(w); rising = max(0.0, -np.sin(w))
    s = Stance(80, (0, 0.17, 0), -0.05 - 0.012 * np.sin(w), 10); s.feet(1); s.tail(5, 4)
    s.wings(10 + 38 * up, 2 + 14 * rising, 12 * np.sin(w), 16 * rising + 4, 30 * rising + 10, -16 * np.sin(w), 0.20 * rising); return s


def glide(t):
    w = 2 * np.pi * t
    s = Stance(84, (0, 0.17, 0), -0.05, 8); s.feet(1); s.tail(8, 2)
    s.wings(5 + 1.5 * np.sin(w), 1, 0, 5, 12, 5 + 1.5 * np.sin(w + 1), 0.0); return s


def land(t):
    w = 2 * np.pi * t
    s = Stance(36, (0, 0.13, 0), -0.01, 4); s.feet(0.25); s.tail(14, -20)
    s.wings(30 + 24 * np.cos(w), -8, 8 * np.sin(w), 2, 8, -10 * np.sin(w), 0.0, -46); return s


def stretch(t):
    """One wing after the other is what they do; here both are lifted over the back and laid down again."""
    k = np.sin(np.pi * t) ** 1.5; s = Stance(9 + 26 * k, (0, 0.05, 0), 0.0, 2 + 8 * k); s.feet(0); s.tail(1.4 + 7 * k); s.fold()
    shut = dict(s.at); s.wings(62, 30, 0, 26, 52, 0, 0.35); wide = dict(s.at)
    q = ramp(k, 0.0, 0.75)
    for n, (p, R) in shut.items():
        if n.split('.')[0].rstrip('0123456789') not in ('upper', 'fore', 'hand', 'sec', 'prim'): continue
        a, b = quat(R), quat(wide[n][1]); b = b * (1 if a @ b >= 0 else -1); x, y, z, w = unit(a * (1 - q) + b * q)
        s.at[n] = (p * (1 - q) + wide[n][0] * q, np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]))
    return s


clips, poses, first = {}, [], 0
for name, f, n, seconds in (('perch', perch, 12, 3.4), ('fly', fly, 18, 0.36), ('glide', glide, 12, 2.6), ('land', land, 12, 0.24), ('stretch', stretch, 30, 3.2)):
    poses += [f(i / n).row() for i in range(n)]; clips[name] = dict(first=first, count=n, seconds=seconds, stride=0.0, loop=True); first += n

# --- write the body ----------------------------------------------------------
P, N, F, UV, C, J, W, tri = (np.concatenate(v) for v in (m.P, m.N, m.F, m.UV, m.C, m.J, m.W, m.T))
W = np.round(W / W.sum(1, keepdims=True) * 255).astype(int); W[:, 0] += 255 - W.sum(1)
UV = np.column_stack([UV[:, 0], 1 - UV[:, 1]])
i8 = lambda v: np.round(np.clip(v, -1, 1) * 127).astype(np.int8)
A = dict(position=P.astype(np.float32), normal=i8(np.column_stack([N, np.zeros(len(N))])), flow=i8(F), skin=UV.astype(np.float32), coat=C.astype(np.float32), joint=J.astype(np.uint8), weight=W.astype(np.uint8),
         index=tri.reshape(-1, 1).astype(np.uint16), poses=np.array(poses, np.float32).reshape(-1, 7))
assert len(P) < 65536
blob, arrays = b'', {}
for k, v in A.items():
    data = np.ascontiguousarray(v).tobytes(); arrays[k] = dict(type=str(v.dtype), size=v.shape[1], offset=len(blob), length=int(v.size)); blob += data + b'\0' * (-len(data) % 4)
text = json.dumps(dict(kind='owl', bones=bones, clips=clips, arrays=arrays), separators=(',', ':')).encode(); text += b' ' * (-len(text) % 4)
open(f'{ROOT}/owl.bin', 'wb').write(b'VCRE' + struct.pack('<I', len(text)) + text + blob)

# --- plumage -----------------------------------------------------------------
def noise(shape, cells, octaves=3):
    out = np.zeros(shape); total = 0
    for o in range(octaves):
        cy, cx = int(cells[0] * 2 ** o), int(cells[1] * 2 ** o); g = rand.random((cy + 1, cx)); g = np.column_stack([g, g[:, 0]])
        y, x = np.linspace(0, cy - 1e-6, shape[0]), np.linspace(0, cx - 1e-6, shape[1]); i, j = y.astype(int), x.astype(int); a, b = ramp(y - i, 0, 1)[:, None], ramp(x - j, 0, 1)[None]
        out += ((g[i][:, j] * (1 - b) + g[i][:, j + 1] * b) * (1 - a) + (g[i + 1][:, j] * (1 - b) + g[i + 1][:, j + 1] * b) * a) / 2 ** o; total += 1 / 2 ** o
    return out / total


def mix(a, b, k): return a + (np.asarray(b, float) - a) * np.asarray(k)[..., None]


image = np.zeros((SIDE, SIDE, 3)); image[:] = [0.33, 0.23, 0.14]
h = int(BODY[3] * SIDE); v, u = np.meshgrid((np.arange(h) + 0.5) / h, (np.arange(SIDE) + 0.5) / SIDE, indexing='ij')
at = skin_at(u, v); x, y, z = np.moveaxis(at, -1, 0)
c = -np.cos(u * 2 * np.pi); breast = ramp(c, -0.05, 0.45); fine, broad = noise((h, SIDE), (90, 160)), noise((h, SIDE), (12, 20))
back = mix(np.zeros((h, SIDE, 3)) + [0.44, 0.30, 0.18], [0.23, 0.15, 0.09], ramp(fine * 0.7 + broad * 0.5, 0.5, 0.75))
belly = mix(np.zeros((h, SIDE, 3)) + [0.87, 0.80, 0.68], [0.74, 0.58, 0.40], ramp(broad * 0.6 + fine * 0.4, 0.42, 0.68) * 0.8)
# Every feather has a dark line down its middle; on the breast fine bars cross it.
def streaks(image, step, wide, tall, tone, keep, strength, bars=0.0):
    rows_ = np.arange(0.03, 0.42, tall * 0.62); near = np.zeros((h, SIDE)); cross = np.zeros((h, SIDE))
    ang = u * 2 * np.pi; r = np.maximum(ring(v)[1], 0.02)
    for n, y0 in enumerate(rows_):
        many = max(6, int(2 * np.pi * np.interp(y0, RINGS[:, 0], RINGS[:, 1]) / step)); a = ang * many / (2 * np.pi) + 0.5 * (n % 2); cell = np.floor(a).astype(int) % many
        dx, dy, big = rand.normal(0, 0.13, many)[cell], rand.normal(0, tall * 0.12, many)[cell], rand.uniform(0.6, 1.25, many)[cell]
        p, q = (a - np.floor(a) - 0.5 - dx) * step, (y - y0 - dy) / tall
        k = np.clip(1 - np.abs(q) * 2, 0, 1); near = np.maximum(near, (1 - ramp(np.abs(p), wide * 0.35 * big * (0.35 + k), wide * big * (0.35 + k))) * ramp(k, 0, 0.25) * ramp(y, 0.05, 0.09))
        cross = np.maximum(cross, (1 - ramp(np.abs(p), step * 0.22, step * 0.42)) * ramp(np.sin(q * 15), 0.55, 0.95) * ramp(k, 0.1, 0.4))
    out = mix(image, tone, cross * keep * bars); return mix(out, tone, near * keep * strength)
belly = streaks(belly, 0.0185, 0.0036, 0.034, [0.24, 0.15, 0.09], 1 - ramp(y, 0.25, 0.28), 0.9, 0.42)
back = streaks(back, 0.016, 0.0032, 0.030, [0.13, 0.085, 0.05], 1, 0.75, 0.3)
pic = mix(back, belly, breast * (1 - ramp(y + 0.022 * (fine - 0.5) + 0.016 * (broad - 0.5), 0.258, 0.286)))
# The face: a dish of grey-buff with fine rays, a dark rim, pale brows that meet over the beak, a dark wedge down the forehead.
near = np.abs(x); dx, dy = near - EYE[0], y - EYE[1]; d = np.hypot(dx, dy * 0.95); a = np.arctan2(dy, dx); face = ramp(c, 0.15, 0.4) * ramp(y, 0.268, 0.276) * (1 - ramp(y, 0.378, 0.39))
disc = face * (1 - ramp(d + 0.004 * (fine - 0.5), 0.0385, 0.0415)); rays = 0.5 + 0.5 * np.sin(a * 46 + 3 * fine + 3 * broad)
tone = mix(np.zeros((h, SIDE, 3)) + [0.70, 0.60, 0.47], [0.50, 0.38, 0.26], rays * 0.5 * ramp(d, 0.014, 0.03)); tone = mix(tone, [0.47, 0.33, 0.21], ramp(d, 0.026, 0.038) * 0.45); tone = mix(tone, [0.30, 0.20, 0.13], (1 - ramp(d, 0.0145, 0.0215)) * 0.75)
pic = mix(pic, tone, disc)
pic = mix(pic, [0.12, 0.075, 0.045], face * np.exp(-((d - 0.0425) / 0.0028) ** 2) * (0.6 + 0.6 * fine) * ramp(near, 0.006, 0.014))
brow = np.exp(-((near - (0.0065 + 0.62 * np.maximum(0, y - 0.338) + 0.35 * np.maximum(0, 0.338 - y) * (y > 0.300))) / 0.0036) ** 2) * ramp(y, 0.300, 0.312) * (1 - ramp(y, 0.374, 0.386)); pic = mix(pic, [0.93, 0.88, 0.78], face * brow * (0.72 + 0.4 * fine).clip(0, 1))
chin = np.exp(-(near / 0.014) ** 2) * ramp(y, 0.272, 0.280) * (1 - ramp(y, 0.296, 0.306)); pic = mix(pic, [0.88, 0.80, 0.68], face * chin * 0.8)
pic = mix(pic, [0.17, 0.11, 0.065], ramp(y, 0.342, 0.352) * (1 - ramp(near, 0.004, 0.0075 + 0.25 * np.maximum(0, y - 0.345))) * ramp(c, -0.2, 0.1) * 0.85)
image[:h] = pic * (0.90 + 0.2 * fine)[..., None]


def vane(name, dark, pale, bars, wide, edge=0.0, spots=0.0, fade=1.0, tip=None, streak=0.0):
    X, Y, w, t = (int(round(q * SIDE)) for q in FEATHER[name]); b, a = np.meshgrid((np.arange(t) + 0.5) / t * 2 - 1, (np.arange(w) + 0.5) / w, indexing='ij')
    f, g = noise((t, w), (10, 40)), noise((t, w), (3, 7)); barb = noise((t, w * 2), (4, 150), 1)[np.arange(t)[:, None], ((a + 0.12 * np.abs(b)) * w).astype(int) % (w * 2)]
    bar = np.sin((a * bars + 0.10 * np.abs(b) ** 1.5 * bars * 0.35 + 0.10 * (g - 0.5) * 3) * 2 * np.pi)
    k = ramp(bar + (f - 0.5) * 1.3, wide - 0.35, wide + 0.35) * fade
    out = mix(np.zeros((t, w, 3)) + pale, dark, k); out = mix(out, dark, (f > 0.62) * 0.25 * fade)
    if edge: out = mix(out, pale, ramp(np.abs(b), 0.72, 0.95) * edge)
    if spots: out = mix(out, [0.92, 0.87, 0.77], spots * (1 - ramp(np.hypot((a - 0.80) * 3.2, (b - 0.55) * 1.0), 0.28, 0.42)))
    if tip is not None: out = mix(out, tip, ramp(a + (f - 0.5) * 0.1, 0.93, 0.985) * 0.6)
    if streak: out = mix(out, np.asarray(dark) * [0.98, 0.86, 0.72], streak * (1 - ramp(np.abs(b) + 0.35 * (f - 0.5), 0.10, 0.34)) * ramp(a, 0.1, 0.4))
    out = mix(out, np.asarray(dark) * 0.8, (1 - ramp(np.abs(b), 0.02, 0.05)) * (1 - 0.5 * a) * 0.7)  # its quill
    out *= (0.86 + 0.24 * barb)[..., None]; out *= (1 - 0.35 * ramp(np.abs(b), 0.90, 1.0))[..., None]
    image[Y:Y + t, X:X + w] = out


vane('prim', [0.23, 0.14, 0.075], [0.70, 0.52, 0.33], 7, -0.15, tip=[0.36, 0.26, 0.17]); vane('sec', [0.25, 0.15, 0.075], [0.62, 0.44, 0.26], 6, -0.25, tip=[0.5, 0.38, 0.26])
vane('tail', [0.30, 0.185, 0.10], [0.54, 0.375, 0.215], 7, 0.1, tip=[0.72, 0.62, 0.48]); vane('covert', [0.20, 0.115, 0.055], [0.50, 0.345, 0.19], 7, 0.25, 0.3, 0.7, 0.55, streak=0.9); vane('small', [0.20, 0.115, 0.055], [0.44, 0.295, 0.16], 5, 0.25, 0.25, 0, 0.55, streak=0.9)
for n, w in (('primU', 6), ('secU', 6), ('tailU', 7)): vane(n, [0.45, 0.36, 0.27], [0.84, 0.76, 0.64], w, 0.2, fade=0.8)
for n, tone in dict(eye=[0.02, 0.012, 0.01], beak=[0.72, 0.68, 0.48], toe=[0.72, 0.65, 0.53], claw=[0.16, 0.13, 0.11], arm=[0.42, 0.29, 0.18]).items():
    x0, y0 = (int(q * SIDE) for q in PLAIN[n]); image[y0 - 26:y0 + 27, max(0, x0 - 36):x0 + 37] = np.array(tone) * (0.9 + 0.2 * rand.random((53, len(range(max(0, x0 - 36), x0 + 37)), 1)))
for n, tone in dict(leg=[0.70, 0.57, 0.41], lid=[0.62, 0.50, 0.37]).items():
    x0, y0, w0, h0 = (int(q * SIDE) for q in ROOM[n]); f = noise((h0 + 12, w0 + 12), (12, 36)); image[y0 - 6:y0 + h0 + 6, x0 - 6:x0 + w0 + 6] = np.array(tone) * (0.72 + 0.5 * f)[..., None]
# Shut, the lids meet low, in a dark line bent like a smile.
x0, y0, w0, h0 = (int(q * SIDE) for q in ROOM['lid']); gy, gx = np.mgrid[0:h0 + 6, 0:w0 + 1]
sa = np.sin(np.minimum(gy / h0, 1) * np.pi / 2); lx, ly = sa * np.cos(gx / w0 * 2 * np.pi), sa * np.sin(gx / w0 * 2 * np.pi); line = np.exp(-((ly + 0.44 - 0.42 * lx ** 2) / 0.085) ** 2)
image[y0:y0 + h0 + 6, x0:x0 + w0 + 1] = mix(image[y0:y0 + h0 + 6, x0:x0 + w0 + 1], [0.05, 0.03, 0.02], line)
subprocess.run(['cwebp', '-quiet', '-q', '90', '-o', f'{ROOT}/owl.webp', '--', '-'], input=f'P6\n{SIDE} {SIDE}\n255\n'.encode() + (np.clip(image, 0, 1) * 255 + 0.5).astype(np.uint8).tobytes(), check=True)
print('owl', len(P), 'points', len(tri), 'triangles', len(bones), 'bones')
