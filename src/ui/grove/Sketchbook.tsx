import React, { useEffect } from 'react';
import { ItemType } from '@/types';
import { WornPage } from './WornPage';
import { MADE_PICTURES } from './ItemPicture';
import type { MaterialId } from '@/state/MaterialsStore';
import { FORAGE, FORAGE_KINDS, MADE, MAKINGS, amountOf, isMade, someOf, type ForageKind, type MadeItem } from '@features/making/makings';
import { useSketchbookStore } from '@/state/SketchbookStore';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { useSettingsStore } from '@/state/SettingsStore';
import benchImg from '@/assets/sketches/bench.webp';
import piecesImg from '@/assets/sketches/pieces.webp';
import cornerImg from '@/assets/sketches/corner.webp';
import doorwayImg from '@/assets/sketches/doorway.webp';
import postsImg from '@/assets/sketches/posts.webp';
import roofImg from '@/assets/sketches/roof.webp';
import doorImg from '@/assets/sketches/door.webp';
import ropeImg from '@assets/items/rope.webp';
import hookImg from '@assets/items/hook.webp';
import raftImg from '@assets/items/raft.webp';
import kilnImg from '@assets/items/kiln.webp';
import hearthImg from '@assets/items/hearth.webp';
import copperImg from '@assets/items/copper.webp';
import bronzeImg from '@assets/items/bronze.webp';
import glassImg from '@assets/items/glass.webp';
import { ROPE } from '@features/rope/rope';
import { KILN } from '@features/kiln/kiln';
import { HEARTH } from '@features/hearth/hearth';

/**
 * The Keeper's building sketches: an old, worn sheaf of ink drawings on how
 * wood goes together. The drawings are ink-and-wash illustrations generated
 * from screenshots of the real pieces (captured with the test harness), so
 * they match what the player builds; the last page is an SVG diagram. Not a blueprint: each page shows one way pieces join
 * (a bench, a notched corner, a doorway, posts on a slope, a roof, a door,
 * what holds and what falls), so players can build whatever stands.
 * J opens it (or the pause screen's button); arrows or A/D turn pages.
 */

// --- Drawing helpers: an isometric ink sketch ---------------------------------

const INK = '#3a2a1b';
const INK_SOFT = 'rgba(58, 42, 27, 0.55)';
const WASH = 'rgba(120, 84, 48, 0.10)';
const WASH_DARK = 'rgba(80, 56, 32, 0.18)';

interface View { ox: number; oy: number; s: number }
type V3 = [number, number, number];

const iso = (v: View, [x, y, z]: V3): [number, number] => [v.ox + (x - z) * 0.866 * v.s, v.oy + (x + z) * 0.5 * v.s - y * v.s];

/** A log from a to b (world metres), radius r: body, and a ringed end facing us. */
const Log: React.FC<{ v: View; a: V3; b: V3; r: number; notch?: 'a' | 'b' | 'both'; endAt?: 'a' | 'b' }> = ({ v, a, b, r, notch, endAt = 'b' }) => {
  const A = iso(v, a), B = iso(v, b);
  const dx = B[0] - A[0], dy = B[1] - A[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const R = r * v.s;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  const E = endAt === 'b' ? B : A;
  const body = `M${A[0] + nx * R},${A[1] + ny * R} L${B[0] + nx * R},${B[1] + ny * R} L${B[0] - nx * R},${B[1] - ny * R} L${A[0] - nx * R},${A[1] - ny * R} Z`;
  // Bark streaks along the log.
  const streaks = [0.45, -0.1, -0.55].map((k, i) => (
    <path key={i} d={`M${A[0] + nx * R * k + dx * 0.08},${A[1] + ny * R * k + dy * 0.08} L${A[0] + nx * R * k + dx * (0.55 + i * 0.12)},${A[1] + ny * R * k + dy * (0.55 + i * 0.12)}`} stroke={INK_SOFT} strokeWidth={0.8} />
  ));
  // A saddle scoop on the top edge near an end.
  const scoop = (t: number) => {
    const px = A[0] + dx * t, py = A[1] + dy * t;
    const ex = px - nx * R, ey = py - ny * R; // top edge (screen "up" side is -n when drawing left to right)
    const w = R * 1.1;
    return <path key={t} d={`M${ex - (dx / len) * w},${ey - (dy / len) * w} Q${ex + nx * R * 0.9},${ey + ny * R * 0.9} ${ex + (dx / len) * w},${ey + (dy / len) * w}`} fill={WASH_DARK} stroke={INK} strokeWidth={1.1} />;
  };
  const inset = (r + 0.05) / Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return (
    <g>
      <path d={body} fill="#e9dcbd" stroke={INK} strokeWidth={1.3} strokeLinejoin="round" />
      <path d={body} fill={WASH} stroke="none" />
      {streaks}
      {(notch === 'a' || notch === 'both') && scoop(inset)}
      {(notch === 'b' || notch === 'both') && scoop(1 - inset)}
      <ellipse cx={E[0]} cy={E[1]} rx={R * 0.55} ry={R} transform={`rotate(${ang} ${E[0]} ${E[1]})`} fill="#efe3c6" stroke={INK} strokeWidth={1.2} />
      <ellipse cx={E[0]} cy={E[1]} rx={R * 0.3} ry={R * 0.55} transform={`rotate(${ang} ${E[0]} ${E[1]})`} fill="none" stroke={INK_SOFT} strokeWidth={0.7} />
      <ellipse cx={E[0]} cy={E[1]} rx={R * 0.1} ry={R * 0.2} transform={`rotate(${ang} ${E[0]} ${E[1]})`} fill="none" stroke={INK_SOFT} strokeWidth={0.6} />
    </g>
  );
};

/** An axis-aligned box (a board, a post): centre c, size [x, y, z] in metres. */
const Box: React.FC<{ v: View; c: V3; size: V3; shade?: string }> = ({ v, c, size, shade = '#eadfc4' }) => {
  const [hx, hy, hz] = size.map((n) => n / 2);
  const P = (x: number, y: number, z: number) => iso(v, [c[0] + x, c[1] + y, c[2] + z]).join(',');
  const top = `${P(-hx, hy, -hz)} ${P(hx, hy, -hz)} ${P(hx, hy, hz)} ${P(-hx, hy, hz)}`;
  const right = `${P(hx, hy, -hz)} ${P(hx, hy, hz)} ${P(hx, -hy, hz)} ${P(hx, -hy, -hz)}`;
  const front = `${P(-hx, hy, hz)} ${P(hx, hy, hz)} ${P(hx, -hy, hz)} ${P(-hx, -hy, hz)}`;
  return (
    <g stroke={INK} strokeWidth={1.2} strokeLinejoin="round">
      <polygon points={front} fill={shade} />
      <polygon points={front} fill={WASH_DARK} stroke="none" />
      <polygon points={right} fill={shade} />
      <polygon points={right} fill={WASH} stroke="none" />
      <polygon points={top} fill={shade} />
    </g>
  );
};

const Label: React.FC<{ x: number; y: number; children: React.ReactNode; anchor?: 'start' | 'middle' | 'end' }> = ({ x, y, children, anchor = 'start' }) => (
  <text x={x} y={y} textAnchor={anchor} fontSize={12} fontStyle="italic" fill={INK} fontFamily="Alegreya, serif">{children}</text>
);

const Tick: React.FC<{ x: number; y: number; ok: boolean }> = ({ x, y, ok }) => (ok
  ? <path d={`M${x - 7},${y} L${x - 2},${y + 6} L${x + 8},${y - 7}`} fill="none" stroke="#3f5a2a" strokeWidth={2} strokeLinecap="round" />
  : <path d={`M${x - 6},${y - 6} L${x + 6},${y + 6} M${x + 6},${y - 6} L${x - 6},${y + 6}`} fill="none" stroke="#8a3322" strokeWidth={2} strokeLinecap="round" />);

// --- The pages -------------------------------------------------------------

/**
 * A page: its drawing is either an ink-and-wash illustration (generated from
 * screenshots of the real pieces, in src/assets/sketches) or an SVG sketch.
 */
interface Page { title: string; image?: string; drawing?: React.ReactNode; /** Laid out on the paper as it is. */ picture?: React.ReactNode; notes: React.ReactNode[] }

const K: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="mx-0.5 inline-block rounded-[3px] border border-[#3a2a1b]/40 px-1 font-body text-[12px] not-italic leading-tight">{children}</span>
);

const PAGES: Page[] = [
  {
    title: 'A bench to work on',
    image: benchImg,
    notes: [
      <>Split a loose log with the axe and take up <em>both boards</em> with <K>Q</K>. The bench shows where you look: right click builds it, legs cut to the ground.</>,
      <>Lift it again with <K>Q</K> and carry it wherever the work is, onto a laid floor too. With a bench built, <K>R</K> turns boards into another.</>,
      <>In a pinch, as drawn: any plank laid across two standing ones, or across two short logs.</>,
    ],
  },
  {
    title: 'What the bench makes',
    image: piecesImg,
    notes: [
      <>Carry a log or plank to the bench and set it on the top: the carpentry opens.</>,
      <>An <em>axe</em> hews, notches and splits: wall logs, planks, roof boards, posts. A <em>saw</em> cuts lengths, and halves a loose log or plank anywhere.</>,
      <>Notch <em>both ends</em> for wall logs, <em>one end</em> for the logs that meet a doorway.</>,
      <>A log and eight handfuls of long grass make a <em>bed</em>. Under a roof, a right click at dusk sleeps the night away. A log also makes a <em>table</em>, or two <em>stools</em> to sit on.</>,
    ],
  },
  {
    title: 'Notched corners',
    image: cornerImg,
    notes: [
      <>Lay the first log. Aim near the end of a log to <em>turn the corner</em>: the new one crosses it and drops half a log into the notches.</>,
      <>Aim along the middle of a log to lay the <em>next course</em> on it. Two walls go up level, the other two half a log offset.</>,
      <>Near a build every log turns square to it, so four walls close into a room.</>,
    ],
  },
  {
    title: 'Leaving a doorway',
    image: doorwayImg,
    notes: [
      <>Cut halves or thirds <em>notched one end</em>. Start them from a corner (aim near the corner end); their free end is the doorpost.</>,
      <>Above the doorway, a <em>whole log</em> laid along the wall bridges the gap, held at both corners.</>,
      <>A gap of a little under a metre fits a door. Higher up, two short logs with a gap between them leave a hole for a <em>window</em>: a plank and two lumps of glass on the bench, then aim at the edge of the hole.</>,
    ],
  },
  {
    title: 'On a slope, posts first',
    image: postsImg,
    notes: [
      <>Stand short posts (cut at the bench, or sawn) at the corners: each snaps a wall-log apart, square to the others, and all level themselves.</>,
      <>Lay a notched log on a post: it reaches across to the post opposite. Then the opposite side.</>,
      <>The other two logs cross them half a log higher, locking the corners. Build the walls up from there. A long log makes <em>stairs</em> at the bench: aim at the edge of the floor, and they reach down to the ground.</>,
    ],
  },
  {
    title: 'A roof that sheds rain',
    image: roofImg,
    notes: [
      <>Split roof boards at the bench. Carry one and aim at the <em>top log of a wall</em>: it leans from the eave up to meet the opposite wall.</>,
      <>Go along the wall board by board (aim at the last board's side), then the other side. The two meet at the ridge.</>,
      <>Under a roof, a fire keeps burning in the rain. A log also makes two <em>gables</em>: aim at the top of an end wall and they close it up to the roof.</>,
    ],
  },
  {
    title: 'Hinges and a door',
    image: doorImg,
    notes: [
      <>Copper runs in veins through the rock below the soil. Look for green streaks on a cave wall, a cliff or the side of a pit, and strike there.</>,
      <>Press C beside a burning fire and lay copper and a stone on the stump: two nuggets make <em>hinges</em>, three a <em>blade</em> to tie to a stick like a flint, four a <em>bell</em> to hang up and ring. With hinges, a long log makes a door at the bench.</>,
      <>Stand the door beside a doorway log: it hangs from it. Right click swings it.</>,
    ],
  },
  {
    title: 'What holds, what falls',
    drawing: (() => {
      const a: View = { ox: 80, oy: 150, s: 34 };
      const b: View = { ox: 215, oy: 150, s: 34 };
      const c: View = { ox: 350, oy: 150, s: 34 };
      return (
        <g>
          <Box v={a} c={[-1.2, 0.45, 0]} size={[0.25, 0.9, 0.25]} />
          <Box v={a} c={[1.2, 0.45, 0]} size={[0.25, 0.9, 0.25]} />
          <Log v={a} a={[-1.5, 1.1, 0]} b={[1.5, 1.1, 0]} r={0.2} />
          <Tick x={80} y={185} ok />
          <Box v={b} c={[-1.2, 0.45, 0]} size={[0.25, 0.9, 0.25]} />
          <Log v={b} a={[-1.5, 1.1, 0]} b={[1.5, 1.1, 0]} r={0.2} />
          <path d={`M${iso(b, [1.5, 1.3, 0])[0]},${iso(b, [1.5, 1.3, 0])[1]} q18,10 10,34`} stroke="#8a3322" strokeWidth={1.2} fill="none" markerEnd="url(#sk-arrow)" />
          <Tick x={215} y={185} ok={false} />
          <Log v={c} a={[-0.7, 0.2, 0]} b={[0.7, 0.2, 0]} r={0.2} />
          <Log v={c} a={[-0.7, 0.6, 0]} b={[2.3, 0.6, 0]} r={0.2} />
          <Tick x={350} y={185} ok={false} />
          <Label x={80} y={215} anchor="middle">held both ends</Label>
          <Label x={215} y={215} anchor="middle">held at one end</Label>
          <Label x={350} y={215} anchor="middle">hangs past its end</Label>
        </g>
      );
    })(),
    notes: [
      <>A lying piece needs something under its middle, or under both ends. An upright one needs its foot on something.</>,
      <>An <span style={{ color: '#a45a1f' }}>orange</span> shadow when you aim means nothing would hold it: set it there and it falls.</>,
      <>Take a log out of a wall and whatever it held comes down with it.</>,
    ],
  },
];

/** Finds and what is made of them, drawn from the game's own pictures; the lines come from the one table (makings.ts). */
const Pic: React.FC<{ of: MadeItem | ForageKind; size?: number }> = ({ of, size = 54 }) => (
  <img src={MADE_PICTURES[of]} alt="" draggable={false} style={{ width: size, height: size, filter: 'sepia(0.75) saturate(0.75) contrast(1.05)', mixBlendMode: 'multiply' }} />
);
/** Pictures one under another, each with its name and a line or two. */
const Rows: React.FC<{ of: [src: string, name: string, text: string][] }> = ({ of }) => (
  <div className="mt-2 grid gap-y-1.5 font-display text-[15.5px] italic leading-tight">
    {of.map(([src, name, text]) => (
      <div key={name} className="flex items-center gap-3">
        <img src={src} alt="" draggable={false} style={{ width: 62, height: 62, filter: 'sepia(0.75) saturate(0.75) contrast(1.05)', mixBlendMode: 'multiply' }} />
        <span><b className="font-semibold">{name}</b>: {text}</span>
      </div>
    ))}
  </div>
);
PAGES.push({
  title: 'Up and down a cliff',
  picture: (
    <Rows of={[
        [ropeImg, 'A rope', `press C and twist it from ${ROPE.fibre} handfuls of fibre. A flint in hand cuts fibre from long grass and from bark.`],
        [hookImg, 'A climbing hook', 'a rope at the foot of a stick, a flint tied to its head.'],
        [MADE_PICTURES[ItemType.LADDER], 'A rope ladder', 'two ropes, with four sticks for the rungs. It can stay where it hangs.'],
    ]} />
  ),
  notes: [
    <><em>Hook</em>: right click throws it over the edge above you, a second pulls it tight. When it holds, walk forward to climb. A jump lets go, <K>Q</K> hauls it in.</>,
    <><em>Ladder</em>: stand at an edge, look over it and right click. Walk off the edge to go down, towards the rock to go up. <K>Q</K> rolls it up again.</>,
    <>Trees, edges and earth hold a hook. Sand, snow and smooth rock let it go.</>,
  ],
}, {
  title: 'On the water',
  picture: (
    <Rows of={[
      [raftImg, 'A raft', 'four long logs side by side, on the bank or in the water, and one rope.'],
      [ropeImg, 'The rope', 'in hand, right click one of the logs: it lashes that one and the three nearest.'],
    ]} />
  ),
  notes: [
    <><em>Go</em>: right click pushes it off the bank, and once it floats gets you aboard. Walk the way you want to go; the river does the rest.</>,
    <>In deep water the pole finds no ground: you go slower, and nothing holds the raft there when you leave it.</>,
    <><em>Leave</em>: a jump takes you off, and the pole, stuck in the bed, holds the raft. <K>Q</K> takes it apart and gives everything back.</>,
  ],
}, {
  title: 'Sand into glass',
  picture: (
    <Rows of={[
      [MADE_PICTURES[ItemType.BAG], 'A woven bag', 'press C and weave it from four handfuls of fibre. Sand and earth you dig go into it by themselves.'],
      [kilnImg, 'A clay kiln', `built round a burning campfire: ${KILN.rounds} rounds of wall, each of ${KILN.earth} scoops of earth.`],
      [glassImg, 'Glass', `up to ${KILN.sand} scoops of sand at a time, once the kiln is white hot.`],
      [MADE_PICTURES[ItemType.GLASSLAMP], 'A glass lamp', 'two lumps of glass, resin to burn and a cord. Rain does not reach its flame.'],
    ]} />
  ),
  notes: [
    <><em>Build</em>: bag in hand, right click the fire. Once more for every round, until it is closed.</>,
    <><em>Burn</em>: a stick in hand or a log in your arms, right click. Then the bag, for the sand.</>,
    <>When the sand has run together, right click takes the glass out.</>,
  ],
});

PAGES.push({
  title: 'A hearth of your own',
  picture: (
    <div className="mt-2 flex items-center gap-5 font-display text-[16px] italic leading-snug">
      <img src={hearthImg} alt="" className="h-[270px] w-[200px] object-contain" draggable={false} />
      <span>Field stones round a fire, {HEARTH.rounds} rounds of {HEARTH.stones}. The first are the walls, the next carry a shelf over the mouth, and with the last the chimney goes up. Under a roof it finds its own way through.</span>
    </div>
  ),
  notes: [
    <><em>Build</em>: light a campfire where the hearth is to be, a step off the wall. Stones in hand, right click the fire, and once more for every round.</>,
    <><em>Feed</em>: a stick in hand or a log in your arms, right click. Burnt down it only sleeps: wood wakes the embers.</>,
    <>It warms you and cooks like any fire, no rain puts it out, and its smoke shows the way home from far off.</>,
  ],
}, {
  title: 'Copper into bronze',
  picture: (
    <Rows of={[
      [copperImg, 'Copper', 'runs green through the rock. A blade beaten out of it cuts twice as well as a flint.'],
      [MADE_PICTURES.tinstone, 'Tinstone', 'black, and far too heavy for its size. It lies at the edge of a brook, now and then by a river.'],
      [bronzeImg, 'Bronze', `${KILN.bar.copper} copper and a tinstone make a bar, once the kiln is white hot.`],
      [MADE_PICTURES[ItemType.BRONZE], 'A bronze blade', 'beaten out of one bar by a burning fire, and tied to a stick like a flint.'],
      [MADE_PICTURES[ItemType.SPYGLASS], 'A spyglass', 'a bar and two crystals out of a hollow stone, by a burning fire. Far things stand near in it.'],
    ]} />
  ),
  notes: [
    <><em>Melt</em>: right click a closed kiln with copper and tinstone in your pouch, and both go in. Keep the fire fed.</>,
    <>Once they have run together, right click takes the bronze out.</>,
    <>No edge is harder: trees fall in two or three blows, and rock gives way deeper. A bronze pick also opens the round, hollow stones that lie in deep caves.</>,
  ],
});

/** Made of finds, one line each: a picture, what it takes, why one would want it. */
const MadeList: React.FC<{ of: (item: MadeItem) => boolean }> = ({ of }) => (
  <div className="mt-2 grid gap-y-1 font-display text-[15.5px] italic leading-tight">
    {MAKINGS.filter((m) => isMade(m.gives) && of(m.gives)).map((m) => (
      <div key={m.gives} className="flex items-center gap-2.5">
        <Pic of={m.gives as MadeItem} />
        <span><b className="font-semibold">{MADE[m.gives as MadeItem].name}</b>, of {[...(m.from ?? []).map(({ item, n }) => someOf(item, n)), ...Object.entries(m.of).map(([id, n]) => amountOf(id as MaterialId, n ?? 0)), ...(m.carved ? ['a flint to carve it'] : []), ...(m.beaten ? ['a stone to beat it with, by a fire'] : [])].join(' and ')}{m.cooked ? ', by a burning fire' : ''}. {m.does}.</span>
      </div>
    ))}
  </div>
);

const FOOD: unknown[] = [ItemType.ROD, ItemType.SKEWER, ItemType.ROAST];
const FOR_WALLS: unknown[] = [ItemType.HANGING, ItemType.ANTLERS];
/** Made things that are on a page of their own trade. */
const ELSEWHERE: unknown[] = [ItemType.LADDER, ItemType.BAG, ItemType.GLASSLAMP, ItemType.BLADE, ItemType.BRONZE, ItemType.SPYGLASS];
const LIES: Record<ForageKind, string> = { resin: 'bleeds from a pine where an edge cuts it', feather: 'falls under the trees birds sit in', shell: 'the water leaves it on the shore', antler: 'a stag sheds it where the herd rests', mushroom: 'comes up beside a trunk', tinstone: 'lies black at the edge of a brook, now and then by a river' };
PAGES.push({
  title: 'What lies about',
  picture: (
    <div className="mt-2 grid grid-cols-2 gap-x-5 gap-y-2 font-display text-[15.5px] italic leading-tight">
      {FORAGE_KINDS.map((k) => <div key={k} className="flex items-center gap-2.5"><Pic of={k} size={62} /><span>{FORAGE[k].name}: {LIES[k]}</span></div>)}
    </div>
  ),
  notes: [
    <><K>Q</K> takes up what you look at, into the pouch.</>,
    <>Press <K>C</K> anywhere to craft. Lay a find on the wood: what goes with it lights up in your pack.</>,
    <>A place you have emptied has something new after a while.</>,
  ],
}, {
  title: 'Things made of finds',
  picture: (
    <MadeList of={(item) => !ELSEWHERE.includes(item) && !FOR_WALLS.includes(item) && !FOOD.includes(item)} />
  ),
  notes: [
    <><K>Right click</K> sets a thing up, hangs it or blows it; <K>Q</K> takes it down again.</>,
    <>What hangs needs a beam, a wall or a trunk. If that is taken away, it falls.</>,
  ],
});

PAGES.push({
  title: 'For the walls',
  picture: <MadeList of={(item) => FOR_WALLS.includes(item)} />,
  notes: [
    <>Lay them together on the stump with <K>C</K>, then <K>right click</K> a wall to hang them. A lamp or a chime hangs there too.</>,
    <><em>Shelf</em>: carry a plank to the workbench and cut it there. Aim at the side of a wall or a post to hang it.</>,
    <><em>Nest box</em>: sawn from a plank on the workbench. High on a trunk or an outside wall, a pair of birds brings up its young in it.</>,
    <>What you set down on a shelf or a table stays there. Take the wood away and it falls.</>,
  ],
});

PAGES.push({
  title: 'Something to eat',
  picture: (
    <>
      <div className="mt-2 flex items-center gap-2.5 font-display text-[15.5px] italic leading-tight"><Pic of={ItemType.BERRIES} size={62} /><span><b className="font-semibold">Blackberries</b> grow where the wood ends. <K>Q</K> picks a handful, and the bush bears again.</span></div>
      <MadeList of={(item) => FOOD.includes(item)} />
    </>
  ),
  notes: [
    <>Hungry, one walks slower and the days look grey. Food in the hand is eaten with <K>right click</K>.</>,
    <><K>Right click</K> with the rod throws the line. When the feather goes under, <K>right click</K> again.</>,
    <>To cook, stand by a burning fire, press <K>C</K> and lay fish or mushrooms down with a stick.</>,
  ],
});

const SPROUTS: [MadeItem, string][] = [[ItemType.ACORN, 'lies under oaks'], [ItemType.CONE, 'lies under pines, and grows in the cold'], [ItemType.GUMNUT, 'lies under the gums by the river'], [ItemType.POD, 'lies under acacias, and likes it hot'], [ItemType.POPPY, 'and other flowers come up with the root'], [ItemType.BERRIES, 'grow to a bush in bare earth']];
PAGES.push({
  title: 'A garden of your own',
  picture: (
    <div className="mt-2 grid grid-cols-2 gap-x-5 gap-y-2 font-display text-[15.5px] italic leading-tight">
      {SPROUTS.map(([k, says]) => <div key={k} className="flex items-center gap-2.5"><Pic of={k} size={62} /><span>{MADE[k].name}: {says}</span></div>)}
    </div>
  ),
  notes: [
    <><K>Right click</K> on grass or earth presses what you hold into the ground. Look closely at a flower and <K>Q</K> lifts it.</>,
    <>Berries want bare earth: dig a little first. Anywhere else you eat them.</>,
    <>Everything grows faster in rain. Deer like young leaves, so put a few logs round a young tree as a fence.</>,
  ],
});

// --- The book ----------------------------------------------------------------


export const Sketchbook: React.FC = () => {
  const open = useSketchbookStore((s) => s.open && s.paper === 'sketches');
  const page = useSketchbookStore((s) => s.page);
  const setOpen = useSketchbookStore((s) => s.setOpen);
  const setPage = useSketchbookStore((s) => s.setPage);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const st = useSketchbookStore.getState();
      if (e.code === 'KeyJ') {
        if (st.open && st.paper === 'sketches') { st.setOpen(false); return; }
        if (!st.open && (!isPointerCaptured() || useSettingsStore.getState().isSettingsOpen)) return;
        document.exitPointerLock?.();
        st.setOpen(true);
        return;
      }
      if (!st.open || st.paper !== 'sketches') return;
      if (e.code === 'Escape') st.setOpen(false);
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') st.setPage(Math.min(PAGES.length - 1, st.page + 1));
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') st.setPage(Math.max(0, st.page - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!open) return null;
  const p = PAGES[page];
  return (
    <WornPage label="Sketches for building" onClose={() => setOpen(false)}>
        <div className="flex items-baseline justify-between">
          <div className="font-display text-[13px] italic tracking-wide opacity-70">Sketches for building, {page + 1} of {PAGES.length}</div>
          <button className="font-display text-[13px] italic opacity-70 hover:opacity-100" onClick={() => setOpen(false)}>close <K>J</K></button>
        </div>
        <h2 className="mt-1 font-display text-[30px] font-semibold italic leading-tight">{p.title}</h2>
        {p.image ? (
          <img
            src={p.image}
            alt=""
            className="mx-auto mt-1 block h-auto max-h-[46vh] w-auto max-w-full select-none"
            draggable={false}
            // Multiply lays the ink and wash into this page's paper; the soft
            // mask fades the drawing's own paper edge away.
            style={{
              mixBlendMode: 'multiply', filter: 'sepia(0.1)',
              WebkitMaskImage: 'radial-gradient(ellipse 75% 75% at 50% 50%, #000 70%, transparent 100%)',
              maskImage: 'radial-gradient(ellipse 75% 75% at 50% 50%, #000 70%, transparent 100%)',
            }}
          />
        ) : p.picture ?? (
        <svg viewBox="0 0 440 250" className="mt-1 w-full" aria-hidden="true">
          <defs>
            <filter id="sk-ink">
              <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={2} seed={4} />
              <feDisplacementMap in="SourceGraphic" scale={2.4} />
            </filter>
            <marker id="sk-arrow" viewBox="0 0 10 10" refX={8} refY={5} markerWidth={7} markerHeight={7} orient="auto-start-reverse">
              <path d="M0,1 L9,5 L0,9" fill="none" stroke={INK} strokeWidth={1.4} />
            </marker>
          </defs>
          <g filter="url(#sk-ink)" opacity={0.92}>{p.drawing}</g>
        </svg>
        )}
        <ol className="mt-2 space-y-1.5 font-display text-[16.5px] italic leading-snug">
          {p.notes.map((n, i) => (
            <li key={i} className="flex gap-2.5">
              <span className="mt-[1px] flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border border-[#3a2a1b]/60 text-[12px] not-italic">{i + 1}</span>
              <span>{n}</span>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex items-center justify-between font-display text-[15px] italic">
          <button disabled={page === 0} className="opacity-80 hover:opacity-100 disabled:opacity-25" onClick={() => setPage(page - 1)}>‹ back</button>
          <div className="flex gap-1.5">
            {PAGES.map((_, i) => (
              <button key={i} aria-label={`Page ${i + 1}`} onClick={() => setPage(i)} className="h-2 w-2 rounded-full border border-[#3a2a1b]/60" style={{ background: i === page ? '#3a2a1b' : 'transparent' }} />
            ))}
          </div>
          <button disabled={page === PAGES.length - 1} className="opacity-80 hover:opacity-100 disabled:opacity-25" onClick={() => setPage(page + 1)}>next ›</button>
        </div>
    </WornPage>
  );
};
