// `/settings/personal`, what a company's admin decides about the personal layer (TUP5S10,
// docs/design/part-47.md section 8): the real router, shell and page on the REAL client of
// `src/api.ts`. Only `fetch` is faked, by a small server that keeps the settings with their
// versions, so every case reads what was sent, or that nothing was. Each test loads the app's
// modules afresh and has a server of its own.
import { readFileSync } from 'node:fs';
import { contract } from '@erp/api-contract';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  shell: { personal: Record<string, string> };
};
const TEXT = en.shell.personal as Record<string, string>;
const id = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [SALES, LEADS, REPORTS, BLOCK, HIDDEN_ENTRY] = [id(1), id(2), id(3), id(4), id(5)];
const [MIA, OMAR, LINA, GONE] = [id(11), id(12), id(13), id(14)];

const FEATURES = [
  'core',
  'settings.module',
  'personal.layout',
  'personal.fields',
  'personal.pages',
];
/** With the `shell` the server answers for these features and grants. */
const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'ada@acme.test', name: 'Ada' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: { customize: true, manageMembers: true },
    features: FEATURES,
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });
const entry = (itemId: string, label: string, children: unknown[] = []) => ({
  id: itemId,
  key: label.toLowerCase(),
  label: { en: label },
  children,
});
const NAVIGATION = [entry(SALES, 'Sales', [entry(LEADS, 'Leads')]), entry(REPORTS, 'Reports')];
const member = (userId: string, name: string) => ({
  userId,
  email: `${name.toLowerCase()}@acme.test`,
  name,
  roleIds: [],
});

type Stored = { value: unknown; version: number | null; maxItems?: number };
type Sent = { path: string; input: Record<string, unknown> | undefined };

/** The server of one test. */
function newServer() {
  return {
    me: meOf() as unknown,
    navigation: NAVIGATION as unknown[],
    settings: {
      layout: { value: true, version: null },
      fields: { value: true, version: 4 },
      pages: { value: false, version: 7 },
      share: { value: 'off', version: null },
      keep_visible: { value: [], version: null, maxItems: 200 },
      off_for: { value: [], version: null, maxItems: 400 },
    } as Record<string, Stored>,
    members: [member(OMAR, 'Omar'), member(MIA, 'Mia'), member(LINA, 'Lina')],
    /** The code a procedure is refused with, by its path. */
    refuse: {} as Record<string, string | undefined>,
    /** The answers of a procedure wait for its promise. */
    hold: {} as Record<string, Promise<void> | undefined>,
    sent: [] as Sent[],
  };
}
let server = newServer();

const calls = (path: string) => server.sent.filter((s) => s.path === path);
const sets = () => calls('settings/module/set').map((s) => s.input);

function answerOf(path: string, input: Record<string, unknown> | undefined): unknown {
  switch (path) {
    case 'me/get':
      return server.me;
    case 'config/resolved':
      return {
        version: 1,
        config: {
          recordTypes: [],
          navigation: server.navigation,
          pages: [],
          roles: [],
          heldRoleIds: [],
          grants: {},
        },
      };
    case 'branding/get':
      return { name: 'Acme', logoUrl: null };
    case 'members/list':
      return { members: server.members, invitations: [], seats: { used: 3, limit: null } };
    case 'settings/module/list':
      return {
        modules: [
          { module: 'shell', settings: 3, editable: 3 },
          { module: 'personal', settings: 6, editable: 6 },
        ],
      };
    case 'settings/module/get':
      return {
        module: 'personal',
        hash: 'h',
        settings: Object.entries(server.settings).map(([key, s]) => ({
          key,
          labelKey: `shell:personal.${key}`,
          helpKey: null,
          field: s.maxItems === undefined ? { kind: 'boolean' } : { maxItems: s.maxItems },
          value: s.value,
          tenantVersion: s.version,
        })),
        issues: [],
      };
    case 'settings/module/set': {
      const { key, value, expectedVersion } = input as {
        key: string;
        value: unknown;
        expectedVersion: number | null;
      };
      const held = server.settings[key] as Stored;
      if (held.version !== expectedVersion) throw { code: 'CONFLICT' };
      held.value = value;
      held.version = (held.version ?? 0) + 1;
      return { version: held.version, changed: true };
    }
    default:
      throw { code: 'NOT_FOUND' };
  }
}

/** The network: what the oRPC link sends is read, answered and written down. */
async function fakeFetch(target: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(target, init);
  const path = /\/api\/rpc\/(.+)$/.exec(new URL(request.url).pathname)?.[1];
  if (!path) return new Response(JSON.stringify({ colors: {} }), { status: 200 });
  const body = await request.text();
  const input = body === '' ? undefined : (JSON.parse(body) as { json?: Sent['input'] }).json;
  server.sent.push({ path, input });
  const json = (value: unknown, status: number) =>
    new Response(JSON.stringify({ json: value }), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  await server.hold[path];
  try {
    const refused = server.refuse[path];
    if (refused === 'NETWORK') throw new TypeError('Failed to fetch');
    if (refused) throw { code: refused };
    return json(answerOf(path, input), 200);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (!code) throw error;
    return json({ defined: true, code, status: 409, message: code }, 409);
  }
}

let mounted: { root: Root; host: HTMLElement; client: QueryClient } | null = null;

async function settle(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
/** Waits, turn by turn, until `check` no longer throws. */
async function until(check: () => void): Promise<void> {
  const end = performance.now() + 2_000;
  for (;;) {
    await settle(1);
    try {
      return check();
    } catch (error) {
      if (performance.now() > end) throw error;
    }
  }
}

const title = (host: HTMLElement) =>
  [...host.querySelectorAll('h1')].map((h) => h.textContent).join('|');
const page = (host: HTMLElement) =>
  host.querySelector<HTMLElement>('section[aria-labelledby="personal-title"]');

/** The app at the page's address (or another), once something is drawn there. */
async function open(path = '/settings/personal') {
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
  mounted = { root, host, client: queryClient };
  const routed = createElement(RouterProvider, { router });
  const inClient = createElement(QueryClientProvider, { client: queryClient }, routed);
  await act(async () => root.render(createElement(I18nextProvider, { i18n }, inClient)));
  await until(() => expect(title(host)).not.toBe(''));
  await settle();
  return { host, router, client: queryClient };
}

/** The name a screen reader says for a control. */
function nameOf(el: Element): string {
  const by = el.getAttribute('aria-labelledby');
  const label = el.id ? document.querySelector(`label[for="${el.id}"]`) : null;
  const name = by
    ? by
        .split(' ')
        .map((part) => document.getElementById(part)?.textContent)
        .join(' ')
    : (el.getAttribute('aria-label') ?? label?.textContent ?? el.textContent);
  return (name ?? '').trim();
}
const controls = (host: HTMLElement) => [
  ...(page(host) as HTMLElement).querySelectorAll<HTMLElement>('button, select, input, a[href]'),
];
/** The one control with this name. */
function control(host: HTMLElement, name: string): HTMLButtonElement {
  const found = controls(host).filter((el) => nameOf(el) === name);
  expect(found, `the control "${name}"`).toHaveLength(1);
  return found[0] as HTMLButtonElement;
}
const keepBox = (host: HTMLElement, label: string) => control(host, `${TEXT.keepEntry} ${label}`);
const isOn = (el: Element) => el.getAttribute('aria-checked') === 'true';
async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.focus();
    el.click();
  });
}
const alerts = (host: HTMLElement) =>
  [...host.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
/** Until the save under way has ended: the controls can be used again. */
const idle = (host: HTMLElement) =>
  until(() => expect(control(host, TEXT.fields as string).disabled).toBe(false));
/** The members the select offers, as it draws them. */
const offered = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLOptionElement>('#personal-add-member option')]
    .filter((o) => o.value !== '')
    .map((o) => ({ value: o.value, html: o.innerHTML, attributes: o.getAttributeNames() }));
async function add(host: HTMLElement, userId: string): Promise<void> {
  const select = control(host, TEXT.offForMember as string) as unknown as HTMLSelectElement;
  await act(async () => {
    select.value = userId;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await click(control(host, TEXT.addMember as string));
}
const without = (feature: string) => FEATURES.filter((f) => f !== feature);

beforeAll(async () => {
  // Compiles the app and the page once, so no case waits for that.
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  await import('../src/router.tsx');
  await import('../src/views/settings/personal.tsx');
  vi.unstubAllGlobals();
}, 30_000);

beforeEach(() => {
  vi.resetModules();
  server = newServer();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal('fetch', fakeFetch);
});

async function close(): Promise<void> {
  if (!mounted) return;
  const { root, host, client } = mounted;
  await act(async () => root.unmount());
  host.remove();
  client.clear();
  mounted = null;
  // The app may still be loading a chunk. After `vi.resetModules` it would load the next app's
  // `api.ts` beside it, and the module runner then gives one of the two an `api.ts` without values.
  await vi.dynamicImportSettled();
}

afterEach(async () => {
  await close();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('the company’s page of the personal layer', () => {
  it.each([
    ['layout', false, null],
    ['fields', false, 4],
    ['pages', true, 7],
  ] as const)(
    'personal settings page: the switch of %s is saved at once with its version',
    async (key, value, expectedVersion) => {
      const { host } = await open();
      const el = () => control(host, TEXT[key] as string);
      expect(isOn(el())).toBe(!value);
      expect(sets()).toEqual([]);
      const read = calls('settings/module/get').length;
      const configs = calls('config/resolved').length;

      await click(el());
      await until(() => expect(isOn(el())).toBe(value));
      await idle(host);
      expect(sets()).toEqual([{ module: 'personal', key, value, expectedVersion }]);
      expect(host.textContent).toContain(TEXT.saved);
      expect(alerts(host)).toEqual([]);
      // Both were read again, each once.
      expect(calls('settings/module/get')).toHaveLength(read + 1);
      expect(calls('config/resolved')).toHaveLength(configs + 1);

      // The next save names the version that this one made.
      await click(el());
      await until(() => expect(isOn(el())).toBe(!value));
      expect(sets()[1]).toEqual({
        module: 'personal',
        key,
        value: !value,
        expectedVersion: (expectedVersion ?? 0) + 1,
      });
    },
  );

  it('personal settings page: while a save runs the old state stands, all controls are disabled and a second click sends nothing', async () => {
    const { host } = await open();
    let release = () => {};
    server.hold['settings/module/set'] = new Promise((resolve) => {
      release = resolve;
    });
    const layout = control(host, TEXT.layout as string);
    await act(async () => {
      layout.click();
      layout.click();
      control(host, TEXT.pages as string).click();
    });
    await settle();
    expect(sets()).toHaveLength(1);
    expect(isOn(control(host, TEXT.layout as string))).toBe(true);
    for (const el of controls(host)) {
      expect((el as HTMLButtonElement).disabled, nameOf(el)).toBe(true);
    }
    await act(async () => release());
    await idle(host);
    expect(isOn(control(host, TEXT.layout as string))).toBe(false);
    expect(sets()).toHaveLength(1);
  });

  it.each(['FORBIDDEN', 'NETWORK'])(
    'personal settings page: a save that ends with %s leaves the old state and says so',
    async (code) => {
      const { host } = await open();
      server.refuse['settings/module/set'] = code;
      await click(control(host, TEXT.layout as string));
      await until(() => expect(alerts(host)).toEqual([TEXT.saveFailed]));
      expect(isOn(control(host, TEXT.layout as string))).toBe(true);
      expect(host.textContent).not.toContain(TEXT.saved);
    },
  );

  it('personal settings page: without a connection a save fails at once, is said, and is not sent later', async () => {
    const { host } = await open();
    onlineManager.setOnline(false);
    server.refuse['settings/module/set'] = 'NETWORK';
    await click(control(host, TEXT.layout as string));
    await until(() => expect(alerts(host)).toEqual([TEXT.saveFailed]));
    await idle(host);
    expect(isOn(control(host, TEXT.layout as string))).toBe(true);
    const tried = sets().length;
    server.refuse = {};
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(sets()).toHaveLength(tried);
    expect(server.settings.layout?.value).toBe(true);
    expect(isOn(control(host, TEXT.layout as string))).toBe(true);
  });

  it('personal settings page: a CONFLICT says that somebody else changed it and shows the newest values', async () => {
    const { host } = await open();
    // Somebody else saved meanwhile.
    server.settings.off_for = { value: [LINA], version: 3, maxItems: 400 };
    server.settings.fields = { value: false, version: 5 };
    await add(host, MIA);
    await until(() => expect(alerts(host)).toEqual([TEXT.conflict]));
    expect(sets()).toHaveLength(1);
    expect(control(host, `${TEXT.remove}: Lina (lina@acme.test)`)).toBeDefined();
    expect(isOn(control(host, TEXT.fields as string))).toBe(false);
    expect(server.settings.off_for.value).toEqual([LINA]);

    // The next try is made on the newest values.
    await add(host, MIA);
    await until(() => expect(sets()).toHaveLength(2));
    expect(sets()[1]).toMatchObject({ value: [LINA, MIA], expectedVersion: 3 });
  });

  it('personal settings page: a member is added and removed, and the others stay', async () => {
    server.settings.off_for = { value: [LINA], version: 2, maxItems: 400 };
    const { host } = await open();
    await add(host, OMAR);
    await until(() => expect(sets()).toHaveLength(1));
    await idle(host);
    expect(sets()[0]).toEqual({
      module: 'personal',
      key: 'off_for',
      value: [LINA, OMAR],
      expectedVersion: 2,
    });
    await click(control(host, `${TEXT.remove}: Lina (lina@acme.test)`));
    await until(() => expect(sets()).toHaveLength(2));
    await idle(host);
    expect(sets()[1]).toMatchObject({ value: [OMAR], expectedVersion: 3 });
    expect(offered(host).map((o) => o.value)).toEqual([MIA, LINA]);
  });

  it('personal settings page: who is no member any more has no bare id and can be removed', async () => {
    server.settings.off_for = { value: [GONE, MIA], version: 2, maxItems: 400 };
    const { host } = await open();
    expect(page(host)?.textContent).toContain('No longer a member');
    expect(page(host)?.textContent).not.toContain(GONE);
    await click(control(host, `${TEXT.remove}: No longer a member`));
    await until(() => expect(sets()).toHaveLength(1));
    expect(sets()[0]).toMatchObject({ key: 'off_for', value: [MIA], expectedVersion: 2 });
  });

  it('personal settings page: asks for nothing about a colleague, and draws and offers all members alike', async () => {
    server.settings.off_for = { value: [MIA], version: 2, maxItems: 400 };
    const { host, router } = await open('/');
    server.sent.length = 0;
    await act(async () => router.history.push('/settings/personal'));
    await until(() => expect(page(host)).not.toBeNull());
    await settle();
    expect(server.sent).toEqual([
      { path: 'settings/module/get', input: { module: 'personal' } },
      { path: 'members/list', input: undefined },
    ]);
    // In the order of `members.list`, each with name and address and nothing else.
    expect(offered(host)).toEqual([
      { value: OMAR, html: 'Omar (omar@acme.test)', attributes: ['value'] },
      { value: LINA, html: 'Lina (lina@acme.test)', attributes: ['value'] },
    ]);
    expect(page(host)?.textContent).toContain(TEXT.offForNote);

    // Nor does a save ask: only what is read again comes after it.
    server.sent.length = 0;
    await add(host, OMAR);
    await until(() => expect(sets()).toHaveLength(1));
    await idle(host);
    expect(server.sent.map((s) => s.path).sort()).toEqual([
      'config/resolved',
      // A saved setting has the app read `me` again (`settings-saved`, TBLK4S02b).
      'me/get',
      'settings/module/get',
      'settings/module/set',
    ]);
    const rows = [...(page(host) as HTMLElement).querySelectorAll('li')].filter((li) =>
      li.textContent?.includes('@acme.test'),
    );
    expect(rows).toHaveLength(2);
    const [first, second] = rows.map((li) => li.innerHTML);
    expect(second?.replaceAll('Omar', 'Mia').replaceAll('omar', 'mia')).toBe(first);
  });

  it('personal settings page: a ticked menu entry is kept, and ids that are not in this menu stay in their order', async () => {
    server.settings.keep_visible = {
      value: [BLOCK, REPORTS, HIDDEN_ENTRY],
      version: 9,
      maxItems: 200,
    };
    const { host } = await open();
    expect(page(host)?.querySelector('[data-slot="personal-keep-others"]')?.textContent).toBe(
      TEXT.keepOthers_other?.replace('{{count}}', '2'),
    );
    expect(page(host)?.textContent).not.toContain(BLOCK);
    expect(isOn(keepBox(host, 'Reports'))).toBe(true);
    expect(isOn(keepBox(host, 'Leads'))).toBe(false);

    await click(keepBox(host, 'Leads'));
    await until(() => expect(isOn(keepBox(host, 'Leads'))).toBe(true));
    await idle(host);
    await click(keepBox(host, 'Reports'));
    await until(() => expect(isOn(keepBox(host, 'Reports'))).toBe(false));
    expect(sets()).toEqual([
      {
        module: 'personal',
        key: 'keep_visible',
        value: [BLOCK, REPORTS, HIDDEN_ENTRY, LEADS],
        expectedVersion: 9,
      },
      {
        module: 'personal',
        key: 'keep_visible',
        value: [BLOCK, HIDDEN_ENTRY, LEADS],
        expectedVersion: 10,
      },
    ]);
  });

  it('personal settings page: ids that were stored in capitals are the same members and entries', async () => {
    server.settings.off_for = { value: [MIA.toUpperCase()], version: 1, maxItems: 400 };
    server.settings.keep_visible = { value: [SALES.toUpperCase()], version: 1, maxItems: 200 };
    server.members = [member(MIA, 'Mia'), member(OMAR, 'Omar')];
    const { host } = await open();
    expect(control(host, `${TEXT.remove}: Mia (mia@acme.test)`)).toBeDefined();
    expect(offered(host).map((o) => o.value)).toEqual([OMAR]);
    expect(isOn(keepBox(host, 'Sales'))).toBe(true);
    await click(keepBox(host, 'Sales'));
    await until(() => expect(sets()).toHaveLength(1));
    expect(sets()[0]).toMatchObject({ key: 'keep_visible', value: [] });
  });

  it('personal settings page: sharing is neither drawn nor named nor sent, also with its feature on', async () => {
    server.me = meOf({ features: [...FEATURES, 'personal.share'] });
    server.settings.share = { value: 'users', version: 2 };
    const { host } = await open();
    const text = page(host)?.textContent ?? '';
    for (const word of [TEXT.share, TEXT.shareHelp, 'Colleagues', 'share', 'show an own page']) {
      expect(text).not.toContain(word);
    }
    expect(controls(host).map(nameOf).join('|')).not.toMatch(/shar|show/i);
    await click(control(host, TEXT.layout as string));
    await until(() => expect(sets()).toHaveLength(1));
    await idle(host);
    expect(JSON.stringify(sets())).not.toContain('share');
    expect(server.settings.share).toEqual({ value: 'users', version: 2 });
  });

  it.each([
    ['settings.module off', { features: without('settings.module') }],
    ['no grant customize', { grants: { customize: false, manageMembers: true } }],
    ['every personal feature off', { features: ['core', 'settings.module'] }],
    ['only personal.share on', { features: ['core', 'settings.module', 'personal.share'] }],
  ])('personal settings page: %s: no entry, not found, no call', async (_name, over) => {
    server.me = meOf(over);
    const { host, router } = await open();
    expect(title(host)).toBe('Page not found');
    expect(page(host)).toBeNull();
    expect(server.sent.filter((s) => /^(settings|members)\//.test(s.path))).toEqual([]);
    expect(await settingsEntries(host, router)).not.toContain(TEXT.menu);
  });

  it.each([
    ['an entry without a part', { ...meOf({ features: ['core'] }), shell: meOf().shell }],
    [
      'an entry without settings.module',
      { ...meOf({ features: without('settings.module') }), shell: meOf().shell },
    ],
    [
      'an entry without customize',
      { ...meOf({ grants: { manageMembers: true } }), shell: meOf().shell },
    ],
    [
      'an entry with personal.share alone',
      {
        ...meOf({ features: ['core', 'settings.module', 'personal.share'] }),
        shell: meOf().shell,
      },
    ],
    ['a `me` that says nothing of the shell', { ...meOf(), shell: undefined }],
  ])('personal settings page: %s does not open it, and nothing is read', async (_name, me) => {
    server.me = me;
    const { host } = await open();
    await until(() => expect(title(host)).toBe('Page not found'));
    expect(page(host)).toBeNull();
    expect(server.sent.filter((s) => /^(settings|members)\//.test(s.path))).toEqual([]);
  });

  it('personal settings page: the general list of module settings leaves the module out', async () => {
    server.me = meOf({ features: [...FEATURES, 'personal.share'] });
    const { host } = await open('/settings/modules');
    await until(() => expect(host.querySelector('[data-module="shell"]')).not.toBeNull());
    expect(host.querySelector('[data-module="personal"]')).toBeNull();
    const main = host.querySelector('section[aria-labelledby="modules-title"]');
    expect(main?.textContent).not.toContain('Personal changes');
    expect(calls('settings/module/get')).toEqual([]);
  });

  it.each(['/settings/modules/personal', '/settings/modules/%70ersonal/'])(
    'personal settings page: %s opens it in its place, without sharing and without bare ids',
    async (address) => {
      server.me = meOf({ features: [...FEATURES, 'personal.share'] });
      server.settings.share = { value: 'users', version: 2 };
      server.settings.off_for = { value: [MIA, GONE], version: 2, maxItems: 400 };
      const { host, router } = await open('/settings');
      await act(async () => router.history.push(address));
      await until(() => expect(page(host)).not.toBeNull());
      expect(router.state.location.pathname).toBe('/settings/personal');
      expect(host.querySelector('[data-setting="share"], [data-setting="off_for"]')).toBeNull();
      const text = page(host)?.textContent ?? '';
      for (const word of [TEXT.share, TEXT.shareHelp, MIA, GONE]) expect(text).not.toContain(word);
      expect(text).toContain('Mia');
      expect(sets()).toEqual([]);
      // The address that led here is not in the history: "back" does not lead here again.
      await act(async () => router.history.back());
      await until(() => expect(router.state.location.pathname).toBe('/settings'));
    },
  );

  it.each([
    ['every personal feature off, or stopped', { features: ['core', 'settings.module'] }],
    ['only personal.share on', { features: ['core', 'settings.module', 'personal.share'] }],
    ['no grant customize', { grants: { customize: false, manageMembers: true } }],
    ['settings.module off', { features: without('settings.module') }],
  ])(
    'personal settings page: /settings/modules/personal with %s: not found, no call, no word of it',
    async (_name, over) => {
      server.me = meOf(over);
      const { host } = await open('/settings/modules/personal');
      await until(() => expect(title(host)).toBe('Page not found'));
      await settle();
      expect(title(host)).toBe('Page not found');
      expect(server.sent.filter((s) => /^(settings|members)\//.test(s.path))).toEqual([]);
      expect(host.textContent).not.toMatch(/personal|sharing|own page/i);
    },
  );

  it('personal settings page: the menu has the entry, and each part stands only with its own feature', async () => {
    server.me = meOf({ features: ['core', 'settings.module', 'personal.fields'] });
    const { host, router } = await open();
    expect(await settingsEntries(host, router)).toContain('Personal changes');
    expect(controls(host).map(nameOf)).toEqual([TEXT.fields, TEXT.offForMember, TEXT.addMember]);
    // The menu entries nobody may hide belong to the part `layout`.
    expect(page(host)?.textContent).not.toContain(TEXT.keepEntry);
  });

  it('personal settings page: without manageMembers there is no member part and no call for one', async () => {
    server.me = meOf({ grants: { customize: true, manageMembers: false } });
    server.settings.off_for = { value: [MIA], version: 2, maxItems: 400 };
    const { host } = await open();
    expect(isOn(control(host, TEXT.layout as string))).toBe(true);
    expect(page(host)?.textContent).not.toContain(TEXT.offFor);
    expect(page(host)?.textContent).not.toContain('No longer a member');
    expect(calls('members/list')).toEqual([]);
  });

  it('personal settings page: a full list says so and offers no more, by the limit of the answer', async () => {
    server.settings.off_for = { value: [MIA, LINA], version: 2, maxItems: 2 };
    server.settings.keep_visible = { value: [BLOCK, SALES], version: 2, maxItems: 2 };
    const { host } = await open();
    const text = page(host)?.textContent;
    expect(text).toContain(TEXT.offForFull?.replace('{{most}}', '2'));
    expect(text).toContain(TEXT.keepFull?.replace('{{most}}', '2'));
    expect(host.querySelector('#personal-add-member')).toBeNull();
    expect(keepBox(host, 'Leads').disabled).toBe(true);
    // What is on the list can still be taken off.
    expect(keepBox(host, 'Sales').disabled).toBe(false);
    await click(control(host, `${TEXT.remove}: Mia (mia@acme.test)`));
    await until(() => expect(host.querySelector('#personal-add-member')).not.toBeNull());
  });

  it('personal settings page: every control has a role and a name with its row, and the keyboard reaches it', async () => {
    server.settings.off_for = { value: [MIA], version: 2, maxItems: 400 };
    const { host } = await open();
    expect(
      controls(host).map((el) => [el.getAttribute('role') ?? el.localName, nameOf(el)]),
    ).toEqual([
      ['switch', 'Own layout'],
      ['switch', 'Own fields'],
      ['switch', 'Own pages'],
      ['checkbox', 'Everyone keeps this entry Sales'],
      ['checkbox', 'Everyone keeps this entry Leads'],
      ['checkbox', 'Everyone keeps this entry Reports'],
      ['button', 'Remove: Mia (mia@acme.test)'],
      ['select', 'Member'],
      ['button', 'Add to the list'],
    ]);
    for (const el of controls(host)) {
      // A native control in the order of the page: Tab reaches it, Space or Enter works it.
      expect(['button', 'select'], nameOf(el)).toContain(el.localName);
      expect(el.tabIndex, nameOf(el)).toBe(0);
    }
    expect(
      [...(page(host) as HTMLElement).querySelectorAll('h1, h2')].map((h) => h.textContent),
    ).toEqual([TEXT.title, TEXT.partsTitle, TEXT.keepVisible, TEXT.offFor]);
    // The focus is not lost: a switch keeps it, a removed row gives it to the head of its list.
    await click(control(host, TEXT.pages as string));
    await idle(host);
    expect(document.activeElement).toBe(control(host, TEXT.pages as string));
    await click(control(host, `${TEXT.remove}: Mia (mia@acme.test)`));
    await until(() => expect(document.activeElement?.textContent).toBe(TEXT.offFor));
  });

  it('personal settings page: loading, a failed reading with another try, and an empty menu are drawn', async () => {
    server.refuse['settings/module/get'] = 'INTERNAL_SERVER_ERROR';
    server.navigation = [];
    const { host } = await open();
    expect(alerts(host)[0]).toContain(TEXT.loadFailed);
    expect(host.querySelectorAll('[role="switch"]')).toHaveLength(0);
    server.refuse = { 'settings/module/set': undefined };
    await click(control(host, 'Try again'));
    await until(() => expect(host.querySelectorAll('[role="switch"]')).toHaveLength(3));
    expect(page(host)?.textContent).toContain(TEXT.keepEmpty);
    expect(page(host)?.textContent).toContain(TEXT.offForEmpty);

    // Stored, but not read again: the older values are not shown as if they stood.
    server.refuse['settings/module/get'] = 'INTERNAL_SERVER_ERROR';
    await click(control(host, TEXT.layout as string));
    await until(() => expect(alerts(host)[0]).toContain(TEXT.loadFailed));
    expect(host.querySelectorAll('[role="switch"]')).toHaveLength(0);
  });

  it('personal settings page: members that cannot be read are never drawn as ids', async () => {
    server.settings.off_for = { value: [MIA], version: 2, maxItems: 400 };
    server.refuse['members/list'] = 'INTERNAL_SERVER_ERROR';
    const { host } = await open();
    expect(alerts(host)[0]).toContain(TEXT.membersFailed);
    expect(page(host)?.textContent).not.toContain(MIA);
    expect(page(host)?.textContent).not.toContain('No longer a member');
    server.refuse = {};
    await click(control(host, 'Try again'));
    await until(() => expect(control(host, `${TEXT.remove}: Mia (mia@acme.test)`)).toBeDefined());
  });

  it('personal settings page: opened and left untouched it sends nothing, and a save never leaves a list out', async () => {
    server.settings.off_for = { value: [MIA], version: 2, maxItems: 400 };
    server.settings.keep_visible = { value: [BLOCK], version: 3, maxItems: 200 };
    const before = structuredClone(server.settings);
    const { host, router } = await open();
    // Choosing somebody is not yet adding them.
    const select = control(host, TEXT.offForMember as string) as unknown as HTMLSelectElement;
    await act(async () => {
      select.value = OMAR;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => router.history.push('/'));
    await until(() => expect(title(host)).toBe('Welcome to Acme'));
    await settle();
    expect(sets()).toEqual([]);
    expect(server.settings).toEqual(before);

    // One setting at a time: a save of a switch names neither list, and the lists stay.
    await act(async () => router.history.push('/settings/personal'));
    await until(() => expect(page(host)).not.toBeNull());
    await click(control(host, TEXT.layout as string));
    await idle(host);
    expect(sets()).toEqual([
      { module: 'personal', key: 'layout', value: false, expectedVersion: null },
    ]);
    expect(server.settings.off_for).toEqual(before.off_for);
    expect(server.settings.keep_visible).toEqual(before.keep_visible);
    // And a save whose value is left out is refused, never read as an empty list.
    const input = contract.settings.module.set['~orpc'].inputSchema;
    const named = { module: 'personal', key: 'off_for', expectedVersion: 2 };
    expect(input?.safeParse({ ...named, value: [] }).success).toBe(true);
    expect(input?.safeParse(named).success).toBe(false);
  });

  it('personal settings page: another user of this browser sees nothing of the first, whose save ends without a trace', async () => {
    const { host, client } = await open();
    let release = () => {};
    server.hold['settings/module/set'] = new Promise((resolve) => {
      release = resolve;
    });
    await click(control(host, TEXT.pages as string));
    await until(() => expect(sets()).toHaveLength(1));

    // The second signs in; what the server answers them is held.
    let answer = () => {};
    server.hold['settings/module/get'] = new Promise((resolve) => {
      answer = resolve;
    });
    server.me = meOf({ user: { id: 'u2', email: 'bo@acme.test', name: 'Bo' } });
    server.settings.fields = { value: false, version: 5 };
    const drawn: string[] = [];
    const watch = new MutationObserver(() =>
      drawn.push(
        [...host.querySelectorAll('[role="switch"]')]
          .map((el) => `${el.id}:${el.getAttribute('aria-checked')}`)
          .join(' '),
      ),
    );
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
    });
    watch.observe(host, { childList: true, subtree: true, attributes: true });
    await until(() => expect(host.textContent).toContain('Bo'));
    expect(host.querySelectorAll('[role="switch"]')).toHaveLength(0);
    expect(host.textContent).not.toContain(en.shell.personal.saved);

    await act(async () => answer());
    await until(() => expect(host.querySelectorAll('[role="switch"]')).toHaveLength(3));
    watch.disconnect();
    // The first switches drawn for the second are the server's, never those of the first.
    expect(drawn.find((state) => state !== '')).toBe(
      'personal-layout:true personal-fields:false personal-pages:false',
    );

    // The first one's save is answered now: the second is told nothing, and nothing is asked anew.
    const asked = server.sent.length;
    await act(async () => release());
    await settle();
    expect(server.sent).toHaveLength(asked);
    expect(sets()).toHaveLength(1);
    expect(host.textContent).not.toContain(TEXT.saved);
    expect(control(host, TEXT.pages as string).disabled).toBe(false);
  });

  it('personal settings page: the keys it writes, with share, are those of docs/SETTINGS.md', async () => {
    const { host } = await open();
    for (const press of [
      () => click(control(host, TEXT.layout as string)),
      () => click(control(host, TEXT.fields as string)),
      () => click(control(host, TEXT.pages as string)),
      () => click(keepBox(host, 'Sales')),
      () => add(host, MIA),
    ]) {
      const n = sets().length;
      await press();
      await until(() => expect(sets()).toHaveLength(n + 1));
      await idle(host);
    }
    const doc = readFileSync('docs/SETTINGS.md', 'utf8').split('\n## ');
    const table = doc.find((part) => part.startsWith('personal\n')) ?? '';
    const keys = [...table.matchAll(/^\| `([a-z_.]+)` \|/gm)].map((m) => m[1]);
    expect(keys).toHaveLength(6);
    expect([...sets().map((s) => s?.key), 'share'].sort()).toEqual(keys.sort());
  });
});

type App = Awaited<ReturnType<typeof open>>;

/** The labels of the list in Settings; afterwards the app is where it was. */
async function settingsEntries(host: HTMLElement, router: App['router']): Promise<string[]> {
  const from = router.state.location.pathname;
  const links = () => [...host.querySelectorAll('[data-setting]')];
  await act(async () => router.history.push('/settings'));
  await until(() => expect(links()).not.toEqual([]));
  const labels = links().map(
    (el) => el.querySelector('[data-slot="settings-label"]')?.textContent ?? '',
  );
  expect(labels).toContain('Members');
  await act(async () => router.history.push(from));
  await until(() => expect(links()).toEqual([]));
  await settle();
  return labels;
}

const BO = { user: { id: 'u2', email: 'bo@acme.test', name: 'Bo' } };

/** The saves this tab gave up or that failed, by the code they ended with. */
function endedSaves(client: QueryClient): (string | undefined)[] {
  const codes: (string | undefined)[] = [];
  client.getMutationCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'error') return;
    codes.push((event.action.error as { code?: string }).code);
  });
  return codes;
}

/** Every error drawn from now on, also one that is gone again. */
function watchAlerts(host: HTMLElement): { seen: (string | null)[]; stop: () => void } {
  const seen: (string | null)[] = [];
  const observer = new MutationObserver(() => seen.push(...alerts(host)));
  observer.observe(host, { childList: true, subtree: true, characterData: true });
  return { seen, stop: () => observer.disconnect() };
}

/** Until the page stands for the second user, with everything it reads. */
async function drawnForBo(host: HTMLElement): Promise<void> {
  await until(() => expect(host.textContent).toContain('Bo'));
  await until(() => expect(host.querySelectorAll('[role="switch"]')).toHaveLength(3));
  await until(() => expect(offered(host)).toHaveLength(3));
  await settle();
}

/** The second user saves on a page of their own, as anybody does. */
async function savesAsBefore(host: HTMLElement): Promise<void> {
  const sent = sets().length;
  await click(control(host, TEXT.fields as string));
  await until(() => expect(isOn(control(host, TEXT.fields as string))).toBe(false));
  await idle(host);
  expect(sets().slice(sent)).toEqual([
    { module: 'personal', key: 'fields', value: false, expectedVersion: 4 },
  ]);
  expect(host.textContent).toContain(TEXT.saved);
  expect(alerts(host)).toEqual([]);
}

/** Runs `press` at the first `name` of the app's own events, after the app's listeners. */
async function atEvent(name: 'unauthenticated' | 'signed-out', press: () => void) {
  const { onAppEvent } = await import('../src/api.ts');
  let first = true;
  return onAppEvent(name, () => {
    if (first) press();
    first = false;
  });
}

/** Who is signed in is not answered before the function this gives back is called. */
function holdMe(): () => void {
  let answer = () => {};
  server.hold['me/get'] = new Promise((resolve) => {
    answer = resolve;
  });
  return answer;
}

/** The second user signs in on the sign-in page and opens the same page. */
async function signsInAfter({ router }: App, answerMe: () => void): Promise<void> {
  // The sign-in page waits for the answer that nobody is signed in: A's page stands so long, and
  // would draw what became of the press.
  await settle();
  answerMe();
  await until(() => expect(router.state.location.pathname).toBe('/login'));
  await settle();
  server.refuse = {};
  server.me = meOf(BO);
  await act(async () => router.history.push('/settings/personal'));
}

/** How the first user's time ends; `press` works their control before anything is drawn anew. */
const ENDS: Record<string, (app: App, press: () => void) => Promise<void>> = {
  'when `me` names the next': async ({ client }, press) => {
    const { onOtherUser } = await import('@erp/runtime');
    // In the tick in which the client learns of them: a moment later the page is theirs.
    const stop = onOtherUser(() => press());
    server.me = meOf(BO);
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
    });
    stop();
    expect(client.getQueryData(['me'])).toMatchObject(BO);
  },
  'after a refused session': async (app, press) => {
    const { api } = await import('../src/api.ts');
    const stop = await atEvent('unauthenticated', press);
    server.refuse = { 'me/get': 'UNAUTHENTICATED', 'branding/get': 'UNAUTHENTICATED' };
    const answerMe = holdMe();
    await act(async () => {
      await expect(api.branding.get()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    });
    stop();
    await signsInAfter(app, answerMe);
  },
  'after a sign-out the server answered': async (app, press) => {
    const stop = await atEvent('signed-out', press);
    server.refuse = { 'me/get': 'UNAUTHENTICATED' };
    const answerMe = holdMe();
    await act(async () => {
      const trigger = app.host.querySelector<HTMLElement>('[data-slot="user-menu"]');
      trigger?.focus();
      trigger?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
    });
    await settle();
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (el) => el.textContent === 'Sign out',
    );
    await act(async () => item?.click());
    await signsInAfter(app, answerMe);
    stop();
  },
};

describe('the page left open for the next user of the browser', () => {
  it.each(Object.entries(ENDS))(
    'personal settings page: left open by A, %s: a press then sends nothing in the name of B',
    async (_name, end) => {
      /** What is sent from A's end until B's page stands, without A's press or with it. */
      const sentAround = async (pressed: boolean) => {
        const app = await open();
        const saves = endedSaves(app.client);
        const old = control(app.host, TEXT.pages as string);
        /** What the press met: A's own control, still drawn. */
        const met: boolean[] = [];
        const errors = watchAlerts(app.host);
        server.sent.length = 0;
        await end(app, () => {
          if (!pressed) return;
          met.push(old.isConnected && !old.disabled);
          old.click();
        });
        await drawnForBo(app.host);
        errors.stop();
        expect(met).toEqual(pressed ? [true] : []);
        // The press did reach the save, which was given up in this tab.
        expect(saves).toEqual(pressed ? ['UNAUTHENTICATED'] : []);
        expect(errors.seen).toEqual([]);
        return { app, paths: server.sent.map(({ path }) => path).sort() };
      };
      // What B's shell and page read as they open is not A's: the same without any press.
      const { paths: own } = await sentAround(false);
      expect(own).toContain('settings/module/get');
      await close();
      vi.resetModules();
      server = newServer();

      const { app, paths } = await sentAround(true);
      expect(sets()).toEqual([]);
      expect(paths).toEqual(own);
      expect(server.settings.pages).toEqual({ value: false, version: 7 });
      expect(isOn(control(app.host, TEXT.pages as string))).toBe(false);
      await savesAsBefore(app.host);
    },
  );

  it('personal settings page: left open by A, a save that was given up is not drawn as a failed one', async () => {
    const { host, client } = await open();
    const { endOwnWork } = await import('@erp/runtime');
    const saves = endedSaves(client);
    const read = server.sent.length;
    // The session ended, and the page still stands: the sign-in page has not come yet.
    endOwnWork();
    await click(control(host, TEXT.pages as string));
    await until(() => expect(saves).toEqual(['UNAUTHENTICATED']));
    await idle(host);
    expect(alerts(host)).toEqual([]);
    expect(host.textContent).not.toContain(TEXT.saved);
    expect(server.sent).toHaveLength(read);
  });

  // RATE_LIMITED too: the app says that one in a toast of its own.
  it.each(['CONFLICT', 'RATE_LIMITED'])(
    'personal settings page: left open by A, a save on its way that ends with %s is not told to B',
    async (code) => {
      const { host, client } = await open();
      let release = () => {};
      server.hold['settings/module/set'] = new Promise((resolve) => {
        release = resolve;
      });
      await click(control(host, TEXT.pages as string));
      await until(() => expect(sets()).toHaveLength(1));
      server.me = meOf(BO);
      await act(async () => {
        await client.refetchQueries({ queryKey: ['me'] });
      });
      await drawnForBo(host);

      // B's page stands and has read everything: whatever is sent, kept or drawn now is A's.
      const kept = () =>
        client
          .getQueryCache()
          .getAll()
          .map(({ queryHash, state }) => [queryHash, state.dataUpdateCount, state.data]);
      const [sent, cached, drawn] = [
        server.sent.length,
        structuredClone(kept()),
        document.body.innerHTML,
      ];
      const saves = endedSaves(client);
      const errors = watchAlerts(host);
      server.refuse['settings/module/set'] = code;
      await act(async () => release());
      await until(() => expect(saves).toHaveLength(1));
      await settle();
      errors.stop();
      expect(server.sent).toHaveLength(sent);
      expect(kept()).toEqual(cached);
      expect(document.body.innerHTML).toBe(drawn);
      expect(errors.seen).toEqual([]);

      server.refuse = {};
      server.hold = {};
      await savesAsBefore(host);
    },
  );
});

describe('the members with a navigation of their own', () => {
  const openNavigation = async () => {
    const choice = (user: string) => ({ user, desktop: 'side', mobile: null });
    server.settings = {
      'navigation.members': { value: [MIA, OMAR, GONE].map(choice), version: 1 },
    };
    server.members = [{ ...member(OMAR, 'Omar'), name: '' }, member(MIA, 'Mia')];
    const { host } = await open('/settings/navigation');
    return () =>
      [...host.querySelectorAll('[data-navigation-member]')].map(
        (row) => row.querySelector('td')?.textContent,
      );
  };

  it('are named, by the address without a name, and never by an id', async () => {
    const shown = await openNavigation();
    await until(() => expect(shown()).toEqual(['Mia', 'omar@acme.test', TEXT.former]));
  });

  it('are not called former members while their names are unknown', async () => {
    server.refuse['members/list'] = 'INTERNAL_SERVER_ERROR';
    const shown = await openNavigation();
    await until(() => expect(shown()).toEqual([1, 2, 3].map((n) => `Name not available (${n})`)));
  });
});
