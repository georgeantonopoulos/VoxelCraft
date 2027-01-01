/** The rules of the light a sun-catcher throws. Pure. */
export const SPOTS = {
  /** Spots, and how far they are seen (m). */
  count: 33, reach: 9,
  /** Turns a second in still air, and how far the wind swings it (radians). */
  turn: 0.035, swing: 0.5,
};

/** How strong the sun is for it, 0..1: nothing when it is down or behind clouds; the low sun of morning and evening does best. */
export const sunFor = (height: number, overcast: number): number => {
  const up = Math.max(0, Math.min(1, (height - 0.03) / 0.14)), clear = Math.max(0, 1 - overcast * 1.6);
  return up * clear * (1 - 0.25 * Math.max(0, height));
};

/** Every way light leaves the crystals: most goes on away from the sun, bent aside; the rest is thrown back by their faces. */
export const waysOf = (sun: { x: number; y: number; z: number }, time: number, stir: number, each: (i: number, x: number, y: number, z: number, bright: number) => void): void => {
  const flat = Math.hypot(sun.x, sun.z) || 1, face = Math.atan2(-sun.z / flat, -sun.x / flat);
  for (let i = 0; i < SPOTS.count; i++) {
    // Three crystals, each turning by itself.
    const hangs = i % 3, turned = time * SPOTS.turn * Math.PI * 2 * (hangs === 1 ? -1 : 1) * (0.6 + 0.3 * hangs) + Math.sin(time * (0.5 + 0.13 * hangs) + hangs * 2) * SPOTS.swing * (0.25 + stir);
    const on = i % 4 !== 3, slot = ((i * 0.618034 + turned / (Math.PI * 2)) % 1 + 1) % 1;
    // Those that go on fan out behind it; the others go all round.
    const round = on ? face + (slot - 0.5) * 2.6 : face + slot * Math.PI * 2;
    const rise = (on ? -sun.y * 0.55 : 0.15) + (((i * 0.7549) % 1) - 0.5) * 1.15 + Math.sin(time * 0.7 + i * 1.9) * 0.03 * (1 + 3 * stir);
    const y = Math.max(-0.96, Math.min(0.9, rise)), r = Math.sqrt(1 - y * y);
    // It comes in at one end of its way and goes out at the other.
    const edge = on ? Math.min(1, Math.min(slot, 1 - slot) * 9) : 1;
    each(i, Math.cos(round) * r, y, Math.sin(round) * r, edge * (on ? 1 : 0.55) * (0.65 + 0.35 * ((i * 0.377) % 1)));
  }
};
