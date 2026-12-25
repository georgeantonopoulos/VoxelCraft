/**
 * Every kind of building piece, said once: what it is called, how big and how heavy it is, how it can be set down and what may
 * rest on it. The store, the snapping, gravity, the arms, the colliders and the ghost all ask this table (`ruleOf`).
 *
 * A new kind is an entry here, a mesh in `PIECE_MESHES` (both fail to compile without it), and a cut that makes it (carpentry.ts).
 * All pieces have their long axis on local +Y, their width on X and their face on Z.
 */

/** 'bench': the boards in the arms become a workbench (workbench.ts). */
export type PlaceMode = 'lying' | 'upright' | 'flat' | 'standing' | 'pitched' | 'bench';

/** Thickness of a split plank (m). */
export const PLANK_THICKNESS = 0.06;
/** Thickness of a roof board (m). */
export const ROOF_THICKNESS = 0.05;
/** Thickness of a door leaf (m). */
export const DOOR_THICKNESS = 0.07;
/** Depth of a window's frame (m). */
export const WINDOW_THICKNESS = 0.09;

/** A built workbench (m): its long side, half its depth, floor to top, thickness of the top. */
export const BENCH_SIZE = { length: 1.7, halfWidth: 0.34, height: 0.82, top: 0.1 } as const;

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
  bench: { name: 'workbench', thick: null, modes: ['bench'], load: () => 5 },
} satisfies Record<string, PieceRule>;

/**
 * - log: a round log (raw, or hewn with saddle notches for log-cabin corners);
 * - plank: a split board (radius is half its width);
 * - post: a squared timber (radius is half its side);
 * - roof: a bevelled roof board with a lap along one edge (radius is half its width);
 * - door: a ledged board door on copper-pinned hinges (length is its height, radius half its width);
 * - window: panes in a frame (length is its height, radius half its width), made to measure where it is set (logic/window.ts);
 * - bench: a workbench made of boards in one go (logic/workbench.ts; always BENCH_SIZE).
 */
export type PieceKind = keyof typeof RULES;
export const PIECES: Readonly<Record<PieceKind, PieceRule>> = RULES;
export const PIECE_KINDS = Object.keys(RULES) as PieceKind[];

/** A piece without a kind is a log (the first saves had nothing else); one from a newer game than this is taken for one too. */
export const ruleOf = (kind: PieceKind | undefined): PieceRule => PIECES[kind ?? 'log'] ?? PIECES.log;

/** Flat pieces (boards) versus round or square timbers. */
export const isBoard = (kind: PieceKind | undefined): boolean => ruleOf(kind).thick !== null;
export const isFitted = (kind: PieceKind | undefined): boolean => !!ruleOf(kind).fitted;

/** Half the thickness of a flat piece, or the radius of a round or square one. */
export const pieceHalfDepth = (l: { kind?: PieceKind; radius: number }): number => {
  if (l.kind === 'bench') return BENCH_SIZE.height / 2;
  const { thick } = ruleOf(l.kind);
  return thick === null ? l.radius : thick / 2;
};

export const loadOf = (l: { kind?: PieceKind; length: number }): number => ruleOf(l.kind).load(l.length);
export const modesFor = (kind: PieceKind | undefined): PlaceMode[] => [...ruleOf(kind).modes];
