// Read receipt and typing indicator around a reply turn (TINB3S06, QINB.46). Ported from the
// owner's Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/pipeline/src/reply/presence.ts`, owner's own code). Changes: the adapter, the channel
// row and the channel context are the send job's (`adapterOf`, `readChannel`, `channelContextOf`
// of `../../send/`), not a second copy (docs/DECISIONS.md "TINB3 (15 December 2026)", presence);
// the settings are `conversation.markAsRead` and `conversation.typingIndicator`; the target is
// the conversation's identity on its channel, read in the run's tenant.
//
// Best effort: a failure is swallowed and the turn goes on. Nothing of the customer's text is
// sent; the read receipt names the provider's id of the newest customer message.
import type { Actor, TenantDb } from '@erp/db';
import type { SendParts } from '../../channels/contract.ts';
import { adapterOf, channelContextOf } from '../../send/job.ts';
import { readChannel } from '../../send/prepare.ts';
import type { InboxAiSettings } from '../settings.ts';

/** Where a presence signal goes: the conversation, its channel and the customer there. */
export interface PresenceTarget {
  conversationId: string;
  channelId: string;
  /** The customer's identity at the provider; null when unknown (nothing is sent then). */
  recipientExternalId: string | null;
  externalThreadId: string | null;
  /** The provider's id of the newest customer message, for the read receipt. */
  latestExternalMessageId: string | null;
}

/** The presence target of `conversationId`, from its thread and identity rows. */
export async function presenceTarget(
  db: TenantDb,
  conversationId: string,
): Promise<PresenceTarget | null> {
  return db.read(async (tx) => {
    const [row] = await tx.query<{
      channel_id: string;
      external_thread_id: string | null;
      external_id: string | null;
    }>(
      `select t.channel_id, t.external_thread_id, i.external_id
         from tenant.inbox_threads t
         left join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
        where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`,
      [tx.tenantId, conversationId],
    );
    if (!row) return null;
    const [latest] = await tx.query<{ external_id: string | null }>(
      `select external_id from tenant.inbox_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'in'
          and state = 'stored' and external_id is not null
        order by coalesce(received_at, created_at) desc, message_id desc limit 1`,
      [tx.tenantId, conversationId],
    );
    return {
      conversationId,
      channelId: row.channel_id,
      recipientExternalId: row.external_id,
      externalThreadId: row.external_thread_id,
      latestExternalMessageId: latest?.external_id ?? null,
    };
  });
}

/**
 * Marks the customer's newest message read (`on` only) and shows or hides the typing indicator,
 * where the channel can and the settings want it. Never throws. `ctx`: the run's (its actor makes
 * the connector calls of a channel with a connection, TINB2S04).
 */
export async function showPresence(
  ctx: { db: TenantDb; actor: Actor },
  target: PresenceTarget,
  settings: InboxAiSettings,
  state: 'on' | 'off',
): Promise<void> {
  try {
    if (target.recipientExternalId === null) return;
    const channel = await readChannel(ctx.db, target.channelId);
    if (channel?.status !== 'active') return;
    const adapter = adapterOf(channel.kind);
    if (!adapter) return;
    const read =
      state === 'on' &&
      settings.conversation.markAsRead &&
      adapter.capabilities.readReceipts &&
      adapter.markRead !== undefined &&
      target.latestExternalMessageId !== null;
    const typing =
      settings.conversation.typingIndicator &&
      adapter.capabilities.typingIndicator &&
      adapter.sendTyping !== undefined;
    if (!read && !typing) return;
    const context = await channelContextOf(ctx.db, ctx.actor, channel);
    if (!context) return;
    const parts: SendParts = {
      message: { kind: 'text', text: '' },
      conversationId: target.conversationId,
      recipientExternalId: target.recipientExternalId,
      externalThreadId: target.externalThreadId,
      replyToExternalMessageId: target.latestExternalMessageId,
      window: { open: true, closesAt: null },
      email: null,
      sentByHuman: false,
    };
    if (read && target.latestExternalMessageId !== null) {
      await adapter.markRead?.(context, parts, target.latestExternalMessageId);
    }
    if (typing) await adapter.sendTyping?.(context, parts, state);
  } catch {
    // Best effort: the turn goes on without the signal.
  }
}
