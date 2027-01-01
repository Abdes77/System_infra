// `warmApp` (docs/design/part-13.md 2.13): the order of the pages, the limit, one at a time, once
// per start, the waits (the first page settled, the browser idle) and every case in which nothing
// is warmed; then `AppRuntime`, which calls it only for a start with a device copy.
import { type BlockDefinition, createRegistry } from '@erp/blocks';
import type { ResolvedConfig } from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { offerAhead } from '../../src/data/ahead.ts';
import { ME_KEY } from '../../src/data/keys.ts';
import { AppRuntime, type DeviceBoot, warmApp } from '../../src/index.ts';
import type { RuntimeShared } from '../../src/render/context.tsx';
import { parseHref } from '../../src/render/location.ts';
import { openablePages } from '../../src/render/reach.ts';
import { deferred, fakeApi, meOf } from '../data/helpers.tsx';
import { config, i18n, nav, node, page } from '../render/helpers.tsx';

const settings = z.object({ type: z.string() });
/** A block that declares one list read of the type its settings name. */
const rowsBlock: BlockDefinition<z.infer<typeof settings>> = {
  type: 'rows',
  version: 1,
  feature: 'core',
  settings,
  migrate: (s) => settings.parse(s),
  data: (s) => [{ source: 'records', kind: 'list', typeId: s.type, sort: [], limit: 10 }],
  ahead: () => ['test.warm'],
  component: async () => ({ default: () => <p>rows</p> }),
};

/** A page named `id` whose one block reads the type `id`. */
const ahead = vi.fn(async () => {});
offerAhead('test.warm', ahead);
const pageOf = (id: string) => page(id, id, node('rows', { type: id }));

const registry = createRegistry();
registry.register(rowsBlock);

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

function configOf(
  pageIds: string[],
  navigation: string[],
  homePageId?: string,
): ResolvedConfig & { homePageId?: string } {
  return {
    ...config(
      pageIds.map(pageOf),
      navigation.map((id) => nav(`i-${id}`, id, id)),
    ),
    ...(homePageId ? { homePageId } : {}),
  };
}

function sharedOf(cfg: ResolvedConfig, api = fakeApi().api, at = '/p/none'): RuntimeShared {
  return {
    config: cfg,
    registry,
    api,
    location: parseHref(at),
    navigate: () => {},
    openable: openablePages(cfg),
  };
}

function clientWith(features = ['core', 'device.copy']): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(ME_KEY, { ...meOf(), features });
  return client;
}

const flush = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
/** Past the settle second and the browser's idle moment. */
const idleMoment = () => flush(1000 + 10);

/** The types the list reads asked for, in order. */
const asked = (api: ReturnType<typeof fakeApi>) =>
  api.list.mock.calls.map((c) => (c[0] as { typeId: string }).typeId);

let cancel: (() => void) | undefined;
let idle: (() => void)[];

beforeEach(() => {
  vi.useFakeTimers();
  idle = [];
  vi.stubGlobal('requestIdleCallback', (run: () => void) => idle.push(run));
  vi.stubGlobal('cancelIdleCallback', () => {});
});
afterEach(() => {
  cancel?.();
  cancel = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'connection');
});

async function warm(
  cfg: ResolvedConfig,
  api: ReturnType<typeof fakeApi>,
  client = clientWith(),
  at?: string,
  options?: { max?: number },
) {
  cancel = warmApp(sharedOf(cfg, api.api, at), client, options);
  await idleMoment();
  for (const run of idle.splice(0)) await act(async () => run());
  await flush(10);
  return client;
}

describe('warmApp', () => {
  it('warms the home page first, then the navigation targets in their order', async () => {
    const api = fakeApi();
    await warm(configOf(ids(4), ['p1', 'p0', 'p2', 'p3'], 'p0'), api);
    expect(asked(api)).toEqual(['p0', 'p1', 'p2', 'p3']);
  });

  it('warms the page the user lands on first: "Today" where no role names a home page', async () => {
    const api = fakeApi();
    const cfg = configOf(ids(3), ids(3));
    const last = cfg.pages.find((p) => p.id === 'p2');
    if (!last) throw new Error('no page p2');
    last.key = 'today';
    await warm(cfg, api);
    expect(asked(api)).toEqual(['p2', 'p0', 'p1']);
  });

  it('warms no page of a locked module', async () => {
    const api = fakeApi();
    const client = clientWith();
    client.setQueryData(ME_KEY, (me: object | undefined) => ({
      ...me,
      shell: { menu: [{ key: 'x', locked: 'plan', pageId: 'p0' }] },
    }));
    await warm(configOf(ids(3), ids(3), 'p0'), api, client);
    expect(asked(api)).toEqual(['p1', 'p2']);
  });

  it('leaves what a block reads beside records to the opening of its page', async () => {
    ahead.mockClear();
    const api = fakeApi();
    await warm(configOf(ids(2), ids(2)), api);
    expect(asked(api)).toEqual(['p0', 'p1']);
    expect(ahead).not.toHaveBeenCalled();
  });

  it('leaves out duplicates and the open page, and takes no home page when none is named', async () => {
    const api = fakeApi();
    await warm(configOf(ids(4), ['p1', 'p2', 'p2', 'p3', 'p1'], 'p2'), api, undefined, '/p/p3');
    expect(asked(api)).toEqual(['p2', 'p1']);

    const other = fakeApi();
    await warm(configOf(ids(3), ['p0', 'p1']), other, clientWith());
    expect(asked(other)).toEqual(['p0', 'p1']);
  });

  it('warms the top-level items only, and at most eight pages', async () => {
    const api = fakeApi();
    const cfg = configOf(ids(14), [...ids(12), 'p13'], 'p13');
    // A subpage under the first item is not a top-level target.
    cfg.navigation[0]?.children.push(nav('sub', 'sub', 'p12'));
    await warm(cfg, api);
    expect(asked(api)).toEqual(['p13', 'p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6']);

    const small = fakeApi();
    await warm(configOf(ids(5), ids(5)), small, clientWith(), undefined, { max: 2 });
    expect(asked(small)).toEqual(['p0', 'p1']);
  });

  it('warms a home page that only the role names (no navigation item links to it) first', async () => {
    const api = fakeApi();
    await warm(configOf(ids(10), ids(3), 'p9'), api);
    expect(asked(api)).toEqual(['p9', 'p0', 'p1', 'p2']);
  });

  it('gives no place to a home page that does not open', async () => {
    const api = fakeApi();
    // p9 is named as the home page but is not among the pages the user gets, so it does not open
    // (a home page that is among them opens by itself, `openablePages`).
    await warm(configOf(ids(9), ids(9), 'p9'), api);
    expect(asked(api)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
  });

  it('warms one page at a time: the next starts when the client is no longer fetching', async () => {
    const api = fakeApi();
    const first = deferred<{ rows: never[]; nextCursor: null }>();
    api.list.mockImplementationOnce(() => first.promise);
    await warm(configOf(ids(3), ids(3)), api);
    expect(asked(api)).toEqual(['p0']);
    await flush(500);
    expect(asked(api)).toEqual(['p0']);

    first.resolve({ rows: [], nextCursor: null });
    await flush(10);
    expect(asked(api)).toEqual(['p0', 'p1', 'p2']);
  });

  it('runs once per start', async () => {
    const api = fakeApi();
    const cfg = configOf(ids(3), ids(3));
    const client = await warm(cfg, api);
    expect(asked(api)).toEqual(['p0', 'p1', 'p2']);

    await warm(cfg, api, client);
    expect(asked(api)).toEqual(['p0', 'p1', 'p2']);
  });

  it('waits until no query has been fetching for a second, and then for an idle browser', async () => {
    const api = fakeApi();
    const client = clientWith();
    const slow = deferred<string>();
    void client.prefetchQuery({ queryKey: ['slow'], queryFn: () => slow.promise });
    cancel = warmApp(sharedOf(configOf(ids(2), ids(2)), api.api), client);
    await flush(5000);
    expect(idle).toHaveLength(0);
    expect(asked(api)).toEqual([]);

    slow.resolve('done');
    await flush(900);
    expect(idle).toHaveLength(0);
    await flush(200);
    // Settled: the browser is asked for an idle moment, and nothing is read before it comes.
    expect(idle).toHaveLength(1);
    expect(asked(api)).toEqual([]);
    await act(async () => idle[0]?.());
    await flush(10);
    expect(asked(api)).toEqual(['p0', 'p1']);
  });

  it('starts two seconds after the page settled when the browser has no idle callback', async () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    const api = fakeApi();
    cancel = warmApp(sharedOf(configOf(ids(2), ids(2)), api.api), clientWith());
    await flush(1000 + 1990);
    expect(asked(api)).toEqual([]);
    await flush(20);
    expect(asked(api)).toEqual(['p0', 'p1']);
  });

  it('can be cancelled before it starts', async () => {
    const api = fakeApi();
    cancel = warmApp(sharedOf(configOf(ids(2), ids(2)), api.api), clientWith());
    await flush(500);
    cancel();
    await idleMoment();
    for (const run of idle.splice(0)) await act(async () => run());
    await flush(10);
    expect(asked(api)).toEqual([]);
  });

  it.each([
    ['a data saver', { saveData: true, effectiveType: '4g' }],
    ['a 2G connection', { effectiveType: '2g' }],
    ['a slow 2G connection', { effectiveType: 'slow-2g' }],
  ])('warms nothing on %s', async (_name, connection) => {
    Object.defineProperty(navigator, 'connection', { value: connection, configurable: true });
    const api = fakeApi();
    await warm(configOf(ids(3), ids(3)), api);
    expect(asked(api)).toEqual([]);
  });

  it('warms on a fast connection', async () => {
    Object.defineProperty(navigator, 'connection', {
      value: { saveData: false, effectiveType: '4g' },
      configurable: true,
    });
    const api = fakeApi();
    await warm(configOf(ids(2), ids(2)), api);
    expect(asked(api)).toEqual(['p0', 'p1']);
  });

  it('reads a page by the root the shell draws it by, and chooses the pages by the configuration', async () => {
    const api = fakeApi();
    const cfg = configOf(ids(2), ids(2));
    const rootOf = (of: ResolvedConfig['pages'][number]) =>
      of.id === 'p0' ? node('rows', { type: 'own-order' }) : of.root;
    cancel = warmApp({ ...sharedOf(cfg, api.api), rootOf }, clientWith());
    await idleMoment();
    for (const run of idle.splice(0)) await act(async () => run());
    await flush(10);
    expect(asked(api)).toEqual(['own-order', 'p1']);
  });

  it('warms nothing without the feature device.copy', async () => {
    const api = fakeApi();
    await warm(configOf(ids(3), ids(3)), api, clientWith(['core']));
    expect(asked(api)).toEqual([]);
  });
});

describe('AppRuntime', () => {
  /** A device boot that only counts what the runtime asks of it. */
  const fakeBoot = (): DeviceBoot =>
    ({
      hydrate: () => {},
      attach: () => () => {},
      follow: async () => {},
      drawn: async () => {},
    }) as unknown as DeviceBoot;

  async function mount(device: DeviceBoot | undefined) {
    const api = fakeApi();
    api.me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'device.copy'] }));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <AppRuntime
            config={configOf(ids(3), ids(3))}
            registry={registry}
            api={api.api}
            location="/p/none"
            navigate={() => {}}
            {...(device ? { device } : {})}
          >
            <p>content</p>
          </AppRuntime>
        </I18nextProvider>,
      );
    });
    await flush(4000);
    for (const run of idle.splice(0)) await act(async () => run());
    await flush(10);
    const unmount = async () => {
      await act(async () => root.unmount());
      host.remove();
    };
    return { api, unmount };
  }

  it('warms the app when it is given a device boot', async () => {
    const { api, unmount } = await mount(fakeBoot());
    expect(asked(api)).toEqual(['p0', 'p1', 'p2']);
    await unmount();
  });

  it('warms nothing when it is given no device boot (the builder preview)', async () => {
    const { api, unmount } = await mount(undefined);
    expect(asked(api)).toEqual([]);
    expect(idle).toHaveLength(0);
    await unmount();
  });
});
