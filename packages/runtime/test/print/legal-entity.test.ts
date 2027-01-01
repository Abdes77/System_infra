// @vitest-environment node
// The browser print's company names (step T14FS03): `money.context` is asked once, and only when a
// `legalEntity` value was loaded, in a record or in a row of a list; without `money` or with a
// failing call the print goes on with the ids.
import { createRegistry, type PrintContext, registerStandardBlocks } from '@erp/blocks';
import type { BlockNode, ResolvedPage, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { printValue } from '../../../blocks/src/fields/printValue.ts';
import {
  TITLE as CAL_TITLE,
  itemType as calendarItemType,
  record as calendarRecord,
  DUE,
  ITEM,
} from '../../../blocks/test/calendar/helpers.tsx';
import { itemType, row, TITLE, TYPE } from '../../../blocks/test/list/helpers.tsx';
import { loadPrintContext, type PrintEnv } from '../../src/print/printPage.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const registry = createRegistry();
registerStandardBlocks(registry);

const FIELD = '0190a2c4-0000-7000-8000-000000000019';
const ENTITY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const withEntity = (type: ResolvedRecordType): ResolvedRecordType => ({
  ...type,
  fields: [
    ...type.fields,
    {
      ...(type.fields[0] as ResolvedRecordType['fields'][number]),
      id: FIELD,
      key: 'x_company',
      type: 'legalEntity',
      name: { en: 'Company' },
      order: 90,
    },
  ],
});
const entityField = { id: FIELD, key: 'x_company', type: 'legalEntity' as const };

/** A page whose only block needs a list: the calendar. */
const calendar: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000e1',
  type: 'calendar',
  v: 1,
  settings: {
    label: { en: 'Plan' },
    sources: [{ typeId: ITEM, startFieldId: DUE, titleFieldId: CAL_TITLE }],
  },
};
const detail: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000e2',
  type: 'detail',
  v: 1,
  settings: {
    typeId: TYPE,
    recordId: { value: row(7).id },
    sections: [{ title: { en: 'Main' }, fields: [TITLE, FIELD] }],
  },
};

const task = (entity?: string) =>
  calendarRecord(ITEM, {
    [CAL_TITLE]: 'Ship it',
    [DUE]: '2030-02-12',
    ...(entity ? { [FIELD]: entity } : {}),
  });

const context = vi.fn(async () => ({
  entities: [{ id: ENTITY, name: 'Northwind BV' }],
}));

function env(root: BlockNode, rows: RecordRow[], money: unknown = { context }): PrintEnv {
  const api = {
    records: {
      list: vi.fn(async () => ({ rows })),
      get: vi.fn(async () => rows[0] ?? null),
      labels: vi.fn(async () => ({})),
    },
    ...(money ? { money } : {}),
  };
  return {
    page: { root } as unknown as ResolvedPage,
    title: 'Plan',
    registry,
    api: api as unknown as PrintEnv['api'],
    features: ['core', 'calendar.view'],
    scope: {
      user: { id: null },
      now: '2030-02-10T12:00:00.000Z',
      today: '2030-02-10',
      page: {},
      vars: {},
    },
    recordTypes: [withEntity(calendarItemType()), withEntity(itemType())],
    lang: 'en',
    t: (key) => (key === 'money:unknownEntity' ? 'Unknown company' : key),
  };
}

const printed = (ctx: PrintContext, id: string) => printValue(entityField, id, ctx);

describe('loadPrintContext: company names', () => {
  it('asks money.context once for values that are only in a list', async () => {
    context.mockClear();
    const ctx = await loadPrintContext(env(calendar, [task(ENTITY), task(OTHER), task(ENTITY)]));
    expect(context).toHaveBeenCalledTimes(1);
    expect(printed(ctx, ENTITY)).toBe('Northwind BV');
    expect(printed(ctx, ENTITY.toUpperCase())).toBe('Northwind BV');
    expect(printed(ctx, OTHER)).toBe('Unknown company');
  });

  it('prints the name in a detail block of a loaded record', async () => {
    context.mockClear();
    const record = { ...row(7), values: { ...row(7).values, [FIELD]: ENTITY } };
    const e = env(detail, [record]);
    const ctx = await loadPrintContext(e);
    expect(context).toHaveBeenCalledTimes(1);
    const block = registry.get('detail');
    const code = await block?.lazyPrint?.();
    const node = code?.print(
      { id: detail.id, settings: block?.settings.parse(detail.settings), slots: {} } as never,
      ctx,
    );
    expect(JSON.stringify(node)).toContain('Northwind BV');
    expect(JSON.stringify(node)).not.toContain(ENTITY);
  });

  it('asks nothing when no loaded value is a company', async () => {
    context.mockClear();
    const ctx = await loadPrintContext(env(calendar, [task()]));
    expect(context).not.toHaveBeenCalled();
    expect(ctx.entity).toBeUndefined();
  });

  it('leaves the lookup out, and never fails, without money or with a failing call', async () => {
    const failing = vi.fn(async () => {
      throw new Error('boom');
    });
    for (const money of [null, { context: failing }]) {
      const ctx = await loadPrintContext(env(calendar, [task(ENTITY)], money));
      expect(ctx.entity).toBeUndefined();
      expect(printed(ctx, ENTITY)).toBe(ENTITY);
    }
    expect(failing).toHaveBeenCalledTimes(1);
  });
});
