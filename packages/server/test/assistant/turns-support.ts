// What the tests of the assistant's turns share (track TAS1): a tenant with users, turns as `send`
// stores them, proposals of a turn, and rows read or changed as the table owner, so that a test can
// move a lease or a day into the past and look at what no application role may read.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { type ConfirmedBy, confirmProposal } from '../../src/ai/actions.ts';
import { createConversation, digestOf } from '../../src/ai/conversations.ts';
import { collectGrounds, type Grounds } from '../../src/ai/grounds.ts';
import { showParts } from '../../src/ai/shown.ts';
import { callClock, STEP_MS } from '../../src/assistant/turns/budget.ts';
import { turnProposals } from '../../src/assistant/turns/proposals.ts';
import {
  insertTurn,
  type LastWrite,
  type Lease,
  type NewTurn,
  readTurn,
  type TurnRow,
} from '../../src/assistant/turns/store.ts';
import { assistantTools, type EndReason, type ToolRun } from '../../src/assistant/turns/tools.ts';
import type { TenantContext } from '../../src/middleware/context.ts';

export const DIGEST = 'd'.repeat(64);

export interface TurnUser {
  tenantId: string;
  db: TenantDb;
  userId: string;
  actor: Actor & { userId: string };
}

const userIn = (tenantId: string): TurnUser => {
  const userId = newId();
  return {
    tenantId,
    db: getTenantDb(tenantId),
    userId,
    actor: { userId, staffId: null, requestId: 'test.assistant-turns' },
  };
};

/** A new user in a tenant of their own; `turnColleague` adds one to the same tenant. */
export async function turnUser(): Promise<TurnUser> {
  return userIn((await createTestTenant()).tenantId);
}
export const turnColleague = (of: TurnUser): TurnUser => userIn(of.tenantId);

export const newTurn = (over: Partial<NewTurn> = {}): NewTurn => ({
  id: newId(),
  text: 'Which deals close this week?',
  accessDigest: DIGEST,
  ...over,
});

/** A stored turn with its lease. */
export async function leasedTurn(
  user: TurnUser,
  over: Partial<NewTurn> = {},
): Promise<{ row: TurnRow; lease: Lease }> {
  const { row, lease } = await insertTurn(user.db, user.actor, newTurn(over));
  if (!lease) throw new Error('the turn got no lease');
  return { row, lease };
}

/** What a call leaves behind that did nothing since its last write. */
export const nothingLeft = (over: Partial<LastWrite> = {}): LastWrite => ({
  calls: [],
  counters: {},
  grounds: { grounds: {}, overflow: false },
  parts: [],
  cutSteps: 0,
  declined: false,
  unused: false,
  ...over,
});

/** One statement as the table owner with the tenant set (`$1` its id), committed. */
export async function asOwner<R = Record<string, unknown>>(
  tenantId: string,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query(sql, [tenantId, ...params]);
      await c.query('commit');
      return rows as R[];
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** Changes a stored turn behind the store's back: `sets` is SQL without parameters. */
export async function changeRow(user: TurnUser, turnId: string, sets: string): Promise<void> {
  await asOwner(
    user.tenantId,
    `update tenant.assistant_turns set ${sets} where tenant_id = $1 and id = $2`,
    [turnId],
  );
}

/** The lease of the turn ended `seconds` ago; nobody took it. */
export const leaseOver = (user: TurnUser, turnId: string, seconds = 1): Promise<void> =>
  changeRow(user, turnId, `lease_until = now() - interval '${seconds} seconds'`);

/** The turn was cancelled long enough ago to take none of the user's places any more. */
export const cancelledBefore = (user: TurnUser, turnId: string): Promise<void> =>
  changeRow(user, turnId, `updated_at = now() - interval '${STEP_MS} ms'`);

/** The whole row as stored, for "nothing changed". */
export async function storedRow(user: TurnUser, turnId: string): Promise<unknown> {
  const [row] = await asOwner<{ row: unknown }>(
    user.tenantId,
    'select to_jsonb(t) as row from tenant.assistant_turns t where tenant_id = $1 and id = $2',
    [turnId],
  );
  return row?.row;
}

/** The insert of a proposal of a turn, without a conversation; `$1` tenant, `$2` id, and so on. */
export const INSERT_PROPOSAL = `insert into tenant.ai_proposals
  (tenant_id, id, user_id, kind, type_id, record_id, "values", command_id, expires_at, turn_id, state)
  values ($1::uuid, $2::uuid, $3::uuid, 'create', $4::uuid, $5::uuid, '{}'::jsonb, $6::uuid,
          now() + interval '1 hour', $7::uuid, $8)`;
export const proposalParams = (user: TurnUser, turnId: string, state = 'proposed') => [
  newId(),
  user.userId,
  newId(),
  newId(),
  newId(),
  turnId,
  state,
];

/** Stores a proposal of the turn that stands in no conversation. */
export async function proposalOf(user: TurnUser, turnId: string, state = 'proposed') {
  const params = proposalParams(user, turnId, state);
  await asOwner(user.tenantId, INSERT_PROPOSAL, params);
  return String(params[0]);
}

/** The user dismisses the open proposals of the turn. */
export async function dismissedOf(user: TurnUser, turnId: string): Promise<void> {
  await asOwner(
    user.tenantId,
    `update tenant.ai_proposals set state = 'dismissed'
      where tenant_id = $1::uuid and turn_id = $2::uuid`,
    [turnId],
  );
}

/** Puts the proposals of the turn into a conversation, as its end does. */
export async function toldOf(user: TurnUser, turnId: string): Promise<void> {
  const conversationId = newId();
  await asOwner(
    user.tenantId,
    `insert into tenant.ai_conversations (tenant_id, id, user_id, title, access_digest, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, 'Deals', $4, now() + interval '1 day')`,
    [conversationId, user.userId, DIGEST],
  );
  await asOwner(
    user.tenantId,
    `update tenant.ai_proposals set conversation_id = $3::uuid, message_seq = 2
      where tenant_id = $1::uuid and turn_id = $2::uuid`,
    [turnId, conversationId],
  );
}

/**
 * The end of the turn as TAS1S03c will write it: one answer of the user of `ctx` with the grounds of
 * the row, or with `overflow` as after a change of access.
 */
export async function endedOf(
  ctx: TenantContext,
  user: TurnUser,
  turnId: string,
  overflow = false,
): Promise<{ conversationId: string; grounds: Grounds; groundsOverflow: boolean }> {
  const row = await readTurn(user.db, user.userId, turnId);
  if (!row) throw new Error('the turn was not found');
  const { grounds } = row;
  const groundsOverflow = overflow || row.groundsOverflow;
  const proposals = await turnProposals(user.db, user.userId, turnId);
  const { conversationId } = await createConversation(user.db, user.actor, {
    accessDigest: digestOf(ctx),
    messageId: newId(),
    text: 'Please',
    answer: {
      parts: proposals.map(({ id }) => ({ kind: 'proposal', proposalId: id })),
      stopped: 'done',
      grounds,
      groundsOverflow,
      model: 'stand-in',
      tokens: 1,
      proposals: [],
    },
    keepDays: 1,
  });
  await asOwner(
    user.tenantId,
    `update tenant.ai_proposals set conversation_id = $3::uuid, message_seq = 2
      where tenant_id = $1::uuid and turn_id = $2::uuid`,
    [turnId, conversationId],
  );
  return { conversationId, grounds, groundsOverflow };
}

/** The audit rows and events of a turn, oldest first. */
export async function trailOf(user: TurnUser, turnId: string) {
  return {
    audit: await asOwner<{ action: string; object_kind: string; detail: Record<string, unknown> }>(
      user.tenantId,
      `select action, object_kind, detail from tenant.audit_log
        where tenant_id = $1 and object_id = $2 order by at, id`,
      [turnId],
    ),
    events: await asOwner<{ topic: string; payload: Record<string, unknown> }>(
      user.tenantId,
      `select topic, payload from tenant.outbox
        where tenant_id = $1 and payload->>'turnId' = $2 order by created_at, id`,
      [turnId],
    ),
  };
}

/** The fingerprint of the card of a proposal as the user of `ctx` is shown it now; none when hidden. */
export async function hashSeen(ctx: TenantContext, proposalId: string) {
  const [[part] = []] = await showParts(ctx, [[{ kind: 'proposal', proposalId }]]);
  return part?.kind === 'proposal' ? part.cardHash : undefined;
}
/** The Confirm of a user who has just read the card; with `by` whatever that says. */
export const pressConfirm = async (ctx: TenantContext, id: string, by?: ConfirmedBy) =>
  confirmProposal(ctx, id, by ?? { decidedBy: 'user', cardHash: await hashSeen(ctx, id) });

// ---------- the tools of a turn ----------

/** A run of the tools; `error` is what ended it. */
export type TestRun = ToolRun & { error?: unknown };
export function toolRun(held: ToolRun['held'], over: Partial<ToolRun> = {}): TestRun {
  const controller = new AbortController();
  const run: TestRun = {
    held,
    clock: callClock(Date.now()),
    deps: {
      state: async () => ({ mode: 'on', featuresOn: true }),
      text: async () => 'Stopped.',
    },
    signal: controller.signal,
    ended: null,
    end(reason: EndReason, error?: unknown) {
      run.ended ??= reason;
      run.error ??= error;
      controller.abort();
    },
    waiting: [],
    shown: [],
    given: { calls: 0, bytes: 0 },
    grounds: collectGrounds(),
    holdsValues: false,
    ...over,
  };
  return run;
}

/** Calls tools as the SDK does; calls of one `caller` belong to one step. */
export function caller(ctx: TenantContext, run: ToolRun) {
  const tools = assistantTools(ctx, run);
  const messages: never[] = [];
  return async (name: string, input: unknown = {}): Promise<unknown> => {
    const execute = tools[name]?.execute;
    if (!execute) throw new Error(`no tool ${name}`);
    return execute(input, { toolCallId: newId(), messages, context: undefined as never });
  };
}
