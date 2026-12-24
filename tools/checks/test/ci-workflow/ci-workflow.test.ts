// Tests of the ci-workflow check (autobuild/SPEC.md of track TCI, QCI.1 and QCI.2): GitHub runs
// the workflow on pull requests and on pushes to main only. Every case takes the repository's
// own workflow, replaces its trigger section (from the line `on:` up to the line `jobs:`),
// writes the result under a temporary root and runs `node tools/checks/ci-workflow.mjs <root>`.
// The workflow text is read at run time, never pasted here: it holds words other checks look for.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const checkFile = join(repo, 'tools', 'checks', 'ci-workflow.mjs');
const fixtures = join(repo, 'tools', 'checks', 'fixtures', 'ci-workflow');
const workflowRel = join('.github', 'workflows', 'ci.yml');

const E1 = 'the push trigger has no "branches" filter';
const E2 = 'the push trigger must be limited to main';
const E3 = 'the pull_request trigger must have no branch filter';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function run(root: string): { status: number | null; out: string; stderr: string } {
  const r = spawnSync('node', [checkFile, root], { encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}`, stderr: r.stderr };
}

// The repository's workflow with its trigger section replaced by `section` (lines, no `jobs:`).
function withTrigger(section: string[] | null): string {
  const lines = readFileSync(join(repo, workflowRel), 'utf8').split('\n');
  if (section === null) return lines.join('\n');
  const start = lines.findIndex((l) => /^on:/.test(l));
  const end = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return [...lines.slice(0, start), ...section, '', ...lines.slice(end)].join('\n');
}

function check(section: string[] | null) {
  const root = mkdtempSync(join(tmpdir(), 'ci-workflow-'));
  roots.push(root);
  const file = join(root, workflowRel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, withTrigger(section));
  return run(root);
}

const pushWith = (...under: string[]) => ['on:', '  push:', ...under, '  pull_request:'];

describe('ci-workflow: the triggers', () => {
  it('passes the workflow as it is in the repository', () => {
    const r = check(null);
    expect(r.out).toContain('ci-workflow ok');
    expect(r.status).toBe(0);
  });

  it.each([
    ['bare main', pushWith('    branches: [main]')],
    ['single quotes', pushWith("    branches: ['main']")],
    ['double quotes', pushWith('    branches: ["main"]')],
    ['spaces inside the brackets', pushWith('    branches: [ main ]')],
    ['spaces at the line end', pushWith('    branches: [main]  ')],
    [
      'empty lines in the trigger section',
      ['on:', '  push:', '', '    branches: [main]', '', '  pull_request:'],
    ],
  ])('accepts push limited to main: %s', (_name, section) => {
    const r = check(section);
    expect(r.out).toContain('ci-workflow ok');
    expect(r.status).toBe(0);
  });

  it('refuses push with nothing under it (E1, not E2)', () => {
    const r = check(pushWith());
    expect(r.status).toBe(1);
    expect(r.out).toContain(E1);
    expect(r.out).not.toContain(E2);
  });

  it.each([
    ['only branches-ignore', pushWith('    branches-ignore: [main]')],
    ['only tags', pushWith("    tags: ['v*']")],
    ['only a comment line', pushWith('    # branches: [main]')],
  ])('refuses push without a branches filter: %s', (_name, section) => {
    const r = check(section);
    expect(r.status).toBe(1);
    expect(r.out).toContain(E1);
  });

  it.each([
    ["'**'", "['**']"],
    ["'*'", "['*']"],
    ['main and claude/**', "[main, 'claude/**']"],
    ['mainline', '[mainline]'],
    ['empty list', '[]'],
  ])('refuses a branches filter that is not main: %s', (_name, list) => {
    const r = check(pushWith(`    branches: ${list}`));
    expect(r.status).toBe(1);
    expect(r.out).toContain(E2);
    expect(r.out).not.toContain(E1);
  });

  it.each([
    ['one item', pushWith('    branches:', '      - main')],
    ['two items', pushWith('    branches:', '      - main', '      - develop')],
  ])('refuses a block list under branches: %s', (_name, section) => {
    const r = check(section);
    expect(r.status).toBe(1);
    expect(r.out).toContain(E2);
  });

  it.each([
    ['tags', pushWith('    branches: [main]', "    tags: ['v*']")],
    ['branches-ignore', pushWith('    branches: [main]', '    branches-ignore: [x]')],
  ])('refuses a second line under push: %s', (_name, section) => {
    const r = check(section);
    expect(r.status).toBe(1);
    expect(r.out).toContain(E2);
  });

  it.each([
    ['a list', ['on: [push, pull_request]']],
    ['a single word', ['on: push']],
  ])('refuses an inline trigger section: %s', (_name, section) => {
    const r = check(section);
    expect(r.status).toBe(1);
    expect(r.out).toContain('ci-workflow check failed');
  });

  it.each([
    ['inline', [...pushWith('    branches: [main]'), 'on: push']],
    ['quoted', [...pushWith('    branches: [main]'), '"on":', '  push:', '  pull_request:']],
  ])('refuses a second top-level on key after the accepted section: %s', (_name, section) => {
    const r = check(section);
    expect(r.status).toBe(1);
    expect(r.out).toContain('more than one top-level "on" key');
  });

  it.each([
    ['branches', '    branches: [main]'],
    ['branches-ignore', '    branches-ignore: [x]'],
  ])('refuses a branch filter under pull_request: %s', (_name, line) => {
    const r = check(['on:', '  push:', '    branches: [main]', '  pull_request:', line]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(E3);
  });

  it.each(['push-no-branch-filter', 'push-all-branches', 'pull-request-branch-filter'])(
    'fails on the fixture %s with exactly its one expected error',
    (name) => {
      const r = run(join(fixtures, name));
      expect(r.status).toBe(1);
      const errorLines = r.stderr.split('\n').filter((l) => l.startsWith('  '));
      expect(errorLines).toHaveLength(1);
      const expected = readFileSync(join(fixtures, name, 'expect.txt'), 'utf8').trim();
      expect(errorLines[0]).toContain(expected);
    },
  );
});

// TS7AS04 (docs/design/part-31.md 2.4): job migrate runs `pnpm standby:migrate`, which migrates the
// standbys before their primaries, never `pnpm db:migrate`, and its env names every secret of
// the standbys.
describe('ci-workflow: the migrate job', () => {
  const ref = (secret: string) => `\${{ secrets.${secret} }}`;
  const S1 = 'job migrate does not run "pnpm standby:migrate"';
  const S2 = 'job migrate must not run "pnpm db:migrate"';
  const S3 = (secret: string) => `job migrate must have "${secret}: ${ref(secret)}" in its env`;
  const runLine = '        run: pnpm standby:migrate';
  const urlsLine = `      STANDBY_URLS: ${ref('STANDBY_URLS')}`;

  // The repository's workflow with `from` (once, as a whole line) replaced by `to`.
  function checkWith(from: string, to: string[]) {
    const lines = readFileSync(join(repo, workflowRel), 'utf8').split('\n');
    const at = lines.indexOf(from);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(lines.lastIndexOf(from)).toBe(at);
    const root = mkdtempSync(join(tmpdir(), 'ci-workflow-'));
    roots.push(root);
    const file = join(root, workflowRel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, [...lines.slice(0, at), ...to, ...lines.slice(at + 1)].join('\n'));
    return run(root);
  }

  it.each([
    'migrate-runs-db-migrate',
    'migrate-without-standby-migrate',
    'migrate-without-standby-secret',
    'migrate-without-standby-source',
  ])('fails on the fixture %s with exactly its one expected error', (name) => {
    const r = run(join(fixtures, name));
    expect(r.status).toBe(1);
    const errorLines = r.stderr.split('\n').filter((l) => l.startsWith('  '));
    expect(errorLines).toHaveLength(1);
    const expected = readFileSync(join(fixtures, name, 'expect.txt'), 'utf8').trim();
    expect(errorLines[0]).toContain(expected);
  });

  it('refuses the old step that runs pnpm db:migrate', () => {
    const r = checkWith(runLine, ['        run: pnpm db:migrate']);
    expect(r.status).toBe(1);
    expect(r.out).toContain(S1);
    expect(r.out).toContain(S2);
  });

  it.each([
    ['with arguments', 'pnpm standby:migrate && pnpm db:migrate --target dev'],
    ['through pnpm run', 'pnpm standby:migrate; pnpm run db:migrate'],
    ['in quotes', `pnpm standby:migrate && bash -c "pnpm db:migrate"`],
    ['after options of pnpm', 'pnpm standby:migrate && pnpm --silent run --if-present db:migrate'],
  ])('refuses pnpm db:migrate %s', (_name, command) => {
    const r = checkWith(runLine, [`        run: ${command}`]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(S2);
  });

  it('accepts a command of another name that starts like db:migrate', () => {
    const r = checkWith(runLine, [runLine, '      - run: pnpm db:migrate-report']);
    expect(r.out).toContain('ci-workflow ok');
    expect(r.status).toBe(0);
  });

  it('refuses STANDBY_URLS missing from the env of the job', () => {
    const r = checkWith(urlsLine, []);
    expect(r.status).toBe(1);
    expect(r.out).toContain(S3('STANDBY_URLS'));
    expect(r.out).not.toContain(S3('STANDBY_REPLICATOR_URLS'));
  });

  it('refuses STANDBY_URLS set in the env of a step instead of the job', () => {
    const lines = readFileSync(join(repo, workflowRel), 'utf8')
      .split('\n')
      .filter((l) => l !== urlsLine);
    const at = lines.indexOf(runLine);
    expect(at).toBeGreaterThanOrEqual(0);
    lines.splice(at + 1, 0, '        env:', `    ${urlsLine}`);
    const root = mkdtempSync(join(tmpdir(), 'ci-workflow-'));
    roots.push(root);
    mkdirSync(dirname(join(root, workflowRel)), { recursive: true });
    writeFileSync(join(root, workflowRel), lines.join('\n'));
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.out).toContain(S3('STANDBY_URLS'));
  });

  it('refuses a secret of another name under the variable', () => {
    const r = checkWith(urlsLine, [`      STANDBY_URLS: ${ref('OTHER_URLS')}`]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(S3('STANDBY_URLS'));
  });
});

// TS7BS14 (docs/design/part-31.md 2.20): the North American client project is deployed by the last step
// of job deploy, and only when its secret is set; a workflow without that step stays valid.
describe('ci-workflow: the North American step of job deploy', () => {
  const NAME = '      - name: Deploy the North American client app';
  const PROJECT = 'VERCEL_CLIENT_NA_PROJECT_ID';
  const REWRITE = '          node tools/deploy/regions.mjs --region iad1';
  const RUN_FIRST = 'must run "node tools/deploy/regions.mjs --region iad1" before "vercel build"';
  const own = () => readFileSync(join(repo, workflowRel), 'utf8').split('\n');

  function checkLines(lines: string[]) {
    const root = mkdtempSync(join(tmpdir(), 'ci-workflow-'));
    roots.push(root);
    mkdirSync(dirname(join(root, workflowRel)), { recursive: true });
    writeFileSync(join(root, workflowRel), lines.join('\n'));
    return run(root);
  }
  // The step of the repository's workflow with `from` (once in it) replaced by `to`.
  function withStep(from: string, to: string[]) {
    const lines = own();
    const at = lines.indexOf(from, lines.indexOf(NAME));
    expect(at).toBeGreaterThan(0);
    return checkLines([...lines.slice(0, at), ...to, ...lines.slice(at + 1)]);
  }

  it('is the last step of the workflow, and its secret is not one the gate asks for', () => {
    const lines = own();
    const at = lines.indexOf(NAME);
    expect(at).toBeGreaterThan(0);
    expect(lines.slice(at + 1).filter((l) => l.startsWith('      - '))).toEqual([]);
    const gate = lines.find((l) => l.includes('-z "$VERCEL_ADMIN_PROJECT_ID"'));
    expect(gate).toBeDefined();
    expect(gate).not.toContain(PROJECT);
  });

  it('may be missing, with or without its variable in the env of the job', () => {
    const without = own().slice(0, own().indexOf(NAME));
    expect(checkLines(without).status).toBe(0);
    expect(checkLines(without.filter((l) => !l.includes(PROJECT))).status).toBe(0);
  });

  it.each([
    'deploy-na-without-rewrite',
    'deploy-na-rewrite-after-build',
    'deploy-na-before-eu',
    'deploy-na-without-if',
    'deploy-na-other-region',
    'deploy-na-without-region-check',
    'deploy-eu-without-region-check',
  ])('fails on the fixture %s with exactly its one expected error', (name) => {
    const r = run(join(fixtures, name));
    expect(r.status).toBe(1);
    const errorLines = r.stderr.split('\n').filter((l) => l.startsWith('  '));
    expect(errorLines).toHaveLength(1);
    const expected = readFileSync(join(fixtures, name, 'expect.txt'), 'utf8').trim();
    expect(errorLines[0]).toContain(expected);
  });

  it.each([
    ['a failure that is ignored', [`${REWRITE} || true`]],
    ['a second rewrite to another region', [REWRITE, REWRITE.replace('iad1', 'fra1')]],
    ['only an echo of the command', [REWRITE.replace('node', 'echo node')]],
  ])('refuses %s', (_name, lines) => {
    const r = withStep(REWRITE, lines);
    expect(r.status).toBe(1);
    expect(r.out).toContain(RUN_FIRST);
  });

  // TS7BS17: each client project compares the variables it pulled with its region.
  const PULL =
    '          pnpm dlx vercel@68.9.0 pull --yes --environment=production --token="$VERCEL_TOKEN"';
  const COMPARE = '          node tools/deploy/region-env.mjs --region na';
  it.each([
    ['a comparison before the pull', PULL, [COMPARE, PULL], true],
    ['one whose failure is ignored', COMPARE, [`${COMPARE} || true`], false],
    ['one with the region of the EU', COMPARE, [COMPARE.replace('na', 'eu')], false],
  ])('refuses %s', (_name, from, to, moved) => {
    const lines = own();
    const at = lines.indexOf(from, lines.indexOf(NAME));
    expect(at).toBeGreaterThan(0);
    const changed = [...lines.slice(0, at), ...to, ...lines.slice(at + 1)];
    if (moved) changed.splice(changed.lastIndexOf(COMPARE), 1);
    const r = checkLines(changed);
    expect(r.status).toBe(1);
    expect(r.out).toContain(
      `must run "${COMPARE.trim()}" between "vercel pull" and "vercel build"`,
    );
  });

  it('refuses the step when the job does not give its condition the variable', () => {
    const entry = `      ${PROJECT}: \${{ secrets.${PROJECT} }}`;
    expect(own()).toContain(entry);
    const r = checkLines(own().filter((l) => l !== entry));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`job deploy must have "${PROJECT}:`);
  });

  it('finds the step when it takes the project from the env of the job', () => {
    const secret = `          VERCEL_PROJECT_ID: \${{ secrets.${PROJECT} }}`;
    const lines = own().map((l) => (l === secret ? l.replace('secrets.', 'env.') : l));
    expect(lines).not.toEqual(own());
    expect(checkLines(lines).status).toBe(0);
    const r = checkLines(lines.filter((l) => l !== REWRITE));
    expect(r.status).toBe(1);
    expect(r.out).toContain(RUN_FIRST);
  });
});

// The hourly workflow of the generated migrations (TS10AS07, TS10AS17): the check demands a group
// of its own, a time limit and the secret on two steps only, and every fixture breaks one rule.
describe('ci-workflow: generated-migrations.yml', () => {
  const generatedRel = join('.github', 'workflows', 'generated-migrations.yml');
  const errorsOf = (r: { stderr: string }) =>
    r.stderr.split('\n').filter((l) => l.startsWith('  '));
  const cases = readdirSync(fixtures).filter((name) => name.startsWith('generated-'));

  it('passes the workflow as it is in the repository, in a group no job of ci.yml has', () => {
    const r = run(repo);
    expect(r.out).toContain('ci-workflow ok');
    expect(r.status).toBe(0);
    const groups = (rel: string) =>
      [...readFileSync(join(repo, rel), 'utf8').matchAll(/^ +group: *(.+)$/gm)].map((m) => m[1]);
    expect(groups(generatedRel)).toEqual(['generated-migrations']);
    expect(groups(workflowRel)).not.toContain('generated-migrations');
  });

  it('has a fixture for each rule', () => {
    expect(cases.sort()).toEqual([
      'generated-any-branch',
      'generated-cancel-in-progress',
      'generated-install-secret',
      'generated-job-secret',
      'generated-no-gate',
      'generated-no-schedule',
      'generated-no-step-env',
      'generated-no-time-limit',
      'generated-other-group',
      'generated-other-secret',
      'generated-push-trigger',
      'generated-secret-index',
      'generated-secrets-inherit',
      'generated-step-without-if',
      'generated-workflow-secret',
      'generated-wrong-command',
    ]);
  });

  it.each(cases)('fails on the fixture %s with exactly its one expected error', (name) => {
    const r = run(join(fixtures, name));
    expect(r.status).toBe(1);
    const expected = readFileSync(join(fixtures, name, 'expect.txt'), 'utf8').trim();
    expect(errorsOf(r)).toEqual([expect.stringContaining(expected)]);
  });
});
