"""Makes the trout out of the river fish: a slimmer body, a square tail, a second small fin on the back, and its own skin.
The skeleton and the way it swims stay those of the fish. Needs numpy, ffmpeg and cwebp.
  python3 scripts/creatures/trout.py src/assets/creatures
"""
import json, struct, subprocess
import numpy as np
from young_coats import ROOT, body, ramp

side = 1024
head, src = body('fish')
A = {k: v.copy() for k, v in src.items()}
P, J, W, S, tris = A['position'].astype(np.float64), A['joint'], A['weight'], A['skin'], A['index'].reshape(-1, 3)

# --- the parts it is made of -------------------------------------------------
parent = list(range(len(P)))
def root(i):
    while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
    return i
first = {}
for i, p in enumerate(np.round(P, 5)): parent[root(i)] = root(first.setdefault(tuple(p), i))
for a, b, c in tris: parent[root(a)] = root(b); parent[root(b)] = root(c)
of = np.array([root(i) for i in range(len(P))])
parts = [np.where(of == r)[0] for r in np.unique(of)]
def part(test): return np.concatenate([p for p in parts if test(P[p].min(0), P[p].max(0))])
trunk = max(parts, key=len)
tail = part(lambda lo, hi: hi[2] < -0.1)
dorsal = part(lambda lo, hi: hi[1] > 0.08)
anal = part(lambda lo, hi: abs(lo[0]) < 0.002 and hi[1] < 0 and hi[2] < 0)
pelvic = part(lambda lo, hi: hi[1] < -0.035 and hi[2] > 0.03)
chest = part(lambda lo, hi: hi[1] < 0.02 and lo[2] > 0.04)
eyes = part(lambda lo, hi: lo[2] > 0.13 and len(lo) and hi[2] < 0.16 and hi[1] < 0.03 and lo[1] > 0)

# --- its shape ---------------------------------------------------------------
body_at = P[trunk]
zs = np.linspace(body_at[:, 2].min(), body_at[:, 2].max(), 60)
def edge(of_, z, reach=0.008):
    near = body_at[np.abs(body_at[:, 2] - z) < reach]
    return of_(near[:, 1]) if len(near) else np.nan
def smooth(v): v = np.interp(zs, zs[~np.isnan(v)], v[~np.isnan(v)]); return np.convolve(np.pad(v, 2, 'edge'), np.ones(5) / 5, 'valid')
top0, low0 = smooth(np.array([edge(np.max, z) for z in zs])), smooth(np.array([edge(np.min, z) for z in zs]))
# Nose to root of the tail: how high the back and how low the belly of a trout runs (metres).
u = [0, 0.03, 0.08, 0.16, 0.27, 0.4, 0.55, 0.7, 0.82, 0.92, 1]
back = [0.004, 0.0125, 0.0185, 0.0255, 0.0315, 0.0345, 0.0335, 0.0275, 0.021, 0.0165, 0.017]
belly = [-0.006, -0.0135, -0.0195, -0.0265, -0.0315, -0.034, -0.0325, -0.027, -0.0205, -0.0155, -0.016]
along = (zs[-1] - zs) / (zs[-1] - zs[0])
top1, low1 = np.interp(along, u, back), np.interp(along, u, belly)
def reshape(p):
    q = p.copy(); z = p[:, 2]
    t0, l0, t1, l1 = (np.interp(z, zs, v) for v in (top0, low0, top1, low1))
    k = (p[:, 1] - l0) / (t0 - l0)
    q[:, 1] = l1 + np.clip(k, 0, 1) * (t1 - l1) + (np.maximum(k - 1, 0) + np.minimum(k, 0)) * (t0 - l0)
    q[:, 0] *= 0.86
    return q
Q = reshape(P)
# Tail: the fork filled out to a nearly straight edge.
t = P[tail]; start = t[:, 2].max()
ys = np.linspace(t[:, 1].min(), t[:, 1].max(), 40)
out = np.array([t[np.abs(t[:, 1] - y) < 0.006][:, 2].min() for y in ys]); out = np.convolve(np.pad(out, 2, 'edge'), np.ones(5) / 5, 'valid')
mid = (t[:, 1].min() + t[:, 1].max()) / 2; half = (t[:, 1].max() - t[:, 1].min()) / 2
share = np.clip((start - t[:, 2]) / (start - np.interp(t[:, 1], ys, out)), 0, 1.05); high = (t[:, 1] - mid) / half
Q[tail, 2] = start - share * (0.054 + 0.005 * np.abs(high) ** 2)
root_half = (np.interp(start, zs, top1) - np.interp(start, zs, low1)) / 2; rm = (np.interp(start, zs, top1) + np.interp(start, zs, low1)) / 2
wide = np.array([np.abs(t[np.abs(share - s) < 0.12][:, 1] - mid).max() for s in share])
Q[tail, 1] = rm + (t[:, 1] - mid) / np.maximum(wide, 1e-4) * (root_half + (0.037 - root_half) * share ** 0.75)
Q[tail, 0] = 0
def fin(which, stand, shift=0.0, long=1.0):
    """The foot of a fin stays on the body: `stand` is how much of its height is left."""
    p = P[which].copy(); up = 1 if which is dorsal else -1
    foot = np.interp(p[:, 2], zs, top0 if up > 0 else low0); c = p[:, 2].mean()
    z = c + (p[:, 2] - c) * long + shift
    Q[which, 2] = z; Q[which, 1] = np.interp(z, zs, top1 if up > 0 else low1) + (p[:, 1] - foot) * stand
fin(dorsal, 0.78, -0.002, 0.78); fin(anal, 0.66, -0.002, 0.72); fin(pelvic, 0.6, -0.034, 0.72)
Q[pelvic, 0] = np.sign(P[pelvic, 0]) * (np.abs(P[pelvic, 0]) - 0.018) * 0.7 + np.sign(P[pelvic, 0]) * 0.008
Q[chest] = P[chest]; m = np.array([0, -0.0128, 0.1006]); Q[chest, 1:] = m[1:] + (P[chest, 1:] - m[1:]) * [-0.85, 0.85]; Q[chest, 1] -= 0.004;  # (they hang down and back, not up) Q[chest, 0] *= 0.82
c = P[eyes].copy()
for s in (-1, 1):
    e = eyes[np.sign(P[eyes, 0]) == s]; m = P[e].mean(0); Q[e] = reshape(m[None])[0] + [0, 0, 0] + (P[e] - m) * 0.82

# The small fat fin before the tail is a little copy of the big one.
n0 = len(Q); at = Q[dorsal]; m = at.mean(0); little = (at - m) * [1, 0.5, 0.45]
little[:, 2] += -0.081; little[:, 1] += np.interp(-0.081, zs, top1) - little[:, 1].min() - 0.002
Q = np.vstack([Q, little])
near = trunk[np.argmin(np.abs(P[trunk][:, 2] + 0.081) + np.abs(Q[trunk][:, 1] - np.interp(-0.081, zs, top1)))]
index = {v: n0 + i for i, v in enumerate(dorsal)}
extra = np.array([[index[v] for v in t] for t in tris if t[0] in index])
for k in ('normal', 'flow', 'skin', 'coat', 'joint', 'weight'): A[k] = np.vstack([A[k], A[k][dorsal]])
A['joint'][n0:], A['weight'][n0:] = J[near], W[near]
tris = np.vstack([tris, extra])

# Skin lies the way the new shape faces.
N = np.zeros_like(Q); f = np.cross(Q[tris[:, 1]] - Q[tris[:, 0]], Q[tris[:, 2]] - Q[tris[:, 0]])
same = {}; one = np.array([same.setdefault(tuple(p), i) for i, p in enumerate(np.round(np.vstack([P, P[dorsal] + 9]), 5))])
for i in range(3): np.add.at(N, one[tris[:, i]], f)
N = N[one]; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
solid = np.concatenate([trunk, eyes]); old = src['normal'][solid, :3] / 127.0
if (np.sum(N[solid] * old, 1).mean()) < 0: N = -N
A['normal'][solid, :3] = np.round(N[solid] * 127).astype(np.int8)
A['normal'][chest, 1] *= -1; turned = np.isin(tris[:, 0], chest); tris[turned] = tris[turned][:, ::-1]
A['position'], A['index'] = Q.astype(np.float32), tris.reshape(-1, 1).astype(np.uint16)

blob, arrays = b'', {}
for k, v in A.items():
    data = np.ascontiguousarray(v).tobytes(); arrays[k] = {**head['arrays'][k], 'offset': len(blob), 'length': int(v.size)}
    blob += data + b'\0' * (-len(data) % 4)
text = json.dumps({**head, 'kind': 'trout', 'arrays': arrays}, separators=(',', ':')).encode(); text += b' ' * (-len(text) % 4)
open(f'{ROOT}/trout.bin', 'wb').write(b'VCRE' + struct.pack('<I', len(text)) + text + blob)

# --- its skin ----------------------------------------------------------------
raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', f'{ROOT}/fish.webp', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
old = np.frombuffer(raw, np.uint8).reshape(side, side, 3).astype(np.float32) / 255
place, kind = np.full((side, side, 3), np.nan), np.zeros((side, side), np.uint8)
names = [trunk, tail, dorsal, anal, pelvic, chest, eyes]; label = np.zeros(len(P), np.uint8)
for i, w in enumerate(names): label[w] = i + 1
for t in A['index'].reshape(-1, 3)[:len(src['index']) // 3]:
    q = S[t] * side; q[:, 1] = side - q[:, 1]; q -= 0.5; a, b, c = q
    lo, hi = np.maximum(np.floor(q.min(0)) - 2, 0).astype(int), np.minimum(np.ceil(q.max(0)) + 2, side - 1).astype(int)
    d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if abs(d) < 1e-6: continue
    x, y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
    v = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / d; k = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / d; w = 1 - v - k
    m = (w > -0.12) & (v > -0.12) & (k > -0.12)
    place[y[m], x[m]] = (w[..., None] * Q[t[0]] + v[..., None] * Q[t[1]] + k[..., None] * Q[t[2]])[m]; kind[y[m], x[m]] = label[t[0]]
def blur(v, r):
    k = np.exp(-0.5 * (np.arange(-3 * r, 3 * r + 1) / r) ** 2); k /= k.sum()
    v = np.apply_along_axis(lambda l: np.convolve(np.pad(l, 3 * r, 'edge'), k, 'valid'), 0, v)
    return np.apply_along_axis(lambda l: np.convolve(np.pad(l, 3 * r, 'edge'), k, 'valid'), 1, v)
grey = old.mean(-1); fine = np.clip(grey / np.maximum(blur(grey, 9), 0.04), 0.45, 1.7)
x, y, z = np.moveaxis(np.nan_to_num(place), -1, 0)
t1, l1 = np.interp(z, zs, top1), np.interp(z, zs, low1); h = np.clip((y - l1) / (t1 - l1), 0, 1)
nose = (zs[-1] - z) / (zs[-1] - zs[0])
def mix(a, b, k): return a + (np.asarray(b, np.float32) - a) * k[..., None]
flat = np.zeros((side, side, 3), np.float32)
trunk_c = mix(mix(mix(flat + [0.80, 0.74, 0.55], [0.66, 0.55, 0.30], ramp(h, 0.14, 0.42)), [0.42, 0.37, 0.18], ramp(h, 0.5, 0.76)), [0.17, 0.17, 0.09], ramp(h, 0.76, 0.97))
trunk_c = mix(trunk_c, [0.40, 0.33, 0.16], (1 - ramp(nose, 0.02, 0.2)) * ramp(h, 0.2, 0.6) * 0.5)
trunk_c = mix(trunk_c, [0.50, 0.42, 0.22], ramp(nose, 0.93, 1.0) * 0.8)
trunk_c *= (1 + (fine - 1) * np.where(nose > 0.2, 0.34, 0.6))[..., None]
rand = np.random.default_rng(5)
def spots(many, apart, size, keep, tone, ring, on, base):
    """Thrown over the side with room between them, `keep` says where."""
    laid, tries = [], 0
    while len(laid) < many and tries < many * 60:
        tries += 1; p = np.array([rand.uniform(-0.17, 0.169), rand.uniform(-0.06, 0.08)])
        gap = apart * rand.uniform(0.8, 1.5)
        if rand.random() < keep(p) and all(np.hypot(*(p - q)) > gap for q in laid + base): laid.append(p)
    global skin
    for p in laid:
        r = size * rand.uniform(0.7, 1.25); lean = rand.uniform(-0.6, 0.6); wide = rand.uniform(1, 1.35)
        near = on & (np.abs(z - p[0]) < 4 * r) & (np.abs(y - p[1]) < 4 * r)
        a, b = (z - p[0]) * np.cos(lean) + (y - p[1]) * np.sin(lean), (y - p[1]) * np.cos(lean) - (z - p[0]) * np.sin(lean)
        d = np.where(near, np.hypot(a / wide, b * wide) / r, 9) * (1 + 0.12 * np.sin(5 * np.arctan2(b, a) + p[0] * 900))
        if ring is not None: skin = mix(skin, ring, (1 - ramp(np.abs(d - 1.45), 0.2, 0.7)) * 0.42)
        skin = mix(skin, tone, (1 - ramp(d, 0.75, 1.15)) * 0.92)
    return laid
def level(p): t, l = np.interp(p[0], zs, top1), np.interp(p[0], zs, low1); return (p[1] - l) / (t - l), (zs[-1] - p[0]) / (zs[-1] - zs[0])
skin = trunk_c; on = kind == 1
def dark(p): h_, n_ = level(p); return 0 if not 0.42 < h_ < 1.02 or n_ < 0.07 else (0.35 if n_ < 0.24 else 1) * np.interp(h_, [0.42, 0.55, 0.8, 1], [0.15, 0.7, 1, 1])
def red(p): h_, n_ = level(p); return 1 if 0.32 < h_ < 0.62 and 0.27 < n_ < 0.95 else 0
reds = spots(26, 0.0125, 0.0021, red, [0.62, 0.16, 0.06], [0.88, 0.80, 0.60], on, [])
spots(210, 0.0062, 0.0019, dark, [0.055, 0.05, 0.035], [0.72, 0.64, 0.42], on, reds)
fins = mix(flat + [0.55, 0.42, 0.20], [0.30, 0.24, 0.12], ramp(fine, 0.8, 1.25) * 0.6)
for i, tone, k in ((2, [0.30, 0.25, 0.13], 0.65), (4, [0.72, 0.48, 0.20], 0.5), (5, [0.74, 0.50, 0.20], 0.6), (6, [0.66, 0.50, 0.24], 0.5)): fins = mix(fins, tone, (kind == i) * k)
# Rays: they fan out from the foot of each fin.
rays = np.zeros((side, side))
for i, w, out_, many in ((2, tail, [0, 1], 30), (3, dorsal, [-1, 0.5], 17), (4, anal, [1, 0.5], 14), (5, pelvic, [1, 0.6], 13), (6, chest, [1, 0.8], 15)):
    p = Q[w]; foot = np.array([p[:, 1].mean(), p[:, 2].max()]) + np.array(out_) * (0.022 if i == 2 else 0.03)
    rays = np.where(kind == i, np.sin(np.arctan2(y - foot[0], foot[1] - z) * many * 6), rays)
fins *= (0.92 + 0.2 * rays)[..., None]
tip = ramp((start - z) / 0.054, 0.0, 0.45); fins = np.where((kind == 2)[..., None], mix(np.array([0.50, 0.42, 0.22]) * (0.95 + 0.12 * rays)[..., None], fins, np.ones_like(z) * tip), fins)
own = skin; skin = fins
spots(60, 0.0055, 0.0014, lambda p: 1 if p[1] > 0.02 else 0, [0.07, 0.06, 0.04], [0.74, 0.62, 0.36], kind == 3, [])
spots(26, 0.0075, 0.0013, lambda p: 1 if p[0] < -0.118 and abs(p[1]) < 0.034 else 0, [0.12, 0.09, 0.05], None, kind == 2, [])
fins = skin
image = np.where((kind == 1)[..., None], own, np.where((kind == 7)[..., None], old * [1.0, 0.9, 0.62], fins))
data = np.dstack([np.clip(image, 0, 1), (kind > 0).astype(np.float32)])
png = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{side}x{side}', '-i', '-', '-f', 'image2', '-c:v', 'png', '-'], input=(data * 255 + 0.5).astype(np.uint8).tobytes(), stdout=subprocess.PIPE, check=True).stdout
subprocess.run(['cwebp', '-quiet', '-q', '88', '-o', f'{ROOT}/trout.webp', '--', '-'], input=png, check=True)
print('trout', len(Q), 'points', [len(n) for n in names])
