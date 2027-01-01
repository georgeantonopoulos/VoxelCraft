import type { LogData, NotchFormation, PieceKind } from '@/state/LogStore';
import type { Materials } from '@/state/MaterialsStore';
import { ItemType } from '@/types';
import { WINDOW } from './window';
import { GABLE } from './gable';
import { SHELF } from './shelf';
import { BED_SIZE, STAIRS, STOOL_SIZE, TABLE_SIZE } from './pieces';

/**
 * What can be shaped at the workbench (pure rules; CarpentryInterface shows
 * them). A cut takes the workpiece on the bench and turns it into new pieces
 * (and sometimes pouch materials). Cutting across needs a saw; hewing,
 * notching and splitting need an axe; hinges are made of copper on the stump (makings.ts).
 */

export interface CarpentryTools { saw: boolean; axe: boolean }

export interface CutChoice<T extends string = string> { id: T; label: string }

export type CutId = 'wall' | 'post' | 'tall' | 'short' | 'roof' | 'gable' | 'door' | 'bed' | 'table' | 'stools' | 'stairs' | 'shelf' | 'nestbox' | 'window' | 'cut' | 'apart';

export interface Cut {
  id: CutId;
  title: string;
  blurb: string;
  needs: { saw?: boolean; axe?: boolean; hinges?: number; glass?: number; fibre?: number; minLength?: number };
  /** Notch formations to choose from (logs). */
  formations?: CutChoice<NotchFormation>[];
  /** How many equal lengths to cut it into. */
  lengths?: CutChoice<'1' | '2' | '3'>[];
}

export interface CutOptions { formation?: NotchFormation; pieces?: number }

/** A new piece, before it is set down somewhere. */
export type PieceTemplate = Pick<LogData, 'kind' | 'length' | 'radius' | 'bark' | 'notches' | 'peak' | 'rise'>;

export interface CutResult {
  pieces: PieceTemplate[];
  /** Pouch changes (negative = spent). */
  materials: Partial<Materials>;
  /** Goes straight into the pack. */
  item?: ItemType.NESTBOX;
}

/** Door size (m): tall and wide enough to walk through (player capsule 1.6 x 0.8). */
export const DOOR_HEIGHT = 1.85;
export const DOOR_HALF_WIDTH = 0.46;
/** Handfuls of long grass that fill a bed. */
export const BED_FIBRE = 8;
/** Shortest piece worth cutting. */
const MIN_PIECE = 0.45;
/** So much of a board goes into a nest box (m). */
export const NESTBOX_BOARD = 0.8;
/** Saw kerf between cut pieces. */
const KERF = 0.02;

const FORMATIONS: CutChoice<NotchFormation>[] = [
  { id: 'both', label: 'Notched both ends' },
  { id: 'one', label: 'Notched one end' },
  { id: 'none', label: 'No notches' },
];

const lengthChoices = (length: number, max = 3): CutChoice<'1' | '2' | '3'>[] => {
  const all: CutChoice<'1' | '2' | '3'>[] = [
    { id: '1', label: `Whole, ${length.toFixed(1)} m` },
    { id: '2', label: `Halves, 2 × ${(length / 2 - KERF).toFixed(1)} m` },
    { id: '3', label: `Thirds, 3 × ${(length / 3 - KERF).toFixed(1)} m` },
  ];
  return all.filter((c) => Number(c.id) <= max && (c.id === '1' || length / Number(c.id) - KERF >= MIN_PIECE));
};

/** Boards split from a log of this radius: how many and how wide. */
export const boardsFromLog = (radius: number): { count: number; halfWidth: number } => ({
  count: radius >= 0.24 ? 4 : 3,
  halfWidth: Math.min(0.2, radius * 0.6),
});

export function cutsFor(piece: LogData): Cut[] {
  const kind: PieceKind = piece.kind ?? 'log';
  const L = piece.length;
  switch (kind) {
    case 'log': {
      const boards = boardsFromLog(piece.radius);
      return [
        {
          id: 'wall', title: 'Wall logs',
          blurb: 'Hewn with saddle notches, so the logs of two walls lock into each other at the corners. Short lengths frame a doorway.',
          needs: { axe: true }, formations: FORMATIONS, lengths: lengthChoices(L),
        },
        {
          id: 'post', title: 'Posts',
          blurb: 'Squared timber. Short posts at the corners make a level base on sloping ground: they snap one wall log apart, and logs laid across them sit square.',
          needs: { axe: true }, lengths: lengthChoices(L),
        },
        {
          id: 'tall', title: 'Tall planks',
          blurb: `Split along the grain into ${boards.count} long boards. Stood side by side they make a wall; laid flat, a floor.`,
          needs: { axe: true },
        },
        {
          id: 'short', title: 'Short planks',
          blurb: `${boards.count * 2} boards half the log's length, for floors, shelves and benches.`,
          needs: { axe: true, saw: true, minLength: MIN_PIECE * 2 },
        },
        {
          id: 'roof', title: 'Roof boards',
          blurb: `${boards.count} boards bevelled with a lap along one edge, so rain runs off. They lean from a wall top up to the ridge.`,
          needs: { axe: true },
        },
        {
          id: 'gable', title: 'Two gables',
          blurb: 'Boards that close the ends of a house, between the wall and the roof. Aim at the top of the wall under the roof: they are sawn to its slope.',
          needs: { axe: true, saw: true, minLength: GABLE.log },
        },
        {
          id: 'door', title: 'Door',
          blurb: 'Boards on two ledges and a brace, hung on a pair of hinges. Stand it in a doorway; right click swings it.',
          needs: { axe: true, saw: true, hinges: 1, minLength: DOOR_HEIGHT },
        },
        {
          id: 'stairs', title: 'Stairs',
          blurb: 'Treads let in between two broad boards. Aim at the edge of a floor, a doorsill or the top of a wall: they are made as long as it takes to reach the ground.',
          needs: { axe: true, saw: true, minLength: STAIRS.log },
        },
        {
          id: 'bed', title: 'Bed',
          blurb: 'A frame of boards on four posts, filled with dry grass. Under a roof you can sleep the night away in it.',
          needs: { axe: true, saw: true, fibre: BED_FIBRE, minLength: BED_SIZE.length },
        },
        {
          id: 'table', title: 'Table',
          blurb: 'Three boards on four squared legs. Lamps, stones and tools stand on it where you set them down.',
          needs: { axe: true, saw: true, minLength: TABLE_SIZE.length },
        },
        {
          id: 'stools', title: 'Two stools',
          blurb: 'A short length split down the middle, each half on four legs. The bark stays on underneath. Right click sits down.',
          needs: { axe: true, saw: true, minLength: 0.8 },
        },
      ];
    }
    case 'plank':
      return [
        { id: 'cut', title: 'Short planks', blurb: 'Sawn across into equal lengths.', needs: { saw: true }, lengths: lengthChoices(L).filter((c) => c.id !== '1') },
        { id: 'roof', title: 'Roof board', blurb: 'Bevelled with a lap along one edge, so the next board overlaps it.', needs: { axe: true } },
        {
          id: 'shelf', title: 'Shelf',
          blurb: 'The board on two brackets. Aim at the side of a wall or a post to hang it there, then set down on it what you like.',
          needs: { saw: true, minLength: SHELF.least },
        },
        {
          id: 'nestbox', title: 'Nest box',
          blurb: 'Six short boards and a round hole. Hang it on a trunk or the wall of your house: a pair of birds moves in and raises its young.',
          needs: { saw: true, minLength: NESTBOX_BOARD },
        },
        {
          id: 'window', title: 'Window',
          blurb: 'Sawn into a frame and bars, with panes of glass let in. Leave a hole in a wall and aim at its edge: the frame takes the size of the hole.',
          needs: { saw: true, glass: WINDOW.glass, minLength: WINDOW.board },
        },
      ];
    case 'roof':
    case 'post':
      return [{ id: 'cut', title: 'Cut shorter', blurb: 'Sawn across into equal lengths.', needs: { saw: true }, lengths: lengthChoices(L).filter((c) => c.id !== '1') }];
    case 'door':
      return [{ id: 'apart', title: 'Take apart', blurb: 'Knock out the pins: three planks and the hinges back.', needs: {} }];
    case 'shelf':
      return [{ id: 'apart', title: 'Take apart', blurb: 'The brackets come off, and it is a plank again.', needs: {} }];
    case 'gable':
      return [{ id: 'apart', title: 'Take apart', blurb: 'Two planks again.', needs: {} }];
    case 'stairs':
      return [{ id: 'apart', title: 'Take apart', blurb: 'Three planks again.', needs: {} }];
    case 'window':
      return [{ id: 'apart', title: 'Take apart', blurb: 'The panes come out whole, and the frame makes a plank again.', needs: {} }];
    case 'bench': // never lie on another bench
    case 'bed':
    case 'table':
    case 'stool':
      return [];
  }
}

/** The saw is needed for lengths cut across, even when the cut itself only hews. */
export const needsSawFor = (cut: Cut, opts: CutOptions): boolean => !!cut.needs.saw || (opts.pieces ?? 1) > 1;

/** Why a cut cannot be made right now (null if it can). */
export function missingFor(cut: Cut, piece: LogData, tools: CarpentryTools, materials: Pick<Materials, 'hinges' | 'glass' | 'fibre'>, opts: CutOptions = {}): string | null {
  const n = cut.needs;
  if (n.minLength && piece.length < n.minLength - 1e-6) return `Needs a piece at least ${n.minLength.toFixed(1)} m long`;
  if (cut.lengths && cut.lengths.length === 0) return 'Too short to cut';
  if (n.axe && !tools.axe) return 'Needs a flint axe';
  if (needsSawFor(cut, opts) && !tools.saw) return 'Needs a flint saw';
  if (n.hinges && materials.hinges < n.hinges) return 'Needs a pair of hinges: lay copper and a stone on the stump, beside a burning fire';
  if (n.glass && materials.glass < n.glass) return `Needs ${n.glass} lumps of glass: melt sand in a clay kiln`;
  if (n.fibre && materials.fibre < n.fibre) return `Needs ${n.fibre} handfuls of fibre: cut long grass with a flint`;
  return null;
}

/** What is left of a board is kept from this length on (m). */
const OFFCUT = 0.4;

export function applyCut(piece: LogData, cut: Cut, opts: CutOptions = {}): CutResult {
  const bark = piece.bark;
  const n = Math.max(1, opts.pieces ?? 1);
  const each = n > 1 ? piece.length / n - KERF : piece.length;
  const repeat = (t: PieceTemplate, k: number): PieceTemplate[] => Array.from({ length: k }, () => ({ ...t }));
  switch (cut.id) {
    case 'wall':
      return { pieces: repeat({ kind: 'log', length: each, radius: piece.radius, bark, notches: opts.formation ?? 'both' }, n), materials: {} };
    case 'post':
      return { pieces: repeat({ kind: 'post', length: each, radius: piece.radius * 0.72, bark }, n), materials: {} };
    case 'tall': {
      const b = boardsFromLog(piece.radius);
      return { pieces: repeat({ kind: 'plank', length: piece.length, radius: b.halfWidth, bark }, b.count), materials: {} };
    }
    case 'short': {
      const b = boardsFromLog(piece.radius);
      return { pieces: repeat({ kind: 'plank', length: piece.length / 2 - KERF, radius: b.halfWidth, bark }, b.count * 2), materials: {} };
    }
    case 'roof': {
      if ((piece.kind ?? 'log') === 'log') {
        const b = boardsFromLog(piece.radius);
        return { pieces: repeat({ kind: 'roof', length: piece.length, radius: b.halfWidth, bark }, b.count), materials: {} };
      }
      return { pieces: [{ kind: 'roof', length: piece.length, radius: piece.radius, bark }], materials: {} };
    }
    case 'gable':
      return { pieces: repeat({ kind: 'gable', length: GABLE.height, radius: GABLE.halfWidth, peak: GABLE.peak, bark }, 2), materials: {} };
    case 'door':
      return { pieces: [{ kind: 'door', length: DOOR_HEIGHT, radius: DOOR_HALF_WIDTH, bark }], materials: { hinges: -1 } };
    case 'bed':
      return { pieces: [{ kind: 'bed', length: BED_SIZE.length, radius: BED_SIZE.halfWidth, bark }], materials: { fibre: -BED_FIBRE } };
    case 'stairs':
      return { pieces: [{ kind: 'stairs', length: STAIRS.own * STAIRS.run, radius: STAIRS.halfWidth, rise: STAIRS.own, bark }], materials: {} };
    case 'shelf': {
      const length = Math.min(piece.length, SHELF.longest), rest = piece.length - length;
      return { pieces: [{ kind: 'shelf', length, radius: Math.min(piece.radius, SHELF.halfDepth), bark }, ...(rest >= OFFCUT ? [{ kind: 'plank' as const, length: rest, radius: piece.radius, bark }] : [])], materials: {} };
    }
    case 'nestbox':
      return { pieces: piece.length - NESTBOX_BOARD >= OFFCUT ? [{ kind: 'plank', length: piece.length - NESTBOX_BOARD, radius: piece.radius, bark }] : [], materials: {}, item: ItemType.NESTBOX };
    case 'table':
      return { pieces: [{ kind: 'table', length: TABLE_SIZE.length, radius: TABLE_SIZE.halfWidth, bark }], materials: {} };
    case 'stools': {
      // What is left of a long log goes on being a log.
      const rest = piece.length - 0.8 - KERF;
      return { pieces: [...repeat({ kind: 'stool', length: STOOL_SIZE.length, radius: STOOL_SIZE.halfWidth, bark }, 2), ...(rest >= MIN_PIECE ? [{ kind: 'log' as const, length: rest, radius: piece.radius, bark, notches: 'none' as const }] : [])], materials: {} };
    }
    case 'window':
      return { pieces: [{ kind: 'window', length: WINDOW.height, radius: WINDOW.halfWidth, bark }, ...(piece.length - WINDOW.board >= OFFCUT ? [{ kind: 'plank' as const, length: piece.length - WINDOW.board, radius: piece.radius, bark }] : [])], materials: { glass: -WINDOW.glass } };
    case 'cut':
      return { pieces: repeat({ kind: piece.kind, length: each, radius: piece.radius, bark }, n), materials: {} };
    case 'apart':
      if (piece.kind === 'gable') return { pieces: repeat({ kind: 'plank', length: GABLE.log, radius: 0.13, bark }, 2), materials: {} };
      if (piece.kind === 'stairs') return { pieces: repeat({ kind: 'plank', length: STAIRS.log, radius: 0.13, bark }, 3), materials: {} };
      if (piece.kind === 'shelf') return { pieces: [{ kind: 'plank', length: piece.length, radius: piece.radius, bark }], materials: {} };
      if (piece.kind === 'window') return { pieces: [{ kind: 'plank', length: WINDOW.board, radius: 0.13, bark }], materials: { glass: WINDOW.glass } };
      return { pieces: repeat({ kind: 'plank', length: piece.length, radius: piece.radius / 3, bark }, 3), materials: { hinges: 1 } };
  }
}
