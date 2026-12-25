// Every package's tests run in exactly one Vitest project: the listed server-side packages on the
// node side, every other package (also one added later) and the apps in `browser`. The node side
// is two projects with the same environment and setup: `node-isolated` for the files that need a
// fresh module context (they mock modules, stub env or globals, write process.env, change the
// working directory, fake timers, spy, change module state, add process listeners, read module
// state another file changes, or belong to the isolation, permission and security suites), `node` for the
// rest, which share their worker's modules.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import config, {
  ALONE_FILES,
  globMatches,
  ISOLATION_PATTERNS,
  KEEP_ISOLATED_FILES,
  literalGlob,
  MODULE_STATE_FILES,
  nodeIsolationReasons,
  nodeTestFiles,
  nodeUndoneReasons,
  SlowFirstSequencer,
  scanTopLevel,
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

function projectsOf(file: string): string[] {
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

  it('runs one worker per two CPUs, under `pnpm test:split` too', () => {
    // This file runs in `pnpm test` (ERP_TEST_ENV unset) and in `pnpm test:split`
    // (ERP_TEST_ENV=split), so the case pins the worker count of both runs (TVSP close).
    expect(maxWorkers).toBe(workersFor(availableParallelism()));
    expect(project('node-alone')?.maxWorkers).toBe(1);
  });

  it('leaves half of the CPUs to PostgreSQL: one worker on up to three CPUs, two on four', () => {
    expect(workersFor(1)).toBe(1);
    expect(workersFor(2)).toBe(1);
    expect(workersFor(3)).toBe(1);
    expect(workersFor(4)).toBe(2);
    expect(workersFor(8)).toBe(4);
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
        file in ALONE_FILES ? 'node-alone' : reasons.length > 0 ? 'node-isolated' : 'node',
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
    const shared = files.filter((f) => projectsOf(f)[0] === 'node');
    expect(shared.length).toBeGreaterThan(100);
    for (const file of shared) {
      const text = readFileSync(file, 'utf8');
      const hooks = scanTopLevel(text)?.afterHooks.join('\n') ?? '';
      for (const [why, re] of Object.entries(ISOLATION_PATTERNS)) {
        if (!re.test(text)) continue;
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
    expect(Object.keys(ALONE_FILES)).toContain(
      'packages/records/test/scope-index-review/implies.test.ts',
    );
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
    const shared = project('node');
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
    ] as const) {
      expect(globMatches(file, glob), `${file} ${glob}`).toBe(matchesGlob(file, glob));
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
      'stubs env or globals',
    ]);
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
  const browser = project('browser', true);
  const later = project('later', true, 1);
  const results = new Map<string, { failed: boolean; duration: number }>([
    ['node-isolated:a', { failed: false, duration: 10 }],
    ['browser:b', { failed: false, duration: 30 }],
    ['node-isolated:c', { failed: true, duration: 1 }],
    ['node:d', { failed: false, duration: 50 }],
    ['node:e', { failed: false, duration: 5 }],
    // f moved from node-isolated to node: its earlier duration still counts
    ['node-isolated:f', { failed: false, duration: 40 }],
    ['browser:g', { failed: false, duration: 2 }],
    ['later:h', { failed: false, duration: 99 }],
  ]);
  const sequencer = new SlowFirstSequencer({
    projects: [shared, isolated, browser, later],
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
      'browser:b',
      'node-isolated:a',
      'browser:g',
      'later:h',
    ]);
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
