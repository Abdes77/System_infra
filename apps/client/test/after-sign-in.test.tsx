// Where a person arrives after signing in (`src/after-sign-in.ts`, the guard of `src/router.tsx`,
// the listener of `views/root.tsx`, `/login` and the picker): the page asked for is kept and
// reached, a session of the platform address leads nobody in unasked, and a workspace that does not
// open says why. The real router and the real API client run against a fake server behind `fetch`.
// Each case loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SigninSearch } from '../src/next-path.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Person {
  id: string;
  email: string;
}
const MIA: Person = { id: 'u-mia', email: 'mia@acme.test' };
const LEO: Person = { id: 'u-leo', email: 'leo@acme.test' };
const HOST = 'acme.ws.localhost';
const WORKSPACE = { tenantId: 't1', host: HOST, name: 'Acme' };

type Refusal = [status: number, code: string, data?: unknown];
const fake = vi.hoisted(() => ({ app: false }));
/** The server, as far as these pages ask it. */
const server = {
  /** Whose session the browser has here; `pending`: it lacks the second factor. */
  session: null as Person | null,
  pending: false,
  /** Who signs in with the emailed code; null: the person has an authenticator (a challenge). */
  signsIn: MIA as Person | null,
  workspace: WORKSPACE as typeof WORKSPACE | null,
  workspaceMethods: ['email-code'] as string[] | null,
  /** The options route does not answer. */
  silent: false,
  /** The server does not say whose session it is. */
  unnamed: false,
  handoff: null as Refusal | null,
  /** The first factors of the session that asks; null: the list cannot be read. */
  used: ['email-code'] as string[] | null,
  /** Runs before an answer to a procedure. */
  before: null as ((procedure: string) => Promise<void> | void) | null,
};
let asked: { path: string; body: unknown }[] = [];
const calls = (path: string) => asked.filter((a) => a.path === path);

vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.app,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const REFUSED = en.auth.workspaceRefused;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key] ?? '');

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refuse = ([status, code, data]: Refusal) =>
  json({ json: { defined: true, code, status, message: code, data } }, status);

async function procedure(name: string): Promise<Response> {
  await server.before?.(name);
  if (name === 'branding/get') return json({ json: { name: 'Acme', logoUrl: null } });
  if (!server.session) return refuse([401, 'UNAUTHENTICATED']);
  if (server.pending) return refuse([403, 'SIGNIN_REQUIRED', { reason: 'second-factor' }]);
  switch (name) {
    case 'me/get':
      // A locked workspace: its one page needs no configuration.
      return json({ json: { user: server.session, locked: true, features: [], grants: {} } });
    case 'tenants/mine':
      return json({ json: { tenants: [{ id: 't1', name: 'Acme', host: HOST }] } });
    case 'tenants/handoff':
      if (server.handoff) return refuse(server.handoff);
      return json({ json: { url: `https://${HOST}/api/handoff/redeem?token=x` } });
    case 'signin/devices':
      if (!server.used) return refuse([500, 'INTERNAL_SERVER_ERROR']);
      return json({
        json: {
          devices: [
            { id: 's0', current: false, methods: ['passkey'] },
            { id: 's1', current: true, methods: server.used },
          ],
        },
      });
  }
  return refuse([404, 'NOT_FOUND']);
}

async function fetchFake(input: unknown, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : null;
  const { pathname: path, search } = new URL(request?.url ?? String(input), 'http://localhost');
  const text = request ? await request.clone().text() : init?.body ? String(init.body) : '';
  asked.push({ path: path + search, body: text ? JSON.parse(text) : undefined });
  if (path.startsWith('/api/rpc/')) return procedure(path.slice('/api/rpc/'.length));
  switch (path) {
    case '/api/auth/get-session':
      if (server.unnamed) return json({}, 503);
      return json(server.session && { session: { id: 's1', token: 'raw' }, user: server.session });
    case '/api/auth/sign-in/email-otp':
      server.session = server.signsIn;
      return json(server.signsIn ? { token: 'raw' } : { twoFactorRedirect: true });
    case '/api/auth/sign-out':
      server.session = null;
      return json({ success: true });
    case '/api/signin/options':
      if (server.silent) return json({}, 503);
      return json({
        ...{ methods: ['email-code'], remember: false, authenticator: true },
        session: server.session ? (server.pending ? 'pending' : 'full') : 'none',
        workspace: fake.app && search ? server.workspace : null,
        workspaceMethods: server.workspaceMethods,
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

async function open(
  path: string,
  options: { state?: unknown; seed?: (app: typeof import('../src/api.ts')) => void } = {},
) {
  window.history.replaceState(options.state ?? null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const app = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  options.seed?.(app);
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host, destroy: router.history.destroy };
  /** Every address the app was at. */
  const visited: string[] = [];
  router.history.subscribe(({ location }) => visited.push(location.href));
  await act(async () => {
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: app.queryClient },
          createElement(RouterProvider, { router }),
        ),
      ),
    );
  });
  await settle();
  const type = async (selector: string, value: string) => {
    const input = host.querySelector<HTMLInputElement>(selector);
    if (!input) throw new Error(`no ${selector} in: ${host.textContent}`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settle();
  };
  const signIn = async () => {
    await type('#email', 'a@b.c');
    await type('#code', '123456');
  };
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === label);
  const press = async (label: string) => {
    const b = button(label);
    if (!b) throw new Error(`no button "${label}" in: ${host.textContent}`);
    await act(async () => b.click());
    await settle();
  };
  const go = async (href: string) => {
    await act(async () => router.history.push(href));
    await settle();
  };
  const at = () => router.state.location.href;
  const kept = () => router.state.location.state.signinNext;
  const alert = () => host.querySelector('[role="alert"]')?.textContent ?? null;
  return { ...app, host, router, visited, signIn, button, press, go, at, kept, alert };
}
type App = Awaited<ReturnType<typeof open>>;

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
  await import('../src/views/login-second-factor.tsx');
  await import('../src/views/picker.tsx');
}, 30_000);

let assign: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetModules();
  globals();
  fake.app = false;
  Object.assign(server, {
    ...{ session: null, pending: false, signsIn: MIA, silent: false, unnamed: false },
    ...{ workspace: WORKSPACE, workspaceMethods: ['email-code'] },
    ...{ handoff: null, used: ['email-code'], before: null },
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

/** Where the browser was sent, on the scheme and port of this address. */
const left = () => assign.mock.calls.map(([url]: unknown[]) => String(url));
const elsewhere = (path: string) => {
  const { protocol, port } = window.location;
  return `${protocol}//${HOST}${port ? `:${port}` : ''}${path}`;
};
const REDEEM = '/api/handoff/redeem?token=x';
const ID = '0190f200-0000-7000-8000-00000000abcd';
const WANTED = '/p/7?view=a%2Fb&x=1#row';

describe('a page asked for without a session', () => {
  it('is reached after signing in, and the address does not name it', async () => {
    const app = await open(WANTED);
    expect([app.at(), app.kept()]).toEqual(['/login', WANTED]);
    // In the browser's own entry, so a reload keeps it.
    expect(window.history.state).toMatchObject({ signinNext: WANTED });
    await app.signIn();
    expect(app.visited).toContain(WANTED);
    expect(app.visited).not.toContain('/');
  });

  it('is kept with a slow answer, whose refusal the listener hears first', async () => {
    let answer = () => {};
    const slow = new Promise<void>((resolve) => (answer = resolve));
    server.before = (name) => (name === 'me/get' ? slow : undefined);
    const app = await open(WANTED);
    expect(app.at()).toBe(WANTED);
    await act(async () => answer());
    await settle();
    expect([app.at(), app.kept()]).toEqual(['/login', WANTED]);
  });

  it('is kept after a start from the copy on the device, which no server confirmed', async () => {
    const app = await open('/billing?x=1', {
      seed: ({ queryClient }) =>
        queryClient.setQueryData(['me'], { user: MIA, locked: true, features: [], grants: {} }),
    });
    expect(app.at()).toBe('/billing?x=1');
    await act(async () => void app.api.me.get().catch(() => {}));
    await settle();
    expect([app.at(), app.kept()]).toEqual(['/login', '/billing?x=1']);
  });

  it('is not kept when a session that was confirmed here ends', async () => {
    server.session = MIA;
    const app = await open('/billing?x=1');
    expect(app.at()).toBe('/billing?x=1');
    server.session = null;
    await act(async () => void app.api.me.get().catch(() => {}));
    await settle();
    // But the payment page, by its path alone and for its person (`sharedNext`).
    expect([app.at(), app.kept()]).toEqual(['/login', '/billing']);
    expect(window.history.state).toMatchObject({ signinFor: MIA.id });
    // Nor by the guard, for a page asked for afterwards.
    await app.go(WANTED);
    expect([app.at(), app.kept()]).toEqual(['/login', undefined]);
    await app.signIn();
    expect(app.visited.filter((href) => href === WANTED)).toHaveLength(1);
    expect(app.at()).toBe('/billing');
  });

  it('is not kept after a sign-out, also of a session no server confirmed', async () => {
    const app = await open('/login');
    await act(async () => void (await app.signOut()));
    await app.go(WANTED);
    expect([app.at(), app.kept()]).toEqual(['/login', undefined]);
  });

  it('is not kept for the first page, which needs no word', async () => {
    const app = await open('/');
    expect([app.at(), app.kept()]).toEqual(['/login', undefined]);
  });

  it('a kept path that leads elsewhere is refused when it is read', async () => {
    const app = await open('/login', { state: { signinNext: '//evil.example' } });
    await app.signIn();
    expect(app.at()).toBe('/billing');
  });

  it('survives the second factor', async () => {
    server.signsIn = null;
    const app = await open(WANTED);
    await app.signIn();
    expect(app.at()).toBe(`/login/second-factor?next=${encodeURIComponent(WANTED)}`);
  });

  it('that was too long for the link to the platform is reached from `/`, once', async () => {
    server.session = MIA;
    const keep = () => sessionStorage.setItem('erp.signin.next', '/billing?long=1');
    keep();
    const app = await open('/');
    expect(app.at()).toBe('/billing?long=1');
    expect(sessionStorage.getItem('erp.signin.next')).toBeNull();
    // Whoever stands at the sign-in page of this tab next does not get it.
    await unmount();
    vi.resetModules();
    server.session = null;
    keep();
    const next = await open('/login');
    expect(sessionStorage.getItem('erp.signin.next')).toBeNull();
    await next.signIn();
    expect(next.at()).toBe('/billing');
  });
});

describe('the keys of the address', () => {
  it('`shared` leads to what was shared, before `next`, also with a session and a second factor', async () => {
    const link = `/login?shared=${ID}&next=%2Fp%2F1`;
    const first = await open(link);
    await first.signIn();
    expect(first.visited).toContain(`/shared/${ID}`);
    expect(first.visited).not.toContain('/p/1');
    await unmount();
    vi.resetModules();
    const again = await open(link);
    expect(again.visited).toContain(`/shared/${ID}`);
    await unmount();
    vi.resetModules();
    Object.assign(server, { session: null, signsIn: null });
    const challenged = await open(link);
    await challenged.signIn();
    expect(challenged.at()).toBe(`/login/second-factor?next=%2Fp%2F1&shared=${ID}`);
  });

  it.each(['again=1', 'error=provider_mismatch'])(
    '%s shows the page although a session exists; signing in goes on',
    async (key) => {
      server.session = MIA;
      const app = await open(`/login?next=%2Fbilling%3Fx%3D1&${key}`);
      expect(app.host.querySelector('#email')).not.toBeNull();
      await app.signIn();
      expect(app.at()).toBe('/billing?x=1');
    },
  );

  it('a workspace ignores `workspace`: a session goes on as always', async () => {
    server.session = MIA;
    const app = await open(`/login?workspace=${HOST}`);
    expect(app.at()).toBe('/billing');
    expect(left()).toEqual([]);
  });
});

describe('the platform address with `workspace`', () => {
  const LINK = `/login?workspace=${HOST}&next=%2Fp%2F1`;
  const HANDOFF = { json: { tenantId: 't1', host: HOST, next: '/p/1' } };
  const handoffs = () => calls('/api/rpc/tenants/handoff').map((c) => c.body);
  const continueAs = ({ email }: Person) => fill(en.auth.continueAs.continue, { email });
  beforeEach(() => {
    fake.app = true;
  });

  it('a finished sign-in goes straight into the workspace, to the wanted page', async () => {
    const app = await open(LINK);
    await app.signIn();
    expect(handoffs()).toEqual([HANDOFF]);
    expect(left()).toEqual([elsewhere(REDEEM)]);
  });

  it('a session that is there is asked about; its person goes on', async () => {
    server.session = MIA;
    const app = await open(LINK);
    expect(app.host.querySelector('#email')).toBeNull();
    expect(app.host.textContent).toContain('Acme');
    expect(handoffs()).toEqual([]);
    await app.press(continueAs(MIA));
    expect(handoffs()).toEqual([HANDOFF]);
    expect(left()).toEqual([elsewhere(REDEEM)]);
  });

  it('somebody else signs that session out and signs in', async () => {
    server.session = LEO;
    const app = await open(LINK);
    expect(app.button(continueAs(LEO))).toBeDefined();
    await app.press(en.auth.continueAs.other);
    expect(calls('/api/auth/sign-out')).toHaveLength(1);
    expect(app.host.textContent).not.toContain(LEO.email);
    expect(document.activeElement).toBe(app.host.querySelector('#email'));
    expect(handoffs()).toEqual([]);
    await app.signIn();
    expect(server.session).toBe(MIA);
    expect(handoffs()).toEqual([HANDOFF]);
  });

  it('a person signed in meanwhile in another tab is asked again, not taken in', async () => {
    server.session = MIA;
    const app = await open(LINK);
    server.session = LEO;
    await app.press(continueAs(MIA));
    expect(handoffs()).toEqual([]);
    expect(app.button(continueAs(LEO))).toBeDefined();
    server.session = null;
    await app.press(continueAs(LEO));
    expect(handoffs()).toEqual([]);
    expect(app.host.querySelector('#email')).not.toBeNull();
  });

  it('a sign-out without an answer says that they may still be signed in; the yes leads to the form of this address', async () => {
    server.session = LEO;
    const app = await open(LINK);
    let answers = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        if (String(input).endsWith('/sign-out') && !answers) throw new TypeError('Failed to fetch');
        return fetchFake(input, init);
      }),
    );
    await app.press(en.auth.continueAs.other);
    // The cover of Root, in the place of the page: nobody signs in under a session that may be there.
    expect(app.alert()).toBe(en.auth.left.text.unknown);
    expect(app.host.querySelector('#email')).toBeNull();
    expect(app.host.textContent).not.toContain(LEO.email);
    expect(server.session).toBe(LEO);
    expect(handoffs()).toEqual([]);
    // The server says yes to the next try. The sign-in page keeps its address, which names where the
    // person at the screen wanted to go; nobody is taken in.
    answers = true;
    await app.press(en.auth.left.again);
    expect(server.session).toBeNull();
    expect(app.at()).toBe(LINK);
    expect(app.host.querySelector('#email')).not.toBeNull();
    expect(app.host.textContent).not.toContain(LEO.email);
    expect(handoffs()).toEqual([]);
    await app.signIn();
    expect(server.session).toBe(MIA);
    expect(handoffs()).toEqual([HANDOFF]);
  });

  it('`again` asks for a fresh sign-in and offers no session', async () => {
    server.session = LEO;
    const app = await open(`${LINK}&again=1`);
    expect(app.host.textContent).not.toContain(LEO.email);
    await app.signIn();
    expect(server.session).toBe(MIA);
    expect(handoffs()).toEqual([HANDOFF]);
  });

  it('the second-factor page takes nobody in with a session it finds', async () => {
    server.session = LEO;
    const app = await open(`/login/second-factor?workspace=${HOST}`);
    expect(handoffs()).toEqual([]);
    expect(app.at()).toBe(`/login?workspace=${HOST}`);
    expect(app.button(continueAs(LEO))).toBeDefined();
  });

  it('a challenge keeps the workspace', async () => {
    server.signsIn = null;
    const app = await open(LINK);
    await app.signIn();
    expect(app.at()).toBe(`/login/second-factor?next=%2Fp%2F1&workspace=${HOST}`);
  });

  it('an unknown workspace ends in the picker with its sentence', async () => {
    server.workspace = null;
    const app = await open(LINK);
    await app.signIn();
    expect(handoffs()).toEqual([]);
    expect(app.at()).toBe('/');
    expect(app.host.textContent).toContain(en.shell.chooseWorkspace);
    expect(app.alert()).toBe(fill(REFUSED.unknown, { host: HOST }));
  });

  describe('a refused hand-off', () => {
    const POLICY = (methods: string[]): Refusal => [
      403,
      'SIGNIN_REQUIRED',
      { reason: 'policy', methods, secondFactor: false },
    ];
    const arrive = async (): Promise<App> => {
      const app = await open(LINK);
      await app.signIn();
      return app;
    };
    const again = (method = '') =>
      `/login?next=%2Fp%2F1&workspace=${HOST}${method && `&method=${method}`}&again=1`;

    it('second factor: the own page of a workspace with a typed method', async () => {
      server.handoff = [403, 'SIGNIN_REQUIRED', { reason: 'second-factor', secondFactor: true }];
      server.workspaceMethods = ['passkey', 'password'];
      await arrive();
      expect(left()).toEqual([elsewhere('/login?next=%2Fp%2F1')]);
    });

    it('second factor: the way to its own page takes this sign-in along, and the wanted page', async () => {
      const data = { reason: 'second-factor', secondFactor: true, from: 'b.1+s' };
      server.handoff = [403, 'SIGNIN_REQUIRED', data];
      server.workspaceMethods = ['password'];
      await arrive();
      expect(left()).toEqual([elsewhere('/api/handoff/signin?from=b.1%2Bs&next=%2Fp%2F1')]);
    });

    it('second factor: the set-up here, when it takes no typed method; still refused is too old', async () => {
      const methods = ['google'];
      server.handoff = [403, 'SIGNIN_REQUIRED', { reason: 'second-factor', methods }];
      const app = await arrive();
      expect(left()).toEqual([]);
      expect(app.at()).toBe(`/login/second-factor?next=%2Fp%2F1&workspace=${HOST}&setup=1`);
      expect(app.host.querySelector('form')?.getAttribute('data-view')).toBe('intro');
      const { goOnAfterSignIn } = await import('../src/after-sign-in.ts');
      const search: SigninSearch = { workspace: HOST, next: '/p/1', setup: 1 };
      await act(async () => goOnAfterSignIn(app.router, search));
      await settle();
      expect(app.at()).toBe('/');
      expect(app.alert()).toBe(fill(REFUSED.old, { workspace: 'Acme' }));
      await app.press(fill(REFUSED.signInAgain, { workspace: 'Acme' }));
      expect(app.at()).toBe(again());
    });

    it('too old: the same method again, though a session is there', async () => {
      server.handoff = POLICY(['google', 'email-code']);
      server.used = ['google', 'totp'];
      const app = await arrive();
      expect(app.at()).toBe('/');
      expect(app.alert()).toBe(fill(REFUSED.old, { workspace: 'Acme' }));
      await app.press(fill(REFUSED.signInAgain, { workspace: 'Acme' }));
      expect(app.visited).toContain(again('google'));
      // It starts by itself, once: the address names it no more.
      const [started, ...more] = calls('/api/auth/sign-in/social').map(
        (c) => c.body as { provider: string; callbackURL: string },
      );
      expect([started?.provider, more]).toEqual(['google', []]);
      // The address, and behind it the number of this start.
      const [address, number] = started?.callbackURL.split('&back=') ?? [];
      expect(address).toBe(LINK.replace(/(workspace=.*)&(next=.*)/, '$2&$1'));
      expect(number).toMatch(/^[0-9a-f-]{36}$/);
      expect(app.at()).toBe(again());
      expect(app.host.querySelector('#email')).not.toBeNull();
    });

    it('not accepted: the methods it takes, each a fresh sign-in', async () => {
      server.handoff = POLICY(['passkey', 'microsoft', 'sso', 'a-later-one']);
      const app = await arrive();
      expect(app.alert()).toBe(fill(REFUSED.methods, { workspace: 'Acme' }));
      expect(app.button(fill(REFUSED.signInAgain, { workspace: 'Acme' }))).toBeUndefined();
      const names = en.auth.with;
      for (const name of [names.google, names['email-code'], names.password]) {
        expect(app.button(name)).toBeUndefined();
      }
      expect(app.button(names.microsoft)).toBeDefined();
      // The company's sign-in is on the workspace's own page.
      await app.press(names.sso);
      expect(left()).toEqual([elsewhere('/login?next=%2Fp%2F1')]);
      await app.press(names.passkey);
      expect(app.at()).toBe(again('passkey'));
    });

    describe("the company's sign-in, pressed after a while", () => {
      const sso = en.auth.with.sso;
      const LATER = (from: string, methods = ['sso']): Refusal => [
        403,
        'SIGNIN_REQUIRED',
        { reason: 'policy', methods, from },
      ];

      it('takes the sign-in along as the server names it at the press, not as it did before', async () => {
        server.handoff = LATER('b.1+old');
        const app = await arrive();
        expect(JSON.stringify(window.history.state)).not.toContain('b.1+old');
        server.handoff = LATER('b.2+new');
        await app.press(sso);
        expect(handoffs()).toEqual([HANDOFF, HANDOFF]);
        expect(left()).toEqual([elsewhere('/api/handoff/signin?from=b.2%2Bnew&next=%2Fp%2F1')]);
      });

      it('opens the workspace when it takes this sign-in by now', async () => {
        server.handoff = LATER('b.1+old');
        const app = await arrive();
        server.handoff = null;
        await app.press(sso);
        expect(left()).toEqual([elsewhere(REDEEM)]);
      });

      it('says the new reason when it takes no company sign-in any more, and goes nowhere', async () => {
        server.handoff = LATER('b.1+old');
        const app = await arrive();
        server.handoff = LATER('b.2+new', ['passkey']);
        await app.press(sso);
        expect(left()).toEqual([]);
        expect(app.button(sso)).toBeUndefined();
        expect(app.button(en.auth.with.passkey)).toBeDefined();
      });

      it.each([
        ['the hand-off', () => (server.handoff = [500, 'INTERNAL_SERVER_ERROR'])],
        ['the options', () => (server.silent = true)],
        ['the devices', () => (server.used = null)],
      ])(
        'leads there all the same when %s cannot be read, without the old note',
        async (_, fail) => {
          server.handoff = LATER('b.1+old');
          const app = await arrive();
          fail();
          await app.press(sso);
          expect(left()).toEqual([elsewhere('/login?next=%2Fp%2F1')]);
        },
      );
    });

    describe('a workspace whose own sign-in page the browser is not sent to (`src/outgoing.ts`)', () => {
      // Plain `http`, as this page has it, to a host that is not this machine.
      const ELSEWHERE = 'acme.example.test';
      beforeEach(() => {
        expect(window.location.protocol).toBe('http:');
        server.workspace = { ...WORKSPACE, host: ELSEWHERE };
      });

      it('second factor: it did not open, and the picker says so', async () => {
        server.handoff = [403, 'SIGNIN_REQUIRED', { reason: 'second-factor', secondFactor: true }];
        const app = await arrive();
        expect(left()).toEqual([]);
        expect(app.at()).toBe('/');
        expect(app.alert()).toBe(en.shell.workspaceOpenFailed);
        // Nothing waits for a page that never comes: the workspace can be tried again.
        const again = [...app.host.querySelectorAll('button')].find((b) =>
          b.textContent?.includes(HOST),
        );
        expect(again?.disabled).toBe(false);
      });

      it("the company's sign-in: the person signs in here for that workspace", async () => {
        server.handoff = POLICY(['sso']);
        const app = await arrive();
        await app.press(en.auth.with.sso);
        expect(left()).toEqual([]);
        expect(app.at()).toBe(`/login?next=%2Fp%2F1&workspace=${ELSEWHERE}&again=1`);
      });
    });

    it.each([
      ['no access', [404, 'NOT_FOUND'], fill(REFUSED.noAccess, { workspace: 'Acme' })],
      ['a failure', [500, 'INTERNAL_SERVER_ERROR'], en.shell.workspaceOpenFailed],
    ] as [string, Refusal, string][])('%s has its own sentence', async (_, handoff, text) => {
      server.handoff = handoff;
      expect((await arrive()).alert()).toBe(text);
    });

    it('whether it is too old cannot be told: it says only that it did not open', async () => {
      server.handoff = POLICY(['google']);
      server.used = null;
      expect((await arrive()).alert()).toBe(en.shell.workspaceOpenFailed);
    });

    it('the options without an answer after the sign-in', async () => {
      const app = await open(LINK);
      server.silent = true;
      await app.signIn();
      expect(app.alert()).toBe(en.shell.workspaceOpenFailed);
      // At a second try the wanted page is still wanted.
      server.silent = false;
      await act(async () =>
        [...app.host.querySelectorAll('button')]
          .find((b) => b.textContent?.includes(HOST))
          ?.click(),
      );
      await settle();
      expect(handoffs()).toEqual([HANDOFF]);
    });

    it('a session that ends during the hand-off is nobody: the page to sign in', async () => {
      const app = await open(LINK);
      server.before = (name) => {
        if (name === 'tenants/handoff') server.session = null;
      };
      await app.signIn();
      expect(left()).toEqual([]);
      expect(app.at()).toBe(LINK.replace(/(workspace=.*)&(next=.*)/, '$2&$1'));
      expect(app.host.querySelector('#email')).not.toBeNull();
    });

    it('the reason is for the person it was given to, not for the next', async () => {
      server.handoff = [404, 'NOT_FOUND'];
      const app = await arrive();
      expect(app.alert()).not.toBeNull();
      const state = structuredClone(window.history.state);
      expect(state.signinRefused.user).toBe(MIA.id);
      await unmount();
      vi.resetModules();
      server.session = LEO;
      const next = await open('/', { state });
      expect(next.host.textContent).toContain(LEO.email);
      expect(next.alert()).toBeNull();
    });

    it('the reason of somebody the server did not name is for nobody', async () => {
      server.handoff = [404, 'NOT_FOUND'];
      server.unnamed = true;
      const app = await arrive();
      expect(app.at()).toBe('/');
      expect(app.host.textContent).toContain(en.shell.chooseWorkspace);
      expect(app.alert()).toBeNull();
      expect(window.history.state.signinRefused).toBeUndefined();
      // Nor does the picker show an entry without a name to the next one who cannot be named.
      const state = {
        ...structuredClone(window.history.state),
        signinRefused: { is: 'noAccess', host: HOST, name: 'Acme', user: '' },
      };
      await unmount();
      vi.resetModules();
      server.session = LEO;
      const next = await open('/', { state });
      expect(next.host.textContent).toContain(en.shell.chooseWorkspace);
      expect(next.alert()).toBeNull();
    });
  });

  it('in the picker too: each reason, and gone when another workspace is tried', async () => {
    server.session = MIA;
    server.handoff = [403, 'SIGNIN_REQUIRED', { reason: 'policy', methods: ['google'] }];
    const app = await open('/');
    const pick = async () => {
      await act(async () =>
        [...app.host.querySelectorAll('button')]
          .find((b) => b.textContent?.includes(HOST))
          ?.click(),
      );
      await settle();
    };
    await pick();
    expect(app.alert()).toBe(fill(REFUSED.methods, { workspace: 'Acme' }));
    server.used = ['google'];
    await pick();
    expect(app.alert()).toBe(fill(REFUSED.old, { workspace: 'Acme' }));
    server.handoff = null;
    await pick();
    expect(app.alert()).toBeNull();
    expect(left()).toEqual([elsewhere(REDEEM)]);
  });
});

describe('what the form of the signup kept', () => {
  const KEPT = 'signup.asked';
  it.each([
    ['stays on the way back to it', true, { next: '/signup?cancelled=1' }, true],
    ['stays on the way back to its end', true, { next: '/signup/done?signupId=s1' }, true],
    ['goes with a sign-in that leads to the first page', true, {}, false],
    ['goes with one that leads anywhere else', true, { next: '/signup/other' }, false],
    ['goes with one that opens a workspace', true, { workspace: HOST, next: '/signup' }, false],
    ['is of no use on a workspace', false, { next: '/signup' }, false],
  ])('%s', async (_name, app, search, stays) => {
    fake.app = app;
    const { forgetBefore } = await import('../src/after-sign-in.ts');
    const { queryClient } = await import('../src/api.ts');
    sessionStorage.setItem(KEPT, '{"user":"u-mia"}');
    queryClient.setQueryData(['tenants'], { tenants: [] });
    forgetBefore(search);
    expect(sessionStorage.getItem(KEPT) !== null).toBe(stays);
    expect(queryClient.getQueryData(['tenants'])).toBeUndefined();
  });
});

describe('platformLink', () => {
  const PLATFORM = 'https://app.vanyre.test';
  async function link(search: SigninSearch, remember = false): Promise<URL> {
    const { platformLink } = await import('../src/after-sign-in.ts');
    const url = platformLink('google', { platformUrl: PLATFORM, search, remember });
    expect(url.startsWith(`${PLATFORM}/login?`)).toBe(true);
    return new URL(url);
  }
  const queryOf = (url: URL) => Object.fromEntries(url.searchParams);
  const base = { workspace: 'localhost', method: 'google', again: '1' };

  it('names this workspace, the method and the wish for a fresh sign-in', async () => {
    expect(window.location.hostname).toBe('localhost');
    expect(queryOf(await link({}))).toEqual(base);
    expect(queryOf(await link({ next: WANTED }, true))).toEqual({
      ...base,
      next: WANTED,
      remember: '1',
    });
    expect(queryOf(await link({ shared: ID, next: '/p/1' }))).toEqual({
      ...base,
      next: `/shared/${ID}`,
    });
    expect(sessionStorage.length).toBe(0);
  });

  it('has a path of at most 512 characters: a longer wanted path stays in this tab', async () => {
    const room = 512 - (await link({ next: '/' })).href.length + PLATFORM.length;
    const fits = `/${'a'.repeat(room)}`;
    const url = await link({ next: fits });
    expect(url.pathname.length + url.search.length).toBe(512);
    expect(queryOf(url).next).toBe(fits);
    expect(sessionStorage.length).toBe(0);
    expect(queryOf(await link({ next: `${fits}a` }))).toEqual(base);
    const { takeLongNext } = await import('../src/next-path.ts');
    expect(takeLongNext()).toBe(`${fits}a`);
    // Encoded it is longer than typed.
    const slashes = `/${'a/'.repeat(120)}`;
    expect(queryOf(await link({ next: slashes }))).toEqual(base);
    expect(takeLongNext()).toBe(slashes);
  });

  it('works where the storage refuses', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(queryOf(await link({ next: `/${'a'.repeat(511)}` }))).toEqual(base);
  });
});
