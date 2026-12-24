// `/limits` and the usage tab's "use beyond a limit" against a fake staff API under a real router
// (the range is the address): the three ranges, the link to the plan tab, the states, 500 rows, an
// unknown limit key, a role without `usage.read`, the keyboard, and the `over.` metrics of
// `usage.daily` in a table of their own.
import { readFileSync } from 'node:fs';
import type { UsageDay } from '@erp/api-contract-admin';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IMPORT_INLINE } from '../src/routes/limits/counted-name';
import { dayText, MAX_ROWS, validateLimitsSearch } from '../src/routes/limits/queries';
import { KNOWN_LIMIT_KEYS } from '../src/routes/plans/limit-names';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  field,
  i18n,
  mount,
  press,
  refusal,
  settle,
  tabTo,
  tx,
  type,
} from './staff-page';

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  report: vi.fn(),
  daily: vi.fn(),
}));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: { limits: { report: fake.report }, usage: { daily: fake.daily } },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: 's1', permissions: fake.permissions }),
  }),
}));

const { LimitsPage } = await import('../src/routes/limits/page');
const { UsageTab } = await import('../src/views/tenants/usage');

type Row = {
  tenantId: string;
  name: string;
  planKey: string;
  key: string;
  over: number;
  lastDay: string;
};
const row = (over: Partial<Row> = {}): Row => ({
  tenantId: 't1',
  name: 'Acme',
  planKey: 'standard',
  key: 'records.count',
  over: 1234,
  lastDay: '2026-12-20',
  ...over,
});
const ROWS = [row(), row({ tenantId: 't2', name: 'Bolt', key: 'made.up_key', over: 2 })];

let page: Awaited<ReturnType<typeof mount>>;
let router: ReturnType<typeof makeRouter>;

function makeRouter(url: string) {
  const root = createRootRoute();
  const limits = createRoute({
    getParentRoute: () => root,
    path: '/limits',
    validateSearch: validateLimitsSearch,
    component: LimitsPage,
  });
  const tenant = createRoute({
    getParentRoute: () => root,
    path: '/tenants/$tenantId',
    component: () => <p data-testid="tenant">tenant</p>,
  });
  return createRouter({
    routeTree: root.addChildren([limits, tenant]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
}
const draw = async (url = '/limits') => {
  router = makeRouter(url);
  page = await mount(<RouterProvider router={router as never} />);
  await settle();
};
const drawUsage = async () => {
  page = await mount(<UsageTab tenantId="t1" />);
  await settle();
};

const label = (name: string) => tx(`limitsPage.${name}`);
const range = (days: number) => button(page.host, tx(`limitsPage.days.${days}`));
const pressed = () =>
  [...page.host.querySelectorAll('[data-filter="days"] [aria-pressed="true"]')].map((b) =>
    b.getAttribute('data-value'),
  );
const rows = () => [...page.host.querySelectorAll('table[data-slot="limits"] tbody tr')];
const cells = (tr: Element | undefined) =>
  [...(tr?.querySelectorAll('th, td') ?? [])].map((c) => c.textContent);
const statuses = () =>
  [...page.host.querySelectorAll('[role="status"]')].map((el) => el.textContent);
const alert = () => page.host.querySelector('[role="alert"]')?.textContent ?? null;

beforeEach(() => {
  fake.permissions = ['usage.read'];
  fake.report.mockReset().mockImplementation(async () => structuredClone({ rows: ROWS }));
  fake.daily.mockReset();
});
afterEach(async () => {
  await page?.unmount();
});

describe('the limits report', () => {
  it('asks for 7 days; each row has the workspace, plan, limit in words, count and day', async () => {
    await draw();
    expect(fake.report).toHaveBeenLastCalledWith({ days: 7 });
    expect(pressed()).toEqual(['7']);
    expect(cells(rows()[0])).toEqual([
      'Acme',
      'standard',
      tx('limitNames.records_count'),
      '1,234',
      dayText('2026-12-20', 'en'),
    ]);
    expect(dayText('2026-12-20', 'en')).toBe('Dec 20, 2026');
    // A key without a name is shown as it is.
    expect(cells(rows()[1])[2]).toBe('made.up_key');
    expect(page.host.querySelector('[data-slot="limits-capped"]')).toBeNull();
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('names what the platform counts and no plan holds: rows written at once by an import', async () => {
    // The key as the server counts it (`records.importCsv` in observe mode).
    expect(readFileSync('packages/server/src/procedures/csv.ts', 'utf8')).toContain(
      `'${IMPORT_INLINE}');`,
    );
    expect(KNOWN_LIMIT_KEYS).not.toContain(IMPORT_INLINE);
    fake.report.mockResolvedValue({ rows: [row({ key: IMPORT_INLINE })] });
    await draw();
    expect(cells(rows()[0])[2]).toBe(label('importInline'));
  });

  it('says that only limits that are not enforced are counted, and that days are UTC days', async () => {
    await draw();
    expect(page.host.textContent).toContain(label('intro'));
    expect(label('intro')).toContain('not enforced');
    expect(label('intro')).toContain('UTC');
    expect(label('emptyText')).toContain('enforced');
  });

  it('the three ranges stand in the address and are asked for', async () => {
    await draw('/limits?days=30');
    expect(fake.report).toHaveBeenLastCalledWith({ days: 30 });
    expect(pressed()).toEqual(['30']);
    for (const days of [1, 7, 30]) {
      await click(range(days));
      expect(router.state.location.search).toEqual({ days });
      expect(fake.report).toHaveBeenLastCalledWith({ days });
      expect(pressed()).toEqual([String(days)]);
    }
    expect(validateLimitsSearch({ days: 8 })).toEqual({});
    expect(validateLimitsSearch({ days: 'x', other: 1 })).toEqual({});
    expect(validateLimitsSearch({ days: '30' })).toEqual({ days: 30 });
  });

  it('an answer of a range that was left does not replace the chosen one', async () => {
    let answer: () => void = () => {};
    fake.report.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => resolve({ rows: [row({ name: 'Late' })] });
      }),
    );
    await draw();
    await click(range(30));
    await act(async () => answer());
    await settle();
    expect(rows().map((r) => cells(r)[0])).toEqual(['Acme', 'Bolt']);
  });

  it("a workspace's name leads to its plan tab", async () => {
    await draw();
    const link = rows()[1]?.querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/tenants/t2?tab=plan');
    await click(link);
    expect(router.state.location.pathname).toBe('/tenants/t2');
    expect(router.state.location.search).toEqual({ tab: 'plan' });
  });

  it('says that only 500 rows are shown, when 500 came', async () => {
    expect(readFileSync('packages/server-admin/src/procedures/limits.ts', 'utf8')).toContain(
      `const MAX_ROWS = ${MAX_ROWS};`,
    );
    fake.report.mockResolvedValue({
      rows: Array.from({ length: MAX_ROWS }, (_, i) => row({ tenantId: `t${i}` })),
    });
    await draw();
    expect(rows()).toHaveLength(500);
    expect(page.host.querySelector('[data-slot="limits-capped"]')?.textContent).toBe(
      tx('limitsPage.capped', { max: '500' }),
    );
  });

  it('the table scrolls in its own box and the ranges wrap, so it is readable at 390 px', async () => {
    await draw();
    const box = page.host.querySelector('[data-slot="table-box"]') as HTMLElement;
    expect(box.querySelector('table')).not.toBeNull();
    expect(box.getAttribute('aria-label')).toBe(label('title'));
    expect(box.getAttribute('tabindex')).toBe('0');
    expect(box.className).toContain('overflow-x-auto');
    expect(box.className).toContain('min-w-0');
    expect(page.host.querySelector('[data-filter="days"]')?.className).toContain('flex-wrap');
  });
});

describe('the states of the limits report', () => {
  it('loading: names what is loading', async () => {
    fake.report.mockReturnValue(new Promise(() => {}));
    await draw();
    expect(statuses()).toContain(label('loading'));
    expect(page.host.querySelector('table')).toBeNull();
  });

  it('empty: says that no limit would have acted, and the ranges stay', async () => {
    fake.report.mockResolvedValue({ rows: [] });
    await draw();
    expect(page.host.textContent).toContain(label('empty'));
    expect(page.host.textContent).toContain(label('emptyText'));
    expect(page.host.querySelector('table')).toBeNull();
    expect(range(30).disabled).toBe(false);
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('error: says so, and "Try again" shows the report', async () => {
    fake.report.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await draw();
    expect(alert()).toContain(label('failed'));
    await click(button(page.host, tx('pageParts.retry')));
    expect(alert()).toBeNull();
    expect(rows()).toHaveLength(2);
  });

  it('a failed re-read keeps the rows and says so', async () => {
    await draw();
    fake.report.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await act(async () => {
      await page.client.refetchQueries({ queryKey: ['limits'] });
    });
    await settle();
    expect(rows()).toHaveLength(2);
    expect(alert()).toContain(tx('pageParts.refreshFailed'));
  });

  it('no permission: says so and asks for nothing', async () => {
    fake.permissions = ['tenants.read'];
    await draw();
    expect(alert()).toBe(tx('pageParts.notAllowed'));
    expect(fake.report).not.toHaveBeenCalled();
    expect(page.host.querySelectorAll('button, a')).toHaveLength(0);
  });

  it('read-only: the page changes nothing, it has the ranges and the links only', async () => {
    await draw();
    const buttons = [...page.host.querySelectorAll('button')];
    expect(buttons.map((b) => b.getAttribute('data-value'))).toEqual(['1', '7', '30']);
    expect(page.host.querySelectorAll('input, select, textarea, form')).toHaveLength(0);
  });
});

describe('the keyboard', () => {
  it('choosing a range and opening a workspace work without a pointer; the focus stays', async () => {
    fake.report.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await draw();
    await tabTo(button(page.host, tx('pageParts.retry')));
    await press('Enter');
    expect(rows()).toHaveLength(2);
    // "Try again" is gone: the focus stays at its place, not at the top of the document.
    expect(document.activeElement).not.toBe(document.body);
    (document.activeElement as HTMLElement).blur();
    const month = range(30);
    await tabTo(month);
    await press('Enter');
    expect(router.state.location.search).toEqual({ days: 30 });
    expect(document.activeElement).toBe(month);
    const link = rows()[0]?.querySelector('a') as HTMLAnchorElement;
    await tabTo(link);
    // A browser turns Enter on a link into a click; happy-dom does not.
    await click(link);
    expect(router.state.location.pathname).toBe('/tenants/t1');
  });
});

const day = (at: string, metrics: Record<string, number>): UsageDay => ({
  day: at,
  apiCalls: 5,
  seats: 2,
  records: 9,
  metrics: { api_calls: 5, seats: 2, records: 9, ...metrics },
});
const over = () => page.host.querySelector('[data-slot="usage-over"]') as HTMLElement;
const columns = () =>
  [...page.host.querySelectorAll('table[data-slot="usage-table"] th[data-metric]')].map((th) =>
    th.getAttribute('data-metric'),
  );

describe('use beyond a limit in the usage tab', () => {
  it('leaves the over metrics out of the daily table and sums them per limit', async () => {
    fake.daily.mockResolvedValue({
      days: [
        day('2026-12-01', { 'over.records.count': 3, 'over.made.up_key': 1 }),
        day('2026-12-02', {}),
        day('2026-12-03', { 'over.records.count': 1000, 'over.import.inline': 2 }),
        day('2026-12-04', {}),
      ],
    });
    await drawUsage();
    expect(columns()).toEqual(['api_calls', 'seats', 'records']);
    expect(page.host.querySelectorAll('[data-slot="usage-table"] tr[data-day]')).toHaveLength(4);
    expect(over().textContent).toContain(tx('usage.over.text'));
    expect([...over().querySelectorAll('tbody tr')].map(cells)).toEqual([
      [label('importInline'), '2', dayText('2026-12-03', 'en')],
      ['made.up_key', '1', dayText('2026-12-01', 'en')],
      [tx('limitNames.records_count'), '1,003', dayText('2026-12-03', 'en')],
    ]);
    expect(over().querySelector('[data-slot="table-box"] table')).not.toBeNull();
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('says in one sentence that no limit would have acted, without a table', async () => {
    fake.daily.mockResolvedValue({ days: [day('2026-12-01', {})] });
    await drawUsage();
    expect(over().textContent).toContain(tx('usage.over.none'));
    expect(over().querySelector('table')).toBeNull();
    expect(columns()).toEqual(['api_calls', 'seats', 'records']);
  });

  it('loading, empty, and an error with "Try again"', async () => {
    fake.daily.mockReturnValueOnce(new Promise(() => {}));
    await drawUsage();
    expect(statuses()).toContain(i18n.t('common:loading'));
    await page.unmount();
    fake.daily.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    fake.daily.mockResolvedValue({ days: [] });
    await drawUsage();
    expect(alert()).toContain(tx('usage.loadFailed'));
    await click(button(page.host, tx('pageParts.retry')));
    expect(page.host.textContent).toContain(tx('usage.none'));
    expect(buttonsIn(page.host, tx('pageParts.retry'))).toHaveLength(0);
  });

  it('no permission: a refusal says that the role may not see it', async () => {
    fake.daily.mockRejectedValue(refusal('FORBIDDEN'));
    await drawUsage();
    expect(alert()).toBe(tx('pageParts.notAllowed'));
    expect(page.host.querySelector('table')).toBeNull();
  });

  it('asks for nothing while the range is not one', async () => {
    fake.daily.mockResolvedValue({ days: [] });
    await drawUsage();
    const asked = fake.daily.mock.calls.length;
    await type(field(page.host, tx('usage.from')), '');
    await settle();
    expect(fake.daily.mock.calls.length).toBe(asked);
    expect(statuses()).toEqual([]);
  });
});
