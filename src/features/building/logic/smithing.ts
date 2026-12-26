/**
 * Things from copper, the oldest way there is: nuggets are metal already, so
 * they only need heat to go soft and a stone to beat them flat. Two of them go
 * into a campfire's coals, glow after a few seconds, and are hammered into a
 * pair of straps on the fire's own stones; with a third they make a blade,
 * with a fourth a bell.
 * Pure rules; the picture is CopperInFire, the clicks come from InteractionHandler.
 */
export const SMITHING = {
  /** Seconds in the coals until they are soft. */
  heatSeconds: 8,
  /** How hot it still is once a cold nugget joins the others. */
  cooled: 0.5,
};

/** What comes of it: how many nuggets go in, how many blows, and its name. In this order, each with a nugget more than the one before. */
export const WORKS = {
  hinges: { copper: 2, blows: 5, name: 'a pair of hinges' },
  blade: { copper: 3, blows: 7, name: 'a blade' },
  bell: { copper: 4, blows: 9, name: 'a bell' },
} as const;
export type Work = keyof typeof WORKS;
const ORDER = Object.keys(WORKS) as Work[];
/** What one nugget more makes of it, if there is that much copper; at the end it begins again with two. */
export const nextWork = (work: Work, copper: number): Work => {
  const next = ORDER[ORDER.indexOf(work) + 1];
  return next && copper >= WORKS[next].copper ? next : ORDER[0];
};

export type LayResult = 'laid' | 'few' | 'already' | 'added' | 'taken';
export type BlowResult = 'cold' | 'beaten' | 'done';

/** One piece of work at a time: the copper stays the player's until the hinges are made, so rain on the fire loses nothing. */
export class Smithing {
  /** The fire it lies in, if any. */
  fire: string | null = null;
  /** 0 as found .. 1 glowing and soft. */
  heat = 0;
  blows = 0;
  /** What it will be. */
  work: Work = 'hinges';
  /** Where on the ring it was laid (radians round the fire, in the fire's own frame). */
  side = 0;

  get soft(): boolean { return this.heat >= 1; }
  get copper(): number { return WORKS[this.work].copper; }
  /** 0 as laid .. 1 finished. */
  get beaten(): number { return this.blows / WORKS[this.work].blows; }

  /** Two at first; each time more on the same fire puts one to them, and after the last leaves two again, until the first blow. */
  lay(fire: string, copper: number, side = 0): LayResult {
    if (this.fire === fire) {
      const next = nextWork(this.work, copper);
      if (this.blows > 0 || next === this.work) return 'already';
      this.work = next;
      if (next === ORDER[0]) return 'taken';
      this.heat = Math.min(this.heat, SMITHING.cooled);
      return 'added';
    }
    if (copper < WORKS.hinges.copper) return 'few';
    this.fire = fire; this.heat = 0; this.blows = 0; this.side = side; this.work = 'hinges';
    return 'laid';
  }

  /** Returns true at the moment it is hot enough. */
  warm(seconds: number): boolean {
    if (!this.fire || this.soft) return false;
    this.heat = Math.min(1, this.heat + seconds / SMITHING.heatSeconds);
    return this.soft;
  }

  strike(): BlowResult {
    if (!this.soft) return 'cold';
    if (++this.blows < WORKS[this.work].blows) return 'beaten';
    this.fire = null;
    return 'done';
  }

  /** The fire went out or its world was left. */
  leave(fire: string): void { if (this.fire === fire) this.fire = null; }
}
