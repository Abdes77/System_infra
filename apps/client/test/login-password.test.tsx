// The password: the view of the sign-in form with one, `/login/password` that sets one, and the
// ways between them. The real client router of `src/router.tsx` is rendered; the API client is a
// fake, the sign-in routes are a fake `fetch`, the kind of the host is a flag. Each case loads the
// app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({ app: false }));
const refusal = (code: string) => Object.assign(new Error(code), { code });

vi.mock('@orpc/client', () => ({
  createORPCClient: () =>
    new Proxy(
      {},
      {
        get: (_, group) =>
          group === 'then'
            ? undefined
            : new Proxy(
                {},
                {
                  get: (_, name) => async () => {
                    if (group === 'branding' && name === 'get') {
                      return { name: 'Acme', logoUrl: null };
                    }
                    throw refusal('UNAUTHENTICATED');
                  },
                },
              ),
      },
    ),
}));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.app,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const t = en.auth;
const PAGE = '/login/password';
const SIGN_IN = '/api/auth/sign-in/email';
const ASK = '/api/auth/email-otp/request-password-reset';
const RESET = '/api/auth/email-otp/reset-password';
const PASSWORD = 'correct horse battery staple';
const PLATFORM = 'https://app.example.test';
const WORKSPACE = { tenantId: 't1', host: 'globex.ws.localhost', name: 'Globex' };

const options = {
  methods: ['email-code', 'password'],
  workspaceMethods: null as string[] | null,
  secondFactor: 'optional',
  remember: false,
  authenticator: true,
  platformUrl: PLATFORM,
  platformDomain: 'app.example.test',
  workspace: WORKSPACE as typeof WORKSPACE | null,
  session: 'none',
  sso: [],
};

interface Asked {
  path: string;
  body: unknown;
  headers: Headers;
}
let asked: Asked[] = [];
let answers: Record<string, () => Response | Error> = {};
const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status });
const offers = (more: Partial<typeof options>) => json(200, { ...options, ...more });

async function fetchFake(input: unknown, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input), 'http://localhost');
  if (url.pathname.startsWith('/api/auth/')) {
    asked.push({
      path: url.pathname,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      headers: new Headers(init?.headers),
    });
  }
  const answer = (answers[url.pathname] ?? json(200, {}))();
  if (answer instanceof Error) throw answer;
  return answer;
}

let mounted: { root: Root; host: HTMLElement; destroy: () => void } | null = null;

async function settle(): Promise<void> {
  for (let k = 0; k < 12; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function open(path: string, state: Record<string, unknown> = {}) {
  // As an entry the router made: it drops the state of any other.
  window.history.replaceState(
    { __TSR_index: 0, __TSR_key: 'first', key: 'first', ...state },
    '',
    path,
  );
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
  mounted = { root, host, destroy: router.history.destroy };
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
  await settle();
  const field = (id: string) => host.querySelector<HTMLInputElement>(`#${id}`);
  const button = (text: string) =>
    [...host.querySelectorAll<HTMLElement>('button, a')].find((b) => b.textContent === text);
  return {
    host,
    router,
    queryClient,
    field,
    button,
    text: () => host.textContent ?? '',
    alerts: () => [...host.querySelectorAll('[role="alert"]')].map((a) => a.textContent),
    async type(id: string, value: string) {
      const input = field(id);
      if (!input) throw new Error(`no #${id} in: ${host.textContent}`);
      await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    },
    async submit() {
      await act(async () => {
        host
          .querySelector('form')
          ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await settle();
    },
    async press(text: string) {
      const found = button(text);
      if (!found) throw new Error(`no button "${text}" in: ${host.textContent}`);
      await act(async () => found.click());
      await settle();
    },
    path: () => router.state.location.pathname,
  };
}
type Page = Awaited<ReturnType<typeof open>>;

/** Sends the code and types one with a new password. */
async function toSecondView(page: Page, email = 'a@b.c', password = PASSWORD) {
  await page.type('email', email);
  await page.submit();
  await page.type('code', ' 482 915 ');
  await page.type('new-password', password);
}

async function unmount(): Promise<void> {
  if (!mounted) return;
  const { root, host, destroy } = mounted;
  await act(async () => root.unmount());
  destroy();
  host.remove();
  mounted = null;
  // A chunk still loading would meet the next app's `api.ts` after `vi.resetModules`.
  await vi.dynamicImportSettled();
}

const globals = () => {
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal('fetch', vi.fn(fetchFake));
};

beforeAll(async () => {
  globals();
  await import('../src/router.tsx');
  await import('../src/views/login.tsx');
  await import('../src/views/login-password.tsx');
  await import('../src/views/login-second-factor.tsx');
}, 30_000);

beforeEach(() => {
  vi.resetModules();
  globals();
  localStorage.clear();
  sessionStorage.clear();
  fake.app = false;
  asked = [];
  answers = {
    '/api/signin/options': offers({}),
    [SIGN_IN]: json(200, { token: 'raw-session-token' }),
  };
});

afterEach(async () => {
  await unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

/** Nowhere but in its field: not in an address, a store, the history entry, a cache or the markup. */
async function expectKeptNowhere(page: Page, secret: string): Promise<void> {
  const held = [
    window.location.href,
    JSON.stringify(window.history.state),
    JSON.stringify(localStorage),
    JSON.stringify(sessionStorage),
    JSON.stringify(
      page.queryClient
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state.data]),
    ),
    String(page.queryClient.getMutationCache().getAll().length),
    document.body.innerHTML,
  ].join('\n');
  expect(held).not.toContain(secret);
}

describe('the view of the form with a password', () => {
  it('is offered where passwords are accepted, and the view used last is kept', async () => {
    const page = await open('/login');
    await page.type('email', 'a@b.c');
    await page.press(t.usePassword);
    expect(page.field('email')?.getAttribute('autocomplete')).toBe('username');
    expect(page.field('password')?.getAttribute('autocomplete')).toBe('current-password');
    expect(page.field('password')?.type).toBe('password');
    await page.press(t.showPassword);
    expect(page.field('password')?.type).toBe('text');
    await page.press(t.hidePassword);
    expect(page.field('password')?.type).toBe('password');
    expect(JSON.parse(localStorage.getItem('erp.signin') ?? '')).toEqual({
      remember: false,
      method: 'password',
    });
    await unmount();
    vi.resetModules();
    const again = await open('/login');
    expect(again.field('password')).not.toBeNull();
    await again.press(t.useCode);
    expect(again.field('password')).toBeNull();
    expect(again.button(t.sendCode)).toBeDefined();
  });

  it('is not offered where they are not', async () => {
    localStorage.setItem('erp.signin', '{"remember":false,"method":"password"}');
    answers['/api/signin/options'] = offers({ methods: ['email-code'] });
    const page = await open('/login');
    expect(page.field('password')).toBeNull();
    expect(page.button(t.usePassword)).toBeUndefined();
  });

  it('signs in with address and password, "Stay signed in" as a header and no callbackURL', async () => {
    answers['/api/signin/options'] = offers({ remember: true });
    answers[SIGN_IN] = json(200, { twoFactorRedirect: true });
    const page = await open('/login?next=%2Fp%2F7');
    await page.press(t.usePassword);
    await act(async () => page.host.querySelector<HTMLElement>('#stay-signed-in')?.click());
    await page.type('email', ' a@b.c ');
    await page.type('password', PASSWORD);
    await page.submit();
    expect(asked.map((a) => [a.path, a.body])).toEqual([
      [SIGN_IN, { email: 'a@b.c', password: PASSWORD }],
    ]);
    expect(asked[0]?.headers.get('x-erp-remember')).toBe('1');
    expect(page.path()).toBe('/login/second-factor');
    await expectKeptNowhere(page, PASSWORD);
  });

  it.each([
    ['401', json(401, { code: 'INVALID_EMAIL_OR_PASSWORD' }), t.passwordRefused],
    ['429', json(429, {}), t.refusal.wait],
    ['the network rule', json(403, { code: 'NETWORK_NOT_ALLOWED' }), t.refusal.network],
    ['company sign-on', json(403, { code: 'sso_required' }), t.refusal.sso],
    ['404', json(404, {}), t.refusal.method],
    ['500', json(500, {}), t.refusal.lost],
    ['no answer', () => new TypeError('Failed to fetch'), t.refusal.lost],
  ])('a refusal of %s has its text and leaves what was typed', async (_, answer, text) => {
    answers[SIGN_IN] = answer;
    const page = await open('/login');
    await page.press(t.usePassword);
    await page.type('email', 'a@b.c');
    await page.type('password', PASSWORD);
    await page.submit();
    expect(page.alerts()).toEqual([text]);
    expect(page.field('password')?.value).toBe(PASSWORD);
    expect(page.path()).toBe('/login');
    await expectKeptNowhere(page, PASSWORD);
  });

  it('"Forgotten" leads to the page with the search of `/login`, the address filled in', async () => {
    const page = await open('/login?next=%2Fp%2F7');
    await page.press(t.usePassword);
    await page.type('email', 'a@b.c');
    await page.press(t.forgotten);
    expect(page.path()).toBe(PAGE);
    expect(page.router.state.location.search).toMatchObject({ next: '/p/7' });
    expect(page.field('email')?.value).toBe('a@b.c');
    expect(window.location.href).not.toContain('a%40b.c');
  });
});

describe('setting a password', () => {
  it('asks for a code, sets it and leads to `/login` with the address filled in', async () => {
    const page = await open(`${PAGE}?next=%2Fp%2F7`, { signinNext: '/p/9' });
    await page.type('email', 'a@b.c');
    await page.submit();
    expect(page.text()).toContain(t.reset.codeSent.replace('{{email}}', 'a@b.c'));
    expect(page.text()).toContain(t.reset.rules);
    expect(page.text()).toContain(t.reset.signsOut);
    expect(page.field('code')?.getAttribute('autocomplete')).toBe('one-time-code');
    expect(page.field('new-password')?.getAttribute('autocomplete')).toBe('new-password');
    expect(document.activeElement).toBe(page.field('code'));
    await page.type('code', ' 482 915 ');
    await page.type('new-password', PASSWORD);
    await expectKeptNowhere(page, PASSWORD);
    await page.submit();
    expect(asked.map((a) => [a.path, a.body])).toEqual([
      [ASK, { email: 'a@b.c' }],
      [RESET, { email: 'a@b.c', otp: '482915', password: PASSWORD }],
    ]);
    expect(page.path()).toBe('/login');
    expect(page.host.querySelector('[role="status"]')?.textContent).toBe(t.reset.done);
    expect(page.field('email')?.value).toBe('a@b.c');
    expect(page.field('password')?.value).toBe('');
    expect(window.location.search).not.toContain('b.c');
    expect(window.history.state).toMatchObject({ signinNext: '/p/9' });
    await expectKeptNowhere(page, PASSWORD);

    // Back and forward bring neither the password nor the code back.
    await act(async () => page.router.history.back());
    await settle();
    await act(async () => page.router.history.forward());
    await settle();
    expect(page.field('password')?.value ?? '').toBe('');
    await expectKeptNowhere(page, PASSWORD);
    await expectKeptNowhere(page, '482915');
  });

  it('back and forward from the second view do not bring the password back', async () => {
    const page = await open('/login');
    await page.press(t.usePassword);
    await page.press(t.forgotten);
    await toSecondView(page);
    await act(async () => page.router.history.back());
    await settle();
    expect(page.path()).toBe('/login');
    await act(async () => page.router.history.forward());
    await settle();
    expect(page.path()).toBe(PAGE);
    expect(page.field('new-password')).toBeNull();
    await expectKeptNowhere(page, PASSWORD);
  });

  it('forgets code and password when the browser leaves the page', async () => {
    const page = await open(PAGE);
    await toSecondView(page);
    await act(async () => window.dispatchEvent(new Event('pagehide')));
    expect([page.field('code')?.value, page.field('new-password')?.value]).toEqual(['', '']);
  });

  it('a known and an unknown address get the same view, text and requests', async () => {
    const seen: unknown[] = [];
    for (const [email, answer] of [
      ['known@b.c', json(200, { success: true })],
      ['nobody@b.c', json(400, { code: 'USER_NOT_FOUND' })],
    ] as const) {
      answers[ASK] = answer;
      asked = [];
      const page = await open(PAGE);
      await page.type('email', email);
      await page.submit();
      seen.push({
        html: page.host.textContent?.replaceAll(email, '<address>'),
        requests: asked.map((a) => [a.path, JSON.stringify(a.body).replace(email, '')]),
      });
      await unmount();
      vi.resetModules();
    }
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[0]).toMatchObject({ requests: [[ASK, '{"email":""}']] });
  });

  it.each([
    ['429', json(429, {}), t.refusal.wait],
    ['no answer', () => new TypeError('Failed to fetch'), t.refusal.lost],
    ['500', json(500, {}), t.refusal.lost],
    ['404', json(404, {}), t.refusal.method],
  ])('a code request answered %s stays at the address', async (_, answer, text) => {
    answers[ASK] = answer;
    const page = await open(PAGE);
    await page.type('email', 'a@b.c');
    await page.submit();
    expect(page.alerts()).toEqual([text]);
    expect(page.field('code')).toBeNull();
    expect(page.field('email')?.value).toBe('a@b.c');
  });

  it.each([
    ['short', 'x'.repeat(11), t.reset.tooShort],
    ['long', 'x'.repeat(129), t.reset.tooLong],
    ['the address', 'Someone@Example.test', t.reset.isAddress],
    ['the part before the @', ' SOMEONE-long ', t.reset.isAddress],
  ])(
    'a password that is %s is refused in the page, without a request',
    async (kind, value, text) => {
      const email = kind === 'the address' ? 'someone@example.test' : 'someone-long@example.test';
      const page = await open(PAGE);
      await toSecondView(page, email, value);
      asked = [];
      await page.submit();
      expect(page.alerts()).toEqual([text]);
      expect(document.activeElement).toBe(page.field('new-password'));
      expect(page.field('new-password')?.getAttribute('aria-describedby')).toBe(
        'password-problem password-rules',
      );
      expect(asked).toEqual([]);
    },
  );

  it.each([
    ['PASSWORD_TOO_SHORT', t.reset.tooShort],
    ['PASSWORD_TOO_LONG', t.reset.tooLong],
    ['password_equals_address', t.reset.isAddress],
  ])("the server's %s stands at the password field", async (code, text) => {
    answers[RESET] = json(400, { code });
    const page = await open(PAGE);
    await toSecondView(page);
    await page.submit();
    expect(page.alerts()).toEqual([text]);
    expect(document.activeElement).toBe(page.field('new-password'));
  });

  it.each([
    json(400, { code: 'INVALID_OTP' }),
    json(400, { code: 'OTP_EXPIRED' }),
    json(403, { code: 'TOO_MANY_ATTEMPTS' }),
  ])('every refusal of the code is one text at the code field', async (answer) => {
    answers[RESET] = answer;
    const page = await open(PAGE);
    await toSecondView(page);
    await page.submit();
    expect(page.alerts()).toEqual([t.codeRefused]);
    expect(page.field('code')?.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(page.field('code'));
    expect(page.field('new-password')?.value).toBe(PASSWORD);
  });

  it('a session that ended elsewhere leaves the page, the code and the password where they are', async () => {
    const page = await open(`${PAGE}?next=%2Fp%2F7`);
    await toSecondView(page);
    const { emitAppEvent } = await import('../src/api.ts');
    await act(async () => emitAppEvent('unauthenticated'));
    await settle();
    expect(page.path()).toBe(PAGE);
    expect(page.router.state.location.search).toMatchObject({ next: '/p/7' });
    expect(page.field('code')?.value).toBe(' 482 915 ');
    expect(page.field('new-password')?.value).toBe(PASSWORD);
    expect(page.alerts()).toEqual([]);
  });

  it.each([
    ['429', json(429, {}), t.refusal.wait],
    ['no answer', () => new TypeError('Failed to fetch'), t.refusal.lost],
    ['404', json(404, {}), t.refusal.method],
  ])('a reset answered %s says so and keeps both', async (_, answer, text) => {
    answers[RESET] = answer;
    const page = await open(PAGE);
    await toSecondView(page);
    await page.submit();
    expect(page.alerts()).toEqual([text]);
    expect(page.field('new-password')?.value).toBe(PASSWORD);
    expect(page.path()).toBe(PAGE);
  });
});

describe('who gets the page', () => {
  it('a workspace without passwords links to the platform and names itself', async () => {
    answers['/api/signin/options'] = offers({ methods: ['email-code'] });
    const page = await open(`${PAGE}?next=%2Fp%2F7`);
    expect(page.field('email')).toBeNull();
    const link = page.host.querySelector<HTMLAnchorElement>('a');
    expect(link?.getAttribute('href')).toBe(
      `${PLATFORM}${PAGE}?next=%2Fp%2F7&workspace=${window.location.hostname}`,
    );
    await page.press(t.reset.back);
    expect(page.path()).toBe('/login');
  });

  it('an app of another address without passwords has no link to the platform, says so and leads back', async () => {
    // After the modules were reset: the page reads the kind of this same module.
    const { setAppKind } = await import('../src/app-kind.ts');
    setAppKind('workspace');
    answers['/api/signin/options'] = offers({ methods: ['email-code'] });
    const page = await open(`${PAGE}?next=%2Fp%2F7`);
    expect(page.field('email')).toBeNull();
    expect(page.text()).toContain(t.reset.notAccepted);
    expect(page.text()).not.toContain(options.platformDomain);
    expect(page.host.querySelector('a')).toBeNull();
    await page.press(t.reset.back);
    expect(page.path()).toBe('/login');
  });

  it('the platform without passwords says so and leads back', async () => {
    fake.app = true;
    answers['/api/signin/options'] = offers({ methods: ['email-code'], workspace: null });
    const page = await open(PAGE);
    expect(page.text()).toContain(t.reset.notAccepted);
    expect(page.host.querySelector('a')).toBeNull();
    await page.press(t.reset.back);
    expect(page.path()).toBe('/login');
  });

  it('after a reset for a workspace the way back is its own sign-in page, with `next`', async () => {
    fake.app = true;
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const page = await open(`${PAGE}?workspace=${WORKSPACE.host}&next=%2Fp%2F7`);
    await toSecondView(page);
    await page.submit();
    expect(page.text()).toContain(t.reset.doneElsewhere.replace('{{workspace}}', 'Globex'));
    expect(page.field('new-password')).toBeNull();
    await page.press(t.reset.toSignIn);
    const { protocol, port } = window.location;
    const host = `${WORKSPACE.host}${port ? `:${port}` : ''}`;
    expect(assign.mock.calls).toEqual([[`${protocol}//${host}/login?next=%2Fp%2F7`]]);
  });

  it('an address the browser is not sent to leaves the person at the sign-in page here', async () => {
    fake.app = true;
    // Plain `http` to a host that is not this machine (`src/outgoing.ts`).
    const elsewhere = { ...WORKSPACE, host: 'globex.example.test' };
    answers['/api/signin/options'] = offers({ workspace: elsewhere });
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const page = await open(`${PAGE}?workspace=globex.example.test`);
    await toSecondView(page);
    await page.submit();
    await page.press(t.reset.toSignIn);
    expect(assign).not.toHaveBeenCalled();
    expect(page.path()).toBe('/login');
  });

  it.each([
    // With `again` the sign-in page asks nobody whether somebody is signed in.
    ['stays on the way back to the signup', 'again=1&next=%2Fsignup%3Fcancelled%3D1', true],
    ['goes on the way to any other page', 'again=1&next=%2Faccount', false],
    // Its guard finds nobody signed in, which drops what was kept for anybody (`views/root.tsx`).
    ['goes where the sign-in page asks and nobody is signed in', 'next=%2Fsignup', false],
  ])('after a new password, what the signup form kept %s', async (_name, search, stays) => {
    fake.app = true;
    answers['/api/signin/options'] = offers({ workspace: null });
    answers['/api/auth/get-session'] = json(200, null);
    sessionStorage.setItem('signup.asked', '{"offer":"spring","user":"u1"}');
    const page = await open(`${PAGE}?${search}`);
    page.queryClient.setQueryData(['tenants'], { tenants: [] });
    await toSecondView(page);
    await page.submit();
    expect(page.path()).toBe('/login');
    expect(sessionStorage.getItem('signup.asked') !== null).toBe(stays);
    // What was read for the person before goes in every case.
    expect(page.queryClient.getQueryData(['tenants'])).toBeUndefined();
  });

  it('a session that ended elsewhere does not take the way back to the workspace away', async () => {
    fake.app = true;
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const page = await open(`${PAGE}?workspace=${WORKSPACE.host}&next=%2Fp%2F7`);
    await toSecondView(page);
    await page.submit();
    const { emitAppEvent } = await import('../src/api.ts');
    await act(async () => emitAppEvent('unauthenticated'));
    await settle();
    expect(page.path()).toBe(PAGE);
    expect(page.text()).toContain(t.reset.doneElsewhere.replace('{{workspace}}', 'Globex'));
    await page.press(t.reset.toSignIn);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign.mock.calls[0]?.[0]).toContain(`${WORKSPACE.host}`);
    expect(assign.mock.calls[0]?.[0]).toContain('/login?next=%2Fp%2F7');
  });

  it('a workspace nobody knows leads to the sign-in page of the platform', async () => {
    fake.app = true;
    answers['/api/signin/options'] = offers({ workspace: null });
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const page = await open(`${PAGE}?workspace=nobody.example.test`);
    await page.press(t.reset.back);
    expect(assign).not.toHaveBeenCalled();
    expect(page.path()).toBe('/login');
  });

  it('without an answer about the address it can be asked again', async () => {
    answers['/api/signin/options'] = () => new TypeError('Failed to fetch');
    const page = await open(PAGE);
    expect(page.alerts()).toEqual([t.refusal.lost]);
    answers['/api/signin/options'] = offers({});
    await page.press(t.secondFactor.tryAgain);
    expect(page.field('email')).not.toBeNull();
  });
});

describe('the set-up of an authenticator', () => {
  it('asks a person with a password for it, and leads to this page when it is forgotten', async () => {
    answers['/api/signin/options'] = offers({ session: 'pending' });
    answers['/api/auth/two-factor/enable'] = json(400, { code: 'INVALID_PASSWORD' });
    const page = await open('/login/second-factor?next=%2Fp%2F7');
    await page.press(t.secondFactor.setUp);
    expect(page.text()).toContain(t.secondFactor.hint.password);
    await page.press(t.secondFactor.forgottenPassword);
    expect(page.path()).toBe(PAGE);
    expect(page.router.state.location.search).toMatchObject({ next: '/p/7' });
  });
});
