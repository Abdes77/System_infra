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
// proposal in short writes here, each one `commitChange`. `beginProposal` sets `decided_at` before
// the action runs and `finishProposal` marks it after; the action itself is between the two, in a
// transaction of its own. After a crash in between, the row is begun (`isBegun`) and the history of
// the record says whether the action was carried out (`carriedOut`): the record's version with the
// proposal's command id, which outlives the 14 days of the command log. Of a workflow start it is
// the run the command id started for this person. Audit details and events hold ids, never values.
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
import { readable } from '../feed/filter.ts';
import type { QuotaRefusal } from '../limits/quota.ts';
import type { TenantContext } from '../middleware/context.ts';
import { localeOf } from '../procedures/approvals.ts';
import { namedButtons } from '../procedures/workflows.ts';
import { textIn } from '../workflows/render.ts';
import { triggerKeyOf } from '../workflows/runs.ts';
import type { ProposalAction, ProposalDraft, ProposalResult } from './actions.ts';
import { actorOf, closedFor, digestOf, findConversation, readerOf } from './conversations.ts';
import { checkGrounds, type Grounds } from './grounds.ts';
import type { AnswerPart, StoredPart } from './parts.ts';

/** How long a proposal can be confirmed. */
export const PROPOSAL_MINUTES = 60;

type ProposalPart = Extract<AnswerPart, { kind: 'proposal' }>;

/** A proposal as stored; `state` is the stored one, `pastExpiry` by the database's clock. */
export interface ProposalRow {
  id: string;
  conversationId: string;
  messageSeq: number;
  userId: string;
  kind: ProposalPart['action'];
  typeId: string | null;
  recordId: string | null;
  expectedVersion: number | null;
  values: ValuesPatch | null;
  workflowId: string | null;
  /** The record a workflow is started on; `recordId` is only of a create or an update. */
  workflowRecordId: string | null;
  commandId: string;
  state: ProposalPart['state'];
  /** Of a confirmed one what it gave, of a failed one why. */
  result: ProposalResult | { code: string } | null;
  /** Confirm was pressed, or the proposal is decided. */
  decided: boolean;
  expiresAt: string;
  pastExpiry: boolean;
}

const json = <T>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;

/** Writes the proposals of one answer, in the transaction that writes the answer. */
export async function insertProposals(
  tx: TenantWriteTx,
  of: { conversationId: string; messageSeq: number; userId: string },
  drafts: readonly ProposalDraft[],
): Promise<void> {
  for (const { id, commandId, action } of drafts) {
    await tx.query(
      `insert into tenant.ai_proposals
         (tenant_id, id, conversation_id, message_seq, user_id, kind, type_id, record_id,
          expected_version, "values", workflow_id, workflow_record_id, command_id, state,
          expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6, $7::uuid, $8::uuid,
               $9, $10::jsonb, $11::uuid, $12::uuid, $13::uuid, 'proposed',
               now() + make_interval(mins => $14::int))`,
      [
        tx.tenantId,
        id,
        of.conversationId,
        of.messageSeq,
        of.userId,
        action.kind,
        ...(action.kind === 'workflow'
          ? [null, null, null, null, action.workflowId, action.recordId ?? null]
          : [
              action.typeId,
              action.recordId,
              action.kind === 'update' ? action.expectedVersion : null,
              JSON.stringify(action.values),
              null,
              null,
            ]),
        commandId,
        PROPOSAL_MINUTES,
      ],
    );
  }
}

interface RawProposal extends Record<string, unknown> {
  id: string;
  conversation_id: string;
  message_seq: number;
  user_id: string;
  kind: ProposalRow['kind'];
  type_id: string | null;
  record_id: string | null;
  expected_version: number | null;
  values: unknown;
  workflow_id: string | null;
  workflow_record_id: string | null;
  command_id: string;
  state: ProposalRow['state'];
  result: unknown;
  decided: boolean;
  expires_at: string;
  past_expiry: boolean;
}

const SELECT_PROPOSALS = `
  select id, conversation_id, message_seq, user_id, kind, type_id, record_id, expected_version,
         "values", workflow_id, workflow_record_id, command_id, state, result,
         decided_at is not null as decided,
         to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as expires_at,
         expires_at <= now() as past_expiry
    from tenant.ai_proposals`;

const rowOf = (r: RawProposal): ProposalRow => ({
  id: r.id,
  conversationId: r.conversation_id,
  messageSeq: r.message_seq,
  userId: r.user_id,
  kind: r.kind,
  typeId: r.type_id,
  recordId: r.record_id,
  expectedVersion: r.expected_version,
  values: json<ValuesPatch | null>(r.values),
  workflowId: r.workflow_id,
  workflowRecordId: r.workflow_record_id,
  commandId: r.command_id,
  state: r.state,
  result: json<ProposalRow['result']>(r.result),
  decided: r.decided,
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
 * Whether the grounds of the answer that made the proposal still hold: its values may be copied
 * from what the answer read. When the grounds overflowed they cannot be checked, so only a
 * proposal without values holds (a workflow start: its own checks read its record again).
 */
async function proposalHeld(ctx: TenantContext, row: ProposalRow): Promise<boolean> {
  const [message] = await ctx.db.read((tx) =>
    tx.query<{ grounds: unknown; grounds_overflow: boolean }>(
      `select grounds, grounds_overflow from tenant.ai_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and seq = $3`,
      [tx.tenantId, row.conversationId, row.messageSeq],
    ),
  );
  if (!message) return false;
  if (message.grounds_overflow) return row.values === null;
  return checkGrounds(readerOf(ctx), json<Grounds | null>(message.grounds) ?? {});
}

/**
 * Whether the person may still act on the proposal: `closed` when its conversation is not theirs,
 * gone or closed, or its access digest is not the caller's (which closes it now); `withheld` when
 * the grounds of its answer no longer hold; otherwise `open`.
 */
export async function scopeOf(
  ctx: TenantContext,
  row: ProposalRow,
): Promise<'open' | 'closed' | 'withheld'> {
  const conversation = await findConversation(ctx.db, ctx.user.id, row.conversationId);
  if (!conversation || (await closedFor(ctx, conversation, digestOf(ctx)))) return 'closed';
  return (await proposalHeld(ctx, row)) ? 'open' : 'withheld';
}

/**
 * Whether Confirm was pressed and the outcome may not be marked yet. A `failed` one counts: a call
 * may have marked it while another, which then died, wrote the record.
 */
export const isBegun = (row: ProposalRow): boolean =>
  row.decided && (row.state === 'proposed' || row.state === 'failed');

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

/** Refuses a proposal that is decided, or past its hour by the database's clock. */
export function refuseUnlessProposed(row: ProposalRow): void {
  if (row.state !== 'proposed') throw new ProposalRefusal('not_open');
  if (row.pastExpiry) throw new ProposalRefusal('expired');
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

/**
 * One write of a proposal in one `commitChange`. `check` takes the locks, throws a refusal and
 * answers false when there is nothing to write; then nothing is, no audit row either. `set` is the
 * update of the row (none when it is gone); `detail` adds to the ids of the audit row.
 */
async function decide(
  ctx: TenantContext,
  row: ProposalRow,
  action: keyof typeof TOPICS,
  write: {
    check(tx: TenantWriteTx): Promise<boolean>;
    set: string;
    result?: () => ProposalResult | { code: string };
    detail?: () => Record<string, string | number>;
  },
): Promise<void> {
  const { id, conversationId, commandId, kind } = row;
  try {
    await commitChange(ctx.db, {
      actor: actorOf(ctx),
      action,
      object: { kind: 'ai_proposal', id },
      authorize: async () => {},
      validate: async (tx) => {
        if (!(await write.check(tx))) throw new NothingToWrite();
      },
      apply: async (tx) => {
        const result = write.result?.();
        await tx.query(
          `update tenant.ai_proposals
              set ${write.set}, result = $3::jsonb, decided_at = coalesce(decided_at, now())
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id, result ? JSON.stringify(result) : null],
        );
      },
      audit: () => ({ conversationId, proposalId: id, commandId, kind, ...write.detail?.() }),
      events: () => [
        {
          topic: TOPICS[action],
          payload: { conversationId, proposalId: id, userId: ctx.user.id },
        },
      ],
    });
  } catch (error) {
    if (!(error instanceof NothingToWrite)) throw error;
  }
}

/** The caller's proposal as it is now, locked; null when it is gone. */
async function lockProposal(tx: TenantWriteTx, row: ProposalRow): Promise<ProposalRow | null> {
  const [raw] = await tx.query<RawProposal>(
    `${SELECT_PROPOSALS}
      where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid
        for update`,
    [tx.tenantId, row.id, row.userId],
  );
  return raw ? rowOf(raw) : null;
}

/**
 * Locks the conversation, then the proposal (the order of `removeConversation` and its cascade),
 * and answers the proposal as it is now. Refuses `not_found` when it is gone and
 * `conversation_closed` when the conversation was closed or its digest is not the caller's.
 */
async function lockOpen(
  tx: TenantWriteTx,
  ctx: TenantContext,
  row: ProposalRow,
): Promise<ProposalRow> {
  const [conversation] = await tx.query<{ closed: boolean; access_digest: string }>(
    `select closed_at is not null as closed, access_digest
       from tenant.ai_conversations
      where tenant_id = $1::uuid and id = $2::uuid and user_id = $3::uuid
        for update`,
    [tx.tenantId, row.conversationId, row.userId],
  );
  const now = await lockProposal(tx, row);
  if (!conversation || !now) throw new ProposalRefusal('not_found');
  if (conversation.closed || conversation.access_digest !== digestOf(ctx)) {
    throw new ProposalRefusal('conversation_closed');
  }
  return now;
}

/**
 * Marks that the action of the proposal starts (`decided_at`, audit `ai.action_start`), or refuses
 * it. Nothing is written when another call began it or finished it. Answers the row as it was found:
 * a `confirmed` one has its result and is not to be performed again.
 */
export async function beginProposal(ctx: TenantContext, row: ProposalRow): Promise<ProposalRow> {
  let found = row;
  await decide(ctx, row, 'ai.action_start', {
    check: async (tx) => {
      found = await lockOpen(tx, ctx, row);
      if (found.state === 'confirmed') return false;
      refuseUnlessProposed(found);
      return !isBegun(found);
    },
    set: `state = 'proposed'`,
  });
  return found;
}

/**
 * Marks the outcome of a begun proposal; answers what the action gave, or null when it was refused
 * and is `failed`. A refused action whose command did write (`store.create` answers a repeat with
 * `NotFoundError` to a person who may create but not read) is done. The first result stays: a row
 * confirmed meanwhile keeps its own, and its one audit row.
 */
export async function finishProposal(
  ctx: TenantContext,
  row: ProposalRow,
  outcome: { done: ProposalResult } | { refused: ProposalRefusalCode },
): Promise<ProposalResult | null> {
  const done = 'done' in outcome ? outcome.done : await markFailed(ctx, row, outcome.refused);
  return done && markConfirmed(ctx, row, done);
}

/** Marks the proposal `failed`, unless its action was carried out: then what it gave. */
async function markFailed(
  ctx: TenantContext,
  row: ProposalRow,
  code: ProposalRefusalCode,
): Promise<ProposalResult | null> {
  let done: ProposalResult | null = null;
  await decide(ctx, row, 'ai.action_fail', {
    check: async (tx) => {
      const now = await lockProposal(tx, row);
      done = (now && resultOf(now)) ?? (await carriedOut(tx, row));
      return done === null && now?.state === 'proposed';
    },
    set: `state = 'failed'`,
    result: () => ({ code }),
    detail: () => ({ code }),
  });
  return done;
}

/**
 * Marks the proposal `confirmed` and writes the audit row of what was done, also when the row is
 * gone (its conversation was removed while the action ran). The version is the one the command
 * wrote: the answer to a repeated command is the record as it is now, which may be a later one.
 */
async function markConfirmed(
  ctx: TenantContext,
  row: ProposalRow,
  done: ProposalResult,
): Promise<ProposalResult> {
  let result = done;
  await decide(ctx, row, 'ai.action_confirm', {
    check: async (tx) => {
      const now = await lockProposal(tx, row);
      const stored = now && resultOf(now);
      result = stored ?? (await carriedOut(tx, row)) ?? done;
      return now?.state !== 'confirmed';
    },
    set: `state = 'confirmed'`,
    result: () => result,
    detail: () => ({
      ...(row.typeId === null ? {} : { typeId: row.typeId }),
      ...(row.workflowId === null ? {} : { workflowId: row.workflowId }),
      ...(row.workflowRecordId === null ? {} : { recordId: row.workflowRecordId }),
      ...result,
    }),
  });
  return result;
}

/** Marks the proposal `dismissed`; nothing is written when it is already, a begun one is refused. */
export async function markDismissed(ctx: TenantContext, row: ProposalRow): Promise<void> {
  await decide(ctx, row, 'ai.action_dismiss', {
    check: async (tx) => {
      const now = await lockOpen(tx, ctx, row);
      if (now.state === 'dismissed') return false;
      if (isBegun(now)) throw new ProposalRefusal('not_open');
      refuseUnlessProposed(now);
      return true;
    },
    set: `state = 'dismissed'`,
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

/**
 * What the part of a workflow start says beyond its state. While it can be confirmed (`open`), one
 * whose record is left out has no name either: a card without the name has no Confirm.
 */
function workflowPartOf(
  row: ProposalRow,
  workflow: ShownWorkflow | undefined,
  open: boolean,
): Partial<ProposalPart> {
  const { workflowId, workflowRecordId, state, result } = row;
  if (workflowId === null) return {};
  const recordLeftOut = workflowRecordId !== null && workflow?.typeId === undefined;
  return {
    workflowId,
    ...(workflow && !(open && recordLeftOut) ? { workflowName: workflow.name } : {}),
    ...(workflow?.typeId !== undefined && workflowRecordId !== null
      ? { typeId: workflow.typeId, recordId: workflowRecordId }
      : {}),
    ...(state === 'confirmed' && result && 'runId' in result ? { runId: result.runId } : {}),
  };
}

/**
 * The part of one proposal as the person may see it now. The part has no member for "something is
 * left out", so while the proposal can be confirmed it holds all the values or none: a card without
 * values has no Confirm, and nobody confirms a value that was not shown.
 */
function partOf(
  ctx: TenantContext,
  row: ProposalRow,
  readableIds: ReadonlySet<string>,
  workflows: ReadonlyMap<string, ShownWorkflow>,
): ProposalPart {
  const state = row.state === 'proposed' && row.pastExpiry ? 'expired' : row.state;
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
    const workflow = workflows.get(row.workflowId ?? '');
    return { ...part, ...workflowPartOf(row, workflow, state === 'proposed') };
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
    const all = Object.entries(row.values);
    const shown = all.filter(([fieldId]) => writable.has(fieldId));
    if (state !== 'proposed' || shown.length === all.length) {
      part.values = Object.fromEntries(shown);
    }
  }
  return part;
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
  const ids = parts.flat().flatMap((p) => (p.kind === 'proposal' ? [p.proposalId] : []));
  const rows = await readProposals(ctx.db, ctx.user.id, ids);
  const begun = [...rows.values()].filter(isBegun);
  if (begun.length > 0) {
    const done = await ctx.db.read((tx) => allCarriedOut(tx, begun));
    for (const row of begun) {
      const result = done.get(row.id);
      if (result) rows.set(row.id, { ...row, state: 'confirmed', result });
    }
  }
  const readableIds = await readableRecords(ctx, rows.values());
  const workflows = await shownWorkflows(ctx, rows.values());
  return parts.map((message) =>
    message.flatMap((p): AnswerPart[] => {
      if (p.kind !== 'proposal') return [p];
      const row = rows.get(p.proposalId);
      return row ? [partOf(ctx, row, readableIds, workflows)] : [];
    }),
  );
}
