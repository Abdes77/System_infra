// The rules of a suite of track TPO1 that runs in parts (tpo1-verify.mjs, tpo1-e2e.mjs), one part after another:
// 1. A red part makes the whole run red. Nothing of a red run counts again: repair, then all parts anew. On the same
//    files a second whole run starts only with --again "<why>", once, for a red test the step cannot touch.
// 2. Only a run that was cut off (time limit, restart, signal) goes on, with the parts that are missing. A part
//    cut off with a failure in its log is red.
// 3. All parts of a run have the same files, the same installed packages and the same Node; with `commit` one
//    commit and a clean tree too.
// 4. Every start of a part has its own log and exit code below .tmp/tpo1-parts/. Nothing is overwritten.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = join('.tmp', 'tpo1-parts');
/** What a gate writes itself while it runs: its report, its state. */
const OWN = [/^autobuild\/reports\//, /^autobuild\/state\.json$/];
/** Readings that later checks of the same gate write: a green run still holds, a new part does not start. */
const READINGS = [/^autobuild\/kpi\.json$/, /^docs\/acceptance\/suites\.json$/];
/** Exit codes of a process that was ended by a signal (128: `verify` of a phase that was). */
const CUT = [null, 128, 129, 130, 137, 143];

const sha = (x) => createHash('sha256').update(x).digest('hex').slice(0, 16);

function git(...args) {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}

/** Of autobuild/ only what a test reads: reports, plans and states change while a suite runs. */
const counts = (file) => !file.startsWith('autobuild/') || /^autobuild\/(specs\/|[^/]+\.mjs$)/.test(file);

/** Every file git knows or would take, by content. */
function treeFiles() {
  const hash = createHash('sha256');
  const listed = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0');
  for (const file of [...new Set(listed)].filter((f) => f && counts(f)).sort()) {
    const at = lstatSync(file, { throwIfNoEntry: false });
    if (!at || at.isDirectory()) continue;
    hash.update(`${file}\0${at.mode & 0o111 ? 'x' : '-'}\0`);
    hash.update(sha(at.isSymbolicLink() ? readlinkSync(file) : readFileSync(file)));
  }
  return hash.digest('hex').slice(0, 16);
}

/** The same of a commit. */
const commitFiles = () =>
  sha(git('ls-tree', '-r', '-z', 'HEAD').split('\0').filter((line) => line && counts(line.slice(line.indexOf('\t') + 1))).join('\0'));

/** What is installed: pnpm's own record of it, without the day it last tidied up, and the version of Node. */
function packages() {
  const lock = readFileSync('node_modules/.pnpm/lock.yaml');
  const modules = readFileSync('node_modules/.modules.yaml', 'utf8').replace(/^\s*"?prunedAt"?:.*$/m, '');
  return sha(`${process.version}\0${process.arch}\0${sha(lock)}\0${sha(modules)}`);
}

function stateNow(byCommit) {
  const state = { files: byCommit ? commitFiles() : treeFiles(), packages: packages(), commit: git('rev-parse', 'HEAD').trim(), dirty: [] };
  if (byCommit)
    state.dirty = git('status', '--porcelain', '-z', '--untracked-files=all', '--no-renames')
      .split('\0')
      .filter(Boolean)
      .map((line) => line.slice(3))
      .filter((file) => !OWN.some((own) => own.test(file)));
  return state;
}

/** Other test runs of this repository: a suite needs the machine and the database to itself. */
function others() {
  const here = process.cwd();
  const found = [];
  for (const pid of readdirSync('/proc').filter((p) => /^\d+$/.test(p) && Number(p) !== process.pid)) {
    try {
      const words = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      const run = words.some((w) => /(^|\/)(tpo1-(verify|e2e)|verify|vitest)\.mjs$/.test(w) || /@?playwright\/(test\/)?cli\.js$/.test(w));
      if (/(^|\/)node$/.test(words[0]) && run && readlinkSync(`/proc/${pid}/cwd`).startsWith(here))
        found.push(`${pid}: ${words.slice(0, 5).join(' ')}`);
    } catch {
      // Gone meanwhile.
    }
  }
  return found;
}

const plain = (log) => (existsSync(log) ? readFileSync(log, 'utf8').replace(/\u001b\[[0-9;]*m/g, '') : '');

/**
 * `suite`: the name of the suite; `step`: whose run it is. `parts`: `{ id, command, args, first }`, where a red part
 * with `first` ends the run before the parts without it. `judge(id, text, seconds)`: problems and numbers of a part
 * that ended with 0. `failure`: matches a failure in the log of a part that was cut off. `whole(done)`: problems of all
 * parts together. `line(run, sum)`: the line for the report.
 */
export async function runParts({ suite, step, parts, again, byCommit, judge, failure, whole = () => [], line }) {
  const folder = join(BASE, suite, step);
  const RUNS = join(folder, 'runs.json');
  mkdirSync(folder, { recursive: true });
  const stop = (code, text) => {
    console.log(`\n${text}`);
    process.exit(code);
  };

  const running = others();
  if (running.length > 0)
    stop(3, `Not started: another test run is going on here. Wait for it, or end it if it is yours and was left behind:\n${running.join('\n')}`);
  const LOCK = join(BASE, 'pid');
  // Left by a run that was killed: its number is free, or another program has it since a restart.
  if (existsSync(LOCK) && !/tpo1-(verify|e2e)\.mjs/.test(plain(`/proc/${plain(LOCK)}/cmdline`))) rmSync(LOCK);
  try {
    writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
  } catch {
    stop(3, `Not started: process ${plain(LOCK)} started in the same moment.`);
  }
  process.on('exit', () => rmSync(LOCK, { force: true }));

  const runs = existsSync(RUNS) ? JSON.parse(readFileSync(RUNS, 'utf8')) : [];
  const save = () => {
    writeFileSync(`${RUNS}.new`, `${JSON.stringify(runs, null, 1)}\n`);
    renameSync(`${RUNS}.new`, RUNS);
  };
  const redOf = (run) => run.tries.filter((t) => t.state === 'red').map((t) => t.part);
  const told = (run) => `run ${run.run}: ${run.state}${run.why ? ` (${run.why})` : ''}${run.again ? `, started again: ${run.again}` : ''}`;
  const cutOrRed = (log) => (failure.test(plain(log)) ? 'red' : 'cut off');

  // What the last start left behind.
  let run = runs.at(-1);
  for (const t of run?.tries ?? []) if (t.state === 'running') Object.assign(t, { state: cutOrRed(t.log), code: null });
  if (run?.state === 'open' && redOf(run).length > 0) Object.assign(run, { state: 'red', why: redOf(run).join(', ') });
  save();

  const now = stateNow(byCommit);
  const same = (r) => r.files === now.files && r.packages === now.packages;
  const report = (r) => {
    const done = parts.map((p) => r.tries.findLast((t) => t.part === p.id && t.state === 'green'));
    const sum = (key) => done.reduce((n, t) => n + (t[key] ?? 0), 0);
    console.log(`\nRuns of ${suite} for ${step}:\n${runs.map(told).join('\n')}`);
    stop(0, line(r, sum));
  };

  const foreign = now.dirty.filter((file) => !READINGS.some((r) => r.test(file)));
  if (foreign.length > 0) stop(1, `Not started: the tree is not clean:\n${foreign.join('\n')}`);
  if (run?.state === 'green' && same(run)) report(run);
  if (now.dirty.length > 0) stop(1, `Not started: readings of this gate are not committed, and parts are missing:\n${now.dirty.join('\n')}`);

  if (run?.state === 'open' && !(same(run) && (!byCommit || run.commit === now.commit)))
    Object.assign(run, { state: 'given up', why: !same(run) ? (run.files === now.files ? 'other packages' : 'other files') : 'another commit' });
  if (run?.state !== 'open') {
    const red = runs.filter((r) => r.state === 'red' && same(r));
    if (red.length > 1) {
      save();
      stop(1, `Not started: red twice on exactly these files. Repair it.\n${red.map(told).join('\n')}`);
    }
    if (red.length === 1 && !again) {
      save();
      stop(1, `Not started: red on exactly these files. Repair it; or, for a test this step cannot touch, name it in the report and start the whole run again, once, with --again "<test file>: <why>".\n${told(red[0])}`);
    }
    run = { run: runs.length + 1, state: 'open', ...now, node: process.version, started: new Date().toISOString(), again: red.length === 1 ? again : null, tries: [] };
    delete run.dirty;
    runs.push(run);
  }
  save();
  console.log(`${suite} for ${step}, run ${run.run}: files ${run.files}, packages ${run.packages}, Node ${run.node}, commit ${now.commit}`);

  let child = null;
  let ended = false;
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'])
    process.on(signal, () => {
      ended = true;
      // The part ends its own processes; its end is noted below as cut off.
      if (child) child.kill('SIGTERM');
      else process.exit(143);
    });

  for (const part of parts) {
    if (run.tries.some((t) => t.part === part.id && t.state !== 'cut off')) continue;
    if (!part.first && parts.some((p) => p.first && redOf(run).includes(p.id))) break;
    const nth = run.tries.filter((t) => t.part === part.id).length + 1;
    const dir = join(folder, `run-${run.run}`);
    mkdirSync(dir, { recursive: true });
    const log = join(dir, `${part.id}${nth > 1 ? `.${nth}` : ''}.log`);
    const attempt = { part: part.id, state: 'running', code: null, log, started: new Date().toISOString() };
    run.tries.push(attempt);
    save();
    console.log(`\n${part.id}: started, log ${log}`);
    const start = Date.now();
    // The log is the child's own: it is whole also when this process is killed.
    const fd = openSync(log, 'wx');
    const code = await new Promise((resolve) => {
      child = spawn(part.command, part.args, { stdio: ['ignore', fd, fd] });
      child.on('error', () => resolve(127));
      child.on('close', (c) => resolve(c));
    });
    child = null;
    closeSync(fd);
    attempt.code = code;
    attempt.seconds = Math.round((Date.now() - start) / 1000);
    if (code === 0) {
      const { problems, ...numbers } = judge(part.id, plain(log), attempt.seconds);
      Object.assign(attempt, numbers, { state: problems.length > 0 ? 'red' : 'green' });
      if (problems.length > 0) attempt.why = problems.join('; ');
    } else attempt.state = ended || CUT.includes(code) ? cutOrRed(log) : 'red';
    save();
    console.log(`${part.id}: ${attempt.state}, exit ${code}, ${attempt.seconds} s${attempt.why ? `: ${attempt.why}` : ''}`);
    if (attempt.state === 'red') console.log(plain(log).trimEnd().split('\n').slice(-40).join('\n'));
    const after = stateNow(byCommit);
    if (!same(after) || after.dirty.length > 0 || (byCommit && after.commit !== run.commit)) {
      Object.assign(run, redOf(run).length > 0 ? { state: 'red', why: redOf(run).join(', ') } : { state: 'given up', why: `changed during ${part.id}` });
      save();
      stop(1, `Files, packages or the commit changed while ${part.id} ran: nothing of run ${run.run} counts.`);
    }
    if (ended || attempt.state === 'cut off') {
      if (redOf(run).length > 0) Object.assign(run, { state: 'red', why: redOf(run).join(', ') });
      save();
      stop(143, run.state === 'red' ? `RED: ${run.why}` : `Cut off in ${part.id}. The same command goes on with what is missing.`);
    }
  }

  const problems = redOf(run).length > 0 ? redOf(run) : whole(parts.map((p) => run.tries.findLast((t) => t.part === p.id && t.state === 'green')));
  if (problems.length > 0) {
    Object.assign(run, { state: 'red', why: problems.join(', '), ended: new Date().toISOString() });
    save();
    for (const t of run.tries.filter((x) => x.state === 'red')) console.log(`- ${t.part}: exit ${t.code}${t.why ? `, ${t.why}` : ''}, log ${t.log}`);
    stop(1, `RED: ${run.why}. Nothing of run ${run.run} counts again.`);
  }
  Object.assign(run, { state: 'green', ended: new Date().toISOString() });
  save();
  report(run);
}

/** The arguments of both scripts: `<TPO1Sxx> [--commit] [--again "<why>"]`. */
export function argumentsOf(argv, script) {
  const [step, ...rest] = argv;
  let again = null;
  let byCommit = false;
  let good = /^TPO1S[0-9a-z]+(\.review)?$/.test(step ?? '') && existsSync('tools/verify.mjs') && existsSync('node_modules/.modules.yaml');
  while (rest.length > 0) {
    const word = rest.shift();
    if (word === '--commit') byCommit = true;
    else if (word === '--again' && (rest[0] ?? '').trim().length >= 10) again = rest.shift().trim();
    else good = false;
  }
  if (!good) {
    console.error(`usage, in the root of the repository with its packages installed:\n  node autobuild/steps/${script} <TPO1Sxx> [--commit] [--again "<test file>: <why>"]`);
    process.exit(2);
  }
  return { step, again, byCommit };
}

/** Into how many parts GitHub cuts a suite, read from its workflow. */
export function shardsOf(command) {
  const n = Number(command.exec(readFileSync('.github/workflows/ci.yml', 'utf8'))?.[1]);
  if (!(n > 0)) throw new Error('no shards found in .github/workflows/ci.yml');
  return n;
}
