// The way back to a shared screen (`/shared/<id>`) or the payment page (`/billing`, where the mails about
// a payment lead) after a sign-in, and only to them once there was a session: `sharedNext` in
// `src/next-path.ts`, the guard of the pages (`authRoute`) and the listener of `unauthenticated`
// (`views/root.tsx`), which keep the page in the history entry (`keepWanted` of `src/api.ts`). The
// real client router of `src/router.tsx` is rendered with the real shell and the real API client;
// the server is a fake `fetch`, the kind of the host is a flag. What `safeNext` refuses is held
// by `next-path.test.ts` and `signin-callers.test.tsx`. Each case loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';
import { otherTab } from './session-channel.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  app: false,
  /** `pending`: it lacks a second factor that is wanted now. */
  session: 'none' as 'none' | 'pending' | 'full',
  me: null as unknown,
  /** The emailed code is not enough: the authenticator is asked for. */
  challenge: false,
  /** What the emailed code gives. */
  signsIn: 'full' as 'pending' | 'full',
  /** While set, the server has not answered the sign-out yet. */
  signOutHold: null as Promise<void> | null,
  /** While set, an answer of `me.get` the server has given is still on its way. */
  meHold: null as Promise<void> | null,
  /** The id `screens.sharedGet` was asked for, one entry per call. */
  asked: [] as string[],
}));

const ID = '01a2a0eb-d988-7462-a296-0a6f2349fdc3';
const SHARED = `/shared/${ID}`;
/** A sign-in page whose address names `path` as the way on. */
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
const OTHER = { ...ME, user: { id: 'u3', email: 'leo@b.c', name: 'Leo' } };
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

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const refusal = (status: number, code: string, data?: unknown) =>
  reply({ json: { defined: true, code, status, message: code, data } }, status);

/** The answer to a procedure of the API, `input` as the page sent it. */
function procedure(name: string, input: unknown): Response {
  if (name === 'screens/sharedGet') fake.asked.push((input as { id: string }).id);
  if (name === 'branding/get') return reply({ json: { name: 'Acme', logoUrl: null } });
  if (fake.session === 'none') return refusal(401, 'UNAUTHENTICATED');
  if (fake.session === 'pending') {
    return refusal(403, 'SIGNIN_REQUIRED', { reason: 'second-factor' });
  }
  switch (name) {
    case 'me/get':
      return reply({ json: fake.me });
    case 'config/resolved':
      return reply({ json: CONFIG });
    case 'tenants/mine':
      return reply({
        json: { tenants: [{ id: 't1', name: 'Globex', host: 'globex.ws.localhost' }] },
      });
    case 'screens/sharedGet':
      return reply({ json: ANSWER });
    default:
      return refusal(404, 'NOT_FOUND');
  }
}

vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.app,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));

async function fetchFake(input: unknown): Promise<Response> {
  const request = input instanceof Request ? input : null;
  const path = new URL(request?.url ?? String(input), 'http://localhost').pathname;
  if (path.startsWith('/api/rpc/')) {
    const text = await request?.clone().text();
    const name = path.slice('/api/rpc/'.length);
    const answer = procedure(name, text ? JSON.parse(text).json : undefined);
    if (name === 'me/get') await fake.meHold;
    return answer;
  }
  switch (path) {
    case '/api/auth/sign-in/email-otp':
      if (fake.challenge) return reply({ twoFactorRedirect: true });
      fake.session = fake.signsIn;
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

/** How often the server was asked who is signed in. */
const meReads = (): number =>
  vi
    .mocked(fetch)
    .mock.calls.filter(([input]) => input instanceof Request && input.url.endsWith('/me/get'))
    .length;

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

async function open(path: string, state: unknown = null) {
  window.history.replaceState(state, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient, meQuery } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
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
  /** What the browser's own history entry, which a reload keeps, has of a wanted page. */
  const kept = () => {
    const { signinNext, signinFor } = window.history.state ?? {};
    return { signinNext, signinFor };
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
  /** Presses the button of the page that says `label`. */
  const press = async (label: string) => {
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent === label);
    if (!button) throw new Error(`no button "${label}" in: ${host.textContent}`);
    await act(async () => button.click());
    await settle();
  };
  return { host, visited, type, signIn, at, kept, h1, go, readMe, signOut, press };
}

type App = Awaited<ReturnType<typeof open>>;

/**
 * At the sign-in page, whose address names nothing. Its history entry keeps `next`: for whoever
 * signs in, or for the person `only` alone. Without `next` it keeps nothing.
 */
function atSignIn(app: App, next?: string, only?: string): void {
  expect(app.at()).toBe('/login');
  expect(app.kept()).toEqual({ signinNext: next, signinFor: only });
}

/** The shared screen is open. */
const opened = (app: App) =>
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
    signsIn: 'full',
    signOutHold: null,
    meHold: null,
    asked: [],
  });
});

/** The document goes; the browser's history entry and its storage stay. Call `open` next. */
async function reload(): Promise<void> {
  if (mounted) {
    const { root, host, destroy } = mounted;
    await act(async () => root.unmount());
    destroy();
    host.remove();
    mounted = null;
  }
  document.body.replaceChildren();
  // A chunk still loading would meet the next app's `api.ts` after `vi.resetModules`.
  await vi.dynamicImportSettled();
  vi.resetModules();
}

/** The session of the person `u1` ended while the shared screen was open. */
async function ended(): Promise<App> {
  fake.session = 'full';
  const app = await open(SHARED);
  await opened(app);
  fake.session = 'none';
  await app.readMe();
  atSignIn(app, SHARED, 'u1');
  app.visited.length = 0;
  return app;
}

afterEach(async () => {
  await reload();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('back to the shared screen after sign-in', () => {
  it.each([SHARED, `${SHARED}/`])(
    'signed out at %s: the sign-in page keeps that path',
    async (path) => {
      const app = await open(path);
      atSignIn(app, path);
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
    'signed out at %s: the sign-in page, and then that page',
    async (path) => {
      const app = await open(path);
      atSignIn(app, path === '/' ? undefined : path);
      await app.signIn();
      await until(() => expect(app.at()).toBe(path));
      expect(app.h1()).not.toBe(TITLE);
      expect(fake.asked).toEqual([]);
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
    // Kept like any other page that was asked for, as the browser writes it.
    const asked = new URL(path, window.location.origin).pathname;
    const app = await open(path);
    atSignIn(app, asked);
    await app.signIn();
    await until(() => expect(app.at()).toBe(asked));
    // Whatever is there, it is no share.
    expect(app.h1()).not.toBe(TITLE);
    expect(fake.asked).toEqual([]);
  });

  it('a search string and a hash behind the shared address are not taken along', async () => {
    const app = await open(`${SHARED}?next=/p/1&x=1#row`);
    atSignIn(app, SHARED);
    await app.signIn();
    await opened(app);
  });

  it('says nothing about the share: the page is the same with and without one', async () => {
    const app = await open('/login');
    const plain = app.host.textContent;
    await app.go(SHARED);
    atSignIn(app, SHARED);
    expect(app.host.textContent).toBe(plain);
    expect(fake.asked).toEqual([]);
  });

  it('on the app host: the sign-in page alone, and then the choice of workspaces', async () => {
    fake.app = true;
    const app = await open(SHARED);
    atSignIn(app);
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
    atSignIn(app, SHARED, 'u1');
    await app.signIn();
    await opened(app);
    expect(fake.asked).toEqual([ID, ID]);
  });

  it('somebody else who signs in there gets the first page', async () => {
    const app = await ended();
    fake.me = OTHER;
    await app.signIn();
    await until(() => expect(app.at()).toBe('/'));
    expect(app.visited.filter((href) => href === SHARED)).toEqual([]);
    expect(fake.asked).toEqual([ID]);
  });

  it('nor does the browser\'s "Back" lead them from there to the page', async () => {
    const app = await ended();
    fake.me = OTHER;
    await app.signIn();
    await until(() => expect(app.at()).toBe('/'));
    // Back to the entry of the sign-in page, which still keeps the page for its person.
    await act(async () => window.history.back());
    await until(() => expect(app.visited.length).toBeGreaterThan(1));
    await settle();
    expect(app.at()).toBe('/');
    expect(app.visited.filter((href) => href === SHARED)).toEqual([]);
    expect(fake.asked).toEqual([ID]);
  });

  it.each([
    ['its person', () => ME, SHARED],
    ['somebody else', () => OTHER, '/'],
  ])('after a reload it still counts who signs in: %s', async (_, who, to) => {
    await ended();
    await reload();
    const app = await open('/login', window.history.state);
    atSignIn(app, SHARED, 'u1');
    fake.me = who();
    await app.signIn();
    await until(() => expect(app.at()).toBe(to));
    expect(fake.asked).toEqual(to === SHARED ? [ID, ID] : [ID]);
  });

  it.each([
    ['its person', () => ME, SHARED],
    ['somebody else', () => OTHER, '/'],
  ])('signed in in another tab meanwhile, then a reload: %s', async (_, who, to) => {
    await ended();
    await reload();
    fake.session = 'full';
    fake.me = who();
    const app = await open('/login', window.history.state);
    await until(() => expect(app.at()).toBe(to));
  });

  it.each([
    ['its person', () => ME, SHARED],
    ['somebody else', () => OTHER, '/'],
  ])('the second factor on the way: %s; its address names no page', async (_, who, to) => {
    const app = await ended();
    fake.challenge = true;
    fake.me = who();
    await app.signIn();
    expect(app.at()).toBe('/login/second-factor');
    expect(app.kept()).toEqual({ signinNext: SHARED, signinFor: 'u1' });
    await until(() => expect(app.host.querySelector('input')).not.toBeNull());
    await app.type('input', '482915');
    await until(() => expect(app.at()).toBe(to));
    expect(fake.asked).toEqual(to === SHARED ? [ID, ID] : [ID]);
  });

  it('a second factor that must be set up first: the page is kept through it', async () => {
    const app = await ended();
    fake.signsIn = 'pending';
    await app.signIn();
    await until(() => expect(app.at()).toBe('/login/second-factor'));
    expect(app.kept()).toEqual({ signinNext: SHARED, signinFor: 'u1' });
  });

  it.each([
    ['its person', () => ME, SHARED],
    ['somebody else', () => OTHER, '/'],
  ])('a sign-in on the platform address names no page and comes back: %s', async (_, who, to) => {
    const app = await ended();
    const { platformLink } = await import('../src/after-sign-in.ts');
    const url = platformLink('google', {
      ...{ platformUrl: 'https://app.vanyre.test', search: {}, remember: false },
      kept: app.kept(),
    });
    expect(url).not.toContain(ID);
    await reload();
    fake.session = 'full';
    fake.me = who();
    const back = await open('/');
    await until(() => expect(back.at()).toBe(to));
    expect(sessionStorage.length).toBe(0);
  });

  it('the session has ended when a link of the app leads to the shared page', async () => {
    fake.session = 'full';
    const app = await open('/');
    expect(app.at()).toBe('/');
    fake.session = 'none';
    // `me` is still fresh: the refusal is the answer to the page's own question.
    await app.go(SHARED);
    await until(() => atSignIn(app, SHARED, 'u1'));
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
    atSignIn(app, SHARED, 'u1');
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
    atSignIn(app);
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
    await until(() => atSignIn(app));
    await settle();
    atSignIn(app);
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
    atSignIn(app);
    answer();
    await settle();
    await until(() => atSignIn(app));
    await app.signIn();
    expect(app.at()).toBe('/');
  });

  it('nor when an answer of before the sign-out names the person after it', async () => {
    fake.session = 'full';
    const app = await open(SHARED);
    await opened(app);
    let arrive = () => {};
    fake.meHold = new Promise((resolve) => {
      arrive = resolve;
    });
    // Asked while the session lasts: the server names the person, the answer is on its way.
    const { queryClient, meQuery } = await import('../src/api.ts');
    const asked = queryClient.refetchQueries({ queryKey: meQuery().queryKey }).catch(() => {});
    await settle(2);
    fake.meHold = null;
    await app.signOut();
    await until(() => atSignIn(app));
    await act(async () => {
      arrive();
      await asked;
    });
    await settle();
    // The browser's "Back" asks for the shared page again.
    await app.go(SHARED);
    await until(() => atSignIn(app));
    await settle();
    atSignIn(app);
    await app.signIn();
    expect(app.at()).toBe('/');
  });

  it('a sign-out in another tab of the browser: the sign-in page alone, here too', async () => {
    const tabs = otherTab();
    fake.session = 'full';
    const app = await open(SHARED);
    await opened(app);
    fake.session = 'none';
    await act(async () => tabs.tell(null));
    await until(() => atSignIn(app));
    await settle();
    atSignIn(app);
    await app.signIn();
    expect(app.at()).toBe('/');
    expect(fake.asked).toEqual([ID]);
  });

  it('another tab that only says so, while the session lasts, takes nothing away', async () => {
    const tabs = otherTab();
    fake.session = 'full';
    const app = await open(SHARED);
    await opened(app);
    const reads = meReads();
    await act(async () => tabs.tell(null));
    // The tab asks the server, which names the person as before.
    await until(() => expect(meReads()).toBe(reads + 1));
    await settle();
    await opened(app);
    fake.session = 'none';
    await app.readMe();
    atSignIn(app, SHARED, 'u1');
  });

  it.each([
    ['its person', () => ME, SHARED],
    ['somebody else', () => OTHER, '/'],
  ])('"Start again" at the second factor keeps the page for its person: %s', async (_, who, to) => {
    const app = await ended();
    fake.challenge = true;
    await app.signIn();
    await until(() => expect(app.host.querySelector('input')).not.toBeNull());
    await app.press(en.auth.secondFactor.startAgain);
    await until(() => atSignIn(app, SHARED, 'u1'));
    fake.challenge = false;
    fake.me = who();
    await app.signIn();
    await until(() => expect(app.at()).toBe(to));
    expect(fake.asked).toEqual(to === SHARED ? [ID, ID] : [ID]);
  });

  it.each([
    ['its person', () => ME, SHARED],
    ['somebody else', () => OTHER, '/'],
  ])('the way over the password page keeps the page for its person: %s', async (_, who, to) => {
    const app = await ended();
    const { router } = await import('../src/router.tsx');
    const { keptOf } = await import('../src/next-path.ts');
    // As "Forgotten or no password yet?" of the sign-in page leads there.
    await act(async () =>
      router.history.push('/login/password', {
        ...keptOf(router.state.location.state),
        signinEmail: 'a@b.c',
      }),
    );
    await until(() => expect(app.at()).toBe('/login/password'));
    expect(app.kept()).toEqual({ signinNext: SHARED, signinFor: 'u1' });
    await until(() =>
      expect([...app.host.querySelectorAll('button')].map((b) => b.textContent)).toContain(
        en.auth.reset.back,
      ),
    );
    await app.press(en.auth.reset.back);
    await until(() => atSignIn(app, SHARED, 'u1'));
    fake.me = who();
    await app.signIn();
    await until(() => expect(app.at()).toBe(to));
    expect(fake.asked).toEqual(to === SHARED ? [ID, ID] : [ID]);
  });
});

describe('back to the payment page after sign-in', () => {
  /** The session of `u1` is over when a link of the workspace leads to the payment page. */
  const openedByLink = async (link = '/billing') => {
    fake.session = 'full';
    const app = await open('/');
    fake.session = 'none';
    const { queryClient, meQuery } = await import('../src/api.ts');
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: meQuery().queryKey, refetchType: 'none' });
    });
    await app.go(link);
    return app;
  };

  it.each(['/billing', '/billing?checkout=done'])(
    'the link of a mail, %s, in a new page: it is kept as it is for whoever signs in',
    async (path) => {
      const app = await open(path);
      atSignIn(app, path);
      await app.signIn();
      await until(() => expect(app.at()).toBe(path));
      expect(app.visited).not.toContain('/');
    },
  );

  it.each([
    ['its person', () => ME, '/billing'],
    ['somebody else', () => OTHER, '/'],
  ])('the session had ended: %s', async (_, who, to) => {
    const app = await openedByLink();
    atSignIn(app, '/billing', 'u1');
    app.visited.length = 0;
    fake.me = who();
    await app.signIn();
    await until(() => expect(app.at()).toBe(to));
    expect(app.visited.filter((href) => href === '/billing')).toHaveLength(to === '/' ? 0 : 1);
  });

  it('once there was a session what stands behind it is not taken along', async () => {
    const app = await openedByLink('/billing?checkout=done&next=//evil.example#x');
    atSignIn(app, '/billing', 'u1');
  });

  it.each(['/billing/', '/billing/x', '/BILLING'])(
    'once there was a session %s, which only looks like it, is not kept',
    async (path) => {
      const app = await openedByLink(path);
      await until(() => atSignIn(app));
    },
  );

  it('written with an escape the router reads it as the payment page: what is kept is that constant', async () => {
    const app = await openedByLink('/%62illing?next=//evil.example');
    atSignIn(app, '/billing', 'u1');
  });

  it('after a sign-out nobody is led there', async () => {
    fake.session = 'full';
    const app = await open('/');
    await app.signOut();
    await until(() => atSignIn(app));
    await app.go('/billing');
    await until(() => atSignIn(app));
    await app.signIn();
    await until(() => expect(app.at()).toBe('/'));
  });
});
