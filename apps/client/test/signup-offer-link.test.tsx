// Signup with an offer through the app itself (TUI08S14): the real router of `src/router.tsx` on
// the app host and the real API client, with only oRPC's link faked under it. An offer code of the
// address reaches the server as it is written, and the code of a trial without a card sends one
// request, whose answer alone leads on. Each test loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Interceptor = (options: { next: () => Promise<unknown> }) => Promise<unknown>;

const fake = vi.hoisted(() => ({
  /** Every request the client sent over the link. */
  sent: [] as { path: string; input: unknown }[],
  /** Holds the answer of `signup.verify` until the test gives it. */
  verify: Promise.resolve() as Promise<unknown>,
  /** Whether the server knows a session, as the API and the sign-in library answer it. */
  session: true,
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    constructor(private options: { interceptors: Interceptor[] }) {}
    /** Through the client's own interceptors, which tell the app about a refusal. */
    call(path: readonly string[], input: unknown) {
      return this.options.interceptors.reduce<() => Promise<unknown>>(
        (next, interceptor) => () => interceptor({ next }),
        () => this.answer(path, input),
      )();
    }
    async answer(path: readonly string[], input: unknown) {
      const name = path.join('.');
      fake.sent.push({ path: name, input });
      if (!fake.session) throw Object.assign(new Error('no'), { code: 'UNAUTHENTICATED' });
      switch (name) {
        case 'signup.terms': {
          const { offer, seats } = input as { offer?: string; seats: number };
          return {
            plan: { key: 'pro', name: 'Pro', description: {} },
            offer: offer
              ? {
                  id: 'o1',
                  days: 14,
                  cardRequired: false,
                  featuresOff: [],
                  limits: { seats: null, records: null },
                }
              : null,
            price: { amount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' },
            seats,
            total: 900 * seats,
            after: offer ? { kind: 'read_only' } : null,
          };
        }
        case 'signup.start':
          return { signupId: 's1', trial: { days: 14, cardRequired: false }, verify: true };
        case 'signup.verify':
          await fake.verify;
          return { ok: true };
        case 'signup.status':
          return { status: 'trial', host: null, handoffUrl: null };
        default:
          throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
      }
    }
  },
}));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => true,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  billing: { signup: Record<string, string> };
  auth: Record<string, string>;
};
const words = en.billing.signup;

beforeAll(async () => {
  // The first import of the app and of its signup chunk compiles them, which takes most of a test's
  // time limit when nothing is cached (as in page-data-settings.test.tsx).
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'production');
  await import('react-dom/client');
  await import('../src/router.tsx');
  await import('../src/views/track-pages.ts');
  vi.unstubAllGlobals();
}, 30_000);

let mounted: { root: Root; host: HTMLElement } | null = null;

beforeEach(() => {
  vi.resetModules();
  window.sessionStorage.clear();
  fake.sent = [];
  fake.verify = Promise.resolve();
  fake.session = true;
  // The session checks (one reads the user) and whatever else asks outside the API client.
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/auth/sign-in/email-otp') fake.session = true;
    if (!fake.session && url === '/api/rpc/tenants/mine') return new Response('', { status: 401 });
    if (!fake.session && url === '/api/auth/get-session') return new Response('null');
    return new Response('{"json":{},"user":{"id":"u-a"}}', { status: 200 });
  });
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'production');
});

afterEach(async () => {
  if (mounted) {
    act(() => mounted?.root.unmount());
    mounted.host.remove();
    mounted = null;
  }
  vi.unstubAllGlobals();
});

async function settle() {
  for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function mountApp(path: string, first = '#workspace-name') {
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
  await vi.waitFor(async () => {
    await settle();
    expect(host.querySelector(first)).not.toBeNull();
  });
  return host;
}

async function type(host: HTMLElement, id: string, value: string) {
  const field = host.querySelector<HTMLInputElement>(`#${id}`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(field, value);
    field?.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function click(host: HTMLElement, name: string | undefined) {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}"`);
  await act(async () => found.click());
  await settle();
}

const sent = (path: string) => fake.sent.filter((s) => s.path === path).map((s) => s.input);

async function toCodeStep(host: HTMLElement) {
  await type(host, 'workspace-name', 'Acme Ltd');
  // With an offer in the form it is not yet known whether anything is paid.
  await click(host, host.querySelector('#offer') ? words.verify : words.continueToPayment);
}

describe('signup through the app', () => {
  for (const offer of ['true', 'false', 'null', '1e10', '12345678901234567890', '007', '1.50']) {
    it(`sends the offer "${offer}" of the address as it is written`, async () => {
      const host = await mountApp(`/signup?offer=${offer}&plan=pro&seats=2`);
      expect(host.querySelector<HTMLInputElement>('#offer')?.value).toBe(offer);
      // The router writes the address again: the code in it stays the visitor's.
      expect(new URLSearchParams(window.location.search).get('offer')).toBe(offer);
      await toCodeStep(host);
      expect(sent('signup.start')).toEqual([
        {
          workspaceName: 'Acme Ltd',
          subdomain: 'acme-ltd',
          seats: 2,
          offer,
          planKey: 'pro',
          seen: {
            offerId: 'o1',
            days: 14,
            amount: 900,
            currency: 'eur',
            interval: 'month',
            tax: 'exclusive',
          },
        },
      ]);
    });
  }

  it('drops what the address may not name', async () => {
    const host = await mountApp(`/signup?offer=${'x'.repeat(41)}&plan=a%20b&seats=0`);
    expect(host.querySelector('#offer')).toBeNull();
    await toCodeStep(host);
    expect(sent('signup.start')).toEqual([
      {
        workspaceName: 'Acme Ltd',
        subdomain: 'acme-ltd',
        seats: 1,
        seen: {
          offerId: null,
          days: null,
          amount: 900,
          currency: 'eur',
          interval: 'month',
          tax: 'exclusive',
        },
      },
    ]);
  });

  it('sends one request for the code and leads on only after its answer', async () => {
    let answer: (value: unknown) => void = () => {};
    fake.verify = new Promise((resolve) => {
      answer = resolve;
    });
    const host = await mountApp('/signup?offer=spring');
    await toCodeStep(host);
    await type(host, 'trial-code', '123 456');
    await click(host, words.startTrial);
    // A second press while the answer is awaited sends nothing.
    await click(host, words.startTrial);
    expect(sent('signup.verify')).toEqual([{ signupId: 's1', code: '123456' }]);
    expect(window.location.pathname).toBe('/signup');
    expect(host.textContent).not.toContain(words.settingUp);
    // Once, when the form opened, and not about this signup.
    const asked = sent('signup.status');
    expect(asked).toHaveLength(1);
    expect(asked).not.toContainEqual({ signupId: 's1' });
    answer(undefined);
    await vi.waitFor(async () => {
      await settle();
      expect(host.textContent).toContain(words.settingUp);
    });
    expect(window.location.pathname).toBe('/signup/done');
    expect(sent('signup.verify')).toHaveLength(1);
    expect(sent('signup.status')[1]).toEqual({ signupId: 's1' });
  });
});

const auth = en.auth;
async function signIn(host: HTMLElement) {
  await type(host, 'email', 'a@b.test');
  await click(host, auth.sendCode);
  await type(host, 'code', '123456');
  await click(host, words.verify);
}

describe('signing in on the signup pages, through the app', () => {
  const kept = JSON.stringify({ offer: 'spring', seats: 4, user: 'u-a' });

  it('the offer is back for the one whose session ended at the payment page', async () => {
    window.sessionStorage.setItem('signup.asked', kept);
    fake.session = false;
    const host = await mountApp('/signup?cancelled=1', '#email');
    await signIn(host);
    expect(host.querySelector<HTMLInputElement>('#offer')?.value).toBe('spring');
    expect(host.querySelector<HTMLInputElement>('#seats')?.value).toBe('4');
  });

  it('who paid and comes back without a session stays at the signup and goes on', async () => {
    fake.session = false;
    const host = await mountApp('/signup/done?signupId=s1', '#email');
    await act(async () => new Promise((r) => setTimeout(r, 1200)));
    expect(window.location.pathname).toBe('/signup/done');
    expect(host.textContent).toContain(words.signInToGoOn);
    // No loop of questions that nobody signed in could answer.
    expect(sent('signup.status')).toHaveLength(1);
    await signIn(host);
    expect(host.textContent).toContain(words.settingUp);
    // The session ends while the page waits.
    fake.session = false;
    await act(async () => new Promise((r) => setTimeout(r, 700)));
    await settle();
    expect(window.location.pathname).toBe('/signup/done');
    expect(host.textContent).toContain(words.signInToGoOn);
    const asked = sent('signup.status').length;
    await act(async () => new Promise((r) => setTimeout(r, 1200)));
    expect(sent('signup.status')).toHaveLength(asked);
    // Signed in again in another tab: this one goes on when it is looked at again.
    fake.session = true;
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    await settle();
    expect(host.querySelector('#email')).toBeNull();
    expect(host.textContent).toContain(words.settingUp);
  });

  it('a session that ended at the code step leads back to the same code step', async () => {
    const host = await mountApp('/signup?offer=spring');
    await toCodeStep(host);
    fake.session = false;
    await type(host, 'trial-code', '123456');
    await click(host, words.startTrial);
    expect(window.location.pathname).toBe('/signup');
    // The refusal takes nothing from the one who has not left.
    expect(window.sessionStorage.getItem('signup.asked')).toContain('spring');
    await signIn(host);
    expect(host.querySelector('#trial-code')).not.toBeNull();
    expect(sent('signup.start')).toHaveLength(1);
  });

  it('every other page still leads to /login', async () => {
    const host = await mountApp('/signup');
    fake.session = false;
    const { router } = await import('../src/router.tsx');
    await act(async () => router.navigate({ to: '/' }));
    await vi.waitFor(async () => {
      await settle();
      expect(window.location.pathname).toBe('/login');
    });
    expect(host.querySelector('#email')).not.toBeNull();
  });
});

describe('the search of every other address', () => {
  // What the routes of the app read, and what a page may keep there: the router's own JSON values.
  const SEARCHES: Record<string, unknown>[] = [
    {},
    { cancelled: true },
    { signupId: '0191d0f2-7c1e-7c3a-9a44-1f2e3d4c5b6a' },
    { checkout: 'done' },
    { id: '12345678901234567890' },
    { id: '1e10', plan: 'pro', seats: 2 },
    { view: 'true', page: 3, open: false, none: null, gone: undefined },
    { filter: { and: [{ field: 'name', op: 'eq', value: 'a&b=c d+é' }] }, sort: ['-at', 'name'] },
    { empty: '', text: '{not json', quoted: '"x"' },
  ];

  it('is written and read as the router itself does it', async () => {
    const { defaultParseSearch, defaultStringifySearch } = await import('@tanstack/react-router');
    const { router } = await import('../src/router.tsx');
    const { parseSearch, stringifySearch } = router.options;
    for (const search of SEARCHES) {
      const written = defaultStringifySearch(search);
      expect(stringifySearch?.(search)).toBe(written);
      expect(parseSearch?.(written)).toEqual(defaultParseSearch(written));
      // Beside an offer too: only `offer` itself is plain text.
      const beside = stringifySearch?.({ ...search, offer: '1.50' }) ?? '';
      expect(parseSearch?.(beside)).toEqual({ ...defaultParseSearch(written), offer: '1.50' });
      expect(new URLSearchParams(beside).get('offer')).toBe('1.50');
    }
    for (const typed of ['?a=1&a=2&b=%5B1%5D', '?x=007&y=1.50', 'q=a+b', '?=1&z']) {
      expect(parseSearch?.(typed)).toEqual(defaultParseSearch(typed));
    }
  });
});
