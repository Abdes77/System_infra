// `loadPage` (TDSNS15, QDSN.8): the awaitable form of `prefetchPage`, which the client's page
// route awaits so the previous page stays on screen until the next one has its blocks' code and
// the data they declare. It resolves only once both are there, never rejects, reads nothing for a
// page that does not open or without a user, and does not wait for a read already in the cache.
import { type BlockDefinition, createRegistry } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { listKey, ME_KEY, recordKey } from '../../src/data/keys.ts';
import {
  createRuntimeQueryClient,
  loadPage,
  openablePages,
  type PageSource,
  prefetchPage,
} from '../../src/index.ts';
import { deferred, fakeApi, meOf, row } from '../data/helpers.tsx';
import { config, nav, node, page } from '../render/helpers.tsx';

const settings = z.object({});
const LIST = { typeId: 'task', sort: [], limit: 10 };

/** A block that declares one list read and one record read; its chunk waits for `chunk`. */
function rowsBlock(
  chunk: Promise<void> = Promise.resolve(),
  feature: BlockDefinition<unknown>['feature'] = 'core',
) {
  const component = vi.fn(async () => {
    await chunk;
    return { default: () => <p>rows block</p> };
  });
  const def: BlockDefinition<z.infer<typeof settings>> = {
    type: 'rows',
    version: 1,
    feature,
    settings,
    migrate: (s) => settings.parse(s),
    data: () => [
      { source: 'records', kind: 'list', ...LIST },
      { source: 'records', kind: 'record', typeId: 'task', id: 'a' },
    ],
    component,
  };
  return { def, component };
}

const pages = [page('home', 'Home', node('rows')), page('hidden', 'Hidden', node('rows'))];
// `hidden` is in the configuration but no navigation item or action opens it.
const cfg = config(pages, [nav('i-home', 'Home', 'home')]);

function sourceOf(def: BlockDefinition<z.infer<typeof settings>>, api = fakeApi()) {
  const registry = createRegistry();
  registry.register(def);
  const rt: PageSource = { config: cfg, registry, api: api.api, openable: openablePages(cfg) };
  return { rt, api };
}

/** True once `promise` has settled, after the pending microtasks and timers ran. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  void promise.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  return done;
}

let clients: QueryClient[] = [];
function client(): QueryClient {
  const c = createRuntimeQueryClient();
  clients.push(c);
  return c;
}
afterEach(() => {
  for (const c of clients) c.clear();
  clients = [];
});

describe('loadPage', () => {
  it("resolves once the page's declared reads have answered, with the answers in the cache", async () => {
    const list = deferred<{ rows: ReturnType<typeof row>[]; nextCursor: null }>();
    const { def } = rowsBlock();
    const { rt, api } = sourceOf(def);
    api.list.mockImplementation(() => list.promise);
    const c = client();
    const loading = loadPage(rt, c, '/p/home', meOf());
    expect(await settled(loading)).toBe(false);
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledTimes(1);

    list.resolve({ rows: [row('a', { title: 'A' })], nextCursor: null });
    expect(await settled(loading)).toBe(true);
    // Under the keys the data hooks read: tenant `t1` of the `me` given.
    expect(c.getQueryState(listKey('t1', LIST))?.status).toBe('success');
    expect(c.getQueryState(recordKey('t1', 'task', 'a'))?.status).toBe('success');
  });

  it("waits for the blocks' code too", async () => {
    const chunk = deferred<void>();
    const { def, component } = rowsBlock(chunk.promise);
    const { rt } = sourceOf(def);
    const loading = loadPage(rt, client(), '/p/home', meOf());
    expect(await settled(loading)).toBe(false);
    expect(component).toHaveBeenCalledTimes(1);
    chunk.resolve();
    expect(await settled(loading)).toBe(true);
  });

  it('never rejects: a failed read stays a failed query for the block, a failed chunk its placeholder', async () => {
    const chunk = deferred<void>();
    const { def } = rowsBlock(chunk.promise);
    const { rt, api } = sourceOf(def);
    api.list.mockRejectedValue(Object.assign(new Error('boom'), { code: 'INTERNAL_SERVER_ERROR' }));
    const c = client();
    const loading = loadPage(rt, c, '/p/home', meOf());
    chunk.reject(new Error('chunk failed'));
    await expect(loading).resolves.toBeUndefined();
    expect(c.getQueryState(listKey('t1', LIST))?.status).toBe('error');
    expect(c.getQueryState(recordKey('t1', 'task', 'a'))?.status).toBe('success');
  });

  it('reads nothing for a page that does not open, another address, or without a user', async () => {
    const { def, component } = rowsBlock();
    const { rt, api } = sourceOf(def);
    for (const href of ['/p/hidden', '/p/missing', '/settings/members', '/']) {
      expect(await settled(loadPage(rt, client(), href, meOf())), href).toBe(true);
    }
    // No `me` given and none in the client.
    expect(await settled(loadPage(rt, client(), '/p/home'))).toBe(true);
    expect(api.list).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();
    expect(component).not.toHaveBeenCalled();
  });

  it("reads with the client's `me` when none is given", async () => {
    const { def } = rowsBlock();
    const { rt, api } = sourceOf(def);
    const c = client();
    c.setQueryData(ME_KEY, meOf({ tenant: 't2' }));
    await loadPage(rt, c, '/p/home');
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(c.getQueryState(listKey('t2', LIST))?.status).toBe('success');
  });

  it('reads nothing for a block whose feature the user lacks', async () => {
    const { def, component } = rowsBlock(Promise.resolve(), 'records.csv');
    const { rt, api } = sourceOf(def);
    await loadPage(rt, client(), '/p/home', meOf());
    expect(api.list).not.toHaveBeenCalled();
    expect(component).not.toHaveBeenCalled();
  });

  it('loads and reads nothing for a block that is not shown, and still loads the others', async () => {
    const absent = rowsBlock();
    const shown = vi.fn(() => false);
    const { rt, api } = sourceOf({ ...absent.def, shown });
    const other = rowsBlock();
    rt.registry.register({ ...other.def, type: 'other', data: () => [], shown: () => true });
    const both = config(
      [page('home', 'Home', node('other', {}, { children: [node('rows')] }))],
      [nav('i-home', 'Home', 'home')],
    );
    const me = meOf();
    await loadPage({ ...rt, config: both, openable: openablePages(both) }, client(), '/p/home', me);
    expect(absent.component).toHaveBeenCalledTimes(0);
    expect(api.list).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();
    expect(other.component).toHaveBeenCalledTimes(1);
    // Asked with what the runtime already holds.
    expect(shown).toHaveBeenCalledWith(
      {},
      { features: me.features, recordTypes: both.recordTypes },
    );
  });

  it.each([
    ['children', { children: [node('rows')] }],
    ['a slot', { slots: { a: [node('rows')] } }],
  ])('loads and reads nothing for a block in %s of one that is not shown', async (_, inside) => {
    const inner = rowsBlock();
    const { rt, api } = sourceOf(inner.def);
    const outer = rowsBlock();
    const shown = vi.fn(() => false);
    rt.registry.register({ ...outer.def, type: 'outer', shown });
    const nested = config(
      [page('home', 'Home', node('outer', {}, inside))],
      [nav('i-home', 'Home', 'home')],
    );
    const source = { ...rt, config: nested, openable: openablePages(nested) };
    await loadPage(source, client(), '/p/home', meOf());
    expect(outer.component).not.toHaveBeenCalled();
    expect(inner.component).not.toHaveBeenCalled();
    expect(api.list).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();
    // The same page with the outer block shown loads both.
    shown.mockReturnValue(true);
    await loadPage(source, client(), '/p/home', meOf());
    expect(outer.component).toHaveBeenCalledTimes(1);
    expect(inner.component).toHaveBeenCalledTimes(1);
  });

  it('does not wait for a read whose answer is already cached, and refreshes a stale one', async () => {
    const { def } = rowsBlock();
    const { rt, api } = sourceOf(def);
    const c = client();
    await loadPage(rt, c, '/p/home', meOf());
    expect(api.list).toHaveBeenCalledTimes(1);

    // Fresh (within the prefetch's stale time): asked for nothing again.
    await loadPage(rt, c, '/p/home', meOf());
    expect(api.list).toHaveBeenCalledTimes(1);

    // Stale and held: the cached answer is enough; the refresh goes on without being waited for.
    const held = deferred<{ rows: ReturnType<typeof row>[]; nextCursor: null }>();
    api.list.mockImplementation(() => held.promise);
    api.get.mockImplementation(() => new Promise(() => {}));
    await c.invalidateQueries({ refetchType: 'none' });
    expect(await settled(loadPage(rt, c, '/p/home', meOf()))).toBe(true);
    expect(api.list).toHaveBeenCalledTimes(2);
    held.resolve({ rows: [], nextCursor: null });
  });

  it('leaves prefetchPage as it was: it starts the same work and returns nothing', async () => {
    const { def, component } = rowsBlock();
    const { rt, api } = sourceOf(def);
    const c = client();
    c.setQueryData(ME_KEY, meOf());
    expect(prefetchPage({ ...rt }, c, '/p/home')).toBeUndefined();
    await settled(Promise.resolve());
    expect(component).toHaveBeenCalledTimes(1);
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledTimes(1);
  });
});
