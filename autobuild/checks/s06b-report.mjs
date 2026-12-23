// Track TVSP2, planner's check of TVSP2S06b (not a builder file; protected in every step).
// node autobuild/checks/s06b-report.mjs            the report against its runs
// node autobuild/checks/s06b-report.mjs --runs     prints each K1 run: seconds, failed, ten slowest cases
// node autobuild/checks/s06b-report.mjs --selftest runs the K1 self-test now and compares it as below
// K1 runs are Vitest JSON reports `.tmp/tvsp2/s06b-k1-<w>-<n>.json` (w = 3 or 4 workers), at least 3
// for each w, each with at least the 2,510 cases of the baseline. Each is cited by a line
// `K1 run <w>-<n>: <s> s, <f> failed | .tmp/tvsp2/s06b-k1-<w>-<n>.json` (<s> as `--runs` prints it).
// `Fourth worker: kept: …` holds only when no run with 4 workers failed a case, its median time is
// below that of 3 workers and tools/kpi/k1.mjs changed; `Fourth worker: refused: …` only when it did not.
// The self-test's logs are `.tmp/tvsp2/s06b-self-before-<n>.log` and `s06b-self-after-<n>.log`, at
// least 2 each: with every planted leak no fewer cases fail, and no more files fail to run, than in the
// runs before (for `policy`, whose readings vary, the range known from the branch counts as "before"
// too: 626 cases at least, 11 files at most).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { changedSince, planBase } from './base.mjs';

const DIR = '.tmp/tvsp2';
const FAULTS = ['policy', 'membership', 'handoff', 'workspace-host'];
const KNOWN = { policy: { failed: 626, files: 11 } };
const MIN_CASES = 2510;
const list = (re) => (existsSync(DIR) ? readdirSync(DIR).filter((x) => re.test(x)).sort().map((x) => `${DIR}/${x}`) : []);

/** One K1 run from its JSON report. */
function k1Run(path) {
  const r = JSON.parse(readFileSync(path, 'utf8'));
  const cases = r.testResults.flatMap((f) => (f.assertionResults ?? []).map((a) => ({ file: f.name.split('/').at(-1), title: a.title, ms: a.duration ?? 0 })));
  const files = r.testResults.filter((f) => f.status === 'failed' && !(f.assertionResults ?? []).some((a) => a.status === 'failed')).length;
  return {
    path,
    seconds: (Math.max(...r.testResults.map((f) => f.endTime)) - r.startTime) / 1000,
    total: r.numTotalTests,
    failed: r.numFailedTests + files,
    slowest: cases.sort((a, b) => b.ms - a.ms).slice(0, 10),
  };
}

/** The faults of a self-test log: `{ policy: { failed, files }, … }`. */
function faultsOf(text) {
  const out = {};
  for (const m of text.matchAll(/^k1-selftest: ([\w-]+): \d+ cases, (\d+) failed(?:, (\d+) files failed to run)? -> red$/gm))
    out[m[1]] = { failed: Number(m[2]), files: Number(m[3] ?? 0) };
  out.ok = /^k1-selftest ok: /m.test(text);
  return out;
}
const before = list(/^s06b-self-before-\d+\.log$/).map((f) => faultsOf(readFileSync(f, 'utf8')));
function compareFaults(now, where) {
  const bad = [];
  if (!now.ok) bad.push(`${where}: no "k1-selftest ok" line`);
  for (const f of FAULTS) {
    const was = [...before.map((b) => b[f]).filter(Boolean), ...(KNOWN[f] ? [KNOWN[f]] : [])];
    if (!now[f] || !was.length) {
      bad.push(`${where}: no reading of the fault "${f}" ${now[f] ? 'before the change' : 'in it'}`);
      continue;
    }
    const failed = Math.min(...was.map((x) => x.failed));
    const files = Math.max(...was.map((x) => x.files));
    if (now[f].failed < failed) bad.push(`${where}: the leak "${f}" is named by ${now[f].failed} cases, before by ${failed} or more`);
    if (now[f].files > files) bad.push(`${where}: with the leak "${f}" ${now[f].files} files failed to run, before at most ${files}`);
  }
  return bad;
}
const end = (bad, ok) => {
  if (bad.length) {
    console.error(`report TVSP2S06b:\n  ${bad.join('\n  ')}`);
    process.exit(1);
  }
  console.log(ok);
  process.exit(0);
};

const runs = list(/^s06b-k1-[34]-\d+\.json$/);
if (process.argv.includes('--runs')) {
  for (const x of runs.map(k1Run)) {
    console.log(`${x.path}: ${x.seconds.toFixed(1)} s, ${x.total} cases, ${x.failed} failed`);
    for (const c of x.slowest) console.log(`    ${Math.round(c.ms)} ms  ${c.file}  ${c.title.slice(0, 110)}`);
  }
  process.exit(0);
}
if (process.argv.includes('--selftest')) {
  const r = spawnSync('node', ['tools/kpi/k1-selftest.mjs'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const text = `${r.stdout}${r.stderr}`;
  console.log(text.split('\n').filter((l) => l.startsWith('k1-selftest')).join('\n'));
  end([...(r.status === 0 ? [] : [`the self-test exited with ${r.status}`]), ...compareFaults(faultsOf(text), 'the self-test now')], 'self-test ok: every planted leak named by no fewer cases than before');
}

const file = 'autobuild/reports/TVSP2S06b.md';
const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
const bad = [];
if (!lines.length) bad.push(`${file} not found`);
const read = { 3: [], 4: [] };
for (const path of runs) {
  const x = k1Run(path);
  const id = /s06b-k1-(\d)-(\d+)\.json$/.exec(path);
  read[id[1]].push(x);
  if (x.total < MIN_CASES) bad.push(`${path}: ${x.total} cases, the suite has ${MIN_CASES}`);
  const m = lines.map((l) => /^K1 run (\d-\d+): (\d+(?:\.\d+)?) s, (\d+) failed \| (\S+)/.exec(l)).find((l) => l?.[1] === `${id[1]}-${id[2]}`);
  if (!m || m[4] !== path) bad.push(`no line "K1 run ${id[1]}-${id[2]}: <s> s, <f> failed | ${path}"`);
  else if (Math.abs(Number(m[2]) - x.seconds) > 1 || Number(m[3]) !== x.failed) bad.push(`${path} says ${x.seconds.toFixed(1)} s and ${x.failed} failed, the report ${m[2]} s and ${m[3]}`);
}
for (const w of [3, 4]) if (read[w].length < 3) bad.push(`${read[w].length} K1 runs with ${w} workers (${DIR}/s06b-k1-${w}-<n>.json), want at least 3`);
const median = (a) => a.map((x) => x.seconds).sort((x, y) => x - y)[Math.floor(a.length / 2)];
const verdict = /^Fourth worker: (kept|refused): \S/m.exec(lines.join('\n'))?.[1];
const changed = changedSince(planBase(), ['tools/kpi/k1.mjs']).length > 0;
if (!verdict) bad.push('no line "Fourth worker: kept: …" or "Fourth worker: refused: …"');
else if ((verdict === 'kept') !== changed) bad.push(`"Fourth worker: ${verdict}" but tools/kpi/k1.mjs is ${changed ? 'changed' : 'unchanged'}`);
if (verdict === 'kept' && (read[4].some((x) => x.failed) || !(median(read[4]) < median(read[3]))))
  bad.push('the fourth worker is kept although a run with it failed a case or it is not faster');
const after = list(/^s06b-self-after-\d+\.log$/);
if (before.length < 2 || after.length < 2) bad.push(`${before.length} self-test logs before and ${after.length} after the change, want at least 2 each`);
for (const f of after) bad.push(...compareFaults(faultsOf(readFileSync(f, 'utf8')), f));
const r = spawnSync('node', ['autobuild/checks/report-lines.mjs', 'TVSP2S06b', 'kpi:k1: ', 'Near the limit:', 'Flaky: ', 'Self-test: ', 'For the chain session:'], { encoding: 'utf8' });
if (r.status !== 0) bad.push(`${r.stdout}${r.stderr}`.trim());
end(bad, `report TVSP2S06b ok: ${runs.length} K1 runs, fourth worker ${verdict}, ${after.length} self-tests after the change`);
