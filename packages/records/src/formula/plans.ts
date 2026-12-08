// `planFormula`: a formula text checked for one purpose (docs/design/part-07.md 4.4;
// docs/FORMULAS.md "Purposes", "Money rounding"). Server-only: it loads the parser.
import type { CheckOptions, FormulaIssue, FType, Plan } from '@erp/formula';
import { checkFormula } from '@erp/formula/check';
import { parseFormula } from '@erp/formula/parse';
import type { SchemaView } from '../contract.ts';
import { type FormulaEnvOptions, formulaEnv } from './env.ts';

export const FORMULA_PURPOSES = [
  'computed',
  'default',
  'showWhen',
  'rule',
  'condition',
  'value',
] as const;
export type FormulaPurpose = (typeof FORMULA_PURPOSES)[number];

type PurposeRule = {
  allow: { volatile: boolean; cross: boolean; rollup: boolean };
  moneyRound: boolean;
  /** A fixed result type. */
  expect?: FType;
};

const EVERYTHING = { volatile: true, cross: true, rollup: true };
const OWN_AND_VOLATILE = { volatile: true, cross: false, rollup: false };
const NO_ROLLUP = { volatile: true, cross: true, rollup: false };

/** What each purpose allows (design 4.4). */
export const PURPOSE_RULES: ReadonlyMap<FormulaPurpose, Readonly<PurposeRule>> = new Map<
  FormulaPurpose,
  PurposeRule
>([
  ['computed', { allow: EVERYTHING, moneyRound: true }],
  ['default', { allow: OWN_AND_VOLATILE, moneyRound: true }],
  ['showWhen', { allow: OWN_AND_VOLATILE, moneyRound: false, expect: 'boolean' }],
  ['rule', { allow: EVERYTHING, moneyRound: false, expect: 'boolean' }],
  ['condition', { allow: NO_ROLLUP, moneyRound: false, expect: 'boolean' }],
  ['value', { allow: NO_ROLLUP, moneyRound: false }],
]);

export interface PlanFormulaOptions extends FormulaEnvOptions {
  /** The result type for `computed`, `default` and `value` (a field's type); the boolean
   * purposes always expect a boolean. */
  expect?: FType;
}

export type PlanFormulaResult = { ok: true; plan: Plan } | { ok: false; issues: FormulaIssue[] };

/** Parses `src` and checks it on record type `typeId` with the rules of `purpose`. */
export function planFormula(
  schema: SchemaView,
  typeId: string,
  src: string,
  purpose: FormulaPurpose,
  opts: PlanFormulaOptions = {},
): PlanFormulaResult {
  const rule = PURPOSE_RULES.get(purpose);
  if (rule === undefined) throw new Error(`planFormula: unknown purpose ${String(purpose)}`);
  const { expect, ...envOpts } = opts;
  const env = formulaEnv(schema, typeId, envOpts);
  const parsed = parseFormula(src);
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  const check: CheckOptions = {
    allow: { ...rule.allow },
    moneyRound: rule.moneyRound,
    textLength: src.length,
  };
  const want = rule.expect ?? expect;
  if (want !== undefined) check.expect = want;
  return checkFormula(parsed.ast, env, check);
}
