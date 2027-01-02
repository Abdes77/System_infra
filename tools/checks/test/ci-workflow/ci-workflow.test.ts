// The GitHub workflows, in two halves. The check `ci-workflow` holds each live file to its reviewed
// copy, byte for byte. The tests below hold the copies: read key by key they are the four literals
// here, and they meet the few rules that say why this is right.
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: GitHub's own expressions, as text
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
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
const FINDER = copyOf('finder-catalogue.yml');
const SLOW = copyOf('slow-tests.yml');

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
      'a changed import of the finder',
      (root: string) => writeFileSync(join(root, live, 'finder-catalogue.yml'), `${FINDER}\n`),
      `${live}/finder-catalogue.yml differs from`,
    ],
    [
      'a missing import of the finder',
      (root: string) => rmSync(join(root, live, 'finder-catalogue.yml')),
      `${live}/finder-catalogue.yml is missing`,
    ],
    [
      'a changed nightly run of the slow tests',
      (root: string) => writeFileSync(join(root, live, 'slow-tests.yml'), `${SLOW}\n`),
      `${live}/slow-tests.yml differs from`,
    ],
    [
      'a missing nightly run of the slow tests',
      (root: string) => rmSync(join(root, live, 'slow-tests.yml')),
      `${live}/slow-tests.yml is missing`,
    ],
    [
      'another workflow, whatever its check is called',
      (root: string) => writeFileSync(join(root, live, 'z.yaml'), 'jobs: { "verify": {} }\n'),
      `${live}/z.yaml is not on the list`,
    ],
    [
      'a folder of workflows that is a link',
      (root: string) => {
        renameSync(join(root, live), join(root, 'elsewhere'));
        symlinkSync(join(root, 'elsewhere'), join(root, live));
      },
      `${live} must be a plain folder`,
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

// TS7BS14 (docs/design/part-31.md 2.20): the North American client project is deployed after the EU's
// in job deploy, before the release is noted as ended, and only when this commit may go live and its
// secret is set; without that step no rule of a region is broken.
// `ci-workflow` asks these rules of the live file beside its comparison with the reviewed copy, so a
// changed file has the line of the comparison and, when a rule is broken, the line of that rule.
describe('ci-workflow: the North American step of job deploy', () => {
  const NAME = '      - name: Deploy the North American client app';
  const PROJECT = 'VERCEL_CLIENT_NA_PROJECT_ID';
  const REWRITE = '          node tools/deploy/regions.mjs --region iad1';
  const RUN_FIRST = 'must run "node tools/deploy/regions.mjs --region iad1" before "vercel build"';
  const own = () => readFileSync(join(repo, live, 'ci.yml'), 'utf8').split('\n');

  /** The check with `lines` for the live ci.yml: the region rules it says are broken. */
  function brokenBy(lines: string[]): string[] {
    const { status, out } = check((root) =>
      writeFileSync(join(root, live, 'ci.yml'), lines.join('\n')),
    );
    expect(status).toBe(1);
    const errors = out.split('\n').filter((l) => l.startsWith('  '));
    const differs = `  ${live}/ci.yml differs from tools/checks/ci-workflow/ci.yml at line`;
    expect(errors.filter((l) => l.startsWith(differs))).toHaveLength(1);
    return errors.filter((l) => !l.startsWith(differs));
  }
  // The step of the repository's workflow with `from` (once in it) replaced by `to`.
  function withStep(from: string, to: string[]) {
    const lines = own();
    const at = lines.indexOf(from, lines.indexOf(NAME));
    expect(at).toBeGreaterThan(0);
    return brokenBy([...lines.slice(0, at), ...to, ...lines.slice(at + 1)]);
  }

  it('is the last step that deploys, only the note of the end comes after it, and its secret is not one the gate asks for', () => {
    const lines = own();
    const at = lines.indexOf(NAME);
    expect(at).toBeGreaterThan(0);
    expect(lines.slice(at + 1).filter((l) => l.startsWith('      - '))).toEqual([
      '      - name: Note how the release ended',
    ]);
    const gate = lines.find((l) => l.includes('-z "$VERCEL_ADMIN_PROJECT_ID"'));
    expect(gate).toBeDefined();
    expect(gate).not.toContain(PROJECT);
  });

  it('may be missing, with or without its variable in the env of the job', () => {
    const without = own().slice(0, own().indexOf(NAME));
    expect(brokenBy(without)).toEqual([]);
    expect(brokenBy(without.filter((l) => !l.includes(PROJECT)))).toEqual([]);
  });

  it.each([
    'deploy-na-without-rewrite',
    'deploy-na-rewrite-after-build',
    'deploy-na-before-eu',
    'deploy-na-without-if',
    'deploy-na-other-region',
    'deploy-na-without-region-check',
    'deploy-eu-without-region-check',
    'deploy-admin-without-region-check',
    'deploy-without-gate',
    'deploy-gate-after-deploy',
    'deploy-gate-after-build',
  ])('fails on the fixture %s with exactly its one expected rule', (name) => {
    const fixture = join(repo, 'tools/checks/fixtures/ci-workflow', name);
    const broken = brokenBy(readFileSync(join(fixture, live, 'ci.yml'), 'utf8').split('\n'));
    const expected = readFileSync(join(fixture, 'expect.txt'), 'utf8').trim();
    expect(broken).toEqual([expect.stringContaining(expected)]);
  });

  it.each([
    ['a failure that is ignored', [`${REWRITE} || true`]],
    ['a second rewrite to another region', [REWRITE, REWRITE.replace('iad1', 'fra1')]],
    ['only an echo of the command', [REWRITE.replace('node', 'echo node')]],
  ])('refuses %s', (_name, lines) => {
    expect(withStep(REWRITE, lines)).toEqual([expect.stringContaining(RUN_FIRST)]);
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
    expect(brokenBy(changed)).toEqual([
      expect.stringContaining(
        `must run "${COMPARE.trim()}" between "vercel pull" and "vercel build"`,
      ),
    ]);
  });

  it('asks it of the client and the staff project also while there is no North American step', () => {
    const without = own().slice(0, own().indexOf(NAME));
    const eu = COMPARE.replace('na', 'eu');
    expect(without.filter((l) => l === eu)).toHaveLength(2);
    expect(brokenBy(without.filter((l) => l !== eu))).toEqual(
      ['VERCEL_CLIENT_PROJECT_ID', 'VERCEL_ADMIN_PROJECT_ID'].map((name) =>
        expect.stringContaining(`that takes ${name} must run "${eu.trim()}"`),
      ),
    );
  });

  // The EU's client app is built in one step and put up in a later one.
  it('refuses to put up for the EU what the step of another project built last', () => {
    const lines = own();
    const [put, admin] = ['Deploy the client app', 'Deploy the admin app'].map((name) =>
      lines.indexOf(`      - name: ${name}`),
    ) as [number, number];
    const end = lines.indexOf(NAME) - 1;
    const moved = [
      ...lines.slice(0, put),
      ...lines.slice(admin, end),
      ...lines.slice(put, admin),
      ...lines.slice(end),
    ];
    expect(brokenBy(moved)).toEqual([
      expect.stringContaining('must run "node tools/deploy/region-env.mjs --region eu"'),
    ]);
  });

  it('refuses a step that pulls, builds and puts up the EU client in one line', () => {
    const lines = own();
    const put = lines.indexOf(
      '        run: pnpm dlx vercel@68.9.0 deploy --prebuilt --prod --token="$VERCEL_TOKEN"',
      lines.indexOf('      - name: Deploy the client app'),
    );
    expect(put).toBeGreaterThan(0);
    const all = ['pull --yes --environment=production', 'build --prod', 'deploy --prebuilt --prod']
      .map((what) => `pnpm dlx vercel@68.9.0 ${what} --token="$VERCEL_TOKEN"`)
      .join(' && ');
    expect(
      brokenBy([...lines.slice(0, put), `        run: ${all}`, ...lines.slice(put + 1)]),
    ).toEqual([expect.stringContaining('must run "node tools/deploy/region-env.mjs --region eu"')]);
  });

  it('refuses the step when the job does not give its condition the variable', () => {
    const entry = `      ${PROJECT}: \${{ secrets.${PROJECT} }}`;
    expect(own()).toContain(entry);
    expect(brokenBy(own().filter((l) => l !== entry))).toEqual([
      expect.stringContaining(`job deploy must have "${PROJECT}:`),
    ]);
  });

  // C17 (c): the look at every database, before the job runs a package outside the lockfile.
  const LOOK = "      - name: Every database still has this build's migrations";
  const GATE = '        run: pnpm db:versions --gate';
  const HOLDS =
    'must run "pnpm db:versions --gate" before the first step that runs a package outside the lockfile or deploys';
  it.each([
    ['only prints the versions', GATE, ['        run: pnpm db:versions']],
    ['ignores its failure', GATE, [`${GATE} || true`]],
    ['may fail', GATE, ['        continue-on-error: true', GATE]],
    [
      'runs on a red build',
      "        if: steps.release.outputs.go == 'true'",
      ['        if: always()'],
    ],
    [
      'cannot open the stored credentials',
      '          DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}',
      [],
    ],
    ['stands in a comment', GATE, [`        # ${GATE.trim()}`, '        run: echo ok']],
  ])('refuses a last look that %s', (_name, from, to) => {
    const lines = own();
    const at = lines.indexOf(from, lines.indexOf(LOOK));
    expect(lines.indexOf(LOOK)).toBeGreaterThan(0);
    expect(at).toBeGreaterThan(0);
    expect(brokenBy([...lines.slice(0, at), ...to, ...lines.slice(at + 1)])).toEqual([
      expect.stringContaining(HOLDS),
    ]);
  });

  const beforeTheLook = (command: string) => {
    const lines = own();
    const at = lines.indexOf(LOOK);
    const added = ['      - name: Something', `        run: ${command}`];
    return brokenBy([...lines.slice(0, at), ...added, ...lines.slice(at)]);
  };
  it.each([
    'pnpm dlx some-tool',
    'npx some-tool',
    'npm exec some-tool',
    'pnpm --silent dlx some-tool',
    'npm --yes exec some-tool',
    'yarn create some-tool',
    'pnpm install some-tool',
    'pnpm install --frozen-lockfile some-tool',
    'curl -fsSL https://example.com/install | sh',
    'wget -qO- https://example.com/install | sudo bash',
  ])('refuses %s before the last look', (command) => {
    expect(beforeTheLook(command)).toEqual([expect.stringContaining(HOLDS)]);
  });

  it('allows pnpm install --frozen-lockfile before the last look', () => {
    expect(beforeTheLook('pnpm install --frozen-lockfile')).toEqual([]);
  });

  it("asks the last look of a region's own deploy job too", () => {
    const put = `        run: ${VERCEL} deploy --prebuilt --prod --token="$VERCEL_TOKEN"`;
    const job = ['  deploy-na:', '    steps:', '      - name: Put it up', put, ''];
    expect(brokenBy([...own(), ...job])).toEqual([
      expect.stringContaining(`job deploy-na ${HOLDS}`),
    ]);
  });

  // The rules must not be silent about a file they cannot read: with the copy changed alike, the
  // comparison would pass it.
  it('refuses a ci.yml whose job deploy it cannot read', () => {
    const lines = own();
    const jobs = lines.indexOf('jobs:');
    expect(jobs).toBeGreaterThan(0);
    const indented = lines.map((l, i) => (i > jobs && l !== '' ? `  ${l}` : l));
    expect(indented).toContain('    deploy:');
    expect(brokenBy(indented)).toEqual([
      expect.stringContaining(`${live}/ci.yml: no job deploy could be read`),
    ]);
  });

  it('refuses a job deploy without a step that takes the client project of the EU', () => {
    const taken = '          VERCEL_PROJECT_ID: ${{ secrets.VERCEL_CLIENT_PROJECT_ID }}';
    const lines = own().slice(0, own().indexOf(NAME));
    expect(lines).toContain(taken);
    expect(brokenBy(lines.filter((l) => l !== taken))).toEqual([
      expect.stringContaining(
        'no step of job deploy could be read that takes VERCEL_CLIENT_PROJECT_ID',
      ),
    ]);
  });

  it('finds the step when it takes the project from the env of the job', () => {
    const secret = `          VERCEL_PROJECT_ID: \${{ secrets.${PROJECT} }}`;
    const lines = own().map((l) => (l === secret ? l.replace('secrets.', 'env.') : l));
    expect(lines).not.toEqual(own());
    expect(brokenBy(lines)).toEqual([]);
    expect(brokenBy(lines.filter((l) => l !== REWRITE))).toEqual([
      expect.stringContaining(RUN_FIRST),
    ]);
  });
});

// ---------- reading a copy ----------

type Tree = { [key: string]: Value };
type Value = string | null | Tree | Value[] | undefined;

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
        // Its style and its lines, without the indent of the first.
        const block = [value];
        const from = depth(lines[i] as string);
        while (i < lines.length && depth(lines[i] as string) > at) {
          block.push((lines[i++] as string).slice(from));
        }
        tree[key] = block.join('\n');
      } else tree[key] = scalar(value, at);
    }
    if (next() > at) throw new Error(`a line at no known depth: ${lines[i]}`);
    return tree;
  };
  const tree = map(0);
  if (next() !== -1) throw new Error(`a line at no known depth: ${lines[i]}`);
  return tree;
}

// ---------- what was reviewed ----------

const secret = (name: string) => `\${{ secrets.${name} }}`;
const RELEASE = "github.ref == 'refs/heads/main' && github.event_name == 'push'";
const REVIEWED = "github.event_name == 'pull_request' && github.base_ref == 'main'";
const GATED = { if: "steps.gate.outputs.run == 'true'" };
const HOSTED = 'MIGRATOR_PLATFORM_DATABASE_URL';
/** Opens the stored credentials of the databases only the registry knows (TS6BS08, TS6BS09b). */
const KEYS = 'DATABASE_SECRET_KEYS';
const step = (name: string, run: string, more: Tree = {}): Tree => ({ name, run, ...more });
/**
 * The actions, each at the commit its version tag named on 24 December 2026 (`git ls-remote` of its
 * repository, the commit an annotated tag points at). A tag can be moved to other code.
 */
const ACTIONS = {
  checkout: 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262',
  pnpm: 'pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1',
  node: 'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020',
  restore: 'actions/cache/restore@0057852bfaa89a56745cba8c7296529d2fc39830',
  save: 'actions/cache/save@0057852bfaa89a56745cba8c7296529d2fc39830',
};
/** The steps every job starts with: the commit, the tools, the packages. */
const start = (checkout: Tree, more: Tree = {}): Tree[] => [
  { uses: ACTIONS.checkout, ...more, ...checkout },
  { uses: ACTIONS.pnpm, ...more },
  { uses: ACTIONS.node, with: { 'node-version': '22', cache: 'pnpm' }, ...more },
  step('Install packages', 'pnpm install --frozen-lockfile', more),
];
const SETUP = step('Create local roles and databases', 'pnpm db:setup');
const MIGRATE = step('Migrate', 'pnpm db:migrate');
const HISTORY = { with: { 'fetch-depth': '0' } };
const MACHINE = { 'runs-on': 'ubuntu-24.04' };
const PG_ENV = { PGHOST: 'localhost', PGUSER: 'postgres', PGPASSWORD: 'postgres' };
const HEALTH = `>-
--health-cmd "pg_isready -U postgres"
--health-interval 5s
--health-timeout 5s
--health-retries 20
--shm-size 256m`;
const SERVICES = {
  postgres: {
    image:
      'mirror.gcr.io/library/postgres:16@sha256:8c56a5f8982cf54400049fdfa1887ac6c3894f9a3c2e1c96646a69a7b9751084',
    env: { POSTGRES_PASSWORD: 'postgres' },
    ports: ['5432:5432'],
    options: HEALTH,
  },
};
const RELEASES = {
  group: 'release-${{ github.ref }}',
  'cancel-in-progress': 'false',
  queue: 'max',
};
/** Whether this commit may go live (tools/deploy/release.mjs), and the steps that wait for its yes. */
const ASK = step('Ask whether a newer commit is live', 'node tools/deploy/release.mjs ask', {
  ...GATED,
  id: 'release',
  env: {
    GITHUB_TOKEN: '${{ github.token }}',
    ROLLBACK_TO: '${{ vars.RELEASE_ROLLBACK_TO }}',
  },
});
const ASKED = { if: "steps.release.outputs.go == 'true'" };
/** What a step needs that looks at every database, and the second look, in job deploy. */
const DIRECT = { [HOSTED]: HOSTED, MIGRATOR_TENANT_DATABASE_URL: HOSTED, [KEYS]: KEYS };
const LOOK_AGAIN = step(
  "Every database still has this build's migrations",
  'pnpm db:versions --gate',
  {
    ...ASKED,
    env: Object.fromEntries(Object.entries(DIRECT).map(([variable, of]) => [variable, secret(of)])),
  },
);
/** The first step of a job that needs the migrator secret: without it the job does nothing. */
const migratorGate = (what: string) =>
  `|\nif [ -n "$${HOSTED}" ]; then echo "run=true" >> "$GITHUB_OUTPUT"; else echo "${HOSTED} is not set: ${what} skipped"; fi`;
const VERCEL = 'pnpm dlx vercel@68.9.0';
/** `region`: that of the project, which compares the variables it pulled with it. */
const build = (
  region: string,
) => `${VERCEL} pull --yes --environment=production --token="$VERCEL_TOKEN"
node tools/deploy/region-env.mjs --region ${region}
${VERCEL} build --prod --token="$VERCEL_TOKEN"`;
const PUT = `${VERCEL} deploy --prebuilt --prod --token="$VERCEL_TOKEN"`;
const hosting = (name: string, app: string, run: string) =>
  step(name, run, {
    ...ASKED,
    env: { VERCEL_PROJECT_ID: secret(`VERCEL_${app.toUpperCase()}_PROJECT_ID`) },
  });

/** After the EU's: it rewrites the region of the checkout. Skipped while its project does not exist. */
const NA_PROJECT = 'VERCEL_CLIENT_NA_PROJECT_ID';
const deployNorthAmerica: Tree = {
  name: 'Deploy the North American client app',
  if: `${ASKED.if} && env.${NA_PROJECT} != ''`,
  env: { VERCEL_PROJECT_ID: secret(NA_PROJECT) },
  run: `|\nnode tools/deploy/regions.mjs --region iad1\n${build('na')}\n${PUT}`,
};

const BROWSER_CACHE = {
  path: '~/.cache/ms-playwright',
  key: 'playwright-ubuntu-24.04-${{ steps.playwright.outputs.version }}',
};
/** `command`, which ends itself after a time, up to three times; red after the third. */
const threeTries = (command: string, what: string) => `|
for try in 1 2 3; do
  if ${command}; then exit 0; fi
  echo "::warning::${what}: try $try of 3 failed or was cut after 4 minutes"
done
echo "::error::${what}: failed three times"
exit 1`;

/** The steps that bring Chromium to a job, the same in every job that runs a browser. */
const PREPARE_BROWSER: Tree[] = [
  step(
    'Read the version of Playwright',
    `|
version=$(node -p "require('@playwright/test/package.json').version")
echo "version=$version" >> "$GITHUB_OUTPUT"`,
    { id: 'playwright' },
  ),
  { uses: ACTIONS.restore, with: BROWSER_CACHE },
  step(
    'Install the system packages of Chromium',
    threeTries(
      'sudo env "PATH=$PATH" timeout --kill-after=10 240 node_modules/.bin/playwright install-deps chromium',
      'System packages of Chromium',
    ),
  ),
  step(
    'Install Chromium for Playwright',
    threeTries(
      'timeout --kill-after=10 240 pnpm exec playwright install chromium',
      'Download of Chromium',
    ),
  ),
  { uses: ACTIONS.save, with: BROWSER_CACHE },
];

/** Every key and value of ci.yml. A change of the workflow is a change here, for a reviewer to read. */
const CI_REVIEWED: Tree = {
  name: 'ci',
  on: { push: { branches: '[main]' }, pull_request: null },
  permissions: { contents: 'read' },
  jobs: {
    static: {
      ...MACHINE,
      'timeout-minutes': '30',
      services: SERVICES,
      env: PG_ENV,
      steps: [
        ...start(HISTORY),
        SETUP,
        MIGRATE,
        step('Typecheck', 'node tools/verify.mjs --only typecheck'),
        step('Lint', 'node tools/verify.mjs --only lint'),
        step('Check', 'node tools/verify.mjs --only check'),
        step('Frozen-contract changes are reviewed', 'node tools/checks/frozen.mjs --reviewed', {
          if: REVIEWED,
        }),
        step('Browser-test exceptions are reviewed', 'node tools/checks/e2e-gate.mjs --reviewed', {
          if: REVIEWED,
        }),
      ],
    },
    tests: {
      ...MACHINE,
      'timeout-minutes': '40',
      strategy: { 'fail-fast': 'false', matrix: { shard: '[1, 2, 3, 4, 5, 6, 7, 8]' } },
      services: SERVICES,
      env: PG_ENV,
      steps: [
        ...start(HISTORY),
        SETUP,
        MIGRATE,
        step('Tests', 'node tools/verify.mjs --only test --shard ${{ matrix.shard }}/8'),
      ],
    },
    verify: {
      needs: '[static, tests]',
      if: 'always()',
      ...MACHINE,
      'timeout-minutes': '5',
      steps: [
        step('Every part passed', 'test "$STATIC" = success && test "$TESTS" = success', {
          env: { STATIC: '${{ needs.static.result }}', TESTS: '${{ needs.tests.result }}' },
        }),
      ],
    },
    browser: {
      ...MACHINE,
      'timeout-minutes': '30',
      strategy: { 'fail-fast': 'false', matrix: { shard: '[1, 2, 3]' } },
      concurrency: {
        group: 'e2e-${{ github.ref }}-${{ matrix.shard }}',
        'cancel-in-progress': "${{ github.ref != 'refs/heads/main' }}",
      },
      services: SERVICES,
      env: { ...PG_ENV, E2E_BROWSER: 'bundled' },
      steps: [
        ...start({}),
        ...PREPARE_BROWSER,
        SETUP,
        step('Browser suite', 'node tools/e2e/shard.mjs ${{ matrix.shard }}/3'),
      ],
    },
    'second-factor': {
      ...MACHINE,
      'timeout-minutes': '30',
      concurrency: {
        group: 'second-factor-${{ github.ref }}',
        'cancel-in-progress': "${{ github.ref != 'refs/heads/main' }}",
      },
      services: SERVICES,
      env: { ...PG_ENV, E2E_BROWSER: 'bundled' },
      steps: [
        ...start({}),
        ...PREPARE_BROWSER,
        SETUP,
        step('Second-factor suite', 'pnpm test:second-factor'),
      ],
    },
    portal: {
      ...MACHINE,
      'timeout-minutes': '30',
      concurrency: {
        group: 'portal-${{ github.ref }}',
        'cancel-in-progress': "${{ github.ref != 'refs/heads/main' }}",
      },
      services: SERVICES,
      env: { ...PG_ENV, E2E_BROWSER: 'bundled' },
      steps: [...start({}), ...PREPARE_BROWSER, SETUP, step('Portal suite', 'pnpm test:portal')],
    },
    e2e: {
      needs: '[browser, second-factor, portal]',
      if: 'always()',
      ...MACHINE,
      'timeout-minutes': '5',
      steps: [
        step(
          'Every part passed',
          'test "$BROWSER" = success && test "$SECOND_FACTOR" = success && test "$PORTAL" = success',
          {
            env: {
              BROWSER: '${{ needs.browser.result }}',
              SECOND_FACTOR: '${{ needs.second-factor.result }}',
              PORTAL: '${{ needs.portal.result }}',
            },
          },
        ),
      ],
    },
    migrate: {
      needs: 'verify',
      if: RELEASE,
      ...MACHINE,
      outputs: {
        ran: '${{ steps.release.outputs.go }}',
        overtaken: '${{ steps.release.outputs.overtaken }}',
      },
      'timeout-minutes': '90',
      permissions: { contents: 'read', deployments: 'read' },
      concurrency: RELEASES,
      steps: [
        step('Check the secret', migratorGate('migration'), {
          id: 'gate',
          env: { [HOSTED]: secret(HOSTED) },
        }),
        ...start({ with: { 'persist-credentials': 'false' } }, GATED),
        ASK,
        step('Migrate the hosted database', 'pnpm standby:migrate --all', {
          ...ASKED,
          env: {
            [HOSTED]: secret(HOSTED),
            MIGRATOR_TENANT_DATABASE_URL: secret(HOSTED),
            [KEYS]: secret(KEYS),
            STANDBY_URLS: secret('STANDBY_URLS'),
            STANDBY_REPLICATOR_URLS: secret('STANDBY_REPLICATOR_URLS'),
            STANDBY_SOURCE_URLS: secret('STANDBY_SOURCE_URLS'),
          },
        }),
        step("Every database has this build's migrations", 'pnpm db:versions --gate', {
          ...ASKED,
          env: {
            [HOSTED]: secret(HOSTED),
            MIGRATOR_TENANT_DATABASE_URL: secret(HOSTED),
            [KEYS]: secret(KEYS),
          },
        }),
      ],
    },
    deploy: {
      needs: '[verify, e2e, migrate]',
      if: RELEASE,
      ...MACHINE,
      'timeout-minutes': '60',
      permissions: { contents: 'read', deployments: 'write' },
      concurrency: RELEASES,
      env: {
        VERCEL_TOKEN: secret('RELEASE_VERCEL_TOKEN'),
        VERCEL_ORG_ID: secret('VERCEL_ORG_ID'),
        VERCEL_CLIENT_PROJECT_ID: secret('VERCEL_CLIENT_PROJECT_ID'),
        VERCEL_ADMIN_PROJECT_ID: secret('VERCEL_ADMIN_PROJECT_ID'),
        [NA_PROJECT]: secret(NA_PROJECT),
        MIGRATED: '${{ needs.migrate.outputs.ran }}',
        OVERTAKEN: '${{ needs.migrate.outputs.overtaken }}',
      },
      steps: [
        step(
          'Check the secrets and the migration',
          `|
if [ -z "$VERCEL_TOKEN" ] || [ -z "$VERCEL_ORG_ID" ] || [ -z "$VERCEL_CLIENT_PROJECT_ID" ] || [ -z "$VERCEL_ADMIN_PROJECT_ID" ]; then
  echo "::notice::A Vercel secret is not set (RELEASE_VERCEL_TOKEN and three ids, docs/HUMAN_TODO.md 10.2): deployment skipped"
elif [ "$OVERTAKEN" = "true" ]; then
  echo "::notice::A newer commit was noted as released before this one (see job migrate): deployment skipped"
elif [ "$MIGRATED" != "true" ]; then
  echo "The migration did not run (needs.migrate.outputs.ran is not true): refusing to deploy before it"
  exit 1
else
  echo "run=true" >> "$GITHUB_OUTPUT"
fi`,
          { id: 'gate' },
        ),
        ...start({ with: { ref: '${{ github.sha }}', 'persist-credentials': 'false' } }, GATED),
        ASK,
        LOOK_AGAIN,
        hosting('Build the client app', 'client', `|\n${build('eu')}`),
        step('Note the release', 'node tools/deploy/release.mjs record', {
          ...ASKED,
          id: 'record',
          env: ASK.env,
        }),
        hosting('Deploy the client app', 'client', PUT),
        hosting('Deploy the admin app', 'admin', `|\n${build('eu')}\n${PUT}`),
        deployNorthAmerica,
        step('Note how the release ended', 'node tools/deploy/release.mjs end', {
          if: "always() && steps.record.outputs.id != ''",
          env: {
            GITHUB_TOKEN: '${{ github.token }}',
            DEPLOYMENT_ID: '${{ steps.record.outputs.id }}',
            JOB_STATUS: '${{ job.status }}',
          },
        }),
      ],
    },
  },
};

/** Every key and value of generated-migrations.yml (docs/design/part-33.md 2.2). */
const GENERATED_REVIEWED: Tree = {
  name: 'generated-migrations',
  on: { schedule: [{ cron: "'23 * * * *'" }], workflow_dispatch: null },
  permissions: { contents: 'read' },
  jobs: {
    generated: {
      ...MACHINE,
      if: "github.ref == 'refs/heads/main'",
      'timeout-minutes': '15',
      concurrency: { group: 'generated-migrations', 'cancel-in-progress': 'false' },
      steps: [
        step('Check the secret', migratorGate('generated migrations'), {
          id: 'gate',
          env: { [HOSTED]: secret(HOSTED) },
        }),
        ...start({ with: { ref: 'main' } }, GATED),
        step('Run the generated migrations', 'pnpm db:migrate --generated', {
          ...GATED,
          env: {
            [HOSTED]: secret(HOSTED),
            MIGRATOR_TENANT_DATABASE_URL: secret(HOSTED),
            [KEYS]: secret(KEYS),
          },
        }),
      ],
    },
  },
};

/** The secrets without which the import does nothing. */
const FINDER_SECRETS = [
  'FINDER_S3_BUCKET',
  'FINDER_S3_ACCESS_KEY_ID',
  'FINDER_S3_SECRET_ACCESS_KEY',
  'FINDER_IMPORT_DATABASE_URL',
];
const FINDER_ENV = Object.fromEntries(FINDER_SECRETS.map((name) => [name, secret(name)]));

/** Every key and value of finder-catalogue.yml (docs/RUNBOOK.md, "The catalogue of businesses"). */
const FINDER_REVIEWED: Tree = {
  name: 'finder-catalogue',
  on: {
    workflow_dispatch: {
      inputs: {
        release: {
          description: 'Release to import (yyyy-mm-dd.n or latest)',
          type: 'string',
          default: 'latest',
        },
        countries: {
          description: 'Countries to import (SE,FI,...); empty for all open ones',
          type: 'string',
          default: "''",
        },
        clean: {
          description: 'Remove the files of releases nobody can go back to, instead of importing',
          type: 'boolean',
          default: 'false',
        },
      },
    },
    schedule: [{ cron: '17 3 24 * *' }],
  },
  permissions: { contents: 'read' },
  concurrency: { group: 'finder-catalogue', 'cancel-in-progress': 'false' },
  jobs: {
    import: {
      if: "github.ref == 'refs/heads/main'",
      environment: 'finder-import',
      ...MACHINE,
      'timeout-minutes': '300',
      steps: [
        step(
          'Check the secrets',
          `|
missing=""
for name in FINDER_S3_BUCKET FINDER_S3_ACCESS_KEY_ID FINDER_S3_SECRET_ACCESS_KEY FINDER_IMPORT_DATABASE_URL; do
  if [ -z "\${!name}" ]; then
    echo "$name is not set"
    missing="yes"
  fi
done
if [ -z "$missing" ]; then
  echo "run=true" >> "$GITHUB_OUTPUT"
else
  echo "The import of the catalogue is skipped"
fi`,
          { id: 'gate', env: FINDER_ENV },
        ),
        ...start({}, GATED),
        step(
          'Import or clean',
          `|
if [ "$CLEAN" = "true" ]; then
  pnpm finder:import --clean
else
  args=(--release "$RELEASE" --if-new --report "$RUNNER_TEMP/finder-report.md")
  if [ -n "$COUNTRIES" ]; then
    args+=(--countries "$COUNTRIES")
  fi
  pnpm finder:import "\${args[@]}"
fi`,
          {
            ...GATED,
            env: {
              APP_ENV: 'production',
              ...FINDER_ENV,
              FINDER_S3_REGION: "${{ secrets.FINDER_S3_REGION || 'eu-central-1' }}",
              RELEASE: "${{ inputs.release || 'latest' }}",
              COUNTRIES: '${{ inputs.countries }}',
              CLEAN: '${{ inputs.clean }}',
            },
          },
        ),
        step(
          'Put the report into the summary',
          `|
if [ -f "$RUNNER_TEMP/finder-report.md" ]; then
  cat "$RUNNER_TEMP/finder-report.md" >> "$GITHUB_STEP_SUMMARY"
fi`,
          { if: `always() && ${GATED.if}` },
        ),
      ],
    },
  },
};

/** Every key and value of slow-tests.yml (docs/HOWTO.md, "Keep pnpm verify under its limit"). */
const SLOW_REVIEWED: Tree = {
  name: 'slow-tests',
  on: { schedule: [{ cron: '41 5 * * *' }], workflow_dispatch: null },
  permissions: { contents: 'read' },
  concurrency: { group: 'slow-tests', 'cancel-in-progress': 'false' },
  jobs: {
    slow: {
      ...MACHINE,
      'timeout-minutes': '60',
      strategy: { 'fail-fast': 'false', matrix: { part: '[unnamed, suites]' } },
      services: SERVICES,
      env: PG_ENV,
      steps: [
        ...start(HISTORY),
        SETUP,
        MIGRATE,
        step('Slow tests', 'node tools/test/slow-night.mjs ${{ matrix.part }}'),
      ],
    },
  },
};

// ---------- why it is right ----------

type Job = Tree & { steps: Tree[]; env?: Tree; concurrency?: Tree; strategy?: Tree };
type Jobs = Record<string, Job>;
const jobsOf = (w: Tree) => w.jobs as Jobs;
const text = (value: unknown) => JSON.stringify(value) ?? '';

/** Whether the job runs `command` for shard 1 to n of n, and is red when one of them fails. */
function runsEveryShard(job: Job, command: string): boolean {
  const { strategy, steps } = job;
  const shard = String((strategy?.matrix as Tree | undefined)?.shard);
  const n = shard.split(',').length;
  return (
    n > 1 &&
    shard === `[${Array.from({ length: n }, (_, i) => i + 1).join(', ')}]` &&
    isDeepStrictEqual(Object.keys(strategy?.matrix as Tree), ['shard']) &&
    steps.at(-1)?.run === `${command} \${{ matrix.shard }}/${n}` &&
    [job, ...steps].every((part) => !('if' in part) && !('continue-on-error' in part))
  );
}

/** The names of the secrets something reads, in order; `?` for a way that names none. */
const secretsIn = (value: unknown) =>
  [...text(value).matchAll(/\bsecrets\b(?:\.(\w+))?/g)].map((m) => m[1] ?? '?').sort();
/** Every concurrency group of a workflow, its own and those of its jobs. */
const groupsOf = (w: Tree) =>
  [w as Job, ...Object.values(jobsOf(w))].flatMap((part) => part.concurrency?.group ?? []);

/** The variables with a secret that a step of job migrate reads, each with its secret's name. */
const STANDBYS = ['STANDBY_URLS', 'STANDBY_REPLICATOR_URLS', 'STANDBY_SOURCE_URLS'];
const MIGRATE_SECRETS: Record<string, Record<string, string>> = {
  'Check the secret': { [HOSTED]: HOSTED },
  'Migrate the hosted database': {
    ...DIRECT,
    ...Object.fromEntries(STANDBYS.map((name) => [name, name])),
  },
  "Every database has this build's migrations": DIRECT,
};

/** The rules that hold whatever else changes; whoever edits the literals above meets them. */
const RULES: Record<string, (ci: Tree, hourly: Tree, finder: Tree, slow: Tree) => boolean> = {
  // pull_request_target and workflow_run would give a pull request the secrets of main.
  'ci.yml starts on pushes to main and on every pull request, on nothing else': (ci) =>
    isDeepStrictEqual(ci.on, { push: { branches: '[main]' }, pull_request: null }),
  // Pull requests wait for the checks of these names: a second one could stand in for it.
  'no job of any workflow but the gates is keyed or named verify or e2e': (
    ci,
    hourly,
    finder,
    slow,
  ) =>
    ['verify', 'e2e'].every((gate) => [hourly, finder, slow].every((w) => !(gate in jobsOf(w)))) &&
    [ci, hourly, finder, slow].every((w) => Object.values(jobsOf(w)).every((j) => !('name' in j))),
  // GitHub takes a skipped job for a passed one: the gate must run and be red, not be skipped.
  'verify always runs, needs every part and wants a success of each': (ci) => {
    const { needs, if: when, steps } = jobsOf(ci).verify as Job;
    return (
      needs === '[static, tests]' &&
      when === 'always()' &&
      steps.length === 1 &&
      steps[0]?.run === 'test "$STATIC" = success && test "$TESTS" = success' &&
      isDeepStrictEqual(steps[0]?.env, {
        STATIC: '${{ needs.static.result }}',
        TESTS: '${{ needs.tests.result }}',
      })
    );
  },
  'e2e always runs, needs every part and wants their success': (ci) => {
    const { needs, if: when, steps } = jobsOf(ci).e2e as Job;
    return (
      needs === '[browser, second-factor, portal]' &&
      when === 'always()' &&
      steps.length === 1 &&
      steps[0]?.run ===
        'test "$BROWSER" = success && test "$SECOND_FACTOR" = success && test "$PORTAL" = success' &&
      isDeepStrictEqual(steps[0]?.env, {
        BROWSER: '${{ needs.browser.result }}',
        SECOND_FACTOR: '${{ needs.second-factor.result }}',
        PORTAL: '${{ needs.portal.result }}',
      })
    );
  },
  'static runs every phase of verify but the tests': (ci) =>
    PHASE_NAMES.filter((n: string) => n !== 'ensure' && n !== 'test').every((n: string) =>
      (jobsOf(ci).static as Job).steps.some(
        (s) => s.run === `node tools/verify.mjs --only ${n}` && !('if' in s),
      ),
    ),
  'tests runs shard 1 to n of n': (ci) =>
    runsEveryShard(jobsOf(ci).tests as Job, 'node tools/verify.mjs --only test --shard'),
  'browser runs shard 1 to n of n': (ci) =>
    runsEveryShard(jobsOf(ci).browser as Job, 'node tools/e2e/shard.mjs'),
  // It is the only job that opens the page of the second factor.
  'second-factor runs its suite last, whole and without a condition': (ci) => {
    const job = jobsOf(ci)['second-factor'] as Job;
    return (
      job.steps.at(-1)?.run === 'pnpm test:second-factor' &&
      !('strategy' in job) &&
      [job, ...job.steps].every((part) => !('if' in part) && !('continue-on-error' in part))
    );
  },
  // It is the only job that opens the portal in a browser.
  'portal runs its suite last, whole and without a condition': (ci) => {
    const job = jobsOf(ci).portal as Job;
    return (
      job.steps.at(-1)?.run === 'pnpm test:portal' &&
      !('strategy' in job) &&
      [job, ...job.steps].every((part) => !('if' in part) && !('continue-on-error' in part))
    );
  },
  // A hanging download is cut and tried again, so that it does not take the minutes of the suite.
  'each step that prepares the browser bounds its tries': (ci) =>
    ['browser', 'second-factor', 'portal'].every((name) => {
      const steps = (jobsOf(ci)[name] as Job).steps.filter((s) =>
        /playwright install/.test(String(s.run)),
      );
      return (
        steps.length === 2 &&
        steps.every((s) =>
          /^\|\nfor try in 1 2 3; do\n {2}if .*\btimeout .* 240 /.test(String(s.run)),
        )
      );
    }),
  // A tag can be moved to other code, which would then run with the secrets of a release.
  'every action is pinned to a commit': (ci, hourly, finder, slow) =>
    [ci, hourly, finder, slow].every((w) =>
      Object.values(jobsOf(w)).every(
        (j) =>
          !('uses' in j) &&
          j.steps.every(
            (s) => !('uses' in s) || /^[\w-]+(\/[\w-]+)+@[0-9a-f]{40}$/.test(String(s.uses)),
          ),
      ),
    ),
  // They run the code of a pull request.
  'no secret in a job before migrate': (ci) =>
    ['static', 'tests', 'verify', 'browser', 'second-factor', 'portal', 'e2e'].every(
      (j) => jobsOf(ci)[j] && !/\bsecrets\b/.test(text(jobsOf(ci)[j])),
    ),
  // One group for all would cancel other pull requests, one for the parts of a run each other; a
  // cancelled run on main stops a release.
  'the concurrency group of browser names github.ref and the shard, and main is not cancelled': (
    ci,
  ) => {
    const { group, 'cancel-in-progress': cancel } = (jobsOf(ci).browser as Job).concurrency as Tree;
    return (
      text(group).includes('${{ github.ref }}') &&
      text(group).includes('${{ matrix.shard }}') &&
      text(cancel).includes("!= 'refs/heads/main'")
    );
  },
  // A group shared with another job would let the jobs of one run cancel each other.
  'the group of second-factor is its own, names github.ref, and main is not cancelled': (ci) => {
    const { group, 'cancel-in-progress': cancel } = (jobsOf(ci)['second-factor'] as Job)
      .concurrency as Tree;
    return (
      group === 'second-factor-${{ github.ref }}' &&
      Object.entries(jobsOf(ci)).every(
        ([name, j]) => name === 'second-factor' || j.concurrency?.group !== group,
      ) &&
      text(cancel).includes("!= 'refs/heads/main'")
    );
  },
  'the group of portal is its own, names github.ref, and main is not cancelled': (ci) => {
    const { group, 'cancel-in-progress': cancel } = (jobsOf(ci).portal as Job).concurrency as Tree;
    return (
      group === 'portal-${{ github.ref }}' &&
      Object.entries(jobsOf(ci)).every(
        ([name, j]) => name === 'portal' || j.concurrency?.group !== group,
      ) &&
      text(cancel).includes("!= 'refs/heads/main'")
    );
  },
  // `always()` or `!cancelled()` would release a commit whose tests failed.
  'a release only from main, one at a time, after everything before it succeeded': (ci) => {
    const { migrate, deploy } = jobsOf(ci) as { migrate: Job; deploy: Job };
    return (
      [migrate, deploy].every(
        (j) => j.if === RELEASE && isDeepStrictEqual(j.concurrency, RELEASES),
      ) &&
      migrate.needs === 'verify' &&
      deploy.needs === '[verify, e2e, migrate]'
    );
  },
  // Without `--all` the databases only the registry knows are left out; `db:migrate` leaves out the
  // standbys (docs/design/part-31.md 2.4). The gate looks at what the last migration left (TS6BS08).
  'migrate runs over every database, the standbys first, and then the gate': (ci) => {
    const runs = (jobsOf(ci).migrate as Job).steps.map((s) => String(s.run));
    return (
      isDeepStrictEqual(runs.slice(-2), [
        'pnpm standby:migrate --all',
        'pnpm db:versions --gate',
      ]) && !runs.some((run) => /\bdb:migrate\b/.test(run))
    );
  },
  // In the env of the job the installation, which runs the scripts of packages, and the actions of
  // others would have them too: the keys open the stored credential of every database.
  'job migrate gives each step its own secrets, and no other place of the job names one': (ci) => {
    const job = jobsOf(ci).migrate as Job;
    const wanted = Object.entries(MIGRATE_SECRETS);
    return (
      !('env' in job) &&
      wanted.every(([name, vars]) => {
        const env = Object.entries(vars).map(([variable, of]) => [variable, secret(of)]);
        const steps = job.steps.filter((s) => s.name === name);
        return steps.length === 1 && isDeepStrictEqual(steps[0]?.env, Object.fromEntries(env));
      }) &&
      isDeepStrictEqual(secretsIn(job), wanted.flatMap(([, vars]) => Object.values(vars)).sort())
    );
  },
  // GitHub's own limit is six hours, and the next release waits. A migration waits up to 20 minutes
  // for the lock of one database, longer than the hourly job may hold it (ALL_LOCK_WAIT_MS).
  'a release ends by itself: migrate after 90 minutes, deploy after 60': (ci) =>
    jobsOf(ci).migrate?.['timeout-minutes'] === '90' &&
    jobsOf(ci).deploy?.['timeout-minutes'] === '60',
  // By default GitHub keeps one waiting job per group and cancels it for the next that comes: a
  // late `deploy` of an older push would end the `migrate` of a newer one.
  'no job of a release that waits is cancelled by another': (ci) =>
    ['migrate', 'deploy'].every((j) => {
      const group = jobsOf(ci)[j]?.concurrency as Tree | undefined;
      return group?.queue === 'max' && group['cancel-in-progress'] === 'false';
    }),
  // A late or repeated run of an older push would put its code over a newer release.
  'migrate and deploy ask whether a newer commit is live, and wait for the answer': (ci) => {
    const { migrate, deploy } = jobsOf(ci) as { migrate: Job; deploy: Job };
    return (
      isDeepStrictEqual(migrate.outputs, {
        ran: '${{ steps.release.outputs.go }}',
        overtaken: '${{ steps.release.outputs.overtaken }}',
      }) &&
      [migrate, deploy].every(({ steps }) => {
        const asks = steps.findIndex((s) => isDeepStrictEqual(s, ASK));
        const acts = steps.filter((s) => /standby:migrate|db:versions|vercel@/.test(String(s.run)));
        return (
          asks >= 0 &&
          acts.length > 0 &&
          acts.every(
            // The North American project has no other way in than the answer, and its own secret.
            (s) =>
              s.if === (s.name === deployNorthAmerica.name ? deployNorthAmerica.if : ASKED.if) &&
              steps.indexOf(s) > asks,
          )
        );
      })
    );
  },
  // What is noted later would leave a deployment unseen, what is noted earlier one that never was.
  'deploy notes the release right before its first deploy command': (ci) => {
    const { steps, permissions } = jobsOf(ci).deploy as Job;
    const first = steps.findIndex((s) => /vercel@\S+ deploy\b/.test(String(s.run)));
    const note = steps[first - 1];
    return (
      note?.run === 'node tools/deploy/release.mjs record' &&
      note.if === ASKED.if &&
      String(steps[first]?.run).startsWith(`${VERCEL} deploy `) &&
      isDeepStrictEqual(permissions, { contents: 'read', deployments: 'write' })
    );
  },
  // A database opened since the gate of migrate would be served without this build's migrations.
  // What `pnpm dlx` fetches is in no lockfile and could change what the look runs with its secrets.
  'deploy looks at every database again before it runs a package outside the lockfile': (ci) => {
    const { steps } = jobsOf(ci).deploy as Job;
    const look = steps.findIndex((s) => isDeepStrictEqual(s, LOOK_AGAIN));
    const later = steps.findIndex((s) =>
      /\bdlx\b|\bvercel\b|release\.mjs record/.test(String(s.run)),
    );
    return (
      look >= 0 &&
      look < later &&
      steps.filter((s) => /db:versions/.test(String(s.run))).length === 1
    );
  },
  // The installation and the build run code of others.
  "deploy gives the migrator's secrets to that look and to nothing else": (ci) => {
    const { steps, ...job } = jobsOf(ci).deploy as Job;
    const others = text([job, steps.filter((s) => s.run !== LOOK_AGAIN.run)]);
    return !/MIGRATOR|DATABASE_SECRET_KEYS|toJSON|secrets\[/.test(others);
  },
  // The list of deployments decides what may go live, so one job alone may write it.
  'every job may only read the repository, and deploy alone writes deployments': (...files) =>
    files.every((w) => {
      const given = Object.entries(jobsOf(w)).flatMap(([job, { permissions }]) =>
        permissions === undefined ? [] : [[job, permissions]],
      );
      return (
        isDeepStrictEqual(w.permissions, { contents: 'read' }) &&
        isDeepStrictEqual(
          Object.fromEntries(given),
          w === files[0]
            ? {
                migrate: { contents: 'read', deployments: 'read' },
                deploy: { contents: 'read', deployments: 'write' },
              }
            : {},
        )
      );
    }),
  // A run is repeated with the workflow file of its own commit. The files from before the question
  // read `VERCEL_TOKEN`: as long as no secret has that name, their job `deploy` skips itself.
  'the hosting token has a name that no older workflow file reads': (...files) =>
    jobsOf(files[0]).deploy?.env?.VERCEL_TOKEN === secret('RELEASE_VERCEL_TOKEN') &&
    files.every((w) => !/secrets\W+VERCEL_TOKEN\b/.test(text(w))),
  // The installation and the build run code of others, which could note a release itself.
  'the token that notes a release is given to the steps of release.mjs only': (ci) =>
    ['migrate', 'deploy'].every((j) => {
      const { steps, ...job } = jobsOf(ci)[j] as Job;
      const token = /github\.token|GITHUB_TOKEN/;
      return (
        !token.test(text(job)) &&
        // A checkout keeps the token in .git/config unless it is told not to.
        steps.every(
          (s) =>
            !text(s.uses).includes('checkout') ||
            (s.with as Tree)?.['persist-credentials'] === 'false',
        ) &&
        steps.every(
          (s) =>
            !token.test(text(s)) ||
            /^node tools\/deploy\/release\.mjs (ask|record|end)$/.test(String(s.run)),
        )
      );
    }),
  'deploy checks out the commit that was tested': (ci) =>
    isDeepStrictEqual(
      (jobsOf(ci).deploy as Job).steps
        .filter((s) => text(s.uses).includes('checkout'))
        .map((s) => s.with),
      [{ ref: '${{ github.sha }}', 'persist-credentials': 'false' }],
    ),
  'deploy refuses to run when the migration did not': (ci) => {
    const { env, steps } = jobsOf(ci).deploy as Job;
    return (
      env?.MIGRATED === '${{ needs.migrate.outputs.ran }}' &&
      /elif \[ "\$MIGRATED" != "true" \]; then\n.*\n +exit 1\n/.test(String(steps[0]?.run))
    );
  },
  'the hourly gate looks for the migrator secret': (_ci, hourly) =>
    String(jobsOf(hourly).generated?.steps[0]?.run).startsWith(
      `|\nif [ -n "$${HOSTED}" ]; then echo "run=true"`,
    ),
  // The installation runs the scripts of packages.
  'the hourly keys stand in the step that runs the phase and nowhere else': (_ci, hourly) => {
    const last = jobsOf(hourly).generated?.steps.at(-1);
    return (
      last?.run === 'pnpm db:migrate --generated' &&
      (last.env as Tree | undefined)?.[KEYS] === secret(KEYS) &&
      text(hourly).split(`secrets.${KEYS}`).length === 2
    );
  },
  // In the group of a release it could cancel one that waits.
  'the hourly run is on main only, in a group of its own': (ci, hourly) => {
    const job = jobsOf(hourly).generated;
    return (
      job?.if === "github.ref == 'refs/heads/main'" &&
      Object.values(jobsOf(ci)).every((j) => j.concurrency?.group !== job.concurrency?.group)
    );
  },
  // A pull request or a push would start it with whatever that branch holds.
  'the import starts by hand and by the clock, on nothing else': (_ci, _hourly, finder) =>
    isDeepStrictEqual(Object.keys(finder.on as Tree).sort(), ['schedule', 'workflow_dispatch']),
  // A run by hand can name any branch; the environment gives its secrets to main alone.
  'the import is on main only, every job in the environment that holds its secrets': (
    _ci,
    _hourly,
    finder,
  ) =>
    Object.values(jobsOf(finder)).every(
      (j) => j.if === "github.ref == 'refs/heads/main'" && j.environment === 'finder-import',
    ),
  'the import may only read the repository': (_ci, _hourly, finder) =>
    isDeepStrictEqual(finder.permissions, { contents: 'read' }) &&
    Object.values(jobsOf(finder)).every((j) => !('permissions' in j)),
  // The installation runs code of others; a secret of the release is none of its business.
  'the import reads its own secrets only, in the env of the two steps that need them': (
    _ci,
    _hourly,
    finder,
  ) => {
    const steps = Object.values(jobsOf(finder)).flatMap((j) => j.steps);
    const wanted: Record<string, string[]> = {
      'Check the secrets': [...FINDER_SECRETS].sort(),
      'Import or clean': [...FINDER_SECRETS, 'FINDER_S3_REGION'].sort(),
    };
    const all = text(finder).replace('"name":"Check the secrets"', '');
    return (
      steps.every((s) => isDeepStrictEqual(secretsIn(s.env), wanted[String(s.name)] ?? [])) &&
      isDeepStrictEqual(secretsIn(all), Object.values(wanted).flat().sort())
    );
  },
  // GitHub puts an expression into the script before the shell reads it: an input would be code.
  // As the ref of a checkout or in a condition it would choose what runs.
  'the import has no expression in a script, and an input only in the env of a step': (
    _ci,
    _hourly,
    finder,
  ) =>
    Object.values(jobsOf(finder)).every(
      ({ steps, ...job }) =>
        steps.every((s) => !String(s.run).includes('${{')) &&
        !/\binputs\b|github\.event\b/.test(text([job, steps.map((s) => ({ ...s, env: null }))])),
    ),
  'the import looks for every secret first, and every later step waits for that': (
    _ci,
    _hourly,
    finder,
  ) => {
    const [gate, ...later] = jobsOf(finder).import?.steps ?? [];
    return (
      gate?.id === 'gate' &&
      String(gate.run).includes(`for name in ${FINDER_SECRETS.join(' ')}; do\n  if [ -z `) &&
      later.length > 0 &&
      later.every((s) => s.if === GATED.if || s.if === `always() && ${GATED.if}`)
    );
  },
  // In another's group it could cancel a release that waits; a killed import starts over.
  'the import runs one at a time, in a group of its own, and is not cancelled': (
    ci,
    hourly,
    finder,
  ) => {
    const others = [ci, hourly].flatMap(groupsOf);
    return (
      groupsOf(finder).length === 1 &&
      !others.includes(groupsOf(finder)[0] as Value & string) &&
      (finder.concurrency as Tree | undefined)?.['cancel-in-progress'] === 'false'
    );
  },
  // On a pull request or a push it would be a second, slow gate that nobody waits for.
  'the slow tests start by the clock and by hand, on nothing else': (_ci, _hourly, _finder, slow) =>
    isDeepStrictEqual(Object.keys(slow.on as Tree).sort(), ['schedule', 'workflow_dispatch']),
  // It runs the code of whatever branch a run by hand names.
  'the slow tests may only read the repository, and get no secret, token or environment': (
    _ci,
    _hourly,
    _finder,
    slow,
  ) =>
    isDeepStrictEqual(slow.permissions, { contents: 'read' }) &&
    Object.values(jobsOf(slow)).every((j) => !('permissions' in j) && !('environment' in j)) &&
    !/\bsecrets\b|github\W+token/i.test(text(slow)),
  'the slow tests run in every part, and a part that fails is red': (
    _ci,
    _hourly,
    _finder,
    slow,
  ) => {
    const job = jobsOf(slow).slow;
    return (
      isDeepStrictEqual(job?.strategy?.matrix, { part: '[unnamed, suites]' }) &&
      job.steps.at(-1)?.run === 'node tools/test/slow-night.mjs ${{ matrix.part }}' &&
      [job, ...job.steps].every((part) => !('if' in part) && !('continue-on-error' in part))
    );
  },
  // In another's group it could cancel a release that waits.
  'the slow tests run one at a time, in a group of their own, and end by themselves': (
    ci,
    hourly,
    finder,
    slow,
  ) =>
    groupsOf(slow).length === 1 &&
    ![ci, hourly, finder].flatMap(groupsOf).includes(groupsOf(slow)[0] as Value & string) &&
    (slow.concurrency as Tree | undefined)?.['cancel-in-progress'] === 'false' &&
    Object.values(jobsOf(slow)).every((j) => Number(j['timeout-minutes']) <= 60),
};

/** What is wrong with the texts: the rules they break, and whether they are the reviewed ones. */
function faults(
  ciText: string,
  hourlyText: string,
  finderText = FINDER,
  slowText = SLOW,
): string[] {
  try {
    const [ci, hourly, finder] = [parse(ciText), parse(hourlyText), parse(finderText)];
    const slow = parse(slowText);
    return [
      ...(isDeepStrictEqual(ci, CI_REVIEWED) ? [] : ['not the reviewed ci.yml']),
      ...(isDeepStrictEqual(hourly, GENERATED_REVIEWED) ? [] : ['not the reviewed hourly file']),
      ...(isDeepStrictEqual(finder, FINDER_REVIEWED) ? [] : ['not the reviewed import']),
      ...(isDeepStrictEqual(slow, SLOW_REVIEWED) ? [] : ['not the reviewed slow tests']),
      ...Object.entries(RULES).flatMap(([rule, holds]) =>
        holds(ci, hourly, finder, slow) ? [] : [rule],
      ),
    ];
  } catch (error) {
    return [`unreadable: ${(error as Error).message}`];
  }
}

/** `whole` with `from`, which stands in the part from `after` on, replaced once. */
function change(whole: string, after: string, from: string, to: string): string {
  const at = whole.indexOf(from, whole.indexOf(after));
  expect([whole.includes(after), at >= 0], `${after} … ${from}`).toEqual([true, true]);
  return whole.slice(0, at) + to + whole.slice(at + from.length);
}

describe('the copies', () => {
  it('are the four files of the list, as the workflows are', () => {
    for (const folder of [live, 'tools/checks/ci-workflow']) {
      expect(readdirSync(join(repo, folder)).sort()).toEqual([
        'ci.yml',
        'finder-catalogue.yml',
        'generated-migrations.yml',
        'slow-tests.yml',
      ]);
    }
  });

  it('say what was reviewed, key by key', () => {
    expect(parse(CI)).toEqual(CI_REVIEWED);
    expect(parse(GENERATED)).toEqual(GENERATED_REVIEWED);
    expect(parse(FINDER)).toEqual(FINDER_REVIEWED);
    expect(parse(SLOW)).toEqual(SLOW_REVIEWED);
  });

  it('meet every rule', () => {
    expect(faults(CI, GENERATED)).toEqual([]);
  });

  it('name the version tag of every pinned action in the line above it', () => {
    for (const text of [CI, GENERATED, FINDER, SLOW]) {
      const lines = text.split('\n');
      const uses = lines.flatMap((l, i) => (l.includes('uses:') ? [lines[i - 1]] : []));
      expect(uses.length).toBeGreaterThan(0);
      for (const above of uses) expect(above).toMatch(/^ +# v\d+ \(v\d+\.\d+\.\d+\)$/);
    }
  });

  const LIMIT = '    timeout-minutes';
  // Each is refused as not what was reviewed, or as not to be read in one way only.
  it.each([
    [
      'tests:',
      '    steps:\n',
      `    steps:\n      - uses: ${ACTIONS.checkout}\n        with:\n          ref: main\n`,
    ],
    ['tests:', ACTIONS.pnpm, ACTIONS.pnpm.replace('pnpm/', 'someone/')],
    ['tests:', ACTIONS.pnpm, 'pnpm/action-setup@main'],
    ['tests:', '      PGHOST', '      BASH_ENV: x\n      PGHOST'],
    ['tests:', '      PGHOST', '      NODE_OPTIONS: x\n      PGHOST'],
    ['tests:', '    strategy:', '    continue-on-error: true\n    strategy:'],
    ['tests:', '    strategy:', '    defaults:\n      run:\n        shell: sh\n    strategy:'],
    ['tests:', '    strategy:', '    if: false\n    strategy:'],
    ['tests:', 'fetch-depth: 0', 'fetch-depth: 0\n          ref: main'],
    ['tests:', '/8\n', '/8\n        shell: bash -c "{0} || true"\n'],
    ['static:', '--only check\n', '--only check\n        if: false\n'],
    ['static:', '--only check\n', '--only check\n          || true\n'],
    ['static:', 'ubuntu-24.04', 'self-hosted'],
    ['verify:', LIMIT, '    container: x\n    timeout-minutes'],
    ['verify:', LIMIT, '    strategy:\n      matrix:\n        a: [1]\n    timeout-minutes'],
    ['verify:', LIMIT, '    env:\n      BASH_ENV: x\n    timeout-minutes'],
    ['verify:', 'if: always()', 'if: always()\u00a0'],
    ['browser:', LIMIT, '    "if": false\n    timeout-minutes'],
    [
      'browser:',
      `${ACTIONS.checkout}\n`,
      `${ACTIONS.checkout}\n        with:\n          ref: main\n`,
    ],
    ['browser:', '/3\n', '/3 || true\n'],
    ['browser:', '/3\n', '/3 --list\n'],
    ['browser:', '/3\n', '/3\n        continue-on-error: true\n'],
    ['browser:', '    strategy:', '    continue-on-error: true\n    strategy:'],
    ['browser:', '    strategy:', '    if: false\n    strategy:'],
    ['browser:', LIMIT, '    needs: static\n    timeout-minutes'],
    ['browser:', 'pnpm db:setup\n', 'pnpm db:setup || true\n'],
    ['second-factor:', 'pnpm test:second-factor\n', 'pnpm test:second-factor || true\n'],
    ['second-factor:', 'pnpm test:second-factor\n', 'pnpm test:second-factor --list\n'],
    ['second-factor:', LIMIT, '    continue-on-error: true\n    timeout-minutes'],
    ['second-factor:', '      E2E_BROWSER: bundled\n', ''],
    ['portal:', 'pnpm test:portal\n', 'pnpm test:portal || true\n'],
    ['portal:', 'pnpm test:portal\n', 'pnpm test:portal --list\n'],
    ['portal:', LIMIT, '    continue-on-error: true\n    timeout-minutes'],
    ['portal:', '      E2E_BROWSER: bundled\n', ''],
    ['e2e:', LIMIT, '    continue-on-error: true\n    timeout-minutes'],
    ['e2e:', 'if: always()', 'if: always()\u00a0'],
    ['migrate:', `${ACTIONS.checkout}\n`, `${ACTIONS.checkout}\n        with:\n          ref: x\n`],
    ['migrate:', "== 'push'\n", "== 'push'\n      || always()\n"],
    ['migrate:', "== 'push'\n", "== 'push'\n    if: always()\n"],
    ['migrate:', 'pnpm standby:migrate', 'pnpm db:migrate'],
    ['deploy:', 'pnpm dlx vercel@68.9.0 deploy', 'echo'],
    ['deploy:', 'run: |', 'run: >-'],
    ['jobs:', 'jobs:\n', 'permissions: write-all\njobs:\n'],
    ['jobs:', 'jobs:\n', 'jobs:\n  seventh:\n    steps:\n      - run: a\n'],
  ])('ci.yml: refuses, after "%s", %j changed to %j', (after, from, to) => {
    expect(faults(change(CI, after, from, to), GENERATED)[0]).toMatch(/^(not the reviewed|unread)/);
  });

  it.each([
    ['contents: read', 'contents: write'],
    ['    timeout-minutes', '    continue-on-error: true\n    timeout-minutes'],
    ['    timeout-minutes: 15\n', ''],
    ['    steps:\n', '    env:\n      A: ${{ secrets.A }}\n    steps:\n'],
    ['ref: main', 'ref: ${{ toJSON(secrets) }}'],
    ['  workflow_dispatch:\n', '  workflow_dispatch:\n  push:\n'],
    ['db:migrate --generated', 'db:migrate'],
  ])('generated-migrations.yml: refuses %j changed to %j', (from, to) => {
    expect(faults(CI, change(GENERATED, 'on:', from, to))[0]).toMatch(/^(not the reviewed|unread)/);
  });

  it.each([
    ['17 3 24 * *', '*/5 * * * *'],
    ['17 3 24 * *', '"17 3 24 * *"'],
    ['default: latest', 'default: 2026-12-16.0'],
    ['    runs-on: ubuntu-24.04', '    runs-on: self-hosted'],
    ['timeout-minutes: 300', 'timeout-minutes: 360'],
    ['    steps:\n', '    env:\n      BASH_ENV: x\n    steps:\n'],
    [`${ACTIONS.checkout}\n`, `${ACTIONS.checkout} # v4.4.0\n`],
    [ACTIONS.pnpm, ACTIONS.pnpm.replace('pnpm/', 'someone/')],
    ['--frozen-lockfile', '--no-frozen-lockfile'],
    ['--if-new ', ''],
    ['APP_ENV: production', 'APP_ENV: local'],
  ])('finder-catalogue.yml: refuses %j changed to %j', (from, to) => {
    const found = faults(CI, GENERATED, change(FINDER, 'on:', from, to));
    expect(found[0]).toMatch(/^(not the reviewed import|unread)/);
  });

  it.each([
    ['41 5 * * *', '*/5 * * * *'],
    ['runs-on: ubuntu-24.04', 'runs-on: self-hosted'],
    ['    steps:\n', '    env:\n      BASH_ENV: x\n    steps:\n'],
    ['run: pnpm db:migrate\n', 'run: pnpm db:migrate || true\n'],
    ['${{ matrix.part }}\n', '${{ matrix.part }} --list\n'],
    ['${{ matrix.part }}\n', '${{ matrix.part }} || true\n'],
    ['--frozen-lockfile', '--no-frozen-lockfile'],
  ])('slow-tests.yml: refuses %j changed to %j', (from, to) => {
    const found = faults(CI, GENERATED, FINDER, change(SLOW, 'on:', from, to));
    expect(found[0]).toMatch(/^(not the reviewed slow tests|unread)/);
  });

  // The rules by themselves: they hold also when the literals above are changed with the files.
  it.each([
    ['ci.yml starts', 'on:', '  pull_request:\n', '  pull_request:\n  pull_request_target:\n'],
    ['ci.yml starts', 'on:', '  pull_request:\n', '  pull_request:\n    paths: [a]\n'],
    ['ci.yml starts', 'on:', '    branches: [main]\n', ''],
    ['no job of any', 'browser:', LIMIT, '    name: verify\n    timeout-minutes'],
    ['no job of any', 'browser:', LIMIT, '    name: e2e\n    timeout-minutes'],
    ['verify always', 'verify:', '    if: always()\n', ''],
    ['verify always', 'verify:', 'if: always()', 'if: ${{ !cancelled() }}'],
    ['verify always', 'verify:', '[static, tests]', '[static]'],
    ['verify always', 'verify:', ' && test "$TESTS" = success', ''],
    ['verify always', 'verify:', '"$TESTS" = success', '"$TESTS" != failure'],
    ['verify always', 'verify:', 'needs.tests.result', 'needs.static.result'],
    ['e2e always', 'e2e:', '    if: always()\n', ''],
    ['e2e always', 'e2e:', 'if: always()', 'if: ${{ !cancelled() }}'],
    ['e2e always', 'e2e:', '[browser, second-factor, portal]', '[static, second-factor, portal]'],
    ['e2e always', 'e2e:', '[browser, second-factor, portal]', 'browser'],
    ['e2e always', 'e2e:', ', portal]', ']'],
    ['e2e always', 'e2e:', 'test "$BROWSER" = success', 'true'],
    ['e2e always', 'e2e:', ' && test "$SECOND_FACTOR" = success', ''],
    ['e2e always', 'e2e:', '"$SECOND_FACTOR" = success', '"$SECOND_FACTOR" != failure'],
    ['e2e always', 'e2e:', 'needs.second-factor.result', 'needs.browser.result'],
    ['e2e always', 'e2e:', ' && test "$PORTAL" = success', ''],
    ['e2e always', 'e2e:', '"$PORTAL" = success', '"$PORTAL" != failure'],
    ['e2e always', 'e2e:', 'needs.portal.result', 'needs.browser.result'],
    ['e2e always', 'e2e:', '"$BROWSER" = success', '"$BROWSER" != failure'],
    ['e2e always', 'e2e:', 'needs.browser.result', 'needs.static.result'],
    ['static runs', 'static:', '--only lint', '--only check'],
    ['tests runs', 'tests:', '[1, 2, 3, 4, 5, 6, 7, 8]', '[1, 2, 3, 4, 5, 6, 7]'],
    ['tests runs', 'tests:', '[1, 2, 3, 4, 5, 6, 7, 8]', '[1, 2, 3, 4, 5, 6, 8, 8]'],
    [
      'tests runs',
      'tests:',
      '[1, 2, 3, 4, 5, 6, 7, 8]',
      '[1, 2, 3, 4, 5, 6, 7, 8]\n        exclude:\n          - shard: 2',
    ],
    ['tests runs', 'tests:', '${{ matrix.shard }}/8', '1/8'],
    ['tests runs', 'tests:', '    strategy:', '    if: false\n    strategy:'],
    ['tests runs', 'tests:', '/8\n', '/8\n        continue-on-error: true\n'],
    ['browser runs', 'browser:', '[1, 2, 3]', '[1, 2]'],
    ['browser runs', 'browser:', '[1, 2, 3]', '[1, 3, 3]'],
    ['browser runs', 'browser:', '[1, 2, 3]', '[1, 2, 3, 4]'],
    ['browser runs', 'browser:', '[1, 2, 3]', '[1, 2, 3]\n        exclude:\n          - shard: 2'],
    ['browser runs', 'browser:', '${{ matrix.shard }}/3', '${{ matrix.shard }}/4'],
    ['browser runs', 'browser:', '${{ matrix.shard }}/3', '1/3'],
    ['browser runs', 'browser:', '    strategy:', '    if: false\n    strategy:'],
    ['browser runs', 'browser:', '    strategy:', '    continue-on-error: true\n    strategy:'],
    ['browser runs', 'browser:', '/3\n', '/3\n        continue-on-error: true\n'],
    ['browser runs', 'browser:', '/3\n', '/3\n        if: matrix.shard != 2\n'],
    ['second-factor runs', 'second-factor:', 'pnpm test:second-factor\n', 'pnpm test:pwa\n'],
    [
      'second-factor runs',
      'second-factor:',
      'pnpm test:second-factor\n',
      'pnpm test:second-factor\n      - run: a\n',
    ],
    ['second-factor runs', 'second-factor:', LIMIT, '    if: false\n    timeout-minutes'],
    [
      'second-factor runs',
      'second-factor:',
      LIMIT,
      '    continue-on-error: true\n    timeout-minutes',
    ],
    [
      'second-factor runs',
      'second-factor:',
      LIMIT,
      '    strategy:\n      matrix:\n        a: [1]\n    timeout-minutes',
    ],
    [
      'second-factor runs',
      'second-factor:',
      'pnpm test:second-factor\n',
      'pnpm test:second-factor\n        continue-on-error: true\n',
    ],
    [
      'second-factor runs',
      'second-factor:',
      'pnpm db:setup\n',
      'pnpm db:setup\n        if: false\n',
    ],
    ['portal runs', 'portal:', 'pnpm test:portal\n', 'pnpm test:pwa\n'],
    ['portal runs', 'portal:', 'pnpm test:portal\n', 'pnpm test:portal\n      - run: a\n'],
    ['portal runs', 'portal:', LIMIT, '    if: false\n    timeout-minutes'],
    ['portal runs', 'portal:', LIMIT, '    continue-on-error: true\n    timeout-minutes'],
    [
      'portal runs',
      'portal:',
      LIMIT,
      '    strategy:\n      matrix:\n        a: [1]\n    timeout-minutes',
    ],
    [
      'portal runs',
      'portal:',
      'pnpm test:portal\n',
      'pnpm test:portal\n        continue-on-error: true\n',
    ],
    ['portal runs', 'portal:', 'pnpm db:setup\n', 'pnpm db:setup\n        if: false\n'],
    ['every action', 'tests:', ACTIONS.pnpm, 'pnpm/action-setup@v4'],
    ['every action', 'deploy:', ACTIONS.checkout, 'actions/checkout@main'],
    ['every action', 'browser:', ACTIONS.save, ACTIONS.save.slice(0, -1)],
    ['each step', 'browser:', 'timeout --kill-after=10 240 pnpm', 'pnpm'],
    ['each step', 'browser:', 'timeout --kill-after=10 240 node_modules', 'node_modules'],
    ['each step', 'second-factor:', 'timeout --kill-after=10 240 pnpm', 'pnpm'],
    ['each step', 'second-factor:', 'timeout --kill-after=10 240 node_modules', 'node_modules'],
    ['each step', 'portal:', 'timeout --kill-after=10 240 pnpm', 'pnpm'],
    ['each step', 'portal:', 'timeout --kill-after=10 240 node_modules', 'node_modules'],
    ['no secret', 'portal:', '      PGHOST', '      A: ${{ secrets.A }}\n      PGHOST'],
    ['no secret', 'second-factor:', '      PGHOST', '      A: ${{ secrets.A }}\n      PGHOST'],
    ['no secret', 'browser:', '      PGHOST', '      A: ${{ secrets.A }}\n      PGHOST'],
    ['the concurrency group', 'browser:', '${{ github.ref }}-', ''],
    ['the concurrency group', 'browser:', '-${{ matrix.shard }}', ''],
    ['the concurrency group', 'browser:', "${{ github.ref != 'refs/heads/main' }}", 'true'],
    ['the group of second', 'second-factor:', '-${{ github.ref }}', ''],
    ['the group of second', 'second-factor:', 'group: second-factor-', 'group: e2e-'],
    ['the group of second', 'second-factor:', "${{ github.ref != 'refs/heads/main' }}", 'true'],
    ['the group of portal', 'portal:', '-${{ github.ref }}', ''],
    ['the group of portal', 'portal:', 'group: portal-', 'group: second-factor-'],
    ['the group of portal', 'portal:', "${{ github.ref != 'refs/heads/main' }}", 'true'],
    ['a release only', 'migrate:', '    if: ', '    if: always() && '],
    ['a release only', 'deploy:', '    if: ', '    if: always() && '],
    ['a release only', 'migrate:', 'needs: verify', 'needs: static'],
    ['a release only', 'deploy:', '[verify, e2e, migrate]', '[verify, e2e]'],
    ['a release only', 'deploy:', 'group: release-', 'group: deploy-'],
    ['migrate runs', 'migrate:', 'pnpm standby:migrate --all', 'pnpm standby:migrate'],
    ['migrate runs', 'migrate:', 'migrate --all', 'migrate --all --target dev'],
    ['migrate runs', 'migrate:', 'pnpm standby:migrate --all', 'pnpm db:migrate --all'],
    ['migrate runs', 'migrate:', 'pnpm db:versions --gate', 'pnpm db:versions'],
    ['migrate runs', 'migrate:', '        run: pnpm db:versions --gate\n', ''],
    ['migrate runs', 'migrate:', '--gate\n', '--gate\n      - run: pnpm standby:migrate --all\n'],
    // Each variable taken out of each step that has it.
    ...Object.entries(MIGRATE_SECRETS).flatMap(([name, vars]) =>
      Object.entries(vars).map(([variable, of]): [string, string, string, string] => [
        'job migrate gives',
        `      - name: ${name}\n`,
        `          ${variable}: ${secret(of)}\n`,
        '',
      ]),
    ),
    ['job migrate gives', 'migrate:', `${KEYS}: ${secret(KEYS)}`, `${KEYS}: ''`],
    ['job migrate gives', 'migrate:', `: ${secret(HOSTED)}`, `: ${secret(KEYS)}`],
    [
      'job migrate gives',
      'migrate:',
      '    steps:\n',
      `    env:\n      ${KEYS}: ${secret(KEYS)}\n    steps:\n`,
    ],
    ['job migrate gives', 'migrate:', '    steps:\n', '    env:\n      A: a\n    steps:\n'],
    [
      'job migrate gives',
      'migrate:',
      '--frozen-lockfile\n',
      `--frozen-lockfile\n        env:\n          ${KEYS}: ${secret(KEYS)}\n`,
    ],
    ['job migrate gives', 'migrate:', 'cache: pnpm', 'cache: ${{ toJSON(secrets) }}'],
    ['a release ends', 'migrate:', '    timeout-minutes: 90\n', ''],
    ['a release ends', 'migrate:', 'timeout-minutes: 90', 'timeout-minutes: 360'],
    ['a release ends', 'deploy:', '    timeout-minutes: 60\n', ''],
    ['a release ends', 'deploy:', 'timeout-minutes: 60', 'timeout-minutes: 360'],
    ['deploy checks out', 'deploy:', 'github.sha', 'github.ref'],
    ['deploy refuses', 'deploy:', 'exit 1', 'exit 0'],
    ['no job of a release', 'migrate:', '      queue: max\n', ''],
    ['no job of a release', 'deploy:', 'queue: max', 'queue: single'],
    ['migrate and deploy ask', 'migrate:', 'release.mjs ask', 'release.mjs end'],
    [
      'migrate and deploy ask',
      'migrate:',
      'steps.release.outputs.go }}',
      'steps.gate.outputs.run }}',
    ],
    ['migrate and deploy ask', 'Migrate the hosted', ASKED.if, GATED.if],
    ['migrate and deploy ask', 'deploy:', 'release.mjs ask', 'release.mjs ask || true'],
    ['migrate and deploy ask', 'Every database has', ASKED.if, GATED.if],
    ['migrate and deploy ask', 'Deploy the admin', ASKED.if, GATED.if],
    ['migrate and deploy ask', 'Deploy the North', ASKED.if, GATED.if],
    ['deploy looks', 'deploy:', 'pnpm db:versions --gate', 'pnpm db:versions'],
    ['deploy looks', 'deploy:', 'pnpm db:versions --gate', 'pnpm db:versions --gate || true'],
    ['deploy looks', 'still has', ASKED.if, `always() && ${ASKED.if}`],
    [
      'deploy looks',
      'still has',
      '        env:\n',
      '        continue-on-error: true\n        env:\n',
    ],
    [
      'deploy looks',
      'deploy:',
      '      - name: Ask whether',
      '      - run: pnpm dlx a\n      - name: Ask whether',
    ],
    ['deploy looks', 'still has', `          ${KEYS}: ${secret(KEYS)}\n`, ''],
    [
      "deploy gives the migrator's",
      'deploy:',
      '    env:\n',
      `    env:\n      ${KEYS}: ${secret(KEYS)}\n`,
    ],
    [
      "deploy gives the migrator's",
      'deploy:',
      '--frozen-lockfile\n',
      `--frozen-lockfile\n        env:\n          ${HOSTED}: ${secret(HOSTED)}\n`,
    ],
    ['deploy notes', 'deploy:', 'release.mjs record', 'release.mjs ask'],
    ['deploy notes', 'Note the release', ASKED.if, GATED.if],
    ['deploy notes', 'deploy:', 'deployments: write', 'deployments: read'],
    [
      'the token',
      'Deploy the admin',
      '        env:\n',
      '        env:\n          A: ${{ github.token }}\n',
    ],
    ['every job may only', 'on:', 'permissions:\n  contents: read\n', ''],
    ['every job may only', 'on:', 'contents: read', 'contents: write'],
    ['every job may only', 'tests:', '    strategy:', '    permissions: write-all\n    strategy:'],
    ['every job may only', 'migrate:', 'deployments: read', 'deployments: write'],
    ['the hosting token', 'deploy:', 'secrets.RELEASE_VERCEL_TOKEN', 'secrets.VERCEL_TOKEN'],
    [
      'the hosting token',
      'deploy:',
      'RELEASE_VERCEL_TOKEN }}',
      "RELEASE_VERCEL_TOKEN || secrets['VERCEL_TOKEN'] }}",
    ],
    ['the token', 'migrate:', 'persist-credentials: false', 'fetch-depth: 1'],
    ['the token', 'deploy:', '    env:\n', '    env:\n      GITHUB_TOKEN: ${{ github.token }}\n'],
  ])('ci.yml: "%s ..." is broken, after "%s", by %j changed to %j', (rule, after, from, to) => {
    const found = faults(change(CI, after, from, to), GENERATED);
    expect(found.filter((f) => f.startsWith(rule))).toHaveLength(1);
  });

  it.each([
    ['every action', ACTIONS.node, 'actions/setup-node@v4'],
    ['the hourly gate', `[ -n "$${HOSTED}" ]`, '[ true ]'],
    ['the hourly keys', `          ${KEYS}: ${secret(KEYS)}\n`, ''],
    [
      'the hourly keys',
      '        run: pnpm install --frozen-lockfile\n',
      `        run: pnpm install --frozen-lockfile\n        env:\n          ${KEYS}: ${secret(KEYS)}\n`,
    ],
    ['the hourly keys', '    steps:\n', `    env:\n      ${KEYS}: ${secret(KEYS)}\n    steps:\n`],
    ['the hourly run', "    if: github.ref == 'refs/heads/main'\n", ''],
    ['the hourly run', 'group: generated-migrations', 'group: release-${{ github.ref }}'],
    ['no job of any', '    timeout-minutes', '    name: verify\n    timeout-minutes'],
    ['no job of any', '  generated:\n', '  verify:\n    steps:\n      - run: a\n  generated:\n'],
    ['no job of any', '  generated:\n', '  e2e:\n    steps:\n      - run: a\n  generated:\n'],
  ])('generated-migrations.yml: "%s ..." is broken by %j changed to %j', (rule, from, to) => {
    const found = faults(CI, change(GENERATED, 'on:', from, to));
    expect(found.filter((f) => f.startsWith(rule))).toHaveLength(1);
  });

  it('refuse a gate that runs before the migration', () => {
    const [all, gate] = ['pnpm standby:migrate --all', 'pnpm db:versions --gate'];
    const swapped = change(change(CI, 'migrate:', gate, 'SWAP'), 'migrate:', all, gate);
    expect(faults(change(swapped, 'migrate:', 'SWAP', all), GENERATED)).toEqual([
      'not the reviewed ci.yml',
      'migrate runs over every database, the standbys first, and then the gate',
    ]);
  });

  const ON_MAIN = "    if: github.ref == 'refs/heads/main'\n";
  const PLACE = '    environment: finder-import\n';
  const REPORT = `if: always() && ${GATED.if}`;
  it.each([
    ['every action', 'jobs:', ACTIONS.node, 'actions/setup-node@v4'],
    ['every action', 'jobs:', ACTIONS.checkout, ACTIONS.checkout.slice(0, -1)],
    ['no job of any', 'jobs:', PLACE, `${PLACE}    name: verify\n`],
    ['no job of any', 'jobs:', PLACE, `${PLACE}    name: e2e\n`],
    ['no job of any', 'jobs:', '  import:\n', '  verify:\n    steps:\n      - run: a\n  import:\n'],
    ['no job of any', 'jobs:', '  import:\n', '  e2e:\n    steps:\n      - run: a\n  import:\n'],
    ['the import starts', 'on:', '  schedule:\n', '  push:\n  schedule:\n'],
    ['the import starts', 'on:', '  schedule:\n', '  pull_request_target:\n  schedule:\n'],
    ['the import is on main', 'jobs:', ON_MAIN, ''],
    ['the import is on main', 'jobs:', ON_MAIN, ON_MAIN.replace('if: ', 'if: always() || ')],
    ['the import is on main', 'jobs:', PLACE, ''],
    ['the import is on main', 'jobs:', PLACE, '    environment: production\n'],
    [
      'the import is on main',
      'jobs:',
      '  import:\n',
      '  b:\n    steps:\n      - run: a\n  import:\n',
    ],
    ['the import may only', 'permissions:', 'contents: read', 'contents: write'],
    ['the import may only', 'permissions:', 'contents: read', 'contents: read\n  id-token: write'],
    ['the import may only', 'on:', 'permissions:\n  contents: read\n', ''],
    ['the import may only', 'jobs:', PLACE, `${PLACE}    permissions: write-all\n`],
    [
      'the import reads',
      'jobs:',
      PLACE,
      `${PLACE}    env:\n      A: ${secret('FINDER_S3_BUCKET')}\n`,
    ],
    ['the import reads', 'jobs:', PLACE, `${PLACE}    secrets: inherit\n`],
    ['the import reads', 'Import or clean', 'APP_ENV: production', `A: ${secret(HOSTED)}`],
    ['the import reads', 'Import or clean', 'production', '${{ toJSON(secrets) }}'],
    ['the import reads', 'Import or clean', 'production', "${{ secrets['FINDER_S3_REGION'] }}"],
    [
      'the import reads',
      'Import or clean',
      `DATABASE_URL: ${secret('FINDER_IMPORT_DATABASE_URL')}`,
      `DATABASE_URL: ${secret(HOSTED)}`,
    ],
    [
      'the import reads',
      'Install packages',
      '--frozen-lockfile\n',
      `--frozen-lockfile\n        env:\n          A: ${secret('FINDER_S3_BUCKET')}\n`,
    ],
    ['the import reads', 'uses: actions/setup-node', 'cache: pnpm', `token: ${secret('A')}`],
    ['the import reads', 'jobs:', 'name: Install packages', `name: ${secret('A')}`],
    ['the import has no', 'Import or clean', '"$RELEASE"', '"${{ inputs.release }}"'],
    [
      'the import has no',
      'Import or clean',
      '"$COUNTRIES"',
      '"${{ github.event.inputs.countries }}"',
    ],
    ['the import has no', 'Check the secrets', '$name is', '${{ github.ref }} is'],
    [
      'the import has no',
      'jobs:',
      `${ACTIONS.checkout}\n`,
      `${ACTIONS.checkout}\n        with:\n          ref: \${{ inputs.release }}\n`,
    ],
    ['the import looks', 'jobs:', 'id: gate', 'id: first'],
    ['the import looks', 'jobs:', ' FINDER_IMPORT_DATABASE_URL; do', '; do'],
    ['the import looks', 'Install packages', `        ${`if: ${GATED.if}`}\n`, ''],
    ['the import looks', 'Import or clean', `if: ${GATED.if}`, 'if: always()'],
    ['the import looks', 'Put the report', REPORT, 'if: always()'],
    ['the import runs one', 'on:', 'group: finder-catalogue', 'group: generated-migrations'],
    ['the import runs one', 'on:', 'group: finder-catalogue', 'group: release-${{ github.ref }}'],
    ['the import runs one', 'on:', 'cancel-in-progress: false', 'cancel-in-progress: true'],
    [
      'the import runs one',
      'on:',
      'concurrency:\n  group: finder-catalogue\n  cancel-in-progress: false\n',
      '',
    ],
  ])('finder-catalogue.yml: "%s ..." is broken, after "%s", by %j changed to %j', (...row) => {
    const [rule, after, from, to] = row;
    const found = faults(CI, GENERATED, change(FINDER, after, from, to));
    expect(found.filter((f) => f.startsWith(rule))).toHaveLength(1);
  });

  const SLOW_JOB = '    runs-on';
  it.each([
    ['every action', ACTIONS.node, 'actions/setup-node@v4'],
    ['no job of any', '  slow:\n', '  verify:\n    steps:\n      - run: a\n  slow:\n'],
    ['no job of any', SLOW_JOB, '    name: e2e\n    runs-on'],
    ['the slow tests start', '  workflow_dispatch:\n', '  workflow_dispatch:\n  push:\n'],
    ['the slow tests start', '  workflow_dispatch:\n', ''],
    ['the slow tests may', 'contents: read', 'contents: write'],
    ['the slow tests may', SLOW_JOB, '    permissions: write-all\n    runs-on'],
    ['the slow tests may', SLOW_JOB, '    environment: finder-import\n    runs-on'],
    ['the slow tests may', 'PGPASSWORD: postgres', `PGPASSWORD: ${secret('A')}`],
    ['the slow tests may', 'PGPASSWORD: postgres', 'PGPASSWORD: ${{ github.token }}'],
    ['the slow tests may', 'PGPASSWORD: postgres', 'PGPASSWORD: ${{ SECRETS.A }}'],
    ['the slow tests run in', '[unnamed, suites]', '[suites]'],
    ['the slow tests run in', '${{ matrix.part }}', 'suites'],
    ['the slow tests run in', SLOW_JOB, '    continue-on-error: true\n    runs-on'],
    ['the slow tests run in', SLOW_JOB, '    if: false\n    runs-on'],
    ['the slow tests run one', 'group: slow-tests', 'group: release-${{ github.ref }}'],
    ['the slow tests run one', 'group: slow-tests', 'group: generated-migrations'],
    ['the slow tests run one', 'cancel-in-progress: false', 'cancel-in-progress: true'],
    ['the slow tests run one', 'timeout-minutes: 60', 'timeout-minutes: 360'],
    ['the slow tests run one', '    timeout-minutes: 60\n', ''],
  ])('slow-tests.yml: "%s ..." is broken by %j changed to %j', (rule, from, to) => {
    const found = faults(CI, GENERATED, FINDER, change(SLOW, 'on:', from, to));
    expect(found.filter((f) => f.startsWith(rule))).toHaveLength(1);
  });

  // The command of the gate, run as GitHub runs it (`bash -e`), for every result a job can have.
  it('let the step of verify pass only when every part is a success', () => {
    const command = String(jobsOf(parse(CI)).verify?.steps[0]?.run);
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

  it.each([
    [{}, 0, true],
    [{ OVERTAKEN: 'true', MIGRATED: 'false' }, 0, false],
    [{ MIGRATED: '' }, 1, false],
    [{ MIGRATED: 'false' }, 1, false],
    [{ VERCEL_TOKEN: '', MIGRATED: '' }, 0, false],
  ])('let the first step of deploy answer %o with exit code %i and run %s', (env, code, run) => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-gate-'));
    roots.push(dir);
    const command = String(jobsOf(parse(CI)).deploy?.steps[0]?.run).replace(/^\|\n/, '');
    const { status } = spawnSync('bash', ['-e', '-c', command], {
      env: {
        PATH: process.env.PATH,
        GITHUB_OUTPUT: join(dir, 'out'),
        VERCEL_TOKEN: 'x',
        VERCEL_ORG_ID: 'x',
        VERCEL_CLIENT_PROJECT_ID: 'x',
        VERCEL_ADMIN_PROJECT_ID: 'x',
        MIGRATED: 'true',
        OVERTAKEN: 'false',
        ...env,
      },
    });
    expect(status).toBe(code);
    expect(readdirSync(dir)).toEqual(run ? ['out'] : []);
  });

  it.each(['Install the system packages of Chromium', 'Install Chromium for Playwright'])(
    'cut a hanging try of "%s", make it again, and fail after three',
    (name) => {
      const bin = mkdtempSync(join(tmpdir(), 'ci-tries-'));
      roots.push(bin);
      mkdirSync(join(bin, 'node_modules/.bin'), { recursive: true });
      // Hangs until try number $GOOD, which passes. `sudo` only runs its command.
      const tool = '#!/bin/sh\necho x >> tries\n[ "$(wc -l < tries)" -ge "$GOOD" ] || sleep 30\n';
      for (const file of ['pnpm', 'node_modules/.bin/playwright'])
        writeFileSync(join(bin, file), tool, { mode: 0o755 });
      writeFileSync(join(bin, 'sudo'), '#!/bin/sh\nexec "$@"\n', { mode: 0o755 });
      const found = jobsOf(parse(CI)).browser?.steps.find((s) => s.name === name);
      const command = String(found?.run).replace(/^\|\n/, '').replace(' 240 ', ' 0.3 ');
      for (const [good, status, tries] of [
        [1, 0, 1],
        [3, 0, 3],
        [4, 1, 3],
      ]) {
        rmSync(join(bin, 'tries'), { force: true });
        const r = spawnSync('bash', ['-e', '-c', command], {
          cwd: bin,
          env: { PATH: `${bin}:${process.env.PATH}`, GOOD: String(good) },
          encoding: 'utf8',
        });
        expect(r.status, `good at try ${good}`).toBe(status);
        expect(readFileSync(join(bin, 'tries'), 'utf8')).toBe('x\n'.repeat(Number(tries)));
        expect(r.stdout.includes('::error::')).toBe(status === 1);
      }
    },
  );

  it('let the step of e2e pass only when all three browser suites are a success', () => {
    const command = String(jobsOf(parse(CI)).e2e?.steps[0]?.run);
    const results = ['success', 'failure', 'cancelled', 'skipped', ''];
    for (const BROWSER of results) {
      for (const SECOND_FACTOR of results) {
        for (const PORTAL of results) {
          const { status } = spawnSync('bash', ['-e', '-c', command], {
            env: { PATH: process.env.PATH, BROWSER, SECOND_FACTOR, PORTAL },
          });
          const given = `browser ${BROWSER}, second-factor ${SECOND_FACTOR}, portal ${PORTAL}`;
          expect(status === 0, given).toBe(
            [BROWSER, SECOND_FACTOR, PORTAL].every((result) => result === 'success'),
          );
        }
      }
    }
  });
});
