// Track TVSP2, planner's check of TVSP2S06's report (not a builder file; protected in every step).
// node autobuild/checks/s06-report.mjs [<step>]   (default TVSP2S06; a rescue step passes its id)
// The step's whole runs (`node tools/verify.mjs --only test` or `pnpm verify`) are the logs
// `.tmp/tvsp2/s06-run-*.log`, counted across attempts (a retry continues the numbering): at most 8.
// Each is cited by a line `Run <n>: <s> s | log .tmp/tvsp2/s06-run-<n>.log | test|verify` or
// `Run <n>, failed: <why> | log .tmp/tvsp2/s06-run-<n>.log`; at least 2 `Run <n>:` lines; each log
// starts clean (`clean-db: erp_test rebuilt` before its first `verify:` line) and its seconds match
// the report within 1 s (`verify: pnpm test ok in` for test, `verify: ok in` for verify). Then the
// report lines of report-lines.mjs: CPU before and after, the levers, the cure of a grown test database (`Bloat: `), the whole split run (`test:split: <s> s`), Changed …, For the chain session.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readLog, runLogs } from './runs-lib.mjs';

const step = process.argv[2] || 'TVSP2S06';
const file = `autobuild/reports/${step}.md`;
const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
const bad = [];
if (!lines.length) bad.push(`${file} not found`);
const logs = runLogs('s06-run-');
if (logs.length > 8) bad.push(`${logs.length} whole-run logs .tmp/tvsp2/s06-run-*.log; the bound is 8 across all attempts`);
const runs = lines.filter((l) => /^Run \d+:/.test(l));
const failed = lines.filter((l) => /^Run \d+, failed:/.test(l));
if (runs.length < 2) bad.push(`${runs.length} "Run <n>:" lines, want at least 2`);
for (const l of runs) {
  const m = /^Run \d+: (\d+(?:\.\d+)?) s \| log (\.tmp\/tvsp2\/s06-run-\S+\.log) \| (test|verify)\b/.exec(l);
  if (!m) {
    bad.push(`not in the form "Run <n>: <s> s | log .tmp/tvsp2/s06-run-<n>.log | test|verify": ${l}`);
    continue;
  }
  if (!existsSync(m[2])) {
    bad.push(`log not found: ${m[2]}`);
    continue;
  }
  const g = readLog(m[2]);
  if (!g.cleanFirst) bad.push(`${m[2]}: no "clean-db: erp_test rebuilt" line before the run`);
  const want = m[3] === 'test' ? g.test : g.ok;
  if (want === undefined) bad.push(`${m[2]} has no "${m[3] === 'test' ? 'verify: pnpm test ok in' : 'verify: ok in'} <s> s" line`);
  else if (Math.abs(Number(want) - Number(m[1])) > 1) bad.push(`${m[2]} says ${want} s, the report ${m[1]} s`);
}
for (const x of logs)
  if (![...runs, ...failed].some((l) => l.includes(`| log ${x}`))) bad.push(`${x} is cited by no "Run <n>:" or "Run <n>, failed:" line`);
const r = spawnSync('node', ['autobuild/checks/report-lines.mjs', step, 'CPU before:', 'CPU after:', 'Lever ', 'Bloat: ', 'test:split: ', 'For the chain session:'], { encoding: 'utf8' });
if (r.status !== 0) bad.push(`${r.stdout}${r.stderr}`.trim());
if (bad.length) {
  console.error(`report ${step}:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`report ${step} ok: ${runs.length} runs matched with their logs, ${logs.length} of 8 whole runs used`);
