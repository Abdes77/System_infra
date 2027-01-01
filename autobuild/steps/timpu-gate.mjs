// Checks of track TIMPU, written by the planning agent, after the one of TIMPS1. Nobody edits this
// file during the build (autobuild/RULES.md, builder rule 11); every step of the plan protects it.
// Run as `node autobuild/steps/timpu-gate.mjs <command>`: exits 1 with one line per problem, else 0.
//
// The run of a step (TIMPU-common.md, "Your full run", "For the session"). The step's check in plan.json says
// which one it is, nobody else: `verify <id>` the whole `pnpm verify`; `verify <id> packages` every test of the
// packages changed since the step began, of all that depend on them and of packages/server (`runNeeded`), and the
// test files elsewhere that reach into these (`reaching`).
//   start <id>       the builder's last act: starts `run <id>` on its own and comes back at once
//   run <id>         prunes the local test database, makes the run and writes, itself,
//                    .tmp/timpu-verify-<id>.run.json (exit, seconds, start, tenants, what it took, code it ran on)
//                    and a copy of vitest's report, .tmp/timpu-verify-<id>.json
//   wait <id>        the session's one wait: ends when the run ended or is gone; makes the run again when
//                    the code is not the one it ran on (a reviewer repaired something)
//   again <id>       after a run that is red only in files this track did not touch: those alone, then one run more
//   verify <id> [packages]   the gate's reading of those files: green, complete, of this step, of the code as it is now
//   scope <id> [path...]     prints what the step's run takes, now or if only these paths were changed; judges nothing
//   added <id> [all] what the new test files cost that run: of the step, or of the whole track; each must be in it
//
//   prune            tools/db/prune-test-tenants.mjs --all, vacuum analyze, tenants before and after
//   phases           `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, side by side
//   tests <path>...  runs vitest on them; a path that is no file, no folder and no beginning of a test file's
//                    name fails, and so does one of which no test passed
//   report <id> <label>...   the report holds a line starting with each label
//   outside          no production code reaches the parsers: types of @erp/intake-docs only, but for the joint of
//                    TIMPUS10 and TIMPUR's adapters once drawCuts is there; the process and processRunner never
//   fences           what no step of this track may touch or make
//   cases <n>...     isolation/intake-documents.test.ts passes, with a passing test "TIMPU case <n>:" for each n
//   timps            track TIMPS is in the tree (its preview procedures)
//   timpur           track TIMPUR is in the tree (drawCuts, and the runner of the outside reader)
//   owed <id>...     autobuild/FABLE_OWED.md has a line of this track for each step
//   deleted          the branch deletes no file of main
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const bad = [];
const at = (rel) => join(root, rel);
const read = (rel) => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8') : '');
const run = (file, args, opts = {}) =>
  spawnSync(file, args, { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...opts });
const git = (...args) => {
  const r = run('git', args);
  if (r.status !== 0) bad.push(`git ${args.join(' ')} failed: ${(r.stderr ?? '').trim()}`);
  return (r.stdout ?? '').trim();
};
const lines = (text) => text.split('\n').filter(Boolean);
const nameOf = (file) => String(file).replaceAll('\\', '/').replace(`${root}/`, '');

const SUITE = 'packages/server/test/isolation/intake-documents.test.ts';
const CODE = ['packages', 'tools', 'templates', 'apps', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vitest.config.ts', 'turbo.json', 'biome.json', '.dependency-cruiser.cjs'];
const SELF = fileURLToPath(import.meta.url);
const json = (rel) => {
  try {
    return JSON.parse(read(rel));
  } catch {
    return null;
  }
};
const current = () => json('autobuild/state.json')?.current ?? {};
const copyOf = (id) => `.tmp/timpu-verify-${id}.json`;
const runOf = (id) => `.tmp/timpu-verify-${id}.run.json`;
const logOf = (id) => `.tmp/timpu-verify-${id}.log`;
const note = (id, what) => writeFileSync(at(runOf(id)), `${JSON.stringify(what, null, 1)}\n`);
const hashOf = (rel) => createHash('sha256').update(readFileSync(at(rel))).digest('hex');
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return !/^\d+ \(.*\) Z /.test(existsSync(`/proc/${pid}/stat`) ? readFileSync(`/proc/${pid}/stat`, 'utf8') : '');
  } catch {
    return false;
  }
};

/** What the code is, committed or not: the ids git gives to the content of `CODE`. */
function codeNow() {
  mkdirSync(at('.tmp'), { recursive: true });
  const index = at(`.tmp/timpu-index-${process.pid}`);
  copyFileSync(resolve(root, git('rev-parse', '--git-path', 'index')), index);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const own = (...args) => {
    const r = run('git', args, { env });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  try {
    own('add', '-A', '--', ...CODE.filter((path) => existsSync(at(path))));
    return createHash('sha256').update(own('ls-tree', own('write-tree'), '--', ...CODE)).digest('hex');
  } finally {
    rmSync(index, { force: true });
  }
}

async function prune() {
  // On a fresh machine the test database is not there yet.
  const ready = run('node', ['tools/db/ensure.mjs']);
  if (ready.status !== 0) throw new Error(`tools/db/ensure.mjs exited ${ready.status}: ${ready.stdout}${ready.stderr}`);
  const { psql } = await import(join(root, 'tools/db/lib.mjs'));
  // The tests make the tables: a database no test ran on has nothing to prune.
  if (psql("select to_regclass('platform.tenants') is null", { db: 'erp_test' }) === 't') {
    console.log('Tenants: 0 before, 0 after');
    return { before: 0, after: 0, exit: 0, said: '' };
  }
  const count = () => Number(psql('select count(*) from platform.tenants', { db: 'erp_test' }));
  const before = count();
  const r = run('pnpm', ['exec', 'tsx', 'tools/db/prune-test-tenants.mjs', '--all']);
  psql('vacuum analyze', { db: 'erp_test' });
  const pruned = { before, after: count(), exit: r.status, said: r.status === 0 ? '' : `${r.stdout}${r.stderr}`.trim().slice(-600) };
  console.log(`Tenants: ${pruned.before} before, ${pruned.after} after${pruned.exit === 0 ? '' : ` (prune exited ${pruned.exit}: ${pruned.said})`}`);
  return pruned;
}

/** `whole` or `packages`, as the step's check in the plan says; undefined when it has no such check. */
function kindOf(id) {
  for (const check of json('autobuild/plan.json')?.steps?.find((one) => one.id === id)?.checks ?? []) {
    const [, of, word] = /timpu-gate\.mjs verify (\S+)(?: (\S+))?$/.exec(check.cmd ?? check) ?? [];
    if (of === id) return word ?? 'whole';
  }
}

const isTest = (file) => /\.test\.tsx?$/.test(file) && !/\.(slow|replica)\.test\./.test(file) && existsSync(at(file));
const holdsTests = (dir) => lines(git('ls-files', '--cached', '--others', '--exclude-standard', '--', dir)).some(isTest);

/** What was changed since the step began: committed, uncommitted and untracked. */
function changedIn(id) {
  const { id: now, base } = current();
  if (now !== id || !base) bad.push(`${id} is not the step underway, so nothing says since when to look for changes`);
  else if (run('git', ['merge-base', '--is-ancestor', base, 'HEAD']).status !== 0) bad.push(`${base}, where ${id} began, is not in this branch`);
  else return [...lines(git('diff', '--name-only', '--no-renames', base)), ...lines(git('ls-files', '--others', '--exclude-standard'))];
  return null;
}

// No package's code. The tests that name a changed one of `READ` are in the run (`reaching`); the rest no test
// reads. Any other path outside of a package makes the run a whole one.
const ASIDE = /^(docs|autobuild|e2e|\.github|\.claude)\/|^[^/]+\.md$|^playwright\.[\w.-]*config\.ts$/;
const READ = /^(docs|e2e|\.github|autobuild\/specs)\//;
// Every test starts through them: the set-up of the databases, and what vitest.config.ts imports.
const SHARED = /^tools\/(db\/|test\/[^/]+\.mjs$)/;

/**
 * The test files outside of `dirs` that reach into them, or to one of the documents `read`, by a path or a package's
 * name, themselves or through a helper: no package.json says it (the matrix of packages/permissions, tools/kpi).
 */
function reaching(dirs, read, dirOf) {
  const files = lines(git('ls-files', '--cached', '--others', '--exclude-standard', '--', 'packages', 'apps', 'tools')).filter(
    (f) => /\.[cm]?[jt]sx?$/.test(f) && /^tools\/|\/tests?\/|\.test\./.test(f) && !dirs.some((dir) => f.startsWith(`${dir}/`)) && existsSync(at(f)),
  );
  const bare = (path) => path.replace(/\.[cm]?[jt]sx?$/, '');
  const hits = (path) =>
    /^(packages|apps)$/.test(path) || dirs.some((dir) => path === dir || path.startsWith(`${dir}/`)) || read.some((doc) => path.includes('/') && `${doc}/`.startsWith(`${path}/`));
  const found = new Set();
  const users = new Map();
  for (const file of files) {
    // join(root, 'docs', 'X.md') is read as 'docs/X.md'.
    const text = readFileSync(at(file), 'utf8').replace(/['"],\s*['"]/g, '/');
    const paths = [
      ...[...text.matchAll(/['"`](\.{1,2}\/[^'"`\n]+)/g)].map((m) => posix.join(posix.dirname(file), m[1])),
      ...[...text.matchAll(/['"`/]((?:packages|apps|tools|docs|e2e|\.github|autobuild)(?:\/[\w.@-]+)*)(?=['"`/])/g)].map((m) => m[1]),
      ...[...text.matchAll(/['"`](@[\w-]+\/[\w-]+)/g)].map((m) => dirOf.get(m[1]) ?? ''),
    ];
    if (paths.some(hits)) found.add(file);
    for (const path of paths) users.set(bare(path), [...(users.get(bare(path)) ?? []), file]);
  }
  for (const file of found) for (const user of users.get(bare(file)) ?? []) found.add(user);
  return [...found].filter(isTest).sort();
}

/**
 * What the run of a step has to take: `{ kind: 'whole' }`, or `{ kind: 'packages', dirs, files }`: each package with
 * a change, all that depend on one by their package.json, packages/server, and what else reaches into these
 * (`reaching`). Null when it cannot be told.
 */
function runNeeded(id, kind, changed = kind === 'packages' ? changedIn(id) : []) {
  if (kind === 'whole') return { kind };
  if (kind !== 'packages') bad.push(`no such run: "${kind}"`);
  if (kind !== 'packages' || !changed) return null;
  const dirs = new Set();
  for (const file of changed) {
    if (ASIDE.test(file)) continue;
    const [dir, top] = /^(packages|apps|tools|templates)\/[^/]+(?=\/)/.exec(file) ?? [];
    const known = dir && !SHARED.test(file) && (/^(packages|apps)$/.test(top) ? existsSync(at(`${dir}/package.json`)) : holdsTests(dir));
    if (!known) return { kind: 'whole', because: file };
    dirs.add(dir);
  }
  const all = ['packages', 'apps'].flatMap((top) => readdirSync(at(top)).map((name) => `${top}/${name}`)).filter((dir) => existsSync(at(`${dir}/package.json`)));
  const made = new Map(all.map((dir) => [dir, JSON.parse(read(`${dir}/package.json`))]));
  // A Set is walked through to what is added on the way.
  for (const dir of dirs) {
    const { name } = made.get(dir) ?? {};
    for (const [other, { dependencies, devDependencies, peerDependencies, optionalDependencies }] of made)
      if (name && name in { ...dependencies, ...devDependencies, ...peerDependencies, ...optionalDependencies }) dirs.add(other);
  }
  const scope = [...dirs.add('packages/server')].sort();
  return { kind, dirs: scope, files: reaching(scope, changed.filter((file) => READ.test(file)), new Map([...made].map(([dir, { name }]) => [name, dir]))) };
}
const isSame = (one, other) => one?.kind === other?.kind && String(one?.dirs) === String(other?.dirs) && String(one?.files) === String(other?.files);
const told = ({ kind, dirs, files, because }) =>
  kind === 'whole' ? `the whole pnpm verify${because ? ` (because of ${because})` : ''}` : `all tests of ${dirs.join(', ')}, and ${files?.length} test files elsewhere that reach into them`;
/** A name in vitest's arguments is any part of a path: the slash keeps packages/server-admin out of packages/server. */
const asArgs = ({ dirs, files }) => [...dirs.map((dir) => `${dir}/`), ...files];

/** Every test file vitest itself collects for such a run, so without the slow ones and whatever else is off. */
function collected({ dirs, files: others }) {
  mkdirSync(at('.tmp'), { recursive: true });
  const file = `.tmp/timpu-list-${process.pid}.json`;
  const r = run('pnpm', ['exec', 'vitest', 'list', '--filesOnly', `--json=${file}`, ...asArgs({ dirs, files: others })]);
  const files = [...new Set((json(file) ?? []).map((one) => nameOf(one.file)))];
  rmSync(at(file), { force: true });
  if (r.status !== 0) bad.push(`vitest list exited ${r.status}: ${`${r.stdout}${r.stderr}`.trim().slice(-600)}`);
  for (const dir of dirs) if (!files.some((f) => f.startsWith(`${dir}/`)) && holdsTests(dir)) bad.push(`vitest lists no test file of ${dir}, which holds some`);
  return files;
}

/** The files the report calls failed. */
const redIn = (report) => (report?.testResults ?? []).filter((f) => f.status === 'failed').map((f) => nameOf(f.name));
const isOver = (made) => made?.exit !== undefined;

async function start(id, first) {
  const old = json(runOf(id));
  if (old && !isOver(old) && alive(old.pid)) {
    console.log(`the run of ${id} is already on its way, process ${old.pid}`);
    return;
  }
  const needed = runNeeded(id, kindOf(id) ?? 'whole');
  if (!needed) return;
  mkdirSync(at('.tmp'), { recursive: true });
  for (const file of [copyOf(id), runOf(id)]) rmSync(at(file), { force: true });
  const log = openSync(at(logOf(id)), 'w');
  const child = spawn(process.execPath, [SELF, 'run', id], { cwd: root, detached: true, stdio: ['ignore', log, log] });
  note(id, { id, pid: child.pid, ...(first && { first }) });
  child.unref();
  console.log(`started for ${id}: ${told(needed)}. Process ${child.pid}, log ${logOf(id)}. Change no code and start no test now.`);
}

/** Whether the finished run is of the code as it is now, and took what the step needs now. */
const isOfThisCode = (made, needed) => made.code !== undefined && made.code === made.codeAtEnd && made.code === codeNow() && isSame(made.took, needed);

if (cmd === 'phases') {
  const one = (phase) =>
    new Promise((done) => {
      const child = spawn('node', ['tools/verify.mjs', '--only', phase], { cwd: root });
      let out = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
      child.on('close', (code) => {
        if (code !== 0) bad.push(`--only ${phase} exited ${code}:\n${out.slice(-6000)}`);
        done();
      });
    });
  await Promise.all(['typecheck', 'lint', 'check'].map(one));
} else if (cmd === 'prune') {
  // One left tenant (an open restore) does not stop a reading; the line says so.
  await prune().catch((error) => bad.push(error.message));
} else if (cmd === 'start') {
  await start(rest[0]);
} else if (cmd === 'run') {
  const [id] = rest;
  const made = { ...json(runOf(id)), id, pid: process.pid };
  note(id, made);
  try {
    made.tenants = await prune();
  } catch (error) {
    note(id, { ...made, exit: 1, seconds: 0, failure: error.message });
    throw error;
  }
  made.code = codeNow();
  made.took = runNeeded(id, kindOf(id) ?? 'whole');
  made.startedAt = Date.now();
  if (!made.took) {
    note(id, { ...made, exit: 1, seconds: 0, failure: bad.join('; ') });
    throw new Error(bad.join('; '));
  }
  note(id, made);
  const report = '.tmp/verify/vitest.json';
  mkdirSync(at('.tmp/verify'), { recursive: true });
  rmSync(at(report), { force: true });
  const args =
    made.took.kind === 'whole' ? ['verify'] : ['exec', 'vitest', 'run', ...asArgs(made.took), '--reporter=default', '--reporter=json', `--outputFile.json=${report}`];
  const status = await new Promise((done) => {
    const child = spawn('pnpm', args, { cwd: root, stdio: 'inherit' });
    child.on('error', () => done(127));
    child.on('close', (code) => done(code ?? 1));
  });
  made.seconds = Math.round((Date.now() - made.startedAt) / 1000);
  if (existsSync(at(report))) {
    copyFileSync(at(report), at(copyOf(id)));
    made.copy = hashOf(copyOf(id));
  }
  made.codeAtEnd = codeNow();
  made.exit = status;
  note(id, made);
} else if (cmd === 'wait') {
  const [id] = rest;
  const step = json('autobuild/plan.json')?.steps?.find((one) => one.id === id);
  const kind = kindOf(id);
  if (!step) bad.push(`no step ${id} in autobuild/plan.json`);
  else if (!kind) console.log(`${id} has no run to wait for`);
  else {
    // At most one run is made here. A builder that reports BLOCKED gets none.
    let mayStart = current().phase === 'review' || /^STATUS: DONE/.test(read(`autobuild/reports/${id}.md`));
    for (;;) {
      const made = json(runOf(id));
      if (made && !isOver(made) && alive(made.pid)) await pause(Number(process.env.TIMPU_WAIT_MS ?? 20_000));
      else if (mayStart && !(isOver(made) && isOfThisCode(made, runNeeded(id, kind)))) {
        mayStart = false;
        await start(id);
      } else break;
    }
    const made = json(runOf(id));
    if (!isOver(made)) bad.push(`the run of ${id} is gone or was never made; its log: ${logOf(id)}`);
    else {
      console.log(`Verify: exit ${made.exit} in ${made.seconds} s`);
      if (made.exit !== 0) {
        const red = redIn(json(copyOf(id)));
        bad.push(made.failure ?? `red: ${red.join(', ') || `no test file, see ${logOf(id)}`}`);
      }
    }
  }
} else if (cmd === 'again') {
  const [id] = rest;
  const made = json(runOf(id));
  const red = redIn(json(copyOf(id)));
  const touched = new Set([
    ...lines(git('diff', '--name-only', 'origin/main...HEAD')),
    ...lines(git('diff', '--name-only', 'HEAD')),
    ...lines(git('ls-files', '--others', '--exclude-standard')),
  ]);
  if (!isOver(made) || made.exit === 0 || red.length === 0) bad.push(`${id} has no finished run that is red in a test`);
  else if (made.first) bad.push(`${id} had its second run already: this is for the next attempt`);
  else if (red.some((f) => touched.has(f))) bad.push(`red in files of this track: ${red.filter((f) => touched.has(f)).join(', ')}`);
  else {
    const alone = run('pnpm', ['exec', 'vitest', 'run', ...red], { stdio: 'inherit' });
    if (alone.status !== 0) bad.push(`red alone as well: ${red.join(', ')}`);
    else await start(id, { red, seconds: made.seconds });
  }
} else if (cmd === 'verify') {
  const [id, kind = 'whole'] = rest;
  const made = json(runOf(id));
  const report = json(copyOf(id));
  if (!made) bad.push(`${runOf(id)} is missing: the builder did not run "timpu-gate.mjs start ${id}"`);
  else if (!isOver(made)) bad.push(`the run of ${id} has not ended: "timpu-gate.mjs wait ${id}" first`);
  else if (!report) bad.push(`${copyOf(id)} is missing or no JSON`);
  else {
    if (made.id !== id) bad.push(`${runOf(id)} is of ${made.id}`);
    if (made.exit !== 0) bad.push(`the run exited ${made.exit}, see ${logOf(id)}`);
    if (made.copy !== hashOf(copyOf(id)) || !(report.startTime >= made.startedAt)) bad.push(`${copyOf(id)} is not the report of that run`);
    if (made.code !== made.codeAtEnd) bad.push('the code changed during the run: run it once more');
    else if (made.code !== codeNow()) bad.push('the code is not the one of the run: run it once more');
    // Of this step also when it changes no code: a run from before the step does not count.
    const since = current().phase === 'build' ? 'HEAD' : current().base;
    if (since && !(made.startedAt >= Number(git('log', '-1', '--format=%ct', since)) * 1000)) bad.push('the run is older than the step');
    if (report.success !== true) bad.push(`${copyOf(id)}: success is not true`);
    const needed = runNeeded(id, kind);
    if (needed && !isSame(made.took, needed)) bad.push(`the run took ${made.took ? told(made.took) : 'nothing it names'}; the step needs ${told(needed)}`);
    if (needed?.kind === 'whole' && !(report.numTotalTests >= 100_000)) bad.push(`${copyOf(id)}: only ${report.numTotalTests} tests, so not a whole run`);
    if (needed?.kind === 'packages') {
      const files = collected(needed);
      const ran = new Set((report.testResults ?? []).filter((f) => f.assertionResults?.length > 0).map((f) => nameOf(f.name)));
      const missing = files.filter((f) => !ran.has(f));
      if (missing.length) bad.push(`${missing.length} of ${files.length} test files are not in ${copyOf(id)}: ${missing.slice(0, 20).join(', ')}`);
      console.log(`Took: ${told(needed)}; ${files.length} test files`);
    }
    for (const f of redIn(report)) bad.push(`failed: ${f}`);
    if (made.first) console.log(`second run; the first was red in ${made.first.red.join(', ')}, green alone`);
    console.log(`Verify: exit ${made.exit} in ${made.seconds} s, ${report.numTotalTests} tests. Tenants: ${made.tenants?.before} before, ${made.tenants?.after} after`);
  }
} else if (cmd === 'scope') {
  const [id, ...paths] = rest;
  const needed = runNeeded(id, kindOf(id) ?? 'whole', paths.length ? paths : undefined);
  if (needed) console.log(`${id}: ${told(needed)}`);
  if (needed?.dirs) console.log(`${collected(needed).length} test files`);
} else if (cmd === 'added') {
  const [id, scope] = rest;
  if (!existsSync(at(copyOf(id)))) bad.push(`${copyOf(id)} is missing`);
  else {
    // In the review the step's work is committed: `base` is the commit it began on.
    const base = scope === 'all' ? 'origin/main...HEAD' : (current().id === id && current().base) || 'HEAD';
    const mine = new Set(
      [
        ...lines(git('diff', '--name-only', '--diff-filter=A', base, '--', 'packages', 'tools')),
        ...lines(git('diff', '--name-only', '--diff-filter=A', 'HEAD', '--', 'packages', 'tools')),
        ...lines(git('ls-files', '--others', '--exclude-standard', '--', 'packages', 'tools')),
      ].filter((f) => /\.test\.tsx?$/.test(f) && !/\.slow\.test\./.test(f)),
    );
    let total = 0;
    const cost = [];
    for (const f of json(copyOf(id))?.testResults ?? []) {
      const name = nameOf(f.name);
      if (!mine.delete(name)) continue;
      const s = Math.max(0, (f.endTime ?? 0) - (f.startTime ?? 0)) / 1000;
      total += s;
      cost.push([s, name]);
    }
    for (const name of mine) bad.push(`${name} is not in ${copyOf(id)}`);
    for (const [s, name] of cost.sort((x, y) => y[0] - x[0])) console.log(`${s.toFixed(1)} s  ${name}`);
    console.log(`Added to verify${scope === 'all' ? ', whole track' : ''}: ${total.toFixed(1)} s`);
  }
} else if (cmd === 'tests') {
  const known = lines(git('ls-files', '--cached', '--others', '--exclude-standard', '--', 'packages', 'tools', 'apps')).filter((f) => /\.test\.tsx?$/.test(f) && existsSync(at(f)));
  // vitest leaves out a path that fits nothing as long as another one fits.
  for (const path of rest) {
    if (/\.tsx?$/.test(path) ? !known.includes(path) : !known.some((f) => f.startsWith(path))) bad.push(`${path}: no such test file`);
    if (/\.slow\.test\./.test(path) && process.env.ERP_SLOW_TESTS !== '1') bad.push(`${path} runs only with ERP_SLOW_TESTS=1`);
  }
  if (rest.length === 0) bad.push('no test file named');
  if (bad.length === 0) {
    mkdirSync(at('.tmp'), { recursive: true });
    const file = '.tmp/timpu-tests.json';
    rmSync(at(file), { force: true });
    const r = run('pnpm', ['exec', 'vitest', 'run', ...rest, '--reporter=default', '--reporter=json', `--outputFile.json=${file}`], { stdio: 'inherit' });
    if (r.status !== 0) bad.push(`vitest exited ${r.status}`);
    const passed = (json(file)?.testResults ?? []).filter((f) => (f.assertionResults ?? []).some((t) => t.status === 'passed')).map((f) => nameOf(f.name));
    for (const path of rest) if (!passed.some((f) => f.startsWith(path))) bad.push(`${path}: no test of it passed`);
  }
} else if (cmd === 'report') {
  const [id, ...labels] = rest;
  const text = `\n${read(`autobuild/reports/${id}.md`)}`;
  for (const label of labels) if (!text.includes(`\n${label}`)) bad.push(`autobuild/reports/${id}.md lacks a line starting "${label}"`);
} else if (cmd === 'outside') {
  // Production code: apps, packages without their tests, and what builds the hosted servers. Not the
  // other programs of tools/, among them TIMPUR's trial (tools/reader-trial/) and the script of its image
  // (tools/reader-*, or a file of tools/build with "reader" in its name). Lines that are only a comment do not count.
  const files = lines(git('ls-files', '--cached', '--others', '--exclude-standard', '--', 'packages', 'apps', 'tools/build')).filter(
    (f) =>
      /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(f) &&
      existsSync(at(f)) &&
      !f.startsWith('packages/intake-docs/') &&
      !/(^|\/)(test|tests|fixtures)\//.test(f) &&
      !/\.test\.[a-z]+$/.test(f) &&
      !/^tools\/build\/.*reader/.test(f),
  );
  // Allowed only when the package's index no longer loads a picture decoder: TIMPUS10's one file, with the
  // two functions, and TIMPUR's own adapters.
  const canDraw = /\bdrawCuts\b/.test(read('packages/intake-docs/src/index.ts'));
  const joint = 'packages/server/src/intake/document-outside.ts';
  const adapters = /^packages\/server\/src\/adapters\/document-(reader|machines)\.ts$/;
  for (const file of files) {
    const text = read(file).replace(/^\s*(\/\/|\/?\*).*$/gm, '');
    if (/\bprocessRunner\b|\bchildRunner\b|intake-docs\/(src\/)?process|['"`][^'"`\n]*process\/host/.test(text))
      bad.push(`${file}: reaches the process that reads documents on the server`);
    if (!text.includes('intake-docs')) continue;
    const mentions = text.match(/['"`][^'"`\n]*intake-docs[^'"`\n]*['"`]/g) ?? [];
    // Every mention in quotes must stand in such a statement, so also no `import()` and no path into the package.
    const typed = text.match(/^\s*(import|export) type\s[^;]*?from\s+['"]@erp\/intake-docs['"]/gm) ?? [];
    const names = adapters.test(file) ? '[^;}]*' : '\\s*(drawCuts|readDocument)(\\s*,\\s*(drawCuts|readDocument))?\\s*,?\\s*';
    const valued = new RegExp(`^\\s*import \\{${names}\\} from\\s+['"]@erp/intake-docs['"]`, 'gm');
    const values = canDraw && (file === joint || adapters.test(file)) ? (text.match(valued) ?? []) : [];
    if (mentions.length !== typed.length + values.length) bad.push(`${file}: names intake-docs other than as a type of @erp/intake-docs: ${mentions.join(' ')}`);
  }
  if (files.length < 1000) bad.push(`only ${files.length} files looked at`);
} else if (cmd === 'fences') {
  // Another track's: the parser package (TIMPU3, TIMPUR), the runner of the outside reader (TIMPUR),
  // the two process checks, the pictures in the model adapter (TIMPU3).
  const fenced = ['packages/intake-docs', 'packages/server/src/adapters/document-reader.ts', 'packages/server/src/adapters/document-machines.ts', 'packages/server/src/adapters/model.ts', 'tools/checks', 'autobuild/UI_DEFERRED.md', 'packages/intake', 'packages/intake-files', 'packages/server/src/intake/sources'];
  for (const l of lines(git('status', '--porcelain', '--', ...fenced))) bad.push(`not this track's to change: ${l.trim()}`);
  for (const l of lines(git('log', '--no-merges', '--extended-regexp', '--grep=^TIMPUS', '--format=%h %s', 'HEAD', '--', ...fenced)))
    bad.push(`a commit of this track changed what is another track's: ${l}`);
  for (const f of readdirSync(at('packages/db/migrations/tenant')))
    if (/^40[5-9]\d_/.test(f) && !/^405\d_intake_documents/.test(f)) bad.push(`migration ${f} is not one of this track's`);
} else if (cmd === 'cases') {
  mkdirSync(at('.tmp'), { recursive: true });
  const file = '.tmp/timpu-cases.json';
  rmSync(at(file), { force: true });
  run('pnpm', ['exec', 'vitest', 'run', SUITE, '--reporter=json', `--outputFile=${file}`]);
  if (!existsSync(at(file))) bad.push(`${SUITE} gave no report`);
  else {
    const report = JSON.parse(read(file));
    const tests = (report.testResults ?? []).flatMap((f) => f.assertionResults ?? []);
    for (const t of tests) if (t.status !== 'passed') bad.push(`${t.status}: ${t.fullName}`);
    if (report.numFailedTestSuites) bad.push(`${SUITE} has a failed suite`);
    for (const n of rest)
      if (!tests.some((t) => t.status === 'passed' && String(t.title).startsWith(`TIMPU case ${n}:`))) bad.push(`no passing test "TIMPU case ${n}:"`);
  }
} else if (cmd === 'timps') {
  if (!/\bpreview\b/.test(read('packages/server/src/procedures/intake/index.ts') + read('packages/server/src/procedures/intake/load.ts')))
    bad.push('track TIMPS is not in the tree: no intake.preview in packages/server/src/procedures/intake. This step waits for it.');
} else if (cmd === 'timpur') {
  if (!/\bdrawCuts\b/.test(read('packages/intake-docs/src/index.ts')) || !existsSync(at('packages/server/src/adapters/document-reader.ts')))
    bad.push('track TIMPUR is not in the tree: no drawCuts in @erp/intake-docs, or no packages/server/src/adapters/document-reader.ts. This step waits for it.');
} else if (cmd === 'owed') {
  const text = lines(read('autobuild/FABLE_OWED.md'));
  for (const id of rest) if (!text.some((l) => l.startsWith(`| TIMPU | ${id} |`))) bad.push(`autobuild/FABLE_OWED.md has no line "| TIMPU | ${id} |"`);
} else if (cmd === 'deleted') {
  for (const l of lines(git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive'))) bad.push(l);
} else bad.push(`unknown command ${cmd}`);

if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}
console.log(`timpu-gate ${cmd}: ok`);
