// What may only refuse (Q41.1151): the checks later tracks add to the claim, asked after the guard has
// allowed the change. They can hold it back, never let it through and never touch what lowers spending: a
// pause, a removal or a lower cap, budget or end day that waited for somebody's check would let money run.
import type { SpendEffect } from '@erp/ads';
import type { TenantWriteTx } from '@erp/db';
import type { AdsAccountRow } from '../accounts/rows.ts';
import type { AdsAlarmAt } from '../core/alarm.ts';
import { mistakeLine } from '../core/mistake.ts';
import { type ChangeRow, isSafety, WAIT_REASONS, type WaitReason } from './journal.ts';

export type ClaimHold =
  | { state: 'waiting'; reason: WaitReason; nextAt: string }
  | { state: 'refused'; code: string };

export interface ClaimCheckInput {
  tx: TenantWriteTx;
  change: ChangeRow;
  account: AdsAccountRow;
  /** `effectOfChange` of the claim: a cap above what the one in force leaves, or beside one nobody knows,
   *  is `raises`, a lower one `lowers`. */
  effect: SpendEffect;
  now: string;
}

export interface ClaimCheck {
  /** A name of ours, for the log. */
  name: string;
  /** `raises`: only what raises spending. `all_but_lowering`: also what does neither, such as a create. */
  asks: 'raises' | 'all_but_lowering';
  /**
   * Null: nothing against it. It runs in the claim's transaction under its locks: it reads this tenant's
   * rows, writes and locks nothing and makes no request. A reason of its own is a line in `WAIT_REASONS`.
   */
  check(input: ClaimCheckInput): Promise<ClaimHold | null>;
}

/** Asked in this order; the first answer ends it. A later track adds its check here, one a line. */
export const CLAIM_CHECKS: readonly ClaimCheck[] = [];

/** Whether a check is asked about this change. */
export function isAsked(
  asks: ClaimCheck['asks'],
  { change, effect }: Pick<ClaimCheckInput, 'change' | 'effect'>,
): boolean {
  // By the action too, whatever effect was worked out: no mistake there may hold a pause back.
  if (effect === 'lowers' || isSafety(change) || isPause(change)) return false;
  return asks === 'all_but_lowering' || effect !== 'neither';
}

function isPause({ action }: Pick<ChangeRow, 'action'>): boolean {
  if (action === null || typeof action !== 'object' || Array.isArray(action)) return false;
  return (
    action.kind === 'set_status' && (action.status === 'paused' || action.status === 'removed')
  );
}

const CODE = /^[a-z][a-z0-9_]{0,59}$/;

/** A hold the journal can take. */
const isHold = (hold: ClaimHold): boolean =>
  hold.state === 'waiting'
    ? WAIT_REASONS.includes(hold.reason) && !Number.isNaN(Date.parse(hold.nextAt))
    : hold.state === 'refused' && CODE.test(hold.code);

/** After how long a change is claimed again whose check failed. */
const FAILED_AGAIN_MS = 10 * 60_000;

/**
 * A check threw, or answered what is neither null nor a hold. The claim's transaction ends with it: after a
 * failed statement it could not be committed anyway. The claim then writes `hold` in a transaction of its
 * own, so that the change waits and is not tried again at once, and after that commit raises the alarm:
 * `adsAlarm('our_mistake', error.at)`. Here, under the claim's locks, only the line is written.
 */
export class ClaimCheckError extends Error {
  readonly hold: Extract<ClaimHold, { state: 'waiting' }>;
  readonly at: AdsAlarmAt;
  constructor(check: string, now: string, at: AdsAlarmAt, cause: unknown) {
    super(`a check of the claim failed: ${check}`, { cause });
    this.name = 'ClaimCheckError';
    this.at = at;
    const nextAt = new Date(Date.parse(now) + FAILED_AGAIN_MS).toISOString();
    this.hold = { state: 'waiting', reason: 'check_failed', nextAt };
  }
}

/**
 * The first hold of `checks`, or null: nobody has anything against the change. Throws `ClaimCheckError` for
 * a check that failed: a change nobody could judge never passes.
 */
export async function askChecks(
  input: ClaimCheckInput,
  checks: readonly ClaimCheck[] = CLAIM_CHECKS,
): Promise<ClaimHold | null> {
  const { tx, change, now } = input;
  for (const one of checks) {
    if (!isAsked(one.asks, input)) continue;
    try {
      const hold = await one.check(input);
      if (hold === null) continue;
      if (!isHold(hold)) throw new TypeError('no answer of a check');
      return hold;
    } catch (error) {
      const ids = { tenantId: tx.tenantId, accountId: change.account_id, changeId: change.id };
      const at = { ...ids, platform: input.account.platform };
      mistakeLine('claim_check', { ...at, code: one.name }, error);
      throw new ClaimCheckError(one.name, now, at, error);
    }
  }
  return null;
}
