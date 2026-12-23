// Why a request for an account waits (autobuild/specs/TADM/SPEC.md Q41.1220): the reasons in the
// order of the spec. Which of them hold is read elsewhere; here only which one is named. Pure.

/** The first that holds is the `reason` of a request in `waiting`. */
export const REQUEST_REASONS = [
  'not_started',
  'stopped',
  'shut',
  'details',
  'trade_check',
  'trade_value',
  'identity',
  'funds',
  'manager',
  'old_account',
  'billing',
  'mistake',
  'unclear',
  'by_hand',
  'quota',
  'slot',
] as const;
export type RequestReason = (typeof REQUEST_REASONS)[number];

/** Only a person's answer ends these; every other one ends by itself when its cause is gone. */
export const HAND_REASONS: readonly RequestReason[] = ['manager', 'billing', 'mistake', 'unclear'];

/** For each reason whether it holds now. */
export type ReasonFacts = Readonly<Record<RequestReason, boolean>>;

export const isRequestReason = (value: unknown): value is RequestReason =>
  (REQUEST_REASONS as readonly unknown[]).includes(value);

/**
 * The first reason that holds, or null when none does. A fact that is not a boolean throws: what
 * was not looked at must never read as "does not hold".
 */
export function firstReason(facts: ReasonFacts): RequestReason | null {
  for (const reason of REQUEST_REASONS) {
    if (typeof facts[reason] !== 'boolean') throw new TypeError(`no fact for ${reason}`);
  }
  return REQUEST_REASONS.find((reason) => facts[reason]) ?? null;
}
