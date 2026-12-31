// The share of the budget for lead finding (design 4.2, Q39.108): arithmetic over facts.
import type { ShareFacts, ShareRule } from './types.ts';

/** The defaults of the table; staff own the numbers (`finder_defaults`, key `share_rule`). */
export const SHARE_RULE: ShareRule = {
  businessesBp: 4000,
  bothBp: 2000,
  aiBp: 1000,
  minPlaces: 200,
  minApproaches: 40,
};

interface Share {
  shareBp: number;
  minor: number;
  rule: number | string;
}

const none = (rule: number | string): Share => ({ shareBp: 0, minor: 0, rule });

/** Basis points cut to 0…10,000, whole; not a number counts as 0. */
const basisPoints = (bp: number): number => Math.floor(Math.min(10000, Math.max(0, bp))) || 0;

/** A safe integer of 0 or more, else 0. */
const whole = (value: number): bigint =>
  BigInt(Number.isSafeInteger(value) && value > 0 ? value : 0);

/** The rows of the table, first match wins: the share in basis points, or why there is none. */
function tableOf(facts: ShareFacts, rule: ShareRule): { bp: number; rule: number } | Share {
  if (facts.channels.length === 0) return none(1);
  if (facts.staffBp !== null) return { bp: facts.staffBp, rule: 2 };
  if (facts.sellsTo === 'households') return none(3);
  if (!(facts.openCountries > 0)) return none(4);
  if (!(facts.matching >= rule.minPlaces)) return none(5);
  const businesses = facts.sellsTo === 'businesses';
  const base = facts.measuredBp ?? (businesses ? rule.businessesBp : rule.bothBp);
  if (!facts.confirmedByStaff) return { bp: Math.min(base, rule.aiBp), rule: 8 };
  return { bp: base, rule: businesses ? 6 : 7 };
}

/** How much of a month's budget is for lead finding, in minor units. */
export function shareOf(facts: ShareFacts, rule: ShareRule): Share {
  // Before every row, staff's too: rule 1 would ask a tenant that does not run for a mailbox.
  if (!facts.running) return none('not_running');
  const row = tableOf(facts, rule);
  if (!('bp' in row)) return row;

  const shareBp = basisPoints(row.bp);
  const price = whole(facts.priceMinor);
  // BigInt: budget × basis points and capacity × price can pass 2^53; the division rounds down.
  let amount = (whole(facts.monthBudgetMinor) * BigInt(shareBp)) / BigInt(10000);
  let applied: number | string = row.rule;
  const most = whole(facts.monthCapacity) * price;
  if (amount > most) {
    amount = most;
    applied = 'capacity';
  }
  if (price === BigInt(0) || amount < BigInt(rule.minApproaches) * price) return none('too_small');
  return {
    shareBp: amount === BigInt(0) ? 0 : shareBp,
    minor: Number(amount),
    rule: applied,
  };
}
