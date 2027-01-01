// The change feed permission matrix of part 06, track T06A (docs/design/part-06.md 2.5 and 5.1,
// "K2"; docs/contracts/permissions.md §5.2; KPI K2 beside the frozen `../contract/matrix.test.ts`).
// The feed names a record type only to a caller whose policy allows `read` on it, and only the ids
// that `getMany` of the caller's own store returned; it says `partial` when a changed id was not
// returned. The cases are the read rule {allowed, condition true for the record, condition false
// for the record, denied} by the change {created, updated, deleted} by the storage setting, plus a
// subject row for user X, seen by X and not by Y. Roles go through `buildAccessPolicy`, stores
// through `createRecordStore`, other users' records through a `systemPolicy()` store; the change
// rows are the ones the write path wrote, read back with `readChanges`, and `visibleChanges` (the
// server's own filter) is called with the case's store. Nothing is stubbed.
import { type FeedRow, getTenantDb, readChanges, type TenantDb, type TestTenant } from '@erp/db';
import {
  createTestTenant,
  HORIZON_CASE_MS,
  purgeTenant,
  waitForHorizonPast,
} from '@erp/db/testing';
import { type AccessRule, createRecordStore, ForbiddenError, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type HeldConn, heldConn } from '../../../db/test/held-conn.ts';
import { type FeedCaller, visibleChanges } from '../../../server/src/feed/filter.ts';
import { buildAccessPolicy, type RoleDef } from '../../src/index.ts';
import {
  ALLOW,
  actorOf,
  eq,
  fieldId,
  OTHER,
  STORAGES,
  sampleType,
  USER,
  when,
} from '../contract/support.ts';

/** The record's `email`; the condition of a rule compares it with one of these. */
const SEEN = 'seen@example.com';
const ELSEWHERE = 'elsewhere@example.com';

const READ_RULES = ['allowed', 'condition true', 'condition false', 'denied'] as const;
type ReadRule = (typeof READ_RULES)[number];
const CHANGES = ['created', 'updated', 'deleted'] as const;
type ChangeKind = (typeof CHANGES)[number];

/** Whether the rule lets the user read the case's live record (its `email` is `SEEN`). */
const READS: Record<ReadRule, boolean> = {
  allowed: true,
  'condition true': true,
  'condition false': false,
  denied: false,
};

const CASES = READ_RULES.flatMap((rule) => CHANGES.map((change) => ({ rule, change })));

it('the matrix of part 06a has at least 24 cases (design part 06, section 5.1)', () => {
  expect(STORAGES.length * CASES.length).toBeGreaterThanOrEqual(24);
});

describe.each(STORAGES)('change feed permission matrix of part 06a on %s storage', (storage) => {
  const type = sampleType(storage);
  const typeId = type.id;
  const schema = { types: [type] };
  const email = fieldId(type, 'email');
  let tenant: TestTenant;
  let db: TenantDb;
  let conn: HeldConn;
  /** The record of each change, written by another user. */
  const recordOf = {} as Record<ChangeKind, string>;
  /** Every change row of the tenant, as the write path wrote them. */
  let rows: FeedRow[] = [];

  /** The one role of a case: its read rule on the type, nothing else. */
  const roleOf = (rule: ReadRule): RoleDef => {
    const reads: Record<ReadRule, AccessRule | undefined> = {
      allowed: ALLOW,
      'condition true': when(eq(email, { value: SEEN })),
      'condition false': when(eq(email, { value: ELSEWHERE })),
      denied: undefined,
    };
    const read = reads[rule];
    return {
      id: '0190d600-0000-7000-8000-00000000c601',
      grants: {},
      rules: read ? { [typeId]: { read } } : {},
    };
  };
  /** The caller `userId` with the role of `rule`: their schema, policy and own store. */
  const callerAs = (rule: ReadRule, userId = USER): FeedCaller & { store: RecordStore } => {
    const policy = buildAccessPolicy([roleOf(rule)], { id: userId });
    return {
      schema,
      policy,
      store: createRecordStore({ db, schema, policy, actor: actorOf(userId) }),
      userId,
    };
  };
  /** The store of another user that reads and writes everything. */
  const sys = (): RecordStore =>
    createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(OTHER) });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    conn = heldConn('client', tenant.target);
    const store = sys();
    for (const change of CHANGES) {
      const row = await store.create(typeId, { values: { [email]: SEEN } });
      recordOf[change] = row.id;
      if (change === 'updated') {
        await store.update(typeId, row.id, { expectedVersion: 1, values: { [email]: SEEN } });
      }
      if (change === 'deleted') await store.remove(typeId, row.id, { expectedVersion: 1 });
    }
    // Two subject rows: one for USER alone, one for every member.
    const txid = await conn.run(async (q) => {
      await q.query('begin');
      try {
        await q.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
        await q.query(
          `insert into tenant.change_log (tenant_id, id, subject, user_id, kind)
           values ($1::uuid, gen_random_uuid(), 'inbox', $2::uuid, 'subject'),
                  ($1::uuid, gen_random_uuid(), 'bell', null, 'subject')`,
          [tenant.tenantId, USER],
        );
        const [row] = await q.query<{ txid: string }>('select pg_current_xact_id()::text as txid');
        await q.query('commit');
        return BigInt(String(row?.txid));
      } catch (error) {
        await q.query('rollback');
        throw error;
      }
    });
    // Another file's open transaction may hold the horizon back: wait until it passed the writes.
    await waitForHorizonPast(tenant.databaseId, txid);
    // The tenant is new: every row of it from transaction 0 on is one of these.
    const read = await db.read((tx) => readChanges(tx, 0n));
    expect(read.overflow).toBe(false);
    rows = read.rows;
  }, HORIZON_CASE_MS);
  afterAll(async () => {
    conn.close();
    await purgeTenant(tenant.tenantId);
  });

  /** Whether the store answers `get` for the record; a refusal of the whole type is "no". */
  async function answers(store: RecordStore, recordId: string): Promise<boolean> {
    try {
      return (await store.get(typeId, recordId)) !== null;
    } catch (error) {
      if (error instanceof ForbiddenError) return false;
      throw error;
    }
  }

  it.each(CASES)('read rule $rule, $change', async ({ rule, change }) => {
    const recordId = recordOf[change];
    const caseRows = rows.filter((r) => r.recordId === recordId);
    // The write path wrote one row per write of the record.
    expect(caseRows.map((r) => r.kind)).toEqual(
      change === 'created' ? ['created'] : ['created', change],
    );
    const caller = callerAs(rule);
    // The policy is real: the role's read rule decides what the store answers.
    expect(await answers(caller.store, recordId), 'store.get answers').toBe(
      change !== 'deleted' && READS[rule],
    );

    const seen = await visibleChanges(caseRows, caller);
    expect(seen.all).toBe(false);
    expect(seen.subjects).toEqual([]);
    if (rule === 'denied') {
      // A type the caller may not read is not named at all.
      expect(seen.types).toEqual([]);
      return;
    }
    if (rule === 'condition false' || change === 'deleted') {
      // The type changed, but no id the caller could see: no id, and the list is not complete.
      expect(seen.types).toEqual([{ typeId, ids: [], partial: true }]);
      return;
    }
    expect(seen.types).toEqual([{ typeId, ids: [recordId], partial: false }]);
  });

  it.each(['allowed', 'denied'] as const)(
    'read rule %s: a subject row for user X is listed for X and not for user Y',
    async (rule) => {
      const subjectRows = rows.filter((r) => r.subject !== null);
      expect(subjectRows).toHaveLength(2);
      const x = await visibleChanges(subjectRows, callerAs(rule, USER));
      const y = await visibleChanges(subjectRows, callerAs(rule, OTHER));
      expect(x).toEqual({ all: false, types: [], subjects: ['bell', 'inbox'] });
      expect(y).toEqual({ all: false, types: [], subjects: ['bell'] });
    },
  );
});
