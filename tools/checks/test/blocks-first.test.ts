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
    rmSync(join(root, ALLOW));
    expect(failures()[0]).toContain(`${ALLOW}: cannot be read`);
  });
});
