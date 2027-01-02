// The sign-in form (`views/sign-in-form.tsx`) with what it is given: what each answer of the
// server says, "Stay signed in", an address that cannot be changed, and that nothing tells a known
// address from an unknown one. The server is a fake `fetch`; `/login` itself, which reads what the
// address accepts, is rendered by the real router.
import { readFileSync } from 'node:fs';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SigninOptions } from '../src/signin-options.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const refusal = (code: string) => Object.assign(new Error(code), { code });
/** What `branding.get` names; null: it cannot be read. */
const fake = vi.hoisted(() => ({ branding: null as Record<string, unknown> | null }));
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
                    if (group === 'branding' && name === 'get' && fake.branding) {
                      return fake.branding;
                    }
                    throw refusal(group === 'branding' ? 'NOT_FOUND' : 'UNAUTHENTICATED');
                  },
                },
              ),
      },
    ),
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const SEND = '/api/auth/email-otp/send-verification-otp';
const SIGN_IN = '/api/auth/sign-in/email-otp';
const OPTIONS = '/api/signin/options';

interface Asked {
  path: string;
  body: unknown;
  remember: string | null;
  cache: RequestCache | undefined;
}
let asked: Asked[] = [];
/** The answers of the server by path; an error is no answer. */
let answers: Record<string, () => Response | Error> = {};
const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status });

const ACME: SigninOptions = {
  methods: ['email-code'],
  workspaceMethods: null,
  secondFactor: 'optional',
  remember: false,
  authenticator: false,
  platformUrl: 'https://app.example.test',
  platformDomain: 'app.example.test',
  workspace: { tenantId: 't1', host: 'acme.example.test', name: 'Acme' },
  session: 'none',
  sso: [],
};

const globals = () => {
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const path = url.pathname + url.search;
    asked.push({
      path,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      remember: new Headers(init?.headers).get('x-erp-remember'),
      cache: init?.cache,
    });
    const answer = (answers[url.pathname] ?? json(200, {}))();
    if (answer instanceof Error) throw answer;
    return answer;
  });
};

beforeAll(async () => {
  globals();
  await import('../src/router.tsx');
}, 30_000);

let mounted: { root: Root; host: HTMLElement } | null = null;
beforeEach(() => {
  vi.resetModules();
  globals();
  localStorage.clear();
  asked = [];
  answers = { [SIGN_IN]: json(200, { token: 'raw-session-token' }) };
  fake.branding = { name: 'Acme', logoUrl: null };
});
afterEach(async () => {
  await act(async () => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
  // A chunk still loading would meet the next app's `api.ts` after `vi.resetModules`.
  await vi.dynamicImportSettled();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

/**
 * Some turns of the event loop. Each also lasts until every chunk under way is there: `/login` is one,
 * and how long it takes to load depends on the machine.
 */
async function settle(): Promise<void> {
  for (let k = 0; k < 8; k++) await act(() => vi.dynamicImportSettled());
}

async function render(element: ReactElement) {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => root.render(createElement(I18nextProvider, { i18n }, element)));
  await settle();
  const one = <T extends Element>(selector: string): T => {
    const found = host.querySelector<T>(selector);
    if (!found) throw new Error(`no ${selector} in: ${host.textContent}`);
    return found;
  };
  return {
    host,
    alert: () => host.querySelector('[role="alert"]')?.textContent ?? null,
    field: (id: string) => host.querySelector<HTMLInputElement>(`#${id}`),
    async type(id: string, value: string) {
      const input = one<HTMLInputElement>(`#${id}`);
      await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    },
    async submit() {
      await act(async () => {
        one('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await settle();
    },
    async press(selector: string) {
      await act(async () => one<HTMLElement>(selector).click());
      await settle();
    },
    async pressText(text: string) {
      const button = [...host.querySelectorAll('button')].find((b) => b.textContent === text);
      if (!button) throw new Error(`no button "${text}" in: ${host.textContent}`);
      await act(async () => button.click());
      await settle();
    },
  };
}

async function form(options: SigninOptions | null, more: { fixedEmail?: string } = {}) {
  const { SignInForm } = await import('../src/views/sign-in-form.tsx');
  const calls = { session: vi.fn(), challenge: vi.fn(), outdated: vi.fn() };
  const page = await render(
    createElement(SignInForm, {
      options,
      onSession: calls.session,
      onChallenge: calls.challenge,
      onOutdated: calls.outdated,
      ...more,
    }),
  );
  return { ...page, ...calls };
}

/** Types the address, sends the code and types one. */
async function toCode(page: Awaited<ReturnType<typeof form>>, email = 'a@b.c', code = '123456') {
  await page.type('email', email);
  await page.submit();
  await page.type('code', code);
}

describe('what an answer says', () => {
  const texts = en.auth.refusal;
  // Every row of the table in autobuild/archive/TUI01/steps/TUI01B-DESIGN.md, section 3.
  it.each<[string, () => Response | Error, string, string, 'email' | 'code']>([
    ['400', json(400, { code: 'INVALID_OTP' }), 'refused', en.auth.codeRefused, 'code'],
    ['400, another code', json(400, { code: 'ELSE' }), 'refused', en.auth.codeRefused, 'code'],
    ['401', json(401, { code: 'ANY' }), 'refused', en.auth.codeRefused, 'code'],
    [
      '401, unreadable',
      () => new Response('<p>', { status: 401 }),
      'refused',
      en.auth.codeRefused,
      'code',
    ],
    ['403, not named', json(403, { code: 'ELSE' }), 'refused', en.auth.codeRefused, 'code'],
    [
      'the network rule',
      json(403, { code: 'NETWORK_NOT_ALLOWED' }),
      'network',
      texts.network,
      'email',
    ],
    [
      'a method not allowed',
      json(403, { code: 'method_not_allowed' }),
      'method',
      texts.method,
      'email',
    ],
    [
      'a method switched off',
      json(401, { code: 'method_switched_off' }),
      'method',
      texts.method,
      'email',
    ],
    ['404', json(404, {}), 'method', texts.method, 'email'],
    ['company sign-on', json(403, { code: 'sso_required' }), 'sso', texts.sso, 'email'],
    ['a changed rule', json(403, { code: 'policy_changed' }), 'again', texts.again, 'email'],
    ['sign in again', json(403, { code: 'sign_in_again' }), 'again', texts.again, 'email'],
    ['429', json(429, { code: 'ANY' }), 'wait', texts.wait, 'code'],
    ['no answer', () => new TypeError('Failed to fetch'), 'lost', texts.lost, 'code'],
    ['500', json(500, { code: 'NETWORK_NOT_ALLOWED' }), 'lost', texts.lost, 'code'],
    ['503', json(503, {}), 'lost', texts.lost, 'code'],
  ])('%s', async (_, answer, result, text, step) => {
    answers[SIGN_IN] = answer;
    const { signInWithCode } = await import('../src/api.ts');
    expect(await signInWithCode('a@b.c', '1')).toBe(result);

    const page = await form(ACME);
    await toCode(page);
    await page.submit();
    expect(page.alert()).toBe(text);
    expect(page.session).not.toHaveBeenCalled();
    expect(page.challenge).not.toHaveBeenCalled();
    // What was typed stays; a code that cannot help any more goes, and the options are read again.
    if (step === 'code') {
      expect(page.field('code')?.value).toBe('123456');
      expect(page.outdated).not.toHaveBeenCalled();
    } else {
      expect(page.field('email')?.value).toBe('a@b.c');
      expect(document.activeElement).toBe(page.field('email'));
      expect(page.outdated).toHaveBeenCalledTimes(1);
    }
  });

  it('never shows a text of the server, nor takes a code for a member of an object', async () => {
    answers[SIGN_IN] = json(403, { code: 'constructor', message: 'secret of the server' });
    const page = await form(ACME);
    await toCode(page);
    await page.submit();
    expect(page.alert()).toBe(en.auth.codeRefused);
    expect(page.host.textContent).not.toContain('secret of the server');
  });

  it('a build too old offers the reload', async () => {
    answers[SIGN_IN] = json(409, { json: { code: 'REFRESH_REQUIRED' } });
    const { onAppEvent, signInWithCode } = await import('../src/api.ts');
    const asks = vi.fn();
    onAppEvent('refresh-required', asks);
    expect(await signInWithCode('a@b.c', '1')).toBe('lost');
    expect(asks).toHaveBeenCalledTimes(1);
  });

  it("signed in, and an authenticator asked for, are the caller's", async () => {
    const page = await form(ACME);
    await toCode(page);
    await page.submit();
    expect([page.session.mock.calls.length, page.challenge.mock.calls.length]).toEqual([1, 0]);
    answers[SIGN_IN] = json(200, { twoFactorRedirect: true });
    await page.submit();
    expect([page.session.mock.calls.length, page.challenge.mock.calls.length]).toEqual([1, 1]);
  });
});

describe('sending a code', () => {
  it('is one request and one text, for a known, an unknown and a refused address', async () => {
    const seen: unknown[] = [];
    for (const email of ['known@b.c', 'nobody@b.c']) {
      const page = await form(ACME);
      asked = [];
      await page.type('email', ` ${email} `);
      await page.submit();
      seen.push({
        text: page.host.textContent?.replace(email, '<address>'),
        requests: asked.map((a) => ({ ...a, body: JSON.stringify(a.body).replace(email, '') })),
      });
      expect(asked.map((a) => a.path)).toEqual([SEND]);
      expect(asked[0]?.body).toEqual({ email, type: 'sign-in' });
      await act(async () => mounted?.root.unmount());
      mounted?.host.remove();
    }
    expect(seen[0]).toEqual(seen[1]);
    expect(seen[0]).toMatchObject({
      text: expect.stringContaining('We sent a code to <address>.'),
    });
  });

  it('says the same whatever the reason it failed, and keeps the address', async () => {
    const failed = [
      json(400, {}),
      json(403, { code: 'ANY' }),
      json(404, {}),
      json(429, {}),
      json(500, {}),
      () => new TypeError('Failed to fetch'),
    ];
    const page = await form(ACME);
    await page.type('email', 'a@b.c');
    for (const answer of failed) {
      answers[SEND] = answer;
      await page.submit();
      expect(page.alert()).toBe(en.auth.sendFailed);
      expect(page.field('email')?.value).toBe('a@b.c');
      expect(page.field('code')).toBeNull();
    }
  });

  it('moves the focus to the code, takes one with spaces, and "Use another email" goes back', async () => {
    const page = await form(ACME);
    await toCode(page, 'a@b.c', ' 482 915 ');
    expect(document.activeElement).toBe(page.field('code'));
    await page.submit();
    expect(asked.at(-1)).toMatchObject({ path: SIGN_IN, body: { email: 'a@b.c', otp: '482915' } });
    await page.pressText('Use another email');
    expect(page.field('email')?.value).toBe('a@b.c');
    expect(document.activeElement).toBe(page.field('email'));
    await page.submit();
    expect(page.field('code')?.value).toBe('');
    // A page the browser keeps in memory comes back at the same step, without the code.
    await page.type('code', '482915');
    await act(async () => window.dispatchEvent(new Event('pagehide')));
    expect(page.field('code')?.value).toBe('');
  });
});

describe('"Stay signed in"', () => {
  const BOX = '#stay-signed-in';
  const sent = () => asked.filter((a) => a.path === SIGN_IN).map((a) => a.remember);
  const open = { ...ACME, remember: true };

  it('starts unticked; ticked it is sent with the sign-in only, and kept on the device', async () => {
    let page = await form(open);
    expect(page.host.textContent).toContain('Stay signed in');
    expect(page.host.querySelector(BOX)?.getAttribute('aria-checked')).toBe('false');
    await toCode(page);
    await page.submit();
    expect(sent()).toEqual([null]);
    expect(localStorage.getItem('erp.signin')).toBeNull();

    await page.press(BOX);
    await page.submit();
    expect(sent()).toEqual([null, '1']);
    expect(asked.filter((a) => a.path !== SIGN_IN).map((a) => a.remember)).toEqual([null]);
    // Nothing else is kept: no address, no code.
    expect(JSON.parse(localStorage.getItem('erp.signin') ?? '')).toEqual({
      remember: true,
      method: 'email-code',
    });
    expect(localStorage).toHaveLength(1);

    await act(async () => mounted?.root.unmount());
    page = await form(open);
    expect(page.host.querySelector(BOX)?.getAttribute('aria-checked')).toBe('true');
    await page.press(BOX);
    expect(JSON.parse(localStorage.getItem('erp.signin') ?? '').remember).toBe(false);
  });

  it.each([
    ['not offered', ACME],
    ['no answer', null],
  ])('%s: no box, and a choice kept earlier is not sent', async (_, options) => {
    localStorage.setItem('erp.signin', '{"remember":true,"method":"email-code"}');
    const page = await form(options);
    expect(page.host.querySelector(BOX)).toBeNull();
    await toCode(page);
    await page.submit();
    expect(sent()).toEqual([null]);
  });

  it('an unreadable or closed storage is an unticked box', async () => {
    localStorage.setItem('erp.signin', 'not json');
    const page = await form(open);
    expect(page.host.querySelector(BOX)?.getAttribute('aria-checked')).toBe('false');
    const closed = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('closed');
    });
    await page.press(BOX);
    expect(page.host.querySelector(BOX)?.getAttribute('aria-checked')).toBe('true');
    closed.mockRestore();
  });
});

describe('an address that cannot be changed', () => {
  it('stands in the field, and another code is one press away', async () => {
    const page = await form(ACME, { fixedEmail: 'me@b.c' });
    expect(page.field('email')?.value).toBe('me@b.c');
    expect(page.field('email')?.readOnly).toBe(true);
    await page.submit();
    expect(page.host.textContent).toContain('We sent a code to me@b.c.');
    expect(page.host.textContent).not.toContain('Use another email');
    await page.type('code', '111111');
    await page.pressText('Send a new code');
    expect(asked.map((a) => a.path)).toEqual([SEND, SEND]);
    expect(page.field('code')?.value).toBe('');
  });
});

it('an address that takes no emailed code says so instead of a form that cannot work', async () => {
  const page = await form({ ...ACME, methods: ['google'] });
  expect(page.host.querySelector('form')).toBeNull();
  expect(page.host.textContent).toBe(en.auth.noWayIn);
});

describe('readOptions', () => {
  it('asks the server each time, for a workspace by its name', async () => {
    answers[OPTIONS] = json(200, ACME);
    const { readOptions } = await import('../src/signin-options.ts');
    expect(await readOptions()).toEqual(ACME);
    await readOptions('acme.example.test:3000&x=1');
    expect(asked).toMatchObject([
      { path: OPTIONS, cache: 'no-store' },
      { path: `${OPTIONS}?workspace=acme.example.test%3A3000%26x%3D1`, cache: 'no-store' },
    ]);
  });

  it.each([
    ['no answer', () => new TypeError('Failed to fetch')],
    ['an error', json(500, ACME)],
    ['no JSON', () => new Response('<p>')],
    ['null', json(200, null)],
    ['no list of methods', json(200, { session: 'none', methods: 'email-code' })],
  ])('%s is null', async (_, answer) => {
    answers[OPTIONS] = answer;
    const { readOptions } = await import('../src/signin-options.ts');
    expect(await readOptions()).toBeNull();
  });
});

describe('/login', () => {
  async function login() {
    window.history.replaceState(null, '', '/login');
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const { RouterProvider } = await import('@tanstack/react-router');
    const { queryClient } = await import('../src/api.ts');
    const { router } = await import('../src/router.tsx');
    const page = await render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(RouterProvider, { router }),
      ),
    );
    return { ...page, title: () => page.host.querySelector('h1')?.textContent };
  }
  const SECURED = 'Sign-in is secured by app.example.test.';

  it('options that do not come: the emailed code alone, and it works', async () => {
    answers[OPTIONS] = () => new TypeError('Failed to fetch');
    const page = await login();
    expect(page.title()).toBe('Sign in');
    expect(page.host.textContent).not.toContain('Stay signed in');
    expect(page.host.textContent).not.toContain('secured by');
    await page.type('email', 'a@b.c');
    await page.submit();
    expect(page.field('code')).not.toBeNull();
  });

  it('the emailed code alone: as without options; more than that names who secures it', async () => {
    answers[OPTIONS] = json(200, ACME);
    let page = await login();
    expect(page.host.textContent).not.toContain('secured by');
    expect(page.host.querySelector('#stay-signed-in')).toBeNull();
    await act(async () => mounted?.root.unmount());
    await vi.dynamicImportSettled();
    vi.resetModules();
    answers[OPTIONS] = json(200, { ...ACME, methods: ['email-code', 'password'], remember: true });
    page = await login();
    expect(page.host.textContent).toContain(SECURED);
    expect(page.host.querySelector('#stay-signed-in')).not.toBeNull();
    // Under the card, not in it.
    expect(page.host.querySelector('[data-slot="card"]')?.textContent).not.toContain(SECURED);
  });

  it('reads the options again when the method is not accepted any more', async () => {
    answers[OPTIONS] = json(200, { ...ACME, remember: true });
    const page = await login();
    await page.type('email', 'a@b.c');
    await page.submit();
    answers[OPTIONS] = json(200, { ...ACME, methods: ['sso'] });
    answers[SIGN_IN] = json(403, { code: 'method_not_allowed' });
    await page.type('code', '123456');
    await page.submit();
    expect(asked.filter((a) => a.path === OPTIONS)).toHaveLength(2);
    expect(page.alert()).toBe(en.auth.refusal.method);
    expect(page.host.textContent).toContain(en.auth.noWayIn);
    expect(page.host.querySelector('#stay-signed-in')).toBeNull();
  });

  it("shows the workspace's name once beside its logo, the platform's when none is read", async () => {
    fake.branding = { name: 'Acme', logoUrl: '/files/logo' };
    let page = await login();
    expect(page.host.querySelector('img')?.getAttribute('alt')).toBe('Acme');
    expect(page.host.querySelector('[data-slot="auth-logo"]')?.textContent).toBe('Acme');
    expect(page.host.textContent?.match(/Acme/g)).toHaveLength(1);
    await act(async () => mounted?.root.unmount());
    await vi.dynamicImportSettled();
    vi.resetModules();
    fake.branding = null;
    page = await login();
    expect(page.host.querySelector('[data-slot="auth-logo"]')?.textContent).toBe('Vanyre');
    expect(page.host.querySelector('[data-slot="brand-mark"]')).not.toBeNull();
  });
});
