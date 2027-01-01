import type { Agent } from '@features/creatures/wildlife/wildlifeSim';
import type { Lure } from '@features/creatures/wildlife/trout';
import { Line } from './fishing';

/** The line of the player. `use` is what the button does; FishingLine puts it there. */
export const fishing = {
  line: new Line(),
  use: (): void => {},
  /** What the fish see of it, and the one that has just been pulled out. */
  lure: null as Lure | null,
  caught: null as Agent | null,
  out: (): boolean => fishing.line.state !== 'in',
};
