// Going on with the next offer (TOF1S09b, docs/design/part-42.md 4.3): the choice of the billing user,
// while the present offer runs and in the read-only time after it, and once a plan has ended, until its data is
// being removed (TOF3S10, Q42.306): then it is the offer that plan names. Everything the company has stays; plan,
// offer and end are those of the next one.
//
// One transaction on one connection, in the order of the header of migration 4201: the lock of the seats
// (../auth/seats.ts), the count of the people, then `tenant_take_offer`, which takes the other locks and
// decides whether this version may be taken. The number of users that holds afterwards is then read as
// everybody reads it (`seatsInForce`), in the same transaction; when more people are here, nothing stands.
// Whoever invites or joins meanwhile waits for the lock and then meets the new number.
//
// The row of the audit log is written after that, in the database of the company. When it could not be, the
// offer stands all the same; the row is then written by the next call, which finds the offer taken, or when the
// billing user's page next asks for the status (`recordOffer`).
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  authDb,
  commitChange,
  PlatformApiError,
  type PlatformErrorCode,
  platformApi,
  platformApiIn,
  type TakenOffer,
  type TenantDb,
} from '@erp/db';
import { lockSeats } from '../auth/seats.ts';
import { seatsInForce } from './index.ts';
import { paymentUnderWay, WorkspaceClosedError } from './open-checkout.ts';
import type { BillingDeps } from './types.ts';

export const OFFER_TAKEN = 'billing.offer';

type Code =
  | 'has_subscription'
  | 'not_open'
  | 'no_offer'
  | 'offer_changed'
  | 'already_used'
  | 'payment_processing'
  | 'not_ended'
  | 'has_debt'
  | 'deletion_started';

/** Why the company does not go on with the offer; nothing was written. */
export type TakeOfferRefusal =
  /** Who asks is not the billing user any more. */
  | { kind: 'not_theirs' }
  | { kind: 'validation'; code: Code }
  | { kind: 'seat_limit'; used: number; limit: number };

export class TakeOfferError extends Error {
  constructor(readonly refusal: TakeOfferRefusal) {
    super(
      `billing: the offer is not taken: ${refusal.kind === 'validation' ? refusal.code : refusal.kind}`,
    );
    this.name = 'TakeOfferError';
  }
}

/** The refusals of `tenant_take_offer` as the customer is told them. */
const CODE_OF: Partial<Record<PlatformErrorCode, Code>> = {
  HAS_SUBSCRIPTION: 'has_subscription',
  NOT_OPEN: 'not_open',
  NO_OFFER: 'no_offer',
  // What follows needs a card, so nothing can be taken here.
  OFFER_NEEDS_CARD: 'no_offer',
  OFFER_CHANGED: 'offer_changed',
  ALREADY_USED: 'already_used',
  // Of a company that had a plan (migration 6190).
  NOT_ENDED: 'not_ended',
  HAS_DEBT: 'has_debt',
  DELETION_STARTED: 'deletion_started',
};

/**
 * Goes on with version `offerId`, for `userId`, who has to be the billing user at this moment: what a server keeps of
 * the company may be 30 seconds old. `beforePlan`: the plan the company had until then.
 */
export async function takeNextOffer(
  tenantId: string,
  userId: string,
  offerId: string,
  deps: BillingDeps = {},
): Promise<TakenOffer & { beforePlan: string | null }> {
  const paying = await paymentUnderWay(tenantId, deps);
  if (paying) throw new TakeOfferError({ kind: 'validation', code: paying });
  try {
    return await (deps.db ?? authDb()).transaction(async (tx) => {
      const api = platformApiIn(tx);
      const counts = await lockSeats(tx, tenantId);
      const used = (await counts.members()) + (await counts.open());
      const runtime = await api.tenant_runtime(tenantId);
      if (runtime && runtime.billingUserId !== userId) {
        throw new TakeOfferError({ kind: 'not_theirs' });
      }
      const beforePlan = runtime?.planKey ?? null;
      const taken = await api.tenant_take_offer(tenantId, offerId);
      if (taken.taken) {
        const limit = await seatsInForce(tenantId, tx);
        if (limit !== null && used > limit) {
          throw new TakeOfferError({ kind: 'seat_limit', used, limit });
        }
      }
      return { ...taken, beforePlan };
    });
  } catch (error) {
    if (!(error instanceof PlatformApiError)) throw error;
    if (error.code === 'TENANT_NOT_FOUND') throw new WorkspaceClosedError();
    const code = CODE_OF[error.code];
    throw code ? new TakeOfferError({ kind: 'validation', code }) : error;
  }
}

/** Whether the company is on the version because it went on with it. */
export const wentOnWith = async (tenantId: string, offerId: string): Promise<boolean> =>
  (await platformApi().tenant_offer_change(tenantId))?.offerId === offerId;

/** The row is there already: nothing more is written. */
class AlreadyWritten extends Error {}

/**
 * Whether the change of that moment has its row. The row is never older than the change, so only the log since
 * then is read; the day is for two clocks that differ.
 */
async function isRecorded(
  tx: { query(text: string, params?: unknown[]): Promise<unknown[]> },
  tenantId: string,
  takenAt: string,
): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action = $2 and a.detail ->> 'takenAt' = $3
        and a.at > ($3 || 'Z')::timestamptz - interval '1 day'
      limit 1`,
    [tenantId, OFFER_TAKEN, takenAt],
  );
  return rows.length > 0;
}

/**
 * Writes the audit row of the change by which the company came to its present offer, unless it is there: one
 * for each change, however often the button was pressed and whichever press made it. `beforePlan`: the plan the
 * company had, known to the press that made the change; else that of the offer before. Who only looks gives
 * `since`: a change of before that is not asked about.
 */
export async function recordOffer(
  db: TenantDb,
  actor: Actor,
  beforePlan: string | null,
  since?: Date,
): Promise<void> {
  const { tenantId } = db;
  const change = await platformApi().tenant_offer_change(tenantId);
  // The time of the database is UTC and says so nowhere.
  if (!change || (since && new Date(`${change.at}Z`) < since)) return;
  if (await db.read((tx) => isRecorded(tx, tenantId, change.at))) return;
  const after = { planKey: change.planKey, offerId: change.offerId };
  const detail = {
    before: { planKey: beforePlan ?? change.beforePlanKey, offerId: change.beforeOfferId },
    after,
    takenAt: change.at,
  };
  try {
    await commitChange(db, {
      actor,
      action: OFFER_TAKEN,
      object: { kind: 'tenant', id: tenantId },
      authorize: async () => {},
      // Of two at once the second waits here and then sees the row of the first.
      validate: async (tx) => {
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `${OFFER_TAKEN}:${tenantId}`,
        ]);
        if (await isRecorded(tx, tenantId, change.at)) throw new AlreadyWritten();
      },
      apply: async () => detail,
      audit: (result) => result,
      events: () => [{ topic: 'billing.offer_taken', payload: { ...after } }],
    });
  } catch (error) {
    if (!(error instanceof AlreadyWritten)) throw error;
  }
}
