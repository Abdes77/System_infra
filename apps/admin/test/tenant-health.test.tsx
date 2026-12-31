// The health tab of a customer and the open tab in the address (track TUI19, QU19.2), by the page's
// address against the faked staff API: the state with its reasons, the figures, the charts with
// their tables, the failed jobs, the states of QU19.13 and what each permission allows.
import type { JobFailureEntry, TenantHealthSnapshot } from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Answers,
  after,
  button,
  click,
  endCase,
  gate,
  i18n,
  loadStaff,
  refusal,
  renderStaff,
  settle,
  staffApi,
  tx,
  until,
} from './care-support';

vi.mock('@orpc/client', async () => (await import('./care-support')).orpcMock);

let page: Awaited<ReturnType<typeof renderStaff>> | null = null;

// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff('/tenants/t1?tab=health');

afterEach(async () => {
  await endCase();
  page = null;
});

const ALL = ['tenants.read', 'fleet.read', 'jobs.read', 'audit.read'];

const TENANT = {
  id: 't1',
  name: 'Globex Holdings',
  subdomain: 'globex',
  status: 'active',
  planKey: 'pro',
  planName: 'Pro',
  createdAt: '2026-01-02T03:04:05.000Z',
  closedAt: null,
  hostnames: [],
  billing: {
    pastDueSince: null,
    graceDays: 14,
    graceUntil: null,
    locked: false,
    billingUserId: null,
  },
  features: [],
  limits: {},
  members: [],
  config: null,
};

const snapshot = (more: Partial<TenantHealthSnapshot> = {}): TenantHealthSnapshot => ({
  tenantId: 't1',
  refreshedAt: '2026-12-23T09:30:00.000Z',
  state: 'bad',
  reasons: [
    { code: 'errors_high', value: 1200 },
    { code: 'jobs_failing', value: 12 },
    { code: 'near_limit', metric: 'records', value: 9500, limit: 10000 },
    { code: 'inactive' },
    { code: 'near_limit', metric: 'brand_new', value: 9, limit: 10 },
  ],
  lastActiveDay: '2026-12-01',
  apiCalls7d: 40000,
  apiErrors7d: 1200,
  emails30d: 31,
  aiTokens30d: 5000,
  records: 9500,
  seats: 7,
  storageBytes: 2_500_000,
  openJobFailures: 12,
  configVersion: 4,
  pins: [],
  ...more,
});

const SERIES = [
  { day: '2026-12-21', metrics: { api_calls: 1500, storage_bytes: 2_000_000, brand_new: 3 } },
  { day: '2026-12-22', metrics: { api_calls: 0 } },
  { day: '2026-12-23', metrics: { api_calls: 2500, storage_bytes: 2_500_000, records: 9500 } },
];

const failure = (id: string): JobFailureEntry => ({
  id,
  queue: 'events',
  job: `job.${id}`,
  tenantId: 't1',
  outboxId: null,
  attempts: 5,
  code: 'TIMEOUT',
  message: `message of ${id}`,
  failedAt: '2026-12-22T08:00:00.000Z',
  state: 'open',
});

async function open(address: string, permissions = ALL, answers: Answers = {}) {
  const staff = staffApi(
    {
      'tenants.get': TENANT,
      'tenants.plans': { plans: [] },
      'overrides.get': new Error('not asked about'),
      'fleet.health': { snapshot: snapshot(), series: SERIES },
      'jobs.failures': { rows: [failure('f1'), failure('f2')], nextCursor: null },
      'tenantConfig.get': new Error('not asked about'),
      'audit.list': { entries: [], nextCursor: null },
      'alerts.list': { items: [], nextCursor: null },
      ...answers,
    },
    permissions,
  );
  page = await renderStaff(address);
  // The tab is a chunk of its own: the test waits until it has loaded and drawn.
  await until(() => {
    expect(page?.host.textContent).not.toContain(i18n.t('common:loading'));
  });
  await settle();
  return { staff, host: page.host, router: page.router };
}

const address = () => `${window.location.pathname}${window.location.search}`;
const tabs = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
const tab = (name: string): HTMLElement => {
  const found = tabs().find((el) => el.textContent === name);
  if (!found) throw new Error(`no tab ${name}`);
  return found;
};
const selected = () =>
  tabs().find((el) => el.getAttribute('aria-selected') === 'true')?.textContent;
const HEALTH = () => tx('tenant.tabs.health');
const figureValue = (host: HTMLElement, key: string) =>
  host.querySelector(`[data-figure="${key}"] span:nth-of-type(2)`)?.textContent;
const figureNote = (host: HTMLElement, key: string) =>
  host.querySelector(`[data-figure="${key}"] span:nth-of-type(3)`)?.textContent;
const reasons = (host: HTMLElement) =>
  [...host.querySelectorAll('[data-reason]')].map((el) => el.textContent);
const chart = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll('figure')].find(
    (el) => el.querySelector('figcaption')?.textContent === name,
  );
  if (!found) throw new Error(`no chart ${name}`);
  return found as HTMLElement;
};

describe('the open tab in the address', () => {
  it('opens the tab the address names, again after a reload', async () => {
    const first = await open('/tenants/t1?tab=health');
    expect(selected()).toBe(HEALTH());
    expect(first.host.textContent).toContain('Globex Holdings');
    await click(tab(tx('tenant.tabs.members')));
    // The reload: a new start of the app at the address that the click left.
    const left = address();
    await page?.unmount();
    await open(left);
    expect(selected()).toBe(tx('tenant.tabs.members'));
  });

  it('keeps the seven tabs and adds health and restore at the end', async () => {
    await open('/tenants/t1', [...ALL, 'usage.read']);
    expect(tabs().map((el) => el.textContent)).toEqual(
      [
        'overview',
        'members',
        'configuration',
        'plan',
        'billing',
        'audit',
        'usage',
        'health',
        'restore',
      ].map((key) => tx(`tenant.tabs.${key}`)),
    );
  });

  it('replaces the address at a click, without a new history entry and without asking again', async () => {
    const { staff } = await open('/tenants/t1');
    expect(selected()).toBe(tx('tenant.tabs.overview'));
    // Nothing of the health is asked with the page.
    expect(staff.count('fleet.health')).toBe(0);
    expect(staff.count('jobs.failures')).toBe(0);
    const before = window.history.length;
    await click(tab(HEALTH()));
    await vi.waitFor(() => expect(staff.count('fleet.health')).toBe(1));
    await settle();
    expect(address()).toBe('/tenants/t1?tab=health');
    expect(selected()).toBe(HEALTH());
    await click(tab(tx('tenant.tabs.members')));
    expect(address()).toBe('/tenants/t1?tab=members');
    await click(tab(tx('tenant.tabs.overview')));
    expect(address()).toBe('/tenants/t1');
    expect(window.history.length).toBe(before);
    expect(staff.count('tenants.get')).toBe(1);
  });

  it('draws the clicked tab at once, before the address follows; a new address wins', async () => {
    const { staff, router } = await open('/tenants/t1');
    const navigate = vi.spyOn(router, 'navigate').mockImplementation(async () => {});
    await click(tab(HEALTH()));
    expect(address()).toBe('/tenants/t1');
    expect(selected()).toBe(HEALTH());
    await vi.waitFor(() => expect(staff.count('fleet.health')).toBe(1));
    navigate.mockRestore();
    await act(async () => router.history.push('/tenants/t1?tab=members'));
    await settle();
    expect(selected()).toBe(tx('tenant.tabs.members'));
  });

  it('drops what the address said for the tab before', async () => {
    await open('/tenants/t1?tab=health&days=90&run=r1');
    await click(tab(tx('tenant.tabs.members')));
    expect(address()).toBe('/tenants/t1?tab=members');
  });

  it('opens the overview for an unknown key', async () => {
    const { staff } = await open('/tenants/t1?tab=nothing');
    expect(selected()).toBe(tx('tenant.tabs.overview'));
    expect(staff.count('fleet.health')).toBe(0);
  });

  it('opens the overview for a tab the reader may not open', async () => {
    await open('/tenants/t1?tab=usage');
    expect(selected()).toBe(tx('tenant.tabs.overview'));
  });

  it('has no health tab without fleet.read, and ?tab=health opens the overview', async () => {
    const { staff } = await open('/tenants/t1?tab=health', ['tenants.read', 'jobs.read']);
    expect(tabs().map((el) => el.textContent)).not.toContain(HEALTH());
    expect(selected()).toBe(tx('tenant.tabs.overview'));
    expect(staff.count('fleet.health')).toBe(0);
    expect(staff.count('jobs.failures')).toBe(0);
  });
});

describe('the health of a customer', () => {
  it('says the state and every reason in words, with value and limit', async () => {
    const { host, staff } = await open('/tenants/t1?tab=health');
    expect(staff.inputs('fleet.health')).toEqual([{ tenantId: 't1', days: 30 }]);
    expect(host.querySelector('[data-health="bad"]')?.textContent).toBe(tx('careParts.health.bad'));
    expect(reasons(host)).toEqual([
      tx('healthTab.reason.errors_high', { count: 1200, formatted: '1,200' }),
      tx('healthTab.reason.jobs_failing', { count: 12, formatted: '12' }),
      tx('healthTab.reason.near_limit', {
        metric: tx('usage.metric.records'),
        value: '9,500',
        limit: '10,000',
      }),
      tx('healthTab.reason.inactive'),
      // A metric the catalog does not know shows its key.
      tx('healthTab.reason.near_limit', { metric: 'brand_new', value: '9', limit: '10' }),
    ]);
    expect(host.textContent).toContain('Dec 23, 2026, 9:30:00 AM UTC');
    expect(host.querySelector('[data-slot="last-active"]')?.textContent).toBe(
      tx('healthTab.lastActive', { day: '2026-12-01' }),
    );
    expect(figureValue(host, 'calls')).toBe('40,000');
    expect(figureValue(host, 'errors')).toBe('1,200');
    expect(figureValue(host, 'emails')).toBe('31');
    expect(figureValue(host, 'aiTokens')).toBe('5,000');
    expect(figureValue(host, 'records')).toBe('9,500');
    expect(figureValue(host, 'seats')).toBe('7');
    expect(figureValue(host, 'storage')).toBe('2.5 MB');
    expect(figureValue(host, 'failedJobs')).toBe('12');
    expect(figureValue(host, 'configVersion')).toBe('4');
  });

  it('writes a number of a million or more short, with the exact one below it', async () => {
    const { host } = await open('/tenants/t1?tab=health', ALL, {
      'fleet.health': { snapshot: snapshot({ aiTokens30d: 5_000_000_000 }), series: [] },
    });
    expect(figureValue(host, 'aiTokens')).toBe('5B');
    expect(figureNote(host, 'aiTokens')).toBe('5,000,000,000');
    expect(figureValue(host, 'calls')).toBe('40,000');
    expect(figureNote(host, 'calls')).toBeUndefined();
  });

  it('says that the data could not be read, and counts no failed job then', async () => {
    const unread = snapshot({
      state: 'watch',
      reasons: [{ code: 'unreadable' }],
      openJobFailures: 0,
      configVersion: null,
      records: null,
    });
    const { host } = await open('/tenants/t1?tab=health', ALL, {
      'fleet.health': { snapshot: unread, series: [] },
    });
    expect(reasons(host)).toEqual([tx('healthTab.reason.unreadable')]);
    for (const key of ['failedJobs', 'configVersion', 'records']) {
      expect(figureValue(host, key), key).toBe('\u2013');
      expect(figureNote(host, key), key).toBe(tx('healthTab.notMeasured'));
    }
    expect(host.textContent).toContain(tx('careParts.chart.none'));
  });

  it('says that no configuration is published, not that it was not measured', async () => {
    const { host } = await open('/tenants/t1?tab=health', ALL, {
      'fleet.health': { snapshot: snapshot({ configVersion: null }), series: [] },
    });
    expect(figureValue(host, 'configVersion')).toBe('\u2013');
    expect(figureNote(host, 'configVersion')).toBe(tx('healthTab.nonePublished'));
  });

  it('says "Not measured yet" without a snapshot, and no zero', async () => {
    const { host } = await open('/tenants/t1?tab=health', ALL, {
      'fleet.health': { snapshot: null, series: [] },
    });
    expect(host.textContent).toContain(tx('healthTab.none.title'));
    expect(host.textContent).toContain(tx('healthTab.none.text'));
    expect(host.querySelector('[data-figure]')).toBeNull();
    expect(host.querySelector('[data-health]')).toBeNull();
  });

  it('draws one chart per metric, with a table of the same numbers', async () => {
    await open('/tenants/t1?tab=health');
    const names = [...document.querySelectorAll('figcaption')].map((el) => el.textContent);
    expect(names).toEqual([
      tx('usage.metric.api_calls'),
      tx('usage.metric.records'),
      tx('healthTab.figure.storage'),
      'brand_new',
    ]);
    const calls = chart(tx('usage.metric.api_calls'));
    const bars = [...calls.querySelectorAll('rect')].map((el) => el.getAttribute('data-day'));
    await click(calls.querySelector('button') as HTMLElement);
    const rows = [...calls.querySelectorAll('tbody tr')].map((row) =>
      [...row.querySelectorAll('td')].map((cell) => cell.textContent),
    );
    expect(rows).toEqual([
      ['2026-12-21', '1,500'],
      ['2026-12-22', '0'],
      ['2026-12-23', '2,500'],
    ]);
    expect(rows.map(([day]) => day)).toEqual(bars);
    // A day without a number of this metric is left out, never drawn as a zero.
    const storage = chart(tx('healthTab.figure.storage'));
    await click(storage.querySelector('button') as HTMLElement);
    expect([...storage.querySelectorAll('tbody td')].map((cell) => cell.textContent)).toEqual([
      '2026-12-21',
      '2 MB',
      '2026-12-23',
      '2.5 MB',
    ]);
  });

  it('takes 30 or 90 days from the address and writes the choice there', async () => {
    const held = gate();
    const answer = { snapshot: snapshot(), series: SERIES };
    const { host, staff } = await open('/tenants/t1?tab=health&days=90');
    expect(staff.inputs('fleet.health')).toEqual([{ tenantId: 't1', days: 90 }]);
    const period = (count: number) => button(host, tx('healthTab.days', { count }));
    expect(period(90).getAttribute('aria-pressed')).toBe('true');
    staff.answers['fleet.health'] = after(held, answer);
    const before = window.history.length;
    await click(period(30));
    expect(address()).toBe('/tenants/t1?tab=health&days=30');
    expect(window.history.length).toBe(before);
    expect(staff.inputs('fleet.health').at(-1)).toEqual({ tenantId: 't1', days: 30 });
    // The period before stays drawn while the other one loads, and this is said.
    expect(host.querySelector('[data-figure="calls"]')).not.toBeNull();
    expect(host.querySelector('section [role="status"]')?.textContent).toBe(
      tx('healthTab.loading'),
    );
    await held.open();
    expect(host.querySelector('section [role="status"]')?.textContent).toBe('');
  });

  it('shows the last measurement of a closed customer and says so', async () => {
    const { host } = await open('/tenants/t1?tab=health', ALL, {
      'tenants.get': { ...TENANT, status: 'closed', closedAt: '2026-12-10T00:00:00.000Z' },
    });
    expect(host.querySelector('[data-slot="closed"]')?.textContent).toBe(tx('healthTab.closed'));
    expect(figureValue(host, 'calls')).toBe('40,000');
  });

  it('promises a closed customer without a measurement none, and speaks of no last one', async () => {
    const { host } = await open('/tenants/t1?tab=health', ALL, {
      'tenants.get': { ...TENANT, status: 'closed', closedAt: '2026-12-10T00:00:00.000Z' },
      'fleet.health': { snapshot: null, series: [] },
    });
    expect(host.textContent).toContain(tx('healthTab.none.closed'));
    expect(host.textContent).not.toContain(tx('healthTab.closed'));
    expect(host.textContent).not.toContain(tx('healthTab.none.title'));
    expect(host.textContent).not.toContain(tx('healthTab.none.text'));
  });
});

describe('the open failed jobs', () => {
  it('are asked for with jobs.read and link to the operations page', async () => {
    const { host, staff, router } = await open('/tenants/t1?tab=health');
    expect(staff.inputs('jobs.failures')).toEqual([{ tenantId: 't1', state: 'open', limit: 5 }]);
    const rows = [...host.querySelectorAll('[data-failure]')];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('job.f1');
    expect(rows[0]?.textContent).toContain('TIMEOUT: message of f1');
    expect(rows[0]?.textContent).toContain(
      tx('healthTab.jobs.line', { time: 'Dec 22, 2026, 8:00:00 AM', count: 5 }),
    );
    expect(host.querySelector('[data-figure="failedJobs"] a')?.getAttribute('href')).toBe(
      '/operations',
    );
    const link = [...host.querySelectorAll('[data-slot="failed-jobs"] a')].find(
      (el) => el.textContent === tx('healthTab.jobs.all'),
    ) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/operations');
    // The click opens the page in the app.
    staff.answers['jobs.overview'] = new Error('not asked about');
    await click(link);
    expect(router.state.location.pathname).toBe('/operations');
  });

  it('are not asked for without jobs.read, and who may see them is said', async () => {
    const { host, staff } = await open('/tenants/t1?tab=health', ['tenants.read', 'fleet.read']);
    expect(staff.count('jobs.failures')).toBe(0);
    expect(host.querySelector('[data-slot="failed-jobs"]')).toBeNull();
    expect(host.querySelector('a[href="/operations"]')).toBeNull();
    expect(host.querySelector('[data-slot="jobs-who"]')?.textContent).toBe(
      tx('healthTab.jobs.who', { permission: tx('permissions.jobs.read.label') }),
    );
    expect(figureValue(host, 'failedJobs')).toBe('12');
  });

  it('say that there are none, and that only the newest are shown', async () => {
    const none = await open('/tenants/t1?tab=health', ALL, {
      'jobs.failures': { rows: [], nextCursor: null },
    });
    expect(none.host.textContent).toContain(tx('healthTab.jobs.none'));
    await page?.unmount();
    const more = await open('/tenants/t1?tab=health', ALL, {
      'jobs.failures': { rows: [failure('f1')], nextCursor: 'next' },
    });
    expect(more.host.textContent).toContain(tx('healthTab.jobs.newest', { count: 1 }));
  });
});

describe('the states of the health tab', () => {
  it('names what is loading', async () => {
    const held = gate();
    const { host } = await open('/tenants/t1?tab=health', ALL, {
      'fleet.health': after(held, { snapshot: snapshot(), series: SERIES }),
      'jobs.failures': after(held, { rows: [], nextCursor: null }),
    });
    const said = [...host.querySelectorAll('[role="status"]')].map((el) => el.textContent);
    expect(said).toContain(tx('healthTab.loading'));
    expect(said).toContain(tx('healthTab.jobs.loading'));
    await held.open();
    expect(figureValue(host, 'calls')).toBe('40,000');
  });

  it('says a failure and asks again with "Try again"', async () => {
    const { host, staff } = await open('/tenants/t1?tab=health', ALL, {
      'fleet.health': refusal('INTERNAL_SERVER_ERROR'),
      'jobs.failures': refusal('INTERNAL_SERVER_ERROR'),
    });
    const alerts = [...host.querySelectorAll('[role="alert"]')];
    expect(alerts.map((el) => el.querySelector('p')?.textContent)).toEqual([
      tx('healthTab.failed'),
      tx('healthTab.jobs.failed'),
    ]);
    staff.answers['fleet.health'] = { snapshot: snapshot(), series: SERIES };
    await click(button(alerts[0] as HTMLElement, tx('pageParts.retry')));
    expect(figureValue(host, 'calls')).toBe('40,000');
  });

  it('says that the role may not see it when the server refuses', async () => {
    const { host } = await open('/tenants/t1?tab=health', ALL, {
      'fleet.health': refusal('FORBIDDEN'),
    });
    expect(host.querySelector('[data-slot="not-allowed"]')?.textContent).toBe(
      tx('pageParts.notAllowed'),
    );
  });
});
