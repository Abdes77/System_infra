// Calculated columns of `report.table` (design part 10, 2.24 and 4.3): `planCalculated` checks
// each formula against the measures of a row only (value variables; no field, relation, rollup
// or volatile function), `evalCalculated` evaluates the plans on one row, and `report.table`
// prints them after the measures in the table, the foot and the sheet; columns with issues print
// empty and are counted by `buildReportSheets` (`calculatedInvalid`) and `calculatedIssues`.
import { describe, expect, it } from 'vitest';
import type { DocNode } from '../../src/model.ts';
import {
  type CalcMeasure,
  type CalcRow,
  calculatedCell,
  calculatedText,
  evalCalculated,
  invalidCount,
  planCalculated,
} from '../../src/report/calc.ts';
import type { TableCalculated } from '../../src/report/settings/table.ts';
import { buildReportSheets, calculatedIssues } from '../../src/report/sheets.ts';
import { reportTable } from '../../src/report/table.ts';
import type { PrintTotalsNeed, PrintTotalsResult } from '../../src/walk.ts';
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

const MEASURES: CalcMeasure[] = [
  { key: 'n', fn: 'count' },
  { key: 'amount', fn: 'sum', field: { type: 'money' } },
  { key: 'avg_amount', fn: 'avg', field: { type: 'money' } },
  { key: 'qty', fn: 'sum', field: { type: 'number' } },
  { key: 'avg_qty', fn: 'avg', field: { type: 'number' } },
  { key: 'secret', fn: 'sum', field: undefined, hidden: true },
];

const col = (formula: string, format: TableCalculated['format'] = 'number'): TableCalculated => ({
  key: 'c',
  label: { en: 'C' },
  formula,
  format,
});

const plan1 = (formula: string, format: TableCalculated['format'] = 'number', volatile = false) => {
  const [p] = planCalculated([col(formula, format)], MEASURES, { volatile });
  if (!p) throw new Error('no column');
  return p;
};

const eur = (amount: number) => [{ currency: 'EUR', amount }];
const CALC_CTX = { scope: SCOPE, timeZone: 'Europe/Amsterdam' };

const value = (formula: string, format: TableCalculated['format'], row: CalcRow) => {
  const p = plan1(formula, format);
  expect(p.issues).toEqual([]);
  return evalCalculated([p], MEASURES, row, CALC_CTX)[0];
};

describe('planCalculated', () => {
  it('plans number, money and percent columns over the measures', () => {
    const planned = planCalculated(
      [
        { key: 'per_deal', label: { en: 'Per deal' }, formula: 'qty / n', format: 'number' },
        { key: 'avg', label: { en: 'Avg' }, formula: 'amount / n', format: 'money' },
        { key: 'share', label: { en: 'Share' }, formula: 'avg_qty / qty', format: 'percent' },
        { key: 'avgM', label: { en: 'Avg M' }, formula: 'avg_amount * 2', format: 'money' },
      ],
      MEASURES,
    );
    expect(planned.map((p) => [p.key, p.format, p.plan?.type, p.issues])).toEqual([
      ['per_deal', 'number', 'number', []],
      ['avg', 'money', 'money', []],
      ['share', 'percent', 'number', []],
      ['avgM', 'money', 'money', []],
    ]);
    for (const p of planned) {
      expect(p.plan?.cross).toBe(false);
      expect(p.plan?.volatile).toBe(false);
      expect(p.plan?.deps).toEqual([]);
      expect(p.plan?.needs).toEqual([]);
    }
    expect(invalidCount(planned)).toBe(0);
  });

  it('checks the result type against the format', () => {
    expect(plan1('amount / n', 'number')).toMatchObject({
      plan: null,
      issues: [{ code: 'result_type', from: 0, to: 10 }],
    });
    expect(plan1('qty / n', 'money')).toMatchObject({
      plan: null,
      issues: [{ code: 'result_type', from: 0, to: 7 }],
    });
    expect(plan1('amount / n', 'percent').issues[0]?.code).toBe('result_type');
  });

  it('knows no unknown measure key, field, system field, record function or rollup', () => {
    const cases: [string, object][] = [
      ['won / n', { code: 'unknown_name', from: 0, to: 3, name: 'won' }],
      ['stage', { code: 'unknown_name', from: 0, to: 5, name: 'stage' }],
      ['created_at', { code: 'unknown_name', name: 'created_at' }],
      ['LABEL(stage)', { code: 'unknown_name', from: 6, to: 11, name: 'stage' }],
      ['COUNT(lines)', { code: 'unknown_name', from: 6, to: 11, name: 'lines' }],
      ['SUM(lines.amount)', { code: 'unknown_name', name: 'lines' }],
      ['n.x', { code: 'unknown_name', name: 'x' }],
      // A measure over a field the person cannot see is no name for them.
      ['secret / n', { code: 'unknown_name', name: 'secret' }],
    ];
    for (const [formula, issue] of cases) {
      const p = plan1(formula);
      expect(p.plan, formula).toBeNull();
      expect(p.issues, formula).toEqual([expect.objectContaining(issue)]);
    }
  });

  it('refuses volatile functions unless the caller allows them', () => {
    for (const f of ['TODAY()', 'NOW()', 'CURRENT_USER()']) {
      expect(plan1(f).issues, f).toEqual([{ code: 'not_allowed_here', from: 0, to: f.length }]);
    }
    const ifToday = 'IF(TODAY() = TODAY(), n, 0)';
    expect(plan1(ifToday).issues[0]?.code).toBe('not_allowed_here');
    const allowed = plan1(ifToday, 'number', true);
    expect(allowed.issues).toEqual([]);
    expect(allowed.plan?.volatile).toBe(true);
  });

  it('returns the syntax issue and no plan for a formula that does not parse', () => {
    expect(plan1('n +')).toEqual({
      key: 'c',
      format: 'number',
      plan: null,
      issues: [{ code: 'syntax', from: 3, to: 3 }],
    });
    expect(invalidCount([plan1('n +'), plan1('n * 2')])).toBe(1);
  });
});

describe('evalCalculated', () => {
  it('evaluates numbers, money in minor units and percentages on one row', () => {
    const row = { n: 4, amount: eur(100000), avg_amount: eur(33333.33), qty: 10, avg_qty: 2.5 };
    expect(value('qty / n', 'number', row)).toBe(2.5);
    expect(value('amount / n', 'money', row)).toEqual({ amount: 25000, currency: 'EUR' });
    // An average in minor units with a fraction, rounded to the currency's digits.
    expect(value('avg_amount * 2', 'money', row)).toEqual({ amount: 66667, currency: 'EUR' });
    expect(value('avg_qty / qty', 'percent', row)).toBe(0.25);
    expect(value('amount / amount', 'number', row)).toBe(1);
  });

  it('uses the digits of the currency', () => {
    const row = { n: 3, amount: [{ currency: 'JPY', amount: 1000 }] };
    expect(value('amount / n', 'money', row)).toEqual({ amount: 333, currency: 'JPY' });
  });

  it('gives empty for division by zero, two currencies, no currency and empty measures', () => {
    expect(value('qty / n', 'number', { n: 0, qty: 5 })).toBeNull();
    const two = [...eur(100), { currency: 'USD', amount: 200 }];
    expect(value('amount / n', 'money', { n: 2, amount: two })).toBeNull();
    expect(value('amount / n', 'money', { n: 2, amount: [] })).toBeNull();
    expect(value('qty / n', 'number', { n: 2, qty: null })).toBeNull();
    expect(value('qty / n', 'number', { n: 2 })).toBeNull();
  });

  it('gives empty for a column with issues', () => {
    expect(evalCalculated([plan1('n +')], MEASURES, { n: 1 }, CALC_CTX)).toEqual([null]);
  });

  it('formats per format on paper and in the sheet', () => {
    const ctx = reportCtx();
    const num = plan1('qty / n');
    const pct = plan1('qty / n', 'percent');
    const money = plan1('amount / n', 'money');
    const bad = plan1('n +');
    expect(calculatedText(ctx, num, 1 / 3)).toBe('0.33');
    expect(calculatedText(ctx, pct, 1 / 3)).toBe('33.33%');
    expect(calculatedText(ctx, money, { amount: 25000, currency: 'EUR' })).toBe('€250.00');
    expect(calculatedText(ctx, num, null)).toBe('—');
    expect(calculatedText(ctx, bad, null)).toBe('');
    expect(calculatedCell(num, 1 / 3)).toBe(1 / 3);
    expect(calculatedCell(pct, 0.25)).toBe(25);
    expect(calculatedCell(money, { amount: 25000, currency: 'EUR' })).toEqual({
      money: 25000,
      currency: 'EUR',
      digits: 2,
    });
    expect(calculatedCell(bad, null)).toBeNull();
    expect(calculatedCell(num, null)).toBeNull();
  });
});

describe('report.table with calculated columns', () => {
  const settings = reportTable.settings.parse({
    typeId: DEAL,
    groupBy: { field: D.stage },
    measures: [
      { key: 'n', fn: 'count' },
      { key: 'total', fn: 'sum', field: D.amount },
      { key: 'qty', fn: 'sum', field: D.qty },
    ],
    calculated: [
      { key: 'per_deal', label: { en: 'Per deal' }, formula: 'total / n', format: 'money' },
      { key: 'qty_each', label: { en: 'Each', nl: 'Elk' }, formula: 'qty / n', format: 'number' },
      { key: 'share', label: { en: 'Share' }, formula: 'n / 10', format: 'percent' },
      { key: 'broken', label: { en: 'Broken' }, formula: 'stage / n', format: 'number' },
    ],
    totalRow: true,
  });
  const groups = [
    { key: OPEN, values: [4, eur(100000), 10] },
    { key: WON, values: [0, eur(0), 0] },
    { key: null, values: [2, [...eur(100), { currency: 'USD', amount: 300 }], 3] },
  ];
  const answer = (need: PrintTotalsNeed): PrintTotalsResult =>
    need.groupBy
      ? { groups, truncated: false }
      : { groups: [{ key: null, values: [6, eur(100100), 13] }], truncated: false };
  const ctx = (more: object = {}) => reportCtx({ totals: answer, ...more });

  it('prints the columns after the measures, in the rows and the foot', () => {
    const doc = reportTable.print(settings, ctx(), {}) as DocNode & { kind: 'stack' };
    const table = doc.children.find((n) => n.kind === 'table') as DocNode & { kind: 'table' };
    expect(table.columns).toEqual([
      'Stage',
      'Count',
      'Sum of Amount',
      'Sum of Quantity',
      'Per deal',
      'Each',
      'Share',
      'Broken',
    ]);
    expect(table.align).toEqual(['start', 'end', 'end', 'end', 'end', 'end', 'end', 'end']);
    expect(table.rows).toEqual([
      ['Open', '4', '€1,000.00', '10', '€250.00', '2.5', '40%', ''],
      ['Won', '0', '€0.00', '0', '—', '—', '0%', ''],
      ['—', '2', '€1.00\n$3.00', '3', '—', '1.5', '20%', ''],
    ]);
    expect(table.foot).toEqual([['Total', '6', '€1,001.00', '13', '€166.83', '2.17', '60%', '']]);
  });

  it('prints headings in the language of the context', () => {
    const doc = reportTable.print(settings, ctx({ lang: 'nl' }), {}) as DocNode & {
      kind: 'stack';
    };
    const table = doc.children.find((n) => n.kind === 'table') as DocNode & { kind: 'table' };
    expect(table.columns.slice(4)).toEqual(['Per deal', 'Elk', 'Share', 'Broken']);
  });

  it('gives the columns in the sheet, numbers as numbers and money as money', () => {
    const result = reportTable.sheet?.(settings, ctx());
    if (result?.kind !== 'sheet') throw new Error('no sheet');
    const sheet = result.sheet;
    expect(sheet.columns.map((c) => c.title)).toEqual([
      'Stage',
      'Count',
      'Sum of Amount (EUR)',
      'Sum of Amount (USD)',
      'Sum of Quantity',
      'Per deal',
      'Each',
      'Share',
      'Broken',
    ]);
    const m = (money: number) => ({ money, currency: 'EUR', digits: 2 });
    expect(sheet.rows).toEqual([
      ['Open', 4, m(100000), null, 10, m(25000), 2.5, 40, null],
      ['Won', 0, m(0), null, 0, null, null, 0, null],
      ['—', 2, m(100), { money: 300, currency: 'USD', digits: 2 }, 3, null, 1.5, 20, null],
      ['Total', 6, m(100100), null, 13, m(16683), 13 / 6, 60, null],
    ]);
  });

  it('sorts by a calculated column, no value last', () => {
    const s = reportTable.settings.parse({ ...settings, sort: { by: 'per_deal', dir: 'desc' } });
    const doc = reportTable.print(s, ctx(), {}) as DocNode & { kind: 'stack' };
    const table = doc.children.find((n) => n.kind === 'table') as DocNode & { kind: 'table' };
    expect(table.rows.map((r) => r[0])).toEqual(['Open', 'Won', '—']);
    const asc = reportTable.settings.parse({ ...settings, sort: { by: 'qty_each', dir: 'asc' } });
    const doc2 = reportTable.print(asc, ctx(), {}) as DocNode & { kind: 'stack' };
    const table2 = doc2.children.find((n) => n.kind === 'table') as DocNode & { kind: 'table' };
    expect(table2.rows.map((r) => r[0])).toEqual(['—', 'Open', 'Won']);
  });

  it('plans against the fields the person sees: a hidden money field is no name', () => {
    const s = reportTable.settings.parse({
      ...settings,
      calculated: [{ key: 'm', label: { en: 'M' }, formula: 'total / n', format: 'money' }],
    });
    const types = REPORT_TYPES.map((t) =>
      t.id === DEAL ? { ...t, fields: t.fields.filter((f) => f.id !== D.amount) } : t,
    );
    const page = node('layout.stack', {}, { children: [node('report.table', s)] });
    const walk = reportWalk(SCOPE, { recordTypes: types });
    const c = ctx({ recordTypes: types });
    expect(calculatedIssues(page, walk, c)).toBe(1);
    expect(buildReportSheets(page, walk, c).calculatedInvalid).toBe(1);
  });

  it('counts the columns with issues of the visible tables, for the sheets and a PDF', () => {
    const page = node(
      'layout.stack',
      {},
      {
        children: [
          node('report.table', settings),
          node('report.table', settings),
          node('report.table', settings, {
            visibleWhen: { v: 1, root: { op: 'eq', left: { value: 1 }, right: { value: 2 } } },
          }),
          node('report.table', {
            ...settings,
            calculated: [
              { key: 'a', label: { en: 'A' }, formula: 'n +', format: 'number' },
              { key: 'b', label: { en: 'B' }, formula: 'TODAY()', format: 'number' },
            ],
          }),
        ],
      },
    );
    const walk = reportWalk();
    const result = buildReportSheets(page, walk, ctx());
    expect(result.leftOut).toBe(0);
    expect(result.sheets).toHaveLength(3);
    expect(result.calculatedInvalid).toBe(4);
    expect(calculatedIssues(page, walk, ctx())).toBe(4);
    // Without the feature nothing is walked, so nothing is counted.
    const off = reportWalk(SCOPE, { features: [] });
    expect(calculatedIssues(page, off, ctx())).toBe(0);
    expect(buildReportSheets(page, off, ctx()).calculatedInvalid).toBe(0);
  });
});
