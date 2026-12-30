// The reads that also write, while the workspace's database takes no write (`read_only`; TS6DS10c, design
// part 30, 2.4): each answers `TENANT_MOVING` before anything is done outside, counted or handed out, or
// it answers right. No move runs here: every case sets the hosting state of a workspace of this file.
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setMockFixtures } from '../../src/adapters/model.ts';
import { rowsCache, setSourceRows } from '../../src/datasources/index.ts';
import { assertTenantWritable } from '../../src/hosting/writable.ts';
import { hostingRefusal } from '../../src/middleware/hosting.ts';
import { testApp } from '../../src/testing.ts';
import { grant } from '../ai/support.ts';
import { type OutsideServer, startServer } from '../datasources/support.ts';
import { FEATURES_ON, sourceObject, sourceWorkspace } from '../datasources/workspace.ts';
import { DEAL, type Member, type Workspace } from '../procedures/support.ts';
import { rows, sql } from '../sso/support.ts';

/** Every turn of the model; `during` runs before a turn is answered. */
const model = vi.hoisted(() => ({
  turns: 0,
  during: null as null | (() => Promise<void>),
}));
vi.mock('../../src/adapters/model.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/model.ts')>();
  const askModel: typeof real.askModel = async (input) => {
    model.turns += 1;
    await model.during?.();
    return real.askModel(input);
  };
  return { ...real, askModel };
});

const KEPT = newId();
const UNKEPT = newId();
let out: OutsideServer;
let w: Awaited<ReturnType<typeof sourceWorkspace>>;
let ws: Workspace;
let admin: Member;
const usage: UsageItem[] = [];
const counted = (metric: string) =>
  usage.filter((i) => i.metric === metric).reduce((sum, i) => sum + i.value, 0);
const app = testApp({ usage: async (batch) => void usage.push(...batch) });
const wasCache = setSourceRows(rowsCache());

const setState = (state: string | null) =>
  withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2::text, null)', [ws.tenantId, state]),
  );

beforeAll(async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  out = await startServer();
  w = await sourceWorkspace([sourceObject(KEPT), sourceObject(UNKEPT, { cacheSeconds: 0 })]);
  ws = w.ws;
  admin = ws.members.admin;
  await w.connect();
  await grant(ws.tenantId, {
    ...FEATURES_ON,
    'audit.log': true,
    'records.csv': true,
    'ai.chat': true,
    'ai.history': true,
    'ai.actions': true,
  });
}, 120_000);
beforeEach(() => {
  usage.length = 0;
  out.requests.length = 0;
  out.json({ items: [{ number: 'A-1' }] });
  model.turns = 0;
  model.during = null;
  setMockFixtures([]);
});
afterEach(async () => {
  await setState(null);
});
afterAll(async () => {
  setSourceRows(wasCache);
  setMockFixtures([]);
  vi.unstubAllEnvs();
  await out?.close();
});

/** A request of the admin: a procedure's call with an input, otherwise a GET. */
const send = (path: string, input?: unknown) =>
  app.fetch(
    new Request(`https://${ws.host}/api/${path}`, {
      ...(input === undefined ? {} : { method: 'POST', body: JSON.stringify({ json: input }) }),
      headers: {
        origin: `https://${ws.host}`,
        cookie: admin.session.cookie,
        'content-type': 'application/json',
      },
    }),
  );
async function call<T>(procedure: string, input: unknown): Promise<T> {
  const res = await send(`rpc/${procedure.replace('.', '/')}`, input);
  const text = await res.text();
  expect(res.status, text).toBe(200);
  return (JSON.parse(text) as { json: T }).json;
}
async function moving(res: Response): Promise<void> {
  const text = await res.text();
  expect(res.status, text).toBe(503);
  expect(res.headers.get('retry-after')).toBe('30');
  expect(res.headers.get('content-disposition')).toBeNull();
  // The refusal alone, nothing of a file or an answer beside it.
  expect((JSON.parse(text) as { json: unknown }).json).toEqual({
    defined: true,
    code: 'TENANT_MOVING',
    status: 503,
    message: expect.any(String),
    data: { retryAfterSeconds: 30 },
  });
}

/** What the workspace's own database holds of all these reads might write. */
async function kept() {
  const [row] = await rows(
    ws,
    `select (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit,
            (select count(*)::int from tenant.audit_log_v2 where tenant_id = $1::uuid) as audit_v2,
            (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as outbox,
            (select count(*)::int from tenant.outbox_v2 where tenant_id = $1::uuid) as outbox_v2,
            (select count(*)::int from tenant.connector_calls where tenant_id = $1::uuid) as calls,
            (select count(*)::int from tenant.ai_conversations where tenant_id = $1::uuid) as talks,
            (select count(*)::int from tenant.ai_messages where tenant_id = $1::uuid) as messages,
            (select count(*)::int from tenant.ai_proposals where tenant_id = $1::uuid) as proposals`,
  );
  return row;
}
/** The questions counted today for the workspace. */
async function countedToday(): Promise<number> {
  const found = await sql<{ value: string }>(
    `select value::text from auth.verification where identifier like $1`,
    [`rate-limit:ai-requests:${ws.tenantId}:%`],
  );
  return Number(found[0]?.value ?? 0);
}

describe('assertTenantWritable', () => {
  it('leaves nothing behind where writes are taken, and throws the refusal where not', async () => {
    const actor = { userId: null, staffId: null, requestId: 'writable-test' };
    const ask = () => assertTenantWritable(ws.db, actor);
    const before = await kept();
    await ask();
    expect(await kept()).toEqual(before);
    for (const state of ['read_only', 'incoming', 'restored']) {
      await setState(state);
      expect(hostingRefusal(await ask().catch((e: unknown) => e)), state).not.toBeNull();
    }
    await setState('active');
    await ask();
    expect(await kept()).toEqual(before);
  });
});

describe('an export that cannot be recorded is not given', () => {
  const AUDIT = 'audit/export?from=2026-01-01&to=2026-12-31';
  it.each([
    [
      'records.exportCsv',
      () => send('rpc/records/exportCsv', { typeId: DEAL }),
      'records.exported',
    ],
    ['the export of the audit log, CSV', () => send(AUDIT), 'audit.export'],
    ['the export of the audit log, JSON', () => send(`${AUDIT}&format=jsonl`), 'audit.export'],
  ])('%s', async (_name, ask, action) => {
    const before = await kept();
    await setState('read_only');
    await moving(await ask());
    expect(await kept()).toEqual(before);
    await setState('active');
    expect((await ask()).status).toBe(200);
    const [last] = await rows<{ n: number }>(
      ws,
      `select (select count(*) from tenant.audit_log where tenant_id = $1::uuid and action = $2)::int
            + (select count(*) from tenant.audit_log_v2 where tenant_id = $1::uuid and action = $2)::int
              as n`,
      [action],
    );
    expect(last?.n).toBeGreaterThan(0);
  });
});

describe('dataSources.rows', () => {
  it('gives the rows in memory; otherwise nothing is asked outside and nothing counted', async () => {
    interface Rows {
      rows: unknown[][];
      cached: boolean;
    }
    const read = (dataSourceId: string) => call<Rows>('dataSources.rows', { dataSourceId });
    expect(await read(KEPT)).toMatchObject({ rows: [['A-1']], cached: false });
    expect(out.requests).toHaveLength(1);
    usage.length = 0;
    const before = await kept();

    await setState('read_only');
    expect(await read(KEPT)).toMatchObject({ rows: [['A-1']], cached: true });
    for (let i = 0; i < 2; i += 1) {
      await moving(await send('rpc/dataSources/rows', { dataSourceId: UNKEPT }));
    }
    expect(out.requests).toHaveLength(1);
    expect(counted('datasource_calls')).toBe(0);
    expect(await kept()).toEqual(before);

    await setState('active');
    expect(await read(UNKEPT)).toMatchObject({ rows: [['A-1']], cached: false });
    expect(out.requests).toHaveLength(2);
    expect(counted('datasource_calls')).toBe(1);
  });
});

describe('the assistant', () => {
  interface Answered {
    conversationId: string;
    message: { seq: number; parts: { kind: string; text?: string }[] };
  }
  interface Shown {
    closed: boolean;
    closedReason: string | null;
    messages: { parts: { text?: string }[] }[];
  }
  const question = (text: string, conversationId: string | null = null) => ({
    conversationId,
    messageId: newId(),
    text,
  });
  const converse = (input: object) => call<Answered>('ai.converse', input);
  const get = (id: string) => call<Shown>('ai.conversationGet', { id });
  const spent = () => [counted('ai_requests'), counted('ai_tokens')];

  it('ai.converse asks no model, counts nothing and stores nothing; the same question later does', async () => {
    const first = await converse(question('Hello'));
    const again = question('And now?', first.conversationId);
    const fresh = question('Something new');
    const before = [await kept(), await countedToday()];
    usage.length = 0;
    model.turns = 0;

    await setState('read_only');
    for (const input of [again, fresh]) await moving(await send('rpc/ai/converse', input));
    expect(model.turns).toBe(0);
    expect(spent()).toEqual([0, 0]);
    expect([await kept(), await countedToday()]).toEqual(before);

    await setState('active');
    expect((await converse(again)).message.seq).toBe(4);
    expect((await converse(fresh)).message.seq).toBe(2);
    expect(await countedToday()).toBe(Number(before[1]) + 2);
  });

  it('a question already answered is shown again', async () => {
    const input = question('Hello');
    const stored = await converse(input);
    model.turns = 0;
    await setState('read_only');
    expect(await converse(input)).toEqual(stored);
    expect(model.turns).toBe(0);
  });

  it('a window that opens while the model answers: the answer is lost, the message id is not', async () => {
    const input = question('Hello');
    const before = await kept();
    model.during = async () => void (await setState('read_only'));
    await moving(await send('rpc/ai/converse', input));
    expect(model.turns).toBeGreaterThan(0);
    expect(await kept()).toEqual(before);
    model.during = null;
    await setState('active');
    expect((await converse(input)).message.seq).toBe(2);
  });

  it('ai.conversationGet and ai.conversationList answer', async () => {
    setMockFixtures([{ match: 'Say it', steps: [{ text: 'The answer.' }] }]);
    const mine = await converse(question('Say it'));
    const other = await converse(question('Say it, once more'));
    // A digest no request has: the access of its owner has changed since.
    await rows(
      ws,
      `update tenant.ai_conversations set access_digest = repeat('0', 64)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [other.conversationId],
    );
    const closedAt = async () =>
      (
        await rows<{ closed_at: Date | null }>(
          ws,
          `select closed_at from tenant.ai_conversations where tenant_id = $1::uuid and id = $2::uuid`,
          [other.conversationId],
        )
      )[0]?.closed_at;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const before = await kept();
    await setState('read_only');

    const open = await get(mine.conversationId);
    expect(open.closed).toBe(false);
    expect(open.messages.at(-1)?.parts[0]?.text).toBe('The answer.');
    const { items } = await call<{ items: { id: string }[] }>('ai.conversationList', {});
    expect(items.map((i) => i.id)).toEqual(
      expect.arrayContaining([mine.conversationId, other.conversationId]),
    );
    // Shown as closed, nothing of its text, and not written yet.
    const shut = { closed: true, closedReason: 'access_changed', messages: [] };
    expect(await get(other.conversationId)).toMatchObject(shut);
    expect(await closedAt()).toBeNull();
    expect(await kept()).toEqual(before);
    expect(log.mock.calls.map(([event]) => event)).toEqual(['ai.conversation_close_failed']);
    log.mockRestore();

    // The next read after the move writes it.
    await setState('active');
    expect(await get(other.conversationId)).toMatchObject(shut);
    expect(await closedAt()).not.toBeNull();
  });

  it('ai.ask answers: it writes nothing in the workspace', async () => {
    const before = await kept();
    const today = await countedToday();
    await setState('read_only');
    const { answer } = await call<{ answer: string }>('ai.ask', {
      messages: [{ role: 'user', content: 'Hello' }],
    });
    expect(answer).not.toBe('');
    expect(model.turns).toBeGreaterThan(0);
    expect(await kept()).toEqual(before);
    expect(await countedToday()).toBe(today + 1);
  });
});
