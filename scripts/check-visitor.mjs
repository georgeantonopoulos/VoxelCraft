// The great shell, played with real keys and clicks: taken up on a beach and blown by day (`shell`),
// blown three times at a wandering light on a clear night, until what comes down has gone again (`visit`),
// and under a closed wood, where nothing comes down (`wood`); one walks off in the middle of it (`cut`), or looks away from the page for a while (`gap`). Keeps the sounds as .wav.
//   node scripts/check-visitor.mjs [out dir] [url] [shell|touch|visit|cut|gap|wood ...]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const [out = 'output/visitor', at = 'http://localhost:3000', ...only] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); };
const open = async (query) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 })).newPage();
  page.on('pageerror', (e) => ok(false, `page error: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') ok(false, `console: ${m.text().slice(0, 200)}`); });
  await page.goto(`${url}/?${query}`);
  await page.waitForFunction('!!window.__vcTest');
  const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
  await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready();`);
  return {
    page, run, wait: (ms) => page.waitForTimeout(ms), shot: (n) => page.screenshot({ path: `${out}/${n}.png` }),
    blow: async () => { await page.mouse.move(640, 360); await page.mouse.click(640, 360, { button: 'right', delay: 60 }); },
    hold: () => run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('conch')); await t.frames(12);`),
    said: () => run('return __said'),
    /** Starts to listen; the second call brings what was heard. */
    listen: (seconds) => run(`window.__heard = __audioManager.ambience.debugCapture(${seconds}); return 0`),
    keep: async (name) => {
      const { rate, data, peak } = await run(`const h = await __heard, n = h.left.length, b = new Int16Array(n * 2); let peak = 0;
        for (let i = 0; i < n; i++) { const l = h.left[i], r = h.right[i]; peak = Math.max(peak, Math.abs(l), Math.abs(r)); b[i * 2] = Math.max(-1, Math.min(1, l)) * 32767; b[i * 2 + 1] = Math.max(-1, Math.min(1, r)) * 32767; }
        const u = new Uint8Array(b.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
        return { rate: h.sampleRate, data: btoa(s), peak };`);
      const pcm = Buffer.from(data, 'base64'), head = Buffer.alloc(44);
      head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
      head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
      writeFileSync(`${out}/${name}.wav`, Buffer.concat([head, pcm]));
      return peak;
    },
  };
};

const parts = {
  shell: async () => {
    const g = await open('test=conch&time=11');
    await g.shot('shell-lying');
    await g.page.keyboard.press('q');
    await g.wait(1500);
    ok(await g.run(`const s = __inventoryStore.getState(); return s.getItemCount('conch') === 1 && s.inventorySlots[s.selectedSlotIndex] === 'conch'`), 'shell: Q takes it up, and it is in the hand');
    ok(!(await g.run('return __forage.lying().some((l) => l.kind === "conch")')), 'shell: it lies there no more');
    ok((await g.said()).some((s) => /blows it/.test(s)), 'shell: says what it is for');
    await g.run('t.look(0, 4)');
    await g.listen(8);
    await g.blow();
    await g.wait(2200);
    await g.shot('shell-blown');
    const peak = await g.keep('shell');
    ok(peak > 0.12 && peak < 0.9, `shell: heard, peak ${peak.toFixed(2)}`);
    ok((await g.run('return __visitor.now().calls')) === 0, 'shell: by day nobody answers');
  },
  /** The same find by touch: buttons only. */
  touch: async () => {
    const g = await open('test=conch&time=11');
    const tap = async (label, wait) => { const b = g.page.getByRole('button', { name: label, exact: true }); await b.dispatchEvent('pointerdown'); await g.wait(80); await b.dispatchEvent('pointerup').catch(() => {}); await g.wait(wait); };
    await g.run(`__settings.getState().setInputMode('touch'); window.__blown = 0; addEventListener('vc-audio-conch', () => __blown++); await t.wait(600);`);
    await tap('Gather', 1500);
    ok(await g.run(`const s = __inventoryStore.getState(); return s.getItemCount('conch') === 1 && s.inventorySlots[s.selectedSlotIndex] === 'conch'`), 'touch: Gather takes it up');
    await g.shot('touch-held');
    await tap('Blow', 900);
    ok(await g.run('return __blown') === 1, 'touch: Blow blows it once');
    console.log((await g.said()).map((s) => `       ${s}`).join('\n'));
  },
  visit: async () => {
    const g = await open('test=visitor&weather=clear');
    await g.hold();
    await g.blow(); await g.wait(4600); await g.shot('visit-1');
    ok((await g.run('return __visitor.now().calls')) === 1, 'visit: the light has heard the first call');
    ok((await g.said()).some((s) => /Call it again/.test(s)), 'visit: says to call again');
    await g.wait(1400); await g.blow(); await g.wait(4600); await g.shot('visit-2');
    await g.wait(1400);
    await g.listen(47);
    await g.run(`window.__long = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => __long.push(Math.round(e.duration)))).observe({ entryTypes: ['longtask'] }); return 0`);
    await g.blow(); await g.wait(2600);
    console.log(`     blocked while it is called down: ${(await g.run('return __long')).join(', ') || 'nothing over 50'} ms`);
    const now = await g.run('return __visitor.now()');
    ok(now.visiting, 'visit: at the third call it sets out');
    await g.run(`const p = __visitor.now().place; t.lookAt(p.x, p.y - 2, p.z); window.__slow = []; let last = performance.now(); const tick = (n) => { __slow.push(n - last); last = n; if (__slow.length < 6000) requestAnimationFrame(tick); }; requestAnimationFrame(tick);`);
    for (const s of [6, 11, 17, 23, 30, 34.2]) {
      const since = await g.run('return __visitor.now().since');
      await g.wait(Math.max(0, (s - since) * 1000)); await g.shot(`visit-at-${s}`);
    }
    await g.page.waitForFunction('!__visitor.now().visiting', null, { timeout: 30000 });
    ok(true, 'visit: it has gone');
    const slow = await g.run('return __slow.slice(5).sort((a, b) => a - b)');
    console.log(`     frames: middle ${slow[slow.length >> 1].toFixed(1)} ms, 99 of 100 under ${slow[Math.floor(slow.length * 0.99)].toFixed(1)} ms, worst ${slow.at(-1).toFixed(0)} ms (pictures taken meanwhile)`);
    const peak = await g.keep('visit');
    ok(peak > 0.12 && peak < 0.95, `visit: heard, peak ${peak.toFixed(2)}`);
    await g.blow(); await g.wait(3000);
    ok(!(await g.run('return __visitor.now().visiting')) && (await g.run('return __visitor.now().calls')) === 0, 'visit: nobody answers again that night');
  },
  cut: async () => {
    const g = await open('test=visitor&weather=clear');
    await g.page.keyboard.press('z'); await g.page.keyboard.press('z'); // sound waits for a key
    await g.run(`window.__gaps = []; let last = performance.now(); const tick = (n) => { __gaps.push(n - last); last = n; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
      __visitor.awake(10); __visitor.call(3); await t.wait(2200); const p = __visitor.now().place; t.lookAt(p.x, p.y - 2, p.z);`);
    await g.wait(16000);
    // No pictures are taken here, so these are the game's own.
    const gaps = await g.run('return __gaps.slice(2).sort((a, b) => a - b)');
    console.log(`     frames while it comes and plays: middle ${gaps[gaps.length >> 1].toFixed(1)} ms, 99 of 100 under ${gaps[Math.floor(gaps.length * 0.99)].toFixed(1)} ms, worst ${gaps.at(-1).toFixed(0)} ms`);
    ok(await g.run('return __visitor.now().visiting'), 'cut: it plays');
    // Blown again and again meanwhile: its own sound must still be the one that is silenced.
    await g.run(`for (let i = 0; i < 4; i++) window.dispatchEvent(new CustomEvent('vc-audio-visitor', { detail: { x: 0, y: 0, z: 0, part: 'answer', step: i } })); return 0`);
    const loud = async () => { await g.listen(2); await g.wait(2300); return g.keep('cut'); };
    const before = await loud();
    await g.run('const p = window.__stood = t.player(); t.teleport(p.x + 400, p.y + 60, p.z);');
    await g.wait(1200);
    ok(!(await g.run('return __visitor.now().visiting')), 'cut: far away it is over');
    // Far off, anything is faint: back where it stood, what still plays would be loud.
    await g.run('t.teleport(__stood.x, __stood.y + 1, __stood.z);'); await g.wait(600);
    const after = await loud();
    ok(after < 0.2, // the land by itself is 0.14
       `cut: and silent (peak ${before.toFixed(2)}, then ${after.toFixed(2)})`);
  },
  /** Nobody looks for a while (a hidden tab draws nothing, but its sound runs on): the part is shown again, and heard. */
  gap: async () => {
    const g = await open('test=visitor&weather=clear');
    await g.page.keyboard.press('z'); await g.page.keyboard.press('z');
    await g.run(`const real = window.requestAnimationFrame.bind(window); window.__away = false; const kept = [];
      window.requestAnimationFrame = (f) => real((n) => { if (__away) kept.push(f); else f(n); }); window.__back = () => { __away = false; for (const f of kept.splice(0)) requestAnimationFrame(f); };
      __visitor.awake(10); __visitor.call(3); await t.wait(2200);`);
    await g.wait(17000);
    const before = await g.run('return __visitor.now()');
    await g.run('window.__away = true; return 0'); await g.wait(24000); await g.run('__back(); return 0'); await g.wait(1500);
    const after = await g.run('return __visitor.now()');
    ok(before.visiting && after.visiting && after.since < before.since, `gap: it plays again from its beginning (${before.since?.toFixed(1)} s, then ${after.since?.toFixed(1)} s)`);
    await g.listen(3); await g.wait(3300);
    const peak = await g.keep('gap');
    ok(peak > 0.1 && peak < 0.9, `gap: and is heard, peak ${peak.toFixed(2)}`);
  },
  wood: async () => {
    const g = await open('test=forest&time=1&weather=clear&give=conch:1');
    await g.run('__wanderers.set(3); __visitor.awake(10); await t.wait(6000); const l = __wanderers.get()[0], p = t.player(); t.lookAt(p.x + l.x * 100, p.y + l.y * 100, p.z + l.z * 100);');
    await g.hold();
    for (let i = 0; i < 3; i++) { await g.blow(); await g.wait(6000); }
    ok(!(await g.run('return __visitor.now().visiting')), 'wood: under a closed roof of leaves it does not come');
    ok((await g.said()).some((s) => /open ground/.test(s)), 'wood: and it says why');
  },
};
await Promise.all((only.length ? only : Object.keys(parts)).map((p) => parts[p]().catch((e) => ok(false, `${p}: ${e.message}`))));
await browser.close();
process.exit(failed ? 1 : 0);
