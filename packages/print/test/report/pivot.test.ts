// `report.pivot` (design part 10, 4.3): its settings, the four totals needs (cells, columns,
// rows, grand total) with `report: true`, the printed cross table with the order of the columns
// from the store, row and column totals, "Other" past `maxColumns`, a hidden measure, a refused
// total and the same table as a sheet.
import { describe, expect, it } from 'vitest';
import type { DocNode, XlsxSheet } from '../../src/model.ts';
import { reportPivot } from '../../src/report/pivot.ts';
import type { PivotSettings } from '../../src/report/settings/pivot.ts';
import {
  collectNeeds,
  type PrintTotalsGroup,
  type PrintTotalsNeed,
  type PrintTotalsResult,
} from '../../src/walk.ts';
import { COMPANY, type FakeOptions } from '../blocks/fake-ctx.ts';
import {
  D,
  DEAL,
  LOST,
  node,
  OPEN,
  REPORT_TYPES,
  reportCtx,
  reportWalk,
  SCOPE,
  WON,
} from './fixtures.ts';

const ok = (s: unknown) => reportPivot.settings.safeParse(s).success;
const base = (more: object = {}) => ({
  typeId: DEAL,
  rows: { field: D.company },
  columns: { field: D.stage },
  measure: { fn: 'count' },
  ...more,
});
const parse = (more: object = {}): PivotSettings => reportPivot.settings.parse(base(more));
const env = { recordTypes: REPORT_TYPES, timeZone: 'Europe/Amsterdam' };
const eur = (amount: number) => [{ currency: 'EUR', amount }];

const ACME = '30000000-0000-4000-8000-000000000002';
const GLOBEX = '30000000-0000-4000-8000-000000000009';

/** Cells acme x (open 3, won 2), globex x (won 4, lost 1); the columns in the store's order. */
const cells: PrintTotalsGroup[] = [
  { key: ACME, key2: OPEN, values: [3] },
  { key: ACME, key2: WON, values: [2] },
  { key: GLOBEX, key2: WON, values: [4] },
  { key: GLOBEX, key2: LOST, values: [1] },
];
const columns: PrintTotalsGroup[] = [
  { key: OPEN, values: [3] },
  { key: WON, values: [6] },
  { key: LOST, values: [1] },
];
const rows: PrintTotalsGroup[] = [
  { key: ACME, values: [5] },
  { key: GLOBEX, values: [5] },
];

function answer(need: PrintTotalsNeed): PrintTotalsResult {
  if (need.thenBy) return { groups: cells, truncated: false };
  if (need.groupBy?.field === D.stage) return { groups: columns, truncated: false };
  if (need.groupBy) return { groups: rows, truncated: false };
  return { groups: [{ key: null, values: [10] }], truncated: false };
}

const labels = { [`${COMPANY}:${ACME}`]: 'Acme B.V.', [`${COMPANY}:${GLOBEX}`]: 'Globex Ltd' };
const pivotCtx = (more: FakeOptions = {}) => reportCtx({ totals: answer, labels, ...more });

function printed(s: PivotSettings, c = pivotCtx()) {
  const doc = reportPivot.print(s, c, {}) as DocNode & { kind: 'stack' };
  expect(doc.kind).toBe('stack');
  const table = doc.children.find((n) => n.kind === 'table') as DocNode & { kind: 'table' };
  return { doc, table };
}

function sheetOf(s: PivotSettings, c = pivotCtx()): XlsxSheet {
  const result = reportPivot.sheet?.(s, c);
  if (result?.kind !== 'sheet') throw new Error('no sheet');
  return result.sheet;
}

describe('report.pivot settings', () => {
  it('accepts the smallest settings and fills maxColumns 20', () => {
    expect(parse().maxColumns).toBe(20);
    expect(ok(base({ maxColumns: 1 }))).toBe(true);
    expect(ok(base({ maxColumns: 50 }))).toBe(true);
  });

  it('accepts every member of design 4.3', () => {
    expect(
      ok(
        base({
          filter: { v: 1, root: { op: 'eq', left: { field: D.won }, right: { value: true } } },
          range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' },
          rows: { field: D.closed, period: 'month' },
          columns: { field: D.stage },
          measure: { fn: 'sum', field: D.amount },
          rowTotals: true,
          columnTotals: true,
          maxColumns: 8,
          title: { en: 'Pipeline' },
        }),
      ),
    ).toBe(true);
  });

  it('refuses what design 4.3 does not allow', () => {
    expect(ok(base({ maxColumns: 0 }))).toBe(false);
    expect(ok(base({ maxColumns: 51 }))).toBe(false);
    expect(ok(base({ maxColumns: 1.5 }))).toBe(false);
    expect(ok(base({ measure: { fn: 'sum' } }))).toBe(false);
    expect(ok(base({ measure: { fn: 'median', field: D.qty } }))).toBe(false);
    expect(ok(base({ measure: undefined }))).toBe(false);
    expect(ok(base({ columns: undefined }))).toBe(false);
    expect(ok(base({ rows: { field: D.closed, period: 'decade' } }))).toBe(false);
    expect(ok(base({ typeId: 'deal' }))).toBe(false);
  });

  it('keeps the measure to the members of block figure: fn and field', () => {
    // Design 4.3: `measure` is `{ fn; field? }` as block `figure`; a heading is not one of them.
    const s = parse({ measure: { fn: 'sum', field: D.amount, label: { en: 'Amount' } } });
    expect(s.measure).toEqual({ fn: 'sum', field: D.amount });
  });

  it('is version 1 of reports.pages, migrated by parsing', () => {
    expect(reportPivot.type).toBe('report.pivot');
    expect(reportPivot.version).toBe(1);
    expect(reportPivot.feature).toBe('reports.pages');
    expect(reportPivot.migrate(base(), 1)).toEqual(parse());
  });
});

describe('report.pivot needs', () => {
  const measures = [{ fn: 'sum', field: D.amount }];
  const s = parse({
    measure: { fn: 'sum', field: D.amount },
    rowTotals: true,
    columnTotals: true,
  });

  it('asks the cells, the columns, the row totals and the grand total, each with report: true', () => {
    const common = { source: 'records', kind: 'totals', report: true, typeId: DEAL, measures };
    expect(reportPivot.needs?.(s, SCOPE, env)).toEqual([
      { ...common, groupBy: { field: D.company }, thenBy: { field: D.stage } },
      { ...common, groupBy: { field: D.stage } },
      { ...common, groupBy: { field: D.company } },
      { ...common },
    ]);
  });

  it('asks for the first two only without totals, the row totals alone without the corner', () => {
    expect(reportPivot.needs?.(parse(), SCOPE, env)).toHaveLength(2);
    expect(reportPivot.needs?.(parse({ columnTotals: true }), SCOPE, env)).toHaveLength(2);
    const rowsOnly = reportPivot.needs?.(parse({ rowTotals: true }), SCOPE, env) ?? [];
    expect(rowsOnly).toHaveLength(3);
    expect(rowsOnly[2]).toMatchObject({ groupBy: { field: D.company } });
    expect(rowsOnly[2]).not.toHaveProperty('thenBy');
  });

  it('carries the period of each grouping and the range', () => {
    const t = parse({
      rows: { field: D.closed, period: 'month' },
      columns: { field: D.closedAt, period: 'week' },
      range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' },
    });
    const [cell, column] = reportPivot.needs?.(t, SCOPE, env) ?? [];
    expect(cell).toMatchObject({
      groupBy: { field: D.closed, period: 'month' },
      thenBy: { field: D.closedAt, period: 'week' },
      filter: { root: { op: 'and' } },
    });
    expect(column).toMatchObject({ groupBy: { field: D.closedAt, period: 'week' } });
  });

  it('reads nothing when the range field is hidden', () => {
    const t = parse({ range: { fieldId: D.margin, fromVar: 'from', toVar: 'to' } });
    expect(reportPivot.needs?.(t, SCOPE, env)).toEqual([]);
  });

  it('collects through the walk exactly the needs the print asks for', () => {
    const t = parse({ rowTotals: true, columnTotals: true });
    const collected = collectNeeds(node('report.pivot', t), reportWalk());
    const c = pivotCtx({ totals: () => ({ groups: [], truncated: false }) });
    reportPivot.print(t, c, {});
    expect(c.calls.totals).toEqual(collected);
    expect(collected.every((n) => n.source === 'records' && n.kind === 'totals' && n.report)).toBe(
      true,
    );
    expect(collectNeeds(node('report.pivot', t), reportWalk(SCOPE, { features: [] }))).toEqual([]);
  });
});

describe('report.pivot print', () => {
  it('prints a row per row key, the columns in the order of the store, and the totals', () => {
    const { table } = printed(parse({ rowTotals: true, columnTotals: true }));
    expect(table.columns).toEqual(['Company', 'Open', 'Won', 'Lost', 'Total']);
    expect(table.align).toEqual(['start', 'end', 'end', 'end', 'end']);
    expect(table.rows).toEqual([
      ['Acme B.V.', '3', '2', '—', '5'],
      ['Globex Ltd', '—', '4', '1', '5'],
    ]);
    expect(table.foot).toEqual([['Total', '3', '6', '1', '10']]);
  });

  it('prints no totals unless asked, and the foot alone with columnTotals', () => {
    const plain = printed(parse()).table;
    expect(plain.columns).toEqual(['Company', 'Open', 'Won', 'Lost']);
    expect(plain.foot).toBeUndefined();
    const foot = printed(parse({ columnTotals: true })).table;
    expect(foot.foot).toEqual([['Total', '3', '6', '1']]);
  });

  it('orders the columns as the columns total does, whatever order the cells come in', () => {
    const reversed = (need: PrintTotalsNeed): PrintTotalsResult =>
      need.thenBy ? { groups: [...cells].reverse(), truncated: false } : answer(need);
    const { table } = printed(parse(), pivotCtx({ totals: reversed }));
    expect(table.columns).toEqual(['Company', 'Open', 'Won', 'Lost']);
    expect(table.rows.map((r) => r.slice(1))).toEqual([
      ['—', '4', '1'],
      ['3', '2', '—'],
    ]);
  });

  it('adds the columns past maxColumns up in "Other"', () => {
    const { table } = printed(parse({ maxColumns: 1, rowTotals: true, columnTotals: true }));
    expect(table.columns).toEqual(['Company', 'Open', 'Other', 'Total']);
    expect(table.rows[0]).toEqual(['Acme B.V.', '3', '2', '5']);
    expect(table.rows[1]?.slice(1)).toEqual(['—', '5', '5']);
    expect(table.foot).toEqual([['Total', '3', '7', '10']]);
  });

  it('adds money per currency in "Other", and leaves an average there empty', () => {
    const money = (need: PrintTotalsNeed): PrintTotalsResult => {
      if (need.thenBy) {
        return {
          groups: [
            { key: ACME, key2: OPEN, values: [eur(100)] },
            { key: ACME, key2: WON, values: [eur(250)] },
            { key: ACME, key2: LOST, values: [[...eur(50), { currency: 'USD', amount: 20 }]] },
          ],
          truncated: false,
        };
      }
      return {
        groups: [
          { key: OPEN, values: [eur(100)] },
          { key: WON, values: [eur(250)] },
          { key: LOST, values: [[...eur(50), { currency: 'USD', amount: 20 }]] },
        ],
        truncated: false,
      };
    };
    const sum = printed(
      parse({ measure: { fn: 'sum', field: D.amount }, maxColumns: 1, columnTotals: true }),
      pivotCtx({ totals: money }),
    ).table;
    expect(sum.rows).toEqual([['Acme B.V.', '€1.00', '€3.00\n$0.20']]);
    expect(sum.foot).toEqual([['Total', '€1.00', '€3.00\n$0.20']]);
    const avg = (need: PrintTotalsNeed): PrintTotalsResult => ({
      groups: need.thenBy
        ? [
            { key: ACME, key2: OPEN, values: [2] },
            { key: ACME, key2: WON, values: [4] },
          ]
        : [
            { key: OPEN, values: [2] },
            { key: WON, values: [4] },
          ],
      truncated: false,
    });
    const average = printed(
      parse({ measure: { fn: 'avg', field: D.qty }, maxColumns: 1, columnTotals: true }),
      pivotCtx({ totals: avg }),
    ).table;
    expect(average.columns).toEqual(['Company', 'Open', 'Other']);
    expect(average.rows).toEqual([['Acme B.V.', '2', '—']]);
    expect(average.foot).toEqual([['Total', '2', '—']]);
  });

  it('prints a hidden measure as empty cells', () => {
    const { table } = printed(
      parse({ measure: { fn: 'sum', field: D.margin }, columnTotals: true }),
    );
    expect(table.rows[0]).toEqual(['Acme B.V.', '', '', '']);
    expect(table.foot).toEqual([['Total', '', '', '']]);
  });

  it('prints the key of a period and of an empty value', () => {
    const periods = (need: PrintTotalsNeed): PrintTotalsResult =>
      need.thenBy
        ? {
            groups: [
              { key: '2026-01-01', key2: '2026-02-01', values: [1] },
              { key: null, key2: '2026-02-01', values: [2] },
            ],
            truncated: false,
          }
        : { groups: [{ key: '2026-02-01', values: [3] }], truncated: false };
    const { table } = printed(
      parse({
        rows: { field: D.closed, period: 'year' },
        columns: { field: D.closedAt, period: 'month' },
      }),
      pivotCtx({ totals: periods }),
    );
    expect(table.columns).toEqual(['Closed on', 'February 2026']);
    expect(table.rows).toEqual([
      ['2026', '1'],
      ['—', '2'],
    ]);
  });

  it('prints the title and the "as of" line', () => {
    const live = (need: PrintTotalsNeed): PrintTotalsResult => ({
      ...answer(need),
      computedAt: '2026-03-05T09:30:00.000Z',
    });
    const { doc } = printed(parse({ title: { en: 'Pipeline' } }), pivotCtx({ totals: live }));
    expect(doc.children[0]).toEqual({ kind: 'text', text: 'Pipeline', style: 'heading' });
    const last = doc.children[doc.children.length - 1];
    expect(last).toMatchObject({ kind: 'text', style: 'muted' });
    expect((last as { text: string }).text).toContain('Figures as of');
  });

  it('prints the frame empty when a total is refused', () => {
    const refused = parse({ title: { en: 'Pipeline' }, rowTotals: true, columnTotals: true });
    const none = printed(refused, pivotCtx({ totals: () => null }));
    expect(none.table.columns).toEqual(['Company', 'Total']);
    expect(none.table.rows).toEqual([]);
    expect(none.table.foot).toBeUndefined();
    const noColumns = printed(
      refused,
      pivotCtx({ totals: (need) => (need.thenBy || !need.groupBy ? answer(need) : null) }),
    );
    expect(noColumns.table.rows).toEqual([]);
  });

  it('keeps at most 999 rows with a foot, 1000 without', () => {
    const many = (need: PrintTotalsNeed): PrintTotalsResult =>
      need.thenBy
        ? {
            groups: Array.from({ length: 1200 }, (_, i) => ({
              key: `k${i}`,
              key2: OPEN,
              values: [1],
            })),
            truncated: false,
          }
        : { groups: [{ key: OPEN, values: [1200] }], truncated: false };
    const c = () => pivotCtx({ totals: many });
    expect(printed(parse(), c()).table.rows).toHaveLength(1000);
    expect(printed(parse({ columnTotals: true }), c()).table.rows).toHaveLength(999);
  });
});

describe('report.pivot with as many rows as a total has groups', () => {
  const keys = Array.from({ length: 1000 }, (_, i) => `row ${i}`);
  const many = (need: PrintTotalsNeed): PrintTotalsResult => ({
    groups: need.thenBy
      ? keys.map((key) => ({ key, key2: OPEN, values: [1] }))
      : [{ key: need.groupBy ? OPEN : null, values: [1000] }],
    truncated: false,
  });
  const settings = (more: object) => parse({ rows: { field: D.name }, ...more });
  const notes = (doc: DocNode & { kind: 'stack' }) =>
    doc.children.flatMap((n) => (n.kind === 'text' ? [n.text] : []));

  it('says on paper that the foot takes the place of a row', () => {
    const { doc, table } = printed(settings({ columnTotals: true }), pivotCtx({ totals: many }));
    expect(table.rows).toHaveLength(999);
    expect(table.foot).toEqual([['Total', '1,000']]);
    expect(notes(doc)).toEqual(['First 999 rows']);
  });

  it('prints them all without a foot, and says nothing', () => {
    const { doc, table } = printed(settings({}), pivotCtx({ totals: many }));
    expect(table.rows).toHaveLength(1000);
    expect(notes(doc)).toEqual([]);
  });

  it('has every row and the foot in the sheet', () => {
    const { rows } = sheetOf(settings({ columnTotals: true }), pivotCtx({ totals: many }));
    expect(rows).toHaveLength(1001);
    expect(rows[999]).toEqual(['row 999', 1]);
    expect(rows[1000]).toEqual(['Total', 1000]);
  });
});

describe('report.pivot sheet', () => {
  it('is the same cross table with numbers as numbers', () => {
    const sheet = sheetOf(
      parse({ rowTotals: true, columnTotals: true, title: { en: 'Pipeline' } }),
    );
    expect(sheet.name).toBe('Pipeline');
    expect(sheet.columns.map((c) => c.title)).toEqual(['Company', 'Open', 'Won', 'Lost', 'Total']);
    expect(sheet.rows).toEqual([
      ['Acme B.V.', 3, 2, null, 5],
      ['Globex Ltd', null, 4, 1, 5],
      ['Total', 3, 6, 1, 10],
    ]);
  });

  it('is named "Pivot" without a title, and has the "Other" column', () => {
    const sheet = sheetOf(parse({ maxColumns: 2 }));
    expect(sheet.name).toBe('Pivot');
    expect(sheet.columns.map((c) => c.title)).toEqual(['Company', 'Open', 'Won', 'Other']);
    expect(sheet.rows[0]).toEqual(['Acme B.V.', 3, 2, null]);
  });

  it('writes money as money in one currency, and as text in several', () => {
    const one = (need: PrintTotalsNeed): PrintTotalsResult => ({
      groups: need.thenBy
        ? [{ key: ACME, key2: OPEN, values: [eur(150)] }]
        : [{ key: OPEN, values: [eur(150)] }],
      truncated: false,
    });
    const m = { measure: { fn: 'sum', field: D.amount } };
    expect(sheetOf(parse(m), pivotCtx({ totals: one })).rows).toEqual([
      ['Acme B.V.', { money: 150, currency: 'EUR', digits: 2 }],
    ]);
    const two = (need: PrintTotalsNeed): PrintTotalsResult => ({
      groups: need.thenBy
        ? [{ key: ACME, key2: OPEN, values: [[...eur(150), { currency: 'USD', amount: 5 }]] }]
        : [{ key: OPEN, values: [eur(150)] }],
      truncated: false,
    });
    expect(sheetOf(parse(m), pivotCtx({ totals: two })).rows).toEqual([
      ['Acme B.V.', '€1.50\n$0.05'],
    ]);
  });

  it('gives a hidden measure empty cells and a refused total no rows', () => {
    expect(sheetOf(parse({ measure: { fn: 'sum', field: D.margin } })).rows[0]).toEqual([
      'Acme B.V.',
      null,
      null,
      null,
    ]);
    expect(sheetOf(parse(), pivotCtx({ totals: () => null })).rows).toEqual([]);
  });
});

describe('report.pivot: the time of a stored figure', () => {
  type Which = 'cells' | 'columns' | 'rows' | 'total';
  const which = (need: PrintTotalsNeed): Which => {
    if (need.thenBy) return 'cells';
    if (!need.groupBy) return 'total';
    return need.groupBy.field === D.stage ? 'columns' : 'rows';
  };
  const timed =
    (times: Partial<Record<Which, string>>) =>
    (need: PrintTotalsNeed): PrintTotalsResult => {
      const at = times[which(need)];
      return { ...answer(need), ...(at === undefined ? {} : { computedAt: at }) };
    };
  const settings = () => parse({ rowTotals: true, columnTotals: true });
  const both = (times: Partial<Record<Which, string>>, s = settings()) => {
    const c = () => pivotCtx({ totals: timed(times) });
    return { doc: printed(s, c()).doc, sheet: sheetOf(s, c()) };
  };
  const line = (time: string) => ({ kind: 'text', text: `Figures as of ${time}`, style: 'muted' });

  it('as-of-oldest: shows the time of any one of the four results, and the older of two', () => {
    for (const one of ['cells', 'columns', 'rows', 'total'] as const) {
      const { doc, sheet } = both({ [one]: '2026-03-05T09:30:00.000Z' });
      expect(doc.children.at(-1), one).toEqual(line('Mar 5, 2026, 10:30 AM'));
      expect(sheet.rows.at(-1)?.[0], one).toBe('Figures as of Mar 5, 2026, 10:30 AM');
    }
    const two = both({ cells: '2026-03-05T09:30:00.000Z', total: '2026-03-05T08:15:00.000Z' });
    expect(two.doc.children.at(-1)).toEqual(line('Mar 5, 2026, 9:15 AM'));
    const other = both({ columns: '2026-03-05T09:30:00.000Z', rows: '2026-03-04T23:00:00.000Z' });
    expect(other.doc.children.at(-1)).toEqual(line('Mar 5, 2026, 12:00 AM'));
  });

  it('as-of-sheet: ends the sheet with one row as wide as its columns, with one and four results', () => {
    const at = '2026-03-05T09:30:00.000Z';
    for (const times of [{ cells: at }, { cells: at, columns: at, rows: at, total: at }]) {
      const { sheet } = both(times);
      const plain = both({}).sheet;
      expect(sheet.columns).toEqual(plain.columns);
      expect(sheet.rows).toEqual([
        ...plain.rows,
        ['Figures as of Mar 5, 2026, 10:30 AM', ...plain.columns.slice(1).map(() => null)],
      ]);
    }
  });

  it('as-of-none: without computedAt the document and the sheet have no line and no row', () => {
    const { doc, sheet } = both({});
    expect(doc.children.map((n) => n.kind)).toEqual(['table']);
    expect(sheet.rows.map((r) => r[0])).toEqual(['Acme B.V.', 'Globex Ltd', 'Total']);
  });
});
