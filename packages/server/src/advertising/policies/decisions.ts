// What the parts of a day share: how a row of the answer is built, which figures it keeps, and the one
// order of the rows. Pure.
import type { DayDecision, Finding, Outcome } from './day.ts';
import { POLICY_KEYS, type PolicyKey } from './types.ts';

/** Order by code units, the same on every machine. */
export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** To the 6 decimals every figure is kept with. */
export const rounded = (value: number): number => Math.round(value * 1e6) / 1e6;

/** A row that changes nothing, but for what `more` names. */
export function rowOf(
  policyKey: DayDecision['policyKey'],
  subjectId: string,
  outcome: Outcome,
  more: Partial<DayDecision> = {},
): DayDecision {
  const none = { proposal: null, refresh: null, alarm: null, figures: {} };
  return { policyKey, subjectId, outcome, ...none, ...more };
}

/** The numbers and texts of a finding, all or the named ones; what is not known is left out. */
export function figuresFrom(
  vars: Finding['vars'],
  names: readonly string[] = Object.keys(vars),
): DayDecision['figures'] {
  const figures: DayDecision['figures'] = {};
  for (const name of names) {
    const value = vars[name];
    if (typeof value === 'number') figures[name] = rounded(value);
    else if (typeof value === 'string') figures[name] = value;
  }
  return figures;
}

/** Pauses and cuts, raises and starts, blocked words, then what changes nothing. */
function rankOf({ proposal }: DayDecision): number {
  if (!proposal) return 3;
  if (proposal.do === 'block_term') return 2;
  if (proposal.do === 'set_budget') return proposal.toMinor < proposal.fromMinor ? 0 : 1;
  return proposal.do === 'pause' ? 0 : 1;
}

/** A pause or a cut. */
export const isLowering = (row: DayDecision): boolean => rankOf(row) === 0;

export const ruleOrder = ({ policyKey }: DayDecision): number =>
  POLICY_KEYS.indexOf(policyKey as PolicyKey);

/** The order of the rows of a day: by what they do, then by rule, then by subject. */
export const inOrder = (a: DayDecision, b: DayDecision): number =>
  rankOf(a) - rankOf(b) || ruleOrder(a) - ruleOrder(b) || byText(a.subjectId, b.subjectId);
