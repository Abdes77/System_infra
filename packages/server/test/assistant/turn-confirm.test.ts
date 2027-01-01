// Confirming a proposal of a turn, once (TAS1S06a): two presses, a call killed at every point, a
// cancel, a lease that is lost, a workspace put back in between, an order to keep, and who may decide
// while the turn has no answer yet. Workspace, turns, record store and runs are real. What happens
// "in between" runs in a check that `commitChange` makes before it writes.
import type { ConfigObject } from '@erp/config';
import { registerPreCommitCheck, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import type { ValuesPatch } from '@erp/records';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type ConfirmedBy,
  dismissProposal,
  type ProposalAction,
  ProposalRefusal,
} from '../../src/ai/actions.ts';
import { digestOf } from '../../src/ai/conversations.ts';
import { type ProposalRow, readProposals } from '../../src/ai/proposals.ts';
import { showParts } from '../../src/ai/shown.ts';
import { type Begin, storeInTurn } from '../../src/assistant/turns/proposals.ts';
import {
  addCalls,
  cancelTurn,
  type Lease,
  type NewTurn,
  readTurn,
  TurnLostError,
} from '../../src/assistant/turns/store.ts';
import type { ToolRun } from '../../src/assistant/turns/tools.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { testApp } from '../../src/testing.ts';
import { contextOf } from '../ai/actions-support.ts';
import { grant } from '../ai/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import {
  asOwner,
  changeRow,
  pressConfirm as confirmProposal,
  endedOf,
  hashSeen,
  leasedTurn,
  type TurnUser,
  toolRun,
} from './turns-support.ts';

// The switch of staff is one row for the whole platform, and another file sets it while this one runs.
vi.mock('../../src/assistant/mode.ts', () => ({ assistantMode: async () => 'on' }));

// ---------- the workspace ----------

const [FIRM, DEAL, SEEN] = [newId(), newId(), newId()];
const [FIRM_NAME, FIRM_NOTE, DEAL_NAME, DEAL_FIRM, SEEN_NAME] = [
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
];
const [ROLE, READER, HIDER, BUTTON, STEP] = [newId(), newId(), newId(), newId(), newId()];

const object = (kind: string, id: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const type = (id: string, key: string, labelFieldId: string) =>
  object('record_type', id, key, {
    name: { en: key },
    pluralName: { en: key },
    storage: 'json',
    labelFieldId,
  });
const field = (typeId: string, id: string, key: string, more: object = {}) =>
  object('field', id, key, { typeId, type: 'text', name: { en: key }, order: 10, ...more });
const ALL = { allow: true };
const WRITES = { read: ALL, create: ALL, update: ALL, delete: ALL };
/** Every record but the one with this name. */
const NOT_GONE = {
  allow: true,
  when: { v: 1, root: { op: 'ne', left: { field: SEEN_NAME }, right: { value: 'Gone' } } },
};
const OBJECTS: ConfigObject[] = [
  type(FIRM, 'x_firm', FIRM_NAME),
  field(FIRM, FIRM_NAME, 'x_firm_name'),
  field(FIRM, FIRM_NOTE, 'x_firm_note'),
  type(DEAL, 'x_deal', DEAL_NAME),
  field(DEAL, DEAL_NAME, 'x_deal_name'),
  field(DEAL, DEAL_FIRM, 'x_deal_firm', { type: 'reference', targetTypeId: FIRM }),
  type(SEEN, 'x_seen', SEEN_NAME),
  field(SEEN, SEEN_NAME, 'x_seen_name'),
  object('role', ROLE, 'x_seller', {
    name: { en: 'Seller' },
    grants: {},
    rules: { [FIRM]: WRITES, [DEAL]: WRITES, [SEEN]: { read: NOT_GONE } },
  }),
  object('role', READER, 'x_reader', {
    name: { en: 'Reader' },
    grants: {},
    rules: { [FIRM]: { read: ALL }, [DEAL]: { read: ALL } },
  }),
  object('role', HIDER, 'x_hider', {
    name: { en: 'Hider' },
    grants: {},
    rules: { [SEEN]: WRITES },
  }),
  object('workflow', BUTTON, 'x_wf_tidy', {
    name: { en: 'Tidy up' },
    enabled: true,
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    start: STEP,
    steps: [{ id: STEP, type: 'condition', when: { formula: '1 = 1' } }],
  }),
];

const FEATURES = ['assistant.core', 'ai.chat', 'ai.history', 'ai.actions', 'workflows.core'];
const seeder = { userId: null, staffId: null, requestId: 'test.turn-confirm' };
let ws: Workspace;
let user: TurnUser;
/** The member whose turns these are, and a colleague with the same rights. */
let me: TenantContext;
let colleague: TenantContext;

/** A context of now, with the tenant's state as a request has it: the start of a workflow reads it. */
const now = async (
  member: Member = ws.members.sales,
  more: Partial<Record<keyof TenantContext, unknown>> = {},
) =>
  contextOf(ws, member, FEATURES, {
    runtime: await runtimeReader().get(ws.tenantId),
    ...more,
  });
const userOf = ({ userId }: Member): TurnUser => ({
  tenantId: ws.tenantId,
  db: ws.db,
  userId,
  actor: { userId, staffId: null, requestId: 'test.turn-confirm' },
});
const giveRole = (role: string) => setUserRoles(ws.db, seeder, ws.members.sales.userId, [role]);

/** What happens before the next write of an action, once each. */
const before = new Map<string, () => Promise<unknown>>();
const unregister = registerPreCommitCheck(async ({ action }) => {
  const run = before.get(action);
  before.delete(action);
  await run?.();
});
/** The call dies there; what it wrote before stays. */
const dies = async () => {
  throw new Error('killed');
};

beforeAll(async () => {
  ws = await crmWorkspace('standard', OBJECTS);
  await grant(ws.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
  await giveRole(ROLE);
  await setUserRoles(ws.db, seeder, ws.members.admin.userId, [ROLE]);
  user = userOf(ws.members.sales);
  me = await now();
  colleague = await now(ws.members.admin);
}, 120_000);
afterAll(unregister);
afterEach(() => {
  const left = [...before.keys()];
  before.clear();
  expect(left).toEqual([]);
});

// ---------- turns and proposals ----------

const newFirm = (name = 'Acme'): ProposalAction & { recordId: string } => ({
  kind: 'create',
  typeId: FIRM,
  recordId: newId(),
  values: { [FIRM_NAME]: name },
});
const newDeal = (firmId: string): ProposalAction & { recordId: string } => ({
  kind: 'create',
  typeId: DEAL,
  recordId: newId(),
  values: { [DEAL_NAME]: 'A deal', [DEAL_FIRM]: firmId },
});
const saveFirm = (id: string, expectedVersion: number, values: Record<string, unknown>) =>
  colleague.store.update(FIRM, id, { expectedVersion, values: values as ValuesPatch });
const storedFirm = async (name = 'Stored') =>
  colleague.store.create(FIRM, { values: { [FIRM_NAME]: name } });
const start: ProposalAction = { kind: 'workflow', workflowId: BUTTON };

const KINDS = ['create', 'update', 'workflow'] as const;
/** A change of each kind that can be saved. */
async function actionOf(kind: (typeof KINDS)[number]): Promise<ProposalAction> {
  if (kind === 'create') return newFirm();
  if (kind === 'workflow') return start;
  const { id, version } = await storedFirm();
  const values = { [FIRM_NAME]: 'Renamed' };
  return { kind, typeId: FIRM, recordId: id, expectedVersion: version, values };
}

/** A new turn with its lease. */
async function turn(over: Partial<NewTurn> = {}) {
  // No earlier turn takes a place of the user; a lease that is over is still its holder's.
  await asOwner(
    ws.tenantId,
    `update tenant.assistant_turns set updated_at = now() - interval '1 hour',
       lease_until = case when lease_id is not null then now() - interval '1 second' end
      where tenant_id = $1`,
  );
  return toolRun(await leasedTurn(user, { accessDigest: digestOf(me), ...over }));
}
const turnIdOf = (run: ToolRun) => run.held.lease.turnId;

/** Stores a proposal in the turn; with `begin` it is `running` at once. */
async function propose(
  run: ToolRun,
  action: ProposalAction,
  { dependsOn = [], begin }: { dependsOn?: ProposalRow[]; begin?: Begin } = {},
): Promise<ProposalRow> {
  const draft = { id: newId(), commandId: newId(), action };
  const { row } = await storeInTurn(me, run, { name: 'propose', input: {} }, draft, {
    dependsOn: dependsOn.map(({ id }) => id),
    ...(begin ? { begin } : {}),
  });
  return row;
}
// Begun by a call that holds the turn. What the switch begins needs a permit: `turn-autosave.test.ts`.
const BEGUN = { decidedBy: 'words', also: async () => {} } as unknown as Begin;

/** The turn has its answer now and nobody works on it. */
async function end(run: ToolRun, overflow = false) {
  const ended = await endedOf(me, user, turnIdOf(run), overflow);
  await changeRow(user, turnIdOf(run), `state = 'done', lease_id = null, lease_until = null`);
  return ended;
}
/** A proposal of a turn that has ended. */
async function proposed(action: ProposalAction): Promise<ProposalRow> {
  const run = await turn();
  const row = await propose(run, action);
  await end(run);
  return row;
}

const rowOf = async ({ id }: ProposalRow) =>
  (await readProposals(ws.db, user.userId, [id])).get(id) as ProposalRow;
const setRow = (row: ProposalRow, sets: string) =>
  asOwner(ws.tenantId, `update tenant.ai_proposals set ${sets} where tenant_id = $1 and id = $2`, [
    row.id,
  ]);
const HOUR_OVER = `expires_at = now() - interval '1 second'`;
const stateOf = async (row: ProposalRow) => (await rowOf(row)).state;
const shown = async (row: ProposalRow, ctx = me) =>
  (await showParts(ctx, [[{ kind: 'proposal', proposalId: row.id }]]))[0]?.[0] as Record<
    string,
    unknown
  >;

/** How many records or runs the command of the proposal made. */
async function savesOf({ commandId }: ProposalRow): Promise<number> {
  const [found] = await asOwner<{ n: number }>(
    ws.tenantId,
    `select ((select count(*) from tenant.record_versions
               where tenant_id = $1::uuid and command_id = $2::uuid)
           + (select count(*) from tenant.workflow_runs
               where tenant_id = $1::uuid and trigger_key like '%' || $2::text || '%'))::int as n`,
    [commandId],
  );
  return found?.n ?? -1;
}
const auditOf = (row: ProposalRow) =>
  asOwner<{ action: string; detail: Record<string, unknown> }>(
    ws.tenantId,
    `select action, detail from tenant.audit_log
      where tenant_id = $1 and object_id = $2 order by at, id`,
    [row.id],
  );
/** The writes of a proposal after it was made. */
const writesOf = async (row: ProposalRow) =>
  (await auditOf(row)).map(({ action }) => action).filter((a) => a !== 'ai.action_propose');
const [START, CONFIRM, FAIL] = ['ai.action_start', 'ai.action_confirm', 'ai.action_fail'];

const failure = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  if (error instanceof ProposalRefusal) return error.code;
  if (error instanceof TurnLostError) return `lost: ${error.why}`;
  throw error ?? new Error('nothing was refused');
};
/** Nothing of the proposal was begun or saved. */
async function untouched(row: ProposalRow) {
  expect(await rowOf(row)).toMatchObject({ state: 'proposed', decided: false, decidedBy: null });
  expect([await savesOf(row), await writesOf(row)]).toEqual([0, []]);
}

const answerOf = async (row: ProposalRow) => {
  const { result } = await rowOf(row);
  return { ...(row.typeId === null ? {} : { typeId: row.typeId }), ...result };
};

// ---------- once ----------

describe('two confirms at once', () => {
  it.each(KINDS)('%s: one save, one audit row, one answer, ten times over', async (kind) => {
    const again = await now();
    for (let round = 0; round < 10; round += 1) {
      const row = await proposed(await actionOf(kind));
      const answers = await Promise.all([
        confirmProposal(me, row.id),
        confirmProposal(again, row.id),
      ]);
      expect(answers[0]).toEqual(answers[1]);
      expect(answers[0]).toEqual(await answerOf(row));
      expect(await savesOf(row)).toBe(1);
      expect(await writesOf(row)).toEqual([START, CONFIRM]);
      expect(await rowOf(row)).toMatchObject({ state: 'confirmed', decidedBy: 'user' });
      // A third press later.
      expect(await confirmProposal(me, row.id)).toEqual(answers[0]);
      expect(await writesOf(row)).toEqual([START, CONFIRM]);
    }
  });

  it('the audit rows name the turn and who decided, and hold no value', async () => {
    const run = await turn();
    const row = await propose(run, newFirm('SECRET-NAME'));
    const { conversationId } = await end(run);
    await confirmProposal(me, row.id);
    const ids = {
      conversationId,
      turnId: turnIdOf(run),
      proposalId: row.id,
      commandId: row.commandId,
      kind: 'create',
      decidedBy: 'user',
    };
    const audit = (await auditOf(row)).slice(1);
    expect(audit).toEqual([
      { action: START, detail: ids },
      { action: CONFIRM, detail: { ...ids, typeId: FIRM, recordId: row.recordId, version: 1 } },
    ]);
    const events = await asOwner(
      ws.tenantId,
      `select topic, payload from tenant.outbox
        where tenant_id = $1::uuid and payload->>'proposalId' = $2::text`,
      [row.id],
    );
    expect(events).toHaveLength(3);
    expect(JSON.stringify([await auditOf(row), events])).not.toContain('SECRET-NAME');
  });

  it('a confirm against a dismiss: one wins', async () => {
    for (let round = 0; round < 6; round += 1) {
      const row = await proposed(newFirm());
      const both = [() => confirmProposal(me, row.id), () => dismissProposal(me, row.id)];
      if (round % 2 === 1) both.reverse();
      const ended = await Promise.allSettled(both.map((run) => run()));
      const lost = ended.flatMap((e) => (e.status === 'rejected' ? [e.reason.code] : []));
      expect(lost).toEqual(['not_open']);
      expect(await savesOf(row)).toBe((await stateOf(row)) === 'confirmed' ? 1 : 0);
    }
  });
});

// ---------- killed ----------

describe('a call that was killed', () => {
  const SAVES = {
    create: 'record.create',
    update: 'record.update',
    workflow: 'workflow.run.start',
  } as const;

  it.each(KINDS)('%s: at begin, the next confirm saves it', async (kind) => {
    const row = await proposed(await actionOf(kind));
    before.set(SAVES[kind], dies);
    await expect(confirmProposal(me, row.id)).rejects.toThrow('killed');
    expect(await rowOf(row)).toMatchObject({ state: 'running', decided: true, decidedBy: 'user' });
    expect(await savesOf(row)).toBe(0);
    expect(await shown(row)).toMatchObject({ state: 'running' });
    expect(await failure(dismissProposal(me, row.id))).toBe('not_open');
    const answer = await confirmProposal(me, row.id);
    expect(answer).toEqual(await answerOf(row));
    expect([await stateOf(row), await savesOf(row)]).toEqual(['confirmed', 1]);
    expect(await writesOf(row)).toEqual([START, CONFIRM]);
  });

  it.each(KINDS)('%s: before the mark, it is shown and answered as saved', async (kind) => {
    const row = await proposed(await actionOf(kind));
    before.set(CONFIRM as string, dies);
    await expect(confirmProposal(me, row.id)).rejects.toThrow('killed');
    expect([await stateOf(row), await savesOf(row)]).toEqual(['running', 1]);
    expect(await shown(row)).toMatchObject({ state: 'confirmed' });
    expect(await stateOf(row)).toBe('running');
    const answer = await confirmProposal(me, row.id);
    expect(answer).toEqual(await answerOf(row));
    expect([await stateOf(row), await savesOf(row)]).toEqual(['confirmed', 1]);
    expect(await writesOf(row)).toEqual([START, CONFIRM]);
  });

  it.each(KINDS)('%s: begun by the old code, before and after the save', async (kind) => {
    for (const saved of [false, true]) {
      const row = await proposed(await actionOf(kind));
      if (saved) {
        before.set(CONFIRM as string, dies);
        await expect(confirmProposal(me, row.id)).rejects.toThrow('killed');
      }
      // Its hour is over: it was pressed in time.
      await setRow(
        row,
        `state = 'proposed', decided_by = null, decided_at = coalesce(decided_at, now()), ${HOUR_OVER}`,
      );
      // A dismiss would mark the saved one.
      if (!saved) expect(await failure(dismissProposal(me, row.id))).toBe('not_open');
      expect(await shown(row)).toMatchObject(
        saved ? { state: 'confirmed' } : { state: 'proposed', begun: true },
      );
      expect(await confirmProposal(me, row.id)).toEqual(await answerOf(row));
      expect([await stateOf(row), await savesOf(row)]).toEqual(['confirmed', 1]);
      expect((await auditOf(row)).at(-1)).toMatchObject({
        action: CONFIRM,
        detail: { decidedBy: 'user' },
      });
    }
  });

  it.each(KINDS)('%s: an error after the save never says `failed`', async (kind) => {
    const row = await proposed(await actionOf(kind));
    before.set(CONFIRM as string, async () => {
      throw new TenantBusyError();
    });
    await expect(confirmProposal(me, row.id)).rejects.toBeInstanceOf(TenantBusyError);
    expect(await stateOf(row)).toBe('running');
    expect(await confirmProposal(me, row.id)).toEqual(await answerOf(row));
    expect(await writesOf(row)).toEqual([START, CONFIRM]);
  });

  it('an internal error of the store after its commit, and a refusal after it', async () => {
    for (const [error, code] of [
      [new Error('internal'), 'running'],
      [new ProposalRefusal('forbidden', undefined, 'action'), 'confirmed'],
    ] as const) {
      const row = await proposed(newFirm());
      const create: typeof me.store.create = async (...args) => {
        await me.store.create(...args);
        throw error;
      };
      const ended = await confirmProposal(
        { ...me, store: { ...me.store, create } } as TenantContext,
        row.id,
      ).then(
        () => 'answered',
        (e: unknown) => e,
      );
      expect(ended).toBe(code === 'running' ? error : 'answered');
      expect(await stateOf(row)).toBe(code);
      expect(await confirmProposal(me, row.id)).toEqual(await answerOf(row));
      expect(await writesOf(row)).toEqual([START, CONFIRM]);
    }
  });
});

describe('the role taken away in between', () => {
  /** Confirms with the rights of a role that may only read. */
  async function withLess(row: ProposalRow) {
    await giveRole(READER);
    try {
      return await confirmProposal(await now(), row.id);
    } finally {
      await giveRole(ROLE);
    }
  }

  it.each(KINDS)('%s: saved and killed: `confirmed`, and nothing is named', async (kind) => {
    const row = await proposed(await actionOf(kind));
    before.set(CONFIRM as string, dies);
    await expect(confirmProposal(me, row.id)).rejects.toThrow('killed');
    expect(await withLess(row)).toEqual({});
    expect(await stateOf(row)).toBe('confirmed');
    expect(await writesOf(row)).toEqual([START, CONFIRM]);
  });

  it('begun and not saved: `failed`, for good', async () => {
    const row = await proposed(newFirm());
    before.set('record.create', dies);
    await expect(confirmProposal(me, row.id)).rejects.toThrow('killed');
    expect(await failure(withLess(row))).toBe('conversation_closed');
    expect(await rowOf(row)).toMatchObject({
      state: 'failed',
      result: { code: 'conversation_closed' },
    });
    expect(await savesOf(row)).toBe(0);
    expect(await writesOf(row)).toEqual([START, FAIL]);
  });

  it('a first run that a late one overtakes: marked `failed`, then `confirmed`', async () => {
    const row = await proposed(newFirm());
    const forbidden = new ProposalRefusal('forbidden', undefined, 'action');
    const late: typeof me.store.create = async (...args) => {
      // Another call finds it running, may not write, and says so.
      const refused = { ...me, store: { ...me.store, create: () => Promise.reject(forbidden) } };
      expect(await failure(confirmProposal(refused as TenantContext, row.id))).toBe('forbidden');
      expect(await stateOf(row)).toBe('failed');
      return me.store.create(...args);
    };
    const answer = await confirmProposal(
      { ...me, store: { ...me.store, create: late } } as TenantContext,
      row.id,
    );
    expect(answer).toMatchObject({ recordId: row.recordId, version: 1 });
    expect(await stateOf(row)).toBe('confirmed');
    expect(await confirmProposal(me, row.id)).toEqual(answer);
  });
});

// ---------- inside a turn ----------

describe('a proposal of a working turn', () => {
  const inTurn = (run: ToolRun, more: Partial<ConfirmedBy> = {}): ConfirmedBy => ({
    decidedBy: 'words',
    lease: run.held.lease,
    ...more,
  });

  it('is confirmed by the call that holds the turn', async () => {
    const run = await turn();
    const row = await propose(run, newFirm());
    const answer = await confirmProposal(me, row.id, inTurn(run));
    expect(answer).toEqual({ typeId: FIRM, recordId: row.recordId, version: 1 });
    expect(await rowOf(row)).toMatchObject({ state: 'confirmed', decidedBy: 'words' });
    expect((await auditOf(row)).at(-1)?.detail).toMatchObject({
      conversationId: null,
      turnId: turnIdOf(run),
      decidedBy: 'words',
    });
  });

  it.each([
    ['a cancel', 'cancelled', (id: string) => cancelTurn(ws.db, user.actor, id)],
    [
      'a lease another call took',
      'lease',
      (id: string) => changeRow(user, id, 'lease_id = gen_random_uuid()'),
    ],
    [
      'an end',
      'ended',
      (id: string) => changeRow(user, id, `state = 'stopped', lease_id = null, lease_until = null`),
    ],
  ])('%s between the look and `running`: nothing starts', async (_name, why, happens) => {
    for (const kind of KINDS) {
      const run = await turn();
      const row = await propose(run, await actionOf(kind));
      before.set(START as string, () => happens(turnIdOf(run)));
      expect(await failure(confirmProposal(me, row.id, inTurn(run)))).toBe(`lost: ${why}`);
      await untouched(row);
    }
  });

  it('a confirm and a cancel at the same moment: saved and `confirmed`, or neither', async () => {
    for (let round = 0; round < 6; round += 1) {
      const run = await turn();
      const row = await propose(run, newFirm());
      const both = [
        () => confirmProposal(me, row.id, inTurn(run)),
        () => cancelTurn(ws.db, user.actor, turnIdOf(run)),
      ];
      if (round % 2 === 1) both.reverse();
      await Promise.allSettled(both.map((one) => one()));
      const saves = await savesOf(row);
      expect([saves, await stateOf(row)]).toEqual([saves, saves === 1 ? 'confirmed' : 'proposed']);
    }
  });

  it('begun before the cancel: it is finished', async () => {
    const run = await turn();
    const row = await propose(run, newFirm(), { begin: BEGUN });
    await cancelTurn(ws.db, user.actor, turnIdOf(run));
    const answer = await confirmProposal(me, row.id, inTurn(run, { begun: 'now' }));
    expect(answer).toMatchObject({ recordId: row.recordId, version: 1 });
    expect(await writesOf(row)).toEqual([CONFIRM]);
  });

  it('stored as `running`: its first run and the repeat of the next call save once', async () => {
    for (const kind of KINDS) {
      const run = await turn();
      const row = await propose(run, await actionOf(kind), { begin: BEGUN });
      let asked = 0;
      const also = async () => {
        asked += 1;
      };
      before.set(CONFIRM as string, dies);
      const first = confirmProposal(me, row.id, inTurn(run, { begun: 'now', also }));
      await expect(first).rejects.toThrow('killed');
      const answer = await confirmProposal(me, row.id, inTurn(run, { begun: 'before', also }));
      expect(answer).toEqual(await answerOf(row));
      expect([await savesOf(row), asked]).toEqual([1, 0]);
      expect(await writesOf(row)).toEqual([CONFIRM]);
      expect(await rowOf(row)).toMatchObject({ state: 'confirmed', decidedBy: 'words' });
    }
  });

  it('the assistant switched off for the workspace: a card is refused and stays', async () => {
    const features = FEATURES.filter((key) => key !== 'assistant.core');
    // The request began with the features of a cache that was filled just before.
    const without = await now(ws.members.sales, {
      runtimeNow: async (o) => (o?.fresh ? { ...me.runtime, features } : me.runtime),
    });
    for (const kind of KINDS) {
      const run = await turn();
      const open = await propose(run, await actionOf(kind));
      const by = inTurn(run, { begun: 'before' });
      expect(await failure(confirmProposal(without, open.id, by))).toBe('feature_off');
      await untouched(open);
    }
  });

  it('begun, and a feature gone: `confirmed` when it was saved, otherwise `failed`', async () => {
    const features = FEATURES.filter((key) => key !== 'ai.actions');
    const without = await now(ws.members.sales, { features });
    for (const kind of KINDS) {
      const run = await turn();
      const [saved, lost] = [
        await propose(run, await actionOf(kind), { begin: BEGUN }),
        // Another change of the kind, or the turn would answer the first.
        await propose(run, newFirm('Lost'), { begin: BEGUN }),
      ];
      before.set(CONFIRM as string, dies);
      await expect(confirmProposal(me, saved.id, inTurn(run, { begun: 'now' }))).rejects.toThrow(
        'killed',
      );
      // Its first run and a press are refused before anything is read, and mark nothing.
      expect(await failure(confirmProposal(without, lost.id, inTurn(run, { begun: 'now' })))).toBe(
        'feature_off',
      );
      expect(await failure(confirmProposal(without, saved.id))).toBe('feature_off');
      expect([await stateOf(saved), await stateOf(lost)]).toEqual(['running', 'running']);
      const again = inTurn(run, { begun: 'before' });
      await confirmProposal(without, saved.id, again);
      expect([await stateOf(saved), await savesOf(saved)]).toEqual(['confirmed', 1]);
      expect(await failure(confirmProposal(without, lost.id, again))).toBe('feature_off');
      expect(await rowOf(lost)).toMatchObject({ state: 'failed', result: { code: 'feature_off' } });
      expect(await savesOf(lost)).toBe(0);
    }
    // One that is open after all stays open.
    const run = await turn();
    const open = await propose(run, newFirm());
    const by = inTurn(run, { begun: 'before' });
    expect(await failure(confirmProposal(without, open.id, by))).toBe('feature_off');
    await untouched(open);
  });

  it('a call that came to finish it starts nothing when it is open', async () => {
    const run = await turn();
    const row = await propose(run, newFirm());
    for (const begun of ['now', 'before'] as const) {
      expect(await failure(confirmProposal(me, row.id, inTurn(run, { begun })))).toBe('not_open');
    }
    await untouched(row);
  });

  it('is refused without the lease of its own turn, and nothing is closed', async () => {
    const run = await turn();
    const other = await turn();
    const open = await propose(run, newFirm());
    const begun = await propose(run, newFirm('Begun'), { begin: BEGUN });
    for (const { id } of [open, begun]) {
      expect(await failure(confirmProposal(me, id))).toBe('not_open');
      expect(await failure(dismissProposal(me, id))).toBe('not_open');
      expect(await failure(confirmProposal(me, id, inTurn(other)))).toBe('not_open');
      // A lease in a colleague's hand opens nothing either.
      expect(await failure(confirmProposal(colleague, id, inTurn(run)))).toBe('not_found');
    }
    await untouched(open);
    expect([await stateOf(begun), await savesOf(begun)]).toEqual(['running', 0]);
  });

  it('by the access and the grounds of the turn', async () => {
    // A record of a type the member reads, but not this one.
    await setUserRoles(ws.db, seeder, ws.mover.userId, [HIDER]);
    const hider = await now(ws.mover);
    const { id: gone } = await hider.store.create(SEEN, { values: { [SEEN_NAME]: 'Gone' } });
    const otherRights = await turn({ accessDigest: 'e'.repeat(64) });
    const outOfReach = await turn();
    const overflowed = await turn();
    const of = {
      conversation_closed: await propose(otherRights, newFirm()),
      answer_withheld: await propose(outOfReach, newFirm()),
    };
    await changeRow(user, turnIdOf(outOfReach), `grounds = '{"${SEEN}": ["${gone}"]}'::jsonb`);
    expect(await failure(confirmProposal(me, of.conversation_closed.id, inTurn(otherRights)))).toBe(
      'conversation_closed',
    );
    expect(await failure(confirmProposal(me, of.answer_withheld.id, inTurn(outOfReach)))).toBe(
      'answer_withheld',
    );
    for (const row of Object.values(of)) await untouched(row);
    // Begun already: not saved with other rights than the turn had, and a repeat ends it.
    const begun = await propose(otherRights, newFirm('Begun'), { begin: BEGUN });
    for (const [first, state] of [
      ['now', 'running'],
      ['before', 'failed'],
    ] as const) {
      const by = inTurn(otherRights, { begun: first });
      expect(await failure(confirmProposal(me, begun.id, by))).toBe('conversation_closed');
      expect([await stateOf(begun), await savesOf(begun)]).toEqual([state, 0]);
    }
    // What cannot be checked: only a proposal without values goes.
    const [withValues, workflow] = [
      await propose(overflowed, newFirm()),
      await propose(overflowed, start),
    ];
    await changeRow(user, turnIdOf(overflowed), 'grounds_overflow = true');
    expect(await failure(confirmProposal(me, withValues.id, inTurn(overflowed)))).toBe(
      'answer_withheld',
    );
    await untouched(withValues);
    expect(await confirmProposal(me, workflow.id, inTurn(overflowed))).toMatchObject({
      runId: expect.any(String),
    });
  });
});

// ---------- a new turn ----------

describe('a new turn confirms a proposal of an ended one', () => {
  const yes = (proposalId: string) => ({ name: 'yes', input: { proposalId }, outcome: 'yes' });
  /** What a "yes" gives: its own turn, and its entry in the transaction that begins. */
  const words = (lease: Lease, proposalId: string): ConfirmedBy => ({
    decidedBy: 'words',
    lease,
    also: async (tx) => {
      await addCalls(tx, lease, [yes(proposalId)], {});
    },
  });
  const entriesOf = async (run: ToolRun) =>
    (await readTurn(ws.db, user.userId, turnIdOf(run)))?.calls.map(({ outcome }) => outcome);

  it('with its entry, and the audit row says so', async () => {
    const row = await proposed(newFirm());
    const run = await turn();
    let state: string | undefined;
    before.set('record.create', async () => {
      state = await stateOf(row);
    });
    const answer = await confirmProposal(me, row.id, words(run.held.lease, row.id));
    expect(answer).toMatchObject({ recordId: row.recordId, version: 1 });
    expect(state).toBe('running');
    expect(await entriesOf(run)).toEqual(['yes']);
    expect((await auditOf(row)).at(-1)?.detail).toMatchObject({
      turnId: row.turnId,
      decidedBy: 'words',
    });
    // Sent again: the same answer, no second entry.
    expect(await confirmProposal(me, row.id, words(run.held.lease, row.id))).toEqual(answer);
    expect(await entriesOf(run)).toEqual(['yes']);
  });

  it('entry and `running` together or not at all', async () => {
    const row = await proposed(newFirm());
    const run = await turn();
    const { lease } = run.held;
    const fault = new Error('fault');
    const by: ConfirmedBy = {
      ...words(lease, row.id),
      also: async (tx) => {
        await addCalls(tx, lease, [yes(row.id)], {});
        throw fault;
      },
    };
    await expect(confirmProposal(me, row.id, by)).rejects.toBe(fault);
    expect(await entriesOf(run)).toEqual([]);
    await untouched(row);
  });

  it("with another call's lease, a cancelled turn or a colleague's: nothing", async () => {
    const row = await proposed(newFirm());
    const [run, cancelled] = [await turn(), await turn()];
    await cancelTurn(ws.db, user.actor, turnIdOf(cancelled));
    const theirs = await leasedTurn(userOf(ws.members.admin), { accessDigest: digestOf(me) });
    for (const [lease, why] of [
      [{ ...run.held.lease, leaseId: newId() }, 'lost: lease'],
      [cancelled.held.lease, 'lost: cancelled'],
      [theirs.lease, 'lost: ended'],
    ] as const) {
      expect(await failure(confirmProposal(me, row.id, words(lease, row.id)))).toBe(why);
    }
    expect(await entriesOf(run)).toEqual([]);
    await untouched(row);
    // Of a turn begun with other rights nothing starts either.
    const other = await turn({ accessDigest: 'e'.repeat(64) });
    const by = words(other.held.lease, row.id);
    expect(await failure(confirmProposal(me, row.id, by))).toBe('conversation_closed');
    await untouched(row);
  });
});

// ---------- a restore in between ----------

describe('a workspace put back in between', () => {
  const versionsBut = 'tenant_id = $1::uuid and record_id = $2::uuid and version > 1';

  /** A firm at version 3, a proposal on it, and the firm as it was at version 1. */
  async function putBack(values: Record<string, unknown>) {
    const { records } = await recordTablesOf(ws.db);
    const { id } = await storedFirm('First');
    const at = 'tenant_id = $1::uuid and id = $2::uuid';
    const [old] = await asOwner<{ data: unknown; updated_at: string }>(
      ws.tenantId,
      `select data, updated_at::text as updated_at from ${records} where ${at}`,
      [id],
    );
    await saveFirm(id, 1, { [FIRM_NOTE]: 'Seen' });
    await saveFirm(id, 2, { [FIRM_NAME]: 'Third' });
    const recordId = id;
    const row = await proposed({
      kind: 'update',
      typeId: FIRM,
      recordId,
      expectedVersion: 3,
      values: values as ValuesPatch,
    });
    await asOwner(
      ws.tenantId,
      `update ${records} set version = 1, data = $3::text::jsonb, updated_at = $4::timestamptz
        where ${at}`,
      [id, typeof old?.data === 'string' ? old.data : JSON.stringify(old?.data), old?.updated_at],
    );
    await asOwner(ws.tenantId, `delete from tenant.record_versions where ${versionsBut}`, [id]);
    expect(await colleague.store.get(FIRM, id)).toMatchObject({
      version: 1,
      values: { [FIRM_NAME]: 'First' },
    });
    return { id, row };
  }

  it('the same version number with other content: refused, nothing saved', async () => {
    const { id, row } = await putBack({ [FIRM_NAME]: 'Mine' });
    await saveFirm(id, 1, { [FIRM_NOTE]: 'Other' });
    const current = await saveFirm(id, 2, { [FIRM_NAME]: 'Theirs' });
    expect(current.version).toBe(3);
    expect(await failure(confirmProposal(me, row.id))).toBe('conflict');
    expect(await colleague.store.get(FIRM, id)).toEqual(current);
    expect(await rowOf(row)).toMatchObject({ state: 'failed', result: { code: 'conflict' } });
    expect(await savesOf(row)).toBe(0);
  });

  it('and one save further, where the store would merge', async () => {
    const { id, row } = await putBack({ [FIRM_NAME]: 'Mine' });
    await saveFirm(id, 1, { [FIRM_NOTE]: 'Other' });
    await saveFirm(id, 2, { [FIRM_NAME]: 'Theirs' });
    const current = await saveFirm(id, 3, { [FIRM_NOTE]: 'Later' });
    expect(await failure(confirmProposal(me, row.id))).toBe('conflict');
    expect(await colleague.store.get(FIRM, id)).toEqual(current);
  });

  it('an older version than the expected one: refused by the store', async () => {
    const { id, row } = await putBack({ [FIRM_NAME]: 'Mine' });
    expect(await failure(confirmProposal(me, row.id))).toBe('conflict');
    expect((await colleague.store.get(FIRM, id))?.version).toBe(1);
  });

  it('without one, another field changed since is merged and the same field is refused', async () => {
    const of = async (values: Record<string, unknown>) => {
      const { id } = await storedFirm();
      const change = { [FIRM_NAME]: 'Mine' };
      const row = await proposed({
        kind: 'update',
        typeId: FIRM,
        recordId: id,
        expectedVersion: 1,
        values: change,
      });
      await saveFirm(id, 1, values);
      return row;
    };
    const merged = await of({ [FIRM_NOTE]: 'Since' });
    expect(await confirmProposal(me, merged.id)).toMatchObject({ version: 3 });
    const clash = await of({ [FIRM_NAME]: 'Theirs' });
    expect(await failure(confirmProposal(me, clash.id))).toBe('conflict');
  });
});

// ---------- refusals ----------

describe('through `ai.actionConfirm`', () => {
  const press = async (row: ProposalRow, member: Member = ws.members.sales) => {
    const { call } = testApp().as(member.session, ws.host);
    return (await call('ai.actionConfirm', {
      proposalId: row.id,
      cardHash: await hashSeen(member === ws.members.sales ? me : colleague, row.id),
    })) as {
      status: number;
      data: unknown;
    };
  };
  const refusedWith = (code: string) => ({
    status: 422,
    data: { code: 'VALIDATION', data: { issues: [{ path: 'proposalId', code }] } },
  });

  it('a working turn, and a cancelled one before its end: `not_open`', async () => {
    const run = await turn();
    const [open, begun] = [
      await propose(run, newFirm()),
      await propose(run, newFirm('Begun'), { begin: BEGUN }),
    ];
    const both = async () => {
      expect(await press(open)).toMatchObject(refusedWith('not_open'));
      expect(await press(begun)).toMatchObject(refusedWith('not_open'));
    };
    await both();
    await cancelTurn(ws.db, user.actor, turnIdOf(run));
    await both();
    await untouched(open);
    expect([await stateOf(begun), await savesOf(begun)]).toEqual(['running', 0]);
    // With the end written both may be decided.
    await endedOf(me, user, turnIdOf(run));
    expect(await press(open)).toMatchObject({ status: 200, data: { state: 'confirmed' } });
    expect(await press(begun)).toMatchObject({ status: 200, data: { state: 'confirmed' } });
  });

  it('a create of a turn that ended `access_changed`: `answer_withheld`', async () => {
    const run = await turn();
    const [create, workflow] = [await propose(run, newFirm()), await propose(run, start)];
    await end(run, true);
    expect(await press(create)).toMatchObject(refusedWith('answer_withheld'));
    await untouched(create);
    expect(await press(workflow)).toMatchObject({ status: 200 });
  });

  it("a colleague's id: `NOT_FOUND`", async () => {
    const row = await proposed(newFirm());
    expect(await press(row, ws.members.admin)).toMatchObject({
      status: 404,
      data: { code: 'NOT_FOUND' },
    });
    await untouched(row);
  });

  it('one that waits for another: `confirm_first`', async () => {
    const run = await turn();
    const firm = await propose(run, newFirm());
    const deal = await propose(run, newDeal(firm.recordId as string), { dependsOn: [firm] });
    await end(run);
    expect(await press(deal)).toMatchObject(refusedWith('confirm_first'));
    await untouched(deal);
  });
});

describe('the hour and the quota', () => {
  it('the hour counts for an open one, not for a begun one', async () => {
    const open = await proposed(newFirm());
    await setRow(open, HOUR_OVER);
    expect(await failure(confirmProposal(me, open.id))).toBe('expired');
    expect(await shown(open)).toMatchObject({ state: 'expired' });
    await untouched(open);
    // The hour ends between the look and `running`.
    const edge = await proposed(newFirm());
    before.set(START as string, () => setRow(edge, HOUR_OVER));
    expect(await failure(confirmProposal(me, edge.id))).toBe('expired');
    await untouched(edge);
    const begun = await proposed(newFirm());
    before.set('record.create', async () => {
      await setRow(begun, HOUR_OVER);
      throw new Error('killed');
    });
    await expect(confirmProposal(me, begun.id)).rejects.toThrow('killed');
    expect(await shown(begun)).toMatchObject({ state: 'running' });
    expect(await confirmProposal(me, begun.id)).toMatchObject({ version: 1 });
  });

  it('no room for a record: an open one stays open, a first run running, a repeat fails', async () => {
    const run = await turn();
    const lease = run.held.lease;
    const open = await propose(run, newFirm('Open'));
    const first = await propose(run, newFirm('First'), { begin: BEGUN });
    const repeat = await propose(run, newFirm('Repeat'), { begin: BEGUN });
    const full = await now(ws.members.sales, {
      limits: { 'records.count': 5, 'limits.enforce': 1 },
    });
    const latestDay = new Date().toISOString().slice(0, 10);
    const was = setQuotaUsage(
      quotaUsageCache({
        read: async () => [{ metric: 'records', latestDay, latest: 5, monthSum: 5 }],
      }),
    );
    const by = { decidedBy: 'words', lease } as const;
    try {
      expect(await failure(confirmProposal(full, open.id, by))).toBe('quota');
      expect(await failure(confirmProposal(full, first.id, { ...by, begun: 'now' }))).toBe('quota');
      expect(await failure(confirmProposal(full, repeat.id, { ...by, begun: 'before' }))).toBe(
        'quota',
      );
    } finally {
      setQuotaUsage(was);
    }
    await untouched(open);
    expect(await stateOf(first)).toBe('running');
    expect(await rowOf(repeat)).toMatchObject({ state: 'failed', result: { code: 'quota' } });
    expect(await failure(confirmProposal(me, repeat.id, { ...by, begun: 'before' }))).toBe(
      'not_open',
    );
  });
});

// ---------- the order ----------

describe('a proposal that depends on another', () => {
  /** A firm, a deal of that firm and a third that waits for the deal, of an ended turn. */
  async function chain() {
    const run = await turn();
    const firm = await propose(run, newFirm());
    const deal = await propose(run, newDeal(firm.recordId as string), { dependsOn: [firm] });
    const last = await propose(run, newDeal(firm.recordId as string), { dependsOn: [deal] });
    await end(run);
    return { firm, deal, last };
  }

  it('waits while the first is open or `running`, then works, and the link is there', async () => {
    const { firm, deal } = await chain();
    expect(await failure(confirmProposal(me, deal.id))).toBe('confirm_first');
    before.set('record.create', dies);
    await expect(confirmProposal(me, firm.id)).rejects.toThrow('killed');
    expect(await stateOf(firm)).toBe('running');
    expect(await failure(confirmProposal(me, deal.id))).toBe('confirm_first');
    expect(await shown(deal)).toMatchObject({ state: 'proposed' });
    await untouched(deal);
    await confirmProposal(me, firm.id);
    expect(await confirmProposal(me, deal.id)).toMatchObject({ version: 1 });
    const saved = await colleague.store.get(DEAL, deal.recordId as string);
    expect(saved?.values).toMatchObject({ [DEAL_FIRM]: firm.recordId });
  });

  it('one stored as `running` waits for the first too: no link to a record that is not there', async () => {
    const run = await turn();
    const firm = await propose(run, newFirm());
    const deal = await propose(run, newDeal(firm.recordId as string), {
      dependsOn: [firm],
      begin: BEGUN,
    });
    const by = { decidedBy: 'words', lease: run.held.lease } as const;
    for (const begun of ['now', 'before'] as const) {
      expect(await failure(confirmProposal(me, deal.id, { ...by, begun }))).toBe('confirm_first');
      expect([await stateOf(deal), await savesOf(deal)]).toEqual(['running', 0]);
    }
    expect(await writesOf(deal)).toEqual([]);
    await confirmProposal(me, firm.id, by);
    expect(await confirmProposal(me, deal.id, { ...by, begun: 'before' })).toMatchObject({
      version: 1,
    });
    expect(await savesOf(deal)).toBe(1);
  });

  it('works when the first was saved by a call that then died', async () => {
    const { firm, deal } = await chain();
    before.set(CONFIRM as string, dies);
    await expect(confirmProposal(me, firm.id)).rejects.toThrow('killed');
    expect(await shown(firm)).toMatchObject({ state: 'confirmed' });
    expect(await confirmProposal(me, deal.id)).toMatchObject({ version: 1 });
    expect(await stateOf(firm)).toBe('confirmed');
  });

  it('is shown `expired` when the first is dismissed, failed or over, and so is what follows', async () => {
    const ways: [string, (firm: ProposalRow) => Promise<unknown>][] = [
      ['dismissed', (firm) => dismissProposal(me, firm.id)],
      ['over', (firm) => setRow(firm, HOUR_OVER)],
      [
        'failed',
        (firm) => {
          const create = () => Promise.reject(new ProposalRefusal('invalid', undefined, 'action'));
          const ctx = { ...me, store: { ...me.store, create } } as TenantContext;
          return expect(confirmProposal(ctx, firm.id)).rejects.toMatchObject({ code: 'invalid' });
        },
      ],
    ];
    for (const [name, happens] of ways) {
      const { firm, deal, last } = await chain();
      expect(await shown(last), name).toMatchObject({ state: 'proposed' });
      await happens(firm);
      expect(await shown(deal), name).toMatchObject({ state: 'expired' });
      expect(await shown(last), name).toMatchObject({ state: 'expired' });
      expect(await failure(confirmProposal(me, deal.id)), name).toBe('confirm_first');
      // Worked out when it is read, never written.
      await untouched(deal);
      await untouched(last);
    }
  });
});
