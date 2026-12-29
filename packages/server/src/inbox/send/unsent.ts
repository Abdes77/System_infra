// A message that may not go out because the account is not open ends here (review R5, MUST 2).
// `inbox.send` is dropped for a `restricted` or `shut` account (`jobs/accounts.ts`); without an
// end the row stayed `queued`, `inbox.sweep` gave it a new send event every 5 minutes, and the
// first sweep after the payment sent it: an answer of weeks ago. The runner calls `endUnsent`
// before it records the dropped event done (`dropped` of `@erp/jobs`): the row becomes `failed`
// with the code below, the sweep finds nothing to queue, and nothing sends it later by itself. A
// member who still wants it sent uses `inbox.messages.retry` once the account is open.
//
// The parts that left before count (review R5, SHOULD B): a run that died after the channel took
// the message leaves the row `sending`, the sweep queues it again, and by then the account may be
// shut. When every part is stored the message was sent and ends `sent`, as the send job would end
// it; when only some are, it ends `failed` with `inbox_send_cut_off`, and a retry sends the rest.
import { type Change, commitChange } from '@erp/db';
import type { FailedContext } from '@erp/jobs';
import { InboxBindingError, inboxRecords } from '../records.ts';
import {
  adapterOf,
  INBOX_MESSAGE_FAILED,
  markSent,
  SEND_CUT_OFF,
  storedParts,
  touchRecords,
} from './job.ts';
import { countParts } from './prepare.ts';

/** Not sent: the account was not active (unpaid, or its trial had ended). */
export const ACCOUNT_NOT_ACTIVE = 'account_not_active';

type StoredParts = Awaited<ReturnType<typeof storedParts>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class NotQueued extends Error {}

/**
 * Ends a message whose parts are all stored as `sent`, with the latest message of its records
 * (`touchRecords`; as on a last attempt, an error there keeps nothing back), at the time its last
 * part left. False when a part is missing, or when the parts cannot be counted any more (its
 * record is gone, the inbox is not bound).
 */
async function endSent(ctx: FailedContext, messageId: string, stored: StoredParts) {
  let records: Awaited<ReturnType<typeof inboxRecords>>;
  try {
    records = await inboxRecords(ctx.tenantId, { requestId: ctx.actor.requestId });
  } catch (error) {
    if (error instanceof InboxBindingError) return false;
    throw error;
  }
  const count = await countParts(ctx.db, records, messageId, adapterOf);
  if (!count || count.parts === 0) return false;
  const sent = Array.from({ length: count.parts }, (_, part) => stored.get(part)).filter(
    (part) => part !== undefined,
  );
  const last = sent.at(-1);
  if (sent.length < count.parts || !last) return false;
  await touchRecords({ db: ctx.db, lastAttempt: true }, records, count.target, last.sentAt);
  const commit = <T>(change: Change<T>): Promise<T> => commitChange(ctx.db, change);
  await markSent(
    { actor: ctx.actor, commit },
    messageId,
    count.target,
    sent,
    last.sentAt,
    'queued',
  );
  return true;
}

/** Whether the message still waits: one that ended meanwhile, or is being sent, is left alone. */
async function isQueued(ctx: FailedContext, messageId: string): Promise<boolean> {
  const found = await ctx.db.read((tx) =>
    tx.query(
      `select 1 from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid
          and direction = 'out' and state = 'queued'`,
      [tx.tenantId, messageId],
    ),
  );
  return found.length > 0;
}

/** The `dropped` of `inbox.send` for the event `job.inbox.send { messageId }`. */
export async function endUnsent(ctx: FailedContext): Promise<void> {
  const messageId = (ctx.event?.payload as { messageId?: unknown } | null | undefined)?.messageId;
  if (typeof messageId !== 'string' || !UUID.test(messageId)) return;
  const stored = await storedParts(ctx.db, messageId);
  if (
    stored.size > 0 &&
    (await isQueued(ctx, messageId)) &&
    (await endSent(ctx, messageId, stored))
  ) {
    return;
  }
  const code = stored.size > 0 ? SEND_CUT_OFF : ACCOUNT_NOT_ACTIVE;
  try {
    await commitChange<string | null>(ctx.db, {
      actor: ctx.actor,
      action: 'inbox.message.fail',
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const [row] = await tx.query<{ conversation_id: string | null }>(
          `update tenant.inbox_messages
              set state = 'failed', error_code = $3, failed_at = now(), updated_at = now()
            where tenant_id = $1::uuid and message_id = $2::uuid
              and direction = 'out' and state = 'queued'
            returning conversation_id::text as conversation_id`,
          [tx.tenantId, messageId, code],
        );
        // Sent, failed or deleted meanwhile: nothing to end.
        if (!row) throw new NotQueued();
        return row.conversation_id;
      },
      audit: (conversationId) => ({ conversationId, code, parts: stored.size }),
      events: (conversationId) => [
        { topic: INBOX_MESSAGE_FAILED, payload: { messageId, conversationId, code } },
      ],
    });
  } catch (error) {
    if (!(error instanceof NotQueued)) throw error;
  }
}
