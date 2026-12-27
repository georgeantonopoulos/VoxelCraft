/**
 * What is wrong with the way an animal moves: pure rules over what was recorded
 * of it, one sample per drawn frame (`scripts/check-animals.mjs` records them in
 * the running game). Every limit stands here with its reason. They come from
 * what real animals can do and what an eye notices, not from what the game does.
 *
 * Plain types only: node reads this file as it is.
 */

export interface Foot { x: number; y: number; z: number; /** The real ground under it; null: none found (land not solid out there). */ ground: number | null }

export interface Sample {
  /** The game's own clock, and the time its rules were given for this frame (seconds). */
  t: number; dt: number;
  /** As drawn. */
  x: number; y: number; z: number; yaw: number;
  state: string;
  /** Height of a leap, below 0 in the soil; null: it flies, swims or sits on a branch. */
  air: number | null;
  /** Metres to where it is going; null: nowhere. */
  goal: number | null;
  /** The solid thing its body is in: '' none, '?' out where nothing is solid. */
  inside: string;
  /** Height of the ground under its middle, and depth of the water there (below 0: dry). */
  ground: number | null; depth: number;
  feet: Foot[];
  /** What it is busy with on the side, and how long already (s). */
  habit?: string; habitFor?: number;
}
export interface Track { name: string; kind: string; samples: Sample[] }

/** What a kind can do: its best speed (m/s), how fast it can turn (radians a second), the water it wades in (m), the pace from which all feet leave the ground (m/s), and how high it draws them up then (m: half a leg). */
interface Able { run: number; turn: number; wade: number; bounds: number; tuck: number }
export const ABLE: Record<string, Able> = {
  // Speeds: a little over the best that is reported for each. Turns: a hoofed animal at a stand needs most of a second to face about; a doubling hare a quarter.
  deer: { run: 18, turn: 7, wade: 0.4, bounds: 4, tuck: 0.45 },
  boar: { run: 13, turn: 7, wade: 0.35, bounds: 4, tuck: 0.22 },
  fox: { run: 15, turn: 10, wade: 0.2, bounds: 3.5, tuck: 0.2 },
  wolf: { run: 17, turn: 8, wade: 0.35, bounds: 4.5, tuck: 0.32 },
  hare: { run: 20, turn: 14, wade: 0.08, bounds: 0.1, tuck: 0.2 },
  bird: { run: 15, turn: 16, wade: 0.04, bounds: 0.1, tuck: 0.15 },
  fish: { run: 7, turn: 30, wade: Infinity, bounds: Infinity, tuck: 0 },
  rootling: { run: 14, turn: 9, wade: 0.25, bounds: 4.5, tuck: 0.2 },
};

export const LIMITS = {
  /** A hoof sinks two or three centimetres into turf, and the blades hide as much again. */
  sunk: 0.06,
  /** The lowest foot off the ground: standing or walking one always carries. Bounding, all four leave it for a moment: in 0.4 s of flight a body rises and falls 20 cm, and no animal gallops higher. */
  afloat: 0.08, aloft: 0.4,
  /** A place may differ from what the best speed gives by so much (m): rounding, and a nudge from a herd mate. */
  leap: 0.05,
  /** The steepest ground an animal of this size goes up (rise per metre), over so many seconds and at least so many metres of height: some 50 degrees. */
  steep: 1.2, climbs: 0.6, height: 0.8,
  /** Speed gained or lost within one frame (m/s, and per second of a long frame): running to standing in a thirtieth of a second is hitting a wall. */
  jolt: 2, joltRate: 60,
  /** Turning on past this in one frame (radians). */
  snap: 0.08,
  /** Once and a half round on the spot, within so many seconds and metres. */
  spin: Math.PI * 3, spinWithin: 3, spinOn: 2,
  /** Changes between left and right (or on and back) in a second: a hare in full flight makes two. */
  shakes: 4, shakeRate: 0.8,
  /** It goes this far off its nose (radians), faster than this (m/s): a walker crosses its legs at 20 degrees, 35 is a slide. */
  aside: 0.6, asideFrom: 0.6,
  /** It means to go somewhere and gets no further than this (m) in so many seconds. */
  stuck: 0.35, stuckFor: 1.5, arrived: 5,
  /** The foot that carries slips over the ground by more than this share of the body's own pace. */
  skates: 0.4, skatesFrom: 0.6, bears: 0.025,
  /** It does something else so many times in a second: three can be right (it looks up, understands, runs); an animal that goes on so cannot make up its mind. */
  changes: 4,
  /** The longest it stands up and stares, presses itself flat, or stands with its head up (s): then a real one has gone, or gone on feeding. (Pressed, a hare waits longest: until whoever stands there leaves, or it slips away.) */
  holds: { stand: 18, press: 32, alert: 30 } as Record<string, number>,
  /** The same small habit begun so many times within so many seconds: one shakes the water off once. */
  fidgets: 3, fidgetsIn: 12,
};

/** In a trot or a run, a frame or two of a fault is not seen; a jump is. Seconds a fault has to last to count. */
const LASTS = { solid: 0.05, sunk: 0.12, floats: 0.12, jump: 0, jolt: 0, snap: 0, spin: 0, shakes: 0, slides: 0.25, stuck: 0, wet: 0.3, climbs: 0, skates: 0.3, dithers: 0, stares: 0, fidgets: 0 } as const;
export type Fault = keyof typeof LASTS;
export const FAULTS = Object.keys(LASTS) as Fault[];
export const SAYS: Record<Fault, string> = {
  solid: 'body inside a trunk, stone or wall', sunk: 'feet in the ground', floats: 'feet above the ground', jump: 'jumps from one place to another', jolt: 'stops or starts dead', snap: 'turns in one jerk',
  spin: 'spins on the spot', shakes: 'shakes to and fro', slides: 'slides sideways', stuck: 'wants to go and gets nowhere', wet: 'walks in deep water (fish: out of it)', climbs: 'goes up walls', skates: 'feet slip over the ground',
  dithers: 'cannot make up its mind', stares: 'stands and stares for good', fidgets: 'shakes or scratches without end',
};
/** How much of the time it is watched an animal may show a fault (0: never). The eye forgives a foot now and then where the ground breaks, nothing else. */
export const ALLOWED: Partial<Record<Fault, number>> = { sunk: 0.02, floats: 0.02, skates: 0.1 };

export interface Event { fault: Fault; from: number; to: number; seconds: number; /** So many times the limit; for the lasting ones, seconds. */ worst: number; /** The sample where it was worst. */ at: number }

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Either so or not: the worst of these is the one that lasts longest (seconds). */
export const LASTING: ReadonlySet<Fault> = new Set<Fault>(['solid', 'stuck']);
const GOES = new Set(['walk', 'flee', 'lead', 'hunt', 'stalk', 'charge']);

/** For each fault, how bad each sample is (over 1: a fault). */
export const judge = ({ kind, samples: s }: Track): Record<Fault, Float32Array> => {
  const able = ABLE[kind] ?? ABLE.deer, L = LIMITS, n = s.length;
  const out = Object.fromEntries(FAULTS.map((f) => [f, new Float32Array(n)])) as Record<Fault, Float32Array>;
  const walks = kind !== 'fish' && kind !== 'bird';
  /** The first sample no older than `seconds` before i. */
  const since = (i: number, seconds: number): number => { let k = i; while (k > 0 && s[i].t - s[k - 1].t <= seconds) k--; return k; };
  const turns: number[] = [], begun: { what: string; t: number }[] = [];
  let held = 0;
  let shook: number[] = [], lastTurn = 0, lastVx = 0, lastVz = 0, jumped = true, aloft = 0;

  for (let i = 0; i < n; i++) {
    const a = s[i], grounded = a.air !== null && a.air >= 0;
    out.solid[i] = a.inside && a.inside !== '?' ? 2 : 0;
    if (kind === 'fish') out.wet[i] = a.depth < 0.12 ? 2 : 0;
    else if (grounded) out.wet[i] = a.depth / able.wade;

    const known = a.feet.filter((f) => f.ground !== null);
    if (grounded && known.length) {
      const over = known.map((f) => f.y - f.ground! - a.air!);
      out.sunk[i] = Math.max(0, -Math.min(...over)) / L.sunk;
    }
    if (i === 0) continue;
    const b = s[i - 1], dt = Math.max(1e-3, a.dt), dx = a.x - b.x, dz = a.z - b.z, dy = a.y - b.y, far = Math.hypot(dx, dz), v = far / dt;
    if (grounded && a.air! < 0.02 && known.length) {
      const over = Math.max(0, Math.min(...known.map((f) => f.y - f.ground!)));
      aloft = over > L.afloat ? aloft + dt : 0;
      out.floats[i] = v < able.bounds ? over / L.afloat : Math.max(over / (L.afloat + able.tuck), aloft / L.aloft);
    } else aloft = 0;

    // --- its mind ---
    if (a.state !== b.state) { turns.push(a.t); held = 0; } else held += a.dt;
    while (turns.length && a.t - turns[0] >= 1) turns.shift();
    out.dithers[i] = turns.length / (L.changes + 1) * 1.01;
    out.stares[i] = held / (L.holds[a.state] ?? Infinity);
    if (a.habit && (a.habit !== b.habit || (a.habitFor ?? 0) < (b.habitFor ?? 0))) begun.push({ what: a.habit, t: a.t });
    while (begun.length && a.t - begun[0].t > L.fidgetsIn) begun.shift();
    out.fidgets[i] = begun.filter((h) => h.what === a.habit).length / (L.fidgets + 1) * 1.01;

    // --- jumps ---
    const level = far / (able.run * dt + L.leap);
    const leaps = a.air === null || a.air > 0 || (b.air ?? 0) > 0;
    const rise = Math.abs(dy) / (leaps ? 9 * dt + L.leap : L.steep * far + 2.5 * dt + L.leap);
    out.jump[i] = Math.max(level, kind === 'fish' || kind === 'bird' ? Math.abs(dy) / (9 * dt + L.leap) : rise);
    const vx = dx / dt, vz = dz / dt;
    if (!jumped && level <= 1) out.jolt[i] = Math.hypot(vx - lastVx, vz - lastVz) / ((L.jolt + L.joltRate * dt) * (kind === 'fish' ? 2 : 1));
    const turned = wrap(a.yaw - b.yaw);
    out.snap[i] = Math.abs(turned) / (able.turn * dt + L.snap);

    // --- to and fro: the nose, and the way it goes ---
    const rate = turned / dt;
    if (Math.abs(rate) > L.shakeRate) { if (lastTurn && Math.sign(rate) !== lastTurn) shook.push(a.t); lastTurn = Math.sign(rate); }
    if (level > 1 || jumped) { lastVx = level > 1 ? 0 : vx; lastVz = level > 1 ? 0 : vz; } // after a jump its pace begins anew
    else if (v > 0.4) { if (vx * lastVx + vz * lastVz < 0) shook.push(a.t); lastVx = vx; lastVz = vz; } else if (v < 0.05) { lastVx = 0; lastVz = 0; } else { lastVx = vx; lastVz = vz; }
    jumped = level > 1;
    shook = shook.filter((t) => a.t - t < 1);
    out.shakes[i] = shook.length / (L.shakes + 1);

    // --- sideways ---
    if (kind !== 'bird' && v > L.asideFrom && level <= 1) out.slides[i] = Math.abs(wrap(Math.atan2(dx, dz) - a.yaw)) / L.aside;

    // --- on the spot ---
    const k3 = since(i, L.spinWithin);
    if (k3 < i && a.state !== 'arrive') {
      let round = 0, reach = 0;
      for (let k = k3 + 1; k <= i; k++) { round += wrap(s[k].yaw - s[k - 1].yaw); reach = Math.max(reach, Math.hypot(s[k].x - s[k3].x, s[k].z - s[k3].z)); }
      if (reach < L.spinOn) out.spin[i] = Math.abs(round) / L.spin;
    }
    const k1 = since(i, L.stuckFor);
    if (a.t - s[k1].t > L.stuckFor * 0.9 && kind !== 'fish') {
      let wants = true, reach = 0;
      for (let k = k1; k <= i; k++) { wants &&= GOES.has(s[k].state) && (s[k].goal ?? 0) > L.arrived; reach = Math.max(reach, Math.hypot(s[k].x - s[k1].x, s[k].z - s[k1].z)); }
      if (wants) out.stuck[i] = reach < L.stuck ? 2 : 0;
    }
    if (walks && !leaps) {
      const k0 = since(i, L.climbs);
      let path = 0;
      for (let k = k0 + 1; k <= i; k++) path += Math.hypot(s[k].x - s[k - 1].x, s[k].z - s[k - 1].z);
      const up = a.y - s[k0].y;
      if (up > L.height) out.climbs[i] = up / Math.max(0.05, path) / L.steep;
    }

    // --- the foot that carries stays where it is ---
    if (walks && a.feet.length === b.feet.length && known.length && v > L.skatesFrom && level <= 1) {
      let slip = Infinity;
      a.feet.forEach((f, k) => {
        const g = b.feet[k];
        if (f.ground === null || g.ground === null || f.y - f.ground > L.bears || g.y - g.ground > L.bears) return;
        slip = Math.min(slip, Math.hypot(f.x - g.x, f.z - g.z) / dt);
      });
      if (slip < Infinity) out.skates[i] = slip / v / L.skates;
    }
  }
  return out;
};

/** Faults that lasted long enough to be seen, each with its worst moment. */
export const eventsOf = (track: Track): Event[] => {
  const all: Event[] = [], { samples: s } = track, bad = judge(track);
  for (const fault of FAULTS) {
    let from = -1, last = -1, at = -1, worst = 0, held = 0;
    const long = LASTING.has(fault);
    const close = () => { if (from >= 0 && held >= LASTS[fault]) all.push({ fault, from, to: last, seconds: held, worst: long ? held : worst, at: long ? (from + last) >> 1 : at }); from = -1; };
    for (let i = 0; i < s.length; i++) {
      const w = bad[fault][i];
      // Gone for a frame or two and back again is one fault, not two.
      if (from >= 0 && s[i].t - s[last].t > 0.15) close();
      if (w <= 1) continue;
      if (from < 0) { from = i; worst = 0; held = 0; }
      held += s[i].dt; last = i;
      if (w > worst) { worst = w; at = i; }
    }
    close();
  }
  return all;
};

export interface Verdict { kind: string; /** Seconds all of a kind were watched, and near enough to judge their feet and what they are in. */ watched: number; judged: number; faults: Partial<Record<Fault, { times: number; share: number; worst: number; ok: boolean }>> }

/** All tracks of a kind as one line. */
export const verdictOf = (kind: string, tracks: Track[]): Verdict => {
  const mine = tracks.filter((t) => t.kind === kind), sum = (of: (s: Sample) => number) => mine.reduce((n, t) => n + t.samples.reduce((m, s) => m + of(s), 0), 0);
  const watched = sum((s) => s.dt), faults: Verdict['faults'] = {};
  for (const e of mine.flatMap(eventsOf)) {
    const f = faults[e.fault] ??= { times: 0, share: 0, worst: 0, ok: false };
    f.times++; f.share += e.seconds / Math.max(1e-6, watched); f.worst = Math.max(f.worst, e.worst);
  }
  for (const [name, f] of Object.entries(faults)) f.ok = f.share <= (ALLOWED[name as Fault] ?? -1);
  return { kind, watched, judged: sum((s) => (s.inside === '?' ? 0 : s.dt)), faults };
};

/** Of the time a walker was watched, the share in which its feet could be judged: it was drawn, and on solid land. */
export const judgedShare = (tracks: Track[]): number => {
  let all = 0, seen = 0;
  for (const { kind, samples } of tracks) for (const s of samples) if (s.air !== null || (kind !== 'fish' && kind !== 'bird')) { all += s.dt; if (s.feet.length) seen += s.dt; }
  return all ? seen / all : 1;
};
/** Less than this says nothing about how a kind walks. */
export const ENOUGH = 0.5;
