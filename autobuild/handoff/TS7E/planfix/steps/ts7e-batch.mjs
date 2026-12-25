// One full `pnpm verify` for a batch of up to four steps of track TS7E (ORCHESTRATOR_NOTES.md,
// "Batches"). Builders do not edit files under autobuild/ (autobuild/RULES.md, builder rule 11):
// `prove` writes the one line into the reports of the batch, nothing else does.
//
//   node autobuild/steps/ts7e-batch.mjs run <X>        starts the full verify of batch X in the background;
//                                                      refuses while another test run or measure is running
//   node autobuild/steps/ts7e-batch.mjs wait <X> [s]   waits for its end, at most s seconds (540), and says
//                                                      how it ended; exit 3 while it is still running
//   node autobuild/steps/ts7e-batch.mjs repaired <X>   the product, test and tool files changed since the last
//                                                      commit, and the hash of the tree a review must name
//   node autobuild/steps/ts7e-batch.mjs prove <X>      after a run with exit 0: writes its line into the report
//                                                      of every step of the batch
//   node autobuild/steps/ts7e-batch.mjs check <X>      the gate of the batch's last step
//
// A run lies in .tmp/ts7e-batch/<X>/: verify.log, exit (the exit code), vitest.json (a copy: every
// `tools/verify.mjs --only` empties .tmp/verify), run.json, and runs.jsonl with every run made.
import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BATCHES = {
  B: ['TS7ES02a', 'TS7ES02b', 'TS7ES02c', 'TS7ES03a'],
  C: ['TS7ES03b', 'TS7ES03c', 'TS7ES04', 'TS7ES05'],
  D: ['TS7ES06a', 'TS7ES06b', 'TS7ES07a', 'TS7ES07b'],
  E: ['TS7ES07c', 'TS7ES08a', 'TS7ES08b', 'TS7ES08c'],
  F: ['TS7ES09', 'TS7ES10a', 'TS7ES10b', 'TS7ES11'],
};
/** A whole run has 2,435 test files on 25 December 2026; fewer than this is not the whole. */
const MIN_FILES = 2_300;

const self = fileURLToPath(import.meta.url);
const root = resolve(self, '../../..');
const [cmd, batch, arg] = process.argv.slice(2);
const steps = BATCHES[batch];
const die = (...lines) => {
  for (const l of lines) console.error(`ts7e-batch ${cmd ?? ''} ${batch ?? ''}: ${l}`);
  process.exit(1);
};
if (!steps) die(`name a batch: ${Object.keys(BATCHES).join(', ')}`);

const dir = join(root, '.tmp/ts7e-batch', batch);
const at = (name) => join(dir, name);
const text = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
const json = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};
const report = (id) => join(root, 'autobuild/reports', `${id}.md`);

function git(args, env = {}) {
  const r = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    maxBuffer: 1 << 28,
  });
  if (r.status !== 0) die(`git ${args[0]} failed: ${r.stderr}`);
  return r.stdout.trim();
}

/**
 * The hash of what a full verify proves: every file but the records (autobuild/, docs/ without the
 * frozen contracts), which the gate checks itself. Of the working tree, or of a commit.
 */
function tree(commit = null) {
  const tmp = mkdtempSync(join(tmpdir(), 'ts7e-tree-'));
  const env = { GIT_INDEX_FILE: join(tmp, 'index') };
  try {
    if (commit) git(['read-tree', commit], env);
    else {
      copyFileSync(resolve(root, git(['rev-parse', '--git-path', 'index'])), env.GIT_INDEX_FILE);
      git(['add', '-A', '--', '.'], env);
    }
    const records = git(['ls-files', '-z', '--', 'autobuild', 'docs'], env)
      .split('\0')
      .filter((f) => f && !f.startsWith('docs/contracts/'));
    const r = spawnSync('git', ['update-index', '--force-remove', '-z', '--stdin'], {
      cwd: root,
      input: records.join('\0'),
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
    if (r.status !== 0) die(`git update-index failed: ${r.stderr}`);
    return git(['write-tree'], env);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
const changed = (now) =>
  git(['diff-tree', '-r', '--name-only', tree('HEAD'), now]).split('\n').filter(Boolean);

/** Why the last run proves nothing, or an empty list; `run` is its record. */
function judge() {
  const run = json(at('run.json'));
  if (!run) return { bad: ['there is no finished run (.tmp/ts7e-batch)'] };
  const bad = [];
  const v = json(at('vitest.json'));
  if (run.exit !== 0 || text(at('exit'))?.trim() !== '0') bad.push(`the run ended with exit ${run.exit}`);
  if (!v) bad.push('the run left no vitest report');
  else {
    if (v.success !== true) bad.push('its vitest report does not say success');
    if (v.numFailedTests !== 0 || v.numFailedTestSuites !== 0) {
      bad.push(`${v.numFailedTests} tests and ${v.numFailedTestSuites} suites failed`);
    }
    if (v.numPassedTests !== run.passed) bad.push('its vitest report is of another run');
    if ((v.testResults ?? []).length < MIN_FILES) {
      bad.push(`only ${(v.testResults ?? []).length} test files ran: not the whole suite`);
    }
  }
  if (run.tree !== run.treeAfter) bad.push('files changed while it ran');
  return { bad, run };
}
const lineOf = (run) => `Verify: exit 0 (batch ${batch}, ${run.sha}, ${run.passed} passed)`;
const OWED = `Full verify: owed by batch ${batch}`;

/** The step of the plan whose gate calls `check` for this batch: it has another id after a replan. */
function lastStep() {
  const plan = json(join(root, 'autobuild/plan.json'));
  const mine = (plan?.steps ?? []).filter((s) =>
    (s.checks ?? []).some((c) => String(c.cmd ?? c).includes(`ts7e-batch.mjs check ${batch}`)),
  );
  return mine.at(-1)?.id ?? `TS7ESV${batch}`;
}

const commands = {
  run() {
    if (existsSync(at('running')) && alive(text(at('running')))) die('a run of this batch is going on');
    const ps = spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' }).stdout;
    const heavy = ps
      .split('\n')
      .filter((l) => /\bvitest\b|tools\/verify\.mjs|\bplaywright test\b|tools\/kpi\/|tools\/accept\/run/.test(l))
      .filter((l) => !/\b(ps|grep|tail|less) /.test(l) && !l.includes('ts7e-batch.mjs'));
    if (heavy.length) die('nothing heavy may run beside it, and this does:', ...heavy.map((l) => l.trim().slice(0, 160)));
    mkdirSync(dir, { recursive: true });
    for (const f of ['exit', 'run.json', 'vitest.json', 'verify.log', 'running']) rmSync(at(f), { force: true });
    const fd = openSync(at('verify.log'), 'a');
    const child = spawn(process.execPath, [self, '_run', batch], {
      cwd: root,
      detached: true,
      stdio: ['ignore', fd, fd],
    });
    writeFileSync(at('running'), String(child.pid));
    child.unref();
    console.log(`started; log ${at('verify.log')}. Now: node autobuild/steps/ts7e-batch.mjs wait ${batch}`);
  },
  _run() {
    // The report of an earlier run must never stand for this one.
    rmSync(join(root, '.tmp/verify/vitest.json'), { force: true });
    const before = tree();
    const started = new Date();
    const child = spawn('pnpm', ['verify'], { cwd: root, stdio: 'inherit' });
    let ended = false;
    const done = (code) => {
      if (ended) return;
      ended = true;
      const from = join(root, '.tmp/verify/vitest.json');
      if (existsSync(from)) copyFileSync(from, at('vitest.json'));
      const v = json(at('vitest.json'));
      const run = {
        batch,
        sha: git(['rev-parse', '--short=10', 'HEAD']),
        tree: before,
        treeAfter: tree(),
        started: started.toISOString(),
        seconds: Math.round((Date.now() - started) / 1000),
        exit: code ?? 1,
        passed: v?.numPassedTests ?? 0,
        failed: v?.numFailedTests ?? null,
        failedTests: (v?.testResults ?? []).flatMap((f) => {
          const red = (f.assertionResults ?? []).filter((a) => a.status === 'failed');
          const name = f.name.replace(`${root}/`, '');
          if (red.length) return red.map((a) => `${name}: ${a.fullName}`);
          return f.status === 'failed' ? [`${name}: the file did not run`] : [];
        }),
      };
      writeFileSync(at('exit'), `${run.exit}\n`);
      appendFileSync(at('runs.jsonl'), `${JSON.stringify(run)}\n`);
      writeFileSync(at('run.json'), `${JSON.stringify(run, null, 2)}\n`);
      rmSync(at('running'), { force: true });
    };
    child.on('error', () => done(127));
    child.on('close', done);
  },
  async wait() {
    const until = Date.now() + (Number(arg) || 540) * 1000;
    while (!existsSync(at('run.json'))) {
      if (!alive(text(at('running')))) {
        await new Promise((r) => setTimeout(r, 1000));
        if (existsSync(at('run.json'))) break;
        die('no run is going on, and none has ended: it was stopped, start it again');
      }
      if (Date.now() > until) {
        console.log('still running');
        process.exit(3);
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    const { bad, run } = judge();
    console.log(`exit ${run.exit} after ${run.seconds} s, ${run.passed} passed, ${run.failed} failed`);
    for (const t of run.failedTests) console.log(`  ${t}`);
    for (const b of bad) console.log(`  proves nothing: ${b}`);
  },
  repaired() {
    const now = tree();
    console.log(`Tree: ${now}`);
    const files = changed(now);
    console.log(files.length ? files.join('\n') : 'none');
  },
  prove() {
    const { bad, run } = judge();
    if (bad.length) die(...bad);
    if (tree() !== run.tree) die('files changed since the run: it proves another tree');
    const texts = steps.map((id) => [id, text(report(id))]);
    const missing = texts.filter(([, t]) => !/^STATUS: DONE$/m.test(t ?? '')).map(([id]) => id);
    if (missing.length) die(`no report with STATUS: DONE: ${missing.join(', ')}`);
    for (const [id, t] of texts) {
      const lines = t.split('\n').filter((l) => !l.startsWith('Verify:'));
      const i = lines.indexOf(OWED);
      if (i < 0) lines.push('', lineOf(run));
      else lines.splice(i, 1, lineOf(run));
      writeFileSync(report(id), `${lines.join('\n').trimEnd()}\n`);
      console.log(`${id}: ${lineOf(run)}`);
    }
  },
  check() {
    const { bad, run } = judge();
    if (!run) die(...bad);
    const now = tree();
    if (now !== run.tree) bad.push('the tree is not the one the run proved');
    const state = json(join(root, 'autobuild/state.json'));
    const last = lastStep();
    for (const id of steps) {
      if (state?.steps?.[id]?.status !== 'done') bad.push(`${id} is not done`);
    }
    for (const id of [...steps, last]) {
      const lines = (text(report(id)) ?? '').split('\n');
      const said = lines.filter((l) => l.startsWith('Verify:'));
      if (said.length !== 1 || said[0] !== lineOf(run)) bad.push(`${id}: its report must have one line "${lineOf(run)}"`);
      if (lines.some((l) => l.startsWith('Full verify: owed'))) bad.push(`${id}: its report still says "owed"`);
    }
    const files = changed(now);
    const own = text(report(last)) ?? '';
    const runs = (text(at('runs.jsonl')) ?? '').split('\n').filter(Boolean).length;
    if (!own.split('\n').includes(`Runs: ${runs}`)) bad.push(`${last}: its report must have the line "Runs: ${runs}"`);
    if (own.split('\n').includes('Repaired: none') !== (files.length === 0)) {
      bad.push(`${last}: "Repaired: none" stands there when, and only when, no file changed (${files.length} did)`);
    }
    if (files.length) {
      const rev = (text(join(root, 'autobuild/reports', `${last}.review.md`)) ?? '').split('\n');
      if (rev[0] !== 'REVIEW: PASS' || !rev.includes(`Tree: ${now}`)) {
        bad.push(
          `it repaired code, so autobuild/reports/${last}.review.md must begin with "REVIEW: PASS" and have the line "Tree: ${now}" (ORCHESTRATOR_NOTES.md, "Batches"): ${files.slice(0, 8).join(', ')}`,
        );
      }
    }
    if (bad.length) die(...bad);
    console.log(`batch ${batch} proven: ${lineOf(run)}, ${run.seconds} s`);
  },
};

function alive(pid) {
  try {
    process.kill(Number(pid) || die('no run is going on'), 0);
    return true;
  } catch {
    return false;
  }
}

if (!commands[cmd]) die('commands: run, wait, repaired, prove, check');
await commands[cmd]();
