// Track T13E, acceptance (T13ES08): K3, K5, K6 and K7 are not worse than at the start of the track,
// and K1, K2, KX1, KX2 and KX7 are at target. Plain node; not product code. The start is
// autobuild/kpi.json at `git merge-base HEAD origin/main`; the readings are this tree's.
// Values are compared with tolerances for measurement noise:
//   K6 shellKb <= start + 1 %, K6 navP95Ms <= start x 1.2, K5 <= start x 1.2, K7 >= start,
//   K3 (list p95) <= start x 1.2 and passing; a K3 reading without a ready record index is
//   "not measured" (value null, autobuild/CHAIN.md) and counts as no reading, never as worse.
// A KPI that passed at the start must pass now.
// K3 and K5 are times, so their start value is main's median measured on the machine that runs this
// acceptance (autobuild/checks/t13e-start-here.json, valid only for this merge base), not the
// reading another machine committed; the tolerances are the same (docs/DECISIONS.md, T13ES08a).
import { readFileSync } from 'node:fs';
import { git, mergeBase } from './t13e-lib.mjs';

const base = mergeBase();
const start = JSON.parse(git(['show', `${base}:autobuild/kpi.json`]));
const now = JSON.parse(readFileSync('autobuild/kpi.json', 'utf8'));
const bad = [];
const here = JSON.parse(readFileSync('autobuild/checks/t13e-start-here.json', 'utf8'));
if (here.main === base) {
  for (const id of ['K3', 'K5']) start[id] = { ...start[id], value: here[id].value };
} else console.log(`t13e-start-here.json is for main ${here.main}, not ${base}: the committed start readings are used`);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
function compare(id, test) {
  const a = start[id];
  const b = now[id];
  const line = `${id}: start ${JSON.stringify(a?.value)} (${a?.pass ? 'pass' : 'not pass'}), now ${JSON.stringify(b?.value)} (${b?.pass ? 'pass' : 'not pass'})`;
  console.log(line);
  if (!b) return bad.push(`${id}: no reading in autobuild/kpi.json`);
  if (id === 'K3' && b.value === null) return;
  if (a?.pass === true && b.pass !== true) return bad.push(`${id} no longer passes: ${line}`);
  const why = a ? test(a.value, b.value) : null;
  if (why) bad.push(`${id} is worse: ${why} (${line})`);
}
compare('K3', (a, b) => (num(a) && num(b) && b > a * 1.2 ? `list p95 ${b} > ${a} x 1.2` : null));
compare('K5', (a, b) => (num(a) && num(b) && b > a * 1.2 ? `signup ${b} s > ${a} x 1.2` : null));
compare('K6', (a, b) => {
  if (!a || !b) return null;
  if (num(a.shellKb) && num(b.shellKb) && b.shellKb > a.shellKb * 1.01) return `shell ${b.shellKb} kB > ${a.shellKb} + 1 %`;
  if (num(a.navP95Ms) && num(b.navP95Ms) && b.navP95Ms > a.navP95Ms * 1.2) return `navigation p95 ${b.navP95Ms} ms > ${a.navP95Ms} x 1.2`;
  return null;
});
compare('K7', (a, b) => (num(a) && num(b) && b < a ? `${b} % < ${a} %` : null));
for (const id of ['K1', 'K2', 'KX1', 'KX2', 'KX7']) {
  const b = now[id];
  console.log(`${id}: ${JSON.stringify(b?.value)} (${b?.pass ? 'pass' : 'not pass'}) ${b?.detail ?? ''}`);
  if (!b || b.pass !== true) bad.push(`${id} is not at target in autobuild/kpi.json`);
}
if (bad.length) {
  console.error(`T13E KPI comparison failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
  process.exit(1);
}
console.log('T13E KPI comparison ok');
