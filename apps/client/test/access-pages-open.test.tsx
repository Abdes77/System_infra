// The three pages about access on the client's real router (TUI02S15a): Check access, Network and
// Audit log each open for whom they are meant and for nobody else, a person who is refused causes
// no call, and "Who can see this?" on a record (TUI02S12b) leads to the first of them. `me.shell`
// is what the server answers (`shell-of.ts`, compared here with the entries it registers). The API
// client is a fake that counts its calls; the server's own refusals are tested in packages/server.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';
import { shellFor, withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  config: null as unknown,
  /** What `signin.networkGet` answers; null: the workspace has neither the key nor a list. */
  network: null as unknown,
  asked: [] as string[],
}));

const uuid = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const DEAL = uuid(1);
const NAME = uuid(2);
const PAGE = uuid(3);
const RECORD = uuid(4);
const MIA = uuid(5);

function fakeApi(): unknown {
  const answers: Record<string, () => unknown> = {
    'me.get': () => fake.me,
    'config.resolved': () => fake.config,
    'branding.get': () => ({ name: 'Acme', logoUrl: null }),
    'tenants.mine': () => [],
    'members.list': () => ({
      members: [{ userId: MIA, email: 'mia@acme.test', name: 'Mia', roleIds: [] }],
      invitations: [],
      seats: { used: 1, limit: null },
    }),
    'access.viewers': () => ({
      members: [{ userId: MIA, email: 'mia@acme.test', name: 'Mia', visible: false, roleIds: [] }],
      nextCursor: null,
    }),
    'signin.networkGet': () => fake.network,
    'audit.list': () => ({ items: [], nextCursor: null }),
    'records.labels': () => ({ [RECORD]: 'Big deal' }),
    'records.get': () => ({
      id: RECORD,
      typeId: DEAL,
      ownerId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      createdBy: MIA,
      updatedAt: '2026-01-01T00:00:00.000Z',
      updatedBy: MIA,
      version: 1,
      values: { [NAME]: 'Big deal' },
    }),
  };
  const answer = async (name: string): Promise<unknown> => {
    fake.asked.push(name);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const found = answers[name]?.();
    if (found === undefined || found === null) {
      throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    }
    return structuredClone(found);
  };
  const call = (name: string): unknown =>
    new Proxy(() => {}, {
      apply: () => answer(name),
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

const YES = { allow: true };
const CONFIG = {
  version: 1,
  config: {
    recordTypes: [
      {
        id: DEAL,
        key: 'deal',
        name: { en: 'Deal' },
        pluralName: { en: 'Deals' },
        access: { read: YES, create: YES, update: YES, delete: YES },
        fields: [
          { id: NAME, key: 'name', type: 'text', name: { en: 'Name' }, readonly: false, order: 1 },
        ],
      },
    ],
    navigation: [{ id: uuid(6), key: 'deal', label: { en: 'Deal' }, pageId: PAGE, children: [] }],
    pages: [
      {
        id: PAGE,
        key: 'deal',
        title: { en: 'Deal' },
        params: [],
        vars: [],
        root: {
          id: uuid(7),
          type: 'detail',
          v: 1,
          settings: {
            typeId: DEAL,
            recordId: { value: RECORD },
            sections: [{ fields: [NAME] }],
          },
        },
      },
    ],
    roles: [],
    heldRoleIds: [],
    grants: {},
  },
};

const ALL = ['core', 'access.explain', 'signin.network', 'audit.log'];
/** A person of a workspace with these features, with or without `manageMembers`. */
const person = (manageMembers: boolean, features: readonly string[] = ALL) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: {
      customize: false,
      manageMembers,
      'config.edit.pages': false,
      'config.edit.data': false,
      'config.edit.workflows': false,
      'config.edit.roles': false,
      'config.publish': false,
    },
    features: [...features],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
  });
const without = (feature: string) => ALL.filter((key) => key !== feature);

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as Record<
  string,
  unknown
>;

let mounted: { root: Root; host: HTMLElement } | null = null;

async function settle(n = 15): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function open(path: string) {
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
  const shown = async (title: string) => {
    await vi.waitFor(
      async () => {
        await settle(1);
        expect([...host.querySelectorAll('main h1')].map((h) => h.textContent)).toEqual([title]);
      },
      { timeout: 3000 },
    );
    await settle();
  };
  return { host, router, shown };
}

compileAppFirst(
  () => import('../src/screens/settings.tsx'),
  () => import('../src/screens/settings.access-explain.tsx'),
  () => import('../src/screens/settings.network.tsx'),
  () => import('../src/screens/settings.audit-log.tsx'),
  () => import('../../../packages/blocks/src/blocks/detail/Component.tsx'),
);

beforeEach(() => {
  vi.resetModules();
  fake.me = person(true);
  fake.config = CONFIG;
  fake.network = { cidrs: [], version: 0, active: false, editable: true, address: '198.51.100.4' };
  fake.asked = [];
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
});

afterEach(async () => {
  if (mounted) {
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
  }
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const PAGES = [
  {
    name: 'Check access',
    path: '/settings/access-explain',
    title: 'Check access',
    feature: 'access.explain',
    calls: ['members.list'],
  },
  {
    name: 'Network',
    path: '/settings/network',
    title: 'Network',
    feature: 'signin.network',
    calls: ['signin.networkGet'],
  },
  {
    name: 'Audit log',
    path: '/settings/audit-log',
    title: 'Audit log',
    feature: 'audit.log',
    calls: ['audit.list'],
  },
] as const;
/** Every call one of the three pages makes. */
const ofThePages = () =>
  fake.asked.filter((name) => /^(access|members|signin|audit|people|records|org)\./.test(name));

describe.each(PAGES)('$name', ({ path, title, feature, calls }) => {
  it('opens for a member with the feature and the grant', async () => {
    const app = await open(path);
    await app.shown(title);
    expect(ofThePages()).toEqual(expect.arrayContaining([...calls]));
  });

  it('is not found without the grant, and nothing is asked', async () => {
    fake.me = person(false);
    const app = await open(path);
    await app.shown('Page not found');
    expect(ofThePages()).toEqual([]);
  });

  it('asks for the grant itself, also when the entries still name it', async () => {
    fake.me = { ...person(true), grants: person(false).grants };
    const app = await open(path);
    await app.shown('Page not found');
    expect(ofThePages()).toEqual([]);
  });

  it('is not found in a workspace without the feature', async () => {
    fake.me = person(true, without(feature));
    fake.network = null;
    const app = await open(path);
    await app.shown('Page not found');
    // Only the network page asks: a list may be kept without the key, and the server knows it.
    expect(ofThePages()).toEqual(feature === 'signin.network' ? ['signin.networkGet'] : []);
  });

  it('has exactly one route', async () => {
    const { router } = await import('../src/router.tsx');
    const routes = Object.values(router.routesById) as { fullPath: string }[];
    expect(routes.filter((r) => r.fullPath === path)).toHaveLength(1);
  });
});

describe('the gate of the network page', () => {
  const KEPT = {
    cidrs: ['203.0.113.0/24'],
    version: 7,
    active: true,
    editable: false,
    address: '203.0.113.9',
  };

  it('opens by its address for a list kept without the key, which /settings does not name', async () => {
    fake.me = person(true, without('signin.network'));
    fake.network = KEPT;
    const app = await open('/settings/network');
    await app.shown('Network');
    expect(app.host.querySelector('main')?.innerHTML).toContain('203.0.113.0/24');
    await act(async () => app.router.history.push('/settings'));
    await app.shown('Settings');
    const named = app.host.querySelector('main')?.textContent ?? '';
    expect(named).toContain('Members');
    expect(named).toContain('Audit log');
    expect(named).not.toContain('Network');
  });

  it('is not found without the grant whatever is stored, and nothing is asked', async () => {
    fake.network = KEPT;
    for (const features of [ALL, without('signin.network')]) {
      fake.me = person(false, features);
      const app = await open('/settings/network');
      await app.shown('Page not found');
      expect(ofThePages()).toEqual([]);
      await act(async () => mounted?.root.unmount());
      mounted?.host.remove();
      mounted = null;
      vi.resetModules();
    }
  });
});

describe('Check access has no entry of its own', () => {
  it('and opens with the entry of the members page', async () => {
    const me = fake.me as ReturnType<typeof person>;
    expect(JSON.stringify(me.shell)).not.toContain('access-explain');
    expect(me.shell.settings.map((e) => e.key)).toContain('members');
    fake.me = { ...me, shell: { ...me.shell, settings: [] } };
    const app = await open('/settings/access-explain');
    await app.shown('Page not found');
    expect(ofThePages()).toEqual([]);
  });
});

describe('the entries of Network and Audit log', () => {
  it.each([
    ['signin', 'network'],
    ['audit', 'audit-log'],
  ])('%s.ts registers %s as the answer used here has it', (file, key) => {
    const source = readFileSync(`packages/server/src/procedures/${file}.ts`, 'utf8');
    const block = [...source.matchAll(/registerShellEntries\(\{(.*?)\n\}\);/gs)]
      .map((m) => m[1] as string)
      .find((body) => body.includes(`key: '${key}'`));
    if (!block) throw new Error(`no entry ${key}`);
    const of = (name: string) => new RegExp(`\\b${name}: '([^']+)'`).exec(block)?.[1] ?? '';
    expect(of('place')).toBe('settings');
    const entry = { key, labelKey: of('labelKey'), to: of('route') };
    const feature = of('feature');
    const right = of('right');
    const answered = (features: string[], grants: Record<string, boolean>) =>
      shellFor({ features, grants }).settings.filter((e) => e.key === key);
    expect(answered([feature], { [right]: true })).toEqual([entry]);
    expect(answered([], { [right]: true })).toEqual([]);
    expect(answered([feature], {})).toEqual([]);
  });
});

describe('"Who can see this?" on a record', () => {
  const button = (host: HTMLElement) =>
    host.querySelector<HTMLButtonElement>('[data-slot="record-access"]');
  const record = async () => {
    const app = await open(`/p/${PAGE}`);
    await vi.waitFor(
      async () => {
        await settle(1);
        expect(app.host.querySelector('[data-slot="detail-block"]')?.textContent).toContain(
          'Big deal',
        );
      },
      { timeout: 3000 },
    );
    return app;
  };

  it('leads an admin to the list of people, and back leads to the record', async () => {
    const app = await record();
    await act(async () => button(app.host)?.click());
    await app.shown('Who can see this record?');
    expect(app.router.state.location.href).toBe(
      `/settings/access-explain?type=${DEAL}&record=${RECORD}`,
    );
    expect(fake.asked).toContain('access.viewers');
    await act(async () => app.router.history.back());
    await vi.waitFor(async () => {
      await settle(1);
      expect(button(app.host)).not.toBeNull();
    });
    expect(app.router.state.location.pathname).toBe(`/p/${PAGE}`);
  });

  it.each([
    ['a member without the grant', () => person(false)],
    ['an admin of a workspace without the feature', () => person(true, without('access.explain'))],
  ])('is not there for %s', async (_who, me) => {
    fake.me = me();
    const app = await record();
    expect(button(app.host)).toBeNull();
    expect(app.host.textContent).not.toMatch(/who can see/i);
  });

  it.each([
    ['the grant is lost', () => person(false)],
    ['the feature is lost', () => person(true, without('access.explain'))],
    [
      'another member signs in',
      () => ({ ...person(false), user: { id: 'u2', email: 'b@b.c', name: 'B' } }),
    ],
  ])('goes with the next `me.get` when %s, the record staying open', async (_what, me) => {
    const app = await record();
    expect(button(app.host)).not.toBeNull();
    const { meQuery, queryClient } = await import('../src/api.ts');
    fake.me = me();
    await act(async () => queryClient.refetchQueries({ queryKey: meQuery().queryKey }));
    await vi.waitFor(async () => {
      await settle(1);
      expect(button(app.host)).toBeNull();
      expect(app.host.querySelector('[data-slot="detail-block"]')?.textContent).toContain(
        'Big deal',
      );
    });
    expect(app.host.textContent).not.toMatch(/who can see/i);
  });
});
