// Passkey, Google and Microsoft (`views/sign-in-form.tsx`, `views/login.tsx`, `src/passkey.ts`,
// `src/social-calls.ts`): links to the platform address on a workspace, and on the platform address
// the start, the way back into the workspace, each refusal, and that nobody enters with a session
// that was there before. The real router and the real API client run against a fake server behind
// `fetch`; the browser's passkey dialog is a fake. Each case loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MIA = { id: 'u-mia', email: 'mia@acme.test' };
const LEO = { id: 'u-leo', email: 'leo@acme.test' };
const HOST = 'acme.ws.localhost';
const PLATFORM = 'https://app.vanyre.test';
const IDP = 'https://accounts.example.test/authorize?state=x';
const KEY = 'erp.signin.left';
const SOCIAL = '/api/auth/sign-in/social';
const VERIFY = '/api/auth/passkey/verify-authentication';
const ALL = ['email-code', 'password', 'passkey', 'google', 'microsoft'];

type Session = { id: string; user: typeof MIA };
const fake = vi.hoisted(() => ({
  app: true,
  /** What the browser's dialog does; and how often the library was loaded. */
  dialog: (() => ({ id: 'cred' })) as () => unknown,
  loaded: 0,
}));
const server = {
  session: null as Session | null,
  unnamed: false,
  methods: ALL,
  workspaceMethods: ALL as string[] | null,
  workspace: true,
  remember: true,
  silent: false,
  /** The answers of these paths instead of the usual one. */
  answers: {} as Record<string, () => Response | Promise<Response>>,
};
interface Asked {
  path: string;
  body: unknown;
  remember: string | null;
}
let asked: Asked[] = [];
const calls = (path: string) => asked.filter((a) => a.path === path);

vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.app,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const { provider: SAYS, refusal: REFUSAL, with: WITH, passkey: PASSKEY } = en.auth;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? '');
const google = (text: string) => fill(text, { provider: 'Google' });
const continueAs = ({ email }: typeof MIA) => fill(en.auth.continueAs.continue, { email });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function procedure(name: string): Response {
  if (name === 'branding/get') return json({ json: { name: 'Acme', logoUrl: null } });
  const refuse = (code: string, status: number) =>
    json({ json: { defined: true, code, status, message: code } }, status);
  if (!server.session) return refuse('UNAUTHENTICATED', 401);
  if (name === 'tenants/mine') return json({ json: { tenants: [] } });
  if (name === 'tenants/handoff') {
    return json({ json: { url: `https://${HOST}/api/handoff/redeem?token=x` } });
  }
  return refuse('NOT_FOUND', 404);
}

async function fetchFake(input: unknown, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : null;
  const { pathname: path, search } = new URL(request?.url ?? String(input), 'http://localhost');
  const text = request ? await request.clone().text() : init?.body ? String(init.body) : '';
  asked.push({
    path,
    body: text ? JSON.parse(text) : undefined,
    remember: new Headers(init?.headers).get('x-erp-remember'),
  });
  const own = server.answers[path];
  if (own) return own();
  if (path.startsWith('/api/rpc/')) return procedure(path.slice('/api/rpc/'.length));
  switch (path) {
    case '/api/auth/get-session': {
      if (server.unnamed) return json({}, 503);
      const now = server.session;
      return json(now && { session: { id: now.id, token: 'raw-token' }, user: now.user });
    }
    case SOCIAL:
      return json({ url: IDP, redirect: true });
    case VERIFY:
      server.session = { id: 's-passkey', user: MIA };
      return json({ session: { token: 'raw-token' }, user: MIA });
    case '/api/auth/passkey/generate-authenticate-options':
      return json({ challenge: 'abc' });
    case '/api/auth/organization/accept-invitation':
      return json({}, 401);
    case '/api/signin/options':
      if (server.silent) return json({}, 503);
      return json({
        methods: server.methods,
        remember: server.remember,
        platformUrl: PLATFORM,
        platformDomain: 'app.vanyre.test',
        workspace:
          server.workspace && (search || !fake.app)
            ? { tenantId: 't1', host: HOST, name: 'Acme' }
            : null,
        workspaceMethods: search && server.workspace ? server.workspaceMethods : null,
      });
  }
  return json({});
}

let mounted: { root: Root; host: HTMLElement; destroy: () => void } | null = null;

async function settle(n = 25): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function open(path: string, state: unknown = null) {
  if (mounted) {
    await unmount();
    vi.resetModules();
  }
  window.history.replaceState(state, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { StrictMode } = await import('react');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host, destroy: router.history.destroy };
  const visited: string[] = [];
  router.history.subscribe(({ location }) => visited.push(location.href));
  await act(async () => {
    root.render(
      // As in `main.tsx`: effects run twice.
      createElement(
        StrictMode,
        null,
        createElement(
          I18nextProvider,
          { i18n },
          createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(RouterProvider, { router }),
          ),
        ),
      ),
    );
  });
  await settle();
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === label);
  const press = async (label: string) => {
    const b = button(label);
    if (!b) throw new Error(`no button "${label}" in: ${host.textContent}`);
    await act(async () => b.click());
    await settle();
  };
  return {
    host,
    visited,
    button,
    press,
    at: () => router.state.location.href,
    alert: () => host.querySelector('[role="alert"]')?.textContent ?? null,
    status: () => host.querySelector('[role="status"]')?.textContent ?? null,
    typed: () => host.querySelector('#email') !== null,
    links: () => [...host.querySelectorAll<HTMLAnchorElement>('a[href*="method="]')],
    /** The methods in the order of the page; `typed` for the form. */
    order: () =>
      [...host.querySelectorAll('form, a, button')].flatMap((e) => {
        if (e.tagName === 'FORM') return ['typed'];
        const name = Object.keys(WITH).find((m) => WITH[m] === e.textContent);
        return name ? [name] : [];
      }),
  };
}

async function unmount(): Promise<void> {
  if (!mounted) return;
  const { root, host, destroy } = mounted;
  mounted = null;
  await act(async () => root.unmount());
  destroy();
  host.remove();
  // A chunk still loading would meet the next app's `api.ts` after `vi.resetModules`.
  await vi.dynamicImportSettled();
}

const globals = () => {
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal('fetch', vi.fn(fetchFake));
  vi.stubGlobal('PublicKeyCredential', class {});
};

beforeAll(async () => {
  globals();
  await import('../src/router.tsx');
  await import('../src/views/login.tsx');
  await import('../src/views/login-password.tsx');
  await import('../src/views/login-second-factor.tsx');
  await import('../src/views/picker.tsx');
}, 30_000);

let assign: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetModules();
  globals();
  vi.doMock('@simplewebauthn/browser', () => {
    fake.loaded += 1;
    return { startAuthentication: async () => fake.dialog() };
  });
  Object.assign(fake, { app: true, dialog: () => ({ id: 'cred' }), loaded: 0 });
  Object.assign(server, {
    ...{ session: null, unnamed: false, methods: ALL, workspaceMethods: ALL, workspace: true },
    ...{ remember: true, silent: false, answers: {} },
  });
  asked = [];
  assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
});

afterEach(async () => {
  await unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

const wentTo = () => assign.mock.calls.map(([url]: unknown[]) => String(url));
const handoffs = () => calls('/api/rpc/tenants/handoff').map((c) => c.body);
const HANDOFF = { json: { tenantId: 't1', host: HOST, next: '/p/1' } };
/** The address a provider leads back to, and the one a workspace links to. */
const BACK = `/login?next=%2Fp%2F1&workspace=${HOST}`;
/** The number of a start, and the address with it, which only the provider's way back has. */
const NUMBER = '0190f200-0000-7000-8000-00000000beef';
const NUMBERED = `${BACK}&back=${NUMBER}`;
const linkTo = (method: string) => `${BACK}&method=${method}&again=1`;

/** Leaves something behind as `leaveFor` does. */
const leave = (more: Record<string, unknown> = {}) =>
  sessionStorage.setItem(
    KEY,
    JSON.stringify({
      ...{ method: 'google', workspace: HOST, next: '/p/1' },
      ...{ session: 'none', back: NUMBER, at: Date.now() },
      ...more,
    }),
  );
const kept = () => JSON.parse(sessionStorage.getItem(KEY) ?? 'null');

describe('leaving for Google or Microsoft', () => {
  it('starts by itself, once, and leads back to the workspace and the page', async () => {
    server.session = { id: 's-leo', user: LEO };
    const app = await open(linkTo('google'));
    const { back } = kept();
    expect(back).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    const callbackURL = `${BACK}&back=${back}`;
    expect(calls(SOCIAL)).toEqual([
      { path: SOCIAL, body: { provider: 'google', callbackURL }, remember: null },
    ]);
    expect(wentTo()).toEqual([IDP]);
    expect(app.status()).toBe(google(SAYS.leaving));
    // The entry "Back" leads to does not start it again.
    expect(app.at()).toBe(`${BACK}&again=1`);
    expect(app.button(WITH.google)?.disabled).toBe(true);
    // Which session was here, by its id; nothing secret.
    expect(kept()).toEqual({
      ...{ method: 'google', workspace: HOST, next: '/p/1', session: 's-leo', back },
      at: expect.any(Number),
    });
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain('raw-token');
  });

  it('"Stay signed in" of the workspace goes with it; nobody here before is "none"', async () => {
    await open(linkTo('microsoft').replace('&again', '&remember=1&again'));
    expect(calls(SOCIAL)).toMatchObject([{ body: { provider: 'microsoft' }, remember: '1' }]);
    expect(kept()).toMatchObject({ method: 'microsoft', session: 'none', remember: 1 });
  });

  it('a press starts it with the box as it stands, and a second press does nothing', async () => {
    let answer = (_: Response) => {};
    server.answers[SOCIAL] = () => new Promise((resolve) => (answer = resolve));
    const app = await open('/login?next=%2Fbilling');
    await act(async () => app.host.querySelector<HTMLElement>('#stay-signed-in')?.click());
    const button = app.button(WITH.google);
    await act(async () => {
      button?.click();
      button?.click();
    });
    await act(async () => button?.click());
    await settle();
    expect(kept()).toBeNull();
    await act(async () => answer(json({ url: IDP })));
    await settle();
    expect(calls(SOCIAL)).toEqual([
      {
        path: SOCIAL,
        body: { provider: 'google', callbackURL: '/login?next=%2Fbilling' },
        remember: '1',
      },
    ]);
    expect(wentTo()).toEqual([IDP]);
  });

  it('a start that does not lead away can be tried again after a while', async () => {
    const timer = vi.spyOn(globalThis, 'setTimeout');
    const app = await open(linkTo('google'));
    const wait = timer.mock.calls.find(([, ms]) => ms === 8_000)?.[0] as () => void;
    await act(async () => wait());
    await settle();
    expect(app.status()).toBeNull();
    await app.press(WITH.google);
    expect(wentTo()).toEqual([IDP, IDP]);
  });

  it.each<[string, () => Response, string]>([
    ['too many tries', () => json({}, 429), REFUSAL.wait],
    ['not offered here', () => json({}, 404), REFUSAL.method],
    ['any other refusal', () => json({ code: 'provider_not_offered' }, 400), google(SAYS.failed)],
    ['no answer', () => json({}, 503), REFUSAL.lost],
    ['an address that is none', () => json({ url: 'javascript:alert(1)' }), google(SAYS.failed)],
  ])('%s: the page says so and stays', async (_, answer, text) => {
    server.answers[SOCIAL] = answer;
    const app = await open(linkTo('google'));
    expect(app.alert()).toBe(text);
    expect(wentTo()).toEqual([]);
    expect(kept()).toBeNull();
    expect(app.typed()).toBe(true);
    expect(app.button(WITH.google)?.disabled).toBe(false);
  });

  it('a very long wanted path stays in this tab, and the return knows it', async () => {
    const long = `/p/${'a/'.repeat(150)}x`;
    const app = await open(`/login?workspace=${HOST}&next=${encodeURIComponent(long)}&again=1`);
    await app.press(WITH.google);
    const callbackURL = `/login?workspace=${HOST}&back=${kept().back}`;
    expect(calls(SOCIAL)).toMatchObject([{ body: { callbackURL } }]);
    expect(kept().next).toBe(long);
    server.session = { id: 's-new', user: MIA };
    await open(callbackURL);
    expect(handoffs()).toEqual([{ json: { tenantId: 't1', host: HOST, next: long } }]);
  });

  it('the way back has at most 512 characters', async () => {
    const { callbackPath } = await import('../src/after-sign-in.ts');
    const room = 512 - callbackPath({ workspace: HOST, next: '/' }).length;
    const fits = `/${'a'.repeat(room)}`;
    expect(callbackPath({ workspace: HOST, next: fits, again: 1, method: 'google' })).toBe(
      `/login?next=%2F${'a'.repeat(room)}&workspace=${HOST}`,
    );
    expect(callbackPath({ workspace: HOST, next: `${fits}a` })).toBe(`/login?workspace=${HOST}`);
    expect(callbackPath({ workspace: HOST, next: '//evil.example' })).toBe(
      `/login?workspace=${HOST}`,
    );
  });

  it('a session that is here is asked about first when the link does not say `again`', async () => {
    server.session = { id: 's-leo', user: LEO };
    const app = await open(`${BACK}&method=google`);
    expect(app.button(continueAs(LEO))).toBeDefined();
    expect(calls(SOCIAL)).toEqual([]);
    await app.press(en.auth.continueAs.other);
    expect(wentTo()).toEqual([IDP]);
  });
});

describe('coming back', () => {
  /** Arrives with the session `now`; the person is taken in, asked, or signs in. */
  async function arrive(now: Session | null, path = NUMBERED) {
    server.session = now;
    const app = await open(path);
    // Used or not, nothing of it stays.
    expect(sessionStorage.getItem(KEY)).toBeNull();
    const asks = now !== null && app.button(continueAs(now.user)) !== undefined;
    const is = handoffs().length > 0 ? 'in' : asks ? 'asked' : app.typed() ? 'form' : 'other';
    return { ...app, is };
  }
  const OF_MIA: Session = { id: 's-new', user: MIA };

  it('with another session, or the first one here: straight into the workspace', async () => {
    leave({ session: 's-old' });
    expect((await arrive(OF_MIA)).is).toBe('in');
    asked = [];
    leave();
    expect((await arrive(OF_MIA)).is).toBe('in');
    expect(handoffs()).toEqual([HANDOFF]);
  });

  it('is good for one arrival: the next one is asked', async () => {
    leave();
    expect((await arrive(OF_MIA)).is).toBe('in');
    asked = [];
    expect((await arrive(OF_MIA)).is).toBe('asked');
  });

  it.each<[string, Record<string, unknown>, Session | null, string]>([
    ['the same session', { session: 's-new' }, OF_MIA, 'asked'],
    ['none before and none now', {}, null, 'form'],
    ['a session before and none now', { session: 's-old' }, null, 'form'],
    ['five minutes later', { at: Date.now() - 5 * 60_000 }, OF_MIA, 'asked'],
    ['a time to come', { at: Date.now() + 60_000 }, OF_MIA, 'asked'],
    ['another workspace', { workspace: 'globex.ws.localhost' }, OF_MIA, 'asked'],
    ['the session before was not known', { session: undefined }, OF_MIA, 'asked'],
    ['not readable', { method: 'else' }, OF_MIA, 'asked'],
  ])('%s: nobody is taken in', async (_, more, now, is) => {
    leave(more);
    expect((await arrive(now)).is).toBe(is);
    expect(handoffs()).toEqual([]);
    expect(calls(SOCIAL)).toEqual([]);
  });

  it.each([
    ['no number', BACK],
    ['the number of another start', NUMBERED.replace('beef', 'cafe')],
    ['no number that could be one', `${BACK}&back=1`],
  ])(
    'given up, and somebody else signed in in another tab: with %s nobody is taken in',
    async (_, path) => {
      leave();
      const app = await arrive(OF_MIA, path);
      expect(app.is).toBe('asked');
      expect(handoffs()).toEqual([]);
      // What was used up does not stay in the address.
      expect(app.at()).not.toContain('back=0190');
    },
  );

  it('a storage that takes nothing: the person leaves all the same, and is asked on the way back', async () => {
    const real = sessionStorage;
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => real.getItem(key),
      removeItem: (key: string) => real.removeItem(key),
      clear: () => real.clear(),
      setItem: () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      },
    });
    const app = await open(`${BACK}&again=1`);
    await app.press(WITH.google);
    expect(wentTo()).toEqual([IDP]);
    expect(sessionStorage.getItem(KEY)).toBeNull();
    const [start] = calls(SOCIAL).map((c) => c.body as { callbackURL: string });
    expect(start?.callbackURL).toMatch(/&back=[0-9a-f-]{36}$/);
    // The number of the address meets nothing this tab kept: nobody is taken in, nobody locked out.
    asked = [];
    const back = await arrive(OF_MIA, start?.callbackURL);
    expect(back.is).toBe('asked');
    expect(back.at()).not.toContain('back=');
    await back.press(continueAs(MIA));
    expect(handoffs()).toEqual([HANDOFF]);
  });

  it('left behind by a version before the numbers: asked', async () => {
    leave({ back: undefined });
    expect((await arrive(OF_MIA)).is).toBe('asked');
  });

  it('back without having signed in is asked, though the address wants a fresh sign-in', async () => {
    leave({ session: 's-leo' });
    const app = await arrive({ id: 's-leo', user: LEO }, `${BACK}&again=1`);
    expect(app.is).toBe('asked');
    expect(calls(SOCIAL)).toEqual([]);
  });

  it('a link that names a method is a new start, not a return', async () => {
    leave({ session: 's-old' });
    server.session = OF_MIA;
    await open(linkTo('microsoft'));
    expect(handoffs()).toEqual([]);
    expect(calls(SOCIAL)).toMatchObject([{ body: { provider: 'microsoft' } }]);
    expect(kept()).toMatchObject({ method: 'microsoft', session: 's-new' });
  });

  it('a page the browser kept in memory asks too', async () => {
    server.session = { id: 's-leo', user: LEO };
    const app = await open(linkTo('google'));
    expect(kept()).not.toBeNull();
    const shown = Object.assign(new Event('pageshow'), { persisted: true });
    await act(async () => void window.dispatchEvent(shown));
    await settle();
    expect(kept()).toBeNull();
    expect(app.button(continueAs(LEO))).toBeDefined();
    expect(calls(SOCIAL)).toHaveLength(1);
    expect(handoffs()).toEqual([]);
  });

  it('a page kept in memory after it led on shows nothing of whoever went on', async () => {
    server.session = null;
    const app = await open(`${BACK}&again=1`);
    await app.press(WITH.passkey);
    // The first press of this file loads the code of the passkeys: on a busy machine that takes a while.
    for (let k = 0; k < 100 && handoffs().length === 0; k++) await settle();
    expect(handoffs()).toEqual([HANDOFF]);
    const field = () => app.host.querySelector<HTMLInputElement>('#email');
    const before = field();
    expect(before).not.toBeNull();
    server.session = OF_MIA;
    const shown = Object.assign(new Event('pageshow'), { persisted: true });
    await act(async () => void window.dispatchEvent(shown));
    await settle();
    expect(field()).toBeNull();
    expect(app.button(continueAs(MIA))).toBeDefined();
    expect(handoffs()).toHaveLength(1);
  });

  it('every sign-in page forgets it, also one that leads on at once', async () => {
    for (const path of ['/login/password', '/login/second-factor', '/login?again=1']) {
      leave();
      await open(path);
      expect([path, kept()]).toEqual([path, null]);
    }
    leave({ workspace: undefined });
    server.session = OF_MIA;
    const app = await open('/login');
    expect([app.at(), kept()]).toEqual(['/', null]);
  });

  it('to a workspace nobody knows: the picker says so', async () => {
    server.workspace = false;
    leave();
    const app = await arrive(OF_MIA);
    expect(app.at()).toBe('/');
    expect(app.alert()).toBe(fill(en.auth.workspaceRefused.unknown, { host: HOST }));
  });
});

describe('a refusal', () => {
  it.each([
    ['provider_email_not_verified', google(SAYS.unverified)],
    ['second_factor_required', google(SAYS.secondFactor)],
    ['account_not_linked', 'This Google account cannot be used here. Sign in another way.'],
    ['unable_to_link_account', google(SAYS.account)],
    ['provider_mismatch', google(SAYS.account)],
    ['method_not_allowed', REFUSAL.method],
    ['NETWORK_NOT_ALLOWED', REFUSAL.network],
    ['access_denied', google(SAYS.failed)],
    ['constructor', google(SAYS.failed)],
    ['404', google(SAYS.failed)],
  ])(
    '%s: the reason stays, the address takes back the workspace and the page',
    async (code, text) => {
      // Somebody is signed in here: nobody is led on before having read why.
      server.session = { id: 's-leo', user: LEO };
      leave({ session: 's-leo', remember: 1 });
      const app = await open(`/login?error=${code}&error_description=secret+words`);
      expect(app.alert()).toBe(text);
      // One replacement (the router itself writes a code of digits anew).
      const now = `/login?next=%2Fp%2F1&workspace=${HOST}&remember=1&again=1`;
      expect(app.visited.filter((href) => !href.includes('error='))).toEqual([now]);
      expect(app.at()).toBe(now);
      expect(app.host.textContent).not.toContain('secret words');
      expect(app.host.textContent).not.toContain(LEO.email);
      expect(kept()).toBeNull();
      // What else works.
      expect(app.order()).toEqual(['typed', 'passkey', 'google', 'microsoft']);
      expect([handoffs(), calls(SOCIAL)]).toEqual([[], []]);
      // The next try takes the reason away, and the workspace opens after it.
      await app.press(WITH.passkey);
      expect(app.alert()).toBeNull();
      expect(handoffs()).toEqual([HANDOFF]);
    },
  );

  it('without anything left behind: both providers are named, and nothing else is made up', async () => {
    const app = await open('/login?error=account_not_linked');
    expect(app.alert()).toBe(fill(SAYS.account, { provider: SAYS.either }));
    expect(app.at()).toBe('/login?again=1');
  });

  it('what was left behind is checked like an address', async () => {
    leave({ workspace: 'evil.example/x', next: '//evil.example' });
    const app = await open('/login?error=x');
    expect(app.at()).toBe('/login?again=1');
    sessionStorage.setItem(KEY, 'not json');
    expect((await open('/login?error=x')).at()).toBe('/login?again=1');
  });
});

describe('a passkey', () => {
  const named = (name: string) => () => {
    throw Object.assign(new Error('from the browser'), { name });
  };

  it('is offered first with one large button, whose press signs in and opens the workspace', async () => {
    const app = await open(linkTo('passkey'));
    expect(app.order()).toEqual(['passkey', 'typed', 'google', 'microsoft']);
    expect(app.button(WITH.passkey)?.dataset).toMatchObject({ variant: 'default', size: 'lg' });
    // Loaded by now, but no dialog without a press.
    expect(fake.loaded).toBe(1);
    expect(asked.filter((a) => a.path.includes('/passkey/'))).toEqual([]);
    await app.press(WITH.passkey);
    expect(calls(VERIFY)).toEqual([
      { path: VERIFY, body: { response: { id: 'cred' } }, remember: null },
    ]);
    expect(handoffs()).toEqual([HANDOFF]);
  });

  it('its code is loaded on the press only; the choice to stay goes with it', async () => {
    const app = await open(`${BACK}&remember=1&again=1`);
    expect(app.order()[0]).toBe('typed');
    expect(fake.loaded).toBe(0);
    await app.press(WITH.passkey);
    expect(fake.loaded).toBe(1);
    expect(calls(VERIFY)).toMatchObject([{ remember: '1' }]);
  });

  it('left unticked on the page before, it does not stay because the box was ticked here once', async () => {
    const once = '{"remember":true,"method":"email-code"}';
    localStorage.setItem('erp.signin', once);
    let app = await open(linkTo('passkey'));
    const box = () => app.host.querySelector('#stay-signed-in')?.getAttribute('aria-checked');
    expect(box()).toBe('false');
    await app.press(WITH.passkey);
    expect(calls(VERIFY)).toMatchObject([{ remember: null }]);
    // What the device keeps is the person's own change only.
    expect(localStorage.getItem('erp.signin')).toBe(once);

    // Ticked there, it stays; and a page nobody was sent to keeps the device's choice.
    asked = [];
    server.session = null;
    app = await open(linkTo('passkey').replace('&again', '&remember=1&again'));
    expect(box()).toBe('true');
    await app.press(WITH.passkey);
    expect(calls(VERIFY)).toMatchObject([{ remember: '1' }]);
    app = await open(`${BACK}&again=1`);
    expect(box()).toBe('true');
  });

  it.each(['NotAllowedError', 'AbortError'])(
    'a closed dialog (%s) is a quiet line',
    async (name) => {
      fake.dialog = named(name);
      const app = await open(linkTo('passkey'));
      await app.press(WITH.passkey);
      expect([app.status(), app.alert()]).toEqual([PASSKEY.closed, null]);
      expect(calls(VERIFY)).toEqual([]);
      expect(app.button(WITH.passkey)?.disabled).toBe(false);
    },
  );

  it.each<[string, () => void, string]>([
    [
      'one the server does not know',
      () => (server.answers[VERIFY] = () => json({ code: 'PASSKEY_NOT_FOUND' }, 401)),
      PASSKEY.refused,
    ],
    ['one the browser fails on', () => (fake.dialog = named('SecurityError')), PASSKEY.refused],
    [
      'the network rule',
      () => (server.answers[VERIFY] = () => json({ code: 'NETWORK_NOT_ALLOWED' }, 403)),
      REFUSAL.network,
    ],
    [
      'no answer',
      () =>
        (server.answers['/api/auth/passkey/generate-authenticate-options'] = () => json({}, 503)),
      REFUSAL.lost,
    ],
  ])('%s: says so and stays', async (_, arrange, text) => {
    arrange();
    const app = await open(linkTo('passkey'));
    await app.press(WITH.passkey);
    expect(app.alert()).toBe(text);
    expect(app.host.textContent).not.toContain('from the browser');
    expect(handoffs()).toEqual([]);
  });

  it('a browser without passkeys has no button, here and on a workspace', async () => {
    vi.stubGlobal('PublicKeyCredential', undefined);
    let app = await open(linkTo('passkey'));
    expect(app.order()).toEqual(['typed', 'google', 'microsoft']);
    expect(app.status()).toBe(PASSKEY.unsupported);
    fake.app = false;
    app = await open('/login');
    expect(app.order()).toEqual(['typed', 'google', 'microsoft']);
  });

  it('asked for where it is not accepted: the page says so', async () => {
    server.methods = ['email-code'];
    const app = await open(linkTo('passkey'));
    expect(app.alert()).toBe(REFUSAL.method);
    expect(app.order()).toEqual(['typed']);
  });
});

describe('on a workspace', () => {
  beforeEach(() => {
    fake.app = false;
  });
  const url = (method: string, more: Record<string, string> = {}) => {
    const query = new URLSearchParams({ workspace: 'localhost', method, again: '1', ...more });
    return Object.fromEntries(query);
  };
  const queryOf = (a: HTMLAnchorElement | undefined) =>
    Object.fromEntries(new URL(a?.href ?? '').searchParams);

  it('each is a link to the platform, with the wanted page and the choice to stay', async () => {
    const app = await open('/login', {
      signinNext: '/p/1',
      key: 'k',
      __TSR_key: 'k',
      __TSR_index: 0,
    });
    expect(app.order()).toEqual(['typed', 'passkey', 'google', 'microsoft']);
    expect(app.links().map(queryOf)).toEqual(
      ['passkey', 'google', 'microsoft'].map((m) => url(m, { next: '/p/1' })),
    );
    expect(app.links()[0]?.href.startsWith(`${PLATFORM}/login?`)).toBe(true);
    await act(async () => app.host.querySelector<HTMLElement>('#stay-signed-in')?.click());
    expect(queryOf(app.links()[1])).toEqual(url('google', { next: '/p/1', remember: '1' }));
    expect(asked.filter((a) => a.path.startsWith('/api/auth/'))).toEqual([]);
  });

  it('what was shared goes with it; a path too long is kept when the person goes', async () => {
    const id = '0190f200-0000-7000-8000-00000000abcd';
    let app = await open(`/login?shared=${id}`);
    expect(queryOf(app.links()[1])).toEqual(url('google', { next: `/shared/${id}` }));
    const long = `/${'a'.repeat(500)}`;
    app = await open(`/login?next=${encodeURIComponent(long)}`);
    expect(queryOf(app.links()[1])).toEqual(url('google'));
    expect(sessionStorage.getItem('erp.signin.next')).toBeNull();
    const link = app.links()[1];
    link?.addEventListener('click', (event) => event.preventDefault());
    await act(async () => link?.click());
    expect(sessionStorage.getItem('erp.signin.next')).toBe(long);
  });

  it('they are gone while a code is typed, and alone where nothing is typed', async () => {
    let app = await open('/login');
    const input = app.host.querySelector<HTMLInputElement>('#email');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        'a@b.c',
      );
      input?.dispatchEvent(new Event('input', { bubbles: true }));
      input?.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settle();
    expect(app.host.querySelector('#code')).not.toBeNull();
    expect(app.order()).toEqual(['typed']);

    server.methods = ['google'];
    app = await open('/login');
    expect(app.order()).toEqual(['google']);
    expect(app.host.querySelector('#stay-signed-in')).not.toBeNull();
    expect(app.host.querySelector('[data-slot="separator"]')).toBeNull();
    expect(app.host.textContent).not.toContain(en.auth.noWayIn);
  });

  it('an invitation leads back to itself', async () => {
    const app = await open('/accept-invitation?id=i1');
    expect(queryOf(app.links()[1])).toEqual(url('google', { next: '/accept-invitation?id=i1' }));
  });

  it('in the installed app the typed ways come first and the line says that these leave it', async () => {
    const plain = await open('/login');
    expect(plain.host.textContent).not.toContain(en.auth.leavesApp);
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(display-mode: standalone)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    let app = await open('/login');
    expect(app.order()).toEqual(['typed', 'passkey', 'google', 'microsoft']);
    const line = app.host.querySelector('#leaves-app');
    expect(line?.textContent).toBe(en.auth.leavesApp);
    expect(line?.nextElementSibling?.textContent).toBe(WITH.passkey);
    for (const link of app.links())
      expect(link.getAttribute('aria-describedby')).toBe('leaves-app');

    // On the platform address the passkey stays in the app, whatever the workspace takes.
    fake.app = true;
    server.workspaceMethods = ['google'];
    app = await open(`${BACK}&again=1`);
    expect(app.order()).toEqual(['typed', 'google', 'passkey', 'microsoft']);
    expect(app.host.querySelector('#leaves-app')?.nextElementSibling?.textContent).toBe(
      WITH.google,
    );
    expect(app.button(WITH.passkey)?.hasAttribute('aria-describedby')).toBe(false);
  });
});

describe('on the platform for a workspace', () => {
  it.each<[string, string[], string[]]>([
    ['all', ALL, ['typed', 'passkey', 'google', 'microsoft']],
    ['one of the others', ['email-code', 'microsoft'], ['typed', 'microsoft', 'passkey', 'google']],
    ['none that is typed', ['google'], ['google', 'typed', 'passkey', 'microsoft']],
    ['none at all', ['sso'], ['typed', 'passkey', 'google', 'microsoft']],
  ])('what both accept comes first: %s', async (_, methods, order) => {
    server.workspaceMethods = methods;
    expect((await open(`${BACK}&again=1`)).order()).toEqual(order);
  });

  it('of the typed ways too: the password, though the code was used last here', async () => {
    server.workspaceMethods = ['password'];
    const app = await open(`${BACK}&again=1`);
    expect(app.host.querySelector('#password')).not.toBeNull();
    await app.press(en.auth.useCode);
    expect(app.host.querySelector('#password')).toBeNull();
    localStorage.setItem('erp.signin', '{"remember":false,"method":"password"}');
    server.workspaceMethods = ['email-code'];
    expect((await open(`${BACK}&again=1`)).host.querySelector('#password')).toBeNull();
  });

  it('an unknown workspace: the page as without one', async () => {
    server.workspace = false;
    const app = await open(`${BACK}&again=1`);
    expect(app.order()).toEqual(['typed', 'passkey', 'google', 'microsoft']);
  });
});
