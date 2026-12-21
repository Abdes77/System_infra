// Track T13F, acceptance (T13FS04): K3, K5, K6 and K7 are not worse than at the start of the
// track. Plain node. The start is autobuild/kpi.json at the merge base with origin/main (fetched
// when missing); the readings are this tree's. A KPI that passed at the start must pass now; a K3
// reading without a ready record index is "not measured" (value null) and counts as no reading,
// never as worse. Not product code; builders never edit it.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
let base = '';
for (let attempt = 0; attempt < 2 && !base; attempt++) {
  try {
    base = git(['merge-base', 'HEAD', 'origin/main']).trim();
  } catch {
    try {
      git(['fetch', '-q', '--deepen=500', 'origin', 'main']);
    } catch {}
  }
}
if (!base) {
  console.error('t13f-kpi-compare: origin/main or the merge base is missing');
  process.exit(1);
}
const start = JSON.parse(git(['show', `${base}:autobuild/kpi.json`]));
const now = JSON.parse(readFileSync('autobuild/kpi.json', 'utf8'));
const bad = [];
for (const id of ['K3', 'K5', 'K6', 'K7']) {
  const a = start[id];
  const b = now[id];
  const line = `${id}: start ${JSON.stringify(a?.value)} (${a?.pass ? 'pass' : 'not pass'}), now ${JSON.stringify(b?.value)} (${b?.pass ? 'pass' : 'not pass'})`;
  console.log(line);
  if (!b) bad.push(`${id}: no reading in autobuild/kpi.json`);
  else if (id === 'K3' && b.value === null) continue;
  else if (a?.pass === true && b.pass !== true) bad.push(`${id} is worse: ${line}`);
}
if (bad.length) {
  console.error(`t13f-kpi-compare failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
  process.exit(1);
}
console.log('t13f-kpi-compare: ok');
