// Verifies the CI workflow: docs/ci/ci.yml when that file exists (the version waiting to be
// moved), else .github/workflows/ci.yml. Job `verify` runs the install, database setup, migrate
// and verify commands, starts no browser and checks that frozen-contract changes and browser-test
// exceptions are reviewed; job `e2e` runs the browser suite on its own; job `deploy` needs verify,
// e2e and migrate, shares a concurrency group with `migrate` and reads the output of `migrate`;
// job `migrate` runs `pnpm standby:migrate`, never `pnpm db:migrate`, with the secrets
// STANDBY_URLS, STANDBY_REPLICATOR_URLS and STANDBY_SOURCE_URLS in its env (docs/design/part-31.md
// 2.4). A step of job `deploy` that takes the North American project (design 2.20) is optional;
// when there is one it rewrites the region first, comes after the EU's steps and runs only when the
// project's secret is set. Then the step of each client project also compares the variables it pulled
// with its region (tools/deploy/region-env.mjs) between `vercel pull` and `vercel build`, so a project
// never runs as another region's.
// The workflow starts on pull requests into any branch and on pushes to main only: `push` has
// exactly `branches: [main]` under it and `pull_request` has no branch filter. When
// .github/workflows/generated-migrations.yml exists it is checked too (TS10AS07): triggers exactly
// `schedule` and `workflow_dispatch`, runs `pnpm db:migrate --generated`, starts with the secret gate
// and gates every later step, uses no secret but MIGRATOR_PLATFORM_DATABASE_URL and that only in the
// environment of the gate step and of the step that runs the phase, has a concurrency group of its
// own (TS10AS17: in the group of job migrate it could cancel a waiting release) and a time limit,
// and runs on main only. Fixtures pass a folder holding the workflow as the first argument.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { finish, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;

const candidates = ['docs/ci/ci.yml', '.github/workflows/ci.yml'];
const verifyCommands = [
  'pnpm install --frozen-lockfile',
  'pnpm db:setup',
  'pnpm db:migrate',
  'pnpm verify',
];
const e2eCommands = [
  'pnpm install --frozen-lockfile',
  'pnpm db:setup',
  'pnpm exec playwright install --with-deps chromium',
  'pnpm test:e2e',
];
const standbySecrets = ['STANDBY_URLS', 'STANDBY_REPLICATOR_URLS', 'STANDBY_SOURCE_URLS'];
const reviewedCommands = [
  'node tools/checks/frozen.mjs --reviewed',
  'node tools/checks/e2e-gate.mjs --reviewed',
];

const errors = [];
const found = candidates.find((c) => existsSync(join(root, c)));

// A command counts when a non-comment line ends with it, so `run: pnpm verify` matches but
// `pnpm verify:all` does not.
function runs(lines, command) {
  const escaped = command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[\\s:|-])${escaped}\\s*$`);
  return lines.some((l) => re.test(l));
}

// Job `deploy`, the North American client project (docs/design/part-31.md 2.20): its secret is unset
// until the project exists, so the step may be missing, and must be skipped without the secret.
function checkNorthAmerica(deploy) {
  const project = 'VERCEL_CLIENT_NA_PROJECT_ID';
  const secret = (name) => new RegExp(`\\$\\{\\{\\s*(secrets|env)\\.${name}\\s*\\}\\}`);
  // The steps of the job, each with the lines of its `env:` and of its `run:`.
  const steps = [];
  for (const l of deploy) {
    if (/^ {6}- /.test(l)) steps.push([]);
    steps.at(-1)?.push(l.replace(/^ {6}- /, '        '));
  }
  const blockOf = (step, key) => {
    const at = step.findIndex((l) => l.startsWith(`        ${key}:`));
    if (at < 0) return [];
    const end = step.findIndex((l, i) => i > at && /^ {0,8}\S/.test(l));
    return [
      step[at].slice(`        ${key}:`.length),
      ...step.slice(at + 1, end < 0 ? undefined : end),
    ].map((l) => l.trim());
  };
  const takes = (step, name) => blockOf(step, 'env').some((l) => secret(name).test(l));
  const lastEu = ['VERCEL_CLIENT_PROJECT_ID', 'VERCEL_ADMIN_PROJECT_ID'].map((name) =>
    steps.findLastIndex((s) => takes(s, name)),
  );
  // The comparison of a step with its region: after the pull that writes the variables, before the
  // build, and as a line of its own, so its exit code ends the step.
  const comparesRegion = (step, region) => {
    const command = `node tools/deploy/region-env.mjs --region ${region}`;
    const run = blockOf(step, 'run');
    const pull = run.findIndex((l) => /\bvercel(@\S+)?\s+pull\b/.test(l));
    const build = run.findIndex((l) => /\bvercel(@\S+)?\s+build\b/.test(l));
    const at = run.indexOf(command);
    if (pull >= 0 && at > pull && (build < 0 || at < build)) return;
    errors.push(
      `${found}: the step of job deploy that takes ${region === 'eu' ? 'VERCEL_CLIENT_PROJECT_ID' : project} must run "${command}" between "vercel pull" and "vercel build"`,
    );
  };
  const na = steps.flatMap((s, i) => (takes(s, project) ? [i] : []));
  if (na.length === 0) return;
  // With two client projects their settings can be mixed up, so both steps compare.
  for (const s of steps) if (takes(s, 'VERCEL_CLIENT_PROJECT_ID')) comparesRegion(s, 'eu');
  for (const i of na) comparesRegion(steps[i], 'na');

  // The region, read from packages/db/src/regions.ts so it is written once (a fixture has no copy).
  const regions = readFileSync(join(repoRoot, 'packages/db/src/regions.ts'), 'utf8');
  const region = /^ {2}na: \{.*\bhostingRegion: '([a-z]{3}[0-9])'/m.exec(regions)?.[1];
  if (!region) {
    errors.push('packages/db/src/regions.ts: REGIONS.na.hostingRegion could not be read');
    return;
  }
  const rewrite = `node tools/deploy/regions.mjs --region ${region}`;
  const condition = `steps.gate.outputs.run == 'true' && env.${project} != ''`;
  const where = `${found}: the step of job deploy that takes ${project}`;
  // Without the job's own env the condition of the step is false for ever.
  const jobEnv = deploy.slice(
    0,
    deploy.findIndex((l) => /^ {4}steps:/.test(l)),
  );
  if (!jobEnv.some((l) => l.trim() === `${project}: \${{ secrets.${project} }}`)) {
    errors.push(
      `${found}: job deploy must have "${project}: \${{ secrets.${project} }}" in its env, which the "if:" of the North American step reads`,
    );
  }
  for (const i of na) {
    const run = blockOf(steps[i], 'run');
    const build = run.findIndex((l) => /\bvercel(@\S+)?\s+build\b/.test(l));
    const before = build < 0 ? run : run.slice(0, build);
    const rewrites = before.filter((l) => l.includes('tools/deploy/regions.mjs'));
    if (rewrites.length === 0 || rewrites.some((l) => l !== rewrite)) {
      errors.push(`${where} must run "${rewrite}" before "vercel build"`);
    }
    if (lastEu.some((eu) => eu < 0 || eu > i)) {
      errors.push(
        `${where} must come after the steps that deploy the EU client and admin apps (it rewrites the region of the checkout)`,
      );
    }
    if (blockOf(steps[i], 'if').join(' ').trim() !== condition) {
      errors.push(`${where} must have "if: ${condition}"`);
    }
  }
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
  }

  const verify = jobs.verify;
  if (!verify) {
    errors.push(`${found} has no job "verify"`);
  } else {
    for (const command of verifyCommands) {
      if (!runs(verify, command)) errors.push(`${found} does not run "${command}"`);
    }
    if (!verify.some((l) => /fetch-depth:\s*0\s*$/.test(l))) {
      errors.push(`${found}: job verify needs "fetch-depth: 0" on its checkout`);
    }
    for (const reviewedCommand of reviewedCommands) {
      const at = verify.findIndex((l) => l.includes(reviewedCommand) && /run:/.test(l));
      if (at < 0) {
        errors.push(`${found}: job verify has no step that runs "${reviewedCommand}"`);
      } else {
        let start = at;
        while (start > 0 && !/^\s*- /.test(verify[start])) start--;
        const cond = verify.slice(start, at).find((l) => /^\s*(- )?if:/.test(l));
        if (!cond || !cond.includes('pull_request') || !cond.includes('main')) {
          errors.push(
            `${found}: the reviewed step of job verify must run under an "if:" that names pull_request and main`,
          );
        }
      }
    }
    if (verify.some((l) => l.includes('playwright') || l.includes('test:e2e'))) {
      errors.push(`${found}: job verify must not run the browser suite (job e2e does)`);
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
    if (e2e.some((l) => /^\s*(- )?if:/.test(l))) {
      errors.push(`${found}: job e2e must not have an "if:" line`);
    }
  }

  const migrate = jobs.migrate;
  const deploy = jobs.deploy;
  // Migrations reach the standby first (docs/design/part-31.md 2.4): job migrate runs
  // standby:migrate (db:migrate refuses while a standby is configured) and passes its secrets.
  if (!migrate) {
    errors.push(`${found} has no job "migrate"`);
  } else {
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
    // `needs:` is either inline (`needs: [a, b]` or `needs: a`) or a list of `- a` lines below it;
    // only those count, so a later line that mentions a job name is not taken for a need.
    const needsAt = deploy.findIndex((l) => /^ {4}needs:/.test(l));
    let needsText = '';
    if (needsAt >= 0) {
      needsText = deploy[needsAt].replace(/^ {4}needs:/, '').replace(/\s#.*$/, '');
      if (needsText.trim() === '') {
        for (const l of deploy.slice(needsAt + 1)) {
          if (!/^ {6,}- /.test(l)) break;
          needsText += ` ${l.replace(/\s#.*$/, '')}`;
        }
      }
    }
    for (const need of ['verify', 'e2e', 'migrate']) {
      if (!new RegExp(`\\b${need}\\b`).test(needsText)) {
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
    checkNorthAmerica(deploy);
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
  `${found ?? 'no workflow'} runs jobs verify, e2e, migrate and deploy`,
);
