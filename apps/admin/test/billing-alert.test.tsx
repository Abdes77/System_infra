// The alerts about payments that TUI08 raises (fields as of 24 December 2026, 04:28), as staff see
// them on `/alerts` and on the customer's health tab: what happened, what to do, the ids to copy.
// By each page's address against the faked staff API.
import type { AlertEntry } from '@erp/api-contract-admin';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BillingAlert } from '../src/views/care/billing-alert';
import {
  type Answers,
  button,
  buttonsIn,
  click,
  gate,
  mount,
  press,
  refusal,
  renderStaff,
  settle,
  staffApi,
  tabTo,
  tx,
  until,
} from './care-support';

vi.mock('@orpc/client', async () => (await import('./care-support')).orpcMock);

let page: { unmount: () => Promise<void> } | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.unstubAllGlobals();
});

const AT = '2026-12-23T10:00:00.000Z';
const alertOf = (rule: string, more: Partial<AlertEntry> = {}): AlertEntry => ({
  id: 'b1',
  key: `${rule}:sub_2`,
  rule,
  severity: 'critical',
  code: rule,
  subjectKind: 'tenant',
  subjectId: 't1',
  params: {},
  firstSeenAt: AT,
  lastSeenAt: AT,
  resolvedAt: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  notifiedAt: null,
  title: 'About a payment',
  body: 'The text of the server, invoice none.',
  ...more,
});
const duplicate = (params: Record<string, string> = {}, more: Partial<AlertEntry> = {}) =>
  alertOf('billing_duplicate', {
    params: {
      tenantId: 't1',
      keptSubscriptionId: 'sub_1',
      duplicateSubscriptionId: 'sub_2',
      invoiceId: 'in_7',
      kind: 'second_checkout',
      state: 'cancelled',
      ...params,
    },
    ...more,
  });
const unattached = (params: Record<string, string> = {}, more: Partial<AlertEntry> = {}) =>
  alertOf('billing_unattached', {
    params: {
      tenantId: 't1',
      subscriptionId: 'sub_2',
      invoiceId: 'in_7',
      reason: 'workspace_closed',
      ...params,
    },
    ...more,
  });
const unprovisioned = (params: Record<string, string> = {}, more: Partial<AlertEntry> = {}) =>
  alertOf('billing_unprovisioned', {
    subjectKind: 'platform',
    subjectId: 'signup-1',
    params: {
      signupId: 'signup-1',
      subscriptionId: 'sub_2',
      invoiceId: 'in_7',
      reason: 'address_taken',
      ...params,
    },
    ...more,
  });

const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`)?.textContent ?? '';
const b = (key: string, values: Record<string, unknown> = {}) =>
  tx(`alerts.billing.${key}`, values);
/** What staff do with a known invoice, until somebody has taken the alert on. */
const refundFirst = `${b('refund', { invoice: 'in_7' })} ${b('thenAcknowledge')}`;
const draw = async (alert: AlertEntry) => {
  await page?.unmount();
  page = await mount(<BillingAlert alert={alert} />);
};

describe('an alert about a payment', () => {
  it.each(['not_cancelled_yet', 'cancelled', 'kept'])(
    'of a second subscription says what to do in the state "%s"',
    async (state) => {
      await draw(duplicate({ state }));
      expect(slot('billing-what')).toBe(
        `${b('billing_duplicate.cause.second_checkout')} ${b(`state.${state}`)}`,
      );
      expect(slot('billing-next')).toBe(state === 'kept' ? b('nothingToDo') : refundFirst);
    },
  );

  it('that staff cancel by hand in Stripe says that it stays open', async () => {
    const stays = 'it stays open and can only be acknowledged';
    await draw(duplicate({ state: 'not_cancelled_yet' }));
    expect(slot('billing-what')).toContain(stays);
    await draw(duplicate({ state: 'cancelled' }));
    expect(slot('billing-what')).not.toContain(stays);
  });

  it('shows an unknown state and an unknown reason as they are', async () => {
    await draw(duplicate({ state: 'brand_new', kind: 'other_way' }));
    expect(slot('billing-what')).toBe(
      [
        b('billing_duplicate.cause.other'),
        b('unknownCause', { cause: 'other_way' }),
        b('state.other', { state: 'brand_new' }),
      ].join(' '),
    );
    expect(slot('billing-what')).toContain('brand_new');
    expect(slot('billing-next')).toBe(refundFirst);
    await draw(unattached({ reason: 'sold' }));
    expect(slot('billing-what')).toBe(
      `${b('billing_unattached.cause.other')} ${b('unknownCause', { cause: 'sold' })}`,
    );
    // An alert without the field at all is no empty row either.
    await draw({ ...duplicate(), params: {} });
    expect(slot('billing-what')).toContain(b('state.other', { state: '?' }));
  });

  it.each([
    ['late_payment', duplicate({ kind: 'late_payment' }), 'billing_duplicate'],
    ['workspace_closed', unattached(), 'billing_unattached'],
    ['other_customer', unattached({ reason: 'other_customer' }), 'billing_unattached'],
    [
      'customer_of_another_workspace',
      unattached({ reason: 'customer_of_another_workspace' }),
      'billing_unattached',
    ],
    ['address_taken', unprovisioned(), 'billing_unprovisioned'],
    ['failed', unprovisioned({ reason: 'failed' }), 'billing_unprovisioned'],
  ])('has its own sentence for "%s"', async (cause, alert, rule) => {
    await draw(alert);
    expect(slot('billing-what')).toContain(b(`${rule}.cause.${cause}`));
    if (rule !== 'billing_duplicate') {
      expect(slot('billing-next')).toBe(`${b(`${rule}.next`)} ${refundFirst}`);
    }
  });

  it.each([
    ['a second subscription', duplicate({ invoiceId: 'none' })],
    ['a payment without a workspace', unattached({ invoiceId: 'none' })],
    ['a paid signup', unprovisioned({ invoiceId: 'none' })],
  ])('of %s never calls "none" an invoice', async (_, alert) => {
    await draw(alert);
    expect(slot('billing-next')).toContain(b('refundUnknown'));
    expect(document.body.textContent).not.toMatch(/\bnone\b/);
    expect(document.querySelector('[data-id="invoiceId"] dd')?.textContent).toBe(b('notKnown'));
    expect(document.querySelectorAll('[data-id="invoiceId"] button')).toHaveLength(0);
  });

  it('does not ask to acknowledge what somebody has acknowledged', async () => {
    const taken = { acknowledgedAt: AT, acknowledgedBy: 'staff-2' };
    await draw(duplicate({}, taken));
    expect(slot('billing-next')).toBe(b('refund', { invoice: 'in_7' }));
    await draw(unattached({ invoiceId: 'none' }, taken));
    expect(slot('billing-next')).toBe(`${b('billing_unattached.next')} ${b('refundUnknown')}`);
  });

  it('asks for nothing more once it is resolved', async () => {
    await draw(unprovisioned({}, { resolvedAt: AT }));
    expect(slot('billing-next')).toBe(b('nothingToDo'));
  });

  it('copies each id by mouse and by keyboard, and says so to a screen reader', async () => {
    const writeText = vi.fn(async (_: string) => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await draw(duplicate());
    const part = (name: string) => document.querySelector(`[data-id="${name}"]`) as HTMLElement;
    const said = (name: string) => part(name).querySelector('[role="status"]')?.textContent;
    const copy = (name: string, id: string) =>
      button(part(name), b('copyNamed', { label: b(`id.${name}`), id }));
    const ids = {
      keptSubscriptionId: 'sub_1',
      duplicateSubscriptionId: 'sub_2',
      invoiceId: 'in_7',
    };
    for (const [name, id] of Object.entries(ids)) {
      expect(part(name).querySelector('code')?.textContent).toBe(id);
      expect(said(name)).toBe('');
    }
    await click(copy('keptSubscriptionId', 'sub_1'));
    expect(said('keptSubscriptionId')).toBe(b('copied', { label: b('id.keptSubscriptionId') }));
    expect(said('invoiceId')).toBe('');
    await tabTo(copy('duplicateSubscriptionId', 'sub_2'));
    await press('Enter');
    await tabTo(copy('invoiceId', 'in_7'));
    await press(' ');
    expect(writeText.mock.calls).toEqual([['sub_1'], ['sub_2'], ['in_7']]);
    expect(said('invoiceId')).toBe(b('copied', { label: b('id.invoiceId') }));

    // A second copy empties the line first, else a screen reader stays silent.
    const held = gate();
    writeText.mockImplementationOnce(async () => {
      await held.opened;
      return undefined;
    });
    await click(copy('invoiceId', 'in_7'));
    expect(said('invoiceId')).toBe('');
    await held.open();
    expect(said('invoiceId')).toBe(b('copied', { label: b('id.invoiceId') }));

    writeText.mockRejectedValueOnce(new Error('denied'));
    await click(copy('invoiceId', 'in_7'));
    expect(said('invoiceId')).toBe(b('failed', { label: b('id.invoiceId') }));
  });
});

const OWNER = ['tenants.read', 'fleet.read', 'alerts.manage'];

describe('on the alerts page', () => {
  async function open(alert: AlertEntry, permissions = OWNER) {
    const staff = staffApi(
      {
        'alerts.list': { items: [alert], nextCursor: null },
        'isolation.checks': { items: [], nextCursor: null },
        'tenants.list': {
          tenants: [{ id: 't1', name: 'Globex' }],
          total: 1,
          nextCursor: null,
        },
      },
      permissions,
    );
    page = await renderStaff('/alerts?id=b1');
    await until(() => expect(document.querySelector('[data-alert="b1"]')).not.toBeNull());
    await settle();
    return { staff, row: document.querySelector('[data-alert="b1"]') as HTMLElement };
  }
  const hrefs = (row: HTMLElement) =>
    [...row.querySelectorAll('a')].map((a) => a.getAttribute('href'));

  it('leads to the customer, offers only to acknowledge, and says that the alert stays open', async () => {
    const { row } = await open(duplicate());
    expect(row.textContent).toContain(b('refund', { invoice: 'in_7' }));
    // The words of the page stand for the server's, which would name an invoice "none".
    expect(row.textContent).not.toContain('The text of the server');
    expect(hrefs(row)).toEqual(['/tenants/t1?tab=health']);
    const names = [...row.querySelectorAll('button')].slice(1).map((el) => el.textContent);
    expect(names).toEqual([b('copy'), b('copy'), b('copy'), tx('alerts.acknowledge')]);
    const described = button(row, tx('alerts.acknowledge')).getAttribute('aria-describedby');
    expect(document.getElementById(described as string)?.textContent).toBe(b('acknowledgeMeans'));
  });

  it('has no link for a paid signup, which has no customer yet', async () => {
    const { row } = await open(unprovisioned());
    expect(hrefs(row)).toEqual([]);
    expect(row.textContent).toContain(tx('alerts.about.signup'));
  });

  it('says what to do also to a reader who may not acknowledge', async () => {
    const { row } = await open(unattached(), ['fleet.read']);
    expect(row.textContent).toContain(b('billing_unattached.next'));
    expect(buttonsIn(row, tx('alerts.acknowledge'))).toHaveLength(0);
  });
});

describe('on the health tab of the customer', () => {
  async function open(answers: Answers) {
    const staff = staffApi(
      {
        'tenants.get': {
          id: 't1',
          name: 'Globex',
          subdomain: 'globex',
          status: 'active',
          planKey: 'pro',
          planName: 'Pro',
          createdAt: AT,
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
        },
        'fleet.health': { snapshot: null, series: [] },
        ...answers,
      },
      ['tenants.read', 'fleet.read'],
    );
    const drawn = await renderStaff('/tenants/t1?tab=health');
    page = drawn;
    await until(() =>
      expect(document.querySelector('[data-care-page="care-page:health"]')).not.toBeNull(),
    );
    await settle();
    return { ...drawn, staff };
  }
  const part = () => document.querySelector<HTMLElement>('[data-slot="payment-alerts"]');

  it('says what to do about each payment, and leads to the alert', async () => {
    const { staff, router } = await open({
      'alerts.list': {
        items: [duplicate(), alertOf('tenant_bad', { id: 'other' })],
        nextCursor: null,
      },
    });
    expect(staff.inputs('alerts.list')).toEqual([{ tenantId: 't1', state: 'open', limit: 100 }]);
    expect(part()?.querySelectorAll('[data-alert]')).toHaveLength(1);
    expect(part()?.textContent).toContain(b('refund', { invoice: 'in_7' }));
    // It is acknowledged on the alerts page, and nothing here refunds.
    expect(buttonsIn(document.body, tx('alerts.acknowledge'))).toHaveLength(0);
    await click(part()?.querySelector('a') as HTMLElement);
    expect(router.state.location.href).toBe('/alerts?id=b1');
  });

  it('shows nothing without one', async () => {
    await open({ 'alerts.list': { items: [alertOf('tenant_bad')], nextCursor: null } });
    expect(part()).toBeNull();
  });

  it('says that they could not be read, and keeps the focus at "Try again"', async () => {
    const { staff } = await open({ 'alerts.list': refusal('INTERNAL') });
    expect(part()?.textContent).toContain(tx('healthTab.alerts.failed'));
    staff.answers['alerts.list'] = { items: [], nextCursor: null };
    await click(button(part() as HTMLElement, tx('pageParts.retry')));
    await until(() => expect(part()?.textContent).toContain(tx('healthTab.alerts.none')));
    expect(part()?.contains(document.activeElement)).toBe(true);
  });
});
