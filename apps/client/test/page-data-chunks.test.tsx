// The settings pages that are chunks of their own (members, groups, domain, email, connections,
// legal entities, scheduling, usage, module settings, voice, personal changes, customer portal)
// open ready (QNAV2.1 to QNAV2.4, TNAV2S04): the real client router of `src/router.tsx` (set up as
// in page-data-builder.test.tsx: the API client is a fake, the host is a flag) is rendered with
// the real shell. Each page module's import waits for a gate the test opens, then gives the actual
// module, so its real data loader runs; the fake API's calls wait for gates too. While a page's
// chunk and then its data load, the previous page and the shell stay; the page then draws with
// its data on its first paint, without its loading text; a user the page refuses, a locked
// workspace, a signed-out user and the app host cause no data call. The fake stands in for the API
// link too: an answer of `UNAUTHENTICATED` raises the app's "session ended" event, as the link's
// interceptor does. Each case loads the app's modules afresh, so the router and the cache start
// empty.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
  /** The gate of a call and of a page's chunk (null or missing: not held). */
  gates: {} as Record<string, Gate | null>,
  chunkGates: {} as Record<string, Gate | null>,
  /** How often each page's chunk was asked for, by page name. */
  chunkRequests: {} as Record<string, number>,
  /** How often each call was made, by `group.procedure`. */
  counts: {} as Record<string, number>,
  /** The "session ended" event of the app's freshly loaded `api` module. */
  emit: null as (() => void) | null,
}));

const MEMBER = 'mia@acme.test';
const GROUP = 'sales';
const HOSTNAME = 'shop.acme.test';
const MAIL_DOMAIN = 'mail.acme.test';
const CONNECTION = 'shop';
const SETTING = {
  key: 'navigation.desktop',
  labelKey: 'shell:navigation.desktop',
  helpKey: null,
  field: {
    kind: 'choice',
    multiple: false,
    options: [{ value: 'side', labelKey: 'shell:navigation.modes.side' }],
    minItems: 0,
    maxItems: 1,
  },
  default: 'side',
  scopes: ['preset', 'tenant'],
  tenantEditable: true,
  value: 'side',
  source: 'default',
  inherited: { value: 'side', source: 'default' },
  tenant: null,
  tenantVersion: null,
};
const COMPANY = 'ACME';
const CUSTOMER = 'cora@customer.test';
const SECONDS = 65;
/** What each data call answers; `<call> <module>` where a module's answer is one of its own. */
const ANSWERS: Record<string, unknown> = {
  'members.list': {
    members: [{ userId: 'u2', email: MEMBER, name: 'Mia', roleIds: [] }],
    invitations: [],
    seats: { used: 2, limit: null },
  },
  'org.groupsList': {
    groups: [
      {
        id: 'g1',
        key: GROUP,
        name: { en: 'Sales team' },
        archived: false,
        memberCount: 0,
        memberIds: [],
        version: 1,
      },
    ],
  },
  'domains.list': {
    domains: [{ hostname: HOSTNAME, status: 'active', record: null, expiresAt: null }],
  },
  'emailDomains.list': {
    items: [
      {
        domain: MAIL_DOMAIN,
        status: 'verified',
        records: [],
        dmarc: null,
        verifiedAt: null,
        checkedAt: null,
        failedSince: null,
      },
    ],
    limit: 5,
  },
  'emailSenders.list': { items: [] },
  'print.outputList': {
    items: [
      {
        id: 'o1',
        source: 'print',
        format: 'pdf',
        state: 'done',
        title: 'Sheet',
        createdAt: '2026-03-01T10:00:00.000Z',
        finishedAt: '2026-03-01T10:00:05.000Z',
        expiresAt: '2026-03-08T10:00:00.000Z',
        size: 2500,
        error: null,
        notices: [],
        attached: false,
      },
    ],
    nextCursor: null,
  },
  'connections.list': {
    items: [
      {
        id: 'c1',
        key: CONNECTION,
        name: 'Shop',
        connector: 'http',
        host: 'api.shop.test',
        status: 'active',
        secrets: [],
        lastTest: null,
        version: 1,
      },
    ],
  },
  'money.entities.list': {
    entities: [
      {
        id: 'e1',
        code: COMPANY,
        name: 'Acme AB',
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
  'connections.types': {
    types: [{ key: 'http', nameKey: 'connectors:http.name', enabled: true, settings: [] }],
  },
  'settings.module.list': { modules: [{ module: 'shell', settings: 1, editable: 1 }] },
  'settings.module.get': { module: 'shell', hash: 'h', settings: [SETTING], issues: [] },
  'settings.module.get personal': {
    module: 'personal',
    hash: 'h',
    settings: [
      { key: 'layout', field: {}, value: true, tenantVersion: null },
      { key: 'off_for', field: { maxItems: 400 }, value: ['u2'], tenantVersion: 1 },
    ],
    issues: [],
  },
  'limits.status': {
    mode: 'observe',
    items: [{ key: 'records.count', used: 3, limit: 10, period: 'now' }],
  },
  // The usage page's seats. Not among its `calls`: the payment page of a locked workspace makes
  // this call too. That the usage page shows the seats on its first paint is in its `hasData`.
  'billing.status': {
    plan: { key: 'standard', name: 'standard' },
    seats: { used: 2, limit: 5 },
    pastDueSince: null,
    lockAt: null,
    locked: false,
    billingUser: false,
  },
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
  'portalSettings.get': {
    settings: { enabled: true, title: { en: 'Acme service' }, sessionHours: 12, rememberDays: 30 },
    version: 1,
    portalUrl: 'https://acme.portal.test/',
  },
  'portalUsers.list': {
    users: [
      {
        id: 'p1',
        email: CUSTOMER,
        name: 'Cora',
        status: 'active',
        record: null,
        roleIds: [],
        invitedAt: '2026-12-20T10:00:00.000Z',
        activatedAt: '2026-12-20T11:00:00.000Z',
        lastSignInAt: null,
        version: 1,
      },
    ],
    nextCursor: null,
  },
  'voice.recordingList': {
    recordings: [
      {
        id: 'r1',
        seconds: SECONDS,
        lang: 'en',
        createdAt: '2026-12-20T10:00:00.000Z',
        expiresAt: '2027-01-19T10:00:00.000Z',
      },
    ],
    nextCursor: null,
    keeping: true,
  },
};

/** The fake `api`: every `api.<group>.<procedure>(input)` counts the call, then answers. */
function fakeApi(): unknown {
  const answer = async (name: string, input?: { module?: string }): Promise<unknown> => {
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
          return structuredClone(ANSWERS[`${name} ${input?.module}`] ?? ANSWERS[name]);
        }
        // A call this test does not stand in for (a page it never draws).
        throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    }
  };
  // `api.<group>.<procedure>()` and `api.<group>.<sub>.<procedure>()`.
  const call = (name: string): unknown =>
    new Proxy(() => {}, {
      apply: (_target, _self, [input]) => answer(name, input as { module?: string } | undefined),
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
const FEATURES = [
  'core',
  'org.units',
  'domains.custom',
  'email.domains',
  'connectors.core',
  'money.entities',
  'schedule.core',
  'assistant.voice',
  'portal',
];
const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: GRANTS,
    features: FEATURES,
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });
/** A workspace with module settings, which the voice page would ask for its own setting too. */
const withModules = (over: Record<string, unknown> = {}) =>
  meOf({ features: [...FEATURES, 'settings.module'], ...over });
/** The page of the personal changes alone needs these two. */
const PERSONAL = [...FEATURES, 'settings.module', 'personal.layout'];
const withoutFeature = (feature: string) =>
  meOf({ features: FEATURES.filter((f) => f !== feature) });
const personalWithout = (feature: string) =>
  meOf({ features: PERSONAL.filter((f) => f !== feature) });
const withoutGrant = (grant: string) => meOf({ grants: { ...GRANTS, [grant]: false } });

type Texts = { loading: string; loadFailed: string };
const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  shell: {
    error: string;
    members: Texts;
    userGroups: Texts;
    domain: Texts;
    personal: Texts & { membersFailed: string };
  };
  email: Texts & { tabs: Record<string, string> };
  connectors: Texts & { add: string };
  limits: { usage: Texts };
  money: { entities: Texts };
  meetings: Texts;
  print: { files: Texts };
  assistant: { voice: { page: Texts } };
  common: { loading: string };
  portalSettings: { values: { loadFailed: string }; people: { errors: { general: string } } };
};
const moduleTexts = (en.shell as unknown as { moduleSettings: Texts }).moduleSettings;

type PageSpec = {
  name: string;
  path: string;
  /** The module the route imports, as the test mocks it. */
  module: string;
  /** The page whose chunk this one is part of, when it is not its own. */
  chunk?: string;
  /** The data calls the page draws at first paint. */
  calls: string[];
  /** The page's own element, and whether it shows its data. */
  page: (host: HTMLElement) => Element | null;
  hasData: (host: HTMLElement) => boolean;
  /** The loading text and the error text of the page. */
  loading: string;
  failed: string;
  /** The error text of a call whose failure leaves the rest of the page standing. */
  failedPart?: Record<string, string>;
  /** Who opens it, when it is not the user of the others. */
  me?: unknown;
  /** Each part of the page's check turned off. */
  refused: { name: string; me: unknown }[];
};

const section = (id: string) => (host: HTMLElement) =>
  host.querySelector(`section[aria-labelledby="${id}"]`);

const PAGES: PageSpec[] = [
  {
    name: 'members',
    path: '/settings/members',
    module: '../src/views/settings/members.tsx',
    calls: ['members.list'],
    page: section('members-title'),
    hasData: (host) => host.querySelector(`[data-member="${MEMBER}"]`) !== null,
    loading: en.shell.members.loading,
    failed: en.shell.members.loadFailed,
    refused: [{ name: 'no manageMembers', me: withoutGrant('manageMembers') }],
  },
  {
    name: 'groups',
    path: '/settings/groups',
    module: '../src/views/settings/groups.tsx',
    calls: ['org.groupsList'],
    page: section('groups-title'),
    hasData: (host) => host.querySelector(`[data-group="${GROUP}"]`) !== null,
    loading: en.shell.userGroups.loading,
    failed: en.shell.userGroups.loadFailed,
    refused: [
      { name: 'org.units off', me: withoutFeature('org.units') },
      { name: 'no manageMembers', me: withoutGrant('manageMembers') },
    ],
  },
  {
    name: 'domain',
    path: '/settings/domain',
    module: '../src/views/settings/domain.tsx',
    calls: ['domains.list'],
    page: section('domain-title'),
    hasData: (host) => host.querySelector(`[data-domain="${HOSTNAME}"]`) !== null,
    loading: en.shell.domain.loading,
    failed: en.shell.domain.loadFailed,
    refused: [
      { name: 'domains.custom off', me: withoutFeature('domains.custom') },
      { name: 'no customize', me: withoutGrant('customize') },
    ],
  },
  {
    name: 'email',
    path: '/settings/email',
    module: '../src/views/settings/email.tsx',
    calls: ['emailDomains.list'],
    page: section('email-title'),
    hasData: (host) => host.querySelector(`section[data-domain="${MAIL_DOMAIN}"]`) !== null,
    loading: en.email.loading,
    failed: en.email.loadFailed,
    refused: [
      { name: 'email.domains off', me: withoutFeature('email.domains') },
      { name: 'no customize', me: withoutGrant('customize') },
    ],
  },
  {
    name: 'connections',
    path: '/settings/connections',
    module: '../src/views/settings/connections.tsx',
    calls: ['connections.list', 'connections.types'],
    page: section('connections-title'),
    // The list, and the types the add button needs.
    hasData: (host) =>
      host.querySelector(`[data-connection="${CONNECTION}"]`) !== null &&
      [...host.querySelectorAll('button')].some(
        (b) => b.textContent === en.connectors.add && !b.disabled,
      ),
    loading: en.connectors.loading,
    failed: en.connectors.loadFailed,
    refused: [
      { name: 'connectors.core off', me: withoutFeature('connectors.core') },
      { name: 'no config.edit.workflows', me: withoutGrant('config.edit.workflows') },
    ],
  },
  {
    name: 'usage',
    path: '/settings/usage',
    module: '../src/views/settings/usage.tsx',
    calls: ['limits.status'],
    page: section('usage-title'),
    hasData: (host) =>
      host.querySelector('[data-limit="records.count"]') !== null &&
      host.querySelector('[data-limit="seats"]') !== null,
    loading: en.limits.usage.loading,
    failed: en.limits.usage.loadFailed,
    refused: [{ name: 'no manageMembers', me: withoutGrant('manageMembers') }],
  },
  {
    name: 'modules',
    path: '/settings/modules',
    module: '../src/views/settings/module-settings/list.tsx',
    calls: ['settings.module.list'],
    page: section('modules-title'),
    hasData: (host) => host.querySelector('[data-module="shell"]') !== null,
    loading: moduleTexts.loading,
    failed: moduleTexts.loadFailed,
    me: withModules(),
    refused: [
      { name: 'settings.module off', me: meOf() },
      { name: 'no customize', me: withModules({ grants: { ...GRANTS, customize: false } }) },
    ],
  },
  {
    name: 'module',
    chunk: 'modules',
    path: '/settings/modules/shell',
    module: '../src/views/settings/module-settings/list.tsx',
    calls: ['settings.module.get'],
    page: section('modules-title'),
    hasData: (host) => host.querySelector('[data-setting="navigation.desktop"]') !== null,
    loading: moduleTexts.loading,
    failed: moduleTexts.loadFailed,
    me: withModules(),
    refused: [
      { name: 'settings.module off', me: meOf() },
      { name: 'no customize', me: withModules({ grants: { ...GRANTS, customize: false } }) },
    ],
  },
  {
    name: 'legal entities',
    path: '/settings/legal-entities',
    module: '../src/views/settings/legal-entities.tsx',
    calls: ['money.entities.list'],
    page: (host) => host.querySelector('[data-slot="entities-page"]'),
    hasData: (host) => host.querySelector(`[data-entity="${COMPANY}"]`) !== null,
    loading: en.money.entities.loading,
    failed: en.money.entities.loadFailed,
    refused: [
      { name: 'money.entities off', me: withoutFeature('money.entities') },
      { name: 'no customize', me: withoutGrant('customize') },
    ],
  },
  {
    name: 'scheduling',
    path: '/settings/scheduling',
    module: '../src/views/settings/scheduling.tsx',
    calls: ['schedule.settings.get'],
    page: section('scheduling-title'),
    hasData: (host) =>
      host.querySelector<HTMLInputElement>('[id="scheduling-meetingMinutes"]')?.value === '45',
    loading: en.meetings.loading,
    failed: en.meetings.loadFailed,
    refused: [
      { name: 'schedule.core off', me: withoutFeature('schedule.core') },
      { name: 'no customize', me: withoutGrant('customize') },
    ],
  },
  // "My files" (TUI10S08), a chunk like the others; every member may open it.
  {
    name: 'files',
    path: '/outputs',
    module: '../src/outputs/Files.tsx',
    calls: ['print.outputList'],
    page: section('files-title'),
    hasData: (host) => host.querySelector('[data-output="o1"]') !== null,
    loading: en.print.files.loading,
    failed: en.print.files.loadFailed,
    refused: [],
  },
  {
    name: 'voice',
    path: '/settings/voice',
    module: '../src/views/settings/voice.tsx',
    // The workspace has no `settings.module`: the list alone, never the setting.
    calls: ['voice.recordingList'],
    page: section('voice-title'),
    hasData: (host) =>
      host
        .querySelector('[data-slot="voice-recording"]')
        ?.textContent?.includes(`${SECONDS} sec`) === true,
    loading: en.assistant.voice.page.loading,
    failed: en.assistant.voice.page.loadFailed,
    refused: [{ name: 'assistant.voice off', me: withoutFeature('assistant.voice') }],
  },
  {
    name: 'personal changes',
    path: '/settings/personal',
    me: meOf({ features: PERSONAL }),
    module: '../src/views/settings/personal.tsx',
    calls: ['settings.module.get', 'members.list'],
    page: section('personal-title'),
    // The values of the settings, and the name of the member on the list.
    hasData: (host) =>
      host.querySelector('#personal-layout')?.getAttribute('aria-checked') === 'true' &&
      host
        .querySelector('ul[aria-labelledby="personal-off-for"]')
        ?.textContent?.includes(MEMBER) === true,
    loading: en.shell.personal.loading,
    failed: en.shell.personal.loadFailed,
    failedPart: { 'members.list': en.shell.personal.membersFailed },
    refused: [
      { name: 'settings.module off', me: personalWithout('settings.module') },
      { name: 'no personal feature', me: personalWithout('personal.layout') },
      {
        name: 'no customize',
        me: meOf({ features: PERSONAL, grants: { ...GRANTS, customize: false } }),
      },
    ],
  },
  {
    name: 'customer portal',
    path: '/settings/portal',
    module: '../src/views/settings/portal.tsx',
    calls: ['portalSettings.get', 'portalUsers.list'],
    page: (host) => host.querySelector('[data-slot="portal-page"]'),
    hasData: (host) =>
      host.querySelector<HTMLInputElement>('[data-slot="portal-values"] [name="title"]')?.value ===
        'Acme service' && host.querySelector(`[data-person="${CUSTOMER}"]`) !== null,
    loading: en.common.loading,
    failed: en.portalSettings.values.loadFailed,
    failedPart: { 'portalUsers.list': en.portalSettings.people.errors.general },
    refused: [
      { name: 'portal off', me: withoutFeature('portal') },
      { name: 'no manageMembers', me: withoutGrant('manageMembers') },
    ],
  },
];
const CALLS = PAGES.flatMap((p) => p.calls);
const chunkOf = (spec: PageSpec) => spec.chunk ?? spec.name;
const EMAIL = PAGES[3] as PageSpec;

function gate(): Gate {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** A page's module, once its gate opens: the actual one, so its data loader runs. */
function heldModule(spec: PageSpec) {
  return async () => {
    fake.chunkRequests[spec.name] = (fake.chunkRequests[spec.name] ?? 0) + 1;
    await fake.chunkGates[spec.name]?.promise;
    return vi.importActual<Record<string, unknown>>(spec.module);
  };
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

/** Some turns of the event loop inside `act`, so the router and React settle. */
async function settle(n = 10): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** Waits `ms` of real time inside `act`. */
async function pause(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

/** What one state of the screen showed. */
type Seen = { welcome: boolean; page: boolean; data: boolean; text: string };

/** The app's modules, loaded afresh, rendered at `path`; `spec` is the page the states describe. */
async function mountApp(path: string, spec: PageSpec) {
  fake.me ??= spec.me ?? meOf();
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

/** Every call and every chunk held. */
function holdAll(): void {
  fake.gates = Object.fromEntries(CALLS.map((call) => [call, gate()]));
  fake.chunkGates = Object.fromEntries(PAGES.map((p) => [chunkOf(p), gate()]));
}

/** Opens every gate. */
async function releaseAll(): Promise<void> {
  await act(async () => {
    for (const g of Object.values(fake.gates)) g?.release();
    for (const g of Object.values(fake.chunkGates)) g?.release();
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

/** A new app for the next case or the next part of one: modules afresh, state reset, `setup` applied. */
async function restart(setup: () => void = () => {}): Promise<void> {
  await unmount();
  vi.resetModules();
  for (const spec of PAGES) if (!spec.chunk) vi.doMock(spec.module, heldModule(spec));
  fake.host.app = false;
  fake.me = null;
  fake.sessionEnded = false;
  fake.signedOut = false;
  fake.failures = {};
  fake.chunkRequests = {};
  fake.counts = {};
  fake.emit = null;
  holdAll();
  setup();
}

/** The data calls of the pages made so far: `[call, count]` of those made. */
const dataCalls = () => Object.entries(fake.counts).filter(([call]) => CALLS.includes(call));

/** Switches the email page to a tab: Radix switches on `mousedown` (button 0), not on `click`. */
async function openTab(host: HTMLElement, label: string): Promise<void> {
  const trigger = [...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === label);
  expect(trigger, label).toBeDefined();
  await act(async () => {
    trigger?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  });
  await settle();
}

beforeAll(async () => {
  // The first import of the app and the page modules compiles them; done once here, so no case
  // waits past the router's pending delay for it.
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  await import('../src/router.tsx');
  // The files of these screens are chunks before the pages' modules.
  await import('../src/screens/settings.connections.tsx');
  await import('../src/screens/settings.personal.tsx');
  await import('../src/screens/settings.portal.tsx');
  await import('../src/screens/settings.scheduling.tsx');
  await import('../src/screens/outputs.tsx');
  await import('../src/screens/settings.usage.tsx');
  await import('../src/screens/settings.modules.tsx');
  await import('../src/screens/settings.modules.$module.tsx');
  for (const spec of PAGES) await vi.importActual(spec.module);
  vi.unstubAllGlobals();
}, 30_000);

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
  await unmount();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('the settings pages that are their own chunks load chunk and data in their loaders', () => {
  it.each(PAGES)(
    "keeps the previous page visible until the next page's chunk and data have loaded: $name",
    async (spec) => {
      await restart();
      const app = await mountApp('/', spec);
      await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));
      const shell = app.shell();

      await app.go(spec.path);
      // The chunk is held: the welcome page and the shell stay; no data is asked for yet. The
      // own file of a screen (connections, scheduling) comes before it: asked for a moment later.
      await vi.waitFor(() => expect(fake.chunkRequests[chunkOf(spec)], spec.name).toBe(1));
      expect(dataCalls(), spec.name).toEqual([]);
      expect(visible(app.welcome()), spec.name).toBe(true);
      expect(spec.page(app.host), spec.name).toBeNull();
      expect(app.resolved(), spec.name).toBe('/');

      // The chunk is in, the data held: still the welcome page.
      await act(async () => fake.chunkGates[chunkOf(spec)]?.release());
      await vi.waitFor(() =>
        expect(dataCalls(), spec.name).toEqual(spec.calls.map((call) => [call, 1])),
      );
      await settle();
      expect(visible(app.welcome()), spec.name).toBe(true);
      expect(spec.page(app.host), spec.name).toBeNull();
      expect(app.resolved(), spec.name).toBe('/');

      await releaseAll();
      await vi.waitFor(() => expect(visible(spec.page(app.host)), spec.name).toBe(true));
      expect(spec.hasData(app.host), spec.name).toBe(true);
      expect(app.welcome(), spec.name).toBeUndefined();
      expect(app.shell(), spec.name).toBe(shell);
      expect(app.resolved(), spec.name).toBe(spec.path);
    },
  );

  it.each(PAGES)(
    'draws each settings page with its data on first paint, without a loading text: $name',
    async (spec) => {
      await restart();
      const app = await mountApp('/', spec);
      await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));
      const from = app.seen.length;
      await app.go(spec.path);
      await releaseAll();
      await vi.waitFor(() => expect(visible(spec.page(app.host)), spec.name).toBe(true));
      await settle();
      const states = after(app.seen, from);
      expect(states.length, spec.name).toBeGreaterThan(0);
      for (const state of states) {
        expect(state.page, spec.name).toBe(true);
        expect(state.data, spec.name).toBe(true);
      }
      for (const state of app.seen.slice(from)) {
        expect(state.text, spec.name).not.toContain(spec.loading);
      }
    },
  );

  it.each(PAGES)(
    'fetches no page data for a user the page refuses, and still shows NotFound: $name',
    async (spec) => {
      for (const user of spec.refused) {
        const label = `${spec.name}: ${user.name}`;
        await restart(() => {
          fake.me = user.me;
        });
        // Each gate open: whatever was asked for would arrive.
        await releaseAll();
        const app = await mountApp('/', spec);
        await vi.waitFor(() => expect(visible(app.welcome()), label).toBe(true));
        await app.go(spec.path);
        await vi.waitFor(() => expect(visible(app.notFound()), label).toBe(true));
        await settle();
        expect(app.resolved(), label).toBe(spec.path);
        expect(visible(app.shell()), label).toBe(true);
        expect(spec.page(app.host), label).toBeNull();
        expect(dataCalls(), label).toEqual([]);
      }
    },
  );

  it.each(PAGES)(
    'fetches no page data for a signed-out user, on the app host or for a locked workspace: $name',
    async (spec) => {
      // Signed out: sent to the sign-in page.
      await restart(() => {
        fake.signedOut = true;
      });
      await releaseAll();
      let app = await mountApp(spec.path, spec);
      await vi.waitFor(() => expect(app.resolved(), `signed out ${spec.name}`).toBe('/login'));
      await settle();
      expect(dataCalls(), `signed out ${spec.name}`).toEqual([]);
      expect(spec.page(app.host), `signed out ${spec.name}`).toBeNull();

      // The app host: NotFound, and not even `me` is read.
      await restart(() => {
        fake.host.app = true;
      });
      await releaseAll();
      app = await mountApp(spec.path, spec);
      await vi.waitFor(() => expect(visible(app.notFound()), `app host ${spec.name}`).toBe(true));
      await settle();
      expect(dataCalls(), `app host ${spec.name}`).toEqual([]);
      expect(fake.counts['me.get'] ?? 0, `app host ${spec.name}`).toBe(0);

      // A locked workspace is sent from the page to /billing.
      await restart(() => {
        fake.me = meOf({ ...(spec.me ?? {}), locked: true });
      });
      await releaseAll();
      app = await mountApp(spec.path, spec);
      await vi.waitFor(() => expect(app.resolved(), `locked ${spec.name}`).toBe('/billing'));
      await settle();
      expect(dataCalls(), `locked ${spec.name}`).toEqual([]);
      expect(fake.chunkRequests[chunkOf(spec)] ?? 0, `locked ${spec.name}`).toBe(0);
    },
  );

  it.each(PAGES)(
    "shows the page's own error state when its data cannot be loaded: $name",
    async (spec) => {
      for (const call of spec.calls) {
        const label = `${spec.name}: ${call}`;
        const failed = spec.failedPart?.[call] ?? spec.failed;
        await restart(() => {
          fake.failures[call] = 'INTERNAL_SERVER_ERROR';
        });
        const app = await mountApp('/', spec);
        await vi.waitFor(() => expect(visible(app.welcome()), label).toBe(true));
        const from = app.seen.length;
        await app.go(spec.path);
        expect(visible(app.welcome()), label).toBe(true);
        await releaseAll();
        await vi.waitFor(() => expect(app.host.textContent, label).toContain(failed));
        await settle();
        expect(visible(spec.page(app.host)), label).toBe(true);
        expect(visible(app.shell()), label).toBe(true);
        expect(app.host.textContent, label).not.toContain(en.shell.error);
        expect(app.resolved(), label).toBe(spec.path);
        if (spec === EMAIL) {
          // A tab (rule 4): it asks once more when it mounts after the loader's error, so its
          // first paint may show its loading text before the error (accepted, DECISIONS).
          expect(fake.counts[call], label).toBe(2);
          continue;
        }
        for (const state of app.seen.slice(from)) {
          expect(state.text, label).not.toContain(spec.loading);
        }
        // From the first state without the welcome page, the error is there.
        for (const state of after(app.seen, from)) {
          expect(state.text, label).toContain(failed);
        }
        // The page draws the error the loader met, and does not ask again.
        expect(fake.counts[call], label).toBe(1);
      }
    },
  );

  it.each(PAGES)('asks the API once for each query of a navigation: $name', async (spec) => {
    await restart();
    const app = await mountApp('/', spec);
    await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));
    const meBefore = fake.counts['me.get'] ?? 0;
    await app.go(spec.path);
    await releaseAll();
    await vi.waitFor(() => expect(visible(spec.page(app.host)), spec.name).toBe(true));
    await settle();
    expect(dataCalls(), spec.name).toEqual(spec.calls.map((call) => [call, 1]));
    expect(fake.chunkRequests[chunkOf(spec)], spec.name).toBe(1);
    expect(fake.counts['me.get'] ?? 0, spec.name).toBe(meBefore);
  });

  it.each(PAGES)('waits again for the data on a second visit: $name', async (spec) => {
    await restart();
    const app = await mountApp('/', spec);
    await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));
    await app.go(spec.path);
    await releaseAll();
    await vi.waitFor(() => expect(visible(spec.page(app.host)), spec.name).toBe(true));
    await app.go('/');
    await vi.waitFor(() => expect(visible(app.welcome()), spec.name).toBe(true));

    // Nothing cached, the calls held: the previous page stays until they are released.
    app.queryClient.removeQueries();
    for (const call of spec.calls) fake.gates[call] = gate();
    await app.go(spec.path);
    await vi.waitFor(() =>
      expect(dataCalls(), spec.name).toEqual(spec.calls.map((call) => [call, 2])),
    );
    await pause(200);
    expect(visible(app.welcome()), spec.name).toBe(true);
    expect(spec.page(app.host), spec.name).toBeNull();
    expect(app.resolved(), spec.name).toBe('/');

    await releaseAll();
    await vi.waitFor(() => expect(spec.hasData(app.host), spec.name).toBe(true));
    expect(app.resolved(), spec.name).toBe(spec.path);
    expect(dataCalls(), spec.name).toEqual(spec.calls.map((call) => [call, 2]));
    // The chunk is not asked for again.
    expect(fake.chunkRequests[chunkOf(spec)], spec.name).toBe(1);
  });

  it('loads no part of the document blocks with the shell or with "My files"', async () => {
    let asked = 0;
    await restart(() => {
      vi.doMock('@erp/blocks/document', () => {
        asked += 1;
        return {};
      });
    });
    await releaseAll();
    const spec = PAGES.find((p) => p.name === 'files') as PageSpec;
    const app = await mountApp('/', spec);
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));
    // The shell alone has not asked for the page.
    expect(fake.chunkRequests.files ?? 0).toBe(0);
    await app.go(spec.path);
    await vi.waitFor(() => expect(spec.hasData(app.host)).toBe(true));
    expect(asked).toBe(0);
    vi.doUnmock('@erp/blocks/document');
  });

  it('asks again when the email domains tab is reopened after an error', async () => {
    const call = 'emailDomains.list';
    await restart(() => {
      fake.failures[call] = 'INTERNAL_SERVER_ERROR';
    });
    await releaseAll();
    const app = await mountApp('/', EMAIL);
    await vi.waitFor(() => expect(visible(app.welcome())).toBe(true));
    await app.go(EMAIL.path);
    await vi.waitFor(() => expect(app.host.textContent).toContain(EMAIL.failed));
    await settle();
    expect(EMAIL.hasData(app.host)).toBe(false);

    // The API answers again; another tab, then the domains tab once more: it asks again.
    delete fake.failures[call];
    await openTab(app.host, en.email.tabs.senders ?? '');
    await vi.waitFor(() => expect(EMAIL.page(app.host)?.textContent).not.toContain(EMAIL.failed));
    await settle();
    const before = fake.counts[call] ?? 0;
    await openTab(app.host, en.email.tabs.domains ?? '');
    await vi.waitFor(() => expect(EMAIL.hasData(app.host)).toBe(true));
    expect(fake.counts[call]).toBe(before + 1);
  });

  it.each(PAGES)(
    "sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED: $name",
    async (spec) => {
      for (const call of spec.calls) {
        const label = `${spec.name}: ${call}`;
        await restart(() => {
          fake.failures[call] = 'UNAUTHENTICATED';
        });
        await releaseAll();
        const app = await mountApp(spec.path, spec);
        await vi.waitFor(() => expect(app.resolved(), label).toBe('/login'));
        expect(fake.counts[call] ?? 0, label).toBeGreaterThan(0);
        expect(app.shell(), label).toBeNull();
        expect(spec.page(app.host), label).toBeNull();
        expect(app.host.textContent, label).not.toContain(en.shell.error);
      }
    },
  );
});
