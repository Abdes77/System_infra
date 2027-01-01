// The terms on the signup pages (TOF1S02, Q42.101 and Q42.102): what is shown for each answer of
// `signup.terms`, when it is asked, what `signup.start` is told the visitor saw, and what happens
// when the answer differs from what was shown. The API is stubbed; the catalogs are the real ones.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Asked } from '../src/views/signup/asked';
import { SignupDonePage } from '../src/views/signup/done';
import { SignupPage } from '../src/views/signup/signup';
import type { Terms } from '../src/views/signup/terms';
import { accessProblems } from './access-problems';

const stub = vi.hoisted(() => ({
  terms: vi.fn(),
  start: vi.fn(),
  verify: vi.fn(),
  status: vi.fn(),
}));

vi.mock('../src/api', () => ({
  api: { signup: stub },
  sendCode: vi.fn(),
  signInWithCode: vi.fn(),
  emitAppEvent: vi.fn(),
  signOut: vi.fn(),
  forgetFetched: () => {},
  // The other tabs: none here (signup-accounts.test.tsx has them).
  sessionSignal: async () => ({ onSession: () => () => {} }),
  errorCode: (error: unknown) => (error as { code?: string } | null)?.code,
  needsSecondFactor: () => false,
}));
const app = vi.hoisted(() => ({ env: 'production' }));
vi.mock('../src/views/show-switch', () => ({
  get showSwitch() {
    return app.env;
  },
}));
vi.mock('../src/host', () => ({ isAppHost: () => true, redeemUrl: (url: string) => url }));
vi.mock('@tanstack/react-router', () => {
  const router = { history: { replace: () => {} } };
  return {
    useRouter: () => router,
    Link: ({ children }: { children: ReactNode }) => <a href="/signup">{children}</a>,
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const catalog = (lang: string) =>
  JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8')) as {
    billing: { signup: Record<string, unknown> };
  };
const i18n = await initI18n({
  fetcher: async (url) => ({
    ok: true,
    json: async () => catalog(url.includes('ar-XB') ? 'ar-XB' : 'en'),
  }),
});
const tx = (key: string, values: Record<string, unknown> = {}): string => {
  if (!i18n.exists(`billing:signup.${key}`, values)) throw new Error(`no catalog text ${key}`);
  return i18n.t(`billing:signup.${key}`, values);
};

type Offer = NonNullable<Terms['offer']>;
type Price = NonNullable<Terms['price']>;

const PRICE: Price = { amount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' };
const OFFER: Offer = {
  id: 'o1',
  days: 14,
  cardRequired: true,
  featuresOff: [],
  limits: { seats: null, records: null },
};
const PLAN = { key: 'standard', name: 'Standard', description: { en: 'Everything a team needs.' } };

/** An answer of `signup.terms` without an offer, changed by `over`. */
function answer(over: Partial<Terms> = {}): Terms {
  const seats = over.seats ?? 1;
  const price = over.price === undefined ? PRICE : over.price;
  return {
    plan: PLAN,
    offer: null,
    price,
    seats,
    total: price && price.amount * seats,
    after: null,
    ...over,
  };
}
const withCard = (over: Partial<Offer> = {}, more: Partial<Terms> = {}) =>
  answer({ offer: { ...OFFER, ...over }, after: { kind: 'charged' }, ...more });
const cardless = (over: Partial<Offer> = {}, more: Partial<Terms> = {}) =>
  answer({
    offer: { ...OFFER, cardRequired: false, ...over },
    after: { kind: 'read_only' },
    ...more,
  });

const PAY = 'https://pay.example/c';
const paid = { signupId: 's1', checkoutUrl: PAY };
const startCard = { ...paid, trial: { days: 14, cardRequired: true }, verify: false };
const startCode = { signupId: 's1', trial: { days: 14, cardRequired: false }, verify: true };
const refused = (path: string, code: string, message?: string) =>
  Object.assign(new Error('VALIDATION'), {
    code: 'VALIDATION',
    data: { issues: [{ path, code, ...(message === undefined ? {} : { message }) }] },
  });
const CHANGED = () => refused('seen', 'terms_changed');

let host: HTMLElement;
let root: Root;
let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  window.sessionStorage.clear();
  for (const fn of Object.values(stub)) fn.mockReset();
  stub.terms.mockResolvedValue(answer());
  assign = vi.fn();
  vi.spyOn(window.location, 'assign').mockImplementation(assign as never);
  vi.stubGlobal('fetch', async () => ({
    ok: true,
    status: 200,
    json: async () => ({ user: { id: 'u-a' } }),
  }));
  vi.stubGlobal('__BUILD_ID__', 'test');
});

afterEach(async () => {
  vi.useRealTimers();
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  app.env = 'production';
  document.documentElement.removeAttribute('dir');
  document.documentElement.removeAttribute('lang');
  await i18n.changeLanguage('en');
});

async function settle() {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function render(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>{node}</QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await settle();
}

const open = (asked: Asked = {}) =>
  render(<SignupPage cancelled={false} asked={asked} onVerified={() => {}} />);

const text = () => host.textContent ?? '';
const section = () => host.querySelector<HTMLElement>('[data-slot="signup-terms"]');
const terms = () => section()?.textContent ?? '';
const input = (id: string) => {
  const found = host.querySelector<HTMLInputElement>(`#${id}`);
  if (!found) throw new Error(`no field ${id}`);
  return found;
};
const submit = () => {
  const found = host.querySelector<HTMLButtonElement>('form button[type="submit"]');
  if (!found) throw new Error(`no button in: ${text()}`);
  return found;
};
const unavailable = () => submit().getAttribute('aria-disabled') === 'true';
const button = (name: string) => {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}" in: ${text()}`);
  return found;
};
const alerts = () => [...host.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
/** How often `what` stands on the page. */
const times = (what: string) => text().split(what).length - 1;

async function type(id: string, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(input(id), value);
    input(id).dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function leave(id: string) {
  await act(async () => {
    input(id).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
  await settle();
}

async function press(el: HTMLElement) {
  await act(async () => el.click());
  await settle();
}

async function fill() {
  await type('workspace-name', 'Acme Ltd');
}

async function send() {
  await fill();
  await press(submit());
}

/** An answer the test gives when it likes. */
function later<T>() {
  let give: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => {
    give = resolve;
  });
  return { promise, give };
}

describe('what the terms say', () => {
  it('without an offer: plan, price, total, payment from today and tax', async () => {
    await open();
    expect(stub.terms).toHaveBeenCalledTimes(1);
    expect(stub.terms).toHaveBeenCalledWith({ seats: 1 });
    expect(section()?.querySelector('h2')?.textContent).toBe(tx('termsTitle'));
    expect(section()?.getAttribute('aria-live')).toBe('polite');
    for (const said of [
      'Plan: Standard',
      'Everything a team needs.',
      tx('noFreeDays'),
      tx('cardNeeded'),
      '€9.00 per seat and month',
      'Total for 1 seat: €9.00 per month',
      tx('taxAdded'),
    ]) {
      expect(terms()).toContain(said);
    }
    expect(terms()).not.toContain(tx('leftOut'));
    expect(submit().textContent).toBe(tx('continueToPayment'));
    expect(unavailable()).toBe(false);
    expect(accessProblems(host)).toEqual([]);
  });

  it('an offer with a card: days, card, seller, what is left out, limits and what follows', async () => {
    stub.terms.mockResolvedValue(
      withCard(
        {
          featuresOff: ['ai.chat', 'records.csv', 'some.new', 'other.new'],
          limits: { seats: 3, records: 500 },
          title: { en: 'Spring' },
          description: { en: 'For new teams.' },
          kinds: ['contact'],
        },
        { seller: 'Sample Seller Ltd', seats: 3 },
      ),
    );
    await open({ offer: 'spring', seats: 3 });
    for (const said of [
      'Spring',
      'For new teams.',
      tx('freeFor', { count: 14 }),
      tx('cardNeeded'),
      tx('feature.aiChat'),
      tx('feature.csv'),
      tx('feature.other'),
      'At most 3 users.',
      'At most 500 records.',
      tx('limitKinds'),
      'Total for 3 seats: €27.00 per month',
      tx('termsCard'),
      'Sold by Sample Seller Ltd.',
    ]) {
      expect(terms()).toContain(said);
    }
    // One general text for the features without a name, and never a key.
    expect(times(tx('feature.other'))).toBe(1);
    expect(terms()).not.toMatch(/ai\.chat|some\.new|contact/);
    // A code was given: the button does not speak of a payment.
    expect(submit().textContent).toBe(tx('verify'));
    expect(accessProblems(host)).toEqual([]);
  });

  it('an offer without a card: no card, and the unpaid end once', async () => {
    stub.terms.mockResolvedValue(cardless());
    await open();
    expect(terms()).toContain(tx('cardNotNeeded'));
    expect(times(tx('unpaidLater'))).toBe(1);
    // A six-digit code follows, also without a code in the form.
    expect(submit().textContent).toBe(tx('verify'));
    expect(accessProblems(host)).toEqual([]);
  });

  // The browser journey (e2e/plan-and-settings.spec.ts) waits for these two sentences and then
  // fills "Code": the form must hold neither, nor take the typing while `start` runs.
  it('the form is not taken for the step of the code', async () => {
    const started = later<unknown>();
    stub.terms.mockResolvedValue(cardless());
    stub.start.mockReturnValue(started.promise);
    await open({ offer: 'spring' });
    const awaited = ['14 days free.', 'your workspace becomes read-only'];
    const held = () => awaited.filter((said) => text().toLowerCase().includes(said));
    expect(held()).toEqual([]);
    expect(input('offer').readOnly).toBe(false);
    expect(input('seats').readOnly).toBe(false);
    await send();
    expect(held()).toEqual([]);
    expect(input('offer').readOnly).toBe(true);
    // A new code is a new `start` with the seats of the form: those of the terms shown.
    expect(input('seats').readOnly).toBe(true);
    started.give(startCode);
    await settle();
    expect(held()).toEqual(awaited);
    expect(host.querySelector('#offer')).toBeNull();
    expect(host.querySelector('#trial-code')).not.toBeNull();
  });

  it('an offer without an end', async () => {
    stub.terms.mockResolvedValue(withCard({ days: null }));
    await open();
    expect(terms()).toContain(tx('termsNoEnd'));
    expect(terms()).toContain(tx('termsCharged'));
    expect(terms()).not.toContain('before the trial ends');
  });

  it('an unknown way of going on gets a general sentence, with its title', async () => {
    stub.terms.mockResolvedValue(
      cardless({}, { after: { kind: 'later_kind', title: { en: 'A smaller plan' } } }),
    );
    await open();
    expect(terms()).toContain(tx('termsAfterOther'));
    expect(terms()).toContain('A smaller plan');
    expect(terms()).not.toContain('later_kind');
  });

  it.each([
    ['inclusive', false],
    ['exclusive', true],
    ['unspecified', true],
  ] as const)('tax %s: the sentence on added tax is there: %s', async (tax, added) => {
    stub.terms.mockResolvedValue(answer({ price: { ...PRICE, tax, interval: 'year' } }));
    stub.start.mockResolvedValue(paid);
    await open();
    expect(terms()).toContain('€9.00 per seat and year');
    expect(terms()).toContain('per year');
    expect(terms().includes(tx('taxAdded'))).toBe(added);
    await send();
    expect(stub.start.mock.calls[0]?.[0].seen).toEqual({
      offerId: null,
      days: null,
      amount: 900,
      currency: 'eur',
      interval: 'year',
      tax,
    });
  });

  it('no price where one is needed: said, and nothing can be confirmed', async () => {
    for (const none of [answer({ price: null }), withCard({}, { price: null })]) {
      stub.terms.mockResolvedValue(none);
      await open();
      expect(terms()).toContain(tx('planUnpayable'));
      // Nothing is said about a payment page that cannot be reached.
      expect(terms()).not.toContain(tx('termsCard'));
      expect(unavailable()).toBe(true);
      expect(submit().getAttribute('aria-describedby')).toBe('signup-terms');
      await send();
      expect(stub.start).not.toHaveBeenCalled();
      expect(accessProblems(host)).toEqual([]);
      act(() => root.unmount());
      root = createRoot(host);
    }
  });

  it('a price without a total (an amount that is rounded up): per seat, no total line, and it goes on', async () => {
    const price: Price = { amount: 2991, currency: 'huf', interval: 'month', tax: 'unspecified' };
    stub.terms.mockResolvedValue(answer({ price, seats: 3, total: null }));
    stub.start.mockResolvedValue(paid);
    await open();
    const said = host.querySelector('[data-slot="signup-terms-price"]')?.textContent ?? '';
    expect(said).toContain('2,991 per seat and month');
    // No total is made up from the amount per seat: the payment page shows what is charged.
    expect(host.querySelector('[data-slot="signup-terms-total"]')).toBeNull();
    expect(terms()).not.toContain('Total');
    expect(terms()).not.toContain('8,973');
    expect(said).toContain(tx('taxAdded'));
    expect(terms()).not.toContain(tx('planUnpayable'));
    expect(unavailable()).toBe(false);
    expect(accessProblems(host)).toEqual([]);
    await send();
    expect(stub.start.mock.calls[0]?.[0].seen).toEqual({
      offerId: null,
      days: null,
      amount: 2991,
      currency: 'huf',
      interval: 'month',
      tax: 'unspecified',
    });
    expect(assign).toHaveBeenCalledWith(PAY);
  });

  it('a price that cannot be read now, without a card: said, and it goes on', async () => {
    stub.terms.mockResolvedValue(cardless({}, { price: null, priceUnknown: true }));
    stub.start.mockResolvedValue(startCode);
    await open();
    expect(terms()).toContain(tx('priceUnknown'));
    expect(unavailable()).toBe(false);
    expect(accessProblems(host)).toEqual([]);
    await send();
    expect(stub.start.mock.calls[0]?.[0].seen).toEqual({
      offerId: 'o1',
      days: 14,
      amount: null,
      currency: null,
      interval: null,
      tax: null,
    });
  });

  it('a plan without a price and an offer without a card: nothing is charged now', async () => {
    stub.terms.mockResolvedValue(cardless({}, { price: null }));
    await open();
    expect(terms()).toContain(tx('noPriceNow'));
    expect(unavailable()).toBe(false);
  });

  it('a code that was not applied is said beside what applies instead', async () => {
    for (const without of [answer(), withCard({ days: 9 })]) {
      stub.terms.mockResolvedValue({ ...without, codeUnused: true });
      await open({ offer: 'old' });
      expect(terms()).toContain(tx('codeUnused'));
      expect(terms()).toContain(without.offer ? tx('freeFor', { count: 9 }) : tx('noFreeDays'));
      expect(stub.start).not.toHaveBeenCalled();
      expect(accessProblems(host)).toEqual([]);
      act(() => root.unmount());
      root = createRoot(host);
    }
    // Only the answer says it: a code beside terms without an offer is no such case by itself.
    stub.terms.mockResolvedValue(answer());
    await open({ offer: 'old' });
    expect(terms()).not.toContain(tx('codeUnused'));
  });
});

describe('an offer without an end and without a card', () => {
  const endless = (over: Partial<Offer> = {}, more: Partial<Terms> = {}) =>
    cardless({ days: null, ...over }, { after: null, ...more });
  const startEndless = { signupId: 's1', trial: { cardRequired: false }, verify: true };
  /** What would speak of an end, a trial or a charge. */
  const WRONG = /trial|\bdays?\b|read-only|is charged|Total for/i;

  it('says "No end. No card.", and nothing of a charge or of what follows', async () => {
    for (const more of [
      {},
      { price: null },
      { price: null, priceUnknown: true as const },
      // An older server said this of every offer without a card.
      { after: { kind: 'read_only' } },
    ]) {
      stub.terms.mockResolvedValue(endless({ limits: { seats: 2, records: 50 } }, more));
      await open();
      expect(terms()).toContain(tx('termsNoEnd'));
      expect(terms()).toContain(tx('cardNotNeeded'));
      expect(terms()).toContain('At most 2 users.');
      expect(terms()).not.toMatch(WRONG);
      expect(terms()).not.toContain(tx('noPriceNow'));
      expect(unavailable()).toBe(false);
      expect(submit().textContent).toBe(tx('verify'));
      expect(accessProblems(host)).toEqual([]);
      act(() => root.unmount());
      root = createRoot(host);
    }
  });

  it('names the price as that of a later choice, without a total', async () => {
    stub.terms.mockResolvedValue(endless({}, { seats: 3 }));
    await open({ seats: 3 });
    expect(terms()).toContain(tx('priceLater', { price: '€9.00 per seat and month' }));
    expect(section()?.querySelector('[data-slot="signup-terms-total"]')).toBeNull();
  });

  it('the step of the code speaks of no trial and no days; the right code goes on', async () => {
    const verified = vi.fn();
    stub.terms.mockResolvedValue(endless());
    stub.start.mockResolvedValue(startEndless);
    stub.verify.mockResolvedValue({ ok: true });
    await render(<SignupPage cancelled={false} asked={{}} onVerified={verified} />);
    await send();
    expect(stub.start.mock.calls[0]?.[0].seen).toMatchObject({ offerId: 'o1', days: null });
    expect(alerts()).toEqual([]);
    expect(text()).toContain(tx('termsNoEnd'));
    expect(text()).toContain(tx('codeMailedNoEnd'));
    expect(text()).not.toMatch(WRONG);
    expect(submit().textContent).toBe(tx('createWorkspace'));
    expect(accessProblems(host)).toEqual([]);
    await type('trial-code', '123456');
    await press(submit());
    expect(verified).toHaveBeenCalledWith('s1');
  });

  it('an end that was not shown, or is there no more, is said, with what follows by the answer', async () => {
    stub.terms.mockResolvedValue(cardless());
    stub.start.mockResolvedValue(startEndless);
    await open();
    await send();
    expect(alerts()).toEqual([tx('startDiffers')]);
    expect(text()).toContain(tx('termsNoEnd'));
    expect(text()).not.toContain(tx('termsUnpaid'));
    act(() => root.unmount());
    root = createRoot(host);
    stub.terms.mockResolvedValue(endless());
    stub.start.mockResolvedValue(startCode);
    await open();
    await send();
    expect(alerts()).toEqual([tx('startDiffers')]);
    expect(text()).toContain(tx('termsDays', { count: 14 }));
    expect(text()).toContain(tx('termsUnpaid'));
  });

  it('right to left, every text from the catalog', async () => {
    app.env = 'development';
    stub.terms.mockResolvedValue(endless({}, { codeUnused: true }));
    stub.start.mockResolvedValue(startEndless);
    await open({ offer: 'old' });
    await act(async () => {
      const select = host.querySelector<HTMLSelectElement>('select[aria-label]');
      if (!select) throw new Error('no language switch');
      select.value = 'ar-XB';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    expect(document.documentElement.dir).toBe('rtl');
    for (const key of ['termsNoEnd', 'cardNotNeeded', 'codeUnused']) {
      expect(tx(key)).toMatch(/^⟦.*⟧$/);
      expect(terms()).toContain(tx(key));
    }
    await send();
    expect(text()).toContain(tx('codeMailedNoEnd'));
    expect(submit().textContent).toBe(tx('createWorkspace'));
    expect(accessProblems(host)).toEqual([]);
  });
});

describe('what follows an offer, and the seats it is sold with', () => {
  it('the next offer is named by its title, before and after start', async () => {
    const after = { kind: 'next_offer', title: { en: 'Small' } };
    stub.terms.mockResolvedValue(cardless({}, { after }));
    stub.start.mockResolvedValue(startCode);
    await open();
    expect(times(tx('nextOffer', { title: 'Small' }))).toBe(1);
    expect(terms()).not.toContain(tx('unpaidLater'));
    expect(terms()).not.toContain(tx('termsAfterOther'));
    await send();
    expect(times(tx('nextOffer', { title: 'Small' }))).toBe(1);
    expect(accessProblems(host)).toEqual([]);
  });

  it('a next offer without a readable title gets the general sentence', async () => {
    stub.terms.mockResolvedValue(cardless({}, { after: { kind: 'next_offer' } }));
    await open();
    expect(terms()).toContain(tx('termsAfterOther'));
  });

  it('too few seats for an offer with a card: said at the field, and nothing can be confirmed', async () => {
    stub.terms.mockRejectedValue(refused('seats', 'offer_seats', '5'));
    await open({ offer: 'spring' });
    expect(alerts()).toEqual([tx('seatsOfOffer', { limit: '5' })]);
    expect(input('seats').getAttribute('aria-invalid')).toBe('true');
    expect(unavailable()).toBe(true);
    expect(accessProblems(host)).toEqual([]);
  });

  it('/signup/done: the offer was refused and its plan has no price: it cannot go on, and the way back', async () => {
    stub.status.mockRejectedValue(refused('planKey', 'no_price'));
    await render(<SignupDonePage signupId="s1" />);
    await act(async () => new Promise((r) => setTimeout(r, 1100)));
    await settle();
    expect(text()).toContain(tx('cannotGoOn'));
    expect(host.querySelector('a')?.textContent).toBe(tx('backToSignup'));
    expect(accessProblems(host)).toEqual([]);
  });
});

describe('when the terms are asked', () => {
  it('while they are read the button is not available and says so', async () => {
    const first = later<Terms>();
    stub.terms.mockReturnValue(first.promise);
    await open();
    const loading = section()?.querySelector('[data-slot="signup-terms-loading"]');
    expect(loading?.getAttribute('role')).toBe('status');
    expect(loading?.textContent).toBe(tx('termsLoading'));
    expect(unavailable()).toBe(true);
    expect(accessProblems(host)).toEqual([]);
    await send();
    expect(stub.start).not.toHaveBeenCalled();
    first.give(answer());
    await settle();
    expect(unavailable()).toBe(false);
  });

  it.each([
    [new Error('down'), 'termsFailed'],
    [refused('signup', 'too_many_tries'), 'tooManyTries'],
    [refused('planKey', 'standard_unavailable'), 'standardUnavailable'],
  ])('a refusal or failure (%s) is said with "Try again"', async (error, key) => {
    stub.terms.mockRejectedValueOnce(error).mockResolvedValue(answer());
    await open();
    expect(alerts()).toEqual([tx(key)]);
    expect(unavailable()).toBe(true);
    expect(accessProblems(host)).toEqual([]);
    await send();
    expect(stub.start).not.toHaveBeenCalled();
    act(() => button(tx('tryAgain')).focus());
    await press(button(tx('tryAgain')));
    expect(document.activeElement).toBe(section());
    expect(alerts()).toEqual([]);
    expect(terms()).toContain('Plan: Standard');
    expect(unavailable()).toBe(false);
  });

  it('a refused plan offers the standard one, which is asked at once', async () => {
    stub.terms.mockRejectedValueOnce(refused('planKey', 'unknown')).mockResolvedValue(answer());
    await open({ plan: 'gone' });
    expect(alerts()).toEqual([tx('planRefused')]);
    await press(button(tx('useStandardPlan')));
    expect(stub.terms).toHaveBeenLastCalledWith({ seats: 1 });
    expect(alerts()).toEqual([]);
  });

  it('refused seats are said at their field', async () => {
    stub.terms.mockRejectedValue(refused('seats', 'too_few', '3'));
    await open();
    expect(alerts()).toEqual([tx('seatsTooFew', { limit: '3' })]);
    expect(input('seats').getAttribute('aria-invalid')).toBe('true');
    expect(unavailable()).toBe(true);
    // The reason stands at the field, and the button names it.
    expect(submit().getAttribute('aria-describedby')).toBe('seats-error');
    expect(accessProblems(host)).toEqual([]);
  });

  it('self-signup that is off closes the form', async () => {
    stub.terms.mockRejectedValue(refused('signup', 'self_signup_off'));
    await open();
    // The sentence stands in place of the form (signup-off.test.tsx), and takes the focus.
    expect(alerts()).toEqual([tx('selfSignupOff')]);
    expect(host.querySelector('form, input')).toBeNull();
    expect(document.activeElement?.textContent).toBe(tx('selfSignupOff'));
    expect(stub.terms).toHaveBeenCalledTimes(1);
  });

  it('not at every key: once the entries have rested', async () => {
    await open({ offer: 'spring' });
    vi.useFakeTimers();
    for (const value of ['s', 'su', 'sum', 'summ', 'summer']) {
      await type('offer', value);
      await act(async () => vi.advanceTimersByTimeAsync(100));
    }
    expect(stub.terms).toHaveBeenCalledTimes(1);
    // Terms of older entries are not shown beside the newer ones.
    expect(terms()).not.toContain('Plan: Standard');
    expect(unavailable()).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(stub.terms).toHaveBeenCalledTimes(2);
    expect(stub.terms).toHaveBeenLastCalledWith({ offer: 'summer', seats: 1 });
    expect(unavailable()).toBe(false);
  });

  it('at once when a field is left, and not again for the same entries', async () => {
    await open();
    await type('seats', '4');
    await leave('seats');
    expect(stub.terms).toHaveBeenCalledTimes(2);
    expect(stub.terms).toHaveBeenLastCalledWith({ seats: 4 });
    await leave('seats');
    expect(stub.terms).toHaveBeenCalledTimes(2);
  });

  it('seats that are no number are not asked about, and the press says why', async () => {
    await open();
    await type('seats', '0');
    await leave('seats');
    expect(stub.terms).toHaveBeenCalledTimes(1);
    expect(terms()).toContain(tx('seatsInvalid'));
    await fill();
    // The browser's own check of the field would hold a press back; the page's check stands too.
    await act(async () => {
      submit().form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settle();
    expect(stub.start).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input('seats'));
  });

  it('a late answer to older entries is dropped', async () => {
    const old = later<Terms>();
    const newer = later<Terms>();
    stub.terms.mockReturnValueOnce(old.promise).mockReturnValueOnce(newer.promise);
    stub.start.mockResolvedValue(paid);
    await open();
    await type('seats', '2');
    await leave('seats');
    newer.give(answer({ seats: 2 }));
    await settle();
    old.give(answer({ seats: 1, price: { ...PRICE, amount: 1 } }));
    await settle();
    expect(terms()).toContain('Total for 2 seats: €18.00 per month');
    await send();
    expect(stub.start.mock.calls[0]?.[0]).toMatchObject({ seats: 2, seen: { amount: 900 } });
  });
});

describe('back at the form from a later step', () => {
  it('the terms are read anew, once, and those of before are not there to agree to', async () => {
    const again = later<Terms>();
    stub.terms.mockResolvedValueOnce(withCard()).mockReturnValueOnce(again.promise);
    stub.start.mockResolvedValue(startCard);
    await open();
    await send();
    await press(button(tx('changeEntries')));
    expect(stub.terms).toHaveBeenCalledTimes(2);
    expect(terms()).toContain(tx('termsLoading'));
    expect(terms()).not.toContain('Plan: Standard');
    expect(unavailable()).toBe(true);
    await press(submit());
    expect(stub.start).toHaveBeenCalledTimes(1);
    again.give(withCard({}, { price: { ...PRICE, amount: 1100 } }));
    await settle();
    expect(terms()).toContain('€11.00 per seat and month');
    await press(submit());
    expect(stub.start.mock.calls[1]?.[0].seen.amount).toBe(1100);
  });
});

describe('terms that changed', () => {
  it('from the form: the new terms are shown and have the focus, and nothing is sent', async () => {
    stub.terms
      .mockResolvedValueOnce(answer())
      .mockResolvedValue(answer({ price: { ...PRICE, amount: 1100 } }));
    stub.start.mockRejectedValueOnce(CHANGED()).mockResolvedValue(paid);
    await open();
    await send();
    expect(alerts()).toEqual([tx('termsChanged')]);
    expect(terms()).toContain('€11.00 per seat and month');
    expect(document.activeElement).toBe(section());
    expect(stub.start).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
    expect(accessProblems(host)).toEqual([]);
    // The focus moved there once: newer terms do not take it from a field.
    act(() => input('seats').focus());
    await type('seats', '2');
    expect(alerts()).toEqual([]);
    await leave('seats');
    expect(document.activeElement).toBe(input('seats'));
    await press(submit());
    expect(stub.start.mock.calls[1]?.[0].seen.amount).toBe(1100);
    expect(assign).toHaveBeenCalledWith(PAY);
  });

  it('and cannot be read: the focus is at the message, then at the new terms', async () => {
    stub.terms
      .mockResolvedValueOnce(answer())
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(answer({ price: { ...PRICE, amount: 1100 } }));
    stub.start.mockRejectedValueOnce(CHANGED());
    await open();
    await send();
    expect(alerts()).toEqual([tx('termsChanged'), tx('termsFailed')]);
    expect(document.activeElement).toBe(section());
    expect(unavailable()).toBe(true);
    await press(button(tx('tryAgain')));
    expect(alerts()).toEqual([tx('termsChanged')]);
    expect(terms()).toContain('€11.00 per seat and month');
    expect(document.activeElement).toBe(section());
    expect(stub.start).toHaveBeenCalledTimes(1);
  });

  it('from the step of the code: back at the form, the same', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    stub.terms.mockResolvedValueOnce(cardless()).mockResolvedValue(cardless({ days: 7 }));
    stub.start.mockResolvedValueOnce(startCode).mockRejectedValue(CHANGED());
    await open();
    await send();
    expect(times(tx('termsDays', { count: 14 }))).toBe(1);
    expect(times(tx('termsUnpaid'))).toBe(1);
    expect(terms()).toBe('');
    expect(text()).toContain('€9.00 per seat and month');
    expect(accessProblems(host)).toEqual([]);
    now += 31_000;
    await press(button(tx('sendNewCode')));
    expect(stub.start.mock.calls[1]?.[0].seen).toEqual(stub.start.mock.calls[0]?.[0].seen);
    expect(alerts()).toEqual([tx('termsChanged')]);
    expect(terms()).toContain(tx('freeFor', { count: 7 }));
    expect(document.activeElement).toBe(section());
    expect(input('workspace-name').value).toBe('Acme Ltd');
    expect(stub.start).toHaveBeenCalledTimes(2);
    // Read once more, not twice: a question with a code counts as a try.
    expect(stub.terms).toHaveBeenCalledTimes(2);
  });
});

describe('an answer of start that differs from the terms shown', () => {
  it.each([[{}], [{ offer: 'spring' }]])(
    'the offer is lost (%o): said, the price without it, and nobody is sent on',
    async (asked) => {
      stub.terms.mockResolvedValue(withCard());
      stub.start.mockResolvedValue(paid);
      await open(asked);
      await send();
      expect(alerts()).toEqual([tx('offerGone')]);
      expect(text()).toContain(tx('noFreeDays'));
      expect(text()).toContain('€9.00 per seat and month');
      expect(text()).not.toContain(tx('freeFor', { count: 14 }));
      expect(assign).not.toHaveBeenCalled();
      expect(accessProblems(host)).toEqual([]);
      await press(button(tx('continueWithoutOffer')));
      expect(assign).toHaveBeenCalledWith(PAY);
    },
  );

  it('the offer is lost and no price was read: said that payment begins and where it is shown', async () => {
    stub.terms.mockResolvedValue(cardless({}, { price: null, priceUnknown: true }));
    stub.start.mockResolvedValue(paid);
    await open();
    await send();
    expect(alerts()).toEqual([tx('offerGone')]);
    expect(text()).toContain(tx('trialRefused'));
    expect(text()).not.toContain(tx('priceUnknown'));
    expect(assign).not.toHaveBeenCalled();
    expect(accessProblems(host)).toEqual([]);
  });

  it.each([
    ['a card that was not shown', cardless(), startCard],
    ['other days', withCard({ days: 30 }), startCard],
  ])('%s: said, and nobody is sent on', async (_, shown, started) => {
    stub.terms.mockResolvedValue(shown);
    stub.start.mockResolvedValue(started);
    await open();
    await send();
    expect(alerts()).toEqual([tx('startDiffers')]);
    expect(text()).toContain(tx('termsDays', { count: 14 }));
    expect(text()).toContain(tx('cardNeeded'));
    expect(text()).toContain(tx('termsCard'));
    expect(text()).not.toContain(tx('termsUnpaid'));
    expect(assign).not.toHaveBeenCalled();
    expect(accessProblems(host)).toEqual([]);
  });

  it('no card where one was shown: the step of the code says so', async () => {
    stub.terms.mockResolvedValue(withCard());
    stub.start.mockResolvedValue(startCode);
    await open();
    await send();
    expect(alerts()).toEqual([tx('startDiffers')]);
    expect(text()).toContain(tx('cardNotNeeded'));
    expect(text()).toContain(tx('termsUnpaid'));
    expect(assign).not.toHaveBeenCalled();
  });

  it('terms that hold lead to their step without a remark', async () => {
    stub.terms.mockResolvedValue(withCard());
    stub.start.mockResolvedValue(startCard);
    await open();
    await send();
    expect(alerts()).toEqual([]);
    expect(assign).not.toHaveBeenCalled();
    expect(accessProblems(host)).toEqual([]);
  });

  it('/signup/done says that payment begins today and where the price is shown', async () => {
    stub.status.mockResolvedValue({ status: 'started', host: null, checkoutUrl: PAY });
    await render(<SignupDonePage signupId="s1" />);
    expect(tx('trialRefused')).toContain('payment begins today');
    expect(tx('trialRefused')).toContain('shows the price before anything is paid');
    expect(alerts()).toEqual([tx('trialRefused')]);
    expect(assign).not.toHaveBeenCalled();
    expect(accessProblems(host)).toEqual([]);
  });
});

describe('the test language of the other direction, and the keyboard', () => {
  it('says every text of the section from the catalog, right to left', async () => {
    app.env = 'development';
    stub.terms.mockResolvedValue(
      withCard({ featuresOff: ['builder'], limits: { seats: 2, records: 9 } }, { seats: 2 }),
    );
    await open({ offer: 'spring', seats: 2 });
    await act(async () => {
      const select = host.querySelector<HTMLSelectElement>('select[aria-label]');
      if (!select) throw new Error('no language switch');
      select.value = 'ar-XB';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    expect(document.documentElement.dir).toBe('rtl');
    // The words change, the question does not have to be asked again.
    expect(stub.terms).toHaveBeenCalledTimes(1);
    for (const key of ['termsTitle', 'cardNeeded', 'leftOut', 'taxAdded', 'termsCard']) {
      expect(tx(key)).toMatch(/^⟦.*⟧$/);
      expect(terms()).toContain(tx(key));
    }
    expect(terms()).toContain(tx('totalMonth', { count: 2, price: '' }).split(':')[0]);
    expect(terms()).toContain(tx('feature.builder'));
    expect(accessProblems(host)).toEqual([]);
  });

  it('the catalogs hold the same keys of the signup', () => {
    const keys = (value: unknown, at = ''): string[] =>
      typeof value === 'object' && value !== null
        ? Object.entries(value).flatMap(([key, child]) => keys(child, `${at}.${key}`))
        : [at];
    expect(keys(catalog('ar-XB').billing.signup)).toEqual(keys(catalog('en').billing.signup));
  });

  it('the button keeps its place for the keyboard while the terms are read', async () => {
    const newer = later<Terms>();
    stub.terms.mockResolvedValueOnce(answer()).mockReturnValueOnce(newer.promise);
    stub.start.mockResolvedValue(paid);
    await open();
    await fill();
    act(() => submit().focus());
    await type('seats', '2');
    await leave('seats');
    expect(unavailable()).toBe(true);
    // Not `disabled`: it can still be reached and read, and a press does nothing.
    expect(submit().disabled).toBe(false);
    expect(document.activeElement).toBe(submit());
    await act(async () => submit().form?.requestSubmit());
    expect(stub.start).not.toHaveBeenCalled();
    newer.give(answer({ seats: 2 }));
    await settle();
    await act(async () => submit().form?.requestSubmit());
    await settle();
    expect(assign).toHaveBeenCalledWith(PAY);
  });
});
