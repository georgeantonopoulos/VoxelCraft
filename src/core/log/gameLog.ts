/**
 * What went wrong in somebody's game, for whoever mends it. A short diary of this visit (errors, how the machine is doing, blows
 * into rock, words typed after /bug) goes to the game's own site, `functions/log.js`, which keeps it for 30 days. No name, no
 * address and nothing outside the game is in it. Read it with `node scripts/read-logs.mjs`.
 */
export interface LogLine { /** Seconds since the page opened. */ s: number; what: string; [detail: string]: unknown }

const MOST = 300, ERRORS = 30;
/** Seconds between two sendings; before what cannot wait; and once a visit has sent `OFTEN` times: the store takes 1000 a day from everybody. */
const EVERY = 120, SOON = 15, SELDOM = 1800, OFTEN = 40;

/** The lines themselves: the oldest go first, except errors, and the same error twice is one line with a count. */
export class Diary {
  lines: LogLine[] = [];
  dropped = 0;
  /** False when it only counted up a line that was there. */
  add(line: LogLine): boolean {
    const same = line.what === 'error' ? this.lines.find((l) => l.what === 'error' && l.text === line.text) : undefined;
    if (same) { same.times = ((same.times as number | undefined) ?? 1) + 1; same.last = line.s; return false; }
    // After so many different ones the first tell enough.
    if (line.what === 'error' && this.lines.filter((l) => l.what === 'error').length >= ERRORS) { this.dropped++; return false; }
    this.lines.push(line);
    if (this.lines.length <= MOST) return true;
    const at = this.lines.findIndex((l) => l.what !== 'error' && l.what !== 'bug' && l.what !== 'start');
    this.lines.splice(Math.max(0, at), 1);
    this.dropped++;
    return true;
  }
}

const diary = new Diary();
const visit = `${new Date().toISOString().slice(0, 16).replace(':', '')}-${Math.random().toString(36).slice(2, 8)}`;
let about: Record<string, unknown> = {}, sentAt = -Infinity, sendings = 0, fresh = false, on = false, timer = 0;

const now = () => Math.round(performance.now() / 100) / 10;

const send = (): void => {
  window.clearTimeout(timer);
  timer = 0;
  if (!on || !fresh) return;
  fresh = false;
  sentAt = now();
  sendings++;
  const body = JSON.stringify({ visit, about, dropped: diary.dropped, lines: diary.lines });
  // `keepalive`: it still goes out when the page is closing (browsers take up to 64 kB of that).
  void fetch('/log', { method: 'POST', body, keepalive: body.length < 60_000, headers: { 'Content-Type': 'application/json' } })
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); })
    .catch(() => { fresh = true; later(false); });
};

const later = (soon: boolean): void => {
  if (!on || (timer && !soon)) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(send, Math.max(1, sentAt + (sendings > OFTEN ? SELDOM : soon ? SOON : EVERY) - now()) * 1000);
};

/** Writes a line; `soon` for what should not wait for the next regular sending. */
export const note = (what: string, detail: Record<string, unknown> = {}, soon = false): void => {
  // An error in every frame is news once.
  if (!diary.add({ s: now(), what, ...detail })) soon = false;
  fresh = true;
  later(soon);
};

/** What stays true for the whole visit: the machine, the world. */
export const noteAbout = (facts: Record<string, unknown>): void => { about = { ...about, ...facts }; };

/** Of things only what they are: written out whole, a piece of land is megabytes. */
const inWords = (x: unknown): string => {
  if (x instanceof Error) return `${x.message}\n${x.stack ?? ''}`.slice(0, 700);
  if (typeof x !== 'object' || !x) return String(x).slice(0, 700);
  const { message, type, name } = x as { message?: unknown; type?: unknown; name?: unknown };
  return `[${[x.constructor?.name, type, name, message].filter((w) => typeof w === 'string' && w).join(' ')}]`.slice(0, 700);
};

/** While somebody plays: once a minute how smoothly it ran, and the longest wait between two pictures. Returns what stops it. */
export const notePace = (): (() => void) => {
  let frames = 0, last = 0, worst = 0, from = performance.now(), id = 0;
  const step = (t: number) => { if (last && !document.hidden) worst = Math.max(worst, t - last); last = t; frames++; id = requestAnimationFrame(step); };
  id = requestAnimationFrame(step);
  const every = window.setInterval(() => {
    const t = performance.now();
    // Nobody is looking: a tab left open says nothing all night.
    if (!document.hidden && frames > 0) note('pace', { fps: Math.round(frames / (t - from) * 1000), longest: Math.round(worst), sharpness: (window as unknown as { __vcDynamicResolution?: number }).__vcDynamicResolution });
    frames = worst = 0;
    from = t;
  }, 60_000);
  return () => { cancelAnimationFrame(id); window.clearInterval(every); };
};

/** What was written last. */
export const lastLine = (): LogLine | undefined => diary.lines.at(-1);

/** Starts listening. Sends only from the published game (or with ?log), never from a developer's machine or a test. */
export const startLog = (): void => {
  const ask = new URLSearchParams(window.location.search);
  on = ask.has('log') || (import.meta.env.PROD && !ask.has('test') && !/^(localhost|127\.|\[::1\])/.test(window.location.hostname));
  noteAbout({
    build: document.querySelector<HTMLScriptElement>('script[src*="index-"]')?.src.split('/').pop() ?? 'dev',
    browser: navigator.userAgent, cores: navigator.hardwareConcurrency, screen: `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`, webgpu: 'gpu' in navigator,
  });
  note('start');
  window.addEventListener('error', (e) => note('error', { text: inWords(e.error ?? e.message) }, true));
  window.addEventListener('unhandledrejection', (e) => note('error', { text: inWords(e.reason) }, true));
  const said = console.error;
  console.error = (...all: unknown[]) => { said(...all); note('error', { text: all.map(inWords).join(' ').slice(0, 900) }, true); };
  // Closing or leaving the tab: what is not sent yet goes now.
  window.addEventListener('pagehide', send);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') send(); });
  (window as unknown as { __log?: Diary }).__log = diary;
};
