// What a user made of the app for themselves, in the real client (TUP1S07; docs/design/part-47.md
// section 6, Q47.110): the shell draws the menu, a page and the drawer in their order from the kept
// answer of `config.resolved`, each part only by its own key, follows the change feed, and gives
// nothing of it to the next user of the browser. The router and the shell are the real ones, the API
// is a stand-in, as in shell-personal.test.tsx.
//
// personal-answer.json is a real answer of `config.resolved`: a member of the CRM template with the
// role `admin` and every feature of the layer, after these calls of `personal.layout.change`
// (packages/server/test/personal/support.ts, `createPersonalWorld`), cut to the pages `company_list`
// and `company_detail`, their record types and the role held. Ids end as written here.
//   navigation  root: 4008 first, 4001 hidden; 4002: 4006 first, 4007 hidden
//   3004        500401#columns: 11103 first, 11105 hidden
//   3005        500505#tabs: `deals` first, `notes` hidden; 500501#fields: 11102 first, 11103 hidden
// `path 4` of packages/server/test/personal/layout-path.test.ts makes these calls and compares the
// file with the answer. When the template changed, record it again, never by hand:
//   WRITE_GOLDEN=1 pnpm test packages/server/test/personal/layout-path.test.ts
import { readFileSync } from 'node:fs';
import type { PersonalAnswer } from '@erp/api-contract';
import type { BlockNode, ResolvedConfig } from '@erp/config';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<(input?: unknown) => Promise<unknown>>();
  return {
    /** Every laying of a page: the layout and what is the user's own. */
    laid: vi.fn<(layout: unknown, own: unknown) => void>(),
    api: {
      me: { get: fn() },
      config: { resolved: fn() },
      branding: { get: fn() },
      device: { open: fn() },
      tenants: { mine: fn() },
      changes: { since: fn() },
      records: { list: fn(), get: fn(), totals: fn(), labels: fn() },
    },
  };
});

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));
// The real function, with a note of each call.
vi.mock('@erp/config', async (original) => {
  const real = await original<typeof import('@erp/config')>();
  const applyPersonalPage: typeof real.applyPersonalPage = (page, layout, own) => {
    fake.laid(layout, own);
    return real.applyPersonalPage(page, layout, own);
  };
  return { ...real, applyPersonalPage };
});

interface Answer {
  version: number;
  config: ResolvedConfig;
  personal?: PersonalAnswer;
}
const stored = (): Answer & { personal: PersonalAnswer } =>
  JSON.parse(readFileSync('apps/client/test/personal-answer.json', 'utf8'));
const idOf = (end: string) => `0190f200-0000-7000-8000-${end.padStart(12, '0')}`;
const LIST = idOf('3004');
const DETAIL = idOf('3005');
const COMPANY = idOf('101');
const RECORD = idOf('c0');

const LAYER = ['personal.layout', 'personal.fields', 'personal.pages', 'personal.share'];
const FEED = 'changes.feed';

const meWith = (features: string[], user = 'u1') => ({
  user: { id: user, email: `${user}@example.test`, name: `Person ${user}` },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {},
  features: ['core', ...features],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  stage: 'active',
  support: null,
});
const feedAnswer = (subjects: string[] = []) => ({
  cursor: 'c',
  reset: false,
  all: false,
  types: [],
  subjects,
  permissionsVersion: 1,
  configVersion: 1,
  pollSeconds: 15,
});
const company = {
  id: RECORD,
  typeId: COMPANY,
  ownerId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'u1',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'u1',
  version: 1,
  values: { [idOf('11101')]: 'Acme Works' },
};

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
let mounted: { root: Root; host: HTMLElement } | null = null;

const tick = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const configReads = () => fake.api.config.resolved.mock.calls.length;
const listed = () =>
  fake.api.records.list.mock.calls.map(([input]) => (input as { typeId: string }).typeId);

/**
 * The registry of the blocks, filled. They are a chunk of their own that the signed-in area waits for:
 * with an empty registry a page reads nothing, and what must not be read would prove nothing.
 */
async function filledRegistry() {
  const { loadBlocks, registry } = await import('../src/views/shell.tsx');
  await loadBlocks();
  return registry;
}

/** The app's modules, loaded afresh, rendered at `href`. */
async function mountApp(href = `/p/${LIST}`) {
  window.history.replaceState(null, '', href);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  const registry = await filledRegistry();
  const { loadPersonalCode } = await import('@erp/runtime');
  // The code of the layer and of the blocks drawn here, and of the route of a page.
  await loadPersonalCode();
  for (const type of ['list', 'detail', 'tabs', 'text']) await registry.get(type)?.component();
  await router.preloadRoute({ to: href } as never).catch(() => {});
  fake.laid.mockClear();
  for (const read of Object.values(fake.api.records)) read.mockClear();
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  queryClient.clear();
  fake.api.config.resolved.mockClear();
  // Fake time from here: the modules are loaded with real timers.
  vi.useFakeTimers();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  const routed = createElement(RouterProvider, { router });
  await act(async () => {
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(QueryClientProvider, { client: queryClient }, routed),
      ),
    );
  });
  await tick(100);
  expect(host.querySelector('[data-slot="app-shell"]')).not.toBeNull();
  // The start reads the configuration once.
  expect(configReads()).toBe(1);
  return { host, queryClient };
}
/** The labels of the top level of the side menu. */
const menu = () =>
  [...document.querySelectorAll('[data-slot="sidebar"] [data-slot="sidebar-menu"] > li')].map(
    (li) => li.querySelector('a, button')?.textContent,
  );
const texts = (selector: string) =>
  [...document.querySelectorAll(selector)].map((el) => el.textContent?.trim());
/** The heads of the list, without the arrow of the sorted one. */
const heads = () =>
  texts(`[data-block-id="${idOf('500401')}"] thead th`).map((head) => head?.replace(/\W+$/, ''));

const ROLE_MENU = ['Today', 'Dashboard', 'Sales', 'Tasks', 'Notes', 'Settings'];
const OWN_MENU = ['Tasks', 'Today', 'Sales', 'Notes', 'Settings'];
const ROLE_HEADS = ['Name', 'Industry', 'Size', 'Phone', 'Owner'];
const OWN_HEADS = ['Phone', 'Name', 'Size', 'Owner'];

beforeEach(() => {
  vi.resetModules();
  fake.laid.mockReset();
  fake.api.me.get.mockReset().mockResolvedValue(meWith(LAYER));
  fake.api.config.resolved.mockReset().mockImplementation(async () => stored());
  fake.api.branding.get.mockReset().mockResolvedValue({ name: 'Acme', logoUrl: null });
  fake.api.device.open.mockReset();
  fake.api.tenants.mine.mockReset().mockResolvedValue([]);
  fake.api.changes.since.mockReset().mockResolvedValue(feedAnswer());
  const { list, get, totals, labels } = fake.api.records;
  list.mockReset().mockImplementation(async (input) => ({
    rows: (input as { typeId: string }).typeId === COMPANY ? [company] : [],
    nextCursor: null,
  }));
  get.mockReset().mockResolvedValue(company);
  totals.mockReset().mockResolvedValue({ groups: [], truncated: false });
  labels.mockReset().mockResolvedValue({});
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
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

describe('the personal layer in the client', () => {
  it('client 1: the app starts in the order of the user', async () => {
    await mountApp();
    expect(menu()).toEqual(OWN_MENU);
    expect(heads()).toEqual(OWN_HEADS);
  });

  it('client 2: without the feature in me the role’s app is drawn, whatever the answer holds', async () => {
    fake.api.me.get.mockResolvedValue(meWith([]));
    await mountApp();
    expect(menu()).toEqual(ROLE_MENU);
    expect(heads()).toEqual(ROLE_HEADS);
    expect(fake.laid).not.toHaveBeenCalled();
  });

  it('client 3: without the layer in the answer the role’s app is drawn, whatever me lists', async () => {
    const { personal: _personal, ...answer } = stored();
    fake.api.config.resolved.mockImplementation(async () => answer);
    await mountApp();
    expect(menu()).toEqual(ROLE_MENU);
    expect(heads()).toEqual(ROLE_HEADS);
    expect(fake.laid).not.toHaveBeenCalled();
  });

  it('client 4: each part by its own key and its own word of the answer', async () => {
    const own = { id: idOf('e1'), typeId: COMPANY };
    const field = { ...own, label: 'My note', type: 'text' as const, options: [], position: 1 };
    const mine = { id: idOf('e2'), title: 'My week', position: 1 };
    const answer = stored();
    answer.personal = { ...answer.personal, fields: [field], pages: [mine] };
    fake.api.config.resolved.mockImplementation(async () => structuredClone(answer));
    const { queryClient } = await mountApp();
    const all = answer.personal.layouts;
    /** What the page was laid with last; each time it is another layer. */
    const last = () => {
      const [layout, given] = fake.laid.mock.lastCall as [unknown, { fields: []; pages: [] }];
      return { layout, fields: given.fields.length, pages: given.pages.length };
    };
    expect(last()).toEqual({ layout: all[LIST], fields: 1, pages: 1 });
    const now = async (features: string[]) => {
      fake.laid.mockClear();
      await act(async () => {
        queryClient.setQueryData(['me'], meWith(features) as never);
        await vi.advanceTimersByTimeAsync(100);
      });
    };
    // The arrangement goes, the fields stay; and the other way round.
    await now(LAYER.filter((key) => key !== 'personal.layout'));
    expect(last()).toEqual({ layout: {}, fields: 1, pages: 1 });
    // The own page has nobody's place any more: it stands behind the role's entries.
    expect(menu()).toEqual([...ROLE_MENU, 'My week']);
    await now(LAYER.filter((key) => key !== 'personal.fields'));
    expect(last()).toEqual({ layout: all[LIST], fields: 0, pages: 1 });
    expect(menu()).toEqual([...OWN_MENU, 'My week']);
    await now(['personal.layout']);
    expect(last()).toEqual({ layout: all[LIST], fields: 0, pages: 0 });
    expect(menu()).toEqual(OWN_MENU);

    // The other of the two processes: `me` still lists what the answer no longer allows.
    const { personalLayer } = await import('@erp/runtime');
    const { personal } = answer;
    const without = (part: 'layout' | 'fields' | 'pages') =>
      personalLayer({ personal: { ...personal, can: { ...personal.can, [part]: false } } }, LAYER);
    const { layouts, fields, pages } = personal;
    expect(without('layout')).toEqual({ layouts: {}, fields, pages });
    expect(without('fields')).toEqual({ layouts, fields: [], pages });
    expect(without('pages')).toEqual({ layouts, fields, pages: [] });
    expect(personalLayer({ personal }, undefined)).toBeUndefined();
    // Every part is on and nothing is in them: there is no layer, and its code is not asked for.
    const none = { ...personal, layouts: {}, fields: [], pages: [] };
    expect(personalLayer({ personal: none }, LAYER)).toBeUndefined();
    expect(personalLayer(undefined, LAYER)).toBeUndefined();
  });

  it('client 5: the layout a change answered is drawn without a request', async () => {
    const { queryClient } = await mountApp();
    const { withPersonalLayout } = await import('@erp/runtime');
    const put = (target: string | null, layout: Parameters<typeof withPersonalLayout>[2]) =>
      act(async () => {
        queryClient.setQueryData<Answer>(['config'], (kept) =>
          withPersonalLayout(kept, target, layout),
        );
        await vi.advanceTimersByTimeAsync(10);
      });
    const kept = () => queryClient.getQueryData<Answer>(['config'])?.personal;
    const root = { order: [idOf('4009'), idOf('4001')], hidden: [idOf('4050')] };
    await put('navigation', { root });
    expect(menu()).toEqual(['Notes', 'Settings', 'Dashboard', 'Sales', 'Tasks']);
    // The arrangement of the page is as it was.
    expect(heads()).toEqual(OWN_HEADS);
    // What a reset of one target answers, and that of all.
    await put('navigation', {});
    expect(menu()).toEqual(ROLE_MENU);
    expect(Object.keys(kept()?.layouts ?? {})).toEqual([LIST, DETAIL]);
    await put(null, {});
    expect(heads()).toEqual(ROLE_HEADS);
    expect(kept()).toEqual({ ...stored().personal, layouts: {} });
    expect(configReads()).toBe(1);
    // An answer without the layer has no place for a layout.
    const { personal: _personal, ...bare } = stored();
    expect(withPersonalLayout(bare, 'navigation', { root })).toBe(bare);
    expect(withPersonalLayout(undefined, 'navigation', { root })).toBeUndefined();
  });

  it('client 6: another browser of the user arranged the app: the feed names it, and it is drawn', async () => {
    fake.api.me.get.mockResolvedValue(meWith([FEED, ...LAYER]));
    await mountApp();
    expect(menu()).toEqual(OWN_MENU);
    const next = stored();
    next.personal.layouts = {
      navigation: { root: { order: [], hidden: [idOf('4008')] } },
      [LIST]: { [`${idOf('500401')}#columns`]: { order: [], hidden: [idOf('11106')] } },
    };
    fake.api.config.resolved.mockImplementation(async () => next);
    await tick(20_000);
    expect(configReads()).toBe(1);
    fake.api.changes.since.mockResolvedValueOnce(feedAnswer(['personal']));
    await tick(61_000);
    expect(configReads()).toBe(2);
    expect(menu()).toEqual(['Today', 'Dashboard', 'Sales', 'Notes', 'Settings']);
    expect(heads()).toEqual(['Name', 'Industry', 'Phone', 'Owner']);
  });

  it('client 7: another user who signs in in the same browser gets nothing of it', async () => {
    const { host } = await mountApp();
    expect(menu()).toEqual(OWN_MENU);
    // The same workspace, role, features and versions; they arranged nothing.
    fake.api.me.get.mockResolvedValue(meWith(LAYER, 'u2'));
    let answer: (value: unknown) => void = () => {};
    fake.api.config.resolved.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await tick(31_000);
    // Nothing is drawn while their own answer is on its way.
    expect(host.querySelector('[data-slot="app-shell"]')).toBeNull();
    const theirs = stored();
    theirs.personal.layouts = {};
    fake.laid.mockClear();
    await act(async () => {
      answer(theirs);
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(host.textContent).toContain('Person u2');
    expect(menu()).toEqual(ROLE_MENU);
    expect(heads()).toEqual(ROLE_HEADS);
    expect(fake.laid).not.toHaveBeenCalled();
  });

  it('client 8: the page and the drawer are drawn from the stored answer, and laid once each', async () => {
    await mountApp(`/p/${LIST}?drawer=${DETAIL}&drawer.item=${RECORD}`);
    await tick(1000);
    expect(heads()).toEqual(OWN_HEADS);
    // The group the page is in: `Companies` first, without `Contacts`.
    const group = '[data-slot="sidebar"] [data-slot="sidebar-menu-sub"] > li';
    expect(texts(group)).toEqual(['Companies', 'Deals', 'Quotes']);
    const drawer = '[data-slot="drawer-page"]';
    expect(texts(`${drawer} [role="tab"]`)).toEqual(['Deals', 'Details', 'Contacts']);
    // The fields of the detail in its two sections.
    expect(texts(`${drawer} dt`)).toEqual([
      'Website',
      'Name',
      'Email',
      'Industry',
      'Size',
      'Address',
      'Owner',
    ]);
    // Once each, by who read them ahead and who draws them together.
    expect(fake.laid).toHaveBeenCalledTimes(2);
    // `me` is read again, and another address draws the shell anew: the pages are not laid again.
    const asked = fake.api.me.get.mock.calls.length;
    await tick(95_000);
    expect(fake.api.me.get.mock.calls.length).toBeGreaterThan(asked);
    const { router } = await import('../src/router.tsx');
    await act(async () => {
      router.history.push(`/p/${LIST}`);
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(document.querySelector(drawer)).toBeNull();
    expect(heads()).toEqual(OWN_HEADS);
    expect(fake.laid).toHaveBeenCalledTimes(2);
  });

  it('client 9: a page is loaded before it opens without the reading of what the user hid', async () => {
    const CONTACT = idOf('102');
    const TWO = idOf('d0');
    const list = (id: string, typeId: string, field: string): BlockNode => ({
      id,
      type: 'list',
      v: 1,
      settings: { typeId, columns: [{ field }], sort: [], pageSize: 10, userFilter: false },
    });
    const root: BlockNode = {
      id: idOf('d1'),
      type: 'text',
      v: 1,
      settings: { text: { en: 'Two lists' } },
      children: [
        list(idOf('d2'), COMPANY, idOf('11101')),
        list(idOf('d3'), CONTACT, idOf('11201')),
      ],
    };
    const answer = stored();
    const page = { id: TWO, key: 'two', title: { en: 'Two' }, params: [], vars: [], root };
    answer.config.pages.push(page);
    answer.config.navigation.push({
      ...{ id: idOf('d4'), key: 'two', label: { en: 'Two' }, pageId: TWO, children: [] },
    });
    answer.personal.layouts[TWO] = { [`${root.id}/children`]: { order: [], hidden: [idOf('d3')] } };
    fake.api.config.resolved.mockImplementation(async () => answer);
    // The hidden list would never have its answer, and the page would wait for it.
    const usual = fake.api.records.list.getMockImplementation();
    fake.api.records.list.mockImplementation((input) =>
      (input as { typeId: string }).typeId === CONTACT
        ? new Promise(() => {})
        : (usual?.(input) as Promise<unknown>),
    );
    await mountApp();
    const link = document.querySelector<HTMLElement>(`[data-slot="sidebar"] a[href="/p/${TWO}"]`);
    await act(async () => {
      link?.click();
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(window.location.pathname).toBe(`/p/${TWO}`);
    expect(document.querySelector('h1')?.textContent).toBe('Two');
    expect(document.querySelector(`[data-block-id="${idOf('d2')}"]`)).not.toBeNull();
    expect(listed()).toContain(COMPANY);
    expect(listed()).not.toContain(CONTACT);
  });

  it('client 10: who signed in while a page waited for the code of the layer keeps their own cache', async () => {
    let come: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      come = resolve;
    });
    vi.doMock('../../../packages/runtime/src/personal/laying.ts', async () => {
      await gate;
      return import('@erp/config');
    });
    try {
      const { queryClient } = await import('../src/api.ts');
      const pages = await import('../src/page-data.ts');
      const { heldRuntimeClient, loadRuntimePage, runtimeClient } = pages;
      const registry = await filledRegistry();
      const [first, second] = [meWith(LAYER), meWith(LAYER, 'u2')];
      queryClient.setQueryData(['me'], first as never);
      queryClient.setQueryData(['config'], stored() as never);
      const loaded = loadRuntimePage(registry, `/p/${LIST}`);
      // The next user is there, their configuration not yet.
      queryClient.setQueryData(['me'], second as never);
      queryClient.removeQueries({ queryKey: ['config'] });
      const theirs = runtimeClient(second);
      come();
      await loaded;
      expect(heldRuntimeClient(first)).toBeUndefined();
      expect(heldRuntimeClient(second)).toBe(theirs);
      expect(fake.api.records.list).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock('../../../packages/runtime/src/personal/laying.ts');
    }
  });

  // The other ends of that wait, each with only one of `me` and the answer changed, so that each of
  // the two looks after it is needed; and what is so now is read, not merely the old left alone.
  it.each([
    ['client 11: signed out', () => ({ me: undefined, answer: undefined }), 'nobody'],
    [
      'client 12: the same user in another workspace, with the same answer at hand',
      (answer: Answer) => ({
        me: { ...meWith(LAYER), tenant: { id: 't2', name: 'Beta', subdomain: 'beta' } },
        answer,
      }),
      'the one who is there',
    ],
    [
      'client 13: the same user, whose role no longer has the page',
      (answer: Answer, me: unknown) => {
        const config = { ...answer.config, pages: [], navigation: [] };
        return { me, answer: { ...answer, version: answer.version + 1, config } };
      },
      'nobody',
    ],
  ])(
    '%s, while a page waited for the code of the layer: only what is so now is read',
    async (_name, then, reads) => {
      let come: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        come = resolve;
      });
      vi.doMock('../../../packages/runtime/src/personal/laying.ts', async () => {
        await gate;
        return import('@erp/config');
      });
      try {
        const { queryClient } = await import('../src/api.ts');
        const { heldRuntimeClient, loadRuntimePage } = await import('../src/page-data.ts');
        const registry = await filledRegistry();
        const [first, answer] = [meWith(LAYER), stored()];
        queryClient.setQueryData(['me'], first as never);
        queryClient.setQueryData(['config'], answer as never);
        const loaded = loadRuntimePage(registry, `/p/${LIST}`);
        const now = then(queryClient.getQueryData(['config']) as Answer, first);
        for (const [key, data] of [
          ['me', now.me],
          ['config', now.answer],
        ] as const) {
          if (data === undefined) queryClient.removeQueries({ queryKey: [key] });
          else queryClient.setQueryData([key], data as never);
        }
        come();
        await loaded;
        // Whoever is still there may have a cache; the one who is gone has none.
        if (now.me !== first) expect(heldRuntimeClient(first)).toBeUndefined();
        if (reads === 'nobody') {
          expect(fake.api.records.list).not.toHaveBeenCalled();
        } else {
          expect(heldRuntimeClient(now.me as typeof first)).toBeDefined();
          expect(listed()).toEqual([COMPANY]);
        }
      } finally {
        vi.doUnmock('../../../packages/runtime/src/personal/laying.ts');
      }
    },
  );

  it('client 14: a page the user hid from the menu is loaded before it opens like any other', async () => {
    const { queryClient } = await import('../src/api.ts');
    const { loadRuntimePage } = await import('../src/page-data.ts');
    const registry = await filledRegistry();
    const answer = stored();
    // The group that holds the only entry of the page.
    answer.personal.layouts.navigation?.root?.hidden.push(idOf('4002'));
    queryClient.setQueryData(['me'], meWith(LAYER) as never);
    queryClient.setQueryData(['config'], answer as never);
    await loadRuntimePage(registry, `/p/${LIST}`);
    expect(listed()).toEqual([COMPANY]);
  });

  it('client 15: an own page stands where the user put it, and one they hid is not in the menu', async () => {
    const [week, month] = [
      { id: idOf('e2'), title: 'My week', position: 0 },
      { id: idOf('e3'), title: 'My month', position: 1 },
    ];
    const answer = stored();
    answer.personal.pages = [week, month];
    // The whole order, as a change writes it, with `Dashboard` and one of the two pages hidden.
    const ids = answer.config.navigation.map(({ id }) => id);
    const root = { order: [week.id, ...ids, month.id], hidden: [idOf('4001'), month.id] };
    answer.personal.layouts.navigation = { root };
    fake.api.config.resolved.mockImplementation(async () => structuredClone(answer));
    await mountApp();
    expect(menu()).toEqual(['My week', 'Today', 'Sales', 'Tasks', 'Notes', 'Settings']);
    const own = [...document.querySelectorAll('a[href^="/my/"]')].map((a) =>
      a.getAttribute('href'),
    );
    expect([...new Set(own)]).toEqual([`/my/${week.id}`]);
  });
});
