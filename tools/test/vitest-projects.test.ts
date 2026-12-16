// Every package's tests run in exactly one Vitest project: the listed server-side packages on the
// node side, every other package (also one added later) and the apps in `browser`. The node side
// is two projects with the same environment and setup: `node-isolated` for the files that need a
// fresh module context (they mock modules, stub env or globals, write process.env, change the
// working directory, fake timers, spy, change module state, add process listeners, read module
// state another file changes, or belong to the isolation and permission suites), `node` for the
// rest, which share their worker's modules.
import { readdirSync, readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { describe, expect, it } from 'vitest';
import config, {
  globMatches,
  ISOLATION_PATTERNS,
  literalGlob,
  MODULE_STATE_FILES,
  nodeIsolationReasons,
  nodeTestFiles,
  SlowFirstSequencer,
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
  };
};
const projects = (config as { test: { projects: Project[] } }).test.projects;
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

const nodeSide = /^(db|jobs|records|permissions|config|api-contract.*|server.*|egress)$/;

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

  it('runs tools tests in node and app tests in browser', () => {
    expect(projectsOf('tools/test/a.test.ts')).toEqual(['node']);
    expect(projectsOf('apps/client/src/a.test.tsx')).toEqual(['browser']);
  });
});

describe('the node side: shared and isolated files', () => {
  const files = nodeTestFiles();

  it('finds the node test files, without the slow ones', () => {
    expect(files.length).toBeGreaterThan(500);
    expect(files).toContain('tools/test/vitest-projects.test.ts');
    expect(files.some((f) => f.endsWith('.slow.test.ts'))).toBe(false);
  });

  it('runs every node test file in exactly one node project: isolated exactly when it needs it', () => {
    const wrong: { file: string; projects: string[]; reasons: string[] }[] = [];
    for (const file of files) {
      const reasons = nodeIsolationReasons(file);
      const want = [reasons.length > 0 ? 'node-isolated' : 'node'];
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
      for (const [why, re] of Object.entries(ISOLATION_PATTERNS)) {
        expect(re.test(text), `${file}: ${why}`).toBe(false);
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
      expect(nodeIsolationReasons(file), file).toContain('stubs env or globals');
    }
  });

  it('isolates the files found to read module state another file changes', () => {
    expect(Object.keys(MODULE_STATE_FILES).length).toBeGreaterThan(0);
    for (const file of Object.keys(MODULE_STATE_FILES)) {
      expect(files, file).toContain(file);
      expect(projectsOf(file), file).toEqual(['node-isolated']);
    }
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
