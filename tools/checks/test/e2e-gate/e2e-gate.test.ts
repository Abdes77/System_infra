// Tests of the e2e-gate check (docs/design/part-00.md, "Q0.4 and Q0.8"): the browser suite stays
// whole. Every case builds a temporary root with a clean suite, makes one change and reads the
// errors of `checkGate` (the command, `node tools/checks/e2e-gate.mjs`, is run once at the end).
// The words the check looks for are put together from pieces so that no other check, and no
// test of "the fast gate starts no browser", takes this file for a browser test.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const checkFile = join(repo, 'tools', 'checks', 'e2e-gate.mjs');

type Gate = {
  checkGate: (o: { root: string }) => string[];
  checkGateReviewed: (o: { root: string }) => string[];
};
const load = async (): Promise<Gate> =>
  (await import(pathToFileURL(checkFile).href)) as unknown as Gate;

const PW = `@${'play'}wright/test`;
const AXE = `@axe-core/${'play'}wright`;
const RUN = `${'play'}wright test`;
const HOWTO = '(docs/HOWTO.md, "Skip or exclude a browser test")';
const ALLOW = 'tools/e2e-gate-allow.json';
const REVIEW = 'autobuild/reports/X01S01.review.md';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function put(root: string, rel: string, text: string): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
}

const config = (
  extra = '',
  retries = '0',
  ignore = "['pwa/**', 'perf/**', 'second-factor/**', 'portal/**']",
) =>
  `export default {\n  testDir: 'e2e',\n  testIgnore: ${ignore},\n  retries: ${retries},\n${extra}};\n`;
const plainConfig = (retries = '0') =>
  `export default {\n  testDir: 'e2e/x',\n  retries: ${retries},\n};\n`;
const spec = (body: string) => `import { test } from '${PW}';\n\n${body}\n`;
const CLEAN = spec("test('the page opens', async ({ page }) => {\n  await page.goto('/');\n});");

/** A temporary root holding a clean suite; `files` replaces or adds files by relative path. */
function suite(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'e2e-gate-'));
  roots.push(root);
  put(root, 'playwright.config.ts', config());
  put(root, 'playwright.pwa.config.ts', plainConfig());
  put(root, 'playwright.perf.config.ts', plainConfig());
  put(root, 'playwright.second-factor.config.ts', plainConfig());
  put(root, 'playwright.portal.config.ts', plainConfig());
  put(root, 'package.json', JSON.stringify({ scripts: { 'test:e2e': `${RUN} --trace off` } }));
  put(root, 'e2e/a.spec.ts', CLEAN);
  put(root, 'e2e/helpers.ts', 'export const x = 1;\n');
  for (const [rel, text] of Object.entries(files)) put(root, rel, text);
  return root;
}

const allow = (entries: unknown[]) => JSON.stringify(entries, null, 2);
const entry = (over: Record<string, unknown> = {}) => ({
  file: 'e2e/a.spec.ts',
  test: 'the page opens',
  form: 'skip',
  reason: 'The page needs a feature that is off in this build.',
  review: REVIEW,
  ...over,
});
const SKIPPED = spec("test.skip('the page opens', async () => {});");

/** The errors of a root, each of which must end with the pointer to the how-to. */
async function errorsOf(root: string): Promise<string[]> {
  const errors = (await load()).checkGate({ root });
  for (const e of errors) expect(e.endsWith(HOWTO)).toBe(true);
  return errors;
}

describe('e2e-gate: a clean suite', () => {
  it('passes', async () => {
    expect(await errorsOf(suite())).toEqual([]);
  });
});

describe('e2e-gate: forms under e2e/', () => {
  const cases: [string, string, string, string][] = [
    ['describe.only', 'e2e/a.spec.ts', spec("describe.only('group', () => {});"), 'only'],
    ['test.describe.skip', 'e2e/a.spec.ts', spec("test.describe.skip('group', () => {});"), 'skip'],
    ['test.fixme', 'e2e/a.spec.ts', spec("test.fixme('the page opens', async () => {});"), 'fixme'],
    ['test.fail(', 'e2e/a.spec.ts', spec("test.fail(true, 'known');"), 'fail'],
    [
      'testInfo.skip(',
      'e2e/a.spec.ts',
      spec("test('x', async ({}, testInfo) => {\n  testInfo.skip(true, 'later');\n});"),
      'skip',
    ],
    [
      'test.info().skip(',
      'e2e/a.spec.ts',
      spec("test('x', async () => {\n  test.info().skip(true);\n});"),
      'skip',
    ],
    [
      'retries inside e2e/',
      'e2e/helpers.ts',
      'export const options = { retries: 2 };\n',
      'retries',
    ],
    [
      'test.describe.configure({ retries: 2 })',
      'e2e/a.spec.ts',
      spec('test.describe.configure({ retries: 2 });'),
      'retries',
    ],
  ];
  for (const [name, file, text, form] of cases) {
    it(`refuses ${name}, with file and line`, async () => {
      const errors = await errorsOf(suite({ [file]: text }));
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.startsWith(`${file}:`) && e.includes(`[${form}]`))).toBe(true);
      expect(errors.every((e) => /^[^:]+:\d+: /.test(e))).toBe(true);
    });
  }

  it('refuses .options( in a file that imports the axe package', async () => {
    const text = `import AxeBuilder from '${AXE}';\nimport { test } from '${PW}';\n\ntest('x', async ({ page }) => {\n  await new AxeBuilder({ page }).options({}).analyze();\n});\n`;
    const errors = await errorsOf(suite({ 'e2e/a11y/a.spec.ts': text }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^e2e\/a11y\/a\.spec\.ts:5: .*\[axe\]/);
  });

  it('refuses every axe narrowing form', async () => {
    for (const call of ['exclude', 'include', 'disableRules', 'withRules', 'withTags']) {
      const text = `import AxeBuilder from '${AXE}';\nnew AxeBuilder({ page }).${call}('a');\n`;
      const errors = await errorsOf(suite({ 'e2e/a.spec.ts': text }));
      expect(errors.some((e) => e.includes('[axe]'))).toBe(true);
    }
  });

  it('leaves .exclude( alone in a file that does not import the axe package', async () => {
    expect(
      await errorsOf(
        suite({
          'e2e/helpers.ts': 'export const f = (a: string[]) => a.filter((x) => !x.exclude(1));\n',
        }),
      ),
    ).toEqual([]);
  });
});

describe('e2e-gate: the configurations', () => {
  it('refuses retries: 1 in the pwa configuration', async () => {
    const errors = await errorsOf(suite({ 'playwright.pwa.config.ts': plainConfig('1') }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^playwright\.pwa\.config\.ts:3: /);
  });

  it('refuses retries: 1 in the perf configuration', async () => {
    const errors = await errorsOf(suite({ 'playwright.perf.config.ts': plainConfig('1') }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^playwright\.perf\.config\.ts:3: /);
  });

  it('refuses retries: 1 in the second-factor configuration', async () => {
    const errors = await errorsOf(
      suite({ 'playwright.second-factor.config.ts': plainConfig('1') }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^playwright\.second-factor\.config\.ts:3: /);
  });

  it('refuses retries: 1 in the portal configuration', async () => {
    const errors = await errorsOf(suite({ 'playwright.portal.config.ts': plainConfig('1') }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^playwright\.portal\.config\.ts:3: /);
  });

  it('refuses a configuration without retries', async () => {
    const errors = await errorsOf(
      suite({
        'playwright.perf.config.ts': "export default { testDir: 'e2e/perf' };\n",
      }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('"retries" is missing');
  });

  it('refuses a testIgnore that also ignores a11y/**', async () => {
    const errors = await errorsOf(
      suite({
        'playwright.config.ts': config(
          '',
          '0',
          "['pwa/**', 'perf/**', 'second-factor/**', 'portal/**', 'a11y/**']",
        ),
      }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^playwright\.config\.ts:3: testIgnore must be exactly/);
  });

  it('refuses a testIgnore that leaves the second-factor suite in', async () => {
    const errors = await errorsOf(
      suite({ 'playwright.config.ts': config('', '0', "['pwa/**', 'perf/**', 'portal/**']") }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^playwright\.config\.ts:3: testIgnore must be exactly/);
  });

  it('refuses a testIgnore that leaves the portal suite in', async () => {
    const errors = await errorsOf(
      suite({
        'playwright.config.ts': config('', '0', "['pwa/**', 'perf/**', 'second-factor/**']"),
      }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^playwright\.config\.ts:3: testIgnore must be exactly/);
  });

  it('refuses a testIgnore that is missing from playwright.config.ts', async () => {
    const errors = await errorsOf(
      suite({
        'playwright.config.ts': "export default { testDir: 'e2e', retries: 0 };\n",
      }),
    );
    expect(errors.some((e) => e.includes('testIgnore must be exactly'))).toBe(true);
  });

  for (const key of ['grep', 'grepInvert']) {
    it(`refuses ${key} in a configuration`, async () => {
      const errors = await errorsOf(
        suite({ 'playwright.config.ts': config(`  ${key}: /smoke/,\n`) }),
      );
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatch(new RegExp(`^playwright\\.config\\.ts:\\d+: "${key}"`));
    });
  }

  it('refuses a missing playwright.config.ts', async () => {
    const root = suite();
    rmSync(join(root, 'playwright.config.ts'));
    const errors = await errorsOf(root);
    expect(errors).toEqual([`playwright.config.ts: the file is missing ${HOWTO}`]);
  });

  it('refuses a project retries and a shorthand retries next to retries: 0', async () => {
    const project = await errorsOf(
      suite({
        'playwright.pwa.config.ts': plainConfig('0').replace(
          '};',
          '  projects: [{ retries: 2 }],\n};',
        ),
      }),
    );
    expect(project).toHaveLength(1);
    expect(project[0]).toMatch(/^playwright\.pwa\.config\.ts:4: "retries: 2" must be 0/);
    const shorthand = await errorsOf(
      suite({
        'playwright.perf.config.ts': `const retries = 2;\n${plainConfig('0').replace('};', '  projects: [{ retries }],\n};')}`,
      }),
    );
    expect(
      shorthand.some((e) => /^playwright\.perf\.config\.ts:1: "retries" must be 0/.test(e)),
    ).toBe(true);
    expect(
      shorthand.some((e) => /^playwright\.perf\.config\.ts:5: "retries" must be 0/.test(e)),
    ).toBe(true);
  });

  it('refuses grep given as a shorthand key', async () => {
    const errors = await errorsOf(
      suite({
        'playwright.config.ts': `const grep = /smoke/;\n${config('  grep,\n')}`,
      }),
    );
    expect(errors.some((e) => /^playwright\.config\.ts:6: "grep"/.test(e))).toBe(true);
  });

  it('refuses a project testIgnore that hides a11y/**', async () => {
    const errors = await errorsOf(
      suite({
        'playwright.config.ts': config("  projects: [{ name: 'c', testIgnore: ['a11y/**'] }],\n"),
      }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^playwright\.config\.ts:5: testIgnore must be exactly/);
  });

  it('ignores a comment that names retries in a configuration', async () => {
    expect(
      await errorsOf(
        suite({
          'playwright.config.ts': config('  // retries: 3 would hide a flaky test\n'),
        }),
      ),
    ).toEqual([]);
  });
});

describe('e2e-gate: the scripts of package.json', () => {
  const script = (command: string) =>
    JSON.stringify({ scripts: { 'test:e2e': `${RUN} --trace off`, 'test:x': command } }, null, 2);
  const flags: [string, string][] = [
    ['--retries=1', '--retries=1'],
    ['--retries 1', '--retries'],
    ['--grep', '--grep'],
    ['--grep-invert', '--grep-invert'],
    ['-g', '-g'],
    ['--last-failed', '--last-failed'],
    ['--shard=1/3', '--shard=1/3'],
  ];
  for (const [flag, shown] of flags) {
    it(`refuses ${flag} in a script that runs the suite`, async () => {
      const errors = await errorsOf(
        suite({ 'package.json': script(`${RUN} e2e/a11y ${flag} smoke`) }),
      );
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatch(/^package\.json:\d+: script "test:x" uses /);
      expect(errors[0]).toContain(`uses ${shown.split('=')[0]} `);
    });
  }

  it('refuses a flag passed on to a script that runs the suite', async () => {
    const pkg = JSON.stringify(
      {
        scripts: {
          'test:e2e': `${RUN} --trace off`,
          'test:smoke': 'pnpm test:e2e --grep @smoke',
          'test:again': 'npm run test:smoke -- --last-failed',
        },
      },
      null,
      2,
    );
    const errors = await errorsOf(suite({ 'package.json': pkg }));
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/^package\.json:4: script "test:smoke" uses --grep /);
    expect(errors[1]).toMatch(/^package\.json:5: script "test:again" uses --last-failed /);
  });

  it('leaves a script that does not run the suite alone', async () => {
    expect(
      await errorsOf(suite({ 'package.json': script('vitest run --retries=1 -g x') })),
    ).toEqual([]);
  });
});

describe('e2e-gate: the allow-list', () => {
  it('lets a recorded skip pass', async () => {
    const root = suite({ 'e2e/a.spec.ts': SKIPPED, [ALLOW]: allow([entry()]) });
    expect(await errorsOf(root)).toEqual([]);
  });

  it('refuses a skip that is not recorded', async () => {
    const errors = await errorsOf(suite({ 'e2e/a.spec.ts': SKIPPED, [ALLOW]: allow([]) }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^e2e\/a\.spec\.ts:3: .*\[skip\]/);
  });

  it('fails when one entry covers two skips', async () => {
    const two = spec(
      "test.skip('the page opens', async () => {});\ntest.skip('the page closes', async () => {});",
    );
    const errors = await errorsOf(suite({ 'e2e/a.spec.ts': two, [ALLOW]: allow([entry()]) }));
    expect(errors).toHaveLength(2);
    expect(errors.every((e) => e.includes('2 found, 1 recorded'))).toBe(true);
    const both = suite({
      'e2e/a.spec.ts': two,
      [ALLOW]: allow([entry(), entry({ test: 'the page closes' })]),
    });
    expect(await errorsOf(both)).toEqual([]);
  });

  it('fails for a stale entry (the file holds no such form)', async () => {
    const errors = await errorsOf(suite({ [ALLOW]: allow([entry()]) }));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('a stale entry');
    expect(errors[0]).toContain('e2e/a.spec.ts');
  });

  it('fails for an entry of the form only, which can never be allowed', async () => {
    const only = spec("test.only('the page opens', async () => {});");
    const errors = await errorsOf(
      suite({
        'e2e/a.spec.ts': only,
        [ALLOW]: allow([entry({ form: 'only' })]),
      }),
    );
    expect(errors.some((e) => e.includes('form "only" can never be allowed'))).toBe(true);
    expect(errors.some((e) => e.startsWith('e2e/a.spec.ts:3: ') && e.includes('[only]'))).toBe(
      true,
    );
  });

  it('fails for an entry of the form retries', async () => {
    const errors = await errorsOf(
      suite({
        'e2e/helpers.ts': 'export const o = { retries: 1 };\n',
        [ALLOW]: allow([entry({ form: 'retries', file: 'e2e/helpers.ts', test: 'o' })]),
      }),
    );
    expect(errors.some((e) => e.includes('form "retries" can never be allowed'))).toBe(true);
    expect(errors.some((e) => e.startsWith('e2e/helpers.ts:1: '))).toBe(true);
  });

  it('fails for a TODO reason and for an empty field', async () => {
    const todo = await errorsOf(
      suite({
        'e2e/a.spec.ts': SKIPPED,
        [ALLOW]: allow([entry({ reason: 'TODO' })]),
      }),
    );
    expect(todo.some((e) => e.includes('"reason" is empty or TODO'))).toBe(true);
    const empty = await errorsOf(
      suite({
        'e2e/a.spec.ts': SKIPPED,
        [ALLOW]: allow([entry({ review: '' })]),
      }),
    );
    expect(empty.some((e) => e.includes('"review" is empty or TODO'))).toBe(true);
  });

  it('fails for a review that is not autobuild/reports/<step id>.review.md', async () => {
    const errors = await errorsOf(
      suite({
        'e2e/a.spec.ts': SKIPPED,
        [ALLOW]: allow([entry({ review: 'docs/notes.md' })]),
      }),
    );
    expect(
      errors.some((e) => e.includes('"review" is not autobuild/reports/<step id>.review.md')),
    ).toBe(true);
  });

  it('fails for a file that does not exist and for a test text that is not in the file', async () => {
    const gone = await errorsOf(suite({ [ALLOW]: allow([entry({ file: 'e2e/gone.spec.ts' })]) }));
    expect(gone.some((e) => e.includes('the file does not exist'))).toBe(true);
    const text = await errorsOf(
      suite({
        'e2e/a.spec.ts': SKIPPED,
        [ALLOW]: allow([entry({ test: 'another test' })]),
      }),
    );
    expect(text.some((e) => e.includes('the test "another test" is not in the file'))).toBe(true);
  });

  it('records an axe exclusion too', async () => {
    const axe = `import AxeBuilder from '${AXE}';\nnew AxeBuilder({ page }).exclude('#map');\n`;
    const root = suite({
      'e2e/a.spec.ts': axe,
      [ALLOW]: allow([entry({ form: 'axe', test: 'exclude' })]),
    });
    expect(await errorsOf(root)).toEqual([]);
  });
});

describe('e2e-gate: --reviewed', () => {
  const run = (root: string) =>
    spawnSync('node', [checkFile, root, '--reviewed'], { encoding: 'utf8' });

  it('passes with no entry', () => {
    expect(run(suite()).status).toBe(0);
  });

  it('fails without the report and names the file', () => {
    const root = suite({ 'e2e/a.spec.ts': SKIPPED, [ALLOW]: allow([entry()]) });
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('e2e-gate check failed');
    expect(r.stderr).toContain(REVIEW);
    expect(r.stderr).toContain('does not exist');
    expect(r.stderr).toContain('e2e/a.spec.ts');
  });

  it('fails for a report that does not name the file', () => {
    const root = suite({
      'e2e/a.spec.ts': SKIPPED,
      [ALLOW]: allow([entry()]),
      [REVIEW]: 'A review of something else.\n',
    });
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('does not name e2e/a.spec.ts');
  });

  it('passes with the report, at its path or in an archive', () => {
    const at = suite({
      'e2e/a.spec.ts': SKIPPED,
      [ALLOW]: allow([entry()]),
      [REVIEW]: 'Reviewed: e2e/a.spec.ts\n',
    });
    expect(run(at).status).toBe(0);
    const archived = suite({
      'e2e/a.spec.ts': SKIPPED,
      [ALLOW]: allow([entry()]),
      'autobuild/archive/T00/reports/X01S01.review.md': 'Reviewed: e2e/a.spec.ts\n',
    });
    expect(run(archived).status).toBe(0);
  });
});

describe('e2e-gate: the command', () => {
  it('passes on the repository and reports a refusal with exit code 1', () => {
    const ok = spawnSync('node', [checkFile], { cwd: repo, encoding: 'utf8' });
    expect(ok.stdout).toMatch(/^e2e-gate ok: /);
    expect(ok.status).toBe(0);
    const bad = spawnSync('node', [checkFile, suite({ 'e2e/a.spec.ts': SKIPPED })], {
      encoding: 'utf8',
    });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('e2e-gate check failed');
  });
});
