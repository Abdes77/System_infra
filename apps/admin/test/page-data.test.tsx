// The admin pages that draw API data load it before they show (QNAV2.1 to QNAV2.4): the real admin
// router of `src/router.tsx` is rendered with the app's own query client, and the staff API is a
// fake (`createORPCClient` of `@orpc/client` returns it) whose page calls the test can hold behind a
// gate. While a page's data loads the previous page stays on screen; the page then draws with its
// data on its first paint; a user who is sent to the sign-in page causes no page call; errors and
// refusals show the page's own states. The fake stands in for the API link too: an answer of
// `UNAUTHENTICATED` raises the app's "session ended" event, as the link's interceptor does. Each
// test loads the app's modules afresh, so the query cache and the router start empty; the cases of
// one `walk` (a case per page) share one app.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The calls of the fake staff API, by name (`group.procedure`). */
const CALLS = [
  'staff.me',
  'tenants.list',
  'tenants.get',
  'tenants.plans',
  'overrides.get',
  'staffRoles.list',
  'staffUsers.list',
  'templates.get',
  'templates.versions',
  'billingPolicies.list',
  'trials.offers.list',
  'trials.offers.figures',
  'plans.list',
  'limits.report',
] as const;
type Call = (typeof CALLS)[number];

const fake = vi.hoisted(() => ({
  /** The answer of each call: an error code makes the call fail with that code. */
  failures: {} as Record<string, string | undefined>,
  /** Calls that answer `UNAUTHENTICATED` once their first answers were given (`staff.me` only). */
  answersLeft: {} as Record<string, number | undefined>,
  /** While set, every page call waits for this promise before it answers. */
  gate: null as Promise<void> | null,
  /** How often each call was made. */
  counts: {} as Record<string, number>,
  /** The `emitUnauthenticated` of the app's freshly loaded `api` module. */
  emit: null as (() => void) | null,
  answer: null as ((name: string) => unknown) | null,
}));

/** The fake `api`: `api.<group>.<procedure>(input)` counts the call, waits at the gate, answers. */
function fakeApi(): unknown {
  const groups: Record<string, Record<string, (input?: unknown) => Promise<unknown>>> = {};
  for (const name of CALLS) {
    // `group.procedure`, or `group.part.procedure`.
    const path = name.split('.');
    const procedure = path.pop() as string;
    let group = groups as unknown as Record<string, unknown>;
    for (const part of path) {
      group[part] ??= {};
      group = group[part] as Record<string, unknown>;
    }
    group[procedure] = async () => {
      fake.counts[name] = (fake.counts[name] ?? 0) + 1;
      // An answer comes from the network: never in the same task as the call.
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (name !== 'staff.me' && name !== 'tenants.list' && fake.gate) await fake.gate;
      const left = fake.answersLeft[name];
      if (left !== undefined) {
        if (left <= 0) fake.failures[name] = 'UNAUTHENTICATED';
        fake.answersLeft[name] = left - 1;
      }
      const code = fake.failures[name];
      if (code) {
        if (code === 'UNAUTHENTICATED') fake.emit?.();
        throw Object.assign(new Error(code), { code });
      }
      return fake.answer?.(name);
    };
  }
  return groups;
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));

const ME = {
  staffId: 'staff-1',
  name: 'Ada Staff',
  email: 'ada@staff.test',
  roleKey: 'owner',
  permissions: [
    'tenants.read',
    'tenants.write',
    'templates.read',
    'templates.write',
    'plans.write',
    'billing.override',
    'staff.manage',
  ],
};
const TENANT = {
  id: 't1',
  name: 'Globex Holdings',
  subdomain: 'globex',
  status: 'active',
  planKey: 'pro',
  planName: 'Pro',
  createdAt: '2026-01-02T03:04:05.000Z',
  closedAt: null,
  hostnames: [],
  billing: {
    pastDueSince: null,
    graceDays: 14,
    graceUntil: null,
    locked: false,
    billingUserId: null,
  },
  features: [],
  limits: {},
  members: [],
  config: null,
};
const OVERRIDES = {
  tenantId: 't1',
  planKey: 'pro',
  planName: 'Pro',
  features: [
    {
      key: 'crm.deals',
      description: null,
      inPlan: true,
      override: null,
      enabled: true,
      source: 'plan',
    },
  ],
  limits: [],
  billing: {
    state: 'ok',
    pastDueSince: null,
    graceDays: 14,
    graceUntil: null,
    lockAt: null,
    daysLeft: null,
    locked: false,
    shutDays: 30,
    shutUntil: null,
    stage: 'ok',
    restrictedAt: null,
    shutAt: null,
  },
};
const ANSWERS: Record<Call, unknown> = {
  'staff.me': ME,
  'tenants.list': { tenants: [], total: 0, nextCursor: null },
  'tenants.get': TENANT,
  'tenants.plans': { plans: [{ key: 'pro', name: 'Pro' }] },
  'overrides.get': OVERRIDES,
  'staffRoles.list': {
    roles: [
      {
        key: 'helpdesk',
        name: 'Help desk crew',
        description: '',
        permissions: ['tenants.read'],
        version: 1,
        userCount: 1,
      },
    ],
    permissions: ['tenants.read'],
  },
  'staffUsers.list': {
    users: [
      {
        staffId: 'staff-2',
        name: 'Bob Helper',
        email: 'bob.helper@staff.test',
        roleKey: 'helpdesk',
        disabled: false,
        twoFactor: true,
        createdAt: '2026-01-02T03:04:05.000Z',
        enrolUntil: '2026-01-05T03:04:05.000Z',
      },
    ],
  },
  'templates.get': {
    id: 'tpl1',
    key: 'field-service',
    name: 'Field service',
    latestVersion: 2,
    draftOpen: false,
  },
  'templates.versions': {
    versions: [{ version: 2, publishedAt: null, publishedBy: null, author: null, pinnedBy: 0 }],
  },
  'billingPolicies.list': {
    policies: [
      {
        key: 'default',
        name: 'Standard terms',
        graceDays: 14,
        shutDays: 60,
        trialReadonlyDays: 7,
        reminderDays: [1, 3, 7],
        trialReminderDays: [7, 3, 1],
        readonlyFeatures: null,
        updatedAt: '2026-01-02T03:04:05.000Z',
        updatedBy: null,
        plans: ['pro'],
      },
    ],
  },
  'trials.offers.figures': {
    offers: [
      {
        family: 'o1',
        versions: [{ id: 'o1', signups: 0, workspaces: 0, paying: 0 }],
        all: { signups: 0, workspaces: 0, paying: 0 },
      },
    ],
  },
  'trials.offers.list': {
    offers: [
      {
        id: 'o1',
        scope: 'campaign',
        code: 'spring-offer',
        planKey: 'pro',
        email: null,
        days: 30,
        cardRequired: false,
        featuresOff: [],
        limits: {},
        maxUses: null,
        uses: 0,
        validUntil: null,
        status: 'active',
        createdBy: 'staff-1',
        createdAt: '2026-01-02T03:04:05.000Z',
        version: 'v1',
      },
    ],
  },
  'plans.list': { plans: [] },
  'limits.report': {
    rows: [
      {
        tenantId: 't1',
        name: 'Globex Holdings',
        planKey: 'pro',
        key: 'records.count',
        over: 12,
        lastDay: '2026-01-02',
      },
    ],
  },
};

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  admin: Record<string, unknown>;
};

/** A text of the admin catalog by its dotted key; a missing key fails the test. */
function tx(key: string): string {
  let node: unknown = en.admin;
  for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
  if (typeof node !== 'string') throw new Error(`no catalog text admin.${key}`);
  return node;
}

type Page = {
  name:
    | 'staff-roles'
    | 'staff-users'
    | 'tenant'
    | 'tenant-plan'
    | 'tenant-billing'
    | 'template'
    | 'billing-policies'
    | 'trials';
  path: string;
  /** The tab of the tenant page this entry opens after the page, if any. */
  tab?: 'plan' | 'billing';
  /** The calls the page's loader makes, each once. */
  calls: Call[];
  /** The call whose failure the page draws as its own error, and that text. */
  failing: Call;
  failedText: string;
  /** True when the page (or its open tab) shows its data. */
  hasData: (host: HTMLElement) => boolean;
};

const has = (host: HTMLElement, needle: string) => (host.textContent ?? '').includes(needle);

/**
 * The six pages of QNAV2 (four routes with a loader, and the plan and billing tabs), and the pages
 * made of `views/page-parts.tsx`.
 */
const PAGES: Page[] = [
  {
    name: 'staff-roles',
    path: '/staff/roles',
    calls: ['staffRoles.list'],
    failing: 'staffRoles.list',
    failedText: tx('rolesPage.failed'),
    hasData: (host) => has(host, 'Help desk crew'),
  },
  {
    name: 'staff-users',
    path: '/staff/users',
    calls: ['staffUsers.list', 'staffRoles.list'],
    failing: 'staffUsers.list',
    failedText: tx('usersPage.failed'),
    hasData: (host) => has(host, 'bob.helper@staff.test'),
  },
  {
    name: 'tenant',
    path: '/tenants/t1',
    calls: ['tenants.get', 'overrides.get', 'plans.list'],
    failing: 'tenants.get',
    failedText: tx('tenant.notFound'),
    hasData: (host) => has(host, 'Globex Holdings'),
  },
  {
    name: 'tenant-plan',
    path: '/tenants/t1',
    tab: 'plan',
    calls: ['tenants.get', 'overrides.get', 'plans.list'],
    failing: 'overrides.get',
    failedText: tx('planTab.failed'),
    hasData: (host) => host.querySelector('[data-slot="plan-tab"]') !== null,
  },
  {
    name: 'tenant-billing',
    path: '/tenants/t1',
    tab: 'billing',
    calls: ['tenants.get', 'overrides.get', 'plans.list'],
    failing: 'overrides.get',
    failedText: tx('billingTab.failed'),
    hasData: (host) => host.querySelector('[data-slot="billing-tab"]') !== null,
  },
  {
    name: 'template',
    path: '/templates/tpl1',
    calls: ['templates.get', 'templates.versions'],
    failing: 'templates.get',
    failedText: tx('templatesPage.notFound'),
    hasData: (host) =>
      host.querySelector('[data-slot="template-key"]')?.textContent === 'field-service',
  },
  {
    name: 'billing-policies',
    path: '/billing-policies',
    calls: ['billingPolicies.list'],
    failing: 'billingPolicies.list',
    failedText: tx('policiesPage.failed'),
    hasData: (host) => has(host, 'Standard terms'),
  },
  {
    name: 'trials',
    path: '/trials',
    calls: ['trials.offers.list', 'trials.offers.figures', 'plans.list'],
    failing: 'trials.offers.list',
    failedText: tx('trialsPage.failed'),
    hasData: (host) => has(host, 'spring-offer'),
  },
];

/** TanStack Router's own error view, which a loader that throws would show. */
const DEFAULT_ERROR = 'Something went wrong';

let mounted: { root: Root; host: HTMLElement } | null = null;

/** Some turns of the event loop inside `act`, so the router, React and the queries settle. */
async function settle(n = 10): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** Holds every page call until `release` is called. */
function hold(): () => Promise<void> {
  let open: () => void = () => {};
  fake.gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  return async () => {
    fake.gate = null;
    await act(async () => open());
    await settle();
  };
}

async function unmount(): Promise<void> {
  if (!mounted) return;
  const { root, host } = mounted;
  await act(async () => root.unmount());
  host.remove();
  mounted = null;
}

/** The app's modules, loaded afresh, rendered at `path`. */
async function mountApp(path: string) {
  await unmount();
  vi.resetModules();
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const api = await import('../src/api');
  const { router } = await import('../src/router');
  fake.emit = api.emitUnauthenticated;
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => {
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: api.queryClient },
          createElement(RouterProvider, { router }),
        ),
      ),
    );
  });
  await settle();
  const shell = () => host.querySelector('[data-slot="app-shell"]');
  /** The tenants list, the page every navigation starts from. */
  const tenantsPage = () =>
    [...host.querySelectorAll('main h1')].some((h) => h.textContent === 'Tenants');
  const go = async (to: string) => {
    await act(async () => {
      router.history.push(to);
    });
    await settle();
  };
  /** Back to the tenants list, which is drawn at once. */
  const home = async () => {
    await go('/tenants');
    await vi.waitFor(() => expect(tenantsPage()).toBe(true));
  };
  const tabTrigger = (tab: string) => host.querySelector(`[role="tab"][id$="-trigger-${tab}"]`);
  /** Opens a tab of the tenant page the way a pointer does (Radix opens tabs on `mousedown`). */
  const openTab = async (tab: string) => {
    const trigger = tabTrigger(tab);
    if (!trigger) throw new Error(`no tab ${tab}`);
    await act(async () => {
      trigger.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }),
      );
    });
  };
  return {
    host,
    router,
    queryClient: api.queryClient,
    shell,
    tenantsPage,
    go,
    home,
    tabTrigger,
    openTab,
  };
}

/** The calls made since the last reset, without the ones never made. */
function counted(): Record<string, number> {
  return Object.fromEntries(Object.entries(fake.counts).filter(([, n]) => n > 0));
}

type App = Awaited<ReturnType<typeof mountApp>>;

/** The app of a `walk` between two of its cases; null everywhere else. */
let carried: App | null = null;
/** The body of the last case, which goes on after a time limit has already failed the case. */
let running: Promise<void> = Promise.resolve();

/** A case whose body the next case waits for: two at once would break `act` for the whole file. */
const whole =
  <A extends unknown[]>(body: (...args: A) => Promise<void>) =>
  (...args: A): Promise<void> => {
    running = body(...args);
    return running;
  };

async function cleanUp(): Promise<void> {
  carried = null;
  await unmount();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
}

// Reads and compiles the code of the whole app once, 2 to 4 s, which no case is about. What a case
// uses is still loaded afresh by `mountApp`, from what was compiled here.
beforeAll(async () => {
  vi.stubGlobal('__APP_ENV__', 'test');
  await import('../src/router');
  await import('react-dom/client');
});

beforeEach(() => {
  // The next page of a walk meets the app, the counts and the fake as the page before left them.
  if (carried) return;
  fake.failures = {};
  fake.answersLeft = {};
  fake.gate = null;
  fake.counts = {};
  fake.emit = null;
  fake.answer = (name) => ANSWERS[name as Call];
  vi.stubGlobal('__APP_ENV__', 'test');
});

afterEach(async () => {
  await running.catch(() => {});
  if (!carried) await cleanUp();
});

async function openTenants(): Promise<App> {
  const app = await mountApp('/tenants');
  await vi.waitFor(() => expect(app.tenantsPage()).toBe(true));
  return app;
}

/**
 * One user who goes from page to page: a case per page, in the order of the list, in one app with
 * one query cache, so each page is met with what the pages before it have left there. After a case
 * that failed the next one starts from an app of its own.
 */
function walk(
  title: string,
  pages: Page[],
  visit: (app: App, page: Page) => Promise<void>,
  open: () => Promise<App> = openTenants,
): void {
  describe(title, () => {
    afterAll(cleanUp);
    it.each(pages)(
      '$name',
      whole(async (page: Page) => {
        const app = carried ?? (await open());
        carried = null;
        await visit(app, page);
        carried = app;
      }),
    );
  });
}

describe('admin pages load their data before they show', () => {
  walk(
    "keeps the previous page visible until the next page's data has loaded",
    PAGES,
    async (app, page) => {
      const release = hold();
      await app.go(page.path);
      // The data is held: the tenants list and the shell are still on screen.
      expect(app.tenantsPage(), page.name).toBe(true);
      expect(page.hasData(app.host), page.name).toBe(false);
      expect(app.router.state.resolvedLocation?.pathname, page.name).toBe('/tenants');
      expect(app.shell(), page.name).not.toBeNull();
      await release();
      await vi.waitFor(() => expect(app.tenantsPage(), page.name).toBe(false));
      expect(app.router.state.resolvedLocation?.pathname, page.name).toBe(page.path);
      if (page.tab) {
        await app.openTab(page.tab);
        expect(page.hasData(app.host), page.name).toBe(true);
        await settle();
      }
      expect(page.hasData(app.host), page.name).toBe(true);
      await app.home();
    },
  );

  walk('draws each page with its data on first paint, never empty', PAGES, async (app, page) => {
    const main = app.host.querySelector('main');
    if (!main) throw new Error('no content area');
    /** Each state of the content area: whether the previous view is gone, and the data shown. */
    let states: { previousGone: boolean; data: boolean }[] = [];
    let previousGone = () => !app.tenantsPage();
    let hasData = () =>
      page.name === 'tenant-plan' || page.name === 'tenant-billing'
        ? app.host.textContent?.includes('Globex Holdings') === true
        : page.hasData(app.host);
    const observer = new MutationObserver(() => {
      states.push({ previousGone: previousGone(), data: hasData() });
    });
    observer.observe(main, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });
    const release = hold();
    await app.go(page.path);
    await release();
    await vi.waitFor(() => expect(previousGone(), page.name).toBe(true));
    await settle();
    const after = states.slice(states.findIndex((s) => s.previousGone));
    expect(after.length, page.name).toBeGreaterThan(0);
    expect(
      after.every((s) => s.data),
      `${page.name}: ${JSON.stringify(states)}`,
    ).toBe(true);
    if (page.tab) {
      // The tab: from the first state without the overview, each one shows the tab's data.
      states = [];
      previousGone = () => !app.host.querySelector('[role="tabpanel"][id$="-content-overview"]');
      hasData = () => page.hasData(app.host);
      await app.openTab(page.tab);
      await settle();
      const opened = states.slice(states.findIndex((s) => s.previousGone));
      expect(opened.length, page.name).toBeGreaterThan(0);
      expect(
        opened.every((s) => s.data),
        `${page.name}: ${JSON.stringify(states)}`,
      ).toBe(true);
      expect(page.hasData(app.host), page.name).toBe(true);
    }
    observer.disconnect();
    await app.home();
  });

  walk(
    'fetches no page data for a user who is sent to the sign-in page',
    PAGES,
    async (app, page) => {
      await app.go(page.path);
      await vi.waitFor(() =>
        expect(app.router.state.resolvedLocation?.pathname, page.name).toBe('/login'),
      );
      await settle();
      expect(app.router.state.location.pathname, page.name).toBe('/login');
      expect(app.shell(), page.name).toBeNull();
      // Only the session was asked for, never a page's data.
      expect(Object.keys(counted())).toEqual(['staff.me']);
    },
    async () => {
      fake.failures['staff.me'] = 'UNAUTHENTICATED';
      const app = await mountApp('/login');
      await vi.waitFor(() => expect(app.router.state.resolvedLocation?.pathname).toBe('/login'));
      return app;
    },
  );

  walk(
    "shows the page's own error state when its data cannot be loaded",
    PAGES,
    async (app, page) => {
      fake.failures = { [page.failing]: 'INTERNAL_SERVER_ERROR' };
      fake.counts = {};
      // A first load: the plan tab keeps what an earlier entry read and only says that the
      // newest values could not be loaded (tenant-plan.test.tsx holds that).
      app.queryClient.removeQueries({ queryKey: ['tenants', 'overrides'] });
      await app.go(page.path);
      await vi.waitFor(() => expect(app.tenantsPage(), page.name).toBe(false));
      if (page.tab) await app.openTab(page.tab);
      await vi.waitFor(() => {
        const alert = [...app.host.querySelectorAll('[role="alert"]')].find((el) =>
          el.textContent?.includes(page.failedText),
        );
        expect(alert, page.name).toBeDefined();
      });
      if (!page.tab) {
        // Drawn from the loader's answer: the page did not ask a second time.
        expect(fake.counts[page.failing], page.name).toBe(1);
      }
      expect(app.shell(), page.name).not.toBeNull();
      expect(app.host.textContent, page.name).not.toContain(DEFAULT_ERROR);
      fake.failures = {};
      await app.home();
      expect(app.host.textContent, page.name).not.toContain(DEFAULT_ERROR);
    },
  );

  it(
    'shows the forbidden and not-found states as before',
    whole(async () => {
      const app = await mountApp('/tenants');
      await vi.waitFor(() => expect(app.tenantsPage()).toBe(true));
      const alertWith = (needle: string) =>
        [...app.host.querySelectorAll('[role="alert"]')].find((el) =>
          el.textContent?.includes(needle),
        );
      const forbidden = tx('staffPage.forbidden');

      // staff-roles: `staffRoles.list` FORBIDDEN draws the forbidden empty state.
      fake.failures = { 'staffRoles.list': 'FORBIDDEN' };
      await app.go('/staff/roles');
      await vi.waitFor(() => expect(app.host.textContent).toContain(forbidden));
      expect(app.host.textContent).toContain(tx('staffPage.forbiddenText'));
      expect(app.host.textContent).not.toContain(tx('rolesPage.failed'));
      expect(app.host.textContent).not.toContain(DEFAULT_ERROR);
      await app.home();

      // staff-users: `staffUsers.list` FORBIDDEN draws the forbidden empty state.
      fake.failures = { 'staffUsers.list': 'FORBIDDEN' };
      await app.go('/staff/users');
      await vi.waitFor(() => expect(app.host.textContent).toContain(forbidden));
      expect(app.host.textContent).not.toContain(tx('usersPage.failed'));
      expect(app.host.textContent).not.toContain(DEFAULT_ERROR);
      await app.home();

      // tenant: `tenants.get` NOT_FOUND draws "not found" with the link back to the list.
      fake.failures = { 'tenants.get': 'NOT_FOUND' };
      await app.go('/tenants/t1');
      await vi.waitFor(() => expect(alertWith(tx('tenant.notFound'))).toBeDefined());
      const back = alertWith(tx('tenant.notFound'))?.querySelector('a[href="/tenants"]');
      expect(back?.textContent).toBe(tx('tenant.back'));
      expect(app.host.textContent).not.toContain(DEFAULT_ERROR);
      await app.home();

      // tenant-plan: `overrides.get` NOT_FOUND draws "not found" inside the plan tab.
      fake.failures = { 'overrides.get': 'NOT_FOUND' };
      await app.go('/tenants/t1');
      await vi.waitFor(() => expect(app.host.textContent).toContain('Globex Holdings'));
      await app.openTab('plan');
      await vi.waitFor(() => {
        const panel = app.host.querySelector('[role="tabpanel"][id$="-content-plan"]');
        expect(panel?.querySelector('[role="alert"]')?.textContent).toBe(tx('tenant.notFound'));
      });
      expect(app.host.textContent).not.toContain(DEFAULT_ERROR);
      await app.home();

      // tenant-billing: `overrides.get` NOT_FOUND draws the billing tab's failure (it has no
      // not-found branch).
      fake.failures = { 'overrides.get': 'NOT_FOUND' };
      await app.go('/tenants/t1');
      await vi.waitFor(() => expect(app.host.textContent).toContain('Globex Holdings'));
      await app.openTab('billing');
      await vi.waitFor(() => {
        const panel = app.host.querySelector('[role="tabpanel"][id$="-content-billing"]');
        expect(panel?.querySelector('[role="alert"]')?.textContent).toBe(tx('billingTab.failed'));
      });
      expect(app.host.textContent).not.toContain(DEFAULT_ERROR);
      await app.home();

      // template: `templates.get` NOT_FOUND draws the template's "not found".
      fake.failures = { 'templates.get': 'NOT_FOUND' };
      await app.go('/templates/tpl1');
      await vi.waitFor(() => expect(alertWith(tx('templatesPage.notFound'))).toBeDefined());
      expect(app.host.textContent).not.toContain(DEFAULT_ERROR);
      fake.failures = {};
      await app.home();
    }),
  );

  walk('asks the API once for each query of a navigation', PAGES, async (app, page) => {
    await settle();
    fake.counts = {};
    await app.go(page.path);
    await vi.waitFor(() => expect(app.tenantsPage(), page.name).toBe(false));
    await settle();
    // Counted up to the tab's mousedown: an opened tab refreshes in the background (rule 4).
    expect(counted(), page.name).toEqual(Object.fromEntries(page.calls.map((c) => [c, 1])));
    if (page.tab) {
      await app.openTab(page.tab);
      expect(page.hasData(app.host), page.name).toBe(true);
      await settle();
    }
    await app.home();
  });

  it(
    'the filters in the address of /trials reach its loader and its page through the router',
    whole(async () => {
      const app = await mountApp('/trials?scope=campaign&status=active&plan=pro');
      await vi.waitFor(() => expect(has(app.host, 'spring-offer')).toBe(true));
      await settle();
      expect(app.router.state.location.search).toEqual({
        scope: 'campaign',
        status: 'active',
        plan: 'pro',
      });
      const chosen = app.host.querySelectorAll('[data-filter] [aria-pressed="true"]');
      expect([...chosen].map((el) => el.getAttribute('data-value'))).toEqual([
        // The view: the offers, which the address names by naming none.
        '',
        'campaign',
        'active',
        'pro',
      ]);
      // One call: the loader asked for exactly the list that the page draws.
      expect(fake.counts['trials.offers.list']).toBe(1);
    }),
  );

  it(
    'the range in the address of /limits reaches its page through the router; a role without the right asks for nothing',
    whole(async () => {
      const as = (permissions: string[]) => (name: string) =>
        name === 'staff.me' ? { ...ME, permissions } : ANSWERS[name as Call];
      fake.answer = as(['tenants.read', 'usage.read']);
      const app = await mountApp('/limits?days=30');
      await vi.waitFor(() => expect(has(app.host, 'Globex Holdings')).toBe(true));
      const chosen = app.host.querySelectorAll('[data-filter="days"] [aria-pressed="true"]');
      expect([...chosen].map((el) => el.getAttribute('data-value'))).toEqual(['30']);
      expect(app.host.querySelector('table a')?.getAttribute('href')).toBe('/tenants/t1?tab=plan');
      expect(fake.counts['limits.report']).toBe(1);

      fake.counts = {};
      fake.answer = as(['tenants.read']);
      const refused = await mountApp('/limits');
      await vi.waitFor(() => expect(has(refused.host, tx('pageParts.notAllowed'))).toBe(true));
      expect(refused.host.querySelector('a[href="/limits"]')).toBeNull();
      expect(fake.counts['limits.report']).toBeUndefined();
    }),
  );

  walk('waits again for the data on a second visit', PAGES, async (app, page) => {
    await app.go(page.path);
    await vi.waitFor(() => expect(app.tenantsPage(), page.name).toBe(false));
    await app.home();
    app.queryClient.removeQueries();
    const release = hold();
    await app.go(page.path);
    // Nothing of the page is cached: the tenants list stays until its data is there again.
    expect(app.tenantsPage(), page.name).toBe(true);
    expect(page.hasData(app.host), page.name).toBe(false);
    expect(app.router.state.resolvedLocation?.pathname, page.name).toBe('/tenants');
    await release();
    await vi.waitFor(() => expect(app.tenantsPage(), page.name).toBe(false));
    if (page.tab) await app.openTab(page.tab);
    expect(page.hasData(app.host), page.name).toBe(true);
    await settle();
    await app.home();
  });

  walk(
    'asks again when a tab is reopened after an error',
    PAGES.filter((p) => p.tab),
    async (app, page) => {
      const tab = page.tab as 'plan' | 'billing';
      fake.failures = { 'overrides.get': 'INTERNAL_SERVER_ERROR' };
      fake.counts = {};
      await app.go(page.path);
      await vi.waitFor(() => expect(app.host.textContent).toContain('Globex Holdings'));
      await app.openTab(tab);
      await vi.waitFor(() =>
        expect(app.host.querySelector('[role="alert"]')?.textContent, page.name).toBe(
          page.failedText,
        ),
      );
      const asked = fake.counts['overrides.get'] ?? 0;
      // Another tab, then this one again, now that the API answers.
      await app.openTab('overview');
      await settle();
      fake.failures = {};
      await app.openTab(tab);
      await vi.waitFor(() => expect(page.hasData(app.host), page.name).toBe(true));
      expect(fake.counts['overrides.get'], page.name).toBe(asked + 1);
      await app.home();
    },
  );

  it(
    'the filters in the address of /trials reach its loader and its page through the router',
    whole(async () => {
      const app = await mountApp('/trials?scope=campaign&status=active&plan=pro');
      await vi.waitFor(() => expect(has(app.host, 'spring-offer')).toBe(true));
      await settle();
      expect(app.router.state.location.search).toEqual({
        scope: 'campaign',
        status: 'active',
        plan: 'pro',
      });
      const chosen = app.host.querySelectorAll('[data-filter] [aria-pressed="true"]');
      expect([...chosen].map((el) => el.getAttribute('data-value'))).toEqual([
        // The view: the offers, which the address names by naming none.
        '',
        'campaign',
        'active',
        'pro',
      ]);
      // One call: the loader asked for exactly the list that the page draws.
      expect(fake.counts['trials.offers.list']).toBe(1);
    }),
  );

  // One cold start per route; the plan and billing tabs are tabs of the tenant route.
  describe("sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED", () => {
    it.each(PAGES.filter((p) => !p.tab))(
      '$name',
      whole(async (page: Page) => {
        fake.failures = { [page.failing]: 'UNAUTHENTICATED' };
        fake.counts = {};
        // The session answers on the first load; once the page's call says it is gone, so does it.
        fake.answersLeft = { 'staff.me': 1 };
        const app = await mountApp(page.path);
        await vi.waitFor(() =>
          expect(app.router.state.resolvedLocation?.pathname, page.name).toBe('/login'),
        );
        expect(fake.counts[page.failing], page.name).toBeGreaterThan(0);
        expect(app.shell(), page.name).toBeNull();
        expect(app.host.textContent, page.name).not.toContain(DEFAULT_ERROR);
      }),
    );
  });
});
