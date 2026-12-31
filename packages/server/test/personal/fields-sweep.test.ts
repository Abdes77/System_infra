// The sweep of own fields and own values (autobuild/SPEC.md Q47.205; docs/design/part-47.md section
// 7; packages/server/src/personal/fields-sweep.ts): what is out of reach is noted, comes back
// untouched, and goes after 30 days; an error is never "out of reach"; nothing is deleted before the
// member's access was asked anew; a removed field goes with its values; and a run killed anywhere is
// repeated without harm. Every sweep of this file is held to the form of a batch and to the silence
// of the log a tenant's admin reads (`swept`).
import { PERSONAL_LIMITS } from '@erp/config';
import {
  type Change,
  commitChange,
  readAuditPage,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { resetJobs } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { NotFoundError, type RecordStore } from '@erp/records';
import { insertRawRecord, insertRawRecords, testRecordTable } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Recipient, recipientAccess } from '../../src/notifications/recipient.ts';
import { ownFields, removeField, restoreField } from '../../src/personal/fields.ts';
import { type AccessNow, sweepFields } from '../../src/personal/fields-sweep.ts';
import { forgetPersonal } from '../../src/personal/forget.ts';
import { fieldsPart } from '../../src/personal/parts/fields.ts';
import type { PersonalPartEntry } from '../../src/personal/parts.ts';
import { rowsOf } from '../notifications/support.ts';
import { crmWorkspace, DEAL, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import {
  addField,
  type Desk,
  FIELDS_PART,
  fieldRows,
  HIDDEN,
  logText,
  markRows,
  member,
  OTHER,
  type OwnTenant,
  ownTenant,
  purgeOwnTenants,
  ROLE,
  ROLE_WITHOUT,
  record,
  SCHEMA_WITHOUT,
  sql,
  storeOf,
  TYPE,
  valueRows,
  valuesOf,
} from './own-support.ts';
import {
  addMembers,
  auditOf,
  daysAgo,
  dropQueue,
  feedOf,
  NOW,
  openQueue,
  runSweep,
  type SweepTenant,
  seedUsers,
  stateOf,
  sweepTenant,
} from './sweep-support.ts';

const DAYS = PERSONAL_LIMITS.lostDays;
const inDays = (days: number) => daysAgo(-days);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let t: OwnTenant;
let other: OwnTenant;
beforeAll(async () => {
  resetJobs();
  await openQueue();
  t = await ownTenant();
  other = await ownTenant();
}, 60_000);
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await dropQueue();
  resetJobs();
  await purgeOwnTenants();
}, 60_000);

const quietly = () => {
  for (const name of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation(() => {});
  }
};

// ---- one sweep

type Store = Pick<RecordStore, 'getMany'>;
/** What the run, or the question asked anew, finds: `store`, by version `version`. */
const accessOf = (store: Store, configVersion = 1): Recipient =>
  ({ store, access: { configVersion } }) as unknown as Recipient;
/** A store that answers every record but those named: the records themselves need not exist. */
const allBut = (...lost: string[]): Store => ({
  getMany: async (_, ids) => ids.filter((id) => !lost.includes(id)).map((id) => ({ id })) as never,
});
const NOTHING: Store = { getMany: async () => [] };
const sees = (access: Recipient | null): AccessNow & { asked: number } => {
  const now = Object.assign(
    async () => {
      now.asked += 1;
      return access;
    },
    { asked: 0 },
  );
  return now;
};

/** A batch as it was committed: what it did, and the rows its statements changed, in order. */
interface Batch {
  did: unknown;
  rows: number;
}
interface SweepCall {
  /** The store of the run; default the one of the role. */
  store?: Store;
  /** The question asked anew; default the store of the run again. */
  fresh?: AccessNow;
  now?: Date;
  until?: number;
  signal?: AbortSignal;
  /** Runs before each batch. */
  before?: () => Promise<unknown>;
}

/** The rows a tenant's admin reads in the log that no seed of these tests wrote. */
async function adminLog(db: TenantDb): Promise<string[]> {
  const page = await db.read((tx) => readAuditPage(tx, {}, null, 1000));
  return page.rows.filter((row) => !/^(test\.|record\.raw)/.test(row.action)).map((row) => row.id);
}

/**
 * One sweep of the user. Each batch must begin with the user's row, change at most 500 rows of the
 * two tables, name nobody, and leave no row in the log an admin reads.
 */
async function swept(desk: Desk, call: SweepCall = {}) {
  const { store = storeOf(desk), now = NOW, until = Date.now() + 60_000 } = call;
  const { signal = new AbortController().signal, before } = call;
  const fresh = call.fresh ?? sees(accessOf(store));
  const batches: Batch[] = [];
  const commit = async <T>(change: Change<T>): Promise<T> => {
    await before?.();
    const writes: string[] = [];
    let rows = 0;
    const counted = Object.create(change) as Change<T>;
    counted.apply = (tx) =>
      change.apply({
        ...tx,
        query: async (text: string, params?: unknown[]) => {
          const answer = await tx.query(text, params);
          if (/^\s*(insert|update|delete)/.test(text)) {
            writes.push(text);
            if (!text.includes('personal_users')) rows += answer.length;
          }
          return answer;
        },
      } as TenantWriteTx);
    const result = await commitChange(desk.t.db, counted);
    expect(writes[0]).toContain('insert into tenant.personal_users');
    expect(rows).toBeLessThanOrEqual(PERSONAL_LIMITS.batchRows);
    expect(change).toMatchObject({ actor: { userId: null, staffId: null } });
    expect(change.object).toEqual({ kind: 'personal', id: 'sweep' });
    expect(change.events(result)).toEqual([{ topic: 'personal.swept', payload: {} }]);
    batches.push({ did: (change.audit(result) as { did: unknown }).did, rows });
    return result;
  };
  const log = await adminLog(desk.t.db);
  let answer: unknown;
  let error: unknown;
  try {
    const access = accessOf(store);
    const input = { db: desk.t.db, who: desk.who, access, now, commit, signal, until };
    answer = await sweepFields(input, fresh);
  } catch (thrown) {
    error = thrown;
  }
  expect(await adminLog(desk.t.db)).toEqual(log);
  return { answer, error, batches };
}

// ---- rows

/** Values of the user on the records, as if written long ago. */
const seedValues = (
  desk: Desk,
  recordIds: readonly string[],
  {
    data = { [newId()]: 'seen' },
    lostSince = null,
    typeId = TYPE,
  }: { data?: Record<string, unknown>; lostSince?: Date | null; typeId?: string } = {},
) =>
  sql(
    desk.t,
    `insert into tenant.personal_values
       (tenant_id, user_id, type_id, record_id, data, lost_since, updated_at)
     select $1::uuid, $2::uuid, $3::uuid, id, $4::jsonb, $5::timestamptz, '2026-01-01'
       from unnest($6::uuid[]) id`,
    [
      desk.t.tenantId,
      desk.userId,
      typeId,
      JSON.stringify(data),
      lostSince?.toISOString() ?? null,
      recordIds,
    ],
  );
const ids = (count: number) => Array.from({ length: count }, () => newId()).sort();
/** Since when each record with a value is out of reach. */
const lostOf = async (desk: Desk): Promise<Record<string, string | null>> =>
  Object.fromEntries(
    (await valueRows(desk)).map((row) => [row.record_id, row.lost_since?.toISOString() ?? null]),
  );
const setDeleted = (desk: Desk, id: string, at: Date | null) =>
  sql(
    desk.t,
    `update ${testRecordTable()} set deleted_at = $2::timestamptz
      where tenant_id = $1::uuid and id = $3::uuid`,
    [desk.t.tenantId, at?.toISOString() ?? null, id],
  );
/** Every row of the user with all its columns. */
const wholeRows = (desk: Desk) =>
  rowsOf(
    desk.t.tenantId,
    `select v::text as row from tenant.personal_values v
      where tenant_id = $1::uuid and user_id = $2::uuid order by record_id`,
    [desk.t.tenantId, desk.userId],
  );

describe('values out of reach', () => {
  it('fields sweep 1: a deleted record and one the role hides are noted alike, one in reach is not', async () => {
    const me = member(t);
    const [seen, gone, hidden] = [await record(t), await record(t), await record(t, HIDDEN)];
    await setDeleted(me, gone, daysAgo(1));
    await seedValues(me, [seen, gone, hidden]);
    const was = (await valueRows(me)).map((row) => row.data);
    expect(await swept(me)).toEqual({
      answer: undefined,
      error: undefined,
      batches: [{ did: 'mark', rows: 2 }],
    });
    const at = NOW.toISOString();
    expect(await lostOf(me)).toEqual({ [seen]: null, [gone]: at, [hidden]: at });
    expect((await valueRows(me)).map((row) => row.data)).toEqual(was);
  });

  it('fields sweep 2: back in reach the value is as it was, byte for byte', async () => {
    const me = member(t);
    const id = await record(t);
    await seedValues(me, [id], { data: { [newId()]: 'mine', [newId()]: 7 } });
    const was = await wholeRows(me);
    await setDeleted(me, id, daysAgo(1));
    await swept(me);
    expect(await wholeRows(me)).not.toEqual(was);
    await setDeleted(me, id, null);
    expect((await swept(me, { now: inDays(29) })).batches).toEqual([{ did: 'mark', rows: 1 }]);
    expect(await wholeRows(me)).toEqual(was);
  });

  it('fields sweep 3: noted, back and noted again, the 30 days begin anew', async () => {
    const me = member(t);
    const [id] = ids(1) as [string];
    await seedValues(me, [id]);
    await swept(me, { store: NOTHING });
    await swept(me, { store: allBut(), now: inDays(20) });
    expect(await lostOf(me)).toEqual({ [id]: null });
    await swept(me, { store: NOTHING, now: inDays(21) });
    // 31 days after the first note, 10 after the one that counts.
    expect((await swept(me, { store: NOTHING, now: inDays(31) })).batches).toEqual([]);
    expect(await lostOf(me)).toEqual({ [id]: inDays(21).toISOString() });
    expect((await swept(me, { store: NOTHING, now: inDays(51) })).batches).toEqual([
      { did: 'delete', rows: 1 },
    ]);
    expect(await valueRows(me)).toEqual([]);
  });

  it('fields sweep 4: 29 days and a millisecond less than 30 are kept, 30 days are not', async () => {
    const me = member(t);
    const [young, almost, due] = ids(3) as [string, string, string];
    await seedValues(me, [young], { lostSince: daysAgo(DAYS - 1) });
    await seedValues(me, [almost], { lostSince: new Date(daysAgo(DAYS).getTime() + 1) });
    await seedValues(me, [due], { lostSince: daysAgo(DAYS) });
    expect((await swept(me, { store: NOTHING })).batches).toEqual([{ did: 'delete', rows: 1 }]);
    expect(Object.keys(await lostOf(me)).sort()).toEqual([young, almost].sort());
  });

  it('fields sweep 5: a second sweep writes nothing, and asks nobody anew', async () => {
    const me = member(t);
    const [seen, gone] = ids(2) as [string, string];
    await seedValues(me, [seen, gone]);
    const fresh = sees(accessOf(NOTHING));
    await swept(me, { store: allBut(gone), fresh });
    const was = await wholeRows(me);
    expect((await swept(me, { store: allBut(gone), fresh, now: inDays(3) })).batches).toEqual([]);
    expect(await wholeRows(me)).toEqual(was);
    expect(fresh.asked).toBe(0);
  });

  it('fields sweep 6: 450 records over two types: each page is of one type and at most 200', async () => {
    const me = member(t);
    const [one, two] = [ids(401), ids(49)];
    await seedValues(me, one);
    await seedValues(me, two, { typeId: OTHER, lostSince: daysAgo(40) });
    const pages: [string, number][] = [];
    const store: Store = {
      getMany: async (typeId, asked) => {
        pages.push([typeId, asked.length]);
        return [];
      },
    };
    const fresh = sees(accessOf(NOTHING));
    expect((await swept(me, { store, fresh })).batches).toEqual([
      { did: 'mark', rows: 200 },
      { did: 'mark', rows: 200 },
      { did: 'mark', rows: 1 },
      { did: 'delete', rows: 49 },
    ]);
    expect(pages.sort()).toEqual(
      [
        [TYPE, 200],
        [TYPE, 200],
        [TYPE, 1],
        [OTHER, 49],
      ].sort(),
    );
    expect(await valueRows(me)).toHaveLength(401);
  });

  it('fields sweep 7: a type taken out of the configuration is out of reach, and its field stays', async () => {
    const me = member(t);
    const field = await addField(me);
    const id = await record(t);
    await seedValues(me, [id], { data: { [field.id]: 'seen' } });
    const store = storeOf(me, ROLE, SCHEMA_WITHOUT);
    await expect(store.getMany(TYPE, [id])).rejects.toThrow(NotFoundError);
    await swept(me, { store });
    expect(await lostOf(me)).toEqual({ [id]: NOW.toISOString() });
    await swept(me, { store, now: inDays(30) });
    expect(await valueRows(me)).toEqual([]);
    expect((await fieldRows(me)).map((row) => row.id)).toEqual([field.id]);
    expect(await markRows(me)).toEqual([{ has_fields: true }]);
  });

  it("fields sweep 8: a colleague's and another tenant's rows on the same records stay as they are", async () => {
    const me = member(t);
    const others = [member(t), member(other, me.userId)];
    const recordIds = ids(3);
    const removedAt = daysAgo(40);
    const all = [me, ...others];
    for (const desk of all) {
      const field = await addField(desk);
      await removeField(desk.t.db, desk.actor, desk.who, { id: field.id }, removedAt);
      await seedValues(desk, recordIds.slice(0, 2), { lostSince: daysAgo(40) });
      await seedValues(desk, recordIds.slice(2), { data: { [field.id]: 'seen' } });
    }
    const was = await Promise.all(
      others.map(async (d) => [await wholeRows(d), await fieldRows(d)]),
    );
    await swept(me, { store: NOTHING });
    expect(await valueRows(me)).toEqual([]);
    expect(await fieldRows(me)).toEqual([]);
    const is = await Promise.all(others.map(async (d) => [await wholeRows(d), await fieldRows(d)]));
    expect(is).toEqual(was);
  });
});

describe('the look right before the deletion', () => {
  it('fields sweep 9: a record back between the note and the second look is cleared, not deleted', async () => {
    const me = member(t);
    const [back, gone] = ids(2) as [string, string];
    await seedValues(me, [back, gone], { lostSince: daysAgo(40) });
    const fresh = sees(accessOf(allBut(gone)));
    expect((await swept(me, { store: NOTHING, fresh })).batches).toEqual([
      { did: 'mark', rows: 1 },
      { did: 'delete', rows: 1 },
    ]);
    expect(await lostOf(me)).toEqual({ [back]: null });
    expect(fresh.asked).toBe(1);
  });

  it('fields sweep 10: a role returned after the first look: cleared, nothing deleted', async () => {
    const me = member(t);
    const id = await record(t);
    await seedValues(me, [id], { lostSince: daysAgo(40) });
    const store = storeOf(me, ROLE_WITHOUT);
    const fresh = sees(accessOf(storeOf(me)));
    expect((await swept(me, { store, fresh })).batches).toEqual([{ did: 'mark', rows: 1 }]);
    expect(await lostOf(me)).toEqual({ [id]: null });
  });

  it.each([
    ['nobody', sees(null)],
    [
      'an error',
      async () => {
        throw new Error('the roles cannot be read');
      },
    ],
    ['no configuration', sees(accessOf(NOTHING, 0))],
  ] as [string, AccessNow][])(
    'fields sweep 11: the access asked anew answers %s: it throws and nothing is deleted',
    async (_, fresh) => {
      const me = member(t);
      const recordIds = ids(3);
      await seedValues(me, recordIds, { lostSince: daysAgo(40) });
      const field = await addField(me);
      await removeField(t.db, me.actor, me.who, { id: field.id }, daysAgo(40));
      const was = await wholeRows(me);
      const { answer, error, batches } = await swept(me, { store: NOTHING, fresh });
      expect(error).toBeInstanceOf(Error);
      expect(String(error)).not.toMatch(/[0-9a-f]{8}-/);
      expect([answer, batches]).toEqual([undefined, []]);
      expect(await wholeRows(me)).toEqual(was);
      expect(await fieldRows(me)).toHaveLength(1);
    },
  );

  it('fields sweep 12: it is asked once for many batches, and not at all without a row to delete', async () => {
    const me = member(t);
    await seedValues(me, ids(450), { lostSince: daysAgo(29) });
    const field = await addField(me);
    await removeField(t.db, me.actor, me.who, { id: field.id }, daysAgo(40));
    const fresh = sees(accessOf(NOTHING));
    // A removed field is no question of reach.
    expect((await swept(me, { store: NOTHING, fresh })).batches).toEqual([
      { did: 'delete', rows: 1 },
    ]);
    expect(fresh.asked).toBe(0);
    const { batches } = await swept(me, { store: NOTHING, fresh, now: inDays(1) });
    expect(batches.map(({ rows }) => rows)).toEqual([200, 200, 50]);
    expect(fresh.asked).toBe(1);
  });

  it('fields sweep 13: a value the user writes between the second look and the batch stays', async () => {
    const me = member(t);
    const field = await addField(me);
    const [written, gone] = [await record(t), await record(t)];
    await seedValues(me, [written, gone], { lostSince: daysAgo(40) });
    let once = true;
    const before = async () => {
      if (once) await valuesOf(me).set(TYPE, written, { [field.id]: 'new' });
      once = false;
    };
    expect((await swept(me, { store: NOTHING, before })).batches).toEqual([
      { did: 'delete', rows: 1 },
    ]);
    const [row, ...rest] = await valueRows(me);
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ record_id: written, lost_since: null });
    expect(row?.data[field.id]).toBe('new');
  });

  it('fields sweep 14: who is erased between the look and the batch gets no row back', async () => {
    for (const lostSince of [null, daysAgo(40)]) {
      const me = member(t);
      await seedValues(me, ids(2), { lostSince });
      const before = () => forgetPersonal(t.tenantId, me.userId, { parts: FIELDS_PART });
      const { answer, error, batches } = await swept(me, { store: NOTHING, before });
      expect([answer, error, batches]).toEqual([undefined, undefined, []]);
      expect(await valueRows(me)).toEqual([]);
      expect(await markRows(me)).toEqual([]);
    }
  });
});

describe('orders of sweeps', () => {
  it('fields sweep 35: what another sweep noted between the look and the batch keeps its date', async () => {
    const me = member(t);
    const [id] = ids(1) as [string];
    await seedValues(me, [id]);
    const before = () => swept(me, { store: NOTHING, now: daysAgo(1) });
    expect((await swept(me, { store: NOTHING, before })).batches).toEqual([]);
    expect(await lostOf(me)).toEqual({ [id]: daysAgo(1).toISOString() });
  });

  it('fields sweep 36: found in reach, then noted again on an older role: 30 whole days from then', async () => {
    const me = member(t);
    const [id] = ids(1) as [string];
    await seedValues(me, [id], { lostSince: daysAgo(40) });
    const later = (days: number) => new Date(inDays(days).getTime() + 1000);
    // The role came back: the question asked anew sees it, the run a second later does not yet.
    const fresh = sees(accessOf(allBut()));
    expect((await swept(me, { store: NOTHING, fresh })).batches).toEqual([
      { did: 'mark', rows: 1 },
    ]);
    await swept(me, { store: NOTHING, fresh, now: later(0) });
    expect(await lostOf(me)).toEqual({ [id]: later(0).toISOString() });
    // And it is taken away for good, before any sweep looks again.
    for (const now of [inDays(1), inDays(29), inDays(30)]) {
      expect((await swept(me, { store: NOTHING, now })).batches).toEqual([]);
    }
    expect((await swept(me, { store: NOTHING, now: later(30) })).batches).toEqual([
      { did: 'delete', rows: 1 },
    ]);
  });
});

describe('one order of locks', () => {
  it('fields sweep 34: a page with one record back and one lost locks both by record id, not the one back first', async () => {
    const me = member(t);
    const [low, high] = ids(2) as [string, string];
    await seedValues(me, [low]);
    await seedValues(me, [high], { lostSince: daysAgo(3) });
    await withConn('migrator', 'tenant', async (c) => {
      const lock = (id: string) =>
        c.query(
          `select 1 from tenant.personal_values
            where tenant_id = $1::uuid and user_id = $2::uuid and record_id = $3::uuid
              for update nowait`,
          [t.tenantId, me.userId, id],
        );
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await lock(low);
      const sweep = swept(me, { store: allBut(low) });
      let waits = false;
      for (let i = 0; i < 200 && !waits; i += 1) {
        await pause(25);
        const waiting = await c.query(
          'select 1 from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))',
        );
        waits = waiting.length > 0;
      }
      // Whoever goes by the same order finds the later row free; held already, both would wait.
      const next = await lock(high).then(
        () => 'free',
        () => 'held',
      );
      await c.query('rollback');
      expect((await sweep).batches).toEqual([{ did: 'mark', rows: 2 }]);
      expect([waits, next]).toEqual([true, 'free']);
    });
    expect(await lostOf(me)).toEqual({ [low]: NOW.toISOString(), [high]: null });
  });
});

describe('an error is never out of reach', () => {
  it('fields sweep 15: getMany fails on the second page: nothing of it is noted, nothing is deleted', async () => {
    const me = member(t);
    const [first, second] = [ids(200), ids(200)];
    await seedValues(me, first, { lostSince: daysAgo(40) });
    // Ids of one run are in order, so the second lot stands on the second page.
    await seedValues(me, second);
    const [back] = first as [string];
    let page = 0;
    const store: Store = {
      getMany: async () => {
        page += 1;
        if (page === 2) throw new Error('the database does not answer');
        return [{ id: back }] as never;
      },
    };
    const fresh = sees(accessOf(NOTHING));
    const { error, batches } = await swept(me, { store, fresh });
    expect(String(error)).toContain('does not answer');
    // What the first page found in reach is kept as found: its old date is gone.
    expect(batches).toEqual([{ did: 'mark', rows: 1 }]);
    const lost = await lostOf(me);
    expect(Object.keys(lost)).toHaveLength(400);
    expect(lost[back]).toBeNull();
    expect(second.map((id) => lost[id])).toEqual(second.map(() => null));
    expect(fresh.asked).toBe(0);
  });

  it('fields sweep 16: getMany of the access asked anew fails: that batch is not deleted', async () => {
    const me = member(t);
    await seedValues(me, ids(300), { lostSince: daysAgo(40) });
    let page = 0;
    const store: Store = {
      getMany: async () => {
        page += 1;
        if (page === 2) throw new Error('the database does not answer');
        return [];
      },
    };
    const { error, batches } = await swept(me, { store: NOTHING, fresh: sees(accessOf(store)) });
    expect(String(error)).toContain('does not answer');
    expect(batches).toEqual([{ did: 'delete', rows: 200 }]);
    expect(await valueRows(me)).toHaveLength(100);
  });
});

describe('removed fields', () => {
  it('fields sweep 17: a field removed 30 days ago goes with its values on 1,200 records, by at most 500 rows', async () => {
    const me = member(t);
    const [old, live] = [await addField(me), await addField(me)];
    await removeField(t.db, me.actor, me.who, { id: old.id }, daysAgo(DAYS));
    const [alone, shared, untouched] = [ids(700), ids(500), ids(3)];
    await seedValues(me, alone, { data: { [old.id]: 'a' } });
    await seedValues(me, shared, { data: { [old.id]: 'a', [live.id]: 'b' } });
    await seedValues(me, untouched, { data: { [live.id]: 'c' } });
    const { answer, batches } = await swept(me, { store: allBut() });
    expect(answer).toBeUndefined();
    // The field goes in the last batch, with the rest of its values.
    expect(batches).toEqual([500, 500, 201].map((rows) => ({ did: 'delete', rows })));
    const rows = await valueRows(me);
    expect(rows).toHaveLength(503);
    const kept = new Set(rows.map((row) => JSON.stringify(row.data)));
    expect(kept).toEqual(
      new Set([JSON.stringify({ [live.id]: 'b' }), JSON.stringify({ [live.id]: 'c' })]),
    );
    expect((await fieldRows(me)).map((row) => row.id)).toEqual([live.id]);
  });

  it('fields sweep 18: exactly 500 values: the field stays until the batch behind them', async () => {
    const me = member(t);
    const old = await addField(me);
    await removeField(t.db, me.actor, me.who, { id: old.id }, daysAgo(DAYS));
    await seedValues(me, ids(500), { data: { [old.id]: 'a' } });
    const { batches } = await swept(me, { store: allBut() });
    expect(batches.map(({ rows }) => rows)).toEqual([500, 1]);
    expect(await fieldRows(me)).toEqual([]);
    expect(await markRows(me)).toEqual([{ has_fields: false }]);
  });

  it('fields sweep 19: a field taken back one day before stays with its values', async () => {
    const me = member(t);
    const field = await addField(me);
    const [id] = ids(1) as [string];
    await seedValues(me, [id], { data: { [field.id]: 'mine' } });
    await removeField(t.db, me.actor, me.who, { id: field.id }, daysAgo(DAYS));
    await swept(me, { store: allBut(), now: daysAgo(1) });
    await restoreField(t.db, me.actor, me.who, { id: field.id }, daysAgo(1));
    expect((await swept(me, { store: allBut(), now: inDays(9) })).batches).toEqual([]);
    expect((await valueRows(me)).map((row) => row.data)).toEqual([{ [field.id]: 'mine' }]);
    const [live] = await t.db.read((tx) => ownFields(tx, me.who));
    expect(live?.id).toBe(field.id);
  });

  it('fields sweep 20: a field taken back between the look and its batch stays with its values', async () => {
    const me = member(t);
    const field = await addField(me);
    await seedValues(me, ids(2), { data: { [field.id]: 'mine' } });
    await removeField(t.db, me.actor, me.who, { id: field.id }, daysAgo(DAYS));
    // The clock of the request is a second behind the one of the sweep.
    const before = () =>
      restoreField(t.db, me.actor, me.who, { id: field.id }, new Date(NOW.getTime() - 1000));
    expect((await swept(me, { store: allBut(), before })).batches).toEqual([]);
    expect(await valueRows(me)).toHaveLength(2);
    expect((await fieldRows(me))[0]?.removed_at).toBeNull();
  });

  it('fields sweep 21: the mark is on while a removed field is kept, and off when nothing is left', async () => {
    const me = member(t);
    const field = await addField(me);
    await removeField(t.db, me.actor, me.who, { id: field.id }, daysAgo(10));
    await seedValues(me, ids(1), { lostSince: daysAgo(40) });
    await swept(me, { store: NOTHING });
    expect(await valueRows(me)).toEqual([]);
    expect(await markRows(me)).toEqual([{ has_fields: true }]);
    await swept(me, { store: NOTHING, now: inDays(20) });
    expect(await fieldRows(me)).toEqual([]);
    expect(await markRows(me)).toEqual([{ has_fields: false }]);
  });

  it('fields sweep 22: a value alone keeps the mark, and the last one takes it off', async () => {
    const me = member(t);
    const [kept, gone] = ids(2) as [string, string];
    await seedValues(me, [kept], { lostSince: daysAgo(20) });
    await seedValues(me, [gone], { lostSince: daysAgo(40) });
    await swept(me, { store: NOTHING });
    expect(await markRows(me)).toEqual([{ has_fields: true }]);
    await swept(me, { store: NOTHING, now: inDays(10) });
    expect(await markRows(me)).toEqual([{ has_fields: false }]);
  });
});

describe('the time and the end', () => {
  it('fields sweep 23: the time over before anything was written is `time`, wherever it ends', async () => {
    const me = member(t);
    await seedValues(me, ids(201), { lostSince: daysAgo(40) });
    const fresh = sees(accessOf(NOTHING));
    const early = await swept(me, { store: NOTHING, fresh, until: Date.now() - 1 });
    expect(early).toEqual({ answer: { time: true }, error: undefined, batches: [] });
    // Behind the first page, and behind the last one: nothing is deleted either way.
    for (const pages of [1, 2]) {
      const until = Date.now() + 1500;
      let page = 0;
      const store: Store = {
        getMany: async () => {
          page += 1;
          if (page === pages) await pause(until - Date.now() + 5);
          return [];
        },
      };
      const late = await swept(me, { store, fresh, until });
      expect(late).toEqual({ answer: { time: true }, error: undefined, batches: [] });
      expect(page).toBe(pages);
    }
    expect(fresh.asked).toBe(0);
    expect(await valueRows(me)).toHaveLength(201);
  });

  it('fields sweep 24: the time over behind a batch is `again`, and the next sweep ends it', async () => {
    const me = member(t);
    await seedValues(me, ids(201), { lostSince: daysAgo(40) });
    const until = Date.now() + 1500;
    const before = () => pause(until - Date.now() + 5);
    const first = await swept(me, { store: NOTHING, before, until });
    expect(first.answer).toEqual({ again: true });
    expect(first.batches).toEqual([{ did: 'delete', rows: 200 }]);
    const second = await swept(me, { store: NOTHING });
    expect(second.answer).toBeUndefined();
    expect(second.batches).toEqual([{ did: 'delete', rows: 1 }]);
  });

  it('fields sweep 25: a sweep that was cut off throws and writes nothing', async () => {
    const me = member(t);
    await seedValues(me, ids(2), { lostSince: daysAgo(40) });
    const { error, batches } = await swept(me, {
      store: NOTHING,
      signal: AbortSignal.abort(new Error('cut off')),
    });
    expect(String(error)).toContain('cut off');
    expect(batches).toEqual([]);
    expect(await valueRows(me)).toHaveLength(2);
  });

  it('fields sweep 26: two sweeps at once, and the user beside them, end as one', async () => {
    const me = member(t);
    const field = await addField(me);
    const old = await addField(me);
    await removeField(t.db, me.actor, me.who, { id: old.id }, daysAgo(40));
    const mine = await record(t);
    const [lost, both] = [ids(300), ids(300)];
    await seedValues(me, lost, { lostSince: daysAgo(40) });
    await seedValues(me, both, { data: { [old.id]: 'a', [field.id]: 'b' } });
    const store = allBut(...lost);
    const work = [
      swept(me, { store }),
      swept(me, { store }),
      (async () => {
        for (const n of [1, 2, 3, 4, 5]) await valuesOf(me).set(TYPE, mine, { [field.id]: `${n}` });
      })(),
    ];
    for (const done of await Promise.all(work)) if (done) expect(done.error).toBeUndefined();
    const rows = await valueRows(me);
    expect(rows).toHaveLength(301);
    expect(rows.every((row) => Object.keys(row.data).join() === field.id)).toBe(true);
    expect((await fieldRows(me)).map((row) => row.id)).toEqual([field.id]);
  });

  it('fields sweep 27: no trace names the user, a type, a record or a field', async () => {
    const quiet = await ownTenant();
    const me = member(quiet);
    const old = newId();
    const recordIds = ids(3);
    await seedValues(me, recordIds.slice(0, 1), { data: { [old]: 'secret' } });
    await seedValues(me, recordIds.slice(1), { lostSince: daysAgo(40) });
    await swept(me, { store: NOTHING });
    const said = await logText(quiet);
    expect(said).toContain('personal.swept');
    for (const secret of [me.userId, TYPE, old, 'secret', ...recordIds]) {
      expect(said).not.toContain(secret);
    }
    expect(await feedOf({ ...quiet, member: '' })).toEqual([]);
  });
});

// ---- whole runs, by the real queue, the real runner and the real access

describe('whole runs', () => {
  const actor = { userId: null, staffId: null, requestId: 'fields-sweep-tests' };
  const parts = [fieldsPart];
  let w: Workspace;
  let crm: SweepTenant;
  let desk: Desk;
  let schema: Recipient['access']['schema'];
  beforeAll(async () => {
    w = await crmWorkspace();
    crm = { tenantId: w.tenantId, db: w.db, member: w.mover.userId };
    desk = member(crm, w.mover.userId);
    const access = await recipientAccess(w.db, w.tenantId, w.mover.userId, newId());
    schema = (access as Recipient).access.schema;
  }, 120_000);

  /** The desk with nothing of its own, and its user never swept. */
  async function anew(): Promise<void> {
    for (const table of ['personal_values', 'personal_fields', 'personal_users']) {
      await sql(
        desk.t,
        `delete from tenant.${table} where tenant_id = $1::uuid and user_id = $2::uuid`,
        [w.tenantId, desk.userId],
      );
    }
    await seedUsers(crm, [desk.userId]);
  }
  const deal = async (deletedAt: Date | null = null) =>
    (await insertRawRecord(w.db, DEAL, {}, { schema, deletedAt: deletedAt?.toISOString() ?? null }))
      .id;
  const sweptAt = async () => (await stateOf(crm))[desk.userId]?.sweptAt;
  /** The part with something of its input or its question changed. */
  const partWith = (
    over: (input: { access: Recipient }) => object,
    accessNow?: AccessNow,
  ): PersonalPartEntry => ({
    ...fieldsPart,
    sweep: (input) => sweepFields({ ...input, ...over(input) }, accessNow),
  });

  it('fields sweep 28: a role given back meanwhile, by the real access over warm shared caches: nothing deleted', async () => {
    // Somebody whose roles nobody asked for yet, so that the shared cache is this case's own.
    const [userId] = (await addMembers(crm, 1)) as [string];
    const me = member(crm, userId);
    await seedUsers(crm, [userId]);
    const [seen, gone] = [await deal(), await deal(daysAgo(40))];
    await seedValues(me, [seen, gone], { typeId: DEAL, lostSince: daysAgo(40) });
    // The shared cache learns that the member has no role, and keeps it for 30 seconds.
    const cold = await recipientAccess(w.db, w.tenantId, userId, newId());
    expect(await cold?.store.getMany(DEAL, [seen])).toEqual([]);
    await setUserRoles(w.db, actor, userId, [ROLE_IDS.viewer]);
    const warm = await recipientAccess(w.db, w.tenantId, userId, newId());
    expect(await warm?.store.getMany(DEAL, [seen])).toEqual([]);
    // The clear, the deletion of what is gone for good, and the stamp.
    expect(await runSweep(crm, { parts })).toMatchObject({ outcome: 'done', commits: 3 });
    expect(await lostOf(me)).toEqual({ [seen]: null });
    expect((await stateOf(crm))[userId]?.sweptAt).toBe(NOW.toISOString());
  });

  it('fields sweep 29: an error of the store or of the question: the user is not stamped and the run throws', async () => {
    const broken: Store = {
      getMany: async () => {
        throw new Error('the database does not answer');
      },
    };
    for (const part of [
      partWith(({ access }) => ({ access: { ...access, store: broken } })),
      partWith(() => ({}), sees(null)),
      partWith(() => ({}), sees(accessOf(NOTHING, 0))),
    ]) {
      await anew();
      await seedValues(desk, [await deal(daysAgo(40))], {
        typeId: DEAL,
        lostSince: daysAgo(40),
      });
      quietly();
      expect(await runSweep(crm, { parts: [part] })).toMatchObject({
        outcome: 'failed',
        commits: 0,
      });
      expect(await valueRows(desk)).toHaveLength(1);
      expect(await sweptAt()).toBeNull();
      expect(await runSweep(crm, { parts })).toMatchObject({ outcome: 'done', commits: 2 });
      expect(await valueRows(desk)).toEqual([]);
    }
  });

  it('fields sweep 30: a configuration that cannot be read, or none, notes nothing', async () => {
    const [unread, none] = [await sweepTenant(), await sweepTenant({ setUp: false })];
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [unread.tenantId]);
      await c.query(
        `update tenant.config_versions set pins = $2::jsonb where tenant_id = $1::uuid`,
        [unread.tenantId, JSON.stringify([{ templateId: newId(), version: 9 }])],
      );
      await c.query('commit');
    });
    quietly();
    for (const [tenant, outcome] of [
      [unread, 'failed'],
      [none, 'done'],
    ] as const) {
      const me = member(tenant, tenant.member);
      await seedUsers(tenant, [tenant.member]);
      await seedValues(me, ids(1));
      await seedValues(me, ids(1), { lostSince: daysAgo(40) });
      const was = await wholeRows(me);
      expect(await runSweep(tenant, { parts })).toMatchObject({ outcome, commits: 0 });
      expect(await wholeRows(me)).toEqual(was);
      expect((await stateOf(tenant))[tenant.member]?.sweptAt).toBeNull();
    }
  });

  it('fields sweep 31: `time` ends the run by a throw and stamps nobody, `again` goes on in the next', async () => {
    await anew();
    await seedValues(desk, ids(201), { typeId: DEAL, lostSince: daysAgo(40) });
    quietly();
    const over = partWith(() => ({ until: Date.now() - 1 }));
    expect(await runSweep(crm, { parts: [over] })).toMatchObject({ outcome: 'failed', commits: 0 });
    expect(await sweptAt()).toBeNull();
    // The time is over behind the first batch.
    const short: PersonalPartEntry = {
      ...fieldsPart,
      sweep: (input) => {
        const until = Date.now() + 1500;
        const commit: typeof input.commit = async (change) => {
          const result = await input.commit(change);
          await pause(until - Date.now() + 5);
          return result;
        };
        return sweepFields({ ...input, until, commit });
      },
    };
    expect(await runSweep(crm, { parts: [short] })).toMatchObject({ outcome: 'again', commits: 1 });
    expect(await valueRows(desk)).toHaveLength(1);
    expect(await sweptAt()).toBeNull();
    expect(await runSweep(crm, { parts })).toMatchObject({ outcome: 'done' });
    expect(await valueRows(desk)).toEqual([]);
    expect(await sweptAt()).toBe(NOW.toISOString());
  });

  it('fields sweep 32: killed after each change and run again, it ends as an undisturbed run', async () => {
    const [kept, back] = [await deal(), await deal()];
    const [lost, due] = [await deal(daysAgo(1)), await deal(daysAgo(40))];
    const names = { [kept]: 'kept', [back]: 'back', [lost]: 'lost', [due]: 'due' };
    const missing = newId();
    const setUp = async () => {
      await anew();
      const [live, old] = [
        await addField(desk, { typeId: DEAL, label: 'live' }),
        await addField(desk, { typeId: DEAL, label: 'old' }),
      ];
      await removeField(w.db, desk.actor, desk.who, { id: old.id }, daysAgo(40));
      const data = { [live.id]: 'a', [old.id]: 'b' };
      await seedValues(desk, [kept, lost], { typeId: DEAL, data });
      await seedValues(desk, [back, due], { typeId: DEAL, data, lostSince: daysAgo(40) });
      await seedValues(desk, [newId()], { typeId: missing, data, lostSince: daysAgo(40) });
      return async () => ({
        values: (await valueRows(desk))
          .map((row) => [
            names[row.record_id],
            row.lost_since?.toISOString() ?? null,
            Object.keys(row.data).map((id) => (id === live.id ? 'live' : 'old')),
          ])
          .sort(),
        fields: (await fieldRows(desk)).map((row) => row.label),
        marks: await markRows(desk),
        sweptAt: await sweptAt(),
      });
    };
    const calm = await setUp();
    const { outcome, commits } = await runSweep(crm, { parts });
    expect(outcome).toBe('done');
    const end = await calm();
    expect(end).toEqual({
      values: [
        ['back', null, ['live']],
        ['kept', null, ['live']],
        ['lost', NOW.toISOString(), ['live']],
      ],
      fields: ['live'],
      marks: [{ has_fields: true }],
      sweptAt: NOW.toISOString(),
    });
    // The note, the two deletions (each of its own type), the field, the stamp.
    expect(commits).toBe(5);
    quietly();
    for (let killAfter = 1; killAfter <= commits; killAfter += 1) {
      const state = await setUp();
      expect(await runSweep(crm, { parts, killAfter })).toMatchObject({ outcome: 'failed' });
      expect((await runSweep(crm, { parts })).outcome, `${killAfter}`).toBe('done');
      expect(await state(), `${killAfter}`).toEqual(end);
    }
    for (const row of await auditOf(crm)) {
      if (row.object_id !== 'sweep') continue;
      expect(JSON.stringify(row)).not.toContain(desk.userId);
    }
  }, 120_000);

  it('fields sweep 33: the parts of the product hold this sweep, and it clears 1,000 real records', async () => {
    await anew();
    const rows = await insertRawRecords(
      w.db,
      DEAL,
      Array.from({ length: 1000 }, () => ({ values: {} })),
      schema,
    );
    await seedValues(
      desk,
      rows.map((row) => row.id),
      { typeId: DEAL, lostSince: daysAgo(45) },
    );
    expect(await runSweep(crm)).toMatchObject({ outcome: 'done', commits: 6 });
    const lost = Object.values(await lostOf(desk));
    expect(lost).toHaveLength(1000);
    expect(new Set(lost)).toEqual(new Set([null]));
  });
});
