// Date ranges of the report blocks (design part 10, 2.23 and 10.2): `rangeFilter` for date and
// date-time fields in three time zones and across changes of summer time, the leap day, unset
// variables, the block's filter first and the range last; `comparisonRange` both ways; every
// initial period of `periodOf`; `withInitialPeriods`; and `blockFilter` over the person's types.
import type { BlockNode } from '@erp/config';
import { type Expr, parseExpr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import {
  blockFilter,
  comparisonRange,
  periodOf,
  rangeFilter,
  withInitialPeriods,
} from '../../src/report/range.ts';
import { REPORT_PERIODS } from '../../src/report/settings/common.ts';
import { D, DEAL, node, REPORT_TYPES, SCOPE } from './fixtures.ts';

const F = 'f0000000-0000-4000-8000-000000000001';
const date = { id: F, type: 'date' as const };
const dateTime = { id: F, type: 'dateTime' as const };

const gte = (value: string) => ({ op: 'gte', left: { field: F }, right: { value } });
const lt = (value: string) => ({ op: 'lt', left: { field: F }, right: { value } });

/** The two bounds the filter holds: `[gte value, lt value]`, `null` for a missing one. */
function bounds(expr: Expr | undefined): [string | null, string | null] {
  const args = expr && expr.root.op === 'and' ? expr.root.args : [];
  const of = (op: string) => {
    const n = args.find((a) => a.op === op) as { right: { value: string } } | undefined;
    return n ? n.right.value : null;
  };
  return [of('gte'), of('lt')];
}

const own: Expr = {
  v: 1,
  root: {
    op: 'and',
    args: [
      { op: 'eq', left: { field: 'x' }, right: { value: 1 } },
      { op: 'eq', left: { var: 'vars.flag' }, right: { value: true } },
    ],
  },
};

describe('rangeFilter on a date field', () => {
  it('is gte from and lt the day after to, as dates, in a top-level and', () => {
    const expr = rangeFilter(date, '2026-03-01', '2026-03-31', 'Europe/Amsterdam');
    expect(expr).toEqual({
      v: 1,
      root: { op: 'and', args: [gte('2026-03-01'), lt('2026-04-01')] },
    });
    expect(() => parseExpr(expr)).not.toThrow();
  });

  it('ignores the time zone for a date field', () => {
    for (const zone of ['Pacific/Kiritimati', 'America/New_York', 'UTC', 'Pacific/Pago_Pago']) {
      expect(bounds(rangeFilter(date, '2026-01-01', '2026-01-01', zone))).toEqual([
        '2026-01-01',
        '2026-01-02',
      ]);
    }
  });

  it('rolls over months, years and the leap day', () => {
    expect(bounds(rangeFilter(date, '2026-12-01', '2026-12-31', 'UTC'))[1]).toBe('2027-01-01');
    expect(bounds(rangeFilter(date, '2024-02-01', '2024-02-28', 'UTC'))[1]).toBe('2024-02-29');
    expect(bounds(rangeFilter(date, '2024-02-29', '2024-02-29', 'UTC'))).toEqual([
      '2024-02-29',
      '2024-03-01',
    ]);
    expect(bounds(rangeFilter(date, '2025-02-01', '2025-02-28', 'UTC'))[1]).toBe('2025-03-01');
  });

  it('adds no condition for an unset variable, and nothing for none', () => {
    expect(rangeFilter(date, null, '2026-03-31', 'UTC')).toEqual({
      v: 1,
      root: { op: 'and', args: [lt('2026-04-01')] },
    });
    expect(rangeFilter(date, '2026-03-01', null, 'UTC')).toEqual({
      v: 1,
      root: { op: 'and', args: [gte('2026-03-01')] },
    });
    expect(rangeFilter(date, null, null, 'UTC')).toBeUndefined();
  });

  it('counts a value that is no real date as unset', () => {
    for (const bad of ['2025-02-29', '2026-13-01', '2026-3-1', '2026-03-01T00:00:00Z', '', 'x']) {
      expect(rangeFilter(date, bad, null, 'UTC'), bad).toBeUndefined();
    }
  });

  it('puts the block filter root first and the range last, without flattening it', () => {
    const expr = rangeFilter(date, '2026-03-01', '2026-03-31', 'UTC', own);
    expect(expr?.root).toEqual({
      op: 'and',
      args: [own.root, gte('2026-03-01'), lt('2026-04-01')],
    });
    expect(() => parseExpr(expr)).not.toThrow();
    const one = rangeFilter(date, null, '2026-03-31', 'UTC', own);
    expect(one?.root).toEqual({ op: 'and', args: [own.root, lt('2026-04-01')] });
  });

  it('gives the filter as it is when no variable is set', () => {
    expect(rangeFilter(date, null, null, 'UTC', own)).toBe(own);
  });
});

describe('rangeFilter on a date-time field', () => {
  const at = (from: string, to: string, zone: string) =>
    bounds(rangeFilter(dateTime, from, to, zone));

  it('uses midnight in Europe/Amsterdam, in winter and in summer', () => {
    expect(at('2026-01-10', '2026-01-10', 'Europe/Amsterdam')).toEqual([
      '2026-01-09T23:00:00.000Z',
      '2026-01-10T23:00:00.000Z',
    ]);
    expect(at('2026-07-01', '2026-07-31', 'Europe/Amsterdam')).toEqual([
      '2026-06-30T22:00:00.000Z',
      '2026-07-31T22:00:00.000Z',
    ]);
  });

  it('follows the changes of summer time in Europe/Amsterdam', () => {
    // 29 March 2026: 02:00 becomes 03:00, so the day is 23 hours long.
    expect(at('2026-03-29', '2026-03-29', 'Europe/Amsterdam')).toEqual([
      '2026-03-28T23:00:00.000Z',
      '2026-03-29T22:00:00.000Z',
    ]);
    // 25 October 2026: 03:00 becomes 02:00, so the day is 25 hours long.
    expect(at('2026-10-25', '2026-10-25', 'Europe/Amsterdam')).toEqual([
      '2026-10-24T22:00:00.000Z',
      '2026-10-25T23:00:00.000Z',
    ]);
  });

  it('follows the change of summer time in America/New_York', () => {
    expect(at('2026-03-08', '2026-03-08', 'America/New_York')).toEqual([
      '2026-03-08T05:00:00.000Z',
      '2026-03-09T04:00:00.000Z',
    ]);
    expect(at('2026-11-01', '2026-11-01', 'America/New_York')).toEqual([
      '2026-11-01T04:00:00.000Z',
      '2026-11-02T05:00:00.000Z',
    ]);
  });

  it('uses a half-hour offset in Asia/Kolkata', () => {
    expect(at('2026-01-10', '2026-01-10', 'Asia/Kolkata')).toEqual([
      '2026-01-09T18:30:00.000Z',
      '2026-01-10T18:30:00.000Z',
    ]);
  });

  it('starts a day whose midnight is skipped at the change (America/Santiago)', () => {
    // 6 September 2026: 00:00 becomes 01:00, so the day starts at 01:00 (-03:00).
    expect(at('2026-09-05', '2026-09-06', 'America/Santiago')).toEqual([
      '2026-09-05T04:00:00.000Z',
      '2026-09-07T03:00:00.000Z',
    ]);
    expect(at('2026-09-06', '2026-09-06', 'America/Santiago')[0]).toBe('2026-09-06T04:00:00.000Z');
  });

  it('handles the leap day and the end of a year', () => {
    expect(at('2024-02-29', '2024-02-29', 'UTC')).toEqual([
      '2024-02-29T00:00:00.000Z',
      '2024-03-01T00:00:00.000Z',
    ]);
    expect(at('2026-12-31', '2026-12-31', 'Europe/Amsterdam')).toEqual([
      '2026-12-30T23:00:00.000Z',
      '2026-12-31T23:00:00.000Z',
    ]);
  });

  it('reads a zone it does not know as UTC', () => {
    expect(at('2026-01-10', '2026-01-10', 'Not/AZone')).toEqual([
      '2026-01-10T00:00:00.000Z',
      '2026-01-11T00:00:00.000Z',
    ]);
  });

  it('gives a filter the expression parser accepts', () => {
    expect(() =>
      parseExpr(rangeFilter(dateTime, '2026-03-01', '2026-03-31', 'Europe/Amsterdam', own)),
    ).not.toThrow();
  });
});

describe('blockFilter', () => {
  const env = { recordTypes: REPORT_TYPES, timeZone: 'America/New_York' };
  const settings = (fieldId: string) => ({
    typeId: DEAL,
    range: { fieldId, fromVar: 'from', toVar: 'to' },
  });

  it('reads the two page variables and the field type', () => {
    expect(bounds(blockFilter(settings(D.closed), SCOPE, env)?.filter)).toEqual([
      '2026-03-01',
      '2026-04-01',
    ]);
    expect(bounds(blockFilter(settings(D.closedAt), SCOPE, env)?.filter)).toEqual([
      '2026-03-01T05:00:00.000Z',
      '2026-04-01T04:00:00.000Z',
    ]);
    expect(bounds(blockFilter(settings('createdAt'), SCOPE, env)?.filter)[0]).toBe(
      '2026-03-01T05:00:00.000Z',
    );
  });

  it('counts a variable of another type, or a missing one, as unset', () => {
    const scope = { ...SCOPE, vars: { from: 20260301, to: null } };
    expect(blockFilter(settings(D.closed), scope, env)).toEqual({ filter: undefined });
    expect(blockFilter(settings(D.closed), { ...SCOPE, vars: {} }, env)).toEqual({
      filter: undefined,
    });
  });

  it('is null for a field the person cannot see, of another kind, or without types', () => {
    expect(blockFilter(settings(D.margin), SCOPE, env)).toBeNull();
    expect(blockFilter(settings(D.name), SCOPE, env)).toBeNull();
    expect(blockFilter(settings(D.closed), SCOPE, undefined)).toBeNull();
    expect(blockFilter(settings(D.closed), SCOPE, { recordTypes: [], timeZone: 'UTC' })).toBeNull();
  });

  it('gives the own filter alone without a range', () => {
    expect(blockFilter({ typeId: DEAL, filter: own as never }, SCOPE, undefined)).toEqual({
      filter: own,
    });
    expect(blockFilter({ typeId: DEAL }, SCOPE, undefined)).toEqual({ filter: undefined });
  });
});

describe('comparisonRange', () => {
  it('gives the same number of days just before', () => {
    expect(comparisonRange('previousPeriod', '2026-03-01', '2026-03-31')).toEqual({
      from: '2026-01-29',
      to: '2026-02-28',
    });
    expect(comparisonRange('previousPeriod', '2024-03-01', '2024-03-31')).toEqual({
      from: '2024-01-30',
      to: '2024-02-29',
    });
    expect(comparisonRange('previousPeriod', '2026-01-01', '2026-01-01')).toEqual({
      from: '2025-12-31',
      to: '2025-12-31',
    });
  });

  it('gives the same dates a year earlier, 29 February becoming 28', () => {
    expect(comparisonRange('previousYear', '2026-03-01', '2026-03-31')).toEqual({
      from: '2025-03-01',
      to: '2025-03-31',
    });
    expect(comparisonRange('previousYear', '2024-02-01', '2024-02-29')).toEqual({
      from: '2023-02-01',
      to: '2023-02-28',
    });
    expect(comparisonRange('previousYear', '2024-02-29', '2024-03-01')).toEqual({
      from: '2023-02-28',
      to: '2023-03-01',
    });
  });

  it('is null without two real dates in order', () => {
    for (const kind of ['previousPeriod', 'previousYear'] as const) {
      expect(comparisonRange(kind, null, '2026-03-31')).toBeNull();
      expect(comparisonRange(kind, '2026-03-01', null)).toBeNull();
      expect(comparisonRange(kind, '2026-04-01', '2026-03-31')).toBeNull();
      expect(comparisonRange(kind, '2025-02-29', '2025-03-31')).toBeNull();
    }
  });
});

describe('periodOf', () => {
  it('gives every initial period of a day in May', () => {
    const today = '2026-05-15';
    expect(periodOf('thisMonth', today)).toEqual({ from: '2026-05-01', to: '2026-05-31' });
    expect(periodOf('lastMonth', today)).toEqual({ from: '2026-04-01', to: '2026-04-30' });
    expect(periodOf('thisQuarter', today)).toEqual({ from: '2026-04-01', to: '2026-06-30' });
    expect(periodOf('lastQuarter', today)).toEqual({ from: '2026-01-01', to: '2026-03-31' });
    expect(periodOf('thisYear', today)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(periodOf('lastYear', today)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    expect(periodOf('last12Months', today)).toEqual({ from: '2025-05-16', to: '2026-05-15' });
    expect(periodOf('none', today)).toBeNull();
  });

  it('crosses into the year before in January and the first quarter', () => {
    expect(periodOf('lastMonth', '2026-01-31')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(periodOf('lastQuarter', '2026-02-10')).toEqual({
      from: '2025-10-01',
      to: '2025-12-31',
    });
    expect(periodOf('thisQuarter', '2026-12-31')).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
    });
  });

  it('handles February in a leap year', () => {
    expect(periodOf('thisMonth', '2024-02-10')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(periodOf('lastMonth', '2024-03-31')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(periodOf('last12Months', '2024-02-29')).toEqual({
      from: '2023-03-01',
      to: '2024-02-29',
    });
  });

  it('is null for a today that is no real date', () => {
    for (const p of REPORT_PERIODS) expect(periodOf(p, '2026-02-30')).toBeNull();
  });
});

describe('withInitialPeriods', () => {
  const params = (items: unknown[]) => node('report.params', { items });
  const period = (initial: string, fromVar = 'from', toVar = 'to') => ({
    kind: 'period',
    fromVar,
    toVar,
    initial,
  });
  const page = (...children: BlockNode[]): BlockNode =>
    node('layout.stack', {}, { children: [node('layout.box', {}, { children })] });

  it('sets both variables of a period when both are null, in nested nodes and slots', () => {
    const root = node(
      'layout.stack',
      {},
      {
        children: [params([period('thisMonth')])],
        slots: { side: [params([period('lastYear', 'a', 'b')])] },
      },
    );
    const vars = { from: null, to: null, a: null, b: null, other: 'x' };
    expect(withInitialPeriods(root, vars, '2026-05-15')).toEqual({
      from: '2026-05-01',
      to: '2026-05-31',
      a: '2025-01-01',
      b: '2025-12-31',
      other: 'x',
    });
    expect(vars.from).toBeNull();
  });

  it('passes over a period one of whose variables the page does not declare', () => {
    const root = page(params([period('thisYear'), period('lastYear', 'a', 'b')]));
    const lastYear = { a: '2025-01-01', b: '2025-12-31' };
    expect(withInitialPeriods(root, {}, '2026-05-15')).toEqual({});
    const ones: Record<string, null>[] = [{ from: null }, { to: null }];
    for (const one of ones) {
      const vars = { ...one, a: null, b: null };
      expect(withInitialPeriods(root, vars, '2026-05-15')).toEqual({ ...one, ...lastYear });
    }
    // Not declared either when another object up the chain has the name.
    const inherited = Object.create({ from: null, to: null });
    expect(Object.keys(withInitialPeriods(root, inherited, '2026-05-15'))).toEqual([]);
  });

  it('keeps the variables when either is set', () => {
    const root = page(params([period('thisMonth')]));
    expect(withInitialPeriods(root, { from: '2020-01-01', to: null }, '2026-05-15')).toEqual({
      from: '2020-01-01',
      to: null,
    });
    expect(withInitialPeriods(root, { from: null, to: '2020-01-01' }, '2026-05-15')).toEqual({
      from: null,
      to: '2020-01-01',
    });
  });

  it('leaves a period alone when the request sent one of its variables, empty ones too', () => {
    const root = page(params([period('thisMonth'), period('lastYear', 'a', 'b')]));
    const vars = { from: null, to: null, a: null, b: null };
    const lastYear = { a: '2025-01-01', b: '2025-12-31' };
    // "All time": both sent as empty. The other period, of which nothing was sent, starts as set.
    expect(withInitialPeriods(root, vars, '2026-05-15', ['from', 'to'])).toEqual({
      from: null,
      to: null,
      ...lastYear,
    });
    // One of the two, empty or a date: both stay as they are.
    for (const sent of [['from'], ['to']]) {
      expect(withInitialPeriods(root, vars, '2026-05-15', sent)).toMatchObject({
        from: null,
        to: null,
      });
    }
    expect(
      withInitialPeriods(root, { ...vars, to: '2020-12-31' }, '2026-05-15', ['to']),
    ).toMatchObject({ from: null, to: '2020-12-31' });
    // Nothing sent, or other names only: as without the argument.
    const started = withInitialPeriods(root, vars, '2026-05-15');
    expect(started).toEqual({ from: '2026-05-01', to: '2026-05-31', ...lastYear });
    for (const sent of [[], ['owner']]) {
      expect(withInitialPeriods(root, vars, '2026-05-15', sent)).toEqual(started);
    }
  });

  it('passes over none, other items, other blocks and names a page cannot declare', () => {
    const root = page(
      params([
        period('none'),
        { kind: 'text', var: 'from' },
        period('nope', 'c', 'd'),
        period('thisMonth', '__proto__', 'e'),
        null,
      ]),
      node('report.table', { items: [period('thisMonth', 'g', 'h')] }),
      node('report.params', { items: 'no' }),
    );
    const vars = { from: null, to: null };
    const out = withInitialPeriods(root, vars, '2026-05-15');
    expect(out).toEqual({ from: null, to: null });
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  });

  it('takes no period from a tab whose feature the tenant lacks', () => {
    const root = node(
      'tabs',
      { tabs: [{ id: 'on' }, { id: 'off', feature: 'records.pdf' }] },
      {
        slots: {
          on: [params([period('thisYear', 'a', 'b')])],
          off: [params([period('thisMonth')])],
        },
      },
    );
    const year = { a: '2026-01-01', b: '2026-12-31' };
    const none = { from: null, to: null, a: null, b: null };
    expect(withInitialPeriods(root, none, '2026-05-15', [], [])).toEqual({ ...none, ...year });
    expect(withInitialPeriods(root, none, '2026-05-15', [], ['records.pdf'])).toEqual({
      ...year,
      from: '2026-05-01',
      to: '2026-05-31',
    });
  });
});
