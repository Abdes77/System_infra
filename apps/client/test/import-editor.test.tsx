// The drawer that adds and edits a scheduled import (`/settings/imports`, TUI06S13) against a fake
// API: what opens it and gets the focus back, what is sent for each kind of schedule and format,
// the match field, every refusal at its place, the conflicts, and the preview. The catalog is the
// real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importDefinitionSchema, importScheduleDefinitionSchema } from '@erp/api-contract';
import { FIELD_TYPE_KEYS, FIELD_TYPES } from '@erp/records/model';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Field,
  fillable,
  matchChoices,
  type RecordType,
  rowOf,
} from '../src/views/settings/imports/schedule-form';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  items: [] as Record<string, unknown>[],
  config: null as unknown,
  types: null as unknown,
  connections: [] as unknown[],
  preview: null as unknown,
  /** What the next call of a procedure fails with, by name; taken once. */
  refusals: {} as Record<string, unknown>,
  calls: [] as { name: string; input: unknown }[],
  /** Each preview waits for its own release, when set. */
  holds: [] as Promise<void>[],
  /** The same of each create. */
  saves: [] as Promise<void>[],
}));

function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fake.calls.push({ name, input: structuredClone(input) });
    if (name === 'me.get') return structuredClone(fake.me);
    if (name === 'importSchedules.preview') await fake.holds.shift();
    if (name === 'importSchedules.create') await fake.saves.shift();
    const refusal = fake.refusals[name];
    if (refusal) {
      delete fake.refusals[name];
      throw refusal;
    }
    switch (name) {
      case 'importSchedules.list':
        return { items: structuredClone(fake.items) };
      case 'config.resolved':
        return structuredClone(fake.config);
      case 'connections.list':
        return { items: structuredClone(fake.connections) };
      case 'connections.types':
        return structuredClone(fake.types);
      case 'people.list':
        return { people: [] };
      case 'importSchedules.preview':
        return structuredClone(fake.preview);
      case 'importSchedules.create':
      case 'importSchedules.update': {
        const { expectedVersion: _, ...given } = input as Record<string, unknown>;
        const old = fake.items.find((s) => s.id === given.id);
        const kept = {
          ...stateOf(),
          ...given,
          version: Number(old?.version ?? 0) + 1,
          id: given.id,
        };
        fake.items = old
          ? fake.items.map((s) => (s === old ? kept : s))
          : [...fake.items, kept as Record<string, unknown>];
        return kept;
      }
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

const id = (n: string) => `00000000-0000-7000-8000-0000000000${n}`;
const SHOP = id('c1');
const OTHER = id('c2');
const TYPE = id('a1');
const TYPE2 = id('a2');
const NAME = id('f1');
const PRICE = id('f2');
const CODE = id('f3');
const NOTE = id('f4');
const NUMBER = id('f5');
const FILE = id('f6');
const LOCKED = id('f7');
const TOTAL = id('f8');
const HIDDEN = id('f9');

const stateOf = () => ({
  version: 1,
  status: 'active',
  ownerUserId: 'u1',
  nextAt: '2026-12-07T06:30:00.000Z',
  lastFiredAt: null,
  lastCode: null,
  runs: [],
});

const schedule = (over: Record<string, unknown> = {}) => ({
  ...stateOf(),
  id: id('e1'),
  name: 'Customers from the shop',
  connectionId: SHOP,
  operation: 'list',
  input: { path: '/customers' },
  rows: { format: 'json', pointer: '/items' },
  mapping: [
    { from: '/name', fieldId: NAME },
    { from: '/price', fieldId: PRICE },
    { from: '/cur', fieldId: PRICE, part: 'currency' },
  ],
  typeId: TYPE,
  matchFieldId: CODE,
  schedule: { every: 'week', minute: 30, hour: 7, weekday: 3, timeZone: 'Europe/Stockholm' },
  version: 4,
  ...over,
});

const withCode = (over: Record<string, unknown> = {}) =>
  schedule({
    mapping: [
      { from: '/name', fieldId: NAME },
      { from: '/code', fieldId: CODE },
    ],
    ...over,
  });

const field = (fieldId: string, name: string, over: Record<string, unknown> = {}) => ({
  id: fieldId,
  key: `k_${fieldId.slice(-2)}`,
  name: { en: name },
  type: 'text',
  order: 1,
  typeId: TYPE,
  readonly: false,
  ...over,
});
const access = (create = true, read = true) => ({
  read: { allow: read },
  create: { allow: create },
  update: { allow: true },
  delete: { allow: false },
});
const config = () => ({
  version: 1,
  config: {
    recordTypes: [
      {
        id: TYPE,
        key: 'customer',
        name: { en: 'Customer' },
        access: access(),
        fields: [
          field(NAME, 'Full name'),
          field(PRICE, 'Price', { type: 'money', indexed: true }),
          field(CODE, 'Code', { indexed: true }),
          field(NOTE, 'Note', { type: 'longText', indexed: true }),
          field(NUMBER, 'Number', { autoNumber: {}, indexed: true }),
          field(FILE, 'File', { type: 'attachment' }),
          field(LOCKED, 'Locked', { readonly: true, indexed: true }),
          field(TOTAL, 'Total', { type: 'number', computed: { formula: '1' } }),
        ],
      },
      {
        id: TYPE2,
        key: 'order',
        name: { en: 'Order' },
        access: access(),
        fields: [field(HIDDEN, 'Order number')],
      },
      { id: id('a3'), key: 'no', name: { en: 'Not mine' }, access: access(false), fields: [] },
    ],
    navigation: [],
    pages: [],
    roles: [],
    heldRoleIds: [],
    grants: {},
  },
});

const types = () => ({
  types: [
    {
      key: 'http',
      nameKey: 'connectors:http.name',
      enabled: true,
      hosts: { fromSetting: 'baseUrl' },
      settings: [],
      secrets: [],
      operations: [
        {
          key: 'list',
          labelKey: 'connectors:http.operations.request.label',
          input: [
            {
              name: 'path',
              type: 'text',
              labelKey: 'connectors:http.operations.request.path',
              required: true,
            },
            { name: 'flag', type: 'boolean', labelKey: 'connectors:http.operations.request.path' },
          ],
          output: 'declared',
        },
        { key: 'send', labelKey: 'connectors:http.name', input: [], output: [] },
      ],
    },
  ],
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
const invalid = (...issues: [string, string][]) =>
  failure('VALIDATION', {
    issues: issues.map(([path, code]) => ({ path, code, message: 'server words' })),
  });

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const words = en.imports;
const editor = words.editor;

let host: HTMLElement;
let root: Root;

async function settle(n = 8) {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function mount() {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const page = await import('../src/views/settings/imports');
  const { queryClient, meQuery } = await import('../src/api');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  queryClient.clear();
  queryClient.setQueryData(meQuery().queryKey, fake.me as never);
  await act(async () =>
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(page.ImportsPage),
        ),
      ),
    ),
  );
  await settle();
}

beforeEach(() => {
  fake.me = meOf();
  fake.items = [schedule()];
  fake.config = config();
  fake.types = types();
  fake.connections = [
    { id: SHOP, name: 'Shop system', connector: 'http' },
    { id: OTHER, name: 'Second shop', connector: 'http' },
  ];
  fake.preview = {
    columns: [{ fieldId: NAME }, { fieldId: PRICE, part: 'currency' }],
    rows: [['Ada', 'SEK']],
    truncated: false,
  };
  fake.refusals = {};
  fake.calls = [];
  fake.holds = [];
  fake.saves = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = '';
});

const made = (name: string) =>
  fake.calls.filter((c) => c.name === name).map((c) => c.input as Record<string, unknown>);
const drawer = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const text = () => drawer()?.textContent ?? '';

function button(name: string, within: ParentNode | null = drawer()): HTMLButtonElement {
  const found = [...(within?.querySelectorAll('button') ?? [])].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}
/** The control of a label, the first whose text is exactly this. */
function control(label: string, nth = 0): HTMLInputElement & HTMLSelectElement {
  const labels = [...(drawer()?.querySelectorAll('label') ?? [])].filter(
    (l) => l.textContent?.replace(' *', '') === label,
  );
  const found = document.getElementById(labels[nth]?.htmlFor ?? '');
  if (!found) throw new Error(`no control "${label}"`);
  return found as HTMLInputElement & HTMLSelectElement;
}
async function type(label: string, value: string) {
  const element = control(label);
  const proto =
    element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  if (element.tagName === 'SELECT') {
    expect([...element.options].map((o) => o.value)).toContain(value);
  }
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(element, value);
    element.dispatchEvent(
      new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
    );
  });
  await settle(2);
}
const entry = (label: string, n: number) => label.replace('{{n}}', String(n));
const from = (n: number) => entry(editor.from, n);
const into = (n: number) => entry(editor.field, n);
const options = (label: string) => [...control(label).options].map((o) => o.textContent);

const add = () => click(button(editor.add, host));
const save = () => click(button(en.common.save));
const preview = () => click(button(editor.preview));
async function edit(name = 'Customers from the shop') {
  await click(button(name, host));
  await click(button(`${words.edit}: ${name}`, host));
}

/** A new import with everything that must be filled, and nothing else. */
async function fill(opener = button(editor.add, host)) {
  await click(opener);
  await type(editor.name, 'New one');
  await type(editor.connection, SHOP);
  await type(editor.operation, 'list');
  await type(en.connectors.http.operations.request.path, '/c');
  await type(editor.type, TYPE);
  await type(from(1), '/name');
  await type(into(1), NAME);
}

// Strict: a member of the form's own would be refused.
const createSchema = importScheduleDefinitionSchema.extend({
  id: importScheduleDefinitionSchema.shape.name,
});
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

describe('opening', () => {
  it('opens from the head and from "Edit" and gives the focus back to each', async () => {
    await mount();
    const opener = button(editor.add, host);
    await add();
    expect(text()).toContain(editor.addTitle);
    await click(button(en.common.cancel));
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(opener);

    await edit();
    expect(text()).toContain('Edit Customers from the shop');
    await click(button(en.common.cancel));
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      `${words.edit}: Customers from the shop`,
    );
  });

  it('opens from the empty state and gives the focus back', async () => {
    fake.items = [];
    await mount();
    const both = [...host.querySelectorAll('button')].filter((b) => b.textContent === editor.add);
    expect(both).toHaveLength(2);
    const inEmpty = both[1] as HTMLButtonElement;
    await click(inEmpty);
    await click(button(en.common.cancel));
    expect(document.activeElement).toBe(inEmpty);
  });

  it('leaves the focus on what was done when the empty state goes with its button', async () => {
    fake.items = [];
    await mount();
    const [, inEmpty] = [...host.querySelectorAll('button')].filter(
      (b) => b.textContent === editor.add,
    );
    await fill(inEmpty);
    await save();
    expect(inEmpty?.isConnected).toBe(false);
    expect(document.activeElement?.textContent).toBe('New one was added.');
  });

  it('says why nothing can be set up without connections, with no Save', async () => {
    fake.me = meOf({ features: ['imports.scheduled', 'records.csv'] });
    fake.items = [];
    await mount();
    await add();
    expect(text()).toContain(editor.noConnectors);
    expect(() => button(en.common.save)).toThrow();
    expect(made('connections.types')).toEqual([]);
  });

  it('shows an error with "Try again" when the connections cannot be read', async () => {
    fake.refusals['connections.types'] = new Error('server words');
    await mount();
    await add();
    expect(text()).toContain(editor.loadFailed);
    expect(text()).not.toContain('server words');
    await click(button(en.common.tryAgain));
    expect(control(editor.connection).options.length).toBe(3);
  });
});

describe('what is sent', () => {
  it('sends a new import with only what was filled, and the browser zone', async () => {
    await mount();
    await fill();
    await save();
    const [sent] = made('importSchedules.create');
    expect(createSchema.parse(sent)).toEqual(sent);
    expect(sent).toEqual({
      id: expect.any(String),
      name: 'New one',
      connectionId: SHOP,
      operation: 'list',
      input: { path: '/c' },
      rows: { format: 'json', pointer: '' },
      mapping: [{ from: '/name', fieldId: NAME }],
      typeId: TYPE,
      schedule: { every: 'day', hour: 6, minute: 0, timeZone: ZONE },
    });
    expect(drawer()).toBeNull();
    expect(host.textContent).toContain('New one was added.');
    expect(host.querySelectorAll('[data-slot="schedule"]')).toHaveLength(2);
  });

  it.each([
    ['hour', { every: 'hour', minute: 5 }],
    ['week', { every: 'week', hour: 8, minute: 15, weekday: 5 }],
    ['month', { every: 'month', hour: 8, minute: 15, monthDay: 28 }],
  ])('sends the parts of a schedule of every %s, as CSV', async (every, expected) => {
    await mount();
    await fill();
    await type(editor.format, 'csv');
    await type(from(1), 'Name');
    await type(editor.every, every);
    if (every === 'hour') await type(editor.minute, '5');
    else await type(editor.time, '08:15');
    if (every === 'week') await type(editor.weekday, '5');
    if (every === 'month') await type(editor.monthDay, '28');
    await type(editor.timeZone, 'Europe/Stockholm');
    expect(drawer()?.querySelector('[data-slot="schedule-words"]')?.textContent).toContain(
      'Europe/Stockholm',
    );
    await save();
    const [sent] = made('importSchedules.create');
    expect(createSchema.parse(sent)).toEqual(sent);
    expect(sent?.rows).toEqual({ format: 'csv' });
    expect(sent?.schedule).toEqual({ ...expected, timeZone: 'Europe/Stockholm' });
  });

  it('sends an amount with its currency and the match field', async () => {
    await mount();
    await fill();
    await click(button(editor.addRow));
    expect(document.activeElement).toBe(control(from(2)));
    await type(from(2), '/price');
    await type(into(2), PRICE);
    expect(text()).toContain(editor.amountHint);
    await click(button(editor.addRow));
    await type(from(3), '/cur');
    await type(into(3), `${PRICE}:currency`);
    await click(button(editor.addRow));
    await type(into(4), CODE);
    await type(editor.match, CODE);
    await save();
    const [sent] = made('importSchedules.create');
    expect(createSchema.parse(sent)).toEqual(sent);
    expect(sent?.mapping).toEqual([
      { from: '/name', fieldId: NAME },
      { from: '/price', fieldId: PRICE },
      { from: '/cur', fieldId: PRICE, part: 'currency' },
      { from: '', fieldId: CODE },
    ]);
    expect(sent?.matchFieldId).toBe(CODE);
  });

  it('writes nothing when an existing import is saved untouched', async () => {
    fake.items = [schedule({ input: { path: '/customers' } })];
    await mount();
    await edit();
    expect(control(editor.time).value).toBe('07:30');
    expect(control(editor.weekday).value).toBe('3');
    expect(control(editor.match).value).toBe(CODE);
    await save();
    expect(made('importSchedules.update')).toEqual([]);
    expect(drawer()).toBeNull();
    expect(host.textContent).toContain('Nothing was changed in Customers from the shop.');
  });

  it.each([
    [{ every: 'hour', minute: 9, timeZone: 'UTC' }, { format: 'csv' }],
    [
      { every: 'day', hour: 0, minute: 0, timeZone: 'UTC' },
      { format: 'json', pointer: '' },
    ],
    [{ every: 'month', hour: 23, minute: 59, monthDay: 2, timeZone: 'UTC' }, { format: 'csv' }],
  ])('changes only the name of a stored import of %j', async (when, rows) => {
    const stored = withCode({ schedule: when, rows, input: { path: '/x', extra: 1 } });
    fake.items = [stored];
    await mount();
    await edit();
    await type(editor.name, 'Renamed');
    await save();
    const [sent] = made('importSchedules.update');
    const { version, status, ownerUserId, nextAt, lastFiredAt, lastCode, runs, ...rest } = stored;
    expect(sent).toEqual({ ...rest, name: 'Renamed', expectedVersion: 4 });
    expect(host.textContent).toContain('Renamed was saved.');
  });

  it('keeps the inputs between two connections of one connector', async () => {
    await mount();
    await edit();
    await type(editor.connection, OTHER);
    await save();
    expect(made('importSchedules.update')[0]).toMatchObject({
      connectionId: OTHER,
      operation: 'list',
      input: { path: '/customers' },
    });
  });

  it('keeps the stored inputs when another connection replaces one that is gone', async () => {
    fake.connections = [{ id: OTHER, name: 'Second shop', connector: 'http' }];
    fake.items = [schedule({ input: { path: '/customers', extra: 1 } })];
    await mount();
    await edit();
    expect(control(editor.connection).selectedOptions[0]?.textContent).toBe(editor.connectionGone);
    await type(editor.connection, OTHER);
    expect(control(en.connectors.http.operations.request.path).value).toBe('/customers');
    await save();
    expect(made('importSchedules.update')[0]).toMatchObject({
      connectionId: OTHER,
      operation: 'list',
      input: { path: '/customers' },
    });
  });

  it('writes nothing after the connection was changed and changed back', async () => {
    fake.items = [withCode()];
    await mount();
    await edit();
    await type(editor.connection, OTHER);
    await type(editor.connection, SHOP);
    await save();
    expect(made('importSchedules.update')).toEqual([]);
    expect(host.textContent).toContain('Nothing was changed in Customers from the shop.');
  });

  it('offers only declared operations, creatable types and fields an import can fill', async () => {
    await mount();
    await add();
    await type(editor.connection, SHOP);
    expect(control(editor.operation).options).toHaveLength(2);
    expect(options(editor.type)).toEqual([editor.choose, 'Customer', 'Order']);
    await type(editor.type, TYPE);
    expect(options(into(1))).toEqual([
      editor.choose,
      'Full name',
      'Price (amount)',
      'Price (currency)',
      'Code',
      'Note',
    ]);
  });

  it('asks before another type empties the mapping', async () => {
    await mount();
    await edit();
    await type(editor.type, TYPE2);
    expect(dialog()?.textContent).toContain(editor.changeType.title);
    await click(button(en.common.cancel, dialog()));
    expect(control(editor.type).value).toBe(TYPE);
    expect(control(from(1)).value).toBe('/name');
    await type(editor.type, TYPE2);
    await click(button(editor.changeType.confirm, dialog()));
    expect(control(editor.type).value).toBe(TYPE2);
    expect(control(from(1)).value).toBe('');
    expect(() => control(from(2))).toThrow();
  });
});

describe('the match field', () => {
  it('is offered only when a mapped field is indexed and comparable', async () => {
    await mount();
    await fill();
    expect(options(editor.match)).toEqual([editor.everyRowCreates]);
    expect(text()).toContain(editor.noMatch);
    // Indexed, but no amount or long text can be compared.
    await type(into(1), NOTE);
    expect(text()).toContain(editor.noMatch);
    await type(into(1), PRICE);
    expect(text()).toContain(editor.noMatch);
    await type(into(1), CODE);
    expect(options(editor.match)).toEqual([
      editor.everyRowCreates,
      'Update the record with the same Code',
    ]);
    expect(text()).toContain(editor.matchHint);
    await type(editor.match, CODE);
    await type(into(1), NAME);
    expect(control(editor.match).value).toBe('');
  });
});

describe('the types of fields', () => {
  const every = FIELD_TYPE_KEYS.map((type) => field(type, type, { type, indexed: true }) as Field);

  it('fills every type but a file, a company among them, as the server does', () => {
    expect(every.filter((f) => !fillable(f)).map((f) => f.type)).toEqual(['attachment']);
    expect(every.map((f) => f.type)).toContain('legalEntity');
  });

  it('matches by every type the server finds a list of values by', () => {
    const type = { access: access(), fields: every } as unknown as RecordType;
    const rows = every.map((f) => rowOf(f.id, '', f.id));
    const found = matchChoices(type, rows).map((f) => f.type);
    expect(found).toEqual(
      FIELD_TYPE_KEYS.filter((t) => t !== 'attachment' && FIELD_TYPES[t].ops.includes('in')),
    );
    expect(found).toContain('legalEntity');
  });
});

describe('refusals', () => {
  const places: [string, string, () => HTMLElement, string][] = [
    ['connectionId', 'unknown_connection', () => control(editor.connection), 'unknown_connection'],
    ['connectionId', 'connection_disabled', () => control(editor.connection), ''],
    ['connectionId', 'connector_off', () => control(editor.connection), ''],
    ['operation', 'operation_not_allowed', () => control(editor.operation), ''],
    ['input.path', 'pattern', () => control(en.connectors.http.operations.request.path), ''],
    ['rows', 'pointer_invalid', () => control(editor.pointer), ''],
    ['mapping.0.from', 'pointer_invalid', () => control(from(1)), ''],
    ['mapping.0.fieldId', 'unknown_field', () => control(into(1)), ''],
    ['mapping.0.fieldId', 'duplicate_field', () => control(into(1)), ''],
    ['mapping.0.fieldId', 'field_unsupported', () => control(into(1)), ''],
    ['mapping.0.fieldId', 'field_computed', () => control(into(1)), ''],
    ['mapping.0.fieldId', 'field_readonly', () => control(into(1)), ''],
    ['mapping.0.part', 'part_mismatch', () => control(into(1)), ''],
    ['typeId', 'unknown_type', () => control(editor.type), ''],
    ['typeId', 'forbidden', () => control(editor.type), ''],
    ['matchFieldId', 'match_unusable', () => control(editor.match), ''],
    ['matchFieldId', 'match_not_indexed', () => control(editor.match), ''],
    ['schedule', 'invalid_schedule', () => control(editor.every), ''],
  ];
  const said = (code: string): string =>
    words.errors.yours[code] ??
    words.reason[code]?.text ??
    en.datasources.reason[code] ??
    en.datasources.editor.input.issue[code];

  it.each(places)('puts %s %s at its field with the focus', async (path, code, at) => {
    await mount();
    await fill();
    fake.refusals['importSchedules.create'] = invalid([path, code]);
    await save();
    const target = at();
    expect(document.activeElement).toBe(target);
    expect(target.getAttribute('aria-invalid')).toBe('true');
    expect(said(code)).toBeTruthy();
    expect(text()).toContain(said(code));
    expect(text()).not.toContain('server words');
    expect(control(editor.name).value).toBe('New one');
  });

  it('focuses the first of two fields with an issue', async () => {
    await mount();
    await fill();
    fake.refusals['importSchedules.create'] = invalid(
      ['matchFieldId', 'match_unusable'],
      ['operation', 'operation_not_allowed'],
    );
    await save();
    expect(document.activeElement).toBe(control(editor.operation));
  });

  it('puts an issue at the entry that was sent, when one before it is removed meanwhile', async () => {
    await mount();
    await fill();
    await click(button(editor.addRow));
    await type(from(2), 'bad');
    await type(into(2), CODE);
    let release = () => {};
    fake.saves = [new Promise<void>((r) => (release = r))];
    fake.refusals['importSchedules.create'] = invalid(['mapping.1.from', 'pointer_invalid']);
    await save();
    await click(button(entry(editor.removeRow, 1)));
    await act(async () => release());
    await settle();
    expect(control(from(1)).value).toBe('bad');
    expect(control(from(1)).getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(control(from(1)));
  });

  it('drops the refusal of an input with its connection, and keeps the others', async () => {
    await mount();
    await fill();
    fake.refusals['importSchedules.create'] = invalid(
      ['name', 'something'],
      ['input.path', 'pattern'],
      ['mapping.0.from', 'pointer_invalid'],
    );
    await save();
    const path = () => control(en.connectors.http.operations.request.path);
    expect(path().getAttribute('aria-invalid')).toBe('true');
    await type(editor.connection, OTHER);
    expect(path().getAttribute('aria-invalid')).toBeNull();
    await type(editor.type, TYPE2);
    await click(button(editor.changeType.confirm, dialog()));
    expect(control(from(1)).getAttribute('aria-invalid')).toBeNull();
    expect(control(editor.name).getAttribute('aria-invalid')).toBe('true');
  });

  it('asks for what is missing without a call', async () => {
    await mount();
    await add();
    await save();
    expect(made('importSchedules.create')).toEqual([]);
    expect(document.activeElement).toBe(control(editor.name));
    expect(control(editor.connection).getAttribute('aria-invalid')).toBe('true');
    expect(control(editor.type).getAttribute('aria-invalid')).toBe('true');
    expect(control(into(1)).getAttribute('aria-invalid')).toBe('true');
  });

  it('refuses a minute that is none', async () => {
    await mount();
    await fill();
    await type(editor.every, 'hour');
    await type(editor.minute, '75');
    await save();
    expect(made('importSchedules.create')).toEqual([]);
    expect(text()).toContain(words.reason.invalid_schedule.text);
  });

  it.each([
    [invalid(['id', 'limit_reached']), () => editor.limit],
    [invalid(['feature', 'feature_off']), () => editor.featureOff],
    [failure('CONFLICT', { reason: 'connection' }), () => editor.connectionChanged],
    [failure('TENANT_READ_ONLY'), () => en.billing.readOnly.refused],
    [failure('SOMETHING'), () => words.errors.general],
  ])('says a refusal that has no field (%#)', async (error, expected) => {
    await mount();
    await fill();
    fake.refusals['importSchedules.create'] = error;
    await save();
    expect(text()).toContain(expected());
    expect(text()).not.toContain('server words');
    expect(control(from(1)).value).toBe('/name');
  });

  it('reads again after a newer version, keeps what was typed and sends the new one', async () => {
    fake.items = [withCode()];
    await mount();
    await edit();
    await type(editor.name, 'Mine');
    fake.items = [
      withCode({
        version: 9,
        name: 'Theirs',
        rows: { format: 'csv' },
      }),
    ];
    fake.refusals['importSchedules.update'] = failure('CONFLICT', { reason: 'version' });
    await save();
    expect(text()).toContain(editor.changed);
    expect(control(editor.name).value).toBe('Mine');
    expect(drawer()?.querySelector('[data-stored="name"]')?.textContent).toBe('Stored now: Theirs');
    // Of what was not typed nothing is said.
    expect(drawer()?.querySelectorAll('[data-stored]')).toHaveLength(1);
    // What was not typed takes the stored value.
    expect(control(editor.format).value).toBe('csv');
    await save();
    expect(made('importSchedules.update')[1]).toMatchObject({
      name: 'Mine',
      rows: { format: 'csv' },
      expectedVersion: 9,
    });
  });

  it('says what is stored of each part that was typed and changed by another', async () => {
    await mount();
    await edit();
    await type(editor.connection, OTHER);
    await type(from(1), '/mine');
    await type(editor.time, '09:00');
    fake.items = [
      schedule({
        version: 9,
        input: { path: '/theirs' },
        mapping: [{ from: '/theirs', fieldId: NAME }],
        matchFieldId: undefined,
        schedule: { every: 'day', minute: 0, hour: 5, timeZone: 'UTC' },
      }),
    ];
    fake.refusals['importSchedules.update'] = failure('CONFLICT', { reason: 'version' });
    await save();
    const stored = (part: string) =>
      drawer()?.querySelector(`[data-stored="${part}"]`)?.textContent;
    expect(stored('source')).toContain('Shop system, Send a request, {"path":"/theirs"}');
    expect(stored('target')).toContain('Customer: /theirs → Full name');
    expect(stored('when')).toContain('Every day at 05:00, UTC');
  });

  it('sends the same id after a lost answer and reads the list at "id_taken"', async () => {
    await mount();
    await fill();
    fake.refusals['importSchedules.create'] = failure('NETWORK');
    await save();
    const [first] = made('importSchedules.create');
    // The first call had in fact arrived.
    fake.items = [...fake.items, { ...stateOf(), ...first }];
    fake.refusals['importSchedules.create'] = failure('CONFLICT', { reason: 'id_taken' });
    await save();
    expect(made('importSchedules.create')[1]?.id).toBe(first?.id);
    expect(drawer()).toBeNull();
    expect(host.textContent).toContain('New one was added.');
  });

  it('goes on as an edit when more was typed after the lost answer', async () => {
    await mount();
    await fill();
    fake.refusals['importSchedules.create'] = failure('NETWORK');
    await save();
    const [first] = made('importSchedules.create');
    fake.items = [...fake.items, { ...stateOf(), ...first }];
    await type(editor.name, 'Later');
    fake.refusals['importSchedules.create'] = failure('CONFLICT', { reason: 'id_taken' });
    await save();
    expect(text()).toContain(editor.savedEarlier);
    await save();
    expect(made('importSchedules.update')[0]).toMatchObject({
      id: first?.id,
      name: 'Later',
      expectedVersion: 1,
    });
  });

  it("says that saving another's schedule makes you the owner", async () => {
    fake.items = [withCode({ ownerUserId: 'u2' })];
    await mount();
    await edit();
    expect(text()).toContain(editor.becomeOwner);
  });

  it('says nothing of ownership for an own schedule', async () => {
    await mount();
    await edit();
    expect(text()).not.toContain(editor.becomeOwner);
  });

  it('keeps what cannot be seen and offers no Save', async () => {
    fake.items = [
      withCode({
        mapping: [{ from: '/secret', fieldId: id('99') }],
        matchFieldId: id('99'),
      }),
    ];
    await mount();
    await edit();
    expect(text()).toContain(editor.unseen);
    expect(() => button(en.common.save)).toThrow();
    expect(control(from(1)).value).toBe('/secret');
    expect(control(into(1)).selectedOptions[0]?.textContent).toBe(words.unseenField);
    expect(text()).not.toContain(id('99'));
  });
});

describe('the preview', () => {
  const old = () => drawer()?.querySelector('[data-slot="preview-old"]');
  const cells = () => [...(drawer()?.querySelectorAll('td') ?? [])].map((c) => c.textContent);
  const heads = () => [...(drawer()?.querySelectorAll('th') ?? [])].map((c) => c.textContent);

  it('makes one call for one click and shows the rows under the field names', async () => {
    await mount();
    await fill();
    expect(text()).toContain(editor.previewHint);
    let release = () => {};
    fake.holds = [new Promise<void>((r) => (release = r))];
    await preview();
    await preview();
    expect(made('importSchedules.preview')).toHaveLength(1);
    const [sent] = made('importSchedules.preview');
    expect(importDefinitionSchema.parse(sent)).toEqual(sent);
    expect(sent).not.toHaveProperty('name');
    await act(async () => release());
    await settle();
    expect(heads()).toEqual(['Full name', 'Price (currency)']);
    expect(cells()).toEqual(['Ada', 'SEK']);
    expect(old()).toBeNull();
    // The rows scroll in a box of their own, which the keyboard must reach.
    const box = drawer()?.querySelector('table')?.closest<HTMLElement>('[tabindex="0"]');
    expect(box?.getAttribute('aria-label')).toBe(editor.previewLabel);
    await type(from(1), '/other');
    expect(old()?.textContent).toBe(editor.previewOld);
    expect(made('importSchedules.create')).toEqual([]);
  });

  it('drops an answer for an older form', async () => {
    await mount();
    await fill();
    let release = () => {};
    fake.holds = [new Promise<void>((r) => (release = r))];
    await preview();
    await type(from(1), '/newer');
    await act(async () => release());
    await settle();
    expect(cells()).toEqual([]);
    expect(old()).toBeNull();
  });

  it.each([
    [invalid(['rows', 'upstream_status']), () => [en.datasources.reason.upstream_status]],
    [invalid(['rows', 'timeout']), () => [en.datasources.reason.timeout]],
    [failure('QUOTA_EXCEEDED'), () => [en.limits.quota.datasources.calls_month]],
    [failure('QUOTA_EXCEEDED', { key: 'datasources.calls_month' }), () => ["This month's calls"]],
    [invalid(['feature', 'feature_off']), () => [editor.featureOff]],
    [failure('SOMETHING'), () => [words.errors.general]],
  ])('says in words why there are no rows (%#)', async (error, expected) => {
    // The quota's key comes with the refusal.
    if ((error as { code: string }).code === 'QUOTA_EXCEEDED') {
      Object.assign(error, { data: { key: 'datasources.calls_month' } });
    }
    await mount();
    await fill();
    fake.refusals['importSchedules.preview'] = error;
    await preview();
    const alert = drawer()?.querySelector('[data-slot="import-preview"]');
    for (const line of expected()) expect(alert?.textContent).toContain(line);
    expect(drawer()?.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(text()).not.toContain('server words');
  });

  it('puts an issue of the definition at its field, with no rows', async () => {
    await mount();
    await fill();
    fake.refusals['importSchedules.preview'] = invalid(['mapping.0.fieldId', 'duplicate_field']);
    await preview();
    expect(document.activeElement).toBe(control(into(1)));
    expect(cells()).toEqual([]);
  });
});
