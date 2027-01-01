/**
 * Every kind of building piece, said once: what it is called, how big and how heavy it is, how it can be set down and what may
 * rest on it. The store, the snapping, gravity, the arms, the colliders and the ghost all ask this table (`ruleOf`).
 *
 * A new kind is an entry here, a mesh in `PIECE_MESHES` (both fail to compile without it), and a cut that makes it (carpentry.ts).
 * All pieces have their long axis on local +Y, their width on X and their face on Z.
 */

/** 'bench': the boards in the arms become a workbench (workbench.ts). 'level': furniture, set on its feet (furniture.ts). */
export type PlaceMode = 'lying' | 'upright' | 'flat' | 'standing' | 'pitched' | 'bench' | 'level';

/** Thickness of a split plank (m). */
export const PLANK_THICKNESS = 0.06;
/** Thickness of a roof board (m). */
export const ROOF_THICKNESS = 0.05;
/** Thickness of a door leaf (m). */
export const DOOR_THICKNESS = 0.07;
/** Depth of a window's frame (m). */
export const WINDOW_THICKNESS = 0.09;

/** Thickness of the boards of a gable (m). */
export const GABLE_THICKNESS = 0.06;

/** Thickness of a shelf's board (m). */
export const SHELF_THICKNESS = 0.032;

/** What stands on legs of its own (furniture.ts). In its own frame the long side is +Y, the depth X, up +Z, the middle half its height under the top. */
export interface Furniture {
  /** Its long side, half its depth, floor to top, thickness of what the legs carry (m). */
  length: number; halfWidth: number; height: number; top: number;
  /** Where each leg joins the top, and where it stands. */
  legs: readonly { top: readonly [number, number]; foot: readonly [number, number] }[];
  /** A board standing up at its +Y end, this far over the top (m). */
  head?: number;
}
/** Four legs, so far in from the sides and the ends at the top and at the foot. */
const fourLegs = (L: number, W: number, top: readonly [number, number], foot: readonly [number, number]): Furniture['legs'] =>
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => ({
    top: [x * (W - top[0]), y * (L / 2 - top[1])] as const,
    foot: [x * (W - foot[0]), y * (L / 2 - foot[1])] as const,
  }));

/** A built workbench. */
export const BENCH_SIZE: Furniture = { length: 1.7, halfWidth: 0.34, height: 0.82, top: 0.1, legs: fourLegs(1.7, 0.34, [0.12, 0.27], [0.04, 0.2]) };
/** A table to eat and work at: what is set down on it stays there. */
export const TABLE_SIZE: Furniture = { length: 1.4, halfWidth: 0.38, height: 0.74, top: 0.055, legs: fourLegs(1.4, 0.38, [0.075, 0.1], [0.075, 0.1]) };
/** A stool: half a log on four legs that spread. */
export const STOOL_SIZE: Furniture = { length: 0.42, halfWidth: 0.16, height: 0.45, top: 0.09, legs: fourLegs(0.42, 0.16, [0.07, 0.1], [0.01, 0.02]) };
/** A bed: floor to the top of the straw. */
export const BED_SIZE: Furniture = { length: 1.9, halfWidth: 0.45, height: 0.48, top: 0.24, legs: fourLegs(1.9, 0.45, [0.05, 0.05], [0.05, 0.05]), head: 0.36 };

/** Stairs: metres outwards for each metre up, height of a step, half the width; the lowest and highest flight, and the one that leaves the bench (m high); the log it takes. */
export const STAIRS = { run: 1.25, step: 0.19, halfWidth: 0.42, least: 0.35, most: 3, own: 0.95, log: 2.2 } as const;

export interface PieceRule {
  /** What the player calls it. */
  name: string;
  /** Flat, with a face (a board, a door), or round or square all along (null). The number is its thickness (m). */
  thick: number | null;
  /** Round, not square: its body and its ghost are cylinders. */
  round?: boolean;
  /** How it can be set down; R steps through them. */
  modes: readonly PlaceMode[];
  /** How much it fills the arms (CARRY_CAPACITY is all they hold). */
  load: (length: number) => number;
  /** Stands in an opening of a wall: nothing rests on it, and no other piece takes its line or height from it. */
  fitted?: boolean;
  /** Any touch holds it (a roof board on its eave, a door on its jamb), not only what is under its middle. */
  clings?: boolean;
  /** A tool cuts it across where it lies. */
  sawn?: boolean;
  /** Carried upright before the player instead of across the arms. */
  upright?: boolean;
  /** Stands level on its own feet and carries no part of a build; always of this size. */
  furniture?: Furniture;
  /** From the bench straight into the arms: it would only tumble off. */
  toArms?: boolean;
  /** Said when there is no place for it where one looks. */
  wants?: string;
  /** Said once it stands: what one can do with it. */
  hint?: string;
}

const long = (length: number) => length > 1.6;
const board = (length: number) => (long(length) ? 1 : 0.5);

const RULES = {
  log: { name: 'log', thick: null, round: true, modes: ['lying', 'upright'], load: (l) => (long(l) ? 6 : l > 1.0 ? 3 : 2), sawn: true },
  plank: { name: 'plank', thick: PLANK_THICKNESS, modes: ['flat', 'standing', 'pitched'], load: board, sawn: true },
  post: { name: 'post', thick: null, modes: ['upright', 'lying'], load: (l) => (long(l) ? 2 : 1), sawn: true },
  roof: { name: 'roof board', thick: ROOF_THICKNESS, modes: ['pitched', 'flat'], load: board, clings: true, sawn: true },
  door: { name: 'door', thick: DOOR_THICKNESS, modes: ['upright'], load: () => 3, fitted: true, clings: true, upright: true },
  window: { name: 'window', thick: WINDOW_THICKNESS, modes: ['upright'], load: () => 2, fitted: true, clings: true, upright: true },
  gable: { name: 'gable', thick: GABLE_THICKNESS, modes: ['upright'], load: () => 3, fitted: true, clings: true, upright: true, wants: 'A gable goes on the top of a wall with a roof over it' },
  shelf: { name: 'shelf', thick: SHELF_THICKNESS, modes: ['flat'], load: () => 1, fitted: true, clings: true, toArms: true, hint: 'A shelf. What you set down on it stays there' },
  stairs: { name: 'flight of stairs', thick: null, modes: ['flat'], load: () => 5, fitted: true, toArms: true, wants: 'Stairs lean on a floor or the top of a wall, up to three metres high. Aim at its edge' },
  bench: { name: 'workbench', thick: null, modes: ['bench'], load: () => 5, furniture: BENCH_SIZE },
  bed: { name: 'bed', thick: null, modes: ['level'], load: () => 6, furniture: BED_SIZE, hint: 'A bed. Lie down on it with a right click once the sun is low' },
  table: { name: 'table', thick: null, modes: ['level'], load: () => 5, furniture: TABLE_SIZE, hint: 'A table. What you set down on it stays there' },
  stool: { name: 'stool', thick: null, modes: ['level'], load: () => 2, furniture: STOOL_SIZE, hint: 'A stool. Right click sits down on it' },
} satisfies Record<string, PieceRule>;

/**
 * - log: a round log (raw, or hewn with saddle notches for log-cabin corners);
 * - plank: a split board (radius is half its width);
 * - post: a squared timber (radius is half its side);
 * - roof: a bevelled roof board with a lap along one edge (radius is half its width);
 * - door: a ledged board door on copper-pinned hinges (length is its height, radius half its width);
 * - window: panes in a frame (length is its height, radius half its width), made to measure where it is set (logic/window.ts);
 * - gable: boards that close the end of a house under its roof (length is its height), made to measure (logic/gable.ts);
 * - shelf: a board on brackets, hung on the side of a wall (logic/shelf.ts);
 * - stairs: a flight from the edge of a floor to the ground (length is how far it reaches out, `rise` its height), made to measure (logic/stairs.ts);
 * - bench: a workbench made of boards in one go (logic/workbench.ts);
 * - bed: a frame filled with dry grass, to sleep the night in (rest/sleep.ts);
 * - table: boards on four legs, to set things on;
 * - stool: half a log on legs, to sit on (rest/sit.ts).
 */
export type PieceKind = keyof typeof RULES;
export const PIECES: Readonly<Record<PieceKind, PieceRule>> = RULES;
export const PIECE_KINDS = Object.keys(RULES) as PieceKind[];

/** A piece without a kind is a log (the first saves had nothing else); one from a newer game than this is taken for one too. */
export const ruleOf = (kind: PieceKind | undefined): PieceRule => PIECES[kind ?? 'log'] ?? PIECES.log;

/** Flat pieces (boards) versus round or square timbers. */
export const isBoard = (kind: PieceKind | undefined): boolean => ruleOf(kind).thick !== null;
export const furnitureOf = (kind: PieceKind | undefined): Furniture | undefined => ruleOf(kind).furniture;
export const isFitted = (kind: PieceKind | undefined): boolean => !!ruleOf(kind).fitted;

/** Half the thickness of a flat piece, or the radius of a round or square one. */
export const pieceHalfDepth = (l: { kind?: PieceKind; radius: number; rise?: number }): number => {
  const { thick, furniture } = ruleOf(l.kind);
  if (l.kind === 'stairs') return (l.rise ?? STAIRS.own) / 2;
  return furniture ? furniture.height / 2 : thick === null ? l.radius : thick / 2;
};

/** How far a lying piece reaches below its middle: the side boards of stairs go into the ground. */
export const reachBelow = (l: Parameters<typeof pieceHalfDepth>[0]): number => pieceHalfDepth(l) + (l.kind === 'stairs' ? 0.23 : 0);

export const loadOf = (l: { kind?: PieceKind; length: number }): number => ruleOf(l.kind).load(l.length);
export const modesFor = (kind: PieceKind | undefined): PlaceMode[] => [...ruleOf(kind).modes];
