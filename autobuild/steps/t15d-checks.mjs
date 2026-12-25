// Checks of track T15D, written with the plan (from those of T14N). Each prints what is wrong and exits 1, or one ok line.
//
//   node autobuild/steps/t15d-checks.mjs verify <step id>      waits for other test runs, prunes closed test tenants, runs the full pnpm verify into .tmp/<step id>-verify.log
//   node autobuild/steps/t15d-checks.mjs verified <step id>    that run exited 0 on the source tree as it is now
//   node autobuild/steps/t15d-checks.mjs quick                 typecheck, lint and check of tools/verify.mjs side by side, all three to their end
//   node autobuild/steps/t15d-checks.mjs lines <step id> <line>...   the report holds each line start
//   node autobuild/steps/t15d-checks.mjs record <file> [<step id>]   docs/DECISIONS.md has the step's record line of a frozen file
//   node autobuild/steps/t15d-checks.mjs cases <test file> <prefix>=<least>... [<test file> <prefix>=<least>...]... [--with <path>...]
//                                                              one vitest run: passing cases per file by title, none failed or skipped there; the --with paths pass too
//   node autobuild/steps/t15d-checks.mjs surface               this track's own commits touch nothing they must not
//   node autobuild/steps/t15d-checks.mjs owed <step id>        the track's one row of autobuild/FABLE_OWED.md names each step and commit a Fable review must read
//   node autobuild/steps/t15d-checks.mjs waits <T14F or T14N step>[+review]...   those steps are merged into this branch
//   node autobuild/steps/t15d-checks.mjs titles <step id> <test file>   the step lost no case title and no expect of that file
//   node autobuild/steps/t15d-checks.mjs k1|k2 <step id>         K1 or K2 through accept:run; over its cap only, a complete run, reported as missed
//   node autobuild/steps/t15d-checks.mjs measure <step id> <K3|K6>   the reading against the start, a second one when it is over
//   node autobuild/steps/t15d-checks.mjs acceptance            the fresh readings of the acceptance gate
//   node autobuild/steps/t15d-checks.mjs docs                  the documents of T15DS14
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
const STEP = /^T15DS\d\d[a-z]?$/;
/** The merge of main the track started from. T14F and T14N are not in it; they arrive by a merge (`waits`). */
const START = '73dab2b50f24d368fc45febce0c18db92bf6ea53';
/** The acceptance step, the build step before it and the documents step. */
const ACCEPT = 'T15DS13';
const LAST_BUILD = 'T15DS12';
const STEPS = 14;
/** The steps whose reviews COORDINATION section 13 gives to Fable: guards, tables, registry, store writes, system writes, isolation and permission cases. */
const OWED = ['01', '02', '04', '06', '07', '08', '10'].map((n) => `T15DS${n}`);
/** A reading of the acceptance gate is at most this old. */
const FRESH_MS = 8 * 3600 * 1000;

const bad = [];
const fail = (line) => bad.push(line);
const stop = (line) => {
  console.error(`t15d ${cmd}: ${line}`);
  process.exit(1);
};
const finish = (line) => {
  if (bad.length > 0) stop(`failed:\n${bad.map((b) => `  ${b}`).join('\n')}`);
  console.log(`t15d ${cmd}: ${line}`);
};
const read = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : '');
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const stepArg = (id) => (STEP.test(id ?? '') ? id : stop('usage: <step id> such as T15DS02'));

/**
 * This track's own commits only: T14F, T14N and `main` reach this branch by merges, and what they
 * change is not this track's. So the first-parent commits after START without merges, and the working tree.
 */
const OWN = ['log', '--first-parent', '--no-merges', '--format=', '--no-renames'];
const must = (r) => (r.status === 0 ? r.stdout : stop(`git failed: ${r.stderr}`));
function ownPaths() {
  const listed = [
    must(git(...OWN, '--name-only', '-z', `${START}..HEAD`)),
    must(git('diff', '--name-only', '--no-renames', '-z', 'HEAD')),
    must(git('ls-files', '--others', '--exclude-standard', '-z')),
  ].flatMap((t) => t.split('\0').map((p) => p.trim()));
  // A path that is back to what it was at the start is not a change.
  return [...new Set(listed.filter(Boolean))].sort().filter((p) => {
    const was = git('rev-parse', '--verify', '--quiet', `${START}:${p}`).stdout.trim();
    if (!existsSync(join(root, p))) return was !== '';
    return git('hash-object', '--', p).stdout.trim() !== was;
  });
}
/** The lines this track's own commits and the working tree added to and removed from `paths`. */
function ownLines(...paths) {
  const patch = [
    must(git(...OWN, '-p', '-U0', `${START}..HEAD`, '--', ...paths)),
    must(git('diff', '-U0', '--no-renames', 'HEAD', '--', ...paths)),
  ].join('\n');
  const added = [];
  const removed = [];
  let inHunk = false;
  for (const l of patch.split('\n')) {
    if (l.startsWith('diff --git ')) inHunk = false;
    else if (l.startsWith('@@')) inHunk = true;
    else if (inHunk && l.startsWith('+')) added.push(l.slice(1));
    else if (inHunk && l.startsWith('-')) removed.push(l.slice(1));
  }
  // A new file is not in the diff until it is committed.
  for (const p of must(git('ls-files', '--others', '--exclude-standard', '-z', '--', ...paths)).split('\0').filter(Boolean)) {
    added.push(...read(p).split('\n'));
  }
  return { added, removed };
}

/** What the full verify does not judge and what commands of a gate write: not part of the source tree. */
const NOT_SOURCE = [/^\.tmp/, /^autobuild\//, /^docs\/KPI_LOG\.md$/, /^docs\/DECISIONS\.md$/, /^docs\/acceptance\//];

/** A hash of every source file as it is in the working tree, committed or not; ignored files are left out. */
function treeHash() {
  const r = git('ls-files', '-z', '--cached', '--others', '--exclude-standard');
  if (r.status !== 0) stop(`git ls-files failed: ${r.stderr}`);
  const paths = [...new Set(r.stdout.split('\0'))].filter((p) => p !== '' && !NOT_SOURCE.some((re) => re.test(p))).sort();
  const h = createHash('sha256');
  for (const p of paths) {
    let body;
    try {
      body = readFileSync(join(root, p));
    } catch {
      continue; // deleted in the working tree (or a directory link): its absence changes the hash
    }
    h.update(`${p}\0${body.length}\0`).update(body);
  }
  return h.digest('hex').slice(0, 16);
}

/** How long `verify` and `k1` wait for another test run of this machine to end. */
const WAIT_MS = 30 * 60 * 1000;
/** The other vitest processes of this machine, by `pgrep -f vitest`. */
const otherTests = () => (spawnSync('pgrep', ['-f', 'vitest'], { encoding: 'utf8' }).stdout ?? '').split('\n').filter((p) => p !== '' && Number(p) !== process.pid);
/**
 * Makes the shared test databases ready for a long run: no other vitest is running (false when one still is after
 * WAIT_MS), and the closed test tenants are deleted, a known cause of a lost run. The prune tool deletes only tenants closed
 * for more than 5 minutes in the local test databases (its guard refuses every other target); its exit code is no
 * condition: it is 1 when a tenant is kept.
 */
async function settle(say) {
  const until = Date.now() + WAIT_MS;
  for (let pids = otherTests(); pids.length > 0; pids = otherTests()) {
    if (Date.now() > until) {
      say(`another vitest still runs (process ${pids.join(', ')}): nothing was started`);
      return false;
    }
    await new Promise((done) => setTimeout(done, 5000));
  }
  const r = spawnSync('pnpm', ['exec', 'tsx', 'tools/db/prune-test-tenants.mjs', '--all'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  say(`prune: exit ${r.status}: ${`${r.stdout}${r.stderr}`.trim().split('\n').pop()}`);
  // The rows the suites deleted leave erp_test several times its size, which slows every later test (order 31 of the
  // board). No other test runs here (see above); a failed vacuum changes nothing and stops nothing.
  const v = spawnSync('su', ['postgres', '-c', 'vacuumdb --full --analyze -q -d erp_test'], { encoding: 'utf8', timeout: 120_000 });
  say(`vacuum: exit ${v.status}`);
  return true;
}

const END = /^exit (\d+) in (\d+) s, tree ([0-9a-f]{16})( changed during the run)?$/;

async function verify() {
  const id = stepArg(args[0]);
  const log = join(root, `.tmp/${id}-verify.log`);
  mkdirSync(dirname(log), { recursive: true });
  rmSync(log, { force: true });
  const end = (line) => {
    appendFileSync(log, `\n${line}\n`);
    console.log(line);
  };
  if (!(await settle((line) => appendFileSync(log, `${line}\n`)))) {
    end(`exit 1 in 0 s, tree ${treeHash()}`);
    process.exit(1);
  }
  const started = Date.now();
  const before = treeHash();
  const out = createWriteStream(log, { flags: 'a' });
  const child = spawn('pnpm', ['verify'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });
  const code = await new Promise((done) => {
    child.on('error', () => done(1));
    child.on('close', (c) => done(c ?? 1));
  });
  await new Promise((done) => out.end(done));
  const after = treeHash();
  end(`exit ${code} in ${Math.round((Date.now() - started) / 1000)} s, tree ${after}${after === before ? '' : ' changed during the run'}`);
  process.exit(code);
}

/**
 * The end line of the last full verify of `id`; for the acceptance step also of the step before it: when no source
 * file changed since, that run saw this very tree and holds.
 */
function lastRun(id) {
  const tree = treeHash();
  const ends = [id, ...(id === ACCEPT ? [LAST_BUILD] : [])].map((step) => {
    const last = read(`.tmp/${step}-verify.log`).trimEnd().split('\n').pop();
    return { step, last, end: END.exec(last) };
  });
  return { tree, run: ends.find((e) => e.end && e.end[1] === '0' && !e.end[4] && e.end[3] === tree) ?? ends[0] };
}
function verified() {
  const id = stepArg(args[0]);
  const again = `run "node autobuild/steps/t15d-checks.mjs verify ${id}" as the brief's gate note says`;
  const { tree, run } = lastRun(id);
  const { step, last, end } = run;
  if (last === '') stop(`.tmp/${id}-verify.log is missing: ${again}`);
  if (!end) stop(`the last line of .tmp/${step}-verify.log is "${last}": the run did not end; ${again}`);
  if (end[1] !== '0') stop(`the full verify ended "${last}"`);
  if (end[4]) stop(`source files changed while the full verify ran: ${again}`);
  if (end[3] !== tree) stop(`source files changed after the full verify (it saw tree ${end[3]}): ${again}`);
  const reports = [`autobuild/reports/${id}.md`, `autobuild/reports/${id}.review.md`];
  const want = `Verify: exit 0 in ${end[2]} s`;
  if (!reports.some((r) => read(r).split('\n').includes(want))) stop(`no line "${want}" in ${reports.join(' or ')}`);
  finish(`full pnpm verify exited 0 in ${end[2]} s on this source tree (${end[3]}; run of ${step})`);
}

/** The end of what a phase printed. */
const tail = (text, n = 60) => text.trimEnd().split('\n').slice(-n).join('\n');
/**
 * typecheck, lint and check side by side. They share no port and no output file: typecheck writes only turbo's cache,
 * lint only reads, and check's one server listens on a free port with a scratch database of its own. The one thing they
 * share is the start of `verify.mjs`: each empties .tmp/verify, which none of the three uses, and runs `ensure`, which
 * may start PostgreSQL or make missing roles. So `ensure` runs once alone first and finds nothing to do afterwards.
 * Never beside the full verify: its tests write .tmp/verify/vitest.json.
 */
async function quick() {
  if (args.length > 0) stop('usage: quick (no argument)');
  const node = (phase) =>
    new Promise((done) => {
      const started = Date.now();
      const child = spawn('node', ['tools/verify.mjs', '--only', phase], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
      let text = '';
      child.stdout.on('data', (d) => { text += d; });
      child.stderr.on('data', (d) => { text += d; });
      const end = (code) => done({ phase, code, text, seconds: Math.round((Date.now() - started) / 1000) });
      child.on('error', (e) => { text += String(e); end(1); });
      child.on('close', (c) => end(c ?? 1));
    });
  const first = await node('ensure');
  const all = first.code === 0 ? await Promise.all(['typecheck', 'lint', 'check'].map(node)) : [first];
  for (const r of all) {
    console.log(`${r.phase}: exit ${r.code} in ${r.seconds} s`);
    if (r.code !== 0) fail(`${r.phase} exited ${r.code}:\n${tail(r.text)}`);
  }
  finish('typecheck, lint and check exited 0');
}

function lines() {
  const id = stepArg(args[0]);
  const report = read(`autobuild/reports/${id}.md`).split('\n');
  for (const want of args.slice(1)) {
    if (!report.some((l) => l.startsWith(want))) fail(`autobuild/reports/${id}.md has no line starting "${want}" (no bullet, no bold)`);
  }
  finish(`${args.length - 1} line(s) in the report of ${id}`);
}

function record() {
  const [file, step] = args;
  const text = read(file);
  if (text === '') stop(`${file} is missing or empty`);
  const sha = createHash('sha256').update(text).digest('hex');
  const line = read('docs/DECISIONS.md')
    .split('\n')
    .find((l) => l.startsWith('- CONTRACT ') && l.includes(`file: \`${file}\``) && l.includes(sha));
  if (!line) stop(`docs/DECISIONS.md has no "- CONTRACT" line for ${file} with sha256 ${sha}`);
  if (step && !line.includes(`autobuild/reports/${step}.review.md`)) {
    stop(`the record line of ${file} does not name autobuild/reports/${step}.review.md`);
  }
  finish(`record line of ${file}`);
}

/** `cases` arguments: each test file with its `<prefix>=<least>` wishes, and the paths after `--with`. */
function caseArgs() {
  const files = [];
  const at = args.indexOf('--with');
  const beside = at < 0 ? [] : args.slice(at + 1);
  for (const a of at < 0 ? args : args.slice(0, at)) {
    const eq = a.lastIndexOf('=');
    if (/\.test\.tsx?$/.test(a)) files.push({ file: a, wanted: [] });
    else if (eq > 0 && /^[1-9]\d*$/.test(a.slice(eq + 1)) && files.length > 0) files[files.length - 1].wanted.push([a.slice(0, eq), Number(a.slice(eq + 1))]);
    else stop(`usage: cases <test file> <prefix>=<least>... [<test file> ...]... [--with <path>...]; not understood: "${a}"`);
  }
  if (files.length === 0 || files.some((f) => f.wanted.length === 0) || (at >= 0 && beside.length === 0)) stop('usage: cases <test file> <prefix>=<least>... [<test file> ...]... [--with <path>...]');
  for (const p of [...files.map((f) => f.file), ...beside]) if (!existsSync(join(root, p))) stop(`${p} does not exist`);
  return { files, beside };
}
/** One vitest run over every path (ERP_CONTRACT=1, as `pnpm test:contract`), then the counts per named file from its report. */
function cases() {
  const { files, beside } = caseArgs();
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const out = `.tmp/t15d-cases-${process.pid}.json`;
  const paths = [...new Set([...files.map((f) => f.file), ...beside])];
  const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=json', `--outputFile=${out}`], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, ERP_CONTRACT: '1' },
  });
  if (!existsSync(join(root, out))) stop(`no report from vitest:\n${(r.stdout + r.stderr).slice(-2000)}`);
  const report = JSON.parse(read(out));
  rmSync(join(root, out), { force: true });
  const ran = (report.testResults ?? []).map((f) => ({ ...f, file: relative(root, f.name), all: f.assertionResults ?? [] }));
  for (const f of ran) {
    const named = files.some((x) => x.file === f.file);
    // A named file has no skipped case either; the others are judged as `pnpm test` judges them.
    for (const a of f.all) if (a.status === 'failed' || (named && a.status !== 'passed')) fail(`${a.status}: ${f.file}: ${a.fullName ?? a.title}${a.failureMessages?.[0] ? `\n    ${a.failureMessages[0].split('\n').slice(0, 4).join('\n    ')}` : ''}`);
    if (f.status === 'failed' && !f.all.some((a) => a.status === 'failed')) fail(`${f.file} failed: ${(f.message ?? '').slice(0, 600)}`);
  }
  for (const p of beside) if (!ran.some((f) => f.file === p || f.file.startsWith(`${p.replace(/\/$/, '')}/`))) fail(`no test file ran under ${p}`);
  if (r.status !== 0) fail(`vitest exited ${r.status}:\n${tail(r.stderr, 20)}`);
  for (const { file, wanted } of files) {
    const all = ran.find((f) => f.file === file)?.all ?? [];
    if (all.length === 0) fail(`${file}: no case ran`);
    for (const [prefix, least] of wanted) {
      const n = all.filter((a) => a.status === 'passed' && a.title.startsWith(prefix)).length;
      if (n < least) fail(`${file}: ${n} passing case(s) start with "${prefix}", want at least ${least}`);
    }
  }
  const count = (list) => list.reduce((n, f) => n + f.all.filter((a) => a.status === 'passed').length, 0);
  finish(`${count(ran)} cases of ${ran.length} files passed; counted: ${files.map((f) => `${f.file} (${f.wanted.map(([p, n]) => `${p}=${n}`).join(', ')})`).join('; ')}`);
}

/** The six migrations of the track; another file of these folders is refused, except a repair of an applied one. */
const MIGRATIONS = ['1510_documents_guards', '1511_period_locks', '1512_invoicing_tables', '1513_document_renders', '1514_invoice_line_posted_tax_code', '1516_invoice_line_service_place'].map((n) => `packages/db/migrations/tenant/${n}.sql`);
function surface() {
  const paths = ownPaths();
  const never = [
    [/^packages\/db\/(migrations|online)\//, 'the track has six migrations (1510 to 1514 and 1516, a repair is 1515_documents_repair.sql) and no online step'],
    [/^(e2e|apps|templates)\//, 'the track adds no screen, no browser test and no template'],
    [/^tools\/(accept|verify|kpi|checks|perf)/, 'no limit, floor or check is changed'],
    [/(^|\/)(package\.json|pnpm-lock\.yaml|vitest\.config\.ts|playwright[^/]*\.config\.ts)$/, 'no dependency and no test setting is changed'],
    [/^packages\/records\/test\/contract\//, 'no frozen test of the record store changes'],
    [/^packages\/records\/src\/testing\.ts$/, 'sampleSchema() stays as it is'],
    [/^packages\/records\/test\/store\/numbers(-entity)?\.test\.ts$|^packages\/records\/test\/numbering\//, 'the number tests of T03, T07D and T14N pass unchanged'],
    [/^packages\/permissions\/test\/contract\/|system-importers\.allow\.json$/, 'the track adds no importer of @erp/records/system'],
    [/^packages\/(permissions\/test\/matrix|server\/test\/isolation)\/part-14/, "the K1 and K2 files of part 14 are not this track's"],
    [/^autobuild\/(RULES|PLANNING|ORCHESTRATOR|CHAIN|CHAIN_C)\.md$|^autobuild\/(ab|tracks)\.mjs$|^autobuild\/tracks\.json$/, "the build tooling is not the track's"],
  ];
  for (const path of paths) {
    if (!existsSync(join(root, path)) && !path.startsWith('autobuild/')) fail(`${path} was deleted`);
    if (MIGRATIONS.includes(path) || /^packages\/db\/migrations\/tenant\/151[4-9]_documents_repair\w*\.sql$/.test(path)) continue;
    for (const [re, why] of never) if (re.test(path)) fail(`${path}: ${why}`);
  }
  // A test that starts a tool may hand its own environment on: that is no new variable.
  const code = ownLines('packages/*/src/*', 'apps', 'tools', ':(exclude,glob)**/*.test.ts');
  for (const l of code.added) if (l.includes('process.env')) fail(`a new environment read: ${l.trim()}`);
  finish(`${paths.length} path(s) changed by this track since ${START.slice(0, 9)}: none it must not touch, nothing deleted outside autobuild/, no new environment read`);
}

function owed() {
  const id = stepArg(args[0]);
  const line = read('autobuild/FABLE_OWED.md').split('\n').find((l) => l.startsWith(`| T15D | ${id} |`));
  if (!line) stop(`autobuild/FABLE_OWED.md has no row "| T15D | ${id} | ... |"`);
  const ids = line.match(/\b[0-9a-f]{7,40}\b/g) ?? [];
  const commits = must(git(...OWN, '--format=%H %s', `${START}..HEAD`)).split('\n').filter(Boolean);
  for (const step of OWED) {
    if (!line.includes(step)) fail(`the row does not name ${step}`);
    const own = commits.filter((c) => new RegExp(`^[0-9a-f]{40} ${step}[a-z]?: `).test(c));
    if (own.length === 0) fail(`no commit of ${step} since ${START.slice(0, 9)}`);
    for (const c of own) if (!ids.some((x) => c.startsWith(x))) fail(`the row does not name the commit ${c.slice(0, 9)} (${c.slice(41, 100)})`);
  }
  finish(`the row of ${id} names ${OWED.length} steps and their commits`);
}

/**
 * The commits of the open need (T14F, T14N) are on this branch (the track session merges them). A guard only. A rescued step has a
 * letter after its id (T14FS06a); a "blocked" commit is no built step.
 */
function waits() {
  if (args.length === 0 || args.some((a) => !/^T14[FN]S\d\d(\+review)?$/.test(a))) stop('usage: waits <T14F or T14N step>[+review]..., such as T14NS01');
  const subjects = must(git('log', '--format=%s', `${START}..HEAD`)).split('\n');
  for (const want of args) {
    const [id, review] = want.split('+');
    const re = new RegExp(`^${id}[a-z]?: (?!blocked)${review ? 'review' : ''}`);
    if (!subjects.some((x) => re.test(x))) fail(`no commit of ${id}${review ? ' with its review' : ''} since ${START.slice(0, 9)}: not merged into this branch yet (the track session merges it, autobuild/PLAN_REVIEW.md)`);
  }
  finish(`merged: ${args.join(', ')}`);
}

/** The case titles of a test file, collected without running it. */
function titlesOf(file) {
  const out = `.tmp/t15d-titles-${process.pid}.json`;
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const r = spawnSync('pnpm', ['exec', 'vitest', 'list', file, '--staticParse=false', `--json=${out}`], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ERP_CONTRACT: '1' },
  });
  const text = read(out);
  rmSync(join(root, out), { force: true });
  if (r.status !== 0 || text === '') stop(`vitest list failed for ${file}:\n${(r.stdout + r.stderr).slice(-1500)}`);
  return JSON.parse(text).map((t) => t.name).sort();
}
/** `file` as the step found it (the newest commit on it that is not the step's own) against `file` now. */
function titles() {
  const id = stepArg(args[0]);
  const file = args[1];
  if (!/\.test\.ts$/.test(file ?? '') || !existsSync(join(root, file))) stop('usage: titles <step id> <test file>');
  const log = must(git('log', '--format=%H %s', '--', file)).split('\n').filter(Boolean);
  const from = log.find((l) => !l.slice(41).startsWith(id))?.slice(0, 40) ?? stop(`no commit before ${id} holds ${file}`);
  const old = must(git('show', `${from}:${file}`));
  // Beside the file, so that its relative imports hold; collected only, never run.
  const copy = file.replace(/\.test\.ts$/, `.before-${process.pid}.test.ts`);
  let before;
  try {
    writeFileSync(join(root, copy), old);
    before = titlesOf(copy);
  } finally {
    rmSync(join(root, copy), { force: true });
  }
  const left = titlesOf(file);
  for (const t of before) {
    const at = left.indexOf(t);
    if (at < 0) fail(`case title lost: ${t}`);
    else left.splice(at, 1);
  }
  const expects = (text) => (text.match(/\bexpect\(/g) ?? []).length;
  const [had, has] = [expects(old), expects(read(file))];
  if (has < had) fail(`${file} has ${has} "expect(", it had ${had}`);
  for (const word of [/\b(it|describe)\.(skip|only|todo|fails|skipIf|runIf)\b/, /\bretry:/]) if (word.test(read(file)) && !word.test(old)) fail(`${file} now holds ${word}`);
  finish(`${before.length} case titles of ${file} at ${from.slice(0, 9)} are all there (${left.length} added); expect( ${had} -> ${has}`);
}

/** A record of what a gate command measured, valid for this source tree and as long as a reading is fresh. */
function recordOf(name) {
  try {
    const r = JSON.parse(read(`.tmp/${name}.json`));
    return r.tree === treeHash() && Date.now() - Date.parse(r.at) < FRESH_MS ? r : null;
  } catch {
    return null;
  }
}
function keep(name, r) {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  writeFileSync(join(root, `.tmp/${name}.json`), `${JSON.stringify({ ...r, tree: treeHash(), at: new Date().toISOString() }, null, 2)}\n`);
}
const run = (command, env = {}) => {
  const started = Date.now();
  const r = spawnSync('bash', ['-c', command], { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  return { exit: r.status ?? 1, seconds: Math.round((Date.now() - started) / 1000) };
};
const capOf = (kpi) => JSON.parse(read('tools/accept/suites.json')).suites.find((x) => x.id === `kpi:${kpi.toLowerCase()}`).timeout;
const capLine = (kpi, r) => `${kpi} over its cap: ${r.seconds} s of ${capOf(kpi)} s, 0 failed`;

/** K1 or K2 through accept:run; only when its cap alone stopped it, one complete run. The cap stays: such a reading is "missed". */
async function capped(kpi) {
  const suite = `kpi:${kpi.toLowerCase()}`;
  const id = stepArg(args[0]);
  let r = recordOf(`${id}-${kpi.toLowerCase()}`);
  if (!r) {
    if (!(await settle((line) => console.log(line)))) stop(`another test run is still on: ${kpi} was not started`);
    const first = run(`pnpm accept:run --only ${suite} --strict`);
    const entry = JSON.parse(read('docs/acceptance/suites.json')).find((x) => x.id === suite);
    if (first.exit === 0) r = { overCap: false, seconds: Math.round(entry.seconds) };
    else if (entry?.timedOut !== true) stop(`${kpi} failed, and not on its cap: see the output above`);
    else {
      const full = run(`pnpm ${suite} --gate`);
      if (full.exit !== 0) stop(`the complete ${kpi} run exited ${full.exit}`);
      r = { overCap: true, seconds: full.seconds };
    }
    keep(`${id}-${kpi.toLowerCase()}`, r);
  }
  if (!r.overCap) return finish(`${kpi} passed within its cap: ${r.seconds} s of ${capOf(kpi)} s`);
  if (!read(`autobuild/reports/${id}.md`).split('\n').includes(capLine(kpi, r))) fail(`the report needs this line of its own: "${capLine(kpi, r)}"`);
  finish(`${capLine(kpi, r)}; the cap is MISSED (not met); every case ran and passed`);
}
const k1 = () => capped('K1');
const k2 = () => capped('K2');

const suiteIds = (list) => (Array.isArray(list) ? list : list.suites).filter((s) => s.extras !== true).map((s) => s.id);

/**
 * How much a reading may be over the start before the report must explain it: T14N's room, from the rows of
 * docs/KPI_LOG.md for unchanged code. K3 list p95 34.1 to 47.7 ms and total 495.4 to 553.3 ms on one day, 28 to 68 ms and
 * 483 to 855 ms over containers; K6 navigation 51.2 to 91.1 ms at one shell size. The shell repeats to 0.01 kB.
 */
const COMPARED = {
  K3: { start: 'T15D-start', re: /list p95 ([\d.]+) ms; total ([\d.]+) ms/, names: ['list p95', 'grouped total'], unit: ['ms', 'ms'], room: [20, 100] },
  K6: { start: 'T15D-start', re: /navigation p95 ([\d.]+) ms; shell ([\d.]+) kB/, names: ['navigation p95', 'shell'], unit: ['ms', 'kB'], room: [40, 1] },
};
function reading(text, tag, kpi) {
  const row = text.split('\n').filter((l) => l.includes(`| ${tag} | ${kpi} |`)).map((l) => COMPARED[kpi].re.exec(l)).filter(Boolean).pop();
  return row ? [Number(row[1]), Number(row[2])] : null;
}
const COMMAND = { K3: 'pnpm kpi:k3 --gate', K6: 'pnpm kpi:k6 --gate' };
/** Every reading of the step, oldest first, in the order they were taken; a second one is taken here when the first is over. */
function measure() {
  const id = stepArg(args[0]);
  const kpi = COMPARED[args[1]] ? args[1] : stop('usage: measure <step id> <K3|K6>');
  const c = COMPARED[kpi];
  const name = `${id}-${kpi}`;
  const start = reading(read('docs/KPI_LOG.md'), c.start, kpi);
  if (!start) stop(`docs/KPI_LOG.md has no ${kpi} row tagged ${c.start}`);
  const over = (now) => c.names.filter((_, i) => now[i] > start[i] + c.room[i]);
  const text = (now) => c.names.map((n, i) => `${n} ${now[i]} ${c.unit[i]}`).join(', ');
  const take = () => {
    const r = run(COMMAND[kpi], { [`${kpi}_STEP`]: id });
    if (r.exit !== 0) stop(`${COMMAND[kpi]} exited ${r.exit}`);
    return reading(read('docs/KPI_LOG.md'), id, kpi) ?? stop(`docs/KPI_LOG.md has no ${kpi} row tagged ${id}`);
  };
  const taken = recordOf(name)?.taken ?? [];
  // K6 was just read by `accept:run` in the check before this one; K3 is read here.
  if (taken.length === 0) taken.push(kpi === 'K6' ? (reading(read('docs/KPI_LOG.md'), id, kpi) ?? take()) : take());
  if (taken.length === 1 && over(taken[0]).length > 0) taken.push(take());
  keep(name, { taken });
  const last = taken[taken.length - 1];
  const from = `start: ${text(start)}; room: ${c.room.map((x, i) => `${x} ${c.unit[i]}`).join(', ')}`;
  if (over(last).length > 0) {
    const line = read(`autobuild/reports/${id}.md`).split('\n').find((l) => l.startsWith(`${kpi} over the start: `)) ?? '';
    const numbers = taken.flatMap((t) => c.names.map((n, i) => (over(last).includes(n) ? String(t[i]) : null))).filter(Boolean);
    if (line.length < 80 || numbers.some((n) => !line.includes(n))) {
      fail(`${kpi} is over the start in two readings (${taken.map(text).join(' | ')}; ${from}). Find the cause (node tools/kpi/k3-compare.mjs for K3) and write it in the report on one line starting "${kpi} over the start: " that holds ${numbers.join(' and ')}; the review of T15DS14 rules on it`);
    }
  }
  finish(`${kpi}: ${taken.map(text).join(' | second reading: ')} (${from})${over(last).length > 0 ? '; over, explained in the report, for the review of T15DS14 to rule on' : ''}`);
}

async function acceptance() {
  const now = JSON.parse(read('docs/acceptance/suites.json'));
  const fresh = (at) => Date.now() - Date.parse(at) < FRESH_MS;
  for (const id of ['test:e2e', 'test:a11y', 'check:selftest', 'frozen:reviewed', 'e2e-gate:reviewed', 'kpi:k4', 'kpi:k5', 'kpi:k6', 'kpi:k7']) {
    const e = now.find((x) => x.id === id);
    if (!e || e.result !== 'pass' || !fresh(e.at)) fail(`${id}: no fresh pass in docs/acceptance/suites.json`);
  }
  const over = new Set();
  for (const kpi of ['K1', 'K2']) {
    const suite = `kpi:${kpi.toLowerCase()}`;
    const e = now.find((x) => x.id === suite);
    const complete = recordOf(`${ACCEPT}-${kpi.toLowerCase()}`);
    if (e?.result === 'pass' && fresh(e.at)) continue;
    if (e?.timedOut === true && fresh(e.at) && complete?.overCap === true && read(`autobuild/reports/${ACCEPT}.md`).split('\n').includes(capLine(kpi, complete))) over.add(suite);
    else fail(`${suite}: neither a fresh pass nor, stopped by its cap only, a fresh complete run with its report line`);
  }
  const kpi = JSON.parse(read('autobuild/kpi.json'));
  for (const k of ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7']) if (kpi[k]?.pass !== true) fail(`${k} does not pass in autobuild/kpi.json`);
  const log = read('docs/KPI_LOG.md').split('\n');
  for (const k of ['K3', 'K4', 'K6']) if (!log.some((l) => l.includes(`| ${ACCEPT} | ${k} |`))) fail(`docs/KPI_LOG.md has no row "| ${ACCEPT} | ${k} |"`);
  // `accept:run --check` was already red at the start: suites of other tracks without an entry.
  // This track is held to adding none, never to closing theirs.
  // `main` may have added a suite since: what is missing at the point of `main` this branch holds counts too.
  const missingThen = new Set();
  const main = git('merge-base', 'HEAD', 'origin/main').stdout.trim();
  for (const from of [START, main].filter(Boolean)) {
    const at = (path) => JSON.parse(must(git('show', `${from}:${path}`)));
    const had = new Set(at('docs/acceptance/suites.json').map((e) => e.id));
    for (const id of suiteIds(at('tools/accept/suites.json'))) if (!had.has(id)) missingThen.add(id);
  }
  const r = spawnSync('node', ['tools/accept/run.mjs', '--check'], { cwd: root, encoding: 'utf8' });
  const problems = `${r.stdout}${r.stderr}`.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim());
  if (r.status !== 0 && problems.length === 0) fail('accept --check failed without naming a problem');
  for (const p of problems) {
    if ([...over].some((s) => p.includes(s))) continue;
    const id = /^no entry for suite (.+)$/.exec(p)?.[1];
    if (id === undefined || !missingThen.has(id)) fail(`accept --check: ${p} (not so at the start or on main)`);
  }
  finish(`fresh readings; accept --check names ${problems.length} suite(s), all without an entry at the start or on main too`);
}

/**
 * The lines of `file` that others wrote: those it had at the start and those each merge brought in.
 * `ownLines` leaves merges out, so a line this track wrote in a merge commit is known only by its
 * absence here.
 */
function linesOfOthers(file) {
  const merges = must(git('log', '--first-parent', '--merges', '--format=%P', `${START}..HEAD`)).split('\n').filter(Boolean);
  const others = [START, ...merges.flatMap((m) => m.split(' ').slice(1))];
  return new Set(others.flatMap((c) => must(git('show', `${c}:${file}`)).split('\n')));
}

function docs() {
  for (const f of ['docs/BUILD_REPORT.md', 'docs/DECISIONS.md', 'docs/HUMAN_TODO.md', 'docs/RUNBOOK.md', 'docs/THREAT_MODEL.md', 'docs/HOWTO.md']) {
    // A line this track wrote itself may be reworded; every other line stays.
    const { added, removed } = ownLines(f);
    const own = new Set(added);
    const now = new Set(read(f).split('\n'));
    const given = linesOfOthers(f);
    for (const l of removed) if (l.trim() !== '' && !own.has(l) && !now.has(l) && given.has(l)) fail(`${f}: a line of another track was removed or changed: "${l.slice(0, 80)}"`);
  }
  const section = (text, head) => {
    const all = text.split('\n');
    const at = all.indexOf(head);
    if (at < 0) return null;
    const level = /^#+/.exec(head)[0].length;
    const end = all.findIndex((l, i) => i > at && /^#+ /.test(l) && /^#+/.exec(l)[0].length <= level);
    return all.slice(at, end < 0 ? undefined : end).join('\n');
  };
  const holds = (name, body, words) => {
    if (body === null) fail(`${name} is missing`);
    else for (const w of words) if (!body.includes(w)) fail(`${name} lacks "${w}"`);
  };
  const HEAD = '## Final build, track T15D';
  holds('docs/ARCHITECTURE.md "## Posted documents (track T15D)"', section(read('docs/ARCHITECTURE.md'), '## Posted documents (track T15D)'), [
    'document_guard', 'document_line_guard', 'period_guard', 'erp.document_write', 'TYPED_TABLES', 'typed-tables.ts', 'mapAll', 'rt_invoice', 'rt_invoice_line',
    'rt_invoice_tax', 'dropSystem', 'document_posted', 'documents.ts', 'lockDocument', 'readChildren', 'writeSystemColumns', 'insertSystemRows', 'replaceSystemRows',
    'takePostingNumber', 'fillEmpty', 'number_taken', "at: 'post'", 'gap_free', 'period_locks', 'assertPeriodOpen', 'finance.periods.list', 'finance.periods.lock', 'finance.periods.reopen',
    'document_renders', 'storeDocumentFile', 'renderDownloadAllowed', 'already_rendered', 'not_posted', 'optional', 'for key share', 'guard', 'typed-check.mjs', 'UI_DEFERRED.md',
  ]);
  holds('docs/HOWTO.md "## Add a document table"', section(read('docs/HOWTO.md'), '## Add a document table'), [
    'tenant_fn.protect', 'revoke delete', 'document_guard', 'document_line_guard', 'period_guard', 'typed-tables/', 'tenant-rows.ts', 'client-role.extras.json',
    'TENANT_TABLES', 'mapAll', 'optional', '_number_key', 'cascade', '@erp/records/system', 'lockDocument', 'assertPeriodOpen', 'lockEntityCurrency', 'takePostingNumber', 'completeCommand',
  ]);
  holds('docs/RUNBOOK.md "## Reopen a locked period (track T15D)"', section(read('docs/RUNBOOK.md'), '## Reopen a locked period (track T15D)'), ['finance.periods.reopen', 'reason', 'not_earlier', 'finance.period.reopen']);
  holds('docs/THREAT_MODEL.md "## Posted documents (track T15D)"', section(read('docs/THREAT_MODEL.md'), '## Posted documents (track T15D)'), ['erp.document_write', 'mistake']);
  const todo = section(read('docs/HUMAN_TODO.md'), '## 12. Before the first paying customer');
  if (!todo?.split('\n').some((l) => l.includes('T15D')) || !todo.includes('Object Lock')) fail('docs/HUMAN_TODO.md section 12 has no line of T15D about Object Lock');
  const rows = (kpi) => read('docs/KPI_LOG.md').split('\n').filter((l) => l.includes(`| ${ACCEPT} | ${kpi} |`)).pop() ?? '';
  const readings = [...[...rows('K3').matchAll(/([\d.]+ ms)/g)].slice(0, 2), ...[...rows('K6').matchAll(/([\d.]+ (?:ms|kB))/g)].slice(0, 2)].map((m) => m[1]);
  const report = section(read('docs/BUILD_REPORT.md'), HEAD);
  holds(`docs/BUILD_REPORT.md "${HEAD}"`, report, [
    'KD1', 'KD2', 'K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'KA', ...Array.from({ length: STEPS }, (_, i) => `T15DS${String(i + 1).padStart(2, '0')}`),
    'Not verified:', 'UI_DEFERRED.md', 'signin:takeover', 'FABLE_OWED.md', ...readings,
  ]);
  const accepted = read(`autobuild/reports/${ACCEPT}.md`).split('\n');
  const deploy = accepted.find((l) => l.startsWith('Deploy: '));
  if (!deploy) fail(`autobuild/reports/${ACCEPT}.md has no line starting "Deploy: "`);
  const quoted = [deploy, ...accepted.filter((l) => /^K1 over its cap: |^K[36] over the start: /.test(l))].filter(Boolean);
  for (const l of quoted) if (report !== null && !report.split('\n').includes(l)) fail(`the T15D section of docs/BUILD_REPORT.md lacks the line of the ${ACCEPT} report: "${l}"`);
  const dec = section(read('docs/DECISIONS.md'), HEAD);
  if (dec === null) fail(`docs/DECISIONS.md "${HEAD}" is missing`);
  else if (dec.split('\n').filter((l) => l.startsWith('- T15DS')).length < 12) fail('the T15D section of docs/DECISIONS.md has fewer than 12 "- T15DS" lines');
  finish('documents of T15D');
}

const commands = { verify, verified, quick, lines, record, cases, surface, owed, waits, titles, k1, k2, measure, acceptance, docs };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/t15d-checks.mjs <${Object.keys(commands).join('|')}>`);
  process.exit(2);
}
await commands[cmd]();
