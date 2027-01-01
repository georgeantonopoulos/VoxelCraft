import type { Stage } from '@features/creatures/wildlife/nesting';
import type { Agent } from '@features/creatures/wildlife/wildlifeSim';
import { SavedList } from '@state/savedList';
import type { Print } from '@features/terrain/logic/tracks';
import { WATER_LEVEL } from '@/constants';

/**
 * The field notes: a page for every living thing one can meet, and for old
 * things in the land, and on it what it has been seen to do. Declared here once; the watcher (`FieldNotes.tsx`)
 * and the pages (`FieldJournal.tsx`) only read this table.
 */

/** What the watcher sees of one animal. */
export interface Sight { /** In a nest box: how far they are there. */ nest?: Stage; /** An owl that small birds have found. */ scolded?: boolean; state: string; agent: Agent }

export interface Deed {
  id: string;
  /** What is written once it has been seen. */
  seen: string;
  /** What stands there until then: where to look. */
  hint: string;
  when: (s: Sight) => boolean;
  /** Read from the ground instead, off one of these prints; can be known before the animal itself is met. */
  prints?: readonly Print[];
  /** Lived through with one that knows the player, not looked on at: `friends.ts` writes it. */
  shared?: boolean;
}

export interface JournalPage {
  name: string;
  /** Written when it is first met. */
  about: string;
  /** Where to look for one that has not been met. */
  hint: string;
  /** How near it must be to be known (metres). */
  near: number;
  deeds: readonly Deed[];
  /** Worlds it does not live in: it has no page there. */
  notIn?: readonly string[];
}

const eats = (s: Sight) => s.state === 'graze' && s.agent.head > 0.6;
const sucks = (s: Sight) => s.agent.habit?.what === 'suck';
const plays = (s: Sight) => !!s.agent.play && !s.agent.play.wait;
/** What its tracks tell. */
const track = (seen: string, ...prints: Print[]): Deed => ({ id: 'track', seen, hint: 'Look for its tracks in snow or sand.', when: () => false, prints });
/** What one learns only from an animal that comes to the hand. */
const hand = (seen: string, hint: string): Deed => ({ id: 'hand', seen, hint, when: () => false, shared: true });
/** Written once a friend has lain down by a fire. */
const WARM: Deed = { id: 'warm', seen: 'Lay down beside the fire, and stayed.', hint: 'Sit still by a fire with a friend.', when: () => false, shared: true };
/** Written once a friend has brought a stick back. */
const FETCH: Deed = { id: 'fetch', seen: 'Ran after a stick and laid it at your feet.', hint: 'Throw a stick for a friend.', when: () => false, shared: true };
const inState = (...states: string[]) => (s: Sight) => states.includes(s.state);

export const ANIMAL_PAGES = {
  deer: {
    name: 'Deer', near: 38, hint: 'Something tall grazes in open country.',
    about: 'They keep their heads down and one eye on you.',
    deeds: [
      { id: 'drink', seen: 'Comes down to the water when it is thirsty.', hint: 'Follow one until it is thirsty.', when: inState('drink') },
      { id: 'rest', seen: 'Stands under the trees at night and in the rain.', hint: 'Where does it go when it rains?', when: inState('rest') },
      { id: 'dusk', seen: 'Comes out of the wood at dawn and dusk to graze in the open.', hint: 'Where do they stand when the sun is low?', when: (s) => !!s.agent.out },
      { id: 'nose', seen: 'Lifts its nose: the wind has told it about you before its eyes could.', hint: 'Stand where the wind blows from you to it.', when: (s) => !!s.agent.nosing },
      { id: 'flee', seen: 'Bolts when you come too near, and takes the others along.', hint: 'Come too close, once.', when: inState('flee') },
      { id: 'fawn', seen: 'A fawn drinks from its mother, tail going, and she looks round at it.', hint: 'Stay far off and watch a doe that has a spotted fawn with her.', when: sucks },
      { id: 'play', seen: 'Fawns race round their mothers for no reason at all.', hint: 'The young ones never stand still for long.', when: plays },
      hand('Ate berries from your hand, once you stood still for long enough.', 'Hold out berries and keep very still.'),
      WARM,
      track('Two narrow slots side by side, set down lightly, left and right.', 'hoof'),
    ],
  },
  hare: {
    name: 'Hare', near: 22, hint: 'Something small sits very still in the grass.',
    about: 'Sits, nibbles, moves on in a few hops.',
    deeds: [
      { id: 'eat', seen: 'Crops the grass short where it feeds.', hint: 'Keep still and let it feed.', when: eats },
      { id: 'box', seen: 'Two stand up and drum at each other with their forepaws, then one runs and the other after it.', hint: 'Watch them from far off when the sun is low.', when: (s) => s.state === 'box' && s.agent.habit?.what === 'box' },
      { id: 'still', seen: 'Freezes first and hopes you have not seen it.', hint: 'Let it notice you.', when: inState('press', 'alert') },
      { id: 'flee', seen: 'Runs in a zigzag, so nothing can follow.', hint: 'What does it do when it is found out?', when: inState('flee') },
      hand('Stood up on its hind legs for the berries you held out.', 'It likes berries, and somebody who keeps still.'),
      WARM,
      track('Two small round prints, and in front of them two long ones. The hind feet land first.', 'hareHind', 'hareFore'),
    ],
  },
  boar: {
    name: 'Boar', near: 32, hint: 'Something heavy turns the soil under the trees.',
    about: 'Never alone, and not easily moved.',
    deeds: [
      { id: 'root', seen: 'Digs for roots and acorns with its snout.', hint: 'Watch it at its meal.', when: eats },
      { id: 'drink', seen: 'Comes down to the water with the others.', hint: 'It gets thirsty too.', when: inState('drink') },
      { id: 'charge', seen: 'Rushes at those who come too near, to scare them off.', hint: 'It has a warning for those who come too near.', when: inState('charge') },
      { id: 'young', seen: 'The young have stripes. They all want to drink at once.', hint: 'Look for the small striped ones, and stay far off.', when: sucks },
      hand('Took berries from your hand, grunting all the while.', 'Even a boar can be won over with berries.'),
      WARM,
      track('Broad, blunt hooves, with two small claws pressed in behind them.', 'boar'),
    ],
  },
  fox: {
    name: 'Fox', near: 34, hint: 'Something red walks alone, near the hares.',
    about: 'Goes its own way, and is mostly hungry.',
    deeds: [
      { id: 'stalk', seen: 'Creeps up on a hare, belly to the ground.', hint: 'Watch it when hares are about.', when: inState('stalk') },
      { id: 'hunt', seen: 'Runs after hares and never seems to catch one.', hint: 'See how the hunt ends.', when: inState('hunt') },
      { id: 'round', seen: 'Trots the same way round, again and again. Where it has passed, it will pass.', hint: 'Follow it from far off, and see where it goes next.', when: (s) => s.state === 'walk' && (s.agent.laps ?? 0) > 0 },
      { id: 'pounce', seen: 'Listens for mice, then leaps and comes down nose first.', hint: 'It eats smaller things as well.', when: (s) => s.state === 'pounce' && (s.agent.air ?? 0) > 0.15 },
      hand('Took a roast fish from your fingers, very carefully.', 'It smells a roast fish from far off.'),
      WARM,
      FETCH,
      track('Small neat paws, one before the other, as if along a string.', 'fox'),
    ],
  },
  wolf: {
    name: 'Wolf', near: 60, notIn: ['SKY_ISLANDS'], hint: 'Listen at dusk in cold country.',
    about: 'Never alone. It has seen you long before you see it.',
    deeds: [
      { id: 'file', seen: 'Walks in single file, each in the steps of the one before.', hint: 'See how they travel.', when: (s) => s.state === 'walk' && Math.hypot(s.agent.vx, s.agent.vz) > 0.8 },
      { id: 'howl', seen: 'One begins to howl at dusk, and the others join in.', hint: 'Stay near until the light goes.', when: (s) => s.agent.call !== undefined },
      { id: 'shadow', seen: 'Follows you in the dark to see who you are. Fire keeps it away.', hint: 'What does it do when you walk at night?', when: inState('shadow') },
      { id: 'hunt', seen: 'Runs after deer until it is spent, and mostly goes hungry.', hint: 'Watch them when deer are about.', when: inState('hunt') },
      hand('Came out of the dark for a roast fish, and stayed.', 'One of them may come for a roast fish. It takes patience.'),
      WARM,
      FETCH,
      track('A paw as broad as a hand, claws and all. One trail may be five of them.', 'wolf'),
    ],
  },
  bird: {
    name: 'Songbird', near: 24, hint: 'Listen by day, and look up.',
    about: 'Flies in a small flock and lands all together.',
    deeds: [
      { id: 'branch', seen: 'Rests high on a branch, all through rain and night.', hint: 'Find where it sits.', when: ({ agent: a }) => !!a.sat && !!a.spot?.high && !a.spot.hand },
      { id: 'ground', seen: 'Comes down to the ground to feed.', hint: 'See it on the ground.', when: ({ agent: a }) => !!a.sat && a.spot?.high === false },
      { id: 'feast', seen: 'Comes for berries I lay out, and lets me stand a little nearer each time.', hint: 'It might come for berries on a table or a shelf.', when: ({ agent: a }) => !!a.sat && !!a.spot?.feast && !a.spot.feast.gone },
      { id: 'hand', seen: 'Stood on my hand and ate from it. It weighs nothing.', hint: 'Once it knows me well, it might take berries from a quiet hand.', when: ({ agent: a }) => !!a.sat && !!a.spot?.hand },
      { id: 'nest', seen: 'Moved into the box I hung, and brought up its young there.', hint: 'It would live in a box with a round hole, high on a trunk.', when: (s) => s.nest === 'feed' || s.nest === 'leave' },
      { id: 'seed', seen: 'Carries tree seeds away. Some of them grow.', hint: 'It takes something with it from the trees.', when: ({ agent: a }) => !a.sat && a.seedOf !== undefined },
    ],
  },
  owl: {
    name: 'Tawny owl', near: 22, hint: 'By day small birds know where it sleeps. By night, listen.',
    about: 'Sits still on a bough, the colour of the bark, and turns its whole head to look.',
    deeds: [
      { id: 'asleep', seen: 'Sleeps through the day with its eyes shut.', hint: 'Find it by day, and do not wake it.', when: ({ agent: a }) => !!a.sat && a.head > 0.9 },
      { id: 'scolded', seen: 'Small birds gather round and scold it. It hardly minds.', hint: 'Follow the noise of angry little birds.', when: ({ agent: a, scolded }) => !!a.sat && !!scolded },
      { id: 'glide', seen: 'Glides low over the grass, and no wing is heard.', hint: 'Be out in the open at dusk.', when: ({ agent: a, state }) => state === 'fly' && a.amp < 0.3 },
      { id: 'mouse', seen: 'Drops into the grass on a mouse.', hint: 'Watch one hunt.', when: ({ agent: a }) => !!a.sat && a.spot?.high === false },
    ],
  },
  butterfly: {
    name: 'Butterfly', near: 7, hint: 'Look low over the flowers on a dry day.',
    about: 'Never flies straight, and is gone when it rains.',
    deeds: [
      { id: 'feed', seen: 'Drinks from a flower with its wings held up.', hint: 'Wait by the flowers.', when: ({ agent: a }) => !!a.sat && !!a.spot?.flower },
      { id: 'pollen', seen: 'Carries pollen to the next flower of the same kind, and new ones grow there.', hint: 'See it leave a flower.', when: ({ agent: a }) => !a.sat && !!a.pollen },
    ],
  },
  fish: {
    name: 'River fish', near: 11, notIn: ['SKY_ISLANDS'], hint: 'Stand by deep water, or go in.',
    about: 'Goes about in a small school, not far below the surface.',
    deeds: [
      { id: 'leap', seen: 'Leaps right out of the water.', hint: 'Watch the surface for a while.', when: ({ agent: a }) => a.vy !== 0 && a.y > WATER_LEVEL },
      { id: 'dart', seen: 'Darts off when a shadow falls on it.', hint: 'Swim up to it.', when: ({ agent: a }) => Math.hypot(a.vx, a.vz) > 3 },
    ],
  },
  trout: {
    name: 'Trout', near: 9, notIn: ['SKY_ISLANDS'], hint: 'Watch the river for a ring that nobody made.',
    about: 'Dark spots, a few red ones. It has a place in the river and keeps it, head to the current.',
    deeds: [
      { id: 'rise', seen: 'Comes up for what drifts on the water, and leaves a ring. Most of all in the half-light and in rain.', hint: 'Sit by the river when the light goes.', when: ({ agent: a }) => a.rose !== undefined && a.rose > 0.4 },
      { id: 'hide', seen: 'Is gone in a flash, and back in the same place before long.', hint: 'Step up to the water.', when: ({ agent: a }) => a.acts === 'flee' },
      { id: 'after', seen: 'Follows the feather on a line up to the top, and thinks about it.', hint: 'Cast beside its ring, not on top of it.', when: ({ agent: a }) => !!a.lured },
    ],
  },
  pike: {
    name: 'Pike', near: 9, notIn: ['SKY_ISLANDS'], hint: 'Look along the bank under water, where nothing moves.',
    about: 'Long, spotted and quite alone. You take it for a sunken branch.',
    deeds: [
      { id: 'lurk', seen: 'Hangs still above the bed and waits. Only its fins move.', hint: 'Keep your distance and watch it.', when: (s) => s.state === 'lurk' && Math.hypot(s.agent.vx, s.agent.vz) < 0.1 },
      { id: 'strike', seen: 'Is suddenly there when small fish come by. It mostly misses.', hint: 'What is it waiting for?', when: inState('strike') },
    ],
  },
  rootling: {
    name: 'Rootling', near: 20, hint: 'It finds you, not the other way round.',
    about: 'A bundle of roots that has got up and walked.',
    deeds: [
      { id: 'lead', seen: 'Walks ahead and waits for you when you fall behind.', hint: 'Go along with it.', when: inState('lead') },
      { id: 'burrow', seen: 'Goes back into the soil at the hollow it wanted you to find.', hint: 'Go with it to the end.', when: inState('burrow') },
    ],
  },
} satisfies Record<string, JournalPage>;

const flower = (name: string, about: string, hint: string): JournalPage => ({ name, about, hint, near: 2.6, deeds: [] });

/** Worlds without a desert. */
const NO_DESERT = ['SKY_ISLANDS', 'FROZEN', 'LUSH'];

export const FLOWER_PAGES = {
  daisy: flower('Daisy', 'Closes its petals at night and in the rain.', 'Small and white, in the open meadow.'),
  buttercup: flower('Buttercup', 'Shines as if it were wet, even when it is dry.', 'Small and yellow, in the open meadow.'),
  poppy: flower('Poppy', 'Four thin petals that never lie flat.', 'Red, in warm and open country.'),
  cornflower: flower('Cornflower', 'The bluest thing in the meadow.', 'Blue, standing above the grass.'),
  knapweed: { ...flower('Knapweed', 'A purple brush on a hard dark bud.', 'Purple, in rough grass.'), notIn: ['SKY_ISLANDS'] },
  bluebell: flower('Bluebell', 'All its bells hang to one side.', 'Blue, but only under trees.'),
  anemone: flower('Wood anemone', 'Flowers before the wood gets too dark, and shuts at night.', 'White, on the floor of the woods.'),
  brittlebush: { ...flower('Brittlebush', 'Its leaves wear a coat of white felt against the sun.', 'A silvery bush with yellow flowers, in the desert.'), notIn: NO_DESERT },
  needlegrass: { ...flower('Needlegrass', 'Looks dead. It is only waiting for rain.', 'Dry tufts, where nothing else will grow.'), notIn: NO_DESERT },
  ribbonweed: { ...flower('Ribbon weed', 'It always shows which way the water runs. Small fish hide in it, and so does the pike.', 'Long green leaves, under water.'), notIn: ['SKY_ISLANDS'] },
  bramble: flower('Bramble', 'It keeps its fruit behind thorns, and shares it with everybody.', 'Dark berries, where the wood ends.'),
  sedge: { ...flower('Sedge', 'Its blades have edges. It holds the bank together when the water is high.', 'Long green tufts, at the water.'), notIn: ['SKY_ISLANDS'] },
  fanpalm: { ...flower('Fan palm', 'A palm that never bothered to grow a trunk. The old fans stay on, dry and rattling.', 'Green fans, along brooks and rivers.'), notIn: ['SKY_ISLANDS'] },
  laurel: { ...flower('Laurel', 'Green all year. Break a leaf and it smells of somebody\'s kitchen.', 'Dark thickets, along brooks and rivers.'), notIn: ['SKY_ISLANDS'] },
  fern: flower('Fern', 'No flowers at all. It likes the shade more than the sun.', 'Green and feathered, under trees.'),
} satisfies Record<string, JournalPage>;

/** Old things in the land. */
export const PLACE_PAGES = {
  stones: {
    name: 'Standing stones', near: 48, hint: 'Something stands on the open hilltops that no wind put there.',
    about: 'Someone set them on end, long ago, and left.',
    deeds: [
      { id: 'inside', seen: 'From the middle, every stone turns its broad side to you.', hint: 'Go and stand in the middle.', when: inState('inside') },
      { id: 'low', seen: 'When the sun is low their shadows reach far down the hill.', hint: 'Come when the sun is low.', when: inState('low') },
      { id: 'night', seen: 'At night they are the palest thing on the hill.', hint: 'Come back after dark.', when: inState('night') },
    ],
    notIn: ['SKY_ISLANDS'],
  },
  heart: {
    name: 'The Heart', near: 140, hint: 'In every land one tree is older than the land. You will see it from far off.',
    about: 'Seven trunks grown into one. No leaf on it, and no moss of this age.',
    deeds: [
      { id: 'close', seen: 'Put your hand on the bark. It is not as cold as dead wood should be.', hint: 'Go up to it.', when: inState('close') },
      { id: 'lit', seen: 'Give one root light, and one limb remembers.', hint: 'It is listening for seven hollows.', when: inState('lit') },
      { id: 'awake', seen: 'It is in leaf. The whole land is a little louder.', hint: 'Seven roots, seven lights.', when: inState('awake') },
    ],
  },
} satisfies Record<string, JournalPage>;

const find = (name: string, about: string, hint: string): JournalPage => ({ name, about, hint, near: 0, deeds: [], notIn: ['SKY_ISLANDS'] });

/** Small old things lying at the standing stones: written down when they are taken up (`finds.ts`), in the order of FIND_SHADER's uKind. */
export const FIND_PAGES = {
  flute: find('Bone flute', 'Cut from the wing of a large bird. Five holes, worn smooth by somebody\u2019s fingers.', 'Someone made music up there. Search the grass by the standing stones.'),
  comb: find('Antler comb', 'Two teeth are gone. It was used for a long time after that.', 'Someone let down their hair up there. Search the grass by the standing stones.'),
  amber: find('Amber', 'Resin from a tree nobody has ever seen. A gnat stopped in it to rest.', 'Something there is warm to the touch. Search the grass by the standing stones.'),
  whorl: find('Spindle whorl', 'A weight for spinning wool. The lines are only there because someone liked them.', 'A round stone with a hole in it. Search the grass by the standing stones.'),
  arrowhead: find('Flint arrowhead', 'Struck thin from both sides, and still sharp.', 'Something sharp was lost there. Search the grass by the standing stones.'),
} satisfies Record<string, JournalPage>;

/** What lives in the dark (shown by CaveLife). */
export const CAVE_PAGES = {
  bat: {
    name: 'Bat', near: 14, hint: 'Something hangs in the dark, under the ground.',
    about: 'They sleep head down, close together, wrapped in their own hands.',
    deeds: [
      { id: 'flit', seen: 'A light, or a loud step, and the whole roof takes wing. They settle again when it is quiet.', hint: 'Come near with a torch.', when: inState('flit') },
      { id: 'leave', seen: 'At dusk they stream out of a crack in the ground, one after another.', hint: 'Look for a crack between low stones, and wait there for dusk.', when: inState('leave') },
      { id: 'hunt', seen: 'All night they catch what dances over grass and water, and round a flame.', hint: 'Where do they go at night?', when: inState('hunt') },
    ],
    notIn: ['SKY_ISLANDS'],
  },
  glowworm: {
    name: 'Glow-worm', near: 7, hint: 'There are stars where no sky is.',
    about: 'Each lets down threads with drops of glue on them, and shines. What flies to the light stays.',
    deeds: [
      { id: 'dark', seen: 'They put out their light when a flame or a body comes near, the nearest first.', hint: 'Hold a torch up to them.', when: inState('dark') },
    ],
    notIn: ['SKY_ISLANDS'],
  },
} satisfies Record<string, JournalPage>;

/** What lives at the edge of still and slow water (`creatures/frogs`). */
export const BANK_PAGES = {
  frog: {
    name: 'Frog', near: 6, hint: 'Something small sits at the edge of the river and does not move.',
    about: 'It sits there as if it were a leaf. Only its throat goes in and out.',
    deeds: [
      { id: 'leap', seen: 'One step too near and it is gone, with a plop. A moment later the next one, and the next.', hint: 'Walk along the bank.', when: inState('leap', 'dive') },
      { id: 'float', seen: 'It hangs in the water with only its eyes out, to see whether you have gone.', hint: 'Wait where one went in.', when: inState('float') },
      { id: 'sing', seen: 'At dusk they sing. One begins, the others fall in, and all stop at once when somebody comes.', hint: 'Sit quite still by the river at dusk, or in the rain.', when: inState('sing') },
    ],
    notIn: ['SKY_ISLANDS'],
  },
  demoiselle: {
    name: 'Demoiselle', near: 4.5, hint: 'Something blue flutters over the water on a sunny day.',
    about: 'A needle of blue metal with four dark wings, shut over its back. Now and then it opens them and claps them to again.',
    deeds: [
      { id: 'fly', seen: 'It flutters out over the water, and comes back to the same flower.', hint: 'Watch one that sits by the river.', when: inState('fly') },
      { id: 'whirl', seen: 'Two of them met, and went round and round each other until one gave up.', hint: 'Where several live, two will meet.', when: inState('whirl') },
      { id: 'hand', seen: 'It took the tip of my rod for a reed, and sat down on it.', hint: 'Hold a fishing rod by the river and keep quite still.', when: inState('hand') },
    ],
    notIn: ['SKY_ISLANDS'],
  },
} satisfies Record<string, JournalPage>;

export const PAGES: Record<string, JournalPage> = { ...ANIMAL_PAGES, ...BANK_PAGES, ...FLOWER_PAGES, ...CAVE_PAGES, ...PLACE_PAGES, ...FIND_PAGES };
/** The pages of one kind of world: animals, flowers, cave life, places, finds. */
export const pagesIn = (worldType: string | null | undefined): string[] => Object.keys(PAGES).filter((id) => !PAGES[id].notIn?.includes(worldType ?? ''));

/** A page begun, or a line on it: `deed` is missing for the first meeting. */
export interface Note { page: string; deed?: string; land?: string; at: number; /** Where a find lay: nothing lies there again. */ spot?: string }

export const journalKey = (seed: number, worldType: string): string => `vc-journal-v1-${seed}:${worldType}`;

const known = (n: Partial<Note>): n is Note => typeof n.page === 'string' && Object.hasOwn(PAGES, n.page) && typeof n.at === 'number'
  && (n.deed === undefined || PAGES[n.page].deeds.some((d) => d.id === n.deed));

export const journal = {
  kept: new SavedList<Note>(journalKey, (n) => (known(n) ? n : null), 200),
  met: (page: string): Note | undefined => journal.kept.all.find((n) => n.page === page && !n.deed),
  saw: (page: string, deed: string): boolean => journal.kept.all.some((n) => n.page === page && n.deed === deed),
  /** Writes a note, once; says whether it is new. */
  write(note: Note): boolean {
    if (note.deed ? journal.saw(note.page, note.deed) : journal.met(note.page)) return false;
    journal.kept.set([...journal.kept.all, note]);
    return true;
  },
};

/** What there is to write about an animal in plain view; null when it is all known. One thing at a time. */
export const newsOf = (page: string, sight: Sight): { deed?: Deed } | null => {
  const p = PAGES[page];
  if (!p) return null;
  if (!journal.met(page)) return {};
  const deed = p.deeds.find((d) => !journal.saw(page, d.id) && d.when(sight));
  return deed ? { deed } : null;
};

/** Whose print it is, and the line it has to tell, if that is not written yet. */
export const readPrint = (print: Print): { page: string; deed: Deed } | null => {
  for (const [page, p] of Object.entries<JournalPage>(ANIMAL_PAGES)) {
    const deed = p.deeds.find((d) => d.prints?.includes(print));
    if (deed) return journal.saw(page, deed.id) ? null : { page, deed };
  }
  return null;
};

/** Whether a thing is looked at: near enough, and close to the middle of the view (`dir` is a unit vector). */
export const inView = (eye: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, at: { x: number; y: number; z: number }, near: number, cone = 0.93): boolean => {
  const dx = at.x - eye.x, dy = at.y - eye.y, dz = at.z - eye.z, d = Math.hypot(dx, dy, dz);
  return d < near && (d < 0.5 || (dx * dir.x + dy * dir.y + dz * dir.z) / d > cone);
};

/** A land's name inside a sentence. */
export const landName = (biome: string | undefined): string => (biome && LANDS[biome]) || 'open country';
const LANDS: Record<string, string> = {
  THE_GROVE: 'the grove', PLAINS: 'the plains', JUNGLE: 'the jungle', SAVANNA: 'the savanna', MOUNTAINS: 'the mountains',
  BEACH: 'the shore', DESERT: 'the desert', RED_DESERT: 'the red desert', SNOW: 'the snow', ICE_SPIKES: 'the ice', SKY_ISLANDS: 'the sky islands',
};
