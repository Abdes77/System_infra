// `report.list` (design part 10, 4.3): its settings, its one list need (columns as `fields`, the
// range through `rangeFilter`, at most 1,000 rows for a PDF and 10,000 for a spreadsheet by the
// format in `scope.page`), the printed table, the "first n rows" line, a hidden column, a refused
// list and the rows as a sheet.
import type { Expr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import type { DocNode } from '../../src/model.ts';
import { REPORT_FORMAT_KEY } from '../../src/report/common.ts';
import { listCap, reportList } from '../../src/report/list.ts';
import type { ListSettings } from '../../src/report/settings/list.ts';
import { collectNeeds } from '../../src/walk.ts';
import { row } from '../blocks/fake-ctx.ts';
import {
  D,
  DEAL,
  node,
  OPEN,
  REPORT_TYPES,
  reportCtx,
  reportWalk,
  SCOPE,
  WON,
} from './fixtures.ts';

const ok = (s: unknown) => reportList.settings.safeParse(s).success;
const base = (more: object = {}) => ({ typeId: DEAL, columns: [D.name], ...more });
const parse = (more: object = {}): ListSettings => reportList.settings.parse(base(more));
const env = { recordTypes: REPORT_TYPES, timeZone: 'Europe/Amsterdam' };
const xlsxScope = { ...SCOPE, page: { [REPORT_FORMAT_KEY]: 'xlsx' } };

const D1 = '80000000-0000-4000-8000-000000000001';
const D2 = '80000000-0000-4000-8000-000000000002';
const deals = [
  row(DEAL, D1, {
    [D.name]: 'Acme renewal',
    [D.amount]: { amount: 150000, currency: 'EUR' },
    [D.qty]: 3,
    [D.stage]: OPEN,
    [D.closed]: '2026-03-04',
    [D.won]: true,
  }),
  row(DEAL, D2, { [D.name]: 'Globex', [D.stage]: WON }),
];

const ctxOf = (rows: ReturnType<typeof row>[] | null, scope = SCOPE) =>
  reportCtx({ scope, lists: rows ? { [DEAL]: rows } : {} });

function printed(s: ListSettings, c: ReturnType<typeof reportCtx>) {
  const doc = reportList.print(s, c, {}) as DocNode & { kind: 'stack' };
  expect(doc.kind).toBe('stack');
  return {
    doc,
    table: doc.children.find((n) => n.kind === 'table') as DocNode & { kind: 'table' },
  };
}

function sheetOf(s: ListSettings, c: ReturnType<typeof reportCtx>) {
  const result = reportList.sheet?.(s, c);
  if (result?.kind !== 'sheet') throw new Error('no sheet');
  return result.sheet;
}

describe('report.list settings', () => {
  it('accepts the smallest settings, fills limit 100 and accepts every member of design 4.3', () => {
    expect(parse().limit).toBe(100);
    expect(
      ok(
        base({
          filter: { v: 1, root: { op: 'eq', left: { field: D.won }, right: { value: true } } },
          range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' },
          sort: [{ field: D.closed, dir: 'desc' }],
          columns: Array.from({ length: 20 }, () => D.name),
          limit: 1000,
          title: { en: 'Deals' },
        }),
      ),
    ).toBe(true);
    expect(ok(base({ limit: 1 }))).toBe(true);
    expect(ok(base({ columns: ['createdAt', 'ownerId'] }))).toBe(true);
  });

  it('refuses what design 4.3 does not allow', () => {
    expect(ok(base({ columns: [] }))).toBe(false);
    expect(ok(base({ columns: Array.from({ length: 21 }, () => D.name) }))).toBe(false);
    expect(ok(base({ columns: undefined }))).toBe(false);
    expect(ok(base({ limit: 0 }))).toBe(false);
    expect(ok(base({ limit: 1001 }))).toBe(false);
    expect(ok(base({ sort: [{ field: D.name, dir: 'up' }] }))).toBe(false);
    expect(
      ok(base({ sort: Array.from({ length: 4 }, () => ({ field: D.name, dir: 'asc' })) })),
    ).toBe(false);
  });

  it('is version 1 of reports.pages, migrated by parsing', () => {
    expect(reportList.type).toBe('report.list');
    expect(reportList.version).toBe(1);
    expect(reportList.feature).toBe('reports.pages');
    expect(reportList.migrate(base(), 1)).toEqual(parse());
  });
});

describe('report.list needs', () => {
  it('asks one list with the columns as fields, the sort and the cap of a PDF', () => {
    const s = parse({
      columns: [D.name, D.amount, D.name],
      sort: [{ field: D.closed, dir: 'desc' }],
      limit: 25,
    });
    expect(reportList.needs?.(s, SCOPE, env)).toEqual([
      {
        source: 'records',
        kind: 'list',
        typeId: DEAL,
        sort: [{ field: D.closed, dir: 'desc' }],
        max: 1000,
        fields: [D.name, D.amount],
      },
    ]);
  });

  it('reads at most 1,000 rows for a PDF and 10,000 for a spreadsheet', () => {
    expect(listCap(SCOPE)).toBe(1000);
    expect(listCap({ ...SCOPE, page: { [REPORT_FORMAT_KEY]: 'pdf' } })).toBe(1000);
    expect(listCap(xlsxScope)).toBe(10000);
    expect(reportList.needs?.(parse({ limit: 5 }), xlsxScope, env)?.[0]).toMatchObject({
      max: 10000,
    });
    expect(reportList.needs?.(parse({ limit: 5 }), SCOPE, env)?.[0]).toMatchObject({ max: 1000 });
  });

  it('sends the range through rangeFilter, after the own filter', () => {
    const filter: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: D.won }, right: { value: true } },
    };
    const s = parse({ filter, range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' } });
    expect(reportList.needs?.(s, SCOPE, env)?.[0]).toMatchObject({
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            filter.root,
            { op: 'gte', left: { field: D.closed }, right: { value: '2026-03-01' } },
            { op: 'lt', left: { field: D.closed }, right: { value: '2026-04-01' } },
          ],
        },
      },
    });
    const hidden = parse({ range: { fieldId: D.margin, fromVar: 'from', toVar: 'to' } });
    expect(reportList.needs?.(hidden, SCOPE, env)).toEqual([]);
  });

  it('collects through the walk exactly the need the print asks for', () => {
    const s = parse({ columns: [D.name, D.stage] });
    const walk = reportWalk(xlsxScope);
    const collected = collectNeeds(node('report.list', s), walk);
    const c = ctxOf(deals, xlsxScope);
    reportList.print(s, c, {});
    expect(c.calls.lists).toEqual(collected);
    expect(collected).toHaveLength(1);
  });
});

describe('report.list print', () => {
  const s = parse({ columns: [D.name, D.amount, D.qty, D.stage, D.closed, D.won] });

  it('prints a column per field and a row per record, formatted', () => {
    const { table } = printed(s, ctxOf(deals));
    expect(table.columns).toEqual(['Name', 'Amount', 'Quantity', 'Stage', 'Closed on', 'Won']);
    expect(table.align).toEqual(['start', 'end', 'end', 'start', 'start', 'start']);
    expect(table.rows).toEqual([
      ['Acme renewal', '€1,500.00', '3', 'Open', 'Mar 4, 2026', 'Yes'],
      ['Globex', '—', '—', 'Won', '—', '—'],
    ]);
  });

  it('prints system fields from the row', () => {
    const { table } = printed(
      parse({ columns: ['createdAt', 'ownerId', 'id', 'version'] }),
      reportCtx({ lists: { [DEAL]: deals } }),
    );
    expect(table.columns).toEqual(['Created', 'Owner', 'Record', 'Version']);
    expect(table.rows[0]?.[0]).toContain('2026');
    expect(table.rows[0]?.[3]).toBe('1');
  });

  it('prints a title, and says "First 1000 rows" when the list reached the cap', () => {
    const titled = parse({ title: { en: 'Deals' } });
    const small = printed(titled, ctxOf(deals));
    expect(small.doc.children[0]).toEqual({ kind: 'text', text: 'Deals', style: 'heading' });
    expect(small.doc.children).toHaveLength(2);
    const many = Array.from({ length: 1000 }, (_, i) =>
      row(DEAL, `80000000-0000-4000-8000-${String(i).padStart(12, '0')}`, { [D.name]: `d${i}` }),
    );
    const full = printed(parse(), ctxOf(many));
    expect(full.table.rows).toHaveLength(1000);
    expect(full.doc.children.at(-1)).toEqual({
      kind: 'text',
      text: 'First 1000 rows',
      style: 'muted',
    });
  });

  it('ignores the limit of the screen: the page size is not a cap of the print', () => {
    const { table } = printed(parse({ limit: 1 }), ctxOf(deals));
    expect(table.rows).toHaveLength(2);
  });

  it('prints a field the person cannot see as an empty column', () => {
    const { table } = printed(parse({ columns: [D.name, D.margin] }), ctxOf(deals));
    expect(table.columns).toEqual(['Name', '']);
    expect(table.rows).toEqual([
      ['Acme renewal', ''],
      ['Globex', ''],
    ]);
  });

  it('prints the frame empty when the list is refused', () => {
    const { table } = printed(parse({ title: { en: 'Deals' } }), ctxOf(null));
    expect(table.columns).toEqual(['Name']);
    expect(table.rows).toEqual([]);
  });
});

describe('report.list sheet', () => {
  const s = parse({ columns: [D.name, D.amount, D.qty, D.closed, D.stage, D.margin] });

  it('has the rows with typed cells', () => {
    const sheet = sheetOf(s, ctxOf(deals, xlsxScope));
    expect(sheet.name).toBe('List');
    expect(sheet.columns.map((c) => c.title)).toEqual([
      'Name',
      'Amount',
      'Quantity',
      'Closed on',
      'Stage',
      '',
    ]);
    expect(sheet.rows).toEqual([
      [
        'Acme renewal',
        { money: 150000, currency: 'EUR', digits: 2 },
        3,
        { date: '2026-03-04' },
        'Open',
        null,
      ],
      ['Globex', null, null, null, 'Won', null],
    ]);
    expect(sheetOf(parse({ title: { en: 'Deals' } }), ctxOf(deals, xlsxScope)).name).toBe('Deals');
  });

  it('holds up to 10,000 rows and says "First 10000 rows" past them', () => {
    const many = Array.from({ length: 10000 }, (_, i) =>
      row(DEAL, `80000000-0000-4000-8000-${String(i).padStart(12, '0')}`, { [D.name]: `d${i}` }),
    );
    const sheet = sheetOf(parse({ columns: [D.name, D.qty] }), ctxOf(many, xlsxScope));
    expect(sheet.rows).toHaveLength(10001);
    expect(sheet.rows.at(-1)).toEqual(['First 10000 rows', null]);
    const few = sheetOf(parse(), ctxOf(deals, xlsxScope));
    expect(few.rows).toHaveLength(2);
  });

  it('is empty for a refused list', () => {
    expect(sheetOf(parse(), ctxOf(null)).rows).toEqual([]);
  });
});
