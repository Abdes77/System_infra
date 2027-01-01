// The staff passkeys (TUI01S18): the states of `/passkeys`, the passkey button of the sign-in page,
// and "Remove authenticator" at a member. The console's own `api.ts` and `passkey.ts` run; the staff
// API, the sign-in routes and the browser's ceremony are fakes.
import type { TenantDetail } from '@erp/api-contract-admin';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  mount,
  settle,
  tx,
  type,
} from './staff-page';

const fake = vi.hoisted(() => ({
  api: { staff: { me: vi.fn() }, signin: { authenticatorRemove: vi.fn() } },
  navigate: vi.fn(),
  push: vi.fn(),
  search: {} as Record<string, unknown>,
  register: vi.fn(),
  authenticate: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('@simplewebauthn/browser', () => ({
  startRegistration: fake.register,
  startAuthentication: fake.authenticate,
}));
vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({
    navigate: fake.navigate,
    history: { push: fake.push },
    state: { location: { search: fake.search } },
  }),
}));

(globalThis as { __APP_ENV__?: string }).__APP_ENV__ = 'test';

const { LoginPage } = await import('../src/views/login');
const { PasskeysPage } = await import('../src/views/passkeys');
const { MembersTab } = await import('../src/views/tenants/members');
const { onUnauthenticated } = await import('../src/api');

const laptop = { id: 'p1', name: 'Laptop', createdAt: '2026-12-01T10:00:00Z', backedUp: false };

/** What each route answers; a test changes the ones it is about. */
let routes: Record<string, () => Response>;
let stored: (typeof laptop)[];
let permissions: string[];
/** Who is signed in; another tab of the browser may change it under the page. */
let staffId: string;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const tooOld = () => json(403, { code: 'SIGNIN_REQUIRED', reason: 'fresh' });
const sent = (route: string) => fake.fetch.mock.calls.filter(([url]) => url.endsWith(route));

beforeEach(() => {
  stored = [];
  permissions = [];
  staffId = 's1';
  routes = {
    'list-user-passkeys': () => json(200, stored),
    'generate-register-options': () => json(200, {}),
    'verify-registration': () => json(200, {}),
    'delete-passkey': () => json(200, {}),
    'generate-authenticate-options': () => json(200, {}),
    'verify-authentication': () => json(200, {}),
    'sign-out': () => json(200, {}),
  };
  fake.fetch.mockReset().mockImplementation(async (url: string) => {
    const route = Object.keys(routes).find((name) => url.endsWith(`/${name}`));
    if (!route) throw new Error(`no route ${url}`);
    return (routes[route] as () => Response)();
  });
  vi.stubGlobal('fetch', fake.fetch);
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
  fake.api.staff.me
    .mockReset()
    .mockImplementation(async () => ({ staffId, roleKey: 'owner', permissions }));
  fake.api.signin.authenticatorRemove.mockReset();
  fake.navigate.mockReset();
  fake.push.mockReset();
  fake.register.mockReset().mockResolvedValue({ id: 'new' });
  fake.authenticate.mockReset().mockResolvedValue({ id: 'used' });
  fake.search = {};
});

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

async function draw(page: React.ReactNode): Promise<HTMLElement> {
  const made = await mount(page);
  unmount = made.unmount;
  return made.host;
}
const text = () => document.body.textContent ?? '';
const k = (key: string, values?: Record<string, unknown>) => tx(`passkeysPage.${key}`, values);

async function addNamed(host: HTMLElement, name: string): Promise<void> {
  await click(button(host, k('add')));
  await type(field(dialog(), k('name')), name);
  await click(button(dialog(), 'Save'));
  await settle(20);
}

describe('/passkeys', () => {
  it('is loading, then says that there is none', async () => {
    let answer: (res: Response) => void = () => {};
    fake.fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const host = await draw(<PasskeysPage />);
    expect(text()).toContain(k('loading'));
    answer(json(200, []));
    await settle();
    expect(text()).toContain(k('emptyTitle'));
    expect(accessProblems(host)).toEqual([]);
  });

  it('says that the list could not be loaded and reads it again', async () => {
    routes['list-user-passkeys'] = () => json(500, {});
    const host = await draw(<PasskeysPage />);
    expect(text()).toContain(k('failed'));
    stored = [laptop];
    routes['list-user-passkeys'] = () => json(200, stored);
    await click(button(host, tx('pageParts.retry')));
    expect(host.querySelector('[data-passkey="Laptop"]')).not.toBeNull();
    expect(accessProblems(host)).toEqual([]);
  });

  it('ends the session when the server has none', async () => {
    const ended = vi.fn();
    const stop = onUnauthenticated(ended);
    routes['list-user-passkeys'] = () => json(401, { code: 'SECOND_FACTOR_REQUIRED' });
    await draw(<PasskeysPage />);
    stop();
    expect(ended).toHaveBeenCalled();
  });

  it('offers no new passkey in a browser without passkeys', async () => {
    vi.stubGlobal('PublicKeyCredential', undefined);
    const host = await draw(<PasskeysPage />);
    expect(text()).toContain(k('unsupported'));
    expect(buttonsIn(host, k('add'))).toEqual([]);
  });

  it('adds one under its name, and asks for a name first', async () => {
    const host = await draw(<PasskeysPage />);
    await click(button(host, k('add')));
    await click(button(dialog(), 'Save'));
    expect(dialog().textContent).toContain(tx('pageParts.issue.required'));
    expect(fake.register).not.toHaveBeenCalled();
    await type(field(dialog(), k('name')), '  Phone ');
    stored = [{ ...laptop, name: 'Phone' }];
    await click(button(dialog(), 'Save'));
    await settle(20);
    const [, init] = sent('verify-registration')[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ response: { id: 'new' }, name: 'Phone' });
    expect(dialogs()).toBe(0);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(k('added'));
    expect(host.querySelector('[data-passkey="Phone"]')).not.toBeNull();
  });

  it.each([
    ['NotAllowedError', 'closed'],
    ['InvalidStateError', 'exists'],
    ['SecurityError', 'addFailed'],
  ])('keeps the form after %s and says it', async (name, key) => {
    fake.register.mockRejectedValue(Object.assign(new Error(name), { name }));
    await addNamed(await draw(<PasskeysPage />), 'Phone');
    expect(dialog().textContent).toContain(k(key));
    expect(sent('verify-registration')).toEqual([]);
  });

  it('asks to sign in again when the sign-in is too old to add, and leads back here', async () => {
    routes['generate-register-options'] = tooOld;
    const host = await draw(<PasskeysPage />);
    await addNamed(host, 'Phone');
    expect(dialogs()).toBe(0);
    expect(host.querySelector('[data-slot="sign-in-again"]')?.textContent).toContain(k('again'));
    expect(fake.register).not.toHaveBeenCalled();
    await click(button(host, k('againButton')));
    expect(sent('sign-out')).toHaveLength(1);
    expect(fake.push).toHaveBeenCalledWith('/login?next=passkeys');
  });

  it.each([
    ['refused', () => json(429, {})],
    [
      'not answered',
      () => {
        throw new TypeError('no connection');
      },
    ],
  ])(
    'leads on only once the server ended the session, when its first answer was %s',
    async (_what, answer) => {
      routes['generate-register-options'] = tooOld;
      routes['sign-out'] = answer;
      const host = await draw(<PasskeysPage />);
      await addNamed(host, 'Phone');
      await click(button(host, k('againButton')));
      expect(sent('sign-out')).toHaveLength(1);
      expect(fake.push).not.toHaveBeenCalled();
      // Until then the cover of Root says so (sign-out.test.tsx). It asks again once the page is back.
      routes['sign-out'] = () => json(200, {});
      window.dispatchEvent(new Event('online'));
      await settle(20);
      expect(sent('sign-out')).toHaveLength(2);
      expect(fake.push).toHaveBeenCalledWith('/login?next=passkeys');
    },
  );

  it('adds none for somebody else who signed in meanwhile', async () => {
    const host = await draw(<PasskeysPage />);
    await click(button(host, k('add')));
    await type(field(dialog(), k('name')), 'Phone');
    staffId = 's2';
    await click(button(dialog(), 'Save'));
    await settle(20);
    expect(sent('generate-register-options')).toEqual([]);
    expect(fake.register).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain(tx('pageParts.issue.other_staff'));
  });

  it('removes none for somebody else who signed in meanwhile', async () => {
    stored = [laptop];
    const host = await draw(<PasskeysPage />);
    await click(button(host, k('removeNamed', { name: 'Laptop' })));
    staffId = 's2';
    await click(button(dialog(), k('remove')));
    await settle(20);
    expect(sent('delete-passkey')).toEqual([]);
    expect(dialog().textContent).toContain(tx('pageParts.issue.other_staff'));
  });

  it('removes one after a question', async () => {
    stored = [laptop];
    const host = await draw(<PasskeysPage />);
    await click(button(host, k('removeNamed', { name: 'Laptop' })));
    expect(dialog().textContent).toContain(k('removeText', { name: 'Laptop' }));
    expect(sent('delete-passkey')).toEqual([]);
    stored = [];
    await click(button(dialog(), k('remove')));
    await settle(20);
    const [, init] = sent('delete-passkey')[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ id: 'p1' });
    expect(dialogs()).toBe(0);
    expect(text()).toContain(k('removed'));
    expect(text()).toContain(k('emptyTitle'));
  });

  it('keeps the question when removing fails, and asks to sign in again when too old', async () => {
    stored = [laptop];
    routes['delete-passkey'] = () => json(500, {});
    const host = await draw(<PasskeysPage />);
    await click(button(host, k('removeNamed', { name: 'Laptop' })));
    await click(button(dialog(), k('remove')));
    await settle(20);
    expect(dialog().textContent).toContain(k('removeFailed'));
    routes['delete-passkey'] = tooOld;
    await click(button(dialog(), k('remove')));
    await settle(20);
    expect(dialogs()).toBe(0);
    expect(text()).toContain(k('again'));
  });
});

describe('"Sign in with a passkey"', () => {
  const passkey = () => tx('signIn.passkey');

  it('signs in without a further code and goes to the start', async () => {
    const host = await draw(<LoginPage />);
    await click(button(host, passkey()));
    await settle(20);
    expect(fake.navigate).toHaveBeenCalledWith({ to: '/' });
    expect(host.querySelector('#totp')).toBeNull();
  });

  it('goes back to the passkeys page after "Sign in again"', async () => {
    fake.search = { next: 'passkeys' };
    const host = await draw(<LoginPage />);
    await click(button(host, passkey()));
    await settle(20);
    expect(fake.navigate).toHaveBeenCalledWith({ to: '/passkeys' });
  });

  it('takes no other address from the URL', async () => {
    fake.search = { next: 'https://elsewhere.test' };
    const host = await draw(<LoginPage />);
    await click(button(host, passkey()));
    await settle(20);
    expect(fake.navigate).toHaveBeenCalledWith({ to: '/' });
  });

  it.each([
    ['a closed dialog', () => fake.authenticate.mockRejectedValue(new Error('NotAllowedError'))],
    ['a refused passkey', () => (routes['verify-authentication'] = () => json(401, {}))],
    ['no options', () => (routes['generate-authenticate-options'] = () => json(429, {}))],
  ])('says one text for %s', async (_what, arrange) => {
    arrange();
    const host = await draw(<LoginPage />);
    await click(button(host, passkey()));
    await settle(20);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(tx('signIn.passkeyRefused'));
    expect(fake.navigate).not.toHaveBeenCalled();
  });

  it('is not offered by a browser without passkeys', async () => {
    vi.stubGlobal('PublicKeyCredential', undefined);
    const host = await draw(<LoginPage />);
    expect(buttonsIn(host, passkey())).toEqual([]);
  });

  it('has a language switch of 44 px on a phone', async () => {
    const host = await draw(<LoginPage />);
    expect(host.querySelector('select')?.style.minHeight).toContain('2.75rem');
  });
});

describe('"Remove authenticator" at a member', () => {
  const tenant = {
    id: 't1',
    name: 'Acme',
    members: [{ userId: 'u1', name: 'Ann', email: 'ann@x.test', joinedAt: '2026-12-01T00:00:00Z' }],
  } as unknown as TenantDetail;
  const m = (key: string, values?: Record<string, unknown>) => tx(`members.${key}`, values);
  const tab = () => <MembersTab tenant={tenant} canSignInAs={false} staffId="s1" />;
  const named = () => m('removeAuthFor', { name: 'Ann' });

  it('is offered only with the right tenants.write', async () => {
    permissions = ['tenants.read', 'support.signin'];
    const host = await draw(tab());
    expect(buttonsIn(host, named())).toEqual([]);
    expect(host.querySelectorAll('thead th')).toHaveLength(3);
  });

  async function ask(): Promise<HTMLElement> {
    permissions = ['tenants.write'];
    const host = await draw(tab());
    await click(button(host, named()));
    expect(dialog().textContent).toContain(
      m('removeAuthText', { name: 'Ann', email: 'ann@x.test', workspace: 'Acme' }),
    );
    expect(fake.api.signin.authenticatorRemove).not.toHaveBeenCalled();
    return host;
  }
  async function answer(): Promise<void> {
    await click(button(dialog(), m('removeAuth')));
    await settle(20);
  }

  it.each([
    [true, 'removeAuthDone'],
    [false, 'removeAuthNone'],
  ])('asks first, then answers removed=%s', async (removed, key) => {
    fake.api.signin.authenticatorRemove.mockResolvedValue({ removed, sessionsEnded: 0 });
    const host = await ask();
    await answer();
    expect(fake.api.signin.authenticatorRemove).toHaveBeenCalledWith({
      tenantId: 't1',
      userId: 'u1',
    });
    expect(dialogs()).toBe(0);
    expect(host.querySelector('[role="status"]')?.textContent).toBe(m(key, { name: 'Ann' }));
  });

  it('removes nothing for somebody else who signed in meanwhile', async () => {
    await ask();
    staffId = 's2';
    await answer();
    expect(fake.api.signin.authenticatorRemove).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain(tx('pageParts.issue.other_staff'));
  });

  it('says in the question why it was not done', async () => {
    fake.api.signin.authenticatorRemove.mockRejectedValue(
      Object.assign(new Error('no'), { code: 'NOT_FOUND' }),
    );
    await ask();
    await answer();
    expect(dialog().textContent).toContain(tx('pageParts.issue.not_found'));
    fake.api.signin.authenticatorRemove.mockRejectedValue(new Error('lost'));
    await answer();
    expect(dialog().textContent).toContain(m('removeAuthUnsure'));
  });
});
