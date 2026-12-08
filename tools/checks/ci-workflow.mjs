// Verifies the CI workflow: docs/ci/ci.yml when that file exists (the version waiting to be
// moved), else .github/workflows/ci.yml. Job `verify` runs the install, database setup, migrate
// and verify commands, starts no browser and checks that frozen-contract changes and browser-test
// exceptions are reviewed; job `e2e` runs the browser suite on its own. The workflow starts on
// pull requests into any branch and on pushes to main only: `push` has exactly
// `branches: [main]` under it and `pull_request` has no branch filter. Fixtures pass a folder
// holding the workflow as the first argument.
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

if (!found) {
  errors.push(`no workflow at ${candidates.join(' or ')}`);
} else {
  const lines = readFileSync(join(root, found), 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'));

  // Split into jobs: after `jobs:`, a line of exactly two spaces, a name and a colon.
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

  // The trigger section: the lines under the top-level line `on:` up to the next top-level line.
  // Trigger keys are its least indented lines; the block of a key is every following line
  // indented deeper. Empty lines are ignored. An inline section (`on: push`) has no keys.
  const indent = (l) => /^ */.exec(l)[0].length;
  const onAt = header.findIndex((l) => /^on:\s*$/.test(l));
  const triggers = {};
  // A second top-level `on` key (also quoted) is a shape the check cannot read: a parser that
  // keeps the last key would see triggers the check never looked at.
  if (header.filter((l) => /^(on|'on'|"on")\s*:/.test(l)).length > 1) {
    errors.push(`${found}: the workflow has more than one top-level "on" key`);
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
        errors.push(
          `${found}: the trigger section has a line the check cannot read: "${l.trim()}"`,
        );
        block = null;
        continue;
      }
      const [, key, rest] = m;
      if (key in triggers) {
        errors.push(`${found}: the trigger section names "${key}" twice`);
      }
      block = [];
      triggers[key] = { rest: rest.trim(), block };
    }
  }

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
}

finish('ci-workflow', errors, `${found ?? 'no workflow'} runs job verify and job e2e`);
