// The audit rows of `billing.cancel` and `billing.resume` (./cancel.ts): one for each time the end was asked
// for or taken back, however often the button was pressed and whichever press got Stripe's answer. The day
// before and after, and Stripe's ids; no amount, name or address. The end of an older subscription that holds
// a debt has a row of its own, after that of the workspace, whoever got it from Stripe: the press or the sweep
// (./end-wish.ts); so has each change of it afterwards, set anew after a later last day or taken back.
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
interface Reader {
  query(text: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
}
/** The last of these rows of the workspace. */
async function lastOf(tx: Reader, tenantId: string): Promise<Last | null> {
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
  return (changed: EndChanged) =>
    write(db, actor, action, changed, async (tx) => {
      const last = await lastOf(tx, tenantId);
      const says = last?.action === action && last.after === endOf(changed);
      // Two presses can each have done a part: only what the other row names is on record.
      const named = [...changed.subscriptionIds, ...changed.endedSubscriptionIds].every((id) =>
        last?.ids.includes(id),
      );
      if (says && (!changed.made || (last.id !== first?.id && named))) return true;
      return !changed.made && !last && action === END_TAKEN_BACK;
    });
}

/**
 * The end of an older subscription that holds a debt, set beside a cancellation to `lastDay`; `setFor`: the last
 * day the end it had before was set for.
 */
export const olderEnded = (
  subscriptionId: string,
  lastDay: Date,
  setFor: Date | null = null,
): EndChanged => ({
  made: true,
  before: setFor ?? lastDay,
  after: lastDay,
  subscriptionIds: [subscriptionId],
  endedSubscriptionIds: [],
});

/** That end, set for `lastDay`, taken back by the sweep, since the workspace goes on. */
export const olderGoesOn = (subscriptionId: string, lastDay: Date): EndChanged => ({
  ...olderEnded(subscriptionId, lastDay),
  after: null,
});

/**
 * Writes the row of an older subscription whose end is there though nobody wrote it: the answer of Stripe was
 * lost, or the process that got it died. Nothing when a row names it since the end was last taken back; when it
 * had an end before (`setFor`), a row that names it with this very last day.
 */
export async function recordEndFound(
  db: TenantDb,
  actor: Actor,
  subscriptionId: string,
  lastDay: Date,
  setFor: Date | null,
): Promise<void> {
  const found = olderEnded(subscriptionId, lastDay, setFor);
  await write(db, actor, END_ASKED, found, async (tx) => {
    const moved = setFor !== null && setFor.getTime() !== lastDay.getTime();
    const rows = await tx.query(
      `select 1 from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action = $2 and a.detail -> 'subscriptionIds' ? $4
          and a.at > coalesce((select max(b.at) from ${AUDIT_LOG_SOURCE} b
                                where b.tenant_id = $1::uuid and b.action = $3), '-infinity')
          and ($5::text is null or a.detail -> 'after' ->> 'endsAt' = $5)
        limit 1`,
      [db.tenantId, END_ASKED, END_TAKEN_BACK, subscriptionId, moved ? endOf(found) : null],
    );
    return rows.length > 0;
  });
}

/**
 * The same for an end that was on record, set for `setFor`, and is not there any more: nothing when the last row
 * that names the subscription says already that it was taken back.
 */
export async function recordEndGone(
  db: TenantDb,
  actor: Actor,
  subscriptionId: string,
  setFor: Date,
): Promise<void> {
  await write(db, actor, END_TAKEN_BACK, olderGoesOn(subscriptionId, setFor), async (tx) => {
    const [last] = await tx.query(
      `select a.action from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action in ($2, $3) and a.detail -> 'subscriptionIds' ? $4
        order by a.at desc, a.id desc limit 1`,
      [db.tenantId, END_ASKED, END_TAKEN_BACK, subscriptionId],
    );
    return last?.action !== END_ASKED;
  });
}

const endOf = (changed: EndChanged): string | null => changed.after?.toISOString() ?? null;

/** Writes one row and its event, unless `known` finds that it is on record. */
async function write(
  db: TenantDb,
  actor: Actor,
  action: EndAction,
  changed: EndChanged,
  known: (tx: Reader) => Promise<boolean>,
): Promise<void> {
  const { tenantId } = db;
  const endsAt = endOf(changed);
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
      // Of two at once the second waits here and then sees the row of the first.
      validate: async (tx) => {
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
          `billing.end:${tenantId}`,
        ]);
        if (await known(tx)) throw new AlreadyWritten();
      },
      apply: async () => detail,
      audit: (result) => result,
      events: () => [{ topic: TOPIC[action], payload: { endsAt } }],
    });
  } catch (error) {
    if (!(error instanceof AlreadyWritten)) throw error;
  }
}
