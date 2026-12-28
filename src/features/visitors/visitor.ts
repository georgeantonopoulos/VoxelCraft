import type { Wanderer } from '@features/environment/logic/wanderers';

/**
 * The great shell and the wandering lights. A light that hears the shell stands
 * still and answers in another colour, a new one at every call. Once `from`
 * hollows are awake, a light that is called again and again comes nearer, and
 * at the third call down: it takes the shape of a cut stone, plays its lights
 * over the land, and is gone straight up in an instant. Then nobody answers
 * until the next night.
 *
 * Pure: `Visitors` keeps who heard what, `craftAt` says how far a visit has come
 * at a moment. The sky dome draws the lights, `Visitor.tsx` what comes down.
 */
export const VISITOR = {
  /** Hollows awake before a light dares to come. */
  from: 10,
  /** Calls to bring it down. */
  calls: 3,
  /** Seconds from the call to the answer, and until a light minds its own way again. */
  answers: 1.6, minds: 50,
  /** How far beside the middle of the view a light may stand and still be the one meant (radians). */
  meant: 0.62,
  /** Seconds: on its way down, taking shape, playing its lights, all dark and still. */
  comes: 8, forms: 5, plays: 21, still: 1.5,
  /** Gone in this long, and how long its line hangs in the air. */
  leaves: 0.16, line: 3.2,
  /** Where it stands: metres ahead, and above the highest thing under it. */
  ahead: 34, above: 13,
  /** Half its width (m). */
  size: 8.5,
  /** How high it is after `leaves` (m). */
  gone: 2400,
} as const;

export type Tint = readonly [number, number, number];
/** One after the other, call by call: fire, rose, violet, sea, sky. */
export const HUES: readonly Tint[] = [[1, 0.42, 0.07], [1, 0.13, 0.36], [0.46, 0.18, 1], [0.08, 1, 0.55], [0.12, 0.45, 1]];
/** Seconds in which one that stops listening goes out, and until it is out again on its own way. */
const DIMS = 0.8, WAKES = 4;
const PLAIN: Tint = [0.86, 0.95, 1];

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const ramp = (lo: number, hi: number, x: number): number => { const k = clamp01((x - lo) / (hi - lo)); return k * k * (3 - 2 * k); };
const mix = (a: Tint, b: Tint, k: number): Tint => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** What becomes of a call. `none`: no light in the sky to hear it; `past`: there are some, but none was looked at; `waits`: it is not done answering; `closed`: it would come down, but not here. */
export type Heard = 'none' | 'past' | 'waits' | 'colour' | 'nearer' | 'comes' | 'closed';

interface Answering { light: number; calls: number; /** When the last call was blown. */ at: number; x: number; y: number; z: number; shine: number; coming: boolean; /** Its size before this call and after it. */ was: number; is: number }
/** How a light is to be drawn now. */
export interface Dressed { x: number; y: number; z: number; light: number; tint: Tint; /** Against a wandering one. */ size: number; /** It stands where it was called, not where it would wander. */ stays: boolean }

export class Visitors {
  private heard: Answering | null = null;
  /** One that has stopped listening: it goes out where it stood, and comes out again on its own way. */
  private loose: { h: Answering; at: number } | null = null;
  /** The one that is down here, and since when. */
  visit: { light: number; at: number; way: [number, number, number]; size: number; hue: number } | null = null;
  /** They have been here tonight. */
  private been = false;

  /** The shell is blown at `t`. `look`: a unit vector; `lights`: as they stand now, dark ones too; `room`: could it be seen coming down here? */
  call(t: number, look: { x: number; y: number; z: number }, lights: readonly Wanderer[], hollowsAwake: number, room: () => boolean): Heard {
    if (this.visit) return 'waits';
    if (this.been) return 'none';
    let best = -1, near = Math.cos(VISITOR.meant), any = false;
    lights.forEach((l, i) => {
      const mine = this.heard?.light === i && this.mindful(t), from = mine ? this.heard! : l;
      if (!mine && (l.light < 0.12 || (this.loose?.h.light === i && t - this.loose.at < WAKES))) return;
      any = true;
      // The one that is listening already is meant before any other.
      const c = from.x * look.x + from.y * look.y + from.z * look.z + (mine ? 0.06 : 0);
      if (c > near) { near = c; best = i; }
    });
    if (best < 0) return any ? 'past' : 'none';
    const again = this.heard && this.heard.light === best && this.mindful(t) ? this.heard : null;
    if (again && t - again.at < VISITOR.answers + 1) return 'waits';
    if (again) { again.calls++; again.at = t; } else {
      const l = lights[best];
      if (this.heard) this.loose = { h: this.heard, at: t };
      this.heard = { light: best, calls: 1, at: t, x: l.x, y: l.y, z: l.z, shine: l.light, coming: false, was: 1, is: 1 };
    }
    const h = this.heard!;
    h.was = h.is;
    if (hollowsAwake < VISITOR.from) { h.is = Math.max(h.is, 2.4); return 'colour'; }
    h.is = Math.max(h.is, h.calls === 1 ? 3 : 4.6);
    if (h.calls < VISITOR.calls) return 'nearer';
    // It answers, and waits where it is for a better place.
    if (!room()) return 'closed';
    h.coming = true; h.is = 6.5;
    return 'comes';
  }

  /** How often the one that listens has been called. */
  get calls(): number { return this.heard?.calls ?? 0; }
  private mindful(t: number): boolean { return !!this.heard && t >= this.heard.at && t - this.heard.at < VISITOR.minds; }

  /** Day: whoever was here may come again the next night. */
  day(): void { if (!this.visit) { this.been = false; this.heard = this.loose = null; } }
  /** Another world, or it is over. */
  end(been: boolean): void { this.visit = null; this.heard = this.loose = null; this.been = been; }
  /** Time went on while nobody could look: nothing happened in it. */
  skip(seconds: number): void { for (const o of [this.visit, this.heard, this.loose]) if (o) o.at += seconds; }

  /** Nobody saw or heard the middle of a visit: it does the part it was in once more, so that light and sound go together. */
  anew(t: number): void {
    const v = this.visit, since = v ? t - v.at : 0;
    if (v && since < SILENT) v.at = t - (since < PLAYS ? 0 : PLAYS);
  }

  /** Time passes. Says when one sets out for the ground. */
  step(t: number): boolean {
    const h = this.heard;
    if (!h) return false;
    if (t < h.at - 1 || (t - h.at > VISITOR.minds && !h.coming)) { this.loose = t < h.at - 1 ? null : { h, at: t }; this.heard = null; return false; }
    if (!h.coming || this.visit || t - h.at < VISITOR.answers) return false;
    this.visit = { light: h.light, at: t, way: [h.x, h.y, h.z], size: h.was, hue: h.calls - 1 };
    return true;
  }

  /** The `i`-th light, dressed for the sky. */
  dress(i: number, l: Wanderer, t: number, out: Dressed): Dressed {
    out.x = l.x; out.y = l.y; out.z = l.z; out.light = l.light; out.tint = PLAIN; out.size = 1; out.stays = false;
    const v = this.visit;
    if (v) {
      const since = t - v.at;
      // The one that comes leaves the sky; the others look on, in its colour, and go out with it.
      out.light *= v.light === i ? 1 - ramp(0, 0.5, since) : 1 - ramp(OVER - 0.1, OVER, since);
      if (v.light === i) { out.x = v.way[0]; out.y = v.way[1]; out.z = v.way[2]; out.size = v.size; out.stays = true; out.light = 1 - ramp(0, 0.5, since); }
      // It sets out before its answer shows: from the colour it had into the new one.
      out.tint = v.light === i ? mix(hueAt(v.hue - 1), hueAt(v.hue), ramp(0, 0.5, since)) : mix(PLAIN, hueAt(v.hue + since * 0.25), ramp(1, 4, since));
      return out;
    }
    if (this.been) { out.light = 0; return out; }
    const h = this.heard;
    if (h?.light === i) return this.listens(h, t, out);
    const gone = this.loose?.h.light === i ? t - this.loose.at : -1;
    if (gone >= 0 && gone < DIMS) { this.listens(this.loose!.h, this.loose!.at, out).light *= 1 - ramp(0, DIMS, gone); return out; }
    if (gone >= 0) out.light *= ramp(DIMS, WAKES, gone);
    return out;
  }
  private listens(h: Answering, t: number, out: Dressed): Dressed {
    const since = t - h.at, k = ramp(VISITOR.answers, VISITOR.answers + 0.7, since), tires = 1 - ramp(VISITOR.minds - 3, VISITOR.minds, since);
    const before = h.calls > 1 ? hueAt(h.calls - 2) : PLAIN;
    out.x = h.x; out.y = h.y; out.z = h.z; out.stays = true;
    out.tint = mix(before, hueAt(h.calls - 1), k);
    // It swells with the answer, twice, like a breath.
    const breath = Math.exp(-(((since - VISITOR.answers - 0.6) / 0.35) ** 2)) + 0.6 * Math.exp(-(((since - VISITOR.answers - 1.7) / 0.45) ** 2));
    out.size = (h.was + (h.is - h.was) * ramp(VISITOR.answers, VISITOR.answers + 2.5, since)) * (1 + 0.6 * breath);
    out.light = (h.shine + (1 - h.shine) * Math.max(k, h.calls > 1 ? 1 : 0)) * tires;
    return out;
  }
}

/** Colours run on from one to the next. */
export const hueAt = (n: number): Tint => {
  const i = Math.floor(n), k = ramp(0.25, 0.75, n - i), m = HUES.length;
  return mix(HUES[((i % m) + m) % m], HUES[(((i + 1) % m) + m) % m], k);
};

const { comes, forms, plays, still, leaves, line } = VISITOR;
/** Seconds into a visit when it takes shape, begins to play, falls silent, goes; and when nothing is left of it. */
export const TAKES = comes, PLAYS = comes + forms, SILENT = PLAYS + plays, OVER = SILENT + still, END = OVER + leaves + line;

export interface Craft {
  /** 0 where it stood in the sky .. 1 over the land. */
  down: number;
  /** 0 a ball of light .. 1 a cut stone. */
  shape: number;
  /** How bright it plays, 0..1, and how far along the piece it is (s). */
  play: number; beat: number;
  /** The breath it takes before it goes. */
  gather: number;
  /** Metres above its place. */
  up: number;
  /** The line it leaves, 0..1. */
  trail: number;
  /** Gone. */
  away: boolean;
}
export const craftAt = (since: number): Craft => {
  const gone = since - OVER;
  return {
    down: 1 - (1 - ramp(0, comes * 1.02, since)) ** 1.7,
    shape: ramp(TAKES - 0.3, PLAYS, since),
    play: ramp(PLAYS - 0.6, PLAYS + 2, since) * (1 - ramp(SILENT - 0.5, SILENT + 0.15, since)),
    beat: Math.max(0, since - PLAYS),
    gather: ramp(SILENT + 0.3, OVER, since),
    // Not a start but a jump: nearly all of the way in the first frames.
    up: gone <= 0 ? 0 : VISITOR.gone * Math.min(1, gone / leaves) ** 2,
    trail: gone <= 0 ? 0 : Math.exp(-gone * 1.5) * (1 - ramp(leaves + line - 0.6, leaves + line, gone)),
    away: gone > leaves,
  };
};

