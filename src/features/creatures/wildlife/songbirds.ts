import type { SpeciesName } from '../body/species';

/**
 * Who is in a flock of small birds (pure). Goldfinches keep to their own; blue tits go about with
 * the plain ones; and a robin bears no other robin near it, so there is never more than one.
 */
export type Songbird = Extract<SpeciesName, 'bird' | 'birdRobin' | 'birdBlueTit' | 'birdGoldfinch'>;

/** Who takes a nest box: of these four only the blue tit nests in a hole. */
export const NESTS_IN_BOX: Songbird = 'birdBlueTit';

/** The next one of a flock, by who is there already. */
export const joins = (flock: readonly (string | undefined)[], rand: () => number): Songbird => {
  const dice = rand();
  if (flock.includes('birdGoldfinch')) return 'birdGoldfinch';
  if (!flock.length && dice < 0.28) return 'birdGoldfinch';
  if (!flock.includes('birdRobin') && dice > 0.78) return 'birdRobin';
  return dice < 0.58 ? 'birdBlueTit' : 'bird';
};
