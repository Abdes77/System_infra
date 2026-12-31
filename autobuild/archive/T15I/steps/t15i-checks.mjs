// Checks of the gates of track T15I; plain node, no dependency. Each prints one ok line, or what is wrong and exits 1.
// The full verify, the code tree and the browser suite follow autobuild/steps/t15k-checks.mjs of track T15K.
//   verify <id> [review]      starts one full `pnpm verify` detached, alone; log .tmp/<id>[-review]-verify.log
//   wait <id> [review]        waits up to 8.5 minutes for it and prints its last line
//   verified <id>             that run covers the code as it is now: exit 0, or time only (see `timeOnly`); or the report
//                             says `Verify: GitHub, every job green on <sha>` and it is so, on this code (order 1031)
//   report <id> [--owed] [<label>...]  report labels, the DECISIONS line, `Open:` in the review, the FABLE_OWED row
//   needs <id>                what other tracks must have brought, and the merge line, before the step
//   beside [<test path>...] [++ <command>...]...  typecheck, lint, check in one lane; beside it the tests, then each command in turn
//   alone <command>...        runs it while no side agent's test runs (K1, latency); also held by `verify` and `beside`
//   side <command>...         for a side agent: runs it while nothing of `alone` runs
//   contract <id> <file> [<path that must be allowed>]   the record line of a frozen file
//   balance                   no test posts past the helper that checks the balance (KI2)
//   kinv <id>                 runs KI1; fails for a wrong or missing measurement, never for a missed target
//   k4                        the last K4 run applied 1520 and 1521 under load
//   suite <suite id>          accept:run of one suite; stopped by its time limit only: the same command to its end
//   ready                     main is merged, the K6 start reading T15IMAIN is there
//   k6                        shell size against T15IMAIN (navigation has its own absolute target in K6)
//   retention                 payments kept at a deletion once S5a of T15D is in the tree, else the waiting line; T12I's mark
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const self = fileURLToPath(import.meta.url);
const [cmd, ...args] = process.argv.slice(2);
const stop = (message) => {
  console.error(`t15i ${cmd ?? ''}: ${message}`);
  process.exit(1);
};
const ok = (message) => console.log(`t15i ${cmd}: ${message}`);
const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null);
const text = (file) => read(file) ?? stop(`${file} is missing`);
const lines = (file) => text(file).split('\n');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const tests = 'packages/server/test/invoicing';
const stepId = (id) => (/^T15IS\d\d[a-z]?$/.test(id ?? '') ? id : stop('usage: <step id> such as T15IS06'));

function run(command, argv, { quiet = false, env } = {}) {
  return new Promise((done) => {
    let out = '';
    const child = spawn(command, argv, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    const take = (stream, to) =>
      stream.on('data', (d) => {
        out += d;
        if (!quiet) to.write(d);
      });
    take(child.stdout, process.stdout);
    take(child.stderr, process.stderr);
    child.on('error', (e) => done({ code: 127, out: `${out}${e}` }));
    child.on('close', (code) => done({ code: code ?? 1, out }));
  });
}

// ---------- one machine, two agents ----------

/** Shared by every worktree of the repository. A mark of a process that is gone does not count. */
function marksDir() {
  const dir = spawnSync('git', ['rev-parse', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  const marks = join(resolve(root, dir), 't15i-runs');
  mkdirSync(marks, { recursive: true });
  return marks;
}
function marked(kind) {
  const dir = marksDir();
  return readdirSync(dir).filter((name) => {
    const m = /^(alone|side)-(\d+)$/.exec(name);
    if (!m || m[1] !== kind || Number(m[2]) === process.pid) return false;
    try {
      process.kill(Number(m[2]), 0);
      return true;
    } catch {
      rmSync(join(dir, name), { force: true });
      return false;
    }
  });
}
const markOf = (kind) => join(marksDir(), `${kind}-${process.pid}`);
const unmark = (kind) => rmSync(markOf(kind), { force: true });

/** Announces first, then waits: a side agent starts nothing new from here on. */
async function takeAlone() {
  const before = marked('alone');
  writeFileSync(markOf('alone'), '');
  while (marked('side').length > 0 || marked('alone').some((m) => before.includes(m))) await sleep(2000);
}
async function withAlone(work) {
  await takeAlone();
  try {
    return await work();
  } finally {
    unmark('alone');
  }
}
async function alone() {
  if (args.length === 0) stop('usage: alone <command>...');
  const { code } = await withAlone(() => run(args[0], args.slice(1)));
  process.exit(code);
}
async function side() {
  if (args.length === 0) stop('usage: side <command>...');
  for (;;) {
    while (marked('alone').length > 0) await sleep(2000);
    writeFileSync(markOf('side'), '');
    if (marked('alone').length === 0) break;
    unmark('side');
  }
  const { code } = await run(args[0], args.slice(1));
  unmark('side');
  process.exit(code);
}

// ---------- the full verify ----------

/** The tree id of everything git would keep, outside `autobuild` and `docs`, as it is on disk now. */
function codeTree() {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const index = join(root, `.tmp/t15i-index-${process.pid}`);
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: root, env: { ...process.env, GIT_INDEX_FILE: index }, encoding: 'utf8' });
    if (r.status !== 0) stop(`git ${a[0]} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  try {
    const own = spawnSync('git', ['rev-parse', '--git-path', 'index'], { cwd: root, encoding: 'utf8' }).stdout.trim();
    copyFileSync(resolve(root, own), index);
    git('rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', 'autobuild', 'docs');
    git('add', '-A', '--', '.', ':(exclude)autobuild', ':(exclude)docs');
    return git('write-tree');
  } finally {
    rmSync(index, { force: true });
  }
}
function runOf(id, who) {
  stepId(id);
  if (who !== undefined && who !== 'review') stop(`usage: ${cmd} <step id> [review]`);
  const base = `.tmp/${id}${who ? '-review' : ''}-verify`;
  return { log: `${base}.log`, json: `${base}.json`, report: `autobuild/reports/${id}${who ? '.review' : ''}.md` };
}
const lastLine = (body) => body.trimEnd().split('\n').pop();
const END = /^exit (\d+) in (\d+) s$/;

function verify() {
  const { log, json } = runOf(...args);
  const now = read(log);
  if (now !== null && !END.test(lastLine(now)) && Date.now() - statSync(join(root, log)).mtimeMs < 600_000) {
    stop(`a run into ${log} is going on; use wait`);
  }
  mkdirSync(join(root, '.tmp'), { recursive: true });
  rmSync(join(root, json), { force: true });
  writeFileSync(join(root, log), `tree ${codeTree()}\n`);
  // The report of the tests is kept: `.tmp/verify` is emptied by the next run.
  const script = `s=$(date +%s); node "${self}" alone pnpm verify >> ${log} 2>&1; c=$?; cp .tmp/verify/vitest.json ${json} 2>/dev/null; echo "exit $c in $(( $(date +%s) - s )) s" >> ${log}`;
  spawn('bash', ['-c', script], { cwd: root, detached: true, stdio: 'ignore' }).unref();
  ok(`started; log ${log}`);
}
async function wait() {
  const { log } = runOf(...args);
  const until = Date.now() + 510_000;
  while (!END.test(lastLine(text(log))) && Date.now() < until) await sleep(5000);
  console.log(lastLine(text(log)));
}

/** Tests of other tracks that fail now and then on a time limit (the briefs name them). */
const KNOWN = [
  ['packages/server/test/request-path/request-path.test.ts', /a locked tenant answers 402/],
  ['packages/server/test/isolation/print.test.ts', /case 8/],
  ['tools/db/prune-test-tenants.test.ts', /./],
  ['packages/db/test/snapshot.test.ts', /./],
  ['packages/server/test/inbox/ai/kpi.test.ts', /KINB9/],
];
const TIMED_OUT = /^(TestTimeoutError: |Error: )?(Test|Hook) timed out in \d+ ?ms/;
const OWN = /invoicing|part-15-invoicing/;

/**
 * The files to run alone when every failure of that run is a matter of time: a test of KNOWN, or one
 * outside this track whose every message is Vitest's own time-out. A reason instead for anything else.
 */
function timeOnly(json) {
  const body = read(json);
  if (body === null) return { why: 'the run left no test report: it did not reach the end of the tests' };
  const files = new Set();
  for (const file of JSON.parse(body).testResults ?? []) {
    const name = file.name.replace(`${root}/`, '');
    const failed = (file.assertionResults ?? []).filter((a) => a.status === 'failed');
    if (file.status === 'failed' && failed.length === 0) return { why: `${name} failed outside a test` };
    for (const a of failed) {
      const title = a.fullName ?? a.title;
      const known = KNOWN.some(([path, re]) => path === name && re.test(title));
      const messages = a.failureMessages ?? [];
      const slow = !OWN.test(name) && messages.length > 0 && messages.every((m) => TIMED_OUT.test(m));
      if (!known && !slow) return { why: `${name}, "${title}" failed, and not on time` };
      files.add(name);
    }
  }
  return files.size > 0 ? { files: [...files] } : { why: 'no test failed, so something else did' };
}

/** Vitest's JSON report leaves out errors outside a test; the log counts them (`Errors  3 errors`). */
const unhandled = (log) => /^(?:\x1b\[\d+m|\s)*Errors(?:\x1b\[\d+m|\s)+\d+ errors?/m.test(log);

// The jobs of .github/workflows/ci.yml that together are the whole run (order 1031 of the board, 29 December 2026).
const GITHUB_JOBS = [
  'static',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `tests (${n})`),
  'verify',
  ...[1, 2, 3].map((n) => `browser (${n})`),
  'second-factor',
  'e2e',
];

/** Why GitHub's run on this commit does not stand for the whole verify of the code as it is now; empty when it does. */
function githubWhy(sha) {
  const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' });
  if (git('cat-file', '-e', `${sha}^{commit}`).status !== 0) return [`${sha} is no commit here`];
  const differ = git('diff', '--name-only', `${sha}^{tree}`, codeTree()).stdout.split('\n').filter((f) => f && !/^(autobuild|docs)\//.test(f));
  const why = differ.length ? [`the code differs from ${sha}: ${differ.slice(0, 5).join(', ')}`] : [];
  const r = spawnSync('gh', ['api', `repos/Abdes77/System_infra/commits/${sha}/check-runs?per_page=100`], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return [...why, `GitHub's checks of ${sha} could not be read: ${r.stderr.trim()}`];
  const runs = JSON.parse(r.stdout).check_runs.filter((c) => c.app?.slug === 'github-actions');
  for (const name of GITHUB_JOBS) {
    const last = runs.filter((c) => c.name === name).sort((x, y) => y.id - x.id)[0];
    if (last?.conclusion !== 'success') why.push(`GitHub's job "${name}" on ${sha}: ${last?.conclusion ?? last?.status ?? 'missing'}`);
  }
  return why;
}

async function verified() {
  const id = stepId(args[0]);
  const now = codeTree();
  const why = [];
  for (const report of [`autobuild/reports/${id}.review.md`, `autobuild/reports/${id}.md`]) {
    const sha = /^Verify: GitHub, every job green on ([0-9a-f]{40})$/m.exec(read(report) ?? '')?.[1];
    if (!sha) continue;
    const not = githubWhy(sha);
    if (not.length === 0) return ok(`every job of GitHub is green on ${sha}, which holds this code`);
    why.push(...not);
  }
  for (const who of [undefined, 'review']) {
    const { log, json, report } = runOf(id, who);
    const body = read(log);
    if (body === null) {
      why.push(`${log} is missing`);
      continue;
    }
    const end = END.exec(lastLine(body));
    if (!end) why.push(`${log} has not ended`);
    else if (body.split('\n', 1)[0] !== `tree ${now}`) why.push(`${log} is stale: files outside autobuild/ and docs/ changed since that run began`);
    else if (end[1] === '0') {
      if (!(read(report) ?? '').split('\n').includes(`Verify: exit 0 in ${end[2]} s`)) why.push(`${report} lacks the line "Verify: exit 0 in ${end[2]} s"`);
      else return ok(`the full pnpm verify of this code exited 0 in ${end[2]} s (${log})`);
    } else {
      const { files, why: reason } = unhandled(body) ? { why: 'errors outside a test, which are never a matter of time' } : timeOnly(json);
      const want = `Verify: exit ${end[1]} in ${end[2]} s, time only`;
      if (reason) why.push(`${log} ended with ${end[1]}: ${reason}`);
      else if (!(read(report) ?? '').split('\n').some((l) => l.startsWith(want))) why.push(`${report} lacks the line "${want}: <tests>"`);
      else if (!lines('docs/DECISIONS.md').some((l) => l.startsWith(`- ${id}: verify time only:`))) why.push(`docs/DECISIONS.md lacks the line "- ${id}: verify time only: <tests>"`);
      else {
        const r = await withAlone(() => run('pnpm', ['test', ...files]));
        if (r.code === 0) return ok(`the full verify failed on time only; ${files.join(', ')} passed alone just now`);
        why.push(`${files.join(', ')} also failed alone: not a matter of time`);
      }
    }
  }
  stop(why.join('; '));
}

// ---------- reports ----------

function report() {
  const id = stepId(args[0]);
  const rest = args.slice(1);
  const why = [];
  const own = text(`autobuild/reports/${id}.md`).split('\n');
  for (const label of rest.filter((a) => a !== '--owed')) {
    if (!own.some((l) => l.startsWith(label))) why.push(`the report has no line starting "${label}"`);
  }
  if (!lines('docs/DECISIONS.md').some((l) => l.startsWith(`- ${id}:`))) why.push(`docs/DECISIONS.md has no line "- ${id}:"`);
  const review = read(`autobuild/reports/${id}.review.md`);
  if (review !== null && !/^Open: \S/m.test(review)) why.push('the review report has no line "Open: <note>" or "Open: none"');
  if (rest.includes('--owed') && !text('autobuild/FABLE_OWED.md').includes(`| T15I | ${id} |`)) why.push(`autobuild/FABLE_OWED.md has no row T15I, ${id}`);
  if (why.length) stop(why.join('; '));
  ok(`report, decision line${review === null ? '' : ', review'} of ${id}`);
}

function contract() {
  const [id, file, allowed] = args;
  stepId(id);
  if (!file) stop('usage: contract <step id> <frozen file> [<allowed path>]');
  if (!lines('docs/DECISIONS.md').some((l) => l.startsWith('- CONTRACT ') && l.includes(`file: \`${file}\``) && l.includes(id))) {
    stop(`docs/DECISIONS.md has no line - CONTRACT for ${file} with ${id}`);
  }
  if (allowed && !text('packages/permissions/test/contract/system-importers.allow.json').includes(allowed)) stop(`system-importers.allow.json does not name ${allowed}`);
  const r = spawnSync('node', ['tools/checks/frozen.mjs'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) stop(`tools/checks/frozen.mjs failed: ${r.stdout}${r.stderr}`);
  ok(`${file} recorded with ${id}`);
}

// ---------- what other tracks bring ----------

const holds = (file, re) => re.test(read(file) ?? '');
const migration = (n) => readdirSync(join(root, 'packages/db/migrations/tenant')).find((f) => f.startsWith(`${n}_`));
const inTree = (word, path) => spawnSync('git', ['grep', '-qF', word, '--', path], { cwd: root }).status === 0;
const mergeLine = (n) => lines('docs/DECISIONS.md').filter((l) => l.startsWith(`- T15I merge${n}: `)).at(-1);

const FACTS = {
  T15K: () => [
    ['finance/registrations.ts', existsSync(join(root, 'packages/server/src/finance/registrations.ts'))],
    ['storedVatCheck', holds('packages/server/src/finance/vat.ts', /storedVatCheck/)],
    ['packCodesAt', holds('packages/server/src/finance/tax.ts', /packCodesAt/)],
    ['feature finance.tax', holds('packages/config/src/features.ts', /'finance\.tax'/)],
    ['requirePack', inTree('requirePack', 'packages/server/src/packs')],
  ],
  tables: () => [
    ['migration 1510', migration('1510')],
    ['migration 1511', migration('1511')],
    ['migration 1512', migration('1512')],
    ['period_guard', migration('1510') && holds(`packages/db/migrations/tenant/${migration('1510')}`, /period_guard/)],
  ],
  documents: () => [
    ['registry of typed tables', holds('packages/records/src/model/typed-tables.ts', /fieldOfColumn/)],
    ['system writes', ['lockDocument', 'readChildren', 'writeSystemColumns', 'replaceSystemRows', 'insertSystemRows', 'takePostingNumber'].every((n) => holds('packages/records/src/store/documents.ts', new RegExp(n)))],
    ['posted_tax_code (1514 and the registry)', inTree('posted_tax_code', 'packages/db/migrations/tenant') && inTree('posted_tax_code', 'packages/records/src/model')],
    ['assertPeriodOpen', holds('packages/server/src/finance/periods.ts', /assertPeriodOpen/)],
    ['the token {FY}', holds('packages/records/src/model/pattern.ts', /FY/)],
    ['named actions (T12D)', holds('packages/records/src/store/actions.ts', /export async function allows/)],
  ],
};
/** The three facts of T15D that posting stands on; the merge line names the test that proves each. */
const PROOFS = [
  ['line tax code', /tax_code|user field/i],
  ['parent first', /deadlock|parent/i],
  ['period lock', /race|assertPeriodOpen/i],
];
const NEEDS = {
  T15IS05b: ['1', 'T15K'],
  T15IS02b: ['2a', 'tables'],
  T15IS05c: ['2a', 'tables'],
  T15IS01b: ['2b', 'tables', 'documents'],
  T15IS14: ['2b', 'documents'],
  T15IS04: ['2b', 'T15K', 'documents'],
  T15IS06: ['2b', 'T15K', 'documents'],
};
function needs() {
  const [merge, ...facts] = NEEDS[stepId(args[0])] ?? stop(`no needs are listed for ${args[0]}`);
  const why = facts.flatMap((f) => FACTS[f]().filter(([, there]) => !there).map(([name]) => `${name} is not in the tree`));
  const line = mergeLine(merge);
  if (!line) why.push(`docs/DECISIONS.md has no line "- T15I merge${merge}: "`);
  else if (merge === '2b') {
    for (const [name, re] of PROOFS) {
      const file = new RegExp(`${name}: \`([^\`]+\\.test\\.ts)\``).exec(line)?.[1];
      if (!file) why.push(`the line merge2b does not name the test that proves "${name}"`);
      else if (!holds(file, re)) why.push(`${file} is missing or says nothing of "${name}"`);
    }
  }
  if (why.length) stop(`waits: ${why.join('; ')} (autobuild/steps/NEEDS.md)`);
  ok(`merge ${merge} is done and holds ${facts.join(', ')}`);
}

const k6Rows = (step) =>
  [...text('docs/KPI_LOG.md').matchAll(new RegExp(`^\\| \\S+ \\| ${step} \\| K6 \\| navigation p95 ([\\d.]+) ms; shell ([\\d.]+) kB`, 'gm'))];
function ready() {
  const line = mergeLine('3') ?? stop('waits for main: docs/DECISIONS.md has no line "- T15I merge3: main <commit> ..."');
  const sha = /^- T15I merge3: main ([0-9a-f]{7,40})\b/.exec(line)?.[1] ?? stop('the line merge3 names no commit of main');
  if (spawnSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { cwd: root }).status !== 0) stop(`main ${sha} is not merged into HEAD`);
  const start = k6Rows('T15IMAIN').at(-1) ?? stop('docs/KPI_LOG.md has no K6 row T15IMAIN');
  if (!line.includes(`T15IMAIN ${start[2]} kB`)) stop(`the line merge3 does not say "T15IMAIN ${start[2]} kB": take a new reading with every merge of main`);
  for (const f of ['T15K', 'tables', 'documents']) for (const [name, there] of FACTS[f]()) if (!there) stop(`${name} is not in the merged tree`);
  ok(line.slice(0, 300));
}

// ---------- the static checks beside the tests ----------

/** As `pnpm verify` does it: `ensure` first, then one lane of typecheck, lint, check beside the lane of the tests. */
async function beside() {
  const lane = [[]];
  for (const a of args) a === '++' ? lane.push([]) : lane.at(-1).push(a);
  const [paths, ...then] = lane;
  if (then.some((c) => c.length === 0)) stop('usage: beside [<test path>...] [++ <command>...]...');
  for (const path of paths) if (!existsSync(join(root, path))) stop(`${path} does not exist`);
  const failed = [];
  await withAlone(async () => {
    if ((await run('node', ['tools/db/ensure.mjs'])).code !== 0) return failed.push('node tools/db/ensure.mjs');
    const fixed = async () => {
      for (const name of ['typecheck', 'lint', 'check']) {
        const { code, out } = await run('pnpm', [name], { quiet: true });
        if (code !== 0) failed.push(`pnpm ${name} (exit ${code})\n${out.slice(-6000)}`);
      }
    };
    const database = async () => {
      for (const c of [...(paths.length ? [['pnpm', 'test', ...paths]] : []), ...then]) {
        const { code } = await run(c[0], c.slice(1));
        if (code !== 0) failed.push(`${c.join(' ')} (exit ${code})`);
      }
    };
    await Promise.all([fixed(), database()]);
  });
  if (failed.length) stop(`failed:\n${failed.join('\n')}`);
  ok(`typecheck, lint, check${paths.length ? ' and the tests' : ''}${then.map((c) => `, ${c.join(' ')}`).join('')} passed`);
}

// ---------- readings ----------

function balance() {
  const posts = /postInvoice\(|documents\.post['"]|documents\/post\b|documents\.post\(/;
  const past = readdirSync(join(root, tests)).filter((f) => f.endsWith('.test.ts') && posts.test(text(`${tests}/${f}`)));
  if (past.length) stop(`${past.join(', ')} post past the helper of ${tests}/support.ts`);
  if (!holds(`${tests}/support.ts`, /expectBalanced/)) stop(`${tests}/support.ts has no expectBalanced`);
  ok('every posting of the tests goes through the helper that checks the balance');
}

async function kinv() {
  const id = stepId(args[0]);
  const { code, out } = await withAlone(() => run('pnpm', ['test', `${tests}/post-latency.test.ts`], { env: { ERP_KINV: '1' } }));
  if (code !== 0) stop('the latency test failed: a posting went wrong');
  const m = [...out.matchAll(/KINV1 p95=([\d.]+) max=([\d.]+) n=100\b/g)].at(-1) ?? stop('no line "KINV1 p95=<ms> max=<ms> n=100": nothing was measured');
  if (!new RegExp(`^\\| \\S+ \\| ${id} \\| KINV1 \\| [^|]*\\d[^|]* \\| target (met|missed)`, 'm').test(text('docs/KPI_LOG.md'))) {
    stop(`docs/KPI_LOG.md has no row ${id} | KINV1 with a value and "target met" or "target missed"`);
  }
  ok(`p95 ${m[1]} ms: target ${Number(m[1]) <= 800 ? 'met' : 'MISSED (800 ms); reported, it stops nothing'}`);
}

function k4() {
  const { detail = '' } = JSON.parse(text('autobuild/kpi.json')).K4 ?? {};
  const held = detail.split('applied under load:')[1] ?? '';
  const missing = ['1520_', '1521_', '4175_'].filter((n) => !held.includes(n));
  if (missing.length) stop(`the run did not apply ${missing.join(' and ')} under load: ${detail}`);
  ok(detail);
}

function k6() {
  const start = k6Rows('T15IMAIN').at(-1) ?? stop('docs/KPI_LOG.md has no K6 row T15IMAIN');
  const { value, pass, detail } = JSON.parse(text('autobuild/kpi.json')).K6 ?? stop('no K6 reading');
  if (pass !== true) stop(`K6 misses its own target: ${detail}`);
  const grown = Math.round((value.shellKb - Number(start[2])) * 100) / 100;
  if (grown > 1 && !lines('docs/DECISIONS.md').some((l) => l.startsWith(`- T15IS19: K6 ${value.shellKb} kB`))) {
    stop(`the shell grew ${grown} kB over T15IMAIN (${start[2]}), and no line "- T15IS19: K6 ${value.shellKb} kB: <cause>" says why`);
  }
  ok(`shell ${value.shellKb} kB (start ${start[2]}); navigation p95 ${value.navP95Ms} ms, judged by its own target`);
}

// ---------- a suite of the acceptance ----------

/** Ends what a suite killed at its time limit left running: only processes with the mark of this command's own run. */
async function endLeftovers(mark) {
  const left = () =>
    readdirSync('/proc').filter((pid) => {
      if (!/^\d+$/.test(pid) || Number(pid) === process.pid) return false;
      try {
        return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`T15I_RUN=${mark}`);
      } catch {
        return false;
      }
    });
  const signal = (name) => {
    for (const pid of left()) {
      try {
        process.kill(Number(pid), name);
      } catch {
        // it ended by itself
      }
    }
  };
  signal('SIGTERM');
  for (let s = 0; s < 35 && left().length > 0; s++) await sleep(1000);
  signal('SIGKILL');
}

const FULL = { 'kpi:k1': ['kpi:k1', '--gate'], 'kpi:k2': ['kpi:k2', '--gate'], 'kpi:k4': ['kpi:k4', '--gate'], 'kpi:k6': ['kpi:k6', '--gate'], 'test:a11y': ['test:a11y'], 'test:e2e': ['test:e2e'] };

/**
 * The form of T14KS07a (autobuild/CHAIN_C.md difference 5): a suite that its limit stopped, with no failed test, stays
 * recorded as not met and then runs to its end, which must pass. A failed test fails, and is not run again in this attempt.
 */
async function suite() {
  const id = args[0];
  if (!FULL[id]) stop(`usage: suite ${Object.keys(FULL).join(' | ')}`);
  const state = JSON.parse(read('autobuild/state.json') ?? '{}').current ?? {};
  const key = `${state.id ?? 'none'}.${state.phase ?? ''}.${state.attempt ?? 0}`;
  const marker = join(root, `.tmp/t15i-${id.replace(':', '-')}-failed`);
  const [was, ...because] = existsSync(marker) ? readFileSync(marker, 'utf8').split('\n') : [];
  if (state.id && was === key) stop(`already failed in this attempt: ${because.join(' ')}`);
  const give = (why) => {
    mkdirSync(join(root, '.tmp'), { recursive: true });
    writeFileSync(marker, `${key}\n${why}`);
    unmark('alone');
    stop(why);
  };
  rmSync(marker, { force: true });
  await takeAlone();
  const started = Date.now();
  const mark = randomUUID();
  const { code } = await run('pnpm', ['accept:run', '--only', id, '--strict'], { env: { T15I_RUN: mark } });
  const { minPassed } = JSON.parse(text('tools/accept/suites.json')).suites.find((s) => s.id === id);
  const done = (message) => {
    unmark('alone');
    ok(message);
  };
  if (code === 0) return done(`${id} passed`);
  const entry = JSON.parse(read('docs/acceptance/suites.json') ?? '[]').find((s) => s.id === id);
  if (!entry || !(Date.parse(entry.at) >= started - 1000)) give(`accept:run left no entry of ${id}`);
  if (entry.timedOut !== true) give(`${id} ended "${entry.result}"; read its tail in docs/acceptance/suites.json`);
  await endLeftovers(mark);
  const failed = (entry.counts?.failed ?? 0) > 0 || /\u2718|^\s*[x\u00d7]\s|\b[1-9]\d* (failed|flaky)\b/m.test(entry.tail ?? '');
  if (failed) give(`${id} ran out of time and a test had failed: a failure, not a matter of time`);
  console.error(`t15i suite: ${id} was stopped at its limit of ${entry.seconds} s with no failed test; it now runs to its end`);
  const full = await run('pnpm', FULL[id]);
  if (full.code !== 0) give(`${id} failed when it ran to its end`);
  if (minPassed) {
    const passed = [...full.out.matchAll(/\b(\d+) passed\b/g)].reduce((n, m) => n + Number(m[1]), 0);
    if (passed < minPassed || /\b[1-9]\d* (skipped|flaky|did not run)\b/.test(full.out)) give(`${id}: ${passed} passed, want ${minPassed} and none skipped or flaky`);
  }
  done(`${id} passed when run to its end; the suite stays recorded as not met: time only (${entry.seconds} s)`);
}

/** `node tools/accept/run.mjs --floor`, but a browser suite recorded as stopped by its limit was counted by `suite`. */
function floor() {
  const r = spawnSync('node', ['tools/accept/run.mjs', '--floor'], { cwd: root, encoding: 'utf8' });
  if (r.status === 0) return ok('floor ok');
  const slow = JSON.parse(text('docs/acceptance/suites.json')).filter((s) => ['test:e2e', 'test:a11y'].includes(s.id) && s.timedOut === true).map((s) => s.id);
  const other = `${r.stdout}${r.stderr}`.split('\n').filter((l) => l.startsWith('  ') && !slow.some((id) => l.includes(id)));
  if (slow.length === 0 || other.length > 0) stop(`${r.stdout}${r.stderr}`);
  ok(`${slow.join(', ')}: recorded as not met on time only; its count was checked when it ran to its end`);
}

// ---------- retention and erasure (design section 10) ----------

/**
 * T15D's step S5a keeps the posted documents with their files. This track adds the payments, and only once S5a
 * is in the tree: its migration sets the check of the kinds anew and would drop a kind added before it. Run it
 * after every merge: it turns red when S5a has come and the payments are not kept yet.
 */
function retention() {
  const why = [];
  const decided = (start) => lines('docs/DECISIONS.md').some((l) => l.startsWith(start));
  const kept = 'packages/server-admin/src/lifecycle/retained.ts';
  const platform = 'packages/db/migrations/platform';
  // Only the list itself counts, not a comment that names a table.
  const list = /RETAINED_ON_DELETION[^=]*=\s*(\[[\s\S]*?\]);/.exec(text(kept))?.[1] ?? stop(`${kept} has no list RETAINED_ON_DELETION`);
  const entries = (list.match(/\{[^}]*\}/g) ?? []).map((e) => ({ kind: /\bkind: '([^']+)'/.exec(e)?.[1], table: /\btable: '([^']+)'/.exec(e)?.[1] }));
  const payments = entries.find((e) => e.table === 'invoicing_payments');
  // As plain rows these would bring drafts along and keep every document twice.
  for (const table of ['rt_invoice', 'rt_invoice_line', 'rt_invoice_tax', 'document_renders', 'period_locks']) {
    if (entries.some((e) => e.table === table)) why.push(`${kept} lists ${table}: S5a of T15D keeps the documents, not this list`);
  }
  const places = [platform, 'packages/server-admin/src/lifecycle'].filter((path) => inTree('documentfiles', path));
  const s5a = places.length === 2;
  if (places.length === 1) why.push(`only ${places[0]} knows the kind documentfiles: S5a of T15D is in the tree in part`);
  if (s5a) {
    if (!payments) why.push(`S5a of T15D is in the tree, but ${kept} does not keep invoicing_payments (T15IS17b)`);
    else {
      // The last migration that sets the check decides which kinds the table takes.
      const last = readdirSync(join(root, platform))
        .filter((f) => f.endsWith('.sql') && /add\s+constraint\s+retained_archives_kind_check/i.test(text(`${platform}/${f}`)))
        .sort()
        .at(-1);
      const takes = last ? text(`${platform}/${last}`) : '';
      // Each such migration writes the whole list: a kind of another track that it leaves out is refused from then on.
      for (const kind of ['audit', 'documents', 'documentfiles', ...entries.map((e) => e.kind)]) {
        if (!takes.includes(`'${kind}'`)) why.push(`${last ?? 'no migration'} does not let platform.retained_archives take the kind ${kind}`);
      }
    }
  } else {
    if (payments) why.push(`${kept} names invoicing_payments before S5a of T15D is in the tree`);
    if (!decided('- T15IS17: waits for S5a of T15D:')) why.push('S5a of T15D is not in the tree: docs/DECISIONS.md needs the line "- T15IS17: waits for S5a of T15D: ..."');
  }
  if (inTree('retainOnErasure', 'packages/config/src')) {
    for (const t of ['invoice', 'invoice_line', 'invoice_tax']) {
      if (!holds(`templates/crm/objects/${t}.json`, /"retainOnErasure": true/)) why.push(`the type ${t} is not marked retainOnErasure`);
    }
  } else if (!decided('- T15IS17: owed to T12I:')) why.push('T12I is not merged: docs/DECISIONS.md needs the line "- T15IS17: owed to T12I: ..."');
  if (why.length) stop(why.join('; '));
  ok(s5a ? 'documents and payments are kept when a workspace is deleted; erasure is set or written down as owed' : 'the payments wait for S5a of T15D, as written down: no workspace gets posting before it is in main');
}

const commands = { verify, wait, verified, report, needs, beside, alone, side, contract, balance, kinv, k4, suite, floor, ready, k6, retention };
if (!Object.hasOwn(commands, cmd ?? '')) stop(`usage: ${Object.keys(commands).join(' | ')}`);
for (const name of ['SIGINT', 'SIGTERM']) {
  process.on(name, () => {
    unmark('alone');
    unmark('side');
    process.exit(1);
  });
}
await commands[cmd]();
