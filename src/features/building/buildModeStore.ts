import { create } from 'zustand';
import { useLogStore, type LogData, type PieceKind } from '@/state/LogStore';
import { modesFor, type PlaceMode } from './logic/buildSnap';
import { boardsForBench } from './logic/workbench';
import { findBenches } from './logic/benches';

/** How each kind of piece is set down (R or the wheel steps through its modes). */
interface BuildModeState {
  /** What the player chose, per kind. */
  modes: Partial<Record<PieceKind, PlaceMode>>;
}

export const useBuildModeStore = create<BuildModeState>(() => ({ modes: {} }));

type Wood = Pick<ReturnType<typeof useLogStore.getState>, 'logs' | 'carried' | 'carriedId'>;

/** Is there a workbench in this world? (asked every frame: worked out once per change of the pieces) */
let asked: { logs: Wood['logs'] | null; bench: boolean } = { logs: null, bench: false };
const hasBench = (logs: Wood['logs']): boolean => {
  if (asked.logs !== logs) asked = { logs, bench: findBenches(Object.values(logs)).length > 0 };
  return asked.bench;
};

/** The ways the piece in hand can be set down now. With boards enough for a workbench in the arms, that is one of them. */
const waysOf = ({ logs, carried, carriedId }: Wood): PlaceMode[] => {
  const kind = carriedId ? logs[carriedId]?.kind : undefined;
  const ways = modesFor(kind);
  return kind === 'plank' && boardsForBench(carried.map((id) => logs[id])) ? [...ways, 'bench'] : ways;
};

/** How the piece in hand will be set down. Until a world has its first workbench, boards enough for one offer it first. */
export const placeModeOf = (wood: Wood, { modes }: BuildModeState): PlaceMode => {
  const ways = waysOf(wood);
  const kind = (wood.carriedId && wood.logs[wood.carriedId]?.kind) || 'log';
  const chosen = modes[kind];
  if (chosen && ways.includes(chosen)) return chosen;
  return ways.includes('bench') && !hasBench(wood.logs) ? 'bench' : ways[0];
};

/** The next way (R, the wheel, or Turn on a touch screen). */
export const turnPiece = (): void => {
  const wood = useLogStore.getState();
  if (!wood.carriedId) return;
  const ways = waysOf(wood);
  const kind = wood.logs[wood.carriedId]?.kind ?? 'log';
  const next = ways[(ways.indexOf(placeModeOf(wood, useBuildModeStore.getState())) + 1) % ways.length];
  useBuildModeStore.setState(({ modes }) => ({ modes: { ...modes, [kind]: next } }));
};

/** What the player calls a piece. */
export const pieceName = (kind: PieceKind | undefined, notches?: string): string => {
  switch (kind) {
    case 'plank': return 'plank';
    case 'post': return 'post';
    case 'roof': return 'roof board';
    case 'door': return 'door';
    case 'bench': return 'workbench';
    default: return notches && notches !== 'none' ? 'notched log' : 'log';
  }
};

/** What is in the arms, in words: "3 planks and a door". */
export const loadSummary = (pieces: (Pick<LogData, 'kind' | 'notches'> | undefined)[]): string => {
  const counts = new Map<string, number>();
  for (const p of pieces) if (p) { const n = pieceName(p.kind, p.notches); counts.set(n, (counts.get(n) ?? 0) + 1); }
  const parts = [...counts].map(([name, k]) => (k === 1 ? `a ${name}` : `${k} ${name}s`));
  return parts.length <= 1 ? (parts[0] ?? 'nothing') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
};

if (typeof window !== 'undefined') {
  (window as unknown as { __buildMode?: typeof useBuildModeStore }).__buildMode = useBuildModeStore;
}
