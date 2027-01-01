// Calculated columns of `report.table` (design part 10, 2.24 and 4.3): formulas of the formula
// language over the measures of one row, never over records, so no permission question arises.
// The only file of packages/print/src that loads the formula parser and checker
// (`.dependency-cruiser.cjs`, `print-parser-only-in-report-calc`): no settings half, no block
// of the shell and not `@erp/print/report/screen` loads them. The plans are evaluated and
// written by ./calc-eval.ts, whose names this file passes on.
import { type CheckResult, checkFormula } from '@erp/formula/check';
import { parseFormula } from '@erp/formula/parse';
import {
  type CalcMeasure,
  type CalculatedFormat,
  measureType,
  type PlannedCalculated as Planned,
} from './calc-eval.ts';
import type { TableCalculated } from './settings/table.ts';

export {
  type CalcCtx,
  type CalcMeasure,
  type CalcPlan,
  type CalcRow,
  type CalculatedFormat,
  type CalcValue,
  calculatedCell,
  calculatedText,
  evalCalculated,
  invalidCount,
} from './calc-eval.ts';

export type CalcIssue = Extract<CheckResult, { ok: false }>['issues'][number];
/** One planned calculated column: a plan, or the checker's issues (then no plan). */
export type PlannedCalculated = Planned<CalcIssue>;
type TypeEnv = Parameters<typeof checkFormula>[1];
type CheckOptions = NonNullable<Parameters<typeof checkFormula>[2]>;
type FType = NonNullable<CheckOptions['expect']>;

export interface PlanCalculatedOptions {
  /**
   * Allows the volatile functions (`NOW()`, `TODAY()`, `CURRENT_USER()`); off by default, so a
   * column gives the same value on screen and on paper. Print never passes it.
   */
  volatile?: boolean;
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
