// `/trials` with the app's real API client: only oRPC's link, the part that sends, is a fake under
// it. So a call is what the client really makes of `api.trials.offers.end(input)`: a call that is
// prepared and never sent, or success shown before the answer, fails here.
import type { TrialOffer } from '@erp/api-contract-admin';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { validateTrialsSearch } from '../src/routes/trials/queries';
import { button, click, dialog, dialogs, mount, settle, tx } from './staff-page';

const link = vi.hoisted(() => ({
  /** Every request, in order: `group.procedure` and its input. */
  sent: [] as { path: string; input: unknown }[],
  answer: null as ((path: string, input: unknown) => Promise<unknown>) | null,
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    call(path: readonly string[], input: unknown): Promise<unknown> {
      const name = path.join('.');
      link.sent.push({ path: name, input });
      return link.answer?.(name, input) ?? Promise.reject(new Error(`no answer for ${name}`));
    }
  },
}));

const { TrialsPage } = await import('../src/routes/trials/page');

const OFFER: TrialOffer = {
  id: 'o1',
  scope: 'campaign',
  code: 'spring',
  planKey: 'pro',
  email: null,
  days: 30,
  cardRequired: false,
  featuresOff: [],
  limits: {},
  maxUses: null,
  uses: 0,
  validUntil: null,
  status: 'active',
  createdBy: 's1',
  createdAt: '2026-12-01T00:00:00.000Z',
  version: 'v1',
};

let page: Awaited<ReturnType<typeof mount>>;
afterEach(async () => {
  await page.unmount();
});

it('ending sends one request, and says so only after its answer', async () => {
  let answerEnd: () => void = () => {};
  link.answer = async (path) => {
    if (path === 'staff.me') {
      return { staffId: 's1', roleKey: 'owner', permissions: ['tenants.read', 'plans.write'] };
    }
    if (path === 'trials.offers.list') return { offers: [OFFER] };
    if (path === 'plans.list') return { plans: [] };
    if (path !== 'trials.offers.end') throw new Error(`not asked for: ${path}`);
    await new Promise<void>((resolve) => {
      answerEnd = resolve;
    });
    return { ...OFFER, status: 'ended', version: 'v2' };
  };
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/trials',
    validateSearch: validateTrialsSearch,
    component: TrialsPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/trials'] }),
  });
  page = await mount(<RouterProvider router={router as never} />);
  await settle(20);
  await click(button(page.host, tx('trialsPage.endName', { who: 'spring' })));
  await click(button(dialog(), tx('trialsPage.end')));
  await settle(20);

  const ends = () => link.sent.filter(({ path }) => path === 'trials.offers.end');
  expect(ends().map(({ input }) => input)).toEqual([{ id: 'o1' }]);
  const said = () => page.host.querySelector('[data-slot="page-said"]')?.textContent;
  const row = () => page.host.querySelector('tr[data-offer="o1"]')?.textContent;
  expect(dialogs()).toBe(1);
  expect(said()).toBe('');
  expect(row()).toContain(tx('trialsPage.statusValue.active'));

  answerEnd();
  await settle(20);
  expect(dialogs()).toBe(0);
  expect(said()).toBe(tx('trialsPage.ended', { who: 'spring' }));
  expect(row()).toContain(tx('trialsPage.statusValue.ended'));
  expect(ends()).toHaveLength(1);
});
