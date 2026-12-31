// The blocks-first check in a temporary root: what is no screen drawn by code passes, a line that is
// allowed to stand passes, and a screen drawn by code is found however its route is written. That
// each rule fails with its own sentence is proven by the fixtures of `pnpm check:selftest`.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'blocks-first.mjs');
const ALLOW = 'tools/checks/blocks-first-allow.json';
const ROUTER = 'apps/client/src/router.tsx';
const NONE = { route: 0, block: 0, panel: 0, table: 0 };
let root: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const allow = (lines: object[] = [], ceiling = {}, alsoCounted: string[] = []) =>
  put(ALLOW, JSON.stringify({ ceiling: { ...NONE, ...ceiling }, alsoCounted, lines }));
const run = (...args: string[]) => spawnSync('node', [script, ...args], { encoding: 'utf8' });
/** The error lines of a run that must fail, without their indent. */
const failures = () => {
  const r = run(root);
  expect(r.status, r.stdout).toBe(1);
  return r.stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim());
};
const passes = () => {
  const r = run(root);
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  return r.stdout;
};
const catalogue = (type: string, properties: object) =>
  put(
    'packages/server/src/ai/block-catalogue.json',
    JSON.stringify([{ type, settings: { type: 'object', properties } }]),
  );

const ROOT = `import { PageView, StandardPage } from '@erp/runtime';
import { createRootRoute, createRoute, redirect } from '@tanstack/react-router';
import { isAppHost } from './host';
import { ModuleView } from './screens';
import { MembersPage } from './views/members';
import { NotFound } from './views/not-found';
const rootRoute = createRootRoute({});
`;
const route = (rest: string) =>
  `${ROOT}export const r = createRoute({ getParentRoute: () => rootRoute, path: '/x', ${rest} });\n`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'blocks-first-'));
  put('packages/config/src/feature-keys.ts', "export const FEATURE_KEYS = ['calendar.view'];\n");
  allow();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('blocks-first: what passes', () => {
  it('the repository', () => {
    const r = run();
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/^blocks-first ok: to convert: route \d+ \(\d+ today, \d+ expected\)/);
  });

  it('a block with settings that is only the name of a module', () => {
    catalogue('calendar', { typeId: { type: 'string' } });
    passes();
  });

  it('an address that only redirects', () => {
    put(ROUTER, route("beforeLoad: () => { throw redirect({ to: '/p/$pageId' }); }"));
    passes();
  });

  it('an address that redirects by a function of another file, and one that only holds others', () => {
    put(
      'apps/client/src/away.ts',
      `import { redirect } from '@tanstack/react-router';
export const away = (to: string) => { throw redirect({ to }); };
`,
    );
    put(
      ROUTER,
      `${ROOT}import { away } from './away';
const up = createRoute({ getParentRoute: () => rootRoute, path: '/x' });
export const r = createRoute({ getParentRoute: () => up, path: '/', beforeLoad: () => away('/') });
`,
    );
    passes();
  });

  it.each([
    ['PageView by name', 'component: PageView'],
    ['PageView or not found', 'component: () => (isAppHost() ? <NotFound /> : <PageView />)'],
    ['a standard page', 'component: () => <StandardPage name="members" />'],
    ['a function of the same file', 'component: () => <Page />'],
  ])('a page that only draws %s', (_name, rest) => {
    const page = `function Page() {
  const locked = isAppHost();
  return locked ? <ModuleView moduleKey="x" /> : <><PageView /></>;
}
`;
    put(ROUTER, route(rest) + page);
    passes();
  });

  it('a panel made by blockPanel', () => {
    put(
      'packages/blocks/src/standard.ts',
      `import { blockPanel, registerRecordPanel } from './panels.ts';
registerRecordPanel({ on: 'unit', key: 'money', Component: blockPanel('summary', {}) });
`,
    );
    passes();
  });

  it('a part of a document template, which the catalogue holds but standard.ts does not', () => {
    const settings = { type: 'object', properties: {} };
    const types = ['list', 'print.divider'].map((type) => ({
      type,
      settings: type === 'list' ? { ...settings, properties: { sort: {} } } : settings,
    }));
    put('packages/server/src/ai/block-catalogue.json', JSON.stringify(types));
    const standard = (folder: string) =>
      put(
        'packages/blocks/src/standard.ts',
        `import { listBlock } from './blocks/${folder}/definition.ts';
export const all = (registry) => { registry.register(listBlock); };
`,
      );
    standard('list');
    passes();
    // A type the check cannot match to its folder is said, not left out.
    standard('table');
    expect(failures()).toEqual([
      expect.stringContaining('registers 1 block types, but 0 of the catalogue come from a folder'),
    ]);
  });

  it('a new line that stays, with its reason and an unchanged ceiling', () => {
    put(ROUTER, route('component: MembersPage'));
    const reason = 'An editor, which no block can hold.';
    allow([{ kind: 'route', name: 'client /x', reason, stays: true }]);
    expect(passes()).toContain('route 0 (0 today, 0 expected)');
  });

  it('an expected line of a running track, before and after its screen exists', () => {
    const reason = 'Planned before blocks came first.';
    const line = { kind: 'route', name: 'client /x', reason, track: 'TBLK12', expected: 'TUI02' };
    allow([line], { route: 1 });
    expect(passes()).toContain('route 1 (0 today, 1 expected)');
    put(ROUTER, route('component: MembersPage'));
    put('autobuild/archive/TUI02/SUMMARY.md', '# TUI02\n');
    expect(passes()).toContain('route 1 (1 today, 0 expected)');
  });
});

describe('blocks-first: a screen drawn by code is found', () => {
  const own = 'component: MembersPage';
  it.each([
    ['a component loaded later', ROOT, "component: lazy(() => import('./views/members'))"],
    ['a component given by .lazy', '', "beforeLoad: go }).lazy(() => import('./late')); void ({"],
    ['a component given by .update', '', 'beforeLoad: go }); r.update({ component: MembersPage'],
    [
      'a component given by ?.update',
      '',
      "beforeLoad: go }); r?.['update']({ component: MembersPage",
    ],
    ['neither a component nor a redirect', '', 'loader: load'],
    [
      'a component of the name PageView',
      "import { PageView } from './mine';\n",
      'component: PageView',
    ],
    ['a component in shorthand', 'const component = MembersPage;\n', 'component'],
    ['a component in a spread', 'const more = { component: MembersPage };\n', '...more'],
    ['a method', '', 'component() { return <MembersPage />; }'],
    ['a text beside the page', '', 'component: () => <><PageView /> Hello</>'],
    [
      'a view handed on beside the page',
      '',
      'component: () => <PageView head={<MembersPage />} />',
    ],
    ['only the module page', '', 'component: () => <ModuleView moduleKey="x" />'],
    ['nothing', '', 'component: () => null'],
    ['a state without a page', '', 'errorComponent: MembersPage'],
  ])('%s', (_name, before, rest) => {
    const source = route(rest).replace(ROOT, '');
    const head = before.includes('PageView }')
      ? ROOT.replace('PageView, ', '') + before
      : ROOT + before.replace(ROOT, '');
    put(ROUTER, head + source);
    const found = failures();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^apps\/client\/src\/router\.tsx:\d+: route client \/x /);
  });

  it.each([
    ['a renamed import', "import { createRoute as make } from '@tanstack/react-router';", 'make'],
    ['the whole router', "import * as router from '@tanstack/react-router';", 'router.createRoute'],
  ])('%s', (_name, line, call) => {
    put(
      ROUTER,
      `${ROOT.replace('createRoute, ', '')}${line}
export const r = ${call}({ getParentRoute: () => rootRoute, path: '/x', ${own} });
`,
    );
    expect(failures()).toEqual([expect.stringContaining('route client /x draws <MembersPage>')]);
  });

  it('under parents and with constants of other files, by its full address', () => {
    put('apps/admin/src/paths.ts', "export const STAFF = '/staff';\n");
    put(
      'apps/admin/src/parents.ts',
      `import { createRootRoute, createRoute } from '@tanstack/react-router';
import { STAFF as base } from './paths';
const rootRoute = createRootRoute({});
const authRoute = createRoute({ getParentRoute: () => rootRoute, id: 'auth', component: Shell });
export const staffRoute = createRoute({ getParentRoute: () => authRoute, path: \`\${base}/\` });
`,
    );
    put(
      'apps/admin/src/deep/users.tsx',
      `import { createRoute } from '@tanstack/react-router';
import { staffRoute as up } from '../parents';
import { UsersPage } from './page';
export const r = createRoute({ getParentRoute: () => up, path: 'users/$id/', component: UsersPage });
`,
    );
    expect(failures()).toEqual([
      expect.stringMatching(
        /^apps\/admin\/src\/deep\/users\.tsx:4: route admin \/staff\/users\/\$id /,
      ),
    ]);
  });

  const helper = (calls: string) => {
    put(
      'apps/client/src/care.tsx',
      `import { createRoute } from '@tanstack/react-router';
import { AlertsPage } from './alerts';
export const careRoutes = <P,>(parent: P) => [
  createRoute({ getParentRoute: () => parent, path: '/alerts', component: AlertsPage }),
];
`,
    );
    put(
      ROUTER,
      `${ROOT}import { careRoutes } from './care';
const one = createRoute({ getParentRoute: () => rootRoute, path: '/one' });
const two = createRoute({ getParentRoute: () => rootRoute, path: '/two' });
export const all = [one.addChildren([two]), two.addChildren([one]), ${calls}];
const kept = [
  createRoute({ getParentRoute: () => one, path: 'a', component: PageView }),
  createRoute({ getParentRoute: () => two, path: 'a', component: PageView }),
];
`,
    );
    return failures();
  };

  it('built by a helper that is given the route above it', () => {
    expect(helper('...careRoutes(one)')).toEqual([
      expect.stringMatching(/^apps\/client\/src\/care\.tsx:4: route client \/one\/alerts draws /),
    ]);
  });

  it.each([
    ['two routes', '...careRoutes(one), ...careRoutes(two)'],
    ['one that cannot be followed', '...careRoutes(one), ...[two].flatMap(careRoutes)'],
    ['none', ''],
  ])('or refused when the helper is given %s', (_name, calls) => {
    expect(helper(calls)).toEqual([
      expect.stringContaining('care.tsx:4: the address of a page cannot be read'),
    ]);
  });

  it('a second screen behind the line of another one with the same address', () => {
    put(
      ROUTER,
      `${ROOT}const frame = createRoute({ getParentRoute: () => rootRoute, path: '/x', component: MembersPage });
export const r = createRoute({ getParentRoute: () => frame, path: '/', component: () => <h1>x</h1> });
`,
    );
    const reason = 'An editor, which no block can hold.';
    allow([{ kind: 'route', name: 'client /x', reason, stays: true }]);
    expect(failures()).toEqual([
      expect.stringContaining(
        'router.tsx:9: route client /x draws <h1>, a text by code, and so does',
      ),
    ]);
  });

  it.each([
    ['createRoute under another name', 'const make = createRoute;'],
    ['createRoute handed on', 'export const all = [MembersPage].map(createRoute);'],
    ['createRoute exported under another name', 'export { createRoute as make };'],
    ['options that are not written out', 'export const r = (o: any) => createRoute(o);'],
    [
      'a parent that is a parameter',
      `export const r = (up: any) => createRoute({ getParentRoute: () => up, path: '/x', ${own} });`,
    ],
    [
      'a parameter with the name of a constant',
      `const at = '/x';
export const r = (at: string) => createRoute({ getParentRoute: () => rootRoute, path: at, ${own} });`,
    ],
    [
      'an id instead of a path',
      `export const r = createRoute({ getParentRoute: () => rootRoute, id: 'x', ${own} });`,
    ],
    ['another maker of routes', "import { createFileRoute } from '@tanstack/react-router';"],
    ['the router loaded later', "void import('@tanstack/react-router');"],
  ])('or refused because it cannot be read: %s', (_name, text) => {
    put(ROUTER, `${ROOT}${text}\n`);
    expect(failures()).toEqual([expect.stringContaining('the address of a page cannot be read')]);
  });

  it('or refused because it stands in a package', () => {
    put('packages/ui/src/pages.tsx', route(own));
    expect(failures()).toEqual([expect.stringContaining('makes a route outside the apps')]);
  });

  it('a panel whose place cannot be read, and one that only calls itself blockPanel', () => {
    put(
      'packages/blocks/src/standard.ts',
      `import { registerRecordPanel as add } from './panels.ts';
const blockPanel = () => import('./Money.tsx');
add({ on: 'unit', key: 'money', Component: blockPanel() });
for (const p of list) add(p);
`,
    );
    const [unread, coded] = failures();
    expect(unread).toContain('standard.ts:4: a record panel cannot be read');
    expect(coded).toContain('standard.ts:3: panel unit money draws a component of its own');
  });

  it('a panel registered beside registerRecordPanel itself', () => {
    put(
      'packages/blocks/src/panels.ts',
      `import { Money } from './Money.tsx';
export function registerRecordPanel(panel) { return panel; }
registerRecordPanel({ on: 'unit', key: 'money', Component: Money });
`,
    );
    expect(failures()).toEqual([expect.stringContaining('panels.ts:3: panel unit money draws')]);
  });

  it('a staff block without settings, and one named after a folder of templates/modules', () => {
    put('templates/modules/tyre-hotel/module.json', '{}\n');
    put(
      'packages/blocks-staff/src/index.ts',
      `import { z } from '${join(import.meta.dirname, '../../../packages/blocks/node_modules/zod/index.js')}';
export function registerStaffBlocks(registry) {
  registry.register({ type: 'overview', settings: z.object({}) });
  registry.register({ type: 'tyreHotels.lines', settings: z.object({ a: z.string() }) });
  registry.register({ type: 'screen', settings: z.object({ screen: z.string() }) });
}
`,
    );
    const [first, second, ...more] = failures();
    expect(first).toContain('block overview has no settings');
    expect(second).toContain('block tyreHotels.lines is named after the module "tyre-hotel"');
    expect(more).toEqual([]);
  });

  it('a type counted by hand, and a name there that is no type', () => {
    catalogue('meetings', { days: { type: 'integer' } });
    allow([], {}, ['meetings', 'gone']);
    const [found, dead, ...more] = failures();
    expect(found).toContain('block meetings is counted by hand (alsoCounted)');
    expect(dead).toContain('"alsoCounted" names "gone", which is no block type');
    expect(more).toEqual([]);
  });
});

describe('blocks-first: the file', () => {
  it('is refused when it is missing or its lines are not sorted', () => {
    const line = { kind: 'route', reason: 'Planned before blocks came first.', track: 'TBLK12' };
    const later = { ...line, expected: 'TUI02' };
    allow(
      [
        { ...later, name: 'client /b' },
        { ...later, name: 'client /a' },
      ],
      { route: 2 },
    );
    expect(failures()).toEqual([
      expect.stringContaining('"route client /a" stands after "route client /b": sort the lines'),
    ]);
    // "expected" is compared with the finished tracks, so anything else would never be missed.
    allow([{ ...line, name: 'client /a', expected: true }], { route: 1 });
    expect(failures()).toEqual([expect.stringContaining('"expected": true, which is no track')]);
    rmSync(join(root, ALLOW));
    expect(failures()[0]).toContain(`${ALLOW}: cannot be read`);
  });
});

/** A page of one route that stays, a standard page, two blocks and two templates with pages. */
const smallRoot = () => {
  const type = (name: string) => ({
    type: name,
    settings: { type: 'object', properties: { sort: {} } },
  });
  put(
    'packages/server/src/ai/block-catalogue.json',
    JSON.stringify(['list', 'figure', 'inboxLeads'].map(type)),
  );
  put('packages/config/src/feature-keys.ts', "export const FEATURE_KEYS = ['inbox.view'];\n");
  put(ROUTER, route('component: MembersPage'));
  const reason = 'Planned before blocks came first.';
  allow(
    [
      { kind: 'block', name: 'inboxLeads', reason, track: 'TBLK12' },
      { kind: 'route', name: 'client /later', reason, track: 'TBLK12', expected: 'TUI02' },
      { kind: 'route', name: 'client /x', reason, stays: true },
    ],
    { block: 1, route: 1 },
  );
  const page = (node: object) => ({ kind: 'page', body: { root: node } });
  const pages = (name: string, list: object[]) =>
    put(`templates/${name}/objects/pages.json`, JSON.stringify({ objects: list }));
  pages('a', [
    page({ type: 'list', children: [{ type: 'list' }, { type: 'inboxLeads' }] }),
    page({ type: 'text', slots: { side: [{ type: 'figure', children: [{ type: 'list' }] }] } }),
  ]);
  pages('b', [page({ type: 'list' })]);
  put('apps/client/src/pages/members.json', JSON.stringify({ root: { type: 'figure' } }));
};

const COUNT = `route: 1 to convert (1 only expected, no such screen yet), 1 stay
block: 1 to convert (0 only expected, no such screen yet), 0 stay
panel: 0 to convert (0 only expected, no such screen yet), 0 stay
table: 0 to convert (0 only expected, no such screen yet), 0 stay
Hand-coded screens: 2 to convert, 1 stay
`;

describe('blocks-first: the figures', () => {
  it('--count prints what is to convert and what stays', () => {
    smallRoot();
    const r = run(root, '--count', '--no-build');
    expect([r.status, r.stderr, r.stdout]).toEqual([0, '', COUNT]);
  });

  it('--count --blocks also prints on how many pages each general block stands', () => {
    smallRoot();
    const r = run(root, '--count', '--blocks');
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(r.stdout).toBe(`${COUNT}Pages per general block (4 pages):
  figure: 2
  list: 3
`);
  });

  it('--count judges nothing', () => {
    allow([], { route: 7 });
    put(ROUTER, route('component: MembersPage'));
    expect(run(root, '--count').status).toBe(0);
  });
});

describe('blocks-first: only down, compared with main', () => {
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@localhost',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@localhost',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const git = (...args: string[]) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', env });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout.trim();
  };
  const commit = (message: string) => {
    git('add', '-A');
    git('commit', '--quiet', '--allow-empty', '-m', message);
  };
  const reason = 'A list with operations, planned before blocks.';
  const later = (name: string, more: object = {}) => ({
    kind: 'route',
    name: `client /${name}`,
    reason,
    track: 'TBLK12',
    expected: 'TUI02',
    ...more,
  });
  const stays = (name: string) => ({
    kind: 'route',
    name: `client /${name}`,
    reason,
    stays: true,
    expected: 'TUI02',
  });
  const two = [later('a'), later('b')];
  /** A repository whose origin/main is its first commit, on a branch of its own. */
  const repository = (withFile = true) => {
    git('init', '--quiet', '--initial-branch=main');
    if (!withFile) rmSync(join(root, ALLOW));
    else allow(two, { route: 2 });
    commit('main');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '--quiet', '-b', 'track');
  };

  it('passes when main has no such file yet, and when the file is the same', () => {
    repository(false);
    allow(two, { route: 2 });
    expect(passes()).not.toContain('not compared');
    commit('the first list');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    expect(passes()).not.toContain('not compared');
  });

  it('passes with a lower ceiling, a new line that stays and a line that now stays', () => {
    repository();
    allow([later('a')], { route: 1 });
    passes();
    allow([later('a'), stays('b'), stays('c')], { route: 1 });
    passes();
  });

  it('takes the exception of TBLK12, and nothing else that is new', () => {
    repository();
    const added = later('c', { added: 'TUI02' });
    allow([...two, added], { route: 3 });
    expect(passes()).toContain('route 3');
    // Renamed, or moved to another kind: each is a new line.
    allow([later('a'), later('z')], { route: 2 });
    expect(failures()).toEqual([expect.stringContaining('"route client /z" is a new line')]);
    allow([{ ...later('b'), kind: 'panel' }, later('a')], { route: 1, panel: 1 });
    expect(failures()).toEqual([
      expect.stringContaining('"panel client /b" is a new line'),
      expect.stringContaining('the ceiling of panel is 1, above the 0 of main'),
    ]);
    put('autobuild/archive/TBLK12/SUMMARY.md', '# TBLK12\n');
    allow([...two, added], { route: 3 });
    const [line, ceiling, ...more] = failures();
    expect(line).toMatch(/"route client \/c" is a new line .* "stays": true with its reason$/);
    expect(ceiling).toContain('the ceiling of route is 3, above the 2 of main');
    expect(more).toEqual([]);
  });

  it('tells who adds a screen only of a line that would pass', () => {
    repository(false);
    put(ROUTER, route('component: MembersPage'));
    allow(two, { route: 2 });
    const says = () => failures().map((l) => l.slice(l.indexOf('its reason and')));
    expect(says()).toEqual(['its reason and "stays": true, or the "track" that converts it']);
    commit('the first list');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const exception =
      'its reason and "stays": true, or (until TBLK12 is finished) "track": "TBLK12" with "added": "<your track id>"';
    expect(says()).toEqual([exception]);
    // A main that cannot be read may have the file: what the merge gate takes is said here too.
    git('update-ref', '-d', 'refs/remotes/origin/main');
    expect(says()).toEqual([exception]);
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    put('autobuild/archive/TBLK12/SUMMARY.md', '# TBLK12\n');
    expect(says()).toEqual(['its reason and "stays": true']);
  });

  it('lets a line change its track, and refuses one that no longer stays', () => {
    repository();
    allow([later('a'), { ...later('b'), track: 'TBLK7' }], { route: 2 });
    passes();
    allow([later('a'), stays('b')], { route: 1 });
    commit('one stays');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    allow(two, { route: 2 });
    expect(failures()).toEqual([
      expect.stringContaining('"route client /b" is a new line'),
      expect.stringContaining('the ceiling of route is 2, above the 1 of main'),
    ]);
  });

  it('never reads the main of the repository a root sits in, also inside a git hook', () => {
    repository();
    const top = root;
    root = join(top, 'fixture');
    try {
      put(
        'packages/config/src/feature-keys.ts',
        "export const FEATURE_KEYS = ['calendar.view'];\n",
      );
      allow([...two, later('c')], { route: 3 });
      expect(passes()).toContain(
        "not compared with main (the root is not a repository's top folder)",
      );
      // Its own `main/` is main's version, and a hook's GIT_DIR does not change that.
      put(`main/${ALLOW}`, JSON.stringify({ ceiling: { ...NONE, route: 1 }, lines: [later('a')] }));
      allow(two, { route: 2 });
      const r = spawnSync('node', [script, root], {
        encoding: 'utf8',
        env: { ...env, GIT_DIR: join(top, '.git') },
      });
      expect(r.stderr).toContain('the ceiling of route is 2, above the 1 of main');
      expect(r.status).toBe(1);
    } finally {
      root = top;
    }
  });

  it('compares with the main it holds, and warns when the newest has fewer', () => {
    repository();
    git('checkout', '--quiet', 'main');
    allow([later('a')], { route: 1 });
    commit('another track converts one');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '--quiet', 'track');
    commit('own work');
    const out = passes();
    expect(out).toContain('route 2 here, 1 in origin/main');
    expect(out).toContain('The merge gate will refuse this until main is merged');
    // Once main is merged in, the comparison is with origin/main itself.
    git('merge', '--quiet', '--no-edit', 'origin/main');
    allow(two, { route: 2 });
    expect(failures()).toEqual([
      expect.stringContaining('"route client /b" is a new line'),
      expect.stringContaining('the ceiling of route is 2, above the 1 of main'),
    ]);
  });

  it('says so when there is no origin/main', () => {
    repository();
    git('update-ref', '-d', 'refs/remotes/origin/main');
    allow([...two, later('c')], { route: 3 });
    expect(passes()).toContain('not compared with main (no ref origin/main)');
  });

  it('says so in a shallow clone without a common commit', () => {
    repository();
    commit('own work');
    git('checkout', '--quiet', 'main');
    commit('main goes on');
    const origin = root;
    const clone = mkdtempSync(join(tmpdir(), 'blocks-first-clone-'));
    try {
      git('clone', '--quiet', '--depth=1', '--no-single-branch', `file://${origin}`, clone);
      root = clone;
      git('checkout', '--quiet', 'track');
      put(
        'packages/config/src/feature-keys.ts',
        "export const FEATURE_KEYS = ['calendar.view'];\n",
      );
      allow([...two, later('c')], { route: 3 });
      expect(passes()).toContain('not compared with main (no common commit with origin/main');
    } finally {
      root = origin;
      rmSync(clone, { recursive: true, force: true });
    }
  });

  it('says so when the file on main is not JSON', () => {
    git('init', '--quiet', '--initial-branch=main');
    put(ALLOW, '{');
    commit('broken');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    allow(two, { route: 2 });
    expect(passes()).toContain('not compared with main (the file there is not JSON)');
    put(ALLOW, '{ "lines": [] }');
    commit('without its ceiling');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    allow(two, { route: 2 });
    expect(passes()).toContain('(the file there has no "lines" and "ceiling")');
  });
});
