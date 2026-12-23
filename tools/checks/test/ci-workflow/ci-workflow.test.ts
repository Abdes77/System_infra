// Tests of the ci-workflow check (autobuild/SPEC.md of track TCI, QCI.1 and QCI.2): GitHub runs
// the workflow on pull requests and on pushes to main only. Every case takes the repository's
// own workflow, replaces its trigger section (from the line `on:` up to the line `jobs:`),
// writes the result under a temporary root and runs `node tools/checks/ci-workflow.mjs <root>`.
// The cases of job `migrate` (TS6BS08) change that job instead: the release waits for every database.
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
  return checkText(withTrigger(section));
}

function checkText(workflow: string) {
  const root = mkdtempSync(join(tmpdir(), 'ci-workflow-'));
  roots.push(root);
  const file = join(root, workflowRel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, workflow);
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

describe('ci-workflow: job migrate', () => {
  const ALL = 'pnpm standby:migrate --all';
  const GATE = 'pnpm db:versions --gate';
  // biome-ignore lint/suspicious/noTemplateCurlyInString: an expression of the workflow, as text
  const SECRET = 'DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}';
  const NO_ALL = `job migrate does not run "${ALL}"`;
  const NO_GATE = `job migrate does not run "${GATE}"`;
  const GATE_FIRST = `job migrate runs "${GATE}" before "${ALL}"`;
  const NO_SECRET = `job migrate must have "${SECRET}" in its env`;

  /** The repository's workflow with the lines of job migrate changed by `edit`. */
  function withJob(edit: (job: string[]) => string[]): string {
    const lines = readFileSync(join(repo, workflowRel), 'utf8').split('\n');
    const start = lines.indexOf('  migrate:');
    const end = lines.indexOf('  deploy:');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    return [...lines.slice(0, start), ...edit(lines.slice(start, end)), ...lines.slice(end)].join(
      '\n',
    );
  }

  /** Replaces the one line that ends with `text` by `by` (null: leaves the line out). */
  const swap = (text: string, by: string | null) => (job: string[]) => {
    expect(job.filter((l) => l.endsWith(text))).toHaveLength(1);
    return job.flatMap((l) =>
      l.endsWith(text) ? (by === null ? [] : [l.slice(0, -text.length) + by]) : [l],
    );
  };

  function errorsOf(workflow: string): string[] {
    const r = checkText(workflow);
    expect(r.status).toBe(1);
    return r.stderr.split('\n').filter((l) => l.startsWith('  '));
  }

  it.each([
    ['the bare command', swap(ALL, 'pnpm standby:migrate'), NO_ALL],
    ['an option after --all', swap(ALL, `${ALL} --target dev`), NO_ALL],
    ['no gate', swap(`run: ${GATE}`, null), NO_GATE],
    ['db:versions without --gate', swap(GATE, 'pnpm db:versions'), NO_GATE],
    ['a gate in a comment only', swap(`run: ${GATE}`, `# run: ${GATE}`), NO_GATE],
    [
      'the gate first',
      (job: string[]) => swap('SWAP', GATE)(swap(GATE, ALL)(swap(ALL, 'SWAP')(job))),
      GATE_FIRST,
    ],
    [
      'a second migration after the gate',
      (job: string[]) => [...job, `      - run: ${ALL}`],
      GATE_FIRST,
    ],
    ['no key secret', swap(SECRET, null), NO_SECRET],
    ['an empty key', swap(SECRET, "DATABASE_SECRET_KEYS: ''"), NO_SECRET],
    [
      'the key in the env of a step only',
      (job: string[]) => [...swap(SECRET, null)(job), '        env:', `          ${SECRET}`],
      NO_SECRET,
    ],
  ])('refuses %s with one message', (_name, edit, message) => {
    const errors = errorsOf(withJob(edit));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(message);
  });

  it('refuses a workflow without the job', () => {
    expect(errorsOf(withJob(() => [])).join('\n')).toContain('ci.yml has no job "migrate"');
  });

  it.each(['migrate-without-all', 'migrate-without-gate', 'migrate-gate-first'])(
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

// TS7AS04 (docs/design/part-31.md 2.4): job migrate runs `pnpm standby:migrate --all`, which migrates the
// standbys before their primaries, never `pnpm db:migrate`, and its env names every secret of
// the standbys.
describe('ci-workflow: the migrate job', () => {
  const ref = (secret: string) => `\${{ secrets.${secret} }}`;
  const S1 = 'job migrate does not run "pnpm standby:migrate --all"';
  const S2 = 'job migrate must not run "pnpm db:migrate"';
  const S3 = (secret: string) => `job migrate must have "${secret}: ${ref(secret)}" in its env`;
  const runLine = '        run: pnpm standby:migrate --all';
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
    ['with arguments', 'pnpm standby:migrate --all && pnpm db:migrate --target dev'],
    ['through pnpm run', 'pnpm standby:migrate --all; pnpm run db:migrate'],
    ['in quotes', `pnpm standby:migrate --all && bash -c "pnpm db:migrate"`],
    [
      'after options of pnpm',
      'pnpm standby:migrate --all && pnpm --silent run --if-present db:migrate',
    ],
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

// The hourly workflow of the generated migrations (TS10AS07, TS10AS17): the check demands a group
// of its own, a time limit, the migrator secret on two steps only and the keys of the sealed URLs on
// the step that runs the phase only (TS6BS09b), and every fixture breaks one rule.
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
      'generated-keys-in-install',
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
      'generated-without-keys',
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

  describe('the keys of the sealed URLs', () => {
    const ref = (secret: string) => `\${{ secrets.${secret} }}`;
    const MIGRATOR = `          MIGRATOR_PLATFORM_DATABASE_URL: ${ref('MIGRATOR_PLATFORM_DATABASE_URL')}`;
    const KEYS = `          DATABASE_SECRET_KEYS: ${ref('DATABASE_SECRET_KEYS')}`;
    const PHASE = '        run: pnpm db:migrate --generated';
    const NO_KEYS = 'has no "DATABASE_SECRET_KEYS" in its own "env:"';
    const OUTSIDE = 'DATABASE_SECRET_KEYS is outside the "env:" of the step that runs the phase';

    /** The errors of the repository's workflow with its lines changed by `edit`. */
    function errorsWith(edit: (lines: string[]) => string[]): string[] {
      const root = mkdtempSync(join(tmpdir(), 'ci-workflow-'));
      roots.push(root);
      mkdirSync(dirname(join(root, workflowRel)), { recursive: true });
      writeFileSync(join(root, workflowRel), readFileSync(join(repo, workflowRel), 'utf8'));
      const lines = readFileSync(join(repo, generatedRel), 'utf8').trimEnd().split('\n');
      for (const line of [KEYS, PHASE]) expect(lines.filter((l) => l === line)).toHaveLength(1);
      writeFileSync(join(root, generatedRel), `${edit(lines).join('\n')}\n`);
      const r = run(root);
      expect(r.status).toBe(1);
      return errorsOf(r);
    }
    const swapKeys = (by: string) => (lines: string[]) => lines.map((l) => (l === KEYS ? by : l));
    /** A further step after the phase, with the env both secrets need. */
    const another = (command: string) => (lines: string[]) => [
      ...lines,
      '      - name: Another step',
      "        if: steps.gate.outputs.run == 'true'",
      '        env:',
      MIGRATOR,
      KEYS,
      `        run: ${command}`,
    ];

    it.each<[string, (lines: string[]) => string[], string]>([
      [
        'in the gate step',
        (lines) => lines.toSpliced(lines.indexOf(MIGRATOR) + 1, 0, KEYS),
        OUTSIDE,
      ],
      ['in another step that migrates', another('pnpm db:migrate --all'), OUTSIDE],
      [
        'under a second name of the step that runs the phase',
        (lines) =>
          lines.flatMap((l) =>
            l === KEYS ? [l, `          K: ${ref('DATABASE_SECRET_KEYS')}`] : l,
          ),
        OUTSIDE,
      ],
      [
        'as an argument of the command',
        (lines) => [
          ...lines.slice(0, lines.indexOf(PHASE)),
          '        run: |',
          `          echo "${ref('DATABASE_SECRET_KEYS')}"`,
          '          pnpm db:migrate --generated',
        ],
        OUTSIDE,
      ],
      [
        'in the env of the job',
        (lines) => lines.flatMap((l) => (l === '    steps:' ? ['    env:', KEYS.slice(4), l] : l)),
        'the secret is outside the "env:"',
      ],
      ['empty', swapKeys("          DATABASE_SECRET_KEYS: ''"), NO_KEYS],
      [
        'filled with the other secret',
        swapKeys(`          DATABASE_SECRET_KEYS: ${ref('MIGRATOR_PLATFORM_DATABASE_URL')}`),
        NO_KEYS,
      ],
    ])('refuses them %s with one message', (_name, edit, message) => {
      expect(errorsWith(edit)).toEqual([expect.stringContaining(message)]);
    });
  });
});
