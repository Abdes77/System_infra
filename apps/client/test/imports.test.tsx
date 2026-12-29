// The imports page (`/settings/imports`, TUI06S12) against a fake API: each state of the page, who
// is refused, the names of owners and connections, the runs and their errors, every action with its
// refusals, what the reader cannot see, and the words of a schedule. The catalog is the real
// English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unseenOf } from '../src/views/settings/imports/unseen';
import { instantIn, scheduleWords } from '../src/views/settings/imports/words';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  items: [] as Record<string, unknown>[],
  config: null as unknown,
  status: null as unknown,
  /** What the next call of a procedure fails with, by name; taken once. */
  refusals: {} as Record<string, unknown>,
  calls: [] as { name: string; input: unknown }[],
  held: null as Promise<void> | null,
}));

function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fake.calls.push({ name, input });
    if (name === 'me.get') return structuredClone(fake.me);
    if (name === 'importSchedules.list' && fake.held) await fake.held;
    const refusal = fake.refusals[name];
    if (refusal) {
      delete fake.refusals[name];
      throw refusal;
    }
    const data = input as { id?: string; ids?: string[] };
    const found = fake.items.find((s) => s.id === data?.id) as Record<string, unknown>;
    switch (name) {
      case 'importSchedules.list':
        return { items: structuredClone(fake.items) };
      case 'config.resolved':
        return structuredClone(fake.config);
      case 'connections.list':
        return { items: [{ id: CONNECTION, name: 'Shop system' }] };
      case 'people.list':
        return { people: (data.ids ?? []).map((id) => ({ id, name: `Person ${id}` })) };
      case 'records.importStatus':
        return structuredClone(fake.status);
      case 'importSchedules.pause':
        Object.assign(found, { status: 'paused', nextAt: null });
        return found;
      case 'importSchedules.resume':
        Object.assign(found, { status: 'active', ownerUserId: 'u1' });
        return found;
      case 'importSchedules.remove':
        fake.items = fake.items.filter((s) => s !== found);
        return { ok: true };
      case 'importSchedules.runNow':
        return { ok: true };
      default:
        throw new Error(`no fake for ${name}`);
    }
  };
  const at = (path: string[]): unknown =>
    new Proxy(() => {}, {
      apply: (_t, _this, args) => answer(path.join('.'), args[0]),
      get: (_t, key) =>
        typeof key === 'string' && key !== 'then' ? at([...path, key]) : undefined,
    });
  return at([]);
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));

const CONNECTION = '00000000-0000-7000-8000-0000000000c1';
const TYPE = '00000000-0000-7000-8000-0000000000a1';
const NAME = '00000000-0000-7000-8000-0000000000f1';
const PRICE = '00000000-0000-7000-8000-0000000000f2';
const HIDDEN = '00000000-0000-7000-8000-0000000000f9';

const run = (over: Record<string, unknown> = {}) => ({
  importId: 'imp1',
  status: 'done',
  rows: 12,
  created: 7,
  updated: 3,
  failed: 2,
  createdAt: '2026-12-01T06:30:00.000Z',
  finishedAt: '2026-12-01T06:31:00.000Z',
  ...over,
});

const schedule = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  name: 'Customers from the shop',
  connectionId: CONNECTION,
  operation: 'list',
  input: {},
  rows: { format: 'json', pointer: '' },
  mapping: [
    { from: '/name', fieldId: NAME },
    { from: '/price', fieldId: PRICE, part: 'currency' },
  ],
  typeId: TYPE,
  matchFieldId: NAME,
  schedule: { every: 'week', minute: 30, hour: 7, weekday: 1, timeZone: 'Europe/Stockholm' },
  version: 4,
  status: 'active',
  ownerUserId: 'u1',
  nextAt: '2026-12-07T06:30:00.000Z',
  lastFiredAt: '2026-12-01T06:30:00.000Z',
  lastCode: null,
  runs: [run()],
  ...over,
});
const theirs = (over: Record<string, unknown> = {}) =>
  schedule({ id: 's2', name: 'Orders', ownerUserId: 'u2', ...over });

const config = (fields = [NAME, PRICE], types = [TYPE]) => ({
  version: 1,
  config: {
    recordTypes: types.map((id) => ({
      id,
      key: 'customer_key',
      name: { en: 'Customer' },
      fields: fields.map((f) => ({
        id: f,
        key: `key_${f.slice(-2)}`,
        name: { en: f === NAME ? 'Full name' : 'Price' },
      })),
    })),
    navigation: [],
    pages: [],
    roles: [],
    heldRoleIds: [],
    grants: {},
  },
});

const meOf = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: { 'config.edit.workflows': true },
  features: ['core', 'imports.scheduled', 'records.csv', 'connectors.core'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
  ...over,
});

const failure = (code: string, data?: unknown) =>
  Object.assign(new Error('server words'), { code, data });
const invalid = (code: string) =>
  failure('VALIDATION', { issues: [{ path: 'id', code, message: 'server words' }] });

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const words = en.imports;

let host: HTMLElement;
let root: Root;

async function settle(n = 8) {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function modules() {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const page = await import('../src/views/settings/imports');
  const { queryClient, meQuery } = await import('../src/api');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  return { I18nextProvider, QueryClient, QueryClientProvider, page, queryClient, meQuery, i18n };
}

/** Draws the page; `keep`: with what a loader put in the cache. */
async function mount({ keep = false } = {}) {
  const m = await modules();
  if (!keep) m.queryClient.clear();
  m.queryClient.setQueryData(m.meQuery().queryKey, fake.me as never);
  await act(async () =>
    root.render(
      createElement(
        m.I18nextProvider,
        { i18n: m.i18n },
        createElement(
          m.QueryClientProvider,
          { client: new m.QueryClient() },
          createElement(m.page.ImportsPage),
        ),
      ),
    ),
  );
  await settle();
  return m;
}

beforeEach(() => {
  fake.me = meOf();
  fake.items = [schedule(), theirs()];
  fake.config = config();
  fake.status = { status: 'done', rows: 12, errors: [] };
  fake.refusals = {};
  fake.calls = [];
  fake.held = null;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const dataCalls = () => fake.calls.filter((c) => c.name !== 'me.get').map((c) => c.name);
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const rows = () => [...host.querySelectorAll<HTMLElement>('[data-slot="schedule"]')];
const details = () => host.querySelector<HTMLElement>('[data-slot="schedule-details"]');
const state = () => host.querySelector('[data-slot="page-state"]')?.getAttribute('data-state');

function findButton(name: string, within: ParentNode | null): HTMLButtonElement | undefined {
  return [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
}
function button(name: string, within: ParentNode | null = document): HTMLButtonElement {
  const found = findButton(name, within);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}

async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}

/** Opens the row of the schedule of this name. */
const open = (name: string) => click(button(name, host));

describe('the states of the page', () => {
  it('shows each schedule with its connection, type, time, next run, state and result', async () => {
    await mount();
    const [first] = rows();
    const cells = [...(first?.children ?? [])].map((c) => c.textContent);
    expect(cells).toEqual([
      'Customers from the shop',
      'Shop system',
      'Customer',
      'Every Monday at 07:30, Europe/Stockholm',
      'Dec 7, 2026, 07:30',
      words.state.active,
      '7 created, 3 updated, 2 failed',
    ]);
  });

  it('shows why it stopped, a paused one, one without a run, and one still running', async () => {
    fake.items = [
      schedule({ status: 'paused', nextAt: null, lastCode: 'connection_changed' }),
      theirs({ runs: [] }),
      schedule({ id: 's3', name: 'Third', runs: [run({ status: 'running' })] }),
      schedule({ id: 's4', name: 'Fourth', lastCode: 'never_heard_of' }),
    ];
    await mount();
    const [first, second, third, fourth] = rows();
    expect(first?.textContent).toContain(words.reason.connection_changed.text);
    expect(first?.textContent).toContain(words.state.paused);
    expect(second?.textContent).toContain(words.notRun);
    expect(third?.textContent).toContain(words.runStatus.running);
    expect(fourth?.textContent).toContain(words.reason.unknown.text);
    expect(host.textContent).not.toContain('never_heard_of');
  });

  it('says why and what to do next in the opened row', async () => {
    fake.items = [schedule({ lastCode: 'upstream_invalid' })];
    await mount();
    await open('Customers from the shop');
    expect(details()?.textContent).toContain(en.datasources.reason.upstream_invalid);
    expect(details()?.textContent).toContain(words.reason.upstream_invalid.next);
  });

  it('draws cards on a phone', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as never,
    );
    await mount();
    expect(host.querySelector('table')).toBeNull();
    expect(rows()[0]?.tagName).toBe('LI');
    expect(rows()[0]?.textContent).toContain('From Shop system into Customer');
    await open('Customers from the shop');
    expect(host.querySelector('table')).toBeNull();
    expect(details()?.textContent).toContain('Created: 7');
  });

  it('shows one sentence, and the way to add, without a schedule', async () => {
    fake.items = [];
    await mount();
    expect(state()).toBe('empty');
    expect(host.querySelector('[data-slot="page-state"] p')?.textContent).toBe(words.empty);
    expect(findButton(words.editor.add, host)).toBeDefined();
    expect(made('people.list')).toEqual([]);
  });

  it('shows loading, then an error with "Try again" that loads', async () => {
    let release = () => {};
    fake.held = new Promise<void>((r) => {
      release = r;
    });
    fake.refusals['importSchedules.list'] = new Error('server words');
    await mount();
    expect(state()).toBe('loading');
    await act(async () => release());
    await settle();
    expect(state()).toBe('error');
    expect(host.textContent).toContain(words.loadFailed);
    expect(host.textContent).not.toContain('server words');
    await click(button(en.common.tryAgain, host));
    expect(state()).toBe('ready');
  });

  it('shows the error state when the configuration cannot be read', async () => {
    fake.refusals['config.resolved'] = new Error('boom');
    await mount();
    await vi.waitFor(() => expect(state()).toBe('error'), { timeout: 5000 });
  });

  it.each([
    ['the feature', { features: ['core', 'connectors.core'] }],
    ['the grant', { grants: { 'config.edit.workflows': false } }],
  ])('is not there without %s, and asks for no data', async (_name, over) => {
    fake.me = meOf(over);
    const m = await mount();
    expect(host.textContent).toContain(en.shell.notFoundTitle);
    await m.page.loadData(fake.me as never, new m.QueryClient());
    expect(dataCalls()).toEqual([]);
  });

  it('loads what it shows before the page, for who may open it', async () => {
    const m = await modules();
    m.queryClient.clear();
    await m.page.loadData(fake.me as never, m.queryClient);
    expect(dataCalls().sort()).toEqual([
      'config.resolved',
      'connections.list',
      'importSchedules.list',
      'people.list',
    ]);
  });

  it('asks for nothing again when it is drawn after its loader', async () => {
    const m = await modules();
    m.queryClient.clear();
    await m.page.loadData(fake.me as never, m.queryClient);
    await mount({ keep: true });
    expect(state()).toBe('ready');
    expect(dataCalls()).toHaveLength(4);
  });

  it('refreshes by its button', async () => {
    await mount();
    await click(button(words.refresh, host));
    expect(made('importSchedules.list')).toHaveLength(2);
  });
});

describe('reading again', () => {
  it('reads the list again when the tab is shown', async () => {
    const m = await mount();
    // The app's provider mounts its client (`main.tsx`), which is what listens to the tab.
    m.queryClient.mount();
    expect(made('importSchedules.list')).toHaveLength(1);
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await settle();
    expect(made('importSchedules.list')).toHaveLength(2);
    m.queryClient.unmount();
  });

  it('keeps the list and says so when it cannot be read again', async () => {
    await mount();
    fake.refusals['importSchedules.list'] = new Error('boom');
    await click(button(words.refresh, host));
    expect(host.textContent).toContain(words.refreshFailed);
    expect(rows()).toHaveLength(2);
  });
});

describe('the names', () => {
  it('calls no connections.list without connectors.core and says "a connection"', async () => {
    fake.me = meOf({ features: ['core', 'imports.scheduled'] });
    const m = await mount();
    await m.page.loadData(fake.me as never, new m.QueryClient());
    expect(made('connections.list')).toEqual([]);
    expect(rows()[0]?.textContent).toContain(words.aConnection);
    expect(state()).toBe('ready');
  });

  it('works when the connections cannot be read', async () => {
    fake.refusals['connections.list'] = new Error('boom');
    await mount();
    expect(state()).toBe('ready');
    expect(rows()[0]?.textContent).toContain(words.aConnection);
  });

  it('asks for more than 100 owners in several calls', async () => {
    fake.items = Array.from({ length: 150 }, (_, i) =>
      schedule({ id: `s${i}`, name: `N${i}`, ownerUserId: `o${String(i).padStart(3, '0')}` }),
    );
    await mount();
    const calls = made('people.list') as { ids: string[] }[];
    expect(calls.map((c) => c.ids.length)).toEqual([100, 50]);
    await open('N149');
    expect(details()?.textContent).toContain('Person o149');
  });
});

describe('the runs and their errors', () => {
  it('lists the runs and offers their errors to the owner only', async () => {
    fake.items = [
      schedule({ runs: [run(), run({ importId: 'imp2', failed: 0 })] }),
      theirs({ runs: [run()] }),
    ];
    await mount();
    await open('Customers from the shop');
    const tableRows = details()?.querySelectorAll('tbody tr') ?? [];
    expect(tableRows).toHaveLength(2);
    expect([...(tableRows[0]?.children ?? [])].map((c) => c.textContent)).toEqual([
      'Dec 1, 2026, 07:30',
      words.runStatus.done,
      '7',
      '3',
      '2',
      '12',
      words.showErrors,
    ]);
    expect(findButton(words.showErrors, tableRows[1] as ParentNode)).toBeUndefined();
    await open('Orders');
    expect(findButton(words.showErrors, host)).toBeUndefined();
  });

  it('offers no errors without records.csv', async () => {
    fake.me = meOf({ features: ['core', 'imports.scheduled'] });
    await mount();
    await open('Customers from the shop');
    expect(findButton(words.showErrors, host)).toBeUndefined();
  });

  it('shows the errors of the rows and why an import failed as a whole', async () => {
    fake.items = [schedule({ runs: [run({ status: 'failed' })] })];
    fake.status = {
      status: 'failed',
      errors: [
        { row: 1, field: null, message: 'forbidden' },
        { row: 3, field: 'price', message: 'invalid_type' },
        { row: 4, field: null, message: 'not_a_code' },
      ],
    };
    await mount();
    await open('Customers from the shop');
    await click(button(words.showErrors, details()));
    expect(made('records.importStatus')).toEqual([{ importId: 'imp1' }]);
    const shown = details()?.textContent ?? '';
    expect(shown).toContain(en.records.list.csv.reason.forbidden);
    expect(shown).toContain(en.records.list.csv.issue.invalid_type);
    expect(shown).toContain(en.records.list.csv.issue.other);
    expect(shown).not.toContain('not_a_code');
    await click(button(words.hideErrors, details()));
    expect(details()?.textContent).not.toContain(en.records.list.csv.issue.invalid_type);
  });

  it('says on NOT_FOUND that only the person it ran for sees them', async () => {
    fake.refusals['records.importStatus'] = failure('NOT_FOUND');
    await mount();
    await open('Customers from the shop');
    await click(button(words.showErrors, details()));
    expect(details()?.textContent).toContain(words.errorsNotYours);
    expect(details()?.textContent).not.toContain('Person');
  });

  it('names the columns by their fields, and no key or id of one the owner cannot see', async () => {
    fake.items = [schedule({ runs: [run({ status: 'failed' })] })];
    fake.status = {
      status: 'failed',
      errors: [
        { row: 1, field: 'hidden_key', message: 'unknown_column' },
        { row: 2, field: 'key_f2', message: 'invalid_type' },
        { row: 3, field: 'key_f2_currency', message: 'invalid_format' },
        { row: 4, field: HIDDEN, message: 'required' },
      ],
    };
    await mount();
    await open('Customers from the shop');
    await click(button(words.showErrors, details()));
    expect(details()?.textContent).toContain('The column A field you cannot see is not known.');
    const table = host.querySelector(`table[aria-label="${words.errorsLabel}"]`);
    // The box that scrolls is a named region that takes the focus.
    const region = table?.closest('section');
    expect(region?.getAttribute('aria-label')).toBe(words.errorsLabel);
    expect(region?.getAttribute('tabindex')).toBe('0');
    const named = [...(table?.querySelectorAll('tbody tr') ?? [])].map(
      (r) => r.children[1]?.textContent,
    );
    expect(named).toEqual(['Price', 'Price (currency)', words.unseenField]);
    for (const secret of ['hidden_key', 'key_f2', HIDDEN]) {
      expect(document.body.innerHTML).not.toContain(secret);
    }
  });

  it('says what is wrong with columns the server does not name, one row each', async () => {
    const warned = vi.spyOn(console, 'error').mockImplementation(() => {});
    fake.items = [schedule({ runs: [run({ status: 'failed' })] })];
    const cut = { row: 4, field: null, message: 'invalid_type' };
    fake.status = {
      status: 'failed',
      errors: [{ row: 1, field: null, message: 'unknown_column' }, cut, cut],
    };
    await mount();
    await open('Customers from the shop');
    await click(button(words.showErrors, details()));
    expect(details()?.textContent).toContain('A column of the file is not known');
    expect(details()?.textContent).not.toContain('{{');
    expect(host.querySelectorAll(`table[aria-label="${words.errorsLabel}"] tbody tr`)).toHaveLength(
      2,
    );
    expect(warned.mock.calls.filter(([text]) => String(text).includes('same key'))).toEqual([]);
    warned.mockRestore();
  });

  it('offers to try again when the errors cannot be read', async () => {
    fake.refusals['records.importStatus'] = failure('INTERNAL_SERVER_ERROR');
    await mount();
    await open('Customers from the shop');
    await click(button(words.showErrors, details()));
    expect(details()?.textContent).toContain(words.errorsFailed);
    await click(button(en.common.tryAgain, details()));
    expect(details()?.textContent).toContain(words.errorsNone);
  });
});

describe('the actions', () => {
  const notice = () => host.querySelector('[data-slot="imports-page"] > div')?.textContent;

  it('runs one now and reads the list again', async () => {
    await mount();
    await open('Customers from the shop');
    await click(button(words.runNow, details()));
    expect(made('importSchedules.runNow')).toEqual([{ id: 's1' }]);
    expect(made('importSchedules.list')).toHaveLength(2);
    expect(notice()).toContain('Customers from the shop was started.');
  });

  it.each([
    ['rate_limited', invalid('rate_limited'), words.errors.rate_limited],
    ['paused', invalid('paused'), words.errors.paused],
    ['an unknown code', invalid('brand_new'), words.reason.unknown.text],
    ['a lost schedule', failure('NOT_FOUND'), words.errors.notFound],
    ['a refusal', failure('FORBIDDEN'), words.errors.forbidden],
    ['a busy workspace', failure('TENANT_BUSY'), en.limits.rate.write],
    ['a read-only workspace', failure('TENANT_READ_ONLY'), en.billing.readOnly.refused],
    ['anything else', failure('INTERNAL_SERVER_ERROR'), words.errors.general],
  ])('says the refusal of %s in our words', async (_name, refusal, said) => {
    fake.refusals['importSchedules.runNow'] = refusal;
    await mount();
    await open('Customers from the shop');
    await click(button(words.runNow, details()));
    expect(notice()).toBe(said);
    expect(host.textContent).not.toContain('server words');
    expect(made('importSchedules.list')).toHaveLength(2);
  });

  it('pauses and resumes one of my own, without asking', async () => {
    await mount();
    await open('Customers from the shop');
    expect(findButton(words.resume, details())).toBeUndefined();
    expect(findButton(words.takeOver, details())).toBeUndefined();
    await click(button(words.pause, details()));
    expect(made('importSchedules.pause')).toEqual([{ id: 's1' }]);
    expect(notice()).toContain('is paused');
    // The pressed button is gone: the focus is on what was said.
    expect(document.activeElement?.textContent).toContain('is paused');
    expect(findButton(words.runNow, details())).toBeUndefined();
    await click(button(words.resume, details()));
    expect(dialog()).toBeNull();
    expect(made('importSchedules.resume')).toEqual([{ id: 's1', expectedVersion: 4 }]);
  });

  it('says that somebody else changed it, and reads the list again, on a version conflict', async () => {
    fake.items = [schedule({ status: 'paused', nextAt: null })];
    fake.refusals['importSchedules.resume'] = failure('CONFLICT', { reason: 'version' });
    await mount();
    await open('Customers from the shop');
    await click(button(words.resume, details()));
    expect(notice()).toBe(words.errors.version);
    expect(made('importSchedules.list')).toHaveLength(2);
  });

  it('asks before taking over, with its two sentences, and then resumes', async () => {
    await mount();
    await open('Orders');
    expect(findButton(words.resume, details())).toBeUndefined();
    const opener = button(words.takeOver, details());
    await click(opener);
    expect(dialog()?.textContent).toContain('It then runs with your rights.');
    expect(dialog()?.textContent).toContain('A paused import starts.');
    expect(made('importSchedules.resume')).toEqual([]);
    await click(button(en.common.cancel, dialog()));
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
    await click(opener);
    await click(button(words.takeOver, dialog()));
    expect(made('importSchedules.resume')).toEqual([{ id: 's2', expectedVersion: 4 }]);
    expect(dialog()).toBeNull();
    expect(notice()).toContain('now runs with your rights');
    expect(document.activeElement?.textContent).toContain('now runs with your rights');
  });

  it('keeps the dialog open with the refusal, and sends the new version next time', async () => {
    fake.refusals['importSchedules.resume'] = failure('CONFLICT', { reason: 'version' });
    await mount();
    await open('Orders');
    await click(button(words.takeOver, details()));
    fake.items = [schedule(), theirs({ version: 5 })];
    await click(button(words.takeOver, dialog()));
    expect(dialog()?.textContent).toContain(words.errors.version);
    await click(button(words.takeOver, dialog()));
    expect(made('importSchedules.resume')).toEqual([
      { id: 's2', expectedVersion: 4 },
      { id: 's2', expectedVersion: 5 },
    ]);
  });

  // The server judges a take over with the rights of whoever asks, not of the owner until now.
  it.each([
    ['unknown_type', words.errors.yours.unknown_type],
    ['unknown_field', words.errors.yours.unknown_field],
    ['field_readonly', words.errors.yours.field_readonly],
    ['forbidden', words.errors.yours.forbidden],
    ['match_not_indexed', words.reason.match_not_indexed.text],
  ])('says why a take over is refused with %s', async (code, said) => {
    fake.refusals['importSchedules.resume'] = invalid(code);
    await mount();
    await open('Orders');
    await click(button(words.takeOver, details()));
    await click(button(words.takeOver, dialog()));
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(said);
  });

  it('says that it is gone, and keeps the focus on the page, when its row went meanwhile', async () => {
    const m = await mount();
    await open('Orders');
    await click(button(words.takeOver, details()));
    fake.items = [schedule()];
    await act(async () => m.queryClient.invalidateQueries({ queryKey: ['importSchedules'] }));
    await settle();
    expect(dialog()?.textContent).toContain(words.errors.notFound);
    expect(findButton(words.takeOver, dialog())).toBeUndefined();
    await click(button(en.common.cancel, dialog()));
    expect(dialog()).toBeNull();
    expect(host.contains(document.activeElement)).toBe(true);
  });

  it('keeps the dialog open while its call runs', async () => {
    await mount();
    await open('Customers from the shop');
    await click(button(words.delete, details()));
    let release = () => {};
    fake.held = new Promise<void>((r) => {
      release = r;
    });
    await click(button(words.delete, dialog()));
    await click(button(en.common.cancel, dialog()));
    await click(button(words.delete, dialog()));
    expect(dialog()).not.toBeNull();
    expect(made('importSchedules.remove')).toHaveLength(1);
    await act(async () => release());
    await settle();
    expect(dialog()).toBeNull();
  });

  it('asks before deleting, and puts the focus on what was done', async () => {
    await mount();
    await open('Customers from the shop');
    await click(button(words.delete, details()));
    expect(dialog()?.textContent).toContain('Records already imported stay.');
    expect(dialog()?.querySelector('[data-slot="dialog-title"]')?.className).toContain(
      'leading-snug wrap-anywhere',
    );
    expect(made('importSchedules.remove')).toEqual([]);
    await click(button(words.delete, dialog()));
    expect(made('importSchedules.remove')).toEqual([{ id: 's1' }]);
    expect(rows()).toHaveLength(1);
    expect(document.activeElement?.textContent).toContain('is deleted');
  });
});

describe('what the reader cannot see', () => {
  const hidden = () =>
    theirs({
      mapping: [
        { from: '/name', fieldId: NAME },
        { from: '/secret', fieldId: HIDDEN },
      ],
      matchFieldId: HIDDEN,
    });

  it('names no field or match field of it, says why, and offers no take over', async () => {
    fake.items = [hidden()];
    await mount();
    await open('Orders');
    const shown = details()?.textContent ?? '';
    expect(shown).toContain('Full name');
    expect(shown.match(/A field you cannot see/g)).toHaveLength(2);
    expect(shown).toContain(words.noTakeOver);
    expect(findButton(words.takeOver, details())).toBeUndefined();
    expect(document.body.innerHTML).not.toContain(HIDDEN);
    expect(document.body.innerHTML).not.toContain('secret');
    expect(document.body.innerHTML).not.toContain('key_');
  });

  it('names a record type you cannot see by neither id nor key', async () => {
    fake.items = [theirs()];
    fake.config = config([], []);
    await mount();
    expect(rows()[0]?.textContent).toContain('A record type you cannot see');
    await open('Orders');
    expect(details()?.textContent).toContain('A field you cannot see');
    expect(findButton(words.takeOver, details())).toBeUndefined();
    for (const secret of [TYPE, NAME, PRICE, 'customer_key']) {
      expect(document.body.innerHTML).not.toContain(secret);
    }
  });

  it('says so in the dialog when a take over is no longer offered', async () => {
    fake.refusals['importSchedules.resume'] = failure('CONFLICT', { reason: 'version' });
    fake.items = [theirs()];
    await mount();
    await open('Orders');
    await click(button(words.takeOver, details()));
    fake.items = [hidden()];
    await click(button(words.takeOver, dialog()));
    expect(dialog()?.textContent).toContain(words.noTakeOver);
    expect(findButton(words.takeOver, dialog())).toBeUndefined();
  });

  it('unseenOf names what is missing', () => {
    const known = config().config as never;
    expect(unseenOf(hidden() as never, known)).toEqual({
      type: false,
      fields: [1],
      match: true,
      any: true,
    });
    expect(unseenOf(schedule() as never, known).any).toBe(false);
    // Each alone is enough to keep the take over away.
    expect(unseenOf(schedule({ matchFieldId: HIDDEN }) as never, known).any).toBe(true);
    const field = schedule({ mapping: [{ from: '/x', fieldId: HIDDEN }], matchFieldId: undefined });
    expect(unseenOf(field as never, known)).toMatchObject({ fields: [0], match: false, any: true });
    expect(unseenOf(schedule({ typeId: HIDDEN, mapping: [] }) as never, known)).toMatchObject({
      type: true,
      any: true,
    });
    expect(unseenOf(schedule({ matchFieldId: undefined }) as never, known).match).toBe(false);
  });
});

describe('the words of a schedule', () => {
  const zone = 'Europe/Stockholm';
  const kinds = {
    hour: { every: 'hour', minute: 15, timeZone: zone },
    day: { every: 'day', minute: 5, hour: 23, timeZone: zone },
    week: { every: 'week', minute: 30, hour: 7, weekday: 7, timeZone: zone },
    month: { every: 'month', minute: 0, hour: 0, monthDay: 28, timeZone: zone },
  } as const;

  async function translate(lang: string) {
    const { initI18n } = await import('@erp/i18n');
    const catalog = JSON.parse(
      readFileSync(
        join(process.cwd(), `packages/i18n/locales/${lang === 'ar-XB' ? lang : 'en'}.json`),
        'utf8',
      ),
    );
    const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => catalog }) });
    return i18n.getFixedT(null, 'imports') as never;
  }

  it('says each kind in English, with the zone of the schedule', async () => {
    const t = await translate('en');
    expect(Object.values(kinds).map((s) => scheduleWords(s, t, 'en'))).toEqual([
      'Every hour at minute 15, Europe/Stockholm',
      'Every day at 23:05, Europe/Stockholm',
      'Every Sunday at 07:30, Europe/Stockholm',
      'Every month on day 28 at 00:00, Europe/Stockholm',
    ]);
  });

  it('takes days and times from Intl in Swedish and in the test language', async () => {
    const t = await translate('en');
    expect(scheduleWords(kinds.week, t, 'sv')).toBe('Every söndag at 07:30, Europe/Stockholm');
    const mirrored = await translate('ar-XB');
    for (const s of Object.values(kinds)) {
      const said = scheduleWords(s, mirrored, 'ar-XB');
      expect(said).toContain(zone);
      expect(said).not.toContain('{{');
    }
    const day = new Intl.DateTimeFormat('ar-XB', { weekday: 'long', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2024, 0, 7)),
    );
    expect(scheduleWords(kinds.week, mirrored, 'ar-XB')).toContain(day);
  });

  it('writes a moment in the given zone, whatever the browser has', () => {
    const at = '2026-12-31T23:30:00.000Z';
    expect(instantIn(at, 'en', 'Asia/Tokyo')).toBe('Jan 1, 2027, 08:30');
    expect(instantIn(at, 'en', 'America/New_York')).toBe('Dec 31, 2026, 18:30');
    expect(instantIn(at, 'en', 'No/Where')).toBe('Dec 31, 2026, 23:30 UTC');
  });
});
