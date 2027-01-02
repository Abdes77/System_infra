// The section "Prices" of `/plans/$planKey` (TOF2S05, Q42.212) against a fake staff API: what is shown
// for each state, mode, answer about today's price and check at Stripe, the question before a change,
// every refusal that has a way of its own, and that what is sent is what was read. What is sent is
// checked against the contract's own input schemas, and what is answered against its output schema.
import {
  adminContract,
  type PlanPriceLine,
  type PlanPrices,
  planPricesSchema,
} from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  mount,
  press,
  refusal,
  refusalAt,
  settle,
  tabTo,
  tx,
  type,
} from './staff-page';

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  prices: vi.fn(),
  priceMake: vi.fn(),
  priceAdopt: vi.fn(),
  priceUse: vi.fn(),
  priceStop: vi.fn(),
}));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: {
    plans: {
      prices: fake.prices,
      priceMake: fake.priceMake,
      priceAdopt: fake.priceAdopt,
      priceUse: fake.priceUse,
      priceStop: fake.priceStop,
    },
  },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: 's1', permissions: fake.permissions }),
  }),
}));

const { PlanPriceSection } = await import('../src/routes/plans/prices');

const PLAN = { key: 'standard' } as Parameters<typeof PlanPriceSection>[0]['plan'];
const TEST_MODE = { livemode: false, source: 'standin' as const };

const line = (over: Partial<PlanPriceLine> = {}): PlanPriceLine => ({
  id: 'l1',
  seller: { key: 'us', name: 'Vanyre' },
  livemode: false,
  currency: 'EUR',
  amountMinor: 1000,
  interval: 'month',
  tax: 'exclusive',
  state: 'in_use',
  createdAt: '2026-11-01T10:00:00.000Z',
  usedFrom: '2026-11-02T10:00:00.000Z',
  usedUntil: null,
  tenantCount: 4,
  offers: 0,
  check: 'ok',
  ...over,
});
const ready = (over: Partial<PlanPriceLine> = {}) =>
  line({ id: 'l2', amountMinor: 1200, state: 'ready', usedFrom: null, tenantCount: 0, ...over });
const answer = (over: Partial<PlanPrices> = {}): PlanPrices =>
  planPricesSchema.parse({
    key: 'standard',
    mode: TEST_MODE,
    saleCurrency: 'EUR',
    version: 'v1',
    today: null,
    todayProblem: null,
    unnoted: 0,
    lines: [],
    ...over,
  });

const TODAY = { amountMinor: 1000, currency: 'EUR', interval: 'month', tax: 'exclusive' } as const;

let stored: PlanPrices;
let page: Awaited<ReturnType<typeof mount>>;
const said = vi.fn();
const p = (key: string, values: Record<string, unknown> = {}) =>
  tx(`plansPage.prices.${key}`, values);
const priceText = (amount: string, interval = 'month', tax = 'exclusive') =>
  p('price', { amount, interval: p(`interval.${interval}`), tax: p(`tax.${tax}`) });
const draw = async (canWrite = true) => {
  page = await mount(
    <PlanPriceSection plan={PLAN} canWrite={canWrite} onStart={() => {}} onSaid={said} />,
  );
};
const slot = (name: string, root: ParentNode = document) =>
  root.querySelector(`[data-slot="${name}"]`)?.textContent ?? null;
const row = (id: string): HTMLElement => {
  const found = page.host.querySelector<HTMLElement>(`tr[data-price="${id}"]`);
  if (!found) throw new Error(`no line ${id}`);
  return found;
};
const action = (id: string): HTMLButtonElement => {
  const found = row(id).querySelector('button');
  if (!found) throw new Error(`no button in line ${id}`);
  return found;
};
const sent = <K extends 'priceMake' | 'priceAdopt' | 'priceUse' | 'priceStop'>(name: K) =>
  fake[name].mock.calls.map(([input]) => {
    const schema = (adminContract.plans[name] as never as { '~orpc': { inputSchema: Parsed } })[
      '~orpc'
    ].inputSchema;
    return schema.parse(input);
  });
type Parsed = { parse: (input: unknown) => Record<string, unknown> };
/** The answer of a write: the prices are these from now on. */
const becomes = (next: Partial<PlanPrices>) => async () => {
  stored = answer(next);
  return structuredClone(stored);
};
const confirm = (name = 'use') => click(button(dialog(), p(name)));
const openForm = () => click(button(page.host, p('make')));
const save = () => click(button(dialog(), 'Save'));
const choose = async (control: Element, value: string) => {
  const select = control as HTMLSelectElement;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};
const radio = (name: string, value: string) =>
  dialog().querySelector<HTMLInputElement>(
    `input[name="price-${name}"][value="${value}"]`,
  ) as HTMLInputElement;
const amountField = () => field(dialog(), p('field.amount'));
const currencyField = () => field(dialog(), p('field.currency'));
const fill = async (amount: string, currency?: string, tax = 'exclusive') => {
  if (currency) await choose(currencyField(), currency);
  await type(amountField(), amount);
  await click(radio('tax', tax));
};
const problem = () => slot('form-problem');

beforeEach(() => {
  fake.permissions = ['tenants.read', 'plans.write'];
  stored = answer();
  said.mockReset();
  fake.prices.mockReset().mockImplementation(async () => structuredClone(stored));
  for (const write of [fake.priceMake, fake.priceAdopt, fake.priceUse, fake.priceStop]) {
    write.mockReset().mockImplementation(async () => structuredClone(stored));
  }
});
afterEach(async () => {
  await page?.unmount();
});

describe('what stands on the page', () => {
  it('loading, then an error with a way to try again', async () => {
    fake.prices.mockReturnValueOnce(new Promise(() => {}));
    await draw();
    expect(page.host.textContent).toContain(p('loading'));
    await page.unmount();
    fake.prices.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await draw();
    expect(page.host.textContent).toContain(p('failed'));
    await click(button(page.host, tx('pageParts.retry')));
    expect(page.host.textContent).toContain(p('emptyTitle'));
  });

  it('empty: says so under the mode, and offers to make a price', async () => {
    await draw();
    expect(page.host.querySelector('h3')?.textContent).toBe(p('mode.test'));
    expect(page.host.textContent).toContain(p('emptyText'));
    expect(slot('price-today')).toContain(p('today.none', { key: 'standard' }));
    expect(buttonsIn(page.host, p('make'))).toHaveLength(1);
    expect(accessProblems(page.host)).toEqual([]);
  });

  it("today's price: says at what price the plan is sold, and offers to take it over", async () => {
    stored = answer({ today: TODAY });
    await draw();
    expect(slot('price-today')).toContain(p('today.sold', { price: priceText('€10.00 (EUR)') }));
    expect(button(page.host, p('today.takeOver'))).toBeDefined();
  });

  it.each([
    [
      'without a word about tax',
      { today: { ...TODAY, tax: 'unspecified' as const } },
      'today.unspecified',
      { amount: '€10.00 (EUR)', interval: 'per month' },
    ],
    [
      'of nothing',
      { today: { ...TODAY, amountMinor: 0 } },
      'today.zero',
      { amount: '€0.00 (EUR)', interval: 'per month' },
    ],
    ['not answered', { todayProblem: 'not_answered' as const }, 'today.not_answered', {}],
    ['not readable', { todayProblem: 'not_readable' as const }, 'today.not_readable', {}],
  ])("today's price %s: words, and nothing to take over", async (_, more, key, values) => {
    stored = answer(more);
    await draw();
    expect(slot('price-today')).toContain(p(key, { key: 'standard', ...values }));
    expect(buttonsIn(page.host, p('today.takeOver'))).toHaveLength(0);
  });

  it('asks again where Stripe did not answer', async () => {
    stored = answer({ todayProblem: 'not_answered' });
    await draw();
    stored = answer({ today: TODAY });
    await click(button(page.host, tx('pageParts.retry')));
    expect(buttonsIn(page.host, p('today.takeOver'))).toHaveLength(1);
  });

  it("drafts while the plan is still sold at today's price", async () => {
    stored = answer({ today: TODAY, lines: [ready()] });
    await draw();
    expect(slot('price-today')).toContain(p('today.sold', { price: priceText('€10.00 (EUR)') }));
    expect(row('l2').textContent).toContain(p('state.ready'));
    expect(row('l2').textContent).toContain(tx('pageParts.none'));
  });

  it('shows every state with its one action, and who keeps a price', async () => {
    stored = answer({
      unnoted: 2,
      lines: [
        line(),
        ready(),
        line({ id: 'l3', state: 'stopped', amountMinor: 900, tax: 'inclusive', interval: 'year' }),
        ready({ id: 'l4', state: 'making', check: null }),
      ],
    });
    await draw();
    const names: [string, string, string][] = [
      ['l1', 'in_use', 'stop'],
      ['l2', 'ready', 'use'],
      ['l3', 'stopped', 'use'],
      ['l4', 'making', 'finish'],
    ];
    for (const [id, state, name] of names) {
      expect(row(id).textContent).toContain(p(`state.${state}`));
      expect(action(id).textContent).toBe(p(name));
    }
    for (const part of ['€10.00 (EUR)', 'per month', 'tax is added', 'Vanyre', 'Nov 2, 2026']) {
      expect(row('l1').textContent).toContain(part);
    }
    expect(row('l3').textContent).toContain('tax is included');
    expect(row('l3').textContent).toContain('per year');
    expect(row('l1').querySelector('[data-label="Companies"]')?.textContent).toBe('4');
    expect(row('l4').textContent).toContain(p('check.notThere'));
    expect(slot('price-unnoted')).toBe(p('unnoted', { count: 2 }));
    // A line was in use: today's price is over.
    expect(slot('price-today')).toBeNull();
    expect(slot('price-none-in-use')).toBeNull();
    expect(action('l2').getAttribute('aria-label')).toBe(
      p('actionNamed', { action: p('use'), price: priceText('€12.00 (EUR)') }),
    );
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('shows how many offers name each price, and the question before "Stop" says that they go on', async () => {
    stored = answer({ lines: [line({ offers: 2 }), ready({ offers: 1 }), line({ id: 'l3' })] });
    await draw();
    const offers = (id: string) =>
      row(id).querySelector(`[data-label="${p('column.offers')}"]`)?.textContent;
    expect(['l1', 'l2', 'l3'].map(offers)).toEqual(['2', '1', '0']);
    expect(page.host.querySelector('thead')?.textContent).toContain(p('column.offers'));
    await click(action('l1'));
    expect(dialog().textContent).toContain(p('ask.stopOffers', { count: 2 }));
    await click(button(dialog(), 'Cancel'));
    // None: not a word about offers.
    await click(action('l3'));
    expect(slot('ask-offers')).toBeNull();
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('says that the plan cannot be bought when every price was stopped', async () => {
    stored = answer({ lines: [line({ state: 'stopped' })] });
    await draw();
    expect(slot('price-none-in-use')).toBe(p('noneInUse'));
  });

  // As `salePrice` of @erp/server chooses: the sale currency, else that of the line used first; by month first.
  const usd = line({ id: 'l2', currency: 'USD', usedFrom: '2026-11-05T10:00:00.000Z' });
  const yearly = line({ id: 'l3', interval: 'year', usedFrom: '2026-11-01T10:00:00.000Z' });
  it.each([
    ['the sale currency', 'USD', [line(), usd], '$10.00 (USD)', 'month'],
    ['the currency used first', 'GBP', [usd, line()], '€10.00 (EUR)', 'month'],
    ['by month before by year', 'EUR', [yearly, line()], '€10.00 (EUR)', 'month'],
  ])(
    'of several prices in use says which one new customers get: %s',
    async (_, saleCurrency, lines, amount, interval) => {
      stored = answer({ saleCurrency, lines });
      await draw();
      expect(slot('price-sold')).toBe(p('severalInUse', { price: priceText(amount, interval) }));
    },
  );

  it.each(['ok', 'archived', 'differs', 'missing', 'not_answered'] as const)(
    'says what Stripe says: %s',
    async (check) => {
      stored = answer({ lines: [line({ check })] });
      await draw();
      expect(row('l1').textContent).toContain(p(`check.${check}`));
    },
  );

  it('shows both modes apart, and the other one to read only', async () => {
    stored = answer({
      mode: { livemode: true, source: 'stripe' },
      lines: [line({ livemode: true }), ready({ livemode: false, check: null })],
    });
    await draw();
    const present = page.host.querySelector('[data-slot="price-mode"]') as HTMLElement;
    const other = page.host.querySelector('[data-slot="price-other-mode"]') as HTMLElement;
    expect(present.querySelector('h3')?.textContent).toBe(p('mode.live'));
    expect(present.querySelector('tr[data-price="l1"]')).not.toBeNull();
    expect(other.querySelector('h3')?.textContent).toBe(p('mode.test'));
    expect(other.textContent).toContain(p('readOnly'));
    expect(other.textContent).toContain(p('check.notAsked'));
    expect(other.querySelectorAll('button')).toHaveLength(0);
  });

  it('without a payment key: a sentence in place of the buttons', async () => {
    stored = answer({ mode: null, lines: [line({ check: null })] });
    await draw();
    expect(slot('price-no-key')).toBe(p('noKey'));
    expect(row('l1')).not.toBeNull();
    // Without a mode there is no "other" one.
    expect(page.host.textContent).not.toContain(p('readOnly'));
    expect(page.host.querySelectorAll('button')).toHaveLength(0);
  });

  it.each([
    ['lines', () => answer({ lines: [line(), ready()] })],
    ["today's price", () => answer({ today: TODAY })],
  ])('without plans.write: %s and no button', async (_, prices) => {
    stored = prices();
    await draw(false);
    expect(page.host.textContent).toContain('€10.00');
    expect(page.host.querySelectorAll('button')).toHaveLength(0);
  });
});

describe('taking over and finishing', () => {
  it('takes over what was shown, once for two presses', async () => {
    stored = answer({ today: TODAY });
    await draw();
    fake.priceAdopt.mockImplementation(becomes({ lines: [line()] }));
    const take = button(page.host, p('today.takeOver'));
    await act(async () => {
      take.click();
      take.click();
    });
    await settle();
    expect(sent('priceAdopt')).toEqual([
      {
        key: 'standard',
        seen: { amountMinor: 1000, currency: 'EUR', interval: 'month' },
        expectedVersion: 'v1',
      },
    ]);
    expect(said).toHaveBeenLastCalledWith(p('takenOver', { price: priceText('€10.00 (EUR)') }));
    expect(row('l1')).not.toBeNull();
    expect(document.activeElement?.id).toBe('plan-prices-title');
  });

  it('on stale: reads again, says so and sends nothing by itself', async () => {
    stored = answer({ today: TODAY });
    await draw();
    fake.priceAdopt.mockImplementationOnce(async () => {
      stored = answer({ version: 'v2', today: { ...TODAY, amountMinor: 1100 } });
      throw refusal('CONFLICT', { reason: 'stale' });
    });
    await click(button(page.host, p('today.takeOver')));
    expect(slot('price-problem')).toBe(p('issue.stale'));
    expect(slot('price-today')).toContain('€11.00');
    expect(fake.priceAdopt).toHaveBeenCalledTimes(1);
    await click(button(page.host, p('today.takeOver')));
    expect(sent('priceAdopt')[1]).toMatchObject({
      expectedVersion: 'v2',
      seen: { amountMinor: 1100 },
    });
  });

  it("finishes a line with the line's own values and id", async () => {
    const making = ready({ state: 'making', check: null, interval: 'year', tax: 'inclusive' });
    stored = answer({ today: TODAY, lines: [making] });
    await draw();
    fake.priceMake.mockImplementation(
      becomes({ today: TODAY, lines: [{ ...making, state: 'ready', check: 'ok' }] }),
    );
    await click(action('l2'));
    expect(sent('priceMake')).toEqual([
      {
        key: 'standard',
        id: 'l2',
        currency: 'EUR',
        amountMinor: 1200,
        interval: 'year',
        tax: 'inclusive',
        expectedVersion: 'v1',
      },
    ]);
    expect(said).toHaveBeenLastCalledWith(`${p('made')} ${p('stillToday')}`);
    expect(action('l2').textContent).toBe(p('use'));
  });

  it('says why a line cannot be finished', async () => {
    stored = answer({ lines: [ready({ state: 'making', check: null })] });
    await draw();
    fake.priceMake.mockRejectedValue(refusal('CONFLICT', { reason: 'stripe_refused' }));
    await click(action('l2'));
    expect(slot('price-problem')).toBe(p('issue.stripe_refused'));
  });

  it('puts the focus at the reason when the button has gone with the newest prices', async () => {
    stored = answer({ today: TODAY });
    await draw();
    fake.priceAdopt.mockImplementationOnce(async () => {
      stored = answer({ version: 'v2', lines: [line()] });
      throw refusal('CONFLICT', { reason: 'stale' });
    });
    await tabTo(button(page.host, p('today.takeOver')));
    await press('Enter');
    expect(buttonsIn(page.host, p('today.takeOver'))).toHaveLength(0);
    expect(slot('price-problem')).toBe(p('issue.stale'));
    expect(document.activeElement?.id).toBe('plan-prices-title');
  });

  it('an older read that answers late does not stand over the answer of a change', async () => {
    stored = answer({ today: TODAY });
    await draw();
    let late: (old: PlanPrices) => void = () => {};
    fake.prices.mockReturnValueOnce(
      new Promise<PlanPrices>((resolve) => {
        late = resolve;
      }),
    );
    void page.client.invalidateQueries({ queryKey: ['plans', 'prices', 'standard'] });
    await settle();
    fake.priceAdopt.mockImplementation(becomes({ lines: [line()] }));
    await click(button(page.host, p('today.takeOver')));
    late(answer({ today: TODAY }));
    await settle();
    expect(row('l1')).not.toBeNull();
    expect(slot('price-today')).toBeNull();
  });
});

describe('the question before a price is put in use or stopped', () => {
  const both = () => answer({ unnoted: 3, lines: [line(), ready()] });

  it('says the old amount, the new one, who keeps theirs and who gets the new one', async () => {
    stored = both();
    await draw();
    await click(action('l2'));
    expect(dialog().textContent).toContain(p('mode.test'));
    expect(slot('ask-old')).toBe(p('ask.old', { price: priceText('€10.00 (EUR)') }));
    expect(slot('ask-new')).toBe(p('ask.new', { price: priceText('€12.00 (EUR)') }));
    // All seven keep theirs; three of them stand at no line yet.
    expect(slot('ask-kept')).toBe(
      `${p('ask.kept', { count: 7 })} ${p('ask.unnoted', { count: 3 })}`,
    );
    expect(slot('ask-who')).toBe(p('ask.who'));
    expect(fake.priceUse).not.toHaveBeenCalled();
    fake.priceUse.mockImplementation(
      becomes({ lines: [line({ state: 'stopped' }), ready({ state: 'in_use' })] }),
    );
    await confirm();
    expect(sent('priceUse')).toEqual([{ key: 'standard', id: 'l2', expectedVersion: 'v1' }]);
    expect(dialogs()).toBe(0);
    expect(said).toHaveBeenLastCalledWith(p('used', { price: priceText('€12.00 (EUR)') }));
  });

  it('says so when no price of that currency and interval is in use', async () => {
    stored = answer({ lines: [line(), ready({ currency: 'USD' })] });
    await draw();
    await click(action('l2'));
    expect(slot('ask-old')).toBe(p('ask.noOld'));
    expect(slot('ask-new')).toContain('$12.00 (USD)');
    // The plan goes on being sold in euros: the dollars reach nobody, and the question says so.
    expect(slot('ask-who')).toBe(p('ask.whoOther', { price: priceText('€10.00 (EUR)') }));
  });

  it('a price per year beside one per month in use: nobody gets it', async () => {
    stored = answer({ lines: [line(), ready({ interval: 'year' })] });
    await draw();
    await click(action('l2'));
    expect(slot('ask-who')).toBe(p('ask.whoOther', { price: priceText('€10.00 (EUR)') }));
  });

  it('a price per month beside one per year in use: says what new customers get so far', async () => {
    stored = answer({ lines: [line({ interval: 'year' }), ready()] });
    await draw();
    await click(action('l2'));
    expect(slot('ask-old')).toBe(p('ask.noOld'));
    expect(slot('ask-who')).toBe(
      `${p('ask.who')} ${p('ask.soFar', { price: priceText('€10.00 (EUR)', 'year') })}`,
    );
  });

  it('counts a company whose price is not noted yet among those that keep theirs', async () => {
    stored = answer({ unnoted: 12, lines: [line({ tenantCount: 0 }), ready()] });
    await draw();
    await click(action('l2'));
    expect(slot('ask-kept')).toContain(p('ask.kept', { count: 12 }));
  });

  it.each([
    [{ today: TODAY }, 'today.sold', { price: priceText('€10.00 (EUR)') }],
    [{ todayProblem: 'not_answered' as const }, 'today.not_answered', {}],
    [{ todayProblem: 'not_readable' as const }, 'today.not_readable', { key: 'standard' }],
  ])("while today's price holds it is the old one: %j", async (more, key, values) => {
    stored = answer({ ...more, lines: [ready()] });
    await draw();
    await click(action('l2'));
    expect(slot('ask-old')).toBe(p(key, values));
  });

  it('sends one request for two presses', async () => {
    stored = both();
    await draw();
    await click(action('l2'));
    fake.priceUse.mockReturnValue(new Promise(() => {}));
    const yes = button(dialog(), p('use'));
    await act(async () => {
      yes.click();
      yes.click();
    });
    await settle();
    await click(yes);
    expect(fake.priceUse).toHaveBeenCalledTimes(1);
  });

  it('on stale: asks anew with the newest amounts and sends nothing by itself', async () => {
    stored = both();
    await draw();
    await click(action('l2'));
    fake.priceUse.mockImplementationOnce(async () => {
      stored = answer({ version: 'v2', lines: [line({ amountMinor: 1100 }), ready()] });
      throw refusal('CONFLICT', { reason: 'stale' });
    });
    await confirm();
    expect(dialog().textContent).toContain(p('staleAsk'));
    expect(slot('ask-old')).toContain('€11.00');
    expect(fake.priceUse).toHaveBeenCalledTimes(1);
    await confirm();
    expect(sent('priceUse')[1]).toMatchObject({ expectedVersion: 'v2' });
  });

  it('closes the question when after stale there is nothing left to ask', async () => {
    stored = both();
    await draw();
    await click(action('l2'));
    fake.priceUse.mockImplementationOnce(async () => {
      stored = answer({ version: 'v2', lines: [ready({ state: 'in_use' })] });
      throw refusal('CONFLICT', { reason: 'stale' });
    });
    await confirm();
    expect(dialogs()).toBe(0);
    expect(slot('price-problem')).toBe(p('staleGone'));
  });

  it.each(['take_over_first', 'price_differs', 'not_answered', 'not_ready', 'other_mode'])(
    'a refused use says why: %s',
    async (reason) => {
      stored = both();
      await draw();
      await click(action('l2'));
      fake.priceUse.mockRejectedValue(refusal('CONFLICT', { reason }));
      await confirm();
      expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(p(`issue.${reason}`));
      expect(said).not.toHaveBeenCalled();
    },
  );

  it('stop: says that the plan can then not be bought, and sends it', async () => {
    stored = answer({ lines: [line()] });
    await draw();
    await click(action('l1'));
    expect(dialog().textContent).toContain(priceText('€10.00 (EUR)'));
    expect(dialog().textContent).toContain(p('ask.stopLast'));
    await confirm('stop');
    expect(sent('priceStop')).toEqual([{ key: 'standard', id: 'l1', expectedVersion: 'v1' }]);
  });

  it('stop of one of two prices in use: only this one can then not be bought', async () => {
    stored = answer({ lines: [line(), line({ id: 'l2', interval: 'year' })] });
    await draw();
    await click(action('l1'));
    expect(dialog().textContent).toContain(p('ask.stopOne'));
    expect(dialog().textContent).toContain(
      p('ask.stopThen', { price: priceText('€10.00 (EUR)', 'year') }),
    );
    expect(dialog().textContent).not.toContain(p('ask.stopLast'));
  });

  it('is answered by keyboard alone, and the focus stays on the page', async () => {
    stored = both();
    await draw();
    await tabTo(action('l2'));
    await press('Enter');
    await press('Escape');
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(action('l2'));
    await press('Enter');
    await tabTo(button(dialog(), p('use')));
    await press('Enter');
    expect(fake.priceUse).toHaveBeenCalledTimes(1);
  });
});

describe('making a price', () => {
  beforeEach(() => {
    stored = answer({ today: TODAY, lines: [line({ state: 'ready', usedFrom: null })] });
  });

  it('turns what is typed into minor units, says how it reads, and makes without using', async () => {
    await draw();
    await openForm();
    expect((currencyField() as HTMLSelectElement).value).toBe('EUR');
    await fill('1250.5');
    expect(dialog().textContent).toContain(p('field.reads', { amount: '€1,250.50 (EUR)' }));
    await save();
    expect(sent('priceMake')).toEqual([
      {
        key: 'standard',
        id: expect.any(String),
        currency: 'EUR',
        amountMinor: 125_050,
        interval: 'month',
        tax: 'exclusive',
        expectedVersion: 'v1',
      },
    ]);
    expect(dialogs()).toBe(0);
    expect(said).toHaveBeenLastCalledWith(`${p('made')} ${p('stillToday')}`);
    expect(fake.priceUse).not.toHaveBeenCalled();
  });

  it.each([
    ['JPY', '100.5', '100', 100, 0],
    ['EUR', '10.005', '10.05', 1005, 2],
    ['KWD', '1.0005', '1.005', 1005, 3],
  ])(
    '%s: refuses too many decimals at the field',
    async (currency, wrong, right, minor, digits) => {
      await draw();
      await openForm();
      await fill(wrong, currency);
      await save();
      expect(refusalAt(amountField())).toBe(p('issue.not_exact', { currency, digits }));
      expect(fake.priceMake).not.toHaveBeenCalled();
      // The refusal is of the old currency: with another one it goes.
      await choose(currencyField(), 'USD');
      expect(refusalAt(amountField())).toBeUndefined();
      await choose(currencyField(), currency);
      await type(amountField(), right);
      await save();
      expect(sent('priceMake')[0]).toMatchObject({ currency, amountMinor: minor });
    },
  );

  it.each([
    ['', 'required'],
    ['2,500', 'not_exact'],
    ['0', 'not_above_zero'],
    ['-5', 'not_above_zero'],
  ])('refuses the amount "%s"', async (amount, code) => {
    await draw();
    await openForm();
    await fill(amount);
    await save();
    expect(refusalAt(amountField())).toBe(p(`issue.${code}`, { currency: 'EUR', digits: 2 }));
    expect(fake.priceMake).not.toHaveBeenCalled();
  });

  it('asks for a currency and for the tax', async () => {
    stored = answer();
    await draw();
    await openForm();
    await type(amountField(), '10');
    await save();
    expect(refusalAt(currencyField())).toBe(p('issue.required'));
    expect(refusalAt(radio('tax', 'exclusive'))).toBe(p('issue.required'));
    expect(fake.priceMake).not.toHaveBeenCalled();
  });

  it('keeps one id while the form is open, and takes a new one for the next form', async () => {
    await draw();
    await openForm();
    await fill('12');
    fake.priceMake.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'not_answered' }));
    await save();
    expect(problem()).toContain(p('issue.not_answered'));
    await save();
    await openForm();
    await fill('13');
    await save();
    const ids = sent('priceMake').map((input) => input.id);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('on stale: reads again and waits for the next "Save"', async () => {
    await draw();
    await openForm();
    await fill('12');
    fake.priceMake.mockImplementationOnce(async () => {
      stored = answer({ version: 'v2', today: TODAY });
      throw refusal('CONFLICT', { reason: 'stale' });
    });
    await save();
    expect(problem()).toContain(p('issue.stale'));
    expect(fake.priceMake).toHaveBeenCalledTimes(1);
    await save();
    expect(sent('priceMake')[1]).toMatchObject({ expectedVersion: 'v2' });
  });

  it('shows what the server says of a field at the field', async () => {
    await draw();
    await openForm();
    await fill('12');
    fake.priceMake.mockRejectedValue(
      refusal('VALIDATION', { issues: [{ path: 'currency', code: 'currency_not_supported' }] }),
    );
    await save();
    expect(refusalAt(currencyField())).toBe(p('issue.currency_not_supported'));
  });

  it('sends one request for two presses', async () => {
    await draw();
    await openForm();
    await fill('12');
    fake.priceMake.mockReturnValue(new Promise(() => {}));
    const go = button(dialog(), 'Save');
    await act(async () => {
      go.click();
      go.click();
    });
    await settle();
    expect(fake.priceMake).toHaveBeenCalledTimes(1);
  });
});
