// The way back to a shared screen (`/shared/<id>`) after a sign-in, and only to it: `sharedNext` in
// `src/next-path.ts`, the guard of the pages (`authRoute`) and the listener of `unauthenticated`
// (`views/root.tsx`). The real client router of `src/router.tsx` is rendered with the real shell;
// the API client is a fake that raises `unauthenticated` as the real one's interceptor does, the
// sign-in routes are a fake `fetch`, the kind of the host is a flag. What `safeNext` refuses is held
// by `next-path.test.ts` and `signin-callers.test.tsx`. Each case loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  app: false,
  session: 'none' as 'none' | 'full',
  me: null as unknown,
  /** The emailed code is not enough: the authenticator is asked for. */
  challenge: false,
  /** While set, the server has not answered the sign-out yet. */
  signOutHold: null as Promise<void> | null,
  /** The id `screens.sharedGet` was asked for, one entry per call. */
  asked: [] as string[],
  emit: null as (() => void) | null,
}));

const ID = '01a2a0eb-d988-7462-a296-0a6f2349fdc3';
const SHARED = `/shared/${ID}`;
/** The address of the sign-in page that leads back to `path`. */
const back = (path: string) => `/login?next=${encodeURIComponent(path)}`;
const TITLE = 'Jobs of the week';

const ME = {
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {},
  features: ['core', 'assistant.screens', 'assistant.share'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
  shell: { user: [], settings: [], menu: [], numbers: [], ask: false },
};
const CONFIG = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const ANSWER = {
  title: TITLE,
  owner: { id: 'u2', name: 'Mia' },
  mine: false,
  screen: null,
  removed: 1,
  expiresAt: '2027-01-15T12:00:00.000Z',
};

const refusal = (code: string) => Object.assign(new Error(code), { code });

function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    if (name === 'screens.sharedGet') fake.asked.push((input as { id: string }).id);
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (name === 'branding.get') return { name: 'Acme', logoUrl: null };
    if (fake.session === 'none') {
      fake.emit?.();
      throw refusal('UNAUTHENTICATED');
    }
    switch (name) {
      case 'me.get':
        return structuredClone(fake.me);
      case 'config.resolved':
        return structuredClone(CONFIG);
      case 'tenants.mine':
        return { tenants: [{ id: 't1', name: 'Globex', host: 'globex.ws.localhost' }] };
      case 'screens.sharedGet':
        return structuredClone(ANSWER);
      default:
        throw refusal('NOT_FOUND');
    }
  };
  const group = (g: string) =>
    new Proxy(
      {},
      {
        get: (_, p) =>
          typeof p === 'string' ? (input: unknown) => answer(`${g}.${p}`, input) : undefined,
      },
    );
  return new Proxy(
    {},
    { get: (_, g) => (typeof g === 'string' && g !== 'then' ? group(g) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.app,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));

async function fetchFake(input: unknown): Promise<Response> {
  const path = new URL(String(input), 'http://localhost').pathname;
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  switch (path) {
    case '/api/auth/sign-in/email-otp':
      if (fake.challenge) return reply({ twoFactorRedirect: true });
      fake.session = 'full';
      return reply({ token: 't', user: {} });
    case '/api/signin/options':
      return reply({ session: fake.session, authenticator: true });
    case '/api/auth/two-factor/verify-totp':
      fake.session = 'full';
      return reply({});
    case '/api/auth/sign-out':
      fake.session = 'none';
      await fake.signOutHold;
      return reply({});
    default:
      return reply({ colors: {} });
  }
}

let mounted: { root: Root; host: HTMLElement; destroy: () => void } | null = null;

async function settle(n = 15): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** Waits (the page is a chunk, and a sign-out empties the device) until `check` holds. */
async function until(check: () => void): Promise<void> {
  await vi.waitFor(
    async () => {
      await settle(1);
      check();
    },
    // Under the limit of a test, so that a check that never holds ends with its test.
    { timeout: 4000 },
  );
}

async function open(path: string) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient, emitAppEvent, meQuery } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  fake.emit = () => emitAppEvent('unauthenticated');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host, destroy: router.history.destroy };
  /** Every address the app was at, with its search. */
  const visited: string[] = [];
  router.history.subscribe(({ location }) => visited.push(location.href));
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
  /** The address with its search, as the browser shows it. */
  const at = () => window.location.pathname + window.location.search + window.location.hash;
  const h1 = () => host.querySelector('h1')?.textContent;
  const go = async (to: string) => {
    await act(async () => router.history.push(to));
    await settle();
  };
  const readMe = async () => {
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: meQuery().queryKey }).catch(() => {});
    });
    await settle();
  };
  /** Presses "Sign out" in the user menu. */
  const signOut = async () => {
    const button = host.querySelector<HTMLButtonElement>('[data-slot="user-menu"]');
    await act(async () => {
      button?.focus();
      button?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (i) => i.textContent === en.auth.signOut,
    );
    if (!item) throw new Error('no "Sign out" in the user menu');
    await act(async () => item.click());
    await settle();
  };
  return { host, visited, type, signIn, at, h1, go, readMe, signOut };
}

/** The shared screen is open. */
const opened = (app: Awaited<ReturnType<typeof open>>) =>
  until(() => {
    expect(app.at()).toBe(SHARED);
    expect(app.h1()).toBe(TITLE);
  });

compileAppFirst(
  () => import('../src/screens/shared.$shareId.tsx'),
  () => import('../src/views/login-second-factor.tsx'),
  () => import('../src/views/picker.tsx'),
);

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal('fetch', vi.fn(fetchFake));
  Object.assign(fake, {
    app: false,
    session: 'none',
    me: ME,
    challenge: false,
    signOutHold: null,
    asked: [],
    emit: null,
  });
});

afterEach(async () => {
  if (mounted) {
    const { root, host, destroy } = mounted;
    await act(async () => root.unmount());
    destroy();
    host.remove();
    mounted = null;
  }
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('back to the shared screen after sign-in', () => {
  it.each([SHARED, `${SHARED}/`])(
    'signed out at %s: the sign-in page keeps that path',
    async (path) => {
      const app = await open(path);
      expect(app.at()).toBe(back(path));
      expect(fake.asked).toEqual([]);
    },
  );

  it('the code accepted leads to the shared screen, not to the first page', async () => {
    const app = await open(SHARED);
    await app.signIn();
    await opened(app);
    expect(app.visited).not.toContain('/');
    expect(fake.asked).toEqual([ID]);
  });

  it('a second factor asked for after the code comes first, then the shared screen', async () => {
    fake.challenge = true;
    const app = await open(SHARED);
    await app.signIn();
    expect(app.at()).toBe(`/login/second-factor?next=${encodeURIComponent(SHARED)}`);
    await until(() => expect(app.host.querySelector('input')).not.toBeNull());
    await app.type('input', '482915');
    await opened(app);
    expect(app.visited).not.toContain('/');
  });

  it.each(['/', '/p/7?view=1#row', '/settings/members', '/builder'])(
    'signed out at %s: the sign-in page alone, and then the first page',
    async (path) => {
      const app = await open(path);
      expect(app.at()).toBe('/login');
      await app.signIn();
      expect(app.at()).toBe('/');
      expect(app.h1()).not.toBe(TITLE);
    },
  );

  it.each([
    ['an id in capitals', `/shared/${ID.toUpperCase()}`],
    ['one with something behind it', `${SHARED}/edit`],
    ['one with more letters', `${SHARED}0`],
    ['one that is no UUID', '/shared/7'],
    ['one with braces', `/shared/{${ID}}`],
    ['one under another path', `/p${SHARED}`],
  ])('signed out at a shared address with %s: the sign-in page alone', async (_, path) => {
    const app = await open(path);
    expect(app.at()).toBe('/login');
  });

  it('a search string and a hash behind the shared address are not taken along', async () => {
    const app = await open(`${SHARED}?next=/p/1&x=1#row`);
    expect(app.at()).toBe(back(SHARED));
    await app.signIn();
    await opened(app);
  });

  it('says nothing about the share: the page is the same with and without one', async () => {
    const app = await open('/login');
    const plain = app.host.textContent;
    await app.go(SHARED);
    expect(app.at()).toBe(back(SHARED));
    expect(app.host.textContent).toBe(plain);
    expect(fake.asked).toEqual([]);
  });

  it('on the app host: the sign-in page alone, and then the choice of workspaces', async () => {
    fake.app = true;
    const app = await open(SHARED);
    expect(app.at()).toBe('/login');
    await app.signIn();
    // The choice is a chunk of its own: for the first second the form stays in its place (router.tsx).
    await until(() => {
      expect(app.at()).toBe('/');
      expect(app.host.textContent).toContain('Globex');
    });
    expect(fake.asked).toEqual([]);
  });

  it('the session ends while the shared page is open: back to it after the sign-in', async () => {
    fake.session = 'full';
    const app = await open(SHARED);
    await opened(app);
    fake.session = 'none';
    await app.readMe();
    expect(app.at()).toBe(back(SHARED));
    await app.signIn();
    await opened(app);
    expect(fake.asked).toEqual([ID, ID]);
  });

  it('the session has ended when a link of the app leads to the shared page', async () => {
    fake.session = 'full';
    const app = await open('/');
    expect(app.at()).toBe('/');
    fake.session = 'none';
    // `me` is still fresh: the refusal is the answer to the page's own question.
    await app.go(SHARED);
    await until(() => expect(app.at()).toBe(back(SHARED)));
    expect(fake.asked).toEqual([ID]);
    expect(app.host.textContent).not.toContain(TITLE);
    await app.signIn();
    await opened(app);
  });

  it('the same when the guard of the pages finds it out', async () => {
    fake.session = 'full';
    const app = await open('/');
    fake.session = 'none';
    const { queryClient, meQuery } = await import('../src/api.ts');
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: meQuery().queryKey, refetchType: 'none' });
    });
    await app.go(SHARED);
    expect(app.at()).toBe(back(SHARED));
    expect(fake.asked).toEqual([]);
  });

  it('the session ends on another page: the sign-in page alone', async () => {
    fake.session = 'full';
    const app = await open(SHARED);
    await opened(app);
    await app.go('/');
    expect(app.at()).toBe('/');
    fake.session = 'none';
    await app.readMe();
    expect(app.at()).toBe('/login');
  });

  it('signed in at the address of the sign-in page with a shared screen: sent on at once', async () => {
    fake.session = 'full';
    const app = await open(back(SHARED));
    await opened(app);
    expect(app.visited).not.toContain('/');
  });

  it('a locked workspace opens its payment page and asks nothing about the share', async () => {
    fake.me = { ...ME, locked: true };
    const app = await open(SHARED);
    await app.signIn();
    expect(app.at()).toBe('/billing');
    expect(fake.asked).toEqual([]);
  });

  it('a sign-out from the shared page ends at the sign-in page alone', async () => {
    fake.session = 'full';
    const app = await open(SHARED);
    await opened(app);
    await app.signOut();
    await until(() => expect(app.at()).toBe('/login'));
    await settle();
    expect(app.at()).toBe('/login');
  });

  it('also when a request is answered `UNAUTHENTICATED` while it runs', async () => {
    fake.session = 'full';
    const app = await open(SHARED);
    await opened(app);
    let answer = () => {};
    fake.signOutHold = new Promise((resolve) => {
      answer = resolve;
    });
    await app.signOut();
    // The server has ended the session and not answered yet; a poll of the open page is refused.
    await app.readMe();
    expect(app.at()).toBe(back(SHARED));
    answer();
    await until(() => expect(app.at()).toBe('/login'));
    await settle();
    expect(app.at()).toBe('/login');
    await app.signIn();
    expect(app.at()).toBe('/');
  });
});
