// A block reads through a view by its id (docs/design/part-09.md 2.35): the provider expands the
// view to the ordinary `records.list` or `records.totals` query before the call and keys the
// cache by that query; a view not in the configuration gives an error state and no call.
import {
  type BlockDefinition,
  type BlockProps,
  type RecordsQuery,
  type TotalsQuery,
  useRecords,
  useTotals,
  useView,
  type ViewRecordsQuery,
  type ViewTotalsQuery,
} from '@erp/blocks';
import type { ResolvedView } from '@erp/config';
import type { Expr, ExprNode } from '@erp/records/expr';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  createRuntimeQueryClient,
  POLL_MS,
  type RuntimeApi,
  RuntimeDataProvider,
} from '../../src/index.ts';
import {
  config,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  testRegistry,
} from '../render/helpers.tsx';
import { fakeApi, flush, type Mounted, tick } from './helpers.tsx';

const eq = (field: string, value: string): ExprNode => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const expr = (root: ExprNode): Expr => ({ v: 1, root });

const VIEW: ResolvedView = {
  id: 'v1',
  key: 'open_tasks',
  name: { en: 'Open tasks' },
  typeId: 'task',
  filter: expr(eq('status', 'open')),
  sort: [{ field: 'title', dir: 'asc' }],
  groupBy: { field: 'status' },
  thenBy: { field: 'owner' },
  measures: [{ fn: 'sum', field: 'amount' }],
};
const OWN = expr(eq('owner', 'u1'));
const JOINED = expr({ op: 'and', args: [eq('status', 'open'), eq('owner', 'u1')] });

const seen: {
  records?: ReturnType<typeof useRecords>;
  totals?: ReturnType<typeof useTotals>;
  view?: ReturnType<typeof useView>;
} = {};

function ListProbe({ query }: { query: RecordsQuery | ViewRecordsQuery }) {
  seen.records = useRecords(query);
  return null;
}
function TotalsProbe({ query }: { query: TotalsQuery | ViewTotalsQuery }) {
  seen.totals = useTotals(query);
  return null;
}
function ViewProbe({ id }: { id: string }) {
  seen.view = useView(id);
  return null;
}

/** Mounts `node` inside the provider with `views`; fake timers must be on. */
async function mountWith(
  api: RuntimeApi,
  views: readonly ResolvedView[] | undefined,
  content: ReactNode,
): Promise<Mounted> {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const client = createRuntimeQueryClient();
  await act(async () => {
    root.render(
      <RuntimeDataProvider api={api} queryClient={client} {...(views ? { views } : {})}>
        {content}
      </RuntimeDataProvider>,
    );
  });
  await flush();
  return {
    client,
    unmount: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

const recordsKeys = (m: Mounted) =>
  m.client
    .getQueryCache()
    .getAll()
    .map((q) => q.queryKey)
    .filter((k) => k[0] === 'records');

describe('view reads in the provider', () => {
  let mounted: Mounted | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    for (const key of Object.keys(seen)) delete seen[key as keyof typeof seen];
  });
  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    vi.useRealTimers();
  });

  it('calls records.list with the expanded query and caches it under its type', async () => {
    const fake = fakeApi();
    mounted = await mountWith(
      fake.api,
      [VIEW],
      <ListProbe query={{ viewId: 'v1', filter: OWN, limit: 10 }} />,
    );
    expect(fake.list).toHaveBeenCalledTimes(1);
    expect(fake.list).toHaveBeenCalledWith({
      typeId: 'task',
      filter: JOINED,
      sort: [{ field: 'title', dir: 'asc' }],
      limit: 10,
    });
    expect(seen.records?.status).toBe('success');
    expect(seen.records?.rows.map((r) => r.id)).toEqual(['a', 'b']);
    expect(recordsKeys(mounted)).toEqual([
      [
        'records',
        't1',
        'task',
        'list',
        { filter: JOINED, sort: [{ field: 'title', dir: 'asc' }], limit: 10 },
      ],
    ]);
  });

  it('calls records.totals with the expanded query and caches it under its type', async () => {
    const fake = fakeApi();
    mounted = await mountWith(
      fake.api,
      [VIEW],
      <TotalsProbe query={{ viewId: 'v1', filter: OWN }} />,
    );
    expect(fake.totals).toHaveBeenCalledTimes(1);
    expect(fake.totals).toHaveBeenCalledWith({
      typeId: 'task',
      filter: JOINED,
      groupBy: { field: 'status' },
      thenBy: { field: 'owner' },
      measures: [{ fn: 'sum', field: 'amount' }],
    });
    expect(seen.totals?.status).toBe('success');
    expect(recordsKeys(mounted)).toEqual([
      [
        'records',
        't1',
        'task',
        'totals',
        {
          filter: JOINED,
          groupBy: { field: 'status' },
          thenBy: { field: 'owner' },
          measures: [{ fn: 'sum', field: 'amount' }],
        },
      ],
    ]);
  });

  it('gives an unknown view an error state, no call and no retry', async () => {
    const fake = fakeApi();
    mounted = await mountWith(
      fake.api,
      [VIEW],
      <>
        <ListProbe query={{ viewId: 'gone' }} />
        <TotalsProbe query={{ viewId: 'gone' }} />
      </>,
    );
    const failure = { code: 'NOT_FOUND', reason: 'view_unavailable' };
    expect(seen.records).toMatchObject({ status: 'error', rows: [], hasMore: false });
    expect(seen.records?.error).toMatchObject(failure);
    expect(seen.records?.error?.message).toEqual(expect.any(String));
    expect(seen.totals).toMatchObject({ status: 'error', groups: [], truncated: false });
    expect(seen.totals?.error).toMatchObject(failure);
    const before = seen.records?.error;
    seen.records?.loadMore();
    void seen.records?.refetch();
    await tick(POLL_MS * 3);
    expect(fake.list).not.toHaveBeenCalled();
    expect(fake.totals).not.toHaveBeenCalled();
    expect(seen.records?.status).toBe('error');
    // The same error while nothing changed, so a block's effects do not run again.
    expect(seen.records?.error).toBe(before);
    expect(recordsKeys(mounted).some((k) => k[2] === 'task')).toBe(false);
  });

  it('gives every view read an error without views', async () => {
    const fake = fakeApi();
    mounted = await mountWith(fake.api, undefined, <ListProbe query={{ viewId: 'v1' }} />);
    expect(seen.records?.error).toMatchObject({ code: 'NOT_FOUND', reason: 'view_unavailable' });
    expect(fake.list).not.toHaveBeenCalled();
  });

  it('gives a joined filter over the store limit an error state, no call and no retry', async () => {
    const fake = fakeApi();
    const big = (prefix: string) =>
      expr({ op: 'and', args: Array.from({ length: 120 }, (_, i) => eq(`${prefix}${i}`, 'x')) });
    const view = { ...VIEW, filter: big('a') };
    mounted = await mountWith(
      fake.api,
      [view],
      <>
        <ListProbe query={{ viewId: 'v1', filter: big('b') }} />
        <TotalsProbe query={{ viewId: 'v1', filter: big('b') }} />
      </>,
    );
    const failure = { code: 'VALIDATION', reason: 'too_complex' };
    expect(seen.records?.status).toBe('error');
    expect(seen.records?.error).toMatchObject(failure);
    expect(seen.records?.error?.message).toEqual(expect.any(String));
    expect(seen.totals?.status).toBe('error');
    expect(seen.totals?.error).toMatchObject(failure);
    await tick(POLL_MS * 3);
    expect(fake.list).not.toHaveBeenCalled();
    expect(fake.totals).not.toHaveBeenCalled();
  });

  it('reads a typeId query exactly as before', async () => {
    const fake = fakeApi();
    mounted = await mountWith(
      fake.api,
      [VIEW],
      <>
        <ListProbe query={{ typeId: 'task' }} />
        <TotalsProbe query={{ typeId: 'task', measures: [{ fn: 'count' }] }} />
      </>,
    );
    expect(fake.list).toHaveBeenCalledWith({ typeId: 'task' });
    expect(fake.totals).toHaveBeenCalledWith({ typeId: 'task', measures: [{ fn: 'count' }] });
    expect(seen.records?.status).toBe('success');
    expect(seen.totals?.groups[0]?.values).toEqual([2]);
  });

  it('gives useView the view of the configuration, or null', async () => {
    const fake = fakeApi();
    mounted = await mountWith(fake.api, [VIEW], <ViewProbe id="v1" />);
    expect(seen.view).toEqual(VIEW);
    await mounted.unmount();
    mounted = await mountWith(fake.api, [VIEW], <ViewProbe id="v2" />);
    expect(seen.view).toBeNull();
    await mounted.unmount();
    mounted = await mountWith(fake.api, undefined, <ViewProbe id="v1" />);
    expect(seen.view).toBeNull();
  });
});

describe('a view read on an open page', () => {
  let app: MountedApp | undefined;
  afterEach(async () => {
    await app?.unmount();
    app = undefined;
  });

  it('binds the page parameter in the view filter before records.list', async () => {
    const settings = z.object({ viewId: z.string() });
    const viewList: BlockDefinition<z.infer<typeof settings>> = {
      type: 'viewlist',
      version: 1,
      feature: 'core',
      settings,
      migrate: (s) => settings.parse(s),
      component: async () => ({
        default: ({ settings: s }: BlockProps<z.infer<typeof settings>>) => {
          const state = useRecords({ viewId: s.viewId });
          return <output data-testid="viewlist">{`${state.status}:${state.rows.length}`}</output>;
        },
      }),
    };
    const registry = testRegistry();
    registry.register(viewList);
    const view: ResolvedView = {
      id: 'v1',
      key: 'company_tasks',
      name: { en: 'Company tasks' },
      typeId: 'task',
      filter: expr({ op: 'eq', left: { field: 'company' }, right: { var: 'page.company' } }),
    };
    const p = page('tasks', 'Tasks', node('viewlist', { viewId: 'v1' }), {
      params: [{ name: 'company', type: 'text' }],
    });
    const fake = fakeApi();
    app = await mountApp(
      { ...config([p], [nav('i', 'Tasks', 'tasks')]), views: [view] },
      '/p/tasks?company=c1',
      { api: fake.api, registry },
    );
    expect(document.querySelector('[data-testid="viewlist"]')?.textContent).toBe('success:2');
    expect(fake.list).toHaveBeenCalledWith({
      typeId: 'task',
      filter: expr({ op: 'eq', left: { field: 'company' }, right: { value: 'c1' } }),
    });
  });
});
