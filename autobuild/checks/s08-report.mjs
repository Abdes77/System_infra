// Track TVSP2, planner's check of TVSP2S08's report and KVSP1 rows (not a builder file; protected
// in every step). node autobuild/checks/s08-report.mjs [<step>]   (default TVSP2S08)
// - exactly 3 lines `Verify run <n>: <s> s | log .tmp/tvsp2/s08-verify-<n>.log | cold|warm`, n = 1, 2, 3
//   in order, run 1 cold (its typecheck 10 s or more) and runs 2 and 3 warm; each log starts clean
//   (`clean-db: erp_test rebuilt` first) and says `verify: ok in <s> s` within 1 s of the line;
// - in docs/KPI_LOG.md, section `## Track TVSP2`, exactly 3 KVSP1 rows of the step whose reading
//   starts `run <n>: <s> s (cold|warm), met|missed`, <s> equal to its report line and the verdict
//   `met` exactly when <s> is at most 850 (a run of 1,000 s or more says `missed, over the 1,000 s
//   limit`);
// - `test:split: <s> s of 960 s, met|missed | log .tmp/tvsp2/s08-split.log` and `test:legacy: <s> s of
//   250 s, met|missed`, the verdict as the seconds say; `kpi:k1: <s> s of 240 s, …` and
//   `kpi:k1:selftest: <s> s of 300 s, …` the same (the suites' own limits, never raised);
//   K1's are readings: `missed` passes here, its leaks and coverage are sensitive-k.mjs's;
// - six `under-load: …: 20/20 passed, …` lines (KVSP3), each the last line of a log
//   `.tmp/tvsp2/s08-load-*.log`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { readLog } from './runs-lib.mjs';

const step = process.argv[2] || 'TVSP2S08';
const file = `autobuild/reports/${step}.md`;
const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
const bad = [];
if (!lines.length) bad.push(`${file} not found`);
const runs = lines.filter((l) => /^Verify run \d+:/.test(l));
if (runs.length !== 3) bad.push(`${runs.length} "Verify run" lines, want exactly 3`);
const seconds = {};
runs.forEach((l, i) => {
  const m = /^Verify run (\d+): (\d+(?:\.\d+)?) s \| log (\.tmp\/tvsp2\/s08-verify-\S+\.log) \| (cold|warm)\b/.exec(l);
  if (!m) return bad.push(`not in the form "Verify run <n>: <s> s | log .tmp/tvsp2/s08-verify-<n>.log | cold|warm": ${l}`);
  if (Number(m[1]) !== i + 1) bad.push(`run lines must be runs 1, 2, 3 in order: ${l}`);
  if (m[4] !== (i === 0 ? 'cold' : 'warm')) bad.push(`run ${i + 1} must be ${i === 0 ? 'cold' : 'warm'}: ${l}`);
  if (!existsSync(m[3])) return bad.push(`log not found: ${m[3]}`);
  const g = readLog(m[3]);
  if (!g.cleanFirst) bad.push(`${m[3]}: no "clean-db: erp_test rebuilt" line before the run`);
  if (g.ok === undefined) bad.push(`${m[3]} has no "verify: ok in <s> s" line`);
  else if (Math.abs(Number(g.ok) - Number(m[2])) > 1) bad.push(`${m[3]} says ${g.ok} s, the report ${m[2]} s`);
  if (i === 0 && !(Number(g.typecheck) >= 10)) bad.push(`${m[3]}: run 1 is called cold but its typecheck took ${g.typecheck} s`);
  seconds[m[1]] = Number(m[2]);
});
const all = readFileSync('docs/KPI_LOG.md', 'utf8').split('\n');
const at = all.indexOf('## Track TVSP2');
const rest = at < 0 ? [] : all.slice(at + 1);
const end = rest.findIndex((l) => /^## /.test(l));
const rows = (end < 0 ? rest : rest.slice(0, end))
  .filter((l) => l.startsWith('|'))
  .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
  .filter((c) => c[1] === step && c[2] === 'KVSP1');
if (rows.length !== 3) bad.push(`${rows.length} KVSP1 rows of ${step} in the TVSP2 section, want exactly 3`);
for (const c of rows) {
  const m = /^run (\d) ?: (\d+(?:\.\d+)?) s \((cold|warm)\), (met|missed)\b/.exec(c[3] ?? '');
  if (!m) {
    bad.push(`KVSP1 reading not in the form "run <n>: <s> s (cold|warm), met|missed": ${c[3]}`);
    continue;
  }
  const s = Number(m[2]);
  if (seconds[m[1]] === undefined || Math.abs(seconds[m[1]] - s) > 0.05) bad.push(`KVSP1 row of run ${m[1]} says ${s} s, the report ${seconds[m[1]]} s`);
  if ((m[4] === 'met') !== s <= 850) bad.push(`KVSP1 row of run ${m[1]}: ${s} s is "${m[4]}" (met exactly when at most 850 s)`);
}
for (const c of rows) {
  const s = Number(/: (\d+(?:\.\d+)?) s/.exec(c[3] ?? '')?.[1]);
  if (s >= 1000 && !/over the 1,000 s limit/.test(c[3])) bad.push(`KVSP1 row ${c[3]}: say "missed, over the 1,000 s limit"`);
}
for (const [id, limit] of [['test:split', 960], ['test:legacy', 250], ['kpi:k1', 240], ['kpi:k1:selftest', 300]]) {
  const m = new RegExp(`^${id}: (\\d+(?:\\.\\d+)?) s of ${limit} s, (met|missed)`, 'm').exec(lines.join('\n'));
  if (!m) bad.push(`no line "${id}: <s> s of ${limit} s, met|missed"`);
  else if ((m[2] === 'met') !== Number(m[1]) <= limit) bad.push(`${id}: ${m[1]} s is "${m[2]}" of ${limit} s`);
}
const loads = lines.filter((l) => l.startsWith('under-load: '));
const logs = existsSync('.tmp/tvsp2') ? readdirSync('.tmp/tvsp2').filter((x) => /^s08-load-.*\.log$/.test(x)).map((x) => readFileSync(`.tmp/tvsp2/${x}`, 'utf8')) : [];
if (new Set(loads.map((l) => l.split('":')[0])).size !== 6) bad.push(`${loads.length} "under-load:" lines, want one for each of the six tests of KVSP3`);
for (const l of loads) {
  if (!/: 20\/20 passed, /.test(l)) bad.push(`not 20 of 20: ${l}`);
  if (!logs.some((t) => t.includes(l.trim()))) bad.push(`no log .tmp/tvsp2/s08-load-*.log holds: ${l}`);
}
if (bad.length) {
  console.error(`report ${step}:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`report ${step} ok: runs ${Object.values(seconds).join(' s, ')} s, KVSP1 rows match`);
