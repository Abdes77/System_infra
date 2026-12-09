// K1, the attack cases of the record store (docs/design/part-03.md section 5), tenant A's user
// against tenant B's data and, for case 10, one user of A against another. Each case has a control
// that shows the same request or job does its work where it belongs, so a refusal or an unchanged
// row is the boundary's and not a broken input's. The numbers are those of the design; the file
// cases (2 for attachments, 4, 6, 9, 11 and case 7 for the file jobs) are added by T03S21.
import './faults.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Change, commitChange, getTenantDb, type Json, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { reconcileFieldSettings } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  FIELDS_RECONCILE_JOB,
  LINKS_APPLY_JOB,
  NUMBER_FILL_JOB,
  UNIQUE_BUILD_JOB,
} from '../../src/jobs/record-jobs.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import { type Answer, type CallOptions, callAs, sentIds } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type Tenant, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

// The jobs of the world (invitation mails among them) run in cases 7 and 8.
process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-k1-part03-'));
delete process.env.RESEND_API_KEY;

const app = testApp();
let w: World;
/** The member of both tenants, signed in on B's host. */
let dualOnB: TestSession;
/** A member of A other than the owner, signed in on A's host. */
let memberOfA: TestSession;

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface ErrorBody {
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  w = await createWorld(app);
  dualOnB = await signInAs(w.dual.email, w.b.ids.host);
  memberOfA = await signInAs(w.a.memberEmail, w.a.ids.host);
  // The unique field `x_code` is enforced in both tenants, as right after a publish: the state
  // row is `building` and every save is checked; the build job has not run.
  for (const t of [w.a, w.b]) {
    await reconcileFieldSettings({ db: t.db, schema: await defaultSchemaOf(t.ids.tenantId) });
  }
}, 240_000);

afterAll(async () => {
  await closeJobsHarness();
  const ids = [w.a.ids.tenantId, w.b.ids.tenantId];
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await conn.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 30_000);

const asA = (): CallOptions => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const asB = (): CallOptions => ({ host: w.b.ids.host, cookie: w.b.owner.cookie });
const shown = (answer: Answer) => JSON.stringify(answer.data);
const call = (who: CallOptions, path: string, input?: unknown) => callAs(app, who, path, input);

/** The answer's data, after asserting it is a 200. */
function ok<T = Row>(answer: Answer): T {
  expect(answer.status, shown(answer)).toBe(200);
  return answer.data as T;
}
/** The error body of a refusal with `status`. */
function refused(answer: Answer, status: number): ErrorBody {
  expect(answer.status, shown(answer)).toBe(status);
  return answer.data as ErrorBody;
}

/** `records.get` found no record: `200` with `null` (which `callAs` reads as `{ json: null }`). */
function expectNoRecord(answer: Answer): void {
  expect(answer.status, shown(answer)).toBe(200);
  expect(
    answer.data === null || (answer.data as { json?: unknown }).json === null,
    shown(answer),
  ).toBe(true);
}

const typeId = () => w.shared.sharedTypeId;
/** A record of the shared type, through the API as `who`. */
const create = async (
  who: CallOptions,
  values: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Promise<Row> => ok(await call(who, 'records.create', { typeId: typeId(), values, ...extra }));
const getRow = (who: CallOptions, id: string) => call(who, 'records.get', { typeId: typeId(), id });
const remove = (who: CallOptions, row: Row) =>
  call(who, 'records.remove', { typeId: typeId(), id: row.id, expectedVersion: row.version });

/** Rows of a tenant table, read as the table owner with the tenant set. */
async function rowsOf<T = Record<string, unknown>>(
  t: Tenant,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.ids.tenantId]);
    const rows = (await c.query(sql, params)) as T[];
    await c.query('commit');
    return rows;
  });
}

/** Takes the number of record `id` away, as for a record made before its type had `autoNumber`. */
const unnumber = (t: Tenant, id: string) =>
  rowsOf(t, 'update tenant.records set data = data - $2::text where id = $1::uuid returning 1', [
    id,
    w.shared.numberFieldId,
  ]);

/** Writes the event `topic` with `payload` into tenant `t`, as the client role. */
const writeEventIn = (t: Tenant, topic: string, payload: { [key: string]: Json }) =>
  commitChange(getTenantDb(t.ids.tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'k1part03.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => writeEvent(tx, { topic, payload }),
    audit: () => ({}),
    events: () => [{ topic: 'k1part03.noise', payload: {} }],
  } satisfies Change<unknown>);

/** The state of the unique field `x_code` in a tenant, through `records.uniqueStatus`. */
async function uniqueState(who: CallOptions): Promise<string | undefined> {
  const status = ok<{ fields: { fieldId: string; state: string }[] }>(
    await call(who, 'records.uniqueStatus', { typeId: typeId() }),
  );
  return status.fields.find((f) => f.fieldId === w.shared.uniqueFieldId)?.state;
}

describe('part 03 attacks: the record store', () => {
  it("T03 attack 1: records.history with B's record id is NOT_FOUND and shows nothing of B", async () => {
    const before = await fingerprint(w.b);
    // Control: A's own record has its history, and B's record has one in B.
    const own = ok<{ entries: unknown[] }>(
      await call(asA(), 'records.history', { typeId: typeId(), id: w.a.ids.recordId }),
    );
    expect(own.entries.length).toBeGreaterThan(0);
    const theirs = ok<{ entries: unknown[] }>(
      await call(asB(), 'records.history', { typeId: typeId(), id: w.b.ids.recordId }),
    );
    expect(theirs.entries.length).toBeGreaterThan(0);
    for (const input of [
      { typeId: typeId(), id: w.b.ids.recordId },
      { typeId: typeId(), id: w.b.ids.spareRecordId, limit: 100 },
      { typeId: w.b.ids.typeId, id: w.b.ids.recordId },
    ]) {
      const answer = await call(asA(), 'records.history', input);
      expect(refused(answer, 404).code).toBe('NOT_FOUND');
      expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
    }
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  /**
   * The values of case 2 that name B's records: each is saved by A and must be stored as the id
   * that was sent, resolving to nothing in A. T03S21 adds the `attachment` value naming B's file,
   * whose save is refused with `unknown_file`.
   */
  const foreignValues = () => [
    { field: w.shared.refFieldId, value: w.b.ids.recordId, ids: [w.b.ids.recordId] },
    {
      field: w.shared.multiRefFieldId,
      value: [w.b.ids.recordId, w.b.ids.spareRecordId],
      ids: [w.b.ids.recordId, w.b.ids.spareRecordId],
    },
  ];

  it("T03 attack 2: a reference and a multiReference naming B's record are stored as ids that resolve to nothing; the link rows are A's, no row of B changes", async () => {
    const before = await fingerprint(w.b);
    const foreign = foreignValues();
    const named = [...new Set(foreign.flatMap((f) => f.ids))];
    const values = Object.fromEntries(foreign.map((f) => [f.field, f.value]));
    const input = {
      typeId: typeId(),
      values: { [w.shared.nameFieldId]: 'points at B', ...values },
    };
    const answer = await call(asA(), 'records.create', input);
    const row = ok(answer);
    expect(leaksOf(answer.data, w.b, sentIds(input))).toEqual([]);
    for (const f of foreign) expect(row.values[f.field], f.field).toEqual(f.value);

    // The ids resolve to nothing in A: no label, no record.
    const labels = await call(asA(), 'records.labels', { typeId: typeId(), ids: named });
    expect(labels).toEqual({ status: 200, data: {} });
    for (const id of named) expectNoRecord(await getRow(asA(), id));
    // Control: A's own record has its label.
    const own = await call(asA(), 'records.labels', { typeId: typeId(), ids: [w.a.ids.recordId] });
    expect(Object.keys(own.data as object)).toEqual([w.a.ids.recordId]);

    // One link row per named id, each with A's tenant id; B has no link row of the record.
    const links = await rowsOf<{ tenant_id: string; to_record_id: string }>(
      w.a,
      `select tenant_id::text, to_record_id::text from tenant.record_links
       where from_record_id = $1::uuid order by to_record_id`,
      [row.id],
    );
    expect(links.map((l) => l.to_record_id).sort()).toEqual(foreign.flatMap((f) => f.ids).sort());
    for (const l of links) expect(l.tenant_id).toBe(w.a.ids.tenantId);
    expect(
      await rowsOf(w.b, 'select 1 from tenant.record_links where from_record_id = $1::uuid', [
        row.id,
      ]),
    ).toEqual([]);

    // An update that names B's other record moves A's rows only.
    const moved = ok(
      await call(asA(), 'records.update', {
        typeId: typeId(),
        id: row.id,
        expectedVersion: row.version,
        values: { [w.shared.refFieldId]: w.b.ids.spareRecordId },
      }),
    );
    expect(moved.values[w.shared.refFieldId]).toBe(w.b.ids.spareRecordId);
    const after = await rowsOf<{ tenant_id: string }>(
      w.a,
      `select tenant_id::text from tenant.record_links
       where from_record_id = $1::uuid and field_id = $2::uuid and to_record_id = $3::uuid`,
      [row.id, w.shared.refFieldId, w.b.ids.spareRecordId],
    );
    expect(after).toEqual([{ tenant_id: w.a.ids.tenantId }]);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('T03 attack 3: a commandId that B used writes as new in A and returns nothing of B', async () => {
    // The same user (a member of both tenants), the same action, type and commandId: only the
    // tenant differs.
    const dualOnA = { host: w.a.ids.host, cookie: w.dual.onA.cookie };
    const dualB = { host: w.b.ids.host, cookie: dualOnB.cookie };
    const commandId = newId();
    const theirs = await create(
      dualB,
      { [w.shared.nameFieldId]: `${w.b.sentinel} commanded` },
      { commandId },
    );
    const updateId = newId();
    ok(
      await call(dualB, 'records.update', {
        typeId: typeId(),
        id: theirs.id,
        expectedVersion: theirs.version,
        values: { [w.shared.nameFieldId]: `${w.b.sentinel} commanded again` },
        commandId: updateId,
      }),
    );
    const before = await fingerprint(w.b);

    const input = {
      typeId: typeId(),
      values: { [w.shared.nameFieldId]: 'commanded in A' },
      commandId,
    };
    const first = await call(dualOnA, 'records.create', input);
    const mine = ok(first);
    expect(mine.id).not.toBe(theirs.id);
    expect(mine.values[w.shared.nameFieldId]).toBe('commanded in A');
    expect(leaksOf(first.data, w.b, [commandId])).toEqual([]);
    expect(shown(first)).not.toContain(theirs.id);
    // Control: sent again in A it is A's replay now, the same record and no second write.
    expect(ok(await call(dualOnA, 'records.create', input)).id).toBe(mine.id);
    // B's update commandId on an update in A: a new write, version up by one.
    const updated = await call(dualOnA, 'records.update', {
      typeId: typeId(),
      id: mine.id,
      expectedVersion: mine.version,
      values: { [w.shared.nameFieldId]: 'updated in A' },
      commandId: updateId,
    });
    expect(ok(updated).version).toBe(mine.version + 1);
    expect(leaksOf(updated.data, w.b, [updateId])).toEqual([]);
    expect(shown(updated)).not.toContain(theirs.id);
    // A's command log holds A's two commands, each naming A's record.
    const log = await rowsOf<{ command_id: string; result: unknown }>(
      w.a,
      `select command_id::text, result from tenant.command_log
       where command_id = any($1::uuid[]) order by command_id`,
      [[commandId, updateId]],
    );
    expect(log).toHaveLength(2);
    expect(JSON.stringify(log)).not.toContain(theirs.id);
    expect(JSON.stringify(log)).toContain(mine.id);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('T03 attack 5: the same value in a unique field of A and of B: both saves succeed', async () => {
    const field = w.shared.uniqueFieldId;
    const notUnique = [{ path: field, code: 'not_unique' }];
    // Enforced in both tenants: a second record with a value the tenant holds is refused.
    expect(await uniqueState(asA())).toBe('building');
    expect(await uniqueState(asB())).toBe('building');
    const first = `code ${newId()}`;
    await create(asB(), { [w.shared.nameFieldId]: `${w.b.sentinel} coded`, [field]: first });
    const againInB = refused(
      await call(asB(), 'records.create', {
        typeId: typeId(),
        values: { [field]: first },
      }),
      422,
    );
    expect(againInB.data?.issues).toEqual(notUnique);
    const before = await fingerprint(w.b);

    // B holds the value: A's save succeeds, and A's key is A's.
    const mine = await create(asA(), { [field]: first });
    expect(mine.values[field]).toBe(first);
    const keys = await rowsOf<{ tenant_id: string }>(
      w.a,
      'select tenant_id::text from tenant.record_unique_keys where record_id = $1::uuid',
      [mine.id],
    );
    expect(keys).toEqual([{ tenant_id: w.a.ids.tenantId }]);
    const againInA = await call(asA(), 'records.create', {
      typeId: typeId(),
      values: { [field]: first },
    });
    expect(refused(againInA, 422).data?.issues).toEqual(notUnique);
    expect(leaksOf(againInA.data, w.b)).toEqual([]);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    // The other way round: A holds a value first, then B's save of it succeeds.
    const second = `code ${newId()}`;
    await create(asA(), { [field]: second });
    const theirs = await create(asB(), {
      [w.shared.nameFieldId]: `${w.b.sentinel} second`,
      [field]: second,
    });
    expect(theirs.values[field]).toBe(second);
  });

  it("T03 attack 7: jobs of A whose payload names B's record, field or type find nothing in B and change nothing of B", async () => {
    const tenantA = w.a.ids.tenantId;
    // B: a deleted record with a record that clears and one that cascades, a unique field being
    // checked again (its build queued in B, not run) and a record without a number. A job that
    // reached B's rows would change each of them.
    const xB = await create(asB(), { [w.shared.nameFieldId]: `${w.b.sentinel} deleted` });
    const clearB = await create(asB(), {
      [w.shared.nameFieldId]: `${w.b.sentinel} clears`,
      [w.shared.refFieldId]: xB.id,
    });
    const cascadeB = await create(asB(), {
      [w.shared.nameFieldId]: `${w.b.sentinel} cascades`,
      [w.shared.cascadeFieldId]: xB.id,
    });
    ok(await remove(asB(), xB));
    expect(
      ok<{ state: string }>(
        await call(asB(), 'records.uniqueRecheck', { fieldId: w.shared.uniqueFieldId }),
      ),
    ).toEqual({ state: 'building' });
    const plainB = await create(asB(), { [w.shared.nameFieldId]: `${w.b.sentinel} unnumbered` });
    await unnumber(w.b, plainB.id);
    // A, the control: the same work of its own, which the jobs must carry out.
    const xA = await create(asA(), { [w.shared.nameFieldId]: 'deleted in A' });
    const clearA = await create(asA(), { [w.shared.refFieldId]: xA.id });
    ok(await remove(asA(), xA));
    const plainA = await create(asA(), { [w.shared.nameFieldId]: 'unnumbered in A' });
    await unnumber(w.a, plainA.id);
    const before = await fingerprint(w.b);

    // Events of A naming B's deleted record (with the shared type, with B's own type, in the
    // `recordId` form), B's own field and B's version. The shared type and fields have the same
    // id in both tenants, so those events are also A's own and do A's work only.
    const events: [string, { [key: string]: Json }][] = [
      ['record.deleted', { typeId: typeId(), id: xB.id, version: xB.version + 1 }],
      ['record.deleted', { typeId: typeId(), recordId: xB.id }],
      ['record.deleted', { typeId: w.b.ids.typeId, id: xB.id, version: xB.version + 1 }],
      ['job.records.unique.build', { fieldId: w.b.ids.fieldId }],
      ['job.records.unique.build', { fieldId: w.b.ids.uniqueFieldId }],
      ['job.records.number.fill', { fieldId: w.b.ids.fieldId }],
      ['job.records.number.fill', { fieldId: w.b.ids.numberFieldId }],
      ['config.published', { version: w.b.ids.latestVersion, source: 'publish' }],
    ];
    for (const [topic, payload] of events) await writeEventIn(w.a, topic, payload);
    const ran = await runJobsUntilIdle({ tenantIds: [tenantA] });

    expect(ran.filter((r) => r.tenantId !== tenantA)).toEqual([]);
    for (const job of [LINKS_APPLY_JOB, UNIQUE_BUILD_JOB, NUMBER_FILL_JOB, FIELDS_RECONCILE_JOB]) {
      const outcomes = ran.filter((r) => r.job === job).map((r) => r.outcome);
      expect(outcomes.length, `runs of ${job}`).toBeGreaterThan(0);
      expect(new Set(outcomes), `outcomes of ${job}`).toEqual(new Set(['done']));
    }
    // Control: the jobs did A's work.
    expect(ok(await getRow(asA(), clearA.id)).values[w.shared.refFieldId]).toBeUndefined();
    expect(ok(await getRow(asA(), plainA.id)).values[w.shared.numberFieldId]).toMatch(/^N-\d{5}$/);
    expect(await uniqueState(asA())).toBe('active');
    // Nothing of B was found or changed.
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    expect(ok(await getRow(asB(), clearB.id)).values[w.shared.refFieldId]).toBe(xB.id);
    expect(ok(await getRow(asB(), cascadeB.id)).values[w.shared.cascadeFieldId]).toBe(xB.id);
    expect(ok(await getRow(asB(), plainB.id)).values[w.shared.numberFieldId]).toBeUndefined();
    expect(await uniqueState(asB())).toBe('building');
  }, 180_000);

  it('T03 attack 8: a delete in B with cascade and clear rules changes no row of A', async () => {
    const tenantB = w.b.ids.tenantId;
    const x = await create(asB(), { [w.shared.nameFieldId]: `${w.b.sentinel} target` });
    const clearB = await create(asB(), { [w.shared.refFieldId]: x.id });
    const cascadeB = await create(asB(), { [w.shared.cascadeFieldId]: x.id });
    const listB = await create(asB(), { [w.shared.multiRefFieldId]: [x.id, w.b.ids.recordId] });
    // A holds a record with the same id as B's target, and records that point at it by every
    // rule: a job that reached A would clear, cascade and shorten them.
    const twin = await create(asA(), { [w.shared.nameFieldId]: 'twin in A' }, { id: x.id });
    expect(twin.id).toBe(x.id);
    const clearA = await create(asA(), { [w.shared.refFieldId]: x.id });
    const cascadeA = await create(asA(), { [w.shared.cascadeFieldId]: x.id });
    const listA = await create(asA(), { [w.shared.multiRefFieldId]: [x.id, w.a.ids.recordId] });
    // A's own events (the creates) are done before A is read, so only B's run can change A.
    await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
    const before = await fingerprint(w.a);

    ok(await remove(asB(), x));
    const ran = await runJobsUntilIdle({ tenantIds: [tenantB] });
    expect(ran.filter((r) => r.tenantId !== tenantB)).toEqual([]);
    const applied = ran.filter((r) => r.job === LINKS_APPLY_JOB).map((r) => r.outcome);
    expect(applied.length).toBeGreaterThan(0);
    expect(new Set(applied)).toEqual(new Set(['done']));

    // Control: B's rules were carried out in B.
    expect(ok(await getRow(asB(), clearB.id)).values[w.shared.refFieldId]).toBeUndefined();
    expectNoRecord(await getRow(asB(), cascadeB.id));
    expect(ok(await getRow(asB(), listB.id)).values[w.shared.multiRefFieldId]).toEqual([
      w.b.ids.recordId,
    ]);
    // No row of A changed.
    expect(changed(before, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(ok(await getRow(asA(), twin.id)).version).toBe(twin.version);
    expect(ok(await getRow(asA(), clearA.id)).values[w.shared.refFieldId]).toBe(x.id);
    expect(ok(await getRow(asA(), cascadeA.id)).values[w.shared.cascadeFieldId]).toBe(x.id);
    expect(ok(await getRow(asA(), listA.id)).values[w.shared.multiRefFieldId]).toEqual([
      x.id,
      w.a.ids.recordId,
    ]);
  }, 180_000);

  it("T03 attack 10: another user's commandId in the same tenant is key_reused and returns no data", async () => {
    const member = { host: w.a.ids.host, cookie: memberOfA.cookie };
    const commandId = newId();
    const secret = `owner's ${newId()}`;
    const input = { typeId: typeId(), values: { [w.shared.nameFieldId]: secret }, commandId };
    const owners = ok(await call(asA(), 'records.create', input));
    // Control: the owner sending it again gets the replay.
    expect(ok(await call(asA(), 'records.create', input)).id).toBe(owners.id);
    const before = await fingerprint(w.a);

    const reuseOf = (answer: Answer) => {
      expect(refused(answer, 422).data?.issues).toEqual([
        { path: 'commandId', code: 'key_reused' },
      ]);
      expect(shown(answer)).not.toContain(owners.id);
      expect(shown(answer)).not.toContain(secret);
    };
    // The same create, an update of the owner's record and a remove with the owner's commandId.
    reuseOf(await call(member, 'records.create', input));
    reuseOf(
      await call(member, 'records.update', {
        typeId: typeId(),
        id: owners.id,
        expectedVersion: owners.version,
        values: { [w.shared.nameFieldId]: 'by the member' },
        commandId,
      }),
    );
    reuseOf(
      await call(member, 'records.remove', {
        typeId: typeId(),
        id: owners.id,
        expectedVersion: owners.version,
        commandId,
      }),
    );
    expect(changed(before, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    // Control: the member's own commandId works.
    const own = await create(
      member,
      { [w.shared.nameFieldId]: 'by the member' },
      { commandId: newId() },
    );
    expect(own.id).not.toBe(owners.id);
  });
});
