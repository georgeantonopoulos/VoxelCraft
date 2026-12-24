/** Noise for the shapes of things: the same every time, whatever the world's seed. */

export const hash3 = (x: number, y: number, z: number, s: number): number => {
    const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 19.19) * 43758.5453;
    return h - Math.floor(h);
};

/** Smooth 3D value noise in [0, 1]. */
export function valueNoise(x: number, y: number, z: number, s: number): number {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz, s);
    return lerp(
        lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
        lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v),
        w,
    );
}

export function fbm3(x: number, y: number, z: number, s: number, octaves: number): number {
    let sum = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
        sum += amp * valueNoise(x * f, y * f, z * f, s + i * 7.1);
        norm += amp; amp *= 0.5; f *= 2.03;
    }
    return sum / norm;
}
