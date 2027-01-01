import { create } from 'zustand';
import { loadOf, STAIRS, type PieceKind } from '@features/building/logic/pieces';
import { GABLE } from '@features/building/logic/gable';
import { WINDOW } from '@features/building/logic/window';

export { PLANK_THICKNESS, ROOF_THICKNESS, DOOR_THICKNESS, BENCH_SIZE, pieceHalfDepth, isBoard, loadOf, type PieceKind } from '@features/building/logic/pieces';

/**
 * Logs sawn from felled trees, and every building piece shaped from them at
 * a workbench. Loose pieces are physics bodies lying in the world; a carried
 * piece is held by the player; placed pieces are part of a build (static).
 * One source of truth for all three, so carrying and building never
 * duplicate or lose a piece.
 */
export type LogState = 'loose' | 'carried' | 'placed';

/** Saddle notches cut into a log: none, one end (local +Y), or both ends. */
export type NotchFormation = 'none' | 'one' | 'both';

export interface LogData {
  id: string;
  position: [number, number, number];
  /** Orientation as a quaternion (x, y, z, w); the piece's long axis is local +Y. */
  rotation: [number, number, number, number];
  length: number;
  radius: number;
  /** Bark colour of the tree it came from. */
  bark: string;
  state: LogState;
  kind?: PieceKind;
  /** Logs only: saddle notches near the ends (they interlock at corners). */
  notches?: NotchFormation;
  /** Doors only: swung open. */
  open?: boolean;
  /** Doors only: which way it swings (+1 or -1 about its hinge). */
  swing?: 1 | -1;
  /** Furniture only: how far each leg reaches below the level foot (m), in the order of its `legs` (pieces.ts). */
  feet?: [number, number, number, number];
  /** Gables only: their outline (building/logic/gable.ts). */
  peak?: [x: number, left: number, right: number];
  /** Stairs only: how high they go (m). */
  rise?: number;
  /** Set on a workbench (the bench's id: its top plank, or the bench itself) waiting to be shaped. */
  onBench?: string;
}

/** The piece the player placed most recently (for noticing a bench they just finished). */
export const lastPlaced = { id: '', at: 0, /** Made on the spot (a bench out of boards), not only set down. */ made: false };

/**
 * How much a piece weighs in the arms. A full wall log fills them; a door
 * leaves room for a few boards; six tall planks or twelve short ones make a
 * load.
 */
export const CARRY_CAPACITY = 6;
/** What was made to measure for its place has the size it left the bench with again once it is in the arms. */
const ownSize: Partial<Record<PieceKind, Pick<LogData, 'length' | 'radius' | 'peak' | 'rise'>>> = {
  stairs: { length: STAIRS.own * STAIRS.run, radius: STAIRS.halfWidth, rise: STAIRS.own },
  gable: { length: GABLE.height, radius: GABLE.halfWidth, peak: GABLE.peak },
  window: { length: WINDOW.height, radius: WINDOW.halfWidth },
};
interface LogStoreState {
  logs: Record<string, LogData>;
  addLogs: (logs: LogData[]) => void;
  updateLog: (id: string, patch: Partial<LogData>) => void;
  removeLog: (id: string) => void;
  removeLogs: (ids: string[]) => void;
  /** Everything in the player's arms, in the order it was taken up. */
  carried: string[];
  /** The piece in hand: the last taken up, placed first (null when empty-handed). */
  carriedId: string | null;
  /** Weight of the load (see loadOf). */
  carryLoad: () => number;
  /** Would this piece still fit in the arms? */
  canCarry: (id: string) => boolean;
  /** Take a loose or placed piece into the arms; false if it does not fit. */
  pickUp: (id: string) => boolean;
  /** A carried piece left the arms (placed, set down): drop it from the load. */
  release: (id: string) => void;
}

/** The load, with the piece in hand kept in step (its last entry). */
const carriedState = (carried: string[]) => ({ carried, carriedId: carried.length ? carried[carried.length - 1] : null });

export const useLogStore = create<LogStoreState>((set, get) => ({
  logs: {},
  carried: [],
  carriedId: null,
  addLogs: (logs) => set({ logs: { ...get().logs, ...Object.fromEntries(logs.map((l) => [l.id, l])) } }),
  updateLog: (id, patch) => {
    const cur = get().logs[id];
    if (!cur) return;
    set({ logs: { ...get().logs, [id]: { ...cur, ...patch } } });
  },
  removeLog: (id) => get().removeLogs([id]),
  removeLogs: (ids) => {
    const gone = new Set(ids);
    const rest = Object.fromEntries(Object.entries(get().logs).filter(([id]) => !gone.has(id)));
    set({ logs: rest, ...carriedState(get().carried.filter((id) => !gone.has(id))) });
  },
  carryLoad: () => get().carried.reduce((sum, id) => sum + (get().logs[id] ? loadOf(get().logs[id]) : 0), 0),
  canCarry: (id) => {
    const piece = get().logs[id];
    return !!piece && get().carryLoad() + loadOf(piece) <= CARRY_CAPACITY + 1e-6;
  },
  pickUp: (id) => {
    const piece = get().logs[id];
    if (!piece || piece.state === 'carried' || !get().canCarry(id)) return false;
    set({
      logs: { ...get().logs, [id]: { ...piece, ...ownSize[piece.kind ?? 'log'], state: 'carried', onBench: undefined, open: undefined } },
      ...carriedState([...get().carried, id]),
    });
    return true;
  },
  release: (id) => set(carriedState(get().carried.filter((c) => c !== id))),
}));

if (typeof window !== 'undefined') {
  (window as unknown as { __logStore?: typeof useLogStore }).__logStore = useLogStore;
}
