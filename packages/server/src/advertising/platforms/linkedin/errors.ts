// What an error of LinkedIn means beyond its class (Q41.1590, Q41.1597). null: the core's own rule for
// the class holds.
import type { WireError } from '@erp/ads-wire-linkedin';

/** They send a daily budget, which LinkedIn can find too low. */
const WITH_BUDGET: ReadonlySet<string> = new Set(['createAdGroup', 'setBudget']);

/** They need a right of their own, so a refusal can mean that this one right is missing. */
const OWN_RIGHT: ReadonlySet<string> = new Set([
  'listLeads',
  'listLeadForms',
  'createLeadForm',
  'listConversions',
  'createConversion',
  'sendResults',
  'tieConversion',
]);

/** `plan_limit`: the plan asks for less than LinkedIn takes. `not_the_account`: it says nothing about the account. */
export function verdictOf(
  error: WireError,
  operation: string,
): { kind: 'plan_limit' } | { kind: 'not_the_account' } | null {
  if (error.code === 'FIELD_VALUE_TOO_LOW' && WITH_BUDGET.has(operation)) {
    return { kind: 'plan_limit' };
  }
  if (error.class === 'permission' && OWN_RIGHT.has(operation)) return { kind: 'not_the_account' };
  return null;
}
