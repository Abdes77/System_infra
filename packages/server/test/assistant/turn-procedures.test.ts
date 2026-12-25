// `assistant.send`, `.continue`, `.turn` and `.cancel` (TAS1S04, docs/design/part-46.md 4.2): who is
// refused before anything is counted, foreign ids in every member, two calls at once, three turns at a
// time, the staff's stop between two calls. Everything runs through the API as a browser calls it;
// workspace, store, turns and conversations are real, the model is scripted (the AI SDK's own loop
// runs) or the adapter's stand-in. Roles are read through a cache that keeps nothing.
import type { schemas } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { ValuesPatch } from '@erp/records';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { modelHooks, setMockFixtures } from '../../src/adapters/model.ts';
import type { AssistantMode } from '../../src/assistant/mode.ts';
import { assistantText, hasAssistantText } from '../../src/assistant/text.ts';
import { ASSISTANT_TOOLS } from '../../src/assistant/turns/tools.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalApp, portalSignIn, seedPortalUser, testApp } from '../../src/testing.ts';
import { contextOf } from '../ai/actions-support.ts';
import { grant } from '../ai/support.ts';
import { supportSession } from '../device/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { asOwner, changeRow, leaseOver, type TurnUser } from './turns-support.ts';

/** The mode staff set for everyone; the stored row is one for all test files. */
const stop = vi.hoisted(() => ({ mode: 'on' as AssistantMode }));
vi.mock('../../src/assistant/mode.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/assistant/mode.ts')>()),
  assistantMode: async () => stop.mode,
}));

// ---------- the workspaces ----------

const [FIRM, FIRM_NAME, MANY, MANY_NAME] = [newId(), newId(), newId(), newId()];
const [SELLER, NONE] = [newId(), newId()];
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
const role = (id: string, key: string, rules: object) =>
  object('role', id, key, { name: { en: key }, grants: {}, rules });
const OBJECTS: ConfigObject[] = [
  type(FIRM, 'x_firm', FIRM_NAME),
  field(FIRM, FIRM_NAME, 'x_firm_name'),
  type(MANY, 'x_many', MANY_NAME),
  field(MANY, MANY_NAME, 'x_many_name'),
  role(SELLER, 'x_seller', { [FIRM]: WRITES, [MANY]: WRITES }),
  role(NONE, 'x_none', { [MANY]: { read: ALL } }),
];

const PARTS = ['ai.chat', 'ai.history', 'ai.actions'];
const FEATURES = ['assistant.core', ...PARTS, 'assistant.files', 'files.attachments'];
const on = (keys: string[], value = true) => Object.fromEntries(keys.map((key) => [key, value]));
const seeder = { userId: null, staffId: null, requestId: 'test.turn-procedures' };

const usage: UsageItem[] = [];
/** An app that knows nothing yet: what a workspace may do is kept for a moment by each one. */
const newApp = () =>
  testApp({
    usage: async (batch) => {
      usage.push(...batch);
    },
    roles: createRoleCache({ ttlMs: 0 }),
  });
const app = newApp();
type App = typeof app;

let ws: Workspace;
/** Another tenant with the same types and roles. */
let other: Workspace;
let me: Member;
let colleague: Member;
let stranger: Member;
let user: TurnUser;
let mine: TenantContext;

beforeAll(async () => {
  ws = await crmWorkspace('standard', OBJECTS);
  other = await crmWorkspace('standard', OBJECTS);
  me = ws.members.sales;
  colleague = ws.members.admin;
  stranger = other.members.sales;
  for (const [{ tenantId, db }, member] of [
    [ws, me],
    [ws, colleague],
    [other, stranger],
  ] as const) {
    await grant(tenantId, on(FEATURES));
    await setUserRoles(db, seeder, member.userId, [SELLER]);
  }
  user = {
    tenantId: ws.tenantId,
    db: ws.db,
    userId: me.userId,
    actor: { userId: me.userId, staffId: null, requestId: 'test.turn-procedures' },
  };
  mine = await contextOf(ws, me, FEATURES);
  for (let i = 0; i < 201; i += 1) {
    await mine.store.create(MANY, { values: { [MANY_NAME]: `n${i}` } as ValuesPatch });
  }
}, 180_000);
afterAll(removeSupportStaff);

afterEach(async () => {
  stop.mode = 'on';
  modelHooks.languageModel = null;
  setMockFixtures([]);
  // No turn of before takes a place of the user, or is one that was left alone.
  await asOwner(ws.tenantId, 'delete from tenant.assistant_turns where tenant_id = $1::uuid');
});

// ---------- calls ----------

type Turn = schemas.AssistantTurn;
interface Refusal {
  code?: string;
  data?: { issues?: { path: string; code: string }[]; reason?: string };
}
interface Reply {
  status: number;
  /** The answer as it was sent. */
  text: string;
  data: Turn & Refusal;
}
interface As {
  member?: Member;
  cookie?: string;
  at?: Pick<App, 'fetch'>;
  host?: string;
  headers?: Record<string, string>;
}
const PATHS = ['send', 'continue', 'turn', 'cancel'] as const;
type Path = (typeof PATHS)[number];

async function call(path: Path, input: unknown, as: As = {}): Promise<Reply> {
  const { member = me, at = app, headers = {} } = as;
  const host = as.host ?? (member === stranger ? other.host : ws.host);
  const response = await at.fetch(
    new Request(`https://${host}/api/rpc/assistant/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${host}`,
        cookie: as.cookie ?? member.session.cookie,
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await response.text();
  const parsed = JSON.parse(text) as { json?: Reply['data'] };
  return { status: response.status, text, data: parsed.json ?? (parsed as Reply['data']) };
}
/** The turn that a call answers. */
async function turnOf(path: Path, input: unknown, as?: As): Promise<Turn> {
  const reply = await call(path, input, as);
  expect(reply.status, reply.text).toBe(200);
  return reply.data;
}
const message = (over: Partial<schemas.AssistantSend> = {}): schemas.AssistantSend => ({
  turnId: newId(),
  conversationId: null,
  text: 'Which firms are there?',
  ...over,
});
/** The input of a path for a turn. */
const inputOf = (path: Path, turnId: string) =>
  path === 'send' ? message({ turnId }) : { turnId };
const issueOf = ({ status, data }: Reply) => {
  const [issue] = data.data?.issues ?? [];
  return [status, data.code, issue?.path, issue?.code];
};
const refusedAs = (code: string, path = '') => [422, 'VALIDATION', path, code];
const textIn = (turn: Turn) =>
  turn.message?.parts.flatMap((part) => (part.kind === 'text' ? [part.text] : []));

/** `ai.conversationGet` as the caller. */
const conversationOf = async (id: string | null, member = me) =>
  (await app.as(member.session, ws.host).call('ai.conversationGet', { id })).data as {
    title: string;
    messages: { role: string; withheld: boolean; parts: { kind: string; text?: string }[] }[];
  };

// ---------- what is stored ----------

const rowOf = async (turnId: string, tenantId = ws.tenantId) =>
  (
    await asOwner<Record<string, unknown>>(
      tenantId,
      `select state, code, text, attempts, files, user_id, conversation_id
         from tenant.assistant_turns where tenant_id = $1 and id = $2`,
      [turnId],
    )
  )[0];
/** Everything a turn leaves behind. */
const stored = async () =>
  (
    await asOwner(
      ws.tenantId,
      `select (select count(*)::int from tenant.assistant_turns where tenant_id = $1) as turns,
              (select count(*)::int from tenant.ai_conversations where tenant_id = $1) as conversations,
              (select count(*)::int from tenant.ai_messages where tenant_id = $1) as messages,
              (select count(*)::int from tenant.audit_log where tenant_id = $1
                and (action like 'assistant%' or action like 'ai.%')) as audits`,
    )
  )[0];
/** What was counted of the AI since `from`, once the writes of the requests are through. */
async function countedSince(from: number): Promise<string[]> {
  await new Promise((resolve) => setTimeout(resolve, 20));
  return usage
    .slice(from)
    .flatMap(({ metric }) => (/^(ai|assistant)_/.test(metric) ? [metric] : []));
}

/** `calls` store nothing, count nothing and ask no model. */
async function countsNothing<T>(calls: () => Promise<T>): Promise<T> {
  const model = scripted();
  const [was, from] = [await stored(), usage.length];
  const answer = await calls();
  expect(await stored()).toEqual(was);
  expect(await countedSince(from)).toEqual([]);
  expect(model.prompts).toEqual([]);
  return answer;
}

// ---------- the model ----------

type Options = Parameters<MockLanguageModelV4['doGenerate']>[0];
type Result = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type Step = (options: Options) => Result | Promise<Result>;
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
const says =
  (text: string): Step =>
  () =>
    result([{ type: 'text', text }], false);
const uses =
  (toolName: string, input: unknown): Step =>
  () =>
    result(
      [{ type: 'tool-call', toolCallId: newId(), toolName, input: JSON.stringify(input) }],
      true,
    );
const PROVIDER_TEXT = 'provider says: PROMPT-TEXT';
const fails =
  (statusCode: number): Step =>
  () => {
    throw new APICallError({
      message: PROVIDER_TEXT,
      url: 'https://provider.invalid/v1/messages',
      requestBodyValues: {},
      statusCode,
    });
  };
/** The steps the model takes from now on; `prompts` is what it was sent. */
function scripted(...steps: Step[]): { prompts: string[] } {
  const seen = { prompts: [] as string[] };
  modelHooks.languageModel = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const step = steps[seen.prompts.length];
      seen.prompts.push(JSON.stringify(options.prompt));
      if (!step) throw new Error('one request too many');
      return step(options);
    },
  });
  return seen;
}
const PROPOSE = uses('propose_create', { typeId: FIRM, values: { [FIRM_NAME]: 'Proposed' } });

/** A turn of the caller that is `working` and free: the model did one step, then was overloaded. */
async function working(step = PROPOSE): Promise<string> {
  const input = message();
  scripted(step, fails(529));
  const turn = await turnOf('send', input);
  expect(turn).toMatchObject({ state: 'working', retryAfterMs: 10_000 });
  return input.turnId;
}
/** A conversation of the member with one question. */
async function conversation(text = 'Before', member = me): Promise<string> {
  scripted(says('Answered.'));
  const turn = await turnOf('send', message({ text }), { member });
  return String(turn.conversationId);
}

// ---------- refused ----------

describe('refused before anything is counted', () => {
  it('support staff in the workspace, and a preview of either kind: all four', async () => {
    const turnId = await working();
    const support = await supportSession(app, me.userId, ws);
    await countsNothing(async () => {
      for (const path of PATHS) {
        for (const id of [turnId, newId()]) {
          const input = inputOf(path, id);
          const reply = await call(path, input, { cookie: support.cookie });
          expect(issueOf(reply), path).toEqual(refusedAs('support_session'));
          for (const headers of [
            ...Object.values(PREVIEW_VALUES).map((value) => ({ [PREVIEW_HEADER]: value })),
            { [PREVIEW_ROLES_HEADER]: NONE },
          ] as Record<string, string>[]) {
            const preview = await call(path, input, { headers });
            expect(issueOf(preview), path).toEqual(refusedAs('preview'));
          }
        }
      }
    });
    expect(await rowOf(turnId)).toMatchObject({ state: 'working', attempts: 1 });
  });

  it('a visitor of the portal, on either address, and nobody', async () => {
    const email = `visitor.${newId()}@example.test`;
    await seedPortalUser({ tenantId: other.tenantId, email, status: 'active' });
    const portalHost = portalHostFor(other.host.split('.')[0] as string);
    const { cookie } = await portalSignIn(email, portalHost);
    const model = scripted();
    for (const path of PATHS) {
      const input = inputOf(path, newId());
      const inPortal = await call(path, input, { cookie, host: portalHost, at: portalApp() });
      expect([inPortal.status, inPortal.data.code], path).toEqual([404, 'NOT_FOUND']);
      for (const sent of [cookie, '']) {
        const inApp = await call(path, input, { cookie: sent, host: other.host });
        expect([inApp.status, inApp.data.code], path).toEqual([401, 'UNAUTHENTICATED']);
      }
    }
    expect(model.prompts).toEqual([]);
    const turns = await asOwner(
      other.tenantId,
      'select id from tenant.assistant_turns where tenant_id = $1',
    );
    expect(turns).toEqual([]);
  });

  it('a workspace that may only read: a turn is shown, and nothing else', async () => {
    const turnId = await working();
    const platform = (text: string) =>
      withConn('migrator', 'platform', (c) => c.query(text, [ws.tenantId]));
    await platform(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, now() - interval '15 days', now())
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
    );
    try {
      const at = newApp();
      await countsNothing(async () => {
        for (const path of ['send', 'continue', 'cancel'] as const) {
          const reply = await call(path, inputOf(path, turnId), { at });
          expect([reply.status, reply.data.code], path).toEqual([402, 'TENANT_READ_ONLY']);
        }
        expect(await turnOf('turn', { turnId }, { at })).toMatchObject({ state: 'working' });
      });
    } finally {
      await platform(
        'update platform.tenant_billing set past_due_since = null where tenant_id = $1::uuid',
      );
    }
  });

  it('without a part the assistant needs `send` is `feature_off`; without its own key all four are unknown', async () => {
    const turnId = await working();
    try {
      for (const key of PARTS) {
        await grant(ws.tenantId, { ...on(FEATURES), [key]: false });
        const reply = await countsNothing(() => call('send', message(), { at: newApp() }));
        expect(issueOf(reply), key).toEqual(refusedAs('feature_off'));
      }
      await grant(ws.tenantId, { ...on(FEATURES), 'assistant.core': false });
      const at = newApp();
      await countsNothing(async () => {
        for (const path of PATHS) {
          const reply = await call(path, inputOf(path, turnId), { at });
          expect([reply.status, reply.data.code], path).toEqual([404, 'NOT_FOUND']);
        }
      });
    } finally {
      await grant(ws.tenantId, on(FEATURES));
    }
  });

  it('switched off for everyone; the two other stops do not refuse a question', async () => {
    stop.mode = 'off';
    const reply = await countsNothing(() => call('send', message()));
    expect(issueOf(reply)).toEqual(refusedAs('assistant_off'));
    for (const mode of ['read_only', 'ask_always'] as const) {
      stop.mode = mode;
      scripted(says('Here.'));
      expect(await turnOf('send', message()), mode).toMatchObject({ state: 'done' });
    }
  });

  it('neither text nor file, and characters that no database stores', async () => {
    await countsNothing(async () => {
      for (const over of [{ text: '' }, { text: ' \n\t ' }, { text: '', files: [] }]) {
        const reply = await call('send', message(over));
        expect(issueOf(reply)).toEqual(refusedAs('empty', 'text'));
      }
      for (const text of ['a\u0000b', 'a\ud800b']) {
        expect(issueOf(await call('send', message({ text })))).toEqual(
          refusedAs('invalid', 'text'),
        );
      }
    });
  });

  it('a conversation that is closed, one that is full, and one whose access is another now', async () => {
    const id = await conversation();
    const set = (sets: string) =>
      asOwner(
        ws.tenantId,
        `update tenant.ai_conversations set ${sets} where tenant_id = $1 and id = $2`,
        [id],
      );
    const send = () => countsNothing(() => call('send', message({ conversationId: id })));
    await set('message_count = 39');
    expect(issueOf(await send())).toEqual(refusedAs('conversation_full', 'conversationId'));
    await set(`message_count = 2, closed_at = now(), closed_reason = 'access_changed'`);
    expect(issueOf(await send())).toEqual(refusedAs('conversation_closed', 'conversationId'));
    // The look that finds it closes it, once, as the chat's does.
    await set(`closed_at = null, closed_reason = null, access_digest = repeat('0', 64)`);
    const first = await call('send', message({ conversationId: id }));
    expect(issueOf(first)).toEqual(refusedAs('conversation_closed', 'conversationId'));
    expect(issueOf(await send())).toEqual(issueOf(first));
  });

  it("the month's AI tokens used up: `send` and `continue`, while a turn is still shown and cancelled", async () => {
    const turnId = await working();
    const day = new Date().toISOString().slice(0, 10);
    const used = [{ metric: 'ai_tokens', latest: 500, latestDay: day, monthSum: 500 }];
    await grant(ws.tenantId, on(FEATURES), { 'ai.tokens_month': 500, 'limits.enforce': 1 });
    const was = setQuotaUsage(quotaUsageCache({ read: async () => used }));
    try {
      const at = newApp();
      await countsNothing(async () => {
        for (const path of ['send', 'continue'] as const) {
          const reply = await call(path, inputOf(path, newId()), { at });
          expect([reply.status, reply.data.code], path).toEqual([402, 'QUOTA_EXCEEDED']);
        }
      });
      expect(await turnOf('turn', { turnId }, { at })).toMatchObject({ state: 'working' });
      expect(await turnOf('cancel', { turnId }, { at })).toMatchObject({ state: 'cancelled' });
    } finally {
      setQuotaUsage(was);
      await grant(ws.tenantId, on(FEATURES), { 'ai.tokens_month': 1e12, 'limits.enforce': 0 });
    }
  });
});

// ---------- foreign ids ----------

describe('attack 4: ids that are not the caller’s', () => {
  it("another's turn, on all four, by a colleague and from another tenant", async () => {
    const turnId = await working();
    const row = await rowOf(turnId);
    const unknown = await call('turn', { turnId: newId() });
    expect([unknown.status, unknown.data.code]).toEqual([404, 'NOT_FOUND']);
    await countsNothing(async () => {
      for (const path of ['continue', 'turn', 'cancel'] as const) {
        for (const member of [colleague, stranger]) {
          const reply = await call(path, { turnId }, { member });
          expect([reply.status, reply.text], path).toEqual([404, unknown.text]);
        }
        const none = await call(path, { turnId: newId() });
        expect([none.status, none.text], path).toEqual([404, unknown.text]);
      }
      const reply = await call('send', message({ turnId }), { member: colleague });
      expect([reply.status, reply.text]).toEqual([404, unknown.text]);
    });
    // In another tenant the same id is a new turn of its own, which sees nothing of this one.
    const model = scripted(says('Mine.'));
    const theirs = await turnOf('send', message({ turnId, text: 'Theirs' }), { member: stranger });
    expect(textIn(theirs)).toEqual(['Mine.']);
    expect(theirs.message?.parts).toHaveLength(1);
    expect(model.prompts.join()).not.toContain('Which firms');
    expect(await rowOf(turnId)).toEqual(row);
  });

  it('a conversation of a colleague, of another tenant, of nobody: the same answer, byte for byte', async () => {
    const marker = `SECRET-${newId()}`;
    const theirs = await conversation(marker, colleague);
    const elsewhere = await conversation(marker, stranger);
    const known = await working();
    const { text: unknown } = await call('turn', { turnId: newId() });
    await countsNothing(async () => {
      for (const conversationId of [theirs, elsewhere, newId()]) {
        for (const turnId of [newId(), known]) {
          const reply = await call('send', message({ turnId, conversationId }));
          expect([reply.status, reply.text]).toEqual([404, unknown]);
          if (turnId !== known) expect(await rowOf(turnId)).toBeUndefined();
        }
      }
    });
    // A row that names one all the same: nothing of it reaches the model or the caller.
    for (const conversationId of [theirs, elsewhere]) {
      const turnId = await working();
      await changeRow(user, turnId, `conversation_id = '${conversationId}'`);
      const model = scripted(says('Done.'));
      const ended = await turnOf('continue', { turnId });
      expect(model.prompts).toHaveLength(1);
      expect(model.prompts.join() + JSON.stringify(ended)).not.toContain(marker);
      expect(ended.conversationId).not.toBe(conversationId);
    }
    expect((await conversationOf(theirs, colleague)).messages).toHaveLength(2);
  });

  it('a file of a colleague, of another tenant, of nobody, and an own one not handed over', async () => {
    const file = async (tenantId: string, ownerId: string, given = true, waiting = false) => {
      const id = newId();
      await asOwner(
        tenantId,
        `insert into tenant.file_objects
           (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by)
         values ($1::uuid, $2::uuid, 'attachment', 'offer.txt', 'text/plain', 10,
                 repeat('a', 64), 'clean', $3::uuid)`,
        [id, ownerId],
      );
      if (given) {
        await asOwner(
          tenantId,
          `insert into tenant.assistant_files
             (tenant_id, file_id, user_id, kind, state, sha256, pages, lines, expires_at)
           values ($1::uuid, $2::uuid, $3::uuid, 'text', ${
             waiting
               ? `'waiting', null, null, null`
               : `'ready', repeat('a', 64), 1, '[[1, "line"]]'`
           }, now() + interval '24 hours')`,
          [id, ownerId],
        );
      }
      return id;
    };
    const own = await file(ws.tenantId, me.userId);
    const foreign = [
      await file(ws.tenantId, colleague.userId),
      await file(other.tenantId, stranger.userId),
      newId(),
      await file(ws.tenantId, me.userId, false),
    ];
    // One that nobody has read yet: reading it would be a write before the refusal.
    const unread = await file(ws.tenantId, me.userId, true, true);
    const state = async () =>
      (
        await asOwner(
          ws.tenantId,
          'select state from tenant.assistant_files where tenant_id = $1 and file_id = $2',
          [unread],
        )
      )[0];
    const theirs = message({ text: 'Theirs' });
    scripted(says('Theirs.'));
    await turnOf('send', theirs, { member: colleague });
    const { text: unknown } = await call('turn', { turnId: newId() });
    await countsNothing(async () => {
      for (const id of foreign) {
        for (const text of ['', 'Look at this']) {
          const reply = await call('send', message({ text, files: [own, unread, id] }));
          expect([reply.status, reply.text]).toEqual([404, unknown]);
        }
      }
      const { turnId } = theirs;
      const reply = await call('send', message({ turnId, files: [unread] }));
      expect([reply.status, reply.text]).toEqual([404, unknown]);
    });
    expect(await state()).toEqual({ state: 'waiting' });
    // An own one is enough, without a word; the message again does not need it any more.
    const input = message({ text: '', files: [own] });
    scripted(says('Seen.'));
    const turn = await turnOf('send', input);
    expect(textIn(turn)).toEqual(['Seen.']);
    expect(await rowOf(input.turnId)).toMatchObject({ files: [own] });
    await asOwner(
      ws.tenantId,
      'delete from tenant.assistant_files where tenant_id = $1 and file_id = $2',
      [own],
    );
    expect(await turnOf('send', input)).toEqual(turn);
  });
});

describe('attack 4: the place', () => {
  it('ids of another tenant and of nobody give the model the ids alone', async () => {
    const secret = `SECRET-${newId()}`;
    const theirs = await contextOf(other, stranger, FEATURES);
    const { id } = await theirs.store.create(FIRM, {
      values: { [FIRM_NAME]: secret } as ValuesPatch,
    });
    const place = { pageId: newId(), typeId: FIRM, recordId: id };
    const model = scripted(uses('list_records', { typeId: FIRM }), says('Nothing there.'));
    const turn = await turnOf('send', message({ text: 'What is this record?', place }));
    expect(turn.state).toBe('done');
    expect(model.prompts).toHaveLength(2);
    expect(model.prompts[0]).toContain(id);
    expect(model.prompts.join() + JSON.stringify(turn)).not.toContain(secret);
  });
});

// ---------- between two calls ----------

describe('between two calls', () => {
  it('attack 3: a role is taken away: the turn ends, and the model is not asked', async () => {
    const turnId = await working(uses('totals', { typeId: FIRM, measures: [{ fn: 'count' }] }));
    const before = await turnOf('turn', { turnId });
    expect(before.progress).toEqual([{ key: 'assistant:progress.totals', typeId: FIRM }]);
    try {
      await setUserRoles(ws.db, seeder, me.userId, [NONE]);
      // Also what the turn has done so far no longer names the type.
      expect((await turnOf('turn', { turnId })).progress).toEqual([
        { key: 'assistant:progress.totals' },
      ]);
      const model = scripted();
      const ended = await turnOf('continue', { turnId });
      expect(ended).toMatchObject({ state: 'stopped', code: 'access_changed', progress: [] });
      expect(ended.message).toBeUndefined();
      expect(model.prompts).toEqual([]);
    } finally {
      await setUserRoles(ws.db, seeder, me.userId, [SELLER]);
    }
  });

  it('attack 11: `continue` twice at once: one works, and there is one answer', async () => {
    const turnId = await working();
    const { messages } = (await stored()) as { messages: number };
    const model = scripted(says('Once.'), says('Twice.'));
    const both = await Promise.all([
      turnOf('continue', { turnId }),
      turnOf('continue', { turnId }),
    ]);
    expect(model.prompts).toHaveLength(1);
    const [done] = both.filter(({ state }) => state === 'done');
    expect(done && textIn(done)).toEqual(['Once.']);
    for (const turn of both.filter(({ state }) => state === 'working')) {
      expect(turn.retryAfterMs).toBeGreaterThan(0);
    }
    expect(await stored()).toMatchObject({ messages: messages + 2 });
    // Once more on the ended turn: the same answer, and nothing is run.
    expect(textIn(await turnOf('continue', { turnId }))).toEqual(['Once.']);
    expect(model.prompts).toHaveLength(1);
  });

  it.each([
    ['the mode is `off`', async () => ({ at: app, back: async () => {} }), 'off'],
    ...PARTS.map(
      (key) =>
        [
          `${key} is gone`,
          async () => {
            await grant(ws.tenantId, { ...on(FEATURES), [key]: false });
            return { at: newApp(), back: () => grant(ws.tenantId, on(FEATURES)) };
          },
          'on',
        ] as const,
    ),
  ] as const)('%s: `continue` ends the turn with what it has', async (_, change, mode) => {
    const [first, second] = [await working(), await working()];
    const model = scripted();
    const { at, back } = await change();
    try {
      stop.mode = mode as AssistantMode;
      expect(await turnOf('turn', { turnId: first }, { at })).toMatchObject({ state: 'working' });
      const ended = await turnOf('continue', { turnId: first }, { at });
      expect(ended).toMatchObject({ state: 'stopped', code: 'assistant_off' });
      expect(textIn(ended)).toEqual([assistantText('assistant.turn.stopped')]);
      expect(ended.message?.parts[1]).toMatchObject({ kind: 'proposal', state: 'proposed' });
      expect(await turnOf('turn', { turnId: first }, { at })).toEqual(ended);
      const cancelled = await turnOf('cancel', { turnId: second }, { at });
      expect(cancelled).toMatchObject({ state: 'cancelled', message: { stopped: 'step_limit' } });
      expect(model.prompts).toEqual([]);
    } finally {
      await back();
    }
  });
});

// ---------- how many at a time ----------

describe('ten messages of one user at once', () => {
  it('three are worked on, seven wait and finish later', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = 0;
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async (options) => {
        asked += 1;
        await held;
        return says('Done.')(options) as Result;
      },
    });
    const inputs = Array.from({ length: 10 }, () => message());
    const waiting: Turn[] = [];
    const sent = inputs.map(async (input) => {
      const turn = await turnOf('send', input);
      if (turn.state === 'working') waiting.push(turn);
      return turn;
    });
    await vi.waitFor(() => expect([waiting.length, asked]).toEqual([7, 3]), { timeout: 15_000 });
    for (const turn of waiting) {
      expect(turn).toEqual({
        turnId: turn.turnId,
        conversationId: null,
        state: 'working',
        progress: [],
        retryAfterMs: 5_000,
      });
    }
    // While there is no room `continue` says the same, and so does the message again.
    const [one] = waiting as [Turn];
    expect(await turnOf('continue', { turnId: one.turnId })).toEqual(one);
    const again = inputs.find(({ turnId }) => turnId === one.turnId);
    expect(await turnOf('send', again)).toEqual(one);
    expect(asked).toBe(3);

    release();
    expect((await Promise.all(sent)).filter(({ state }) => state === 'done')).toHaveLength(3);
    let left = waiting.map(({ turnId }) => turnId);
    for (let round = 0; left.length > 0 && round < 7; round += 1) {
      const turns = await Promise.all(left.map((turnId) => turnOf('continue', { turnId })));
      left = turns.flatMap(({ turnId, state }) => (state === 'working' ? [turnId] : []));
    }
    expect(left).toEqual([]);
    expect(asked).toBe(10);
    for (const { turnId } of inputs) {
      expect(textIn(await turnOf('turn', { turnId }))).toEqual(['Done.']);
    }
  }, 60_000);
});

// ---------- from the question to the answer ----------

describe('from `send` to a stored conversation', () => {
  const COUNT = { typeId: MANY, measures: [{ fn: 'count' }] };

  it('on the stand-in: the answer is there, counted, and in the conversation', async () => {
    const text = 'How many firms do we have, says the stand-in';
    await mine.store.create(FIRM, { values: { [FIRM_NAME]: 'Alder' } as ValuesPatch });
    setMockFixtures([
      {
        match: text,
        steps: [
          { toolCalls: [{ name: 'totals', input: { ...COUNT, typeId: FIRM } }] },
          { text: 'Counted: {{last}}' },
        ],
      },
    ]);
    const from = usage.length;
    const input = message({ text, place: { typeId: FIRM }, typed: [{ from: 0, to: text.length }] });
    const turn = await turnOf('send', input);
    expect(turn).toMatchObject({
      turnId: input.turnId,
      state: 'done',
      progress: [],
      message: { seq: 2, stopped: 'done' },
    });
    expect(turn).not.toHaveProperty('retryAfterMs');
    expect(textIn(turn)?.[0]).toMatch(/^Counted: \{.*\}$/);
    expect(await countedSince(from)).toEqual(
      expect.arrayContaining(['ai_tokens', 'ai_tokens.assistant']),
    );
    const shown = await conversationOf(turn.conversationId);
    expect(shown.title).toBe(text);
    expect(shown.messages).toMatchObject([
      { role: 'user', parts: [{ kind: 'text', text }] },
      { role: 'assistant', withheld: false, parts: turn.message?.parts },
    ]);

    // The next message goes on in it, and knows what was said.
    const model = scripted(says('More.'));
    const next = await turnOf(
      'send',
      message({ conversationId: turn.conversationId, text: 'And?' }),
    );
    expect(next).toMatchObject({ conversationId: turn.conversationId, message: { seq: 4 } });
    expect(model.prompts[0]).toContain(text);
  });

  it.each(['send', 'continue'] as const)(
    'an answer from 201 records is shown by the `%s` that finished it, and withheld after',
    async (path) => {
      const input = message();
      const count = uses('totals', COUNT);
      let turn: Turn;
      if (path === 'send') {
        scripted(count, says('There are 201.'));
        turn = await turnOf('send', input);
      } else {
        scripted(count, fails(529));
        expect(await turnOf('send', input)).toMatchObject({ state: 'working' });
        scripted(says('There are 201.'));
        turn = await turnOf('continue', { turnId: input.turnId });
      }
      expect(turn.state).toBe('done');
      expect(textIn(turn)).toEqual(['There are 201.']);
      for (const again of [
        await turnOf('turn', { turnId: input.turnId }),
        await turnOf('continue', { turnId: input.turnId }),
        await turnOf('send', input),
      ]) {
        expect(again).toMatchObject({ state: 'done', message: { seq: 2, parts: [] } });
      }
      const { messages } = await conversationOf(turn.conversationId);
      expect(messages[1]).toMatchObject({ withheld: true, parts: [] });
    },
  );

  it('the same message again: its answer, also when that has filled the conversation', async () => {
    const conversationId = await conversation();
    await asOwner(
      ws.tenantId,
      'update tenant.ai_conversations set message_count = 38 where tenant_id = $1 and id = $2',
      [conversationId],
    );
    const input = message({ conversationId });
    const model = scripted(says('The last.'));
    const turn = await turnOf('send', input);
    expect(turn).toMatchObject({ state: 'done', message: { seq: 40 } });
    const from = usage.length;
    expect(await turnOf('send', input)).toEqual(turn);
    // After its row is gone too.
    await asOwner(ws.tenantId, 'delete from tenant.assistant_turns where tenant_id = $1');
    expect(await turnOf('send', input)).toEqual(turn);
    expect(model.prompts).toHaveLength(1);
    expect(await countedSince(from)).toEqual([]);
    const full = await call('send', message({ conversationId }));
    expect(issueOf(full)).toEqual(refusedAs('conversation_full', 'conversationId'));
  });

  it('a message ends the turns that were left alone, and tells what they had', async () => {
    const turnId = await working();
    await changeRow(user, turnId, `updated_at = now() - interval '3 minutes'`);
    scripted(says('New.'));
    await turnOf('send', message());
    const left = await turnOf('turn', { turnId });
    expect(left).toMatchObject({ state: 'stopped', code: 'left' });
    expect(left.message?.parts).toMatchObject([{ kind: 'text' }, { kind: 'proposal' }]);
  });
});

// ---------- when something fails ----------

describe('a provider that is down', () => {
  it('`AI_UNAVAILABLE` without a word of its error; the turn stays and goes on later', async () => {
    const input = message();
    for (const path of ['send', 'continue'] as const) {
      scripted(fails(500));
      const reply = await call(path, inputOf(path, input.turnId));
      expect([reply.data.code, reply.data.data], reply.text).toEqual([
        'AI_UNAVAILABLE',
        { reason: 'provider' },
      ]);
      expect(reply.text).not.toContain('PROMPT-TEXT');
      expect(await turnOf('turn', { turnId: input.turnId })).toMatchObject({ state: 'working' });
    }
    scripted(says('Back.'));
    expect(textIn(await turnOf('continue', { turnId: input.turnId }))).toEqual(['Back.']);
  });

  it('a call that was killed: the lease is waited for, then the next one goes on', async () => {
    const turnId = await working();
    await changeRow(
      user,
      turnId,
      `lease_id = '${newId()}', lease_until = now() + interval '3 seconds'`,
    );
    const model = scripted(says('After.'));
    const held = await turnOf('continue', { turnId });
    expect(held.state).toBe('working');
    expect(held.retryAfterMs).toBeGreaterThan(0);
    expect(held.retryAfterMs).toBeLessThanOrEqual(3_000);
    expect(model.prompts).toEqual([]);
    await leaseOver(user, turnId);
    expect(textIn(await turnOf('continue', { turnId }))).toEqual(['After.']);
  });
});

describe('the texts of a turn', () => {
  it('has one for the progress of every tool', () => {
    for (const name of ASSISTANT_TOOLS) {
      expect(hasAssistantText(`assistant.progress.${name}`), name).toBe(true);
    }
  });
});
