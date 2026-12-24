// No cost without use (autobuild/SPEC.md QU06.6): real pages with the standard blocks, the real
// provider and a fake API whose `money.context` and `money.rates.table` calls are counted, on a
// page without a money value and then on one that has them.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../../src/index.ts';
import { fakeApi, meOf } from '../data/helpers.tsx';
import { config, type MountedApp, mountApp, nav, node, page, settle } from '../render/helpers.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
});

const id = (n: number) => `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const TITLE = id(2);
const STATUS = id(3);
const MONEY = Array.from({ length: 10 }, (_, i) => id(100 + i));
const RECORD = id(900);

const fieldOf = (fieldId: string, type: ResolvedField['type'], order: number) =>
  ({
    id: fieldId,
    key: `x_f${order}`,
    typeId: TYPE,
    type,
    name: { en: `Field ${order}` },
    order,
    readonly: false,
  }) as ResolvedField;
const allow = { allow: true };
const ITEM = {
  id: TYPE,
  key: 'x_item',
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  storage: 'json',
  labelFieldId: TITLE,
  fields: [
    fieldOf(TITLE, 'text', 1),
    { ...fieldOf(STATUS, 'choice', 20), options: [{ id: 'open', label: { en: 'Open' } }] },
    ...MONEY.map((m, i) => fieldOf(m, 'money', i + 2)),
  ],
  access: { read: allow, create: allow, update: allow, delete: allow },
} as ResolvedRecordType;
const ROW = {
  id: RECORD,
  typeId: TYPE,
  ownerId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: id(901),
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: id(901),
  version: 1,
  values: {
    [TITLE]: 'One',
    [STATUS]: 'open',
    ...Object.fromEntries(MONEY.map((m, i) => [m, { amount: (i + 1) * 100, currency: 'EUR' }])),
  },
} as RecordRow;

const record = { typeId: TYPE, recordId: { value: RECORD } };
const PAGES = [
  page('plain', 'Plain', node('detail', { ...record, sections: [{ fields: [TITLE] }] })),
  page('values', 'Values', node('detail', { ...record, sections: [{ fields: MONEY }] })),
  page(
    'input',
    'Input',
    node('form', { typeId: TYPE, mode: 'create', sections: [{ fields: [MONEY[0]] }] }),
  ),
  page(
    'list',
    'List',
    node('list', { typeId: TYPE, columns: [{ field: TITLE }, { field: MONEY[0] }] }),
  ),
  page(
    'board',
    'Board',
    node('board', {
      typeId: TYPE,
      columnFieldId: STATUS,
      titleFieldId: MONEY[0],
      cardFieldIds: [MONEY[1]],
    }),
  ),
];

/** The app on the page without a money value, for a workspace with these features. */
async function open(features: string[]) {
  const fake = fakeApi([ROW]);
  fake.me.mockResolvedValue({ ...meOf(), features });
  const context = vi.fn(async () => ({
    entities: [],
    defaultEntityId: 'e1',
    baseCurrency: 'SEK',
    currencies: ['SEK', 'EUR'],
  }));
  const table = vi.fn(async () => ({
    base: 'SEK',
    day: '2026-12-24',
    rateType: 'spot',
    rates: { EUR: { rate: '11.25', day: '2026-12-23', source: 'ecb', stale: false } },
    missing: [],
  }));
  const api = { ...fake.api, money: { context, rates: { table } } } as unknown as RuntimeApi;
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const mounted = await mountApp(
    {
      ...config(
        PAGES,
        PAGES.map((p) => nav(`n-${p.id}`, p.id, p.id)),
      ),
      recordTypes: [ITEM],
    },
    '/p/plain',
    { api, registry },
  );
  app = mounted;
  const host = mounted.host;
  const shown = async (selector: string, count = 1) => {
    await vi.waitFor(() => expect(host.querySelectorAll(selector)).toHaveLength(count), 5000);
    await settle();
  };
  await shown('[data-slot=detail-block]');
  return {
    host,
    shown,
    go: (to: string) => mounted.go(`/p/${to}`),
    /** The calls so far: `money.context` and `money.rates.table`. */
    contexts: () => context.mock.calls.length,
    tables: () => table.mock.calls.length,
  };
}

const VALUE = '[data-slot=field-value][data-type=money]';

describe('the calls of money.context and rates.table', () => {
  it('a page without a money value: none; then ten values: one of each', async () => {
    const p = await open(['core', 'money.currencies']);
    expect(p.host.textContent).toContain('One');
    expect(p.contexts()).toBe(0);
    expect(p.tables()).toBe(0);
    await p.go('values');
    await p.shown(VALUE, 10);
    await p.shown('[data-slot=money-converted]', 10);
    expect(p.host.textContent).toContain('≈ 11.25 SEK');
    expect(p.contexts()).toBe(1);
    expect(p.tables()).toBe(1);
  });

  it('money values in a workspace without money.currencies: none', async () => {
    const p = await open(['core']);
    await p.go('values');
    await p.shown(VALUE, 10);
    expect(p.host.querySelector('[data-slot=money-converted]')).toBeNull();
    expect(p.contexts()).toBe(0);
    expect(p.tables()).toBe(0);
  });

  it.each([[['core']], [['core', 'money.currencies']]])(
    'the money input alone with the features %j: one money.context, no rates',
    async (features) => {
      const p = await open(features);
      expect(p.contexts()).toBe(0);
      await p.go('input');
      await p.shown('[data-slot=money-currency]');
      expect(p.contexts()).toBe(1);
      expect(p.tables()).toBe(0);
    },
  );

  it.each([
    ['list', 1],
    ['board', 2],
  ])('money values in the cells of a %s: none, also with money.currencies', async (name, count) => {
    const p = await open(['core', 'money.currencies']);
    await p.go(name);
    await p.shown(VALUE, count);
    expect(p.host.querySelector('[data-slot=money-converted]')).toBeNull();
    expect(p.contexts()).toBe(0);
    expect(p.tables()).toBe(0);
  });

  it('values and then an input of the same visit ask money.context only once', async () => {
    const p = await open(['core', 'money.currencies']);
    await p.go('values');
    await p.shown('[data-slot=money-converted]', 10);
    await p.go('input');
    await p.shown('[data-slot=money-currency]');
    expect(p.contexts()).toBe(1);
    expect(p.tables()).toBe(1);
  });
});
