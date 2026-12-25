// Track T12F, the planning agent's checks of the acceptance step (plain node, not product code):
//   suites <id> ...  each suite passed in docs/acceptance/suites.json after the newest commit that
//                    touches packages/ or apps/ (so main's own entries never count)
//   k3               the kpi:k3 suite ran after that commit; it passed, or the reading is "not measured"
//   covered          K1's detail names every tenant table, procedure and job as covered
//   pairs            the paired readings of t12f-kpi-pairs.mjs exist and were taken on this code; the
//                    medians are printed, never judged
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [cmd, ...args] = process.argv.slice(2);
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const problems = [];
const codeAt = Date.parse(
  execFileSync('git', ['log', '-1', '--format=%cI', '--', 'packages', 'apps'], { encoding: 'utf8' }).trim(),
);
const suite = (id) => json('docs/acceptance/suites.json').find((s) => s.id === id);
const fresh = (id) => {
  const s = suite(id);
  if (!s) problems.push(`${id}: no entry`);
  else if (!(Date.parse(s.at) > codeAt)) problems.push(`${id}: ran at ${s.at}, before the last code commit`);
  else return s;
  return null;
};
if (cmd === 'suites' && args.length > 0) {
  for (const id of args) {
    const s = fresh(id);
    if (s && s.result !== 'pass') problems.push(`${id}: ${s.result}`);
  }
} else if (cmd === 'k3') {
  const s = fresh('kpi:k3');
  const { detail, pass } = json('autobuild/kpi.json').K3;
  console.log(`K3: ${detail}`);
  if (s && !(s.result === 'pass' && pass === true) && !String(detail).startsWith('not measured')) {
    problems.push(`kpi:k3: ${s.result}`);
  }
} else if (cmd === 'covered') {
  const { detail } = json('autobuild/kpi.json').K1;
  console.log(`K1: ${detail}`);
  for (const what of ['tables', 'procedures', 'jobs']) {
    const m = new RegExp(`tenant ${what} covered (\\d+) of (\\d+)`).exec(String(detail));
    if (!m || m[1] !== m[2]) problems.push(`K1: tenant ${what} not all covered`);
  }
} else if (cmd === 'pairs') {
  const p = json('autobuild/reports/T12FS07.kpi-pairs.json');
  const same = spawnSync('git', ['diff', '--quiet', p.commit.branch, 'HEAD', '--', 'packages', 'apps']);
  if (same.status !== 0) problems.push(`pairs: measured on ${p.commit.branch}, the code changed since`);
  for (const id of ['K3', 'K5', 'K6']) {
    const k = p.kpis?.[id];
    if (!k || k.readings.base.length < 3 || k.readings.branch.length < 3) problems.push(`pairs: ${id} is incomplete`);
    else console.log(`${id}: main ${k.base}, branch ${k.branch}, ratio ${k.ratio}`);
  }
} else {
  problems.push('usage: t12f-checks.mjs suites <id> ... | k3 | covered | pairs');
}
for (const p of problems) console.error(p);
process.exit(problems.length > 0 ? 1 : 0);
