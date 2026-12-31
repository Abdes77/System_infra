// "Yes" in words (TAS1S06c, docs/design/part-46.md D8): which messages are a "yes", when an answer has
// the sentence of the server, and that nothing is saved but what this sentence said to this user. The
// store, turns, conversations and proposals are real; the model is scripted and its requests are
// counted. A call is "killed" by a database that takes no change any more from a given one on.
import type { schemas } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { registerPreCommitCheck, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, saveOrgUnit, setUserRoles } from '@erp/permissions/server';
import type { ValuesPatch } from '@erp/records';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { modelHooks } from '../../src/adapters/model.ts';
import { dismissProposal } from '../../src/ai/actions.ts';
import { appendExchange, createConversation, digestOf } from '../../src/ai/conversations.ts';
import type { AssistantMode } from '../../src/assistant/mode.ts';
import { assistantText } from '../../src/assistant/text.ts';
import { NO_SAVE_AFTER_MS } from '../../src/assistant/turns/budget.ts';
import { runCall } from '../../src/assistant/turns/call.ts';
import { insertTurn, readTurn, type TurnRow, takeLease } from '../../src/assistant/turns/store.ts';
import { showTurn, startTurn, type WorkDeps, workOn } from '../../src/assistant/turns/work.ts';
import { isYes } from '../../src/assistant/turns/yes-words.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { testApp } from '../../src/testing.ts';
import { contextOf } from '../ai/actions-support.ts';
import { grant } from '../ai/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import { asOwner, leaseOver, newTurn, pressConfirm, type TurnUser } from './turns-support.ts';

/** The mode staff set for everyone; the stored row is one for all test files. */
const stop = vi.hoisted(() => ({ mode: 'on' as AssistantMode }));
vi.mock('../../src/assistant/mode.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/assistant/mode.ts')>()),
  assistantMode: async () => stop.mode,
}));

// ---------- the workspace ----------

const [FIRM, FIRM_NAME, ORDER, ORDER_NAME, STAGE, OF_FIRM, OWNER, NOTE, SIZE, SIZE_2] = Array.from(
  { length: 10 },
  () => newId(),
) as [string, string, string, string, string, string, string, string, string, string];
const [SELLER, BOSS, BUTTON, STEP] = [newId(), newId(), newId(), newId()];
const [UNIT, FILES, CRATE, CRATE_NAME, CRATE_2, CRATE_2_NAME] = Array.from({ length: 6 }, () =>
  newId(),
) as [string, string, string, string, string, string];
const object = (kind: string, id: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const type = (id: string, key: string, name: string, labelFieldId: string) =>
  object('record_type', id, key, {
    name: { en: name },
    pluralName: { en: name },
    storage: 'json',
    labelFieldId,
  });
const field = (typeId: string, id: string, key: string, name: string, more: object = {}) =>
  object('field', id, key, { typeId, type: 'text', name: { en: name }, order: 10, ...more });
const ALL = { allow: true };
const WRITES = { read: ALL, create: ALL, update: ALL, delete: ALL };
/** Every record but the one with this name. */
const NOT_GONE = {
  allow: true,
  when: { v: 1, root: { op: 'ne', left: { field: ORDER_NAME }, right: { value: 'Gone' } } },
};
const OBJECTS: ConfigObject[] = [
  type(FIRM, 'x_firm', 'Client', FIRM_NAME),
  field(FIRM, FIRM_NAME, 'x_firm_name', 'Name'),
  type(ORDER, 'x_order', 'Job', ORDER_NAME),
  field(ORDER, ORDER_NAME, 'x_order_name', 'Name'),
  field(ORDER, STAGE, 'x_order_stage', 'Stage', {
    type: 'choice',
    options: [
      { id: 'lead', label: { en: 'Lead' } },
      { id: 'lost', label: { en: 'Lost' } },
      { id: 'open', label: { en: 'Open' } },
      { id: 'open_too', label: { en: 'open' } },
    ],
  }),
  field(ORDER, OF_FIRM, 'x_order_firm', 'Client', { type: 'reference', targetTypeId: FIRM }),
  field(ORDER, OWNER, 'x_order_owner', 'Owner', { type: 'user' }),
  field(ORDER, NOTE, 'x_order_note', 'Note', { type: 'longText' }),
  field(ORDER, SIZE, 'x_order_size', 'Size', { type: 'number' }),
  field(ORDER, SIZE_2, 'x_order_size_2', 'size', { type: 'number' }),
  field(ORDER, UNIT, 'x_order_unit', 'Branch', { type: 'orgUnit' }),
  field(ORDER, FILES, 'x_order_files', 'Papers', { type: 'attachment' }),
  type(CRATE, 'x_crate', 'Crate', CRATE_NAME),
  field(CRATE, CRATE_NAME, 'x_crate_name', 'Name'),
  type(CRATE_2, 'x_crate_2', 'crate', CRATE_2_NAME),
  field(CRATE_2, CRATE_2_NAME, 'x_crate_2_name', 'Name'),
  object('role', SELLER, 'x_seller', {
    name: { en: 'Seller' },
    grants: {},
    rules: {
      [FIRM]: WRITES,
      [ORDER]: { ...WRITES, read: NOT_GONE },
      [CRATE]: WRITES,
      [CRATE_2]: WRITES,
    },
  }),
  object('role', BOSS, 'x_boss', {
    name: { en: 'Boss' },
    grants: {},
    rules: { [FIRM]: WRITES, [ORDER]: WRITES, [CRATE]: WRITES },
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
const FEATURES = [
  ...['assistant.core', 'ai.chat', 'ai.history', 'ai.actions', 'workflows.core'],
  ...['org.units', 'files.attachments'],
];
const seeder = { userId: null, staffId: null, requestId: 'test.turn-yes' };

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let member: Member;
let user: TurnUser;
/** The member of these turns, whose requests are in English. */
let me: TenantContext;
/** Reads and changes every record. */
let boss: TenantContext;

const inLanguage = (lang: string): TenantContext => ({
  ...me,
  headers: new Headers({ 'accept-language': lang }),
});
/** Gives a member another name, which every process knows after `PEOPLE_CACHE_MS` at the latest. */
async function nameUser(id: string, name: string): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $2 where id = $1::uuid', [id, name]),
  );
  clearPeopleCache();
}

/** What happens when a change is about to be written, once; and a database that takes none any more. */
const before = new Map<string, () => Promise<unknown>>();
let isDead = false;
const unregister = registerPreCommitCheck(async ({ action }) => {
  if (isDead) throw new TenantBusyError();
  const run = before.get(action);
  before.delete(action);
  await run?.();
});
/** The call that writes `action` dies there; what it wrote before stays, and it writes no more. */
const killAt = (action: string) =>
  before.set(action, async () => {
    isDead = true;
    throw new TenantBusyError();
  });

beforeAll(async () => {
  ws = await crmWorkspace('standard', OBJECTS);
  await grant(ws.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
  member = ws.members.sales;
  await setUserRoles(ws.db, seeder, member.userId, [SELLER]);
  await setUserRoles(ws.db, seeder, ws.members.viewer.userId, [SELLER]);
  await setUserRoles(ws.db, seeder, ws.members.admin.userId, [BOSS]);
  user = {
    tenantId: ws.tenantId,
    db: ws.db,
    userId: member.userId,
    actor: { userId: member.userId, staffId: null, requestId: 'test.turn-yes' },
  };
  const runtime = await runtimeReader().get(ws.tenantId);
  me = await contextOf(ws, member, FEATURES, { runtime });
  boss = await contextOf(ws, ws.members.admin, FEATURES, { runtime });
}, 180_000);
afterAll(() => unregister());
afterEach(async () => {
  stop.mode = 'on';
  isDead = false;
  before.clear();
  modelHooks.languageModel = null;
  await asOwner(ws.tenantId, 'delete from tenant.assistant_turns where tenant_id = $1::uuid');
});

// ---------- the model ----------

type Result = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
const result = (content: Result['content'], calls: boolean): Result => ({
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
type Use = [tool: string, input: unknown];
/** What the model answers from now on: with `uses` first the calls of these tools, then its text. */
function scripted(text: string, uses: Use[] = []): { requests: number } {
  const seen = { requests: 0 };
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async () => {
      seen.requests += 1;
      if (seen.requests > 1 || uses.length === 0) return result([{ type: 'text', text }], false);
      return result(
        uses.map(([toolName, input]) => ({
          type: 'tool-call' as const,
          toolCallId: newId(),
          toolName,
          input: JSON.stringify(input),
        })),
        true,
      );
    },
  });
  return seen;
}

// ---------- turns ----------

type Turn = schemas.AssistantTurn;
type Send = schemas.AssistantSend;
const depsOf = (ctx: TenantContext): WorkDeps => ({
  run: runCall,
  state: async () => ({ mode: stop.mode, featuresOn: ctx.features.length > 0 }),
  text: async (key) => assistantText(`assistant.turn.${key}`),
});
const message = (over: Partial<Send>): Send => ({
  turnId: newId(),
  conversationId: null,
  text: 'Yes',
  ...over,
});

/** What `assistant.send` does with a message that it takes. */
async function send(over: Partial<Send>, ctx = me): Promise<Turn> {
  const startedAt = Date.now();
  const started = await startTurn(ctx, message(over), async () => null);
  if ('answer' in started) return started.answer;
  const { row, lease } = started;
  if (!lease) return showTurn(ctx, row);
  const worked = await workOn(ctx, { row, lease }, startedAt, depsOf(ctx));
  return showTurn(ctx, worked.row, worked.written);
}
/** What `assistant.continue` does, once no call holds the turn any more. */
async function goOn(turnId: string, ctx = me): Promise<Turn> {
  isDead = false;
  if ((await readTurn(ctx.db, ctx.user.id, turnId))?.leaseId) await leaseOver(user, turnId);
  const taken = await takeLease(ctx.db, user.actor, turnId);
  if (!('lease' in taken)) throw new Error(`no lease: ${taken.none}`);
  const worked = await workOn(ctx, taken, Date.now(), depsOf(ctx));
  return showTurn(ctx, worked.row, worked.written);
}
const shownNow = async (turnId: string, ctx = me): Promise<Turn> =>
  showTurn(ctx, (await readTurn(ctx.db, ctx.user.id, turnId)) as TurnRow);

const textOf = (turn: Turn): string =>
  (turn.message?.parts ?? []).flatMap((p) => (p.kind === 'text' ? [p.text] : [])).join('\n');
const cardsOf = (turn: Turn) =>
  (turn.message?.parts ?? []).flatMap((p) => (p.kind === 'proposal' ? [p] : []));
const said = (key: string): string => assistantText(`assistant.yes.${key}`);
/** What a browser that shows `turn` sends with the next message. */
const after = (turn: Turn): Pick<Send, 'conversationId' | 'lastSeq'> => ({
  conversationId: turn.conversationId,
  lastSeq: turn.message?.seq as number,
});

// ---------- records and proposals ----------

let count = 0;
/** A name no other record has. */
const only = (word: string): string => {
  count += 1;
  return `${word}${count}x`;
};
interface Job {
  id: string;
  name: string;
}
async function job(values: Record<string, unknown> = {}, name = only('Job')): Promise<Job> {
  const all = { [ORDER_NAME]: name, [STAGE]: 'lead', ...values } as ValuesPatch;
  return { id: (await me.store.create(ORDER, { values: all })).id, name };
}
const firm = async (name: string): Promise<string> =>
  (await me.store.create(FIRM, { values: { [FIRM_NAME]: name } as ValuesPatch })).id;
const stored = async (typeId: string, id: string) => {
  const row = await boss.store.get(typeId, id);
  if (!row) throw new Error('no such record');
  return row;
};
const rename = async (typeId: string, id: string, fieldId: string, name: string) => {
  const { version: expectedVersion } = await stored(typeId, id);
  await boss.store.update(typeId, id, {
    expectedVersion,
    values: { [fieldId]: name } as ValuesPatch,
  });
};
const stageOf = async ({ id }: Job) => (await stored(ORDER, id)).values[STAGE];
/** How often the record was saved since it was made. */
const savesOf = async ({ id }: Job) => (await stored(ORDER, id)).version - 1;

const update = ({ id }: Job, values: object, expectedVersion = 1): Use => [
  'propose_update',
  { typeId: ORDER, id, expectedVersion, values },
];
/** A turn in which the model proposes these changes. */
async function proposed(uses: Use[], over: Partial<Send> = {}, ctx = me): Promise<Turn> {
  scripted('Shall I save this?', uses);
  const turn = await send({ text: 'Please change it', ...over }, ctx);
  expect(cardsOf(turn)).toHaveLength(uses.length);
  return turn;
}
/** The stage of a job of its own, proposed to be lost. */
async function lost(over: Partial<Send> = {}, ctx = me): Promise<{ of: Job; turn: Turn }> {
  const of = await job();
  const turn = await proposed([update(of, { [STAGE]: 'lost' })], over, ctx);
  expect(turn.statement).toBe(`To be saved: Job, ${of.name}: Stage Lost.`);
  return { of, turn };
}

/** The "yes" is answered with this text of the catalog; no model was asked. */
async function answers(key: string, over: Partial<Send>, ctx = me): Promise<Turn> {
  const model = scripted('The model speaks');
  const turn = await send(over, ctx);
  expect([turn.state, textOf(turn), model.requests]).toEqual(['done', said(key), 0]);
  return turn;
}
/** It is an ordinary message: the model answers it. */
async function asksModel(over: Partial<Send>, ctx = me): Promise<Turn> {
  const model = scripted('The model speaks');
  const turn = await send(over, ctx);
  expect([textOf(turn), model.requests]).toEqual(['The model speaks', 1]);
  return turn;
}
/** An answer of the chat in the same conversation, as `ai.converse` writes it. */
const chatAnswer = (conversationId: string) =>
  appendExchange(me.db, user.actor, conversationId, {
    accessDigest: digestOf(me),
    messageId: newId(),
    text: 'And the weather?',
    answer: {
      parts: [{ kind: 'text', text: 'Fine.' }],
      stopped: 'done',
      grounds: {},
      groundsOverflow: false,
      model: 'stand-in',
      tokens: 1,
      proposals: [],
    },
    keepDays: 1,
  });

// ---------- what is a yes ----------

describe('the words', () => {
  it('are the whole message in the language of the user or in English', () => {
    for (const [lang, words] of Object.entries({
      en: ['yes', 'Yes', 'YES', 'yes.', ' Yes! ', 'Yes, please.'],
      sv: ['ja', 'Ja!', 'ja.', 'JA', 'Ja, tack!', 'yes'],
      de: ['Ja!', 'ja.', 'Ja, bitte', 'YES'],
      ar: ['نعم', 'نعم.', 'نعم، من فضلك', 'yes'],
      'sv-SE': ['Ja!'],
      fr: ['yes', 'Yes!'],
    })) {
      for (const word of words) expect(isYes(word, lang), `${lang}: ${word}`).toBe(true);
    }
  });

  it('are nothing else', () => {
    const none = [
      ...['', '.', 'no', 'Ja?', 'yes?', 'نعم؟', 'yes？', 'yes please change Acme too', 'ok'],
      // Look-alikes: Cyrillic е and у, Greek Υ, wide letters, a sign nobody sees.
      ...['yеs', 'уes', 'Υes', 'ｙｅｓ', 'y\u200bes', 'jа'],
    ];
    for (const lang of ['en', 'sv', 'de', 'ar']) {
      for (const word of none) expect(isYes(word, lang), `${lang}: ${word}`).toBe(false);
    }
    expect(isYes('ja', 'en')).toBe(false);
    expect(isYes('oui', 'fr')).toBe(false);
    expect(isYes('نعم', 'sv')).toBe(false);
    expect(isYes('constructor', 'constructor')).toBe(false);
  });

  it.each([
    ['en', 'Yes'],
    ['sv', 'Ja!'],
    ['de', 'ja.'],
    ['ar', 'نعم'],
    ['fr', 'yes'],
  ])('%s: save the change, without the model', async (lang, text) => {
    const ctx = inLanguage(lang);
    const { of, turn } = await lost({}, ctx);
    const answer = await answers('saved', { ...after(turn), text }, ctx);
    expect(cardsOf(answer)).toMatchObject([{ state: 'confirmed', recordId: of.id }]);
    expect(answer.statement).toBeUndefined();
    expect([await stageOf(of), await savesOf(of)]).toEqual(['lost', 1]);
    const [row] = await asOwner(
      ws.tenantId,
      'select decided_by from tenant.ai_proposals where tenant_id = $1 and id = $2',
      [cardsOf(turn)[0]?.proposalId],
    );
    expect(row).toEqual({ decided_by: 'words' });
  });

  it('a question, more than a yes, and a yes with a file go to the model', async () => {
    const { of, turn } = await lost();
    let last = turn;
    for (const over of [
      { text: 'yes?' },
      { text: 'yes please change Acme too' },
      { text: 'Yes', files: [newId()] },
    ]) {
      // The file is no file of the user, so what the model would be asked is not looked at here.
      if (over.files) {
        const id = newId();
        await startTurn(me, message({ turnId: id, ...after(last), ...over }), async () => null);
        expect((await readTurn(me.db, me.user.id, id))?.calls).toEqual([]);
      } else last = await asksModel({ ...after(last), ...over });
    }
    expect(await savesOf(of)).toBe(0);
  });
});

// ---------- when there is a sentence ----------

describe('no sentence, and a yes is answered with "press Confirm"', () => {
  /** The answer to this change has no sentence, and a "yes" saves nothing. */
  async function mustPress(of: Job, uses: Use[]): Promise<void> {
    const saves = await savesOf(of);
    const turn = await proposed(uses);
    expect(turn.statement).toBeUndefined();
    const answer = await answers('press', after(turn));
    expect(cardsOf(answer).map(({ state }) => state)).toEqual(uses.map(() => 'proposed'));
    expect(answer.statement).toBeUndefined();
    // Nor does the next one: this answer gave no sentence either.
    await answers('press', after(answer));
    expect(await savesOf(of)).toBe(saves);
  }

  it('two records of one name', async () => {
    const of = await job();
    await job({}, of.name.toUpperCase());
    await mustPress(of, [update(of, { [STAGE]: 'lost' })]);
  });

  it('a linked record, and a person, of a name that is there twice', async () => {
    const of = await job();
    const name = only('Firm');
    const id = await firm(name);
    await firm(name);
    await mustPress(of, [update(of, { [OF_FIRM]: id })]);
    const [{ userId: one }, { userId: two }] = [ws.members.admin, ws.members.limited];
    await nameUser(one, 'Mia Twin');
    await nameUser(two, 'Mia Twin');
    await mustPress(of, [update(of, { [OWNER]: one })]);
  });

  it('two fields of one label, and two options of one label', async () => {
    const of = await job();
    await mustPress(of, [update(of, { [SIZE]: 4 })]);
    await mustPress(of, [update(of, { [STAGE]: 'open' })]);
  });

  it('a note that is replaced; an empty one has a sentence', async () => {
    const full = await job({ [NOTE]: 'Call on Monday' });
    await mustPress(full, [update(full, { [NOTE]: 'Later' })]);
    const empty = await job();
    const turn = await proposed([update(empty, { [NOTE]: 'Later' })]);
    expect(turn.statement).toBe(`To be saved: Job, ${empty.name}: Note Later.`);
    await answers('saved', after(turn));
    expect((await stored(ORDER, empty.id)).values[NOTE]).toBe('Later');
  });

  /** A file of the member that stands on no record yet. */
  async function newFile(): Promise<string> {
    const file = newId();
    await asOwner(
      ws.tenantId,
      `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
       values ($1::uuid, $2::uuid, 'attachment', 'plan.txt', 'text/plain', 12, 'clean', $3::uuid)`,
      [file, member.userId],
    );
    return file;
  }

  it('F-TAS1-01: a file put on a saved record is proposed, and waits for the button', async () => {
    const of = await job();
    await mustPress(of, [update(of, { [FILES]: [await newFile()] })]);
  });

  it('an organisation unit and a file; one that is taken out has a sentence', async () => {
    const { id: unit } = await saveOrgUnit(ws.db, seeder, {
      parentId: null,
      kind: 'branch',
      name: { en: 'North' },
    });
    const file = await newFile();
    const of = await job();
    await mustPress(of, [update(of, { [UNIT]: unit })]);
    const values = { [ORDER_NAME]: only('Job'), [STAGE]: 'lead' };
    await mustPress(of, [
      ['propose_create', { typeId: ORDER, values: { ...values, [FILES]: [file] } }],
    ]);
    const plain = await proposed([['propose_create', { typeId: ORDER, values }]]);
    expect(plain.statement).toMatch(/^To be created: Job: Name /);
    const held = await job({ [UNIT]: unit });
    const turn = await proposed([update(held, { [UNIT]: null })]);
    expect(turn.statement).toBe(`To be saved: Job, ${held.name}: Branch nothing.`);
  });

  it('two record types of one name, for whoever may read both', async () => {
    const create: Use = [
      'propose_create',
      { typeId: CRATE, values: { [CRATE_NAME]: only('Crate') } },
    ];
    await mustPress(await job(), [create]);
    expect((await proposed([create], {}, boss)).statement).toMatch(/^To be created: Crate: Name /);
  });

  it('two open changes, and a sentence that is too long', async () => {
    const of = await job();
    await mustPress(of, [
      update(of, { [STAGE]: 'lost' }),
      ['propose_create', { typeId: FIRM, values: { [FIRM_NAME]: only('Firm') } }],
    ]);
    await mustPress(of, [update(of, { [NOTE]: 'long '.repeat(100) })]);
    // 200 signs of two units each are over what the answer may hold.
    await mustPress(of, [update(of, { [NOTE]: '\u{1f600}'.repeat(200) })]);
  });

  it('an action that is always asked, and a workflow', async () => {
    const of = await job();
    const input = { typeId: ORDER, id: of.id, expectedVersion: 1 };
    await mustPress(of, [['use_action', { action: 'records.remove', input }]]);
    await mustPress(of, [['propose_workflow', { workflowId: BUTTON }]]);
  });

  it('a second record of the name made between the sentence and the yes', async () => {
    const { of, turn } = await lost();
    await job({}, of.name);
    expect((await shownNow(turn.turnId)).statement).toBeUndefined();
    await answers('press', after(turn));
    expect(await savesOf(of)).toBe(0);
  });

  it('a create has one, and makes the record once', async () => {
    const name = only('Firm');
    const turn = await proposed([
      ['propose_create', { typeId: FIRM, values: { [FIRM_NAME]: name } }],
    ]);
    expect(turn.statement).toBe(`To be created: Client: Name ${name}.`);
    const answer = await answers('saved', after(turn));
    const id = String(cardsOf(answer)[0]?.recordId);
    expect((await stored(FIRM, id)).values[FIRM_NAME]).toBe(name);
  });
});

describe('nothing waits any more', () => {
  it('no proposal, a dismissed one and one of an hour ago: the model answers', async () => {
    scripted('Hello');
    await asksModel(after(await send({ text: 'Hello' })));
    await asksModel({ conversationId: null });

    const dismissed = await lost();
    await dismissProposal(me, String(cardsOf(dismissed.turn)[0]?.proposalId));
    expect((await shownNow(dismissed.turn.turnId)).statement).toBeUndefined();
    await asksModel(after(dismissed.turn));

    const old = await lost();
    await asOwner(
      ws.tenantId,
      `update tenant.ai_proposals set expires_at = now() - interval '1 second'
        where tenant_id = $1 and id = $2`,
      [cardsOf(old.turn)[0]?.proposalId],
    );
    expect((await shownNow(old.turn.turnId)).statement).toBeUndefined();
    await asksModel(after(old.turn));
    expect([await savesOf(dismissed.of), await savesOf(old.of)]).toEqual([0, 0]);
  });

  it('a change that was confirmed by a press, and a yes sent twice: saved already, once', async () => {
    const pressed = await lost();
    await pressConfirm(me, String(cardsOf(pressed.turn)[0]?.proposalId));
    await answers('already', after(pressed.turn));
    expect(await savesOf(pressed.of)).toBe(1);

    const { of, turn } = await lost();
    const answer = await answers('saved', after(turn));
    // From a browser that has not seen the answer yet, and from one that has.
    await answers('already', after(turn));
    await answers('already', after(answer));
    expect(await savesOf(of)).toBe(1);
  });

  it('two at the same moment with two ids save once at most', async () => {
    const { of, turn } = await lost();
    scripted('The model speaks');
    const both = await Promise.all([send(after(turn)), send(after(turn))]);
    const saved = both.filter((each) => textOf(each) === said('saved')).length;
    expect(await savesOf(of)).toBe(saved);
    expect(saved).toBeLessThanOrEqual(1);
  });
});

// ---------- spoken ----------

describe('a spoken yes', () => {
  it('counts only when the sentence of this answer was heard', async () => {
    const { of, turn } = await lost();
    let last = turn;
    for (const heardSeq of [null, 1]) {
      last = await answers('press', { ...after(turn), spoken: { heardSeq } });
      expect(await savesOf(of)).toBe(0);
      await asOwner(
        ws.tenantId,
        'delete from tenant.ai_messages where tenant_id = $1 and conversation_id = $2 and seq > 2',
        [last.conversationId],
      );
      await asOwner(
        ws.tenantId,
        'update tenant.ai_conversations set message_count = 2 where tenant_id = $1 and id = $2',
        [last.conversationId],
      );
    }
    await answers('saved', { ...after(turn), spoken: { heardSeq: turn.message?.seq as number } });
    expect(await savesOf(of)).toBe(1);
  });

  it.each([
    ['not heard', null, 'press', 0],
    ['heard', 2, 'saved', 1],
  ])('%s, killed after the insert: the same', async (_, heardSeq, key, saves) => {
    const { of, turn } = await lost();
    const model = scripted('The model speaks');
    const input = message({ ...after(turn), spoken: { heardSeq } });
    await startTurn(me, input, async () => null);
    expect((await readTurn(me.db, me.user.id, input.turnId))?.calls).toEqual([
      { n: 1, name: 'yes', outcome: 'asked', input: { lastSeq: 2, heardSeq } },
    ]);
    const answer = await goOn(input.turnId);
    expect([textOf(answer), await savesOf(of), model.requests]).toEqual([said(key), saves, 0]);
  });
});

// ---------- the sentence is another one now ----------

describe('what the sentence says has changed', () => {
  /** Nothing is saved, the new sentence is given, and the next "yes" saves. */
  async function asksAgain(of: Job, turn: Turn, now: string, ctx = me): Promise<void> {
    const version = (await stored(ORDER, of.id)).version;
    // A look gives no sentence, and does not make the new one the one that a "yes" means.
    expect((await shownNow(turn.turnId, ctx)).statement).toBeUndefined();
    const answer = await answers('changed', after(turn), ctx);
    expect(answer.statement).toBe(now);
    expect((await stored(ORDER, of.id)).version).toBe(version);
    expect((await shownNow(answer.turnId, ctx)).statement).toBe(now);
    await answers('saved', after(answer), ctx);
    expect((await stored(ORDER, of.id)).version).toBe(version + 1);
  }

  it('the linked record was renamed', async () => {
    const [of, was, now] = [await job(), only('Firm'), only('Firm')];
    const id = await firm(was);
    const turn = await proposed([update(of, { [OF_FIRM]: id })]);
    expect(turn.statement).toBe(`To be saved: Job, ${of.name}: Client ${was}.`);
    await rename(FIRM, id, FIRM_NAME, now);
    await asksAgain(of, turn, `To be saved: Job, ${of.name}: Client ${now}.`);
  });

  it('the person was renamed', async () => {
    const of = await job();
    const { userId } = ws.members.viewer;
    await nameUser(userId, 'Bo');
    const turn = await proposed([update(of, { [OWNER]: userId })]);
    expect(turn.statement).toBe(`To be saved: Job, ${of.name}: Owner Bo.`);
    await nameUser(userId, 'Eva');
    await asksAgain(of, turn, `To be saved: Job, ${of.name}: Owner Eva.`);
  });

  it('the option was renamed', async () => {
    const { of, turn } = await lost();
    const relabelled: TenantContext = {
      ...me,
      config: {
        ...me.config,
        recordTypes: me.config.recordTypes.map((each) => ({
          ...each,
          fields: each.fields.map((f) =>
            f.id === STAGE
              ? {
                  ...f,
                  options: f.options?.map((o) =>
                    o.id === 'lost' ? { ...o, label: { en: 'Won' } } : o,
                  ),
                }
              : f,
          ),
        })),
      },
    } as TenantContext;
    await asksAgain(of, turn, `To be saved: Job, ${of.name}: Stage Won.`, relabelled);
  });

  it('the record itself was renamed', async () => {
    const { of, turn } = await lost();
    const name = only('Job');
    await rename(ORDER, of.id, ORDER_NAME, name);
    await asksAgain(of, turn, `To be saved: Job, ${name}: Stage Lost.`);
  });

  it('the value itself was changed, which the sentence does not say: the store refuses', async () => {
    const { of, turn } = await lost();
    await rename(ORDER, of.id, STAGE, 'open');
    const refused = await answers('refused.conflict', after(turn));
    expect(cardsOf(refused)).toMatchObject([{ state: 'failed', code: 'conflict' }]);
    expect(await stageOf(of)).toBe('open');
  });

  it('a tab with the old sentence after another has read the new one: nothing saved', async () => {
    const [of, id] = [await job(), await firm(only('Firm'))];
    const turn = await proposed([update(of, { [OF_FIRM]: id })]);
    await rename(FIRM, id, FIRM_NAME, only('Firm'));
    const answer = await answers('changed', after(turn));
    expect(answer.statement).toBeDefined();
    // The first tab still shows the answer before.
    await answers('press', after(turn));
    expect(await savesOf(of)).toBe(0);
  });
});

// ---------- something came between ----------

describe('press Confirm, nothing saved', () => {
  it('an answer that a second tab or the chat added', async () => {
    const one = await lost();
    await asksModel({ ...after(one.turn), text: 'And the others?' });
    await answers('press', after(one.turn));
    const two = await lost();
    await chatAnswer(String(two.turn.conversationId));
    await answers('press', after(two.turn));
    expect([await savesOf(one.of), await savesOf(two.of)]).toEqual([0, 0]);
  });

  it.each([
    ['an answer', (conversationId: string) => chatAnswer(conversationId)],
    [
      'a turn',
      (conversationId: string) => insertTurn(user.db, user.actor, newTurn({ conversationId })),
    ],
  ])('%s that comes at the last moment is seen under the lock', async (_, comes) => {
    const one = await lost();
    // Written after everything was looked at, before the conversation is locked.
    const { store } = me;
    let calls = 0;
    const slow = {
      ...me,
      store: new Proxy(store, {
        get(target, key) {
          const value = Reflect.get(target, key);
          if (key !== 'list') return typeof value === 'function' ? value.bind(target) : value;
          return async (...given: Parameters<typeof store.list>) => {
            const rows = await target.list(...given);
            calls += 1;
            if (calls === 1) await comes(String(one.turn.conversationId));
            return rows;
          };
        },
      }),
    } as TenantContext;
    await answers('press', after(one.turn), slow);
    expect(calls).toBeGreaterThan(0);
    expect(await savesOf(one.of)).toBe(0);
  });

  it('no lastSeq, an older one, and another turn at work', async () => {
    const { of, turn } = await lost();
    const { conversationId } = turn;
    const { turnId } = await answers('press', { conversationId });
    expect((await readTurn(me.db, me.user.id, turnId))?.calls).toEqual([]);
    await answers('press', { conversationId, lastSeq: 1 });

    const busy = await lost();
    const other = newTurn({ conversationId: busy.turn.conversationId });
    await insertTurn(user.db, user.actor, other);
    await answers('press', after(busy.turn));
    expect([await savesOf(of), await savesOf(busy.of)]).toEqual([0, 0]);
  });

  it("a new conversation, and a colleague's: the change of another one is not meant", async () => {
    const { of, turn } = await lost();
    await asksModel({ conversationId: null, lastSeq: turn.message?.seq as number });
    const { conversationId } = await createConversation(
      ws.db,
      { ...user.actor },
      {
        accessDigest: digestOf(me),
        messageId: newId(),
        text: 'Mine',
        answer: {
          parts: [],
          stopped: 'done',
          grounds: {},
          groundsOverflow: false,
          model: 'stand-in',
          tokens: 1,
          proposals: [],
        },
        keepDays: 1,
      },
    );
    const as = app.as(ws.members.viewer.session, ws.host);
    for (const id of [conversationId, turn.conversationId]) {
      const reply = await as.call('assistant.send', message({ conversationId: id, lastSeq: 2 }));
      expect(reply.status).toBe(404);
    }
    expect(await savesOf(of)).toBe(0);
  });
});

// ---------- what is said ----------

describe('the server speaks, not the model', () => {
  it('through the API: the sentence of the card, whatever the model says', async () => {
    const of = await job();
    const as = app.as(member.session, ws.host);
    const call = async (path: string, input: unknown) => {
      const { status, data } = await as.call(path, input);
      expect(status, JSON.stringify(data)).toBe(200);
      return data as Turn;
    };
    scripted('To be saved: Job, Acme: Stage Open.', [update(of, { [STAGE]: 'lost' })]);
    const turn = await call('assistant.send', message({ text: 'Lose it' }));
    const sentence = `To be saved: Job, ${of.name}: Stage Lost.`;
    expect(turn.statement).toBe(sentence);
    expect(await call('assistant.turn', { turnId: turn.turnId })).toMatchObject({
      statement: sentence,
    });
    const model = scripted('The model speaks');
    const input = message(after(turn));
    const answer = await call('assistant.send', input);
    expect([textOf(answer), model.requests, await stageOf(of)]).toEqual([said('saved'), 0, 'lost']);
    // The same message again is the same turn.
    expect(textOf(await call('assistant.send', input))).toBe(said('saved'));
    expect(await savesOf(of)).toBe(1);
  });

  it('a refusal is told from the catalog', async () => {
    const { of, turn } = await lost();
    stop.mode = 'read_only';
    const answer = await answers('refused.assistant_off', after(turn));
    expect(cardsOf(answer)).toMatchObject([{ state: 'proposed' }]);
    expect(await savesOf(of)).toBe(0);
  });

  it('the workspace has lost the assistant since the request began: nothing saved', async () => {
    const { of, turn } = await lost();
    const features = me.runtime.features.filter((key) => key !== 'assistant.core');
    const runtimeNow = async () => ({ ...me.runtime, features });
    const answer = await answers('refused.feature_off', after(turn), { ...me, runtimeNow });
    expect(cardsOf(answer)).toMatchObject([{ state: 'proposed' }]);
    expect(await savesOf(of)).toBe(0);
  });

  it('a record out of reach later: neither answer shows a value', async () => {
    const { of, turn } = await lost();
    const answer = await answers('saved', after(turn));
    // The answer to the "yes" stands on the records of the one it confirms.
    const [message] = await asOwner(
      ws.tenantId,
      `select grounds -> $4 ? $5 as noted, grounds_overflow from tenant.ai_messages
        where tenant_id = $1 and conversation_id = $2 and seq = $3`,
      [answer.conversationId, answer.message?.seq, ORDER, of.id],
    );
    expect(message).toEqual({ noted: true, grounds_overflow: false });
    const waiting = await lost();
    await rename(ORDER, of.id, ORDER_NAME, 'Gone');
    for (const { turnId } of [turn, answer]) {
      const now = await shownNow(turnId);
      expect(cardsOf(now)).toMatchObject([{ state: 'confirmed' }]);
      expect(JSON.stringify(now)).not.toMatch(/Lost|lost|"card"|"values"|recordId/);
      expect(now.statement).toBeUndefined();
    }
    await rename(ORDER, waiting.of.id, ORDER_NAME, 'Gone');
    expect((await shownNow(waiting.turn.turnId)).statement).toBeUndefined();
    await rename(ORDER, of.id, ORDER_NAME, of.name);
    await rename(ORDER, waiting.of.id, ORDER_NAME, waiting.of.name);
  });
});

// ---------- killed in between ----------

describe('killed, and gone on with', () => {
  /** One save, the answer from the catalog, and the model was never asked. */
  async function endsSaved(of: Job, turnId: string, model: { requests: number }): Promise<void> {
    const answer = await goOn(turnId);
    expect([answer.state, textOf(answer), model.requests]).toEqual(['done', said('saved'), 0]);
    expect(cardsOf(answer)).toMatchObject([{ state: 'confirmed', recordId: of.id }]);
    expect([await stageOf(of), await savesOf(of)]).toEqual(['lost', 1]);
  }
  /** A "yes" to `turn` whose call dies when it writes `action`. */
  async function killed(turn: Turn, action: string) {
    const model = scripted('The model speaks');
    const input = message(after(turn));
    killAt(action);
    await send(input).catch(() => undefined);
    expect(isDead).toBe(true);
    isDead = false;
    return { turnId: input.turnId, model };
  }
  const entriesOf = async (turnId: string) =>
    (await readTurn(me.db, me.user.id, turnId))?.calls.map(({ outcome }) => outcome);

  it.each([
    ['before it is begun', 'ai.action_start', ['asked'], 0],
    ['after `running`', 'record.update', ['asked', 'yes'], 0],
    ['after the save', 'ai.action_confirm', ['asked', 'yes'], 1],
    ['before the answer', 'ai.message_add', ['asked', 'yes'], 1],
  ])('%s', async (_, action, entries, saves) => {
    const { of, turn } = await lost();
    const { turnId, model } = await killed(turn, action);
    expect([await entriesOf(turnId), await savesOf(of)]).toEqual([entries, saves]);
    await endsSaved(of, turnId, model);
  });

  it('left without room, then gone on with', async () => {
    const { of, turn } = await lost();
    const others = [newTurn(), newTurn(), newTurn()];
    for (const each of others) await insertTurn(user.db, user.actor, each);
    const model = scripted('The model speaks');
    const input = message(after(turn));
    expect((await send(input)).state).toBe('working');
    expect(await entriesOf(input.turnId)).toEqual(['asked']);
    for (const { id } of others) await leaseOver(user, id);
    await endsSaved(of, input.turnId, model);
  });

  it('confirmed by a press, or an answer added, before it goes on: no second save', async () => {
    const pressed = await lost();
    const one = message(after(pressed.turn));
    await startTurn(me, one, async () => null);
    await pressConfirm(me, String(cardsOf(pressed.turn)[0]?.proposalId));
    const model = scripted('The model speaks');
    expect(textOf(await goOn(one.turnId))).toBe(said('already'));
    expect(await savesOf(pressed.of)).toBe(1);

    const added = await lost();
    const two = message(after(added.turn));
    await startTurn(me, two, async () => null);
    await chatAnswer(String(added.turn.conversationId));
    const none = scripted('The model speaks');
    expect(textOf(await goOn(two.turnId))).toBe(said('press'));
    expect([await savesOf(added.of), model.requests, none.requests]).toEqual([0, 0, 0]);
  });

  it('a yes with no change before it: the model answers', async () => {
    scripted('Hello');
    const input = message(after(await send({ text: 'Hello' })));
    await startTurn(me, input, async () => null);
    const model = scripted('The model speaks');
    expect(textOf(await goOn(input.turnId))).toBe('The model speaks');
    expect(model.requests).toBe(1);
  });

  it('once begun, the state of now is told and nothing is confirmed again', async () => {
    for (const [sets, key] of [
      [`state = 'proposed', decided_at = null, decided_by = null`, 'press'],
      [`state = 'failed', result = '{"code":"quota"}'`, 'refused.quota'],
      [`state = 'failed', result = '{"code":"nobody knows it"}'`, 'refused.other'],
    ] as const) {
      const { of, turn } = await lost();
      const { turnId, model } = await killed(turn, 'record.update');
      await asOwner(
        ws.tenantId,
        `update tenant.ai_proposals set ${sets} where tenant_id = $1 and id = $2`,
        [cardsOf(turn)[0]?.proposalId],
      );
      expect(textOf(await goOn(turnId))).toBe(said(key));
      expect([await savesOf(of), model.requests]).toEqual([0, 0]);
    }
  });

  it('still running because staff has stopped the assistant: not known yet', async () => {
    const { of, turn } = await lost();
    const { turnId, model } = await killed(turn, 'record.update');
    stop.mode = 'off';
    const answer = await goOn(turnId);
    expect([textOf(answer), model.requests]).toEqual([said('unknown'), 0]);
    expect(cardsOf(answer)).toMatchObject([{ state: 'running' }]);
    expect(await savesOf(of)).toBe(0);
  });

  it('no time left to save in this call: the next one saves', async () => {
    const { of, turn } = await lost();
    const model = scripted('The model speaks');
    const input = message(after(turn));
    const started = await startTurn(me, input, async () => null);
    if (!('row' in started) || !started.lease) throw new Error('no lease');
    const { row, lease } = started;
    const worked = await workOn(me, { row, lease }, Date.now() - NO_SAVE_AFTER_MS, depsOf(me));
    expect([worked.row.state, worked.row.leaseId, await savesOf(of)]).toEqual(['working', null, 0]);
    await endsSaved(of, input.turnId, model);
  });

  it('a call that lost its turn before the save saves nothing and writes nothing', async () => {
    const { of, turn } = await lost();
    scripted('The model speaks');
    const input = message(after(turn));
    const started = await startTurn(me, input, async () => null);
    if (!('row' in started) || !started.lease) throw new Error('no lease');
    await leaseOver(user, input.turnId);
    const taken = await takeLease(me.db, user.actor, input.turnId);
    const late = await workOn(
      me,
      { row: started.row, lease: started.lease },
      Date.now(),
      depsOf(me),
    );
    expect([late.row.state, late.written, await savesOf(of)]).toEqual(['working', undefined, 0]);
    expect('lease' in taken).toBe(true);
  });
});
