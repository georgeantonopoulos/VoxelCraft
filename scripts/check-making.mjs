// Plays what can be made of finds the way a player does, with real keys and clicks:
// takes finds up where they lie, cuts a pine for resin, makes each thing on the stump,
// sets it up, sees what it does, and takes it back.
//   node scripts/check-making.mjs [out dir] [url] [shovel|finds|resin|torch|marker|chime|cage|whistle|bell|save|back|touch|pages ...]
import { chromium } from 'playwright-core';
import { lay, makeByHand, take } from './stump.mjs';
import { mkdirSync, readFileSync } from 'node:fs';

const [out = 'output/making', at = 'http://localhost:3000', ...only] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };

const open = async (query) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
  page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
  const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
  const click = async (button, wait = 700) => { await page.mouse.move(640, 360); await page.mouse.down({ button }); await page.waitForTimeout(60); await page.mouse.up({ button }); await page.waitForTimeout(wait); };
  const key = async (k, wait = 700) => { await page.keyboard.press(k); await page.waitForTimeout(wait); };
  const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
  await page.goto(`${url}/?${query}`);
  await page.waitForFunction('!!window.__vcTest');
  await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready();`);
  const g = { page, run, click, key, shot };
  g.has = (item) => run(`return __inventoryStore.getState().getItemCount('${item}')`);
  g.pouch = () => run(`const m = __materials.getState(); return { resin: m.resin, feather: m.feather, shell: m.shell, antler: m.antler, fibre: m.fibre }`);
  g.hold = (item) => run(`const s = __inventoryStore.getState(), i = s.inventorySlots.indexOf('${item}'); s.setSelectedSlotIndex(i); await t.frames(20); return i;`);
  g.inHand = () => run(`const s = __inventoryStore.getState(); return s.inventorySlots[s.selectedSlotIndex]`);
  /** On the stump, by hand. */
  g.make = async (item, sign, picture) => {
    await g.hold('stick');
    await makeByHand(page, item, async () => { if (picture) await shot(picture); });
    await page.mouse.move(640, 360); // moving the mouse turns the view: before anything is looked at
    await page.waitForTimeout(900);
    ok(await g.inHand() === item, `${sign}: ${item} in the hand`);
  };
  g.set = (type) => run(`return [...__worldStore.getState().entities.values()].filter((e) => e.type === '${type}').map((e) => ({ id: e.id, x: e.position.x, y: e.position.y, z: e.position.z, held: e.held }))`);
  g.close = () => page.context().close();
  return g;
};

const parts = {
  /** Carved on the stump; quick in earth, nothing on rock; a pickaxe the other way round. */
  shovel: async () => {
    const g = await open('test=meadow&time=11');
    await g.run(`t.give('stick:3', 'shard:1', 'fibre:2');`);
    await g.make('shovel', 'Carve a shovel', 'shovel-stump');
    ok(await g.has('stick') === 1 && await g.has('shard') === 1 && (await g.pouch()).fibre === 0, 'two sticks and the fibre are spent, the flint is kept');
    // Open ground, away from trunks; the depth is asked of the ground itself.
    const spot = (k) => g.run(`const o = window.__open ??= (() => { const p = t.player(); return { x: p.x, z: p.z }; })(); await t.goto(o.x + ${k} * 5, o.z + 14); await t.wait(1800); t.look(0, -72); await t.frames(20);`);
    const blows = async (item, k, n) => {
      await spot(k); await g.hold(item);
      const at = await g.run(`const p = t.player(), y = t.groundAt(p.x, p.z); return { x: p.x, z: p.z, y };`);
      const heights = () => g.run(`const out = []; for (let dx = -2; dx <= 2; dx += 0.25) for (let dz = -2; dz <= 2; dz += 0.25) out.push(__vcDebug.rayDown(${at.x} + dx, ${at.y} + 3, ${at.z} + dz)); return out;`);
      const was = await heights();
      for (let i = 0; i < n; i++) await g.click('left', 900);
      await g.page.waitForTimeout(900);
      await g.shot(`shovel-${item}-earth`);
      const now = await heights();
      return Math.max(...was.map((y, i) => (y === null || now[i] === null ? 0 : y - now[i])));
    };
    const shovel = await blows('shovel', 0, 1);
    await g.run(`t.give('pickaxe')`);
    const pick = await blows('pickaxe', 1, 1);
    ok(shovel > 0.5 && pick > 0.1 && shovel > pick * 1.5, `one blow in earth: shovel ${shovel.toFixed(2)} m, pickaxe ${pick.toFixed(2)} m`);
    await g.page.waitForTimeout(6000); // one line at a time
    ok((await g.run('return __said')).some((s) => s.includes('A shovel goes through earth')), 'the pickaxe in earth: told of the shovel');
    await g.close();
    const c = await open('test=cave');
    await c.run(`t.give('shovel'); t.look(0, -50);`);
    await c.hold('shovel');
    /** Edits made to the land near by. */
    const edits = () => c.run(`const p = t.player(); let n = 0; for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) n += __chunkDataManager.getChunk((Math.floor(p.x / 32) + x) + ',' + (Math.floor(p.z / 32) + z))?.terrainVersion ?? 0; return n;`);
    const before = await edits();
    await c.click('left', 1200);
    ok(await edits() === before, 'rock does not give way to the shovel');
    ok((await c.run('return __said')).some((s) => s.includes('does not bite on rock')), 'and the game says so');
    await c.run(`t.give('pickaxe')`); await c.hold('pickaxe');
    await c.click('left', 1200);
    ok(await edits() > before, 'but it does to a pickaxe');
    await c.shot('shovel-rock');
    await c.close();
  },

  /** Finds lie where the game laid them: walked up to, looked at, taken with Q. */
  finds: async () => {
    const g = await open('test=meadow');
    const seen = {};
    for (const [where, kinds] of [['test=meadow', ['feather', 'antler']], ['test=river', ['shell']]]) {
      if (where !== 'test=meadow') { await g.page.goto(`${url}/?${where}`); await g.page.waitForFunction('!!window.__vcTest'); await g.run('window.__said = []; await t.ready();'); }
      for (const kind of kinds) {
        const before = (await g.pouch())[kind];
        const got = await g.run(`
          const o = t.player();
          for (let ring = 0; ring < 9; ring++) {
            if (ring) { const a = ring * 0.785; await t.goto(o.x + Math.cos(a) * 80, o.z + Math.sin(a) * 80); }
            await t.wait(5000);
            const p = t.player(), all = __forage.places().filter((f) => f.kind === '${kind}').sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
            for (const f of all.slice(0, 3)) {
              await t.goto(f.x + 1.1, f.z + 1.1); await t.wait(1500);
              const l = __forage.lying().find((e) => e.key === f.key);
              if (!l) continue;
              t.lookAt(l.x, l.y, l.z); await t.frames(30);
              return { ...l, near: all.length };
            }
          }
          return null;`);
        if (!ok(got, `${kind}: one lies in the world`)) continue;
        await g.shot(`finds-${kind}`);
        await g.key('q', 1500);
        const after = (await g.pouch())[kind];
        seen[kind] = ok(after === before + 1, `Q takes the ${kind} into the pouch`);
        ok(await g.run(`return !__forage.lying().some((e) => e.key === '${got.key}')`), 'and its place is empty');
      }
    }
    await g.close();
  },

  resin: async () => {
    const g = await open('test=forest');
    await g.run(`t.give('shard:2');`);
    const pine = await g.run(`
      const o = t.player();
      for (let ring = 0; ring < 14; ring++) {
        if (ring) { const a = ring * 1.1, r = 40 + ring * 30; await t.goto(o.x + Math.cos(a) * r, o.z + Math.sin(a) * r); await t.wait(1500); }
        const p = t.player(); let best = null;
        for (const key of __chunkDataManager.getLoadedKeys()) { const c = __chunkDataManager.getChunk(key), s = c.treePositions; if (!s) continue;
          for (let i = 0; i + 4 < s.length; i += 5) if (s[i + 3] === 1 && s[i + 4] > 0.8) { const x = c.cx * 32 + s[i], z = c.cz * 32 + s[i + 2], d = Math.hypot(x - p.x, z - p.z); if (d < 60 && (!best || d < best.d)) best = { x, y: s[i + 1], z, d }; } }
        if (best) { await t.goto(best.x + 1.5, best.z); await t.wait(1500); const q = t.player(); t.lookAt(best.x, q.y + 0.4, best.z); await t.frames(20); return { ...best, aim: t.aim()?.owner?.type }; }
      }
      return null;`);
    if (ok(pine, 'a pine to cut')) {
      await g.hold('shard');
      await g.click('left', 300); await g.shot('resin-cut'); await g.page.waitForTimeout(500);
      for (let i = 0; i < 4; i++) await g.click('left', 800);
      const p = await g.pouch();
      ok(p.resin === 2 && p.fibre > 0, `a cut pine bleeds twice, then gives fibre (resin ${p.resin}, fibre ${p.fibre})`);
      console.log((await g.run('return __said')).map((s) => `       ${s}`).join('\n'));
    }
    await g.close();
  },

  torch: async () => {
    const g = await open('test=making&time=21');
    await g.run(`t.give('torch:2', 'stick:2', 'resin:2');`);
    await g.make('pitch', 'Make a pitch torch', 'torch-stump');
    const n = (await g.set('pitch')).length;
    await g.run(`const p = t.player(); t.lookAt(p.x - 0.5, t.groundAt(p.x - 0.5, p.z + 2), p.z + 2); await t.frames(20);`);
    await g.shot('torch-held');
    await g.click('right');
    ok((await g.set('pitch')).length === n + 1 && await g.has('pitch') === 0, 'right click sets the pitch torch in the ground');
    await g.hold('torch');
    await g.run(`const p = t.player(); t.lookAt(p.x + 0.6, t.groundAt(p.x + 0.6, p.z + 2), p.z + 2); await t.frames(20);`);
    await g.click('right');
    ok((await g.set('torch')).length === 1, 'a plain torch beside it');
    await g.run(`t.setWeather('rain'); await t.wait(12000);`); await g.shot('torch-rain');
    await g.run('await t.wait(24000);'); await g.shot('torch-after');
    ok((await g.set('torch')).length === 0 && (await g.set('pitch')).length === n + 1, 'after half a minute of rain the plain one is out, the pitch torch burns');
    const [last] = (await g.set('pitch')).slice(-1);
    await g.run(`t.lookAt(${last.x}, ${last.y + 0.3}, ${last.z}); await t.frames(20);`);
    await g.key('q', 1200);
    ok(await g.has('pitch') === 1, 'Q takes it back');
    await g.close();
  },

  marker: async () => {
    const g = await open('test=meadow&hud=full');
    await g.run(`t.give('stick:2', 'feather:3', 'fibre:1');`);
    await g.make('marker', 'Tie a way marker', 'marker-stump');
    await g.run('t.look(t.camera().yawDeg, -45); await t.frames(20);');
    await g.shot('marker-held');
    await g.click('right');
    const [m] = await g.set('marker');
    ok(m && m.held === 'ground', 'right click plants it');
    await g.run(`t.lookAt(${m?.x}, ${m?.y + 0.8}, ${m?.z}); await t.wait(900);`);
    await g.shot('marker-near');
    const far = await g.run(`const p = t.player(); for (const a of [0, 1.57, 3.14, 4.71]) { const x = p.x + Math.cos(a) * 60, z = p.z + Math.sin(a) * 60; if (t.groundAt(x, z) > 6) { await t.goto(x, z); break; } } await t.wait(800); t.lookAt(${m?.x}, t.camera().y ?? t.player().y + 1, ${m?.z}); await t.wait(900); const q = t.player(); return Math.round(Math.hypot(q.x - ${m?.x}, q.z - ${m?.z}));`);
    const label = await g.page.getByText(/^Way marker, /).textContent({ timeout: 3000 }).catch(() => null);
    await g.shot('marker-far');
    ok(label && Math.abs(Number(label.match(/\d+/)?.[0]) - far) <= 2, `the compass shows the way back: "${label}", ${far} m`);
    await g.run('t.look(t.camera().yawDeg + 90, 0); await t.wait(900);');
    ok(await g.page.getByText(/^Way marker, /).count() === 0, 'and says no more when one looks elsewhere');
    await g.close();
  },

  chime: async () => {
    const g = await open('test=making');
    await g.run(`t.give('stick:2', 'shell:4', 'fibre:1'); window.__rung = []; addEventListener('vc-audio-chime', (e) => __rung.push(e.detail));`);
    await g.make('chime', 'String a shell chime', 'chime-stump');
    await g.shot('chime-held');
    // Under the beam, between the posts.
    const spot = await g.run(`const b = __logStore.getState().logs['mk-beam'].position; await t.goto(b[0] + 0.0, b[2] + 1.2); await t.wait(600); t.lookAt(b[0] + 0.02, b[1] - 0.12, b[2]); await t.frames(20); return t.aim();`);
    const n = (await g.set('chime')).length;
    await g.click('right');
    const now = await g.set('chime'), mine = now[now.length - 1];
    ok(now.length === n + 1, `right click hangs it (${mine?.held}; looked at ${JSON.stringify(spot?.owner?.type)})`);
    await g.shot('chime-hung');
    const calm = await g.run(`t.setWeather('clear'); await t.wait(1500); __rung.length = 0; await t.wait(15000); return __rung.length;`);
    const dark = await g.run(`t.setWeather('gathering'); await t.wait(1500); __rung.length = 0; await t.wait(15000); return __rung.length;`);
    ok(dark > calm * 1.3 && calm > 0, `it sounds with the wind (${calm} strokes in 15 s), and more before rain (${dark})`);
    await g.shot('chime-gathering');
    // The beam goes: what hung on it falls.
    await g.run(`__logStore.getState().removeLog?.('mk-beam'); await t.wait(6000);`);
    ok((await g.set('chime')).length === 0, 'without its beam it falls');
    console.log((await g.run('return __said')).map((s) => `       ${s}`).join('\n'));
    await g.close();
  },

  cage: async () => {
    const g = await open('test=making&time=16');
    await g.run(`t.give('stick:2', 'fibre:3');`);
    await g.make('lantern', 'Weave a firefly cage', 'cage-stump');
    const n = (await g.set('lantern')).length;
    await g.run(`const p = t.player(); t.lookAt(p.x + 0.2, t.groundAt(p.x + 0.2, p.z + 1.9), p.z + 1.9); await t.frames(20);`);
    await g.shot('cage-held');
    await g.click('right');
    const all = await g.set('lantern'), mine = all[all.length - 1];
    ok(all.length === n + 1 && mine.held === 'ground', 'right click sets it down');
    ok(await g.run(`return __made.flies('${mine.id}')`) === 0, 'by day nobody is in');
    await g.run(`t.setTime(21.5); await t.wait(12000); t.lookAt(${mine.x}, ${mine.y}, ${mine.z});`); await g.shot('cage-coming');
    await g.run('await t.wait(36000);'); await g.shot('cage-night');
    ok(await g.run(`return __made.flies('${mine.id}')`) > 0.95, 'after dusk the fireflies move in');
    await g.run('t.setTime(9); await t.wait(22000);');
    ok(await g.run(`return __made.flies('${mine.id}')`) < 0.05, 'in the morning they are gone');
    await g.key('q', 1200);
    ok(await g.has('lantern') === 1, 'Q takes the cage back');
    console.log((await g.run('return __said')).map((s) => `       ${s}`).join('\n'));
    await g.close();
  },

  whistle: async () => {
    const g = await open('test=meadow');
    await g.run(`t.give('stick:1', 'shard:1', 'antler:1'); window.__heard = []; for (const n of ['vc-audio-whistle', 'vc-audio-bird', 'vc-audio-howl']) addEventListener(n, () => __heard.push(n));`);
    await g.make('whistle', 'Carve a whistle', 'whistle-stump');
    ok(await g.has('shard') === 1, 'the flint is kept');
    await g.shot('whistle-held');
    // Deer some way off, in the open.
    const set = await g.run(`const p = t.player(); let best = null;
      for (let k = 0; k < 24; k++) { const a = k * 0.262, h = [10, 20, 30, 38].map((r) => t.groundAt(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r)); const worst = Math.max(...h.map((y) => (y < 5.2 ? 99 : Math.abs(y - p.y)))); if (!best || worst < best.worst) best = { a, worst }; }
      const x = p.x + Math.cos(best.a) * 38, z = p.z + Math.sin(best.a) * 38;
      __wildlife.hold([{ kind: 'deer', x, z, yaw: 0 }]); __wildlife.release(); t.lookAt(x, t.groundAt(x, z) + 1, z); await t.wait(300);
      return best;`);
    await g.click('left', 300);
    const near = await g.run(`let min = 99, states = new Set(); for (let i = 0; i < 90; i++) { await t.wait(500); const p = t.player(); for (const g of __wildlife.groups) if (g.kind === 'deer') for (const a of g.members) { const d = Math.hypot(a.x - p.x, a.z - p.z); if (d < min) min = d; states.add(g.state); if (d < 19) i = 99; } } window.__deer = __wildlife.groups.find((g) => g.kind === 'deer')?.members[0]; if (__deer) t.lookAt(__deer.x, __deer.y + 0.9, __deer.z); await t.frames(20); return { min: Math.round(min), states: [...states] };`);
    await g.shot('whistle-deer');
    ok(near.min < 22, `the deer came from 38 m to ${near.min} m (${near.states}, slope ${set.worst.toFixed(1)})`);
    const answers = () => g.run(`return __heard.filter((n) => n !== 'vc-audio-whistle')`), blown = await g.run(`return __heard.includes('vc-audio-whistle')`), day = await answers();
    ok(blown && day.includes('vc-audio-bird'), `by day birds sing back (${day.length} answers)`);
    await g.run('t.setTime(23); await t.wait(2500); __heard.length = 0;');
    await g.click('right', 3000);
    const night = await answers();
    ok(night.length > 0, `at night something answers (${night})`);
    await g.close();
  },

  /** Hung under the beam, rung with the same click; wolves hear it. (Beaten in the fire: check-hinges.mjs.) */
  bell: async () => {
    const g = await open('test=making');
    await g.run(`t.give('bell:1'); window.__tolls = []; addEventListener('vc-audio-bell', (e) => __tolls.push(e.detail));`);
    await g.hold('bell');
    await g.shot('bell-held');
    await g.click('left', 260);
    await g.shot('bell-rung-in-hand');
    ok(await g.run('return __tolls.length') === 1 && await g.has('bell') === 1, 'left click rings it in the hand');
    await g.run(`const b = __logStore.getState().logs['mk-beam'].position; await t.goto(b[0], b[2] + 1.2); await t.wait(600); t.lookAt(b[0] + 0.02, b[1] - 0.12, b[2]); await t.frames(20);`);
    await g.click('right');
    const [mine] = await g.set('bell');
    ok(mine?.held === 'under' && await g.has('bell') === 0, `right click hangs it (${mine?.held})`);
    if (mine) {
      await g.run(`t.lookAt(${mine.x}, ${mine.y}, ${mine.z}); await t.wait(900);`);
      await g.shot('bell-hung');
      await g.click('right', 260);
      await g.shot('bell-swings');
      const last = await g.run('return __tolls.at(-1)');
      ok(await g.run('return __tolls.length') === 2 && Math.hypot(last.x - mine.x, last.y - mine.y, last.z - mine.z) < 0.01, 'right click on it rings it where it hangs');
      const peak = await g.run(`const s = __audioManager.ambience.getStats?.(); return s ? 'audio is on' : 'no audio';`);
      console.log(`       ${peak}`);
      const wolves = await g.run(`t.setTime(23); await t.wait(1500); const p = t.player(); __wildlife.hold([0, 1, 2].map((i) => ({ kind: 'wolf', x: p.x + i * 2, z: p.z - 40, yaw: 0 }))); __wildlife.release(); await t.wait(1500); const far = () => { const g = __wildlife.groups.find((g) => g.kind === 'wolf'); return g ? Math.round(Math.min(...g.members.map((a) => Math.hypot(a.x - p.x, a.z - p.z)))) : 999; }; const was = far(); return was;`);
      await g.click('right', 300);
      const now = await g.run(`await t.wait(14000); const p = t.player(), g = __wildlife.groups.find((g) => g.kind === 'wolf'); return g ? Math.round(Math.min(...g.members.map((a) => Math.hypot(a.x - p.x, a.z - p.z)))) : 999;`);
      ok(now > wolves + 12, `wolves go when it rings (${wolves} m off, then ${now} m)`);
      await g.key('q', 1200);
      ok(await g.has('bell') === 1, 'Q takes it down');
    }
    console.log((await g.run('return __said')).map((s) => `       ${s}`).join('\n'));
    await g.close();
  },

  /** What was set and emptied is there again after leaving the page. */
  save: async () => {
    const g = await open('test=making');
    const saved = await g.run(`t.give('resin:1', 'feather:2', 'shell:3', 'antler:1', 'chime', 'whistle'); await t.wait(9500); return { objects: JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('vc-objects-v1-')))).entities.map((e) => e.type + ':' + e.held), pouch: localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('vc-materials-v1-'))), pack: localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('vc-inventory-v1-'))) };`);
    ok(['chime:under', 'lantern:under', 'marker:ground', 'pitch:ground'].every((e) => saved.objects.includes(e)), `things are saved with how they hang (${saved.objects})`);
    const p = JSON.parse(saved.pouch);
    ok(p.resin === 1 && p.feather === 2 && p.shell === 3 && p.antler === 1, 'the pouch is saved');
    ok(/"whistleCount":1/.test(saved.pack ?? '') && /"chimeCount":1/.test(saved.pack ?? ''), 'and so is the pack');
    await g.close();
  },

  /** Leaves a world with everything in it and takes Continue, as a player does; then lets the world go. */
  back: async () => {
    const g = await open('test=making');
    const kept = await g.run(`t.give('resin:1', 'feather:2', 'shell:3', 'antler:1', 'chime', 'whistle'); __forage.lying(); const o = t.player(); await t.wait(9500);
      const all = {}; for (const k of Object.keys(localStorage)) if (/^vc-(objects|logs|materials|inventory|forage)-v1-1337/.test(k)) all[k] = localStorage.getItem(k); return { all, at: { x: o.x, y: o.y, z: o.z } };`);
    // As an older version left it: no word of the new things in the pouch or on the torch.
    const older = JSON.parse(kept.all['vc-objects-v1-1337:DEFAULT']);
    older.entities.push({ id: 'old-torch', type: 'torch', p: [kept.at.x + 1, kept.at.y - 0.9, kept.at.z + 2], q: [0, 0, 0, 1] });
    kept.all['vc-objects-v1-1337:DEFAULT'] = JSON.stringify(older);
    const { page } = g, gen = Number(readFileSync(new URL('../src/constants.ts', import.meta.url), 'utf8').match(/GEN_VERSION = (\d+)/)[1]);
    const enter = async (all) => {
      await page.goto(`${url}/`);
      await page.evaluate(({ all, at, gen }) => {
        localStorage.clear();
        for (const [k, v] of Object.entries(all)) localStorage.setItem(k, v);
        localStorage.setItem('vc-worlds-v1', JSON.stringify([{ type: 'DEFAULT', seed: 1337, name: 'Fernhollow', lastPlayed: Date.now(), createdAt: 1 }]));
        localStorage.setItem('vc-place-v1-1337:DEFAULT', JSON.stringify({ ...at, yaw: 0, gen }));
      }, { all, at: kept.at, gen });
      await page.goto('about:blank'); await page.goto(`${url}/`);
      await page.waitForTimeout(3000);
      await page.getByText('Continue').click();
      await page.waitForSelector('[data-ready]', { timeout: 60000 });
      await page.locator('[data-ready]').click();
      await page.waitForTimeout(12000);
      return page.evaluate(() => { const m = window.__materials.getState(), i = window.__inventoryStore.getState(); return { set: [...window.__worldStore.getState().entities.values()].map((e) => `${e.type}:${e.held ?? ''}`), pouch: [m.resin, m.feather, m.shell, m.antler, m.copper, m.hinges, m.fibre], pack: [i.getItemCount('chime'), i.getItemCount('whistle'), i.getItemCount('stick')] }; });
    };
    const now = await enter(kept.all);
    await g.shot('back');
    ok(['chime:under', 'lantern:under', 'marker:ground', 'pitch:ground', 'torch:'].every((e) => now.set.includes(e)), `after Continue everything hangs and stands where it did (${now.set})`);
    ok(now.pouch.slice(0, 4).join() === '1,2,3,1' && now.pack[0] === 1 && now.pack[1] === 1, `pouch and pack too (${now.pouch} | ${now.pack})`);
    const old = await enter({ 'vc-materials-v1-1337': JSON.stringify({ copper: 2, hinges: 1, fibre: 5, mined: 2 }), 'vc-inventory-v1-1337:DEFAULT': kept.all['vc-inventory-v1-1337:DEFAULT'].replace(/"(pitch|marker|chime|whistle|lantern)Count":\d+,?/g, '').replace(',}', '}') });
    ok(old.pouch.join() === '0,0,0,0,2,1,5' && old.pack.every((n) => Number.isFinite(n)), `a save from before the finds loads as it was (${old.pouch} | ${old.pack})`);
    await g.close();
  },

  /** The same by touch: buttons only. */
  touch: async () => {
    const g = await open('test=making');
    const tap = async (label, wait = 900) => { const b = g.page.getByRole('button', { name: label, exact: true }); await b.dispatchEvent('pointerdown'); await g.page.waitForTimeout(80); await b.dispatchEvent('pointerup').catch(() => {}); await g.page.waitForTimeout(wait); };
    await g.run(`__settings.getState().setInputMode('touch'); t.give('stick:2', 'fibre:4', 'antler:1', 'shard:1'); await t.wait(500);`);
    const p = await g.run(`const l = __forage.lying().find((e) => e.kind === 'antler'); const q = t.player(); t.lookAt(l.x, l.y, l.z); await t.wait(400); return __materials.getState().antler;`);
    await tap('Gather', 1500);
    ok((await g.pouch()).antler === p + 1, 'Gather takes up a find');
    await g.hold('stick');
    await tap('Craft');
    await lay(g.page, 'fibre'); // the stick in the hand lies there already
    await g.shot('touch-stump');
    await take(g.page, 'lantern');
    await g.page.waitForTimeout(900);
    ok(await g.inHand() === 'lantern', 'the cage is woven');
    const n = (await g.set('lantern')).length;
    await g.run(`const q = t.player(); t.lookAt(q.x + 0.2, t.groundAt(q.x + 0.2, q.z + 1.9), q.z + 1.9); await t.wait(300);`);
    await g.shot('touch-held');
    await tap('Hang');
    ok((await g.set('lantern')).length === n + 1, 'Hang sets it down');
    await g.hold('stick'); await tap('Craft');
    await lay(g.page, 'antler', 'shard');
    await take(g.page, 'whistle');
    await g.page.waitForTimeout(900);
    await g.run(`window.__blown = 0; addEventListener('vc-audio-whistle', () => __blown++);`);
    await tap('Blow');
    ok(await g.run('return __blown') === 1, 'Blow blows the whistle');
    console.log((await g.run('return __said')).map((s) => `       ${s}`).join('\n'));
    await g.close();
  },

  /** Where a player looks these things up. */
  pages: async () => {
    const g = await open('test=making');
    await g.run(`t.give('stick:2', 'torch:1', 'shard:1', 'resin:2', 'feather:3', 'shell:4', 'antler:1', 'fibre:9', 'copper:2');`);
    await g.hold('stick');
    await g.key('c', 1200); await g.shot('stump-all');
    await g.page.keyboard.press('Escape'); await g.page.waitForTimeout(600);
    await g.key('j', 900);
    for (let i = 0; i < 12 && !(await g.page.getByText('What lies about').isVisible().catch(() => false)); i++) await g.key('ArrowRight', 350);
    await g.shot('page-finds');
    ok(await g.page.getByText('What lies about').isVisible(), 'the sketchbook tells where finds lie');
    await g.key('ArrowRight', 700); await g.shot('page-made');
    ok(await g.page.getByText('Things made of finds').isVisible(), 'and what is made of them');
    await g.key('ArrowRight', 700); await g.shot('page-walls');
    ok(await g.page.getByText('For the walls').isVisible(), 'and what is for a wall');
    await g.close();
  },
};

for (const [name, part] of Object.entries(parts)) {
  if (only.length && !only.includes(name)) continue;
  console.log(name);
  try { await part(); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); }
}
await browser.close();
console.log(`${failed} failed, ${errors} errors`);
process.exit(failed || errors ? 1 : 0);
