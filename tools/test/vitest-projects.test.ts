// Every package's tests run in exactly one Vitest project: the listed server-side packages on the
// node side, every other package (also one added later) and the apps in `browser`. The node side
// is three projects with the same environment and setup: `node-isolated` for the files that need a
// fresh module context (they mock modules, stub env or globals, write process.env, change the
// working directory, fake timers, spy, change module state, add process listeners, read module
// state another file changes, or belong to the isolation, permission and security suites), `node` for the
// rest, which share their worker's modules; `node-fresh` for those of the rest that share only the
// worker and start and end with fresh modules. The browser side is two projects the same way:
// `browser-isolated` for the files that need a page or modules of their own, `browser` for the rest.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import config, {
  ALONE_FILES,
  browserIsolationReasons,
  browserTestFiles,
  FRESH_MODULE_REASONS,
  factsKept,
  globMatches,
  ISOLATION_PATTERNS,
  KEEP_ISOLATED_FILES,
  literalGlob,
  MODULE_STATE_FILES,
  MODULE_STATE_SEAMS,
  nodeIsolationReasons,
  nodeTestFiles,
  nodeUndoneReasons,
  SlowFirstSequencer,
  scanTopLevel,
  startsFresh,
  UNDOABLE_REASONS,
  workersFor,
} from '../../vitest.config.ts';

type Project = {
  test: {
    name: string;
    include: string[];
    exclude: string[];
    environment: string;
    env: Record<string, string>;
    globalSetup?: string[];
    isolate?: boolean;
    maxWorkers?: number;
  };
};
const projects = (config as { test: { projects: Project[] } }).test.projects;
const maxWorkers = (config as { test: { maxWorkers?: number } }).test.maxWorkers;
const project = (name: string) => projects.find((p) => p.test.name === name)?.test;

const known = new Map<string, string[]>();
/** The projects that collect `file`; asked again for the same file by several cases. */
function projectsOf(file: string): string[] {
  const names = known.get(file) ?? matchingProjects(file);
  known.set(file, names);
  return [...names];
}
function matchingProjects(file: string): string[] {
  return projects
    .filter(
      ({ test }) =>
        test.include.some((g) => globMatches(file, g)) &&
        !test.exclude.some((g) => globMatches(file, g)),
    )
    .map(({ test }) => test.name);
}

const nodeSide =
  /^(db|jobs|records|permissions|config|api-contract.*|server.*|egress|knowledge|script-.*)$/;

describe('vitest projects', () => {
  const names = [
    ...readdirSync('packages', { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name),
    'zz-added-later',
  ];
  for (const name of names) {
    it(`runs packages/${name} tests in one project`, () => {
      // packages/permissions/test is the permission suite: the isolated node project.
      const node = name === 'permissions' ? 'node-isolated' : 'node';
      expect(projectsOf(`packages/${name}/test/a.test.ts`)).toEqual([
        nodeSide.test(name) ? node : 'browser',
      ]);
      expect(projectsOf(`packages/${name}/src/a.test.ts`)).toEqual([
        nodeSide.test(name) ? 'node' : 'browser',
      ]);
    });
  }

  it('runs the workers of `workersFor`, under `pnpm test:split` too', () => {
    // This file runs in `pnpm test` (ERP_TEST_ENV unset) and in `pnpm test:split`
    // (ERP_TEST_ENV=split), so the case pins the worker count of both runs (TVSP close).
    expect(maxWorkers).toBe(workersFor(availableParallelism()));
    expect(project('node-alone')?.maxWorkers).toBe(1);
  });

  it('leaves half of the CPUs to PostgreSQL on GitHub: one worker on up to three CPUs, two on four', () => {
    expect([1, 2, 3, 4, 8].map((cpus) => workersFor(cpus, true))).toEqual([1, 1, 1, 2, 4]);
  });

  it("leaves one CPU to PostgreSQL on a session's machine: three workers on four CPUs", () => {
    expect([1, 2, 3, 4, 8].map((cpus) => workersFor(cpus, false))).toEqual([1, 1, 2, 3, 7]);
    // `CI` alone is not GitHub: the gates of autobuild/ab.mjs set it.
    try {
      vi.stubEnv('CI', 'true');
      vi.stubEnv('GITHUB_ACTIONS', '');
      expect(workersFor(4)).toBe(3);
      vi.stubEnv('GITHUB_ACTIONS', 'true');
      expect(workersFor(4)).toBe(2);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('runs tools tests in node and app tests in browser', () => {
    expect(projectsOf('tools/test/a.test.ts')).toEqual(['node']);
    expect(projectsOf('apps/client/src/a.test.tsx')).toEqual(['browser']);
  });
});

describe('the node side: shared and isolated files', () => {
  const files = nodeTestFiles();

  it('finds the node test files, without the slow ones and the standby ones', () => {
    expect(files.length).toBeGreaterThan(500);
    expect(files).toContain('tools/test/vitest-projects.test.ts');
    expect(files.some((f) => f.endsWith('.slow.test.ts'))).toBe(false);
    expect(files.some((f) => f.endsWith('.replica.test.ts'))).toBe(false);
  });

  it('runs every node test file in exactly one node project: isolated exactly when it needs it', () => {
    const wrong: { file: string; projects: string[]; reasons: string[] }[] = [];
    for (const file of files) {
      const reasons = nodeIsolationReasons(file);
      const want = [
        file in ALONE_FILES
          ? 'node-alone'
          : reasons.length > 0
            ? 'node-isolated'
            : startsFresh(file)
              ? 'node-fresh'
              : 'node',
      ];
      const got = projectsOf(file);
      if (JSON.stringify(got) !== JSON.stringify(want))
        wrong.push({ file, projects: got, reasons });
    }
    expect(wrong).toEqual([]);
  });

  it('keeps the isolation and permission suites isolated, also a file added there later', () => {
    for (const file of [
      'packages/server/test/isolation/zz-added-later.test.ts',
      'packages/server/test/permissions/zz-added-later.test.ts',
      'packages/permissions/test/zz-added-later.test.ts',
      'packages/permissions/test/matrix/zz-added-later.test.ts',
    ]) {
      expect(projectsOf(file), file).toEqual(['node-isolated']);
    }
    const suites = files.filter((f) =>
      /^(packages\/server\/test\/(isolation|permissions)\/|packages\/permissions\/test\/)/.test(f),
    );
    expect(suites.length).toBeGreaterThan(20);
    for (const file of suites) expect(projectsOf(file), file).toEqual(['node-isolated']);
  });

  it('isolates the files that mock, stub, write process.env or spy, and shares none of them', () => {
    const reasons = new Set(files.flatMap((f) => nodeIsolationReasons(f)));
    for (const why of [
      'mocks modules',
      'stubs env or globals',
      'writes process.env',
      'spies on shared objects',
      'isolation or permission suite',
    ]) {
      expect(reasons, why).toContain(why);
    }
    const shared = files.filter((f) => ['node', 'node-fresh'].includes(projectsOf(f)[0] as string));
    expect(shared.length).toBeGreaterThan(100);
    for (const file of shared) {
      const text = readFileSync(file, 'utf8');
      const shown = Object.entries(ISOLATION_PATTERNS).filter(([, re]) => re.test(text));
      // Reading the hooks takes the longest; most files show no pattern and need none.
      const hooks = shown.length > 0 ? (scanTopLevel(text)?.afterHooks.join('\n') ?? '') : '';
      for (const [why] of shown) {
        // only a reason the file undoes itself (TVSPS05a), with each of its causes undone in a
        // top-level after hook of the file; every other reason never in a shared file
        expect(nodeUndoneReasons(file), `${file}: ${why}`).toContain(why);
        for (const { cause, undo } of UNDOABLE_REASONS[why] ?? []) {
          if (cause.test(text)) expect(undo.test(hooks), `${file}: ${why}, undone`).toBe(true);
        }
      }
    }
  });

  it('the patterns find what they look for', () => {
    const hits = (text: string) =>
      Object.entries(ISOLATION_PATTERNS)
        .filter(([, re]) => re.test(text))
        .map(([why]) => why);
    expect(hits(`vi.mock('../src/x.ts');`)).toEqual(['mocks modules']);
    expect(hits(`vi.doMock('x', () => ({}));`)).toEqual(['mocks modules']);
    expect(hits(`vi.stubEnv('APP_ENV', 'production');`)).toEqual(['stubs env or globals']);
    expect(hits(`vi.stubGlobal('fetch', f);`)).toEqual(['stubs env or globals']);
    expect(hits(`process.env.APP_ENV = 'x';`)).toEqual(['writes process.env']);
    expect(hits(`process.env[name] = value;`)).toEqual(['writes process.env']);
    expect(hits(`delete process.env.APP_ENV;`)).toEqual(['writes process.env']);
    expect(hits(`Object.assign(process.env, env);`)).toEqual(['writes process.env']);
    expect(hits(`process.chdir(dir);`)).toEqual(['changes the working directory']);
    expect(hits(`globalThis.fetch = f;`)).toEqual(['writes a global']);
    expect(hits(`(globalThis as { x?: number }).x = 1;`)).toEqual(['writes a global']);
    expect(hits(`vi.useFakeTimers();`)).toEqual(['fakes timers']);
    expect(hits(`vi.spyOn(console, 'warn');`)).toEqual(['spies on shared objects']);
    for (const call of [
      'registerServerJobs();',
      'resetJobs();',
      'clearStaffRoleCache();',
      'setStepRuntime(null);',
      "setDbRole('client');",
      'setEgressForTests(fake);',
      'setFakeWire(fake);',
      "defineConnector({ key: 'x' });",
      'configureJobs({});',
    ]) {
      expect(hits(call), call).toEqual(['changes module state']);
    }
    expect(
      hits('clearTimeout(t); setTimeout(f, 1); defineConfig({}); s.replaceAll("a", "b");'),
    ).toEqual([]);
    expect(
      hits(`if (process.env.APP_ENV === 'x') read(process.env.A); const f = vi.fn();`),
    ).toEqual([]);
  });

  it('follows local imports: a helper that stubs env isolates the files that use it', () => {
    // packages/server/test/files/support.ts stubs env; its users that do not themselves are
    // isolated through it.
    const users = files.filter((f) => {
      if (!f.startsWith('packages/server/test/files/')) return false;
      const text = readFileSync(f, 'utf8');
      return /from '\.\/support\.ts'/.test(text) && !/vi\.stubEnv/.test(text);
    });
    expect(users.length).toBeGreaterThan(0);
    for (const file of users) {
      // isolated through it, or undoing it in a top-level after hook of its own (TVSPS05a): the
      // helper's reason is found either way
      const hooks = scanTopLevel(readFileSync(file, 'utf8'))?.afterHooks.join('\n') ?? '';
      if (/vi\.unstubAllEnvs\(\)/.test(hooks)) {
        expect(nodeUndoneReasons(file), file).toContain('stubs env or globals');
      } else {
        expect(nodeIsolationReasons(file), file).toContain('stubs env or globals');
      }
    }
  });

  it('isolates the files found to read module state another file changes', () => {
    expect(Object.keys(MODULE_STATE_FILES).length).toBeGreaterThan(0);
    for (const file of Object.keys(MODULE_STATE_FILES)) {
      expect(files, file).toContain(file);
      expect(projectsOf(file), file).toEqual(['node-isolated']);
    }
  });

  it('keeps the files named in KEEP_ISOLATED_FILES isolated, with their reason, though they undo what they change', () => {
    expect(Object.keys(KEEP_ISOLATED_FILES)).toContain(
      'packages/server-admin/test/gate/entry.test.ts',
    );
    for (const [file, why] of Object.entries(KEEP_ISOLATED_FILES)) {
      expect(files, file).toContain(file);
      expect(nodeIsolationReasons(file), file).toContain(why);
      expect(projectsOf(file), file).toEqual(['node-isolated']);
    }
  });

  it('runs the files named in ALONE_FILES in `node-alone`: one worker, isolated, same environment and setup', () => {
    const alone = project('node-alone');
    const shared = project('node');
    expect(Object.keys(ALONE_FILES)).toContain('packages/db/test/contract/sql-isolation.test.ts');
    // TVSP2S03 removed the cost that brought it near its 5 s limit: it runs beside the others again
    expect(projectsOf('packages/records/test/scope-index-review/implies.test.ts')).toEqual([
      'node-fresh',
    ]);
    expect(Object.keys(ALONE_FILES)).toContain('packages/jobs/test/tenant-drain.test.ts');
    for (const file of Object.keys(ALONE_FILES)) {
      expect(files, file).toContain(file);
      expect(projectsOf(file), file).toEqual(['node-alone']);
    }
    // a file next to it stays where it was
    expect(projectsOf('packages/db/test/contract/zz-added-later.test.ts')).toEqual(['node']);
    expect(alone?.maxWorkers).toBe(1);
    expect(alone?.isolate).toBe(true);
    expect(alone?.environment).toBe(shared?.environment);
    expect(alone?.env).toEqual(shared?.env);
    expect(alone?.globalSetup).toEqual(shared?.globalSetup);
  });

  it('gives both node projects the same environment and setup; only `node` shares modules', () => {
    // `node-fresh` shares the worker too, but every file of it has modules of its own
    const shared = project('node');
    const fresh = project('node-fresh');
    expect(fresh?.environment).toBe(shared?.environment);
    expect(fresh?.env).toEqual(shared?.env);
    expect(fresh?.globalSetup).toEqual(shared?.globalSetup);
    expect(fresh?.isolate).toBe(false);
    const isolated = project('node-isolated');
    expect(shared && isolated).toBeTruthy();
    expect(isolated?.environment).toBe(shared?.environment);
    expect(isolated?.env).toEqual(shared?.env);
    expect(isolated?.globalSetup).toEqual(shared?.globalSetup);
    expect(shared?.globalSetup).toEqual(['tools/db/global-setup.mjs']);
    expect(shared?.isolate).toBe(false);
    expect(isolated?.isolate).not.toBe(false);
  });

  it('matches a listed file literally, whatever its characters', () => {
    for (const file of ['a/b(c).test.ts', 'a/b[1].test.ts', 'a/{x}*?.test.ts']) {
      expect(matchesGlob(file, literalGlob(file)), file).toBe(true);
      expect(matchesGlob('a/bc.test.ts', literalGlob(file)), file).toBe(false);
      // the fast path of the project tests gives the same answers
      expect(globMatches(file, literalGlob(file)), file).toBe(true);
      expect(globMatches('a/bc.test.ts', literalGlob(file)), file).toBe(false);
    }
    for (const [file, glob] of [
      ['packages/db/test/a.test.ts', 'packages/db/**/*.test.{ts,tsx}'],
      ['packages/db/test/a.test.ts', 'packages/d[b]/test/a.test.ts'],
      ['packages/db/test/a.test.ts', 'packages/*/test/a.test.ts'],
      ['tools/a.test.ts', 'packages/**'],
      ['a/b[1].test.ts', 'a/b[[]1[]].test.ts'],
      // the plain beginning of a pattern, compared before the pattern is compiled
      ['packages/db-x/test/a.test.ts', 'packages/db/**'],
      ['packages/db', 'packages/db/**'],
      ['packages/server-admin/test/a.test.ts', 'packages/server*/**/*.test.{ts,tsx}'],
      ['packages/server/a.test.ts', 'packages/server*/**/*.test.{ts,tsx}'],
      ['tools/a.test.ts', '{packages,tools}/**'],
      ['tools/a.test.ts', 'packages/../tools/*.test.ts'],
      ['tools/a.test.ts', '**/*.test.ts'],
    ] as const) {
      expect(globMatches(file, glob), `${file} ${glob}`).toBe(matchesGlob(file, glob));
    }
  });
});

describe('the browser side: shared and isolated files', () => {
  const files = browserTestFiles();

  it('runs every browser test file in exactly one browser project: isolated exactly when it needs it', () => {
    expect(files.length).toBeGreaterThan(300);
    expect(files).toContain('packages/tax/test/calc.test.ts');
    const node = new Set(nodeTestFiles());
    expect(files.some((f) => node.has(f))).toBe(false);
    const wrong: { file: string; projects: string[]; reasons: string[] }[] = [];
    for (const file of files) {
      const reasons = browserIsolationReasons(file);
      const got = projectsOf(file);
      const want = [reasons.length > 0 ? 'browser-isolated' : 'browser'];
      if (JSON.stringify(got) !== JSON.stringify(want))
        wrong.push({ file, projects: got, reasons });
    }
    expect(wrong).toEqual([]);
  });

  it('collects every test file of the repository on one side, but for the slow and the pending ones', () => {
    const sides = [...nodeTestFiles(), ...files];
    expect(new Set(sides).size).toBe(sides.length);
    for (const file of sides) expect(projectsOf(file), file).toHaveLength(1);
  });

  it('gives both browser projects the same environment, and no database setup; only `browser` shares', () => {
    const shared = project('browser');
    const isolated = project('browser-isolated');
    expect(shared?.environment).toBe('happy-dom');
    expect(isolated?.environment).toBe('happy-dom');
    expect(isolated?.env).toEqual(shared?.env);
    expect(shared?.globalSetup).toBeUndefined();
    expect(isolated?.globalSetup).toBeUndefined();
    expect(shared?.isolate).toBe(false);
    expect(isolated?.isolate).not.toBe(false);
  });

  it('gives a file that renders, uses the page, mocks or writes a global a page of its own', () => {
    const reasons = new Set(files.flatMap((f) => browserIsolationReasons(f)));
    for (const why of ['uses the page', 'mocks modules', 'writes a global']) {
      expect(reasons, why).toContain(why);
    }
    for (const file of files.filter((f) => projectsOf(f)[0] === 'browser')) {
      const text = readFileSync(file, 'utf8');
      expect(/\bvi\s*\.\s*mock\b/.test(text), file).toBe(false);
      // A file that asks for the environment `node` has no page: there the names of the page's
      // libraries can only be text it checks (packages/site/test/imports.test.ts).
      if (/@vitest-environment\s+node\b/.test(text)) continue;
      expect(/@testing-library|react-dom\/client/.test(text), file).toBe(false);
    }
  });
});

describe('a file that undoes what it changes', () => {
  // Fixture files in a scratch folder under the root (as test files and helpers are found).
  const dir = mkdtempSync(join('.tmp', 'undo-'));
  mkdirSync(dir, { recursive: true });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name: string, text: string) => {
    writeFileSync(join(dir, name), text);
    return join(dir, name);
  };
  const head = "import { afterAll, afterEach, describe, it, vi } from 'vitest';\n";

  it('reads the top level of a file: after hooks, comments, strings, templates and regular expressions', () => {
    const text = [
      head,
      "const a = '}{(';",
      'const b = "})]";',
      ['const c = `x $', '{`$', '{"}"}`} {`;'].join(''),
      'const d = /[/}]\\/{/g.test(a) ? 1 / 2 : 0;',
      '// afterAll(() => vi.unstubAllEnvs()) {',
      '/* afterEach(() => { */',
      'afterEach(() => vi.unstubAllEnvs());',
      "describe('x', () => {",
      '  afterAll(() => vi.restoreAllMocks());',
      "  it('y', () => vi.stubEnv('A', '}'));",
      '});',
      'afterAll(async () => { await Promise.resolve(c); vi.useRealTimers(); });',
      'export const e = { a, b, d };',
    ].join('\n');
    const scan = scanTopLevel(text);
    expect(scan).not.toBeNull();
    expect(scan?.afterHooks.map((h) => h.replace(/\s+/g, ' '))).toEqual([
      'afterEach(() => vi.unstubAllEnvs())',
      'afterAll(async () => { await Promise.resolve(c); vi.useRealTimers(); })',
    ]);
    // the stub inside the describe is not at the top level
    expect(scan?.depth[text.indexOf("vi.stubEnv('A'")]).toBeGreaterThan(0);
    expect(scan?.depth[text.indexOf('export const e')]).toBe(0);
    // text that does not end balanced is not read
    expect(scanTopLevel(`${head}describe('x', () => {`)).toBeNull();
    expect(scanTopLevel("const s = 'open;\n")).toBeNull();
  });

  it('shares a file only when a top-level after hook of the file undoes every cause', () => {
    const reasonsOf = (name: string, text: string) => nodeIsolationReasons(file(name, text));
    const stub = "describe('x', () => { it('y', () => { vi.stubEnv('A', '1'); }); });\n";
    // undone at the top level: shared, and the reason is named as undone
    const undone = file('env-undone.ts', `${head}afterAll(() => vi.unstubAllEnvs());\n${stub}`);
    expect(nodeIsolationReasons(undone)).toEqual([]);
    expect(nodeUndoneReasons(undone)).toEqual(['stubs env or globals']);
    expect(
      reasonsOf('env-each.ts', `${head}afterEach(() => {\n  vi.unstubAllEnvs();\n});\n${stub}`),
    ).toEqual([]);
    // not undone, undone only inside a describe, in a comment or a string, or by another call
    expect(reasonsOf('env-kept.ts', `${head}${stub}`)).toEqual(['stubs env or globals']);
    expect(
      reasonsOf(
        'env-nested.ts',
        `${head}describe('x', () => { afterEach(() => vi.unstubAllEnvs()); it('y', () => { vi.stubEnv('A', '1'); }); });\n`,
      ),
    ).toEqual(['stubs env or globals']);
    expect(
      reasonsOf(
        'env-comment.ts',
        `${head}afterAll(() => {\n  // vi.unstubAllEnvs();\n});\n${stub}`,
      ),
    ).toEqual(['stubs env or globals']);
    expect(
      reasonsOf('env-string.ts', `${head}afterAll(() => { void 'vi.unstubAllEnvs()'; });\n${stub}`),
    ).toEqual(['stubs env or globals']);
    expect(
      reasonsOf(
        'global-wrong.ts',
        `${head}afterAll(() => vi.unstubAllEnvs());\nit('y', () => { vi.stubEnv('A', '1'); vi.stubGlobal('fetch', null); });\n`,
      ),
    ).toEqual(['stubs env or globals']);
    expect(
      reasonsOf(
        'global-both.ts',
        `${head}afterAll(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });\nit('y', () => { vi.stubEnv('A', '1'); vi.stubGlobal('fetch', null); });\n`,
      ),
    ).toEqual([]);
    // spies and fake timers, each with its own undo
    const spy = "it('y', () => { vi.spyOn(console, 'warn'); });\n";
    expect(
      reasonsOf('spy-undone.ts', `${head}afterAll(() => vi.restoreAllMocks());\n${spy}`),
    ).toEqual([]);
    expect(reasonsOf('spy-kept.ts', `${head}afterAll(() => vi.unstubAllEnvs());\n${spy}`)).toEqual([
      'spies on shared objects',
    ]);
    const timers = "it('y', () => { vi.useFakeTimers(); });\n";
    expect(
      reasonsOf('timers-undone.ts', `${head}afterEach(() => vi.useRealTimers());\n${timers}`),
    ).toEqual([]);
    expect(reasonsOf('timers-kept.ts', `${head}${timers}`)).toEqual(['fakes timers']);
    // what cannot be undone this way keeps the file isolated
    expect(
      reasonsOf(
        'mock-and-env.ts',
        `${head}vi.mock('./x.ts');\nafterAll(() => vi.unstubAllEnvs());\n${stub}`,
      ),
    ).toEqual(['mocks modules']);
    expect(
      reasonsOf(
        'env-write.ts',
        `${head}afterAll(() => vi.unstubAllEnvs());\nprocess.env.A = '1';\n`,
      ),
    ).toEqual(['writes process.env']);
  });

  it('counts a helper’s cause undone only by the test file, and never one at the helper’s top level', () => {
    file(
      'helper-fn.ts',
      "import { vi } from 'vitest';\nexport function use(): void {\n  vi.stubEnv('A', '1');\n}\n",
    );
    file(
      'helper-top.ts',
      "import { vi } from 'vitest';\nvi.stubEnv('A', '1');\nexport const x = 1;\n",
    );
    file(
      'helper-undoes.ts',
      "import { afterAll, vi } from 'vitest';\nafterAll(() => vi.unstubAllEnvs());\nexport function use(): void {\n  vi.stubEnv('A', '1');\n}\n",
    );
    const user = (name: string, helper: string, undo: boolean) =>
      nodeIsolationReasons(
        file(
          name,
          `${head}import { use } from './${helper}';\n${undo ? 'afterAll(() => vi.unstubAllEnvs());\n' : ''}it('y', () => { use(); });\n`,
        ),
      );
    expect(user('uses-fn.ts', 'helper-fn.ts', true)).toEqual([]);
    expect(user('uses-fn-kept.ts', 'helper-fn.ts', false)).toEqual(['stubs env or globals']);
    expect(user('uses-top.ts', 'helper-top.ts', true)).toEqual(['stubs env or globals']);
    // a helper's own hook runs only for the first file of a shared worker that imports it
    expect(user('uses-helper-hook.ts', 'helper-undoes.ts', false)).toEqual([
      'a helper registers cases or hooks when it loads',
      'stubs env or globals',
    ]);
  });

  it('keeps nothing for the next load of a file whose helper is not written yet', () => {
    const user = (name: string, helper: string) =>
      file(name, `${head}import { use } from './${helper}';\nit('y', () => { use(); });\n`);
    const early = user('early.ts', 'written-later.ts');
    expect(nodeIsolationReasons(early)).toEqual([]);
    expect(factsKept(early)).toBe(false);
    file(
      'written-later.ts',
      "import { vi } from 'vitest';\nexport function use(): void {\n  vi.stubEnv('A', '1');\n}\n",
    );
    // The helper is there: found through it, and kept.
    const late = user('late.ts', 'written-later.ts');
    expect(nodeIsolationReasons(late)).toEqual(['stubs env or globals']);
    expect(factsKept(late)).toBe(true);
    // the text of an import in a string or a comment waits for no file
    const told = "// import './never.ts';\nconst text = \"import './never.ts'\";\n";
    expect(factsKept(file('told.ts', `${head}${told}it(text, () => {});\n`))).toBe(true);
  });

  it('takes each seam of module state by what it does: a reset, no state, or the calls that undo it', () => {
    const reasonsOf = (name: string, text: string) => nodeIsolationReasons(file(name, text));
    const why = ['changes module state'];
    // a reset leaves nothing, and a name that only looks like a seam changes nothing
    expect(reasonsOf('seam-reset.ts', `${head}it('y', () => { resetLoaderCaches(); });\n`)).toEqual(
      [],
    );
    expect(
      reasonsOf('seam-none.ts', `${head}it('y', async () => { await provisionForTest('x'); });\n`),
    ).toEqual([]);
    // undone by its own undo at the top level, by nothing else
    const egress = "it('y', () => { setEgressForTests(fake); });\n";
    expect(reasonsOf('seam-kept.ts', `${head}${egress}`)).toEqual(why);
    expect(
      reasonsOf('seam-undone.ts', `${head}afterAll(() => setEgressForTests(null));\n${egress}`),
    ).toEqual([]);
    expect(
      reasonsOf('seam-other.ts', `${head}afterAll(() => setEgressForTests(other));\n${egress}`),
    ).toEqual(why);
    // registerServerJobs also sets options that resetJobs leaves: both calls are needed
    const jobs = "it('y', () => { registerServerJobs(); });\n";
    expect(reasonsOf('jobs-half.ts', `${head}afterAll(() => resetJobs());\n${jobs}`)).toEqual(why);
    expect(
      reasonsOf(
        'jobs-undone.ts',
        `${head}afterAll(() => {\n  resetJobs();\n  configureJobs({});\n});\n${jobs}`,
      ),
    ).toEqual([]);
    // one seam undone does not cover another, nor a seam that is not listed
    expect(
      reasonsOf(
        'seam-unlisted.ts',
        `${head}afterAll(() => setEgressForTests(null));\n${egress}it('z', () => { registerUnheardOf(); });\n`,
      ),
    ).toEqual(why);
    // a helper's top level counts, the text of its comments does not
    file('seam-helper-top.ts', 'setEgressForTests(fake);\nexport const x = 1;\n');
    file('seam-helper-note.ts', '// calls setEgressForTests(fake)\nexport const x = 1;\n');
    for (const [helper, want] of [
      ['seam-helper-top.ts', why],
      ['seam-helper-note.ts', []],
    ] as const) {
      expect(
        reasonsOf(
          `uses-${helper}`,
          `${head}import { x } from './${helper}';\nafterAll(() => setEgressForTests(null));\nit('y', () => { void x; });\n`,
        ),
        helper,
      ).toEqual(want);
    }
    for (const [name, seam] of Object.entries(MODULE_STATE_SEAMS)) {
      expect(ISOLATION_PATTERNS['changes module state']?.test(`${name}(`), name).toBe(true);
      if (typeof seam !== 'string') expect(seam.length, name).toBeGreaterThan(0);
    }
  });

  it('finds the job options put back in the shared files that call the cron route of the staff API', () => {
    // the route registers the staff jobs in product code, which the detector does not search; with
    // them comes a replay hook of the restore that nothing takes back but fresh modules
    const callers = nodeTestFiles().filter((f) => {
      const text = readFileSync(f, 'utf8');
      return (
        ['node', 'node-fresh'].includes(projectsOf(f)[0] ?? '') &&
        /createAdminApp|adminTestApp|staffApp/.test(text) &&
        text.includes('/api/internal/cron')
      );
    });
    const cronFiles = ['cron', 'parts'].map((n) => `packages/server-admin/test/cron/${n}.test.ts`);
    expect(callers).toEqual(expect.arrayContaining(cronFiles));
    for (const f of callers) {
      const text = readFileSync(f, 'utf8');
      // One that only names the route's app (a check of the code) may share its modules.
      if (/^import[^;]*\b(createAdminApp|adminTestApp|staffApp)\b[^;]*;/m.test(text))
        expect(projectsOf(f), f).toEqual(['node-fresh']);
      if (projectsOf(f)[0] === 'node' || cronFiles.includes(f)) {
        const hooks = scanTopLevel(text)?.afterHooks.join('\n') ?? '';
        expect(hooks, f).toMatch(/resetJobs\(\)[\s\S]*configureJobs\(\{\}\)/);
      }
    }
  });

  it('shares a file that starts and ends with fresh modules, and only then', () => {
    const reasonsOf = (name: string, text: string) => nodeIsolationReasons(file(name, text));
    const start = 'vi.hoisted(() => vi.resetModules());\n';
    const end = 'afterAll(() => {\n  vi.resetModules();\n});\n';
    const mock = "vi.mock('./x.ts');\nit('y', () => { registerUnheardOf(); });\n";
    const both = ['changes module state', 'mocks modules'];
    const fresh = file('fresh.ts', `${head}${start}${end}${mock}`);
    expect(nodeIsolationReasons(fresh)).toEqual([]);
    expect(nodeUndoneReasons(fresh)).toEqual(both);
    // not without the start, not without the end, not with either inside a case or a comment
    expect(reasonsOf('fresh-no-start.ts', `${head}${end}${mock}`)).toEqual(both);
    expect(reasonsOf('fresh-no-end.ts', `${head}${start}${mock}`)).toEqual(both);
    expect(reasonsOf('fresh-note.ts', `${head}// ${start}${end}${mock}`)).toEqual(both);
    expect(
      reasonsOf('fresh-nested.ts', `${head}${start}describe('x', () => {\n${end}});\n${mock}`),
    ).toEqual(both);
    // the environment also needs its copy from before the imports, put back in the hook
    const env = "process.env.A = '1';\n";
    const copy =
      'const envBefore = vi.hoisted(() => {\n  vi.resetModules();\n  return { ...process.env };\n});\n';
    const back = 'afterAll(() => {\n  restoreProcessEnv(envBefore);\n  vi.resetModules();\n});\n';
    expect(reasonsOf('fresh-env.ts', `${head}${copy}${back}${env}`)).toEqual([]);
    expect(reasonsOf('fresh-env-no-copy.ts', `${head}${start}${back}${env}`)).toEqual([
      'writes process.env',
    ]);
    expect(reasonsOf('fresh-env-no-back.ts', `${head}${copy}${end}${env}`)).toEqual([
      'writes process.env',
    ]);
    // a variable a module keeps after its first use: putting it back is not enough
    const kept = "it('y', () => { vi.stubEnv('STRIPE_MOCK_URL', 'http://x'); });\n";
    const unstub = 'afterAll(() => {\n  vi.unstubAllEnvs();\n  vi.resetModules();\n});\n';
    expect(reasonsOf('kept-env.ts', `${head}afterAll(() => vi.unstubAllEnvs());\n${kept}`)).toEqual(
      ['stubs what a module keeps'],
    );
    expect(reasonsOf('kept-env-fresh.ts', `${head}${start}${unstub}${kept}`)).toEqual([]);
    // the same by a computed name: the variable is a key or an item of what the file stubs
    const loop = 'for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);\n';
    for (const [name, values, why] of [
      ['key', "{ APP_DOMAIN: 'x' }", ['stubs what a module keeps']],
      ['shorthand', '{ APP_ENV: 1, AUTH_SECRET, X: 2 }', ['stubs what a module keeps']],
      ['item', "[['STRIPE_SECRET_KEY', 'x']]", ['stubs what a module keeps']],
      ['other', "{ FILES_DIR: 'x', from: process.env.APP_DOMAIN }", []],
    ] as const) {
      const stubs = `const values = ${values};\n${loop}`;
      const undone = `${head}afterAll(() => vi.unstubAllEnvs());\n${stubs}`;
      expect(reasonsOf(`kept-loop-${name}.ts`, undone), name).toEqual(why);
      expect(reasonsOf(`kept-loop-fresh-${name}.ts`, `${head}${start}${unstub}${stubs}`)).toEqual(
        [],
      );
    }
    // the files whose client instance would keep the test hosting's addresses for later files
    for (const f of ['auth/deploy-mode-session', 'tenant-domain/deploy-mode', 'portal/host']) {
      expect(projectsOf(`packages/server/test/${f}.test.ts`), f).toEqual(['node-fresh']);
    }
    // a clock set ahead: `newId()` never goes back, so putting the clock back is not enough
    for (const [name, moves] of [
      ['clock-spy.ts', "vi.spyOn(Date, 'now').mockReturnValue(ahead);"],
      ['clock-set.ts', 'vi.setSystemTime(ahead);'],
      ['clock-advance.ts', 'vi.advanceTimersByTime(60_000);'],
    ] as const) {
      const undo = '  vi.restoreAllMocks();\n  vi.useRealTimers();\n';
      const back = `afterAll(() => {\n${undo}});\n`;
      const freshBack = `afterAll(() => {\n${undo}  vi.resetModules();\n});\n`;
      const moved = `it('y', () => { ${moves} });\n`;
      expect(reasonsOf(name, `${head}${back}${moved}`), name).toEqual(['moves the clock']);
      expect(reasonsOf(`fresh-${name}`, `${head}${start}${freshBack}${moved}`), name).toEqual([]);
    }
    // what lives outside modules is not undone by them
    for (const [name, text, why] of [
      ['fresh-global.ts', 'globalThis.fetch = f;\n', 'writes a global'],
      ['fresh-define.ts', "Object.defineProperty(process, 'x', {});\n", 'writes a global'],
      ['fresh-prototype.ts', "Object.defineProperty(proto, 'x', {});\n", 'writes a global'],
      [
        'fresh-prototype-of.ts',
        "Object.defineProperty(URL.prototype, 'x', {});\n",
        'writes a global',
      ],
      ['fresh-listener.ts', "process.on('exit', f);\n", 'adds process listeners'],
      ['fresh-chdir.ts', 'process.chdir(dir);\n', 'changes the working directory'],
    ] as const) {
      expect(reasonsOf(name, `${head}${start}${end}${text}`), name).toContain(why);
    }
    expect(FRESH_MODULE_REASONS).not.toContain('writes a global');
  });

  it('never shares a file whose helper registers cases or hooks when it loads: they would be lost', () => {
    const why = ['a helper registers cases or hooks when it loads'];
    for (const [name, text] of [
      ['cases', "describe('a', () => { it('b', () => {}); });\nexport const x = 1;\n"],
      ['each', "it.each([1, 2])('b %d', () => {});\nexport const x = 1;\n"],
      ['hook', 'beforeEach(() => reset());\nexport const x = 1;\n'],
      ['chained', "it.concurrent('b', () => {});\nexport const x = 1;\n"],
    ] as const) {
      const helper = `loads-${name}.ts`;
      const at = file(helper, `${head}${text}`);
      const user = `${head}import { x } from './${helper}';\nit('y', () => { void x; });\n`;
      expect(nodeIsolationReasons(file(`uses-${helper}`, user)), name).toEqual(why);
      expect(browserIsolationReasons(file(`page-uses-${helper}`, user)), name).toEqual(why);
      // the file itself, as a test file, registers its cases once
      expect(nodeIsolationReasons(at), name).toEqual([]);
      const fresh = `${head}vi.hoisted(() => vi.resetModules());\nafterAll(() => vi.resetModules());\nimport { x } from './${helper}';\n`;
      expect(nodeIsolationReasons(file(`fresh-uses-${helper}`, fresh)), name).toEqual([]);
    }
    // inside a function the user calls them itself, once per file
    file('gives.ts', `${head}export function cases(): void {\n  it('b', () => {});\n}\n`);
    expect(
      nodeIsolationReasons(
        file('uses-gives.ts', `${head}import { cases } from './gives.ts';\ncases();\n`),
      ),
    ).toEqual([]);
    // the one file of the repository that imports a test file
    expect(projectsOf('apps/client/test/design-swaps.test.ts')).toEqual(['browser-isolated']);
  });

  it('takes a browser file that uses the page, itself or through a helper, as one that needs its own', () => {
    const reasonsOf = (name: string, text: string) => browserIsolationReasons(file(name, text));
    file('page-helper.ts', "export const at = () => document.querySelector('x');\n");
    for (const [name, text] of [
      ['page-library.ts', "import { render } from '@testing-library/react';\n"],
      ['page-client.ts', "import { createRoot } from 'react-dom/client';\n"],
      ['page-body.ts', "document.body.innerHTML = '';\n"],
      ['page-storage.ts', 'localStorage.clear();\n'],
      ['page-listener.ts', "window.addEventListener('x', f);\n"],
      ['page-through-helper.ts', "import { at } from './page-helper.ts';\n"],
    ] as const) {
      expect(reasonsOf(name, text), name).toEqual(['uses the page']);
      // without a page there is none to share
      expect(reasonsOf(`node-${name}`, `// @vitest-environment node\n${text}`), name).toEqual([]);
    }
    // only code uses it, not a comment or a text that names it
    expect(
      reasonsOf(
        'no-page-note.ts',
        "// runs in happy-dom, reads document.body\nit('document.body', () => {});\n",
      ),
    ).toEqual([]);
    expect(reasonsOf('no-page.ts', "expect(typeof window).toBe('object');\n")).toEqual([]);
    expect(reasonsOf('no-page-word.ts', 'const { window, document } = totals;\n')).toEqual([]);
  });

  it('moves no file of the isolation, permission and security suites, whatever it undoes', () => {
    const suites = nodeTestFiles().filter((x) =>
      /^(packages\/server\/test\/(isolation|permissions|security)\/|packages\/permissions\/test\/)/.test(
        x,
      ),
    );
    // the security suite (review SHOULD of track TVSP) is among them, every file of its folder
    const security = suites.filter((f) => f.startsWith('packages/server/test/security/'));
    const onDisk = readdirSync('packages/server/test/security', { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('.test.ts'));
    expect(security.length).toBeGreaterThan(0);
    expect(security).toHaveLength(onDisk.length);
    for (const f of suites) {
      expect(nodeIsolationReasons(f), f).toContain('isolation or permission suite');
      expect(projectsOf(f), f).toEqual(['node-isolated']);
    }
  });
});

describe('the order of the files', () => {
  type Spec = { project: FakeProject; moduleId: string };
  type FakeProject = {
    name: string;
    config: { isolate: boolean; sequence: { groupOrder: number } };
    createSpecification: (moduleId: string) => Spec;
  };
  const project = (name: string, isolate: boolean, groupOrder = 0): FakeProject => {
    const p: FakeProject = {
      name,
      config: { isolate, sequence: { groupOrder } },
      createSpecification: (moduleId) => ({ project: p, moduleId }),
    };
    return p;
  };
  const shared = project('node', false);
  const isolated = project('node-isolated', true);
  const browser = project('browser-isolated', true);
  const sharedBrowser = project('browser', false);
  const fresh = project('node-fresh', false);
  const later = project('later', true, 1);
  const results = new Map<string, { failed: boolean; duration: number }>([
    ['node-isolated:a', { failed: false, duration: 10 }],
    ['browser-isolated:b', { failed: false, duration: 30 }],
    ['node-isolated:c', { failed: true, duration: 1 }],
    ['node:d', { failed: false, duration: 50 }],
    ['node:e', { failed: false, duration: 5 }],
    // f moved from node-isolated to node: its earlier duration still counts
    ['node-isolated:f', { failed: false, duration: 40 }],
    ['browser-isolated:g', { failed: false, duration: 2 }],
    ['later:h', { failed: false, duration: 99 }],
  ]);
  const sequencer = new SlowFirstSequencer({
    projects: [shared, fresh, isolated, sharedBrowser, browser, later],
    cache: {
      getTestSpecificationResult: (spec: Spec) =>
        results.get(`${spec.project.name}:${spec.moduleId}`),
    },
  } as never);
  const spec = (p: FakeProject, id: string): Spec => ({ project: p, moduleId: id });

  it('runs the shared files first, then the isolated files of every project; failed first, then the longest', async () => {
    const files = [
      spec(shared, 'e'),
      spec(isolated, 'a'),
      spec(later, 'h'),
      spec(shared, 'f'),
      spec(browser, 'g'),
      spec(shared, 'd'),
      spec(isolated, 'c'),
      spec(browser, 'b'),
    ];
    const order = (await sequencer.sort(files as never)) as unknown as Spec[];
    expect(order.map((f) => `${f.project.name}:${f.moduleId}`)).toEqual([
      'node:d',
      'node:f',
      'node:e',
      'node-isolated:c',
      'browser-isolated:b',
      'node-isolated:a',
      'browser-isolated:g',
      'later:h',
    ]);
  });

  it('keeps the shared files of one project and environment together, so their workers stay', async () => {
    // two files of one package: the first asks for the environment `node`, the second has a page
    const without = 'packages/tax/test/calc.node.test.ts';
    const page = 'packages/tax/test/calc.test.ts';
    const order = (await sequencer.sort([
      spec(isolated, 'c'),
      spec(sharedBrowser, page),
      spec(fresh, 'x'),
      spec(shared, 'e'),
      spec(sharedBrowser, without),
      spec(shared, 'd'),
    ] as never)) as unknown as Spec[];
    expect(order.map((f) => f.moduleId)).toEqual(['d', 'e', 'x', without, page, 'c']);
  });

  it('puts a file without an earlier duration before the known ones, larger files first', async () => {
    const small = spec(isolated, 'tools/test/sample.test.ts');
    const large = spec(isolated, 'tools/test/vitest-projects.test.ts');
    const order = (await sequencer.sort([
      spec(isolated, 'a'),
      small,
      large,
    ] as never)) as unknown as Spec[];
    expect(order.map((f) => f.moduleId)).toEqual([
      'tools/test/vitest-projects.test.ts',
      'tools/test/sample.test.ts',
      'a',
    ]);
  });

  it('is the sequencer of the configuration; a command line asking for a shuffle gets Vitest’s own', () => {
    const sequence = (config as { test: { sequence?: { sequencer?: unknown } } }).test.sequence;
    expect(sequence?.sequencer).toBe(SlowFirstSequencer);
  });
});
