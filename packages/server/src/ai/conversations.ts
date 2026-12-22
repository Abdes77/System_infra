// The stored conversations of the chat (docs/design/part-13.md §2.22 to §2.26, §4.3; track T13D):
// each user's own questions and answers in `tenant.ai_conversations` and `tenant.ai_messages`.
//
// `ai.converse` reads what it needs here before the model is asked (each read its own short
// transaction, none open while the model runs, decision 016) and writes the question and its
// answer afterwards in one `commitChange`: `createConversation` for the first question,
// `appendExchange` for the next. The write locks the conversation row (`for update`, filtered by
// `user_id`), checks again that it is open and not full, and takes the next `seq` from its
// `message_count`, so two questions at once get distinct numbers. A message id is unique in the
// tenant: a retried question fails the write on it and is answered from what is stored
// (`findAsked`). Audit details and events hold ids, numbers and token counts, never text, parts or
// grounds.
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError } from '@erp/records';
import { decodeCursor, encodeCursor } from '../email/log.ts';
import { collectGrounds, type Grounds } from './grounds.ts';
import { MAX_CONVERSATION_MESSAGES, MAX_GROUNDS } from './history.ts';
import type { AnswerPart } from './parts.ts';

/** The most characters of a conversation's title (its first question). */
export const MAX_TITLE = 120;

/** Messages one question adds: the question and its answer. */
const EXCHANGE = 2;

export type Stopped = 'done' | 'step_limit' | 'declined';

/** An answer as `ai.converse` returns it. */
export interface ConverseAnswer {
  conversationId: string;
  title: string;
  message: { seq: number; parts: AnswerPart[]; stopped: Stopped; createdAt: string };
}

/** A conversation of the caller as the checks before the model read it. */
export interface ConversationState {
  id: string;
  title: string;
  closed: boolean;
  messageCount: number;
}

/** A stored message as the model and the grounds read it. */
export interface HistoryMessage {
  seq: number;
  role: 'user' | 'assistant';
  /** The text parts joined; '' for an answer without text (declined, step limit, parts only). */
  text: string;
  grounds: Grounds;
  groundsOverflow: boolean;
}

const MS_TEXT = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;

const json = <T>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;

/** The title of a new conversation: the question, white space folded, cut to 120 characters. */
export function titleOf(text: string): string {
  const folded = text.replace(/\s+/g, ' ').trim();
  if (folded.length <= MAX_TITLE) return folded;
  const last = folded.charCodeAt(MAX_TITLE - 1);
  return folded.slice(0, last >= 0xd800 && last <= 0xdbff ? MAX_TITLE - 1 : MAX_TITLE);
}

/** The text of a message's parts, the text parts joined by a blank line. */
export function textOf(parts: readonly AnswerPart[]): string {
  return parts
    .flatMap((p) => (p.kind === 'text' ? [p.text] : []))
    .join('\n\n')
    .trim();
}

/** The caller's conversation `id`; null when there is none of this user in this tenant. */
export async function findConversation(
  db: TenantDb,
  userId: string,
  id: string,
): Promise<ConversationState | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ id: string; title: string; closed: boolean; message_count: number }>(
      `select id, title, closed_at is not null as closed, message_count
         from tenant.ai_conversations
        where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid`,
      [tx.tenantId, id, userId],
    ),
  );
  return row
    ? { id: row.id, title: row.title, closed: row.closed, messageCount: row.message_count }
    : null;
}

/**
 * What is stored under a question's message id: `null` when nothing; `{ mine: false }` when it is
 * anything but a question of `userId` (another user's message, or an answer's id); otherwise the
 * stored answer to it, as `ai.converse` returns it.
 */
export async function findAsked(
  db: TenantDb,
  userId: string,
  messageId: string,
): Promise<{ mine: false } | { mine: true; answer: ConverseAnswer } | null> {
  return db.read(async (tx) => {
    const [asked] = await tx.query<{
      conversation_id: string;
      seq: number;
      role: string;
      user_id: string;
      title: string;
    }>(
      `select m.conversation_id, m.seq, m.role, c.user_id, c.title
         from tenant.ai_messages m
         join tenant.ai_conversations c
           on c.tenant_id = m.tenant_id and c.id = m.conversation_id
        where m.tenant_id = $1::uuid and m.id = $2::uuid`,
      [tx.tenantId, messageId],
    );
    if (!asked) return null;
    if (asked.user_id !== userId || asked.role !== 'user') return { mine: false };
    const [reply] = await tx.query<{
      seq: number;
      parts: unknown;
      stopped: Stopped;
      created_at: string;
    }>(
      `select seq, parts, stopped, to_char(created_at at time zone 'UTC', ${MS_TEXT}) as created_at
         from tenant.ai_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and seq = $3
          and role = 'assistant'`,
      [tx.tenantId, asked.conversation_id, asked.seq + 1],
    );
    // The question and its answer are written together; a question without one is not usable.
    if (!reply) return { mine: false };
    return {
      mine: true,
      answer: {
        conversationId: asked.conversation_id,
        title: asked.title,
        message: {
          seq: reply.seq,
          parts: json<AnswerPart[]>(reply.parts),
          stopped: reply.stopped,
          createdAt: reply.created_at,
        },
      },
    };
  });
}

/** The conversations one page of the list carries when the caller gives no `limit`. */
export const CONVERSATION_LIST_DEFAULT = 20;

/** A conversation as the list shows it; `closed` is as stored (decided at `Get` and `converse`). */
export interface ConversationItem {
  id: string;
  title: string;
  updatedAt: string;
  closed: boolean;
}

/**
 * One page of the caller's conversations, newest first by `(updated_at desc, id desc)`. The cursor
 * is the one of `email/log.ts` (the time to the microsecond and the id); `refused` makes the error
 * thrown for a cursor that does not decode. Only rows of `userId` are read.
 */
export async function listConversations(
  db: TenantDb,
  userId: string,
  page: { cursor?: string | undefined; limit?: number | undefined },
  refused: () => Error,
): Promise<{ items: ConversationItem[]; nextCursor: string | null }> {
  const position = page.cursor === undefined ? null : decodeCursor(page.cursor, refused);
  const limit = page.limit ?? CONVERSATION_LIST_DEFAULT;
  const rows = await db.read((tx) => {
    const params: unknown[] = [tx.tenantId, userId];
    let after = '';
    if (position) {
      params.push(position.at, position.id);
      after = `and (updated_at, id) < ($3::timestamptz, $4::uuid)`;
    }
    params.push(limit + 1);
    return tx.query<{ id: string; title: string; closed: boolean; at: string; stamp: string }>(
      `select id::text as id, title, closed_at is not null as closed,
              to_char(updated_at at time zone 'UTC', ${MS_TEXT}) as at,
              to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as stamp
         from tenant.ai_conversations
        where tenant_id = $1::uuid and user_id = $2::uuid ${after}
        order by updated_at desc, id desc
        limit $${params.length}`,
      params,
    );
  });
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items: items.map((r) => ({ id: r.id, title: r.title, updatedAt: r.at, closed: r.closed })),
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.stamp, id: last.id }) : null,
  };
}

/**
 * Removes the actor's conversation `id` with its messages (the foreign key cascades) in one
 * `commitChange`: `NotFoundError` when it is not theirs. The audit row holds the id and the
 * number of messages, never text.
 */
export async function removeConversation(
  db: TenantDb,
  actor: Actor & { userId: string },
  id: string,
): Promise<{ id: string; messages: number }> {
  return commitChange(db, {
    actor,
    action: 'ai.conversation_remove',
    object: { kind: 'ai_conversation', id },
    authorize: async () => {},
    validate: async (tx) => {
      const [row] = await tx.query<{ id: string }>(
        `select id from tenant.ai_conversations
          where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid
          for update`,
        [tx.tenantId, id, actor.userId],
      );
      if (!row) throw new NotFoundError('no conversation of this user with that id');
    },
    apply: async (tx) => {
      const [counted] = await tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.ai_messages
          where tenant_id = $1::uuid and conversation_id = $2::uuid`,
        [tx.tenantId, id],
      );
      await tx.query(
        `delete from tenant.ai_conversations where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      );
      return { id, messages: counted?.n ?? 0 };
    },
    audit: (r) => ({ id: r.id, messages: r.messages }),
    events: (r) => [
      { topic: 'ai.conversation_removed', payload: { conversationId: r.id, userId: actor.userId } },
    ],
  });
}

/** The messages of a conversation in `seq` order, with their text and grounds. */
export async function readHistory(db: TenantDb, conversationId: string): Promise<HistoryMessage[]> {
  const rows = await db.read((tx) =>
    tx.query<{
      seq: number;
      role: 'user' | 'assistant';
      parts: unknown;
      grounds: unknown;
      grounds_overflow: boolean;
    }>(
      `select seq, role, parts, grounds, grounds_overflow
         from tenant.ai_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid
        order by seq`,
      [tx.tenantId, conversationId],
    ),
  );
  return rows.map((r) => ({
    seq: r.seq,
    role: r.role,
    text: textOf(json<AnswerPart[]>(r.parts) ?? []),
    grounds: json<Grounds | null>(r.grounds) ?? {},
    groundsOverflow: r.grounds_overflow,
  }));
}

/**
 * The grounds of a new answer (§2.24, T13D case 3): its own, then those of every history message
 * the model was given, at most 200 ids in all. An answer built on an earlier one is withheld with
 * it; a history message that overflowed makes the new one overflow too.
 */
export function groundsWithHistory(
  own: { grounds: Grounds; overflow: boolean },
  history: readonly Pick<HistoryMessage, 'grounds' | 'groundsOverflow'>[],
  max: number = MAX_GROUNDS,
): { grounds: Grounds; overflow: boolean } {
  const collector = collectGrounds(max);
  const add = (grounds: Grounds) => {
    for (const [typeId, ids] of Object.entries(grounds)) {
      collector.add(ids.map((id) => ({ typeId, id })));
    }
  };
  add(own.grounds);
  for (const m of history) add(m.grounds);
  const result = collector.result();
  return {
    grounds: result.grounds,
    overflow: result.overflow || own.overflow || history.some((m) => m.groundsOverflow),
  };
}

/** The question and its answer, as `ai.converse` stores them. */
export interface Exchange {
  /** The question's message id (`ai.converse`'s `messageId`). */
  messageId: string;
  text: string;
  answer: {
    parts: AnswerPart[];
    stopped: Stopped;
    grounds: Grounds;
    groundsOverflow: boolean;
    model: string;
    tokens: number;
  };
  /** Days the conversation is kept after this answer (`conversationDaysOf(ctx.limits)`). */
  keepDays: number;
}

interface Stored {
  conversationId: string;
  title: string;
  created: boolean;
  questionId: string;
  questionSeq: number;
  answerId: string;
  seq: number;
  messageCount: number;
  createdAt: string;
  tokens: number;
  groundsCount: number;
}

const answerOf = (stored: Stored, exchange: Exchange): ConverseAnswer => ({
  conversationId: stored.conversationId,
  title: stored.title,
  message: {
    seq: stored.seq,
    parts: exchange.answer.parts,
    stopped: exchange.answer.stopped,
    createdAt: stored.createdAt,
  },
});

/** Starts a conversation of the actor with its first question and answer. */
export async function createConversation(
  db: TenantDb,
  actor: Actor & { userId: string },
  exchange: Exchange & { accessDigest: string },
): Promise<ConverseAnswer> {
  const id = newId();
  const title = titleOf(exchange.text);
  const stored = await commitChange(db, {
    actor,
    action: 'ai.conversation_create',
    object: { kind: 'ai_conversation', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.ai_conversations
           (tenant_id, id, user_id, title, access_digest, message_count, tokens, expires_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7,
                 now() + make_interval(days => $8::int))`,
        [
          tx.tenantId,
          id,
          actor.userId,
          title,
          exchange.accessDigest,
          EXCHANGE,
          exchange.answer.tokens,
          exchange.keepDays,
        ],
      );
      return writeMessages(tx, id, title, 0, true, exchange);
    },
    audit: auditOf,
    events: (r) => [{ topic: 'ai.conversation_created', payload: eventOf(r, actor.userId) }],
  });
  return answerOf(stored, exchange);
}

/**
 * Adds a question and its answer to the actor's conversation `conversationId`: `NotFoundError`
 * when it is not theirs, `ValidationError` `conversation_closed` or `conversation_full` when the
 * locked row says so.
 */
export async function appendExchange(
  db: TenantDb,
  actor: Actor & { userId: string },
  conversationId: string,
  exchange: Exchange,
): Promise<ConverseAnswer> {
  let locked: { title: string; messageCount: number } | undefined;
  const stored = await commitChange(db, {
    actor,
    action: 'ai.message_add',
    object: { kind: 'ai_conversation', id: conversationId },
    authorize: async () => {},
    validate: async (tx) => {
      const [row] = await tx.query<{ title: string; closed: boolean; message_count: number }>(
        `select title, closed_at is not null as closed, message_count
           from tenant.ai_conversations
          where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid
          for update`,
        [tx.tenantId, conversationId, actor.userId],
      );
      if (!row) throw new NotFoundError('no conversation of this user with that id');
      if (row.closed) {
        throw new ValidationError([{ path: 'conversationId', code: 'conversation_closed' }]);
      }
      if (row.message_count + EXCHANGE > MAX_CONVERSATION_MESSAGES) {
        throw new ValidationError([{ path: 'conversationId', code: 'conversation_full' }]);
      }
      locked = { title: row.title, messageCount: row.message_count };
    },
    apply: async (tx) => {
      const { title, messageCount } = locked as { title: string; messageCount: number };
      await tx.query(
        `update tenant.ai_conversations
            set message_count = message_count + $3, tokens = tokens + $4, updated_at = now(),
                expires_at = now() + make_interval(days => $5::int)
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, conversationId, EXCHANGE, exchange.answer.tokens, exchange.keepDays],
      );
      return writeMessages(tx, conversationId, title, messageCount, false, exchange);
    },
    audit: auditOf,
    events: (r) => [{ topic: 'ai.message_added', payload: eventOf(r, actor.userId) }],
  });
  return answerOf(stored, exchange);
}

/** Writes the question (`seq` after `before`) and the answer (the next) of a conversation. */
async function writeMessages(
  tx: TenantWriteTx,
  conversationId: string,
  title: string,
  before: number,
  created: boolean,
  exchange: Exchange,
): Promise<Stored> {
  const questionSeq = before + 1;
  const answerId = newId();
  const { answer } = exchange;
  await tx.query(
    `insert into tenant.ai_messages (tenant_id, conversation_id, seq, id, role, parts)
     values ($1::uuid, $2::uuid, $3, $4::uuid, 'user', $5::jsonb)`,
    [
      tx.tenantId,
      conversationId,
      questionSeq,
      exchange.messageId,
      JSON.stringify([{ kind: 'text', text: exchange.text }]),
    ],
  );
  const [row] = await tx.query<{ created_at: string }>(
    `insert into tenant.ai_messages
       (tenant_id, conversation_id, seq, id, role, parts, stopped, grounds, grounds_overflow,
        model, tokens)
     values ($1::uuid, $2::uuid, $3, $4::uuid, 'assistant', $5::jsonb, $6, $7::jsonb, $8, $9, $10)
     returning to_char(created_at at time zone 'UTC', ${MS_TEXT}) as created_at`,
    [
      tx.tenantId,
      conversationId,
      questionSeq + 1,
      answerId,
      JSON.stringify(answer.parts),
      answer.stopped,
      JSON.stringify(answer.grounds),
      answer.groundsOverflow,
      answer.model,
      answer.tokens,
    ],
  );
  return {
    conversationId,
    title,
    created,
    questionId: exchange.messageId,
    questionSeq,
    answerId,
    seq: questionSeq + 1,
    messageCount: before + EXCHANGE,
    createdAt: row?.created_at ?? new Date().toISOString(),
    tokens: answer.tokens,
    groundsCount: Object.values(answer.grounds).reduce((n, ids) => n + ids.length, 0),
  };
}

/** The audit detail: ids, numbers and counts; never text, parts or grounds. */
const auditOf = (r: Stored) => ({
  conversationId: r.conversationId,
  questionMessageId: r.questionId,
  answerMessageId: r.answerId,
  questionSeq: r.questionSeq,
  seq: r.seq,
  messageCount: r.messageCount,
  tokens: r.tokens,
  groundsCount: r.groundsCount,
});

const eventOf = (r: Stored, userId: string) => ({
  conversationId: r.conversationId,
  userId,
  seq: r.seq,
  messageCount: r.messageCount,
  tokens: r.tokens,
});
