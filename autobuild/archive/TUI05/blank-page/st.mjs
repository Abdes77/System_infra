// node st.mjs <label> <port> <seconds> <sw allow|block>: loads '/' again and again, counts loads with a failed /assets file and blank pages
import { createRequire } from 'node:module'; import { appendFileSync } from 'node:fs';
const [label, port, secs, sw = 'allow'] = process.argv.slice(2); const { chromium, devices } = createRequire(`${process.cwd()}/package.json`)('@playwright/test');
const H = `http://acme.ws.localhost:${port}`; const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: process.env.GC ? ['--js-flags=--expose-gc'] : [] }); const t0 = Date.now(); const T = () => Date.now() - t0;
let loads = 0, controlled = 0, failed = 0, blank = 0; const files = {}; const errs = {};
while (T() < secs * 1000) { const c = await b.newContext({ ...devices['Desktop Chrome'], serviceWorkers: sw }); const p = await c.newPage(); let bad = [];
  p.on('requestfailed', (r) => { if (/assets|locales/.test(r.url())) bad.push(r.url().replace(H, '') + ' ' + r.failure()?.errorText); });
  await p.goto(H + '/'); if (sw === 'allow') await p.evaluate(() => navigator.serviceWorker.ready.then((r) => new Promise((ok) => { const t = setInterval(() => { if (navigator.serviceWorker.controller) { clearInterval(t); ok(); } }, 50); })));
  for (let n = 0; n < 200 && T() < secs * 1000; n++) { bad = []; await p.goto(H + '/', { waitUntil: 'load', timeout: 15000 }).catch(() => {}); loads++;
    const i = await p.evaluate(() => ({ c: !!navigator.serviceWorker?.controller, z: performance.getEntriesByType('resource').filter((r) => /assets/.test(r.name) && r.responseStatus === 0).map((r) => r.name.split('/assets/')[1]) })).catch(() => ({}));
    if (i.c) controlled++;
    if (i.z?.length) { failed++; for (const f of i.z) files[f.replace(/-.{8}\./, '.')] = (files[f.replace(/-.{8}\./, '.')] ?? 0) + 1; for (const f of bad) errs[f.split(' ')[1]] = (errs[f.split(' ')[1]] ?? 0) + 1;
      const up = await p.waitForFunction(() => document.getElementById('root')?.childElementCount > 0, null, { timeout: 4000 }).then(() => true, () => false); if (!up) blank++;
      appendFileSync('st.jsonl', JSON.stringify({ label, sw, n, at: T(), bad, z: i.z, up }) + '\n'); } }
  await c.close(); }
console.log(JSON.stringify({ label, sw, secs: +secs, loads, controlled, failed, blank, files, errs })); await b.close();
