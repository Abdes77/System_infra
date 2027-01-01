// `/settings/audit-log` (TUI02S14): every state of the page on the real client router with the
// real shell and the real English catalog. The API client is a fake that stands in for the server,
// whose own rules (who is let in, what is masked, what the export holds) are tested in
// packages/server; the page shows what it answers and works out nothing itself.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayEnd, dayStart, periodProblem, queryOf } from '../src/views/access/AuditFilters.tsx';
import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Refusal = { code: string; data?: unknown };
type Page = { items: unknown[]; nextCursor: string | null } | Refusal;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  /** The answer of `audit.list` for an input; a `code` in it is thrown. */
  list: null as unknown as (input: Record<string, unknown>) => unknown,
  people: [] as { id: string; name: string }[],
  listed: [] as Record<string, unknown>[],
  asked: [] as Record<string, unknown>[],
  counts: {} as Record<string, number>,
  /** While it is pending, `audit.list` gives no answer. */
  hold: null as Promise<void> | null,
}));

/** The fake `api`: `api.<group>.<procedure>(input)`. */
function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    fake.counts[name] = (fake.counts[name] ?? 0) + 1;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const fail = (code: string, data?: unknown): never => {
      throw Object.assign(new Error(code), { code, data });
    };
    switch (name) {
      case 'me.get':
        return structuredClone(fake.me);
      case 'config.resolved':
        return RESOLVED;
      case 'branding.get':
        return { name: 'Acme', logoUrl: null };
      case 'tenants.mine':
        return [];
      case 'audit.list': {
        fake.listed.push(structuredClone(input) as Record<string, unknown>);
        await fake.hold;
        const page = fake.list(input as Record<string, unknown>) as Page;
        if ('code' in page) return fail(page.code, page.data);
        return structuredClone(page);
      }
      case 'people.list': {
        fake.asked.push(structuredClone(input) as Record<string, unknown>);
        const { ids, query } = input as { ids?: string[]; query?: string };
        const found = fake.people.filter((p) =>
          ids ? ids.includes(p.id) : p.name.toLowerCase().startsWith((query ?? '').toLowerCase()),
        );
        return { people: found };
      }
      default:
        return fail('NOT_FOUND');
    }
  };
  const call = (name: string): unknown =>
    new Proxy(() => {}, {
      apply: (_target, _self, args) => answer(name, args[0]),
      get: (_, part) =>
        typeof part === 'string' && part !== 'then' ? call(`${name}.${part}`) : undefined,
    });
  return new Proxy(
    {},
    { get: (_, name) => (typeof name === 'string' && name !== 'then' ? call(name) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const uuid = (n: number) => `0190f200-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = uuid(1);
const PHONE = uuid(2);
const STAGE = uuid(3);
const OWNER = uuid(4);
const TAGS = uuid(5);
const UNIT = uuid(6);
const COMPANY = uuid(7);
const FILES = uuid(8);
const PRICE = uuid(14);
const ALICE = uuid(10);
const BOB = uuid(11);
const GONE = uuid(12);
const STAFF = uuid(13);

const RESOLVED = {
  version: 1,
  config: {
    recordTypes: [
      {
        id: TYPE,
        fields: [
          { id: PHONE, key: 'phone', type: 'text', name: { en: 'Phone' } },
          {
            id: STAGE,
            key: 'stage',
            type: 'choice',
            name: { en: 'Stage' },
            options: [{ id: 'won', label: { en: 'Won' } }],
          },
          { id: OWNER, key: 'owner', type: 'user', name: { en: 'Owner' } },
          { id: TAGS, key: 'tags', type: 'multiChoice', name: { en: 'Tags' }, options: [] },
          { id: UNIT, key: 'unit', type: 'orgUnit', name: { en: 'Branch' } },
          { id: COMPANY, key: 'company', type: 'legalEntity', name: { en: 'Company' } },
          { id: FILES, key: 'files', type: 'attachment', name: { en: 'Files' } },
          { id: PRICE, key: 'price', type: 'money', name: { en: 'Price' } },
        ],
      },
    ],
    navigation: [],
    pages: [],
    roles: [],
    heldRoleIds: [],
    grants: {},
  },
};

const GRANTS = {
  customize: false,
  manageMembers: true,
  'config.edit.pages': false,
  'config.edit.data': false,
  'config.edit.workflows': false,
  'config.edit.roles': false,
  'config.publish': false,
};
const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: ALICE, email: 'a@b.c', name: 'Alice' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: GRANTS,
    features: ['core', 'audit.log'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const text = en.access.audit;

const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: uuid(100 + n),
  at: '2026-06-10T10:00:00.000Z',
  actorUserId: ALICE,
  actorStaffId: null,
  staffName: null,
  action: 'record.update',
  objectKind: 'record',
  objectId: uuid(500 + n),
  detail: {},
  requestId: null,
  ...over,
});
const page = (items: unknown[], nextCursor: string | null = null) => ({ items, nextCursor });
const badCursor = {
  code: 'VALIDATION',
  data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] },
};

let mounted: { root: Root; host: HTMLElement } | null = null;

async function settle(n = 12): Promise<void> {
  for (let k = 0; k < n; k++) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function mount(path = '/settings/audit-log') {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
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
          { client: queryClient },
          createElement(RouterProvider, { router }),
        ),
      ),
    );
  });
  await settle();
  return { host, router };
}

const main = () => mounted?.host as HTMLElement;
const said = () => main().textContent ?? '';
const rows = () => [...main().querySelectorAll<HTMLElement>('[data-audit]')];
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const statuses = () =>
  [...main().querySelectorAll('[role="status"]')].map((s) => s.textContent).join('|');
const alerts = () =>
  [...document.querySelectorAll('[role="alert"]')].map((s) => s.textContent).join('|');
const calls = () => fake.counts['audit.list'] ?? 0;

function button(name: string, within: ParentNode = main()): HTMLButtonElement {
  const found = [...within.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
const has = (name: string, within: ParentNode = main()) =>
  [...within.querySelectorAll('button')].some((b) => b.textContent === name);

async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}

async function type(field: HTMLElement, value: string) {
  const select = field instanceof HTMLSelectElement;
  const proto = select ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
}

const field = (label: string, within: ParentNode = main()) => {
  const found = [...within.querySelectorAll('label')].find((l) => l.textContent === label);
  const control = found && document.getElementById(found.htmlFor);
  if (!control) throw new Error(`no field "${label}"`);
  return control as HTMLInputElement;
};

/** Opens the details of the row at `at` and gives their box back. */
async function detailsOf(at: number): Promise<HTMLElement> {
  const toggle = rows()[at]?.querySelector('button') as HTMLButtonElement;
  await click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  return document.getElementById(toggle.getAttribute('aria-controls') as string) as HTMLElement;
}

compileAppFirst(() => import('../src/screens/settings.audit-log.tsx'));

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  );
  fake.me = meOf();
  fake.list = () => page([row(1)]);
  fake.people = [
    { id: ALICE, name: 'Alice Ahlberg' },
    { id: BOB, name: 'Bob Berg' },
  ];
  fake.listed = [];
  fake.asked = [];
  fake.counts = {};
  fake.hold = null;
});

afterEach(async () => {
  await act(async () => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('who sees the page', () => {
  it.each([
    ['without the right', { grants: { ...GRANTS, manageMembers: false } }],
    ['without the feature', { features: ['core'] }],
  ])('is not found %s, and nothing is asked', async (_name, over) => {
    fake.me = meOf(over);
    await mount();
    expect(said()).toContain('Page not found');
    expect([calls(), fake.asked.length]).toEqual([0, 0]);
  });
});

describe('loading', () => {
  /** Holds the answers of `audit.list` back until it is called. */
  const held = () => {
    let release = () => {};
    fake.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    return () => {
      release();
      fake.hold = null;
    };
  };

  // QU02.11, review of TUI02S13c: the page had no test of its loading state.
  it('says that the log loads on arrival, and again while a filter is answered', async () => {
    let release = held();
    await mount();
    // The route waits for the first page and says so after its usual delay.
    await act(() => new Promise((resolve) => setTimeout(resolve, 1100)));
    expect(said()).toContain(text.loading);
    expect(rows()).toHaveLength(0);
    expect(said()).not.toContain(text.none);
    release();
    // The loading text stays for the router's shortest time.
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    await settle();
    expect(said()).not.toContain(text.loading);
    expect(rows()).toHaveLength(1);

    // Another filter is another list: until it is here the page says that it loads, shows no row
    // of the list before and does not say that nothing matches. The filters stay to be used.
    release = held();
    fake.list = () => page([row(2), row(3)]);
    await type(field(text.actionFilter), 'record.update');
    expect(rows()).toHaveLength(0);
    expect(statuses()).toContain(en.common.loading);
    expect(said()).not.toContain(text.noneFiltered);
    expect(field(text.actionFilter).value).toBe('record.update');
    release();
    await settle();
    expect(rows()).toHaveLength(2);
    expect(statuses()).not.toContain(en.common.loading);
  });
});

describe('the rows', () => {
  it('names every kind of who, and asks for the names of the page once', async () => {
    fake.list = () =>
      page([
        row(1),
        row(2, { actorUserId: null, actorStaffId: STAFF, staffName: 'Sam' }),
        row(3, { actorUserId: null, actorStaffId: STAFF }),
        row(4, { actorUserId: BOB, actorStaffId: STAFF, staffName: 'Sam' }),
        row(5, { actorUserId: GONE }),
        row(6, { actorUserId: null }),
      ]);
    await mount();
    const who = rows().map((r) => r.querySelectorAll('td')[1]?.textContent);
    expect(who).toEqual([
      'Alice Ahlberg',
      'Support: Sam',
      'Support',
      'Support as Bob Berg',
      text.by.left,
      text.by.system,
    ]);
    expect(fake.asked).toEqual([{ ids: [ALICE, BOB, GONE].sort() }]);
    expect(fake.listed).toEqual([{ limit: 50 }]);
  });

  it('says "A member" for one without a name, not that they left', async () => {
    fake.people = [{ id: ALICE, name: '' }];
    await mount();
    expect(rows()[0]?.querySelectorAll('td')[1]?.textContent).toBe(text.by.member);
  });

  it('shows the time with its exact value, and a code without a text as it is', async () => {
    fake.list = () => page([row(1, { action: 'brand_new.thing', objectKind: 'gizmo' }), row(2)]);
    await mount();
    const time = rows()[0]?.querySelector('time') as HTMLTimeElement;
    expect(time.getAttribute('datetime')).toBe('2026-06-10T10:00:00.000Z');
    expect(time.title).toContain('2026');
    expect(rows()[0]?.textContent).toContain('brand_new.thing');
    expect(rows()[0]?.textContent).toContain('gizmo');
    expect(rows()[1]?.textContent).toContain(text.action.record_update);
    expect(rows()[1]?.textContent).toContain(text.kind.record);
    // No id stands for an object.
    expect(said()).not.toContain(uuid(501));
    expect(main().querySelector('caption')?.textContent).toBe(text.caption);
  });

  it('says that there are none, and with filters offers to clear them', async () => {
    fake.list = (input) => page('action' in input ? [] : []);
    const { router } = await mount();
    expect(said()).toContain(text.none);
    await act(async () => router.history.push('/settings/audit-log?action=record.update'));
    await settle();
    expect(said()).toContain(text.noneFiltered);
    const state = main().querySelector('[data-slot="page-state"]') as HTMLElement;
    await click(button(text.clear, state));
    expect(window.location.search).toBe('');
    expect(said()).toContain(text.none);
  });

  it('speaks of the period only when the days are the only filter', async () => {
    fake.list = () => page([]);
    const { router } = await mount('/settings/audit-log?from=2026-06-01&to=2026-06-02');
    expect(said()).toContain(text.nonePeriod);
    await act(async () => router.history.push('/settings/audit-log?from=2026-06-01&staff=true'));
    await settle();
    expect(said()).toContain(text.noneFiltered);
    expect(said()).not.toContain(text.nonePeriod);
  });

  it('says that the log could not be loaded, and tries again', async () => {
    let fail = true;
    fake.list = () => (fail ? { code: 'INTERNAL' } : page([row(1)]));
    await mount();
    expect(alerts()).toContain(text.loadFailed);
    fail = false;
    await click(button(en.common.tryAgain));
    expect(rows()).toHaveLength(1);
  });

  it('is blocks on a phone, with the filters behind a button', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: true,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    vi.stubGlobal('innerWidth', 390);
    await mount();
    expect(main().querySelector('table')).toBeNull();
    expect(rows()[0]?.tagName).toBe('LI');
    expect(main().querySelector('input[type="date"]')).toBeNull();
    await click(button(text.filter));
    expect(dialog()?.querySelector('input[type="date"]')).not.toBeNull();
  });
});

describe('the filters', () => {
  it('come from the address, so a sent link and a reload keep them', async () => {
    await mount(
      `/settings/audit-log?from=2026-06-01&to=2026-06-10&who=${BOB}&action=record.update&object=record&staff=true`,
    );
    expect(fake.listed[0]).toEqual({
      limit: 50,
      from: dayStart('2026-06-01'),
      to: dayEnd('2026-06-10'),
      actorUserId: BOB,
      action: 'record.update',
      objectKind: 'record',
      staffOnly: true,
    });
    expect(field(text.from).value).toBe('2026-06-01');
    expect(field(text.to).value).toBe('2026-06-10');
    expect(field(text.actionFilter).value).toBe('record.update');
    expect(main().querySelector('[data-slot="audit-who"]')?.textContent).toBe('Chosen: Bob Berg');
  });

  it('write each choice to the address, and back takes it away', async () => {
    const { router } = await mount();
    await type(field(text.from), '2026-06-01');
    await type(field(text.who), 'bo');
    await click(button('Bob Berg'));
    await click(field(text.staff));
    expect(window.location.search).toBe(`?from=2026-06-01&who=${BOB}&staff=true`);
    expect(fake.listed.at(-1)).toEqual({
      limit: 50,
      from: dayStart('2026-06-01'),
      actorUserId: BOB,
      staffOnly: true,
    });
    await act(async () => router.history.back());
    await settle();
    expect(window.location.search).toBe(`?from=2026-06-01&who=${BOB}`);
    await click(button(text.clear));
    expect(window.location.search).toBe('');
    expect(field(text.from).value).toBe('');
  });

  // QU02.11, review of TUI02S13c: a button that goes away with its press took the focus with it,
  // and somebody who works by keyboard or with a screen reader began again at the top of the page.
  it('keep the focus when the button that was pressed goes away', async () => {
    await mount();
    await type(field(text.who), 'bo');
    await click(button('Bob Berg'));
    expect(document.activeElement).toBe(field(text.who));
    await click(button(text.whoClear));
    expect(window.location.search).toBe('');
    expect(document.activeElement).toBe(field(text.who));
    await click(field(text.staff));
    await click(button(text.clear));
    expect(window.location.search).toBe('');
    expect(document.activeElement).toBe(field(text.from));
    // The same button where nothing matches: it stands in the place of the rows.
    fake.list = (input) => page(input.action ? [] : [row(1)]);
    await type(field(text.actionFilter), 'record.create');
    expect(said()).toContain(text.noneFiltered);
    const [, below] = [...main().querySelectorAll('button')].filter(
      (b) => b.textContent === text.clear,
    );
    await click(below as HTMLButtonElement);
    expect(rows()).toHaveLength(1);
    expect(document.activeElement).toBe(field(text.from));
  });

  it('are worked by the keys of the page: the details open and close under the focus', async () => {
    await mount();
    const toggle = rows()[0]?.querySelector('button') as HTMLButtonElement;
    toggle.focus();
    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(toggle.getAttribute('aria-controls') as string)).not.toBeNull();
    expect(document.activeElement).toBe(toggle);
    await click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.hasAttribute('aria-controls')).toBe(false);
    expect(document.activeElement).toBe(toggle);
  });

  it.each([
    ['from', 'invalid_date', text.from],
    ['to', 'invalid_date', text.to],
    ['actorUserId', 'invalid_id', text.who],
    ['action', 'invalid_value', text.actionFilter],
    ['objectKind', 'invalid_value', text.object],
  ])('say a refusal of %s at its filter', async (path, code, label) => {
    fake.list = () => ({ code: 'VALIDATION', data: { issues: [{ path, code }] } });
    await mount('/settings/audit-log?from=x');
    const control = field(label);
    expect(control.getAttribute('aria-invalid')).toBe('true');
    const said = document.getElementById(control.getAttribute('aria-describedby') as string);
    expect(said?.textContent).toBe(text.problem[code]);
    expect(alerts()).toContain(`${label}: ${text.problem[code]}`);
  });
});

describe('the days', () => {
  const HOUR = 3_600_000;
  const span = (from: string, to: string) =>
    Date.parse(dayEnd(to)) - Date.parse(dayStart(from)) + 1;

  it('are the reader’s, at a change of summer time', () => {
    vi.stubEnv('TZ', 'Europe/Stockholm');
    expect(dayStart('2026-03-29')).toBe('2026-03-28T23:00:00.000Z');
    expect(dayEnd('2026-03-29')).toBe('2026-03-29T21:59:59.999Z');
    expect(span('2026-03-29', '2026-03-29')).toBe(23 * HOUR);
    expect(span('2026-10-25', '2026-10-25')).toBe(25 * HOUR);
  });

  it('are the reader’s, ahead of UTC', () => {
    vi.stubEnv('TZ', 'Pacific/Kiritimati');
    expect(dayStart('2026-06-10')).toBe('2026-06-09T10:00:00.000Z');
    expect(dayEnd('2026-06-10')).toBe('2026-06-10T09:59:59.999Z');
  });

  it('keep a text that is no day for the server to refuse', () => {
    expect(
      queryOf({ from: 'soon', to: '2026-02-30', who: '', action: '', object: '', staff: false }),
    ).toEqual({ from: 'soon', to: '2026-02-30' });
  });

  it('allow 366 days of export and not 367', () => {
    vi.stubEnv('TZ', 'UTC');
    expect(periodProblem('2026-01-01', '2027-01-01')).toBeNull();
    expect(periodProblem('2026-01-01', '2027-01-02')).toBe('tooLong');
    expect(periodProblem('2026-01-02', '2026-01-01')).toBe('endFirst');
    expect(periodProblem('', '2026-01-01')).toBe('needPeriod');
    expect(periodProblem('2026-13-01', '2026-01-01')).toBe('needDay');
  });
});

describe('the details', () => {
  it('show the changes of a record with field names, and nothing by its id', async () => {
    fake.list = () =>
      page([
        row(1, {
          detail: {
            typeId: TYPE,
            version: 2,
            changes: {
              [PHONE]: ['+46 1', '+46 2'],
              [STAGE]: [null, 'won'],
              [OWNER]: [BOB, GONE],
              [TAGS]: [['a', 'b'], []],
              [uuid(9)]: [1, true],
            },
          },
        }),
      ]);
    await mount();
    const box = await detailsOf(0);
    const cells = [...box.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent),
    );
    expect(cells).toEqual([
      ['Phone', '+46 1', '+46 2'],
      ['Stage', text.detail.empty, 'Won'],
      ['Owner', 'Bob Berg', text.detail.linked],
      ['Tags', 'a, b', text.detail.empty],
      [text.detail.aField, '1', text.detail.yes],
    ]);
    expect(box.textContent).not.toContain(TYPE);
    expect(box.textContent).not.toContain(uuid(9));
  });

  it('show a unit, a legal entity and files as linked items, never by their ids', async () => {
    const changes = {
      [UNIT]: [null, uuid(20)],
      [COMPANY]: [uuid(21), uuid(22)],
      [FILES]: [[], [uuid(23), uuid(24)]],
    };
    fake.list = () => page([row(1, { detail: { typeId: TYPE, version: 2, changes } })]);
    await mount();
    const { empty, linked } = text.detail;
    const cells = [...(await detailsOf(0)).querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent),
    );
    expect(cells).toEqual([
      ['Branch', empty, linked],
      ['Company', linked, linked],
      ['Files', empty, `${linked}, ${linked}`],
    ]);
  });

  it('show an amount with its currency, not as the minor units it is stored in', async () => {
    const eur = (amount: unknown) => ({ amount, currency: 'EUR' });
    const changes = {
      [PRICE]: [eur(12500), { amount: 12500, currency: 'KWD' }],
      // What is no amount stays as it is stored.
      price: [null, eur('12500')],
    };
    fake.list = () => page([row(1, { detail: { typeId: TYPE, version: 2, changes } })]);
    await mount();
    const cells = [...(await detailsOf(0)).querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent?.replaceAll('\u00a0', ' ')),
    );
    expect(cells).toEqual([
      ['Price', '€125.00', 'KWD 12.500'],
      ['Price', text.detail.empty, '{"amount":"12500","currency":"EUR"}'],
    ]);
  });

  it.each([
    ['null', null],
    ['an empty object', {}],
    ['a record without changes', { typeId: TYPE, version: 2, changes: {} }],
  ])('say only that there are none for %s', async (_name, detail) => {
    fake.list = () => page([row(1, { detail })]);
    await mount();
    expect((await detailsOf(0)).textContent).toBe(text.noDetails);
  });

  it('show a list, deep values, long text and markup as text', async () => {
    let deep: unknown = 'bottom';
    for (let i = 0; i < 40; i++) deep = { in: deep };
    const long = 'a'.repeat(10_000);
    const markup = '<img src=x onerror="alert(1)">';
    fake.list = () =>
      page([
        row(1, { objectKind: 'member', detail: ['one', { two: 2 }] }),
        row(2, { objectKind: 'member', detail: { deep, long, markup, none: null } }),
      ]);
    await mount();
    const list = await detailsOf(0);
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'one',
      '{"two":2}',
    ]);
    const named = await detailsOf(1);
    const values = [...named.querySelectorAll('dd')].map((dd) => dd.textContent);
    expect(values).toEqual([JSON.stringify(deep), long, markup, 'null']);
    expect(named.querySelector('img')).toBeNull();
  });
});

describe('load more', () => {
  const first = page([row(1), row(2)], 'c1');
  const second = page([row(2), row(3)]);
  const loadMore = () => click(button(text.loadMore));

  it('adds the next page, repeats nothing and announces the count', async () => {
    fake.list = (input) => (input.cursor === 'c1' ? second : first);
    await mount('/settings/audit-log?action=record.update');
    await loadMore();
    expect(rows().map((r) => r.dataset.audit)).toEqual([uuid(101), uuid(102), uuid(103)]);
    expect(statuses()).toContain('2 more entries.');
    expect(has(text.loadMore)).toBe(false);
    expect(fake.listed.at(-1)).toEqual({ limit: 50, action: 'record.update', cursor: 'c1' });
  });

  it('reads the log again from its first page for a cursor that is refused, once', async () => {
    let refused = false;
    fake.list = (input) => {
      if (input.cursor === undefined) return first;
      if (refused) return second;
      refused = true;
      return badCursor;
    };
    await mount('/settings/audit-log?action=record.update');
    await loadMore();
    expect(fake.listed.map((i) => i.cursor)).toEqual([undefined, 'c1', undefined]);
    expect(fake.listed.every((i) => i.action === 'record.update')).toBe(true);
    expect(rows()).toHaveLength(2);
    expect(alerts()).toBe('');
    await loadMore();
    expect(rows()).toHaveLength(3);
  });

  it('shows a second refusal in a row, and Try again reads anew', async () => {
    fake.list = (input) => (input.cursor === undefined ? first : badCursor);
    await mount();
    await loadMore();
    expect(alerts()).toBe('');
    await loadMore();
    expect(alerts()).toContain(text.loadFailed);
    expect(calls()).toBe(4);
    fake.list = () => first;
    await click(button(en.common.tryAgain));
    expect(alerts()).toBe('');
    expect(rows()).toHaveLength(2);
  });

  it('shows any other refusal and keeps the rows', async () => {
    let fail = true;
    fake.list = (input) =>
      input.cursor === undefined ? first : fail ? { code: 'INTERNAL' } : second;
    await mount();
    await loadMore();
    expect(alerts()).toContain(text.loadFailed);
    expect(rows()).toHaveLength(2);
    expect(calls()).toBe(2);
    fail = false;
    await click(button(en.common.tryAgain));
    expect(rows()).toHaveLength(3);
    expect(alerts()).toBe('');
  });
});

describe('the export', () => {
  const open = async (path = '/settings/audit-log') => {
    await mount(path);
    await click(button(text.export.open));
    return dialog() as HTMLElement;
  };
  const download = () => click(button(text.export.download, dialog() as HTMLElement));

  it('takes the filters over, lists them in words and says it is logged', async () => {
    const box = await open(
      `/settings/audit-log?from=2026-06-01&to=2026-06-02&who=${BOB}&action=record.update&staff=true`,
    );
    expect(field(text.from, box).value).toBe('2026-06-01');
    expect(
      [...box.querySelectorAll('[data-slot="audit-export-filters"] li')].map(
        (li) => li.textContent,
      ),
    ).toEqual([
      'Person: Bob Berg',
      `${text.actionFilter}: ${text.action.record_update}`,
      text.staff,
    ]);
    expect(box.textContent).toContain(text.export.logged);
  });

  it.each([
    ['no period', '', '', text.export.needPeriod],
    ['367 days', '2026-01-01', '2027-01-02', text.export.tooLong],
    ['the end first', '2026-01-02', '2026-01-01', text.export.endFirst],
  ])('refuses %s before anything is sent', async (_name, from, to, sentence) => {
    vi.stubEnv('TZ', 'UTC');
    const box = await open();
    await type(field(text.from, box), from);
    await type(field(text.to, box), to);
    const fetch = vi.fn(async () => new Response(null));
    vi.stubGlobal('fetch', fetch);
    await download();
    expect(alerts()).toContain(sentence);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([429, 402, 403, 400, 500] as const)('says the refusal %d in words', async (status) => {
    await open('/settings/audit-log?from=2026-06-01&to=2026-06-02');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status })),
    );
    const followed = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await download();
    expect(alerts()).toContain(text.export.refused[status === 500 ? 'other' : status]);
    expect(followed).not.toHaveBeenCalled();
    expect(field(text.from, dialog() as HTMLElement).value).toBe('2026-06-01');
  });

  it('asks with HEAD and then follows the link with download', async () => {
    const box = await open('/settings/audit-log?from=2026-06-01&to=2026-06-02&object=record');
    const fetch = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const followed: { href: string; download: boolean }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      followed.push({
        href: this.getAttribute('href') ?? '',
        download: this.hasAttribute('download'),
      });
    });
    await click(box.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1] as HTMLElement);
    await download();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('HEAD');
    const query = new URL(url, 'http://x').searchParams;
    expect(Object.fromEntries(query)).toEqual({
      from: dayStart('2026-06-01'),
      to: dayEnd('2026-06-02'),
      objectKind: 'record',
      format: 'jsonl',
    });
    expect(followed).toEqual([{ href: url, download: true }]);
    expect(dialog()).toBeNull();
    expect(statuses()).toContain(text.export.started);
  });
});
