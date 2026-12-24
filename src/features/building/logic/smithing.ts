/**
 * Hinges from copper, the oldest way there is: nuggets are metal already, so
 * they only need heat to go soft and a stone to beat them flat. Two of them go
 * into a campfire's coals, glow after a few seconds, and are hammered into a
 * pair of straps on the fire's own stones. Pure rules; the picture is
 * CopperInFire, the clicks come from InteractionHandler.
 */
export const SMITHING = {
  /** Nuggets for one pair of hinges. */
  copper: 2,
  /** Seconds in the coals until they are soft. */
  heatSeconds: 8,
  blows: 5,
};

export type LayResult = 'laid' | 'few' | 'already';
export type BlowResult = 'cold' | 'beaten' | 'done';

/** One piece of work at a time: the copper stays the player's until the hinges are made, so rain on the fire loses nothing. */
export class Smithing {
  /** The fire it lies in, if any. */
  fire: string | null = null;
  /** 0 as found .. 1 glowing and soft. */
  heat = 0;
  blows = 0;
  /** Where on the ring it was laid (radians round the fire, in the fire's own frame). */
  side = 0;

  get soft(): boolean { return this.heat >= 1; }

  lay(fire: string, copper: number, side = 0): LayResult {
    if (this.fire === fire) return 'already';
    if (copper < SMITHING.copper) return 'few';
    this.fire = fire; this.heat = 0; this.blows = 0; this.side = side;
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
    if (++this.blows < SMITHING.blows) return 'beaten';
    this.fire = null;
    return 'done';
  }

  /** The fire went out or its world was left. */
  leave(fire: string): void { if (this.fire === fire) this.fire = null; }
}
