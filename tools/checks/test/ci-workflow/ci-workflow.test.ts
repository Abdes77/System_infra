// The GitHub workflows, in two halves. The check `ci-workflow` holds each live file to its reviewed
// copy, byte for byte. The rules below hold the copies: whoever changes both files still meets them.
// Every rule has a case that breaks it.
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: GitHub's own expressions, as text
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { PHASE_NAMES } from '../../../verify-run.mjs';

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const live = '.github/workflows';
const copyOf = (name: string) => readFileSync(join(repo, 'tools/checks/ci-workflow', name), 'utf8');
const CI = copyOf('ci.yml');
const GENERATED = copyOf('generated-migrations.yml');

// ---------- the check ----------

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** The check over a copy of the live workflows that `change` altered. */
function check(change: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'ci-workflow-'));
  roots.push(root);
  cpSync(join(repo, live), join(root, live), { recursive: true });
  change(root);
  const r = spawnSync('node', [join(repo, 'tools/checks/ci-workflow.mjs'), root], {
    encoding: 'utf8',
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe('the check', () => {
  it('passes the workflows as they are', () => {
    expect(check(() => {})).toMatchObject({ status: 0 });
  });

  it.each([
    ['a space at a line end', (s: string) => s.replace('always()\n', 'always() \n')],
    ['a no-break space', (s: string) => s.replace('if: always()', 'if:\u00a0always()')],
    ['a line separator', (s: string) => s.replace('if: always()\n', 'if: always()\u2028')],
    ['Windows line ends', (s: string) => s.replaceAll('\n', '\r\n')],
    ['a byte order mark', (s: string) => `\ufeff${s}`],
    ['a comment', (s: string) => s.replace('# CI:', '# ci:')],
    ['a line at the end', (s: string) => `${s}env: {}\n`],
    ['no last line end', (s: string) => s.trimEnd()],
  ])('refuses ci.yml with %s and names both files', (_name, change) => {
    const { status, out } = check((root) => {
      expect(change(CI)).not.toBe(CI);
      writeFileSync(join(root, live, 'ci.yml'), change(CI));
    });
    expect(status).toBe(1);
    expect(out).toContain(`${live}/ci.yml differs from tools/checks/ci-workflow/ci.yml at line`);
    expect(out).toContain('a wanted change is made in both files');
  });

  it.each([
    [
      'a changed hourly workflow',
      (root: string) => writeFileSync(join(root, live, 'generated-migrations.yml'), 'name: x\n'),
      `${live}/generated-migrations.yml differs from`,
    ],
    [
      'a missing workflow',
      (root: string) => rmSync(join(root, live, 'generated-migrations.yml')),
      `${live}/generated-migrations.yml is missing`,
    ],
    [
      'another workflow, whatever its check is called',
      (root: string) => writeFileSync(join(root, live, 'z.yaml'), 'jobs: { "verify": {} }\n'),
      `${live}/z.yaml is not on the list`,
    ],
    [
      'the old waiting place',
      (root: string) => mkdirSync(join(root, 'docs/ci'), { recursive: true }),
      'docs/ci must not exist',
    ],
  ])('refuses %s', (_name, change, message) => {
    const { status, out } = check(change);
    expect(status).toBe(1);
    expect(out).toContain(message);
  });
});

// ---------- reading a copy ----------

type Tree = { [key: string]: Value };
type Value = string | null | Tree | Value[];

/**
 * Reads the plain part of YAML the copies are written in, values as their text. Whatever could be
 * read in two ways is an error: a quoted or repeated key, a value that goes on in the next line, an
 * anchor, a tag, a comment behind a value, a character outside ASCII.
 */
function parse(text: string): Tree {
  if (/[^\x20-\x7e\n]/.test(text)) throw new Error('a character outside plain ASCII');
  const lines = text.split('\n');
  let i = 0;
  const depth = (l: string) => l.length - l.trimStart().length;
  /** The indent of the next line that says something; -1 at the end. */
  const next = () => {
    while (i < lines.length && /^\s*(#|$)/.test(lines[i] as string)) i++;
    return i < lines.length ? depth(lines[i] as string) : -1;
  };
  const scalar = (value: string, at: number) => {
    if (/^[&*!%@`"{?]| #|\s$/.test(value)) throw new Error(`no plain value: ${value}`);
    if (next() > at) throw new Error(`a value goes on in the next line: ${lines[i]}`);
    return value;
  };
  const node = (at: number): Value => {
    if (!(lines[i] as string).slice(at).startsWith('- ')) return map(at);
    const list: Value[] = [];
    while (next() === at && (lines[i] as string).slice(at).startsWith('- ')) {
      const item = (lines[i] as string).slice(at + 2);
      if (/^[\w-]+:( |$)/.test(item)) {
        lines[i] = ' '.repeat(at + 2) + item;
        list.push(map(at + 2));
      } else {
        i++;
        list.push(scalar(item, at));
      }
    }
    return list;
  };
  const map = (at: number): Tree => {
    const tree: Tree = {};
    while (next() === at) {
      const m = /^([\w-]+):(?: (.+))?$/.exec((lines[i] as string).slice(at));
      if (!m) throw new Error(`no plain line: ${lines[i]}`);
      const [, key = '', value] = m;
      if (key in tree) throw new Error(`given twice: ${key}`);
      i++;
      if (value === undefined) tree[key] = next() > at ? node(next()) : null;
      else if (value === '|' || value === '>-') {
        const block: string[] = [];
        while (i < lines.length && (lines[i] === '' || depth(lines[i] as string) > at)) {
          block.push((lines[i++] as string).trim());
        }
        tree[key] = block.join('\n').trim();
      } else tree[key] = scalar(value, at);
    }
    if (next() > at) throw new Error(`a line at no known depth: ${lines[i]}`);
    return tree;
  };
  const tree = map(0);
  if (next() !== -1) throw new Error(`a line at no known depth: ${lines[i]}`);
  return tree;
}

// ---------- the rules ----------

type Step = { name?: string; id?: string; uses?: string; run?: string; if?: string } & Tree;
type Job = { steps: Step[]; if?: string; needs?: string; env?: Tree; services?: Tree } & Tree;
const read = (text: string) => parse(text) as Tree & { on: Tree; jobs: Record<string, Job> };
const RELEASE = "github.ref == 'refs/heads/main' && github.event_name == 'push'";
const REVIEWED = "github.event_name == 'pull_request' && github.base_ref == 'main'";
const GATED = "steps.gate.outputs.run == 'true'";
const secret = (name: string) => `\${{ secrets.${name} }}`;
const PREPARE = ['pnpm install --frozen-lockfile', 'pnpm db:setup', 'pnpm db:migrate'];

/** The rules a workflow breaks, by name. */
function broken(text: string, rules: (w: ReturnType<typeof read>) => Record<string, boolean>) {
  let workflow: ReturnType<typeof read>;
  try {
    workflow = read(text);
  } catch (error) {
    return [`unreadable: ${(error as Error).message}`];
  }
  return Object.entries(rules(workflow)).flatMap(([rule, holds]) => (holds ? [] : [rule]));
}
/** Every key anywhere in a tree. */
const keys = (value: Value): string[] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([k, v]) => [k, ...keys(v)])
    : [];
const runsOf = (job: Job) => job.steps.flatMap((s) => (s.run === undefined ? [] : [s.run]));
/** After the gate step, which looks for the secret, every step runs only when it was there. */
const gated = ({ steps: [gate, ...later] }: Job) =>
  gate?.id === 'gate' &&
  /echo "run=true" >> "\$GITHUB_OUTPUT"/.test(gate.run ?? '') &&
  later.every((s) => s.if === GATED);

const ciRules = (w: ReturnType<typeof read>) => {
  const { static: fixed, tests, verify, e2e, migrate, deploy } = w.jobs as Record<string, Job>;
  const none = { steps: [] } as unknown as Job;
  const [S, T, V, E, M, D] = [fixed, tests, verify, e2e, migrate, deploy].map((j) => j ?? none) as [
    Job,
    Job,
    Job,
    Job,
    Job,
    Job,
  ];
  const phases = PHASE_NAMES.filter((n: string) => n !== 'ensure' && n !== 'test');
  const matrix = (T.strategy as Tree | undefined)?.matrix as Tree | undefined;
  const count = String(matrix?.shard ?? '').split(',').length;
  const shards = Array.from({ length: count }, (_, i) => i + 1).join(', ');
  const all = keys(w);
  const reviewed = ['frozen', 'e2e-gate'].map((c) => `node tools/checks/${c}.mjs --reviewed`);
  return {
    'only name, on and jobs at the top level': isDeepStrictEqual(Object.keys(w), [
      ...['name', 'on', 'jobs'],
    ]),
    // A trigger like pull_request_target or workflow_run runs with the secrets of main.
    'starts on pushes to main and on every pull request, on nothing else': isDeepStrictEqual(
      { ...w.on },
      { push: { branches: '[main]' }, pull_request: null },
    ),
    'exactly the six jobs, each under its own name':
      Object.keys(w.jobs).sort().join() === 'deploy,e2e,migrate,static,tests,verify' &&
      Object.values(w.jobs).every((j) => !('name' in j)),
    'no other shell, no default and no ignored error': !all.some((k) =>
      ['shell', 'defaults', 'continue-on-error', 'working-directory'].includes(k),
    ),
    'no secret before migrate': ![S, T, V, E].some((j) => /\bsecrets\b/.test(JSON.stringify(j))),
    'a time limit on every job before migrate': [S, T, V, E].every((j) =>
      /^([1-9]|[1-3]\d|4[0-5])$/.test(String(j['timeout-minutes'])),
    ),
    'a PostgreSQL 16 for every job that tests': [S, T, E].every(
      (j) => (j.services?.postgres as Tree | undefined)?.image === 'postgres:16',
    ),
    'the whole history of the commit under test': [S, T].every((j) =>
      isDeepStrictEqual({ ...(j.steps[0]?.with as Tree) }, { 'fetch-depth': '0' }),
    ),
    'static runs every phase but the tests, then the reviewed checks': isDeepStrictEqual(
      runsOf(S),
      [...PREPARE, ...phases.map((p: string) => `node tools/verify.mjs --only ${p}`), ...reviewed],
    ),
    'tests runs every shard':
      isDeepStrictEqual({ ...matrix }, { shard: `[${shards}]` }) &&
      count > 1 &&
      isDeepStrictEqual(runsOf(T), [
        ...PREPARE,
        `node tools/verify.mjs --only test --shard \${{ matrix.shard }}/${count}`,
      ]),
    'no condition on what is tested, but on the reviewed checks':
      [S, T, E].every((j) => !('if' in j)) &&
      [S, T, E].every((j) =>
        j.steps.every((s) => s.if === (reviewed.includes(s.run ?? '') ? REVIEWED : undefined)),
      ),
    // GitHub takes a skipped job for a passed one: verify runs always, and wants a success of each.
    'verify needs every part, always runs and wants a success of each': isDeepStrictEqual(
      [V.needs, V.if, V.steps.map((s) => ({ ...s, env: { ...(s.env as Tree) } }))],
      [
        '[static, tests]',
        'always()',
        [
          {
            name: 'Every part passed',
            env: { STATIC: '${{ needs.static.result }}', TESTS: '${{ needs.tests.result }}' },
            run: 'test "$STATIC" = success && test "$TESTS" = success',
          },
        ],
      ],
    ),
    'e2e runs the whole browser suite, without a retry':
      E.env?.E2E_BROWSER === 'bundled' &&
      isDeepStrictEqual(runsOf(E), [
        'pnpm install --frozen-lockfile',
        'pnpm exec playwright install --with-deps chromium',
        'pnpm db:setup',
        'pnpm test:e2e',
      ]),
    // `always()` or `!cancelled()` would release a commit whose tests failed.
    'a release only from main, after everything before it succeeded':
      M.if === RELEASE &&
      D.if === RELEASE &&
      M.needs === 'verify' &&
      D.needs === '[verify, e2e, migrate]',
    'one release at a time': [M, D].every((j) =>
      isDeepStrictEqual(
        { ...(j.concurrency as Tree) },
        { group: 'release-${{ github.ref }}', 'cancel-in-progress': 'false' },
      ),
    ),
    // docs/design/part-31.md 2.4: db:migrate refuses while a standby is configured.
    'migrate migrates the standbys before their primaries':
      isDeepStrictEqual(runsOf(M).slice(1), [
        'pnpm install --frozen-lockfile',
        'pnpm standby:migrate',
      ]) &&
      ['STANDBY_URLS', 'STANDBY_REPLICATOR_URLS', 'STANDBY_SOURCE_URLS'].every(
        (name) => M.env?.[name] === secret(name),
      ),
    'migrate and deploy do nothing without their secrets': gated(M) && gated(D),
    'deploy refuses to run when the migration did not':
      (M.outputs as Tree | undefined)?.ran === '${{ steps.gate.outputs.run }}' &&
      D.env?.MIGRATED === '${{ needs.migrate.outputs.ran }}' &&
      /elif \[ "\$MIGRATED" != "true" \]; then\n.*\nexit 1\nelse\n/.test(D.steps[0]?.run ?? ''),
  };
};

// The hourly workflow (docs/design/part-33.md 2.2).
const NAME = 'MIGRATOR_PLATFORM_DATABASE_URL';
const generatedRules = (w: ReturnType<typeof read>) => {
  const job = w.jobs.generated ?? ({ steps: [] } as unknown as Job);
  const last = job.steps.length - 1;
  const outside = job.steps.map((s, i) => (i === 0 || i === last ? { ...s, env: null } : s));
  return {
    'starts by the hour or by hand, never on a push or a pull request':
      Object.keys(w.on).join() === 'schedule,workflow_dispatch' && w.on.workflow_dispatch === null,
    'reads the repository, on main only, in one job':
      isDeepStrictEqual({ ...(w.permissions as Tree) }, { contents: 'read' }) &&
      Object.keys(w.jobs).join() === 'generated' &&
      job.if === "github.ref == 'refs/heads/main'",
    // In the group of job migrate it could cancel a waiting release.
    'a group of its own and a time limit':
      isDeepStrictEqual(
        { ...(job.concurrency as Tree) },
        { group: 'generated-migrations', 'cancel-in-progress': 'false' },
      ) &&
      !CI.includes('group: generated-migrations') &&
      job['timeout-minutes'] === '15',
    'does nothing without the secret': gated(job),
    'the secret, and no other, only in the first step and the one that migrates':
      !/\bsecrets\b/.test(JSON.stringify({ ...w, jobs: { ...job, steps: outside } })) &&
      isDeepStrictEqual({ ...(job.steps[0]?.env as Tree) }, { [NAME]: secret(NAME) }) &&
      isDeepStrictEqual(
        { ...(job.steps[last]?.env as Tree) },
        { [NAME]: secret(NAME), MIGRATOR_TENANT_DATABASE_URL: secret(NAME) },
      ),
    'runs the generated migrations': isDeepStrictEqual(runsOf(job).slice(1), [
      'pnpm install --frozen-lockfile',
      'pnpm db:migrate --generated',
    ]),
  };
};

/** `text` with `from`, which stands in the part from `after` on, replaced once. */
function change(text: string, after: string, from: string, to: string): string {
  const start = text.indexOf(after);
  const at = text.indexOf(from, start);
  expect(start, after).toBeGreaterThanOrEqual(0);
  expect(at, from).toBeGreaterThanOrEqual(0);
  return text.slice(0, at) + to + text.slice(at + from.length);
}

const SHARD = '--shard ${{ matrix.shard }}/3';
const release = `    if: ${RELEASE}\n`;
const ONLY = 'only name, on and jobs';
const STARTS = 'starts on pushes to main';
const JOBS = 'exactly the six jobs';
const SHELL = 'no other shell';
const SECRET = 'no secret before migrate';
const LIMIT = 'a time limit on every job';
const HISTORY = 'the whole history';
const STATIC = 'static runs every phase';
const TESTS = 'tests runs every shard';
const CONDITION = 'no condition on what is tested';
const VERIFY = 'verify needs every part';
const E2E = 'e2e runs the whole browser suite';
const RELEASED = 'a release only from main';
const GOES_ON = 'unreadable: a value goes on in the next line';

describe('the rules of ci.yml', () => {
  it('hold for the copy', () => {
    expect(broken(CI, ciRules)).toEqual([]);
  });

  it.each([
    [ONLY, 'jobs:', 'jobs:\n', 'defaults:\n  run:\n    working-directory: x\njobs:\n'],
    [STARTS, 'on:', '    branches: [main]\n', "    branches: ['**']\n"],
    [STARTS, 'on:', '    branches: [main]\n', ''],
    [STARTS, 'on:', '  pull_request:\n', '  pull_request:\n    paths: [packages]\n'],
    [STARTS, 'on:', '  pull_request:\n', '  pull_request:\n  pull_request_target:\n'],
    [STARTS, 'on:', '  pull_request:\n', '  pull_request:\n  workflow_run:\n'],
    [JOBS, 'jobs:', '  verify:\n', '  seventh:\n    steps:\n      - run: a\n  verify:\n'],
    [JOBS, '  e2e:', '    timeout-minutes', '    name: verify\n    timeout-minutes'],
    [SHELL, '  tests:', `${SHARD}\n`, `${SHARD}\n        shell: bash -c "{0} || true"\n`],
    [SHELL, '  e2e:', 'test:e2e\n', 'test:e2e\n        shell: sh\n'],
    [SHELL, '  tests:', '    strategy:', '    continue-on-error: true\n    strategy:'],
    [SHELL, '  tests:', '    strategy:', '    defaults:\n      run:\n        a: b\n    strategy:'],
    [SECRET, '  e2e:', 'E2E_BROWSER: bundled', 'E2E_BROWSER: bundled\n      A: ${{ secrets.A }}'],
    [LIMIT, '  tests:', '    timeout-minutes: 30\n', ''],
    [LIMIT, '  verify:', '    timeout-minutes: 5\n', '    timeout-minutes: 360\n'],
    ['a PostgreSQL 16', '  tests:', 'image: postgres:16', 'image: postgres:17'],
    [HISTORY, '  tests:', 'fetch-depth: 0', 'fetch-depth: 0\n          ref: main'],
    [HISTORY, '  static:', 'fetch-depth: 0', 'fetch-depth: 1'],
    [STATIC, '  static:', '--only lint', '--only check'],
    [STATIC, '  static:', '--only check', '--only check || true'],
    [STATIC, '  static:', 'frozen.mjs --reviewed', 'frozen.mjs'],
    [TESTS, '  tests:', '[1, 2, 3]', '[1, 2]'],
    [TESTS, '  tests:', '[1, 2, 3]', '[1, 3, 3]'],
    [TESTS, '  tests:', '[1, 2, 3]', '[1, 2, 3]\n        exclude:\n          - shard: 2'],
    [TESTS, '  tests:', SHARD, '--shard 1/3'],
    [TESTS, '  tests:', `run: node tools/verify.mjs --only test ${SHARD}`, 'run: |\n          a'],
    [CONDITION, '  static:', '--only check\n', '--only check\n        if: false\n'],
    [CONDITION, '  static:', `        if: ${REVIEWED}\n`, ''],
    [CONDITION, '  tests:', '    strategy:', '    if: false\n    strategy:'],
    [VERIFY, '  verify:', '[static, tests]', '[static]'],
    [VERIFY, '  verify:', '    if: always()\n', ''],
    [VERIFY, '  verify:', 'if: always()', 'if: ${{ !cancelled() }}'],
    [VERIFY, '  verify:', ' && test "$TESTS" = success', ''],
    [VERIFY, '  verify:', '"$TESTS" = success', '"$TESTS" != failure'],
    [VERIFY, '  verify:', 'needs.tests.result', 'needs.static.result'],
    [E2E, '  e2e:', 'pnpm test:e2e', 'pnpm test:e2e --retries=2'],
    [E2E, '  e2e:', 'pnpm test:e2e', 'pnpm test:e2e || true'],
    [RELEASED, '  migrate:', release, ''],
    [RELEASED, '  migrate:', '    if: ', '    if: always() && '],
    [RELEASED, '  deploy:', '    if: ', '    if: always() && '],
    [RELEASED, '  deploy:', release, `    if: \${{ !cancelled() && ${RELEASE} }}\n`],
    [RELEASED, '  migrate:', 'needs: verify', 'needs: static'],
    [RELEASED, '  deploy:', '[verify, e2e, migrate]', '[verify, e2e]'],
    ['one release at a time', '  deploy:', 'group: release-', 'group: deploy-'],
    ['migrate migrates the standbys', '  migrate:', 'standby:migrate\n', 'db:migrate\n'],
    ['migrate migrates the standbys', '  migrate:', 'secrets.STANDBY_URLS', 'secrets.OTHER'],
    ['migrate and deploy do nothing', '  deploy:', `        if: ${GATED}\n`, ''],
    ['deploy refuses to run', '  deploy:', 'exit 1', 'exit 0'],
    [GOES_ON, '  migrate:', release, `${release}      || always()\n`],
    [GOES_ON, '  deploy:', release, `${release}      || always()\n`],
    [GOES_ON, '  static:', '--only check\n', '--only check\n          || true\n'],
    ['unreadable: no plain line', '  e2e:', '    timeout', '    "if": false\n    timeout'],
    ['unreadable: given twice', '  migrate:', release, `${release}    if: always()\n`],
    ['unreadable: a character', '  verify:', 'if: always()', 'if: always()\u00a0'],
  ])('"%s ..." is broken by a change after "%s": %j to %j', (rule, after, from, to) => {
    expect(broken(change(CI, after, from, to), ciRules)).toContainEqual(
      expect.stringMatching(new RegExp(`^${rule}`)),
    );
  });

  // The command of the gate, run as GitHub runs it (`bash -e`), for every result a job can have.
  it('the step of verify passes only when every part is a success', () => {
    const command = read(CI).jobs.verify?.steps[0]?.run as string;
    const results = ['success', 'failure', 'cancelled', 'skipped', ''];
    for (const STATIC of results) {
      for (const TESTS of results) {
        const { status } = spawnSync('bash', ['-e', '-c', command], {
          env: { PATH: process.env.PATH, STATIC, TESTS },
        });
        expect(status === 0, `static ${STATIC}, tests ${TESTS}`).toBe(
          STATIC === 'success' && TESTS === 'success',
        );
      }
    }
  });
});

describe('the rules of generated-migrations.yml', () => {
  it('hold for the copy', () => {
    expect(broken(GENERATED, generatedRules)).toEqual([]);
  });

  it.each([
    ['starts by the hour', '  workflow_dispatch:\n', '  workflow_dispatch:\n  push:\n'],
    ['reads the repository', "    if: github.ref == 'refs/heads/main'\n", ''],
    ['reads the repository', 'contents: read', 'contents: write'],
    ['a group of its own', 'group: generated-migrations', 'group: release-main'],
    ['a group of its own', '    timeout-minutes: 15\n', ''],
    ['does nothing without', `        if: ${GATED}\n`, ''],
    [
      'the secret, and no other',
      '    steps:\n',
      '    env:\n      A: ${{ secrets.A }}\n    steps:\n',
    ],
    [
      'the secret, and no other',
      '          ref: main\n',
      '          ref: ${{ toJSON(secrets) }}\n',
    ],
    ['runs the generated', 'db:migrate --generated', 'db:migrate'],
  ])('"%s ..." is broken by %j to %j', (rule, from, to) => {
    expect(broken(change(GENERATED, 'on:', from, to), generatedRules)).toContainEqual(
      expect.stringMatching(new RegExp(`^${rule}`)),
    );
  });
});
