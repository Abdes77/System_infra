// The alerts about payments that TUI08 raises (four rules, fields as of 25 December 2026), as staff see
// them on `/alerts` and on the customer's health tab: what happened, what to do, the ids to copy.
// By each page's address against the faked staff API.
import type { AlertEntry } from '@erp/api-contract-admin';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlertsView, type AlertsViewProps } from '../src/routes/alerts/alerts-view';
import { BillingAlert } from '../src/views/care/billing-alert';
import {
  type Answers,
  button,
  buttonsIn,
  click,
  endCase,
  gate,
  loadStaff,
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
// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff('/alerts?id=b1');

afterEach(async () => {
  await endCase();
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
// `resolvable` as the server says it of each (`closedByPerson` in packages/server-admin).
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
    resolvable: (params.state ?? 'cancelled') === 'cancelled',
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
    resolvable: true,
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
    resolvable: (params.reason ?? 'address_taken') === 'address_taken',
    ...more,
  });

const unmatched = (params: Record<string, string> = {}, more: Partial<AlertEntry> = {}) =>
  alertOf('billing_unmatched', {
    key: 'billing_unmatched:cs_1',
    subjectKind: 'platform',
    subjectId: 'signup-1',
    params: {
      sessionId: 'cs_1',
      signupId: 'signup-1',
      subscriptionId: 'sub_2',
      invoiceId: 'in_7',
      reason: 'other_reference',
      ...params,
    },
    resolvable: true,
    ...more,
  });

// The end of an older subscription at Stripe (S03a, migration 5994): a person closes it, and it also
// ends by itself.
const endRefused = (params: Record<string, string> = {}, more: Partial<AlertEntry> = {}) =>
  alertOf('billing_end_refused', {
    severity: 'warning',
    resolvable: true,
    params: { tenantId: 't1', subscriptionId: 'sub_2', reason: 'refused', code: 'none', ...params },
    title: "The end of a customer's older subscription is not right at Stripe",
    ...more,
  });

const AT_ONCE = 'at once, not at the end of the period';
const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`)?.textContent ?? '';
/** A text of the page by its key; a key that is not in the catalog fails. */
const b = (key: string, values: Record<string, unknown> = {}) => {
  const text = tx(`alerts.billing.${key}`, values);
  expect(text, key).not.toContain('alerts.billing.');
  return text;
};
const ack = () => b('thenAcknowledge');
const close = () => b('thenClose');
const refund = (which: string) => b(`refund.${which}`, { invoice: 'in_7' });
const goesOn = () => b('goesOn', { subscription: 'sub_2' });
const draw = async (alert: AlertEntry) => {
  await page?.unmount();
  page = await mount(<BillingAlert alert={alert} />);
};
const CLOSED = { resolvedAt: AT, resolvable: false };
/** As the server marks an alert that a person closed. */
const byStaff = (alert: AlertEntry): AlertEntry => ({
  ...alert,
  ...CLOSED,
  params: { ...alert.params, resolvedBy: 'staff' },
});

describe('a second subscription', () => {
  it('that is cancelled: the money is not returned by itself, staff refund by hand', async () => {
    await draw(duplicate());
    expect(slot('billing-what')).toBe(
      `${b('billing_duplicate.cause.second_checkout')} ${b('state.cancelled')}`,
    );
    expect(slot('billing-what')).toContain('The money is not returned by itself');
    expect(slot('billing-next')).toBe(`${refund('second')} ${close()}`);
    expect(slot('billing-next')).toContain('Refund invoice in_7 at Stripe by hand');
    expect(slot('billing-stays')).toBe('');
  });

  it('that was paid late: first the period of the invoice, then perhaps a refund by hand', async () => {
    const late = { code: 'billing_duplicate_late' };
    await draw(duplicate({ kind: 'late_payment' }, late));
    expect(slot('billing-what')).toBe(
      `${b('billing_duplicate.cause.late_payment')} ${b('state.cancelled')}`,
    );
    expect(slot('billing-next')).toBe(`${refund('late')} ${b('noteSays.late')} ${close()}`);
    expect(slot('billing-next')).toMatch(
      /which period.*at Stripe by hand only if nothing was owed/,
    );
    // The code says it too, for a row without the kind.
    const { kind: _, ...params } = duplicate().params;
    await draw(duplicate({}, { ...late, params }));
    expect(slot('billing-next')).toBe(`${refund('late')} ${b('noteSays.late')} ${close()}`);
  });

  it.each(['second_checkout', 'late_payment'])(
    'that is not cancelled yet (%s): cancel the right one, and nobody can close the alert',
    async (kind) => {
      await draw(duplicate({ kind, state: 'not_cancelled_yet' }));
      expect(slot('billing-what')).toContain(b('state.not_cancelled_yet'));
      const which = kind === 'late_payment' ? 'late' : 'second';
      expect(slot('billing-next')).toBe(`${b('cancelFirst')} ${refund(which)} ${ack()}`);
      expect(slot('billing-next')).toContain('never the one that stays');
      expect(slot('billing-next')).toContain(AT_ONCE);
      expect(slot('billing-next')).not.toMatch(/\bnote\b/);
      expect(slot('billing-stays')).toBe(b('stays.not_cancelled_yet'));
      expect(slot('billing-stays')).toContain('it stays open and can only be acknowledged');
    },
  );

  it('that became the subscription of the customer needs nothing', async () => {
    await draw(duplicate({ state: 'kept' }, CLOSED));
    expect(slot('billing-what')).toContain(b('state.kept'));
    expect(slot('billing-next')).toBe(b('nothingToDo'));
  });

  it.each(['second_checkout', 'late_payment'])(
    'that is cancelled and closed (%s) orders no second refund',
    async (kind) => {
      const alert = duplicate({ kind });
      await draw(byStaff(alert));
      expect(slot('billing-next')).toBe(b('closedByStaff'));
      await draw({ ...alert, ...CLOSED });
      expect(slot('billing-next')).toBe(b('nothingToDo'));
    },
  );

  it.each(['not_cancelled_yet', 'brand_new'])(
    'that is closed as %s is not called settled: look in Stripe whether it still charges',
    async (state) => {
      const alert = duplicate({ state });
      await draw({ ...alert, ...CLOSED });
      // Nobody tries it again once the alert is closed, and nobody is told to acknowledge it.
      expect(slot('billing-what')).toBe(
        `${b('billing_duplicate.cause.second_checkout')} ${b('state.other', { state })}`,
      );
      expect(slot('billing-next')).toBe(b('closedUnsettled'));
      expect(slot('billing-stays')).toBe('');
      await draw(byStaff(alert));
      expect(slot('billing-next')).toBe(`${b('closedByStaff')} ${b('closedUnsettled')}`);
    },
  );

  it.each(['second_checkout', 'late_payment'])(
    'says "refund by hand" whenever it is cancelled (%s), open or closed, with an invoice or not',
    async (kind) => {
      for (const invoiceId of ['in_7', 'none']) {
        const alert = duplicate({ kind, invoiceId });
        for (const drawn of [alert, { ...alert, acknowledgedAt: AT }, byStaff(alert)]) {
          await draw(drawn);
          expect(slot('billing-alert')).toMatch(/at Stripe by hand/);
          expect(slot('billing-alert')).toContain('not returned by itself');
        }
      }
    },
  );
});

describe('a payment without its workspace', () => {
  const REFUND_ALL: [string, AlertEntry][] = [
    ['billing_unattached.workspace_closed', unattached()],
    ['billing_unattached.other_customer', unattached({ reason: 'other_customer' })],
    [
      'billing_unattached.customer_of_another_workspace',
      unattached({ reason: 'customer_of_another_workspace' }),
    ],
    ['billing_unprovisioned.address_taken', unprovisioned()],
    ['billing_unmatched.unknown_signup', unmatched({ reason: 'unknown_signup' })],
    ['billing_unmatched.other_subscription', unmatched({ reason: 'other_subscription' })],
    ['billing_unmatched.other_purchase', unmatched({ reason: 'other_purchase' })],
  ];

  it.each(REFUND_ALL)('says what happened and what to do: %s', async (name, alert) => {
    const [rule, reason] = name.split('.');
    await draw(alert);
    expect(slot('billing-what')).toBe(`${b(`${rule}.cause.${reason}`)} ${goesOn()}`);
    expect(slot('billing-next')).toBe(
      `${b(`${rule}.next.${reason}`)} ${refund('every')} ${close()}`,
    );
    expect(slot('billing-next')).toMatch(/cancel the subscription/i);
    expect(slot('billing-next')).toContain(AT_ONCE);
    expect(slot('billing-stays')).toBe('');

    await draw(byStaff(alert));
    expect(slot('billing-what')).toBe(b(`${rule}.cause.${reason}`));
    expect(slot('billing-next')).toBe(b('closedByStaff'));
    await draw({ ...alert, ...CLOSED });
    expect(slot('billing-next')).toBe(b('nothingToDo'));
  });

  it('that a payment link brought is not refunded before somebody looked what it was for', async () => {
    await draw(unmatched());
    expect(slot('billing-what')).toBe(
      `${b('billing_unmatched.cause.other_reference')} ${goesOn()}`,
    );
    expect(slot('billing-next')).toBe(
      `${b('billing_unmatched.next.other_reference')} ${b('noteSays.other_reference')} ${close()}`,
    );
    expect(slot('billing-next')).toContain('cancel nothing and refund nothing');
    expect(slot('billing-next')).toContain(AT_ONCE);
    expect(slot('billing-next')).toMatch(/payment link .* is switched off in Stripe/);
  });

  it('whose workspace staff deleted comes without a signup, and says so in words', async () => {
    await draw(unmatched({ signupId: 'none' }, { subjectId: null }));
    expect(slot('billing-what')).toBe(
      `${b('billing_unmatched.cause.workspace_deleted')} ${goesOn()}`,
    );
    expect(slot('billing-next')).toBe(
      `${b('billing_unmatched.next.workspace_deleted')} ${refund('every')} ${close()}`,
    );
    expect(slot('billing-next')).toContain(AT_ONCE);
    expect(document.querySelector('[data-id="signupId"] dd')?.textContent).toBe(b('notKnown'));
    expect(document.querySelectorAll('[data-id="signupId"] button')).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/\bnone\b/);
  });

  it('that is still being tried: no refund yet, and nobody can close the alert', async () => {
    await draw(unprovisioned({ reason: 'failed' }));
    expect(slot('billing-what')).toBe(b('billing_unprovisioned.cause.failed'));
    expect(slot('billing-next')).toBe(`${b('billing_unprovisioned.next.failed')} ${ack()}`);
    expect(slot('billing-next')).toMatch(/^Wait a day and refund nothing before that/);
    expect(slot('billing-next')).toContain(AT_ONCE);
    expect(slot('billing-stays')).toBe(b('stays.failed'));
    await draw(unprovisioned({ reason: 'failed' }, CLOSED));
    expect(slot('billing-next')).toBe(b('nothingToDo'));
    expect(slot('billing-stays')).toBe('');
  });

  it('does not claim that a subscription goes on that nobody knows', async () => {
    await draw(unmatched({ reason: 'unknown_signup', subscriptionId: 'none' }));
    expect(slot('billing-what')).toBe(b('billing_unmatched.cause.unknown_signup'));
    expect(document.querySelector('[data-id="subscriptionId"] dd')?.textContent).toBe(
      b('notKnown'),
    );
  });
});

describe('a plan that could not be sold because its price differs', () => {
  const differs = (params: Record<string, string> = {}, more: Partial<AlertEntry> = {}) =>
    alertOf('billing_price_differs', {
      subjectKind: 'platform',
      subjectId: null,
      params: { planKey: 'gold', reason: 'archived', ...params },
      resolvable: true,
      ...more,
    });

  it.each(['archived', 'differs', 'missing'])('says why and what to do: %s', async (reason) => {
    await draw(differs({ reason }));
    expect(slot('billing-what')).toBe(b(`billing_price_differs.cause.${reason}`, { plan: 'gold' }));
    expect(slot('billing-next')).toBe(`${b(`billing_price_differs.next.${reason}`)} ${close()}`);
  });

  it('shows an unknown reason as it came, and says when it was closed', async () => {
    await draw(differs({ reason: 'sold' }));
    expect(slot('billing-what')).toBe(
      `${b('billing_price_differs.cause.other', { plan: 'gold' })} ${b('unknownCause', { cause: 'sold' })}`,
    );
    await draw(byStaff(differs()));
    expect(slot('billing-next')).toBe(b('closedByStaff'));
  });
});

describe('an alert about a payment', () => {
  it('shows an unknown state and an unknown reason as they came, and orders no refund', async () => {
    await draw(duplicate({ state: 'brand_new', kind: 'other_way' }));
    expect(slot('billing-what')).toBe(
      [
        b('billing_duplicate.cause.other'),
        b('unknownCause', { cause: 'other_way' }),
        b('state.other', { state: 'brand_new' }),
      ].join(' '),
    );
    expect(slot('billing-what')).toContain('brand_new');
    expect(slot('billing-next')).toBe(`${refund('decide')} ${ack()}`);
    await draw(duplicate({ state: 'brand_new' }));
    expect(slot('billing-next')).toBe(`${refund('decide')} ${ack()}`);
    await draw(duplicate({ kind: 'other_way' }));
    expect(slot('billing-next')).toBe(`${refund('decide')} ${close()}`);
    expect(slot('billing-alert')).toContain('at Stripe by hand');

    for (const [rule, alert] of [
      ['billing_unattached', unattached({ reason: 'sold' })],
      ['billing_unprovisioned', unprovisioned({ reason: 'sold' })],
      ['billing_unmatched', unmatched({ reason: 'sold' })],
    ] as const) {
      await draw(alert);
      expect(slot('billing-what')).toBe(
        `${b(`${rule}.cause.other`)} ${b('unknownCause', { cause: 'sold' })}`,
      );
      const last = rule === 'billing_unprovisioned' ? ack() : close();
      expect(slot('billing-next')).toBe(`${b(`${rule}.next.other`)} ${last}`);
      expect(slot('billing-next')).toMatch(/decide there whether/i);
      // Whether to cancel is for whoever looks to decide: said as a condition, never as an order.
      expect(slot('billing-next')).toContain(`If you cancel it, do so ${AT_ONCE}.`);
      expect(slot('billing-next')).not.toMatch(/(^|[.:] )Cancel\b/);
    }
    // An alert without the fields at all is no empty row either.
    await draw({ ...duplicate(), params: {} });
    expect(slot('billing-what')).toContain(b('state.other', { state: '?' }));
    expect(document.querySelectorAll('[data-id] dd')).toHaveLength(3);
  });

  it.each([
    ['a second subscription', duplicate({ invoiceId: 'none' }), 'second'],
    ['a late payment', duplicate({ invoiceId: 'none', kind: 'late_payment' }), 'late'],
    ['a payment without a workspace', unattached({ invoiceId: 'none' }), 'every'],
    ['a paid signup', unprovisioned({ invoiceId: 'none' }), 'every'],
    [
      'a payment that fits nothing',
      unmatched({ invoiceId: 'none', reason: 'other_purchase' }),
      'every',
    ],
    ['an unknown state', duplicate({ invoiceId: 'none', state: 'new' }), 'decide'],
  ])('of %s never calls "none" an invoice', async (_, alert, which) => {
    await draw(alert);
    expect(slot('billing-next')).toContain(b(`refundUnknown.${which}`));
    expect(document.body.textContent).not.toMatch(/\bnone\b/);
    expect(document.querySelector('[data-id="invoiceId"] dd')?.textContent).toBe(b('notKnown'));
    expect(document.querySelectorAll('[data-id="invoiceId"] button')).toHaveLength(0);
  });

  it('says that the workspace is not known, and is silent about one that has its link', async () => {
    const workspace = () => document.querySelector('[data-id="workspace"] dd')?.textContent;
    await draw(unattached({ tenantId: 'none' }, { subjectId: 'none' }));
    expect(workspace()).toBe(b('notKnown'));
    await draw(unattached());
    expect(workspace()).toBeUndefined();
  });

  it('does not ask to acknowledge what somebody has acknowledged, but still to close it', async () => {
    const taken = { acknowledgedAt: AT, acknowledgedBy: 'staff-2' };
    // Not one a person closes: as the server says it, and without its word.
    for (const resolvable of [{ resolvable: false }, { resolvable: undefined }] as const) {
      const said = resolvable as Partial<AlertEntry>;
      await draw(duplicate({}, { ...taken, ...said }));
      expect(slot('billing-next')).toBe(refund('second'));
      await draw(unattached({ invoiceId: 'none' }, { ...taken, ...said }));
      expect(slot('billing-next')).toBe(
        `${b('billing_unattached.next.workspace_closed')} ${b('refundUnknown.every')}`,
      );
      await draw(unmatched({}, { ...said }));
      expect(slot('billing-next')).toBe(`${b('billing_unmatched.next.other_reference')} ${ack()}`);
    }
    await draw(duplicate({}, taken));
    expect(slot('billing-next')).toBe(`${refund('second')} ${close()}`);
  });

  it('says what the runbook says of each reason', async () => {
    await draw(unprovisioned());
    expect(slot('billing-next')).toMatch(
      /look first whether they already have a workspace at that address.*paid twice: tell them so, not to sign up again/,
    );
    for (const reason of ['unknown_signup', 'other_subscription', 'other_purchase']) {
      await draw(unmatched({ reason }));
      expect(slot('billing-next'), reason).toMatch(
        /look first whether they have signed up again and have their workspace.*they can sign up again/,
      );
    }
    expect(slot('billing-what')).toContain('It can be an honest customer');
    await draw(duplicate({ kind: 'late_payment' }));
    expect(slot('billing-next')).toContain(
      'If it was owed, refund nothing and say so in the note.',
    );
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

  it('leads to the customer, and offers to acknowledge and to close, each with what it means', async () => {
    const { row } = await open(duplicate());
    expect(row.textContent).toContain(refund('second'));
    // The words of the page stand for the server's, which would name an invoice "none".
    expect(row.textContent).not.toContain('The text of the server');
    expect(hrefs(row)).toEqual(['/tenants/t1?tab=health']);
    const names = [...row.querySelectorAll('button')].slice(1).map((el) => el.textContent);
    expect(names).toEqual([
      b('copy'),
      b('copy'),
      b('copy'),
      tx('alerts.acknowledge'),
      tx('alerts.close.button'),
    ]);
    const means = (name: string) => {
      const described = button(row, name).getAttribute('aria-describedby');
      return document.getElementById(described as string)?.textContent;
    };
    expect(means(tx('alerts.acknowledge'))).toBe(tx('alerts.close.acknowledgeMeans'));
    expect(means(tx('alerts.close.button'))).toBe(tx('alerts.close.means'));
  });

  it('that nobody can close is only acknowledged, and nothing promises more', async () => {
    const { row } = await open(duplicate({ state: 'not_cancelled_yet' }));
    expect(buttonsIn(row, tx('alerts.close.button'))).toHaveLength(0);
    const described = button(row, tx('alerts.acknowledge')).getAttribute('aria-describedby');
    expect(document.getElementById(described as string)?.textContent).toBe(b('acknowledgeMeans'));
    expect(row.textContent).toContain(b('stays.not_cancelled_yet'));
    expect(row.textContent).not.toMatch(/with a note/);
  });

  it.each([
    ['a paid signup', unprovisioned(), 'alerts.about.signup'],
    ['a payment that fits no signup', unmatched(), 'alerts.about.payment'],
  ])(
    'has no link for %s: no page shows a signup, its id can be copied',
    async (_, alert, about) => {
      const { row } = await open(alert);
      expect(hrefs(row)).toEqual([]);
      expect(row.textContent).toContain(tx(about));
      const signup = row.querySelector('[data-id="signupId"]') as HTMLElement;
      expect(signup.querySelector('code')?.textContent).toBe('signup-1');
      expect(signup.querySelectorAll('button')).toHaveLength(1);
    },
  );

  it('makes no link of a workspace that is called "none", and asks nobody for its name', async () => {
    const { staff, row } = await open(unattached({ tenantId: 'none' }, { subjectId: 'none' }));
    expect(hrefs(row)).toEqual([]);
    expect(row.textContent).not.toMatch(/\bnone\b/);
    expect(staff.count('tenants.get') + staff.count('tenants.list')).toBe(0);
  });

  it.each([
    ['a second subscription', duplicate()],
    ['a payment without a workspace', unattached()],
    ['a paid signup', unprovisioned()],
    ['a payment that fits no signup', unmatched()],
  ])(
    'says of %s who closed it: staff, with the way to the log, or the system',
    async (_, alert) => {
      const { row } = await open(byStaff(alert));
      const by = (el: HTMLElement) => el.querySelector('[data-slot="closed-by"]')?.textContent;
      const log = (el: HTMLElement) =>
        el.querySelector('[data-slot="closed-by-staff"]')?.textContent;
      expect(row.textContent).toContain(
        tx('alerts.resolvedAt', { time: 'Dec 23, 2026, 10:00:00 AM' }),
      );
      expect(by(row)).toBe(tx('alerts.closedBy.staff'));
      expect(log(row)).toBe(tx('alerts.closedByStaff', { entry: 'alert:b1' }));
      expect(buttonsIn(row, tx('alerts.acknowledge'))).toHaveLength(0);
      await page?.unmount();
      const again = await open({ ...alert, ...CLOSED });
      expect(by(again.row)).toBe(tx('alerts.closedBy.system'));
      expect(log(again.row)).toBeUndefined();
    },
  );

  it('says what to do also to a reader who may not acknowledge', async () => {
    const { row } = await open(unattached(), ['fleet.read']);
    expect(row.textContent).toContain(b('billing_unattached.next.workspace_closed'));
    expect(buttonsIn(row, tx('alerts.acknowledge'))).toHaveLength(0);
  });
});

describe('the button "Close with a note"', () => {
  const EVERY: AlertEntry[] = [
    ...['cancelled', 'not_cancelled_yet', 'kept', 'brand_new'].flatMap((state) => [
      duplicate({ state }),
      duplicate({ state, kind: 'late_payment' }, { code: 'billing_duplicate_late' }),
    ]),
    ...['workspace_closed', 'other_customer', 'customer_of_another_workspace', 'sold'].map(
      (reason) => unattached({ reason }),
    ),
    ...['address_taken', 'failed', 'sold'].map((reason) => unprovisioned({ reason })),
    ...['other_reference', 'unknown_signup', 'other_subscription', 'other_purchase', 'sold'].map(
      (reason) => unmatched({ reason }),
    ),
    unmatched({ signupId: 'none' }, { subjectId: null }),
    ...['refused', 'no_answer', 'back_refused', 'back_no_answer', 'ends_too_early', 'sold'].map(
      (reason) => endRefused({ reason }),
    ),
    // No payment at all: the page asks the server's word alone.
    alertOf('jobs_failing'),
  ];
  const none = { data: [], error: null, isError: false, refetch: () => {}, staleSince: null };
  const nothing = () => {};
  const view = (alert: AlertEntry, mayManage: boolean): AlertsViewProps => ({
    filter: { state: 'all', severity: null },
    onFilter: nothing,
    list: {
      ...none,
      data: [{ alert, customer: null, acknowledgedBy: null, closedBy: null, place: null }],
    },
    more: null,
    openId: alert.id,
    onOpen: nothing,
    linked: null,
    onLookAgain: nothing,
    mayManage,
    acknowledging: false,
    onAcknowledge: nothing,
    closing: {
      item: null,
      asking: false,
      done: false,
      busy: false,
      noteProblem: undefined,
      problem: undefined,
      over: false,
      min: 3,
      max: 500,
      onAsk: nothing,
      onClose: nothing,
      onSend: nothing,
    },
    checks: none,
    run: {
      asking: false,
      busy: false,
      problem: undefined,
      onAsk: nothing,
      onClose: nothing,
      onRun: nothing,
    },
    onNavigate: nothing,
  });

  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
    [undefined, true],
    [undefined, false],
  ])(
    'follows the server alone: resolvable %s, with alerts.manage %s, for every rule, state and reason',
    async (resolvable, mayManage) => {
      for (const { resolvable: _, ...alert } of EVERY) {
        const said = { ...alert, ...(resolvable === undefined ? {} : { resolvable }) };
        for (const drawn of [
          said,
          { ...said, acknowledgedAt: AT, acknowledgedBy: 'staff-2' },
          { ...said, resolvedAt: AT },
        ]) {
          await page?.unmount();
          page = await mount(<AlertsView {...view(drawn, mayManage)} />);
          const what = JSON.stringify([drawn.code, drawn.params, drawn.resolvedAt]);
          const row = document.querySelector('[data-alert="b1"]') as HTMLElement;
          const shown = resolvable === true && mayManage && drawn.resolvedAt === null;
          expect(buttonsIn(row, tx('alerts.close.button')).length, what).toBe(shown ? 1 : 0);
          const open = mayManage && drawn.resolvedAt === null && drawn.acknowledgedAt === null;
          expect(buttonsIn(row, tx('alerts.acknowledge')).length, what).toBe(open ? 1 : 0);
        }
      }
    },
  );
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
    // The sentence leads to the alert: there is no button here that closes it.
    expect(part()?.textContent).toContain(`${refund('second')} ${b('thenCloseThere')}`);
    expect(buttonsIn(document.body, tx('alerts.close.button'))).toHaveLength(0);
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

describe('the end of an older subscription that Stripe does not have right', () => {
  const e = (key: string, values: Record<string, unknown> = {}) =>
    b(`billing_end_refused.${key}`, values);

  it.each(['refused', 'no_answer', 'back_refused', 'back_no_answer', 'ends_too_early'])(
    'open, %s: what happened, what to do and the subscription as a fact',
    async (reason) => {
      await draw(endRefused({ reason }));
      expect(slot('billing-what')).toBe(e(`cause.${reason}`));
      expect(slot('billing-next')).toBe(`${e(`next.${reason}`)} ${e('keepDebt')} ${e('closes')}`);
      expect(document.querySelector('[data-id="subscriptionId"] code')?.textContent).toBe('sub_2');
      expect(document.querySelectorAll('[data-id]')).toHaveLength(1);
      // No text of the server and no raw value.
      const drawn = document.querySelector('[data-slot="billing-alert"]')?.textContent ?? '';
      expect(drawn).not.toContain('The text of the server');
      expect(drawn).not.toContain(reason.includes('_') ? reason : 'none');
    },
  );

  it('names the code of Stripe, and shows a reason it does not know as it came', async () => {
    await draw(endRefused({ code: 'resource_missing' }));
    expect(slot('billing-what')).toBe(
      `${e('cause.refused')} ${e('code', { code: 'resource_missing' })}`,
    );
    await draw(endRefused({ reason: 'sold' }));
    expect(slot('billing-what')).toBe(
      `${e('cause.other')} ${b('unknownCause', { cause: 'sold' })}`,
    );
    expect(slot('billing-next')).toBe(`${e('next.other')} ${e('keepDebt')} ${e('closes')}`);
  });

  it('closed by itself: nothing is left to do', async () => {
    await draw(endRefused({}, CLOSED));
    expect(slot('billing-next')).toBe(b('nothingToDo'));
  });

  it('closed by staff: says so, and nothing of money returned', async () => {
    await draw(byStaff(endRefused()));
    expect(slot('billing-next')).toBe(e('closedByStaff'));
    expect(slot('billing-next')).not.toContain('returned');
  });

  it('on the alerts page it is acknowledged or closed with a note, without raw details', async () => {
    staffApi(
      {
        'alerts.list': { items: [endRefused()], nextCursor: null },
        'alerts.acknowledge': endRefused(),
        'isolation.checks': { items: [], nextCursor: null },
        'tenants.list': { tenants: [{ id: 't1', name: 'Globex' }], total: 1, nextCursor: null },
      },
      ['tenants.read', 'fleet.read', 'alerts.manage'],
    );
    page = await renderStaff('/alerts?id=b1');
    await until(() => expect(document.querySelector('[data-alert="b1"]')).not.toBeNull());
    await settle();
    const row = document.querySelector('[data-alert="b1"]') as HTMLElement;
    expect(document.querySelector('[data-slot="alert-details"]')).toBeNull();
    const described = button(row, tx('alerts.acknowledge')).getAttribute('aria-describedby');
    expect(document.getElementById(described as string)?.textContent).toBe(e('acknowledgeMeans'));
    // Said after it too: it can also close by itself.
    await click(button(row, tx('alerts.acknowledge')));
    await until(() => expect(document.body.textContent).toContain(e('acknowledged')));
    await click(button(row, tx('alerts.close.button')));
    // No payment is to be settled first: the general question.
    expect(document.body.textContent).toContain(tx('alerts.close.settled'));
    expect(slot('close-look')).toBe('');
  });
});
