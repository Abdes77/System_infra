// T06AS04: `changes.since` (docs/design/part-06.md 2.2, 2.5, 4.1 `since.ts`; permissions.md §5.2).
// A poll tells the caller only what their own store lets them see: a record type only when it is
// readable, ids only as `getMany` returned them, `partial` when the list is not complete, subjects
// for everyone or for the caller alone. Every reset rule of 2.2, the first poll, 2,001 rows and
// `feed.all` (both `all`), a type no longer in the schema, forged and other tenants' cursors, the
// two versions and `pollSeconds` on every answer, and a tenant without the feature (`NOT_FOUND`).
//
// The horizon is shared by the whole database: another file's open transaction holds it back, so
// a case that asserts what a poll returns after a commit first waits until the horizon passed its
// writes (`waitForHorizonPast`, at most 10 s) and names its own limit of 15 s. Each case reads its
// own fresh tenant's rows only. Rows are written as the client role on one held connection.
import {
  bumpFeedEpoch,
  FEED_ROW_LIMIT,
  getTenantDb,
  type SqlRunner,
  type TenantDb,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, waitForHorizonPast } from '@erp/db/testing';
import { buildAccessPolicy } from '@erp/permissions';
import {
  type AccessPolicy,
  createRecordStore,
  type RecordStore,
  type SchemaView,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type HeldConn, heldConn } from '../../../db/test/held-conn.ts';
import { FEED_TXID_MAX, formatCursor, parseCursor } from '../../src/feed/cursor.ts';
import { FEED_IDS_MAX } from '../../src/feed/filter.ts';
import {
  changesSince,
  FEED_CURSOR_MAX_AGE_SECONDS,
  pollSeconds,
  type SinceAnswer,
  type SinceCaller,
  type SinceOptions,
} from '../../src/feed/since.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

const WAIT_MS = 10_000;
const CASE_MS = 15_000;
const SCHEMA: SchemaView = sampleSchema();
const [JSON_TYPE, TABLE_TYPE] = SCHEMA.types.map((t) => t.id) as [string, string];
const USER_X = '0190d6a0-0000-7000-8000-00000000a001';
const USER_Y = '0190d6a0-0000-7000-8000-00000000a002';
const PV = 7;
const CV = 3;

const tenants: string[] = [];
let writer: HeldConn;

beforeAll(() => {
  writer = heldConn('client', 'tenant');
});
afterAll(async () => {
  writer.close();
  for (const id of tenants) await purgeTenant(id);
});

async function freshTenant(): Promise<TestTenant> {
  const t = await createTestTenant();
  tenants.push(t.tenantId);
  return t;
}

const actorOf = (userId: string) => ({ userId, staffId: null, requestId: 'feed-since-test' });

/** The caller `userId` of tenant `t` with `policy` (default: reads everything) on `schema`. */
function callerOf(
  t: TestTenant,
  opts: { userId?: string; policy?: AccessPolicy; schema?: SchemaView; store?: RecordStore } = {},
): SinceCaller {
  const userId = opts.userId ?? USER_X;
  const schema = opts.schema ?? SCHEMA;
  const policy = opts.policy ?? systemPolicy();
  const db: TenantDb = getTenantDb(t.tenantId);
  const store = opts.store ?? createRecordStore({ db, schema, policy, actor: actorOf(userId) });
  return {
    db,
    databaseId: t.databaseId,
    schema,
    policy,
    store,
    userId,
    permissionsVersion: PV,
    configVersion: CV,
  };
}

/** A store of `t` that reads and writes everything. */
const sysStore = (t: TestTenant): RecordStore =>
  createRecordStore({
    db: getTenantDb(t.tenantId),
    schema: SCHEMA,
    policy: systemPolicy(),
    actor: actorOf(USER_Y),
  });

interface LogRow {
  typeId?: string;
  recordId?: string;
  subject?: string;
  userId?: string | null;
  kind?: string;
}

/** Commits change-log rows of `t` in one transaction as the client role; resolves to its number. */
function commitRows(t: TestTenant, rows: LogRow[]): Promise<bigint> {
  return writer.run(async (q: SqlRunner) => {
    await q.query('begin');
    try {
      await q.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const json = rows.map((r) => ({
        id: newId(),
        type_id: r.subject ? null : (r.typeId ?? JSON_TYPE),
        record_id: r.subject ? null : (r.recordId ?? newId()),
        subject: r.subject ?? null,
        user_id: r.userId ?? null,
        kind: r.kind ?? (r.subject ? 'subject' : 'updated'),
      }));
      await q.query(
        `insert into tenant.change_log (tenant_id, id, type_id, record_id, subject, user_id, kind)
          select $1::uuid, r.id, r.type_id, r.record_id, r.subject, r.user_id, r.kind
          from jsonb_to_recordset($2::jsonb)
            as r(id uuid, type_id uuid, record_id uuid, subject text, user_id uuid, kind text)`,
        [t.tenantId, JSON.stringify(json)],
      );
      const [row] = await q.query<{ txid: string }>('select pg_current_xact_id()::text as txid');
      await q.query('commit');
      return BigInt(String(row?.txid));
    } catch (error) {
      await q.query('rollback');
      throw error;
    }
  });
}

/** Waits until every transaction that ended before now is below the horizon. */
async function settled(): Promise<void> {
  const txid = await writer.run(async (q) => {
    const [row] = await q.query<{ txid: string }>('select pg_current_xact_id()::text as txid');
    return BigInt(String(row?.txid));
  });
  await waitForHorizonPast('main', txid, WAIT_MS);
}

const since = (caller: SinceCaller, cursor: string | null, options: SinceOptions = {}) =>
  changesSince(caller, cursor, options);

/** The parts every answer carries, whatever it says. */
function expectCarries(answer: SinceAnswer, pollSecondsWanted = 15): void {
  expect(answer.permissionsVersion).toBe(PV);
  expect(answer.configVersion).toBe(CV);
  expect(answer.pollSeconds).toBe(pollSecondsWanted);
  expect(parseCursor(answer.cursor)).not.toBeNull();
}

/** The answer of a reset: a new readable cursor at the present horizon, nothing named. */
function expectReset(answer: SinceAnswer, t: TestTenant, atLeast: bigint): void {
  expectCarries(answer);
  expect(answer).toMatchObject({ reset: true, all: false, types: [], subjects: [] });
  const cursor = parseCursor(answer.cursor);
  expect(cursor?.databaseId).toBe(t.databaseId);
  expect((cursor?.txid ?? 0n) >= atLeast).toBe(true);
}

describe('pollSeconds', () => {
  it('is max(15, FEED_POLL_SECONDS); unset, unreadable or smaller gives 15', () => {
    expect(pollSeconds({})).toBe(15);
    expect(pollSeconds({ FEED_POLL_SECONDS: '' })).toBe(15);
    expect(pollSeconds({ FEED_POLL_SECONDS: 'abc' })).toBe(15);
    expect(pollSeconds({ FEED_POLL_SECONDS: '-30' })).toBe(15);
    expect(pollSeconds({ FEED_POLL_SECONDS: '15.5' })).toBe(15);
    expect(pollSeconds({ FEED_POLL_SECONDS: '5' })).toBe(15);
    expect(pollSeconds({ FEED_POLL_SECONDS: '15' })).toBe(15);
    expect(pollSeconds({ FEED_POLL_SECONDS: '30' })).toBe(30);
  });
});

describe('changesSince: the first poll and the reset rules (2.2)', () => {
  it('without a cursor answers a cursor at the present horizon and nothing else', async () => {
    const t = await freshTenant();
    const now = Date.parse('2026-12-17T10:00:00.000Z');
    const answer = await since(callerOf(t), null, { now: () => now });
    expectCarries(answer);
    expect(answer).toMatchObject({ reset: false, all: false, types: [], subjects: [] });
    const cursor = parseCursor(answer.cursor);
    expect(cursor).toMatchObject({ databaseId: 'main', epoch: 1, issuedAt: now / 1000 });
    expect((cursor?.txid ?? 0n) > 0n).toBe(true);
    // The same cursor again: nothing changed, no reset.
    const again = await since(callerOf(t), answer.cursor, { now: () => now + 1000 });
    expect(again).toMatchObject({ reset: false, all: false, types: [], subjects: [] });
    expect((parseCursor(again.cursor)?.txid ?? 0n) >= (cursor?.txid ?? 0n)).toBe(true);
  });

  it('resets an unreadable cursor, one of another database or epoch, and one ahead of the horizon', async () => {
    const t = await freshTenant();
    const first = await since(callerOf(t), null);
    const at = parseCursor(first.cursor);
    if (!at) throw new Error('the first cursor is unreadable');
    const nowS = at.issuedAt;
    const forged = [
      'garbage',
      '',
      'x'.repeat(500),
      first.cursor.replace('v1.', 'v2.'),
      `${first.cursor}.1`,
      formatCursor({ ...at, databaseId: 'b' }),
      formatCursor({ ...at, epoch: 0 }),
      formatCursor({ ...at, epoch: 2 }),
      formatCursor({ ...at, txid: at.txid + 1_000_000n }),
      formatCursor({ ...at, txid: 2n ** 62n }),
      formatCursor({ ...at, txid: FEED_TXID_MAX }),
    ];
    for (const text of forged) {
      const answer = await since(callerOf(t), text, { now: () => nowS * 1000 });
      expectReset(answer, t, at.txid);
    }
  });

  it('resets a cursor issued more than 13 days ago, not one of exactly 13 days', async () => {
    const t = await freshTenant();
    const first = await since(callerOf(t), null);
    const issued = parseCursor(first.cursor)?.issuedAt ?? 0;
    const at = (seconds: number) => ({ now: () => (issued + seconds) * 1000 });
    const exactly = await since(callerOf(t), first.cursor, at(FEED_CURSOR_MAX_AGE_SECONDS));
    expect(exactly.reset).toBe(false);
    expect(parseCursor(exactly.cursor)?.issuedAt).toBe(issued + FEED_CURSOR_MAX_AGE_SECONDS);
    const older = await since(callerOf(t), first.cursor, at(FEED_CURSOR_MAX_AGE_SECONDS + 1));
    expectReset(older, t, parseCursor(first.cursor)?.txid ?? 0n);
  });

  it('resets every cursor issued before the epoch was raised (a restore or failover)', async () => {
    const t = await freshTenant();
    const before = await since(callerOf(t), null);
    expect(parseCursor(before.cursor)?.epoch).toBe(1);
    expect(await bumpFeedEpoch(t.tenantId)).toBe(2);
    const answer = await since(callerOf(t), before.cursor);
    expectReset(answer, t, parseCursor(before.cursor)?.txid ?? 0n);
    expect(parseCursor(answer.cursor)?.epoch).toBe(2);
    expect((await since(callerOf(t), answer.cursor)).reset).toBe(false);
  });

  it('answers from memory, without a read, when the seam says nothing changed (T06AS05)', async () => {
    const t = await freshTenant();
    const first = await since(callerOf(t), null);
    const seen: bigint[] = [];
    const answer = await since(callerOf(t), first.cursor, {
      unchanged: (cursor) => {
        seen.push(cursor.txid);
        return true;
      },
    });
    expect(seen).toEqual([parseCursor(first.cursor)?.txid]);
    expect(answer).toMatchObject({ cursor: first.cursor, reset: false, all: false, types: [] });
    expectCarries(answer);
    // A cursor that must be reset never reaches the seam.
    const reset = await since(callerOf(t), 'garbage', {
      unchanged: () => {
        throw new Error('the seam was asked about an unreadable cursor');
      },
    });
    expect(reset.reset).toBe(true);
  });
});

describe('changesSince: what a poll names (2.5)', () => {
  it(
    'names the changed records the caller reads, by type, each id once',
    async () => {
      const t = await freshTenant();
      const caller = callerOf(t);
      const first = await since(caller, null);
      const store = sysStore(t);
      const a = await store.create(JSON_TYPE, { values: {} });
      const b = await store.create(TABLE_TYPE, { values: {} });
      await store.update(JSON_TYPE, a.id, { expectedVersion: 1, values: {} });
      await settled();
      const answer = await since(caller, first.cursor, { env: { FEED_POLL_SECONDS: '30' } });
      expectCarries(answer, 30);
      expect(answer.reset).toBe(false);
      expect(answer.all).toBe(false);
      expect(answer.types).toEqual([
        { typeId: JSON_TYPE, ids: [a.id], partial: false },
        { typeId: TABLE_TYPE, ids: [b.id], partial: false },
      ]);
      // The next poll from the answer's cursor names them no more.
      const next = await since(caller, answer.cursor);
      expect(next.types).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'passes at most 200 distinct ids to getMany and says partial when more changed',
    async () => {
      const t = await freshTenant();
      const asked: number[] = [];
      const base = createRecordStore({
        db: getTenantDb(t.tenantId),
        schema: SCHEMA,
        policy: systemPolicy(),
        actor: actorOf(USER_X),
      });
      const counted: RecordStore = {
        ...base,
        getMany: (typeId, ids) => {
          asked.push(ids.length);
          return base.getMany(typeId, ids);
        },
      };
      const caller = callerOf(t, { store: counted });
      const first = await since(caller, null);
      const store = sysStore(t);
      const real = [];
      for (let n = 0; n < 3; n += 1) real.push((await store.create(JSON_TYPE, { values: {} })).id);
      // Ids that name no record (as after a delete): 247 of them, each changed twice.
      const ghosts = Array.from({ length: 247 }, () => newId());
      await commitRows(
        t,
        [...ghosts, ...ghosts].map((recordId) => ({ recordId })),
      );
      await settled();
      const answer = await since(caller, first.cursor);
      expect(asked).toEqual([FEED_IDS_MAX]);
      expect(answer.types).toEqual([{ typeId: JSON_TYPE, ids: real, partial: true }]);
      expect(answer.all).toBe(false);
    },
    CASE_MS,
  );

  it(
    'says partial when a changed record was deleted (the matrix of part 06a covers a read rule)',
    async () => {
      const t = await freshTenant();
      const caller = callerOf(t);
      const first = await since(caller, null);
      const store = sysStore(t);
      const kept = await store.create(JSON_TYPE, { values: {} });
      const gone = await store.create(JSON_TYPE, { values: {} });
      await store.remove(JSON_TYPE, gone.id, { expectedVersion: 1 });
      await settled();
      const answer = await since(caller, first.cursor);
      expect(answer.types).toEqual([{ typeId: JSON_TYPE, ids: [kept.id], partial: true }]);
    },
    CASE_MS,
  );

  it(
    'gives all with no type for 2,001 rows in the range, and names them at 2,000',
    async () => {
      const t = await freshTenant();
      const caller = callerOf(t);
      const first = await since(caller, null);
      await commitRows(
        t,
        Array.from({ length: FEED_ROW_LIMIT }, () => ({})),
      );
      await settled();
      const at2000 = await since(caller, first.cursor);
      expect(at2000).toMatchObject({ all: false, reset: false });
      expect(at2000.types).toEqual([{ typeId: JSON_TYPE, ids: [], partial: true }]);
      await commitRows(t, [{ subject: 'inbox' }]);
      await settled();
      const at2001 = await since(caller, first.cursor);
      expectCarries(at2001);
      expect(at2001).toMatchObject({ all: true, reset: false, types: [], subjects: [] });
    },
    CASE_MS,
  );

  it(
    'gives all with no type for feed.all for everyone, and ignores one for another user',
    async () => {
      const t = await freshTenant();
      const caller = callerOf(t, { userId: USER_X });
      const first = await since(caller, null);
      await commitRows(t, [{}, { subject: 'inbox' }, { subject: 'feed.all', userId: USER_Y }]);
      await settled();
      const other = await since(caller, first.cursor);
      expect(other.all).toBe(false);
      expect(other.subjects).toEqual(['inbox']);
      await commitRows(t, [{ subject: 'feed.all' }]);
      await settled();
      const answer = await since(caller, first.cursor);
      expectCarries(answer);
      expect(answer).toMatchObject({ all: true, reset: false, types: [], subjects: [] });
    },
    CASE_MS,
  );

  it(
    "lists the subjects for everyone and for the caller alone, sorted, never another user's",
    async () => {
      const t = await freshTenant();
      const x = callerOf(t, { userId: USER_X });
      const y = callerOf(t, { userId: USER_Y });
      const first = await since(x, null);
      await commitRows(t, [
        { subject: 'inbox', userId: USER_X },
        { subject: 'approvals', userId: USER_Y },
        { subject: 'bell' },
        { subject: 'inbox', userId: USER_X },
      ]);
      await settled();
      expect((await since(x, first.cursor)).subjects).toEqual(['bell', 'inbox']);
      expect((await since(y, first.cursor)).subjects).toEqual(['approvals', 'bell']);
    },
    CASE_MS,
  );

  it(
    'names no type the caller may not read, nor one no longer in their schema, and still answers',
    async () => {
      const t = await freshTenant();
      const gone = newId();
      const reader = callerOf(t);
      const first = await since(reader, null);
      const store = sysStore(t);
      const a = await store.create(JSON_TYPE, { values: {} });
      const b = await store.create(TABLE_TYPE, { values: {} });
      await commitRows(t, [{ typeId: gone }, { subject: 'bell' }]);
      await settled();
      // A type deleted from the configuration (or only in a draft) names nothing.
      const full = await since(reader, first.cursor);
      expect(full.types.map((x) => x.typeId)).toEqual([JSON_TYPE, TABLE_TYPE]);
      // A schema without the table type: only the json type is named.
      const narrow = { types: SCHEMA.types.filter((x) => x.id === JSON_TYPE) };
      const fewer = await since(callerOf(t, { schema: narrow }), first.cursor);
      expect(fewer.types).toEqual([{ typeId: JSON_TYPE, ids: [a.id], partial: false }]);
      // No right at all: no type named, the subjects still listed.
      const none = await since(
        callerOf(t, { policy: buildAccessPolicy([], { id: USER_X }) }),
        first.cursor,
      );
      expect(none).toMatchObject({ all: false, reset: false, types: [], subjects: ['bell'] });
      // Read on one type only.
      const one = buildAccessPolicy(
        [{ id: newId(), grants: {}, rules: { [TABLE_TYPE]: { read: { allow: true } } } }],
        { id: USER_X },
      );
      const only = await since(callerOf(t, { policy: one }), first.cursor);
      expect(only.types).toEqual([{ typeId: TABLE_TYPE, ids: [b.id], partial: false }]);
      expect(JSON.stringify(only)).not.toContain(a.id);
    },
    CASE_MS,
  );

  it(
    "never names tenant B's ids to A, whatever cursor A sends",
    async () => {
      const a = await freshTenant();
      const b = await freshTenant();
      const callerA = callerOf(a);
      const callerB = callerOf(b);
      const firstA = await since(callerA, null);
      const firstB = await since(callerB, null);
      const store = sysStore(b);
      const made = [];
      for (let n = 0; n < 5; n += 1) made.push((await store.create(JSON_TYPE, { values: {} })).id);
      const ghosts = Array.from({ length: 45 }, () => newId());
      await commitRows(
        b,
        ghosts.map((recordId) => ({ recordId })),
      );
      await commitRows(b, [{ subject: 'inbox' }]);
      await settled();
      const bIds = [...made, ...ghosts];
      // B itself sees its records.
      const ofB = await since(callerB, firstB.cursor);
      expect(ofB.types[0]?.ids).toEqual(made);
      const at = parseCursor(firstA.cursor);
      if (!at) throw new Error('the first cursor is unreadable');
      const cursors = [
        firstA.cursor,
        firstB.cursor,
        formatCursor({ ...at, databaseId: 'b' }),
        formatCursor({ ...at, epoch: 0 }),
        formatCursor({ ...at, txid: 0n }),
        formatCursor({ ...at, txid: 2n ** 62n }),
        'v'.repeat(500),
      ];
      for (const cursor of cursors) {
        const answer = await since(callerA, cursor);
        expectCarries(answer);
        expect(answer.types, cursor.slice(0, 40)).toEqual([]);
        expect(answer.subjects).toEqual([]);
        const text = JSON.stringify(answer);
        for (const id of bIds) expect(text).not.toContain(id);
      }
    },
    CASE_MS,
  );
});

describe('changes.since through the request path', () => {
  let w: Workspace;
  let admin: Member;

  beforeAll(async () => {
    w = await crmWorkspace();
    admin = w.members.admin;
  }, 60_000);

  const call = async (
    app: ReturnType<typeof testApp>,
    procedure: string,
    input: unknown,
  ): Promise<{ status: number; data: Record<string, unknown> }> => {
    const res = await app.fetch(
      new Request(`https://${w.host}/api/rpc/${procedure.split('.').join('/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${w.host}`,
          cookie: admin.session.cookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    const text = await res.text();
    return { status: res.status, data: text ? (JSON.parse(text) as { json: never }).json : {} };
  };

  it(
    "is NOT_FOUND without the feature; with it, answers with me.get's versions and the changes",
    async () => {
      const off = await call(testApp(), 'changes.since', { cursor: null });
      expect(off.status).toBe(404);
      expect(off.data).toMatchObject({ code: 'NOT_FOUND' });

      await overrideFeatures(w.tenantId, { 'changes.feed': true });
      const app = testApp();
      const first = await call(app, 'changes.since', { cursor: null });
      expect(first.status).toBe(200);
      const me = await call(app, 'me.get', undefined);
      expect(me.status).toBe(200);
      expect(first.data).toMatchObject({
        reset: false,
        all: false,
        types: [],
        subjects: [],
        permissionsVersion: me.data.permissionsVersion,
        configVersion: me.data.configVersion,
        pollSeconds: pollSeconds(),
      });
      expect(typeof first.data.permissionsVersion).toBe('number');

      // A cursor longer than 120 characters is refused by the input.
      const long = await call(app, 'changes.since', { cursor: 'v'.repeat(121) });
      expect(long.status).toBe(400);

      const made = await call(app, 'records.create', {
        typeId: DEAL,
        values: {
          [NAME]: 'Feed deal',
          [STAGE]: 'lead',
          [AMOUNT]: { amount: 1000, currency: 'EUR' },
        },
      });
      expect(made.status).toBe(200);
      await settled();
      const next = await call(app, 'changes.since', { cursor: first.data.cursor });
      expect(next.status).toBe(200);
      expect(next.data).toMatchObject({
        reset: false,
        all: false,
        permissionsVersion: me.data.permissionsVersion,
        configVersion: me.data.configVersion,
      });
      // The workspace's own setup may also be in the range: the deal's entry names the new id.
      const types = next.data.types as { typeId: string; ids: string[]; partial: boolean }[];
      expect(types.find((x) => x.typeId === DEAL)?.ids).toContain(made.data.id);
    },
    CASE_MS,
  );
});
