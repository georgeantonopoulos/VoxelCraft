#!/usr/bin/env node
/**
 * Every check a release has to pass, played on the built game, as many side by side as the computer can carry.
 *   node scripts/release-checks.mjs --was <folder of the live build> [--older <folder>] [--out dir] [--jobs 3] [--only name,name] [--again] [--no-build]
 *
 * --again   only what failed or never ran in the last run on this very build (kept in <out>/result.json)
 * --serve   a command that serves the build; it gets the folder and the port as its last two words. Default: a plain server.
 *
 * --jobs    at most this many side by side; another one starts only while the processor has room (other work goes on on this computer too).
 *
 * --before  a command to run before every check; it may take its time (wait until nobody plays on this computer, say)
 *
 * Checks that time something, or that measure the pace of the game, are marked `alone`: nothing else runs beside them.
 * The others are cut into parts that do not need each other, and the longest start first.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, otherwise) => { const i = args.indexOf(`--${name}`); return i < 0 ? otherwise : args[i + 1]; };
const flag = (name) => args.includes(`--${name}`);
const out = path.resolve(opt('out', 'output/release')), was = opt('was'), older = opt('older'), jobs = Number(opt('jobs', 3));
const only = opt('only')?.split(',');
const PORT = Number(opt('port', 4190)), H = `http://localhost:${PORT}`, U = `${H}/`;
const dist = path.resolve('dist'), GEN = /GEN_VERSION = (\d+)/.exec(fs.readFileSync('src/constants.ts', 'utf8'))[1];

/** `s`: about how long it takes (s), so that the long ones start first; learnt anew from every run. */
const script = (name, s, file, argv, more = {}) => ({ name, s, run: ['node', `scripts/${file}.mjs`, ...argv.map((a) => (a === 'OUT' ? path.join(out, name) : a))], ...more });
const CHECKS = [
  script('menus', 70, 'check-menus', ['OUT', '1440x900'], { env: { URL: U } }),
  script('old', 60, 'check-old-save', ['OUT'], { env: { URL: U } }),
  script('campfire', 50, 'check-campfire', ['OUT', H]),
  script('fluids', 110, 'check-fluids', ['OUT', H], { weight: 2 }),
  script('fluids-webgl', 110, 'check-fluids', ['OUT', H, 'webgl'], { weight: 2 }),
  script('hinges', 60, 'check-hinges', ['OUT', H]),
  script('food', 90, 'check-food', ['OUT', H]),
  script('trout', 90, 'check-trout', ['OUT', H]),
  script('owl', 150, 'check-owl', ['OUT', H]),
  script('friends', 200, 'check-friends', ['OUT', H, 'doe', 'fox']),
  script('fetch', 160, 'check-fetch', ['OUT', H]),
  script('skim', 160, 'check-skim', ['OUT', H]),
  script('frogs', 160, 'check-frogs', ['OUT', H]),
  script('demoiselles', 170, 'check-demoiselles', ['OUT', H]),
  script('feast', 200, 'check-feast', ['OUT', H]),
  script('hand', 260, 'check-hand', ['OUT', H]),
  ...[['tree'], ['flower', 'touch'], ['berries', 'find']].map((parts) => script(`garden-${parts[0]}`, 90, 'check-garden', ['OUT', H, ...parts])),
  script('ride', 100, 'check-ride', ['OUT', H]),
  script('scent', 45, 'check-scent', ['OUT', H]),
  script('body', 110, 'check-body', ['OUT', H]),
  script('blade', 110, 'check-blade', ['OUT', H]),
  ...[['shovel', 'finds'], ['resin', 'torch', 'marker', 'bell'], ['chime', 'cage', 'whistle'], ['save', 'back'], ['touch', 'pages']]
    .map((parts) => script(`making-${parts[0]}`, 110, 'check-making', ['OUT', H, ...parts])),
  ...['shell', 'touch', 'visit', 'cut', 'gap', 'wood'].map((part) => script(`visitor-${part}`, 100, 'check-visitor', ['OUT', H, part])),
  script('map', 150, 'check-map', ['OUT', H]),
  ...['1337:DEFAULT', '4242:DEFAULT', '77:DEFAULT', '1337:FROZEN', '9:LUSH'].map((w) => script(`green-${w.replace(':', '-')}`, 70, 'check-green', [U, 'OUT', w])),
  script('window', 60, 'check-window', ['OUT', H]),
  script('gable', 60, 'check-gable', ['OUT', H]),
  script('stairs', 70, 'check-stairs', ['OUT', H]),
  script('bed', 70, 'check-bed', ['OUT', H]),
  script('table', 70, 'check-table', ['OUT', H]),
  script('shelf', 45, 'check-shelf', ['OUT', H]),
  script('nestbox', 260, 'check-nestbox', ['OUT', H]),
  script('hangings', 45, 'check-hangings', ['OUT', H]),
  script('heart', 150, 'check-heart', ['OUT', H]),
  ...['lay', 'home', 'friend'].map((p) => script(`hearth-${p}`, 80, 'check-hearth', ['OUT', H, p])),
  ...['bag', 'kiln', 'lamp'].map((p) => script(`kiln-${p}`, 60, 'check-kiln', ['OUT', H, p])),
  ...['all', 'ladder', 'tools', 'touch'].map((p) => script(`stump-${p}`, 50, 'check-stump', ['OUT', H, p])),
  script('late', 60, 'check-late', ['OUT', H]),
  ...['open', 'catcher'].map((p) => script(`geode-${p}`, 70, 'check-geode', ['OUT', H, p])),
  ...['make', 'look', 'door'].map((p) => script(`glass-${p}`, 60, 'check-glass', ['OUT', H, p])),
  ...['find', 'melt', 'tool'].map((p) => script(`bronze-${p}`, 70, 'check-bronze', ['OUT', H, p])),
  script('taking', 60, 'check-taking', ['OUT', H]),
  script('snow', 60, 'check-snow', ['OUT', H]),
  script('wheel', 30, 'check-wheel', [H]),
  // Bodies on ropes: a slow frame is a longer step, so not beside three others.
  script('rope', 80, 'check-rope', ['OUT', H], { weight: 2 }),
  script('rope-42', 45, 'check-rope', ['OUT', H, 'climb', '42'], { weight: 2 }),
  script('rope-7', 45, 'check-rope', ['OUT', H, 'climb', '7'], { weight: 2 }),
  script('ladder', 80, 'check-ladder', ['OUT', H], { weight: 2 }),
  script('ladder-9', 45, 'check-ladder', ['OUT', H, 'climb', '9'], { weight: 2 }),
  script('raft', 60, 'check-raft', ['OUT', H], { weight: 2 }),
  script('brook', 60, 'check-brook', ['OUT', H], { weight: 2 }),
  ...['walk', 'left'].map((part) => script(`falls-${part}`, 60, 'check-falls', ['OUT', H, '1337', part], { weight: 2 })),
  // Every animal in every frame: few frames, and a real fault hides between two of them.
  ...['wood', 'hill', 'river', 'yard', 'hunt'].map((p) => script(`animals-${p}`, 60, 'check-animals', ['OUT', H, p], { weight: 2 })),
  script('climb-view', 45, 'check-climb-view', ['OUT', H, '42'], { weight: 2 }),
  script('see-through', 45, 'check-see-through', ['OUT', H]),
  ...[1, 2, 3].map((n) => script(`scenes-${n}`, 150, 'scene', ['all', '--share', `${n}/3`, '--url', H, '--out', 'OUT'])),
  script('continue', 65, 'check-continue', [], { env: { URL: U, GEN }, alone: true }),
  script('quality', 30, 'check-quality', [U], { alone: true }),
  script('quality-slow', 180, 'check-quality', [U, '--slow'], { alone: true }),
  ...(was ? [
    script('update', 65, 'check-update', [was, dist, 'OUT'], { port: true }),
    script('update-mouth', 65, 'check-update', [was, dist, 'OUT'], { env: { AT: '-393.8,25,-288.1', SHUT: '-3,-2' }, port: true }),
  ] : []),
  ...(older ? [script('update-older', 65, 'check-update', [older, dist, 'OUT'], { port: true })] : []),
];

for (const o of only ?? []) if (!CHECKS.some((c) => c.name === o || c.name.startsWith(`${o}-`))) { console.log(`no check is called ${o}`); process.exit(1); }

fs.mkdirSync(out, { recursive: true });
const sh = (cmd, argv) => new Promise((done) => {
  const log = fs.openSync(path.join(out, `${argv[1] ?? cmd}.log`.replace(/[^\w.-]/g, '_')), 'w');
  spawn(cmd, argv, { stdio: ['ignore', log, log] }).on('exit', done);
});
const began = Date.now(), clock = () => `${Math.floor((Date.now() - began) / 60000)}:${String(Math.floor((Date.now() - began) / 1000) % 60).padStart(2, '0')}`;

const [unit, build] = await Promise.all([sh('npm', ['run', 'test:unit']), flag('no-build') ? 0 : sh('npm', ['run', 'build'])]);
console.log(`${clock()} unit tests ${unit ? 'FAILED' : 'fine'}, build ${build ? 'FAILED' : 'fine'}`);
if (build) process.exit(1);

/** The build as it stands: what passed on another one says nothing. */
const entry = (dir) => (dir ? fs.readFileSync(path.join(dir, 'index.html')) : '');
const mark = createHash('sha1').update(entry(dist)).update('|').update(entry(was)).update('|').update(entry(older)).digest('hex').slice(0, 12);
const file = path.join(out, 'result.json');
const last = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { took: {}, passed: {} };
const passed = last.mark === mark && flag('again') ? last.passed : {}, took = last.took;
const save = () => fs.writeFileSync(file, JSON.stringify({ mark, passed, took }, null, 2));

const missing = new Set();
let served;
if (opt('serve')) served = spawn('/bin/sh', ['-c', `exec ${opt('serve')} "$0" "$1"`, dist, String(PORT)], { stdio: 'ignore' });
else {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.mp3': 'audio/mpeg' };
  served = http.createServer((req, res) => {
    const at = path.join(dist, decodeURIComponent(new URL(req.url, H).pathname).replace(/\/$/, '/index.html'));
    if (!at.startsWith(dist) || !fs.existsSync(at) || fs.statSync(at).isDirectory()) { missing.add(req.url); res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(at)] ?? 'application/octet-stream' });
    fs.createReadStream(at).pipe(res);
  }).listen(PORT);
}
for (let i = 0; i < 100 && !(await fetch(U).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));

const waiting = CHECKS.filter((c) => (!only || only.some((o) => c.name === o || c.name.startsWith(`${o}-`))) && !passed[c.name])
  .sort((a, b) => Number(!!a.alone) - Number(!!b.alone) || (took[b.name] ?? b.s) - (took[a.name] ?? a.s));
const running = new Set(), failed = [];
const load = () => [...running].reduce((n, c) => n + (c.alone ? jobs : Math.min(jobs, c.weight ?? 1)), 0);
/** The share of the processor that had nothing to do in the last seconds. */
let idle = 1;
const spent = () => os.cpus().reduce(([i, all], { times }) => [i + times.idle, all + Object.values(times).reduce((a, b) => a + b, 0)], [0, 0]);
let was0 = spent();
const ROOM = 0.3, APART = 12000;
/** Pass or fail, one check; a failure beside others is played again alone before it counts. */
const before = () => new Promise((go) => (opt('before') ? spawn('/bin/sh', ['-c', opt('before')], { stdio: 'ignore' }).on('exit', go) : go()));
const play = async (c) => { await before(); return new Promise((done) => {
  const t = Date.now(), log = path.join(out, `${c.name}.log`), fd = fs.openSync(log, 'w');
  const p = spawn(c.run[0], c.run.slice(1), { stdio: ['ignore', fd, fd], env: { ...process.env, ...c.env } });
  const stop = setTimeout(() => p.kill(), 900000);
  p.on('exit', (code) => { clearTimeout(stop); took[c.name] = Math.round((Date.now() - t) / 1000); done(code === 0); });
}); };
let watch;
await new Promise((all) => {
  let started = 0;
  const next = () => {
    if (!waiting.length && !running.size) { all(); return; }
    for (const c of [...waiting]) {
      const need = c.alone ? jobs : Math.min(jobs, c.weight ?? 1);
      if (load() + need > jobs || (c.port && [...running].some((r) => r.port))) continue;
      // One always runs; the next waits until what the last one asks for can be seen.
      if (running.size && (idle < ROOM || Date.now() - started < APART)) break;
      started = Date.now();
      waiting.splice(waiting.indexOf(c), 1);
      running.add(c);
      play(c).then((good) => {
        running.delete(c);
        if (good) passed[c.name] = true;
        else if (!c.alone) { waiting.push({ ...c, alone: true, second: true }); fs.copyFileSync(path.join(out, `${c.name}.log`), path.join(out, `${c.name}.first.log`)); }
        else failed.push(c.name);
        console.log(`${clock()} ${good ? 'ok  ' : 'FAIL'} ${c.name} (${took[c.name]} s)${!good && !c.alone ? ', again alone later' : c.second && good ? ', only under load' : ''}`);
        save();
        next();
      });
    }
  };
  watch = setInterval(() => { const now = spent(); idle = (now[0] - was0[0]) / Math.max(1, now[1] - was0[1]); was0 = now; next(); }, 8000);
  next();
});
clearInterval(watch);
if (served.close) served.close(); else served.kill();
save();
if (missing.size) console.log(`missing files: ${[...missing].join(' ')}`);
const bad = [...(unit ? ['unit'] : []), ...failed];
console.log(`${clock()} ${bad.length ? `FAILED: ${bad.join(', ')}` : 'all fine'}`);
process.exit(bad.length ? 1 : 0);
