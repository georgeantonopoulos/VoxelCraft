/**
 * The story of the Grove (docs/THE_KEEPERS_PATH.md): what each Root Hollow asks
 * for, and the verse it gives back. Pure data and rules; `GroveStore` keeps
 * what was offered and which hollows woke.
 */

/** Hollows that must wake before the Heart can hear them. */
export const HOLLOWS_FOR_HEART = 7;

/** Lumina flora asked for by the 1st, 2nd, 3rd... hollow. */
const OFFERINGS: readonly number[] = [1, 3, 5, 5, 6, 6, 7];

/** What the next hollow asks, given how many are awake already. */
export const offeringFor = (hollowsAwake: number): number =>
  OFFERINGS[Math.min(Math.max(0, Math.floor(hollowsAwake)), OFFERINGS.length - 1)];

export interface Verse {
  title: string;
  lines: readonly string[];
}

/** One for each hollow, in the order they wake (whichever hollows those are). */
export const VERSES: readonly Verse[] = [
  {
    title: 'The Lumina',
    lines: [
      'Before the first stone cooled there was a light that did not burn.',
      'It ran beneath the soil like water in a root.',
      'Where it gathered, things grew. Where it flowed, things were joined.',
    ],
  },
  {
    title: 'The Weave',
    lines: [
      'The trees drank it, and grew old, and wise.',
      'Through their roots each forest could feel every other:',
      'when snow fell on the mountain, the marsh was cold.',
    ],
  },
  {
    title: 'The Keepers',
    lines: [
      'Some listened. They wore no crowns and built no walls.',
      'They walked the long roads and sang to tired roots.',
      'Take what is fallen, they said. Give back what is living.',
    ],
  },
  {
    title: 'The Bright Halls',
    lines: [
      'Then came those who wanted the light for themselves.',
      'They cut the roots to draw it up, and lit their halls with it,',
      'and the halls were very bright.',
    ],
  },
  {
    title: 'The Fading',
    lines: [
      'The Weave bled out through the cuts.',
      'One by one the groves went quiet, and no one heard them stop.',
      'The halls are gone. Only their black floors remain, far below.',
    ],
  },
  {
    title: 'The Rootlings',
    lines: [
      'Not everything forgot.',
      'Small things of bark and patience waited by the paths.',
      'They do not speak. They remember the way.',
    ],
  },
  {
    title: 'The Heart',
    lines: [
      'The oldest tree drank the most, and loved the most, and broke last.',
      'It has been dead for an age.',
      'It is not dead. Seven are singing. It turns, in its sleep, toward you.',
    ],
  },
];

/** The last page: written when the Heart wakes. */
export const WAKING: Verse = {
  title: 'The Waking',
  lines: [
    'It opened its leaves as if it had only blinked.',
    'Far off, under snow and sand and still water, every root heard.',
    'Take what is fallen. Give back what is living. You did.',
  ],
};

/** The verse the n-th woken hollow gave (n from 1), if it gave one. */
export const verseFor = (n: number): Verse | null => VERSES[n - 1] ?? null;
