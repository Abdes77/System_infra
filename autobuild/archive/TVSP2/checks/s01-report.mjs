// Track TVSP2, planner's check of TVSP2S01's report (not a builder file; protected in every step).
// Built from the inline report check of TVSPS01 (autobuild/archive/TVSP/plan.json) and
// autobuild/archive/TVSP/checks/s05-report.mjs. It checks the lines of
// autobuild/reports/TVSP2S01.md and matches every whole-verify reading against the log it cites:
// - exactly 3 lines `Verify run <n>: <s> s | log .tmp/tvsp2/<file>.log | tenants <t> | db <mb> MB | cpu idle <p>%`,
//   each log holding a `clean-db: erp_test rebuilt` line before its first `verify:` line (the run
//   started on a clean test database) and its `verify: ok in <s> s` line (within 1 s);
// - `Phase <p>: <r1>, <r2>, <r3> | …` for ensure, typecheck, lint, check, test: the readings are the
//   logs' `verify: <label> ok in <s> s` lines, in the order of the Verify run lines (within 0.2 s);
//   `Phase test:setup:` the logs' `global setup: ok in <s> s` lines likewise;
// - `Phase verify (cold): <s> | log .tmp/tvsp2/<file>.log | …` matched with its log like a Verify run
//   line, its typecheck 10 s or more (TURBO_FORCE=true);
// - `Phase typecheck (cold):`, `Phase test:split:`, `Phase test:legacy:`, `Phase check:selftest:`
//   with at least one reading in seconds;
// - `Slowest files:` followed by a table of 30 rows, `Slowest tests:` by a table of 20 rows;
// - the lines Machine:, Database:, CPU:, Limits:, Grown since TVSP:, Named tests:, GitHub:, Count:,
//   Causes:, For the chain session:.
// - at most 7 whole runs: every `.tmp/tvsp2/s01-verify-*.log` is cited by a Verify run line, the
//   cold line or a `Full run <n>, failed: …` line;
// - `K coverage: <K1 line> | <K2 line>`: the summary lines of `pnpm kpi:k1` and `pnpm kpi:k2` as
//   printed (sensitive-k.mjs refuses any later drop below them);
// - `Limits:` followed by the tests over 3.5 s: every file with a test of 3,500 ms or more in
//   .tmp/tvsp2/s01-vitest-*.json, s01-split.json and s01-legacy.json is named after that line.
// node autobuild/checks/s01-report.mjs [<step>]   (default TVSP2S01; a rescue step passes its id)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';

const STEP = process.argv[2] || 'TVSP2S01';
const REPORT = `autobuild/reports/${STEP}.md`;
const lines = existsSync(REPORT) ? readFileSync(REPORT, 'utf8').split('\n') : [];
const bad = [];
if (!lines.length) bad.push(`${REPORT} not found`);
const num = /^-?\d+(\.\d+)?$/;
const readings = (prefix) => {
  const l = lines.find((x) => x.startsWith(prefix));
  if (!l) return null;
  return l
    .slice(prefix.length)
    .split('|')[0]
    .split(/[,;]\s*/)
    .map((s) => s.replace(/\s*s$/, '').trim())
    .filter(Boolean);
};

const runs = lines.filter((l) => /^Verify run \d+:/.test(l));
if (runs.length !== 3) bad.push(`${runs.length} "Verify run" lines, want exactly 3 (the three measured runs)`);
const logs = [];
for (const l of runs) {
  const m =
    /^Verify run \d+: (\d+(?:\.\d+)?) s \| log (\.tmp\/tvsp2\/\S+\.log) \| tenants (\d+) \| db (\d+(?:\.\d+)?) MB \| cpu idle (\d+(?:\.\d+)?)%/.exec(l);
  if (!m) {
    bad.push(`not in the form "Verify run <n>: <s> s | log .tmp/tvsp2/<file>.log | tenants <t> | db <mb> MB | cpu idle <p>%": ${l}`);
    continue;
  }
  if (!existsSync(m[2])) {
    bad.push(`log not found: ${m[2]}`);
    continue;
  }
  const text = readFileSync(m[2], 'utf8');
  const clean = text.indexOf('clean-db: erp_test rebuilt');
  const firstVerify = text.search(/^verify: /m);
  if (clean < 0 || (firstVerify >= 0 && clean > firstVerify))
    bad.push(`${m[2]}: no "clean-db: erp_test rebuilt" line before the run (node autobuild/checks/clean-db.mjs >> <log> first)`);
  const ok = [...text.matchAll(/^verify: ok in (\d+(?:\.\d+)?) s$/gm)];
  if (!ok.length) bad.push(`${m[2]} has no "verify: ok in <s> s" line`);
  else if (Math.abs(Number(ok.at(-1)[1]) - Number(m[1])) > 1) bad.push(`${m[2]} says ${ok.at(-1)[1]} s, the report ${m[1]} s`);
  logs.push(text);
}

const LABELS = {
  ensure: 'node tools/db/ensure.mjs',
  typecheck: 'pnpm typecheck',
  lint: 'pnpm lint',
  check: 'pnpm check',
  test: 'pnpm test',
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const fromLogs = (re) => logs.map((t) => [...t.matchAll(re)].map((x) => Number(x[1])).at(-1));
const matchPhase = (name, re) => {
  const r = readings(`Phase ${name}: `);
  if (!r) return bad.push(`no line "Phase ${name}: "`);
  if (r.length < 3 || !r.slice(0, 3).every((s) => num.test(s))) return bad.push(`Phase ${name}: needs 3 readings in seconds`);
  if (!/\|/.test(lines.find((x) => x.startsWith(`Phase ${name}: `)))) bad.push(`Phase ${name}: no note after " | "`);
  if (logs.length !== 3) return;
  const want = fromLogs(re);
  r.slice(0, 3).forEach((s, i) => {
    if (want[i] === undefined) bad.push(`Phase ${name}: the log of run ${i + 1} has no such line`);
    else if (Math.abs(Number(s) - want[i]) > 0.2) bad.push(`Phase ${name}: reading ${i + 1} is ${s}, its log says ${want[i]}`);
  });
};
for (const [name, label] of Object.entries(LABELS))
  matchPhase(name, new RegExp(`^verify: ${esc(label)} ok in (\\d+(?:\\.\\d+)?) s$`, 'gm'));
matchPhase('test:setup', /global setup: ok in (\d+(?:\.\d+)?) s/g);
{
  // The cold run: `Phase verify (cold): <s> | log .tmp/tvsp2/<file>.log | …`, matched with its log.
  const l = lines.find((x) => x.startsWith('Phase verify (cold): '));
  const m = l && /^Phase verify \(cold\): (\d+(?:\.\d+)?)(?: s)? \| log (\.tmp\/tvsp2\/\S+\.log)/.exec(l);
  if (!m) bad.push('no line "Phase verify (cold): <s> | log .tmp/tvsp2/<file>.log | …"');
  else if (!existsSync(m[2])) bad.push(`log not found: ${m[2]}`);
  else {
    const t = readFileSync(m[2], 'utf8');
    const clean = t.indexOf('clean-db: erp_test rebuilt');
    const firstVerify = t.search(/^verify: /m);
    if (clean < 0 || (firstVerify >= 0 && clean > firstVerify)) bad.push(`${m[2]}: no "clean-db: erp_test rebuilt" line before the run`);
    const ok = [...t.matchAll(/^verify: ok in (\d+(?:\.\d+)?) s$/gm)].at(-1);
    if (!ok) bad.push(`${m[2]} has no "verify: ok in <s> s" line`);
    else if (Math.abs(Number(ok[1]) - Number(m[1])) > 1) bad.push(`${m[2]} says ${ok[1]} s, the report ${m[1]} s`);
    const tc = [...t.matchAll(/^verify: pnpm typecheck ok in (\d+(?:\.\d+)?) s$/gm)].map((x) => Number(x[1])).at(-1);
    if (!(tc >= 10)) bad.push(`${m[2]}: typecheck took ${tc} s, so the run was not cold (TURBO_FORCE=true)`);
  }
}
for (const p of ['typecheck (cold)', 'test:split', 'test:legacy', 'check:selftest']) {
  const r = readings(`Phase ${p}: `);
  if (!r) bad.push(`no line "Phase ${p}: "`);
  else if (!r.length || !num.test(r[0])) bad.push(`Phase ${p}: needs a reading in seconds`);
}
const table = (heading, n) => {
  const i = lines.findIndex((x) => x.startsWith(heading));
  if (i < 0) return bad.push(`no line "${heading}"`);
  const rows = [];
  for (const x of lines.slice(i + 1)) {
    if (/^\| *\d+ *\|/.test(x)) rows.push(x);
    else if (rows.length && !x.startsWith('|')) break;
  }
  if (rows.length < n) bad.push(`"${heading}" has ${rows.length} of ${n} table rows`);
  if (!rows.slice(0, n).every((x) => /\.test\.tsx?\x60?\s*\|/.test(x))) bad.push(`"${heading}": every row names a test file`);
};
table('Slowest files:', 30);
table('Slowest tests:', 20);
for (const w of ['Machine:', 'Database:', 'CPU:', 'Limits:', 'Grown since TVSP:', 'Named tests:', 'GitHub:', 'Count:', 'Causes:', 'For the chain session:'])
  if (!lines.some((x) => x.startsWith(w))) bad.push(`no line starting "${w}"`);

// Every whole-run log is accounted for, at most 7.
const runLogs = existsSync('.tmp/tvsp2') ? readdirSync('.tmp/tvsp2').filter((x) => /^s01-verify-.*\.log$/.test(x)) : [];
if (runLogs.length > 7) bad.push(`${runLogs.length} whole-run logs .tmp/tvsp2/s01-verify-*.log; at most 7 runs`);
for (const x of runLogs)
  if (!lines.some((l) => (/^(Verify run \d+:|Phase verify \(cold\):|Full run \d+, failed:)/.test(l)) && l.includes(`.tmp/tvsp2/${x}`)))
    bad.push(`.tmp/tvsp2/${x} is cited by no Verify run, cold or "Full run <n>, failed:" line`);

// K1 and K2 coverage as printed.
const k = lines.find((l) => l.startsWith('K coverage: '));
if (!k || !/K1: 0 leaks \(\d+ cases, 0 failed; tenant tables covered \d+ of \d+; tenant procedures covered \d+ of \d+; tenant jobs covered \d+ of \d+\)/.test(k) || !/K2: 100% \(\d+ of \d+ matrix cases pass/.test(k))
  bad.push('no line "K coverage: <the K1: … line of pnpm kpi:k1> | <the K2: … line of pnpm kpi:k2>"');

// The tests over 3.5 s.
const li = lines.findIndex((l) => l.startsWith('Limits:'));
const after = li < 0 ? '' : lines.slice(li).join('\n');
const jsons = [
  ...(existsSync('.tmp/tvsp2') ? readdirSync('.tmp/tvsp2').filter((x) => /^s01-vitest-.*\.json$/.test(x)).map((x) => `.tmp/tvsp2/${x}`) : []),
  '.tmp/tvsp2/s01-split.json',
  '.tmp/tvsp2/s01-legacy.json',
];
for (const j of jsons) {
  if (!existsSync(j)) {
    bad.push(`${j} not found (the JSON report of that run)`);
    continue;
  }
  let r;
  try {
    r = JSON.parse(readFileSync(j, 'utf8'));
  } catch {
    bad.push(`${j} is not a vitest JSON report`);
    continue;
  }
  for (const file of r.testResults ?? []) {
    const rel = relative(process.cwd(), file.name);
    if ((file.assertionResults ?? []).some((a) => (a.duration ?? 0) >= 3500) && !after.includes(rel))
      bad.push(`${rel} has a test of 3.5 s or more in ${j} but is not named after "Limits:"`);
  }
}

if (bad.length) {
  console.error(`report ${STEP}:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`report ${STEP} ok: 3 warm runs and the cold run matched with their logs`);
