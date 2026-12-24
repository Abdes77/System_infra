// Track TVSP2, planner's check of TVSP2S06d's report (not a builder file; protected in every step).
// node autobuild/checks/s06d-report.mjs [<step>]   (default TVSP2S06d; a rescue step passes its id)
// - The readings are the logs `.tmp/tvsp2/s06d-<before|after>-<quiet|load>-<n>.log`, at least 5 of each
//   of the four kinds, each with the test's own line `KINB9 p95 <ms> ms (20 conversations; missing 0,
//   double 0)`.
// - The report's lines `KINB9 quiet: p95 median <ms> ms -> <ms> ms, max <ms> ms -> <ms> ms` and
//   `KINB9 load: …` say what the logs say (1 ms). Without the 5,000 ms of the debounce both medians fell by a fifth
//   or more, and no quiet reading after the repair is over 8,000 ms. A reading under load may be (the
//   four phases of verify beside it take about twice the time of a quiet machine, more than a slow
//   GitHub runner): it stands in the line and is not hidden.
// - The test still asks the same: target, conversations, batch, debounce, the p95 rule, one test.
// - docs/DECISIONS.md has a `- TVSP2S06d:` line; then report-lines.mjs (`Repaired:` lines, Changed …).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const step = process.argv[2] || 'TVSP2S06d';
const DIR = '.tmp/tvsp2';
const TARGET_MS = 8000;
const WAIT_MS = 5000;
const TEST = 'packages/server/test/inbox/ai/kpi.test.ts';
const file = `autobuild/reports/${step}.md`;
const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
const bad = [];
if (!text) bad.push(`${file} not found`);

const readings = (when, kind) => {
  const re = new RegExp(`^s06d-${when}-${kind}-\\d+\\.log$`);
  const out = [];
  for (const f of existsSync(DIR) ? readdirSync(DIR).filter((x) => re.test(x)) : []) {
    const m = /KINB9 p95 (\d+) ms \(20 conversations; missing (\d+), double (\d+)\)/.exec(readFileSync(`${DIR}/${f}`, 'utf8'));
    if (!m) bad.push(`${DIR}/${f} has no line "KINB9 p95 <ms> ms (20 conversations; …)"`);
    else {
      if (m[2] !== '0' || m[3] !== '0') bad.push(`${DIR}/${f}: missing ${m[2]}, double ${m[3]}`);
      out.push(Number(m[1]));
    }
  }
  if (out.length < 5) bad.push(`${out.length} readings ${DIR}/s06d-${when}-${kind}-<n>.log, want at least 5`);
  return out.sort((a, b) => a - b);
};
const median = (a) => (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2);
const said = [];
for (const kind of ['quiet', 'load']) {
  const [was, now] = [readings('before', kind), readings('after', kind)];
  if (!was.length || !now.length) continue;
  const want = [median(was), median(now), was.at(-1), now.at(-1)];
  const m = new RegExp(`^KINB9 ${kind}: p95 median ([\\d.]+) ms -> ([\\d.]+) ms, max ([\\d.]+) ms -> ([\\d.]+) ms`, 'm').exec(text);
  if (!m) bad.push(`no line "KINB9 ${kind}: p95 median <ms> ms -> <ms> ms, max <ms> ms -> <ms> ms"`);
  else if (want.some((x, i) => Math.abs(x - Number(m[i + 1])) > 1)) bad.push(`KINB9 ${kind}: the logs say median ${want[0]} -> ${want[1]}, max ${want[2]} -> ${want[3]} ms, the report "${m[0]}"`);
  if (!(want[1] - WAIT_MS <= 0.8 * (want[0] - WAIT_MS))) bad.push(`KINB9 ${kind}: our part of the median fell by less than a fifth (${want[0] - WAIT_MS} -> ${want[1] - WAIT_MS} ms beside the ${WAIT_MS} ms debounce)`);
  if (kind === 'quiet' && want[3] > TARGET_MS) bad.push(`KINB9 ${kind}: a reading after the repair is ${want[3]} ms, the target is ${TARGET_MS} ms`);
  said.push(`${kind} ${want[0]} -> ${want[1]} ms`);
}

const test = readFileSync(TEST, 'utf8');
for (const [what, re] of [
  ['the target 8_000', /^export const KINB9_TARGET_MS = 8_000;$/m],
  ['200 and 20 conversations', /^const CONVERSATIONS = FULL \? 200 : 20;$/m],
  ['the batch of 10', /^const BATCH = 10;$/m],
  ['the debounce of 5 s', /^const WAIT_SECONDS = 5;$/m],
  ['the p95 rule', /Math\.ceil\(sorted\.length \* 0\.95\) - 1/],
  ['the wait in every sample', /samples\.push\([^;]*WAIT_SECONDS \* 1000\)/],
  ['the check of the target', /toBeLessThanOrEqual\(KINB9_TARGET_MS\)/],
])
  if (!re.test(test)) bad.push(`${TEST}: ${what} is not as it was`);
if (!readFileSync('docs/DECISIONS.md', 'utf8').split('\n').some((l) => l.startsWith(`- ${step}:`))) bad.push(`docs/DECISIONS.md has no "- ${step}:" line`);

const r = spawnSync(
  'node',
  ['autobuild/checks/report-lines.mjs', step, '--repaired', '6', 'Cost per message: ', 'Harness: ', 'Measured otherwise: ', 'For the chain session:'],
  { encoding: 'utf8' },
);
if (r.status !== 0) bad.push(`${r.stdout}${r.stderr}`.trim());
if (bad.length) {
  console.error(`report ${step}:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`report ${step} ok: KINB9 p95 median ${said.join(', ')}`);
