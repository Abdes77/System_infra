// Signup with an offer (TUI08S14): the four ways after the workspace step, the code of a trial
// without a card, the refusals of `signup.start`, the values kept on the way back from payment and
// `/signup/done`. The API is stubbed; the catalogs are the real ones.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Asked, askedOf } from '../src/views/signup/asked';
import { SignupDonePage } from '../src/views/signup/done';
import { nextStepOf } from '../src/views/signup/rules';
import { SignupPage } from '../src/views/signup/signup';
import { accessProblems } from './access-problems';

const stub = vi.hoisted(() => ({
  terms: vi.fn(),
  start: vi.fn(),
  verify: vi.fn(),
  status: vi.fn(),
  sendCode: vi.fn(),
  signInWithCode: vi.fn(),
  emitAppEvent: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('../src/api', () => ({
  api: {
    signup: { terms: stub.terms, start: stub.start, verify: stub.verify, status: stub.status },
  },
  sendCode: stub.sendCode,
  signInWithCode: stub.signInWithCode,
  emitAppEvent: stub.emitAppEvent,
  signOut: stub.signOut,
  forgetFetched: () => {},
  // The other tabs: none here (signup-accounts.test.tsx has them).
  sessionSignal: async () => ({ onSession: () => () => {} }),
  errorCode: (error: unknown) => (error as { code?: string } | null)?.code,
  needsSecondFactor: (error: unknown) => {
    const { code, data } = (error ?? {}) as { code?: string; data?: { reason?: string } };
    return code === 'SIGNIN_REQUIRED' && data?.reason === 'second-factor';
  },
}));
const app = vi.hoisted(() => ({ env: 'production', redeemable: true }));
vi.mock('../src/views/show-switch', () => ({
  get showSwitch() {
    return app.env;
  },
}));
vi.mock('../src/host', () => ({
  isAppHost: () => true,
  redeemUrl: (url: string) => (app.redeemable ? url : null),
}));
const replace = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', () => {
  const router = { history: { replace, location: { state: {} } } };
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
const paid = { signupId: 's1', checkoutUrl: PAY };
const withCard = { ...paid, trial: { days: 14, cardRequired: true }, verify: false };
const withCode = { signupId: 's1', trial: { days: 14, cardRequired: false }, verify: true };
const refused = (path: string, code: string, message?: string) =>
  Object.assign(new Error('VALIDATION'), {
    code: 'VALIDATION',
    data: { issues: [{ path, code, ...(message === undefined ? {} : { message }) }] },
  });

const price = { amount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' };
/** The answer of `signup.terms`: with a code, a trial of 14 days, `cardRequired` or not. */
function termsAnswer(cardRequired = true) {
  stub.terms.mockImplementation(async ({ offer, seats }: { offer?: string; seats: number }) => ({
    plan: { key: 'standard', name: 'Standard', description: {} },
    offer: offer
      ? {
          id: 'o1',
          days: 14,
          cardRequired,
          featuresOff: [],
          limits: { seats: null, records: null },
        }
      : null,
    price,
    seats,
    total: price.amount * seats,
    after: offer ? { kind: cardRequired ? 'charged' : 'read_only' } : null,
  }));
}
/** What `signup.start` is told when the terms of `termsAnswer` were on the screen. */
const seen = (offerId: string | null) => ({
  offerId,
  days: offerId === null ? null : 14,
  amount: 900,
  currency: 'eur',
  interval: 'month',
  tax: 'exclusive',
});

let host: HTMLElement;
let root: Root;
let assign: ReturnType<typeof vi.fn>;
let session: ReturnType<typeof vi.fn>;
let verified: ReturnType<typeof vi.fn>;
/** What the server answers to the checks of a session: that of the user `id`. */
const signedInAs = (id: string) => ({
  ok: true,
  status: 200,
  json: async () => ({ user: { id } }),
});

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  window.sessionStorage.clear();
  for (const fn of Object.values(stub)) fn.mockReset();
  termsAnswer();
  replace.mockReset();
  verified = vi.fn();
  assign = vi.fn();
  vi.spyOn(window.location, 'assign').mockImplementation(assign as never);
  session = vi.fn(async () => signedInAs('u-a'));
  vi.stubGlobal('fetch', session);
  vi.stubGlobal('__BUILD_ID__', 'test');
});

afterEach(async () => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  app.env = 'production';
  app.redeemable = true;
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

async function open(asked: Asked = {}, cancelled = false) {
  await render(<SignupPage cancelled={cancelled} asked={asked} onVerified={verified} />);
}

/** A new visit in the same tab. */
async function reopen(asked: Asked = {}, cancelled = false) {
  act(() => root.unmount());
  root = createRoot(host);
  await open(asked, cancelled);
}

const text = () => host.textContent ?? '';
/** The words of the button that leads on: with an offer in the form it is not yet known who pays. */
const goOn = () =>
  tx(host.querySelector<HTMLInputElement>('#offer')?.value.trim() ? 'verify' : 'continueToPayment');
const input = (id: string) => {
  const found = host.querySelector<HTMLInputElement>(`#${id}`);
  if (!found) throw new Error(`no field ${id}`);
  return found;
};
const button = (name: string) => {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}" in: ${text()}`);
  return found;
};
const alerts = () => [...host.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
/** The refusal at a field, read the way a screen reader finds it. */
const refusalAt = (id: string) =>
  (input(id).getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((ref) => document.getElementById(ref))
    .find((el) => el?.getAttribute('role') === 'alert')?.textContent;

async function type(id: string, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(input(id), value);
    input(id).dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function click(name: string) {
  await act(async () => button(name).click());
  await settle();
}

/** The field is left, so what it holds is asked about at once. */
async function leave(id: string) {
  await act(async () => {
    input(id).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
  await settle();
}

/** Signs in on the page itself, as the user `id`. */
const signIn = async (id: string) => {
  stub.sendCode.mockResolvedValue(true);
  stub.signInWithCode.mockImplementation(async () => {
    session.mockResolvedValue(signedInAs(id));
    return 'session';
  });
  await type('email', 'a@b.test');
  await click(i18n.t('auth:sendCode'));
  await type('code', '123456');
  await click(tx('verify'));
};

/** Fills the workspace step and sends it. */
async function send() {
  await type('workspace-name', 'Acme Ltd');
  await click(goOn());
}

/** `signup.status` was asked once, when the form opened, and never about the signup itself. */
const askedOnlyWhetherItIsOn = () => {
  expect(stub.status.mock.calls).toEqual([
    [{ signupId: expect.stringMatching(/^[0-9a-f-]{36}$/) }],
  ]);
};

/** Tab to `el`, then Enter on it or in it, as a browser does. */
async function byKeyboard(el: HTMLElement) {
  const tabbable = () =>
    [...host.querySelectorAll<HTMLElement>('a[href], button, input')].filter(
      (e) => !e.matches(':disabled, fieldset:disabled *'),
    );
  for (let i = 0; document.activeElement !== el; i++) {
    if (i > 30) throw new Error(`Tab does not reach ${el.outerHTML}`);
    const order = [...host.querySelectorAll<HTMLElement>('a[href], button, input, [tabindex]')];
    const at = order.indexOf(document.activeElement as HTMLElement);
    const next = order.slice(at + 1).find((e) => tabbable().includes(e));
    act(() => (next ?? tabbable()[0])?.focus());
  }
  await act(async () => {
    if (el instanceof HTMLInputElement) el.form?.requestSubmit();
    else el.click();
  });
  await settle();
}

describe('what the address asks for', () => {
  it('keeps offer, plan and seats and drops everything else', () => {
    expect(askedOf({ offer: ' spring ', plan: 'pro', seats: 3, other: 'x' })).toEqual({
      offer: 'spring',
      plan: 'pro',
      seats: 3,
    });
    expect(askedOf({ offer: 2027, seats: '12' })).toEqual({ offer: '2027', seats: 12 });
    expect(askedOf({ offer: 'x'.repeat(41), plan: 'a b', seats: 1.5 })).toEqual({});
    expect(askedOf({ offer: true, plan: {}, seats: 0 })).toEqual({});
    expect(askedOf({ seats: -2 })).toEqual({});
    // The server's own upper bound.
    expect(askedOf({ seats: 100_000 })).toEqual({ seats: 100_000 });
    expect(askedOf({ seats: 100_001 })).toEqual({});
  });

  it('gives the next step for each answer, and none for one that fits no way', () => {
    expect(nextStepOf(paid, false)?.step).toBe('pay');
    expect(nextStepOf(paid, true)?.step).toBe('offer-gone');
    expect(nextStepOf(withCard, false)?.step).toBe('terms-card');
    expect(nextStepOf(withCode, true)?.step).toBe('terms-code');
    expect(nextStepOf({ signupId: 's' }, false)).toBeNull();
    expect(nextStepOf({ ...withCard, checkoutUrl: undefined }, true)).toBeNull();
    expect(nextStepOf({ ...withCode, verify: false }, true)).toBeNull();
    expect(nextStepOf({ ...paid, verify: true }, false)).toBeNull();
    // A code and a payment page at once is no way either.
    expect(nextStepOf({ ...withCard, verify: true }, true)).toBeNull();
    expect(nextStepOf({ ...withCode, checkoutUrl: PAY }, true)).toBeNull();
  });
});

it('the button of the form speaks of a payment only without an offer', async () => {
  await open({ offer: 'spring', plan: 'team' });
  expect(button('Continue').type).toBe('submit');
  expect(text()).not.toContain('Continue to payment');
  await type('offer', ' ');
  expect(button('Continue to payment').type).toBe('submit');
});

describe('the four ways after the workspace step', () => {
  it('without an offer goes to payment with no click more, and shows no offer field', async () => {
    stub.start.mockResolvedValue(paid);
    await open();
    expect(host.querySelector('#offer')).toBeNull();
    await send();
    expect(stub.start).toHaveBeenCalledWith({
      workspaceName: 'Acme Ltd',
      subdomain: 'acme-ltd',
      seats: 1,
      seen: seen(null),
    });
    expect(assign).toHaveBeenCalledWith(PAY);
  });

  it('a trial with a card shows its terms before payment', async () => {
    stub.start.mockResolvedValue(withCard);
    await open({ offer: 'spring', plan: 'pro', seats: 2 });
    expect(input('offer').value).toBe('spring');
    await send();
    expect(stub.start).toHaveBeenCalledWith({
      workspaceName: 'Acme Ltd',
      subdomain: 'acme-ltd',
      seats: 2,
      offer: 'spring',
      // A plan that is not the default one is named.
      planKey: 'pro',
      seen: seen('o1'),
    });
    expect(text()).toContain('14 days free.');
    expect(text()).toContain('nothing is charged before the trial ends');
    expect(text()).not.toContain('read-only');
    expect(assign).not.toHaveBeenCalled();
    await click(goOn());
    expect(assign).toHaveBeenCalledWith(PAY);
  });

  it('a trial without a card shows the terms and the sentence on the unpaid end', async () => {
    termsAnswer(false);
    stub.start.mockResolvedValue({ ...withCode, trial: { days: 1, cardRequired: false } });
    await open({ offer: 'spring' });
    await send();
    expect(text()).toContain('1 day free.');
    expect(text()).toContain(
      'When the trial ends and nothing is paid, your workspace becomes read-only and later closes; your data is not deleted by that.',
    );
    // The price is read before the trial is started.
    expect(text()).toContain('€9.00 per seat and month');
    expect(input('trial-code').autocomplete).toBe('one-time-code');
    expect(input('trial-code').inputMode).toBe('numeric');
  });

  it('an offer that is gone goes to payment only after a click', async () => {
    stub.start.mockResolvedValue(paid);
    await open({ offer: 'old' });
    await send();
    // The server says only that there is no trial: not that the code was ever good, or for which plan.
    expect(alerts()).toEqual([
      'This offer cannot be used for this signup. You can go on without it.',
    ]);
    expect(assign).not.toHaveBeenCalled();
    await click(tx('continueWithoutOffer'));
    expect(assign).toHaveBeenCalledWith(PAY);
  });

  it('an answer that fits no way is the general problem', async () => {
    stub.start.mockResolvedValue({ signupId: 's1' });
    await open();
    await send();
    expect(alerts()).toEqual([tx('generic')]);
    expect(assign).not.toHaveBeenCalled();
  });

  it('counts the days with words of the catalog, also in ar-XB', async () => {
    await i18n.changeLanguage('ar-XB');
    // Counts of every Arabic plural form.
    for (const count of [0, 1, 2, 3, 11, 100]) {
      for (const key of ['termsDays', 'newCodeWait']) {
        const said = tx(key, { count });
        expect(said, `${key} ${count}`).toMatch(/^⟦.*⟧$/);
        expect(said).toContain(String(count));
      }
    }
    termsAnswer(false);
    stub.start.mockResolvedValue(withCode);
    await open({ offer: 'spring' });
    await type('workspace-name', 'Acme Ltd');
    await click(goOn());
    expect(text()).toContain(tx('termsDays', { count: 14 }));
  });
});

describe('an address of the API that the browser may not be sent to', () => {
  const BAD = [
    'javascript:alert(document.domain)',
    'data:text/html,x',
    'http://pay.example/c',
    '/billing',
  ];

  it.each(BAD)('%s from the form: the general problem, and it can be sent again', async (bad) => {
    stub.start.mockResolvedValueOnce({ ...paid, checkoutUrl: bad }).mockResolvedValue(paid);
    await open();
    await send();
    expect(assign).not.toHaveBeenCalled();
    expect(alerts()).toEqual([tx('generic')]);
    await click(goOn());
    expect(assign.mock.calls).toEqual([[PAY]]);
  });

  it.each(BAD)('%s after the terms: back at the entries with the general problem', async (bad) => {
    stub.start.mockResolvedValueOnce({ ...withCard, checkoutUrl: bad }).mockResolvedValue(withCard);
    await open({ offer: 'spring' });
    await send();
    await click(goOn());
    expect(assign).not.toHaveBeenCalled();
    expect(alerts()).toEqual([tx('generic')]);
    expect(input('workspace-name').value).toBe('Acme Ltd');
    expect(document.activeElement).toBe(button(goOn()));
    await click(goOn());
    expect(alerts()).toEqual([]);
    await click(goOn());
    expect(assign.mock.calls).toEqual([[PAY]]);
  });

  it('after a new code: the general problem at the code step', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    stub.start.mockResolvedValueOnce(withCode).mockResolvedValue({ ...paid, checkoutUrl: BAD[0] });
    await open();
    await send();
    now += 31_000;
    await click(tx('sendNewCode'));
    expect(assign).not.toHaveBeenCalled();
    // The first answer gave a trial that the terms read before had not named, which is said too.
    expect(alerts()).toEqual([tx('startDiffers'), tx('generic')]);
    expect(button(tx('startTrial')).disabled).toBe(false);
  });

  const started = { status: 'started', host: null, handoffUrl: null };
  const provisioned = { status: 'provisioned', host: 'acme.test' };
  it.each([
    ...[...BAD, ''].map((bad) => ['payment page', bad, { ...started, checkoutUrl: bad }]),
    ...[BAD[0], ''].map((bad) => ['hand-off', bad, { ...provisioned, handoffUrl: bad }]),
  ])(
    '/signup/done, %s "%s": said, with "Try again" and no button that leads there',
    async (kind, _, answer) => {
      stub.status.mockResolvedValue(answer);
      // The hand-off is checked by `redeemUrl` itself (outgoing.test.tsx).
      if (kind === 'hand-off') app.redeemable = false;
      await render(<SignupDonePage signupId="s1" />);
      expect(alerts()).toEqual([tx(kind === 'hand-off' ? 'generic' : 'statusUnanswered')]);
      expect(host.querySelectorAll('button')).toHaveLength(1);
      expect(host.querySelector('a')).toBeNull();
      app.redeemable = true;
      stub.status.mockResolvedValue({ ...provisioned, handoffUrl: 'https://acme.test/in' });
      await click(tx('tryAgain'));
      expect(assign.mock.calls).toEqual([['https://acme.test/in']]);
    },
  );
});

describe('the page around the steps', () => {
  const languages = () => host.querySelectorAll<HTMLSelectElement>('select[aria-label]');

  it('is one main landmark, whose select is 44 px high at phone width', async () => {
    await open();
    expect(host.querySelectorAll('main')).toHaveLength(1);
    expect(host.querySelector('main')?.className.split(' ')).toContain(
      'max-md:[&_select]:min-h-11',
    );
    stub.status.mockResolvedValue({ status: 'started', host: null, handoffUrl: null });
    await render(<SignupDonePage signupId="s1" />);
    expect(host.querySelectorAll('main')).toHaveLength(1);
  });

  it('keeps the language switch on every step after the form, and no typed code is lost', async () => {
    app.env = 'development';
    for (const answer of [withCard, paid, withCode]) {
      stub.start.mockResolvedValue(answer);
      await reopen({ offer: 'spring' });
      await send();
      expect(languages()).toHaveLength(1);
      expect(accessProblems(host)).toEqual([]);
    }
    await type('trial-code', '123');
    await act(async () => {
      const [select] = languages();
      if (!select) throw new Error('no language switch');
      select.value = 'ar-XB';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    expect(document.documentElement.dir).toBe('rtl');
    expect(text()).toContain(tx('codeMailed'));
    expect(text()).toMatch(/⟦/);
    expect(input('trial-code').value).toBe('123');
  });

  it('shows no language switch in production', async () => {
    stub.start.mockResolvedValue(withCode);
    await open({ offer: 'spring' });
    await send();
    expect(languages()).toHaveLength(0);
  });
});

describe('the code of a trial without a card', () => {
  async function toCode() {
    termsAnswer(false);
    stub.start.mockResolvedValue(withCode);
    await open({ offer: 'spring' });
    await send();
  }

  it('says a wrong code, empties the field and goes on with the right one', async () => {
    await toCode();
    stub.verify.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    await type('trial-code', '000000');
    await click(tx('startTrial'));
    expect(refusalAt('trial-code')).toBe(tx('codeRefused'));
    expect(input('trial-code').value).toBe('');
    expect(document.activeElement).toBe(input('trial-code'));
    expect(verified).not.toHaveBeenCalled();
    // A pasted code with blanks.
    await type('trial-code', ' 123 456 ');
    await click(tx('startTrial'));
    expect(stub.verify).toHaveBeenLastCalledWith({ signupId: 's1', code: '123456' });
    expect(verified).toHaveBeenCalledWith('s1');
  });

  it('says a text that is no six digits is wrong, without using up a try', async () => {
    await toCode();
    for (const wrong of ['12345', 'Your code is 123456, thank you']) {
      await type('trial-code', wrong);
      await click(tx('startTrial'));
      expect(refusalAt('trial-code')).toBe(tx('codeRefused'));
      expect(input('trial-code').value).toBe('');
    }
    expect(stub.verify).not.toHaveBeenCalled();
  });

  it('says that self-signup was switched off meanwhile, and asks nothing more', async () => {
    await toCode();
    stub.verify.mockRejectedValue(refused('signup', 'self_signup_off'));
    await type('trial-code', '123456');
    await click(tx('startTrial'));
    expect(alerts()).toEqual([tx('selfSignupOff')]);
    askedOnlyWhetherItIsOn();
    expect(verified).not.toHaveBeenCalled();
  });

  it.each([
    ['planKey', 'unknown', 'planGone'],
    ['seats', 'too_few', 'seatsGone'],
  ])(
    '%s/%s: the plan changed since the code was sent: said, with the way back to the entries',
    async (path, code, key) => {
      await toCode();
      stub.verify.mockRejectedValue(refused(path, code, '3'));
      await type('trial-code', '123456');
      await click(tx('startTrial'));
      expect(alerts()).toEqual([tx(key)]);
      askedOnlyWhetherItIsOn();
      expect(verified).not.toHaveBeenCalled();
      await click(tx('changeEntries'));
      expect(input('offer').value).toBe('spring');
    },
  );

  it('cannot be left while an answer is awaited', async () => {
    await toCode();
    let answer: (value: { ok: boolean }) => void = () => {};
    stub.verify.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await type('trial-code', '123456');
    await click(tx('startTrial'));
    expect(button(tx('changeEntries')).disabled).toBe(true);
    answer({ ok: false });
    await settle();
    expect(button(tx('changeEntries')).disabled).toBe(false);
  });

  it('a failed check keeps the code and gives the focus to its field', async () => {
    await toCode();
    stub.verify.mockRejectedValue(new Error('down'));
    await type('trial-code', '123456');
    await byKeyboard(button(tx('startTrial')));
    expect(alerts()).toEqual([tx('generic')]);
    expect(input('trial-code').value).toBe('123456');
    expect(document.activeElement).toBe(input('trial-code'));
  });

  describe('the answer to the right code is lost on the way', () => {
    const waiting = { status: 'started', host: null, handoffUrl: null };
    async function lose(...answers: unknown[]) {
      await toCode();
      stub.verify.mockRejectedValueOnce(new Error('down')).mockResolvedValue({ ok: false });
      for (const answer of answers) stub.status.mockResolvedValueOnce(answer);
      await type('trial-code', '123456');
      await click(tx('startTrial'));
    }

    it('goes on when the server took the code', async () => {
      await lose({ ...waiting, status: 'trial' });
      expect(stub.status).toHaveBeenCalledWith({ signupId: 's1' });
      expect(verified).toHaveBeenCalledWith('s1');
      expect(alerts()).toEqual([]);
    });

    it('goes on when the server took the code and refused the trial', async () => {
      await lose({ ...waiting, checkoutUrl: PAY });
      expect(verified).toHaveBeenCalledWith('s1');
    });

    it('stays at the code while the server has not taken it, and asks again after the next try', async () => {
      await lose(waiting, waiting, { ...waiting, status: 'provisioned' });
      expect(alerts()).toEqual([tx('generic')]);
      expect(verified).not.toHaveBeenCalled();
      await click(tx('startTrial'));
      expect(refusalAt('trial-code')).toBe(tx('codeRefused'));
      expect(verified).not.toHaveBeenCalled();
      await type('trial-code', '123456');
      await click(tx('startTrial'));
      expect(verified).toHaveBeenCalledWith('s1');
    });

    it('a code that is refused leads nowhere and asks nothing more', async () => {
      await toCode();
      stub.verify.mockResolvedValue({ ok: false });
      await type('trial-code', '123456');
      await click(tx('startTrial'));
      askedOnlyWhetherItIsOn();
      expect(verified).not.toHaveBeenCalled();
    });
  });

  it('sends a new code, not within 30 seconds, and checks it against the new signup', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    await toCode();
    stub.start.mockResolvedValue({ ...withCode, signupId: 's2' });
    now += 29_000;
    await click(tx('sendNewCode'));
    expect(stub.start).toHaveBeenCalledTimes(1);
    expect(text()).toContain(tx('newCodeWait', { count: 1 }));
    now += 1_000;
    await click(tx('sendNewCode'));
    expect(stub.start).toHaveBeenCalledTimes(2);
    expect(stub.start.mock.calls[1]).toEqual(stub.start.mock.calls[0]);
    expect(text()).toContain(tx('newCodeSent'));
    // And the next one waits again.
    await click(tx('sendNewCode'));
    expect(stub.start).toHaveBeenCalledTimes(2);
    stub.verify.mockResolvedValue({ ok: true });
    await type('trial-code', '123456');
    await click(tx('startTrial'));
    expect(stub.verify).toHaveBeenCalledWith({ signupId: 's2', code: '123456' });
  });

  it.each([
    ['email', 'too_many_codes', 'tooManyCodes'],
    ['signup', 'too_many_tries', 'tooManyTries'],
  ])('a new code refused with %s/%s is said in words', async (path, code, key) => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    await toCode();
    stub.start.mockRejectedValue(refused(path, code));
    now += 31_000;
    await byKeyboard(button(tx('sendNewCode')));
    expect(alerts()).toEqual([tx(key)]);
    expect(document.activeElement).toBe(input('trial-code'));
  });

  it('shows the form again when the new code is refused for an entry', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    await toCode();
    stub.start.mockRejectedValue(refused('subdomain', 'taken'));
    now += 31_000;
    await click(tx('sendNewCode'));
    expect(refusalAt('subdomain')).toBe(tx('subdomainTaken'));
    expect(document.activeElement).toBe(input('subdomain'));
  });
});

describe('refusals of start', () => {
  const AT_FIELD = [
    ['workspaceName', 'required', 'workspace-name', 'nameRequired'],
    ['workspaceName', 'too_long', 'workspace-name', 'nameRequired'],
    ['subdomain', 'invalid', 'subdomain', 'subdomainInvalid'],
    ['subdomain', 'reserved', 'subdomain', 'subdomainReserved'],
    ['subdomain', 'taken', 'subdomain', 'subdomainTaken'],
    ['seats', 'out_of_range', 'seats', 'seatsInvalid'],
  ] as const;
  for (const [path, code, field, key] of AT_FIELD) {
    it(`${path}/${code} is said at its field, which takes the focus`, async () => {
      stub.start.mockRejectedValue(refused(path, code));
      await open();
      await send();
      expect(refusalAt(field)).toBe(tx(key));
      expect(alerts()).toEqual([tx(key)]);
      expect(document.activeElement).toBe(input(field));
      expect(accessProblems(host)).toEqual([]);
    });
  }

  it.each([
    ['email', 'too_many_codes', 'tooManyCodes'],
    ['signup', 'too_many_tries', 'tooManyTries'],
    ['signup', 'too_many_unfinished', 'tooManyUnfinished'],
  ])('%s/%s is said in words', async (path, code, key) => {
    stub.start.mockRejectedValue(refused(path, code));
    await open({ offer: 'spring' });
    await send();
    expect(alerts()).toEqual([tx(key)]);
  });

  it('a refused plan of the link is said, and the standard plan can be taken', async () => {
    stub.start.mockRejectedValueOnce(refused('planKey', 'unknown')).mockResolvedValue(paid);
    await open({ plan: 'gone' });
    await send();
    expect(alerts()).toEqual([tx('planRefused')]);
    await click(tx('useStandardPlan'));
    await click(goOn());
    expect(stub.start.mock.calls[1]?.[0]).not.toHaveProperty('planKey');
    expect(assign).toHaveBeenCalledWith(PAY);
  });

  it.each([
    ['too_few', 'seatsTooFew', '3', 'The smallest number is 3.'],
    ['too_many', 'seatsTooMany', '9', 'The largest number is 9.'],
  ])(
    'seats/%s names the bound of the plan at the field, and another number goes on',
    async (code, key, bound, said) => {
      stub.start.mockRejectedValueOnce(refused('seats', code, bound)).mockResolvedValue(paid);
      await open({ plan: 'pro', seats: 5 });
      await send();
      expect(refusalAt('seats')).toBe(tx(key, { limit: bound }));
      expect(refusalAt('seats')).toContain(said);
      expect(alerts()).toHaveLength(1);
      expect(document.activeElement).toBe(input('seats'));
      expect(accessProblems(host)).toEqual([]);
      await type('seats', bound);
      await leave('seats');
      await click(goOn());
      expect(stub.start.mock.calls[1]?.[0]).toMatchObject({ planKey: 'pro', seats: Number(bound) });
      expect(assign).toHaveBeenCalledWith(PAY);
    },
  );

  it('a bound that is no number is never shown', async () => {
    stub.start.mockRejectedValue(refused('seats', 'too_few', '<b>3</b>'));
    await open();
    await send();
    expect(alerts()).toEqual([tx('generic')]);
  });

  it('a refused plan with an offer code: the code can be corrected, or the standard plan taken', async () => {
    stub.start
      .mockRejectedValueOnce(refused('planKey', 'unknown'))
      .mockRejectedValueOnce(refused('planKey', 'unknown'))
      .mockResolvedValue(withCard);
    await open({ plan: 'own', offer: 'sprung' });
    await send();
    expect(alerts()).toEqual([tx('planRefusedOffer')]);
    expect(accessProblems(host)).toEqual([]);
    await type('offer', 'spring');
    await leave('offer');
    await click(goOn());
    expect(stub.start.mock.calls[1]?.[0]).toMatchObject({ planKey: 'own', offer: 'spring' });
    await byKeyboard(button(tx('useStandardPlan')));
    expect(alerts()).toEqual([]);
    expect(document.activeElement).toBe(button(goOn()));
    await click(goOn());
    expect(stub.start.mock.calls[2]?.[0]).not.toHaveProperty('planKey');
    expect(text()).toContain(tx('termsCard'));
  });

  it('the standard plan itself is not to be had: said as that, and the form can be sent again', async () => {
    stub.start
      .mockRejectedValueOnce(refused('planKey', 'unknown'))
      .mockRejectedValueOnce(refused('planKey', 'standard_unavailable'))
      .mockResolvedValue(paid);
    await open({ plan: 'gone' });
    await send();
    await click(tx('useStandardPlan'));
    await click(goOn());
    expect(alerts()).toEqual([tx('standardUnavailable')]);
    expect(text()).not.toContain(tx('useStandardPlan'));
    await click(goOn());
    expect(assign).toHaveBeenCalledWith(PAY);
  });

  it('a refusal without a field gives the focus back to the button', async () => {
    let refuse: (error: Error) => void = () => {};
    stub.start.mockReturnValue(
      new Promise((_, reject) => {
        refuse = reject;
      }),
    );
    await open();
    await type('workspace-name', 'Acme Ltd');
    await byKeyboard(button(goOn()));
    // A browser takes the focus from a button that becomes disabled; the test DOM does not, and
    // its `blur` does nothing on a disabled button.
    const waiting = document.activeElement as HTMLButtonElement;
    expect(waiting.disabled).toBe(true);
    act(() => {
      waiting.disabled = false;
      waiting.blur();
      waiting.disabled = true;
    });
    expect(document.activeElement).toBe(document.body);
    refuse(new Error('down'));
    await settle();
    expect(alerts()).toEqual([tx('generic')]);
    expect(document.activeElement).toBe(button(goOn()));
  });

  it('a plan that cannot be paid for is said', async () => {
    stub.start.mockRejectedValue(refused('planKey', 'no_price'));
    await open();
    await send();
    expect(alerts()).toEqual([tx('planUnpayable')]);
  });
});

describe('the values of the link', () => {
  const asked = { offer: 'spring', plan: 'pro', seats: 4 };
  /** The copy as the user `u-a` of these tests keeps it. */
  const mine = { ...asked, user: 'u-a' };
  const kept = () => window.sessionStorage.getItem('signup.asked');

  it('are kept through sign-in', async () => {
    session.mockResolvedValue({ ok: false, status: 401 });
    stub.sendCode.mockResolvedValue(true);
    stub.signInWithCode.mockImplementation(async () => {
      session.mockResolvedValue(signedInAs('u-new'));
      return 'session';
    });
    stub.start.mockResolvedValue(withCard);
    await open(asked);
    await type('email', 'a@b.test');
    await click(i18n.t('auth:sendCode'));
    await type('code', '123456');
    await click(tx('verify'));
    expect(input('offer').value).toBe('spring');
    expect(input('seats').value).toBe('4');
    // From here on they are those of the user who signed in on the way, also after a payment page
    // that was left.
    await send();
    expect(stub.start.mock.calls[0]?.[0]).toMatchObject({ offer: 'spring', planKey: 'pro' });
    await reopen({}, true);
    expect(input('offer').value).toBe('spring');
    expect(input('seats').value).toBe('4');
  });

  it('of one user are neither shown to another one nor sent, and dropped', async () => {
    stub.start.mockResolvedValue(withCard);
    await open(asked);
    await send();
    expect(kept()).not.toBeNull();
    // Another tab signs A out and B in; this one comes back from the payment page.
    session.mockResolvedValue(signedInAs('u-b'));
    await reopen({}, true);
    expect(host.querySelector('#offer')).toBeNull();
    expect(input('seats').value).toBe('1');
    expect(kept()).toBeNull();
    stub.start.mockResolvedValue(paid);
    await send();
    expect(stub.start.mock.calls[1]?.[0]).toEqual({
      workspaceName: 'Acme Ltd',
      subdomain: 'acme-ltd',
      seats: 1,
      seen: seen(null),
    });
    expect(kept()).not.toContain('spring');
  });

  it('wait for an answer that names the user, past every cache', async () => {
    window.sessionStorage.setItem('signup.asked', JSON.stringify(mine));
    session.mockImplementation(async (url: string) =>
      url === '/api/auth/get-session' ? { ok: false, status: 500 } : signedInAs('u-a'),
    );
    await open();
    expect(alerts()).toEqual([tx('loadFailed')]);
    expect(host.querySelector('form')).toBeNull();
    const asks = session.mock.calls.filter(([url]) => url === '/api/auth/get-session');
    expect(asks[0]?.[1]).toMatchObject({ cache: 'no-store' });
    session.mockImplementation(async () => signedInAs('u-a'));
    await click(tx('tryAgain'));
    expect(input('offer').value).toBe('spring');
  });

  it('of a copy that names no user are dropped', async () => {
    window.sessionStorage.setItem('signup.asked', JSON.stringify(asked));
    await open();
    expect(host.querySelector('#offer')).toBeNull();
    expect(kept()).toBeNull();
  });

  it('are not sent when another user signs in while the form is open', async () => {
    window.sessionStorage.setItem('signup.asked', JSON.stringify(mine));
    stub.start.mockResolvedValue(paid);
    await open();
    expect(input('offer').value).toBe('spring');
    session.mockResolvedValue(signedInAs('u-b'));
    await send();
    expect(stub.start).not.toHaveBeenCalled();
    expect(alerts()).toEqual([tx('userChanged')]);
    expect(accessProblems(host)).toEqual([]);
    expect(host.querySelector('#offer')).toBeNull();
    expect(input('workspace-name').value).toBe('');
    expect(kept()).toBeNull();
    // The form is now B's.
    await send();
    expect(stub.start.mock.calls[0]?.[0]).toEqual({
      workspaceName: 'Acme Ltd',
      subdomain: 'acme-ltd',
      seats: 1,
      seen: seen(null),
    });
  });

  /** The tab is looked at again; `restored`: the browser shows it from its cache. */
  const comeBack = async (restored = false) => {
    await act(async () => {
      if (restored) {
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
      } else {
        document.dispatchEvent(new Event('visibilitychange'));
      }
    });
    await settle();
  };

  it.each([
    ['seen again', false],
    ['restored by the browser', true],
  ])('an open form %s shows nothing of the user before', async (_, restored) => {
    window.sessionStorage.setItem('signup.asked', JSON.stringify(mine));
    await open();
    await type('workspace-name', 'Acme Ltd');
    // The same user, nobody any more and no answer change nothing.
    for (const answer of [signedInAs('u-a'), { ok: true, status: 200, json: async () => null }]) {
      session.mockResolvedValueOnce(answer);
      await comeBack(restored);
    }
    session.mockRejectedValueOnce(new Error('offline'));
    await comeBack(restored);
    expect(input('workspace-name').value).toBe('Acme Ltd');
    expect(input('offer').value).toBe('spring');
    expect(alerts()).toEqual([]);
    session.mockResolvedValue(signedInAs('u-b'));
    await comeBack(restored);
    expect(input('workspace-name').value).toBe('');
    expect(input('subdomain').value).toBe('');
    expect(input('seats').value).toBe('1');
    expect(host.querySelector('#offer')).toBeNull();
    expect(kept()).toBeNull();
    expect(alerts()).toEqual([tx('userChanged')]);
    expect(accessProblems(host)).toEqual([]);
  });

  it.each([
    ['payment page', withCard],
    ['code step', withCode],
  ])('the %s of one user is not left to another one', async (_, answer) => {
    stub.start.mockResolvedValue(answer);
    await open(asked);
    await send();
    expect(host.querySelector('#workspace-name')).toBeNull();
    session.mockResolvedValue(signedInAs('u-b'));
    await comeBack();
    expect(input('workspace-name').value).toBe('');
    expect(alerts()).toEqual([tx('userChanged')]);
    expect(assign).not.toHaveBeenCalled();
  });

  it('entries of one user are not sent by a press that another one overtook', async () => {
    window.sessionStorage.setItem('signup.asked', JSON.stringify(mine));
    await open();
    await type('workspace-name', 'Acme Ltd');
    let answer: (value: unknown) => void = () => {};
    session.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await click(goOn());
    session.mockResolvedValue(signedInAs('u-b'));
    await comeBack();
    await act(async () => answer(signedInAs('u-b')));
    await settle();
    expect(stub.start).not.toHaveBeenCalled();
    expect(kept()).toBeNull();
  });

  it('a payment page that comes after another user signed in is not opened', async () => {
    let answer: (value: unknown) => void = () => {};
    stub.start.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await open(asked);
    await send();
    session.mockResolvedValue(signedInAs('u-b'));
    await comeBack();
    await act(async () => answer(paid));
    await settle();
    expect(assign).not.toHaveBeenCalled();
    expect(alerts()).toEqual([tx('userChanged')]);
  });

  it('a page that became too old while the form was open asks for the refresh', async () => {
    await open();
    session.mockResolvedValue({ ok: false, status: 409 });
    await send();
    expect(stub.start).not.toHaveBeenCalled();
    expect(stub.emitAppEvent).toHaveBeenCalledWith('refresh-required');
  });

  it('are not sent while nobody can say who is signed in', async () => {
    stub.start.mockResolvedValue(paid);
    await open(asked);
    session.mockRejectedValueOnce(new Error('offline'));
    await send();
    expect(stub.start).not.toHaveBeenCalled();
    expect(alerts()).toEqual([tx('generic')]);
    await click(goOn());
    expect(stub.start.mock.calls[0]?.[0]).toMatchObject({ offer: 'spring', planKey: 'pro' });
  });

  it('are back after exactly /signup?cancelled=1', async () => {
    stub.start.mockResolvedValue(withCard);
    await open(asked);
    await send();
    await reopen({}, true);
    expect(alerts()).toEqual([tx('paymentFailed')]);
    expect(input('offer').value).toBe('spring');
    expect(input('seats').value).toBe('4');
    // The server takes no longer code.
    expect(input('offer').maxLength).toBe(40);
    await send();
    expect(stub.start.mock.calls[1]?.[0]).toMatchObject({ offer: 'spring', planKey: 'pro' });
    // The terms of the new try do not stand beside the failure of the one before.
    expect(text()).toContain(tx('termsCard'));
    expect(alerts()).toEqual([]);
  });

  const nobody = { ok: true, status: 200, json: async () => null };

  it.each([
    ['are back for the one', 'u-a'],
    ['are dropped for anybody but the one', 'u-b'],
  ])('%s whose session ended at the payment page', async (_, next) => {
    window.sessionStorage.setItem('signup.asked', JSON.stringify(mine));
    session.mockResolvedValue({ ok: false, status: 401 });
    await open({}, true);
    // Nobody is signed in: nothing of the copy is shown.
    expect(input('email').value).toBe('');
    expect(host.querySelector('#offer')).toBeNull();
    expect(text()).not.toContain('spring');
    await signIn(next);
    expect(input('seats').value).toBe(next === 'u-a' ? '4' : '1');
    expect(host.querySelector<HTMLInputElement>('#offer')?.value).toBe(
      next === 'u-a' ? 'spring' : undefined,
    );
    expect(kept() === null).toBe(next === 'u-b');
  });

  it('and what was typed stay when the session has ended at the press of the button', async () => {
    stub.start.mockResolvedValue(paid);
    await open(asked);
    session.mockResolvedValue(nobody);
    await send();
    expect(stub.start).not.toHaveBeenCalled();
    expect(alerts()).toEqual([tx('signedOut')]);
    expect(input('email').value).toBe('');
    expect(accessProblems(host)).toEqual([]);
    await signIn('u-a');
    expect(alerts()).toEqual([]);
    expect(input('workspace-name').value).toBe('Acme Ltd');
    expect(input('offer').value).toBe('spring');
    await click(goOn());
    expect(stub.start.mock.calls).toEqual([
      [
        {
          workspaceName: 'Acme Ltd',
          subdomain: 'acme-ltd',
          seats: 4,
          offer: 'spring',
          planKey: 'pro',
          seen: seen('o1'),
        },
      ],
    ]);
  });

  it('and what was typed are not left to another one who signs in after that', async () => {
    window.sessionStorage.setItem('signup.asked', JSON.stringify(mine));
    session.mockResolvedValue({ ok: false, status: 401 });
    await open();
    await signIn('u-a');
    session.mockResolvedValue(nobody);
    await send();
    // The address the one before signed in with is not shown either.
    expect(input('email').value).toBe('');
    await signIn('u-b');
    expect(alerts()).toEqual([tx('userChanged')]);
    expect(input('workspace-name').value).toBe('');
    expect(input('subdomain').value).toBe('');
    expect(host.querySelector('#offer')).toBeNull();
    expect(kept()).toBeNull();
  });

  it('and what was typed are back when the sign-in happened in another tab', async () => {
    await open(asked);
    session.mockResolvedValue(nobody);
    await send();
    await comeBack();
    expect(alerts()).toEqual([tx('signedOut')]);
    session.mockResolvedValue(signedInAs('u-a'));
    await comeBack();
    expect(alerts()).toEqual([]);
    expect(input('workspace-name').value).toBe('Acme Ltd');
  });

  it('a late answer about the session neither empties the form of the next user nor sends', async () => {
    await open(asked);
    await type('workspace-name', 'Acme Ltd');
    // Both questions are asked while A is signed in, and answered after B is.
    const late: ((value: unknown) => void)[] = [];
    session.mockImplementationOnce(() => new Promise((resolve) => late.push(resolve)));
    await click(goOn());
    session.mockImplementationOnce(() => new Promise((resolve) => late.push(resolve)));
    await comeBack();
    session.mockResolvedValue(signedInAs('u-b'));
    await comeBack();
    await type('workspace-name', 'Bee Ltd');
    await act(async () => {
      for (const answer of late) answer(signedInAs('u-a'));
    });
    await settle();
    expect(late).toHaveLength(2);
    expect(stub.start).not.toHaveBeenCalled();
    expect(input('workspace-name').value).toBe('Bee Ltd');
    stub.start.mockResolvedValue(paid);
    await click(goOn());
    expect(stub.start.mock.calls[0]?.[0]).toMatchObject({ workspaceName: 'Bee Ltd' });
  });

  it('an answer about somebody signed in for a while, late, empties nothing', async () => {
    await open(asked);
    await type('workspace-name', 'Acme Ltd');
    let answer: (value: unknown) => void = () => {};
    session.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await comeBack();
    // A is signed in again before the answer about B is there.
    await comeBack();
    answer(signedInAs('u-b'));
    await settle();
    expect(input('workspace-name').value).toBe('Acme Ltd');
    expect(alerts()).toEqual([]);
  });

  it('a press that found another user is not undone by an older answer', async () => {
    await open(asked);
    let answer: (value: unknown) => void = () => {};
    session.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await comeBack();
    session.mockResolvedValue(signedInAs('u-b'));
    await send();
    await type('workspace-name', 'Bee Ltd');
    answer(signedInAs('u-a'));
    await settle();
    expect(input('workspace-name').value).toBe('Bee Ltd');
  });

  it('are kept when the server alone knows that the session has ended', async () => {
    stub.start.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'UNAUTHENTICATED' }));
    await open(asked);
    await send();
    expect(alerts()).toEqual([tx('signedOut')]);
    await signIn('u-a');
    expect(input('workspace-name').value).toBe('Acme Ltd');
    expect(input('offer').value).toBe('spring');
  });

  it.each([
    ['is back for the one', 'u-a'],
    ['is not left to anybody but the one', 'u-b'],
  ])('the code step %s whose session ended there', async (_, next) => {
    stub.start.mockResolvedValue(withCode);
    stub.verify.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'UNAUTHENTICATED' }));
    await open(asked);
    await send();
    await type('trial-code', '123456');
    await click(tx('startTrial'));
    expect(alerts()).toEqual([tx('signedOut')]);
    expect(host.querySelector('#trial-code')).toBeNull();
    await signIn(next);
    if (next === 'u-b') {
      expect(host.querySelector('#trial-code')).toBeNull();
      expect(input('workspace-name').value).toBe('');
      expect(alerts()).toEqual([tx('userChanged')]);
      return;
    }
    stub.verify.mockResolvedValue({ ok: true });
    await type('trial-code', '123456');
    await click(tx('startTrial'));
    expect(verified).toHaveBeenCalledWith('s1');
    expect(stub.start).toHaveBeenCalledTimes(1);
  });

  it('what the server refuses of one user is not said to the next', async () => {
    let refuse: (error: Error) => void = () => {};
    stub.start.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
    await open(asked);
    await send();
    session.mockResolvedValue(signedInAs('u-b'));
    await comeBack();
    refuse(refused('subdomain', 'taken'));
    await settle();
    expect(alerts()).toEqual([tx('userChanged')]);
  });

  it('a code sent late does not take the form away from the one signed in meanwhile', async () => {
    let sent: (ok: boolean) => void = () => {};
    await open(asked);
    session.mockResolvedValue(nobody);
    await send();
    stub.sendCode.mockReturnValueOnce(new Promise((resolve) => (sent = resolve)));
    await type('email', 'a@b.test');
    await click(i18n.t('auth:sendCode'));
    session.mockResolvedValue(signedInAs('u-b'));
    await comeBack();
    sent(true);
    await settle();
    expect(text()).not.toContain('a@b.test');
    expect(host.querySelector('#workspace-name')).not.toBeNull();
  });

  it('looking at the tab again moves no focus and draws nothing new for the same user', async () => {
    await open(asked);
    await type('workspace-name', 'Acme Ltd');
    input('seats').focus();
    const drawn = vi.fn();
    const watch = new MutationObserver(drawn);
    watch.observe(host, { subtree: true, childList: true, attributes: true, characterData: true });
    const before = session.mock.calls.length;
    for (let i = 0; i < 3; i++) await comeBack();
    watch.disconnect();
    // One question for each return, and none by itself after it.
    expect(session.mock.calls.length).toBe(before + 3);
    expect(drawn).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input('seats'));
  });

  it('give way to an address that names its own', async () => {
    window.sessionStorage.setItem('signup.asked', JSON.stringify(mine));
    stub.start.mockResolvedValue(paid);
    await open({ seats: 2 });
    await send();
    expect(stub.start.mock.calls[0]?.[0]).not.toHaveProperty('offer');
    expect(stub.start.mock.calls[0]?.[0]).not.toHaveProperty('planKey');
  });

  it('are forgotten when the offer field is emptied', async () => {
    window.sessionStorage.setItem('signup.asked', JSON.stringify(mine));
    stub.start.mockResolvedValue(paid);
    await open();
    await type('offer', '');
    expect(window.sessionStorage.getItem('signup.asked')).toBeNull();
    await leave('offer');
    await send();
    expect(stub.start.mock.calls[0]?.[0]).not.toHaveProperty('offer');
    expect(assign).toHaveBeenCalledWith(PAY);
  });

  it('are cleared after success, not by a refused trial', async () => {
    window.sessionStorage.setItem('signup.asked', JSON.stringify(mine));
    stub.status.mockResolvedValue({
      status: 'started',
      host: null,
      handoffUrl: null,
      checkoutUrl: PAY,
    });
    await render(<SignupDonePage signupId="s1" />);
    expect(window.sessionStorage.getItem('signup.asked')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    stub.status.mockResolvedValue({ status: 'paid', host: null, handoffUrl: null });
    await render(<SignupDonePage signupId="s1" />);
    expect(window.sessionStorage.getItem('signup.asked')).toBeNull();
  });
});

describe('/signup/done', () => {
  const ready = { status: 'provisioned', host: 'acme.test', handoffUrl: 'https://acme.test/in' };
  const waitingFor = { status: 'started', host: null, handoffUrl: null };

  it('follows the hand-off into the workspace, once', async () => {
    const waiting = { status: 'trial', host: null, handoffUrl: null };
    stub.status.mockResolvedValueOnce(waiting).mockResolvedValue(ready);
    await render(<SignupDonePage signupId="s1" />);
    expect(assign).not.toHaveBeenCalled();
    await act(async () => new Promise((r) => setTimeout(r, 1300)));
    await settle();
    expect(assign.mock.calls).toEqual([['https://acme.test/in']]);
    // The hand-off is valid once: it is not asked for again.
    expect(stub.status).toHaveBeenCalledTimes(2);
  });

  it('says that a trial was refused and offers the payment page', async () => {
    stub.status.mockResolvedValue({
      status: 'started',
      host: null,
      handoffUrl: null,
      checkoutUrl: PAY,
    });
    await render(<SignupDonePage signupId="s1" />);
    expect(alerts()).toEqual([tx('trialRefused')]);
    expect(text()).not.toContain(tx('waitingForPayment'));
    await click(goOn());
    expect(assign).toHaveBeenCalledWith(PAY);
    // It stops asking: every further call would make another payment page.
    await act(async () => new Promise((r) => setTimeout(r, 700)));
    expect(stub.status).toHaveBeenCalledTimes(1);
    expect(accessProblems(host)).toEqual([]);
  });

  it('a payment being processed is said, offers nothing, and it goes on asking', async () => {
    stub.status.mockResolvedValue({
      status: 'started',
      host: null,
      handoffUrl: null,
      payment: 'processing',
    });
    await render(<SignupDonePage signupId="s1" />);
    const said = () => host.querySelector('[role="status"]')?.textContent;
    expect(said()).toBe(tx('paymentProcessing'));
    expect(host.querySelector('button, a')).toBeNull();
    expect(accessProblems(host)).toEqual([]);
    // A later question without an answer takes nothing back.
    stub.status.mockRejectedValue(new Error('down'));
    const asked = stub.status.mock.calls.length;
    await act(async () => new Promise((r) => setTimeout(r, 1700)));
    await settle();
    expect(stub.status.mock.calls.length).toBeGreaterThan(asked);
    expect(said()).toBe(tx('paymentProcessing'));
    expect(alerts()).toEqual([]);
    expect(host.querySelector('button, a')).toBeNull();
  });

  it('loading is named', async () => {
    stub.status.mockReturnValue(new Promise(() => {}));
    await render(<SignupDonePage signupId="s1" />);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(tx('settingUp'));
  });

  it('an error has "Try again"', async () => {
    stub.status.mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down'));
    stub.status.mockRejectedValueOnce(new Error('down'));
    stub.status.mockResolvedValue({ status: 'paid', host: null, handoffUrl: null });
    await render(<SignupDonePage signupId="s1" />);
    // The page's own two retries.
    await act(async () => new Promise((r) => setTimeout(r, 1100)));
    await settle();
    // The visitor comes from the payment page: nothing leads to a second signup.
    expect(alerts()).toEqual([tx('statusUnanswered')]);
    expect(host.querySelector('a')).toBeNull();
    expect(accessProblems(host)).toEqual([]);
    await click(tx('tryAgain'));
    expect(text()).toContain(tx('settingUp'));
  });

  it('the error stays while it goes on asking by itself', async () => {
    stub.status.mockRejectedValue(new Error('down'));
    await render(<SignupDonePage signupId="s1" />);
    await act(async () => new Promise((r) => setTimeout(r, 1100)));
    await settle();
    const again = button(tx('tryAgain'));
    const asked = stub.status.mock.calls.length;
    for (let i = 0; i < 16; i++) {
      await act(async () => new Promise((r) => setTimeout(r, 50)));
      expect(alerts()).toEqual([tx('statusUnanswered')]);
      expect(host.querySelector('a')).toBeNull();
      expect(button(tx('tryAgain'))).toBe(again);
    }
    expect(stub.status.mock.calls.length).toBeGreaterThan(asked);
  });

  it('waiting for the payment, a failure offers no second signup either', async () => {
    stub.status.mockResolvedValueOnce({ status: 'started', host: null, handoffUrl: null });
    stub.status.mockRejectedValue(new Error('down'));
    await render(<SignupDonePage signupId="s1" />);
    expect(text()).toContain(tx('waitingForPayment'));
    await vi.waitFor(async () => {
      await settle();
      expect(alerts()).toEqual([tx('statusUnanswered')]);
    }, 4000);
    expect(host.querySelector('a')).toBeNull();
  });

  it('a signup of another account or of nobody leads to another sign-in, not to a second one', async () => {
    stub.status.mockRejectedValue(Object.assign(new Error('Not found'), { code: 'NOT_FOUND' }));
    await render(<SignupDonePage signupId="s1" />);
    await act(async () => new Promise((r) => setTimeout(r, 1100)));
    await settle();
    expect(alerts()).toEqual([tx('notYours')]);
    expect(host.querySelector('a')).toBeNull();
    expect(accessProblems(host)).toEqual([]);
    // The answer is final: it is not asked for again.
    const asked = stub.status.mock.calls.length;
    await act(async () => new Promise((r) => setTimeout(r, 700)));
    expect(stub.status).toHaveBeenCalledTimes(asked);
    // The press is answered while the sign-out runs, and it runs once.
    let fail: (error: Error) => void = () => {};
    stub.signOut.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await click(i18n.t('auth:signOut'));
    await click(tx('loading'));
    expect(stub.signOut).toHaveBeenCalledTimes(1);
    // Without an answer to it that is said, and the button stays.
    fail(new Error('offline'));
    await settle();
    expect(alerts()).toEqual([tx('notYours'), tx('generic')]);
    expect(assign).not.toHaveBeenCalled();
    stub.signOut.mockResolvedValue(true);
    await click(i18n.t('auth:signOut'));
    // The one who signed up signs in here and goes on; `/login` knows nothing of the signup.
    expect(alerts()).toEqual([tx('signInToGoOn')]);
    expect(stub.status).toHaveBeenCalledTimes(asked);
    stub.status.mockResolvedValue(ready);
    await signIn('u-a');
    expect(assign.mock.calls).toEqual([['https://acme.test/in']]);
  });

  const unauthenticated = () => Object.assign(new Error('no'), { code: 'UNAUTHENTICATED' });

  it.each([
    ['at the first question', 'UNAUTHENTICATED', null],
    ['while the payment is processed', 'UNAUTHENTICATED', 'processing'],
    ['for a session that must sign in again', 'SIGNIN_REQUIRED', 'processing'],
  ])('nobody signed in %s: the visitor signs in here and goes on', async (_, code, before) => {
    const waiting = { status: 'started', host: null, handoffUrl: null, payment: before };
    if (before) stub.status.mockResolvedValueOnce(waiting);
    stub.status.mockRejectedValue(Object.assign(new Error('no'), { code }));
    await render(<SignupDonePage signupId="s1" />);
    await act(async () => new Promise((r) => setTimeout(r, 700)));
    await settle();
    expect(alerts()).toEqual([tx('signInToGoOn')]);
    expect(text()).not.toContain(tx('paymentProcessing'));
    expect(document.activeElement).toBe(input('email'));
    expect(accessProblems(host)).toEqual([]);
    // It is asked once and not again until somebody has signed in.
    const asked = stub.status.mock.calls.length;
    expect(asked).toBe(before ? 2 : 1);
    await act(async () => new Promise((r) => setTimeout(r, 1200)));
    expect(stub.status).toHaveBeenCalledTimes(asked);
    stub.status.mockResolvedValue(ready);
    await signIn('u-a');
    expect(assign.mock.calls).toEqual([['https://acme.test/in']]);
  });

  it('"not yours" asks for a sign-in when nobody is signed in any more', async () => {
    stub.status.mockRejectedValue(notFound());
    await render(<SignupDonePage signupId="s1" />);
    expect(alerts()).toEqual([tx('notYours')]);
    stub.status.mockRejectedValue(unauthenticated());
    await lookAgain();
    expect(alerts()).toEqual([tx('signInToGoOn')]);
    // Back from reading the mail with the code: what was typed stays.
    await type('email', 'a@b.test');
    await lookAgain();
    expect(input('email').value).toBe('a@b.test');
    // Signed in again in another tab: nothing is asked here any more.
    stub.status.mockResolvedValue(ready);
    await lookAgain();
    expect(host.querySelector('#email')).toBeNull();
    expect(assign.mock.calls).toEqual([['https://acme.test/in']]);
  });

  it('the payment page of a refused trial is not left to another one, nor kept once paid', async () => {
    const trialRefused = { status: 'started', host: null, handoffUrl: null, checkoutUrl: PAY };
    stub.status.mockResolvedValue(trialRefused);
    await render(<SignupDonePage signupId="s1" />);
    // The same user, and no answer, change nothing.
    await lookAgain();
    stub.status.mockRejectedValueOnce(new Error('offline'));
    await lookAgain();
    expect(button(goOn()).disabled).toBe(false);
    // Paid in another tab.
    stub.status.mockResolvedValueOnce({ ...waitingFor, payment: 'processing' });
    stub.status.mockResolvedValue(trialRefused);
    await lookAgain();
    expect(text()).toContain(tx('paymentProcessing'));
    expect(host.querySelector('button')).toBeNull();
    await act(async () => new Promise((r) => setTimeout(r, 700)));
    await settle();
    expect(button(goOn()).disabled).toBe(false);
    stub.status.mockRejectedValue(notFound());
    await lookAgain();
    expect(alerts()).toEqual([tx('notYours')]);
    expect(text()).not.toContain(tx('continueToPayment'));
  });

  const notFound = () => Object.assign(new Error('Not found'), { code: 'NOT_FOUND' });
  const lookAgain = async () => {
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    await settle();
  };

  it('"not yours" goes away when the one who paid signed in again in another tab', async () => {
    stub.status.mockRejectedValue(notFound());
    await render(<SignupDonePage signupId="s1" />);
    await act(async () => new Promise((r) => setTimeout(r, 1100)));
    await settle();
    // Still the other account: nothing on the page moves.
    await lookAgain();
    expect(alerts()).toEqual([tx('notYours')]);
    stub.status.mockResolvedValue(ready);
    await lookAgain();
    expect(alerts()).toEqual([]);
    expect(assign.mock.calls).toEqual([['https://acme.test/in']]);
  });

  it('a paid page goes on asking when another account was signed in for a while', async () => {
    stub.status.mockResolvedValueOnce({
      status: 'started',
      host: null,
      handoffUrl: null,
      payment: 'processing',
    });
    stub.status.mockRejectedValue(notFound());
    await render(<SignupDonePage signupId="s1" />);
    await act(async () => new Promise((r) => setTimeout(r, 1900)));
    await settle();
    expect(text()).not.toContain(tx('notYours'));
    stub.status.mockResolvedValue(ready);
    await act(async () => new Promise((r) => setTimeout(r, 1200)));
    await settle();
    expect(assign.mock.calls).toEqual([['https://acme.test/in']]);
  });

  it('an address without a signup leads back to the form', async () => {
    await render(<SignupDonePage signupId="" />);
    expect(alerts()).toEqual([tx('statusFailed')]);
    expect(host.querySelector('a')?.textContent).toBe(tx('backToSignup'));
    expect(host.querySelector('button')).toBeNull();
    expect(stub.status).not.toHaveBeenCalled();
  });

  it('after the payment or the code a failure offers no second signup', async () => {
    for (const status of ['paid', 'trial']) {
      stub.status.mockReset();
      stub.status.mockResolvedValueOnce({ status, host: null, handoffUrl: null });
      stub.status.mockRejectedValue(new Error('down'));
      await render(<SignupDonePage key={status} signupId="s1" />);
      expect(text()).toContain(tx('settingUp'));
      await vi.waitFor(async () => {
        await settle();
        expect(alerts()).toEqual([tx('generic')]);
      }, 4000);
      expect(button(tx('tryAgain')).disabled).toBe(false);
      expect(text()).not.toContain(tx('backToSignup'));
    }
  });

  it.each([
    ['unknown', 'planKey', 'planGone'],
    ['too_many', 'seats', 'seatsGone'],
  ])(
    '%s: a plan that changed is said, with the way back to the signup',
    async (code, path, key) => {
      stub.status.mockRejectedValue(refused(path, code, '3'));
      await render(<SignupDonePage signupId="s1" />);
      await act(async () => new Promise((r) => setTimeout(r, 1100)));
      await settle();
      expect(alerts()).toEqual([tx(key)]);
      expect(host.querySelector('a')?.textContent).toBe(tx('backToSignup'));
      expect(accessProblems(host)).toEqual([]);
    },
  );

  it('a refusal with its reason is said and not asked for again by itself', async () => {
    stub.status.mockRejectedValue(refused('planKey', 'no_price'));
    await render(<SignupDonePage signupId="s1" />);
    await act(async () => new Promise((r) => setTimeout(r, 1100)));
    await settle();
    expect(alerts()).toEqual([tx('cannotGoOn')]);
    const asked = stub.status.mock.calls.length;
    await act(async () => new Promise((r) => setTimeout(r, 700)));
    expect(stub.status).toHaveBeenCalledTimes(asked);
    expect(alerts()).toEqual([tx('cannotGoOn')]);
    stub.status.mockRejectedValue(refused('signup', 'self_signup_off'));
    await click(tx('tryAgain'));
    await act(async () => new Promise((r) => setTimeout(r, 1100)));
    await settle();
    expect(alerts()).toEqual([tx('selfSignupOff')]);
  });
});

describe('back from the payment page through the cache of the browser', () => {
  const restore = () =>
    act(async () => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });

  it('the form can be sent again', async () => {
    stub.start.mockResolvedValue(paid);
    await open();
    await send();
    expect(button(goOn()).disabled).toBe(true);
    await restore();
    expect(button(goOn()).disabled).toBe(false);
  });

  it('the code step can be used again after a new code led to payment', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    stub.start.mockResolvedValueOnce(withCode).mockResolvedValue(paid);
    await open();
    await send();
    now += 31_000;
    await click(tx('sendNewCode'));
    expect(assign).toHaveBeenCalledWith(PAY);
    expect(button(tx('startTrial')).disabled).toBe(true);
    await restore();
    expect(button(tx('startTrial')).disabled).toBe(false);
  });
});

describe('states of /signup', () => {
  it('loading is named', async () => {
    session.mockReturnValue(new Promise(() => {}));
    await open();
    expect(host.querySelector('[role="status"]')?.textContent).toBe(tx('loading'));
  });

  it('empty: the first opening says what it is for and offers the main action', async () => {
    await open();
    expect(text()).toContain(tx('title'));
    expect(button(goOn()).disabled).toBe(false);
    expect(input('workspace-name').value).toBe('');
  });

  it('error: no answer about the session has "Try again"', async () => {
    session.mockRejectedValueOnce(new Error('offline'));
    await open();
    expect(alerts()).toEqual([tx('loadFailed')]);
    await click(tx('tryAgain'));
    expect(host.querySelector('#workspace-name')).not.toBeNull();
  });

  it('no permission: a visitor without a session gets the sign-in step, no workspace form', async () => {
    session.mockResolvedValue({ ok: false, status: 401 });
    await open();
    expect(host.querySelector('#email')).not.toBeNull();
    expect(host.querySelector('#workspace-name')).toBeNull();
  });

  it('signing in without any answer is said, and the focus stays in the form', async () => {
    session.mockResolvedValue({ ok: false, status: 401 });
    await open();
    // A first opening moves no focus.
    expect(document.activeElement).toBe(document.body);
    stub.sendCode.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(true);
    await type('email', 'a@b.test');
    await byKeyboard(button(i18n.t('auth:sendCode')));
    expect(alerts()).toEqual([tx('sendFailed')]);
    expect(document.activeElement).toBe(input('email'));
    await byKeyboard(button(i18n.t('auth:sendCode')));
    expect(alerts()).toEqual([]);
    expect(document.activeElement).toBe(input('code'));
    stub.signInWithCode
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce('refused');
    await type('code', '123456');
    await byKeyboard(button(tx('verify')));
    expect(alerts()).toEqual([tx('generic')]);
    await byKeyboard(button(tx('verify')));
    expect(alerts()).toEqual([tx('codeRefused')]);
    expect(document.activeElement).toBe(input('code'));
    stub.signInWithCode.mockImplementation(async () => {
      session.mockResolvedValue(signedInAs('u-a'));
      return 'session';
    });
    await byKeyboard(button(tx('verify')));
    expect(document.activeElement).toBe(input('workspace-name'));
  });

  it('a session that must sign in again gets the sign-in step, not a dead end', async () => {
    session.mockResolvedValue({ ok: false, status: 403 });
    await open();
    expect(host.querySelector('#email')).not.toBeNull();
    expect(host.querySelector('#workspace-name')).toBeNull();
  });

  describe('with a second factor', () => {
    const pending = {
      ok: false,
      status: 403,
      json: async () => ({
        json: { code: 'SIGNIN_REQUIRED', data: { reason: 'second-factor' } },
        user: { id: 'u-a' },
      }),
    };
    const signInTo = async (result: string) => {
      stub.sendCode.mockResolvedValue(true);
      stub.signInWithCode.mockResolvedValue(result);
      await type('email', 'a@b.test');
      await click(i18n.t('auth:sendCode'));
      await type('code', '123456');
      await click(tx('verify'));
    };
    const back = (next: string) => `/login/second-factor?next=${encodeURIComponent(next)}`;

    it('a challenge leads to its page, which comes back with what the address names', async () => {
      session.mockResolvedValue({ ok: false, status: 401 });
      await open({ offer: 'sp 1', plan: 'pro', seats: 4 }, true);
      await signInTo('challenge');
      expect(replace.mock.calls).toEqual([
        [back('/signup?offer=sp+1&plan=pro&seats=4&cancelled=1'), { secondFactor: 'challenge' }],
      ]);
      expect(host.querySelector('#workspace-name')).toBeNull();
    });

    it('a session without it goes there at once, before and after the sign-in here', async () => {
      session.mockResolvedValue(pending);
      await open();
      expect(replace.mock.calls).toEqual([[back('/signup')]]);
      replace.mockReset();
      session.mockResolvedValue({ ok: false, status: 401 });
      await reopen();
      session.mockResolvedValue(pending);
      await signInTo('session');
      expect(replace.mock.calls).toEqual([[back('/signup')]]);
      expect(host.querySelector('#workspace-name')).toBeNull();
    });

    it('/signup/done goes there too, and comes back to the same signup', async () => {
      stub.status.mockRejectedValue(
        Object.assign(new Error('no'), {
          code: 'SIGNIN_REQUIRED',
          data: { reason: 'second-factor' },
        }),
      );
      await render(<SignupDonePage signupId="s 1" />);
      expect(replace.mock.calls).toEqual([[back('/signup/done?signupId=s%201')]]);
      replace.mockReset();
      await signInTo('challenge');
      expect(replace.mock.calls).toEqual([
        [back('/signup/done?signupId=s%201'), { secondFactor: 'challenge' }],
      ]);
    });
  });

  it('a page older than the server accepts asks for the refresh', async () => {
    session.mockResolvedValue({ ok: false, status: 409 });
    await open();
    expect(stub.emitAppEvent).toHaveBeenCalledWith('refresh-required');
    expect(alerts()).toEqual([tx('loadFailed')]);
  });

  it('with self-signup off the reason stands in the place of the fields', async () => {
    stub.start.mockRejectedValue(refused('signup', 'self_signup_off'));
    await open();
    await send();
    expect(alerts()).toEqual([tx('selfSignupOff')]);
    expect(host.querySelector('form, input')).toBeNull();
    expect(text()).not.toContain(tx('continueToPayment'));
  });
});

describe('keyboard and screen reader', () => {
  it('the main path and the return of the focus work without a pointer', async () => {
    stub.start.mockResolvedValue(withCard);
    await open({ offer: 'spring' });
    await type('workspace-name', 'Acme Ltd');
    await byKeyboard(button(goOn()));
    // The terms take the focus, so they are read.
    expect(document.activeElement?.textContent).toContain('14 days free.');
    await byKeyboard(button(tx('changeEntries')));
    expect(document.activeElement).toBe(button(goOn()));
    await byKeyboard(button(goOn()));
    await byKeyboard(button(goOn()));
    expect(assign).toHaveBeenCalledWith(PAY);
  });

  it('the code step takes the focus at its field and gives it back', async () => {
    stub.start.mockResolvedValue(withCode);
    stub.verify.mockResolvedValue({ ok: true });
    await open({ offer: 'spring' });
    await type('workspace-name', 'Acme Ltd');
    await byKeyboard(button(goOn()));
    expect(document.activeElement).toBe(input('trial-code'));
    await byKeyboard(button(tx('changeEntries')));
    expect(document.activeElement).toBe(button(goOn()));
    await byKeyboard(button(goOn()));
    await type('trial-code', '123456');
    await byKeyboard(input('trial-code'));
    expect(verified).toHaveBeenCalledWith('s1');
  });

  it('access: the terms with a card', async () => {
    stub.start.mockResolvedValue(withCard);
    await open({ offer: 'spring' });
    await send();
    expect(accessProblems(host)).toEqual([]);
  });

  it('access: the terms with the code and a wrong code', async () => {
    stub.start.mockResolvedValue(withCode);
    stub.verify.mockResolvedValue({ ok: false });
    await open({ offer: 'spring' });
    await send();
    expect(accessProblems(host)).toEqual([]);
    await type('trial-code', '000000');
    await click(tx('startTrial'));
    expect(accessProblems(host)).toEqual([]);
  });

  it('access: the offer that is gone', async () => {
    stub.start.mockResolvedValue(paid);
    await open({ offer: 'old' });
    await send();
    expect(accessProblems(host)).toEqual([]);
  });
});
