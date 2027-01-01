// Deciding and reading approvals (docs/design/part-08.md 2.37, 4.5). An approval step
// (`steps/approval.ts`) holds its run and writes the task; `decideApproval` records one
// assignee's decision in one change (audit action and event `approval.decide`, identifiers only)
// and, once the task is decided, finishes it: `state` and `decided_at`, the notifications of both
// approval kinds archived, the escalation job taken back, and the step run finished with branch
// `approved` or `rejected` through `advanceRun`, which queues the next step. Mode `any`: the first
// decision decides. Mode `all`: every assignee (escalation assignees too) approves, or the first
// rejection rejects. Only an assignee decides: anyone else, and an unknown id, is `NotFoundError`.
// Somebody who leaves the workspace loses their open tasks with their roles (../auth/left-roles.ts);
// `settleLeft` then decides each of those approvals by who is left: approved when all of them had
// approved, rejected with the reason `no_approvers` when nobody is left, which the workflow's owner is
// told, else still open.
// The reads (`listApprovals`, `getApproval`, `openApprovalCount`) see only the caller's own
// assignments; the procedures `approvals.*` (T08ES19) are built on them.
import type { LocalizedText } from '@erp/config';
import {
  type Actor,
  claimCommand,
  commitChange,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { cancelJob } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { archiveNotifications, notifyAll } from '../notifications/notify.ts';
import { advanceRun, StaleStepError } from './advance.ts';
import {
  APPROVAL_ENDED_KIND,
  APPROVAL_ESCALATED_KIND,
  APPROVAL_KIND,
  RUN_COLUMNS,
  runRowOf,
  STEP_RUN_COLUMNS,
  stepRunRowOf,
} from './runs.ts';

/** Why an approval was rejected that nobody decided: everybody who was asked has left. */
export const NO_APPROVERS_LEFT = 'no_approvers';

/** The states of an approval. */
export const APPROVAL_STATES = ['open', 'approved', 'rejected', 'cancelled'] as const;
export type ApprovalState = (typeof APPROVAL_STATES)[number];
/** What an assignee decides. */
export type ApprovalDecision = 'approve' | 'reject';
/** The longest comment of a decision (the column's check). */
export const APPROVAL_COMMENT_MAX = 1000;
/** The most open approvals `openApprovalCount` counts. */
export const OPEN_COUNT_MAX = 100;
/** The page size of `listApprovals`: default and bounds. */
export const APPROVAL_PAGE_DEFAULT = 20;
export const APPROVAL_PAGE_MAX = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A decision on a task that is no longer open, or a decision of an assignee who decided the other
 * way before: the API's `CONFLICT`.
 */
export class ApprovalConflictError extends Error {
  readonly code = 'CONFLICT';
  readonly reason: 'not_open' | 'decided';
  constructor(reason: 'not_open' | 'decided') {
    super(`approval conflict: ${reason}`);
    this.name = 'ApprovalConflictError';
    this.reason = reason;
  }
}

export interface DecideApprovalInput {
  id: string;
  decision: ApprovalDecision;
  comment?: string;
  /** Made by the client; the same command sent again answers the current state. */
  commandId: string;
}

export interface DecideApprovalResult {
  id: string;
  /** The task's state after the decision (`open` while mode `all` waits for others). */
  state: ApprovalState;
}

interface LockedApproval {
  [column: string]: unknown;
  id: string;
  run_id: string;
  step_run_id: string;
  mode: 'any' | 'all';
  state: ApprovalState;
  escalate_outbox_id: string | null;
  type_id: string | null;
  record_id: string | null;
}

/**
 * The approval `id` and its run, both locked; null for an unknown id. The run is locked before the
 * task, in the order `cancelRun` and the step job lock (run, then its step runs and tasks): locking
 * the task first and the run later (in `advanceRun`) would deadlock against a cancel of the same run.
 */
async function lockApproval(tx: TenantWriteTx, id: string): Promise<LockedApproval | null> {
  const [owner] = await tx.query<{ run_id: string }>(
    `select run_id::text as run_id from tenant.workflow_approvals
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
  if (!owner) return null;
  await tx.query(
    `select 1 from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, owner.run_id],
  );
  const [approval] = await tx.query<LockedApproval>(
    `select id::text as id, run_id::text as run_id, step_run_id::text as step_run_id, mode, state,
            escalate_outbox_id::text as escalate_outbox_id, type_id::text as type_id,
            record_id::text as record_id
       from tenant.workflow_approvals
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, id],
  );
  return approval ?? null;
}

function checkInput(input: DecideApprovalInput): void {
  if (input.decision !== 'approve' && input.decision !== 'reject') {
    throw new ValidationError([{ path: 'decision', code: 'invalid' }]);
  }
  const comment = input.comment;
  if (comment !== undefined && comment !== null) {
    if (typeof comment !== 'string') {
      throw new ValidationError([{ path: 'comment', code: 'invalid' }]);
    }
    if ([...comment].length > APPROVAL_COMMENT_MAX) {
      throw new ValidationError([{ path: 'comment', code: 'too_long' }]);
    }
  }
}

/** The state a task gets once `mine` is recorded: decided, or still open. */
async function stateAfter(
  tx: TenantWriteTx,
  approval: LockedApproval,
  mine: ApprovalDecision,
): Promise<ApprovalState> {
  if (mine === 'reject') return 'rejected';
  if (approval.mode === 'any') return 'approved';
  const [row] = await tx.query<{ waiting: number }>(
    `select count(*)::int as waiting from tenant.workflow_approval_assignees
      where tenant_id = $1::uuid and approval_id = $2::uuid
        and decision is distinct from 'approve'`,
    [tx.tenantId, approval.id],
  );
  return Number(row?.waiting ?? 0) === 0 ? 'approved' : 'open';
}

/**
 * Finishes the decided task in `tx`: its state, its notifications archived, its escalation
 * taken back, and its step run done with the branch of the decision. Resolves to the step run
 * queued next, if any; a run that is over by now is not moved.
 */
async function finish(
  tx: TenantWriteTx,
  approval: LockedApproval,
  state: 'approved' | 'rejected',
  reason?: typeof NO_APPROVERS_LEFT,
): Promise<string | null> {
  await tx.query(
    `update tenant.workflow_approvals set state = $3, decided_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, approval.id, state],
  );
  for (const kind of [APPROVAL_KIND, APPROVAL_ESCALATED_KIND]) {
    await archiveNotifications(tx, { kind, dedupeKey: approval.id });
  }
  if (approval.escalate_outbox_id) await cancelJob(tx, approval.escalate_outbox_id);
  const [runRow] = await tx.query(
    `select ${RUN_COLUMNS} from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, approval.run_id],
  );
  const [stepRow] = await tx.query(
    `select ${STEP_RUN_COLUMNS} from tenant.workflow_step_runs
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, approval.step_run_id],
  );
  if (!runRow || !stepRow) return null;
  const stepRun = stepRunRowOf(stepRow);
  try {
    const result = await advanceRun(tx, runRowOf(runRow), stepRun, {
      kind: 'done',
      branch: state,
      output: { ...stepRun.output, decision: state, ...(reason ? { reason } : {}) },
    });
    return result.nextStepRunId;
  } catch (error) {
    if (error instanceof StaleStepError) return null;
    throw error;
  }
}

interface Decided extends DecideApprovalResult {
  runId: string;
  /** False when nothing was written (a repeat). */
  changed: boolean;
  nextStepRunId: string | null;
}

/**
 * Records `actor`'s decision on approval `input.id` in one change (audit action and event
 * `approval.decide`, identifiers only; the comment is kept on the assignee row, never in the
 * audit). A caller who is not an assignee of the task, or an unknown id: `NotFoundError`. The
 * same decision again by the same assignee (or the same `commandId` again) answers the current
 * state; the other decision is `ApprovalConflictError('decided')`; a task no longer `open` is
 * `ApprovalConflictError('not_open')`.
 */
export async function decideApproval(
  db: TenantDb,
  actor: Actor,
  input: DecideApprovalInput,
): Promise<DecideApprovalResult> {
  const id = typeof input?.id === 'string' ? input.id.toLowerCase() : '';
  if (!UUID.test(id)) throw new NotFoundError('unknown approval');
  const userId = actor.userId;
  if (typeof userId !== 'string' || !UUID.test(userId)) {
    throw new NotFoundError('unknown approval');
  }
  const object = { kind: 'workflow_approval', id };
  const result = await commitChange<Decided>(db, {
    actor,
    action: 'approval.decide',
    object,
    authorize: async () => {},
    validate: async () => checkInput(input),
    async apply(tx) {
      const approval = await lockApproval(tx, id);
      if (!approval) throw new NotFoundError('unknown approval');
      const [mine] = await tx.query<{ decision: ApprovalDecision | null }>(
        `select decision from tenant.workflow_approval_assignees
          where tenant_id = $1::uuid and approval_id = $2::uuid and user_id = $3::uuid
          for update`,
        [tx.tenantId, id, userId],
      );
      if (!mine) throw new NotFoundError('unknown approval');
      const current: Decided = {
        id,
        state: approval.state,
        runId: approval.run_id,
        changed: false,
        nextStepRunId: null,
      };
      const claim = await claimCommand(tx, {
        commandId: input.commandId,
        actor,
        action: 'approval.decide',
        object,
      });
      if (claim.replay) return current;
      if (mine.decision !== null) {
        if (mine.decision === input.decision) return current;
        throw new ApprovalConflictError('decided');
      }
      if (approval.state !== 'open') throw new ApprovalConflictError('not_open');
      const comment =
        typeof input.comment === 'string' && input.comment !== '' ? input.comment : null;
      await tx.query(
        `update tenant.workflow_approval_assignees
            set decision = $4, comment = $5, decided_at = now()
          where tenant_id = $1::uuid and approval_id = $2::uuid and user_id = $3::uuid`,
        [tx.tenantId, id, userId, input.decision, comment],
      );
      const state = await stateAfter(tx, approval, input.decision);
      const nextStepRunId =
        state === 'approved' || state === 'rejected' ? await finish(tx, approval, state) : null;
      return { ...current, state, changed: true, nextStepRunId };
    },
    audit: (r) => ({
      approvalId: r.id,
      runId: r.runId,
      decision: input.decision,
      state: r.state,
      ...(r.changed ? {} : { repeat: true }),
      ...(r.nextStepRunId ? { nextStepRunId: r.nextStepRunId } : {}),
    }),
    events: (r) => [
      { topic: 'approval.decide', payload: { approvalId: r.id, runId: r.runId, state: r.state } },
    ],
  });
  return { id: result.id, state: result.state };
}

/** Nothing has to be decided or taken back: rolls back. */
class NothingToSettle extends Error {}

/** The members, one of whom must be left to decide and to whom a notice can go, and the workspace's administrators. */
export interface Told {
  members: ReadonlySet<string>;
  admins: readonly string[];
}

/**
 * Who is told that a run's workflow ended an approval without anybody: its owner, who is the person
 * that published the configuration the run started from; the administrators when that was nobody of
 * the workspace (staff, a seed, or somebody who has left too).
 */
async function ownersOf(tx: TenantWriteTx, runId: string, told: Told): Promise<string[]> {
  const [row] = await tx.query<{ id: string | null }>(
    `select v.created_by::text as id from tenant.workflow_runs r
       join tenant.config_versions v on v.tenant_id = r.tenant_id and v.version = r.config_version
      where r.tenant_id = $1::uuid and r.id = $2::uuid`,
    [tx.tenantId, runId],
  );
  const id = row?.id;
  return id && told.members.has(id) ? [id] : [...told.admins];
}

/**
 * Decides approval `approvalId` by who is left once `userId`, who was asked, has left the workspace
 * (their open task is gone already; null when only the approval is known), in one change (audit action and event `approval.settle`,
 * identifiers only). Resolves to its state; null when there was nothing to do. Safe to repeat.
 */
export async function settleLeft(
  db: TenantDb,
  actor: Actor,
  { approvalId, userId }: { approvalId: string; userId: string | null },
  told: Told,
): Promise<ApprovalState | null> {
  try {
    const result = await commitChange(db, {
      actor,
      action: 'approval.settle',
      object: { kind: 'workflow_approval', id: approvalId },
      authorize: async () => {},
      validate: async () => {},
      async apply(tx) {
        const approval = await lockApproval(tx, approvalId);
        if (approval?.state !== 'open') throw new NothingToSettle();
        const left = await tx.query<{ user_id: string; decision: ApprovalDecision | null }>(
          `select user_id::text as user_id, decision from tenant.workflow_approval_assignees
            where tenant_id = $1::uuid and approval_id = $2::uuid`,
          [tx.tenantId, approvalId],
        );
        let archived = 0;
        if (userId !== null && !left.some((a) => a.user_id === userId)) {
          for (const kind of [APPROVAL_KIND, APPROVAL_ESCALATED_KIND]) {
            const theirs = { kind, dedupeKey: approvalId, userIds: [userId] };
            archived += await archiveNotifications(tx, theirs);
          }
        }
        const ids = { approvalId, runId: approval.run_id };
        // A task that waits keeps it open: that of somebody who has left is closed by their removal.
        if (left.some((a) => a.decision !== 'approve')) {
          if (archived === 0) throw new NothingToSettle();
          return { ...ids, state: 'open' as const };
        }
        // Somebody who approved and then left is no longer there to answer for it alone.
        if (left.some((a) => told.members.has(a.user_id))) {
          await finish(tx, approval, 'approved');
          return { ...ids, state: 'approved' as const };
        }
        await finish(tx, approval, 'rejected', NO_APPROVERS_LEFT);
        const record =
          approval.type_id !== null && approval.record_id !== null
            ? { typeId: approval.type_id, recordId: approval.record_id }
            : {};
        await notifyAll(tx, {
          kind: APPROVAL_ENDED_KIND,
          userIds: await ownersOf(tx, approval.run_id, told),
          actorUserId: null,
          ...record,
          subject: ids,
          // Another key than the approval's own notices, which one of them may have had.
          dedupeKey: `ended:${approvalId}`,
        });
        return { ...ids, state: 'rejected' as const, reason: NO_APPROVERS_LEFT };
      },
      audit: (r) => r,
      events: (r) => [{ topic: 'approval.settle', payload: r }],
    });
    return result.state;
  } catch (error) {
    if (error instanceof NothingToSettle) return null;
    throw error;
  }
}

/** An approval as one of its assignees sees it in a list. */
export interface ApprovalSummary {
  id: string;
  runId: string;
  workflowId: string;
  typeId: string | null;
  recordId: string | null;
  /** The author's text (`{record}`, `{actor}`, `{count}` only), drawn later for the reader. */
  title: LocalizedText;
  mode: 'any' | 'all';
  state: ApprovalState;
  createdAt: Date;
  dueAt: Date | null;
  escalatedAt: Date | null;
  decidedAt: Date | null;
  /** The caller's own decision, if any. */
  myDecision: ApprovalDecision | null;
}

/** An approval with its assignees, for one of them. */
export interface ApprovalDetail extends ApprovalSummary {
  assignees: {
    userId: string;
    addedBy: 'step' | 'escalation';
    decision: ApprovalDecision | null;
    decidedAt: Date | null;
    /** What they wrote with the decision; kept on this row only, never in the audit or outbox. */
    comment: string | null;
  }[];
}

/** Open: the task is open and the caller has not decided; decided: everything else. */
export type ApprovalFilter = 'open' | 'decided';

export interface ListApprovalsInput {
  filter: ApprovalFilter;
  /** The `nextCursor` of the page before. */
  cursor?: string | null;
  /** 1 to 50; default 20. */
  limit?: number;
}

export interface ListApprovalsResult {
  items: ApprovalSummary[];
  nextCursor: string | null;
  /** The caller's open approvals, counted up to 100. */
  open: number;
}

const SUMMARY_COLUMNS = `a.id::text as id, a.run_id::text as run_id,
  a.workflow_id::text as workflow_id, a.type_id::text as type_id, a.record_id::text as record_id,
  a.title, a.mode, a.state, a.created_at, a.created_at::text as created_key, a.due_at,
  a.escalated_at, a.decided_at, m.decision as my_decision`;
const OPEN_WHERE = `a.state = 'open' and m.decision is null`;

const time = (v: unknown): Date | null => (v ? new Date(v as string | Date) : null);

function summaryOf(r: Record<string, unknown>): ApprovalSummary {
  return {
    id: r.id as string,
    runId: r.run_id as string,
    workflowId: r.workflow_id as string,
    typeId: (r.type_id as string | null) ?? null,
    recordId: (r.record_id as string | null) ?? null,
    title: r.title as LocalizedText,
    mode: r.mode as ApprovalSummary['mode'],
    state: r.state as ApprovalState,
    createdAt: new Date(r.created_at as string | Date),
    dueAt: time(r.due_at),
    escalatedAt: time(r.escalated_at),
    decidedAt: time(r.decided_at),
    myDecision: (r.my_decision as ApprovalDecision | null) ?? null,
  };
}

const CREATED_KEY = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;

function encodeCursor(createdKey: string, id: string): string {
  return Buffer.from(JSON.stringify([createdKey, id]), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): [string, string] {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      CREATED_KEY.test(parsed[0]) &&
      typeof parsed[1] === 'string' &&
      UUID.test(parsed[1])
    ) {
      return [parsed[0], parsed[1]];
    }
  } catch {
    // fall through
  }
  throw new ValidationError([{ path: 'cursor', code: 'invalid' }]);
}

const validUser = (userId: string): boolean => typeof userId === 'string' && UUID.test(userId);

/**
 * The approvals assigned to `userId`, newest first, `filter` open or decided, in pages of
 * `limit`, and the number of their open ones (up to 100). Only the caller's own assignments.
 */
export async function listApprovals(
  db: TenantDb,
  userId: string,
  input: ListApprovalsInput,
): Promise<ListApprovalsResult> {
  if (input.filter !== 'open' && input.filter !== 'decided') {
    throw new ValidationError([{ path: 'filter', code: 'invalid' }]);
  }
  const asked = Number.isInteger(input.limit) ? (input.limit as number) : APPROVAL_PAGE_DEFAULT;
  const limit = Math.min(Math.max(asked, 1), APPROVAL_PAGE_MAX);
  const after = input.cursor ? decodeCursor(input.cursor) : null;
  if (!validUser(userId)) return { items: [], nextCursor: null, open: 0 };
  return db.read(async (tx) => {
    const rows = await tx.query(
      `select ${SUMMARY_COLUMNS}
         from tenant.workflow_approval_assignees m
         join tenant.workflow_approvals a
           on a.tenant_id = m.tenant_id and a.id = m.approval_id
        where m.tenant_id = $1::uuid and m.user_id = $2::uuid
          and ${input.filter === 'open' ? OPEN_WHERE : `not (${OPEN_WHERE})`}
          and ($3::timestamptz is null or (a.created_at, a.id) < ($3::timestamptz, $4::uuid))
        order by a.created_at desc, a.id desc
        limit $5::int`,
      [tx.tenantId, userId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
    );
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const nextCursor =
      rows.length > limit && last
        ? encodeCursor(last.created_key as string, last.id as string)
        : null;
    const open = await countOpen(tx, userId);
    return { items: page.map(summaryOf), nextCursor, open };
  });
}

async function countOpen(
  tx: { tenantId: string; query: TenantWriteTx['query'] },
  userId: string,
): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from (
       select 1 from tenant.workflow_approval_assignees m
         join tenant.workflow_approvals a
           on a.tenant_id = m.tenant_id and a.id = m.approval_id
        where m.tenant_id = $1::uuid and m.user_id = $2::uuid and ${OPEN_WHERE}
        limit $3::int) t`,
    [tx.tenantId, userId, OPEN_COUNT_MAX],
  );
  return Number(row?.n ?? 0);
}

/** The open approvals of `userId` that wait for their decision, counted up to 100. */
export async function openApprovalCount(db: TenantDb, userId: string): Promise<number> {
  if (!validUser(userId)) return 0;
  return db.read((tx) => countOpen(tx, userId));
}

/**
 * Approval `id` with its assignees, when `userId` is one of them; null otherwise (an unknown id,
 * a task of someone else).
 */
export async function getApproval(
  db: TenantDb,
  userId: string,
  id: string,
): Promise<ApprovalDetail | null> {
  if (!validUser(userId) || typeof id !== 'string' || !UUID.test(id)) return null;
  return db.read(async (tx) => {
    const [row] = await tx.query(
      `select ${SUMMARY_COLUMNS}
         from tenant.workflow_approval_assignees m
         join tenant.workflow_approvals a
           on a.tenant_id = m.tenant_id and a.id = m.approval_id
        where m.tenant_id = $1::uuid and m.user_id = $2::uuid and a.id = $3::uuid`,
      [tx.tenantId, userId, id],
    );
    if (!row) return null;
    const people = await tx.query<{
      user_id: string;
      added_by: 'step' | 'escalation';
      decision: ApprovalDecision | null;
      decided_at: string | Date | null;
      comment: string | null;
    }>(
      `select user_id::text as user_id, added_by, decision, decided_at, comment
         from tenant.workflow_approval_assignees
        where tenant_id = $1::uuid and approval_id = $2::uuid
        order by added_by desc, user_id`,
      [tx.tenantId, id],
    );
    return {
      ...summaryOf(row),
      assignees: people.map((p) => ({
        userId: p.user_id,
        addedBy: p.added_by,
        decision: p.decision ?? null,
        decidedAt: time(p.decided_at),
        comment: p.comment ?? null,
      })),
    };
  });
}
