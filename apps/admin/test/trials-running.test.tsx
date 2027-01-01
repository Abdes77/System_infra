// The running trials of `/trials` (TOF3S02, Q42.301) against a fake staff API under a real router: the view and
// both filters are the address, so they survive a reload, Back and a shared address; the states, more
// pages and where the focus goes, the days left, and the way to the customer.
import type { Plan, RunningTrial, TrialOffer } from '@erp/api-contract-admin';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { daysLeft, validateTrialsSearch } from '../src/routes/trials/queries';
import { accessProblems, button, buttonsIn, click, mount, settle, step, tx } from './staff-page';

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  running: vi.fn(),
  list: vi.fn(),
  plans: vi.fn(),
  figures: vi.fn(),
}));
vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: {
    trials: { running: fake.running, offers: { list: fake.list, figures: fake.figures } },
    plans: { list: fake.plans },
  },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: 's1', permissions: fake.permissions }),
  }),
}));
const { TrialsPage } = await import('../src/routes/trials/page');

const NOW = Date.parse('2027-01-10T15:00:00.000Z');
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const offer = (n: number, over: Partial<TrialOffer> = {}): TrialOffer => ({
  id: id(n),
  family: id(n),
  offered: true,
  scope: 'campaign',
  code: `spring-${n}`,
  planKey: 'pro',
  email: null,
  days: 14,
  cardRequired: false,
  featuresOff: [],
  limits: {},
  maxUses: null,
  uses: 0,
  validUntil: null,
  status: 'active',
  createdBy: 's1',
  createdAt: `2026-12-0${n}T00:00:00.000Z`,
  version: 'v1',
  ...over,
});
const OLD = offer(1, { offered: false });
const NEW = offer(2, { family: id(1), code: 'spring-1', title: { en: 'Spring' } });
const ENDLESS = offer(3);
delete (ENDLESS as { days?: number }).days;
const trial = (n: number, over: Partial<RunningTrial> = {}): RunningTrial => ({
  tenantId: id(100 + n),
  name: `Company ${n}`,
  planKey: 'pro',
  offer: { id: OLD.id, family: id(1), code: 'spring-1', title: null },
  cardRequired: false,
  lastDay: '2027-01-11T09:00:00.000Z',
  ...over,
});

let page: Awaited<ReturnType<typeof mount>>;
let history: ReturnType<typeof createMemoryHistory>;
const draw = async (url = '/trials?view=running') => {
  const root = createRootRoute();
  const trials = createRoute({
    getParentRoute: () => root,
    path: '/trials',
    validateSearch: validateTrialsSearch,
    component: TrialsPage,
  });
  const customer = createRoute({
    getParentRoute: () => root,
    path: '/tenants/$tenantId',
    component: () => <p>the customer</p>,
  });
  history = createMemoryHistory({ initialEntries: [url] });
  const router = createRouter({ routeTree: root.addChildren([trials, customer]), history });
  page = await mount(<RouterProvider router={router as never} />);
  await settle();
};
const label = (name: string) => tx(`trialsPage.${name}`);
const rows = () => [...page.host.querySelectorAll<HTMLElement>('tr[data-trial]')];
const cells = (n: number) => rows()[n]?.textContent ?? '';
const address = () => new URLSearchParams(history.location.search);
const pick = step(async (value: string) => {
  const select = page.host.querySelector('#running-offer') as HTMLSelectElement;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
});
const back = step(async (by: number) => {
  await act(async () => history.go(by));
  await settle();
});
const link = (n: number) => rows()[n]?.querySelector('a') as HTMLAnchorElement;

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  fake.permissions = ['tenants.read', 'plans.write'];
  fake.plans.mockReset().mockResolvedValue({ plans: [{ key: 'pro', name: 'Pro' }] as Plan[] });
  fake.list.mockReset().mockResolvedValue({ offers: [NEW, OLD, ENDLESS] });
  fake.figures.mockReset().mockResolvedValue({ offers: [] });
  fake.running.mockReset().mockResolvedValue({ trials: [trial(1)], next: null });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await page?.unmount();
});

describe('the states', () => {
  it('loading, then one row: company with its link, plan, offer and version, card, last day, days left', async () => {
    let answer: (value: unknown) => void = () => {};
    fake.running.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await draw();
    expect(page.host.textContent).toContain(label('runningLoading'));
    answer({ trials: [trial(1), trial(2, { cardRequired: true, offer: null })], next: null });
    await settle();
    expect(link(0).getAttribute('href')).toBe(`/tenants/${id(101)}`);
    for (const part of [
      'Company 1',
      'Pro',
      'Spring (spring-1)',
      tx('trialsPage.versionNumber', { number: '1' }),
      label('withoutCard'),
      'Jan 11, 2027',
      tx('trialsPage.leftDays', { count: 1 }),
    ]) {
      expect(cells(0)).toContain(part);
    }
    expect(cells(1)).toContain(label('withCard'));
    expect(cells(1)).toContain(label('noOffer'));
    expect(buttonsIn(page.host, label('showMore'))).toHaveLength(0);
    // What the other view offers is not here.
    expect(buttonsIn(page.host, label('create'))).toHaveLength(0);
    expect(fake.figures).not.toHaveBeenCalled();
    expect(page.host.querySelector('[data-slot="table-box"]')?.getAttribute('aria-label')).toBe(
      label('running'),
    );
    expect(accessProblems(page.host)).toEqual([]);
    await click(link(0));
    expect(history.location.pathname).toBe(`/tenants/${id(101)}`);
  });

  it('days left by the calendar: today, tomorrow, 13 days, over, and a last day that is not set', async () => {
    const ends = [
      '2027-01-10T23:59:00.000Z',
      '2027-01-11T00:01:00.000Z',
      '2027-01-23T15:00:00.000Z',
      '2027-01-09T23:59:00.000Z',
      // Earlier on the present day: it does not end today, it has ended.
      '2027-01-10T14:59:00.000Z',
      null,
    ];
    fake.running.mockResolvedValue({
      trials: ends.map((lastDay, n) => trial(n, { lastDay })),
      next: null,
    });
    await draw();
    const last = rows().map((r) => [...r.querySelectorAll('td')].at(-1)?.textContent);
    expect(last).toEqual([
      label('leftToday'),
      '1 day left',
      '13 days left',
      label('leftOver'),
      label('leftOver'),
      '',
    ]);
    expect(cells(5)).toContain(label('noLastDay'));
    // On a phone the label stands before the value: none without a value.
    expect(rows().map((r) => r.querySelectorAll('td')[4]?.hasAttribute('data-label'))).toEqual([
      ...Array(5).fill(true),
      false,
    ]);
    expect(daysLeft('2027-01-10T15:00:01.000Z', NOW)).toBe(0);
  });

  it('the last day and the days left are of the reader, as on the billing page of the customer', async () => {
    const zone = process.env.TZ;
    // 15:00 in UTC is 04:00 of the 11th in Auckland.
    process.env.TZ = 'Pacific/Auckland';
    try {
      fake.running.mockResolvedValue({
        trials: [
          trial(1, { lastDay: '2027-01-11T10:59:00.000Z' }),
          trial(2, { lastDay: '2027-01-11T11:01:00.000Z' }),
          // Over the night on which the clocks are changed: a day of 25 hours is one day.
          trial(3, { lastDay: '2027-04-04T12:30:00.000Z' }),
        ],
        next: null,
      });
      await draw();
      expect(cells(0)).toContain(`Jan 11, 2027${label('leftToday')}`);
      expect(cells(1)).toContain('Jan 12, 20271 day left');
      expect(cells(2)).toContain('Apr 5, 202784 days left');
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('nothing runs; nothing matches, with a way back to all; an offer without an end says so', async () => {
    fake.running.mockResolvedValue({ trials: [], next: null });
    await draw();
    expect(page.host.textContent).toContain(label('runningEmpty'));
    await pick(id(1));
    expect(page.host.textContent).toContain(label('runningNoMatch'));
    await pick(id(3));
    expect(page.host.textContent).toContain(label('runningNoEnd'));
    // One version had an end, so there could be trials: none of them runs.
    const ended = offer(5, { offered: false });
    const endless = { ...ENDLESS, id: id(6), family: id(5), createdAt: '2026-12-06T00:00:00.000Z' };
    fake.list.mockResolvedValue({ offers: [endless, ended] });
    await act(async () => void page.client.invalidateQueries({ queryKey: ['trials', 'offers'] }));
    await settle();
    await pick(id(5));
    expect(page.host.textContent).toContain(label('runningNoMatch'));
    await click(button(page.host, label('runningShowAll')));
    expect([...address().keys()]).toEqual(['view']);
    // The button is gone: the focus stands on the filter that it emptied.
    expect(document.activeElement).toBe(page.host.querySelector('#running-offer'));
    expect(page.host.textContent).toContain(label('runningEmpty'));
  });

  it('a failure is said, and "Try again" shows the trials', async () => {
    fake.running.mockRejectedValueOnce(new Error('down'));
    await draw();
    expect(page.host.querySelector('[role="alert"]')?.textContent).toContain(
      label('runningFailed'),
    );
    await click(button(page.host, tx('pageParts.retry')));
    expect(rows()).toHaveLength(1);
  });

  it('without the right to read nothing is asked for', async () => {
    fake.permissions = [];
    await draw();
    for (const asked of [fake.running, fake.list, fake.plans, fake.figures]) {
      expect(asked).not.toHaveBeenCalled();
    }
  });

  it('the trials are there although the offers and the plans are not', async () => {
    fake.list.mockRejectedValue(new Error('down'));
    fake.plans.mockRejectedValue(new Error('down'));
    await draw(`/trials?view=running&offer=${id(1)}`);
    expect(cells(0)).toContain('spring-1');
    expect(cells(0)).toContain('pro');
    expect((page.host.querySelector('#running-offer') as HTMLSelectElement).value).toBe(id(1));
  });

  it('an offer of the address is never shown as "All offers": a draft, and one that is not there', async () => {
    fake.list.mockResolvedValue({ offers: [NEW, OLD, offer(4, { status: 'draft' })] });
    const shown = () => {
      const select = page.host.querySelector('#running-offer') as HTMLSelectElement;
      return [select.value, select.selectedOptions[0]?.textContent];
    };
    await draw(`/trials?view=running&offer=${id(4)}`);
    expect(shown()).toEqual([id(4), 'spring-4']);
    await page.unmount();
    await draw(`/trials?view=running&offer=${id(9)}`);
    expect(shown()).toEqual([id(9), label('offerOfAddress')]);
    await pick('');
    expect(page.host.querySelectorAll('#running-offer option')).toHaveLength(2);
  });
});

describe('more pages', () => {
  it('"Show more" goes on at the first new company, each once, and says when it fails', async () => {
    fake.running.mockImplementation(async ({ cursor }: { cursor?: string }) =>
      cursor
        ? { trials: [trial(2), trial(3)], next: null }
        : { trials: [trial(1), trial(2)], next: 'c1' },
    );
    await draw();
    fake.running.mockRejectedValueOnce(new Error('down'));
    await click(button(page.host, label('showMore')));
    expect(page.host.textContent).toContain(label('moreFailed'));
    expect(rows()).toHaveLength(2);
    await click(button(page.host, label('showMore')));
    expect(fake.running).toHaveBeenLastCalledWith({ cursor: 'c1' });
    expect(rows().map((r) => r.querySelector('a')?.textContent)).toEqual([
      'Company 1',
      'Company 2',
      'Company 3',
    ]);
    expect(document.activeElement).toBe(link(2));
    expect(buttonsIn(page.host, label('showMore'))).toHaveLength(0);
  });

  it('the focus goes to the first new company also while there are more pages', async () => {
    fake.running.mockImplementation(async ({ cursor }: { cursor?: string }) =>
      cursor
        ? { trials: [trial(3), trial(4)], next: 'c2' }
        : { trials: [trial(1), trial(2)], next: 'c1' },
    );
    await draw();
    await click(button(page.host, label('showMore')));
    expect(rows()).toHaveLength(4);
    expect(document.activeElement).toBe(link(2));
    expect(buttonsIn(page.host, label('showMore'))).toHaveLength(1);
  });
});

describe('the address', () => {
  it('both filters are read from it and asked for; anything else in it is dropped', async () => {
    await draw(`/trials?view=running&offer=${id(1)}&card=no`);
    expect(fake.running).toHaveBeenLastCalledWith({ offerFamily: id(1), cardRequired: false });
    expect(validateTrialsSearch({ view: 'x', offer: 'not-an-id', card: 'maybe' })).toEqual({});
    await click(button(page.host, label('withCard')));
    expect(fake.running).toHaveBeenLastCalledWith({ offerFamily: id(1), cardRequired: true });
    expect(address().get('card')).toBe('yes');
    await pick('');
    expect(fake.running).toHaveBeenLastCalledWith({ cardRequired: true });
    expect(address().has('offer')).toBe(false);
  });

  it('from the row of an offer to its trials; Back and Forward change the view; the filters of each stay', async () => {
    // The card of an earlier choice is not taken along: the row leads to all trials of its offer.
    await draw('/trials?status=active&card=yes');
    await click(button(page.host, tx('trialsPage.runningName', { who: 'spring-1' })));
    expect(Object.fromEntries(address())).toEqual({
      status: 'active',
      view: 'running',
      offer: id(1),
    });
    expect(rows()).toHaveLength(1);
    // The row with its button is gone: the focus stands on the view that is shown now.
    expect(document.activeElement).toBe(button(page.host, label('running')));
    await back(-1);
    expect(page.host.querySelector('[data-slot="trials"]')).not.toBeNull();
    expect(fake.list).toHaveBeenCalledWith({ status: 'active' });
    await back(1);
    expect(rows()).toHaveLength(1);
    // A filter that is chosen is no step of its own for Back.
    await click(button(page.host, label('withoutCard')));
    await back(-1);
    expect(page.host.querySelector('[data-slot="trials"]')).not.toBeNull();
    await back(1);
    expect(address().get('card')).toBe('no');
    await click(button(page.host, label('offers')));
    expect(page.host.querySelector('[data-slot="trials"]')).not.toBeNull();
  });

  it('the filters of the running trials are none of the offers; without offers no numbers are asked for', async () => {
    fake.list.mockResolvedValue({ offers: [] });
    await draw(`/trials?offer=${id(1)}&card=yes`);
    expect(page.host.textContent).toContain(label('empty'));
    expect(page.host.textContent).not.toContain(label('noMatch'));
    expect(fake.figures).not.toHaveBeenCalled();
  });
});
