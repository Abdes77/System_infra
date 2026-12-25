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
//
// A conversation is shown and continued only while the user's access digest equals the one stored
// with it (§2.23): `closeConversation` closes it for good when it differs. A stored answer is shown
// again only when its grounds all come back from the reader's own store (§2.24, `visibleMessages`);
// otherwise it is withheld (T13DS04).
//
// The changes an answer proposed (track T13B) are rows of `tenant.ai_proposals`, written with the
// answer; its parts hold only their ids. Every part read here is as stored: what the caller is
// given goes through `showParts` of `./proposals.ts`.
import {
  type Actor,
  commitChange,
  type OutboxEvent,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { decodeCursor, encodeCursor } from '../email/log.ts';
import type { TenantContext } from '../middleware/context.ts';
import { accessDigest } from './access.ts';
import type { ProposalDraft } from './actions.ts';
import {
  checkGrounds,
  collectGrounds,
  type Grounds,
  type GroundsMemo,
  type GroundsReader,
} from './grounds.ts';
import { MAX_CONVERSATION_MESSAGES, MAX_GROUNDS } from './history.ts';
import type { StoredPart } from './parts.ts';
import { insertProposals } from './proposals.ts';

/** The most characters of a conversation's title (its first question). */
export const MAX_TITLE = 120;

/** Messages one question adds: the question and its answer. */
const EXCHANGE = 2;

export type Stopped = 'done' | 'step_limit' | 'declined';

/** An answer as it is stored; `ai.converse` returns it with its parts shown (`showParts`). */
export interface ConverseAnswer {
  conversationId: string;
  title: string;
  message: { seq: number; parts: StoredPart[]; stopped: Stopped; createdAt: string };
}

/** Why a conversation was closed; the only reason today (`closed_reason`). */
export type ClosedReason = 'access_changed';

/** A conversation of the caller as the checks before the model read it. */
export interface ConversationState {
  id: string;
  title: string;
  closed: boolean;
  closedReason: ClosedReason | null;
  messageCount: number;
  /** The access digest stored when the conversation was started (`accessDigest` of `access.ts`). */
  accessDigest: string;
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

/**
 * The text of a message's parts, the text parts joined by a blank line. The history the model is
 * given is made of it, so the model is not told what an earlier answer proposed.
 */
export function textOf(parts: readonly StoredPart[]): string {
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
    tx.query<{
      id: string;
      title: string;
      closed: boolean;
      closed_reason: ClosedReason | null;
      message_count: number;
      access_digest: string;
    }>(
      `select id, title, closed_at is not null as closed, closed_reason, message_count,
              access_digest
         from tenant.ai_conversations
        where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid`,
      [tx.tenantId, id, userId],
    ),
  );
  return row
    ? {
        id: row.id,
        title: row.title,
        closed: row.closed,
        closedReason: row.closed ? (row.closed_reason ?? 'access_changed') : null,
        messageCount: row.message_count,
        accessDigest: row.access_digest,
      }
    : null;
}

/** Thrown inside `closeConversation`'s write when there is nothing to close; never leaves it. */
class NothingToClose extends Error {}

/**
 * Closes the actor's conversation `id` for good when it is open and its stored access digest
 * differs from `current` (§2.23), in one `commitChange` that locks the row and checks both again:
 * `closed_at`, `closed_reason = 'access_changed'`, audit `ai.conversation_close`, event
 * `ai.conversation_closed`, ids only (no text). True when this call closed it; false when it was
 * closed already or the digests are equal; `NotFoundError` when it is not the actor's.
 */
export async function closeConversation(
  db: TenantDb,
  actor: Actor & { userId: string },
  id: string,
  current: string,
): Promise<boolean> {
  try {
    await commitChange(db, {
      actor,
      action: 'ai.conversation_close',
      object: { kind: 'ai_conversation', id },
      authorize: async () => {},
      validate: async (tx) => {
        const [row] = await tx.query<{ closed: boolean; access_digest: string }>(
          `select closed_at is not null as closed, access_digest
             from tenant.ai_conversations
            where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid
            for update`,
          [tx.tenantId, id, actor.userId],
        );
        if (!row) throw new NotFoundError('no conversation of this user with that id');
        if (row.closed || row.access_digest === current) throw new NothingToClose();
      },
      apply: async (tx) => {
        await tx.query(
          `update tenant.ai_conversations
              set closed_at = now(), closed_reason = 'access_changed'
            where tenant_id = $1::uuid and id = $2::uuid and closed_at is null`,
          [tx.tenantId, id],
        );
        return { id };
      },
      audit: (r) => ({ id: r.id, reason: 'access_changed' }),
      events: (r) => [
        {
          topic: 'ai.conversation_closed',
          payload: { conversationId: r.id, userId: actor.userId, reason: 'access_changed' },
        },
      ],
    });
    return true;
  } catch (error) {
    if (error instanceof NothingToClose) return false;
    throw error;
  }
}

/** What a write in a user's name takes of a context; the end of an assistant's turn has no more. */
export type OwnWriter = Pick<TenantContext, 'db' | 'actor'> & { user: { id: string } };

/** The request's actor with the caller's user id, as the conversation writes take it. */
export const actorOf = (ctx: Omit<OwnWriter, 'db'>) => ({ ...ctx.actor, userId: ctx.user.id });

/** The caller's policy and own record store, which the grounds of stored answers are read with. */
export const readerOf = (ctx: TenantContext): GroundsReader => ({
  policy: ctx.policy,
  store: ctx.store,
});

/** The caller's access digest (§2.23) as this request sees it. */
export const digestOf = (ctx: TenantContext) => accessDigest(ctx.config.heldRoleIds, ctx.policy);

/**
 * Whether the conversation is closed for the caller: closed before, or its stored access digest
 * differs from `digest`, which closes it now (`closeConversation`, one `commitChange`). Nothing of
 * its text is shown either way, so a failed close write does not fail the request (a read in the
 * read-only stage included): the next read or question finds the digest different and writes it.
 */
export async function closedFor(
  ctx: TenantContext,
  conversation: { id: string; closed: boolean; accessDigest: string },
  digest: string,
): Promise<boolean> {
  if (conversation.closed) return true;
  if (conversation.accessDigest === digest) return false;
  await closeQuietly(ctx, conversation.id, digest);
  return true;
}

/** `closeConversation`, its failure logged with the id only and not thrown. */
export async function closeQuietly(ctx: TenantContext, id: string, digest: string): Promise<void> {
  try {
    await closeConversation(ctx.db, actorOf(ctx), id, digest);
  } catch (error) {
    console.error('ai.conversation_close_failed', {
      conversationId: id,
      error: error instanceof Error ? error.name : 'unknown',
    });
  }
}

/** A stored answer found by its question's id, with what decides whether it may be shown again. */
export interface AskedAnswer {
  answer: ConverseAnswer;
  conversation: { closed: boolean; accessDigest: string };
  grounds: Grounds;
  groundsOverflow: boolean;
}

/**
 * What is stored under a question's message id: `null` when nothing; `{ mine: false }` when it is
 * anything but a question of `userId` (another user's message, or an answer's id); otherwise the
 * stored answer to it.
 */
export async function findAsked(
  db: TenantDb,
  userId: string,
  messageId: string,
): Promise<{ mine: false } | ({ mine: true } & AskedAnswer) | null> {
  return db.read(async (tx) => {
    const [asked] = await tx.query<{
      conversation_id: string;
      seq: number;
      role: string;
      user_id: string;
      title: string;
      closed: boolean;
      access_digest: string;
    }>(
      `select m.conversation_id, m.seq, m.role, c.user_id, c.title,
              c.closed_at is not null as closed, c.access_digest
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
      grounds: unknown;
      grounds_overflow: boolean;
    }>(
      `select seq, parts, stopped, to_char(created_at at time zone 'UTC', ${MS_TEXT}) as created_at,
              grounds, grounds_overflow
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
          parts: json<StoredPart[]>(reply.parts),
          stopped: reply.stopped,
          createdAt: reply.created_at,
        },
      },
      conversation: { closed: asked.closed, accessDigest: asked.access_digest },
      grounds: json<Grounds | null>(reply.grounds) ?? {},
      groundsOverflow: reply.grounds_overflow,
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

/** The most conversations one run of `ai.conversations.expire` deletes (§2.26). */
export const EXPIRE_BATCH = 500;

/**
 * Deletes at most `EXPIRE_BATCH` conversations of the run's tenant whose `expires_at` is before
 * `now`, the longest expired first, with their messages (the foreign key cascades), in one
 * `ctx.commit` with the job's actor: audit `ai.conversations_expire` and the event
 * `ai.conversations_expired`, the count only. A conversation another transaction holds (a question
 * being added moves its `expires_at`) is passed over. Nothing is written when none has expired.
 * Returns the number deleted.
 */
export async function expireConversations(
  ctx: Pick<JobContext, 'tenantId' | 'db' | 'actor' | 'commit'>,
  now: Date,
): Promise<number> {
  const at = now.toISOString();
  const [due] = await ctx.db.read((tx) =>
    tx.query(
      `select 1 as due from tenant.ai_conversations
        where tenant_id = $1::uuid and expires_at < $2::timestamptz
        limit 1`,
      [tx.tenantId, at],
    ),
  );
  if (!due) return 0;
  const { count } = await ctx.commit<{ count: number }>({
    actor: ctx.actor,
    action: 'ai.conversations_expire',
    object: { kind: 'ai_conversation', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query(
        `with due as materialized (
           select id from tenant.ai_conversations
            where tenant_id = $1::uuid and expires_at < $2::timestamptz
            order by expires_at
            limit $3
              for update skip locked
         )
         delete from tenant.ai_conversations c using due
          where c.tenant_id = $1::uuid and c.id = due.id
          returning 1 as deleted`,
        [tx.tenantId, at, EXPIRE_BATCH],
      );
      return { count: rows.length };
    },
    audit: (r) => ({ count: r.count }),
    events: (r) => [{ topic: 'ai.conversations_expired', payload: { count: r.count } }],
  });
  return count;
}

/** A stored message of a conversation, as `ai.conversationGet` and the history read it. */
export interface StoredMessage {
  seq: number;
  role: 'user' | 'assistant';
  parts: StoredPart[];
  /** Null for a question. */
  stopped: Stopped | null;
  createdAt: string;
  grounds: Grounds;
  groundsOverflow: boolean;
}

/** A message the reader may see: a withheld answer has no parts. */
export interface ShownMessage {
  seq: number;
  role: 'user' | 'assistant';
  parts: StoredPart[];
  stopped: Stopped | null;
  withheld: boolean;
  createdAt: string;
}

/** The messages of a conversation in `seq` order, as stored. */
export async function readMessages(db: TenantDb, conversationId: string): Promise<StoredMessage[]> {
  const rows = await db.read((tx) =>
    tx.query<{
      seq: number;
      role: 'user' | 'assistant';
      parts: unknown;
      stopped: Stopped | null;
      created_at: string;
      grounds: unknown;
      grounds_overflow: boolean;
    }>(
      `select seq, role, parts, stopped,
              to_char(created_at at time zone 'UTC', ${MS_TEXT}) as created_at,
              grounds, grounds_overflow
         from tenant.ai_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid
        order by seq`,
      [tx.tenantId, conversationId],
    ),
  );
  return rows.map((r) => ({
    seq: r.seq,
    role: r.role,
    parts: json<StoredPart[] | null>(r.parts) ?? [],
    stopped: r.stopped,
    createdAt: r.created_at,
    grounds: json<Grounds | null>(r.grounds) ?? {},
    groundsOverflow: r.grounds_overflow,
  }));
}

/**
 * Whether a stored answer may be shown to the reader again (§2.24): never when its grounds
 * overflowed; otherwise when every id of its grounds comes back from the reader's own store
 * (`checkGrounds`). An answer without grounds drew on no record and is shown.
 */
export async function answerShown(
  reader: GroundsReader,
  message: { grounds: Grounds; groundsOverflow: boolean },
  memo: GroundsMemo = new Map(),
): Promise<boolean> {
  if (message.groundsOverflow) return false;
  return checkGrounds(reader, message.grounds, memo);
}

/**
 * The stored messages as the reader may see them: a question as stored; an answer whose grounds
 * do not all come back (or overflowed) withheld, with no parts. One memo for all, so an id that
 * several answers drew on is read once.
 */
export async function visibleMessages(
  reader: GroundsReader,
  messages: readonly StoredMessage[],
): Promise<ShownMessage[]> {
  const memo: GroundsMemo = new Map();
  const shown: ShownMessage[] = [];
  for (const m of messages) {
    const withheld = m.role === 'assistant' && !(await answerShown(reader, m, memo));
    shown.push({
      seq: m.seq,
      role: m.role,
      parts: withheld ? [] : m.parts,
      stopped: m.stopped,
      withheld,
      createdAt: m.createdAt,
    });
  }
  return shown;
}

/**
 * The history the model is given for the next question (§2.24): only what `ai.conversationGet`
 * would show, and of a withheld answer neither its text nor the question it answered, so a
 * withheld paraphrase never reaches a new answer (and its grounds are not carried on).
 */
export async function readHistory(
  reader: GroundsReader,
  db: TenantDb,
  conversationId: string,
): Promise<HistoryMessage[]> {
  const stored = await readMessages(db, conversationId);
  const shown = await visibleMessages(reader, stored);
  const withheld = new Set(shown.filter((m) => m.withheld).map((m) => m.seq));
  return stored
    .filter((m) => !withheld.has(m.seq) && !(m.role === 'user' && withheld.has(m.seq + 1)))
    .map((m) => ({
      seq: m.seq,
      role: m.role,
      text: textOf(m.parts),
      grounds: m.grounds,
      groundsOverflow: m.groundsOverflow,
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
    parts: StoredPart[];
    stopped: Stopped;
    grounds: Grounds;
    groundsOverflow: boolean;
    model: string;
    tokens: number;
    /** The changes it proposed; `parts` holds the id of each. */
    proposals: ProposalDraft[];
  };
  /** Days the conversation is kept after this answer (`conversationDaysOf(ctx.limits)`). */
  keepDays: number;
  /**
   * Runs in the same transaction, after the messages; `seq` is the one of the answer. What it throws
   * rolls all of it back. The events it answers go out with the conversation's own. Only the end of
   * an assistant's turn has one (`../assistant/turns/end.ts`).
   */
  also?(tx: TenantWriteTx, at: { conversationId: string; seq: number }): Promise<OutboxEvent[]>;
}

/** A write that failed on a message id already stored (`tenant.ai_messages` is unique on it). */
export const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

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
  proposalIds: string[];
  /** Of `Exchange.also`. */
  events: OutboxEvent[];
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
      return writeMessages(tx, id, actor.userId, title, 0, true, exchange);
    },
    audit: auditOf,
    events: (r) => [
      { topic: 'ai.conversation_created', payload: eventOf(r, actor.userId) },
      ...r.events,
    ],
  });
  return answerOf(stored, exchange);
}

/**
 * Adds a question and its answer to the actor's conversation `conversationId`: `NotFoundError`
 * when it is not theirs, `ValidationError` `conversation_closed` or `conversation_full` when the
 * locked row says so; `conversation_closed` too when its stored access digest is not
 * `exchange.accessDigest` (the caller then closes it with `closeConversation`).
 */
export async function appendExchange(
  db: TenantDb,
  actor: Actor & { userId: string },
  conversationId: string,
  exchange: Exchange & { accessDigest: string },
): Promise<ConverseAnswer> {
  let locked: { title: string; messageCount: number } | undefined;
  const stored = await commitChange(db, {
    actor,
    action: 'ai.message_add',
    object: { kind: 'ai_conversation', id: conversationId },
    authorize: async () => {},
    validate: async (tx) => {
      const [row] = await tx.query<{
        title: string;
        closed: boolean;
        message_count: number;
        access_digest: string;
      }>(
        `select title, closed_at is not null as closed, message_count, access_digest
           from tenant.ai_conversations
          where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid
          for update`,
        [tx.tenantId, conversationId, actor.userId],
      );
      if (!row) throw new NotFoundError('no conversation of this user with that id');
      // A digest other than the stored one: the caller closes it (`closeConversation`) and refuses.
      if (row.closed || row.access_digest !== exchange.accessDigest) {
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
      return writeMessages(tx, conversationId, actor.userId, title, messageCount, false, exchange);
    },
    audit: auditOf,
    events: (r) => [{ topic: 'ai.message_added', payload: eventOf(r, actor.userId) }, ...r.events],
  });
  return answerOf(stored, exchange);
}

/**
 * Writes the question (`seq` after `before`) and the answer (the next) of a conversation, the
 * proposals of the answer, and what goes with them (`Exchange.also`).
 */
async function writeMessages(
  tx: TenantWriteTx,
  conversationId: string,
  userId: string,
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
  await insertProposals(
    tx,
    { conversationId, messageSeq: questionSeq + 1, userId },
    answer.proposals,
  );
  const events = (await exchange.also?.(tx, { conversationId, seq: questionSeq + 1 })) ?? [];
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
    proposalIds: answer.proposals.map((p) => p.id),
    events,
  };
}

/** The audit detail: ids, numbers and counts; never text, parts, grounds or proposed values. */
const auditOf = (r: Stored) => ({
  conversationId: r.conversationId,
  questionMessageId: r.questionId,
  answerMessageId: r.answerId,
  questionSeq: r.questionSeq,
  seq: r.seq,
  messageCount: r.messageCount,
  tokens: r.tokens,
  groundsCount: r.groundsCount,
  ...(r.proposalIds.length > 0 ? { proposalIds: r.proposalIds } : {}),
});

const eventOf = (r: Stored, userId: string) => ({
  conversationId: r.conversationId,
  userId,
  seq: r.seq,
  messageCount: r.messageCount,
  tokens: r.tokens,
});
