// The page of the sign-in rules (`/settings/sign-in`, step TUI01S17): who gets it, the form with
// its question before saving, each refusal at its place, somebody else's change, rules that are
// kept without the feature, and the three rules of forms. The app's API client is the real one and
// its link is a fake that holds the rules as the server does; the catalog is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_POLICY } from '../../../packages/server/src/auth/signin-policy.ts';
import { onAppEvent, queryClient } from '../src/api';
import { access } from '../src/screens/settings.sign-in';
import { loadData, SignInRulesPage } from '../src/views/settings/sign-in';
import { canLoosen, periodOf, ssoMayEnd, USUAL_LIMITS } from '../src/views/settings/sign-in/model';

interface Policy {
  methods: string[];
  secondFactor: 'optional' | 'required';
  idleMinutes: number;
  rememberIdleDays: number | null;
  absoluteHours: number;
  ssoRequired: boolean;
  breakGlassUserId: string | null;
}
type Input = { policy: Policy; version: number; dryRun?: boolean };

const stub = vi.hoisted(() => ({
  me: {} as Record<string, unknown>,
  get: vi.fn(),
  set: vi.fn(),
  loosen: vi.fn(),
  requests: [] as string[],
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    interceptors: ((options: unknown) => Promise<unknown>)[];
    constructor(options: { interceptors: ((options: unknown) => Promise<unknown>)[] }) {
      this.interceptors = options.interceptors;
    }
    /** Through the app's own interceptor, which raises `signin-again`. */
    call(path: readonly string[], input: unknown) {
      return this.interceptors[0]?.({ path, next: () => this.answer(path, input) });
    }
    async answer(path: readonly string[], input: unknown) {
      const name = path.join('.');
      stub.requests.push(name);
      if (name === 'me.get') return stub.me;
      if (name === 'signin.policyGet') return stub.get();
      if (name === 'signin.policySet') return stub.set(input);
      if (name === 'signin.policyLoosen') return stub.loosen(input);
      throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    }
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const texts = en.signin;
const i18n = await initI18n({
  lang: 'en',
  fetcher: async () => ({ ok: true, json: async () => en }),
  loadPath: '/locales/{{lng}}.json',
});

const policyOf = (over: Partial<Policy> = {}): Policy => ({
  ...{ methods: ['email-code', 'password'], secondFactor: 'optional' },
  ...{ idleMinutes: 90, rememberIdleDays: 14, absoluteHours: 721 },
  ...{ ssoRequired: false, breakGlassUserId: null },
  ...over,
});
/** The rules the fake server holds. */
let read: {
  policy: Policy;
  isDefault: boolean;
  version: number;
  editable: boolean;
  available: { methods: string[]; secondFactor: boolean; ssoRequired: boolean };
};
const refusal = (code: string, data?: unknown) => Object.assign(new Error(code), { code, data });
const issue = (path: string, code: string) => refusal('VALIDATION', { issues: [{ path, code }] });

let host: HTMLElement;
let root: Root;
let router: { history: { push(to: string): void; location: { pathname: string } } };

beforeEach(() => {
  window.history.replaceState(null, '', '/settings/sign-in');
  host = document.createElement('main');
  document.body.append(host);
  root = createRoot(host);
  stub.me = {
    ...{ user: { id: 'u1' }, tenant: { id: 't1' }, stage: 'ok', support: null },
    ...{ features: ['signin.policy', 'signin.methods'], grants: { manageMembers: true } },
    shell: { user: [], menu: [], settings: [], numbers: [], ask: false },
  };
  read = {
    ...{ policy: policyOf(), isDefault: false, version: 3, editable: true },
    available: {
      methods: ['email-code', 'password', 'passkey', 'google'],
      ...{ secondFactor: true, ssoRequired: false },
    },
  };
  stub.get.mockReset().mockImplementation(async () => structuredClone(read));
  stub.set.mockReset().mockImplementation(async ({ policy, version, dryRun }: Input) => {
    if (version !== read.version) throw refusal('CONFLICT', { reason: 'version' });
    if (dryRun) return { version, applied: false, sessionsEnded: 2 };
    read = { ...read, policy, version: version + 1, isDefault: false };
    return { version: read.version, applied: true, sessionsEnded: 3 };
  });
  stub.loosen.mockReset().mockImplementation(async () => {
    read = { ...read, version: read.version + 1 };
    return { version: read.version };
  });
  stub.requests.length = 0;
  queryClient.clear();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

async function settle() {
  for (let i = 0; i < 8; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
async function render() {
  const rootRoute = createRootRoute({ component: Outlet });
  const page = createRoute({
    getParentRoute: () => rootRoute,
    path: '/settings/sign-in',
    component: SignInRulesPage,
  });
  const elsewhere = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$',
    component: () => <p>Elsewhere</p>,
  });
  const made = createRouter({ routeTree: rootRoute.addChildren([page, elsewhere]) });
  router = made;
  queryClient.setQueryData(['me'], stub.me);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={made as never} />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await settle();
}

const text = () => document.body.textContent ?? '';
const byId = <E extends HTMLElement = HTMLInputElement>(id: string) =>
  document.getElementById(`sign-in-${id}`) as E;
const problemAt = (field: string) => byId(`${field}-problem`)?.textContent;
const way = (method: string) => byId<HTMLButtonElement>(`methods-${method}`);
const unit = (field: string) =>
  byId(field).parentElement?.querySelector('select') as HTMLSelectElement;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (label: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find(
    (b) => b.textContent === label || b.getAttribute('aria-label') === label,
  ) as HTMLButtonElement;
const says = () => host.querySelector('form [role="status"]')?.textContent;

/** As a mouse does it: what is pressed gets the keyboard. */
async function click(target: HTMLElement) {
  await act(async () => {
    target.focus();
    target.click();
  });
  await settle();
}
const press = (label: string, within?: ParentNode) => click(button(label, within));
async function put(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
}
/** "Save", then "Save" in the question. */
async function save() {
  await press(texts.save);
  await press(texts.save, dialog() as HTMLElement);
}
const sent = () => stub.set.mock.calls.map(([input]) => input as Input);
const written = () => sent().filter((input) => !input.dryRun);

describe('who gets the page', () => {
  const notFound = () => expect(host.querySelector('h1')?.textContent).toBe('Page not found');

  it('is a screen every member may ask for; it asks nothing without the right', async () => {
    expect(access).toBe('member');
    stub.me = { ...stub.me, grants: { manageMembers: false } };
    await loadData(stub.me as never, queryClient);
    await render();
    notFound();
    expect(stub.get).not.toHaveBeenCalled();
  });

  it.each(['NOT_FOUND', 'FORBIDDEN'])('is the ordinary not-found page for %s', async (code) => {
    stub.get.mockRejectedValue(refusal(code));
    await loadData(stub.me as never, queryClient);
    await render();
    notFound();
    expect(stub.get).toHaveBeenCalledTimes(1);
  });

  it('opens for rules that are kept, without the feature', async () => {
    stub.me = { ...stub.me, features: [] };
    read.editable = false;
    await render();
    expect(host.querySelector('h1')?.textContent).toBe(texts.title);
    expect(text()).toContain(texts.kept);
  });

  it('loads, then says what failed, with "Try again"', async () => {
    let fail = (_error: Error) => {};
    stub.get.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    await render();
    expect(host.querySelector('[data-slot="page-state"]')?.getAttribute('data-state')).toBe(
      'loading',
    );
    await act(async () => fail(refusal('INTERNAL_SERVER_ERROR')));
    await settle();
    expect(text()).toContain(texts.loadFailed);
    await press(en.common.tryAgain);
    expect(byId('idleMinutes').value).toBe('90');
  });

  it('has the link to the allowed networks only while an entry opens that page', async () => {
    await render();
    expect(host.querySelector('a[href="/settings/network"]')).toBeNull();
    const entry = { key: 'network', labelKey: 'signin:networks', to: '/settings/network' };
    await act(async () => {
      queryClient.setQueryData(['me'], { ...stub.me, shell: { settings: [entry] } });
    });
    await settle();
    const link = host.querySelector<HTMLElement>('a[href="/settings/network"]');
    expect(link?.textContent).toBe(texts.networks);
    await click(link as HTMLElement);
    expect(router.history.location.pathname).toBe('/settings/network');
  });
});

describe('the form', () => {
  it('shows each way as a switch, those not available with the reason', async () => {
    read.policy.methods = ['email-code', 'microsoft'];
    await render();
    const row = (method: string) => [
      way(method).getAttribute('aria-checked'),
      way(method).disabled,
      byId<HTMLElement>(`methods-${method}-help`)?.textContent,
    ];
    expect(row('email-code')).toEqual(['true', false, undefined]);
    expect(row('password')).toEqual(['false', false, undefined]);
    // On and not available any more: it can be switched off, and then not on again.
    expect(row('microsoft')).toEqual(['true', false, texts.methods.here]);
    await click(way('microsoft'));
    expect(row('microsoft')).toEqual(['false', true, texts.methods.here]);
    expect(row('sso')).toEqual(['false', true, texts.methods.sso]);
  });

  it('says that the ways are not part of the plan without the feature for them', async () => {
    stub.me = { ...stub.me, features: ['signin.policy'] };
    read.available.methods = ['email-code'];
    read.policy.methods = ['email-code'];
    await render();
    expect(byId<HTMLElement>('methods-password-help').textContent).toBe(texts.methods.plan);
  });

  it('shows a period in the largest unit it is a whole number of, never rounded', async () => {
    expect(periodOf('idleMinutes', 43200)).toEqual({ amount: '30', unit: 'days' });
    expect(periodOf('idleMinutes', 720)).toEqual({ amount: '12', unit: 'hours' });
    expect(periodOf('idleMinutes', 1441)).toEqual({ amount: '1441', unit: 'minutes' });
    expect(periodOf('absoluteHours', 2160)).toEqual({ amount: '90', unit: 'days' });
    expect(periodOf('absoluteHours', 721)).toEqual({ amount: '721', unit: 'hours' });
    expect(periodOf('absoluteHours', 1.5)).toEqual({ amount: '1.5', unit: 'hours' });
    await render();
    expect([byId('idleMinutes').value, unit('idleMinutes').value]).toEqual(['90', 'minutes']);
    expect([byId('absoluteHours').value, unit('absoluteHours').value]).toEqual(['721', 'hours']);
    expect(byId('rememberIdleDays').value).toBe('14');
  });

  it('sends the chosen unit, and no days while "Stay signed in" is off', async () => {
    await render();
    await put(byId('idleMinutes'), '2');
    await put(unit('idleMinutes'), 'days');
    await click(byId('stay'));
    expect(byId('rememberIdleDays')).toBeNull();
    await save();
    expect(written()).toEqual([
      {
        policy: policyOf({ idleMinutes: 2880, rememberIdleDays: null }),
        version: 3,
      },
    ]);
  });

  it('names what is not right at its field, goes there and sends nothing', async () => {
    await render();
    for (const method of ['email-code', 'password']) await click(way(method));
    await put(byId('idleMinutes'), '5');
    await put(byId('rememberIdleDays'), '1,5');
    await put(byId('absoluteHours'), '3000');
    await press(texts.save);
    expect(problemAt('methods')).toBe(texts.problem.no_method);
    expect(problemAt('idleMinutes')).toBe(texts.problem.idleMinutes);
    expect(problemAt('rememberIdleDays')).toBe(texts.problem.whole);
    expect(problemAt('absoluteHours')).toBe(texts.problem.absoluteHours);
    expect(byId('idleMinutes').getAttribute('aria-invalid')).toBe('true');
    expect(byId('idleMinutes').getAttribute('aria-describedby')).toContain(
      'sign-in-idleMinutes-problem',
    );
    expect(document.activeElement).toBe(byId('methods'));
    expect(stub.set).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it('refuses a limit that is longer than every sign-in lasts', async () => {
    await render();
    await put(byId('absoluteHours'), '1');
    await press(texts.save);
    expect(problemAt('idleMinutes')).toBe(texts.problem.idleMinutes);
    expect(problemAt('rememberIdleDays')).toBe(texts.problem.rememberIdleDays);
    expect(problemAt('absoluteHours')).toBeUndefined();
  });

  it('says that the people of the company sign in through it, while that is required', async () => {
    await render();
    expect(text()).not.toContain(texts.ssoRequired);
    read = { ...read, policy: policyOf({ ssoRequired: true }), version: 4 };
    queryClient.clear();
    act(() => root.unmount());
    root = createRoot(host);
    await render();
    expect(text()).toContain(texts.ssoRequired);
  });

  it('reads anew after a save what may be chosen: a way the plan lacks goes with the rules', async () => {
    stub.me = { ...stub.me, features: ['signin.policy'] };
    // Offered only because the rules name it.
    read.available.methods = ['email-code', 'password'];
    await render();
    await click(way('password'));
    await press(texts.save);
    stub.set.mockImplementationOnce(async ({ policy, version }: Input) => {
      const available = { ...read.available, methods: ['email-code'] };
      read = { ...read, policy, version: version + 1, available };
      return { version: read.version, applied: true, sessionsEnded: 0 };
    });
    await press(texts.save, dialog() as HTMLElement);
    expect(says()).toBe(texts.saved.nobody);
    expect(way('password').disabled).toBe(true);
    expect(byId<HTMLElement>('methods-password-help').textContent).toBe(texts.methods.plan);
  });

  it('keeps what was saved when the rules cannot be read afterwards', async () => {
    await render();
    await click(way('passkey'));
    await press(texts.save);
    stub.get.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await press(texts.save, dialog() as HTMLElement);
    expect(says()).toBe('Saved. 3 sign-ins were ended.');
    expect(way('passkey').getAttribute('aria-checked')).toBe('true');
    // The next save has the version of this one, and nothing is left to be saved.
    await press(texts.save);
    expect(says()).toBe(texts.saved.same);
    await click(way('google'));
    await press(texts.save);
    expect(sent().at(-1)?.version).toBe(4);
  });

  it('asks before the page is left with changes, and not without', async () => {
    await render();
    await click(way('passkey'));
    await act(async () => router.history.push('/elsewhere'));
    await settle();
    expect(router.history.location.pathname).toBe('/settings/sign-in');
    expect(dialog()?.textContent).toContain(en.meetings.settings.leave.title);
    await press(en.meetings.settings.leave.stay);
    await click(way('passkey'));
    await act(async () => router.history.push('/elsewhere'));
    await settle();
    expect(router.history.location.pathname).toBe('/elsewhere');
  });
});

describe('the rules of forms (order 330)', () => {
  it('saved untouched where nothing is set, it sends exactly what holds', async () => {
    const holds = policyOf({ idleMinutes: 720, rememberIdleDays: 30, absoluteHours: 2160 });
    read = { ...read, policy: holds, isDefault: true, version: 0 };
    await render();
    expect(text()).toContain(texts.default);
    await save();
    expect(sent()).toEqual([
      { policy: holds, version: 0, dryRun: true },
      { policy: holds, version: 0 },
    ]);
    expect(text()).not.toContain(texts.default);
  });

  it('saved untouched where rules are set, it changes nothing', async () => {
    await render();
    await press(texts.save);
    expect(stub.set).not.toHaveBeenCalled();
    expect(says()).toBe(texts.saved.same);
    // Changed and changed back is untouched too, whatever the order of the ways.
    await click(way('email-code'));
    await click(way('email-code'));
    await put(unit('absoluteHours'), 'days');
    await put(unit('absoluteHours'), 'hours');
    await press(texts.save);
    expect(stub.set).not.toHaveBeenCalled();
  });

  it('sends back as it was read what it does not show', async () => {
    const odd = { ssoRequired: true, breakGlassUserId: 'u7', later: { kept: true } };
    read.policy = policyOf({ ...odd, methods: ['email-code', 'later-way'], idleMinutes: 1441 });
    await render();
    await click(way('passkey'));
    await save();
    expect(written()[0]?.policy).toEqual({
      ...policyOf({ idleMinutes: 1441, methods: ['email-code', 'later-way', 'passkey'] }),
      ...odd,
    });
  });
});

describe('the question before saving', () => {
  const asks = async (ends: number) => {
    stub.set.mockImplementationOnce(async () => ({
      ...{ version: 3, applied: false, sessionsEnded: ends },
    }));
    await press(texts.save);
    return dialog()?.textContent ?? '';
  };

  it('says how many sign-ins end, that they are not people, and what is lost', async () => {
    await render();
    await click(way('password'));
    const said = await asks(3);
    expect(said).toContain('This ends 3 sign-ins. The people sign in again.');
    for (const key of ['counts', 'own', 'unsaved']) expect(said).toContain(texts.question[key]);
    expect(said).not.toContain(texts.question.required);
    expect(said).not.toContain(texts.question.passkeys);
    expect(sent()).toEqual([
      { policy: policyOf({ methods: ['email-code'] }), version: 3, dryRun: true },
    ]);
    // Cancelled: nothing is written, everything stays.
    await press(en.common.cancel, dialog() as HTMLElement);
    expect(dialog()).toBeNull();
    expect(way('password').getAttribute('aria-checked')).toBe('false');
    expect(written()).toEqual([]);
    expect(document.activeElement).toBe(button(texts.save));
  });

  it('says so when nobody is signed out', async () => {
    await render();
    await click(way('passkey'));
    const said = await asks(0);
    expect(said).toContain(texts.question.endsNobody);
    expect(said).toContain(texts.question.own);
    expect(said).not.toContain(texts.question.unsaved);
    expect(said).not.toContain(texts.question.counts);
  });

  it('says what a second step that is newly required does', async () => {
    await render();
    await click(byId('secondFactor-required'));
    expect(await asks(1)).toContain(texts.question.required);
    expect(dialog()?.textContent).toContain('This ends 1 sign-in. The person signs in again.');
    await press(texts.save, dialog() as HTMLElement);
    expect(written()[0]?.policy.secondFactor).toBe('required');
    // Required already: it is not said again.
    await click(way('passkey'));
    expect(await asks(0)).not.toContain(texts.question.requiredLater);
  });

  it('tells members to add a passkey first when nothing else is accepted', async () => {
    await render();
    for (const method of ['passkey', 'email-code', 'password']) await click(way(method));
    expect(await asks(1)).toContain(texts.question.passkeys);
  });

  it('says what was saved, and that it may take a moment', async () => {
    await render();
    await click(way('passkey'));
    await save();
    expect(says()).toBe('Saved. 3 sign-ins were ended.');
    expect(dialog()).toBeNull();
    stub.set
      .mockImplementationOnce(async () => ({ version: 4, applied: false, sessionsEnded: 0 }))
      .mockImplementationOnce(async () => ({ version: 5, applied: false, sessionsEnded: 0 }));
    await click(way('passkey'));
    await save();
    expect(says()).toBe(texts.saved.later);
    // The next save goes out with the version of the last one.
    await click(way('passkey'));
    await press(texts.save);
    expect(sent().at(-1)?.version).toBe(5);
  });

  it('sends one request however often it is pressed', async () => {
    await render();
    await click(way('passkey'));
    await act(async () => {
      button(texts.save).click();
      button(texts.save).click();
    });
    await settle();
    expect(sent()).toHaveLength(1);
  });

  it('keeps what is typed while the sign-ins are counted, and saves what was asked about', async () => {
    let count = (_value: unknown) => {};
    stub.set.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          count = resolve;
        }),
    );
    await render();
    await click(way('passkey'));
    await press(texts.save);
    await put(byId('idleMinutes'), '95');
    await act(async () => count({ version: 3, applied: false, sessionsEnded: 1 }));
    await settle();
    await press(texts.save, dialog() as HTMLElement);
    expect(written()[0]?.policy.idleMinutes).toBe(90);
    expect(byId('idleMinutes').value).toBe('95');
  });
});

describe('what the server refuses', () => {
  it.each([
    ['policy.methods', 'no_method', 'methods', 'no_method'],
    ['policy.methods', 'method_unavailable', 'methods', 'method_unavailable'],
    ['policy.methods', 'own_session', 'methods', 'own_session'],
    ['policy.breakGlassUserId', 'no_method', 'methods', 'exempt_no_method'],
    ['policy.secondFactor', 'needs_second_factor', 'secondFactor', 'needs_second_factor'],
    [
      ...(['policy.secondFactor', 'second_factor_unavailable'] as const),
      ...(['secondFactor', 'second_factor_unavailable'] as const),
    ],
    ['policy.idleMinutes', 'limits', 'idleMinutes', 'idleMinutes'],
    ['policy.rememberIdleDays', 'limits', 'rememberIdleDays', 'rememberIdleDays'],
    ['policy.absoluteHours', 'limits', 'absoluteHours', 'absoluteHours'],
    ['policy.ssoRequired', 'sso_unavailable', 'ssoRequired', 'sso_unavailable'],
    ['policy.breakGlassUserId', 'unknown_member', 'ssoRequired', 'unknown_member'],
  ])('%s %s stands at its field', async (path, code, field, key) => {
    await render();
    await click(way('passkey'));
    stub.set.mockRejectedValueOnce(issue(path, code));
    await press(texts.save);
    expect(texts.problem[key]).toBeTruthy();
    expect(problemAt(field)).toBe(texts.problem[key]);
    expect(document.activeElement).toBe(byId(field));
    expect(way('passkey').getAttribute('aria-checked')).toBe('true');
    // Corrected, the problem goes.
    await click(way('google'));
    expect(problemAt(field)).toBeUndefined();
  });

  it('says that it did not work for an issue this page does not know', async () => {
    await render();
    await click(way('passkey'));
    stub.set.mockRejectedValueOnce(issue('policy.other', 'odd'));
    await press(texts.save);
    expect(text()).toContain(texts.error.general);
  });

  it('a sign-in that is too old raises the window; the form keeps its state', async () => {
    const raised: unknown[] = [];
    const stop = onAppEvent('signin-again', (detail) => raised.push(detail));
    await render();
    await click(way('passkey'));
    await put(byId('idleMinutes'), '45');
    stub.set.mockRejectedValueOnce(refusal('SIGNIN_REQUIRED', { reason: 'fresh' }));
    await press(texts.save);
    stop();
    expect(raised).toEqual([{ reason: 'fresh' }]);
    expect(text()).toContain(texts.error.signIn);
    expect(byId('idleMinutes').value).toBe('45');
    await save();
    expect(written()[0]?.policy.idleMinutes).toBe(45);
  });

  it('too old between the question and the answer: the question closes, the form stays', async () => {
    await render();
    await click(way('passkey'));
    await press(texts.save);
    stub.set.mockRejectedValueOnce(refusal('SIGNIN_REQUIRED', { reason: 'fresh' }));
    await press(texts.save, dialog() as HTMLElement);
    expect(dialog()).toBeNull();
    expect(text()).toContain(texts.error.signIn);
    expect(way('passkey').getAttribute('aria-checked')).toBe('true');
  });

  it('refused only when it is written: the keyboard is at the field, not back at "Save"', async () => {
    await render();
    await click(way('passkey'));
    await press(texts.save);
    stub.set.mockRejectedValueOnce(issue('policy.methods', 'own_session'));
    await press(texts.save, dialog() as HTMLElement);
    expect(dialog()).toBeNull();
    expect(problemAt('methods')).toBe(texts.problem.own_session);
    expect(document.activeElement).toBe(byId('methods'));
  });

  it('says of a support session that its own sign-in is too old', async () => {
    stub.me = { ...stub.me, support: { staffId: 's1', expiresAt: '2027-01-01T00:00:00Z' } };
    await render();
    await click(way('passkey'));
    stub.set.mockRejectedValueOnce(refusal('SIGNIN_REQUIRED', { reason: 'fresh' }));
    await press(texts.save);
    expect(text()).toContain(texts.error.support);
  });

  it('an answer that was lost may have saved it: saving again says how it stands', async () => {
    await render();
    await click(way('passkey'));
    await press(texts.save);
    stub.set.mockImplementationOnce(async ({ policy }: Input) => {
      read = { ...read, policy, version: 4 };
      throw new TypeError('Failed to fetch');
    });
    await press(texts.save, dialog() as HTMLElement);
    expect(text()).toContain(texts.error.unknown);
    await press(texts.save);
    expect(says()).toBe(texts.saved.same);
    expect(text()).not.toContain(texts.conflict.text);
    // Nothing is left to be saved, and the next save has the right version.
    await click(way('google'));
    await press(texts.save);
    expect(sent().at(-1)?.version).toBe(4);
  });

  it('nothing is saved when the count had no answer', async () => {
    await render();
    await click(way('passkey'));
    stub.set.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await press(texts.save);
    expect(text()).toContain(texts.error.lost);
    expect(dialog()).toBeNull();
  });

  it('a read-only workspace says so', async () => {
    await render();
    await click(way('passkey'));
    stub.set.mockRejectedValueOnce(refusal('TENANT_READ_ONLY'));
    await press(texts.save);
    // Not why: a trial that ended is no payment that failed.
    expect(text()).toContain(en.billing.readOnly.refusedUnknown);
  });

  it('the feature went meanwhile: the rules that are kept are shown', async () => {
    await render();
    await click(way('passkey'));
    read.editable = false;
    stub.set.mockRejectedValueOnce(refusal('NOT_FOUND'));
    await press(texts.save);
    expect(text()).toContain(texts.kept);
  });

  it('the feature went and nothing was set: the not-found page', async () => {
    await render();
    await click(way('passkey'));
    stub.get.mockRejectedValue(refusal('NOT_FOUND'));
    stub.set.mockRejectedValueOnce(refusal('NOT_FOUND'));
    await press(texts.save);
    expect(host.querySelector('h1')?.textContent).toBe('Page not found');
  });
});

describe('somebody else changed the rules', () => {
  const part = (name: string) => host.querySelector(`[data-part="${name}"]`)?.textContent;
  /** Mine: passkeys, 45 minutes. Theirs: a required second step, 2 hours. */
  async function clash() {
    await render();
    await click(way('passkey'));
    await put(byId('idleMinutes'), '45');
    read = {
      ...read,
      policy: policyOf({ secondFactor: 'required', idleMinutes: 120, breakGlassUserId: 'u9' }),
      version: 4,
    };
    await press(texts.save);
  }

  it('shows what they are now beside what was typed, and saves nothing before a choice', async () => {
    await clash();
    expect(text()).toContain(texts.conflict.text);
    expect(part('methods')).toContain('Now: Code by email and Password');
    expect(part('methods')).toContain('Your choice: Code by email, Password, and Passkey');
    expect(part('secondFactor')).toContain('Now: Required');
    expect(part('secondFactor')).toContain('Your choice: Optional');
    expect(part('idleMinutes')).toContain('Now: 2 hours');
    expect(part('idleMinutes')).toContain('Your choice: 45 minutes');
    expect(part('absoluteHours')).toBeUndefined();
    const before = sent().length;
    await press(texts.save);
    expect(sent()).toHaveLength(before);
    expect(byId('idleMinutes').value).toBe('45');
  });

  it('changed between the question and the answer: the keyboard is at what is said', async () => {
    await render();
    await click(way('passkey'));
    await press(texts.save);
    read = { ...read, policy: policyOf({ secondFactor: 'required' }), version: 4 };
    await press(texts.save, dialog() as HTMLElement);
    expect(dialog()).toBeNull();
    expect(text()).toContain(texts.conflict.text);
    expect(document.activeElement).toBe(document.getElementById('sign-in-notice'));
    expect(written()).toHaveLength(1);
    expect(read.policy.methods).toEqual(['email-code', 'password']);
  });

  it('goes on with one’s own choice, on the rules of now', async () => {
    await clash();
    await press(texts.conflict.keep);
    expect(text()).not.toContain(texts.conflict.text);
    expect(byId('idleMinutes').value).toBe('45');
    await save();
    expect(written()).toEqual([
      {
        policy: policyOf({
          ...{ methods: ['email-code', 'password', 'passkey'], idleMinutes: 45 },
          // What the form does not show is theirs.
          breakGlassUserId: 'u9',
        }),
        version: 4,
      },
    ]);
  });

  it('or takes the rules as they are', async () => {
    await clash();
    await press(texts.conflict.take);
    expect(way('passkey').getAttribute('aria-checked')).toBe('false');
    expect(byId('secondFactor-required').checked).toBe(true);
    expect(byId('idleMinutes').value).toBe('2');
    await press(texts.save);
    expect(written()).toEqual([]);
    expect(says()).toBe(texts.saved.same);
  });
});

describe('rules that are kept', () => {
  const strict = () =>
    policyOf({ methods: ['password'], secondFactor: 'required', absoluteHours: 24 });
  const loosen = (name: string) => button(`Loosen: ${name}`);

  it('are text, with "Loosen" for each part that can be loosened', async () => {
    read = { ...read, editable: false, policy: strict() };
    await render();
    expect(host.querySelector('input, [role="switch"]')).toBeNull();
    expect(text()).toContain('90 minutes');
    expect(text()).toContain('1 day');
    for (const name of ['Ways to sign in', 'Second step', 'How long a sign-in lasts']) {
      expect(loosen(name), name).toBeDefined();
    }
    expect(loosen(texts.part.ssoRequired)).toBeUndefined();
  });

  it('have no "Loosen" where it would change nothing', () => {
    const loose = policyOf({ idleMinutes: 720, rememberIdleDays: 30, absoluteHours: 2160 });
    for (const part of ['methods', 'secondFactor', 'ssoRequired', 'limits'] as const) {
      expect(canLoosen(loose, part), part).toBe(false);
    }
    expect(canLoosen({ ...loose, rememberIdleDays: null }, 'limits')).toBe(true);
    // The usual limits are the server's.
    expect(USUAL_LIMITS).toEqual({
      idleMinutes: DEFAULT_POLICY.idleSeconds / 60,
      rememberIdleDays: (DEFAULT_POLICY.rememberIdleSeconds as number) / 86_400,
      absoluteHours: DEFAULT_POLICY.absoluteSeconds / 3600,
    });
  });

  it.each([
    ['Ways to sign in', 'methods'],
    ['Second step', 'secondFactor'],
    ['How long a sign-in lasts', 'limits'],
    ['Sign-in through the company', 'ssoRequired'],
  ])('%s: a question that says what follows, then one part is dropped', async (name, drop) => {
    read = { ...read, editable: false, policy: { ...strict(), ssoRequired: true } };
    await render();
    await click(loosen(name));
    const said = dialog()?.textContent ?? '';
    expect(said).toContain(texts.loosen[drop].title);
    expect(said).toContain(texts.loosen.back);
    if (drop === 'limits') {
      expect(said).toContain('lasts 12 hours');
      expect(said).toContain('30 days');
      expect(said).toContain('90 days');
    } else expect(said).toContain(texts.loosen[drop].text);
    expect(said.includes(texts.loosen.ssoEnds)).toBe(drop === 'ssoRequired');
    expect(dialog()?.querySelector('textarea')).toBeNull();
    stub.loosen.mockImplementationOnce(async () => {
      read = { ...read, version: 4, policy: { ...read.policy, secondFactor: 'optional' } };
      return { version: 4 };
    });
    await press(texts.loosen.action, dialog() as HTMLElement);
    expect(stub.loosen.mock.calls).toEqual([[{ version: 3, drop: [drop] }]]);
    expect(dialog()).toBeNull();
    expect(text()).toContain(texts.saved.loosened);
    // Read anew: the part that is loose has no button any more.
    expect(loosen('Second step')).toBeUndefined();
  });

  it('say when the company’s own sign-in may end with a part', () => {
    const only = policyOf({ methods: ['sso'] });
    expect(ssoMayEnd(only, 'methods')).toBe(true);
    expect(ssoMayEnd({ ...only, ssoRequired: true }, 'methods')).toBe(false);
    expect(ssoMayEnd({ ...only, ssoRequired: true }, 'ssoRequired')).toBe(false);
    expect(ssoMayEnd(policyOf({ ssoRequired: true }), 'ssoRequired')).toBe(true);
    expect(ssoMayEnd(policyOf(), 'methods')).toBe(false);
    expect(ssoMayEnd(only, 'limits')).toBe(false);
  });

  it('ask a support session for the reason, at most 500 characters', async () => {
    stub.me = { ...stub.me, support: { staffId: 's1', expiresAt: '2027-01-01T00:00:00Z' } };
    read = { ...read, editable: false, policy: strict() };
    await render();
    await click(loosen('Second step'));
    const reason = () => dialog()?.querySelector('textarea') as HTMLTextAreaElement;
    const go = () => press(texts.loosen.action, dialog() as HTMLElement);
    await go();
    expect(dialog()?.textContent).toContain(texts.loosen.reasonRequired);
    await put(reason(), 'x'.repeat(501));
    await go();
    expect(dialog()?.textContent).toContain(texts.loosen.reasonTooLong);
    expect(stub.loosen).not.toHaveBeenCalled();
    await put(reason(), 'The customer asked by phone');
    stub.loosen.mockRejectedValueOnce(refusal('SIGNIN_REQUIRED', { reason: 'fresh' }));
    await go();
    expect(dialog()?.textContent).toContain(texts.error.support);
    expect(reason().value).toBe('The customer asked by phone');
    await go();
    expect(stub.loosen.mock.lastCall).toEqual([
      { version: 3, drop: ['secondFactor'], reason: 'The customer asked by phone' },
    ]);
  });

  it('changed by somebody else meanwhile, they are read again', async () => {
    read = { ...read, editable: false, policy: strict() };
    await render();
    await click(loosen('Second step'));
    read = { ...read, policy: policyOf(), version: 4 };
    stub.loosen.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'version' }));
    await press(texts.loosen.action, dialog() as HTMLElement);
    expect(text()).toContain(texts.conflict.loosen);
    expect(loosen('Second step')).toBeUndefined();
  });

  it('are all a read-only workspace shows, also with the feature', async () => {
    stub.me = { ...stub.me, stage: 'restricted' };
    read.policy = strict();
    await render();
    expect(host.querySelector('form')).toBeNull();
    expect(text()).toContain(texts.keptReadOnly);
    // The banner names the reason, which may be a trial that ended.
    expect(texts.keptReadOnly).not.toMatch(/payment/);
    expect(loosen('Second step')).toBeDefined();
  });

  it('nothing is loosened where nothing is set', async () => {
    stub.me = { ...stub.me, stage: 'restricted' };
    read = { ...read, isDefault: true, version: 0, policy: strict() };
    await render();
    expect(text()).toContain(texts.defaultReadOnly);
    expect(texts.defaultReadOnly).not.toMatch(/payment/);
    expect(loosen('Second step')).toBeUndefined();
  });
});
