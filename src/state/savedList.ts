/**
 * Things a world has grown on its own (flowers, trees), kept per world in
 * localStorage: one short list each, written a moment after it changes.
 */
export class SavedList<T> {
  private list: T[] = [];
  private save: (() => void) | null = null;
  private now: (() => void) | null = null;
  /** Grows with every change. */
  version = 0;

  /** `read` checks one saved entry; `most` is how many a world keeps. */
  constructor(private readonly keyOf: (seed: number, worldType: string) => string, private readonly read: (saved: Partial<T>) => T | null, readonly most: number) {}

  get all(): readonly T[] { return this.list; }

  set(list: T[]): void {
    this.list = list;
    this.version++;
    this.save?.();
  }

  /** Writes what has changed now, not in a moment. */
  write(): void { this.now?.(); }

  load(saved: unknown): void {
    this.list = !Array.isArray(saved) ? [] : saved.flatMap((s: Partial<T> | null) => {
      const one = s && typeof s === 'object' ? this.read(s) : null;
      return one ? [one] : [];
    }).slice(-this.most);
    this.version++;
  }

  /** Reads a world's list and keeps it saved until the returned function is called. */
  bind(seed: number, worldType: string): () => void {
    const key = this.keyOf(seed, worldType);
    try { this.load(JSON.parse(window.localStorage.getItem(key) ?? 'null')); } catch { this.load(null); }
    const write = () => { try { window.localStorage.setItem(key, JSON.stringify(this.list)); } catch { /* storage full or blocked */ } };
    let soon: ReturnType<typeof setTimeout> | null = null;
    this.save = () => { soon ??= setTimeout(() => { soon = null; write(); }, 2000); };
    const now = () => { if (soon) { clearTimeout(soon); soon = null; write(); } };
    this.now = now;
    // Phones often skip beforeunload; pagehide comes on both.
    window.addEventListener('beforeunload', now);
    window.addEventListener('pagehide', now);
    return () => { now(); this.save = this.now = null; window.removeEventListener('beforeunload', now); window.removeEventListener('pagehide', now); this.load(null); };
  }
}
