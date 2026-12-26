#!/usr/bin/env node
/**
 * What the published game wrote down about its visits (src/core/log/gameLog.ts), newest first. Needs a signed-in wrangler.
 *   node scripts/read-logs.mjs [how many = 5] [--errors: only visits with errors or a /bug]
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile), kv = (...a) => run('npx', ['--yes', 'wrangler', 'kv', 'key', ...a, '--binding', 'LOGS', '--remote'], { maxBuffer: 1 << 26, env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } }).then((r) => r.stdout);
const most = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 5), only = process.argv.includes('--errors');
const list = await kv('list', '--prefix', 'visit/');
const keys = JSON.parse(list.slice(list.indexOf('['))).map((k) => k.name).sort().reverse().slice(0, only ? most * 4 : most);
let shown = 0;
for (let i = 0; i < keys.length && shown < most; i += 4) {
  for (const [j, text] of (await Promise.all(keys.slice(i, i + 4).map((k) => kv('get', k)))).entries()) {
    const v = JSON.parse(text.slice(text.indexOf('{')));
    if (only && !v.lines.some((l) => l.what === 'error' || l.what === 'bug')) continue;
    if (shown++ >= most) break;
    console.log(`\n=== ${keys[i + j].slice(6)}  ${JSON.stringify(v.about)}${v.dropped ? `  (${v.dropped} older lines gone)` : ''}`);
    for (const { s, what, ...rest } of v.lines) console.log(`${String(s).padStart(8)}  ${what.padEnd(7)} ${what === 'error' ? `${rest.times ? `${rest.times}x ` : ''}${rest.text}` : JSON.stringify(rest)}`);
  }
}
if (!shown) console.log('nothing yet');
