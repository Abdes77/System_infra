// Opt-out (TINB3S07; autobuild/SPEC.md QINB.48; docs/design/part-36.md D13): a customer whose
// message consists of a stop word of `settings.optOut` is opted out (`opted_out_at` of the
// identity), gets one confirmation, and the AI sends that identity nothing more until a start word
// lifts it. Members can still write. Ported from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/handoff/src/opt-out.ts`, owner's own code):
// `normalizeKeyword` and `matchKeyword` as they are; `recordOptOut` and `liftOptOut` on the
// identity row instead of the contact (once: an identity already opted out keeps its first time),
// inside the ingest's final change, independent of the AI's feature key; the source's confirmation
// queued at ingest time is the reply job's answer here (`answerOptOut`, author `system`, the
// catalog texts `ai.optOut.confirmed` and `ai.optOut.lifted`, a turn row `opted_out`), sent only
// when the tenant's AI is on and the channel's `ai_mode` is not `off`. Not ported: the contact
// metadata record (the ingest's audit row names the change), follow-up cancelling,
// `opt_out_scope`, emergencies and the opted-out alert.
//
// Only the identity's own message changes its opt-out: the ingest calls `applyOptOutWord` for an
// inbound message of that identity's thread, in the change that stores the message.
import type { OutboxEvent, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { type JobContext, jobEvent } from '@erp/jobs';
import { INBOX_AI_TURN } from '../ai/reply/commit.ts';
import type { InboxAiSettings } from '../ai/settings.ts';
import { queueOutbound } from '../outbound.ts';
import { inboxRecords } from '../records.ts';
import { inboxText } from '../text.ts';
import { INBOX_REPLY_JOB } from './locks.ts';

/** The event of a recorded opt-out or a lifted one: `{ conversationId, identityId }`. */
export const INBOX_IDENTITY_OPTED_OUT = 'inbox.identity.opted_out';
export const INBOX_IDENTITY_OPTED_IN = 'inbox.identity.opted_in';

/** Longest message that can still "consist of" a keyword (settings cap words at 40). */
const MAX_KEYWORD_MESSAGE = 60;

export function normalizeKeyword(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’“”"'`]/g, '')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Courtesy words around a keyword that do not change what the message asks. */
const LEADING_FILLER = /^(?:please|pls|plz|ok|okay)[\s,]+/;
const COURTESY_TAIL = /(?:[\s,]+(?:please|pls|plz|now|thanks|thank you|thx|asap))+$/;
const TRAILING_FILLER =
  /(?:[\s,]+(?:please|pls|plz|now|thanks|thank you|thx|asap|me|(?:(?:texting|messaging|contacting|emailing|calling|bothering|sending)(?: me)?(?: (?:messages|texts|emails))?)))+$/;

/**
 * The keyword a message consists of, or null. "STOP", "Stop.", " stop! " all match "stop", and
 * so do the short requests around it that mean the same ("Please stop", "STOP texting me",
 * "unsubscribe me please"). A keyword inside any other sentence ("can you stop by
 * tomorrow?", "stop the leak") is not an opt-out: the AI answers it, and a member reading
 * the conversation can still act on it.
 */
export function matchKeyword(text: string | null, keywords: readonly string[]): string | null {
  if (text === null || text.length === 0 || text.length > MAX_KEYWORD_MESSAGE) return null;
  const message = normalizeKeyword(text);
  if (message.length === 0) return null;
  const words = keywords.map((keyword) => [keyword, normalizeKeyword(keyword)] as const);
  const exact = words.find(([, word]) => word === message);
  if (exact !== undefined) return exact[0];
  const lead = message.replace(LEADING_FILLER, '');
  const cores = [lead.replace(COURTESY_TAIL, ''), lead.replace(TRAILING_FILLER, '')]
    .map(normalizeKeyword)
    .filter((core) => core.length > 0 && core !== message);
  for (const core of cores) {
    const found = words.find(([, word]) => word === core);
    if (found !== undefined) return found[0];
  }
  return null;
}

/** What a customer's message asks: `stop` (a stop word), `start` (a start word) or nothing. */
export function optOutWordOf(
  text: string | null,
  words: InboxAiSettings['optOut'],
): 'stop' | 'start' | null {
  if (matchKeyword(text, words.stopWords) !== null) return 'stop';
  if (matchKeyword(text, words.startWords) !== null) return 'start';
  return null;
}

/** What the reply job answers after an opt-out change: the confirmation or the lift. */
export type OptOutAnswer = 'confirmed' | 'lifted';

/** The opt-out change of one stored message, as the ingest's change made it. */
export interface OptOutChange {
  answer: OptOutAnswer;
  identityId: string;
  /** The thread's `message_seq` of the message (the reply job's turn answers through it). */
  seq: number;
}

/**
 * Inside the ingest's final change, after the thread's `message_seq` moved: a `stop` word records
 * the opt-out of the conversation's identity once (an identity opted out already keeps its first
 * time, and nothing is answered again); a `start` word lifts an opt-out. When it changed the
 * identity, the thread's `handled_through_seq` moves to the message (the AI does not answer the
 * word itself) and the change gets the events: the identity's, and `job.inbox.reply
 * { conversationId, optOut, seq }` for the one answer, with `unanswered: true` when a stop word so
 * marked earlier messages handled that nobody had answered (TINB4S06d: the job tells staff; those
 * before a start word were told when they came). Null when nothing changed.
 */
export async function applyOptOutWord(
  tx: TenantWriteTx,
  conversationId: string,
  word: 'stop' | 'start',
): Promise<{ change: OptOutChange; events: OutboxEvent[] } | null> {
  const [identity] = await tx.query<{ id: string }>(
    `update tenant.inbox_identities i
        set opted_out_at = case when $3 = 'stop' then now() end
       from tenant.inbox_threads t
      where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid
        and i.tenant_id = t.tenant_id and i.id = t.identity_id
        and (case when $3 = 'stop' then i.opted_out_at is null else i.opted_out_at is not null end)
      returning i.id`,
    [tx.tenantId, conversationId, word],
  );
  if (!identity) return null;
  // The row is this change's already (`message_seq` moved), so what is read before is the latest.
  const [thread] = await tx.query<{ seq: number; before: number }>(
    `update tenant.inbox_threads t
        set handled_through_seq = greatest(t.handled_through_seq, t.message_seq), updated_at = now()
       from (select handled_through_seq from tenant.inbox_threads
              where tenant_id = $1::uuid and conversation_id = $2::uuid) o
      where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid
      returning t.message_seq as seq, o.handled_through_seq as before`,
    [tx.tenantId, conversationId],
  );
  const answer: OptOutAnswer = word === 'stop' ? 'confirmed' : 'lifted';
  const seq = Number(thread?.seq ?? 0);
  const unanswered = word === 'stop' && Number(thread?.before ?? 0) < seq - 1;
  return {
    change: { answer, identityId: identity.id, seq },
    events: [
      {
        topic: word === 'stop' ? INBOX_IDENTITY_OPTED_OUT : INBOX_IDENTITY_OPTED_IN,
        payload: { conversationId, identityId: identity.id },
      },
      jobEvent(INBOX_REPLY_JOB, {
        conversationId,
        optOut: answer,
        seq,
        ...(unanswered ? { unanswered } : {}),
      }),
    ],
  };
}

/** The opt-out answer an event of the reply job asks for, or null. */
export function optOutRequestOf(
  payload: unknown,
): { answer: OptOutAnswer; seq: number; unanswered: boolean } | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as { optOut?: unknown; seq?: unknown; unanswered?: unknown };
  if (p.optOut !== 'confirmed' && p.optOut !== 'lifted') return null;
  if (typeof p.seq !== 'number' || !Number.isInteger(p.seq) || p.seq < 1) return null;
  return { answer: p.optOut, seq: p.seq, unanswered: p.unanswered === true };
}

/** Thrown inside the answer's change: answered already, or the identity changed again. */
class NoAnswer extends Error {
  constructor() {
    super('inbox.reply: no opt-out answer');
    this.name = 'NoAnswer';
  }
}

/**
 * The reply job's one answer to an opt-out change (the tenant's AI is on: the caller's check):
 * when the channel's `ai_mode` is not `off`, the catalog text by the `system` (never withheld) is
 * queued, with a turn row `opted_out` at `seq`, in one change that locks the thread and checks
 * that the identity's state is still the one answered and that no `opted_out` turn answered
 * `seq` before. So a repeated event, or a STOP followed at once by START, answers each once. A
 * turn whose message has no row answered nothing (the store refused its record, as while the
 * record type is being moved, and `queueOutbound` removed the row): the job's next run answers.
 */
export async function answerOptOut(
  ctx: Pick<JobContext, 'db' | 'actor' | 'tenantId' | 'idempotencyKey'>,
  conversationId: string,
  request: { answer: OptOutAnswer; seq: number },
): Promise<void> {
  const [channel] = await ctx.db.read((tx) =>
    tx.query<{ ai_mode: string }>(
      `select c.ai_mode from tenant.inbox_threads t
         join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
        where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`,
      [tx.tenantId, conversationId],
    ),
  );
  if (!channel || channel.ai_mode === 'off') return;
  const records = await inboxRecords(ctx.tenantId, { requestId: ctx.idempotencyKey });
  const turnId = newId();
  const text = inboxText(
    request.answer === 'confirmed' ? 'ai.optOut.confirmed' : 'ai.optOut.lifted',
  );
  try {
    await queueOutbound(
      ctx.db,
      ctx.actor,
      { conversationId, author: 'system', text },
      records.store,
      {
        within: {
          check: async (tx) => {
            const [row] = await tx.query<{ opted_out: boolean | null }>(
              `select (i.opted_out_at is not null) as opted_out
                 from tenant.inbox_threads t
                 join tenant.inbox_identities i
                   on i.tenant_id = t.tenant_id and i.id = t.identity_id
                where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid
                for update of t`,
              [tx.tenantId, conversationId],
            );
            if (!row || row.opted_out !== (request.answer === 'confirmed')) throw new NoAnswer();
            const [earlier] = await tx.query(
              `select 1 from tenant.inbox_ai_turns a
                where a.tenant_id = $1::uuid and a.conversation_id = $2::uuid and a.seq = $3
                  and a.outcome = 'opted_out'
                  and exists (select 1 from tenant.inbox_messages m
                               where m.tenant_id = a.tenant_id and m.message_id = a.message_id)
                limit 1`,
              [tx.tenantId, conversationId, request.seq],
            );
            if (earlier) throw new NoAnswer();
          },
          apply: async (tx, row) => {
            await tx.query(
              `insert into tenant.inbox_ai_turns
                 (tenant_id, id, conversation_id, seq, task, outcome, message_id, created_at)
               values ($1::uuid, $2::uuid, $3::uuid, $4, 'inbox.reply', 'opted_out', $5::uuid,
                       clock_timestamp())`,
              [tx.tenantId, turnId, conversationId, request.seq, row.messageId],
            );
          },
          events: () => [
            { topic: INBOX_AI_TURN, payload: { conversationId, turnId, outcome: 'opted_out' } },
          ],
        },
      },
    );
  } catch (error) {
    if (error instanceof NoAnswer) return;
    throw error;
  }
}
