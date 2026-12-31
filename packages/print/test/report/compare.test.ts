// `report.compare` (design part 10, 4.3): its settings, its two totals needs that differ only in
// the range (`rangeFilter` with the variables, `comparisonRange`), the `keyValues` of value,
// earlier value, change and change in per cent with a text sign, compact numbers, money per
// currency, a hidden measure, a refused total, and its row of the sheet "Figures".
import type { Expr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import type { DocNode } from '../../src/model.ts';
import { reportCompare } from '../../src/report/compare.ts';
import type { CompareSettings } from '../../src/report/settings/compare.ts';
import { collectNeeds, type PrintTotalsNeed, type PrintTotalsResult } from '../../src/walk.ts';
import type { FakeOptions } from '../blocks/fake-ctx.ts';
import { D, DEAL, node, REPORT_TYPES, reportCtx, reportWalk, SCOPE } from './fixtures.ts';

const ok = (s: unknown) => reportCompare.settings.safeParse(s).success;
const base = (more: object = {}) => ({
  typeId: DEAL,
  dateFieldId: D.closed,
  fromVar: 'from',
  toVar: 'to',
  measure: { fn: 'count' },
  compareWith: 'previousPeriod',
  ...more,
});
const parse = (more: object = {}): CompareSettings => reportCompare.settings.parse(base(more));
const env = { recordTypes: REPORT_TYPES, timeZone: 'Europe/Amsterdam' };
const eur = (amount: number) => [{ currency: 'EUR', amount }];

/** The answer for the range of March (the current need) and for any other range (the earlier). */
function byRange(now: unknown, before: unknown) {
  return (need: PrintTotalsNeed): PrintTotalsResult => {
    const text = JSON.stringify(need.filter);
    const current = text.includes('2026-04-01');
    return {
      groups: [{ key: null, values: [(current ? now : before) as never] }],
      truncated: false,
    };
  };
}

const ctxOf = (totals: FakeOptions['totals']) => reportCtx({ totals });

function printed(s: CompareSettings, c: ReturnType<typeof reportCtx>) {
  const doc = reportCompare.print(s, c, {}) as DocNode & { kind: 'stack' };
  expect(doc.kind).toBe('stack');
  const kv = doc.children.find((n) => n.kind === 'keyValues') as DocNode & { kind: 'keyValues' };
  return { doc, rows: kv.rows };
}

function figures(s: CompareSettings, c: ReturnType<typeof reportCtx>) {
  const result = reportCompare.sheet?.(s, c);
  if (result?.kind !== 'figures') throw new Error('no figures');
  return result.rows;
}

const dateRange = (a: string, b: string) => [
  { op: 'gte', left: { field: D.closed }, right: { value: a } },
  { op: 'lt', left: { field: D.closed }, right: { value: b } },
];

describe('report.compare settings', () => {
  it('accepts the smallest settings and every member of design 4.3', () => {
    expect(ok(base())).toBe(true);
    expect(ok(base({ compareWith: 'previousYear' }))).toBe(true);
    expect(
      ok(
        base({
          filter: { v: 1, root: { op: 'eq', left: { field: D.won }, right: { value: true } } },
          measure: { fn: 'sum', field: D.amount },
          label: { en: 'Revenue' },
          format: 'compact',
        }),
      ),
    ).toBe(true);
  });

  it('refuses what design 4.3 does not allow', () => {
    expect(ok(base({ compareWith: 'previousMonth' }))).toBe(false);
    expect(ok(base({ compareWith: undefined }))).toBe(false);
    expect(ok(base({ format: 'long' }))).toBe(false);
    expect(ok(base({ dateFieldId: undefined }))).toBe(false);
    expect(ok(base({ fromVar: '1x' }))).toBe(false);
    expect(ok(base({ toVar: undefined }))).toBe(false);
    expect(ok(base({ measure: { fn: 'sum' } }))).toBe(false);
  });

  it('is version 1 of reports.pages, migrated by parsing', () => {
    expect(reportCompare.type).toBe('report.compare');
    expect(reportCompare.version).toBe(1);
    expect(reportCompare.feature).toBe('reports.pages');
    expect(reportCompare.migrate(base(), 1)).toEqual(parse());
  });
});

describe('report.compare needs', () => {
  it('asks two ungrouped totals that differ only in the range, with report: true', () => {
    const own: Expr = { v: 1, root: { op: 'eq', left: { field: D.won }, right: { value: true } } };
    const s = parse({ filter: own, measure: { fn: 'sum', field: D.amount } });
    const [current, earlier] = reportCompare.needs?.(s, SCOPE, env) ?? [];
    const common = {
      source: 'records',
      kind: 'totals',
      report: true,
      typeId: DEAL,
      measures: [{ fn: 'sum', field: D.amount }],
    };
    expect(current).toEqual({
      ...common,
      filter: {
        v: 1,
        root: { op: 'and', args: [own.root, ...dateRange('2026-03-01', '2026-04-01')] },
      },
    });
    // 31 days just before 1 March: 29 January to 28 February
    expect(earlier).toEqual({
      ...common,
      filter: {
        v: 1,
        root: { op: 'and', args: [own.root, ...dateRange('2026-01-29', '2026-03-01')] },
      },
    });
  });

  it('compares with the same dates a year earlier', () => {
    const [current, earlier] =
      reportCompare.needs?.(parse({ compareWith: 'previousYear' }), SCOPE, env) ?? [];
    expect(current?.source === 'records' && current.kind === 'totals' && current.filter).toEqual({
      v: 1,
      root: { op: 'and', args: dateRange('2026-03-01', '2026-04-01') },
    });
    expect(earlier?.source === 'records' && earlier.kind === 'totals' && earlier.filter).toEqual({
      v: 1,
      root: { op: 'and', args: dateRange('2025-03-01', '2025-04-01') },
    });
  });

  it('uses stored instants of the time zone for a date-time field', () => {
    const [, earlier] =
      reportCompare.needs?.(
        parse({ dateFieldId: D.closedAt, compareWith: 'previousYear' }),
        SCOPE,
        env,
      ) ?? [];
    expect(earlier).toMatchObject({
      filter: {
        root: {
          args: [
            { op: 'gte', right: { value: '2025-02-28T23:00:00.000Z' } },
            { op: 'lt', right: { value: '2025-03-31T22:00:00.000Z' } },
          ],
        },
      },
    });
  });

  it('reads nothing without both dates, for a hidden or non-date field', () => {
    const noDates = { ...SCOPE, vars: { from: '2026-03-01', to: null } };
    expect(reportCompare.needs?.(parse(), noDates, env)).toEqual([]);
    const reversed = { ...SCOPE, vars: { from: '2026-03-31', to: '2026-03-01' } };
    expect(reportCompare.needs?.(parse(), reversed, env)).toEqual([]);
    expect(reportCompare.needs?.(parse({ dateFieldId: D.margin }), SCOPE, env)).toEqual([]);
    expect(reportCompare.needs?.(parse({ dateFieldId: D.name }), SCOPE, env)).toEqual([]);
    expect(reportCompare.needs?.(parse(), SCOPE)).toEqual([]);
  });

  it('collects through the walk exactly the needs the print asks for', () => {
    const s = parse();
    const collected = collectNeeds(node('report.compare', s), reportWalk());
    const c = ctxOf(byRange(1, 1));
    reportCompare.print(s, c, {});
    expect(c.calls.totals).toEqual(collected);
    expect(collected).toHaveLength(2);
  });
});

describe('report.compare print', () => {
  it('prints value, earlier value, change and change in per cent with a text sign', () => {
    const { rows } = printed(parse(), ctxOf(byRange(150, 100)));
    expect(rows).toEqual([
      { label: 'Count', value: '150', strong: true },
      { label: 'Earlier value', value: '100' },
      { label: 'Change', value: 'Up 50' },
      { label: 'Change (%)', value: 'Up 50%' },
    ]);
  });

  it('prints "Down" for a fall and "No change" for none', () => {
    expect(printed(parse(), ctxOf(byRange(80, 100))).rows.slice(2)).toEqual([
      { label: 'Change', value: 'Down 20' },
      { label: 'Change (%)', value: 'Down 20%' },
    ]);
    expect(printed(parse(), ctxOf(byRange(100, 100))).rows.slice(2)).toEqual([
      { label: 'Change', value: 'No change' },
      { label: 'Change (%)', value: 'No change' },
    ]);
  });

  it('has no per cent against an earlier value of 0, and no change against none', () => {
    expect(printed(parse(), ctxOf(byRange(5, 0))).rows.slice(2)).toEqual([
      { label: 'Change', value: 'Up 5' },
      { label: 'Change (%)', value: '—' },
    ]);
    expect(printed(parse(), ctxOf(byRange(5, null))).rows.slice(1)).toEqual([
      { label: 'Earlier value', value: '—' },
      { label: 'Change', value: '—' },
      { label: 'Change (%)', value: '—' },
    ]);
  });

  it('uses the label of the settings, in the language of the context', () => {
    const s = parse({ label: { en: 'Deals', nl: 'Deals nl' } });
    expect(printed(s, ctxOf(byRange(1, 1))).rows[0]?.label).toBe('Deals');
    const nl = reportCtx({ totals: byRange(1, 1), lang: 'nl' });
    expect(printed(s, nl).rows[0]?.label).toBe('Deals nl');
  });

  it('writes numbers compactly with format: compact, and keeps averages to two decimals', () => {
    const { rows } = printed(parse({ format: 'compact' }), ctxOf(byRange(1500, 1200)));
    expect(rows[0]?.value).toBe('1.5K');
    expect(rows[1]?.value).toBe('1.2K');
    const avg = printed(
      parse({ measure: { fn: 'avg', field: D.qty } }),
      ctxOf(byRange(2.3333333, 2)),
    ).rows;
    expect(avg.map((r) => r.value)).toEqual(['2.33', '2', 'Up 0.33', 'Up 16.7%']);
  });

  it('prints money one line per currency', () => {
    const s = parse({ measure: { fn: 'sum', field: D.amount } });
    const { rows } = printed(
      s,
      ctxOf(byRange([...eur(150000), { currency: 'USD', amount: 500 }], eur(100000))),
    );
    expect(rows[0]?.value).toBe('€1,500.00\n$5.00');
    expect(rows[1]?.value).toBe('€1,000.00\n$0.00');
    expect(rows[2]?.value).toBe('Up €500.00\nUp $5.00');
    expect(rows[3]?.value).toBe('Up 50%\n—');
  });

  it('has no average of money where a currency has no records: a dash, never 0', () => {
    const s = parse({ measure: { fn: 'avg', field: D.amount }, label: { en: 'Average' } });
    const values = (now: unknown, before: unknown) =>
      printed(s, ctxOf(byRange(now, before))).rows.map((r) => r.value);
    expect(values(eur(2000), [])).toEqual(['€20.00', '—', '—', '—']);
    expect(values([], eur(2000))).toEqual(['—', '€20.00', '—', '—']);
    expect(values(eur(2000), eur(1000))).toEqual(['€20.00', '€10.00', 'Up €10.00', 'Up 100%']);
    expect(figures(s, ctxOf(byRange(eur(2000), [])))).toEqual([
      ['Average', { money: 2000, currency: 'EUR', digits: 2 }, null, null, null],
    ]);
  });

  it('prints a hidden measure and a refused total empty', () => {
    const hidden = printed(
      parse({ measure: { fn: 'sum', field: D.margin } }),
      ctxOf(byRange(null, null)),
    ).rows;
    expect(hidden.map((r) => r.value)).toEqual(['', '', '', '']);
    const refused = printed(
      parse(),
      ctxOf(() => null),
    ).rows;
    expect(refused.map((r) => r.value)).toEqual(['—', '—', '—', '—']);
  });

  it('prints the "as of" line', () => {
    const c = ctxOf((need) => ({
      ...byRange(1, 1)(need),
      computedAt: '2026-03-05T09:30:00.000Z',
    }));
    expect(printed(parse(), c).doc.children.at(-1)).toMatchObject({ kind: 'text', style: 'muted' });
  });
});

describe('report.compare sheet', () => {
  it('is one row of "Figures" with numbers', () => {
    expect(figures(parse({ label: { en: 'Deals' } }), ctxOf(byRange(150, 100)))).toEqual([
      ['Deals', 150, 100, 50, 50],
    ]);
  });

  it('has a row per currency for money', () => {
    const s = parse({ measure: { fn: 'sum', field: D.amount }, label: { en: 'Revenue' } });
    const rows = figures(
      s,
      ctxOf(byRange([...eur(150000), { currency: 'USD', amount: 500 }], eur(100000))),
    );
    expect(rows).toEqual([
      [
        'Revenue (EUR)',
        { money: 150000, currency: 'EUR', digits: 2 },
        { money: 100000, currency: 'EUR', digits: 2 },
        { money: 50000, currency: 'EUR', digits: 2 },
        50,
      ],
      [
        'Revenue (USD)',
        { money: 500, currency: 'USD', digits: 2 },
        { money: 0, currency: 'USD', digits: 2 },
        { money: 500, currency: 'USD', digits: 2 },
        null,
      ],
    ]);
  });

  it('is a row of empty cells for a hidden measure or a refused total', () => {
    expect(
      figures(
        parse(),
        ctxOf(() => null),
      ),
    ).toEqual([['Count', null, null, null, null]]);
    expect(
      figures(parse({ measure: { fn: 'sum', field: D.margin } }), ctxOf(byRange(1, 1))),
    ).toEqual([['Sum of ', null, null, null, null]]);
  });
});

describe('report.compare: the time of a stored figure', () => {
  /** The current range is made at `now`, the earlier one at `before`. */
  const timed = (now?: string, before?: string, values: [unknown, unknown] = [150, 100]) =>
    ctxOf((need) => {
      const at = JSON.stringify(need.filter).includes('2026-04-01') ? now : before;
      return { ...byRange(...values)(need), ...(at === undefined ? {} : { computedAt: at }) };
    });
  const row = (time: string) => [`Figures as of ${time}`, null, null, null, null];

  it('as-of-oldest: shows the time of the earlier range when it is older', () => {
    const c = timed('2026-03-05T09:30:00.000Z', '2026-03-05T08:15:00.000Z');
    expect(printed(parse(), c).doc.children.at(-1)).toEqual({
      kind: 'text',
      text: 'Figures as of Mar 5, 2026, 9:15 AM',
      style: 'muted',
    });
    expect(figures(parse(), c).at(-1)).toEqual(row('Mar 5, 2026, 9:15 AM'));
  });

  it('as-of-sheet: follows the rows of the block, with one and with two results', () => {
    const at = '2026-03-05T09:30:00.000Z';
    for (const c of [timed(at), timed(undefined, at), timed(at, at)]) {
      expect(figures(parse(), c)).toEqual([
        ['Count', 150, 100, 50, 50],
        row('Mar 5, 2026, 10:30 AM'),
      ]);
    }
    const money = parse({ measure: { fn: 'sum', field: D.amount } });
    const usd = { currency: 'USD', amount: 500 };
    const rows = figures(money, timed(at, at, [[...eur(150000), usd], eur(100000)]));
    expect(rows).toHaveLength(3);
    expect(rows.at(-1)).toEqual(row('Mar 5, 2026, 10:30 AM'));
  });

  it('as-of-none: without computedAt the document and the sheet have no line and no row', () => {
    expect(printed(parse(), timed()).doc.children.map((n) => n.kind)).toEqual(['keyValues']);
    expect(figures(parse(), timed())).toEqual([['Count', 150, 100, 50, 50]]);
  });
});
