// Whose signup, payment page and address the signup pages show (the stronger reading of the
// sign-in, TUI08): two users of one browser, a stranger with somebody's signup id, the calls and
// the traces of a sign-in, and "Signed in as". Through the real router, root and API client with a
// real cache; only oRPC's link and `fetch` are faked, and both know which user's session it is.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { otherTab } from './session-channel.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Interceptor = (options: { next: () => Promise<unknown> }) => Promise<unknown>;

const fake = vi.hoisted(() => ({
  /** Whose session the browser holds; null: nobody's. */
  user: null as string | null,
  /** Who signs in next with a code. */
  next: 'u-a',
  /** What a call of somebody signed out is refused with. */
  refusal: 'UNAUTHENTICATED',
  /** Who has a session the API refuses all the same: they must sign in again. */
  again: null as string | null,
  /** What `signup.status` and `signup.start` answer, by user; without one, "not found". */
  status: {} as Record<string, unknown>,
  start: {} as Record<string, unknown>,
  /** What `signup.terms` was asked, and by whom. */
  asked: [] as [user: string, input: unknown][],
  /** Holds every answer of the API back until the test lets it go. */
  held: null as Promise<void> | null,
  /** The status `sendCode` is answered with. */
  sendStatus: 200,
  /** The requests to the sign-in library but the question whose session it is. */
  auth: [] as { url: string; init: unknown }[],
}));

/** What `signup.terms` answers whoever is signed in: a trial with a card. */
const terms = vi.hoisted(() => ({
  plan: { key: 'standard', name: 'Standard', description: {} },
  offer: {
    id: 'o1',
    days: 14,
    cardRequired: true,
    featuresOff: [],
    limits: { seats: null, records: null },
  },
  price: { amount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' },
  seats: 1,
  total: 900,
  after: { kind: 'charged' },
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    constructor(private options: { interceptors: Interceptor[] }) {}
    /** Through the client's own interceptors, which tell the app about a refusal. */
    call(path: readonly string[], input?: unknown) {
      return this.options.interceptors.reduce<() => Promise<unknown>>(
        (next, interceptor) => () => interceptor({ next }),
        () => this.answer(path.join('.'), input),
      )();
    }
    async answer(name: string, input: unknown) {
      const { user } = fake;
      await fake.held;
      if (!user || user === fake.again) {
        throw Object.assign(new Error('no'), { code: fake.refusal });
      }
      if (name === 'signup.terms') fake.asked.push([user, input]);
      const answer =
        name === 'tenants.mine'
          ? { tenants: [{ id: `t-${user}`, name: `Workspace of ${user}`, host: `${user}.test` }] }
          : name === 'signup.status'
            ? fake.status[user]
            : name === 'signup.start'
              ? fake.start[user]
              : name === 'signup.terms'
                ? terms
                : undefined;
      if (!answer) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
      if (answer instanceof Error) throw answer;
      return answer;
    }
  },
}));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => true,
}));

// The first page of the app takes long on a busy machine, and a test that is cut off there would
// go on into the next ones.
vi.setConfig({ testTimeout: 30_000 });

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  billing: { signup: Record<string, string> };
  auth: Record<string, string> & {
    left: Record<'title' | 'text', Record<string, string>> & { again: string };
  };
};
const words = en.billing.signup;
const { auth } = en;
const addressOf = (user: string) => `${user}@mail.test`;
const signedInAs = (user: string) => `Signed in as ${addressOf(user)}`;

beforeAll(async () => {
  // Compiles the app and its signup chunk once (as in signup-offer-link.test.tsx).
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'production');
  await import('react-dom/client');
  await import('../src/router.tsx');
  await import('../src/views/track-pages.ts');
  vi.unstubAllGlobals();
}, 60_000);

let mounted: { root: Root; host: HTMLElement } | null = null;
let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetModules();
  window.sessionStorage.clear();
  window.localStorage.clear();
  Object.assign(fake, {
    user: null,
    next: 'u-a',
    refusal: 'UNAUTHENTICATED',
    again: null,
    status: {},
    start: {},
    asked: [],
    held: null,
    sendStatus: 200,
    auth: [],
  });
  assign = vi.fn();
  vi.spyOn(window.location, 'assign').mockImplementation(assign as never);
  vi.stubGlobal('fetch', async (url: string, init?: unknown) => {
    const { user } = fake;
    if (url === '/api/auth/get-session') {
      return new Response(
        user ? JSON.stringify({ user: { id: user, email: addressOf(user) } }) : 'null',
      );
    }
    if (url.startsWith('/api/auth/')) fake.auth.push({ url, init });
    if (url === '/api/auth/email-otp/send-verification-otp') {
      return new Response('{}', { status: fake.sendStatus });
    }
    if (url === '/api/auth/sign-in/email-otp') fake.user = fake.next;
    if (url === '/api/auth/sign-out') fake.user = null;
    if (!user && url === '/api/rpc/tenants/mine') return new Response('', { status: 401 });
    return new Response('{"json":{}}', { status: 200 });
  });
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'production');
});

function unmount() {
  act(() => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
}

afterEach(() => {
  unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function settle() {
  for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

/** Waits until the page says `what`. */
async function until(host: HTMLElement, what: string | undefined) {
  await vi.waitFor(async () => {
    await settle();
    expect(host.textContent).toContain(what);
  }, 10_000);
}

/** Loads the app at `path`, as a page the browser has just opened. */
async function openApp(path: string, first: string | undefined) {
  if (mounted) {
    unmount();
    vi.resetModules();
  }
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => {
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(RouterProvider, { router }),
        ),
      ),
    );
  });
  await until(host, first);
  return { host, router };
}

const buttonOf = (host: HTMLElement, name: string | undefined) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name);

async function click(host: HTMLElement, name: string | undefined) {
  const found = buttonOf(host, name);
  if (!found) throw new Error(`no button "${name}" in: ${host.textContent}`);
  await act(async () => found.click());
  await settle();
}

async function type(host: HTMLElement, id: string, value: string) {
  const field = host.querySelector<HTMLInputElement>(`#${id}`);
  if (!field) throw new Error(`no field ${id} in: ${host.textContent}`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Signs in on the page itself as `user`. */
async function signIn(host: HTMLElement, user: string, last = words.verify) {
  fake.next = user;
  await type(host, 'email', addressOf(user));
  await click(host, auth.sendCode);
  await type(host, 'code', '123456');
  await click(host, last);
}

async function lookAgain() {
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  await settle();
}

/** Holds the answers of the API back; the function lets them go. */
function hold(): () => Promise<void> {
  let go = () => {};
  fake.held = new Promise((resolve) => {
    go = resolve;
  });
  return async () => {
    fake.held = null;
    go();
    await settle();
  };
}

/** Whether `what` was on the page at any moment from now on. */
function watch(host: HTMLElement, what: string | undefined) {
  let seen = host.textContent?.includes(what ?? '') === true;
  const observer = new MutationObserver(() => {
    seen ||= host.textContent?.includes(what ?? '') === true;
  });
  observer.observe(host, { childList: true, subtree: true, characterData: true });
  return () => {
    observer.disconnect();
    return seen;
  };
}

const DONE = '/signup/done?signupId=s1';
const PAY_A = 'https://pay.example/page-of-a';
const refusedTrial = { status: 'started', host: null, handoffUrl: null, checkoutUrl: PAY_A };

describe('two users of one browser: what was fetched for one is not shown to the next', () => {
  it.each([
    ['must sign in again', 'SIGNIN_REQUIRED'],
    ['ran out', 'UNAUTHENTICATED'],
  ])(
    '/signup/done: the session of the one who may pay %s, another signs in there',
    async (_, code) => {
      fake.user = 'u-a';
      fake.status['u-a'] = refusedTrial;
      const { host } = await openApp(DONE, words.trialRefused);
      expect(buttonOf(host, words.continueToPayment)).toBeDefined();
      fake.user = null;
      fake.refusal = code;
      await lookAgain();
      // The sign-in takes the place of the payment page.
      expect(host.textContent).toContain(words.signInToGoOn);
      expect(buttonOf(host, words.continueToPayment)).toBeUndefined();
      // The first answer to the next one is slow: what is drawn before it counts too.
      const go = hold();
      const paymentSeen = watch(host, words.continueToPayment);
      await signIn(host, 'u-b');
      expect(host.querySelector('#code')).toBeNull();
      await go();
      await until(host, words.notYours);
      expect(paymentSeen()).toBe(false);
      expect(assign).not.toHaveBeenCalled();
    },
  );

  it('/signup/done: a session that is there but must sign in again, and another one signs in', async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(DONE, words.trialRefused);
    fake.again = 'u-a';
    fake.refusal = 'SIGNIN_REQUIRED';
    await lookAgain();
    expect(host.textContent).toContain(words.signInToGoOn);
    const go = hold();
    const paymentSeen = watch(host, words.continueToPayment);
    await signIn(host, 'u-b');
    await go();
    await until(host, words.notYours);
    expect(paymentSeen()).toBe(false);
  });

  /** The picker of A, whose session then ends on `path`; the app is not loaded again. */
  async function fromPickerTo(path: '/signup' | '/signup/done', first: string | undefined) {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host, router } = await openApp('/', 'Workspace of u-a');
    fake.user = null;
    await act(async () =>
      path === '/signup'
        ? router.navigate({ to: path, search: { cancelled: false } })
        : router.navigate({ to: path, search: { signupId: 's1' } }),
    );
    await until(host, first);
    return { host, router };
  }

  it('a 401 on /signup/done drops it by itself: the next one signs in in another tab', async () => {
    const { host, router } = await fromPickerTo('/signup/done', words.signInToGoOn);
    fake.user = 'u-b';
    const seen = watch(host, 'Workspace of u-a');
    await act(async () => router.navigate({ to: '/' }));
    await until(host, 'Workspace of u-b');
    expect(seen()).toBe(false);
  });

  it('the sign-in on /signup drops it: no 401 of the API came before', async () => {
    const { host, router } = await fromPickerTo('/signup', auth.sendCode);
    await signIn(host, 'u-b');
    expect(host.querySelector('#workspace-name')).not.toBeNull();
    const seen = watch(host, 'Workspace of u-a');
    await act(async () => router.navigate({ to: '/' }));
    await until(host, 'Workspace of u-b');
    expect(seen()).toBe(false);
  });
});

describe('a stranger learns nothing', () => {
  it('signed out, /signup/done says the same whatever the signup id is, and names no address', async () => {
    fake.status['u-a'] = refusedTrial;
    const seen = new Set<string>();
    for (const id of ['s1', '0191d0f2-7c1e-7c3a-9a44-1f2e3d4c5b6a', 'nonsense']) {
      const { host } = await openApp(`/signup/done?signupId=${id}`, words.signInToGoOn);
      seen.add(host.innerHTML);
      expect(host.textContent).not.toMatch(/Signed in as|@/);
      expect(buttonOf(host, auth.signOut)).toBeUndefined();
    }
    expect(seen.size).toBe(1);
  });

  it("with somebody's signup id sees the same as with an unknown one: the own address only", async () => {
    fake.user = 'u-b';
    fake.status['u-a'] = refusedTrial;
    // Should an answer about a signup ever name an address, it is not the one to show.
    fake.status['u-c'] = { ...refusedTrial, email: 'payer@mail.test' };
    const { host } = await openApp(DONE, words.notYours);
    await until(host, signedInAs('u-b'));
    const theirs = host.innerHTML;
    expect(theirs).not.toContain('u-a');
    expect(theirs).not.toContain(PAY_A);
    const unknown = await openApp('/signup/done?signupId=nonsense', words.notYours);
    await until(unknown.host, signedInAs('u-b'));
    expect(unknown.host.innerHTML).toBe(theirs);
    fake.user = 'u-c';
    const own = await openApp(DONE, words.trialRefused);
    await until(own.host, signedInAs('u-c'));
    expect(own.host.textContent).not.toContain('payer@mail.test');
  });

  it('a code that is not sent is said in one text, whatever the server refuses it for', async () => {
    const said = new Set<string | null | undefined>();
    for (const status of [400, 403, 429, 500]) {
      fake.sendStatus = status;
      const { host } = await openApp('/signup', auth.sendCode);
      await type(host, 'email', 'x@mail.test');
      await click(host, auth.sendCode);
      said.add(host.querySelector('[role="alert"]')?.textContent);
    }
    expect([...said]).toEqual([words.sendFailed]);
  });
});

describe('the sign-in on the signup pages', () => {
  const expected = [
    ['/api/auth/email-otp/send-verification-otp', { email: addressOf('u-a'), type: 'sign-in' }],
    ['/api/auth/sign-in/email-otp', { email: addressOf('u-a'), otp: '123456' }],
  ];

  it.each([
    ['/signup?offer=spring', auth.sendCode],
    [DONE, words.signInToGoOn],
  ])('%s makes the two calls of /login, once each, and leaves no trace', async (path, first) => {
    // Each call has a time limit of its own; all else of it is compared.
    const withoutLimit = (calls: typeof fake.auth) =>
      calls.map(({ url, init }) => {
        const { signal, ...sent } = init as RequestInit;
        expect(signal).toBeInstanceOf(AbortSignal);
        return { url, sent };
      });
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(path, first);
    await signIn(host, 'u-a');
    const calls = fake.auth;
    const bodies = calls.map(({ url, init }) => [url, JSON.parse((init as { body: string }).body)]);
    expect(bodies).toEqual(expected);
    const kept = JSON.stringify([
      { ...window.sessionStorage },
      { ...window.localStorage },
      window.location.href,
      window.history.state,
    ]);
    expect(kept).not.toContain(addressOf('u-a'));
    expect(kept).not.toContain('123456');
    fake.user = null;
    fake.auth = [];
    const login = await openApp('/login', auth.sendCode);
    await signIn(login.host, 'u-a', auth.signIn);
    expect(withoutLimit(fake.auth)).toEqual(withoutLimit(calls));
  });

  it('a press while the answer is awaited sends nothing: the button is disabled', async () => {
    const { host } = await openApp('/signup', auth.sendCode);
    const answered = globalThis.fetch;
    let go = () => {};
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answer = await answered(url, init);
      if (url.includes('email-otp')) await new Promise<void>((resolve) => (go = resolve));
      return answer;
    });
    const answer = async () => {
      go();
      await settle();
    };
    await type(host, 'email', addressOf('u-a'));
    for (const [name, field, count] of [
      [auth.sendCode, 'code', 1],
      [words.verify, 'workspace-name', 2],
    ] as const) {
      await click(host, name);
      expect(buttonOf(host, name)?.disabled).toBe(true);
      await click(host, name);
      expect(fake.auth).toHaveLength(count);
      await answer();
      expect(host.querySelector(`#${field}`)).not.toBeNull();
      if (field === 'code') await type(host, 'code', '123456');
    }
  });
});

describe('"Signed in as"', () => {
  /** The text of the page up to its payment button. */
  const beforePaying = (host: HTMLElement, name = words.continueToPayment) => {
    const pay = buttonOf(host, name);
    if (!pay) throw new Error(`no payment button in: ${host.textContent}`);
    const range = document.createRange();
    range.setStart(host, 0);
    range.setEndBefore(pay);
    return range.toString();
  };
  const signOuts = (host: HTMLElement) =>
    [...host.querySelectorAll('button')].filter((b) => b.textContent === auth.signOut);

  it('stands before the payment button of /signup/done, with the one way out', async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(DONE, words.trialRefused);
    await until(host, signedInAs('u-a'));
    expect(beforePaying(host)).toContain(signedInAs('u-a'));
    expect(beforePaying(host)).toContain(auth.signOut);
    // The address keeps its own direction in an RTL language.
    expect(host.querySelector('bdi')?.textContent).toBe(addressOf('u-a'));
    expect(signOuts(host)).toHaveLength(1);
  });

  it('/signup/done: signed out there and in as another one, it is the new address', async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(DONE, words.trialRefused);
    await until(host, signedInAs('u-a'));
    await click(host, auth.signOut);
    expect(host.textContent).toContain(words.signInToGoOn);
    expect(host.textContent).not.toContain('@');
    const before = watch(host, signedInAs('u-a'));
    await signIn(host, 'u-b');
    await until(host, signedInAs('u-b'));
    expect(before()).toBe(false);
    // "Not yours" has the one "Sign out" already.
    expect(host.textContent).toContain(words.notYours);
    expect(signOuts(host)).toHaveLength(1);
    // Another tab signs somebody else in, whose signup it is not either.
    fake.user = 'u-c';
    await lookAgain();
    await until(host, signedInAs('u-c'));
    expect(host.textContent).not.toContain(addressOf('u-b'));
    // Then the first one again.
    fake.user = 'u-a';
    await lookAgain();
    await until(host, signedInAs('u-a'));
    expect(host.textContent).not.toContain(addressOf('u-c'));
  });

  it('/signup/done: an answer that was on its way at the sign-out does not bring the page back', async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(DONE, words.trialRefused);
    await until(host, signedInAs('u-a'));
    const go = hold();
    await lookAgain();
    await click(host, auth.signOut);
    // Not for a moment either.
    const paymentSeen = watch(host, words.continueToPayment);
    await go();
    await settle();
    expect(paymentSeen()).toBe(false);
    expect(host.textContent).toContain(words.signInToGoOn);
  });

  it("/signup/done: another tab signed another one in: the new address never stands above the other one's payment page", async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(DONE, words.trialRefused);
    await until(host, signedInAs('u-a'));
    // The session answers, the question about the signup does not yet.
    const go = hold();
    fake.user = 'u-b';
    await lookAgain();
    await until(host, signedInAs('u-b'));
    expect(buttonOf(host, words.continueToPayment)).toBeUndefined();
    expect(host.textContent).not.toContain(words.trialRefused);
    await go();
    await until(host, words.notYours);
    // The one who may pay is back: the payment page is too.
    fake.user = 'u-a';
    await lookAgain();
    await until(host, words.trialRefused);
    await until(host, signedInAs('u-a'));
  });

  it('/signup/done: an answer for the one before that comes after another one was found is not shown', async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(DONE, words.trialRefused);
    await until(host, signedInAs('u-a'));
    // Only this question waits.
    const go = hold();
    await lookAgain();
    fake.held = null;
    fake.user = 'u-b';
    await lookAgain();
    await until(host, words.notYours);
    await until(host, signedInAs('u-b'));
    const paymentSeen = watch(host, words.continueToPayment);
    await go();
    await settle();
    expect(paymentSeen()).toBe(false);
    expect(host.textContent).toContain(words.notYours);
  });

  it('/signup/done: a late answer about the session before does not bring its address back', async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(DONE, words.trialRefused);
    await until(host, signedInAs('u-a'));
    const answered = globalThis.fetch;
    let go = () => {};
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answer = await answered(url, init);
      if (url === '/api/auth/get-session') await new Promise<void>((resolve) => (go = resolve));
      return answer;
    });
    await lookAgain();
    vi.stubGlobal('fetch', answered);
    fake.user = 'u-b';
    await lookAgain();
    await until(host, signedInAs('u-b'));
    const before = watch(host, signedInAs('u-a'));
    go();
    await settle();
    expect(before()).toBe(false);
    expect(host.textContent).toContain(signedInAs('u-b'));
  });

  it("/signup/done: the page the browser's back button brings back is not the one before's", async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(DONE, words.trialRefused);
    await until(host, signedInAs('u-a'));
    fake.user = 'u-b';
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });
    await until(host, words.notYours);
    expect(host.textContent).toContain(signedInAs('u-b'));
    expect(buttonOf(host, words.continueToPayment)).toBeUndefined();
  });

  it('/signup/done: beside another window the payment of the one before is not said to the next', async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = { ...refusedTrial, checkoutUrl: undefined, payment: 'processing' };
    const { host } = await openApp(DONE, words.paymentProcessing);
    await until(host, signedInAs('u-a'));
    // Nobody looks at this tab again: it was visible all the time and asks by itself.
    fake.user = 'u-b';
    await until(host, words.notYours);
    await until(host, signedInAs('u-b'));
    expect(host.textContent).not.toContain(words.paymentProcessing);
    expect(host.textContent).not.toContain(addressOf('u-a'));
  });

  it('/signup: before the payment button of the form and of the terms', async () => {
    fake.user = 'u-a';
    fake.start['u-a'] = {
      signupId: 's1',
      checkoutUrl: PAY_A,
      trial: { days: 14, cardRequired: true },
      verify: false,
    };
    const { host } = await openApp('/signup?offer=spring', words.workspaceName);
    // The form holds an offer, so its button does not speak of a payment.
    expect(beforePaying(host, words.verify)).toContain(signedInAs('u-a'));
    await type(host, 'workspace-name', 'Acme Ltd');
    await click(host, words.verify);
    expect(host.textContent).toContain(words.termsCard);
    expect(beforePaying(host)).toContain(signedInAs('u-a'));
    expect(signOuts(host)).toHaveLength(1);
  });

  it('/signup: signed out there and in as another one, it is the new address and an empty form', async () => {
    fake.user = 'u-a';
    const { host } = await openApp('/signup?offer=spring', words.workspaceName);
    await type(host, 'workspace-name', 'Acme Ltd');
    await click(host, auth.signOut);
    expect(host.textContent).not.toContain('Signed in as');
    // The button is gone, and the sign-in takes the focus.
    expect(document.activeElement).toBe(host.querySelector('#email'));
    await signIn(host, 'u-b');
    expect(host.textContent).toContain(signedInAs('u-b'));
    expect(host.textContent).not.toContain(addressOf('u-a'));
    expect(host.querySelector<HTMLInputElement>('#workspace-name')?.value).toBe('');
    // What the address of the page asks for is nobody's own; and nothing is wrong here.
    expect(host.querySelector<HTMLInputElement>('#offer')?.value).toBe('spring');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  describe('/signup without an offer that was refused: it was refused to one person', () => {
    const KEPT = JSON.stringify({ user: 'u-a', offer: 'spring', plan: 'pro', seats: 3 });
    /** The trial of A was refused at an offer with a price of its own: `/signup/done` leads on. */
    async function refusedAnOffer() {
      fake.user = 'u-a';
      fake.status['u-a'] = Object.assign(new Error('VALIDATION'), {
        code: 'VALIDATION',
        data: { issues: [{ path: 'seen', code: 'terms_changed' }] },
      });
      window.sessionStorage.setItem('signup.asked', KEPT);
      const { host } = await openApp(DONE, words.offerGone);
      expect(window.location.pathname).toBe('/signup');
      expect(fake.asked).toEqual([['u-a', { planKey: 'pro', seats: 3, withoutOffer: true }]]);
      return host;
    }
    /** The next one is asked about as anybody: an offer that is for them applies, and nothing was refused. */
    async function forAnybody(host: HTMLElement) {
      await until(host, signedInAs('u-b'));
      expect(fake.asked.at(-1)).toEqual(['u-b', { seats: 1 }]);
      expect(host.textContent).not.toContain(words.offerGone);
      // A reload does not bring it back.
      expect(window.location.search).not.toContain('withoutOffer');
    }

    it('signed out there and in as another one', async () => {
      const host = await refusedAnOffer();
      await click(host, auth.signOut);
      await signIn(host, 'u-b');
      await forAnybody(host);
    });

    it('another tab signed another one in', async () => {
      const host = await refusedAnOffer();
      fake.user = 'u-b';
      await lookAgain();
      await forAnybody(host);
    });

    it('the session ended, the page was loaded again, and another one signs in', async () => {
      await refusedAnOffer();
      fake.user = null;
      const { host } = await openApp('/signup?withoutOffer=true', auth.sendCode);
      await signIn(host, 'u-b');
      await forAnybody(host);
    });

    it('the same one signs in again: it stays refused, with the plan and the seats', async () => {
      await refusedAnOffer();
      fake.user = null;
      const { host } = await openApp('/signup?withoutOffer=true', auth.sendCode);
      await signIn(host, 'u-a');
      await until(host, words.offerGone);
      expect(fake.asked.at(-1)).toEqual(['u-a', { planKey: 'pro', seats: 3, withoutOffer: true }]);
    });
  });

  it('/signup: a visitor who is signed out reads no address', async () => {
    const { host } = await openApp('/signup', auth.sendCode);
    expect(host.textContent).not.toMatch(/Signed in as|@/);
    expect(signOuts(host)).toEqual([]);
  });

  it('/signup: a session that ended takes the address with it', async () => {
    fake.user = 'u-a';
    const { host } = await openApp('/signup', words.workspaceName);
    await type(host, 'workspace-name', 'Acme Ltd');
    fake.user = null;
    await click(host, words.continueToPayment);
    expect(host.textContent).toContain(words.signedOut);
    expect(host.textContent).not.toMatch(/Signed in as|@/);
  });

  it('/signup: another tab signed another one in: it is the new address', async () => {
    fake.user = 'u-a';
    const { host } = await openApp('/signup', words.workspaceName);
    fake.user = 'u-b';
    await lookAgain();
    expect(host.textContent).toContain(signedInAs('u-b'));
    expect(host.textContent).not.toContain(addressOf('u-a'));
  });
});

describe('beside the other tabs of the platform address (TUI01B-DESIGN.md, section 5)', () => {
  let tabs: ReturnType<typeof otherTab>;
  beforeEach(() => {
    tabs = otherTab();
  });

  /** Another tab tells who is signed in now (`null`: a sign-out); nobody looks at this tab again. */
  async function tell(message: string | null | undefined) {
    await act(async () => {
      tabs.tell(message);
      // What is told within 50 ms is one question to the server.
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    await settle();
  }
  const field = (host: HTMLElement, id: string) =>
    host.querySelector<HTMLInputElement>(`#${id}`)?.value;
  const KEPT = 'signup.asked';

  /** The form of `u-a`, with an offer kept from the link and a name typed. */
  async function formOfA() {
    fake.user = 'u-a';
    window.sessionStorage.setItem(KEPT, JSON.stringify({ offer: 'spring', user: 'u-a' }));
    const { host } = await openApp('/signup', words.workspaceName);
    await type(host, 'workspace-name', 'Acme Ltd');
    expect(host.textContent).toContain(signedInAs('u-a'));
    expect(field(host, 'offer')).toBe('spring');
    return host;
  }

  it.each([
    ['in a window beside it', 'visible'],
    ['in a tab nobody looks at', 'hidden'],
  ])(
    '/signup %s: a sign-out in another tab leaves nothing of the form, as the button here',
    async (_name, state) => {
      const host = await formOfA();
      const seen = vi.spyOn(document, 'visibilityState', 'get');
      seen.mockReturnValue(state as DocumentVisibilityState);
      // The message alone is not believed: the session is still there.
      await tell(null);
      expect(field(host, 'workspace-name')).toBe('Acme Ltd');
      expect(host.textContent).toContain(signedInAs('u-a'));
      fake.user = null;
      await tell(null);
      expect(host.textContent).not.toMatch(/Signed in as|@|Acme|spring/);
      expect(host.querySelector('#workspace-name')).toBeNull();
      expect(host.querySelector('#email')).not.toBeNull();
      expect(window.sessionStorage.getItem(KEPT)).toBeNull();
      // Also not for the same user: the form is a new one.
      seen.mockRestore();
      await signIn(host, 'u-a');
      expect(field(host, 'workspace-name')).toBe('');
      expect(host.querySelector('#offer')).toBeNull();
    },
  );

  it('/signup: a session that only ended is no sign-out: what is told of somebody changes nothing', async () => {
    const host = await formOfA();
    fake.user = null;
    await tell('u-b');
    await tell(undefined);
    expect(field(host, 'workspace-name')).toBe('Acme Ltd');
    expect(window.sessionStorage.getItem(KEPT)).not.toBeNull();
    expect(host.querySelector('#email')).toBeNull();
  });

  it('/signup: no answer about the session takes nothing away', async () => {
    const host = await formOfA();
    const answer = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
      url === '/api/auth/get-session' ? new Response('', { status: 503 }) : answer(url, init),
    );
    await tell(null);
    expect(field(host, 'workspace-name')).toBe('Acme Ltd');
    expect(host.textContent).toContain(signedInAs('u-a'));
    expect(window.sessionStorage.getItem(KEPT)).not.toBeNull();
  });

  it('/signup: another tab tells of somebody else: it is the new address and an empty form', async () => {
    const host = await formOfA();
    fake.user = 'u-b';
    await tell('u-b');
    expect(host.textContent).toContain(signedInAs('u-b'));
    expect(host.textContent).not.toMatch(/u-a@|Acme|spring/);
    expect(field(host, 'workspace-name')).toBe('');
    expect(host.textContent).toContain(words.userChanged);
    expect(window.sessionStorage.getItem(KEPT)).toBeNull();
  });

  it('/signup: the sign-in step, where somebody may be typing, is not taken away by what another tab tells', async () => {
    const host = await formOfA();
    // The session ended, and the press says so: the page asks to sign in.
    fake.user = null;
    await click(host, words.verify);
    expect(host.textContent).toContain(words.signedOut);
    await type(host, 'email', addressOf('u-b'));
    fake.user = 'u-b';
    await tell('u-b');
    await tell(null);
    expect(field(host, 'email')).toBe(addressOf('u-b'));
    expect(host.querySelector('#workspace-name')).toBeNull();
    // Looked at again, it is the form of the one signed in now, and empty.
    await lookAgain();
    expect(host.textContent).toContain(signedInAs('u-b'));
    expect(field(host, 'workspace-name')).toBe('');
  });

  it('/signup/done: a sign-out in another tab takes the payment page and the address of the one before away', async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(DONE, words.trialRefused);
    await until(host, signedInAs('u-a'));
    fake.user = null;
    await tell(null);
    await until(host, words.signInToGoOn);
    expect(buttonOf(host, words.continueToPayment)).toBeUndefined();
    expect(host.textContent).not.toMatch(/Signed in as|@/);
  });

  it('/signup/done: another tab tells of somebody else: neither the payment page nor the address of the one before stay', async () => {
    fake.user = 'u-a';
    fake.status['u-a'] = refusedTrial;
    const { host } = await openApp(DONE, words.trialRefused);
    await until(host, signedInAs('u-a'));
    fake.user = 'u-b';
    await tell('u-b');
    await until(host, words.notYours);
    await until(host, signedInAs('u-b'));
    expect(buttonOf(host, words.continueToPayment)).toBeUndefined();
    expect(host.textContent).not.toContain(addressOf('u-a'));
  });
});

it('from "not yours" the one who signed up signs in on the page and goes on, with nothing of anybody else\'s', async () => {
  fake.user = 'u-b';
  fake.status['u-a'] = {
    status: 'provisioned',
    host: 'acme.ws.localhost',
    handoffUrl: 'https://acme.ws.localhost/api/handoff/redeem?token=once',
  };
  const { host } = await openApp(DONE, words.notYours);
  expect(host.innerHTML).not.toContain('acme');
  await click(host, auth.signOut);
  await until(host, words.signInToGoOn);
  expect(window.location.pathname).toBe('/signup/done');
  expect(fake.auth.map(({ url }) => url)).toEqual(['/api/auth/sign-out']);
  expect(assign).not.toHaveBeenCalled();
  await signIn(host, 'u-a');
  await vi.waitFor(() => expect(assign).toHaveBeenCalled());
  await settle();
  expect(assign.mock.calls.map(([url]) => new URL(url).host)).toEqual([
    `acme.ws.localhost${window.location.port ? `:${window.location.port}` : ''}`,
  ]);
});

describe('a sign-out the server has not confirmed', () => {
  /** The next sign-outs are answered with these statuses, `null` for no answer; then it works. */
  function answers(...given: (number | null)[]) {
    const before = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url !== '/api/auth/sign-out' || given.length === 0) return before(url, init);
      const status = given.shift();
      if (typeof status !== 'number') throw new TypeError('Failed to fetch');
      return new Response('{}', { status });
    });
  }

  it.each([
    ['refuses it (429)', 429, 'refused'],
    ['refuses it (503)', 503, 'refused'],
    ['does not answer', null, 'unknown'],
  ] as const)(
    'the server %s: the page says so and asks again at the button',
    async (_, status, key) => {
      fake.user = 'u-a';
      answers(status, status);
      const { host, router } = await openApp('/signup', words.workspaceName);
      window.sessionStorage.setItem('signup.asked', '{"user":"u-a"}');
      const seen = watch(host, auth.sendCode);
      await click(host, auth.signOut);
      expect(host.textContent).toContain(auth.left.title[key]);
      expect(host.textContent).toContain(auth.left.text[key]);
      expect(host.textContent).not.toContain(addressOf('u-a'));
      expect(document.activeElement).toBe(buttonOf(host, auth.left.again));
      expect(window.sessionStorage.getItem('signup.asked')).toBeNull();
      await click(host, auth.left.again);
      expect(host.textContent).toContain(auth.left.title[key]);
      // Nothing that reads as signed out was on the page while the session lasted.
      expect(seen()).toBe(false);
      expect(fake.user).toBe('u-a');
      await click(host, auth.left.again);
      await until(host, auth.sendCode);
      expect(fake.user).toBeNull();
      expect(host.textContent).not.toContain(auth.left.again);
      // The signup has a sign-in of its own.
      expect(router.state.location.pathname).toBe('/signup');
    },
  );

  it('asks again by itself', async () => {
    fake.user = 'u-a';
    answers(503);
    const { host } = await openApp('/signup', words.workspaceName);
    await click(host, auth.signOut);
    expect(host.textContent).toContain(auth.left.title.refused);
    await until(host, auth.sendCode);
    expect(fake.user).toBeNull();
  });

  it('without a connection: says that it happens when it is back, and does it then', async () => {
    fake.user = 'u-a';
    answers(null);
    const { host, router } = await openApp('/', 'Workspace of u-a');
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await click(host, auth.signOut);
    expect(host.textContent).toContain(auth.left.text.offline);
    expect(host.textContent).not.toContain('Workspace of u-a');
    online.mockReturnValue(true);
    // Back and forward under the cover read nothing of the person again.
    const { queryClient } = await import('../src/api.ts');
    await act(async () => void router.navigate({ to: '/signup' }));
    await settle();
    await act(async () => void router.navigate({ to: '/' }));
    await settle();
    const read = queryClient
      .getQueryCache()
      .getAll()
      .filter((q) => q.state.data !== undefined);
    expect(read.filter((q) => q.queryKey[0] !== 'branding')).toEqual([]);
    await act(async () => window.dispatchEvent(new Event('online')));
    await until(host, auth.sendCode);
    expect(router.state.location.pathname).toBe('/login');
    expect(fake.user).toBeNull();
  });
});

describe('/signup: the session ended in another tab, with the form open', () => {
  it('the address goes, what was typed stays, and both are there for the same one again', async () => {
    fake.user = 'u-a';
    const { host } = await openApp('/signup?offer=spring-2027', words.workspaceName);
    await type(host, 'workspace-name', 'Acme Ltd');
    fake.user = null;
    await lookAgain();
    expect(host.textContent).not.toContain(addressOf('u-a'));
    fake.user = 'u-a';
    await lookAgain();
    expect(host.textContent).toContain(signedInAs('u-a'));
    expect(host.querySelector<HTMLInputElement>('#workspace-name')?.value).toBe('Acme Ltd');
  });
});

describe('/signup: the session ended in another tab', () => {
  const cardTrial = {
    signupId: 's1',
    checkoutUrl: PAY_A,
    trial: { days: 14, cardRequired: true },
    verify: false,
  };
  const codeTrial = { signupId: 's1', trial: { days: 14, cardRequired: false }, verify: true };

  it.each([
    ['the terms', cardTrial, words.termsCard, words.continueToPayment],
    ['the code', codeTrial, words.codeMailed, words.startTrial],
  ])('%s: no address and no button of the one before stays', async (_, start, shown, button) => {
    fake.user = 'u-a';
    fake.start['u-a'] = start;
    const { host } = await openApp('/signup?offer=spring-2027', words.workspaceName);
    await type(host, 'workspace-name', 'Acme Ltd');
    await click(host, words.verify);
    await until(host, shown);
    expect(host.textContent).toContain(signedInAs('u-a'));
    fake.user = null;
    await lookAgain();
    expect(host.textContent).not.toContain(addressOf('u-a'));
    expect(buttonOf(host, button)).toBeUndefined();
    expect(host.textContent).toContain(words.signedOut);
    // Looked at again, it stays as it is, and what is typed there too.
    await type(host, 'email', 'somebody@mail.test');
    await lookAgain();
    expect(host.querySelector<HTMLInputElement>('#email')?.value).toBe('somebody@mail.test');
    // Another one gets a form of their own.
    await signIn(host, 'u-b');
    await until(host, signedInAs('u-b'));
    expect(host.querySelector<HTMLInputElement>('#workspace-name')?.value).toBe('');
    expect(buttonOf(host, button)).toBeUndefined();
    expect(assign).not.toHaveBeenCalled();
  });

  it('the one before signs in again and is where they were', async () => {
    fake.user = 'u-a';
    fake.start['u-a'] = codeTrial;
    const { host } = await openApp('/signup?offer=spring-2027', words.workspaceName);
    await type(host, 'workspace-name', 'Acme Ltd');
    await click(host, words.verify);
    await until(host, words.codeMailed);
    fake.user = null;
    await lookAgain();
    expect(host.textContent).not.toContain(addressOf('u-a'));
    await signIn(host, 'u-a');
    await until(host, signedInAs('u-a'));
    expect(host.textContent).toContain(words.codeMailed);
  });

  it('no answer about the session changes nothing', async () => {
    fake.user = 'u-a';
    fake.start['u-a'] = codeTrial;
    const { host } = await openApp('/signup?offer=spring-2027', words.workspaceName);
    await type(host, 'workspace-name', 'Acme Ltd');
    await click(host, words.verify);
    await until(host, words.codeMailed);
    const before = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
      url === '/api/auth/get-session' ? new Response('', { status: 503 }) : before(url, init),
    );
    await lookAgain();
    expect(host.textContent).toContain(signedInAs('u-a'));
  });
});
