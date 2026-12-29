// @vitest-environment node
// T12DS03c (Q12.37; configuration.md §5.8): the PDF the browser makes needs `export` on the
// record. The answer of a type is `access.export`; absent, the type is as `read` made it (the
// server proved it on every row). A page's own record that is not printable rejects with
// `export_refused`; a list row or a related record that is not printable is left out.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { BlockNode, ResolvedPage, ResolvedRecordType } from '@erp/config';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  TITLE as CAL_TITLE,
  itemType as calendarItemType,
  record as calendarRecord,
  DUE,
  ITEM,
} from '../../../blocks/test/calendar/helpers.tsx';
import { itemType, QTY, row, TITLE, TYPE } from '../../../blocks/test/list/helpers.tsx';
import { loadPrintContext, makePagePdf, type PrintEnv } from '../../src/print/printPage.ts';
import { printNeeds } from '../../src/print/tree.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const registry = createRegistry();
registerStandardBlocks(registry);

const record = row(7);
const expr = (root: object) => ({ v: 1, root });
const big = expr({ op: 'gt', left: { field: QTY }, right: { value: 5 } });
const withExport = (exp: unknown): ResolvedRecordType => {
  const t = itemType();
  return { ...t, access: { ...t.access, export: exp } } as ResolvedRecordType;
};

const detail: BlockNode = {
  id: '0190a2c4-0000-7000-8000-0000000000d1',
  type: 'detail',
  v: 1,
  settings: {
    typeId: TYPE,
    recordId: { value: record.id },
    sections: [{ title: { en: 'Main' }, fields: [TITLE, QTY] }],
  },
};

const stub = (rows: unknown[] = [record]) => ({
  records: {
    list: vi.fn(async () => ({ rows })),
    get: vi.fn(
      async ({ id }: { id: string }) => rows.find((r) => (r as { id: string }).id === id) ?? null,
    ),
    labels: vi.fn(async () => ({})),
  },
});
const env = (type: ResolvedRecordType, api = stub(), root: BlockNode = detail): PrintEnv =>
  ({
    page: { root } as unknown as ResolvedPage,
    title: 'Item page',
    registry,
    api: api as unknown as PrintEnv['api'],
    features: ['core'],
    scope: { user: { id: null }, now: '2030-01-01T00:00:00.000Z', page: {}, vars: {} },
    recordTypes: [type],
    lang: 'en',
    t: (key) => key,
  }) as PrintEnv;

describe('the browser PDF and export', () => {
  it('prints as before when the type has no export answer', async () => {
    const blob = await makePagePdf(env(itemType()));
    expect(
      Buffer.from(await blob.arrayBuffer())
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
  }, 60_000);

  it('prints when export is allowed', async () => {
    const blob = await makePagePdf(env(withExport({ allow: true })));
    expect(blob.size).toBeGreaterThan(0);
  }, 60_000);

  it('rejects with export_refused when export is refused, and does not read the record', async () => {
    const api = stub();
    await expect(makePagePdf(env(withExport({ allow: false }), api))).rejects.toThrow(
      /export_refused/,
    );
    expect(api.records.get).not.toHaveBeenCalled();
  });

  it('evaluates a conditional export on the record: true prints, false rejects', async () => {
    // row(7) has quantity 7 (`row(n)` of the list helpers).
    const yes = withExport({ allow: true, when: big });
    await expect(loadPrintContext(env(yes))).resolves.toBeDefined();
    const no = withExport({
      allow: true,
      when: expr({ op: 'lt', left: { field: QTY }, right: { value: 5 } }),
    });
    await expect(makePagePdf(env(no))).rejects.toThrow(/export_refused/);
  });

  it('rejects an opaque export: the browser cannot decide it', async () => {
    await expect(makePagePdf(env(withExport({ allow: true, opaque: true })))).rejects.toThrow(
      /export_refused/,
    );
  });

  it('rejects a condition the evaluator refuses (fail closed)', async () => {
    const broken = withExport({
      allow: true,
      when: expr({ op: 'gt', left: { field: 'no-such-field' }, right: { value: 1 } }),
    });
    await expect(makePagePdf(env(broken))).rejects.toThrow(/export_refused/);
  });

  it('leaves out a list row whose condition is false', async () => {
    const mine = calendarRecord(ITEM, { [CAL_TITLE]: 'Ship it', [DUE]: '2030-02-12' });
    const other = calendarRecord(ITEM, { [CAL_TITLE]: 'Skip it', [DUE]: '2030-02-13' });
    const calendar: BlockNode = {
      id: '0190a2c4-0000-7000-8000-0000000000e1',
      type: 'calendar',
      v: 1,
      settings: {
        label: { en: 'Plan' },
        sources: [{ typeId: ITEM, startFieldId: DUE, titleFieldId: CAL_TITLE }],
      },
    };
    const shipIt = expr({ op: 'eq', left: { field: CAL_TITLE }, right: { value: 'Ship it' } });
    const calendarScope = {
      user: { id: null },
      now: '2030-02-10T12:00:00.000Z',
      today: '2030-02-10',
      page: {},
      vars: {},
    };
    const type = (exp: unknown) =>
      ({
        ...calendarItemType(),
        access: { ...calendarItemType().access, export: exp },
      }) as ResolvedRecordType;
    const ask = async (exp: unknown) => {
      const ctx = await loadPrintContext({
        ...env(type(exp), stub([mine, other]), calendar),
        features: ['core', 'calendar.view'],
        scope: {
          user: { id: null },
          now: '2030-02-10T12:00:00.000Z',
          today: '2030-02-10',
          page: {},
          vars: {},
        },
      } as PrintEnv);
      const [need] = printNeeds(calendar, {
        registry,
        features: ['core', 'calendar.view'],
        scope: calendarScope,
        recordTypes: [type(exp)],
      });
      const { source: _s, kind: _k, ...query } = need as typeof need & { typeId: string };
      return ctx.list?.(query);
    };
    expect(await ask({ allow: true, when: shipIt })).toEqual([mine]);
    expect(await ask({ allow: true })).toEqual([mine, other]);
    expect(await ask(undefined)).toEqual([mine, other]);
    expect(await ask({ allow: false })).toEqual([]);
    expect(await ask({ allow: true, opaque: true })).toEqual([]);
  });

  it('leaves out a related record of a refused type', async () => {
    // A related type that is refused: its labels are not asked for.
    const RELATED = '0190a2c4-0000-7000-8000-000000000016';
    const OTHER = '0190a2c4-0000-7000-8000-000000000002';
    const base = itemType();
    const owner = {
      ...base,
      fields: [
        ...base.fields,
        {
          ...(base.fields[0] as (typeof base.fields)[number]),
          id: RELATED,
          key: 'x_related',
          type: 'reference' as const,
          order: 90,
          targetTypeId: OTHER,
        },
      ],
    } as ResolvedRecordType;
    const other = (exp: unknown) =>
      ({
        ...itemType(),
        id: OTHER,
        key: 'x_other',
        access: { ...itemType().access, export: exp },
      }) as ResolvedRecordType;
    const linked = { ...record, values: { ...record.values, [RELATED]: row(9).id } };
    for (const [exp, asked] of [
      [{ allow: false }, 0],
      [{ allow: true, opaque: true }, 0],
      // A label has no row to evaluate a condition on: a conditional export leaves it out too.
      [{ allow: true, when: big }, 0],
      [{ allow: true }, 1],
      [undefined, 1],
    ] as const) {
      const api = stub([linked]);
      api.records.labels.mockImplementation(async () => ({ [row(9).id]: 'Nine' }));
      const e = { ...env(owner, api), recordTypes: [owner, other(exp)] } as PrintEnv;
      const ctx = await loadPrintContext(e);
      expect(api.records.labels).toHaveBeenCalledTimes(asked);
      expect(ctx.label(OTHER, row(9).id)).toBe(asked ? 'Nine' : undefined);
    }
  });
});
