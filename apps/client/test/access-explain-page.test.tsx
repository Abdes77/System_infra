// `/settings/access-explain` for one person (TUI02S11): the page on the real client router with the
// real shell and the real English catalog. The API client is a fake that stands in for the server,
// whose own rules (who is let in, what is hidden, how a rule is judged) are tested in
// packages/server; the page says what it answers and works out nothing itself.
import { readFileSync } from 'node:fs';
import { actionPolicy, buildAccessPolicy, namedRule } from '@erp/permissions';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Lookups = 'answer' | 'fail' | 'absent';

const fake = vi.hoisted(() => ({
  me: null as unknown,
  config: null as unknown,
  members: [] as unknown[],
  membersFail: false,
  /** The answer of `access.explain` for an input; a `code` in it is thrown. */
  explain: null as unknown as (input: Record<string, unknown>) => unknown,
  lookups: 'answer' as 'answer' | 'fail' | 'absent',
  names: {} as Record<string, string>,
  /** A call that never answers. */
  hold: '' as string,
  asked: [] as { name: string; input: unknown }[],
}));

/** The fake `api`: `api.<group>.<procedure>(input)`. */
function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    fake.asked.push({ name, input: structuredClone(input) });
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (fake.hold === name) await new Promise(() => {});
    const fail = (code: string, data?: unknown): never => {
      throw Object.assign(new Error(code), { code, data });
    };
    const lookup = <V,>(found: () => V, nothing: V): V => {
      if (fake.lookups === 'fail') return fail('INTERNAL');
      return fake.lookups === 'absent' ? nothing : found();
    };
    const named = (ids: string[]) => ids.filter((id) => id in fake.names);
    switch (name) {
      case 'me.get':
        return structuredClone(fake.me);
      case 'config.resolved':
        return structuredClone(fake.config);
      case 'branding.get':
        return { name: 'Acme', logoUrl: null };
      case 'tenants.mine':
        return [];
      case 'members.list':
        if (fake.membersFail) return fail('INTERNAL');
        return {
          members: structuredClone(fake.members),
          invitations: [],
          seats: { used: fake.members.length, limit: null },
        };
      case 'access.explain': {
        const out = fake.explain(input as Record<string, unknown>) as { code?: string };
        if (out.code !== undefined) return fail(out.code);
        return structuredClone(out);
      }
      case 'org.unitsList':
        return lookup(
          () => ({
            units: Object.entries(fake.names).map(([id, unit]) => ({
              id,
              name: { en: unit },
              archived: unit === 'South',
            })),
          }),
          { units: [] },
        );
      case 'people.list': {
        const { ids } = input as { ids: string[] };
        return lookup(() => ({ people: named(ids).map((id) => ({ id, name: fake.names[id] })) }), {
          people: [],
        });
      }
      case 'records.labels': {
        const { ids } = input as { ids: string[] };
        return lookup<Record<string, string | undefined>>(
          () => Object.fromEntries(named(ids).map((id) => [id, fake.names[id]])),
          {},
        );
      }
      default:
        return fail('NOT_FOUND');
    }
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
const COMPANY = uuid(2);
const STATE = uuid(3);
const BRANCH = uuid(4);
const CUSTOMER = uuid(5);
const HANDLER = uuid(6);
const PHONE = uuid(7);
const NORTH = uuid(10);
const SOUTH = uuid(11);
const ACME = uuid(12);
const KIM = uuid(13);
const ALICE = uuid(20);
const BOB = uuid(21);
const DEAL_RECORD = uuid(30);
const ROLE = uuid(40);
const OTHER_ROLE = uuid(41);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const field = (id: string, type: string, name: string, more: object = {}) => ({
  id,
  key: name.toLowerCase(),
  type,
  name: { en: name },
  readonly: false,
  order: 1,
  ...more,
});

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
          field(STATE, 'text', 'State'),
          field(BRANCH, 'orgUnit', 'Branch'),
          field(CUSTOMER, 'reference', 'Company', { targetTypeId: COMPANY }),
          field(HANDLER, 'user', 'Handler'),
          field(PHONE, 'text', 'Phone'),
        ],
      },
      {
        id: COMPANY,
        key: 'company',
        name: { en: 'Company' },
        pluralName: { en: 'Companies' },
        fields: [],
      },
    ],
    navigation: [],
    pages: [],
    roles: [{ id: ROLE, key: 'sales', name: { en: 'Sales' } }],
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
    user: { id: ALICE, email: 'a@b.c', name: 'Alice' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: GRANTS,
    features: ['core', 'access.explain', 'org.units'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const text = en.access.explain;

// ---------- answers ----------

const action = (name: string, over: Record<string, unknown> = {}) => ({
  action: name,
  allow: true,
  condition: 'none',
  conditions: [] as unknown[],
  holds: null as boolean | null,
  branches: [] as unknown[],
  ...over,
});
const line = (of: string | null, op: string, values: unknown[] | null, path = '') => ({
  path,
  field: of,
  op,
  values,
});
const roleOf = (over: Record<string, unknown> = {}) => ({
  roleId: ROLE as string | null,
  key: 'sales',
  name: { en: 'Sales' },
  grants: [] as string[],
  actions: [action('read')],
  variables: [] as unknown[],
  hidden: [] as unknown[],
  refusals: [] as unknown[],
  ...over,
});
/** One role and the total that says the same. */
const answerOf = (role = roleOf(), more: Record<string, unknown> = {}) => ({
  roles: [role],
  total: { ...role, roleId: null, name: undefined, key: undefined },
  ...more,
});

// ---------- the page ----------

let mounted: { root: Root; host: HTMLElement } | null = null;

async function settle(n = 12): Promise<void> {
  for (let k = 0; k < n; k++) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

const at = (query: string) => `/settings/access-explain${query}`;
const person = (more = '') => at(`?member=${BOB}${more}`);

async function mount(path = person()) {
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

const page = () => mounted?.host.querySelector('main') as HTMLElement;
const said = () => page().textContent ?? '';
const calls = (name: string) => fake.asked.filter((c) => c.name === name);
const inputs = (name: string) => calls(name).map((c) => c.input);
/** The words of the answer for an action in the result table. */
const result = (name: string) =>
  page().querySelector(`[data-slot="access-result"] [data-action="${name}"]`) as HTMLElement;
const verdict = (name: string) =>
  result(name).querySelector('[data-slot="access-verdict"]')?.textContent ??
  result(name).textContent;
const card = (roleId = ROLE) => page().querySelector(`[data-role="${roleId}"]`) as HTMLElement;
const cardAction = (name: string, roleId = ROLE) =>
  card(roleId).querySelector(`[data-action="${name}"]`) as HTMLElement;

async function choose(label: string, value: string) {
  const found = [...page().querySelectorAll('label')].find((l) => l.textContent === label);
  const select = document.getElementById(found?.htmlFor ?? '') as HTMLSelectElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

compileAppFirst(
  () => import('../src/screens/settings.access-explain.tsx'),
  () => import('../src/views/settings/members.tsx'),
);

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
  fake.members = [
    { userId: ALICE, email: 'alice@acme.test', name: 'Alice', roleIds: [] },
    { userId: BOB, email: 'bob@acme.test', name: 'Bob', roleIds: [ROLE] },
  ];
  fake.membersFail = false;
  fake.explain = () => answerOf();
  fake.lookups = 'answer';
  fake.names = { [NORTH]: 'North', [SOUTH]: 'South', [ACME]: 'Acme', [KIM]: 'Kim' };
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

describe('who sees the page', () => {
  it.each([
    ['without the right', { grants: { ...GRANTS, manageMembers: false } }],
    ['without the feature', { features: ['core'] }],
  ])('is not found %s, and nothing is asked', async (_name, over) => {
    fake.me = meOf(over);
    await mount();
    expect(document.body.textContent).toContain('Page not found');
    expect([calls('access.explain').length, calls('members.list').length]).toEqual([0, 0]);
  });

  it.each([
    [['core', 'access.explain'], 1],
    [['core'], 0],
  ])('has its button on the members page with the features %j', async (features, buttons) => {
    fake.me = meOf({ features });
    await mount('/settings/members');
    const links = [...page().querySelectorAll('[data-member="bob@acme.test"] a')];
    expect(links).toHaveLength(buttons);
    if (buttons === 0) return;
    expect(links[0]?.textContent).toBe(text.open);
    expect(links[0]?.getAttribute('aria-label')).toBe('Check access of Bob');
    expect(links[0]?.getAttribute('href')).toBe(person());
  });
});

describe('choosing', () => {
  it('asks for a person first, and writes each choice to the address', async () => {
    const { router } = await mount(at(''));
    expect(said()).toContain(text.pickFirst);
    expect(calls('access.explain')).toEqual([]);
    await choose(text.person, BOB);
    expect(window.location.search).toBe(`?member=${BOB}`);
    // Without a type in the address, the first one the reader sees.
    expect(inputs('access.explain')).toEqual([{ userId: BOB, typeId: DEAL }]);
    await choose(text.type, COMPANY);
    expect(window.location.search).toBe(`?member=${BOB}&type=${COMPANY}`);
    expect(inputs('access.explain').at(-1)).toEqual({ userId: BOB, typeId: COMPANY });
    await act(async () => router.history.back());
    await settle();
    expect(window.location.search).toBe(`?member=${BOB}`);
  });

  it('asks anew when the page is opened again: a role may have changed since', async () => {
    const { router } = await mount();
    expect(verdict('read')).toBe(text.yes);
    await act(async () => router.history.push('/settings/members'));
    await settle();
    fake.explain = () => answerOf(roleOf({ actions: [action('read', { allow: false })] }));
    await act(async () => router.history.push(person()));
    await settle();
    expect(calls('access.explain')).toHaveLength(2);
    expect(verdict('read')).toBe(text.no);
  });

  it('reads the choice from the address, a record with its name', async () => {
    fake.names = { [DEAL_RECORD]: 'Big deal' };
    fake.explain = () =>
      answerOf(roleOf({ actions: [action('read', { holds: true })] }), {
        record: { visible: true, fields: [] },
      });
    await mount(person(`&type=${DEAL}&record=${DEAL_RECORD}`));
    expect(inputs('access.explain')).toEqual([
      { userId: BOB, typeId: DEAL, recordId: DEAL_RECORD },
    ]);
    expect(page().querySelector('[data-slot="access-record"]')?.textContent).toBe(
      'Record: Big deal',
    );
    const list = [...page().querySelectorAll('a')].find(
      (a) => a.textContent === en.access.viewers.title,
    );
    expect(list?.getAttribute('href')).toBe(at(`?type=${DEAL}&record=${DEAL_RECORD}`));
    // Another type has other records.
    await choose(text.type, COMPANY);
    expect(window.location.search).toBe(`?member=${BOB}&type=${COMPANY}`);
  });
});

describe('the states', () => {
  it('is loading until the answer is there', async () => {
    fake.hold = 'access.explain';
    window.history.replaceState(null, '', at(''));
    await mount(at(''));
    await choose(text.person, BOB);
    expect(page().querySelector('[data-slot="page-state"] [data-slot="skeleton"]')).not.toBeNull();
    expect(page().querySelector('[data-slot="access-result"]')).toBeNull();
  });

  it('says that the access could not be loaded, and tries again', async () => {
    let fail = true;
    fake.explain = () => (fail ? { code: 'INTERNAL' } : answerOf());
    await mount();
    expect(page().querySelector('[role="alert"]')?.textContent).toContain(text.loadFailed);
    fail = false;
    const again = [...page().querySelectorAll('button')].find(
      (b) => b.textContent === en.common.tryAgain,
    );
    await act(async () => again?.click());
    await settle();
    expect(verdict('read')).toBe(text.yes);
  });

  it('says that the people could not be loaded beside an answer, and tries again', async () => {
    fake.membersFail = true;
    await mount();
    expect(result('read')).not.toBeNull();
    expect(page().querySelector('[role="alert"]')?.textContent).toContain(en.common.loadFailed);
    fake.membersFail = false;
    const again = [...page().querySelectorAll('button')].find(
      (b) => b.textContent === en.common.tryAgain,
    );
    await act(async () => again?.click());
    await settle();
    expect(page().querySelector('[role="alert"]')).toBeNull();
    expect([...page().querySelectorAll('select')][0]?.value).toBe(BOB);
  });

  it('says one sentence for what is not here, also for a member removed meanwhile', async () => {
    let gone = false;
    fake.explain = () => (gone ? { code: 'NOT_FOUND' } : answerOf());
    await mount();
    expect(result('read')).not.toBeNull();
    gone = true;
    fake.members = [fake.members[0]];
    await choose(text.type, COMPANY);
    expect(said()).toContain(text.notHere);
    expect(page().querySelector('[data-slot="access-result"]')).toBeNull();
    expect(said()).not.toMatch(UUID);
  });

  it('says that a person without a role sees nothing', async () => {
    fake.explain = () => ({ roles: [], total: roleOf({ actions: [] }) });
    await mount();
    expect(said()).toContain(text.noRole);
    expect(page().querySelector('[data-slot="access-result"]')).toBeNull();
  });

  it('says that no record of a type is seen where nothing lets them read it', async () => {
    fake.explain = () => answerOf(roleOf({ actions: [action('read', { allow: false })] }));
    await mount();
    expect(said()).toContain(text.noRead);
    expect(verdict('read')).toBe(text.no);
  });
});

describe('the answers', () => {
  const ON_RECORD = [
    [true, true, 'yes'],
    [true, false, 'no'],
    [true, null, 'depends'],
    [false, true, 'no'],
    [false, false, 'no'],
    [false, null, 'no'],
  ] as const;

  it.each(ON_RECORD)(
    'about a record: allow %s and holds %s reads "%s"',
    async (allow, holds, key) => {
      fake.explain = () =>
        answerOf(roleOf({ actions: [action('read', { allow, holds })] }), {
          record: { visible: holds, fields: [] },
        });
      await mount(person(`&type=${DEAL}&record=${DEAL_RECORD}`));
      expect(verdict('read')).toBe(text[key]);
      expect(cardAction('read').querySelector('[data-slot="access-verdict"]')?.textContent).toBe(
        text[key],
      );
      // The roles that give it, only under a yes; "No role" only under a no.
      const by = result('read').querySelectorAll('td')[1]?.textContent;
      expect(by).toBe(
        { yes: 'Sales', no: `—${text.noRoleGives}`, depends: `—${text.depends}` }[key],
      );
    },
  );

  it('says "through several roles together" where no role gives it alone', async () => {
    const role = roleOf({ actions: [action('read', { holds: false })] });
    fake.explain = () => ({
      roles: [role],
      total: roleOf({ roleId: null, actions: [action('read', { holds: true })] }),
      record: { visible: true, fields: [] },
    });
    await mount(person(`&type=${DEAL}&record=${DEAL_RECORD}`));
    expect(result('read').textContent).toContain(text.together);
  });

  it('does not say that no role gives it alone where that depends on something unseen', async () => {
    const hidden = roleOf({ actions: [action('read', { holds: null })] });
    const other = roleOf({ roleId: OTHER_ROLE, actions: [action('read', { holds: false })] });
    fake.explain = () => ({
      roles: [hidden, other],
      total: roleOf({ roleId: null, actions: [action('read', { holds: true })] }),
      record: { visible: true, fields: [] },
    });
    await mount(person(`&type=${DEAL}&record=${DEAL_RECORD}`));
    expect(verdict('read')).toBe(text.yes);
    expect(result('read').textContent).toContain(text.roleDepends);
    expect(result('read').textContent).not.toContain(text.together);
  });

  it('beside a record says of "Create" what holds for the type, with the role that gives it', async () => {
    // May create and read nothing: the server's `holds` of `create` asks for reading this record.
    const creator = roleOf({
      actions: [
        action('read', { allow: false, holds: false }),
        action('create', {
          condition: 'lines',
          holds: false,
          branches: [{ field: CUSTOMER, holds: false }],
        }),
        action('update', { holds: false }),
      ],
    });
    const reader = roleOf({
      roleId: OTHER_ROLE,
      name: { en: 'Reader' },
      actions: [
        action('read', { holds: true }),
        action('create', { allow: false, holds: false }),
        action('update', { allow: false, holds: false }),
      ],
    });
    let sees = true;
    fake.explain = () => ({
      roles: [creator, reader],
      total: roleOf({
        roleId: null,
        actions: [
          action('read', { holds: sees }),
          action('create', { condition: 'lines', holds: sees }),
          action('update', { holds: sees }),
        ],
      }),
      record: { visible: sees, fields: [] },
    });
    const { router } = await mount(person(`&type=${DEAL}&record=${DEAL_RECORD}`));
    expect(verdict('create')).toBe(text.some);
    expect(result('create').querySelectorAll('td')[1]?.textContent).toBe('Sales');
    expect(cardAction('create').textContent).toBe(
      `Create: ${text.some}linked through Company, when the person may see that Company`,
    );
    // To change this one takes the right of one role and the reading of the other.
    expect(verdict('update')).toBe(text.yes);
    expect(result('update').textContent).toContain(text.together);
    // Also where this record is not one they may read.
    sees = false;
    await act(async () =>
      router.history.push(person(`&type=${DEAL}&record=${DEAL_RECORD.replace(/0$/, '1')}`)),
    );
    await settle();
    expect(verdict('update')).toBe(text.no);
    expect(verdict('create')).toBe(text.some);
  });

  const LINES = { condition: 'lines', conditions: [line(STATE, 'eq', [{ value: 'open' }])] };
  it.each([
    ['every record', {}, ['yes', 'yes', 'yes', 'some', 'other']],
    ['some records', LINES, ['some', 'yes', 'some', 'some', 'other']],
    ['what cannot be shown', { condition: 'other' }, ['other', 'yes', 'other', 'other', 'other']],
    ['nothing', { allow: false }, ['no', 'yes', 'no', 'no', 'no']],
  ])('about a type promises no more than reading, which reaches %s', async (_name, read, said) => {
    const actions = [
      action('read', read),
      action('create'),
      action('update'),
      action('delete', LINES),
      action('approve', { condition: 'other' }),
    ];
    fake.explain = () => answerOf(roleOf({ actions }));
    await mount();
    expect(actions.map((a) => verdict(a.action))).toEqual(said.map((key) => text[key]));
    expect(page().textContent?.includes(text.needsRead)).toBe(said[2] !== 'yes');
  });

  it('about a type names beside "Yes" the roles that say yes, or that it takes several', async () => {
    const some = { condition: 'lines', conditions: [line(STATE, 'eq', [{ value: 'open' }])] };
    const sales = roleOf({ actions: [action('read', some), action('approve', { allow: false })] });
    const manager = roleOf({
      roleId: OTHER_ROLE,
      name: { en: 'Branch manager' },
      actions: [action('read'), action('approve', { allow: false })],
    });
    fake.explain = () => ({
      roles: [sales, manager],
      total: roleOf({ roleId: null, actions: [action('read'), action('approve')] }),
    });
    await mount();
    const by = (name: string) => result(name).querySelectorAll('td')[1]?.textContent;
    expect(by('read')).toBe('Branch manager');
    expect(verdict('approve')).toBe(text.yes);
    expect(by('approve')).toBe(text.together);
  });

  it('about a type, without a record in the answer', async () => {
    fake.explain = () =>
      answerOf(
        roleOf({
          actions: [
            action('read'),
            action('update', {
              condition: 'lines',
              conditions: [line(STATE, 'eq', [{ value: 'open' }])],
            }),
            action('delete', { allow: false }),
            action('export', { condition: 'other' }),
            action('approve'),
          ],
        }),
      );
    await mount();
    expect(verdict('read')).toBe(text.yes);
    expect(verdict('update')).toBe(text.some);
    expect(verdict('delete')).toBe(text.no);
    expect(verdict('export')).toBe(text.other);
    expect(result('read').querySelector('th')?.textContent).toBe('Read');
    expect(result('export').querySelector('th')?.textContent).toBe('Export (CSV and PDF)');
    expect(result('approve').querySelector('th')?.textContent).toBe('approve');
    expect(cardAction('update').textContent).toContain('State is “open”');
    expect(page().querySelector('caption')?.textContent).toBe('What this person may do with Deals');
  });

  it.each(['none', 'lines', 'other'])(
    'says "No" for allow false with the condition %s, and shows the refusal',
    async (condition) => {
      const conditions = condition === 'lines' ? [line(STATE, 'eq', [{ value: 'open' }])] : [];
      fake.explain = () =>
        answerOf(
          roleOf({
            actions: [action('read', { allow: false, condition, conditions, holds: true })],
            refusals: condition === 'none' ? [] : [{ action: 'read', code: 'condition_broken' }],
          }),
          { record: { visible: false, fields: [] } },
        );
      await mount(person(`&type=${DEAL}&record=${DEAL_RECORD}`));
      expect(verdict('read')).toBe(text.no);
      expect(cardAction('read').textContent).toContain(`Read: ${text.no}`);
      expect(cardAction('read').textContent).not.toContain('Yes');
      expect(card().querySelectorAll('[role="alert"]')).toHaveLength(condition === 'none' ? 0 : 1);
      // The card has it: it is not said twice.
      expect(said().split(text.refusal.condition_broken)).toHaveLength(
        condition === 'none' ? 1 : 2,
      );
    },
  );

  it('says both refusals with what to do, also one of the roles together alone', async () => {
    const role = roleOf({
      actions: [action('read', { allow: false }), action('update', { allow: false })],
      refusals: [{ action: 'read', code: 'too_many_ids' }],
    });
    fake.explain = () => ({
      roles: [role],
      total: roleOf({
        roleId: null,
        actions: role.actions,
        refusals: [
          { action: 'read', code: 'too_many_ids' },
          { action: 'update', code: 'condition_broken' },
        ],
      }),
    });
    await mount();
    expect(card().textContent).toContain('Read: this rule allows nothing.');
    expect(card().textContent).toContain(text.refusal.too_many_ids);
    expect(said()).toContain('Update: these roles together allow nothing.');
    expect(said()).toContain(text.refusal.condition_broken);
    expect(said()).not.toContain('Read: these roles together');
  });

  it.each(['and', 'or'])('never shows an empty "%s" as a yes', async () => {
    fake.explain = () => answerOf(roleOf({ actions: [action('read', { condition: 'other' })] }));
    await mount();
    expect(verdict('read')).toBe(text.other);
    expect(cardAction('read').textContent).not.toContain('Yes');
    expect(cardAction('read').querySelector('[data-slot="access-other"]')?.textContent).toBe(
      text.other,
    );
  });

  it('adds what cannot be shown to the lines that are', async () => {
    fake.explain = () =>
      answerOf(
        roleOf({
          actions: [
            action('read', {
              condition: 'other',
              conditions: [line(STATE, 'eq', [{ value: 'open' }], 'and.0')],
              branches: [{ field: CUSTOMER, holds: null }],
            }),
          ],
        }),
      );
    await mount();
    const read = cardAction('read').textContent ?? '';
    expect(read).toContain('State is “open”');
    expect(read).toContain('linked through Company');
    expect(read).toContain(text.andOther);
    expect(read).not.toContain('Yes');
  });
});

describe('the words of a role', () => {
  it('says the actions of an invoice in words, one of the workspace by its key, and what is not listed', async () => {
    fake.explain = () =>
      answerOf(roleOf({ actions: ['read', 'post', 'pay', 'approve'].map((key) => action(key)) }));
    await mount();
    const named = [...card().querySelectorAll('[data-action] .font-semibold')];
    expect(named.map((n) => n.textContent)).toEqual([
      'Read',
      'Issue invoices and credit notes',
      'Record and void payments',
      'approve',
    ]);
    expect(said()).toContain('This page does not list the pages, data sources, workflows');
  });

  it('names a unit and a company: "Branch is North", "Company is Acme"', async () => {
    fake.explain = () =>
      answerOf(
        roleOf({
          actions: [
            action('read', {
              condition: 'lines',
              conditions: [
                line(BRANCH, 'eq', [{ value: NORTH }], 'and.0'),
                line(CUSTOMER, 'eq', [{ value: ACME }], 'and.1'),
                line(HANDLER, 'eq', [{ value: KIM }], 'and.2'),
                line(BRANCH, 'ne', [{ value: SOUTH }], 'and.3'),
              ],
            }),
          ],
        }),
      );
    await mount();
    const read = cardAction('read').textContent ?? '';
    expect(read).toContain('Branch is North');
    expect(read).toContain('Company is Acme');
    expect(read).toContain('Handler is Kim');
    expect(read).toContain('Branch is not South (archived)');
    expect(inputs('records.labels')).toEqual([{ typeId: COMPANY, ids: [ACME] }]);
    expect(inputs('people.list')).toEqual([{ ids: [KIM] }]);
  });

  it('asks for no units in a workspace without them', async () => {
    fake.me = meOf({ features: ['core', 'access.explain'] });
    fake.explain = () =>
      answerOf(
        roleOf({
          actions: [
            action('read', {
              condition: 'lines',
              conditions: [line(BRANCH, 'eq', [{ value: NORTH }])],
            }),
          ],
        }),
      );
    await mount();
    expect(calls('org.unitsList')).toEqual([]);
    expect(said()).not.toMatch(UUID);
    // Nobody looked: the page does not say that the unit is gone.
    expect(said()).toContain('Branch is a name that could not be loaded');
  });

  it.each<[Lookups, string]>([
    ['answer', 'Branch is North'],
    ['fail', 'Branch is a name that could not be loaded'],
    ['absent', 'Branch is a unit that is not here any more'],
  ])('holds no id in its text when every lookup does "%s"', async (mode, words) => {
    fake.lookups = mode;
    const read = action('read', {
      condition: 'lines',
      conditions: [
        line(BRANCH, 'eq', [{ value: NORTH }], 'and.0'),
        line(CUSTOMER, 'in', [{ value: ACME }, { value: uuid(99) }], 'and.1'),
        line(HANDLER, 'eq', [{ value: KIM }], 'and.2'),
        line('id', 'ne', [{ value: DEAL_RECORD }], 'and.3'),
        line('gone', 'eq', [{ value: NORTH }], 'and.4'),
        line(null, 'eq', null, 'and.5'),
        line(CUSTOMER, 'eq', [{ value: null }], 'and.6'),
        line(HANDLER, 'eq', [{ var: 'user.unknown' }], 'and.7'),
      ],
      branches: [
        { field: uuid(98), holds: true, action: 'update' },
        { field: null, holds: null },
      ],
      holds: true,
    });
    fake.explain = () =>
      answerOf(
        roleOf({
          actions: [read],
          hidden: [{ field: uuid(97), reason: 'explicit' }, { field: null }],
        }),
        { record: { visible: true, fields: [{ field: null, visible: true }] } },
      );
    await mount(person(`&type=${DEAL}&record=${DEAL_RECORD}`));
    expect(said()).toContain(words);
    expect(said()).toContain('a field you cannot see');
    expect(said()).toContain('a record you cannot see');
    expect(said()).not.toMatch(UUID);
    for (const node of page().querySelectorAll('[aria-label], [title]')) {
      expect(`${node.getAttribute('aria-label')} ${node.getAttribute('title')}`).not.toMatch(UUID);
    }
  });

  it('marks each link of a record, and names what an update link asks for', async () => {
    fake.explain = () =>
      answerOf(
        roleOf({
          actions: [
            action('read', {
              condition: 'lines',
              holds: true,
              branches: [
                { field: CUSTOMER, holds: true, action: 'update' },
                { field: CUSTOMER, holds: false },
                { field: null, holds: null },
              ],
            }),
          ],
        }),
        { record: { visible: true, fields: [] } },
      );
    await mount(person(`&type=${DEAL}&record=${DEAL_RECORD}`));
    const links = [...cardAction('read').querySelectorAll('[data-slot="access-links"] li')];
    expect(links.map((l) => l.textContent)).toEqual([
      `linked through Company, when the person may change that Company (${text.linkYes})`,
      `linked through Company, when the person may see that Company (${text.linkNo})`,
      `linked through a field you cannot see (${text.linkDepends})`,
    ]);
    expect(cardAction('read').textContent).toContain(text.anyLink);
    // `false` also stands for a link that is there and gives nothing: the words claim no more.
    expect([text.linkYes, text.linkNo].join()).not.toContain('linked');
  });

  it('says how many the names stand for, none and more than 10,000 too', async () => {
    fake.explain = () =>
      answerOf(
        roleOf({
          variables: [
            { name: 'user.orgUnits', size: 0 },
            { name: 'user.orgUnitsBelow', size: 3 },
            { name: 'user.colleagues', size: 10_001 },
            { name: 'user.primaryOrgUnit', size: 1 },
          ],
        }),
      );
    await mount();
    const sizes = [...card().querySelectorAll('[data-slot="access-sizes"] li')];
    expect(sizes.map((s) => s.textContent)).toEqual([
      "the person's units: 0 units",
      "the person's units and the units below: 3 units",
      "the person's colleagues: more than 10,000 people",
      "the person's primary unit: 1 unit",
    ]);
  });

  it('says the names of a condition of the person, never as "me" and "my", which is the reader', async () => {
    const { ROLE_VARIABLES } = await import('@erp/permissions');
    const variables = ['user.id', ...ROLE_VARIABLES.map((v) => v.name)];
    fake.explain = () =>
      answerOf(
        roleOf({
          actions: [
            action('read', {
              condition: 'lines',
              conditions: variables.map((name, i) =>
                line(HANDLER, 'in', [{ var: name }], `or.${i}`),
              ),
            }),
          ],
          variables: ROLE_VARIABLES.map((v) => ({ name: v.name, size: 1 })),
        }),
      );
    await mount();
    const words = card().textContent ?? '';
    expect(words).toContain('Handler is one of the person');
    expect(words).toContain("Handler is one of the person's units");
    expect(words).toContain("the person's groups: 1 group");
    expect(words).not.toMatch(/\b(me|my)\b/);
    expect(words).not.toContain(en.builder.condition.gone.variable);
  });

  it('promises no record where a condition may hold on none or on all of them', async () => {
    // Somebody in no unit: "one of their units" holds on nothing, "not one of them" on everything.
    fake.explain = () =>
      answerOf(
        roleOf({
          actions: [
            action('read', {
              condition: 'lines',
              conditions: [line(BRANCH, 'in', [{ var: 'user.orgUnits' }])],
            }),
          ],
          variables: [{ name: 'user.orgUnits', size: 0 }],
        }),
      );
    await mount();
    expect(verdict('read')).toBe('Only under a condition');
    expect(card().textContent).toContain("the person's units: 0 units");
  });

  const OPEN = { condition: 'lines', conditions: [line(STATE, 'eq', [{ value: 'open' }])] };
  const LINKED = { condition: 'lines', branches: [{ field: CUSTOMER, holds: null }] };
  const CHANGES = {
    condition: 'lines',
    branches: [{ field: CUSTOMER, holds: null, action: 'update' }],
  };
  it.each([
    ['one by links, one by a condition', LINKED, OPEN, true],
    ['two different links', LINKED, CHANGES, true],
    ['the same links', LINKED, LINKED, false],
    ['two conditions', OPEN, { ...OPEN, conditions: [line(STATE, 'eq', [])] }, false],
    ['every record to read', {}, LINKED, false],
    ['no export', LINKED, { ...OPEN, allow: false }, false],
  ])(
    'says whether reading and exporting make no PDF: %s',
    async (_name, read, exporting, said_) => {
      fake.explain = () =>
        answerOf(roleOf({ actions: [action('read', read), action('export', exporting)] }));
      await mount();
      expect(said().includes(text.noPdf)).toBe(said_);
    },
  );

  // Several roles: the answer as the server gives it for these roles, and what the engine then does
  // with a PDF (`actionPolicy`, permissions.md 2.13), which the sentence must follow.
  const THIRD_ROLE = uuid(42);
  const whenState = (value: string) => ({
    allow: true,
    when: { v: 1, root: { op: 'eq', left: { field: STATE }, right: { value } } },
  });
  const byLink = { via: [{ field: CUSTOMER }] };
  const stateIs = (value: string, path = '') => line(STATE, 'eq', [{ value }], path);
  const ruled = (...conditions: unknown[]) => ({ condition: 'lines', conditions });
  const NOT_ALLOWED = { allow: false };
  /** One role of the answer: its id, then its own answers for reading and for exporting. */
  const held = (roleId: string, read: object, exporting: object) =>
    roleOf({ roleId, actions: [action('read', read), action('export', exporting)] });
  const MANY = [
    {
      name: 'the same link rule in two roles, one of which does not export',
      rules: [
        { read: { ...whenState('open'), ...byLink } },
        { read: { ...whenState('open'), ...byLink }, actions: { export: NOT_ALLOWED } },
      ],
      roles: [
        held(
          ROLE,
          { ...LINKED, ...ruled(stateIs('open')) },
          { ...LINKED, ...ruled(stateIs('open')) },
        ),
        held(OTHER_ROLE, { ...LINKED, ...ruled(stateIs('open')) }, NOT_ALLOWED),
      ],
      // The link of both roles is one link for the engine; each role's condition is a line.
      read: { ...LINKED, ...ruled(stateIs('open', 'or.0'), stateIs('open', 'or.1')) },
      exporting: { ...LINKED, ...ruled(stateIs('open')) },
    },
    {
      name: 'the same condition in two roles beside a link, one of which does not export',
      rules: [
        { read: whenState('open') },
        { read: whenState('open'), actions: { export: NOT_ALLOWED } },
        { read: { allow: true, ...byLink } },
      ],
      roles: [
        held(ROLE, ruled(stateIs('open')), ruled(stateIs('open'))),
        held(OTHER_ROLE, ruled(stateIs('open')), NOT_ALLOWED),
        held(THIRD_ROLE, LINKED, LINKED),
      ],
      read: { ...LINKED, ...ruled(stateIs('open', 'or.0'), stateIs('open', 'or.1')) },
      exporting: { ...LINKED, ...ruled(stateIs('open', 'or.0')) },
    },
    {
      name: 'the same parts, each of another role',
      rules: [
        { read: whenState('open'), actions: { export: { allow: true, ...byLink } } },
        { read: { allow: true, ...byLink }, actions: { export: whenState('open') } },
      ],
      roles: [
        held(ROLE, ruled(stateIs('open')), LINKED),
        held(OTHER_ROLE, LINKED, ruled(stateIs('open'))),
      ],
      read: { ...LINKED, ...ruled(stateIs('open', 'or.0')) },
      exporting: { ...LINKED, ...ruled(stateIs('open', 'or.1')) },
    },
    {
      name: 'two conditions that change places between reading and exporting, beside a link',
      rules: [
        { read: whenState('open'), actions: { export: whenState('won') } },
        { read: whenState('won'), actions: { export: whenState('open') } },
        { read: { allow: true, ...byLink } },
      ],
      roles: [
        held(ROLE, ruled(stateIs('open')), ruled(stateIs('won'))),
        held(OTHER_ROLE, ruled(stateIs('won')), ruled(stateIs('open'))),
        held(THIRD_ROLE, LINKED, LINKED),
      ],
      read: { ...LINKED, ...ruled(stateIs('open', 'or.0'), stateIs('won', 'or.1')) },
      exporting: { ...LINKED, ...ruled(stateIs('won', 'or.0'), stateIs('open', 'or.1')) },
    },
  ];
  it.each(MANY)(
    'says of several roles that no PDF is made exactly where the engine makes none: $name',
    async ({ rules, roles, read, exporting }) => {
      const ids = [ROLE, OTHER_ROLE, THIRD_ROLE];
      const policy = buildAccessPolicy(
        rules.map((rule, i) => ({ id: ids[i] as string, grants: {}, rules: { [DEAL]: rule } })),
        { id: BOB },
      );
      // Both rules allow and are limited, or the sentence would have nothing to say.
      const together = policy.types[DEAL];
      expect(together?.read.when ?? together?.read.via).toBeDefined();
      expect(together && namedRule(together, 'export').allow).toBe(true);
      const pdf = actionPolicy(policy, 'export').types[DEAL]?.read.allow === true;

      fake.explain = () => ({
        roles,
        total: roleOf({
          roleId: null,
          actions: [action('read', read), action('export', exporting)],
        }),
      });
      await mount();
      expect(said().includes(text.noPdf)).toBe(!pdf);
    },
  );

  it('says why each field is hidden', async () => {
    fake.explain = () =>
      answerOf(
        roleOf({
          hidden: [
            { field: STATE, reason: 'explicit' },
            { field: PHONE, reason: 'tag', tag: 'personal' },
            { field: HANDLER, reason: 'tag', tag: 'salary_data' },
            { field: CUSTOMER, reason: 'formula' },
            { field: null },
          ],
        }),
      );
    await mount();
    const hidden = [...card().querySelectorAll('[data-slot="access-hidden"] li')];
    expect(hidden.map((h) => h.textContent)).toEqual([
      'State: hidden in the role',
      'Phone: hidden by the tag Personal data',
      'Handler: hidden by the tag salary_data',
      'Company: hidden because of what it is made from',
      text.unseenFields,
    ]);
    // With one role what it hides is what the person does not see: said once.
    expect(said()).not.toContain(text.hiddenInAll);
  });

  it('with two roles says what the person does not see at all, and each right with its roles', async () => {
    const sales = roleOf({
      grants: ['manageMembers'],
      hidden: [{ field: PHONE, reason: 'explicit' }],
    });
    const other = roleOf({
      roleId: OTHER_ROLE,
      name: { en: 'Branch manager' },
      grants: ['manageMembers', 'config.publish'],
      hidden: [{ field: STATE, reason: 'explicit' }],
    });
    fake.explain = () => ({
      roles: [sales, other],
      total: roleOf({
        roleId: null,
        grants: ['config.publish', 'manageMembers'],
        hidden: [],
      }),
    });
    await mount();
    expect(said()).not.toContain(text.hiddenInAll);
    const rights = [...page().querySelectorAll('[data-slot="access-rights"] li')];
    expect(rights.map((r) => r.textContent)).toEqual([
      'Publish: Branch manager',
      'Manage members: Sales, Branch manager',
    ]);
    expect(result('read').textContent).toContain('Sales, Branch manager');
    expect(card(OTHER_ROLE).textContent).toContain('State: hidden in the role');
  });

  it('is a list on a phone', async () => {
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
    expect(page().querySelector('table')).toBeNull();
    expect(result('read').tagName).toBe('LI');
    expect(verdict('read')).toBe(text.yes);
  });
});
