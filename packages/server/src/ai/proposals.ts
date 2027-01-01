// The stored proposals of the assistant (docs/design/part-13.md §4.5; track T13B): the reads and
// writes of `tenant.ai_proposals`. What the person is shown of them is in `./shown.ts`.
//
// Confirm and dismiss (`confirmProposal`, `dismissProposal` of `./actions.ts`, T13BS03A) decide a
// proposal in short writes here, each one `commitChange`. `beginProposal` marks it as begun before
// the action runs and `finishProposal` marks it after; the action itself is between the two, in a
// transaction of its own. After a crash in between, the row is begun (`isBegun`) and the history of
// the record says whether the action was carried out (`./evidence.ts`). Audit details and events hold
// ids, never values.
//
// Two ways to begin, one meaning (TAS1S06a): a proposal of the chat stays `proposed` and gets its
// `decided_at`; one of a turn of the assistant becomes `running`, and older rows of a turn may have
// the first form. Only `isBegun` tells them apart from an open one. A begun one of which nothing was
// saved can be opened again (`reopenProposal`); one of the kind `action` of which nobody can say it is
// `unknown` (TAS1S06b). Locks are taken in the order
// conversation, turn, proposals by id (`../assistant/turns/store.ts`).
//
// What was saved without a question has an audit action of its own, `ai.action_auto`: the store's own row
// names the user only. The two are joined by the command id and the record.
import { commitChange, type TenantDb, type TenantWriteTx, type ValidationIssue } from '@erp/db';
import type { RecordRow, ValuesPatch } from '@erp/records';
import { type Lease, lockTurn, readTurn } from '../assistant/turns/store.ts';
import type { QuotaRefusal } from '../limits/quota.ts';
import type { TenantContext } from '../middleware/context.ts';
import { storableJson } from '../storable-text.ts';
import type { ProposalAction, ProposalDraft, ProposalResult } from './actions.ts';
import {
  actorOf,
  closedFor,
  digestOf,
  findConversation,
  type OwnWriter,
  readerOf,
} from './conversations.ts';
import { evidenceOf, idIn, type TenantRunner } from './evidence.ts';
import { checkGrounds, type Grounds } from './grounds.ts';
import type { AnswerPart } from './parts.ts';

/** How long a proposal can be confirmed. */
export const PROPOSAL_MINUTES = 60;

type ProposalPart = Extract<AnswerPart, { kind: 'proposal' }>;

/** A proposal as stored; `state` is the stored one, `pastExpiry` by the database's clock. */
export interface ProposalRow {
  id: string;
  /** Null, with `messageSeq`, for a proposal of a turn that has not ended yet. */
  conversationId: string | null;
  messageSeq: number | null;
  /** The turn of the assistant that made it; null for one of the chat. */
  turnId: string | null;
  userId: string;
  kind: ProposalPart['action'];
  typeId: string | null;
  recordId: string | null;
  expectedVersion: number | null;
  values: ValuesPatch | null;
  workflowId: string | null;
  /** The record a workflow is started on; `recordId` is only of a create or an update. */
  workflowRecordId: string | null;
  /** The two of the kind `action`; null for the others. */
  procedure: string | null;
  input: unknown;
  commandId: string;
  /** The proposals of the same turn to confirm before this one: their records are named in it. */
  dependsOn: string[];
  state: ProposalPart['state'];
  /** Of a confirmed one what it gave, of a failed one why. */
  result: ProposalResult | { code: string } | null;
  /** Confirm was pressed, or the proposal is decided. */
  decided: boolean;
  /** The seconds since then, by the database's clock; null when it is open. */
  begunFor: number | null;
  /** What confirmed one of a turn: a press, the user's words or the switch. */
  decidedBy: 'user' | 'words' | 'switch' | null;
  createdAt: string;
  expiresAt: string;
  pastExpiry: boolean;
}

/** Who confirms a proposal, and from where; a press of the button has no lease. */
export interface ConfirmedBy {
  decidedBy: 'user' | 'words' | 'switch';
  /**
   * The turn of the caller. It is the turn of the proposal while that has no conversation;
   * otherwise it may be a later one. Nothing is started for a call that has lost it.
   */
  lease?: Lease;
  /**
   * The row is `running` already: `now` by this very call (its first run), `before` by an earlier
   * one (a repeat). Nothing is started then: a row that is not begun after all is refused.
   */
  begun?: 'now' | 'before';
  /**
   * Of a press: the fingerprint of the card the user saw (`cardHashOf`). A proposal of a turn is not
   * begun by a press without it, or with another one than its card has now.
   */
  cardHash?: string | undefined;
  /** Runs in the transaction that begins the proposal, only when this call begins it. */
  also?(tx: TenantWriteTx): Promise<void>;
}

const json = <T>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;

/** Where a proposal comes from: an answer of the chat, or a turn that has no message yet. */
export type ProposalOrigin =
  | { conversationId: string; messageSeq: number; userId: string }
  | {
      turnId: string;
      /** Unique in the turn, so it goes with one draft. */
      turnKey: string;
      dependsOn: readonly string[];
      userId: string;
      /** The row begins `running`, confirmed by this. */
      decidedBy?: 'switch' | undefined;
    };

/**
 * Writes proposals: those of one answer, in the transaction that writes the answer, or the one of a
 * turn (`storeInTurn`).
 */
export async function insertProposals(
  tx: TenantWriteTx,
  of: ProposalOrigin,
  drafts: readonly ProposalDraft[],
): Promise<void> {
  const chat = 'conversationId' in of ? of : null;
  const turn = 'turnId' in of ? of : null;
  for (const { id, commandId, action } of drafts) {
    await tx.query(
      `insert into tenant.ai_proposals
         (tenant_id, id, conversation_id, message_seq, user_id, kind, type_id, record_id,
          expected_version, "values", workflow_id, workflow_record_id, command_id, expires_at,
          turn_id, turn_key, depends_on, decided_by, procedure, input, state, decided_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6, $7::uuid, $8::uuid,
               $9, $10::jsonb, $11::uuid, $12::uuid, $13::uuid,
               now() + make_interval(mins => $14::int),
               $15::uuid, $16, $17::uuid[], $18::text, $19::text, $20::jsonb,
               case when $18::text is null then 'proposed' else 'running' end,
               case when $18::text is null then null else now() end)`,
      [
        tx.tenantId,
        id,
        chat?.conversationId ?? null,
        chat?.messageSeq ?? null,
        of.userId,
        action.kind,
        ...changeColumns(action),
        commandId,
        PROPOSAL_MINUTES,
        turn?.turnId ?? null,
        turn?.turnKey ?? null,
        turn?.dependsOn ?? [],
        turn?.decidedBy ?? null,
        ...(action.kind === 'action'
          ? [action.procedure, storableJson(JSON.stringify(action.input))]
          : [null, null]),
      ],
    );
  }
}

/** The columns `type_id` to `workflow_record_id`; one of the kind `action` has none of them. */
function changeColumns(action: ProposalAction): unknown[] {
  switch (action.kind) {
    case 'action':
      return [null, null, null, null, null, null];
    case 'workflow':
      return [null, null, null, null, action.workflowId, action.recordId ?? null];
    default:
      return [
        action.typeId,
        action.recordId,
        action.kind === 'update' ? action.expectedVersion : null,
        storableJson(JSON.stringify(action.values)),
        null,
        null,
      ];
  }
}

interface RawProposal extends Record<string, unknown> {
  id: string;
  conversation_id: string | null;
  message_seq: number | null;
  turn_id: string | null;
  user_id: string;
  kind: ProposalRow['kind'];
  type_id: string | null;
  record_id: string | null;
  expected_version: number | null;
  values: unknown;
  workflow_id: string | null;
  workflow_record_id: string | null;
  procedure: string | null;
  input: unknown;
  command_id: string;
  depends_on: unknown;
  state: ProposalRow['state'];
  result: unknown;
  decided: boolean;
  begun_for: string | number | null;
  decided_by: ProposalRow['decidedBy'];
  created_at: string;
  expires_at: string;
  past_expiry: boolean;
}

const stamp = (column: string) =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ${column}`;
const COLUMNS = `
  id, conversation_id, message_seq, turn_id, user_id, kind, type_id, record_id,
  expected_version, "values", workflow_id, workflow_record_id, procedure, input, command_id,
  to_jsonb(depends_on) as depends_on, state, result, decided_at is not null as decided,
  extract(epoch from now() - decided_at)::float8 as begun_for,
  decided_by, ${stamp('created_at')}, ${stamp('expires_at')}, expires_at <= now() as past_expiry`;
const SELECT_PROPOSALS = `select ${COLUMNS} from tenant.ai_proposals`;

const rowOf = (r: RawProposal): ProposalRow => ({
  id: r.id,
  conversationId: r.conversation_id,
  messageSeq: r.message_seq,
  turnId: r.turn_id,
  userId: r.user_id,
  kind: r.kind,
  typeId: r.type_id,
  recordId: r.record_id,
  expectedVersion: r.expected_version,
  values: json<ValuesPatch | null>(r.values),
  workflowId: r.workflow_id,
  workflowRecordId: r.workflow_record_id,
  procedure: r.procedure,
  input: json<unknown>(r.input),
  commandId: r.command_id,
  dependsOn: json<string[]>(r.depends_on),
  state: r.state,
  result: json<ProposalRow['result']>(r.result),
  decided: r.decided,
  begunFor: r.begun_for === null ? null : Number(r.begun_for),
  decidedBy: r.decided_by,
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  pastExpiry: r.past_expiry,
});

/** The proposals of `userId` among `ids`, by id; another user's or an unknown id is not in it. */
export async function readProposals(
  db: TenantDb,
  userId: string,
  ids: readonly string[],
): Promise<Map<string, ProposalRow>> {
  if (ids.length === 0) return new Map();
  const rows = await db.read((tx) =>
    tx.query<RawProposal>(
      `${SELECT_PROPOSALS}
        where tenant_id = $1::uuid and user_id = $2::uuid
          and id in (select jsonb_array_elements_text($3::jsonb)::uuid)`,
      [tx.tenantId, userId, JSON.stringify([...new Set(ids)])],
    ),
  );
  return new Map(rows.map((r) => [r.id, rowOf(r)]));
}

/**
 * The proposals that the turn `turnId` of `userId` has made, the oldest first; with `turnKey` only
 * the one that has the key (a failed one has none).
 */
export async function proposalsOfTurn(
  runner: TenantRunner,
  userId: string,
  turnId: string,
  turnKey: string | null = null,
): Promise<ProposalRow[]> {
  const rows = await runner.query<RawProposal>(
    `${SELECT_PROPOSALS}
      where tenant_id = $1::uuid and user_id = $2::uuid and turn_id = $3::uuid
        and ($4::text is null or turn_key = $4)
      order by ai_proposals.created_at, id`,
    [runner.tenantId, userId, turnId, turnKey],
  );
  return rows.map(rowOf);
}

/**
 * Gives the proposals of a turn that stand in no conversation the message that tells of them, in the
 * transaction that writes it, after the turn (lock order). Answers their ids.
 */
export async function placeProposals(
  tx: TenantWriteTx,
  of: { userId: string; turnId: string },
  at: { conversationId: string; seq: number },
): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `with untold as materialized (
       select id from tenant.ai_proposals
        where tenant_id = $1::uuid and user_id = $2::uuid and turn_id = $3::uuid
          and conversation_id is null
        order by id
          for update
     )
     update tenant.ai_proposals p set conversation_id = $4::uuid, message_seq = $5
       from untold where p.tenant_id = $1::uuid and p.id = untold.id
     returning p.id::text as id`,
    [tx.tenantId, of.userId, of.turnId, at.conversationId, at.seq],
  );
  return rows.map(({ id }) => id);
}

// ---------- confirm and dismiss (T13BS03A) ----------

/** Why a proposal could not be confirmed or dismissed. */
export type ProposalRefusalCode =
  | 'feature_off'
  | 'support_session'
  | 'preview'
  | 'read_only'
  | 'not_found'
  | 'conversation_closed'
  | 'answer_withheld'
  | 'not_open'
  | 'expired'
  | 'confirm_first'
  | 'quota'
  | 'forbidden'
  | 'conflict'
  | 'invalid'
  | 'limit_runs'
  | 'command_used'
  /** The card is another one than the user saw, or the press does not say which one that was. */
  | 'card_changed'
  /** Another call is saving it, or began to: nothing was run. */
  | 'running'
  /** Staff has stopped the assistant, or its saves, for everyone. */
  | 'assistant_off';

/** `quota`: the quota; `conflict`: the record as the person may see it; `invalid`: the issues. */
export type ProposalRefusalData =
  | QuotaRefusal
  | { current: RecordRow; fields?: string[] }
  | { issues: ValidationIssue[] };

/**
 * A refused confirm or dismiss. `from` is `action` when the action itself was refused (the
 * proposal is then `failed` with the code), so its `not_found` (the record or its type is gone) is
 * told from the one of a proposal that is not the caller's. `stored` is the code the failed
 * proposal keeps.
 */
export class ProposalRefusal extends Error {
  constructor(
    readonly code: ProposalRefusalCode,
    readonly data?: ProposalRefusalData,
    readonly from: 'proposal' | 'action' = 'proposal',
    readonly stored: ProposalRefusalCode = code,
  ) {
    super(`the proposal was refused: ${code}`);
    this.name = 'ProposalRefusal';
  }
}

/**
 * Whether what the proposal was made from may still be read: its values may be copied from there.
 * When the grounds overflowed they cannot be checked, so only the start of a workflow holds, which has
 * no values: its own checks read its record again.
 */
async function groundsHold(
  ctx: TenantContext,
  row: ProposalRow,
  of: { grounds: Grounds; overflow: boolean },
): Promise<boolean> {
  return of.overflow ? row.kind === 'workflow' : checkGrounds(readerOf(ctx), of.grounds);
}

/** The grounds of the answer the proposal stands in; null when the message is gone. */
async function groundsOfMessage(ctx: TenantContext, row: ProposalRow) {
  const [message] = await ctx.db.read((tx) =>
    tx.query<{ grounds: unknown; grounds_overflow: boolean }>(
      `select grounds, grounds_overflow from tenant.ai_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and seq = $3`,
      [tx.tenantId, row.conversationId, row.messageSeq],
    ),
  );
  return message
    ? { grounds: json<Grounds | null>(message.grounds) ?? {}, overflow: message.grounds_overflow }
    : null;
}

/**
 * Whether the person may still act on the proposal: `closed` when its conversation is not theirs,
 * gone or closed, or its access digest is not the caller's (which closes it now); `withheld` when
 * the grounds of its answer no longer hold; otherwise `open`.
 *
 * A proposal of a turn whose end is not written has no conversation. Only a call that was given the
 * lease of that turn may act on it, by the access digest and the grounds of the turn; anyone else is
 * refused with `not_open`, and nothing is closed. Whether the lease is still the call's is asked
 * when the proposal is begun (`lockOpen`).
 */
export async function scopeOf(
  ctx: TenantContext,
  row: ProposalRow,
  lease?: Lease,
): Promise<'open' | 'closed' | 'withheld'> {
  const { conversationId, turnId } = row;
  if (conversationId === null) {
    const turn =
      lease && lease.turnId === turnId ? await readTurn(ctx.db, ctx.user.id, turnId) : null;
    if (!turn) throw new ProposalRefusal('not_open');
    if (turn.accessDigest !== digestOf(ctx)) return 'closed';
    const { grounds, groundsOverflow: overflow } = turn;
    return (await groundsHold(ctx, row, { grounds, overflow })) ? 'open' : 'withheld';
  }
  const conversation = await findConversation(ctx.db, ctx.user.id, conversationId);
  if (!conversation || (await closedFor(ctx, conversation, digestOf(ctx)))) return 'closed';
  const of = await groundsOfMessage(ctx, row);
  return of && (await groundsHold(ctx, row, of)) ? 'open' : 'withheld';
}

/**
 * Whether the proposal was begun and the outcome may not be marked yet, in either form (see the
 * head of this file). A `failed` one counts: a call may have marked it while another, which then
 * died, wrote the record. So does an `unknown` one: what it left may be found later.
 */
export const isBegun = (row: ProposalRow): boolean =>
  row.state === 'running' ||
  row.state === 'unknown' ||
  (row.decided && (row.state === 'proposed' || row.state === 'failed'));

/** What a confirmed row gave; null for any other. */
export const resultOf = (row: ProposalRow): ProposalResult | null =>
  row.state === 'confirmed' && row.result && !('code' in row.result) ? row.result : null;

/**
 * Refuses a proposal that is decided, or past its hour by the database's clock. The hour of a
 * proposal of a turn counts only until it is begun; one of the chat is not performed again after it.
 */
export function refuseUnlessProposed(row: ProposalRow): void {
  if (row.state !== 'proposed' && row.state !== 'running') throw new ProposalRefusal('not_open');
  if (row.pastExpiry && !(row.turnId !== null && isBegun(row))) {
    throw new ProposalRefusal('expired');
  }
}

/** The action of each write of a proposal, and the topic of its event. */
const TOPICS = {
  'ai.action_start': 'ai.action_started',
  'ai.action_confirm': 'ai.action_confirmed',
  /** Saved by the user's words and their switch, with no question (TAS1S08). */
  'ai.action_auto': 'ai.action_auto_saved',
  'ai.action_fail': 'ai.action_failed',
  'ai.action_dismiss': 'ai.action_dismissed',
  'ai.action_unknown': 'ai.action_unknown',
  'ai.action_reopen': 'ai.action_reopened',
} as const;

/** Thrown inside `decide`'s write when there is nothing to write; never leaves it. */
class NothingToWrite extends Error {}

/** What a write of a proposal answers: the row as written, and what the audit row adds to its ids. */
interface Written {
  row: ProposalRow;
  detail?: Record<string, string | number>;
}

/**
 * One write of a proposal in one `commitChange`. `write` takes the locks, throws a refusal and
 * answers null when there is nothing to write; then nothing is, no audit row either.
 */
async function decide(
  ctx: OwnWriter,
  id: string,
  action: keyof typeof TOPICS,
  write: (tx: TenantWriteTx) => Promise<Written | null>,
): Promise<void> {
  /** The ids of a proposal of a turn name it; the others are written as they always were. */
  const placeOf = ({ conversationId, turnId }: ProposalRow) => ({
    conversationId,
    ...(turnId === null ? {} : { turnId }),
  });
  try {
    await commitChange(ctx.db, {
      actor: actorOf(ctx),
      action,
      object: { kind: 'ai_proposal', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const written = await write(tx);
        if (!written) throw new NothingToWrite();
        return written;
      },
      audit: ({ row, detail }) => ({
        ...placeOf(row),
        proposalId: id,
        commandId: row.commandId,
        kind: row.kind,
        // A path of the contract: the audit log leaves out what is about a person's own things by it.
        ...(row.procedure === null ? {} : { procedure: row.procedure }),
        ...detail,
      }),
      events: ({ row }) => [
        {
          topic: TOPICS[action],
          payload: { ...placeOf(row), proposalId: id, userId: ctx.user.id },
        },
      ],
    });
  } catch (error) {
    if (!(error instanceof NothingToWrite)) throw error;
  }
}

/** What an open proposal is to the statement that begins it; the hour by the database's clock. */
const IS_OPEN = `state = 'proposed' and decided_at is null and expires_at > now()`;

/**
 * Sets the state of a proposal and answers the row as written; null when it is gone, or not as
 * `only` says. A failed one gives its key in the turn up, so the same change can be proposed there
 * again.
 */
async function setState(
  tx: TenantWriteTx,
  row: ProposalRow,
  to: {
    state: ProposalRow['state'];
    result?: ProposalResult | { code: string };
    /** Kept when the row has one already. */
    decidedBy?: ProposalRow['decidedBy'];
  },
  only = 'true',
): Promise<ProposalRow | null> {
  const [raw] = await tx.query<RawProposal>(
    `update tenant.ai_proposals
        set state = $3::text, result = $4::jsonb, decided_at = coalesce(decided_at, now()),
            decided_by = coalesce(decided_by, $5::text),
            turn_key = case when $3::text = 'failed' then null else turn_key end
      where tenant_id = $1::uuid and id = $2::uuid and ${only}
      returning ${COLUMNS}`,
    [
      tx.tenantId,
      row.id,
      to.state,
      to.result ? JSON.stringify(to.result) : null,
      to.decidedBy ?? null,
    ],
  );
  return raw ? rowOf(raw) : null;
}

/** The user's proposals `ids` as they are now, locked in the order of their ids. */
async function lockProposals(
  tx: TenantWriteTx,
  userId: string,
  ids: readonly string[],
): Promise<Map<string, ProposalRow>> {
  const rows = await tx.query<RawProposal>(
    `${SELECT_PROPOSALS}
      where tenant_id = $1::uuid and user_id = $2::uuid
        and id in (select jsonb_array_elements_text($3::jsonb)::uuid)
      order by id
        for update`,
    [tx.tenantId, userId, JSON.stringify(ids)],
  );
  return new Map(rows.map((r) => [r.id, rowOf(r)]));
}

/** The caller's proposal as it is now, locked; null when it is gone. */
const lockProposal = async (tx: TenantWriteTx, row: ProposalRow): Promise<ProposalRow | null> =>
  (await lockProposals(tx, row.userId, [row.id])).get(row.id) ?? null;

/**
 * Locks the conversation of the proposal, if it has one, the turn of `lease`, if one is given, and
 * then the proposal with those to confirm before it (`removeConversation` and its cascade take the
 * same order). Answers them as they are now, by id, and whether the person may still begin it: the
 * conversation is not closed, and its digest and the one of the turn are the caller's. Refuses
 * `not_found` when the conversation is gone; `TurnLostError` when the call does not hold the turn any
 * more.
 */
async function lockWithProposal(
  tx: TenantWriteTx,
  ctx: TenantContext,
  row: ProposalRow,
  lease?: Lease,
): Promise<{ locked: Map<string, ProposalRow>; open: boolean }> {
  const digest = digestOf(ctx);
  let open = true;
  if (row.conversationId !== null) {
    const [conversation] = await tx.query<{ closed: boolean; access_digest: string }>(
      `select closed_at is not null as closed, access_digest
         from tenant.ai_conversations
        where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid
          for update`,
      [tx.tenantId, row.conversationId, row.userId],
    );
    if (!conversation) throw new ProposalRefusal('not_found');
    open = !conversation.closed && conversation.access_digest === digest;
  }
  // By the caller's own user id: a lease of a colleague's turn finds none.
  const turn = lease && (await lockTurn(tx, { ...lease, userId: ctx.user.id }));
  if (turn && turn.accessDigest !== digest) open = false;
  return { locked: await lockProposals(tx, row.userId, [...row.dependsOn, row.id]), open };
}

/**
 * `lockWithProposal` for a proposal that is to be begun or turned down: the proposal as it is now, and
 * whether all before it are confirmed. Refuses `not_found` when it is gone and `conversation_closed`
 * when it is not open to the person any more.
 */
async function lockOpen(
  tx: TenantWriteTx,
  ctx: TenantContext,
  row: ProposalRow,
  lease?: Lease,
): Promise<{ now: ProposalRow; ready: boolean }> {
  const { locked, open } = await lockWithProposal(tx, ctx, row, lease);
  const now = locked.get(row.id);
  if (!now) throw new ProposalRefusal('not_found');
  if (!open) throw new ProposalRefusal('conversation_closed');
  return { now, ready: now.dependsOn.every((id) => locked.get(id)?.state === 'confirmed') };
}

/**
 * Marks that the action of the proposal starts (audit `ai.action_start`), or refuses it: `running`
 * for one of a turn, `decided_at` alone for one of the chat. Nothing is written when another call
 * began it or finished it, and the lease of the caller is not asked then: what was begun before a
 * cancel is finished. Answers the row as it is now: a `confirmed` one has its result and is not to
 * be performed again. `started`: this very call changed the row from open to begun, which one call
 * alone can say. A press that finishes what the switch began, and nothing had saved, is the user's
 * "yes": the row says so from then on.
 */
export async function beginProposal(
  ctx: TenantContext,
  row: ProposalRow,
  by: ConfirmedBy = { decidedBy: 'user' },
): Promise<{ row: ProposalRow; started: boolean }> {
  const begun = by.begun !== undefined || isBegun(row);
  let found = row;
  let started = false;
  await decide(ctx, row.id, 'ai.action_start', async (tx) => {
    const { now, ready } = await lockOpen(tx, ctx, row, begun ? undefined : by.lease);
    found = now;
    if (now.state === 'confirmed') return null;
    refuseUnlessProposed(now);
    const isOpen = !isBegun(now);
    // Opened again meanwhile: whoever came to finish it starts nothing.
    if (isOpen && begun) throw new ProposalRefusal('not_open');
    // Asked of one that was stored as `running` too: the store takes a link to a record that is not
    // there. It stays as it is.
    if (!ready) throw new ProposalRefusal('confirm_first');
    const isTaken =
      now.state === 'running' && now.decidedBy === 'switch' && by.decidedBy === 'user';
    if (!isOpen && !(isTaken && (await evidenceOf(tx, now)) === null)) return null;
    if (isTaken) {
      found = await takeOver(tx, now);
      return { row: found, detail: { decidedBy: by.decidedBy } };
    }
    const ofTurn = row.turnId !== null;
    const to = ofTurn
      ? { state: 'running' as const, decidedBy: by.decidedBy }
      : { state: 'proposed' as const };
    const set = await setState(tx, row, to, IS_OPEN);
    if (!set) throw new ProposalRefusal('not_open');
    await by.also?.(tx);
    found = set;
    started = true;
    return { row: set, ...(ofTurn ? { detail: { decidedBy: by.decidedBy } } : {}) };
  });
  return { row: found, started };
}

/** A `running` proposal is the user's from now on, whoever began it. */
async function takeOver(tx: TenantWriteTx, row: ProposalRow): Promise<ProposalRow> {
  const [raw] = await tx.query<RawProposal>(
    `update tenant.ai_proposals set decided_by = 'user'
      where tenant_id = $1::uuid and id = $2::uuid and state = 'running'
      returning ${COLUMNS}`,
    [tx.tenantId, row.id],
  );
  if (!raw) throw new Error('the locked proposal was not found');
  return rowOf(raw);
}

/**
 * Opens a begun proposal of a turn again, when nothing of it was run or saved: nobody decided it, so it
 * can be confirmed or dismissed as before. Only one that is `running` and has left no evidence, both
 * looked at under the locks; with `lease` only while the caller holds that turn (`TurnLostError`). One
 * that the switch began gets a new hour: the user has never seen its card. One that somebody else took
 * over since the caller read it stays theirs: a press may be saving it.
 * Answers what the action gave when it was carried out after all, which is marked then; else null.
 */
export async function reopenProposal(
  ctx: TenantContext,
  row: ProposalRow,
  lease?: Lease,
): Promise<ProposalResult | null> {
  let done: ProposalResult | null = null;
  await decide(ctx, row.id, 'ai.action_reopen', async (tx) => {
    const now = (await lockWithProposal(tx, ctx, row, lease)).locked.get(row.id);
    done = (now && resultOf(now)) ?? (await evidenceOf(tx, row));
    if (done !== null || now?.state !== 'running') return null;
    if (now.decidedBy !== row.decidedBy) return null;
    const [raw] = await tx.query<RawProposal>(
      `update tenant.ai_proposals
          set state = 'proposed', decided_at = null, decided_by = null, result = null,
              expires_at = case when decided_by = 'switch'
                                then now() + make_interval(mins => $3::int) else expires_at end
        where tenant_id = $1::uuid and id = $2::uuid and state = 'running'
        returning ${COLUMNS}`,
      [tx.tenantId, row.id, PROPOSAL_MINUTES],
    );
    return raw ? { row: rowOf(raw) } : null;
  });
  return done && markConfirmed(ctx, row, done);
}

/**
 * Marks the outcome of a begun proposal; answers what the action gave, or null when it was refused
 * and is `failed`, or is `unknown`. A refused action whose command did write (`store.create` answers a repeat with
 * `NotFoundError` to a person who may create but not read) is done. The first result stays: a row
 * confirmed meanwhile keeps its own, and its one audit row. No lease is needed: a call that lost its
 * turn may still say what it saved.
 */
export async function finishProposal(
  ctx: OwnWriter,
  row: ProposalRow,
  outcome: { done: ProposalResult } | { refused: ProposalRefusalCode } | 'unknown',
): Promise<ProposalResult | null> {
  if (outcome !== 'unknown' && 'done' in outcome) return markConfirmed(ctx, row, outcome.done);
  const done = await (outcome === 'unknown'
    ? markUnknown(ctx, row)
    : markFailed(ctx, row, outcome.refused));
  return done && markConfirmed(ctx, row, done);
}

/**
 * Marks a begun proposal `unknown`, unless its action was carried out: then what it gave. For a repeat
 * that was refused: the first run may have saved something without leaving evidence.
 */
async function markUnknown(ctx: OwnWriter, row: ProposalRow): Promise<ProposalResult | null> {
  let done: ProposalResult | null = null;
  await decide(ctx, row.id, 'ai.action_unknown', async (tx) => {
    const now = await lockProposal(tx, row);
    done = (now && resultOf(now)) ?? (await evidenceOf(tx, row));
    if (done !== null || now?.state !== 'running') return null;
    const marked = await setState(tx, row, { state: 'unknown' });
    return marked && { row: marked };
  });
  return done;
}

/** Marks the proposal `failed`, unless its action was carried out: then what it gave. */
async function markFailed(
  ctx: OwnWriter,
  row: ProposalRow,
  code: ProposalRefusalCode,
): Promise<ProposalResult | null> {
  let done: ProposalResult | null = null;
  await decide(ctx, row.id, 'ai.action_fail', async (tx) => {
    const now = await lockProposal(tx, row);
    done = (now && resultOf(now)) ?? (await evidenceOf(tx, row));
    if (done !== null || (now?.state !== 'proposed' && now?.state !== 'running')) return null;
    const failed = await setState(tx, row, { state: 'failed', result: { code } });
    return failed && { row: failed, detail: { code } };
  });
  return done;
}

/**
 * Marks the proposal `confirmed` and writes the audit row of what was done, also when the row is
 * gone (its conversation was removed while the action ran). The version is the one the command
 * wrote: the answer to a repeated command is the record as it is now, which may be a later one.
 */
async function markConfirmed(
  ctx: OwnWriter,
  row: ProposalRow,
  done: ProposalResult,
): Promise<ProposalResult> {
  // One of a turn that was begun without a name for it was begun by a press.
  const deciderOf = ({ turnId, decidedBy }: ProposalRow) =>
    turnId === null ? null : (decidedBy ?? 'user');
  const decidedBy = deciderOf(row);
  let result = done;
  let other: ProposalRow | undefined;
  const action = decidedBy === 'switch' ? 'ai.action_auto' : 'ai.action_confirm';
  await decide(ctx, row.id, action, async (tx) => {
    const now = await lockProposal(tx, row);
    result = (now && resultOf(now)) ?? (await evidenceOf(tx, row)) ?? done;
    if (now?.state === 'confirmed') return null;
    // A press took it over while the call of the switch was saving: the audit row would say that
    // nobody was asked. The row of now names its own action.
    // One that was opened again meanwhile names nobody: whoever saved it is the one who came with it.
    if (now?.decidedBy && (deciderOf(now) === 'switch') !== (decidedBy === 'switch')) {
      other = now;
      return null;
    }
    const marked = (await setState(tx, row, { state: 'confirmed', result, decidedBy })) ?? row;
    const by = marked.decidedBy ?? decidedBy;
    return {
      row: marked,
      detail: {
        ...(row.typeId === null ? {} : { typeId: row.typeId }),
        ...(row.workflowId === null ? {} : { workflowId: row.workflowId }),
        ...(row.workflowRecordId === null ? {} : { recordId: row.workflowRecordId }),
        ...('done' in result ? actionDetail(row) : result),
        ...(by === null ? {} : { decidedBy: by }),
      },
    };
  });
  const taken = other as ProposalRow | undefined;
  return taken ? markConfirmed(ctx, taken, done) : result;
}

/**
 * What the audit row says of the input of an action of any kind: the record type it names, by id. No
 * other member: a field, a name or a value may be the user's own.
 */
function actionDetail({ input }: ProposalRow): Record<string, string> {
  const typeId = idIn(input, 'typeId');
  return typeId === null ? {} : { typeId };
}

/** Marks the proposal `dismissed`; nothing is written when it is already, a begun one is refused. */
export async function markDismissed(ctx: TenantContext, row: ProposalRow): Promise<void> {
  await decide(ctx, row.id, 'ai.action_dismiss', async (tx) => {
    const { now } = await lockOpen(tx, ctx, row);
    if (now.state === 'dismissed') return null;
    if (isBegun(now)) throw new ProposalRefusal('not_open');
    refuseUnlessProposed(now);
    const dismissed = await setState(tx, row, { state: 'dismissed' });
    return dismissed && { row: dismissed };
  });
}

/**
 * The action as stored. The kind is not narrowed: `performAction` refuses one it does not know,
 * and the record store or the start of a workflow checks the rest again.
 */
export const actionOf = (row: ProposalRow): ProposalAction => {
  switch (row.kind) {
    case 'workflow':
      return {
        kind: row.kind,
        workflowId: row.workflowId,
        ...(row.workflowRecordId === null ? {} : { recordId: row.workflowRecordId }),
      } as ProposalAction;
    case 'action':
      return { kind: row.kind, procedure: row.procedure, input: row.input } as ProposalAction;
    default:
      return {
        kind: row.kind,
        typeId: row.typeId,
        recordId: row.recordId,
        ...(row.kind === 'update' ? { expectedVersion: row.expectedVersion } : {}),
        values: row.values,
      } as ProposalAction;
  }
};
