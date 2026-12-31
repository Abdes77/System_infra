// Two staff members in one browser (order 387), and a save without a connection (order 396): the
// console's own query client and its real `Root`. In the tick in which `staff.me` names another
// staff member, what was read for the one before is out of the cache, and the pages are drawn anew
// before the browser can paint. The staff API is a fake.
import { I18nextProvider, initI18n } from '@erp/i18n';
import { MutationObserver, onlineManager, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  api: {
    staff: { me: vi.fn() },
    tenants: { get: vi.fn(), plans: vi.fn() },
    plans: { get: vi.fn(), setFeature: vi.fn() },
  },
}));
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));

const { forgetSession, plansQuery, queryClient, tenantQuery } = await import('../src/api');
const { sameSession } = await import('../src/staff-session');
const { Root: AppRoot } = await import('../src/views/root');
const { useQuery } = await import('@tanstack/react-query');

const meOf = (staffId: string) => ({ staffId, roleKey: 'owner', permissions: ['tenants.read'] });
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => ({}) }) });
let host: HTMLElement;
let root: Root;

/** A page with an answer and something typed. */
function Page() {
  const tenant = useQuery(tenantQuery('t1'));
  const [typed, setTyped] = useState('');
  return (
    <button type="button" onClick={() => setTyped('typed by the first')}>
      {tenant.data?.name}
      {typed}
    </button>
  );
}

beforeEach(async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ design: 'default' }))),
  );
  fake.api.tenants.get.mockResolvedValue({ name: 'Read by the first' });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const rootRoute = createRootRoute({ component: AppRoot });
  const page = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Page });
  const router = createRouter({
    routeTree: rootRoute.addChildren([page]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  queryClient.setQueryData(['me'], meOf('s1'));
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  await vi.waitFor(async () => {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    expect(host.textContent).toContain('Read by the first');
  });
});
afterEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => root.unmount());
  host.remove();
  forgetSession();
  queryClient.clear();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

const held = () =>
  queryClient
    .getQueryCache()
    .getAll()
    .filter((q) => q.state.data !== undefined)
    .map((q) => JSON.stringify(q.queryKey))
    .sort();

describe('another staff member in this page', () => {
  it('nothing of the one before is held in that tick, nor drawn before the next paint', async () => {
    await act(async () => host.querySelector('button')?.click());
    expect(host.textContent).toContain('typed by the first');
    queryClient.setQueryData(plansQuery().queryKey, { plans: [] });
    // The answer to the second does not come: only what is gone is looked at.
    fake.api.tenants.get.mockImplementation(() => new Promise(() => {}));

    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    let timers = 0;
    setTimeout(() => (timers += 1), 0);
    queryClient.setQueryData(['me'], meOf('s2'));
    expect(held()).toEqual(['["design","platform"]', '["me"]']);
    for (let i = 0; i < 50; i += 1) await Promise.resolve();
    expect(timers).toBe(0);
    expect(host.querySelector('button')).not.toBeNull();
    expect(host.textContent).toBe('');
  });

  it('a save under way knows that it is of the session before, also after a sign-out', async () => {
    const mine = sameSession();
    const save = new MutationObserver(queryClient, { mutationFn: () => new Promise(() => {}) });
    void save.mutate();
    expect(queryClient.getMutationCache().getAll()).toHaveLength(1);
    expect(mine()).toBe(true);
    await act(async () => {
      queryClient.setQueryData(['me'], { ...meOf('s1'), roleKey: 'support' });
    });
    expect(mine()).toBe(true);
    await act(async () => {
      queryClient.setQueryData(['me'], meOf('s2'));
    });
    expect(mine()).toBe(false);
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
    const second = sameSession();
    await act(async () => forgetSession());
    expect(second()).toBe(false);
  });

  it('puts the answer to a save of the first into no cache of the second', async () => {
    const { PlanPage } = await import('../src/routes/plans/page');
    const { planQuery } = await import('../src/routes/plans/queries');
    const plan = (name: string) => ({ key: 'basic', name, features: [], limits: {} }) as never;
    // The page reads the plan with `tenants.read`, and asks who is signed in before it sends.
    const writer = { ...meOf('s1'), permissions: ['tenants.read', 'plans.write'] };
    fake.api.staff.me.mockResolvedValue(writer);
    let answer = (_plan: never) => {};
    fake.api.plans.get.mockResolvedValue(plan('Plan'));
    fake.api.plans.setFeature.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const box = document.createElement('div');
    const page = createRoot(box);
    const route = createRootRoute({ component: () => <PlanPage planKey="basic" /> });
    const router = createRouter({
      routeTree: route,
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
    await act(async () => {
      queryClient.setQueryData(['me'], writer);
      page.render(
        <QueryClientProvider client={queryClient}>
          <I18nextProvider i18n={i18n}>
            <RouterProvider router={router as never} />
          </I18nextProvider>
        </QueryClientProvider>,
      );
    });
    await vi.waitFor(async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
      expect(box.querySelector('[role="switch"]')).not.toBeNull();
    });
    await act(async () => box.querySelector<HTMLElement>('[role="switch"]')?.click());
    await vi.waitFor(() => expect(fake.api.plans.setFeature).toHaveBeenCalledTimes(1));
    await act(async () => {
      queryClient.setQueryData(['me'], meOf('s2'));
    });
    await act(async () => answer(plan('Answered to the first')));
    expect(
      JSON.stringify(queryClient.getQueryData(planQuery('basic').queryKey) ?? null),
    ).not.toContain('Answered to the first');
    await act(async () => page.unmount());
  });

  it('reads the page again for the second', async () => {
    fake.api.tenants.get.mockResolvedValue({ name: 'Read by the second' });
    await act(async () => {
      queryClient.setQueryData(['me'], meOf('s2'));
    });
    await vi.waitFor(async () => {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
      expect(host.textContent).toBe('Read by the second');
    });
  });

  it('keeps the page for another answer about the same one, and for a sign-in after a sign-out', async () => {
    await act(async () => host.querySelector('button')?.click());
    const before = host.querySelector('button');
    await act(async () => {
      queryClient.setQueryData(['me'], { ...meOf('s1'), roleKey: 'support' });
    });
    expect(host.querySelector('button')).toBe(before);
    expect(host.textContent).toContain('Read by the first');
    await act(async () => {
      forgetSession();
      expect(held()).toEqual(['["design","platform"]']);
      queryClient.setQueryData(['me'], meOf('s2'));
    });
    expect(host.querySelector('button')).toBe(before);
  });
});

describe('a save without a connection', () => {
  it('fails at once and is not sent when the connection returns', async () => {
    const send = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    onlineManager.setOnline(false);
    const save = new MutationObserver(queryClient, { mutationFn: send });
    await expect(save.mutate()).rejects.toThrow('Failed to fetch');
    expect(save.getCurrentResult()).toMatchObject({ isError: true, isPaused: false });
    onlineManager.setOnline(true);
    await queryClient.resumePausedMutations();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
