// `report.table`, the exemplar of the report definitions (design part 10, 4.3): its settings, its
// needs (`report: true`, groupBy, thenBy, the measures, the range, the foot), the printed table
// with keys formatted, the foot, the sort and the limit, a hidden column, a refused total, the
// "as of" line, `thenBy`, and the same table as a sheet.
import type { Expr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import type { DocNode, XlsxSheet } from '../../src/model.ts';
import { planCalculated } from '../../src/report/calc.ts';
import type { TableSettings } from '../../src/report/settings/table.ts';
import { reportTable, tableNeeds } from '../../src/report/table.ts';
import { printTable, tableCalcMeasures } from '../../src/report/table-model.ts';
import {
  buildTree,
  collectNeeds,
  type PrintTotalsNeed,
  type PrintTotalsResult,
} from '../../src/walk.ts';
import { COMPANY, fakeCtx } from '../blocks/fake-ctx.ts';
import {
  ACME_ID,
  D,
  DEAL,
  GLOBEX,
  LOST,
  node,
  OPEN,
  paperCatalog,
  REPORT_TYPES,
  reportWalk,
  SCOPE,
  WON,
} from './fixtures.ts';

const ok = (s: unknown) => reportTable.settings.safeParse(s).success;
const base = (more: object = {}) => ({
  typeId: DEAL,
  groupBy: { field: D.stage },
  measures: [{ key: 'n', fn: 'count' }],
  ...more,
});
const parse = (more: object = {}): TableSettings => reportTable.settings.parse(base(more));

const env = { recordTypes: REPORT_TYPES, timeZone: 'Europe/Amsterdam' };

/** A fake context with the deal type, the paper texts and totals from `answer`. */
function ctx(answer: (need: PrintTotalsNeed) => PrintTotalsResult | null, more: object = {}) {
  return fakeCtx({
    scope: SCOPE,
    recordTypes: REPORT_TYPES,
    catalog: paperCatalog(),
    empty: '—',
    labels: { [`${COMPANY}:${ACME_ID}`]: 'Acme B.V.' },
    people: { u1: 'Ann Smith' },
    totals: answer,
    ...more,
  });
}

/** The stack the table prints, and its table node. */
function printed(settings: TableSettings, c: ReturnType<typeof ctx>) {
  const doc = reportTable.print(settings, c, {}) as DocNode & { kind: 'stack' };
  expect(doc.kind).toBe('stack');
  const table = doc.children.find((n) => n.kind === 'table') as DocNode & { kind: 'table' };
  return { doc, table };
}

function sheetOf(settings: TableSettings, c: ReturnType<typeof ctx>): XlsxSheet {
  const result = reportTable.sheet?.(settings, c);
  if (result?.kind !== 'sheet') throw new Error('no sheet');
  return result.sheet;
}

const eur = (amount: number) => [{ currency: 'EUR', amount }];

describe('report.table settings', () => {
  it('accepts the smallest settings and fills limit 100', () => {
    const s = parse();
    expect(s.limit).toBe(100);
    expect(ok(base({ limit: 1 }))).toBe(true);
    expect(ok(base({ limit: 1000 }))).toBe(true);
  });

  it('accepts every member of design 4.3', () => {
    const full = base({
      filter: { v: 1, root: { op: 'eq', left: { field: D.won }, right: { value: true } } },
      range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' },
      groupBy: { field: D.closed, period: 'month' },
      thenBy: { field: D.stage },
      measures: [
        { key: 'n', fn: 'count', label: { en: 'Deals' } },
        { key: 'total', fn: 'sum', field: D.amount },
        { key: 'avgQty', fn: 'avg', field: D.qty },
      ],
      calculated: [{ key: 'each', label: { en: 'Each' }, formula: 'total / n', format: 'money' }],
      totalRow: true,
      sort: { by: 'total', dir: 'desc' },
      limit: 50,
      title: { en: 'Deals by month' },
    });
    expect(ok(full)).toBe(true);
    expect(ok(base({ sort: { by: 'key', dir: 'asc' } }))).toBe(true);
    expect(
      ok(
        base({
          calculated: [{ key: 'c', label: { en: 'C' }, formula: 'n * 2', format: 'number' }],
          sort: { by: 'c', dir: 'asc' },
        }),
      ),
    ).toBe(true);
    const five = Array.from({ length: 5 }, (_, i) => ({
      key: `c${i}`,
      label: { en: 'C' },
      formula: 'n',
      format: 'percent',
    }));
    expect(ok(base({ calculated: five }))).toBe(true);
  });

  it('refuses what design 4.3 does not allow', () => {
    expect(ok(base({ measures: [] }))).toBe(false);
    const eleven = Array.from({ length: 11 }, (_, i) => ({ key: `m${i}`, fn: 'count' }));
    expect(ok(base({ measures: eleven }))).toBe(false);
    expect(ok(base({ measures: [{ key: 'n', fn: 'sum' }] }))).toBe(false);
    expect(ok(base({ measures: [{ key: 'n', fn: 'median', field: D.qty }] }))).toBe(false);
    expect(
      ok(
        base({
          measures: [
            { key: 'n', fn: 'count' },
            { key: 'n', fn: 'sum', field: D.qty },
          ],
        }),
      ),
    ).toBe(false);
    expect(ok(base({ measures: [{ key: 'key', fn: 'count' }] }))).toBe(false);
    expect(ok(base({ measures: [{ key: '1n', fn: 'count' }] }))).toBe(false);
    const six = Array.from({ length: 6 }, (_, i) => ({
      key: `c${i}`,
      label: { en: 'C' },
      formula: 'n',
      format: 'number',
    }));
    expect(ok(base({ calculated: six }))).toBe(false);
    expect(
      ok(base({ calculated: [{ key: 'n', label: { en: 'C' }, formula: 'n', format: 'number' }] })),
    ).toBe(false);
    expect(
      ok(base({ calculated: [{ key: 'c', label: { en: 'C' }, formula: ' ', format: 'number' }] })),
    ).toBe(false);
    expect(ok(base({ sort: { by: 'nothing', dir: 'asc' } }))).toBe(false);
    expect(ok(base({ limit: 0 }))).toBe(false);
    expect(ok(base({ limit: 1001 }))).toBe(false);
    expect(ok(base({ limit: 2.5 }))).toBe(false);
    expect(ok(base({ filter: { root: {} } }))).toBe(false);
    expect(ok(base({ filter: 'stage = won' }))).toBe(false);
    expect(ok(base({ range: { fieldId: D.closed, fromVar: 'from' } }))).toBe(false);
    expect(ok(base({ range: { fieldId: D.closed, fromVar: '1x', toVar: 'to' } }))).toBe(false);
    expect(ok(base({ groupBy: { field: D.closed, period: 'decade' } }))).toBe(false);
    expect(ok(base({ typeId: 'deal' }))).toBe(false);
  });

  it('is version 1 of reports.pages, migrated by parsing', () => {
    expect(reportTable.type).toBe('report.table');
    expect(reportTable.version).toBe(1);
    expect(reportTable.feature).toBe('reports.pages');
    expect(reportTable.migrate(base(), 1)).toEqual(parse());
  });
});

describe('report.table needs', () => {
  it('asks one grouped total with report: true, groupBy, thenBy and the measures', () => {
    const s = parse({
      groupBy: { field: D.closed, period: 'month' },
      thenBy: { field: D.stage },
      measures: [
        { key: 'n', fn: 'count', label: { en: 'Deals' } },
        { key: 'total', fn: 'sum', field: D.amount },
      ],
    });
    expect(reportTable.needs?.(s, SCOPE, env)).toEqual([
      {
        source: 'records',
        kind: 'totals',
        report: true,
        typeId: DEAL,
        groupBy: { field: D.closed, period: 'month' },
        thenBy: { field: D.stage },
        measures: [{ fn: 'count' }, { fn: 'sum', field: D.amount }],
      },
    ]);
  });

  it('adds the ungrouped total of the foot with totalRow', () => {
    const needs = reportTable.needs?.(parse({ totalRow: true }), SCOPE, env) ?? [];
    expect(needs).toHaveLength(2);
    expect(needs[1]).toEqual({
      source: 'records',
      kind: 'totals',
      report: true,
      typeId: DEAL,
      measures: [{ fn: 'count' }],
    });
  });

  it('sends the range through rangeFilter, after the own filter', () => {
    const filter: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: D.won }, right: { value: true } },
    };
    const s = parse({ filter, range: { fieldId: D.closedAt, fromVar: 'from', toVar: 'to' } });
    const [need] = reportTable.needs?.(s, SCOPE, env) ?? [];
    expect(need).toMatchObject({
      filter: {
        v: 1,
        root: {
          op: 'and',
          args: [
            filter.root,
            {
              op: 'gte',
              left: { field: D.closedAt },
              right: { value: '2026-02-28T23:00:00.000Z' },
            },
            { op: 'lt', left: { field: D.closedAt }, right: { value: '2026-03-31T22:00:00.000Z' } },
          ],
        },
      },
    });
  });

  it('reads nothing when the range field is hidden or the walk has no types', () => {
    const s = parse({ range: { fieldId: D.margin, fromVar: 'from', toVar: 'to' } });
    expect(reportTable.needs?.(s, SCOPE, env)).toEqual([]);
    const t = parse({ range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' } });
    expect(reportTable.needs?.(t, SCOPE)).toEqual([]);
    expect(
      collectNeeds(node('report.table', t), reportWalk(SCOPE, { recordTypes: undefined })),
    ).toEqual([]);
  });

  it('collects through the walk exactly the needs the print asks for', () => {
    const s = parse({
      range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' },
      thenBy: { field: D.owner },
      totalRow: true,
    });
    const collected = collectNeeds(node('report.table', s), reportWalk());
    const c = ctx(() => ({ groups: [], truncated: false }));
    reportTable.print(s, c, {});
    expect(c.calls.totals).toEqual(collected);
    expect(collected.every((n) => n.source === 'records' && n.kind === 'totals' && n.report)).toBe(
      true,
    );
  });

  it('is left out of the walk without the feature', () => {
    expect(
      collectNeeds(node('report.table', parse()), reportWalk(SCOPE, { features: [] })),
    ).toEqual([]);
  });
});

describe('report.table print', () => {
  const s = parse({
    measures: [
      { key: 'n', fn: 'count' },
      { key: 'total', fn: 'sum', field: D.amount, label: { en: 'Value', nl: 'Waarde' } },
      { key: 'qty', fn: 'avg', field: D.qty },
    ],
    totalRow: true,
  });
  const groups = [
    { key: OPEN, values: [3, eur(150000), 2.3333333333] },
    { key: WON, values: [5, [...eur(900000), { currency: 'USD', amount: 12345 }], 4] },
    { key: null, values: [1, [], null] },
  ];
  const answer = (need: PrintTotalsNeed): PrintTotalsResult =>
    need.groupBy
      ? { groups, truncated: false }
      : { groups: [{ key: null, values: [9, eur(1050000), 3.1111] }], truncated: false };

  it('prints the keys formatted, one column per measure and the foot', () => {
    const { doc, table } = printed(s, ctx(answer));
    expect(doc.children).toHaveLength(1);
    expect(table.columns).toEqual(['Stage', 'Count', 'Value', 'Average of Quantity']);
    expect(table.align).toEqual(['start', 'end', 'end', 'end']);
    expect(table.rows).toEqual([
      ['Open', '3', '€1,500.00', '2.33'],
      ['Won', '5', '€9,000.00\n$123.45', '4'],
      ['—', '1', '—', '—'],
    ]);
    expect(table.foot).toEqual([['Total', '9', '€10,500.00', '3.11']]);
  });

  it('prints in the language of the context', () => {
    const { table } = printed(s, ctx(answer, { lang: 'nl' }));
    expect(table.columns.slice(0, 3)).toEqual(['Fase', 'Count', 'Waarde']);
    expect(table.rows[1]?.[0]).toBe('Gewonnen');
  });

  it('prints a field the person cannot see as an empty column', () => {
    const hidden = parse({
      measures: [
        { key: 'n', fn: 'count' },
        { key: 'm', fn: 'sum', field: D.margin, label: { en: 'Margin' } },
      ],
      totalRow: true,
    });
    const { table } = printed(
      hidden,
      ctx((need) => ({
        groups: need.groupBy
          ? [{ key: WON, values: [2, null] }]
          : [{ key: null, values: [2, null] }],
        truncated: false,
      })),
    );
    expect(table.columns).toEqual(['Stage', 'Count', 'Margin']);
    expect(table.rows).toEqual([['Won', '2', '']]);
    expect(table.foot).toEqual([['Total', '2', '']]);
    const byHidden = parse({ groupBy: { field: D.margin } });
    const t2 = printed(
      byHidden,
      ctx(() => ({ groups: [{ key: 'x', values: [1] }], truncated: false })),
    ).table;
    expect(t2.columns).toEqual(['', 'Count']);
    expect(t2.rows).toEqual([['', '1']]);
  });

  it('prints the frame empty when the total is refused', () => {
    const titled = parse({ title: { en: 'Deals' }, totalRow: true });
    const { doc, table } = printed(
      titled,
      ctx(() => null),
    );
    expect(doc.children[0]).toEqual({ kind: 'text', text: 'Deals', style: 'heading' });
    expect(table.columns).toEqual(['Stage', 'Count']);
    expect(table.rows).toEqual([]);
    expect(table.foot).toBeUndefined();
  });

  it('prints the foot empty when only the foot is refused', () => {
    const { table } = printed(
      parse({ totalRow: true }),
      ctx((need) =>
        need.groupBy ? { groups: [{ key: OPEN, values: [1] }], truncated: false } : null,
      ),
    );
    expect(table.foot).toEqual([['Total', '']]);
  });

  it('adds a muted "as of" line when the result has computedAt', () => {
    const { doc } = printed(
      parse(),
      ctx(() => ({
        groups: [{ key: OPEN, values: [1] }],
        truncated: false,
        computedAt: '2026-03-05T09:30:00.000Z',
      })),
    );
    expect(doc.children.at(-1)).toEqual({
      kind: 'text',
      text: 'Figures as of Mar 5, 2026, 10:30 AM',
      style: 'muted',
    });
  });

  it('prints two key columns with thenBy, references and people by their names', () => {
    const pair = parse({ groupBy: { field: D.company }, thenBy: { field: D.owner } });
    const { table } = printed(
      pair,
      ctx(() => ({
        groups: [
          { key: ACME_ID, key2: 'u1', values: [2] },
          { key: ACME_ID, key2: 'u2', values: [1] },
          { key: GLOBEX, key2: null, values: [4] },
        ],
        truncated: false,
      })),
    );
    expect(table.columns).toEqual(['Company', 'Owner', 'Count']);
    expect(table.rows).toEqual([
      ['Acme B.V.', 'Ann Smith', '2'],
      ['Acme B.V.', 'Not available', '1'],
      ['Not available', '—', '4'],
    ]);
  });

  it('prints periods in the language, dates, numbers, booleans and system fields', () => {
    const at = (group: object, keys: unknown[], lang = 'en') =>
      printed(
        parse({ groupBy: group }),
        ctx(
          () => ({ groups: keys.map((key) => ({ key, values: [1] })) as never, truncated: false }),
          {
            lang,
          },
        ),
      ).table;
    expect(at({ field: D.closed, period: 'month' }, ['2026-03-01']).rows[0]?.[0]).toBe(
      'March 2026',
    );
    expect(at({ field: D.closed, period: 'month' }, ['2026-03-01'], 'nl').rows[0]?.[0]).toBe(
      'maart 2026',
    );
    expect(at({ field: D.closed, period: 'quarter' }, ['2026-04-01']).rows[0]?.[0]).toBe('Q2 2026');
    expect(at({ field: D.closed, period: 'year' }, ['2026-01-01']).rows[0]?.[0]).toBe('2026');
    expect(at({ field: D.closed, period: 'week' }, ['2026-03-02']).rows[0]?.[0]).toBe(
      'Week of Mar 2, 2026',
    );
    expect(at({ field: D.closedAt, period: 'day' }, ['2026-03-02']).rows[0]?.[0]).toBe(
      'Mar 2, 2026',
    );
    expect(at({ field: D.closed }, ['2026-03-02']).rows[0]?.[0]).toBe('Mar 2, 2026');
    expect(at({ field: D.qty }, [1234.5]).rows[0]?.[0]).toBe('1,234.5');
    expect(at({ field: D.won }, [true, false]).rows.map((r) => r[0])).toEqual(['Yes', 'No']);
    const system = at({ field: 'createdAt', period: 'month' }, ['2026-03-01']);
    expect(system.columns[0]).toBe('Created');
    expect(at({ field: 'ownerId' }, ['u1']).rows[0]?.[0]).toBe('Ann Smith');
  });

  it('sorts by a measure with no value last, or by the key, then cuts at limit', () => {
    const many = [
      { key: OPEN, values: [3] },
      { key: WON, values: [null] },
      { key: LOST, values: [7] },
      { key: null, values: [5] },
    ];
    const rows = (more: object) =>
      printed(
        parse(more),
        ctx(() => ({ groups: many as never, truncated: false })),
      ).table.rows.map((r) => r[0]);
    expect(rows({ sort: { by: 'n', dir: 'desc' } })).toEqual(['Lost', '—', 'Open', 'Won']);
    expect(rows({ sort: { by: 'n', dir: 'asc' } })).toEqual(['Open', '—', 'Lost', 'Won']);
    expect(rows({ sort: { by: 'n', dir: 'desc' }, limit: 2 })).toEqual(['Lost', '—']);
    expect(rows({ sort: { by: 'key', dir: 'asc' } })).toEqual(['Open', 'Won', 'Lost', '—']);
    expect(rows({ sort: { by: 'key', dir: 'desc' } })).toEqual(['Lost', 'Won', 'Open', '—']);
    expect(rows({ limit: 1 })).toEqual(['Open']);
  });

  it('sorts by the key descending with thenBy: the groups of one key together, nulls last', () => {
    const pair = parse({
      groupBy: { field: D.stage },
      thenBy: { field: D.owner },
      sort: { by: 'key', dir: 'desc' },
    });
    // The store's order: key, then key2, nulls last on both levels.
    const { table } = printed(
      pair,
      ctx(() => ({
        groups: [
          { key: OPEN, key2: 'u1', values: [1] },
          { key: OPEN, key2: 'u2', values: [2] },
          { key: OPEN, key2: null, values: [3] },
          { key: WON, key2: 'u1', values: [4] },
          { key: WON, key2: null, values: [5] },
          { key: null, key2: 'u1', values: [6] },
          { key: null, key2: null, values: [7] },
        ],
        truncated: false,
      })),
    );
    expect(table.rows.map((r) => r[2])).toEqual(['4', '5', '2', '1', '3', '6', '7']);
  });

  it('sorts money by the amount of its first currency', () => {
    const money = parse({
      measures: [{ key: 'total', fn: 'sum', field: D.amount }],
      sort: { by: 'total', dir: 'desc' },
    });
    const { table } = printed(
      money,
      ctx(() => ({
        groups: [
          { key: OPEN, values: [eur(100)] },
          { key: WON, values: [eur(300)] },
          { key: LOST, values: [[]] },
        ],
        truncated: false,
      })),
    );
    expect(table.rows.map((r) => r[0])).toEqual(['Won', 'Open', 'Lost']);
  });

  /** A total of `n` groups with its foot. */
  const groupsOf = (n: number) => {
    const groups = Array.from({ length: n }, (_, i) => ({ key: `k${i}`, values: [i] }));
    return ctx((need) =>
      need.groupBy
        ? { groups, truncated: false }
        : { groups: [{ key: null, values: [n] }], truncated: false },
    );
  };
  const notes = (doc: DocNode & { kind: 'stack' }) =>
    doc.children.flatMap((n) => (n.kind === 'text' ? [n.text] : []));

  it('keeps the table within 1,000 rows, the foot included, and says so', () => {
    const big = parse({ groupBy: { field: D.name }, limit: 1000, totalRow: true });
    const { doc, table } = printed(big, groupsOf(1000));
    expect(table.rows).toHaveLength(999);
    expect(table.foot).toHaveLength(1);
    expect(notes(doc)).toEqual(['First 999 rows']);
    const without = printed({ ...big, totalRow: false }, groupsOf(1000));
    expect(without.table.rows).toHaveLength(1000);
    expect(notes(without.doc)).toEqual([]);
  });

  it('says that the limit left rows out, on paper and in the sheet', () => {
    const some = parse({ groupBy: { field: D.name }, limit: 2, totalRow: true });
    const { doc, table } = printed(some, groupsOf(3));
    expect(table.rows.map((r) => r[0])).toEqual(['k0', 'k1']);
    expect(table.foot).toEqual([['Total', '3']]);
    expect(notes(doc)).toEqual(['First 2 rows']);
    const rest = [
      ['Total', 3],
      ['First 2 rows', null],
    ];
    expect(sheetOf(some, groupsOf(3)).rows).toEqual([['k0', 0], ['k1', 1], ...rest]);
    // As many groups as the limit: nothing is left out, and nothing said.
    expect(notes(printed(some, groupsOf(2)).doc)).toEqual([]);
    expect(sheetOf(some, groupsOf(2)).rows).toHaveLength(3);
  });

  it('has every row beside the foot in the sheet', () => {
    const big = parse({ groupBy: { field: D.name }, limit: 1000, totalRow: true });
    const { rows } = sheetOf(big, groupsOf(1000));
    expect(rows).toHaveLength(1001);
    expect(rows[999]).toEqual(['k999', 999]);
    expect(rows[1000]).toEqual(['Total', 1000]);
  });

  it('prints through the walk', () => {
    const { tree, notices } = buildTree(node('report.table', parse()), reportWalk(), ctx(answer));
    expect(notices).toEqual([]);
    expect(tree.kind).toBe('stack');
    expect(JSON.stringify(tree)).toContain('"Open"');
  });
});

describe('report.table sheet', () => {
  it('gives the same table with typed cells and the foot', () => {
    const s = parse({
      title: { en: 'By stage' },
      measures: [
        { key: 'n', fn: 'count' },
        { key: 'total', fn: 'sum', field: D.amount },
        { key: 'qty', fn: 'avg', field: D.qty },
      ],
      totalRow: true,
    });
    const sheet = sheetOf(
      s,
      ctx((need) =>
        need.groupBy
          ? {
              groups: [
                { key: OPEN, values: [3, eur(150000), 2.3333333333] },
                { key: null, values: [1, [], null] },
              ],
              truncated: false,
            }
          : { groups: [{ key: null, values: [4, eur(150000), 2.5] }], truncated: false },
      ),
    );
    expect(sheet).toEqual({
      name: 'By stage',
      columns: [
        { title: 'Stage' },
        { title: 'Count' },
        { title: 'Sum of Amount' },
        { title: 'Average of Quantity' },
      ],
      rows: [
        ['Open', 3, { money: 150000, currency: 'EUR', digits: 2 }, 2.3333333333],
        ['—', 1, null, null],
        ['Total', 4, { money: 150000, currency: 'EUR', digits: 2 }, 2.5],
      ],
    });
  });

  it('gives a money measure in several currencies one column per currency', () => {
    const s = parse({ measures: [{ key: 'total', fn: 'sum', field: D.amount }] });
    const sheet = sheetOf(
      s,
      ctx(() => ({
        groups: [
          { key: OPEN, values: [[{ currency: 'USD', amount: 5 }, ...eur(10)]] },
          { key: WON, values: [[{ currency: 'JPY', amount: 700 }]] },
        ],
        truncated: false,
      })),
    );
    expect(sheet.columns.map((c) => c.title)).toEqual([
      'Stage',
      'Sum of Amount (EUR)',
      'Sum of Amount (JPY)',
      'Sum of Amount (USD)',
    ]);
    expect(sheet.rows).toEqual([
      [
        'Open',
        { money: 10, currency: 'EUR', digits: 2 },
        null,
        { money: 5, currency: 'USD', digits: 2 },
      ],
      ['Won', null, { money: 700, currency: 'JPY', digits: 0 }, null],
    ]);
  });

  it('writes dates as dates, numbers as numbers and periods as text', () => {
    const cells = (group: object, key: unknown) =>
      sheetOf(
        parse({ groupBy: group }),
        ctx(() => ({ groups: [{ key, values: [1] }] as never, truncated: false })),
      ).rows[0]?.[0];
    expect(cells({ field: D.closed }, '2026-03-02')).toEqual({ date: '2026-03-02' });
    expect(cells({ field: D.closedAt, period: 'day' }, '2026-03-02')).toEqual({
      date: '2026-03-02',
    });
    expect(cells({ field: D.closed, period: 'month' }, '2026-03-01')).toBe('March 2026');
    expect(cells({ field: D.qty }, 12.5)).toBe(12.5);
    expect(cells({ field: D.stage }, WON)).toBe('Won');
    expect(cells({ field: D.margin }, 'x')).toBeNull();
  });

  it('gives a hidden column empty cells, thenBy two key columns and a refused total no rows', () => {
    const s = parse({
      groupBy: { field: D.stage },
      thenBy: { field: D.won },
      measures: [
        { key: 'n', fn: 'count' },
        { key: 'm', fn: 'sum', field: D.margin },
      ],
    });
    const sheet = sheetOf(
      s,
      ctx(() => ({ groups: [{ key: WON, key2: true, values: [2, 7] }], truncated: false })),
    );
    expect(sheet.columns.map((c) => c.title)).toEqual(['Stage', 'Won', 'Count', 'Sum of ']);
    expect(sheet.rows).toEqual([['Won', 'Yes', 2, null]]);
    const refused = sheetOf(
      parse({ totalRow: true }),
      ctx(() => null),
    );
    expect(refused).toEqual({
      name: 'Table',
      columns: [{ title: 'Stage' }, { title: 'Count' }],
      rows: [],
    });
  });
});

describe('tableNeeds', () => {
  it('is the function needs and print share', () => {
    const s = parse({ totalRow: true });
    const needs = tableNeeds(s, SCOPE, env);
    expect(needs?.groups.report).toBe(true);
    expect(needs?.foot?.report).toBe(true);
    expect(tableNeeds(parse(), SCOPE, env)?.foot).toBeNull();
  });
});

describe('printTable with the plans as an argument', () => {
  const answer = (): PrintTotalsResult => ({
    groups: [{ key: OPEN, values: [2] }],
    truncated: false,
  });
  const withCalc = parse({
    calculated: [{ key: 'twice', label: { en: 'Twice' }, formula: 'n * 2', format: 'number' }],
  });

  it('prints a table without calculated columns without plans', () => {
    expect(printTable(parse(), ctx(answer))).toEqual(reportTable.print(parse(), ctx(answer), {}));
  });

  it('prints as the definition does when the plans are given', () => {
    const plans = planCalculated(
      withCalc.calculated ?? [],
      tableCalcMeasures(withCalc, REPORT_TYPES),
    );
    const doc = printTable(withCalc, ctx(answer), plans);
    expect(doc).toEqual(reportTable.print(withCalc, ctx(answer), {}));
    expect(JSON.stringify(doc)).toContain('["Open","2","4"]');
  });

  it('throws for calculated columns without their plans', () => {
    expect(() => printTable(withCalc, ctx(answer))).toThrow('plans');
    expect(() => printTable(withCalc, ctx(answer), [])).toThrow('plans');
    const other = planCalculated(
      [{ key: 'other', label: { en: 'O' }, formula: 'n', format: 'number' }],
      tableCalcMeasures(withCalc, REPORT_TYPES),
    );
    expect(() => printTable(withCalc, ctx(answer), other)).toThrow('plans');
  });

  it('says how many first columns name the row', () => {
    const one = printed(parse(), ctx(answer)).table;
    expect(one.headerColumns).toBe(1);
    const two = parse({ thenBy: { field: D.owner } });
    expect(printed(two, ctx(answer)).table.headerColumns).toBe(2);
  });
});

describe('report.table: the time of a stored figure', () => {
  const settings = () => parse({ totalRow: true });
  const answer =
    (groupsAt?: string, footAt?: string) =>
    (need: PrintTotalsNeed): PrintTotalsResult => {
      const at = need.groupBy ? groupsAt : footAt;
      return {
        groups: [{ key: need.groupBy ? OPEN : null, values: [1] }],
        truncated: false,
        ...(at === undefined ? {} : { computedAt: at }),
      };
    };
  const sheet = (c: ReturnType<typeof ctx>, s = settings()) => {
    const result = reportTable.sheet?.(s, c);
    if (result?.kind !== 'sheet') throw new Error('no sheet');
    return result.sheet;
  };
  const line = (time: string) => ({ kind: 'text', text: `Figures as of ${time}`, style: 'muted' });
  const row = (time: string) => [`Figures as of ${time}`, null];

  it('as-of-oldest: shows the time of the foot when it is older than the groups', () => {
    // As text the foot's time sorts after the groups'; as an instant it is an hour earlier.
    const c = ctx(answer('2026-03-05T09:00:00.000Z', '2026-03-05T10:00:00+02:00'));
    expect(printed(settings(), c).doc.children.at(-1)).toEqual(line('Mar 5, 2026, 9:00 AM'));
    expect(sheet(c).rows.at(-1)).toEqual(row('Mar 5, 2026, 9:00 AM'));
  });

  it('as-of-sheet: ends the sheet with the time, below the total row, with one and two results', () => {
    const two = sheet(ctx(answer('2026-03-05T09:30:00.000Z', '2026-03-05T09:45:00.000Z')));
    expect(two.rows).toEqual([['Open', 1], ['Total', 1], row('Mar 5, 2026, 10:30 AM')]);
    const one = sheet(ctx(answer('2026-03-05T09:30:00.000Z')), parse());
    expect(one.rows).toEqual([['Open', 1], row('Mar 5, 2026, 10:30 AM')]);
  });

  it('as-of-none: without computedAt the document and the sheet have no line and no row', () => {
    const c = ctx(answer());
    expect(printed(settings(), c).doc.children.map((n) => n.kind)).toEqual(['table']);
    expect(sheet(c).rows).toEqual([
      ['Open', 1],
      ['Total', 1],
    ]);
  });
});
