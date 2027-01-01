// The money of one workspace against a fake staff API: every part of the answer, and the four money
// actions with what is sent, when, and what a refusal or a lost answer shows.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  get: vi.fn(),
  list: vi.fn(),
  adjust: vi.fn(),
  refund: vi.fn(),
  setTenant: vi.fn(),
  feesList: vi.fn(),
  tenant: vi.fn(),
}));

vi.mock('../../api', () => ({
  api: {
    advertisingFunds: {
      fees: { list: fake.feesList, setTenant: fake.setTenant },
      funds: { get: fake.get, list: fake.list, adjust: fake.adjust, refund: fake.refund },
    },
  },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ permissions: fake.permissions }),
  }),
  tenantQuery: (tenantId: string) => ({
    queryKey: ['tenants', 'get', tenantId],
    queryFn: fake.tenant,
  }),
  errorCode: (error: { code?: string } | null) => error?.code,
  issuesOf: (error: { data?: { issues?: unknown[] } } | null) => error?.data?.issues ?? [],
  signOut: async () => {},
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useRouter: () => ({ history: { push: () => {} } }),
}));

const { MoneyTenantPage } = await import('./tenant');

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

const TENANT = '0190a000-0000-7000-8000-000000000001';
const AT = '2026-12-01T10:00:00.000Z';

const refund = (id: string, state: 'sending' | 'waiting' | 'failed') => ({
  id,
  chargeId: 'ch1',
  via: 'credit_note' as const,
  cause: 'stopped' as const,
  state,
  mediaMinor: 1000,
  feeMinor: 100,
  taxMinor: 210,
  refundMinor: 1310,
  creditMinor: 0,
  currency: 'EUR',
  errorCode: state === 'failed' ? 'card_expired' : null,
  stripeCreditNoteId: `cn_${id}`,
  stripeRefundId: null,
  createdAt: AT,
});

const overview = (over: Record<string, unknown> = {}) => ({
  budgetMinor: 50_000,
  wantedMinor: 60_000,
  nextBudgetMinor: 40_000,
  nextFrom: '2027-01',
  currency: 'EUR',
  feeBp: 1500,
  feeSource: 'tenant',
  agreedAt: AT,
  renew: true,
  stoppedAt: null,
  refundAfter: null,
  refundableMinor: 2500,
  ledger: {
    receivedMinor: 100_000,
    spentMinor: 30_000,
    leftMinor: 70_000,
    absorbedMinor: 5,
    feeMinor: 15_000,
    taxMinor: 21_000,
    currency: 'EUR',
  },
  charges: [
    {
      id: 'c1',
      purpose: 'renewal',
      state: 'failed',
      throughMonth: '2027-01',
      budgetMinor: 50_000,
      mediaMinor: 20_000,
      feeMinor: 3000,
      feeBp: 1500,
      taxMinor: null,
      currency: 'EUR',
      tries: 2,
      nextAt: AT,
      errorCode: 'card_declined',
      stripeInvoiceId: 'in_1',
      createdAt: AT,
    },
  ],
  refunds: [refund('r1', 'waiting'), refund('r2', 'failed')],
  alarms: [],
  ...over,
});

const row = (id: string, kind: string, over: Record<string, unknown> = {}) => ({
  id,
  kind,
  isMarker: false,
  mediaMinor: 100,
  feeMinor: 0,
  taxMinor: 0,
  currency: 'EUR',
  accountId: null,
  day: '2026-12-01',
  chargeId: null,
  note: null,
  createdAt: AT,
  ...over,
});

const KINDS = {
  received: 'Payment',
  spent: 'Spent',
  corrected: 'Spending corrected',
  refunded: 'Paid back',
  disputed: 'Dispute',
  absorbed: 'Carried by us',
  adjusted: 'Correction',
  shared: 'Lead finding',
};

let host: HTMLElement;
let root: Root;
let client: QueryClient;

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function render(): Promise<void> {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <MoneyTenantPage tenantId={TENANT} />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  await settle();
}

const one = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const button = (text: string, within: ParentNode = document): HTMLButtonElement => {
  const found = [...within.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!found) throw new Error(`no button "${text}"`);
  return found;
};
async function click(element: HTMLElement): Promise<void> {
  await act(async () => element.click());
  await settle();
}
/** Two clicks before anything is drawn again. */
async function doubleClick(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.click();
    element.click();
  });
  await settle();
}
async function type(selector: string, value: string): Promise<void> {
  const element = one<HTMLInputElement | HTMLSelectElement>(selector);
  const proto = Object.getPrototypeOf(element) as object;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(element, value);
    const event = element.tagName === 'SELECT' ? 'change' : 'input';
    element.dispatchEvent(new Event(event, { bubbles: true }));
  });
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const confirm = () => one<HTMLButtonElement>('[role="dialog"] [data-slot="confirm"]');
const fact = (name: string) => one(`[data-fact="${name}"] dd`).textContent;
const toast = () => one('[data-slot="toast"]').textContent;
const WRITES = [fake.adjust, fake.refund, fake.setTenant];
const sent = () => WRITES.reduce((sum, call) => sum + call.mock.calls.length, 0);

/** The second argument of a call that books money: the id of its request. */
const WITH_ID = { context: { requestId: expect.stringMatching(/^[0-9a-f-]{36}$/) } };
const idOf = (call: typeof fake.adjust, n: number): string =>
  call.mock.calls[n]?.[1]?.context.requestId;

async function correct(amount: string, reason = 'goodwill'): Promise<void> {
  await click(button('Correct'));
  await type('#money-amount', amount);
  await type('#money-reason', reason);
}

beforeEach(() => {
  fake.permissions = ['advertising.read', 'advertising.money', 'tenants.read'];
  fake.get.mockReset().mockImplementation(async () => overview());
  fake.list.mockReset().mockResolvedValue({ rows: [], nextCursor: null });
  fake.adjust.mockReset().mockResolvedValue({ leftMinor: 70_500 });
  fake.refund.mockReset().mockResolvedValue({ refundMinor: 2400 });
  fake.setTenant.mockReset().mockImplementation(async (input) => input);
  fake.feesList.mockReset().mockResolvedValue({
    plans: [{ planKey: 'pro', feeBp: 1000, setAt: null }],
  });
  fake.tenant.mockReset().mockResolvedValue({ name: 'Acme', planKey: 'pro', status: 'active' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  client.clear();
  document.body.innerHTML = '';
});

describe('money of a workspace', () => {
  it('shows the budget, the fee with its source, the totals and the unfinished charge', async () => {
    await render();
    expect(host.querySelector('h1')?.textContent).toBe('Money of Acme');
    expect(fact('budget')).toBe('€500.00');
    expect(fact('wanted')).toBe('€600.00');
    expect(fact('next')).toBe('€400.00 from 2027-01');
    expect(fact('currency')).toBe('EUR');
    expect(fact('fee-rate')).toBe('15 %, own fee');
    expect(fact('renewal')).toBe('Renews each month');
    expect(fact('refund-after')).toBe('None');
    expect(['received', 'spent', 'left', 'absorbed', 'fee', 'tax'].map(fact)).toEqual([
      '€1,000.00',
      '€300.00',
      '€700.00',
      '€0.05',
      '€150.00',
      '€210.00',
    ]);
    const charge = one('[data-charge="c1"]').textContent;
    for (const part of [
      'Renewal · failed',
      'Pays up to 2027-01',
      'Advertising: €200.00',
      'Fee: €30.00 (15 %)',
      'Tax: not worked out yet',
      '2 tries',
      'Code: card_declined',
      'in_1',
    ]) {
      expect(charge).toContain(part);
    }
  });

  it('shows waiting and failed refunds, the failed one with its code and "Try again"', async () => {
    await render();
    const waiting = one('[data-refund="r1"]');
    expect(waiting.textContent).toContain('Waiting');
    expect(waiting.querySelector('button')).toBeNull();
    const failed = one('[data-refund="r2"]');
    expect(failed.textContent).toContain('Failed');
    expect(failed.textContent).toContain('Code: card_expired');
    expect(failed.textContent).toContain('To the card: €13.10');
    expect(button('Try again', failed).getAttribute('aria-disabled')).toBeNull();
  });

  it('shows first which alarms of invoices stand, and no such part without one', async () => {
    await render();
    expect(host.querySelector('[data-slot="money-alarms"]')).toBeNull();

    act(() => root.unmount());
    client.clear();
    root = createRoot(host);
    fake.get.mockResolvedValue(
      overview({
        alarms: [
          { code: 'invoice_mismatch', invoiceId: 'in_7' },
          { code: 'paid_without_money', invoiceId: 'in_8' },
        ],
      }),
    );
    await render();
    const part = one('[data-slot="money-alarms"]');
    expect(part.querySelector('h2')?.textContent).toBe('Needs a person');
    const shown = [...part.querySelectorAll('[data-alarm]')].map((li) => li.textContent);
    expect(shown).toHaveLength(2);
    expect(shown[0]).toMatch(/does not fit the charge.*in_7$/);
    expect(shown[1]).toMatch(/no money for it is there.*in_8$/);
    expect(host.querySelector('section')).toBe(part);
  });

  it('labels every kind, "shared" as Lead finding and a marker not as a correction', async () => {
    fake.list.mockResolvedValue({
      rows: [
        ...Object.keys(KINDS).map((kind) => row(kind, kind)),
        row('marker', 'adjusted', { isMarker: true, note: 'key_off', mediaMinor: 0 }),
        row('new', 'brand_new'),
      ],
      nextCursor: null,
    });
    await render();
    const label = (id: string) => one(`[data-row="${id}"] [data-slot="kind"]`).textContent;
    expect(Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, label(kind)]))).toEqual(
      KINDS,
    );
    expect(label('marker')).toBe('Note');
    expect(label('new')).toBe('brand_new');
  });

  it('loads more rows after the last one', async () => {
    fake.list.mockImplementation(async ({ cursor }) =>
      cursor
        ? { rows: [row('older', 'spent')], nextCursor: null }
        : { rows: [row('newer', 'received')], nextCursor: 'newer' },
    );
    await render();
    await click(button('Load more'));
    expect(fake.list.mock.calls.map(([input]) => input)).toEqual([
      { tenantId: TENANT, limit: 50 },
      { tenantId: TENANT, limit: 50, cursor: 'newer' },
    ]);
    expect([...host.querySelectorAll('[data-row]')].map((r) => r.getAttribute('data-row'))).toEqual(
      ['newer', 'older'],
    );
    expect(() => button('Load more')).toThrow();
  });

  it('shows a closed workspace with its feature off like any other', async () => {
    fake.tenant.mockResolvedValue({
      name: 'Gone',
      planKey: 'pro',
      status: 'closed',
      features: [],
    });
    fake.get.mockResolvedValue(overview({ stoppedAt: AT, renew: false, refundAfter: AT }));
    await render();
    expect(host.textContent).toContain('Money of Gone');
    expect(host.textContent).toContain('Closed');
    expect(fact('renewal')).toContain('Stopped on');
    expect(button('Pay back what is left').getAttribute('aria-disabled')).toBeNull();
    expect(button('Correct')).toBeDefined();
  });

  it('shows loading, empty, not found and a failed ledger', async () => {
    fake.get.mockReturnValue(new Promise(() => {}));
    fake.list.mockReturnValue(new Promise(() => {}));
    await render();
    expect(host.querySelectorAll('[role="status"]')[0]?.textContent).toBe('Loading…');
    expect(one('[data-slot="money-ledger"] [role="status"]').textContent).toBe('Loading…');

    act(() => root.unmount());
    client.clear();
    root = createRoot(host);
    fake.get.mockResolvedValue(
      overview({
        budgetMinor: null,
        currency: null,
        charges: [],
        refunds: [],
        ledger: { ...overview().ledger, currency: null },
      }),
    );
    fake.list.mockRejectedValue(new Error('down'));
    await render();
    for (const text of [
      'No money has been booked yet.',
      'No charge is open.',
      'No refund is waiting or failed.',
      'The ledger could not be loaded.',
    ]) {
      expect(host.textContent).toContain(text);
    }
    expect(fact('budget')).toBe('None');

    act(() => root.unmount());
    client.clear();
    root = createRoot(host);
    fake.get.mockRejectedValue({ code: 'NOT_FOUND' });
    await render();
    expect(one('[role="alert"]').textContent).toBe('There is no such workspace.');
  });

  it('asks for nothing without advertising.read', async () => {
    fake.permissions = ['tenants.read'];
    await render();
    expect(host.textContent).toContain('Your role may not see advertising money.');
    for (const call of [fake.get, fake.list, fake.tenant, fake.feesList]) {
      expect(call).not.toHaveBeenCalled();
    }
  });

  it('offers no action to a role that only reads, and names the workspace by its id', async () => {
    // What the role `support` holds, without `tenants.read`.
    fake.permissions = ['advertising.read'];
    await render();
    expect(host.querySelector('h1')?.textContent).toBe(`Money of ${TENANT}`);
    expect(host.querySelectorAll('button')).toHaveLength(0);
    expect(fake.tenant).not.toHaveBeenCalled();
    expect(fake.feesList).not.toHaveBeenCalled();
  });
});

describe('money of a workspace: actions', () => {
  it('sends nothing before the confirmation, nor after Cancel', async () => {
    await render();
    await correct('5');
    expect(sent()).toBe(0);
    await click(button('Cancel', dialog() as HTMLElement));
    for (const open of ['Pay back what is left', 'Edit fee', "Back to the plan's fee"]) {
      await click(button(open));
      expect(dialog()).not.toBeNull();
      await click(button('Cancel', dialog() as HTMLElement));
    }
    await click(button('Try again'));
    await click(button('Cancel', dialog() as HTMLElement));
    expect(sent()).toBe(0);
  });

  it('corrects once for one confirmation, also with a double click, up and down', async () => {
    await render();
    await correct('5.29');
    expect(dialog()?.textContent).toContain(
      '€5.29 (EUR) is added to the advertising money of Acme.',
    );
    fake.get.mockClear();
    fake.list.mockClear();
    await doubleClick(confirm());
    expect(fake.adjust.mock.calls).toEqual([
      [{ tenantId: TENANT, mediaMinor: 529, reason: 'goodwill' }, WITH_ID],
    ]);
    expect(dialog()).toBeNull();
    expect(fake.get).toHaveBeenCalled();
    expect(fake.list).toHaveBeenCalled();
    expect(toast()).toBe('Correction booked. Left now: €705.00.');

    await correct('0.01', '  typo ');
    await type('#money-direction', 'down');
    expect(dialog()?.textContent).toContain('€0.01 (EUR) is taken out of');
    await click(confirm());
    expect(fake.adjust.mock.calls[1]).toEqual([
      { tenantId: TENANT, mediaMinor: -1, reason: 'typo' },
      WITH_ID,
    ]);
    // Another correction is another request.
    expect(idOf(fake.adjust, 1)).not.toBe(idOf(fake.adjust, 0));
  });

  it('keeps the button off while the call runs and the dialog open', async () => {
    let answer = (_: { leftMinor: number }) => {};
    fake.adjust.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render();
    await correct('1');
    await click(confirm());
    expect(confirm().disabled).toBe(true);
    await click(button('Cancel', dialog() as HTMLElement));
    expect(dialog()).not.toBeNull();
    await act(async () => answer({ leftMinor: 1 }));
    await settle();
    expect(dialog()).toBeNull();
    expect(fake.adjust).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['booked', async () => ({ leftMinor: 1 }), 1],
    ['cancelled after a lost answer', () => Promise.reject(new TypeError('Failed to fetch')), 1],
    ['cancelled', null, 0],
  ])('sends nothing from a dialog that fades out: %s', async (_, answer, calls) => {
    // The browser keeps the content for its closing animation; here the animation never ends.
    const real = window.getComputedStyle.bind(window);
    const style = vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (element, pseudo) =>
        new Proxy(real(element, pseudo), {
          get: (target, key) =>
            key === 'animationName'
              ? (element.getAttribute('data-state') ?? 'none')
              : Reflect.get(target, key, target),
        }),
    );
    try {
      if (answer) fake.adjust.mockImplementation(answer);
      await render();
      await correct('5');
      const pressed = confirm();
      if (answer) await click(pressed);
      if (dialog()?.getAttribute('data-state') !== 'closed') {
        await click(button('Cancel', dialog() as HTMLElement));
      }
      expect(dialog()?.getAttribute('data-state')).toBe('closed');
      expect(pressed.isConnected).toBe(true);
      expect(pressed.disabled).toBe(true);
      pressed.disabled = false;
      await click(pressed);
      expect(fake.adjust).toHaveBeenCalledTimes(calls);
    } finally {
      style.mockRestore();
    }
  });

  it('takes no amount or reason the server would refuse', async () => {
    await render();
    for (const [amount, reason] of [
      ['0', 'goodwill'],
      ['-1', 'goodwill'],
      ['1.234', 'goodwill'],
      ['abc', 'goodwill'],
      ['1', 'ab'],
      ['1', 'x'.repeat(501)],
    ] as const) {
      await correct(amount, reason);
      expect(confirm().disabled, `${amount} ${reason.length}`).toBe(true);
      await click(button('Cancel', dialog() as HTMLElement));
    }
  });

  it.each([
    ['JPY', '1500', 1500, null],
    ['EUR', '0,29', 29, null],
    ['KWD', '1.001', 1001, '1.0001'],
  ])('sends exact minor units of %s', async (currency, typed, minor, tooFine) => {
    fake.get.mockResolvedValue(overview({ currency }));
    await render();
    if (tooFine) {
      await correct(tooFine);
      expect(confirm().disabled).toBe(true);
      await click(button('Cancel', dialog() as HTMLElement));
    }
    await correct(typed);
    await click(confirm());
    expect(fake.adjust.mock.calls[0]?.[0]).toMatchObject({ mediaMinor: minor });
  });

  it('asks for the currency of a first correction and sends it only then', async () => {
    fake.get.mockResolvedValue(overview({ currency: null }));
    await render();
    await correct('10');
    expect(confirm().disabled).toBe(true);
    await type('#money-currency', 'CHF');
    fake.adjust.mockRejectedValueOnce({
      code: 'VALIDATION',
      data: { issues: [{ path: 'currency', code: 'invalid_value' }] },
    });
    await click(confirm());
    expect(one('#money-currency-error').textContent).toBe(
      'The server did not accept this currency.',
    );
    expect(one('#money-currency').getAttribute('aria-describedby')).toBe('money-currency-error');
    await click(confirm());
    expect(fake.adjust.mock.calls[1]?.[0]).toEqual({
      tenantId: TENANT,
      mediaMinor: 1000,
      reason: 'goodwill',
      currency: 'CHF',
    });
  });

  it('says that the workspace has another currency now, when someone else gave it one', async () => {
    fake.get.mockResolvedValue(overview({ currency: null }));
    await render();
    await correct('10');
    await type('#money-currency', 'CHF');
    fake.adjust.mockRejectedValueOnce({
      code: 'VALIDATION',
      data: { issues: [{ path: 'currency', code: 'invalid_value' }] },
    });
    fake.get.mockResolvedValue(overview({ currency: 'EUR' }));
    await click(confirm());
    expect(document.querySelector('#money-currency')).toBeNull();
    expect(one('#money-currency-error').textContent).toBe(
      'The currency of this workspace is now EUR. Check the amount.',
    );
    expect(one('#money-amount').getAttribute('aria-describedby')).toBe('money-currency-error');
    expect(dialog()?.textContent).toContain('€10.00 (EUR) is added');
  });

  it('says both refusals in words and keeps the dialog', async () => {
    await render();
    fake.adjust.mockRejectedValue({ code: 'CONFLICT', data: { reason: 'below_zero' } });
    await correct('900');
    await type('#money-direction', 'down');
    await click(confirm());
    expect(dialog()?.textContent).toContain('This would take out more than is left.');
    await click(button('Cancel', dialog() as HTMLElement));

    fake.refund.mockRejectedValue({ code: 'CONFLICT', data: { reason: 'spend_open' } });
    fake.get.mockClear();
    await click(button('Pay back what is left'));
    await click(confirm());
    expect(dialog()?.textContent).toContain('Spending may still come in');
    expect(fake.get).toHaveBeenCalled();
    expect(toast()).toBe('');
  });

  it.each([
    ['a network error', new TypeError('Failed to fetch')],
    ['an internal error', { code: 'INTERNAL_SERVER_ERROR' }],
  ])('sends no correction again by itself after %s and says it may be booked', async (_, error) => {
    fake.adjust.mockRejectedValue(error);
    await render();
    await correct('5');
    fake.list.mockClear();
    await click(confirm());
    expect(dialog()?.textContent).toContain('No clear answer came back');
    expect(fake.list).toHaveBeenCalled();
    await settle();
    expect(fake.adjust).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-slot="money-unknown"]')).toBeNull();
    await click(button('Cancel', dialog() as HTMLElement));
    expect(dialog()).toBeNull();
    expect(one('[data-slot="money-unknown"]').textContent).toContain('may have been booked');
  });

  it('books once when the answer was lost and the button is pressed again', async () => {
    // The server as it is: it books, once for each request id, and the first answer is lost.
    const booked = new Map<string, number>();
    fake.adjust.mockImplementation(async ({ mediaMinor }, options) => {
      const id = options?.context?.requestId ?? `made-${fake.adjust.mock.calls.length}`;
      if (!booked.has(id)) booked.set(id, mediaMinor);
      if (fake.adjust.mock.calls.length === 1) throw new TypeError('Failed to fetch');
      return { leftMinor: 70_000 + mediaMinor };
    });
    await render();
    await correct('5');
    await click(confirm());
    // What was sent cannot be changed: the same id with another amount would book nothing.
    for (const field of ['direction', 'amount', 'reason']) {
      expect(one<HTMLInputElement>(`#money-${field}`).disabled, field).toBe(true);
    }
    expect(dialog()?.textContent).toContain('booked only once');
    await click(confirm());
    expect(fake.adjust).toHaveBeenCalledTimes(2);
    expect([...booked.values()]).toEqual([500]);
    expect(idOf(fake.adjust, 1)).toBe(idOf(fake.adjust, 0));
    expect(dialog()).toBeNull();
    expect(host.querySelector('[data-slot="money-unknown"]')).toBeNull();
    expect(toast()).toBe('Correction booked. Left now: €705.00.');

    // The next correction starts anew, with free fields and an id of its own.
    await correct('5');
    expect(one<HTMLInputElement>('#money-amount').disabled).toBe(false);
    await click(confirm());
    expect([...booked.values()]).toEqual([500, 500]);
  });

  // The work is a staff task (T12HS08c): it was begun and broke off, or is still going on.
  it.each(['task_interrupted', 'task_pending'])(
    'says after %s that it may have been done, keeps the fields and sends the same id',
    async (reason) => {
      fake.adjust.mockRejectedValueOnce({ code: 'CONFLICT', data: { reason, fields: ['t1'] } });
      await render();
      await correct('5');
      await click(confirm());
      expect(one('[role="dialog"] [role="alert"]').textContent).toContain(
        'No clear answer came back',
      );
      expect(dialog()?.textContent).toContain('booked only once');
      for (const field of ['direction', 'amount', 'reason']) {
        expect(one<HTMLInputElement>(`#money-${field}`).disabled, field).toBe(true);
      }
      await settle();
      expect(fake.adjust).toHaveBeenCalledTimes(1);
      await click(confirm());
      expect(fake.adjust).toHaveBeenCalledTimes(2);
      expect(fake.adjust.mock.calls[1]).toEqual(fake.adjust.mock.calls[0]);
      expect(idOf(fake.adjust, 0)).toMatch(/^[0-9a-f-]{36}$/);
      expect(dialog()).toBeNull();

      // A payment back says so too, and keeps its id.
      fake.refund.mockRejectedValue({ code: 'CONFLICT', data: { reason } });
      await click(button('Pay back what is left'));
      await click(confirm());
      await click(confirm());
      expect(dialog()?.textContent).toContain('No clear answer came back');
      expect(idOf(fake.refund, 1)).toBe(idOf(fake.refund, 0));
    },
  );

  it.each(['NOT_FOUND', 'FORBIDDEN', 'UNAUTHENTICATED'])(
    'says after a repeat that got %s that it may have been done, and after a first call that it was refused',
    async (code) => {
      fake.adjust.mockRejectedValueOnce({ code }).mockRejectedValueOnce({ code, staffTask: 't1' });
      await render();
      await correct('5');
      await click(confirm());
      const said = () => one('[role="dialog"] [role="alert"]').textContent;
      expect(said()).not.toContain('No clear answer');
      expect(one<HTMLInputElement>('#money-amount').disabled).toBe(false);
      await click(confirm());
      expect(said()).toContain('No clear answer came back');
      expect(one<HTMLInputElement>('#money-amount').disabled).toBe(true);
      await click(confirm());
      expect(fake.adjust).toHaveBeenCalledTimes(3);
      expect(fake.adjust.mock.calls[2]).toEqual(fake.adjust.mock.calls[1]);
    },
  );

  it.each(['background_off', 'task_expired', 'deletion_running', 'deletion_begun'])(
    'says after %s that it was refused, and leaves the fields free',
    async (reason) => {
      fake.adjust.mockRejectedValueOnce({ code: 'CONFLICT', data: { reason } });
      await render();
      await correct('5');
      await click(confirm());
      expect(one('[role="dialog"] [role="alert"]').textContent).not.toContain('No clear answer');
      for (const field of ['direction', 'amount', 'reason']) {
        expect(one<HTMLInputElement>(`#money-${field}`).disabled, field).toBe(false);
      }
      await click(button('Cancel', dialog() as HTMLElement));
      expect(host.querySelector('[data-slot="money-unknown"]')).toBeNull();
    },
  );

  it('a refusal after a lost answer keeps the fields and the warning', async () => {
    fake.adjust
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce({ code: 'CONFLICT', data: { reason: 'below_zero' } });
    await render();
    await correct('5');
    await click(confirm());
    await click(confirm());
    expect(dialog()?.textContent).toContain('This would take out more than is left.');
    expect(one<HTMLInputElement>('#money-amount').disabled).toBe(true);
    await click(button('Cancel', dialog() as HTMLElement));
    expect(host.querySelector('[data-slot="money-unknown"]')).not.toBeNull();
  });

  it('a payment back whose answer was lost is sent again with the same id', async () => {
    fake.refund.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await render();
    await click(button('Pay back what is left'));
    await click(confirm());
    await click(confirm());
    expect(fake.refund).toHaveBeenCalledTimes(2);
    expect(idOf(fake.refund, 0)).toMatch(/^[0-9a-f-]{36}$/);
    expect(idOf(fake.refund, 1)).toBe(idOf(fake.refund, 0));
    expect(dialog()).toBeNull();
  });

  it('sends at once while the browser says it is offline, and not again later', async () => {
    const { onlineManager } = await import('@tanstack/react-query');
    fake.adjust.mockRejectedValue(new TypeError('Failed to fetch'));
    await render();
    await correct('5');
    act(() => onlineManager.setOnline(false));
    try {
      await click(confirm());
      expect(fake.adjust).toHaveBeenCalledTimes(1);
    } finally {
      act(() => onlineManager.setOnline(true));
    }
    await settle();
    expect(fake.adjust).toHaveBeenCalledTimes(1);
  });

  it('says at once, also offline, that a payment back without an answer may have been made', async () => {
    const { onlineManager } = await import('@tanstack/react-query');
    fake.refund.mockRejectedValue(new TypeError('Failed to fetch'));
    await render();
    await click(button('Pay back what is left'));
    act(() => onlineManager.setOnline(false));
    try {
      await click(confirm());
      expect(dialog()?.textContent).toContain('No clear answer came back');
      expect(confirm().disabled).toBe(false);
      await click(button('Cancel', dialog() as HTMLElement));
      expect(dialog()).toBeNull();
    } finally {
      act(() => onlineManager.setOnline(true));
    }
    expect(fake.refund).toHaveBeenCalledTimes(1);
  });

  it('pays back once, naming amount and workspace, and shows the amount answered', async () => {
    await render();
    await click(button('Pay back what is left'));
    expect(dialog()?.textContent).toContain('€25.00 (EUR)');
    expect(dialog()?.textContent).toContain('goes from us back to Acme');
    await doubleClick(confirm());
    expect(fake.refund.mock.calls).toEqual([[{ tenantId: TENANT }, WITH_ID]]);
    expect(toast()).toBe('€24.00 of advertising money is being paid back.');
  });

  it('tries a failed refund again with one call', async () => {
    fake.refund.mockResolvedValue({ refundMinor: 0 });
    await render();
    await click(button('Try again'));
    expect(dialog()?.textContent).toContain('€25.00 (EUR)');
    await doubleClick(confirm());
    expect(fake.refund).toHaveBeenCalledTimes(1);
    // The answer is also 0 when the refund failed at once, so it does not say that none was due.
    expect(toast()).toBe(
      'No new money was paid back. A refund that failed is in the list with its code.',
    );
  });

  it('offers no payment back when nothing is left, but sends a lost refund again', async () => {
    fake.get.mockResolvedValue(overview({ refundableMinor: 0 }));
    await render();
    for (const name of ['Pay back what is left', 'Try again']) {
      expect(button(name).getAttribute('aria-disabled')).toBe('true');
      await click(button(name));
      expect(dialog()).toBeNull();
    }
    expect(host.textContent).toContain('Nothing is left to pay back.');

    act(() => root.unmount());
    client.clear();
    root = createRoot(host);
    fake.get.mockResolvedValue(
      overview({ refundableMinor: 0, refunds: [refund('r3', 'sending')] }),
    );
    await render();
    await click(button('Pay back what is left'));
    expect(dialog()?.textContent).toContain('No new money is paid back. Refunds to Acme');
  });

  it("sets the workspace's own fee and returns it to the plan's with null", async () => {
    await render();
    await click(button('Edit fee'));
    await type('#money-fee', '12');
    expect(dialog()?.textContent).toContain('The fee of workspace Acme changes from 15 % to 12 %.');
    await doubleClick(confirm());
    expect(fake.setTenant.mock.calls).toEqual([[{ tenantId: TENANT, feeBp: 1200 }]]);

    await click(button("Back to the plan's fee"));
    expect(dialog()?.textContent).toContain('changes from 15 % to 10 %.');
    await doubleClick(confirm());
    expect(fake.setTenant.mock.calls[1]).toEqual([{ tenantId: TENANT, feeBp: null }]);
    expect(toast()).toBe('Acme has the fee of its plan again.');
  });

  it("has nothing to return when the fee is the plan's, and can fix that value as own", async () => {
    fake.get.mockResolvedValue(overview({ feeSource: 'plan' }));
    await render();
    expect(fact('fee-rate')).toBe('15 %, from the plan');
    expect(button("Back to the plan's fee").getAttribute('aria-disabled')).toBe('true');
    await click(button('Edit fee'));
    expect(confirm().disabled).toBe(false);
  });

  it('gives the focus back to the button that opened the dialog', async () => {
    await render();
    const open = button('Correct');
    open.focus();
    await click(open);
    await click(button('Cancel', dialog() as HTMLElement));
    expect(document.activeElement).toBe(open);
  });
});
