// The sign-out of the staff app through its real router, root and shell: whoever is still signed in
// is told so, and nothing leads to the sign-in page before the server has said that the session ended.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { __APP_ENV__?: string }).__APP_ENV__ = 'production';

const fake = vi.hoisted(() => ({ signedIn: true, answers: [] as (number | null)[] }));
type Interceptor = (options: { next: () => Promise<unknown> }) => Promise<unknown>;
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    constructor(private options: { interceptors: Interceptor[] }) {}
    /** Through the app's own interceptors, which know whether somebody is signing out. */
    call(path: readonly string[]) {
      return this.options.interceptors.reduce<() => Promise<unknown>>(
        (next, interceptor) => () => interceptor({ next }),
        () => this.answer(path.join('.')),
      )();
    }
    async answer(name: string) {
      if (!fake.signedIn) throw Object.assign(new Error('no'), { code: 'UNAUTHENTICATED' });
      if (name === 'staff.me') {
        return { staffId: 's1', roleKey: 'owner', permissions: ['tenants.read'] };
      }
      return { tenants: [], nextCursor: null };
    }
  },
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const { left } = en.auth;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
const { meQuery, queryClient, signOut: leave } = await import('../src/api');
const { router } = await import('../src/router');

/** The headers of each sign-out that was sent. */
let asked: Record<string, string>[] = [];
let host: HTMLElement;
let root: Root;

async function settle() {
  for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
const until = (check: () => void) =>
  vi.waitFor(async () => {
    await settle();
    check();
  }, 15_000);
const press = async (label: string) => {
  const found = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no "${label}" in: ${document.body.textContent}`);
  await act(async () => found.click());
  await settle();
};

beforeEach(async () => {
  Object.assign(fake, { signedIn: true, answers: [] });
  vi.stubGlobal('__BUILD_ID__', 'test');
  asked = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url !== '/api/auth/sign-out') return Response.json({ design: 'default' });
    asked.push(init?.headers as Record<string, string>);
    const answer = fake.answers.length > 0 ? fake.answers.shift() : 200;
    if (typeof answer !== 'number') throw new TypeError('Failed to fetch');
    if (answer === 200) fake.signedIn = false;
    const body = answer === 409 ? '{"code":"ANOTHER_SESSION"}' : '{}';
    return new Response(body, { status: answer });
  });
  queryClient.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>
      </QueryClientProvider>,
    ),
  );
  await act(async () => void router.navigate({ to: '/tenants' }));
  await until(() => expect(document.querySelector('[data-slot="user-menu"]')).not.toBeNull());
}, 30_000);
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function signOut() {
  const menu = document.querySelector<HTMLElement>('[data-slot="user-menu"]');
  await act(async () => {
    menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await settle();
  await press(en.admin.shell.signOut);
}

describe('the sign-out of the staff app', () => {
  it('leads to the sign-in page once the server has said so', async () => {
    await signOut();
    await until(() => expect(router.state.location.pathname).toBe('/login'));
    expect(host.textContent).not.toContain(left.again);
  }, 30_000);

  it.each([
    [429, 'refused'],
    [503, 'refused'],
    [null, 'unknown'],
  ] as const)(
    'answered %s: says so, keeps nothing that was read, and asks again',
    async (status, key) => {
      fake.answers = [status, status];
      queryClient.setQueryData(['tenants', 'kept'], 'of the person');
      await signOut();
      expect(host.textContent).toContain(left.title[key]);
      expect(host.textContent).toContain(left.text[key]);
      expect(document.querySelector('[data-slot="user-menu"]')).toBeNull();
      expect(router.state.location.pathname).toBe('/tenants');
      expect(queryClient.getQueryData(['tenants', 'kept'])).toBeUndefined();
      // Nothing is read for them under the cover.
      await expect(queryClient.fetchQuery({ ...meQuery(), retry: false })).rejects.toThrow(
        'signing out',
      );
      await press(left.again);
      expect(host.textContent).toContain(left.title[key]);
      await press(left.again);
      await until(() => expect(router.state.location.pathname).toBe('/login'));
      await until(() => expect(host.textContent).toContain(en.admin.signIn.sendCode));
    },
    30_000,
  );

  it('keeps the address of the sign-in page that the one who asked has led to meanwhile', async () => {
    fake.answers = [503];
    // Asked for by a page that leads on by itself, as "Sign in again" of the passkeys page does.
    await act(async () => void leave());
    await settle();
    expect(host.textContent).toContain(left.title.refused);
    // Should that page come first, once the server has said yes.
    await act(async () => router.history.push('/login?next=passkeys'));
    await settle();
    expect(host.textContent).toContain(left.title.refused);
    await press(left.again);
    await until(() => expect(host.textContent).toContain(en.admin.signIn.sendCode));
    expect(router.state.location.href).toBe('/login?next=passkeys');
  }, 30_000);

  // Last: the page is loaded anew then, which this environment cannot do; its modules are done with.
  it('names the staff member of this page; for another sign-in it asks no more and draws nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fake.answers = [503, 409];
    await signOut();
    await press(left.again);
    await settle();
    expect(host.textContent).toBe('');
    expect(asked).toHaveLength(2);
    const [first, second] = asked;
    expect(first?.['x-erp-sign-out-of']).toBe('s1');
    expect(first).not.toHaveProperty('x-erp-sign-out-asked-ago');
    expect(second?.['x-erp-sign-out-of']).toBe('s1');
    expect(second?.['x-erp-sign-out-asked-ago']).toMatch(/^\d+$/);
    expect(router.state.location.pathname).toBe('/tenants');
  }, 30_000);
});
