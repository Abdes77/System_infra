// When the model cannot give the answer a customer is owed (TINB4S06d; the idea of the source's
// `limits.notice_message`, `packages/settings/src/registry/limits.ts` and `queueNotice` of
// `packages/pipeline/src/limits/guard.ts` of the owner's Customer-Support repository): the tenant's
// AI limit of the day or the month is used up, or the call still fails on the job's last attempt. No model call.
//
// The writer gets one fixed notice by the `system`, at most once an hour per conversation: the
// team will answer, and whom to call when anyone is in danger. When the closing message of the
// business is due too, it is one message: the closing message, then the safety sentence. The
// notice is no answer: `handled_through_seq` stays, it is not the AI's first reply, and it does not
// count for `conversation.maxBotReplies`.
//
// Its turn row carries the code `safety_notice` in `guard_codes` (no code of the guard), so the
// hour is read from the turns, under the thread's row lock, and two runs cannot both write one.
import type { TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { inboxText } from '../../text.ts';
import type { TurnDecision } from './generate.ts';

/**
 * Why the model gave no answer: the AI limit, the call failed to the last attempt, or the `account`
 * does not pay. Of the last staff alone are told: such an account sends its customers nothing.
 */
export type CannotAnswerCause = 'limit' | 'unreachable' | 'account';

/** The code of a turn row whose message is, or ends with, the safety sentence. */
export const SAFETY_NOTICE = 'safety_notice';

/** Thrown in a turn's check: a notice was written meanwhile, or none may be sent any more. */
export class NoticeNotDue extends Error {
  constructor() {
    super('inbox.reply: no safety notice due');
    this.name = 'NoticeNotDue';
  }
}

export interface NoticeState {
  /** A text may go to the writer: the AI is on here, and they did not opt out. */
  allowed: boolean;
  /** `allowed`, and no notice waits to be sent or reached the writer within the hour. */
  due: boolean;
  /** The closing message was said within the hour in place of an answer, with the notice or alone. */
  closingSaid: boolean;
}

/** Whether the conversation gets a notice now; decisive only under the thread's row lock. */
export async function noticeState(
  tx: TenantReadTx | TenantWriteTx,
  conversationId: string,
): Promise<NoticeState> {
  const [on] = await tx.query<{ ai_mode: string }>(
    `select c.ai_mode from tenant.inbox_threads t
       join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
       join tenant.inbox_settings s on s.tenant_id = t.tenant_id and s.ai->'enabled' = 'true'::jsonb
       left join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
      where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid and t.state = 'open'
        and c.status = 'active' and c.ai_mode in ('draft', 'auto')
        and i.opted_out_at is null and not coalesce(i.blocked, false)`,
    [tx.tenantId, conversationId],
  );
  // One that failed or was withheld was not heard; one still on its way will be. A draft waits for a
  // member only while the channel drafts: one left from then never keeps the notice from being sent.
  const said = await tx.query<{ closing: boolean; notice: boolean }>(
    `select a.outcome = 'after_hours' as closing, $3 = any(a.guard_codes) as notice
       from tenant.inbox_ai_turns a
       join tenant.inbox_messages m on m.tenant_id = a.tenant_id and m.message_id = a.message_id
      where a.tenant_id = $1::uuid and a.conversation_id = $2::uuid
        and ($3 = any(a.guard_codes) or (a.outcome = 'after_hours' and a.model is null))
        and (m.state in ('queued', 'sending') or (m.state = 'draft' and $4::boolean)
             or (m.state not in ('draft', 'failed', 'skipped')
                 and greatest(a.created_at, m.sent_at) > clock_timestamp() - interval '1 hour'))`,
    [tx.tenantId, conversationId, SAFETY_NOTICE, on?.ai_mode === 'draft'],
  );
  const allowed = on !== undefined;
  return {
    allowed,
    due: allowed && !said.some((row) => row.notice),
    closingSaid: said.some((row) => row.closing),
  };
}

/**
 * Whom to call in danger: 911 only when the tenant's default legal entity is in the US or Canada;
 * for any other country, or none known, no number is named.
 */
async function safetySentence(tx: TenantReadTx): Promise<string> {
  const [entity] = await tx.query<{ country: string | null }>(
    'select country from tenant.legal_entities where tenant_id = $1::uuid and is_default',
    [tx.tenantId],
  );
  const known = entity?.country === 'US' || entity?.country === 'CA';
  return inboxText('ai.cannotAnswer.safety', {
    number: inboxText(`ai.cannotAnswer.${known ? 'number911' : 'numberLocal'}`),
  });
}

/** `decision` without a word to the writer. */
export function withoutWord(decision: TurnDecision): TurnDecision {
  return {
    ...decision,
    outcome: decision.outcome === 'after_hours' ? 'silent' : decision.outcome,
    text: null,
    safetyNotice: false,
  };
}

/**
 * What the writer hears of a turn the model could not answer (`decision.cannotAnswer`), read before
 * its change: the notice when one is due, with the closing message (`decision.text`) in front when
 * that is due too; else the closing message alone, unless this hour's notice held it; else nothing.
 */
export async function withNotice(
  db: TenantDb,
  conversationId: string,
  decision: TurnDecision,
): Promise<TurnDecision> {
  if (decision.cannotAnswer === 'account') return withoutWord(decision);
  return db.read(async (tx) => {
    const state = await noticeState(tx, conversationId);
    if (state.due) {
      const safety = await safetySentence(tx);
      const text =
        decision.text === null
          ? inboxText('ai.cannotAnswer.notice', { safety })
          : `${decision.text}\n\n${safety}`;
      return { ...decision, text, safetyNotice: true };
    }
    return state.allowed && !state.closingSaid ? decision : withoutWord(decision);
  });
}

/**
 * Whether the outbound message of the `system` stands for an answer the model could not give: the
 * notice, or the closing message sent alone. The send job withholds it as it does an AI message, and
 * a member's approval of its draft does not mark the customer's messages answered.
 */
export async function isUnansweredText(db: TenantDb, messageId: string): Promise<boolean> {
  const [row] = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.inbox_ai_turns a
         join tenant.inbox_messages m on m.tenant_id = a.tenant_id
          and m.conversation_id = a.conversation_id and m.message_id = a.message_id
        where m.tenant_id = $1::uuid and m.message_id = $2::uuid
          and ($3 = any(a.guard_codes) or (a.outcome = 'after_hours' and a.model is null))`,
      [tx.tenantId, messageId, SAFETY_NOTICE],
    ),
  );
  return row !== undefined;
}
