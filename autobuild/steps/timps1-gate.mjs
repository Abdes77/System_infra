// Checks of track TIMPS1, written by the planning agent. Nobody edits this file during the build
// (autobuild/RULES.md, builder rule 11); every step of the plan protects it.
// Run as `node autobuild/steps/timps1-gate.mjs <command>`: exits 1 with one line per problem, else 0.
//
//   verify <id>      the report's `Verify: exit 0` line and the copy of that run's vitest report,
//                    .tmp/timps1-verify-<id>.json; the run is newer than the last code change of the builder or reviewer
//   added <id> [all] what the new test files cost that run: of the step, or of the whole track (then no test over 5 s)
//   fences           what no step of this track may touch or make
//   report <id> <label>...   the report holds a line starting with each label
//   red              every attack case of TIMPS1S03 is `failed`, not skipped, and a plain world test passes (INTAKE_CASES=all)
//   cases <n>...     isolation/intake.test.ts passes and holds a passing test "TIMPS1 case <n>:" for each n
//   mounted          every file of isolation/intake-cases/ is mounted by isolation/intake.test.ts
//   packages         both intake packages are in the tree
//   owed             the lines of autobuild/FABLE_OWED.md
//   deleted          the branch deletes no file of main
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const bad = [];
const at = (rel) => join(root, rel);
const read = (rel) => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8') : '');
const run = (file, args, opts = {}) =>
  spawnSync(file, args, { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...opts });
const git = (...args) => (run('git', args).stdout ?? '').trim();
const lines = (text) => text.split('\n').filter(Boolean);

const SUITE = 'packages/server/test/isolation/intake.test.ts';
const CASES = 'packages/server/test/isolation/intake-cases';

function checkReport(name, report) {
  if (report.success !== true) bad.push(`${name}: success is not true`);
  const tests = Number(report.numTotalTests ?? 0);
  if (tests < 45000) bad.push(`${name}: only ${tests} tests, so not a whole run`);
  for (const f of report.testResults ?? [])
    if (f.status === 'failed') bad.push(`${name}: failed: ${String(f.name).replaceAll('\\', '/').replace(`${root}/`, '')}`);
}

if (cmd === 'verify') {
  const [id] = rest;
  const report = read(`autobuild/reports/${id}.md`);
  if (!/^Verify: exit 0 in [0-9.,]+ s/m.test(report)) bad.push(`autobuild/reports/${id}.md lacks the line "Verify: exit 0 in <s> s"`);
  const copy = `.tmp/timps1-verify-${id}.json`;
  if (!existsSync(at(copy))) bad.push(`${copy} is missing (the copy of .tmp/verify/vitest.json of that run)`);
  else {
    checkReport(copy, JSON.parse(read(copy)));
    let phase = '';
    try {
      phase = JSON.parse(read('autobuild/state.json')).current?.phase ?? '';
    } catch {}
    if (phase === 'build' || phase === 'review') {
      const made = statSync(at(copy)).mtimeMs;
      const code = ['packages', 'tools', 'templates', 'package.json', '.dependency-cruiser.cjs'];
      const changed = [
        ...lines(git('diff', '--name-only', '--diff-filter=d', 'HEAD', '--', ...code)),
        ...lines(git('ls-files', '--others', '--exclude-standard', '--', ...code)),
      ];
      for (const file of changed)
        if (existsSync(at(file)) && statSync(at(file)).mtimeMs > made)
          bad.push(`${file} changed after the full pnpm verify: run it once more`);
    }
  }
} else if (cmd === 'added') {
  const [id, scope] = rest;
  const copy = `.tmp/timps1-verify-${id}.json`;
  if (!existsSync(at(copy))) bad.push(`${copy} is missing`);
  else {
    const others = [':!packages/intake', ':!packages/intake-files'];
    const base = scope === 'all' ? 'origin/main...HEAD' : 'HEAD';
    const mine = new Set(
      [
        ...lines(git('diff', '--name-only', '--diff-filter=A', base, '--', 'packages', 'tools', ...others)),
        ...lines(git('diff', '--name-only', '--diff-filter=A', 'HEAD', '--', 'packages', 'tools', ...others)),
        ...lines(git('ls-files', '--others', '--exclude-standard', '--', 'packages', 'tools', ...others)),
      ].filter((f) => /\.test\.tsx?$/.test(f) && !/\.slow\.test\./.test(f)),
    );
    let total = 0;
    const cost = [];
    for (const f of JSON.parse(read(copy)).testResults ?? []) {
      const name = String(f.name).replaceAll('\\', '/').replace(`${root}/`, '');
      if (!mine.has(name)) continue;
      mine.delete(name);
      const s = Math.max(0, (f.endTime ?? 0) - (f.startTime ?? 0)) / 1000;
      total += s;
      cost.push([s, name]);
      if (scope === 'all')
        for (const t of f.assertionResults ?? []) if ((t.duration ?? 0) > 5000) bad.push(`${name}: ${Math.round(t.duration)} ms: ${t.fullName}`);
    }
    for (const name of mine) bad.push(`${name} is not in ${copy}`);
    for (const [s, name] of cost.sort((x, y) => y[0] - x[0])) console.log(`${s.toFixed(1)} s  ${name}`);
    console.log(`Added to verify${scope === 'all' ? ', whole track' : ''}: ${total.toFixed(1)} s`);
  }
} else if (cmd === 'fences') {
  const dir = 'packages/server/src/intake';
  if (existsSync(at(`${dir}/sources.ts`))) bad.push(`${dir}/sources.ts may not exist`);
  const mine = new Set(['4000_intake_projects.sql', '4001_intake_sources.sql', '4002_intake_rows.sql', '4003_intake_links.sql']);
  for (const f of readdirSync(at('packages/db/migrations/tenant')))
    if (/^400\d_/.test(f) && !mine.has(f) && !f.startsWith('4004_') && !f.startsWith('4005_') && !f.startsWith('4006_')) bad.push(`migration ${f} is not one of this track's`);
  // `sources/` came with main (track TIMPV1), so its being there proves nothing: what counts is who changed it.
  const packages = ['packages/intake', 'packages/intake-files', `${dir}/sources`];
  for (const line of lines(git('status', '--porcelain', '--', ...packages))) bad.push(`not this track's to change: ${line.trim()}`);
  for (const line of lines(git('log', '--no-merges', '--extended-regexp', '--grep=^TIMPS1S', '--format=%h %s', 'HEAD', '--', ...packages)))
    bad.push(`a commit of this track changed what is another track's: ${line}`);
} else if (cmd === 'report') {
  const [id, ...labels] = rest;
  const text = `\n${read(`autobuild/reports/${id}.md`)}`;
  for (const label of labels) if (!text.includes(`\n${label}`)) bad.push(`autobuild/reports/${id}.md lacks a line starting "${label}"`);
} else if (cmd === 'red' || cmd === 'cases') {
  mkdirSync(at('.tmp'), { recursive: true });
  const file = `.tmp/timps1-${cmd}.json`;
  rmSync(at(file), { force: true });
  const env = { ...process.env, ...(cmd === 'red' ? { INTAKE_CASES: 'all' } : {}) };
  run('pnpm', ['exec', 'vitest', 'run', SUITE, '--reporter=json', `--outputFile=${file}`], { env });
  if (!existsSync(at(file))) bad.push(`${SUITE} gave no report`);
  else {
    const report = JSON.parse(read(file));
    const tests = (report.testResults ?? []).flatMap((f) => f.assertionResults ?? []);
    const ofCase = (n) => tests.filter((t) => String(t.title).startsWith(`TIMPS1 case ${n}:`));
    if (cmd === 'red') {
      for (const n of [1, 8, 9, 10, 16]) if (ofCase(n).length === 0) bad.push(`no test "TIMPS1 case ${n}:" with INTAKE_CASES=all`);
      for (const t of tests)
        if (/^TIMPS1 case \d+:/.test(t.title) && t.status !== 'failed')
          bad.push(`${t.status}, not failed, before its step is built, so it proves nothing: ${t.title}`);
      if (!tests.some((t) => !/^TIMPS1 case /.test(t.title) && t.status === 'passed')) bad.push('no plain test of the world\'s intake rows passed');
    } else {
      for (const t of tests) if (t.status !== 'passed') bad.push(`${t.status}: ${t.fullName}`);
      if (report.numFailedTestSuites) bad.push(`${SUITE} has a failed suite`);
      for (const n of rest) if (!ofCase(n).some((t) => t.status === 'passed')) bad.push(`no passing test "TIMPS1 case ${n}:"`);
    }
  }
} else if (cmd === 'mounted') {
  const suite = read(SUITE);
  const files = existsSync(at(CASES)) ? readdirSync(at(CASES)).filter((f) => f.endsWith('.ts') && f !== 'support.ts') : [];
  if (files.length < 7) bad.push(`${CASES} holds ${files.length} files of cases, at least 7 expected`);
  for (const f of files) if (!suite.includes(`./intake-cases/${f}`)) bad.push(`${CASES}/${f} is not mounted`);
  if (suite.includes('INTAKE_CASES')) bad.push(`${SUITE} still has the switch INTAKE_CASES`);
} else if (cmd === 'packages') {
  for (const p of ['packages/intake', 'packages/intake-files'])
    if (!existsSync(at(`${p}/src/index.ts`))) bad.push(`${p}/src/index.ts is missing: both package branches must be merged first`);
} else if (cmd === 'owed') {
  const text = lines(read('autobuild/FABLE_OWED.md'));
  for (const id of ['S02', 'S04', 'S05', 'S06d', 'S07', 'S09a', 'S09b', 'S10b', 'S11'])
    if (!text.some((l) => l.startsWith(`| TIMPS1 | TIMPS1${id} |`))) bad.push(`autobuild/FABLE_OWED.md has no line for TIMPS1${id}`);
} else if (cmd === 'deleted') {
  for (const l of lines(git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive'))) bad.push(l);
} else bad.push(`unknown command ${cmd}`);

if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
console.log(`timps1-gate ${cmd}: ok`);
