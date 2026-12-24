/**
 * What woken hollows give their Keeper: one gift each, in the order they wake,
 * whichever hollows those are. Counted from the hollows awake, never stored, so
 * a world from before the gifts has them too. Ask with `gifted` (GroveStore).
 */

export type GiftId = 'softStep' | 'nightEyes' | 'strongBack' | 'farSense' | 'riverFriend';

export interface Gift {
  id: GiftId;
  title: string;
  /** What it does, said to the player. */
  does: string;
}

export const GIFTS: readonly Gift[] = [
  { id: 'softStep', title: 'Soft step', does: 'Walk quietly, and animals let you come nearer' },
  { id: 'nightEyes', title: 'Night eyes', does: 'You see further in caves and in the dark of night' },
  { id: 'strongBack', title: 'Strong back', does: 'What you carry weighs half as much on you' },
  { id: 'farSense', title: 'Far sense', does: 'You feel sleeping hollows from twice as far' },
  { id: 'riverFriend', title: 'Friend of the river', does: 'You swim half as fast again' },
];

/** What each gift changes. */
export const GIFT = {
  /** Share of the usual distance at which animals mind a quiet walker. */
  softStep: 0.7,
  /** The Keeper's glow: how much stronger, how much further. And the eye itself: how much more it sees at night and underground. */
  glow: 1.8, glowReach: 3, night: 1.7, cave: 1.35,
  /** Share of a load's weight that is still felt. */
  strongBack: 0.5,
  /** How far the compass feels a hollow (m), without and with. */
  sense: 384, farSense: 768,
  swim: 1.5,
} as const;

/** The gift of the n-th woken hollow (n from 1), if it gave one. */
export const giftFor = (n: number): Gift | null => GIFTS[n - 1] ?? null;

export const hasGift = (id: GiftId, hollowsAwake: number): boolean => {
  const n = GIFTS.findIndex((g) => g.id === id);
  return n >= 0 && n < hollowsAwake;
};
