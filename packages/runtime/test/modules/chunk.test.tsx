// The code that reads a view comes in a chunk of its own beside the catalogue
// (`src/data/modules/access.ts`; design part 60, 4.3): what a block draws until it is there, when it
// does not come, or only one of the two does, and whose answers and whose rights they are when
// somebody else signs in or the rights change meanwhile. That a page without
// a view never loads it: `views.test.tsx`, `cost.test.tsx` and `../nav/ahead-modules.test.tsx`.
import type { ModuleOneState, ModuleRowsQuery, ModuleRowsState, ModulesAccess } from '@erp/blocks';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../../src/index.ts';
import { type Deferred, deferred, fakeApi, meOf, tick } from '../data/helpers.tsx';
import { type ViewServer, viewEntry, viewRow, viewServer } from './stand-in.ts';

const chunk = vi.hoisted(() => ({
  entries: [] as unknown[],
  loads: 0,
  waits: undefined as Promise<void> | undefined,
  /** The loads of the catalogue, and what it waits for where that is not the code's. */
  catalogues: 0,
  catalogueWaits: undefined as Promise<void> | undefined,
}));

const VIEWS = [
  viewEntry('people.list'),
  viewEntry('people.seats', { kind: 'one' }),
  viewEntry('people.pay', { feature: 'pay', grant: 'managePay' }),
];
chunk.entries.push(...VIEWS);
const LIST: ModuleRowsQuery = { view: 'people.list' };

// Each case has the modules anew, because one that was loaded stays loaded.
type Modules = typeof import('../../src/data/modules.ts') &
  typeof import('../../src/index.ts') &
  Pick<typeof import('@erp/blocks'), 'useModuleRows' | 'useModuleRow'>;
let app: Modules;
let coming: Deferred<void>;
let server: ViewServer;
/** Who asked, at each request. */
let askedBy: string[];
let signedIn: ReturnType<typeof meOf>;
let client: QueryClient;
let host: HTMLElement;
let root: Root;
let drawn: ModuleRowsState[];
let single: ModuleOneState[];
let complaints: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.resetModules();
  // Registered anew too: what a mock answered stays with it.
  vi.doMock('../../src/data/modules/access.ts', async (original) => {
    chunk.loads += 1;
    await chunk.waits;
    return original();
  });
  vi.doMock('../../../module-registry/src/catalogue.json', async () => {
    chunk.catalogues += 1;
    await chunk.catalogueWaits;
    return { default: chunk.entries };
  });
  app = {
    ...(await import('@erp/blocks')),
    ...(await import('../../src/data/modules.ts')),
    ...(await import('../../src/index.ts')),
  };
  vi.useFakeTimers();
  chunk.loads = 0;
  coming = deferred<void>();
  chunk.waits = coming.promise;
  chunk.catalogues = 0;
  chunk.catalogueWaits = undefined;
  server = viewServer(VIEWS, {
    'people.pay': [viewRow('p')],
    'people.list': [viewRow('a'), viewRow('b')],
    'people.seats': [viewRow('seats')],
  });
  askedBy = [];
  signedIn = meOf();
  client = app.createRuntimeQueryClient();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  drawn = [];
  single = [];
  complaints = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  client.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const call: NonNullable<RuntimeApi['call']> = (...asked) => {
  askedBy.push(signedIn.user.id);
  return server.call(...asked);
};
function Block({ asks = true }: { asks?: boolean }) {
  drawn.push(app.useModuleRows(asks ? LIST : null));
  single.push(app.useModuleRow(asks ? { view: 'people.seats' } : null));
  return (
    <p>
      {drawn
        .at(-1)
        ?.rows.map((r) => r.id)
        .join('')}
    </p>
  );
}
async function show(node: ReactNode): Promise<void> {
  const me = { get: async () => signedIn } as unknown as RuntimeApi['me'];
  const api: RuntimeApi = { ...fakeApi().api, me, call };
  await act(async () =>
    root.render(
      <app.RuntimeDataProvider api={api} queryClient={client}>
        {node}
      </app.RuntimeDataProvider>,
    ),
  );
  await turns();
}
const turns = async () => {
  for (let i = 0; i < 4; i += 1) await tick(1);
};
/** Lets the load end and everything that follows it. */
const arrive = async () => {
  coming.resolve();
  await act(async () => vi.dynamicImportSettled());
  await turns();
};

it('a block is pending until the code is there, and runs the same React hooks before and after', async () => {
  await show(<Block asks={false} />);
  expect(drawn.at(-1)?.status).toBe('success');
  expect(chunk.loads).toBe(0);
  await show(<Block />);
  expect(chunk.loads).toBe(1);
  expect(drawn.at(-1)).toMatchObject({ status: 'pending', rows: [], error: null });
  expect(single.at(-1)).toMatchObject({ status: 'pending', row: null, error: null });
  const waiting = drawn.at(-1);
  await show(<Block />);
  expect(drawn.at(-1)).toBe(waiting);
  await arrive();
  expect(host.textContent).toBe('ab');
  expect(single.at(-1)?.row?.id).toBe('seats');
  expect(server.count()).toBe(2);
  await show(<Block asks={false} />);
  expect(drawn.at(-1)).toMatchObject({ status: 'success', rows: [] });
  await show(<Block />);
  expect(host.textContent).toBe('ab');
  expect(chunk.loads).toBe(1);
  // React says here when a component runs other hooks, or one with other dependencies, than before.
  expect(complaints).not.toHaveBeenCalled();
});

it('code that does not come is an error of the block, and `refetch` tries again', async () => {
  await show(<Block />);
  coming.reject(new TypeError('Failed to fetch'));
  await turns();
  await turns();
  expect(drawn.at(-1)).toMatchObject({ status: 'error', rows: [], error: { code: 'UNKNOWN' } });
  expect(single.at(-1)).toMatchObject({ status: 'error', row: null, error: { code: 'UNKNOWN' } });
  expect(server.count()).toBe(0);
  // At once it is the same failure, a moment later a load of its own.
  await act(async () => drawn.at(-1)?.refetch());
  await turns();
  expect(chunk.loads).toBe(1);
  await tick(5_000);
  coming = deferred<void>();
  chunk.waits = coming.promise;
  await act(async () => drawn.at(-1)?.refetch());
  await arrive();
  expect(chunk.loads).toBe(2);
  expect(host.textContent).toBe('ab');
  expect(single.at(-1)?.status).toBe('success');
  expect(complaints).not.toHaveBeenCalled();
});

it.each(['code', 'catalogue'])(
  'only the %s does not come: an error, and then both are asked for again',
  async (failing) => {
    const catalogue = deferred<void>();
    chunk.catalogueWaits = catalogue.promise;
    const [lost, there] = failing === 'code' ? [coming, catalogue] : [catalogue, coming];
    await show(<Block />);
    await vi.waitFor(() => expect([chunk.loads, chunk.catalogues]).toEqual([1, 1]));
    there.resolve();
    await turns();
    expect(drawn.at(-1)?.status).toBe('pending');
    lost.reject(new TypeError('Failed to fetch'));
    await turns();
    await turns();
    expect(drawn.at(-1)).toMatchObject({ status: 'error', rows: [], error: { code: 'UNKNOWN' } });
    expect(single.at(-1)).toMatchObject({ status: 'error', row: null, error: { code: 'UNKNOWN' } });
    expect(server.count()).toBe(0);

    await tick(5_000);
    chunk.waits = undefined;
    chunk.catalogueWaits = undefined;
    await act(async () => drawn.at(-1)?.refetch());
    await arrive();
    // The file that had come is asked for too, and is there already: it runs once, as in a browser.
    expect([chunk.loads, chunk.catalogues]).toEqual(failing === 'code' ? [2, 1] : [1, 2]);
    expect(host.textContent).toBe('ab');
    expect(single.at(-1)?.status).toBe('success');
    expect(server.count()).toBe(2);
    expect(complaints).not.toHaveBeenCalled();
  },
);

const PAID = { features: ['core', 'pay'], grants: { managePay: true } };
describe.each([
  ['feature', { ...PAID, features: ['core'] }],
  ['grant', { ...PAID, grants: {} }],
])('a %s that changes while it loads', (_, without) => {
  /** Draws a block over the view as a person with the first rights, who has the others before it came. */
  async function changing(before: object, after: object): Promise<void> {
    function Pay() {
      drawn.push(app.useModuleRows({ view: 'people.pay' }));
      return null;
    }
    signedIn = { ...meOf(), ...before };
    await show(<Pay />);
    signedIn = { ...meOf({ version: 2 }), ...after };
    await act(async () => void client.setQueryData(['me'], signedIn));
    await turns();
    expect(new Set(drawn.map(({ status }) => status))).toEqual(new Set(['pending']));
    expect(server.count()).toBe(0);
    await arrive();
    expect(chunk.loads).toBe(1);
    expect(complaints).not.toHaveBeenCalled();
  }

  it('taken away: `unavailable`, and nothing is asked', async () => {
    await changing(PAID, without);
    expect(drawn.at(-1)).toMatchObject({ status: 'unavailable', rows: [], error: null });
    expect(server.count()).toBe(0);
  });

  it('given: the rows', async () => {
    await changing(without, PAID);
    expect(drawn.at(-1)).toMatchObject({ status: 'success', rows: [{ id: 'p' }] });
    expect(drawn.map(({ status }) => status)).not.toContain('unavailable');
    expect(server.count()).toBe(1);
  });
});

it('somebody else signs in while it loads: only the second is asked for, and only once', async () => {
  await show(<Block />);
  expect(chunk.loads).toBe(1);
  signedIn = meOf({ user: 'u2' });
  await act(async () => void client.setQueryData(['me'], signedIn));
  server.setRows('people.list', [viewRow('x')]);
  await arrive();
  expect(host.textContent).toBe('x');
  expect(askedBy).toEqual(['u2', 'u2']);
  expect(drawn.flatMap((s) => s.rows.map((r) => r.id)).filter((id) => id !== 'x')).toEqual([]);
});

it('a member and a reading ahead of the first ask nothing once the second is signed in', async () => {
  client.setQueryData(['me'], signedIn);
  const rights = { features: ['core'], grants: {} };
  const need = { source: 'module', kind: 'list', view: 'people.list' } as const;
  const ahead = () =>
    app.viewAhead({ api: { call }, client, tenantId: 't1', ...rights }, { ...need });
  const first: ModulesAccess = app.createModulesAccess({
    ...rights,
    call,
    client,
    tenantId: 't1',
    userId: 'u1',
    cache: app.ownCache(client),
    catalogue: { load() {} },
  });
  function Probe() {
    drawn.push(first.useRows(LIST));
    return null;
  }
  const draw = () =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Probe key={drawn.length} />
        </QueryClientProvider>,
      ),
    );
  await draw();
  expect(drawn.at(-1)?.status).toBe('pending');
  const ofFirst = ahead();
  signedIn = meOf({ user: 'u2' });
  client.setQueryData(['me'], signedIn);
  const ofSecond = ahead();
  await arrive();
  expect(await ofFirst).toBeNull();
  // The code is there for the client now, also for the member made before it.
  expect(await ofSecond).not.toBeNull();
  await draw();
  await turns();
  expect(drawn.at(-1)).toMatchObject({ status: 'error', error: { code: 'UNAUTHENTICATED' } });
  expect(server.count()).toBe(0);
});
