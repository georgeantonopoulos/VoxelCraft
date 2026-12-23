/**
 * Reads a Chrome CPU profile and says what the longest frames were made of:
 * everything the main thread did from one drawn frame to the next.
 */
const FRAME = 'tick FrameLimiter';
const REST = new Set(['(idle)', '(root)']);

export const slowest = (profile, count = 5) => {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  for (const n of profile.nodes) for (const c of n.children ?? []) byId.get(c).parent = n;
  for (const n of profile.nodes) {
    const { functionName, url, lineNumber } = n.callFrame;
    n.label = `${functionName || '(anonymous)'} ${url ? `${url.split('?')[0].split('/').pop()}:${lineNumber + 1}` : ''}`.trim();
  }
  const stackOf = (n) => { const s = []; for (; n; n = n.parent) s.push(n.label); return s; };

  const frames = [];
  let at = profile.startTime, now = null, drawing = false;
  profile.samples.forEach((id, i) => {
    at += profile.timeDeltas[i];
    const ms = (profile.timeDeltas[i + 1] ?? 0) / 1000;
    const leaf = byId.get(id), stack = stackOf(leaf);
    const inFrame = stack.some((l) => l.startsWith(FRAME));
    if (!now || (inFrame && !drawing)) frames.push(now = { at: (at - profile.startTime) / 1000, ms: 0, busy: 0, self: new Map(), whole: new Map() });
    drawing = inFrame;
    now.ms += ms;
    if (REST.has(leaf.callFrame.functionName)) return;
    now.busy += ms;
    now.self.set(leaf.label, (now.self.get(leaf.label) ?? 0) + ms);
    for (const label of new Set(stack)) now.whole.set(label, (now.whole.get(label) ?? 0) + ms);
  });

  const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([label, ms]) => `${ms.toFixed(1)} ${label}`);
  return frames.sort((a, b) => b.busy - a.busy).slice(0, count).map((f) => ({
    at: Math.round(f.at), ms: +f.ms.toFixed(1), busy: +f.busy.toFixed(1), whole: top(f.whole, 60), self: top(f.self, 12),
  }));
};
