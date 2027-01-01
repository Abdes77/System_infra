// Track TVSP2, planner's check (not a builder file; protected in every step).
// node autobuild/checks/verify-line.mjs <step> [--known <test file>=<why>] …
// autobuild/COORDINATION.md section 7: one full `pnpm verify` run to its end by the builder, read
// from its log and its report, so it is not run again by the gate. The step's report has one line
//   Verify: exit <code> in <s> s | log .tmp/tvsp2/<file>.log | report .tmp/tvsp2/<file>.json
// (the report is a copy of .tmp/verify/vitest.json of that run). Passes when the log holds a
// `tree: <hash>` line (`node autobuild/checks/tree-id.mjs`) of the tree the step's build committed
// (before that commit: of the working tree), typecheck, lint and check ended ok, the report holds
// at least as many files as tools/test/count-baseline.json, and every test passed. A failure is
// accepted only in a file named with `--known`, whose repair belongs to another step or pull
// request; it is printed, and the report line says `exit 1` and names the file.
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { stepCommits } from './base.mjs';
import { readLog } from './runs-lib.mjs';
import { treeId } from './tree-id.mjs';

const [step, ...rest] = process.argv.slice(2);
const known = new Map();
for (let i = 0; i < rest.length; i += 2) known.set(rest[i + 1].split('=')[0], rest[i + 1].split('=').slice(1).join('='));
const bad = [];
const file = `autobuild/reports/${step}.md`;
const line = (existsSync(file) ? readFileSync(file, 'utf8').split('\n') : []).filter((l) => l.startsWith('Verify: ')).at(-1);
const m = /^Verify: exit (\d+) in (\d+(?:\.\d+)?) s \| log (\.tmp\/tvsp2\/\S+\.log) \| report (\.tmp\/tvsp2\/\S+\.json)/.exec(line ?? '');
if (!m) bad.push(`${file}: no line "Verify: exit <code> in <s> s | log .tmp/tvsp2/<file>.log | report .tmp/tvsp2/<file>.json"`);
else if (!existsSync(m[3]) || !existsSync(m[4])) bad.push(`log or report not found: ${m[3]}, ${m[4]}`);
else {
  const g = readLog(m[3]);
  const text = readFileSync(m[3], 'utf8');
  const build = stepCommits(step).at(-1);
  const want = build ? treeId(build) : treeId();
  if (g.tree !== want) bad.push(`${m[3]} ran on tree ${g.tree?.slice(0, 12)}, the step's tree is ${want.slice(0, 12)}`);
  for (const p of ['pnpm typecheck', 'pnpm lint', 'pnpm check'])
    if (!new RegExp(`^verify: ${p} ok in `, 'm').test(text)) bad.push(`${m[3]}: ${p} did not end ok`);
  const ended = /^verify: (?:ok|failed) in (\d+(?:\.\d+)?) s/m.exec(text);
  if (!ended) bad.push(`${m[3]}: the run did not reach its end`);
  else if (Math.abs(Number(ended[1]) - Number(m[2])) > 1) bad.push(`${m[3]} says ${ended[1]} s, the report ${m[2]} s`);
  const report = JSON.parse(readFileSync(m[4], 'utf8'));
  const files = Object.keys(JSON.parse(readFileSync('tools/test/count-baseline.json', 'utf8')).files).length;
  if (report.testResults.length < files) bad.push(`${m[4]} holds ${report.testResults.length} files, the baseline ${files}`);
  const failed = report.testResults.filter((r) => r.status === 'failed' || r.assertionResults.some((a) => a.status === 'failed')).map((r) => relative('.', r.name));
  if ((m[1] === '0') !== (failed.length === 0)) bad.push(`the report says exit ${m[1]}, ${m[4]} has ${failed.length} failed files`);
  for (const f of failed) {
    if (!known.has(f)) bad.push(`failed: ${f}`);
    else if (!line.includes(f)) bad.push(`the Verify line does not name the failed file ${f}`);
    else console.log(`verify-line: ${f} failed in the full run; not this step's: ${known.get(f)}`);
  }
}
if (bad.length) {
  console.error(`verify-line ${step}:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`verify-line ${step} ok: ${line}`);
