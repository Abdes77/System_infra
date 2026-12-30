// The audit rows of `billing.cancel` and `billing.resume` (./cancel.ts): one for each time the end was asked
// for or taken back, however often the button was pressed and whichever press got Stripe's answer. The day
// before and after, and Stripe's ids; no amount, name or address.
import { type Actor, AUDIT_LOG_SOURCE, commitChange, type TenantDb } from '@erp/db';
import type { EndChanged, RecordEnd } from './cancel.ts';

export const END_ASKED = 'billing.cancel';
export const END_TAKEN_BACK = 'billing.resume';
export type EndAction = typeof END_ASKED | typeof END_TAKEN_BACK;
/** The topics of their events. */
const TOPIC = {
  [END_ASKED]: 'billing.cancelled',
  [END_TAKEN_BACK]: 'billing.resumed',
} as const satisfies Record<EndAction, string>;

/** The row is there already: nothing more is written. */
class AlreadyWritten extends Error {}

interface Last {
  id: string;
  action: string;
  after: string | null;
  /** The subscriptions it names. */
  ids: string[];
}
/** The last of these rows of the workspace. */
async function lastOf(
  tx: { query(text: string, params?: unknown[]): Promise<Record<string, unknown>[]> },
  tenantId: string,
): Promise<Last | null> {
  const [row] = await tx.query(
    `select a.id::text as id, a.action, a.detail -> 'after' ->> 'endsAt' as after,
            coalesce(a.detail -> 'subscriptionIds', '[]') || coalesce(a.detail -> 'endedSubscriptionIds', '[]') as ids
       from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action in ($2, $3)
      order by a.at desc, a.id desc limit 1`,
    [tenantId, END_ASKED, END_TAKEN_BACK],
  );
  return (row as unknown as Last | undefined) ?? null;
}

/**
 * Writes the row of one press; made when it begins, so that a row another press writes meanwhile is known. A
 * press that found everything done writes one only when the last row says something else: then the answer of
 * the press that did it was lost.
 */
export async function endRecorder(
  db: TenantDb,
  actor: Actor,
  action: EndAction,
): Promise<RecordEnd> {
  const { tenantId } = db;
  const first = await db.read((tx) => lastOf(tx, tenantId));
  return async (changed: EndChanged) => {
    const endsAt = changed.after?.toISOString() ?? null;
    const detail = {
      before: { endsAt: changed.before?.toISOString() ?? null },
      after: { endsAt },
      subscriptionIds: changed.subscriptionIds,
      endedSubscriptionIds: changed.endedSubscriptionIds,
    };
    try {
      await commitChange(db, {
        actor,
        action,
        object: { kind: 'tenant', id: tenantId },
        authorize: async () => {},
        // Of two presses at once the second waits here and then sees the row of the first.
        validate: async (tx) => {
          await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
            `billing.end:${tenantId}`,
          ]);
          const last = await lastOf(tx, tenantId);
          const says = last?.action === action && last.after === endsAt;
          // Two presses can each have done a part: only what the other row names is on record.
          const named = [...changed.subscriptionIds, ...changed.endedSubscriptionIds].every((id) =>
            last?.ids.includes(id),
          );
          if (says && (!changed.made || (last.id !== first?.id && named)))
            throw new AlreadyWritten();
          if (!changed.made && !last && action === END_TAKEN_BACK) throw new AlreadyWritten();
        },
        apply: async () => detail,
        audit: (result) => result,
        events: () => [{ topic: TOPIC[action], payload: { endsAt } }],
      });
    } catch (error) {
      if (!(error instanceof AlreadyWritten)) throw error;
    }
  };
}
