// Verifies the CI workflow: docs/ci/ci.yml when that file exists (the version waiting to be
// moved), else .github/workflows/ci.yml. `pnpm verify` is split over jobs: `static` runs every
// phase of tools/verify-run.mjs but the tests and checks that frozen-contract changes and
// browser-test exceptions are reviewed; `tests` runs the test phase in a matrix of shards 1 to n of
// n; `verify` needs both and has one step, which fails unless the result of each is `success`,
// under `if: always()` (GitHub takes a skipped job for a passed one, so a red part must make this
// job red, not skipped). These three jobs are compared line by line with the text this file
// expects (`gateJobs`; only comments and empty lines are free): a condition, a shell, a default, a
// `continue-on-error` or another way to write a command could each turn a red part green, so no
// line is left to interpretation. A wanted change of these jobs is made in both files. For the same
// reason the workflow has no top-level key but `name`, `on` and `jobs`, no job has a `name:` (a
// second check called "verify" could stand in for the first), and no other workflow has a job
// called verify. Job `e2e` runs the browser suite on its own; job `deploy` needs verify, e2e and
// migrate, shares a concurrency group with `migrate` and reads the output of `migrate`; job
// `migrate` needs verify and runs `pnpm standby:migrate`, never `pnpm db:migrate`, with the
// secrets STANDBY_URLS, STANDBY_REPLICATOR_URLS and STANDBY_SOURCE_URLS in its env
// (docs/design/part-31.md 2.4); both run under exactly `releaseCondition` (`always()` or
// `!cancelled()` would release a commit whose tests failed).
// The workflow starts on pull requests into any branch and on pushes to main only: `push` has
// exactly `branches: [main]` under it and `pull_request` has no filter at all. When
// .github/workflows/generated-migrations.yml exists it is checked too (TS10AS07): triggers exactly
// `schedule` and `workflow_dispatch`, runs `pnpm db:migrate --generated`, starts with the secret gate
// and gates every later step, uses no secret but MIGRATOR_PLATFORM_DATABASE_URL and that only in the
// environment of the gate step and of the step that runs the phase, has a concurrency group of its
// own (TS10AS17: in the group of job migrate it could cancel a waiting release) and a time limit,
// and runs on main only. Fixtures pass a folder holding the workflow as the first argument.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PHASE_NAMES } from '../verify-run.mjs';
import { finish, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;

const candidates = ['docs/ci/ci.yml', '.github/workflows/ci.yml'];
const releaseCondition = "github.ref == 'refs/heads/main' && github.event_name == 'push'";
const reviewedCondition = "github.event_name == 'pull_request' && github.base_ref == 'main'";
// `pnpm verify` runs `ensure` in front of every phase; the tests are the matrix of job `tests`.
const staticPhases = PHASE_NAMES.filter((name) => name !== 'ensure' && name !== 'test');
const machine = `
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_PASSWORD: postgres
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U postgres"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 20
    env:
      PGHOST: localhost
      PGUSER: postgres
      PGPASSWORD: postgres
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - name: Install packages
        run: pnpm install --frozen-lockfile
      - name: Create local roles and databases
        run: pnpm db:setup
      - name: Migrate
        run: pnpm db:migrate`;
/** The text of the three jobs of the gate, without comments and empty lines, for `n` shards. */
const gateJobs = (n) => ({
  static: `
    runs-on: ubuntu-24.04
    timeout-minutes: 30${machine}
${staticPhases
  .map(
    (name) => `      - name: ${name[0].toUpperCase()}${name.slice(1)}
        run: node tools/verify.mjs --only ${name}`,
  )
  .join('\n')}
      - name: Frozen-contract changes are reviewed
        if: ${reviewedCondition}
        run: node tools/checks/frozen.mjs --reviewed
      - name: Browser-test exceptions are reviewed
        if: ${reviewedCondition}
        run: node tools/checks/e2e-gate.mjs --reviewed`,
  tests: `
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    strategy:
      fail-fast: false
      matrix:
        shard: [${Array.from({ length: n }, (_, i) => i + 1).join(', ')}]${machine}
      - name: Tests
        run: node tools/verify.mjs --only test --shard \${{ matrix.shard }}/${n}`,
  verify: `
    needs: [static, tests]
    if: always()
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - name: Every part passed
        env:
          STATIC: \${{ needs.static.result }}
          TESTS: \${{ needs.tests.result }}
        run: test "$STATIC" = success && test "$TESTS" = success`,
});
const e2eCommands = [
  'pnpm install --frozen-lockfile',
  'pnpm db:setup',
  'pnpm exec playwright install --with-deps chromium',
  'pnpm test:e2e',
];
const standbySecrets = ['STANDBY_URLS', 'STANDBY_REPLICATOR_URLS', 'STANDBY_SOURCE_URLS'];
const errors = [];
const found = candidates.find((c) => existsSync(join(root, c)));

// A command counts when a non-comment line ends with it, so `run: pnpm verify` matches but
// `pnpm verify:all` does not.
function runs(lines, command) {
  const escaped = command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[\\s:|-])${escaped}\\s*$`);
  return lines.some((l) => re.test(l));
}

// The trigger section: the lines under the top-level line `on:` up to the next top-level line.
// Trigger keys are its least indented lines; the block of a key is every following line
// indented deeper. Empty lines are ignored. An inline section (`on: push`) has no keys.
const indent = (l) => /^ */.exec(l)[0].length;
function readTriggers(header, file) {
  const onAt = header.findIndex((l) => /^on:\s*$/.test(l));
  const triggers = {};
  // A second top-level `on` key (also quoted) is a shape the check cannot read: a parser that
  // keeps the last key would see triggers the check never looked at.
  if (header.filter((l) => /^(on|'on'|"on")\s*:/.test(l)).length > 1) {
    errors.push(`${file}: the workflow has more than one top-level "on" key`);
  }
  if (onAt >= 0) {
    const section = [];
    for (const l of header.slice(onAt + 1)) {
      if (l.trim() === '') continue;
      if (indent(l) === 0) break;
      section.push(l);
    }
    const keyIndent = section.length > 0 ? indent(section[0]) : 0;
    let block = null;
    for (const l of section) {
      if (indent(l) > keyIndent && block) {
        block.push(l);
        continue;
      }
      const m = indent(l) === keyIndent ? /^ +([A-Za-z0-9_-]+):(.*)$/.exec(l) : null;
      if (!m) {
        errors.push(`${file}: the trigger section has a line the check cannot read: "${l.trim()}"`);
        block = null;
        continue;
      }
      const [, key, rest] = m;
      if (key in triggers) {
        errors.push(`${file}: the trigger section names "${key}" twice`);
      }
      block = [];
      triggers[key] = { rest: rest.trim(), block };
    }
  }
  return triggers;
}

// Split into jobs: after `jobs:`, a line of exactly two spaces, a name and a colon. Returns the
// lines before `jobs:` and the lines of each job.
function splitJobs(lines) {
  const jobsAt = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  const header = jobsAt < 0 ? lines : lines.slice(0, jobsAt);
  const jobs = {};
  let current = null;
  if (jobsAt >= 0) {
    for (const l of lines.slice(jobsAt + 1)) {
      const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(l);
      if (m) {
        current = [];
        jobs[m[1]] = current;
      } else if (current) current.push(l);
    }
  }
  return { header, jobs };
}

// The jobs a job needs. `needs:` is either inline (`needs: [a, b]` or `needs: a`) or a list of
// `- a` lines below it; only those count, so a later line that mentions a job name is not taken
// for a need.
function needsOf(job) {
  const at = job.findIndex((l) => /^ {4}needs:/.test(l));
  if (at < 0) return [];
  let text = job[at].replace(/^ {4}needs:/, '').replace(/\s#.*$/, '');
  if (text.trim() === '') {
    for (const l of job.slice(at + 1)) {
      if (!/^ {6,}- /.test(l)) break;
      text += ` ${l.replace(/\s#.*$/, '').replace(/^\s*- /, '')}`;
    }
  }
  return text.match(/[\w-]+/g) ?? [];
}

if (!found) {
  errors.push(`no workflow at ${candidates.join(' or ')}`);
} else {
  const lines = readFileSync(join(root, found), 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'));

  const { header, jobs } = splitJobs(lines);

  const triggers = readTriggers(header, found);

  for (const trigger of ['push', 'pull_request']) {
    if (!triggers[trigger]) {
      errors.push(`${found} has no ${trigger} trigger`);
    } else if (triggers[trigger].rest !== '') {
      errors.push(
        `${found}: the trigger section has a line the check cannot read: "${trigger}:${triggers[trigger].rest}"`,
      );
    }
  }
  const branchesKey = /^\s+branches\s*:/;
  const push = triggers.push;
  if (push && push.rest === '') {
    if (!push.block.some((l) => branchesKey.test(l))) {
      errors.push(`${found}: the push trigger has no "branches" filter`);
    } else if (
      push.block.length !== 1 ||
      !/^\s+branches:\s*\[\s*(main|'main'|"main")\s*\]\s*$/.test(push.block[0])
    ) {
      errors.push(`${found}: the push trigger must be limited to main (only "branches: [main]")`);
    }
  }
  const pullRequest = triggers.pull_request;
  if (pullRequest?.block.some((l) => /^\s+branches(-ignore)?\s*:/.test(l))) {
    errors.push(`${found}: the pull_request trigger must have no branch filter`);
  } else if (pullRequest?.block.length > 0) {
    errors.push(
      `${found}: the pull_request trigger must have no filter: "${pullRequest.block[0].trim()}"`,
    );
  }

  // Nothing outside the jobs may change how they run (`defaults`, `env`), and every line at the
  // indent of a job is the plain name of one, given once.
  const topLevel = lines.filter((l) => /^\S/.test(l) && !/^(name|on|'on'|"on"|jobs)\s*:/.test(l));
  for (const l of topLevel) {
    errors.push(`${found}: only "name", "on" and "jobs" may stand at the top level, not "${l}"`);
  }
  if (lines.filter((l) => /^jobs\s*:/.test(l)).length !== 1) {
    errors.push(`${found}: the workflow must have "jobs:" exactly once`);
  }
  const jobLines = lines
    .slice(lines.findIndex((l) => /^jobs:\s*$/.test(l)) + 1)
    .filter((l) => indent(l) > 0 && indent(l) <= 3 && l.trim() !== '');
  for (const [i, l] of jobLines.entries()) {
    if (
      !/^ {2}[A-Za-z0-9_-]+:\s*$/.test(l) ||
      jobLines.findIndex((x) => x.trim() === l.trim()) < i
    ) {
      errors.push(`${found}: "${l.trim()}" is no plain name of a job, or is given twice`);
    }
  }
  for (const [name, job] of Object.entries(jobs)) {
    if (job.some((l) => /^ {4}["']?name["']?\s*:/.test(l))) {
      errors.push(`${found}: job ${name} must have no "name:" (its key is the name of its check)`);
    }
  }

  // The gate, line by line. The number of shards is the one thing read from the workflow.
  const shardLine = (jobs.tests ?? []).find((l) => /^ {8}shard:/.test(l)) ?? '';
  const shards = Math.max(2, (shardLine.match(/\d+/g) ?? []).length);
  for (const [name, text] of Object.entries(gateJobs(shards))) {
    const job = jobs[name];
    if (!job) {
      errors.push(`${found} has no job "${name}"`);
      continue;
    }
    const got = job.filter((l) => l.trim() !== '').map((l) => l.trimEnd());
    const want = text.split('\n').slice(1);
    const at = want.findIndex((l, i) => l !== got[i]);
    const line = (l) => (l === undefined ? 'nothing' : `"${l.trim()}"`);
    if (at >= 0) {
      errors.push(
        `${found}: job ${name} must have ${line(want[at])} where it has ${line(got[at])} (tools/checks/ci-workflow.mjs, gateJobs)`,
      );
    } else if (got.length > want.length) {
      errors.push(
        `${found}: job ${name} must end before ${line(got[want.length])} (tools/checks/ci-workflow.mjs, gateJobs)`,
      );
    }
  }

  // No other workflow gives a check of the name pull requests wait for.
  const folder = join(root, '.github/workflows');
  for (const file of existsSync(folder) ? readdirSync(folder) : []) {
    if (file === 'ci.yml' || !/\.ya?ml$/.test(file)) continue;
    const text = readFileSync(join(folder, file), 'utf8');
    if (/^\s+["']?verify["']?\s*:|^ {4}["']?name["']?\s*:\s*["']?verify\b/m.test(text)) {
      errors.push(`.github/workflows/${file}: must have no job called "verify"`);
    }
  }

  const e2e = jobs.e2e;
  if (!e2e) {
    errors.push(`${found} has no job "e2e"`);
  } else {
    for (const command of e2eCommands) {
      if (!runs(e2e, command)) errors.push(`${found}: job e2e does not run "${command}"`);
    }
    if (!e2e.some((l) => /image:\s*postgres:16\s*$/.test(l))) {
      errors.push(`${found}: job e2e needs "image: postgres:16"`);
    }
    if (!e2e.some((l) => /E2E_BROWSER:\s*bundled\s*$/.test(l))) {
      errors.push(`${found}: job e2e needs "E2E_BROWSER: bundled"`);
    }
    const c = e2e.findIndex((l) => /^ {4}concurrency:\s*$/.test(l));
    const group = c < 0 ? undefined : e2e.slice(c + 1).find((l) => /^\s+group:/.test(l));
    if (!group || !group.includes('github.ref')) {
      errors.push(`${found}: job e2e needs a "concurrency" block whose group names github.ref`);
    }
    if (e2e.some((l) => l.includes('secrets.'))) {
      errors.push(`${found}: job e2e must use no secret`);
    }
    if (e2e.some((l) => l.includes('--retries'))) {
      errors.push(`${found}: job e2e must not retry tests (--retries)`);
    }
    if (e2e.some((l) => l.includes('continue-on-error'))) {
      errors.push(`${found}: job e2e must not use continue-on-error`);
    }
    if (!e2e.some((l) => /^ {4}timeout-minutes: 45\s*$/.test(l))) {
      errors.push(`${found}: job e2e needs "timeout-minutes: 45"`);
    }
    if (e2e.some((l) => /^\s*(- )?if:/.test(l))) {
      errors.push(`${found}: job e2e must not have an "if:" line`);
    }
  }

  const migrate = jobs.migrate;
  const deploy = jobs.deploy;
  // A release runs on main only and only when what it needs succeeded, which GitHub drops as soon as
  // the condition names a status function.
  for (const [name, job] of Object.entries({ migrate, deploy })) {
    if (!job) continue;
    const conditions = job.filter((l) => /^ {4}["']?if["']?\s*:/.test(l)).map((l) => l.trimEnd());
    if (conditions.length !== 1 || conditions[0] !== `    if: ${releaseCondition}`) {
      errors.push(`${found}: job ${name} must have exactly "if: ${releaseCondition}"`);
    }
  }
  // Migrations reach the standby first (docs/design/part-31.md 2.4): job migrate runs
  // standby:migrate (db:migrate refuses while a standby is configured) and passes its secrets.
  if (!migrate) {
    errors.push(`${found} has no job "migrate"`);
  } else {
    if (!needsOf(migrate).includes('verify')) {
      errors.push(`${found}: job migrate must need "verify"`);
    }
    if (!runs(migrate, 'pnpm standby:migrate')) {
      errors.push(`${found}: job migrate does not run "pnpm standby:migrate"`);
    }
    // Any form of the command: with arguments, `pnpm run`, options of pnpm, chained or quoted;
    // not `db:migrate:<x>` or `db:migrate-<x>`.
    const dbMigrate =
      /(^|[\s:|;&('"`-])pnpm(\s+--?[\w-]+(=\S*)?)*\s+(run\s+)?(--?[\w-]+(=\S*)?\s+)*db:migrate(?![\w:-])/;
    if (migrate.some((l) => dbMigrate.test(l))) {
      errors.push(
        `${found}: job migrate must not run "pnpm db:migrate" (pnpm standby:migrate migrates the standbys first)`,
      );
    }
    // The job-level env: the lines indented deeper than `    env:` that follow it.
    const envAt = migrate.findIndex((l) => /^ {4}env:\s*$/.test(l));
    const jobEnv = [];
    if (envAt >= 0) {
      for (const l of migrate.slice(envAt + 1)) {
        if (l.trim() === '') continue;
        if (indent(l) <= 4) break;
        jobEnv.push(l);
      }
    }
    for (const secret of standbySecrets) {
      const line = new RegExp(`^ {6}${secret}:\\s*\\$\\{\\{\\s*secrets\\.${secret}\\s*\\}\\}\\s*$`);
      if (!jobEnv.some((l) => line.test(l))) {
        errors.push(
          `${found}: job migrate must have "${secret}: \${{ secrets.${secret} }}" in its env`,
        );
      }
    }
  }
  const groupOf = (job) => {
    const c = job.findIndex((l) => /^ {4}concurrency:\s*$/.test(l));
    const g = c < 0 ? undefined : job.slice(c + 1).find((l) => /^\s+group:/.test(l));
    return g ? g.replace(/^\s+group:\s*/, '').trim() : undefined;
  };
  if (!deploy) {
    errors.push(`${found} has no job "deploy"`);
  } else {
    const needs = needsOf(deploy);
    for (const need of ['verify', 'e2e', 'migrate']) {
      if (!needs.includes(need)) {
        errors.push(`${found}: job deploy must need "${need}"`);
      }
    }
    if (!migrate || !groupOf(migrate) || groupOf(migrate) !== groupOf(deploy)) {
      errors.push(`${found}: jobs migrate and deploy must share one "concurrency" group`);
    }
    if (!deploy.some((l) => l.includes('needs.migrate.outputs.'))) {
      errors.push(
        `${found}: job deploy has no step that fails when the migration did not run (it must read needs.migrate.outputs)`,
      );
    }
  }
}

// The hourly workflow (docs/design/part-33.md 2.2), checked when the file exists.
const generatedFile = '.github/workflows/generated-migrations.yml';
const secretName = 'MIGRATOR_PLATFORM_DATABASE_URL';
const generatedGroup = 'generated-migrations';
const generatedMinutes = '15';
const concurrencyOf = (job) => {
  const c = job.findIndex((l) => /^ {4}concurrency:\s*$/.test(l));
  if (c < 0) return {};
  const block = [];
  for (const l of job.slice(c + 1)) {
    if (l.trim() !== '' && indent(l) <= 4) break;
    block.push(l);
  }
  const value = (key) => block.find((l) => new RegExp(`^\\s+${key}:`).test(l));
  return {
    group: value('group')
      ?.replace(/^\s+group:\s*/, '')
      .trim(),
    cancel: value('cancel-in-progress')
      ?.replace(/^\s+cancel-in-progress:\s*/, '')
      .trim(),
  };
};
if (existsSync(join(root, generatedFile))) {
  const lines = readFileSync(join(root, generatedFile), 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'));
  const { header, jobs } = splitJobs(lines);
  const triggers = readTriggers(header, generatedFile);
  const names = Object.keys(triggers).sort().join(', ');
  if (names !== 'schedule, workflow_dispatch') {
    errors.push(
      `${generatedFile}: the triggers must be exactly "schedule" and "workflow_dispatch", not "${names}"`,
    );
  }
  const all = Object.values(jobs).flat();
  if (Object.keys(jobs).length === 0) errors.push(`${generatedFile} has no job`);
  if (!runs(all, 'pnpm db:migrate --generated')) {
    errors.push(`${generatedFile} does not run "pnpm db:migrate --generated"`);
  }
  for (const l of lines) {
    for (const m of l.matchAll(/secrets\.([A-Za-z0-9_]+)/g)) {
      if (m[1] !== secretName) {
        errors.push(`${generatedFile}: uses the secret ${m[1]}; only ${secretName} is allowed`);
      }
    }
  }
  // Every other way to reach a secret: an index (`secrets['X']`) or the whole context
  // (`toJSON(secrets)`), in an expression or an `if:` condition.
  for (const l of lines) {
    const exprs = [...l.matchAll(/\$\{\{(.*?)\}\}/g)].map((m) => m[1]);
    const cond = /^\s*(- )?if:(.*)$/.exec(l);
    if (cond) exprs.push(cond[2]);
    for (const e of exprs) {
      if (/\bsecrets\b/.test(e.replace(/\bsecrets\.[A-Za-z0-9_]+/g, ''))) {
        errors.push(
          `${generatedFile}: reaches the secrets other than by name ("${e.trim()}"); only secrets.${secretName} is allowed`,
        );
      }
    }
  }
  if (lines.some((l) => /^\s*secrets:\s*inherit/.test(l))) {
    errors.push(`${generatedFile}: must not pass every secret ("secrets: inherit")`);
  }
  const secretIn = (some) =>
    some.some((l) => /\bsecrets\b/.test(l) && !/^\s*secrets:\s*inherit/.test(l));
  const secretOutside = (where) =>
    errors.push(
      `${generatedFile}: ${where}: the secret is outside the "env:" of the gate step and of the step that runs the phase`,
    );
  if (secretIn(header)) secretOutside('the top level');
  for (const [name, job] of Object.entries(jobs)) {
    const c = concurrencyOf(job);
    // One waiting job per group: in the group of job migrate this job could cancel a release.
    if (c.group !== generatedGroup) {
      errors.push(
        `${generatedFile}: job ${name} needs the concurrency group "${generatedGroup}", its own and not that of a release`,
      );
    }
    if (!job.some((l) => new RegExp(`^ {4}timeout-minutes:\\s*${generatedMinutes}\\s*$`).test(l))) {
      errors.push(`${generatedFile}: job ${name} needs "timeout-minutes: ${generatedMinutes}"`);
    }
    if (c.cancel !== 'false') {
      errors.push(`${generatedFile}: job ${name} needs "cancel-in-progress: false"`);
    }
    // The job holds the secret of the hosted database, so it runs on main only.
    if (!job.some((l) => /^ {4}if:\s*github\.ref == 'refs\/heads\/main'\s*$/.test(l))) {
      errors.push(`${generatedFile}: job ${name} needs "if: github.ref == 'refs/heads/main'"`);
    }
    // Steps: a line "- " at the step indent starts one.
    const stepIndent = Math.min(...job.filter((l) => /^\s*- /.test(l)).map(indent));
    const steps = [];
    const before = [];
    for (const l of job) {
      if (indent(l) === stepIndent && /^\s*- /.test(l)) steps.push([l]);
      else if (steps.length > 0) steps[steps.length - 1].push(l);
      else before.push(l);
    }
    if (secretIn(before)) secretOutside(`job ${name}`);
    for (const [k, step] of steps.entries()) {
      if (k === 0 || step.some((l) => l.includes('pnpm db:migrate'))) {
        const line = new RegExp(
          `^\\s+${secretName}:\\s*\\$\\{\\{ secrets\\.${secretName} \\}\\}\\s*$`,
        );
        if (!step.some((l) => line.test(l))) {
          errors.push(
            `${generatedFile}: job ${name}: the step "${step[0].trim()}" has no "${secretName}" in its own "env:"`,
          );
        }
      } else if (secretIn(step)) {
        secretOutside(`job ${name}, step "${step[0].trim()}"`);
      }
    }
    const [gate, ...later] = steps;
    const text = gate ? gate.join('\n') : '';
    if (
      !gate ||
      !/\bid:\s*gate\s*$/m.test(text) ||
      !text.includes(`-n "$${secretName}"`) ||
      !text.includes('run=true') ||
      !text.includes('GITHUB_OUTPUT')
    ) {
      errors.push(
        `${generatedFile}: job ${name} must start with the secret gate step ("Check the secret", id gate)`,
      );
    }
    for (const step of later) {
      if (!step.some((l) => /^\s*(- )?if:\s*steps\.gate\.outputs\.run == 'true'\s*$/.test(l))) {
        errors.push(
          `${generatedFile}: job ${name}: the step "${step[0].trim()}" has no "if: steps.gate.outputs.run == 'true'"`,
        );
      }
    }
  }
}

finish(
  'ci-workflow',
  errors,
  `${found ?? 'no workflow'} runs jobs static, tests, verify, e2e, migrate and deploy`,
);
