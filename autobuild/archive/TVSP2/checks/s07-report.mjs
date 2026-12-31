// Track TVSP2, planner's check of TVSP2S07's report (not a builder file; protected in every step).
// From autobuild/archive/TVSP/checks/s05-report.mjs, adapted after plan review round 1.
// node autobuild/checks/s07-report.mjs [<step>]   (default TVSP2S07; a rescue step passes its id)
// Whole runs are the logs `.tmp/tvsp2/s07-verify-*.log`, counted across attempts (a retry continues
// the numbering), at most 6. Each log starts with `clean-db: erp_test rebuilt` and a `tree: <hash>`
// line (`node autobuild/checks/tree-id.mjs`) before its first `verify:` line, and is cited by one
// line, in run order:
//   `Verify run <n>: <s> s | log .tmp/tvsp2/s07-verify-<n>.log | tenants <t> | db <mb> MB | cold|warm`
//   (every test passed, within 1 s of its `verify: ok in` line; a run of 1,000 s or more is a true
//   reading over the limit and is reported as one), or
//   `Full run <n>, failed: <why> | log .tmp/tvsp2/s07-verify-<n>.log` (a phase or a test failed).
// The last two lines are the final pair: `Verify run` lines, one cold (typecheck 10 s or more:
// TURBO_FORCE=true) and one warm, both on the final tree: the tree of the step's build commit
// (`<step>: …`) when it exists (a review fix needs no new runs), else the working tree now.
// Every earlier run follows a changed tree (its tree differs from the run before it), or is the one
// rerun of a failed run, or completes a cold and warm pair, both passed, that was meant as final and
// that a later repair replaced (the next run is on another tree; at most the two runs on that tree;
// 24 December 2026). Only the last pair gives the verdict, whatever a replaced pair read. KVSP1's target (at most 850 s each) is reported, not forced: `Target: met …`
// when both are at most 850 s, else `Target: missed …` and the bound used up (6 runs, or 10 repaired
// files). Then report-lines.mjs (at most 10 `Repaired:` lines, Changed …, `events.test.ts:`, For the chain session).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readLog, runLogs } from './runs-lib.mjs';
import { treeId } from './tree-id.mjs';

const step = process.argv[2] || 'TVSP2S07';
const file = `autobuild/reports/${step}.md`;
const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
const bad = [];
if (!lines.length) bad.push(`${file} not found`);
const logs = runLogs('s07-verify-');
if (logs.length > 6) bad.push(`${logs.length} whole-run logs .tmp/tvsp2/s07-verify-*.log; the bound is 6 across all attempts`);

const entries = [];
for (const l of lines) {
  let m = /^Verify run (\d+): (\d+(?:\.\d+)?) s \| log (\.tmp\/tvsp2\/s07-verify-\S+\.log) \| tenants (\d+) \| db (\d+(?:\.\d+)?) MB \| (cold|warm)\b/.exec(l);
  if (m) {
    entries.push({ n: Number(m[1]), ok: true, s: Number(m[2]), log: m[3], kind: m[6], line: l });
    continue;
  }
  m = /^Full run (\d+), failed: .*\| log (\.tmp\/tvsp2\/s07-verify-\S+\.log)\s*$/.exec(l);
  if (m) {
    entries.push({ n: Number(m[1]), ok: false, log: m[2], line: l });
    continue;
  }
  if (/^(Verify run \d+|Full run \d+)/.test(l)) bad.push(`not in a form this check reads: ${l}`);
}
if (entries.some((e, i) => i > 0 && e.n <= entries[i - 1].n)) bad.push('the run lines are not in run order');
for (const x of logs) if (!entries.some((e) => e.log === x)) bad.push(`${x} is cited by no "Verify run" or "Full run <n>, failed:" line`);
for (const e of entries) {
  if (!existsSync(e.log)) {
    bad.push(`log not found: ${e.log}`);
    continue;
  }
  const g = readLog(e.log);
  e.tree = g.tree;
  e.typecheck = g.typecheck;
  if (!g.cleanFirst) bad.push(`${e.log}: no "clean-db: erp_test rebuilt" line before the run`);
  if (!g.tree) bad.push(`${e.log}: no "tree: <hash>" line (node autobuild/checks/tree-id.mjs >> <log>)`);
  if (e.ok) {
    if (g.ok === undefined) bad.push(`${e.log} has no "verify: ok in <s> s" line`);
    else if (Math.abs(Number(g.ok) - e.s) > 1) bad.push(`${e.log} says ${g.ok} s, the report ${e.s} s`);
  }
}
const pair = entries.slice(-2);
if (pair.length < 2 || !pair.every((e) => e.ok)) bad.push('the last two run lines must be the final cold and warm "Verify run" lines');
else {
  if (!pair.some((e) => e.kind === 'cold') || !pair.some((e) => e.kind === 'warm')) bad.push('the final pair must be one cold and one warm run');
  for (const e of pair) if (e.kind === 'cold' && !(Number(e.typecheck) >= 10)) bad.push(`${e.log} is called cold but its typecheck took ${e.typecheck} s`);
  const build = execFileSync('git', ['log', '--reverse', '--format=%H', `--grep=^${step}: `], { encoding: 'utf8' }).split('\n').filter(Boolean)[0];
  const final = build ? treeId(build) : treeId();
  for (const e of pair) if (e.tree && e.tree !== final) bad.push(`${e.log} ran on tree ${e.tree.slice(0, 12)}, the final tree is ${final.slice(0, 12)}`);
}
// Each earlier run follows a changed tree, or is the one rerun of a failed run.
for (let i = 1; i < entries.length - 2; i++) {
  const [p, e] = [entries[i - 1], entries[i]];
  if (!e.tree || !p.tree || e.tree !== p.tree) continue;
  const replacedPair =
    p.ok && e.ok && p.kind !== e.kind && entries[i + 1].tree && entries[i + 1].tree !== e.tree && !(i >= 2 && entries[i - 2].tree === e.tree);
  if (replacedPair) continue;
  const rerunOfRerun = i >= 2 && !entries[i - 2].ok && entries[i - 2].tree === p.tree;
  if (p.ok || rerunOfRerun) bad.push(`run ${e.n} ran on the same tree as run ${p.n} without a repair in between (only one rerun of a failed run)`);
}
const met = pair.length === 2 && pair.every((e) => e.ok && e.s <= 850);
const target = lines.find((l) => /^Target: (met|missed)\b/.test(l));
if (!target) bad.push('no line "Target: met …" or "Target: missed …"');
else if (target.startsWith('Target: met') !== met) bad.push(`"${target.slice(0, 40)}…" but the final pair is ${pair.map((e) => e.s).join(' s and ')} s (target at most 850 s each)`);
if (!met) {
  const repaired = lines.filter((l) => l.startsWith('Repaired: ') && !l.startsWith('Repaired: none')).length;
  if (logs.length < 6 && repaired < 10)
    bad.push(`the target is missed but the bound is not used up (${logs.length} of 6 runs, ${repaired} of 10 repaired files): keep repairing by cause`);
}
const r = spawnSync('node', ['autobuild/checks/report-lines.mjs', step, '--repaired', '10', 'test:split:', 'test:legacy:', 'events.test.ts:', 'For the chain session:'], { encoding: 'utf8' });
const over = pair.filter((e) => e.ok && e.s >= 1000);
if (over.length && !/over the 1,000 s limit/.test(target ?? '')) bad.push('a run of the final pair is 1,000 s or more: the "Target: missed" line says "over the 1,000 s limit"');
if (r.status !== 0) bad.push(`${r.stdout}${r.stderr}`.trim());
if (bad.length) {
  console.error(`report ${step}:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`report ${step} ok: ${entries.length} runs (${logs.length} of 6), final pair ${pair.map((e) => `${e.s} s ${e.kind}`).join(', ')}: target ${met ? 'met' : 'missed'}`);
