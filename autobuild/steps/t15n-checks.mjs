// Checks of the gates of track T15N; plain node, no dependency. Every command exits 1 with a
// message when its fact does not hold. <id> is a step id (T15NS01 ...); `review` names the
// reviewer's own run, which has its own log.
//   verify <id> [review]    starts a full `pnpm verify` detached; the log is .tmp/<id>[-review]-verify.log
//   wait <id> [review]      waits up to 8.5 minutes for that run and prints its last line
//   verified <id>           a full verify of the code as it is now exited 0 and is in the report; in the
//                           review phase it must be the reviewer's own run
//   beside <test path>...   typecheck, lint and check in one lane beside `pnpm test <paths>`
//   k1 <tables> <procedures> [<text>...]  coverage of the last K1 reading; each text is in it
//   k1-time-only            the last accept:run stopped K1 on its time limit and no test had failed
//   undo1545                before 1545 is committed: takes it back from this container's own databases
//   k4                      the last K4 run applied 1545 under load
//   k1own                   runs the isolation suite once as kpi:k1 does: its seconds, those of this track's cases, the slowest files
//   needs tax               the orchestrator's merge of T15K is in this branch (first thing of T15NS05a)
//   needs invoices          the merges of T15U and T15I are in this branch too (first thing of T15NS04 and later)
//   paths [<id>...]         every protected path of these steps (default: all not done) is in the index
//   ready                   main is merged before the acceptance
//   e2e                     the browser suite; run again only when it ended on time with no failed test
//   docs                    what T15NS11 must have written
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
const stop = (message) => {
  console.error(`t15n ${cmd ?? ''}: ${message}`);
  process.exit(1);
};
const ok = (message) => console.log(`t15n ${cmd}: ${message}`);
const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null);
const text = (file) => read(file) ?? stop(`${file} is missing`);

// ---------- the full verify ----------

/** The tree id of everything git would keep, outside `autobuild` and `docs`, as it is on disk now. */
function codeTree() {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const index = join(root, `.tmp/t15n-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: root, env, encoding: 'utf8' });
    if (r.status !== 0) stop(`git ${a[0]} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  try {
    const own = spawnSync('git', ['rev-parse', '--git-path', 'index'], { cwd: root, encoding: 'utf8' }).stdout.trim();
    copyFileSync(join(root, own), index);
    git('rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', 'autobuild', 'docs');
    git('add', '-A', '--', '.', ':(exclude)autobuild', ':(exclude)docs');
    return git('write-tree');
  } finally {
    rmSync(index, { force: true });
  }
}

function stepArgs() {
  const [id, who] = args;
  if (!/^T15NS\d\d[a-z]?$/.test(id ?? '') || (who !== undefined && who !== 'review')) {
    stop(`usage: ${cmd} <step id>${cmd === 'verified' ? '' : ' [review]'}`);
  }
  return { id, log: `.tmp/${id}${who ? '-review' : ''}-verify.log` };
}
const lastLine = (body) => body.trimEnd().split('\n').pop();

function verify() {
  const { log } = stepArgs();
  const tree = codeTree();
  writeFileSync(join(root, log), `tree ${tree}\n`);
  const script = `s=$(date +%s); pnpm verify >> ${log} 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> ${log}`;
  spawn('bash', ['-c', script], { cwd: root, detached: true, stdio: 'ignore' }).unref();
  ok(`started; log ${log}`);
}

async function wait() {
  const { log } = stepArgs();
  const until = Date.now() + 510_000;
  while (!/^exit \d+ in \d+ s$/.test(lastLine(text(log))) && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  console.log(lastLine(text(log)));
}

function verified() {
  const { id } = stepArgs();
  const now = codeTree();
  const why = [];
  const { id: current, phase } = JSON.parse(read('autobuild/state.json') ?? '{}').current ?? {};
  const reviewed = current === id && phase === 'review';
  for (const [log, report] of [
    ...(reviewed ? [] : [[`.tmp/${id}-verify.log`, `autobuild/reports/${id}.md`]]),
    [`.tmp/${id}-review-verify.log`, `autobuild/reports/${id}.review.md`],
  ]) {
    const body = read(log);
    if (body === null) {
      why.push(`${log} is missing`);
      continue;
    }
    const end = /^exit 0 in (\d+) s$/.exec(lastLine(body));
    const said = /^Verify: exit 0 in (\d+) s$/m.exec(read(report) ?? '');
    if (!end) why.push(`the last line of ${log} is "${lastLine(body)}", want "exit 0 in <n> s"`);
    else if (body.split('\n', 1)[0] !== `tree ${now}`) why.push(`${log} is stale: files outside autobuild/ and docs/ changed since that run began`);
    else if (!said) why.push(`${report} lacks the line "Verify: exit 0 in ${end[1]} s"`);
    else if (said[1] !== end[1]) why.push(`${report} says ${said[1]} s, ${log} ${end[1]} s`);
    else return ok(`full pnpm verify of this code exited 0 in ${end[1]} s (${log})`);
  }
  stop(why.join('; '));
}

// ---------- the static checks beside tests ----------

function run(command, argv, quiet) {
  return new Promise((resolve) => {
    let out = '';
    const child = spawn(command, argv, { cwd: root, stdio: ['ignore', quiet ? 'pipe' : 'inherit', quiet ? 'pipe' : 'inherit'] });
    child.stdout?.on('data', (d) => (out += d));
    child.stderr?.on('data', (d) => (out += d));
    child.on('error', (e) => resolve({ code: 127, out: `${out}${e}` }));
    child.on('close', (code) => resolve({ code: code ?? 1, out }));
  });
}

/** Ensure alone, then the three static phases one after another beside the tests. All must exit 0. */
async function beside() {
  if (args.length === 0) stop('usage: beside <test path>...');
  for (const path of args) if (!path.startsWith('-') && !existsSync(join(root, path))) stop(`${path} does not exist`);
  if ((await run('node', ['tools/db/ensure.mjs'])).code !== 0) stop('node tools/db/ensure.mjs failed');
  const lane = async () => {
    const bad = [];
    for (const name of ['typecheck', 'lint', 'check']) {
      const { code, out } = await run('node', ['tools/verify.mjs', '--only', name], true);
      if (code !== 0) bad.push({ name: `node tools/verify.mjs --only ${name}`, code, out });
    }
    return bad;
  };
  const [bad, tests] = await Promise.all([lane(), run('pnpm', ['test', ...args])]);
  for (const b of bad) console.error(`\n--- ${b.name} exited ${b.code}\n${b.out.slice(-6000)}`);
  const failed = bad.map((b) => b.name);
  if (tests.code !== 0) failed.push(`pnpm test ${args.join(' ')}`);
  if (failed.length) stop(`failed: ${failed.join('; ')}`);
  ok('typecheck, lint, check and the tests passed');
}

// ---------- readings ----------

const kpi = (id) => {
  const reading = JSON.parse(text('autobuild/kpi.json'))[id];
  if (!reading) stop(`autobuild/kpi.json has no reading ${id}`);
  if (reading.pass !== true) stop(`${id} does not pass: ${reading.detail}`);
  return reading;
};

function k1() {
  const [tables, procedures] = args.slice(0, 2).map(Number);
  if (!(tables > 0 && procedures > 0)) stop('usage: k1 <tables> <procedures>');
  const { detail } = kpi('K1');
  for (const [name, least] of [['tenant tables', tables], ['tenant procedures', procedures]]) {
    const m = new RegExp(`${name} covered (\\d+) of (\\d+)`).exec(detail);
    if (!m) stop(`the K1 reading does not say "${name} covered": ${detail}`);
    if (m[1] !== m[2]) stop(`${name}: ${m[1]} of ${m[2]} covered`);
    if (Number(m[1]) < least) stop(`${name}: ${m[1]} covered, want at least ${least}`);
  }
  for (const t of args.slice(2)) if (!detail.includes(t)) stop(`the K1 reading does not say "${t}": ${detail}`);
  ok(detail);
}

/** Passes only when the last accept:run stopped K1 at its time limit; the gate then runs K1 to its end. */
function k1TimeOnly() {
  const entry = JSON.parse(text('docs/acceptance/suites.json')).find((s) => s.id === 'kpi:k1');
  if (!entry || !(Date.now() - Date.parse(entry.at) <= 600_000)) stop('no fresh kpi:k1 entry in docs/acceptance/suites.json');
  if (entry.timedOut !== true) stop(`kpi:k1 ended "${entry.result}" and not on time: that is a failure`);
  const failed = (entry.counts?.failed ?? 0) > 0 || /\u2717|\u00d7|\bFAIL\b|\b[1-9]\d* failed\b/.test(entry.tail ?? '');
  if (failed) stop('kpi:k1 had a failed test before its time limit');
  ok(`kpi:k1 stopped at its time limit after ${entry.seconds} s; it stays recorded as missed and now runs to its end`);
}

/** Before the step is committed only: the table of 1545 and its row, in the fixed local databases. */
async function undo1545() {
  const file = 'packages/db/migrations/tenant/1545_tax_nexus_alerts.sql';
  if (git('cat-file', '-e', `HEAD:${file}`).status === 0) stop(`${file} is committed: an applied migration is never edited`);
  const { databases, psql } = await import('../../tools/db/lib.mjs');
  const have = psql('select datname from pg_database').split('\n');
  for (const db of databases.filter((d) => have.includes(d))) {
    if (psql("select to_regclass('meta.schema_migrations') is not null", { db }) !== 't') continue;
    const row = "kind = 'tenant' and name like '1545_tax_nexus_alerts%'";
    if (psql(`select count(*) from meta.schema_migrations where ${row}`, { db }) === '0') continue;
    psql(`begin; drop table if exists tenant.tax_nexus_alerts; delete from meta.schema_migrations where ${row}; commit`, { db });
    console.log(`${db}: tenant.tax_nexus_alerts and its migration row are gone`);
  }
  ok('done; run pnpm db:migrate and pnpm db:migrate --target test');
}

function k4() {
  const { detail } = kpi('K4');
  if (!detail.includes('1545_tax_nexus_alerts')) stop(`the run did not apply 1545_tax_nexus_alerts under load: ${detail}`);
  ok(detail);
}

/** The titles the K1 suite gives this track's cases: hand-written, generated per procedure and per table. */
const OWN_CASE = /^(T15N case |tenant procedure finance\.nexus\.|tenant job finance\.nexus\.|tenant table tax_nexus)/;

/** A measurement for the report of T15NS09, no gate: exits 0 whatever the seconds are, 1 when the suite is red. */
async function k1own() {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const file = '.tmp/t15n-k1own.json';
  rmSync(join(root, file), { force: true });
  const from = Date.now();
  const { code, out } = await run('env', ['ERP_CONTRACT=1', 'pnpm', 'exec', 'vitest', 'run', '--config=tools/kpi/k1.vitest.config.ts', 'packages/server/test/isolation', '--reporter=json', `--outputFile=${file}`], true);
  const seconds = Math.round((Date.now() - from) / 1000);
  const { testResults: files = [] } = JSON.parse(read(file) ?? stop(`the suite left no report (exit ${code}): ${out.slice(-2000)}`));
  const sum = (cases) => Math.round(cases.reduce((ms, c) => ms + (c.duration ?? 0), 0) / 100) / 10;
  const own = files.flatMap((f) => f.assertionResults ?? []).filter((c) => OWN_CASE.test(c.title));
  if (own.length === 0) stop('the suite ran no case of this track');
  console.log(`isolation suite: ${seconds} s (acceptance limit of kpi:k1: 240 s)`);
  console.log(`Own K1 cases: ${sum(own)} s (${own.length} cases, summed over parallel workers)`);
  const slow = files.map((f) => ({ name: f.name.split('/').pop(), s: sum(f.assertionResults ?? []) })).sort((a, b) => b.s - a.s);
  for (const f of slow.slice(0, 5)) console.log(`  ${f.s} s ${f.name}`);
  if (code !== 0) stop(`the isolation suite exited ${code}`);
}

const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });

/** The line `- T15N <what>: ... <commit>` of the decisions, its commits merged into HEAD. */
function merged(what) {
  const line = text('docs/DECISIONS.md').split('\n').filter((l) => l.startsWith(`- T15N ${what}: `)).at(-1);
  if (!line) return [`docs/DECISIONS.md has no line "- T15N ${what}: ..."`];
  const shas = line.match(/\b[0-9a-f]{9,40}\b/g) ?? [];
  if (shas.length === 0) return [`the line "- T15N ${what}:" names no commit`];
  return shas.filter((sha) => git('merge-base', '--is-ancestor', sha, 'HEAD').status !== 0).map((sha) => `${sha} is not merged into HEAD`);
}

/** What each stage of the needs brings. Broad facts only: the exact names are the "Compare first" lists of the briefs. */
const STAGES = {
  tax: {
    migrations: ['1420', '1500', '1501', '1502'],
    tracks: ['T14K', 'T15K'],
    files: [
      'packages/api-contract/src/contract/finance.ts',
      'packages/server/src/procedures/finance.ts',
      'packages/server/test/isolation-inputs/finance.ts',
      'packages/permissions/test/matrix/part-15.test.ts',
    ],
    words: [
      ['packages/server/src/finance', ['registrationsOn']],
      ['packages/server/src/packs', ['requirePack', 'entityPack']],
    ],
  },
  invoices: {
    migrations: ['1512', '1540'],
    tracks: ['T15D', 'T15I', 'T15U'],
    files: ['packages/server/src/invoicing/post.ts', 'packages/server/src/invoicing/credit.ts'],
    words: [['templates/crm', ['buyer_region', 'buyer_country', 'net_total']]],
  },
};

/** What is missing of one stage; without its decision line the merge was not finished. */
function missingOf(stage) {
  const { migrations, tracks, files, words } = STAGES[stage];
  const why = merged(`needs ${stage}`);
  const names = readdirSync(join(root, 'packages/db/migrations/tenant'));
  for (const n of migrations) if (!names.some((f) => f.startsWith(`${n}_`))) why.push(`no tenant migration ${n}`);
  const reports = text('docs/BUILD_REPORT.md');
  const decisions = text('docs/DECISIONS.md');
  for (const t of tracks) {
    if (!new RegExp(`^## Final build, track ${t}\\b`, 'm').test(reports) && !decisions.includes(`## Final build, track ${t}`)) {
      why.push(`neither docs/BUILD_REPORT.md nor docs/DECISIONS.md has a section of track ${t}`);
    }
  }
  for (const file of files) if (read(file) === null) why.push(`${file} is missing`);
  for (const [dir, wanted] of words) {
    const found = existsSync(join(root, dir)) ? readdirSync(join(root, dir), { recursive: true }).map(String).filter((f) => /\.(ts|json)$/.test(f)) : [];
    const all = found.map((f) => read(`${dir}/${f}`)).join('\n');
    for (const w of wanted) if (!all.includes(w)) why.push(`${dir} does not hold ${w}`);
  }
  return why;
}

const planSteps = () => JSON.parse(text('autobuild/plan.json')).steps;
const doneSteps = () => {
  const { steps = {} } = JSON.parse(read('autobuild/state.json') ?? '{}');
  return planSteps().filter((s) => steps[s.id]?.status === 'done').map((s) => s.id);
};

/**
 * One protected path git does not know makes `git add` keep nothing, and the protection of the step falls
 * away silently. So each path is asked for as ab.mjs names it, in the index and not only on the disk.
 */
function unknownPaths(ids) {
  const known = new Map();
  const isKnown = (path) => {
    if (!known.has(path)) known.set(path, git('ls-files', '--', `:(top)${path}`).stdout.trim() !== '');
    return known.get(path);
  };
  return planSteps()
    .filter((s) => ids.includes(s.id))
    .flatMap((s) => (s.protect ?? []).filter((path) => !isKnown(path)).map((path) => `${s.id} protects ${path}, which git does not know: the merge that brings it is missing, or correct the plan`));
}

function needs() {
  const [stage] = args;
  if (!Object.hasOwn(STAGES, stage ?? '')) stop('usage: needs tax | needs invoices');
  // The paths: T15NS05a starts after the first merge, every later step after the second.
  const done = doneSteps();
  const later = planSteps().map((s) => s.id).filter((id) => !['T15NS03a', 'T15NS05a'].includes(id) && !done.includes(id));
  const why = stage === 'tax'
    ? [...missingOf('tax'), ...unknownPaths(['T15NS05a'])]
    : [...missingOf('tax'), ...missingOf('invoices'), ...unknownPaths(later)];
  if (why.length) stop(`waits for the orchestrator's merge: ${why.join('; ')}`);
  ok(stage === 'tax' ? 'T14K and T15K are in this branch' : 'T14K, T15K, T15D, T15I and T15U are in this branch');
}

function paths() {
  const all = planSteps().map((s) => s.id);
  const done = doneSteps();
  const ids = args.length ? args : all.filter((id) => !done.includes(id));
  for (const id of ids) if (!all.includes(id)) stop(`the plan has no step ${id}`);
  const why = unknownPaths(ids);
  if (why.length) stop(why.join('; '));
  ok(`every protected path of ${ids.join(', ')} is known to git`);
}

function ready() {
  const why = merged('merge');
  if (why.length) stop(`waits for the orchestrator: ${why.join('; ')}`);
  ok('main is merged here');
}

// ---------- the browser suite ----------

// Playwright writes error-context.md for a test that failed, not for one cut off by the time limit.
const filesNamed = (dir, name) =>
  existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(name)) : [];

/**
 * Ends what a suite killed at its time limit left running (the dev stack and its children run in
 * a process group of their own and would keep the ports). Only processes that carry the mark this
 * command put into the environment of its own run are touched.
 */
async function endLeftovers(mark) {
  const marked = () =>
    readdirSync('/proc').filter((pid) => {
      if (!/^\d+$/.test(pid) || Number(pid) === process.pid) return false;
      try {
        return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`T15N_E2E_RUN=${mark}`);
      } catch {
        return false;
      }
    });
  const signal = (name) => {
    for (const pid of marked()) {
      try {
        process.kill(Number(pid), name);
      } catch {
        // it ended by itself
      }
    }
  };
  signal('SIGTERM');
  for (let s = 0; s < 35 && marked().length > 0; s++) await new Promise((resolve) => setTimeout(resolve, 1000));
  signal('SIGKILL');
}

/**
 * `test:e2e` alone. It is run a second time only when it ended on its time limit and no test had
 * failed. After a failed test the gate's own rerun of a failed check stops here at once, so a
 * failed test is never retried within one attempt.
 */
async function e2e() {
  const state = JSON.parse(read('autobuild/state.json') ?? '{}').current ?? {};
  const key = `${state.id ?? 'none'}.${state.phase ?? ''}.${state.attempt ?? 0}`;
  const marker = join(root, '.tmp/t15n-e2e-failed');
  if (existsSync(marker) && readFileSync(marker, 'utf8').split('\n')[0] === key) {
    stop(`already failed in this attempt: ${readFileSync(marker, 'utf8').split('\n').slice(1).join(' ')}`);
  }
  const give = (why) => {
    mkdirSync(join(root, '.tmp'), { recursive: true });
    writeFileSync(marker, `${key}\n${why}`);
    stop(why);
  };
  rmSync(marker, { force: true });
  for (let n = 1; n <= 2; n++) {
    const started = Date.now();
    const mark = randomUUID();
    const r = spawnSync('pnpm', ['accept:run', '--only', 'test:e2e', '--strict'], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, T15N_E2E_RUN: mark },
    });
    if (r.status === 0) return ok(n === 1 ? 'passed' : 'passed on the second run; the first ended on time with no failed test');
    const entry = JSON.parse(read('docs/acceptance/suites.json') ?? '[]').find((s) => s.id === 'test:e2e');
    if (!entry || !(Date.parse(entry.at) >= started - 1000)) give('accept:run ended without an entry of this run');
    const failed =
      (entry.counts?.failed ?? 0) > 0 ||
      /\u2718|^\s*x\s+\d+ |\b\d+ (failed|flaky)\b/m.test(entry.tail ?? '') ||
      filesNamed(join(root, '.tmp/test-results'), 'error-context.md').length > 0;
    if (entry.timedOut !== true) give(`test:e2e ended "${entry.result}"; read its tail in docs/acceptance/suites.json`);
    await endLeftovers(mark);
    if (failed) give('test:e2e ran out of time and a test had failed; that is a failure, not a matter of time');
    console.error(`t15n e2e: run ${n} ended on the time limit with no failed test`);
  }
  give('test:e2e ended on its time limit twice, alone, with no failed test: time only');
}

// ---------- the documents ----------

/** The text of the section `heading`, up to the next heading of level 2. */
function section(file, heading) {
  const all = `\n${text(file)}`;
  const at = all.indexOf(`\n${heading}\n`);
  if (at < 0) stop(`${file} has no heading "${heading}"`);
  const rest = all.slice(at + heading.length + 1);
  const end = rest.indexOf('\n## ');
  return end < 0 ? rest : rest.slice(0, end);
}

/** The commit before this step: the builder's work is committed before the review. */
function docsBase() {
  const log = git('log', '--first-parent', '--format=%H %s');
  if (log.status !== 0) stop(`git log failed: ${log.stderr}`);
  const oldest = log.stdout.split('\n').filter((l) => /^\S+ T15NS11:/.test(l)).at(-1);
  return oldest ? `${oldest.split(' ')[0]}^` : 'HEAD';
}

function docs() {
  const wanted = [
    ['docs/ARCHITECTURE.md', '## Economic nexus per US state (track T15N)', [
      'tenant.tax_nexus_alerts', 'nexusFigures', 'finance.nexus', 'finance.nexus.list', 'finance.nexus.acknowledge', 'finance.nexus.check',
      'finance.nexus.reached', 'totals_hidden', 'gross_approximation', 'base_currency_not_usd', 'reversed', 'buyer_region', 'net_total_base',
      'registrationsOn', 'systemPolicy', 'period_from', 'invoicing_not_installed', 'Puerto Rico', 'notified_at', 'TUI11']],
    ['docs/RUNBOOK.md', '## Nexus alerts (track T15N)', [
      'finance.nexus', 'overrides.setFeature', 'plans.setFeature', 'finance.tax.registrations.create', 'finance.nexus.acknowledge',
      'Stripe', '1545', 'base_currency_not_usd', 'finance.nexus.check', 'invoicing_not_installed', 'QUERY_TOO_SLOW', 'PR']],
    ['docs/BUILD_REPORT.md', '## Final build, track T15N', [
      'KN2', 'KN3', 'K1', 'K2', 'K4', 'K6', 'KA', ...['01', '02', '03', '03a', '04', '05', '05a', '06', '07', '08', '09', '10', '11'].map((n) => `T15NS${n}`),
      'docs/contracts/tenancy.md', 'docs/contracts/permissions.md', 'system-importers.test.ts', 'KN3 large', 'Not verified', 'Deploy']],
  ];
  for (const [file, heading, words] of wanted) {
    const body = section(file, heading);
    const missing = words.filter((w) => !body.includes(w));
    if (missing.length) stop(`${file}, "${heading}" does not name: ${missing.join(', ')}`);
  }
  // Every existing line stays as it is, but the table cells tools/checks/report.mjs names.
  const diff = git('diff', '--unified=0', '--no-color', '--no-ext-diff', docsBase(), '--', 'docs');
  if (diff.status !== 0) stop(`git diff failed: ${diff.stderr}`);
  let file = '';
  let cells = 0;
  for (const line of diff.stdout.split('\n')) {
    if (line.startsWith('--- ')) file = line.slice(4).replace(/^a\//, '');
    else if (line.startsWith('-')) {
      const old = line.slice(1);
      if (file === 'docs/BUILD_REPORT.md' && old.startsWith('| ')) cells++;
      else stop(`${file}: an existing line was changed or removed: ${old.slice(0, 160)}`);
    }
  }
  if (cells > 8) stop(`docs/BUILD_REPORT.md: ${cells} existing table rows changed; only the cells report.mjs names may change (at most 8)`);
  ok('the documents hold their T15N text and nothing else changed');
}

const commands = { verify, wait, verified, beside, k1, 'k1-time-only': k1TimeOnly, undo1545, k1own, k4, needs, paths, ready, e2e, docs };
if (!Object.hasOwn(commands, cmd ?? '')) stop(`usage: ${Object.keys(commands).join(' | ')}`);
await commands[cmd]();
