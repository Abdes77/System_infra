// "Who can see this record?" (TUI02S12a): `/settings/access-explain?type=&record=` on the real client
// router with the real shell and the real English catalog. The API client is a fake that stands in
// for `access.viewers` and `access.explain`, whose judging is tested in packages/server.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  config: null as unknown,
  /** The answer of `access.viewers` for an input; a `code` in it is thrown. */
  viewers: null as unknown as (input: Record<string, unknown>) => unknown,
  explain: null as unknown as (input: Record<string, unknown>) => unknown,
  labels: {} as Record<string, string>,
  hold: '' as string,
  asked: [] as { name: string; input: unknown }[],
}));

function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    fake.asked.push({ name, input: structuredClone(input) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (fake.hold === name) await new Promise(() => {});
    const out = (): unknown => {
      switch (name) {
        case 'me.get':
          return fake.me;
        case 'config.resolved':
          return fake.config;
        case 'branding.get':
          return { name: 'Acme', logoUrl: null };
        case 'tenants.mine':
          return [];
        case 'members.list':
          return { members: [], invitations: [], seats: { used: 0, limit: null } };
        case 'access.viewers':
          return fake.viewers(input as Record<string, unknown>);
        case 'access.explain':
          return fake.explain(input as Record<string, unknown>);
        case 'records.labels': {
          const { ids } = input as { ids: string[] };
          return Object.fromEntries(
            ids.filter((id) => id in fake.labels).map((id) => [id, fake.labels[id]]),
          );
        }
        default:
          return { code: 'NOT_FOUND' };
      }
    };
    const result = out() as { code?: string; data?: unknown };
    if (result?.code !== undefined) {
      throw Object.assign(new Error(result.code), { code: result.code, data: result.data });
    }
    return structuredClone(result);
  };
  const call = (name: string): unknown =>
    new Proxy(() => {}, {
      apply: (_target, _self, args) => answer(name, args[0]),
      get: (_, part) =>
        typeof part === 'string' && part !== 'then' ? call(`${name}.${part}`) : undefined,
    });
  return new Proxy(
    {},
    { get: (_, name) => (typeof name === 'string' && name !== 'then' ? call(name) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const uuid = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const DEAL = uuid(1);
const STATE = uuid(3);
const RECORD = uuid(30);
const SALES = uuid(40);
const BRANCH = uuid(41);
const SELF = uuid(20);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const RESOLVED = {
  version: 1,
  config: {
    recordTypes: [
      {
        id: DEAL,
        key: 'deal',
        name: { en: 'Deal' },
        pluralName: { en: 'Deals' },
        fields: [
          {
            id: STATE,
            key: 'state',
            type: 'text',
            name: { en: 'State' },
            readonly: false,
            order: 1,
          },
        ],
      },
    ],
    navigation: [],
    pages: [],
    roles: [
      { id: SALES, key: 'sales', name: { en: 'Sales' } },
      { id: BRANCH, key: 'branch', name: { en: 'Branch manager' } },
    ],
    heldRoleIds: [],
    grants: {},
  },
};

const GRANTS = {
  customize: false,
  manageMembers: true,
  'config.edit.pages': false,
  'config.edit.data': false,
  'config.edit.workflows': false,
  'config.edit.roles': false,
  'config.publish': false,
};
const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: SELF, email: 'a@b.c', name: 'Alice' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: GRANTS,
    features: ['core', 'access.explain'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const text = en.access.viewers;
const explain = en.access.explain;

const member = (n: number, over: Record<string, unknown> = {}) => ({
  userId: uuid(100 + n),
  name: `Person ${n}`,
  email: `p${n}@acme.test`,
  visible: true as boolean | null,
  roleIds: [SALES],
  ...over,
});
const page = (members: unknown[], nextCursor: string | null = null) => ({ members, nextCursor });
const badCursor = {
  code: 'VALIDATION',
  data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] },
};

/** Every role reads under the condition "State is open", but the manager every record. */
const explained = () => ({
  roles: [
    {
      roleId: SALES,
      name: { en: 'Sales' },
      grants: [],
      actions: [
        {
          action: 'read',
          allow: true,
          condition: 'lines',
          conditions: [{ path: '', field: STATE, op: 'eq', values: [{ value: 'open' }] }],
          holds: true,
          branches: [],
        },
      ],
      variables: [],
      hidden: [],
      refusals: [],
    },
    {
      roleId: BRANCH,
      name: { en: 'Branch manager' },
      grants: [],
      actions: [
        {
          action: 'read',
          allow: true,
          condition: 'none',
          conditions: [],
          holds: true,
          branches: [],
        },
      ],
      variables: [],
      hidden: [],
      refusals: [],
    },
  ],
  total: {
    roleId: null,
    grants: [],
    actions: [
      {
        action: 'read',
        allow: true,
        condition: 'none',
        conditions: [],
        holds: true,
        branches: [],
      },
    ],
    variables: [],
    hidden: [],
    refusals: [],
  },
  record: { visible: true, fields: [] },
});

let mounted: { root: Root; host: HTMLElement } | null = null;

async function settle(n = 12): Promise<void> {
  for (let k = 0; k < n; k++) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

const LIST = `/settings/access-explain?type=${DEAL}&record=${RECORD}`;

async function mount(path = LIST) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => {
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(RouterProvider, { router }),
        ),
      ),
    );
  });
  await settle();
  return { host, router };
}

const main = () => mounted?.host.querySelector('main') as HTMLElement;
const said = () => main().textContent ?? '';
const rows = () => [...main().querySelectorAll<HTMLElement>('[data-viewer]')];
const cells = () =>
  rows().map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent).join(' | '));
const asked = () => fake.asked.filter((c) => c.name === 'access.viewers').map((c) => c.input);
const explains = () => fake.asked.filter((c) => c.name === 'access.explain').map((c) => c.input);
const alerts = () =>
  [...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent).join('|');
const statuses = () =>
  [...main().querySelectorAll('[role="status"]')].map((s) => s.textContent).join('|');
const button = (name: string) =>
  [...main().querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement;
async function press(name: string) {
  const found = button(name);
  found.focus();
  await act(async () => found.click());
  await settle();
}

compileAppFirst(() => import('../src/screens/settings.access-explain.tsx'));

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  );
  fake.me = meOf();
  fake.config = RESOLVED;
  fake.viewers = () => page([member(1)]);
  fake.explain = explained;
  fake.labels = { [RECORD]: 'Big deal' };
  fake.hold = '';
  fake.asked = [];
});

afterEach(async () => {
  await act(async () => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('who sees the list', () => {
  it.each([
    ['without the right', { grants: { ...GRANTS, manageMembers: false } }],
    ['without the feature', { features: ['core'] }],
  ])('is not found %s, and nothing is asked', async (_name, over) => {
    fake.me = meOf(over);
    await mount();
    expect(document.body.textContent).toContain('Page not found');
    expect(asked()).toEqual([]);
  });
});

describe('the list', () => {
  it('says each verdict with its roles, under the name of the record', async () => {
    fake.viewers = () =>
      page([
        member(1),
        member(2, { roleIds: [SALES, BRANCH] }),
        member(3, { roleIds: [] }),
        member(4, { visible: false, roleIds: [] }),
        member(5, { visible: null }),
        member(6, { name: '' }),
      ]);
    await mount();
    expect(cells()).toEqual([
      `Person 1 | ${text.can} | Sales`,
      `Person 2 | ${text.can} | Sales, Branch manager`,
      `Person 3 | ${text.can} | ${text.noSingleRole}`,
      `Person 4 | ${text.cannot} | `,
      `Person 5 | ${explain.depends} | `,
      `p6@acme.test | ${text.can} | Sales`,
    ]);
    expect(main().querySelector('h1')?.textContent).toBe(text.title);
    expect(main().querySelector('caption')?.textContent).toBe('Who can see Big deal');
    expect(asked()).toEqual([{ typeId: DEAL, recordId: RECORD }]);
    // Nothing is said of people the list does not hold.
    expect(button(text.more)).toBeUndefined();
    expect(said()).not.toContain(text.onlyYou);
    expect(said()).not.toMatch(UUID);
  });

  it('says each role’s reading rule once, from the first member who has it', async () => {
    fake.viewers = () =>
      page([member(1), member(2, { roleIds: [SALES, BRANCH] }), member(3, { visible: false })]);
    await mount();
    const rules = [...main().querySelectorAll('[data-slot="access-rules"] li[data-rule]')];
    expect(rules).toHaveLength(2);
    expect(rules[0]?.textContent).toContain('Sales');
    expect(rules[0]?.textContent).toContain('State is “open”');
    expect(rules[1]?.textContent).toContain('Branch manager');
    expect(rules[1]?.textContent).toContain(text.everyRecord);
    expect(explains()).toEqual([
      { userId: uuid(101), typeId: DEAL, recordId: RECORD },
      { userId: uuid(102), typeId: DEAL, recordId: RECORD },
    ]);
  });

  it('says that a rule could not be loaded, and keeps the list', async () => {
    fake.explain = () => ({ code: 'INTERNAL' });
    await mount();
    expect(said()).toContain(text.ruleFailed);
    expect(rows()).toHaveLength(1);
  });

  it('does not say "every record" of a role that gives nothing any more', async () => {
    fake.viewers = () => page([member(1, { roleIds: [BRANCH] })]);
    fake.explain = () => {
      const now = explained();
      Object.assign(now.roles[1]?.actions[0] ?? {}, { allow: false, holds: false });
      return now;
    };
    await mount();
    const rule = main().querySelector(`[data-rule="${BRANCH}"]`);
    expect(rule?.textContent).toBe(`Branch manager${text.ruleFailed}`);
  });

  it('has no rules where no role gives the record', async () => {
    fake.viewers = () => page([member(1, { visible: false, roleIds: [] })]);
    await mount();
    expect(main().querySelector('[data-slot="access-rules"]')).toBeNull();
    expect(explains()).toEqual([]);
  });

  it('reads "this record" where its name is not given', async () => {
    fake.labels = {};
    await mount();
    expect(main().querySelector('caption')?.textContent).toBe('Who can see this record');
    expect(said()).not.toMatch(UUID);
  });

  it('says that nobody but the reader can see it', async () => {
    fake.viewers = () =>
      page([member(1, { userId: SELF }), member(2, { visible: false, roleIds: [] })]);
    await mount();
    expect(said()).toContain(text.onlyYou);
    // The list holds members alone: a customer, or whoever has a public link, may see it too.
    expect(text.onlyYou).toBe('No other member can see this record.');
    expect(said()).toContain('people with a public link, are not listed');
  });

  it('is loading until the first page is there', async () => {
    fake.hold = 'access.viewers';
    const { router } = await mount('/settings/access-explain');
    await act(async () => router.history.push(LIST));
    await settle();
    expect(main().querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(rows()).toEqual([]);
  });

  it('says one sentence for a record that is gone or not visible', async () => {
    fake.viewers = () => ({ code: 'NOT_FOUND' });
    await mount();
    expect(said()).toContain(explain.notHere);
    expect(rows()).toEqual([]);
    expect(said()).not.toMatch(UUID);
  });

  it('says that it could not be loaded, and tries again', async () => {
    let fail = true;
    fake.viewers = () => (fail ? { code: 'INTERNAL' } : page([member(1)]));
    await mount();
    expect(alerts()).toContain(text.loadFailed);
    fail = false;
    await press(en.common.tryAgain);
    expect(rows()).toHaveLength(1);
  });

  it('is one column on a phone, the name above verdict and roles', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: true,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    vi.stubGlobal('innerWidth', 390);
    await mount();
    expect(rows()[0]?.querySelectorAll('td')).toHaveLength(1);
    expect(rows()[0]?.textContent).toBe(`Person 1${text.can}Sales`);
  });
});

describe('more pages', () => {
  it('follows the cursor alone, past a short and an empty page', async () => {
    fake.viewers = (input) =>
      input.cursor === 'b'
        ? page([], 'c')
        : input.cursor === 'c'
          ? page([member(2)])
          : page([], 'b');
    await mount();
    // Empty, but with a cursor: not the end.
    expect(said()).not.toContain(text.empty);
    expect(rows()).toEqual([]);
    await press(text.more);
    expect(rows()).toEqual([]);
    await press(text.more);
    expect(rows()).toHaveLength(1);
    expect(statuses()).toContain('1 more person shown.');
    expect(button(text.more)).toBeUndefined();
    expect(asked()).toEqual([
      { typeId: DEAL, recordId: RECORD },
      { typeId: DEAL, recordId: RECORD, cursor: 'b' },
      { typeId: DEAL, recordId: RECORD, cursor: 'c' },
    ]);
  });

  it('is empty only without members and without a cursor', async () => {
    fake.viewers = () => page([]);
    await mount();
    expect(said()).toContain(text.empty);
  });

  it('shows two pages, also when a member left between them', async () => {
    fake.viewers = (input) =>
      input.cursor ? page([member(2), member(3)]) : page([member(1), member(2)], 'b');
    await mount();
    await press(text.more);
    expect(rows().map((r) => r.querySelector('a')?.textContent)).toEqual([
      'Person 1',
      'Person 2',
      'Person 3',
    ]);
    expect(statuses()).toContain('1 more person shown.');
  });

  it('reads the list again once when the cursor is refused, and shows no error', async () => {
    fake.viewers = (input) => (input.cursor ? badCursor : page([member(1)], 'b'));
    await mount();
    await press(text.more);
    expect(alerts()).toBe('');
    expect(rows()).toHaveLength(1);
    expect(asked().map((i) => (i as { cursor?: string }).cursor)).toEqual([
      undefined,
      'b',
      undefined,
    ]);
    // Refused again with no page between: an error with "Try again".
    await press(text.more);
    expect(alerts()).toContain(text.loadFailed);
    expect(button(en.common.tryAgain)).not.toBeUndefined();
  });

  it('shows any other refusal as an error, and tries the page again', async () => {
    let fail = true;
    fake.viewers = (input) =>
      input.cursor ? (fail ? { code: 'INTERNAL' } : page([member(2)])) : page([member(1)], 'b');
    await mount();
    await press(text.more);
    expect(alerts()).toContain(text.loadFailed);
    expect(rows()).toHaveLength(1);
    fail = false;
    await press(en.common.tryAgain);
    expect(rows()).toHaveLength(2);
    expect(alerts()).toBe('');
  });
});

describe('one person of the list', () => {
  it('is opened with the record, and back leads to the same place', async () => {
    fake.viewers = (input) => (input.cursor ? page([member(2)]) : page([member(1)], 'b'));
    const { router } = await mount();
    await press(text.more);
    const link = rows()[1]?.querySelector('a') as HTMLAnchorElement;
    const to = `?member=${uuid(102)}&type=${DEAL}&record=${RECORD}`;
    expect(link.getAttribute('href')).toBe(`/settings/access-explain${to}`);
    link.focus();
    await act(async () => link.click());
    await settle();
    expect(window.location.search).toBe(to);
    expect(main().querySelector('h1')?.textContent).toBe(explain.title);
    expect(explains().at(-1)).toEqual({ userId: uuid(102), typeId: DEAL, recordId: RECORD });
    await act(async () => router.history.back());
    await settle();
    await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
    expect(rows()).toHaveLength(2);
    expect(document.activeElement).toBe(rows()[1]?.querySelector('a'));
  });

  it('is forgotten with everything else when the reader signs out', async () => {
    const { router } = await mount();
    await act(async () => rows()[0]?.querySelector('a')?.click());
    await settle();
    const { queryClient } = await import('../src/api.ts');
    // What `signOut` does; then somebody else opens the same list.
    await act(async () => queryClient.clear());
    await act(async () => router.history.push(LIST));
    await settle();
    await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
    expect(rows()).toHaveLength(1);
    expect(document.activeElement).not.toBe(rows()[0]?.querySelector('a'));
  });
});
