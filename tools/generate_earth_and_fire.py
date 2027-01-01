"""Digging and fire -> src/assets/sounds/{Dig_1,Dig_2,Dig_3,pickaxe_dig,fire}.wav, all made here.

Earth gives with a dull push, then crumbs and small stones run down. A pick rings on
what it strikes first. A fire breathes low, hisses, and snaps now and then; it is laid
in a ring, so it goes round without a seam.

  python3 tools/generate_earth_and_fire.py [out dir]   (needs numpy)
"""
import sys
import wave
from pathlib import Path
import numpy as np

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else 'src/assets/sounds')


def band(x, rate, lo, hi):
    """Only what lies between two pitches, with soft shoulders; goes round, like the fire."""
    f = np.fft.rfftfreq(x.size, 1 / rate)
    keep = 1 / (1 + (lo / np.maximum(f, 1e-3)) ** 4) / (1 + (f / hi) ** 4)
    return np.fft.irfft(np.fft.rfft(x) * keep, x.size)


def save(name, x, rate, peak):
    x = x * peak / np.abs(x).max()
    with wave.open(str(OUT / name), 'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(rate)
        f.writeframes((x * 32767).astype('<i2').tobytes())


def grains(rng, n, rate, size, count, late, lo, hi):
    """Crumbs: many tiny knocks, thick at first and thinning out."""
    out = np.zeros(n)
    for _ in range(count):
        at = int((0.012 + rng.exponential(late)) * rate)
        d = rng.uniform(0.4, 1) * size
        m = int(d * 6 * rate)
        if at + m >= n:
            continue
        t = np.arange(m) / rate
        pitch = np.exp(rng.uniform(np.log(lo), np.log(hi)))
        # A crumb has hardly a pitch of its own: mostly a speck of noise.
        speck = rng.normal(0, 0.8, m) + 0.45 * np.sin(2 * np.pi * pitch * t + rng.uniform(0, 6.28))
        out[at:at + m] += speck * np.minimum(1, t / 0.0003) * np.exp(-t / d) * rng.lognormal(-1, 0.7) * (1 - at / n) ** 2
    return out


def dig(seed, seconds, deep, crumbs):
    rate = 44100
    rng = np.random.default_rng(seed)
    n = int(rate * seconds)
    t = np.arange(n) / rate
    push = np.sin(2 * np.pi * (deep * t - deep * 0.8 * t * t)) * np.exp(-t / 0.045)
    noise = rng.normal(0, 1, n)
    # The blade goes in with a crunch of every pitch at once; the high ones die first.
    crunch = sum(band(noise, rate, lo, hi) / band(noise, rate, lo, hi).std() * a * np.exp(-t / d)
                 for lo, hi, a, d in ((180, 900, 0.10, 0.055), (900, 3500, 0.085, 0.034), (3500, 12000, 0.055, 0.020)))
    rough = np.repeat(rng.lognormal(0, 0.55, n // 220 + 1), 220)[:n]  # earth breaks in bits, not like a wave
    slide = band(rng.normal(0, 1, n), rate, 500, 6500) * np.exp(-t / 0.13) * rough
    out = push * 0.55 + crunch * rough + slide / slide.std() * 0.010 + grains(rng, n, rate, 0.0014, crumbs, 0.09, 900, 5200) * 0.11
    out *= np.minimum(1, t / 0.0015) * np.minimum(1, (seconds - t) / 0.06)
    return out


def pick():
    rate = 44100
    rng = np.random.default_rng(23)
    n = int(rate * 0.75)
    t = np.arange(n) / rate
    ring = 0
    for f, a, d in ((610, 0.5, 0.011), (1430, 0.7, 0.009), (2380, 0.7, 0.007), (3890, 0.5, 0.005), (6100, 0.3, 0.003)):
        ring = ring + a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / d)
    crack = band(rng.normal(0, 1, n), rate, 1200, 9000) * np.exp(-t / 0.006)
    thud = np.sin(2 * np.pi * (120 * t - 90 * t * t)) * np.exp(-t / 0.035)
    out = ring * 0.4 + crack * 0.9 + thud * 0.7 + grains(rng, n, rate, 0.0011, 110, 0.10, 1300, 7000) * 0.22
    return out * np.minimum(1, t / 0.0005) * np.minimum(1, (0.75 - t) / 0.08)


def fire():
    rate, seconds = 24000, 12
    rng = np.random.default_rng(5)
    n = rate * seconds
    t = np.arange(n) / rate

    def swell(k):  # slow, and the same at both ends
        return sum(np.sin(2 * np.pi * i * t / seconds + rng.uniform(0, 6.28)) / i ** 0.5 for i in range(1, k)) / k ** 0.5
    breath = band(rng.normal(0, 1, n), rate, 45, 260)
    flutter = band(rng.normal(0, 1, n), rate, 200, 900)
    hiss = band(rng.normal(0, 1, n), rate, 2200, 8000)
    out = breath / breath.std() * 0.013 * (1 + 0.35 * swell(14)) + flutter / flutter.std() * 0.0048 * (1 + 0.6 * swell(60)) + hiss / hiss.std() * 0.0011 * (1 + 0.4 * swell(20))
    at = 0.0
    while at < seconds:  # snaps come in little runs
        for _ in range(1 + rng.poisson(1.6)):
            i = int((at + rng.exponential(0.07)) * rate)
            loud = min(1.0, rng.lognormal(-2.3, 0.85))
            d = 0.0006 + 0.0022 * loud * rng.uniform(0.5, 1.5)
            m = int(d * 7 * rate) + 8
            s = np.arange(m) / rate
            snap = (rng.normal(0, 1, m) * 0.6 + np.sin(2 * np.pi * rng.uniform(700, 3800) * s)) * np.exp(-s / d)
            out[(i + np.arange(m)) % n] += snap * loud * 0.45
        at += rng.exponential(0.30)
    return out, rate


save('Dig_1.wav', dig(11, 0.55, 82, 80), 44100, 0.13)
save('Dig_2.wav', dig(12, 0.62, 70, 120), 44100, 0.16)
save('Dig_3.wav', dig(13, 0.45, 95, 60), 44100, 0.16)
save('pickaxe_dig.wav', pick(), 44100, 0.72)
save('fire.wav', *fire(), 0.16)
