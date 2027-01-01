// The clean-up of turns (TAS1S03d): the job `assistant.turns.expire` in its two forms, what it tells of a
// turn that nobody ended, what it deletes and what it leaves alone, two at once, killed on the way, and
// against the user's own calls. Workspace, record store, turns and conversations are real; "killed" is
// an error in a check that `commitChange` makes before it writes.
import type { ConfigObject } from '@erp/config';
import { commitChange, registerPreCommitCheck, TenantBusyError, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import {
  accountOf,
  enqueueJob,
  type JobContext,
  type JobResult,
  jobByName,
  registeredSchedules,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { ValuesPatch } from '@erp/records';
import { call as callProcedure } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmProposal } from '../../src/ai/actions.ts';
import { createConversation, digestOf } from '../../src/ai/conversations.ts';
import type { ProposalRow } from '../../src/ai/proposals.ts';
import { assistantText } from '../../src/assistant/text.ts';
import { endTurn } from '../../src/assistant/turns/end.ts';
import {
  storeInTurn,
  TURN_LEFT_AFTER_MS,
  TURNS_EXPIRE_JOB,
  turnProposals,
} from '../../src/assistant/turns/proposals.ts';
import {
  addCalls,
  cancelTurn,
  commitTurn,
  type Lease,
  type NewTurn,
  readTurn,
  releaseTurn,
  TurnLostError,
  type TurnRow,
  takeLease,
} from '../../src/assistant/turns/store.ts';
import { cancelAndEnd, endLeft, LEFT_MS } from '../../src/assistant/turns/work.ts';
import {
  QUIET_AT_ONCE,
  registerAssistantTurnsExpireJob,
  TURNS_EXPIRE_BATCH,
  type TurnsExpireOptions,
  turnsExpireRun,
} from '../../src/jobs/assistant-turns-expire.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { ai } from '../../src/procedures/ai.ts';
import { contextOf } from '../ai/actions-support.ts';
import { grant } from '../ai/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import {
  asOwner,
  caller,
  changeRow,
  leasedTurn,
  nothingLeft,
  pressConfirm,
  proposalOf,
  storedRow,
  type TurnUser,
  toolRun,
  trailOf,
} from './turns-support.ts';

// The switch of staff is one row for the whole platform, and another file sets it while this one runs.
vi.mock('../../src/assistant/mode.ts', () => ({ assistantMode: async () => 'on' }));

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  unregister();
  await closeJobsHarness();
  resetJobs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

// ---------- the workspace ----------

const [FIRM, FIRM_NAME, ROLE, NONE] = [newId(), newId(), newId(), newId()];
const object = (kind: string, id: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const ALL = { allow: true };
const WRITES = { read: ALL, create: ALL, update: ALL, delete: ALL };
const OBJECTS: ConfigObject[] = [
  object('record_type', FIRM, 'x_firm', {
    name: { en: 'Firm' },
    pluralName: { en: 'Firms' },
    storage: 'json',
    labelFieldId: FIRM_NAME,
  }),
  object('field', FIRM_NAME, 'x_firm_name', {
    typeId: FIRM,
    type: 'text',
    name: { en: 'Name' },
    order: 10,
  }),
  object('role', ROLE, 'x_seller', {
    name: { en: 'Seller' },
    grants: {},
    rules: { [FIRM]: WRITES },
  }),
  object('role', NONE, 'x_none', { name: { en: 'None' }, grants: {}, rules: {} }),
];
const FEATURES = ['assistant.core', 'ai.chat', 'ai.history', 'ai.actions'];
const KEEP_DAYS = 7;
const QUESTION = 'Please add Acme for SECRET-MARK';
const STOPPED = assistantText('assistant.turn.stopped');
const seeder = { userId: null, staffId: null, requestId: 'test.turn-expire' };

let ws: Workspace;
let user: TurnUser;
let me: TenantContext;
const as = (member: Member) => contextOf(ws, member, FEATURES);

/** What happens before the next write of an action, once each. */
const before = new Map<string, () => Promise<unknown>>();
const unregister = registerPreCommitCheck(async ({ action }) => {
  const run = before.get(action);
  before.delete(action);
  await run?.();
});
const dies = async () => {
  throw new Error('killed SECRET-MARK');
};
/** The log lines of the job. */
let logged: string[] = [];

beforeAll(async () => {
  ws = await crmWorkspace('standard', OBJECTS);
  await grant(ws.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])), {
    'ai.conversationDays': KEEP_DAYS,
  });
  const { sales } = ws.members;
  await setUserRoles(ws.db, seeder, sales.userId, [ROLE]);
  user = {
    tenantId: ws.tenantId,
    db: ws.db,
    userId: sales.userId,
    actor: { userId: sales.userId, staffId: null, requestId: 'test.turn-expire' },
  };
  me = await as(sales);
}, 120_000);
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...line) => {
    logged.push(line.map(String).join(' '));
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  before.clear();
  await asOwner(ws.tenantId, 'delete from tenant.assistant_turns where tenant_id = $1::uuid');
  await asOwner(ws.tenantId, 'delete from tenant.ai_proposals where tenant_id = $1::uuid');
  await asOwner(ws.tenantId, 'delete from tenant.ai_conversations where tenant_id = $1::uuid');
});

// ---------- the job ----------

const runContext = (over: Partial<JobContext> = {}): JobContext => ({
  job: TURNS_EXPIRE_JOB,
  tenantId: ws.tenantId,
  attempt: 1,
  lastAttempt: false,
  signal: new AbortController().signal,
  db: ws.db,
  actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
  idempotencyKey: `${TURNS_EXPIRE_JOB}:test`,
  commit: (change) => commitChange(ws.db, change),
  ...over,
});
const daily = (options?: TurnsExpireOptions, over?: Partial<JobContext>) =>
  turnsExpireRun(runContext(over), options);
const forOne = (turnId: string) =>
  turnsExpireRun(
    runContext({
      event: {
        id: newId(),
        topic: `job.${TURNS_EXPIRE_JOB}`,
        payload: { turnId },
        createdAt: new Date(),
      },
    }),
  );
/** Runs the daily form until it asks for no further run; how many runs it took. */
async function dailyToEnd(options?: TurnsExpireOptions): Promise<number> {
  for (let runs = 1; runs <= 20; runs += 1) if (!(await daily(options))) return runs;
  throw new Error('the job never ends');
}
const LATER: JobResult = { again: { afterSeconds: LEFT_MS / 1000 } };

// ---------- turns ----------

interface Held {
  row: TurnRow;
  lease: Lease;
}
const start = (over: Partial<NewTurn> = {}): Promise<Held> =>
  leasedTurn(user, { accessDigest: digestOf(me), text: QUESTION, ...over });
/** A record that the turn has saved; `marked` false: the call died before it marked the proposal. */
async function saved(turn: Held, marked = true): Promise<ProposalRow> {
  const values = { [FIRM_NAME]: 'Acme SECRET-MARK' } as ValuesPatch;
  const { row } = await storeInTurn(
    me,
    toolRun(turn),
    { name: 'propose_create', input: { typeId: FIRM, values } },
    {
      id: newId(),
      commandId: newId(),
      action: { kind: 'create', typeId: FIRM, recordId: newId(), values },
    },
    { dependsOn: [], begin: { decidedBy: 'words', also: async () => {} } },
  );
  if (!marked) before.set('ai.action_confirm', dies);
  const carriedOut = confirmProposal(me, row.id, {
    decidedBy: 'words',
    lease: turn.lease,
    begun: 'now',
  });
  if (marked) await carriedOut;
  else await expect(carriedOut).rejects.toThrow('killed');
  return row;
}
/** An open proposal of the turn. */
async function open(turn: Held, name = 'Open'): Promise<string> {
  const values = { [FIRM_NAME]: name };
  const said = await caller(me, toolRun(turn))('propose_create', { typeId: FIRM, values });
  return (said as { proposalId: string }).proposalId;
}
/** Nobody has worked on the turn for so long. */
const leftFor = ({ row }: Held, seconds: number) =>
  changeRow(
    user,
    row.id,
    `lease_until = case when lease_id is null then null else now() - interval '${seconds} seconds' end,
     updated_at = now() - interval '${seconds} seconds'`,
  );
/** The turn is an hour past its day. */
const dayOver = ({ row }: Held) =>
  changeRow(
    user,
    row.id,
    `created_at = now() - interval '25 hours', expires_at = now() - interval '1 hour'`,
  );
/** Both: a turn left alone, long past its day. */
const longLeft = async (turn: Held) => {
  await leftFor(turn, 86_400);
  await dayOver(turn);
};
const rowOf = (turnId: string) => readTurn(ws.db, user.userId, turnId);
const proposalsOf = (turnId: string) => turnProposals(ws.db, user.userId, turnId);
const conversation = async () => {
  const { conversationId } = await createConversation(ws.db, user.actor, {
    accessDigest: digestOf(me),
    messageId: newId(),
    text: 'Before',
    answer: {
      parts: [{ kind: 'text', text: 'Answer' }],
      stopped: 'done',
      grounds: {},
      groundsOverflow: false,
      model: 'stand-in',
      tokens: 1,
      proposals: [],
    },
    keepDays: 1,
  });
  return conversationId;
};
const get = (id: string, ctx = me) =>
  callProcedure(ai.conversationGet, { id }, { context: ctx as never });

/** Every stored message that names the proposal: its conversation and its parts. */
const toldOf = (proposalId: string) =>
  asOwner<{ conversation_id: string; parts: unknown[] }>(
    ws.tenantId,
    `select conversation_id::text as conversation_id, parts from tenant.ai_messages
      where tenant_id = $1 and parts @> $2::text::jsonb`,
    [JSON.stringify([{ proposalId }])],
  );
const count = async (table: string) => {
  const [row] = await asOwner<{ n: number }>(
    ws.tenantId,
    `select count(*)::int as n from tenant.${table} where tenant_id = $1::uuid`,
  );
  return row?.n;
};
/** The proposal is told in exactly one message, by the catalog's text and its card, and nothing else. */
async function toldOnce(proposalId: string): Promise<string> {
  const told = await toldOf(proposalId);
  expect(told).toEqual([
    {
      conversation_id: expect.any(String),
      parts: [
        { kind: 'text', text: STOPPED },
        { kind: 'proposal', proposalId },
      ],
    },
  ]);
  return String(told[0]?.conversation_id);
}
const EMPTY = { text: '', calls: [], parts: [], permit: null, typed: null, place: null };

// ---------- the queue ----------

describe('the job in the queue', () => {
  const queued = (turnId: string) =>
    asOwner<{ payload: unknown; wait: number }>(
      ws.tenantId,
      `select payload, extract(epoch from available_at - created_at)::float8 * 1000 as wait
         from tenant.outbox where tenant_id = $1 and topic = $3 and payload->>'turnId' = $2`,
      [turnId, `job.${TURNS_EXPIRE_JOB}`],
    );

  it('runs once a day for every tenant, whether or not it has the assistant or pays', () => {
    registerAssistantTurnsExpireJob();
    registerAssistantTurnsExpireJob();
    const job = jobByName(TURNS_EXPIRE_JOB);
    expect(job).toMatchObject({ queue: 'bulk', feature: 'core' });
    expect(job && accountOf(job)).toBe('records');
    expect(registeredSchedules().filter(({ name }) => name === TURNS_EXPIRE_JOB)).toMatchObject([
      { everySeconds: 86_400, job: { name: TURNS_EXPIRE_JOB } },
    ]);
  });

  it('is queued with the first proposal of a turn alone, for 15 minutes later', async () => {
    const turn = await start();
    await caller(me, toolRun(turn))('describe_schema', { typeId: FIRM });
    await releaseTurn(ws.db, user.actor, turn.lease, nothingLeft());
    expect(await queued(turn.row.id)).toEqual([]);

    const other = await start();
    await open(other, 'One');
    await open(other, 'Two');
    const [event, ...more] = await queued(other.row.id);
    expect([event?.payload, more]).toEqual([{ turnId: other.row.id }, []]);
    expect(TURN_LEFT_AFTER_MS).toBe(15 * 60_000);
    expect(Math.abs((event?.wait ?? 0) - TURN_LEFT_AFTER_MS)).toBeLessThan(30_000);
  });

  it('a proposal that is not stored queues nothing', async () => {
    const turn = await start();
    before.set('ai.action_propose', dies);
    await open(turn);
    expect(await proposalsOf(turn.row.id)).toEqual([]);
    expect(await queued(turn.row.id)).toEqual([]);
  });

  it('through the runner: a save whose tab was closed is told, and the event is done', async () => {
    const turn = await start();
    const row = await saved(turn);
    await leftFor(turn, 900);
    await commitChange(ws.db, {
      actor: seeder,
      action: 'test.queue',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => enqueueJob(tx, TURNS_EXPIRE_JOB, { turnId: turn.row.id }),
      audit: () => ({}),
      events: () => [{ topic: 'test.queued', payload: {} }],
    });
    registerAssistantTurnsExpireJob();
    const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    expect(ran.filter(({ job }) => job === TURNS_EXPIRE_JOB)).toMatchObject([{ outcome: 'done' }]);
    expect(await rowOf(turn.row.id)).toMatchObject({ state: 'stopped', code: 'left', ...EMPTY });
    await toldOnce(row.id);
  }, 60_000);
});

// ---------- what is told ----------

describe('a turn that nobody ended', () => {
  /** Runs the form on turns that are due for it, and says whether the row is to be gone after it. */
  const FORMS = [
    ['for one turn', false],
    ['daily', true],
  ] as const;
  const clean = async (turn: Held, isDaily: boolean) => {
    if (isDaily) {
      await longLeft(turn);
      expect(await daily()).toBeUndefined();
    } else {
      await leftFor(turn, 900);
      expect(await forOne(turn.row.id)).toBeUndefined();
    }
    expect(logged).toEqual([]);
  };

  describe.each(FORMS)('%s', (_, isDaily) => {
    it.each(['new', 'existing'])('with a save, in a %s conversation: it is told', async (where) => {
      const conversationId = where === 'new' ? null : await conversation();
      const turn = await start({ conversationId });
      const row = await saved(turn);
      await clean(turn, isDaily);
      const place = await toldOnce(row.id);
      if (conversationId) expect(place).toBe(conversationId);
      const after = await rowOf(turn.row.id);
      if (isDaily) expect(after).toBeNull();
      else expect(after).toMatchObject({ state: 'stopped', code: 'left', ...EMPTY });
      // The one with a conversation stays when its turn goes.
      expect(await proposalsOf(turn.row.id)).toMatchObject([
        { id: row.id, state: 'confirmed', conversationId: place },
      ]);
      const shown = await get(place);
      expect(shown).toMatchObject({ closed: false });
      expect(shown.messages.at(-1)?.parts).toMatchObject([
        { kind: 'text', text: STOPPED },
        { kind: 'proposal', proposalId: row.id, state: 'confirmed' },
      ]);
      expect(await count('ai_conversations')).toBe(1);
      const [kept] = await asOwner<{ days: number; access_digest: string; user_id: string }>(
        ws.tenantId,
        `select extract(epoch from expires_at - updated_at)::float8 / 86400 as days, access_digest,
                user_id::text as user_id
           from tenant.ai_conversations where tenant_id = $1`,
      );
      // The tenant's own limit, the turn's own user and digest.
      expect(kept?.days).toBeCloseTo(KEEP_DAYS, 1);
      expect(kept).toMatchObject({ access_digest: turn.row.accessDigest, user_id: user.userId });
    });

    it('with an open proposal: it can still be confirmed', async () => {
      const turn = await start();
      const card = await open(turn);
      await clean(turn, isDaily);
      const { messages } = await get(await toldOnce(card));
      expect(messages.at(-1)?.parts).toMatchObject([{ kind: 'text' }, { state: 'proposed' }]);
      await pressConfirm(me, card);
      expect(await proposalsOf(turn.row.id)).toMatchObject([{ id: card, state: 'confirmed' }]);
    });

    it('with nothing: no conversation, and nothing of the text is left', async () => {
      const turn = await start();
      await clean(turn, isDaily);
      expect(await count('ai_conversations')).toBe(0);
      const after = await rowOf(turn.row.id);
      if (isDaily) expect(after).toBeNull();
      else expect(after).toMatchObject({ state: 'stopped', code: 'left', ...EMPTY });
    });

    it('with a save that was not marked: the evidence marks it; without evidence it stays', async () => {
      const turn = await start();
      const made = await saved(turn, false);
      const never = await proposalOf(user, turn.row.id, 'running');
      const records = await count('records');
      expect((await proposalsOf(turn.row.id)).map(({ state }) => state)).toEqual([
        'running',
        'running',
      ]);
      await clean(turn, isDaily);
      const states = (await proposalsOf(turn.row.id)).map(({ id, state }) => [id, state]);
      expect(new Map(states as [string, string][])).toEqual(
        new Map([
          [made.id, 'confirmed'],
          [never, 'running'],
        ]),
      );
      expect((await toldOf(never)).map((m) => m.conversation_id)).toEqual(
        (await toldOf(made.id)).map((m) => m.conversation_id),
      );
      // It carried nothing out itself.
      expect(await count('records')).toBe(records);
    });

    it.each(['new', 'existing'])(
      'cancelled after a save in a %s conversation, the call killed before the end: told',
      async (where) => {
        const conversationId = where === 'new' ? null : await conversation();
        const turn = await start({ conversationId });
        const row = await saved(turn);
        await cancelTurn(ws.db, user.actor, turn.row.id);
        expect(await toldOf(row.id)).toEqual([]);
        await clean(turn, isDaily);
        const place = await toldOnce(row.id);
        if (conversationId) expect(place).toBe(conversationId);
        const after = await rowOf(turn.row.id);
        if (isDaily) expect(after).toBeNull();
        else expect(after).toMatchObject({ state: 'cancelled', code: null, ...EMPTY });
      },
    );

    it('whose user lost a role meanwhile: closed as they open it, only the save is told', async () => {
      const conversationId = await conversation();
      const turns = [await start(), await start({ conversationId })];
      const cards: string[] = [];
      for (const turn of turns) {
        cards.push((await saved(turn)).id);
        await open(turn, 'Open SECRET-MARK');
      }
      await setUserRoles(ws.db, seeder, user.userId, [NONE]);
      try {
        const now = await as(ws.members.sales);
        expect(digestOf(now)).not.toBe(turns[0]?.row.accessDigest);
        for (const turn of turns) await clean(turn, isDaily);
        for (const card of cards) {
          const [told, ...more] = await toldOf(card);
          expect(more).toEqual([]);
          const shown = await get(String(told?.conversation_id), now);
          expect(shown).toMatchObject({ closed: true, closedReason: 'access_changed' });
          expect(shown.messages).toHaveLength(1);
          const [message] = shown.messages;
          expect(message).toMatchObject({ role: 'assistant', withheld: true });
          expect(message?.parts).toMatchObject([{ kind: 'proposal', state: 'confirmed' }]);
          expect(JSON.stringify(message)).not.toContain('SECRET-MARK');
          expect(JSON.stringify(message)).not.toContain(STOPPED);
        }
      } finally {
        await setUserRoles(ws.db, seeder, user.userId, [ROLE]);
      }
    });

    it('that is worked on, or was just taken again: left alone', async () => {
      const working = await start();
      await saved(working);
      const taken = await start();
      await saved(taken);
      await releaseTurn(ws.db, user.actor, taken.lease, nothingLeft());
      if (isDaily) await dayOver(working);
      await leftFor(taken, 900);
      expect(await takeLease(ws.db, user.actor, taken.row.id)).toHaveProperty('lease');
      if (isDaily) await dayOver(taken);
      const ids = [working.row.id, taken.row.id];
      const was = await Promise.all(ids.map((id) => storedRow(user, id)));
      if (isDaily) expect(await daily()).toBeUndefined();
      // It is looked at again: its tab may be closed a moment later.
      else expect(await Promise.all(ids.map(forOne))).toEqual([LATER, LATER]);
      expect(await Promise.all(ids.map((id) => storedRow(user, id)))).toEqual(was);
      expect(await count('ai_conversations')).toBe(0);
    });
  });

  it('for one turn: between two calls of the browser it is left, and past its day it is not', async () => {
    const turn = await start();
    const row = await saved(turn);
    await releaseTurn(ws.db, user.actor, turn.lease, nothingLeft());
    const was = await storedRow(user, turn.row.id);
    expect(await forOne(turn.row.id)).toEqual(LATER);
    expect(await storedRow(user, turn.row.id)).toEqual(was);
    await dayOver(turn);
    expect(await forOne(turn.row.id)).toBeUndefined();
    await toldOnce(row.id);
  });

  it('for one turn: taken between the look and the end, it is left', async () => {
    const turn = await start();
    await saved(turn);
    await leftFor(turn, 900);
    before.set('ai.conversation_create', () => takeLease(ws.db, user.actor, turn.row.id));
    expect(await forOne(turn.row.id)).toEqual(LATER);
    expect(await rowOf(turn.row.id)).toMatchObject({ state: 'working', text: QUESTION });
    expect(await count('ai_conversations')).toBe(0);
  });

  it('for one turn: used and given back between the look and the end, it is left', async () => {
    const turn = await start();
    await saved(turn);
    await leftFor(turn, 900);
    before.set('ai.conversation_create', async () => {
      const taken = await takeLease(ws.db, user.actor, turn.row.id);
      if ('lease' in taken) await releaseTurn(ws.db, user.actor, taken.lease, nothingLeft());
    });
    expect(await forOne(turn.row.id)).toEqual(LATER);
    expect(await rowOf(turn.row.id)).toMatchObject({ state: 'working', attempts: 2 });
    expect(await count('ai_conversations')).toBe(0);
  });

  it('for one turn: ended, gone or unknown, there is nothing to do; a failure is the run’s', async () => {
    const turn = await start();
    const row = await saved(turn);
    await leftFor(turn, 900);
    before.set('ai.conversation_create', dies);
    await expect(forOne(turn.row.id)).rejects.toThrow('killed');
    expect(await toldOf(row.id)).toEqual([]);
    expect(await forOne(turn.row.id)).toBeUndefined();
    const was = await storedRow(user, turn.row.id);
    expect(await forOne(turn.row.id)).toBeUndefined();
    expect(await storedRow(user, turn.row.id)).toEqual(was);
    await toldOnce(row.id);
    expect(await forOne(newId())).toBeUndefined();
    await expect(forOne('no id')).rejects.toThrow('names no turn');
  });
});

// ---------- what is deleted ----------

describe('turns past their day', () => {
  it('go with their proposals without a conversation; younger ones and told proposals stay', async () => {
    const ended = await start();
    const told = await saved(ended);
    await leftFor(ended, 900);
    await forOne(ended.row.id);
    const cancelled = await start();
    const dismissed = await proposalOf(user, cancelled.row.id, 'dismissed');
    const failed = await proposalOf(user, cancelled.row.id, 'failed');
    await cancelTurn(ws.db, user.actor, cancelled.row.id);
    const young = await start();
    const youngOne = await proposalOf(user, young.row.id, 'dismissed');
    await cancelTurn(ws.db, user.actor, young.row.id);
    await dayOver(ended);
    await dayOver(cancelled);

    const audits = async () =>
      asOwner<{ detail: unknown; actor_user_id: string | null }>(
        ws.tenantId,
        `select detail, actor_user_id from tenant.audit_log
          where tenant_id = $1 and action = 'assistant.turns_expire'`,
      );
    const had = (await audits()).length;
    expect(await daily()).toBeUndefined();
    const left = await asOwner<{ id: string }>(
      ws.tenantId,
      'select id::text as id from tenant.assistant_turns where tenant_id = $1',
    );
    expect(left).toEqual([{ id: young.row.id }]);
    const proposals = await asOwner<{ id: string }>(
      ws.tenantId,
      'select id::text as id from tenant.ai_proposals where tenant_id = $1',
    );
    expect(proposals.map(({ id }) => id).sort()).toEqual([told.id, youngOne].sort());
    expect([dismissed, failed].some((id) => proposals.some((p) => p.id === id))).toBe(false);
    const now = await audits();
    expect(now).toHaveLength(had + 1);
    expect(now).toContainEqual({ detail: { turns: 2, proposals: 2 }, actor_user_id: null });
  });

  it('nothing due: one read, no write', async () => {
    await start();
    const was = [await count('audit_log'), await count('outbox')];
    const read = vi.fn(ws.db.read.bind(ws.db));
    const db = Object.assign(Object.create(ws.db), { read }) as TenantDb;
    expect(await daily({}, { db })).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(1);
    expect([await count('audit_log'), await count('outbox')]).toEqual(was);
  });

  it('back from a restore of the whole database, weeks old: ended, told of a save, deleted', async () => {
    const turns = [await start(), await start(), await start()];
    const [save, cancel, plain] = turns as [Held, Held, Held];
    const cards = [(await saved(save)).id, (await saved(cancel)).id];
    await cancelTurn(ws.db, user.actor, cancel.row.id);
    for (const { row } of [save, cancel, plain]) {
      await changeRow(
        user,
        row.id,
        `created_at = now() - interval '21 days', updated_at = now() - interval '21 days',
         expires_at = now() - interval '20 days',
         lease_until = case when lease_id is null then null else now() - interval '21 days' end`,
      );
    }
    expect(await daily()).toBeUndefined();
    for (const card of cards) await toldOnce(card);
    expect([await count('assistant_turns'), await count('ai_conversations')]).toEqual([0, 2]);
  });

  it('a turn that comes to owe its end between the read and the deletion stays', async () => {
    const turn = await start();
    const card = await proposalOf(user, turn.row.id, 'dismissed');
    await cancelTurn(ws.db, user.actor, turn.row.id);
    await dayOver(turn);
    const state = (to: string) =>
      asOwner(
        ws.tenantId,
        `update tenant.ai_proposals set state = $3 where tenant_id = $1 and id = $2`,
        [card, to],
      );
    before.set('assistant.turns_expire', () => state('confirmed'));
    expect(await daily()).toBeUndefined();
    expect(before.size).toBe(0);
    expect(await rowOf(turn.row.id)).toMatchObject({ state: 'cancelled' });
    expect(await proposalsOf(turn.row.id)).toMatchObject([{ id: card, conversationId: null }]);
    // The next day it is told, and then it goes.
    expect(await daily()).toBeUndefined();
    await toldOnce(card);
    expect(await rowOf(turn.row.id)).toBeNull();
  });

  it.each(['assistant_turns', 'ai_proposals'])(
    'while another transaction holds its row in %s, the turn stays whole',
    async (table) => {
      const turn = await start();
      const card = await proposalOf(user, turn.row.id, 'dismissed');
      await cancelTurn(ws.db, user.actor, turn.row.id);
      await dayOver(turn);
      await withConn('client', 'tenant', async (c) => {
        await c.query('begin');
        try {
          await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
          await c.query(
            `select 1 from tenant.${table} where tenant_id = $1::uuid and id = $2::uuid for update`,
            [ws.tenantId, table === 'ai_proposals' ? card : turn.row.id],
          );
          // A full batch, but nothing went: no further run at once.
          expect(await daily({ batch: 1 })).toBeUndefined();
        } finally {
          await c.query('rollback');
        }
      });
      expect(await rowOf(turn.row.id)).not.toBeNull();
      expect(await proposalsOf(turn.row.id)).toHaveLength(1);
      expect(await daily()).toBeUndefined();
      expect([await rowOf(turn.row.id), await proposalsOf(turn.row.id)]).toEqual([null, []]);
    },
  );
});

// ---------- many, two at once, killed ----------

describe('a batch', () => {
  /** So many turns of the past, each with something to tell. */
  async function many(n: number): Promise<string[]> {
    const cards: string[] = [];
    for (let i = 0; i < n; i += 1) {
      const turn = await start({ conversationId: null, counting: true });
      cards.push(await proposalOf(user, turn.row.id, i % 2 === 0 ? 'confirmed' : 'proposed'));
      if (i % 5 === 0) await cancelTurn(ws.db, user.actor, turn.row.id);
      await longLeft(turn);
    }
    return cards;
  }
  const allTold = async (cards: string[]) => {
    for (const card of cards) await toldOnce(card);
    expect(await count('ai_conversations')).toBe(cards.length);
    expect(await count('assistant_turns')).toBe(0);
    expect(logged).toEqual([]);
  };

  it('20 to end, with a `lock_timeout` of 2 seconds: nothing waits for itself', async () => {
    const cards = await many(20);
    const seen: string[] = [];
    const limited = registerPreCommitCheck(async ({ action }, tx) => {
      await tx.query(`select set_config('lock_timeout', '2s', true)`);
      seen.push(action);
    });
    try {
      expect(await daily()).toBeUndefined();
    } finally {
      limited();
    }
    // Every end is a change of its own, and so is the deletion.
    expect(seen).toEqual([...cards.map(() => 'ai.conversation_create'), 'assistant.turns_expire']);
    await allTold(cards);
  }, 60_000);

  it('two runs at once: each turn is ended once', async () => {
    const cards = await many(24);
    await Promise.all([daily(), daily()]);
    await dailyToEnd();
    await allTold(cards);
  }, 60_000);

  it('killed between two batches, and between the end and the deletion: the next run goes on', async () => {
    const cards = await many(12);
    expect(await daily({ batch: 5 })).toEqual({ again: { afterSeconds: 1 } });
    expect(await count('assistant_turns')).toBe(7);
    // The run that was to follow never came. The next one dies before it deletes.
    before.set('assistant.turns_expire', dies);
    await expect(daily({ batch: 5 })).rejects.toThrow('killed');
    expect([await count('assistant_turns'), await count('ai_conversations')]).toEqual([7, 10]);
    expect(await dailyToEnd({ batch: 5 })).toBe(2);
    await allTold(cards);
  }, 60_000);

  it('out of time it deletes what it has ended and goes on in the next run', async () => {
    const cards = await many(4);
    let now = 0;
    const clock = () => {
      now += 1000;
      return now;
    };
    expect(await daily({ sliceMs: 2000, clock })).toEqual({ again: { afterSeconds: 1 } });
    expect(await count('assistant_turns')).toBe(2);
    expect(await dailyToEnd()).toBe(1);
    await allTold(cards);
  });

  describe('turns with nothing to tell', () => {
    const QUIET = 'assistant.turns_end';
    /** So many turns that were left past their day, without a proposal. */
    const quiet = async (n: number) => {
      const turns: Held[] = [];
      for (let i = 0; i < n; i += 1) {
        turns.push(await start({ counting: true }));
        await longLeft(turns[i] as Held);
      }
      return turns;
    };
    const endsOf = (turnIds: string[]) =>
      asOwner<{ id: string; detail: unknown; actor_user_id: string | null }>(
        ws.tenantId,
        `select object_id as id, detail, actor_user_id from tenant.audit_log
          where tenant_id = $1 and action = 'assistant.turn_end' and object_id = any($2)`,
        [turnIds],
      );
    const eventsOf = async (turnIds: string[]) =>
      (
        await asOwner<{ id: string }>(
          ws.tenantId,
          `select payload->>'turnId' as id from tenant.outbox
            where tenant_id = $1 and topic = 'assistant.turn' and payload->>'state' = 'stopped'
              and payload->>'turnId' = any($2)`,
          [turnIds],
        )
      ).map(({ id }) => id);
    /** The changes of a run, in their order. */
    const changesOf = async (run: () => Promise<unknown>) => {
      const seen: string[] = [];
      const stop = registerPreCommitCheck(async ({ action }) => void seen.push(action));
      try {
        await run();
      } finally {
        stop();
      }
      return seen;
    };

    it('end together, each with its audit row and its event, and are empty', async () => {
      const ids = (await quiet(3)).map(({ row }) => row.id);
      // The run dies before it deletes, so that the ended rows can be looked at.
      before.set('assistant.turns_expire', dies);
      const seen = await changesOf(() => expect(daily()).rejects.toThrow('killed'));
      // The deletion died before it was heard here.
      expect(seen).toEqual([QUIET]);
      for (const id of ids) {
        expect(await rowOf(id)).toMatchObject({
          ...{ state: 'stopped', code: 'left', leaseId: null, leaseUntil: null },
          ...EMPTY,
        });
      }
      const ends = await endsOf(ids);
      expect(ends.map(({ id }) => id).sort()).toEqual([...ids].sort());
      for (const { id, detail, actor_user_id } of ends) {
        expect(detail).toMatchObject({ turnId: id, state: 'stopped', code: 'left' });
        expect(JSON.stringify(detail)).not.toContain('SECRET-MARK');
        expect(actor_user_id).toBeNull();
      }
      expect((await eventsOf(ids)).sort()).toEqual([...ids].sort());
      // The next run finds them ended, and ends none twice.
      expect(await changesOf(daily)).toEqual(['assistant.turns_expire']);
      expect([await count('assistant_turns'), (await endsOf(ids)).length]).toEqual([0, 3]);
      expect([await count('ai_conversations'), logged]).toEqual([0, []]);
    });

    it('taken, held or with a save since the look: left, or told, and the others end', async () => {
      const turns = await quiet(5);
      const [taken, held, saves, dismissed, plain] = turns.map(({ row }) => row.id) as string[];
      await withConn('client', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
        let card = '';
        before.set(QUIET, async () => {
          const lease = `lease_id = gen_random_uuid(), lease_until = now() + interval '30 seconds'`;
          await changeRow(user, String(taken), lease);
          await c.query(
            `select 1 from tenant.assistant_turns where tenant_id = $1 and id = $2 for update`,
            [ws.tenantId, held],
          );
          card = await proposalOf(user, String(saves), 'confirmed');
          await proposalOf(user, String(dismissed), 'dismissed');
        });
        // Whoever waits for a turn that is held says so, here by an error.
        const limited = registerPreCommitCheck(async (_, tx) => {
          await tx.query(`select set_config('lock_timeout', '500ms', true)`);
        });
        try {
          await daily();
        } finally {
          limited();
          await c.query('rollback');
        }
        await toldOnce(card);
      });
      expect(await rowOf(String(taken))).toMatchObject({ state: 'working', text: QUESTION });
      expect(await rowOf(String(held))).toMatchObject({ state: 'working', text: QUESTION });
      for (const id of [saves, dismissed, plain]) expect(await rowOf(String(id))).toBeNull();
      expect(await count('ai_conversations')).toBe(1);
      // The one that was held was passed over; its own try after that waited in vain.
      expect(logged.map((line) => JSON.parse(line).turnId)).toEqual([held]);
    });

    it('one that cannot be written stops none of the others', async () => {
      const ids = (await quiet(4)).map(({ row }) => row.id);
      const [bad] = ids as [string];
      const refuses = registerPreCommitCheck(async ({ action, object }) => {
        if (action === QUIET || object.id === bad) throw new Error('no SECRET-MARK');
      });
      try {
        expect(await daily()).toBeUndefined();
      } finally {
        refuses();
      }
      expect(await rowOf(bad)).toMatchObject({ state: 'working', text: QUESTION });
      expect(await count('assistant_turns')).toBe(1);
      expect(logged.map((line) => JSON.parse(line))).toEqual([
        { msg: 'assistant.turn_not_ended', turnId: bad, error: 'Error', code: null },
      ]);
    });

    it('no room in the database, or out of time: the run is tried again, or goes on later', async () => {
      const ids = (await quiet(QUIET_AT_ONCE + 2)).map(({ row }) => row.id);
      before.set(QUIET, async () => {
        throw new TenantBusyError();
      });
      await expect(daily()).rejects.toBeInstanceOf(TenantBusyError);
      expect(await count('assistant_turns')).toBe(ids.length);
      // The clock of the slice says at the second look that the time is over.
      let now = 0;
      const clock = () => {
        now += 1000;
        return now;
      };
      expect(await daily({ sliceMs: 1000, clock })).toEqual({ again: { afterSeconds: 1 } });
      expect(await count('assistant_turns')).toBe(2);
      expect(await daily()).toBeUndefined();
      expect([await count('assistant_turns'), (await endsOf(ids)).length]).toEqual([0, ids.length]);
    }, 60_000);

    it('ends a turn as it ends by itself: the same row, audit row and event', async () => {
      const [alone, together] = await quiet(2);
      for (const turn of [alone, together] as Held[]) {
        const used = { steps: 2, toolCalls: 3, tokens: 40, costMicroUsd: 5 };
        const more = { counters: used, cutSteps: 1, grounds: { grounds: {}, overflow: true } };
        const call = { name: 'find', input: { q: 'SECRET-MARK' }, outcome: 'read' };
        await commitTurn(ws.db, user.actor, 'calls', turn.row.id, (tx) =>
          addCalls(tx, turn.lease, [call], more),
        );
        await changeRow(
          user,
          turn.row.id,
          `permit = '{"state":"none"}', typed = '[{"from":0,"to":3}]', saves = 1,
           place = '{"typeId":"${FIRM}"}', code = 'declined'`,
        );
      }
      const [one, other] = [alone, together].map((turn) => (turn as Held).row.id) as string[];
      await leftFor(alone as Held, 900);
      expect(await forOne(String(one))).toBeUndefined();
      before.set('assistant.turns_expire', dies);
      expect(await changesOf(() => expect(daily()).rejects.toThrow('killed'))).toEqual([QUIET]);
      const seen = async (id: string) => {
        const { updated_at: _, ...row } = (await storedRow(user, id)) as Record<string, unknown>;
        const { audit, events } = await trailOf(user, id);
        const text = JSON.stringify([row, audit.at(-1), events.at(-1)]);
        return JSON.parse(text.replaceAll(id, 'the turn'));
      };
      const times = { created_at: null, expires_at: null };
      const [first, ...said] = await seen(String(one));
      const [second, ...saidToo] = await seen(String(other));
      expect({ ...second, ...times }).toEqual({ ...first, ...times });
      expect(first).toMatchObject({ state: 'stopped', code: 'left', steps: 2, saves: 1, text: '' });
      expect(saidToo).toEqual(said);
      expect(said).toMatchObject([
        { action: 'assistant.turn_end' },
        { topic: 'assistant.turn', payload: { state: 'stopped' } },
      ]);
    });

    // A deadlock, a time limit, a refused row: none of them is "busy", which the runner would repeat.
    it.each(['40P01', '57014', '23514'])(
      'an error %s in the middle of the writing takes nothing back or along, and is no error of the run',
      async (code) => {
        const ids = (await quiet(5)).map(({ row }) => row.id);
        let written = 0;
        const fails = registerPreCommitCheck(async ({ action }, tx) => {
          if (action !== QUIET) return;
          const query = tx.query.bind(tx);
          const failing: typeof tx.query = async (sql, params) => {
            if (params?.includes('assistant.turn_end')) {
              written += 1;
              if (written === 3) throw Object.assign(new Error('SECRET-MARK'), { code });
            }
            return query(sql, params);
          };
          Object.assign(tx, { query: failing });
        });
        try {
          expect(await daily()).toBeUndefined();
        } finally {
          fails();
        }
        expect([written, await count('assistant_turns'), logged]).toEqual([3, 0, []]);
        expect((await endsOf(ids)).map(({ id }) => id).sort()).toEqual([...ids].sort());
        expect((await eventsOf(ids)).sort()).toEqual([...ids].sort());
      },
    );

    it('out of time while none end together: every run gets on by one turn, and goes on', async () => {
      const ids = (await quiet(3)).map(({ row }) => row.id);
      let now = 0;
      const clock = () => {
        now += 10_000;
        return now;
      };
      const slow = registerPreCommitCheck(async ({ action }) => {
        if (action === QUIET) throw new Error('took too long');
      });
      try {
        for (const left of [2, 1]) {
          expect(await daily({ sliceMs: 1000, clock })).toEqual({ again: { afterSeconds: 1 } });
          expect(await count('assistant_turns')).toBe(left);
        }
        expect(await daily({ sliceMs: 1000, clock })).toBeUndefined();
      } finally {
        slow();
      }
      expect([await count('assistant_turns'), (await endsOf(ids)).length]).toEqual([0, 3]);
      expect(logged).toEqual([]);
    });

    it('a change stored by a call that comes back late: told when the call was first, else refused', async () => {
      // A call whose lease is over holds the lock of its turn, with a proposal nobody else can see yet.
      const [late, plain] = (await quiet(2)) as [Held, Held];
      let cleaned: Promise<unknown> | undefined;
      let hasWritten = false;
      const watch = registerPreCommitCheck(async ({ action }, tx) => {
        if (action !== 'ai.action_propose') return;
        const query = tx.query.bind(tx);
        const watched: typeof tx.query = async (sql, params) => {
          const rows = await query(sql, params);
          if (sql.includes('insert into tenant.ai_proposals') && !cleaned) {
            cleaned = daily().then(() => {
              hasWritten = true;
            });
            // Long enough for the clean-up to pass this turn over and to end the other one.
            const isEnded = async () => (await rowOf(plain.row.id))?.state !== 'working';
            await vi.waitFor(async () => expect(await isEnded()).toBe(true), { timeout: 3000 });
            expect(hasWritten).toBe(false);
          }
          return rows;
        };
        Object.assign(tx, { query: watched });
      });
      let card: string;
      try {
        card = await open(late);
      } finally {
        watch();
      }
      await cleaned;
      // Its own end waited for the call and then met a proposal it could not tell of: the next run's.
      await daily();
      await toldOnce(card);
      expect([await count('assistant_turns'), logged]).toEqual([0, []]);
      // The other call finds its turn gone.
      expect(await open(plain)).toBeUndefined();
      expect([await count('ai_proposals'), await count('ai_conversations')]).toEqual([1, 1]);
    });

    /** Resolves once a change holds the lock of a turn; `stop` ends the watch. */
    const turnLocked = () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      const stop = registerPreCommitCheck(async (_, tx) => {
        const query = tx.query.bind(tx);
        const watched: typeof tx.query = async (sql, params) => {
          const rows = await query(sql, params);
          const locks = sql.includes('tenant.assistant_turns') && sql.includes('for update');
          if (locks && rows.length > 0) resolve();
          return rows;
        };
        Object.assign(tx, { query: watched });
      });
      return { promise, resolve, stop };
    };

    it('against late calls, a cancel, a new call and the next message: one end each, no deadlock', async () => {
      const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const deps = { text: async () => STOPPED };
      const ways = new Set<string>();
      // How a turn ends when the clean-up, or the call on that turn, comes first. In every fourth round
      // one of them has a head start: the others start when it holds the lock of its turn. So each
      // comes first on a fast and on a slow machine; the other rounds are left to chance.
      const FIRST = [
        ...['5 assistant.turn_end', '0 assistant.turn_cancel'],
        ...['1 message', '2 message', '4 message'],
      ];
      for (let round = 0; round < 40; round += 1) {
        const turns = await quiet(6);
        const ids = turns.map(({ row }) => row.id);
        const [cancelled, stores, saves, taken, answers] = turns as [Held, Held, Held, Held, Held];
        const port = {
          ...{ db: ws.db, actor: user.actor, keepDays: 1, stoppedText: STOPPED },
          ...{ digest: digestOf(me), accessChanged: false },
        };
        const first = round % 4 === 0 ? FIRST[(round / 4) % FIRST.length] : undefined;
        const locked = turnLocked();
        /** Starts after so many milliseconds; with a first one: that at once, the others after its lock. */
        const go = async (ms: number, run: () => Promise<unknown>, way?: string) => {
          // One that fails before it has a lock keeps nobody waiting.
          if (first !== undefined && way === first) return run().finally(locked.resolve);
          if (first !== undefined) await locked.promise;
          await after(ms);
          return run();
        };
        const all = await Promise.allSettled([
          go(round % 4, () => daily(), '5 assistant.turn_end'),
          go((round % 3) * 10, () => daily({ batch: 3 })),
          go(
            (round % 5) * 8,
            () => cancelAndEnd(me, cancelled.row.id, deps),
            '0 assistant.turn_cancel',
          ),
          go((round % 7) * 6, () => open(stores), '1 message'),
          go((round % 6) * 6, () => saved(saves), '2 message'),
          go(0, async () =>
            expect(await takeLease(ws.db, user.actor, taken.row.id)).toEqual({ none: 'ended' }),
          ),
          go(
            (round % 8) * 5,
            () =>
              endTurn(port, answers, {
                ...{ text: 'Done.', stopped: 'done', state: 'done', model: 'stand-in' },
              }),
            '4 message',
          ),
          go((round % 9) * 5, () => endLeft(me, deps)),
        ]).finally(locked.stop);
        for (const one of all) {
          if (one.status === 'rejected') expect(one.reason).toBeInstanceOf(TurnLostError);
        }
        await dailyToEnd();
        expect([await count('assistant_turns'), logged]).toEqual([0, []]);
        // One end each: alone or together, by the cancel, or with a message.
        const ends = await asOwner<{ id: string; how: string }>(
          ws.tenantId,
          `select object_id as id, action as how from tenant.audit_log
            where tenant_id = $1 and object_id = any($2)
              and action in ('assistant.turn_end', 'assistant.turn_cancel')
           union all
           select id::text, 'message' from tenant.ai_messages
            where tenant_id = $1 and id::text = any($2)`,
          [ids],
        );
        expect(ends.map(({ id }) => id).sort()).toEqual([...ids].sort());
        const seen = ends.map(({ id, how }) => `${ids.indexOf(id)} ${how}`);
        if (first !== undefined) expect(seen).toContain(first);
        for (const way of seen) ways.add(way);
        const proposals = await asOwner<{ id: string; conversation_id: string | null }>(
          ws.tenantId,
          'select id::text as id, conversation_id from tenant.ai_proposals where tenant_id = $1',
        );
        for (const { id, conversation_id } of proposals) {
          const told = await toldOf(id);
          expect(told.map((one) => one.conversation_id)).toEqual([conversation_id]);
        }
        await asOwner(ws.tenantId, 'delete from tenant.ai_proposals where tenant_id = $1::uuid');
        await asOwner(
          ws.tenantId,
          'delete from tenant.ai_conversations where tenant_id = $1::uuid',
        );
      }
      // Each came first at least once, and the clean-up did.
      for (const way of ['0 assistant.turn_cancel', '1 message', '2 message', '4 message']) {
        expect(ways).toContain(way);
      }
      expect([...ways].filter((way) => way.endsWith('turn_end')).length).toBeGreaterThan(3);
    }, 240_000);

    it('two runs at once: each is ended once', async () => {
      const ids = (await quiet(24)).map(({ row }) => row.id);
      await Promise.all([daily({ batch: 10 }), daily({ batch: 10 }), daily()]);
      await dailyToEnd();
      expect([await count('assistant_turns'), (await endsOf(ids)).length]).toEqual([0, 24]);
      expect(logged).toEqual([]);
    }, 60_000);
  });

  it('cut off by the runner it starts no further end and deletes nothing', async () => {
    await many(2);
    const run = new AbortController();
    before.set('ai.conversation_create', async () => run.abort(new Error('time limit')));
    await expect(daily({}, { signal: run.signal })).rejects.toThrow('time limit');
    expect([await count('assistant_turns'), await count('ai_conversations')]).toEqual([2, 1]);
  });

  it('no room in the database: the run is tried again, and no turn is put off to the next day', async () => {
    const cards = await many(2);
    before.set('ai.conversation_create', async () => {
      throw new TenantBusyError();
    });
    await expect(daily()).rejects.toBeInstanceOf(TenantBusyError);
    expect([await count('assistant_turns'), await count('ai_conversations')]).toEqual([2, 0]);
    expect(logged).toEqual([]);
    expect(await daily()).toBeUndefined();
    await allTold(cards);
  });

  it('one poisoned row among 501: the other 500 go, it stays, and the job comes to its end', async () => {
    await asOwner(
      ws.tenantId,
      `insert into tenant.assistant_turns
         (tenant_id, id, user_id, state, text, access_digest, created_at, updated_at, expires_at)
       select $1::uuid, gen_random_uuid(), $2::uuid, 'working', 'SECRET-MARK', repeat('d', 64),
              now() - interval '26 hours', now() - interval '26 hours',
              now() - interval '2 hours' + n * interval '1 second'
         from generate_series(1, 500) n`,
      [user.userId],
    );
    // The oldest, so it stands first in every batch.
    const poisoned = await start();
    const card = (await saved(poisoned)).id;
    await longLeft(poisoned);
    await changeRow(user, poisoned.row.id, `expires_at = now() - interval '3 hours'`);
    const blocked = registerPreCommitCheck(async ({ action }) => {
      if (action === 'ai.conversation_create') await dies();
    });
    try {
      expect(TURNS_EXPIRE_BATCH).toBe(500);
      const runs = await dailyToEnd();
      expect(runs).toBeGreaterThanOrEqual(2);
      const left = await asOwner<{ id: string }>(
        ws.tenantId,
        'select id::text as id from tenant.assistant_turns where tenant_id = $1',
      );
      expect(left).toEqual([{ id: poisoned.row.id }]);
      // By its id and nothing of the row or of the error's text, once a run.
      expect(logged).toHaveLength(runs);
      const line = { msg: 'assistant.turn_not_ended', turnId: poisoned.row.id };
      expect(logged.map((l) => JSON.parse(l))).toEqual(
        logged.map(() => ({ ...line, error: 'Error', code: null })),
      );
      // The next day it alone is tried again, once, and never deleted untold.
      expect(await dailyToEnd()).toBe(1);
      // A whole batch of such rows does not come again at once either, and changes nothing.
      const audits = await count('audit_log');
      expect(await daily({ batch: 1 })).toBeUndefined();
      expect(await count('audit_log')).toBe(audits);
      expect(await proposalsOf(poisoned.row.id)).toMatchObject([
        { id: card, conversationId: null },
      ]);
    } finally {
      blocked();
    }
    logged = [];
    expect(await daily()).toBeUndefined();
    await toldOnce(card);
    expect(await count('assistant_turns')).toBe(0);
  }, 120_000);
});

// ---------- against the user's own calls ----------

it('against an end, a cancel and the next message, 200 times: one end, no deadlock', async () => {
  const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const deps = { text: async () => STOPPED };
  const states = new Set<string>();
  for (let round = 0; round < 200; round += 1) {
    const pastDay = round % 2 === 1;
    const conversationId = round % 4 < 2 ? null : await conversation();
    const turn = await start({ conversationId, counting: true });
    const { id } = turn.row;
    const card = await proposalOf(user, id, round % 3 === 0 ? 'proposed' : 'confirmed');
    await leftFor(turn, 900);
    if (pastDay) await dayOver(turn);
    const end = async () => {
      const taken = await takeLease(ws.db, user.actor, id);
      if (!('lease' in taken)) return;
      const port = {
        db: ws.db,
        actor: user.actor,
        keepDays: 1,
        stoppedText: STOPPED,
        digest: digestOf(me),
        accessChanged: false,
      };
      await endTurn(port, taken, {
        text: 'Done.',
        stopped: 'done',
        state: 'done',
        model: 'stand-in',
      });
    };
    // The job in every tenth round, and the end in another, has a head start: so each of them comes
    // first also on a busy machine.
    const head = (first: number) => ([0, 2].includes(round % 10) && round % 10 !== first ? 150 : 0);
    const all = await Promise.allSettled([
      after(head(0) + (round % 5)).then(() => (pastDay ? daily() : forOne(id))),
      after(head(-1) + (round % 5) * 12).then(() => cancelAndEnd(me, id, deps)),
      after(head(2) + (round % 3) * 15).then(() => (pastDay ? endLeft(me, deps) : end())),
    ]);
    for (const one of all) {
      // No deadlock, and no word of a key that is taken.
      if (one.status === 'rejected') expect(one.reason).toBeInstanceOf(TurnLostError);
    }
    expect(logged).toEqual([]);
    const told = await toldOf(card);
    expect(told).toHaveLength(1);
    expect(await proposalsOf(id)).toMatchObject([{ conversationId: told[0]?.conversation_id }]);
    const row = await rowOf(id);
    if (row) expect(row).toMatchObject(EMPTY);
    states.add(row?.state ?? 'gone');
    await asOwner(ws.tenantId, 'delete from tenant.assistant_turns where tenant_id = $1::uuid');
  }
  // Each of them came first at least once.
  expect([...states].sort()).toEqual(['cancelled', 'done', 'gone', 'stopped']);
}, 240_000);
