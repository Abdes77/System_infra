// Track T13C, acceptance (T13CS09): K3, K5, K6 and K7 are not worse than at the start of the
// track. Plain node. The start is origin/main's autobuild/kpi.json; the readings are this tree's.
// A KPI that passed at the start must pass now; a K3 reading without a ready record index is
// "not measured" (value null, autobuild/CHAIN.md) and counts as no reading, never as worse.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
try {
  git(['rev-parse', '-q', '--verify', 'origin/main']);
} catch {
  git(['fetch', '-q', 'origin', 'main']);
}
const start = JSON.parse(git(['show', 'origin/main:autobuild/kpi.json']));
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
  console.error(`T13C KPI comparison failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
  process.exit(1);
}
console.log('T13C KPI comparison ok');
