// The way on after a refused trial of an offer with a price of its own (TOF3S05, Q42.303): the signup says
// that the offer cannot be had, shows the plan's own terms and starts with them; the choice stands in the
// address. And an offer whose price cannot be charged, which cannot be confirmed. The API is stubbed; the
// catalogs are the real ones.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Asked, askedOf } from '../src/views/signup/asked';
import { SignupDonePage } from '../src/views/signup/done';
import { keepAsked, readAsked, signupHref } from '../src/views/signup/rules';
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
const replace = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => {
  const router = { history: { replace } };
  return {
    useRouter: () => router,
    Link: ({ children }: { children: ReactNode }) => <a href="/signup">{children}</a>,
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const catalog = (lang: string) =>
  JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8')) as unknown;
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

const PAY = 'https://pay.example/c';
const refused = (path: string, code: string) =>
  Object.assign(new Error('VALIDATION'), {
    code: 'VALIDATION',
    data: { issues: [{ path, code }] },
  });
const CHANGED = () => refused('seen', 'terms_changed');

/** The offer's price, and the plan's: who is refused must never read the first one again. */
const [OWN, PLANS] = [500, 900];
const price = (amount: number) => ({
  amount,
  currency: 'eur',
  interval: 'month' as const,
  tax: 'exclusive' as const,
});
const OFFER: NonNullable<Terms['offer']> = {
  id: 'o1',
  days: 14,
  cardRequired: false,
  featuresOff: [],
  limits: { seats: null, records: null },
};
/** As the server: whoever does not say `withoutOffer` is shown the offer again. */
const answer = (input: { planKey?: string; seats: number; withoutOffer?: true }): Terms => {
  const shown = price(input.withoutOffer ? PLANS : OWN);
  return {
    plan: { key: input.planKey ?? 'standard', name: input.planKey ?? 'Standard', description: {} },
    offer: input.withoutOffer ? null : OFFER,
    price: shown,
    seats: input.seats,
    total: shown.amount * input.seats,
    after: input.withoutOffer ? null : { kind: 'read_only' },
  };
};

let host: HTMLElement;
let root: Root;
let assign: ReturnType<typeof vi.fn>;
let verified: ReturnType<typeof vi.fn>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  window.sessionStorage.clear();
  for (const fn of Object.values(stub)) fn.mockReset();
  stub.terms.mockImplementation(async (input) => answer(input));
  stub.start.mockResolvedValue({ signupId: 's2', checkoutUrl: PAY });
  replace.mockReset();
  verified = vi.fn();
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
/** A page drawn anew, as a reload does; what the tab kept stays. */
async function render(node: ReactNode) {
  act(() => root.unmount());
  root = createRoot(host);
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
/** `address`: as it stands in the browser, read as the router reads it. */
const open = (address: string, cancelled = false) => {
  const search = Object.fromEntries(new URL(address, 'https://app.test').searchParams);
  return render(
    <SignupPage cancelled={cancelled} asked={askedOf(search)} onVerified={verified as never} />,
  );
};
const WITHOUT = '/signup?withoutOffer=true';
/** What the signup by the link kept in this tab: the code, the plan and the seats. */
const keep = (asked: Asked = { offer: 'spring-offer', plan: 'pro', seats: 3 }, user = 'u-a') =>
  keepAsked(user, asked);

const text = () => host.textContent ?? '';
const terms = () => host.querySelector('[data-slot="signup-terms"]')?.textContent ?? '';
const alerts = () => [...host.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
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
async function type(id: string, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(input(id), value);
    input(id).dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function press(el: HTMLElement) {
  await act(async () => el.click());
  await settle();
}
async function send() {
  await type('workspace-name', 'Acme Ltd');
  await press(submit());
}

describe('/signup/done after the trial of an offer with a price was refused', () => {
  it('goes to the terms without the offer, asked once, and offers no way back to the offer', async () => {
    stub.status.mockRejectedValue(CHANGED());
    await render(<SignupDonePage signupId="s1" />);
    expect(replace.mock.calls).toEqual([[WITHOUT]]);
    expect(stub.status).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain(tx('generic'));
    expect(text()).not.toContain(tx('statusUnanswered'));
    expect(host.querySelector('a')).toBeNull();
    expect(accessProblems(host)).toEqual([]);
  });

  it('a code whose answer was lost leads there too', async () => {
    stub.start.mockResolvedValue({
      signupId: 's1',
      trial: { days: 14, cardRequired: false },
      verify: true,
    });
    stub.verify.mockRejectedValue(new Error('offline'));
    stub.status.mockRejectedValue(CHANGED());
    await open('/signup?offer=spring-offer&plan=pro&seats=3');
    await send();
    await type('trial-code', '123456');
    await press(submit());
    expect(verified).toHaveBeenCalledWith('s1');
  });
});

describe('/signup without the offer', () => {
  it("says that the offer cannot be had, shows the plan's terms and starts with them", async () => {
    keep();
    await open(WITHOUT);
    expect(alerts()).toEqual([tx('offerGone')]);
    // The plan and the seats of the link stay; the code does not, and there is no field for one.
    expect(stub.terms.mock.calls).toEqual([[{ planKey: 'pro', seats: 3, withoutOffer: true }]]);
    expect(terms()).toContain('Plan: pro');
    expect(terms()).toContain('€9.00 per seat and month');
    expect(terms()).toContain('Total for 3 seats: €27.00 per month');
    expect(terms()).toContain(tx('noFreeDays'));
    expect(text()).not.toContain('€5.00');
    expect(host.querySelector('#offer')).toBeNull();
    expect(submit().textContent).toBe(tx('continueToPayment'));
    expect(accessProblems(host)).toEqual([]);
    await send();
    expect(stub.start).toHaveBeenCalledTimes(1);
    const sent = stub.start.mock.calls[0]?.[0];
    expect(sent).toEqual({
      workspaceName: 'Acme Ltd',
      subdomain: 'acme-ltd',
      planKey: 'pro',
      seats: 3,
      withoutOffer: true,
      seen: {
        offerId: null,
        days: null,
        amount: PLANS,
        currency: 'eur',
        interval: 'month',
        tax: 'exclusive',
      },
    });
    expect(assign.mock.calls).toEqual([[PAY]]);
  });

  it('a reload and the way back from the payment page keep the choice', async () => {
    keep();
    await open(WITHOUT);
    await open(WITHOUT);
    expect(stub.terms).toHaveBeenLastCalledWith({ planKey: 'pro', seats: 3, withoutOffer: true });
    await type('seats', '4');
    await act(async () => {
      input('seats').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    await settle();
    await send();
    // The server's way back names nothing.
    await open('/signup', true);
    expect(stub.terms).toHaveBeenLastCalledWith({ planKey: 'pro', seats: 4, withoutOffer: true });
    expect(alerts()[0]).toBe(tx('paymentFailed'));
    expect(text()).not.toContain('€5.00');
  });

  it('the terms changed once more: they are read again without the offer', async () => {
    keep();
    stub.start.mockRejectedValueOnce(CHANGED());
    await open(WITHOUT);
    await send();
    expect(stub.terms).toHaveBeenCalledTimes(2);
    expect(stub.terms).toHaveBeenLastCalledWith({ planKey: 'pro', seats: 3, withoutOffer: true });
    expect(alerts()).toContain(tx('termsChanged'));
  });

  it('a plan that is not public: said in words, and no way on', async () => {
    keep();
    stub.terms.mockRejectedValue(refused('planKey', 'unknown'));
    await open(WITHOUT);
    expect(alerts()).toEqual([tx('planNeedsOffer')]);
    expect(text()).not.toContain(tx('offerGone'));
    expect(text()).not.toContain(tx('useStandardPlan'));
    expect(unavailable()).toBe(true);
    await send();
    expect(stub.start).not.toHaveBeenCalled();
    expect(accessProblems(host)).toEqual([]);
  });

  it('what another user kept in this tab is not read, and the offer was refused to them', async () => {
    keep({ offer: 'spring-offer', plan: 'secret', seats: 9 }, 'u-b');
    await open(WITHOUT);
    expect(stub.terms).toHaveBeenLastCalledWith({ seats: 1 });
    expect(text()).not.toContain('secret');
    expect(alerts()).toEqual([]);
    expect(replace.mock.calls).toEqual([['/signup']]);
  });

  it('a tab that kept nothing goes by the address alone', async () => {
    await open(WITHOUT);
    expect(stub.terms.mock.calls).toEqual([[{ seats: 1, withoutOffer: true }]]);
    expect(alerts()).toEqual([tx('offerGone')]);
  });

  it('right to left, every text from the catalog', async () => {
    app.env = 'development';
    keep();
    await open(WITHOUT);
    await act(async () => {
      const select = host.querySelector<HTMLSelectElement>('select[aria-label]');
      if (!select) throw new Error('no language switch');
      select.value = 'ar-XB';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    expect(document.documentElement.dir).toBe('rtl');
    expect(alerts()).toEqual([tx('offerGone')]);
    expect(tx('planNeedsOffer')).toMatch(/^⟦.*⟧$/);
    expect(accessProblems(host)).toEqual([]);
  });
});

describe('the choice in the address', () => {
  it('is read from every form of it, and takes the code with it', () => {
    for (const value of [true, 'true', 1, '1']) {
      expect(askedOf({ withoutOffer: value, offer: 'spring', plan: 'pro', seats: 2 })).toEqual({
        plan: 'pro',
        seats: 2,
        withoutOffer: true,
      });
    }
    for (const value of [false, 'false', 0, '', 'no', null, undefined]) {
      expect(askedOf({ withoutOffer: value, offer: 'spring' })).toEqual({ offer: 'spring' });
    }
  });

  it('survives the address and the kept copy', () => {
    const asked: Asked = { plan: 'pro', seats: 2, withoutOffer: true };
    const search = new URL(signupHref(asked, true), 'https://app.test').searchParams;
    expect(askedOf(Object.fromEntries(search))).toEqual(asked);
    keepAsked('u-a', asked);
    expect(readAsked('u-a')).toEqual(asked);
  });
});

describe('an offer whose own price cannot be charged', () => {
  it.each([
    [false, 14],
    [false, null],
    [true, 14],
  ])('card %s, %s days: said, and it cannot be confirmed', async (cardRequired, days) => {
    const offer = { ...OFFER, days, cardRequired };
    stub.terms.mockResolvedValue({
      ...answer({ seats: 1 }),
      ...{ offer, price: null, total: null, unsold: true },
      after: { kind: cardRequired ? 'charged' : 'read_only' },
    });
    await open('/signup?offer=spring-offer');
    expect(terms()).toContain(tx('offerUnsold'));
    // The plan itself may well be sold: nothing is said against it.
    expect(terms()).not.toContain(tx('planUnpayable'));
    // Nothing is promised of what cannot begin.
    expect(terms()).not.toContain(tx('noPriceNow'));
    expect(terms()).not.toContain(tx('unpaidLater'));
    expect(unavailable()).toBe(true);
    await send();
    expect(stub.start).not.toHaveBeenCalled();
    expect(accessProblems(host)).toEqual([]);
  });
});
