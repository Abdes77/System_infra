// Checks of the plan of track TUI10, used by the gates in autobuild/plan.json. No builder edits it.
// (From track TUI09's tui09-checks.mjs, without its list of known reds, and `beside` of T14K's.)
// It finds the repository by walking up, so it also works from autobuild/archive/TUI10/steps/.
//
// Logs. `start <step> <kind>` runs one long command detached and writes .tmp/<step>-<kind>.log:
//   first line `tree <hash>`, the output, again `tree <hash>`, last line `exit <code> in <n> s`.
//   <hash> is the content of every product file (PRODUCT), so a log proves something only about the
//   code that was there from its first to its last second: an edit during or after the run makes it
//   stale; a file put back to the same content does not.
//   `wait <step> <kind>` waits at most four and a half minutes and prints the log's last line.
//
// Checks (exit 1 with the reason, or one line):
//   verified <step> [<earlier>]     a full `pnpm verify` with exit 0 of the code as it is now, by the
//                                   builder (`verify`), the reviewer (`review-verify`) or <earlier>;
//                                   or the same made in parts (`parts`, `review-parts`): typecheck,
//                                   lint, check and the three thirds of the tests, each exit 0
//   lines <step> <text>...          the step's report holds each text at the start of a line;
//                                   `review:<text>`: the review's report does, once there is one
//   beside <test path>...           typecheck, lint and check in one lane beside `pnpm test <paths>`
//   shell <step>                    builds the client: the first load is at most 350 kB and 5 kB over
//                                   main's own at the commit of main this branch holds (MAIN), and holds
//                                   no inner print block, no report model and no formula parser
//   suite <step> <suite>            the browser suite's recorded reading passed and is of the code as
//                                   it is now; test:e2e over its time limit: both halves of it passed
//                                   on the same code (`e2e-1`, `e2e-2`) and the report has OPEN
//   fresh <step> <suite>...         the recorded readings passed and are of the code as it is now
//   k1 <step>                       K1: 0 leaks, in time, or over its 240 s and 0 leaks run alone, with
//                                   the report's line `K1: over 240 s, no leak`
//   floors <step>                   `minPassed` holds the count that passed
//   journeys <step> <max> <spec>... runs the specs and measures their wall time, one worker, first test
//                                   to last; the report has the line `Browser seconds: <n>`
//   seeds                           migrates, then `pnpm seed` twice: the second run changes nothing
//   rights                          every change of a right has its review on fable or its owed line
//   shoot [<name>...]               takes the pictures of autobuild/reports/TUI10-screens/shots.ts
//                                   (tui10-shoot.ts; the stack of the target e2e must be running)
//   shots                           every picture of SHOTS at both widths, small
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = (() => {
  for (let dir = dirname(self); ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    if (dir === dirname(dir)) throw new Error('tui10-checks: no pnpm-workspace.yaml above the script');
  }
})();
const [cmd, ...args] = process.argv.slice(2);
const at = (rel) => join(root, rel);
const read = (rel) => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8') : '');
const json = (rel) => JSON.parse(read(rel) || 'null');
const stop = (m) => {
  console.error(`tui10-checks ${cmd ?? ''}: ${m}`);
  process.exit(1);
};
const git = (a, input) => {
  const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', input, maxBuffer: 256 << 20 });
  if (r.status !== 0) stop(`git ${a[0]}: ${r.stderr}`);
  return r.stdout;
};
const stepId = (id) => (/^TUI10S\d\d[a-z]?$/.test(id ?? '') ? id : stop('name the step, for example TUI10S07'));
/** A report in autobuild/reports, or beside this script's folder once the run is archived. */
const reportOf = (id, review) => {
  const name = `${id}${review ? '.review' : ''}.md`;
  const kept = join(dirname(dirname(self)), 'reports', name).slice(root.length + 1);
  return existsSync(at(`autobuild/reports/${name}`)) || !existsSync(at(kept)) ? `autobuild/reports/${name}` : kept;
};
const says = (file, line) => read(file).split('\n').includes(line);

/** What a test run depends on. `minPassed` of the acceptance list may be raised after the runs. */
const PRODUCT = [
  'packages', 'apps', 'tools', 'templates', 'e2e', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'turbo.json', 'tsconfig.base.json', 'vitest.config.ts', 'playwright.config.ts',
  ':(exclude)tools/accept/suites.json',
];

/** Tests of the main this branch holds, without this track's (`playwright test --list` of ebb138158a):
 *  counted again at every merge of main. */
const BEFORE = { 'test:e2e': 266, 'test:a11y': 64 };

const PARTS = ['typecheck', 'lint', 'check', 'test --shard 1/3', 'test --shard 2/3', 'test --shard 3/3'];
/** Everything `pnpm verify` runs, one part after the other; the first red part ends it. */
const IN_PARTS = PARTS.map((p) => `node tools/verify.mjs --only ${p} && echo 'part ${p} ok'`).join(' && ');
const KINDS = {
  verify: 'pnpm verify',
  'review-verify': 'pnpm verify',
  parts: IN_PARTS,
  'review-parts': IN_PARTS,
  'e2e-1': 'pnpm test:e2e --shard=1/2',
  'e2e-2': 'pnpm test:e2e --shard=2/2',
  e2e: 'pnpm accept:run --only test:e2e --strict',
  a11y: 'pnpm accept:run --only test:a11y --strict',
  browser: 'pnpm accept:run --only test:e2e,test:a11y --strict',
  suites: 'pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k2,kpi:k6 --strict',
  k1: 'pnpm accept:run --only kpi:k1 --strict',
  'k1-alone': 'pnpm kpi:k1 --gate',
};

/** The pictures of QU10.17: `<name>-desktop.*` and `<name>-phone.*`. */
const SHOTS = [
  'print-button', 'print-dialog', 'document-preview', 'document-two-pages', 'document-picker', 'email-preview', 'files', 'files-empty',
  'files-attach', 'report', 'report-filters', 'report-empty', 'report-error', 'report-export',
  'builder-new-page', 'builder-document-preview', 'builder-report',
];

// ---------- the code a run was made with ----------

const digest = (rows) =>
  createHash('sha256').update(rows.sort().join('\n')).digest('hex').slice(0, 16);
function treeNow() {
  const files = git(['ls-files', '-z', '-co', '--exclude-standard', '--', ...PRODUCT]).split('\0');
  const here = [...new Set(files)].filter((f) => f && existsSync(at(f)) && statSync(at(f)).isFile());
  const ids = git(['hash-object', '--stdin-paths'], `${here.join('\n')}\n`).trimEnd().split('\n');
  return digest(here.map((f, i) => `${ids[i]} ${f}`));
}

/** The log of one run: its code, output, exit code and time, or null when it did not end. */
function logOf(id, kind) {
  const file = `.tmp/${id}-${kind}.log`;
  const lines = read(file).replace(/\u001b\[[0-9;]*m/g, '').trimEnd().split('\n');
  const end = /^exit (\d+) in (\d+) s$/.exec(lines.at(-1));
  const [first, last] = [lines[0], lines.at(-2)].map((l) => /^tree ([0-9a-f]{16})$/.exec(l ?? '')?.[1]);
  if (!end || !first || !last || lines.length < 4) return null;
  const ended = statSync(at(file)).mtimeMs;
  return {
    file, first, last, code: Number(end[1]), seconds: Number(end[2]),
    text: lines.slice(1, -2).join('\n'), ended, started: ended - Number(end[2]) * 1000,
  };
}
const isOf = (log, tree) => log !== null && log.first === tree && log.last === tree;

// ---------- long runs ----------

function start() {
  const [id, kind] = args;
  stepId(id);
  if (!KINDS[kind]) stop(`kinds: ${Object.keys(KINDS).join(', ')}`);
  mkdirSync(at('.tmp'), { recursive: true });
  const fd = openSync(at(`.tmp/${id}-${kind}.log`), 'w');
  const child = spawn(process.execPath, [self, 'inner', id, kind], {
    cwd: root, detached: true, stdio: ['ignore', fd, fd],
  });
  child.unref();
  return `${KINDS[kind]} runs detached; now: node autobuild/steps/tui10-checks.mjs wait ${id} ${kind}`;
}
function inner() {
  const say = (line) => writeFileSync(1, `${line}\n`);
  say(`tree ${treeNow()}`);
  const t0 = Date.now();
  const r = spawnSync('bash', ['-c', KINDS[args[1]]], { cwd: root, stdio: ['ignore', 1, 1] });
  const seconds = Math.round((Date.now() - t0) / 1000);
  say(`\ntree ${treeNow()}`);
  say(`exit ${r.status ?? 1} in ${seconds} s`);
  process.exit(0);
}
async function wait() {
  const [id, kind] = args;
  for (let i = 0; i < 27; i += 1) {
    const log = logOf(stepId(id), kind);
    if (log) return `${log.file}: exit ${log.code} in ${log.seconds} s`;
    await new Promise((r) => setTimeout(r, 10_000));
  }
  return 'still running: wait again';
}

// ---------- verify ----------

/** Why the log is no full green verify (or the same in parts), or null. */
function verifyFault(log, report, parts) {
  const said = new Set(log.text.split('\n'));
  const missing = parts
    ? PARTS.filter((p) => !said.has(`part ${p} ok`))
    : ['pnpm typecheck', 'pnpm lint', 'pnpm check', 'pnpm test'].filter(
        (p) => !new RegExp(`^verify: ${p} ok in [\\d.]+ s$`, 'm').test(log.text),
      );
  if (missing.length) return `${log.file}: "${missing[0]}" did not pass`;
  if (log.code !== 0 || !/^verify: ok in [\d.]+ s$/m.test(log.text)) return `${log.file}: exit ${log.code}`;
  const line = `Verify: exit 0 in ${log.seconds} s${parts ? ' (parts)' : ''}`;
  return says(report, line) ? null : `${report} lacks the line "${line}"`;
}
function verified() {
  const [id, earlier] = args;
  const now = treeNow();
  const runs = [stepId(id), ...(earlier ? [stepId(earlier)] : [])].flatMap((s) => [
    { log: logOf(s, 'verify'), report: reportOf(s) },
    { log: logOf(s, 'review-verify'), report: reportOf(s, true) },
    { log: logOf(s, 'parts'), report: reportOf(s), parts: true },
    { log: logOf(s, 'review-parts'), report: reportOf(s, true), parts: true },
  ]);
  if (!runs.some((r) => r.log)) stop('no finished full verify: run it as the gate note says');
  const here = runs.filter((r) => isOf(r.log, now));
  const run = here.find((r) => r.log.code === 0) ?? here[0];
  if (!run) stop('stale: a product file changed during or after every full verify there is (run it again; a reviewer: review-verify)');
  const fault = verifyFault(run.log, run.report, run.parts === true);
  if (fault) stop(fault);
  return `${run.log.file} is of the code as it is now: exit 0 in ${run.log.seconds} s`;
}

function lines() {
  const [id, ...texts] = args;
  stepId(id);
  const holds = (file, t) => read(file).split('\n').some((l) => l.startsWith(t) && l.length > t.length);
  for (const text of texts) {
    const ofReview = text.startsWith('review:');
    const file = reportOf(id, ofReview);
    if (ofReview && !existsSync(at(file))) continue; // the build gate: nobody has reviewed yet
    const want = ofReview ? text.slice('review:'.length) : text;
    if (!holds(file, want)) stop(`${file} lacks a line that starts with "${want}" and says something`);
  }
  return texts.join(' ');
}

// ---------- recorded suites ----------

const SUITES = 'docs/acceptance/suites.json';
const entryOf = (id) => json(SUITES)?.find((s) => s.id === id) ?? stop(`${id} has no reading in ${SUITES}`);

/** Null when the reading `at` is of the code as it is now. */
function staleness(entry, id) {
  const inHead = git(['show', `HEAD:${SUITES}`]).includes(`"at": "${entry.at}"`);
  if (!inHead) {
    const now = treeNow();
    const ran = readdirSync(at('.tmp')).filter((f) => f.startsWith(`${id}-`) && f.endsWith('.log'))
      .map((f) => logOf(id, f.slice(id.length + 1, -4)))
      .filter((l) => l && Date.parse(entry.at) >= l.started - 2000 && Date.parse(entry.at) <= l.ended + 2000);
    if (!ran.length) return `no log of ${id} holds the run of ${entry.at}`;
    return ran.some((l) => isOf(l, now)) ? null : 'a product file changed during or after the run';
  }
  const commits = git(['log', '--format=%H %s', `-S"at": "${entry.at}"`, '--', SUITES]).trimEnd().split('\n');
  const [, commit] = /^(\S+) (.*)$/.exec(commits.at(-1)) ?? stop(`no commit brought the reading of ${entry.id}`);
  const changed = git(['diff', '--name-only', commit, '--', ...PRODUCT]).trim().split('\n').filter(Boolean);
  const untracked = git(['ls-files', '-o', '--exclude-standard', '--', ...PRODUCT]).trim().split('\n').filter(Boolean);
  if (!changed.length && !untracked.length) return null;
  return `product files changed since its commit ${commit.slice(0, 9)}: ${[...changed, ...untracked].slice(0, 5).join(', ')}`;
}

const OPEN = 'Open: pnpm test:e2e does not fit in its 2,400 s in one run; both halves passed; it closes with the split of the suite (chain A)';
/** The tests that passed in the two halves of test:e2e on the code as it is now, or a stop. */
function halves(id) {
  let sum = 0;
  for (const kind of ['e2e-1', 'e2e-2']) {
    const now = treeNow();
    const log = [id, 'TUI10S18'].map((s) => logOf(s, kind)).find((l) => isOf(l, now)) ?? null;
    if (!log) stop(`no finished run ${kind} of the code as it is now`);
    const passed = Number(/^\s*(\d+) passed\b/m.exec(log.text)?.[1] ?? 0);
    const other = /^\s*(\d+) (failed|flaky|skipped|interrupted|did not run)\b/m.exec(log.text);
    if (log.code !== 0 || !passed || other) stop(`${log.file}: exit ${log.code}, ${passed} passed${other ? `, ${other[0].trim()}` : ''}`);
    sum += passed;
  }
  return sum;
}
function suite() {
  const [id, name] = args;
  const entry = entryOf(name);
  const old = staleness(entry, stepId(id));
  if (old) stop(`${name}: ${old}`);
  let passed = entry.counts?.passed ?? 0;
  const late = name === 'test:e2e' && entry.timedOut === true;
  if (late) {
    passed = halves(id);
    if (!says(reportOf(id), OPEN)) stop(`${reportOf(id)} lacks the line "${OPEN}"`);
  } else if (entry.result !== 'pass') stop(`${name}: result is ${entry.result}, ${entry.counts?.failed ?? 0} failed`);
  if (!(passed > (BEFORE[name] ?? 0))) stop(`${name}: ${passed} passed, more than ${BEFORE[name]} expected (this track adds tests)`);
  return `${name}: ${passed} passed${late ? ' in two halves; in one run it does not fit and stays open' : ` in ${entry.seconds} s`}`;
}
function fresh() {
  const [id, ...names] = args;
  for (const name of names) {
    const entry = entryOf(name);
    if (entry.result !== 'pass') stop(`${name}: result is ${entry.result}`);
    const old = staleness(entry, stepId(id));
    if (old) stop(`${name}: ${old}`);
  }
  return names.join(', ');
}
function k1() {
  const id = stepId(args[0]);
  const entry = entryOf('kpi:k1');
  const reading = json('autobuild/kpi.json')?.K1;
  const old = staleness(entry, id);
  if (old) stop(old);
  if (reading?.value !== 0 || reading.pass !== true) stop(`K1 reads ${JSON.stringify(reading?.value)}, 0 leaks expected`);
  if (entry.result === 'pass') return `0 leaks in ${entry.seconds} s`;
  const alone = logOf(id, 'k1-alone');
  if (!entry.timedOut) stop(`kpi:k1 is ${entry.result} and did not end on its time`);
  if (!isOf(alone, treeNow()) || alone.code !== 0 || !/^K1: 0 leaks /m.test(alone.text)) stop('over its time: run it alone (start <step> k1-alone)');
  if (!says(reportOf(id), 'K1: over 240 s, no leak')) stop('the report lacks the line "K1: over 240 s, no leak"');
  return `over 240 s; alone 0 leaks in ${alone.seconds} s`;
}
async function floors() {
  const id = stepId(args[0]);
  const { floor } = await import(pathToFileURL(at('tools/accept/run.mjs')).href);
  const open = entryOf('test:e2e').timedOut === true && says(reportOf(id), OPEN);
  const bad = floor({ root }).filter((l) => !(open && l.startsWith('test:e2e: ')));
  if (bad.length) stop(bad.join('; '));
  const said = [];
  for (const name of Object.keys(BEFORE)) {
    if (open && name === 'test:e2e') continue;
    const { minPassed } = json('tools/accept/suites.json').suites.find((s) => s.id === name);
    const { passed } = entryOf(name).counts;
    if (minPassed !== passed) stop(`${name}: minPassed ${minPassed}, ${passed} passed: node tools/accept/run.mjs --floor --raise`);
    said.push(`${name} ${minPassed}`);
  }
  return `minPassed ${said.join(', ')}`;
}
function journeys() {
  const [id, max, ...specs] = args;
  if (!/^Browser seconds: \d+(\.\d+)?$/m.test(read(reportOf(stepId(id))))) stop('the report lacks the line "Browser seconds: <n>"');
  mkdirSync(at('.tmp'), { recursive: true });
  const out = at(`.tmp/${id}-journeys.json`);
  writeFileSync(out, '');
  const r = spawnSync('pnpm', ['test:e2e', ...specs, '--reporter=list,json'], {
    cwd: root, encoding: 'utf8', maxBuffer: 256 << 20, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: out },
  });
  if (r.status !== 0) stop(`${specs.join(', ')}: exit ${r.status}\n${`${r.stdout}${r.stderr}`.slice(-4000)}`);
  const { suites, stats, config } = JSON.parse(readFileSync(out, 'utf8'));
  const all = (s) => [...(s.specs ?? []), ...(s.suites ?? []).flatMap(all)];
  const runs = suites.flatMap(all).flatMap((s) => s.tests).flatMap((x) => x.results);
  if (!runs.length || stats.skipped || stats.flaky || config.workers !== 1) stop('not a full run with one worker');
  const from = Math.min(...runs.map((x) => Date.parse(x.startTime)));
  const wall = (Math.max(...runs.map((x) => Date.parse(x.startTime) + x.duration)) - from) / 1000;
  if (wall > Number(max)) stop(`${wall.toFixed(1)} s, at most ${max}: shorten the journeys, raise nothing`);
  return `${runs.length} tests in ${wall.toFixed(1)} s of ${max}`;
}

// ---------- the rest ----------

function run(command, argv, quiet) {
  return new Promise((done) => {
    let out = '';
    const io = quiet ? 'pipe' : 'inherit';
    const child = spawn(command, argv, { cwd: root, stdio: ['ignore', io, io] });
    for (const s of [child.stdout, child.stderr]) s?.on('data', (d) => (out += d));
    child.on('error', (e) => done({ code: 127, out: String(e) }));
    child.on('close', (code) => done({ code: code ?? 1, out }));
  });
}
/** As `pnpm verify` does it: ensure alone, then one lane of the static checks beside the tests. */
async function beside() {
  if (!args.length) stop('name the test paths');
  for (const p of args) if (!existsSync(at(p))) stop(`${p} does not exist`);
  if ((await run('node', ['tools/db/ensure.mjs'], false)).code !== 0) stop('tools/db/ensure.mjs failed');
  const lane = async () => {
    const red = [];
    for (const name of ['typecheck', 'lint', 'check']) {
      const r = await run('pnpm', [name], true);
      if (r.code !== 0) red.push({ name, ...r });
    }
    return red;
  };
  const [red, tests] = await Promise.all([lane(), run('pnpm', ['test', ...args], false)]);
  for (const r of red) console.error(`--- pnpm ${r.name} exited ${r.code} ---\n${r.out.slice(-6000)}`);
  const failed = [...red.map((r) => `pnpm ${r.name}`), ...(tests.code ? ['pnpm test'] : [])];
  if (failed.length) stop(`failed: ${failed.join(', ')}`);
  return 'typecheck, lint, check and the tests passed';
}

/** Words that stand only in the code that may not be in the first load. */
const LAZY = { 'an inner print block': 'print.pageBreak', 'a report model': 'reports:chart.altSeries' };
/** Main's first load, `pnpm bundle:report` on that main alone: measured again at every merge of main
 *  (docs/DECISIONS.md, "TUI10 (25 December 2026, ruled by chain E's session)"). */
const MAIN = { commit: 'ebb138158a', kb: 341.94 };

async function shell() {
  stepId(args[0]);
  const held = git(['merge-base', 'HEAD', 'origin/main']).trim();
  if (!held.startsWith(MAIN.commit)) stop(`the branch holds main ${held.slice(0, 10)}, MAIN is of ${MAIN.commit}: measure that main alone and correct MAIN`);
  const built = await run('pnpm', ['bundle:report'], true);
  if (built.code !== 0) stop(`pnpm bundle:report: exit ${built.code}\n${built.out.slice(-3000)}`);
  const { shellKb, shell: files } = json('apps/client/dist/bundle-report.json');
  if (shellKb > 350) stop(`the first load is ${shellKb} kB, at most 350`);
  if (shellKb > MAIN.kb + 5) stop(`the first load is ${shellKb} kB, at most 5 over the ${MAIN.kb} of main ${MAIN.commit}`);
  for (const [what, word] of Object.entries(LAZY)) {
    const f = files.find(({ file }) => read(`apps/client/dist/${file}`).includes(word));
    if (f) stop(`${what} is in the first load: "${word}" in ${f.file}`);
  }
  return `first load ${shellKb} kB (${MAIN.kb} on main ${MAIN.commit} alone)`;
}

/** S02 to S04, S06a and S06b decide who sees what; S17 and S18 may have to while they repair. */
function rights() {
  const owed = read('autobuild/FABLE_OWED.md');
  const onFable = (file) => /^Reviewed on: .*fable/im.test(read(file));
  for (const id of ['TUI10S02', 'TUI10S03', 'TUI10S04', 'TUI10S06a', 'TUI10S06b']) {
    if (!onFable(reportOf(id, true)) && !owed.includes(id)) stop(`${id}: no review on fable and no line in autobuild/FABLE_OWED.md`);
  }
  for (const id of ['TUI10S17', 'TUI10S18']) {
    if (says(reportOf(id), 'Rights changed: none')) continue;
    if (!onFable(reportOf('TUI10rights', true)) && !owed.includes(id)) stop(`${id} changed a right: no review on fable (TUI10rights.review.md) and no line in autobuild/FABLE_OWED.md`);
  }
  // The last review also reads the merge of main (SPEC, "For the track session only").
  if (!onFable(reportOf('TUI10rights', true)) && !owed.includes('9b112884d4')) stop('the merge 9b112884d4: no review on fable (TUI10rights.review.md) and no line in autobuild/FABLE_OWED.md');
  return 'each change of a right has its review or its owed line';
}

function seeds() {
  for (const c of ['db:setup', 'db:migrate']) {
    const r = spawnSync('pnpm', [c], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
    if (r.status !== 0) stop(`pnpm ${c}: exit ${r.status}\n${`${r.stdout}${r.stderr}`.slice(-3000)}`);
  }
  const once = () => {
    const r = spawnSync('pnpm', ['seed'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
    if (r.status !== 0) stop(`pnpm seed: exit ${r.status}\n${`${r.stdout}${r.stderr}`.slice(-3000)}`);
    return r.stdout;
  };
  const versions = (out) => [...out.matchAll(/^seed: template (\S+) version (\d+)$/gm)].map((m) => `${m[1]} ${m[2]}`);
  const [one, two] = [once(), once()];
  if (!versions(two).length) stop('pnpm seed names no template version');
  if (versions(one).join() !== versions(two).join()) stop(`the second seed made new template versions: ${versions(two).join(', ')}`);
  const made = [...two.matchAll(/^seed: (.+) \((\d+) (?:records|items) made\)$/gm)];
  if (made.length < 3) stop('pnpm seed does not say how many records it made');
  const more = made.filter((m) => m[2] !== '0');
  if (more.length) stop(`the second seed made records: ${more.map((m) => m[0]).join('; ')}`);
  return `the second run changed nothing (${versions(two).join(', ')})`;
}
async function shoot() {
  const r = await run('pnpm', ['exec', 'tsx', join(dirname(self), 'tui10-shoot.ts').slice(root.length + 1), ...args], false);
  if (r.code !== 0) stop('a picture could not be taken');
  return 'done';
}
function shots() {
  const dir = 'autobuild/reports/TUI10-screens';
  if (!existsSync(at(dir))) stop(`${dir} is missing`);
  const files = readdirSync(at(dir)).filter((f) => /\.(png|jpe?g|webp)$/.test(f));
  const missing = SHOTS.flatMap((n) => [`${n}-desktop`, `${n}-phone`]).filter(
    (n) => !files.some((f) => f.replace(/\.[a-z]+$/, '') === n),
  );
  if (missing.length) stop(`missing: ${missing.join(', ')}`);
  let sum = 0;
  for (const f of files) {
    const { size } = statSync(at(`${dir}/${f}`));
    if (size < 3000) stop(`${f} is nearly empty`);
    if (size > 200_000) stop(`${f} is over 200 kB`);
    sum += size;
  }
  if (sum > 5_000_000) stop('the pictures are over 5 MB together');
  return `${files.length} pictures, ${Math.round(sum / 1000)} kB`;
}

const commands = {
  start, inner, wait, verified, lines, beside, shell, suite, fresh, k1, floors, journeys, seeds, rights,
  shoot, shots,
};
if (!commands[cmd]) stop(`usage: ${Object.keys(commands).filter((c) => c !== 'inner').join(' | ')}`);
console.log(`tui10-checks ${cmd}: ${await commands[cmd]()}`);
