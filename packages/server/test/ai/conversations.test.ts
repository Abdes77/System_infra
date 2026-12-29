// Stored conversations of the chat (T13DS03a, docs/design/part-13.md §2.22 to §2.26, §4.3, §5.2):
// `ai.converse` answers a question inside a conversation of the user and stores both, safely under
// retries and concurrent calls, and never while a transaction is open. A support session or a
// preview stores nothing. The model is the scripted stand-in of the adapter; every turn goes
// through a spy, so the tests read what the model was given.
//
// T13DS04 adds `ai.conversationGet`, closing (T13D case 2: the access digest changed) and
// withholding (T13D case 3: a record of an answer's grounds left the reader's reach). Roles are
// read through a role cache without memory, so a role change counts at the next request. T13DS09
// adds case 3 through totals: the records behind a total are grounds too.
import type { ConfigObject, ObjectBody } from '@erp/config';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { platformApi, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { recordTablesOf } from '@erp/records/testing';
import { APICallError } from 'ai';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { VC_CONFIG } from '../../../../tools/build/functions.mjs';
import {
  type AskModelInput,
  type MockFixture,
  type ModelToolResult,
  ModelUnavailableError,
  setMockFixtures,
} from '../../src/adapters/model.ts';
import { groundsWithHistory } from '../../src/ai/conversations.ts';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { CONVERSE_TIME_MS } from '../../src/procedures/ai.ts';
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
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { grant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

// Every model turn goes through this spy; `probe` runs before a turn is answered, and `beforeRead`
// before the handler looks the question up (a read it makes before the model).
const spy = vi.hoisted(() => ({
  inputs: [] as unknown[],
  probe: null as null | (() => Promise<void>),
  beforeRead: null as null | (() => void),
}));
vi.mock('../../src/ai/conversations.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/ai/conversations.ts')>();
  return {
    ...real,
    findAsked: (...args: Parameters<typeof real.findAsked>) => {
      spy.beforeRead?.();
      return real.findAsked(...args);
    },
  };
});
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

/**
 * The name of every connection this file opens (`PGAPPNAME`, which the driver reads when it makes a
 * pool), so `idleInConversation` does not count those of a file that runs beside it.
 */
const APP_NAME = `test-conversations-${newId()}`;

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

/** Tenant roles whose rules case 2 changes, and the own-deals role of case 3. */
const FIELD_ROLE = newId();
const CONDITION_ROLE = newId();
const OWN_DEALS_ROLE = newId();
const stageIs = (stage: string) => ({ op: 'eq', left: { field: STAGE }, right: { value: stage } });
const roleBody = (name: string, dealRule: Record<string, unknown>) => ({
  name: { en: name },
  grants: {},
  rules: { [DEAL]: dealRule },
});
const fieldBody = (hidden: boolean) =>
  roleBody('Deals', {
    read: { allow: true },
    ...(hidden ? { fields: { [AMOUNT]: 'hidden' } } : {}),
  });
const conditionBody = (narrow: boolean) =>
  roleBody('Open deals', {
    read: {
      allow: true,
      when: {
        v: 1,
        root: narrow ? stageIs('lead') : { op: 'or', args: [stageIs('lead'), stageIs('won')] },
      },
    },
  });
const roleObject = (id: string, key: string, body: unknown) =>
  ({ id, kind: 'role', key, rev: 1, body }) as ConfigObject;
const ownDealsRole = roleObject(
  OWN_DEALS_ROLE,
  'x_t13d_own_deals',
  roleBody('Own deals', {
    read: {
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
    },
  }),
);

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
  roles: createRoleCache({ ttlMs: 0 }),
});

let ws: Workspace;
let offAnswer: { status: number; data: Refusal };
let offList: { status: number; data: Refusal };
let offRemove: { status: number; data: Refusal };
let offGet: { status: number; data: Refusal };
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

interface Listed {
  items: { id: string; title: string; updatedAt: string; closed: boolean }[];
  nextCursor: string | null;
}
const list = (m: Member, input: { cursor?: string; limit?: number } = {}) =>
  answer<Listed & Refusal>(app.as(m.session, ws.host).call('ai.conversationList', input));
const remove = (m: Member, id: string) =>
  answer<{ ok?: boolean } & Refusal>(
    app.as(m.session, ws.host).call('ai.conversationRemove', { id }),
  );
interface Shown {
  seq: number;
  role: string;
  parts: { kind: string; text?: string }[];
  stopped: string | null;
  withheld: boolean;
  createdAt: string;
}
interface Got {
  id: string;
  title: string;
  closed: boolean;
  closedReason: string | null;
  messages: Shown[];
}
const get = (m: Member, id: string, client = app) =>
  answer<Got & Refusal>(client.as(m.session, ws.host).call('ai.conversationGet', { id }));
const got = async (m: Member, id: string) => {
  const res = await get(m, id);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
/** Every page of the caller's list with the page size `limit`, and the pages' sizes. */
const listAll = async (m: Member, limit: number) => {
  const items: Listed['items'] = [];
  const sizes: number[] = [];
  let cursor: string | undefined;
  do {
    const res = await list(m, cursor === undefined ? { limit } : { limit, cursor });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    items.push(...res.data.items);
    sizes.push(res.data.items.length);
    cursor = res.data.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return { items, sizes };
};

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
/**
 * Backends of the app's role, opened by this file, idle inside a transaction that touched the
 * conversation tables.
 */
const idleInConversation = () =>
  withConn('client', 'tenant', async (c) => {
    const [row] = await c.query<{ n: number }>(
      `select count(*)::int as n from pg_stat_activity
        where usename = current_user and application_name = $1
          and state like 'idle in transaction%'
          and query ~ 'tenant\\.ai_(conversations|messages)'`,
      [APP_NAME],
    );
    return row?.n ?? -1;
  });
/** Tool results the model was given in the last turn of the last question. */
const lastResults = (): ModelToolResult[] =>
  (inputs().at(-1)?.messages ?? []).flatMap((m) => (m.role === 'tool' ? m.results : []));

beforeAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  // Before the first connection.
  vi.stubEnv('PGAPPNAME', APP_NAME);
  ws = await crmWorkspace('standard', [
    createOnlyRole,
    roleObject(FIELD_ROLE, 'x_t13d_field', fieldBody(false)),
    roleObject(CONDITION_ROLE, 'x_t13d_condition', conditionBody(false)),
    ownDealsRole,
  ]);
  // `feature_off` first, on an app of its own: the tenant state is cached per app.
  await grant(ws.tenantId, { 'ai.chat': false, 'ai.history': true });
  offAnswer = await answer<Refusal>(
    testApp()
      .as(ws.members.admin.session, ws.host)
      .call('ai.converse', { conversationId: null, messageId: newId(), text: 'Hello' }),
  );
  const offApp = testApp().as(ws.members.admin.session, ws.host);
  offList = await answer<Refusal>(offApp.call('ai.conversationList', {}));
  offRemove = await answer<Refusal>(offApp.call('ai.conversationRemove', { id: newId() }));
  offGet = await answer<Refusal>(offApp.call('ai.conversationGet', { id: newId() }));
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
  spy.beforeRead = null;
  usage.length = 0;
});
afterAll(() => {
  setMockFixtures([]);
  vi.unstubAllEnvs();
});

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
    // Positive controls first: the probe sees every transaction this file leaves open on these
    // tables, on the app's own pool and on a connection of the test, and only those.
    let open = 0;
    let counted = () => {};
    const all = new Promise<void>((resolve) => {
      counted = resolve;
    });
    const hold = (table: string) =>
      ws.db.read(async (tx) => {
        await tx.query(`select 1 from tenant.${table} limit 0`);
        open += 1;
        if (open < 3) return all;
        try {
          expect(await idleInConversation()).toBe(3);
        } finally {
          counted();
        }
      });
    await Promise.all([hold('ai_conversations'), hold('ai_messages'), hold('ai_messages')]);
    expect(await idleInConversation()).toBe(0);
    await withConn('client', 'tenant', async (held) => {
      await held.query('begin');
      await held.query('select 1 from tenant.ai_conversations limit 0');
      expect(await idleInConversation()).toBe(1);
      await held.query('rollback');
      // As another file's connection: not counted.
      await held.query(`set application_name = 'another test file'`);
      await held.query('begin');
      await held.query('select 1 from tenant.ai_conversations limit 0');
      expect(await idleInConversation()).toBe(0);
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

  it('stores a question that ran out of time as step_limit and answers a retry from it', async () => {
    // The clock jumps past the end time during the second turn, which the end then stops.
    const real = performance.now.bind(performance);
    let jump = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => real() + jump);
    const messageId = newId();
    try {
      setMockFixtures([
        {
          match: 'slow question',
          steps: [{ toolCalls: [{ name: 'list_records', input: { typeId: DEAL } }] }],
        },
      ]);
      spy.probe = async () => {
        if (inputs().length < 2) return;
        jump = CONVERSE_TIME_MS;
        throw new DOMException('the turn timed out', 'TimeoutError');
      };
      const input = { conversationId: null, messageId, text: 'A slow question' };
      const first = await ok(ws.members.admin, input);
      expect(first.message).toMatchObject({ seq: 2, stopped: 'step_limit', parts: [] });
      // Each turn got what was left of the time, counted from the start of the handler.
      const given = inputs().map((i) => i.timeoutMs ?? Number.NaN);
      expect(given).toHaveLength(2);
      expect(given[0]).toBeLessThanOrEqual(CONVERSE_TIME_MS);
      expect(given[1]).toBeLessThanOrEqual(given[0] as number);
      expect(given[1]).toBeGreaterThan(0);
      const [, stored] = await messagesOf(first.conversationId);
      expect(stored).toMatchObject({ stopped: 'step_limit', parts: [] });
      expect([...(stored?.grounds?.[DEAL] ?? [])].sort()).toEqual([...dealIds].sort());
      expect(Number((await conversationRow(first.conversationId))?.tokens)).toBeGreaterThan(0);
      // The turn the end cut off told no tokens: it is counted as such, never as a number of them.
      expect(usage.filter((u) => u.metric === 'ai_turns_unmetered').map((u) => u.value)).toEqual([
        1,
      ]);

      turns.mockClear();
      expect(await ok(ws.members.admin, input)).toEqual(first);
      expect(turns).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it('stores a question that got too large for the model as step_limit; any other refusal stores nothing', async () => {
    const refusal = (statusCode: number, message: string) =>
      new APICallError({ message, url: 'x', requestBodyValues: {}, statusCode });
    const metric = (name: string) =>
      usage.filter((u) => u.metric === name).reduce((n, u) => n + u.value, 0);
    const failSecond = (error: Error) => {
      turns.mockClear();
      spy.inputs.length = 0;
      usage.length = 0;
      setMockFixtures([
        {
          match: 'large question',
          steps: [{ toolCalls: [{ name: 'list_records', input: { typeId: DEAL } }] }],
        },
      ]);
      spy.probe = async () => {
        if (inputs().length >= 2) throw error;
      };
    };
    const input = { conversationId: null, messageId: newId(), text: 'A large question' };
    failSecond(refusal(413, 'Request too large'));
    const first = await ok(ws.members.admin, input);
    expect(first.message).toMatchObject({ seq: 2, stopped: 'step_limit', parts: [] });
    expect(metric('ai_requests')).toBe(1);
    expect(metric('ai_tokens')).toBeGreaterThan(0);
    const row = await conversationRow(first.conversationId);
    expect(Number(row?.tokens)).toBe(metric('ai_tokens'));
    expect(await ok(ws.members.admin, input)).toEqual(first);

    const before = await countRows();
    failSecond(refusal(401, 'invalid x-api-key'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await converse(ws.members.admin, { conversationId: null, text: 'large question' });
    log.mockRestore();
    expect(res.status).toBe(500);
    expect(await countRows()).toEqual(before);
    expect(metric('ai_tokens')).toBeGreaterThan(0);
  });

  it('counts the reads before the model in the time of the question', async () => {
    const real = performance.now.bind(performance);
    let jump = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => real() + jump);
    const askAfter = async (readMs: number) => {
      spy.beforeRead = () => {
        jump += readMs;
      };
      return ok(ws.members.admin, { conversationId: null, text: 'After slow reads' });
    };
    try {
      expect((await askAfter(10_000)).message.stopped).toBe('done');
      expect(inputs()[0]?.timeoutMs).toBeLessThanOrEqual(CONVERSE_TIME_MS - 10_000);

      // Reads that used all of it: no model turn, and still an answer that is stored.
      turns.mockClear();
      const late = await askAfter(CONVERSE_TIME_MS);
      expect(late.message).toMatchObject({ stopped: 'step_limit', parts: [] });
      expect(turns).not.toHaveBeenCalled();
      expect(await messagesOf(late.conversationId)).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });

  it('leaves six seconds of the hosted function for the last tool call and the write', () => {
    expect(CONVERSE_TIME_MS).toBe((VC_CONFIG.maxDuration - 6) * 1000);
  });

  it('refuses without ai.chat (feature_off)', () => {
    expect(offAnswer.status).toBe(422);
    expect(issueOf(offAnswer.data)).toBe('feature_off');
    for (const off of [offList, offRemove, offGet]) {
      expect(off.status).toBe(422);
      expect(issueOf(off.data)).toBe('feature_off');
    }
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

  it('refuses the list and the removal and changes nothing', async () => {
    const mine = await ok(ws.members.admin, { conversationId: null, text: 'Count for case 7' });
    const before = await countRows();
    const audits = () =>
      asTenant<{ n: number }>(
        `select count(*)::int as n from tenant.audit_log where tenant_id = $1 and action like 'ai.%'`,
        [ws.tenantId],
      );
    const auditsBefore = await audits();
    const support = await supportSession(app, ws.members.admin.userId, ws);
    const asSupport = app.as(support, ws.host);
    const bySupport = [
      await answer<Refusal>(asSupport.call('ai.conversationList', {})),
      await answer<Refusal>(asSupport.call('ai.conversationRemove', { id: mine.conversationId })),
    ];
    for (const res of bySupport) {
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(issueOf(res.data)).toBe('support_session');
    }
    const preview = (path: string, json: unknown, value: string) =>
      app.fetch(
        new Request(`https://${ws.host}/api/rpc/ai/${path}`, {
          method: 'POST',
          headers: {
            origin: `https://${ws.host}`,
            cookie: ws.members.admin.session.cookie,
            'content-type': 'application/json',
            [PREVIEW_HEADER]: value,
          },
          body: JSON.stringify({ json }),
        }),
      );
    for (const value of ['1', 'live']) {
      for (const [path, json] of [
        ['conversationList', {}],
        ['conversationRemove', { id: mine.conversationId }],
      ] as const) {
        const res = await preview(path, json, value);
        const body = (await res.json()) as { json: Refusal };
        expect(res.status, JSON.stringify(body)).toBe(422);
        expect(issueOf(body.json)).toBe('preview');
      }
    }
    expect(await countRows()).toEqual(before);
    expect(await audits()).toEqual(auditsBefore);
    expect(await conversationRow(mine.conversationId)).toBeDefined();
  });
});

describe('T13D case 7 (conversationGet): a support session and a preview request', () => {
  it('are refused before anything is read or closed', async () => {
    const mine = await ok(ws.members.admin, { conversationId: null, text: 'Count for case 7 get' });
    // A digest that no request has: a read that was not refused would close the conversation.
    await setConversation(mine.conversationId, `access_digest = repeat('0', 64)`);
    const closedAt = async () => {
      const [row] = await asTenant<{ closed_at: Date | null }>(
        'select closed_at from tenant.ai_conversations where tenant_id = $1 and id = $2',
        [ws.tenantId, mine.conversationId],
      );
      return row?.closed_at;
    };
    const support = await supportSession(app, ws.members.admin.userId, ws);
    const asSupport = await answer<Refusal>(
      app.as(support, ws.host).call('ai.conversationGet', { id: mine.conversationId }),
    );
    expect(asSupport.status, JSON.stringify(asSupport.data)).toBe(422);
    expect(issueOf(asSupport.data)).toBe('support_session');
    for (const value of ['1', 'live']) {
      const res = await app.fetch(
        new Request(`https://${ws.host}/api/rpc/ai/conversationGet`, {
          method: 'POST',
          headers: {
            origin: `https://${ws.host}`,
            cookie: ws.members.admin.session.cookie,
            'content-type': 'application/json',
            [PREVIEW_HEADER]: value,
          },
          body: JSON.stringify({ json: { id: mine.conversationId } }),
        }),
      );
      const body = (await res.json()) as { json: Refusal };
      expect(res.status, JSON.stringify(body)).toBe(422);
      expect(issueOf(body.json)).toBe('preview');
    }
    expect(await closedAt()).toBeNull();
    // The control: the owner's own read finds the digest different and closes it.
    expect((await got(ws.members.admin, mine.conversationId)).closed).toBe(true);
    expect(await closedAt()).not.toBeNull();
  });
});

describe('T13D case 1: another user of the same tenant', () => {
  it('cannot converse in, read, remove or list a conversation that is not theirs', async () => {
    const mine = await ok(ws.members.admin, { conversationId: null, text: 'Count for case 1' });
    const before = await countRows();
    turns.mockClear();
    const talk = await converse(ws.members.sales, {
      conversationId: mine.conversationId,
      text: 'Count',
    });
    expect(talk.status).toBe(404);
    const removed = await remove(ws.members.sales, mine.conversationId);
    expect(removed.status).toBe(404);
    const read = await get(ws.members.sales, mine.conversationId);
    expect(read.status).toBe(404);
    expect(JSON.stringify(read.data)).not.toContain('case 1');
    expect((await get(ws.members.admin, newId())).status).toBe(404);
    expect(turns).not.toHaveBeenCalled();
    const theirs = await listAll(ws.members.sales, 50);
    expect(theirs.items.map((i) => i.id)).not.toContain(mine.conversationId);
    expect(await countRows()).toEqual(before);
    // The owner still has it, lists it and reads it; the other user's reads closed nothing.
    const own = await listAll(ws.members.admin, 50);
    expect(own.items.map((i) => i.id)).toContain(mine.conversationId);
    expect((await got(ws.members.admin, mine.conversationId)).closed).toBe(false);
    expect((await messagesOf(mine.conversationId)).length).toBe(2);
  });
});

describe('ai.conversationList', () => {
  it('lists the caller own conversations newest first, closed as stored', async () => {
    const older = await ok(ws.members.limited, { conversationId: null, text: 'Older question' });
    const newer = await ok(ws.members.limited, { conversationId: null, text: 'Newer question' });
    const closed = await ok(ws.members.limited, { conversationId: null, text: 'Closed question' });
    await setConversation(older.conversationId, `updated_at = now() - interval '3 hours'`);
    await setConversation(closed.conversationId, `updated_at = now() - interval '1 hour'`);
    await setConversation(
      closed.conversationId,
      `closed_at = now(), closed_reason = 'access_changed'`,
    );
    const res = await list(ws.members.limited);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const mineOnly = res.data.items.filter((i) =>
      [older, newer, closed].some((c) => c.conversationId === i.id),
    );
    expect(mineOnly.map((i) => [i.id, i.title, i.closed])).toEqual([
      [newer.conversationId, 'Newer question', false],
      [closed.conversationId, 'Closed question', true],
      [older.conversationId, 'Older question', false],
    ]);
    for (const item of res.data.items) {
      expect(item.updatedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    }
    const times = res.data.items.map((i) => i.updatedAt);
    expect(times).toEqual([...times].sort().reverse());
    // Nobody else's conversation is in it.
    const others = await listAll(ws.members.sales, 50);
    expect(others.items.some((i) => mineOnly.some((m) => m.id === i.id))).toBe(false);
    expect(res.data.nextCursor).toBeNull();
  });

  it('pages across three pages with equal updated_at, by id', async () => {
    const made = [];
    for (const text of ['Paged one', 'Paged two', 'Paged three']) {
      made.push(await ok(ws.mover, { conversationId: null, text }));
    }
    const stamp = `'2030-01-02T03:04:05.123456Z'`;
    for (const c of made) await setConversation(c.conversationId, `updated_at = ${stamp}`);
    // A fourth, newer by one microsecond, and a fifth older by one.
    const newest = await ok(ws.mover, { conversationId: null, text: 'Paged newest' });
    await setConversation(newest.conversationId, `updated_at = '2030-01-02T03:04:05.123457Z'`);
    const oldest = await ok(ws.mover, { conversationId: null, text: 'Paged oldest' });
    await setConversation(oldest.conversationId, `updated_at = '2030-01-02T03:04:05.123455Z'`);

    const ids = made
      .map((c) => c.conversationId)
      .sort()
      .reverse();
    const expected = [newest.conversationId, ...ids, oldest.conversationId];
    const one = await listAll(ws.mover, 1);
    expect(one.items.map((i) => i.id).slice(0, 5)).toEqual(expected);
    // Pages of two: no row twice, none missed.
    const two = await listAll(ws.mover, 2);
    expect(two.items.map((i) => i.id)).toEqual(one.items.map((i) => i.id));
    expect(new Set(two.items.map((i) => i.id)).size).toBe(two.items.length);
    // The three of equal time are cut across three pages of one.
    const first = await list(ws.mover, { limit: 2 });
    expect(first.data.items.map((i) => i.id)).toEqual([newest.conversationId, ids[0]]);
    const cursor = first.data.nextCursor;
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    const second = await list(ws.mover, { limit: 2, cursor: cursor ?? '' });
    expect(second.data.items.map((i) => i.id)).toEqual([ids[1], ids[2]]);
    const third = await list(ws.mover, { limit: 2, cursor: second.data.nextCursor ?? '' });
    expect(third.data.items.map((i) => i.id)[0]).toBe(oldest.conversationId);
    expect(third.data.nextCursor).toBeNull();
  });

  it('gives 20 by default and accepts a limit of 1 to 50 only', async () => {
    // 21 stored conversations of a member with none: the default page holds exactly 20.
    const seeded = Array.from({ length: 21 }, () => newId());
    await asTenant(
      `insert into tenant.ai_conversations (tenant_id, id, user_id, title, access_digest, expires_at)
       select $1::uuid, s.id, $2::uuid, 'Seeded ' || s.n, repeat('0', 64), now() + interval '7 days'
         from unnest($3::uuid[]) with ordinality as s(id, n)`,
      [ws.tenantId, ws.members.viewer.userId, seeded],
    );
    const res = await list(ws.members.viewer);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.items.length).toBe(20);
    expect(res.data.nextCursor).not.toBeNull();
    const rest = await list(ws.members.viewer, { cursor: res.data.nextCursor ?? '' });
    expect(rest.data.items.length).toBe(1);
    expect(rest.data.nextCursor).toBeNull();
    expect(new Set([...res.data.items, ...rest.data.items].map((i) => i.id))).toEqual(
      new Set(seeded),
    );
    expect((await list(ws.members.viewer, { limit: 50 })).data.items.length).toBe(21);
    for (const limit of [1, 50]) {
      const ok = await list(ws.members.admin, { limit });
      expect(ok.status, JSON.stringify(ok.data)).toBe(200);
      expect(ok.data.items.length).toBeLessThanOrEqual(limit);
    }
    expect((await list(ws.members.admin, { limit: 1 })).data.items.length).toBe(1);
    for (const limit of [0, 51, -1, 1.5]) {
      const bad = await list(ws.members.admin, { limit });
      expect(bad.status, `limit ${limit}`).toBeGreaterThanOrEqual(400);
      expect(bad.status, `limit ${limit}`).toBeLessThan(500);
    }
  });

  it('refuses a cursor that was not given as VALIDATION invalid_cursor', async () => {
    const shaped = Buffer.from(JSON.stringify(['yesterday', 'x']), 'utf8').toString('base64url');
    const sql = Buffer.from(JSON.stringify(["2030-01-01T00:00:00.000000Z'; --", newId()])).toString(
      'base64url',
    );
    for (const cursor of ['not a cursor!', 'AAAA', shaped, sql]) {
      const res = await list(ws.members.admin, { cursor });
      expect(res.status, cursor).toBe(422);
      expect(res.data.data?.issues?.[0]).toEqual({ path: 'cursor', code: 'invalid_cursor' });
    }
  });
});

describe('ai.conversationRemove', () => {
  it('removes the conversation with its messages and writes an audit row without text', async () => {
    const first = await ok(ws.members.admin, { conversationId: null, text: 'Secret remove text' });
    await ok(ws.members.admin, { conversationId: first.conversationId, text: 'Second one' });
    const other = await ok(ws.members.admin, { conversationId: null, text: 'Stays' });
    expect((await messagesOf(first.conversationId)).length).toBe(4);
    const res = await remove(ws.members.admin, first.conversationId);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ ok: true });
    expect(await conversationRow(first.conversationId)).toBeUndefined();
    expect(await messagesOf(first.conversationId)).toEqual([]);
    const audit = await asTenant<{ action: string; detail: Record<string, unknown> }>(
      'select action, detail from tenant.audit_log where tenant_id = $1 and object_id = $2 order by at, id',
      [ws.tenantId, first.conversationId],
    );
    expect(audit.map((a) => a.action)).toEqual([
      'ai.conversation_create',
      'ai.message_add',
      'ai.conversation_remove',
    ]);
    expect(audit[2]?.detail).toEqual({ id: first.conversationId, messages: 4 });
    expect(JSON.stringify(audit[2])).not.toContain('Secret');
    // Gone from the list; the other conversation is untouched.
    const listed = (await listAll(ws.members.admin, 50)).items.map((i) => i.id);
    expect(listed).not.toContain(first.conversationId);
    expect(listed).toContain(other.conversationId);
    expect((await messagesOf(other.conversationId)).length).toBe(2);
    // Removing it again, or an unknown id, is NOT_FOUND.
    expect((await remove(ws.members.admin, first.conversationId)).status).toBe(404);
    expect((await remove(ws.members.admin, newId())).status).toBe(404);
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

describe('the month quota', () => {
  // T06C (`QUOTA_SITES`): `ai.converse` spends the tokens `ai.ask` does, so it stands under the same quota.
  it('answers 402 once the AI tokens of the month reached it, before the model, and stores nothing', async () => {
    const day = new Date().toISOString().slice(0, 10);
    /** A fresh usage cache in which the workspace used `tokens` AI tokens this month. */
    const tokensUsed = (tokens: number) =>
      setQuotaUsage(
        quotaUsageCache({
          read: async (id) =>
            id === ws.tenantId
              ? [{ metric: 'ai_tokens', latest: tokens, latestDay: day, monthSum: tokens }]
              : [],
        }),
      );
    await grant(
      ws.tenantId,
      { 'ai.chat': true, 'ai.history': true },
      { 'ai.tokens_month': 500, 'limits.enforce': 1 },
    );
    const was = tokensUsed(500);
    try {
      // A fresh app: the tenant state is cached per app.
      const metered = testApp();
      const before = await countRows();
      const question = { conversationId: null, text: 'Count for the quota' };
      const refused = await converse(ws.members.admin, question, metered);
      expect(refused.status, JSON.stringify(refused.data)).toBe(402);
      expect(refused.data.code).toBe('QUOTA_EXCEEDED');
      expect(refused.data.data).toEqual({ key: 'ai.tokens_month', used: 500, limit: 500 });
      expect(turns).not.toHaveBeenCalled();
      expect(await countRows()).toEqual(before);

      tokensUsed(499);
      const below = await converse(ws.members.admin, question, metered);
      expect(below.status, JSON.stringify(below.data)).toBe(200);
      expect(turns).toHaveBeenCalled();
    } finally {
      setQuotaUsage(was);
      await grant(ws.tenantId, { 'ai.chat': true, 'ai.history': true }, { 'limits.enforce': 0 });
    }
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

const seedActor = { userId: null, staffId: null, requestId: 't13ds04' };
/** The mover holds exactly `roleIds` from the next request on (the role cache keeps nothing). */
const hold = (...roleIds: string[]) => setUserRoles(ws.db, seedActor, ws.mover.userId, roleIds);
/** Publishes a new body of a tenant role. */
async function publishRole(id: string, body: unknown): Promise<void> {
  const draft = await getDraft(ws.db);
  const view = await applyDraftOps(ws.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: [{ op: 'update', id, body: body as ObjectBody }],
  });
  const versions = await listVersions(ws.db);
  await publish(ws.db, seedActor, {
    baseVersion: Math.max(...versions.map((v) => v.version)),
    expectedRev: view.rev,
  });
}
/** The audit actions written for a conversation, oldest first, with their details. */
const auditOf = (conversationId: string) =>
  asTenant<{ action: string; detail: Record<string, unknown> }>(
    'select action, detail from tenant.audit_log where tenant_id = $1 and object_id = $2 order by at, id',
    [ws.tenantId, conversationId],
  );

describe('ai.conversationGet', () => {
  it('returns the caller own conversation: questions as stored, answers with their parts', async () => {
    setMockFixtures([
      { match: 'get me one', steps: [{ text: 'The first answer.' }] },
      { match: 'get me two', steps: [{ text: 'The second answer.' }] },
    ]);
    const first = await ok(ws.members.admin, { conversationId: null, text: 'Get me one' });
    await ok(ws.members.admin, { conversationId: first.conversationId, text: 'Get me two' });
    const res = await got(ws.members.admin, first.conversationId);
    expect(res).toMatchObject({
      id: first.conversationId,
      title: 'Get me one',
      closed: false,
      closedReason: null,
    });
    expect(res.messages.map((m) => [m.seq, m.role, m.parts, m.stopped, m.withheld])).toEqual([
      [1, 'user', [{ kind: 'text', text: 'Get me one' }], null, false],
      [2, 'assistant', [{ kind: 'text', text: 'The first answer.' }], 'done', false],
      [3, 'user', [{ kind: 'text', text: 'Get me two' }], null, false],
      [4, 'assistant', [{ kind: 'text', text: 'The second answer.' }], 'done', false],
    ]);
    for (const m of res.messages) {
      expect(m.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    }
    // A read writes nothing while the access is unchanged.
    expect((await auditOf(first.conversationId)).map((a) => a.action)).toEqual([
      'ai.conversation_create',
      'ai.message_add',
    ]);
  });

  it('withholds an answer whose grounds overflowed or name a type the reader cannot read', async () => {
    setMockFixtures([{ match: 'withhold me', steps: [{ text: 'An answer to withhold.' }] }]);
    const [dealId = ''] = dealIds;
    const one = await ok(ws.members.limited, { conversationId: null, text: 'Withhold me' });
    const two = await ok(ws.members.limited, { conversationId: null, text: 'Withhold me' });
    const three = await ok(ws.members.limited, { conversationId: null, text: 'Withhold me' });
    const setAnswer = (id: string, set: string, params: unknown[] = []) =>
      asTenant(
        `update tenant.ai_messages set ${set}
          where tenant_id = $1 and conversation_id = $2 and role = 'assistant'`,
        [ws.tenantId, id, ...params],
      );
    // More than 200 ids were read: always withheld, even when the ids kept are readable.
    await setAnswer(one.conversationId, `grounds = $3::jsonb, grounds_overflow = true`, [
      JSON.stringify({ [DEAL]: [dealId] }),
    ]);
    // Companies are not readable for the limited role; a type the schema does not know is not either.
    await setAnswer(two.conversationId, `grounds = $3::jsonb`, [
      JSON.stringify({ [DEAL]: [dealId], [COMPANY]: [newId()] }),
    ]);
    await setAnswer(three.conversationId, `grounds = $3::jsonb`, [
      JSON.stringify({ [newId()]: [newId()] }),
    ]);
    for (const c of [one, two, three]) {
      const res = await got(ws.members.limited, c.conversationId);
      expect(res.closed).toBe(false);
      expect(res.messages.map((m) => [m.role, m.withheld, m.parts.length])).toEqual([
        ['user', false, 1],
        ['assistant', true, 0],
      ]);
      expect(JSON.stringify(res)).not.toContain('An answer to withhold');
    }
    // The same grounds, readable and not overflowed: shown.
    await setAnswer(one.conversationId, `grounds_overflow = false`);
    const shown = await got(ws.members.limited, one.conversationId);
    expect(shown.messages[1]?.withheld).toBe(false);
    expect(shown.messages[1]?.parts).toEqual([{ kind: 'text', text: 'An answer to withhold.' }]);
  });
});

describe('T13D case 2: a change of the user access closes the conversation', () => {
  /** Asks a first question as the mover and checks the conversation is open and shown. */
  const start = async (text: string) => {
    setMockFixtures([{ match: 'case two', steps: [{ text: 'Case two answer.' }] }]);
    const messageId = newId();
    const res = await ok(ws.mover, { conversationId: null, messageId, text });
    const read = await got(ws.mover, res.conversationId);
    expect(read.closed).toBe(false);
    expect(read.messages.length).toBe(2);
    return { conversationId: res.conversationId, messageId };
  };
  /** The next `Get` is closed with no messages; `converse` is refused before the model. */
  const expectClosed = async (c: { conversationId: string; messageId: string }) => {
    const read = await got(ws.mover, c.conversationId);
    expect(read).toEqual({
      id: c.conversationId,
      title: read.title,
      closed: true,
      closedReason: 'access_changed',
      messages: [],
    });
    expect(JSON.stringify(read)).not.toContain('Case two answer');
    turns.mockClear();
    usage.length = 0;
    const next = await converse(ws.mover, { conversationId: c.conversationId, text: 'case two' });
    expect(next.status).toBe(422);
    expect(issueOf(next.data)).toBe('conversation_closed');
    // A retry of the first question is not answered from what is stored either.
    const retry = await converse(ws.mover, {
      conversationId: null,
      messageId: c.messageId,
      text: 'case two',
    });
    expect(retry.status).toBe(422);
    expect(issueOf(retry.data)).toBe('conversation_closed');
    expect(turns).not.toHaveBeenCalled();
    expect(usage.filter((u) => u.metric === 'ai_requests')).toEqual([]);
    // Closed once, through `commitChange`, without text in the audit or the event.
    const audit = await auditOf(c.conversationId);
    expect(audit.map((a) => a.action)).toEqual(['ai.conversation_create', 'ai.conversation_close']);
    expect(audit[1]?.detail).toEqual({ id: c.conversationId, reason: 'access_changed' });
    const events = await asTenant<{ topic: string; payload: unknown }>(
      `select topic, payload from tenant.outbox
        where tenant_id = $1 and payload->>'conversationId' = $2 and topic = 'ai.conversation_closed'`,
      [ws.tenantId, c.conversationId],
    );
    expect(events.map((e) => e.payload)).toEqual([
      { conversationId: c.conversationId, userId: ws.mover.userId, reason: 'access_changed' },
    ]);
    expect(JSON.stringify([audit, events])).not.toContain('Case two');
    const [row] = await asTenant<{ closed_at: Date | null; closed_reason: string | null }>(
      'select closed_at, closed_reason from tenant.ai_conversations where tenant_id = $1 and id = $2',
      [ws.tenantId, c.conversationId],
    );
    expect(row?.closed_at).not.toBeNull();
    expect(row?.closed_reason).toBe('access_changed');
    const listed = (await listAll(ws.mover, 50)).items.find((i) => i.id === c.conversationId);
    expect(listed?.closed).toBe(true);
  };

  it('T13D case 2: a role removed from the user closes it, for good', async () => {
    await hold(FIELD_ROLE, ROLE_IDS.viewer);
    const c = await start('Case two, a role removed');
    await hold(FIELD_ROLE);
    await expectClosed(c);
    // The role given back does not reopen it.
    await hold(FIELD_ROLE, ROLE_IDS.viewer);
    const again = await got(ws.mover, c.conversationId);
    expect([again.closed, again.messages]).toEqual([true, []]);
    expect((await auditOf(c.conversationId)).length).toBe(2);
  });

  it('T13D case 2: a field newly hidden from the user role closes it', async () => {
    await hold(FIELD_ROLE);
    const c = await start('Case two, a field hidden');
    await publishRole(FIELD_ROLE, fieldBody(true));
    await expectClosed(c);
  });

  it('T13D case 2: a row condition narrowed closes it, at the next question first', async () => {
    await hold(CONDITION_ROLE);
    const c = await start('Case two, a condition narrowed');
    await publishRole(CONDITION_ROLE, conditionBody(true));
    // This time the next question meets the change first: refused before the model, and closed.
    turns.mockClear();
    const next = await converse(ws.mover, { conversationId: c.conversationId, text: 'case two' });
    expect(next.status).toBe(422);
    expect(issueOf(next.data)).toBe('conversation_closed');
    expect(turns).not.toHaveBeenCalled();
    expect((await auditOf(c.conversationId)).map((a) => a.action)).toContain(
      'ai.conversation_close',
    );
    await expectClosed(c);
  });
});

describe('T13D case 3: a record of the grounds moved out of reach, no change of rules', () => {
  it('T13D case 3: withholds that answer only, and never sends its text to the model', async () => {
    // Two deals of the mover, who reads only their own deals.
    const own: string[] = [];
    for (const name of ['Case three deal A', 'Case three deal B']) {
      const res = await answer<{ id: string }>(
        app.as(ws.members.admin.session, ws.host).call('records.create', {
          typeId: DEAL,
          values: { [NAME]: name, [STAGE]: 'lead' },
        }),
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      own.push(res.data.id);
    }
    // The record table of the tenant's own storage layout (design part-02 2.15).
    const { records } = await recordTablesOf(ws.db);
    const setOwner = (id: string, userId: string) =>
      asTenant(`update ${records} set owner_id = $3 where tenant_id = $1 and id = $2`, [
        ws.tenantId,
        id,
        userId,
      ]);
    for (const id of own) await setOwner(id, ws.mover.userId);
    await hold(OWN_DEALS_ROLE);
    setMockFixtures([
      { match: 'hello for case three', steps: [{ text: 'Hello there.' }] },
      {
        match: 'list my deals for case three',
        steps: [
          { toolCalls: [{ name: 'list_records', input: { typeId: DEAL } }] },
          { text: 'Your deals are Case three deal A and B.' },
        ],
      },
      { match: 'case three again', steps: [{ text: 'Asked again.' }] },
    ]);
    const first = await ok(ws.mover, { conversationId: null, text: 'Hello for case three' });
    const listedId = newId();
    const listed = await ok(ws.mover, {
      conversationId: first.conversationId,
      messageId: listedId,
      text: 'List my deals for case three',
    });
    expect(listed.message.parts).toEqual([
      { kind: 'text', text: 'Your deals are Case three deal A and B.' },
    ]);
    const stored = (await messagesOf(first.conversationId)).find((m) => m.seq === 4);
    expect(stored?.grounds?.[DEAL]?.sort()).toEqual([...own].sort());
    // Shown while both deals are the mover's.
    const before = await got(ws.mover, first.conversationId);
    expect(before.messages.map((m) => m.withheld)).toEqual([false, false, false, false]);

    // Deal A moves to another owner; the rules stay as they are.
    await setOwner(own[0] ?? '', ws.members.admin.userId);
    const after = await got(ws.mover, first.conversationId);
    expect(after.closed).toBe(false);
    expect(after.messages.map((m) => [m.seq, m.role, m.withheld, m.parts.length])).toEqual([
      [1, 'user', false, 1],
      [2, 'assistant', false, 1],
      [3, 'user', false, 1],
      [4, 'assistant', true, 0],
    ]);
    expect(after.messages[3]?.stopped).toBe('done');
    expect(JSON.stringify(after)).not.toContain('Your deals are');
    // A retry of that question gets the stored answer without its parts.
    const retried = await ok(ws.mover, {
      conversationId: first.conversationId,
      messageId: listedId,
      text: 'List my deals for case three',
    });
    expect(retried.message.parts).toEqual([]);

    // The next question: the model gets what `Get` shows, without the withheld answer or its question.
    turns.mockClear();
    spy.inputs.length = 0;
    const next = await ok(ws.mover, {
      conversationId: first.conversationId,
      text: 'Case three again',
    });
    expect(next.message.parts).toEqual([{ kind: 'text', text: 'Asked again.' }]);
    expect(inputs()[0]?.messages).toEqual([
      { role: 'user', content: 'Hello for case three' },
      { role: 'assistant', content: 'Hello there.' },
      { role: 'user', content: 'Case three again' },
    ]);
    expect(JSON.stringify(inputs().map((i) => i.messages))).not.toContain('Your deals are');
    // Its answer carries no grounds of the withheld one, so it is shown.
    const newest = (await messagesOf(first.conversationId)).find((m) => m.seq === next.message.seq);
    expect(newest?.grounds).toEqual({});
    const last = await got(ws.mover, first.conversationId);
    expect(last.messages.map((m) => m.withheld)).toEqual([false, false, false, true, false, false]);
    // Nothing was closed: the access did not change.
    expect((await auditOf(first.conversationId)).map((a) => a.action)).not.toContain(
      'ai.conversation_close',
    );
  });

  // T13DS05 review, finding 1 (permissions.md §5.5): totals name no ids, yet a group key can be a
  // record's name, and a total filtered down to one record is that record's value.
  it('T13D case 3 (through totals): withholds an answer made from totals of a record out of reach', async () => {
    const amount = 7_310_455;
    const own: string[] = [];
    for (const name of ['Totals deal A', 'Totals deal B']) {
      const res = await answer<{ id: string }>(
        app.as(ws.members.admin.session, ws.host).call('records.create', {
          typeId: DEAL,
          values: { [NAME]: name, [STAGE]: 'lead', [AMOUNT]: { amount, currency: 'EUR' } },
        }),
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      own.push(res.data.id);
    }
    const [dealA = '', dealB = ''] = own;
    const { records } = await recordTablesOf(ws.db);
    const setOwner = (id: string, userId: string) =>
      asTenant(`update ${records} set owner_id = $3 where tenant_id = $1 and id = $2`, [
        ws.tenantId,
        id,
        userId,
      ]);
    for (const id of own) await setOwner(id, ws.mover.userId);
    await hold(OWN_DEALS_ROLE);
    const named = (name: string) => ({
      v: 1,
      root: { op: 'eq', left: { field: NAME }, right: { value: name } },
    });
    const totals = (input: Record<string, unknown>) => ({
      toolCalls: [{ name: 'totals', input: { typeId: DEAL, ...input } }],
    });
    const count = [{ fn: 'count' }];
    setMockFixtures([
      {
        match: 'names by totals',
        steps: [
          totals({ measures: count, groupBy: { field: NAME } }),
          { text: 'By name: {{last}}' },
        ],
      },
      {
        match: 'the sum of deal a',
        steps: [
          totals({ measures: [{ fn: 'sum', field: AMOUNT }], filter: named('Totals deal A') }),
          { text: 'Its sum: {{last}}' },
        ],
      },
      {
        match: 'the count of deal b',
        steps: [totals({ measures: count, filter: named('Totals deal B') }), { text: 'One.' }],
      },
    ]);
    const ask = async (text: string) =>
      (await ok(ws.mover, { conversationId: null, text })).conversationId;
    const byName = await ask('Names by totals');
    const sumOfA = await ask('The sum of deal A');
    const countOfB = await ask('The count of deal B');

    const answerIn = async (id: string) => (await got(ws.mover, id)).messages[1];
    // The answers do carry the record's name and value, and are shown while it is in reach.
    expect(JSON.stringify(await answerIn(byName))).toContain('Totals deal A');
    expect(JSON.stringify(await answerIn(sumOfA))).toContain(String(amount));
    const groundsOf = async (id: string) => (await messagesOf(id))[1]?.grounds;
    expect((await groundsOf(byName))?.[DEAL]).toEqual(expect.arrayContaining(own));
    expect(await groundsOf(sumOfA)).toEqual({ [DEAL]: [dealA] });
    expect(await groundsOf(countOfB)).toEqual({ [DEAL]: [dealB] });

    // Deal A moves to another owner; no rule changes, so no conversation closes.
    await setOwner(dealA, ws.members.admin.userId);
    for (const id of [byName, sumOfA]) {
      expect(await answerIn(id)).toMatchObject({ withheld: true, parts: [] });
    }
    expect(await answerIn(countOfB)).toMatchObject({
      withheld: false,
      parts: [{ kind: 'text', text: 'One.' }],
    });
    expect((await got(ws.mover, byName)).closed).toBe(false);
  });
});

describe('ai.conversationGet in the read-only stage', () => {
  it('answers, and closes a conversation whose access changed', async () => {
    const mine = await ok(ws.members.admin, { conversationId: null, text: 'Count read only' });
    await setConversation(mine.conversationId, `access_digest = repeat('0', 64)`);
    const setStage = (since: Date | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, $2, now())
           on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
          [ws.tenantId, since],
        ),
      );
    await setStage(new Date(Date.now() - 15 * 86_400_000));
    try {
      expect((await platformApi().billing_stage(ws.tenantId)).stage).toBe('restricted');
      // A fresh app: the tenant state is cached per app.
      const res = await get(ws.members.admin, mine.conversationId, testApp());
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect([res.data.closed, res.data.messages]).toEqual([true, []]);
      expect((await auditOf(mine.conversationId)).map((a) => a.action)).toContain(
        'ai.conversation_close',
      );
    } finally {
      await setStage(null);
    }
  });
});
