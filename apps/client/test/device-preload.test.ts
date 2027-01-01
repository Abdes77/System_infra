// The code of the start screen's blocks, loaded before the first render of a start from the copy
// (`preloadStartScreen`, T13AS10, KI1): the blocks of the page at the address, by the stored
// configuration the start confirmed, each once its feature is on; never longer than
// `START_BLOCKS_WAIT_MS`; nothing without a boot or for an address that is no page. The API client
// is a fake (`@orpc/client` is replaced); IndexedDB is in memory (fake-indexeddb, through the
// runtime's test helper). Each test loads the app's modules afresh.
import type { BlockRegistry } from '@erp/blocks';
import { importDeviceKey, openDeviceStore, wipeAllDeviceCopies } from '@erp/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rawKey } from '../../../packages/runtime/test/device/fake-idb.ts';

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<(input?: unknown) => Promise<unknown>>();
  return {
    api: {
      me: { get: fn() },
      config: { resolved: fn() },
      branding: { get: fn() },
      device: { open: fn() },
      tenants: { mine: fn() },
    },
  };
});

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const PROFILE = 't1:u1';
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const PAGE_ID = '0190f500-0000-7000-8000-000000000001';
const V = { permissionsVersion: 1, configVersion: 1 };
const ME = {
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {
    customize: false,
    manageMembers: false,
    'config.edit.pages': false,
    'config.edit.data': false,
    'config.edit.workflows': false,
    'config.edit.roles': false,
    'config.publish': false,
  },
  features: ['core', 'device.copy'],
  ...V,
  billingAlert: null,
  locked: false,
  support: null,
};
const node = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  type,
  v: 1,
  settings: {},
  ...extra,
});
/** A page: a tabs block holding a list, a block of a feature that is off, and a text in a slot. */
const RESOLVED = {
  version: 1,
  config: {
    recordTypes: [],
    navigation: [],
    roles: [],
    heldRoleIds: [],
    grants: {},
    pages: [
      {
        id: PAGE_ID,
        key: 'x_page',
        title: { en: 'Page' },
        params: [],
        vars: [],
        root: node('n1', 'x_tabs', {
          children: [node('n2', 'x_list'), node('n3', 'x_off')],
          slots: { side: [node('n4', 'x_text')] },
        }),
      },
    ],
  },
};

/**
 * A registry of fake block types; each `component` resolves when the test lets it. `shown` gives
 * a type its answer to "has this person something to see here".
 */
function registry(hang: string[] = [], shown: Record<string, () => boolean> = {}) {
  const loaders = new Map<string, ReturnType<typeof vi.fn>>();
  const def = (type: string, feature: string) => {
    const component = vi.fn(() =>
      hang.includes(type) ? new Promise<never>(() => {}) : Promise.resolve({ default: () => null }),
    );
    loaders.set(type, component);
    const settings = { safeParse: (data: unknown) => ({ success: true, data }) };
    const asked = shown[type] && { version: 1, settings, shown: shown[type] };
    return { type, feature, component, ...asked };
  };
  const defs = new Map(
    [
      def('x_tabs', 'core'),
      def('x_list', 'core'),
      def('x_off', 'x.off'),
      def('x_text', 'core'),
      def('x_unused', 'core'),
    ].map((d) => [d.type, d]),
  );
  const reg = {
    get: (type: string) => defs.get(type),
    register: () => {},
    list: () => [...defs.values()],
  } as unknown as BlockRegistry;
  const loaded = () => [...loaders].filter(([, f]) => f.mock.calls.length > 0).map(([t]) => t);
  return { reg, loaded };
}

/** The same workspace with a page "Today", which the menu links to, and with one more there. */
const TODAY_ID = '0190f500-0000-7000-8000-000000000002';
const WITH_TODAY = {
  ...RESOLVED,
  config: {
    ...RESOLVED.config,
    navigation: [PAGE_ID, TODAY_ID].map((pageId) => ({ id: pageId, pageId, children: [] })),
    pages: [
      ...RESOLVED.config.pages,
      { ...RESOLVED.config.pages[0], id: TODAY_ID, key: 'today', root: node('t1', 'x_unused') },
    ],
  },
};

/** Stores the profile of `t1:u1` with `me` and the configuration, as a past visit did. */
async function seedProfile(me: object, resolved: object): Promise<string> {
  const { raw } = rawKey();
  const store = await openDeviceStore(PROFILE, await importDeviceKey(raw));
  await store.setProfile({ storeId: STORE_ID, branding: null });
  const versions = { ...V, items: [], digest: null };
  expect(await store.put(['me'], 'me', null, me, versions)).toBe(true);
  expect(await store.put(['config'], 'config', null, resolved, versions)).toBe(true);
  await store.writeLastScreen({ path: `/p/${PAGE_ID}`, keys: [['me'], ['config']] });
  await store.writeIndex();
  return raw;
}

const answer = (key: string, me: object) => ({
  mode: 'device',
  storeId: STORE_ID,
  key,
  fresh: false,
  me,
  types: [],
  same: [],
  changed: [],
  checkedAt: '2026-12-09T00:00:00.000Z',
});

/** The app's device module, loaded afresh and started from the stored profile. */
async function started(resolved: object = RESOLVED, me: object = ME) {
  const raw = await seedProfile(me, resolved);
  fake.api.device.open.mockResolvedValue(answer(raw, me));
  const device = await import('../src/device.ts');
  await device.startDevice();
  expect(device.currentDeviceBoot()).not.toBeNull();
  return device;
}

beforeEach(async () => {
  vi.resetModules();
  await wipeAllDeviceCopies();
  fake.api.me.get.mockReset().mockResolvedValue(ME);
  fake.api.config.resolved.mockReset().mockResolvedValue(RESOLVED);
  fake.api.branding.get.mockReset().mockResolvedValue({ name: 'Acme', logoUrl: null });
  fake.api.device.open.mockReset();
  fake.api.tenants.mine.mockReset().mockResolvedValue([]);
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('preloadStartScreen', () => {
  it('loads the code of every block of the page at the address whose feature is on', async () => {
    const device = await started();
    const { reg, loaded } = registry();
    await device.preloadStartScreen(reg, `/p/${PAGE_ID}`);
    expect(loaded().sort()).toEqual(['x_list', 'x_tabs', 'x_text']);
    // Nothing was asked of the server for it.
    expect(fake.api.config.resolved).not.toHaveBeenCalled();
    expect(fake.api.me.get).not.toHaveBeenCalled();
  });

  it('loads at `/`, where the installed app starts, the blocks of the page it leads to', async () => {
    const device = await started(WITH_TODAY);
    const { reg, loaded } = registry();
    await device.preloadStartScreen(reg, '/');
    expect(loaded()).toEqual(['x_unused']);
  });

  it('loads the code of the user’s own order with that of the blocks, only for who has one', async () => {
    const laying = vi.fn(() => ({}));
    vi.doMock('../../../packages/runtime/src/personal/laying.ts', laying);
    const { reg, loaded } = registry();
    const me = { ...ME, features: [...ME.features, 'personal.layout'] };
    const personal = {
      can: { layout: true, fields: false, pages: false, share: 'off' },
      layouts: { [PAGE_ID]: { 'n1/children': { order: [], hidden: ['n2'] } } },
      keep: [],
      fields: [],
      pages: [],
    };
    const nothing = await started({ ...RESOLVED, personal: { ...personal, layouts: {} } }, me);
    await nothing.preloadStartScreen(reg, `/p/${PAGE_ID}`);
    expect(laying).not.toHaveBeenCalled();
    vi.resetModules();
    await wipeAllDeviceCopies();
    const arranged = await started({ ...RESOLVED, personal }, me);
    await arranged.preloadStartScreen(reg, `/p/${PAGE_ID}`);
    expect(laying).toHaveBeenCalledTimes(1);
    // Which blocks are loaded follows the configuration.
    expect(loaded().sort()).toEqual(['x_list', 'x_tabs', 'x_text']);
    vi.doUnmock('../../../packages/runtime/src/personal/laying.ts');
  });

  it('asks for the code of the user’s own order beside the definitions of the blocks, not behind them', async () => {
    const laying = vi.fn(() => ({}));
    vi.doMock('../../../packages/runtime/src/personal/laying.ts', laying);
    const device = await started(
      {
        ...RESOLVED,
        personal: {
          can: { layout: true, fields: false, pages: false, share: 'off' },
          layouts: { navigation: { root: { order: [], hidden: ['n9'] } } },
          keep: [],
          fields: [],
          pages: [],
        },
      },
      { ...ME, features: [...ME.features, 'personal.layout'] },
    );
    const { reg } = registry();
    // The definitions never come: the first drawing waits for both, so neither waits for the other.
    await device.preloadStartScreen(reg, `/p/${PAGE_ID}`, new Promise(() => {}));
    expect(laying).toHaveBeenCalledTimes(1);
    vi.doUnmock('../../../packages/runtime/src/personal/laying.ts');
  });

  it('passes over a locked page at `/`, as the way from `/` does', async () => {
    const me = {
      ...ME,
      shell: {
        user: [],
        settings: [],
        menu: [
          {
            key: 'x_today',
            labelKey: 'shell:x',
            to: '/module/x_today',
            icon: 'sun',
            locked: 'plan',
            pageId: TODAY_ID,
          },
        ],
        numbers: [],
        ask: false,
      },
    };
    const device = await started(WITH_TODAY, me);
    const { reg, loaded } = registry();
    await device.preloadStartScreen(reg, '/');
    expect(loaded().sort()).toEqual(['x_list', 'x_tabs', 'x_text']);
  });

  it('loads no code for a block that is not shown, and still loads the others', async () => {
    const device = await started();
    const absent = vi.fn(() => false);
    const { reg, loaded } = registry([], { x_list: absent, x_text: () => true });
    await device.preloadStartScreen(reg, `/p/${PAGE_ID}`);
    expect(loaded().sort()).toEqual(['x_tabs', 'x_text']);
    expect(absent).toHaveBeenCalledWith({}, { features: ME.features, recordTypes: [] });
  });

  it('waits at most START_BLOCKS_WAIT_MS for code that does not come', async () => {
    const device = await started();
    const { reg, loaded } = registry(['x_list']);
    const at = performance.now();
    await device.preloadStartScreen(reg, `/p/${PAGE_ID}`);
    const waited = performance.now() - at;
    expect(loaded()).toContain('x_list');
    expect(waited).toBeGreaterThanOrEqual(device.START_BLOCKS_WAIT_MS - 20);
    expect(waited).toBeLessThan(device.START_BLOCKS_WAIT_MS + 1000);
  });

  it('waits for the definitions of the blocks first, and then loads the code', async () => {
    const device = await started();
    const { reg, loaded } = registry();
    let arrive = () => {};
    const definitions = new Promise<void>((resolve) => (arrive = resolve));
    const done = device.preloadStartScreen(reg, `/p/${PAGE_ID}`, definitions);
    await Promise.resolve();
    expect(loaded()).toEqual([]);
    arrive();
    await done;
    expect(loaded().sort()).toEqual(['x_list', 'x_tabs', 'x_text']);
  });

  it.each([
    ['do not come', () => new Promise<void>(() => {})],
    ['cannot be loaded', () => Promise.reject(new Error('away'))],
  ])('starts all the same when the definitions %s, within the same time', async (_what, make) => {
    const device = await started();
    const { reg, loaded } = registry();
    const at = performance.now();
    await device.preloadStartScreen(reg, `/p/${PAGE_ID}`, make());
    expect(performance.now() - at).toBeLessThan(device.START_BLOCKS_WAIT_MS + 1000);
    expect(loaded()).toEqual([]);
  });

  it('loads nothing for an address that is no page, or a page the configuration lacks', async () => {
    const device = await started();
    const { reg, loaded } = registry();
    await device.preloadStartScreen(reg, '/');
    await device.preloadStartScreen(reg, '/settings/members');
    await device.preloadStartScreen(reg, '/p/0190f500-0000-7000-8000-00000000ffff');
    expect(loaded()).toEqual([]);
  });

  it('loads nothing without a start from the copy', async () => {
    const device = await import('../src/device.ts');
    await device.startDevice();
    expect(device.currentDeviceBoot()).toBeNull();
    const { reg, loaded } = registry();
    await device.preloadStartScreen(reg, `/p/${PAGE_ID}`);
    expect(loaded()).toEqual([]);
    // Definitions that fail then are nobody's error here either (an unhandled one fails the run).
    await device.preloadStartScreen(reg, `/p/${PAGE_ID}`, Promise.reject(new Error('away')));
    await new Promise((r) => setTimeout(r));
    expect(loaded()).toEqual([]);
  });
});
