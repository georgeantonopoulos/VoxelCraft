"""Paints the coats of the young from those of the grown: a fawn's rows of spots, a piglet's stripes.
The body is the grown one's (src/features/creatures/body/young.ts makes it small), so every texel is looked up on it.
Needs numpy, ffmpeg and cwebp.   python3 scripts/creatures/young_coats.py src/assets/creatures
"""
import json, struct, subprocess, sys
import numpy as np

ROOT = sys.argv[1]
TYPES = {'float32': np.float32, 'uint8': np.uint8, 'int8': np.int8, 'uint16': np.uint16, 'uint32': np.uint32}


def body(name):
    raw = open(f'{ROOT}/{name}.bin', 'rb').read()
    n = struct.unpack('<I', raw[4:8])[0]
    head = json.loads(raw[8:8 + n])
    arrays = {k: np.frombuffer(raw, TYPES[a['type']], a['length'], 8 + n + a['offset']).reshape(-1, a['size']) for k, a in head['arrays'].items()}
    return head, arrays


def picture(name):
    size = [int(v) for v in subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f'{ROOT}/{name}.webp']).decode().strip().split(',')[:2]]
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', f'{ROOT}/{name}.webp', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    return np.frombuffer(raw, np.uint8).reshape(size[1], size[0], 3).astype(np.float32) / 255


def write(name, image, side=1024):
    n = image.shape[0] // side
    image = image[:side * n, :side * n].reshape(side, n, side, n, 3).mean((1, 3))
    data = f'P6\n{side} {side}\n255\n'.encode() + (np.clip(image, 0, 1) * 255 + 0.5).astype(np.uint8).tobytes()
    subprocess.run(['cwebp', '-quiet', '-q', '88', '-o', f'{ROOT}/{name}.webp', '--', '-'], input=data, check=True)


def lay(arrays, trunk, size, flip):
    """For every texel its place on the body, and how much of it is trunk; NaN where no skin is."""
    h, w = size
    out = np.full((h, w, 4), np.nan, np.float32)
    P, S, J, W, tris = arrays['position'], arrays['skin'], arrays['joint'], arrays['weight'], arrays['index'].reshape(-1, 3)
    weight = W / np.maximum(1, W.sum(1, keepdims=True).astype(np.float32))
    mine = (np.isin(J, trunk) * weight).sum(1)
    uv = S.copy()
    if flip: uv[:, 1] = 1 - uv[:, 1]
    uv = uv * [w, h] - 0.5
    for t in tris:
        a, b, c = uv[t]
        lo = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)) - 1, 0).astype(int)
        hi = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)) + 1, [w - 1, h - 1]).astype(int)
        d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(d) < 1e-6 or (hi < lo).any(): continue
        x, y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        v = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / d
        k = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / d
        u = 1 - v - k
        inside = (u > -0.08) & (v > -0.08) & (k > -0.08)
        at = u[..., None] * P[t[0]] + v[..., None] * P[t[1]] + k[..., None] * P[t[2]]
        part = u * mine[t[0]] + v * mine[t[1]] + k * mine[t[2]]
        out[y[inside], x[inside], :3] = at[inside]; out[y[inside], x[inside], 3] = part[inside]
    return out


def girth(at, arrays, trunk):
    """How far round from the ridge of the back each place lies (metres), and the place along it."""
    P = arrays['position']; J = arrays['joint'][:, 0]
    own = P[np.isin(J, trunk)]
    zs = np.linspace(own[:, 2].min(), own[:, 2].max(), 40)
    top = np.array([own[np.abs(own[:, 2] - z) < 0.06][:, 1].max() if (np.abs(own[:, 2] - z) < 0.06).any() else np.nan for z in zs])
    ok = ~np.isnan(top); top = np.interp(zs, zs[ok], top[ok]); top = np.convolve(np.pad(top, 2, 'edge'), np.ones(5) / 5, 'valid')
    ridge = np.interp(at[..., 2], zs, top)
    return np.hypot(at[..., 0], np.maximum(0, ridge - at[..., 1])), at[..., 2]


def ramp(x, a, b):
    k = np.clip((x - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def trunk_of(head, names): return [i for i, b in enumerate(head['bones']) if b['name'] in names]


def fawn():
    head, arrays = body('doe'); image = picture('doe'); trunk = trunk_of(head, ['Hip', 'Backbone', 'Loin', 'Backbone.001', 'Backbone.002', 'Neck'])
    wide = trunk + trunk_of(head, ['Backleg_L', 'Backleg_R', 'Frontleg_L', 'Frontleg_R'])
    at = lay(arrays, wide, image.shape[:2], FLIP); skin = ~np.isnan(at[..., 0])
    down, along = girth(at, arrays, trunk); side = np.sign(at[..., 0])
    # Redder and darker than its mother, darkest along the back.
    grey = image.mean(-1, keepdims=True)
    coat = np.where(skin[..., None], (image * 0.7 + grey * 0.3 * np.array([1.35, 0.86, 0.55])) * 0.86, image)
    dark = np.nan_to_num((1 - ramp(down, 0.0, 0.16)) * ramp(at[..., 3], 0.4, 0.8))
    coat *= 1 - 0.42 * dark[..., None]
    rand = np.random.default_rng(7); spots = np.zeros(image.shape[:2], np.float32)
    rows = [(0.045, 0.062, 0.006)] + [(0.115 + 0.066 * i, 0.088 + 0.008 * i, 0.017) for i in range(5)]
    for r, (v0, step, loose) in enumerate(rows):
        for s in (-1, 1):
            for z0 in np.arange(-0.6, 0.62, step):
                if r and rand.random() < 0.13: continue
                z, v = z0 + (r % 2) * step / 2 + rand.normal(0, loose), v0 + rand.normal(0, loose)
                long, thick, lean = rand.uniform(0.015, 0.026), rand.uniform(0.0085, 0.0125), rand.normal(0.25, 0.25)
                dz, dv = along - z, down - v
                a, b = dz * np.cos(lean) + dv * np.sin(lean), -dz * np.sin(lean) + dv * np.cos(lean)
                d = np.sqrt((a / long) ** 2 + (b / thick) ** 2)
                spots = np.fmax(spots, np.where(side == s, 1 - ramp(d, 0.7, 1.25), 0))
    spots *= np.nan_to_num(ramp(at[..., 3], 0.55, 0.95) * ramp(at[..., 1], 0.66, 0.74))
    write('fawn', coat * (1 - spots[..., None]) + np.array([0.93, 0.87, 0.76]) * (0.8 + 0.4 * grey) * spots[..., None])


def piglet():
    head, arrays = body('boar'); image = picture('boar'); names = [b['name'] for b in head['bones']]
    trunk = trunk_of(head, ['body', 'body.001', 'body.002', 'hip', 'root'] + [n for n in names if n in ('Hip', 'Spine')])
    at = lay(arrays, trunk + trunk_of(head, [n for n in names if n.endswith('.001') and n != 'tail.001']), image.shape[:2], FLIP); skin = ~np.isnan(at[..., 0])
    down, along = girth(at, arrays, trunk)
    grey = image.mean(-1, keepdims=True)
    coat = np.where(skin[..., None], np.clip(0.1 + grey * 1.25, 0, 0.75) * np.array([1.2, 0.84, 0.55]), image)
    eye = arrays['coat'][:, 2]  # keep eyes, tusks and hooves as they are
    part = np.nan_to_num(ramp(at[..., 3], 0.35, 0.85))
    wave = 0.012 * np.sin(along * 17) + 0.006 * np.sin(along * 41 + 1)
    pale = np.zeros(image.shape[:2]); dark = 1 - ramp(np.abs(down + wave * 0.5), 0.02, 0.045)
    for v, half in ((0.095, 0.021), (0.185, 0.023), (0.275, 0.024)):
        d = np.abs(down + wave - v); pale = np.fmax(pale, 1 - ramp(d, half * 0.65, half * 1.25)); dark = np.fmax(dark, (1 - ramp(np.abs(d - half * 1.75), 0.008, 0.022)) * 0.75)
    pale = np.nan_to_num(pale) * part; dark = np.nan_to_num(dark) * part
    coat = coat * (1 - 0.6 * dark[..., None])
    write('piglet', coat * (1 - pale[..., None]) + np.array([0.84, 0.68, 0.43]) * (0.75 + 0.9 * grey) * pale[..., None])


FLIP = True
if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[2] == 'bones':
        for n in ('doe', 'boar'):
            head, arrays = body(n); print(n, [(b['name'], [round(v, 2) for v in b['rest'][:3]]) for b in head['bones']]); print(arrays['position'].min(0), arrays['position'].max(0), arrays['weight'].dtype)
    else: fawn(); piglet()
