// A message that may not go out because the account is not open ends here (review R5, MUST 2).
// `inbox.send` is dropped for a `restricted` or `shut` account (`jobs/accounts.ts`); without an
// end the row stayed `queued`, `inbox.sweep` gave it a new send event every 5 minutes, and the
// first sweep after the payment sent it: an answer of weeks ago. The runner calls `endUnsent`
// before it records the dropped event done (`dropped` of `@erp/jobs`): the row becomes `failed`
// with the code below, the sweep finds nothing to queue, and nothing sends it later by itself. A
// member who still wants it sent uses `inbox.messages.retry` once the account is open.
import { commitChange } from '@erp/db';
import type { FailedContext } from '@erp/jobs';

/** Not sent: the account was not active (unpaid, or its trial had ended). */
export const ACCOUNT_NOT_ACTIVE = 'account_not_active';
/** The event of a message that ended `failed` (`send/job.ts` names the same topic). */
const MESSAGE_FAILED = 'inbox.message.failed';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class NotQueued extends Error {}

/** The `dropped` of `inbox.send` for the event `job.inbox.send { messageId }`. */
export async function endUnsent(ctx: FailedContext): Promise<void> {
  const messageId = (ctx.event?.payload as { messageId?: unknown } | null | undefined)?.messageId;
  if (typeof messageId !== 'string' || !UUID.test(messageId)) return;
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
          [tx.tenantId, messageId, ACCOUNT_NOT_ACTIVE],
        );
        // Sent, failed or deleted meanwhile: nothing to end.
        if (!row) throw new NotQueued();
        return row.conversation_id;
      },
      audit: (conversationId) => ({ conversationId, code: ACCOUNT_NOT_ACTIVE }),
      events: (conversationId) => [
        { topic: MESSAGE_FAILED, payload: { messageId, conversationId, code: ACCOUNT_NOT_ACTIVE } },
      ],
    });
  } catch (error) {
    if (!(error instanceof NotQueued)) throw error;
  }
}
