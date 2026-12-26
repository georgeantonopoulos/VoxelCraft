import type { LogData } from '@/state/LogStore';

/**
 * The workbench built in one go from the boards in the arms (pure). It is a
 * piece like any other (kind 'bench') and furniture (furniture.ts).
 */

/** Length of board a bench takes (m): two boards split from any trunk, or three halves. */
export const BENCH_BOARDS = 4.4;
const isBenchBoard = (l: LogData): boolean => l.kind === 'plank' && l.radius >= 0.09;

/** The boards of a load that a bench would use up (the last taken up first), or null when there are too few. */
export const boardsForBench = (load: (LogData | undefined)[]): LogData[] | null => {
  const used: LogData[] = [];
  let sum = 0;
  for (let i = load.length - 1; i >= 0; i--) {
    const l = load[i];
    if (!l || !isBenchBoard(l)) continue;
    used.push(l);
    sum += l.length;
    if (sum >= BENCH_BOARDS - 1e-6) return used;
  }
  return null;
};
