// The stored proposals of the assistant (docs/design/part-13.md §4.5; track T13B): the reads and
// writes of `tenant.ai_proposals`, and the parts of an answer as the person is shown them.
//
// A message holds only the id of a proposal. Its part is made here from the row each time it is
// read, so it has the state of now and only values of fields the person may write now. A confirmed
// create or update is a copy of the record it wrote, and that record is not in the answer's
// grounds: its values and record id are shown only while the person's own store returns the record.
// The part of a workflow start names the workflow as it is published now, only while it is a button
// workflow of the person's roles, and its record only while the person may read the trigger's type.
//
// Confirm and dismiss (`confirmProposal`, `dismissProposal` of `./actions.ts`, T13BS03A) decide a
// proposal in short writes here, each one `commitChange`. `beginProposal` marks it as begun before
// the action runs and `finishProposal` marks it after; the action itself is between the two, in a
// transaction of its own. After a crash in between, the row is begun (`isBegun`) and the history of
// the record says whether the action was carried out (`carriedOut`): the record's version with the
// proposal's command id, which outlives the 14 days of the command log. Of a workflow start it is
// the run the command id started for this person. Audit details and events hold ids, never values.
//
// Two ways to begin, one meaning (TAS1S06a): a proposal of the chat stays `proposed` and gets its
// `decided_at`; one of a turn of the assistant becomes `running`, and older rows of a turn may have
// the first form. Only `isBegun` tells them apart from an open one. Locks are taken in the order
// conversation, turn, proposals by id (`../assistant/turns/store.ts`).
import {
  commitChange,
  ForbiddenError,
  type SqlRunner,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  type ValidationIssue,
} from '@erp/db';
import { NotFoundError, type RecordRow, type ValuesPatch, versionOfCommand } from '@erp/records';
import { type Lease, lockTurn, readTurn } from '../assistant/turns/store.ts';
import { readable } from '../feed/filter.ts';
import type { QuotaRefusal } from '../limits/quota.ts';
import type { TenantContext } from '../middleware/context.ts';
import { localeOf } from '../procedures/approvals.ts';
import { namedButtons } from '../procedures/workflows.ts';
import { storableJson } from '../storable-text.ts';
import { textIn } from '../workflows/render.ts';
import { triggerKeyOf } from '../workflows/runs.ts';
import type { ProposalAction, ProposalDraft, ProposalResult } from './actions.ts';
import {
  type AskedAnswer,
  actorOf,
  answerShown,
  closedFor,
  digestOf,
  findConversation,
  type OwnWriter,
  readerOf,
} from './conversations.ts';
import { checkGrounds, type Grounds } from './grounds.ts';
import type { AnswerPart, StoredPart } from './parts.ts';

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
          turn_id, turn_key, depends_on, decided_by, state, decided_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6, $7::uuid, $8::uuid,
               $9, $10::jsonb, $11::uuid, $12::uuid, $13::uuid,
               now() + make_interval(mins => $14::int),
               $15::uuid, $16, $17::uuid[], $18::text,
               case when $18::text is null then 'proposed' else 'running' end,
               case when $18::text is null then null else now() end)`,
      [
        tx.tenantId,
        id,
        chat?.conversationId ?? null,
        chat?.messageSeq ?? null,
        of.userId,
        action.kind,
        ...(action.kind === 'workflow'
          ? [null, null, null, null, action.workflowId, action.recordId ?? null]
          : [
              action.typeId,
              action.recordId,
              action.kind === 'update' ? action.expectedVersion : null,
              storableJson(JSON.stringify(action.values)),
              null,
              null,
            ]),
        commandId,
        PROPOSAL_MINUTES,
        turn?.turnId ?? null,
        turn?.turnKey ?? null,
        turn?.dependsOn ?? [],
        turn?.decidedBy ?? null,
      ],
    );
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
  | 'command_used';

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
 * When the grounds overflowed they cannot be checked, so only a proposal without values holds (a
 * workflow start: its own checks read its record again).
 */
async function groundsHold(
  ctx: TenantContext,
  row: ProposalRow,
  of: { grounds: Grounds; overflow: boolean },
): Promise<boolean> {
  return of.overflow ? row.values === null : checkGrounds(readerOf(ctx), of.grounds);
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
 * died, wrote the record.
 */
export const isBegun = (row: ProposalRow): boolean =>
  row.state === 'running' || (row.decided && (row.state === 'proposed' || row.state === 'failed'));

type TenantRunner = SqlRunner & Pick<TenantReadTx, 'tenantId'>;

/** The runs that the command ids of `rows` started for their persons, by proposal id. */
async function runsStarted(
  runner: TenantRunner,
  rows: readonly ProposalRow[],
): Promise<Map<string, string>> {
  const starts = rows.flatMap(({ id, kind, workflowId, commandId, userId }) =>
    kind !== 'workflow' || workflowId === null
      ? []
      : [{ id, workflowId, triggerKey: triggerKeyOf({ kind: 'button', commandId }), userId }],
  );
  if (starts.length === 0) return new Map();
  const runs = await runner.query<{ id: string; run_id: string }>(
    `select s.id::text as id, r.id::text as run_id
       from jsonb_to_recordset($2::jsonb)
              as s(id uuid, "workflowId" uuid, "triggerKey" text, "userId" uuid)
       join tenant.workflow_runs r
         on r.tenant_id = $1::uuid and r.workflow_id = s."workflowId"
        and r.trigger_key = s."triggerKey" and r.started_by = s."userId"`,
    [runner.tenantId, JSON.stringify(starts)],
  );
  return new Map(runs.map((r) => [r.id, r.run_id]));
}

/** What the actions of `rows` gave, by proposal id; one that was not carried out is not in it. */
async function allCarriedOut(
  runner: TenantRunner,
  rows: readonly ProposalRow[],
): Promise<Map<string, ProposalResult>> {
  const writes = rows.flatMap(({ commandId, typeId, recordId, userId }) =>
    typeId === null || recordId === null ? [] : [{ commandId, typeId, recordId, userId }],
  );
  const versions = await versionOfCommand(runner, writes);
  const done = new Map<string, ProposalResult>();
  for (const { id, commandId, recordId } of rows) {
    const version = versions.get(commandId);
    if (version !== undefined && recordId !== null) done.set(id, { recordId, version });
  }
  for (const [id, runId] of await runsStarted(runner, rows)) done.set(id, { runId });
  return done;
}

/**
 * What the proposal's action gave: the version of the record its command wrote, or the run it
 * started; null when none.
 */
export async function carriedOut(
  runner: TenantRunner,
  row: ProposalRow,
): Promise<ProposalResult | null> {
  return (await allCarriedOut(runner, [row])).get(row.id) ?? null;
}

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
  'ai.action_fail': 'ai.action_failed',
  'ai.action_dismiss': 'ai.action_dismissed',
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
 * same order). Answers the proposal as it is now, and whether all before it are confirmed.
 *
 * Refuses `not_found` when it is gone and `conversation_closed` when the conversation was closed, or
 * when its digest or the one of the turn is not the caller's; `TurnLostError` when the call does not
 * hold the turn any more.
 */
async function lockOpen(
  tx: TenantWriteTx,
  ctx: TenantContext,
  row: ProposalRow,
  lease?: Lease,
): Promise<{ now: ProposalRow; ready: boolean }> {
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
  const locked = await lockProposals(tx, row.userId, [...row.dependsOn, row.id]);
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
 * be performed again.
 */
export async function beginProposal(
  ctx: TenantContext,
  row: ProposalRow,
  by: ConfirmedBy = { decidedBy: 'user' },
): Promise<ProposalRow> {
  const begun = by.begun !== undefined || isBegun(row);
  let found = row;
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
    if (!isOpen) return null;
    const ofTurn = row.turnId !== null;
    const to = ofTurn
      ? { state: 'running' as const, decidedBy: by.decidedBy }
      : { state: 'proposed' as const };
    const started = await setState(tx, row, to, IS_OPEN);
    if (!started) throw new ProposalRefusal('not_open');
    await by.also?.(tx);
    found = started;
    return { row: started, ...(ofTurn ? { detail: { decidedBy: by.decidedBy } } : {}) };
  });
  return found;
}

/**
 * Marks the outcome of a begun proposal; answers what the action gave, or null when it was refused
 * and is `failed`. A refused action whose command did write (`store.create` answers a repeat with
 * `NotFoundError` to a person who may create but not read) is done. The first result stays: a row
 * confirmed meanwhile keeps its own, and its one audit row. No lease is needed: a call that lost its
 * turn may still say what it saved.
 */
export async function finishProposal(
  ctx: OwnWriter,
  row: ProposalRow,
  outcome: { done: ProposalResult } | { refused: ProposalRefusalCode },
): Promise<ProposalResult | null> {
  const done = 'done' in outcome ? outcome.done : await markFailed(ctx, row, outcome.refused);
  return done && markConfirmed(ctx, row, done);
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
    done = (now && resultOf(now)) ?? (await carriedOut(tx, row));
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
  const decidedBy = row.turnId === null ? null : (row.decidedBy ?? 'user');
  let result = done;
  await decide(ctx, row.id, 'ai.action_confirm', async (tx) => {
    const now = await lockProposal(tx, row);
    result = (now && resultOf(now)) ?? (await carriedOut(tx, row)) ?? done;
    if (now?.state === 'confirmed') return null;
    const marked = (await setState(tx, row, { state: 'confirmed', result, decidedBy })) ?? row;
    const by = marked.decidedBy ?? decidedBy;
    return {
      row: marked,
      detail: {
        ...(row.typeId === null ? {} : { typeId: row.typeId }),
        ...(row.workflowId === null ? {} : { workflowId: row.workflowId }),
        ...(row.workflowRecordId === null ? {} : { recordId: row.workflowRecordId }),
        ...result,
        ...(by === null ? {} : { decidedBy: by }),
      },
    };
  });
  return result;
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
export const actionOf = (row: ProposalRow): ProposalAction =>
  (row.kind === 'workflow'
    ? {
        kind: row.kind,
        workflowId: row.workflowId,
        ...(row.workflowRecordId === null ? {} : { recordId: row.workflowRecordId }),
      }
    : {
        kind: row.kind,
        typeId: row.typeId,
        recordId: row.recordId,
        ...(row.kind === 'update' ? { expectedVersion: row.expectedVersion } : {}),
        values: row.values,
      }) as ProposalAction;

// ---------- showing ----------

/** The records the confirmed proposals wrote that the person's own store returns now. */
async function readableRecords(
  ctx: TenantContext,
  rows: Iterable<ProposalRow>,
): Promise<ReadonlySet<string>> {
  const byType = new Map<string, Set<string>>();
  for (const { state, typeId, recordId } of rows) {
    if (state !== 'confirmed' || typeId === null || recordId === null) continue;
    byType.set(typeId, (byType.get(typeId) ?? new Set()).add(recordId));
  }
  const found = new Set<string>();
  for (const [typeId, ids] of byType) {
    try {
      for (const row of await ctx.store.getMany(typeId, [...ids])) found.add(row.id);
    } catch (error) {
      if (!(error instanceof ForbiddenError || error instanceof NotFoundError)) throw error;
    }
  }
  return found;
}

/** What a part says of a workflow; `typeId` only when the person may read the trigger's type. */
type ShownWorkflow = { name: string; typeId?: string };

/**
 * The workflows of `rows` as they are published now, by id. Only an enabled button workflow whose
 * roles the person holds is in it, as `list_workflows` would name it: not one that is gone or off,
 * nor one that became another role's since it was proposed (T13BS07 review).
 */
async function shownWorkflows(
  ctx: TenantContext,
  rows: Iterable<ProposalRow>,
): Promise<ReadonlyMap<string, ShownWorkflow>> {
  const shown = new Map<string, ShownWorkflow>();
  const ids = new Set([...rows].map((row) => row.workflowId).filter((id) => id !== null));
  if (ids.size === 0) return shown;
  const lang = await localeOf(ctx);
  for (const [id, { name, trigger }] of await namedButtons(ctx, ids)) {
    const type = ctx.config.recordTypes.find((t) => t.id === trigger.typeId);
    const typeId = type && (await readable(readerOf(ctx), type.id)) ? type.id : undefined;
    shown.set(id, { name: textIn(name, lang), ...(typeId === undefined ? {} : { typeId }) });
  }
  return shown;
}

/** What the part of a workflow start says beyond its state. */
function workflowPartOf(
  row: ProposalRow,
  workflow: ShownWorkflow | undefined,
): Partial<ProposalPart> {
  const { workflowId, workflowRecordId, state, result } = row;
  if (workflowId === null) return {};
  return {
    workflowId,
    ...(workflow ? { workflowName: workflow.name } : {}),
    ...(workflow?.typeId !== undefined && workflowRecordId !== null
      ? { typeId: workflow.typeId, recordId: workflowRecordId }
      : {}),
    ...(state === 'confirmed' && result && 'runId' in result ? { runId: result.runId } : {}),
  };
}

/** The proposals `ids` with those to confirm before them, and before these, by id. */
async function withEarlier(
  ctx: TenantContext,
  ids: readonly string[],
): Promise<Map<string, ProposalRow>> {
  const rows = new Map<string, ProposalRow>();
  let next = ids;
  while (next.length > 0) {
    const read = await readProposals(ctx.db, ctx.user.id, next);
    for (const [id, row] of read) rows.set(id, row);
    next = [...read.values()].flatMap((row) => row.dependsOn).filter((id) => !rows.has(id));
  }
  return rows;
}

/**
 * The state as it is shown. `expired` is worked out here and never written: past its hour, or a
 * proposal to confirm before it can no longer be confirmed. A begun one of a turn has no hour.
 */
function stateNow(row: ProposalRow, all: ReadonlyMap<string, ProposalRow>): ProposalRow['state'] {
  if (row.state !== 'proposed' || (row.turnId !== null && isBegun(row))) return row.state;
  const isOver = (id: string) => {
    const first = all.get(id);
    return !first || ['dismissed', 'failed', 'expired'].includes(stateNow(first, all));
  };
  return row.pastExpiry || row.dependsOn.some(isOver) ? 'expired' : 'proposed';
}

/** The part of one proposal as the person may see it now; `state` is that of `stateNow`. */
function partOf(
  ctx: TenantContext,
  row: ProposalRow,
  state: ProposalRow['state'],
  readableIds: ReadonlySet<string>,
  workflows: ReadonlyMap<string, ShownWorkflow>,
): ProposalPart {
  const part: ProposalPart = {
    kind: 'proposal',
    proposalId: row.id,
    action: row.kind,
    state,
    expiresAt: row.expiresAt,
    ...(state === 'proposed' && row.decided ? { begun: true } : {}),
    ...(state === 'failed' && row.result && 'code' in row.result ? { code: row.result.code } : {}),
  };
  if (row.kind === 'workflow') {
    return { ...part, ...workflowPartOf(row, workflows.get(row.workflowId ?? '')) };
  }
  const type = ctx.config.recordTypes.find((t) => t.id === row.typeId);
  if (!type) return part;
  part.typeId = type.id;
  // The record of a confirmed one is out of the person's reach, or gone.
  if (state === 'confirmed' && !(row.recordId !== null && readableIds.has(row.recordId))) {
    return part;
  }
  // The record of a create does not exist before it is confirmed.
  if (row.recordId !== null && (row.kind !== 'create' || state === 'confirmed')) {
    part.recordId = row.recordId;
  }
  if (row.values) {
    const writable = new Set(type.fields.filter((f) => !f.readonly).map((f) => f.id));
    part.values = Object.fromEntries(
      Object.entries(row.values).filter(([fieldId]) => writable.has(fieldId)),
    );
  }
  return part;
}

const proposalIdsOf = (parts: readonly (readonly StoredPart[])[]): string[] =>
  parts.flat().flatMap((p) => (p.kind === 'proposal' ? [p.proposalId] : []));

/** Makes every begun row of `all` whose action was carried out `confirmed`; nothing is written. */
async function confirmByEvidence(ctx: TenantContext, all: Map<string, ProposalRow>): Promise<void> {
  const begun = [...all.values()].filter(isBegun);
  if (begun.length === 0) return;
  const done = await ctx.db.read((tx) => allCarriedOut(tx, begun));
  for (const row of begun) {
    const result = done.get(row.id);
    if (result) all.set(row.id, { ...row, state: 'confirmed', result });
  }
}

/**
 * The stored parts of messages as the person is shown them, one list per message: the part of a
 * proposal is made from its row as it is now, and left out when this user has no such row. A begun
 * one whose action was carried out is shown `confirmed`; the row is left for the next confirm. Give
 * it only parts of messages the person may see (`visibleMessages`, `answerShown`).
 */
export async function showParts(
  ctx: TenantContext,
  parts: readonly (readonly StoredPart[])[],
): Promise<AnswerPart[][]> {
  const ids = proposalIdsOf(parts);
  const all = await withEarlier(ctx, ids);
  await confirmByEvidence(ctx, all);
  const rows = [...new Set(ids)].flatMap((id) => all.get(id) ?? []);
  const readableIds = await readableRecords(ctx, rows);
  const workflows = await shownWorkflows(ctx, rows);
  return parts.map((message) =>
    message.flatMap((p): AnswerPart[] => {
      if (p.kind !== 'proposal') return [p];
      const row = all.get(p.proposalId);
      return row ? [partOf(ctx, row, stateNow(row, all), readableIds, workflows)] : [];
    }),
  );
}

/** Those of `typeIds` that are in the caller's schema and that they may read. */
export async function readableTypes(
  ctx: TenantContext,
  typeIds: Iterable<string>,
): Promise<ReadonlySet<string>> {
  const known = new Set(ctx.config.recordTypes.map(({ id }) => id));
  const found = new Set<string>();
  for (const id of new Set(typeIds)) {
    if (known.has(id) && (await readable(readerOf(ctx), id))) found.add(id);
  }
  return found;
}

/**
 * What is told of answers that may not be shown (withheld, or in a conversation that is closed for
 * the person), one list per message: a proposal of a turn of the assistant that is saved, or of which
 * nobody can say yet whether it is, as a bare part. Never a value, a name, a text, a component or an
 * open proposal: they may hold what was read in a record or field that is out of reach now. An answer
 * of the chat has no such proposal, so nothing is told of it.
 */
export async function savedParts(
  ctx: TenantContext,
  parts: readonly (readonly StoredPart[])[],
): Promise<AnswerPart[][]> {
  const read = await readProposals(ctx.db, ctx.user.id, proposalIdsOf(parts));
  const all = new Map([...read].filter(([, { turnId }]) => turnId !== null));
  if (all.size === 0) return parts.map(() => []);
  await confirmByEvidence(ctx, all);
  const rows = [...all.values()];
  const types = await readableTypes(
    ctx,
    rows.flatMap(({ typeId }) => typeId ?? []),
  );
  const records = await readableRecords(ctx, rows);
  const barePart = (row: ProposalRow): ProposalPart[] => {
    // Begun in the form of the chat, as older rows of a turn are: nobody can say yet.
    const state = row.state === 'proposed' && isBegun(row) ? 'running' : row.state;
    if (state !== 'confirmed' && state !== 'running' && state !== 'unknown') return [];
    const { id: proposalId, kind: action, typeId, recordId, expiresAt } = row;
    const part: ProposalPart = { kind: 'proposal', proposalId, action, state, expiresAt };
    if (typeId === null || !types.has(typeId)) return [part];
    part.typeId = typeId;
    if (state === 'confirmed' && recordId !== null && records.has(recordId)) {
      part.recordId = recordId;
    }
    return [part];
  };
  return parts.map((message) =>
    message.flatMap((p): AnswerPart[] => {
      const row = p.kind === 'proposal' ? all.get(p.proposalId) : undefined;
      return row ? barePart(row) : [];
    }),
  );
}

/**
 * The parts of an answer that was stored before, as the person may see them now: all of them, or only
 * `savedParts` when the answer is withheld or its conversation is closed for them, which this look
 * closes when their access is another one now.
 */
export async function partsNow(
  ctx: TenantContext,
  asked: AskedAnswer,
): Promise<{ closed: boolean; parts: AnswerPart[] }> {
  const { conversationId, message } = asked.answer;
  const closed = await closedFor(ctx, { id: conversationId, ...asked.conversation }, digestOf(ctx));
  const whole = !closed && (await answerShown(readerOf(ctx), asked));
  const [parts = []] = await (whole ? showParts : savedParts)(ctx, [message.parts]);
  return { closed, parts };
}
