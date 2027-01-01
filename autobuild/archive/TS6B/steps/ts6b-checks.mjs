// Checks of track TS6B, written by the planning agent. Builders never edit files under autobuild/
// (autobuild/RULES.md, builder rule 11), so these checks are fixed for the whole run. Each
// subcommand exits 1 with one line per problem, or 0 with one short line.
//
//   node autobuild/steps/ts6b-checks.mjs ready            track TS6A is merged into this branch
//   node autobuild/steps/ts6b-checks.mjs gate <step> <file>[:<min>]...
//                                                         `report`, then `tests` beside `static`
//   node autobuild/steps/ts6b-checks.mjs report <step>    the report line of a full `pnpm verify`
//   node autobuild/steps/ts6b-checks.mjs tests <file>[:<min>]...
//                                                         the files exist, ran, passed, skipped nothing
//   node autobuild/steps/ts6b-checks.mjs static           typecheck, lint and check, in turn
//   node autobuild/steps/ts6b-checks.mjs split <path>...  the test files of these folders on three databases
//   node autobuild/steps/ts6b-checks.mjs ci               the CI job runs both commands; its fixtures exist
//   node autobuild/steps/ts6b-checks.mjs hourly           the hourly job of the generated tables opens sealed databases
//   node autobuild/steps/ts6b-checks.mjs frozen           tools/checks/frozen.mjs --reviewed on a full history (T11F's one review that is not here is read in its commit)
//   node autobuild/steps/ts6b-checks.mjs join <step>      the join with track TS7B: the target regions, the seven fixtures, the list of connections
//   node autobuild/steps/ts6b-checks.mjs regions <step>   Neon's North America, migration 3115, what keeps the region closed
//   node autobuild/steps/ts6b-checks.mjs findings <step>  every finding of the security review is answered (`findings review`: its form alone);
//                                                         what is main's or another track's is handed on, not built, and what chain F repairs names that repair
//   node autobuild/steps/ts6b-checks.mjs fullrun <step>   the record of the builder's full pnpm verify, or GitHub's run in its place (order 1031)
//   node autobuild/steps/ts6b-checks.mjs suites           the acceptance suites, their records, the time caps
//   node autobuild/steps/ts6b-checks.mjs docs             the added lines of Q30.32
//   node autobuild/steps/ts6b-checks.mjs early            answers ok (named only by the two finished steps)
// `tests` runs with ERP_SLOW_TESTS=1, so that a named *.slow.test.ts file really runs.
//
// What belongs to this track. Another track's branch can be merged here before it is in main (TS7B
// today; TS6A and T11F were), so "changed since main" is not "changed by
// this track", and it changes its meaning the day such a track lands. Therefore:
//   - the files of a step are those of its own commits, never those of a merge (`changedBy`);
//   - the lines other tracks wrote are read from the heads that were merged in, wherever they are
//     now (`foreignHeads`): the answer is the same before and after they land in main.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { lanesFor, stopTree } from '../../tools/verify-run.mjs';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const at = (file) => join(root, file);
const text = (file) => (existsSync(at(file)) ? readFileSync(at(file), 'utf8') : null);
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const linesOf = (out) => out.split('\n').filter(Boolean);

/** Merges are read from the history, and a new container may hold a shallow one. */
function fullHistory() {
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') git('fetch', '--unshallow', '-q', 'origin');
}

/** The environment of a command: nothing is created at a real host, whatever this one holds. */
function safeEnv(more = {}) {
  const env = { ...process.env, ...more };
  delete env.NEON_API_KEY;
  delete env.ERP_LIVE;
  return env;
}

/** The time limits, in seconds, these commands had as checks of their own; running them side by side raises none. */
const LIMITS = { tests: 1500, typecheck: 600, lint: 600, check: 900 };

/** Runs a command to its end or its limit without blocking the other lane: `{ status, output }`. */
function run(command, args, { env = safeEnv(), limit = LIMITS.tests } = {}) {
  return new Promise((done) => {
    const chunks = [];
    const child = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (c) => chunks.push(c));
    child.stderr.on('data', (c) => chunks.push(c));
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      chunks.push(Buffer.from(`\nstopped at its limit of ${limit} s\n`));
      stopTree(child.pid);
    }, limit * 1000);
    const end = (status) => {
      clearTimeout(timer);
      done({ status: late ? 124 : status, output: Buffer.concat(chunks).toString('utf8') });
    };
    child.on('error', (e) => {
      chunks.push(Buffer.from(e.message));
      end(127);
    });
    child.on('close', (code) => end(code ?? 1));
  });
}

function finish(bad, ok) {
  if (bad.length > 0) {
    for (const line of bad) console.error(`ts6b ${cmd}: ${line}`);
    process.exit(1);
  }
  console.log(`ts6b ${cmd}: ok, ${ok}`);
}

/** What track TS6A brings; without any of these the late steps have nothing to stand on. */
const TS6A_BRINGS = [
  'packages/db/src/registry.ts',
  'packages/db/src/seal.ts',
  'packages/db/src/url-scrub.ts',
  'packages/db/migrations/platform/3000_database_registry.sql',
  'packages/db/migrations/tenant/3001_hosting.sql',
  'tools/db/databases.mjs',
  'packages/db/test/multi.ts',
];

function ready() {
  const bad = TS6A_BRINGS.filter((f) => !existsSync(at(f))).map((f) => `${f} is missing: track TS6A is not merged into this branch yet; do not build this step`);
  finish(bad, 'track TS6A is in this branch');
}

/** Kept for the checks of TS6BS01 and TS6BS02, which ran while TS6A was not merged. */
function early() {
  finish(TS6A_BRINGS.every((f) => existsSync(at(f))) ? [] : ['track TS6A is not merged'], 'track TS6A is merged, the early rule no longer applies');
}

/**
 * The newest commits of other tracks and of main in this branch: main's own (the merge base) and
 * every head that a merge in this branch brought in, without those another one contains.
 */
function foreignHeads() {
  fullHistory();
  const heads = new Set(linesOf(git('merge-base', '--all', 'origin/main', 'HEAD')));
  // A merge can be prepared on a branch of this track and joined later: that head holds this track's
  // own steps, so it is none, and the merges inside it name the foreign ones.
  const ownWork = (head) => git('rev-list', '-1', '-E', '--grep=^TS6BS[0-9]+[a-z]?: ', head, '^origin/main').trim() !== '';
  for (const line of linesOf(git('rev-list', '--merges', '--parents', 'HEAD', '^origin/main'))) {
    for (const parent of line.split(' ').slice(2)) if (!ownWork(parent)) heads.add(parent);
  }
  return heads.size > 1 ? linesOf(git('merge-base', '--independent', ...heads)) : [...heads];
}

/** The lines of a file at a commit with their counts; none when the file is not there. */
function lineCounts(body) {
  const counts = new Map();
  for (const line of (body ?? '').split('\n')) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
}
function fileAt(commit, file) {
  const shown = spawnSync('git', ['show', `${commit}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return shown.status === 0 ? shown.stdout : null;
}

/**
 * The lines of `file` that another track or main wrote and that a step of this track took away:
 * in a commit of a step (`TS6BS…: …`) or in the working tree. What a merge and the commits that
 * repair it changed (`TS6B: …`) was decided and reviewed there. Git answers the same whether those
 * tracks are in main or not.
 */
function lostLines(file, heads) {
  const here = lineCounts(text(file));
  const foreign = heads.map((h) => lineCounts(fileAt(h, file)));
  const lost = new Set();
  const compare = (before, after) => {
    for (const [line, count] of before) {
      if (count > (after.get(line) ?? 0) && count > (here.get(line) ?? 0) && foreign.some((f) => f.has(line))) lost.add(line);
    }
  };
  const steps = linesOf(git('log', '--first-parent', '--no-merges', '--format=%H', '-E', '--grep=^TS6BS[0-9]+[a-z]?: ', 'HEAD', '^origin/main', '--', file));
  for (const commit of steps) compare(lineCounts(fileAt(`${commit}^`, file)), lineCounts(fileAt(commit, file)));
  compare(lineCounts(fileAt('HEAD', file)), here);
  return [...lost];
}

/** The files a step changed so far: those of its own commits (no merge) and of the working tree. */
function changedBy(step) {
  fullHistory();
  const own = linesOf(git('log', '--first-parent', '--no-merges', '--format=%H', '-E', `--grep=^${step}: `, 'HEAD', '^origin/main'));
  return [...new Set([
    ...own.flatMap((c) => linesOf(git('diff-tree', '-r', '--no-commit-id', '--name-only', c))),
    ...linesOf(git('diff', '--name-only', 'HEAD')),
    ...linesOf(git('ls-files', '--others', '--exclude-standard')),
  ])];
}

function reportProblems(step) {
  const bad = [];
  const line = /^Verify: exit 0\b/m;
  const own = text(`autobuild/reports/${step}.md`);
  const code = changedBy(step).filter((f) => !f.startsWith('autobuild/') && !f.startsWith('docs/'));
  if (own === null) bad.push(`autobuild/reports/${step}.md is missing`);
  else if (/^Verify: not needed, no code changed\b/m.test(own)) {
    if (code.length > 0) bad.push(`autobuild/reports/${step}.md says that no code changed, but these did: ${code.slice(0, 5).join(', ')}`);
  } else if (!line.test(own)) bad.push(`autobuild/reports/${step}.md has no line that starts "Verify: exit 0" from one full pnpm verify run to its end`);
  const review = text(`autobuild/reports/${step}.review.md`);
  if (review !== null) {
    const first = review.split('\n').find((l) => l.trim()) ?? '';
    if (!/^#*\s*No changes needed\./i.test(first) && !line.test(review)) {
      bad.push(`autobuild/reports/${step}.review.md neither starts with "No changes needed." nor has a line that starts "Verify: exit 0"`);
    }
  }
  return bad;
}

function report(step) {
  finish(reportProblems(step), `${step} is proven by a full pnpm verify, or changed no code`);
}

function ci() {
  const bad = [];
  const flow = text('.github/workflows/ci.yml') ?? '';
  const job = /\n {2}migrate:\n([\s\S]*?)(?=\n {2}[a-z0-9_-]+:\n|$)/.exec(flow)?.[1] ?? '';
  // Since track TS7A the job migrates a standby before its primary (`standby:migrate`); without
  // that track it is `db:migrate`. One of the two, exactly, and never both.
  const command = existsSync(at('tools/standby/migrate.mjs')) ? 'standby:migrate' : 'db:migrate';
  const [head, ...steps] = job.replace(/^\s*#.*$/gm, '').split(/\n(?= {6}- )/);
  const stepWith = (run) => steps.find((s) => s.trimEnd().split('\n').some((l) => l.trim().replace(/^- /, '') === `run: ${run}`)) ?? '';
  const all = job.search(new RegExp(`run: pnpm ${command} --all\\s*$`, 'm'));
  const gate = job.search(/run: pnpm db:versions --gate\s*$/m);
  if (all < 0) bad.push(`job migrate does not run "pnpm ${command} --all"`);
  if (command === 'standby:migrate') {
    if (/pnpm[^\n]*\bdb:migrate(?![\w:-])/.test(job.replace(/^\s*#.*$/gm, ''))) bad.push('job migrate runs "pnpm db:migrate" beside standby:migrate');
    for (const s of ['STANDBY_URLS', 'STANDBY_REPLICATOR_URLS', 'STANDBY_SOURCE_URLS']) {
      if (!stepWith(`pnpm ${command} --all`).includes(`${s}: \${{ secrets.${s} }}`)) bad.push(`the migration step of job migrate lost ${s}`);
    }
    if (!(text('tools/standby/migrate.mjs') ?? '').includes('migrateFlagsFromArgs')) bad.push('tools/standby/migrate.mjs does not read --all (migrateFlagsFromArgs)');
  }
  if (gate < 0) bad.push('job migrate does not run "pnpm db:versions --gate"');
  if (all >= 0 && gate >= 0 && gate < all) bad.push('job migrate runs the gate before the migration');
  // Finding F11 of the security review: the two commands have the keys, the installation and the actions do not.
  for (const run of [`pnpm ${command} --all`, 'pnpm db:versions --gate']) {
    if (!stepWith(run).includes('DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}')) bad.push(`the step "${run}" of job migrate has no DATABASE_SECRET_KEYS from the secrets`);
  }
  if (/\bsecrets\b/.test(head)) bad.push('a secret stands in the env of the whole job migrate: only the steps that need it get it');
  // Finding C17 (c): the look again, before job deploy runs a package outside the lockfile, notes the release or deploys.
  const deploy = (deployApart(flow)?.deploy ?? '').replace(/^\s*#.*$/gm, '').split(/\n(?= {6}- )/).slice(1);
  const looks = deploy.findIndex((s) => /^ {8}run: pnpm db:versions --gate\s*$/m.test(s));
  const goesLive = deploy.findIndex((s) => /release\.mjs record|\bdlx\b|\bnpx\b|\bvercel\b.*\bdeploy\b/.test(s));
  if (looks < 0 || goesLive < 0 || looks > goesLive) bad.push('job deploy does not run "pnpm db:versions --gate" before its first "pnpm dlx", before it notes the release and before its first deploy command');
  else if (!deploy[looks].includes('DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}')) bad.push('the gate of job deploy has no DATABASE_SECRET_KEYS from the secrets');
  for (const f of ['migrate-without-all', 'migrate-without-gate', 'migrate-gate-first', 'deploy-without-gate', 'deploy-gate-after-deploy', 'deploy-gate-after-build']) {
    if (!existsSync(at(`tools/checks/fixtures/ci-workflow/${f}/expect.txt`))) bad.push(`tools/checks/fixtures/ci-workflow/${f} is missing`);
  }
  finish(bad, 'the release waits for every database, is asked again before job deploy runs foreign code, and the check has its six fixtures');
}

/** The hourly workflow of the generated tables holds the key of the sealed credentials where the phase runs, and only there. */
function hourly() {
  const bad = [];
  const flow = (text('.github/workflows/generated-migrations.yml') ?? '').replace(/^\s*#.*$/gm, '');
  const steps = flow.split(/\n(?= {6}- )/).slice(1);
  const key = 'DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}';
  const phase = steps.filter((s) => /run: pnpm db:migrate --generated\s*$/m.test(s));
  if (phase.length !== 1) bad.push(`${phase.length} steps run "pnpm db:migrate --generated"; one is expected`);
  else if (!phase[0].includes(key)) bad.push('the step that runs "pnpm db:migrate --generated" has no DATABASE_SECRET_KEYS from the secrets');
  if (flow.split('DATABASE_SECRET_KEYS: ').length !== 2) bad.push('DATABASE_SECRET_KEYS does not stand exactly once in the workflow');
  for (const f of ['generated-without-keys', 'generated-keys-in-install']) {
    if (!existsSync(at(`tools/checks/fixtures/ci-workflow/${f}/expect.txt`))) bad.push(`tools/checks/fixtures/ci-workflow/${f} is missing`);
  }
  finish(bad, 'the hourly job opens sealed databases, and the check has its two fixtures');
}

/** A workflow in two parts: the lines of its job `deploy`, and every other line. */
function deployApart(body) {
  const lines = body.split('\n');
  const start = lines.indexOf('  deploy:');
  const after = lines.findIndex((l, i) => i > start && /^ {0,2}[^\s#]/.test(l));
  const end = after < 0 ? lines.length : after;
  if (start < 0) return null;
  return { deploy: lines.slice(start, end).join('\n'), rest: [...lines.slice(0, start), ...lines.slice(end)].join('\n') };
}

/**
 * The files of the product, tests aside, that open a tenant database or a credential, or name the
 * calls that do: `postgres(` with or without a type argument, and the runners' `connect(` of
 * packages/db/src/migrate.ts (not a method: `client.connect()` of a socket opens no database).
 */
function openers() {
  const calls = 'postgres(<[^(]*>)?\\(|(^|[^.[:alnum:]_])connect\\(|openTenantPool\\(|tenantPool\\(|databaseUrl\\(|openCredential\\(|new PgBoss\\(';
  return linesOf(git('grep', '-lE', calls, '--', 'packages/*/src/**', 'apps/**')).filter((f) => !/(^|\/)test\//.test(f) && /\.(ts|tsx|mjs)$/.test(f));
}

/**
 * TS6BS13a. The case of `pnpm db:migrate --target regions --all` and the role checks are tests of
 * the gate; here is what no test of theirs sees: that the detour is gone, that a fixture is broken in
 * its one place only, and that the list of connections leaves out no file.
 */
function join13a(step) {
  const bad = [];
  if (/MIGRATOR_TENANT_DATABASE_URL_NA1/.test(text('tools/db/regions-target.mjs') ?? 'MIGRATOR_TENANT_DATABASE_URL_NA1')) {
    bad.push('tools/db/regions-target.mjs still names MIGRATOR_TENANT_DATABASE_URL_NA1: na1 is migrated through its sealed credential');
  }
  const copy = deployApart(text('tools/checks/ci-workflow/ci.yml') ?? '');
  const folder = 'tools/checks/fixtures/ci-workflow';
  const names = readdirSync(at(folder)).filter((n) => n.startsWith('deploy-')).sort();
  if (names.length < 7) bad.push(`${folder} holds ${names.length} deploy-* fixtures; there were 7`);
  for (const name of names) {
    const own = deployApart(text(`${folder}/${name}/.github/workflows/ci.yml`) ?? '');
    if (!copy || !own) bad.push(`${folder}/${name}: no job deploy could be read there or in the reviewed copy`);
    else {
      if (own.rest !== copy.rest) bad.push(`${folder}/${name} differs from tools/checks/ci-workflow/ci.yml outside job deploy`);
      if (own.deploy === copy.deploy) bad.push(`${folder}/${name} has the job deploy of the reviewed copy, so it is not broken any more`);
    }
  }
  const own = text(`autobuild/reports/${step}.md`) ?? '';
  const list = own.split(/^#+ *Connections\b.*$/m)[1]?.split(/^#+ /m)[0];
  if (list === undefined) bad.push(`autobuild/reports/${step}.md has no part "Connections"`);
  else for (const file of openers()) if (!list.includes(file)) bad.push(`autobuild/reports/${step}.md, "Connections", leaves out ${file}`);
  finish(bad, 'na1 is migrated through its credential, each fixture is broken in one place, every opener is listed');
}

/** TS6BS13b. The staff-visible statements: what still keeps North America closed, and why TS7B-F3 is out of it or not. */
function regions13b(step) {
  const bad = [];
  const set = text('tools/regions/set.mjs') ?? '';
  const waits = /OPENING_WAITS_FOR = \[([^\]]*)\]/.exec(set)?.[1];
  const has = (name) => new RegExp(`'${name}'`).test(waits ?? '');
  if (waits === undefined) bad.push('tools/regions/set.mjs has no list OPENING_WAITS_FOR');
  else {
    if (has('TS6B')) bad.push("OPENING_WAITS_FOR still names 'TS6B'");
    if (!has('TS6C') && !existsSync(at('autobuild/archive/TS6C'))) bad.push("OPENING_WAITS_FOR lost 'TS6C', but track TS6C is not in this tree");
    for (const name of ['TS7B-F2', 'TS7B-F4']) if (!has(name)) bad.push(`OPENING_WAITS_FOR lost '${name}': this track does not repair it`);
    // The finding of the merges' review on the first OAuth hop: its id is read where it was recorded.
    const line = (text('autobuild/FINDINGS.md') ?? '').split('\n').find((l) => l.includes('oauthForward') && /\bTS6B-F\d+\b/.test(l)) ?? '';
    const oauth = /\bTS6B-F\d+\b/.exec(line)?.[0];
    const repaired = /\bREPAIRED by track TS7B\b/.test(line);
    if (!oauth) bad.push('autobuild/FINDINGS.md has no TS6B finding that names oauthForward: the orchestrator records it before this step');
    else if (repaired) {
      // Main's TS7B repaired it: the name is gone, and the case that shows the repair is there.
      if (has(oauth)) bad.push(`OPENING_WAITS_FOR still names '${oauth}', which autobuild/FINDINGS.md calls repaired`);
      const cases = text('packages/server/test/isolation/regions.test.ts') ?? '';
      if (!cases.includes('the callback of an OAuth sign-in sends the code of a tenant of the other region on')) bad.push(`packages/server/test/isolation/regions.test.ts lost the case that shows the repair of ${oauth}`);
    } else {
      if (!has(oauth)) bad.push(`OPENING_WAITS_FOR does not name '${oauth}' (oauthForward, a tenant of another region gets a 500)`);
      if (!(text('tools/regions/test/set.test.ts') ?? '').includes(oauth)) bad.push(`tools/regions/test/set.test.ts does not name ${oauth}`);
    }
  }
  const answer = /^[-*]?\s*TS7B-F3: closed by TS6BS09b: (yes|no)\b(.*)$/m.exec(text(`autobuild/reports/${step}.md`) ?? '');
  if (!answer) bad.push(`autobuild/reports/${step}.md has no line "TS7B-F3: closed by TS6BS09b: yes | <test file> | <case>" or "…: no | <why>"`);
  else if (answer[1] === 'yes') {
    const [, file = '', title = ''] = answer[2].split('|').map((p) => p.trim().replace(/^[`"]|[`"]$/g, ''));
    if (!/\.test\.ts$/.test(file) || !(text(file) ?? '').includes(title) || title.length < 10) bad.push(`TS7B-F3 is called closed, but "${title}" is not a case of "${file}"`);
    if (has('TS7B-F3')) bad.push("TS7B-F3 is called closed, but OPENING_WAITS_FOR still names it");
  } else if (!has('TS7B-F3')) bad.push("TS7B-F3 is called open, but OPENING_WAITS_FOR lost it");
  if (!/\bna: 'aws-us-east-1'/.test(text('packages/db/src/hosts/regions.ts') ?? '')) bad.push("NEON_REGIONS has no entry na: 'aws-us-east-1'");
  if (!readdirSync(at('packages/db/migrations/platform')).some((f) => /^3115_.*\.sql$/.test(f))) bad.push('there is no platform migration 3115');
  finish(bad, 'the list that keeps North America closed says what is still open');
}

/** Every changed frozen contract file has its record line and its review report in this tree. */
function frozen() {
  fullHistory();
  const ran = spawnSync('node', ['tools/checks/frozen.mjs', '--reviewed'], { cwd: root, encoding: 'utf8' });
  const lines = linesOf(`${ran.stdout}${ran.stderr}`).map((l) => l.trim());
  finish(ran.status === 0 ? [] : [`tools/checks/frozen.mjs exited ${ran.status}`, ...lines], 'every frozen contract file is reviewed');
}

/** Runs the named test files in one vitest run: `{ bad, passed, files }`. */
async function testProblems(specs) {
  const bad = [];
  const wanted = specs.map((s) => {
    const [file, min] = s.split(':');
    return { file, min: Number(min ?? 1) };
  });
  if (wanted.length === 0) bad.push('no test file was named');
  for (const { file } of wanted) if (!existsSync(at(file))) bad.push(`${file} does not exist`);
  if (bad.length > 0) return { bad, passed: 0, files: wanted.length };
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/ts6b-tests-${process.pid}.json`;
  const ran = await run(
    'pnpm',
    ['exec', 'vitest', 'run', ...wanted.map((w) => w.file), '--reporter=default', '--reporter=json', `--outputFile.json=${out}`],
    { env: safeEnv({ ERP_SLOW_TESTS: '1' }) },
  );
  const json = text(out);
  rmSync(at(out), { force: true });
  if (json === null) return { bad: [`vitest wrote no report (exit ${ran.status}): ${ran.output.trim().split('\n').slice(-5).join(' / ')}`], passed: 0, files: wanted.length };
  if (ran.status !== 0) bad.push(`vitest exited ${ran.status}`);
  const results = JSON.parse(json).testResults ?? [];
  let passed = 0;
  for (const { file, min } of wanted) {
    const mine = results.find((r) => String(r.name).endsWith(`/${file}`));
    if (!mine) {
      bad.push(`${file} did not run`);
      continue;
    }
    const cases = mine.assertionResults ?? [];
    const good = cases.filter((c) => c.status === 'passed').length;
    passed += good;
    if (mine.status !== 'passed') bad.push(`${file} did not pass: ${String(mine.message ?? '').split('\n')[0]}`);
    for (const c of cases) if (c.status !== 'passed') bad.push(`${file}: ${c.status}: ${c.fullName}${c.failureMessages?.[0] ? `: ${c.failureMessages[0].split('\n')[0]}` : ''}`);
    // New ordinary tests stay small: they are part of pnpm verify, which is at its limit.
    const spent = cases.reduce((n, c) => n + (c.duration ?? 0), 0) / 1000;
    if (/^(packages\/db\/test\/hosts\/|tools\/db\/create|packages\/server-admin\/test\/databases)/.test(file) && !file.includes('.slow.') && spent > 20) bad.push(`${file}: ${spent.toFixed(0)} s in an ordinary test file, at most 20 s`);
    if (good < min) bad.push(`${file}: ${good} passed, at least ${min} expected`);
  }
  return { bad, passed, files: wanted.length };
}

async function tests(specs) {
  const { bad, passed, files } = await testProblems(specs);
  finish(bad, `${passed} test(s) of ${files} file(s) passed, none skipped`);
}

/**
 * The three phases of `pnpm verify` that are not its tests, in turn as there. The commands are
 * run without tools/verify.mjs, because that empties .tmp/verify, which `fullrun` reads.
 */
async function staticProblems() {
  const bad = [];
  for (const phase of ['typecheck', 'lint', 'check']) {
    const ran = await run('pnpm', [phase], { limit: LIMITS[phase] });
    if (ran.status !== 0) bad.push(`pnpm ${phase} exited ${ran.status}: ${ran.output.trim().split('\n').slice(-25).join('\n    ')}`);
  }
  return bad;
}

/** The local database is there and has its roles, before anything else runs (as in pnpm verify). */
async function databaseProblems() {
  const ran = await run('node', ['tools/db/ensure.mjs']);
  return ran.status === 0 ? [] : [`tools/db/ensure.mjs exited ${ran.status}: ${ran.output.trim().split('\n').slice(-3).join(' / ')}`];
}

async function staticChecks() {
  const down = await databaseProblems();
  if (down.length > 0) finish(down, '');
  finish(await staticProblems(), 'typecheck, lint and check passed');
}

/** `pnpm test:split` over the named folders and files, with the limits of the tests as they are: every failure counts. */
async function split(paths) {
  const bad = await databaseProblems();
  if (paths.length === 0) bad.push('no folder was named');
  for (const p of paths) if (!existsSync(at(p))) bad.push(`${p} does not exist`);
  if (bad.length > 0) finish(bad, '');
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/ts6b-split-${process.pid}.json`;
  const ran = await run('pnpm', ['test:split', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`]);
  const json = text(out);
  rmSync(at(out), { force: true });
  if (json === null) finish([`vitest wrote no report (exit ${ran.status}): ${ran.output.trim().split('\n').slice(-5).join(' / ')}`], '');
  const results = JSON.parse(json).testResults ?? [];
  for (const r of results.filter((x) => x.status !== 'passed')) {
    const cases = (r.assertionResults ?? []).filter((c) => c.status === 'failed').map((c) => c.fullName);
    bad.push(`${String(r.name).replace(`${root}/`, '')} failed: ${cases.join('; ') || String(r.message ?? '').split('\n')[0]}`);
  }
  if (ran.status !== 0) bad.push(`vitest exited ${ran.status}`);
  // vitest leaves a path without a test file out without a word.
  for (const p of paths) if (!results.some((r) => String(r.name).startsWith(at(p)))) bad.push(`${p}: no test file ran`);
  finish(bad, `${results.length} test files pass on three databases`);
}

/**
 * The gate of a build step. The quick look at the report first; then two lanes side by side: the
 * named tests, and typecheck, lint and check. These are the lanes of `pnpm verify` on this machine
 * (tools/verify-run.mjs, `lanesFor`), measured there and safe for the shared test database: one
 * vitest run at a time uses it. On two CPUs or fewer the lanes run in turn, as verify does.
 */
async function gate([step, ...specs]) {
  const early = [...reportProblems(step), ...(await databaseProblems())];
  if (early.length > 0) finish(early, '');
  let tested;
  let still;
  if (lanesFor(availableParallelism()).length > 1) [tested, still] = await Promise.all([testProblems(specs), staticProblems()]);
  else {
    still = await staticProblems();
    tested = await testProblems(specs);
  }
  finish([...tested.bad, ...still], `${step} has its full verify; ${tested.passed} test(s) of ${tested.files} file(s) passed, none skipped; typecheck, lint and check passed`);
}

const SECURITY = 'autobuild/reports/TS6B-security-review.md';
/** The points of the two reading lists (autobuild/reports/TS6B-hardening-list.md, part (a), and TS6B-isolation-candidates.md). */
const OPEN_POINTS = [...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `A${n}`), ...Array.from({ length: 23 }, (_, i) => `C${i + 1}`)];
/** The three repair steps, in their order: each hands a finding on to a later one only. */
const REPAIRS = ['TS6BS14', 'TS6BS14a', 'TS6BS14b'];
/** The step that answers each open point (the table in TS6BS14.md); one in no list is TS6BS14's. */
const POINTS = {
  TS6BS14a: ['A1', 'A4', 'A7', 'A8', 'C1', 'C12', 'C17', 'C18', 'C19', 'C20', 'C21', 'C22'],
  TS6BS14b: ['A2', 'A6', 'C6', 'C7', 'C8', 'C9', 'C10', 'C11', 'C23'],
};
/** Repaired whatever verdict the review gives it (decision of chain F's chain session, 25 December 2026). */
const ALWAYS = ['C23'];
/** Main with track TS6C (pull request 220), merged into this branch between TS6BS14 and TS6BS14a. */
const TS6C_IN_MAIN = '25691b4a5';
/** One finding and its point that the merge of TS6C may have settled already; TS6BS14b answers them at the latest. */
const BY_MERGE = ['F29', 'C23'];
/** Points of main's or T11F's code that chain F builds in a repair of its own on main: their line names it. */
const CHAIN_F = { repair: 'claude/chain-f-repairs-18', points: ['C12', 'C17', 'C19', 'C21'] };
/** The case that is red in the last days of a month, on main too (FINDINGS TS6B-F9; order 542). */
const DATED = 'drops the old month with finishArchiveRuns once C is gone';
const STACK = 'packages/server-admin/test/lifecycle/stack.slow.test.ts';

/** The commit a step began at: what `next` wrote into the state, else the parent of the step's first own commit. */
function baseOf(step) {
  const current = JSON.parse(text('autobuild/state.json') ?? '{}').current;
  if (current?.id === step && current.base) return current.base;
  fullHistory();
  const first = linesOf(git('log', '--first-parent', '--no-merges', '--reverse', '--format=%H', '-E', `--grep=^${step}: `, 'HEAD', '^origin/main'))[0];
  return first ? `${first}^` : 'HEAD';
}

/** What this branch was before the merge that brought `commit` in (that merge's first parent), or null. */
function beforeMergeOf(commit) {
  fullHistory();
  const holds = (head) => spawnSync('git', ['merge-base', '--is-ancestor', commit, head], { cwd: root }).status === 0;
  for (const line of linesOf(git('rev-list', '--first-parent', '--merges', '--parents', 'HEAD', '^origin/main'))) {
    const [merge, first] = line.split(' ');
    if (holds(merge) && !holds(first)) return first;
  }
  return null;
}

/**
 * The merge reviews the security review had to read: those that were there when it was last written.
 * A merge that came later (main with TS6C) has an independent review of its own.
 */
function mergeReviews() {
  const all = readdirSync(at('autobuild/reports')).filter((f) => /^TS6Bmerge.*\.review\.md$/.test(f)).map((f) => `autobuild/reports/${f}`);
  fullHistory();
  const written = linesOf(git('log', '-1', '--format=%H', '--', SECURITY))[0];
  if (!written || git('status', '--porcelain', '--', SECURITY).trim() !== '') return all;
  const then = new Set(linesOf(git('ls-tree', '--name-only', written, 'autobuild/reports/')));
  return all.filter((f) => then.has(f));
}

/**
 * The cases of a test file that hold `title`, each from its title to the next case or group. The
 * title of a table (`it.each([ … ])('title'`) stands under its rows: they are part of the case.
 */
function casesWith(body, title) {
  const lines = body.split('\n');
  return lines.flatMap((line, i) => {
    if (!line.includes(title)) return [];
    const next = lines.findIndex((l, n) => n > i && /^\s*(it|test|describe)[.(]/.test(l));
    const closes = [line, lines[i - 1] ?? ''].some((l) => /^\s*\]( as const)?\)\(/.test(l));
    const opens = closes ? lines.slice(0, i).findLastIndex((l) => /^\s*(it|test|describe)\b.*\.each\(/.test(l)) : -1;
    return [lines.slice(opens < 0 ? i : opens, next < 0 ? lines.length : next).join('\n').trimEnd()];
  });
}

/** The test files and folders the checks of a step name in the plan. */
function gateFiles(step) {
  const { checks } = JSON.parse(text('autobuild/plan.json')).steps.find((s) => s.id === step);
  return checks.flatMap((c) => (c.cmd ?? c).split(/\s+/)).map((w) => w.replace(/:\d+$/, '')).filter((w) => /^(packages|tools|apps)\//.test(w));
}

/**
 * Why `title` of `test` proves no repair of this step, or null. The case exists, is new or changed
 * since each commit of `bases` (the one the step began at), and was run: a slow file only by a check of the step, any other by the full
 * `pnpm verify`, whose line the check `gate` asks for.
 */
function noProof(step, bases, test, title) {
  if (!/\.test\.ts$/.test(test) || title.length < 10 || !(text(test) ?? '').includes(title)) return `"${title}" is not a case of "${test}"`;
  if (![bases].flat().every((base) => writtenSince(base, test, title))) return `the case "${title}" of ${test} stood there, word for word, before this step began`;
  if (/\.slow\.test\.ts$/.test(test) && !gateFiles(step).some((f) => test === f || test.startsWith(`${f}/`))) return `${test} is a slow file that no check of ${step} runs`;
  return null;
}

/**
 * The two runs of stack.slow.test.ts that TS6BS14a records. The file blocks no gate, because the
 * date alone makes it red, on main too; nothing else may be red in it, and nothing new.
 */
function stackProblems(own) {
  const bad = [];
  const runs = ['before', 'after'].map((when) => {
    const line = new RegExp(`^[-*]?\\s*stack\\.slow ${when}: (\\d{4}-\\d\\d-(\\d\\d)) \\| (\\d+) passed, (\\d+) failed \\| (.+)$`, 'm').exec(own);
    if (!line) {
      bad.push(`autobuild/reports/TS6BS14a.md has no line "stack.slow ${when}: <UTC date> | <n> passed, <n> failed | <titles with ' || ' between them, or none>"`);
      return null;
    }
    const red = line[5].trim() === 'none' ? [] : line[5].split(' || ').map((t) => t.trim().replace(/^[`"]|[`"]$/g, ''));
    if (red.length !== Number(line[4])) bad.push(`stack.slow ${when}: ${line[4]} failed, but ${red.length} case(s) are named`);
    for (const t of red) if (t.length < 10 || !(text(STACK) ?? '').includes(t)) bad.push(`stack.slow ${when}: "${t}" is no case of ${STACK}`);
    if (red.length === 0 && Number(line[3]) === 0) bad.push(`stack.slow ${when}: no case ran`);
    const last = new Date(Date.UTC(Number(line[1].slice(0, 4)), Number(line[1].slice(5, 7)), 0)).getUTCDate();
    if (red.length > 0 && (Number(line[2]) <= last - 8 || !red.some((t) => t.includes(DATED)))) bad.push(`stack.slow ${when}: red for another reason than the date (TS6B-F9): ${red.join('; ')}`);
    return red;
  });
  const [before, after] = runs;
  if (before && after) for (const t of after) if (!before.includes(t) && !t.includes(DATED)) bad.push(`stack.slow: "${t}" is red after this step and was not before it`);
  return bad;
}

/** ci.yml without what the accepted findings F11 and F28 change: comments, `env` blocks and `timeout-minutes`. */
function pipelineOf(body) {
  const out = [];
  let env = -1;
  for (const line of body.split('\n')) {
    if (/^\s*(#|$)/.test(line)) continue;
    const indent = line.search(/\S/);
    if (env >= 0 && indent > env) continue;
    env = /^\s*env:\s*$/.test(line) ? indent : -1;
    if (env < 0 && !/^\s*timeout-minutes:/.test(line)) out.push(line);
  }
  return out.join('\n');
}

/**
 * The points the review calls another track's or main's (`FINDINGS`): the step of their row repairs
 * none and hands each on as a line under `For FINDINGS:`. Four of them chain F builds on main
 * (CHAIN_F), and their line names that repair. C17 is main's own pipeline: this step changes nothing
 * of it. What the review accepted as a finding of
 * this track is not touched by this; `findings` asks for its answer as before.
 */
function foreignProblems(step, own, review, base) {
  const bad = [];
  const mine = OPEN_POINTS.filter((id) => (POINTS[step] ?? []).includes(id) && new RegExp(`^[-*]?\\s*${id} \\| *FINDINGS\\b`, 'm').test(review));
  const part = own.split(/^[#*\s]*For FINDINGS:?\**:?/m)[1]?.split(/^(?:#+ |[#*\s]*For [A-Z][A-Z0-9_]+:?)/m)[0] ?? '';
  for (const id of mine) {
    const line = new RegExp(`^[-*]?\\s*${id} \\| *(high|medium|low)\\b[^|]*\\| *[^|]*\\S *\\| *\\S.{29,}`, 'm').exec(part)?.[0];
    if (line !== undefined && CHAIN_F.points.includes(id) && !line.includes(CHAIN_F.repair)) bad.push(`autobuild/reports/${step}.md: the line of ${id} does not name ${CHAIN_F.repair}, where chain F builds it`);
    if (line === undefined) bad.push(`autobuild/reports/${step}.md, "For FINDINGS:", has no line "${id} | <severity> | <for whom> | <the line>": the review calls it not this track's`);
    if (new RegExp(`^[-*]?\\s*${id}: *repaired\\b`, 'm').test(own)) bad.push(`${id} is called repaired, but the review calls it not this track's`);
  }
  if (!mine.includes('C17')) return bad;
  const file = '.github/workflows/ci.yml';
  const now = pipelineOf(text(file) ?? '');
  // Main's own repair can be merged in while the step runs.
  if (![base, 'origin/main'].some((commit) => pipelineOf(fileAt(commit, file) ?? '') === now)) bad.push(`${file} changed in more than \`env\` and \`timeout-minutes\`: the pipeline is main's (C17)`);
  return bad;
}

/** Whether a case is new since `base`, or its text changed: a case that stood there before proves no repair. */
function writtenSince(base, file, title) {
  let before = '';
  try {
    before = execFileSync('git', ['show', `${base}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return true; // the file is new
  }
  const old = casesWith(before, title);
  return casesWith(text(file) ?? '', title).some((c) => !old.includes(c));
}

/**
 * The review is complete, and every finding is answered. The repairs are three steps (REPAIRS):
 * TS6BS14 answers a finding or hands it to a later one, and a later one answers, or hands on, all
 * that were handed to it. Several points can be one finding, so each accepted point (A…, C…) has an
 * answer of its own too, from the step of its row (POINTS) on, and a case no other point names. `findings review` looks at the form of the review alone (stop B). A point
 * that ends as FINDINGS says whose cause it is: one of this track's own code is a finding here.
 */
function findings(step) {
  const bad = [];
  const review = text(SECURITY);
  if (review === null) finish([`${SECURITY} is missing: the orchestrator starts that review before this step (autobuild/steps/ORCHESTRATOR_NOTES.md, stop B)`], '');
  const formOnly = step === 'review';
  const place = REPAIRS.indexOf(step);
  if (!formOnly && place < 0) finish([`findings takes review, ${REPAIRS.join(', ')}`], '');
  const own = formOnly ? '' : text(`autobuild/reports/${step}.md`);
  if (own === null) finish([`autobuild/reports/${step}.md is missing`], '');
  const earlier = REPAIRS.slice(0, Math.max(place, 0)).map((s) => text(`autobuild/reports/${s}.md`) ?? '');
  for (const head of ['Read:', 'Findings:', 'Answers:', 'Open points:', 'Not checked:']) {
    if (!new RegExp(`^#*\\s*${head}`, 'm').test(review)) bad.push(`${SECURITY} has no part "${head}"`);
  }
  for (const file of ['packages/db/src/hosts/roles.ts', 'packages/db/src/hosts/neon.ts', 'packages/db/src/create.ts', 'packages/db/src/registry-write.ts', 'packages/db/src/archive-drop.ts', 'packages/server-admin/src/procedures/databases.ts', 'packages/server-admin/src/fleet/databases.ts', 'packages/server-admin/src/fleet/alert-rules.ts', 'packages/server-admin/src/fleet/isolation.ts', 'packages/server-admin/src/lifecycle/branch.ts', 'packages/db/src/generated/apply.ts', 'packages/server-admin/src/tenant-access.ts', 'packages/server-admin/src/procedures/export.ts', 'packages/server-admin/src/procedures/lifecycle.ts', 'packages/db/src/regions.ts', 'packages/db/src/region-scope.ts', 'packages/db/src/region-sweep.ts', 'packages/db/src/registry.ts', 'packages/db/src/tenant-db.ts', 'packages/db/src/role-safety.ts', 'packages/db/src/role-check.ts', 'tools/db/regions-target.mjs', 'tools/regions/set.mjs', ...mergeReviews()]) {
    if (!review.includes(file)) bad.push(`${SECURITY} does not say that ${file} was read`);
  }
  const found = [...review.matchAll(/^[-*]?\s*(F\d+) \| *(critical|high|medium|low)\b/gim)].map((m) => ({ id: m[1], severity: m[2].toLowerCase() }));
  const named = new Set([...review.matchAll(/^[-*]?\s*(F\d+) \|/gm)].map((m) => m[1]));
  if (named.size !== found.length) bad.push(`${SECURITY}: a finding has no severity, or an id stands twice`);
  if (found.length === 0 && !/Findings:\s*\n*\s*none\b/i.test(review)) bad.push(`${SECURITY} has neither a finding nor "none" under "Findings:"`);
  const points = [];
  for (const id of OPEN_POINTS) {
    const verdict = new RegExp(`^[-*]?\\s*${id} \\| *(accepted as (F\\d+)|no defect|FINDINGS|HUMAN_TODO)\\b(.*)$`, 'm').exec(review);
    if (!verdict) bad.push(`${SECURITY}, "Open points:", has no verdict on ${id}`);
    else if (verdict[2] && !named.has(verdict[2])) bad.push(`${SECURITY}: ${id} is accepted as ${verdict[2]}, which is no finding`);
    else if (verdict[1] === 'FINDINGS' && !/^ *\| *not this track's: *\S.{9,}/.test(verdict[3])) bad.push(`${SECURITY}: ${id} ends as FINDINGS without "not this track's: <whose code, and what the line says>"; a cause in this track's own code is accepted as a finding`);
    const severity = found.find((f) => f.id === verdict?.[2])?.severity;
    const first = Math.max(REPAIRS.findIndex((s) => POINTS[s]?.includes(id)), 0);
    if (severity || ALWAYS.includes(id)) points.push({ id, severity: severity ?? 'high', first });
  }
  if (formOnly) return finish(bad, `the review has its parts; ${found.length} finding(s), ${OPEN_POINTS.length} open points judged`);
  const ANSWERS = `(repaired|wrong|left|not reproduced|${[...REPAIRS].reverse().join('|')})`;
  const answerOf = (body, id) => new RegExp(`^[-*]?\\s*${id}: ${ANSWERS}\\b(.*)$`, 'm').exec(body);
  let handed = 0;
  const base = baseOf(step);
  const report = `autobuild/reports/${step}.md`;
  const caseOf = new Map();
  for (const { id, severity, first } of [...found.map((f) => ({ ...f, first: 0 })), ...points]) {
    let answer = answerOf(own, id);
    // Handed to this step by the last earlier one that answered it; the step of its row has it anyway.
    const before = earlier.map((r) => answerOf(r, id)).filter(Boolean).at(-1);
    if (before && before[1] !== step) continue;
    if (!before && !answer && place < first) continue;
    if (answer && REPAIRS.includes(answer[1])) {
      if (REPAIRS.indexOf(answer[1]) > place) {
        handed += 1;
        // The half that was repaired here is held to a case like a whole one.
        const here = /\| *here: *([^,|]*)(?:,(.*))?$/.exec(answer[2]);
        const why = here && noProof(step, base, here[1].trim().replace(/`/g, ''), (here[2] ?? '').trim().replace(/^[`"]|[`"]$/g, ''));
        if (why) bad.push(`${id} is handed on with a half repaired here, but ${why}`);
        continue;
      }
      answer = null;
    }
    if (!answer) {
      bad.push(`${report} does not answer ${id}`);
      continue;
    }
    if (ALWAYS.includes(id) && answer[1] !== 'repaired') bad.push(`${id} is repaired whatever the review says of it`);
    if (['left', 'not reproduced'].includes(answer[1]) && ['critical', 'high'].includes(severity)) bad.push(`${id} is ${severity}: it is repaired, or called wrong with the lines that show it`);
    if (answer[1] === 'repaired') {
      const [, , test = '', title = ''] = answer[2].split('|').map((p) => p.trim().replace(/^[`"]|[`"]$/g, ''));
      if (severity === 'low' && !ALWAYS.includes(id) && /^no test: /.test(test)) continue;
      // A case the merge of TS6C or its repair wrote counts for these two, one that main brought does not.
      const merged = BY_MERGE.includes(id) ? beforeMergeOf(TS6C_IN_MAIN) : null;
      const why = noProof(step, merged ? [merged, TS6C_IN_MAIN] : base, test, title);
      if (why) bad.push(`${id} is called repaired, but ${why}`);
      if (id.startsWith('F')) continue;
      const other = caseOf.get(`${test}\n${title}`);
      if (other) bad.push(`${id} and ${other} name the same case "${title}": each point has a case of its own`);
      caseOf.set(`${test}\n${title}`, id);
    }
  }
  if (step === 'TS6BS14a') bad.push(...stackProblems(own));
  // Decided on 25 December 2026: the command refuses what `db:create` no longer stores (F29).
  if (step === 'TS6BS14b') {
    const [, test = '', title = ''] = (/^[-*]?\s*set-credential: repaired *\|(.*)$/m.exec(own)?.[1] ?? '').split('|').map((p) => p.trim().replace(/^[`"]|[`"]$/g, ''));
    const why = noProof(step, base, test, title);
    if (why) bad.push(`${report} has no proven line "set-credential: repaired | <file> | <test file> | <title>": ${why}`);
  }
  bad.push(...foreignProblems(step, own, review, base));
  finish(bad, `${found.length} finding(s), each answered${handed ? `, ${handed} answer(s) handed on` : ''}; ${OPEN_POINTS.length} open points judged, ${points.length} to repair`);
}

/** The record of the full pnpm verify the builder ran as its last command, newer than the last commit. */
const GITHUB = 'Abdes77/System_infra';
/** The list of the acceptance suites. */
const LIST = 'tools/accept/suites.json';
/** The jobs of ci.yml that run on main only. */
const RELEASE_JOBS = ['migrate', 'deploy'];

/**
 * What counts as code for `fullrun` and `suites`: all but autobuild/ and docs/, and of docs/ the
 * contracts, which checks and tests read as rules. Other documents are read by tests too (HOWTO.md,
 * RUNBOOK.md, SETTINGS.md): a change of those is proven by the closing run only.
 */
const isCode = (file) => file.startsWith('docs/contracts/') || !/^(autobuild|docs)\//.test(file);

/** The files that differ from the last commit, new ones too; a moved file counts at both ends. */
const uncommitted = () => [...linesOf(git('diff', '--no-renames', '--name-only', 'HEAD')), ...linesOf(git('ls-files', '--others', '--exclude-standard'))];

/** The text GitHub answers, or null when it cannot be asked. */
function githubText(path) {
  const asked = spawnSync('gh', ['api', `repos/${GITHUB}/${path}`], { cwd: root, encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
  return asked.status === 0 ? asked.stdout : null;
}

/** An answer of GitHub, or null when it cannot be asked. */
function askGithub(path) {
  try {
    return JSON.parse(githubText(path));
  } catch {
    return null;
  }
}

/** The jobs of a ci.yml with the parts of their matrix: { tests: 8, static: 0, ... }. */
function jobsOf(flow) {
  const jobs = {};
  for (const [, id, body] of `${flow.split(/^jobs:\n/m)[1] ?? ''}\n  end:\n`.matchAll(/^ {2}([a-z0-9_-]+):\n([\s\S]*?)(?=^ {2}[a-z0-9_-]+:\n)/gm)) {
    jobs[id] = /^ {8}shard: \[([^\]]*)\]/m.exec(body)?.[1].split(',').length ?? 0;
  }
  return jobs;
}

/**
 * A pull request's run tests its head joined with main of that moment, not the head. The checkout of
 * the job `static` names both ("Merge <head> into <main>"; every job checks out that one merge). That
 * main must be in the head, or have added since nothing but files that are no code (`isCode`):
 * otherwise the run may be green by a repair of main this branch does not hold. Returns what is wrong,
 * or null.
 */
function otherMain(head, jobs) {
  const log = githubText(`actions/jobs/${jobs.find((j) => j.name === 'static')?.id}/logs`);
  if (log === null) return 'the log of its job "static" could not be read (gh api), which names the main it was joined with';
  const joined = [...new Set([...log.matchAll(/^\S+Z HEAD is now at [0-9a-f]+ Merge ([0-9a-f]{40}) into ([0-9a-f]{40})\s*$/gm)].map((m) => `${m[1]} ${m[2]}`))];
  if (joined.length !== 1) return `the log of its job "static" names ${joined.length} merges of the head with main, not one`;
  const [tested, main] = joined[0].split(' ');
  if (tested !== head) return `its job "static" tested the head ${tested}, not ${head}`;
  const known = () => spawnSync('git', ['cat-file', '-e', `${main}^{commit}`], { cwd: root }).status === 0;
  if (!known()) spawnSync('git', ['fetch', '-q', 'origin', main], { cwd: root });
  if (!known()) return `the main it was joined with, ${main}, is not known here`;
  const base = spawnSync('git', ['merge-base', head, main], { cwd: root, encoding: 'utf8' }).stdout.trim();
  if (!base) return `the main it was joined with, ${main}, has no history in common with its head`;
  const code = linesOf(git('diff', '--no-renames', '--name-only', base, main)).filter(isCode);
  if (code.length === 0) return null;
  return `it tested the head joined with main ${main.slice(0, 10)}, which is not in the head and changed ${code.length} file(s) of code (${code.slice(0, 3).join(', ')}): merge main, then a new run`;
}

/**
 * Order 1031 of the coordination state: GitHub's run on the pushed head of the track's draft pull
 * request takes the place of the local full verify. The report's line names the run; what counts is
 * what GitHub says of it now: it is a run of ci.yml for this branch, it ended with success, every job
 * of the workflow but `migrate` and `deploy` is there, whole and successful, and its head is a commit
 * of this branch from which today's tree differs in no code (`isCode`), joined with no code of main that
 * the head does not hold (`otherMain`). A GitHub that cannot be asked proves nothing.
 */
function githubProblems(id) {
  const wrong = (why) => `GitHub's run ${id} does not take the place of the full verify: ${why}`;
  const run = askGithub(`actions/runs/${id}`);
  const listed = run && askGithub(`actions/runs/${id}/jobs?filter=latest&per_page=100`);
  if (!run || !Array.isArray(listed?.jobs)) return [wrong('GitHub could not be asked (gh api), or it has no such run')];
  const bad = [];
  const branch = JSON.parse(text('autobuild/plan.json')).branch;
  if (String(run.id) !== id) bad.push(wrong(`GitHub answered with the run ${run.id}`));
  if (run.status !== 'completed' || run.conclusion !== 'success') bad.push(wrong(`it is "${run.status}" with the result "${run.conclusion}"`));
  if (run.path !== '.github/workflows/ci.yml') bad.push(wrong(`it is a run of ${run.path}`));
  if (run.event !== 'pull_request') bad.push(wrong(`it was started by "${run.event}", not by the pull request`));
  if (run.head_branch !== branch || run.head_repository?.full_name !== GITHUB) bad.push(wrong(`it ran on ${run.head_repository?.full_name}, ${run.head_branch}, not on ${branch}`));

  const { jobs } = listed;
  if (listed.total_count !== jobs.length) bad.push(wrong(`${jobs.length} of its ${listed.total_count} jobs were listed`));
  for (const job of jobs) if (!RELEASE_JOBS.includes(job.name) && (job.status !== 'completed' || job.conclusion !== 'success')) bad.push(wrong(`its job "${job.name}" ended with "${job.conclusion}"`));

  fullHistory();
  const head = String(run.head_sha);
  const inHistory = /^[0-9a-f]{40}$/.test(head) && spawnSync('git', ['merge-base', '--is-ancestor', head, 'HEAD'], { cwd: root }).status === 0;
  if (!inHistory) return [...bad, wrong(`its head ${head} is no commit of this branch`)];
  const planned = Object.entries(jobsOf(fileAt(head, '.github/workflows/ci.yml') ?? '')).filter(([name]) => !RELEASE_JOBS.includes(name));
  if (planned.length === 0) bad.push(wrong('no job was found in its .github/workflows/ci.yml'));
  for (const [name, parts] of planned) {
    for (const want of parts === 0 ? [name] : Array.from({ length: parts }, (_, i) => `${name} (${i + 1})`)) if (!jobs.some((j) => j.name === want)) bad.push(wrong(`it has no job "${want}"`));
  }
  const joined = otherMain(head, jobs);
  if (joined) bad.push(wrong(joined));
  // The working tree too: a gate runs before the step is committed. A moved file counts at both ends.
  const changed = [...linesOf(git('diff', '--no-renames', '--name-only', head, 'HEAD')), ...linesOf(git('diff', '--no-renames', '--name-only', head)), ...uncommitted()];
  const code = [...new Set(changed)].filter(isCode);
  if (code.length > 0) bad.push(wrong(`${code.length} file(s) of code (outside autobuild/ and docs/, or in docs/contracts/) differ from its head ${head.slice(0, 10)}, so it takes a new run: ${code.slice(0, 5).join(', ')}`));
  return bad;
}

function fullrun(step) {
  const lines = linesOf(text(`autobuild/reports/${step}.md`) ?? '').filter((l) => /^Verify: exit 0\b/.test(l));
  const named = lines.filter((l) => /github/i.test(l));
  if (named.length > 0) {
    const ids = named.map((l) => /^Verify: exit 0 by GitHub's run (\d+)(?!\S)/.exec(l)?.[1]);
    if (named.length > 1 || ids[0] === undefined) finish([`autobuild/reports/${step}.md names GitHub's run in another form than one line "Verify: exit 0 by GitHub's run <id> ..."`], '');
    finish(githubProblems(ids[0]), `GitHub's run ${ids[0]} passed on this code (order 1031)`);
    return;
  }
  const bad = [];
  const body = text('.tmp/verify/vitest.json');
  if (body === null) finish(['.tmp/verify/vitest.json is missing: the full pnpm verify must be the last verify command, or the report names GitHub\'s run (order 1031)'], '');
  const record = JSON.parse(body);
  if (record.startTime < Number(git('log', '-1', '--format=%ct')) * 1000) bad.push('the full run is older than the last commit');
  for (const f of record.testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${String(f.name).replace(`${root}/`, '')}`);
  if (record.testResults.length < 1300) bad.push(`only ${record.testResults.length} test files ran; main has over 1,300`);
  if (lines.length === 0) bad.push(`autobuild/reports/${step}.md has no line that starts "Verify: exit 0"`);
  finish(bad, `${record.testResults.length} test files passed in the full run`);
}

/**
 * When the code the acceptance suites measure last changed, in ms. The commit that is pushed for
 * GitHub's run (order 1031) is made after the readings and holds nothing but them, the reports and
 * tools/accept/suites.json: it makes no reading old. In its place `suites` compares the list with that
 * of the main this branch holds (`changedList`) and each reading's command with the list. A merge counts
 * with its own time, whatever it brings: main records readings of its own tree in the same file.
 */
function codeChangedAt() {
  const last = (...args) => Number(git('log', '-1', '--first-parent', '--format=%ct', ...args)) * 1000;
  return Math.max(last('--', '.', ':(exclude)autobuild', ':(exclude)docs', `:(exclude)${LIST}`), last('--', 'docs/contracts'), last('--merges'));
}

/**
 * Orders 327 and 402 of the coordination state: K1 and K2 pass every case on a 4-CPU container and
 * need longer than their suite's limit there. Only for these two, and only when the limit of the suite
 * stopped the run (`timedOut`), a complete run counts: the report has its line, and the reading in
 * autobuild/kpi.json, which only a run to the end writes, meets the target. The gate of TS6BS15 makes
 * the complete run once more itself (`pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`), whatever the suite
 * said. A failed case, a leak or a missing reading is refused as before; no limit is changed.
 */
function missedOnTime(entry, bad) {
  const kpi = { 'kpi:k1': 'K1', 'kpi:k2': 'K2' }[entry?.id];
  if (!kpi || entry.result !== 'fail' || entry.timedOut !== true) return false;
  const reading = JSON.parse(text('autobuild/kpi.json') ?? '{}')[kpi];
  // The first words of the reading: "3831 cases, 0 failed", "23830 of 23830 matrix cases pass, 0 fail".
  const words = String(reading?.detail).split(/;| \(/)[0];
  const line = new RegExp(`^[-*]?\\s*${entry.id}: missed on time, complete run passed \\| stopped at \\d+ s \\| complete in \\d+(\\.\\d+)? s \\| (.+)$`, 'm').exec(text('autobuild/reports/TS6BS15a.md') ?? '');
  if (reading?.pass !== true) bad.push(`${entry.id} was stopped by its time limit, and autobuild/kpi.json has no complete reading of ${kpi} that meets the target`);
  if (!line) bad.push(`${entry.id} was stopped by its time limit, and autobuild/reports/TS6BS15a.md has no line "${entry.id}: missed on time, complete run passed | stopped at <n> s | complete in <n> s | <reading>"`);
  else if (!line[2].includes(words)) bad.push(`${entry.id}: the line of the report does not hold the reading of autobuild/kpi.json, "${words}"`);
  if (Date.parse(entry.at) < codeChangedAt()) bad.push(`${entry.id} was last run before the code last changed`);
  return true;
}

/**
 * The core suites whose limit can still be lowered, with the slowest run on record in seconds
 * (docs/DECISIONS.md, docs/KPI_LOG.md, autobuild/reports/keeper-budget-table.md and every version of
 * docs/acceptance/suites.json, read on 25 December 2026 and again on the tree joined with main
 * 5656e4d24a). No limit goes under 1.5 times that run. `kpi:billing` gives nothing: 255.8 s on 25
 * December, by docs/KPI_LOG.md. Read once more on 31 December 2026, by commit of docs/acceptance/suites.json
 * unless another file is named: `blocks:chat` 7c25e00431, `hosting` and `regions-messages` 4bedd1a0ed,
 * `frozen:reviewed` cf153c7fb1, `portal:containment` 92faadfc42, `regions-signup` 3f7cd69b68; `api-keys:safety` and `billing-stage:matrix`
 * autobuild/reports/TS6BS15.attempt1.md; `test:replica` and `rehearse:standby` the keeper's table;
 * `access-delegation` ("Bundle 6, acceptance time budget") and `logs:slow` (T11AS10) docs/DECISIONS.md.
 */
const SLOWEST = {
  'blocks:chat': 16.8,
  hosting: 33.6,
  'egress:attacks': 16.6,
  'regions-messages': 3.6,
  'frozen:reviewed': 5.5,
  'api-keys:safety': 29.5,
  'portal:containment': 19.2,
  'billing-stage:matrix': 55.3,
  'sso:library-facts': 17.0,
  webhooks: 77.3,
  'kpi:billing': 255.8,
  'access-delegation': 48.1,
  'logs:slow': 27.8,
  'test:replica': 62.8,
  'rehearse:standby': 77,
  'regions-signup': 27.2,
};

/**
 * The least limit of a suite of `SLOWEST`: 1.5 times its slowest run, a slower one recorded since
 * included. A run that did not pass has no time that counts (tools/accept/test/accept.test.ts says the same).
 */
function leastLimit(id, entries) {
  const since = entries.filter((e) => e.id === id && ['pass', 'missed'].includes(e.result)).map((e) => Number(e.seconds) || 0);
  return Math.ceil(Math.max(SLOWEST[id], ...since) * 1.5);
}

/** What these limits still hold above 1.5 times the slowest run, a slower one recorded since included. */
function stillToFree(list, entries) {
  const gives = [];
  for (const id of Object.keys(SLOWEST)) {
    const suite = list.find((s) => s.id === id && !s.extras);
    if (!suite) continue;
    const least = leastLimit(id, entries);
    if (suite.timeout > least) gives.push({ id, from: suite.timeout, to: least });
  }
  return gives;
}

/**
 * Orders 676 and 730 of the coordination state: a new suite without room under the core cap stands
 * outside the list, with its own command and its reading. Only for the suites of `want`: the report
 * of TS6BS15 has the line `<id>: outside the core list | <command> | <n> s, <m> passed | <why, with
 * the sums>`, which stands in for the entry of tools/accept/suites.json and its record. Refused: any
 * other id, a second line, a suite that is in the list, another command than the planned one, a
 * reading that would fit at 1.5 times its time once every limit of `SLOWEST` is lowered as far as it
 * may be (room that is used already is gone from the sum), and a reason without both sums of today's list. No
 * cap changes, and the gate runs the files itself (`tests` in autobuild/plan.json). Returns the ids
 * whose line holds.
 */
function outsideTheList(want, list, entries, { core, all }, bad) {
  const gives = stillToFree(list, entries);
  const least = core - gives.reduce((n, g) => n + g.from - g.to, 0);
  const outside = new Set();
  const seen = new Set();
  for (const line of (text('autobuild/reports/TS6BS15a.md') ?? '').split('\n')) {
    const id = /^[-*]?\s*(\S+): outside the core list\b/.exec(line)?.[1];
    if (id === undefined) continue;
    const wrong = (why) => bad.push(`autobuild/reports/TS6BS15a.md, "${id}: outside the core list": ${why}`);
    if (!Object.hasOwn(want, id)) {
      wrong(`only ${Object.keys(want).join(' and ')} may stand outside the list by such a line`);
      continue;
    }
    if (seen.has(id)) {
      wrong('there is a second line');
      outside.delete(id);
      continue;
    }
    seen.add(id);
    if (list.some((s) => s.id === id)) {
      wrong('the suite is in tools/accept/suites.json');
      continue;
    }
    const parts = /: outside the core list \| (.+?) \| (\d+(?:\.\d+)?) s, (\d+) passed \| (\S.*)$/.exec(line);
    if (!parts) {
      wrong('the line is not "<id>: outside the core list | <command> | <n> s, <m> passed | <why it does not fit, with the sums>"');
      continue;
    }
    const [, command, seconds, passed, why] = parts;
    const planned = plannedCommand(want[id]);
    const needs = Math.ceil(Number(seconds) * 1.5);
    const faults = [];
    if (command !== planned) faults.push(`its command is not the planned one, "${planned}"`);
    for (const p of want[id]) if (!existsSync(at(p))) faults.push(`${p} does not exist, and vitest would leave it out without a word`);
    if (!(Number(seconds) > 0 && Number(passed) > 0)) faults.push('it has no reading of a run that passed');
    if (core + needs <= 12600) faults.push(`it fits: ${core} s core and ${needs} s (1.5 times ${seconds} s) are not over 12,600, so it belongs into tools/accept/suites.json`);
    else if (least + needs <= 12600) faults.push(`it fits once the limits are lowered: ${needs} s (1.5 times ${seconds} s) and ${least} s core are not over 12,600; still to give: ${gives.map((g) => `${g.id} ${g.from} to ${g.to}`).join(', ')}`);
    const numbers = why.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+/g) ?? [];
    for (const sum of [core, all]) if (!numbers.includes(String(sum))) faults.push(`its reason does not name the sum ${sum} s of today's list (${core} s core, ${all} s with the extras)`);
    faults.forEach(wrong);
    if (faults.length === 0) outside.add(id);
  }
  return outside;
}

/** The planned command of a new suite, and the step its entry names. */
const plannedCommand = (paths) => `ERP_SLOW_TESTS=1 pnpm test ${paths.join(' ')}`;
const STEP_OF = { 'migrate-all': 'TS6BS09', hosts: 'TS6BS12' };
/** The two suites whose files grew with the merge of TS6C and the repairs: the limit follows the measured time. */
const GREW = ['registry', 'regions-guard'];

/**
 * What the track changed in the list of suites, whichever step did it, that the brief of TS6BS15 does
 * not allow: against the list of the main this branch holds, its merge base with origin/main. Main's
 * own changes come in with a merge and count for nobody. With two such bases git would pick one unsaid,
 * so that is refused; once main holds this branch there is nothing left to compare. Allowed is only: the entries of `want`, at
 * the end, word for word; a limit of `SLOWEST`
 * lowered, not under `leastLimit`; a limit of `GREW` raised to 1.5 times the reading in the report's
 * line `<id>: limit raised | from <n> s to <m> s | measured <s> s`, rounded up. Everything else, the
 * commands, the floors (`minPassed`) and the order too, is as it was.
 */
function changedList(want, now, entries) {
  fullHistory();
  const held = spawnSync('git', ['merge-base', '--all', 'HEAD', 'origin/main'], { cwd: root, encoding: 'utf8' });
  const bases = held.status === 0 ? linesOf(held.stdout) : [];
  if (bases.length > 1) return [`${LIST}: this branch and main have ${bases.length} merge bases, so no one list is the start; merge main once more`];
  const began = bases.length === 1 ? fileAt(bases[0], LIST) : null;
  if (began === null) return [`${LIST} could not be read at the main this branch holds`];
  const bad = [];
  const wrong = (why) => bad.push(`${LIST} is not the one of the main this branch holds: ${why}`);
  const { suites: before, ...rest } = JSON.parse(began);
  const { suites: list, ...restNow } = now;
  const same = (a, b) => isDeepStrictEqual(a, b);
  if (!same(restNow, rest)) wrong('something beside its suites changed');
  for (const s of before) if (!list.some((n) => n.id === s.id)) wrong(`the suite ${s.id} is gone`);
  const added = list.filter((n) => !before.some((s) => s.id === n.id));
  if (bad.length === 0 && (new Set(list.map((n) => n.id)).size !== list.length || !same(list.map((n) => n.id), [...before, ...added].map((n) => n.id)))) wrong('its suites stand in another order, or one stands there twice');
  for (const n of added) {
    const planned = Object.hasOwn(want, n.id) && { id: n.id, command: plannedCommand(want[n.id]), step: STEP_OF[n.id], timeout: n.timeout };
    if (!planned) wrong(`the suite ${n.id} is new, and only ${Object.keys(want).join(' and ')} may be`);
    else if (!same(n, planned) || !Number.isInteger(n.timeout)) wrong(`the new suite ${n.id} is not the planned entry {id, command, step, timeout} with "${planned.command}" and "${planned.step}"`);
  }
  for (const s of before) {
    const n = list.find((x) => x.id === s.id);
    if (!n) continue;
    const { timeout: from, ...entry } = s;
    const { timeout: to, ...entryNow } = n;
    if (!same(entryNow, entry)) wrong(`the suite ${s.id} changed in more than its limit`);
    if (to === from) continue;
    const move = `the limit of ${s.id} went from ${from} to ${to} s`;
    if (GREW.includes(s.id)) {
      const lines = (text('autobuild/reports/TS6BS15a.md') ?? '').split('\n').filter((l) => new RegExp(`^[-*]?\\s*${s.id}: limit raised\\b`).test(l));
      const [, a, b, measured] = /: limit raised \| from (\d+) s to (\d+) s \| measured (\d+(?:\.\d+)?) s\s*$/.exec(lines[0] ?? '') ?? [];
      if (lines.length !== 1 || Number(a) !== from || Number(b) !== to) wrong(`${move}, and autobuild/reports/TS6BS15a.md has no single line "${s.id}: limit raised | from ${from} s to ${to} s | measured <n> s"`);
      else if (!(to > from) || to !== Math.ceil(Number(measured) * 1.5)) wrong(`${move}, which is no raise to 1.5 times the measured ${measured} s, rounded up`);
    } else if (!Object.hasOwn(SLOWEST, s.id)) wrong(`${move}, and it is none of those that may change`);
    else if (!(to < from)) wrong(`${move}, and it may only be lowered`);
    else if (!(Number.isInteger(to) && to >= leastLimit(s.id, entries))) wrong(`${move}, under ${leastLimit(s.id, entries)} s, 1.5 times its slowest run on record`);
  }
  return bad;
}

/**
 * Decision of the coordinator (chain A, 30 December 2026, 15:09 UTC): `test:e2e` stopped by its limit is recorded openly as missed on time, never as a pass, and GitHub's green browser
 * jobs on the step's head prove that every test passes. Only for this suite, and only when: the entry is
 * a stop by time whose recorded end (all the tool keeps) shows no failed test, the report has the line
 * `test:e2e: missed on time, GitHub's browser jobs passed | stopped at <n> s | reached test <m>, no
 * failure in the recorded end | GitHub's run <id>` with the numbers of the entry, and that run is the one of the report's
 * `Verify:` line, which `fullrun` asks GitHub about (every job, the browser jobs among them, on this code).
 */
function browserMissedOnTime(entry, bad) {
  if (entry?.id !== 'test:e2e' || entry.result !== 'fail' || entry.timedOut !== true) return false;
  const report = text('autobuild/reports/TS6BS15a.md') ?? '';
  const line = /^[-*]?\s*test:e2e: missed on time, GitHub's browser jobs passed \| stopped at (\d+) s \| reached test (\d+), no failure in the recorded end \| GitHub's run (\d+)$/m.exec(report);
  const verify = /^Verify: exit 0 by GitHub's run (\d+)\b/m.exec(report);
  const tail = String(entry.tail);
  const numbers = [...tail.matchAll(/^\s*[✓-]\s+(\d+) \[/gm)].map((m) => Number(m[1]));
  if (/^\s*[✘×]\s/m.test(tail)) bad.push('test:e2e was stopped by its limit, and its output shows a failed test');
  if (!line) bad.push('test:e2e was stopped by its limit, and autobuild/reports/TS6BS15a.md has no line "test:e2e: missed on time, GitHub\'s browser jobs passed | …"');
  else {
    if (Number(line[1]) !== Math.floor(Number(entry.seconds))) bad.push(`test:e2e: the line says ${line[1]} s, the record ${entry.seconds} s`);
    if (Number(line[2]) !== Math.max(0, ...numbers)) bad.push(`test:e2e: the line says test ${line[2]}, the record's last test is number ${Math.max(0, ...numbers)}`);
    if (line[3] !== verify?.[1]) bad.push(`test:e2e: the line names GitHub's run ${line[3]}, the report's verify line ${verify?.[1] ?? 'none'}`);
  }
  if (Date.parse(entry.at) < codeChangedAt()) bad.push('test:e2e was last run before the code last changed');
  return true;
}

/** `run.mjs --floor`, but for `test:e2e` when it is recorded as missed on time by the rule above. */
async function floorCheck() {
  const { floor } = await import(new URL('../../tools/accept/run.mjs', import.meta.url));
  const entry = JSON.parse(text('docs/acceptance/suites.json') ?? '[]').find((e) => e.id === 'test:e2e');
  const bad = [];
  const missed = browserMissedOnTime(entry, bad);
  const lines = floor({ root });
  bad.push(...lines.filter((l) => !(missed && /^test:e2e\b/.test(l.trim()))));
  finish(bad, missed ? 'every browser suite meets its floor, but test:e2e, missed on time as the report says' : 'every browser suite meets its floor');
}

function suites() {
  const bad = [];
  const now = JSON.parse(text(LIST));
  const list = now.suites;
  const entries = JSON.parse(text('docs/acceptance/suites.json') ?? '[]');
  const since = codeChangedAt();
  const T = 'packages/db/test/';
  const want = {
    'migrate-all': [...['targets', 'all', 'versions', 'owner-lists'].map((n) => `${T}migrate/${n}.slow.test.ts`), `${T}generated/registry.slow.test.ts`],
    hosts: [`${T}hosts`, 'tools/neon-mock', 'tools/db/create.test.ts', 'tools/db/create.slow.test.ts', `${T}registry/no-leak.test.ts`, `${T}registry/no-leak-commands.slow.test.ts`],
  };
  const core = list.filter((s) => !s.extras).reduce((n, s) => n + s.timeout, 0);
  const all = list.reduce((n, s) => n + s.timeout, 0);
  bad.push(...changedList(want, now, entries));
  const loose = [...new Set(uncommitted())].filter((f) => isCode(f) && f !== LIST);
  if (loose.length > 0) bad.push(`${loose.length} file(s) of code are changed and not committed, so no reading is known to be of this tree: ${loose.slice(0, 5).join(', ')}`);
  const outside = outsideTheList(want, list, entries, { core, all }, bad);
  for (const [id, parts] of Object.entries(want)) {
    if (outside.has(id)) continue;
    const suite = list.find((s) => s.id === id);
    if (!suite) {
      bad.push(`tools/accept/suites.json has no suite "${id}"`);
      continue;
    }
    // Without the variable vitest leaves every *.slow.test.ts file out and still exits 0.
    if (!suite.command.startsWith('ERP_SLOW_TESTS=1 pnpm test ')) bad.push(`suite ${id}: its command must start with "ERP_SLOW_TESTS=1 pnpm test"`);
    const words = suite.command.split(/\s+/);
    for (const p of parts) if (!words.includes(p)) bad.push(`suite ${id} does not run ${p}`);
    for (const p of words.slice(3)) if (!existsSync(at(p))) bad.push(`suite ${id}: ${p} does not exist, and vitest would leave it out without a word`);
    const entry = entries.find((e) => e.id === id);
    if (entry && suite.timeout < entry.seconds * 1.5) bad.push(`suite ${id}: its timeout ${suite.timeout} s is under 1.5 times the measured ${entry.seconds} s`);
  }
  for (const id of ['migrate-all', 'hosts', 'registry', 'regions-guard', 'regions-signup', 'kpi:k1', 'kpi:k2', 'kpi:k4', 'e2e-gate:reviewed', 'test:e2e', 'test:a11y']) {
    if (outside.has(id)) continue;
    const entry = entries.find((e) => e.id === id);
    if (entry && entry.command !== list.find((s) => s.id === id)?.command) bad.push(`the reading of ${id} was made with another command than that of tools/accept/suites.json`);
    if (missedOnTime(entry, bad) || browserMissedOnTime(entry, bad)) continue;
    if (entry?.result !== 'pass') bad.push(`docs/acceptance/suites.json has no "pass" for ${id}`);
    else if (Date.parse(entry.at) < since) bad.push(`${id} was last run before the code last changed`);
  }
  for (const id of GREW) {
    const limit = list.find((s) => s.id === id)?.timeout ?? 0;
    const seconds = entries.find((e) => e.id === id)?.seconds ?? 0;
    if (limit < seconds * 1.5) bad.push(`suite ${id}: its timeout ${limit} s is under 1.5 times the measured ${seconds} s`);
  }
  for (const id of ['kpi:k3', 'kpi:k5', 'kpi:k6', 'kpi:k7']) {
    const entry = entries.find((e) => e.id === id);
    // A missed target is reported and does not stop the track; a command that failed measured nothing.
    if (!entry || Date.parse(entry.at) < since) bad.push(`${id} was not run in this step`);
    else if (entry.command !== list.find((s) => s.id === id)?.command) bad.push(`the reading of ${id} was made with another command than that of tools/accept/suites.json`);
    else if (!['pass', 'missed'].includes(entry.result)) bad.push(`${id} is recorded as "${entry.result}"`);
  }
  if (core > 12600) bad.push(`the core suites add up to ${core} s, over 12,600`);
  if (all > 16200) bad.push(`all suites add up to ${all} s, over 16,200`);
  finish(bad, `every suite of the step is recorded as passed${outside.size ? `, ${[...outside].join(' and ')} outside the core list by the report's line` : ''}; ${core} s core, ${all} s with the extras`);
}

function docs() {
  const want = {
    'docs/ARCHITECTURE.md': ['migrationTargets', 'platform.database_versions', 'pnpm db:migrate --all', 'pnpm db:versions', 'pnpm db:create', 'DATABASE_ROLES', 'databases.manage', 'servedDatabaseIds', 'standby:migrate --all', 'databases.list'],
    'docs/HOWTO.md': ['## Create a dedicated database', '## Add a login role', 'DATABASE_ROLES', 'pnpm db:create', 'pnpm db:versions', 'pnpm db:migrate --all', 'NEON_REGIONS', '`--region` must be a row of `platform.regions`'],
    'docs/THREAT_MODEL.md': ['TS6B'],
    'autobuild/reports/TS6BS16a.md': ['For FINDINGS:', 'F5:', 'purgeTenantBatch', 'TS7B-F3', 'TS7B-F5', 'TS7B-F6', 'TS6C-L2-1', 'worker_down', 'queueDatabaseIds', 'automations.results', 'TS6B-F19', 'TS6B-F20', 'TS6B-F21', 'TS6B-F24', 'C18', 'C22'],
    'docs/RUNBOOK.md': ['Create a dedicated database', 'Put no tenant on a database that only the registry knows', 'Create no database while a standby is configured', 'Store no `dispatch` credential for a hosted database', 'database_not_reached', 'verify-full', 'A database holds a release back', 'Retire and remove a database', 'pnpm db:create --id na1 --kind shared --region na --host neon', '`pnpm db:databases set` now warns when it closes the last database of an open region'],
    'docs/HUMAN_TODO.md': ['pnpm db:create --host neon', 'pnpm db:create --host postgres --region ca', 'pnpm test:live neon', 'DATABASE_SECRET_KEYS', 'aws-us-east-1'],
    'docs/BUILD_REPORT.md': ['KDB3', 'KDB4'],
    '.env.example': ['NEON_API_KEY', 'NEON_API_URL', 'db:create'],
  };
  const bad = [];
  for (const [file, parts] of Object.entries(want)) {
    const body = text(file) ?? '';
    for (const p of parts) if (!body.includes(p)) bad.push(`${file} does not say "${p}"`);
  }
  // TS7B's own section has the same ids, so they are looked for in this track's.
  const section = (text('docs/BUILD_REPORT.md') ?? '').split(/^## Final build, track TS6B\b.*$/m)[1]?.split(/^## /m)[0];
  if (section === undefined) bad.push('docs/BUILD_REPORT.md has no section "## Final build, track TS6B"');
  else for (const id of ['Q31.42', 'Q31.43', 'Q31.44', 'Q31.47', 'Q31.49']) if (!section.includes(id)) bad.push(`docs/BUILD_REPORT.md, "Final build, track TS6B", has no row for ${id}`);
  // The operator's sentence names what the command of today waits for.
  const waits = [...(/OPENING_WAITS_FOR = \[([^\]]*)\]/.exec(text('tools/regions/set.mjs') ?? '')?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => `\`${m[1]}\``).join(', ');
  const said = `Still in \`OPENING_WAITS_FOR\`: ${waits}.`;
  if (!(text('docs/RUNBOOK.md') ?? '').includes(said)) bad.push(`docs/RUNBOOK.md does not say "${said}"`);
  // Finding F12 of the security review: a heading that a command or its code names is there.
  const headings = (text('docs/RUNBOOK.md') ?? '').split('\n').filter((l) => /^#+ /.test(l));
  for (const file of linesOf(git('grep', '-lF', 'docs/RUNBOOK.md', '--', 'packages/db/src', 'tools/db')).filter((f) => !/\.test\.ts$/.test(f))) {
    const body = (text(file) ?? '').replace(/\n\s*(?:\/\/|\*)\s?/g, ' ');
    for (const [, name] of body.matchAll(/docs\/RUNBOOK\.md, "([^"]+)"/g)) if (!headings.some((h) => h.includes(name))) bad.push(`docs/RUNBOOK.md has no heading "${name}", which ${file} names`);
  }
  // Finding F5 of the review on Fable: the section itself says how, and what holds before a tenant is put there.
  const partOf = (heading) => (text('docs/RUNBOOK.md') ?? '').split(new RegExp(`^## ${heading}\\b.*$`, 'm'))[1]?.split(/^## /m)[0];
  const parts = {
    'Create a dedicated database': ['pnpm db:create --id', '--kind dedicated', '--owner-url-stdin', 'DATABASE_SECRET_KEYS', 'DATABASE_DISPATCH_SECRET_KEYS', 'BACKUP_DATABASES=registry', 'pnpm db:versions', 'one PostgreSQL server', '--accepts-new true', 'STANDBY_URLS'],
    'Retire and remove a database': ['pnpm db:create --remove', '--confirm', '--project-gone', 'pnpm db:databases set'],
  };
  for (const [heading, words] of Object.entries(parts)) {
    const body = partOf(heading);
    if (body === undefined) bad.push(`docs/RUNBOOK.md has no section "## ${heading}"`);
    else for (const w of words) if (!body.toLowerCase().includes(w.toLowerCase())) bad.push(`docs/RUNBOOK.md, "${heading}", does not say "${w}"`);
  }
  // Against what other tracks and main wrote, not against the last commit: a reviewer may correct
  // this step's own lines, and TS6A's lines count as theirs before and after TS6A is in main.
  const heads = foreignHeads();
  for (const file of ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/RUNBOOK.md', 'docs/THREAT_MODEL.md', 'docs/HUMAN_TODO.md', 'docs/DECISIONS.md']) {
    const lost = lostLines(file, heads);
    if (lost.length > 0) bad.push(`${file} lost or changed ${lost.length} line(s) another track or main wrote; this track only adds lines. The first: "${lost[0].slice(0, 120)}"`);
  }
  finish(bad, 'the lines of Q30.32 are there, no line was changed');
}

const commands = { ready, early, gate: () => gate(rest), report: () => report(rest[0]), tests: () => tests(rest), static: staticChecks, split: () => split(rest), join: () => join13a(rest[0]), regions: () => regions13b(rest[0]), findings: () => findings(rest[0]), fullrun: () => fullrun(rest[0]), ci, hourly, frozen, suites, floor: floorCheck, docs };
if (!Object.hasOwn(commands, cmd ?? '')) {
  console.error(`usage: node autobuild/steps/ts6b-checks.mjs ${Object.keys(commands).join(' | ')}`);
  process.exit(2);
}
await commands[cmd]();
