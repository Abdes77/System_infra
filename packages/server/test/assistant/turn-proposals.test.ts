// Proposals made inside a turn (TAS1S03a): stored at once and in one transaction with what waited, the
// same change once in a turn, a limit of its own, an earlier proposal named by a later one, and what a
// proposal with values means for the reads after it. The workspace, the turns and the record store are
// real; the tools are called as the AI SDK calls them, once through its own loop.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import type { ValuesPatch } from '@erp/records';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { modelHooks } from '../../src/adapters/model.ts';
import type { ProposalAction, ProposalDraft } from '../../src/ai/actions.ts';
import { answerShown, createConversation, digestOf } from '../../src/ai/conversations.ts';
import { collectGrounds } from '../../src/ai/grounds.ts';
import { finishProposal, type ProposalRow } from '../../src/ai/proposals.ts';
import { runCall } from '../../src/assistant/turns/call.ts';
import {
  type Begin,
  NotStoredError,
  PROPOSALS_PER_TURN,
  storeInTurn,
  turnKeyOf,
  turnProposals,
} from '../../src/assistant/turns/proposals.ts';
import {
  CALLS_MAX_BYTES,
  cancelTurn,
  readTurn,
  saveTurn,
  type TurnRow,
} from '../../src/assistant/turns/store.ts';
import {
  registerAssistantTools,
  STEP_RESULTS_MAX_BYTES,
  STOPPED_TEXT,
  TOOL_RESULT_MAX_BYTES,
  type ToolRun,
} from '../../src/assistant/turns/tools.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { testApp } from '../../src/testing.ts';
import { UsageCounters } from '../../src/usage.ts';
import { contextOf } from '../ai/actions-support.ts';
import { grant } from '../ai/support.ts';
import { type Call, crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import {
  asOwner,
  caller,
  changeRow,
  dismissedOf,
  leasedTurn,
  storedRow,
  type TurnUser,
  toldOf,
  toolRun,
} from './turns-support.ts';

// ---------- the workspace ----------

const [FIRM, DEAL, MANY, SECRET] = [newId(), newId(), newId(), newId()];
const [FIRM_NAME, MANY_NAME, SECRET_NAME] = [newId(), newId(), newId()];
const [DEAL_NAME, DEAL_FIRM, DEAL_FIRMS, DEAL_SECRET, DEAL_NOTE] = [
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
];
const [ROLE, BOSS] = [newId(), newId()];
const W = { deal: newId(), firm: newId(), bare: newId(), secret: newId() };
const PAD = 'test_pad_of_proposals';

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
const link = (targetTypeId: string, kind = 'reference') => ({
  type: kind,
  targetTypeId,
});
const ALL = { allow: true };
const EVERYTHING = { read: ALL, create: ALL, update: ALL, delete: ALL };
/** The member sees every firm but the hidden one. */
const NOT_HIDDEN = {
  allow: true,
  when: { v: 1, root: { op: 'ne', left: { field: FIRM_NAME }, right: { value: 'Hidden' } } },
};
const button = (id: string, name: string, typeId?: string) => {
  const step = newId();
  return object('workflow', id, `x_wf_${id.slice(-12)}`, {
    name: { en: name },
    enabled: true,
    trigger: { kind: 'button', ...(typeId ? { typeId } : {}) },
    runAs: { kind: 'trigger' },
    start: step,
    steps: [{ id: step, type: 'condition', when: { formula: '1 = 1' } }],
  });
};
const OBJECTS: ConfigObject[] = [
  type(FIRM, 'x_firm', FIRM_NAME),
  field(FIRM, FIRM_NAME, 'x_firm_name'),
  type(DEAL, 'x_deal', DEAL_NAME),
  field(DEAL, DEAL_NAME, 'x_deal_name'),
  field(DEAL, DEAL_FIRM, 'x_deal_firm', link(FIRM)),
  field(DEAL, DEAL_FIRMS, 'x_deal_firms', link(FIRM, 'multiReference')),
  field(DEAL, DEAL_SECRET, 'x_deal_secret', link(SECRET)),
  field(DEAL, DEAL_NOTE, 'x_deal_note', { type: 'longText' }),
  type(MANY, 'x_many', MANY_NAME),
  field(MANY, MANY_NAME, 'x_many_name'),
  type(SECRET, 'x_secret', SECRET_NAME),
  field(SECRET, SECRET_NAME, 'x_secret_name'),
  object('role', ROLE, 'x_seller', {
    name: { en: 'Seller' },
    grants: {},
    rules: {
      [FIRM]: { read: NOT_HIDDEN, create: ALL, update: ALL },
      [DEAL]: EVERYTHING,
      [MANY]: { read: ALL },
      [SECRET]: { create: ALL, read: { allow: false } },
    },
  }),
  object('role', BOSS, 'x_boss', {
    name: { en: 'Boss' },
    grants: {},
    rules: Object.fromEntries([FIRM, DEAL, MANY, SECRET].map((id) => [id, EVERYTHING])),
  }),
  button(W.deal, 'Win', DEAL),
  button(W.firm, 'Greet', FIRM),
  button(W.bare, 'Tidy up'),
  button(W.secret, 'Hide', SECRET),
];

const FEATURES = ['ai.chat', 'ai.history', 'ai.actions', 'workflows.core'];
let ws: Workspace;
let user: TurnUser;
/** The member whose turns these are. */
let me: TenantContext;
let admin: TenantContext;
let confirm: (member: Member, proposalId: string) => ReturnType<Call>;
let many: string[];

const userOf = ({ userId }: Member): TurnUser => ({
  tenantId: ws.tenantId,
  db: ws.db,
  userId,
  actor: { userId, staffId: null, requestId: 'test.turn-proposals' },
});
beforeAll(async () => {
  ws = await crmWorkspace('standard', OBJECTS);
  await grant(ws.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
  const seeder = { userId: null, staffId: null, requestId: 'test.turn-proposals' };
  await setUserRoles(ws.db, seeder, ws.members.sales.userId, [ROLE]);
  await setUserRoles(ws.db, seeder, ws.members.admin.userId, [BOSS]);
  user = userOf(ws.members.sales);
  me = await contextOf(ws, ws.members.sales, FEATURES);
  admin = await contextOf(ws, ws.members.admin, FEATURES);
  const app = testApp();
  confirm = (member, proposalId) =>
    app.as(member.session, ws.host).call('ai.actionConfirm', { proposalId });
  many = [];
  for (let i = 0; i < 201; i++) many.push(await add(MANY, { [MANY_NAME]: `n${i}` }));
  registerAssistantTools({
    name: PAD,
    description: 'A result of so many bytes.',
    input: z.object({ bytes: z.number() }),
    feature: PAD,
    kind: 'read',
    execute: async (_ctx, input) => ({
      output: 'x'.repeat((input as { bytes: number }).bytes - 2),
      outcome: 'read',
      grounds: [],
    }),
  });
}, 120_000);
afterEach(async () => {
  modelHooks.languageModel = null;
  // Nothing of one test takes a place of the user in the next.
  await asOwner(
    ws.tenantId,
    `update tenant.assistant_turns set updated_at = now() - interval '1 hour',
       lease_until = case when lease_id is not null then now() - interval '1 second' end
      where tenant_id = $1`,
  );
});

// ---------- a turn and its rows ----------

async function add(typeId: string, values: Record<string, unknown>): Promise<string> {
  return (await admin.store.create(typeId, { values: values as ValuesPatch })).id;
}
const start = async (over: Partial<ToolRun> = {}) => toolRun(await leasedTurn(user), over);
const idOf = (run: ToolRun) => run.held.lease.turnId;
/** The turn in the next call of it, which goes on with what the rows say. */
async function goOn(run: ToolRun): Promise<ReturnType<typeof toolRun>> {
  const row = await stored(run);
  const grounds = collectGrounds();
  for (const [typeId, ids] of Object.entries(row.grounds)) {
    grounds.add(ids.map((id) => ({ typeId, id })));
  }
  const holdsValues = (await rows(run)).some(({ kind }) => kind !== 'workflow');
  return toolRun({ lease: run.held.lease, row }, { grounds, holdsValues });
}
const stored = async (run: ToolRun) => (await readTurn(ws.db, user.userId, idOf(run))) as TurnRow;
const rows = (run: ToolRun): Promise<ProposalRow[]> => turnProposals(ws.db, user.userId, idOf(run));
const outcomes = async (run: ToolRun) => (await stored(run)).calls.map(({ outcome }) => outcome);

interface Answer {
  proposed?: boolean;
  proposalId?: string;
  recordId?: string;
  state?: string;
  note?: string;
  error?: string;
  message?: string;
  issues?: unknown;
}
type Caller = ReturnType<typeof caller>;
const create = async (call: Caller, typeId: string, values: Record<string, unknown>) =>
  (await call('propose_create', { typeId, values })) as Answer;
const update = async (
  call: Caller,
  id: string,
  values: Record<string, unknown>,
  expectedVersion = 1,
  typeId = DEAL,
) => (await call('propose_update', { typeId, id, expectedVersion, values })) as Answer;
const begin = async (call: Caller, workflowId: string, recordId?: string) =>
  (await call('propose_workflow', { workflowId, ...(recordId ? { recordId } : {}) })) as Answer;
const firm = (name = 'Acme') => ({ [FIRM_NAME]: name });
const named = (name: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: DEAL_NAME }, right: { value: name } },
});

/** The end of the turn as TAS1S03c will write it: one answer with the grounds of the row. */
async function ended(run: ToolRun) {
  const { grounds, groundsOverflow } = await stored(run);
  const proposals = await rows(run);
  const { conversationId } = await createConversation(ws.db, user.actor, {
    accessDigest: digestOf(me),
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
    ws.tenantId,
    `update tenant.ai_proposals set conversation_id = $3::uuid, message_seq = 2
      where tenant_id = $1::uuid and turn_id = $2::uuid`,
    [idOf(run), conversationId],
  );
  return { grounds, groundsOverflow };
}

// ---------- one transaction ----------

describe('a proposal is stored at once', () => {
  it('with its entry, the reads that waited and all that the turn has read', async () => {
    const id = await add(DEAL, { [DEAL_NAME]: 'SECRET-1' });
    const history = many.slice(0, 3).map((of) => ({ typeId: MANY, id: of }));
    const run = await start();
    run.grounds.add(history);
    const call = caller(me, run);
    await call('describe_schema');
    await call('show_record', { typeId: DEAL, id });
    expect((await stored(run)).calls).toEqual([]);
    const answer = await update(call, id, { [DEAL_NAME]: 'SECRET-2' });
    expect(answer).toEqual({
      proposed: true,
      proposalId: expect.any(String),
      note: expect.stringContaining('Nothing changes'),
    });
    const [row, ...others] = await rows(run);
    expect(others).toEqual([]);
    expect(row).toMatchObject({
      id: answer.proposalId,
      turnId: idOf(run),
      conversationId: null,
      messageSeq: null,
      userId: user.userId,
      kind: 'update',
      typeId: DEAL,
      recordId: id,
      expectedVersion: 1,
      values: { [DEAL_NAME]: 'SECRET-2' },
      procedure: null,
      input: null,
      dependsOn: [],
      state: 'proposed',
      decided: false,
      decidedBy: null,
      pastExpiry: false,
    });
    const turn = await stored(run);
    expect(turn.calls.map(({ n, name, outcome }) => [n, name, outcome])).toEqual([
      [1, 'describe_schema', 'read'],
      [2, 'show_record', 'shown'],
      [3, 'propose_update', answer.proposalId],
    ]);
    expect(turn.parts).toHaveLength(1);
    expect(turn.toolCalls).toBe(3);
    expect(turn.grounds).toEqual({ [MANY]: many.slice(0, 3), [DEAL]: [id] });
    // The run holds what was written, and nothing is written twice.
    expect(run.held.row).toMatchObject({ toolCalls: 3, calls: turn.calls });
    expect([run.waiting, run.shown, run.holdsValues, run.ended]).toEqual([[], [], true, null]);
    expect(run.given.calls).toBe(3);

    const trail = await asOwner<{ audit: unknown; events: unknown }>(
      ws.tenantId,
      `select (select jsonb_agg(jsonb_build_array(action, detail)) from tenant.audit_log
                where tenant_id = $1::uuid and object_id = $2::text) as audit,
              (select jsonb_agg(jsonb_build_array(topic, payload)) from tenant.outbox
                where tenant_id = $1::uuid and payload->>'proposalId' = $2::text) as events`,
      [answer.proposalId],
    );
    expect(trail[0]?.audit).toEqual([
      [
        'ai.action_propose',
        {
          turnId: idOf(run),
          conversationId: null,
          proposalId: answer.proposalId,
          commandId: row?.commandId,
          kind: 'update',
          typeId: DEAL,
          dependsOn: [],
        },
      ],
    ]);
    expect(trail[0]?.events).toEqual([
      [
        'ai.action_proposed',
        { turnId: idOf(run), proposalId: answer.proposalId, userId: user.userId },
      ],
    ]);
  });

  /** A run with one read that waits, and what `storeInTurn` is given for a new firm. */
  async function ready() {
    const run = await start();
    await caller(me, run)('describe_schema');
    const action: ProposalAction = {
      kind: 'create',
      typeId: FIRM,
      recordId: newId(),
      values: firm(),
    };
    const draft: ProposalDraft = { id: newId(), commandId: newId(), action };
    const store = (begin?: Begin, dependsOn: string[] = []) =>
      storeInTurn(me, run, { name: 'propose_create', input: {} }, draft, {
        dependsOn,
        ...(begin ? { begin } : {}),
      });
    return { run, draft, store };
  }

  it('or not at all: a fault between the row and its entry leaves none, and comes out as it is', async () => {
    const { run, store } = await ready();
    const before = await storedRow(user, idOf(run));
    const fault = new Error('the permit was used');
    let seen: unknown;
    const also = async (_tx: unknown, turn: TurnRow) => {
      seen = turn.id;
      throw fault;
    };
    await expect(store({ decidedBy: 'switch', also })).rejects.toBe(fault);
    expect(seen).toBe(idOf(run));
    expect(await rows(run)).toEqual([]);
    expect(await storedRow(user, idOf(run))).toEqual(before);
    expect([run.waiting.length, run.holdsValues]).toEqual([1, false]);
    // The same again without it.
    expect((await store()).created).toBe(true);
    expect(await outcomes(run)).toEqual(['read', (await rows(run))[0]?.id]);
  });

  it('`running` with `begin`, and what `also` writes goes with it', async () => {
    const { run, store } = await ready();
    const also: Begin['also'] = async (tx, turn) => {
      await saveTurn(tx, run.held.lease, { permit: { used: true }, saves: turn.saves + 1 });
    };
    const { row, created } = await store({ decidedBy: 'switch', also });
    expect([created, row]).toMatchObject([
      true,
      { state: 'running', decidedBy: 'switch', decided: true },
    ]);
    expect(await stored(run)).toMatchObject({ permit: { used: true }, saves: 1, toolCalls: 2 });
    expect(await outcomes(run)).toEqual(['read', row.id]);
    // A repeat begins nothing.
    const again = await store({ decidedBy: 'switch', also });
    expect([again.created, again.row.id]).toEqual([false, row.id]);
    expect((await stored(run)).saves).toBe(1);
  });

  it.each([
    ['a lost lease', 'lost', (id: string) => changeRow(user, id, 'lease_id = gen_random_uuid()')],
    ['a cancel', 'cancelled', (id: string) => cancelTurn(ws.db, user.actor, id)],
  ])('%s leaves none, and the run ends', async (_name, reason, happens) => {
    const run = await start();
    const call = caller(me, run);
    await call('describe_schema');
    await happens(idOf(run));
    expect(await create(call, FIRM, firm())).toBe(STOPPED_TEXT);
    expect(run.ended).toBe(reason);
    expect(await rows(run)).toEqual([]);
    expect(await outcomes(run)).toEqual([]);
  });

  it('or not when the turn has no room for the entry', async () => {
    const run = await start();
    const filled = `jsonb_build_array(jsonb_build_object('n', 1, 'name', 'x', 'outcome', 'read',
      'input', repeat('x', ${CALLS_MAX_BYTES - 200})))`;
    await changeRow(user, idOf(run), `calls = ${filled}`);
    expect(await create(caller(me, run), FIRM, firm())).toBe(STOPPED_TEXT);
    expect(run.ended).toBe('calls_full');
    expect(await rows(run)).toEqual([]);
  });

  it('keeps its answer when the results of the step are full', async () => {
    const run = await start();
    const call = caller({ ...me, features: [...FEATURES, PAD] }, run);
    const rest = STEP_RESULTS_MAX_BYTES - 3 * TOOL_RESULT_MAX_BYTES;
    for (const bytes of [...Array(3).fill(TOOL_RESULT_MAX_BYTES), rest]) await call(PAD, { bytes });
    expect(run.waiting.map((w) => w.call.outcome)).toEqual(Array(4).fill('read'));
    const answer = await create(call, FIRM, firm());
    expect(answer).toMatchObject({ proposed: true });
    expect(await outcomes(run)).toEqual([...Array(4).fill('read'), answer.proposalId]);
  });

  it('with a character the database cannot hold replaced, not with a failed turn', async () => {
    const run = await start();
    await create(caller(me, run), DEAL, { [DEAL_NAME]: 'One', [DEAL_NOTE]: 'a\u0000b' });
    expect((await rows(run))[0]?.values).toMatchObject({ [DEAL_NOTE]: 'a\uFFFDb' });
  });

  it('through the loop of the SDK: counted once, and the next step finds it written', async () => {
    const { row, lease } = await leasedTurn(user);
    const input = JSON.stringify({ typeId: FIRM, values: firm() });
    const toolCall = (toolName: string, of: string) => ({
      type: 'tool-call' as const,
      toolCallId: newId(),
      toolName,
      input: of,
    });
    const answers = [
      {
        content: [
          toolCall('describe_schema', '{}'),
          toolCall('propose_create', input),
          toolCall('propose_create', input),
        ],
        finishReason: { raw: 'tool_use', unified: 'tool-calls' as const },
      },
      {
        content: [{ type: 'text' as const, text: 'Proposed.' }],
        finishReason: { raw: 'end_turn', unified: 'stop' as const },
      },
    ];
    let asked = 0;
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => ({
        ...(answers[asked++] as (typeof answers)[number]),
        usage: {
          inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 20, text: 20, reasoning: 0 },
        },
        response: { modelId: 'claude-opus-5-5' },
        warnings: [],
      }),
    });
    const outcome = await runCall(
      { ...me, usage: new UsageCounters() },
      {
        lease,
        row,
        messages: [{ role: 'user', content: 'Add Acme' }],
        grounds: collectGrounds(),
        startedAt: Date.now(),
      },
      {
        state: async () => ({ mode: 'on', featuresOn: true }),
        text: async () => 'Stopped.',
      },
    );
    expect(outcome).toMatchObject({ kind: 'answer', text: 'Proposed.', last: { calls: [] } });
    const run = toolRun({ lease, row });
    const [only, ...others] = await rows(run);
    expect(others).toEqual([]);
    expect(await outcomes(run)).toEqual(['read', only?.id, only?.id]);
    expect(await stored(run)).toMatchObject({ steps: 1, toolCalls: 3, tokens: 120 });
  });
});

// ---------- the same change ----------

describe('the same change in one turn', () => {
  it('twice in one step, in a later call and after a decline: one row', async () => {
    const run = await start();
    const call = caller(me, run);
    const first = await create(call, FIRM, firm());
    expect(first).toMatchObject({ proposed: true, recordId: expect.any(String) });
    expect(await create(call, FIRM, firm())).toEqual(first);
    const later = await goOn(run);
    expect(await create(caller(me, later), FIRM, firm())).toEqual(first);
    // The entry of a repeat waits like that of a read.
    expect(later.waiting.map((w) => w.call.outcome)).toEqual([first.proposalId]);
    await dismissedOf(user, idOf(run));
    const { note: _note, recordId: _recordId, ...same } = first;
    expect(await create(caller(me, later), FIRM, firm())).toEqual({ ...same, state: 'dismissed' });
    expect(await rows(run)).toHaveLength(1);
  });

  it('beside each other in two calls: the key has the last word, and both get one id', async () => {
    const run = await start();
    const [one, other] = [run, await goOn(run)];
    const [a, b] = await Promise.all([
      create(caller(me, one), FIRM, firm()),
      create(caller(me, other), FIRM, firm()),
    ]);
    expect(a.proposalId).toBe(b.proposalId);
    expect(a.recordId).toBe(b.recordId);
    expect((await rows(run)).map(({ id }) => id)).toEqual([a.proposalId]);
  });

  it('in another turn: another row; two that differ in one value: two', async () => {
    const [one, other] = [await start(), await start()];
    const first = await create(caller(me, one), FIRM, firm());
    const second = await create(caller(me, other), FIRM, firm());
    expect(second.proposalId).not.toBe(first.proposalId);
    await create(caller(me, one), FIRM, firm('Acme 2'));
    expect(await rows(one)).toHaveLength(2);
    expect(await rows(other)).toHaveLength(1);
  });

  it('an update again at a newer version while the first is open: one row, also at the limit', async () => {
    const id = await add(DEAL, { [DEAL_NAME]: 'Old' });
    const run = await start();
    const call = caller(me, run);
    const first = await update(call, id, { [DEAL_NAME]: 'New' });
    await admin.store.update(DEAL, id, {
      expectedVersion: 1,
      values: { [DEAL_NOTE]: 'by a colleague' },
    });
    expect(await update(call, id, { [DEAL_NAME]: 'New' })).toMatchObject({
      error: 'version_conflict',
    });
    expect(await update(call, id, { [DEAL_NAME]: 'New' }, 2)).toEqual(first);
    for (let i = 1; i < PROPOSALS_PER_TURN; i++) await create(call, FIRM, firm(`F${i}`));
    expect(await update(call, id, { [DEAL_NAME]: 'New' }, 2)).toEqual(first);
    const all = await rows(run);
    expect(all).toHaveLength(PROPOSALS_PER_TURN);
    expect(all[0]).toMatchObject({ id: first.proposalId, expectedVersion: 1 });
  });

  it('after a failed one: a new row, and the failed one has no key', async () => {
    const id = await add(DEAL, { [DEAL_NAME]: 'Old' });
    const run = await start();
    const call = caller(me, run);
    const first = await update(call, id, { [DEAL_NAME]: 'New' });
    await toldOf(user, idOf(run));
    const [row] = await rows(run);
    await finishProposal(me, row as ProposalRow, { refused: 'conflict' });
    const second = await update(call, id, { [DEAL_NAME]: 'New' });
    expect(second.proposalId).not.toBe(first.proposalId);
    expect((await rows(run)).map((p) => [p.id, p.state])).toEqual([
      [first.proposalId, 'failed'],
      [second.proposalId, 'proposed'],
    ]);
    // The new one has the key now.
    expect(await update(call, id, { [DEAL_NAME]: 'New' })).toEqual(second);
  });
});

describe('turnKeyOf', () => {
  const update: ProposalAction = {
    kind: 'update',
    typeId: DEAL,
    recordId: newId(),
    expectedVersion: 1,
    values: { [DEAL_NAME]: 'A', [DEAL_FIRMS]: null },
  };
  const { expectedVersion: _version, ...rest } = update as ProposalAction & { kind: 'update' };
  const created: ProposalAction = {
    kind: 'create',
    typeId: DEAL,
    recordId: rest.recordId,
    values: rest.values,
  };
  const start = { kind: 'workflow', workflowId: W.deal } as const;
  const action = { kind: 'action', procedure: 'comments.add', input: { a: 1, b: [1, 2] } } as const;

  it('is a sha-256, the same for another version, record id of a create or order of keys', () => {
    expect(turnKeyOf(update)).toMatch(/^[0-9a-f]{64}$/);
    expect(turnKeyOf({ ...update, expectedVersion: 7 } as ProposalAction)).toBe(turnKeyOf(update));
    expect(turnKeyOf({ ...created, recordId: newId() })).toBe(turnKeyOf(created));
    const turned = { [DEAL_FIRMS]: null, [DEAL_NAME]: 'A' };
    expect(turnKeyOf({ ...created, values: turned })).toBe(turnKeyOf(created));
    expect(turnKeyOf({ ...action, input: { b: [1, 2], a: 1 } })).toBe(turnKeyOf(action));
  });

  it('differs for every other difference', () => {
    const all = [
      update,
      { ...update, recordId: newId() },
      { ...update, typeId: FIRM },
      { ...update, values: { [DEAL_NAME]: 'A' } },
      { ...update, values: { [DEAL_NAME]: 'a', [DEAL_FIRMS]: null } },
      created,
      { ...created, values: { [DEAL_NAME]: 'A' } },
      { ...created, typeId: FIRM },
      start,
      { ...start, workflowId: W.firm },
      { ...start, recordId: rest.recordId },
      action,
      { ...action, procedure: 'comments.edit' },
      { ...action, input: { a: 1, b: [2, 1] } },
      { ...action, input: { a: '1', b: [1, 2] } },
      { ...action, input: null },
    ];
    expect(new Set(all.map((one) => turnKeyOf(one as ProposalAction))).size).toBe(all.length);
  });
});

// ---------- the limit ----------

describe('the limit of a turn', () => {
  it('is 20, failed ones included; the 21st is refused and the turn goes on', async () => {
    const run = await start();
    const call = caller(me, run);
    for (let i = 0; i < PROPOSALS_PER_TURN; i++) await create(call, FIRM, firm(`F${i}`));
    expect(await create(call, FIRM, firm('One more'))).toEqual({
      error: 'too_many_proposals',
      message: 'at most 20 proposals per answer',
    });
    await asOwner(
      ws.tenantId,
      `update tenant.ai_proposals set state = 'failed', turn_key = null
        where tenant_id = $1::uuid and turn_id = $2::uuid`,
      [idOf(run)],
    );
    // No proposal is left that the checks count: the transaction counts all rows.
    expect(await create(call, FIRM, firm('One more'))).toMatchObject({
      error: 'too_many_proposals',
    });
    expect(await rows(run)).toHaveLength(PROPOSALS_PER_TURN);
    expect(run.ended).toBeNull();
    expect(run.waiting.map((w) => w.call.outcome)).toEqual(Array(2).fill('too_many_proposals'));
  });
});

// ---------- an earlier proposal, named ----------

describe('a record that an earlier proposal will make', () => {
  it('is named as a link: stored with `depends_on`, which the model cannot give', async () => {
    const run = await start();
    const call = caller(me, run);
    const [acme, bolt, crown] = [
      await create(call, FIRM, firm('Acme')),
      await create(call, FIRM, firm('Bolt')),
      await create(call, FIRM, firm('Crown')),
    ];
    const saved = await add(FIRM, firm('Saved'));
    const later = caller(me, await goOn(run));
    const one = (await later('propose_create', {
      typeId: DEAL,
      values: { [DEAL_NAME]: 'One', [DEAL_FIRM]: acme.recordId?.toUpperCase() },
      dependsOn: [crown.proposalId],
    })) as Answer;
    const two = await create(later, DEAL, {
      [DEAL_NAME]: 'Two',
      [DEAL_FIRM]: acme.recordId,
      [DEAL_FIRMS]: [bolt.recordId, saved, acme.recordId],
    });
    const deal = await add(DEAL, { [DEAL_NAME]: 'Stored' });
    const changed = await update(later, deal, { [DEAL_FIRM]: bolt.recordId });
    const plain = await create(later, DEAL, { [DEAL_NAME]: 'Plain', [DEAL_FIRM]: saved });
    const byId = new Map((await rows(run)).map((row) => [row.id, row.dependsOn]));
    expect(byId.get(one.proposalId ?? '')).toEqual([acme.proposalId]);
    expect([...(byId.get(two.proposalId ?? '') ?? [])].sort()).toEqual(
      [acme.proposalId, bolt.proposalId].sort(),
    );
    expect(byId.get(changed.proposalId ?? '')).toEqual([bolt.proposalId]);
    expect(byId.get(plain.proposalId ?? '')).toEqual([]);
    // The record that exists was read for the check, so the answer rests on it.
    expect((await stored(run)).grounds[FIRM]).toEqual([saved]);
  });

  it('is refused alike when it is dismissed, over, of another turn or type, hidden or invented', async () => {
    const run = await start();
    const other = await start();
    const call = caller(me, run);
    const elsewhere = await create(caller(me, other), FIRM, firm('Elsewhere'));
    const wrongType = await create(call, DEAL, { [DEAL_NAME]: 'A deal' });
    const dismissed = await create(call, FIRM, firm('Dismissed'));
    await dismissedOf(user, idOf(run));
    const over = await create(call, FIRM, firm('Over'));
    await asOwner(
      ws.tenantId,
      `update tenant.ai_proposals set expires_at = now() where tenant_id = $1 and id = $2`,
      [over.proposalId],
    );
    const deal = await create(call, DEAL, { [DEAL_NAME]: 'Open deal' });
    const cases: Record<string, unknown> = {
      invented: newId(),
      dismissed: dismissed.recordId,
      over: over.recordId,
      elsewhere: elsewhere.recordId,
      wrongType: wrongType.recordId,
      openOfWrongType: deal.recordId,
      hidden: await add(FIRM, firm('Hidden')),
    };
    const before = (await rows(run)).length;
    for (const [name, id] of Object.entries(cases)) {
      const values = { [DEAL_NAME]: name, [DEAL_FIRM]: id };
      expect(await create(call, DEAL, values), name).toEqual({
        error: 'invalid_values',
        message: 'a link names no record the user may see and no open proposal of this answer',
        issues: [{ path: DEAL_FIRM, code: 'unknown_record' }],
      });
    }
    // Of a type the user may not read, a record that exists is told from none by nothing.
    const secret = await add(SECRET, { [SECRET_NAME]: 'S' });
    const [there, none] = [
      await create(call, DEAL, { [DEAL_NAME]: 'S', [DEAL_SECRET]: secret }),
      await create(call, DEAL, { [DEAL_NAME]: 'S', [DEAL_SECRET]: newId() }),
    ];
    expect(there).toMatchObject({ error: 'invalid_values' });
    expect(there).toEqual(none);
    expect(await rows(run)).toHaveLength(before);
    expect(run.grounds.result().grounds).toEqual({});
  });

  it('in the wrong order within one step: the deal is refused, then stored after its company', async () => {
    const run = await start();
    const call = caller(me, run);
    const deal = (id: string | undefined) =>
      create(call, DEAL, { [DEAL_NAME]: 'D', [DEAL_FIRM]: id });
    expect(await deal(newId())).toMatchObject({ error: 'invalid_values' });
    const { recordId, proposalId } = await create(call, FIRM, firm());
    expect(await deal(recordId)).toMatchObject({ proposed: true });
    expect((await rows(run)).map((row) => row.dependsOn)).toEqual([[], [proposalId]]);
  });

  it('keeps a link that is stored already, also one the user cannot see', async () => {
    const hidden = await add(FIRM, firm('Hidden'));
    const id = await add(DEAL, { [DEAL_NAME]: 'D', [DEAL_FIRMS]: [hidden] });
    const run = await start();
    const call = caller(me, run);
    const seen = await add(FIRM, firm('Seen'));
    expect(await update(call, id, { [DEAL_FIRMS]: [hidden, seen] })).toMatchObject({
      proposed: true,
    });
    expect(await update(call, id, { [DEAL_FIRM]: hidden })).toMatchObject({
      error: 'invalid_values',
    });
  });

  it('cannot be updated: the values belong into its create', async () => {
    const run = await start();
    const call = caller(me, run);
    const { recordId } = await create(call, FIRM, firm());
    for (const id of [recordId as string, (recordId as string).toUpperCase()]) {
      expect(await update(call, id, firm('Other'), 1, FIRM)).toEqual({
        error: 'not_saved_yet',
        message: expect.stringContaining('propose its create with all its values'),
      });
    }
    expect(await update(call, recordId as string, { [DEAL_NAME]: 'X' })).toMatchObject({
      error: 'not_found',
    });
    await dismissedOf(user, idOf(run));
    expect(await update(call, recordId as string, firm('Other'), 1, FIRM)).toMatchObject({
      error: 'not_found',
    });
    expect(await rows(run)).toHaveLength(1);
  });

  it('is the record of a workflow: only of its type, and only one the user could read', async () => {
    const run = await start();
    const call = caller(me, run);
    expect(await call('list_workflows')).toMatchObject({
      workflows: expect.arrayContaining([{ id: W.deal, name: 'Win', typeId: DEAL }]),
    });
    const acme = await create(call, FIRM, firm());
    const secret = await create(call, SECRET, { [SECRET_NAME]: 'S' });
    const greeted = await begin(call, W.firm, acme.recordId);
    expect(greeted).toMatchObject({ proposed: true });
    for (const [workflowId, recordId] of [
      [W.deal, acme.recordId],
      [W.bare, acme.recordId],
      [W.secret, secret.recordId],
      [W.firm, newId()],
      [newId(), acme.recordId],
    ] as const) {
      expect(await begin(call, workflowId, recordId)).toEqual({
        error: 'forbidden',
        message: 'the user may not start this workflow',
      });
    }
    expect((await rows(run)).at(-1)).toMatchObject({
      id: greeted.proposalId,
      kind: 'workflow',
      workflowId: W.firm,
      workflowRecordId: acme.recordId,
      dependsOn: [acme.proposalId],
      values: null,
    });
    // Without the feature there is nothing to list and nothing to start.
    const without = caller({ ...me, features: ['ai.chat', 'ai.history', 'ai.actions'] }, run);
    expect(await without('list_workflows')).toEqual({ workflows: [] });
    expect(await begin(without, W.firm, acme.recordId)).toMatchObject({ error: 'forbidden' });
  });

  it('is looked at again under the lock of the turn', async () => {
    const run = await start();
    const { proposalId, recordId } = await create(caller(me, run), FIRM, firm());
    await dismissedOf(user, idOf(run));
    const action = {
      kind: 'create',
      typeId: DEAL,
      recordId: newId(),
      values: { [DEAL_NAME]: 'D', [DEAL_FIRM]: recordId },
    } as ProposalAction;
    const draft = { id: newId(), commandId: newId(), action };
    const store = storeInTurn(me, run, { name: 'propose_create', input: {} }, draft, {
      dependsOn: [proposalId as string],
    });
    await expect(store).rejects.toThrow(NotStoredError);
    expect(await rows(run)).toHaveLength(1);
  });
});

// ---------- cut texts ----------

describe('a text that the model was given cut', () => {
  it.each([
    ['plain', 'n'.repeat(600)],
    ['with < near the cut', `${'n'.repeat(490)}<b>${'m'.repeat(107)}`],
    ['with a pair where the compared place begins', `${'n'.repeat(479)}😀${'m'.repeat(119)}`],
  ])('is refused when it is sent back: %s', async (name, note) => {
    const id = await add(DEAL, { [DEAL_NAME]: name, [DEAL_NOTE]: note });
    const run = await start();
    const call = caller(me, run);
    const listed = (await call('list_records', { typeId: DEAL, filter: named(name) })) as {
      rows: { values: Record<string, string> }[];
    };
    const given = listed.rows[0]?.values[DEAL_NOTE] as string;
    expect(given).toMatch(/…$/);
    expect(given).not.toContain('<');
    const raw = given.replaceAll('‹', '<').replaceAll('›', '>');
    for (const sent of [given, raw, `${given} And more.`]) {
      expect(await update(call, id, { [DEAL_NOTE]: sent })).toMatchObject({ error: 'cut_value' });
    }
    expect(await rows(run)).toEqual([]);
    expect(await update(call, id, { [DEAL_NOTE]: 'A new note…' })).toMatchObject({
      proposed: true,
    });
  });

  it('is refused also when it is whole and differs from the stored one only in our signs', async () => {
    const id = await add(DEAL, { [DEAL_NAME]: 'Signs', [DEAL_NOTE]: 'if a < b > c' });
    const run = await start();
    const call = caller(me, run);
    expect(await update(call, id, { [DEAL_NOTE]: 'if a ‹ b › c' })).toMatchObject({
      error: 'cut_value',
    });
    expect(await update(call, id, { [DEAL_NOTE]: 'if a < b > d' })).toMatchObject({
      proposed: true,
    });
  });
});

// ---------- reads after a proposal ----------

describe('after a proposal with values', () => {
  const count = { typeId: MANY, measures: [{ fn: 'count' }] };

  it('a total over 201 records is refused, in one call and after going on', async () => {
    const id = await add(DEAL, { [DEAL_NAME]: 'Total' });
    const run = await start();
    const call = caller(me, run);
    const { proposalId } = await update(call, id, { [DEAL_NAME]: 'Total 2' });
    expect(await call('totals', count)).toMatchObject({ error: 'too_many_records' });
    const later = await goOn(run);
    expect(later.holdsValues).toBe(true);
    expect(await caller(me, later)('totals', count)).toMatchObject({ error: 'too_many_records' });
    expect(await answerShown(me, await ended(run))).toBe(true);
    expect(await confirm(ws.members.sales, proposalId as string)).toMatchObject({
      status: 200,
      data: { recordId: id, version: 2 },
    });
  });

  it('so is a list of 60 beside a history of 150 records; the answer and the card stand', async () => {
    const id = await add(DEAL, { [DEAL_NAME]: 'History' });
    const run = await start();
    run.grounds.add(many.slice(0, 150).map((of) => ({ typeId: MANY, id: of })));
    const call = caller(me, run);
    const { proposalId } = await update(call, id, { [DEAL_NAME]: 'History 2' });
    // The list begins with the newest, which the history does not hold.
    const newest = { typeId: MANY, sort: [{ field: 'createdAt', dir: 'desc' }] };
    const first = (await call('list_records', { ...newest, limit: 40 })) as { nextCursor: string };
    expect(first.nextCursor).toEqual(expect.any(String));
    const next = { ...newest, limit: 20, cursor: first.nextCursor };
    expect(await call('list_records', next)).toMatchObject({ error: 'too_many_records' });
    // What the second list left is written with a further proposal.
    await create(call, FIRM, firm('Further'));
    const end = await ended(run);
    expect(Object.values(end.grounds).flat()).toHaveLength(191);
    expect(end.groundsOverflow).toBe(false);
    expect(await answerShown(me, end)).toBe(true);
    expect((await confirm(ws.members.sales, proposalId as string)).status).toBe(200);
  });

  it('no proposal with values once the reads have overflowed; the start of a workflow goes', async () => {
    const id = await add(DEAL, { [DEAL_NAME]: 'Late' });
    const run = await start();
    const call = caller(me, run);
    await call('totals', count);
    expect(run.grounds.result().overflow).toBe(true);
    expect(await update(call, id, { [DEAL_NAME]: 'Late 2' })).toMatchObject({
      error: 'too_many_records',
    });
    expect(await create(call, FIRM, firm())).toMatchObject({ error: 'too_many_records' });
    expect(await begin(call, W.deal, id)).toMatchObject({ proposed: true });
    expect([run.holdsValues, (await rows(run)).length]).toEqual([false, 1]);
  });

  it('nor any other proposal whose own record does not fit any more', async () => {
    const id = await add(DEAL, { [DEAL_NAME]: 'Full' });
    const run = await start();
    run.grounds.add(many.slice(0, 200).map((of) => ({ typeId: MANY, id: of })));
    const call = caller(me, run);
    expect(await create(call, FIRM, firm())).toMatchObject({ proposed: true });
    expect(await begin(call, W.deal, id)).toMatchObject({ error: 'too_many_records' });
    expect(await begin(call, W.bare)).toMatchObject({ proposed: true });
    expect(run.grounds.result().overflow).toBe(false);
  });
});

// ---------- confirming ----------

describe('a proposal of a working turn', () => {
  it('cannot be confirmed or dismissed yet, and nothing of it changes', async () => {
    const run = await start();
    const { proposalId } = await create(caller(me, run), FIRM, firm());
    const before = await rows(run);
    const app = testApp().as(ws.members.sales.session, ws.host);
    for (const procedure of ['ai.actionConfirm', 'ai.actionDismiss']) {
      expect(await app.call(procedure, { proposalId }), procedure).toMatchObject({
        status: 422,
        data: {
          code: 'VALIDATION',
          data: { issues: [{ path: 'proposalId', code: 'not_open' }] },
        },
      });
    }
    expect(await rows(run)).toEqual(before);
    expect((await stored(run)).state).toBe('working');
  });

  it("is not there for a colleague, and not in a colleague's or another tenant's turn", async () => {
    const run = await start();
    const { proposalId } = await create(caller(me, run), FIRM, firm());
    const before = await rows(run);
    const notFound = { status: 404, data: { code: 'NOT_FOUND' } };
    expect(await confirm(ws.members.admin, proposalId as string)).toMatchObject(notFound);
    expect(await turnProposals(ws.db, ws.members.admin.userId, idOf(run))).toEqual([]);
    const other = await crmWorkspace('standard');
    await grant(other.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
    const answer = await testApp()
      .as(other.members.admin.session, other.host)
      .call('ai.actionConfirm', { proposalId });
    expect(answer).toMatchObject(notFound);
    expect(await turnProposals(other.db, user.userId, idOf(run))).toEqual([]);
    expect(await rows(run)).toEqual(before);
  });
});
