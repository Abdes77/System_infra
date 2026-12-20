// T06AS02: the write path writes the change feed (docs/contracts/tenancy.md §5.1; docs/design/
// part-06.md 2.2, 2.3, 4.1). Every `commitChange` writes, in its own transaction, one
// `tenant.change_log` row per event that names a record or carries `feed` (identifiers, the kind
// and the version only) and exactly one `feed.ticks` row; a throw leaves neither; the outbox-only
// transactions write neither. `feed.ticks` is shared by every tenant and file of the run, so a
// change's tick is found by its transaction number and tenant, never by counting the table. Rows
// are written in this hour's and today's slots, which no `feed.expire()` empties (it empties the
// slots ahead), so they are read right after the change. Reads go on one held connection.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  createRecordStore,
  type RecordStore,
  type RecordTypeDef,
} from '../../records/src/index.ts';
import { systemPolicy } from '../../records/src/system.ts';
import { sampleSchema } from '../../records/src/testing.ts';
import type { Change, OutboxEvent, Row, SqlRunner, TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import {
  commitChange,
  failEvent,
  getTenantDb,
  InvalidChangeError,
  markEventDone,
  processOutbox,
  settleEvents,
} from '../src/index.ts';
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE } from '../src/logs.ts';
import { createTestTenant, purgeTenant } from '../src/testing.ts';
import { type HeldConn, heldConn } from './held-conn.ts';

const SECRET = 'Ada Lovelace, a value no change-log row holds';
const TXID = `select pg_current_xact_id()::text as txid`;
const LOG_OF_TX = `select type_id::text, record_id::text, subject, user_id::text, kind, version,
  txid::text, to_jsonb(l)::text as whole from tenant.change_log l where txid = $1::bigint
  order by kind, subject, record_id`;
const LOG_OF_RECORD = `select kind, version, txid::text from tenant.change_log
  where record_id = $1::uuid order by txid`;
const TICKS_OF_TX = `select count(*)::int as n from feed.ticks
  where txid = $1::bigint and tenant_id = $2::uuid`;
const TICKS_OF_TENANT = `select count(*)::int as n from feed.ticks where tenant_id = $1::uuid`;
// Both tables of each log (T11A): the flag decides which one a save writes to.
const AUDIT = `select count(*)::int as n from ${AUDIT_LOG_SOURCE} a where request_id = $1`;
const OUTBOX = `select id::text, topic from ${OUTBOX_SOURCE} o where payload->>'mark' = $1 order by topic`;

let tenant: TestTenant;
let reader: HeldConn;
const tenants: string[] = [];

beforeAll(async () => {
  tenant = await createTestTenant();
  tenants.push(tenant.tenantId);
  reader = heldConn('admin', tenant.target);
});
afterAll(async () => {
  reader.close();
  for (const id of tenants) await purgeTenant(id);
});

/** Statements in one rolled-back transaction of `tenantId` on the held connection. */
function read<T>(fn: (q: SqlRunner) => Promise<T>, tenantId = tenant.tenantId): Promise<T> {
  return reader.run(async (q) => {
    await q.query('begin');
    try {
      await q.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      return await fn(q);
    } finally {
      await q.query('rollback');
    }
  });
}

const count = async (q: SqlRunner, text: string, params: unknown[]): Promise<number> =>
  Number((await q.query(text, params))[0]?.n);

/** What one transaction left: its change-log rows, its ticks, its audit and outbox rows. */
function left(txid: string, mark: string, tenantId = tenant.tenantId) {
  return read(
    async (q) => ({
      log: await q.query(LOG_OF_TX, [txid]),
      ticks: await count(q, TICKS_OF_TX, [txid, tenantId]),
      audit: await count(q, AUDIT, [mark]),
      outbox: (await q.query(OUTBOX, [mark])).map((r) => r.topic),
    }),
    tenantId,
  );
}

type Stage = 'apply' | 'audit' | 'events';

/**
 * Commits a change whose events are `events(mark)`; `fail` makes that stage throw. Resolves to
 * the transaction's number (read in `authorize`), the mark (the request id), and the outcome.
 */
async function commit(
  events: (mark: string) => OutboxEvent[],
  fail?: Stage,
  tenantId = tenant.tenantId,
): Promise<{ txid: string; mark: string; thrown: unknown }> {
  const mark = newId();
  let txid = '';
  const boom = new Error(`thrown in ${fail}`);
  const step = (stage: Stage) => {
    if (fail === stage) throw boom;
  };
  const change: Change<null> = {
    actor: { userId: null, staffId: null, requestId: mark },
    action: 'test.feed',
    object: { kind: 'test', id: mark },
    authorize: async (tx) => {
      txid = String((await tx.query<Row>(TXID))[0]?.txid);
    },
    validate: async () => {},
    apply: async () => {
      step('apply');
      return null;
    },
    audit: () => {
      step('audit');
      return { mark };
    },
    events: () => {
      step('events');
      return events(mark);
    },
  };
  const thrown = await commitChange(getTenantDb(tenantId), change).then(
    () => null,
    (e: unknown) => e,
  );
  if (fail !== undefined) expect(thrown).toBe(boom);
  return { txid, mark, thrown };
}

const TYPE = newId();
const recordEvent = (
  topic: string,
  mark: string,
  id = newId(),
  version: unknown = 1,
): OutboxEvent => ({ topic, payload: { typeId: TYPE, id, version, mark, name: SECRET } });
const plain = (mark: string): OutboxEvent => ({ topic: 'test.other', payload: { mark } });

describe.each(['json', 'table'] as const)(
  'a record write through the record store (%s)',
  (storage) => {
    let type: RecordTypeDef;
    let store: RecordStore;
    beforeAll(() => {
      const found = sampleSchema().types.find((t) => t.storage === storage);
      if (!found) throw new Error(`no ${storage} sample type`);
      type = found;
      store = createRecordStore({
        db: getTenantDb(tenant.tenantId),
        schema: sampleSchema(),
        policy: systemPolicy() as AccessPolicy,
        actor: { userId: null, staffId: null, requestId: 'test.change-feed' },
      });
    });

    it('create, update and delete each write one row with its kind and version and one tick', async () => {
      const text = type.fields.find((f) => f.key === 'text');
      if (!text) throw new Error('no text field');
      const made = await store.create(type.id, { values: { [text.id]: SECRET } as never });
      const saved = await store.update(type.id, made.id, {
        expectedVersion: made.version,
        values: { [text.id]: `${SECRET} again` } as never,
      });
      await store.remove(type.id, made.id, { expectedVersion: saved.version });
      const { rows, ticks, whole } = await read(async (q) => {
        const rows = await q.query(LOG_OF_RECORD, [made.id]);
        const ticks: number[] = [];
        for (const r of rows) ticks.push(await count(q, TICKS_OF_TX, [r.txid, tenant.tenantId]));
        const all = await q.query(
          `select to_jsonb(l)::text as whole from tenant.change_log l
        where record_id = $1::uuid`,
          [made.id],
        );
        return { rows, ticks, whole: all.map((r) => String(r.whole)) };
      });
      expect(rows.map(({ kind, version }) => ({ kind, version }))).toEqual([
        { kind: 'created', version: made.version },
        { kind: 'updated', version: saved.version },
        { kind: 'deleted', version: saved.version + 1 },
      ]);
      expect(new Set(rows.map((r) => r.txid)).size).toBe(3);
      expect(ticks).toEqual([1, 1, 1]);
      for (const w of whole) expect(w).not.toContain(SECRET);
    });
  },
);

describe('commitChange writes the change feed', () => {
  it('one change with three record events writes three rows and one tick', async () => {
    const ids = [newId(), newId(), newId()].sort();
    const { txid, mark } = await commit((m) => [
      recordEvent('record.created', m, ids[0], 1),
      recordEvent('record.updated', m, ids[1], 7),
      recordEvent('record.restored', m, ids[2], 3),
    ]);
    const got = await left(txid, mark);
    expect(
      got.log.map(({ type_id, record_id, kind, version, subject, user_id }) => ({
        type_id,
        record_id,
        kind,
        version,
        subject,
        user_id,
      })),
    ).toEqual([
      {
        type_id: TYPE,
        record_id: ids[0],
        kind: 'created',
        version: 1,
        subject: null,
        user_id: null,
      },
      {
        type_id: TYPE,
        record_id: ids[2],
        kind: 'restored',
        version: 3,
        subject: null,
        user_id: null,
      },
      {
        type_id: TYPE,
        record_id: ids[1],
        kind: 'updated',
        version: 7,
        subject: null,
        user_id: null,
      },
    ]);
    expect(got.log.every((r) => r.txid === txid)).toBe(true);
    expect(got.ticks).toBe(1);
    expect(got.outbox).toHaveLength(3);
  });

  it('a subject event for every member and one for a user write subject rows', async () => {
    const user = newId();
    const { txid, mark } = await commit((m) => [
      { topic: 'test.all', payload: { mark: m, note: SECRET }, feed: { subject: 'feed.all' } },
      {
        topic: 'test.user',
        payload: { mark: m, note: SECRET },
        feed: { subject: 'bell.user_1', userId: user },
      },
    ]);
    const got = await left(txid, mark);
    const subject = { type_id: null, record_id: null, kind: 'subject', version: null };
    expect(got.log.map(({ whole, txid: _t, ...row }) => row)).toEqual([
      { ...subject, subject: 'bell.user_1', user_id: user },
      { ...subject, subject: 'feed.all', user_id: null },
    ]);
    expect(got.ticks).toBe(1);
    expect(got.outbox).toEqual(['test.all', 'test.user']);
  });

  it('a change with only other topics writes the tick only', async () => {
    const { txid, mark } = await commit((m) => [
      plain(m),
      { topic: 'job.x', payload: { mark: m } },
    ]);
    const got = await left(txid, mark);
    expect(got).toEqual({ log: [], ticks: 1, audit: 1, outbox: ['job.x', 'test.other'] });
  });

  it('a record event that does not name a record by UUIDs writes no row; its outbox row stays', async () => {
    const { txid, mark } = await commit((m) => [
      {
        topic: 'record.updated',
        payload: { typeId: 'not-a-uuid', id: newId(), version: 1, mark: m },
      },
      { topic: 'record.deleted', payload: { typeId: TYPE, id: 42, mark: m } },
      { topic: 'record.created', payload: [TYPE, newId()] },
      { topic: 'record.moved', payload: { typeId: TYPE, id: newId(), mark: m } },
      recordEvent('record.updated', m, newId(), 2.5),
    ]);
    const got = await left(txid, mark);
    expect(got.log.map((r) => ({ kind: r.kind, version: r.version }))).toEqual([
      { kind: 'updated', version: null },
    ]);
    expect(got.outbox).toEqual([
      'record.deleted',
      'record.moved',
      'record.updated',
      'record.updated',
    ]);
    expect(got.ticks).toBe(1);
  });

  it('a change-log row holds no payload value but the ids and the version', async () => {
    const id = newId();
    const { txid, mark } = await commit((m) => [
      {
        topic: 'record.updated',
        payload: { typeId: TYPE, id, version: 5, mark: m, name: SECRET, values: { a: 'Zebra-77' } },
        feed: { subject: 'test.subject' },
      },
    ]);
    const got = await left(txid, mark);
    expect(got.log).toHaveLength(2);
    for (const row of got.log) {
      const text = String(row.whole);
      for (const value of [SECRET, 'Zebra-77', mark, 'values', 'name']) {
        expect(text).not.toContain(value);
      }
      const columns = JSON.parse(text) as Record<string, unknown>;
      const known = [tenant.tenantId, TYPE, id, 5, 'test.subject', 'updated', 'subject', null];
      for (const [key, value] of Object.entries(columns)) {
        if (['id', 'slot', 'txid', 'at'].includes(key)) continue;
        expect(known).toContain(value);
      }
    }
  });

  it.each(['apply', 'audit', 'events'] as const)(
    'a throw in %s leaves no change-log row and no tick',
    async (stage) => {
      const { txid, mark } = await commit(
        (m) => [recordEvent('record.created', m), { ...plain(m), feed: { subject: 'test.s' } }],
        stage,
      );
      expect(txid).not.toBe('');
      expect(await left(txid, mark)).toEqual({ log: [], ticks: 0, audit: 0, outbox: [] });
    },
  );

  it.each([
    ['a subject with a capital', { subject: 'Feed.all' }],
    ['a subject starting with a digit', { subject: '1feed' }],
    ['an empty subject', { subject: '' }],
    ['a subject of 41 characters', { subject: `a${'b'.repeat(40)}` }],
    ['a subject with a dash', { subject: 'feed-all' }],
    ['no subject', {}],
    ['a user id that is not a UUID', { subject: 'feed.all', userId: 'someone' }],
    ['a null user id', { subject: 'feed.all', userId: null }],
    ['a feed that is not an object', 'feed.all'],
    ['a null feed', null],
  ])('%s is refused with InvalidChangeError and leaves nothing', async (_name, feed) => {
    const { txid, mark, thrown } = await commit((m) => [
      recordEvent('record.created', m),
      { ...plain(m), feed } as unknown as OutboxEvent,
    ]);
    expect(thrown).toBeInstanceOf(InvalidChangeError);
    expect(await left(txid, mark)).toEqual({ log: [], ticks: 0, audit: 0, outbox: [] });
  });

  it('a subject of 40 characters is taken', async () => {
    const subject = `a${'b.c_9'.repeat(7)}abcd`;
    expect(subject).toHaveLength(40);
    const { txid, mark } = await commit((m) => [{ ...plain(m), feed: { subject } }]);
    const got = await left(txid, mark);
    expect(got.log.map((r) => r.subject)).toEqual([subject]);
  });
});

describe('the outbox-only transactions', () => {
  it('markEventDone, settleEvents, failEvent and processOutbox write no tick and no change-log row', async () => {
    // A tenant of its own: its ticks are counted before and after, and only this file writes them.
    const own = await createTestTenant();
    tenants.push(own.tenantId);
    const db = getTenantDb(own.tenantId);
    const { mark } = await commit(
      (m) => [
        recordEvent('record.created', m),
        { ...plain(m), topic: 'test.a' },
        { ...plain(m), topic: 'test.b' },
        { ...plain(m), topic: 'test.c' },
        { ...plain(m), topic: 'test.d' },
      ],
      undefined,
      own.tenantId,
    );
    const state = () =>
      read(
        async (q) => ({
          ticks: await count(q, TICKS_OF_TENANT, [own.tenantId]),
          log: await count(q, 'select count(*)::int as n from tenant.change_log', []),
          outbox: await q.query(OUTBOX, [mark]),
        }),
        own.tenantId,
      );
    const before = await state();
    expect(before.ticks).toBe(1);
    expect(before.log).toBe(1);
    const id = (topic: string) => String(before.outbox.find((r) => r.topic === topic)?.id);
    await markEventDone(db, id('test.a'), 'test.job', ['test.job']);
    await settleEvents(db, [id('test.b')]);
    await failEvent(db, id('test.c'));
    const done = await processOutbox({ tenantId: own.tenantId, handlers: {} });
    expect(done.processed).toBeGreaterThan(0);
    const after = await state();
    expect({ ticks: after.ticks, log: after.log }).toEqual({ ticks: 1, log: 1 });
  });
});
