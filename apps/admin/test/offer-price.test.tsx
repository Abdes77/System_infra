// The price of an offer on `/trials` (TOF3S05, Q42.303): the field of the drawer in each of its states, that
// what is read is what is sent (after a change of plan, a late answer, a stale version), each refusal, what
// the list says of a running offer whose price is not sold, and the places that are held. The fake answers as
// `plans.prices` and `trials.offers.*` do; what is sent is checked against the contract's own schemas.
import {
  type Plan,
  type PlanPriceLine,
  type PlanPrices,
  planPricesSchema,
  type TrialOffer,
  type TrialOfferSaveInput,
  trialOfferSaveInputSchema,
} from '@erp/api-contract-admin';
import { TRIAL_DEFAULTS, withTrialGuards } from '@erp/config';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  afterStale,
  offersQuery,
  validateTrialsSearch,
  valuesOf,
} from '../src/routes/trials/queries';
import { differences } from '../src/routes/trials/versions';
import {
  accessProblems,
  button,
  click,
  dialog,
  dialogs,
  field,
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
  list: vi.fn(),
  save: vi.fn(),
  reoffer: vi.fn(),
  figures: vi.fn(),
  prices: vi.fn(),
}));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: {
    trials: {
      offers: {
        list: fake.list,
        save: fake.save,
        reoffer: fake.reoffer,
        figures: fake.figures,
      },
    },
    plans: {
      prices: fake.prices,
      list: async () => ({
        plans: [
          { key: 'small', name: 'Small', status: 'active' },
          { key: 'large', name: 'Large', status: 'active' },
        ] as Plan[],
      }),
    },
  },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: 's1', permissions: fake.permissions }),
  }),
}));

const { TrialsPage } = await import('../src/routes/trials/page');

const line = (id: string, over: Partial<PlanPriceLine> = {}): PlanPriceLine => ({
  id,
  seller: { key: 'us', name: 'Vanyre' },
  livemode: false,
  currency: 'EUR',
  amountMinor: 900,
  interval: 'month',
  tax: 'exclusive',
  state: 'in_use',
  createdAt: '2026-11-01T10:00:00.000Z',
  usedFrom: '2026-11-02T10:00:00.000Z',
  usedUntil: null,
  tenantCount: 0,
  offers: 0,
  check: 'ok',
  ...over,
});
const ready = (id: string, amountMinor: number, over: Partial<PlanPriceLine> = {}) =>
  line(id, { amountMinor, state: 'ready', usedFrom: null, ...over });
const pricesOf = (key: string, lines: PlanPriceLine[], over: Partial<PlanPrices> = {}) =>
  planPricesSchema.parse({
    key,
    mode: { livemode: false, source: 'standin' },
    saleCurrency: 'EUR',
    version: 'p1',
    today: null,
    todayProblem: null,
    unnoted: 0,
    lines,
    ...over,
  });
/** What an offer says of its price. */
const priceOf = ({ id, amountMinor, currency, interval, tax, state }: PlanPriceLine) => ({
  id,
  amountMinor,
  currency,
  interval,
  tax,
  inUse: state === 'in_use',
});

const USED = line('p-used');
const OWN = ready('p-own', 500);
const STOPPED = line('p-stopped', { amountMinor: 1500, interval: 'year', state: 'stopped' });
const LARGE = line('p-large', { amountMinor: 4000 });
const LARGE_OWN = ready('p-large-own', 3000);

const offer = (over: Partial<TrialOffer>): TrialOffer => ({
  id: 'a1',
  family: 'a1',
  offered: true,
  scope: 'campaign',
  code: 'autumn-fair',
  planKey: 'small',
  email: null,
  days: 20,
  cardRequired: true,
  featuresOff: [],
  limits: { ...TRIAL_DEFAULTS.limits },
  recordTypes: null,
  nextFamily: null,
  title: null,
  description: null,
  priceId: null,
  price: null,
  maxUses: 40,
  uses: 2,
  validUntil: null,
  status: 'active',
  createdBy: 's1',
  createdAt: '2026-12-01T08:00:00.000Z',
  version: 'v1',
  ...over,
});
const at = (l: PlanPriceLine) => ({ priceId: l.id, price: priceOf(l) });
const PRICED = offer(at(OWN));
const DRAFT = offer({
  id: 'd1',
  family: 'd1',
  code: 'winter-fair',
  status: 'draft',
  uses: 0,
  ...at(OWN),
  createdAt: '2026-12-02T08:00:00.000Z',
});

let stored: TrialOffer[];
let prices: Record<string, PlanPrices>;
let refused: { path: string; code: string }[] | string | null;
let made: number;
let page: Awaited<ReturnType<typeof mount>>;

const draw = async () => {
  const root = createRootRoute();
  const trials = createRoute({
    getParentRoute: () => root,
    path: '/trials',
    validateSearch: validateTrialsSearch,
    component: TrialsPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([trials]),
    history: createMemoryHistory({ initialEntries: ['/trials'] }),
  });
  page = await mount(<RouterProvider router={router as never} />);
  await settle();
};

const label = (name: string, values = {}) => tx(`trialsPage.${name}`, values);
const p = (name: string, values = {}) => label(`price.${name}`, values);
/** A price in words, as the plan's page says it. */
const words = (amount: string, interval = 'month', tax = 'exclusive') =>
  tx('plansPage.prices.price', {
    amount,
    interval: tx(`plansPage.prices.interval.${interval}`),
    tax: tx(`plansPage.prices.tax.${tax}`),
  });
const group = () => dialog().querySelector<HTMLElement>('[data-field="offer-priceId"]');
const text = () => group()?.textContent ?? '';
const radios = () => [
  ...(group()?.querySelectorAll<HTMLInputElement>('input[name="offer-price"]') ?? []),
];
const radio = (value: string) => {
  const found = radios().find((r) => r.value === value);
  if (!found) throw new Error(`no price "${value}" in: ${text()}`);
  return found;
};
const chosen = () => radios().find((r) => r.checked)?.value;
/** The sentence under the field. */
const pays = () => group()?.querySelector('[data-slot="price-pays"]')?.textContent;
const groupRefusal = () =>
  group()?.getAttribute('data-invalid') === 'true'
    ? group()?.querySelector('[role="alert"]')?.textContent
    : undefined;
const link = () => group()?.querySelector<HTMLAnchorElement>('a');
const openNew = () => click(button(page.host, label('create')));
const openOffer = (who: string, name = 'changeName') =>
  click(button(page.host, label(name, { who })));
const planSelect = () => field(dialog(), label('plan'));
const choosePlan = async (value: string) => {
  const select = planSelect() as HTMLSelectElement;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};
const save = () => click(button(dialog(), 'Save'));
const saveDraft = () => click(button(dialog(), label('saveDraft')));
const lastSaved = () => fake.save.mock.calls.at(-1)?.[0] as TrialOfferSaveInput;
const note = () => dialog().querySelector('[data-slot="form-note"]')?.textContent;
const row = (id: string) => page.host.querySelector<HTMLElement>(`tr[data-offer="${id}"]`);
/** A new offer with the fields filled in that it needs. */
const fillNew = async (plan?: string) => {
  await openNew();
  await type(field(dialog(), label('field.code')), 'spring-fair');
  await type(field(dialog(), label('field.days')), '14');
  if (plan) await choosePlan(plan);
};

beforeEach(() => {
  stored = [PRICED, DRAFT];
  prices = {
    small: pricesOf('small', [USED, OWN, STOPPED]),
    large: pricesOf('large', [LARGE, LARGE_OWN]),
  };
  refused = null;
  made = 0;
  fake.permissions = ['tenants.read', 'plans.write'];
  fake.figures.mockReset().mockResolvedValue({ offers: [] });
  fake.list.mockReset().mockImplementation(async () => structuredClone({ offers: stored }));
  fake.prices.mockReset().mockImplementation(async ({ key }: { key: string }) => {
    return structuredClone(prices[key]);
  });
  fake.save.mockReset().mockImplementation(async (sent: TrialOfferSaveInput) => {
    const { id, expectedVersion, days, ...input } = trialOfferSaveInputSchema.parse(sent);
    const current = stored.find((o) => o.id === id);
    if (typeof refused === 'string') throw refusal('CONFLICT', { reason: refused });
    if (refused) throw refusal('VALIDATION', { issues: refused });
    if (id !== undefined && (current?.version !== expectedVersion || !current?.offered)) {
      throw refusal('CONFLICT', { reason: 'stale' });
    }
    made += 1;
    const found = Object.values(prices)
      .flatMap((answer) => answer.lines)
      .find((l) => l.id === input.priceId);
    const next: TrialOffer = {
      ...(current ?? offer({ uses: 0 })),
      ...(input as Partial<TrialOffer>),
      ...(days === null ? {} : { days }),
      price: found ? priceOf(found) : null,
      limits: withTrialGuards(input.limits ?? {}),
      status: input.status ?? current?.status ?? 'active',
      id: id ?? `n${made}`,
      family: current?.family ?? `n${made}`,
      version: `w${made}`,
    };
    if (current && current.status !== 'draft' && differences(current, next).length > 0) {
      next.id = `n${made}`;
      stored = stored.map((o) => (o.family === current.family ? { ...o, offered: false } : o));
    }
    if (next.id === `n${made}`) next.createdAt = '2026-12-09T08:00:00.000Z';
    stored = [next, ...stored.filter((o) => o.id !== next.id)];
    return structuredClone(next);
  });
  fake.reoffer.mockReset();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await page?.unmount();
});

describe('the states of the field', () => {
  it('no plan yet: asks for one first, and nothing is read', async () => {
    stored = [];
    await draw();
    await openNew();
    expect(text()).toContain(p('choosePlan'));
    expect(radios().map((r) => r.value)).toEqual(['']);
    expect(chosen()).toBe('');
    expect(fake.prices).not.toHaveBeenCalled();
    expect(link()).toBeNull();
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('while they are read, then the finished lines of the present mode with what each is', async () => {
    stored = [];
    prices.small = pricesOf('small', [
      USED,
      OWN,
      STOPPED,
      ready('p-making', 700, { state: 'making', check: null }),
      ready('p-live', 800, { livemode: true, check: null }),
    ]);
    let give: (value: PlanPrices) => void = () => {};
    fake.prices.mockReturnValueOnce(
      new Promise((resolve) => {
        give = resolve;
      }),
    );
    await draw();
    await openNew();
    await choosePlan('small');
    expect(text()).toContain(tx('plansPage.prices.loading'));
    await act(async () => give(prices.small as PlanPrices));
    await settle();
    expect(radios().map((r) => r.value)).toEqual(['', 'p-used', 'p-own', 'p-stopped']);
    const said = radios().map((r) => r.closest('label')?.textContent ?? '');
    expect(said[0]).toBe(p('plans'));
    expect(said[1]).toContain(words('€9.00 (EUR)'));
    expect(said[1]).toContain(tx('plansPage.prices.state.in_use'));
    expect(said[2]).toContain(words('€5.00 (EUR)'));
    expect(said[2]).toContain(tx('plansPage.prices.state.ready'));
    expect(said[3]).toContain(words('€15.00 (EUR)', 'year'));
    expect(said[3]).toContain(tx('plansPage.prices.state.stopped'));
    // Each state is a badge beside its price, and the group names the choice.
    expect(group()?.querySelectorAll('label [data-slot="badge"]')).toHaveLength(3);
    expect(group()?.querySelector('legend')?.textContent).toBe(label('field.price'));
    expect(pays()).toBe(p('paysPlan', { price: words('€9.00 (EUR)') }));
    expect(link()?.getAttribute('href')).toBe('/plans/small');
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('they could not be read: says so, and "Try again" reads them', async () => {
    stored = [];
    fake.prices.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await draw();
    await openNew();
    await choosePlan('small');
    expect(text()).toContain(tx('plansPage.prices.failed'));
    expect(radios().map((r) => r.value)).toEqual(['']);
    await click(button(group() as HTMLElement, tx('pageParts.retry')));
    expect(radios()).toHaveLength(4);
    expect(text()).not.toContain(tx('plansPage.prices.failed'));
  });

  it('read again when staff come back to the tab: a new price is there, one that is gone is unread', async () => {
    stored = [];
    await draw();
    await openNew();
    await choosePlan('small');
    await click(radio('p-own'));
    const back = async () => {
      await act(async () => window.dispatchEvent(new Event('visibilitychange')));
      await settle();
    };
    prices.small = pricesOf('small', [USED, OWN, ready('p-new', 600)]);
    await back();
    expect(radios().map((r) => r.value)).toEqual(['', 'p-used', 'p-own', 'p-new']);
    expect(chosen()).toBe('p-own');
    prices.small = pricesOf('small', [USED]);
    await back();
    expect(chosen()).toBeUndefined();
    expect(pays()).toBe(p('unread'));
  });

  it('no payment key, or no finished price: why there is no choice', async () => {
    stored = [];
    prices.small = pricesOf('small', [USED, OWN], { mode: null });
    prices.large = pricesOf('large', [ready('p-making', 700, { state: 'making', check: null })]);
    await draw();
    await openNew();
    await choosePlan('small');
    expect(radios()).toHaveLength(1);
    expect(text()).toContain(p('noKey'));
    await choosePlan('large');
    expect(radios()).toHaveLength(1);
    expect(text()).toContain(p('noLines'));
    expect(text()).not.toContain(p('noKey'));
    expect(link()?.getAttribute('href')).toBe('/plans/large');
  });

  it("the plan's price: today's one, and none that is in use", async () => {
    stored = [];
    const today = { amountMinor: 900, currency: 'EUR', interval: 'month', tax: 'inclusive' };
    prices.small = pricesOf('small', [OWN], { today: today as PlanPrices['today'] });
    prices.large = pricesOf('large', [STOPPED]);
    await draw();
    await openNew();
    await choosePlan('small');
    expect(pays()).toContain(
      tx('plansPage.prices.today.sold', { price: words('€9.00 (EUR)', 'month', 'inclusive') }),
    );
    await choosePlan('large');
    expect(pays()).toContain(tx('plansPage.prices.noneInUse'));
  });

  it("an amount is written with its currency's own decimals", async () => {
    stored = [];
    prices.small = pricesOf('small', [
      USED,
      ready('p-yen', 500, { currency: 'JPY' }),
      ready('p-dinar', 12345, { currency: 'KWD' }),
    ]);
    await draw();
    await openNew();
    await choosePlan('small');
    await click(radio('p-yen'));
    expect(pays()).toContain('¥500 (JPY)');
    await click(radio('p-dinar'));
    expect(pays()).toContain('12.345');
  });

  it.each(['archived', 'differs', 'missing'] as const)(
    'a price that Stripe does not sell (%s) says so where it is chosen from',
    async (check) => {
      stored = [];
      prices.small = pricesOf('small', [USED, { ...OWN, check }]);
      await draw();
      await openNew();
      await choosePlan('small');
      const said = tx(`plansPage.prices.check.${check}`);
      expect(radio('p-own').closest('label')?.textContent).toContain(said);
      expect(radio('p-used').closest('label')?.textContent).not.toContain(said);
      // Chosen, it says what that means for the offer.
      expect(text()).not.toContain(p('nobody'));
      await click(radio('p-own'));
      expect(text()).toContain(p('nobody'));
    },
  );
});

describe('what is read is what is sent', () => {
  it('a new offer with a price, and its sentence before the save', async () => {
    stored = [];
    await draw();
    await fillNew('small');
    await click(radio('p-own'));
    expect(pays()).toBe(p('pays', { price: words('€5.00 (EUR)') }));
    await saveDraft();
    expect(lastSaved()).toMatchObject({ planKey: 'small', priceId: 'p-own', status: 'draft' });
    expect(dialogs()).toBe(0);
    expect(row('n1')?.textContent).toContain(words('€5.00 (EUR)'));
  });

  it("without one: none, and the list says nothing of a price of the offer's own", async () => {
    stored = [];
    await draw();
    await fillNew('small');
    await saveDraft();
    expect(lastSaved().priceId).toBeNull();
    expect(row('n1')?.querySelector('[data-slot="offer-price"]')).toBeNull();
  });

  it('another price of a published offer makes a version, and so does going back to none', async () => {
    stored = [PRICED];
    await draw();
    await openOffer('autumn-fair');
    expect(chosen()).toBe('p-own');
    expect(note()).toBe('');
    await click(radio('p-used'));
    expect(note()).toBe(label('newVersion'));
    await save();
    expect(lastSaved()).toMatchObject({ id: 'a1', priceId: 'p-used', expectedVersion: 'v1' });
    await openOffer('autumn-fair');
    await click(radio(''));
    expect(note()).toBe(label('newVersion'));
    await save();
    expect(lastSaved()).toMatchObject({ id: 'n1', priceId: null });
    // The earlier versions say what each was sold at.
    await openOffer('autumn-fair');
    const differs = (id: string) =>
      dialog().querySelector(`[data-version="${id}"] [data-differs="priceId"]`)?.textContent;
    const field = label('field.price');
    expect(differs('a1')).toBe(label('differs', { field, value: words('€5.00 (EUR)') }));
    expect(differs('n1')).toBe(label('differs', { field, value: words('€9.00 (EUR)') }));
  });

  it('an earlier version without a price says so', async () => {
    stored = [
      offer({ id: 'a2', ...at(OWN), createdAt: '2026-12-03T08:00:00.000Z' }),
      offer({ offered: false }),
    ];
    await draw();
    await openOffer('autumn-fair');
    expect(dialog().querySelector('[data-version="a1"] [data-differs]')?.textContent).toBe(
      label('differs', { field: label('field.price'), value: p('plans') }),
    );
  });

  it('a price nobody touched goes back as it was, also when the prices cannot be read', async () => {
    stored = [PRICED];
    fake.prices.mockRejectedValue(refusal('INTERNAL_SERVER_ERROR'));
    await draw();
    await openOffer('autumn-fair');
    expect(chosen()).toBe('p-own');
    expect(pays()).toBe(p('pays', { price: words('€5.00 (EUR)') }));
    await type(field(dialog(), label('field.maxUses')), '50');
    expect(note()).toBe('');
    await save();
    expect(lastSaved()).toMatchObject({ maxUses: 50, priceId: 'p-own' });
  });

  it('and when the line is of the other mode: it stands there, and says that it is not sold here', async () => {
    stored = [PRICED];
    prices.small = pricesOf('small', [USED, { ...OWN, livemode: true, check: null }]);
    await draw();
    await openOffer('autumn-fair');
    expect(chosen()).toBe('p-own');
    expect(text()).toContain(p('otherMode'));
    expect(text()).toContain(p('nobody'));
  });
});

describe('another plan', () => {
  it('the choice goes back to the first and says so; no price of the old plan is sent', async () => {
    stored = [DRAFT];
    await draw();
    await openOffer('winter-fair');
    expect(chosen()).toBe('p-own');
    await choosePlan('large');
    expect(chosen()).toBe('');
    expect(radios().map((r) => r.value)).toEqual(['', 'p-large', 'p-large-own']);
    expect(text()).toContain(p('planChanged'));
    expect(pays()).toBe(p('paysPlan', { price: words('€40.00 (EUR)') }));
    await saveDraft();
    expect(lastSaved()).toMatchObject({ planKey: 'large', priceId: null });
  });

  it('back at the first plan the old price is not chosen again by itself', async () => {
    stored = [DRAFT];
    await draw();
    await openOffer('winter-fair');
    await choosePlan('large');
    await choosePlan('small');
    expect(chosen()).toBe('');
    await click(radio('p-own'));
    expect(text()).not.toContain(p('planChanged'));
    await saveDraft();
    // As it was opened: nothing is to be saved.
    expect(fake.save).not.toHaveBeenCalled();
  });

  it('nothing is said where nothing was chosen', async () => {
    stored = [];
    await draw();
    await openNew();
    await choosePlan('small');
    await choosePlan('large');
    expect(text()).not.toContain(p('planChanged'));
  });

  it('a late answer for the plan chosen before is not offered', async () => {
    stored = [];
    let late: (value: PlanPrices) => void = () => {};
    fake.prices.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late = resolve;
        }),
    );
    await draw();
    await fillNew('small');
    await choosePlan('large');
    expect(radios().map((r) => r.value)).toEqual(['', 'p-large', 'p-large-own']);
    await act(async () => late(prices.small as PlanPrices));
    await settle();
    expect(radios().map((r) => r.value)).toEqual(['', 'p-large', 'p-large-own']);
    await click(radio('p-large-own'));
    await saveDraft();
    expect(lastSaved()).toMatchObject({ planKey: 'large', priceId: 'p-large-own' });
  });
});

describe('somebody else saved meanwhile', () => {
  const newer = (over: Partial<TrialOffer>) => {
    stored = stored.map((o) => ({ ...o, ...over, version: 'v2' }));
  };

  it('an untouched price is the newest one', async () => {
    stored = [PRICED];
    await draw();
    await openOffer('autumn-fair');
    newer(at(USED));
    await type(field(dialog(), label('field.days')), '40');
    await save();
    expect(chosen()).toBe('p-used');
    expect(pays()).toBe(p('pays', { price: words('€9.00 (EUR)') }));
    await save();
    expect(lastSaved()).toMatchObject({ days: 40, priceId: 'p-used', expectedVersion: 'v2' });
  });

  it('a chosen one stays, and theirs is said', async () => {
    stored = [PRICED];
    await draw();
    await openOffer('autumn-fair');
    newer(at(STOPPED));
    await click(radio('p-used'));
    await save();
    expect(chosen()).toBe('p-used');
    const theirs = words('€15.00 (EUR)', 'year');
    expect(text()).toContain(tx('pageParts.newest', { value: theirs }));
    await save();
    expect(lastSaved()).toMatchObject({ priceId: 'p-used', expectedVersion: 'v2' });
  });

  it('my plan stays without their price, which is one of the other plan', () => {
    const none = offer({ status: 'draft' });
    const typed = { ...valuesOf(none), planKey: 'large' };
    const { values, mine } = afterStale(typed, valuesOf(none), { ...none, ...at(OWN) }, []);
    expect(values).toMatchObject({ planKey: 'large', priceId: '' });
    // A second one does not bring it either.
    const again = afterStale(values, valuesOf({ ...none, ...at(OWN) }), { ...none, ...at(USED) }, [
      ...mine,
    ]);
    expect(again.values).toMatchObject({ planKey: 'large', priceId: '' });
  });

  it.each(['draft', 'active'] as const)(
    'a plan I chose keeps the price I read beside it when they chose the same plan with a price (%s)',
    async (status) => {
      stored = [offer({ id: 'd1', family: 'd1', code: 'winter-fair', status: 'draft' })];
      await draw();
      await openOffer('winter-fair');
      await choosePlan('large');
      expect(pays()).toBe(p('paysPlan', { price: words('€40.00 (EUR)') }));
      newer({ status, planKey: 'large', ...at(LARGE_OWN) });
      await saveDraft();
      expect(chosen()).toBe('');
      expect(pays()).toBe(p('paysPlan', { price: words('€40.00 (EUR)') }));
      expect(text()).toContain(tx('pageParts.newest', { value: words('€30.00 (EUR)') }));
      await (status === 'draft' ? saveDraft() : save());
      expect(lastSaved()).toMatchObject({ planKey: 'large', priceId: null, expectedVersion: 'v2' });
    },
  );

  it('their plan comes with their price: one I chose was of the plan before, and that is said', async () => {
    stored = [DRAFT];
    await draw();
    await openOffer('winter-fair');
    await click(radio('p-used'));
    newer({ planKey: 'large', ...at(LARGE_OWN) });
    await saveDraft();
    expect((planSelect() as HTMLSelectElement).value).toBe('large');
    expect(chosen()).toBe('p-large-own');
    expect(text()).toContain(p('planChanged'));
    await type(field(dialog(), label('field.days')), '9');
    await saveDraft();
    expect(lastSaved()).toMatchObject({ planKey: 'large', priceId: 'p-large-own' });
  });
});

describe('a refusal', () => {
  const CODES = [
    'invalid_id',
    'unknown_price',
    'other_plan',
    'payments_not_set_up',
    'other_mode',
    'not_ready',
    'price_differs',
    'take_over_first',
    'not_answered',
  ] as const;

  it.each(CODES)('%s stands at the field in words, and takes the focus', async (code) => {
    stored = [PRICED];
    await draw();
    await openOffer('autumn-fair');
    await click(radio('p-used'));
    refused = [{ path: 'priceId', code }];
    await save();
    expect(groupRefusal()).toBe(label(`issue.${code}`));
    expect(document.activeElement).toBe(group());
    // The way to the plan's prices stands below it.
    expect(link()?.getAttribute('href')).toBe('/plans/small');
    expect(chosen()).toBe('p-used');
    expect(accessProblems(dialog())).toEqual([]);
    // Another choice is another question: what was said of the last one goes.
    await click(radio('p-stopped'));
    expect(groupRefusal()).toBeUndefined();
  });

  it.each(CODES)(
    'of an earlier version that is offered again: %s, in its question',
    async (code) => {
      stored = [
        offer({ id: 'a2', createdAt: '2026-12-03T08:00:00.000Z' }),
        offer({ offered: false, ...at(OWN) }),
      ];
      fake.reoffer.mockRejectedValue(refusal('VALIDATION', { issues: [{ path: 'id', code }] }));
      await draw();
      await openOffer('autumn-fair');
      const again = dialog().querySelector<HTMLElement>('[data-version="a1"] button');
      await click(again as HTMLElement);
      await click(button(dialog(), label('reoffer')));
      expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(label(`issue.${code}`));
    },
  );

  it('of one that changed meanwhile: says so, and the offers are read again', async () => {
    stored = [
      offer({ id: 'a2', createdAt: '2026-12-03T08:00:00.000Z' }),
      offer({ offered: false, ...at(OWN) }),
    ];
    fake.reoffer.mockRejectedValue(refusal('CONFLICT', { reason: 'stale' }));
    await draw();
    await openOffer('autumn-fair');
    await click(dialog().querySelector<HTMLElement>('[data-version="a1"] button') as HTMLElement);
    const before = fake.list.mock.calls.length;
    await click(button(dialog(), label('reoffer')));
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(label('reofferStale'));
    expect(fake.list.mock.calls.length).toBeGreaterThan(before);
    expect(page.client.getQueryData(offersQuery({}).queryKey)).toBeDefined();
  });
});

describe('who can only read', () => {
  it('without plans.write: the price and its sentence, and nothing can be chosen', async () => {
    fake.permissions = ['tenants.read'];
    await draw();
    await openOffer('autumn-fair', 'viewName');
    expect(chosen()).toBe('p-own');
    expect(pays()).toBe(p('pays', { price: words('€5.00 (EUR)') }));
    expect(radios().every((r) => r.matches(':disabled') || r.closest('fieldset:disabled'))).toBe(
      true,
    );
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('an ended offer', async () => {
    stored = [{ ...PRICED, status: 'ended' }];
    await draw();
    await openOffer('autumn-fair', 'viewName');
    expect(dialog().textContent).toContain(label('endedReadOnly'));
    expect(chosen()).toBe('p-own');
    expect(radio('p-used').closest('fieldset:disabled')).not.toBeNull();
  });
});

describe('the list', () => {
  it('a running offer whose price is archived says that it is not sold', async () => {
    prices.small = pricesOf('small', [USED, { ...OWN, check: 'archived' }]);
    stored = [PRICED, { ...PRICED, id: 'e1', family: 'e1', code: 'old-fair', status: 'ended' }];
    await draw();
    const archived = tx('plansPage.prices.check.archived');
    expect(row('a1')?.querySelector('[data-slot="offer-price"]')?.textContent).toBe(
      words('€5.00 (EUR)'),
    );
    expect(row('a1')?.querySelector('[data-slot="offer-unsold"]')?.textContent).toBe(archived);
    // An ended one sells to nobody anyway.
    expect(row('e1')?.textContent).toContain(words('€5.00 (EUR)'));
    expect(row('e1')?.querySelector('[data-slot="offer-unsold"]')).toBeNull();
    // Once for the plan, however many offers it has.
    expect(fake.prices.mock.calls).toEqual([[{ key: 'small' }]]);
  });

  it('one that is sold says nothing, and the list waits for no answer of Stripe', async () => {
    fake.prices.mockReturnValue(new Promise(() => {}));
    await draw();
    expect(row('a1')?.textContent).toContain(words('€5.00 (EUR)'));
    expect(page.host.querySelector('[data-slot="offer-unsold"]')).toBeNull();
    stored = [offer({})];
    fake.prices.mockClear();
    await page.unmount();
    await draw();
    // No offer has a price of its own: nothing is asked.
    expect(fake.prices).not.toHaveBeenCalled();
  });
});

describe('the places that are held', () => {
  const figures = (held: number, waiting: number) => {
    const all = { signups: 9, workspaces: 2, paying: 1 };
    fake.figures.mockResolvedValue({
      offers: [{ family: 'a1', versions: [{ id: 'a1', ...all }], all, held, waiting }],
    });
  };
  const used = () => row('a1')?.querySelector(`[data-label="${label('used')}"]`)?.textContent;

  it('stand beside what is used: held by open payment pages, and paid without a company yet', async () => {
    stored = [PRICED];
    figures(3, 1);
    await draw();
    expect(used()).toContain(label('usedOf', { uses: 2, max: 40 }));
    expect(used()).toContain(label('held', { count: 3 }));
    expect(used()).toContain(label('waiting', { count: 1 }));
    expect(page.host.textContent).toContain(label('placesHelp'));
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('none: nothing is said, and the one without a limit has none', async () => {
    stored = [PRICED];
    figures(0, 0);
    await draw();
    expect(used()).toBe(label('usedOf', { uses: 2, max: 40 }));
  });
});

describe('the keyboard', () => {
  it('reaches the choice, and the space bar chooses', async () => {
    stored = [DRAFT];
    await draw();
    await openOffer('winter-fair');
    await tabTo(radio('p-own'));
    radio('p-used').focus();
    await press(' ');
    expect(chosen()).toBe('p-used');
    expect(pays()).toBe(p('pays', { price: words('€9.00 (EUR)') }));
    await tabTo(link() as HTMLElement);
    // What was typed stays in this tab.
    expect(link()?.target).toBe('_blank');
    expect(link()?.rel).toContain('noopener');
  });
});
