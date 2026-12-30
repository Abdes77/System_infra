// The organisation, staff access, device, billing, legal-entities, currencies and imports pages open ready (QNAV2.1 to QNAV2.4): the
// real client router of `src/router.tsx` (set up as in page-data-builder.test.tsx: the API client
// is a fake, the host is a flag) is rendered with the real shell. The fake API's calls wait for
// gates the test opens; the organisation page's chunk is held the same way. While a page's data
// (and chunk) loads, the previous page and the shell stay; the page then draws with its data on
// its first paint, never with its loading text; a user the page refuses, a locked workspace, a
// signed-out user and the app host cause no data call. The fake stands in for the API link too:
// an answer of `UNAUTHENTICATED` raises the app's "session ended" event, as the link's
// interceptor does. Each test loads the app's modules afresh, so the router and the query cache
// start empty; a hook before the first test has them compiled. A test that runs out of time is
// ended before the next one starts (`test`).
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Gate = { promise: Promise<void>; release: () => void };

const fake = vi.hoisted(() => ({
  host: { app: false },
  /** What `me.get` answers. */
  me: null as unknown,
  /** Set once a call answered `UNAUTHENTICATED`: from then on `me.get` answers it too. */
  sessionEnded: false,
  /** `me.get` answers `UNAUTHENTICATED` from the start (a signed-out visitor). */
  signedOut: false,
  /** The error code a call fails with, by `group.procedure`. */
  failures: {} as Record<string, string>,
  /** The gate of a call (null or missing: not held), and of the organisation page's chunk. */
  gates: {} as Record<string, Gate | null>,
  chunkGate: null as Gate | null,
  /** How often the organisation page's chunk was asked for. */
  chunkRequests: 0,
  /** How often each call was made, by `group.procedure`. */
  counts: {} as Record<string, number>,
  /** The "session ended" event of the app's freshly loaded `api` module. */
  emit: null as (() => void) | null,
}));

const NOW = '2026-12-01T10:00:00.000Z';
const UNIT = 'Head office';
const STAFF = 'Sam Staff';
const PLAN = 'Gold plan';
const COMPANY = 'Acme AB';
const IMPORT = 'Nightly customers';
/** What each data call answers. */
const ANSWERS: Record<string, unknown> = {
  'org.unitsList': {
    units: [
      {
        id: 'o1',
        parentId: null,
        kind: 'branch',
        code: null,
        name: { en: UNIT },
        archived: false,
        version: 1,
      },
    ],
  },
  'staffAccess.list': {
    items: [{ id: 's1', staffName: STAFF, userName: 'Una User', startedAt: NOW, expiresAt: NOW }],
    nextCursor: null,
  },
  'device.settingsGet': { mode: 'device' },
  'money.entities.list': {
    entities: [
      {
        id: 'e1',
        code: 'ACME',
        name: COMPANY,
        legalName: '',
        country: 'SE',
        registrationNumber: '',
        vatNumber: '',
        address: {},
        baseCurrency: 'SEK',
        rateType: 'spot',
        fiscalYearStartMonth: 1,
        timeZone: 'UTC',
        isDefault: true,
        archivedAt: null,
        currencyLockedAt: null,
        version: 1,
      },
    ],
    limit: 5,
  },
  'importSchedules.list': {
    items: [
      {
        id: 's1',
        name: IMPORT,
        connectionId: 'c1',
        typeId: 't1',
        mapping: [{ from: '/name', fieldId: 'f1' }],
        schedule: { every: 'day', minute: 0, hour: 6, timeZone: 'UTC' },
        version: 1,
        status: 'active',
        ownerUserId: 'u1',
        nextAt: NOW,
        lastFiredAt: null,
        lastCode: null,
        runs: [],
      },
    ],
  },
  'money.currencies.list': { enabled: ['NOK'], usable: ['NOK'] },
  'money.context': {
    entities: [],
    defaultEntityId: null,
    baseCurrency: 'USD',
    currencies: ['NOK'],
  },
  'money.rates.table': {
    base: 'USD',
    day: '2026-12-01',
    rateType: 'spot',
    rates: {},
    missing: ['NOK'],
  },
  'money.rates.list': { rates: [], nextCursor: null },
  'schedule.settings.get': {
    rules: {
      timeZone: 'Europe/Stockholm',
      weekly: {
        monday: [{ open: '09:00', close: '16:00' }],
        tuesday: [],
        wednesday: [],
        thursday: [],
        friday: [],
        saturday: [],
        sunday: [],
      },
      meetingMinutes: 45,
      slotStepMinutes: 30,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 30,
      minLeadHours: 24,
      maxDaysAhead: 14,
      maxPerDay: null,
    },
    version: 1,
    binding: { bound: true, issues: [] },
    calendly: { connected: false, connectionId: null, syncedAt: null, errorCode: null },
  },
  'billing.status': {
    plan: { key: 'gold', name: PLAN },
    seats: { used: 2, limit: 5 },
    pastDueSince: null,
    lockAt: null,
    locked: false,
    billingUser: false,
    payer: null,
  },
};

/** The fake `api`: every `api.<group>.<procedure>(input)` counts the call, then answers. */
function fakeApi(): unknown {
  const answer = async (name: string): Promise<unknown> => {
    fake.counts[name] = (fake.counts[name] ?? 0) + 1;
    // An answer comes from the network: never in the same task as the call.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const fail = (code: string): never => {
      if (code === 'UNAUTHENTICATED') {
        fake.sessionEnded = true;
        fake.emit?.();
      }
      throw Object.assign(new Error(code), { code });
    };
    switch (name) {
      case 'me.get':
        if (fake.signedOut || fake.sessionEnded) fail('UNAUTHENTICATED');
        return structuredClone(fake.me);
      case 'config.resolved':
        return RESOLVED;
      case 'branding.get':
        return { name: 'Acme', logoUrl: null };
      case 'tenants.mine':
        return [];
      default:
        if (name in ANSWERS) {
          await fake.gates[name]?.promise;
          const code = fake.failures[name];
          if (code) fail(code);
          return structuredClone(ANSWERS[name]);
        }
        // A call this test does not stand in for (a page it never draws).
        throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    }
  };
  // `api.<group>.<procedure>()` and `api.<group>.<sub>.<procedure>()`.
  const call = (name: string): unknown =>
    new Proxy(() => {}, {
      apply: () => answer(name),
      get: (_, part) =>
        typeof part === 'string' && part !== 'then' ? call(`${name}.${part}`) : undefined,
    });
  const group = (groupName: string) =>
    new Proxy(
      {},
      {
        get: (_, procedure) =>
          typeof procedure === 'string' ? call(`${groupName}.${procedure}`) : undefined,
      },
    );
  return new Proxy(
    {},
    { get: (_, name) => (typeof name === 'string' && name !== 'then' ? group(name) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.host.app,
}));

const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const GRANTS = {
  customize: true,
  manageMembers: true,
  'config.edit.pages': false,
  'config.edit.data': false,
  'config.edit.workflows': true,
  'config.edit.roles': false,
  'config.publish': false,
};
const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: GRANTS,
    features: [
      'core',
      'schedule.core',
      'org.units',
      'device.copy',
      'money.entities',
      'money.currencies',
      'imports.scheduled',
    ],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  shell: {
    error: string;
    organisation: { loading: string; loadFailed: string };
    staffAccess: { loading: string; loadFailed: string };
  };
  device: { loading: string; loadFailed: string };
  billing: { page: { loading: string; loadFailed: string; received: string } };
  money: {
    entities: { loading: string; loadFailed: string };
    currencies: { loading: string; loadFailed: string };
  };
  imports: { loading: string; loadFailed: string };
  meetings: { loading: string; loadFailed: string };
};

type PageSpec = {
  name: string;
  path: string;
  /** The data call of the page. */
  call: string;
  /** The page's own element, and whether it shows its data. */
  page: (host: HTMLElement) => Element | null;
  hasData: (host: HTMLElement) => boolean;
  /** The loading text and the error text of the page. */
  loading: string;
  failed: string;
  /** The element that draws the loading text, as the route's pending view. */
  pending: { role: string | null; className: string };
};

const PAGES: PageSpec[] = [
  {
    name: 'organisation',
    path: '/settings/organisation',
    call: 'org.unitsList',
    page: (host) => host.querySelector('section[aria-labelledby="organisation-title"]'),
    hasData: (host) => host.textContent?.includes(UNIT) === true,
    loading: en.shell.organisation.loading,
    failed: en.shell.organisation.loadFailed,
    pending: { role: null, className: 'text-sm text-muted-foreground' },
  },
  {
    name: 'staff access',
    path: '/settings/staff-access',
    call: 'staffAccess.list',
    page: (host) => host.querySelector('section[aria-labelledby="staff-access-title"]'),
    hasData: (host) => host.textContent?.includes(STAFF) === true,
    loading: en.shell.staffAccess.loading,
    failed: en.shell.staffAccess.loadFailed,
    pending: { role: null, className: 'text-sm text-muted-foreground' },
  },
  {
    name: 'device',
    path: '/settings/device',
    call: 'device.settingsGet',
    page: (host) => host.querySelector('section[aria-labelledby="device-title"]'),
    hasData: (host) => host.querySelector('#device-mode-device') !== null,
    loading: en.device.loading,
    failed: en.device.loadFailed,
    pending: { role: null, className: 'text-sm text-muted-foreground' },
  },
  {
    name: 'billing',
    path: '/billing',
    call: 'billing.status',
    page: (host) => host.querySelector('[data-slot="billing-page"]'),
    hasData: (host) => host.textContent?.includes(PLAN) === true,
    loading: en.billing.page.loading,
    failed: en.billing.page.loadFailed,
    pending: { role: 'status', className: 'text-muted-foreground' },
  },
  {
    name: 'legal entities',
    path: '/settings/legal-entities',
    call: 'money.entities.list',
    page: (host) => host.querySelector('[data-slot="entities-page"]'),
    hasData: (host) => host.textContent?.includes(COMPANY) === true,
    loading: en.money.entities.loading,
    failed: en.money.entities.loadFailed,
    pending: { role: null, className: 'text-sm text-muted-foreground' },
  },
  {
    name: 'currencies',
    path: '/settings/currencies',
    call: 'money.currencies.list',
    page: (host) => host.querySelector('[data-slot="currencies-page"]'),
    hasData: (host) => host.querySelector('[data-currency="NOK"]') !== null,
    loading: en.money.currencies.loading,
    failed: en.money.currencies.loadFailed,
    pending: { role: null, className: 'text-sm text-muted-foreground' },
  },
  {
    name: 'imports',
    path: '/settings/imports',
    call: 'importSchedules.list',
    page: (host) => host.querySelector('[data-slot="imports-page"]'),
    hasData: (host) => host.textContent?.includes(IMPORT) === true,
    loading: en.imports.loading,
    failed: en.imports.loadFailed,
    pending: { role: null, className: 'text-sm text-muted-foreground' },
  },
  {
    name: 'scheduling',
    path: '/settings/scheduling',
    call: 'schedule.settings.get',
    page: (host) => host.querySelector('section[aria-labelledby="scheduling-title"]'),
    hasData: (host) =>
      host.querySelector<HTMLInputElement>('[id="scheduling-meetingMinutes"]')?.value === '45',
    loading: en.meetings.loading,
    failed: en.meetings.loadFailed,
    pending: { role: null, className: 'text-sm text-muted-foreground' },
  },
];
const CALLS = PAGES.map((p) => p.call);

function gate(): Gate {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** The organisation page's module, once its gate opens: the actual one. */
async function organisationModule() {
  fake.chunkRequests += 1;
  await fake.chunkGate?.promise;
  return vi.importActual<typeof import('../src/views/settings/organisation.tsx')>(
    '../src/views/settings/organisation.tsx',
  );
}

let mounted: { root: Root; host: HTMLElement; observer?: MutationObserver } | null = null;

/** True when the element is in the document and neither it nor an ancestor is hidden. */
function visible(element: Element | null | undefined): boolean {
  if (!element?.isConnected) return false;
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.hasAttribute('hidden')) return false;
    if ((node as HTMLElement).style?.display === 'none') return false;
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

/** The running test: its signal, and its body, which can go on after the test ran out of time. */
let running: { signal: AbortSignal; body: Promise<void> } | null = null;

/**
 * A test whose body ends with it: past the time limit the steps below throw, and `afterEach`
 * waits for that, so that no step of it meets the `act` of the next test.
 */
function test(name: string, body: () => Promise<void>): void {
  it(name, ({ signal }) => {
    running = { signal, body: Promise.resolve() };
    running.body = body();
    return running.body;
  });
}

/** One test a page, so that no test takes longer when there is a page more. */
function eachPage(name: string, body: (spec: PageSpec) => Promise<void>): void {
  for (const spec of PAGES) test(`${name}: ${spec.name}`, () => body(spec));
}

/** Throws in a body whose test ran out of time. */
const goOn = () => running?.signal.throwIfAborted();

/** `ms` pass: of real time, or of the clock `stopClock` stopped (then with a turn of the event loop). */
const pass = async (ms: number): Promise<void> => {
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(ms);
  else await new Promise((resolve) => setTimeout(resolve, ms));
};

/** Some turns of the event loop inside `act`, so the router and React settle. */
async function settle(n = 10): Promise<void> {
  for (let k = 0; k < n; k++) {
    goOn();
    await act(() => pass(0));
  }
}

/** Waits `ms` inside `act`. */
async function pause(ms: number): Promise<void> {
  goOn();
  await act(() => pass(ms));
}

/**
 * From here to the end of the case (or the next `restart`) time stands still for the page but for
 * what `pause` lets pass: the router's delays are counted, not waited for. Called once the app is
 * drawn, before the navigation whose delays the case is about.
 */
function stopClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
}

/** What one state of the screen showed. */
type Seen = { welcome: boolean; page: boolean; data: boolean; text: string };

/** The app's modules, loaded afresh, rendered at `path`; `spec` is the page the states describe. */
async function mountApp(path: string, spec: PageSpec = PAGES[0] as PageSpec) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient, emitAppEvent } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  // Settings, Scheduling is a chunk of its own: taken in here, as the other pages' code comes with
  // the router. The wait for such a chunk is page-data-chunks.test.tsx's to prove.
  await import('../src/screens/settings.scheduling.tsx');
  goOn();
  fake.emit = () => emitAppEvent('unauthenticated');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  const welcome = () =>
    [...host.querySelectorAll('h1')].find((h) => h.textContent === 'Welcome to Acme');
  const notFound = () =>
    [...host.querySelectorAll('h1')].find((h) => h.textContent === 'Page not found');
  /** Every state of the screen, recorded from now on by a `MutationObserver`. */
  const seen: Seen[] = [];
  const record = () =>
    seen.push({
      welcome: visible(welcome()),
      page: visible(spec.page(host)),
      data: spec.hasData(host),
      text: host.textContent ?? '',
    });
  const observer = new MutationObserver(record);
  observer.observe(host, { childList: true, subtree: true, characterData: true, attributes: true });
  mounted.observer = observer;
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
  const shell = () => host.querySelector('[data-slot="app-shell"]');
  /** Opens `to` the way an in-app link does, then lets the router settle (held gates stay held). */
  const go = async (to: string) => {
    await act(async () => {
      router.history.push(to);
    });
    await settle();
  };
  const resolved = () => router.state.resolvedLocation?.pathname;
  return { host, router, queryClient, shell, welcome, notFound, seen, go, resolved };
}

/** The states from the first one without the previous page on. */
function after(seen: Seen[], from: number): Seen[] {
  const rest = seen.slice(from);
  const start = rest.findIndex((s) => !s.welcome);
  return start < 0 ? [] : rest.slice(start);
}

/** Every call and the chunk held. */
function holdAll(): void {
  fake.gates = Object.fromEntries(CALLS.map((call) => [call, gate()]));
  fake.chunkGate = gate();
}

/** Opens every gate. */
async function releaseAll(): Promise<void> {
  await act(async () => {
    for (const g of Object.values(fake.gates)) g?.release();
    fake.chunkGate?.release();
  });
  await settle();
}

async function unmount(): Promise<void> {
  if (!mounted) return;
  const { root, host, observer } = mounted;
  observer?.disconnect();
  await act(async () => root.unmount());
  host.remove();
  mounted = null;
}

/** A new app for the next case of a loop: modules afresh, state reset, `setup` applied. */
async function restart(setup: () => void = () => {}): Promise<void> {
  goOn();
  vi.useRealTimers();
  await unmount();
  vi.resetModules();
  vi.doMock('../src/views/settings/organisation.tsx', organisationModule);
  fake.host.app = false;
  fake.me = meOf();
  fake.sessionEnded = false;
  fake.signedOut = false;
  fake.failures = {};
  fake.chunkRequests = 0;
  fake.counts = {};
  fake.emit = null;
  holdAll();
  setup();
  // The legal-entities page's route asks for its data only once its chunk is in. The chunk is read here
  // ahead, so that a case never counts turns of the event loop against the time a module takes to
  // be transformed (`page-data-chunks.test.tsx` holds the chunk back and proves it is one).
  await import('../src/views/settings/legal-entities.tsx');
  await import('../src/views/settings/currencies.tsx');
  await import('../src/views/settings/imports.tsx');
}

compileAppFirst(
  () => vi.importActual('../src/views/settings/organisation.tsx'),
  () => import('../src/screens/settings.staff-access.tsx'),
  () => import('../src/screens/settings.scheduling.tsx'),
);

beforeEach(async () => {
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
  await restart();
});

afterEach(async () => {
  // How the body ended is the test's result already.
  await running?.body.catch(() => {});
  running = null;
  vi.useRealTimers();
  await unmount();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

/** The calls of the pages and the chunk, made so far: `[call, count]` of those made. */
const dataCalls = () => Object.entries(fake.counts).filter(([call]) => CALLS.includes(call));

describe('the organisation, staff access, device, billing and legal-entities routes load their data first', () => {
  eachPage(
    "keeps the previous page visible until the next page's data has loaded",
    async (spec) => {
      await restart();
      const app = await mountApp('/', spec);
      await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));
      const shell = app.shell();

      await app.go(spec.path);
      // Neither the data nor the chunk is there: the welcome page and the shell stay. The staff
      // access page's own chunk is not held: its data is asked once the chunk has come.
      await vi.waitFor(() => expect(fake.counts[spec.call], spec.name).toBe(1));
      expect(visible(app.welcome()), spec.name).toBe(true);
      expect(spec.page(app.host), spec.name).toBeNull();
      expect(app.resolved(), spec.name).toBe('/');

      await act(async () => fake.gates[spec.call]?.release());
      await settle();
      if (spec.name === 'organisation') {
        // The data is there, the chunk is not: still the welcome page.
        expect(fake.chunkRequests).toBe(1);
        expect(visible(app.welcome())).toBe(true);
        expect(spec.page(app.host)).toBeNull();
        expect(app.resolved()).toBe('/');
        await act(async () => fake.chunkGate?.release());
        await settle();
      }
      await vi.waitFor(() => expect(visible(spec.page(app.host)), spec.name).toBe(true));
      expect(spec.hasData(app.host), spec.name).toBe(true);
      expect(app.welcome(), spec.name).toBeUndefined();
      expect(app.shell(), spec.name).toBe(shell);
      expect(app.resolved(), spec.name).toBe(spec.path);
    },
  );

  eachPage('draws each page with its data on first paint, without a loading text', async (spec) => {
    await restart();
    const app = await mountApp('/', spec);
    await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));
    const from = app.seen.length;
    await app.go(spec.path);
    await releaseAll();
    await vi.waitFor(() => expect(visible(spec.page(app.host)), spec.name).toBe(true));
    const states = after(app.seen, from);
    expect(states.length, spec.name).toBeGreaterThan(0);
    for (const state of states) {
      expect(state.page, spec.name).toBe(true);
      expect(state.data, spec.name).toBe(true);
    }
    for (const state of app.seen.slice(from)) {
      expect(state.text, spec.name).not.toContain(spec.loading);
    }
  });

  test('fetches no page data for a user the page refuses, and still shows NotFound', async () => {
    const noGrant = (key: string) => ({ ...GRANTS, [key]: false });
    const refused = [
      { spec: PAGES[0], name: 'feature off', me: meOf({ features: ['core'] }) },
      { spec: PAGES[0], name: 'grant off', me: meOf({ grants: noGrant('manageMembers') }) },
      { spec: PAGES[1], name: 'no manageMembers', me: meOf({ grants: noGrant('manageMembers') }) },
      { spec: PAGES[2], name: 'feature off', me: meOf({ features: ['core', 'org.units'] }) },
      { spec: PAGES[2], name: 'no customize', me: meOf({ grants: noGrant('customize') }) },
      { spec: PAGES[4], name: 'feature off', me: meOf({ features: ['core'] }) },
      { spec: PAGES[4], name: 'no customize', me: meOf({ grants: noGrant('customize') }) },
      { spec: PAGES[6], name: 'feature off', me: meOf({ features: ['core'] }) },
      {
        spec: PAGES[6],
        name: 'no workflows grant',
        me: meOf({ grants: noGrant('config.edit.workflows') }),
      },
    ] as { spec: PageSpec; name: string; me: unknown }[];
    for (const user of refused) {
      const label = `${user.spec.name}: ${user.name}`;
      await restart(() => {
        fake.me = user.me;
      });
      // Each gate open: whatever was asked for would arrive.
      await act(async () => {
        for (const g of Object.values(fake.gates)) g?.release();
        fake.chunkGate?.release();
      });
      const app = await mountApp('/', user.spec);
      await vi.waitFor(() => expect(visible(app.welcome()), label).toBe(true));
      await app.go(user.spec.path);
      await vi.waitFor(() => expect(visible(app.notFound()), label).toBe(true));
      expect(app.resolved(), label).toBe(user.spec.path);
      expect(visible(app.shell()), label).toBe(true);
      expect(user.spec.page(app.host), label).toBeNull();
      expect(dataCalls(), label).toEqual([]);
      expect(fake.chunkRequests, label).toBe(0);
    }
  });

  eachPage(
    'fetches no page data for a signed-out user, on the app host, or for a locked workspace outside /billing',
    async (spec) => {
      // Signed out: sent to the sign-in page.
      await restart(() => {
        fake.signedOut = true;
      });
      await releaseAll();
      let app = await mountApp(spec.path, spec);
      await vi.waitFor(() => expect(app.resolved(), `signed out ${spec.name}`).toBe('/login'));
      expect(dataCalls(), `signed out ${spec.name}`).toEqual([]);
      expect(fake.chunkRequests, `signed out ${spec.name}`).toBe(0);
      expect(spec.page(app.host), `signed out ${spec.name}`).toBeNull();

      // The app host: NotFound, and not even `me` is read.
      await restart(() => {
        fake.host.app = true;
      });
      await releaseAll();
      app = await mountApp(spec.path, spec);
      await vi.waitFor(() => expect(visible(app.notFound()), `app host ${spec.name}`).toBe(true));
      expect(dataCalls(), `app host ${spec.name}`).toEqual([]);
      expect(fake.counts['me.get'] ?? 0, `app host ${spec.name}`).toBe(0);
      expect(fake.chunkRequests, `app host ${spec.name}`).toBe(0);

      // A locked workspace sent from the page to /billing gets only the billing data.
      await restart(() => {
        fake.me = meOf({ locked: true });
      });
      await releaseAll();
      app = await mountApp(spec.path, PAGES[3]);
      await vi.waitFor(() => expect(app.resolved(), `locked ${spec.name}`).toBe('/billing'));
      await vi.waitFor(() => expect(visible(PAGES[3]?.page(app.host))).toBe(true));
      await settle();
      expect(dataCalls(), `locked ${spec.name}`).toEqual([['billing.status', 1]]);
      expect(fake.chunkRequests, `locked ${spec.name}`).toBe(0);
    },
  );

  eachPage("shows the page's own error state when its data cannot be loaded", async (spec) => {
    await restart(() => {
      fake.failures[spec.call] = 'INTERNAL_SERVER_ERROR';
    });
    const app = await mountApp('/', spec);
    await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));
    const from = app.seen.length;
    await app.go(spec.path);
    expect(visible(app.welcome()), spec.name).toBe(true);
    await releaseAll();
    await vi.waitFor(() => expect(app.host.textContent, spec.name).toContain(spec.failed));
    expect(visible(spec.page(app.host)) || app.resolved() === spec.path, spec.name).toBe(true);
    expect(visible(app.shell()), spec.name).toBe(true);
    expect(app.host.textContent, spec.name).not.toContain(en.shell.error);
    for (const state of app.seen.slice(from)) {
      expect(state.text, spec.name).not.toContain(spec.loading);
    }
    // From the first state without the welcome page, the error is there.
    for (const state of after(app.seen, from)) {
      expect(state.text, spec.name).toContain(spec.failed);
    }
    // The page draws the error the loader met, and does not ask again.
    await settle();
    expect(fake.counts[spec.call], spec.name).toBe(1);
  });

  eachPage('asks the API once for each query of a navigation', async (spec) => {
    await restart();
    const app = await mountApp('/', spec);
    await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));
    const meBefore = fake.counts['me.get'] ?? 0;
    await app.go(spec.path);
    await releaseAll();
    await vi.waitFor(() => expect(visible(spec.page(app.host)), spec.name).toBe(true));
    await settle();
    expect(dataCalls(), spec.name).toEqual([[spec.call, 1]]);
    expect(fake.chunkRequests, spec.name).toBe(spec.name === 'organisation' ? 1 : 0);
    expect(fake.counts['me.get'] ?? 0, spec.name).toBe(meBefore);
  });

  test('the address the payment page returns to says the payment is in; another value does not', async () => {
    const before = ANSWERS['billing.status'];
    ANSWERS['billing.status'] = { ...(before as object), billingUser: true };
    try {
      for (const [search, said] of [
        ['?checkout=done', true],
        ['?checkout=1', false],
      ] as const) {
        await restart();
        await releaseAll();
        const app = await mountApp(`/billing${search}`, PAGES[3]);
        await vi.waitFor(() => expect(visible(PAGES[3]?.page(app.host)), search).toBe(true));
        expect(app.host.textContent?.includes(en.billing.page.received), search).toBe(said);
      }
    } finally {
      ANSWERS['billing.status'] = before;
    }
  });

  eachPage('waits again for the data on a second visit', async (spec) => {
    await restart();
    const app = await mountApp('/', spec);
    await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));
    await app.go(spec.path);
    await releaseAll();
    await vi.waitFor(() => expect(visible(spec.page(app.host)), spec.name).toBe(true));
    await app.go('/');
    await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));

    // Nothing cached, the call held: the previous page stays until it is released.
    app.queryClient.removeQueries();
    fake.gates[spec.call] = gate();
    stopClock();
    await app.go(spec.path);
    await vi.waitFor(() => expect(fake.counts[spec.call], spec.name).toBe(2));
    await pause(200);
    expect(visible(app.welcome()), spec.name).toBe(true);
    expect(spec.page(app.host), spec.name).toBeNull();
    expect(app.resolved(), spec.name).toBe('/');

    await act(async () => fake.gates[spec.call]?.release());
    await settle();
    await vi.waitFor(() => expect(spec.hasData(app.host), spec.name).toBe(true));
    expect(app.resolved(), spec.name).toBe(spec.path);
    expect(fake.counts[spec.call], spec.name).toBe(2);
  });

  for (const spec of PAGES) {
    test(`shows the ${spec.name} page's loading text as pending view only after the router's pending delay`, async () => {
      await restart();
      const app = await mountApp('/', spec);
      await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));
      stopClock();
      await app.go(spec.path);
      await act(async () => fake.chunkGate?.release());
      await settle();
      // Well within the router's pending delay (1000 ms): the welcome page, no loading text.
      await pause(400);
      expect(app.host.textContent, spec.name).not.toContain(spec.loading);
      expect(visible(app.welcome()), spec.name).toBe(true);
      // Past it, the data still held: the page's own loading text, in the shell.
      await pause(800);
      await vi.waitFor(() => expect(app.host.textContent, spec.name).toContain(spec.loading));
      const pending = [...app.host.querySelectorAll('p')].find(
        (p) => p.textContent === spec.loading,
      );
      expect(visible(pending), spec.name).toBe(true);
      expect(pending?.className, spec.name).toBe(spec.pending.className);
      expect(pending?.getAttribute('role'), spec.name).toBe(spec.pending.role);
      expect(visible(app.shell()), spec.name).toBe(true);
      // The data arrives: the page with it, once the loading text has stood its shortest time.
      await act(async () => fake.gates[spec.call]?.release());
      await settle();
      await pause(500);
      await vi.waitFor(() => expect(spec.hasData(app.host), spec.name).toBe(true));
      expect(app.host.textContent, spec.name).not.toContain(spec.loading);
      expect(fake.counts[spec.call], spec.name).toBe(1);
    });
  }

  eachPage(
    "sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED",
    async (spec) => {
      await restart(() => {
        fake.failures[spec.call] = 'UNAUTHENTICATED';
      });
      await releaseAll();
      const app = await mountApp(spec.path, spec);
      await vi.waitFor(() => expect(app.resolved(), spec.name).toBe('/login'));
      expect(fake.counts[spec.call] ?? 0, spec.name).toBeGreaterThan(0);
      expect(app.shell(), spec.name).toBeNull();
      expect(spec.page(app.host), spec.name).toBeNull();
      expect(app.host.textContent, spec.name).not.toContain(en.shell.error);
    },
  );
});
