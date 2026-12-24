"""The knock of stone on stone -> src/assets/sounds/stone_hit.wav.

A stone rings at a few unrelated pitches that die within hundredths of a second, over
the scrape and grit of the blow; it bounces once, softly.

  python3 tools/generate_stone_hit.py   (needs numpy)
"""
import sys
import wave
import numpy as np

RATE = 44100
rng = np.random.default_rng(7)


def blow(seconds, strength):
    t = np.arange(int(RATE * seconds)) / RATE
    # (pitch, share, seconds to fall to a third): the body of the stone low and short, its face high.
    ring = [(437, 0.5, 0.0075), (971, 0.6, 0.006), (1690, 0.9, 0.005), (2590, 0.8, 0.004), (3710, 0.7, 0.003), (5230, 0.5, 0.0024), (7010, 0.35, 0.002)]
    out = sum(a * np.sin(2 * np.pi * f * t + p) * np.exp(-t / d) for (f, a, d), p in zip(ring, rng.uniform(0, 6.28, len(ring))))
    noise = rng.normal(0, 1, t.size)
    crack = np.diff(noise, prepend=0) * np.exp(-t / 0.0045) * 1.1
    grit = np.convolve(noise, np.ones(5) / 5, 'same') * np.exp(-t / 0.045) * 0.5 * (rng.random(t.size) < 0.35)
    thud = 0.35 * np.sin(2 * np.pi * (150 * t - 160 * t * t)) * np.exp(-t / 0.016)
    return (out * 0.5 + crack + grit + thud) * np.minimum(1, t / 0.0004) * strength


sound = np.zeros(int(RATE * 0.42))
for at, seconds, strength in ((0, 0.34, 1.0), (0.118, 0.2, 0.22), (0.171, 0.15, 0.07)):
    b = blow(seconds, strength)
    i = int(at * RATE)
    sound[i:i + b.size] += b
sound = np.tanh(sound / np.abs(sound).max() * 1.4)
sound *= 0.8 / np.abs(sound).max()
sound[-2000:] *= np.linspace(1, 0, 2000)
with wave.open(sys.argv[1] if len(sys.argv) > 1 else 'src/assets/sounds/stone_hit.wav', 'wb') as f:
    f.setnchannels(1); f.setsampwidth(2); f.setframerate(RATE)
    f.writeframes((sound * 32767).astype('<i2').tobytes())
