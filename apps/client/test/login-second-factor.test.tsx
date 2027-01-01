// The second-factor page (`/login/second-factor`): its states, what each answer of the server leads
// to, and that its secrets stay on the screen. The real client router of `src/router.tsx` is
// rendered in `StrictMode`; the API client is a fake, `fetch` answers from a script, the second tab
// is a fake `BroadcastChannel`. Each case loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import qrcode from 'qrcode-generator';
import { act, createElement, StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Answer = Response | Error | Promise<Response>;
interface Asked {
  path: string;
  body: Record<string, unknown>;
  init: RequestInit;
}

const fake = vi.hoisted(() => ({
  session: 'none' as 'none' | 'pending' | 'full',
  wiped: 0,
  signedOut: 0,
  /** Whom `get-session` names; its answer holds the session too. */
  account: { id: 'u1', email: 'mia@acme.test', twoFactorEnabled: false } as {
    id: string;
    email: string;
    twoFactorEnabled: boolean;
  } | null,
}));

const refusal = (code: string, data?: unknown) => Object.assign(new Error(code), { code, data });

function fakeApi(): unknown {
  const answer = async (name: string): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (name === 'branding.get') return { name: 'Acme', logoUrl: null };
    if (name !== 'me.get') throw refusal('NOT_FOUND');
    if (fake.session === 'none') throw refusal('UNAUTHENTICATED');
    if (fake.session === 'pending') throw refusal('SIGNIN_REQUIRED', { reason: 'second-factor' });
    return { locked: true, features: [], grants: {} };
  };
  const group = (g: string) =>
    new Proxy(
      {},
      { get: (_, p) => (typeof p === 'string' ? () => answer(`${g}.${p}`) : undefined) },
    );
  return new Proxy(
    {},
    { get: (_, g) => (typeof g === 'string' && g !== 'then' ? group(g) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));
vi.mock('../src/api.ts', async (original) => ({
  ...(await original<typeof import('../src/api.ts')>()),
  signOut: async () => {
    fake.signedOut += 1;
    return true;
  },
}));
vi.mock('@erp/runtime', async (original) => ({
  ...(await original<typeof import('@erp/runtime')>()),
  wipeOnSignOut: async () => {
    fake.wiped += 1;
  },
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const T = en.auth.secondFactor;

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const URI = `otpauth://totp/Vanyre:mia%40acme.test?secret=${SECRET}&issuer=Vanyre&digits=6&period=30`;
const CODES = Array.from({ length: 10 }, (_, i) => `aB${i}dE-fG${i}hJ`);
const PASSWORD = 'correct horse battery';
const APP_CODE = '482915';
const BACKUP = 'aB0dE-fG0hJ';
const TOKEN = 'raw-session-token';
const PAGE = '/login/second-factor';
const HERE = `${PAGE}?next=${encodeURIComponent('/billing?x=1')}`;

/** The answers to come, by path; without one, the last word is a 500. */
let script: Record<string, Answer[]> = {};
let asked: Asked[] = [];
let bodiesRead = 0;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const no = (status: number, code?: string, headers?: Record<string, string>) =>
  json(status, code ? { code, message: 'SERVER TEXT' } : { message: 'SERVER TEXT' }, headers);
/** The refusal of what stands before every route, as the server answers it (`errors.ts`). */
const before = (status: number, code: string, headers?: Record<string, string>) =>
  json(
    status,
    { json: { defined: true, code, status, message: 'SERVER TEXT' }, meta: [] },
    headers,
  );
const enrolment = (over: Record<string, unknown> = {}) =>
  json(200, { method: 'totp', totpURI: URI, backupCodes: CODES, ...over });
/** The good answer of a `verify-*` route: it holds the token, and notes every reading of it. */
function good(): Response {
  const res = json(200, { token: TOKEN, user: { email: 'mia@acme.test' } });
  for (const name of ['json', 'text', 'blob', 'arrayBuffer', 'clone', 'formData'] as const) {
    Object.defineProperty(res, name, {
      value: async () => {
        bodiesRead += 1;
        return { token: TOKEN };
      },
    });
  }
  Object.defineProperty(res, 'body', {
    get: () => {
      bodiesRead += 1;
      return null;
    },
  });
  return res;
}
const OFFLINE = () => new TypeError('Failed to fetch');

const OPTIONS = '/api/signin/options';
const SESSION = '/api/auth/get-session';
const ENABLE = '/api/auth/two-factor/enable';
const TOTP = '/api/auth/two-factor/verify-totp';
const BACKUP_CODE = '/api/auth/two-factor/verify-backup-code';

async function fetchFake(input: unknown, init: RequestInit = {}): Promise<Response> {
  const path = new URL(String(input), 'http://localhost').pathname;
  if (!path.startsWith('/api/auth/') && path !== OPTIONS) return json(200, { colors: {} });
  asked.push({ path, init, body: init.body ? JSON.parse(String(init.body)) : {} });
  const next = script[path]?.shift();
  if (next instanceof Error) throw next;
  if (next) return next;
  if (path === OPTIONS) return json(200, { session: fake.session, authenticator: true });
  if (path === SESSION) {
    return json(200, fake.account && { session: { id: 's1', token: TOKEN }, user: fake.account });
  }
  return no(500);
}

const calls = (path: string) => asked.filter((a) => a.path === path);

/** Every channel of the browser: a message reaches the others of its name, as between tabs. */
class FakeChannel {
  static all = new Set<FakeChannel>();
  static sent: unknown[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor(readonly name: string) {
    FakeChannel.all.add(this);
  }
  postMessage(data: unknown) {
    FakeChannel.sent.push(data);
    for (const c of FakeChannel.all)
      if (c !== this && c.name === this.name) c.onmessage?.({ data });
  }
  close() {
    FakeChannel.all.delete(this);
  }
}

let mounted: { root: Root; host: HTMLElement; destroy: () => void } | null = null;
let consoleCalls: unknown[][] = [];

async function settle(n = 12): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function open(href = HERE, state?: { secondFactor: 'challenge' }) {
  window.history.replaceState(null, '', '/signup');
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient, emitAppEvent, onAppEvent } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  // A mocked module is not loaded afresh: its cache is emptied instead.
  queryClient.clear();
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  // The history of a case before must not follow the addresses of the next.
  mounted = { root, host, destroy: router.history.destroy };
  await act(async () => {
    root.render(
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
  /** Every address from the page on. */
  const visited: string[] = [];
  const states: unknown[] = [];
  router.history.subscribe(({ location }) => {
    visited.push(location.href);
    states.push(location.state);
  });
  await act(async () => router.history.push(href, state));
  await settle();
  const view = () => host.querySelector('form')?.getAttribute('data-view');
  const field = () => host.querySelector<HTMLInputElement>('#second-factor-field');
  const alert = () => host.querySelector('[role="alert"]')?.textContent ?? null;
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === label);
  const press = async (label: string) => {
    const b = button(label);
    if (!b) throw new Error(`no button "${label}" in: ${host.textContent}`);
    await act(async () => b.click());
    await settle();
  };
  const fill = async (value: string) => {
    const input = field();
    if (!input) throw new Error(`no field in: ${host.textContent}`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const submit = async () => {
    await act(async () => {
      host
        .querySelector('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  };
  const enter = async (value: string) => {
    await fill(value);
    await submit();
    await settle();
  };
  const tick = async () => {
    await act(async () => host.querySelector<HTMLElement>('#second-factor-saved')?.click());
  };
  const at = () => router.state.location.href;
  /** Everything that outlives the screen, as one text. */
  const kept = () =>
    JSON.stringify([
      window.location.href,
      window.history.state,
      visited,
      states,
      { ...localStorage },
      { ...sessionStorage },
      queryClient
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state]),
      queryClient
        .getMutationCache()
        .getAll()
        .map((m) => m.state),
      FakeChannel.sent,
      consoleCalls.map((args) => args.map(String)),
    ]);
  return {
    ...{ host, router, emitAppEvent, onAppEvent, visited, view, field, alert, button, press, fill },
    ...{ submit, enter, tick, at, kept },
  };
}
type App = Awaited<ReturnType<typeof open>>;

const challenged = () => open(HERE, { secondFactor: 'challenge' });
/** A person who must set up an authenticator, at the QR code. */
async function scanning(): Promise<App> {
  fake.session = 'pending';
  script[ENABLE] = [enrolment()];
  const app = await open();
  await app.press(T.setUp);
  expect(app.view()).toBe('scan');
  return app;
}
async function withCodes(): Promise<App> {
  const app = await scanning();
  script[TOTP] = [good()];
  await app.enter(APP_CODE);
  fake.session = 'full';
  expect(app.view()).toBe('codes');
  return app;
}

/** No secret is left anywhere but on the screen. */
function expectNothingKept(app: App): void {
  const kept = app.kept();
  for (const secret of [SECRET, 'otpauth', PASSWORD, APP_CODE, TOKEN, BACKUP, ...CODES]) {
    expect(kept).not.toContain(secret);
  }
  expect(bodiesRead).toBe(0);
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
  vi.stubGlobal('BroadcastChannel', FakeChannel);
};

beforeAll(async () => {
  globals();
  await import('../src/router.tsx');
  await import('../src/views/login-second-factor.tsx');
}, 30_000);

beforeEach(() => {
  vi.resetModules();
  globals();
  Object.assign(fake, { session: 'none', wiped: 0, signedOut: 0 });
  fake.account = { id: 'u1', email: 'mia@acme.test', twoFactorEnabled: false };
  script = {};
  asked = [];
  bodiesRead = 0;
  FakeChannel.all.clear();
  FakeChannel.sent = [];
  consoleCalls = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, name).mockImplementation((...args) => {
      consoleCalls.push(args);
    });
  }
});

afterEach(async () => {
  await unmount();
  // Whatever the case did: nothing signed out, nothing emptied the device.
  expect(fake).toMatchObject({ signedOut: 0, wiped: 0 });
  expect(asked.some((a) => a.path.includes('sign-out'))).toBe(false);
  for (const a of asked) {
    expect(a.body).not.toHaveProperty('trustDevice');
    expect(a.init.cache).toBe('no-store');
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('who is here', () => {
  it('a stranger is sent to the sign-in page with the wanted address', async () => {
    const app = await open();
    expect(app.at()).toBe(`/login?next=${encodeURIComponent('/billing?x=1')}`);
  });

  it('a challenge, known by the marker, is asked for its code', async () => {
    const app = await challenged();
    expect(app.view()).toBe('code');
    expect(document.activeElement).toBe(app.field());
    expect(app.host.querySelector('h1')?.textContent).toBe(T.title.code);
  });

  it('someone signed in goes on, also with the marker', async () => {
    fake.session = 'full';
    const app = await challenged();
    expect(app.at()).toBe('/billing?x=1');
  });

  it('a refused address leads to `/`, never off the host', async () => {
    fake.session = 'full';
    const app = await open(`${PAGE}?next=${encodeURIComponent('//evil.example')}`);
    expect(app.visited).toContain('/');
    expect(app.at()).toBe('/billing');
  });

  it('a pending session sets an authenticator up, where there are any', async () => {
    fake.session = 'pending';
    expect((await open()).view()).toBe('intro');
    await unmount();
    vi.resetModules();
    script[OPTIONS] = [1, 2, 3].map(() => json(200, { session: 'pending', authenticator: false }));
    const app = await open();
    expect(app.view()).toBe('unavailable');
    expect(app.host.textContent).toContain(T.unavailable);
    fake.session = 'none';
    await app.press(T.signInAgain);
    expect(app.at()).toBe(`/login?next=${encodeURIComponent('/billing?x=1')}`);
  });

  it.each([
    ['no answer', OFFLINE],
    ['a 503', () => no(503)],
    ['an unreadable answer', () => new Response('<html>', { status: 200 })],
    ['a session it does not know', () => json(200, { session: 'half' })],
  ])('%s: says so, and asks again on a press', async (_, answer) => {
    script[OPTIONS] = [answer(), answer(), answer()];
    const app = await challenged();
    expect(app.view()).toBe('checking');
    expect(app.alert()).toBe(T.problem.network);
    script[OPTIONS] = [];
    await app.press(T.tryAgain);
    expect(app.view()).toBe('code');
  });
});

describe('code and backup code', () => {
  it('the right code forgets the session before and goes on; nothing is kept', async () => {
    const app = await challenged();
    const { queryClient } = await import('../src/api.ts');
    queryClient.setQueryData(['records', 'of the person before'], 1);
    script[TOTP] = [good()];
    await app.fill('٤٨٢ ۹۱۵');
    fake.session = 'full';
    await app.submit();
    await settle();
    expect(calls(TOTP).map((c) => c.body)).toEqual([{ code: APP_CODE }]);
    expect(app.at()).toBe('/billing?x=1');
    expect(app.router.state.location.state).not.toHaveProperty('secondFactor');
    expect(queryClient.getQueryData(['records', 'of the person before'])).toBeUndefined();
    expectNothingKept(app);
  });

  it('a backup code is sent as it was given: only spaces and the hyphen change', async () => {
    const app = await challenged();
    await app.press(T.useBackup);
    expect(app.view()).toBe('backup');
    const field = app.field();
    expect(field?.getAttribute('autocomplete')).toBe('off');
    expect(field?.getAttribute('autocapitalize')).toBe('none');
    script[BACKUP_CODE] = [no(401, 'INVALID_BACKUP_CODE'), no(409, 'X'), good()];
    await app.enter(' aB0dE fG0hJ ');
    expect(app.alert()).toBe(T.problem.wrongBackup);
    expect(app.field()?.value).toBe('');
    await app.enter('aB0dEfG0hJ');
    expect(app.view()).toBe('backup');
    expect(app.alert()).toBe(T.problem.general);
    fake.session = 'full';
    await app.enter(BACKUP);
    expect(calls(BACKUP_CODE).map((c) => c.body)).toEqual([1, 2, 3].map(() => ({ code: BACKUP })));
    expect(app.at()).toBe('/billing?x=1');
    expectNothingKept(app);
  });

  it('back from the backup code to the app, and a new start', async () => {
    const app = await challenged();
    await app.press(T.useBackup);
    await app.fill(BACKUP);
    await app.press(T.useApp);
    expect(app.view()).toBe('code');
    expect(app.field()?.value).toBe('');
    await app.press(T.startAgain);
    expect(app.at()).toBe(`/login?next=${encodeURIComponent('/billing?x=1')}`);
    expect(app.router.state.location.state).not.toHaveProperty('secondFactor');
  });

  it('a wrong code stays: empty, focused, announced and never in the words of the server', async () => {
    const app = await challenged();
    script[TOTP] = [no(401, 'INVALID_CODE')];
    await app.enter(APP_CODE);
    const field = app.field();
    expect(app.view()).toBe('code');
    expect(app.alert()).toBe(T.problem.wrongCode);
    expect(field?.value).toBe('');
    expect(document.activeElement).toBe(field);
    expect(field?.getAttribute('aria-invalid')).toBe('true');
    const described = field?.getAttribute('aria-describedby');
    expect(app.host.querySelector(`#${described}`)?.textContent).toBe(T.problem.wrongCode);
    expect(app.host.textContent).not.toContain('SERVER TEXT');
  });

  it.each([
    ['expired', 401, 'INVALID_TWO_FACTOR_COOKIE'],
    ['expired', 401, undefined],
    ['expired', 403, 'sign_in_again'],
    ['expired', 403, 'policy_changed'],
    ['expired', 409, 'X'],
    // The right code with the wrong status is no wrong code.
    ['expired', 400, 'INVALID_CODE'],
    ['tooMany', 400, 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE'],
    ['locked', 429, 'ACCOUNT_TEMPORARILY_LOCKED'],
    ['networkRefused', 403, 'NETWORK_NOT_ALLOWED'],
  ])('ends with the text "%s" for %i %s', async (why, status, code) => {
    const app = await challenged();
    script[TOTP] = [no(status, code)];
    await app.enter(APP_CODE);
    expect(app.view()).toBe('ended');
    expect(app.host.textContent).toContain(T.ended[why]);
    expect(app.host.textContent).not.toContain('SERVER TEXT');
    expect(document.activeElement).toBe(app.host.querySelector('h1'));
    await app.press(T.signInAgain);
    expect(app.at()).toBe(`/login?next=${encodeURIComponent('/billing?x=1')}`);
  });

  it('a 404 is "unavailable"', async () => {
    const app = await challenged();
    script[TOTP] = [no(404)];
    await app.enter(APP_CODE);
    expect(app.view()).toBe('unavailable');
  });

  it('TOTP_NOT_ENABLED leads to the backup code, with a text of its own', async () => {
    const app = await challenged();
    script[TOTP] = [no(400, 'TOTP_NOT_ENABLED')];
    await app.enter(APP_CODE);
    expect(app.view()).toBe('backup');
    expect(app.host.textContent).toContain(T.hint.backupOnly);
  });

  it('a 429 without a code turns the button off for as long as the server says', async () => {
    const app = await challenged();
    script[TOTP] = [no(429, undefined, { 'x-retry-after': '7' })];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const turn = () => act(async () => void (await vi.advanceTimersByTimeAsync(1)));
    await app.fill(APP_CODE);
    await app.submit();
    await turn();
    expect(app.view()).toBe('code');
    expect(app.alert()).toBe(T.problem.wait_other.replace('{{count}}', '7'));
    expect(app.button(en.auth.signIn)?.disabled).toBe(true);
    await app.submit();
    await turn();
    expect(calls(TOTP)).toHaveLength(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(6_900)));
    expect(app.button(en.auth.signIn)?.disabled).toBe(true);
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    expect(app.button(en.auth.signIn)?.disabled).toBe(false);
    expect(app.alert()).toBeNull();
  });

  it('a lost answer asks who is here: signed in goes on', async () => {
    const app = await challenged();
    script[TOTP] = [OFFLINE()];
    fake.session = 'full';
    await app.enter(APP_CODE);
    expect(app.at()).toBe('/billing?x=1');
  });

  it('a lost answer without a session stays for one more try, the second says "later"', async () => {
    const app = await challenged();
    script[TOTP] = [no(502), OFFLINE(), no(401, 'INVALID_CODE'), no(500)];
    await app.enter(APP_CODE);
    expect(app.view()).toBe('code');
    expect(app.alert()).toBe(T.problem.network);
    script[OPTIONS] = [OFFLINE()];
    await app.enter(APP_CODE);
    expect(app.alert()).toBe(T.problem.later);
    // An answer in between starts the count again.
    await app.enter(APP_CODE);
    await app.enter(APP_CODE);
    expect(app.alert()).toBe(T.problem.network);
  });

  it('a build too old for the server offers the reload and ends nothing', async () => {
    const app = await challenged();
    let offered = 0;
    app.onAppEvent('refresh-required', () => {
      offered += 1;
    });
    const said = () => app.host.querySelector('form [role="alert"]')?.textContent;
    script[TOTP] = [before(409, 'REFRESH_REQUIRED')];
    await app.enter(APP_CODE);
    expect([offered, app.view(), said()]).toEqual([1, 'code', T.problem.network]);
    await app.press(T.useBackup);
    script[BACKUP_CODE] = [before(409, 'REFRESH_REQUIRED')];
    script[OPTIONS] = [before(409, 'REFRESH_REQUIRED')];
    await app.enter(BACKUP);
    // Once for the code, once for the question who is here.
    expect([offered, app.view(), said()]).toEqual([3, 'backup', T.problem.later]);
  });

  it.each([
    ['TENANT_BUSY', { 'retry-after': '7' }],
    ['RATE_LIMITED', { 'x-retry-after': '7', 'retry-after': '900' }],
  ])('a busy server (%s) is a wait, not the end of the sign-in', async (code, headers) => {
    const app = await challenged();
    script[TOTP] = [before(429, code, headers)];
    await app.enter(APP_CODE);
    expect(app.view()).toBe('code');
    expect(app.alert()).toBe(T.problem.wait_other.replace('{{count}}', '7'));
  });

  it('what is typed is never in the markup of the page', async () => {
    const app = await challenged();
    await app.fill(APP_CODE);
    expect(app.field()?.value).toBe(APP_CODE);
    expect(app.host.innerHTML).not.toContain(APP_CODE);
  });

  it('a double press sends one code', async () => {
    const app = await challenged();
    script[TOTP] = [no(401, 'INVALID_CODE'), no(401, 'INVALID_CODE')];
    await app.fill(APP_CODE);
    await act(async () => {
      for (let k = 0; k < 2; k++) {
        app.host
          .querySelector('form')
          ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
    });
    await settle();
    expect(calls(TOTP)).toHaveLength(1);
  });

  it('an empty field sends nothing', async () => {
    const app = await challenged();
    await app.enter('   ');
    expect(calls(TOTP)).toHaveLength(0);
  });
});

describe('setting an authenticator up', () => {
  it('mounting asks for no secret; a double press asks once', async () => {
    fake.session = 'pending';
    const app = await open();
    expect(calls(ENABLE)).toHaveLength(0);
    script[ENABLE] = [enrolment(), enrolment()];
    await act(async () => {
      app.button(T.setUp)?.click();
      app.button(T.setUp)?.click();
    });
    await settle();
    expect(calls(ENABLE).map((c) => c.body)).toEqual([{ issuer: en.common.brand }]);
    expect(app.view()).toBe('scan');
  });

  it('shows the QR code and the key, and names the secret in no attribute', async () => {
    const app = await scanning();
    const svg = app.host.querySelector('svg[role="img"]') as SVGElement;
    const code = qrcode(0, 'M');
    code.addData(URI);
    code.make();
    const size = code.getModuleCount();
    const dark = new Set(
      [
        ...(svg.querySelector('path')?.getAttribute('d') ?? '').matchAll(/M(\d+),(\d+)h1v1h-1z/g),
      ].map(([, x, y]) => `${Number(y) - 4},${Number(x) - 4}`),
    );
    const wanted = new Set<string>();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) if (code.isDark(r, c)) wanted.add(`${r},${c}`);
    }
    expect(dark).toEqual(wanted);
    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${size + 8} ${size + 8}`);
    expect(svg.querySelector('title')).toBeNull();
    for (const element of [document.documentElement, ...document.querySelectorAll('*')]) {
      for (const { name, value } of element.attributes) {
        expect(`${name}=${value}`).not.toMatch(new RegExp(`${SECRET}|otpauth|acme\\.test`));
      }
    }
    const key = app.host.querySelector('code');
    expect(key?.textContent).toBe(SECRET);
    expect(key?.children).toHaveLength(8);
    expect(key?.getAttribute('dir')).toBe('ltr');
    expect(key?.closest('[translate="no"]')).not.toBeNull();
    expect(app.host.textContent).not.toContain('mia');
    expect(app.host.textContent).toContain(T.hint.oldEntry);
    expect(document.activeElement).toBe(app.host.querySelector('h1'));
    expectNothingKept(app);
  });

  it('someone who does not know the password can sign in another way', async () => {
    fake.session = 'pending';
    script[ENABLE] = [no(400, 'INVALID_PASSWORD')];
    const app = await open();
    await app.press(T.setUp);
    expect(app.view()).toBe('password');
    await app.press(T.startAgain);
    expect(app.at()).toBe(`/login?next=${encodeURIComponent('/billing?x=1')}`);
  });

  it('a person with a password is asked for it, and it is kept nowhere', async () => {
    fake.session = 'pending';
    script[ENABLE] = [no(400, 'INVALID_PASSWORD'), no(400, 'INVALID_PASSWORD'), enrolment()];
    const app = await open();
    await app.press(T.setUp);
    expect(app.view()).toBe('password');
    expect(app.alert()).toBeNull();
    expect(app.field()?.type).toBe('password');
    expect(app.field()?.maxLength).toBe(128);
    await app.enter('wrong');
    expect(app.view()).toBe('password');
    expect(app.alert()).toBe(T.problem.wrongPassword);
    expect(app.field()?.value).toBe('');
    await app.enter(PASSWORD);
    expect(app.view()).toBe('scan');
    expect(app.field()?.value).toBe('');
    expect(calls(ENABLE).at(-1)?.body).toEqual({ issuer: en.common.brand, password: PASSWORD });
    expect(app.host.innerHTML).not.toContain(PASSWORD);
    expectNothingKept(app);
  });

  it.each([
    [400, 'TOTP_ALREADY_ENABLED', 'elsewhere'],
    [403, 'SIGNIN_REQUIRED', 'expired'],
    [403, 'NETWORK_NOT_ALLOWED', 'networkRefused'],
  ])('%i %s at the start ends', async (status, code, why) => {
    fake.session = 'pending';
    script[ENABLE] = [no(status, code)];
    const app = await open();
    await app.press(T.setUp);
    expect(app.view()).toBe('ended');
    expect(app.host.textContent).toContain(T.ended[why]);
  });

  it('a 404, a lost and an unreadable answer at the start', async () => {
    fake.session = 'pending';
    script[ENABLE] = [no(500), enrolment({ backupCodes: undefined }), no(404)];
    const app = await open();
    await app.press(T.setUp);
    expect([app.view(), app.alert()]).toEqual(['intro', T.problem.network]);
    await app.press(T.setUp);
    expect([app.view(), app.alert()]).toEqual(['intro', T.problem.later]);
    expect(FakeChannel.sent).toEqual([]);
    await app.press(T.setUp);
    expect(app.view()).toBe('unavailable');
  });

  it('the right first code shows the ten codes and then goes on', async () => {
    const app = await withCodes();
    expect([...app.host.querySelectorAll('ol li')].map((li) => li.textContent)).toEqual(CODES);
    expect(app.host.innerHTML).not.toContain(SECRET);
    const go = app.button(T.continue);
    expect(go?.disabled).toBe(true);
    expect(app.host.querySelector(`#${go?.getAttribute('aria-describedby')}`)?.textContent).toBe(
      T.tickFirst,
    );
    await app.tick();
    await app.press(T.continue);
    expect(app.at()).toBe('/billing?x=1');
    expectNothingKept(app);
  });

  it('copies and downloads only on a press, without added spaces', async () => {
    const written: string[] = [];
    vi.stubGlobal('navigator', {
      ...{ onLine: true, userAgent: navigator.userAgent, language: 'en' },
      clipboard: { writeText: async (text: string) => void written.push(text) },
    });
    const blobs: Blob[] = [];
    const revoked: string[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return 'blob:codes';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url));
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
      expect(revoked).toEqual([]);
    });
    const app = await scanning();
    await app.press(T.copyKey);
    expect(written).toEqual([SECRET]);
    expect(app.host.querySelector('[role="status"]')?.textContent).toBe(T.copied);
    script[TOTP] = [good()];
    await app.enter(APP_CODE);
    expect([written.length, blobs.length]).toEqual([1, 0]);
    await app.press(T.copyCodes);
    expect(written[1]).toBe(`${CODES.join('\n')}\n`);
    await app.press(T.download);
    expect(await blobs[0]?.text()).toBe(`${CODES.join('\n')}\n`);
    expect(clicked).toEqual(['backup-codes.txt']);
    // Not at once: a browser may still be reading it.
    expect(revoked).toEqual([]);
    await vi.waitFor(() => expect(revoked).toEqual(['blob:codes']), 3_000);
    expect(app.view()).toBe('codes');
  });
});

describe('a first code whose answer is lost or refused never costs the backup codes', () => {
  const shown = (app: App) =>
    [...app.host.querySelectorAll('ol li')].map((li) => li.textContent).join() === CODES.join();

  it.each([
    ['no answer', OFFLINE],
    ['a 500', () => no(500)],
    ['policy_changed', () => no(403, 'policy_changed')],
    ['a gone cookie', () => no(401)],
    ['a 404', () => no(404)],
  ])('%s: signed in shows the codes, a lost sign-in too, pending stays', async (_, answer) => {
    for (const session of ['full', 'none', 'pending'] as const) {
      const app = await scanning();
      script[TOTP] = [answer()];
      fake.session = session;
      await app.enter(APP_CODE);
      if (session === 'pending') {
        expect(app.view()).toBe('scan');
        expect(app.host.querySelector('code')?.textContent).toBe(SECRET);
        expect(app.alert()).not.toBeNull();
      } else {
        expect(app.view()).toBe('codes');
        expect(shown(app)).toBe(true);
        await app.tick();
        if (session === 'none') {
          expect(app.alert()).toBe(T.ended.maybeSetUp);
          await app.press(T.signInAgain);
          expect(app.at()).toBe(`/login?next=${encodeURIComponent('/billing?x=1')}`);
        } else {
          await app.press(T.continue);
          expect(app.at()).toBe('/billing?x=1');
        }
      }
      expectNothingKept(app);
      await unmount();
      vi.resetModules();
    }
  });

  it('a busy server is asked who is here too, and the wait is said when nothing was done', async () => {
    const app = await scanning();
    script[TOTP] = [before(429, 'TENANT_BUSY', { 'retry-after': '7' })];
    await app.enter(APP_CODE);
    expect(app.view()).toBe('scan');
    expect(app.alert()).toBe(T.problem.wait_other.replace('{{count}}', '7'));
    await unmount();
    vi.resetModules();
    const other = await scanning();
    script[TOTP] = [before(429, 'TENANT_BUSY')];
    fake.session = 'full';
    await other.enter(APP_CODE);
    expect(shown(other)).toBe(true);
  });

  it('no sign-in under way any more: nothing was set up, so no codes that never worked', async () => {
    const app = await scanning();
    script[TOTP] = [no(401, 'INVALID_TWO_FACTOR_COOKIE')];
    fake.session = 'none';
    await app.enter(APP_CODE);
    expect(app.view()).toBe('ended');
    expect(app.host.textContent).toContain(T.ended.expired);
    expect(app.host.textContent).not.toContain(CODES[0]);
  });

  it('nobody to ask either: keeps the secret and the codes, and asks again on a press', async () => {
    const app = await scanning();
    script[TOTP] = [OFFLINE()];
    script[OPTIONS] = [OFFLINE(), no(503)];
    await app.enter(APP_CODE);
    expect([app.view(), app.alert()]).toEqual(['scan', T.problem.network]);
    expect(app.host.querySelector('code')?.textContent).toBe(SECRET);
    await app.press(T.tryAgain);
    expect(app.view()).toBe('scan');
    fake.session = 'full';
    await app.press(T.tryAgain);
    expect(shown(app)).toBe(true);
    expect(calls(TOTP)).toHaveLength(1);
  });

  it.each([
    ['INVALID_CODE', () => no(401, 'INVALID_CODE')],
    ['a gone cookie', () => no(401, 'INVALID_TWO_FACTOR_COOKIE')],
    ['too many calls', () => no(429)],
    ['NETWORK_NOT_ALLOWED', () => no(403, 'NETWORK_NOT_ALLOWED')],
  ])(
    'the try after an unanswered one is refused with %s: asks before it believes it',
    async (_, answer) => {
      const app = await scanning();
      script[TOTP] = [OFFLINE(), answer()];
      await app.enter(APP_CODE);
      expect(app.view()).toBe('scan');
      fake.session = 'none';
      await app.enter(APP_CODE);
      expect(app.view()).toBe('codes');
      expect(shown(app)).toBe(true);
    },
  );

  it('a wrong code after an unanswered one, still pending, is a wrong code', async () => {
    const app = await scanning();
    script[TOTP] = [OFFLINE(), no(401, 'INVALID_CODE')];
    await app.enter(APP_CODE);
    await app.enter(APP_CODE);
    expect([app.view(), app.alert()]).toEqual(['scan', T.problem.wrongCode]);
  });

  it('a wrong code and a 429 stay; a refused network ends; none of them asks', async () => {
    const app = await scanning();
    const before = calls(OPTIONS).length;
    script[TOTP] = [no(401, 'INVALID_CODE'), no(429, undefined, { 'x-retry-after': '1' })];
    await app.enter(APP_CODE);
    expect([app.view(), app.alert()]).toEqual(['scan', T.problem.wrongCode]);
    await app.enter(APP_CODE);
    expect([app.view(), app.alert()]).toEqual([
      'scan',
      T.problem.wait_one.replace('{{count}}', '1'),
    ]);
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 1_100))));
    script[TOTP] = [no(403, 'NETWORK_NOT_ALLOWED')];
    await app.enter(APP_CODE);
    expect(app.view()).toBe('ended');
    expect(app.host.textContent).toContain(T.ended.networkRefused);
    expect(calls(OPTIONS)).toHaveLength(before);
  });
});

describe('leaving the codes', () => {
  const unload = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const back = async () => {
    await act(async () => window.history.back());
    await settle();
  };

  it('Back is refused until the box is ticked, with an alert at the box', async () => {
    const app = await withCodes();
    await back();
    expect(app.view()).toBe('codes');
    expect(app.at()).toBe(HERE);
    expect(window.location.pathname).toBe(PAGE);
    expect(app.alert()).toBe(T.saveFirst);
    const box = app.host.querySelector('#second-factor-saved');
    expect(document.activeElement).toBe(box);
    expect(app.host.querySelector(`#${box?.getAttribute('aria-describedby')}`)?.textContent).toBe(
      T.saveFirst,
    );
    await app.tick();
    expect(app.alert()).toBeNull();
    await back();
    expect(app.router.state.location.pathname).toBe('/signup');
  });

  it('closing or reloading asks until the box is ticked, and not after', async () => {
    const app = await withCodes();
    expect(unload()).toBe(true);
    await app.tick();
    expect(unload()).toBe(false);
    await app.tick();
    expect(unload()).toBe(true);
  });

  it('Back and a reload are held while the answer to the first code is on its way', async () => {
    const app = await scanning();
    let answer: (res: Response) => void = () => {};
    script[TOTP] = [new Promise((resolve) => (answer = resolve))];
    expect(unload()).toBe(false);
    await app.fill(APP_CODE);
    await app.submit();
    expect(unload()).toBe(true);
    await back();
    expect([app.view(), window.location.pathname]).toEqual(['scan', PAGE]);
    await act(async () => answer(good()));
    await settle();
    expect(app.view()).toBe('codes');
  });

  it('no other state holds anybody back', async () => {
    const app = await scanning();
    expect(unload()).toBe(false);
    await back();
    expect(app.router.state.location.pathname).toBe('/signup');
  });

  it('an ended session elsewhere does not take the codes away', async () => {
    const app = await withCodes();
    await act(async () => app.emitAppEvent('unauthenticated'));
    await settle();
    expect(app.view()).toBe('codes');
  });
});

describe('the browser leaves the page and comes back', () => {
  const fire = async (type: 'pagehide' | 'pageshow', persisted: boolean) => {
    window.dispatchEvent(Object.assign(new Event(type), { persisted }));
  };

  it('`pagehide` takes the secrets off the screen at once; a kept page asks again', async () => {
    const steps: [() => Promise<App>, string][] = [
      [scanning, SECRET],
      [withCodes, CODES[0] as string],
    ];
    for (const [make, secret] of steps) {
      const app = await make();
      expect(app.host.textContent).toContain(secret);
      await act(async () => {
        await fire('pagehide', true);
        expect(app.host.innerHTML).not.toContain(secret);
        expect(app.view()).toBe('checking');
      });
      const before = calls(OPTIONS).length;
      await act(async () => fire('pageshow', false));
      await settle();
      expect(calls(OPTIONS)).toHaveLength(before);
      await act(async () => fire('pageshow', true));
      await settle();
      expect(calls(OPTIONS)).toHaveLength(before + 1);
      // Not yet set up starts over; set up goes on, without the codes.
      if (make === scanning) expect(app.view()).toBe('intro');
      else expect(app.at()).toBe('/billing?x=1');
      await unmount();
      vi.resetModules();
    }
  });

  it('typed text goes too, and an answer under way changes nothing any more', async () => {
    const app = await challenged();
    let answer: (res: Response) => void = () => {};
    script[TOTP] = [new Promise((resolve) => (answer = resolve))];
    await app.fill(APP_CODE);
    await app.submit();
    await act(async () => fire('pagehide', true));
    expect(app.host.innerHTML).not.toContain(APP_CODE);
    await act(async () => answer(good()));
    await settle();
    expect(app.view()).toBe('checking');
    expect(app.at()).toBe(HERE);
    await act(async () => fire('pageshow', true));
    await settle();
    expect(app.view()).toBe('code');
    expect(app.field()?.value).toBe('');
  });
});

describe('two tabs', () => {
  it('a new secret is told to the other tabs with one word, only once it exists', async () => {
    fake.session = 'pending';
    script[ENABLE] = [no(400, 'INVALID_PASSWORD'), enrolment()];
    const app = await open();
    await app.press(T.setUp);
    expect(FakeChannel.sent).toEqual([]);
    await app.enter(PASSWORD);
    expect(FakeChannel.sent).toEqual(['started']);
  });

  it('a tab at its QR code drops its dead secret and says why', async () => {
    const app = await scanning();
    const other = new FakeChannel('erp-second-factor');
    await act(async () => other.postMessage('something else'));
    expect(app.view()).toBe('scan');
    await act(async () => other.postMessage('started'));
    expect(app.view()).toBe('intro');
    expect(app.alert()).toBe(T.otherTab);
    expect(app.host.innerHTML).not.toContain(SECRET);
    script[ENABLE] = [enrolment()];
    await app.press(T.setUp);
    expect(app.view()).toBe('scan');
  });

  it('a tab that shows its codes keeps them', async () => {
    const app = await withCodes();
    await act(async () => new FakeChannel('erp-second-factor').postMessage('started'));
    expect(app.view()).toBe('codes');
  });
});

describe("a set-up of one's own free will (`setup=1`)", () => {
  const OWN = `${HERE}&setup=1`;
  const enrolled = () => {
    fake.account = { id: 'u1', email: 'mia@acme.test', twoFactorEnabled: true };
  };
  const codesOf = (app: App) =>
    [...app.host.querySelectorAll('ol li')].map((li) => li.textContent).join();

  /** Signed in with a full session, at the QR code. */
  async function scanningOwn(): Promise<App> {
    fake.session = 'full';
    script[ENABLE] = [enrolment()];
    const app = await open(OWN);
    expect(app.view()).toBe('intro');
    await app.press(T.setUp);
    expect(app.view()).toBe('scan');
    return app;
  }

  it('a full session stays, sees whose account it is, and may leave it', async () => {
    fake.session = 'full';
    const app = await open(OWN);
    expect([app.view(), app.at()]).toEqual(['intro', OWN]);
    expect(app.host.textContent).toContain(T.hint.introOwn);
    expect(app.host.textContent).not.toContain(T.hint.intro);
    expect(app.host.querySelector('bdi')?.textContent).toBe('mia@acme.test');
    expect(calls(ENABLE)).toHaveLength(0);
    await app.press(T.notNow);
    expect(app.at()).toBe('/billing?x=1');
  });

  it('shows the codes to the end, then goes on', async () => {
    const app = await scanningOwn();
    script[TOTP] = [good()];
    await app.enter(APP_CODE);
    enrolled();
    expect(app.view()).toBe('codes');
    expect(codesOf(app)).toBe(CODES.join());
    expect(app.button(T.continue)?.disabled).toBe(true);
    await app.tick();
    await app.press(T.continue);
    expect(app.at()).toBe('/billing?x=1');
    expectNothingKept(app);
  });

  it('a reload before the first code starts over; after it, the page says it is done', async () => {
    await scanningOwn();
    await unmount();
    vi.resetModules();
    expect((await open(OWN)).view()).toBe('intro');
    await unmount();
    vi.resetModules();
    enrolled();
    const app = await open(OWN);
    expect([app.view(), app.at()]).toEqual(['already', OWN]);
    expect(app.host.querySelector('h1')?.textContent).toBe(T.title.already);
    expect(app.button(T.setUp)).toBeUndefined();
    await app.press(T.back);
    expect(app.at()).toBe('/billing?x=1');
  });

  it('a lost answer to the first code never skips the codes, nor shows any that do not work', async () => {
    const app = await scanningOwn();
    script[TOTP] = [OFFLINE(), OFFLINE(), OFFLINE()];
    // Not set up: the session is as full as before, which says nothing.
    await app.enter(APP_CODE);
    expect([app.view(), app.alert()]).toEqual(['scan', T.problem.network]);
    expect(codesOf(app)).toBe('');
    // Nobody to ask: it waits for an answer.
    script[SESSION] = [no(503)];
    await app.enter(APP_CODE);
    expect(app.view()).toBe('scan');
    enrolled();
    await app.press(T.tryAgain);
    expect(app.view()).toBe('codes');
    expect(codesOf(app)).toBe(CODES.join());
    expect(app.alert()).toBeNull();
    expectNothingKept(app);
  });

  it('a lost answer at the start keeps the page', async () => {
    fake.session = 'full';
    script[ENABLE] = [OFFLINE()];
    const app = await open(OWN);
    await app.press(T.setUp);
    expect([app.view(), app.alert()]).toEqual(['intro', T.problem.network]);
  });

  it('a sign-in that is not recent enough is told so, and signs in although a session is there', async () => {
    fake.session = 'full';
    script[ENABLE] = [no(403, 'SIGNIN_REQUIRED')];
    const app = await open(OWN);
    await app.press(T.setUp);
    expect(app.view()).toBe('ended');
    expect(app.host.textContent).toContain(T.ended.tooOld);
    await app.press(T.signInAgain);
    expect(app.at()).toBe(`/login?next=${encodeURIComponent('/billing?x=1')}&again=1`);
    expect(app.host.querySelector('#email')).not.toBeNull();
    await unmount();
    vi.resetModules();
    const late = await scanningOwn();
    script[TOTP] = [no(403, 'SIGNIN_REQUIRED')];
    await late.enter(APP_CODE);
    expect(late.view()).toBe('ended');
    expect(late.host.textContent).toContain(T.ended.tooOld);
  });

  it('somebody else signed in meanwhile: nothing is set up for them', async () => {
    fake.session = 'full';
    const app = await open(OWN);
    fake.account = { id: 'u2', email: 'leo@acme.test', twoFactorEnabled: false };
    await app.press(T.setUp);
    expect(app.view()).toBe('ended');
    expect(calls(ENABLE)).toHaveLength(0);
  });

  it('where there are no authenticators it says so and leads back', async () => {
    fake.session = 'full';
    script[OPTIONS] = [1, 2, 3].map(() => json(200, { session: 'full', authenticator: false }));
    const app = await open(OWN);
    expect(app.view()).toBe('unavailable');
    expect(app.host.textContent).toContain(T.unavailableOwn);
    await app.press(T.back);
    expect(app.at()).toBe('/billing?x=1');
  });

  it("nobody signed in goes to sign in; one who must set it up sees today's page", async () => {
    const app = await open(OWN);
    expect(app.at()).toBe(`/login?next=${encodeURIComponent('/billing?x=1')}`);
    await unmount();
    vi.resetModules();
    fake.session = 'pending';
    const other = await open(OWN);
    expect(other.view()).toBe('intro');
    expect(other.host.textContent).toContain(T.hint.intro);
    expect(other.button(T.notNow)).toBeUndefined();
  });
});
