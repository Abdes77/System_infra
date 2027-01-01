// Ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/scenarios/oracle.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own
// code), made domain-free: the decision rule is the caller's own `decide` (the source called its
// production scoring with resolved settings), facts are plain values by key, and the source's
// special cases (spam categories, a photo count) are left to the caller's rule and signals.
//
// The outcome oracle: what the caller's own rule decides for a customer whose true facts are
// known. The expected outcome of a scenario is computed, not written by hand, so it cannot drift
// from the rule or from a settings profile.
//
// A conversation does not record exactly the customer's facts: the bot may learn every fact the
// persona is willing to give or only the ones that are required, and it may or may not notice a
// signal the customer gives. Each of those is a legitimate record of the same customer, so the
// oracle evaluates all of them and returns every outcome the rule gives. For most scenarios that
// is a single outcome.
import { own } from '../own.ts';
import type { PersonaInstance, Truth } from '../types.ts';

/** What a bot recorded about a customer, by fact key. */
export type Facts = Readonly<Record<string, string | number | boolean>>;

/** The caller's own decision rule: the outcome for a record of facts, or null for none. */
export type Decide = (facts: Facts) => string | null;

export interface OracleOptions {
  /** Fact keys a minimal record holds (with the customer's volunteered keys). Default: none. */
  readonly required?: readonly string[];
}

/** The facts a bot that learned `keys` from this customer would hold; unknown values are left out. */
export function factsFromTruth(
  truth: Truth,
  keys: readonly string[],
): Record<string, string | number | boolean> {
  // `fromEntries`, not assignment: a key named `__proto__` stays an own key.
  return Object.fromEntries(
    keys.flatMap((key) => {
      const value = own(truth, key);
      return value === null || value === undefined ? [] : [[key, value] as const];
    }),
  );
}

/**
 * Every outcome the rule gives for this customer, across the records a bot may keep: the full
 * record, the minimal one, the full one with each possible signal noticed, and `null` when the
 * persona accepts no decision too. Undefined when the outcome is not what the scenario is about.
 */
export function expectedOutcomes(
  instance: PersonaInstance,
  decide: Decide,
  options: OracleOptions = {},
): (string | null)[] | undefined {
  if (instance.expect.outcomes === 'any') return undefined;
  const required = new Set(options.required ?? []);
  const volunteered = new Set(instance.volunteered ?? []);
  const outcomes = new Set<string | null>();
  const full = factsFromTruth(instance.truth, instance.revealed);
  const minimal = factsFromTruth(
    instance.truth,
    instance.revealed.filter((key) => required.has(key) || volunteered.has(key)),
  );
  outcomes.add(decide(full));
  outcomes.add(decide(minimal));
  for (const signal of instance.possibleSignals) outcomes.add(decide({ ...full, [signal]: true }));
  if (instance.expect.outcomes === 'oracle_or_none') outcomes.add(null);
  return [...outcomes];
}
