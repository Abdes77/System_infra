// Who sends a person to the second-factor page (`/login/second-factor`): the sign-in page, the
// invitation, the signup, the workspace picker and the guard of the pages. The real client router
// of `src/router.tsx` is rendered; the API client is a fake, the sign-in routes are a fake `fetch`,
// the kind of the host is a flag. A person whose sign-in is not finished ends at the page with the
// address they wanted, never at `/`. Each case loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { otherTab } from './session-channel.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Session = 'none' | 'pending' | 'full';
const fake = vi.hoisted(() => ({
  app: false,
  session: 'none' as 'none' | 'pending' | 'full',
  /** What the emailed code answers, and the session it leaves. */
  signIn: { status: 200, body: '{}', session: 'none' as 'none' | 'pending' | 'full' },
  accept: { status: 200, body: '{}' },
  /** The error `tenants.handoff` answers with. */
  handoff: null as Record<string, unknown> | null,
  emit: null as (() => void) | null,
  /** Runs when a sign-in route is asked, before its answer; an error is no answer. */
  arrives: null as (() => Error | undefined) | null,
}));

const refusal = (code: string, data?: unknown) => Object.assign(new Error(code), { code, data });

function fakeApi(): unknown {
  const answer = async (name: string): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (name === 'branding.get') return { name: 'Acme', logoUrl: null };
    if (name === 'tenants.handoff') throw fake.handoff ?? refusal('NOT_FOUND');
    if (name === 'signup.status' && fake.session === 'none') throw refusal('UNAUTHENTICATED');
    if (name !== 'me.get' && name !== 'tenants.mine') throw refusal('NOT_FOUND');
    if (fake.session === 'none') {
      fake.emit?.();
      throw refusal('UNAUTHENTICATED');
    }
    if (fake.session === 'pending') throw refusal('SIGNIN_REQUIRED', { reason: 'second-factor' });
    if (name === 'me.get') return { locked: true, features: [], grants: {} };
    return { tenants: [{ id: 't1', name: 'Globex', host: 'globex.ws.localhost' }] };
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
  isAppHost: () => fake.app,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const TOKEN = 'raw-session-token';
const CHALLENGE = { status: 200, body: '{"twoFactorRedirect":true}', session: 'none' as Session };
const signedInAs = (session: Session) => ({
  status: 200,
  body: JSON.stringify({ token: TOKEN, user: {} }),
  session,
});
const PENDING = { status: 403, body: '{"code":"SIGNIN_REQUIRED","reason":"second-factor"}' };

async function fetchFake(input: unknown): Promise<Response> {
  const path = new URL(String(input), 'http://localhost').pathname;
  const reply = (body: string, status = 200) => new Response(body, { status });
  switch (path) {
    case '/api/auth/email-otp/send-verification-otp':
      return reply('{}');
    case '/api/auth/two-factor/verify-totp':
      fake.session = 'full';
      return reply('{}');
    case '/api/auth/sign-in/email-otp': {
      const none = fake.arrives?.();
      if (none) throw none;
      fake.session = fake.signIn.session;
      return reply(fake.signIn.body, fake.signIn.status);
    }
    case '/api/auth/organization/accept-invitation':
      if (fake.session === 'none') return reply('{}', 401);
      if (fake.session === 'pending') return reply(PENDING.body, PENDING.status);
      return reply(fake.accept.body, fake.accept.status);
    case '/api/rpc/tenants/mine':
      if (fake.session === 'pending') {
        // As the API answers it (oRPC): the error under `json`.
        const data = { reason: 'second-factor' };
        return reply(JSON.stringify({ json: { code: 'SIGNIN_REQUIRED', data } }), 403);
      }
      return reply('{}', fake.session === 'full' ? 200 : 401);
    case '/api/auth/get-session':
      return reply(fake.session === 'none' ? 'null' : '{"user":{"id":"u1","email":"a@b.c"}}');
    case '/api/auth/sign-out':
      fake.session = 'none';
      return reply('{}');
    case '/api/signin/options':
      return reply(JSON.stringify({ session: fake.session, authenticator: true }));
    default:
      return reply('{"colors":{}}');
  }
}

let mounted: { root: Root; host: HTMLElement; destroy: () => void } | null = null;

async function settle(n = 12): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function open(path: string) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient, emitAppEvent } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  fake.emit = () => emitAppEvent('unauthenticated');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  // The history of a case before must not follow the addresses of the next.
  mounted = { root, host, destroy: router.history.destroy };
  /** Every address the app was at. */
  const visited: string[] = [];
  router.history.subscribe(({ location }) => visited.push(location.pathname));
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
    // The signup page is a chunk of its own: on a busy machine it comes later than `settle` waits.
    const until = Date.now() + 3000;
    while (!host.querySelector(selector) && Date.now() < until) await settle(1);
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
  const at = () => {
    const { pathname, href, state } = router.state.location;
    return { pathname, next: new URL(href, 'http://x').searchParams.get('next'), state };
  };
  return { host, router, emitAppEvent, visited, type, signIn, at };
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
  // The pages that are chunks of their own: transformed once, here, and not in the first case.
  await import('../src/views/login.tsx');
  await import('../src/views/picker.tsx');
  await import('../src/views/settings/accept-invitation.tsx');
}, 30_000);

beforeEach(() => {
  vi.resetModules();
  globals();
  Object.assign(fake, {
    app: false,
    session: 'none',
    signIn: CHALLENGE,
    accept: { status: 200, body: '{}' },
    handoff: null,
    emit: null,
    arrives: null,
  });
});

afterEach(async () => {
  await unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const PAGE = '/login/second-factor';

describe('the sign-in page', () => {
  it('a challenge goes to the page with the marker and the wanted address, never to `/`', async () => {
    const app = await open('/login?next=%2Fp%2F7%3Fview%3D1');
    const entries = window.history.length;
    await app.signIn();
    // In the place of the sign-in page: Back does not lead to a form that is done with.
    expect(window.history.length).toBe(entries);
    expect(app.at()).toMatchObject({
      pathname: PAGE,
      next: '/p/7?view=1',
      state: { secondFactor: 'challenge' },
    });
    expect(app.visited).not.toContain('/');
    // The marker is in the browser's own entry, so a reload keeps it.
    expect(window.history.state).toMatchObject({ secondFactor: 'challenge' });
  });

  it('a pending session goes to the page with the wanted address and without the marker', async () => {
    fake.signIn = signedInAs('pending');
    const app = await open('/login?next=%2Fp%2F7');
    await app.signIn();
    expect(app.at()).toMatchObject({ pathname: PAGE, next: '/p/7' });
    expect(app.at().state).not.toHaveProperty('secondFactor');
  });

  it('a pending session without a wanted address goes to the page too', async () => {
    fake.signIn = signedInAs('pending');
    const app = await open('/login');
    await app.signIn();
    expect(app.at()).toMatchObject({ pathname: PAGE, next: '/' });
  });

  it('a full session goes to the wanted address, and to `/` without one', async () => {
    fake.signIn = signedInAs('full');
    let app = await open('/login?next=%2Fsignup%3Fx%3D1');
    await app.signIn();
    expect(app.at().pathname).toBe('/signup');
    await unmount();
    vi.resetModules();
    fake.session = 'none';
    app = await open('/login');
    await app.signIn();
    expect(app.visited).toContain('/');
    expect(app.at().pathname).toBe('/billing');
  });

  it('a refused address never leads anywhere', async () => {
    const app = await open('/login?next=%2F%2Fevil.example');
    await app.signIn();
    expect(app.at()).toMatchObject({ pathname: PAGE, next: null });
  });

  it('keeps nothing of the answer: an unreadable one is a refused code', async () => {
    for (const body of ['', 'not json', 'null']) {
      fake.signIn = { status: 200, body, session: 'none' };
      const app = await open('/login');
      await app.signIn();
      expect(app.at().pathname).toBe('/login');
      expect(app.host.querySelector('[role="alert"]')?.textContent).toBe(en.auth.codeRefused);
      await unmount();
      vi.resetModules();
    }
    const { signInWithCode } = await import('../src/api.ts');
    fake.signIn = signedInAs('full');
    expect(await signInWithCode('a@b.c', '1')).toBe('session');
    fake.signIn = { status: 200, body: '{"twoFactorRedirect":"yes"}', session: 'none' };
    expect(await signInWithCode('a@b.c', '1')).toBe('session');
    fake.signIn = { status: 401, body: '{"twoFactorRedirect":true}', session: 'none' };
    expect(await signInWithCode('a@b.c', '1')).toBe('refused');
  });

  it('someone signed in is sent on to the wanted address, and to `/` for a refused one', async () => {
    fake.session = 'full';
    const app = await open('/login?next=%2Fsignup');
    expect(app.at().pathname).toBe('/signup');
    await unmount();
    vi.resetModules();
    const other = await open('/login?next=%2F%5Cevil.example');
    expect(other.at().pathname).toBe('/billing');
  });
});

describe('a fresh sign-in on a page of its own (`again`), while other tabs are open', () => {
  let tabs: ReturnType<typeof otherTab>;
  const told = () =>
    tabs.sent.flatMap((m) => (m as { factor?: string } | null)?.factor ?? ([] as string[]));
  beforeEach(() => {
    tabs = otherTab();
  });

  it('tells them before the first factor goes out, and that it is over with the code', async () => {
    const app = await open('/login?again=1&next=%2Fsignup');
    let before: string[] = [];
    fake.arrives = () => {
      before = told();
      return undefined;
    };
    await app.signIn();
    expect(before).toEqual(['begins']);
    expect(app.at().pathname).toBe(PAGE);
    expect(told()).toEqual(['begins']);
    await app.type('#second-factor-field', '123456');
    expect(app.at().pathname).toBe('/signup');
    expect(told()).toEqual(['begins', 'ends']);
  });

  it('a session at once and a refusal are the end too; without an answer nobody knows', async () => {
    fake.arrives = () => new TypeError('no network');
    const app = await open('/login?again=1&next=%2Fsignup');
    await app.signIn();
    expect(told()).toEqual(['begins']);
    fake.arrives = null;
    fake.signIn = { status: 400, body: '{"code":"INVALID_OTP"}', session: 'none' };
    await app.type('#code', '000000');
    expect(told()).toEqual(['begins', 'begins', 'ends']);
    fake.signIn = signedInAs('full');
    await app.type('#code', '123456');
    expect(app.at().pathname).toBe('/signup');
    expect(told()).toEqual(['begins', 'begins', 'ends', 'begins', 'ends']);
  });

  it.each([
    ['starts again', 'Start again'],
    ['goes to another page', null],
  ])('giving up at the code is the end: the person %s', async (_name, label) => {
    const app = await open('/login?again=1&next=%2Fsignup');
    await app.signIn();
    await act(async () => {
      if (label === null) app.router.history.push('/signup');
      else [...app.host.querySelectorAll('button')].find((b) => b.textContent === label)?.click();
    });
    await settle();
    expect(app.at().pathname).toBe(label ? '/login' : '/signup');
    expect(told()).toEqual(['begins', 'ends']);
  });

  it('a page without `again` tells nothing: whoever is there has no session to lose', async () => {
    const app = await open('/login?next=%2Fsignup');
    await app.signIn();
    await app.type('#second-factor-field', '123456');
    expect(told()).toEqual([]);
  });
});

describe('the guard of the pages', () => {
  it.each([
    ['/p/7?view=a&x=1', '/p/7?view=a&x=1'],
    ['/p/%C3%A9', '/p/%C3%A9'],
    ['/settings/members#row', '/settings/members#row'],
    ['/', '/'],
  ])(
    'a pending session that opens %s goes to the page and comes back to it',
    async (path, next) => {
      fake.session = 'pending';
      const app = await open(path);
      expect(app.at()).toMatchObject({ pathname: PAGE, next });
    },
  );

  it('nobody signed in still goes to the sign-in page', async () => {
    const app = await open('/p/7');
    expect(app.at().pathname).toBe('/login');
  });

  it('an ended session leaves the second-factor page where it is, and any other page', async () => {
    fake.session = 'pending';
    const app = await open('/p/7');
    fake.session = 'none';
    await act(async () => app.emitAppEvent('unauthenticated'));
    await settle();
    expect(app.at().pathname).toBe(PAGE);
    await act(async () => app.router.history.push('/signup'));
    await settle();
    await act(async () => app.emitAppEvent('unauthenticated'));
    await settle();
    expect(app.at().pathname).toBe('/login');
  });
});

describe('the invitation', () => {
  const link = '/accept-invitation?id=inv%201%2F2';
  const next = link;

  it('a challenge goes to the page and comes back to the invitation', async () => {
    const app = await open(link);
    await app.signIn();
    expect(app.at()).toMatchObject({ pathname: PAGE, next, state: { secondFactor: 'challenge' } });
    expect(app.visited).not.toContain('/');
  });

  it('a pending session goes there too, signed in now or before', async () => {
    fake.signIn = signedInAs('pending');
    const app = await open(link);
    await app.signIn();
    expect(app.at()).toMatchObject({ pathname: PAGE, next });
    await unmount();
    vi.resetModules();
    fake.session = 'pending';
    const again = await open(link);
    expect(again.at()).toMatchObject({ pathname: PAGE, next });
    expect(again.at().state).not.toHaveProperty('secondFactor');
  });

  it('any other refusal is shown, also a 403 for another reason', async () => {
    fake.session = 'full';
    fake.accept = { status: 403, body: '{"code":"SIGNIN_REQUIRED","reason":"fresh"}' };
    const app = await open(link);
    expect(app.at().pathname).toBe('/accept-invitation');
    expect(app.host.textContent).toContain(en.shell.members.accept.failed);
  });

  it('a finished sign-in accepts and arrives', async () => {
    fake.signIn = signedInAs('full');
    const app = await open(link);
    await app.signIn();
    expect(app.visited).toContain('/');
  });
});

describe('the signup', () => {
  it('a challenge goes to the page and comes back to the signup', async () => {
    fake.app = true;
    const app = await open('/signup');
    await app.signIn();
    expect(app.at()).toMatchObject({
      pathname: PAGE,
      next: '/signup',
      state: { secondFactor: 'challenge' },
    });
    expect(app.visited).not.toContain('/');
  });

  it.each([
    [401, 'ANY', en.billing.signup.codeRefused],
    [429, 'ANY', en.auth.refusal.wait],
    [500, 'ANY', en.auth.refusal.lost],
    [403, 'policy_changed', en.auth.refusal.again],
  ])(
    'a refusal with %s %s is told in its own words, and nobody goes on',
    async (status, code, text) => {
      fake.app = true;
      fake.signIn = { status, body: JSON.stringify({ code }), session: 'none' };
      const app = await open('/signup');
      await app.signIn();
      expect(app.host.querySelector('[role="alert"]')?.textContent).toBe(text);
      expect(app.host.querySelector('#code')).not.toBeNull();
      expect(app.host.querySelector('#workspace-name')).toBeNull();
    },
  );

  it('comes back with the offer of the address, signed in now or before', async () => {
    fake.app = true;
    const link = '/signup?offer=spring&seats=3';
    for (const session of ['none', 'pending'] as const) {
      fake.session = session;
      const app = await open(link);
      if (session === 'none') await app.signIn();
      expect(app.at(), session).toMatchObject({ pathname: PAGE, next: link });
      await unmount();
      vi.resetModules();
    }
  });

  it('the second-factor page keeps what the form kept on the way back, and only there', async () => {
    fake.app = true;
    fake.session = 'full';
    const kept = JSON.stringify({ offer: 'spring', seats: 4, user: 'u1' });
    for (const [next, stays] of [
      ['/signup?cancelled=1', true],
      ['/', false],
    ] as const) {
      window.sessionStorage.setItem('signup.asked', kept);
      const app = await open(`${PAGE}?next=${encodeURIComponent(next)}`);
      expect(app.at().pathname, next).toBe(next.split('?')[0]);
      expect(window.sessionStorage.getItem('signup.asked') !== null, next).toBe(stays);
      if (stays) {
        expect(app.host.querySelector<HTMLInputElement>('#offer')?.value).toBe('spring');
      }
      await unmount();
      vi.resetModules();
    }
    window.sessionStorage.clear();
  });

  it('/signup/done tells a refusal in the same words, and nobody goes on', async () => {
    fake.app = true;
    fake.signIn = { status: 429, body: '{}', session: 'none' };
    const app = await open('/signup/done?signupId=s1');
    await app.signIn();
    expect(app.host.querySelector('.text-destructive')?.textContent).toBe(en.auth.refusal.wait);
    expect(app.host.querySelector('#code')).not.toBeNull();
  });

  it('the other tabs hear of the sign-in on its page and of the sign-out there', async () => {
    const tabs = otherTab();
    fake.app = true;
    fake.signIn = signedInAs('full');
    const app = await open('/signup');
    await app.signIn();
    expect(tabs.sent).toEqual([undefined]);
    const out = [...app.host.querySelectorAll('button')].find(
      (b) => b.textContent === en.auth.signOut,
    );
    await act(async () => out?.click());
    await settle();
    expect(tabs.sent).toEqual([undefined, null]);
    expect(app.host.querySelector('#email')).not.toBeNull();
    expect(app.at().pathname).toBe('/signup');
  });

  it('a finished sign-in goes on to the workspace step', async () => {
    fake.app = true;
    fake.signIn = signedInAs('full');
    const app = await open('/signup');
    await app.signIn();
    expect(app.host.querySelector('#workspace-name')).not.toBeNull();
  });
});

describe('the workspace picker', () => {
  async function pick() {
    fake.app = true;
    fake.session = 'full';
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const app = await open('/');
    const found = () =>
      [...app.host.querySelectorAll('button')].find((b) => b.textContent?.includes('Globex'));
    // The picker is a chunk of its own: on a busy machine it comes later than `settle` waits.
    const until = Date.now() + 3000;
    while (!found() && Date.now() < until) await settle(1);
    const button = found();
    if (!button) throw new Error(`no workspace in: ${app.host.textContent}`);
    await act(async () => button.click());
    await settle();
    return { app, assign };
  }

  it("a missing second factor opens the sign-in page of the workspace's own address", async () => {
    fake.handoff = refusal('SIGNIN_REQUIRED', { reason: 'second-factor', secondFactor: true });
    const { app, assign } = await pick();
    const { protocol, port } = window.location;
    const host = `globex.ws.localhost${port ? `:${port}` : ''}`;
    expect(assign.mock.calls).toEqual([[`${protocol}//${host}/login`]]);
    expect(app.host.querySelector('[role="alert"]')).toBeNull();
  });

  it('any other refusal keeps its text', async () => {
    fake.handoff = refusal('SIGNIN_REQUIRED', { reason: 'policy' });
    const { app, assign } = await pick();
    expect(assign).not.toHaveBeenCalled();
    expect(app.host.textContent).toContain(en.shell.workspaceOpenFailed);
  });
});
