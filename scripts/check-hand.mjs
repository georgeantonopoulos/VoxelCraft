// Berries held out in a quiet hand: small birds that know the player send one, it stands on the hand, eats and goes; a quick
// look aside sends it off, and strangers are not trusted.
//   node scripts/check-hand.mjs <out dir> <address of the game> [seed]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const [out = 'output/hand', at = 'http://localhost:3000', seed = 1337] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
let errors = 0, failed = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`), wait = (ms) => page.waitForTimeout(ms), shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const look = () => run(`const g = __wildlife.groups.find((g) => g.onHand), a = g?.members[0], p = t.player();
  return { flocks: __wildlife.groups.filter((g) => g.kind === 'bird').map((g) => g.state + g.members.length).join(), comes: !!g, sat: !!a?.sat, who: a?.species, away: a ? +Math.hypot(a.x - p.x, a.z - p.z).toFixed(2) : null, berries: __inventoryStore.getState().getItemCount('berries') };`);
const until = async (good, seconds) => { for (let i = 0; i < seconds * 4; i++) { const s = await look(); if (good(s)) return s; await wait(250); } return null; };
const flock = () => run(`__animals(['birdRobin', 'birdBlueTit', 'birdBlueTit', 'bird'].map((who, k) => ({ who, ahead: 18 + k, right: 4, state: 'fly' }))); { const g = __wildlife.groups; g[0].members = g.flatMap((q) => q.members); g.length = 1; for (const a of g[0].members) a.y += 7; } __wildlife.release();`);

await page.goto(`${url}/?test=animals&seed=${seed}&time=10.5&give=berries:4`);
await page.waitForFunction('!!window.__vcTest'); await run('window.__said = []; addEventListener("vc-hud-note", (e) => __said.push(e.detail.text)); await t.ready();'); await page.mouse.move(640, 360);
await run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('berries')); const p = t.player(); t.lookAt(p.x, p.y + 0.45, p.z - 6);`);
await flock();
ok(!await until((s) => s.comes, 12), 'strangers are not trusted');
await run('__feasts.meals = 5;'); await flock();
const came = await until((s) => s.sat, 60); if (!came) console.log(JSON.stringify(await look()));
if (ok(!!came, `one comes to the hand (${JSON.stringify(came)})`)) {
  ok((await run('return __said')).some((s) => /know you by now/.test(s)), 'the game says that they would');
  for (let i = 0; i < 4; i++) { await wait(900); await shot(`sits${i}`); }
  ok(await run(`return JSON.stringify(Object.entries(localStorage).filter(([k]) => k.startsWith('vc-journal'))).includes('hand')`), 'the field notes have it');
  const had = came.berries, done = await until((s) => !s.sat, 20);
  ok(done?.berries === had - 1, 'it eats what was held out, and goes');
  ok(!!await until((s) => !s.comes, 40), `and is one of the flock again, or its own master (${(await look()).flocks})`);
}
await wait(38000); await flock(); // they have had enough for a while
if (ok(!!await until((s) => s.sat, 70), 'later another one comes')) {
  const had = (await look()).berries;
  await run('const p = t.player(); let k = 0; await new Promise((r) => { const id = setInterval(() => { k += 0.09; t.lookAt(p.x + Math.sin(k) * 6, p.y + 0.45, p.z - Math.cos(k) * 6); if (k > 1) { clearInterval(id); r(); } }, 30); });');
  const s = await until((q) => !q.sat, 2); ok(!!s && s.berries === had, 'a quick look aside sends it off, and nothing is eaten');
}
await wait(18000); await flock(); // frightened, they need a little less
if (ok(!!await until((s) => s.sat, 60), 'and another')) {
  await run('__settings.setState({ isSettingsOpen: true });');
  ok(!!await until((s) => !s.sat, 3), 'while the game rests none stays');
  await wait(24000); const s = await look(); ok(!s.sat && s.berries === came.berries - 1, 'nor eats from the pack');
}
console.log(`failed ${failed}, errors ${errors}`);
await browser.close(); process.exit(failed || errors ? 1 : 0);
