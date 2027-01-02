// `/alerts` (track TUI19, QU19.1): the page by its address, against the faked staff API: the list
// with its filters, the alert of a mail's link, who acknowledged, the isolation check, the states
// of QU19.13 and what each permission allows; and an alert about a payment, closed with a note (QU19.22).
import { readFileSync } from 'node:fs';
import {
  ALERT_NOTE_MAX,
  ALERT_NOTE_MIN,
  type AlertEntry,
  type FleetOverview,
  type IsolationCheckEntry,
} from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { careNav } from '../src/views/care/nav';
import {
  type Answers,
  accessProblems,
  after,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  endCase,
  field,
  gate,
  i18n,
  loadStaff,
  press,
  refusal,
  refusalAt,
  renderStaff,
  settle,
  staffApi,
  tabTo,
  tx,
  type,
  until,
} from './care-support';

vi.mock('@orpc/client', async () => (await import('./care-support')).orpcMock);

let page: Awaited<ReturnType<typeof renderStaff>> | null = null;

// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff('/alerts');

afterEach(async () => {
  vi.useRealTimers();
  await endCase();
  page = null;
});

const OWNER = [
  'tenants.read',
  'fleet.read',
  'alerts.manage',
  'staff.manage',
  'jobs.read',
  'credits.read',
  'upgrades.run',
];
/** What `packages/api-contract-admin/src/roles.ts` gives support, as far as this page asks. */
const SUPPORT = ['tenants.read', 'fleet.read', 'alerts.manage', 'jobs.read'];

const alertOf = (id: string, more: Partial<AlertEntry> = {}): AlertEntry => ({
  id,
  key: `jobs_failing:${id}`,
  rule: 'jobs_failing',
  severity: 'warning',
  code: 'jobs_failing',
  subjectKind: 'platform',
  subjectId: null,
  params: { open: 21 },
  firstSeenAt: '2026-12-20T08:00:00.000Z',
  lastSeenAt: '2026-12-23T09:30:00.000Z',
  resolvedAt: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  notifiedAt: null,
  title: `Title ${id}`,
  body: `Body ${id}`,
  ...more,
});
const aboutCustomer = (id: string, tenantId: string, more: Partial<AlertEntry> = {}) =>
  alertOf(id, {
    rule: 'tenant_bad',
    code: 'tenant_bad',
    subjectKind: 'tenant',
    subjectId: tenantId,
    params: { tenantId },
    ...more,
  });
const checkOf = (id: string, more: Partial<IsolationCheckEntry> = {}): IsolationCheckEntry => ({
  id,
  checkedAt: '2026-12-23T10:00:00.000Z',
  ok: true,
  durationMs: 1234,
  databases: [
    { id: 'main', relations: 90, defects: [] },
    { id: 'second', relations: 90, defects: [] },
  ],
  ...more,
});

type ListInput = { state?: string; severity?: string; cursor?: string; limit?: number };

/** `alerts.list` over these alerts, by state, severity and cursor, as the server answers. */
const listOf =
  (all: AlertEntry[]) =>
  ({ state = 'open', severity, cursor, limit = 50 }: ListInput) => {
    const fits = all.filter(
      (alert) =>
        (state === 'all' || (state === 'open') === (alert.resolvedAt === null)) &&
        (!severity || alert.severity === severity),
    );
    const from = Number(cursor ?? 0);
    const next = from + limit;
    return {
      items: fits.slice(from, next),
      nextCursor: next < fits.length ? String(next) : null,
    };
  };

const NONE = { items: [], nextCursor: null };
const NO_TENANTS = { tenants: [], total: 0, nextCursor: null };

/** The page by its address, once its chunk has loaded and its first answers are drawn. */
async function visit(address: string) {
  page = await renderStaff(address);
  await until(() => {
    if (!document.querySelector('[data-care-page="care-page:alerts"]')) throw new Error('no page');
  });
  await settle();
  return page;
}

async function open(
  address: string,
  alerts: AlertEntry[],
  answers: Answers = {},
  permissions = OWNER,
) {
  const staff = staffApi(
    {
      'alerts.list': listOf(alerts),
      'isolation.checks': NONE,
      'tenants.list': NO_TENANTS,
      'staffUsers.list': { users: [] },
      ...answers,
    },
    permissions,
  );
  const { host, router } = await visit(address);
  return { staff, host, router };
}

const row = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-alert="${id}"]`);
  if (!found) throw new Error(`alert ${id} is not drawn`);
  return found;
};
const drawn = () =>
  [...document.querySelectorAll<HTMLElement>('[data-alert]')].map((el) => el.dataset.alert);
const toggle = (id: string) => row(id).querySelector('button[aria-expanded]') as HTMLButtonElement;
const isOpen = (id: string) => toggle(id).getAttribute('aria-expanded') === 'true';
const hrefs = (root: ParentNode) =>
  [...root.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
const toastText = () => document.querySelector('[data-slot="toast"]')?.textContent;
const listCalls = (staff: ReturnType<typeof staffApi>, limit: number) =>
  (staff.inputs('alerts.list') as ListInput[]).filter((input) => input.limit === limit);

const pick = (group: string, name: string) => {
  const set = [...document.querySelectorAll('fieldset')].find(
    (el) => el.querySelector('legend')?.textContent === group,
  );
  return button(set as HTMLElement, name);
};

const tab = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (el) => el.textContent === name,
  );
  if (!found) throw new Error(`no tab ${name}`);
  return found;
};
const selected = () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent;

describe('the list of alerts', () => {
  const all = [
    alertOf('a1', { severity: 'critical' }),
    alertOf('a2'),
    alertOf('a3', { severity: 'info', resolvedAt: '2026-12-22T10:00:00.000Z' }),
  ];

  it('shows the open alerts first, each with its severity in words, its subject and its times', async () => {
    const { staff } = await open('/alerts', all);
    expect(drawn()).toEqual(['a1', 'a2']);
    expect(staff.inputs('alerts.list')).toEqual([{ state: 'open', limit: 50 }]);
    const text = row('a1').textContent;
    for (const words of [
      tx('alerts.severity.critical'),
      'Title a1',
      tx('alerts.about.platform'),
      tx('alerts.nobody'),
      tx('alerts.lastSeen', { time: 'Dec 23, 2026, 9:30:00 AM' }),
      tx('alerts.firstSeen', { time: 'Dec 20, 2026, 8:00:00 AM' }),
    ]) {
      expect(text).toContain(words);
    }
    // Closed: the server's text comes with the opening.
    expect(text).not.toContain('Body a1');
  });

  it('filters by state and severity, and keeps the choice in the address', async () => {
    const { staff, router } = await open('/alerts', all);
    expect(selected()).toBe('Open');
    await click(tab('Closed'));
    expect(selected()).toBe('Closed');
    expect(drawn()).toEqual(['a3']);
    expect(row('a3').textContent).toContain(
      tx('alerts.resolvedAt', { time: 'Dec 22, 2026, 10:00:00 AM' }),
    );
    expect(router.state.location.search).toEqual({ state: 'resolved' });

    await click(tab(tx('alerts.state.all')));
    expect(drawn()).toEqual(['a1', 'a2', 'a3']);
    await click(pick(tx('alerts.filter.severity'), tx('alerts.severity.info')));
    expect(drawn()).toEqual(['a3']);
    expect(router.state.location.search).toEqual({ state: 'all', severity: 'info' });
    expect(staff.inputs('alerts.list').at(-1)).toEqual({
      state: 'all',
      severity: 'info',
      limit: 50,
    });
    const chosen = pick(tx('alerts.filter.severity'), tx('alerts.severity.info'));
    expect(chosen.getAttribute('aria-pressed')).toBe('true');
  });

  it('opens the tab of the address, and changes it from the keyboard with the focus on the tab', async () => {
    const { staff, router } = await open('/alerts?state=resolved', all);
    expect(selected()).toBe('Closed');
    expect(drawn()).toEqual(['a3']);
    expect(staff.inputs('alerts.list')).toEqual([{ state: 'resolved', limit: 50 }]);
    expect(row('a3').querySelector('[data-slot="closed-by"]')?.textContent).toBe(
      tx('alerts.closedBy.system'),
    );
    await tabTo(tab('Closed'));
    await press('ArrowLeft');
    expect(selected()).toBe('Open');
    expect(document.activeElement).toBe(tab('Open'));
    expect(router.state.location.search).toEqual({});
    expect(drawn()).toEqual(['a1', 'a2']);
    expect(document.querySelectorAll('[data-slot="closed-by"]')).toHaveLength(0);
  });

  it('reads the filters from the address, and takes an unknown value for none', async () => {
    const { staff } = await open('/alerts?state=all&severity=critical', all);
    expect(drawn()).toEqual(['a1']);
    await page?.unmount();
    staff.answers['alerts.list'] = listOf(all);
    await visit('/alerts?state=closed&severity=loud');
    expect(drawn()).toEqual(['a1', 'a2']);
  });

  it('adds the next page with "Load more", and says when that fails', async () => {
    const many = Array.from({ length: 60 }, (_, i) => alertOf(`m${i}`));
    const { staff, host } = await open('/alerts', many);
    expect(drawn()).toHaveLength(50);
    staff.answers['alerts.list'] = refusal('INTERNAL_SERVER_ERROR');
    await click(button(host, tx('alerts.more')));
    expect(host.textContent).toContain(tx('alerts.moreFailed'));
    expect(drawn()).toHaveLength(50);
    staff.answers['alerts.list'] = listOf(many);
    await click(button(host, tx('alerts.more')));
    expect(drawn()).toHaveLength(60);
    expect(staff.inputs('alerts.list').at(-1)).toEqual({ state: 'open', limit: 50, cursor: '50' });
    expect(buttonsIn(host, tx('alerts.more'))).toHaveLength(0);
    expect(host.textContent).not.toContain(tx('alerts.moreFailed'));
  });

  it('opens an alert to the text of the server and closes it again, from the keyboard', async () => {
    const { router } = await open('/alerts', all);
    await tabTo(toggle('a2'));
    await press('Enter');
    expect(isOpen('a2')).toBe(true);
    expect(row('a2').textContent).toContain('Body a2');
    expect(router.state.location.search).toEqual({ id: 'a2' });
    expect(document.activeElement).toBe(toggle('a2'));
    await press('Enter');
    expect(isOpen('a2')).toBe(false);
    expect(router.state.location.search).toEqual({});
  });

  it('leaves the focus at the alert that is opened while another one is open', async () => {
    await open('/alerts', all);
    await click(toggle('a1'));
    expect(isOpen('a1')).toBe(true);
    await click(toggle('a2'));
    expect([isOpen('a1'), isOpen('a2')]).toEqual([false, true]);
    expect(document.activeElement).toBe(toggle('a2'));
  });

  it('is read again every 60 s, but not while the window is hidden', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { staff } = await open('/alerts', all);
    expect(staff.count('alerts.list')).toBe(1);
    const pass = async (ms: number) => {
      await act(async () => vi.advanceTimersByTime(ms));
      await settle();
    };
    await pass(59_000);
    expect(staff.count('alerts.list')).toBe(1);
    staff.answers['alerts.list'] = listOf([alertOf('new'), ...all]);
    await pass(1_000);
    expect(staff.count('alerts.list')).toBe(2);
    expect(drawn()).toEqual(['new', 'a1', 'a2']);

    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      await pass(180_000);
      expect(staff.count('alerts.list')).toBe(2);
    } finally {
      hidden.mockRestore();
    }
  });

  it('keeps the last answer when it cannot be read again, and says so', async () => {
    const { staff, host } = await open('/alerts', all);
    staff.answers['alerts.list'] = refusal('INTERNAL_SERVER_ERROR');
    await act(async () => {
      await page?.client.invalidateQueries({ queryKey: ['alerts'] });
    });
    await settle();
    expect(drawn()).toEqual(['a1', 'a2']);
    const stale = host.querySelector('[data-slot="stale"]') as HTMLElement;
    expect(stale.getAttribute('role')).toBe('alert');
    // Said once: the shared part does not say it beside it.
    expect(host.querySelector('[data-slot="refresh-failed"]')).toBeNull();
    staff.answers['alerts.list'] = listOf(all);
    await click(button(stale, tx('pageParts.retry')));
    expect(host.querySelector('[data-slot="stale"]')).toBeNull();
  });
});

describe('the alert of a link', () => {
  const filler = (count: number, more: Partial<AlertEntry> = {}) =>
    Array.from({ length: count }, (_, i) => alertOf(`f${i}`, more));

  it('opens an alert of the open list and gives it the focus, without another search', async () => {
    const { staff } = await open('/alerts?id=wanted', [...filler(3), alertOf('wanted')]);
    expect(isOpen('wanted')).toBe(true);
    expect(row('wanted').textContent).toContain('Body wanted');
    expect(document.activeElement).toBe(toggle('wanted'));
    expect(staff.count('alerts.list')).toBe(1);
    // Nothing is done by opening an address.
    expect(staff.count('alerts.acknowledge')).toBe(0);
  });

  it('finds an open alert on a later page and draws it first', async () => {
    const { staff } = await open('/alerts?id=wanted', [...filler(150), alertOf('wanted')]);
    expect(drawn()[0]).toBe('wanted');
    expect(drawn()).toHaveLength(51);
    expect(document.activeElement).toBe(toggle('wanted'));
    expect(listCalls(staff, 100)).toEqual([
      { state: 'open', limit: 100 },
      { state: 'open', limit: 100, cursor: '100' },
    ]);
  });

  it('finds a resolved alert among all, also when no alert is open', async () => {
    const { staff, host } = await open('/alerts?id=wanted', [
      alertOf('wanted', { resolvedAt: '2026-12-22T10:00:00.000Z' }),
    ]);
    expect(drawn()).toEqual(['wanted']);
    expect(row('wanted').textContent).toContain('Body wanted');
    expect(buttonsIn(host, tx('alerts.acknowledge'))).toHaveLength(0);
    expect(listCalls(staff, 100).map((input) => input.state)).toEqual(['open', 'all']);
  });

  it('says that it was not found after five pages of 100', async () => {
    const { staff, host } = await open('/alerts?id=wanted', [...filler(900), alertOf('wanted')]);
    expect(host.textContent).toContain(tx('alerts.linked.missing'));
    expect(listCalls(staff, 100)).toHaveLength(5);
    expect(drawn()).toHaveLength(50);
  });

  it('counts the pages of both searches together', async () => {
    const { staff, host } = await open('/alerts?id=wanted', [
      ...filler(120),
      ...filler(900, { resolvedAt: '2026-12-22T10:00:00.000Z' }),
    ]);
    expect(host.textContent).toContain(tx('alerts.linked.missing'));
    expect(listCalls(staff, 100).map((input) => input.state)).toEqual([
      'open',
      'open',
      'all',
      'all',
      'all',
    ]);
  });

  it('says that it looks, and offers to look again when that failed', async () => {
    const held = gate();
    const wanted = alertOf('wanted', { resolvedAt: '2026-12-22T10:00:00.000Z' });
    const { staff, host } = await open('/alerts?id=wanted', [wanted], {
      'alerts.list': (input: ListInput) =>
        input.limit === 100
          ? after(held, refusal('INTERNAL_SERVER_ERROR'))(input)
          : listOf([wanted])(input),
    });
    const said = () => host.querySelector('[data-slot="linked"]') as HTMLElement;
    expect(said().textContent).toBe(tx('alerts.linked.looking'));
    await held.open();
    expect(said().textContent).toContain(tx('alerts.linked.failed'));
    staff.answers['alerts.list'] = listOf([wanted]);
    await click(button(said(), tx('pageParts.retry')));
    expect(drawn()).toEqual(['wanted']);
    expect(said().textContent).toBe('');
  });

  it('keeps an open alert on screen that leaves the list because it was resolved', async () => {
    const { staff } = await open('/alerts?id=wanted', [alertOf('wanted'), alertOf('other')]);
    staff.answers['alerts.list'] = listOf([
      alertOf('other'),
      alertOf('wanted', { resolvedAt: '2026-12-23T11:00:00.000Z' }),
    ]);
    await act(async () => {
      await page?.client.invalidateQueries({ queryKey: ['alerts'] });
    });
    await settle();
    expect(drawn()).toEqual(['wanted', 'other']);
    expect(isOpen('wanted')).toBe(true);
    expect(row('wanted').textContent).toContain(
      tx('alerts.resolvedAt', { time: 'Dec 23, 2026, 11:00:00 AM' }),
    );
    expect(document.activeElement).toBe(toggle('wanted'));
  });
});

describe('an alert of a rule this page does not know', () => {
  const later = (more: Partial<AlertEntry> = {}) =>
    alertOf('n1', {
      rule: 'later_rule',
      code: 'later_code',
      params: { state: 'brand_new', invoiceId: 'none', open: 3 },
      ...more,
    });
  const details = () => {
    const part = row('n1').querySelector('[data-slot="alert-details"]');
    return part && [...part.querySelectorAll('dt, dd')].map((el) => el.textContent);
  };

  it.each([
    ['open', '/alerts?id=n1', {}],
    ['closed', '/alerts?state=resolved&id=n1', { resolvedAt: '2026-12-22T10:00:00.000Z' }],
  ])(
    'is shown with the text of the server, its code and what came with it: %s',
    async (_, address, more) => {
      await open(address, [alertOf('a1', more), later(more)]);
      expect(drawn()).toEqual(['a1', 'n1']);
      expect(toggle('n1').textContent).toContain('Title n1');
      expect(row('n1').textContent).toContain('Body n1');
      expect(details()).toEqual([
        tx('alerts.details.code'),
        'later_code',
        'state',
        'brand_new',
        'invoiceId',
        'none',
        'open',
        '3',
      ]);
      expect(hrefs(row('n1'))).toEqual([]);
    },
  );

  it('leads to its customer, but nowhere when the server knew none', async () => {
    const about = (subjectId: string) => later({ subjectKind: 'tenant', subjectId });
    await open('/alerts?id=n1', [about('t9')], { 'tenants.get': { id: 't9', name: 'Initech' } });
    expect(hrefs(row('n1'))).toEqual(['/tenants/t9?tab=health']);
    await page?.unmount();
    await open('/alerts?id=n1', [about('none')]);
    expect(hrefs(row('n1'))).toEqual([]);
  });

  it('is not said of a rule the page knows', async () => {
    await open('/alerts?id=a1', [alertOf('a1')]);
    expect(row('a1').querySelector('[data-slot="alert-details"]')).toBeNull();
  });
});

describe('the name of a customer', () => {
  const globex = { id: 't1', name: 'Globex Holdings' };

  it('is known from the one list of customers in trouble', async () => {
    const { staff } = await open(
      '/alerts?id=c1',
      [aboutCustomer('c1', 't1'), aboutCustomer('c2', 't1')],
      { 'tenants.list': { tenants: [globex], total: 1, nextCursor: null } },
    );
    expect(staff.inputs('tenants.list')).toEqual([{ health: 'bad', limit: 100 }]);
    expect(staff.count('tenants.get')).toBe(0);
    expect(row('c2').textContent).toContain('Globex Holdings');
    const link = row('c1').querySelector('a') as HTMLAnchorElement;
    expect(link.textContent).toBe(tx('alerts.place.customer.named', { name: 'Globex Holdings' }));
    expect(link.getAttribute('href')).toBe('/tenants/t1?tab=health');
  });

  it('is asked for when the alert of a customer who is no longer in trouble is opened', async () => {
    const resolved = { resolvedAt: '2026-12-22T10:00:00.000Z' };
    const { staff } = await open(
      '/alerts?state=resolved',
      [aboutCustomer('c1', 't1', resolved), aboutCustomer('c2', 't2', resolved)],
      {
        'tenants.get': ({ tenantId }: { tenantId: string }) => ({
          id: tenantId,
          name: `Name of ${tenantId}`,
        }),
      },
    );
    expect(staff.count('tenants.get')).toBe(0);
    expect(row('c1').textContent).toContain(tx('alerts.about.tenant'));
    await click(toggle('c1'));
    expect(staff.inputs('tenants.get')).toEqual([{ tenantId: 't1' }]);
    expect(row('c1').textContent).toContain('Name of t1');
    // A name that was read once stays, and is not read again.
    await click(toggle('c2'));
    expect(row('c1').textContent).toContain('Name of t1');
    expect(staff.inputs('tenants.get')).toEqual([{ tenantId: 't1' }, { tenantId: 't2' }]);
  });

  it('is never a bare id: without a name the link says "Open the customer"', async () => {
    await open('/alerts?id=c1', [aboutCustomer('c1', 't1')], {
      'tenants.list': refusal('INTERNAL_SERVER_ERROR'),
      'tenants.get': refusal('NOT_FOUND'),
    });
    expect(row('c1').querySelector('a')?.textContent).toBe(tx('alerts.place.customer.link'));
    expect(row('c1').textContent).not.toContain('t1');
  });

  it('is not asked for without an alert about a customer', async () => {
    const { staff } = await open('/alerts', [alertOf('a1')]);
    expect(staff.count('tenants.list')).toBe(0);
  });

  it('is not asked for without tenants.read, and a sentence stands for the link', async () => {
    const { staff } = await open('/alerts?id=c1', [aboutCustomer('c1', 't1')], {}, ['fleet.read']);
    expect(isOpen('c1')).toBe(true);
    expect(staff.count('tenants.list') + staff.count('tenants.get')).toBe(0);
    expect(hrefs(row('c1'))).toEqual([]);
    expect(row('c1').querySelector('[data-slot="place"]')?.textContent).toBe(
      tx('alerts.place.customer.who', { permission: tx('permissions.tenants.read.label') }),
    );
  });
});

describe('the place that settles an alert', () => {
  const places: [string, Partial<AlertEntry>, string, string, string][] = [
    [
      'a worker that stopped',
      { rule: 'worker_down', subjectKind: 'database', subjectId: 'main' },
      '/operations',
      'operations',
      'jobs.read',
    ],
    ['failing jobs', {}, '/operations', 'operations', 'jobs.read'],
    [
      'credits that wait',
      { rule: 'credits_pending', params: { month: '2026-11' } },
      '/credits/2026-11',
      'credits',
      'credits.read',
    ],
    [
      'a stopped upgrade in waves',
      { rule: 'rollout_paused', subjectKind: 'rollout', subjectId: 'r1' },
      '/upgrades/waves/r1',
      'waves',
      'upgrades.run',
    ],
  ];

  it.each(places)('of %s is one link', async (_, more, href) => {
    await open('/alerts?id=p1', [alertOf('p1', more)]);
    expect(hrefs(row('p1'))).toEqual([href]);
  });

  it.each(places)(
    'of %s is a sentence for a reader who may not go there',
    async (_, more, __, kind, permission) => {
      await open('/alerts?id=p1', [alertOf('p1', more)], {}, ['tenants.read', 'fleet.read']);
      expect(hrefs(row('p1'))).toEqual([]);
      expect(row('p1').textContent).toContain(
        tx(`alerts.place.${kind}.who`, { permission: tx(`permissions.${permission}.label`) }),
      );
    },
  );

  it('gives support no link to the waves', async () => {
    const { host } = await open(
      '/alerts?id=p1',
      [alertOf('p1', { rule: 'rollout_paused', subjectKind: 'rollout', subjectId: 'r1' })],
      {},
      SUPPORT,
    );
    expect(hrefs(host).filter((href) => href?.includes('/waves'))).toEqual([]);
  });

  it('of an isolation defect is the list of checks on this page', async () => {
    const { host } = await open('/alerts?id=p1', [
      alertOf('p1', { rule: 'isolation_defect', subjectKind: 'database', subjectId: 'main' }),
    ]);
    const [href] = hrefs(row('p1'));
    expect(host.querySelector(href as string)?.textContent).toContain(tx('alerts.check.title'));
    expect(row('p1').textContent).toContain(tx('alerts.about.database', { id: 'main' }));
  });

  const priceDiffers = alertOf('p1', {
    rule: 'billing_price_differs',
    code: 'billing_price_differs',
    params: { planKey: 'gold', reason: 'archived' },
    resolvable: true,
  });

  it('of a price that differs is the plan, with the reason in words', async () => {
    await open('/alerts?id=p1', [priceDiffers]);
    expect(hrefs(row('p1'))).toEqual(['/plans/gold']);
    const text = row('p1').textContent;
    expect(text).toContain(tx('alerts.about.plan', { plan: 'gold' }));
    expect(text).toContain(
      tx('alerts.billing.billing_price_differs.cause.archived', { plan: 'gold' }),
    );
    expect(text).toContain(tx('alerts.billing.billing_price_differs.next.archived'));
    expect(text).toContain(tx('alerts.place.plan.link'));
    // The page's own words, not the server's, and nothing about a subscription to cancel.
    expect(text).not.toContain('Body p1');
    expect(row('p1').querySelector('[data-slot="alert-details"]')).toBeNull();
    await click(button(row('p1'), tx('alerts.close.button')));
    expect(dialog().textContent).not.toMatch(/subscription/i);
  });

  it('of a price that differs is a sentence without the permission to see plans', async () => {
    await open('/alerts?id=p1', [priceDiffers], {}, ['fleet.read']);
    expect(hrefs(row('p1'))).toEqual([]);
    expect(row('p1').textContent).toContain(
      tx('alerts.place.plan.who', { permission: tx('permissions.tenants.read.label') }),
    );
  });

  it('is left out for a rule this page does not know', async () => {
    await open('/alerts?id=p1', [
      alertOf('p1', { rule: 'later_rule', subjectKind: 'operation', subjectId: 'o1' }),
    ]);
    expect(hrefs(row('p1'))).toEqual([]);
    expect(row('p1').textContent).toContain('Body p1');
  });

  it('opens in the app, without a new load of the page', async () => {
    const { router } = await open('/alerts?id=p1', [
      alertOf('p1', { rule: 'rollout_paused', subjectKind: 'rollout', subjectId: 'r1' }),
    ]);
    await click(row('p1').querySelector('a') as HTMLAnchorElement);
    expect(router.state.location.pathname).toBe('/upgrades/waves/r1');
  });
});

describe('acknowledging', () => {
  const taken = (by: string) => ({
    acknowledgedAt: '2026-12-23T12:00:00.000Z',
    acknowledgedBy: by,
  });
  const by = (who: string) =>
    tx('alerts.acknowledgedBy', { who, time: 'Dec 23, 2026, 12:00:00 PM' });

  it('takes the alert on without a second question, and shows "you"', async () => {
    const { staff, host } = await open('/alerts?id=a1', [alertOf('a1')]);
    staff.answers['alerts.acknowledge'] = () => {
      staff.answers['alerts.list'] = listOf([alertOf('a1', taken('staff-1'))]);
      return alertOf('a1', taken('staff-1'));
    };
    await click(button(row('a1'), tx('alerts.acknowledge')));
    expect(dialogs()).toBe(0);
    expect(staff.inputs('alerts.acknowledge')).toEqual([{ id: 'a1' }]);
    expect(row('a1').textContent).toContain(by(tx('alerts.who.you')));
    expect(toastText()).toBe(tx('alerts.acknowledged'));
    expect(buttonsIn(host, tx('alerts.acknowledge'))).toHaveLength(0);
    // The button is gone; the focus is still at the alert.
    expect(document.activeElement).toBe(toggle('a1'));
    // Nobody else is named, so the staff list is not needed.
    expect(staff.count('staffUsers.list')).toBe(0);
  });

  it('sends one call for two clicks in one turn', async () => {
    const { staff } = await open('/alerts?id=a1', [alertOf('a1')], {
      'alerts.acknowledge': alertOf('a1', taken('staff-1')),
    });
    const act1 = button(row('a1'), tx('alerts.acknowledge'));
    await act(async () => {
      act1.click();
      act1.click();
    });
    await settle();
    expect(staff.count('alerts.acknowledge')).toBe(1);
  });

  it('is not acknowledged, and no check is run, as somebody else who signed in since', async () => {
    const { staff } = await open('/alerts?id=a1', [alertOf('a1')], {
      'alerts.acknowledge': alertOf('a1', taken('staff-9')),
      'isolation.run': checkOf('k1'),
    });
    const me = staff.answers['staff.me'];
    staff.somebodyElse();
    await click(button(row('a1'), tx('alerts.acknowledge')));
    await settle(20);
    expect(staff.count('alerts.acknowledge')).toBe(0);
    // The page is Eve's now, and the first one signs in again.
    await click(button(document, tx('alerts.check.run')));
    staff.answers['staff.me'] = me;
    await click(button(dialog(), tx('alerts.check.askConfirm')));
    await until(() => expect(dialogs()).toBe(0));
    await settle(20);
    expect(staff.count('isolation.run')).toBe(0);
  });

  it('sends no second call while the list is read again after the first', async () => {
    const { staff } = await open('/alerts?id=a1', [alertOf('a1')], {
      'alerts.acknowledge': alertOf('a1', taken('staff-1')),
    });
    const held = gate();
    staff.answers['alerts.list'] = after(held, listOf([alertOf('a1', taken('staff-1'))]));
    await click(button(row('a1'), tx('alerts.acknowledge')));
    expect(staff.count('alerts.acknowledge')).toBe(1);
    // The row still shows the old answer, and its button.
    await click(button(row('a1'), tx('alerts.acknowledge')));
    expect(staff.count('alerts.acknowledge')).toBe(1);
    await held.open();
    expect(row('a1').textContent).toContain(by(tx('alerts.who.you')));
  });

  it('names a colleague for a reader with staff.manage', async () => {
    const { staff } = await open('/alerts', [alertOf('a1', taken('staff-2'))], {
      'staffUsers.list': { users: [{ staffId: 'staff-2', name: 'Bob Helper' }] },
    });
    expect(row('a1').textContent).toContain(by('Bob Helper'));
    expect(staff.count('staffUsers.list')).toBe(1);
  });

  it('says "a colleague" to everybody else', async () => {
    const { staff } = await open('/alerts', [alertOf('a1', taken('staff-2'))], {}, SUPPORT);
    expect(row('a1').textContent).toContain(by(tx('alerts.who.colleague')));
    expect(staff.count('staffUsers.list')).toBe(0);
  });

  it('says that the alert was resolved in the meantime and reads the list again', async () => {
    const { staff } = await open('/alerts?id=a1', [alertOf('a1'), alertOf('a2')]);
    staff.answers['alerts.acknowledge'] = () => {
      staff.answers['alerts.list'] = listOf([
        alertOf('a2'),
        alertOf('a1', { resolvedAt: '2026-12-23T11:00:00.000Z' }),
      ]);
      return refusal('CONFLICT', { reason: 'alert_resolved' });
    };
    await click(button(row('a1'), tx('alerts.acknowledge')));
    expect(toastText()).toBe(tx('alerts.issue.alert_resolved'));
    expect(listCalls(staff, 50)).toHaveLength(2);
    expect(row('a1').textContent).toContain(
      tx('alerts.resolvedAt', { time: 'Dec 23, 2026, 11:00:00 AM' }),
    );
    expect(buttonsIn(row('a1'), tx('alerts.acknowledge'))).toHaveLength(0);
    expect(document.activeElement).toBe(toggle('a1'));
  });

  it('says so when the call fails, and can be tried again', async () => {
    const { staff } = await open('/alerts?id=a1', [alertOf('a1')], {
      'alerts.acknowledge': refusal('INTERNAL_SERVER_ERROR'),
    });
    await click(button(row('a1'), tx('alerts.acknowledge')));
    expect(toastText()).toBe(tx('alerts.issue.unknown'));
    await click(button(row('a1'), tx('alerts.acknowledge')));
    expect(staff.count('alerts.acknowledge')).toBe(2);
  });
});

describe('closing with a note', () => {
  const paid = (id = 'p1', more: Partial<AlertEntry> = {}) =>
    aboutCustomer(id, 't1', {
      rule: 'billing_unattached',
      code: 'billing_unattached',
      severity: 'critical',
      params: {
        tenantId: 't1',
        subscriptionId: `sub_${id}`,
        invoiceId: 'in_7',
        reason: 'workspace_closed',
      },
      resolvable: true,
      ...more,
    });
  const DONE = '2026-12-23T12:00:00.000Z';
  /** As `alerts.resolve` answers it: closed, without who and the note. */
  const closed = (alert: AlertEntry): AlertEntry => ({
    ...alert,
    resolvedAt: DONE,
    resolvable: false,
    params: { ...alert.params, resolvedBy: 'staff' },
  });
  const by = (staffId: string, name: string | null, note: string) => ({
    closedBy: { staffId, name, note },
  });
  const figures = (critical: number): FleetOverview => ({
    states: { ok: 1, watch: 0, bad: 0, unknown: 0 },
    oldestRefresh: null,
    openAlerts: { critical, warning: 0, info: 0 },
    lastIsolationCheck: null,
  });
  const GLOBEX = {
    tenants: [{ id: 't1', name: 'Globex Holdings' }],
    total: 1,
    nextCursor: null,
  };
  const visitPaid = (answers: Answers = {}, alerts = [paid()], permissions = OWNER) =>
    open(
      '/alerts?id=p1',
      alerts,
      { 'fleet.overview': figures(1), 'tenants.list': GLOBEX, ...answers },
      permissions,
    );
  const ask = (id = 'p1') => click(button(row(id), tx('alerts.close.button')));
  const note = () => field(dialog(), tx('alerts.close.note'));
  const send = () => button(dialog(), tx('alerts.close.confirm'));
  const problem = () => dialog().querySelector('p.text-sm[role="alert"]')?.textContent;
  const slot = (root: ParentNode, name: string) =>
    root.querySelector(`[data-slot="${name}"]`)?.textContent;
  const label = () =>
    document.querySelector('[data-slot="sidebar"] a[href="/alerts"]')?.textContent;
  /** The next answer of `alerts.resolve`; the list and the count are the new ones from then on. */
  const answers = (
    staff: ReturnType<typeof staffApi>,
    answer: unknown,
    list: AlertEntry[],
    count = 0,
  ) => {
    staff.answers['alerts.resolve'] = () => {
      staff.answers['alerts.list'] = listOf(list);
      staff.answers['fleet.overview'] = figures(count);
      return answer;
    };
  };

  it('asks first: what must be true in Stripe, that nothing tells you later, what to write', async () => {
    const { staff } = await visitPaid();
    await ask();
    expect(dialog().textContent).toContain('Title p1 (Globex Holdings)');
    expect(slot(dialog(), 'close-look')).toBe(tx('alerts.close.look', { subscription: 'sub_p1' }));
    expect(slot(dialog(), 'close-look')).toMatch(/sub_p1 must say “Canceled”/);
    expect(slot(dialog(), 'close-later')).toMatch(/charged again next month raises no new alert/);
    // Read out with the opening, because the focus goes to the field below it.
    const described = document.getElementById(dialog().getAttribute('aria-describedby') ?? '');
    expect(described?.querySelector('[data-slot="close-look"]')).not.toBeNull();
    expect(document.activeElement).toBe(note());
    const hint = (note().getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ');
    expect(hint).toContain(tx('alerts.close.hint'));
    expect(hint).toMatch(/invoice number of Stripe.*No name, e-mail address or card number/);
    expect(hint).toContain(tx('care.reasonHelp', { min: ALERT_NOTE_MIN, max: ALERT_NOTE_MAX }));
    expect(accessProblems(dialog())).toEqual([]);

    // Sent without touching anything: nothing is sent, and "Keep it open" changes nothing either.
    expect(send().disabled).toBe(true);
    await click(send());
    await click(button(dialog(), tx('alerts.close.keep')));
    expect(dialogs()).toBe(0);
    expect(staff.count('alerts.resolve')).toBe(0);
    expect(document.activeElement).toBe(button(row('p1'), tx('alerts.close.button')));
  });

  it.each([
    [
      'a second subscription names the extra one',
      {
        rule: 'billing_duplicate',
        params: { duplicateSubscriptionId: 'sub_x', state: 'cancelled' },
      },
      () => tx('alerts.close.look', { subscription: 'sub_x' }),
    ],
    [
      'a payment that may be for something else may go on',
      {
        rule: 'billing_unmatched',
        params: { subscriptionId: 'sub_y', signupId: 's1', reason: 'other_reference' },
      },
      () => `${tx('alerts.close.look', { subscription: 'sub_y' })} ${tx('alerts.close.mayStay')}`,
    ],
    [
      'a payment of a deleted workspace may not',
      {
        rule: 'billing_unmatched',
        params: { subscriptionId: 'sub_y', signupId: 'none', reason: 'other_reference' },
      },
      () => tx('alerts.close.look', { subscription: 'sub_y' }),
    ],
    [
      'an unknown subscription is not called "none"',
      { rule: 'billing_unattached', params: { subscriptionId: 'none', reason: 'other_customer' } },
      () => tx('alerts.close.lookUnknown'),
    ],
    ['no payment names no subscription', { rule: 'later_rule', params: {} }, () => undefined],
  ])('the question of %s', async (_, more, words) => {
    await visitPaid({}, [paid('p1', { ...more, code: more.rule })]);
    await ask();
    expect(slot(dialog(), 'close-look')).toBe(words());
    expect(dialog().textContent).not.toMatch(/\bnone\b/);
    expect(dialog().textContent?.includes(tx('alerts.close.settled'))).toBe(words() === undefined);
  });

  it('sends the note, says it, and shows from a new read who closed it and why', async () => {
    const { staff } = await visitPaid({}, [paid(), alertOf('a2')]);
    expect(label()).toBe('Alerts, 1 open');
    const text = 'Refunded in_7 on 23 December.\nPayer told.';
    answers(staff, closed(paid()), [
      { ...closed(paid()), ...by('staff-1', 'Ada Staff', text) },
      alertOf('a2'),
    ]);
    await ask();
    await type(note(), `  ${text} \n`);
    await click(send());
    await until(() => expect(slot(row('p1'), 'closed-by')).toBe('By you'));
    expect(staff.inputs('alerts.resolve')).toEqual([{ id: 'p1', note: text }]);
    expect(dialogs()).toBe(0);
    expect(toastText()).toBe(tx('alerts.close.done'));
    // Still drawn, still open, in its new state; the focus is at the alert.
    expect(drawn()).toEqual(['p1', 'a2']);
    expect(isOpen('p1')).toBe(true);
    expect(slot(row('p1'), 'close-note')).toBe(`${tx('alerts.closedNote', { who: 'you' })}${text}`);
    expect(slot(row('p1'), 'closed-by-staff')).toBe(
      tx('alerts.closedInLog', { entry: 'alert:p1' }),
    );
    expect(buttonsIn(row('p1'), tx('alerts.close.button'))).toHaveLength(0);
    expect(buttonsIn(row('p1'), tx('alerts.acknowledge'))).toHaveLength(0);
    expect(document.activeElement).toBe(toggle('p1'));
    expect(label()).toBe('Alerts');
    expect(staff.count('fleet.overview')).toBe(2);
    // Nothing else is read for the name.
    expect(staff.count('staffUsers.list') + staff.count('audit.list')).toBe(0);
  });

  it('offers nothing at the old row until the list is read again, also when that fails', async () => {
    const { staff } = await visitPaid();
    const held = gate();
    staff.answers['alerts.resolve'] = () => {
      staff.answers['alerts.list'] = after(held, refusal('INTERNAL_SERVER_ERROR'));
      return closed(paid());
    };
    await ask();
    await type(note(), 'Refunded');
    await click(send());
    await until(() => expect(dialogs()).toBe(0));
    const buttons = () =>
      [tx('alerts.close.button'), tx('alerts.acknowledge')].flatMap((n) => buttonsIn(row('p1'), n));
    expect(buttons()).toEqual([]);
    await held.open();
    expect(buttons()).toEqual([]);
    expect(document.activeElement).toBe(toggle('p1'));
  });

  it('reads the payment alerts of the customer again on the health tab', async () => {
    const { staff } = await visitPaid();
    const key = ['alerts', 'tenant', 't1'];
    page?.client.setQueryData(key, { items: [paid()], nextCursor: null });
    answers(staff, closed(paid()), []);
    await ask();
    await type(note(), 'Refunded');
    await click(send());
    await until(() => expect(page?.client.getQueryState(key)?.isInvalidated).toBe(true));
  });

  it('takes a note within the bounds of the server alone, counted as it counts', async () => {
    const { staff } = await visitPaid();
    await ask();
    const short = tx('care.tooShort', { count: ALERT_NOTE_MIN });
    const long = tx('pageParts.issue.too_long');
    const x = (length: number) => 'x'.repeat(length);
    const cases: [string, string | undefined, boolean][] = [
      ['', undefined, false],
      [' \n\t ', undefined, false],
      [x(ALERT_NOTE_MIN - 1), short, false],
      [`   ${x(ALERT_NOTE_MIN - 1)}   `, short, false],
      [x(ALERT_NOTE_MIN), undefined, true],
      [x(ALERT_NOTE_MAX), undefined, true],
      [`  ${x(ALERT_NOTE_MAX)}\n`, undefined, true],
      [x(ALERT_NOTE_MAX + 1), long, false],
      // An emoji counts as two, as `length` does.
      [`${x(ALERT_NOTE_MAX - 2)}\u{1F600}`, undefined, true],
      [`${x(ALERT_NOTE_MAX - 1)}\u{1F600}`, long, false],
      ['one\ntwo', undefined, true],
    ];
    for (const [typed, said, taken] of cases) {
      await type(note(), typed);
      const what = `${JSON.stringify(typed.slice(0, 8))} (${typed.length})`;
      expect(refusalAt(note()), what).toBe(said);
      expect(send().disabled, what).toBe(!taken);
    }
    await type(note(), `\n ${x(ALERT_NOTE_MAX - 2)}\u{1F600} `);
    answers(staff, closed(paid()), []);
    await click(send());
    const [sent] = staff.inputs('alerts.resolve') as { note: string }[];
    expect(sent?.note).toBe(`${x(ALERT_NOTE_MAX - 2)}\u{1F600}`);
    expect(sent?.note).toHaveLength(ALERT_NOTE_MAX);
  });

  it('sends one call for two clicks in one turn', async () => {
    const { staff } = await visitPaid({ 'alerts.resolve': closed(paid()) });
    await ask();
    await type(note(), 'Refunded');
    const yes = send();
    await act(async () => {
      yes.click();
      yes.click();
    });
    await settle(20);
    expect(staff.count('alerts.resolve')).toBe(1);
  });

  it('keeps the question and the note while the list is read again, whatever that says', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { staff } = await visitPaid();
    const pass = async () => {
      const before = staff.count('alerts.list');
      await act(async () => vi.advanceTimersByTime(60_000));
      await settle(20);
      expect(staff.count('alerts.list')).toBeGreaterThan(before);
    };
    await ask();
    await type(note(), 'Refunded in_7');
    const area = note();
    await pass();
    // A colleague closed it, then the list cannot be read, then it may not be.
    staff.answers['alerts.list'] = listOf([{ ...closed(paid()), ...by('staff-2', 'Bob', 'Mine') }]);
    await pass();
    staff.answers['alerts.list'] = refusal('INTERNAL_SERVER_ERROR');
    await pass();
    expect(dialogs()).toBe(1);
    expect(note()).toBe(area);
    expect(note().value).toBe('Refunded in_7');
    expect(document.activeElement).toBe(area);
    expect(staff.count('alerts.resolve')).toBe(0);
    // Its button is gone meanwhile: the focus goes to the alert.
    await click(button(dialog(), tx('alerts.close.keep')));
    expect(document.activeElement).toBe(toggle('p1'));
  });

  it('starts each question empty, also the one of another alert', async () => {
    const { staff } = await visitPaid({}, [paid(), paid('p2')]);
    await ask();
    await type(note(), 'About the first one');
    await click(button(dialog(), tx('alerts.close.keep')));
    await ask();
    expect(note().value).toBe('');
    await type(note(), 'About the first one');
    await click(button(dialog(), tx('alerts.close.keep')));
    await click(toggle('p2'));
    await ask('p2');
    expect(note().value).toBe('');
    expect(slot(dialog(), 'close-look')).toContain('sub_p2');
    answers(staff, closed(paid('p2')), [paid()]);
    await type(note(), 'About the second one');
    await click(send());
    expect(staff.inputs('alerts.resolve')).toEqual([{ id: 'p2', note: 'About the second one' }]);
    // The next question starts anew, without anything of the last one.
    await until(() => expect(dialogs()).toBe(0));
    await click(toggle('p1'));
    await ask();
    expect(note().value).toBe('');
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  });

  const invalid = (...issues: [string, string][]) =>
    refusal('VALIDATION', { issues: issues.map(([path, code]) => ({ path, code })) });
  const limits = { min: ALERT_NOTE_MIN, max: ALERT_NOTE_MAX };

  it.each(['required', 'too_short', 'too_long'])(
    'says a note that the server refuses at the field, and can be sent again: %s',
    async (code) => {
      const { staff } = await visitPaid({ 'alerts.resolve': invalid(['note', code]) });
      await ask();
      await type(note(), 'Refunded');
      await click(send());
      const words = tx(`alerts.close.issue.note.${code}`, limits);
      expect(words).not.toMatch(/acknowledg|\{\{/);
      await until(() => expect(refusalAt(note())).toBe(words));
      expect(problem()).toBeUndefined();
      expect(note().value).toBe('Refunded');
      await type(note(), 'Refunded in_7');
      expect(refusalAt(note())).toBeUndefined();
      answers(staff, closed(paid()), []);
      await click(send());
      expect(staff.count('alerts.resolve')).toBe(2);
      await until(() => expect(dialogs()).toBe(0));
    },
  );

  it.each([
    ['no such number', invalid(['id', 'invalid_id']), 'invalid_id', false],
    ['no permission', refusal('FORBIDDEN'), 'forbidden', false],
    ['no such alert', refusal('NOT_FOUND'), 'not_found', true],
    ['closed', refusal('CONFLICT', { reason: 'already_resolved' }), 'already_resolved', true],
    ['not one to close', refusal('CONFLICT', { reason: 'not_allowed' }), 'not_allowed', true],
  ])('says for the whole question, and reads the list again: %s', async (_, answer, key, over) => {
    const { staff } = await visitPaid({ 'alerts.resolve': answer });
    await ask();
    await type(note(), 'Refunded');
    const before = [staff.count('alerts.list'), staff.count('fleet.overview')] as const;
    await click(send());
    const words = tx(`alerts.close.issue.${key}`);
    expect(words).not.toMatch(/acknowledg/);
    await until(() => expect(problem()).toBe(words));
    expect(refusalAt(note())).toBeUndefined();
    expect(note().value).toBe('Refunded');
    expect(staff.count('alerts.list')).toBeGreaterThan(before[0]);
    expect(staff.count('fleet.overview')).toBe(before[1] + 1);
    expect(toastText()).toBe('');
    expect(send().disabled).toBe(over);
    // Final: nothing more is sent, also after typing, and the focus is still in the question.
    await type(note(), 'Refunded again');
    expect(send().disabled).toBe(over);
    if (over) expect(document.activeElement).toBe(dialog());
    await click(button(dialog(), over ? i18n.t('common:close') : tx('alerts.close.keep')));
    expect(dialogs()).toBe(0);
    expect(staff.count('alerts.resolve')).toBe(1);
    // The next question starts without the old refusal.
    await ask();
    expect(problem()).toBeUndefined();
    await type(note(), 'Refunded');
    expect(send().disabled).toBe(false);
  });

  it('says both when the number and the note are refused', async () => {
    await visitPaid({ 'alerts.resolve': invalid(['id', 'invalid_id'], ['note', 'too_short']) });
    await ask();
    await type(note(), 'Refunded');
    await click(send());
    await until(() => expect(problem()).toBe(tx('alerts.close.issue.invalid_id')));
    expect(refusalAt(note())).toBe(tx('alerts.close.issue.note.too_short', limits));
  });

  it('shows the state that made the refusal once the question is left, with the focus there', async () => {
    const { staff } = await visitPaid();
    const theirs = { ...closed(paid()), ...by('staff-2', 'Bob Helper', 'Done by me') };
    answers(staff, refusal('CONFLICT', { reason: 'already_resolved' }), [theirs]);
    await ask();
    await type(note(), 'Refunded');
    await click(send());
    await until(() => expect(slot(row('p1'), 'closed-by')).toBe('By Bob Helper'));
    expect(label()).toBe('Alerts');
    await click(button(dialog(), i18n.t('common:close')));
    expect(document.activeElement).toBe(toggle('p1'));
  });

  it.each([
    ['a lost connection', new TypeError('Failed to fetch')],
    ['an error of the server', refusal('INTERNAL_SERVER_ERROR')],
  ])('does not know after %s whether it was closed: says so, and can send again', async (_, no) => {
    const { staff } = await visitPaid({ 'alerts.resolve': no });
    await ask();
    await type(note(), 'Refunded');
    await click(send());
    await until(() => expect(problem()).toBe(tx('alerts.close.unsure')));
    expect(problem()).toMatch(/not known whether the alert was closed/);
    await until(() => expect(staff.count('alerts.list')).toBe(2));
    expect(staff.count('fleet.overview')).toBe(2);
    expect(note().value).toBe('Refunded');
    answers(staff, closed(paid()), []);
    await click(send());
    expect(staff.inputs('alerts.resolve')).toEqual([
      { id: 'p1', note: 'Refunded' },
      { id: 'p1', note: 'Refunded' },
    ]);
    await until(() => expect(dialogs()).toBe(0));
  });

  it('is not closed as somebody else who signed in since, and keeps no note for them', async () => {
    const { staff } = await visitPaid({ 'alerts.resolve': closed(paid()) });
    await ask();
    await type(note(), 'Refunded');
    staff.somebodyElse();
    await click(send());
    await settle(20);
    expect(staff.count('alerts.resolve')).toBe(0);
    expect(document.querySelector('textarea')?.value ?? '').toBe('');
  });

  it('sends nothing while it cannot be read who is signed in, and can be tried again', async () => {
    const { staff } = await visitPaid();
    const me = staff.answers['staff.me'];
    await ask();
    await type(note(), 'Refunded');
    staff.answers['staff.me'] = refusal('INTERNAL_SERVER_ERROR');
    await click(send());
    await until(() => expect(problem()).toBe(tx('pageParts.issue.who_unread')));
    expect(staff.count('alerts.resolve')).toBe(0);
    staff.answers['staff.me'] = me;
    answers(staff, closed(paid()), []);
    await click(send());
    expect(staff.count('alerts.resolve')).toBe(1);
  });

  it('is offered to nobody without alerts.manage, and the one line names closing too', async () => {
    const { host } = await visitPaid({}, [paid()], ['tenants.read', 'fleet.read']);
    expect(isOpen('p1')).toBe(true);
    expect(buttonsIn(host, tx('alerts.close.button'))).toHaveLength(0);
    expect(slot(host, 'read-only')).toMatch(/Acknowledging or closing an alert/);
  });

  it.each([
    ['one that a person closes', paid(), 'alerts.close.acknowledged'],
    [
      'a payment that nobody can close',
      paid('p1', { resolvable: false }),
      'alerts.billing.acknowledged',
    ],
    ['any other alert', alertOf('p1', { resolvable: false }), 'alerts.acknowledged'],
  ])('says after "Acknowledge" how long it stays open: %s', async (_, alert, key) => {
    await visitPaid({ 'alerts.acknowledge': alert }, [alert]);
    await click(button(row('p1'), tx('alerts.acknowledge')));
    await until(() => expect(toastText()).toBe(tx(key)));
  });

  it.each([
    ['a colleague by name', by('staff-2', 'Bob Helper', 'Refunded'), 'Bob Helper'],
    ['the reader as "you"', by('staff-1', 'Ada Staff', 'Refunded'), 'you'],
    ['one who is gone', by('staff-3', null, 'Refunded'), 'a staff member who no longer exists'],
  ])('names who closed it: %s, and asks nobody for it', async (_, more, who) => {
    const { staff } = await visitPaid({}, [{ ...closed(paid()), ...more }]);
    expect(slot(row('p1'), 'closed-by')).toBe(`By ${who}`);
    expect(slot(row('p1'), 'close-note')).toBe(`${tx('alerts.closedNote', { who })}Refunded`);
    expect(slot(row('p1'), 'closed-by-staff')).toContain('alert:p1');
    expect(staff.count('staffUsers.list') + staff.count('audit.list')).toBe(0);
  });

  it('says "By staff" without the note for a reader who may not read the log, else the system', async () => {
    await visitPaid({}, [closed(paid())]);
    expect(slot(row('p1'), 'closed-by')).toBe(tx('alerts.closedBy.staff'));
    expect(slot(row('p1'), 'close-note')).toBeUndefined();
    expect(slot(row('p1'), 'closed-by-staff')).toBe(
      tx('alerts.closedByStaff', { entry: 'alert:p1' }),
    );
    await page?.unmount();
    await visitPaid({}, [paid('p1', { resolvedAt: DONE, resolvable: false })]);
    expect(slot(row('p1'), 'closed-by')).toBe(tx('alerts.closedBy.system'));
    expect(slot(row('p1'), 'closed-by-staff')).toBeUndefined();
  });

  it('shows markup in a note as the text it is, with its line breaks', async () => {
    const text = '<img src=x onerror=alert(1)>\n<b>bold</b> {{who}} $t(alerts.title)';
    await visitPaid({}, [{ ...closed(paid()), ...by('staff-2', '<i>Bob</i>', text) }]);
    const part = row('p1').querySelector('[data-slot="close-note"]') as HTMLElement;
    expect(part.querySelectorAll('img, b, i')).toHaveLength(0);
    const shown = part.querySelector('[dir="auto"]') as HTMLElement;
    expect(shown.textContent).toBe(text);
    expect(shown.classList).toContain('whitespace-pre-wrap');
    expect(shown.classList).toContain('wrap-anywhere');
    expect(slot(row('p1'), 'closed-by')).toBe('By <i>Bob</i>');
  });
});

describe('an alert of a rule whose server text names all it holds', () => {
  it.each([
    ['signup_plan_unavailable', { state: 'retired' }],
    ['billing_event_open', { open: 4 }],
    ['billing_closed_charged', { tenantId: 't-1', subscriptions: 2 }],
    ['billing_end_left', { tenantId: 't-1' }],
    ['site_entries_stuck', { tenantId: 't-1', count: 3 }],
  ])('%s is shown in the words of the server alone', async (rule, params) => {
    const words = JSON.parse(
      readFileSync('packages/server-admin/src/fleet/locales/en.json', 'utf8'),
    ).alerts[rule] as { title: string; body: string };
    for (const name of Object.keys(params)) expect(words.body).toContain(`{{${name}}}`);
    await open('/alerts?id=k1', [alertOf('k1', { rule, code: rule, params, ...words })]);
    expect(row('k1').textContent).toContain(words.body);
    expect(row('k1').querySelector('[data-slot="alert-details"]')).toBeNull();
  });
});

describe('the isolation check', () => {
  const RUN = () => button(document, tx('alerts.check.run'));
  const YES = () => button(dialog(), tx('alerts.check.askConfirm'));
  const bad = checkOf('bad', {
    ok: false,
    durationMs: 65_000,
    databases: [
      {
        id: 'main',
        relations: 90,
        defects: [{ code: 'no_policy', relation: 'tenant.records', detail: 'no policy' }],
      },
      { id: 'second', relations: 0, defects: [], error: 'ECONNREFUSED' },
    ],
  });

  it('asks first, then shows time, databases and defects, and lists the check', async () => {
    const { staff } = await open('/alerts', []);
    await click(RUN());
    expect(staff.count('isolation.run')).toBe(0);
    expect(dialog().textContent).toContain(tx('alerts.check.askAbout'));
    staff.answers['isolation.run'] = () => {
      staff.answers['isolation.checks'] = { items: [checkOf('new')], nextCursor: null };
      return checkOf('new');
    };
    await click(YES());
    expect(staff.count('isolation.run')).toBe(1);
    expect(dialogs()).toBe(0);
    const found = '2 databases · 0 defects · took 1.2 sec';
    expect(toastText()).toBe(tx('alerts.check.ranWell', { found }));
    expect(document.querySelector('[data-check="new"]')?.textContent).toContain(found);
    expect(document.activeElement).toBe(RUN());
  });

  it('sends one call for two clicks in one turn', async () => {
    const { staff } = await open('/alerts', [], { 'isolation.run': checkOf('new') });
    await click(RUN());
    const yes = YES();
    await act(async () => {
      yes.click();
      yes.click();
    });
    await settle();
    expect(staff.count('isolation.run')).toBe(1);
  });

  it('sends nothing when the question is answered with Cancel', async () => {
    const { staff } = await open('/alerts', []);
    await click(RUN());
    await click(button(dialog(), i18n.t('common:cancel')));
    expect(dialogs()).toBe(0);
    expect(staff.count('isolation.run')).toBe(0);
  });

  it('says while it runs that it runs', async () => {
    const held = gate();
    await open('/alerts', [], { 'isolation.run': after(held, checkOf('new')) });
    await click(RUN());
    await click(YES());
    expect(dialog().querySelector('[role="status"]')?.textContent).toBe(tx('alerts.check.running'));
    await held.open();
    expect(dialogs()).toBe(0);
  });

  it('shows defects and databases it could not check, and reads the alerts again', async () => {
    const { staff } = await open('/alerts', [], { 'isolation.run': bad });
    staff.answers['isolation.checks'] = { items: [bad], nextCursor: null };
    await click(RUN());
    await click(YES());
    const found = '2 databases · 1 defect · 1 could not be checked · took 65 sec';
    expect(toastText()).toBe(tx('alerts.check.ranBadly', { found }));
    const shown = document.querySelector('[data-check="bad"]')?.textContent ?? '';
    expect(shown).toContain(tx('alerts.check.bad'));
    expect(shown).toContain('no_policy · tenant.records · no policy');
    expect(shown).toContain(tx('alerts.check.notChecked', { code: 'ECONNREFUSED' }));
    expect(staff.count('alerts.list')).toBe(2);
    // The defect raised an alert: the number in the menu is read again too.
    expect(staff.count('fleet.overview')).toBe(2);
  });

  it('says in words that a check is already running', async () => {
    const { staff } = await open('/alerts', [], {
      'isolation.run': refusal('CONFLICT', { reason: 'isolation_running' }),
    });
    await click(RUN());
    await click(YES());
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      tx('alerts.issue.isolation_running'),
    );
    // The next question starts without the old refusal, and can be sent.
    await click(button(dialog(), i18n.t('common:cancel')));
    await click(RUN());
    expect(dialog().querySelector('[role="alert"]')).toBeNull();
    staff.answers['isolation.run'] = refusal('INTERNAL_SERVER_ERROR');
    await click(YES());
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(tx('alerts.check.failed'));
  });

  it('lists the last ten checks', async () => {
    const ten = Array.from({ length: 10 }, (_, i) => checkOf(`k${i}`));
    const { staff, host } = await open('/alerts', [], {
      'isolation.checks': { items: ten, nextCursor: 'more' },
    });
    expect(staff.inputs('isolation.checks')).toEqual([{ limit: 10 }]);
    expect(host.querySelectorAll('[data-check]')).toHaveLength(10);
  });
});

describe('the states of the page', () => {
  it('names what it loads', async () => {
    const held = gate();
    const { host } = await open('/alerts', [], {
      'alerts.list': after(held, NONE),
      'isolation.checks': after(held, NONE),
    });
    const said = [...host.querySelectorAll('[role="status"]')].map((el) => el.textContent);
    expect(said).toContain(tx('alerts.loading'));
    expect(said).toContain(tx('alerts.check.loading'));
    await held.open();
    expect(host.textContent).toContain(tx('alerts.empty.open'));
    expect(host.textContent).toContain(tx('alerts.empty.openText'));
    expect(host.textContent).toContain(tx('alerts.check.none'));
  });

  it('leads back from an empty choice to the open alerts', async () => {
    const { host, router } = await open('/alerts?state=resolved&severity=info', [alertOf('a1')]);
    expect(host.textContent).toContain(tx('alerts.empty.filtered'));
    await click(button(host, tx('alerts.empty.showOpen')));
    expect(router.state.location.search).toEqual({});
    expect(drawn()).toEqual(['a1']);
  });

  it('says that a list could not be loaded, and tries again', async () => {
    const { staff, host } = await open('/alerts', [], {
      'alerts.list': refusal('INTERNAL_SERVER_ERROR'),
      'isolation.checks': refusal('INTERNAL_SERVER_ERROR'),
    });
    expect(host.textContent).toContain(tx('alerts.failed'));
    expect(host.textContent).toContain(tx('alerts.check.listFailed'));
    staff.answers['alerts.list'] = listOf([alertOf('a1')]);
    await click(buttonsIn(host, tx('pageParts.retry'))[0] as HTMLButtonElement);
    expect(drawn()).toEqual(['a1']);
  });

  it('is not shown without fleet.read, and asks for nothing of the fleet', async () => {
    const { staff, host } = await open('/alerts?id=a1', [alertOf('a1')], {}, [
      'tenants.read',
      'alerts.manage',
    ]);
    expect(host.querySelector('[data-slot="not-allowed"]')?.textContent).toBe(
      tx('pageParts.notAllowed'),
    );
    for (const name of [
      'fleet.overview',
      'fleet.health',
      'alerts.list',
      'alerts.acknowledge',
      'alerts.resolve',
      'isolation.checks',
      'isolation.run',
      'tenants.list',
    ]) {
      expect(staff.count(name), name).toBe(0);
    }
    expect(buttonsIn(host, tx('alerts.check.run'))).toHaveLength(0);
  });

  it('is read only without alerts.manage: no button, and one line says who may', async () => {
    const { host } = await open('/alerts?id=a1', [alertOf('a1')], {}, [
      'tenants.read',
      'fleet.read',
    ]);
    expect(isOpen('a1')).toBe(true);
    expect(buttonsIn(host, tx('alerts.acknowledge'))).toHaveLength(0);
    expect(buttonsIn(host, tx('alerts.check.run'))).toHaveLength(0);
    expect(host.querySelector('[data-slot="read-only"]')?.textContent).toBe(
      tx('alerts.readOnly', { permission: tx('permissions.alerts.manage.label') }),
    );
  });
});

describe('an alert of the rule finder_canary_missing', () => {
  it('shows the title and text of the server, and no link: no page settles it', async () => {
    // As `packages/server-admin/src/fleet/finder-canary.ts` raises it and `alertText` words it.
    const words = JSON.parse(
      readFileSync('packages/server-admin/src/fleet/locales/en.json', 'utf8'),
    ).alerts.finder_canary_missing as { title: string; body: string };
    await open('/alerts?id=c1', [
      alertOf('c1', {
        key: 'finder_canary_missing',
        rule: 'finder_canary_missing',
        code: 'finder_canary_missing',
        params: {},
        ...words,
      }),
    ]);
    expect(isOpen('c1')).toBe(true);
    expect(toggle('c1').textContent).toContain(words.title);
    expect(row('c1').textContent).toContain(words.body);
    expect(row('c1').textContent).toContain(tx('alerts.about.platform'));
    expect(hrefs(row('c1'))).toEqual([]);
    // It is acknowledged as every other alert.
    expect(buttonsIn(row('c1'), tx('alerts.acknowledge'))).toHaveLength(1);
  });
});

describe('the menu entry', () => {
  const entry = () => document.querySelector('[data-slot="sidebar"] a[href="/alerts"]');

  it('is offered to a role with fleet.read, and only to that one', async () => {
    await open('/alerts', [], {}, ['tenants.read', 'fleet.read']);
    expect(entry()?.textContent).toBe(tx('alerts.nav'));
    await page?.unmount();
    await open('/alerts', [], {}, ['tenants.read', 'alerts.manage']);
    expect(document.querySelector('[data-slot="sidebar"]')).not.toBeNull();
    expect(entry()).toBeNull();
  });

  it('holds no word by which browser tests find another entry', () => {
    for (const { labelKey } of careNav) expect(tx(labelKey)).not.toMatch(/upgrades|operations/i);
  });
});

describe('the number beside the menu entry', () => {
  const label = () =>
    document.querySelector('[data-slot="sidebar"] a[href="/alerts"]')?.textContent;
  const figures = (critical: number, warning = 0, info = 0): FleetOverview => ({
    states: { ok: 1, watch: 0, bad: 0, unknown: 0 },
    oldestRefresh: null,
    openAlerts: { critical, warning, info },
    lastIsolationCheck: null,
  });
  /** A page of the console that has nothing to do with alerts. */
  const elsewhere = async (overview: unknown, permissions = ['tenants.read', 'fleet.read']) => {
    const staff = staffApi(
      { 'fleet.overview': overview, 'connectorTypes.list': { types: [] } },
      permissions,
    );
    page = await renderStaff('/connectors');
    await settle();
    return staff;
  };

  it('counts the open alerts of every severity, on every page, and is read out with its name', async () => {
    const staff = await elsewhere(figures(1, 1, 1));
    expect(label()).toBe('Alerts, 3 open');
    expect(staff.count('fleet.overview')).toBe(1);
    expect(staff.count('alerts.list')).toBe(0);
    await page?.unmount();
    await elsewhere(figures(1));
    expect(label()).toBe('Alerts, 1 open');
  });

  it('is not there for 0 and after a failed reading', async () => {
    await elsewhere(figures(0));
    expect(label()).toBe('Alerts');
    await page?.unmount();
    await elsewhere(refusal('INTERNAL_SERVER_ERROR'));
    expect(label()).toBe('Alerts');
  });

  it('is waited for by nothing: the menu and the page stand before it', async () => {
    const held = gate();
    await elsewhere(after(held, figures(2)));
    expect(label()).toBe('Alerts');
    expect(document.querySelector('[data-slot="sidebar"] a[href="/tenants"]')).not.toBeNull();
    await held.open();
    expect(label()).toBe('Alerts, 2 open');
  });

  it('asks nothing for a role without fleet.read', async () => {
    const staff = await elsewhere(figures(3), ['tenants.read', 'alerts.manage']);
    expect(label()).toBeUndefined();
    expect(document.querySelector('[data-slot="sidebar"]')?.textContent).not.toContain('open');
    expect(staff.count('fleet.overview')).toBe(0);
  });

  it('is read again every 60 s, not in a hidden window, and goes with a failed reading', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const staff = await elsewhere(figures(1));
    const pass = async (ms: number) => {
      await act(async () => vi.advanceTimersByTime(ms));
      await settle();
    };
    await pass(59_000);
    expect(staff.count('fleet.overview')).toBe(1);
    staff.answers['fleet.overview'] = figures(5);
    await pass(1_000);
    expect(staff.count('fleet.overview')).toBe(2);
    expect(label()).toBe('Alerts, 5 open');
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      await pass(180_000);
      expect(staff.count('fleet.overview')).toBe(2);
    } finally {
      hidden.mockRestore();
    }
    staff.answers['fleet.overview'] = refusal('INTERNAL_SERVER_ERROR');
    await pass(60_000);
    expect(staff.count('fleet.overview')).toBe(3);
    expect(label()).toBe('Alerts');
  });

  it('is counted anew when a colleague turns out to have closed the alert', async () => {
    const { staff } = await open('/alerts?id=a1', [alertOf('a1')], {
      'fleet.overview': figures(1),
    });
    expect(label()).toBe('Alerts, 1 open');
    staff.answers['alerts.acknowledge'] = () => {
      staff.answers['fleet.overview'] = figures(0);
      staff.answers['alerts.list'] = NONE;
      return refusal('CONFLICT', { reason: 'alert_resolved' });
    };
    await click(button(row('a1'), tx('alerts.acknowledge')));
    expect(label()).toBe('Alerts');
  });
});
