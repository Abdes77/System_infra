// The window in which a person signs in again over the page (`src/sign-in-again.ts`,
// `views/sign-in-again.tsx`), and the rest between the two factors, in this tab and in the others
// (`src/session-signal.ts`). The real router, API client and query client run against a fake server
// behind `fetch`, which holds the one cookie all tabs share. What a person typed is a field put into
// the page: it is gone as soon as the page is drawn anew. Each case loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { endRest } from '@erp/runtime';
import { loadMessages, toast } from '@erp/ui';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { otherTab } from './session-channel.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MIA = { id: 'u-mia', email: 'mia@acme.test', name: 'Mia' };
const LEO = { id: 'u-leo', email: 'leo@acme.test', name: 'Leo' };
type Person = typeof MIA;
type Refusal = [status: number, code: string, data?: unknown];

const fake = vi.hoisted(() => ({ app: false, wipes: 0 }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.app,
}));
vi.mock('@erp/runtime', async (original) => ({
  ...(await original<typeof import('@erp/runtime')>()),
  wipeOnUnauthenticated: async () => {
    fake.wipes += 1;
  },
}));

/** The server, as far as these pages ask it. */
const server = {
  /** The session the browser's cookie stands for, and how often somebody signed in by now. */
  session: null as Person | null,
  signIns: 1,
  /** Who signs in with the next first factor. */
  signsIn: MIA as Person,
  /** That person has an authenticator: the first factor ends the session and gives a challenge. */
  authenticator: false,
  /** What a first factor is refused with, or an error for no answer. */
  factor: null as Refusal | Error | null,
  /** What the code of the authenticator is refused with. */
  code: null as Refusal | null,
  /** What a change is refused with. */
  wants: ['fresh'] as unknown[] | null,
  methods: ['email-code'],
  support: null as object | null,
};
let asked: string[] = [];
const count = (path: string) => asked.filter((a) => a === path).length;
/** Runs when a request arrives, before its answer. */
let arrives: (path: string) => void = () => {};

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const { again: AGAIN, secondFactor: SECOND } = en.auth;
const SIGN_IN = '/api/auth/sign-in/email-otp';
const TOTP = '/api/auth/two-factor/verify-totp';
const ME = '/api/rpc/me/get';
const SAVE = '/api/rpc/signin/policySet';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refuse = ([status, code, data]: Refusal) =>
  json({ json: { defined: true, code, status, message: code, data } }, status);
const since = () => new Date(Date.UTC(2026, 11, 29, 9, server.signIns)).toISOString();

function procedure(name: string): Response {
  if (name === 'branding/get') return json({ json: { name: 'Acme', logoUrl: null } });
  if (!server.session) return refuse([401, 'UNAUTHENTICATED']);
  switch (name) {
    case 'me/get':
      // A locked workspace: its one page needs no configuration.
      return json({
        json: {
          user: server.session,
          tenant: { id: 't1' },
          locked: true,
          features: [],
          grants: {},
          support: server.support,
          signIn: { methods: ['email-code'], authenticatedAt: since(), accountUrl: null },
        },
      });
    case 'tenants/mine':
      return json({ json: { tenants: [{ id: 't1', name: 'Acme', host: 'acme.ws.localhost' }] } });
    case 'signin/account':
      return json({ json: { email: server.session.email, fresh: server.signIns > 1 } });
    case 'signup/status':
    case 'signin/policySet': {
      const [reason, more] = server.wants ?? [];
      if (reason) return refuse([403, 'SIGNIN_REQUIRED', { reason, ...(more as object) }]);
      return json({ json: { version: 2, applied: true, sessionsEnded: 0 } });
    }
  }
  return refuse([404, 'NOT_FOUND']);
}

function signedIn(person: Person): Response {
  server.session = person;
  server.signIns += 1;
  return json({ token: 'raw-session-token' });
}

async function fetchFake(input: unknown): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  const { pathname: path } = new URL(url, 'http://localhost');
  asked.push(path);
  arrives(path);
  if (path.startsWith('/api/rpc/')) return procedure(path.slice('/api/rpc/'.length));
  switch (path) {
    case '/api/auth/get-session':
      return json(server.session && { session: { id: 's1' }, user: server.session });
    case SIGN_IN:
      if (server.factor instanceof Error) throw server.factor;
      if (server.factor) return json({ code: server.factor[1] }, server.factor[0]);
      if (!server.authenticator) return signedIn(server.signsIn);
      server.session = null;
      return json({ twoFactorRedirect: true });
    case TOTP:
      if (server.code) return json({ code: server.code[1] }, server.code[0]);
      return signedIn(server.signsIn);
    case '/api/signin/options':
      return json({
        ...{ methods: server.methods, workspaceMethods: null, remember: false },
        ...{ authenticator: true, platformUrl: 'https://app.example.test' },
        session: server.session
          ? server.wants?.[0] === 'second-factor'
            ? 'pending'
            : 'full'
          : 'none',
      });
  }
  return json({});
}

let mounted: { root: Root; host: HTMLElement; destroy: () => void } | null = null;
let tabs: ReturnType<typeof otherTab>;

/** Time passes; what is told together is read 50 ms later. */
async function pass(ms = 150): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function open(path = '/billing') {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const app = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  const { signInAgain } = await import('../src/sign-in-again.ts');
  // As in a browser that was idle for a moment: the library of the short messages is there.
  await (await import('@erp/ui')).loadMessages();
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host, destroy: router.history.destroy };
  const visited: string[] = [];
  router.history.subscribe(({ location }) => visited.push(location.href));
  const routed = createElement(RouterProvider, { router });
  const inClient = createElement(QueryClientProvider, { client: app.queryClient }, routed);
  await act(async () => root.render(createElement(I18nextProvider, { i18n }, inClient)));
  await pass(400);

  /** The field a person typed into, in the page and focused. */
  const typed = document.createElement('input');
  const put = () => {
    typed.value = 'half a sentence';
    (host.querySelector('main') ?? host.querySelector('[data-slot="auth-layout"]'))?.append(typed);
    typed.focus();
  };
  put();
  const isKept = () => typed.isConnected && typed.value === 'half a sentence';

  const box = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const says = () => box()?.textContent ?? '';
  const field = (id: string) => document.querySelector<HTMLInputElement>(`#again-${id}`);
  const enter = async (id: string, value?: string) => {
    const input = field(id);
    if (!input) throw new Error(`no field ${id} in: ${says()}`);
    await act(async () => {
      if (value !== undefined) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
          input,
          value,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      input.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await pass();
  };
  /** Sends the emailed code, the first factor. */
  const first = async () => {
    await enter('email');
    await enter('code', '123456');
  };
  const button = (label: string) =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === label);
  const press = async (label: string) => {
    const b = button(label);
    if (!b) throw new Error(`no button "${label}" in: ${says()}`);
    await act(async () => b.click());
    await pass();
  };
  /** The page saves; resolves to the code of the refusal, or null. */
  const save = async (): Promise<string | null> => (await saveTimes(1))[0] ?? null;
  const saveTimes = async (times: number): Promise<(string | null)[]> => {
    const input = { policy: {}, version: 1 } as never;
    const sent = Array.from({ length: times }, () =>
      app.api.signin.policySet(input).then(
        () => null,
        (error: { code: string }) => error.code,
      ),
    );
    const answers = await Promise.all(sent);
    await pass();
    return answers;
  };
  const focus = async () => {
    await act(async () => void window.dispatchEvent(new Event('focus')));
    await pass();
  };
  const escapeKey = async () => {
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await pass();
  };
  /** What a poll and a visit to the window ask, at a moment when nothing may be asked. */
  const disturb = async () => {
    void app.queryClient.refetchQueries({ queryKey: ['me'] });
    void app.queryClient.refetchQueries({ queryKey: ['owner'] });
    await focus();
  };
  const at = () => router.state.location.href;
  const page = () => document.body.textContent ?? '';
  return {
    ...{ ...app, router, host, visited, typed, put, isKept, box, says, field, enter, first },
    ...{ button, press, save, saveTimes, focus, escapeKey, disturb, at, page, signInAgain },
  };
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
  await import('../src/sign-in-again.ts');
  await loadMessages();
}, 30_000);

beforeEach(() => {
  vi.resetModules();
  globals();
  tabs = otherTab();
  Object.assign(fake, { app: false, wipes: 0 });
  Object.assign(server, {
    ...{ session: MIA, signIns: 1, signsIn: MIA, authenticator: false, factor: null },
    ...{ code: null, wants: ['fresh'], methods: ['email-code'], support: null },
  });
  asked = [];
  arrives = () => {};
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(async () => {
  if (mounted) {
    const { root, host, destroy } = mounted;
    await act(async () => root.unmount());
    destroy();
    host.remove();
  }
  mounted = null;
  // A chunk still loading would meet the next app's `api.ts` after `vi.resetModules`.
  await vi.dynamicImportSettled();
  vi.restoreAllMocks();
  // The toasts are the library's own, which is not loaded afresh.
  toast.dismiss();
  // Nor is the runtime, which is mocked: a case may end between the two factors.
  await endRest(async () => true);
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const BEGINS = { factor: 'begins', tab: 'another' };
const ENDS = { factor: 'ends', tab: 'another' };
const factors = () =>
  tabs.sent.flatMap((m) =>
    (m as typeof BEGINS | null)?.factor ? [(m as typeof BEGINS).factor] : [],
  );

describe('a change that needs a fresh sign-in, on a workspace', () => {
  it('opens the window; signed in there, the page is as it was and says to save again', async () => {
    const app = await open();
    expect(await app.save()).toBe('SIGNIN_REQUIRED');
    expect(app.says()).toContain(AGAIN.fresh);
    expect(app.field('email')?.value).toBe(MIA.email);
    expect(app.field('email')?.readOnly).toBe(true);
    expect(document.activeElement).toBe(app.button(en.auth.sendCode));
    await app.first();
    expect(app.box()).toBeNull();
    expect(app.page()).toContain(AGAIN.done);
    expect(app.isKept()).toBe(true);
    expect(document.activeElement).toBe(app.typed);
    expect([app.at(), app.visited, fake.wipes]).toEqual(['/billing', [], 0]);
    // The change is not sent again by itself.
    expect(count(SAVE)).toBe(1);
    server.wants = null;
    expect(await app.save()).toBeNull();
  });

  it('nobody else can take the page over: it is emptied for whoever is signed in now', async () => {
    const app = await open();
    await app.save();
    server.signsIn = LEO;
    await app.first();
    expect(app.box()).toBeNull();
    expect(app.isKept()).toBe(false);
    expect(app.page()).not.toContain(AGAIN.done);
    expect(app.queryClient.getQueryData(['me'])).toMatchObject({ user: LEO });
  });

  it('closed before the first factor it leaves the page as it is, and opens at the next try', async () => {
    const app = await open();
    await app.save();
    await app.escapeKey();
    expect(app.box()).toBeNull();
    expect(app.isKept()).toBe(true);
    expect(app.page()).not.toContain(AGAIN.done);
    expect(factors()).toEqual([]);
    await app.save();
    expect(app.box()).not.toBeNull();
  });

  it('a refused first factor stays in the window, and the page is read once', async () => {
    const app = await open();
    await app.save();
    server.factor = [400, 'INVALID_OTP'];
    await app.enter('email');
    asked = [];
    await app.enter('code', '000000');
    expect(app.says()).toContain(en.auth.codeRefused);
    expect(count(ME)).toBe(1);
    expect(factors()).toEqual(['begins', 'ends']);
    expect(app.isKept()).toBe(true);
    await app.escapeKey();
    expect(app.box()).toBeNull();
  });

  it('several refused at once give one window; after a fresh sign-in it does not come back', async () => {
    const app = await open();
    await app.saveTimes(3);
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    await app.first();
    expect(app.box()).toBeNull();
    // The server still refuses: that is an ordinary failure of the page.
    expect(await app.save()).toBe('SIGNIN_REQUIRED');
    expect(app.box()).toBeNull();
    await expect(app.signInAgain()).resolves.toBe(false);
    // Much later the sign-in is old again.
    const later = Date.now() + 16 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    await app.save();
    expect(app.box()).not.toBeNull();
  });

  it('a support session is told where to go, and the member gets no code', async () => {
    server.support = { staffId: 's1', expiresAt: '2026-12-29T10:00:00.000Z' };
    const app = await open();
    await app.save();
    expect(app.box()).toBeNull();
    expect(app.page()).toContain(AGAIN.support);
    expect(app.page()).not.toContain(MIA.email);
    await expect(app.signInAgain()).resolves.toBe(false);
    expect(count('/api/auth/email-otp/send-verification-otp')).toBe(0);
  });

  it('a way the workspace does not accept: the window says what it accepts and offers it', async () => {
    server.wants = ['policy', { methods: ['password', 'passkey'] }];
    server.methods = ['password', 'passkey'];
    vi.stubGlobal('PublicKeyCredential', class {});
    const app = await open();
    await app.save();
    expect(app.says()).toContain('It accepts: a password or a passkey.');
    expect(app.field('password')).not.toBeNull();
    expect(app.box()?.querySelector('a')?.textContent).toBe(en.auth.with.passkey);
  });

  it('a workspace that refuses to open is explained by whoever opens it, not here', async () => {
    fake.app = true;
    const app = await open('/');
    await app.api.tenants.handoff({ tenantId: 't1', host: 'acme.ws.localhost' }).catch(() => {});
    await pass();
    expect(app.box()).toBeNull();
  });

  it('the pages of the signup have their own sign-in: no window over them', async () => {
    fake.app = true;
    const app = await open('/');
    const heard = vi.fn();
    app.onAppEvent('signin-again', heard);
    await app.api.signup.status({ signupId: 's1' }).catch(() => {});
    await pass();
    expect(count('/api/rpc/signup/status')).toBe(1);
    expect(heard).not.toHaveBeenCalled();
    expect(app.box()).toBeNull();
  });

  it('signInAgain opens the same window and says how it ended', async () => {
    const app = await open();
    const closed = app.signInAgain();
    await pass();
    expect(app.says()).toContain(AGAIN.fresh);
    await app.escapeKey();
    await expect(closed).resolves.toBe(false);
    const done = app.signInAgain();
    await pass();
    await app.first();
    await expect(done).resolves.toBe(true);
    // Whoever asked goes on by itself: nobody has to save.
    expect(app.page()).not.toContain(AGAIN.done);
  });

  it('a session that ended goes to the sign-in page as ever, also from the open window', async () => {
    const app = await open();
    await app.save();
    server.session = null;
    await app.focus();
    expect(app.at()).toBe('/login');
    expect(app.box()).toBeNull();
    expect(fake.wipes).toBeGreaterThan(0);
  });
});

describe('the methods of the platform address, from a workspace', () => {
  beforeEach(() => {
    server.methods = ['email-code', 'passkey', 'google'];
    vi.stubGlobal('PublicKeyCredential', class {});
  });
  const links = (app: { box(): HTMLElement | null }) => [
    ...(app.box()?.querySelectorAll('a') ?? []),
  ];

  it('open a tab of their own; the window closes when the server names a newer sign-in', async () => {
    const app = await open('/billing?tab=2');
    await app.save();
    expect(app.says()).toContain(AGAIN.newTab);
    expect(links(app)).toHaveLength(2);
    for (const link of links(app)) {
      expect(link.target).toBe('_blank');
      const { origin, searchParams } = new URL(link.href);
      expect(origin).toBe('https://app.example.test');
      expect(searchParams.get('again')).toBe('1');
      expect(searchParams.get('next')).toBe('/signed-in');
    }
    // A message alone decides nothing.
    await act(async () => tabs.tell(MIA.id));
    await pass();
    expect(app.box()).not.toBeNull();
    server.signIns += 1;
    await act(async () => tabs.tell());
    await pass();
    expect(app.box()).toBeNull();
    expect(app.isKept()).toBe(true);
    expect(app.page()).toContain(AGAIN.done);
  });

  it('the installed app waits for no tab: what is typed in it is offered', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('standalone'),
      addEventListener() {},
      removeEventListener() {},
    }));
    const app = await open();
    await app.save();
    expect(app.field('email')).not.toBeNull();
    expect(links(app)).toHaveLength(0);
    expect(app.says()).not.toContain(AGAIN.leavesApp);
  });

  it('where nothing typed is accepted there, it says what is lost and leaves in the same window', async () => {
    server.methods = ['passkey'];
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('standalone'),
      addEventListener() {},
      removeEventListener() {},
    }));
    const app = await open('/billing?tab=2');
    await app.save();
    expect(app.says()).toContain(AGAIN.leavesApp);
    const [link] = links(app);
    expect(link?.target).toBe('');
    const { searchParams } = new URL(link?.href ?? '');
    expect(searchParams.get('next')).toBe('/billing?tab=2');
    expect(searchParams.get('again')).toBe('1');
  });

  it('the tab that was opened ends with a last word, and tells the page that waits', async () => {
    const app = await open('/signed-in');
    expect(app.page()).toContain(en.auth.signedIn.text);
    expect(tabs.sent).toContain(undefined);
    expect(count(ME)).toBe(0);
  });

  it('says it also to whoever comes from the sign-in page of this tab', async () => {
    server.session = null;
    const app = await open('/login?again=1');
    expect(app.host.querySelector('input[type="email"]')).not.toBeNull();
    server.session = MIA;
    await act(async () => app.router.history.push('/signed-in'));
    await pass();
    expect(app.page()).toContain(en.auth.signedIn.text);
    expect(app.host.querySelector('input[type="email"]')).toBeNull();
  });

  it('says so to nobody who is not signed in', async () => {
    server.session = null;
    const app = await open('/signed-in');
    expect(app.at()).toBe('/login');
    // The page that is there now is the one to sign in on.
    expect(app.host.querySelector('input[type="email"]')).not.toBeNull();
    expect(app.page()).not.toContain(en.auth.secondFactor.hint.checking);
  });
});

describe('between the two factors', () => {
  beforeEach(() => {
    server.authenticator = true;
  });

  it('a poll and a focus change nothing; the code ends it and everything is read once', async () => {
    const app = await open();
    await app.save();
    /** What the other tabs had heard when the first factor arrived at the server. */
    let before: string[] = [];
    arrives = (path) => {
      if (path === SIGN_IN) before = factors();
    };
    await app.first();
    expect(before).toEqual(['begins']);
    expect(app.says()).toContain(AGAIN.code);
    expect(document.activeElement).toBe(app.field('second-factor'));
    asked = [];
    await app.disturb();
    // Nor does what another tab tells.
    await act(async () => tabs.tell(null));
    await pass();
    expect(asked).toEqual([]);
    expect([app.at(), app.isKept(), fake.wipes]).toEqual(['/billing', true, 0]);
    expect(app.queryClient.getQueryData(['me'])).toMatchObject({ user: MIA });

    server.code = [401, 'INVALID_CODE'];
    await app.enter('second-factor', '000000');
    expect(app.says()).toContain(SECOND.problem.wrongCode);
    expect(app.field('second-factor')?.value).toBe('');
    // Typed and not sent, it goes when the browser leaves the page.
    const field = app.field('second-factor') as HTMLInputElement;
    field.value = '123456';
    window.dispatchEvent(new Event('pagehide'));
    expect(field.value).toBe('');
    server.code = null;
    asked = [];
    await app.enter('second-factor', '123456');
    expect(app.box()).toBeNull();
    expect(count(ME)).toBe(1);
    expect(factors()).toEqual(['begins', 'ends']);
    expect([app.at(), app.isKept(), fake.wipes]).toEqual(['/billing', true, 0]);
    expect(app.page()).toContain(AGAIN.done);
  });

  it('closing the window asks; "leave" is the way of an ended session', async () => {
    const app = await open();
    await app.save();
    await app.first();
    await app.escapeKey();
    expect(app.says()).toContain(AGAIN.signedOut);
    await app.press(AGAIN.stay);
    expect(app.says()).not.toContain(AGAIN.signedOut);
    expect([app.at(), app.isKept(), fake.wipes]).toEqual(['/billing', true, 0]);
    await app.escapeKey();
    await app.press(AGAIN.leave);
    expect(app.box()).toBeNull();
    expect(app.at()).toBe('/login');
    expect(app.isKept()).toBe(false);
    expect(fake.wipes).toBeGreaterThan(0);
    expect(factors()).toEqual(['begins', 'ends']);
  });

  it('a challenge that ran out begins again at the first factor, and the page still rests', async () => {
    const app = await open();
    await app.save();
    await app.first();
    server.code = [401, 'INVALID_TWO_FACTOR_COOKIE'];
    await app.enter('second-factor', '123456');
    expect(app.says()).toContain(SECOND.ended.expired);
    // A wrong code now does not make a session of before.
    server.factor = [400, 'INVALID_OTP'];
    await app.first();
    await app.disturb();
    expect([app.at(), app.isKept(), fake.wipes]).toEqual(['/billing', true, 0]);
    await app.escapeKey();
    expect(app.says()).toContain(AGAIN.signedOutFirst);
    Object.assign(server, { factor: null, code: null });
    await app.enter('code', '123456');
    await app.enter('second-factor', '123456');
    expect(app.box()).toBeNull();
    expect(app.isKept()).toBe(true);
  });

  it('a first factor without an answer may have ended the session: closing finds out', async () => {
    const app = await open();
    await app.save();
    server.factor = new TypeError('no network');
    await app.first();
    expect(app.says()).toContain(en.auth.refusal.lost);
    await app.disturb();
    // It had not.
    await app.escapeKey();
    expect(app.box()).toBeNull();
    expect(app.isKept()).toBe(true);
    await app.save();
    await app.first();
    server.session = null;
    await app.escapeKey();
    expect(app.says()).toContain(AGAIN.signedOutFirst);
    expect([app.at(), app.isKept(), fake.wipes]).toEqual(['/billing', true, 0]);
  });

  it('another person at the code: the page is theirs, and nothing of it stays', async () => {
    const app = await open();
    await app.save();
    await app.first();
    server.signsIn = LEO;
    await app.enter('second-factor', '123456');
    expect(app.box()).toBeNull();
    expect(app.isKept()).toBe(false);
    expect(app.page()).not.toContain(AGAIN.done);
  });
});

describe('a tab that hears of a second factor in another one', () => {
  it.each([
    ['the same person: nothing changed', MIA, '/billing', true],
    ['another one: the page is theirs', LEO, '/billing', false],
    ['nobody: the way of an ended session', null, '/login', false],
  ])('rests, then reads once who is signed in: %s', async (_name, now, path, kept) => {
    const app = await open();
    server.session = null;
    await act(async () => tabs.tell(BEGINS));
    asked = [];
    await app.disturb();
    await act(async () => tabs.tell(null));
    await pass();
    expect(asked).toEqual([]);
    expect([app.at(), app.isKept(), fake.wipes]).toEqual(['/billing', true, 0]);
    server.session = now;
    // The sign-in itself is told at the same time.
    await act(async () => {
      tabs.tell(ENDS);
      tabs.tell();
    });
    await pass(400);
    expect([app.at(), app.isKept()]).toEqual([path, kept]);
    if (now) expect(count(ME)).toBe(1);
    expect(fake.wipes > 0).toBe(now === null);
  });

  it('a press says where to finish, and loses nothing', async () => {
    const app = await open();
    server.session = null;
    await act(async () => tabs.tell(BEGINS));
    expect(await app.save()).toBe('UNAUTHENTICATED');
    expect(app.page()).toContain(AGAIN.elsewhere);
    expect([app.at(), app.isKept(), fake.wipes]).toEqual(['/billing', true, 0]);
  });

  it('a read the page made by itself just before says nothing', async () => {
    const app = await open();
    arrives = (path) => {
      if (path !== ME) return;
      server.session = null;
      tabs.tell(BEGINS);
    };
    void app.queryClient.refetchQueries({ queryKey: ['me'] });
    await pass();
    expect(count(ME)).toBeGreaterThan(1);
    expect(app.page()).not.toContain(AGAIN.elsewhere);
    expect([app.at(), app.isKept(), fake.wipes]).toEqual(['/billing', true, 0]);
  });

  it('a page of the sign-in does not rest: somebody may be signing in there', async () => {
    server.session = null;
    const app = await open('/login');
    await act(async () => tabs.tell(BEGINS));
    server.session = MIA;
    await expect(app.queryClient.fetchQuery(app.meQuery())).resolves.toMatchObject({ user: MIA });
  });
});

describe('the platform address', () => {
  beforeEach(() => {
    fake.app = true;
    server.methods = ['email-code', 'passkey', 'google', 'microsoft'];
    vi.stubGlobal('PublicKeyCredential', class {});
  });
  const PICKER = '/';

  it('offers what works in place, and is done when the account says that it is fresh', async () => {
    const app = await open(PICKER);
    const done = app.signInAgain();
    await pass();
    expect(app.field('email')?.value).toBe(MIA.email);
    expect(app.button(en.auth.with.passkey)).toBeDefined();
    expect(app.says()).not.toMatch(/Google|Microsoft/);
    expect(app.box()?.querySelector('a')).toBeNull();
    await app.first();
    await expect(done).resolves.toBe(true);
    expect(count('/api/rpc/signin/account')).toBe(1);
    expect(app.box()).toBeNull();
    expect(app.isKept()).toBe(true);
  });

  it('an account that is not fresh is not done', async () => {
    const app = await open(PICKER);
    void app.signInAgain();
    await pass();
    server.signIns = -5;
    await app.first();
    expect(app.box()).not.toBeNull();
    expect(app.says()).toContain(en.auth.refusal.lost);
  });

  it('while the code is asked for, a focus and a message leave window and page', async () => {
    server.authenticator = true;
    const app = await open(PICKER);
    const done = app.signInAgain();
    await pass();
    await app.first();
    asked = [];
    await app.disturb();
    await act(async () => tabs.tell(null));
    await pass();
    expect(asked).toEqual([]);
    expect(app.says()).toContain(AGAIN.code);
    expect([app.at(), app.isKept(), fake.wipes]).toEqual(['/', true, 0]);
    await app.enter('second-factor', '123456');
    await expect(done).resolves.toBe(true);
    expect(app.isKept()).toBe(true);
  });

  it('another person empties window and page', async () => {
    const app = await open(PICKER);
    const done = app.signInAgain();
    await pass();
    server.signsIn = LEO;
    await app.first();
    await expect(done).resolves.toBe(false);
    expect(app.box()).toBeNull();
    expect(app.isKept()).toBe(false);
    expect(app.queryClient.getQueryData(['owner'])).toMatchObject({ id: LEO.id });
  });
});

describe('a session that is good for the second factor alone, on an open page', () => {
  it('leads there once, with the page to come back to', async () => {
    const app = await open('/billing?tab=2');
    server.wants = ['second-factor'];
    await app.saveTimes(2);
    expect(app.visited).toEqual([
      `/login/second-factor?next=${encodeURIComponent('/billing?tab=2')}`,
    ]);
    expect(app.box()).toBeNull();
  });

  it('takes the window away that was open over the page', async () => {
    const app = await open('/billing?tab=2');
    await app.save();
    expect(app.box()).not.toBeNull();
    server.wants = ['second-factor'];
    await app.save();
    expect(app.at()).toBe(`/login/second-factor?next=${encodeURIComponent('/billing?tab=2')}`);
    expect(app.box()).toBeNull();
    expect(app.page()).not.toContain(AGAIN.done);
  });

  it('asks first where the page asks before it is left, and not again for the next refusal', async () => {
    const app = await open();
    server.wants = ['second-factor'];
    const ask = vi.fn(async () => true);
    const stop = app.router.history.block({ blockerFn: ask, enableBeforeUnload: false });
    await app.save();
    await app.save();
    expect(ask).toHaveBeenCalledTimes(1);
    expect([app.at(), app.isKept()]).toEqual(['/billing', true]);
    stop();
  });
});

describe('the offline queue on the way to the window', () => {
  it('its refused call opens nothing by itself; the queue asks, and nobody is told to save', async () => {
    const app = await open();
    // The fake server knows one change that is refused for the sign-in; `queueApi` hears it alone.
    const refused = await app
      .queueApi()
      .signin.policySet({ policy: {}, version: 1 } as never)
      .catch((error: { code: string }) => error.code);
    await pass();
    expect([refused, app.box()]).toEqual(['SIGNIN_REQUIRED', null]);
    await act(async () => app.emitAppEvent('signin-again', { reason: 'fresh', queue: true }));
    await pass();
    expect(app.says()).toContain(AGAIN.fresh);
    await app.first();
    expect(app.box()).toBeNull();
    expect(app.page()).not.toContain(AGAIN.done);
    expect(app.isKept()).toBe(true);
  });

  it('without the second factor it leads to the set-up', async () => {
    const app = await open();
    server.wants = ['second-factor'];
    await act(async () =>
      app.emitAppEvent('signin-again', { reason: 'second-factor', queue: true }),
    );
    await pass(400);
    expect(app.at()).toContain('/login/second-factor');
    expect(app.at()).toContain('billing');
    expect(app.box()).toBeNull();
  });
});
