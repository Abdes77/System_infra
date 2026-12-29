// The calls of a block with `convertMoney` through the real provider: one `money.context` with
// the setting and the feature, and after a conversion refused as out of range exactly one more
// totals call, without `convert`.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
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
const PRICE = id(2);
const allow = { allow: true };
const ITEM = {
  id: TYPE,
  key: 'x_item',
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  storage: 'json',
  labelFieldId: PRICE,
  fields: [
    {
      id: PRICE,
      key: 'x_price',
      typeId: TYPE,
      type: 'money',
      name: { en: 'Price' },
      order: 1,
      readonly: false,
    } as ResolvedField,
  ],
  access: { read: allow, create: allow, update: allow, delete: allow },
} as ResolvedRecordType;

const refused = (code: string) =>
  Object.assign(new Error('server text'), {
    code: 'BAD_REQUEST',
    data: { issues: [{ path: 'convert', code }] },
  });

async function open(features: string[], convertMoney: boolean, refuse?: string) {
  const fake = fakeApi([]);
  fake.me.mockResolvedValue({ ...meOf(), features });
  const context = vi.fn(async () => ({
    entities: [],
    defaultEntityId: 'e1',
    baseCurrency: 'SEK',
    currencies: ['SEK'],
  }));
  const totals = vi.fn(async (input: { convert?: object }) => {
    if (input.convert && refuse) throw Object.assign(refused(refuse), { code: 'VALIDATION' });
    return {
      groups: [{ key: null, values: [[{ currency: 'EUR', amount: 100 }]] }],
      truncated: false,
    };
  });
  const api = {
    ...fake.api,
    records: { ...fake.api.records, totals },
    money: { context },
  } as unknown as RuntimeApi;
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const figure = page(
    'sum',
    'Sum',
    node('figure', { typeId: TYPE, measure: { fn: 'sum', field: PRICE }, convertMoney }),
  );
  const mounted = await mountApp(
    { ...config([figure], [nav('n', 'sum', 'sum')]), recordTypes: [ITEM] },
    '/p/sum',
    { api, registry },
  );
  app = mounted;
  await vi.waitFor(
    () =>
      expect(mounted.host.querySelector('[data-slot=figure-block]')?.textContent).toMatch(
        /1\.00|could not be loaded/,
      ),
    5000,
  );
  await settle();
  return {
    host: mounted.host,
    contexts: () => context.mock.calls.length,
    sent: () => totals.mock.calls.map(([input]) => 'convert' in input),
  };
}

describe('a figure with convertMoney', () => {
  it('asks one money.context and one total with convert', async () => {
    const p = await open(['core', 'money.currencies'], true);
    expect(p.contexts()).toBe(1);
    expect(p.sent()).toEqual([true]);
  });

  it.each([
    ['without the setting', ['core', 'money.currencies'], false],
    ['without the feature', ['core'], true],
  ])('%s asks nothing about money', async (_, features, on) => {
    const p = await open(features, on);
    expect(p.contexts()).toBe(0);
    expect(p.sent()).toEqual([false]);
  });

  it('refused as out of range: two totals calls in all', async () => {
    const p = await open(['core', 'money.currencies'], true, 'out_of_range');
    expect(p.sent()).toEqual([true, false]);
    expect(p.host.querySelector('[data-slot=convert-refused]')).not.toBeNull();
    expect(p.host.textContent).not.toContain('server text');
  });

  it('any other refusal is the error of the block after one call', async () => {
    const p = await open(['core', 'money.currencies'], true, 'not_available');
    expect(p.sent()).toEqual([true]);
    expect(p.host.querySelector('[role=alert]')).not.toBeNull();
  });
});
