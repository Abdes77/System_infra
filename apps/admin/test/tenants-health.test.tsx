// Health in the customer list and the figures of the platform above it (track TUI19, QU19.3), by
// the page's address against the faked staff API: the figures with their links, the one call of
// `fleet.overview`, the states of QU19.13, the health filter in the address and the badge of a row.
import type { FleetOverview, TenantSummary } from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Answers,
  after,
  button,
  click,
  endCase,
  field,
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
await loadStaff('/tenants');

afterEach(async () => {
  await endCase();
  page = null;
});

const tenant = (id: string, more: Partial<TenantSummary> = {}): TenantSummary => ({
  id,
  name: `Company ${id}`,
  subdomain: id,
  status: 'active',
  planKey: 'pro',
  createdAt: '2026-01-02T03:04:05.000Z',
  ...more,
});
const ROWS = [
  tenant('well', { health: { state: 'ok', reasons: [] } }),
  tenant('trouble', { health: { state: 'bad', reasons: [{ code: 'inactive' }] } }),
  tenant('fresh', { health: null }),
  // As an answer without the field.
  tenant('bare'),
];

/** An oldest measurement of a good three hours ago. */
const OLDEST = new Date(Date.now() - 3 * 3_600_000 - 60_000).toISOString();
const overview = (more: Partial<FleetOverview> = {}): FleetOverview => ({
  states: { ok: 1200, watch: 3, bad: 2, unknown: 1 },
  oldestRefresh: OLDEST,
  openAlerts: { critical: 1, warning: 4, info: 0 },
  lastIsolationCheck: { checkedAt: '2026-12-23T09:30:00.000Z', ok: true },
  ...more,
});

const ALL = ['tenants.read', 'fleet.read'];

async function open(address: string, permissions = ALL, answers: Answers = {}) {
  const staff = staffApi(
    {
      'tenants.list': { tenants: ROWS, total: ROWS.length, nextCursor: 'c2' },
      'tenants.plans': { plans: [] },
      'fleet.overview': overview(),
      ...answers,
    },
    permissions,
  );
  page = await renderStaff(address);
  await until(() => {
    expect(page?.host.querySelector('[data-tenant], tbody td')).not.toBeNull();
    expect(page?.host.querySelector('tbody [role="status"]')).toBeNull();
    // The strip is a chunk of its own.
    expect(page?.host.textContent).not.toContain(tx('figures.loading'));
  });
  await settle();
  return { staff, host: page.host, router: page.router };
}

const address = () => `${window.location.pathname}${window.location.search}`;
const figure = (host: HTMLElement, key: string) => {
  const found = host.querySelector<HTMLElement>(`[data-figure="${key}"]`);
  if (!found) throw new Error(`no figure ${key}`);
  return found;
};
const value = (host: HTMLElement, key: string) =>
  figure(host, key).querySelector('span:nth-of-type(2)')?.textContent;
const link = (host: HTMLElement, key: string) => figure(host, key).querySelector('a');
const cell = (host: HTMLElement, subdomain: string, column: string): HTMLElement => {
  const heads = [...host.querySelectorAll('thead th')].map((th) => th.textContent);
  const found = host.querySelectorAll<HTMLElement>(`tr[data-tenant="${subdomain}"] td`)[
    heads.indexOf(column)
  ];
  if (!found) throw new Error(`no cell ${column} of ${subdomain}`);
  return found;
};
const healthFilter = (host: HTMLElement) => field(host, tx('tenantsList.healthFilter'));
/** Chooses an option of a select, as a person does. */
async function choose(select: Element, value: string): Promise<void> {
  await act(async () => {
    (select as HTMLSelectElement).value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}
const lastInput = (staff: ReturnType<typeof staffApi>) =>
  staff.inputs('tenants.list').at(-1) as Record<string, unknown>;

describe('the figures above the list', () => {
  it('shows the counts, the alerts, the oldest measurement and the last check, with their links', async () => {
    const { staff, host } = await open('/tenants');
    expect(host.querySelector('[data-care-page="care-page:figures"]')).not.toBeNull();
    expect(value(host, 'ok')).toBe('1,200');
    expect(value(host, 'watch')).toBe('3');
    expect(value(host, 'bad')).toBe('2');
    expect(value(host, 'unknown')).toBe('1');
    expect(value(host, 'critical')).toBe('1');
    expect(value(host, 'warning')).toBe('4');
    expect(value(host, 'info')).toBe('0');
    expect(value(host, 'oldest')).toBe(i18n.t('admin:operations.ageHours', { value: 3 }));
    expect(value(host, 'isolation')).toBe(tx('figures.isolationGood'));
    expect(figure(host, 'isolation').textContent).toContain('Dec 23, 2026');

    for (const state of ['ok', 'watch', 'bad']) {
      expect(link(host, state)?.getAttribute('href')).toBe(`/tenants?health=${state}`);
    }
    for (const severity of ['critical', 'warning', 'info']) {
      expect(link(host, severity)?.getAttribute('href')).toBe(`/alerts?severity=${severity}`);
    }
    expect(link(host, 'isolation')?.getAttribute('href')).toBe('/alerts');
    // No filter shows the customers without a measurement, and an age leads nowhere.
    expect(link(host, 'unknown')).toBeNull();
    expect(link(host, 'oldest')).toBeNull();
    // A sign with its word only where there is something to count.
    expect(figure(host, 'bad').textContent).toContain(tx('careParts.tone.bad'));
    expect(figure(host, 'info').querySelector('[data-slot="figure-tone"]')).toBeNull();
    expect(staff.count('fleet.overview')).toBe(1);
  });

  it('sets the filter at a click on a figure, and asks the figures only once', async () => {
    const { staff, host } = await open('/tenants');
    await click(link(host, 'bad') as HTMLElement);
    expect(address()).toBe('/tenants?health=bad');
    expect(healthFilter(host).value).toBe('bad');
    expect(lastInput(staff).health).toBe('bad');
    expect(staff.count('fleet.overview')).toBe(1);
  });

  it('asks nothing of the fleet without fleet.read', async () => {
    const { staff, host } = await open('/tenants', ['tenants.read']);
    expect(host.querySelector('[data-care-page="care-page:figures"]')).toBeNull();
    expect(host.querySelectorAll('[data-figure]')).toHaveLength(0);
    expect(host.querySelectorAll('tr[data-tenant]')).toHaveLength(ROWS.length);
    expect(staff.count('fleet.overview')).toBe(0);
  });

  it('leaves the list alone while the figures load and when they fail', async () => {
    const held = gate();
    const staff = staffApi(
      {
        'tenants.list': { tenants: ROWS, total: ROWS.length, nextCursor: null },
        'tenants.plans': { plans: [] },
        'fleet.overview': after(held, refusal('INTERNAL_SERVER_ERROR')),
      },
      ALL,
    );
    page = await renderStaff('/tenants');
    const { host } = page;
    // The list does not wait for the figures.
    await until(() => {
      expect(host.querySelectorAll('tr[data-tenant]')).toHaveLength(ROWS.length);
      expect(staff.count('fleet.overview')).toBe(1);
    });
    expect(host.textContent).toContain(tx('figures.loading'));
    await held.open();
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(tx('figures.failed'));
    expect(host.querySelectorAll('tr[data-tenant]')).toHaveLength(ROWS.length);
    staff.answers['fleet.overview'] = overview();
    await click(button(host, tx('pageParts.retry')));
    expect(value(host, 'bad')).toBe('2');
  });

  it('leaves the list alone when the code of the figures cannot be loaded', async () => {
    // As after a deployment: the chunk that the open page asks for is gone.
    vi.doMock('../src/views/care/figures/figures', () => {
      throw new Error('the chunk is gone');
    });
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    try {
      const { staff, host } = await open('/tenants?health=bad');
      expect(host.querySelectorAll('tr[data-tenant]')).toHaveLength(ROWS.length);
      expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
      expect(host.querySelector('[role="alert"]')?.textContent).toContain(tx('figures.failed'));
      // The one reading is that of the number beside "Alerts" in the menu.
      expect(staff.count('fleet.overview')).toBe(1);
      // Only the page as a whole can ask for the new code; its filters stand in the address.
      await click(button(host, tx('pageParts.retry')));
      expect(reload).toHaveBeenCalledTimes(1);
      expect(address()).toBe('/tenants?health=bad');
    } finally {
      vi.doUnmock('../src/views/care/figures/figures');
      reload.mockRestore();
    }
  });

  it('says it when there is no customer yet', async () => {
    const { host } = await open('/tenants', ALL, {
      'tenants.list': { tenants: [], total: 0, nextCursor: null },
      'fleet.overview': overview({
        states: { ok: 0, watch: 0, bad: 0, unknown: 0 },
        oldestRefresh: null,
        openAlerts: { critical: 0, warning: 0, info: 0 },
        lastIsolationCheck: null,
      }),
    });
    expect(host.textContent).toContain(tx('figures.noCustomers'));
    expect(value(host, 'ok')).toBe('0');
    expect(value(host, 'oldest')).toBe(tx('figures.noMeasurement'));
    expect(value(host, 'isolation')).toBe(tx('figures.isolationNone'));
    expect(host.querySelectorAll('[data-slot="figure-tone"]')).toHaveLength(0);
    expect(host.textContent).toContain(tx('tenantsList.none'));
  });

  it('marks a failed isolation check with a word', async () => {
    const { host } = await open('/tenants', ALL, {
      'fleet.overview': overview({
        lastIsolationCheck: { checkedAt: '2026-12-23T09:30:00.000Z', ok: false },
      }),
    });
    expect(value(host, 'isolation')).toBe(tx('figures.isolationBad'));
    expect(figure(host, 'isolation').textContent).toContain(tx('careParts.tone.bad'));
  });
});

describe('health in the list', () => {
  it('says the health of each row in words, also beside the name for a phone', async () => {
    const { host } = await open('/tenants');
    const word = (state: string) => tx(`careParts.health.${state}`);
    for (const [subdomain, state] of [
      ['well', 'ok'],
      ['trouble', 'bad'],
      ['fresh', 'unknown'],
      ['bare', 'unknown'],
    ] as const) {
      expect(cell(host, subdomain, tx('tenantsList.healthColumn')).textContent).toBe(word(state));
      const name = cell(host, subdomain, tx('tenantsList.name'));
      const phone = name.querySelector('[data-slot="phone-state"]');
      expect(name.textContent).toContain(`Company ${subdomain}`);
      expect(phone?.textContent).toContain(tx('status.active'));
      expect(phone?.textContent).toContain(word(state));
    }
  });

  it('sends the health filter to the server, keeps it in the address and on the next page, and clears it', async () => {
    const { staff, host } = await open('/tenants');
    expect(lastInput(staff)).not.toHaveProperty('health');
    await choose(healthFilter(host), 'watch');
    expect(address()).toBe('/tenants?health=watch');
    expect(lastInput(staff).health).toBe('watch');

    await click(button(host, tx('tenantsList.nextPage')));
    expect(address()).toBe('/tenants?health=watch&cursor=c2');
    expect(lastInput(staff)).toMatchObject({ health: 'watch', cursor: 'c2' });

    await choose(healthFilter(host), '');
    // A changed filter starts at the first page again.
    expect(address()).toBe('/tenants');
    expect(healthFilter(host).value).toBe('');
  });

  it('keeps the focus at the list when the last or the first page disables the button', async () => {
    const { host } = await open('/tenants', ALL, {
      'tenants.list': ({ cursor }: { cursor?: string }) => ({
        tenants: cursor ? ROWS.slice(2) : ROWS.slice(0, 2),
        total: ROWS.length,
        nextCursor: cursor ? null : 'c2',
      }),
    });
    const list = host.querySelector('[data-slot="tenants-list"]');
    await click(button(host, tx('tenantsList.nextPage')));
    await until(() => expect(button(host, tx('tenantsList.nextPage')).disabled).toBe(true));
    expect(host.querySelector('[data-tenant="fresh"]')).not.toBeNull();
    expect(document.activeElement).toBe(list);

    await click(button(host, tx('tenantsList.firstPage')));
    await until(() => expect(host.querySelector('[data-tenant="well"]')).not.toBeNull());
    expect(button(host, tx('tenantsList.firstPage')).disabled).toBe(true);
    expect(document.activeElement).toBe(list);
  });

  it('has the title that takes the focus when nothing else on the page can', async () => {
    const { host } = await open('/tenants');
    const title = host.querySelector<HTMLElement>('[data-slot="page-title"]');
    expect(title?.textContent).toBe(tx('tenants'));
    // The test's DOM gives any element the focus, a browser only one with this.
    expect(title?.getAttribute('tabindex')).toBe('-1');
  });

  it('leaves the focus at "Next page" while there is one', async () => {
    const { host } = await open('/tenants');
    await click(button(host, tx('tenantsList.nextPage')));
    await until(() => expect(button(host, tx('tenantsList.firstPage')).disabled).toBe(false));
    expect(document.activeElement).toBe(button(host, tx('tenantsList.nextPage')));
  });

  it('reads the filter from the address and counts any other value as none', async () => {
    const first = await open('/tenants?health=ok');
    expect(healthFilter(first.host).value).toBe('ok');
    expect(lastInput(first.staff).health).toBe('ok');
    await page?.unmount();
    const second = await open('/tenants?health=unknown');
    expect(healthFilter(second.host).value).toBe('');
    expect(lastInput(second.staff)).not.toHaveProperty('health');
  });
});

describe('the states of the list', () => {
  const list = { tenants: ROWS, total: ROWS.length, nextCursor: null };
  const count = (n: number) => tx('tenantsList.total', { count: n });

  it('says that it loads, and counts nothing before the answer', async () => {
    const held = gate();
    staffApi({ 'tenants.list': after(held, list), 'tenants.plans': { plans: [] } }, [
      'tenants.read',
    ]);
    page = await renderStaff('/tenants');
    const { host } = page;
    await settle();
    expect(host.querySelector('tbody [role="status"]')?.textContent).toBe(i18n.t('common:loading'));
    expect(host.textContent).not.toContain(count(0));
    await held.open();
    expect(host.querySelector('tbody [role="status"]')).toBeNull();
    expect(host.textContent).toContain(count(ROWS.length));
  });

  it('never tells a failed read as no customer in trouble, and asks again', async () => {
    const { staff, host } = await open('/tenants?health=bad', ALL, {
      'tenants.list': refusal('INTERNAL_SERVER_ERROR'),
    });
    expect(host.querySelector('tbody [role="alert"]')?.textContent).toContain(
      tx('tenantsList.failed'),
    );
    expect(host.textContent).not.toContain(count(0));
    expect(host.textContent).not.toContain(tx('tenantsList.none'));
    // The figures stand without the list, as the list without them.
    expect(value(host, 'bad')).toBe('2');
    staff.answers['tenants.list'] = list;
    await click(button(host, tx('pageParts.retry')));
    expect(host.querySelectorAll('tr[data-tenant]')).toHaveLength(ROWS.length);
    expect(host.querySelector('tbody [role="alert"]')).toBeNull();
    expect(document.activeElement?.contains(host.querySelector('tbody'))).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('says that the role may not see the list, without a way to ask again', async () => {
    const { host } = await open('/tenants', ['fleet.read'], {
      'tenants.list': refusal('FORBIDDEN'),
    });
    expect(host.querySelector('tbody [role="alert"]')?.textContent).toBe(
      tx('pageParts.notAllowed'),
    );
    expect(host.textContent).not.toContain(tx('pageParts.retry'));
    expect(host.textContent).not.toContain(count(0));
  });
});
