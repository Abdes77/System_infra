// Signing up where it is switched off (TUI01S20, point 7): the sentence instead of the form, asked
// once when the form would open; a refusal that comes later; `/signup/done`.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignupDonePage } from '../src/views/signup/done';
import { SignupPage } from '../src/views/signup/signup';
import { accessProblems } from './access-problems';

const stub = vi.hoisted(() => ({
  terms: vi.fn(),
  start: vi.fn(),
  verify: vi.fn(),
  status: vi.fn(),
  sendCode: vi.fn(),
  signInWithCode: vi.fn(),
}));
vi.mock('../src/api', () => ({
  api: {
    signup: { terms: stub.terms, start: stub.start, verify: stub.verify, status: stub.status },
  },
  sendCode: stub.sendCode,
  signInWithCode: stub.signInWithCode,
  emitAppEvent: () => {},
  signOut: async () => true,
  forgetFetched: () => {},
  sessionSignal: async () => ({ onSession: () => () => {} }),
  errorCode: (error: unknown) => (error as { code?: string } | null)?.code,
  needsSecondFactor: () => false,
}));
vi.mock('../src/views/show-switch', () => ({ showSwitch: 'production' }));
vi.mock('@tanstack/react-router', () => {
  const router = { history: { replace: () => {}, location: { state: {} } } };
  return {
    useRouter: () => router,
    Link: ({ to, search: _, ...rest }: { to: string; search?: unknown; children: ReactNode }) => (
      <a href={to} {...rest} />
    ),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
const words = en.billing.signup as Record<string, string>;
const SENTENCE =
  'Creating a workspace here is switched off. Ask the people who run this app for an invitation.';

const refusal = (code: string, issues?: { path: string; code: string }[]) =>
  Object.assign(new Error(code), { code, ...(issues ? { data: { issues } } : {}) });
const off = () => refusal('VALIDATION', [{ path: 'signup', code: 'self_signup_off' }]);
const on = () => refusal('NOT_FOUND');

let host: HTMLElement;
let root: Root;
let signedIn: boolean;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  window.sessionStorage.clear();
  for (const fn of Object.values(stub)) fn.mockReset();
  // The form asks for its terms first (signup-terms.test.tsx).
  stub.terms.mockResolvedValue({
    plan: { key: 'standard', name: 'Standard' },
    seats: 1,
    price: { amount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' },
    offer: null,
    after: null,
  });
  signedIn = true;
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('fetch', async () => ({
    ok: signedIn,
    status: signedIn ? 200 : 401,
    json: async () => (signedIn ? { user: { id: 'u-a', email: 'a@b.test' } } : null),
  }));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function settle() {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
async function render(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>{node}</QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await settle();
}
const open = (offer?: string, cancelled = false) =>
  render(<SignupPage cancelled={cancelled} asked={offer ? { offer } : {}} onVerified={() => {}} />);

const field = (id: string) => host.querySelector<HTMLInputElement>(`#${id}`);
const alerts = () => [...host.querySelectorAll('[role="alert"]')].map((el) => el.textContent);
async function type(id: string, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(field(id), value);
    field(id)?.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function press(name: string) {
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent === name);
  if (!button) throw new Error(`no button "${name}" in: ${host.textContent}`);
  await act(async () => button.click());
  await settle();
}

/** The sentence and the link to sign in, and nothing to fill in or to press for the signup. */
function expectOff() {
  expect(alerts()).toEqual([SENTENCE]);
  expect(host.querySelector('form, input')).toBeNull();
  const links = [...host.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')]);
  expect(links).toEqual([['Sign in', '/login']]);
  expect(accessProblems(host)).toEqual([]);
}

describe('/signup', () => {
  it('shows the sentence instead of the form, asked once with a new id, and moves no focus', async () => {
    stub.status.mockRejectedValue(off());
    // Also for who comes back from the payment page: the form this text belongs to is not there.
    await open(undefined, true);
    expectOff();
    expect(stub.status.mock.calls).toEqual([
      [{ signupId: expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/) }],
    ]);
    expect(document.activeElement).toBe(document.body);
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    await settle();
    expect(stub.status).toHaveBeenCalledTimes(1);
    expect(stub.terms).not.toHaveBeenCalled();
    expect(stub.start).not.toHaveBeenCalled();
  });

  it('shows neither the form nor the sentence before the answer', async () => {
    let refuse: (error: unknown) => void = () => {};
    stub.status.mockReturnValue(
      new Promise((_, reject) => {
        refuse = reject;
      }),
    );
    await open();
    expect(host.querySelector('[role="status"]')?.textContent).toBe(words.loading);
    expect(field('workspace-name')).toBeNull();
    expect(alerts()).toEqual([]);
    refuse(on());
    await settle();
    expect(field('workspace-name')).not.toBeNull();
  });

  it.each([
    ['"not found": sign-up is on', on],
    ['no answer', () => new Error('down')],
    ['another refusal', () => refusal('FORBIDDEN')],
  ])('shows the form after %s', async (_, error) => {
    stub.status.mockRejectedValue(error());
    await open();
    expect(field('workspace-name')).not.toBeNull();
    expect(alerts()).toEqual([]);
    expect(stub.status).toHaveBeenCalledTimes(1);
  });

  it('asks nothing before somebody is signed in, then says it and takes the focus there', async () => {
    signedIn = false;
    stub.status.mockRejectedValue(off());
    stub.sendCode.mockResolvedValue(true);
    stub.signInWithCode.mockImplementation(async () => {
      signedIn = true;
      return 'session';
    });
    await open();
    expect(field('email')).not.toBeNull();
    expect(stub.status).not.toHaveBeenCalled();
    await type('email', 'a@b.test');
    await press('Send code');
    await type('code', '123456');
    await press(words.verify as string);
    expectOff();
    expect(document.activeElement?.textContent).toBe(SENTENCE);
  });

  it('a refusal of the form that comes later: the sentence takes its place and the focus', async () => {
    stub.status.mockRejectedValue(on());
    stub.start.mockRejectedValue(off());
    await open();
    await type('workspace-name', 'Acme Ltd');
    await press(words.continueToPayment as string);
    expectOff();
    expect(document.activeElement?.textContent).toBe(SENTENCE);
  });

  it.each([
    ['the code is checked', words.startTrial as string],
    ['a new code is asked for', words.sendNewCode as string],
  ])('switched off while %s', async (_, name) => {
    let now = 1_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    stub.status.mockRejectedValue(on());
    stub.start
      .mockResolvedValueOnce({
        signupId: 's1',
        trial: { days: 14, cardRequired: false },
        verify: true,
      })
      .mockRejectedValue(off());
    stub.verify.mockRejectedValue(off());
    await open('spring');
    await type('workspace-name', 'Acme Ltd');
    await press(words.verify as string);
    now += 31_000;
    await type('trial-code', '123456');
    await press(name);
    clock.mockRestore();
    expectOff();
    expect(document.activeElement?.textContent).toBe(SENTENCE);
  });
});

it('/signup/done says the same, and does not ask again', async () => {
  stub.status.mockRejectedValue(off());
  await render(<SignupDonePage signupId="s1" />);
  await vi.waitFor(async () => {
    await settle();
    expectOff();
  }, 4_000);
  const asked = stub.status.mock.calls.length;
  await act(async () => new Promise((r) => setTimeout(r, 700)));
  expect(stub.status).toHaveBeenCalledTimes(asked);
  expect([...host.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Sign out']);
});
