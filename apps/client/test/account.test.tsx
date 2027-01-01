// The account page (`/account`): each section in each state, the two questions of the authenticator
// with and without a password, passkeys, and that codes and passwords stay on the screen.
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  en,
  expectText,
  fake,
  json,
  open,
  options,
  posted,
  reset,
  script,
  settle,
  tell,
  unmount,
  until,
} from './account-harness.ts';

const webauthn = vi.hoisted(() => ({
  register: vi.fn(async () => ({ id: 'credential' })) as ReturnType<typeof vi.fn>,
}));
vi.mock('@orpc/client', async () => {
  const { fakeApi } = await import('./account-harness.ts');
  return { createORPCClient: () => fakeApi() };
});
vi.mock('@simplewebauthn/browser', () => ({
  startRegistration: webauthn.register,
  startAuthentication: vi.fn(),
}));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => (globalThis as { erpAccountHost?: boolean }).erpAccountHost !== false,
}));
vi.mock('../src/sign-in-again.ts', async (original) => ({
  ...(await original<typeof import('../src/sign-in-again.ts')>()),
  // Read by the page in the tick in which it asks, as the real one is.
  againWindow: () =>
    (globalThis as { erpAccountFake?: { windowOpens: boolean } }).erpAccountFake?.windowOpens
      ? { reason: 'fresh', methods: undefined, focus: undefined }
      : null,
  signInAgain: async () => {
    const harness = await import('./account-harness.ts');
    harness.fake.askedAgain += 1;
    return harness.fake.signsInAgain;
  },
}));

const T = en.auth.account;
const DISABLE = '/api/auth/two-factor/disable';
const CODES_PATH = '/api/auth/two-factor/generate-backup-codes';
const OPTIONS_PATH = '/api/auth/passkey/generate-register-options';
const VERIFY_PATH = '/api/auth/passkey/verify-registration';
const DELETE_PATH = '/api/auth/passkey/delete-passkey';
const CODES = Array.from({ length: 10 }, (_, i) => `nW${i}eC-oD${i}eS`);
const PASSWORD = 'correct horse battery';
const PASSKEY = {
  id: 'p1',
  name: 'Laptop',
  createdAt: '2026-12-01T10:00:00.000Z',
  deviceType: 'singleDevice',
  backedUp: false,
};

beforeAll(async () => {
  reset();
  await import('../src/router.tsx');
  await import('../src/views/account/index.tsx');
  await unmount();
}, 30_000);
beforeEach(() => {
  reset();
  webauthn.register.mockClear();
  webauthn.register.mockImplementation(async () => ({ id: 'credential' }));
  (globalThis as { erpAccountHost?: boolean }).erpAccountHost = true;
});
afterEach(unmount);

describe('the way to the page', () => {
  it('leads without a session to the sign-in, which comes back with workspace and next', async () => {
    fake.owner = null;
    fake.errors['tenants.mine'] = 'UNAUTHENTICATED';
    const app = await open('/account?workspace=acme.ws.localhost&next=%2Fp%2F1');
    const url = new URL(app.at(), 'http://app.localhost');
    expect(url.pathname).toBe('/login');
    const back = new URL(url.searchParams.get('next') ?? '', url);
    expect(back.pathname).toBe('/account');
    expect(back.searchParams.get('workspace')).toBe('acme.ws.localhost');
    expect(back.searchParams.get('next')).toBe('/p/1');
  });

  it('is not found on a workspace, which is asked nothing for it', async () => {
    (globalThis as { erpAccountHost?: boolean }).erpAccountHost = false;
    const app = await open();
    expectText(app, en.shell.notFoundTitle);
    expect(fake.called.filter(([name]) => name.startsWith('signin.'))).toEqual([]);
  });

  it('says whose account it is, and "Not you? Sign out" signs out', async () => {
    const app = await open();
    expectText(app, `${T.signedInAs} mia@acme.test.`, T.notYou);
    expect(app.section(en.auth.password)).not.toBeNull();
    await app.press(en.auth.signOut, document.querySelector('main p'));
    await until(() => expect(app.router.state.location.pathname).toBe('/login'));
    expect(posted.map((p) => p.path)).toContain('/api/auth/sign-out');
    expect(app.at()).toBe('/login');
  });

  it('says that the account could not be loaded, and tries again', async () => {
    fake.errors['signin.account'] = 'INTERNAL_SERVER_ERROR';
    const app = await open();
    await until(() => expectText(app, T.failed));
    fake.errors = {};
    await app.press(en.auth.secondFactor.tryAgain);
    expectText(app, `${T.signedInAs} mia@acme.test.`);
  });
});

describe('the sections', () => {
  it('shows none for a method that is not deployed', async () => {
    fake.facts.deployed = ['email-code'];
    const app = await open();
    for (const title of [en.auth.password, T.authenticator.title, T.passkeys.title, T.linked.title])
      expect(app.section(title)).toBeNull();
    expect(app.section(T.signIns.title)).not.toBeNull();
  });

  it.each([
    [true, T.password.set, T.password.change],
    [false, T.password.none, T.password.add],
  ])('password set %s: says so and leads to the page that sets one', async (set, said, label) => {
    fake.facts.password = set;
    const app = await open();
    const section = app.section(en.auth.password);
    expect(section?.textContent).toContain(said);
    expect(section?.textContent).toContain(en.auth.reset.signsOut);
    await app.press(label, section);
    expect(app.router.state.location.pathname).toBe('/login/password');
    expect(app.router.state.location.state.signinEmail).toBe('mia@acme.test');
  });

  it('shows Google and Microsoft, linked or not, with no way to change them', async () => {
    fake.facts.providers = ['google'];
    const app = await open();
    const section = app.section(T.linked.title);
    expect(section?.textContent).toContain('Google: linked');
    expect(section?.textContent).toContain('Microsoft: not linked');
    expect(section?.textContent).toContain(T.linked.how);
    expect(section?.querySelectorAll('button, a')).toHaveLength(0);
  });

  it('leads to the set-up of an authenticator, and back here', async () => {
    const app = await open();
    const section = app.section(T.authenticator.title);
    expect(section?.textContent).toContain(T.authenticator.off);
    await app.press(en.auth.secondFactor.setUp, section);
    expect(app.at()).toBe('/login/second-factor?setup=1&next=%2Faccount');
  });
});

describe('the two questions of the authenticator', () => {
  const cases = [
    ['remove', T.authenticator.remove, DISABLE, T.authenticator.removeTitle],
    ['codes', T.authenticator.newCodes, CODES_PATH, T.authenticator.codesTitle],
  ] as const;
  const good = (path: string) =>
    json(200, path === DISABLE ? { status: true } : { status: true, backupCodes: CODES });

  it.each(cases)('%s, with a password: asks for it and sends it', async (_, label, path, title) => {
    fake.facts.authenticator = true;
    const app = await open();
    await app.press(label, app.section(T.authenticator.title));
    expect(app.dialog()?.textContent).toContain(title);
    expect(app.button(en.auth.secondFactor.forgottenPassword)).toBeDefined();
    script[path] = [json(400, { code: 'INVALID_PASSWORD' }), good(path)];
    await app.fill('#account-password', 'wrong one, really');
    await app.submit('#account-password');
    expect(app.dialog()?.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(app.dialog()?.textContent).toContain(T.problem.wrongPassword);
    expect(document.querySelector<HTMLInputElement>('#account-password')?.value).toBe('');
    await app.fill('#account-password', PASSWORD);
    await app.submit('#account-password');
    expect(posted.filter((p) => p.path === path).map((p) => p.body)).toEqual([
      { password: 'wrong one, really' },
      { password: PASSWORD },
    ]);
    expect(app.kept()).not.toContain(PASSWORD);
  });

  it.each(cases)('%s, without a password: asks for none', async (_, label, path) => {
    fake.facts.authenticator = true;
    fake.facts.password = false;
    const app = await open();
    await app.press(label, app.section(T.authenticator.title));
    expect(app.dialog()?.querySelector('input')).toBeNull();
    script[path] = [good(path)];
    await app.press(label);
    expect(posted.filter((p) => p.path === path).map((p) => p.body)).toEqual([{}]);
  });

  it('says of removing that a workspace which requires it asks for a new set-up', async () => {
    fake.facts.authenticator = true;
    const app = await open();
    await app.press(T.authenticator.remove, app.section(T.authenticator.title));
    expect(app.dialog()?.textContent).toContain(T.authenticator.required);
    await app.press(en.common.cancel);
    expect(app.dialog()).toBeNull();
    expect(posted).toEqual([]);
  });

  it('shows the ten codes once, kept nowhere, and closes only when they are saved', async () => {
    fake.facts.authenticator = true;
    fake.facts.password = false;
    const app = await open();
    script[CODES_PATH] = [good(CODES_PATH)];
    await app.press(T.authenticator.newCodes, app.section(T.authenticator.title));
    await app.press(T.authenticator.newCodes);
    for (const code of CODES) expectText(app, code);
    const close = () => app.button(en.common.close, app.dialog() as HTMLElement);
    expect(close()?.disabled).toBe(true);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await settle();
    expectText(app, CODES[0] as string, en.auth.secondFactor.saveFirst);
    await act(async () => app.router.history.push('/'));
    await settle();
    expect(app.router.state.location.pathname).toBe('/account');
    for (const code of CODES) expect(app.kept()).not.toContain(code);
    await act(async () => document.querySelector<HTMLElement>('#second-factor-saved')?.click());
    await app.press(en.common.close);
    expect(app.dialog()).toBeNull();
    for (const code of CODES) expect(app.text()).not.toContain(code);
  });

  it('new codes whose answer is lost: says that the old ones may be dead, and asks again', async () => {
    fake.facts.authenticator = true;
    fake.facts.password = false;
    const app = await open();
    script[CODES_PATH] = [new TypeError('Failed to fetch'), good(CODES_PATH)];
    await app.press(T.authenticator.newCodes, app.section(T.authenticator.title));
    await app.press(T.authenticator.newCodes);
    expect(app.dialog()?.textContent).toContain(T.problem.codesLost);
    await app.press(T.authenticator.newCodes);
    for (const code of CODES) expectText(app, code);
  });

  it('is not left while new codes are on their way, also with the question closed', async () => {
    fake.facts.authenticator = true;
    fake.facts.password = false;
    const app = await open();
    let answer = (_: Response) => {};
    script[CODES_PATH] = [new Promise<Response>((resolve) => (answer = resolve))];
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);
    await app.press(T.authenticator.newCodes, app.section(T.authenticator.title));
    await app.press(T.authenticator.newCodes);
    await app.press(en.common.cancel);
    expect(app.dialog()).toBeNull();
    expect(unload()).toBe(true);
    await act(async () => app.router.history.push('/'));
    await settle();
    expect(app.router.state.location.pathname).toBe('/account');
    await act(async () => answer(good(CODES_PATH)));
    await settle();
    for (const code of CODES) expectText(app, code);
  });

  it('new codes whose answer is lost after the question was closed: the page says it all the same', async () => {
    fake.facts.authenticator = true;
    fake.facts.password = false;
    const app = await open();
    let lose = (_: Error) => {};
    script[CODES_PATH] = [new Promise<Response>((_, reject) => (lose = reject))];
    await app.press(T.authenticator.newCodes, app.section(T.authenticator.title));
    await app.press(T.authenticator.newCodes);
    await app.press(en.common.cancel);
    await act(async () => lose(new TypeError('Failed to fetch')));
    await settle();
    expect(app.dialog()).toBeNull();
    const section = () => app.section(T.authenticator.title);
    expect(section()?.querySelector('[role="alert"]')?.textContent).toBe(T.problem.codesLost);
    // Asked again, the new question starts without it.
    await app.press(T.authenticator.newCodes, section());
    expect(app.text()).not.toContain(T.problem.codesLost);
  });

  it('a typed password goes when the browser leaves the page', async () => {
    fake.facts.authenticator = true;
    const app = await open();
    await app.press(T.authenticator.remove, app.section(T.authenticator.title));
    const field = document.querySelector<HTMLInputElement>('#account-password');
    if (field) field.value = 'typed';
    await act(async () => window.dispatchEvent(new Event('pagehide')));
    expect(field?.value).toBe('');
  });

  it('forgets codes, questions and typed text when another person signed in meanwhile', async () => {
    fake.facts.authenticator = true;
    fake.facts.password = false;
    const app = await open();
    script[CODES_PATH] = [good(CODES_PATH)];
    await app.press(T.authenticator.newCodes, app.section(T.authenticator.title));
    await app.press(T.authenticator.newCodes);
    expectText(app, CODES[0] as string);
    fake.owner = { id: 'u2', email: 'noa@acme.test' };
    fake.facts = { ...fake.facts, email: 'noa@acme.test' };
    await act(async () => tell('u2'));
    await until(() => expectText(app, 'noa@acme.test'));
    expect(app.dialog()).toBeNull();
    for (const code of CODES) expect(app.text()).not.toContain(code);
    expect(app.text()).not.toContain('mia@acme.test');
  });

  it('reads the answer again on coming back, and goes with another address', async () => {
    const app = await open();
    await app.press(T.addPasskey);
    await app.fill('#account-passkey-name', 'typed by Mia');
    fake.facts = { ...fake.facts, email: 'noa@acme.test' };
    await app.focus();
    await until(() => expectText(app, 'noa@acme.test'));
    expect(document.querySelector('#account-passkey-name')).toBeNull();
  });

  it.each([
    [json(401, { code: 'method_switched_off' }), T.problem.switchedOff],
    [json(403, { code: 'support_not_allowed' }), T.problem.support],
    [json(429, {}), T.problem.wait],
    [new TypeError('Failed to fetch'), T.problem.lost],
  ])('says why a change was refused (%#)', async (answer, said) => {
    fake.facts.authenticator = true;
    fake.facts.password = false;
    const app = await open();
    script[DISABLE] = [answer];
    await app.press(T.authenticator.remove, app.section(T.authenticator.title));
    await app.press(T.authenticator.remove);
    expect(app.dialog()?.textContent).toContain(said);
  });

  it('asks to sign in again for a sign-in that is too old, then the person presses again', async () => {
    fake.facts.authenticator = true;
    fake.facts.password = false;
    const app = await open();
    script[DISABLE] = [
      json(403, { code: 'SIGNIN_REQUIRED', reason: 'fresh' }),
      json(200, { status: true }),
    ];
    await app.press(T.authenticator.remove, app.section(T.authenticator.title));
    await app.press(T.authenticator.remove);
    expect(fake.askedAgain).toBe(1);
    expect(app.dialog()?.textContent).toContain(T.problem.again);
    await app.press(T.authenticator.remove);
    expect(app.dialog()).toBeNull();
    expect(posted.filter((p) => p.path === DISABLE)).toHaveLength(2);
  });

  it.each([
    // Signed in there a moment ago: no window opens, so the page itself answers the press.
    [false, T.problem.general],
    // The person closed the window: they know why nothing was done.
    [true, null],
  ])('a sign-in that is too old and not renewed (window opens: %s)', async (opens, said) => {
    fake.facts.authenticator = true;
    fake.facts.password = false;
    fake.signsInAgain = false;
    fake.windowOpens = opens;
    const app = await open();
    script[DISABLE] = [json(403, { code: 'SIGNIN_REQUIRED', reason: 'fresh' })];
    await app.press(T.authenticator.remove, app.section(T.authenticator.title));
    await app.press(T.authenticator.remove);
    expect(fake.askedAgain).toBe(1);
    // The question stays for the next press, and its button works again.
    expect(app.dialog()?.textContent).toContain(T.authenticator.removeTitle);
    expect(app.button(T.authenticator.remove, app.dialog() as HTMLElement)?.disabled).toBe(false);
    const told = [...(app.dialog()?.querySelectorAll('[role="alert"], [role="status"]') ?? [])];
    expect(told.map((p) => p.textContent)).toEqual(said ? [said] : []);
  });
});

describe('passkeys', () => {
  it('lists name, day and where each is kept; there is no rename', async () => {
    fake.facts.passkeys = [
      PASSKEY,
      { ...PASSKEY, id: 'p2', name: null, backedUp: true, deviceType: 'multiDevice' },
    ];
    const app = await open();
    const section = app.section(T.passkeys.title);
    const rows = [...(section?.querySelectorAll('li') ?? [])].map((li) => li.textContent);
    expect(rows[0]).toContain('Laptop');
    expect(rows[0]).toContain('Added on Dec 1, 2026');
    expect(rows[0]).toContain(T.passkeys.local);
    expect(rows[1]).toContain(T.passkeys.unnamed);
    expect(rows[1]).toContain(T.passkeys.synced);
    expect(section?.querySelectorAll('button')).toHaveLength(3);
  });

  it('says that there is none, and that a browser without passkeys cannot add one', async () => {
    vi.stubGlobal('PublicKeyCredential', undefined);
    const app = await open();
    const section = app.section(T.passkeys.title);
    expect(section?.textContent).toContain(T.passkeys.empty);
    expect(section?.textContent).toContain(en.auth.passkey.unsupported);
    expect(app.button(T.addPasskey)).toBeUndefined();
  });

  it('adds one under the typed name, at most 64 characters', async () => {
    const app = await open();
    await app.press(T.addPasskey);
    const field = () => document.querySelector<HTMLInputElement>('#account-passkey-name');
    expect(field()?.maxLength).toBe(64);
    script[OPTIONS_PATH] = [json(200, { challenge: 'c' })];
    script[VERIFY_PATH] = [json(200, {})];
    await app.fill('#account-passkey-name', '  Phone ');
    fake.facts.passkeys = [{ ...PASSKEY, name: 'Phone' }];
    await app.submit('#account-passkey-name');
    await until(() => expect(field()).toBeNull());
    expect(posted.find((p) => p.path === VERIFY_PATH)?.body).toEqual({
      response: { id: 'credential' },
      name: 'Phone',
    });
    expect(app.section(T.passkeys.title)?.textContent).toContain('Phone');
    // No workspace was asked for.
    expect(app.text()).not.toContain('Continue to');
  });

  it.each([
    ['NotAllowedError', T.problem.closed],
    ['InvalidStateError', T.problem.exists],
  ])('keeps the typed name when the dialog ends with %s', async (name, said) => {
    const app = await open();
    await app.press(T.addPasskey);
    script[OPTIONS_PATH] = [json(200, { challenge: 'c' })];
    webauthn.register.mockRejectedValueOnce(Object.assign(new Error(name), { name }));
    await app.fill('#account-passkey-name', 'Phone');
    await app.submit('#account-passkey-name');
    await until(() => expectText(app, said));
    expect(document.querySelector<HTMLInputElement>('#account-passkey-name')?.value).toBe('Phone');
    expect(posted.map((p) => p.path)).not.toContain(VERIFY_PATH);
  });

  it('says that it did not work when the answer cannot be read, and keeps the name', async () => {
    const app = await open();
    await app.press(T.addPasskey);
    script[OPTIONS_PATH] = [new Response('<html>not what was asked for</html>', { status: 200 })];
    await app.fill('#account-passkey-name', 'Phone');
    await app.submit('#account-passkey-name');
    await until(() => expectText(app, T.problem.general));
    expect(webauthn.register).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLInputElement>('#account-passkey-name')?.value).toBe('Phone');
    expect(app.button(T.passkeys.create)?.disabled).toBe(false);
  });

  it('says that it did not work when the code for passkeys cannot be loaded', async () => {
    const app = await open();
    await app.press(T.addPasskey);
    await app.fill('#account-passkey-name', 'Phone');
    // After `open`, which loads the modules afresh: the chunk is asked for on the press.
    vi.doMock('../src/passkey.ts', () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    });
    try {
      await app.submit('#account-passkey-name');
      await until(() => expectText(app, T.problem.general));
    } finally {
      vi.doUnmock('../src/passkey.ts');
    }
    expect(posted).toEqual([]);
    expect(document.querySelector<HTMLInputElement>('#account-passkey-name')?.value).toBe('Phone');
    expect(app.button(T.passkeys.create)?.disabled).toBe(false);
  });

  it('keeps the typed name through a new sign-in for one that is too old', async () => {
    const app = await open();
    await app.press(T.addPasskey);
    script[OPTIONS_PATH] = [json(403, { code: 'SIGNIN_REQUIRED', reason: 'fresh' })];
    await app.fill('#account-passkey-name', 'Phone');
    await app.submit('#account-passkey-name');
    await until(() => expectText(app, T.problem.again));
    expect(fake.askedAgain).toBe(1);
    expect(document.querySelector<HTMLInputElement>('#account-passkey-name')?.value).toBe('Phone');
  });

  it('removes one after a question', async () => {
    fake.facts.passkeys = [PASSKEY];
    const app = await open();
    await app.press('Remove the passkey Laptop');
    expect(app.dialog()?.textContent).toContain(T.passkeys.removeTitle);
    expect(posted).toEqual([]);
    script[DELETE_PATH] = [json(200, { status: true })];
    fake.facts.passkeys = [];
    await app.press(T.passkeys.remove);
    expect(posted.find((p) => p.path === DELETE_PATH)?.body).toEqual({ id: 'p1' });
    expect(app.dialog()).toBeNull();
    expectText(app, T.passkeys.empty);
  });

  it('after adding one for a workspace, "Continue" makes the hand-off', async () => {
    const assign = vi.fn();
    const app = await open('/account?workspace=acme.ws.localhost&next=%2Fp%2F1');
    expect(app.text()).not.toContain('Continue to');
    await app.press(T.addPasskey);
    script[OPTIONS_PATH] = [json(200, { challenge: 'c' })];
    script[VERIFY_PATH] = [json(200, {})];
    Object.assign(options, {
      workspace: { tenantId: 't1', host: 'acme.ws.localhost', name: 'Acme' },
    });
    await app.fill('#account-passkey-name', 'Phone');
    await app.submit('#account-passkey-name');
    await until(() => expectText(app, 'Continue to'));
    const { location } = window;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: Object.assign(new URL(location.href), { assign }),
    });
    try {
      await app.press(
        app.button('Continue to Acme') ? 'Continue to Acme' : 'Continue to acme.ws.localhost',
      );
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: location });
    }
    expect(fake.called.find(([name]) => name === 'tenants.handoff')?.[1]).toEqual({
      tenantId: 't1',
      host: 'acme.ws.localhost',
      next: '/p/1',
    });
    expect(assign).toHaveBeenCalled();
  });
});

describe('a workspace that still does not open', () => {
  it('leads from "Continue" to the picker, which says what the workspace accepts', async () => {
    const app = await open('/account?workspace=acme.ws.localhost&next=%2Fp%2F1');
    await app.press(T.addPasskey);
    script[OPTIONS_PATH] = [json(200, { challenge: 'c' })];
    script[VERIFY_PATH] = [json(200, {})];
    Object.assign(options, {
      workspace: { tenantId: 't1', host: 'acme.ws.localhost', name: 'Acme' },
    });
    await app.fill('#account-passkey-name', 'Phone');
    await app.submit('#account-passkey-name');
    await until(() => expect(app.button('Continue to Acme')).toBeDefined());
    // The rules changed meanwhile: neither the passkey nor the emailed code is accepted now.
    fake.errors['tenants.handoff'] = 'SIGNIN_REQUIRED';
    fake.errorData['tenants.handoff'] = { reason: 'policy', methods: ['password'] };
    await app.press('Continue to Acme');
    await until(() => expect(app.router.state.location.pathname).toBe('/'));
    // The address is there before the page is drawn.
    await until(() => expectText(app, 'Acme accepts:', en.auth.with.password));
    expect(app.router.state.location.state.signinRefused).toMatchObject({
      is: 'methods',
      host: 'acme.ws.localhost',
      next: '/p/1',
      user: 'u1',
    });
    // No passkey is accepted there, so the way back here is not offered.
    expect(app.button(T.addPasskey)).toBeUndefined();
  });
});

describe("the picker's ways to the page", () => {
  it('has "Account security" only where more than the emailed code is offered', async () => {
    const app = await open('/');
    await until(() => expectText(app, T.menu));
    await act(async () => document.querySelector<HTMLAnchorElement>('a[href="/account"]')?.click());
    await until(() => expect(app.router.state.location.pathname).toBe('/account'));
  });

  it('has none with the emailed code alone', async () => {
    Object.assign(options, { methods: ['email-code'] });
    const app = await open('/');
    await settle(30);
    expectText(app, en.shell.chooseWorkspace);
    expect(app.text()).not.toContain(T.menu);
  });

  it('offers "Add a passkey" for a workspace that accepts only passkeys', async () => {
    fake.errors['tenants.handoff'] = 'SIGNIN_REQUIRED';
    fake.errorData['tenants.handoff'] = { reason: 'policy', methods: ['passkey'] };
    const app = await open('/');
    await app.press('Acmeacme.ws.localhost');
    await app.press(T.addPasskey);
    expect(app.router.state.location.pathname).toBe('/account');
    expect(app.router.state.location.search).toEqual({ workspace: 'acme.ws.localhost' });
  });
});
