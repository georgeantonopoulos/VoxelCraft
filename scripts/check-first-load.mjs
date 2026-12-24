#!/usr/bin/env node
/**
 * How long the very first start takes, when the computer has never seen the game's shaders. The system keeps
 * compiled shaders between runs, so every shader gets one number changed by a hair: new to it, same picture.
 *
 *   URL=http://localhost:3000/ node scripts/check-first-load.mjs [cold|warm|each] [out dir]
 *
 * `each` also compiles every shader once more, one at a time, and says how long each took by itself.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [mode = 'cold', out] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await p.addInitScript((salt) => {
  const log = (window.__first = { modules: 0, salted: 0, pipelines: [], sync: 0, marks: [] });
  if (!window.GPUDevice) return;
  const sources = new Map();
  const size = (stage) => Math.round((sources.get(stage?.module)?.length ?? 0) / 1000);
  const nameOf = (d) => `${d.label ?? ''} ${size(d.vertex)}+${size(d.fragment ?? d.compute)} kB`;
  const asked = (log.asked = []);
  const now = () => Math.round(performance.now());
  const make = GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule = function (d) {
    log.modules++;
    let code = d.code;
    if (salt) code = code.replace(/\b0\.5\b(?!\d)/, () => { log.salted++; return (0.5 + salt).toFixed(7); });
    const made = make.call(this, { ...d, code });
    sources.set(made, code);
    return made;
  };
  for (const kind of ['Render', 'Compute']) {
    const later = GPUDevice.prototype[`create${kind}PipelineAsync`], atOnce = GPUDevice.prototype[`create${kind}Pipeline`];
    GPUDevice.prototype[`create${kind}PipelineAsync`] = function (d) {
      const from = now(), name = nameOf(d), made = later.call(this, d);
      asked.push([kind, this, { ...d }]);
      made.then(() => log.pipelines.push([name, from, now()]), () => {});
      return made;
    };
    if (kind === 'Compute') continue;
    window.__each = async (together) => {
      const times = [];
      let n = (window.__tries = (window.__tries ?? 0) + 1) * 200;
      const one = async ([what, device, d]) => {
        const fresh = (stage) => {
          if (!stage) return stage;
          const hair = (0.5 + 0.0001 + ++n * 0.0000013 + Math.random() * 0.0000009).toFixed(9), code = sources.get(stage.module).replace(/\b0\.5\d*\b/, hair);
          return { ...stage, module: make.call(device, { code }) };
        };
        const from = performance.now();
        try { await (what === 'Render' ? GPUDevice.prototype.createRenderPipelineAsync : GPUDevice.prototype.createComputePipelineAsync).call(device, { ...d, ...(d.vertex && { vertex: fresh(d.vertex) }), ...(d.fragment && { fragment: fresh(d.fragment) }), ...(d.compute && { compute: fresh(d.compute) }) }); } catch (e) { times.push([0, String(e).slice(0, 80), '', '']); return; }
        times.push([Math.round(performance.now() - from), nameOf(d), sources.get(d.vertex?.module) ?? '', sources.get(d.fragment?.module) ?? '']);
      };
      const all = asked.filter(([what, , d]) => what === 'Render' && d.fragment);
      if (together) await Promise.all(all.map(one)); else for (const a of all) await one(a);
      return times.sort((a, b) => b[0] - a[0]);
    };
    GPUDevice.prototype[`create${kind}Pipeline`] = function (d) { asked.push([kind, this, { ...d }]); log.sync++; log.pipelines.push([`(at once) ${nameOf(d)}`, now(), now()]); return atOnce.call(this, d); };
  }
}, mode !== 'warm' ? 0.00001 + Math.random() * 0.00009 : 0);

await p.goto(process.env.URL ?? 'http://localhost:3000/', { waitUntil: 'load' });
await p.evaluate(() => {
  localStorage.setItem('vc-worlds-v1', JSON.stringify([{ type: 'DEFAULT', seed: 1337, name: 'Fernhollow', lastPlayed: Date.now(), created: 1 }]));
});
await p.reload({ waitUntil: 'load' });
await p.waitForTimeout(2500);
const start = await p.evaluate(() => Math.round(performance.now()));
await p.getByText('Continue').click();
const ok = await p.waitForSelector('[data-ready]', { timeout: 90000 }).catch(() => null);
const end = await p.evaluate(() => Math.round(performance.now()));
const first = await p.evaluate(() => ({ ...window.__first, asked: undefined }));
const during = first.pipelines.filter(([, , done]) => done > start && done <= end);
console.log(`${mode}: ${ok ? 'ready' : 'STUCK'} after ${((end - start) / 1000).toFixed(1)} s; ${first.modules} shaders (${first.salted} made new), ${first.pipelines.length} pipelines (${first.sync} at once), ${during.length} finished while loading`);
const at = (ms) => ((ms - start) / 1000).toFixed(1);
console.log('asked for / finished, seconds after Continue:');
const slow = [...first.pipelines].sort((x, y) => (y[2] - y[1]) - (x[2] - x[1])).slice(0, 14);
for (const [label, from, done] of slow) console.log(`  ${at(from)} to ${at(done)}  ${label}`);
const buckets = {};
for (const [, , done] of first.pipelines) { const k = Math.floor((done - start) / 1000); buckets[k] = (buckets[k] ?? 0) + 1; }
console.log('finished in each second:', JSON.stringify(buckets));
console.log('errors', errors.length, errors.slice(0, 2));
if (out) { fs.mkdirSync(out, { recursive: true }); await p.screenshot({ path: `${out}/first-${mode}.png` }); fs.writeFileSync(`${out}/first-${mode}.json`, JSON.stringify({ start, end, ...first })); }
// Into the world: what is still built in the first seconds of play, and the longest frames meanwhile.
await p.evaluate(() => {
  const frames = (window.__frames = []);
  let last = performance.now();
  const tick = () => { const t = performance.now(); frames.push([Math.round(t), Math.round(t - last)]); last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
await p.locator('[data-ready]').first().click();
const entered = await p.evaluate(() => Math.round(performance.now()));
for (const s of [1, 2, 4, 8, 14]) {
  await p.waitForTimeout(Math.max(0, entered + s * 1000 - await p.evaluate(() => performance.now())));
  if (out) await p.screenshot({ path: `${out}/play-${mode}-${s}s.png` });
}
const play = await p.evaluate(({ entered }) => ({
  built: window.__first.pipelines.filter(([, , done]) => done > entered).map(([name, a, b]) => `${((a - entered) / 1000).toFixed(1)}-${((b - entered) / 1000).toFixed(1)} ${name}`),
  slow: window.__frames.filter(([t, ms]) => t > entered && ms > 80).map(([t, ms]) => `${((t - entered) / 1000).toFixed(1)}s:${ms}`),
}), { entered });
console.log('built in play:', play.built.length, play.built.join(' | '));
console.log('frames over 80 ms in play:', play.slow.join(' '));
if (mode === 'each') {
  const each = await p.evaluate(() => window.__each());
  console.log(`one at a time: ${(each.reduce((sum, [ms]) => sum + ms, 0) / 1000).toFixed(1)} s for ${each.length}`);
  const from = Date.now(); await p.evaluate(() => window.__each(true).then(() => 1));
  console.log(`side by side: ${((Date.now() - from) / 1000).toFixed(1)} s`);
  each.slice(0, 16).forEach(([ms, name, vertex, fragment], i) => {
    console.log(`  ${ms} ms  ${name}`);
    if (out && i < 6) { fs.writeFileSync(`${out}/slow-${i}.vert.wgsl`, vertex); fs.writeFileSync(`${out}/slow-${i}.frag.wgsl`, fragment); }
  });
}
await b.close();
if (!ok) process.exitCode = 1;
