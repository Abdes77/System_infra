// The evaluation half of the calculated columns of `report.table` (design part 10, 2.24): the
// planned columns, their values on one row and how a value is written. No parser and no checker
// here (`./calc.ts` plans), so a page draws a table through `./screen-entry.ts` without them.
import {
  evaluatePlan,
  fromJsNumber,
  fromMinor,
  roundMoney,
  toJsNumber,
  toMinor,
} from '@erp/formula/eval';
import { formatNumber, minorDigits } from '../format.ts';
import type { XlsxCell } from '../model.ts';
import type { PrintCtx, PrintMeasureValue, PrintMoneyTotal } from '../walk.ts';
import { isMoneyList, moneyCell, type ReportField } from './common.ts';
import type { TableCalculated } from './settings/table.ts';

// The formula types this file needs, taken from the one entry it imports (the root entry of
// `@erp/formula` is not one of print's dependency lines).
export type CalcPlan = Parameters<typeof evaluatePlan>[0];
type EvalContext = Parameters<typeof evaluatePlan>[1];
type FValue = NonNullable<ReturnType<typeof evaluatePlan>['value']>;
type Money = { amount: Parameters<typeof toJsNumber>[0]; currency: string };

export type CalculatedFormat = TableCalculated['format'];

/** An issue of a formula as the checker gives it (`CalcIssue` of ./calc.ts is the exact type). */
export interface PlanIssue {
  code: string;
  from: number;
  to: number;
  name?: string;
}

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
export interface PlannedCalculated<I extends PlanIssue = PlanIssue> {
  key: string;
  format: CalculatedFormat;
  plan: CalcPlan | null;
  issues: I[];
}

/** The variable type of a measure: `money` for a sum or average of a money field, else number. */
export function measureType(m: CalcMeasure): 'money' | 'number' | undefined {
  if (m.hidden) return undefined;
  if (m.fn !== 'count' && m.field?.type === 'money') return 'money';
  return 'number';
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
