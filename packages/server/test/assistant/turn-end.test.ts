// The end of a turn (TAS1S03c): question, answer, turn and proposals in one transaction, the same message
// twice, turns left alone, and what is told of a save once its answer may not be shown. Workspace,
// record store, turns and conversations are real, the model is scripted and the AI SDK's own loop runs.
// "Killed" is an error in a check that `commitChange` makes before it writes.
import type { schemas } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { registerPreCommitCheck, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { NotFoundError, type ValuesPatch } from '@erp/records';
import { call as callProcedure } from '@orpc/server';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ModelUnavailableError, modelHooks } from '../../src/adapters/model.ts';
import { confirmProposal } from '../../src/ai/actions.ts';
import {
  appendExchange,
  closeConversation,
  createConversation,
  digestOf,
  type Exchange,
  removeConversation,
} from '../../src/ai/conversations.ts';
import type { ProposalRow } from '../../src/ai/proposals.ts';
import { runCall } from '../../src/assistant/turns/call.ts';
import { type EndPort, endTurn, type TurnEnd } from '../../src/assistant/turns/end.ts';
import { type Begin, storeInTurn, turnProposals } from '../../src/assistant/turns/proposals.ts';
import {
  cancelTurn,
  type Lease,
  type NewTurn,
  readTurn,
  releaseTurn,
  TurnLostError,
  type TurnRow,
  takeLease,
} from '../../src/assistant/turns/store.ts';
import {
  cancelAndEnd,
  endLeft,
  showTurn,
  startTurn,
  type WorkDeps,
  workOn,
} from '../../src/assistant/turns/work.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import * as report from '../../src/middleware/report.ts';
import { ai } from '../../src/procedures/ai.ts';
import { UsageCounters } from '../../src/usage.ts';
import { contextOf } from '../ai/actions-support.ts';
import { grant } from '../ai/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import {
  asOwner,
  caller,
  changeRow,
  dismissedOf,
  leasedTurn,
  leaseOver,
  nothingLeft,
  proposalOf,
  type TurnUser,
  toolRun,
  trailOf,
} from './turns-support.ts';

// The switch of staff is one row for the whole platform, and another file sets it while this one runs.
vi.mock('../../src/assistant/mode.ts', () => ({ assistantMode: async () => 'on' }));

vi.mock('../../src/middleware/report.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof report>()),
  reportError: vi.fn(async () => {}),
}));
const reported = vi.mocked(report.reportError);

// ---------- the workspace ----------

const [FIRM, SEEN, MANY] = [newId(), newId(), newId()];
const [FIRM_NAME, FIRM_NOTE, SEEN_NAME, SEEN_NOTE, MANY_NAME] = [
  newId(),
  newId(),
  newId(),
  newId(),
  newId(),
];
const [ROLE, NONE, HIDES, MORE, BOSS] = [newId(), newId(), newId(), newId(), newId()];

const object = (kind: string, id: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const type = (id: string, key: string, labelFieldId: string) =>
  object('record_type', id, key, {
    name: { en: key },
    pluralName: { en: key },
    storage: 'json',
    labelFieldId,
  });
const field = (typeId: string, id: string, key: string) =>
  object('field', id, key, { typeId, type: 'text', name: { en: key }, order: 10 });
const ALL = { allow: true };
const WRITES = { read: ALL, create: ALL, update: ALL, delete: ALL };
/** Every record but the one with this name. */
const NOT_GONE = {
  allow: true,
  when: { v: 1, root: { op: 'ne', left: { field: SEEN_NAME }, right: { value: 'Gone' } } },
};
const role = (id: string, key: string, rules: object) =>
  object('role', id, key, { name: { en: key }, grants: {}, rules });
const OBJECTS: ConfigObject[] = [
  type(FIRM, 'x_firm', FIRM_NAME),
  field(FIRM, FIRM_NAME, 'x_firm_name'),
  field(FIRM, FIRM_NOTE, 'x_firm_note'),
  type(SEEN, 'x_seen', SEEN_NAME),
  field(SEEN, SEEN_NAME, 'x_seen_name'),
  field(SEEN, SEEN_NOTE, 'x_seen_note'),
  type(MANY, 'x_many', MANY_NAME),
  field(MANY, MANY_NAME, 'x_many_name'),
  role(ROLE, 'x_seller', { [FIRM]: WRITES, [SEEN]: { read: NOT_GONE }, [MANY]: { read: ALL } }),
  role(NONE, 'x_none', { [MANY]: { read: ALL } }),
  role(HIDES, 'x_hides', {
    [FIRM]: WRITES,
    [SEEN]: { read: NOT_GONE, fields: { [SEEN_NOTE]: 'hidden' } },
    [MANY]: { read: ALL },
  }),
  role(MORE, 'x_more', { [MANY]: WRITES }),
  role(BOSS, 'x_boss', { [FIRM]: WRITES, [SEEN]: WRITES, [MANY]: WRITES }),
];

const FEATURES = ['assistant.core', 'ai.chat', 'ai.history', 'ai.actions'];
const seeder = { userId: null, staffId: null, requestId: 'test.turn-end' };
let ws: Workspace;
let user: TurnUser;
/** The member whose turns these are, and a colleague who may do everything. */
let me: TenantContext;
let boss: TenantContext;

const as = (member: Member) => contextOf(ws, member, FEATURES, { usage: new UsageCounters() });
/** The member from now on has these roles; their context of now. */
async function withRoles(...ids: string[]): Promise<TenantContext> {
  await setUserRoles(ws.db, seeder, user.userId, ids);
  return as(ws.members.sales);
}

/** What happens before the next write of an action, once each. */
const before = new Map<string, () => Promise<unknown>>();
const unregister = registerPreCommitCheck(async ({ action }) => {
  const run = before.get(action);
  before.delete(action);
  await run?.();
});
const dies = async () => {
  throw new Error('killed');
};
const isBusy = async () => {
  throw new TenantBusyError();
};

beforeAll(async () => {
  ws = await crmWorkspace('standard', OBJECTS);
  await grant(ws.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
  const { sales, admin } = ws.members;
  await setUserRoles(ws.db, seeder, sales.userId, [ROLE]);
  await setUserRoles(ws.db, seeder, admin.userId, [BOSS]);
  user = {
    tenantId: ws.tenantId,
    db: ws.db,
    userId: sales.userId,
    actor: { userId: sales.userId, staffId: null, requestId: 'test.turn-end' },
  };
  me = await as(sales);
  boss = await as(admin);
  for (let i = 0; i < 201; i++) await add(MANY, { [MANY_NAME]: `n${i}` });
}, 120_000);
afterAll(unregister);

/** No turn of before takes a place of the user, or is one that was left alone. */
const clear = () =>
  asOwner(ws.tenantId, 'delete from tenant.assistant_turns where tenant_id = $1::uuid');
afterEach(async () => {
  modelHooks.languageModel = null;
  before.clear();
  reported.mockClear();
  await clear();
  await setUserRoles(ws.db, seeder, user.userId, [ROLE]);
});

async function add(typeId: string, values: Record<string, unknown>): Promise<string> {
  return (await boss.store.create(typeId, { values: values as ValuesPatch })).id;
}

// ---------- the model ----------

type Options = Parameters<MockLanguageModelV4['doGenerate']>[0];
type Result = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type Script = (options: Options) => Result | Promise<Result>;
const answer = (content: Result['content'], calls: boolean): Result => ({
  content,
  finishReason: calls
    ? { raw: 'tool_use', unified: 'tool-calls' }
    : { raw: 'end_turn', unified: 'stop' },
  usage: {
    inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 20, text: 20, reasoning: 0 },
  },
  response: { modelId: 'claude-opus-5-5' },
  warnings: [],
});
const says =
  (text: string): Script =>
  () =>
    answer([{ type: 'text', text }], false);
const uses =
  (toolName: string, input: unknown): Script =>
  () =>
    answer(
      [{ type: 'tool-call', toolCallId: newId(), toolName, input: JSON.stringify(input) }],
      true,
    );
const fails =
  (statusCode: number): Script =>
  () => {
    throw new APICallError({
      message: 'no',
      url: 'https://provider.invalid/v1/messages',
      requestBodyValues: {},
      statusCode,
    });
  };
/** The steps the model takes from now on; answers how often it was asked. */
function scripted(...steps: Script[]): { asked: number } {
  const seen = { asked: 0 };
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const step = steps[seen.asked];
      seen.asked += 1;
      if (!step) throw new Error('one request too many');
      return step(options);
    },
  });
  return seen;
}

// ---------- turns ----------

const STOPPED = 'Stopped before it was done.';
const deps: WorkDeps = {
  state: async () => ({ mode: 'on', featuresOn: true }),
  text: async () => STOPPED,
  run: runCall,
};
type Turn = schemas.AssistantTurn;
type Message = NonNullable<Turn['message']>;

const message = (over: Partial<schemas.AssistantSend> = {}): schemas.AssistantSend => ({
  turnId: newId(),
  conversationId: null,
  text: 'Which firms are there?',
  ...over,
});
/** `assistant.send` as TAS1S04 will write it: a handler only calls these. */
async function send(
  input: schemas.AssistantSend,
  { ctx = me, counted = async () => null as schemas.TurnRefusal | null } = {},
): Promise<Turn> {
  await endLeft(ctx, deps);
  const started = await startTurn(ctx, input, counted);
  if ('answer' in started) return started.answer;
  const { row, lease } = started;
  if (!lease) return showTurn(ctx, row);
  const worked = await workOn(ctx, { row, lease }, Date.now(), deps);
  return showTurn(ctx, worked.row, worked.written);
}
/** `assistant.continue`, once the lease of a killed call is over. */
async function goOn(turnId: string, ctx = me): Promise<Turn> {
  const row = await rowOf(turnId);
  if (row.leaseId !== null) await leaseOver(user, turnId);
  const taken = await takeLease(user.db, user.actor, turnId);
  if (!('lease' in taken)) throw new Error(`no lease: ${taken.none}`);
  const worked = await workOn(ctx, taken, Date.now(), deps);
  return showTurn(ctx, worked.row, worked.written);
}
const rowOf = async (turnId: string) => (await readTurn(ws.db, user.userId, turnId)) as TurnRow;
const look = async (turnId: string, ctx = me) => showTurn(ctx, await rowOf(turnId));

interface Held {
  row: TurnRow;
  lease: Lease;
}
const start = (over: Partial<NewTurn> = {}): Promise<Held> =>
  leasedTurn(user, { accessDigest: digestOf(me), text: 'Please', ...over });
const release = (turn: Held) => releaseTurn(ws.db, user.actor, turn.lease, nothingLeft());
/** Nobody has worked on the turn for so long. */
const leftFor = (turn: Held, seconds: number) =>
  changeRow(
    user,
    turn.row.id,
    `lease_until = case when lease_id is null then null else now() - interval '${seconds} seconds' end,
     updated_at = now() - interval '${seconds} seconds'`,
  );

// Begun by a call that holds the turn. What the switch begins needs a permit: `turn-autosave.test.ts`.
const BEGUN = { decidedBy: 'words', also: async () => {} } as unknown as Begin;
/** A create of the turn that is `running` and not carried out yet. */
async function begun(turn: Held, values: Record<string, unknown> = { [FIRM_NAME]: 'Saved' }) {
  const action = {
    kind: 'create' as const,
    typeId: FIRM,
    recordId: newId(),
    values: values as ValuesPatch,
  };
  const { row } = await storeInTurn(
    me,
    toolRun(turn),
    { name: 'propose_create', input: { typeId: FIRM, values } },
    { id: newId(), commandId: newId(), action },
    { dependsOn: [], begin: BEGUN },
  );
  return row;
}
const carryOut = (turn: Held, { id }: ProposalRow) =>
  confirmProposal(me, id, { decidedBy: 'words', lease: turn.lease, begun: 'now' });
/** A record the turn has saved. */
async function saved(turn: Held, values?: Record<string, unknown>): Promise<ProposalRow> {
  const row = await begun(turn, values);
  await carryOut(turn, row);
  return row;
}
/** An open proposal of the turn. */
async function open(turn: Held, name = 'Open'): Promise<string> {
  const values = { [FIRM_NAME]: name };
  const said = await caller(me, toolRun(turn))('propose_create', { typeId: FIRM, values });
  return (said as { proposalId: string }).proposalId;
}
const proposalsOf = (turnId: string) => turnProposals(ws.db, user.userId, turnId);

// ---------- conversations ----------

const exchange = (text = 'Before', over: Partial<Exchange> = {}) => ({
  accessDigest: digestOf(me),
  messageId: newId(),
  text,
  answer: {
    parts: [{ kind: 'text' as const, text: `Answer to ${text}` }],
    stopped: 'done' as const,
    grounds: {},
    groundsOverflow: false,
    model: 'stand-in',
    tokens: 1,
    proposals: [],
  },
  keepDays: 1,
  ...over,
});
/** A conversation of the user with so many exchanges. */
async function conversation(exchanges = 1): Promise<string> {
  const { conversationId } = await createConversation(ws.db, user.actor, exchange());
  for (let i = 1; i < exchanges; i += 1) {
    await appendExchange(ws.db, user.actor, conversationId, exchange());
  }
  return conversationId;
}
const get = (id: string, ctx = me) =>
  callProcedure(ai.conversationGet, { id }, { context: ctx as never });
/** The conversations and messages of the user, to see that nothing was added. */
async function stored() {
  const [n] = await asOwner<{ conversations: number; messages: number }>(
    ws.tenantId,
    `select (select count(*)::int from tenant.ai_conversations where tenant_id = $1) as conversations,
            (select count(*)::int from tenant.ai_messages where tenant_id = $1) as messages`,
  );
  return n;
}
const textIn = (parts: Message['parts'] | undefined) =>
  parts?.flatMap((p) => (p.kind === 'text' ? [p.text] : []));
const cardsIn = (parts: Message['parts'] | undefined) =>
  parts?.flatMap((p) => (p.kind === 'proposal' ? [[p.proposalId, p.state]] : []));

/** Nothing of what was typed or done is left in the row (S26). */
const isEmpty = {
  text: '',
  calls: [],
  parts: [],
  permit: null,
  typed: null,
  place: null,
  leaseId: null,
  leaseUntil: null,
};

const port = (over: Partial<EndPort> = {}): EndPort => ({
  db: ws.db,
  actor: user.actor,
  keepDays: 1,
  stoppedText: STOPPED,
  digest: digestOf(me),
  accessChanged: false,
  ...over,
});
const done = (over: Partial<TurnEnd> = {}): TurnEnd => ({
  text: 'The answer.',
  stopped: 'done',
  state: 'done',
  model: 'stand-in',
  ...over,
});

// ---------- the text of an end without an answer ----------

it('is asked for only when it is written', async () => {
  const text = vi.fn(async () => STOPPED);
  const answered = await leasedTurn(user, { accessDigest: digestOf(me) });
  await endTurn(port({ stoppedText: text }), answered, done());
  const plain = await leasedTurn(user, { accessDigest: digestOf(me) });
  await endTurn(port({ stoppedText: text }), plain, done({ state: 'stopped', text: '' }));
  expect(text).not.toHaveBeenCalled();
  const owing = await leasedTurn(user, { accessDigest: digestOf(me) });
  const card = await proposalOf(user, owing.row.id, 'confirmed');
  await endTurn(port({ stoppedText: text }), owing, done({ state: 'stopped', text: '' }));
  expect(text).toHaveBeenCalledTimes(1);
  const { conversationId } = (await readTurn(ws.db, user.userId, owing.row.id)) as TurnRow;
  const [said] = await asOwner<{ parts: unknown }>(
    ws.tenantId,
    `select parts from tenant.ai_messages
      where tenant_id = $1 and conversation_id = $2 and role = 'assistant'`,
    [conversationId],
  );
  expect(said?.parts).toEqual([
    { kind: 'text', text: STOPPED },
    { kind: 'proposal', proposalId: card },
  ]);
});

// ---------- one transaction ----------

describe('the end is one transaction', () => {
  it('a fault in `also` leaves nothing of a first message, nor of a tenth', async () => {
    const id = await conversation(9);
    const was = await stored();
    const also = async () => {
      throw new Error('lost');
    };
    await expect(
      createConversation(ws.db, user.actor, exchange('First', { also })),
    ).rejects.toThrow('lost');
    await expect(
      appendExchange(ws.db, user.actor, id, exchange('Tenth', { also })),
    ).rejects.toThrow('lost');
    expect(await stored()).toEqual(was);
    expect((await get(id)).messages).toHaveLength(18);
  });

  it.each([
    ['a first', 'ai.conversation_create', 0],
    ['a tenth', 'ai.message_add', 9],
  ])('of %s message, and a cancel just before it takes it all back', async (_, action, n) => {
    const conversationId = n === 0 ? null : await conversation(n);
    const was = await stored();
    const turn = await start({ conversationId, place: { typeId: FIRM }, typed: [] });
    const row = await saved(turn);
    before.set(action, () => cancelTurn(ws.db, user.actor, turn.row.id));
    await expect(endTurn(port(), turn, done())).rejects.toThrow(TurnLostError);
    expect(await stored()).toEqual(was);
    expect(await proposalsOf(turn.row.id)).toMatchObject([{ conversationId: null }]);

    const after = await cancelAndEnd(me, turn.row.id, deps);
    expect(after).toMatchObject({ state: 'cancelled', code: null, ...isEmpty });
    expect(await proposalsOf(turn.row.id)).toMatchObject([
      { id: row.id, conversationId: after?.conversationId, messageSeq: n * 2 + 2 },
    ]);
    if (conversationId) expect(after?.conversationId).toBe(conversationId);
    // The event of the turn goes out with the one of the conversation.
    const { events } = await trailOf(user, turn.row.id);
    const { id: turnId, userId } = turn.row;
    const cancelled = events.filter(({ payload }) => payload.state === 'cancelled');
    const event = { topic: 'assistant.turn', payload: { turnId, userId, state: 'cancelled' } };
    expect(cancelled).toEqual([event, event]);
  });

  it('what the last step left is stored with it', async () => {
    const firm = await add(FIRM, { [FIRM_NAME]: 'Seen' });
    const turn = await start();
    const card = await open(turn);
    const page = { kind: 'page' as const, pageId: newId() };
    const last = nothingLeft({
      counters: { steps: 1, toolCalls: 2, tokens: 30, costMicroUsd: 4 },
      grounds: { grounds: { [FIRM]: [firm] }, overflow: false },
      parts: [{ kind: 'record', typeId: FIRM, id: firm }, page],
    });
    const { row, written } = await endTurn(port(), turn, done({ last, code: 'limit_calls' }));
    expect(row).toMatchObject({
      ...isEmpty,
      state: 'done',
      code: 'limit_calls',
      steps: 1,
      toolCalls: 3,
      tokens: 30,
      costMicroUsd: 4,
      grounds: { [FIRM]: [firm] },
      conversationId: written?.conversationId,
    });
    expect(written?.message.parts).toEqual([
      { kind: 'text', text: 'The answer.' },
      ...last.parts,
      { kind: 'proposal', proposalId: card },
    ]);
    const [message] = await asOwner(
      ws.tenantId,
      `select grounds, tokens from tenant.ai_messages
        where tenant_id = $1 and conversation_id = $2 and seq = 2`,
      [row.conversationId],
    );
    expect(message).toEqual({ grounds: { [FIRM]: [firm] }, tokens: 30 });
  });

  it('another call has just written it: its row is answered, and nothing is stored twice', async () => {
    const turn = await start();
    await saved(turn);
    let first: Awaited<ReturnType<typeof endTurn>> | undefined;
    before.set('ai.conversation_create', async () => {
      first = await endTurn(port(), turn, done({ text: 'First.' }));
    });
    const was = await stored();
    expect(await endTurn(port(), turn, done({ text: 'Second.' }))).toEqual({ row: first?.row });
    expect(await stored()).toEqual({
      conversations: (was?.conversations ?? 0) + 1,
      messages: (was?.messages ?? 0) + 2,
    });
    expect(textIn((await look(turn.row.id)).message?.parts)).toEqual(['First.']);
  });

  it('after a change of access no word of the model is in it', async () => {
    const turn = await start();
    const row = await saved(turn);
    const last = nothingLeft({ parts: [{ kind: 'page', pageId: newId() }] });
    const { row: ended, written } = await endTurn(
      port({ accessChanged: true }),
      turn,
      done({ last }),
    );
    expect([written, ended.groundsOverflow]).toEqual([undefined, true]);
    const [reply] = await asOwner(
      ws.tenantId,
      `select parts, stopped, grounds_overflow from tenant.ai_messages
        where tenant_id = $1 and conversation_id = $2 and seq = 2`,
      [ended.conversationId],
    );
    expect(reply).toEqual({
      parts: [
        { kind: 'text', text: STOPPED },
        { kind: 'proposal', proposalId: row.id },
      ],
      stopped: 'step_limit',
      grounds_overflow: true,
    });
  });

  it('against a cancel and a second call, 200 times: one end', async () => {
    const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const ends = new Set<string>();
    for (let round = 0; round < 200; round += 1) {
      await clear();
      const conversationId = round % 2 === 0 ? null : await conversation();
      const turn = await start({ conversationId });
      const card = await proposalOf(user, turn.row.id, round % 3 === 0 ? 'proposed' : 'confirmed');
      await leaseOver(user, turn.row.id);
      const second = async () => {
        const taken = await takeLease(user.db, user.actor, turn.row.id);
        return 'lease' in taken ? endTurn(port(), taken, done({ text: 'Second.' })) : null;
      };
      const all = await Promise.allSettled([
        endTurn(port(), turn, done({ text: 'First.' })),
        // The cancel has less to do and would always be first.
        after(round % 20).then(() => cancelAndEnd(me, turn.row.id, deps)),
        after(round % 7).then(second),
      ]);
      for (const one of all) {
        // No deadlock, and no word of a key that is taken.
        if (one.status === 'rejected') expect(one.reason).toBeInstanceOf(TurnLostError);
      }
      const row = await rowOf(turn.row.id);
      expect(row).toMatchObject(isEmpty);
      expect(row.state).toMatch(/^(done|cancelled)$/);
      ends.add(row.state);
      const messages = await asOwner<{ n: number }>(
        ws.tenantId,
        `select count(*)::int as n from tenant.ai_messages m
          where tenant_id = $1 and parts @> $2::text::jsonb`,
        [JSON.stringify([{ proposalId: card }])],
      );
      expect(messages).toEqual([{ n: 1 }]);
      expect(await proposalsOf(turn.row.id)).toMatchObject([
        { conversationId: row.conversationId },
      ]);
    }
    expect([...ends].sort()).toEqual(['cancelled', 'done']);
  }, 180_000);
});

// ---------- the same message ----------

describe('the same message again', () => {
  const counter = () => vi.fn(async () => null);

  it('after `done`, and after the row is gone: the stored answer, no model, not counted', async () => {
    const input = message();
    const counted = counter();
    const model = scripted(says('Two.'));
    const first = await send(input, { counted });
    expect(first).toMatchObject({ state: 'done', message: { seq: 2, stopped: 'done' } });
    expect(textIn(first.message?.parts)).toEqual(['Two.']);
    expect([model.asked, counted.mock.calls.length]).toEqual([1, 1]);
    const was = await stored();

    expect(await send(input, { counted })).toEqual(first);
    await clear();
    expect(await send(input, { counted })).toEqual(first);
    expect(await rowOf(input.turnId)).toBeNull();
    expect([model.asked, counted.mock.calls.length]).toEqual([1, 1]);
    expect(await stored()).toEqual(was);
  });

  it('while it works: what is done so far, and how long to wait', async () => {
    const input = message();
    const counted = counter();
    const during: Turn[] = [];
    const model = scripted(uses('totals', count(FIRM)), async (options) => {
      during.push(await send(input, { counted }), await look(input.turnId));
      return says('Done.')(options);
    });
    const turn = await send(input, { counted });
    expect(turn.state).toBe('done');
    for (const seen of during) {
      expect(seen).toEqual({
        turnId: input.turnId,
        conversationId: null,
        state: 'working',
        progress: [{ key: 'assistant:progress.totals', typeId: FIRM }],
        retryAfterMs: 10_000,
      });
    }
    expect([during.length, model.asked, counted.mock.calls.length]).toEqual([2, 2, 1]);
  });

  it('from two browsers at once: one turn, one answer', async () => {
    for (let round = 0; round < 10; round += 1) {
      await clear();
      const input = message();
      const counted = counter();
      const model = scripted(says('Once.'));
      const was = await stored();
      const both = await Promise.all([send(input, { counted }), send(input, { counted })]);
      expect(both.map(({ state }) => state)).toContain('done');
      expect([model.asked, counted.mock.calls.length]).toEqual([1, 1]);
      expect(await stored()).toEqual({
        conversations: (was?.conversations ?? 0) + 1,
        messages: (was?.messages ?? 0) + 2,
      });
    }
  });

  it("a colleague's, with the row and without it, and the id of an answer: `NOT_FOUND`", async () => {
    const input = message();
    const counted = counter();
    const model = scripted(says('Mine.'));
    const { conversationId } = await send(input);
    await expect(startTurn(boss, input, counted)).rejects.toThrow(NotFoundError);
    await clear();
    await expect(startTurn(boss, input, counted)).rejects.toThrow(NotFoundError);
    const [reply] = await asOwner<{ id: string }>(
      ws.tenantId,
      `select id::text as id from tenant.ai_messages
        where tenant_id = $1 and conversation_id = $2 and role = 'assistant'`,
      [conversationId],
    );
    const again = message({ turnId: String(reply?.id) });
    await expect(startTurn(me, again, counted)).rejects.toThrow(NotFoundError);
    expect([model.asked, counted.mock.calls.length]).toEqual([1, 0]);
    expect(await rowOf(input.turnId)).toBeNull();
  });

  it('whose count was refused: `failed` with the code, and a repeat does not run it', async () => {
    const input = message({ place: { typeId: FIRM } });
    const model = scripted();
    const was = await stored();
    const refused = { turnId: input.turnId, conversationId: null, state: 'failed', progress: [] };
    const turn = await send(input, { counted: async () => 'user_day' });
    expect(turn).toEqual({ ...refused, code: 'user_day' });
    expect(await send(input)).toEqual(turn);
    expect(await rowOf(input.turnId)).toMatchObject(isEmpty);
    expect([model.asked, await stored()]).toEqual([0, was]);
  });

  it('whose count was refused while the database was busy: ended all the same', async () => {
    const input = message();
    const model = scripted();
    before.set('assistant.turn_end', isBusy);
    const turn = await send(input, { counted: async () => 'user_day' });
    expect(turn).toMatchObject({ state: 'failed', code: 'user_day' });
    expect(before.size).toBe(0);
    expect(await rowOf(input.turnId)).toMatchObject({ state: 'failed', ...isEmpty });
    expect(model.asked).toBe(0);
  });
});

const count = (typeId: string) => ({ typeId, measures: [{ fn: 'count' }] });

// ---------- the conversation takes no more ----------

describe('a conversation that takes no more', () => {
  const REFUSED = [
    ['full', 'conversation_full'],
    ['removed', 'conversation_closed'],
    ['closed', 'conversation_closed'],
  ] as const;
  const refuse = async (how: string, id: string) => {
    if (how === 'full') {
      for (let i = 0; i < 19; i += 1) await appendExchange(ws.db, user.actor, id, exchange());
    } else if (how === 'removed') await removeConversation(ws.db, user.actor, id);
    else await closeConversation(ws.db, user.actor, id, 'a'.repeat(64));
  };

  it.each(REFUSED)('%s, after a save: all is told in a new one', async (how) => {
    const conversationId = await conversation();
    const turn = await start({ conversationId });
    const row = await saved(turn);
    await refuse(how, conversationId);
    scripted(says('I saved it.'));
    const worked = await workOn(me, turn, Date.now(), deps);
    expect(worked.row).toMatchObject({ state: 'done', code: null });
    expect(worked.row.conversationId).not.toBe(conversationId);
    const told = await get(String(worked.row.conversationId));
    expect(told).toMatchObject({ title: 'Please', closed: false });
    expect(told.messages.map(({ role: by }) => by)).toEqual(['user', 'assistant']);
    expect(textIn(told.messages[1]?.parts)).toEqual(['I saved it.']);
    expect(cardsIn(told.messages[1]?.parts)).toEqual([[row.id, 'confirmed']]);
  });

  it.each(REFUSED)('%s, without a save: only the state', async (how, code) => {
    const conversationId = await conversation();
    const turn = await start({ conversationId });
    await refuse(how, conversationId);
    const was = await stored();
    scripted(says('Nothing to tell.'));
    const { row, written } = await workOn(me, turn, Date.now(), deps);
    expect(row).toMatchObject({ state: 'stopped', code, conversationId, ...isEmpty });
    expect([written, await stored()]).toEqual([undefined, was]);
    expect(await showTurn(me, row)).not.toHaveProperty('message');
  });

  it('two turns at 38 messages, each with a save: both are told', async () => {
    const conversationId = await conversation(19);
    const turns = [await start({ conversationId }), await start({ conversationId })];
    for (const turn of turns) await saved(turn);
    scripted(says('One.'), says('Two.'));
    const ended = await Promise.all(turns.map((turn) => workOn(me, turn, Date.now(), deps)));
    const places = ended.map(({ row }) => row.conversationId);
    expect(places.filter((id) => id === conversationId)).toHaveLength(1);
    for (const { row } of ended) {
      const { messages } = await get(String(row.conversationId));
      const [card] = await proposalsOf(row.id);
      expect(cardsIn(messages.at(-1)?.parts)).toEqual([[card?.id, 'confirmed']]);
    }
  });
});

// ---------- without an answer ----------

describe('an end without an answer', () => {
  const ENDS = [
    ['cancelled', null],
    ['stopped', 'assistant_off'],
    ['failed', 'ai_request'],
  ] as const;
  const end = async (turn: Held, state: (typeof ENDS)[number][0]) => {
    if (state === 'cancelled') return cancelAndEnd(me, turn.row.id, deps);
    const off = { ...deps, state: async () => ({ mode: 'off' as const, featuresOn: true }) };
    scripted(fails(400));
    return (await workOn(me, turn, Date.now(), state === 'failed' ? deps : off)).row;
  };

  it.each(ENDS)(
    '%s: tells of a save and of an open proposal, else nothing',
    async (state, code) => {
      for (const what of ['save', 'open', 'nothing']) {
        const turn = await start({ place: { typeId: FIRM } });
        const card =
          what === 'save' ? (await saved(turn)).id : what === 'open' ? await open(turn) : null;
        const was = await stored();
        const row = await end(turn, state);
        expect(row).toMatchObject({ state, code, ...isEmpty });
        const shown = await look(turn.row.id);
        if (card === null) {
          expect(shown).not.toHaveProperty('message');
          expect(await stored()).toEqual(was);
          continue;
        }
        expect(shown.message).toMatchObject({ seq: 2, stopped: 'step_limit' });
        expect(textIn(shown.message?.parts)).toEqual([STOPPED]);
        expect(cardsIn(shown.message?.parts)).toEqual([
          [card, what === 'save' ? 'confirmed' : 'proposed'],
        ]);
        const { messages } = await get(String(row?.conversationId));
        expect(textIn(messages[0]?.parts)).toEqual(['Please']);
        expect(messages[1]?.parts).toEqual(shown.message?.parts);
      }
      // The provider's refusal was reported once, and nothing else was an error.
      expect(reported).toHaveBeenCalledTimes(state === 'failed' ? 3 : 0);
    },
  );

  it('a save that is under way at the cancel: its card says what came of it', async () => {
    const turn = await start();
    const row = await begun(turn);
    await cancelAndEnd(me, turn.row.id, deps);
    const cards = async () => cardsIn((await look(turn.row.id)).message?.parts);
    expect(await cards()).toEqual([[row.id, 'running']]);
    // Decided before the cancel: the call that began it finishes it.
    await carryOut(turn, row);
    expect(await cards()).toEqual([[row.id, 'confirmed']]);
  });

  it('a save whose call died before it said so is `confirmed` at the end', async () => {
    const turn = await start();
    const row = await begun(turn);
    before.set('ai.action_confirm', dies);
    await expect(carryOut(turn, row)).rejects.toThrow('killed');
    expect(await proposalsOf(turn.row.id)).toMatchObject([{ state: 'running' }]);
    await cancelAndEnd(me, turn.row.id, deps);
    expect(await proposalsOf(turn.row.id)).toMatchObject([
      { state: 'confirmed', decidedBy: 'words', result: { recordId: row.recordId } },
    ]);
  });

  it('one that was called failed, but was made, is told as saved', async () => {
    const turn = await start();
    const row = await saved(turn);
    await asOwner(
      ws.tenantId,
      `update tenant.ai_proposals set state = 'failed', result = '{"code":"conflict"}'
        where tenant_id = $1 and id = $2`,
      [row.id],
    );
    const { row: ended } = await endTurn(port(), turn, done({ state: 'stopped' }));
    expect(cardsIn((await showTurn(me, ended)).message?.parts)).toEqual([[row.id, 'confirmed']]);
  });

  it.each([1, 2])('a cancel that finds no room %i times', async (times) => {
    const turn = await start();
    await saved(turn);
    before.set('ai.conversation_create', async () => {
      if (times === 2) before.set('ai.conversation_create', isBusy);
      await isBusy();
    });
    const row = await cancelAndEnd(me, turn.row.id, deps);
    // Left to the next `send` after the second.
    expect(row).toMatchObject({ state: 'cancelled', text: times === 1 ? '' : 'Please' });
    expect(reported).not.toHaveBeenCalled();
  });

  it.each([null, 'existing'])(
    'killed between the cancel and the end (conversation: %s): the next `send` tells it',
    async (which) => {
      const conversationId = which === null ? null : await conversation();
      const turn = await start({ conversationId });
      const row = await saved(turn);
      before.set(which === null ? 'ai.conversation_create' : 'ai.message_add', dies);
      await cancelAndEnd(me, turn.row.id, deps);
      expect(await rowOf(turn.row.id)).toMatchObject({ state: 'cancelled', text: 'Please' });
      expect(await look(turn.row.id)).not.toHaveProperty('message');

      scripted(says('Another.'));
      await send(message());
      const ended = await rowOf(turn.row.id);
      expect(ended).toMatchObject({ state: 'cancelled', code: null, ...isEmpty });
      if (conversationId) expect(ended.conversationId).toBe(conversationId);
      const { messages } = await get(String(ended.conversationId));
      expect(cardsIn(messages.at(-1)?.parts)).toEqual([[row.id, 'confirmed']]);
    },
  );

  it('cancelled, and the proposal is all it holds: told', async () => {
    const turn = await start({ text: '' });
    const card = await proposalOf(user, turn.row.id, 'confirmed');
    const row = await cancelAndEnd(me, turn.row.id, deps);
    expect(await proposalsOf(turn.row.id)).toMatchObject([
      { id: card, conversationId: row?.conversationId, messageSeq: 2 },
    ]);
    expect(row?.conversationId).not.toBeNull();
  });

  it('cancelled twice, and after it ended: one end', async () => {
    const turn = await start();
    await saved(turn);
    const first = await cancelAndEnd(me, turn.row.id, deps);
    const was = await stored();
    expect(await cancelAndEnd(me, turn.row.id, deps)).toEqual(first);
    expect(await stored()).toEqual(was);
    expect(await cancelAndEnd(boss, turn.row.id, deps)).toBeNull();
  });
});

// ---------- turns left alone ----------

describe('a turn that was left alone', () => {
  it('after a save: the next `send` tells it', async () => {
    const turn = await start();
    const row = await saved(turn);
    await leftFor(turn, 119);
    await endLeft(me, deps);
    expect(await rowOf(turn.row.id)).toMatchObject({ state: 'working' });
    await leftFor(turn, 121);
    scripted(says('Another.'));
    await send(message());
    const ended = await rowOf(turn.row.id);
    expect(ended).toMatchObject({ state: 'stopped', code: 'left', ...isEmpty });
    const { messages } = await get(String(ended.conversationId));
    expect(textIn(messages[1]?.parts)).toEqual([STOPPED]);
    expect(cardsIn(messages[1]?.parts)).toEqual([[row.id, 'confirmed']]);
  });

  it('is not ended when it was taken and given back since it was listed', async () => {
    const [first, second] = [await start(), await start()];
    for (const turn of [first, second]) {
      await saved(turn);
      await leftFor(turn, 300);
    }
    // The end of the first comes before the turn of the second.
    before.set('ai.conversation_create', async () => {
      const taken = await takeLease(user.db, user.actor, second.row.id);
      if (!('lease' in taken)) throw new Error('no lease');
      await release(taken as Held);
    });
    await endLeft(me, deps);
    expect(await rowOf(first.row.id)).toMatchObject({ state: 'stopped' });
    expect(await rowOf(second.row.id)).toMatchObject({ state: 'working', text: 'Please' });
    expect(await proposalsOf(second.row.id)).toMatchObject([{ conversationId: null }]);
    expect(reported).not.toHaveBeenCalled();
  });

  it('cancelled, and its open proposal dismissed: only emptied', async () => {
    const turn = await start({ place: { typeId: FIRM } });
    await open(turn);
    await cancelTurn(ws.db, user.actor, turn.row.id);
    await dismissedOf(user, turn.row.id);
    const was = await stored();
    await endLeft(me, deps);
    expect(await rowOf(turn.row.id)).toMatchObject({ state: 'cancelled', ...isEmpty });
    expect(await stored()).toEqual(was);
    expect(await look(turn.row.id)).not.toHaveProperty('message');
  });

  it.each([
    ['with nothing', 'assistant.turn_end'],
    ['with a save', 'ai.conversation_create'],
  ])('%s, and a call proposes something just before the end: not ended', async (what, action) => {
    const turn = await start();
    if (what === 'with a save') await saved(turn);
    await release(turn);
    let card = '';
    before.set(action, async () => {
      const taken = await takeLease(user.db, user.actor, turn.row.id);
      if (!('lease' in taken)) throw new Error('no lease');
      card = await open(taken);
      await release(taken);
    });
    const was = await stored();
    // As the end of a turn that never got a lease: nobody looks at its age.
    const free = { row: await rowOf(turn.row.id), lease: null };
    await expect(endTurn(port(), free, done({ state: 'stopped' }))).rejects.toThrow(TurnLostError);
    expect(await rowOf(turn.row.id)).toMatchObject({ state: 'working', text: 'Please' });
    expect((await proposalsOf(turn.row.id)).at(-1)).toMatchObject({
      id: card,
      conversationId: null,
    });
    expect(await stored()).toEqual(was);
  });

  it('is left to the next `send` when there is no room, and so are the others', async () => {
    const turns = [await start(), await start()];
    for (const turn of turns) {
      await saved(turn);
      await leftFor(turn, 300);
    }
    before.set('ai.conversation_create', isBusy);
    await endLeft(me, deps);
    for (const { row } of turns) expect((await rowOf(row.id)).state).toBe('working');
    await endLeft(me, deps);
    for (const { row } of turns) expect((await rowOf(row.id)).state).toBe('stopped');
    expect(reported).not.toHaveBeenCalled();
  });

  it('five at most, the oldest first; one that cannot be ended does not stop the others', async () => {
    const turns: Held[] = [];
    for (let i = 0; i < 6; i += 1) {
      const turn = await start();
      await saved(turn);
      await leftFor(turn, 1000 - i);
      turns.push(turn);
    }
    await proposalOf(user, turns[5]?.row.id ?? '');
    before.set('ai.conversation_create', dies);
    await endLeft(me, deps);
    const states = await Promise.all(turns.map(async ({ row }) => (await rowOf(row.id)).state));
    expect(states).toEqual(['working', 'stopped', 'stopped', 'stopped', 'stopped', 'working']);
    expect(reported).toHaveBeenCalledTimes(1);
    expect(String(reported.mock.calls[0]?.[0])).not.toContain('killed');
    // A colleague's `send` ends none of them.
    await endLeft(boss, deps);
    expect(await rowOf(turns[5]?.row.id ?? '')).toMatchObject({ state: 'working' });
  });
});

// ---------- what is told once the answer may not be shown ----------

const MARKER = 'MARKER-7731';
const list = (typeId: string, id: string, value: string) => ({
  typeId,
  filter: { v: 1, root: { op: 'eq', left: { field: id }, right: { value } } },
});

describe('a save is told, and nothing else', () => {
  const LOSSES = [
    'a role taken',
    'a field hidden',
    'a record out of reach',
    'an overflow',
  ] as const;
  const ENDS = ['going on', 'cancel', 'the next send'] as const;
  type Loss = (typeof LOSSES)[number];

  /** A turn that read a marker; `save`: one record saved with it, beside an open card that has it. */
  async function marked(loss: Loss, save: boolean) {
    const name = `Seen ${newId()}`;
    const seen = await add(SEEN, { [SEEN_NAME]: name, [SEEN_NOTE]: MARKER });
    const turn = await start();
    const run = toolRun(turn);
    const use = caller(me, run);
    await use('list_records', list(SEEN, SEEN_NAME, name));
    await use('propose_create', {
      typeId: FIRM,
      values: { [FIRM_NAME]: 'Card', [FIRM_NOTE]: MARKER },
    });
    let row: ProposalRow | undefined;
    if (save) {
      row = await begun(
        { row: run.held.row, lease: turn.lease },
        { [FIRM_NAME]: 'Kept', [FIRM_NOTE]: MARKER },
      );
      await carryOut(turn, row);
    }
    if (loss === 'an overflow') await changeRow(user, turn.row.id, 'grounds_overflow = true');
    return { turn, seen, row };
  }
  async function lose(loss: Loss, seen: string): Promise<TenantContext> {
    if (loss === 'a role taken') return withRoles(NONE);
    if (loss === 'a field hidden') return withRoles(HIDES);
    if (loss === 'a record out of reach') {
      const values = { [SEEN_NAME]: 'Gone' } as ValuesPatch;
      await boss.store.update(SEEN, seen, { expectedVersion: 1, values });
    }
    return me;
  }
  async function end(turn: Held, how: (typeof ENDS)[number], ctx: TenantContext) {
    const { id } = turn.row;
    if (how === 'cancel') return cancelAndEnd(ctx, id, deps);
    if (how === 'the next send') {
      await leftFor(turn, 300);
      return endLeft(ctx, deps);
    }
    scripted(says(`I saved ${MARKER}.`));
    return goOn(id, ctx);
  }
  /** Every way to look at the turn: its message, and the answer of the conversation. */
  async function looks(turnId: string, ctx: TenantContext) {
    const { conversationId } = await rowOf(turnId);
    const conv = conversationId === null ? null : await get(conversationId, ctx);
    const model = scripted();
    const input = message({ turnId });
    const seen = [await look(turnId, ctx), await send(input, { ctx })];
    expect(model.asked).toBe(0);
    expect(seen[1]).toEqual(seen[0]);
    return { conv, seen, answers: conv?.messages.filter((m) => m.role === 'assistant') ?? [] };
  }

  it.each(LOSSES.flatMap((loss) => ENDS.map((how) => [loss, how] as const)))(
    '%s, ended by %s',
    async (loss, how) => {
      const { turn, seen, row } = await marked(loss, true);
      const ctx = await lose(loss, seen);
      await end(turn, how, ctx);
      // Never shown whole again, also when the record comes back.
      const overflows = loss !== 'a record out of reach' || how === 'going on';
      expect(await rowOf(turn.row.id)).toMatchObject({ groundsOverflow: overflows, ...isEmpty });
      const mayRead = loss !== 'a role taken';
      const part = {
        kind: 'proposal',
        proposalId: row?.id,
        action: 'create',
        state: 'confirmed',
        expiresAt: row?.expiresAt,
        ...(mayRead ? { typeId: FIRM, recordId: row?.recordId } : {}),
      };
      const check = async (by: TenantContext, closed: boolean) => {
        const all = await looks(turn.row.id, by);
        expect(JSON.stringify(all)).not.toContain(MARKER);
        expect(all.conv?.closed).toBe(closed);
        expect(all.answers).toMatchObject([{ withheld: true, parts: [part] }]);
        // Of a closed conversation not even the question.
        expect(all.conv?.messages).toHaveLength(closed ? 1 : 2);
        for (const { message: told } of all.seen) expect(told?.parts).toEqual([part]);
      };
      await check(ctx, false);
      // Another right more: the conversation is closed for good.
      const roles = { 'a role taken': NONE, 'a field hidden': HIDES }[loss as string] ?? ROLE;
      await check(await withRoles(roles, MORE), true);
      // The row is gone: the stored question is found.
      await clear();
      const late = await startTurn(
        await withRoles(roles, MORE),
        message({ turnId: turn.row.id }),
        dies,
      );
      expect(late).toMatchObject({ answer: { message: { parts: [part] } } });
      expect(JSON.stringify(late)).not.toContain(MARKER);
    },
  );

  it('of a whole answer, once its conversation is closed; its record only while it is there', async () => {
    const turn = await start();
    const row = await saved(turn, { [FIRM_NAME]: 'Kept', [FIRM_NOTE]: MARKER });
    await open(turn, MARKER);
    const { written } = await endTurn(port(), turn, done({ text: MARKER }));
    expect(JSON.stringify(await looks(turn.row.id, me))).toContain(MARKER);
    const ctx = await withRoles(ROLE, MORE);
    const bare = { proposalId: row.id, state: 'confirmed', typeId: FIRM };
    const shown = await looks(turn.row.id, ctx);
    expect(JSON.stringify(shown)).not.toContain(MARKER);
    expect(shown.seen[0]?.message?.parts).toMatchObject([{ ...bare, recordId: row.recordId }]);
    expect(shown.answers[0]?.parts).toEqual(shown.seen[0]?.message?.parts);
    await boss.store.remove(FIRM, String(row.recordId), { expectedVersion: 1 });
    const [part] = (await get(String(written?.conversationId), ctx)).messages[0]?.parts ?? [];
    expect(part).toMatchObject(bare);
    expect(part).not.toHaveProperty('recordId');
  });

  it('an answer of the chat tells nothing of its proposals, withheld or closed', async () => {
    const made = exchange('Chat');
    const [proposalId, values] = [newId(), { [FIRM_NAME]: MARKER } as ValuesPatch];
    const action = { kind: 'create' as const, typeId: FIRM, recordId: newId(), values };
    const { conversationId } = await createConversation(ws.db, user.actor, {
      ...made,
      answer: {
        ...made.answer,
        parts: [{ kind: 'proposal', proposalId }],
        proposals: [{ id: proposalId, commandId: newId(), action }],
        groundsOverflow: true,
      },
    });
    await asOwner(
      ws.tenantId,
      `update tenant.ai_proposals set state = 'confirmed' where tenant_id = $1 and id = $2`,
      [proposalId],
    );
    expect((await get(conversationId)).messages[1]).toMatchObject({ withheld: true, parts: [] });
    const closed = await get(conversationId, await withRoles(NONE));
    expect(closed).toMatchObject({ closed: true, messages: [] });
  });

  it.each(LOSSES)('%s, without a save: nothing of it', async (loss) => {
    const { turn, seen } = await marked(loss, false);
    const ctx = await lose(loss, seen);
    await cancelAndEnd(ctx, turn.row.id, deps);
    const all = await looks(turn.row.id, ctx);
    expect(JSON.stringify(all)).not.toContain(MARKER);
    expect(all.answers).toMatchObject([{ withheld: true, parts: [] }]);
    for (const { message: told } of all.seen) expect(told?.parts).toEqual([]);
  });

  it('nothing of it once the user removed the conversation', async () => {
    const turn = await start();
    await saved(turn);
    const ended = await cancelAndEnd(me, turn.row.id, deps);
    await removeConversation(ws.db, user.actor, String(ended?.conversationId));
    expect(await look(turn.row.id)).not.toHaveProperty('message');
    expect(await send(message({ turnId: turn.row.id }))).not.toHaveProperty('message');
  });

  it('`ai.converse` with the id of the turn: refused when closed, else the bare part', async () => {
    const { turn, row } = await marked('an overflow', true);
    await cancelAndEnd(me, turn.row.id, deps);
    const converse = (ctx: TenantContext) =>
      callProcedure(
        ai.converse,
        { conversationId: null, messageId: turn.row.id, text: 'Please' },
        { context: ctx as never },
      );
    const again = await converse(me);
    expect(cardsIn(again.message.parts)).toEqual([[row?.id, 'confirmed']]);
    expect(JSON.stringify(again)).not.toContain(MARKER);
    await expect(converse(await withRoles(NONE))).rejects.toMatchObject({
      data: { issues: [{ path: 'conversationId', code: 'conversation_closed' }] },
    });
  });

  it('one that nobody can say of yet is told too, dismissed and failed ones are not', async () => {
    const turn = await start();
    const ids: Record<string, string> = {};
    for (const state of ['running', 'unknown', 'proposed', 'dismissed', 'failed']) {
      ids[state] = await proposalOf(user, turn.row.id, state);
    }
    // Begun by the code of before the assistant.
    const old = await proposalOf(user, turn.row.id);
    await asOwner(
      ws.tenantId,
      'update tenant.ai_proposals set decided_at = now() where tenant_id = $1 and id = $2',
      [old],
    );
    await changeRow(user, turn.row.id, 'grounds_overflow = true');
    await cancelAndEnd(me, turn.row.id, deps);
    const { message: told } = await look(turn.row.id);
    expect(Object.fromEntries(cardsIn(told?.parts) ?? [])).toEqual({
      [String(ids.running)]: 'running',
      [String(ids.unknown)]: 'unknown',
      [old]: 'running',
    });
    // Its type is none of this workspace.
    for (const part of told?.parts ?? []) expect(part).not.toHaveProperty('typeId');
  });
});

describe('an answer drawn from more records than can be noted', () => {
  it('is shown by the call that finished it, and withheld afterwards', async () => {
    scripted(uses('totals', count(MANY)), says('There are 201.'));
    const input = message();
    const first = await send(input);
    expect(textIn(first.message?.parts)).toEqual(['There are 201.']);
    for (const again of [await look(input.turnId), await send(input)]) {
      expect(again).toMatchObject({
        state: 'done',
        message: { seq: 2, stopped: 'done', parts: [] },
      });
    }
    const { messages } = await get(String(first.conversationId));
    expect(messages[1]).toMatchObject({ withheld: true, parts: [] });
  });
});

// ---------- when something fails ----------

describe('a call that cannot finish', () => {
  it('for a busy database at the start: the lease is given back, the call not counted', async () => {
    const turn = await start();
    await saved(turn);
    // The entry of the save is missing, so that going on writes.
    await changeRow(user, turn.row.id, `calls = '[]'`);
    before.set('assistant.turn_calls', isBusy);
    const model = scripted();
    const worked = await workOn(me, turn, Date.now(), deps);
    expect(worked).toMatchObject({ row: { state: 'working', attempts: 0, leaseId: null } });
    expect([worked.retryAfterMs, model.asked]).toEqual([expect.any(Number), 0]);
    scripted(says('Now.'));
    expect(await goOn(turn.row.id)).toMatchObject({ state: 'done' });
  });

  it('for an action that could not be read again: busy waits, a failure is reported once', async () => {
    const given = { action: 'records.get', input: { typeId: FIRM, id: newId() } };
    const calls = [{ n: 1, name: 'use_action', input: given, outcome: 'read' }];
    const reads = async (get: () => Promise<never>) => {
      const { row, lease } = await start();
      await changeRow(user, row.id, `calls = '${JSON.stringify(calls)}'`);
      const turn = { row: { ...row, calls }, lease };
      const model = scripted();
      const runtime = { ...me.runtime, features: ['core'] };
      const ctx = { ...me, runtime, store: { ...me.store, get } };
      const worked = await workOn(ctx, turn, Date.now(), deps);
      expect(model.asked).toBe(0);
      return worked;
    };
    expect(await reads(isBusy)).toMatchObject({
      row: { state: 'working', attempts: 0, leaseId: null },
      retryAfterMs: expect.any(Number),
    });
    expect(reported).not.toHaveBeenCalled();
    expect(await reads(dies)).toMatchObject({ row: { state: 'failed', code: 'internal' } });
    expect(reported).toHaveBeenCalledTimes(1);
  });

  it('for a busy provider: `working`, with the time to wait; one that is down is thrown', async () => {
    const turn = await start();
    scripted(fails(429));
    const worked = await workOn(me, turn, Date.now(), deps);
    expect(worked).toMatchObject({
      row: { state: 'working', leaseId: null },
      retryAfterMs: 10_000,
    });
    expect(await showTurn(me, worked.row)).not.toHaveProperty('retryAfterMs');
    scripted(fails(500));
    await expect(goOn(turn.row.id)).rejects.toThrow(ModelUnavailableError);
    expect(await rowOf(turn.row.id)).toMatchObject({ state: 'working', leaseId: null });
  });

  it('for a busy database at the end: tried twice, then left `working`', async () => {
    const input = message();
    scripted(says('At last.'));
    before.set('ai.conversation_create', isBusy);
    expect(await send(input)).toMatchObject({ state: 'done', message: { seq: 2 } });

    const turn = await start();
    scripted(says('Too busy.'));
    const again = async () => {
      before.set('ai.conversation_create', isBusy);
      await isBusy();
    };
    before.set('ai.conversation_create', again);
    const worked = await workOn(me, turn, Date.now(), deps);
    before.clear();
    expect(worked).toMatchObject({ row: { state: 'working' }, retryAfterMs: expect.any(Number) });
    expect(worked).not.toHaveProperty('written');
    expect(reported).not.toHaveBeenCalled();
  });

  it('for an error of our own: `failed`, reported once, and a save is told', async () => {
    const turn = await start();
    const row = await saved(turn);
    scripted(says('Never stored.'));
    before.set('ai.conversation_create', dies);
    const worked = await workOn(me, turn, Date.now(), deps);
    expect(worked).toMatchObject({ row: { state: 'failed', code: 'internal', ...isEmpty } });
    expect(worked).not.toHaveProperty('written');
    const { message: told } = await showTurn(me, worked.row);
    expect(textIn(told?.parts)).toEqual([STOPPED]);
    expect(cardsIn(told?.parts)).toEqual([[row.id, 'confirmed']]);
    expect(reported).toHaveBeenCalledTimes(1);
    expect(String(reported.mock.calls[0]?.[0])).not.toContain('killed');
  });

  it('because it was cancelled or another call took the turn: the row as it is now', async () => {
    const turn = await start();
    scripted(async (options) => {
      await cancelTurn(ws.db, user.actor, turn.row.id);
      return says('Too late.')(options);
    });
    const was = await stored();
    const { row, written } = await workOn(me, turn, Date.now(), deps);
    expect([row.state, written, await stored()]).toEqual(['cancelled', undefined, was]);
    await clear();
    const taken = await start();
    await leaseOver(user, taken.row.id);
    await takeLease(user.db, user.actor, taken.row.id);
    scripted();
    const other = await workOn(me, taken, Date.now(), deps);
    expect(other.row).toMatchObject({ state: 'working', attempts: 2 });
    expect(reported).not.toHaveBeenCalled();
  });

  it('a text that `jsonb` refuses is stored all the same', async () => {
    const turn = await start();
    await saved(turn);
    const { written } = await endTurn(port(), turn, done({ text: 'a\u0000b\ud800c' }));
    expect(textIn(written?.message.parts as Message['parts'])).toEqual(['a\ufffdb\ufffdc']);
  });

  it('whose id a question of the chat has taken: the save is told, and the turn ends', async () => {
    const turn = await start();
    const row = await saved(turn);
    await createConversation(ws.db, user.actor, exchange('Chat', { messageId: turn.row.id }));
    const { row: ended, written } = await endTurn(port(), turn, done());
    expect(ended).toMatchObject({ state: 'done', ...isEmpty });
    const { messages } = await get(String(written?.conversationId));
    expect(cardsIn(messages[1]?.parts)).toEqual([[row.id, 'confirmed']]);
    // The chat's answer is not taken for the turn's.
    expect(await look(turn.row.id)).not.toHaveProperty('message');
  });
});

describe('a turn that works', () => {
  it('shows what it did, a type only while the user may read it, and nothing that was asked', async () => {
    const turn = await start();
    const use = caller(me, toolRun(turn));
    await use('list_records', list(SEEN, SEEN_NAME, MARKER));
    await use('describe_schema', { typeId: newId() });
    await use('propose_create', { typeId: FIRM, values: { [FIRM_NAME]: MARKER } });
    await release(turn);
    const shown = await look(turn.row.id);
    expect(shown.progress).toEqual([
      { key: 'assistant:progress.list_records', typeId: SEEN },
      { key: 'assistant:progress.describe_schema' },
      { key: 'assistant:progress.propose_create', typeId: FIRM },
    ]);
    expect(shown).not.toHaveProperty('retryAfterMs');
    expect(JSON.stringify(shown)).not.toContain(MARKER);
    const { progress } = await look(turn.row.id, await withRoles(NONE));
    expect(progress.every((step) => !('typeId' in step))).toBe(true);
  });
});
