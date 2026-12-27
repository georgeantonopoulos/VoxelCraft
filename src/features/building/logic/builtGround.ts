import { useLogStore, type LogData } from '@/state/LogStore';
import { besidePiece } from './beside';

/** Ground somebody has built on, for what grows: shrubs keep off it. */
const CELL = 4, LONGEST = 4;
let logs: Record<string, LogData> | null = null, signed = '', version = 0;
const squares = new Map<string, LogData[]>();

const look = (): void => {
  const now = useLogStore.getState().logs;
  if (now === logs) return;
  logs = now;
  const placed = Object.values(now).filter((l) => l.state === 'placed'), sign = placed.map((l) => `${l.id}:${l.position[0].toFixed(1)},${l.position[2].toFixed(1)}`).join('|');
  if (sign === signed) return;
  signed = sign; version++; squares.clear();
  for (const l of placed) {
    const key = `${Math.floor(l.position[0] / CELL)},${Math.floor(l.position[2] / CELL)}`, there = squares.get(key);
    if (there) there.push(l); else squares.set(key, [l]);
  }
};

export const builtGround = {
  /** Changes when a piece is placed, moved or taken away; loose ones do not count. */
  get version(): number { look(); return version; },
  /** Whether a placed piece is within `reach` metres. */
  near(x: number, z: number, reach: number): boolean {
    look();
    if (!squares.size) return false;
    const c = (v: number) => Math.floor(v / CELL), wide = reach + LONGEST;
    for (let b = c(z - wide); b <= c(z + wide); b++) for (let a = c(x - wide); a <= c(x + wide); a++) if (squares.get(`${a},${b}`)?.some((l) => besidePiece(l, x, z) < reach)) return true;
    return false;
  },
};
