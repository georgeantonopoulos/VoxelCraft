#!/usr/bin/env node
/**
 * Films the game frame by frame. The page's clock stands still between frames, so the
 * film is smooth however long a frame takes to draw.
 *
 *   node scripts/film.mjs <takes.mjs> <out dir> [--url http://localhost:3000] [--only a,b]
 *                         [--fps 60] [--size 1920x1080] [--over 1.5] [--still 0,2.5]
 *
 * A takes file exports TAKES: { name: { scenario, query?: {time, weather, seed..}, seconds,
 *   lead?: seconds played before the camera runs, setup?: 'js with t', eye: 'js: (s) => ({ at, look, fov, roll })',
 *   speed?: how much faster than life, cues?: [[second, 'js with t']] } }. `setup` runs in real time; what it returns is `took` in eye and cues.
 * `page: true` films the whole window, menus and all, instead of the canvas. `hands: [[second, async (page) => ..]]` are real clicks and keys.
 * --still writes single pictures at those seconds, to look at a take before filming it.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const argv = process.argv.slice(2), [file, out] = argv;
const opt = (name, or) => { const i = argv.indexOf(`--${name}`); return i < 0 ? or : argv[i + 1]; };
const { TAKES } = await import(pathToFileURL(path.resolve(file)).href);
const url = opt('url', 'http://localhost:3000'), fps = Number(opt('fps', 60)), over = Number(opt('over', 1));
const [w, h] = opt('size', '1920x1080').split('x').map(Number);
const only = opt('only', '').split(',').filter(Boolean);
const stills = opt('still', '') === '' ? null : opt('still', '').split(',').map(Number);
fs.mkdirSync(out, { recursive: true });

/** Runs in the page before anything else: a clock that can be stopped and moved by hand. */
const clock = () => {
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

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
let failed = 0;
for (const [name, take] of Object.entries(TAKES)) {
  if (only.length && !only.includes(name)) continue;
  const began = Date.now(), errors = [];
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 4000)); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(clock);
  try {
    await page.goto(`${url}/?${new URLSearchParams({ test: take.scenario, ...(take.page ? {} : { hud: 'hidden' }), ...take.query })}`);
    await page.waitForFunction(() => !!window.__vcTest, null, { timeout: 60000 });
    const ready = await page.evaluate(() => window.__vcTest.ready());
    if (!ready.ok) throw new Error(`not ready: ${ready.failed}`);
    await page.evaluate(async ([over, setup, eye, cues, speed]) => {
      const t = window.__vcTest;
      window.__settings.getState().setQualityPreset('ultra');
      window.__settings.setState({ dynamicResolution: false, resolutionScale: over });
      // A film has time: every shadow for every picture, and trees stay trees as far as the land near by is whole.
      if (window.__shadowPace) window.__shadowPace.most = 1;
      (await import('/src/core/render/airBlock.ts')).airBlock.eye.w = 56;
      await t.wait(2500);
      const run = (body, ...names) => new Function(...names, `return (async () => { ${body} })();`);
      const took = await run(setup ?? '', 't')(t);
      window.__film = { t: 0, speed, eye: new Function('took', `return (${eye});`)(took), cues: (cues ?? []).map(([at, js]) => ({ at, go: () => run(js, 't', 'took')(t, took) })) };
      window.__clock.hold();
      window.__filmStep = async (ms, keep) => {
        const f = window.__film, sheet = document.querySelector('canvas');
        while (f.running && f.cues.length && f.cues[0].at <= f.t) f.cues.shift().go().catch((e) => console.error(`cue: ${e.message}`));
        const blob = await window.__clock.step(ms, () => (keep ? new Promise((r) => sheet.toBlob(r, 'image/jpeg', 0.97)) : undefined)).then((b) => b);
        if (f.running) f.t += ms / 1000 / f.speed;
        if (!blob) return null;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
        return btoa(s);
      };
    }, [over, take.setup, take.eye, take.cues, take.speed ?? 1]);
    const ms = (1000 / fps) * (take.speed ?? 1), step = (keep) => page.evaluate(([m, k]) => window.__filmStep(m, k), [ms, keep]);
    for (let i = 0; i < Math.round((take.lead ?? 3) * fps); i++) await step(false); // the picture settles where the film begins
    await page.evaluate(() => { window.__film.running = true; window.__film.t = 0; });
    const frames = Math.round(take.seconds * fps);
    let ff = null, encoded = null;
    if (!stills) ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(fps), '-i', '-', '-vf', `scale=${w}:${h}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '12', '-pix_fmt', 'yuv420p', '-color_range', 'tv', path.join(out, `${name}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
    if (ff) {
      encoded = new Promise((done, broke) => { ff.on('error', broke); ff.stdin.on('error', broke); ff.on('close', (code) => (code ? broke(new Error(`ffmpeg ended with ${code}`)) : done())); });
      encoded.catch(() => {}); // told where it is waited for
    }
    const hands = [...(take.hands ?? [])], eyes = take.page ? await page.context().newCDPSession(page) : null;
    for (let i = 0; i < frames; i++) {
      while (hands.length && hands[0][0] <= i / fps) await hands.shift()[1](page);
      const want = !stills || stills.some((s) => Math.round(s * fps) === i);
      let jpg = await step(want && !eyes);
      if (want && eyes) jpg = (await eyes.send('Page.captureScreenshot', { format: 'jpeg', quality: 96 })).data;
      if (!want || !jpg) continue;
      const bytes = Buffer.from(jpg, 'base64');
      if (stills) fs.writeFileSync(path.join(out, `${name}-${(i / fps).toFixed(1)}.jpg`), bytes);
      else if (!ff.stdin.write(bytes)) await Promise.race([new Promise((r) => ff.stdin.once('drain', r)), encoded]);
    }
    if (ff) { ff.stdin.end(); await encoded; }
    console.log(`${name}: ${frames} frames in ${((Date.now() - began) / 1000).toFixed(0)} s, errors ${errors.length}${errors[0] ? `: ${errors[0]}` : ''}`);
  } catch (e) { failed++; console.log(`${name}: FAILED ${e.message.split('\n')[0]} ${errors[0] ?? ''}`); }
  await page.close().catch(() => {});
}
await browser.close();
process.exit(failed ? 1 : 0);
