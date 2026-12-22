// Track TVSP2, planner's check of TVSP2S05b's report and baseline (not a builder file; protected in
// every step). From s01-report.mjs and s01-baseline.mjs, for the tree with main merged.
// The report autobuild/reports/TVSP2S05b.md:
// - `Test run <n>: <s> s, <p> failed | log .tmp/tvsp2/<file>.log | report .tmp/tvsp2/<file>.json`,
//   at least one: the test phase alone (`node tools/verify.mjs --only test`), the seconds within 1 s
//   of the log's `verify: pnpm test …` line, the failed tests as many as the report holds;
// - `Verify run 1: <s> s, <p> failed | log … | report …`: one whole cold `pnpm verify` to its end;
// - `Phase test:split:`, `Phase test:legacy:`, `Phase typecheck:`, `Phase lint:`, `Phase check:`,
//   each with a reading in seconds, a note after ` | `; the JSON reports .tmp/tvsp2/s05b-split.json
//   and s05b-legacy.json exist;
// - `Failed: <file> > <test>: …` (or `Failed: none`) for every failed test of these reports, with
//   the step or pull request that repairs it;
// - `Slowest files:` with a table of 30 rows, `Slowest tests:` with one of 20;
// - every file with a test of 3,500 ms or more in these reports is named after the line `Limits:`;
// - `K coverage: <K1 line> | <K2 line>`; and the lines CPU:, Import:, Connections:, Old rows:,
//   GitHub:, Grown since TVSP2S01:, Count:, Causes:, For the chain session:.
// The baseline tools/test/count-baseline.json: at least 1,450 files and 56,000 tests, the sums
// right, its sources existing reports of this report under .tmp/tvsp2/, its commit a descendant of
// the last merge of main.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { lastMainMerge } from './base.mjs';

const REPORT = 'autobuild/reports/TVSP2S05b.md';
const lines = existsSync(REPORT) ? readFileSync(REPORT, 'utf8').split('\n') : [];
const bad = [];
if (!lines.length) bad.push(`${REPORT} not found`);
const json = (f) => {
  try {
    const r = JSON.parse(readFileSync(f, 'utf8'));
    if (Array.isArray(r.testResults)) return r;
  } catch {
    // below
  }
  bad.push(`${f} is not a vitest JSON report`);
  return { testResults: [] };
};
const nameOf = (a) => [...(a.ancestorTitles ?? []), a.title].join(' > ');
const failedOf = (r) =>
  r.testResults.flatMap((f) => {
    const t = f.assertionResults.filter((a) => a.status === 'failed').map((a) => [relative('.', f.name), nameOf(a)]);
    return t.length || f.status !== 'failed' ? t : [[relative('.', f.name), '(the file)']];
  });

const reports = [];
let whole = 0;
let tests = 0;
for (const l of lines) {
  if (!/^(Test|Verify) run \d+:/.test(l)) continue;
  const m = /^(Test|Verify) run \d+: (\d+(?:\.\d+)?) s, (\d+) failed \| log (\.tmp\/tvsp2\/\S+\.log) \| report (\.tmp\/tvsp2\/\S+\.json)/.exec(l);
  if (!m) {
    bad.push(`not in the form "Test|Verify run <n>: <s> s, <p> failed | log … | report …": ${l}`);
    continue;
  }
  if (!existsSync(m[4]) || !existsSync(m[5])) {
    bad.push(`log or report not found: ${m[4]}, ${m[5]}`);
    continue;
  }
  m[1] === 'Test' ? tests++ : whole++;
  const text = readFileSync(m[4], 'utf8');
  const re = m[1] === 'Test' ? /^verify: pnpm test (?:ok in|exited with \d+ after) (\d+(?:\.\d+)?) s/gm : /^verify: (?:ok|failed) in (\d+(?:\.\d+)?) s/gm;
  const s = [...text.matchAll(re)].at(-1)?.[1];
  if (s === undefined) bad.push(`${m[4]}: the run did not reach its end`);
  else if (Math.abs(Number(s) - Number(m[2])) > 1) bad.push(`${m[4]} says ${s} s, the report ${m[2]} s`);
  if (m[1] === 'Verify') {
    const tc = Number([...text.matchAll(/^verify: pnpm typecheck ok in (\d+(?:\.\d+)?) s/gm)].at(-1)?.[1]);
    if (!(tc >= 10)) bad.push(`${m[4]}: typecheck took ${tc} s, so the run was not cold (TURBO_FORCE=true)`);
  }
  const r = json(m[5]);
  if (r.testResults.length < 1450) bad.push(`${m[5]} holds only ${r.testResults.length} files`);
  if (failedOf(r).length !== Number(m[3])) bad.push(`${m[5]} has ${failedOf(r).length} failed, the report says ${m[3]}`);
  reports.push([m[5], r]);
}
if (!tests) bad.push('no "Test run <n>:" line');
if (!whole) bad.push('no "Verify run 1:" line (one whole cold pnpm verify)');
for (const f of ['.tmp/tvsp2/s05b-split.json', '.tmp/tvsp2/s05b-legacy.json']) reports.push([f, json(f)]);
for (const p of ['typecheck', 'lint', 'check', 'test:split', 'test:legacy'])
  if (!lines.some((l) => new RegExp(`^Phase ${p}: \\d+(\\.\\d+)?( s)?\\b.* \\| `).test(l))) bad.push(`no line "Phase ${p}: <s> | <note>"`);

const failLines = lines.filter((l) => l.startsWith('Failed: '));
const failures = new Map(reports.flatMap(([, r]) => failedOf(r)).map(([f, t]) => [`${f} > ${t}`, [f, t]]));
if (!failures.size && !failLines.some((l) => l.startsWith('Failed: none'))) bad.push('no "Failed: none" line');
for (const [k, [f, t]] of failures) if (!failLines.some((l) => l.includes(f) && l.includes(t))) bad.push(`no "Failed:" line for ${k}`);

const table = (heading, n) => {
  const i = lines.findIndex((x) => x.startsWith(heading));
  if (i < 0) return bad.push(`no line "${heading}"`);
  const rows = [];
  for (const x of lines.slice(i + 1)) {
    if (/^\| *\d+ *\|/.test(x)) rows.push(x);
    else if (rows.length && !x.startsWith('|')) break;
  }
  if (rows.length < n) bad.push(`"${heading}" has ${rows.length} of ${n} table rows`);
};
table('Slowest files:', 30);
table('Slowest tests:', 20);
for (const w of ['CPU:', 'Import:', 'Connections:', 'Old rows:', 'GitHub:', 'Grown since TVSP2S01:', 'Limits:', 'Count:', 'Causes:', 'For the chain session:'])
  if (!lines.some((x) => x.startsWith(w))) bad.push(`no line starting "${w}"`);
const li = lines.findIndex((l) => l.startsWith('Limits:'));
const after = li < 0 ? '' : lines.slice(li).join('\n');
const slow = new Set(reports.flatMap(([, r]) => r.testResults.filter((f) => f.assertionResults.some((a) => (a.duration ?? 0) >= 3500)).map((f) => relative('.', f.name))));
for (const f of slow) if (!after.includes(f)) bad.push(`${f} has a test of 3.5 s or more but is not named after "Limits:"`);
const k = lines.find((l) => l.startsWith('K coverage: ')) ?? '';
if (!/K1: 0 leaks \(\d+ cases, 0 failed; tenant tables covered \d+ of \d+; tenant procedures covered \d+ of \d+; tenant jobs covered \d+ of \d+\)/.test(k) || !/K2: 100% \(\d+ of \d+ matrix cases pass/.test(k))
  bad.push('no line "K coverage: <the K1: … line of pnpm kpi:k1> | <the K2: … line of pnpm kpi:k2>"');

const b = JSON.parse(readFileSync('tools/test/count-baseline.json', 'utf8'));
const f = Object.entries(b.files ?? {});
const sum = f.reduce((s, [, v]) => s + v.tests, 0);
if (f.length < 1450 || sum < 56000) bad.push(`the baseline has only ${f.length} files, ${sum} tests`);
if (sum !== b.tests) bad.push(`the baseline says ${b.tests} tests, its files ${sum}`);
const sources = [...(b.sources ?? []), ...(b.rerun ? [b.rerun] : [])];
if (!b.sources?.length || !sources.every((s) => s.startsWith('.tmp/tvsp2/') && existsSync(s))) bad.push('the baseline\'s sources must be existing reports under .tmp/tvsp2/');
if (!(b.sources ?? []).some((s) => reports.some(([r]) => r === s))) bad.push('the baseline was not written from a report this report names');
if (b.commit && spawnSync('git', ['merge-base', '--is-ancestor', lastMainMerge().merge, b.commit]).status !== 0)
  bad.push(`the baseline's commit ${b.commit} is older than the merge of main`);

if (bad.length) {
  console.error(`report TVSP2S05b:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`report TVSP2S05b ok: ${tests} test run(s), ${whole} whole run(s), ${failures.size} failed tests named, baseline ${f.length} files, ${sum} tests`);
