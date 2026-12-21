// Stored conversations of the chat (T13DS03a, docs/design/part-13.md §2.22 to §2.26, §4.3, §5.2):
// `ai.converse` answers a question inside a conversation of the user and stores both, safely under
// retries and concurrent calls, and never while a transaction is open. A support session or a
// preview stores nothing. The model is the scripted stand-in of the adapter; every turn goes
// through a spy, so the tests read what the model was given.
import type { ConfigObject } from '@erp/config';
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AskModelInput,
  type MockFixture,
  type ModelToolResult,
  ModelUnavailableError,
  setMockFixtures,
} from '../../src/adapters/model.ts';
import { groundsWithHistory } from '../../src/ai/conversations.ts';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { grant } from './support.ts';

// Every model turn goes through this spy; `probe` runs before a turn is answered.
const spy = vi.hoisted(() => ({
  inputs: [] as unknown[],
  probe: null as null | (() => Promise<void>),
}));
vi.mock('../../src/adapters/model.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/model.ts')>();
  return {
    ...real,
    askModel: vi.fn(async (input: AskModelInput) => {
      spy.inputs.push({ ...input, messages: structuredClone(input.messages) });
      if (spy.probe) await spy.probe();
      return real.askModel(input);
    }),
  };
});
const { askModel } = await import('../../src/adapters/model.ts');
const turns = vi.mocked(askModel);
const inputs = () => spy.inputs as AskModelInput[];

/** A role of the tenant's own that may only create companies (never read them). */
const CREATE_ONLY_ROLE = newId();
const createOnlyRole = {
  id: CREATE_ONLY_ROLE,
  kind: 'role',
  key: 'x_create_only',
  rev: 1,
  body: {
    name: { en: 'Create only' },
    grants: {},
    rules: { [COMPANY]: { create: { allow: true } } },
  },
} as ConfigObject;

interface Converse {
  conversationId: string;
  title: string;
  message: { seq: number; parts: { kind: string }[]; stopped: string; createdAt: string };
}
interface Refusal {
  code?: string;
  data?: { issues?: { path: string; code: string }[]; reason?: string };
}

const usage: UsageItem[] = [];
const app = testApp({
  usage: async (batch) => {
    usage.push(...batch);
  },
});

let ws: Workspace;
let offAnswer: { status: number; data: Refusal };
const dealIds: string[] = [];

const converse = (
  m: Member,
  input: { conversationId: string | null; messageId?: string; text: string },
  client = app,
) =>
  answer<Converse & Refusal>(
    client.as(m.session, ws.host).call('ai.converse', { messageId: newId(), ...input }),
  );
const ok = async (m: Member, input: Parameters<typeof converse>[1]) => {
  const res = await converse(m, input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const issueOf = (data: Refusal) => data.data?.issues?.[0]?.code;

/** The rows of the tenant's conversations and messages, read as the tenant. */
const conversationRow = async (id: string) => {
  const [row] = await ws.db.read((tx) =>
    tx.query<{
      user_id: string;
      title: string;
      access_digest: string;
      message_count: number;
      tokens: string | number;
      days: number;
    }>(
      `select user_id, title, access_digest, message_count, tokens,
              round(extract(epoch from (expires_at - updated_at)) / 86400)::int as days
         from tenant.ai_conversations where tenant_id = $1 and id = $2`,
      [tx.tenantId, id],
    ),
  );
  return row;
};
const messagesOf = (conversationId: string) =>
  ws.db.read((tx) =>
    tx.query<{
      seq: number;
      id: string;
      role: string;
      parts: { kind: string; text?: string }[];
      stopped: string | null;
      grounds: Record<string, string[]> | null;
      grounds_overflow: boolean;
    }>(
      `select seq, id, role, parts, stopped, grounds, grounds_overflow
         from tenant.ai_messages where tenant_id = $1 and conversation_id = $2 order by seq`,
      [tx.tenantId, conversationId],
    ),
  );
const countRows = async () => {
  const [row] = await ws.db.read((tx) =>
    tx.query<{ c: number; m: number }>(
      `select (select count(*)::int from tenant.ai_conversations where tenant_id = $1) as c,
              (select count(*)::int from tenant.ai_messages where tenant_id = $1) as m`,
      [tx.tenantId],
    ),
  );
  return row;
};
/** Runs one statement as the migrator inside the tenant's context (audit rows, states set). */
const asTenant = <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<T>(sql, params);
    await c.query('commit');
    return rows;
  });
/** Sets columns of a conversation (a state the API reaches only slowly). */
const setConversation = (id: string, set: string) =>
  asTenant(`update tenant.ai_conversations set ${set} where tenant_id = $1 and id = $2`, [
    ws.tenantId,
    id,
  ]);
/** Backends of the app's role idle inside a transaction that touched the conversation tables. */
const idleInConversation = () =>
  withConn('client', 'tenant', async (c) => {
    const [row] = await c.query<{ n: number }>(
      `select count(*)::int as n from pg_stat_activity
        where usename = current_user and state like 'idle in transaction%'
          and query ~ 'tenant\\.ai_(conversations|messages)'`,
    );
    return row?.n ?? -1;
  });
/** Tool results the model was given in the last turn of the last question. */
const lastResults = (): ModelToolResult[] =>
  (inputs().at(-1)?.messages ?? []).flatMap((m) => (m.role === 'tool' ? m.results : []));

beforeAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  ws = await crmWorkspace('standard', [createOnlyRole]);
  // `feature_off` first, on an app of its own: the tenant state is cached per app.
  await grant(ws.tenantId, { 'ai.chat': false, 'ai.history': true });
  offAnswer = await answer<Refusal>(
    testApp()
      .as(ws.members.admin.session, ws.host)
      .call('ai.converse', { conversationId: null, messageId: newId(), text: 'Hello' }),
  );
  await grant(ws.tenantId, { 'ai.chat': true, 'ai.history': true }, { 'ai.conversationDays': 7 });
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 't13ds03a' },
    ws.mover.userId,
    [CREATE_ONLY_ROLE],
  );
  for (const name of ['Alpha deal', 'Beta deal']) {
    const res = await answer<{ id: string }>(
      app.as(ws.members.admin.session, ws.host).call('records.create', {
        typeId: DEAL,
        values: { [NAME]: name, [STAGE]: 'lead', [AMOUNT]: { amount: 1000, currency: 'EUR' } },
      }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    dealIds.push(res.data.id);
  }
}, 120_000);
beforeEach(() => {
  setMockFixtures([]);
  turns.mockClear();
  spy.inputs.length = 0;
  spy.probe = null;
  usage.length = 0;
});
afterAll(() => setMockFixtures([]));

describe('ai.converse stores a conversation', () => {
  it('starts a conversation with the question as its title, the digest and the retention', async () => {
    const text = `${'How many deals do we have this quarter, and how many of them are won? '.repeat(3)}`;
    const res = await ok(ws.members.admin, { conversationId: null, text });
    expect(res.title).toBe(text.trim().slice(0, 120));
    expect(res.message.seq).toBe(2);
    expect(res.message.stopped).toBe('done');
    expect(res.message.parts[0]?.kind).toBe('text');
    expect(res.message.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    const row = await conversationRow(res.conversationId);
    expect(row?.user_id).toBe(ws.members.admin.userId);
    expect(row?.title).toBe(res.title);
    expect(row?.access_digest).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.message_count).toBe(2);
    expect(Number(row?.tokens)).toBeGreaterThan(0);
    // `expires_at` is the last message plus `ai.conversationDays` (7 for this tenant).
    expect(row?.days).toBe(7);
    const messages = await messagesOf(res.conversationId);
    expect(messages.map((m) => [m.seq, m.role])).toEqual([
      [1, 'user'],
      [2, 'assistant'],
    ]);
    expect(messages[0]?.parts).toEqual([{ kind: 'text', text }]);
    // Counted as `ai.ask`: one request, the tokens of each turn.
    const metric = (name: string) =>
      usage
        .filter((u) => u.tenantId === ws.tenantId && u.metric === name)
        .reduce((n, u) => n + u.value, 0);
    expect(metric('ai_requests')).toBe(1);
    expect(metric('ai_tokens')).toBeGreaterThan(0);
    // The audit row and the event hold ids and counts, never the text.
    const audit = await asTenant<{ action: string; detail: Record<string, unknown> }>(
      'select action, detail from tenant.audit_log where tenant_id = $1 and object_id = $2',
      [ws.tenantId, res.conversationId],
    );
    expect(audit.map((a) => a.action)).toEqual(['ai.conversation_create']);
    expect(audit[0]?.detail).toMatchObject({
      conversationId: res.conversationId,
      questionMessageId: messages[0]?.id,
      answerMessageId: messages[1]?.id,
      seq: 2,
      messageCount: 2,
    });
    const events = await asTenant<{ topic: string; payload: unknown }>(
      `select topic, payload from tenant.outbox where tenant_id = $1 and payload->>'conversationId' = $2`,
      [ws.tenantId, res.conversationId],
    );
    expect(events.map((e) => e.topic)).toEqual(['ai.conversation_created']);
    expect(JSON.stringify([audit, events])).not.toContain('quarter');
    expect(JSON.stringify([audit, events])).not.toContain('"parts"');
    // Another user's digest differs: their rules differ.
    const other = await ok(ws.members.limited, { conversationId: null, text: 'Count deals' });
    expect((await conversationRow(other.conversationId))?.access_digest).not.toBe(
      row?.access_digest,
    );
  });

  it('gives the model the stored texts in order, then the question', async () => {
    setMockFixtures([
      { match: 'first thing', steps: [{ text: 'First answer.' }] },
      { match: 'second thing', steps: [{ text: 'Second answer.' }] },
    ]);
    const first = await ok(ws.members.admin, { conversationId: null, text: 'The first thing' });
    spy.inputs.length = 0;
    const second = await ok(ws.members.admin, {
      conversationId: first.conversationId,
      text: 'The second thing',
    });
    expect(second.conversationId).toBe(first.conversationId);
    expect(second.message.seq).toBe(4);
    expect(inputs()[0]?.messages).toEqual([
      { role: 'user', content: 'The first thing' },
      { role: 'assistant', content: 'First answer.' },
      { role: 'user', content: 'The second thing' },
    ]);
    const audit = await asTenant<{ action: string }>(
      'select action from tenant.audit_log where tenant_id = $1 and object_id = $2 order by at, id',
      [ws.tenantId, first.conversationId],
    );
    expect(audit.map((a) => a.action)).toEqual(['ai.conversation_create', 'ai.message_add']);
  });

  it('answers a repeated message id and a retried first question from what is stored', async () => {
    const messageId = newId();
    const first = await ok(ws.members.admin, { conversationId: null, messageId, text: 'Count' });
    expect(turns).toHaveBeenCalled();
    turns.mockClear();
    usage.length = 0;
    const retried = await ok(ws.members.admin, { conversationId: null, messageId, text: 'Count' });
    const repeated = await ok(ws.members.admin, {
      conversationId: first.conversationId,
      messageId,
      text: 'Count',
    });
    expect(retried).toEqual(first);
    expect(repeated).toEqual(first);
    expect(turns).not.toHaveBeenCalled();
    expect(usage.filter((u) => u.metric === 'ai_requests')).toEqual([]);
    expect((await messagesOf(first.conversationId)).length).toBe(2);
    // Two retries of a new first question at once: one conversation, one answer for both.
    const both = newId();
    const [a, b] = await Promise.all([
      converse(ws.members.admin, { conversationId: null, messageId: both, text: 'Count again' }),
      converse(ws.members.admin, { conversationId: null, messageId: both, text: 'Count again' }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.data.conversationId).toBe(b.data.conversationId);
    expect(a.data.message).toEqual(b.data.message);
  });

  it("refuses another user's message id and conversation id as NOT_FOUND", async () => {
    const messageId = newId();
    const mine = await ok(ws.members.admin, { conversationId: null, messageId, text: 'Count' });
    turns.mockClear();
    const asRetry = await converse(ws.members.sales, {
      conversationId: null,
      messageId,
      text: 'x',
    });
    expect(asRetry.status).toBe(404);
    const theirs = await converse(ws.members.sales, {
      conversationId: mine.conversationId,
      text: 'Count',
    });
    expect(theirs.status).toBe(404);
    // A message of the same user sent with another conversation of theirs is not a retry of it.
    const other = await ok(ws.members.admin, { conversationId: null, text: 'Count' });
    turns.mockClear();
    const crossed = await converse(ws.members.admin, {
      conversationId: other.conversationId,
      messageId,
      text: 'Count',
    });
    expect(crossed.status).toBe(404);
    expect(turns).not.toHaveBeenCalled();
    expect((await messagesOf(mine.conversationId)).length).toBe(2);
  });

  it('stores two questions asked at once in one conversation under distinct numbers', async () => {
    const start = await ok(ws.members.admin, { conversationId: null, text: 'Count' });
    const both = await Promise.all([
      converse(ws.members.admin, { conversationId: start.conversationId, text: 'Count one' }),
      converse(ws.members.admin, { conversationId: start.conversationId, text: 'Count two' }),
    ]);
    for (const res of both) expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(both.map((r) => r.data.message.seq).sort()).toEqual([4, 6]);
    const messages = await messagesOf(start.conversationId);
    expect(messages.map((m) => m.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await conversationRow(start.conversationId))?.message_count).toBe(6);
  });

  it('refuses, under the lock, the one of two questions at once that would pass 40 messages', async () => {
    const start = await ok(ws.members.admin, { conversationId: null, text: 'Count' });
    await setConversation(start.conversationId, 'message_count = 38');
    // Both questions reach the model before either is written, so both passed the check made
    // before the model; only the re-check on the locked row can refuse the second.
    let waiting = 0;
    let release = () => {};
    const together = new Promise<void>((resolve) => {
      release = resolve;
    });
    spy.probe = async () => {
      if (waiting >= 2) return;
      waiting += 1;
      if (waiting === 2) release();
      await together;
    };
    const both = await Promise.all([
      converse(ws.members.admin, { conversationId: start.conversationId, text: 'Count one' }),
      converse(ws.members.admin, { conversationId: start.conversationId, text: 'Count two' }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 422]);
    const refused = both.find((r) => r.status === 422);
    expect(issueOf(refused?.data ?? {})).toBe('conversation_full');
    expect(both.find((r) => r.status === 200)?.data.message.seq).toBe(40);
    expect((await conversationRow(start.conversationId))?.message_count).toBe(40);
    expect((await messagesOf(start.conversationId)).map((m) => m.seq)).toEqual([1, 2, 39, 40]);
  });

  it('keeps no transaction open while the model runs', async () => {
    // The probe sees a transaction left open on these tables (a positive control first).
    await withConn('client', 'tenant', async (held) => {
      await held.query('begin');
      await held.query('select 1 from tenant.ai_conversations limit 0');
      expect(await idleInConversation()).toBeGreaterThan(0);
      await held.query('rollback');
    });
    const seen: number[] = [];
    spy.probe = async () => {
      seen.push(await idleInConversation());
    };
    const start = await ok(ws.members.admin, { conversationId: null, text: 'Count' });
    await ok(ws.members.admin, { conversationId: start.conversationId, text: 'Count more' });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.every((n) => n === 0)).toBe(true);
  });

  it('stores a declined question with no parts and answers it', async () => {
    setMockFixtures([{ match: 'decline this', steps: [{ refusal: true }] }]);
    const res = await ok(ws.members.admin, { conversationId: null, text: 'Please decline this' });
    expect(res.message.stopped).toBe('declined');
    expect(res.message.parts).toEqual([]);
    const [, stored] = await messagesOf(res.conversationId);
    expect(stored?.stopped).toBe('declined');
    expect(stored?.parts).toEqual([]);
  });

  it('refuses a closed or a full conversation', async () => {
    const closed = await ok(ws.members.admin, { conversationId: null, text: 'Count' });
    await setConversation(
      closed.conversationId,
      `closed_at = now(), closed_reason = 'access_changed'`,
    );
    const full = await ok(ws.members.admin, { conversationId: null, text: 'Count' });
    await setConversation(full.conversationId, 'message_count = 40');
    turns.mockClear();
    const a = await converse(ws.members.admin, {
      conversationId: closed.conversationId,
      text: 'x',
    });
    expect(a.status).toBe(422);
    expect(issueOf(a.data)).toBe('conversation_closed');
    const b = await converse(ws.members.admin, { conversationId: full.conversationId, text: 'x' });
    expect(b.status).toBe(422);
    expect(issueOf(b.data)).toBe('conversation_full');
    expect(turns).not.toHaveBeenCalled();
    expect((await messagesOf(full.conversationId)).length).toBe(2);
  });

  it('answers AI_UNAVAILABLE and stores nothing when the model cannot be reached', async () => {
    const before = await countRows();
    turns.mockRejectedValueOnce(new ModelUnavailableError('provider'));
    const res = await converse(ws.members.admin, { conversationId: null, text: 'Count' });
    expect(res.status).toBe(503);
    expect(res.data.code).toBe('AI_UNAVAILABLE');
    expect(await countRows()).toEqual(before);
  });

  it('refuses without ai.chat (feature_off)', () => {
    expect(offAnswer.status).toBe(422);
    expect(issueOf(offAnswer.data)).toBe('feature_off');
  });
});

describe('T13D case 4: a display tool naming an unreadable or create-only type, or a hidden field', () => {
  it('is a tool error and adds no part', async () => {
    const [dealId = ''] = dealIds;
    const showTable = (fieldIds: string[]) => ({
      name: 'show_table',
      input: { typeId: DEAL, ids: [dealId], fieldIds },
    });
    const showCompany = { name: 'show_record', input: { typeId: COMPANY, id: newId() } };
    const fixtures: MockFixture[] = [
      {
        match: 'show the hidden',
        steps: [{ toolCalls: [showTable([AMOUNT]), showCompany] }, { text: 'Shown.' }],
      },
      { match: 'show a company', steps: [{ toolCalls: [showCompany] }, { text: 'Shown.' }] },
      {
        match: 'show the deal',
        steps: [
          {
            toolCalls: [
              showTable([NAME]),
              { name: 'show_record', input: { typeId: DEAL, id: dealId } },
            ],
          },
          { text: 'Shown.' },
        ],
      },
    ];
    setMockFixtures(fixtures);

    // The limited role reads deals without their amount and never reads companies.
    const limited = await ok(ws.members.limited, { conversationId: null, text: 'show the hidden' });
    expect(limited.message.parts).toEqual([{ kind: 'text', text: 'Shown.' }]);
    const refused = lastResults();
    expect(refused.map((r) => [r.name, r.isError])).toEqual([
      ['show_table', true],
      ['show_record', true],
    ]);
    expect(refused.map((r) => (r.output as { error: string }).error)).toEqual([
      'unknown_field',
      'forbidden',
    ]);
    // A role that may only create companies may not show one.
    const mover = await ok(ws.mover, { conversationId: null, text: 'show a company' });
    expect(mover.message.parts).toEqual([{ kind: 'text', text: 'Shown.' }]);
    expect(lastResults().map((r) => [r.name, r.isError])).toEqual([['show_record', true]]);
    const [, stored] = await messagesOf(mover.conversationId);
    expect(stored?.parts).toEqual([{ kind: 'text', text: 'Shown.' }]);

    // The same calls within the caller's rights become parts, stored as references.
    const admin = await ok(ws.members.admin, { conversationId: null, text: 'show the deal' });
    expect(admin.message.parts.map((p) => p.kind)).toEqual(['text', 'table', 'record']);
    const [, shown] = await messagesOf(admin.conversationId);
    expect(shown?.parts).toEqual(admin.message.parts);
  });
});

describe('T13D case 7: a support session and a preview request', () => {
  it('store nothing', async () => {
    const before = await countRows();
    const support = await supportSession(app, ws.members.admin.userId, ws);
    const bySupport = await answer<Refusal>(
      app
        .as(support, ws.host)
        .call('ai.converse', { conversationId: null, messageId: newId(), text: 'Count' }),
    );
    expect(bySupport.status, JSON.stringify(bySupport.data)).toBe(422);
    expect(issueOf(bySupport.data)).toBe('support_session');
    for (const value of ['1', 'live']) {
      const res = await app.fetch(
        new Request(`https://${ws.host}/api/rpc/ai/converse`, {
          method: 'POST',
          headers: {
            origin: `https://${ws.host}`,
            cookie: ws.members.admin.session.cookie,
            'content-type': 'application/json',
            [PREVIEW_HEADER]: value,
          },
          body: JSON.stringify({
            json: { conversationId: null, messageId: newId(), text: 'Count' },
          }),
        }),
      );
      const body = (await res.json()) as { json: Refusal };
      expect(res.status, JSON.stringify(body)).toBe(422);
      expect(issueOf(body.json)).toBe('preview');
    }
    expect(turns).not.toHaveBeenCalled();
    expect(await countRows()).toEqual(before);
  });
});

describe('T13D case 3 (through history): an answer built on an earlier one', () => {
  it('carries the grounds of the history it was given', async () => {
    setMockFixtures([
      {
        match: 'list the deals',
        steps: [
          { toolCalls: [{ name: 'list_records', input: { typeId: DEAL } }] },
          { text: 'Here they are.' },
        ],
      },
      { match: 'which was first', steps: [{ text: 'Alpha deal, from before.' }] },
    ]);
    const first = await ok(ws.members.admin, { conversationId: null, text: 'list the deals' });
    const [, listed] = await messagesOf(first.conversationId);
    const read = listed?.grounds?.[DEAL] ?? [];
    expect(read).toEqual(expect.arrayContaining(dealIds));
    // The follow-up reads nothing itself, yet its answer rests on the first one's records.
    const next = await ok(ws.members.admin, {
      conversationId: first.conversationId,
      text: 'which was first?',
    });
    expect(lastResults()).toEqual([]);
    const stored = (await messagesOf(first.conversationId)).find((m) => m.seq === next.message.seq);
    expect(stored?.grounds?.[DEAL]?.sort()).toEqual([...read].sort());
    expect(stored?.grounds_overflow).toBe(false);
  });
});

describe('groundsWithHistory', () => {
  it('keeps its own grounds first, adds the history, caps the ids and inherits overflow', () => {
    const own = { grounds: { t1: ['a', 'b'] }, overflow: false };
    const history = [
      { grounds: {}, groundsOverflow: false },
      { grounds: { t1: ['b', 'c'], t2: ['d'] }, groundsOverflow: false },
    ];
    expect(groundsWithHistory(own, history)).toEqual({
      grounds: { t1: ['a', 'b', 'c'], t2: ['d'] },
      overflow: false,
    });
    // More distinct ids than the cap: the history's are cut, never the answer's own.
    expect(groundsWithHistory(own, history, 3)).toEqual({
      grounds: { t1: ['a', 'b', 'c'] },
      overflow: true,
    });
    // A history message that overflowed makes the new answer overflow too.
    const overflowed = [{ grounds: { t1: ['a'] }, groundsOverflow: true }];
    expect(groundsWithHistory(own, overflowed).overflow).toBe(true);
    expect(groundsWithHistory({ grounds: {}, overflow: true }, []).overflow).toBe(true);
  });
});

describe('the daily limit', () => {
  it('refuses past it, before the model, and stores nothing', async () => {
    await grant(ws.tenantId, { 'ai.chat': true, 'ai.history': true }, { aiRequests: 1 });
    const before = await countRows();
    const res = await converse(
      ws.members.admin,
      { conversationId: null, text: 'Count' },
      testApp(),
    );
    expect(res.status).toBe(422);
    expect(issueOf(res.data)).toBe('daily_limit');
    expect(turns).not.toHaveBeenCalled();
    expect(await countRows()).toEqual(before);
  });
});
