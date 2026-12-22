// Checks of the gates of track T14K; plain node, no dependency. Every command exits 1 with a
// message when its fact does not hold. <id> is a step id (T14KS01 ...); `review` names the
// reviewer's own run, which has its own log.
//   verify <id> [review]    starts a full `pnpm verify` detached; the log is .tmp/<id>[-review]-verify.log
//   wait <id> [review]      waits up to 8.5 minutes for that run and prints its last line
//   verified <id>           a full verify of the code as it is now exited 0 and is in the report
//   beside <test path>...   typecheck, lint and check in one lane beside `pnpm test <paths>`
//   k1 <tables> <procedures>  coverage of the last K1 reading
//   k4                      the last K4 run applied 1420 under load
//   k6                      the last K6 reading against the start reading of T14KS01
//   e2e                     the browser suite; run again only when it ended on time with no failed test
//   docs                    what T14KS08 must have written
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
const stop = (message) => {
  console.error(`t14k ${cmd ?? ''}: ${message}`);
  process.exit(1);
};
const ok = (message) => console.log(`t14k ${cmd}: ${message}`);
const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null);
const text = (file) => read(file) ?? stop(`${file} is missing`);

// ---------- the full verify ----------

/** The tree id of everything git would keep, outside `autobuild` and `docs`, as it is on disk now. */
function codeTree() {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const index = join(root, `.tmp/t14k-index-${process.pid}`);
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
  if (!/^T14KS\d\d[a-z]?$/.test(id ?? '') || (who !== undefined && who !== 'review')) {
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
  for (const [log, report] of [
    [`.tmp/${id}-verify.log`, `autobuild/reports/${id}.md`],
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

/** As `pnpm verify` does it: ensure alone, then the static lane beside the tests. All must exit 0. */
async function beside() {
  if (args.length === 0) stop('usage: beside <test path>...');
  for (const path of args) if (!path.startsWith('-') && !existsSync(join(root, path))) stop(`${path} does not exist`);
  if ((await run('node', ['tools/db/ensure.mjs'])).code !== 0) stop('node tools/db/ensure.mjs failed');
  const lane = async () => {
    const bad = [];
    for (const name of ['typecheck', 'lint', 'check']) {
      const { code, out } = await run('pnpm', [name], true);
      if (code !== 0) bad.push({ name: `pnpm ${name}`, code, out });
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
  const [tables, procedures] = args.map(Number);
  if (!(tables > 0 && procedures > 0)) stop('usage: k1 <tables> <procedures>');
  const { detail } = kpi('K1');
  for (const [name, least] of [['tenant tables', tables], ['tenant procedures', procedures]]) {
    const m = new RegExp(`${name} covered (\\d+) of (\\d+)`).exec(detail);
    if (!m) stop(`the K1 reading does not say "${name} covered": ${detail}`);
    if (m[1] !== m[2]) stop(`${name}: ${m[1]} of ${m[2]} covered`);
    if (Number(m[1]) < least) stop(`${name}: ${m[1]} covered, want at least ${least}`);
  }
  ok(detail);
}

/** Passes only when the last accept:run stopped K1 at its time limit; the gate then runs K1 to its end. */
function k1TimeOnly() {
  const entry = JSON.parse(text('docs/acceptance/suites.json')).find((s) => s.id === 'kpi:k1');
  if (!entry || Date.now() - Date.parse(entry.at) > 600_000) stop('no fresh kpi:k1 entry in docs/acceptance/suites.json');
  if (entry.timedOut !== true) stop(`kpi:k1 ended "${entry.result}" and not on time: that is a failure`);
  if ((entry.counts?.failed ?? 0) > 0) stop('kpi:k1 had a failed test before its time limit');
  ok(`kpi:k1 stopped at its time limit after ${entry.seconds} s; it stays recorded as missed and now runs to its end`);
}

function k4() {
  const { detail } = kpi('K4');
  if (!detail.includes('1420_money_country_packs')) {
    stop(`the run did not apply 1420_money_country_packs under load: ${detail}`);
  }
  ok(detail);
}

/** At most 1.0 kB and 30 ms above the start; more only with a line of T14KS07a naming the exact value. */
function k6() {
  const { value } = kpi('K6');
  const row = /^\| \S+ \| T14KS01 \| K6 \| navigation p95 ([\d.]+) ms; shell ([\d.]+) kB/gm;
  const start = [...text('docs/KPI_LOG.md').matchAll(row)].at(-1);
  if (!start) stop('docs/KPI_LOG.md has no K6 row of T14KS01 (the start reading)');
  const notes = text('docs/DECISIONS.md').split('\n').filter((l) => l.startsWith('- T14KS07a: K6 '));
  const named = (number, unit) =>
    notes.some((l) => new RegExp(`(^|[^\\d.])${String(number).replace('.', '\\.')} ${unit}(?![A-Za-z])`).test(l));
  const over = [];
  const grown = Math.round((value.shellKb - Number(start[2])) * 100) / 100;
  const slower = Math.round((value.navP95Ms - Number(start[1])) * 10) / 10;
  if (grown > 1 && !named(value.shellKb, 'kB')) over.push(`the shell grew ${grown} kB (at most 1.0)`);
  if (slower > 30 && !named(value.navP95Ms, 'ms')) over.push(`navigation p95 rose ${slower} ms (at most 30)`);
  const now = `shell ${value.shellKb} kB (start ${start[2]}), p95 ${value.navP95Ms} ms (start ${start[1]})`;
  if (over.length) stop(`${now}: ${over.join('; ')}, and docs/DECISIONS.md has no line "- T14KS07a: K6 ..." with that exact value`);
  ok(now);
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
        return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`T14K_E2E_RUN=${mark}`);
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
  const marker = join(root, '.tmp/t14k-e2e-failed');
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
      env: { ...process.env, T14K_E2E_RUN: mark },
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
    console.error(`t14k e2e: run ${n} ended on the time limit with no failed test`);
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

/** The existing lines T14KS08 may change; the build report also has its verdict cells. */
const MAY_CHANGE = {
  'docs/ARCHITECTURE.md': [
    /no fallback to `\.ts` files was needed\); no package$/,
    /imports it yet \(track T14K is the first\)/,
    /answers `no_pack`\. The package is not used by the app yet/,
    /EU layer, T14U the United States, T14K the tenant side/,
    /re-coding of products by part 15 and T14K/,
  ],
  'docs/HUMAN_TODO.md': [/^9\.T14S-7 /],
};

function docs() {
  const wanted = [
    ['docs/ARCHITECTURE.md', '## Country packs in a workspace (track T14K)', [
      'tenant.country_pack_entities', 'packRegistry', 'usePackRegistryForTests', 'entityPack', 'appliedPacks',
      'requirePack', 'definePackApplier', 'packAppliers', 'packs/appliers.ts', 'appliedVersion', 'skipped',
      'rowVersion', 'money.packs.list', 'money.packs.status', 'money.packs.defaults', 'money.packs.apply',
      'money.pack.applied', 'no_country_pack', 'entity_country_missing', 'pack_not_applied', 'not_in_pack',
      'locked', 'outdated', 'autobuild/UI_DEFERRED.md']],
    ['docs/HOWTO.md', '## Add a country pack', [
      'definePackApplier', 'packs/appliers.ts', 'requirePack', 'money.packs', 'outdated', 'usePackRegistryForTests', 'extends']],
    ['docs/RUNBOOK.md', '## Country packs of a workspace (track T14K)', [
      'money.entities', 'money.packs', 'no_country_pack', 'entity_country_missing', 'pack_not_applied', 'not_in_pack',
      'locked', 'outdated', 'money.packs.apply', 'money.packs.status', '1420']],
    ['docs/BUILD_REPORT.md', '## Final build, track T14K', [
      'K1', 'K2', 'K4', 'K6', 'KA', ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `T14KS0${n}`),
      'docs/contracts/tenancy.md', 'Not verified', 'Deploy']],
  ];
  for (const [file, heading, words] of wanted) {
    const body = section(file, heading);
    const missing = words.filter((w) => !body.includes(w));
    if (missing.length) stop(`${file}, "${heading}" does not name: ${missing.join(', ')}`);
  }
  for (const [file, gone] of [
    ['docs/ARCHITECTURE.md', 'track T14K is the first'],
    ['docs/ARCHITECTURE.md', 'by part 15 and T14K'],
    ['docs/ARCHITECTURE.md', 'answers `no_pack`. The package is not used by the app yet'],
    ['docs/HUMAN_TODO.md', 'by part 15 and T14K'],
  ]) {
    if (text(file).includes(gone)) stop(`${file} still says "${gone}"`);
  }
  // Every other existing line stays as it is.
  const diff = spawnSync('git', ['diff', '--unified=0', '--no-color', '--no-ext-diff', 'HEAD', '--', 'docs'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (diff.status !== 0) stop(`git diff failed: ${diff.stderr}`);
  let file = '';
  let cells = 0;
  for (const line of diff.stdout.split('\n')) {
    if (line.startsWith('--- ')) file = line.slice(4).replace(/^a\//, '');
    else if (line.startsWith('-')) {
      const old = line.slice(1);
      if (file === 'docs/BUILD_REPORT.md' && old.startsWith('| ')) cells++;
      else if (!(MAY_CHANGE[file] ?? []).some((re) => re.test(old))) stop(`${file}: an existing line was changed or removed: ${old.slice(0, 160)}`);
    }
  }
  if (cells > 8) stop(`docs/BUILD_REPORT.md: ${cells} existing table rows changed; only the cells report.mjs names may change (at most 8)`);
  ok('the documents hold their T14K text and nothing else changed');
}

const commands = { verify, wait, verified, beside, k1, 'k1-time-only': k1TimeOnly, k4, k6, e2e, docs };
if (!Object.hasOwn(commands, cmd ?? '')) stop(`usage: ${Object.keys(commands).join(' | ')}`);
await commands[cmd]();
