/** Runs in the page before anything else: a clock that can be stopped and moved by hand. */
export const clock = () => {
  const real = { now: performance.now.bind(performance), date: Date.now, raf: window.requestAnimationFrame.bind(window), caf: window.cancelAnimationFrame.bind(window), set: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window) };
  let held = false, now = 0, dateAt = 0, id = 1e9;
  const frames = new Map(), waits = new Map();
  performance.now = () => (held ? now : real.now());
  Date.now = () => (held ? Math.round(dateAt + now) : real.date());
  window.requestAnimationFrame = (f) => {
    const n = ++id; frames.set(n, f);
    if (!held) real.raf((t) => { if (!held && frames.delete(n)) f(t); });
    return n;
  };
  window.cancelAnimationFrame = (n) => { if (!frames.delete(n)) real.caf(n); };
  window.setTimeout = (f, ms = 0, ...a) => {
    if (!held || typeof f !== 'function') return real.set(f, ms, ...a);
    const n = ++id; waits.set(n, { at: now + ms, f: () => f(...a) }); return n;
  };
  window.clearTimeout = (n) => { if (!waits.delete(n)) real.clear(n); };
  window.__clock = {
    hold() { now = real.now(); dateAt = real.date() - now; held = true; },
    get now() { return now; },
    /** Back to an earlier moment: the same wind and waves once more. */
    back(to) { dateAt += now - to; now = to; },
    /** One frame on; then lets workers and promises have their turn. */
    async step(ms, after) {
      now += ms;
      for (const [n, x] of [...waits].sort((a, b) => a[1].at - b[1].at)) if (x.at <= now && waits.delete(n)) x.f();
      const due = [...frames]; frames.clear();
      for (const [, f] of due) f(now);
      const kept = after?.();
      await new Promise((r) => real.set(r, 0));
      return kept;
    },
  };
};
