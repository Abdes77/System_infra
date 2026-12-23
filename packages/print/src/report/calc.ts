// Calculated columns of `report.table` (design part 10, 2.24 and 4.3): formulas of the formula
// language over the measures of one row, never over records, so no permission question arises.
// The only file of packages/print/src that loads the formula parser and checker
// (`.dependency-cruiser.cjs`, `print-parser-only-in-report-calc`): no settings half and no block
// of the shell loads them through `@erp/print`.
import { type CheckResult, checkFormula } from '@erp/formula/check';
import {
  evaluatePlan,
  fromJsNumber,
  fromMinor,
  roundMoney,
  toJsNumber,
  toMinor,
} from '@erp/formula/eval';
import { parseFormula } from '@erp/formula/parse';
import { formatNumber, minorDigits } from '../format.ts';
import type { XlsxCell } from '../model.ts';
import type { PrintCtx, PrintMeasureValue, PrintMoneyTotal } from '../walk.ts';
import { isMoneyList, moneyCell, type ReportField } from './common.ts';
import type { TableCalculated } from './settings/table.ts';

// The formula types this file needs, taken from the three entries it imports (the root entry of
// `@erp/formula` is not one of print's dependency lines).
export type CalcPlan = Extract<CheckResult, { ok: true }>['plan'];
export type CalcIssue = Extract<CheckResult, { ok: false }>['issues'][number];
type TypeEnv = Parameters<typeof checkFormula>[1];
type CheckOptions = NonNullable<Parameters<typeof checkFormula>[2]>;
type FType = NonNullable<CheckOptions['expect']>;
type EvalContext = Parameters<typeof evaluatePlan>[1];
type FValue = NonNullable<ReturnType<typeof evaluatePlan>['value']>;
type Money = { amount: Parameters<typeof toJsNumber>[0]; currency: string };

export type CalculatedFormat = TableCalculated['format'];

/**
 * A measure of the row as a calculated column sees it: its key, its function and its field as
 * the person sees it (`undefined` for a count, or a field the person cannot see when `hidden`).
 */
export interface CalcMeasure {
  key: string;
  fn: 'count' | 'sum' | 'avg';
  field?: Pick<ReportField, 'type'> | undefined;
  hidden?: boolean | undefined;
}

/** One planned calculated column: a plan, or the issues (then no plan). */
export interface PlannedCalculated {
  key: string;
  format: CalculatedFormat;
  plan: CalcPlan | null;
  issues: CalcIssue[];
}

export interface PlanCalculatedOptions {
  /**
   * Allows the volatile functions (`NOW()`, `TODAY()`, `CURRENT_USER()`); off by default, so a
   * column gives the same value on screen and on paper. Print never passes it.
   */
  volatile?: boolean;
}

/** The variable type of a measure: `money` for a sum or average of a money field, else number. */
function measureType(m: CalcMeasure): FType | undefined {
  if (m.hidden) return undefined;
  if (m.fn !== 'count' && m.field?.type === 'money') return 'money';
  return 'number';
}

/** The type environment of a row: the measure keys as value variables, nothing else. */
function rowEnv(measures: readonly CalcMeasure[]): TypeEnv {
  const types = new Map<string, FType>();
  for (const m of measures) {
    const type = measureType(m);
    if (type !== undefined && !types.has(m.key)) types.set(m.key, type);
  }
  return {
    field: () => undefined,
    reverse: () => undefined,
    variable: (name) => types.get(name),
  };
}

const EXPECT: Record<CalculatedFormat, FType> = {
  number: 'number',
  percent: 'number',
  money: 'money',
};

/**
 * Parses and checks each calculated column against the measures of a row (design 2.24): the
 * measure keys are value variables (`number`, or `money` for a sum or average of a money field;
 * a measure over a field the person cannot see is no name), no field, no relation, no record
 * variable, no rollup and no volatile function; the result is a number (`number`, `percent`) or
 * money (`money`). A column with issues has no plan.
 */
export function planCalculated(
  calculated: readonly TableCalculated[],
  measures: readonly CalcMeasure[],
  opts: PlanCalculatedOptions = {},
): PlannedCalculated[] {
  const env = rowEnv(measures);
  return calculated.map((c) => {
    const parsed = parseFormula(c.formula);
    if (!parsed.ok) return { key: c.key, format: c.format, plan: null, issues: parsed.issues };
    const checked = checkFormula(parsed.ast, env, {
      expect: EXPECT[c.format],
      allow: { volatile: opts.volatile === true, cross: false, rollup: false },
      textLength: c.formula.length,
    });
    return checked.ok
      ? { key: c.key, format: c.format, plan: checked.plan, issues: [] }
      : { key: c.key, format: c.format, plan: null, issues: checked.issues };
  });
}

/** The number of planned columns with issues. */
export const invalidCount = (planned: readonly PlannedCalculated[]): number =>
  planned.filter((p) => p.plan === null).length;

/** The value of a calculated cell: a number, money in minor units, or empty. */
export type CalcValue = number | PrintMoneyTotal | null;

/** The measure values of one row, by measure key. */
export type CalcRow = Readonly<Record<string, PrintMeasureValue | undefined>>;

/** What the evaluation reads from the print context: the instant, the day, the zone, the user. */
export type CalcCtx = Pick<PrintCtx, 'scope' | 'timeZone'>;

/** A money measure as a formula value: exactly one currency, its minor units as an amount. */
function moneyVar(value: PrintMeasureValue | undefined): Money | null {
  if (!isMoneyList(value) || value.length !== 1) return null;
  const [m] = value as [PrintMoneyTotal];
  const digits = minorDigits(m.currency);
  if (Number.isSafeInteger(m.amount)) return fromMinor(m.amount, m.currency, digits);
  // An average in minor units has a fraction: the same conversion without the whole-number step.
  const amount = fromJsNumber(m.amount);
  if ('error' in amount) return null;
  return { amount: amount.div(10 ** digits), currency: m.currency };
}

function numberVar(value: PrintMeasureValue | undefined): FValue | null {
  if (typeof value !== 'number') return null;
  const d = fromJsNumber(value);
  return 'error' in d ? null : d;
}

const today = (now: string): string => now.slice(0, 10);

/**
 * Evaluates each planned column on one row: `vars` are the row's measures (numbers as decimals,
 * a money measure as money when it has exactly one currency, else empty). An error, an empty
 * result or a column with issues gives `null`. Money comes back rounded to the currency's digits
 * in minor units, as the totals give it.
 */
export function evalCalculated(
  planned: readonly PlannedCalculated[],
  measures: readonly CalcMeasure[],
  row: CalcRow,
  ctx: CalcCtx,
): CalcValue[] {
  const vars: Record<string, FValue | null> = {};
  for (const m of measures) {
    if (Object.hasOwn(vars, m.key)) continue;
    const type = measureType(m);
    if (type === undefined) continue;
    vars[m.key] = type === 'money' ? moneyVar(row[m.key]) : numberVar(row[m.key]);
  }
  const now = new Date(ctx.scope.now);
  const evalCtx: EvalContext = {
    field: () => null,
    vars,
    now,
    today: ctx.scope.today ?? today(ctx.scope.now),
    timeZone: ctx.timeZone,
    userId: ctx.scope.user.id,
    currencyDigits: minorDigits,
  };
  return planned.map((p) => {
    if (p.plan === null) return null;
    const result = evaluatePlan(p.plan, evalCtx);
    if (result.error !== undefined || result.value === null) return null;
    return resultValue(p.format, result.value);
  });
}

function resultValue(format: CalculatedFormat, value: FValue): CalcValue {
  if (format === 'money') {
    if (typeof value !== 'object' || value === null || !('currency' in value)) return null;
    const digits = minorDigits(value.currency);
    const minor = toMinor(roundMoney(value, digits), digits);
    return minor === undefined ? null : { amount: minor, currency: value.currency };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value) || 'ms' in value) {
    return null;
  }
  if ('currency' in value) return null;
  const n = toJsNumber(value);
  return Number.isFinite(n) ? n : null;
}

/** Numbers and percentages on paper: at most two decimals (the sheet keeps the whole number). */
const PAPER_DECIMALS = 2;
const paperRound = (n: number) => Number(n.toFixed(PAPER_DECIMALS));

/**
 * A calculated value on paper: a number as a number, money as money, a percentage as the value
 * times 100 with `%`; an empty value as the paper's empty text. A column with issues prints ''.
 */
export function calculatedText(ctx: PrintCtx, column: PlannedCalculated, value: CalcValue): string {
  if (column.plan === null) return '';
  if (value === null)
    return ctx.format({ type: column.format === 'money' ? 'money' : 'number' }, null);
  if (typeof value !== 'number') return ctx.format({ type: 'money' }, value);
  if (column.format === 'percent') return `${formatNumber(paperRound(value * 100), ctx.lang)}%`;
  return ctx.format({ type: 'number' }, paperRound(value));
}

/** A calculated value as a cell: numbers as numbers (a percentage times 100), money as money. */
export function calculatedCell(column: PlannedCalculated, value: CalcValue): XlsxCell {
  if (column.plan === null || value === null) return null;
  if (typeof value !== 'number') return moneyCell(value);
  return column.format === 'percent' ? value * 100 : value;
}
